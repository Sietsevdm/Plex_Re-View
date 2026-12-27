// Local Plex + Silo demo only. Run node dev/dual.js and open http://127.0.0.1:42817/.
// The login shortcut signs a demo-only cookie. Never deploy this file.
import { createServer } from 'node:http';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { profileStore } from '../sources.js';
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
  if (cmd === 'get_server_friendly_name') return 'Couchflix';
  if (cmd === 'search') {
    const matches = library.filter(t => t.title === q.get('query'));
    return { results_list: { show: matches.filter(t => t.seasons), movie: matches.filter(t => !t.seasons) } };
  }
  if (cmd === 'get_history') {
    const from = Date.parse(q.get('after')) / 1000 || 0, to = Date.parse(q.get('before')) / 1000 || Infinity;
    const rows = plex.filter(r => r.started >= from && r.started < to);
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

function handle(req, res) {
  const { pathname, searchParams: q } = new URL(req.url, upstream);
  const json = body => res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
  const missing = () => res.writeHead(404).end();
  if (req.method !== 'GET' || req.headers.host !== new URL(upstream).host) return missing();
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
    const rows = silo.filter(r => r.started_at >= q.get('started_after') && r.started_at < q.get('started_before'));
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
  const profiles = accounts.map(u => ({ user_id: `silo:${u.user_id}:default` }));
  for (const plexId of ['1', '2', '3']) {
    links.change({ plexId, siloId: `silo:${plexId}:default`, link: true }, users, profiles);
  }
  const mock = createServer(handle).listen(42817, host, () => {
    // Whitelist the child environment. No existing app tokens or volumes are used.
    const child = spawn(process.execPath, [fileURLToPath(import.meta.url), '--app'], {
      windowsHide: true, stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
      env: {
        TZ: 'UTC', LISTEN_HOST: host, PORT: '42818', SESSION_SECRET: secret, RE_VIEW_DATA_DIR: directory,
        TAUTULLI_URL: upstream, TAUTULLI_API_KEY: randomUUID(), PLEX_URL: upstream, PLEX_TOKEN: randomUUID(),
        SILO_URL: upstream, SILO_API_KEY: randomUUID(),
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
  });
}

if (process.argv[2] === '--app' && process.send) {
  // If the launcher disappears unexpectedly, its IPC pipe closes too.
  process.once('disconnect', () => process.exit());
  // Even after logging out, a demo must never request a real Plex login PIN.
  const localFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    if (new URL(url).origin !== upstream) throw new Error('Use the local demo login at ' + upstream);
    return localFetch(url, { ...options, redirect: 'error' });
  };
  await import('../server.js');
} else {
  start();
}
