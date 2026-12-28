// Only the public catalog is requested from Watchpath. All personal
// progress is computed here, using verified accounts on the media servers.
import { dayKey, progress as percentComplete } from './stats.js';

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
    if (found && !/^(?:tt)?0+$/.test(found[2]))
      ids[({ themoviedb: 'tmdb', thetvdb: 'tvdb' })[found[1]] || found[1]] = found[2];
  }
  return ids;
}

async function readJson(url) {
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(5000) });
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

// A crossover can appear in more than one franchise. Require a common
// external identity and reject conflicting IDs even for identical titles.
function sameWork(a, b) {
  const shared = tags.filter(tag => a[tag] && b[tag]);
  return shared.length > 0 && shared.every(tag => String(a[tag]) === String(b[tag]));
}

// Require a nonconflicting provider ID or an unambiguous title within its
// media type, release year (movies) and season (TV). A later season's release
// year is different from the year the series began.
function candidatesFor(index, row) {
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
    found.push(entry);
  }
  return found;
}

// Restrict scans to movies and seasons in the catalog, including specials.
export function seasonsFor(catalog, row) {
  const entries = candidatesFor(catalog.index, row);
  if (row.media_type === 'movie') return entries.length ? [0] : [];
  return [...new Set(entries.flatMap(e => e.item.seasons || []))];
}

function match(index, row, availability) {
  const found = [];
  for (const entry of candidatesFor(index, row)) {
    const { n, item } = entry;
    let episode = 'film';
    if (n.type === 'tv') {
      const season = Number(row.parent_media_index), number = Number(row.media_index);
      if (row.parent_media_index == null || !Array.isArray(item.seasons) || !item.seasons.includes(season)
        || !Number.isInteger(number) || number < 1 || number > item.lastEpisode) continue;
      episode = (item === n ? season : n.seasons[0]) + '.' + number;
      episode = text(n.episodeAliases?.[episode]) || episode;
      if (Array.isArray(n.excludeEpisodes) && n.excludeEpisodes.includes(episode)) continue;
      // History alone must not invent an extra episode. A library listing
      // can verify one released since the catalog's count was published.
      if (availability && item.seasons.length === 1 && !n.excludeEpisodes && !n.episodeAliases
        && number > n.expected && !availability.get(n)?.has(episode)) continue;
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

// Watched flags can confirm current progress, but cannot date an import or
// distinguish a first finish from a rewatch. Require a dated finish for
// every entry, including each episode of a season, even if a shorter local
// season was sufficient to remove it from the unfinished shelf.
function completionDate(pack, progress, firstFinishes) {
  let latest = 0;
  for (const n of pack.nodes) {
    const done = progress.get(n), dates = firstFinishes.get(n);
    if (!done?.size || !dates) return null;
    if (n.type === 'tv') {
      if (!Number.isSafeInteger(n.expected) || n.expected < 1 || done.size < n.expected) return null;
      // An extra episode in the local library cannot stand in for a gap
      // in a regularly numbered season. Specials and curated groupings
      // may deliberately use nonconsecutive episode numbers.
      if (n.seasons.length === 1 && n.seasons[0] > 0 && !n.excludeEpisodes && !n.episodeAliases) {
        for (let i=1; i<=n.expected; i++) if (!done.has(n.seasons[0] + '.' + i)) return null;
      }
      const seasons = new Set([...done].map(id => Number(id.split('.')[0])));
      if (!n.seasons.every(s => seasons.has(s))) return null;
    }
    for (const id of done) {
      const end = dates.get(id);
      if (!end) return null;
      latest = Math.max(latest, end);
    }
  }
  return new Date(latest * 1000);
}

function summarize({packs, index}, rows, owner, year, register, url, libraries, partial) {
  const ids = new Set((Array.isArray(owner) ? owner : [owner]).map(String));
  const history = new Map();
  function track(pack) {
    if (!history.has(pack)) history.set(pack, { annual:0, seconds:0, progress:new Map() });
    return history.get(pack);
  }
  function entries(map, n) {
    if (!map.has(n)) map.set(n, new Set());
    return map.get(n);
  }
  function episodes(map, n) {
    if (!map.has(n)) map.set(n, new Map());
    return map.get(n);
  }

  // A played copy wins across editions and providers. An explicit unplayed
  // flag supersedes history only for this provider and this exact episode.
  const availability = new Map(), covered = new Map(), scannedSeasons = new Map();
  for (const library of libraries) {
    if (!ids.has(library.id)) continue;
    const source = new Map();
    covered.set(library.id, source);
    for (const row of library.rows) {
      for (const {pack, n, episode} of match(index, row)) {
        const flags = episodes(source, n);
        flags.set(episode, !!row.played || !!flags.get(episode));
        entries(availability, n).add(episode);
        // A timeout on another series or an absent second account cannot
        // invalidate a season whose full episode listing was returned.
        if (n.type === 'tv' && (!library.partial || row.seasonComplete))
          entries(scannedSeasons, n).add(Number(episode.split('.')[0]));
        if (row.played || row.started) {
          const item = track(pack);
          if (row.played) entries(item.progress, n).add(episode);
        }
      }
    }
  }
  const firstFinishes = new Map(), now = Date.now() / 1000;
  let tvSeconds = 0, seconds = 0;
  for (const row of rows) {
    if (!ids.has(String(row.user_id)) || !['episode','movie'].includes(row.media_type)) continue;
    const duration = Number(row.play_duration ?? row.duration);
    const at = Number(row.started || row.date);
    if (!Number.isFinite(duration) || duration <= 0) continue;
    const dated = at > 0 && at <= now;
    const date = new Date(at * 1000);
    const inYear = date.getFullYear() === year;
    if (dated && inYear) {
      seconds += duration;
      if (row.media_type === 'episode') tvSeconds += duration;
    }
    for (const {pack, n, episode} of match(index, row, availability)) {
      const flag = covered.get(String(row.user_id))?.get(n)?.get(episode);
      const finished = flag !== false && percentComplete(row) >= 90;
      if (finished && !partial) {
        const dates = episodes(firstFinishes, n);
        const end = Number.isSafeInteger(row.stopped) && row.stopped > at && row.stopped <= now
          ? row.stopped : at + duration;
        // An undated finish may precede a later, dated rewatch.
        dates.set(episode, dated && end <= now ? Math.min(dates.get(episode) ?? Infinity, end) : 0);
      }
      if (!dated) continue;
      const item = track(pack);
      if (!item.row || (inYear && !item.annual)) item.row = row;
      if (inYear) item.annual += duration;
      item.seconds += duration;
      if (finished) entries(item.progress, n).add(episode);
    }
  }

  if (!seconds && !history.size && !partial && !libraries.length) return null;
  const complete = covered.size === ids.size && libraries.every(l => !l.partial);
  const started = [...history.keys()].sort((a,b) =>
    history.get(b).annual - history.get(a).annual || history.get(b).seconds - history.get(a).seconds);
  const unfinished = [], unconfirmed = [], completed = [];
  for (const pack of started) {
    const { row, progress } = history.get(pack);
    const remaining = [], unknown = [];
    for (const n of pack.nodes) {
      const done = progress.get(n), available = availability.get(n);
      if (available?.size && [...available].some(e => !done?.has(e))) {
        remaining.push(n);
        continue;
      }
      if (n.type === 'tv' && n.seasons.length && n.seasons.every(s => scannedSeasons.get(n)?.has(s))) continue;
      const required = n.type === 'tv' ? Number(n.expected) || Infinity : 1;
      if ((done?.size || 0) < required) unknown.push(n);
    }
    // Missing evidence is neither proof of an unfinished title nor a
    // reason to recommend a franchise again. Keep the estimates separate.
    const next = remaining[0] || unknown[0];
    if (!next) {
      const date = !partial && completionDate(pack, progress, firstFinishes);
      if (date && date.getFullYear() === year) {
        completed.push({ id:pack.id, name:pack.name, total:pack.nodes.length,
          day:dayKey(date), poster:catalogPoster(pack.nodes[0], register) });
      }
      continue;
    }
    const verified = remaining.length > 0;
    if (partial && (!complete || !verified)) continue;
    const list = verified ? unfinished : unconfirmed;
    list.push({ id:pack.id, name:pack.name, total:pack.nodes.length,
      finished:pack.nodes.length - remaining.length - unknown.length, gap:label(pack, next), verified,
      unknown:unknown.map(n => label(pack,n)),
      poster:row ? artwork(row, register) : catalogPoster(next, register) });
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
  completed.sort((a,b) => b.day.localeCompare(a.day) || a.name.localeCompare(b.name));
  return { url, year, unfinished, unconfirmed, completed, suggestions, partial };
}

export function createWatchpath(env = process.env) {
  const raw = text(env.WATCHPATH_URL);
  if (!raw) return { catalog: async () => null, health: () => ({ status:'off' }) };
  const server = base(raw), url = base(text(env.WATCHPATH_PUBLIC_URL) || raw);
  let current = null, loading, refresh = 0, checkedAt, stale = false;
  return {
    url,
    health: () => ({ status:!current ? 'unavailable' : stale ? 'cached' : 'available', checkedAt }),
    async catalog(force = false) {
      if (!force && Date.now() < refresh) return current || { unavailable:true };
      if (!loading) loading = readCatalog(server).then(data => {
        // A manual connection check must not invalidate every other
        // viewer's library cache when the public catalog hasn't changed.
        if (!current || JSON.stringify(data.packs) !== JSON.stringify(current.packs)) current = data;
        checkedAt = Date.now();
        stale = false;
        refresh = checkedAt + 6 * 3600e3;
      }).catch(() => {
        // Keep a stale catalog when available. An outage must not block sign-in.
        stale = true;
        refresh = Date.now() + 60e3;
      }).finally(() => { loading = null; });
      if (!current || force) await loading;
      return current || { unavailable: true };
    },
    summary(catalog, rows, owner, year, register, libraries = [], partial = false) {
      if (!catalog) return null;
      if (catalog.unavailable) return { url, unavailable: true };
      return summarize(catalog, rows, owner, year, register, url, libraries, partial);
    },
  };
}
