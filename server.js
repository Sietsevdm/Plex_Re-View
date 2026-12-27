import http from 'node:http';
import crypto from 'node:crypto';
import { readFileSync } from 'node:fs';
import { buildWrapped, buildLeaderboard, bandwidthByYear, emptySplit } from './stats.js';
import { createSilo } from './silo.js';
import { createSiloLogin } from './silo-login.js';
import { combine, profileChoices, profileStore } from './sources.js';
import { createArtwork } from './artwork.js';

const { TAUTULLI_URL, TAUTULLI_API_KEY, PORT = 8080, ADMIN_USERS = '', PLEX_URL, PLEX_TOKEN } = process.env;
if (!TAUTULLI_URL || !TAUTULLI_API_KEY) {
  console.error('TAUTULLI_URL and TAUTULLI_API_KEY are required');
  process.exit(1);
}
const SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
if (!process.env.SESSION_SECRET) console.warn('SESSION_SECRET not set: everyone gets logged out on restart');
const CLIENT_ID = 'plex-re-view-' + crypto.createHash('sha256').update('client' + SECRET).digest('hex').slice(0, 16);
const PLEX_HEADERS = { Accept: 'application/json', 'X-Plex-Product': 'Re-View', 'X-Plex-Client-Identifier': CLIENT_ID };
const siloURL = process.env.SILO_URL?.trim(), siloKey = process.env.SILO_API_KEY?.trim();
if (!!siloURL !== !!siloKey) console.warn('Set both SILO_URL and SILO_API_KEY to enable Silo. Continuing with Plex.');
const silo = siloURL && siloKey ? createSilo({ url: siloURL, apiKey: siloKey }) : null;
const links = silo && profileStore(process.env.RE_VIEW_DATA_DIR || 'data', TAUTULLI_URL, siloURL);
const siloLogin = silo && /^true$/i.test(process.env.SILO_LOGIN?.trim()) ? createSiloLogin({
  url: siloURL, publicUrl: process.env.SILO_PUBLIC_URL?.trim(),
}) : null;
// Only these files are public. Keep sample profiles and their artwork out of the web root.
const files = new Map([
  ['/', 'text/html; charset=utf-8'],
  ['/cinema.css', 'text/css; charset=utf-8'],
  ['/profiles.css', 'text/css; charset=utf-8'],
  ['/traffic.css', 'text/css; charset=utf-8'],
  ['/profiles.js', 'text/javascript; charset=utf-8'],
  ['/traffic.js', 'text/javascript; charset=utf-8'],
  ['/live.js', 'text/javascript; charset=utf-8'],
  ['/card.js', 'text/javascript; charset=utf-8'],
  ['/atmosphere.js', 'text/javascript; charset=utf-8'],
  ['/cinema.js', 'text/javascript; charset=utf-8'],
  ['/logo.svg', 'image/svg+xml'],
  ['/favicon.png', 'image/png'],
  ['/assets/dunes.jpg', 'image/jpeg'],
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
  ['/assets/anton-latin-400-normal.woff2', 'font/woff2'],
  ['/assets/inter-latin-wght-normal.woff2', 'font/woff2'],
  ['/assets/Anton-LICENSE.txt', 'text/plain; charset=utf-8'],
  ['/assets/Inter-LICENSE.txt', 'text/plain; charset=utf-8'],
].map(([path, type]) => {
  const name = path === '/' ? '/index.html' : path;
  const data = readFileSync(new URL('./public' + name, import.meta.url));
  const cache = /\.(woff2|svg|png|jpg)$/.test(path) ? 'public, max-age=86400' : 'no-cache';
  return [path, { data, type, cache }];
}));

const httpErr = (status, message) => Object.assign(new Error(message), { status });

// --- signed cookies: name=value.expiry.hmac ---
const sign = v => crypto.createHmac('sha256', SECRET).update(v).digest('base64url');
function setCookie(req, res, name, value, ttl) {
  const v = `${value}.${Date.now() + ttl * 1000}`;
  const secure = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
  const cookie = `${name}=${ttl ? `${v}.${sign(name + v)}` : ''}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${ttl}${secure}`;
  const existing = res.getHeader?.('Set-Cookie');
  res.setHeader('Set-Cookie', existing ? [existing, cookie].flat() : cookie);
}
function getCookie(req, name) {
  const raw = new RegExp(`(?:^|;\\s*)${name}=([^;]+)`).exec(req.headers.cookie || '')?.[1];
  if (!raw) return null;
  const parts = raw.split('.');
  if (parts.length !== 3) return null;
  const [value, exp, sig] = parts;
  const good = sign(`${name}${value}.${exp}`);
  if (Buffer.byteLength(sig) !== good.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good))) return null;
  return Date.now() < Number(exp) ? value : null;
}
function auth(req) {
  const id = getCookie(req, 'rv');
  if (id && /^\d+$/.test(id)) return { provider: 'plex', id };
  const viewer = id && siloLogin?.viewer(id);
  if (!viewer) throw httpErr(401, 'Not logged in');
  return { provider: 'silo', id: viewer.id, name: viewer.name };
}

// A profile link grants access to a shared recap, never to the other
// provider's permissions. Resolve the current link on every request.
async function identity(req) {
  const viewer = auth(req), pairs = links?.read();
  let self = viewer.id;
  if (viewer.provider === 'silo') {
    // As in combine(), a stale link to a removed Plex user leaves the
    // household profile independent until an admin updates the link.
    for (const [p, s] of pairs) {
      if (s === viewer.id && await findUser(p)) { self = p; break; }
    }
  }
  const artworkOwner = viewer.provider === 'plex' ? self : JSON.stringify([viewer.id, self]);
  return { viewer, self, pairs, artworkOwner };
}

// --- upstreams ---
const tautulliUrl = (cmd, params = {}) =>
  `${TAUTULLI_URL.replace(/\/+$/, '')}/api/v2?${new URLSearchParams({ apikey: TAUTULLI_API_KEY, cmd, ...params })}`;

const artwork = createArtwork({
  token: process.env.TMDB_READ_TOKEN?.trim(), apiKey: process.env.TMDB_API_KEY?.trim(),
  plexUrl: PLEX_URL, plexToken: PLEX_TOKEN, tautulliUrl, sign,
});
// Report each problem once per refresh. Never log the title, viewer, URL or credential.
const artworkWarnings = new Set();

async function tautulli(cmd, params) {
  const j = await (await fetch(tautulliUrl(cmd, params))).json();
  if (j.response?.result !== 'success') throw new Error(`Tautulli ${cmd} failed: ${j.response?.message}`);
  return j.response.data;
}

async function plex(path, opts = {}) {
  const r = await fetch('https://plex.tv/api/v2' + path, { ...opts, headers: { ...PLEX_HEADERS, ...opts.headers } });
  if (!r.ok) throw httpErr(r.status === 404 ? 410 : 502, `Plex answered ${r.status}`);
  return r.json();
}

const cache = new Map();
function cached(key, ms, fn) {
  const hit = cache.get(key);
  if (hit && hit.until > Date.now()) return hit.p;
  const p = fn();
  cache.set(key, { until: Date.now() + ms, p });
  p.catch(() => cache.delete(key));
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
const history = year => cached('h' + year, 10 * 60e3, async () =>
  (await tautulli('get_history', { after: `${year - 1}-12-31`, before: `${year + 1}-01-01`, length: 1e6, grouping: 1 })).data);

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
    longest: top ? { name: top.friendly_name || top.user, title: top.full_title || top.title, seconds: Number(top.play_duration ?? top.duration) || 0, at: top.started || top.date } : null,
    peak: concurrent.value || null,
    added: added.value || null,
  };
});

function scopeOf(url) {
  const values = url.searchParams.getAll('server');
  if (!values.length) return silo ? 'all' : 'plex';
  if (values.length !== 1 || !(silo ? ['all', 'plex', 'silo'] : ['plex']).includes(values[0]))
    throw httpErr(400, 'Unknown server.');
  return values[0];
}

const siloPeople = () => cached('silo:people', 5 * 60e3, silo.users);
const siloHistory = year => cached('silo:history:' + year, 10 * 60e3, () => silo.history(year));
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

async function profiles(req, res, url) {
  await requireAdmin(req);
  if (!silo) throw httpErr(404, 'Silo is not configured.');
  const year = parseYear(url);
  const change = req.method === 'POST' && await jsonBody(req);
  const [plex, historyRows, [people, plays]] = await Promise.all([
    users(), history(year), Promise.all([siloPeople(), siloHistory(year)]).catch(() => { throw httpErr(502, unavailable); }),
  ]);
  const plexRows = yearRows(historyRows, year);
  if (change) links.change(change, plex, people);
  const pairs = links.read();
  const data = combine(plexRows, plays, plex, people, pairs, 'all');
  return {
    plex: profileChoices(plex, plexRows, pairs.keys()),
    silo: profileChoices(people, plays, pairs.values()),
    links: Object.fromEntries(pairs),
    siloLoginEnabled: !!siloLogin,
    viewers: buildLeaderboard(data.rows, year, data.users).viewers,
  };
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

async function signInSilo(req, res, url) {
  if (!siloLogin) throw httpErr(404, 'Silo sign-in is disabled.');
  const body = await jsonBody(req);
  const key = getCookie(req, 'rvpair');
  const action = url.pathname.split('/').at(-1);
  if (action === 'start') {
    const { key: next, ...publicCode } = await siloLogin.start(key);
    setCookie(req, res, 'rvpair', next, 30 * 60);
    return publicCode;
  }
  if (action === 'cancel') {
    setCookie(req, res, 'rvpair', '', 0);
    await siloLogin.cancel(key);
    return { status: 'canceled' };
  }
  const { session, ttl, ...status } = await siloLogin.step(key, action === 'select' ? body : null);
  if (session) {
    siloLogin.logout(getCookie(req, 'rv'));
    setCookie(req, res, 'rvpair', '', 0);
    setCookie(req, res, 'rv', session, ttl);
  }
  return status;
}

// --- routes ---
const routes = {
  'POST /api/auth/silo/start': signInSilo,
  'POST /api/auth/silo/poll': signInSilo,
  'POST /api/auth/silo/select': signInSilo,
  'POST /api/auth/silo/cancel': signInSilo,
  'GET /api/admin/links': profiles,
  'POST /api/admin/links': profiles,
  'POST /api/auth/pin': async (req, res) => {
    const pin = await plex('/pins?strong=true', { method: 'POST' });
    setCookie(req, res, 'rvpin', pin.id, 15 * 60); // ties the pin to this browser so nobody else can claim it
    return { code: pin.code, clientId: CLIENT_ID };
  },

  'POST /api/auth/check': async (req, res) => {
    const pinId = getCookie(req, 'rvpin');
    if (!pinId) throw httpErr(400, 'Login expired, try again.');
    const pin = await plex(`/pins/${pinId}`);
    if (!pin.authToken) return { pending: true };
    const account = await plex('/user', { headers: { 'X-Plex-Token': pin.authToken } });
    const user = await findUser(account.id);
    if (!user) throw httpErr(403, `Sorry ${account.username}, you're not on this server's guest list.`);
    siloLogin?.logout(getCookie(req, 'rv'));
    siloLogin?.cancel(getCookie(req, 'rvpair'));
    setCookie(req, res, 'rv', user.user_id, 30 * 86400);
    return { ok: true };
  },

  'POST /api/logout': async (req, res) => {
    siloLogin?.logout(getCookie(req, 'rv'));
    siloLogin?.cancel(getCookie(req, 'rvpair'));
    setCookie(req, res, 'rv', '', 0);
    return { ok: true };
  },

  'GET /api/me': async req => {
    const { viewer, self: id } = await identity(req);
    const user = viewer.provider === 'silo' ? { user_id: id, friendly_name: viewer.name } : await findUser(id);
    if (!user) throw httpErr(401, 'Not logged in');
    const y = new Date().getFullYear();
    return {
      id: String(user.user_id),
      provider: viewer.provider,
      isAdmin: viewer.provider === 'plex' && isAdmin(user),
      siloLoginEnabled: !!siloLogin,
      siloEnabled: !!silo,
      tmdbEnabled: artwork.enabled,
      name: user.friendly_name || user.username,
      thumb: user.user_thumb || user.thumb,
      server: viewer.provider === 'silo' ? 'Silo' : await cached('server', 3600e3, () => tautulli('get_server_friendly_name')),
      years: [0, 1, 2, 3, 4].map(i => y - i),
    };
  },

  'GET /api/wrapped': async (req, res, url) => {
    const { viewer, self, pairs, artworkOwner } = await identity(req);
    const target = url.searchParams.get('user') || self;
    if (target !== self) await requireAdmin(req);
    const year = parseYear(url);
    const scope = scopeOf(url);
    const [view, prior] = await Promise.all([
      dataset(year, scope, pairs),
      dataset(year - 1, scope, pairs).catch(e => {
        if (scope === 'plex') throw e;
        return null;
      }),
    ]);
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
      prior.rows.filter(r => !samePeriod || (r.started || r.date) < cutoff);
    const last = buildWrapped(lastRows, target, year - 1);
    return {
      ...(silo && { split: emptySplit(), profiles }),
      ...buildWrapped(view.rows, target, year, view.users, artwork.register(artworkOwner)),
      warning: view.warning || (prior?.warning || !prior ? 'Last year’s comparison is unavailable.' : undefined),
      elapsedDays,
      user: { name: user.friendly_name || user.username, thumb: user.user_thumb || user.thumb },
      previous: last.plays ? { year: year - 1, samePeriod, until, totalSeconds: last.totalSeconds, plays: last.plays, topShow: last.shows.top[0]?.title, topMovie: last.movies.top[0]?.title } : null,
    };
  },

  'GET /api/leaderboard': async (req, res, url) => {
    const { pairs, artworkOwner } = await identity(req);
    const year = parseYear(url);
    const view = await dataset(year, scopeOf(url), pairs);
    const register = artwork.register(artworkOwner);
    return { ...buildLeaderboard(view.rows, year, view.users, register), warning: view.warning };
  },

  'GET /api/admin': async (req, res, url) => {
    await requireAdmin(req);
    const year = parseYear(url);
    const { rows, users: all, warning } = await dataset(year, scopeOf(url), links?.read());
    const lb = buildLeaderboard(rows, year, all);
    const seen = new Set(lb.viewers.map(v => v.id));
    for (const u of all) {
      if (!seen.has(String(u.user_id))) lb.viewers.push({ id: String(u.user_id), name: u.friendly_name || u.username, thumb: u.user_thumb || u.thumb, seconds: 0, plays: 0 });
    }
    return { ...lb, totalUsers: all.length, warning };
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
    const result = { year, bandwidth: bw.value || null, bandwidthError: bw.reason?.message, records: rec.value || null };
    if (scope === 'plex') return result;
    return { ...result, silo: transfer.value || null,
      ...(aggregate.value || { activity: null, warning: 'Watch history is unavailable. Try again later.' }) };
  },

  'POST /api/admin/refresh': async req => {
    await requireAdmin(req);
    cache.clear();
    artwork.clear();
    artworkWarnings.clear();
    return { ok: true };
  },

  // Keep the images same-origin for share cards. Old clients can still request a Plex path.
  'GET /api/img': async (req, res, url) => {
    const { artworkOwner } = await identity(req);
    const { ref, kind, src } = Object.fromEntries(url.searchParams);
    if (!ref && (kind === 'logo' || !/^\/library\/metadata\/\d+\/(?:thumb|art)(?:\/\d+)?$/.test(src))) throw httpErr(400, 'Bad image');
    const result = ref ? await artwork.get(artworkOwner, ref, kind) : await artwork.plexImage(src);
    if (!result) throw httpErr(404, 'No image');
    const fallback = artwork.enabled && result.fallback;
    if (fallback && !artworkWarnings.has(fallback)) {
      artworkWarnings.add(fallback);
      console.warn('TMDB artwork fallback to Plex (' + fallback + ')');
    }
    res.writeHead(200, {
      'Content-Type': result.type, 'X-Content-Type-Options': 'nosniff',
      'X-Artwork-Source': result.source || 'plex',
      ...(result.fallback && { 'X-Artwork-Fallback': result.fallback }),
      'Content-Security-Policy': "sandbox; default-src 'none'; style-src 'unsafe-inline'",
      'Cache-Control': fallback ? 'private, no-store' : 'private, max-age=86400',
    });
    res.end(result.data);
  },
};

const send = (res, status, body) => {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' });
  res.end(JSON.stringify(body));
};

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://local');
  try {
    const file = req.method === 'GET' && files.get(url.pathname);
    if (file) {
      res.writeHead(200, { 'Content-Type': file.type, 'Cache-Control': file.cache, 'X-Content-Type-Options': 'nosniff' });
      return res.end(file.data);
    }
    const route = routes[`${req.method} ${url.pathname}`];
    if (!route) throw httpErr(404, 'Not found');
    const out = await route(req, res, url);
    if (out !== undefined) send(res, 200, out);
  } catch (e) {
    if (!e.status) console.error(e);
    const signIn = url.pathname === '/api/me' && e.status === 401;
    if (!res.headersSent) send(res, e.status || 500, { error: e.status ? e.message : 'Something broke. Check the server logs.',
      ...(signIn && { siloLoginEnabled: !!siloLogin }) });
  }
}).listen(PORT, process.env.LISTEN_HOST, () => console.log(`Re-View listening on :${PORT}`));
