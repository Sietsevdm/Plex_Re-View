import test from 'node:test';
import assert from 'node:assert/strict';
import { plexAccess, restorePlexAccess, siloAccess } from './library-access.js';

const signal = () => new AbortController().signal;
const plex = 'https://plex.test/base/';
const silo = 'https://silo.test';
const credentials = { account:'8', profile:'home', proof:'verified', access:'old', refresh:'renewal' };
const profiles = () => Response.json({items:[{id:'home',has_pin:true}]});
const identity = machineIdentifier => Response.json({MediaContainer:{machineIdentifier}});

test('Plex publishes only the matched server grant, before or after discovery completes', async t => {
  const saved = [], calls = [];
  let resource = 'library-key';
  t.mock.method(globalThis,'fetch',async (url,{headers}) => {
    calls.push([url,headers['X-Plex-Token']]);
    if (url.startsWith('https://plex.tv/')) return Response.json([
      {clientIdentifier:'another',accessToken:'other-key'},
      {clientIdentifier:'home',accessToken:resource,connections:[{uri:'https://other.test'}]},
    ]);
    return url.endsWith('/identity') ? identity('home') : Response.json({});
  });
  const first = plexAccess(plex,{},'approval');
  first.onCredentials(value => { saved.push({...value}); value.key = 'changed'; });
  const get = await first.open(signal());
  await get('/library/sections');
  await first.open(signal());
  assert.deepEqual(saved,[{key:'library-key',machine:'home'}]);
  assert.deepEqual(calls,[
    [plex+'identity',undefined],['https://plex.tv/api/v2/resources?includeHttps=1','approval'],
    [plex+'library/sections','library-key'],
  ]);
  resource = 'owner';
  const late = plexAccess(plex,{},'owner');
  await late.open(signal());
  late.onCredentials(value => saved.push(value));
  assert.deepEqual(saved[1],{key:'owner',machine:'home'});
  resource = undefined;
  const missing = plexAccess(plex,{},'approval');
  missing.onCredentials(value => saved.push(value));
  await assert.rejects(missing.open(signal()),{issue:'server'});
  assert.equal(saved.length,2);
});

test('restored Plex checks the local identity without secrets, retries outages and fails closed on a replacement server', async t => {
  const calls = [];
  const replies = [503,401,'different','home','different'];
  t.mock.method(globalThis,'fetch',async (url,options) => {
    assert.equal(options.redirect,'error');
    const {headers} = options;
    calls.push([url,headers['X-Plex-Token']]);
    if (url === plex+'identity') {
      assert.deepEqual(headers,{Accept:'application/json','X-Plex-Product':'Re-View'});
      const next = replies.shift();
      return typeof next === 'string' ? identity(next) : new Response(null,{status:next});
    }
    return Response.json({ok:true});
  });
  const reader = restorePlexAccess(plex,{
    'X-Plex-Product':'Re-View','x-plex-token':'wrong',Authorization:'wrong',Cookie:'wrong',
  },{key:'library-key',machine:'home'});
  for (const issue of ['discovery','signin','server']) await assert.rejects(reader.open(signal()),{issue});
  const get = await reader.open(signal());
  assert.ok((await get('/library/sections')).ok);
  await assert.rejects(reader.open(signal()),{issue:'server'});
  assert.deepEqual(calls.filter(([url]) => url !== plex+'identity'),[[plex+'library/sections','library-key']]);
  assert.equal(calls.length,6);
});

test('Silo publishes the approved credentials immediately and a single update for concurrent renewals', async t => {
  let rotations = 0;
  const saved = [];
  t.mock.method(globalThis,'fetch',async (url,{headers}) => {
    if (url.endsWith('/profiles')) return profiles();
    if (url.endsWith('/auth/refresh')) {
      rotations++;
      return Response.json({access_token:'fresh',refresh_token:'new',user:{id:'8'}});
    }
    assert.equal(headers['X-Profile-Id'],'home');
    assert.equal(headers['X-Profile-Token'],'verified');
    return headers.Authorization === 'Bearer fresh' ? Response.json({ok:true}) : new Response(null,{status:401});
  });
  const reader = siloAccess(silo,credentials);
  reader.onCredentials(value => saved.push(value));
  assert.deepEqual(saved,[credentials]);
  const get = await reader.open(signal());
  const requests = await Promise.all([get('/catalog'),get('/catalog')]);
  assert.ok(requests.every(result => result.ok));
  assert.equal(rotations,1);
  assert.deepEqual(saved,[credentials,{...credentials,access:'fresh',refresh:'new'}]);
});

test('Silo never publishes a rejected renewal or a changed account or profile', async t => {
  for (const result of [{user:{id:'9'}},{profile_id:'other'},{temporary:true},{user:{password_change_required:true}},null]) {
    const saved = [];
    const mock = t.mock.method(globalThis,'fetch',async url => {
      if (!url.endsWith('/auth/refresh')) return new Response(null,{status:401});
      return result ? Response.json({access_token:'changed',...result}) : new Response(null,{status:403});
    });
    const reader = siloAccess(silo,credentials);
    reader.onCredentials(value => saved.push(value));
    await assert.rejects(reader.open(signal()),{code:result ? 401 : 403});
    assert.deepEqual(saved,[credentials]);
    assert.equal(mock.mock.callCount(),2);
    mock.mock.restore();
  }
});

test('closing a Silo reader while it renews cannot republish access or retry the pending request', async t => {
  let release, started, loggedOut;
  const saved = [];
  const renewing = new Promise(resolve => { started = resolve; });
  t.mock.method(globalThis,'fetch',async (url,{headers}) => {
    if (url.endsWith('/auth/refresh')) return new Promise(resolve => {
      release = () => resolve(Response.json({access_token:'fresh',user:{id:'8'}}));
      started();
    });
    if (url.endsWith('/auth/logout')) {
      loggedOut = headers.Authorization;
      return new Response(null,{status:204});
    }
    return new Response(null,{status:401});
  });
  const reader = siloAccess(silo,credentials);
  reader.onCredentials(value => saved.push(value));
  const request = reader.open(signal());
  await renewing;
  const closing = reader.close();
  release();
  await Promise.all([assert.rejects(request,{code:401}),closing]);
  assert.deepEqual(saved,[credentials]);
  assert.equal(loggedOut,'Bearer fresh');
  await assert.rejects(reader.open(signal()),{code:401});
});
