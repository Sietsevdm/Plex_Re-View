import {test} from 'node:test';
import assert from 'node:assert/strict';
import {historyCache} from './history-cache.js';

test('active current years refresh without replacing the snapshot until success',async()=>{
  let t=1000, calls=0, finish;
  const cache=historyCache({now:()=>t,interval:100,idle:300});
  const read=()=>++calls===1?[1]:new Promise(resolve=>{finish=resolve});
  const get=()=>cache.get('plex',2026,read);
  assert.deepEqual(await Promise.all([get(),get()]),[[1],[1]]);
  assert.equal(calls,1);
  t+=91;
  const first=cache.tick(2026);
  await cache.tick(2026);
  assert.equal(calls,2);
  assert.deepEqual(await get(),[1]);
  assert.equal(cache.updated('plex',2026),1000);
  t+=12;
  const waiting=get();
  finish([2]);
  await first;
  assert.deepEqual(await waiting,[2]);
  assert.equal(cache.updated('plex',2026),1103);
});
test('failed background jobs keep the last successful time, clear cannot resurrect a pending entry',async()=>{
  let t=1000,calls=0,resolve;
  const cache=historyCache({now:()=>t,interval:100,idle:300});
  const read=()=>{
    if(++calls===2) throw Error('offline');
    return calls===1?[]:new Promise(done=>{resolve=done});
  };
  await cache.get('silo',2026,read);
  t+=92;
  await cache.tick(2026);
  assert.equal(cache.updated('silo',2026),1000);
  const retry=cache.get('silo',2026,read);
  await Promise.resolve();
  cache.clear();
  resolve([]);
  await retry;
  assert.equal(cache.updated('silo',2026),undefined);
  await assert.rejects(cache.get('silo',2026,()=>({})));
  assert.equal(cache.updated('silo',2026),undefined);
});
test('recent viewers share one job per service, older years and idle dashboards are left alone',async()=>{
  let t=1000;
  const cache=historyCache({now:()=>t,interval:100,idle:300});
  const count={plex:0,silo:0,old:0};
  for(const key in count) await cache.get(key,key==='old'?2025:2026,()=>[count[key]++]);
  t+=95;
  await cache.tick(2026);
  assert.deepEqual(count,{plex:2,silo:2,old:1});
  t+=300;
  await cache.tick(2026);
  assert.deepEqual(count,{plex:2,silo:2,old:1});
  assert.equal(cache.updated('plex',2026),undefined);
});
