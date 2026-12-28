import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { playbackStore } from './playback-store.js';

function directory(t) {
  const dir = mkdtempSync(join(tmpdir(), 're-view-playback-'));
  t.after(() => rmSync(dir, {recursive:true,force:true}));
  return dir;
}

test('reusing a data directory across different upstreams preserves the correct profiles and prices', t => {
  const dir=directory(t), plex=['101'], silo=['silo:52:primary'], both=[...plex,...silo];
  const a=playbackStore(dir,'https://plex.test/','https://silo.test/');
  const resume={chapter:'top-show',cut:false};
  for (const ids of [plex,silo,both]) a.save(ids,2024,'all',{resume});
  const prices={currency:'GBP',ticket:10.99,popcorn:5,drink:0};
  a.savePrices(prices);
  const b=playbackStore(dir,'https://plex.test','https://other.test');
  const c=playbackStore(dir,'https://other.test','https://silo.test');
  assert.deepEqual(b.read(plex,2024,'all').resume,resume);
  assert.deepEqual(c.read(silo,2024,'all').resume,resume);
  assert.equal(b.read(silo,2024,'all').resume,null);
  assert.equal(c.read(plex,2024,'all').resume,null);
  for (const store of [b,c]) assert.equal(store.read(both,2024,'all').resume,null);
  assert.deepEqual(b.prices(),prices);
  assert.equal(c.prices().currency,'EUR');
  for (const file of readdirSync(dir))
    assert.doesNotMatch(file+readFileSync(join(dir,file),'utf8'),/plex\.test|silo\.test|primary/);
});

test('damaged saves reveal no spoilers, do not affect other viewers and are never overwritten by automatic saves', t => {
  const dir=directory(t), store=playbackStore(dir,'https://history.test');
  const owner=['99'];
  store.save(owner,2024,'plex',{spoilers:false});
  const file=join(dir,readdirSync(dir)[0]);
  writeFileSync(file,'broken');
  t.mock.method(console,'warn',()=>{});
  assert.deepEqual(store.read(owner),{spoilers:true,collapsed:true});
  assert.equal(store.read(owner,2024,'plex').resume,null);
  assert.deepEqual(store.read(['100']),{spoilers:true,collapsed:false});
  assert.throws(()=>store.save(owner,2024,'plex',{finished:true}),{status:500});
  assert.equal(readFileSync(file,'utf8'),'broken');
});
