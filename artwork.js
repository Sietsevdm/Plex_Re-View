import { createTmdb } from './tmdb.js';

const libraryImage = /^\/library\/metadata\/(\d+)\/(thumb|art)(?:\/\d+)?$/;
const tmdbImage = /^https:\/\/image\.tmdb\.org\/t\/p\/(?:w500|w1280)\/[\w-]+\.(?:jpe?g|webp|png)$/i;
const limit = 16 * 1024 * 1024;

// A proxy miss can be an HTTP 200 containing JSON, HTML, or no bytes at all.
// Check the actual format, since cached Plex JPEGs can be labelled image/png.
async function image(url, headers = {}, allowSvg = false) {
  try {
    const r = await fetch(url, { headers, redirect: 'error', signal: AbortSignal.timeout(4500) });
    if (!r.ok || !r.body || Number(r.headers.get('content-length')) > limit) {
      await r.body?.cancel();
      return null;
    }
    const chunks = [];
    let length = 0;
    for await (const chunk of r.body) {
      length += chunk.length;
      if (length > limit) return null;
      chunks.push(chunk);
    }
    const data = Buffer.concat(chunks);
    let type;
    if (data.length > 32 && data[0] === 255 && data[1] === 216 && data[2] === 255 && data.includes(Buffer.from([255, 217]), -256)) type = 'image/jpeg';
    else if (data.length > 32 && data.toString('hex', 0, 8) === '89504e470d0a1a0a' && data.includes('IEND', -32)) type = 'image/png';
    else if (data.length > 24 && data.toString('ascii', 0, 4) === 'RIFF' && data.toString('ascii', 8, 12) === 'WEBP') type = 'image/webp';
    // The local Tautulli simulator renders SVG posters. Responses are sandboxed by the route.
    else if (allowSvg && r.headers.get('content-type')?.startsWith('image/svg+xml') && data.toString('utf8', 0, 5) === '<svg ') type = 'image/svg+xml';
    return type ? { data, type } : null;
  } catch {
    return null;
  }
}

export function createArtwork({ token, apiKey, plexUrl, plexToken, tautulliUrl, sign }) {
  const tmdb = createTmdb({ token, apiKey });
  const enabled = !!(token || apiKey);
  const items = new Map();
  const identities = new Map();
  // Only items returned in a viewer's authorized recap or leaderboard can trigger
  // lookups. Keep titles, GUIDs and credentials out of browser image URLs.
  const register = viewer => item => {
    // Invalidate Plex fallbacks cached by the earlier, title-only lookup.
    const ref = sign('art:v2:' + JSON.stringify([viewer, enabled, item]));
    const entry = items.get(ref) || { viewer, item };
    items.delete(ref);
    items.set(ref, entry);
    if (items.size > 8192) items.delete(items.keys().next().value);
    return ref;
  };

  async function plexImage(src) {
    const match = libraryImage.exec(src);
    if (!match) return null;
    const size = match[2] === 'art' ? { width: 1920, height: 1080 } : { width: 400, height: 600 };
    const result = await image(tautulliUrl('pms_image_proxy', { img: src, ...size, img_format: 'jpg' }), {}, true);
    if (result || !plexUrl || !plexToken) return result;
    const path = '/library/metadata/' + match[1] + '/' + match[2];
    return image(plexUrl.replace(/\/+$/, '') + path, { 'X-Plex-Token': plexToken });
  }

  // Old Tautulli history can refer to an item removed and later re-added to Plex.
  // Only replace the key if a single movie/series matches the recorded identity.
  async function currentKey({ title, type, year }) {
    if (!title) return null;
    try {
      const r = await fetch(tautulliUrl('search', { query: title, limit: 5 }), {
        redirect: 'error', signal: AbortSignal.timeout(3000),
      });
      if (!r.ok) return null;
      const list = (await r.json()).response?.data?.results_list?.[type === 'tv' ? 'show' : 'movie'] || [];
      const matches = list.filter(m => m.title?.trim().toLowerCase() === title.trim().toLowerCase()
        && (!year || Number(m.year) === Number(year)) && /^\d+$/.test(m.rating_key));
      return matches.length === 1 ? matches[0].rating_key : null;
    } catch {
      return null;
    }
  }

  // get_history often has only an episode's own year and GUID. Ask Tautulli
  // for the movie or series itself when a title search cannot identify it.
  async function metadata(id) {
    try {
      const r = await fetch(tautulliUrl('get_metadata', { rating_key: id }), {
        redirect: 'error', signal: AbortSignal.timeout(3000),
      });
      if (!r.ok) return null;
      const data = (await r.json()).response?.data;
      if (!data || String(data.rating_key) !== id) return null;
      const { title, year, media_type, guid, guids } = data;
      return { title, year, media_type, genres:data.genres, guid: [guids, guid].flat().filter(Boolean) };
    } catch {
      return null;
    }
  }

  async function identify(item) {
    // A standalone thumb may belong to a season. stats.js only builds art
    // paths from verified movie/show keys, never a season or episode key.
    const id = libraryImage.exec(item.art)?.[1];
    if (!id) return null;
    let hit = identities.get(id);
    if (!hit || hit.until <= Date.now()) {
      if (identities.size >= 512) identities.delete(identities.keys().next().value);
      hit = { until: Infinity };
      hit.promise = metadata(id).then(data => {
        hit.until = Date.now() + (data ? 600000 : 60000);
        return data;
      });
      identities.set(id, hit);
    }
    const info = await hit.promise;
    if (info?.media_type !== (item.type === 'tv' ? 'show' : 'movie')) return null;
    // Protect against stale keys that now point to an unrelated library item.
    if (info.title?.trim().toLowerCase() !== item.title.trim().toLowerCase()
      || (item.year && info.year && Number(item.year) !== Number(info.year))) return null;
    return { ...item, year: item.year || info.year, guid: info.guid, genres: info.genres };
  }

  async function tmdbImageFor(item, kind) {
    let choice = await tmdb.select(item, kind);
    if (choice.reason === 'ambiguous-title' || choice.reason === 'no-match') {
      const resolved = await identify(item);
      if (resolved) {
        item = resolved;
        choice = await tmdb.select(item, kind);
      }
    }
    if (!tmdbImage.test(choice.src)) return choice;
    const result = await image(choice.src);
    if (result) return { ...result, source: 'tmdb' };
    const alternative = await tmdb.select(item, kind, choice.src);
    if (tmdbImage.test(alternative.src)) {
      const retry = await image(alternative.src);
      if (retry) return { ...retry, source: 'tmdb' };
    }
    return { reason: alternative.reason || 'image-unavailable' };
  }

  async function get(viewer, ref, kind) {
    const entry = items.get(ref);
    if (!entry || entry.viewer !== viewer || !['art', 'thumb', 'logo'].includes(kind)) return null;
    const { item } = entry;
    const primary = enabled ? await tmdbImageFor(item, kind) : { reason: 'not-configured' };
    if (primary.source === 'tmdb') return primary;
    // The spotlight renders the title as text when TMDB has no usable logo.
    if (kind === 'logo') return null;
    let result = await plexImage(item[kind]);
    if (!result) {
      if (!entry.search || entry.until < Date.now()) {
        entry.search = currentKey(item);
        entry.until = Date.now() + 10 * 60e3;
      }
      const id = await entry.search;
      if (id != null && String(id) !== libraryImage.exec(item[kind])?.[1]) {
        result = await plexImage('/library/metadata/' + id + '/' + kind);
      }
    }
    return result && { ...result, source: 'plex', fallback: primary.reason };
  }
  async function genres(viewer, refs) {
    const names = values => (Array.isArray(values) ? values : [])
      .map(row => row?.name ?? row?.tag ?? row)
      .filter(name => typeof name === 'string' && name.trim() && name.length <= 64)
      .map(name => name.trim());
    return Promise.all(refs.map(async ref => {
      const entry = items.get(ref);
      if (!entry || entry.viewer !== viewer) return [];
      const item = entry.item;
      const cached = names(item.genres);
      if (cached.length) return cached;
      const remote = enabled ? names(await tmdb.genres(item)) : [];
      if (remote.length) return remote;
      // Old or Silo-only records may have no Plex key. Require the same
      // unambiguous series/movie match used for replacement artwork.
      const id = !libraryImage.test(item.art) && await currentKey(item);
      const info = await identify(id ? { ...item, art:'/library/metadata/' + id + '/art' } : item);
      const local = names(info?.genres);
      return local.length || !info || !enabled ? local : names(await tmdb.genres(info));
    }));
  }
  function clear() {
    tmdb.clear();
    identities.clear();
    for (const entry of items.values()) delete entry.search;
  }
  return { enabled, register, get, genres, plexImage, clear };
}
