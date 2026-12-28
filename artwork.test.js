import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import http from 'node:http';
import test from 'node:test';
import { createArtwork } from './artwork.js';
import { profileStore } from './sources.js';

const users = [{ user_id: 1, username: 'Admin', is_admin: 1 }, { user_id: 2, username: 'Viewer' }];
const start = Date.parse('2025-03-01T12:00Z') / 1000;
const rows = users.flatMap(({ user_id }) => [
  // The episode's title, key and release year do not identify the series.
  { user_id, started: start, duration: 9000, media_type: 'episode', title: 'Felina', year: 2013,
    rating_key: 10, grandparent_title: 'Breaking Bad', full_title: 'Breaking Bad - S05E16' },
  { user_id, started: start + 10000, duration: 600, media_type: 'movie', title: 'Arrival', year: 2016, rating_key: 21 },
  { user_id, started: start + 20000, duration: 7200, media_type: 'movie', title: 'Dune', year: 2021, rating_key: 20 },
]);
const poster = readFileSync(new URL('./dev/cinema/assets/dune.jpg', import.meta.url));
const backdrop = readFileSync(new URL('./public/assets/dunes.jpg', import.meta.url));
const plex = readFileSync(new URL('./public/favicon.png', import.meta.url));
const results = {
  'Breaking Bad': { id: 1396, name: 'Breaking Bad', first_air_date: '2008-01-20', poster_path: '/a.jpg', backdrop_path: '/b.jpg' },
  Dune: { id: 438631, title: 'Dune', release_date: '2021-10-22', poster_path: '/a.jpg', backdrop_path: null },
  Arrival: { id: 329865, title: 'Arrival', release_date: '2016-11-11', poster_path: '/corrupt.jpg' },
};

// Exercise the real request handler without opening ports or using local credentials.
async function app(t, { history = rows, respond, linked = false } = {}) {
  const env = process.env;
  const dir = mkdtempSync(join(tmpdir(), 're-view-artwork-'));
  t.after(() => rmSync(dir, {recursive:true, force:true}));
  process.env = { RE_VIEW_DATA_DIR: dir, SESSION_SECRET: 'test-secret', TAUTULLI_URL: 'https://tautulli.test',
    TAUTULLI_API_KEY: 'test-key', TMDB_READ_TOKEN: 'test-token' };
  if (linked) {
    process.env.SILO_URL = 'https://silo.test';
    process.env.SILO_API_KEY = 'test-monitor';
    profileStore(dir, process.env.TAUTULLI_URL, process.env.SILO_URL).link('2', 'silo:9:alex');
  }
  t.after(() => { process.env = env; });
  let handler;
  t.mock.method(http, 'createServer', fn => { handler = fn; return { listen() {} }; });
  const requests = [], plexPaths = [], responses = new Map();
  t.mock.method(globalThis, 'fetch', async (input, options) => {
    const request = new Request(input, options);
    const { origin, pathname, searchParams } = new URL(request.url);
    requests.push(request);
    const reply = respond?.(new URL(request.url));
    if (reply) return reply;
    if (origin === 'https://tautulli.test') {
      const cmd = searchParams.get('cmd');
      if (cmd === 'pms_image_proxy') {
        plexPaths.push(searchParams.get('img'));
        return new Response(plex, { headers: { 'content-type': 'image/png' } });
      }
      const data = { get_users: users, get_history: { data: history }, get_server_friendly_name: 'Cinema' }[cmd];
      return Response.json({ response: { result: 'success', data } });
    }
    if (origin === 'https://api.themoviedb.org') {
      const title = searchParams.get('query');
      const type = title === 'Breaking Bad' ? 'tv' : 'movie';
      if (pathname === '/3/search/' + type && results[title]) return Response.json({ results: [results[title]] });
    }
    if (origin === 'https://image.tmdb.org') {
      const bytes = { 'a.jpg': poster, 'b.jpg': backdrop, 'corrupt.jpg': 'invalid data' }[pathname.split('/').at(-1)];
      if (bytes) return new Response(bytes, { headers: { 'content-type': 'image/jpeg' } });
    }
    return new Response(null, { status: 404 });
  });
  await import('./server.js?test=' + encodeURIComponent(t.name));
  async function get(url, user = 2, status = 200, method = 'GET', body, headers = {}) {
    const value = user + '.' + (Date.now() + 60000);
    const cookie = user ? 'rv=' + value + '.' + createHmac('sha256', 'test-secret').update('rv' + value).digest('base64url') : '';
    const res = {
      setHeader(key, value) { this[key] = value; },
      writeHead(code, headers) { this.status = code; this.headers = new Headers(headers); },
      end(body) { this.body = body; },
    };
    const req = body ? [Buffer.from(JSON.stringify(body))] : [];
    await handler(Object.assign(req,{ method, url, headers: { cookie, ...headers, ...(body && {'content-type':'application/json'}) } }), res);
    assert.equal(res.status, status, url);
    responses.set(url, res.headers);
    if (res.headers.get('content-type').includes('json')) {
      assert.doesNotMatch(res.body, /test-token|test-key|test-secret/);
      return JSON.parse(res.body);
    }
    if (url.startsWith('/api/')) assert.match(res.headers.get('cache-control'), /private/);
    return Buffer.from(res.body);
  }
  return { get, requests, plexPaths, responses };
}

const image = (ref, kind = 'thumb') => '/api/img?' + new URLSearchParams({ ref, kind });
const recap = '/api/wrapped?year=2025';

test('spotlight weights only verified title credits, protects headshots and shares lookups', async t => {
  const history = rows.map(r => r.media_type === 'episode' ? {...r, parent_media_index:5, media_index:16} : r);
  const director = { id:1, name:'Director', job:'Director', profile_path:'/d.jpg' };
  const actor = { id:2, name:'Actor', gender:2, profile_path:'/../no.jpg' };
  const actress = { id:3, name:'Actress', gender:1 };
  const credits = { cast:[actor, actress, actor, {id:5,name:'Unknown gender',gender:0}],
    crew:[director, {...actor,job:'Assistant Director'}, director] };
  const { get, requests, responses } = await app(t, { history, respond:url=>{
    if(url.pathname==='/3/movie/438631') return Response.json({credits,
      production_countries:[{iso_3166_1:'US'},{iso_3166_1:'CA'},{iso_3166_1:'US'},null]});
    if(url.pathname==='/3/tv/1396') return Response.json({
      origin_country:['GB','fr',null], production_countries:[{iso_3166_1:'DE'}],
      created_by:[director], credits,
    });
    if(url.pathname==='/3/tv/1396/season/5') return Response.json({
      season_number:5, credits:{cast:[actor]}, episodes:[
        {season_number:5,episode_number:15,crew:[director]},
        {season_number:5,episode_number:16,crew:[{id:7,name:'Episode director',job:'Director'}],
          guest_stars:[actor,actress]},
      ],
    });
    if(url.pathname==='/t/p/w185/d.jpg') return new Response(poster);
  }});
  const d=await get(recap);
  const refs=d.highlights.titles.slice(0,2).map(item=>item.artRef);
  const post=(refs,user=2,status=200)=>get('/api/spotlight',user,status,'POST',{refs});
  await post(refs,null,401);
  await post(Array(21).fill(refs[0]),2,400);
  await post(['Dune'],2,400);
  await get('/api/spotlight',2,400,'POST',{refs,seconds:1000});
  await get('/api/spotlight?server=silo',2,400,'POST',{refs});
  const board=await get('/api/leaderboard?year=2025');
  const before = requests.length;
  assert.deepEqual(await post(refs,1),{enabled:true,titles:[null,null]});
  assert.deepEqual(await post([board.movies[0].artRef]),{enabled:true,titles:[null]});
  assert.equal(requests.length,before);
  const [a,b]=await Promise.all([post(refs),post(refs)]);
  assert.deepEqual(a,b);
  const [show,movie]=a.titles;
  assert.deepEqual(show.countries,['GB']);
  assert.deepEqual(show.directors,[{id:7,name:'Episode director',seconds:9000}]);
  assert.deepEqual(show.actors,[{id:2,name:'Actor',seconds:9000}]);
  assert.deepEqual(show.actresses,[{id:3,name:'Actress',seconds:9000}]);
  assert.deepEqual(movie.countries,['US','CA']);
  assert.equal(movie.castSeconds,7200);
  assert.equal(movie.directorSeconds,7200);
  assert.equal(movie.directors.length,1);
  assert.deepEqual(movie.actors,[{id:2,name:'Actor',seconds:7200}]);
  const path=movie.directors[0].profilePath;
  assert.match(path,/^\/api\/img\?ref=[\w-]{43}&kind=person$/);
  assert.equal(requests.filter(r=>r.url.includes('append_to_response=credits')).length,3);
  await get(path,null,401);
  await get(path,1,404);
  await get('/api/img?src=/library/metadata/20/thumb&kind=person',2,400);
  assert.deepEqual(await get(path),poster);
  assert.equal(responses.get(path).get('x-artwork-source'),'tmdb');
  assert.equal(requests.at(-1).headers.get('authorization'),null);
});

test('spotlight respects per-year timing, bounds season reads, skips unknown episodes and handles partial failures', async t => {
  const seasons=[];
  t.mock.method(globalThis,'fetch',async target=>{
    const url=new URL(target);
    if(url.pathname==='/3/tv/50') return Response.json({id:50,origin_country:['CA']});
    const n=Number(url.pathname.split('/').at(-1));
    seasons.push(n);
    if(n===4) return new Response(null,{status:503});
    return Response.json({season_number:n,episodes:[{season_number:n,episode_number:1,
      crew:[{id:10,name:'Lee',job:'Director'}]}]});
  });
  const sign=value=>createHmac('sha256','test').update(value).digest('hex');
  const art=createArtwork({sign,token:'test'}), register=art.register('me');
  const item={type:'tv',title:'Series',guid:'tmdb://50'};
  const ref=register(item,{seconds:1600,episodes:[1,2,3,4,5].map(season=>({season,episode:1,seconds:season*100}))});
  const other=register(item,{seconds:7,episodes:[{season:2,episode:1,seconds:7}]});
  assert.notEqual(ref,other);
  const [title,second,untimed]=await art.spotlight('me',[ref,other,register(item)]);
  assert.equal(untimed,null);
  assert.equal(second.directors[0].seconds,7);
  assert.equal(title.directors[0].seconds,1000);
  assert.equal(title.directorSeconds,1000);
  assert.equal(title.castSeconds,0);
  assert.deepEqual(seasons.sort(),[2,3,4,5]);
  const disabled=createArtwork({sign});
  const noToken=disabled.register('me')(item,{seconds:7,episodes:[]});
  assert.deepEqual(await disabled.spotlight('me',[noToken]),[null]);
  assert.equal(seasons.length,4);
});

test('spotlight ranks the entire cast before limiting the response, and ignores repeated title references', async t => {
  const cast = ids => ids.map(id=>({id,name:'Person '+id,gender:1}));
  const details = [cast([1,2,3,4,5,6,7]), cast([7]), cast([8])];
  const calls = [];
  t.mock.method(globalThis,'fetch',async target=>{
    const url = new URL(target);
    calls.push(url.href);
    const id = Number(url.pathname.split('/').at(-1));
    if(url.searchParams.get('append_to_response')==='credits')
      return Response.json({credits:{cast:details[id-1]}});
    return Response.json({id,poster_path:'/movie.jpg'});
  });
  const art=createArtwork({sign:s=>s, token:'test'});
  const refs=[100,10,5].map((seconds,i)=>art.register('me')(
    {type:'movie',guid:'tmdb://'+(i+1)}, {seconds,episodes:[]}));
  const titles=await art.spotlight('me',[...refs,refs[1]]);
  assert.deepEqual(titles[0].actresses.map(p=>p.id),[7,1,2,3,4]);
  assert.deepEqual(titles[1],titles[3]);
  assert.deepEqual(titles[2].actresses,[]);
  assert.equal(titles[2].coverage.actresses,true);
  assert.equal(titles[2].coverage.actors,false);
  assert.equal(calls.length,6);
});

test('slow metadata and a TMDB rate limit do not block an already matched poster', async t => {
  let release, started;
  const pending=new Promise(resolve=>{ release=resolve; });
  const requested=new Promise(resolve=>{ started=resolve; });
  const { get,requests }=await app(t,{respond:url=>{
    if(url.pathname==='/3/movie/438631') { started(); return pending; }
  }});
  const d=await get(recap);
  const ref=d.highlights.titles.find(item=>item.title==='Dune').artRef;
  const metadata=get('/api/spotlight',2,200,'POST',{refs:[ref]});
  await requested;
  assert.deepEqual(await get(image(ref)),poster);
  release(new Response(null,{status:429,headers:{'retry-after':'60'}}));
  const result=await metadata;
  assert.equal(result.titles[0].directorSeconds,0);
  assert.deepEqual(await get(image(ref)),poster);
  assert.equal(requests.filter(r=>new URL(r.url).pathname==='/3/search/movie').length,1);
});

test('unlink during a spotlight lookup prevents delivery and invalidates the combined references', async t => {
  const now=Date.now();
  t.mock.method(Date,'now',()=>now);
  let release, started;
  const pending=new Promise(resolve=>{ release=resolve; });
  const requested=new Promise(resolve=>{ started=resolve; });
  const {get}=await app(t,{linked:true,respond:url=>{
    if(url.pathname==='/3/movie/438631') { started(); return pending; }
  }});
  const {linkToken}=await get('/api/me');
  const {highlights}=await get(recap+'&server=plex');
  const refs=[highlights.titles.find(item=>item.title==='Dune').artRef];
  const request=get('/api/spotlight',2,409,'POST',{refs});
  await requested;
  await get('/api/link/unlink',2,200,'POST',{linkToken});
  release(Response.json({credits:{cast:[{id:5,name:'Actor',gender:2}]}}));
  await request;
  assert.deepEqual(await get('/api/spotlight',2,200,'POST',{refs}),{enabled:true,titles:[null]});
});

test('on this day shares private history reads, filters unrelated profiles and retains partial results', async t => {
  const now=new Date();
  t.mock.method(Date,'now',()=>now.getTime());
  const day=new Date(now.getFullYear()-1,now.getMonth(),now.getDate(),12);
  if(day.getMonth()!==now.getMonth()) return t.skip('No matching anniversary on leap day');
  let plexReads=0,siloReads=0;
  const {get}=await app(t,{linked:true,respond:url=>{
    if (url.searchParams.get('cmd')==='get_history') {
      plexReads++;
      assert.equal(url.searchParams.get('user_id'),'2');
      const sample={started:day.getTime()/1000,media_type:'movie',title:'Own film',duration:3600,user_id:2};
      return Response.json({response:{result:'success',data:{recordsFiltered:2,data:[
        sample,{...sample,user_id:1,duration:9000,title:'Other viewer'}]}}});
    }
    if (url.hostname==='silo.test' && url.pathname.endsWith('/playback-history')) {
      siloReads++;
      assert.equal(url.searchParams.get('user_id'),'9');
      assert.equal(url.searchParams.get('profile_id'),'alex');
      const sample={user_id:9,profile_id:'alex',session_id:'1',media_type:'movie',media_title:'Second film',
        started_at:day.toISOString(),ended_at:new Date(day.getTime()+7200e3).toISOString(),played_seconds:7200};
      return Response.json({items:[sample,{...sample,profile_id:'sam',media_title:'Other profile',played_seconds:9000}],
        page:{has_more:true}}); // no next cursor, keep only the trusted partial result
    }
  }});
  const route='/api/on-this-day';
  await get(route,null,401);
  await get(route+'?user=2',1,403);
  await get(route+'?scope=all&server=plex',2,400);
  await get(route+'?scope=no',2,400);
  const headers={'x-review-viewer':(await get('/api/me')).healthToken};
  const read=url=>get(url,2,200,'GET',null,headers);
  await get(route,2,409);
  await get(route,1,409,'GET',null,headers);
  await get(recap,1,409,'GET',null,headers);
  assert.equal(plexReads,0);
  const plex=await read(route+'?scope=plex');
  assert.equal(plex.items[0].title,'Own film');
  assert.equal(plex.partial,false);
  assert.equal(siloReads,0);
  const combined=await read(route);
  assert.equal(combined.partial,true);
  assert.deepEqual(combined.items.map(i=>i.title),['Second film']);
  const silo=await read(route+'?server=silo');
  assert.deepEqual(silo,combined);
  assert.equal(plexReads,1);
  assert.equal(siloReads,1);
});

test('signing out while the homepage loads also invalidates pending account and recap reads', async t => {
  const now=Date.now();
  t.mock.method(Date,'now',()=>now);
  const account=Promise.withResolvers(), history=Promise.withResolvers(), resume=Promise.withResolvers();
  const {get}=await app(t,{respond:url=>{
    const cmd=url.searchParams.get('cmd');
    if(cmd!=='get_server_friendly_name' && cmd!=='get_history') return;
    const lookup=cmd==='get_history'?history:account;
    lookup.resolve();
    return resume.promise.then(()=>Response.json({response:{result:'success',
      data:lookup===history?{data:rows}:'Cinema'}}));
  }});
  const me=get('/api/me',2,401), recapRequest=get(recap,2,401);
  await Promise.all([account.promise,history.promise]);
  await get('/api/logout',2,200,'POST',{});
  resume.resolve();
  await Promise.all([me,recapRequest]);
});

test('on this day never delivers an in-flight reply to a signed-out browser', async t => {
  const now=Date.now();
  t.mock.method(Date,'now',()=>now);
  let release, started;
  const pending=new Promise(resolve=>{ release=resolve; });
  const requested=new Promise(resolve=>{ started=resolve; });
  const {get}=await app(t,{respond:url=>{
    if(url.searchParams.get('cmd')==='get_history') { started(); return pending; }
  }});
  await get('/api/on-this-day?scope=silo',2,400);
  const headers={'x-review-viewer':(await get('/api/me')).healthToken};
  const request=get('/api/on-this-day?scope=all',2,401,'GET',null,headers);
  await requested;
  await get('/api/logout',2,200,'POST',{});
  release(Response.json({response:{result:'success',data:{recordsFiltered:0,data:[]}}}));
  await request;
  await get('/api/on-this-day',2,401);
});

test('credits resolve only the signed-in viewer’s recap references and cache verified TMDB details', async t => {
  let lookups=0;
  const { get } = await app(t, {respond:url=>{
    if(url.pathname==='/3/movie/438631'){
      lookups++;
      return Response.json({genres:[{name:'Adventure'},{name:'Drama'},null,{name:' '}]});
    }
  }});
  const d=await get(recap);
  const ref=d.movies.top.find(t=>t.title==='Dune').artRef;
  const post=(refs,viewer=2,code=200)=>get('/api/genres',viewer,code,'POST',{refs});
  await post([ref],null,401);
  await post(['Dune'],2,400);
  await post(Array(11).fill(ref),2,400);
  assert.deepEqual(await post([ref],1),{genres:[[]]});
  assert.equal(lookups,0);
  assert.deepEqual(await post([ref]),{genres:[['Adventure','Drama']]});
  await post([ref]);
  assert.equal(lookups,1);
});

test('credits can use matching library metadata without TMDB and ignore recycled Plex keys', async () => {
  const art=createArtwork({sign:s=>s,tautulliUrl:()=> 'data:application/json,' + encodeURIComponent(JSON.stringify({
    response:{data:{rating_key:'7',title:'Arrival',year:2016,media_type:'movie',genres:['Mystery',{tag:'Drama'}]}},
  }))});
  const register=art.register('me'), item={type:'movie',title:'Arrival',year:2016,art:'/library/metadata/7/art'};
  const refs=[register(item),register({...item,year:2026}),register({...item,title:'Other'}),register({...item,type:'tv'})];
  assert.deepEqual(await art.genres('me',refs),[['Mystery','Drama'],[],[],[]]);
});

test('the app loads the atmosphere script before the chapter player', async t => {
  const { get, responses } = await app(t);
  const html = (await get('/', null)).toString();
  assert.match(html, /src="\/atmosphere\.js"[\s\S]+src="\/cinema\.js"/);
  const script = await get('/atmosphere.js', null);
  assert.match(responses.get('/atmosphere.js').get('content-type'), /^text\/javascript/);
  assert.ok(script.length > 0);
});

test('real chapter routes serve the chapter illustrations without exposing demo posters', async t => {
  const { get, responses } = await app(t);
  for (const img of [
    'night-owl', 'back-from-grave', 'comfort-show', 'rewatch-king',
    'graveyard-empty', 'graveyard-lone', 'graveyard', 'graveyard-crowded', 'graveyard-overflow',
    'transcode-relaxed', 'transcode-balanced', 'transcode-mild', 'transcode', 'transcode-overloaded',
  ]) {
    const path = '/assets/' + img + '.jpg';
    const bytes = await get(path, null);
    assert.equal(responses.get(path).get('content-type'), 'image/jpeg');
    assert.equal(bytes.subarray(0, 3).toString('hex'), 'ffd8ff');
  }
  await get('/assets/parasite.jpg', null, 404);
  await get('/assets/graveyard-extra.jpg', null, 404);
  await get('/assets/transcode-extra.jpg', null, 404);
});

test('top shows recover ambiguous titles using series metadata, then TMDB gallery before Plex', async t => {
  const titles = ['Silo', 'Elementary', 'Vikings'];
  const history = users.flatMap(({ user_id }) => titles.map((title, i) => ({
    ...rows[0], user_id, grandparent_title: title, grandparent_rating_key: 100 + i,
    rating_key: 201 + i, parent_rating_key: 301 + i, guid: 'plex://episode/example',
    started: start + 3600 * i, duration: 3600 - i, year: 2025,
  })));
  const metadataKeys = [];
  const { get, requests, plexPaths, responses } = await app(t, { history, respond({ pathname, searchParams }) {
    if (searchParams.get('cmd') === 'get_metadata') {
      const key = searchParams.get('rating_key');
      metadataKeys.push(key);
      return Response.json({ response: { data: {
        rating_key: key, media_type: 'show', title: titles[key - 100],
        year: key === '100' ? '2023' : '2013',
        guids: key === '100' ? ['imdb://tt999', 'tmdb://123'] : ['plex://show/example'],
      } } });
    }
    if (pathname === '/3/search/tv') {
      const name = searchParams.get('query');
      const series = { id: 456, name, first_air_date: '2013-03-03', poster_path: '/a.jpg', backdrop_path: '/b.jpg' };
      return Response.json({ results: name === 'Elementary' ? [{...series, poster_path: null}] :
        [series, { ...series, id: 789, first_air_date: '1992-11-01', poster_path: '/other.jpg' }] });
    }
    if (pathname === '/3/tv/123') return Response.json({ id: 123, poster_path: '/a.jpg', backdrop_path: '/b.jpg' });
    if (pathname === '/3/tv/456/images') return Response.json({ posters: [{file_path:'/a.jpg'}] });
  } });
  const [a, b] = await Promise.all([get(recap, 1), get(recap, 2)]);
  assert.deepEqual(b.binge.titles.map(t => t.title), titles);
  const urls = b.shows.top.map(s => image(s.artRef));
  const images = await Promise.all([...urls.map(url => get(url)), get(image(a.binge.titles[0].artRef), 1),
    get(image(b.backdrops[0].artRef, 'art'))]);
  assert.deepEqual(images, [poster, poster, poster, poster, backdrop]);
  for (const url of urls) assert.equal(responses.get(url).get('x-artwork-source'), 'tmdb');
  assert.deepEqual(metadataKeys.sort(), ['100', '102']);
  assert.equal(requests.filter(r => r.url.endsWith('/3/tv/123')).length, 1);
  assert.ok(requests.some(r => r.url.includes('first_air_date_year=2013')));
  assert.ok(!requests.some(r => r.url.includes('first_air_date_year=2025')));
  assert.deepEqual(plexPaths, []);
});

test('rejected credentials explain Plex fallback and refresh can recover the same image URL', async t => {
  let blocked = true;
  const warnings = [];
  t.mock.method(console, 'warn', msg => warnings.push(msg));
  const { get, responses } = await app(t, { respond({ host }) {
    if (blocked && host === 'api.themoviedb.org') return new Response(null, {status:401});
  } });
  const w = await get(recap);
  const url = image(w.movies.top[0].artRef);
  assert.deepEqual(await get(url), plex);
  assert.equal(responses.get(url).get('x-artwork-fallback'), 'credentials-rejected');
  assert.equal(responses.get(url).get('cache-control'), 'private, no-store');
  assert.deepEqual(warnings, ['TMDB artwork fallback to Plex (credentials-rejected)']);
  blocked = false;
  await get('/api/admin/refresh', 1, 200, 'POST');
  assert.deepEqual(await get(url), poster);
  assert.equal(responses.get(url).get('x-artwork-fallback'), null);
  assert.equal(responses.get(url).get('x-artwork-source'), 'tmdb');
});

test('TMDB artwork is shared across the recap and leaderboard, with Plex fallback per image', async t => {
  const { get, requests, plexPaths } = await app(t);
  for (const id of [1, 2]) assert.equal((await get('/api/me', id)).tmdbEnabled, true);
  const w = await get(recap);
  const board = await get('/api/leaderboard?year=2025');
  for (const item of [w.first, w.last, ...w.shows.top, ...w.movies.top, ...w.backdrops, ...board.shows, ...board.movies]) {
    assert.ok(item.artRef, item.title);
  }
  const [show, movie] = w.backdrops;
  assert.equal(w.first.artRef, show.artRef);
  assert.equal(w.last.artRef, movie.artRef);
  assert.deepEqual(w.twin.sharedRefs, [show.artRef, movie.artRef, w.movies.top[1].artRef]);
  assert.deepEqual(await get(image(show.artRef, 'art')), backdrop);
  assert.deepEqual(await get(image(w.first.artRef)), poster);
  assert.deepEqual(await get(image(w.twin.sharedRefs[0])), poster);
  assert.deepEqual(await get(image(board.shows[0].artRef)), poster);
  assert.deepEqual(await get(image(movie.artRef)), poster);
  assert.deepEqual(plexPaths, []);
  assert.deepEqual(await get(image(movie.artRef, 'art')), plex);
  assert.deepEqual(await get(image(w.movies.top[1].artRef)), plex);
  assert.deepEqual(plexPaths, ['/library/metadata/20/art', '/library/metadata/21/thumb']);
  assert.ok(requests.some(r => r.url.endsWith('/corrupt.jpg')));
  const series = requests.filter(r => new URL(r.url).pathname === '/3/search/tv');
  assert.equal(series.length, 1);
  assert.doesNotMatch(series[0].url, /first_air_date_year/);
  for (const r of requests) {
    const api = new URL(r.url).origin === 'https://api.themoviedb.org';
    assert.equal(r.headers.get('authorization'), api ? 'Bearer test-token' : null);
    assert.ok(!r.url.includes('test-token'));
  }
});

test('poster tiles share viewer-authorized title matches and use a separate cached w185 image', async t => {
  const { get, requests, plexPaths, responses } = await app(t, { respond({ pathname }) {
    if (pathname === '/t/p/w185/a.jpg') return new Response(poster);
    if (pathname === '/t/p/w500/a.jpg') return new Response(backdrop);
  } });
  const { artRef } = (await get(recap)).movies.top[0];
  const tile = image(artRef, 'tile'), thumb = image(artRef);
  const before = requests.length;
  await get(tile, null, 401);
  await get(tile, 1, 404);
  await get('/api/img?src=/library/metadata/20/thumb&kind=tile', 2, 400);
  assert.equal(requests.length, before);
  assert.deepEqual(await Promise.all([get(tile), get(thumb), get(tile)]), [poster, backdrop, poster]);
  assert.deepEqual(await get(tile), poster);
  await get(tile, 1, 404);
  assert.equal(responses.get(thumb).get('x-artwork-size'), null);
  assert.deepEqual(requests.slice(before).map(r => new URL(r.url).pathname).sort(),
    ['/3/search/movie','/t/p/w185/a.jpg','/t/p/w500/a.jpg']);
  assert.deepEqual(plexPaths, []);
});

test('tiles use w185 gallery alternatives, then small Plex thumbs if TMDB has no usable poster', async t => {
  const { get, requests, plexPaths, responses } = await app(t, { respond({ pathname }) {
    if (pathname === '/3/tv/1396/images') return Response.json({posters:[{file_path:'/alternate.jpg'}]});
    if (pathname === '/t/p/w185/a.jpg') return new Response(null, {status:404});
    if (pathname === '/t/p/w185/alternate.jpg') return new Response(poster);
  } });
  const {shows, movies} = await get(recap);
  const show = image(shows.top[0].artRef, 'tile');
  const movie = image(movies.top[1].artRef, 'tile');
  assert.deepEqual(await get(show), poster);
  assert.equal(responses.get(show).get('x-artwork-source'), 'tmdb');
  assert.equal(responses.get(show).get('x-artwork-size'), 'w185');
  assert.equal(responses.get(show).get('cache-control'), 'private, max-age=86400');
  assert.deepEqual(await get(movie), plex);
  assert.equal(responses.get(movie).get('x-artwork-source'), 'plex');
  assert.equal(responses.get(movie).get('cache-control'), 'private, no-store');
  assert.deepEqual(plexPaths, ['/library/metadata/21/thumb']);
  const urls = requests.map(r => new URL(r.url));
  assert.deepEqual(urls.filter(u => u.hostname === 'image.tmdb.org').map(u => u.pathname),
    ['/t/p/w185/a.jpg', '/t/p/w185/alternate.jpg', '/t/p/w185/corrupt.jpg']);
  const proxy = urls.find(u => u.searchParams.get('cmd') === 'pms_image_proxy').searchParams;
  assert.equal(proxy.get('width'), '185');
  assert.equal(proxy.get('height'), '278');
});

test('movie and TV backdrops use original TMDB files, including gallery art, while previews stay smaller', async t => {
  const { get, requests, plexPaths, responses } = await app(t, { respond({ pathname }) {
    if (pathname === '/3/movie/438631/images') return Response.json({ backdrops:[{file_path:'/gallery.jpg'}] });
    if (pathname === '/t/p/original/gallery.jpg') return new Response(backdrop);
    if (pathname === '/t/p/w1280/b.jpg') return new Response(poster);
  } });
  const [show, movie] = (await get(recap)).backdrops;
  const preview = image(show.artRef, 'preview');
  await get(preview, 1, 404);
  await get(preview, null, 401);
  assert.deepEqual(await get(preview), poster);
  assert.equal(responses.get(preview).get('x-artwork-size'), 'w1280');
  assert.equal(responses.get(preview).get('cache-control'), 'private, max-age=86400');
  for (const item of [show, movie]) {
    const url = image(item.artRef, 'art');
    assert.deepEqual(await get(url), backdrop);
    assert.equal(responses.get(url).get('x-artwork-source'), 'tmdb');
    assert.equal(responses.get(url).get('x-artwork-size'), 'original');
    assert.equal(responses.get(url).get('cache-control'), 'private, max-age=86400');
  }
  assert.deepEqual(requests.map(r => new URL(r.url).pathname).filter(p => p.startsWith('/t/p/')),
    ['/t/p/w1280/b.jpg', '/t/p/original/b.jpg', '/t/p/original/gallery.jpg']);
  assert.deepEqual(plexPaths, []);
});

test('oversized originals fall back briefly to the same frame and a retry recovers full quality', async t => {
  let blocked = true;
  const { get, requests, responses, plexPaths } = await app(t, { respond({ pathname }) {
    if (blocked && pathname === '/t/p/original/b.jpg')
      return new Response(backdrop, {headers:{'content-length': String(17 * 1024 * 1024)}});
  } });
  const url = image((await get(recap)).backdrops[0].artRef, 'art');
  assert.deepEqual(await get(url), backdrop);
  assert.equal(responses.get(url).get('x-artwork-size'), 'w1280');
  assert.equal(responses.get(url).get('cache-control'), 'private, max-age=300');
  blocked = false;
  assert.deepEqual(await get(url), backdrop);
  assert.equal(responses.get(url).get('x-artwork-size'), 'original');
  assert.deepEqual(requests.map(r => new URL(r.url).pathname).filter(p => p.startsWith('/t/p/')),
    ['/t/p/original/b.jpg', '/t/p/w1280/b.jpg', '/t/p/original/b.jpg']);
  assert.deepEqual(plexPaths, []);
});

test('unreadable backdrops retry the gallery at original size before falling back to Plex', async t => {
  let available = true;
  const history = rows.map(r => r.media_type === 'episode' ? {...r, grandparent_rating_key: 42} : r);
  const { get, requests, responses } = await app(t, { history, respond({ pathname }) {
    if (pathname === '/3/tv/1396/images') return Response.json({backdrops:[{file_path:available ? '/next.jpg' : '/missing.jpg'}]});
    if (pathname === '/t/p/original/next.jpg' && available) return new Response(backdrop);
    if (pathname.startsWith('/t/p/')) return new Response('invalid');
  } });
  const url = image((await get(recap)).backdrops[0].artRef, 'art');
  assert.deepEqual(await get(url), backdrop);
  assert.equal(responses.get(url).get('x-artwork-size'), 'original');
  assert.deepEqual(requests.map(r => new URL(r.url).pathname).filter(p => p.startsWith('/t/p/')),
    ['/t/p/original/b.jpg', '/t/p/w1280/b.jpg', '/t/p/original/next.jpg']);
  available = false;
  // The downloaded frame is still usable. A catalog refresh can change
  // the public path and must not serve old artwork for the new URL.
  assert.deepEqual(await get(url), backdrop);
  assert.equal(requests.filter(r => r.url.endsWith('/next.jpg')).length, 1);
  await get('/api/admin/refresh', 1, 200, 'POST');
  assert.deepEqual(await get(url), plex);
  assert.equal(responses.get(url).get('x-artwork-source'), 'plex');
  assert.equal(responses.get(url).get('x-artwork-size'), null);
});

test('spotlight logos require a viewer reference and only serve verified TMDB images', async t => {
  const logo = readFileSync(new URL('./public/Re-View.png', import.meta.url));
  const { get, requests, plexPaths, responses } = await app(t, { respond({ pathname }) {
    if (pathname === '/3/tv/1396/images') return Response.json({ logos: [
      { file_path: '/bad.png' }, { file_path: '/logo.png' },
    ] });
    if (pathname === '/t/p/w500/bad.png') return new Response('<svg />', { headers: { 'content-type': 'image/png' } });
    if (pathname === '/t/p/w500/logo.png') return new Response(logo);
  } });
  const [show, movie] = (await get(recap)).backdrops;
  const url = image(show.artRef, 'logo');
  const before = requests.length;
  await get(url, null, 401);
  await get(url, 1, 404);
  await get('/api/img?src=/library/metadata/20/thumb&kind=logo', 2, 400);
  assert.equal(requests.length, before);
  assert.deepEqual(await get(url), logo);
  assert.equal(responses.get(url).get('content-type'), 'image/png');
  assert.equal(responses.get(url).get('x-artwork-source'), 'tmdb');
  assert.equal(responses.get(url).get('cache-control'), 'private, max-age=86400');
  await get(image(movie.artRef, 'logo'), 2, 404);
  assert.deepEqual(plexPaths, []);
  assert.ok(!requests.some(r => new URL(r.url).searchParams.get('cmd') === 'search'));
});

test('recaps and artwork references belong to their signed-in owner, including for admins', async t => {
  const { get, requests } = await app(t);
  await get(recap + '&user=1', 2, 403);
  const viewer = await get(recap, 2);
  await get(recap + '&user=2', 1, 403);
  const admin = await get(recap, 1);
  const url = image(admin.first.artRef);
  const before = requests.length;
  await get(url, null, 401);
  await get(url, 2, 404);
  await get(image(viewer.first.artRef), 1, 404);
  await get(image('unknown'), 2, 404);
  await get('/api/img?src=https://example.com/image.jpg', 2, 400);
  assert.equal(requests.length, before);
  assert.deepEqual(await get(url, 1), poster);
  assert.deepEqual(await get('/api/img?src=/library/metadata/20/thumb'), plex);
});

test('Plex alone handles a stale series key, including simultaneous poster and backdrop requests', async t => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (input, options) => {
    const url = new URL(input);
    const query = url.searchParams;
    calls.push({url, options});
    if (url.host === 'plex.test' && url.pathname === '/library/metadata/42/thumb') return new Response(plex);
    if (query.get('cmd') === 'search') return Response.json({
      response: { data: { results_list: { show: [{ title: 'Breaking Bad', rating_key: '42' }] } } },
    });
    if (query.get('img') === '/library/metadata/42/art') return new Response(backdrop);
    return Response.json({ error: 'missing' });
  });
  const art = createArtwork({
    sign: () => 'reference', plexUrl: 'https://plex.test/', plexToken: 'plex-only',
    tautulliUrl: (cmd, params) => 'https://tautulli.test/?' + new URLSearchParams({cmd,...params}),
  });
  assert.equal(art.enabled,false);
  const ref = art.register('2')({type:'tv',title:'Breaking Bad',
    thumb:'/library/metadata/5/thumb/123',art:'/library/metadata/5/art'});
  assert.equal(await art.get('2', ref, 'logo'), null);
  assert.equal(calls.length, 0);
  const [cover, wide] = await Promise.all(['thumb','art'].map(kind => art.get('2',ref,kind)));
  assert.deepEqual(cover.data,plex);
  assert.deepEqual(wide.data,backdrop);
  assert.equal(calls.filter(({url})=>url.searchParams.get('cmd')==='search').length,1);
  for (const {url,options} of calls) {
    assert.ok(['tautulli.test','plex.test'].includes(url.host));
    assert.equal(options.headers?.['X-Plex-Token'],url.host==='plex.test'?'plex-only':undefined);
    assert.equal(options.redirect,'error');
  }
});
