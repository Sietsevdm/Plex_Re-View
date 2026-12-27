import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createHmac } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const startOf = year => new Date(year, 0, 1).getTime() / 1000;
const cookieValue = '2.' + (Date.now() + 60000);
const cookie = 'rv=' + cookieValue + '.' + createHmac('sha256', 'test-secret').update('rv' + cookieValue).digest('base64url');

// Use the production route and auth, with no ports or real credentials.
async function app(t, { fail = [], incomplete = false } = {}) {
  const env = process.env;
  const dir = mkdtempSync(join(tmpdir(), 're-view-data-'));
  t.after(() => rmSync(dir, {recursive:true, force:true}));
  process.env = { RE_VIEW_DATA_DIR: dir, SESSION_SECRET: 'test-secret', TAUTULLI_URL: 'https://tautulli.test',
    TAUTULLI_API_KEY: 'test-key', PLEX_URL: 'https://plex.test', PLEX_TOKEN: 'test-token' };
  t.after(() => { process.env = env; });
  let handler;
  t.mock.method(http, 'createServer', fn => { handler = fn; return { listen() {} }; });
  const calls = [];
  t.mock.method(globalThis, 'fetch', async input => {
    const { pathname, searchParams: q } = new URL(input);
    const cmd = q.get('cmd') || pathname;
    calls.push({ cmd, ...Object.fromEntries(q) });
    if (fail.includes(cmd)) return new Response('Unavailable', { status: 503 });
    if (cmd === '/statistics/bandwidth') return Response.json({ MediaContainer: { StatisticsBandwidth: [
      { at: startOf(2024), bytes: 42, lan: false }, { at: startOf(2025), bytes: 105, lan: false },
    ] } });
    if (cmd === '/library/all') {
      const additions = { 1: [startOf(2024) - 1, startOf(2024)], 2: [startOf(2025)], 4: [startOf(2025) - 1, startOf(2025) + 1] };
      const totalSize = additions[q.get('type')].filter(at => at > Number(q.get('addedAt>>')) && at < Number(q.get('addedAt<<') ?? Infinity)).length;
      return Response.json({ MediaContainer: { totalSize } });
    }
    let data;
    if (cmd === 'get_history') {
      const rows = [
        { started: startOf(2024) - 1, play_duration: 9999 },
        { started: startOf(2024), duration: 5000, play_duration: 100 },
        { started: startOf(2025) - 1, play_duration: 400, friendly_name: 'Nina', full_title: 'Film' },
        { started: startOf(2025), play_duration: 500, user: 'Tom', title: 'Show' },
      ];
      // Simulate a paginated upstream that also returns boundary rows.
      const start = Number(q.get('start'));
      data = { recordsTotal: 901, recordsFiltered: rows.length, data: incomplete && start ? [] : rows.slice(start, start + 2) };
    }
    if (cmd === 'get_concurrent_streams_by_stream_type') {
      data = { categories: ['2023-12-31', '2024-01-01', '2024-12-31', '2025-01-01'],
        series: [{ name: 'Direct Play', data: [1, 1, 1, 1] }, { name: 'Max. Concurrent Streams', data: [20, 2, 4, 8] }] };
    }
    return Response.json({ response: { result: 'success', data } });
  });
  await import('./server.js?test=' + encodeURIComponent(t.name));
  async function get(query = '', status = 200, session = cookie) {
    const res = { writeHead(code) { this.status = code; }, end(body) { this.body = body; } };
    await handler({ method: 'GET', url: '/api/data' + query, headers: { cookie: session } }, res);
    assert.equal(res.status, status);
    return JSON.parse(res.body);
  }
  return { get, calls };
}

test('Data scopes plays, peak and additions to the selected year and shares only reusable queries', async t => {
  const { get, calls } = await app(t);
  const [a, duplicate, b] = await Promise.all([get('?year=2024'), get('?year=2024'), get('?year=2025')]);
  assert.deepEqual(a, duplicate);
  assert.deepEqual(a.bandwidth, b.bandwidth);
  assert.deepEqual(a.bandwidth.years.map(y => [y.year, y.bytes]), [[2025, 105], [2024, 42]]);
  assert.equal(a.year, 2024);
  assert.deepEqual(a.records, {
    totalPlays: 2,
    longest: { name: 'Nina', title: 'Film', seconds: 400, at: startOf(2025) - 1 },
    peak: { streams: 4, date: '2024-12-31' },
    added: { year: 2024, movies: 1, shows: 0, episodes: 1 },
  });
  assert.equal(b.year, 2025);
  assert.deepEqual(b.records, {
    totalPlays: 1,
    longest: { name: 'Tom', title: 'Show', seconds: 500, at: startOf(2025) },
    peak: { streams: 8, date: '2025-01-01' },
    added: { year: 2025, movies: 0, shows: 1, episodes: 1 },
  });
  assert.deepEqual(await get('?year=2024'), a);
  const history = calls.filter(c => c.cmd === 'get_history');
  assert.equal(history.length, 4);
  assert.deepEqual(history.filter(c => c.after === '2023-12-31').map(c => [c.before, c.grouping, c.start]),
    [['2025-01-02', '0', '0'], ['2025-01-02', '0', '2']]);
  assert.equal(calls.filter(c => c.cmd === '/statistics/bandwidth').length, 1);
  assert.equal(calls.filter(c => c.cmd === 'get_concurrent_streams_by_stream_type').length, 1);
  assert.equal(calls.filter(c => c.cmd === '/library/all').length, 6);

  const legacy = await get();
  assert.ok(!('year' in legacy));
  assert.equal(legacy.records.totalPlays, 901);
  assert.equal(legacy.records.peak.streams, 20);
  assert.equal(legacy.records.added.year, new Date().getFullYear());
  assert.deepEqual(legacy.bandwidth, a.bandwidth);
  const empty = await get('?year=2000');
  assert.deepEqual(empty.records, { totalPlays: 0, longest: null, peak: null, added: { year: 2000, movies: 0, shows: 0, episodes: 0 } });
  assert.ok(calls.some(c => c.cmd === 'get_concurrent_streams_by_stream_type' && c.time_range > 3650));
});

test('Data authenticates and validates an optional single year before contacting upstreams', async t => {
  const { get, calls } = await app(t);
  await get('?year=2024', 401, '');
  for (const year of ['', '1999', '2024.0', '02024', '2e3', '2024&year=2025', new Date().getFullYear() + 1]) {
    await get('?year=' + year, 400);
  }
  assert.equal(calls.length, 0);
});

test('Data leaves failed sources unavailable without discarding other records or reporting false zeros', async t => {
  const { get } = await app(t, { fail: ['get_history', '/library/all', '/statistics/bandwidth'] });
  const result = await get('?year=2024');
  assert.equal(result.bandwidth, null);
  assert.match(result.bandwidthError, /Plex/);
  assert.deepEqual(result.records, { totalPlays: null, longest: null, peak: { streams: 4, date: '2024-12-31' }, added: null });
});

test('Data suppresses partial play records when Tautulli stops returning pages', async t => {
  const { get, calls } = await app(t, { incomplete: true });
  const { records } = await get('?year=2024');
  assert.equal(calls.filter(c => c.cmd === 'get_history').length, 2);
  assert.equal(records.totalPlays, null);
  assert.equal(records.longest, null);
  assert.equal(records.added.year, 2024);
});
