import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createArtwork } from './artwork.js';
import { createWatchpathStore, preloadWatchpath } from './watchpath-store.js';
import { createSessionStore } from './session-store.js';

const minute = 60000, day = 1440 * minute;
const hash = input => createHash('sha256').update(input).digest('hex');
const url = 'https://guide.test/';
const config = {
  WATCHPATH_URL:'https://internal-guide.test/', SESSION_SECRET:'private-test-secret',
  TAUTULLI_URL:'https://history.test', PLEX_URL:'https://plex.test',
  SILO_URL:'https://silo.test', SILO_LOGIN:'true', SILO_API_KEY:'fake-monitor',
};
const plex='37', silo='silo:21:family';
const owner={viewer:{provider:'plex',id:plex},self:plex,pair:[plex,silo],artworkOwner:'verified-private-pair'};
const item={type:'movie',title:'Private film',thumb:'/library/metadata/11/thumb',guid:['tmdb://123']};
const link={id:'saga',name:'Private saga',finished:1,total:2,gap:'Part Two',unknown:[]};

function setup(t, duration = 30*day) {
  const directory=mkdtempSync(join(tmpdir(),'re-view-watchpath-'));
  t.after(()=>rmSync(directory,{recursive:true,force:true}));
  let now=Date.now();
  t.mock.method(Date,'now',()=>now);
  const cookie='private-cookie.'+(now+duration)+'.signature';
  const pairs=new Map([owner.pair]), browsers=new Map([[cookie,owner.viewer]]);
  const connected=new Set(owner.pair);
  const sessions={key:hash,viewer:c=>browsers.get(c)};
  const libraries={connected:(c,id)=>connected.has(id)};
  const links={read:()=>new Map(pairs)};
  function open(version='old', env={}, options={}) {
    const artwork=createArtwork({sign:value=>hash(version+value),token:'fake-token'});
    const store=createWatchpathStore({directory,url,artwork,sessions,libraries,links,env:{...config,...env},...options});
    const save=(year=2024,overrides={},browser=cookie)=>{
      const poster={title:item.title,thumb:item.thumb,artRef:artwork.register(owner.artworkOwner)(item)};
      const value={url,year,checkedAt:now,provider:'plex',sources:{plex:'library',silo:'library'},
        unfinished:[{...link,verified:true,poster}],unconfirmed:[{...link,verified:false,poster}],
        completed:[{id:'earned',name:'Private trophy',day:year+'-02-01',poster}],suggestions:[],partial:false,...overrides};
      store.save(browser,owner,value,now+5*minute);
      return value;
    };
    return {artwork,store,save,read:(year=2024,browser=cookie)=>store.read(browser,owner,year)};
  }
  const files=()=>readdirSync(directory).map(name=>join(directory,name));
  return {directory,files,open,cookie,connected,pairs,browsers,advance:ms=>{now+=ms;}};
}

test('restarts restore the same private shelf and re-sign all posters with the current artwork version',t=>{
  const {open,cookie,browsers,files,advance}=setup(t);
  const other='another-'+cookie;
  browsers.set(other,owner.viewer);
  const first=open(), guide=first.save(), oldRef=guide.unfinished[0].poster.artRef;
  assert.deepEqual(first.read(),guide);
  assert.equal(files().length,1);
  assert.doesNotMatch(readFileSync(files()[0],'utf8'),/Private|private-|family|tmdb:|saga|guide\.test/);
  const restored=open('new');
  assert.equal(restored.artwork.lookup(owner.artworkOwner,oldRef),null);
  const data=restored.read();
  for (const card of [...data.unfinished,...data.unconfirmed,...data.completed]) {
    assert.notEqual(card.poster.artRef,oldRef);
    assert.deepEqual(restored.artwork.lookup(owner.artworkOwner,card.poster.artRef),item);
    assert.equal(restored.artwork.lookup('other',card.poster.artRef),null);
    assert.equal(card.poster.item,undefined);
  }
  assert.equal(data.updating,undefined);
  assert.equal(data.checkedAt,guide.checkedAt);
  assert.equal(restored.read(2023).loading,true);
  assert.equal(restored.read(2024,other).loading,true);
  advance(5*minute+1);
  assert.deepEqual(restored.read(),{...data,updating:true});
  advance(day);
  assert.deepEqual(open('new').read(),{...data,updating:true});
});

test('missing grants, expired sessions and unlinked accounts never regain access from a saved shelf',t=>{
  const {open,cookie,browsers,pairs,connected}=setup(t);
  const original=open();
  original.save();
  connected.delete(silo);
  assert.equal(open().read().loading,true);
  connected.add(silo);
  assert.equal(open().read().loading,true);
  original.save();
  pairs.clear();
  assert.equal(open().read().loading,true);
  pairs.set(plex,silo);
  original.save();
  browsers.delete(cookie);
  assert.equal(open().read().loading,true);
  browsers.set(cookie,owner.viewer);
  original.save();
  assert.equal(open().store.read(cookie,{...owner,artworkOwner:'other'},2024).loading,true);
});

test('pre-collector snapshots keep existing cards visible while completion dates refresh',t=>{
  const {open,cookie}=setup(t);
  const saved=open().save(2024,{completed:undefined});
  const restored=open();
  assert.equal(restored.store.fresh(cookie,owner,2024),false);
  assert.deepEqual(restored.read().unfinished,saved.unfinished);
  assert.equal(restored.read().updating,true);
  restored.save();
  assert.equal(restored.store.fresh(cookie,owner,2024),true);
});

test('grant changes remove one browser, link changes remove both browsers, and administrative refresh clears disk',t=>{
  const {open,cookie,browsers,files}=setup(t);
  const other='another-'+cookie;
  browsers.set(other,owner.viewer);
  const first=open();
  first.save();
  first.save(2024,{},other);
  assert.equal(files().length,2);
  first.store.delete(hash(cookie));
  const next=open();
  assert.equal(next.read().loading,true);
  assert.equal(next.read(2024,other).loading,undefined);
  next.save();
  next.store.changed(plex,silo);
  assert.equal(files().length,0);
  next.save();
  open().store.clear();
  assert.equal(files().length,0);
});

test('a different provider, guide, public URL or encryption key invalidates the cache, as does tampering',t=>{
  const {open,files}=setup(t);
  for (const field of ['WATCHPATH_URL','TAUTULLI_URL','PLEX_URL','SILO_URL','SILO_LOGIN','SESSION_SECRET']) {
    open().save();
    assert.equal(open('old',{[field]:'changed'}).read().loading,true,field);
  }
  open().save();
  assert.equal(open('old',{},{url:'https://other.test/'}).read().loading,true);
  open().save();
  const [file]=files(), disk=JSON.parse(readFileSync(file,'utf8'));
  disk.tag=Buffer.alloc(16).toString('base64');
  writeFileSync(file,JSON.stringify(disk));
  assert.equal(open().read().loading,true);
});

test('persistent shelves retain five years per browser and expire with the cookie or at 30 days, whichever is first', t=>{
  for (const duration of [day,60*day]) {
    const {open,advance}=setup(t,duration);
    const first=open();
    for(let year=2019;year<=2024;year++) first.save(year);
    const restored=open();
    assert.equal(restored.read(2019).loading,true);
    assert.equal(restored.read(2020).year,2020);
    advance(Math.min(duration,30*day));
    assert.equal(restored.read().loading,true);
    assert.equal(open().read().loading,true);
  }
});

test('a disabled or unwritable store keeps a short memory cache without blocking progress or saving plaintext',t=>{
  const {open,advance,files,directory}=setup(t);
  const blocked=join(directory,'not-a-directory');
  writeFileSync(blocked,'x');
  t.mock.method(console,'warn',()=>{});
  for (const local of [open('old',{SESSION_SECRET:''}),open('old',{},{directory:blocked})]) {
    const result=local.save();
    assert.deepEqual(local.read(),result);
    assert.deepEqual(files(),[blocked]);
    advance(30*minute);
    assert.equal(local.read().loading,true);
  }
});

test('outages, incomplete history and denied sources are never saved as progress', t=>{
  const {open,files}=setup(t);
  const local=open();
  for (const data of [{unavailable:true},{partial:true},{sources:{plex:'library',silo:'signin'}},
    {sources:{plex:'library',silo:'unavailable'}},{sources:{plex:'library'}}]) local.save(2024,data);
  assert.equal(local.read().loading,true);
  assert.equal(files().length,0);
});

test('a Silo primary can restore partial matches alongside history-only Plex without extending their freshness',t=>{
  const {open,cookie,browsers,connected,advance}=setup(t);
  const viewer={provider:'silo',id:silo};
  browsers.set(cookie,viewer);
  connected.delete(plex);
  const current={...owner,viewer,artworkOwner:'silo-primary'};
  const config={PLEX_URL:undefined};
  const shelf={url,year:2024,provider:'silo',sources:{plex:'history',silo:'partial'},unfinished:[],completed:[],suggestions:[]};
  open('new',config).store.save(cookie,current,shelf,Date.now()+minute);
  const restored=open('new',config).store;
  assert.deepEqual(restored.read(cookie,current,2024),shelf);
  advance(minute);
  assert.deepEqual(restored.read(cookie,current,2024),{...shelf,updating:true});
  connected.delete(silo);
  assert.equal(restored.read(cookie,current,2024).loading,true);
});

test('preloading uses restored sign-ins one at a time, ignores missing grants and drops work after logout', async t=>{
  const {directory,cookie,pairs,advance,open}=setup(t);
  t.mock.timers.enable({apis:['setTimeout']});
  const links={read:()=>new Map(pairs)};
  const boot=()=>createSessionStore({directory,secret:config.SESSION_SECRET,links,libraries:true,
    tautulliURL:config.TAUTULLI_URL,plexURL:config.PLEX_URL,siloURL:config.SILO_URL});
  const first=boot(), until=Number(cookie.split('.')[1]);
  const browsers=['incomplete','logout','eligible','fresh'].map(label=>label+cookie);
  for (const browser of browsers) {
    first.login(browser,owner.viewer);
    first.save(first.key(browser),{id:plex,until,secondary:false,credentials:{key:'test',machine:'box'}});
    if (browser!==browsers[0]) first.save(first.key(browser),{id:silo,until,secondary:true,
      credentials:{access:'fake',account:'21',profile:'family'}});
  }
  const sessions=boot();
  const grants=new Set([...sessions.grants()].map(([key,{id}])=>key+id));
  const libraries={connected:(handle,id)=>grants.has(sessions.key(handle)+id)};
  const reopen=()=>open('v1',{}, {sessions,libraries});
  const {store:guideSnapshots,save}=reopen();
  const year=new Date().getFullYear();
  save(year,{},browsers[3]);
  const scans=[],finished=[];
  let release, catalogReads=0;
  const wait=new Promise(resolve=>{ release=resolve; });
  const stop=preloadWatchpath({
    watchpath:{url,catalog:async()=>{catalogReads++;return {index:new Map()};}},
    sessions,guideSnapshots,libraries,
    identify:async viewer=>({...owner,viewer}),
    progress:async handle=>{
      scans.push(sessions.key(handle));
      if (scans.length===1) await wait;
      return {id:scans.length};
    },
    finish:(handle,viewer,y,data)=>{
      finished.push([sessions.key(handle),viewer.viewer.id,y,data.id]);
      save(y,{},handle);
    },
  });
  t.after(stop);
  async function tick(ms) {
    advance(ms);
    t.mock.timers.tick(ms);
    await new Promise(resolve=>setImmediate(resolve));
  }
  await tick(0);
  assert.ok(catalogReads);
  assert.deepEqual(scans,[]);
  await tick(5000);
  await tick(minute);
  assert.deepEqual(scans,[sessions.key(browsers[1])]);
  sessions.logout(browsers[1]);
  release();
  await tick(0);
  assert.deepEqual(finished,[]);
  await tick(2000);
  const eligible=sessions.key(browsers[2]);
  assert.deepEqual(finished,[[eligible,plex,year,2]]);
  const restored=reopen();
  assert.equal(restored.read(year,browsers[2]).completed[0].id,'earned');
  for (const browser of browsers.slice(0,2)) assert.equal(restored.read(year,browser).loading,true);
  await tick(2000); // fresh copy
  await tick(2000);
  await tick(minute);
  assert.deepEqual(scans,[sessions.key(browsers[1]),eligible]);
  await tick(30*minute);
  assert.equal(scans.length,3);
  stop();
  await tick(day);
  assert.equal(scans.length,3);
});

test('catalog preloading survives outages and never starts a private scan without a catalog', async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  let loads=0,enumerated=0;
  const watchpath={url,catalog:async()=>{
    loads++;
    if (loads===1) throw Error('offline');
    return loads===2 ? {unavailable:true} : {index:new Map()};
  }};
  const sessions={*active(){enumerated++;}};
  preloadWatchpath({watchpath:{...watchpath,url:undefined},sessions});
  const stop=preloadWatchpath({watchpath,sessions});
  t.after(stop);
  await new Promise(resolve=>setImmediate(resolve));
  t.mock.timers.tick(5000);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(loads,2);
  assert.equal(enumerated,0);
  t.mock.timers.tick(minute);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(enumerated,1);
});
