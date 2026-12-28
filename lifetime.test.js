import test from 'node:test';
import assert from 'node:assert/strict';
import { lifetimeHistory, titleHistory } from './lifetime.js';
import { buildArchive } from './stats.js';
import { combine } from './sources.js';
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

test('title history includes every season, keeps repeat plays and paginates without changing totals', () => {
  const rows = Array.from({length:51}, (_, i) => ({
    ...plex, source:'plex', media_type:'episode', title:'Episode ' + i,
    grandparent_title:'North', grandparent_rating_key:55, parent_media_index:Math.floor(i / 10),
    media_index:i % 10 + 1, started:plex.started + i * 86400, play_duration:600,
    grandparent_guid:'tmdb://3', year:2020 + Math.floor(i / 10),
  }));
  const item = {type:'tv', title:'North', guid:'tmdb://3', year:2020};
  rows.push({...rows[5], source:'silo', started:plex.started + 60});
  rows.push({...rows[5], grandparent_guid:'tmdb://4'}, {...rows[1],grandparent_year:1984},
    {...rows[0],started:'unknown'}, {...plex,title:'North',source:'plex'});
  const pages = [0,25,50].map(offset=>titleHistory(rows, item, offset));
  assert.deepEqual(pages.map(page=>page.nextOffset), [25,50,null]);
  assert.deepEqual(pages.map(page=>page.items.length), [25,25,2]);
  for (const page of pages) {
    assert.equal(page.firstAt, plex.started);
    assert.equal(page.lastAt, plex.started + 50 * 86400);
    assert.equal(page.plays,52);
    assert.equal(page.seconds,52 * 600);
    assert.doesNotMatch(JSON.stringify(page), /private|tmdb|rating_key|user_id|guid|ip_address/);
  }
  assert.deepEqual(pages[0].items[0], {at:plex.started + 50 * 86400,seconds:600,source:'plex',code:'S05E01',title:'Episode 50'});
  assert.deepEqual(pages[2].items.map(i=>[i.code,i.source]), [['S00E06','silo'],['S00E01','plex']]);
});

test('movie history separates remakes, ambiguous names, conflicting identifiers and similarly named TV', () => {
  const old = {...plex, source:'plex', title:'Dune', year:1984, rating_key:11, guid:'tmdb://841', guids:[]};
  const current = {...old, year:2021, rating_key:12, guid:'tmdb://438631'};
  const translated = {...current, source:'silo', title:'Duin', rating_key:'silo:movie-tmdb-438631'};
  const rows = [old, current, translated, {...current, media_type:'episode', grandparent_title:'Dune'}];
  const summary = item => titleHistory(rows, {type:'movie',title:'Dune',...item});
  assert.equal(summary({guid:'tmdb://438631'}).plays,2);
  assert.equal(summary({guid:'tmdb://999'}).plays,0);
  assert.equal(summary({art:'/library/metadata/11/art'}).plays,1);
  assert.equal(summary({year:1984}).plays,1);
  assert.deepEqual(summary({}), {title:'Dune',type:'movie',plays:0,seconds:0,firstAt:null,lastAt:null,items:[],nextOffset:null});
});

test('archive ranks each recorded year by watch time, preserving privacy and counting exact mirrors once', () => {
  const film = {...plex,user_id:'7',started:new Date(2010,3,1,12)/1000};
  const copy = {...film,user_id:siloId,rating_key:'silo:movie-tmdb-329865'};
  const show = {...film,media_type:'episode',grandparent_title:'Voyage',grandparent_year:2009,
    grandparent_rating_key:555,parent_media_index:1,media_index:1,title:'Pilot',play_duration:3600};
  const repeat = {...copy,started:new Date(2021,0,1)/1000};
  const rows = combine([film,show,{...show,media_index:2,started:show.started+7200},
    {...film,user_id:9,title:'Private',play_duration:1e6}], [copy,repeat],
    [{user_id:'7'}],[{user_id:siloId}],new Map([['7',siloId]]),'all').rows;
  const refs = [];
  assert.deepEqual(buildArchive(rows, '7', item=>String(refs.push(item))), [
    {year:2021,seconds:6800,plays:1,favourite:{title:'Arrival',type:'movie',artRef:'1'}},
    {year:2010,seconds:14000,plays:3,favourite:{title:'Voyage',type:'tv',artRef:'2'}},
  ]);
  assert.equal(refs[1].year,2009);
  assert.equal(refs[1].art, '/library/metadata/555/art');
  const timeline = titleHistory(rows.filter(r=>r.user_id==='7'),refs[0]);
  assert.deepEqual(timeline.items.map(r=>r.source), ['silo','both']);
  assert.deepEqual(buildArchive(rows,'unknown'), []);
});

test('lifetime playback spans years, follows both page types and filters exact owners even if upstream does not', async () => {
  const called = [], requests = [];
  const tautulli = async (cmd, params, signal) => {
    called.push({ cmd, params, signal });
    return { recordsFiltered: 4, recordsTotal: 500, data: params.start === 0 ? [
      { ...plex, user_id: 8, title: 'private' },
      { ...plex, genres:[{tag:'Adventure',details:'private'},'Drama',null], grandparent_genres:[{name:'Comedy'}] },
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
  assert.deepEqual(result.rows[0].genres, ['Adventure','Drama']);
  assert.deepEqual(result.rows[0].grandparent_genres, ['Comedy']);
  const episode = result.rows[2];
  assert.equal(episode.grandparent_title, 'Series');
  assert.equal(episode.grandparent_guid, 'tvdb://55');
  assert.equal(episode.parent_media_index, 1);
  assert.equal(episode.media_index, 2);
  assert.equal(episode.percent_complete, 100);
  assert.doesNotMatch(JSON.stringify(result), /private|profile_name|session_id|client_ip/);
});

test('only private history retains validated provider stops, and the title timeline never exposes them', async () => {
  const stop = plex.started + 36000;
  const invalid = [0,plex.started-10,stop*1000,[stop],true,'private'];
  const data = [String(stop),...invalid].map(stopped=>({...plex,media_type:'episode',grandparent_title:'North',stopped}));
  data.push({...plex,stopped:stop});
  const tautulli = async () => ({recordsFiltered:data.length,data});
  const silo = mockSilo(()=>page([attempt,{...attempt,session_id:'resumed',completed:true,
    started_at:'2022-01-01T10:00:00Z',ended_at:'2022-01-01T10:04:00Z',played_seconds:240}]));
  const {rows} = await lifetimeHistory({tautulli,silo,plexId:'7',siloId,cached:cache()});
  assert.equal(rows[0].stopped,stop);
  assert.ok(rows.slice(1,-2).every(row=>!('stopped' in row)));
  assert.equal(rows.at(-2).stopped,stop);
  assert.doesNotMatch(JSON.stringify(titleHistory(rows,{type:'movie',title:'Arrival',guid:plex.guid})),/stopped/);
  assert.equal(rows.at(-1).stopped,Date.parse('2022-01-01T10:04:00Z')/1000);
  assert.equal(rows.at(-1).play_duration,300);
  const history=titleHistory(rows,{type:'tv',title:'Series',guid:'tvdb://55'});
  assert.equal(history.plays,1);
  assert.doesNotMatch(JSON.stringify(history),/stopped|private|session_id/);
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
