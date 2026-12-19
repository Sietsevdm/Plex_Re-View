// Look up a movie or series once for both artwork sizes. Only the server sees credentials.
const normalized = title => String(title || '').normalize('NFKD').toLowerCase()
  .replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const image = (path, size) => typeof path === 'string' && /^\/[a-z\d_-]+\.(?:jpe?g|png|webp)$/i.test(path)
  ? `https://image.tmdb.org/t/p/w${size}${path}` : null;
const unique = items => items?.length === 1 ? items[0] : null;

// Legacy Plex agent GUIDs sometimes include the season and episode after the show ID.
function externalId(type, guid) {
  for (const value of Array.isArray(guid) ? guid : [guid]) {
    const ref = String(value).toLowerCase().split('?')[0].replace(/^com\.plexapp\.agents\./, '');
    const match = /^(\w+):\/\/(?:(movie|tv|show)\/)?(tt\d+|\d+)(\/\d+\/\d+)?$/.exec(ref);
    if (!match) continue;
    const [, source, kind, id, episode] = match;
    if (kind && (kind === 'movie') !== (type === 'movie')) continue;
    if (episode && type !== 'tv') continue;
    if (source === 'imdb' && id.startsWith('tt')) return { id, source: 'imdb_id' };
    if (!/^\d+$/.test(id)) continue;
    if (source === 'tmdb' || source === 'themoviedb') return { id };
    if (type === 'tv' && (source === 'tvdb' || source === 'thetvdb')) return { id, source: 'tvdb_id' };
  }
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

export function createTmdb({ token, apiKey } = {}) {
  token = token?.trim();
  apiKey = apiKey?.trim();
  const cache = new Map();
  let retryAt = 0;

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
      throw new Error('TMDB lookup failed');
    }
    return response.json();
  }

  async function resolve(type, external, { title, year, country }) {
    const signal = AbortSignal.timeout(3000);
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
      item = unique(results?.results?.filter(row =>
        (normalized(row[field]) === name || normalized(row['original_' + field]) === name)
        && (!year || row[tv ? 'first_air_date' : 'release_date']?.slice(0, 4) === year)
        && (!country || row.origin_country?.includes(country))));
    }
    const thumb = image(item?.poster_path, 500), art = image(item?.backdrop_path, 1280);
    return thumb || art ? { thumb, art } : null;
  }

  function lookup({ type, title, year, guid }) {
    if ((!token && !apiKey) || (type !== 'movie' && type !== 'tv')) return Promise.resolve(null);
    const external = externalId(type, guid);
    const terms = searchTerms(type, String(title || '').trim(), year);
    if (!external && !normalized(terms.title)) return Promise.resolve(null);
    const key = JSON.stringify([type, external || terms]);
    const entry = cache.get(key);
    if (entry?.until > Date.now()) return entry.promise;
    if (retryAt > Date.now()) return Promise.resolve(null);
    cache.delete(key);
    if (cache.size >= 512) cache.delete(cache.keys().next().value);
    const next = { until: Infinity };
    next.promise = resolve(type, external, terms).catch(() => null).then(result => {
      next.until = result ? Date.now() + 86400000 : retryAt > Date.now() ? retryAt : Date.now() + 60000;
      return result;
    });
    cache.set(key, next);
    return next.promise;
  }

  return { lookup, clear: () => cache.clear() };
}
