// Production routes with fictional, offline upstreams and real session checks.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createHmac } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';

const change = { plexId: '2', siloId: 'silo:37:default', link: true };
const post = '/api/admin/links?year=2024';
const story = '/api/wrapped?year=2024';

async function setup(t, offline = false) {
  const dir = mkdtempSync(join(tmpdir(), 're-view-routes-'));
  const env = process.env;
  t.after(() => { process.env = env; rmSync(dir, { recursive: true, force: true }); });
  process.env = { RE_VIEW_DATA_DIR: dir, SESSION_SECRET: 'test-secret', TAUTULLI_URL: 'http://tautulli.test',
    TAUTULLI_API_KEY: 'test-key', SILO_URL: 'https://silo.test', SILO_API_KEY: 'private-test-token' };
  let handle;
  t.mock.method(http, 'createServer', fn => { handle = fn; return { listen() {} }; });
  t.mock.method(globalThis, 'fetch', async (input, options) => {
    const { hostname, pathname, searchParams: q } = new URL(input);
    if (hostname === 'silo.test') {
      if (offline) return new Response('private-test-token', { status: 403 });
      assert.equal(options.headers.Authorization, 'Bearer private-test-token');
      if (pathname.endsWith('/people')) return Response.json({ total_accounts: 1, accounts: [
        { user_id: '37', username: 'silo-login', profiles: [{ profile_id: 'default', profile_name: 'Same' }] },
      ] });
      if (pathname.endsWith('/bandwidth')) return Response.json({ summary: { playback_egress_bytes: 4300 },
        points: [{ date: '2024-06-01', playback_egress_bytes: 4300 }] });
      if (pathname.endsWith('/playback-history')) return Response.json({
        page: { has_more: false, next_cursor: null },
        items: [2023, 2024].map(y => ({
          user_id: '37', profile_id: 'default', profile_name: 'Same', media_title: 'Flow',
          session_id: String(y), media_type: 'movie', media_item_id: 'movie-tmdb-823219',
          started_at: y + '-04-01T10:00:00Z', ended_at: y + '-04-01T11:00:00Z',
          played_seconds: 3600, completed: true, client_ip: 'private-test-address',
        })),
      });
      throw new Error('Unexpected Silo request');
    }
    const data = {
      get_users: [{ user_id: 1, username: 'Owner', is_admin: 1 }, { user_id: 2, username: 'Same' }],
      get_server_friendly_name: 'Cinema',
      get_history: { recordsFiltered: 1, data: [{ media_type: 'movie', user_id: 2, title: 'Flow',
        rating_key: 10, started: new Date(2024, 3, 2, 12) / 1000, duration: 7200 }] },
      get_concurrent_streams_by_stream_type: {},
    }[q.get('cmd')];
    return Response.json({ response: { result: 'success', data } });
  });
  await import('./server.js?routes=' + encodeURIComponent(t.name));
  return async (url, user = '2', data, status = 200, type = 'application/json') => {
    const v = user + '.' + (Date.now() + 60000);
    const cookie = user ? 'rv=' + v + '.' + createHmac('sha256', 'test-secret').update('rv' + v).digest('base64url') : '';
    const req = Object.assign(Readable.from(data ? [Buffer.from(JSON.stringify(data))] : []),
      { url, method: data ? 'POST' : 'GET', headers: { cookie, 'content-type': type } });
    const res = { writeHead(code) { this.status = code; }, end(body) { this.body = body; } };
    await handle(req, res);
    assert.equal(res.status, status, url + ' ' + res.body.slice(0, 100));
    assert.doesNotMatch(res.body, /private-test|client_ip|API_KEY/);
    return JSON.parse(res.body);
  };
}

test('linking is admin-only and reversible, changes all years and recomputes every page', async t => {
  const request = await setup(t);
  assert.equal((await request('/api/me')).siloEnabled, true);
  await request(post, '', null, 401);
  await request(post, '2', null, 403);
  await request(post, '2', change, 403);
  await request(post, '1', change, 403, 'text/plain');
  await request(post, '1', { ...change, siloId: 'silo:90:default' }, 404);
  await request(story + '&server=bad', '2', null, 400);
  await request(story + '&user=silo:37:default', '2', null, 403);
  assert.equal((await request(story + '&user=silo:37:default', '1')).totalSeconds, 3600);
  assert.equal((await request(story)).totalSeconds, 7200);
  assert.equal((await request(post, '1')).viewers.length, 2);
  const updated = await request(post, '1', change);
  assert.deepEqual(updated.links, { 2: change.siloId });
  assert.equal(updated.viewers.length, 1);
  await request(post, '1', change, 409);
  const recap = await request(story);
  assert.equal(recap.totalSeconds, 10800);
  assert.equal(recap.previous.totalSeconds, 3600);
  assert.equal(recap.movies.top[0].plays, 2);
  assert.equal(recap.movies.top[0].thumb, '/library/metadata/10/thumb');
  assert.equal(recap.profiles.silo, 'Same');
  assert.equal((await request(story + '&server=plex')).totalSeconds, 7200);
  assert.equal((await request(story + '&server=silo')).totalSeconds, 3600);
  assert.equal((await request('/api/admin?year=2024', '1')).totalUsers, 2);
  const board = await request('/api/leaderboard?year=2024');
  assert.equal(board.viewers.length, 1);
  assert.equal(board.viewers[0].split.silo, 3600);
  assert.doesNotMatch(JSON.stringify(board), /silo-login|silo:37:/);
  const data = await request('/api/data?year=2024&server=all');
  assert.equal(data.silo.bytes, 4300);
  assert.equal(data.activity.viewers, 1);
  assert.equal(data.activity.plays, 2);
  assert.equal(data.activity.months[3], 10800);
  assert.equal(data.bandwidth, null);
  const silo = await request('/api/data?year=2024&server=silo');
  assert.equal(silo.records, null);
  assert.equal(silo.activity.seconds, 3600);
  await request('/api/admin/refresh', '1', {});
  assert.equal((await request(story)).plays, 2);
  await request(post, '1', { ...change, link: false });
  assert.equal((await request(story)).plays, 1);
  assert.equal((await request(story + '&server=silo')).plays, 0);
});

test('Silo outages leave a labelled Plex recap and never present missing traffic as zero', async t => {
  const request = await setup(t, true);
  const recap = await request(story);
  assert.equal(recap.totalSeconds, 7200);
  assert.match(recap.warning, /Plex activity only/);
  assert.equal((await request(story + '&server=plex')).warning, undefined);
  const data = await request('/api/data?year=2024');
  assert.equal(data.silo, null);
  assert.equal(data.activity.silo, null);
  assert.equal(data.activity.plex, 7200);
  await request(story + '&server=silo', '2', null, 502);
  await request(post, '1', change, 502);
});
