import http from 'node:http';
import crypto from 'node:crypto';
import { readFileSync } from 'node:fs';
import { gzipSync, gzip } from 'node:zlib';
import { promisify } from 'node:util';
import { historyCache } from './history-cache.js';
import { buildOtherSide, buildSpotlight } from './spotlight.js';
import { buildWrapped, buildLeaderboard, buildOnThisDay, buildArchive, bandwidthByYear, emptySplit } from './stats.js';
import { createSilo } from './silo.js';
import { createSiloLogin } from './silo-login.js';
import { combine, defaultSettings, profileStore, settingsStore } from './sources.js';
import { createArtwork } from './artwork.js';
import { createWatchpath } from './watchpath.js';
import { createWatchpathStore, preloadWatchpath } from './watchpath-store.js';
import { lifetimeHistory, titleHistory } from './lifetime.js';
import { buildRetrospective } from './retrospective.js';
import { recommend } from './recommendations.js';
import { librarySessions, plexAccess, restorePlexAccess, siloAccess } from './library-access.js';
import { createSessionStore } from './session-store.js';
import { playbackStore } from './playback-store.js';
import { serveTrailer } from './trailers.js';

const { TAUTULLI_URL, TAUTULLI_API_KEY, PORT = 8080, ADMIN_USERS = '', PLEX_URL, PLEX_TOKEN } = process.env;
if (!TAUTULLI_URL || !TAUTULLI_API_KEY) {
  console.error('TAUTULLI_URL and TAUTULLI_API_KEY are required');
  process.exit(1);
}
const SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
if (!process.env.SESSION_SECRET) console.warn('SESSION_SECRET not set: everyone gets logged out on restart');
const CLIENT_ID = 'plex-re-view-' + crypto.createHash('sha256').update('client' + SECRET).digest('hex').slice(0, 16);
const PLEX_HEADERS = { Accept: 'application/json', 'X-Plex-Product': 'Re-View', 'X-Plex-Client-Identifier': CLIENT_ID,
  'X-Plex-Platform':'Web', 'X-Plex-Version':'1.0' };
const siloURL = process.env.SILO_URL?.trim(), siloKey = process.env.SILO_API_KEY?.trim();
if (!!siloURL !== !!siloKey) console.warn('Set both SILO_URL and SILO_API_KEY to enable Silo. Continuing with Plex.');
const silo = siloURL && siloKey ? createSilo({ url: siloURL, apiKey: siloKey }) : null;
const watchpath = createWatchpath();
const dataDirectory = process.env.RE_VIEW_DATA_DIR || 'data';
const links = silo && profileStore(dataDirectory, TAUTULLI_URL, siloURL);
const preferences = settingsStore(dataDirectory, TAUTULLI_URL, silo && siloURL);
const playback = playbackStore(dataDirectory, TAUTULLI_URL, silo && siloURL);
const siloLogin = silo && /^true$/i.test(process.env.SILO_LOGIN?.trim()) ? createSiloLogin({
  url: siloURL, publicUrl: process.env.SILO_PUBLIC_URL?.trim(),
}) : null;
const sessions = createSessionStore({
  directory:dataDirectory, secret:process.env.SESSION_SECRET, tautulliURL:TAUTULLI_URL,
  plexURL:PLEX_URL, siloURL:siloLogin ? siloURL : null, links, libraries:!!watchpath.url,
});
const libraries = librarySessions({
  store:sessions,
  invalidate:key => guideSnapshots.delete(key),
  restore:({id, credentials}) => id.startsWith('silo:')
    ? siloAccess(siloURL, credentials) : restorePlexAccess(PLEX_URL, PLEX_HEADERS, credentials),
});
// Only these files are public. Keep sample profiles and their artwork out of the web root.
const files = new Map([
  ['/', 'text/html; charset=utf-8'],
  ['/cinema.css', 'text/css; charset=utf-8'],
  ['/reel.css', 'text/css; charset=utf-8'],
  ['/reel.js', 'text/javascript; charset=utf-8'],
  ['/finale.js', 'text/javascript; charset=utf-8'],
  ['/assets/pilot-graveyard.jpg', 'image/jpeg'],
  ['/profiles.css', 'text/css; charset=utf-8'],
  ['/traffic.css', 'text/css; charset=utf-8'],
  ['/collection.css', 'text/css; charset=utf-8'],
  ['/sharing.css', 'text/css; charset=utf-8'],
  ['/watchpath.css', 'text/css; charset=utf-8'],
  ['/collection.js', 'text/javascript; charset=utf-8'],
  ['/settings.css', 'text/css; charset=utf-8'],
  ['/settings.js', 'text/javascript; charset=utf-8'],
  ['/playback.js', 'text/javascript; charset=utf-8'],
  ['/playback.css', 'text/css; charset=utf-8'],
  ['/encore.js', 'text/javascript; charset=utf-8'],
  ['/encore.css', 'text/css; charset=utf-8'],
  ['/compare.css', 'text/css; charset=utf-8'],
  ['/compare.js', 'text/javascript; charset=utf-8'],
  ['/credits.css', 'text/css; charset=utf-8'],
  ['/credits.js', 'text/javascript; charset=utf-8'],
  ['/countries.js', 'text/javascript; charset=utf-8'],
  ['/studio.css', 'text/css; charset=utf-8'],
  ['/studio.js', 'text/javascript; charset=utf-8'],
  ['/eras.js', 'text/javascript; charset=utf-8'],
  ['/quiz.js', 'text/javascript; charset=utf-8'],
  ['/warmup.js', 'text/javascript; charset=utf-8'],
  ['/rabbit.js', 'text/javascript; charset=utf-8'],
  ['/eras.css', 'text/css; charset=utf-8'],
  ['/quiz.css', 'text/css; charset=utf-8'],
  ['/warmup.css', 'text/css; charset=utf-8'],
  ['/rabbit.css', 'text/css; charset=utf-8'],
  ['/library.js', 'text/javascript; charset=utf-8'],
  ['/library.css', 'text/css; charset=utf-8'],
  ['/projector.css', 'text/css; charset=utf-8'],
  ['/projector.js', 'text/javascript; charset=utf-8'],
  ['/watchpath.js', 'text/javascript; charset=utf-8'],
  ['/profiles.js', 'text/javascript; charset=utf-8'],
  ['/traffic.js', 'text/javascript; charset=utf-8'],
  ['/live.js', 'text/javascript; charset=utf-8'],
  ['/card.js', 'text/javascript; charset=utf-8'],
  ['/atmosphere.js', 'text/javascript; charset=utf-8'],
  ['/cinema.js', 'text/javascript; charset=utf-8'],
  ['/logo.svg', 'image/svg+xml'],
  ['/favicon.png', 'image/png'],
  ['/assets/dunes.jpg', 'image/jpeg'],
  ['/assets/year-in-film-2026.jpg', 'image/jpeg'],
  ['/assets/night-owl.jpg', 'image/jpeg'],
  ['/assets/viewing-evolution.jpg', 'image/jpeg'],
  ['/assets/viewing-personality.jpg', 'image/jpeg'],
  ['/assets/portrait-marathon.jpg', 'image/jpeg'],
  ['/assets/portrait-explorer.jpg', 'image/jpeg'],
  ['/assets/portrait-night.jpg', 'image/jpeg'],
  ['/assets/portrait-rewind.jpg', 'image/jpeg'],
  ['/assets/prize-slate.jpg', 'image/jpeg'],
  ['/assets/prize-ticket.jpg', 'image/jpeg'],
  ['/assets/prize-reel.jpg', 'image/jpeg'],
  ['/assets/prize-camera.jpg', 'image/jpeg'],
  ['/assets/prize-crown.jpg', 'image/jpeg'],
  ['/assets/back-from-grave.jpg', 'image/jpeg'],
  ['/assets/comfort-show.jpg', 'image/jpeg'],
  ['/assets/rewatch-king.jpg', 'image/jpeg'],
  ['/assets/graveyard-empty.jpg', 'image/jpeg'],
  ['/assets/graveyard-lone.jpg', 'image/jpeg'],
  ['/assets/graveyard.jpg', 'image/jpeg'],
  ['/assets/graveyard-crowded.jpg', 'image/jpeg'],
  ['/assets/graveyard-overflow.jpg', 'image/jpeg'],
  ['/assets/transcode-relaxed.jpg', 'image/jpeg'],
  ['/assets/transcode-balanced.jpg', 'image/jpeg'],
  ['/assets/transcode-mild.jpg', 'image/jpeg'],
  ['/assets/transcode.jpg', 'image/jpeg'],
  ['/assets/transcode-overloaded.jpg', 'image/jpeg'],
  ['/assets/tmdb.svg', 'image/svg+xml'],
  ['/assets/silo-mark.svg', 'image/svg+xml'],
  ['/assets/anton-latin-400-normal.woff2', 'font/woff2'],
  ['/assets/inter-latin-wght-normal.woff2', 'font/woff2'],
  ['/assets/Anton-LICENSE.txt', 'text/plain; charset=utf-8'],
  ['/assets/Inter-LICENSE.txt', 'text/plain; charset=utf-8'],
].map(([path, type]) => {
  const name = path === '/' ? '/index.html' : path;
  const data = readFileSync(new URL('./public' + name, import.meta.url));
  const cache = /\.(woff2|svg|png|jpg)$/.test(path) ? 'public, max-age=86400' : 'no-cache';
  const etag='W/"'+crypto.createHash('sha256').update(data).digest('base64url')+'"';
  const compressed=data.length>1024 && type.startsWith('text/') ? gzipSync(data) : null;
  return [path, { data, type, cache, etag, compressed }];
}));

const httpErr = (status, message) => Object.assign(new Error(message), { status });

// --- signed cookies: name=value.expiry.hmac ---
const sessionSeconds = 30 * 86400;
const sign = v => crypto.createHmac('sha256', SECRET).update(v).digest('base64url');
function setCookie(req, res, name, value, ttl) {
  const v = `${value}.${Date.now() + ttl * 1000}`;
  const secure = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
  const signed = ttl ? `${v}.${sign(name + v)}` : '';
  const cookie = `${name}=${signed}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${ttl}${secure}`;
  const existing = res.getHeader?.('Set-Cookie');
  res.setHeader('Set-Cookie', existing ? [existing, cookie].flat() : cookie);
  return signed;
}
function getCookie(req, name, full = false) {
  const raw = new RegExp(`(?:^|;\\s*)${name}=([^;]+)`).exec(req.headers.cookie || '')?.[1];
  if (!raw) return null;
  const parts = raw.split('.');
  if (parts.length !== 3) return null;
  const [value, exp, sig] = parts;
  const good = sign(`${name}${value}.${exp}`);
  if (Buffer.byteLength(sig) !== good.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good))) return null;
  return Date.now() < Number(exp) ? (full ? raw : value) : null;
}
function auth(req) {
  const viewer = sessions.viewer(getCookie(req, 'rv', true));
  if (!viewer) throw httpErr(401, 'Not logged in');
  return viewer;
}
function endSession(req) {
  const cookie = getCookie(req, 'rv', true);
  if (!cookie) return;
  try { sessions.logout(cookie); }
  finally { libraries.drop(cookie); guideSnapshots.delete(sessions.key(cookie)); }
}
function beginSession(req, res, viewer, spoilers) {
  // Only a completed primary sign-in can change the preference. The
  // authenticated identity determines the owner, including a verified pair.
  playback.signIn(ownPair(viewer, links?.read()) || [viewer.id], spoilers);
  endSession(req);
  const id = viewer.provider + '-' + crypto.randomBytes(32).toString('base64url');
  const cookie = setCookie(req, res, 'rv', id, sessionSeconds);
  sessions.login(cookie, viewer);
  return cookie;
}

// A profile link grants access to a shared recap, never to the other
// provider's permissions. Resolve the current link on every request.
function ownPair(viewer, pairs) {
  if (!pairs) return;
  if (viewer.provider === 'plex') {
    if (pairs.has(viewer.id)) return [viewer.id, pairs.get(viewer.id)];
  } else {
    for (const pair of pairs) if (pair[1] === viewer.id) return pair;
  }
}

const linkVersions = new Map();
let pairingRevision = 0;
async function identity(req) {
  return identify(auth(req));
}
async function identify(viewer) {
  const pairs = links?.read(), pair = ownPair(viewer, pairs);
  const revision = linkVersions.get(viewer.id);
  // Keep the link available for self-unlink even if the Plex account was removed.
  const self = viewer.provider === 'silo' && pair && await findUser(pair[0]) ? pair[0] : viewer.id;
  const artworkOwner = pair ? JSON.stringify([viewer.id, self, pair]) : viewer.id;
  return { viewer, self, pairs, pair, revision, artworkOwner };
}

// --- upstreams ---
const tautulliUrl = (cmd, params = {}) =>
  `${TAUTULLI_URL.replace(/\/+$/, '')}/api/v2?${new URLSearchParams({ apikey: TAUTULLI_API_KEY, cmd, ...params })}`;

const artwork = createArtwork({
  directory:dataDirectory, cacheMB:process.env.TMDB_CACHE_MB,
  token: process.env.TMDB_READ_TOKEN?.trim(), apiKey: process.env.TMDB_API_KEY?.trim(),
  plexUrl: PLEX_URL, plexToken: PLEX_TOKEN, tautulliUrl, sign,
});
const guideSnapshots = createWatchpathStore({
  directory:dataDirectory, url:watchpath.url, artwork, sessions, libraries, links,
});
// Report each problem once per refresh. Never log the title, viewer, URL or credential.
const artworkWarnings = new Set();

async function tautulli(cmd, params, signal) {
  const j = await (await fetch(tautulliUrl(cmd, params), { signal })).json();
  if (j.response?.result !== 'success') throw new Error(`Tautulli ${cmd} failed: ${j.response?.message}`);
  return j.response.data;
}

async function plex(path, opts = {}) {
  const r = await fetch('https://plex.tv/api/v2' + path, { ...opts, redirect:'error', headers: { ...PLEX_HEADERS, ...opts.headers } });
  if (!r.ok) throw httpErr(r.status === 404 ? 410 : 502, `Plex answered ${r.status}`);
  return r.json();
}

const cache = new Map();
function cached(key, ms, fn, refresh = false) {
  const hit = cache.get(key);
  if (hit && hit.until > Date.now() && (!refresh || hit.pending)) return hit.p;
  const p = fn();
  const entry = { until: Date.now() + ms, p, pending:true };
  cache.set(key, entry);
  const drop = () => { if (cache.get(key) === entry) cache.delete(key); };
  if (key.startsWith('watchpath:')) setTimeout(drop, ms).unref();
  p.then(() => { entry.pending = false; }, drop);
  return p;
}

const users = () => cached('users', 5 * 60e3, () => tautulli('get_users'));
const findUser = async id => (await users()).find(u => String(u.user_id) === String(id));
// Tautulli flags the server owner; ADMIN_USERS (comma-separated Plex usernames) adds more admins.
const admins = ADMIN_USERS.toLowerCase().split(',').map(s => s.trim()).filter(Boolean);
const isAdmin = u => Boolean(u && (Number(u.is_admin) || admins.includes(String(u.username).toLowerCase())));
async function requireAdmin(req) {
  const viewer = auth(req);
  if (viewer.provider !== 'plex' || !isAdmin(await findUser(viewer.id))) throw httpErr(403, 'Admins only. Nice try though.');
}
function parseYear(url) {
  const year = Number(url.searchParams.get('year'));
  if (!Number.isInteger(year) || year < 2000 || year > new Date().getFullYear()) throw httpErr(400, 'Bad year');
  return year;
}

// shortcut: loads the whole server's year into memory in one call; fine for home servers, page it if you have 100k+ plays/year.
const annual = historyCache();
const history = year => annual.get('plex',year,async () =>
  (await tautulli('get_history', { after: `${year - 1}-12-31`, before: `${year + 1}-01-01`, length: 1e6, grouping: 1 },AbortSignal.timeout(60000))).data);

// Data streamed comes from Plex's own bandwidth statistics (needs Plex Pass + the owner's token); Tautulli doesn't record it.
// timespan=1 = monthly buckets, no date filter = everything Plex still has.
async function plexServer(path, headers = {}) {
  const r = await fetch(`${PLEX_URL.replace(/\/+$/, '')}${path}`, { headers: { Accept: 'application/json', 'X-Plex-Token': PLEX_TOKEN, ...headers } });
  if (!r.ok) throw httpErr(502, `Plex answered ${r.status} for ${path.split('?')[0]}`);
  return (await r.json()).MediaContainer || {};
}
const bandwidth = () => cached('bandwidth', 10 * 60e3, async () => {
  const mc = await plexServer('/statistics/bandwidth?timespan=1')
    .catch(() => { throw httpErr(502, "Plex refused the bandwidth statistics. They need Plex Pass and the server owner's token."); });
  return bandwidthByYear(mc.StatisticsBandwidth || []);
});

const yearStart = year => new Date(year, 0, 1).getTime() / 1000;

// Plex's >> and << filters are strict. Include the first second of the year and exclude the next January.
async function libraryAdditions(selectedYear) {
  const year = selectedYear ?? new Date().getFullYear();
  const dates = selectedYear ? `addedAt>>=${yearStart(year) - 1}&addedAt<<=${yearStart(year + 1)}` : `addedAt>>=${yearStart(year)}`;
  const count = async type => {
    const { totalSize } = await plexServer(`/library/all?type=${type}&${dates}`, { 'X-Plex-Container-Start': 0, 'X-Plex-Container-Size': 0 });
    if (selectedYear && (totalSize == null || !Number.isSafeInteger(Number(totalSize)) || totalSize < 0)) throw new Error('Invalid Plex library count');
    return totalSize ?? 0;
  };
  const [movies, shows, episodes] = await Promise.all([count(1), count(2), count(4)]);
  return { year, movies, shows, episodes };
}

async function playRecords(year) {
  if (!year) {
    const result = await tautulli('get_history', { order_column: 'duration', order_dir: 'desc', length: 1, grouping: 0 });
    return { totalPlays: result.recordsTotal, top: result.data?.[0] };
  }
  // The recap groups resumed plays. A single-session record needs ungrouped rows
  // and actual time played, which can differ from the title's runtime.
  const from = yearStart(year), to = yearStart(year + 1);
  const length = 5000;
  let totalPlays = 0, top, best = 0, start = 0;
  for (;;) {
    // Pad the inclusive date filters for Tautulli's local timezone and enforce
    // the exact half-open year below in Re-View's timezone.
    const { data, recordsFiltered } = await tautulli('get_history', {
      after: `${year - 1}-12-31`, before: `${year + 1}-01-02`, grouping: 0, include_activity: 0,
      order_column: 'started', order_dir: 'asc', start, length,
    });
    const count = Number(recordsFiltered);
    if (!Array.isArray(data) || !Number.isSafeInteger(count) || count < 0) throw new Error('Invalid Tautulli history');
    for (const row of data) {
      const at = Number(row.started || row.date);
      if (!Number.isFinite(at)) throw new Error('Invalid play timestamp');
      if (at < from || at >= to) continue;
      totalPlays++;
      const seconds = Number(row.play_duration ?? row.duration);
      if (Number.isFinite(seconds) && seconds > best) { top = row; best = seconds; }
    }
    start += data.length;
    if (start >= count) break;
    if (!data.length) throw new Error('Incomplete Tautulli history');
  }
  return { totalPlays, top };
}

async function concurrentPeak(year) {
  // Tautulli's graph is relative to today. Reuse it across years and expand for older selections.
  const daysSince = y => Math.ceil((Date.now() / 1000 - yearStart(y)) / 86400) + 2;
  const older = year && daysSince(year) > 3650;
  const graph = await cached(older ? 'concurrent:older' : 'concurrent', 30 * 60e3, () =>
    tautulli('get_concurrent_streams_by_stream_type', { time_range: older ? daysSince(2000) : 3650 }));
  const maxSeries = graph.series?.find(s => /max/i.test(s.name))?.data || [];
  let peak = null;
  for (const [i, streams] of maxSeries.entries()) {
    const date = graph.categories?.[i];
    if (year && !date?.startsWith(year + '-')) continue;
    if (Number(streams) > (peak?.streams || 0)) peak = { streams, date };
  }
  return peak;
}

// Keep only the derived records for each year. Missing sources leave their own cards unavailable.
const records = year => cached('records:' + (year ?? 'all'), 30 * 60e3, async () => {
  const [plays, concurrent, added] = await Promise.allSettled([
    playRecords(year), concurrentPeak(year),
    PLEX_URL && PLEX_TOKEN ? libraryAdditions(year) : null,
  ]);
  const top = plays.value?.top;
  return {
    totalPlays: plays.value?.totalPlays ?? null,
    longest: top ? { id: top.user_id, name: sharedName(top.friendly_name || top.user), title: top.full_title || top.title, seconds: Number(top.play_duration ?? top.duration) || 0, at: top.started || top.date } : null,
    peak: concurrent.value || null,
    added: added.value || null,
  };
});

const sharedName = name => typeof name === 'string' && !name.includes('@') ? name : 'Viewer';
// Project cached rows at response time. A privacy change should take effect
// everywhere without waiting for Tautulli's history or records cache to expire.
function sharedRecords(cachedRecords) {
  if (!cachedRecords?.longest) return cachedRecords || null;
  const { id, ...longest } = cachedRecords.longest;
  const prefs = preferences.read(links?.read());
  const settings = prefs.get(String(id));
  // Some older Tautulli records omit the user ID. Never guess by name.
  const unknown = !/^\d+$/.test(String(id)) && [...prefs].some(([key, p]) =>
    !key.startsWith('silo:') && (p.anonymous || p.displayName));
  if (settings?.anonymous || unknown)
    return { ...cachedRecords, longest: { name: 'Anonymous', title: 'a title', seconds: longest.seconds } };
  if (settings?.displayName) longest.name = settings.displayName;
  return { ...cachedRecords, longest };
}

function sharedViewer(viewer, self, prefs) {
  const settings = prefs.get(viewer.id);
  const id = viewer.id === self ? self : null;
  if (settings?.anonymous) {
    const { seconds, plays, transcodes } = viewer;
    return { id, name: 'Anonymous', seconds, plays, transcodes };
  }
  if (settings?.displayName) return { ...viewer, id, name: settings.displayName, thumb: undefined };
  return { ...viewer, id, name: sharedName(viewer.name) };
}

function sharedBoard(view, year, prefs, register) {
  // Silo may use a personalized client name as the platform. Keep those
  // labels out of both public and admin device totals for private viewers.
  const rows = prefs.size ? view.rows.map(row => {
    const p = prefs.get(String(row.user_id));
    return p?.anonymous || p?.displayName ? { ...row, platform: 'Private device' } : row;
  }) : view.rows;
  return buildLeaderboard(rows, year, view.users, register);
}

function sharedSettings(pairs, revision) {
  // A concurrent link can change which privacy choice applies to a row.
  if (revision !== pairingRevision) throw httpErr(409, 'Linked profiles changed. Please refresh.');
  return preferences.read(pairs);
}

function twinView(users, prefs) {
  const allowed = id => {
    const p = prefs.get(id);
    return !p?.anonymous && p?.tasteTwin !== false;
  };
  // History can include accounts missing from the current upstream directory.
  const visible = new Map(users.map(user => [String(user.user_id), user]));
  for (const [id, settings] of prefs) {
    if (settings.displayName) visible.set(id, { user_id: id, friendly_name: settings.displayName });
  }
  return { allowed, users: [...visible.values()] };
}

function selectedScope(scope = silo ? 'all' : 'plex') {
  if (!(silo ? ['all', 'plex', 'silo'] : ['plex']).includes(scope))
    throw httpErr(400, 'Unknown server.');
  return scope;
}
function scopeOf(url) {
  const values = url.searchParams.getAll('server');
  if (values.length > 1) throw httpErr(400, 'Unknown server.');
  return selectedScope(values[0]);
}

const siloPeople = () => cached('silo:people', 5 * 60e3, silo.users);
const siloHistory = year => annual.get('silo',year,() => silo.history(year));
const siloTraffic = year => cached('silo:traffic:' + year, 10 * 60e3, () => silo.bandwidth(year));
function yearRows(rows, year) {
  const from = yearStart(year), to = yearStart(year + 1);
  return rows.filter(r => {
    const start = Number(r.started || r.date);
    return start >= from && start < to;
  });
}
const unavailable = 'Silo is unavailable. Check the server address and the API key’s monitoring permission.';

// Keep the raw caches independent of the mapping. A link or unlink immediately
// affects all years, both rankings and the user's access to their own recap.
async function dataset(year, scope, pairs) {
  const [accounts, plexRows, other] = await Promise.all([
    users(), scope === 'silo' ? [] : history(year),
    scope === 'plex' ? null : Promise.all([siloPeople(), siloHistory(year)]).catch(() => null),
  ]);
  if (!silo) {
    return { users: accounts, rows: plexRows,
      profile: id => ({ user: accounts.find(u => String(u.user_id) === id) }) };
  }
  if (!other && scope === 'silo') throw httpErr(502, unavailable);
  const result = combine(yearRows(plexRows, year), other?.[1] || [], accounts, other?.[0] || [], pairs, scope);
  if (!other && scope === 'all') result.warning = 'Silo is unavailable. Showing Plex activity only.';
  return result;
}

async function jsonBody(req) {
  // A cross-origin HTML form cannot submit application/json. There is no CORS
  // grant for this privileged route. Reject oversized bodies before parsing.
  if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json' ||
      req.headers['sec-fetch-site'] === 'cross-site') throw httpErr(403, 'Use the Re-View app to do this.');
  let bytes = 0;
  const chunks = [];
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes > 4096) throw httpErr(413, 'Profile selection too large.');
    chunks.push(chunk);
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (body && typeof body === 'object' && !Array.isArray(body)) return body;
  } catch { /* Invalid request below. */ }
  throw httpErr(400, 'Invalid profile selection.');
}

// Check the exact signed-in session and the link the viewer saw on screen.
// Changes from another tab or the other provider invalidate pending approvals.
const flowId = key => sign('link attempt:' + key);
function checkFlow(key, body) {
  if (body.link ? body.flowId !== flowId(key) : body.flowId !== undefined)
    throw httpErr(409, 'Sign-in changed. Please start again.');
}
function linkToken(req, viewer, pair) {
  return sign(JSON.stringify(['link', getCookie(req, 'rv', true), viewer.id, pair, linkVersions.get(viewer.id)]));
}
function linkState(req, provider, expected) {
  if (!siloLogin) throw httpErr(404, 'Silo sign-in is disabled.');
  const viewer = auth(req);
  if (viewer.provider !== provider) throw httpErr(403, 'Sign in with the other service first.');
  const pair = ownPair(viewer, links.read());
  if (pair && !watchpath.url) throw httpErr(409, 'Your accounts are already linked.');
  const token = linkToken(req, viewer, pair);
  if (expected !== undefined && expected !== token)
    throw httpErr(409, 'Your session changed. Open your account and try again.');
  return { viewer, token, pair };
}
function saveLink(plexId, siloId, unlink = false) {
  if (unlink) {
    sessions.unlink(plexId, siloId);
    links.unlink(plexId, siloId);
    libraries.unlink(plexId, siloId);
  }
  else links.link(plexId, siloId);
  guideSnapshots.changed(plexId, siloId);
  pairingRevision++;
  for (const id of [plexId, siloId]) linkVersions.set(id, (linkVersions.get(id) || 0) + 1);
}
async function accountAction(req, url, fields = []) {
  const data = await jsonBody(req);
  if (url.search || Object.keys(data).some(key => !fields.includes(key)) ||
      ('spoilers' in data && typeof data.spoilers !== 'boolean') ||
      ('link' in data && data.link !== true) || (fields.includes('linkToken') && !data.linkToken))
    throw httpErr(400, 'Invalid sign-in request.');
  return data;
}

async function unlink(req, res, url) {
  if (!links) throw httpErr(404, 'Silo is not configured.');
  const { linkToken: expected } = await accountAction(req, url, ['linkToken']);
  const viewer = auth(req), pair = ownPair(viewer, links.read());
  if (!pair || expected !== linkToken(req, viewer, pair))
    throw httpErr(409, 'Your account link changed. Open your account and try again.');
  saveLink(pair[0], pair[1], true);
  return { ok: true };
}

function viewerSettings(req, viewer, pair) {
  const settings = preferences.read(links?.read()).get(viewer.id) || defaultSettings;
  const settingsToken = sign(JSON.stringify(['settings', linkToken(req, viewer, pair), settings]));
  return { settings, settingsToken };
}

async function saveSettings(req, res, url) {
  const viewer = auth(req);
  const body = await accountAction(req, url, ['settingsToken', 'displayName', 'anonymous', 'tasteTwin']);
  if (viewer.provider === 'plex' && !await findUser(viewer.id)) throw httpErr(401, 'Please sign in again.');
  const pair = ownPair(viewer, links?.read());
  if (body.settingsToken !== viewerSettings(req, viewer, pair).settingsToken)
    throw httpErr(409, 'Your account or preferences changed. Open settings again.');
  preferences.save(pair || [viewer.id], body);
  return viewerSettings(req, viewer, pair);
}

async function linkedNames(viewer, pair, user) {
  const names = { [viewer.provider]: sharedName(user.friendly_name || user.username) };
  if (!pair) return names;
  if (viewer.provider === 'silo') {
    const plex = await findUser(pair[0]);
    names.plex = plex ? sharedName(plex.friendly_name || plex.username) : 'Plex account';
  } else {
    const profiles = await siloPeople().catch(() => []);
    names.silo = profiles.find(p => p.user_id === pair[1])?.friendly_name || 'Silo profile';
  }
  return names;
}

async function activity(year, scope) {
  const view = await dataset(year, scope, links.read());
  const board = buildLeaderboard(view.rows, year);
  const split = board.split || emptySplit();
  if (view.warning) split.silo = split.siloPlays = null;
  return { warning: view.warning, activity: {
    ...split, seconds: board.seconds, plays: board.plays, viewers: board.viewers.length, months: board.months,
  } };
}

// Only successful primary sign-ins consume the offer. Restoring a session,
// opening the account menu and proving the second account never do.
function withLinkPrompt(result, id) {
  return siloLogin && links.takeLinkPrompt(id) ? { ...result, offerLink: true } : result;
}

async function signInSilo(req, res, url) {
  if (!siloLogin) throw httpErr(404, 'Silo sign-in is disabled.');
  const key = getCookie(req, 'rvpair');
  const action = url.pathname.split('/').at(-1);
  if (action === 'start') {
    const linking = url.pathname === '/api/link/silo/start';
    const body = await accountAction(req, url, linking ? ['linkToken'] : ['spoilers']);
    if (linking) {
      const { viewer } = linkState(req, 'plex', body.linkToken);
      if (!await findUser(viewer.id)) throw httpErr(401, 'Please sign in again.');
    }
    const { key: next, ...publicCode } = await siloLogin.start(key, body.linkToken, body.spoilers);
    setCookie(req, res, 'rvpair', next, 30 * 60);
    return linking ? { ...publicCode, flowId: flowId(next) } : publicCode;
  }
  const fields = action === 'select' ? ['id', 'pin', 'link', 'flowId'] : ['link', 'flowId'];
  const body = await accountAction(req, url, fields);
  if (!key && body.link) throw httpErr(410, 'This link request expired. Please start again.');
  checkFlow(key, body);
  if (action === 'cancel') {
    setCookie(req, res, 'rvpair', '', 0);
    await siloLogin.cancel(key);
    return { status: 'canceled' };
  }
  const origin = body.link ? linkState(req, 'plex') : null;
  if (origin && !await findUser(origin.viewer.id)) throw httpErr(401, 'Please sign in again.');
  let reader;
  const retain = watchpath.url ? credentials => { reader = siloAccess(siloURL, credentials); } : null;
  const result = await siloLogin.step(key, action === 'select' ? body : null, origin?.token, retain);
  if (result.verifiedProfile) {
    setCookie(req, res, 'rvpair', '', 0);
    try {
      const { viewer, pair } = linkState(req, 'plex', origin.token);
      if (pair && pair[1] !== result.verifiedProfile)
        throw httpErr(409, 'Sign in with the Silo profile already linked to this account.');
      if (!pair) saveLink(viewer.id, result.verifiedProfile);
      if (reader) libraries.attach(getCookie(req, 'rv', true), result.verifiedProfile, reader, true);
      return { status: 'ok', linked: true, ...(pair && { reconnected:true }) };
    } catch (error) {
      void reader?.close();
      throw error;
    }
  }
  const { viewer, spoilers, ...status } = result;
  if (viewer) {
    try {
      cancelPlex(req);
      setCookie(req, res, 'rvpair', '', 0);
      const cookie = beginSession(req, res, viewer, spoilers);
      if (reader) libraries.attach(cookie, viewer.id, reader);
      return withLinkPrompt(status, viewer.id);
    } catch (error) {
      void reader?.close();
      throw error;
    }
  }
  return status;
}

// An opaque, short-lived, single-use cookie addresses a pending Plex PIN.
// The URL, browser and callback cannot pick the account or change the purpose.
const plexAttempts = new Map();
function cancelPlex(req) {
  plexAttempts.delete(getCookie(req, 'rvpin'));
}
// A Plex viewer may need to replace a revoked server token. This flow
// cannot change the viewer, create a link or replace an approved Silo session.
function plexLibraryState(req, expected) {
  const viewer = auth(req);
  if (!watchpath.url || !PLEX_URL || viewer.provider !== 'plex')
    throw httpErr(403, 'Plex library verification is unavailable.');
  const pair = ownPair(viewer, links?.read());
  if (expected !== linkToken(req, viewer, pair))
    throw httpErr(409, 'Your sign-in changed. Please refresh Re-View.');
  return viewer;
}
async function startPlex(req, res, url) {
  const linking = url.pathname === '/api/link/plex/start';
  const library = url.pathname === '/api/library/plex/start';
  const body = await accountAction(req, url, linking || library ? ['linkToken'] : ['spoilers']);
  if (linking) linkState(req, 'silo', body.linkToken);
  if (library) plexLibraryState(req, body.linkToken);
  cancelPlex(req);
  for (const [k, p] of plexAttempts) if (p.until <= Date.now()) plexAttempts.delete(k);
  if (plexAttempts.size >= 512) throw httpErr(429, 'Too many sign-ins in progress. Try again later.');
  const pin = await plex('/pins?strong=true', { method: 'POST' });
  if (!/^\d+$/.test(String(pin?.id)) || !pin.code) throw httpErr(502, 'Invalid sign-in response from Plex.');
  const key = crypto.randomBytes(32).toString('base64url');
  plexAttempts.set(key, { id: pin.id, token: body.linkToken, library, spoilers:body.spoilers, until: Date.now() + 900000 });
  setCookie(req, res, 'rvpin', key, 15 * 60);
  return { code: pin.code, clientId: CLIENT_ID, ...((linking || library) && { flowId: flowId(key) }) };
}
async function checkPlex(req, res, url) {
  const body = await accountAction(req, url, ['link', 'flowId']);
  const key = getCookie(req, 'rvpin'), attempt = plexAttempts.get(key);
  const expired = () => httpErr(410, 'Login expired, try again.');
  if (!attempt || attempt.until <= Date.now()) throw expired();
  checkFlow(key, body);
  if (!!body.link !== !!attempt.token || attempt.busy)
    throw httpErr(409, 'Sign-in changed. Please start again.');
  if (attempt.library) plexLibraryState(req, attempt.token);
  else if (body.link) linkState(req, 'silo', attempt.token);
  attempt.busy = true;
  try {
    const pin = await plex(`/pins/${attempt.id}`);
    if (!pin.authToken) return { pending: true };
    const account = await plex('/user', { headers: { 'X-Plex-Token': pin.authToken } });
    const user = /^\d+$/.test(String(account?.id)) && await findUser(account.id);
    if (!user) throw httpErr(403, "Sorry, you're not on this server's guest list.");
    if (!plexAttempts.delete(key) || attempt.until <= Date.now()) throw expired();
    setCookie(req, res, 'rvpin', '', 0);
    const id = String(user.user_id);
    const grant = (cookie, secondary) => {
      if (watchpath.url && PLEX_URL)
        libraries.attach(cookie, id, plexAccess(PLEX_URL, PLEX_HEADERS, pin.authToken), secondary);
    };
    if (attempt.library) {
      if (plexLibraryState(req, attempt.token).id !== id)
        throw httpErr(409, 'Reconnect the same Plex account you used to sign in to Re-View.');
      grant(getCookie(req, 'rv', true), false);
      return { ok:true, reconnected:true };
    }
    if (body.link) {
      const { viewer, pair } = linkState(req, 'silo', attempt.token);
      if (pair && pair[0] !== id)
        throw httpErr(409, 'Sign in with the Plex account already linked to this profile.');
      if (!pair) saveLink(id, viewer.id);
      grant(getCookie(req, 'rv', true), true);
      return { ok: true, linked: true, ...(pair && { reconnected:true }) };
    }
    siloLogin?.cancel(getCookie(req, 'rvpair'));
    const cookie = beginSession(req, res, {provider:'plex', id}, attempt.spoilers);
    grant(cookie, false);
    return withLinkPrompt({ ok: true }, String(user.user_id));
  } catch (error) {
    plexAttempts.delete(key);
    throw error;
  } finally { attempt.busy = false; }
}

// Health and the franchise shelf check the same identities and data. A
// settings refresh also retries the public catalog and both history sources.
const healthToken = (req, viewer, pair) => sign('health:' + linkToken(req, viewer, pair));
const guideProof = (req, viewer, pair, self, year) =>
  sign(JSON.stringify(['watchpath',linkToken(req,viewer,pair),self,year]));

// The same session/link proof binds all personal history reads to the active viewer.
function checkViewer(req, viewer, pair) {
  if (req.headers['x-review-viewer'] !== healthToken(req, viewer, pair))
    throw httpErr(409, 'Your sign-in or account link changed. Refresh your recap.');
}
function checkHistoryOwner(req, { viewer, revision }) {
  if (revision !== linkVersions.get(viewer.id) || auth(req).id !== viewer.id)
    throw httpErr(409, 'Your account link changed. Refresh your recap.');
}
// A queued save can arrive after another tab signs out or changes the pair.
// Check the browser proof and current permissions before committing to disk.
async function playbackOwner(req, url, fields, admin = false) {
  const owner = await identity(req);
  const {viewer, pair} = owner;
  const body = await accountAction(req, url, ['healthToken', ...fields]);
  if (admin) await requireAdmin(req);
  else if (viewer.provider === 'plex' && !await findUser(viewer.id)) throw httpErr(401, 'Please sign in again.');
  checkHistoryOwner(req, owner);
  if (body.healthToken !== healthToken(req, viewer, pair))
    throw httpErr(409, 'Your sign-in or account link changed. Refresh your recap.');
  return { body, ids:pair || [viewer.id] };
}
function historyScope(url, yearly = false) {
  const q = url.searchParams;
  if (q.has('user')) throw httpErr(403, 'Recaps are private.');
  if (yearly && (q.getAll('year').length !== 1 || !/^\d{4}$/.test(q.get('year'))))
    throw httpErr(400, 'Bad year');
  const scopes = [...q.getAll('scope'), ...q.getAll('server')];
  const scope = scopes[0] ?? 'all';
  if (q.size !== scopes.length + Number(yearly) || scopes.length > 1 ||
      !['all','plex','silo'].includes(scope) || (scope === 'silo' && !silo))
    throw httpErr(400, 'Unknown server.');
  return scope;
}

// Only fetch the signed-in profile and its verified partner. Reuse the
// bounded provider caches, never a year of server-wide activity. Merging
// on each request means removing a link takes effect even on a cache hit.
async function viewerHistory(req, owner, scope) {
  const { viewer, self, pair } = owner;
  checkViewer(req, viewer, pair);
  const plexId = scope !== 'silo' && !self.startsWith('silo:') ? self : undefined;
  const siloId = scope === 'plex' ? undefined : viewer.provider === 'silo' ? viewer.id : pair?.[1];
  if (viewer.provider === 'plex' && !await findUser(viewer.id)) throw httpErr(401, 'Please sign in again.');
  const history = await lifetimeHistory({ tautulli, silo, plexId, siloId, cached });
  checkHistoryOwner(req, owner);
  if (plexId && siloId) {
    const plexRows = history.rows.filter(r => r.user_id === plexId);
    const siloRows = history.rows.filter(r => r.user_id === siloId);
    history.rows = combine(plexRows, siloRows, [{user_id:plexId}], [{user_id:siloId}], new Map([pair]), 'all').rows;
  } else {
    // lifetimeHistory returns copies. A Silo-only request in a linked session
    // still belongs to the single, normalized Re-View identity.
    if (siloId && self !== siloId) for (const row of history.rows) row.user_id = self;
    if (pair && scope !== 'silo' && !plexId) history.partial = true;
  }
  return history;
}

function progressIds({ viewer, self, pair }) {
  const plexId = viewer.provider === 'plex' ? viewer.id : pair?.[0] === self ? self : undefined;
  const siloId = viewer.provider === 'silo' ? viewer.id : pair?.[1];
  const ids = [plexId, siloId].filter(Boolean);
  return { plexId, siloId, ids };
}
async function progressFor(req, owner, refresh, health = false, cookie = getCookie(req,'rv',true)) {
  const { viewer, revision } = owner;
  const { plexId, siloId, ids } = progressIds(owner);
  if (plexId && !await findUser(plexId)) throw httpErr(401, 'Please sign in again.');
  if (revision !== linkVersions.get(viewer.id) || sessions.viewer(cookie)?.id !== viewer.id)
    throw httpErr(409, 'Your account link changed. Refresh your recap.');
  // A health reset clears all years. Refreshing a single guide replaces
  // that year on success, so a temporary outage cannot erase its last good copy.
  if (health && refresh) guideSnapshots.delete(sessions.key(cookie));
  const catalogRequest = watchpath.catalog(health && refresh);
  const [catalog, access, history] = await Promise.all([
    catalogRequest, catalogRequest.then(data => libraries.read(cookie, ids, data, refresh)),
    lifetimeHistory({tautulli, silo, plexId, siloId, cached, details:true, refresh}),
  ]);
  if (!access.current() || revision !== linkVersions.get(viewer.id) || sessions.viewer(cookie)?.id !== viewer.id)
    throw httpErr(409, 'Your account link changed. Refresh your recap.');
  const sources = {};
  for (const id of ids) {
    const source = id.startsWith('silo:') ? 'silo' : 'plex';
    const entry = access.results.find(item => item.id === id);
    const configured = watchpath.url && (source === 'plex' ? PLEX_URL : siloLogin);
    const status = entry ? entry.issue || (entry.partial ? 'partial' : 'library')
      : !configured ? 'history' : catalog?.unavailable ? 'catalog' : 'signin';
    sources[source] = health ? {
      link:source === viewer.provider ? 'signed-in' : 'linked', status,
      checkedAt:entry?.checkedAt, ...history.sources[source],
    } : status;
  }
  const refreshAt = Math.min(access.refreshAt, ...Object.values(history.sources).map(h=>(h.historyAt ?? 0) + 5 * 60000));
  return { catalog, ids, history, libraries:access.libraries, sources, refreshAt };
}

function finishGuide(cookie,owner,year,{catalog,ids,history,libraries:library,sources,refreshAt}) {
  const guide=watchpath.summary(catalog,history.rows,ids,year,artwork.register(owner.artworkOwner),library,history.partial);
  const complete=library.filter(l=>!l.partial);
  const result={ ...(guide || {url:watchpath.url,year,unfinished:[],suggestions:[],completed:[]}), sources,
    provider:owner.viewer.provider, checkedAt:complete.length ? Math.min(...complete.map(l=>l.checkedAt)) : undefined };
  guideSnapshots.save(cookie,owner,result,refreshAt);
  return result;
}

// Accept only opaque references already issued by this server and recheck
// the viewer after metadata requests that may outlive a logout or unlink.
function titleBatch(limit, load) {
  return async (req, res, url) => {
    const { viewer, revision, artworkOwner } = await identity(req);
    const { refs } = await accountAction(req, url, ['refs']);
    if (!Array.isArray(refs) || !refs.length || refs.length > limit ||
        refs.some(ref => typeof ref !== 'string' || !/^[\w-]{43}$/.test(ref)))
      throw httpErr(400, 'Invalid credit titles.');
    const data = await load(artworkOwner, refs);
    if (revision !== linkVersions.get(viewer.id) || auth(req).id !== viewer.id)
      throw httpErr(409, 'Your account link changed. Refresh your recap.');
    return data;
  };
}

// --- routes ---
const routes = {
  'POST /api/link/silo/start': signInSilo,
  'POST /api/link/plex/start': startPlex,
  'POST /api/library/plex/start': startPlex,
  'POST /api/link/unlink': unlink,
  'POST /api/settings': saveSettings,
  'POST /api/playback': async (req, res, url) => {
    const {body, ids} = await playbackOwner(req, url, ['year','scope','patch']);
    const {year,patch} = body, scope = selectedScope(body.scope);
    if (!Number.isInteger(year) || year < 2000 || year > new Date().getFullYear()) throw httpErr(400, 'Bad year');
    return { playback:playback.save(ids, year, scope, patch) };
  },
  'POST /api/admin/prices': async (req, res, url) => {
    const {body} = await playbackOwner(req, url, ['prices'], true);
    return { prices:playback.savePrices(body.prices) };
  },
  'POST /api/auth/silo/start': signInSilo,
  'POST /api/auth/silo/poll': signInSilo,
  'POST /api/auth/silo/select': signInSilo,
  'POST /api/auth/silo/cancel': signInSilo,
  'POST /api/auth/pin': startPlex,
  'POST /api/auth/check': checkPlex,

  'POST /api/logout': async (req, res) => {
    cancelPlex(req);
    endSession(req);
    siloLogin?.cancel(getCookie(req, 'rvpair'));
    setCookie(req, res, 'rv', '', 0);
    return { ok: true };
  },

  'GET /api/me': async req => {
    const { viewer, self: id, pair, revision } = await identity(req);
    const user = viewer.provider === 'silo' ? { user_id: id, friendly_name: viewer.name } : await findUser(id);
    if (!user) throw httpErr(401, 'Not logged in');
    const [identities, server] = await Promise.all([
      linkedNames(viewer, pair, user),
      viewer.provider === 'silo' ? 'Silo' : cached('server', 3600e3, () => tautulli('get_server_friendly_name')),
    ]);
    if (revision !== linkVersions.get(viewer.id) || auth(req).id !== viewer.id)
      throw httpErr(409, 'Your account link changed. Please refresh.');
    const y = new Date().getFullYear();
    const reconnectPlex = !!(watchpath.url && PLEX_URL && viewer.provider === 'plex');
    return {
      id: String(user.user_id),
      provider: viewer.provider,
      linked: !!pair,
      healthToken: healthToken(req, viewer, pair),
      compareToken: sign('compare:' + linkToken(req, viewer, pair)),
      ...(pair && watchpath.url && siloLogin && (viewer.provider === 'plex' || PLEX_URL) && { reconnectLibrary:true }),
      ...(pair && watchpath.url && siloLogin && viewer.provider === 'plex' &&
        !libraries.connected(getCookie(req, 'rv', true), pair[1]) && { needsSiloSignIn:true }),
      ...(reconnectPlex && { reconnectPlex:true }),
      ...((siloLogin || pair || reconnectPlex) && { linkToken: linkToken(req, viewer, pair) }),
      isAdmin: viewer.provider === 'plex' && isAdmin(user),
      siloLoginEnabled: !!siloLogin,
      siloEnabled: !!silo,
      tmdbEnabled: artwork.enabled,
      name: user.friendly_name || user.username,
      thumb: user.user_thumb || user.thumb,
      server, identities,
      playback:playback.read(pair || [viewer.id]),
      ...viewerSettings(req, viewer, pair),
      years: [0, 1, 2, 3, 4].map(i => y - i),
    };
  },

  'GET /api/wrapped': async (req, res, url) => {
    const snapshot = pairingRevision;
    const owner = await identity(req);
    const { viewer, self, pair, pairs, revision, artworkOwner } = owner;
    // Both sides of a comparison must belong to the same session and link.
    if (req.headers['x-review-viewer']) checkViewer(req, viewer, pair);
    const comparing = req.headers['x-review-compare'];
    if (comparing && comparing !== sign('compare:' + linkToken(req, viewer, pair)))
      throw httpErr(409, 'Your sign-in or account link changed. Reload Re-View to compare years.');
    // A personal recap is never an admin operation. Old clients may still
    // supply a user parameter, but it can only refer to the current viewer.
    if (url.searchParams.getAll('user').some(id => id !== self)) throw httpErr(403, 'Recaps are private.');
    const target = self;
    const year = parseYear(url);
    const scope = scopeOf(url);
    const [view, prior] = await Promise.all([
      dataset(year, scope, pairs),
      comparing ? null : dataset(year - 1, scope, pairs).catch(e => {
        if (scope === 'plex') throw e;
        return null;
      }),
    ]);
    // History requests can outlive an unlink or sign-out in another tab.
    if (revision !== linkVersions.get(viewer.id) || auth(req).id !== viewer.id)
      throw httpErr(409, 'Your account link changed. Refresh your recap.');
    // Insights can omit a brand-new household profile with no activity.
    const { user, profiles } = view.profile(target) || (viewer.provider === 'silo' && self === viewer.id
      ? { user: { friendly_name: viewer.name }, profiles: { silo: viewer.name } } : {});
    if (!user) throw httpErr(404, 'No such user');
    // For the running year, compare with the same stretch of last year (1 Jan up to today's date), not a full year.
    const now = new Date(), samePeriod = year === now.getFullYear();
    // Count calendar days in the server's timezone without subtracting across DST changes.
    const end = samePeriod ? Date.UTC(year, now.getMonth(), now.getDate() + 1) : Date.UTC(year + 1, 0, 1);
    const elapsedDays = (end - Date.UTC(year, 0, 1)) / 864e5;
    // February 29 has no counterpart in the previous year.
    const lastDay = Math.min(now.getDate(), new Date(year - 1, now.getMonth() + 1, 0).getDate());
    const cutoff = new Date(year - 1, now.getMonth(), lastDay + 1) / 1000;
    const until = samePeriod ? new Date(year - 1, now.getMonth(), lastDay).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : null;
    const lastRows = !prior || prior.warning || view.warning ? [] :
      prior.rows.filter(r => String(r.user_id)===String(target) && (!samePeriod || (r.started || r.date) < cutoff));
    const last = buildWrapped(lastRows, target, year - 1);
    const twins = twinView(view.users, sharedSettings(pairs, snapshot));
    const recap = buildWrapped(view.rows, target, year, twins.users, artwork.register(artworkOwner), twins.allowed,
      {partial:!!view.warning});
    if (recap.twin) recap.twin.name = sharedName(recap.twin.name);
    if (!comparing && recap.highlights && !view.warning) {
      recap.highlights.otherSide = await buildOtherSide(view.rows,target,year,artwork.register(artworkOwner));
      checkHistoryOwner(req,owner);
    }
    const guideToken = watchpath.url && guideProof(req,viewer,pair,self,year);
    return {
      updated: {
        plex: scope!=='silo' && !self.startsWith('silo:') ? annual.updated('plex',year) : undefined,
        silo: scope!=='plex' && (viewer.provider==='silo'||pair) ? annual.updated('silo',year) : undefined,
        watchpath: watchpath.health().checkedAt,
      },
      ...(silo && { split: emptySplit(), profiles }),
      ...recap,
      playback:playback.read(pair || [viewer.id], year, scope),
      prices:playback.prices(),
      ...(guideToken && { watchpath:guideSnapshots.read(getCookie(req,'rv',true),owner,year), guideToken }),
      warning: view.warning || (!comparing && (prior?.warning || !prior) ? 'Last year’s comparison is unavailable.' : undefined),
      elapsedDays,
      user: { name: user.friendly_name || user.username, thumb: user.user_thumb || user.thumb },
      previous: last.plays ? { year: year - 1, samePeriod, until, totalSeconds: last.totalSeconds, plays: last.plays, topShow: last.shows.top[0]?.title, topMovie: last.movies.top[0]?.title } : null,
    };
  },

  'GET /api/on-this-day': async (req, res, url) => {
    const owner = await identity(req);
    const { rows, partial } = await viewerHistory(req, owner, historyScope(url));
    return { items:buildOnThisDay(rows, owner.self, new Date(), artwork.register(owner.artworkOwner)), partial };
  },

  'GET /api/archive': async (req, res, url) => {
    const owner = await identity(req);
    const { rows, partial } = await viewerHistory(req, owner, historyScope(url));
    return { years:buildArchive(rows, owner.self, artwork.register(owner.artworkOwner)), partial };
  },

  'GET /api/title-history': async (req, res, url) => {
    const owner = await identity(req);
    const q = url.searchParams, ref = q.get('ref'), offset = q.get('offset') ?? '0';
    if (q.has('user')) throw httpErr(403, 'Recaps are private.');
    if (q.size !== 1 + Number(q.has('offset')) || !/^[\w-]{43}$/.test(ref) || !/^(?:0|[1-9]\d{0,4})$/.test(offset))
      throw httpErr(400, 'Invalid history request.');
    checkViewer(req, owner.viewer, owner.pair);
    const item = artwork.lookup(owner.artworkOwner, ref);
    if (!item || !['movie','tv'].includes(item.type) || typeof item.title !== 'string' || !item.title.trim())
      throw httpErr(404, 'Title unavailable. Refresh your recap.');
    const { rows, partial } = await viewerHistory(req, owner, 'all');
    return { ...titleHistory(rows, item, Number(offset)), partial };
  },

  'GET /api/retrospective': async (req, res, url) => {
    const owner = await identity(req);
    const scope = historyScope(url, true), year = parseYear(url);
    const { rows, partial } = await viewerHistory(req, owner, scope);
    let enrichedGenres;
    const result = await buildRetrospective({ rows, userId:owner.self, year, partial,
      onGenres:cues=>{enrichedGenres=cues},
      register:artwork.register(owner.artworkOwner), metadata:artwork.metadata });
    checkHistoryOwner(req, owner);
    return { ...result,...buildSpotlight({rows,userId:owner.self,year,partial,
      register:artwork.register(owner.artworkOwner),titleGenres:enrichedGenres||result.titleGenres}) };
  },

  'POST /api/health': async (req, res, url) => {
    const owner = await identity(req);
    const { healthToken:expected, refresh = false } = await accountAction(req, url, ['healthToken','refresh']);
    if (typeof refresh !== 'boolean') throw httpErr(400, 'Invalid refresh option.');
    if (expected !== healthToken(req, owner.viewer, owner.pair))
      throw httpErr(409, 'Your account changed. Please refresh.');
    const { sources } = await progressFor(req, owner, refresh, true);
    // Whitelist service states only. The shelf's personal rows, IDs, title
    // references, server addresses and credentials never leave this route.
    return {
      plex:sources.plex || (owner.pair ? { link:'linked', status:'missing' } : { link:'unlinked' }),
      silo:sources.silo || { link:siloLogin ? 'unlinked' : 'off' },
      watchpath:watchpath.health(),
    };
  },

  // Loading all years and contacting Watchpath must not delay the recap.
  // Re-resolve the owner on every request. Never accept a viewer ID, profile
  // selection or provider URL from the browser.
  'POST /api/watchpath': async (req, res, url) => {
    if (!watchpath.url) throw httpErr(404, 'Watchpath is disabled.');
    const owner = await identity(req);
    const { viewer, pair } = owner;
    const {year,guideToken,refresh = false} = await accountAction(req, url, ['year','guideToken','refresh']);
    if (typeof refresh !== 'boolean') throw httpErr(400, 'Invalid refresh option.');
    if (!Number.isInteger(year) || guideToken !== guideProof(req,viewer,pair,owner.self,year))
      throw httpErr(409, 'Your recap changed. Please refresh.');
    const progress = await progressFor(req,owner,refresh);
    return finishGuide(getCookie(req,'rv',true),owner,year,progress);
  },

  'GET /api/leaderboard': async (req, res, url) => {
    const snapshot = pairingRevision;
    const { self, pairs, artworkOwner } = await identity(req);
    const year = parseYear(url);
    const view = await dataset(year, scopeOf(url), pairs);
    const register = artwork.register(artworkOwner);
    const prefs = sharedSettings(pairs, snapshot);
    const board = sharedBoard(view, year, prefs, register);
    board.viewers = board.viewers.map(viewer => sharedViewer(viewer, self, prefs));
    return { ...board, warning: view.warning };
  },

  'GET /api/admin': async (req, res, url) => {
    await requireAdmin(req);
    const year = parseYear(url);
    const pairs = links?.read(), snapshot = pairingRevision;
    const view = await dataset(year, scopeOf(url), pairs);
    const { viewers, ...totals } = sharedBoard(view, year, sharedSettings(pairs, snapshot));
    return { ...totals, activeUsers: viewers.length, totalUsers: view.users.length, warning: view.warning,
      prices:playback.prices() };
  },

  'GET /api/data': async (req, res, url) => {
    auth(req);
    const years = url.searchParams.getAll('year');
    if (years.length > 1 || (years.length && !/^\d{4}$/.test(years[0]))) throw httpErr(400, 'Bad year');
    const scope = scopeOf(url);
    const year = years.length ? parseYear(url) : scope === 'plex' ? undefined : new Date().getFullYear();
    const [bw, rec, transfer, aggregate] = await Promise.allSettled([
      scope === 'silo' ? null : PLEX_URL && PLEX_TOKEN ? bandwidth() : Promise.reject(new Error("Streamed data isn't set up yet. The admin needs to add PLEX_URL and PLEX_TOKEN.")),
      scope === 'silo' ? null : records(year),
      scope === 'plex' ? null : siloTraffic(year),
      scope === 'plex' ? null : activity(year, scope),
    ]);
    const result = { year, bandwidth: bw.value || null, bandwidthError: bw.reason?.message, records: sharedRecords(rec.value) };
    if (scope === 'plex') return result;
    return { ...result, silo: transfer.value || null,
      ...(aggregate.value || { activity: null, warning: 'Watch history is unavailable. Try again later.' }) };
  },

  'POST /api/admin/refresh': async req => {
    await requireAdmin(req);
    cache.clear();
    annual.clear();
    guideSnapshots.clear();
    artwork.clear();
    artworkWarnings.clear();
    return { ok: true };
  },

  'POST /api/spotlight': titleBatch(20, async (owner, refs) => ({
    enabled:artwork.enabled, titles:await artwork.spotlight(owner, refs),
  })),

  'GET /api/recommendations': async (req, res, url) => {
    const owner=await identity(req);
    const scope=historyScope(url,true), year=parseYear(url);
    checkViewer(req,owner.viewer,owner.pair);
    // A library can know about a play that predates activity logging. Share
    // the shelf's verified scans even with a single-server filter selected.
    const cookie=getCookie(req,'rv',true);
    const [history, access]=await Promise.all([
      viewerHistory(req,owner,'all'),
      artwork.enabled && watchpath.url
        ? watchpath.catalog().then(catalog=>libraries.read(cookie,progressIds(owner).ids,catalog,false))
        : null,
    ]);
    checkHistoryOwner(req,owner);
    const library=access?.libraries||[];
    const data=await recommend({rows:history.rows, seenRows:library.flatMap(l=>l.seen||[]),
      partial:history.partial||library.some(l=>l.seenPartial), year, scope,
      register:artwork.register(owner.artworkOwner), related:artwork.enabled && artwork.recommendations});
    checkHistoryOwner(req, owner);
    if (access && !access.current()) throw httpErr(409, 'Your library access changed. Refresh your recap.');
    return data;
  },

  'POST /api/genres': titleBatch(10, async (owner, refs) => ({ genres:await artwork.genres(owner, refs) })),

  // Keep the images same-origin for share cards. Old clients can still request a Plex path.
  'GET /api/img': async (req, res, url) => {
    const { artworkOwner } = await identity(req);
    const { ref, kind, src } = Object.fromEntries(url.searchParams);
    if (!ref && (kind === 'tile' || kind === 'logo' || kind === 'person' || !/^\/library\/metadata\/\d+\/(?:thumb|art)(?:\/\d+)?$/.test(src))) throw httpErr(400, 'Bad image');
    const result = ref ? await artwork.get(artworkOwner, ref, kind) : await artwork.plexImage(src);
    if (!result) throw httpErr(404, 'No image');
    const fallback = artwork.enabled && result.fallback;
    const reduced = kind === 'art' && result.size === 'w1280';
    if (fallback && !artworkWarnings.has(fallback)) {
      artworkWarnings.add(fallback);
      console.warn('TMDB artwork fallback to Plex (' + fallback + ')');
    }
    res.writeHead(200, {
      'Content-Type': result.type, 'X-Content-Type-Options': 'nosniff',
      'X-Artwork-Source': result.source || 'plex',
      ...(result.size && { 'X-Artwork-Size': result.size }),
      ...(result.fallback && { 'X-Artwork-Fallback': result.fallback }),
      'Content-Security-Policy': "sandbox; default-src 'none'; style-src 'unsafe-inline'",
      'Cache-Control': fallback ? 'private, no-store' : reduced ? 'private, max-age=300' : 'private, max-age=86400',
    });
    res.end(result.data);
  },
};

const zip = promisify(gzip);
const gzipOK = req => /(?:^|,)\s*gzip\s*(?:;\s*q=(?:1(?:\.0+)?|0?\.\d*[1-9]\d*))?\s*(?:,|$)/i.test(req?.headers?.['accept-encoding']||'');
const send = async (res, status, body) => {
  const json=JSON.stringify(body);
  const compress=json.length>=4096 && gzipOK(res.req);
  const data=compress ? await zip(json,{level:4}) : json;
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store',
    ...(compress && {'Content-Encoding':'gzip'}) });
  res.end(data);
};

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://local');
  try {
    if (url.pathname.startsWith('/trailers/')) return await serveTrailer(req, res, url.pathname);
    const file = req.method === 'GET' && files.get(url.pathname);
    if (file) {
      const compressed=file.compressed && gzipOK(req);
      const headers={ 'Content-Type': file.type, 'Cache-Control': file.cache, 'X-Content-Type-Options': 'nosniff',
        ETag:file.etag,Vary:'Accept-Encoding',...(compressed && {'Content-Encoding':'gzip'}) };
      if(req.headers['if-none-match']===file.etag) {
        res.writeHead(304,headers);
        return res.end();
      }
      res.writeHead(200,headers);
      return res.end(compressed ? file.compressed : file.data);
    }
    const route = routes[`${req.method} ${url.pathname}`];
    if (!route) throw httpErr(404, 'Not found');
    const out = await route(req, res, url);
    if (out !== undefined) await send(res, 200, out);
  } catch (e) {
    if (!e.status) console.error(e);
    const signIn = url.pathname === '/api/me' && e.status === 401;
    if (!res.headersSent) send(res, e.status || 500, { error: e.status ? e.message : 'Something broke. Check the server logs.',
      ...(signIn && { siloLoginEnabled: !!siloLogin }) });
  }
}).listen(PORT, process.env.LISTEN_HOST, () => {
  console.log(`Re-View listening on :${PORT}`);
  setInterval(()=>void annual.tick(new Date().getFullYear()),60000).unref();
  if(watchpath.url) preloadWatchpath({watchpath,sessions,guideSnapshots,libraries,identify,
    progress:(handle,owner)=>progressFor(null,owner,false,false,handle),finish:finishGuide});
});
