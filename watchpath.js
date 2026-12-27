import { createHmac } from 'node:crypto';

// Only the public catalog is cached across viewers. Fetch consented progress
// separately on each refresh, including after a link, unlink or revocation.
const text = value => typeof value === 'string' ? value.trim() : '';
const normalized = value => text(value).normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
const showTitle = title => title.replace(/\s*\((?:Seasons? [\d–-]+|Final specials|Pilot)\)$/i, '');
const tags = ['imdb', 'tmdb', 'tvdb'];

function base(value) {
  const url = new URL(value);
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || /[?#]/.test(value))
    throw new Error('Invalid Watchpath address');
  url.pathname = url.pathname.replace(/\/+$/, '') + '/';
  return url.href;
}

function providers(row, tv) {
  const refs = tv ? [row.grandparent_guid, row.grandparent_guids] : [row.guid, row.guids];
  const ids = {};
  for (const ref of refs.flat()) {
    const guid = text(ref?.id || ref).toLowerCase().replace(/^com\.plexapp\.agents\./, '');
    const found = /^(imdb|tmdb|themoviedb|tvdb|thetvdb):\/\/(?:(?:movie|tv|show)\/)?(tt\d+|\d+)(?:\?|$)/.exec(guid);
    if (found) ids[({ themoviedb: 'tmdb', thetvdb: 'tvdb' })[found[1]] || found[1]] = found[2];
  }
  return ids;
}

async function readJson(url, options = {}) {
  const response = await fetch(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(5000) });
  if (!response.ok) throw new Error('Watchpath unavailable');
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    if ((size += chunk.length) > 4 * 1024 * 1024) throw new Error('Watchpath catalog too large');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

async function readCatalog(url) {
  const data = await readJson(url + 'catalog.json');
  if (!Array.isArray(data)) throw new Error('Invalid Watchpath catalog');
  const packs = [], index = new Map(), seen = new Set();
  function add(key, entry) {
    if (!index.has(key)) index.set(key, new Set());
    index.get(key).add(entry);
  }
  for (const p of data) {
    if (!text(p?.name) || !/^[a-z0-9_-]+$/i.test(text(p.id)) || seen.has(p.id) || !Array.isArray(p.nodes)) continue;
    const valid = p.nodes.filter(n => n && ['movie','tv'].includes(n.type) && text(n.title) && text(n.key)
      && (n.type === 'movie' || Array.isArray(n.seasons)));
    if (valid.length < 2 || valid.length !== p.nodes.length) continue;
    const byKey = new Map(valid.map(n => [n.key, n]));
    const order = p.routes?.release?.keys;
    const nodes = Array.isArray(order) && order.length === valid.length && new Set(order).size === valid.length
      && order.every(key => byKey.has(key)) ? order.map(key => byKey.get(key)) : valid;
    const pack = { id: p.id, name: p.name, nodes };
    packs.push(pack);
    seen.add(p.id);
    for (const n of nodes) {
      const title = n.type === 'tv' ? showTitle(n.title) : n.title;
      for (const item of [n, n.alternate].filter(Boolean)) {
        const entry = { pack, n, item };
        if (item === n) add(n.type + '/' + normalized(title), entry);
        for (const tag of tags) if (item[tag]) add(n.type + '/' + tag + '/' + item[tag], entry);
      }
    }
  }
  if (!packs.length) throw new Error('No usable Watchpath franchises');
  return { packs, index };
}

// IDs come exclusively from authenticated sessions and the verified link store.
// The same default profile ID can occur in many different Silo households.
async function readProgress(server, secret, {plexId, siloId}) {
  if (!secret) return { status: 'history' };
  if (secret.length < 32) return { status: 'offline' };
  const key = id => createHmac('sha256', secret).update('re-view:v1:' + id).digest('hex');
  const requested = {};
  if (plexId) requested.plex = key(plexId);
  if (siloId) requested.silo = key(siloId);
  if (!Object.keys(requested).length) return { status:'history' };
  try {
    const data = await readJson(server + 'integrations/re-view/progress', {
      method:'POST', headers:{ 'Content-Type':'application/json', Authorization:'Bearer ' + secret },
      body:JSON.stringify(requested)
    });
    const { providers, syncedAt, franchises } = data;
    if (data.version !== 1 || !Array.isArray(providers) || !Array.isArray(franchises)
        || !providers.every(p => typeof p === 'string' && Object.hasOwn(requested,p))
        || providers.length !== new Set(providers).size) throw new Error();
    if (!providers.length) return { status:'consent' };
    if (!Number.isSafeInteger(syncedAt) || syncedAt <= 0 || syncedAt > Date.now()+86400000) throw new Error();
    const byId = new Map();
    for (const f of franchises) {
      if (typeof f.id !== 'string' || byId.has(f.id) || !Array.isArray(f.available)
          || !Array.isArray(f.watched) || typeof f.started !== 'boolean'
          || !f.episodes || typeof f.episodes !== 'object'
          || !Object.values(f.episodes).every(list => Array.isArray(list) && list.every(e => typeof e === 'string' && /^\d+\.\d+$/.test(e)))) throw new Error();
      byId.set(f.id, f);
    }
    return { status:providers.length === Object.keys(requested).length ? 'synced' : 'mixed', providers, syncedAt, byId };
  } catch {
    // A previous Watchpath release, bad key, malformed reply or an outage
    // should never disclose upstream errors or prevent a history-based recap.
    return { status:'offline' };
  }
}

// A crossover can appear in more than one franchise. Require a common
// external identity and reject conflicting IDs even for identical titles.
function sameWork(a, b) {
  const shared = tags.filter(tag => a[tag] && b[tag]);
  return shared.length > 0 && shared.every(tag => String(a[tag]) === String(b[tag]));
}

// Require a nonconflicting provider ID or an unambiguous title within its
// media type, release year (movies) and season (TV). A later season's release
// year is different from the year the series began.
function match(index, row) {
  const tv = row.media_type === 'episode', prefix = tv ? 'tv/' : 'movie/';
  const ids = providers(row, tv);
  const hits = new Set();
  for (const tag of Object.keys(ids)) {
    for (const entry of index.get(prefix + tag + '/' + ids[tag]) || []) hits.add(entry);
  }
  const fallback = normalized(tv ? row.grandparent_title : row.title);
  const candidates = hits.size ? hits : index.get(prefix + fallback);
  if (!candidates) return [];
  const found = [];
  for (const entry of candidates) {
    const { n, item } = entry;
    if (tags.some(tag => item[tag] && ids[tag] && String(item[tag]) !== ids[tag])) continue;
    if (!tv && !hits.size && Number(row.year) && n.year && Number(n.year) !== Number(row.year)) continue;
    let episode = 'film';
    if (tv) {
      const season = Number(row.parent_media_index), number = Number(row.media_index);
      if (row.parent_media_index == null || !Array.isArray(item.seasons) || !item.seasons.includes(season)
        || !Number.isInteger(number) || number < 1 || number > item.lastEpisode) continue;
      if (item.seasons.length === 1 && !n.excludeEpisodes && !n.episodeAliases && number > n.expected) continue;
      episode = season + '.' + number;
      episode = text(n.episodeAliases?.[episode]) || episode;
      if (Array.isArray(n.excludeEpisodes) && n.excludeEpisodes.includes(episode)) continue;
    }
    if (found.some(other => other.n === n)) continue;
    if (found.some(other => other.pack === entry.pack || !sameWork(other.item, item))) return [];
    found.push({ ...entry, episode });
  }
  return found;
}

// Editorial groupings are a preference signal only. Titles and watch orders
// always come from the configured server, including newly added franchises.
const themes = [
  'starwars startrek dune stargate battlestar alien-predator terminator apes transformers monsterverse',
  'mcu xmen dceu arrowverse',
  'witcher game-of-thrones harry-potter middle-earth dark-crystal hunger-games',
  'breaking-bad power-universe sopranos godfather fargo dexter hannibal twin-peaks',
  'walking-dead vampire-diaries american-horror-story it conjuring insidious exorcist the-omen paranormal-activity',
  'saw final-destination texas-chainsaw purge x-trilogy orphan quiet-place the-thing',
  'john-wick mad-max fast-and-furious kingsman death-race indiana-jones mummy underworld',
  'ncis inspector-morse prime-suspect',
  'big-bang ted wet-hot-american-summer grease dumb-and-dumber tremors',
  'yellowstone lonesome-dove outlander bridgerton spartacus',
].map(group => new Set(group.split(' ')));

function artwork(row, register) {
  const tv = row.media_type === 'episode', type = tv ? 'tv' : 'movie';
  const [title, key, year] = tv ? [row.grandparent_title, row.grandparent_rating_key, row.grandparent_year]
    : [row.title, row.rating_key, row.year];
  if (!text(title)) return { title: 'Untitled' };
  const thumb = /^\d+$/.test(key) ? '/library/metadata/' + key + '/thumb' : null;
  const guid = Object.entries(providers(row, tv)).map(([tag, value]) => tag + '://' + value);
  return { title, thumb, artRef: register?.({ type, title, year, thumb, guid }) };
}

function label(pack, node) {
  // Some release orders include both an original film and its remake.
  return Number.isInteger(node.year) && pack.nodes.some(other => other !== node && other.title === node.title)
    ? node.title + ' (' + node.year + ')' : node.title;
}

function catalogPoster(node, register) {
  const tv = node.type === 'tv';
  const title = tv ? showTitle(node.title) : node.title;
  const guid = tags.filter(tag => node[tag]).map(tag => tag + '://' + node[tag]);
  return { title, artRef:register?.({type:tv?'tv':'movie', title, year:tv?undefined:node.year, guid}) };
}

function summarize({packs, index}, rows, owner, year, register, url, sync, partial) {
  const ids = new Set((Array.isArray(owner) ? owner : [owner]).map(String));
  const history = new Map();
  function track(pack) {
    if (!history.has(pack)) history.set(pack, { annual:0, seconds:0, progress:new Map() });
    return history.get(pack);
  }
  let tvSeconds = 0, seconds = 0;
  for (const row of rows) {
    if (!ids.has(String(row.user_id)) || !['episode','movie'].includes(row.media_type)) continue;
    const duration = Number(row.play_duration ?? row.duration);
    const date = new Date(Number(row.started || row.date) * 1000);
    if (!Number.isFinite(duration) || duration <= 0 || !Number.isFinite(date.getTime())) continue;
    const inYear = date.getFullYear() === year;
    if (inYear) {
      seconds += duration;
      if (row.media_type === 'episode') tvSeconds += duration;
    }
    for (const {pack, n, episode} of match(index, row)) {
      const item = track(pack);
      if (!item.row || (inYear && !item.annual)) item.row = row;
      if (inYear) item.annual += duration;
      item.seconds += duration;
      // The library snapshot is authoritative for entries it can see. Keep
      // fallback plays for unavailable entries and providers without a snapshot.
      const source = String(row.user_id).startsWith('silo:') ? 'silo' : 'plex';
      if (sync.providers?.includes(source) && sync.byId.get(pack.id)?.available.includes(n.key)) continue;
      const done = item.progress.get(n) || new Set();
      const percent = Number(row.percent_complete);
      if (percent >= 90 && percent <= 100) done.add(episode);
      item.progress.set(n, done);
    }
  }

  for (const pack of packs) {
    const remote = sync.byId?.get(pack.id);
    if (!remote || !(remote.started || remote.watched.length || Object.keys(remote.episodes).length)) continue;
    const item = track(pack);
    for (const n of pack.nodes) {
      const watched = remote.episodes[n.key];
      if (!Array.isArray(watched)) continue;
      const done = item.progress.get(n) || new Set();
      for (const id of watched) done.add(id);
      item.progress.set(n, done);
    }
  }

  if (!seconds && !history.size && !partial && sync.status === 'history') return null;
  const started = [...history.keys()].sort((a,b) =>
    history.get(b).annual - history.get(a).annual || history.get(b).seconds - history.get(a).seconds);
  const unfinished = [];
  for (const pack of started) {
    const { row, progress } = history.get(pack);
    const remote = sync.byId?.get(pack.id);
    const gaps = pack.nodes.filter(n => {
      if (remote?.watched.includes(n.key)) return false;
      // The guide knows the library's real episode count, including extra
      // episodes the static catalog may not yet list.
      if (sync.status === 'synced' && remote?.available.includes(n.key)) return true;
      const required = n.type === 'tv' ? Number(n.expected) || Infinity : 1;
      return (progress.get(n)?.size || 0) < required;
    });
    if (!gaps.length) continue;
    // With missing history, avoid inventing a next step from an unknown gap.
    if (partial && (sync.status !== 'synced' || !remote?.available.includes(gaps[0].key))) continue;
    unfinished.push({ id:pack.id, name:pack.name, total:pack.nodes.length,
      finished:pack.nodes.length - gaps.length, gap:label(pack, gaps[0]), verified:!!remote?.available.includes(gaps[0].key),
      poster:row ? artwork(row, register) : catalogPoster(gaps[0], register) });
  }

  const suggestions = (partial ? [] : packs.filter(p => !history.has(p))).map(p => {
    const similar = started.find(other => themes.some(group => group.has(other.id) && group.has(p.id)));
    const tvRatio = p.nodes.filter(n => n.type === 'tv').length / p.nodes.length;
    const affinity = 1 - Math.abs(tvRatio - (seconds ? tvSeconds / seconds : .5));
    const score = affinity + (similar ? 2 + history.get(similar).annual / (seconds || 1) : 0);
    const reason = similar ? 'Because you watched ' + similar.name
      : tvRatio > .5 ? 'A series to settle into' : 'For your next movie night';
    return { score, pick: { id: p.id, name: p.name, first: label(p, p.nodes[0]), reason } };
  }).sort((a,b) => b.score - a.score).slice(0, 3).map(item => item.pick);
  const { status, providers, syncedAt } = sync;
  return { url, year, unfinished, suggestions, partial, sync:{ status, providers, syncedAt } };
}

export function createWatchpath(env = process.env) {
  const raw = text(env.WATCHPATH_URL);
  if (!raw) return { catalog: async () => null };
  const server = base(raw), url = base(text(env.WATCHPATH_PUBLIC_URL) || raw);
  const secret = text(env.WATCHPATH_SYNC_SECRET);
  let current = null, loading, refresh = 0;
  return {
    url,
    progress: ids => readProgress(server, secret, ids),
    async catalog() {
      if (Date.now() < refresh) return current;
      if (!loading) loading = readCatalog(server).then(data => {
        current = data;
        refresh = Date.now() + 6 * 3600e3;
      }).catch(() => {
        // Keep a stale catalog when available. An outage must not block sign-in.
        refresh = Date.now() + 60e3;
      }).finally(() => { loading = null; });
      if (!current) await loading;
      return current || { unavailable: true };
    },
    summary(catalog, rows, owner, year, register, sync = {status:'history'}, partial = false) {
      if (!catalog) return null;
      if (catalog.unavailable) return { url, unavailable: true };
      return summarize(catalog, rows, owner, year, register, url, sync, partial);
    },
  };
}
