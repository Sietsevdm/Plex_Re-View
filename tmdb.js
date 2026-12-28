import { setTimeout as wait } from 'node:timers/promises';

// Look up a movie or series once for all artwork. Only the server sees credentials.
const normalized = title => String(title || '').normalize('NFKD').toLowerCase()
  .replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const image = (path, size) => typeof path === 'string' && /^\/[a-z\d_-]+\.(?:jpe?g|png|webp)$/i.test(path)
  ? `https://image.tmdb.org/t/p/${size}${path}` : null;
const unique = items => items?.length === 1 ? items[0] : null;
const list = rows => Array.isArray(rows) ? rows : [];

// Keep only the public fields we display. Never infer a cast member's
// gender from their name, character or billing, or a director from a creator.
function people(rows, directing = false) {
  const result = [];
  for (const row of list(rows)) {
    if (!Number.isSafeInteger(row?.id) || row.id <= 0 || typeof row.name !== 'string' ||
        !row.name.trim() || row.name.length > 150) continue;
    if (directing ? row.job !== 'Director' : ![1, 2].includes(row.gender)) continue;
    result.push({ id:row.id, name:row.name.trim(), gender:row.gender, photo:image(row.profile_path, 'w185') });
  }
  return result;
}

function countries(data) {
  const codes = rows => [...new Set(rows.filter(code => typeof code === 'string' && /^[A-Z]{2}$/.test(code)))];
  const origin = codes(list(data?.origin_country));
  return origin.length ? origin : codes(list(data?.production_countries).map(c => c?.iso_3166_1));
}

function collection(value) {
  if (Number.isSafeInteger(value?.id) && value.id > 0 && typeof value.name === 'string' &&
      value.name.trim() && value.name.length <= 150)
    return { id:value.id, name:value.name.trim() };
}

// Keep at most two alternatives, even for galleries with hundreds of images.
function galleryURLs(list, size, exclude) {
  if (!Array.isArray(list)) return [];
  const priority = row => row.iso_639_1 === 'en' ? 0 : row.iso_639_1 ? 2 : 1;
  const urls = new Set();
  for (const row of list.filter(Boolean).sort((a, b) => priority(a) - priority(b))) {
    const url = image(row.file_path, size);
    if (url && url !== exclude) urls.add(url);
    if (urls.size === 2) break;
  }
  return [...urls];
}

// Legacy Plex agent GUIDs sometimes include the season and episode after the show ID.
function externalId(type, guid) {
  let indirect;
  for (const value of Array.isArray(guid) ? guid : [guid]) {
    const ref = String(value?.id ?? value).toLowerCase().split('?')[0].replace(/^com\.plexapp\.agents\./, '');
    const match = /^(\w+):\/\/(?:(movie|tv|show)\/)?(tt\d+|\d+)(\/\d+\/\d+)?$/.exec(ref);
    if (!match) continue;
    const [, source, kind, id, episode] = match;
    if (kind && (kind === 'movie') !== (type === 'movie')) continue;
    if (episode && type !== 'tv') continue;
    if (source === 'imdb' && id.startsWith('tt')) indirect ||= { id, source: 'imdb_id' };
    if (!/^\d+$/.test(id)) continue;
    if (source === 'tmdb' || source === 'themoviedb') return { id };
    if (type === 'tv' && (source === 'tvdb' || source === 'thetvdb')) indirect ||= { id, source: 'tvdb_id' };
  }
  return indirect;
}

function searchTerms(type, title, year) {
  const country = type === 'tv' && /\s+\(([A-Z]{2})\)$/.exec(title)?.[1];
  if (country) title = title.slice(0, -4).trimEnd();
  const suffix = /\s+\((\d{4})\)$/.exec(title);
  if (suffix) title = title.slice(0, suffix.index);
  return {
    title, year: /^[1-9]\d{3}$/.test(year) ? String(year) : suffix?.[1],
    country: country === 'UK' ? 'GB' : country,
  };
}

function productionYear(data, type) {
  const date = type === 'tv' ? data?.first_air_date : data?.release_date;
  const match = typeof date === 'string' && /^(\d{4})-\d\d-\d\d$/.exec(date);
  if (!match || Number(match[1]) < 1870 || !Number.isFinite(Date.parse(date)) ||
      new Date(date).toISOString().slice(0,10) !== date) return null;
  return Number(match[1]);
}

// Only retain the production fields needed to verify a complete series.
function rememberProduction(entry, data, type) {
  entry.year ||= productionYear(data, type);
  if (Array.isArray(data.genres)) entry.genres = data.genres;
  if (type === 'tv' && typeof data.status === 'string') {
    entry.series = {
      status:data.status, number_of_seasons:data.number_of_seasons, number_of_episodes:data.number_of_episodes,
      seasons:list(data.seasons).map(s => ({season_number:s?.season_number, episode_count:s?.episode_count})),
    };
  }
}

// A caller can stop waiting without cancelling an in-flight match that
// another viewer or an image request may still need.
async function before(promise, deadline) {
  let timer;
  try {
    return await Promise.race([promise, new Promise(resolve => {
      timer = setTimeout(resolve, Math.max(0, deadline - Date.now()));
    })]);
  } finally { clearTimeout(timer); }
}

export function createTmdb({ token, apiKey } = {}) {
  token = token?.trim().replace(/^Bearer\s+/i, '');
  apiKey = apiKey?.trim();
  const cache = new Map();
  const details = new Map();
  let retryAt = 0, nextCreditAt = 0, nextCatalogAt = 0;

  async function get(path, params, signal) {
    const url = new URL('https://api.themoviedb.org/3/' + path);
    url.search = new URLSearchParams(params);
    const headers = { Accept: 'application/json' };
    if (token) headers.Authorization = 'Bearer ' + token;
    else url.searchParams.set('api_key', apiKey);
    const response = await fetch(url, { headers, signal, redirect: 'error' });
    if (response.status === 429) {
      const after = response.headers.get('retry-after');
      const until = Number(after) > 0 ? Date.now() + Number(after) * 1000 : Date.parse(after);
      retryAt = Math.max(retryAt, until > Date.now() ? until : Date.now() + 60000);
    }
    if (!response.ok) {
      await response.body?.cancel();
      if (response.status === 404) return null;
      throw Object.assign(new Error('TMDB lookup failed'), { status: response.status });
    }
    return response.json();
  }

  function failure(error) {
    if (error.status === 401 || error.status === 403) return 'credentials-rejected';
    if (error.status === 429) return 'rate-limited';
    return error.name === 'TimeoutError' ? 'api-timeout' : 'api-unavailable';
  }

  async function resolve(entry, type, external, { title, year, country }) {
    const signal = AbortSignal.timeout(4500);
    let item;
    if (external?.source) {
      const found = await get('find/' + external.id, { external_source: external.source }, signal);
      item = unique(found?.[type + '_results']);
    } else if (external) {
      item = await get(type + '/' + external.id, {}, signal);
    }
    if (!item && title && Date.now() >= retryAt) {
      const tv = type === 'tv', field = tv ? 'name' : 'title';
      const params = { query: title };
      if (year) params[tv ? 'first_air_date_year' : 'primary_release_year'] = year;
      const results = await get('search/' + type, params, signal);
      const name = normalized(title);
      const candidates = results?.results?.filter(row =>
        (normalized(row[field]) === name || normalized(row['original_' + field]) === name)
        && (!year || row[tv ? 'first_air_date' : 'release_date']?.slice(0, 4) === year)
        && (!country || row.origin_country?.includes(country)));
      item = unique(candidates);
      if (candidates?.length > 1) entry.reason = 'ambiguous-title';
    }
    if (!item) return null;
    if (/^\d+$/.test(item.id)) entry.id = item.id;
    rememberProduction(entry, item, type);
    entry.countries = countries(item);
    entry.reason = 'no-image';
    const thumb = image(item?.poster_path, 'w500'), art = image(item?.backdrop_path, 'original');
    return thumb || art ? { thumb, art } : null;
  }

  function match({ type, title, year, guid }, cachedOnly = false) {
    const miss = reason => ({ promise: Promise.resolve(null), reason });
    if (!token && !apiKey) return miss('not-configured');
    if (type !== 'movie' && type !== 'tv') return miss('no-match');
    const external = externalId(type, guid);
    const terms = searchTerms(type, String(title || '').trim(), year);
    if (!external && !normalized(terms.title)) return miss('no-match');
    const key = JSON.stringify([type, external || terms]);
    const entry = cache.get(key);
    if (entry?.until > Date.now()) return entry;
    if (cachedOnly) return null;
    if (retryAt > Date.now()) return miss('rate-limited');
    cache.delete(key);
    if (cache.size >= 512) cache.delete(cache.keys().next().value);
    const next = { until: Infinity, reason: 'no-match' };
    next.promise = resolve(next, type, external, terms).catch(error => {
      next.reason = failure(error);
      return null;
    }).then(result => {
      next.until = result ? Date.now() + 86400000 : retryAt > Date.now() ? retryAt : Date.now() + 60000;
      return result;
    });
    cache.set(key, next);
    return next;
  }

  // Logos live in the gallery alongside alternate posters and backdrops.
  // Share one gallery request between all image kinds and viewers.
  async function select(item, kind, failedURL) {
    const entry = match(item);
    const defaults = await entry.promise;
    const primary = defaults?.[kind];
    if (primary && primary !== failedURL) return { src: primary };
    if (!entry.id) return { reason: failedURL ? 'image-unavailable' : entry.reason };
    if (!entry.gallery) {
      if (retryAt > Date.now()) return { reason: 'rate-limited' };
      entry.gallery = get(item.type + '/' + entry.id + '/images', {}, AbortSignal.timeout(3500))
        .then(data => ({
          thumb: galleryURLs(data?.posters, 'w500', defaults?.thumb),
          art: galleryURLs(data?.backdrops, 'original', defaults?.art),
          logo: galleryURLs(data?.logos, 'w500'),
        }))
        .catch(error => {
          entry.until = Math.min(entry.until, Date.now() + 60000);
          return { reason: failure(error) };
        });
    }
    const gallery = await entry.gallery;
    const src = gallery[kind]?.find(url => url !== failedURL);
    return src ? { src } : { reason: gallery.reason || (failedURL ? 'image-unavailable' : 'no-image') };
  }

  // Direct ID hits already include production information. Search hits
  // share one title detail request between genre credits and the recap.
  async function production(item, series, deadline) {
    const entry = match(item);
    await entry.promise;
    if (!entry.id || retryAt > Date.now() || Date.now() >= deadline ||
        (entry.genres && (!series || entry.series))) return entry;
    entry.production ??= get(item.type + '/' + entry.id, {}, AbortSignal.timeout(3000))
      .then(data => {
        if (data && (data.id == null || String(data.id) === String(entry.id)))
          rememberProduction(entry, data, item.type);
      })
      .catch(() => {
        entry.until = Math.min(entry.until, Date.now() + 60000);
      });
    await entry.production;
    return entry;
  }
  async function genres(item) {
    const entry = await production(item, false, Infinity);
    return entry.genres || [];
  }

  // Pace background work separately from interactive image requests.
  async function slot(deadline) {
    const now = Date.now(), start = Math.max(now, nextCatalogAt);
    if ((!apiKey && !token) || start >= deadline || start - now > 1500) return false;
    nextCatalogAt = start + 125;
    if (start > now) await wait(start - now);
    return Date.now() < deadline;
  }
  async function metadata(item, {series = false, deadline = Date.now()+6000} = {}) {
    if (Date.now() >= deadline) return null;
    const cached = match(item, true);
    if (!cached?.production && !(cached?.genres && (!series || cached.series)) && !await slot(deadline)) return null;
    const entry = await before(production(item, series, deadline), deadline);
    if (!entry?.id) return null;
    return { year:entry.year, genres:entry.genres, ...entry.series };
  }

  async function recommendations(item, deadline = Date.now()+5000) {
    if (Date.now() >= deadline) return [];
    const cached = match(item, true);
    if (cached?.picks) return await before(cached.picks, deadline) || [];
    if (!await slot(deadline)) return [];
    const entry = match(item);
    await before(entry.promise, deadline);
    const {type} = item;
    const id = Number(entry.id);
    if (!Number.isSafeInteger(id) || id <= 0 || Date.now() >= deadline) return [];
    if (!entry.picks && retryAt > Date.now()) return [];
    entry.picks ??= get(type + '/' + id + '/recommendations', {}, AbortSignal.timeout(3000))
      .then(data => {
        const picks = [], seen = new Set([id]);
        for (const row of list(data?.results).slice(0,20)) {
          if (!Number.isSafeInteger(row?.id) || row.id <= 0 || seen.has(row.id) ||
              row.adult !== false || (row.media_type && row.media_type !== type)) continue;
          const title = type === 'movie' ? row.title : row.name;
          const year = productionYear(row, type);
          if (!year || typeof title !== 'string' || !title.trim() || title.length > 200 ||
              /[\x00-\x1f\x7f]/.test(title)) continue;
          const original = type === 'movie' ? row.original_title : row.original_name;
          const originalTitle = typeof original === 'string' && original.length <= 200 &&
            !/[\x00-\x1f\x7f]/.test(original) && original.trim();
          picks.push({title:title.trim(), type, year, guid:'tmdb://' + row.id,
            ...(originalTitle && originalTitle !== title.trim() && {originalTitle})});
          seen.add(row.id);
        }
        return picks;
      }).catch(() => {
        entry.until = Math.min(entry.until, Date.now() + 60000);
        return [];
      });
    return await before(entry.picks, deadline) || [];
  }
  // Movie billing and season casts are separate. A TV series' latest credits
  // may refer to a completely different cast from the season actually watched.
  // Only public catalog data is shared between viewers, never watch time.
  function credits(path, deadline, season) {
    const hit = details.get(path);
    const now = Date.now();
    if (hit?.until > now) return hit.promise;
    // Reserve room for artwork. Pace uncached credits globally, without
    // queuing posters, gallery requests or hits behind a long season scan.
    const start = Math.max(now, nextCreditAt);
    if (retryAt > now || start >= deadline || start - now > 1500) return null;
    nextCreditAt = start + 125;
    if (details.size >= 256) details.delete(details.keys().next().value);
    const entry = { until:Infinity };
    async function load() {
      if (start > now) await wait(start - now);
      if (retryAt > Date.now() || Date.now() >= deadline) return null;
      const data = await get(path, { append_to_response:'credits' }, AbortSignal.timeout(3500));
      if (!data || (season != null && data.season_number !== season)) return null;
      const cast = people(data.credits?.cast);
      if (season == null) return { cast, countries:countries(data), genres:data.genres,
        collection:collection(data.belongs_to_collection),
        directors:people(data.credits?.crew, true) };
      return { cast, episodes:new Map(list(data.episodes)
        .filter(e => Number.isSafeInteger(e?.episode_number) && e.season_number === season)
        .map(e => [e.episode_number, { directors:people(e.crew, true), guests:people(e.guest_stars) }])) };
    }
    entry.promise = load().catch(() => null).then(result => {
      entry.until = Date.now() + (result ? 86400000 : 60000);
      return result;
    });
    details.set(path, entry);
    return entry.promise;
  }

  async function spotlight(item, seasons, deadline) {
    const entry = match(item);
    await entry.promise;
    if (!entry.id) return { reason:entry.reason };
    const path = item.type + '/' + entry.id;
    const movie = item.type === 'movie';
    const detail = movie || !entry.countries.length ? await credits(path, deadline) : null;
    if (Array.isArray(detail?.genres)) entry.genres = detail.genres;
    const origin = entry.countries.length ? entry.countries : detail?.countries || [];
    if (movie) return { work:path, countries:origin, cast:detail?.cast, directors:detail?.directors,
      collection:detail?.collection };
    const series = new Map();
    for (const number of seasons) {
      if (Date.now() >= deadline) break;
      const info = await credits(path + '/season/' + number, deadline, number);
      if (info) series.set(number, info);
    }
    return { work:path, countries:origin, series };
  }
  return { lookup: item => match(item).promise, select, genres, metadata, recommendations, spotlight,
    clear() { cache.clear(); details.clear(); } };
}
