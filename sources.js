import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const fail = (status, message) => Object.assign(new Error(message), { status });
const keyOf = row => String(row.user_id);
const nameOf = user => user?.friendly_name || user?.username;
const validPlex = p => typeof p === 'string' && /^\d+$/.test(p);
function validSilo(s) {
  if (typeof s !== 'string') return false;
  const profile = /^silo:\d+:(.+)$/.exec(s)?.[1];
  if (!profile || profile === '.' || profile === '..') return false;
  // Match the exact representation used by siloProfileId for household profiles.
  try { return encodeURIComponent(decodeURIComponent(profile)) === profile; }
  catch { return false; }
}
const validPair = (p, s) => validPlex(p) && validSilo(s);
const validIdentity = id => validPlex(id) || validSilo(id);

export function writeData(directory, path, data, subject) {
  const tmp = path + '.' + randomUUID();
  try {
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    writeFileSync(tmp, JSON.stringify(data), { mode: 0o600, flag: 'wx', flush: true });
    renameSync(tmp, path);
  } catch {
    try { rmSync(tmp, { force: true }); } catch { /* Keep the last good file. */ }
    throw fail(500, 'Could not save ' + subject + '. Check that the Re-View data volume is writable.');
  }
}

export const defaultSettings = Object.freeze({ displayName: '', anonymous: false, tasteTwin: true });

function validateSettings({ displayName, anonymous, tasteTwin }) {
  if (typeof displayName !== 'string' || typeof anonymous !== 'boolean' || typeof tasteTwin !== 'boolean')
    throw fail(400, 'Invalid account settings.');
  const name = displayName.trim().normalize('NFC');
  if (name.length > 32 || /[@<>\p{C}\p{Zl}\p{Zp}]/u.test(name))
    throw fail(400, 'Choose a display name up to 32 characters without email addresses, angle brackets or hidden characters.');
  return { displayName: name, anonymous, tasteTwin };
}

// Scope each preference to its provider rather than the pair of servers.
// Enabling or disabling Silo must never make a private Plex viewer public.
export function settingsStore(directory, tautulliURL, siloURL) {
  const path = join(directory, 'viewer-settings-v1.json');
  const key = url => createHash('sha256').update(url.replace(/\/+$/, '')).digest('hex') + ':';
  const plex = key(tautulliURL), silo = siloURL && key(siloURL);
  const provider = id => validPlex(id) ? plex : silo;
  const identity = k => typeof k === 'string' && /^[\da-f]{64}:(.+)$/.exec(k)?.[1];
  let saved = new Map();
  try {
    const data = JSON.parse(readFileSync(path, 'utf8'));
    if (!Array.isArray(data)) throw new Error();
    for (const [k, value] of data) {
      if (!validIdentity(identity(k)) || saved.has(k)) throw new Error();
      saved.set(k, validateSettings(value));
    }
  } catch (e) {
    if (e.code !== 'ENOENT') throw new Error('Cannot read Re-View account settings. Check the data volume and file format.');
  }
  return {
    read(pairs) {
      const current = new Map();
      for (const [k, value] of saved) {
        const id = identity(k), scope = provider(id);
        if (scope && k.startsWith(scope)) current.set(id, { ...value });
      }
      // Use the more private choice on a new link. Explicit changes while
      // linked apply to both profiles and survive a later separation.
      for (const [p, s] of pairs || []) {
        if (!current.has(p) && !current.has(s)) continue;
        const a = current.get(p) || defaultSettings, b = current.get(s) || defaultSettings;
        const combined = { displayName: a.displayName || b.displayName,
          anonymous: a.anonymous || b.anonymous, tasteTwin: a.tasteTwin && b.tasteTwin };
        current.set(p, combined);
        current.set(s, combined);
      }
      return current;
    },
    save(ids, input) {
      const settings = validateSettings(input);
      const next = new Map(saved);
      for (const id of ids) {
        if (!validIdentity(id) || !provider(id)) throw fail(400, 'Invalid profile identity.');
        next.set(provider(id) + id, settings);
      }
      writeData(directory, path, [...next], 'account settings');
      saved = next;
    },
  };
}

// Scope links to the two configured upstreams. Reusing the same volume with
// a different server must not transfer a viewer's access by numeric ID.
export function profileStore(directory, tautulliURL, siloURL) {
  const instance = [tautulliURL, siloURL].map(url => url.replace(/\/+$/, '')).join('\n');
  const hash = createHash('sha256').update(instance).digest('hex').slice(0, 24);
  // Legacy profiles-*.json files were chosen from a directory. Only a fresh
  // sign-in to both providers may create a link in this store.
  const path = join(directory, 'verified-profiles-v1-' + hash + '.json');
  let pairs = new Map(), prompted = new Set();
  try {
    const saved = JSON.parse(readFileSync(path, 'utf8'));
    if (!Array.isArray(saved?.verifiedPairs)) throw new Error();
    if (Array.isArray(saved.prompted)) prompted = new Set(saved.prompted.filter(validIdentity));
    const seen = new Set();
    for (const entry of saved.verifiedPairs) {
      if (!Array.isArray(entry) || entry.length !== 2) throw new Error();
      const [p, s] = entry;
      if (!validPair(p, s) || pairs.has(p) || seen.has(s)) throw new Error();
      pairs.set(p, s);
      seen.add(s);
    }
  } catch (e) {
    if (e.code !== 'ENOENT') throw new Error('Cannot read Re-View profile links. Check the data volume and file format.');
  }

  // Keep the conflict check and atomic replacement synchronous. This app runs
  // one Node process per data volume, even when two approvals finish at once.
  function save(next, nextPrompted = prompted) {
    const data = { verifiedPairs: [...next], prompted: [...nextPrompted] };
    writeData(directory, path, data, 'profile links');
    pairs = next;
    prompted = nextPrompted;
  }

  return {
    read: () => new Map(pairs),
    takeLinkPrompt(id) {
      if (!validIdentity(id) || prompted.has(id) || pairs.has(id) || [...pairs.values()].includes(id)) return false;
      // An unavailable volume must not prevent a viewer from signing in.
      try { save(pairs, new Set(prompted).add(id)); }
      catch { return false; }
      return true;
    },
    link(p, s) {
      if (!validPair(p, s)) throw fail(400, 'Invalid profile identities.');
      if (pairs.get(p) === s) return;
      if (pairs.has(p) || [...pairs.values()].includes(s))
        throw fail(409, 'An account is already linked. Unlink it before trying again.');
      save(new Map(pairs).set(p, s));
    },
    unlink(p, s) {
      if (!validPair(p, s)) throw fail(400, 'Invalid profile identities.');
      if (pairs.get(p) !== s) throw fail(409, 'Profile links changed. Refresh the page and try again.');
      const next = new Map(pairs);
      next.delete(p);
      // A verified pair also counts as having seen the offer, including
      // links from before the first sign-in prompt was introduced.
      save(next, new Set(prompted).add(p).add(s));
    },
  };
}

const episode = r => r.media_type === 'episode';
const title = r => (episode(r) ? r.grandparent_title : r.title)?.trim().toLowerCase();
const year = r => Number(episode(r) ? r.grandparent_year : r.year) || null;
const key = r => episode(r) ? r.grandparent_rating_key : r.rating_key;
const category = r => r.media_type + '/';
const identity = r => category(r) + (key(r) == null ? 'name/' + title(r) + '/' + year(r) : 'id/' + key(r));

function providers(r) {
  const refs = episode(r) ? [r.grandparent_guid, r.grandparent_guids] : [r.guid, r.guids];
  const result = new Map();
  for (const ref of refs.flat()) {
    const value = String(ref?.id || ref).toLowerCase().replace(/^com\.plexapp\.agents\./, '');
    const found = /^(tmdb|themoviedb|tvdb|thetvdb|imdb):\/\/(?:(?:movie|tv|show)\/)?(tt\d+|\d+)(?:\?|$)/.exec(value);
    if (!found) continue;
    const provider = ({ themoviedb: 'tmdb', thetvdb: 'tvdb' })[found[1]] || found[1];
    result.set(provider, found[2]);
  }
  return result;
}

// A poster identifies the movie or the show, never an individual episode.
// Prefer stable external IDs (including translated titles), then Plex's own
// key or a known release year. A title alone must identify a single work.
export function titleRows(rows, item) {
  const kind = item.type === 'tv' ? 'episode' : 'movie';
  const name = item.title.trim().toLowerCase(), released = Number(item.year);
  const id = /^\/library\/metadata\/(\d+)\/art(?:\/\d+)?$/.exec(item.art)?.[1];
  const ids = providers(item);
  const matched = new Set(), possible = new Set(), candidates = [];
  for (const row of rows) {
    if (row.media_type !== kind || (released && year(row) && released !== year(row))) continue;
    const sameName = title(row) === name;
    if (!sameName && !ids.size) continue;
    const shared = ids.size ? [...providers(row)].filter(([provider]) => ids.has(provider)) : [];
    if ((!sameName && !shared.length) || shared.some(([provider, value]) => ids.get(provider) !== value)) continue;
    candidates.push(row);
    if (shared.length || (id && String(key(row)) === id) || (released && year(row)))
      matched.add(identity(row));
    else possible.add(identity(row));
  }
  if (!matched.size && possible.size === 1) return candidates;
  return candidates.filter(r => matched.has(identity(r)));
}

// Group matches under the Plex library key so Plex artwork remains available.
// A title-only match must be unambiguous in BOTH libraries, including remakes.
function titleIndex(rows) {
  const records = new Map(), names = new Map(), ids = new Map();
  function add(map, key, item) {
    if (!map.has(key)) map.set(key, new Set());
    map.get(key).add(item);
  }
  for (const row of rows) {
    if (!['movie', 'episode'].includes(row.media_type) || !title(row)) continue;
    const identityKey = identity(row);
    let item = records.get(identityKey);
    if (!item) {
      item = { row, ids: new Map(), year: year(row) };
      records.set(identityKey, item);
    }
    const name = category(row) + title(row);
    add(names, name, item);
    for (const [provider, id] of providers(row)) {
      item.ids.set(provider, id);
      add(ids, category(row) + provider + '/' + id, item);
    }
  }
  return { records, names, ids };
}

function alignTitles(plexRows, siloRows) {
  const plex = titleIndex(plexRows), silo = titleIndex(siloRows);
  const matches = new Map();
  for (const [index, item] of silo.records) {
    const { row } = item;
    const name = category(row) + title(row);
    let candidates = new Set();
    for (const [provider, id] of item.ids) {
      for (const p of plex.ids.get(category(row) + provider + '/' + id) || []) candidates.add(p);
    }
    if (!candidates.size) {
      const byYear = other => !item.year || !other.year || item.year === other.year;
      if ([...silo.names.get(name)].filter(byYear).length !== 1) continue;
      candidates = new Set([...(plex.names.get(name) || [])].filter(byYear));
    }
    if (candidates.size !== 1) continue;
    const [match] = candidates;
    if ([...item.ids].some(([provider, id]) => match.ids.has(provider) && match.ids.get(provider) !== id)) continue;
    const p = match.row;
    matches.set(index, episode(p)
      ? { grandparent_rating_key: key(p), grandparent_title: p.grandparent_title, grandparent_year: p.grandparent_year }
      : { rating_key: key(p), title: p.title, year: p.year });
  }
  return matches;
}

export const seconds = row => Number(row.play_duration ?? row.duration) || 0;

// Playback history is distinct from Silo's imported watched flags. Only suppress a
// mirrored event with an exact time, runtime and item on a confirmed profile pair.
function eventKey(row) {
  const start = Number(row.started || row.date);
  if (!start || !seconds(row) || !title(row)) return null;
  if (episode(row) && (row.media_index == null || row.parent_media_index == null)) return null;
  return JSON.stringify([keyOf(row), identity(row), start, seconds(row),
    ...(episode(row) ? [Number(row.parent_media_index), Number(row.media_index)] : [])]);
}

export function combine(plexRows, siloRows, plex, silo, pairs, scope) {
  const people = new Map(plex.map(u => [keyOf(u), u]));
  const owners = new Map();
  const names = new Map();
  for (const [p, s] of pairs) if (people.has(p)) owners.set(s, p);
  const available = new Set();
  for (const u of silo) {
    const id = keyOf(u), p = owners.get(id);
    available.add(id);
    if (p) names.set(p, nameOf(u));
    else if (scope !== 'plex') people.set(id, u);
  }
  const rows = [], originals = new Map();
  const matches = scope === 'all' ? alignTitles(plexRows, siloRows) : new Map();
  if (scope !== 'silo') for (const r of plexRows) {
    const row = { ...r, source: 'plex' };
    rows.push(row);
    if (scope !== 'all' || !pairs.has(keyOf(r))) continue;
    const key = eventKey(row);
    if (key) originals.set(key, row);
  }
  const active = new Set();
  if (scope !== 'plex') for (const r of siloRows) {
    const id = keyOf(r);
    const owner = available.has(id) && owners.get(id);
    const match = matches.get(identity(r));
    const row = { ...r, ...match, user_id: owner || id, source: 'silo' };
    active.add(keyOf(row));
    if (owner && match) {
      const key = eventKey(row);
      const original = originals.get(key);
      if (original) {
        original.duplicate = true;
        originals.delete(key);
        continue;
      }
    }
    rows.push(row);
  }
  const users = [...people.values()].filter(u => scope !== 'silo' || names.has(keyOf(u)) || active.has(keyOf(u)) || keyOf(u).startsWith('silo:'));
  function profile(id) {
    const user = people.get(id);
    if (!user) return null;
    const name = nameOf(user);
    return { user, profiles: id.startsWith('silo:') ? { silo: name } : { plex: name, silo: names.get(id) } };
  }
  return { rows, users, profile };
}
