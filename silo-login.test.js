import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createSiloLogin } from './silo-login.js';

const url = 'https://silo.test/prefix/api/v2/admin';
const alex = { id: 'default', name: 'Alex', has_pin: false };
const locked = { id: 'profile.2', name: 'Sam', has_pin: true };
const approved = { status: 'approved', temporary: false, profile_id: '', tokens: {
  access_token: 'private-access', refresh_token: 'private-refresh', expires_in: 3600,
  user: { id: '9007199254740993', role: 'admin', password_change_required: false },
} };

function fixture({ poll = approved, profiles = [alex, locked], publicUrl, verify, activation } = {}) {
  let time = Date.now();
  const calls = [];
  const login = createSiloLogin({ url, publicUrl, now: () => time, fetchImpl: async (target, options) => {
    const path = target.slice('https://silo.test/prefix/api/v2/'.length);
    const body = options.body && JSON.parse(options.body);
    calls.push({ path, body, method: options.method, auth: options.headers.Authorization, redirect: options.redirect });
    switch (path) {
      case 'auth/device/start':
        return Response.json({ device_code: 'private-device', user_code: '1234-5678', interval: 5, expires_in: 900,
          verification_uri_complete: activation || 'https://public.test/activate?code=12345678' }, { status: 201 });
      case 'auth/device/poll':
        return Response.json(typeof poll === 'function' ? await poll() : poll);
      case 'auth/device/cancel': return Response.json({ status: 'canceled' });
      case 'profiles': return Response.json({ items: profiles });
      case 'profiles/profile.2/verify-pin':
        if (verify) return verify(body);
        return Response.json(body.pin === '0000' ? { valid: true, profile_token: 'private-pin' } : { valid: false });
      case 'auth/logout':
        return new Response(null, { status: 204 });
      default: throw new Error('Unexpected request');
    }
  } });
  const advance = ms => { time += ms; };
  async function begin() {
    const result = await login.start();
    advance(5000);
    return result.key;
  }
  return { login, calls, advance, begin };
}

test('device approval uses a bound one-time request, observes polling delays, and exposes only safe profiles', async () => {
  let pending = true;
  const { login, calls, advance } = fixture({ poll: () => pending ? { status: 'pending', poll_after: 7 } : approved });
  const { key, ...code } = await login.start();
  assert.deepEqual(code, { status: 'pending', userCode: '1234-5678', interval: 5, verificationUrl: 'https://public.test/activate?code=12345678' });
  assert.equal((await login.step(key)).interval, 5);
  assert.equal(calls.length, 1);
  advance(5000);
  assert.equal((await login.step(key)).interval, 7);
  pending = false;
  advance(7000);
  assert.deepEqual(await login.step(key), { status: 'profiles', profiles: [
    { id: 'default', name: 'Alex', hasPin: false }, { id: 'profile.2', name: 'Sam', hasPin: true },
  ] });
  assert.ok(calls.every(request => request.redirect === 'error'));
  assert.ok(calls.slice(0, 3).every(request => !request.auth));
  const secret = Buffer.from(calls[1].body.binding_secret, 'base64url');
  assert.equal(createHash('sha256').update(secret).digest('base64url'), calls[0].body.binding);
  assert.equal(calls[3].auth, 'Bearer private-access');
  await assert.rejects(login.step(key, { id: 'somebody-else' }), { status: 400 });
  await assert.rejects(login.step(key, { id: 'profile.2', pin: '1234' }), { status: 403 });
  const result = await login.step(key, { id: 'profile.2', pin: '0000' });
  assert.equal(result.status, 'ok');
  assert.equal(login.viewer(result.session).id, 'silo:9007199254740993:profile.2');
  assert.equal(calls.at(-1).path, 'auth/logout');
  assert.equal(calls.at(-1).auth, 'Bearer private-access');
  await assert.rejects(login.step(key), { status: 410 });
  advance(result.ttl * 1000);
  assert.equal(login.viewer(result.session), null);
});

test('one unlocked profile signs in directly and logout revokes the opaque session', async () => {
  const { login, begin } = fixture({ profiles: [alex] });
  const result = await login.step(await begin());
  assert.equal(login.viewer(result.session).name, 'Alex');
  assert.doesNotMatch(result.session, /private|default|9007199254740993/);
  login.logout(result.session);
  assert.equal(login.viewer(result.session), null);
});

test('PIN checks never retry and Silo lockout, changed PIN requirements and vanished profiles are respected', async () => {
  const profiles = [alex, locked];
  const { login, calls, begin } = fixture({ profiles, verify: () =>
    new Response('private failure', { status: 429, headers: { 'Retry-After': '112' } }) });
  const key = await begin();
  await login.step(key);
  await assert.rejects(login.step(key, { id: locked.id, pin: '0000' }), { status: 429, message: /112 seconds/ });
  assert.equal(calls.filter(c => c.path.endsWith('verify-pin')).length, 1);
  profiles[0] = { ...alex, has_pin: true };
  await assert.rejects(login.step(key, { id: alex.id }), { status: 410 });
  const next = await begin();
  await login.step(next);
  profiles.pop();
  await assert.rejects(login.step(next, { id: locked.id, pin: '0000' }), { status: 410 });
});

test('cancellation wins over in-flight approval and cleans up the Silo device session', async () => {
  let finish;
  const { login, begin, calls } = fixture({ poll: () => new Promise(resolve => { finish = resolve; }) });
  const key = await begin();
  const response = login.step(key);
  await assert.rejects(login.step(key), { status: 409 });
  await login.cancel(key);
  finish(approved);
  await assert.rejects(response, { status: 410 });
  assert.deepEqual(calls.map(c => c.path), ['auth/device/start', 'auth/device/poll', 'auth/device/cancel', 'auth/logout']);
  await assert.rejects(login.step(key), { status: 410 });
});

test('sign-in rejects expired, denied, temporary, password-change and unverifiable approvals', async () => {
  for (const poll of [{ status: 'denied' }, { status: 'consumed' }, { ...approved, temporary: true },
    { ...approved, tokens: { ...approved.tokens, user: { id: '1', password_change_required: true } } },
    { ...approved, tokens: { ...approved.tokens, user: { id: 33 } } }]) {
    const { login, begin } = fixture({ poll });
    const key = await begin();
    await assert.rejects(login.step(key));
    await assert.rejects(login.step(key), { status: 410 });
  }
  const { login, begin, advance } = fixture();
  const key = await begin();
  advance(901000);
  await assert.rejects(login.step(key), { status: 410 });
});

test('activation uses the configured public URL and strips unrelated query parameters and unsafe links', async () => {
  const { login } = fixture({ publicUrl: 'https://view.example/silo/', activation: 'http://container:8090/activate?extra=private' });
  assert.equal((await login.start()).verificationUrl, 'https://view.example/silo/activate?code=12345678');
  for (const activation of ['javascript:alert(1)', 'http://container:8090/activate', 'https://user@domain.test/activate']) {
    assert.equal((await fixture({ activation }).login.start()).verificationUrl, null);
  }
});
