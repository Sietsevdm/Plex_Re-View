import assert from 'node:assert/strict';
import test from 'node:test';
import { createTmdb } from './tmdb.js';

const series = { type: 'tv', title: 'Breaking Bad' };
const show = { name: series.title, poster_path: '/poster.jpg', backdrop_path: '/wide.jpg' };
const images = {
  thumb: 'https://image.tmdb.org/t/p/w500/poster.jpg',
  art: 'https://image.tmdb.org/t/p/w1280/wide.jpg',
};

function mockApi(t, ...responses) {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (input, options) => {
    calls.push({ url: new URL(input), ...options });
    const reply = responses.shift();
    if (reply instanceof Error) throw reply;
    return reply instanceof Response ? reply : Response.json(reply);
  });
  return calls;
}

test('TMDB is optional and receives no requests without a credential or valid lookup', async t => {
  const calls = mockApi(t);
  assert.equal(await createTmdb({ token: '  ' }).lookup(series), null);
  const api = createTmdb({ apiKey: 'key' });
  assert.equal(await api.lookup({ type: 'person', title: 'Test' }), null);
  assert.equal(await api.lookup({ type: 'tv', guid: 'plex://episode/123' }), null);
  assert.equal(calls.length, 0);
});

test('one server-side search resolves both sizes for all viewers, with token preferred', async t => {
  const calls = mockApi(t, { results: [show] }, { results: [show] });
  const api = createTmdb({ token: 'token', apiKey: 'key' });
  const a = api.lookup({ ...series, thumb: '/library/metadata/1/thumb' });
  const b = api.lookup({ ...series, art: '/library/metadata/2/art' });
  assert.equal(a, b);
  assert.deepEqual(await a, images);
  assert.deepEqual(await api.lookup(series), images);
  assert.equal(calls.length, 1);
  const { url, headers, signal, redirect } = calls[0];
  assert.equal(url.href, 'https://api.themoviedb.org/3/search/tv?query=Breaking+Bad');
  assert.equal(headers.Authorization, 'Bearer token');
  assert.ok(signal instanceof AbortSignal);
  assert.equal(redirect, 'error');
  api.clear();
  await api.lookup(series);
  assert.equal(calls.length, 2);
});

test('search checks original title, release year, TV premiere and country without guessing remakes', async t => {
  const movies = [
    { title: 'Solaris', release_date: '2002-11-27', poster_path: '/other.jpg' },
    { title: 'Solaris', original_title: 'Солярис', release_date: '1972-03-20', ...show },
  ];
  const tv = [
    { name: 'The Office', first_air_date: '2001-07-09', origin_country: ['GB'], poster_path: '/other.jpg' },
    { ...show, name: 'The Office', first_air_date: '2005-03-24', origin_country: ['US'] },
  ];
  const calls = mockApi(t, { results: movies }, { results: movies }, { results: tv }, { results: tv }, { results: tv });
  const api = createTmdb({ apiKey: 'key' });
  assert.equal(await api.lookup({ type: 'movie', title: 'Solaris' }), null);
  assert.deepEqual(await api.lookup({ type: 'movie', title: 'СОЛЯРИС', year: 1972 }), images);
  assert.equal(calls[1].url.searchParams.get('api_key'), 'key');
  assert.equal(calls[1].headers.Authorization, undefined);
  assert.equal(calls[1].url.searchParams.get('primary_release_year'), '1972');
  assert.deepEqual(await api.lookup({ type: 'tv', title: 'The Office (2005)' }), images);
  assert.equal(calls[2].url.searchParams.get('first_air_date_year'), '2005');
  assert.deepEqual(await api.lookup({ type: 'tv', title: 'The Office (US)' }), images);
  assert.equal(calls[3].url.searchParams.get('query'), 'The Office');
  assert.equal(await api.lookup({ type: 'tv', title: 'Office' }), null);
});

test('Plex and Tautulli IDs resolve in the correct namespace before title search', async t => {
  const calls = mockApi(t, show, { tv_results: [show] }, { movie_results: [show] },
    new Response(null, { status: 404 }), { results: [show] });
  const api = createTmdb({ token: 'token' });
  assert.deepEqual(await api.lookup({ type: 'movie', guid: 'com.plexapp.agents.themoviedb://123?lang=en' }), images);
  assert.deepEqual(await api.lookup({ type: 'tv', guid: 'com.plexapp.agents.thetvdb://456/2/3?lang=en' }), images);
  assert.deepEqual(await api.lookup({ type: 'movie', guid: ['plex://movie/123', 'imdb://tt789'] }), images);
  assert.deepEqual(await api.lookup({ ...series, guid: 'tmdb://123' }), images);
  assert.deepEqual(calls.map(({ url }) => url.pathname + url.search), [
    '/3/movie/123', '/3/find/456?external_source=tvdb_id', '/3/find/tt789?external_source=imdb_id',
    '/3/tv/123', '/3/search/tv?query=Breaking+Bad',
  ]);
});

test('invalid CDN paths are discarded independently for poster and backdrop', async t => {
  mockApi(t, { ...show, poster_path: '//elsewhere.test/abc.jpg' },
    { ...show, backdrop_path: '/../file.jpg' }, { poster_path: '/abc.svg', backdrop_path: '/abc.jpg?query' });
  const api = createTmdb({ token: 'token' });
  const byId = id => api.lookup({ type: 'movie', guid: 'tmdb://' + id });
  assert.deepEqual(await byId(1), { ...images, thumb: null });
  assert.deepEqual(await byId(2), { ...images, art: null });
  assert.equal(await byId(3), null);
});

test('temporary failures expire quickly and successful matches expire after one day', async t => {
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const calls = mockApi(t, new Error('timeout'), { results: [show] }, { results: [] });
  const api = createTmdb({ token: 'token' });
  assert.equal(await api.lookup(series), null);
  assert.equal(await api.lookup(series), null);
  assert.equal(calls.length, 1);
  now += 61000;
  assert.deepEqual(await api.lookup(series), images);
  now += 86400000;
  assert.equal(await api.lookup(series), null);
  assert.equal(calls.length, 3);
});

test('429 pauses all lookups until Retry-After even across cache refreshes', async t => {
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const calls = mockApi(t, new Response(null, { status: 429, headers: { 'Retry-After': '10' } }), { results: [show] });
  const api = createTmdb({ token: 'token' });
  assert.equal(await api.lookup(series), null);
  api.clear();
  now += 9000;
  assert.equal(await api.lookup({ type: 'movie', title: 'Solaris' }), null);
  assert.equal(calls.length, 1);
  now += 1000;
  assert.deepEqual(await api.lookup(series), images);
});
