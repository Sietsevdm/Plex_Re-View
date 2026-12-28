// Production routes with fictional, offline upstreams and real session checks.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';

const siloId = 'silo:37:default';
const link = { link: true };
const old = '/api/admin/links?year=2024';
const story = '/api/wrapped?year=2024';
const linkSilo = '/api/link/silo/start', linkPlex = '/api/link/plex/start', unlink = '/api/link/unlink';
const poll = '/api/auth/silo/poll', select = '/api/auth/silo/select', check = '/api/auth/check';
const me = '/api/me', admin = '/api/admin?year=2024';
const settings = '/api/settings', rankings = '/api/leaderboard?year=2024', dataPage = '/api/data?year=2024';
const defaults = { displayName: '', anonymous: false, tasteTwin: true };
async function updateSettings(viewer, changes) {
  const account = await viewer(me);
  return viewer(settings, { settingsToken: account.settingsToken, ...account.settings, ...changes });
}

async function setup(t, { offline = false, login = true, guide = false, tmdb = false } = {}) {
  const plexUsers = [{ user_id: 1, username: 'Owner', is_admin: 1 }, { user_id: 2, username: 'Same' }];
  const upstream = {
    plex: 2, silo: '37', pending: false, profiles: [{ id: 'default', name: 'Same', has_pin: false }],
  };
  let time = Date.now(), nextPin = 0;
  const advance = (ms = 2000) => { time += ms; };
  t.mock.method(Date, 'now', () => time);
  const dir = mkdtempSync(join(tmpdir(), 're-view-routes-'));
  const env = process.env;
  t.after(() => { process.env = env; rmSync(dir, { recursive: true, force: true }); });
  process.env = { RE_VIEW_DATA_DIR: dir, SESSION_SECRET: 'test-secret', TAUTULLI_URL: 'http://tautulli.test',
    TAUTULLI_API_KEY: 'test-key', SILO_URL: 'https://silo.test', SILO_API_KEY: 'private-test-token',
    SILO_LOGIN: String(login) };
  if (guide) {
    process.env.WATCHPATH_URL = 'https://guide.test/';
    process.env.PLEX_URL = 'https://plex.test/';
    process.env.PLEX_TOKEN = 'private-test-owner';
    upstream.movies = [{ratingKey:'10',title:'Flow',Guid:[{id:'tmdb://823219'}],viewCount:1}];
    upstream.videos = [{type:'movie',content_id:'movie-tmdb-823219',title:'Flow',user_state:{played:false}}];
    upstream.watchpath = [];
    upstream.requests = [];
  }
  if (tmdb) {
    process.env.TMDB_READ_TOKEN = 'private-test-tmdb';
    upstream.tmdb = [];
  }
  let handle;
  t.mock.method(http, 'createServer', fn => { handle = fn; return { listen() {} }; });
  t.mock.method(globalThis, 'fetch', async (input, options) => {
    const { hostname, pathname, searchParams: q } = new URL(input);
    if (tmdb && hostname === 'api.themoviedb.org') {
      upstream.tmdb.push(String(input));
      assert.equal(options.headers.Authorization, 'Bearer private-test-tmdb');
      if (pathname === '/3/tv/900') return Response.json({id:900,name:'Favourite'});
      assert.equal(pathname, '/3/tv/900/recommendations');
      const shows = ['Plex repeat', 'Silo repeat', 'First pick', 'Second pick', 'Third pick'];
      return Response.json({results:shows.map((name,i) => ({
        id:901+i, name, first_air_date:'2021-05-01', adult:false, media_type:'tv',
      }))});
    }
    if (hostname === 'guide.test') {
      upstream.watchpath.push({pathname,headers:options.headers,body:options.body});
      if (upstream.guideOffline) return new Response(null, {status:503});
      if (pathname === '/catalog.json') return Response.json([
        {id:'flow',name:'Flow',nodes:[{key:'a',title:'Flow',type:'movie',tmdb:823219},{key:'b',title:'Next',type:'movie'}]},
        {id:'classic',name:'Classic',nodes:[{key:'one',title:'Classic',type:'movie'},{key:'two',title:'Return',type:'movie'}]},
      ]);
      throw Error('Watchpath only serves a catalog');
    }
    if (hostname === 'plex.test') {
      if (pathname === '/identity') {
        assert.equal(options.headers['X-Plex-Token'],undefined);
        return Response.json({MediaContainer:{machineIdentifier:'server-1'}});
      }
      upstream.requests.push({pathname,headers:options.headers});
      assert.equal(options.redirect,'error');
      assert.equal(options.headers['X-Plex-Token'],'private-test-viewer');
      if (upstream.waitForScan) await upstream.waitForScan();
      if (upstream.plexDenied) return new Response('private-test-error',{status:401});
      if (pathname === '/library/sections') {
        const Directory = [{type:'movie',key:'2'}];
        if (upstream.shows) Directory.push({type:'show',key:'3'});
        return Response.json({MediaContainer:{Directory}});
      }
      if (upstream.shows && pathname === '/library/sections/3/all')
        return Response.json({MediaContainer:{size:upstream.shows.length,Metadata:upstream.shows}});
      assert.equal(pathname,'/library/sections/2/all');
      return Response.json({MediaContainer:{size:upstream.movies.length,Metadata:upstream.movies}});
    }
    if (hostname === 'plex.tv') {
      if (pathname === '/api/v2/resources') {
        assert.equal(options.headers['X-Plex-Token'],'private-test-plex');
        return Response.json([{clientIdentifier:'other',accessToken:'private-test-other'},
          {clientIdentifier:upstream.noServer?'unrelated':'server-1',accessToken:'private-test-viewer'}]);
      }
      if (pathname === '/api/v2/pins') return Response.json({ id: ++nextPin, code: 'approve' });
      if (/^\/api\/v2\/pins\/\d+$/.test(pathname))
        return Response.json({ authToken: upstream.pending ? null : 'private-test-plex' });
      assert.equal(pathname, '/api/v2/user');
      assert.equal(options.headers['X-Plex-Token'], 'private-test-plex');
      return Response.json({ id: upstream.plex, username: 'private-test-username' });
    }
    if (hostname === 'silo.test') {
      if (pathname.endsWith('/device/start')) {
        assert.equal(options.headers.Authorization, undefined);
        return Response.json({ device_code: 'private-test-device', user_code: '1234-5678', interval: 1, expires_in: 900 });
      }
      if (pathname.endsWith('/device/poll')) return Response.json({
        status: 'approved', tokens: { user: { id: upstream.silo, role: 'admin' }, access_token: 'private-test-user', expires_in: 300 },
      });
      if (pathname.endsWith('/profiles')) {
        assert.equal(options.headers.Authorization, 'Bearer private-test-user');
        return Response.json({ items: upstream.profiles });
      }
      if (pathname.endsWith('/verify-pin')) {
        assert.equal(options.headers.Authorization, 'Bearer private-test-user');
        const valid = JSON.parse(options.body).pin === '1234';
        return Response.json({ valid, profile_token: valid ? 'private-test-proof' : null });
      }
      if (pathname.endsWith('/auth/logout')) {
        upstream.logouts=(upstream.logouts||0)+1;
        return new Response(null, { status: 204 });
      }
      if (pathname === '/api/v2/catalog') {
        upstream.requests.push({pathname,headers:options.headers});
        assert.equal(options.redirect,'error');
        assert.equal(options.headers.Authorization,'Bearer private-test-user');
        assert.ok(options.headers['X-Profile-Id']);
        return Response.json({items:upstream.videos.filter(v=>v.type===q.get('type')),page:{has_more:false}});
      }
      if (offline) return new Response('private-test-token', { status: 403 });
      assert.equal(options.headers.Authorization, 'Bearer private-test-token');
      if (pathname.endsWith('/people')) return Response.json({ total_accounts: 1, accounts: [
        { user_id: '37', username: 'silo-login', profiles: [{ profile_id: 'default', profile_name: 'Same' }] },
      ] });
      if (pathname.endsWith('/bandwidth')) return Response.json({ summary: { playback_egress_bytes: 4300 },
        points: [{ date: '2024-06-01', playback_egress_bytes: 4300 }] });
      if (pathname.endsWith('/playback-history') && upstream.delayHistory) await upstream.delayHistory();
      if (pathname.endsWith('/playback-history')) return Response.json({
        page: { has_more: false, next_cursor: null },
        items: [2023, 2024].map(y => ({
          user_id: '37', profile_id: 'default', profile_name: 'Same', media_title: 'Flow',
          session_id: String(y), media_type: 'movie', media_item_id: 'movie-tmdb-823219',
          started_at: y + '-04-01T10:00:00Z', ended_at: y + '-04-01T11:00:00Z',
          played_seconds: 3600, completed: true, client_ip: 'private-test-address',
        })),
      });
      throw new Error('Unexpected Silo request');
    }
    if (q.get('cmd') === 'get_history' && q.has('user_id') && upstream.historyRows) {
      const data = { recordsFiltered: upstream.historyRows.length, data: upstream.historyRows };
      return Response.json({ response: { result: 'success', data } });
    }
    const data = {
      get_users: plexUsers,
      get_server_friendly_name: 'Cinema',
      get_history: { recordsFiltered: 1, data: [{ media_type: 'movie', user_id: 2, title: 'Flow', friendly_name: 'Viewer two',
        rating_key: 10, started: new Date(2024, 3, 2, 12) / 1000, duration: 7200 }] },
      get_concurrent_streams_by_stream_type: {},
    }[q.get('cmd')];
    return Response.json({ response: { result: 'success', data } });
  });
  let boot = 0;
  async function restart() {
    await import('./server.js?routes=' + encodeURIComponent(t.name) + '&boot=' + ++boot);
  }
  await restart();
  function client() {
    const jar = new Map();
    async function request(url, data, status = 200, headers = {}) {
      const req = Object.assign(Readable.from(data ? [Buffer.from(JSON.stringify(data))] : []),
        { url, method: data ? 'POST' : 'GET', headers: {
          cookie: [...jar.values()].join('; '), 'content-type': 'application/json', ...headers,
        } });
      const res = {
        writeHead(code) { this.status = code; }, end(body) { this.body = body; },
        setHeader(name, value) { this[name] = value; }, getHeader(name) { return this[name]; },
      };
      await handle(req, res);
      for (const header of [res['Set-Cookie'] || []].flat()) {
        assert.match(header, /HttpOnly; SameSite=Lax/);
        assert.doesNotMatch(header, /private-test|silo:37:/);
        jar.set(header.split('=')[0], header.split(';')[0]);
      }
      assert.equal(res.status, status, url + ' ' + res.body.slice(0, 100));
      assert.doesNotMatch(res.body, /private-test|client_ip|API_KEY|silo-login/);
      const body = JSON.parse(res.body);
      // Only a completed, ordinary login may carry the one-time invitation.
      if (![check, poll, select].includes(url) || data?.link || !(body.ok || body.status === 'ok'))
        assert.ok(!Object.hasOwn(body, 'offerLink'), url);
      if (url === me) assert.deepEqual(Object.keys(body).filter(k => /offer|prompt|dismiss|seen/i.test(k)), []);
      return body;
    }
    const proof = async () => ({ linkToken: (await request(me)).linkToken });
    async function start(path) {
      const { flowId } = await request(path, await proof());
      assert.ok(flowId);
      advance();
      return { ...link, flowId };
    }
    async function plex(id = 2, { offer = login, spoilers } = {}) {
      advance();
      upstream.plex = id;
      await request('/api/auth/pin', {spoilers});
      assert.deepEqual(await request(check, {}), offer ? { ok: true, offerLink: true } : { ok: true });
    }
    async function silo({ offer = login, spoilers } = {}) {
      const start = await request('/api/auth/silo/start', {spoilers});
      assert.equal(start.userCode, '1234-5678');
      advance();
      assert.deepEqual(await request(poll, {}), offer ? { status: 'ok', offerLink: true } : { status: 'ok' });
    }
    return Object.assign(request, { jar, proof, start, plex, silo });
  }
  return { client, advance, upstream, plexUsers, restart };
}

test('only the owner can save settings, and stale tabs cannot overwrite another session or privacy change', async t => {
  const { client } = await setup(t);
  const a = client(), b = client();
  await a(settings, defaults, 401);
  await a.plex(1);
  await b.silo();
  assert.deepEqual((await a(me)).identities, { plex: 'Owner' });
  assert.deepEqual((await b(me)).identities, { silo: 'Same' });
  const input = { ...defaults, settingsToken: (await b(me)).settingsToken, displayName: '  Projector  ' };
  await a(settings, input, 409);
  await b(settings + '?user=1', input, 400);
  await b(settings, { ...input, userId: 1 }, 400);
  await b(settings, { ...input, anonymous: 'false' }, 400);
  await b(settings, { ...input, displayName: 'name@example.com' }, 400);
  await b(settings, input, 403, { 'sec-fetch-site': 'cross-site' });
  await b(settings, input, 403, { 'content-type': 'text/plain' });
  assert.deepEqual((await b(me)).settings, defaults);
  const changed = await b(settings, input);
  assert.equal(changed.settings.displayName, 'Projector');
  assert.notEqual(changed.settingsToken, input.settingsToken);
  await b(settings, input, 409);
  await b.plex(2);
  await b(settings, { ...input, settingsToken: changed.settingsToken }, 409);
  assert.deepEqual((await b(me)).settings, defaults);
});

test('primary sign-in protects the first recap, honours an opt-out and preserves choices on a new browser',async t=>{
  const {client,restart}=await setup(t);
  for(const provider of ['plex','silo']){
    const first=client(), other=client();
    const login=(browser,options)=>provider==='plex'?browser.plex(2,options):browser.silo(options);
    await login(first);
    assert.equal((await first(story)).playback.spoilers,true);
    await login(first,{offer:false,spoilers:false});
    assert.equal((await first(story)).playback.spoilers,false);
    await restart();
    await login(other,{offer:false});
    assert.equal((await other(me)).playback.spoilers,false);
    await login(other,{offer:false,spoilers:true});
    assert.equal((await other(story)).playback.spoilers,true);
  }
});

test('only an approved login can change spoiler mode and linking preserves an explicit opt-out',async t=>{
  const {client,advance,upstream}=await setup(t);
  const a=client(),b=client();
  for(const path of ['/api/auth/pin','/api/auth/silo/start'])
    await a(path,{spoilers:'off'},400);
  await a.plex(2,{spoilers:false});
  assert.equal((await a(story)).playback.spoilers,false);
  await b('/api/auth/pin',{spoilers:true});
  upstream.pending=true;
  assert.deepEqual(await b(check,{}),{pending:true});
  upstream.pending=false;
  await b('/api/auth/silo/start',{spoilers:true});
  advance();
  await b('/api/auth/silo/cancel',{});
  await a(linkSilo,{...await a.proof(),spoilers:true},400);
  await a(poll,await a.start(linkSilo));
  assert.equal((await a(story)).playback.spoilers,false);
  await b.silo({offer:false,spoilers:true});
  assert.equal((await a(story)).playback.spoilers,true);
});

test('playback follows the viewer across devices and restarts, keeping year and server progress separate', async t => {
  const {client,restart} = await setup(t);
  const a = client(), b = client(), other = client();
  await a.plex();
  await b.plex(2,{offer:false});
  await other.plex(1);
  const path = '/api/playback';
  const defaults = {spoilers:true,collapsed:false,resume:null,finished:false};
  assert.deepEqual((await a(story)).playback,defaults);
  const resume = {chapter:'top-movie',cut:false,quiz:{seed:3,answers:[0,-1,null],index:2,revision:0xf1234567}};
  const input = {year:2024,scope:'all',healthToken:(await a(me)).healthToken,patch:{resume,spoilers:true}};
  const expected = {...defaults,resume,spoilers:true};
  assert.deepEqual((await a(path,input)).playback,expected);
  assert.deepEqual((await b(story)).playback,expected);
  assert.deepEqual((await b(me)).playback,{spoilers:true,collapsed:false});
  for (const url of [story+'&server=plex',story.replace('2024','2023')])
    assert.deepEqual((await b(url)).playback,{...defaults,spoilers:true});
  assert.deepEqual((await other(story)).playback,defaults);
  for (const url of [admin,rankings,dataPage]) assert.doesNotMatch(JSON.stringify(await other(url)),/"playback":|top-movie/);
  await b(path,input,409); // A second device requires its own proof.
  await b(path,{...input,healthToken:(await b(me)).healthToken,patch:{collapsed:true}});
  await a(path,{...input,scope:'plex',patch:{resume:{chapter:'bookends',cut:true}}});
  await restart();
  assert.deepEqual((await b(story)).playback,{...expected,collapsed:true});
  assert.deepEqual((await b(story+'&server=plex')).playback.resume,{chapter:'bookends',cut:true});
  await a(path,{...input,patch:{resume:null,finished:true}});
  assert.deepEqual((await b(story)).playback,{...expected,collapsed:true,resume:null,finished:true});
  await a(path,{...input,patch:{resume,finished:false}});
  assert.deepEqual((await b(story)).playback,{...expected,collapsed:true,finished:true});
});

test('only the verified pair shares combined playback and unlink rejects queued saves in both directions', async t => {
  const {client} = await setup(t);
  const a=client(), b=client();
  await a.plex();
  await b.silo();
  const path='/api/playback';
  const input = {year:2024,patch:{spoilers:true,resume:{chapter:'daily-rhythm',cut:false}}};
  const solo = (await a(me)).healthToken;
  await a(path,{...input,healthToken:solo});
  assert.equal((await b(story)).playback.resume,null);
  await b(check,await b.start(linkPlex));
  await a(path,{...input,healthToken:solo},409);
  const plex = (await a(me)).healthToken, silo = (await b(me)).healthToken;
  assert.deepEqual((await b(story)).playback,{spoilers:true,collapsed:false,finished:false,resume:null});
  const resume = {chapter:'time-machine',cut:false};
  await b(path,{...input,healthToken:silo,patch:{resume,collapsed:true}});
  assert.deepEqual((await a(story)).playback,{spoilers:true,collapsed:true,finished:false,resume});
  await a(path,{...input,healthToken:plex,patch:{finished:true,resume:null}});
  assert.equal((await b(story)).playback.finished,true);
  await a(unlink,await a.proof());
  await b(path,{...input,healthToken:silo},409);
  await a(path,{...input,healthToken:plex},409);
  assert.deepEqual((await b(story)).playback,{spoilers:true,collapsed:false,finished:false,resume:null});
  assert.deepEqual((await a(story)).playback.resume,input.patch.resume);
  assert.equal((await a(story)).playback.finished,false);
});

test('playback accepts only bounded chapter and quiz state for the current browser', async t => {
  const {client}=await setup(t);
  const path='/api/playback', a=client();
  await a(path,{},401);
  await a.plex();
  const input={year:2024,healthToken:(await a(me)).healthToken,patch:{collapsed:true}};
  await a(path,input,403,{'sec-fetch-site':'cross-site'});
  await a(path,input,403,{'content-type':'text/plain'});
  await a(path+'?user=1',input,400);
  await a(path,{...input,userId:2},400);
  await a(path,{...input,healthToken:undefined},409);
  for (const scope of ['other',[],null]) await a(path,{...input,scope},400);
  for (const year of ['2024',1999,9999,2024.5]) await a(path,{...input,year},400);
  const quiz={seed:0,index:0,answers:[0]}, resume={chapter:'top-show',cut:false};
  for (const patch of [null,{},[],{spoilers:1},{collapsed:'true'},{finished:null},{id:'1'},{prices:{}},
    {resume:1},{resume:{...resume,userId:2}},{resume:{chapter:'<tag>',cut:false}},
    {resume:{...resume,chapter:'x'.repeat(81)}},{resume:{...resume,cut:true,quiz}},
    ...[{seed:-1},{index:3},{revision:-1},{revision:2**32},{answers:[3]},{answers:[1,1,1,1]},{user:1}].map(change=>
      ({resume:{...resume,quiz:{...quiz,...change}}}))]) await a(path,{...input,patch},400);
  assert.deepEqual((await a(story)).playback,{spoilers:true,collapsed:false,finished:false,resume:null});
});

test('cinema prices survive restarts and only the authenticated Plex admin can edit them', async t => {
  const {client,restart}=await setup(t);
  const path='/api/admin/prices', owner=client(), viewer=client(), linked=client();
  await owner(path,{},401);
  await viewer.plex();
  await owner.plex(1);
  await linked.silo();
  await linked(check,await linked.start(linkPlex));
  const defaults={currency:'EUR',ticket:12,popcorn:5,drink:3.5};
  assert.deepEqual((await owner(admin)).prices,defaults);
  assert.deepEqual((await viewer(story)).prices,defaults);
  const prices={currency:'USD',ticket:18.99,popcorn:9999.99,drink:0};
  const input={healthToken:(await owner(me)).healthToken,prices};
  for (const a of [viewer,linked]) {
    await a(path,input,403);
    await a(path,{...input,healthToken:(await a(me)).healthToken},403);
  }
  await owner(path,{prices},409);
  await owner(path,input,403,{'sec-fetch-site':'cross-site'});
  for(const change of [{currency:'ZZZ'},{currency:'eur'},{ticket:-1},{ticket:'5'},{popcorn:5.123},
    {drink:10000},{drink:undefined},{user:1}])
    await owner(path,{...input,prices:{...prices,...change}},400);
  assert.deepEqual((await owner(admin)).prices,defaults);
  assert.deepEqual(await owner(path,input),{prices});
  await restart();
  assert.deepEqual((await owner(admin)).prices,prices);
  assert.deepEqual((await viewer(story)).prices,prices);
  await linked(unlink,await linked.proof());
  await owner(path,input,409);
});

test('aliases and privacy apply to live rankings, taste twins and cached records without revealing a profile', async t => {
  const { client, plexUsers } = await setup(t);
  plexUsers[1].friendly_name = 'Real name';
  plexUsers[1].user_thumb = 'identifying-image';
  const owner = client(), a = client(), b = client();
  await owner.plex(1);
  await a.plex();
  await b.silo();
  assert.equal((await b(story)).twin.name, 'Real name');
  assert.equal((await b(dataPage)).records.longest.name, 'Viewer two');
  await updateSettings(a, { displayName: 'Director' });
  assert.equal((await owner(dataPage)).records.longest.name, 'Director');
  assert.equal((await b(story)).twin.name, 'Director');
  assert.equal((await b(story)).twin.thumb, undefined);
  const alias = (await b(rankings)).viewers[0];
  assert.equal(alias.name, 'Director');
  assert.equal(alias.thumb, undefined);
  assert.equal(alias.id, null);
  assert.equal((await a(story)).user.name, 'Real name');

  await updateSettings(a, { tasteTwin: false });
  assert.equal((await b(story)).twin, null);
  assert.equal((await a(story)).twin, null);
  assert.equal((await b(rankings)).viewers[0].name, 'Director');
  await updateSettings(a, { tasteTwin: true, anonymous: true });
  assert.equal((await b(story)).twin, null);
  assert.equal((await a(story)).twin, null);
  const redacted = { id: null, name: 'Anonymous', seconds: 7200, plays: 1, transcodes: 0 };
  for (const other of [owner, b]) {
    assert.deepEqual((await other(rankings)).viewers[0], redacted);
    assert.deepEqual((await other(rankings + '&server=plex')).viewers[0], redacted);
    for (const url of [dataPage, '/api/data?server=plex']) {
      const { records } = await other(url);
      assert.deepEqual(records.longest, { name: 'Anonymous', title: 'a title', seconds: 7200 });
    }
  }
  assert.deepEqual((await a(rankings)).viewers[0], { ...redacted, id: '2' });
  assert.doesNotMatch(JSON.stringify(await owner(admin)), /Real name|identifying-image|Director/);
  await updateSettings(a, defaults);
  assert.equal((await b(story)).twin.name, 'Real name');
  assert.equal((await b(dataPage)).records.longest.name, 'Viewer two');
});

test('linked profiles share settings in both sign-in directions and keep the stricter choices by default', async t => {
  const { client, plexUsers, restart, upstream } = await setup(t);
  plexUsers[1].friendly_name = 'Alex';
  const a = client(), b = client(), other = client();
  await a.plex();
  await b.silo();
  await other.plex(1);
  const oldSettings = await updateSettings(a, { tasteTwin: false });
  await updateSettings(b, { anonymous: true, displayName: 'Double Feature' });
  upstream.plex = 2;
  await b(check, await b.start(linkPlex));
  await a(settings, { ...defaults, settingsToken: oldSettings.settingsToken }, 409);
  for (const user of [a, b]) {
    const account = await user(me);
    assert.deepEqual(account.identities, { plex: 'Alex', silo: 'Same' });
    assert.deepEqual(account.settings, { displayName: 'Double Feature', anonymous: true, tasteTwin: false });
  }
  for (const scope of ['all', 'plex', 'silo']) {
    const { viewers } = await other(rankings + '&server=' + scope);
    assert.equal(viewers.length, 1);
    assert.equal(viewers[0].name, 'Anonymous');
    assert.equal(viewers[0].split, undefined);
  }
  assert.equal((await other(dataPage)).records.longest.name, 'Anonymous');
  const saved = await updateSettings(b, { displayName: 'VHS', anonymous: false });
  assert.deepEqual((await a(me)).settings, saved.settings);
  assert.equal((await other(rankings)).viewers[0].name, 'VHS');
  await a(unlink, await a.proof());
  await b(settings, { ...defaults, settingsToken: saved.settingsToken }, 409);
  assert.deepEqual((await a(me)).identities, { plex: 'Alex' });
  assert.deepEqual((await b(me)).identities, { silo: 'Same' });
  await updateSettings(a, { anonymous: true });
  assert.deepEqual((await b(me)).settings, saved.settings);
  await restart();
  assert.equal((await a(me)).settings.anonymous, true);
  await b.silo({ offer: false });
  assert.deepEqual((await b(me)).settings, saved.settings);
});

test('Plex alone supports private settings that remain in force when Silo is later enabled', async t => {
  const { client, restart } = await setup(t);
  const { SILO_URL, SILO_API_KEY } = process.env;
  delete process.env.SILO_URL;
  delete process.env.SILO_API_KEY;
  await restart();
  const person = client(), owner = client();
  await person.plex(2, { offer: false });
  await owner.plex(1, { offer: false });
  const account = await person(me);
  assert.equal(account.linkToken, undefined);
  assert.equal(account.siloEnabled, false);
  assert.deepEqual(account.settings, defaults);
  await updateSettings(person, { anonymous: true });
  assert.equal((await owner(rankings)).viewers[0].name, 'Anonymous');
  Object.assign(process.env, { SILO_URL, SILO_API_KEY });
  await restart();
  assert.equal((await person(me)).settings.anonymous, true);
  assert.equal((await owner(rankings)).viewers[0].name, 'Anonymous');
});

test('only the first successful login for each Plex member offers linking, across sessions and browsers', async t => {
  const { client, upstream, advance, plexUsers } = await setup(t);
  const browser = client();
  await browser('/api/auth/pin', {});
  upstream.pending = true;
  assert.deepEqual(await browser(check, {}), { pending: true });
  upstream.pending = false;
  upstream.plex = 777;
  await browser(check, {}, 403);
  await browser(me, null, 401);
  plexUsers.push({ user_id: 777, username: 'New member' });
  advance(301000); // Refresh the cached membership list.
  await browser.plex(777);
  assert.equal((await browser(me)).linked, false);
  await browser('/api/logout', {});
  await browser.plex(777, { offer: false });
  await client().plex(777, { offer: false });
  await browser.plex(2);
  await client().plex(1);
});

test('simultaneous successful sign-ins for one account receive a single invitation', async t => {
  const { client } = await setup(t);
  const a = client(), b = client();
  await Promise.all([a('/api/auth/pin', {}), b('/api/auth/pin', {})]);
  const results = await Promise.all([a(check, {}), b(check, {})]);
  assert.ok(results.every(result => result.ok));
  assert.equal(results.filter(result => result.offerLink === true).length, 1);
  assert.equal(results.filter(result => !Object.hasOwn(result, 'offerLink')).length, 1);
});

test('Silo offers linking once per verified household profile, never before PIN verification', async t => {
  const { client, upstream, advance } = await setup(t);
  await client().plex(2);
  upstream.silo = '2'; // Same numeric account as Plex and same profile ID as another household.
  await client().silo();
  await client().silo({ offer: false });
  upstream.silo = '37';
  upstream.profiles.push({ id: 'protected', name: 'Same', has_pin: true });
  async function choose() {
    const user = client();
    await user('/api/auth/silo/start', {});
    assert.equal((await user(poll, {})).status, 'pending');
    advance();
    assert.equal((await user(poll, {})).status, 'profiles');
    return user;
  }
  const user = await choose();
  const protectedProfile = { id: 'protected', pin: '1234' };
  await user(select, { id: 'protected', pin: '1111' }, 403);
  await user(me, null, 401);
  assert.deepEqual(await user(select, protectedProfile), { status: 'ok', offerLink: true });
  assert.equal((await user(me)).id, 'silo:37:protected');
  const returning = await choose(), otherProfile = await choose();
  assert.deepEqual(await returning(select, protectedProfile), { status: 'ok' });
  assert.deepEqual(await otherProfile(select, { id: 'default' }), { status: 'ok', offerLink: true });
  upstream.profiles.pop();
  await client().silo({ offer: false });
});

for (const primary of ['Plex', 'Silo']) {
  test(`${primary} linking suppresses future invitations on both sides, even after unlink`, async t => {
    const { client } = await setup(t);
    const user = client();
    if (primary === 'Plex') {
      await user.plex();
      assert.deepEqual(await user(poll, await user.start(linkSilo)), { status: 'ok', linked: true });
    } else {
      await user.silo();
      assert.deepEqual(await user(check, await user.start(linkPlex)), { ok: true, linked: true });
    }
    assert.equal((await user(me)).linked, true);
    // The second account has never logged in directly. Unlink before it does.
    await user(unlink, await user.proof());
    await client().plex(2, { offer: false });
    await client().silo({ offer: false });
  });
}

test('no directory or manual links, even for admins, and personal recaps are owner-only', async t => {
  const { client } = await setup(t);
  const a = client(), viewer = client();
  await a(old, null, 404);
  await a(old, { plexId: '2', siloId, link: true }, 404);
  await a(linkPlex, { linkToken: 'guess' }, 401);
  await a(linkSilo, { linkToken: 'guess' }, 401);
  await a(unlink, { linkToken: 'guess' }, 401);
  await a(story, null, 401);
  await a.plex(1);
  await viewer.plex();
  for (const user of [a, viewer]) {
    await user(old, null, 404);
    await user(old, { plexId: '2', siloId, link: true }, 404);
    await user(linkSilo, { ...await user.proof(), siloId }, 400);
    await user(linkPlex, await user.proof(), 403);
    await user(story + '&user=' + siloId, null, 403);
    await user(story + '&server=bad', null, 400);
  }
  await a(story + '&user=2', null, 403);
  await a(story + '&user=1&user=2', null, 403);
  await viewer(story + '&user=1', null, 403);
  await viewer(admin, null, 403);
  const summary = await a(admin);
  assert.equal(summary.totalUsers, 3);
  assert.equal(summary.activeUsers, 2);
  assert.equal(summary.viewers, undefined);
  const board = await a('/api/leaderboard?year=2024');
  assert.equal(board.viewers.length, 2);
  assert.ok(board.viewers.every(v => v.id === null));
  assert.doesNotMatch(JSON.stringify(board), /silo:37:/);
});

test('Plex first, then Silo approval auto-links both histories across years and preserves both logins', async t => {
  const { client } = await setup(t);
  const plex = client(), silo = client(), owner = client();
  await owner.plex(1);
  await plex.plex();
  await silo.silo();
  const original = plex.jar.get('rv');
  assert.equal((await silo(me)).id, siloId);
  assert.equal((await silo(story)).totalSeconds, 3600);
  assert.equal((await plex(story)).totalSeconds, 7200);
  const flow = await plex.start(linkSilo);
  assert.equal((await plex(me)).linked, false);
  assert.deepEqual(await plex(poll, flow), { status: 'ok', linked: true });
  await client().plex(2, { offer: false });
  await client().silo({ offer: false });
  assert.equal(plex.jar.get('rv'), original);
  assert.equal((await plex(me)).provider, 'plex');
  assert.equal((await silo(me)).provider, 'silo');
  for (const login of [plex, silo]) {
    assert.equal((await login(me)).linked, true);
    assert.equal((await login(me)).id, '2');
    const recap = await login(story);
    assert.equal(recap.totalSeconds, 10800);
    assert.equal(recap.previous.totalSeconds, 3600);
    assert.equal(recap.movies.top[0].plays, 2);
    assert.equal(recap.movies.top[0].thumb, '/library/metadata/10/thumb');
    assert.equal(recap.profiles.silo, 'Same');
    assert.equal((await login(story + '&server=plex')).totalSeconds, 7200);
    assert.equal((await login(story + '&server=silo')).totalSeconds, 3600);
  }
  const ref = (await silo(story)).movies.top[0].artRef;
  assert.equal((await owner(admin)).totalUsers, 2);
  const board = await plex('/api/leaderboard?year=2024');
  assert.equal(board.viewers.length, 1);
  assert.equal(board.viewers[0].split.silo, 3600);
  const data = await plex('/api/data?year=2024&server=all');
  assert.equal(data.silo.bytes, 4300);
  assert.equal(data.activity.viewers, 1);
  assert.equal(data.activity.plays, 2);
  assert.equal(data.activity.months[3], 10800);
  assert.equal(data.bandwidth, null);
  const only = await plex('/api/data?year=2024&server=silo');
  assert.equal(only.records, null);
  assert.equal(only.activity.seconds, 3600);
  await owner('/api/admin/refresh', {});
  assert.equal((await plex(story)).plays, 2);
  await owner(unlink, await plex.proof(), 409);
  await plex(unlink, { ...await plex.proof(), plexId: '2', siloId }, 400);
  await silo(unlink, await silo.proof());
  assert.equal((await plex(me)).linked, false);
  assert.equal((await silo(story)).totalSeconds, 3600);
  assert.equal((await plex(story)).plays, 1);
  assert.equal((await plex(story + '&server=silo')).plays, 0);
  await silo('/api/img?kind=thumb&ref=' + ref, null, 404);
  await silo(story + '&user=2', null, 403);
});

test('Silo first, then Plex uses only the approved member account and never grants admin rights', async t => {
  const { client, upstream } = await setup(t);
  const silo = client(), owner = client();
  await silo.silo();
  const original = silo.jar.get('rv');
  upstream.plex = 777;
  await silo(check, await silo.start(linkPlex), 403);
  assert.equal((await silo(me)).linked, false);
  await owner.plex(1);
  const flow = await silo.start(linkPlex);
  upstream.pending = true;
  assert.deepEqual(await silo(check, flow), { pending: true });
  assert.equal((await silo(me)).linked, false);
  upstream.pending = false;
  assert.deepEqual(await silo(check, flow), { ok: true, linked: true });
  assert.equal(silo.jar.get('rv'), original);
  assert.equal((await silo(me)).id, '1');
  assert.equal((await silo(me)).provider, 'silo');
  assert.equal((await silo(me)).isAdmin, false);
  assert.equal((await owner(me)).isAdmin, true);
  assert.equal((await owner(story)).totalSeconds, 3600);
  await silo(admin, null, 403);
  await silo('/api/admin/refresh', {}, 403);
  await silo(story + '&user=2', null, 403);
  await owner(unlink, await owner.proof());
  assert.equal((await silo(me)).linked, false);
  await silo('/api/logout', {});
  await silo(me, null, 401);
  await silo('/api/data?year=2024', null, 401);
});

test('only an approved household profile with the required PIN can be linked', async t => {
  const { client, upstream, advance } = await setup(t);
  const user = client();
  await user.plex();
  upstream.profiles[0].has_pin = true;
  const flow = await user.start(linkSilo);
  const approval = await user(poll, flow);
  assert.deepEqual(approval.profiles, [{ id: 'default', name: 'Same', hasPin: true }]);
  await user(select, { ...flow, id: 'foreign' }, 400);
  await user(select, { ...flow, id: 'default', siloId }, 400);
  await user(select, { ...flow, id: 'default' }, 400);
  await user(select, { ...flow, id: 'default', pin: '1111' }, 403);
  assert.equal((await user(me)).linked, false);
  assert.equal((await user(story)).totalSeconds, 7200);
  assert.deepEqual(await user(select, { ...flow, id: 'default', pin: '1234' }), { status: 'ok', linked: true });
  const firstDirect = client();
  await firstDirect('/api/auth/silo/start', {});
  advance();
  assert.equal((await firstDirect(poll, {})).status, 'profiles');
  assert.deepEqual(await firstDirect(select, { id: 'default', pin: '1234' }), { status: 'ok' });
  assert.equal((await firstDirect(me)).linked, true);
});

test('linking refuses cross-site requests, arbitrary IDs, stale tabs, switched accounts and reused approvals', async t => {
  const { client } = await setup(t);
  const user = client(), other = client();
  await user.plex();
  await other.plex(1);
  const proof = await user.proof();
  await user(linkSilo, proof, 403, { 'sec-fetch-site': 'cross-site' });
  await user(linkSilo, proof, 403, { 'content-type': 'text/plain' });
  await user(linkSilo, {}, 400);
  await user(linkSilo + '?plexId=1', proof, 400);
  await other(linkSilo, proof, 409);
  const prior = await user.start(linkSilo);
  const flow = await user.start(linkSilo);
  const attempt = user.jar.get('rvpair');
  await user(poll, prior, 409);
  await user(poll, {}, 409);
  other.jar.set('rvpair', attempt);
  await other(poll, flow, 409);
  assert.equal((await other(me)).linked, false);
  assert.equal((await user(me)).linked, false);
  await user(poll, flow);
  await user(unlink, await user.proof());
  user.jar.set('rvpair', attempt);
  await user(poll, flow, 410);
  await user(linkSilo, proof, 409);
  assert.equal((await user(me)).linked, false);
});

test('archive and title events use only the signed-in profiles, including older years, mirrors and rewatches', async t => {
  const {client, upstream} = await setup(t);
  const plex = client(), silo = client(), adminUser = client();
  await plex.plex();
  await silo.silo();
  await adminUser.plex(1);
  const film = { user_id:2, media_type:'movie', title:'Flow', rating_key:10, duration:3600,
    started:Date.parse('2024-04-01T10:00:00Z') / 1000, guid:'tmdb://823219' };
  upstream.historyRows = [film, {...film,started:film.started+86400},
    {...film,started:new Date(2012,5,1,12)/1000,year:2011,genres:['Drama'],title:'Old favourite',rating_key:8,guid:null},
    {...film,user_id:9,title:'private-test-other-person'}];
  const archive = '/api/archive', retro = '/api/retrospective?year=2012';
  const headers = async user => ({'x-review-viewer':(await user(me)).healthToken});
  const before = await headers(plex);
  assert.deepEqual(await plex(archive+'?scope=silo',null,200,before),{years:[],partial:false});
  assert.deepEqual(await silo(archive+'?scope=plex',null,200,await headers(silo)),{years:[],partial:false});
  await plex(poll,await plex.start(linkSilo));
  await plex(archive,null,409,before);
  await plex(archive+'?scope=all&server=plex',null,400);
  await plex(archive+'?user=2',null,403);
  await plex(retro+'&year=2000',null,400);
  await plex(retro+'&scope=private',null,400);
  const adminHeader = await headers(adminUser);
  assert.deepEqual(await adminUser(archive,null,200,adminHeader),{years:[],partial:false});
  for (const user of [plex,silo]) {
    const session = await headers(user);
    const read = url=>user(url,null,200,session);
    const combined = await read(archive);
    assert.equal(combined.partial,false);
    assert.deepEqual(combined.years.map(y=>[y.year,y.plays,y.seconds,y.favourite.title]),[
      [2024,2,7200,'Flow'],[2023,1,3600,'Flow'],[2012,1,3600,'Old favourite'],
    ]);
    assert.deepEqual((await read(archive+'?scope=silo')).years.map(y=>y.year),[2024,2023]);
    assert.deepEqual((await read(archive+'?scope=plex')).years.map(y=>y.year),[2024,2012]);
    const retrospective = await read(retro);
    const recommendations='/api/recommendations?year=2012';
    const suggested=await read(recommendations);
    assert.deepEqual(suggested.revisits.map(t=>t.title),['Old favourite']);
    assert.deepEqual((await read(recommendations+'&scope=silo')).revisits,[]);
    await user(recommendations+'&user=1',null,403,session);
    assert.equal(retrospective.timeMachine.oldest.title,'Old favourite');
    assert.equal(retrospective.evolution[5].genre.name,'Drama');
    assert.equal((await read(retro+'&scope=silo')).timeMachine,null);
    const ref = (await user(story)).movies.top[0].artRef;
    for (const url of [archive, retro, recommendations, '/api/title-history?ref='+ref]) {
      await client()(url,null,401);
      await user(url,null,409);
      await user(url,null,409,adminHeader);
    }
    const events = '/api/title-history?ref='+ref;
    await adminUser(events,null,404,adminHeader);
    await user(events+'&offset=-1',null,400,session);
    await user(events+'&offset=0&offset=0',null,400,session);
    await user(events+'&user=1',null,403,session);
    await user(events+'&scope=plex',null,400,session);
    await user('/api/title-history?ref=Flow',null,400,session);
    const history = await read(events);
    assert.deepEqual(history.items.map(r=>r.source),['plex','both','silo']);
    assert.equal(history.plays,3);
    assert.equal(history.seconds,10800);
    assert.equal(history.partial,false);
    assert.doesNotMatch(JSON.stringify(history),/user_id|guid|rating_key|metadata|session_id|client_ip/);
    const fromArchive = await read('/api/title-history?ref='+combined.years[2].favourite.artRef);
    assert.equal(fromArchive.title,'Old favourite');
    assert.equal(fromArchive.plays,1);
  }
  const oldRef = (await plex(story)).movies.top[0].artRef;
  await plex(unlink,await plex.proof());
  await plex('/api/title-history?ref='+oldRef,null,404,await headers(plex));
  assert.deepEqual((await silo(archive,null,200,await headers(silo))).years.map(y=>y.year),[2024,2023]);
});

test('After the credits fills Plex picks after excluding non-franchise shows seen on either linked library', async t => {
  const {client,upstream} = await setup(t,{guide:true,tmdb:true});
  const user = client();
  await user.plex();
  await user(poll,await user.start(linkSilo));
  upstream.historyRows = [{user_id:2,media_type:'episode',grandparent_title:'Favourite',
    grandparent_guid:'tmdb://900',started:new Date(2024,5,1,12)/1000,duration:1800}];
  // Neither translated show is in the event history or Watchpath catalog.
  upstream.shows = [
    {ratingKey:'11',title:'private-test-plex-title',Guid:[{id:'tmdb://901'}],viewedLeafCount:1},
    {ratingKey:'12',title:'First pick',Guid:[{id:'tmdb://903'}],viewedLeafCount:0},
  ];
  upstream.videos.push({type:'series',content_id:'series-tmdb-902',
    title:'private-test-silo-title',user_state:{played:true}});
  const headers = {'x-review-viewer':(await user(me)).healthToken};
  const result = await user('/api/recommendations?year=2024&scope=plex',null,200,headers);
  assert.deepEqual(result.picks.map(p=>p.title),['First pick','Second pick','Third pick']);
  assert.deepEqual(result.revisits,[]);
  assert.equal(result.partial,false);
  assert.doesNotMatch(JSON.stringify(result),/guid|tmdb:|content_id|ratingKey|user_state|viewedLeafCount|silo:37/i);
  assert.deepEqual(upstream.tmdb,[
    'https://api.themoviedb.org/3/tv/900','https://api.themoviedb.org/3/tv/900/recommendations',
  ]);
});

test('a provider outage returns only available history and marks the archive and title as partial', async t => {
  const {client} = await setup(t,{offline:true});
  const user = client();
  await user.plex();
  await user(poll,await user.start(linkSilo));
  const h = {'x-review-viewer':(await user(me)).healthToken};
  const archive = await user('/api/archive',null,200,h);
  assert.equal(archive.partial,true);
  assert.equal(archive.years.length,1);
  const events = await user('/api/title-history?ref='+archive.years[0].favourite.artRef,null,200,h);
  assert.equal(events.partial,true);
  assert.equal(events.plays,1);
  assert.equal((await user('/api/archive?scope=plex',null,200,h)).partial,false);
});

test('unlinking invalidates shared in-flight archive, retrospective and title history requests', async t => {
  const {client,upstream} = await setup(t);
  const user = client();
  await user.plex();
  await user(poll,await user.start(linkSilo));
  const h = {'x-review-viewer':(await user(me)).healthToken};
  const ref = (await user(story)).movies.top[0].artRef;
  const loading = Promise.withResolvers(), release = Promise.withResolvers();
  upstream.delayHistory = () => { loading.resolve(); return release.promise; };
  const pending = ['/api/archive','/api/retrospective?year=2024','/api/title-history?ref='+ref]
    .map(url=>user(url,null,409,h));
  await loading.promise;
  await user(unlink,await user.proof());
  release.resolve();
  for (const body of await Promise.all(pending)) assert.deepEqual(Object.keys(body),['error']);
});

test('a slow personal recap is discarded if the accounts separate while loading', async t => {
  const { client, upstream } = await setup(t);
  const plex = client(), silo = client();
  await plex.plex();
  await silo.silo();
  await plex(poll, await plex.start(linkSilo));
  let release, loading;
  const hold = new Promise(resolve => { release = resolve; });
  const started = new Promise(resolve => { loading = resolve; });
  upstream.delayHistory = () => { loading(); return hold; };
  const inFlight = silo(story, null, 409);
  await started;
  await plex(unlink, await plex.proof());
  release();
  const error = await inFlight;
  assert.equal(error.movies, undefined);
  assert.equal((await silo(story)).totalSeconds, 3600);
});

test('ordinary sign-in never pairs accounts, even in a browser with an existing session', async t => {
  const { client, advance } = await setup(t);
  const user = client();
  await user.plex();
  await user('/api/auth/silo/start', {});
  advance();
  await user(poll, {});
  assert.equal((await user(me)).provider, 'silo');
  assert.equal((await user(me)).linked, false);
  await user.plex(2, { offer: false });
  assert.equal((await user(me)).linked, false);
});

test('Plex callbacks are one-use and scoped to the initiating Silo session and tab', async t => {
  const { client, advance } = await setup(t);
  const a = client(), b = client();
  await a.silo();
  await b.silo({ offer: false });
  const stale = await a.start(linkPlex);
  const flow = await a.start(linkPlex);
  const attempt = a.jar.get('rvpin');
  b.jar.set('rvpin', attempt);
  await b(check, flow, 409);
  await a(check, stale, 409);
  await a(check, {}, 409);
  assert.equal((await a(me)).linked, false);
  await a(check, flow);
  await a(unlink, await a.proof());
  a.jar.set('rvpin', attempt);
  await a(check, flow, 410);
  const late = await a.start(linkPlex);
  advance(901000);
  await a(check, late, 410);
  assert.equal((await a(me)).linked, false);
});

test('cancellation, logout and a competing link cannot replace another person’s link', async t => {
  const { client } = await setup(t);
  const a = client(), b = client();
  await a.plex();
  await b.plex(1);
  const canceled = await a.start(linkSilo);
  const pending = a.jar.get('rvpair');
  await a('/api/auth/silo/cancel', canceled);
  a.jar.set('rvpair', pending);
  await a(poll, canceled, 410);
  const loggedOut = await a.start(linkSilo);
  const cookie = a.jar.get('rv');
  await a('/api/logout', {});
  a.jar.set('rv', cookie);
  await a(poll, loggedOut, 401);
  await a(me, null, 401);
  await a.plex(2, {offer:false});
  await a(poll, await a.start(linkSilo));
  await b(poll, await b.start(linkSilo), 409);
  assert.equal((await b(me)).linked, false);
  assert.equal((await a(story)).totalSeconds, 10800);
});

test('Silo outages leave a labelled Plex recap and never present missing traffic as zero', async t => {
  const { client } = await setup(t, { offline: true });
  const request = client();
  await request.plex();
  const recap = await request(story);
  assert.equal(recap.totalSeconds, 7200);
  assert.match(recap.warning, /Plex activity only/);
  assert.equal((await request(story + '&server=plex')).warning, undefined);
  const data = await request('/api/data?year=2024');
  assert.equal(data.silo, null);
  assert.equal(data.activity.silo, null);
  assert.equal(data.activity.plex, 7200);
  await request(story + '&server=silo', null, 502);
});

test('monitoring alone does not enable sign-in or linking', async t => {
  const { client, restart } = await setup(t, { login: false });
  const user = client();
  assert.equal((await user(me, null, 401)).siloLoginEnabled, false);
  await user.plex(2, { offer: false });
  assert.equal((await user(me)).siloEnabled, true);
  assert.equal((await user(me)).siloLoginEnabled, false);
  await user('/api/auth/silo/start', {}, 404);
  await user(linkPlex, { linkToken: 'none' }, 404);
  await user(linkSilo, { linkToken: 'none' }, 404);
  // Enabling Silo later should offer linking at the next login, never on a session refresh.
  process.env.SILO_LOGIN = 'true';
  await restart();
  assert.equal((await user(me)).siloLoginEnabled, true);
  await user.plex(2, { offer: true });
  await restart();
  await client().plex(2, { offer: false });
});

test('a removed Plex account leaves the Silo viewer with only their own history and the ability to unlink', async t => {
  const { client, plexUsers, upstream } = await setup(t);
  const user = client(), owner = client();
  await owner.plex(1);
  await user.silo();
  upstream.plex = 2;
  await user(check, await user.start(linkPlex));
  const combined = await user(story);
  assert.equal(combined.totalSeconds, 10800);
  plexUsers.pop();
  await owner('/api/admin/refresh', {});
  assert.equal((await user(me)).id, siloId);
  assert.equal((await user(story)).totalSeconds, 3600);
  await user(story + '&user=2', null, 403);
  await user('/api/img?kind=thumb&ref=' + combined.movies.top[0].artRef, null, 404);
  await user(unlink, await user.proof());
  assert.equal((await user(me)).linked, false);
});

const guidePath = '/api/watchpath';
const guideRequest = async (viewer, scope='all') =>
  ({year:2024, guideToken:(await viewer(story+'&server='+scope)).guideToken});

test('reloading the recap restores only this session’s current Watchpath guide, with bounded background updates', async t => {
  const {client,upstream,advance}=await setup(t,{guide:true});
  const viewer=client(), other=client();
  await viewer.plex();
  await other.plex(2,{offer:false});
  const first=await viewer(story);
  assert.equal(first.watchpath.loading,true);
  const request={year:2024,guideToken:first.guideToken};
  const progress=await viewer(guidePath,request);
  assert.equal(progress.unconfirmed.length,1);
  const calls=upstream.requests.length;
  assert.deepEqual((await viewer(story)).watchpath,progress);
  assert.deepEqual((await viewer(story+'&server=plex')).watchpath,progress);
  assert.equal((await viewer('/api/wrapped?year=2023')).watchpath.loading,true);
  assert.equal((await other(story)).watchpath.loading,true);
  assert.equal(upstream.requests.length,calls);
  advance(5*60000+1);
  assert.deepEqual((await viewer(story)).watchpath,{...progress,updating:true});
  assert.equal(upstream.requests.length,calls);
  const renewed=await viewer(guidePath,request);
  assert.ok(renewed.checkedAt>progress.checkedAt);
  assert.deepEqual((await viewer(story)).watchpath,renewed);
  upstream.movies.push({title:'Next',ratingKey:'11',viewCount:1});
  const changed=await viewer(guidePath,{...request,refresh:true});
  assert.deepEqual(changed.unconfirmed,[]);
  assert.deepEqual((await viewer(story)).watchpath,changed);
  advance(30*60000+1);
  assert.deepEqual((await viewer(story)).watchpath,{...changed,updating:true});
});

test('a container update restores a linked guide and its poster immediately, scoped to this login and year',async t=>{
  const {client,upstream,advance,restart}=await setup(t,{guide:true});
  const user=client(), other=client();
  await user.plex();
  await user(poll,await user.start(linkSilo));
  await other.plex(2,{offer:false});
  const request=await guideRequest(user);
  const progress=await user(guidePath,request);
  assert.deepEqual(progress.sources,{plex:'library',silo:'library'});
  const scans=upstream.requests.length, catalogs=upstream.watchpath.length;
  await restart();
  const restored=await user(story);
  assert.notEqual(restored.guideToken,request.guideToken);
  assert.deepEqual(restored.watchpath,progress);
  assert.equal((await other(story)).watchpath.loading,true);
  assert.equal((await user('/api/wrapped?year=2023')).watchpath.loading,true);
  assert.equal(upstream.requests.length,scans);
  assert.equal(upstream.watchpath.length,catalogs);
  await user(guidePath,request,409);
  const ref=restored.watchpath.unconfirmed[0].poster.artRef;
  const signed={'x-review-viewer':(await user(me)).healthToken};
  const title=await user('/api/title-history?ref='+ref,null,200,signed);
  assert.equal(title.title,'Flow');
  // A fresh library scan for account settings must not discard the restored cards.
  await user('/api/health',{healthToken:signed['x-review-viewer']});
  assert.deepEqual((await user(story)).watchpath,progress);
  advance(86400000);
  await restart();
  const next=await user(story);
  assert.deepEqual(next.watchpath,{...progress,updating:true});
  upstream.movies.push({title:'Next',ratingKey:'11',viewCount:1});
  const renewed=await user(guidePath,{year:2024,guideToken:next.guideToken});
  assert.ok(renewed.checkedAt>progress.checkedAt);
  assert.deepEqual(renewed.unconfirmed,[]);
  await restart();
  assert.deepEqual((await user(story)).watchpath,renewed);
  await user(unlink,await user.proof());
  await restart();
  assert.equal((await user(story)).watchpath.loading,true);
});

test('a saved guide survives a temporary catalog failure after restart and is removed on denied access',async t=>{
  const {client,upstream,advance,restart}=await setup(t,{guide:true});
  const user=client();
  await user.plex();
  const progress=await user(guidePath,await guideRequest(user));
  advance(3600000);
  await restart();
  upstream.guideOffline=true;
  const request=await guideRequest(user);
  assert.equal((await user(guidePath,request)).unavailable,true);
  assert.equal((await user(guidePath,{...request,refresh:true})).unavailable,true);
  await restart();
  assert.deepEqual((await user(story)).watchpath,{...progress,updating:true});
  upstream.guideOffline=false;
  upstream.plexDenied=true;
  assert.equal((await user(guidePath,request)).sources.plex,'signin');
  await restart();
  assert.equal((await user(story)).watchpath.loading,true);
});

test('a partial library reuses its matches for one minute and never promotes them to a complete check',async t=>{
  const {client,upstream,advance}=await setup(t,{guide:true});
  const user=client();
  await user.plex();
  upstream.movies.push({title:'Classic',viewCount:1}); // missing the Plex key
  const request=await guideRequest(user);
  const partial=await user(guidePath,request);
  assert.equal(partial.sources.plex,'partial');
  assert.equal(partial.checkedAt,undefined);
  const count=upstream.requests.length;
  advance(59000);
  assert.deepEqual((await user(story)).watchpath,partial);
  assert.deepEqual(await user(guidePath,request),partial);
  assert.equal(upstream.requests.length,count);
  advance(2000);
  assert.equal((await user(story)).watchpath.updating,true);
  upstream.movies.at(-1).ratingKey='11';
  const complete=await user(guidePath,request);
  assert.equal(complete.sources.plex,'library');
  assert.equal(complete.checkedAt,Date.now());
  assert.deepEqual((await user(story)).watchpath,complete);
});

test('Watchpath snapshots are reset by a health refresh, linking, unlinking, sign-out or a denied reader',async t=>{
  const {client,upstream}=await setup(t,{guide:true});
  const user=client();
  await user.plex();
  const cold=async()=>assert.equal((await user(story)).watchpath.loading,true);
  const warm=async()=>{
    const data=await user(guidePath,await guideRequest(user));
    assert.deepEqual((await user(story)).watchpath,data);
  };
  await warm();
  await user('/api/health',{healthToken:(await user(me)).healthToken,refresh:true});
  await cold();
  await warm();
  await user(poll,await user.start(linkSilo));
  await cold();
  await warm();
  await user(unlink,await user.proof());
  await cold();
  await warm();
  upstream.plexDenied=true;
  const denied=await user(guidePath,{...await guideRequest(user),refresh:true});
  assert.equal(denied.sources.plex,'signin');
  await cold();
  upstream.plexDenied=false;
  await warm();
  await user('/api/logout',{});
  await user.plex(2,{offer:false});
  await cold();
});

test('only the public catalog goes to Watchpath and verified viewer grants supply both libraries', async t => {
  const {client,upstream}=await setup(t,{guide:true});
  const a=client(), b=client();
  await a(guidePath,{},401);
  await a.plex();
  await b.silo();
  const request = await guideRequest(a);
  assert.ok(request.guideToken);
  await a(guidePath,{...request,user:1},400);
  await a(guidePath,{...request,refresh:'true'},400);
  await a(guidePath,{...request,year:2023},409);
  await b(guidePath,request,409);
  await a(guidePath,request,403,{'sec-fetch-site':'cross-site'});
  assert.equal(upstream.requests.length,0);
  const local = await a(guidePath,request);
  assert.deepEqual(local.sources,{plex:'library'});
  assert.equal(local.unconfirmed[0].finished,1);
  assert.deepEqual(local.unfinished,[]);
  assert.equal((await b(guidePath,await guideRequest(b))).unfinished[0].finished,0);
  assert.equal(upstream.requests.at(-1).headers['X-Profile-Id'],'default');
  assert.equal(upstream.requests.at(-1).headers['X-Profile-Token'],undefined);
  await a(poll,await a.start(linkSilo));
  await a(guidePath,request,409);
  upstream.videos.push({type:'movie',content_id:'next',title:'Next',user_state:{played:true}});
  upstream.movies.push({title:'Classic',ratingKey:'11',viewCount:1});
  for (const scope of ['plex','silo','all']) {
    const result=await a(guidePath,{...await guideRequest(a,scope),refresh:true});
    assert.deepEqual(result.sources,{plex:'library',silo:'library'});
    assert.deepEqual(result.unconfirmed.map(item=>item.gap),['Return']);
    assert.deepEqual(result.unfinished,[]);
    assert.deepEqual(result.suggestions,[]);
    assert.doesNotMatch(JSON.stringify(result),/silo:37|[a-f0-9]{64}/);
  }
  assert.deepEqual(upstream.watchpath,[{pathname:'/catalog.json',headers:undefined,body:undefined}]);
  const otherSession=await b(guidePath,await guideRequest(b));
  assert.deepEqual(otherSession.sources,{plex:'signin',silo:'library'});
  const before=upstream.requests.length;
  await a(guidePath,await guideRequest(a));
  assert.equal(upstream.requests.length,before);
  upstream.plexDenied=true;
  const revoked=await a(guidePath,{...await guideRequest(a),refresh:true});
  assert.equal(revoked.sources.silo,'library');
  assert.notEqual(revoked.sources.plex,'library');
  assert.ok(revoked.suggestions.some(p=>p.id==='classic'));
  assert.ok((await a(me)).linked);
});

test('both reconnect directions require the original pair and do not elevate a Silo login', async t => {
  const {client,upstream}=await setup(t,{guide:true});
  const a=client(), b=client();
  await a.silo();
  await a(check,await a.start(linkPlex));
  assert.deepEqual((await a(guidePath,await guideRequest(a))).sources,{plex:'library',silo:'library'});
  await b.plex(2,{offer:false});
  assert.deepEqual((await b(guidePath,await guideRequest(b))).sources,{plex:'library',silo:'signin'});
  upstream.silo='38';
  await b(poll,await b.start(linkSilo),409);
  assert.equal(upstream.logouts,1);
  upstream.silo='37';
  upstream.profiles=[{id:'other',name:'Same',has_pin:false}];
  await b(poll,await b.start(linkSilo),409);
  upstream.profiles=[{id:'default',name:'Same',has_pin:true}];
  const flow=await b.start(linkSilo);
  await b(poll,flow);
  const approval=await b(select,{...flow,id:'default',pin:'1234'});
  assert.equal(approval.reconnected,true);
  assert.deepEqual((await b(guidePath,await guideRequest(b))).sources,{plex:'library',silo:'library'});
  assert.equal(upstream.requests.at(-1).headers['X-Profile-Token'],'private-test-proof');
  upstream.plex=1;
  await a(check,await a.start(linkPlex),409);
  upstream.plex=2;
  assert.ok((await a(check,await a.start(linkPlex))).reconnected);
  assert.equal((await a(me)).isAdmin,false);
  await b(unlink,await b.proof());
  assert.deepEqual((await a(guidePath,await guideRequest(a))).sources,{silo:'library'});
  assert.deepEqual((await b(guidePath,await guideRequest(b))).sources,{plex:'library'});
  await a('/api/logout',{});
  assert.equal(upstream.logouts,4);
});

test('missing Plex server access and restarts keep recaps available without borrowing the owner token',async t=>{
  const {client,upstream,restart}=await setup(t,{guide:true});
  upstream.noServer=true;
  const a=client();
  await a.plex();
  const result=await a(guidePath,await guideRequest(a));
  assert.equal(result.sources.plex,'server');
  assert.equal(upstream.requests.length,0);
  upstream.noServer=false;
  await a.plex(2,{offer:false});
  assert.equal((await a(guidePath,await guideRequest(a))).sources.plex,'library');
  await restart();
  assert.equal((await a(guidePath,await guideRequest(a))).sources.plex,'library');
});

test('Plex can reconnect in place after restart without losing Silo access or changing identity',async t=>{
  const {client,upstream,restart}=await setup(t,{guide:true});
  const a=client(), b=client();
  await a.plex();
  await a(poll,await a.start(linkSilo));
  await restart();
  upstream.plexDenied=true;
  const original=a.jar.get('rv');
  const guide=async()=>a(guidePath,await guideRequest(a));
  assert.deepEqual((await guide()).sources,{plex:'signin',silo:'library'});
  const path='/api/library/plex/start';
  assert.ok((await a(me)).reconnectPlex);
  await b(path,await a.proof(),401);
  await b.silo({offer:false});
  await b(path,await b.proof(),403);
  await a(path,{linkToken:'stale'},409);
  const wrong=await a.start(path);
  upstream.plex=1;
  await a(check,wrong,409);
  assert.equal((await a(me)).isAdmin,false);
  assert.deepEqual((await guide()).sources,{plex:'signin',silo:'library'});
  upstream.plex=2;
  upstream.plexDenied=false;
  const valid=await a.start(path);
  await a(check,{},409);
  assert.deepEqual(await a(check,valid),{ok:true,reconnected:true});
  await a(check,valid,410);
  assert.equal(a.jar.get('rv'),original);
  assert.deepEqual((await guide()).sources,{plex:'library',silo:'library'});
  assert.equal(upstream.logouts,undefined);
  const stale=await a.start(path);
  await b(unlink,await b.proof());
  await a(check,stale,409);
});

for (const action of ['unlink','logout']) test(action+' during a library scan discards in-flight progress', async t => {
  const {client,upstream}=await setup(t,{guide:true});
  const viewer=client();
  await viewer.plex();
  await viewer(poll,await viewer.start(linkSilo));
  const pending=Promise.withResolvers(), received=Promise.withResolvers();
  upstream.waitForScan=()=>{received.resolve();return pending.promise};
  const response=viewer(guidePath,await guideRequest(viewer),409);
  await received.promise;
  if (action==='unlink') await viewer(unlink,await viewer.proof());
  else await viewer('/api/logout',{});
  pending.resolve();
  await response;
  if (action==='unlink') assert.deepEqual((await viewer(guidePath,await guideRequest(viewer))).sources,{plex:'library'});
});
