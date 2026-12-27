import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import http from 'node:http';
import test from 'node:test';
import { createArtwork } from './artwork.js';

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
async function app(t, { history = rows, respond } = {}) {
  const env = process.env;
  const dir = mkdtempSync(join(tmpdir(), 're-view-artwork-'));
  t.after(() => rmSync(dir, {recursive:true, force:true}));
  process.env = { RE_VIEW_DATA_DIR: dir, SESSION_SECRET: 'test-secret', TAUTULLI_URL: 'https://tautulli.test',
    TAUTULLI_API_KEY: 'test-key', TMDB_READ_TOKEN: 'test-token' };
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
  async function get(url, user = 2, status = 200, method = 'GET', body) {
    const value = user + '.' + (Date.now() + 60000);
    const cookie = user ? 'rv=' + value + '.' + createHmac('sha256', 'test-secret').update('rv' + value).digest('base64url') : '';
    const res = {
      writeHead(code, headers) { this.status = code; this.headers = new Headers(headers); },
      end(body) { this.body = body; },
    };
    const req = body ? [Buffer.from(JSON.stringify(body))] : [];
    await handler(Object.assign(req,{ method, url, headers: { cookie, ...(body && {'content-type':'application/json'}) } }), res);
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
