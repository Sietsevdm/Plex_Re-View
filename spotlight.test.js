import test from 'node:test';
import assert from 'node:assert/strict';
import {buildOtherSide,buildSpotlight} from './spotlight.js';
import {combine} from './sources.js';
import {buildWrapped} from './stats.js';
import {buildRetrospective} from './retrospective.js';
import {createArtwork} from './artwork.js';

const when=(day,year=2025,month=1)=>new Date(year,month-1,day,19).getTime()/1000;
const film=(title,day,extra={})=>({user_id:1,media_type:'movie',title,started:when(day),
  play_duration:3600,percent_complete:100,...extra});
const episode=(grandparent_title,day,n=1,extra={})=>({user_id:'1',media_type:'episode',grandparent_title,
  title:'An episode',parent_media_index:1,media_index:n,started:when(day),play_duration:1800,percent_complete:100,...extra});
const recap=(rows,options={})=>buildSpotlight({rows,userId:'1',year:2025,...options});

test('pilot graveyard excludes any other positive series play across years, even after a key or language change',()=>{
  const rows=[
    episode('Only pilot',1,1,{grandparent_rating_key:88,grandparent_year:2009,percent_complete:90}),
    episode('Only pilot',2,2,{user_id:2}),
    episode('Only pilot',3,2,{play_duration:0}),
    episode('Returned',1,1,{grandparent_rating_key:11,grandparent_guid:'tmdb://tv/711'}),
    episode('Renamed',1,2,{started:when(1,2026),grandparent_rating_key:512,percent_complete:1,
      grandparent_guid:'com.plexapp.agents.themoviedb://711?lang=en'}),
    episode('Earlier',1),episode('Earlier',1,2,{started:when(1,2024)}),
    episode('Rewatch',1),episode('Rewatch',2),
    episode('Incomplete',1,1,{percent_complete:89}),episode('No progress',2,1,{percent_complete:null}),
    episode('Unknown episode',2,1,{parent_media_index:null}),episode('Special',1,1,{parent_media_index:0}),
    episode('Undated',2),episode('Undated',1,2,{started:null}),
    episode('Unnamed return',1,1,{grandparent_rating_key:500}),episode('',2,2,{grandparent_rating_key:500}),
    episode('Known ID',1,1,{grandparent_guid:'tmdb://777'}),episode(null,2,2,{grandparent_guids:['tmdb://tv/777']}),
    episode('Unclear match',1,1,{grandparent_guids:['tmdb://1','tmdb://2']}),
    episode('Changed',3,1,{grandparent_rating_key:13}),episode('Changed',5,2,{grandparent_rating_key:34}),
  ];
  const {pilotGraveyard:titles}=recap(rows.reverse(),{register:item=>'img-'+item.title});
  assert.deepEqual(titles,[{title:'Only pilot',day:'2025-01-01',type:'tv',year:2009,plays:1,seconds:1800,
    artRef:'img-Only pilot',thumb:'/library/metadata/88/thumb'}]);
});

test('zero provider IDs never merge unrelated pilots or their posters',()=>{
  const grandparent_guids=['tvdb://0','com.plexapp.agents.themoviedb://000','imdb://tt0000000'];
  const rows=['North','South'].map((name,i)=>episode(name,i+1,1,{grandparent_rating_key:80+i,grandparent_guids}));
  const result=recap(rows);
  assert.deepEqual(result.pilotGraveyard.map(t=>t.title),['North','South']);
  assert.equal(result.yearInPosters.length,2);
  // Leading zeros remain meaningful on valid IMDb IDs.
  rows.push(episode('West',3,2,{grandparent_guid:'imdb://tt0001234'}));
  rows[0].grandparent_guids=[...grandparent_guids,'imdb://tt0001234'];
  assert.deepEqual(recap(rows).pilotGraveyard.map(t=>t.title),['South']);
});

test('obsession weights a sustained run by actual watch time and counts competing video, including unidentified films',()=>{
  const rows=[
    episode('North',20,3,{play_duration:5*3600}),
    episode('North',3,1,{play_duration:5*3600}),
    episode('North',10,2,{play_duration:5*3600}),
    film('Another',11,{play_duration:2*3600}),
    film('',11),film('Excluded',11,{user_id:2,play_duration:10*3600}),
    film('Song',15,{media_type:'track',play_duration:8*3600}),
    episode('North',28,4,{started:when(28,2024),play_duration:10*3600}),
    episode('North',29,5,{started:when(29,2025,9),play_duration:60}),
  ];
  const {obsession,yearInPosters}=recap(rows,{register:item=>'ref-'+item.title});
  assert.deepEqual(obsession,{title:'North',year:null,type:'tv',seconds:54000,plays:3,
    start:'2025-01-03',end:'2025-01-20',days:18,totalSeconds:64800,percent:83,thumb:null,artRef:'ref-North'});
  assert.equal(yearInPosters[0].seconds,54060);
  assert.doesNotMatch(JSON.stringify(yearInPosters),/Excluded|Song|user_id/);
});

test('obsession skips sparse, spread-out and low-share runs, with calendar arithmetic across summer time',()=>{
  const run=[film('A',1),film('A',4),film('A',7)];
  assert.equal(recap(run).obsession.days,7);
  assert.equal(recap(run.slice(1)).obsession,null);
  assert.equal(recap([...run,film('Another',5,{play_duration:10801})]).obsession,null);
  assert.equal(recap([run[0],run[1],film('A',32)]).obsession,null);
  const dst=[25,29,31].map(day=>film('A',day,{started:when(day,2025,3)}));
  assert.equal(recap(dst).obsession.days,7);
});

test('plot twist uses earlier distinct titles, watch time, and known genres, counting shows only once',()=>{
  const rows=[
    episode('First',1,1,{grandparent_genres:['Crime']}),
    episode('First',2,2,{grandparent_genres:['Crime']}),
    film('Second',3,{genres:['crime']}),film('Third',4,{genres:[{name:'Crime'}]}),
    film('Another',5,{genres:['Drama','Crime']}),
    film('Brief',6,{play_duration:90,percent_complete:2,genres:['Comedy']}),
    film('Unexpected',7,{year:2018}),film('No genres',8),
    film('Later',9,{genres:['Crime'],play_duration:12*3600}),
  ];
  const titleGenres=[{title:'Unexpected',type:'movie',year:2018,genres:['Family','Animation']}];
  const {plotTwist}=recap(rows.slice().reverse(),{titleGenres,register:t=>'art-'+t.title});
  assert.deepEqual(plotTwist,{title:'Unexpected',year:2018,type:'movie',thumb:null,artRef:'art-Unexpected',seconds:3600,
    plays:1,genre:'Family',usualGenre:'Crime',count:4,day:'2025-01-07'});
  assert.equal(recap(rows).plotTwist,null);
  assert.equal(recap([rows[0],rows[1],rows[2],rows[6]],{titleGenres}).plotTwist,null);
  assert.equal(recap(rows,{titleGenres:[{...titleGenres[0],year:1990}]}).plotTwist,null);
});

test('plot twist uses low-ranked Silo genre matches without publishing the private index or making extra requests',async()=>{
  const userId='silo:37:home';
  const rows=Array.from({length:21},(_,i)=>film(i===20?'Surprise':'Mystery '+i,i+1,{
    user_id:userId,rating_key:'silo:movie-tmdb-'+(i+1),guid:'tmdb://'+(i+1),play_duration:3600-i,
  }));
  const args={rows,userId,year:2025};
  let titleGenres, calls=0;
  const result=await buildRetrospective({...args,onGenres:hints=>{titleGenres=hints;},metadata:async item=>{
    calls++;
    return {year:2020,genres:[item.title==='Surprise'?'Family':'Crime']};
  }});
  assert.equal(result.titleGenres.length,20);
  assert.ok(!result.titleGenres.some(c=>c.title==='Surprise'));
  const spotlight=buildSpotlight({...args,titleGenres});
  assert.equal(spotlight.plotTwist.title,'Surprise');
  assert.equal(spotlight.plotTwist.count,20);
  assert.equal(calls,21);
  assert.doesNotMatch(JSON.stringify({result,spotlight}),/silo:|movies:id:|tmdb:|rating_key/);
});

test('year in posters includes the entire named catalogue, unites aliases, separates remakes and shares private references',()=>{
  const registered=[];
  const rows=Array.from({length:75},(_,n)=>film('Movie '+n,1,{play_duration:100+n}));
  rows.push(film('Old',2,{year:1958,guid:'tmdb://32',rating_key:432}),
    film('Translated',3,{guid:'tmdb://movie/32',rating_key:12}),
    film('Old',4,{year:2015}),episode('Old',5,1,{grandparent_year:1958,year:2024}),
    film('Outside',3,{started:when(1,2024)}),film('Private',3,{user_id:2}),film('Invalid',3,{play_duration:-3}));
  const data=recap(rows,{register:item=>String(registered.push(item.title))});
  const items=data.yearInPosters;
  assert.equal(items.length,78);
  assert.equal(registered.length,78);
  assert.equal(data.pilotGraveyard[0].artRef,items[2].artRef);
  assert.deepEqual(items.slice(0,3).map(t=>[t.type,t.year,t.seconds,t.plays]),[
    ['movie',1958,7200,2],['movie',2015,3600,1],['tv',1958,1800,1]]);
  assert.equal(items.at(-1).title,'Movie 0');
  assert.doesNotMatch(JSON.stringify(data),/Private|Outside|Invalid|user_id|guid|rating_key|tmdb/);
});

test('partial playback only shows the posters actually on record',()=>{
  const rows=[episode('Show',1),...[1,3,7].map(day=>film('Film',day))];
  const result=recap(rows,{partial:true});
  assert.equal(result.yearInPosters.length,2);
  assert.deepEqual(result.pilotGraveyard,[]);
  assert.equal(result.obsession,null);
  assert.equal(result.plotTwist,null);
  assert.deepEqual(recap([]),{yearInPosters:[],pilotGraveyard:[],obsession:null,plotTwist:null});
});

test('the other side uses scoped, distinct audiences and only returns aggregates for popular unwatched titles',async()=>{
  const rows=[film('Solo',2),film('Also seen',2,{guid:'tmdb://6'}),film('Seen briefly',2,{play_duration:10})];
  for(let id=2;id<=6;id++){
    const user={user_id:id,friendly_name:'Secret '+id,ip_address:'Private IP'};
    rows.push(film('Popular',3,user),film('Shared',4,{...user,play_duration:300}),
      film('Seen briefly',4,user),film('Translation',5,{...user,guid:'tmdb://movie/6'}));
  }
  rows.push(film('Popular',5,{user_id:2}),film('Private pick',6,{user_id:2,play_duration:99999}),
    film('Other year',2,{user_id:8,started:when(1,2024)}));
  const result=await buildOtherSide(rows,1,2025,t=>'ref-'+t.title);
  assert.equal(result.audience,5);
  assert.deepEqual(result.personal.map(t=>[t.title,t.viewers]),[['Solo',0]]);
  assert.deepEqual(result.server.map(t=>[t.title,t.viewers,t.seconds,t.plays]),[['Popular',5,21600,6],['Shared',5,1500,5]]);
  assert.equal(result.server[0].artRef,'ref-Popular');
  assert.doesNotMatch(JSON.stringify(result),/Secret|Private|Other year|user_id|guid|tmdb/);
  assert.equal(await buildOtherSide(rows.filter(r=>r.user_id!==6),1,2025),null);
  assert.equal(await buildOtherSide(rows,99,2025),null);
});

test('the other side yields on large inputs and prevents small groups exposing anyone’s individual time or play count',async()=>{
  const invalid=[null,{},[],film('Secret',1,{user_id:[1]}),film('Bad',1,{started:'oops'}),
    film('Corrupt',1,{play_duration:Infinity}),film('Missing',1,{user_id:' '})];
  assert.equal(await buildOtherSide(invalid,1,2025),null);
  assert.equal(await buildOtherSide(null,1,2025),null);
  assert.equal(recap(invalid).yearInPosters.length,0);
  const rows=[film('Personal',1),...invalid,
    film('Personal',1,{user_id:2,play_duration:98007}),film('Two',1,{user_id:2}),film('Two',1,{user_id:3}),
    ...Array.from({length:4000},(_,n)=>film('Shared',1,{user_id:2+n%6}))];
  let yielded=false;
  setImmediate(()=>{yielded=true});
  const registered=[];
  const result=await buildOtherSide(rows,1,2025,t=>String(registered.push(t.title)));
  assert.equal(yielded,true);
  assert.deepEqual(registered,['Personal','Shared']);
  assert.equal(result.personal[0].seconds,3600);
  assert.equal(result.personal[0].plays,1);
  assert.equal(result.audience,6);
  assert.doesNotMatch(JSON.stringify(result),/Secret|Two|98007|started|user_id|guid/);
});

test('a linked mirror counts once and scoped Plex ignores a private Silo-only pilot return',()=>{
  const plex=[episode('Show',1),film('Film',1),film('Film',4)];
  const silo= [film('Film',4,{user_id:'silo:2:p'}),episode('Show',6,2,{user_id:'silo:2:p'})];
  const scoped=scope=>combine(plex,silo,[{user_id:'1'}],[{user_id:'silo:2:p'}],new Map([['1','silo:2:p']]),scope).rows;
  const mixed=recap(scoped('all'));
  assert.equal(mixed.yearInPosters[0].plays,2);
  assert.equal(mixed.pilotGraveyard.length,0);
  assert.equal(recap(scoped('plex')).pilotGraveyard.length,1);
});

test('wrapped and retrospective share annual timing, enriched genres and viewer-bound artwork with the new chapters',async()=>{
  const rows=[
    ...['One','Two','Three','Surprise'].map((title,i)=>film(title,i+1,{year:2013+i,rating_key:10+i})),
    episode('Pilot',5,1,{grandparent_year:2019,grandparent_rating_key:100}),
    episode('Older',5,1,{started:when(5,2024)}),
    ...[2,3,4,5,6].map(user_id=>film('Server favourite',1,{user_id,rating_key:80})),
  ];
  let serial=0;
  const artwork=createArtwork({sign:()=>String(++serial)});
  const register=artwork.register('viewer');
  const wrapped=buildWrapped(rows,'1',2025,[],register);
  wrapped.highlights.otherSide=await buildOtherSide(rows,'1',2025,register);
  const args={rows,userId:'1',year:2025,register};
  const retrospective=await buildRetrospective({...args,metadata:async t=>({
    genres:[t.title==='Surprise'?'Family':'Crime'],
  })});
  const result=buildSpotlight({...args,titleGenres:retrospective.titleGenres});
  const {personal,server}=wrapped.highlights.otherSide;
  assert.deepEqual(server.map(t=>t.title),['Server favourite']);
  assert.equal(result.plotTwist.title,'Surprise');
  assert.equal(result.pilotGraveyard[0].title,wrapped.shows.top[0].title);
  assert.equal(result.yearInPosters.reduce((seconds,t)=>seconds+t.seconds,0),wrapped.totalSeconds);
  for (const card of [...result.yearInPosters,...personal,...server]) {
    assert.equal(artwork.lookup('viewer',card.artRef).title,card.title);
    assert.equal(artwork.lookup('different viewer',card.artRef),null);
  }
});
