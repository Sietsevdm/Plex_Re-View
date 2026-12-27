import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const script = readFileSync(new URL('./public/live.js', import.meta.url), 'utf8');

// Run the same classic script as the browser with isolated storage and no network.
function browser(reply) {
  const calls = [], storage = new Map();
  const location = { origin: 'https://review.example', pathname: '/', hash: '#admin' };
  const live = runInNewContext(script + '\nlive', {
    location, URLSearchParams,
    sessionStorage: {
      getItem: key => storage.get(key),
      setItem: (key, value) => storage.set(key, value),
      removeItem: key => storage.delete(key),
    },
    setTimeout: fn => fn(),
    fetch(path, options) {
      calls.push(options.method + ' ' + path);
      return reply(path, options);
    },
  });
  return { live, calls, storage, location };
}

test('Plex sign-in redirects home and waits for PIN confirmation before loading the viewer', async () => {
  const viewer = { id: '12', years: [2026, 2025] };
  const replies = [{ clientId: 'test', code: 'A+B' }, { pending: true }, { ok: true }, viewer];
  const { live, storage, calls, location } = browser(() => Response.json(replies.shift()));
  await live.signIn();
  const redirect = new URL(location.href);
  assert.equal(redirect.origin + redirect.pathname, 'https://app.plex.tv/auth');
  assert.deepEqual(Object.fromEntries(new URLSearchParams(redirect.hash.slice(2))), {
    clientID: 'test', code: 'A+B', forwardUrl: 'https://review.example/', 'context[device][product]': 'Re-View',
  });
  assert.equal(storage.get('rvLogin'), '1');
  assert.deepEqual(await live.connect(), viewer);
  assert.equal(storage.has('rvLogin'), false);
  assert.deepEqual(calls, ['POST /api/auth/pin', 'POST /api/auth/check', 'POST /api/auth/check', 'GET /api/me']);
});

test('Plex timeout clears the pending login, allowing the next visit to check the session', async () => {
  const { live, storage, calls } = browser(path => path === '/api/me'
    ? new Response(null, { status: 401 }) : Response.json({ pending: true }));
  storage.set('rvLogin', '1');
  await assert.rejects(live.connect(), /timed out/);
  assert.equal(calls.filter(call=>call==='POST /api/auth/check').length, 40);
  assert.equal(await live.connect(), null);
  assert.equal(calls.at(-1), 'GET /api/me');
});

test('only the server can enable Silo sign-in, even before a session exists', async () => {
  const replies=[
    Response.json({siloLoginEnabled:true},{status:401}),
    Response.json({id:'silo:99:a',siloEnabled:true,siloLoginEnabled:true}),
    Response.json({id:'1',siloEnabled:true,siloLoginEnabled:false}),
    Response.json({siloLoginEnabled:false},{status:401}),
  ];
  const {live}=browser(()=>replies.shift());
  assert.equal(live.siloEnabled,false);
  assert.equal(await live.connect(),null);
  assert.equal(live.siloEnabled,true);
  assert.equal((await live.connect()).id,'silo:99:a');
  assert.equal(live.siloEnabled,true);
  assert.equal((await live.connect()).id,'1');
  assert.equal(live.siloEnabled,false);
  assert.equal(await live.connect(),null);
  assert.equal(live.siloEnabled,false);
});

test('Silo device requests use JSON POSTs and never put a profile PIN in URLs or storage', async () => {
  const select={id:'silo:9:default',pin:'0007'};
  const controller=new AbortController();
  const {live,calls,storage}=browser((path,options)=>{
    assert.equal(options.headers['Content-Type'],'application/json');
    assert.deepEqual(JSON.parse(options.body),path.endsWith('/select')?select:{});
    if(!path.endsWith('/cancel')) assert.equal(options.signal,controller.signal);
    return Response.json({status:'pending'});
  });
  await live.startSilo(controller.signal);
  await live.pollSilo(controller.signal);
  await live.selectSilo(select,controller.signal);
  await live.cancelSilo();
  assert.deepEqual(calls,['start','poll','select','cancel'].map(name=>'POST /api/auth/silo/'+name));
  assert.equal(storage.size,0);
});

test('permission errors retain the server status and message', async () => {
  const { live, storage } = browser(() => Response.json({ error: 'Access denied' }, { status: 403 }));
  storage.set('rvLogin', '1');
  await assert.rejects(live.connect(), { status: 403, message: 'Access denied' });
  assert.equal(storage.has('rvLogin'), false);
  await assert.rejects(live.load('admin', 2025), { status: 403, message: 'Access denied' });
});

test('server filters stay in the query, profile mutations use JSON and links always span both servers', async () => {
  const change={plexId:'5',siloId:'silo:2:home',link:true};
  const {live,calls}=browser((path,options)=>{
    if(options.method==='POST'){
      assert.equal(options.headers['Content-Type'],'application/json');
      assert.deepEqual(JSON.parse(options.body),change);
    }
    return Response.json({ok:true});
  });
  await live.load('user',2026,change.siloId,'silo');
  await live.load('data',null,undefined,'plex');
  await live.load('links',2025,'5','all');
  await live.setLink(2025,change);
  assert.deepEqual(calls,[
    'GET /api/wrapped?year=2026&server=silo&user=silo%3A2%3Ahome', 'GET /api/data?server=plex',
    'GET /api/admin/links?year=2025', 'POST /api/admin/links?year=2025',
  ]);
});

test('only the individual viewer route sends a user parameter', async () => {
  const { live, calls } = browser(() => Response.json({ ok: true }));
  assert.deepEqual(await live.load('home', 2026, '7'), { ok: true });
  await live.load('user', 2025, '7&year=2026');
  await live.load('leaderboard', 2025);
  await live.load('data', null);
  await live.load('data', 2024, '7');
  await live.load('admin', 2026);
  await live.refresh();
  await live.signOut();
  assert.deepEqual(calls, [
    'GET /api/wrapped?year=2026', 'GET /api/wrapped?year=2025&user=7%26year%3D2026',
    'GET /api/leaderboard?year=2025', 'GET /api/data', 'GET /api/data?year=2024', 'GET /api/admin?year=2026',
    'POST /api/admin/refresh', 'POST /api/logout',
  ]);
});
