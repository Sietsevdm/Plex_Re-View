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
