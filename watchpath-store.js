import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';
import { readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { writeData } from './sources.js';

const minute = 60000, lifetime = 30 * 86400000;
const limit = 1024 * 1024;
const filename = /^watchpath-guide-v1-([a-f0-9]{64})\.json$/;
const endpoint = value => value?.trim().replace(/\/+$/, '') || '';
const provider = id => id.startsWith('silo:') ? 'silo' : 'plex';
const isFresh = entry => entry.refreshAt > Date.now() && Array.isArray(entry.guide.completed);

// A poster reference belongs to the current in-memory artwork index. Save
// only its minimal Watchpath lookup input and sign it again for this viewer
// on read, including after index eviction or a change of artwork version.
function posters(guide, transform) {
  const result = {...guide};
  for (const field of ['unfinished','unconfirmed','completed']) {
    if (guide[field]) result[field] = guide[field].map(card => card.poster ? {...card, poster:transform(card.poster)} : card);
  }
  return result;
}

// The saved shelf is a presentation cache, never a library grant. Keep one
// small encrypted file per signed-in browser so a scan or logout can discard
// that browser's entire shelf without rewriting anybody else's data.
export function createWatchpathStore({directory, url, artwork, sessions, libraries, links, env = process.env}) {
  const records = new Map();
  const scope = [env.TAUTULLI_URL, env.PLEX_URL, env.SILO_URL, env.WATCHPATH_URL, url].map(endpoint);
  scope.push(!!env.SILO_API_KEY?.trim(), /^true$/i.test(env.SILO_LOGIN?.trim()));
  const key = url && env.SESSION_SECRET &&
    hkdfSync('sha256', env.SESSION_SECRET, JSON.stringify(scope), 'Re-View Watchpath guide v1', 32);
  const path = hash => join(directory, 'watchpath-guide-v1-' + hash + '.json');
  let warned = false;
  function warn() {
    if (!warned) console.warn('Cannot persist Watchpath progress. Check the Re-View data volume and session configuration.');
    warned = true;
  }
  function forget(hash) {
    if (!key) return;
    try { rmSync(path(hash), {force:true}); } catch { warn(); }
  }
  function drop(hash) {
    if (records.delete(hash)) forget(hash);
  }
  function prune() {
    for (const [hash, record] of records) {
      for (const [year, saved] of record.years) if (saved.until <= Date.now()) record.years.delete(year);
      if (!record.years.size) drop(hash);
    }
    while (records.size > 512) drop(records.keys().next().value);
  }
  function persist(hash, record) {
    if (!key) return false;
    try {
      const bytes = JSON.stringify({...record, years:[...record.years]});
      if (Buffer.byteLength(bytes) > limit) throw new Error();
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', key, iv);
      cipher.setAAD(Buffer.from(hash));
      const data = Buffer.concat([cipher.update(bytes), cipher.final()]);
      writeData(directory, path(hash), {
        iv:iv.toString('base64'), tag:cipher.getAuthTag().toString('base64'), data:data.toString('base64'),
      }, 'Watchpath progress');
      return true;
    } catch {
      forget(hash);
      warn();
      return false;
    }
  }
  function restore(hash) {
    try {
      if (statSync(path(hash)).size > 2 * limit) throw new Error();
      const file = JSON.parse(readFileSync(path(hash), 'utf8'));
      const cipher = createDecipheriv('aes-256-gcm', key, Buffer.from(file.iv, 'base64'), {authTagLength:16});
      cipher.setAAD(Buffer.from(hash));
      cipher.setAuthTag(Buffer.from(file.tag, 'base64'));
      const data = Buffer.concat([cipher.update(file.data, 'base64'), cipher.final()]);
      const record = JSON.parse(data.toString('utf8'));
      record.years = new Map(record.years.filter(([,entry]) => entry.until > Date.now()));
      if (!record.years.size) return forget(hash);
      records.set(hash,record);
    } catch {
      // A damaged file, different server or new secret is just a cache miss.
      forget(hash);
    }
  }
  if (key) {
    try {
      for (const name of readdirSync(directory)) {
        const hash = filename.exec(name)?.[1];
        if (hash) restore(hash);
      }
      prune();
    } catch (error) {
      if (error.code !== 'ENOENT') warn();
    }
  }
  if (url) setInterval(prune, minute).unref();

  // Check authoritative session and link state even for a fresh entry.
  // Guide tokens contain process-local link revisions, so they are suitable
  // for authorizing refreshes but not for identifying a saved presentation.
  function allowed(cookie, {viewer, pair, self}, sources) {
    const current = sessions.viewer(cookie);
    if (!current || current.id !== viewer.id || current.provider !== viewer.provider) return false;
    const pairs = links?.read();
    if (pair) {
      if (!pair.includes(viewer.id) || pairs?.get(pair[0]) !== pair[1]) return false;
    } else if (pairs && (pairs.has(viewer.id) || [...pairs.values()].includes(viewer.id))) return false;
    const ids = pair && self === pair[0] ? pair : [viewer.id];
    return Object.keys(sources).length === ids.length && ids.every(id => {
      const status = sources[provider(id)];
      return status === 'history' || (['library','partial'].includes(status) && libraries.connected(cookie,id));
    });
  }
  return {
    fresh(cookie, owner, year) {
      const record = records.get(sessions.key(cookie));
      const entry = record?.years.get(year);
      return !!entry && record.owner === owner.artworkOwner && entry.until > Date.now() && isFresh(entry)
        && allowed(cookie,owner,entry.guide.sources);
    },
    read(cookie, owner, year) {
      const cold = {url,loading:true};
      const hash = sessions.key(cookie), record = records.get(hash);
      const entry = record?.years.get(year);
      if (!entry || entry.until <= Date.now() || record.owner !== owner.artworkOwner) return cold;
      if (!allowed(cookie,owner,entry.guide.sources)) {
        drop(hash);
        return cold;
      }
      const register = artwork.register(owner.artworkOwner);
      const guide = posters(entry.guide, ({item,...poster}) => item ? {...poster, artRef:register(item)} : poster);
      // Older encrypted shelves remain usable while collecting the new
      // first-completion dates in the background.
      return isFresh(entry) ? guide : {...guide,updating:true};
    },
    save(cookie, owner, guide, refreshAt) {
      if (!url || guide.unavailable || guide.partial || !allowed(cookie,owner,guide.sources)) return;
      const hash = sessions.key(cookie), now = Date.now();
      const until = Math.min(typeof cookie === 'string' ? Number(cookie.split('.')[1]) : cookie.until, now + lifetime);
      if (!(until > now)) return;
      let missing = false;
      const saved = posters(guide, ({artRef,...poster}) => {
        if (!artRef) return poster;
        const item = artwork.lookup(owner.artworkOwner, artRef);
        if (!item) missing = true;
        return {...poster,item};
      });
      if (missing) return;
      const prev = records.get(hash);
      const record = prev?.owner === owner.artworkOwner ? prev :
        {owner:owner.artworkOwner, ids:owner.pair || [owner.viewer.id], years:new Map()};
      record.years.delete(guide.year);
      record.years.set(guide.year, {guide:saved, refreshAt, until});
      if (record.years.size > 5) record.years.delete(record.years.keys().next().value);
      records.delete(hash);
      records.set(hash,record);
      prune();
      if (!persist(hash,record)) {
        for (const entry of record.years.values()) entry.until = Math.min(entry.until, now + 30 * minute);
      }
    },
    delete:drop,
    changed(plex, silo) {
      for (const [hash, record] of records) if (record.ids.includes(plex) || record.ids.includes(silo)) drop(hash);
    },
    clear() { for (const hash of records.keys()) drop(hash); },
  };
}

// Warm the public catalog independently of private progress. Only verified
// sessions can enter the queue. Resolve each account just before its turn
// and reuse the exact same grant, history and summary paths as a live read.
export function preloadWatchpath({watchpath, sessions, guideSnapshots, libraries, identify, progress, finish}) {
  if (!watchpath.url) return () => {};
  const due = new Map();
  let batch, timer, stopped = false;
  const schedule = ms => {
    if (!stopped) timer = setTimeout(tick, ms).unref();
  };
  async function tick() {
    let delay = minute;
    try {
      if (!batch) {
        const catalog = await watchpath.catalog();
        if (!catalog?.index || stopped) return;
        for (const [hash, at] of due) if (at <= Date.now()) due.delete(hash);
        batch = sessions.active();
      }
      while (!stopped) {
        const next = batch.next();
        if (next.done) { batch = null; return; }
        const { handle, ids, grants } = next.value;
        const hash = sessions.key(handle);
        if (due.has(hash)) continue;
        const viewer = sessions.viewer(handle);
        if (!viewer) continue;
        const current = () => !stopped && sessions.viewer(handle)?.id === viewer.id &&
          grants.every(id => libraries.connected(handle,id));
        if (!current()) continue;
        // Never start a second background scan while one is in flight.
        // Failed checks back off too. Foreground refreshes remain independent.
        delay = 2000;
        due.set(hash, Date.now() + 30 * minute);
        const owner = await identify(viewer);
        const active = owner.pair || [viewer.id];
        if (!current() || active.length !== ids.length || !ids.every((id,i) => active[i] === id)) return;
        const year = new Date().getFullYear();
        if (guideSnapshots.fresh(handle,owner,year)) return;
        const data = await progress(handle,owner);
        // A foreground request may have finished the same scan first.
        if (current() && !guideSnapshots.fresh(handle,owner,year)) await finish(handle,owner,year,data);
        return;
      }
    } catch {
      // An offline provider or changed account cannot stop subsequent jobs.
      // Keep the last good encrypted shelf and never log private data.
    } finally {
      schedule(delay);
    }
  }
  void Promise.resolve().then(() => watchpath.catalog()).catch(() => {}).finally(() => schedule(5000));
  return () => { stopped = true; clearTimeout(timer); };
}
