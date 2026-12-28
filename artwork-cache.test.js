import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createArtwork } from './artwork.js';
import { createArtworkCache, imageType } from './artwork-cache.js';

const poster = readFileSync(new URL('./dev/cinema/assets/dune.jpg', import.meta.url));
const backdrop = readFileSync(new URL('./public/assets/dunes.jpg', import.meta.url));
const logo = readFileSync(new URL('./public/favicon.png', import.meta.url));
const sign = input => createHash('sha256').update(input).digest('hex');
const item = {title:'Private Title', type:'movie', guid:'tmdb://42', thumb:'/library/metadata/88/thumb'};
const cdn = 'https://image.tmdb.org/t/p/';
const photo = cdn + 'w500/poster.jpg';

function volume(t) {
  const directory = mkdtempSync(join(tmpdir(), 're-view-images-'));
  t.after(() => rmSync(directory, {recursive:true, force:true}));
  const root = join(directory, 'tmdb-artwork-v1');
  const images = () => readdirSync(root).filter(name => name.endsWith('.img')).map(name => join(root, name));
  return {directory, root, images};
}

test('TMDB files survive a restart and are shared only after resolving a viewer’s own reference', async t => {
  const {directory, root, images} = volume(t);
  const files = new Map([
    ['/t/p/w500/poster.jpg', poster], ['/t/p/w185/poster.jpg', poster],
    ['/t/p/original/frame.jpg', backdrop], ['/t/p/w1280/frame.jpg', poster], ['/t/p/w500/logo.png', logo],
  ]);
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (input, options) => {
    const url = new URL(input);
    if (url.hostname === 'api.themoviedb.org') {
      if (url.pathname.endsWith('/images')) return Response.json({logos:[{file_path:'/logo.png'}]});
      return Response.json({id:42, poster_path:'/poster.jpg', backdrop_path:'/frame.jpg', credits:{
        crew:[{id:7, name:'Director', job:'Director', profile_path:'/poster.jpg'}],
      }});
    }
    calls.push([url.hostname, url.pathname, options.redirect, options.headers]);
    return new Response(files.get(url.pathname));
  });
  async function visit(viewer) {
    const art = createArtwork({sign, directory, token:'test-token'});
    const ref = art.register(viewer)(item, {seconds:120, episodes:[]});
    const alt = art.register('other')(item);
    const [credits] = await art.spotlight(viewer, [ref]);
    const person = new URL(credits.directors[0].profilePath, 'http://local.test').searchParams.get('ref');
    assert.equal(await art.get('other', person, 'person'), null);
    assert.equal(await art.get('other', ref, 'thumb'), null);
    const results = await Promise.all([
      art.get(viewer, ref, 'thumb'), art.get('other', alt, 'thumb'),
      art.get(viewer, ref, 'preview'), art.get('other', alt, 'art'),
      art.get(viewer, ref, 'logo'), art.get(viewer, person, 'person'),
    ]);
    assert.deepEqual(results.map(r => r.data), [poster, poster, poster, backdrop, logo, poster]);
    assert.ok(results.every(r => r.source === 'tmdb'));
    assert.equal(results[2].size, 'w1280');
    assert.equal(results[3].size, 'original');
    assert.equal(results[4].type, 'image/png');
    art.clear();
    assert.deepEqual((await art.get(viewer, ref, 'thumb')).data, poster);
  }
  await visit('viewer-one');
  await visit('viewer-two');
  assert.deepEqual(calls.sort(), [...files.keys()].map(path => ['image.tmdb.org', path, 'error', {}]).sort());
  assert.equal(images().length, files.size);
  for (const name of readdirSync(root)) {
    assert.match(name, /^[a-f0-9]{64}\.[a-f0-9]{64}\.img$/);
    assert.ok([...files.values()].some(file => file.equals(readFileSync(join(root, name)))));
    if (process.platform !== 'win32') {
      assert.equal(statSync(join(root, name)).mode & 0o077, 0);
      assert.equal(statSync(root).mode & 0o077, 0);
    }
  }
});

test('broken, oversized or timed out TMDB responses and all Plex fallbacks stay off disk', async t => {
  const {directory, images} = volume(t);
  const failures = [
    () => new Response('<svg onload="bad"/>', {headers:{'content-type':'image/jpeg'}}),
    () => new Response(poster.subarray(0, 1000)),
    () => new Response(poster, {status:206}),
    () => new Response(poster, {headers:{'content-length':String(poster.length + 20)}}),
    () => new Response(logo, {headers:{'content-length':String(17 * 1024 * 1024)}}),
    () => { throw new DOMException('Unavailable', 'TimeoutError'); },
  ];
  let attempts = 0, plex = 0;
  t.mock.method(globalThis, 'fetch', async input => {
    const url = new URL(input);
    if (url.hostname === 'api.themoviedb.org') return Response.json({id:42, poster_path:'/poster.jpg'});
    if (url.hostname === 'plex.test') { plex++; return new Response(logo); }
    const fail = failures[attempts++];
    return fail ? fail() : new Response(poster);
  });
  const art = createArtwork({directory, token:'test', sign, tautulliUrl:() => 'https://plex.test/thumbnail'});
  const ref = art.register('me')(item);
  for (let n = 0; n < failures.length; n++) {
    const result = await art.get('me', ref, 'thumb');
    assert.equal(result.source, 'plex');
    assert.deepEqual(result.data, logo);
    assert.equal(images().length, 0);
  }
  assert.equal(plex, failures.length);
  assert.equal((await art.get('me', ref, 'thumb')).source, 'tmdb');
  assert.deepEqual(readFileSync(images()[0]), poster);
  assert.equal(attempts, failures.length + 1);
});

test('a concurrent preview shares the fallback size without caching it as an original', async t => {
  const {directory} = volume(t);
  let ready = false;
  const calls = [];
  t.mock.method(globalThis, 'fetch', async input => {
    const url = new URL(input);
    if (url.hostname === 'api.themoviedb.org') return Response.json({id:42, backdrop_path:'/frame.jpg'});
    calls.push(url.pathname);
    if (url.pathname.includes('original')) return ready ? new Response(backdrop) : new Response(null, {status:503});
    return new Response(poster);
  });
  const art = createArtwork({directory, token:'test', sign});
  const ref = art.register('me')(item);
  const both = await Promise.all(['preview','art','art'].map(kind => art.get('me', ref, kind)));
  assert.ok(both.every(file => file.size === 'w1280' && file.data.equals(poster)));
  ready = true;
  const original = await art.get('me', ref, 'art');
  assert.equal(original.size, 'original');
  assert.deepEqual(original.data, backdrop);
  assert.deepEqual(calls.sort(), ['/t/p/original/frame.jpg', '/t/p/original/frame.jpg', '/t/p/w1280/frame.jpg']);
});

test('disk hits verify bytes, expire and recover cleanly from missing and unfinished writes', async t => {
  const {directory, root, images} = volume(t);
  let calls = 0;
  const download = async () => { calls++; return {data:poster, type:'image/jpeg'}; };
  const start = () => createArtworkCache({directory, download});
  const load = start();
  await load(photo);
  const [file] = images();
  const damaged = Buffer.from(poster);
  damaged[1024] ^= 0xff; // header, length and end marker remain intact
  assert.equal(imageType(damaged), 'image/jpeg');
  writeFileSync(file, damaged);
  assert.deepEqual((await load(photo)).data, poster);
  assert.equal(calls, 2);
  rmSync(file);
  await load(photo);
  assert.equal(calls, 3);
  const old = new Date(Date.now() - 31 * 86400000);
  utimesSync(file, old, old);
  writeFileSync(join(root, 'tmdb-' + randomUUID() + '.tmp'), 'incomplete');
  writeFileSync(join(root, 'unrelated.tmp'), 'unrelated');
  assert.deepEqual((await start()(photo)).data, poster);
  assert.equal(calls, 4);
  assert.equal(readdirSync(root).length, 2);
  assert.equal(readFileSync(join(root,'unrelated.tmp'), 'utf8'), 'unrelated');
  writeFileSync(file, damaged);
  const offline = createArtworkCache({directory, download:async () => null});
  assert.equal(await offline(photo), null);
  assert.deepEqual(images(), []);
});

test('concurrent cache writes and a reduced budget respect the byte cap and retain recent hits', async t => {
  const {directory, images} = volume(t);
  const calls = [];
  const download = async url => { calls.push(url); return {data:backdrop, type:'image/jpeg'}; };
  const budget = 1024 * 1024, count = Math.floor(budget / backdrop.length);
  const urls = Array.from({length:count + 1}, (_,i) => cdn + 'original/' + i + '.jpg');
  const load = createArtworkCache({directory, cacheMB:'1', download});
  await load(urls[0]);
  await load(urls[1]);
  await Promise.all(urls.slice(2, count).map(load));
  await load(urls[0]); // promote this file before adding one more
  await load(urls[count]);
  await load(urls[0]);
  assert.equal(calls.length, count + 1);
  await load(urls[1]);
  assert.equal(calls.length, count + 2);
  assert.equal(images().length, count);
  const larger = createArtworkCache({directory, cacheMB:'2', download});
  await Promise.all(urls.map(larger));
  assert.equal(images().length, count + 1);
  const smaller = createArtworkCache({directory, cacheMB:'1', download});
  await Promise.all(urls.map(smaller));
  assert.equal(images().length, count);
  assert.ok(images().reduce((n, file) => n + statSync(file).size, 0) <= budget);
});

test('off, unavailable or read-only storage does not prevent deduplication or subsequent retries', async t => {
  const {directory, root} = volume(t);
  const warnings = [];
  t.mock.method(console, 'warn', msg => warnings.push(msg));
  let downloads = 0;
  const download = async () => { downloads++; return {data:poster, type:'image/jpeg'}; };
  async function check(cacheMB) {
    const load = createArtworkCache({directory, cacheMB, download});
    const result = await Promise.all([load(photo), load(photo)]);
    assert.deepEqual(result.map(r => r.data), [poster, poster]);
    assert.deepEqual((await load(photo)).data, poster);
    for (const url of ['https://plex.test/image.jpg', photo + '?token=private', cdn + 'w500/../file.jpg', cdn + 'w500/a.svg'])
      assert.equal(await load(url), null);
  }
  await check('0');
  assert.equal(downloads, 2);
  assert.deepEqual(readdirSync(directory), []);
  writeFileSync(root, 'occupied');
  await check();
  assert.equal(downloads, 4);
  assert.equal(warnings.length, 1);
  assert.equal(readFileSync(root, 'utf8'), 'occupied');
});
