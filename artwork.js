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
  // Only items returned in a viewer's authorized recap or leaderboard can trigger
  // lookups. Keep titles, GUIDs and credentials out of browser image URLs.
  const register = viewer => item => {
    const ref = sign('art:' + JSON.stringify([viewer, enabled, item]));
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

  async function get(viewer, ref, kind) {
    const entry = items.get(ref);
    if (!entry || entry.viewer !== viewer || !['art', 'thumb'].includes(kind)) return null;
    const { item } = entry;
    if (enabled) {
      const src = (await tmdb.lookup(item))?.[kind];
      if (tmdbImage.test(src)) {
        const result = await image(src);
        if (result) return { ...result, source: 'tmdb' };
      }
    }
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
    return result && { ...result, source: 'plex' };
  }
  function clear() {
    tmdb.clear();
    for (const entry of items.values()) delete entry.search;
  }
  return { enabled, register, get, plexImage, clear };
}
