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

test('playback can finish saving on page exit and both write routes keep session proofs out of URLs', async () => {
  const sent=[];
  const {live,calls}=browser((path,options)=>{
    sent.push(options);
    return Response.json({ok:true});
  });
  const patch={spoilers:true,resume:{chapter:'busiest-month',cut:false}};
  const prices={currency:'EUR',ticket:15,popcorn:4,drink:2.5};
  await live.savePlayback(2024,'silo',patch,'session');
  await live.savePlayback(2025,undefined,{collapsed:false},'session');
  await live.savePrices(prices,'admin');
  assert.deepEqual(calls,['POST /api/playback','POST /api/playback','POST /api/admin/prices']);
  assert.deepEqual(sent.map(s=>JSON.parse(s.body)),[
    {year:2024,scope:'silo',patch,healthToken:'session'},
    {year:2025,patch:{collapsed:false},healthToken:'session'},
    {prices,healthToken:'admin'},
  ]);
  assert.equal(sent[0].keepalive,true);
  assert.equal(sent[1].keepalive,true);
  assert.ok(sent.every(s=>s.headers['Content-Type']==='application/json' && s.cache==='no-store'));
});

test('the opening screen sends choices only to Re-View when starting primary sign-in', async () => {
  const sent=[];
  const {live,location}=browser((path,options)=>{
    sent.push([path,JSON.parse(options.body)]);
    return Response.json({code:'abc',clientId:'client',flowId:'link'});
  });
  await live.signIn(false);
  assert.doesNotMatch(location.href,/spoilers/);
  await live.startSilo(null,true);
  await live.signIn();
  await live.startSilo();
  await live.linkPlex('proof');
  await live.linkSilo('proof');
  assert.deepEqual(sent,[
    ['/api/auth/pin',{spoilers:false}],['/api/auth/silo/start',{spoilers:true}],
    ['/api/auth/pin',{}],['/api/auth/silo/start',{}],
    ['/api/link/plex/start',{linkToken:'proof'}],['/api/link/silo/start',{linkToken:'proof'}]
  ]);
});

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

test('every successful primary Plex login offers a choice, including after the first invite was consumed', async () => {
  const viewer = { id:'12', provider:'plex', linked:false };
  for(const result of [{ok:true,offerLink:true},{ok:true}]){
    const {live,storage}=browser(path=>Response.json(path==='/api/me'?viewer:result));
    storage.set('rvLogin','1');
    assert.deepEqual({...await live.connect()},{...viewer,offerLink:true});
    assert.equal(storage.size,0);
    assert.deepEqual(await live.connect(),viewer);
  }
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

test('Plex linking binds the callback to its originating tab and always reloads the signed-in Silo viewer', async () => {
  const viewer={id:'2',provider:'silo',isAdmin:false,linked:true};
  const linkToken='own-session';
  const bodies=[];
  const replies=[{clientId:'client',code:'temporary',flowId:'plex-flow'}, {pending:true}, {ok:true,linked:true}, viewer];
  const {live,storage,location,calls}=browser((path,options)=>{
    if(options.method==='POST'){
      assert.equal(options.headers['Content-Type'],'application/json');
      bodies.push(JSON.parse(options.body));
    }
    return Response.json(replies.shift());
  });
  await live.linkPlex(linkToken);
  const redirect=new URL(location.href);
  assert.equal(new URLSearchParams(redirect.hash.slice(2)).get('context[device][product]'),'Re-View (link to Silo)');
  assert.doesNotMatch(location.href,/own-session|plex-flow/);
  assert.equal(storage.get('rvLogin'),'link:plex-flow');
  location.hash='';
  assert.deepEqual({...await live.connect()},{...viewer,linkComplete:true});
  assert.equal(storage.size,0);
  assert.deepEqual(calls,['POST /api/link/plex/start','POST /api/auth/check','POST /api/auth/check','GET /api/me']);
  assert.deepEqual(bodies,[{linkToken},{link:true,flowId:'plex-flow'},{link:true,flowId:'plex-flow'}]);
});

test('reconnecting the primary Plex library uses a bound approval and preserves the existing login',async()=>{
  const viewer={id:'2',provider:'plex',linked:true};
  const replies=[{clientId:'client',code:'temporary',flowId:'library-flow'}, {ok:true,reconnected:true}, viewer];
  const {live,storage,location,calls}=browser(()=>Response.json(replies.shift()));
  await live.reconnectPlex('own-session');
  assert.doesNotMatch(location.href,/own-session|library-flow/);
  assert.equal(storage.get('rvLogin'),'link:library-flow');
  location.hash='';
  assert.deepEqual({...await live.connect()},{...viewer,reconnected:true});
  assert.deepEqual(calls,['POST /api/library/plex/start','POST /api/auth/check','GET /api/me']);
});

test('returning from a failed or abandoned Plex link never starts a regular Plex sign-in', async () => {
  const viewer={id:'silo:22:house',provider:'silo',linked:false};
  for(const hash of ['','#accounts']){
    const {live,storage,location,calls}=browser(path=>path==='/api/me'?Response.json(viewer):
      Response.json({error:'Link expired.'},{status:410}));
    storage.set('rvLogin','link:old-flow');
    location.hash=hash;
    const profile=await live.connect();
    assert.equal(profile.provider,'silo');
    assert.equal(profile.linked,false);
    assert.equal(storage.size,0);
    if(hash){
      assert.deepEqual(calls,['GET /api/me']);
    }else{
      assert.deepEqual(calls,['POST /api/auth/check','GET /api/me']);
      assert.equal(profile.linkError,'Link expired.');
    }
  }
});

test('a link callback cannot silently replace a lost Silo session with a Plex session', async () => {
  const {live,calls,storage}=browser(()=>Response.json({error:'Sign in again.'},{status:401}));
  storage.set('rvLogin','link:old-flow');
  await assert.rejects(live.connect(),{status:401});
  assert.equal(storage.size,0);
  assert.deepEqual(calls,['POST /api/auth/check','GET /api/me']);
});

test('Plex linking requires an approval reference and never falls back to regular login',async()=>{
  const {live,storage,location,calls}=browser(()=>Response.json({clientId:'client',code:'temporary'}));
  await assert.rejects(live.linkPlex('own-session'),/Start a new Plex link request/);
  assert.equal(location.href,undefined);
  assert.equal(storage.size,0);
  assert.deepEqual(calls,['POST /api/link/plex/start']);
});

test('Silo linking and unlinking send no directory or account IDs, only a session token and the verified household selection',async()=>{
  const linkToken='own-session',flowId='silo-flow',data=[];
  const {live,storage,calls}=browser((path,options)=>{
    assert.equal(options.headers['Content-Type'],'application/json');
    data.push(JSON.parse(options.body));
    return Response.json({ok:true});
  });
  const {signal}=new AbortController();
  await live.linkSilo(linkToken,signal);
  await live.pollSilo(signal,flowId);
  await live.selectSilo({id:'mine',pin:'0001'},signal,flowId);
  await live.cancelSilo(flowId);
  await live.unlink(linkToken);
  assert.deepEqual(data,[{linkToken},{link:true,flowId},{id:'mine',pin:'0001',link:true,flowId},{link:true,flowId},{linkToken}]);
  assert.deepEqual(calls,['POST /api/link/silo/start','POST /api/auth/silo/poll','POST /api/auth/silo/select',
    'POST /api/auth/silo/cancel','POST /api/link/unlink']);
  assert.equal(storage.size,0);
});

test('all private history requests use the same session proof without tokens in URLs', async () => {
  const {live,calls}=browser((path,options)=>{
    assert.equal(options.headers['X-Review-Viewer'],'my-session');
    assert.equal(options.cache,'no-store');
    return Response.json({});
  });
  await live.load('home',2026,'plex',undefined,'my-session');
  await live.onThisDay('plex','my-session');
  await live.archive('all','my-session');
  await live.archive(undefined,'my-session');
  await live.titleHistory('opaque','my-session');
  await live.titleHistory('opaque','my-session',25);
  await live.retrospective(2016,'silo','my-session');
  await live.recommendations(2026,'plex','my-session');
  assert.deepEqual(calls,[
    'GET /api/wrapped?year=2026&server=plex','GET /api/on-this-day?scope=plex',
    'GET /api/archive?scope=all','GET /api/archive',
    'GET /api/title-history?ref=opaque&offset=0','GET /api/title-history?ref=opaque&offset=25',
    'GET /api/retrospective?year=2016&scope=silo','GET /api/recommendations?year=2026&scope=plex',
  ]);
});

test('only the signed-in viewer can load a recap and server filters remain available', async () => {
  const { live, calls } = browser(() => Response.json({ ok: true }));
  assert.deepEqual(await live.load('home', 2026), { ok: true });
  await live.load('home',2026,'silo');
  await live.load('leaderboard', 2025);
  await live.load('data', null);
  await live.load('data', 2024, 'plex');
  await live.load('admin', 2026);
  await assert.rejects(live.load('user',2026),/Unknown Re-View page/);
  await assert.rejects(live.load('links',2026),/Unknown Re-View page/);
  await live.refresh();
  await live.signOut();
  assert.deepEqual(calls, [
    'GET /api/wrapped?year=2026', 'GET /api/wrapped?year=2026&server=silo',
    'GET /api/leaderboard?year=2025', 'GET /api/data', 'GET /api/data?year=2024&server=plex', 'GET /api/admin?year=2026',
    'POST /api/admin/refresh', 'POST /api/logout',
  ]);
});
