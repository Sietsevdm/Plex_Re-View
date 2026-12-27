import test from 'node:test';
import assert from 'node:assert/strict';
import { createSilo } from './silo.js';

// Condensed v2 envelopes from Silo's playback-history, insights/people and
// insights/bandwidth fixtures. The mock records actual requests, including
// query parameters, so these tests also exercise pagination and authorization.
function mock(responses, url = 'http://silo:8090') {
  const requests = [];
  const client = createSilo({ url, apiKey: 'sa_example', fetchImpl: async (target, options) => {
    requests.push({ url: new URL(target), ...options });
    const result = responses.shift();
    if (result instanceof Error) throw result;
    return result instanceof Response ? result : Response.json(result);
  } });
  return { ...client, requests };
}
const page = (items, next = '') => ({ items, page: { has_more: !!next, next_cursor: next } });
const stamp = seconds => new Date(Date.UTC(2026, 4, 1, 0, 0, seconds)).toISOString();
const attempt = (id, start, seconds, fields = {}) => ({
  session_id: id, user_id: '9007199254740993', username: 'noor', profile_id: 'default', profile_name: 'Noor',
  media_item_id: 'movie-tmdb-693134', media_title: 'Dune: Part Two', media_type: 'movie',
  started_at: stamp(start), ended_at: stamp(start + seconds), play_method: 'direct_play',
  measured: true, played_seconds: seconds, end_position_seconds: seconds, duration_seconds: 10000,
  completed: false, device_platform: 'iOS', client_ip: 'private', device_id: 'private', ...fields,
});

test('Silo people are keyed by both account and profile, preserving large IDs and omitting role and private fields', async () => {
  const account = { username: 'family', role: 'admin', profiles: [
    { profile_id: 'default', profile_name: 'Noor' },
    { profile_id: 'abc:2', profile_name: 'Alex' },
  ] };
  const { users, requests } = mock([
    { total_accounts: 2, accounts: [{ ...account, user_id: '9007199254740993' }] },
    { total_accounts: 2, accounts: [{ ...account, user_id: '22', profiles: account.profiles.slice(0, 1) }] },
  ], 'https://example.test/streaming/api/v2/');
  assert.deepEqual(await users(), [
    { user_id: 'silo:9007199254740993:default', friendly_name: 'Noor' },
    { user_id: 'silo:9007199254740993:abc%3A2', friendly_name: 'Alex' },
    { user_id: 'silo:22:default', friendly_name: 'Noor' },
  ]);
  assert.deepEqual(requests.map(r => r.url.searchParams.get('offset')), ['0', '1']);
  for (const r of requests) {
    assert.equal(r.url.pathname, '/streaming/api/v2/admin/insights/people');
    assert.equal(r.url.searchParams.get('range'), 'all');
    assert.equal(r.url.searchParams.get('limit'), '100');
    assert.equal(r.headers.Authorization, 'Bearer sa_example');
    assert.equal(r.redirect, 'error');
    assert.ok(r.signal instanceof AbortSignal);
    assert.doesNotMatch(r.url.href, /sa_example/);
  }
});

test('shared Silo statistics do not use account names or email addresses as labels', async () => {
  const account = { username: 'private@example.test', user_id: '22', profiles: [
    { profile_id: 'default', profile_name: 'private@example.test' },
    { profile_id: 'abc', profile_name: '' },
  ] };
  const { users, history } = mock([{ total_accounts: 1, accounts: [account] },
    page([attempt('1', 0, 100, { profile_name: 'private@example.test' })])]);
  assert.deepEqual((await users()).map(p => p.friendly_name), ['Silo viewer', 'Silo viewer']);
  assert.doesNotMatch(JSON.stringify(await history(2026)), /@|private/);
});

test('Playback History paginates by opaque cursor, honors local year starts and reads provider IDs', async () => {
  const a = attempt('1', 0, 120, { completed: true, end_position_seconds: 9000, started_at: new Date(2026, 0, 1).toISOString() });
  const b = attempt('2', 0, 2700, {
    media_item_id: 'episode-tvdb-296762-1-5', media_type: 'episode', series_title: 'Example',
    media_title: 'Test episode', season_number: 1, episode_number: 5, play_method: 'transcode',
  });
  const out = attempt('3', 0, 1000, { started_at: new Date(2027, 0, 1).toISOString() });
  const legacy = attempt('4', 3600, 800, { media_item_id: '9988', media_title: 'Local movie', duration_seconds: null });
  const { history, requests } = mock([page([out, b], 'opaque+/= token'), page([b, a, legacy])]);
  const rows = await history(2026);
  assert.equal(requests.length, 2);
  for (const { url } of requests) {
    assert.equal(url.pathname, '/api/v2/admin/playback-history');
    assert.equal(url.searchParams.get('limit'), '200');
    assert.equal(url.searchParams.get('started_after'), new Date(2026, 0, 1).toISOString());
    assert.equal(url.searchParams.get('started_before'), new Date(2027, 0, 1).toISOString());
    assert.equal(url.searchParams.has('offset'), false);
  }
  assert.equal(requests[1].url.searchParams.get('cursor'), 'opaque+/= token');
  assert.equal(rows.length, 3);
  assert.equal(rows[0].user_id, 'silo:9007199254740993:default');
  assert.equal(rows[0].source, 'silo');
  assert.equal(rows[0].guid, 'tmdb://693134');
  assert.equal(rows[0].play_duration, 120);
  assert.equal(rows[0].percent_complete, 100);
  assert.equal(rows[1].full_title, 'Example - S01E05');
  assert.equal(rows[1].grandparent_guid, 'tvdb://296762');
  assert.equal(rows[1].grandparent_rating_key, 'silo:series-tvdb-296762');
  assert.equal('stopped' in rows[1], false);
  assert.equal(rows[1].transcode_decision, 'transcode');
  assert.equal(rows[2].guid, undefined);
  assert.equal(rows[2].rating_key, 'silo:9988');
  assert.equal(rows[2].percent_complete, undefined);
  assert.doesNotMatch(JSON.stringify(rows), /private/);
});

test('Silo counts a resume once, keeps rewatches and separate profiles, and excludes false starts', async () => {
  const entries = [
    attempt('1', 0, 20),
    attempt('2', 25, 300, { play_method: 'transcode', completed: true }),
    attempt('3', 325, 50),
    attempt('4', 380, 100, { profile_id: 'guest' }),
    attempt('5', 90000, 50),
    attempt('6', 200000, 20),
    attempt('7', 300000, 12, { completed: true }),
  ];
  const rows = await mock([page(entries.reverse())]).history(2026);
  assert.deepEqual(rows.map(r => r.duration), [320, 50, 100, 50, 12]);
  assert.equal(rows[0].transcode_decision, 'transcode');
  assert.equal(rows[0].percent_complete, 100);
  assert.equal(rows[2].user_id, 'silo:9007199254740993:guest');
});

test('Silo method switches continue playback and unmeasured sessions cannot claim the full resume position', async () => {
  const rows = await mock([page([
    attempt('1', 0, 40, { completed: true, end_reason: 'replaced' }),
    attempt('2', 45, 600, { measured: false, played_seconds: null, end_position_seconds: 9600 }),
    attempt('3', 700, 50, { media_item_id: 'movie-imdb-tt0133093', measured: false, end_position_seconds: 35 }),
  ])]).history(2026);
  assert.deepEqual(rows.map(r => r.duration), [640, 35]);
  assert.equal(rows[1].guid, 'imdb://tt0133093');
});

test('Silo bandwidth uses UTC days and distinguishes playback estimates from older total egress', async () => {
  const { bandwidth, requests } = mock([
    { summary: { playback_egress_bytes: 90, total_egress_bytes: 130 }, points: [
      { date: '2024-02-29', playback_egress_bytes: 70 }, { date: '2024-12-31', playback_egress_bytes: 20 },
    ] },
    { summary: { total_egress_bytes: 130 }, points: [{ date: '2025-03-01', egress_bytes: 130 }] },
    { summary: { total_egress_bytes: 0 }, points: [] },
  ]);
  assert.deepEqual(await bandwidth(2024), { year: 2024, bytes: 90, playbackOnly: true, months: [0,70,0,0,0,0,0,0,0,0,0,20] });
  assert.equal(requests[0].url.pathname, '/api/v2/admin/insights/bandwidth');
  assert.deepEqual(Object.fromEntries(requests[0].url.searchParams), {
    range: 'custom', from_date: '2024-01-01', to_date: '2024-12-31', tz: 'UTC',
  });
  assert.deepEqual(await bandwidth(2025), { year: 2025, bytes: 130, playbackOnly: false, months: [0,0,130,0,0,0,0,0,0,0,0,0] });
  assert.equal(await bandwidth(2022), null);
});

test('Invalid pages and transport errors fail without revealing URLs, credentials or partial histories', async () => {
  assert.throws(() => mock([], 'http://user:secret@silo/'), /^Error: Invalid SILO_URL$/);
  for (const response of [new Error('secret URL'), new Response('secret', { status: 403 }), new Response('secret')]) {
    await assert.rejects(mock([response]).users(), error => !/secret|sa_example/.test(error.message));
  }
  const p = page([attempt('1', 0, 60)], 'same');
  await assert.rejects(mock([p, p]).history(2026), /incomplete/);
  await assert.rejects(mock([{ total_accounts: 1, accounts: [] }]).users(), /incomplete/);
  await assert.rejects(mock([page([attempt('1', 0, 60, { profile_id: null })])]).history(2026), /incomplete/);
});
