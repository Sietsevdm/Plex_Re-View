import assert from 'node:assert/strict';
import test from 'node:test';
import { createArtwork } from './artwork.js';
import { createTmdb } from './tmdb.js';
import { buildRetrospective } from './retrospective.js';

const at = (month, day, hour = 18, year = 2025) => new Date(year, month-1, day, hour).getTime()/1000;
const film = (title, percent_complete, extra = {}) => ({user_id:1, media_type:'movie', title,
  started:at(1,1), duration:3600, percent_complete, ...extra});
const episode = (grandparent_title, season, n, started, extra = {}) => ({user_id:'1', media_type:'episode',
  grandparent_title, parent_media_index:season, media_index:n, duration:1800, percent_complete:100, started, ...extra});
const recap = (rows, extra = {}) => buildRetrospective({rows, year:2025, userId:'1', ...extra});
const ended = (...counts) => ({status:'Ended', number_of_seasons:counts.length,
  number_of_episodes:counts.reduce((sum,n) => sum+n, 0), seasons:[
    {season_number:0, episode_count:12}, ...counts.map((episode_count,i) => ({season_number:i+1, episode_count}))]});

test('release years and monthly favourite titles and genres are owner-only and weighted by watched seconds', async () => {
  const registered = [], requested = [];
  const data = await recap([
    film('Long', 95, {year:'1999', genres:['Drama','drama','Action'], rating_key:31}),
    film('Long', 98, {year:1999, rating_key:31, duration:1000, started:at(2,1)}),
    film('Short', 98, {year:1961, genres:['Classic'], duration:180}),
    film('Short', 97, {year:1961, genres:['Classic'], duration:180}),
    film('Foreign', 100, {user_id:2, year:1950, duration:36000}),
    film('Outside', 95, {started:at(1,1,1,2024)}),
    episode('Classic series', 2, 1, at(1,5), {year:2025, grandparent_year:1992, grandparent_genres:[{tag:'Drama'}]}),
    episode('Current', 1, 1, at(2,10), {year:2025, grandparent_rating_key:41, grandparent_guid:'tmdb://9'}),
  ], {
    metadata:async item => { requested.push(item); return {year:2021, genres:[{name:'Comedy'}]}; },
    register:item => { registered.push(item.title); return 'image-' + item.title; },
  });
  assert.deepEqual(requested, [{type:'tv', title:'Current', year:null, thumb:'/library/metadata/41/thumb',
    art:'/library/metadata/41/art', guid:'tmdb://9'}]);
  const {timeMachine:t, evolution:months} = data;
  assert.deepEqual([t.oldest.title,t.newest.title,t.newest.year,t.decade,t.seconds,t.known,t.total],
    ['Short','Current',2021,1990,6400,4,4]);
  assert.equal(months.length,12);
  assert.deepEqual(months[0].genre, {name:'Drama',seconds:5400});
  assert.equal(months[0].movie.title,'Long');
  assert.equal(months[0].show.year,1992);
  assert.equal(months[0].seconds,5760);
  assert.equal(months[1].movie.seconds,1000);
  assert.equal(months[1].show.artRef,'image-Current');
  assert.deepEqual(months[1].genre,{name:'Comedy',seconds:1800});
  assert.deepEqual(months[11],{month:12,seconds:0,genre:null,movie:null,show:null});
  assert.equal(data.partial,false);
  assert.equal(new Set(registered).size,4);
  assert.equal(registered.length,4);
  assert.doesNotMatch(JSON.stringify(data),/Foreign|Outside|tmdb:|user_id|guid/);
});

test('almost finished means 70 to under 90 percent and no completed viewing anywhere in this history', async () => {
  const rows = [
    film('Close', 80), film('Close', 87.6, {started:at(4,8)}),
    film('Close', 100, {user_id:2}), film('Low', 69.9), film('Completed', 90),
    film('Previously finished', 89), film('Previously finished', 90, {started:at(1,1,0,2023)}),
    film('Returned later', 89.2, {rating_key:1}),
    film('Returned later', 100, {started:at(1,1,0,2026), rating_key:2}),
    film('Renamed', 89.3, {guid:'tmdb://51'}),
    film('Different language', 92, {guid:'com.plexapp.agents.themoviedb://51?lang=fr'}),
    episode('Ignored', 1, 1, at(6,1), {percent_complete:89.8}),
  ];
  const {gotAway:g} = await recap(rows);
  assert.deepEqual([g.title,g.percent,g.day],['Close',87.6,'2025-04-08']);
  assert.equal((await recap(rows,{partial:true})).gotAway,null);
  assert.equal((await recap([film('Lower',70)])).gotAway.percent,70);
  assert.equal((await recap([film('Round',89.999)])).gotAway.percent,89.9);
  assert.equal((await recap([film('Bad',null),film('Bad',-2),film('Low',69.999)])).gotAway,null);
  const remakes = [film('Remake',100,{year:1964}),film('Remake',81,{year:2007})];
  assert.equal((await recap(remakes)).gotAway.year,2007);
});

test('discovery uses first start to first complete run of every regular episode, including resumed episodes', async () => {
  const rows = [
    episode('Slow',1,1,at(2,1)), episode('Slow',1,2,at(3,1)),
    episode('Fast',0,1,at(1,1,1,2024)),
    episode('Fast',1,1,at(3,7,23),{percent_complete:50}),
    episode('Fast',1,1,at(3,7,23)+1900,{percent_complete:90}),
    episode('Fast',1,2,at(3,8,2)), episode('Fast',2,1,at(3,8,4)),
    episode('Fast',2,1,at(4,30)), episode('Fast',1,2,at(1,1,0,2026)),
    episode('Fast',1,1,at(1,1,0,2024),{user_id:4}),
  ];
  const metadata = async item => item.title === 'Fast' ? ended(2,1) : ended(2);
  const {discovery:d} = await recap(rows.reverse(),{metadata});
  assert.deepEqual([d.title,d.start,d.end,d.days,d.episodes,d.seasons,d.elapsedSeconds],
    ['Fast','2025-03-07','2025-03-08',2,3,2,19800]);
  assert.equal((await recap(rows,{metadata,partial:true})).discovery,null);
});

test('discovery rejects rewatches, missing episodes, ongoing shows, inconsistent counts and year-boundary completions', async () => {
  const first = episode('A',1,1,at(1,1)), last = episode('A',1,2,at(1,2));
  const cases = [
    [[first],ended(1)], [[first,last],ended(2,1)], [[first,last],{...ended(2),status:'Returning Series'}],
    [[first,last],{...ended(2),number_of_seasons:2}], [[first,last],{...ended(2),number_of_episodes:4}],
    [[first,last],null], [[first,last],ended(1,1)],
    [[first,last,episode('A',1,1,at(2,3,0,2024),{percent_complete:1})],ended(2)],
    [[first,{...last,started:at(12,31,23)+3500}],ended(2)],
    [[first,{...last,percent_complete:89}],ended(2)],
    [[first,episode('A',1,3,at(1,2))],ended(2)],
    [[first,first,last],ended(3)],
  ];
  for (const [rows,info] of cases)
    assert.equal((await recap(rows,{metadata:async()=>info})).discovery,null);
});

test('missing metadata is explicit, bounded and never treated as a series release year', async () => {
  let running = 0, peak = 0, calls = 0;
  const rows = Array.from({length:75}, (_, i) => episode('Example '+i,1,1,at(4,3),{year:2024}));
  const result = await recap(rows,{metadata:async () => {
    peak = Math.max(peak,++running);
    calls++;
    await Promise.resolve();
    running--;
    throw new Error('unavailable');
  }});
  assert.equal(peak,4);
  assert.equal(calls,60);
  assert.equal(result.timeMachine,null);
  assert.equal(result.partial,true);
  assert.equal(result.evolution[3].show.year,null);
  assert.equal(result.evolution[3].genre,null);
  const fast = await recap(rows,{deadline:Date.now()+25, metadata:() => new Promise(()=>{})});
  assert.equal(fast.partial,true);
  const empty = await recap([film('Not mine',80,{user_id:'someone else'})]);
  assert.equal(empty.timeMachine,null);
  assert.equal(empty.gotAway,null);
  assert.equal(empty.partial,false);
});

test('Tautulli provides series-level names and years, then TMDB supplies complete season counts via the verified GUID', async t => {
  const calls = [];
  t.mock.method(globalThis,'fetch',async input => {
    const url = new URL(input);
    calls.push(url.pathname);
    if (url.hostname === 'local.test')
      return Response.json({response:{data:{title:'Sample',rating_key:'72',year:'2004',media_type:'show',
        guids:['tmdb://19'],genres:['Adventure']}}});
    return Response.json({id:19,first_air_date:'2004-01-03',genres:[{name:'Adventure'}],...ended(2)});
  });
  const options = {tautulliUrl:(cmd,q)=>'https://local.test/'+cmd+'/'+q.rating_key};
  const rows = [1,2].map(n=>episode('Sample',1,n,at(1,n),{grandparent_rating_key:72,year:2013}));
  const local = createArtwork(options);
  const result = await recap(rows,{metadata:local.metadata});
  assert.equal(result.timeMachine.oldest.year,2004);
  assert.equal(result.evolution[0].genre.name,'Adventure');
  assert.equal(result.discovery,null);
  assert.deepEqual(calls,['/get_metadata/72']);
  const remote = createArtwork({...options,token:'test-token'});
  const verified = await recap(rows,{metadata:remote.metadata});
  assert.equal(verified.discovery.episodes,2);
  assert.equal(verified.discovery.year,2004);
  assert.deepEqual(calls,['/get_metadata/72','/get_metadata/72','/3/tv/19']);
});

test('an unlinked Silo retrospective never searches Plex, with or without TMDB', async t => {
  const calls = [];
  t.mock.method(globalThis,'fetch',async input => {
    const url = new URL(input);
    calls.push(url.hostname + url.pathname);
    if (url.pathname === '/3/search/movie') return Response.json({results:[
      {id:19,title:'Sample',release_date:'1997-08-03'}]});
    return Response.json({id:19,genres:[{name:'Adventure'}]});
  });
  const userId = 'silo:37:default', rows = [film('Sample',100,{source:'silo',user_id:userId})];
  const local = {tautulliUrl:cmd=>'https://local.test/'+cmd};
  const without = await recap(rows,{userId,metadata:createArtwork(local).metadata});
  assert.equal(without.partial,true);
  assert.deepEqual(calls,[]);
  const withTMDB = await recap(rows,{userId,metadata:createArtwork({...local,token:'test'}).metadata});
  assert.equal(withTMDB.timeMachine.oldest.year,1997);
  assert.deepEqual(calls,['api.themoviedb.org/3/search/movie','api.themoviedb.org/3/movie/19']);
});

test('Tautulli catalog searches reuse in-flight hits and misses per title, type and year, and clear on refresh', async t => {
  let now = Date.now(), searches = 0, lookups = 0;
  t.mock.method(Date,'now',()=>now);
  t.mock.method(globalThis,'fetch',async input => {
    const url = new URL(input);
    if (url.pathname === '/search') {
      searches++;
      return Response.json({response:{data:{results_list:{movie:[{title:'Same',year:1998,rating_key:19}]}}}});
    }
    lookups++;
    return Response.json({response:{data:{title:'Same',year:1998,rating_key:19,media_type:'movie',genres:['Drama']}}});
  });
  const art = createArtwork({tautulliUrl:cmd=>'https://local.test/'+cmd});
  const movie = {type:'movie',title:'Same',year:1998}, miss = {...movie,year:2022};
  async function check() {
    const values = await Promise.all([movie,{...movie,title:' same ',year:'1998'},miss,miss,
      {...movie,type:'tv'}].map(item=>art.metadata(item)));
    assert.deepEqual(values.map(v=>v.genres),[['Drama'],['Drama'],undefined,undefined,undefined]);
  }
  await check();
  await check();
  assert.deepEqual([searches,lookups],[3,1]);
  now += 61000;
  await check();
  assert.deepEqual([searches,lookups],[5,1]);
  art.clear();
  await check();
  assert.deepEqual([searches,lookups],[8,2]);
  now += 601000;
  await check();
  assert.deepEqual([searches,lookups],[11,3]);
});

test('a large run of Tautulli misses cannot grow the search cache unbounded', async t => {
  let searches = 0;
  t.mock.method(globalThis,'fetch',async () => { searches++; return {ok:false}; });
  const art = createArtwork({tautulliUrl:()=> 'https://local.test/search'});
  const check = i => art.metadata({type:'movie',title:'Missing '+i});
  for (let i=0;i<513;i++) await check(i);
  await check(512);
  assert.equal(searches,513);
  await check(0);
  assert.equal(searches,514);
});

test('matched TMDB title details are shared with genre credits, and verified picks are cached and sanitized', async t => {
  const calls = [];
  const item = {type:'tv', title:'Original'};
  const pick = {id:24, name:' Another series ', original_name:' Autre série ', first_air_date:'2022-10-25', media_type:'tv', adult:false, unused:'private'};
  t.mock.method(globalThis,'fetch',async input => {
    const url = new URL(input);
    calls.push(url.pathname);
    if (url.pathname === '/3/search/tv') return Response.json({results:[{id:42,name:'Original'}]});
    if (url.pathname === '/3/tv/42') return Response.json({id:42,first_air_date:'1985-04-01',genres:[{name:'Music'}],...ended(2)});
    return Response.json({results:[pick,pick,{...pick,id:42},{...pick,id:20,adult:true},{...pick,id:3,name:''},
      {...pick,id:5,media_type:'movie'},{...pick,id:6,first_air_date:null},null]});
  });
  const tmdb = createTmdb({token:'test-token'});
  assert.deepEqual(await tmdb.genres(item),[{name:'Music'}]);
  assert.equal((await tmdb.metadata(item,{series:true})).year,1985);
  const expected = [{title:'Another series',originalTitle:'Autre série',type:'tv',year:2022,guid:'tmdb://24'}];
  assert.deepEqual(await tmdb.recommendations(item),expected);
  assert.deepEqual(await tmdb.recommendations(item),expected);
  assert.deepEqual(await tmdb.recommendations(item,Date.now()-1),[]);
  assert.deepEqual(await createArtwork({}).recommendations(item),[]);
  assert.deepEqual(calls,['/3/search/tv','/3/tv/42','/3/tv/42/recommendations']);
});

test('movie recommendations honor direct IDs and degrade gracefully during a provider outage', async t => {
  const calls = [];
  t.mock.method(globalThis,'fetch',async input => {
    const url = new URL(input);
    calls.push(url.pathname);
    if (url.pathname.endsWith('/31')) return Response.json({id:31});
    if (url.pathname.endsWith('/31/recommendations')) return Response.json({results:[
      {title:'Movie',id:33,release_date:'1997-08-03',adult:false}]});
    throw new Error('network');
  });
  const art = createArtwork({apiKey:'testing'});
  const item = {type:'movie', title:'Film', guid:'tmdb://31'};
  assert.deepEqual(await art.recommendations(item),[{title:'Movie',year:1997,type:'movie',guid:'tmdb://33'}]);
  assert.deepEqual(await art.recommendations({...item,guid:'tmdb://99'}),[]);
  assert.deepEqual(calls,['/3/movie/31','/3/movie/31/recommendations','/3/movie/99']);
});
