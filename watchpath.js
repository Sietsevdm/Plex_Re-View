// Read Watchpath's public catalog, never its viewers or their saved progress.
// Only this catalog may be shared between Re-View sessions.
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

async function readCatalog(url) {
  const response = await fetch(url + 'catalog.json', { redirect: 'error', signal: AbortSignal.timeout(3000) });
  if (!response.ok) throw new Error('Watchpath unavailable');
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    if ((size += chunk.length) > 4 * 1024 * 1024) throw new Error('Watchpath catalog too large');
    chunks.push(chunk);
  }
  const data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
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

function summarize({packs, index}, rows, owner, year, register, url) {
  const history = new Map();
  let tvSeconds = 0, seconds = 0;
  for (const row of rows) {
    if (String(row.user_id) !== String(owner) || !['episode','movie'].includes(row.media_type)
      || new Date(Number(row.started || row.date) * 1000).getFullYear() !== year) continue;
    const duration = Number(row.play_duration ?? row.duration);
    if (!(duration > 0)) continue;
    seconds += duration;
    const tv = row.media_type === 'episode';
    if (tv) tvSeconds += duration;
    for (const {pack, n, episode} of match(index, row)) {
      const item = history.get(pack) || { seconds: 0, row, progress: new Map() };
      item.seconds += duration;
      const done = item.progress.get(n) || new Set();
      if (Number(row.percent_complete) >= 90) done.add(episode);
      item.progress.set(n, done);
      history.set(pack, item);
    }
  }

  if (!seconds) return null;
  const started = [...history.keys()].sort((a,b) => history.get(b).seconds - history.get(a).seconds);
  const unfinished = [];
  for (const pack of started) {
    const { row, progress } = history.get(pack);
    const gaps = pack.nodes.filter(n => (progress.get(n)?.size || 0) < (n.type === 'tv' ? Number(n.expected) || Infinity : 1));
    if (gaps.length) unfinished.push({ id: pack.id, name: pack.name, total: pack.nodes.length,
      finished: pack.nodes.length - gaps.length, gap: label(pack, gaps[0]), poster: artwork(row, register) });
  }

  const suggestions = packs.filter(p => !history.has(p)).map(p => {
    const similar = started.find(other => themes.some(group => group.has(other.id) && group.has(p.id)));
    const tvRatio = p.nodes.filter(n => n.type === 'tv').length / p.nodes.length;
    const affinity = 1 - Math.abs(tvRatio - tvSeconds / seconds);
    const score = affinity + (similar ? 2 + history.get(similar).seconds / seconds : 0);
    const reason = similar ? 'Because you watched ' + similar.name
      : tvRatio > .5 ? 'A series to settle into' : 'For your next movie night';
    return { score, pick: { id: p.id, name: p.name, first: label(p, p.nodes[0]), reason } };
  }).sort((a,b) => b.score - a.score).slice(0, 3).map(item => item.pick);
  return { url, year, unfinished, suggestions };
}

export function createWatchpath(env = process.env) {
  const raw = text(env.WATCHPATH_URL);
  if (!raw) return { catalog: async () => null };
  const server = base(raw), url = base(text(env.WATCHPATH_PUBLIC_URL) || raw);
  let current = null, loading, refresh = 0;
  return {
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
    summary(catalog, rows, owner, year, register) {
      if (!catalog) return null;
      if (catalog.unavailable) return { url, unavailable: true };
      return summarize(catalog, rows, owner, year, register, url);
    },
  };
}
