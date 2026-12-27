import {test} from 'node:test';
import assert from 'node:assert/strict';
import {recommend} from './recommendations.js';

const row = {started:new Date(2026,1,1,12)/1000,media_type:'movie',source:'plex',play_duration:3600,
  title:'Flow',year:2024,guid:'tmdb://823219',user_id:'42'};
const tv = {...row,source:'silo',media_type:'episode',grandparent_title:'Dark',
  title:'Secrets',grandparent_guid:'tmdb://70523',play_duration:2400};
const earlier = {...row,started:new Date(2022,1,1,12)/1000,title:'Other language',guid:'tmdb://movie/1',guids:['imdb://tt10288566']};
const options = {rows:[row,tv,earlier],scope:'all',year:2026,partial:false,register:t=>'art-'+t.title};
const film=(title,id)=>({title,year:2020,guid:'tmdb://'+id,type:'movie'});
const show=(title,id,year)=>({...film(title,id),type:'tv',year});
test('personal suggestions mix TV and film, discarding repeats, translations, and metadata identifiers',async()=>{
  const seeds=[];
  const data=await recommend({...options,related:async input=>{
    seeds.push(input);
    return input.type==='tv'?[{...film('Show',1),type:'tv'}]:
      [film('Translated',1),film('flow',2),film('New movie',3),film('Another translation',3),film('More',4)];
  }});
  assert.deepEqual(seeds.map(s=>s.title),['Flow','Dark']);
  assert.deepEqual(data.picks.map(p=>p.title),['Show','New movie','More']);
  assert.equal(data.picks[0].reason,'Because you watched Dark');
  assert.equal(data.picks[1].artRef,'art-New movie');
  for(const payload of [data,seeds]) assert.doesNotMatch(JSON.stringify(payload),/started|user_id|play_duration|Secrets/);
  assert.doesNotMatch(JSON.stringify(data),/tmdb:|guid/);
});
test('a provider filter selects seeds while both libraries exclude titles already watched', async()=>{
  const data=await recommend({...options,scope:'plex',related:async seed=>{
    assert.equal(seed.title,'Flow');
    return [film('Other language',6),film('New',7)];
  }});
  assert.deepEqual(data.picks.map(p=>p.title),['New']);
  const mirror=await recommend({...options,rows:[{...row,duplicate:true}],scope:'silo'});
  assert.equal(mirror.revisits[0].title,'Flow');
});
test('offline and incomplete histories give labelled rewatch picks without inventing unseen titles',async()=>{
  let calls=0;
  const related=async()=>{calls++;throw Error('offline')};
  const partial=await recommend({...options,partial:true,related});
  assert.equal(calls,0);
  assert.deepEqual(partial.picks,[]);
  assert.equal(partial.revisits[0].reason,'A favourite from 2026');
  const offline=await recommend({...options,related});
  assert.deepEqual(offline.revisits,partial.revisits);
  assert.equal(calls,2);
  assert.deepEqual(await recommend({...options,year:2009,related}),{picks:[],revisits:[],partial:false});
});

test('all years and both private libraries veto shows without adding seeds or disclosing the watch list',async()=>{
  const rows=[tv,{media_type:'episode',grandparent_title:'Snowfall (2017)',started:earlier.started,source:'plex'}];
  const seenRows=[
    {media_type:'episode',grandparent_title:'Better Call Saul [2015]',source:'plex'},
    {media_type:'episode',grandparent_title:'NARCOS – MÉXICO',source:'silo'},
    {...row,title:'Private favourite',play_duration:900000,source:'silo'},
  ];
  const calls=[],registered=[];
  const data=await recommend({...options,rows,seenRows,scope:'silo',
    register:item=>{registered.push(item);return 'art';},
    related:async seed=>{
      calls.push(seed);
      return [show('Better Call Saul',1,2015),show('Narcos: Mexico',2,2018),show('Snowfall',3,2017),
        show('Narcos',4,2015),show('New series',5,2020)];
    },
  });
  assert.deepEqual(calls,[{title:'Dark',type:'tv',year:null,guid:['tmdb://70523']}]);
  assert.deepEqual(data.picks.map(p=>p.title),['Narcos','New series']);
  assert.deepEqual(registered.map(p=>p.title),['Narcos','New series']);
  assert.doesNotMatch(JSON.stringify([data,calls,registered]),/Saul|Snowfall|M[eé]xico|Private favourite|user_id|play_duration/i);
});

test('series IDs survive translations and missing titles, without confusing episode, provider or movie IDs',async()=>{
  const seenRows=[
    {media_type:'episode',grandparent_guids:[{id:'com.plexapp.agents.themoviedb://show/12?lang=de'}]},
    {media_type:'episode',grandparent_title:'Local title',guids:[{id:'com.plexapp.agents.themoviedb://13/1/5?lang=nl'}]},
    {media_type:'episode',grandparent_title:'A series',grandparent_guid:'tvdb://14',guid:'tmdb://15'},
    {media_type:'movie',title:'A film',guid:'tmdb://16'},
    {media_type:'episode',grandparent_title:'Not the same',grandparent_guids:['tmdb://movie/16']},
  ];
  const data=await recommend({...options,rows:[tv],seenRows,related:async()=>[
    show('Translated title',12,2000),show('Also translated',13,2001),
    show('Distinct provider',14,2020),show('Distinct episode',15,2020),show('Distinct movie',16,2020),
  ]});
  assert.deepEqual(data.picks.map(p=>p.title),['Distinct provider','Distinct episode','Distinct movie']);
});

test('movies match original titles and production years without dropping significant numbers',async()=>{
  const seenRows=[
    {media_type:'movie',title:'Le Fabuleux Destin d’Amélie Poulain (2001)'},
    {media_type:'movie',title:'Heat 1995'},
    {media_type:'movie',title:'Blade Runner',year:1982},
    {media_type:'movie',title:'1917',year:2019},
    {media_type:'movie',guids:[{id:'tmdb://movie/55'}]},
  ];
  const registered=[];
  const result=await recommend({...options,rows:[row],seenRows,
    register:item=>{registered.push(item);return 'art';},
    related:async()=>[
      {...film('Amélie',10),originalTitle:"Le Fabuleux Destin d'Amelie Poulain"},
      film('Another translation',10),{...film('Heat',11),year:1995},film('Translated',55),
      {...film('Blade Runner 2049',1917),year:2017,originalTitle:'Public alias'},
      film('Public alias',13),film('Another film',14),
    ]});
  assert.deepEqual(result.picks.map(p=>p.title),['Blade Runner 2049','Another film']);
  assert.doesNotMatch(JSON.stringify([registered,result]),/originalTitle|Public alias|Poulain/);
});

test('a library-only exclusion never turns into a revisit or extra play when no unseen picks remain',async()=>{
  const seenRows=[row,{...row,title:'Known',guid:'tmdb://800'}];
  const related=async()=>[film('Known',800)];
  const data=await recommend({...options,rows:[row],seenRows,related});
  assert.deepEqual(data.picks,[]);
  assert.deepEqual(data.revisits.map(t=>[t.title,t.reason]),[['Flow','A favourite from 2026']]);
  assert.deepEqual(await recommend({...options,rows:[],seenRows,related}),{picks:[],revisits:[],partial:false});
});
