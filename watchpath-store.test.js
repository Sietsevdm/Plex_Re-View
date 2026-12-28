import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createArtwork } from './artwork.js';
import { createWatchpathStore } from './watchpath-store.js';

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
        suggestions:[],partial:false,...overrides};
      store.save(browser,owner,value,now+5*minute);
      return value;
    };
    return {artwork,store,save,read:(year=2024,browser=cookie)=>store.read(browser,owner,year)};
  }
  const files=()=>readdirSync(directory).map(name=>join(directory,name));
  return {directory,files,open,cookie,connected,pairs,browsers,advance:ms=>{now+=ms;}};
}

test('restarts restore the same private shelf and re-sign both sets of posters with the current artwork version',t=>{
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
  for (const card of [...data.unfinished,...data.unconfirmed]) {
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
  const shelf={url,year:2024,provider:'silo',sources:{plex:'history',silo:'partial'},unfinished:[],suggestions:[]};
  open('new',config).store.save(cookie,current,shelf,Date.now()+minute);
  const restored=open('new',config).store;
  assert.deepEqual(restored.read(cookie,current,2024),shelf);
  advance(minute);
  assert.deepEqual(restored.read(cookie,current,2024),{...shelf,updating:true});
  connected.delete(silo);
  assert.equal(restored.read(cookie,current,2024).loading,true);
});
