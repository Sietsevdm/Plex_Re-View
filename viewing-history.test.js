import test from 'node:test';
import assert from 'node:assert/strict';
import { buildOnThisDay, buildWrapped } from './stats.js';
import { combine } from './sources.js';

const time = local => Date.parse(local) / 1000;
const film = (i, overrides = {}) => ({
  user_id:1, media_type:'movie', rating_key:i + 1, title:'Film ' + i,
  started:new Date(2025, 0, 6 + i, 19).getTime() / 1000, duration:3600, ...overrides,
});
const tv = (i, overrides) => film(i, {
  media_type:'episode', grandparent_title:'Series', grandparent_rating_key:1000,
  parent_media_index:1, media_index:i + 1, ...overrides,
});
const list = (n, fn) => Array.from({length:n}, (_, i) => fn(i));
const recap = (rows, register) => buildWrapped(rows, '1', 2025, [], register);
const highlights = rows => recap(rows).highlights;

test('marathon joins across midnight, excluding overlap and idle time and respecting the 15 minute limit', () => {
  const rows = [
    film(0,{started:time('2025-01-07T23:30')}),
    tv(1,{started:time('2025-01-07T23:45'), play_duration:300}),
    tv(2,{started:time('2025-01-08T00:45'), play_duration:1800}),
    tv(3,{started:time('2025-01-08T01:30:01')}),
    film(4,{started:time('2025-01-08T01:20'), play_duration:0}),
    film(5,{started:time('2025-01-08T01:20'), media_type:'track', duration:9000}),
    film(6,{started:time('2025-01-08T01:20'), user_id:2, duration:9000}),
    film(7,{started:time('2024-12-31T23:59'), duration:9000}),
  ];
  const d = recap(rows.reverse(), item => item.type);
  const {marathon:m} = d.highlights;
  assert.equal(m.seconds,5400);
  assert.equal(m.plays,3);
  assert.equal(m.gapMinutes,15);
  assert.deepEqual([m.day,m.start,m.endDay,m.end],['2025-01-07','23:30','2025-01-08','01:15']);
  assert.deepEqual(m.titles.map(t => [t.at, t.title, t.code, t.seconds, t.artRef]),[
    ['23:30','Film 0','',3600,'movie'], ['23:45','Series','S01E02',300,'tv'], ['00:45','Series','S01E03',1800,'tv'],
  ]);
});

test('marathon ranks actual watch time, takes the earliest tie and bounds only the timeline', () => {
  const episodes = list(8, i => tv(i,{started:time('2025-01-03T19:00') + i * 1200, duration:600}));
  const d = highlights([film(1,{duration:4800}), ...episodes.reverse()]);
  assert.equal(d.marathon.plays,8);
  assert.equal(d.marathon.titles.length,6);
  assert.equal(d.marathon.titles[0].code,'S01E01');
  assert.equal(d.marathon.seconds,4800);
  assert.equal(highlights([...episodes, film(2,{duration:4801})]).marathon.plays,1);
  const empty = highlights([film(1,{media_type:'track'}),tv(2,{play_duration:-3}),film(3,{duration:NaN})]);
  assert.equal(empty.marathon,undefined);
  assert.equal(empty.personality,undefined);
  assert.equal(empty.titles,undefined);
});

test('local time changes never add or subtract playback seconds', () => {
  for (const day of ['2025-03-30','2025-10-26']) {
    const start = time(day + 'T01:30'), end = new Date((start + 7200) * 1000);
    const {marathon} = highlights([tv(1,{started:start}), tv(2,{started:start+3600})]);
    assert.equal(marathon.seconds,7200);
    assert.equal(marathon.end,String(end.getHours()).padStart(2,'0') + ':30');
  }
});

test('personalities have an explicit viewing pattern and a measured reason for the signed-in viewer', () => {
  const examples = [
    ['casual', [tv(1)], /one day/],
    ['night-owl', list(3,i => tv(i,{started:new Date(2025,0,6+i,23,30).getTime()/1000})), /50%/],
    ['rewatcher', list(4,i => tv(i,{media_index:'1',percent_complete:100})), /3 of your 4/],
    ['ritualist', list(21,tv), /21 days/],
    ['loyalist', list(8,tv), /Series accounted for 100%/],
    ['weekend', [tv(5),tv(6),tv(12)], /100%/],
    ['cinephile', list(3,film), /100%/],
    ['binge', list(3,i => tv(i,{duration:10800})), /100%/],
    ['explorer', list(12,i => tv(i,{grandparent_rating_key:i+30,grandparent_title:'Show '+i})), /12 different/],
    ['completionist', list(10,i => film(i,{percent_complete:90})), /all 10 plays/],
    ['film-critic', list(5,i => film(i,{percent_complete:i<3 ? 49 : 50})), /3 of 5 movie/],
    ['balanced', [film(0),tv(1),tv(2)], /3 days/],
  ];
  for (const [expected,rows,reason] of examples) {
    const extras = [film(3,{user_id:2, duration:90000}), film(4,{media_type:'track', duration:90000})];
    const {personality} = highlights([...rows.reverse(), ...extras]);
    assert.equal(personality.id,expected);
    assert.match(personality.reason,reason);
    assert.ok(personality.name && personality.description);
  }
});

test('unknown progress and zero-length plays do not create the completionist or critic traits', () => {
  for (const unknown of [null,undefined,'',false,120,-1]) {
    const rows = list(10,i=>film(i,{percent_complete:i ? 90 : unknown}));
    assert.notEqual(highlights([...rows,film(11,{duration:0,percent_complete:90})]).personality.id,'completionist');
    const critics = list(10,i=>film(i,{percent_complete:i<3 ? 49 : unknown}));
    assert.notEqual(highlights(critics).personality.id,'film-critic');
  }
});

test('on this day uses matching local dates from one to three years ago and only registers the selected artwork', () => {
  const rows = [
    tv(1,{started:time('2025-07-12T00:05'),parent_media_index:'00',media_index:'04'}),
    film(2,{started:time('2025-07-12T23:00')}),
    film(3,{started:null, date:time('2024-07-12T23:59:59')}),
    film(4,{started:time('2023-07-12T00:00')}),
    film(5,{started:time('2022-07-12T00:00')}),
    film(6,{started:time('2026-07-12T00:00')}),
    film(7,{started:time('2025-07-12T00:00'),user_id:2,duration:9000}),
    film(8,{started:time('2024-07-13T00:00'),duration:9000}),
    film(9,{started:time('2025-07-12T00:00'),duration:9000,title:null}),
  ];
  const seen = [];
  const picks = buildOnThisDay(rows.reverse(),'1',new Date(2026,6,12),item=>{seen.push(item.title);return item.type;});
  assert.deepEqual(seen,['Series','Film 3','Film 4']);
  assert.deepEqual(picks.map(r => [r.year,r.yearsAgo,r.day,r.title,r.code,r.artRef]), [
    [2025,1,'2025-07-12','Series','S00E04','tv'],
    [2024,2,'2024-07-12','Film 3','','movie'],
    [2023,3,'2023-07-12','Film 4','','movie'],
  ]);
  assert.equal(picks[1].at,time('2024-07-12T23:59:59'));
  assert.equal(picks[1].seconds,3600);
  assert.deepEqual(buildOnThisDay([film(1,{started:time('2023-02-28T15:00')}),
    film(2,{started:time('2023-03-01T15:00')})],1,new Date(2024,1,29)),[]);
});

test('on this day honours linked server scopes and picks the longest valid play', () => {
  const siloId='silo:8:p', accounts=[{user_id:'1'}], silo=[{user_id:siloId}];
  const linked=new Map([['1',siloId]]), today=new Date(2026,0,6);
  const plex=[film(0)], other=[film(0,{user_id:siloId,title:'Other',rating_key:'silo:other',duration:4500})];
  const pick = (scope,links) => buildOnThisDay(combine(plex,other,accounts,silo,links,scope).rows,1,today);
  assert.equal(pick('all', linked)[0].title,'Other');
  assert.equal(pick('silo', linked)[0].title,'Other');
  assert.equal(pick('plex', linked)[0].title,'Film 0');
  assert.equal(pick('all', new Map())[0].title,'Film 0');
  assert.deepEqual(pick('silo', new Map()),[]);
});

test('credits rank the top 20 combined titles and privately aggregate known episode watch seconds', () => {
  const rows = [
    ...list(25,i=>film(i,{duration:100+i})),tv(1,{media_index:'01',duration:90}),
    tv(2,{media_index:1,duration:10}),tv(3,{media_index:2,duration:50}),
    tv(4,{media_index:1,parent_media_index:0,duration:1}),tv(5,{media_index:null,duration:20}),
    tv(6,{media_index:2,user_id:2,duration:30000}),tv(7,{media_index:1,play_duration:0}),
  ];
  const times = [];
  const d = recap(rows, (item,timing) => {
    if (timing) times.push([item.title,timing]);
    return 'art-' + item.title;
  });
  const titles = d.highlights.titles;
  assert.equal(times.length,20);
  assert.equal(titles.length,20);
  assert.equal(titles[0].artRef,d.shows.top[0].artRef);
  assert.deepEqual(titles[0],{title:'Series',type:'tv',seconds:171,plays:5,thumb:'/library/metadata/1000/thumb',artRef:'art-Series',
    day:'2025-01-07',order:0});
  assert.equal(titles[1].title,'Film 24');
  assert.equal(titles.at(-1).title,'Film 6');
  assert.deepEqual(new Map(times).get('Series'),{seconds:171,episodes:[
    {season:1,episode:1,seconds:100},{season:1,episode:2,seconds:50},{season:0,episode:1,seconds:1},
  ]});
  assert.deepEqual(new Map(times).get('Film 24'),{seconds:124,episodes:[]});
  assert.equal(d.shows.top.length,1);
  assert.equal(d.movies.top.length,5);
});
