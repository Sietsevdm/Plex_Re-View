import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildWrapped, buildLeaderboard } from './stats.js';
import { combine, profileStore } from './sources.js';

const plex = [{ user_id: 1, friendly_name: 'Jo' }, { user_id: 2, friendly_name: 'Bob' }];
const silo = [{ user_id: 'silo:3:default', friendly_name: 'Jo' }, { user_id: 'silo:4:default', friendly_name: 'Pat' }];
const pair = { plexId: '1', siloId: 'silo:3:default', link: true };
const links = new Map([[pair.plexId, pair.siloId]]);
const start = new Date(2025, 1, 10, 12) / 1000;
const film = { media_type: 'movie', title: 'Dune', year: 2021, rating_key: 10,
  user_id: 1, started: start, duration: 7200, guid: 'tmdb://438631' };
const second = { ...film, user_id: pair.siloId, rating_key: 'silo:movie-tmdb-438631', year: undefined };
const merged = (p, s, pairs = links, scope = 'all') => combine(p, s, plex, silo, pairs, scope);

test('one-to-one links survive restarts, reject stale writes and are scoped to each server pair', t => {
  const dir = mkdtempSync(join(tmpdir(), 're-view-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const store = profileStore(dir, 'http://plex', 'http://silo');
  const save = change => store.change(change, plex, silo);
  assert.throws(() => save({ ...pair, plexId: '99' }), { status: 404 });
  assert.throws(() => save({ ...pair, link: 'false' }), { status: 400 });
  save(pair);
  assert.throws(() => save({ ...pair, plexId: '2' }), { status: 409 });
  assert.throws(() => save({ ...pair, siloId: 'silo:4:default' }), { status: 409 });
  assert.throws(() => save({ ...pair, plexId: '2', link: false }), { status: 409 });
  assert.deepEqual(profileStore(dir, 'http://plex/', 'http://silo/').read(), links);
  assert.equal(profileStore(dir, 'http://plex', 'http://other').read().size, 0);
  assert.deepEqual(JSON.parse(readFileSync(join(dir, readdirSync(dir)[0]))), [...links]);
  save({ ...pair, link: false });
  assert.equal(profileStore(dir, 'http://plex', 'http://silo').read().size, 0);
});

test('same names stay separate until the admin links them, and filters retain the Plex login ID', () => {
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
