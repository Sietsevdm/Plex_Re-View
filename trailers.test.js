import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import test from 'node:test';

const desktop = '/trailers/re-view.mp4', mobile = '/trailers/re-view-mobile.mp4';

test('only the two sign-in trailers stream publicly, with cache validation and seeking', async t => {
  const dir = await fs.mkdtemp(join(tmpdir(), 're-view-trailer-'));
  const env = process.env;
  t.after(async () => {
    process.env = env;
    await fs.rm(dir, { recursive: true, force: true });
  });
  process.env = { RE_VIEW_DATA_DIR: dir, SESSION_SECRET: 'test-secret',
    TAUTULLI_URL: 'http://tautulli.test', TAUTULLI_API_KEY: 'test-key' };
  let handler;
  t.mock.method(http, 'createServer', fn => { handler = fn; return { listen() {} }; });
  await import('./server.js?trailers');

  // Use small, recognisable byte sequences without reading either full MP4.
  const files = new Map();
  for (const [url, contents] of [[desktop, '0123456789'], [mobile, 'ABCDEFGHIJ']]) {
    const file = join(dir, url.split('/').pop());
    await fs.writeFile(file, contents);
    files.set(new URL('./public' + url, import.meta.url).href, file);
  }
  const open = fs.open;
  const calls = t.mock.method(fs, 'open', url => open(files.get(url.href)));
  async function request(url, headers = {}, method = 'GET') {
    const chunks = [];
    const res = new Writable({ write(chunk, _, done) { chunks.push(chunk); done(); } });
    res.writeHead = (status, values) => {
      res.status = status;
      res.headers = new Headers(values);
      res.headersSent = true;
      return res;
    };
    await handler({ url, method, headers }, res);
    return { status:res.status, headers:res.headers, body:Buffer.concat(chunks).toString() };
  }
  assert.equal((await request('/trailers/other.mp4')).status, 404);
  assert.equal((await request(desktop, {}, 'POST')).status, 404);
  assert.equal(calls.mock.callCount(), 0);

  const info = await request(desktop, {}, 'HEAD');
  assert.equal(info.status, 200);
  assert.equal(info.body, '');
  assert.equal(info.headers.get('content-type'), 'video/mp4');
  assert.equal(info.headers.get('accept-ranges'), 'bytes');
  assert.equal(info.headers.get('content-length'), '10');
  const tag = info.headers.get('etag');
  assert.ok(tag);
  assert.equal((await request(desktop, { 'if-none-match':tag })).status, 304);
  const fresh = await request(desktop, { 'if-range':'"stale"', range:'bytes=3-' });
  assert.equal(fresh.status, 200);
  assert.equal(fresh.body, '0123456789');
  const probe = await request(desktop + '?v=1', { range:'bytes=0-1', 'if-range':tag });
  assert.equal(probe.status, 206);
  assert.equal(probe.headers.get('content-range'), 'bytes 0-1/10');
  assert.equal(probe.headers.get('content-length'), '2');
  assert.equal(probe.body, '01');
  for (const range of ['bytes=7-', 'bytes=-3', 'bytes=7-100']) {
    const slice = await request(mobile, { range });
    assert.equal(slice.status, 206);
    assert.equal(slice.headers.get('content-range'), 'bytes 7-9/10');
    assert.equal(slice.body, 'HIJ');
  }
  for (const range of ['bytes=10-', 'bytes=5-3', 'bytes=-0']) {
    const invalid = await request(mobile, { range });
    assert.equal(invalid.status, 416);
    assert.equal(invalid.headers.get('content-range'), 'bytes */10');
    assert.equal(invalid.body, '');
  }
  await fs.unlink(join(dir, 're-view.mp4'));
  assert.equal((await request(desktop)).status, 404);
});
