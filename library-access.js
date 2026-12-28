import { readLibrary } from './library-readers.js';
import { seasonsFor } from './watchpath.js';
import { siloBase } from './silo.js';

// These are viewer requests. Neither server's owner/monitoring key is an
// input, and credentials must never follow an upstream redirect.
async function json(url, headers, signal, body) {
  const response = await fetch(url, {
    headers: { Accept: 'application/json', ...headers, ...(body && { 'Content-Type':'application/json' }) },
    redirect:'error', signal:AbortSignal.any([signal, AbortSignal.timeout(12000)]),
    ...(body && { method:'POST', body:JSON.stringify(body) }),
  });
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    throw Object.assign(new Error('Library unavailable'), { code:response.status });
  }
  return response.json();
}

// Exchange the verified Plex sign-in for access to exactly the configured
// server. Don't retain a plex.tv account token or use a URL from discovery.
async function plexServerKey(base, headers, token) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const signal = AbortSignal.timeout(12000);
    try {
      const [identity, resources] = await Promise.all([
        json(base + '/identity', headers, signal),
        json('https://plex.tv/api/v2/resources?includeHttps=1', { ...headers, 'X-Plex-Token':token }, signal),
      ]);
      const machine = identity?.MediaContainer?.machineIdentifier;
      if (typeof machine !== 'string' || !machine || !Array.isArray(resources)) return { issue:'discovery' };
      const resource = resources.find(r => r?.clientIdentifier === machine);
      return typeof resource?.accessToken === 'string' && resource.accessToken
        ? { key:resource.accessToken, machine } : { issue:'server' };
    } catch (error) {
      if ([401,403].includes(error.code)) return { issue:'signin' };
      if (error.code >= 400 && error.code < 500) break;
    }
  }
  return { issue:'discovery' };
}

const plexFailure = issue => Object.assign(new Error('Plex server access unavailable'), { issue });

export function plexAccess(url, headers, token) {
  const base = url.replace(/\/+$/, '');
  let credentials, listener;
  const resolved = plexServerKey(base, headers, token).then(result => {
    if (result.key) {
      credentials = result;
      listener?.({ ...credentials });
    }
    listener = undefined;
    return result;
  });
  return {
    // The sign-in response and server discovery can complete in either order.
    onCredentials(callback) {
      if (credentials) callback({ ...credentials });
      else listener = callback;
    },
    async open(signal) {
      const {key, issue} = await resolved;
      if (!key) throw plexFailure(issue);
      return path => json(base + path, { ...headers, 'X-Plex-Token':key }, signal);
    },
  };
}

// Check the configured server before each restored scan. A failed discovery
// must not pin the reader to a transient outage or send a key to another PMS.
export function restorePlexAccess(url, headers, {key, machine}) {
  const base = url.replace(/\/+$/, '');
  const client = Object.fromEntries(Object.entries(headers).filter(([name]) =>
    !/^(?:x-plex-token|authorization|cookie)$/i.test(name)));
  return {
    onCredentials() {}, // A restored server key never rotates.
    async open(signal) {
      if (typeof key !== 'string' || !key || typeof machine !== 'string' || !machine) throw plexFailure('signin');
      signal.throwIfAborted();
      let id;
      try {
        const identity = await json(base + '/identity', client, signal);
        id = identity?.MediaContainer?.machineIdentifier;
      } catch (error) {
        throw plexFailure([401,403].includes(error.code) ? 'signin' : 'discovery');
      }
      if (typeof id !== 'string' || !id) throw plexFailure('discovery');
      if (id !== machine) throw plexFailure('server');
      return path => json(base + path, { ...client, 'X-Plex-Token':key }, signal);
    },
  };
}

// Keep the device credentials bound to the approved account and profile.
// Only the profile proof is reusable. Never retain or replay a PIN.
export function siloAccess(url, { account, profile, proof, access, refresh }) {
  const base = siloBase(url) + '/api/v2';
  const profileHeaders = { 'X-Profile-Id':profile, ...(proof && { 'X-Profile-Token':proof }) };
  let renewing, listener, closed = false;
  const publish = () => listener?.({ account, profile, proof, access, refresh });
  const active = () => {
    if (closed) throw Object.assign(new Error('Silo session closed'), { code:401 });
  };
  async function renew(signal) {
    const tokens = await json(base + '/auth/refresh', {}, signal, { refresh_token:refresh });
    if (typeof tokens?.access_token !== 'string' || !tokens.access_token || tokens.temporary ||
        (tokens.profile_id && tokens.profile_id !== profile) ||
        (tokens.refresh_token != null && typeof tokens.refresh_token !== 'string') ||
        tokens.user?.password_change_required || (tokens.user?.id != null && String(tokens.user.id) !== account))
      throw Object.assign(new Error('Invalid Silo session'), { code:401 });
    access = tokens.access_token;
    refresh = tokens.refresh_token || refresh;
    publish();
  }
  return {
    onCredentials(callback) {
      active();
      listener = callback;
      publish();
    },
    async open(signal) {
      async function get(path, headers = profileHeaders) {
        active();
        signal.throwIfAborted();
        const key = access;
        const read = () => json(base + path, { ...headers, Authorization:'Bearer ' + access }, signal);
        try { return await read(); }
        catch (error) {
          if (closed || error.code !== 401 || !refresh) throw error;
          if (key === access) {
            renewing ??= renew(signal).finally(() => { renewing = null; });
            await renewing;
          }
          active();
          signal.throwIfAborted();
          return read();
        }
      }
      const list = await get('/profiles', {});
      if (!list.items?.some(p => p.id === profile && p.has_pin === !!proof))
        throw Object.assign(new Error('Silo profile changed'), { code:403 });
      return get;
    },
    async close() {
      closed = true;
      listener = undefined;
      await renewing?.catch(() => {});
      await fetch(base + '/auth/logout', {
        method:'POST', headers:{ Authorization:'Bearer ' + access, 'Content-Type':'application/json' },
        body:'{}', redirect:'error', signal:AbortSignal.timeout(5000),
      }).catch(() => {});
    },
  };
}

// Access belongs to this particular authenticated browser session. A stored
// account link alone never grants library access. A cache entry contains only
// title and progress data from one verified identity.
export function librarySessions({store, restore, invalidate} = {}) {
  const sessions = new Map();
  const keyOf = cookie => store && cookie ? store.key(cookie) : cookie;
  function remove(key, id) {
    const session = sessions.get(key);
    if (!session) return;
    for (const [owner, grant] of session) {
      if (id && id !== owner) continue;
      session.delete(owner);
      invalidate?.(key);
      grant.stop.abort();
      void grant.reader.close?.();
      store?.forget(key, owner);
    }
    if (!session.size) sessions.delete(key);
  }
  function install(key, {id, until, secondary, checkedAt, credentials}, reader) {
    if (!sessions.has(key)) sessions.set(key, new Map());
    const provider = id.startsWith('silo:') ? 'silo' : 'plex';
    const grant = {id, provider, reader, secondary, until, checkedAt, credentials, stop:new AbortController()};
    sessions.get(key).set(id, grant);
    // Restored Silo readers immediately publish their existing credentials.
    // Only write back new credentials and subsequent token rotations.
    let restoring = !!credentials;
    reader.onCredentials?.(next => {
      if (grant.stop.signal.aborted || grant.until <= Date.now()) return;
      grant.credentials = next;
      if (!restoring) store?.save(key, grant);
    });
    restoring = false;
  }
  for (const [key, saved] of store?.grants() || []) install(key, saved, restore(saved));
  function expire() {
    for (const [key, session] of sessions) {
      for (const [id, grant] of session) {
        if (grant.until <= Date.now()) remove(key, id);
        else if (grant.cache?.until <= Date.now()) delete grant.cache;
      }
    }
  }
  setInterval(expire, 60000).unref();

  async function scan(grant, catalog) {
    const denied = new AbortController();
    const signal = AbortSignal.any([grant.stop.signal, denied.signal, AbortSignal.timeout(60000)]);
    const fail = code => ({ id:grant.id, issue:[401,403].includes(code) ? 'signin' : 'unavailable' });
    try {
      const request = await grant.reader.open(signal);
      const get = async path => {
        try { return await request(path); }
        catch (error) {
          if ([401,403].includes(error.code)) denied.abort();
          throw error;
        }
      };
      const result = await readLibrary(grant.provider, get, row => seasonsFor(catalog, row), signal);
      if (denied.signal.aborted) return fail(401);
      if (result.partial && !result.rows.length && !result.seen?.length) return fail();
      return { ...result, id:grant.id };
    } catch (error) {
      if (error.issue) return { id:grant.id, issue:error.issue };
      return fail(error.code);
    }
  }
  return {
    drop(cookie, id) { remove(keyOf(cookie), id); },
    connected(cookie, id) {
      const grant = sessions.get(keyOf(cookie))?.get(id);
      return !!grant && grant.until > Date.now() && !grant.needsSignIn;
    },
    unlink(plex, silo) {
      for (const [key, session] of sessions) {
        for (const id of [plex, silo]) if (session.get(id)?.secondary) remove(key, id);
      }
    },
    attach(cookie, id, reader, secondary = false) {
      const key = store ? store.enrol(cookie) : cookie;
      remove(key, id);
      // Reinstalling an existing grant on startup leaves its saved guide intact.
      invalidate?.(key);
      if (sessions.size >= 2048 && !sessions.has(key)) remove(sessions.keys().next().value);
      // Linking or reconnecting either provider never extends the browser session.
      const until = Number(cookie.split('.')[1]);
      install(key, {id, secondary, until}, reader);
    },
    async read(cookie, ids, catalog, refresh) {
      const key = keyOf(cookie);
      const session = sessions.get(key);
      const grants = catalog?.index ? ids.map(id => session?.get(id)).filter(g => g && g.until > Date.now()) : [];
      const reads = grants.map(grant => {
        if (grant.pending) return grant.pending;
        if (!refresh && grant.cache?.catalog === catalog && grant.cache.until > Date.now())
          return grant.cache.result;
        delete grant.cache;
        // A background scan for recommendations can run independently
        // of the guide. Only a loss of access invalidates the saved cards.
        grant.scan = Symbol();
        grant.pending = scan(grant, catalog).then(result => {
          grant.needsSignIn = result.issue === 'signin';
          // A failed refresh must not replace the last successful check or
          // extend its age. This timestamp belongs to this session grant.
          if (!result.issue && !result.partial && !grant.stop.signal.aborted) {
            grant.checkedAt = Date.now();
            grant.cache = { result, catalog, until:Date.now() + 300000 };
            if (grant.credentials) store?.save(key, grant);
          } else if (!grant.stop.signal.aborted && !result.issue) {
            // Share useful partial matches briefly, without marking the check successful.
            grant.cache = { result, catalog, until:Date.now() + 60000 };
          } else if (!grant.stop.signal.aborted && ['signin','server'].includes(result.issue)) {
            invalidate?.(key);
            store?.forget(key, grant.id);
          }
          result.checkedAt = grant.checkedAt;
          return result;
        }).finally(() => { delete grant.pending; });
        return grant.pending;
      });
      const scans = grants.map(g => g.scan);
      const results = await Promise.all(reads);
      // Check again just before serving the response. History can finish
      // after a fast (or cached) library scan, logout or newer refresh.
      return {
        current:() => grants.every((g,i) => !g.stop.signal.aborted && g.until > Date.now() && g.scan === scans[i]),
        // A partial scan has a shorter lifetime than a complete one. Use the
        // actual cache deadlines even when the two scans finished minutes apart.
        refreshAt:Math.min(...grants.map(g => g.cache?.until ?? 0)),
        results, libraries:results.filter(r => !r.issue),
      };
    },
  };
}
