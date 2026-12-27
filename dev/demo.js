// Local demo: fake Tautulli with made-up data on :8181, the real app on :8080.
// Open http://localhost:8181 and pick who to log in as (skips Plex login). Never deploy this.
import http from 'node:http';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Use a fresh key for this local demo process and its child only.
const SECRET = crypto.randomBytes(32).toString('hex');
const directory = mkdtempSync(join(tmpdir(), 're-view-demo-'));
process.on('exit', () => rmSync(directory, {recursive:true, force:true}));
const users = [
  { user_id: 1, username: 'sietse', friendly_name: 'Sietse', is_admin: 1 },
  { user_id: 2, username: 'mila', friendly_name: 'Mila' },
  { user_id: 3, username: 'daan', friendly_name: 'Daan' },
  { user_id: 4, username: 'noor', friendly_name: 'Noor' },
  { user_id: 5, username: 'jesse', friendly_name: 'Jesse' },
  { user_id: 6, username: 'fleur', friendly_name: 'Fleur' },
  { user_id: 7, username: 'ghost', friendly_name: 'Ghost Account' },
];
const shows = ['Severance', 'The Bear', 'Shogun', 'Slow Horses', 'Andor', 'Taskmaster', 'The Last of Us', 'Succession', 'Fallout', 'Arcane', 'Ted Lasso', 'Dark', 'The Office', 'Breaking Bad', 'Better Call Saul', 'Stranger Things', 'Silo', 'Reacher', 'Bluey', 'Only Murders in the Building', 'The Boys', 'Blue Eye Samurai', 'Planet Earth III', 'House of the Dragon', 'Abbott Elementary', 'Fleabag', 'Mindhunter', 'Peaky Blinders'];
const movies = ['Dune: Part Two', 'Oppenheimer', 'Paddington 2', 'The Matrix', 'Arrival', 'Interstellar', 'Spirited Away', 'Mad Max: Fury Road', 'Knives Out', 'Parasite', 'The Grand Budapest Hotel', 'Blade Runner 2049', 'Top Gun: Maverick', 'Everything Everywhere All at Once', 'Inception', 'Hot Fuzz', 'Alien', 'Whiplash', 'The Iron Giant', 'Heat', 'Jaws', 'Ratatouille', 'Past Lives', 'Prisoners', 'Barbie', 'Gladiator', 'Coco', 'Arrival 2: Just Kidding'];
const platforms = ['Android TV', 'Chrome', 'iOS', 'Roku', 'Apple TV'];

let seed = 42;
const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
const any = a => a[Math.floor(rnd() ** 1.8 * a.length)]; // skewed so there are clear favourites
const titles = [...shows, ...movies];
const thumb = t => `/library/metadata/${titles.indexOf(t)}/thumb`;
const xml = t => t.replace(/[&<>]/g, c => `&#${c.charCodeAt(0)};`);
// A made-up poster: colour from the title, title text wrapped over a few lines.
function poster(t) {
  const hue = [...t].reduce((h, c) => h * 31 + c.charCodeAt(0), 7) % 360;
  const lines = t.split(' ').reduce((ls, w) => (ls.at(-1) + ' ' + w).length > 12 && ls.at(-1) ? [...ls, w] : [...ls.slice(0, -1), (ls.at(-1) + ' ' + w).trim()], ['']);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 300"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${hue},70%,45%)"/><stop offset="1" stop-color="hsl(${(hue + 60) % 360},60%,15%)"/></linearGradient></defs>
    <rect width="200" height="300" fill="url(#g)"/><circle cx="150" cy="80" r="60" fill="rgba(255,255,255,.12)"/>
    ${lines.map((l, i) => `<text x="16" y="${190 + i * 30}" font-family="Arial Black,Arial" font-weight="900" font-size="24" fill="#fff">${xml(l)}</text>`).join('')}
    <text x="16" y="285" font-family="Arial" font-size="11" fill="rgba(255,255,255,.6)">DEMO POSTER</text></svg>`;
}
const rows = [];
// Spread out repeated plays in the seeded history so the top title changes with the viewer and year.
const rotation = (count, ...choices) => Array.from({ length: count }, (_, i) => choices[i % choices.length]);
const reassign = {
  2025: { 1: rotation(28, 'Inception', 'Interstellar', 'Arrival', 'Hot Fuzz', 'The Grand Budapest Hotel'), 4: rotation(12, 'Interstellar') },
  2026: { 2: rotation(12, 'Oppenheimer'), 3: rotation(12, 'Interstellar'), 5: rotation(4, 'Arrival') },
};
for (const year of [2025, 2026]) {
  for (let i = 0; i < 2500; i++) {
    const u = users[Math.floor(rnd() ** 1.5 * 6)]; // Ghost Account never watches
    const date = new Date(year, Math.floor(rnd() * (year === 2026 ? 10 : 12)), 1 + Math.floor(rnd() * 28), Math.floor(rnd() * 24), Math.floor(rnd() * 60));
    const platform = any(platforms);
    const base = { user_id: u.user_id, friendly_name: u.friendly_name, started: Math.floor(date / 1000), platform,
      transcode_decision: rnd() < ({ Roku: .6, Chrome: .35 }[platform] ?? .1) ? 'transcode' : 'direct play' };
    const r = rnd();
    if (r < .62) {
      const s = any(shows);
      rows.push({ ...base, media_type: 'episode', duration: 1500 + Math.floor(rnd() * 2400), grandparent_title: s, grandparent_rating_key: titles.indexOf(s) /* like real Tautulli: no grandparent_thumb */, full_title: `${s} - S0${1 + Math.floor(rnd() * 4)}E0${1 + Math.floor(rnd() * 9)}` });
    } else {
      let m = any(movies);
      if (m === 'Dune: Part Two') m = reassign[year]?.[u.user_id]?.shift() || m;
      rows.push({ ...base, media_type: 'movie', duration: 5400 + Math.floor(rnd() * 3600), title: m, full_title: m, rating_key: m, thumb: thumb(m), year: 2000 + Math.floor(rnd() * 25), percent_complete: rnd() < .08 ? 25 : 100 });
    }
  }
}

const data = { get_users: users, get_server_friendly_name: 'Couchflix (demo)' };
// Synthetic Plex library additions by calendar year and media type.
const additions = {
  2022: { 1: 64, 2: 5, 4: 184 },
  2023: { 1: 82, 2: 7, 4: 275 },
  2024: { 1: 105, 2: 9, 4: 381 },
  2025: { 1: 128, 2: 14, 4: 512 },
  2026: { 1: 143, 2: 12, 4: 486 },
};
const backgrounds = {
  'Dune: Part Two': 'dunes.jpg', Severance: 'severance-wide.jpg',
  Oppenheimer: 'oppenheimer-wide.jpg', Interstellar: 'interstellar-wide.jpg',
};

// Fake Plex /statistics/bandwidth: monthly local + remote buckets since March 2022, growing over time.
const bandwidth = [];
for (let d = new Date(2022, 2, 1), n = 0; d <= new Date(2026, 9, 1); d.setMonth(d.getMonth() + 1), n++) {
  const at = Math.floor(d / 1000);
  bandwidth.push({ accountID: 1, deviceID: 1, timespan: 1, at, lan: true, bytes: Math.round((200 + rnd() * 600) * 1e9) });
  bandwidth.push({ accountID: 2, deviceID: 2, timespan: 1, at, lan: false, bytes: Math.round((80 + n * 25 + rnd() * 400) * 1e9) });
}
const sign = v => crypto.createHmac('sha256', SECRET).update(v).digest('base64url');

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/login') {
    // cookies ignore ports, so a cookie set here is sent to the app on :8080 too
    const v = `${Number(url.searchParams.get('user'))}.${Date.now() + 864e5}`;
    res.writeHead(302, { 'Set-Cookie': `rv=${v}.${sign('rv' + v)}; Path=/; HttpOnly; SameSite=Lax`, Location: 'http://localhost:8080/' });
    return res.end();
  }
  if (url.pathname === '/library/all') {
    const q = url.searchParams;
    const start = Number(q.get('addedAt>>')), end = Number(q.get('addedAt<<')) || Infinity;
    const year = new Date((start + 1) * 1000).getFullYear();
    const totalSize = new Date(year, 0, 1) / 1000 < end ? additions[year]?.[q.get('type')] ?? 0 : 0;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ MediaContainer: { size: 0, totalSize } }));
  }
  if (url.pathname === '/statistics/bandwidth') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ MediaContainer: { size: bandwidth.length, StatisticsBandwidth: bandwidth } }));
  }
  if (url.pathname === '/api/v2') {
    const cmd = url.searchParams.get('cmd');
    if (cmd === 'pms_image_proxy') {
      const path = url.searchParams.get('img');
      const t = titles[Number(/metadata\/(\d+)/.exec(path)?.[1])];
      if (!t) { res.writeHead(404); return res.end(); }
      if (/\/art(?:\/\d+)?$/.test(path)) {
        if (!backgrounds[t]) return res.writeHead(404).end();
        const base = backgrounds[t] === 'dunes.jpg' ? '../public/assets/' : './cinema/assets/';
        return readFile(new URL(base + backgrounds[t], import.meta.url)).then(
          bytes => res.writeHead(200, { 'Content-Type': 'image/jpeg' }).end(bytes),
          () => res.writeHead(404).end()
        );
      }
      res.writeHead(200, { 'Content-Type': 'image/svg+xml' });
      return res.end(poster(t));
    }
    const q = url.searchParams;
    let out = data[cmd];
    if (cmd === 'get_history') {
      const midnight = day => new Date(day + 'T00:00:00') / 1000;
      const after = q.has('after') ? midnight(q.get('after')) : 0;
      const before = q.has('before') ? midnight(q.get('before')) : Infinity;
      const filtered = rows.filter(r => r.started >= after && r.started <= before);
      const order = q.get('order_column');
      if (order === 'duration' || order === 'started') filtered.sort((a, b) => b[order] - a[order]);
      const start = Number(q.get('start')) || 0, length = Number(q.get('length')) || filtered.length;
      out = { recordsTotal: rows.length, recordsFiltered: filtered.length, data: filtered.slice(start, start + length) };
    }
    if (cmd === 'get_concurrent_streams_by_stream_type') {
      // Only the two years with play history have concurrent streams.
      out = { categories: ['2025-12-20', '2026-03-17'], series: [
        { name: 'Direct Play', data: [1, 2] }, { name: 'Max. Concurrent Streams', data: [5, 5] },
      ] };
    }
    return res.end(JSON.stringify({ response: { result: 'success', data: out } }));
  }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(`<body style="background:#05060d;color:#eee;font:18px system-ui;padding:40px"><h1>Re-View demo</h1><p>Log in as:</p>
    ${users.map(u => `<p><a style="color:#22e3ff" href="/login?user=${u.user_id}">${u.friendly_name}</a>${u.is_admin ? ' (admin)' : ''}</p>`).join('')}</body>`);
}).listen(8181, 'localhost', () => console.log('Demo login page: http://localhost:8181'));

spawn(process.execPath, [fileURLToPath(new URL('../server.js', import.meta.url))], {
  stdio: 'inherit',
  env: {
    ...process.env, LISTEN_HOST: 'localhost', PORT: '8080', SESSION_SECRET: SECRET, RE_VIEW_DATA_DIR: directory,
    TAUTULLI_URL: 'http://localhost:8181', TAUTULLI_API_KEY: crypto.randomUUID(),
    PLEX_URL: 'http://localhost:8181', PLEX_TOKEN: crypto.randomUUID(),
    TMDB_READ_TOKEN: '', TMDB_API_KEY: '', SILO_URL: '', SILO_API_KEY: '',
    WATCHPATH_URL: '', WATCHPATH_PUBLIC_URL: '',
  },
});
