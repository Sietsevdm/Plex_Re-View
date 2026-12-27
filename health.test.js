import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { Readable } from 'node:stream';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';

const window = {};
runInNewContext(readFileSync(new URL('./public/settings.js',import.meta.url),'utf8'),{window});
const helpers = { icon:() => '', esc:String, button:() => '', accountAction:() => '' };
const render = value => window.ReViewHealth(value,helpers);

// Exercise the real session, permissions, caches and health handler against
// fictional providers. No production service or browser session is required.
async function setup(t, enabled = true) {
  const dir = mkdtempSync(join(tmpdir(),'re-view-health-'));
  const env = process.env;
  t.after(() => { process.env = env; rmSync(dir,{recursive:true,force:true}); });
  process.env = {
    RE_VIEW_DATA_DIR:dir, SESSION_SECRET:'private-session',
    TAUTULLI_URL:'https://history.test', TAUTULLI_API_KEY:'private-key',
    ...(enabled && {
      PLEX_URL:'https://plex.test', SILO_URL:'https://silo.test', SILO_API_KEY:'private-monitor',
      SILO_LOGIN:'true', WATCHPATH_URL:'https://guide.test',
    }),
  };
  let handle, time = Date.now();
  const fixture = { reads:0, advance:() => { time += 60000; } };
  t.mock.method(Date,'now',() => time);
  t.mock.method(http,'createServer',fn => { handle = fn; return {listen(){}}; });
  t.mock.method(globalThis,'fetch',async input => {
    fixture.reads++;
    const {hostname,pathname,searchParams} = new URL(input);
    if (hostname === 'history.test') {
      if (searchParams.get('cmd') === 'get_metadata' && fixture.metadata) return fixture.metadata();
      const data = {
        get_users:[{user_id:7,username:'Example'}], get_server_friendly_name:'Example',
        get_history:{data:fixture.rows || [], recordsFiltered:fixture.historyError ? 1 : fixture.rows?.length || 0},
      }[searchParams.get('cmd')];
      return Response.json({response:{result:'success',data}});
    }
    if (hostname === 'guide.test') {
      if (fixture.catalogError) throw new Error('private-error');
      return Response.json([{name:'Secret franchise',id:'secret',nodes:[
        {key:'one',type:'movie',title:'Hidden title'}, {key:'two',type:'movie',title:'Sequel'},
      ]}]);
    }
    if (hostname === 'plex.test') {
      if (pathname === '/identity') return Response.json({MediaContainer:{machineIdentifier:'server'}});
      if (fixture.denied) return new Response('private-error',{status:401});
      if (pathname === '/library/sections') return Response.json({MediaContainer:{Directory:[
        {key:1,type:'movie'}, ...(fixture.partial ? [{key:2,type:'movie'}] : []),
      ]}});
      if (pathname === '/library/sections/1/all') return Response.json({MediaContainer:{
        size:1, Metadata:[{title:'Hidden title',ratingKey:1,viewCount:1}],
      }});
      throw new Error('private-error');
    }
    if (hostname === 'plex.tv') return Response.json({
      '/api/v2/pins':{id:12,code:'approve'}, '/api/v2/pins/12':{authToken:'private-login'},
      '/api/v2/user':{id:7}, '/api/v2/resources':[{clientIdentifier:'server',accessToken:'private-access'}],
    }[pathname]);
    if (hostname === 'silo.test') return Response.json({
      '/api/v2/auth/device/start':{device_code:'private-device',user_code:'12345678',expires_in:900,interval:1},
      '/api/v2/auth/device/poll':{status:'approved',tokens:{access_token:'private-login',user:{id:'28'},expires_in:300}},
      '/api/v2/profiles':{items:[{id:'family',name:'Example',has_pin:false}]},
      '/api/v2/admin/insights/people':{accounts:[],total_accounts:0},
      '/api/v2/admin/playback-history':{items:[],page:{has_more:false}},
      '/api/v2/catalog':{items:[]},
    }[pathname]);
    throw new Error('Unexpected request');
  });
  await import('./server.js?health=' + encodeURIComponent(t.name));
  fixture.client = () => {
    const cookies = new Map();
    return async (url,data,status = 200,headers = {}) => {
      const req = Object.assign(Readable.from(data ? [Buffer.from(JSON.stringify(data))] : []),{
        url,method:data?'POST':'GET',headers:{cookie:[...cookies.values()].join('; '),'content-type':'application/json',...headers},
      });
      const res = {
        setHeader(key,value){this[key]=value;},getHeader(key){return this[key];},
        writeHead(code,headers){this.code=code;this.headers=headers;},end(body){this.body=body;},
      };
      await handle(req,res);
      for (const header of [res['Set-Cookie'] || []].flat()) cookies.set(header.split('=')[0],header.split(';')[0]);
      assert.equal(res.code,status,url);
      if (url === '/api/health') {
        assert.equal(res.headers['Cache-Control'],'private, no-store');
        assert.doesNotMatch(res.body,/private-|\.test|https?:|silo:|family|Hidden title|Secret franchise|[Tt]oken/);
      }
      return JSON.parse(res.body);
    };
  };
  return fixture;
}

async function login(client) {
  await client('/api/auth/pin',{});
  await client('/api/auth/check',{});
  return client('/api/me');
}

test('both year requests use the real browser header and reject a changed session', async t => {
  const fixture = await setup(t);
  const a = fixture.client(), b = fixture.client();
  const {compareToken} = await login(a);
  await login(b);
  assert.ok(compareToken);
  const source = readFileSync(new URL('./public/live.js', import.meta.url),'utf8');
  let session = a;
  const live = runInNewContext(source + '\nlive', {
    URLSearchParams,
    async fetch(path, options) {
      const headers = Object.fromEntries(new Headers(options.headers));
      const status = session === a ? 200 : 409;
      return Response.json(await session(path, null, status, headers), {status});
    },
  });
  const load = year => live.load('home', year, 'all', compareToken);
  const first = await load(2025);
  assert.equal(first.year,2025);
  assert.equal(first.warning,undefined);
  assert.equal(first.previous,null);
  session = b;
  await assert.rejects(load(2024), {status:409});
});

test('disconnecting a linked profile during a genre lookup discards the response', async t => {
  const fixture = await setup(t);
  const a = fixture.client();
  const initial = await login(a);
  const {flowId} = await a('/api/link/silo/start',{linkToken:initial.linkToken});
  fixture.advance();
  await a('/api/auth/silo/poll',{link:true,flowId});
  const linked = await a('/api/me');
  fixture.rows = [{user_id:7,started:Date.UTC(2025,2,1)/1000,duration:5400,
    media_type:'movie',title:'Example film',rating_key:'7'}];
  const recap = await a('/api/wrapped?year=2025');
  const ref = recap.movies.top[0].artRef;
  assert.ok(ref);
  fixture.metadata = async () => {
    await a('/api/link/unlink',{linkToken:linked.linkToken});
    return Response.json({response:{data:{title:'Example film',rating_key:'7',media_type:'movie',genres:['Drama']}}});
  };
  await a('/api/genres',{refs:[ref]},409);
  assert.equal((await a('/api/me')).linked,false);
});

test('health is private to the verified session and changes with the link', async t => {
  const fixture = await setup(t);
  const a = fixture.client(), b = fixture.client();
  await a('/api/health',{},401);
  const {healthToken,linkToken} = await login(a);
  assert.ok(healthToken);
  await login(b);
  await b('/api/health',{healthToken},409);
  await a('/api/health',{healthToken,refresh:'yes'},400);
  await a('/api/health',{healthToken,user_id:'4'},400);
  await a('/api/health?provider=plex',{healthToken},400);
  const before = await a('/api/health',{healthToken});
  assert.equal(before.silo.link,'unlinked');
  assert.match(render(before),/Not linked/);
  const {flowId} = await a('/api/link/silo/start',{linkToken});
  fixture.advance();
  await a('/api/auth/silo/poll',{link:true,flowId});
  await a('/api/health',{healthToken},409);
  async function check(client) {
    return client('/api/health',{healthToken:(await client('/api/me')).healthToken});
  }
  const linked = await check(a);
  assert.equal(linked.silo.link,'linked');
  assert.equal(linked.silo.status,'library');
  assert.equal(linked.silo.history,'available');
  assert.equal(linked.silo.checkedAt,Date.now());
  const otherSession = await check(b);
  assert.equal(otherSession.silo.status,'signin');
  assert.equal(otherSession.silo.checkedAt,undefined);
  assert.match(render(otherSession),/Manage link/);
});

test('cached checks retain real timestamps across partial scans, failed refreshes and recovery', async t => {
  const fixture = await setup(t);
  const client = fixture.client();
  const {healthToken} = await login(client);
  const load = (refresh = false) => client('/api/health',{healthToken,refresh});
  const first = await load(), at = Date.now(), reads = fixture.reads;
  assert.deepEqual(first.plex,{status:'library',link:'signed-in',checkedAt:at,history:'available',historyAt:at});
  assert.deepEqual(first.watchpath,{status:'available',checkedAt:at});
  fixture.advance();
  assert.deepEqual(await load(),first);
  assert.equal(fixture.reads,reads);
  fixture.catalogError = fixture.partial = fixture.historyError = true;
  const incomplete = await load(true);
  assert.equal(incomplete.plex.status,'partial');
  assert.equal(incomplete.plex.checkedAt,at);
  assert.equal(incomplete.plex.history,'unavailable');
  assert.deepEqual(incomplete.watchpath,{status:'cached',checkedAt:at});
  assert.match(render(incomplete),/Partial.*Some watched titles.*history is unavailable/s);
  assert.match(render(incomplete),/Last successful library check/);
  assert.match(render(incomplete),/Cached/);
  fixture.denied = true;
  const denied = await load(true);
  assert.equal(denied.plex.checkedAt,at);
  assert.match(render(denied),/Reconnect Plex/);
  fixture.denied = fixture.catalogError = fixture.partial = fixture.historyError = false;
  fixture.advance();
  const recovered = await load(true);
  assert.equal(recovered.plex.checkedAt,Date.now());
  assert.equal(recovered.plex.historyAt,Date.now());
  assert.equal(recovered.watchpath.checkedAt,Date.now());
});

test('history-only installations never report a successful library or catalog check', async t => {
  const fixture = await setup(t,false);
  const client = fixture.client();
  const account = await login(client);
  const html = window.ReViewSettings(account,helpers);
  assert.match(html,/id="connection-health".*Connection health.*refresh-health.*disabled/s);
  assert.ok(!html.includes(account.healthToken));
  const info = await client('/api/health',{healthToken:account.healthToken});
  assert.deepEqual(info.plex,{link:'signed-in',status:'history',history:'available',historyAt:Date.now()});
  assert.equal(info.watchpath.status,'off');
  assert.equal(info.silo.link,'off');
  assert.match(render(info),/History only.*History checked.*Sign-in off.*Franchise guides are disabled/s);
  assert.doesNotMatch(render(info),/Last successful library check|Catalog checked/);
  assert.match(render({error:true}),/Check again.*Couldn’t check your connections/s);
});

test('a catalog outage does not masquerade as a failed login or invalidate another session on retry', async t => {
  const fixture = await setup(t);
  const a = fixture.client(), b = fixture.client();
  const tokenA = (await login(a)).healthToken, tokenB = (await login(b)).healthToken;
  const read = refresh => a('/api/health',{healthToken:tokenA,refresh});
  fixture.catalogError = true;
  const outage = await read(false);
  assert.deepEqual(outage.watchpath,{status:'unavailable'});
  assert.equal(outage.plex.status,'catalog');
  assert.equal(outage.plex.checkedAt,undefined);
  assert.doesNotMatch(render(outage),/Reconnect Plex|Sign-in needed/);
  fixture.catalogError = false;
  fixture.advance();
  const recovered = await read(true);
  assert.equal(recovered.plex.status,'library');
  fixture.advance();
  const other = await b('/api/health',{healthToken:tokenB,refresh:true});
  const cached = await read(false);
  assert.equal(cached.watchpath.checkedAt,other.watchpath.checkedAt);
  assert.equal(cached.plex.checkedAt,recovered.plex.checkedAt);
  assert.notEqual(cached.plex.checkedAt,other.plex.checkedAt);
});
