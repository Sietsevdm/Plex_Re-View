import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { writeData } from './sources.js';
import { siloProfileId } from './silo.js';

const format = 'Re-View viewer sessions v1';
const digest = value => createHash('sha256').update(value).digest('hex');
const scope = url => url && digest(url.replace(/\/+$/, ''));
const provider = id => id.startsWith('silo:') ? 'silo' : 'plex';
const legacy = cookie => /^(\d+)(?:-[\w-]{32})?\./.exec(cookie)?.[1];
const deadline = cookie => Number(cookie.split('.')[1]);
const valid = value => typeof value === 'string' && value.length > 0;
const unavailable = () => Object.assign(new Error('Cannot update saved sessions. Check the Re-View data volume.'), {status:503});

// Only the server calls these methods, after checking the signed cookie.
// A digest binds each record to one exact browser login without saving the
// bearer cookie. No pending login, raw PIN, or scan results go into the file.
export function createSessionStore({directory, secret, tautulliURL, plexURL, siloURL, links, libraries}) {
  const path = join(directory, 'viewer-sessions-v1.json');
  const key = secret && hkdfSync('sha256', secret, Buffer.alloc(0), format, 32);
  const scopes = { plex:scope(tautulliURL), silo:scope(siloURL) };
  const servers = { plex:scope(plexURL), silo:scope(siloURL) };
  // A background job can address one existing record without recovering
  // its bearer cookie or treating a digest supplied by a caller as proof.
  const handles = new WeakMap();
  const keyOf = cookie => handles.get(cookie) ?? digest(cookie);
  let records = new Map(), dirty = false, warned = false;
  let allowLegacy = true;

  function flush(required = false) {
    if (!key) return;
    try {
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', key, iv);
      const state = {legacyScope:allowLegacy && scopes.plex, records:[...records]};
      const data = Buffer.concat([cipher.update(JSON.stringify(state)), cipher.final()]);
      writeData(directory, path, {
        iv:iv.toString('base64'), data:data.toString('base64'), tag:cipher.getAuthTag().toString('base64'),
      }, 'viewer sessions');
      dirty = warned = false;
    } catch {
      dirty = true;
      if (!warned) console.warn('Cannot save Re-View sessions. Check that the data volume is writable.');
      warned = true;
      if (required) throw unavailable();
    }
  }

  function usable(record, kind, grant, pairs) {
    if (!libraries || !servers[kind] || grant.server !== servers[kind] || grant.scope !== scopes[kind] ||
        !Number.isSafeInteger(grant.until) || grant.until <= Date.now() || grant.until > record.until ||
        !valid(grant.id) || provider(grant.id) !== kind) return false;
    const owner = record.viewer;
    if (grant.secondary) {
      if (kind === owner.provider || !pairs) return false;
      const [plex, silo] = kind === 'plex' ? [grant.id, owner.id] : [owner.id, grant.id];
      if (pairs.get(plex) !== silo) return false;
    } else if (owner.id !== grant.id) return false;
    const c = grant.credentials;
    if (kind === 'plex') return valid(c?.key) && valid(c.machine);
    return valid(c?.access) && valid(c.account) && valid(c.profile) &&
      siloProfileId(c.account, c.profile) === grant.id;
  }

  function prune(restoring = false) {
    const pairs = restoring && links?.read();
    let changed = false;
    for (const [hash, record] of records) {
      const {viewer, until} = record;
      if (!Number.isSafeInteger(until) || until <= Date.now() || (!record.revoked &&
          (!valid(viewer?.id) || provider(viewer.id) !== viewer.provider ||
           !scopes[viewer.provider] || record.scope !== scopes[viewer.provider]))) {
        records.delete(hash);
        changed = true;
        continue;
      }
      if (record.revoked) continue;
      for (const kind of ['plex','silo']) {
        const grant = record[kind];
        if (grant && (grant.until <= Date.now() || (restoring && !usable(record, kind, grant, pairs)))) {
          delete record[kind];
          changed = true;
        }
      }
    }
    return changed;
  }

  if (key) {
    try {
      const file = JSON.parse(readFileSync(path, 'utf8'));
      const cipher = createDecipheriv('aes-256-gcm', key, Buffer.from(file.iv, 'base64'), {authTagLength:16});
      cipher.setAuthTag(Buffer.from(file.tag, 'base64'));
      const clear = Buffer.concat([cipher.update(file.data, 'base64'), cipher.final()]);
      const state = JSON.parse(clear.toString('utf8'));
      records = new Map(state.records);
      allowLegacy = state.legacyScope === scopes.plex;
      if (prune(true) || (state.legacyScope && !allowLegacy)) flush();
    } catch (error) {
      // A new secret or a damaged file must never authorize a viewer.
      records.clear();
      if (error.code !== 'ENOENT') {
        allowLegacy = false;
        console.warn('Saved Re-View sessions could not be restored. Sign in again.');
      }
    }
  }
  setInterval(() => { if (prune() || dirty) flush(); }, 60000).unref();

  function login(cookie, viewer) {
    const hash = digest(cookie);
    if (records.size >= 4096) prune();
    if (records.size >= 4096 && !records.has(hash))
      throw Object.assign(new Error('Too many active sessions. Please try again later.'), {status:429});
    records.set(hash,{viewer, until:deadline(cookie), scope:scopes[viewer.provider]});
    flush();
  }
  function viewer(cookie) {
    const internal = handles.has(cookie);
    if (!internal && (typeof cookie !== 'string' || !(deadline(cookie) > Date.now()))) return null;
    const record = records.get(keyOf(cookie));
    if (record) return !record.revoked && record.until > Date.now() ? record.viewer : null;
    // Signed Plex cookies issued before this upgrade have no server record.
    const id = !internal && allowLegacy && legacy(cookie);
    return id ? {provider:'plex', id} : null;
  }

  return {
    login, viewer,
    key:keyOf,
    // Enumerate only signed-in browsers that can populate a private cache.
    // A verified link does not confer the other provider's library grant.
    *active() {
      if (!key || !libraries) return;
      const pairs = links?.read() || new Map();
      const partners = new Map([...pairs].map(([plex,silo]) => [silo,plex]));
      for (const [hash, record] of records) {
        if (record.revoked || !record.viewer || record.until <= Date.now()) continue;
        const {id} = record.viewer;
        const ids = pairs.has(id) ? [id,pairs.get(id)] : partners.has(id) ? [partners.get(id),id] : [id];
        const grants = ids.filter(id => servers[provider(id)]);
        if (!grants.every(id => {
          const kind = provider(id), grant = record[kind];
          return grant?.id === id && usable(record,kind,grant,pairs);
        })) continue;
        const handle = Object.freeze({until:record.until});
        handles.set(handle,hash);
        yield { handle, ids, grants };
      }
    },
    logout(cookie) {
      if (!cookie) return;
      const hash = digest(cookie);
      if (allowLegacy && legacy(cookie)) records.set(hash,{revoked:true, until:deadline(cookie)});
      else if (!records.delete(hash) && !dirty) return;
      flush(true);
    },
    // Enrol a pre-upgrade Plex browser when it first reconnects a library.
    enrol(cookie) {
      const hash = digest(cookie);
      const owner = viewer(cookie);
      if (!owner) throw Object.assign(new Error('Please sign in again.'), {status:401});
      if (!records.has(hash)) login(cookie, owner);
      return hash;
    },
    *grants() {
      for (const [hash, record] of records) {
        for (const kind of ['plex','silo']) if (record[kind]) yield [hash,record[kind]];
      }
    },
    save(hash, {id, until, secondary, credentials, checkedAt}) {
      const record = records.get(hash), kind = provider(id);
      if (!record?.viewer || until <= Date.now() || until > record.until) return;
      const grant = {id, until, secondary, credentials, checkedAt, scope:scopes[kind], server:servers[kind]};
      if (!usable(record,kind,grant,secondary && links?.read())) return;
      record[kind] = grant;
      flush();
    },
    // Revoke both directions in one write before removing the pair. Even
    // linking the same accounts again must require fresh library approval.
    unlink(plex, silo) {
      let changed = false;
      for (const record of records.values()) {
        if (record.plex?.secondary && record.plex.id === plex && record.viewer.id === silo) {
          delete record.plex;
          changed = true;
        }
        if (record.silo?.secondary && record.silo.id === silo && record.viewer.id === plex) {
          delete record.silo;
          changed = true;
        }
      }
      if (changed || dirty) flush(true);
    },
    forget(hash, id) {
      const record = records.get(hash), kind = provider(id);
      if (record?.[kind]?.id !== id) return;
      delete record[kind];
      flush();
    },
  };
}
