import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmdirSync, rmSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildWrapped, buildLeaderboard } from './stats.js';
import { combine, profileStore, settingsStore } from './sources.js';

const plex = [{ user_id: 1, friendly_name: 'Jo' }, { user_id: 2, friendly_name: 'Bob' }];
const silo = [{ user_id: 'silo:3:default', friendly_name: 'Jo' }, { user_id: 'silo:4:default', friendly_name: 'Pat' }];
const pair = { plexId: '1', siloId: 'silo:3:default' };
const links = new Map([[pair.plexId, pair.siloId]]);
const start = new Date(2025, 1, 10, 12) / 1000;
const film = { media_type: 'movie', title: 'Dune', year: 2021, rating_key: 10,
  user_id: 1, started: start, duration: 7200, guid: 'tmdb://438631' };
const second = { ...film, user_id: pair.siloId, rating_key: 'silo:movie-tmdb-438631', year: undefined };
const merged = (p, s, pairs = links, scope = 'all') => combine(p, s, plex, silo, pairs, scope);

function temporaryDirectory(t) {
  const dir = mkdtempSync(join(tmpdir(), 're-view-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('preferences survive restarts, changing one upstream never affects the other', t => {
  const dir = temporaryDirectory(t);
  const open = (p = 'http://plex', s = 'http://silo') => settingsStore(dir, p, s);
  const store = open();
  assert.equal(store.read().size, 0);
  const jo = { displayName: 'Jo', anonymous: true, tasteTwin: true };
  const pat = { displayName: 'Pat', anonymous: false, tasteTwin: false };
  store.save(['1'], jo);
  store.save([pair.siloId], pat);
  store.read().get('1').anonymous = false;
  assert.deepEqual(open('http://plex/', null).read(), new Map([['1', jo]]));
  assert.deepEqual(open('http://elsewhere').read(), new Map([[pair.siloId, pat]]));
  const linked = open().read(links);
  assert.deepEqual(linked.get('1'), { ...jo, tasteTwin: false });
  assert.deepEqual(linked.get(pair.siloId), linked.get('1'));
  store.save(['1', pair.siloId], { ...pat, displayName: '  Zoë   ' });
  for (const id of ['1', pair.siloId]) assert.deepEqual(open().read().get(id), { ...pat, displayName: 'Zoë' });
});

test('invalid preferences and failed writes cannot replace a private setting', t => {
  const dir = temporaryDirectory(t);
  const open = () => settingsStore(dir, 'http://plex', 'http://silo');
  const store = open();
  const privateViewer = { displayName: '', anonymous: true, tasteTwin: false };
  store.save(['2'], privateViewer);
  for (const input of [{ anonymous: 'true' }, { tasteTwin: null }, { displayName: 0 },
    ...['A'.repeat(33), 'foo@bar', '<html>', 'Hi\u202eabc', 'a\nb'].map(displayName => ({ displayName }))]) {
    assert.throws(() => store.save(['2'], { ...privateViewer, ...input }), { status: 400 });
  }
  assert.throws(() => store.save(['2', 'silo:3:..'], privateViewer), { status: 400 });
  assert.deepEqual(open().read().get('2'), privateViewer);
  const [file] = readdirSync(dir);
  const path = join(dir, file);
  writeFileSync(path, 'not json');
  assert.throws(open, /Cannot read Re-View account settings/);
  rmSync(path);
  mkdirSync(path);
  assert.throws(() => store.save(['2'], { ...privateViewer, anonymous: false }), { status: 500 });
  assert.deepEqual(store.read().get('2'), privateViewer);
  assert.deepEqual(readdirSync(dir), [file]);
});

test('verified links survive restarts, are one-to-one and reject stale unlink requests', t => {
  const dir = temporaryDirectory(t);
  const store = profileStore(dir, 'http://plex', 'http://silo');
  store.link('1', pair.siloId);
  store.link('1', pair.siloId);
  store.read().clear();
  assert.deepEqual(store.read(), links);
  const conflict = { status: 409, message: 'An account is already linked. Unlink it before trying again.' };
  assert.throws(() => store.link('2', pair.siloId), conflict);
  assert.throws(() => store.link('1', 'silo:4:default'), conflict);
  assert.throws(() => store.unlink('2', pair.siloId), { status: 409 });
  assert.deepEqual(profileStore(dir, 'http://plex/', 'http://silo/').read(), links);
  assert.equal(profileStore(dir, 'http://plex', 'http://other').read().size, 0);
  assert.equal(profileStore(dir, 'http://other', 'http://silo').read().size, 0);
  store.unlink('1', pair.siloId);
  store.link('1', 'silo:3:second');
  assert.throws(() => store.unlink('1', pair.siloId), { status: 409 });
  assert.equal(store.read().get('1'), 'silo:3:second');
  store.unlink('1', 'silo:3:second');
  assert.equal(profileStore(dir, 'http://plex', 'http://silo').read().size, 0);
});

test('the first link prompt persists separately for each provider, household profile and server', t => {
  const dir = temporaryDirectory(t);
  const open = () => profileStore(dir, 'http://plex', 'http://silo');
  const store = open();
  for (const id of [1, null, 'Jo', 'silo:3:', 'silo:3:bad%']) assert.equal(store.takeLinkPrompt(id), false);
  assert.deepEqual(readdirSync(dir), []);
  const ids = ['3', '4', 'silo:3:default', 'silo:3:second', 'silo:4:default'];
  for (const id of ids) {
    assert.equal(store.takeLinkPrompt(id), true);
    assert.equal(store.takeLinkPrompt(id), false);
  }
  const restarted = open();
  for (const id of ids) assert.equal(restarted.takeLinkPrompt(id), false);
  assert.equal(restarted.read().size, 0);
  assert.equal(profileStore(dir, 'http://plex', 'http://other').takeLinkPrompt('3'), true);
});

test('linking and unlinking suppress future offers for both verified identities', t => {
  const dir = temporaryDirectory(t);
  const open = () => profileStore(dir, 'http://plex', 'http://silo');
  const store = open();
  assert.equal(store.takeLinkPrompt('1'), true);
  store.link('1', pair.siloId);
  assert.equal(store.takeLinkPrompt('1'), false);
  assert.equal(store.takeLinkPrompt(pair.siloId), false);
  assert.equal(store.takeLinkPrompt('2'), true);
  assert.deepEqual(open().read(), links);
  store.unlink('1', pair.siloId);
  const restarted = open();
  assert.equal(restarted.read().size, 0);
  for (const id of ['1', pair.siloId, '2']) assert.equal(restarted.takeLinkPrompt(id), false);
});

test('older verified links suppress both prompts even when unlinked before either viewer signs in', t => {
  const dir = temporaryDirectory(t);
  const file = join(dir, 'verified-profiles-v1-cea146dc8d93b61e3b0bb3d6.json');
  writeFileSync(file, JSON.stringify({ verifiedPairs: [...links] }));
  const open = () => profileStore(dir, 'http://plex', 'http://silo');
  open().unlink('1', pair.siloId);
  const store = open();
  assert.equal(store.takeLinkPrompt('1'), false);
  assert.equal(store.takeLinkPrompt(pair.siloId), false);
  assert.equal(store.takeLinkPrompt('silo:3:second'), true);
});

test('upgrading ignores legacy manual links and preserves their files untouched', t => {
  const dir = temporaryDirectory(t);
  // Original filename for the exact upstream pair below.
  const legacy = join(dir, 'profiles-cea146dc8d93b61e3b0bb3d6.json');
  const manual = JSON.stringify([...links]);
  writeFileSync(legacy, manual);
  const store = profileStore(dir, 'http://plex', 'http://silo');
  assert.equal(store.read().size, 0);
  assert.equal(store.takeLinkPrompt('1'), true);
  assert.equal(store.takeLinkPrompt(pair.siloId), true);
  store.link('2', pair.siloId);
  assert.deepEqual(profileStore(dir, 'http://plex', 'http://silo').read(), new Map([['2', pair.siloId]]));
  assert.equal(readFileSync(legacy, 'utf8'), manual);
});

test('only normalized identities can be persisted, and malformed or conflicting files fail closed', t => {
  const dir = temporaryDirectory(t);
  const open = () => profileStore(dir, 'http://plex', 'http://silo');
  const store = open();
  for (const [p, s] of [[1, pair.siloId], ['Jo', pair.siloId], ['1', 'silo:3:'], ['1', 'silo:other:default'],
    ['1', 'silo:3:..'], ['1', 'silo:3:private:child'], ['1', 'silo:3:bad%'], ['1', 'silo:3:%64efault']]) {
    assert.throws(() => store.link(p, s), { status: 400 });
    assert.throws(() => store.unlink(p, s), { status: 400 });
  }
  assert.deepEqual(readdirSync(dir), []);
  store.link('1', 'silo:3:a%3Ab%2Fc');
  assert.deepEqual(open().read(), store.read());
  const file = join(dir, readdirSync(dir)[0]);
  for (const verifiedPairs of [[...links, ['2', pair.siloId]], [...links, ['1', 'silo:4:default']],
    [['1', pair.siloId, 'unexpected']], [['1', 'silo:3:']], null]) {
    writeFileSync(file, JSON.stringify({ verifiedPairs }));
    assert.throws(open, /Cannot read Re-View profile links/);
  }
  writeFileSync(file, JSON.stringify([...links]));
  assert.throws(open, /Cannot read Re-View profile links/);
});

test('a failed replacement keeps the last good mapping in memory and removes temporary files', t => {
  const dir = temporaryDirectory(t);
  const store = profileStore(dir, 'http://plex', 'http://silo');
  store.link('1', pair.siloId);
  const [file] = readdirSync(dir);
  // Force the atomic rename to fail even when the tests run as root.
  rmSync(join(dir, file));
  mkdirSync(join(dir, file));
  assert.equal(store.takeLinkPrompt('2'), false);
  assert.throws(() => store.unlink('1', pair.siloId), { status: 500 });
  assert.throws(() => store.link('2', 'silo:4:default'), { status: 500 });
  assert.deepEqual(store.read(), links);
  assert.deepEqual(readdirSync(dir), [file]);
  rmdirSync(join(dir, file));
  assert.equal(store.takeLinkPrompt('2'), true);
  assert.deepEqual(profileStore(dir, 'http://plex', 'http://silo').read(), links);
});

test('same names stay separate until both accounts are verified, and filters retain the Plex login ID', () => {
  const raw = [{ ...second, started: start + 86400 }];
  const before = merged([film], raw, new Map());
  assert.equal(buildLeaderboard(before.rows, 2025).viewers.length, 2);
  assert.equal(buildWrapped(before.rows, '1', 2025).totalSeconds, 7200);
  const view = merged([film], raw);
  const story = buildWrapped(view.rows, '1', 2025, view.users);
  assert.deepEqual(story.split, { plex: 7200, silo: 7200, plexPlays: 1, siloPlays: 1, duplicates: 0 });
  assert.equal(story.streak, 2);
  assert.equal(story.movies.top[0].plays, 2);
  assert.deepEqual(story.movies.top[0].split, story.split);
  assert.equal(story.twin, null);
  assert.equal(view.profile(pair.siloId), null);
  assert.equal(merged([film], raw, links, 'silo').rows[0].user_id, '1');
  assert.equal(merged([film], raw, links, 'plex').rows.length, 1);
  assert.equal(raw[0].user_id, pair.siloId);
});

test('only exact cross-server duplicates collapse, never a later rewatch or another episode', () => {
  const e = { media_type: 'episode', user_id: '1', started: start, duration: 3600, grandparent_title: 'Series',
    grandparent_rating_key: 7, media_index: 1, parent_media_index: 2 };
  const s = { ...e, grandparent_rating_key: 'silo:series-tmdb-17', user_id: pair.siloId, media_index: 2 };
  const { rows } = merged([film, e], [second, { ...second, started: start + 7200 }, s]);
  const board = buildLeaderboard(rows, 2025);
  assert.equal(board.plays, 4);
  assert.equal(board.viewers.length, 1);
  assert.equal(board.viewers[0].split.duplicates, 1);
  assert.equal(board.shows[0].plays, 2);
  assert.equal(board.movies[0].plays, 2);
  assert.equal(board.movies[0].thumb, '/library/metadata/10/thumb');
  assert.equal(merged([film], [second], new Map()).rows.length, 2);
  assert.equal(merged([film], [{ ...second, duration: 120 }]).rows.length, 2);
});

test('external IDs identify translated titles, ambiguous remakes and conflicting IDs stay distinct', () => {
  const old = { ...film, rating_key: 11, year: 1984, guid: 'tmdb://841' };
  const translated = { ...second, title: 'De Woestijn', started: start + 4 };
  const ranked = (p, s) => buildLeaderboard(merged(p, s).rows, 2025).movies;
  assert.equal(ranked([film, old], [translated])[0].title, 'Dune');
  assert.equal(ranked([film, old], [translated])[0].plays, 2);
  assert.equal(ranked([film, old], [{ ...second, guid: null }]).length, 3);
  assert.equal(ranked([old], [second]).length, 2);
  assert.equal(ranked([film], [{ ...second, year: 1984, guid: null }]).length, 2);
});
