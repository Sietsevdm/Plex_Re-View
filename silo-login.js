import { createHash, randomBytes } from 'node:crypto';
import { siloBase, siloProfileId } from './silo.js';

const fail = (status, message) => Object.assign(new Error(message), { status });
const expired = () => fail(410, 'This Silo sign-in has expired. Start again for a new code.');
const unavailable = () => fail(502, 'Could not complete sign-in with Silo. Try again later.');
const id = () => randomBytes(32).toString('base64url');
const seconds = n => Number.isSafeInteger(n) && n > 0;
const interval = n => seconds(n) ? Math.min(60, n) : 5;
const sessionTTL = 12 * 60 * 60;

function activationLink(publicBase, suggested, digits) {
  try {
    const link = new URL(publicBase ? publicBase + '/activate' : suggested);
    const local = ['127.0.0.1', 'localhost', '[::1]'].includes(link.hostname);
    if (link.protocol !== 'https:' && !(local && link.protocol === 'http:')) return null;
    if (link.username || link.password || !link.pathname.endsWith('/activate')) return null;
    link.search = new URLSearchParams({ code: digits });
    link.hash = '';
    return link.href;
  } catch { return null; }
}

// The device flow uses only Silo's public and viewer endpoints. The separate
// monitoring key has no part in proving a user's identity.
export function createSiloLogin({ url, publicUrl, fetchImpl = fetch, now = Date.now }) {
  const base = siloBase(url) + '/api/v2/';
  const external = publicUrl && siloBase(publicUrl);
  const attempts = new Map(), sessions = new Map();
  let starts = [];

  async function api(path, body, token) {
    const headers = { Accept: 'application/json' };
    if (token) headers.Authorization = 'Bearer ' + token;
    if (body) headers['Content-Type'] = 'application/json';
    let response;
    try {
      response = await fetchImpl(base + path, {
        method: body ? 'POST' : 'GET', headers, redirect: 'error',
        body: body && JSON.stringify(body), signal: AbortSignal.timeout(10000),
      });
    } catch { throw unavailable(); }
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      if (response.status === 429) {
        const retry = Number(response.headers.get('retry-after'));
        throw fail(429, seconds(retry) ? `Silo is limiting attempts. Try again in ${retry} seconds.` : 'Too many attempts. Try again later.');
      }
      if ([401, 403, 410].includes(response.status)) throw expired();
      throw unavailable();
    }
    if (response.status === 204) return;
    try { return await response.json(); } catch { throw unavailable(); }
  }

  // End just the Silo device session Re-View opened. Never copy a Silo access
  // token or refresh token into a Re-View browser session or onto disk.
  function dispose(pair) {
    if (pair.access) {
      const token = pair.access;
      delete pair.access;
      return api('auth/logout', {}, token).catch(() => {});
    }
    if (!pair.consumed) return api('auth/device/cancel', { device_code: pair.deviceCode }).catch(() => {});
  }

  function cancel(key) {
    const pair = attempts.get(key);
    if (!pair) return;
    attempts.delete(key);
    return dispose(pair);
  }

  function cleanup() {
    for (const [key, pair] of attempts) if (pair.until <= now()) cancel(key);
    for (const [key, viewer] of sessions) if (viewer.until <= now()) sessions.delete(key);
  }
  setInterval(cleanup, 60000).unref();

  async function start(previous, linkToken = null) {
    cleanup();
    starts = starts.filter(at => now() - at < 60000);
    if (attempts.size >= 128 || starts.length >= 30 || sessions.size >= 2048)
      throw fail(429, 'Too many sign-ins in progress. Try again shortly.');
    starts.push(now());
    cancel(previous);
    const secret = randomBytes(32);
    const result = await api('auth/device/start', {
      device_name: linkToken ? 'Re-View (link to Plex)' : 'Re-View', device_platform: 'web',
      binding: createHash('sha256').update(secret).digest('base64url'),
    });
    if (!result || typeof result.device_code !== 'string' || !result.device_code ||
        typeof result.user_code !== 'string' || !/^\d{4}-?\d{4}$/.test(result.user_code) ||
        !seconds(result.expires_in) || result.temporary) throw unavailable();
    const key = id(), wait = interval(result.interval);
    const digits = result.user_code.replace('-', '');
    attempts.set(key, {
      deviceCode: result.device_code, secret: secret.toString('base64url'), linkToken,
      deadline: now() + 1800000, until: now() + Math.min(result.expires_in, 1800) * 1000,
      next: now() + wait * 1000,
    });
    return { key, status: 'pending', interval: wait, userCode: digits.slice(0, 4) + '-' + digits.slice(4),
      verificationUrl: activationLink(external, result.verification_uri_complete || result.verification_uri, digits) };
  }

  async function household(pair) {
    const list = await api('profiles', undefined, pair.access);
    if (!list?.items?.length || !Array.isArray(list.items)) throw unavailable();
    const unique = new Set();
    return list.items.map(p => {
      if (typeof p?.id !== 'string' || !p.id || p.id === '.' || p.id === '..' ||
          unique.has(p.id) || typeof p.has_pin !== 'boolean') throw unavailable();
      unique.add(p.id);
      return { id: p.id, name: typeof p.name === 'string' && p.name.trim() || 'Silo profile', hasPin: p.has_pin };
    });
  }

  const active = pair => attempts.get(pair.key) === pair && pair.until > now();

  function finish(pair, profile) {
    if (!active(pair)) throw expired();
    const profileId = siloProfileId(pair.account, profile.id);
    attempts.delete(pair.key);
    if (pair.retain) {
      pair.retain({ account:pair.account, profile:profile.id, proof:pair.proof,
        access:pair.access, refresh:pair.refresh });
    } else dispose(pair);
    // A second sign-in proves profile ownership once. It must never
    // replace the caller's Plex session or create a Silo login cookie.
    if (pair.linkToken) return { verifiedProfile: profileId };
    const session = 'silo-' + id();
    sessions.set(session, { id: profileId, name: profile.name, until: now() + sessionTTL * 1000 });
    return { status: 'ok', session, ttl: sessionTTL };
  }

  async function poll(pair) {
    if (pair.profiles) return { status: 'profiles', profiles: pair.profiles };
    if (now() < pair.next) return { status: 'pending', interval: Math.ceil((pair.next - now()) / 1000) };
    const result = await api('auth/device/poll', { device_code: pair.deviceCode, binding_secret: pair.secret });
    if (result?.status === 'pending') {
      const extended = Date.parse(result.expires_at);
      if (Number.isFinite(extended)) pair.until = Math.min(pair.deadline, extended);
      if (!active(pair)) throw expired();
      const wait = interval(result.poll_after);
      pair.next = now() + wait * 1000;
      return { status: 'pending', interval: wait };
    }
    if (result?.status === 'denied') throw fail(403, 'Silo sign-in was declined.');
    if (result?.status !== 'approved') throw expired();
    pair.consumed = true;
    const tokens = result.tokens;
    if (typeof tokens?.access_token !== 'string' || !tokens.access_token) throw unavailable();
    pair.access = tokens.access_token;
    pair.refresh = tokens.refresh_token;
    if (!active(pair)) { dispose(pair); throw expired(); }
    if (result.temporary || result.profile_id || !seconds(tokens.expires_in) ||
        typeof tokens.user?.id !== 'string' || !/^\d+$/.test(tokens.user.id)) throw unavailable();
    if (tokens.user.password_change_required) throw fail(403, 'Change your password in Silo before signing in.');
    pair.account = tokens.user.id;
    pair.until = Math.min(pair.deadline, now() + Math.min(tokens.expires_in, 300) * 1000);
    pair.profiles = await household(pair);
    if (!active(pair)) throw expired();
    if (pair.profiles.length === 1 && !pair.profiles[0].hasPin) return finish(pair, pair.profiles[0]);
    return { status: 'profiles', profiles: pair.profiles };
  }

  async function select(pair, { id: selected, pin }) {
    const known = pair.profiles?.find(p => p.id === selected);
    if (!known) throw fail(400, 'Choose one of your Silo profiles.');
    // Check membership and PIN policy again after the user chose a profile.
    const current = (await household(pair)).find(p => p.id === selected);
    if (!current || current.hasPin !== known.hasPin || !active(pair)) throw expired();
    if (current.hasPin) {
      if (typeof pin !== 'string' || !pin || Buffer.byteLength(pin) > 72)
        throw fail(400, 'Enter the PIN for this Silo profile.');
      // PIN checks count towards Silo's lockout. Never replay a failed request.
      const proof = await api('profiles/' + encodeURIComponent(selected) + '/verify-pin', { pin }, pair.access);
      if (proof?.valid !== true || typeof proof.profile_token !== 'string' || !proof.profile_token)
        throw fail(403, 'That profile PIN didn’t match.');
      pair.proof = proof.profile_token;
    }
    return finish(pair, current);
  }

  async function step(key, choice, linkToken = null, retain = null) {
    const pair = attempts.get(key);
    if (!pair || pair.until <= now()) { cancel(key); throw expired(); }
    if (pair.linkToken !== linkToken) throw fail(409, 'Sign-in changed. Start again from your account.');
    if (pair.busy) throw fail(409, 'Silo sign-in is already in progress.');
    pair.busy = true;
    pair.key = key;
    // The callback is server-only. Never add device or profile credentials
    // to the object returned to the browser.
    pair.retain = retain;
    try {
      return await (choice ? select(pair, choice) : poll(pair));
    } catch (error) {
      if (!choice || error.status === 410) cancel(key);
      throw error;
    } finally { pair.busy = false; }
  }

  return {
    start, cancel, step,
    logout: key => sessions.delete(key),
    viewer(key) {
      const viewer = sessions.get(key);
      if (viewer?.until > now()) return viewer;
      sessions.delete(key);
      return null;
    },
  };
}
