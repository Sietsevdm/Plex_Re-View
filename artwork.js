import { createTmdb } from './tmdb.js';
import { createArtworkCache, imageLimit, imageType, tmdbImage } from './artwork-cache.js';

const libraryImage = /^\/library\/metadata\/(\d+)\/(thumb|art)(?:\/\d+)?$/;

// A proxy miss can be an HTTP 200 containing JSON, HTML, or no bytes at all.
// Check the actual format, since cached Plex JPEGs can be labelled image/png.
async function image(url, { headers = {}, allowSvg = false, timeout = 4500 } = {}) {
  try {
    const r = await fetch(url, { headers, redirect: 'error', signal: AbortSignal.timeout(timeout) });
    const declared = r.headers.get('content-length');
    if (r.status !== 200 || !r.body || Number(declared) > imageLimit) {
      await r.body?.cancel();
      return null;
    }
    const chunks = [];
    let length = 0;
    for await (const chunk of r.body) {
      length += chunk.length;
      if (length > imageLimit) return null;
      chunks.push(chunk);
    }
    if (declared != null && !r.headers.get('content-encoding') && Number(declared) !== length) return null;
    const data = Buffer.concat(chunks, length);
    let type = imageType(data);
    // The local Tautulli simulator renders SVG posters. Responses are sandboxed by the route.
    if (!type && allowSvg && r.headers.get('content-type')?.startsWith('image/svg+xml') && data.toString('utf8', 0, 5) === '<svg ') type = 'image/svg+xml';
    return type ? { data, type } : null;
  } catch {
    return null;
  }
}

// Keep the chosen frame when an original is too large, slow or unavailable.
// Small previews skip the full download. No client-supplied size enters a CDN URL.
async function fetchTmdbImage(src, variant, load) {
  const size = tmdbImage.exec(src)?.[1];
  if (!size) return null;
  // Keep the original URL for gallery matching. Only the download changes
  // size, so small tiles can never replace a normal poster in the cache.
  if (variant === 'tile') {
    if (size !== 'w500') return null;
    const tile = await load(src.replace('/w500/', '/w185/'));
    return tile && { ...tile, size:'w185' };
  }
  if (size !== 'original') return load(src);
  if (variant !== 'preview') {
    const original = await load(src);
    if (original) return { ...original, size };
  }
  const scaled = await load(src.replace('/original/', '/w1280/'));
  return scaled && { ...scaled, size: 'w1280' };
}

export function createArtwork({ token, apiKey, plexUrl, plexToken, tautulliUrl, sign, directory, cacheMB }) {
  const tmdb = createTmdb({ token, apiKey });
  const enabled = !!(token || apiKey);
  const load = createArtworkCache({directory:enabled && directory, cacheMB, download:image});
  const items = new Map();
  const portraits = new Map();
  const identities = new Map();
  const searches = new Map();
  // Only items returned in a viewer's authorized recap or leaderboard can trigger
  // lookups. Keep titles, GUIDs and credentials out of browser image URLs.
  const register = viewer => (item, timing) => {
    // Include timing in the reference for personal highlights only. The same
    // title can appear in another year, server scope or public leaderboard.
    if (!enabled) timing = undefined;
    const identity = [viewer, enabled, item];
    if (timing) identity.push(timing);
    // Refresh private image URLs previously cached with 1280px backdrops.
    const ref = sign('art:v3:' + JSON.stringify(identity));
    const entry = items.get(ref) || { viewer, item, timing };
    items.delete(ref);
    items.set(ref, entry);
    if (items.size > 8192) items.delete(items.keys().next().value);
    return ref;
  };
  // Keep the registered media identity on the server. A portrait, an evicted
  // reference or a reference from another viewer cannot select a title.
  function lookup(viewer, ref) {
    const entry = items.get(ref);
    return entry && entry.viewer === viewer ? entry.item : null;
  }

  async function plexImage(src, tile = false) {
    const match = libraryImage.exec(src);
    if (!match) return null;
    const size = match[2] === 'art' ? { width: 1920, height: 1080 } :
      tile ? { width:185, height:278 } : { width: 400, height: 600 };
    const result = await image(tautulliUrl('pms_image_proxy', { img: src, ...size, img_format: 'jpg' }), { allowSvg: true });
    if (result || !plexUrl || !plexToken) return result;
    const path = '/library/metadata/' + match[1] + '/' + match[2];
    return image(plexUrl.replace(/\/+$/, '') + path, { headers: { 'X-Plex-Token': plexToken } });
  }

  // Share only catalog matches, never a viewer's playback or timing. Reuse an
  // in-flight request too, and retry misses sooner than successful matches.
  function catalogLookup(cache, key, read) {
    const hit = cache.get(key);
    if (hit?.until > Date.now()) return hit.promise;
    cache.delete(key);
    if (cache.size >= 512) cache.delete(cache.keys().next().value);
    const entry = { until:Infinity };
    entry.promise = read().then(value => {
      entry.until = Date.now() + (value == null ? 60000 : 600000);
      return value;
    });
    cache.set(key, entry);
    return entry.promise;
  }

  function currentKey({ title, type, year }) {
    if (typeof title !== 'string' || !title.trim()) return null;
    const query = title.trim(), release = Number(year) || null;
    const key = JSON.stringify([type, query.toLowerCase(), release]);
    return catalogLookup(searches, key, () => searchKey(query, type, release));
  }

  // Old Tautulli history can refer to an item removed and later re-added to Plex.
  // Only replace the key if a single movie/series matches the recorded identity.
  async function searchKey(title, type, year) {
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
  async function libraryMetadata(id) {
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
    const info = await catalogLookup(identities, id, () => libraryMetadata(id));
    if (info?.media_type !== (item.type === 'tv' ? 'show' : 'movie')) return null;
    // Protect against stale keys that now point to an unrelated library item.
    if (typeof info.title !== 'string' || info.title.trim().toLowerCase() !== item.title.trim().toLowerCase()
      || (item.year && info.year && Number(item.year) !== Number(info.year))) return null;
    return { ...item, year: item.year || info.year, guid: info.guid, genres: info.genres };
  }

  // Called only with a title selected from the current viewer's history.
  // Prefer one verified local lookup over sending a whole library to TMDB.
  async function metadata(item, {series = false, deadline = Date.now()+6000, allowPlex = true} = {}) {
    if (Date.now() >= deadline) return null;
    let local = allowPlex ? await identify(item) : null;
    if (allowPlex && !local && (!enabled || !item.guid) && Date.now() < deadline) {
      const id = await currentKey(item);
      if (id && Date.now() < deadline)
        local = await identify({...item, art:'/library/metadata/' + id + '/art'});
    }
    const year = local?.year || item.year;
    const genres = local?.genres?.length ? local.genres : item.genres;
    if (!enabled || (year && genres?.length && !series) || Date.now() >= deadline)
      return { year, genres };
    const guid = local?.guid?.length ? local.guid : item.guid;
    const info = await tmdb.metadata({...item, year, guid}, {series, deadline});
    return {...info, year:year || info?.year, genres:genres?.length ? genres : info?.genres};
  }

  async function tmdbImageFor(item, kind, variant) {
    let choice = await tmdb.select(item, kind);
    if (choice.reason === 'ambiguous-title' || choice.reason === 'no-match') {
      const resolved = await identify(item);
      if (resolved) {
        item = resolved;
        choice = await tmdb.select(item, kind);
      }
    }
    if (!choice.src) return choice;
    const result = await fetchTmdbImage(choice.src, variant, load);
    if (result) return { ...result, source: 'tmdb' };
    const alternative = await tmdb.select(item, kind, choice.src);
    const retry = await fetchTmdbImage(alternative.src, variant, load);
    if (retry) return { ...retry, source: 'tmdb' };
    return { reason: alternative.reason || 'image-unavailable' };
  }

  async function get(viewer, ref, variant) {
    if (variant === 'person') {
      const photo = portraits.get(ref);
      if (!photo || photo.viewer !== viewer) return null;
      const data = await load(photo.url);
      return data && { ...data, source:'tmdb' };
    }
    const tile = variant === 'tile';
    const kind = tile ? 'thumb' : variant === 'preview' ? 'art' : variant;
    const entry = items.get(ref);
    if (!entry || entry.viewer !== viewer || !['art', 'thumb', 'logo'].includes(kind)) return null;
    const { item } = entry;
    const primary = enabled ? await tmdbImageFor(item, kind, variant) : { reason: 'not-configured' };
    if (primary.source === 'tmdb') return primary;
    // The spotlight renders the title as text when TMDB has no usable logo.
    if (kind === 'logo') return null;
    let result = await plexImage(item[kind], tile);
    if (!result) {
      const id = await currentKey(item);
      if (id != null && String(id) !== libraryImage.exec(item[kind])?.[1]) {
        result = await plexImage('/library/metadata/' + id + '/' + kind, tile);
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
  function portrait(viewer, url) {
    if (!tmdbImage.test(url)) return;
    const ref = sign('portrait:' + JSON.stringify([viewer, url]));
    portraits.delete(ref);
    portraits.set(ref, { viewer, url });
    if (portraits.size > 8192) portraits.delete(portraits.keys().next().value);
    return '/api/img?ref=' + ref + '&kind=person';
  }

  async function spotlight(viewer, refs) {
    const result = new Map();
    if (!enabled) return refs.map(() => null);
    const deadline = Date.now() + 10000;
    const queue = [...new Set(refs)].filter(ref => {
      const entry = items.get(ref);
      return entry?.viewer === viewer && entry.timing?.seconds > 0;
    });
    // At most four concurrent requests in this batch. Finish the current
    // bounded request if the deadline elapses, then leave missing rows null.
    async function worker() {
      while (queue.length && Date.now() < deadline) {
        const ref = queue.shift();
        const entry = items.get(ref);
        if (!entry) continue;
        const { item, timing } = entry;
        const totals = new Map();
        for (const {season, seconds} of timing.episodes) {
          if (Number.isSafeInteger(season) && season >= 0)
            totals.set(season, (totals.get(season) || 0) + seconds);
        }
        const seasons = [...totals.keys()].sort((a,b) => totals.get(b) - totals.get(a)).slice(0,4);
        let info = await tmdb.spotlight(item, seasons, deadline);
        if (['ambiguous-title','no-match'].includes(info.reason) && Date.now() < deadline) {
          const resolved = await identify(item);
          if (resolved && Date.now() < deadline) info = await tmdb.spotlight(resolved, seasons, deadline);
        }
        if (!info.reason) result.set(ref, weightedCredits(info, timing));
      }
    }
    await Promise.all(Array.from({ length:Math.min(queue.length, 4) }, worker));
    // Rank the whole batch before trimming. Someone with several short
    // credits can outrank the leads of any single title. Stable ties follow
    // the requested title order and TMDB billing, never network completion.
    const titles = [...new Set(refs)].map(ref => result.get(ref)).filter(Boolean);
    // Two libraries can use different references for the same production.
    // Give each work a batch-local number without exposing provider IDs.
    const works = new Map();
    for (const title of titles) {
      if (!works.has(title.work)) works.set(title.work, works.size);
      title.work = works.get(title.work);
    }
    for (const role of ['directors','actors','actresses']) {
      const sums = new Map(), first = new Map(), recurring = new Set();
      for (const title of titles) {
        title.coverage[role] = title[role].size > 0;
        for (const [id, person] of title[role]) {
          sums.set(id, (sums.get(id) || 0) + person.seconds);
          if (!first.has(id)) first.set(id, title.work);
          else if (first.get(id) !== title.work) recurring.add(id);
        }
      }
      const ranked = [...sums.keys()].sort((a,b) => sums.get(b) - sums.get(a));
      const top = ranked.slice(0,5);
      // Shorter shared credits can link two films even when the most watched
      // series fills every spot in the rankings. No extra headshots needed.
      const shared = ranked.slice(5).filter(id => recurring.has(id)).slice(0,5);
      for (const title of titles) {
        for (const id of shared) {
          const person = title[role].get(id);
          if (person) (title.shared ??= []).push({id, name:person.name, role:role === 'directors' ? 'director' : 'actor'});
        }
        title[role] = top.map(id => title[role].get(id)).filter(Boolean)
          .map(({id, name, seconds, photo}) => ({ id, name, seconds, profilePath:portrait(viewer, photo) }));
      }
    }
    return refs.map(ref => result.get(ref) || null);
  }
  function clear() {
    tmdb.clear();
    identities.clear();
    searches.clear();
  }
  return { enabled, register, lookup, get, genres, metadata, recommendations:tmdb.recommendations,
    spotlight, plexImage, clear };
}

// A person can play several characters, or appear as a regular and a guest.
// Credit each watched second once per person and role. Keep separate coverage
// totals so a co-directed film doesn't count twice against viewing time.
function weightedCredits(info, timing) {
  const roles = { directors:new Map(), actors:new Map(), actresses:new Map() };
  let castSeconds = 0, directorSeconds = 0;
  function add(people, seconds, directing) {
    const seen = new Set();
    for (const person of people || []) {
      if (seen.has(person.id)) continue;
      seen.add(person.id);
      const role = directing ? roles.directors : person.gender === 1 ? roles.actresses : roles.actors;
      const current = role.get(person.id) || { ...person, seconds:0 };
      current.seconds += seconds;
      role.set(person.id, current);
    }
    return seen.size ? seconds : 0;
  }
  if (info.series) {
    for (const { season, episode, seconds } of timing.episodes) {
      const seasonData = info.series.get(season);
      const credit = seasonData?.episodes.get(episode);
      if (!credit) continue;
      castSeconds += add([...seasonData.cast, ...credit.guests], seconds);
      directorSeconds += add(credit.directors, seconds, true);
    }
  } else {
    castSeconds = add(info.cast, timing.seconds);
    directorSeconds = add(info.directors, timing.seconds, true);
  }
  return { work:info.work, ...(info.collection ? {collection:info.collection} : {}),
    countries:info.countries, castSeconds, directorSeconds, coverage:{}, ...roles };
}
