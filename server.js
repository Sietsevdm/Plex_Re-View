import http from 'node:http';
import crypto from 'node:crypto';
import { readFileSync } from 'node:fs';
import { buildWrapped, buildLeaderboard, bandwidthByYear } from './stats.js';
import { createArtwork } from './artwork.js';

const { TAUTULLI_URL, TAUTULLI_API_KEY, PORT = 8080, ADMIN_USERS = '', PLEX_URL, PLEX_TOKEN } = process.env;
if (!TAUTULLI_URL || !TAUTULLI_API_KEY) {
  console.error('TAUTULLI_URL and TAUTULLI_API_KEY are required');
  process.exit(1);
}
const SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
if (!process.env.SESSION_SECRET) console.warn('SESSION_SECRET not set: everyone gets logged out on restart');
const CLIENT_ID = 'plex-re-view-' + crypto.createHash('sha256').update('client' + SECRET).digest('hex').slice(0, 16);
const PLEX_HEADERS = { Accept: 'application/json', 'X-Plex-Product': 'Plex Re-View', 'X-Plex-Client-Identifier': CLIENT_ID };
// Only these files are public. Keep sample profiles and their artwork out of the web root.
const files = new Map([
  ['/', 'text/html; charset=utf-8'],
  ['/cinema.css', 'text/css; charset=utf-8'],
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
  res.setHeader('Set-Cookie', `${name}=${ttl ? `${v}.${sign(name + v)}` : ''}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${ttl}${secure}`);
}
function getCookie(req, name) {
  const raw = new RegExp(`(?:^|;\\s*)${name}=([^;]+)`).exec(req.headers.cookie || '')?.[1];
  if (!raw) return null;
  const [value, exp, sig = ''] = raw.split('.');
  const good = sign(`${name}${value}.${exp}`);
  if (sig.length !== good.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good))) return null;
  return Date.now() < Number(exp) ? value : null;
}
function auth(req) {
  const id = getCookie(req, 'rv');
  if (!id) throw httpErr(401, 'Not logged in');
  return id;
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
  if (!isAdmin(await findUser(auth(req)))) throw httpErr(403, 'Admins only. Nice try though.');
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

// How many movies/shows/episodes were added to the libraries this year (Plex type 1/2/4; size 0 = just count).
async function addedThisYear() {
  const year = new Date().getFullYear(), since = Math.floor(new Date(year, 0, 1) / 1000);
  const count = async type => (await plexServer(`/library/all?type=${type}&addedAt>>=${since}`, { 'X-Plex-Container-Start': 0, 'X-Plex-Container-Size': 0 })).totalSize ?? 0;
  const [movies, shows, episodes] = await Promise.all([count(1), count(2), count(4)]);
  return { year, movies, shows, episodes };
}

// All-time server records. Each part is optional: one failing (or Plex not configured) just leaves it out.
const records = () => cached('records', 30 * 60e3, async () => {
  const [longest, concurrent, added] = await Promise.allSettled([
    tautulli('get_history', { order_column: 'duration', order_dir: 'desc', length: 1, grouping: 0 }),
    tautulli('get_concurrent_streams_by_stream_type', { time_range: 3650 }),
    PLEX_URL && PLEX_TOKEN ? addedThisYear() : Promise.reject(new Error('Plex not configured')),
  ]);
  const top = longest.value?.data?.[0];
  const maxSeries = concurrent.value?.series?.find(s => /max/i.test(s.name))?.data || [];
  const peakAt = maxSeries.indexOf(Math.max(...maxSeries));
  return {
    totalPlays: longest.value?.recordsTotal ?? null,
    longest: top ? { name: top.friendly_name || top.user, title: top.full_title || top.title, seconds: Number(top.play_duration ?? top.duration) || 0, at: top.started || top.date } : null,
    peak: peakAt >= 0 && maxSeries[peakAt] > 0 ? { streams: maxSeries[peakAt], date: concurrent.value.categories[peakAt] } : null,
    added: added.value || null,
  };
});

// --- routes ---
const routes = {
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
    setCookie(req, res, 'rv', user.user_id, 30 * 86400);
    return { ok: true };
  },

  'POST /api/logout': async (req, res) => { setCookie(req, res, 'rv', '', 0); return { ok: true }; },

  'GET /api/me': async req => {
    const user = await findUser(auth(req));
    if (!user) throw httpErr(401, 'Not logged in');
    const y = new Date().getFullYear();
    return {
      id: String(user.user_id),
      isAdmin: isAdmin(user),
      tmdbEnabled: artwork.enabled,
      name: user.friendly_name || user.username,
      thumb: user.user_thumb || user.thumb,
      server: await cached('server', 3600e3, () => tautulli('get_server_friendly_name')),
      years: [0, 1, 2, 3, 4].map(i => y - i),
    };
  },

  'GET /api/wrapped': async (req, res, url) => {
    const self = auth(req), target = url.searchParams.get('user') || self;
    if (target !== self) await requireAdmin(req);
    const year = parseYear(url);
    const user = await findUser(target);
    if (!user) throw httpErr(404, 'No such user');
    const all = await users();
    // For the running year, compare with the same stretch of last year (1 Jan up to today's date), not a full year.
    const now = new Date(), samePeriod = year === now.getFullYear();
    // Count calendar days in the server's timezone without subtracting across DST changes.
    const end = samePeriod ? Date.UTC(year, now.getMonth(), now.getDate() + 1) : Date.UTC(year + 1, 0, 1);
    const elapsedDays = (end - Date.UTC(year, 0, 1)) / 864e5;
    // February 29 has no counterpart in the previous year.
    const lastDay = Math.min(now.getDate(), new Date(year - 1, now.getMonth() + 1, 0).getDate());
    const cutoff = new Date(year - 1, now.getMonth(), lastDay + 1) / 1000;
    const until = samePeriod ? new Date(year - 1, now.getMonth(), lastDay).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : null;
    const lastRows = (await history(year - 1)).filter(r => !samePeriod || (r.started || r.date) < cutoff);
    const last = buildWrapped(lastRows, target, year - 1);
    return {
      ...buildWrapped(await history(year), target, year, all, artwork.register(self)),
      elapsedDays,
      user: { name: user.friendly_name || user.username, thumb: user.user_thumb || user.thumb },
      previous: last.plays ? { year: year - 1, samePeriod, until, totalSeconds: last.totalSeconds, plays: last.plays, topShow: last.shows.top[0]?.title, topMovie: last.movies.top[0]?.title } : null,
    };
  },

  'GET /api/leaderboard': async (req, res, url) => {
    const self = auth(req);
    const year = parseYear(url);
    return buildLeaderboard(await history(year), year, await users(), artwork.register(self));
  },

  'GET /api/admin': async (req, res, url) => {
    await requireAdmin(req);
    const year = parseYear(url), all = await users();
    const lb = buildLeaderboard(await history(year), year, all);
    const seen = new Set(lb.viewers.map(v => v.id));
    for (const u of all) {
      if (!seen.has(String(u.user_id))) lb.viewers.push({ id: String(u.user_id), name: u.friendly_name || u.username, thumb: u.user_thumb || u.thumb, seconds: 0, plays: 0 });
    }
    return { ...lb, totalUsers: all.length };
  },

  'GET /api/data': async req => {
    auth(req);
    const [bw, rec] = await Promise.allSettled([
      PLEX_URL && PLEX_TOKEN ? bandwidth() : Promise.reject(new Error("Streamed data isn't set up yet. The admin needs to add PLEX_URL and PLEX_TOKEN.")),
      records(),
    ]);
    return { bandwidth: bw.value || null, bandwidthError: bw.reason?.message, records: rec.value || null };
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
    const self = auth(req);
    const { ref, kind, src } = Object.fromEntries(url.searchParams);
    if (!ref && (kind === 'logo' || !/^\/library\/metadata\/\d+\/(?:thumb|art)(?:\/\d+)?$/.test(src))) throw httpErr(400, 'Bad image');
    const result = ref ? await artwork.get(self, ref, kind) : await artwork.plexImage(src);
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
  res.writeHead(status, { 'Content-Type': 'application/json' });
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
    if (!res.headersSent) send(res, e.status || 500, { error: e.status ? e.message : 'Something broke. Check the server logs.' });
  }
}).listen(PORT, process.env.LISTEN_HOST, () => console.log(`Plex Re-View listening on :${PORT}`));
