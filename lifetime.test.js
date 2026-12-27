import test from 'node:test';
import assert from 'node:assert/strict';
import { lifetimeHistory } from './lifetime.js';
import { createSilo } from './silo.js';

function cache() {
  const values = new Map();
  return (key, ms, read) => {
    assert.equal(ms, 300000);
    if (!values.has(key)) values.set(key, read());
    return values.get(key);
  };
}
const plex = { user_id: 7, media_type: 'movie', title: 'Arrival', year: 2016, rating_key: '123',
  started: 1481788800, play_duration: 6800, percent_complete: 93, guid: 'imdb://tt2543164',
  guids: [{ id: 'tmdb://329865', token: 'private' }], friendly_name: 'private', ip_address: 'private' };
const siloId = 'silo:9007199254740993:house%3A1';
const attempt = {
  session_id: 'episode1', user_id: '9007199254740993', profile_id: 'house:1',
  media_item_id: 'episode-tvdb-55-1-2', media_type: 'episode', series_title: 'Series', media_title: 'Pilot',
  started_at: '2021-12-31T23:59:00Z', ended_at: '2022-01-01T00:00:00Z', played_seconds: 60,
  profile_name: 'private', device_platform: 'private', client_ip: 'private',
};
function mockSilo(read) {
  return createSilo({ url: 'https://silo.test/', apiKey: 'example', fetchImpl: async (target, options) => {
    const { pathname, searchParams } = new URL(target);
    assert.equal(pathname, '/api/v2/admin/playback-history');
    const page = await read(Object.fromEntries(searchParams), options.signal);
    return Response.json(page);
  } });
}
const page = (items, next_cursor = null) => ({ items, page: { has_more: !!next_cursor, next_cursor } });

test('lifetime playback spans years, follows both page types and filters exact owners even if upstream does not', async () => {
  const called = [], requests = [];
  const tautulli = async (cmd, params, signal) => {
    called.push({ cmd, params, signal });
    return { recordsFiltered: 4, recordsTotal: 500, data: params.start === 0 ? [
      { ...plex, user_id: 8, title: 'private' }, plex,
    ] : [
      { ...plex, user_id: [7], title: 'private' },
      { ...plex, user_id: '7', title: 'Dune', started: 1710633600, play_duration: undefined, duration: 7200 },
    ] };
  };
  const silo = mockSilo((params, signal) => {
    requests.push({ params, signal });
    return params.cursor ? page([attempt, {
      ...attempt, session_id: 'episode2', started_at: '2022-01-01T00:00:01Z', ended_at: '2022-01-01T00:20:01Z',
      played_seconds: 1200, completed: true,
    }]) : page([
      { ...attempt, user_id: '9007199254740992', media_title: 'private' },
      { ...attempt, profile_id: 'house:2', media_title: 'private' }, attempt,
    ], 'opaque+/= token');
  });
  const result = await lifetimeHistory({ tautulli, silo, plexId: '7', siloId, cached: cache() });
  assert.equal(result.partial, false);
  assert.deepEqual(called.map(c => c.params.start), [0, 2]);
  for (const { cmd, params, signal } of called) {
    assert.equal(cmd, 'get_history');
    assert.equal(params.user_id, '7');
    assert.equal(params.include_activity, 0);
    assert.equal(params.grouping, 1);
    assert.ok(!('before' in params || 'after' in params));
    assert.ok(signal instanceof AbortSignal);
  }
  assert.equal(requests.length, 2);
  assert.deepEqual(requests[0].params, { user_id: attempt.user_id, profile_id: 'house:1', limit: '200' });
  assert.deepEqual(requests[1].params, { ...requests[0].params, cursor: 'opaque+/= token' });
  assert.ok(requests[0].signal instanceof AbortSignal);
  assert.deepEqual(result.rows.map(r => [r.user_id, r.title, r.play_duration]), [
    ['7', 'Arrival', 6800], ['7', 'Dune', 7200], [siloId, 'Pilot', 1260],
  ]);
  assert.equal(result.rows[0].guid, plex.guid);
  assert.equal(result.rows[0].guids, 'tmdb://329865');
  assert.equal(result.rows[0].year, 2016);
  const episode = result.rows[2];
  assert.equal(episode.grandparent_title, 'Series');
  assert.equal(episode.grandparent_guid, 'tvdb://55');
  assert.equal(episode.parent_media_index, 1);
  assert.equal(episode.media_index, 2);
  assert.equal(episode.percent_complete, 100);
  assert.doesNotMatch(JSON.stringify(result), /private|profile_name|session_id|client_ip/);
});

test('only requested identities are loaded and cached separately across linking, unlinking and switching', async () => {
  const calls = [];
  const options = {
    cached: cache(),
    tautulli: async (_, { user_id }) => {
      calls.push(user_id);
      return { data: [{ ...plex, user_id }], recordsFiltered: '1' };
    },
    silo: mockSilo(({ profile_id }) => { calls.push(profile_id); return page([{ ...attempt, profile_id }]); }),
  };
  const load = params => lifetimeHistory({ ...options, ...params });
  assert.deepEqual(await load({}), { rows: [], partial: false });
  const direct = await load({ plexId: '7' });
  direct.rows[0].user_id = 'changed';
  assert.deepEqual(calls, ['7']);
  const pair = { plexId: '7', siloId };
  const [a, b] = await Promise.all([load(pair), load(pair)]);
  assert.deepEqual(a, b);
  assert.deepEqual(a.rows.map(r => r.user_id), ['7', siloId]);
  assert.deepEqual((await load({ siloId })).rows.map(r => r.user_id), [siloId]);
  assert.deepEqual((await load({ plexId: '8' })).rows.map(r => r.user_id), ['8']);
  await load({ siloId: 'silo:9007199254740993:other' });
  assert.deepEqual(calls, ['7', 'house:1', '8', 'other']);
});

test('an outage, incomplete pagination or a repeated cursor keeps available progress and flags partial history', async () => {
  const bad = async () => { throw new Error('private upstream details'); };
  const good = async () => ({ recordsFiltered: 1, data: [plex] });
  const pair = { plexId: '7', siloId, cached: cache() };
  const withPlex = await lifetimeHistory({ ...pair, tautulli: good, silo: mockSilo(bad) });
  assert.deepEqual(withPlex.rows.map(r => r.user_id), ['7']);
  assert.ok(withPlex.partial);
  const withSilo = await lifetimeHistory({ ...pair, cached: cache(), tautulli: bad, silo: mockSilo(() => page([attempt])) });
  assert.deepEqual(withSilo.rows.map(r => r.user_id), [siloId]);
  assert.ok(withSilo.partial);
  for (const next of [bad, async () => ({ recordsFiltered: 2, data: [] }), async () => null,
    async () => ({ recordsFiltered: 2, data: [{ ...plex, row_id: 1 }] })]) {
    const result = await lifetimeHistory({
      ...pair, cached: cache(), silo: mockSilo(() => page([attempt], 'repeat')),
      tautulli: async (_, { start }) => start ? next() : { recordsFiltered: 2, data: [{ ...plex, row_id: 1 }] },
    });
    assert.ok(result.partial);
    assert.deepEqual(result.rows.map(r => r.user_id), ['7', siloId]);
    assert.doesNotMatch(JSON.stringify(result), /private/);
  }
});

test('invalid owner identifiers never result in an unfiltered history query', async () => {
  let calls = 0;
  const unexpected = () => { calls++; throw new Error(); };
  for (const [plexId, siloId] of [['1,2', 'silo:2:'], ['all', 'silo:4:..'], ['', 'silo:2:bad%'], [7, 'silo:1:a:b']]) {
    const result = await lifetimeHistory({ plexId, siloId, cached: cache(), tautulli: unexpected, silo: mockSilo(unexpected) });
    assert.deepEqual(result, { rows: [], partial: true });
  }
  assert.equal(calls, 0);
});

test('providers have finite page budgets even when every response says there is more', async () => {
  let p = 0, s = 0;
  const result = await lifetimeHistory({
    cached: cache(), plexId: '7', siloId,
    tautulli: async () => ({ recordsFiltered: 1e6, data: [{ ...plex, row_id: ++p }] }),
    silo: mockSilo(() => page([attempt], String(++s))),
  });
  assert.equal(result.partial, true);
  assert.deepEqual([p, s], [50, 250]);
  assert.equal(result.rows.length, 51);
});

test('stalled providers are aborted and do not hold up the other source indefinitely', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const signals = [];
  const stalled = (_, params, signal) => { signals.push(signal); return new Promise(() => {}); };
  const pending = lifetimeHistory({
    cached: cache(), plexId: '7', siloId, tautulli: stalled,
    silo: mockSilo((params, signal) => stalled(null, params, signal)),
  });
  t.mock.timers.tick(15000);
  assert.deepEqual(await pending, { rows: [], partial: true });
  assert.equal(signals.length, 2);
  assert.ok(signals.every(signal => signal.aborted));
});
