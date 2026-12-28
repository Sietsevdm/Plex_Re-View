import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { createWatchpath } from './watchpath.js';
import { watchpathDemo } from './dev/mock-watchpath.js';

const year = 2026;
const started = new Date(year, 1, 1).getTime() / 1000;
const config = { WATCHPATH_URL: 'http://guide:8098/app', WATCHPATH_PUBLIC_URL: 'https://guide.example.com/view/' };
const film = (title, extra = {}) => ({ key: title, type: 'movie', title, ...extra });
const season = (n, extra = {}) => ({
  type:'tv', key:'s' + n, title: 'The Show (Season ' + n + ')', seasons: [n], expected: 2, tmdb: 42, ...extra,
});
const packs = [
  { id:'dune', name:'Dune', nodes:[film('Dune', { year: 1984, imdb:'tt1' }), film('Dune', { key:'new', year:2021, imdb:'tt2' }),
    film('Dune: Part Two', { year:2024, imdb:'tt3' })], routes:{release:{keys:['new','Dune: Part Two','Dune']}} },
  { id:'crime', name:'City Lights', nodes:[season(1), season(2)] },
  { id:'other', name:'Another adventure', nodes:[film('Other'), film('Sequel')] },
  { id:'starwars', name:'Star Wars', nodes:[film('A New Hope'), film('The Empire Strikes Back')] },
];
const play = (title, extra = {}) => ({ title, media_type:'movie', started, duration:7200, user_id:'7', percent_complete:100, ...extra });
const episode = (s, n, extra = {}) => play('Pilot', {
  media_type:'episode', grandparent_title:'The Show', parent_media_index:s, media_index:n, ...extra,
});

async function setup(t, data = packs) {
  t.mock.method(Date,'now',()=>new Date(year,11,31).getTime());
  const request = t.mock.method(globalThis, 'fetch', async () => Response.json(data));
  const service = createWatchpath(config);
  const catalog = await service.catalog();
  return { request, ...service, recap:(rows, user='7', register) => service.summary(catalog, rows, user, year, register) };
}

test('disabled Watchpath makes no requests and invalid addresses never become links', async t => {
  const request = t.mock.method(globalThis, 'fetch', () => assert.fail('Unexpected catalog request'));
  assert.equal(await createWatchpath({}).catalog(), null);
  assert.equal(request.mock.callCount(), 0);
  for (const url of ['javascript:alert(1)', 'https://viewer:secret@example.com/', 'https://example.com/?key=123', 'https://example.com/#test']) {
    assert.throws(() => createWatchpath({WATCHPATH_URL:url}));
    assert.throws(() => createWatchpath({...config, WATCHPATH_PUBLIC_URL:url}));
  }
});

test('one catalog request is shared across viewers and contains no credentials, history or viewer ID', async t => {
  const request = t.mock.method(globalThis,'fetch',async () => Response.json(packs));
  const guide = createWatchpath(config);
  const [catalog, same] = await Promise.all([guide.catalog(), guide.catalog()]);
  assert.equal(same, catalog);
  const history = [play('Dune',{year:2021, rating_key:127}), play('Secret',{user_id:8}),
    play('Other',{ user_id:8 }), play('Sequel',{started:started - 365 * 86400})];
  const art=[];
  const data = guide.summary(catalog,history,'7',year,item=>art.push(item));
  assert.equal(art.length,2);
  assert.equal(data.url,config.WATCHPATH_PUBLIC_URL);
  assert.equal(data.unconfirmed[0].poster.thumb,'/library/metadata/127/thumb');
  assert.deepEqual(data.unconfirmed.map(f=>f.id),['dune','other']);
  assert.ok(!data.suggestions.some(f=>f.id==='other'));
  assert.equal(data.unconfirmed[0].gap,'Dune: Part Two');
  assert.equal(data.suggestions[0].id,'starwars');
  assert.match(data.suggestions[0].reason,/Dune/);
  assert.doesNotMatch(JSON.stringify(data),/Secret|guide:8098/);
  assert.deepEqual(guide.summary(await guide.catalog(),history,'8',year).unconfirmed.map(x=>x.id),['other']);
  assert.equal(guide.summary(catalog,history,'9',year),null);
  assert.equal(request.mock.callCount(),1);
  const [url, options] = request.mock.calls[0].arguments;
  assert.equal(url,'http://guide:8098/app/catalog.json');
  assert.deepEqual(Object.keys(options).sort(),['redirect','signal']);
  assert.equal(options.redirect,'error');
});

test('movie matching avoids ambiguous remakes and contradictory IDs, and excludes completed franchises from recommendations',async t=>{
  const {recap}=await setup(t);
  for (const entry of [play('Dune'), play('Dune',{year:2001}), play('Dune: Part Two',{guid:'imdb://tt999'})])
    assert.equal(recap([entry]).unconfirmed.length,0);
  const rows=[play('Dune',{year:2021}),play('Local title',{guids:[{id:'imdb://tt1'}]})];
  assert.equal(recap([rows[1]]).unconfirmed[0].gap,'Dune (2021)');
  const partial=recap([...rows, play('Dune: Part Two',{percent_complete:47})]);
  assert.equal(partial.unconfirmed[0].finished,2);
  const done=recap([...rows,play('Dune: Part Two',{percent_complete:90})]);
  assert.equal(done.unconfirmed.length,0);
  assert.ok(!done.suggestions.some(p=>p.id==='dune'));
});

test('one crossover advances every franchise that lists the same film, including with a title-only play', async t=>{
  const shared = film('Deadpool & Wolverine', { imdb:'tt6263850', tmdb:533535, year:2024 });
  const {recap}=await setup(t,[
    {id:'mcu',name:'MCU',nodes:[film('Iron Man'),shared]},
    {id:'xmen',name:'X-Men',nodes:[{...shared},film('Logan')]},
    packs[3],
  ]);
  for (const row of [play(shared.title),play('Translated title',{guid:'imdb://tt6263850'})]) {
    const data=recap([row,row]);
    assert.deepEqual(data.unconfirmed.map(p=>[p.id,p.finished,p.gap]),[['mcu',1,'Iron Man'],['xmen',1,'Logan']]);
    assert.deepEqual(data.suggestions.map(p=>p.id),['starwars']);
  }
});

test('identical titles in different franchises require a common ID without conflicts',async t=>{
  const {recap}=await setup(t,[
    {id:'a',name:'A',nodes:[film('One',{imdb:'tt1',tmdb:100}),film('Two'),film('Three',{imdb:'tt3'})]},
    {id:'b',name:'B',nodes:[film('One',{imdb:'tt1',tmdb:101}),film('Two'),film('Three',{tmdb:300})]},
  ]);
  assert.deepEqual(recap([play('One',{guid:'imdb://tt1'}),play('Two'),play('Three')]).unconfirmed,[]);
  assert.deepEqual(recap([play('One',{guid:'tmdb://101'})]).unconfirmed.map(p=>p.id),['b']);
});

test('TV progress counts distinct, completed episodes in the appropriate season across both providers',async t=>{
  const {recap}=await setup(t);
  const rows=[episode(1,1),episode(1,1,{source:'silo'}),episode(1,2,{percent_complete:20}),episode(3,1),episode(2,1),episode(2,10)];
  assert.equal(recap(rows).unconfirmed[0].finished,0);
  rows.push(episode(1,2,{grandparent_title:'Local title',grandparent_guid:'tmdb://42'}));
  const next=recap(rows).unconfirmed[0];
  assert.equal(next.finished,1);
  assert.equal(next.gap,'The Show (Season 2)');
  assert.equal(recap([...rows,episode(2,2)]).unconfirmed.length,0);
});

test('a collection trophy dates the last missing entry across years and linked providers, never a later rewatch', async t=>{
  const {catalog:load,summary}=await setup(t);
  const catalog=await load(), partner='silo:17:a', ids=['7',partner];
  const before = new Date(2024,11,31,20).getTime()/1000;
  const end = new Date(2025,0,1,1).getTime()/1000;
  const rows = [
    play('Sequel',{user_id:partner}), // rewatched in 2026
    play('Sequel',{started:before-86400}), // watched out of release order
    play('Other',{started:before,stopped:end,user_id:partner,percent_complete:'90'}),
    play('Other',{started:before-86400,user_id:'8'}),
    play('Other',{started:before-86400,percent_complete:89}),
  ];
  const data = (y,users=ids) => summary(catalog,rows,users,y,()=>'opaque');
  assert.deepEqual(data(2025).completed,[{id:'other',name:'Another adventure',total:2,
    day:'2025-01-01',poster:{title:'Other',artRef:'opaque'}}]);
  assert.deepEqual(data(2024).completed,[]);
  assert.deepEqual(data(2026).completed,[]);
  assert.deepEqual(data(2025,['7']).completed,[]);
  assert.deepEqual(summary(catalog,rows,ids,2025,null,[],true).completed,[]);
  rows.push(play('Other',{started:undefined}));
  assert.deepEqual(data(2025).completed,[]);
});

test('played flags confirm progress but imported, unplayed and undated episodes cannot earn an annual trophy',async t=>{
  const {catalog:load,summary}=await setup(t);
  const catalog=await load();
  const rows=[episode(1,1),episode(1,2),episode(2,1),episode(2,2)];
  const flags=rows.map(r=>({...r,played:true,started:true}));
  const guide=plays=>summary(catalog,plays,'7',year,null,[{id:'7',rows:flags}]);
  assert.deepEqual(guide([]).completed,[]);
  assert.deepEqual(guide([...rows.slice(0,3),rows[0]]).completed,[]);
  assert.deepEqual(guide(rows).completed.map(p=>[p.id,p.day]),[['crime','2026-02-01']]);
  flags.push({...episode(2,3),played:true});
  assert.deepEqual(guide(rows).completed,[]);
  assert.equal(guide([...rows,episode(2,3)]).completed[0].id,'crime');
  flags.pop();
  flags.at(-1).played=false;
  assert.deepEqual(guide(rows).completed,[]);
  assert.equal(guide(rows).unfinished[0].id,'crime');
  flags.pop();
  assert.deepEqual(guide(rows.slice(0,3)).unfinished,[]);
  assert.deepEqual(guide(rows.slice(0,3)).completed,[]);
});

test('a shorter local listing or an extra episode cannot prove a complete season for a trophy',async t=>{
  const {catalog:load,summary}=await setup(t,[
    {id:'unknown',name:'Unknown length',nodes:[season(1,{expected:undefined}),season(2)]},
    {id:'gap',name:'Missing middle',nodes:[season(3),season(4)]},
  ]);
  const catalog=await load();
  const plays=[episode(1,1),episode(2,1),episode(2,2),episode(3,1),episode(3,3),episode(4,1),episode(4,2)];
  const guide=()=>summary(catalog,plays,'7',year,null,[{id:'7',rows:plays.map(r=>({...r,played:true}))}]);
  const result=guide();
  assert.deepEqual(result.completed,[]);
  assert.deepEqual(result.unfinished,[]);
  assert.deepEqual(result.unconfirmed,[]);
  assert.deepEqual(result.suggestions,[]);
  plays.push(episode(3,2));
  assert.deepEqual(guide().completed.map(p=>p.id),['gap']);
});

test('catalog failures do not break a recap, retry on every request or expose internal addresses', async t=>{
  const {recap,catalog,request}=await setup(t,[{id:'bad/slug',name:'Test',nodes:[film('Test'),film('Test 2')]}]);
  assert.deepEqual(recap([play('Test')]),{url:config.WATCHPATH_PUBLIC_URL,unavailable:true});
  await catalog();
  assert.equal(request.mock.callCount(),1);
});

const window = {};
runInNewContext(readFileSync(new URL('./public/watchpath.js', import.meta.url),'utf8'),{window});
const render = guide => window.ReViewWatchpath(guide, {
  esc:v=>String(v).replaceAll('<','&lt;').replaceAll('>','&gt;'), icon:()=>'', cover:()=>'<img>',
});

test('cards deep-link to the viewer-facing Watchpath routes and escape catalog names',async t=>{
  const {recap}=await setup(t,[{ ...packs[0],name:'<b>Dune</b>' }, ...packs.slice(1)]);
  assert.equal(render(null),'');
  assert.equal(render({url:'javascript:alert(1)'}),'');
  const html=render(recap([play('Dune',{year:1984})]));
  assert.match(html,/&lt;b&gt;Dune&lt;\/b&gt;/);
  assert.doesNotMatch(html,/<b>|guide:8098/);
  for (const path of ['franchises','watch/dune','watch/starwars'])
    assert.ok(html.includes('href="https://guide.example.com/view/#'+path+'" target="_blank" rel="noopener noreferrer"'));
});

test('the offline Watchpath demo can open recommendations and history estimates',async t=>{
  function body(path) {
    let output;
    watchpathDemo({writeHead(status){assert.equal(status,200);return this},end(value){output=value}},path);
    return output;
  }
  const {recap}=await setup(t,JSON.parse(body('/watchpath/catalog.json')));
  const data=recap([play('Dune: Part Two'),play('Mad Max: Fury Road')]);
  const html=body('/watchpath/');
  assert.equal(data.unconfirmed.length,2);
  assert.equal(data.suggestions.length,3);
  for(const item of [...data.unconfirmed,...data.suggestions]) assert.ok(html.includes('id="watch/'+item.id+'"'));
});

test('lifetime progress crosses years and sources while the selected year sets the order',async t=>{
  const {catalog:load,summary}=await setup(t);
  const catalog=await load();
  const rows=[play('Dune',{year:2021}),play('Other',{started:started-365*86400,duration:20000}),
    episode(1,1,{started:started-365*86400}),episode(1,2,{user_id:'silo:17:a'}),
    play('Sequel',{user_id:'silo:18:a'})];
  const result=year=>summary(catalog,rows,['7','silo:17:a'],year);
  assert.equal(result(2026).unconfirmed.find(f=>f.id==='crime').finished,1);
  assert.equal(result(2026).unconfirmed.at(-1).id,'other');
  assert.equal(result(2025).unconfirmed[0].id,'other');
  assert.equal(result(2025).unconfirmed.find(f=>f.id==='other').finished,1);
  rows.push(play('Sequel',{user_id:'silo:17:a',started:started-365*86400}));
  for(const year of [2025,2026]){
    assert.ok(!result(year).unconfirmed.some(f=>f.id==='other'));
    assert.ok(!result(year).suggestions.some(f=>f.id==='other'));
  }
});

test('library flags override only the matching provider and episode, and completed imports need no plays',async t=>{
  const {catalog:load,summary}=await setup(t);
  const catalog=await load();
  const flag=(row,played)=>({...row,played,started:played});
  const libraries=[{id:'7',rows:[
    flag(episode(1,1),true),flag(episode(1,2),false),
    flag(play('Other'),true),flag(play('Sequel'),true),
    {...flag(play('A New Hope'),false), started:true},
  ]}];
  const rows=[episode(1,2),play('Other',{percent_complete:5})];
  const recap=partial=>summary(catalog,rows,['7','silo:20:x'],year,null,libraries,partial);
  assert.equal(recap().unfinished.find(p=>p.id==='crime').finished,0);
  rows.push(episode(1,2,{user_id:'silo:20:x'}));
  const guide=recap();
  assert.equal(guide.unconfirmed.find(p=>p.id==='crime').finished,1);
  assert.ok(!guide.unfinished.some(p=>p.id==='other'));
  assert.deepEqual(guide.suggestions.map(p=>p.id),['dune']);
  assert.ok(guide.unfinished.find(p=>p.id==='starwars').verified);
  assert.deepEqual(recap(true).suggestions,[]);
  assert.deepEqual(recap(true).unfinished,[]);
  // Even when both servers are online, availability in one must never
  // suppress history for a title missing from the other.
  libraries.push({id:'silo:20:x',rows:[flag(episode(2,1),false)]});
  assert.equal(recap().unfinished.find(p=>p.id==='crime').finished,1);
  libraries[1].rows.push(flag(episode(1,2),false));
  assert.equal(recap().unfinished.find(p=>p.id==='crime').finished,0);
  assert.deepEqual(summary(catalog,[],['8'],year,null,libraries).unfinished,[]);
});

test('a season combines played episodes across servers and handles duplicate editions and extra episodes',async t=>{
  const {catalog:load,summary}=await setup(t);
  const catalog=await load();
  const played=(s,n)=>({...episode(s,n),played:true});
  const libraries=[{id:'7',rows:[played(1,1),played(1,1),played(2,1),played(2,2)]},
    {id:'silo:20:x',rows:[played(1,2),{...played(2,3),played:false}]}];
  const recap=()=>summary(catalog,[],['7','silo:20:x'],year,null,libraries);
  assert.equal(recap().unfinished[0].gap,'The Show (Season 2)');
  libraries[0].rows.push(played(2,3));
  assert.deepEqual(recap().unfinished,[]);
  assert.ok(!recap().suggestions.some(f=>f.id==='crime'));
});

test('franchise shelf reports direct, fallback and reconnect states without asking to share progress',()=>{
  const base={url:config.WATCHPATH_PUBLIC_URL,provider:'plex',checkedAt:Date.now()};
  const both=render({...base,sources:{plex:'library',silo:'library'}});
  assert.match(both,/Watched status from Plex \+ Silo/);
  assert.doesNotMatch(both,/Manage link|Watchpath settings|sharing|sync/i);
  const mixed=render({...base,sources:{plex:'library',silo:'signin'}});
  assert.match(mixed,/Reconnect Silo/);
  assert.match(mixed,/Manage link/);
  assert.match(render({...base,sources:{plex:'signin',silo:'partial'}}),/data-cmd="reconnect-plex"/);
  assert.match(render({...base,sources:{plex:'server'}}),/didn’t list the configured server/);
  assert.match(render({...base,sources:{plex:'discovery'}}),/Plex server lookup failed/);
  assert.match(render({...base,sources:{plex:'partial'}}),/Some Plex titles/);
  assert.match(render({...base,sources:{plex:'unavailable'}}),/Plex library unavailable/);
});

test('Power Universe uses fully read seasons even if Plex is disconnected and another Silo lookup failed',async t=>{
  const series = [
    ['Power',54650,[8,10,10,10,10,15]],
    ['Power Book II: Ghost',97890,[10,10,10,10]],
    ['Power Book III: Raising Kanan',124394,[10,10,10,10,8]],
    ['Power Book IV: Force',119845,[10,10,10]],
  ];
  const nodes=series.flatMap(([title,tmdb,counts])=>counts.map((expected,i)=>season(i+1,{
    key:tmdb+'-'+i,title:title+' (Season '+(i+1)+')',tmdb,expected,
  })));
  const {catalog:load,summary}=await setup(t,[{id:'power-universe',name:'Power Universe',nodes}]);
  const catalog=await load();
  const id='silo:37:default';
  const rows=nodes.flatMap((n,index)=>Array.from({length:n.expected-(index<3?1:0)},(_,i)=>({
    media_type:'episode',grandparent_guids:['tmdb://'+n.tmdb,'tvdb://0'],
    parent_media_index:n.seasons[0],media_index:i+1,played:true,seasonComplete:true,
  })));
  const recap=items=>summary(catalog,[],['7',id],year,null,[{id,rows:items,partial:true}]);
  assert.equal(nodes.length,18);
  const all=recap(rows);
  assert.deepEqual(all.unfinished,[]);
  assert.deepEqual(all.unconfirmed,[]);
  assert.deepEqual(all.suggestions,[]);

  const missing=rows.filter(r=>r.grandparent_guids[0]!=='tmdb://54650'||r.parent_media_index>3);
  for (const result of [recap(missing),recap(rows.map(r=>({...r,seasonComplete:false})))]) {
    assert.deepEqual(result.unfinished,[]);
    assert.deepEqual(result.suggestions,[]);
    assert.equal(result.unconfirmed[0].finished,15);
    assert.deepEqual(result.unconfirmed[0].unknown,['Power (Season 1)','Power (Season 2)','Power (Season 3)']);
    assert.doesNotMatch(render(result),/Unfinished franchises|Up next|No finish recorded/);
    assert.match(render(result),/Unconfirmed progress/);
  }
  // An unknown earlier entry must not displace a confirmed unplayed one.
  missing[0].played=false;
  assert.equal(recap(missing).unfinished[0].gap,'Power (Season 4)');
  rows[0].played=false;
  assert.equal(recap(rows).unfinished[0].gap,'Power (Season 1)');
});
