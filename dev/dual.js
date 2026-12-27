// Local demo. Run node dev/dual.js and open http://127.0.0.1:42817/ for
// instant admin login or http://127.0.0.1:42818/ to link Alex's accounts.
// The login shortcut signs a demo-only cookie. Never deploy this file.
import http from 'node:http';
import { createHash, createHmac, randomBytes, randomInt, randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { profileStore } from '../sources.js';
import { watchpathDemo } from './mock-watchpath.js';
import { accounts, currentYear, library, plex, silo, users } from './dual-history.js';

const host = '127.0.0.1', upstream = 'http://127.0.0.1:42817', app = 'http://127.0.0.1:42818';
const secret = randomBytes(32).toString('hex');
const backgrounds = {
  dune: '../public/assets/dunes.jpg', severance: './cinema/assets/severance-wide.jpg',
  oppenheimer: './cinema/assets/oppenheimer-wide.jpg', interstellar: './cinema/assets/interstellar-wide.jpg',
};
const plexBytes = [
  [1432, 1393, 1378, 1561, 1603, 1664, 1625, 1545, 1492, 1586],
  [1141, 1197, 1042, 1209, 1377, 1057, 1455, 1414, 1486, 1259, 1218, 1523],
].flatMap((months, age) => months.map((gb, m) => ({
  at: Date.UTC(currentYear - age, m, 1) / 1000, lan: false, bytes: gb * 1e9, timespan: 1,
})));
const siloGB = [
  [802, 1165, 942, 985, 1281, 1387, 923, 1074, 1321, 1432],
  [356, 296, 372, 422, 485, 533, 420, 536, 717, 664, 872, 921],
];

function tautulli(cmd, q) {
  if (cmd === 'get_users') return users;
  if (cmd === 'get_metadata') {
    const item = library.find(t => t.rating_key === q.get('rating_key'));
    if (!item) return null;
    const genres = [
      'Science Fiction|Adventure', 'History|Drama', 'Science Fiction|Drama', 'Action|Science Fiction',
      'Science Fiction|Drama', 'Family|Comedy', 'Science Fiction|Action', 'Action|Comedy', 'Comedy|Drama',
      'Fantasy|Animation', 'Thriller|Drama', 'Action|Adventure', 'Thriller|Adventure', 'Drama|Action',
      'Animation|Family', 'Crime|Drama', 'Action|Adventure', 'Mystery|Science Fiction', 'Science Fiction|Adventure',
      'Thriller|Drama', 'Drama|Adventure', 'Drama|Comedy', 'Drama|History', 'Drama', 'Crime|Action',
      'Crime|Drama', 'Comedy', 'Comedy|Drama', 'Mystery|Fantasy', 'Crime|Drama', 'Comedy', 'Mystery|Science Fiction',
    ];
    return { ...item, genres:genres[Number(item.rating_key) - 1]?.split('|') };
  }
  if (cmd === 'get_server_friendly_name') return 'Couchflix';
  if (cmd === 'search') {
    const matches = library.filter(t => t.title === q.get('query'));
    return { results_list: { show: matches.filter(t => t.seasons), movie: matches.filter(t => !t.seasons) } };
  }
  if (cmd === 'get_history') {
    const from = Date.parse(q.get('after')) / 1000 || 0, to = Date.parse(q.get('before')) / 1000 || Infinity;
    const rows = plex.filter(r => r.started >= from && r.started < to &&
      (!q.has('user_id') || String(r.user_id) === q.get('user_id')));
    const order = q.get('order_column'), direction = q.get('order_dir') === 'asc' ? 1 : -1;
    if (order === 'duration' || order === 'started') rows.sort((a, b) => direction * (a[order] - b[order]));
    const start = Number(q.get('start')) || 0, length = Number(q.get('length')) || rows.length;
    return { recordsTotal: plex.length, recordsFiltered: rows.length, data: rows.slice(start, start + length) };
  }
  if (cmd === 'get_concurrent_streams_by_stream_type') {
    const events = plex.flatMap(r => [[r.started, 1], [r.started + r.duration, -1]]);
    const peaks = new Map();
    let active = 0;
    for (const [at, n] of events.sort((a, b) => a[0] - b[0] || a[1] - b[1])) {
      const day = new Date(at * 1000).toISOString().slice(0, 10);
      active += n;
      peaks.set(day, Math.max(active, peaks.get(day) || 0));
    }
    return { categories: [...peaks.keys()], series: [{ name: 'Max. Concurrent Streams', data: [...peaks.values()] }] };
  }
}

// One fictional viewer with separate histories on the two servers.
const alexPlex = users.find(u => u.user_id === 5);
Object.assign(alexPlex, { friendly_name: 'Alex', username: 'alex' });
for (const row of plex) if (row.user_id === alexPlex.user_id) row.friendly_name = alexPlex.friendly_name;
const alex = accounts.find(a => a.user_id === 5);
alex.profiles.push({ profile_id: 'sam', profile_name: 'Sam' });
const user = { id: String(alex.user_id), username: alex.username, email: '', role: 'user',
  permissions: [], download_allowed: false, password_change_required: false };
const profiles = {
  avatar_upload_enabled: false, max_advisory_age_supported: false, require_advisory_age_supported: false,
  requests_allowed_supported: false, excluded_tags_supported: false, farm_avatars_supported: false,
  items: alex.profiles.map(({ profile_id: id, profile_name: name }) => ({
    id, name, sync_id: null, has_pin: id === 'sam', is_primary: id === 'default', is_child: false,
    max_content_rating: '', max_advisory_age: null, require_advisory_age: false, requests_allowed: false,
    excluded_tags: [], quality_preference: '', language: 'en', preferred_metadata_language: '',
    subtitle_language: '', subtitle_mode: '', auto_skip_intro: false, auto_skip_credits: false,
    auto_skip_recap: false, auto_play_next_preview: false, show_forced_subtitles: false,
    library_restrictions_enabled: false, allowed_library_ids: [], max_playback_quality: '',
    created_at: '2025-01-01T00:00:00Z', updated_at: '2025-01-01T00:00:00Z', avatar: '', avatar_source: 'none',
  })),
};
const devices = new Map(), sessions = new Map();
const opaque = () => randomBytes(32).toString('base64url');
function approvalPage(res, provider, content) {
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }).end(`
    <!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><title>${provider} demo</title>
    <style>body{background:#101112;color:#fafafa;font:17px/1.5 system-ui;max-width:28rem;margin:12vh auto;padding:24px}
    button{background:#52dcca;border:0;border-radius:9px;padding:12px 25px;font:bold 16px system-ui;cursor:pointer}</style>
    <h1>${provider} · Local demo</h1>${content}`);
}

function activate(req, res, code) {
  const flow = [...devices.values()].find(d => d.code === code);
  if (!flow || flow.status !== 'pending' || Date.now() >= flow.until) {
    return res.writeHead(410).end('Start another demo sign-in in Re-View.');
  }
  flow.opened = true;
  if (req.method === 'POST') flow.status = 'approved';
  return approvalPage(res, 'Silo', `<p>This fictional account has two profiles. Alex has viewing history.
    Sam is a new viewer with demo PIN <b>1234</b>.</p>
    ${flow.status === 'approved' ? '<p>Approved. Return to Re-View and choose a profile.</p>' :
      `<p>Re-View code <b>${code.slice(0, 4)} ${code.slice(4)}</b></p><form method="post"><button>Approve</button></form>`}`);
}

async function login(req, res, path, json) {
  const route = req.method + ' ' + path;
  let text = '';
  for await (const chunk of req) {
    if ((text += chunk).length > 4096) return res.writeHead(413).end();
  }
  const body = text ? JSON.parse(text) : {};
  if (route === 'POST /auth/device/start') {
    const device_code = opaque(), until = Date.now() + 900000, verification_uri = upstream + '/activate';
    const code = String(randomInt(10000000, 100000000));
    devices.set(device_code, { code, until, binding: body.binding, status: 'pending', opened: false });
    setTimeout(() => devices.delete(device_code), 900000).unref();
    return json({ device_code, user_code: code.slice(0, 4) + '-' + code.slice(4), match_code: 'demo reel',
      verification_uri, verification_uri_complete: verification_uri + '?code=' + code,
      expires_at: new Date(until).toISOString(), expires_in: 900, interval: 2, temporary: false,
      device_name: 'Re-View', device_platform: 'Web', client_purpose: 'device_login' }, 201);
  }
  const flow = devices.get(body.device_code);
  if (route === 'POST /auth/device/cancel') {
    if (flow && ['pending', 'approved'].includes(flow.status)) flow.status = 'canceled';
    return json({ status: flow?.status || 'expired' });
  }
  if (route === 'POST /auth/device/poll') {
    if (flow?.binding && createHash('sha256').update(Buffer.from(body.binding_secret || '', 'base64url'))
      .digest('base64url') !== flow.binding) return res.writeHead(403).end();
    const poll = { status: flow?.status || 'expired', poll_after: 2, opened: !!flow?.opened,
      profile_id: '', profile_token: '', temporary: false };
    if (flow?.status === 'pending') poll.expires_at = new Date(flow.until).toISOString();
    if (flow?.status === 'approved') {
      flow.status = 'consumed';
      const access_token = opaque();
      sessions.set(access_token, Date.now() + 3600000);
      poll.tokens = { access_token, refresh_token: opaque(), expires_in: 3600, user };
    }
    return json(poll);
  }
  const token = /^Bearer (.+)$/.exec(req.headers.authorization)?.[1];
  if (!(sessions.get(token) > Date.now())) return res.writeHead(401).end();
  if (route === 'GET /account/me') return json(user);
  if (route === 'GET /profiles') return json(profiles);
  if (route === 'POST /profiles/sam/verify-pin') {
    return json(body.pin === '1234' ? { valid: true, profile_token: opaque(),
      expires_at: new Date(Date.now() + 3600000).toISOString() } : { valid: false, expires_at: null });
  }
  if (route === 'POST /auth/logout') {
    sessions.delete(token);
    return res.writeHead(204).end();
  }
  return res.writeHead(404).end();
}

function handle(req, res) {
  const { pathname, searchParams: q } = new URL(req.url, upstream);
  const json = (body, status = 200) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
  const missing = () => res.writeHead(404).end();
  if (req.headers.host !== new URL(upstream).host) return missing();
  if (pathname === '/activate' && ['GET', 'POST'].includes(req.method)) return activate(req, res, q.get('code'));
  if (/^\/api\/v2\/(auth|profiles|account)\b/.test(pathname)) {
    return login(req, res, pathname.slice('/api/v2'.length), json).catch(() => res.writeHead(400).end());
  }
  if (req.method !== 'GET') return missing();
  if (pathname.startsWith('/watchpath/')) return watchpathDemo(res, pathname);
  if (pathname === '/identity') return json({MediaContainer:{machineIdentifier:'local-demo'}});
  if (pathname === '/library/sections') return json({MediaContainer:{Directory:[{type:'movie',key:1}]}});
  if (pathname === '/library/sections/1/all') {
    const id = Number(req.headers['x-plex-token']?.match(/^demo-(\d+)$/)?.[1]);
    if (!id) return missing();
    const Metadata = library.filter(t=>!t.seasons).map(t=>({
      title:t.title, ratingKey:t.rating_key,
      viewCount:plex.filter(r=>r.user_id===id && r.rating_key===t.rating_key && r.percent_complete>=90).length,
    }));
    return json({ MediaContainer:{ Metadata, size:Metadata.length } });
  }
  if (pathname === '/' || pathname === '/login') {
    const id = Number(q.get('user') || 1);
    if (!users.some(u => u.user_id === id)) return missing();
    const value = `${id}.${Date.now() + 864e5}`;
    const sig = createHmac('sha256', secret).update('rv' + value).digest('base64url');
    return res.writeHead(302, { Location: app + '/', 'Cache-Control': 'no-store',
      'Set-Cookie': `rv=${value}.${sig}; Path=/; HttpOnly; SameSite=Lax` }).end();
  }
  if (pathname === '/api/v2/admin/insights/people') {
    return json({ accounts, total_accounts: accounts.length });
  }
  if (pathname === '/api/v2/admin/playback-history') {
    const rows = silo.filter(r => (!q.has('started_after') || r.started_at >= q.get('started_after')) &&
      (!q.has('started_before') || r.started_at < q.get('started_before')) &&
      (!q.has('user_id') || String(r.user_id) === q.get('user_id')) &&
      (!q.has('profile_id') || r.profile_id === q.get('profile_id')));
    const offset = Number(q.get('cursor')) || 0, end = offset + Number(q.get('limit'));
    return json({ items: rows.slice(offset, end), page: { has_more: end < rows.length, next_cursor: String(end) } });
  }
  if (pathname === '/api/v2/admin/insights/bandwidth') {
    const year = Number(q.get('from_date')?.slice(0, 4));
    const months = siloGB[currentYear - year] || [];
    const points = months.map((gb, i) => ({
      date: new Date(Date.UTC(year, i, 1)).toISOString().slice(0, 10), playback_egress_bytes: gb * 1e9,
    }));
    return json({ points, summary: { playback_egress_bytes: months.reduce((a, b) => a + b, 0) * 1e9 } });
  }
  if (pathname === '/statistics/bandwidth') {
    return json({ MediaContainer: { size: plexBytes.length, StatisticsBandwidth: plexBytes } });
  }
  if (pathname === '/library/all') {
    const year = new Date((Number(q.get('addedAt>>')) + 1) * 1000).getUTCFullYear();
    const counts = [{ 1: 143, 2: 12, 4: 486 }, { 1: 128, 2: 14, 4: 512 }][currentYear - year];
    return json({ MediaContainer: { size: 0, totalSize: counts?.[q.get('type')] || 0 } });
  }
  if (pathname !== '/api/v2') return missing();
  const cmd = q.get('cmd');
  if (cmd === 'pms_image_proxy') {
    const match = /^\/library\/metadata\/(\d+)\/(art|thumb)(?:\/\d+)?$/.exec(q.get('img'));
    const poster = match && library.find(t => t.rating_key === match[1])?.poster;
    if (!poster) return missing();
    const file = match[2] === 'art' ? backgrounds[poster] : './cinema/assets/' + poster + '.jpg';
    if (!file) return missing();
    return readFile(new URL(file, import.meta.url)).then(
      bytes => res.writeHead(200, { 'Content-Type': 'image/jpeg' }).end(bytes), missing);
  }
  return json({ response: { result: 'success', data: tautulli(cmd, q) } });
}

function start() {
  const directory = mkdtempSync(join(tmpdir(), 're-view-dual-'));
  process.once('exit', () => rmSync(directory, { recursive: true, force: true }));
  const links = profileStore(directory, upstream, upstream);
  for (const id of ['1', '2', '3']) links.link(id, `silo:${id}:default`);
  const mock = http.createServer(handle).listen(42817, host, () => {
    // Whitelist the child environment. No existing app tokens or volumes are used.
    const child = spawn(process.execPath, [fileURLToPath(import.meta.url), '--app'], {
      windowsHide: true, stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
      env: {
        TZ: 'UTC', LISTEN_HOST: host, PORT: '42818', SESSION_SECRET: secret, RE_VIEW_DATA_DIR: directory,
        TAUTULLI_URL: upstream, TAUTULLI_API_KEY: randomUUID(), PLEX_URL: upstream, PLEX_TOKEN: randomUUID(),
        SILO_URL: upstream, SILO_API_KEY: randomUUID(), SILO_LOGIN: 'true',
        WATCHPATH_URL: upstream + '/watchpath/',
      },
    });
    const stop = () => child.kill();
    process.once('exit', stop);
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
    child.once('close', code => {
      process.off('exit', stop);
      mock.close();
      mock.closeAllConnections();
      process.exitCode = code || 0;
    });
    console.log(`Demo login: ${upstream}/ (Sietse, admin) or ${upstream}/?user=2 (Mila)`);
    console.log(`Try linking: ${app}/ in a fresh browser. Both demo logins use Alex. Sam has demo PIN 1234.`);
    console.log(`Instant Plex login as Alex: ${upstream}/?user=5`);
    console.log(`Recap features with a mock Plex library: ${app}/demo-recap`);
  });
}

if (process.argv[2] === '--app' && process.send) {
  // If the launcher disappears unexpectedly, its IPC pipe closes too.
  process.once('disconnect', () => process.exit());
  // Keep the mock Plex approval and its tokens inside this demo process.
  // Only serve the local redirect in memory, never edit the production client.
  const pins = new Map();
  const script = await readFile(new URL('../public/live.js', import.meta.url), 'utf8');
  const localScript = script.replace('https://app.plex.tv/auth#?', '/demo-plex?');
  if (localScript === script || localScript.includes('plex.tv')) throw new Error('Check the local Plex demo redirect.');
  const create = http.createServer;
  http.createServer = serve => create((req, res) => {
    const url = new URL(req.url, app);
    if (url.pathname === '/live.js') {
      return res.writeHead(200, { 'Content-Type': 'text/javascript', 'Cache-Control': 'no-store' }).end(localScript);
    }
    // Exercise normal Plex sign-in against the local simulator, so Settings
    // can show a completed library check alongside a history-only link.
    if (url.pathname === '/demo-recap') return approvalPage(res,'Re-View',`<p>Loading your sample year…</p>
      <script>
        (async()=>{
          const post = {method:'POST',headers:{'Content-Type':'application/json'},body:'{}'};
          const {code}=await (await fetch('/api/auth/pin',post)).json();
          const approved=await fetch('/demo-plex?preview=1&code='+encodeURIComponent(code),post);
          if(!approved.ok) throw new Error();
          sessionStorage.setItem('rvLogin','1');
          location.replace('/#extras');
        })().catch(()=>document.querySelector('p').textContent='Reload to restart the local preview.');
      </script>`);
    if (url.pathname !== '/demo-plex') return serve(req, res);
    const pin = [...pins.values()].find(p => p.code === url.searchParams.get('code'));
    if (!pin || pin.authToken) return res.writeHead(410).end('Start another demo sign-in in Re-View.');
    if (req.method === 'POST') {
      pin.authToken = opaque();
      if (url.searchParams.get('preview') === '1') {
        pin.viewer=users[0];
        return res.writeHead(204).end();
      }
      return res.writeHead(303, { Location: app + '/' }).end();
    }
    return approvalPage(res, 'Plex', '<p>Sign in as Alex with a fictional Plex account.</p><form method="post"><button>Approve</button></form>');
  });
  const localFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    const { origin, pathname } = new URL(url);
    if (origin === 'https://plex.tv') {
      if (pathname === '/api/v2/pins' && options.method === 'POST') {
        const pin = { id: randomInt(10000000, 100000000), code: opaque() };
        pins.set(pin.id, pin);
        setTimeout(() => pins.delete(pin.id), 900000).unref();
        return Response.json(pin);
      }
      if (pathname === '/api/v2/user') {
        const token = options.headers['X-Plex-Token'];
        const pin = token && [...pins.values()].find(p => p.authToken === token);
        if (!pin) return new Response(null, { status: 401 });
        const viewer=pin.viewer || alexPlex;
        return Response.json({ id: viewer.user_id, username: viewer.username });
      }
      if (pathname === '/api/v2/resources') {
        const pin = [...pins.values()].find(p => p.authToken && p.authToken === options.headers['X-Plex-Token']);
        if (!pin) return new Response(null, { status: 401 });
        pins.delete(pin.id);
        return Response.json([{clientIdentifier:'local-demo',accessToken:'demo-'+(pin.viewer||alexPlex).user_id}]);
      }
      const pin = pins.get(Number(/^\/api\/v2\/pins\/(\d+)$/.exec(pathname)?.[1]));
      return pin ? Response.json(pin) : new Response(null, { status: 404 });
    }
    if (origin !== upstream) throw new Error('Use the local demo login at ' + upstream);
    return localFetch(url, { ...options, redirect: 'error' });
  };
  await import('../server.js');
} else {
  start();
}
