import assert from 'node:assert/strict';
import test from 'node:test';
import { librarySessions, plexAccess, siloAccess } from './library-access.js';

const credentials = { account:'42', profile:'kids', proof:'verified', access:'old', refresh:'renewal' };
const signal = () => new AbortController().signal;
const silo = 'https://silo.test/behind/proxy/api/v2/admin';
const ok = () => Response.json({ items:[{id:'kids',has_pin:true}] });

test('Silo rotates expired device access once for concurrent reads and keeps the selected PIN profile',async t=>{
  let renewals = 0, closed = false;
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    assert.equal(options.redirect,'error');
    const {Authorization:auth, 'X-Profile-Id':profile, 'X-Profile-Token':proof} = options.headers;
    assert.ok(url.startsWith('https://silo.test/behind/proxy/api/v2/'));
    if (url.endsWith('/profiles')) {
      assert.equal(profile,undefined);
      return ok();
    }
    if (url.endsWith('/auth/refresh')) {
      renewals++;
      assert.equal(profile,undefined);
      assert.deepEqual(JSON.parse(options.body),{refresh_token:'renewal'});
      return Response.json({user:{id:'42'},access_token:'fresh',refresh_token:'rotated'});
    }
    if (url.endsWith('/auth/logout')) {
      assert.equal(auth,'Bearer fresh');
      closed=true;
      return new Response(null,{status:204});
    }
    assert.equal(profile,'kids');
    assert.equal(proof,'verified');
    return auth==='Bearer fresh' ? Response.json({ok:true}) : new Response(null,{status:401});
  });
  const reader = siloAccess(silo,credentials);
  const get = await reader.open(signal());
  const results = await Promise.all([get('/catalog'),get('/catalog')]);
  assert.ok(results.every(r=>r.ok));
  assert.equal(renewals,1);
  await reader.close();
  assert.ok(closed);
});

test('Silo refuses changed PIN policy, missing profiles and a different account on refresh',async t=>{
  for (const result of [{items:[]},{items:[{id:'kids',has_pin:false}]},null]) {
    const mock=t.mock.method(globalThis,'fetch',async url=>{
      if (url.endsWith('/auth/refresh')) return Response.json({user:{id:'43'},access_token:'unrelated'});
      return result ? Response.json(result) : new Response(null,{status:401});
    });
    await assert.rejects(siloAccess(silo,credentials).open(signal()),{code:result?403:401});
    assert.equal(mock.mock.callCount(),result?1:2);
    mock.mock.restore();
  }
});

test('Plex retries interrupted discovery, ignores other servers and keeps the account token off the media server', async t=>{
  let attempts = 0;
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    const key=options.headers['X-Plex-Token'];
    assert.equal(options.redirect,'error');
    if (url.startsWith('https://plex.tv/')) {
      assert.equal(key,'account');
      if (!attempts++) return new Response(null,{status:503});
      return Response.json([{clientIdentifier:'other',accessToken:'other-key'},
        {clientIdentifier:'mine',accessToken:'server-key',connections:[{uri:'https://elsewhere.test/'}]}]);
    }
    if (url==='https://plex.test/root/identity') {
      assert.equal(key,undefined);
      return Response.json({MediaContainer:{machineIdentifier:'mine'}});
    }
    assert.equal(url,'https://plex.test/root/library/sections');
    assert.equal(key,'server-key');
    return Response.json({ok:true});
  });
  const get=await plexAccess('https://plex.test/root/',{},'account').open(signal());
  assert.ok((await get('/library/sections')).ok);
  assert.equal(attempts,2);
});

test('a late cached read cannot overwrite progress after a newer scan or revoked access',async()=>{
  const store=librarySessions(), catalog={index:new Map()};
  const key='session.'+(Date.now()+60000)+'.signature', ids=['silo:42:kids'];
  let denied=false;
  store.attach(key,ids[0],{open:async()=>{
    if(denied) throw Object.assign(new Error(),{code:403});
    return async()=>({items:[]});
  }});
  const read=refresh=>store.read(key,ids,catalog,refresh);
  const first=await read(false), cached=await read(false);
  const [fresh,shared]=await Promise.all([read(true),read(false)]);
  assert.equal(first.current(),false);
  assert.equal(cached.current(),false);
  assert.equal(fresh.current(),true);
  assert.equal(shared.current(),true);
  denied=true;
  const revoked=await read(true);
  assert.equal(revoked.results[0].issue,'signin');
  assert.equal(fresh.current(),false);
  assert.equal(shared.current(),false);
});

test('a session cannot reuse grants through expiry, unlink or logout, including cached and late responses',async t=>{
  let at=100, scans=0;
  t.mock.method(Date,'now',()=>at);
  const store=librarySessions(), catalog={index:new Map()};
  const key='session.200000000.signature', id='silo:42:kids';
  const reader={open:async()=>{scans++;return async()=>({items:[]});}};
  const read=()=>store.read(key,[id],catalog,false);
  store.attach(key,id,reader,true);
  const initial=await read();
  assert.equal(initial.libraries.length,1);
  assert.equal((await read()).libraries.length,1);
  assert.equal(scans,1);
  assert.equal((await store.read(key,['silo:43:kids'],catalog,false)).libraries.length,0);
  assert.equal((await store.read('other.200000000.signature',[id],catalog,false)).libraries.length,0);
  at+=12*3600e3;
  assert.equal(initial.current(),true);
  at=200000000;
  assert.equal(initial.current(),false);
  assert.equal((await read()).libraries.length,0);
  const renewed='renewed.400000000.signature';
  const readRenewed=()=>store.read(renewed,[id],catalog,false);
  store.attach(renewed,id,reader,true);
  const before=await readRenewed();
  assert.equal(before.current(),true);
  store.unlink('12',id);
  assert.equal(before.current(),false);
  assert.equal((await readRenewed()).libraries.length,0);
  store.attach(renewed,id,reader,true);
  const cached=await readRenewed();
  assert.equal(cached.current(),true);
  store.drop(renewed);
  assert.equal(cached.current(),false);
});
