import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createSessionStore } from './session-store.js';
import { librarySessions } from './library-access.js';

const plex = {provider:'plex', id:'42'};
const silo = {provider:'silo', id:'silo:321:mine', name:'Private Viewer'};
const credentials = {key:'private-library-key', machine:'test-machine'};
const device = {account:'321', profile:'mine', access:'private-access', refresh:'private-refresh', proof:'private-proof'};

function setup(t) {
  const directory = mkdtempSync(join(tmpdir(), 're-view-store-'));
  t.after(() => rmSync(directory, {force:true, recursive:true}));
  const file = join(directory,'viewer-sessions-v1.json');
  const pairs = new Map([[plex.id,silo.id]]);
  const defaults = {directory, secret:'private-test-secret', tautulliURL:'https://history.test',
    plexURL:'https://plex.test', siloURL:'https://silo.test', links:{read:() => new Map(pairs)}, libraries:true};
  const boot = options => createSessionStore({...defaults, ...options});
  const until = Date.now() + 600000;
  const cookie = 'silo-opaque.' + until + '.browser-signature';
  const save = store => {
    store.login(cookie,silo);
    store.save(store.key(cookie),{id:silo.id, until, secondary:false, credentials:device});
    store.save(store.key(cookie),{id:plex.id, until, secondary:true, credentials, checkedAt:Date.now()});
  };
  return {boot,directory,file,cookie,until,pairs,save};
}

test('encrypted records are private, bound to one browser and contain only verified grants', t => {
  const {boot,file,cookie,save} = setup(t);
  const store = boot();
  save(store);
  const data = readFileSync(file,'utf8');
  assert.doesNotMatch(data,/opaque|signature|Private Viewer|private-|test-machine|silo:321|history\.test/);
  assert.deepEqual(Object.keys(JSON.parse(data)).sort(),['data','iv','tag']);
  if (process.platform !== 'win32') assert.equal(statSync(file).mode & 0o777, 0o600);
  const next = boot();
  assert.deepEqual(next.viewer(cookie),silo);
  assert.equal(next.viewer(cookie + '-other'),null);
  const saved = [...next.grants()];
  assert.equal(saved.length,2);
  assert.deepEqual(saved.map(([key,g]) => [key,g.credentials]),
    [[store.key(cookie),credentials],[store.key(cookie),device]]);
  assert.ok(saved[0][1].checkedAt);
  save(next);
  assert.notEqual(JSON.parse(readFileSync(file)).iv,JSON.parse(data).iv);
});

test('preload handles require the exact verified grants and stop identifying a viewer at logout or expiry', t => {
  const {boot,cookie,until,save,pairs} = setup(t);
  const memory = boot({secret:undefined});
  save(memory);
  assert.deepEqual([...memory.active()],[]);
  save(boot());
  const store = boot();
  const [{handle,ids,grants}] = [...store.active()];
  assert.deepEqual(ids,[plex.id,silo.id]);
  assert.deepEqual(grants,ids);
  assert.deepEqual(store.viewer(handle),silo);
  assert.equal(store.key(handle),store.key(cookie));
  assert.equal(store.viewer(store.key(handle)),null);
  assert.equal(store.viewer({...handle}),null);
  assert.equal(boot().viewer(handle),null);
  assert.equal(JSON.stringify(handle),JSON.stringify({until}));
  store.forget(store.key(cookie),plex.id);
  assert.deepEqual([...store.active()],[]);
  pairs.clear();
  assert.deepEqual([...store.active()].map(s=>s.grants),[[silo.id]]);
  store.logout(cookie);
  assert.equal(store.viewer(handle),null);
  assert.deepEqual([...store.active()],[]);
  const other = boot();
  save(other);
  const [job] = other.active();
  t.mock.method(Date,'now',()=>until);
  assert.equal(other.viewer(job.handle),null);
  assert.deepEqual([...other.active()],[]);
});

test('a different secret, modified ciphertext or damaged file restores no session or credentials', t => {
  const {boot,file,cookie,save} = setup(t);
  const logs = [];
  t.mock.method(console,'warn',message => logs.push(message));
  save(boot());
  const fileData = JSON.parse(readFileSync(file));
  function rejected(store) {
    assert.equal(store.viewer(cookie),null);
    assert.deepEqual([...store.grants()],[]);
  }
  rejected(boot({secret:'replacement'}));
  const bytes = Buffer.from(fileData.data,'base64');
  bytes[0] ^= 1;
  writeFileSync(file, JSON.stringify({...fileData,data:bytes.toString('base64')}));
  rejected(boot());
  writeFileSync(file,'{');
  rejected(boot());
  assert.equal(logs.length,3);
  assert.doesNotMatch(logs.join(),/private-|Private Viewer|browser-signature/);
});

test('without a stable secret sign-in works for the current process only', t => {
  const {boot,file,cookie,save} = setup(t);
  const store = boot({secret:undefined});
  save(store);
  assert.deepEqual(store.viewer(cookie),silo);
  assert.equal(existsSync(file),false);
  assert.equal(boot({secret:undefined}).viewer(cookie),null);
});

test('a service change or removed pair drops affected credentials even if the old configuration returns', t => {
  const {boot,cookie,pairs,save} = setup(t);
  for (const options of [{plexURL:'https://another.test'}, {tautulliURL:'https://new.test'}, {links:null}]) {
    save(boot());
    assert.deepEqual([...boot(options).grants()].map(([,g]) => g.id),[silo.id]);
    assert.deepEqual([...boot().grants()].map(([,g]) => g.id),[silo.id]);
  }
  save(boot());
  pairs.clear();
  assert.deepEqual([...boot().grants()].map(([,g]) => g.id),[silo.id]);
  const noCatalog = boot({libraries:false});
  assert.deepEqual(noCatalog.viewer(cookie),silo);
  assert.deepEqual([...noCatalog.grants()],[]);
  for (const siloURL of [null, 'https://other.test']) {
    save(boot());
    assert.equal(boot({siloURL}).viewer(cookie),null);
    assert.equal(boot().viewer(cookie),null);
  }
});

test('upgrading preserves shorter Silo deadlines until a new sign-in or reconnect', t => {
  const {boot} = setup(t);
  let now = Date.now();
  t.mock.method(Date,'now',() => now);
  const oldExpiry = now + 12 * 3600e3, expiry = now + 30 * 86400e3;
  const primary = 'silo-opaque.' + oldExpiry + '.signature';
  const linked = 'plex-opaque.' + expiry + '.signature';
  const store = boot();
  store.login(primary,silo);
  store.login(linked,plex);
  const grant = {id:silo.id, until:oldExpiry, secondary:true, credentials:device};
  store.save(store.key(linked),grant);
  const restored = boot();
  assert.deepEqual(restored.viewer(primary),silo);
  assert.equal([...restored.grants()][0][1].until,oldExpiry);
  now = oldExpiry;
  const expired = boot();
  assert.equal(expired.viewer(primary),null);
  assert.deepEqual(expired.viewer(linked),plex);
  assert.deepEqual([...expired.grants()],[]);
  expired.save(expired.key(linked),{...grant,until:expiry});
  assert.equal([...boot().grants()][0][1].until,expiry);
});

test('a signed pre-upgrade Plex browser can reconnect once, and stays revoked after logout', t => {
  const {boot,until} = setup(t);
  const cookie = '42-' + 'x'.repeat(32) + '.' + until + '.signature';
  const store = boot();
  assert.deepEqual(store.viewer(cookie),plex);
  store.save(store.enrol(cookie),{id:plex.id, credentials, until, secondary:false});
  const restored = boot();
  assert.equal([...restored.grants()].length,1);
  restored.logout(cookie);
  assert.equal(boot().viewer(cookie),null);
  assert.deepEqual([...boot().grants()],[]);
  assert.throws(() => boot().enrol(cookie),{status:401});
  assert.equal(boot({tautulliURL:'https://new.test'}).viewer('42.'+until+'.signature'),null);
});

test('a pending Plex lookup cannot restore access after logout, unlink or replacement', t => {
  const {boot, cookie} = setup(t);
  const store = boot();
  const readers = librarySessions({store});
  for (const action of ['unlink','replace','logout']) {
    store.login(cookie,silo);
    let resolve;
    readers.attach(cookie,plex.id,{onCredentials:cb => { resolve = cb; }},true);
    if (action === 'unlink') {
      store.unlink(plex.id,silo.id);
      readers.unlink(plex.id,silo.id);
    } else if (action === 'replace') readers.attach(cookie,plex.id,{},true);
    else {
      store.logout(cookie);
      readers.drop(cookie);
    }
    resolve(credentials);
    assert.deepEqual([...boot().grants()],[]);
  }
});

test('failed writes warn without exposing secrets and never report a successful durable logout', t => {
  const {boot,directory,cookie} = setup(t);
  const logs = [];
  t.mock.method(console,'warn',message => logs.push(message));
  // A file in place of the directory also fails for users with elevated permissions.
  const path = join(directory,'obstruction');
  const unwritable = boot({directory:path});
  writeFileSync(path,'');
  unwritable.login(cookie,silo);
  assert.deepEqual(unwritable.viewer(cookie),silo);
  assert.throws(() => unwritable.logout(cookie),{status:503});
  assert.equal(unwritable.viewer(cookie),null);
  assert.equal(logs.length,1);
  assert.doesNotMatch(logs.join(),/private-|Private Viewer|browser-signature/);
});
