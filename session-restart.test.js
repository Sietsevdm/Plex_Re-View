import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { Readable } from 'node:stream';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const hour = 3600e3;
const thirtyDays = 30 * 24 * hour;
let boot = 0;

// Each import starts a fresh HTTP handler with the same data volume and
// configuration. Only the fictional providers and browser cookies live on.
async function setup(t, { watchpath = true, protectedProfile = false, history = [] } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 're-view-restart-'));
  const original = process.env;
  t.after(() => { process.env = original; rmSync(dir, {recursive:true, force:true}); });
  process.env = {
    RE_VIEW_DATA_DIR:dir, SESSION_SECRET:'test-only-persistent-session-secret',
    TAUTULLI_URL:'https://history.test', TAUTULLI_API_KEY:'fake-history',
    PLEX_URL:'https://plex.test', SILO_URL:'https://silo.test', SILO_API_KEY:'fake-monitor',
    SILO_LOGIN:'true', ...(watchpath && { WATCHPATH_URL:'https://guide.test' }),
  };
  let handler, start, now = Date.now(), generation = 0, verifications = 0;
  const access = new Set(), refresh = new Set(), rotations = [];
  function issue() {
    const n = ++generation;
    access.add('Bearer fake-access-' + n);
    refresh.add('fake-refresh-' + n);
    return {access_token:'fake-access-' + n, refresh_token:'fake-refresh-' + n,
      expires_in:300, user:{id:'28'}};
  }
  const denied = () => new Response(null, {status:401});
  t.mock.method(Date, 'now', () => now);
  t.mock.method(http, 'createServer', fn => {handler = fn; return {listen(port,host,ready){start=ready;}};});
  t.mock.method(globalThis, 'fetch', async (input, options = {}) => {
    const {hostname, pathname, searchParams} = new URL(input);
    const headers = new Headers(options.headers);
    if (hostname === 'history.test') {
      const rows = searchParams.get('user_id')==='7' ? history : [];
      const data = {
        get_users:[{user_id:7, username:'Plex owner', is_admin:1}],
        get_server_friendly_name:'Cinema', get_history:{data:rows, recordsFiltered:rows.length},
      }[searchParams.get('cmd')];
      return Response.json({response:{result:'success',data}});
    }
    if (hostname === 'guide.test') return Response.json([{id:'guide', name:'Film series', nodes:[
      {key:'one',type:'movie',title:'Film'}, {key:'two',type:'movie',title:'Sequel'},
    ]}]);
    if (hostname === 'plex.tv') return Response.json({
      '/api/v2/pins':{id:12, code:'approve'}, '/api/v2/pins/12':{authToken:'fake-account'},
      '/api/v2/user':{id:7}, '/api/v2/resources':[{clientIdentifier:'local',accessToken:'fake-library'}],
    }[pathname]);
    if (hostname === 'plex.test') {
      if (pathname === '/identity') return Response.json({MediaContainer:{machineIdentifier:'local'}});
      if (headers.get('x-plex-token') !== 'fake-library') return denied();
      if (pathname === '/library/sections') return Response.json({MediaContainer:{Directory:[]}});
    }
    if (hostname === 'silo.test') {
      const bearer = headers.get('authorization');
      if (pathname === '/api/v2/admin/insights/people') return Response.json({total_accounts:1,
        accounts:[{user_id:'28',profiles:[{profile_id:'home',profile_name:'Silo viewer'}]}]});
      if (pathname === '/api/v2/admin/playback-history') return Response.json({items:[],page:{has_more:false}});
      if (pathname === '/api/v2/auth/device/start') return Response.json({
        device_code:'fake-device', user_code:'12345678', expires_in:900, interval:1,
      });
      if (pathname === '/api/v2/auth/device/poll') return Response.json({status:'approved',tokens:issue()});
      if (pathname === '/api/v2/auth/refresh') {
        const key = JSON.parse(options.body).refresh_token;
        if (!refresh.delete(key)) return denied(); // each refresh token works once
        rotations.push(key);
        return Response.json(issue());
      }
      if (pathname === '/api/v2/auth/logout') {
        access.delete(bearer);
        return new Response(null,{status:204});
      }
      if (!access.has(bearer)) return denied();
      if (pathname === '/api/v2/profiles') return Response.json({
        items:[{id:'home', name:'Silo viewer', has_pin:protectedProfile}],
      });
      if (pathname === '/api/v2/profiles/home/verify-pin') {
        verifications++;
        if (JSON.parse(options.body).pin !== '1234') return denied();
        return Response.json({valid:true, profile_token:'fake-proof'});
      }
      if (pathname === '/api/v2/catalog') {
        if (headers.get('x-profile-id') !== 'home' ||
            (protectedProfile && headers.get('x-profile-token') !== 'fake-proof')) return denied();
        return Response.json({items:[]});
      }
    }
    throw new Error('Unexpected provider request');
  });
  async function restart() {
    await import('./server.js?restart=' + ++boot);
  }
  function browser(saved) {
    const cookies = new Map(saved);
    async function request(url, data, status = 200) {
      const req = Object.assign(Readable.from(data ? [Buffer.from(JSON.stringify(data))] : []), {
        url, method:data ? 'POST' : 'GET',
        headers:{cookie:[...cookies.values()].join('; '),'content-type':'application/json'},
      });
      const res = {
        setHeader(key,value){this[key]=value;}, getHeader(key){return this[key];},
        writeHead(code){this.code=code;}, end(body){this.body=body;},
      };
      await handler(req,res);
      for (const header of [res['Set-Cookie'] || []].flat()) {
        if (header.startsWith('rv=') && !header.startsWith('rv=;'))
          assert.match(header,/; Max-Age=2592000(?:;|$)/, '30-day browser cookie');
        cookies.set(header.split('=')[0],header.split(';')[0]);
      }
      assert.equal(res.code,status,url);
      assert.doesNotMatch(res.body + [...cookies.values()].join(';'),/fake-/);
      return JSON.parse(res.body);
    }
    request.snapshot = () => browser(cookies);
    request.plex = async linkToken => {
      const {flowId} = linkToken ? await request('/api/link/plex/start',{linkToken}) : await request('/api/auth/pin',{});
      await request('/api/auth/check',linkToken ? {link:true,flowId} : {});
      return request('/api/me');
    };
    request.silo = async linkToken => {
      const {flowId} = linkToken ? await request('/api/link/silo/start',{linkToken}) : await request('/api/auth/silo/start',{});
      now += 1000;
      const approval = linkToken ? {link:true,flowId} : {};
      let result = await request('/api/auth/silo/poll',approval);
      if (protectedProfile) {
        assert.equal(result.status,'profiles');
        result = await request('/api/auth/silo/select',{...approval,id:'home',pin:'1234'});
      }
      assert.equal(result.status,'ok');
      return request('/api/me');
    };
    request.health = async () => {
      const {healthToken} = await request('/api/me');
      return request('/api/health',{healthToken,refresh:true});
    };
    return request;
  }
  await restart();
  return {restart,start:()=>start(),browser,rotations,advance:ms=>{ now += ms; },expireAccess:()=>access.clear(),
    get pinChecks() { return verifications; }};
}

test('startup warms the current collection trophy for the verified browser before its first recap',async t=>{
  t.mock.timers.enable({apis:['setTimeout','setInterval']});
  t.mock.method(console,'log',()=>{});
  const year=new Date().getFullYear(), jan=new Date(year,0,1).getTime()/1000;
  const history=['Film','Sequel'].map((title,i)=>({
    title,user_id:7,media_type:'movie',started:jan+i*3600,play_duration:3600,percent_complete:95,
  }));
  const f=await setup(t,{history,protectedProfile:true}), owner=f.browser(), other=f.browser();
  await owner.silo((await owner.plex()).linkToken);
  await other.plex();
  f.expireAccess();
  f.advance(3*hour);
  await f.restart();
  f.start();
  await new Promise(resolve=>setImmediate(resolve));
  t.mock.timers.tick(5000);
  await new Promise(resolve=>setImmediate(resolve));
  const url='/api/wrapped?year='+year;
  const {watchpath}=await owner(url);
  assert.deepEqual(watchpath.sources,{plex:'library',silo:'library'});
  assert.deepEqual(watchpath.completed.map(p=>[p.id,p.day]),[['guide',year+'-01-01']]);
  assert.equal(f.rotations.length,1);
  assert.equal(f.pinChecks,1);
  assert.equal((await other(url)).watchpath.loading,true);
});

async function check(client, plex, silo) {
  const result = await client.health();
  assert.equal(result.plex.status,plex,'Plex library');
  assert.equal(result.silo.status,silo,'Silo library');
  for (const source of [result.plex,result.silo]) {
    assert.equal(source.history,'available');
    if (source.status === 'library') assert.equal(source.checkedAt,Date.now());
  }
  return result;
}

for (const primary of ['plex','silo']) {
  const secondary = primary === 'plex' ? 'silo' : 'plex';
  test(primary + ' primary restores only the libraries verified in this browser', async t => {
    const f = await setup(t);
    const owner = f.browser(), other = f.browser(), signedOut = f.browser();
    const login = await owner[primary]();
    await owner[secondary](login.linkToken);
    await check(owner,'library','library');
    await other[primary]();
    await f.restart();
    const me = await owner('/api/me');
    assert.equal(me.provider,primary);
    assert.equal(me.id,'7');
    assert.equal(me.name,primary === 'plex' ? 'Plex owner' : 'Silo viewer');
    assert.equal(me.linked,true);
    assert.equal(me.isAdmin,primary === 'plex');
    if (primary === 'silo') await owner('/api/admin?year=2025',null,403);
    const restored = await check(owner,'library','library');
    assert.equal(restored[primary].link,'signed-in');
    assert.equal(restored[secondary].link,'linked');
    const independent = await other.health();
    assert.equal(independent[primary].status,'library');
    assert.equal(independent[secondary].status,'signin');
    await other('/api/health',{healthToken:me.healthToken},409);
    await signedOut('/api/me',null,401);
  });

  test(primary + ' logout persists without ending another browser session', async t => {
    const f = await setup(t), a = f.browser(), b = f.browser();
    await a[secondary]((await a[primary]()).linkToken);
    await b[primary]();
    const previouslySignedIn = a.snapshot();
    await f.restart();
    await a('/api/logout',{});
    await f.restart();
    await a('/api/me',null,401);
    await previouslySignedIn('/api/me',null,401);
    const independent = await b.health();
    assert.equal(independent[primary].status,'library');
    assert.equal(independent[secondary].status,'signin');
  });
}

test('a renewed Silo library grant uses the rotated refresh token on the next boot', async t => {
  const f = await setup(t,{protectedProfile:true}), client = f.browser();
  await client.silo((await client.plex()).linkToken);
  await check(client,'library','library');
  for (let i=0; i<2; i++) {
    f.advance(301000);
    f.expireAccess();
    await f.restart();
    await check(client,'library','library');
  }
  assert.deepEqual(f.rotations,['fake-refresh-1','fake-refresh-2']);
  assert.equal(f.pinChecks,1,'rotating a grant never resubmits the profile PIN');
});

test('unlink revokes dormant secondary grants even after a different browser links the same pair again', async t => {
  const f = await setup(t), a = f.browser(), b = f.browser(), c = f.browser();
  await a.silo((await a.plex()).linkToken);
  await b.plex((await b.silo()).linkToken);
  await check(a,'library','library');
  await check(b,'library','library');
  await f.restart();
  await b('/api/link/unlink',{linkToken:(await b('/api/me')).linkToken});
  await f.restart();
  assert.equal((await b('/api/me')).id,'silo:28:home');
  await c.silo((await c.plex()).linkToken);
  await f.restart();
  await check(a,'library','signin');
  await check(b,'signin','library');
  await check(c,'library','library');
});

test('Silo sign-in without Watchpath lasts 30 days and a restart never extends it', async t => {
  const f = await setup(t,{watchpath:false}), client = f.browser();
  await client.silo();
  f.advance(thirtyDays-1000);
  await f.restart();
  const me = await client('/api/me');
  assert.equal(me.provider,'silo');
  assert.equal(me.id,'silo:28:home');
  assert.equal(me.isAdmin,false);
  const health = await client.health();
  assert.equal(health.watchpath.status,'off');
  assert.equal(health.silo.status,'history');
  f.advance(1000);
  await f.restart();
  await client('/api/me',null,401);
});

for (const primary of ['plex','silo']) {
  test(primary + ' sign-in keeps both libraries past 12 hours and expires exactly at 30 days', async t => {
    const f = await setup(t,{protectedProfile:true}), client = f.browser();
    const {linkToken} = await client[primary]();
    const expires = Date.now() + thirtyDays;
    f.advance(2*hour);
    await client[primary === 'plex' ? 'silo' : 'plex'](linkToken);
    await check(client,'library','library');
    // Neither linking later nor renewing Silo tokens resets the browser deadline.
    for (const time of [Date.now()+12*hour, expires-1000]) {
      f.advance(time-Date.now());
      f.expireAccess();
      await f.restart();
      await check(client,'library','library');
    }
    assert.deepEqual(f.rotations,['fake-refresh-1','fake-refresh-2']);
    assert.equal(f.pinChecks,1);
    f.advance(1000);
    await f.restart();
    await client('/api/me',null,401);
  });
}
