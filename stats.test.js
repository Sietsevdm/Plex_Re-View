import test from 'node:test';
import assert from 'node:assert/strict';
import { buildWrapped, buildLeaderboard, bandwidthByYear } from './stats.js';

const t = s => Date.parse(s) / 1000; // no "Z" = local time, like the server
const rows = [
  { user_id: 1, started: t('2025-03-01T22:00'), duration: 3600, media_type: 'episode', grandparent_title: 'Show A', grandparent_rating_key: 10, full_title: 'Show A - Ep1', platform: 'Roku', transcode_decision: 'transcode' },
  { user_id: 1, started: t('2025-03-02T23:00'), duration: 3600, media_type: 'episode', grandparent_title: 'Show A', grandparent_rating_key: 10, platform: 'Roku' },
  { user_id: 1, started: t('2025-03-03T20:00'), play_duration: 7200, duration: 9000, media_type: 'movie', title: 'Movie B', rating_key: 20, percent_complete: 30, platform: 'Chrome' },
  { user_id: 1, started: t('2024-12-31T20:00'), duration: 99999, media_type: 'movie', title: 'Last year' },
  { user_id: 2, started: t('2025-05-05T10:00'), duration: 100, media_type: 'track', grandparent_title: 'Artist' },
];

test('builds a user year', () => {
  const w = buildWrapped(rows, '1', 2025);
  assert.equal(w.totalSeconds, 14400);
  assert.equal(w.plays, 3);
  assert.equal(w.shows.top[0].title, 'Show A');
  assert.equal(w.shows.top[0].plays, 2);
  assert.equal(w.movies.seconds, 7200); // play_duration wins over duration
  assert.equal(w.streak, 3);
  assert.equal(w.streakEnd, '2025-03-03');
  assert.equal(w.binge.day, '2025-03-03');
  assert.equal(w.binge.top.title, 'Movie B');
  assert.equal(w.abandoned, 1);
  assert.equal(w.hours[22], 3600);
  assert.deepEqual(w.platforms.map(p => p.seconds), [7200, 7200]);
  assert.equal(w.first.title, 'Show A - Ep1');
  assert.deepEqual(w.server, { rank: 1, users: 2, seconds: 14500 });
});

test('the fingerprint uses local video start dates, watch seconds and known progress for this viewer and year', () => {
  const movie = rows[2];
  const play = (time, duration, percent_complete) => ({
    ...movie, started:t('2025-03-'+time), play_duration:duration, percent_complete,
  });
  const history = [
    play('01T18:00',3600,89.9),play('01T23:30',7200,90),
    play('02T20:00',10799,'100'),play('03T21:00',600,null),
    play('03T22:00',0,100),play('03T23:00',-30,100),
    {...play('03T02:00',10800,95),media_type:'track'},
    {...play('03T02:00',10800,95),user_id:2}, rows[3],
  ];
  assert.deepEqual(buildWrapped(history, 1, 2025).highlights.fingerprint,{
    seconds:10800+10799+600,bingeSeconds:10800,lateSeconds:5400,
    repeatFinishes:1,identifiedFinishes:2,titles:1,identifiedPlays:4,finishes:2,knownProgress:3,
  });
  assert.equal(buildWrapped(history, 1, 2024).highlights.fingerprint.repeatFinishes,0);
  assert.equal(buildWrapped(history, 1, 2023).highlights.fingerprint,undefined);
  assert.equal(buildWrapped(rows, 2, 2025).highlights.fingerprint,undefined);
});

test('empty year', () => {
  const w = buildWrapped(rows, '3', 2025);
  assert.equal(w.plays, 0);
  assert.equal(w.binge, undefined);
  assert.equal(w.backdrop, null);
  assert.deepEqual(w.backdrops, []);
  assert.equal(w.server.rank, 0);
});

test('hidden gem counts distinct finishers in scope and only returns the current viewer’s rare film and aggregate', () => {
  const finished = {...rows[2], title:'Rare', year:1993, guid:'tmdb://17', percent_complete:90, play_duration:6000};
  const popular = {...finished, title:'Popular', rating_key:24, guid:'tmdb://25'};
  const crowd = Array.from({length:19},(_,i)=>({...popular,user_id:i+2,friendly_name:'secret'}));
  const history = [finished,{...finished,started:finished.started+86400},popular,...crowd,
    {...finished,user_id:2,title:'Translated',rating_key:57,guid:'com.plexapp.agents.themoviedb://17?lang=de'},
    {...finished,user_id:'2',rating_key:'silo:movie-tmdb-17'},
    {...finished,user_id:3,rating_key:87,year:2022,guid:'tmdb://21'},
    {...finished,user_id:4,percent_complete:89},
    {...finished,user_id:21,started:t('2024-12-01T22:00')},
    {...popular,user_id:22,percent_complete:null},
    {...popular,user_id:23,media_type:'episode',grandparent_title:'Series'},
    {...popular,user_id:24,play_duration:0},
    {...popular,user_id:25,title:' '},
  ];
  const d=buildWrapped(history,1,2025,[],item=>'art-'+item.title);
  assert.deepEqual(d.highlights.hiddenGem,{title:'Rare',type:'movie',year:1993,seconds:12000,
    thumb:'/library/metadata/20/thumb',artRef:'art-Rare',viewers:2,audience:20});
  assert.equal(d.highlights.hiddenGem.artRef,d.movies.top[0].artRef);
  assert.doesNotMatch(JSON.stringify(d.highlights.hiddenGem),/secret|user_id|guid|tmdb|Translated/);
  assert.equal(buildWrapped(history,4,2025).highlights.hiddenGem,undefined);
  assert.equal(buildWrapped(history,1,2025,[],undefined,undefined,{partial:true}).highlights.hiddenGem,undefined);
});

test('hidden gem skips tiny audiences, unknown outcomes and common films, using watch time to break ties', () => {
  const film={...rows[2],title:'A',percent_complete:98};
  const other={...film,title:'B',rating_key:21,play_duration:5000};
  const guests=Array.from({length:9},(_,i)=>({...film,title:'C',rating_key:22,user_id:i+2}));
  const gem=history=>buildWrapped(history,1,2025).highlights.hiddenGem;
  assert.equal(gem([film,...guests.slice(1)]),undefined);
  assert.equal(gem([film,...guests,{...film,user_id:3}]),undefined);
  assert.equal(gem([film,...guests,{...film,user_id:3,percent_complete:undefined}]),undefined);
  assert.equal(gem([{...film,percent_complete:89},...guests]),undefined);
  assert.equal(gem([film,other,...guests]).title,'A');
  assert.equal(gem([film,...guests]).viewers,1);
});

test('binge posters collapse repeat plays and keep a TV adaptation separate from its movie', () => {
  const film = { ...rows[2], title: 'Remake', play_duration: 400 };
  const repeat = { ...film, play_duration: 200 };
  const single = buildWrapped([film, repeat], 1, 2025).binge;
  assert.equal(single.top.plays, 2);
  assert.deepEqual(single.titles, [{ title: 'Remake', seconds: 600, thumb: '/library/metadata/20/thumb' }]);

  const episode = { ...rows[0], started: film.started, grandparent_title: film.title, duration: 300 };
  const w = buildWrapped([episode, film, repeat], 1, 2025, [], item => 'ref-' + item.type);
  assert.deepEqual(w.binge.titles, [
    { ...single.titles[0], artRef: 'ref-movie' },
    { title: 'Remake', seconds: 300, thumb: '/library/metadata/10/thumb', artRef: 'ref-tv' },
  ]);
  assert.equal(w.binge.top.artRef, w.movies.top[0].artRef);
});

test('binge ranks three distinct titles using only that viewer and day, with stable ties', () => {
  const ep = { ...rows[0], duration: 350, rating_key: 11, parent_rating_key: 12, thumb: '/library/metadata/12/thumb' };
  const movie = { ...rows[2], started: ep.started, play_duration: 500 };
  const history = [
    ep, movie, { ...ep, rating_key: 13 },
    { ...movie, title: 'Movie C', rating_key: 30, play_duration: 300 },
    { ...movie, title: 'Movie D', rating_key: 40, play_duration: 300 },
    { ...movie, started: rows[1].started, play_duration: 1600 },
    { ...movie, user_id: 2, play_duration: 5000 },
  ];
  const registered = [];
  const w = buildWrapped(history, 1, 2025, [], item => {
    registered.push(item.title);
    return 'art-' + item.title;
  });
  assert.equal(w.binge.day, '2025-03-01');
  assert.equal(w.binge.seconds, 1800);
  assert.equal(w.binge.top.plays, 2);
  assert.equal(w.binge.top.artRef, w.shows.top[0].artRef);
  assert.deepEqual(w.binge.titles, [
    { title: 'Show A', seconds: 700, thumb: '/library/metadata/10/thumb', artRef: 'art-Show A' },
    { title: 'Movie B', seconds: 500, thumb: '/library/metadata/20/thumb', artRef: 'art-Movie B' },
    { title: 'Movie C', seconds: 300, thumb: '/library/metadata/30/thumb', artRef: 'art-Movie C' },
  ]);
  assert.equal(new Set(registered).size, registered.length);
});

test('binge posters skip music, untitled media, and plays with no watch time', () => {
  const rowsWithoutTitles = [
    { ...rows[4], user_id: 1, started: rows[0].started },
    { ...rows[0], grandparent_title: null, title: 'Episode only', rating_key: 13 },
    { ...rows[0], grandparent_title: ' ', grandparent_rating_key: 14 },
    { ...rows[0], grandparent_rating_key: 15, duration: 0 },
  ];
  const binge = buildWrapped(rowsWithoutTitles, 1, 2025).binge;
  assert.deepEqual(binge.titles, []);
  assert.equal(binge.top, undefined);
});

test('backdrop compares a viewer’s yearly totals per title, with movies winning ties', () => {
  const history = [
    ...rows,
    { ...rows[2], user_id: 2, rating_key: 30, title: 'Other viewer', play_duration: 50000 },
    { ...rows[2], rating_key: 40, title: 'Another film', play_duration: 5000 },
  ];
  assert.deepEqual(buildWrapped(history, 1, 2025).backdrop,
    { title: 'Movie B', seconds: 7200, art: '/library/metadata/20/art' });
  assert.deepEqual(buildWrapped(history, 1, 2025).backdrops, [
    { kind: 'movies', title: 'Movie B', seconds: 7200, art: '/library/metadata/20/art', thumb: '/library/metadata/20/thumb' },
    { kind: 'shows', title: 'Show A', seconds: 7200, art: '/library/metadata/10/art', thumb: '/library/metadata/10/thumb' },
  ]);
  assert.deepEqual(buildWrapped(history, 2, 2025).backdrops.map(b => b.kind), ['movies']);
  assert.equal(buildWrapped(history, 2, 2025).backdrop.title, 'Other viewer');
  assert.equal(buildWrapped(history, 1, 2024).backdrop.title, 'Last year');

  history.push({ ...rows[0], duration: 1, rating_key: 44, art: '/library/metadata/44/art' });
  assert.deepEqual(buildWrapped(history, 1, 2025).backdrop,
    { title: 'Show A', seconds: 7201, art: '/library/metadata/10/art' });
  assert.deepEqual(buildWrapped(history, 1, 2025).backdrops.map(b => b.kind), ['shows', 'movies']);
  assert.deepEqual(buildWrapped([rows[0], { ...rows[2], play_duration: 0 }], 1, 2025).backdrops.map(b => b.kind), ['shows']);
});

test('backdrop keeps matching Plex art versions and falls back to trusted item IDs', () => {
  const film = { ...rows[2], art: '/library/metadata/20/art/123' };
  const ep = { ...rows[0], grandparent_art: '/library/metadata/10/art/123' };
  const art = row => buildWrapped([row], 1, 2025).backdrop.art;
  assert.equal(art(film), film.art);
  assert.equal(art(ep), ep.grandparent_art);
  assert.equal(art({ ...film, art: '/library/metadata/30/art' }), '/library/metadata/20/art');
  assert.equal(art({ ...film, art: null, rating_key: film.title, thumb: '/library/metadata/20/thumb/9' }), '/library/metadata/20/art');
  assert.equal(art({ ...ep, grandparent_rating_key: 0, grandparent_art: null }), '/library/metadata/0/art');
  assert.equal(art({ ...ep, grandparent_rating_key: null, grandparent_art: null, grandparent_thumb: '/library/metadata/10/thumb' }), '/library/metadata/10/art');
});

test('backdrop never uses a numeric title, season, or episode as the library ID', () => {
  const film = { ...rows[2], title: '1917', rating_key: null, art: 'https://example.com/image' };
  const ep = { ...rows[0], grandparent_rating_key: null, rating_key: 11, thumb: '/library/metadata/12/thumb', art: '/library/metadata/11/art' };
  assert.deepEqual(buildWrapped([film, rows[0]], 1, 2025).backdrop, { title: '1917', seconds: 7200, art: null });
  assert.equal(buildWrapped([ep], 1, 2025).backdrop.art, null);
  const season = { ...ep, parent_rating_key: 12, grandparent_thumb: ep.thumb, grandparent_art: ep.art };
  assert.equal(buildWrapped([season], 1, 2025).backdrop.art, null);
  assert.equal(buildWrapped([{ ...film, play_duration: 0 }], 1, 2025).backdrop, null);
  assert.equal(buildWrapped(rows, 2, 2025).backdrop, null); // audio only
});

test('leaderboard', () => {
  const lb = buildLeaderboard(rows, 2025, [{ user_id: 1, friendly_name: 'Ann' }, { user_id: 2, username: 'bob' }]);
  assert.deepEqual(lb.viewers.map(v => [v.name, v.seconds, v.topShow]), [['Ann', 14400, 'Show A'], ['bob', 100, undefined]]);
  assert.equal(lb.shows[0].viewers, 1);
  assert.equal(lb.movies[0].title, 'Movie B');
  assert.equal(lb.plays, 4);
  assert.equal(lb.months[2], 14400);
});

test('bandwidth per year', () => {
  const b = bandwidthByYear([
    { at: t('2024-11-01T00:00'), bytes: 100, lan: true },
    { at: t('2025-01-01T00:00'), bytes: 300, lan: false },
    { at: t('2025-06-01T00:00'), bytes: 200, lan: true },
  ]);
  assert.deepEqual(b.years, [{ year: 2025, bytes: 300, months:[300,0,0,0,0,0,0,0,0,0,0,0] }]);
  assert.equal(b.bytes, 300);
  assert.equal(b.since, t('2025-01-01T00:00'));
  assert.deepEqual(bandwidthByYear([]), { years: [], bytes: 0, since: null });
});

test('remote bandwidth buckets stay in their calendar month and year', () => {
  const b = bandwidthByYear([
    { at:t('2024-12-31T23:59'), bytes:100, lan:false },
    { at:t('2025-01-01T00:00'), bytes:300, lan:false },
    { at:t('2024-12-12T12:00'), bytes:'150', lan:false },
    { at:t('2024-12-13T04:30'), bytes:1000, lan:true },
  ]);
  assert.equal(b.bytes,550);
  assert.equal(b.years[0].months[0],300);
  assert.equal(b.years[1].months[11],250);
  for(const {months,bytes} of b.years) assert.equal(months.reduce((sum,v)=>sum+v,0),bytes);
});

test('taste twin and transcodes', () => {
  const twinRows = [
    ...rows,
    { user_id: 2, started: t('2025-04-01T20:00'), duration: 1800, media_type: 'episode', grandparent_title: 'Show A', grandparent_rating_key: 10 },
    { user_id: 3, started: t('2025-04-01T20:00'), duration: 9000, media_type: 'episode', grandparent_title: 'Other', grandparent_rating_key: 99, friendly_name: 'Cy' },
  ];
  const w = buildWrapped(twinRows, '1', 2025, [{ user_id: 2, friendly_name: 'Bo' }]);
  assert.equal(w.transcodes, 1);
  assert.equal(w.twin.name, 'Bo');
  assert.deepEqual(w.twin.shared, ['Show A']);
  assert.deepEqual(w.twin.sharedThumbs, ['/library/metadata/10/thumb']);
  assert.equal(w.twin.match, 50); // Show A is half of user 1's time and all of user 2's (tracks don't count)
  assert.equal(buildWrapped(rows, '2', 2025).twin, null); // user 2 only played a track: nothing to compare
  assert.equal(buildLeaderboard(twinRows, 2025).viewers.find(v => v.id === '1').transcodes, 1);
});

test('show posters come from the show, not the season', () => {
  const ep = { user_id: 1, started: t('2025-02-01T20:00'), duration: 60, media_type: 'episode', grandparent_title: 'S', grandparent_rating_key: 4321, thumb: '/library/metadata/999/thumb/1' };
  assert.equal(buildWrapped([ep], '1', 2025).shows.top[0].thumb, '/library/metadata/4321/thumb'); // real Tautulli: no grandparent_thumb
  const grandparent_thumb = '/library/metadata/4321/thumb/2';
  assert.equal(buildWrapped([{ ...ep, grandparent_thumb }], '1', 2025).shows.top[0].thumb, grandparent_thumb);
  for (const badPath of ['/x/thumb', '/library/metadata/999/thumb', '/library/metadata/4321/thumb/../art', 'https://example.com/image']) {
    assert.equal(buildWrapped([{ ...ep, grandparent_thumb: badPath }], '1', 2025).shows.top[0].thumb, '/library/metadata/4321/thumb');
  }
  assert.equal(buildWrapped([{ ...ep, grandparent_rating_key: undefined }], '1', 2025).shows.top[0].thumb, '/library/metadata/999/thumb/1');
});

test('bookends keep the play label and resolve artwork from that exact play', () => {
  const first = { ...rows[0], thumb: '/library/metadata/999/thumb/1' };
  const last = { ...rows[2], thumb: '/library/metadata/20/thumb/222' };
  const w = buildWrapped([last, first], '1', 2025);
  assert.deepEqual(w.first, { title: first.full_title, at: first.started, thumb: '/library/metadata/10/thumb' });
  assert.deepEqual(w.last, { title: last.title, at: last.started, thumb: last.thumb });
  assert.equal(buildWrapped(rows, '1', 2025).last.thumb, '/library/metadata/20/thumb');
  assert.equal(buildWrapped([{ ...last, thumb: '', rating_key: undefined }], '1', 2025).first.thumb, null);
});

test('taste twin posters stay aligned after ranking shared titles, including remakes and missing art', () => {
  const base = { user_id: 1, started: t('2025-03-01T22:00'), media_type: 'movie' };
  const shared = [
    { ...base, title: 'Remake', rating_key: 101, duration: 100 },
    { ...base, title: 'Unranked', rating_key: 102, duration: 10 },
    { ...base, title: 'No artwork', duration: 200 },
    { ...base, title: 'Remake', rating_key: 103, duration: 300 },
  ];
  const both = [...shared, ...shared.map(r => ({ ...r, user_id: 2 }))];
  const twin = buildWrapped(both, 1, 2025).twin;
  assert.equal(twin.match, 100);
  assert.deepEqual(twin.shared, ['Remake', 'No artwork', 'Remake']);
  assert.deepEqual(twin.sharedThumbs, ['/library/metadata/103/thumb', null, '/library/metadata/101/thumb']);
});

test('all displayed occurrences use the newest matching Plex paths and the same title reference', () => {
  const ep = { ...rows[0], year: 2025, guid: 'episode', thumb: '/library/metadata/11/thumb', art: '/library/metadata/12/art' };
  const newer = { ...rows[1], grandparent_year: 2008, grandparent_guid: 'tmdb://123',
    grandparent_thumb: '/library/metadata/10/thumb/99', grandparent_art: '/library/metadata/10/art/42' };
  const older = { ...newer, grandparent_thumb: '/library/metadata/10/thumb/9', grandparent_art: '/library/metadata/10/art/2' };
  const film = { ...rows[2], year: 1999, guid: 'imdb://tt0123456', thumb: '/library/metadata/99/thumb', art: '/library/metadata/99/art' };
  const mine = [ep, newer, older, film];
  const both = [...mine, ...mine.map(r => ({ ...r, user_id: 2 }))];
  const seen = [];
  const register = entry => { seen.push(entry); return 'ref-' + entry.type; };
  const w = buildWrapped(both, 1, 2025, [], register);
  const expected = [
    { type: 'tv', title: 'Show A', year: 2008, guid: 'tmdb://123', thumb: newer.grandparent_thumb, art: newer.grandparent_art },
    { type: 'movie', title: 'Movie B', year: 1999, guid: film.guid, thumb: '/library/metadata/20/thumb', art: '/library/metadata/20/art' },
  ];
  assert.deepEqual(new Set(seen), new Set(expected));
  assert.deepEqual(w.first, { title: ep.full_title, at: ep.started, thumb: newer.grandparent_thumb, artRef: 'ref-tv' });
  assert.equal(w.last.artRef, 'ref-movie');
  assert.equal(w.shows.top[0].artRef, 'ref-tv');
  assert.equal(w.movies.top[0].artRef, 'ref-movie');
  assert.equal(w.binge.top.artRef, 'ref-tv');
  assert.equal(w.backdrop.art, newer.grandparent_art);
  assert.deepEqual(w.backdrops.map(b => b.artRef), ['ref-tv', 'ref-movie']);
  assert.deepEqual(w.twin.sharedRefs, ['ref-tv', 'ref-movie']);
  assert.deepEqual(w.twin.sharedThumbs, [newer.grandparent_thumb, '/library/metadata/20/thumb']);
  assert.ok(!JSON.stringify(w).includes('tmdb://'));

  seen.length = 0;
  const board = buildLeaderboard(both, 2025, [], register);
  assert.deepEqual(new Set(seen), new Set(expected));
  assert.equal(board.shows[0].artRef, 'ref-tv');
  assert.equal(board.movies[0].artRef, 'ref-movie');
});

test('artwork keeps external IDs across plays even if Plex-only IDs appear first', () => {
  const history = [
    { ...rows[0], grandparent_guid: 'plex://show/abc', guid: 'tmdb://111' },
    { ...rows[1], grandparent_guids: [{ id: 'tvdb://123' }, 'plex://show/abc'], grandparent_guid: 'tmdb://456' },
    { ...rows[1], grandparent_guids: ['tmdb://456'] },
    { ...rows[2], guid: 'plex://movie/xyz' },
    { ...rows[2], guids: [{ id: 'tmdb://789' }], guid: 'tmdb://789' },
  ];
  const seen = new Map();
  const register = ({ type, guid }) => { seen.set(type, guid); return 'ref-' + type; };
  const recap = buildWrapped(history, 1, 2025, [], register);
  assert.deepEqual(seen.get('tv'), ['tvdb://123', 'tmdb://456']);
  assert.equal(seen.get('movie'), 'tmdb://789');
  assert.doesNotMatch(JSON.stringify(recap), /tmdb:\/\/|tvdb:\/\//);
  seen.clear();
  buildLeaderboard(history, 2025, [], register);
  assert.deepEqual(seen.get('tv'), ['tvdb://123', 'tmdb://456']);
  assert.equal(seen.get('movie'), 'tmdb://789');
});

test('legacy episode paths supply a series ID without including episode or season IDs', () => {
  const ep = { ...rows[0], grandparent_guid: 'plex://show/abc', parent_guid: 'tmdb://100',
    parent_guids: ['tvdb://200'], guids: ['tmdb://300', { id: 'imdb://tt400' }] };
  const history = [
    { ...ep, guid: 'com.plexapp.agents.thetvdb://123/1/1?lang=en' },
    { ...ep, guid: { id: 'com.plexapp.agents.thetvdb://123/2/5' } },
    { ...ep, guid: 'com.plexapp.agents.themoviedb://456' },
  ];
  const seen = [];
  buildWrapped(history, 1, 2025, [], ({ guid }) => { seen.push(guid); return 'ref'; });
  assert.deepEqual(seen, ['com.plexapp.agents.thetvdb://123']);
});

test('artwork can be registered without a Plex ID and ignores episode years and GUIDs', () => {
  const episode = { ...rows[0], grandparent_rating_key: null, year: 2025, guid: 'tmdb://111', art: '/library/metadata/77/art' };
  const film = { ...rows[2], rating_key: null, title: '1917', thumb: 'https://example.com/image' };
  const seen = [];
  const w = buildWrapped([episode, film], 1, 2025, [], entry => { seen.push(entry); return entry.type; });
  assert.deepEqual(seen, [
    { type: 'movie', title: '1917', year: null, guid: null, thumb: null, art: null },
    { type: 'tv', title: 'Show A', year: null, guid: null, thumb: null, art: null },
  ]);
  assert.deepEqual(w.backdrops.map(b => b.artRef), ['movie', 'tv']);
  assert.equal(w.first.artRef, 'tv');
  assert.equal(w.last.artRef, 'movie');
});

test('missing keys keep references distinct for remakes, TV adaptations and numeric titles', () => {
  const mine = [
    { ...rows[2], rating_key: null, title: '1917', year: 2019, play_duration: 400 },
    { ...rows[2], rating_key: null, title: '1917', year: 2020, play_duration: 300 },
    { ...rows[0], grandparent_rating_key: null, grandparent_title: '1917', grandparent_year: 2020, duration: 200 },
    { ...rows[2], rating_key: '1917', title: 'Another film', year: 1999, play_duration: 100 },
  ];
  const both = [...mine, ...mine.map(r => ({ ...r, user_id: 2 }))];
  const w = buildWrapped(both, 1, 2025, [], ({ type, year }) => type + year);
  assert.deepEqual(w.movies.top.map(m => m.artRef), ['movie2019', 'movie2020', 'movie1999']);
  assert.deepEqual(w.movies.top.map(m => m.thumb), [null, null, '/library/metadata/1917/thumb']);
  assert.deepEqual(w.twin.sharedRefs, ['movie2019', 'movie2020', 'tv2020']);
  assert.equal(w.backdrops[0].art, null);
});

test('only visible titles are registered, including bookends and shared titles outside the top five', () => {
  const mine = Array.from({ length: 30 }, (_, i) => ({
    ...rows[2], started: rows[2].started + i, title: 'Movie ' + i,
    rating_key: i + 1, play_duration: i === 0 ? 1 : 100 - i,
  }));
  const both = [...mine, { ...mine[22], user_id: 2 }];
  const seen = [];
  const register = ({ title }) => { seen.push(title); return title; };
  const w = buildWrapped(both, 1, 2025, [], register);
  assert.equal(seen.length, 23); // Top 20 for the map and credits, both bookends and the shared movie.
  assert.equal(w.first.artRef, 'Movie 0');
  assert.equal(w.last.artRef, 'Movie 29');
  assert.deepEqual(w.twin.sharedRefs, ['Movie 22']);
  seen.length = 0;
  const board = buildLeaderboard(both, 2025, [], register);
  assert.equal(seen.length, 25);
  assert.deepEqual(board.movies.map(m => m.artRef), seen);
});
