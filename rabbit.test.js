import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { buildWrapped } from './stats.js';
import { createArtwork } from './artwork.js';

const window={};
runInNewContext(readFileSync(new URL('./public/rabbit.js',import.meta.url),'utf8'),{window});
const esc=s=>s.replaceAll('<','&lt;').replaceAll('>','&gt;');
const {find,chapter}=window.ReViewRabbit({esc,kicker:esc,icon:()=>'',cover:t=>'<button>'+esc(t.title)+'</button>'});
const title=(name,day,type='movie')=>({title:name,day:'2026-'+day,type,artRef:'ref-'+name});
const recap=(...titles)=>({year:2026,highlights:{titles}});
const director={id:6,name:'Director'};
const cast={id:8,name:'Performer'};
const direct={directors:[director]};
const watched=hole=>Array.from(hole.items,t=>t.title);

test('first plays use the selected viewer and year, positive durations and local chronology, independent of watch-time rank',()=>{
  const film=(id,day,duration,extra={})=>({user_id:2,media_type:'movie',title:'Title '+id,rating_key:id,
    started:Date.parse(day)/1000,duration,...extra});
  const data=buildWrapped([
    film(1,'2026-03-30T01:02',300), film(1,'2026-03-29T23:57',200),
    film(2,'2026-03-29T00:01',100), film(1,'2025-01-03T11:00',1000),
    film(1,'2026-01-02T13:00',1500,{user_id:4}),film(2,'2026-01-01T10:00',0),
  ],2,2026,[],item=>'ref-'+item.title);
  assert.deepEqual(data.highlights.titles.map(t=>[t.title,t.day,t.order]),[
    ['Title 1','2026-03-29',1],['Title 2','2026-03-29',0],
  ]);
  const hole=find(data,[direct,direct]);
  assert.deepEqual(watched(hole),['Title 2','Title 1']);
  assert.match(chapter(hole).content(),/2 movies on the same day/);
});

test('picks a tight run of three from the top titles without shifting missing references or credits',()=>{
  const data=recap(title('Far away','12-01'),title('Second','05-01'),{title:'No ref'},
    title('Unmatched','05-02'),title('First','04-29'),title('Third','05-04'),title('Other','01-01'));
  const hole=find(data,{titles:[direct,direct,null,direct,direct,{actors:[cast]}]});
  assert.equal(hole.role,'director');
  assert.equal(hole.name,'Director');
  assert.deepEqual(watched(hole),['First','Second','Third']);
  const scene=chapter(hole);
  assert.equal(scene.label,'The rabbit hole');
  assert.equal(scene.cover.title,'First');
  assert.equal(scene.backdrop,scene.cover);
  assert.match(scene.description,/3 movies in 6 days/);
  assert.equal(scene.content().match(/<button>/g).length,3);
  assert.match(scene.content(),/29 Apr.*1 May.*4 May/s);
});

test('a close cast connection beats a director spread over months, including credited shows',()=>{
  const data=recap(title('A','01-01'),title('B','03-30'),title('C','12-24'),title('Series','04-01','tv'));
  const hole=find(data,[direct,{...direct,actresses:[cast]},direct,{actresses:[cast]}]);
  assert.equal(hole.role,'actor');
  assert.equal(hole.name,'Performer');
  assert.deepEqual(watched(hole),['B','Series']);
  assert.match(chapter(hole).description,/2 titles in 3 days/);
});

test('no chapter for duplicate works, ambiguous names, mixed roles, missing metadata or dates outside the recap',()=>{
  const data=recap(title('A','03-01'),title('B','03-10'));
  assert.equal(find(data,[{...direct,work:0},{...direct,work:0}]),null);
  assert.equal(find(data,[direct,{directors:[{...director,id:23}]}]),null);
  assert.equal(find(data,[direct,{actors:[director]}]),null);
  assert.equal(find(data,[direct,null]),null);
  assert.equal(find(data,{enabled:false}),null);
  assert.equal(chapter(null),null);
  for(const day of [undefined,'2025-02-28','2026-02-30','unknown']){
    data.highlights.titles[1].day=day;
    assert.equal(find(data,[direct,direct]),null);
  }
});

test('movie collections and recurring credits reuse viewer-only spotlight requests without altering the top five',async t=>{
  const paths=[];
  t.mock.method(globalThis,'fetch',async target=>{
    const url=new URL(target),id=Number(url.pathname.split('/').at(-1));
    paths.push(url.pathname+url.search);
    if(!url.searchParams.has('append_to_response')) return Response.json({id,poster_path:'/film.jpg'});
    return Response.json({id,belongs_to_collection:id===1?{id:-1,name:'Invalid'}:{id:99,name:'Saga',backdrop_path:'/unused.jpg'},
      credits:{cast:id===1?[1,2,3,4,5].map(id=>({id,name:'Lead '+id,gender:2})):[{...cast,gender:2}]}});
  });
  const art=createArtwork({sign:s=>s,token:'fake'}),register=art.register('me');
  const refs=[1,2,3,2].map((id,i)=>register({type:'movie',title:'Film '+i,guid:'tmdb://'+id},
    {seconds:i===0?10000:i*100,episodes:[]}));
  assert.deepEqual(await art.spotlight('other',refs),[null,null,null,null]);
  assert.deepEqual(paths,[]);
  const rows=await art.spotlight('me',refs);
  assert.equal(rows[1].work,rows[3].work);
  assert.notEqual(rows[1].work,rows[2].work);
  assert.equal(rows[0].collection,undefined);
  assert.deepEqual(rows[1].collection,{id:99,name:'Saga'});
  assert.equal(rows[0].actors.length,5);
  assert.deepEqual(rows[1].actors,[]);
  assert.deepEqual(rows[1].shared,[{...cast,role:'actor'}]);
  assert.equal(paths.length,6);
  assert.equal(paths.filter(path=>path.includes('append_to_response=credits')).length,3);
  assert.ok(paths.every(path=>path.startsWith('/3/movie/')));
  const data=recap(title('Other','02-05'),title('Second','02-12'),title('Third','02-14'),title('First','02-11'));
  const hole=find(data,rows);
  assert.equal(hole.role,'franchise');
  assert.equal(hole.name,'Saga');
  assert.deepEqual(watched(hole),['First','Third']);
  const fallback=find(data,rows.map(row=>({...row,collection:null})));
  assert.equal(fallback.role,'actor');
  assert.equal(fallback.name,'Performer');
});

test('demo and live scenes use the same timeline and escape catalogue text',()=>{
  const demo={role:'director',name:'A <name>',items:[title('<one>','01-01'),title('Two','01-02')]};
  const scene=chapter(find({retrospective:{rabbitHole:demo}}));
  assert.doesNotMatch(scene.content(),/<name>|<one>/);
  assert.match(scene.content(),/&lt;name&gt;/);
  assert.match(scene.content(),/&lt;one&gt;/);
});
