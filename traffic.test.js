import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const window = {};
runInNewContext(readFileSync(new URL('./public/traffic.js', import.meta.url), 'utf8'), {window});

const months = amount => [amount, ...Array(11).fill(0)];
const source = {
  year: 2026,
  bandwidth: {bytes: 9e12, years: [{year: 2026, bytes: 2e12}, {year: 2025, bytes: 7e12}]},
  silo: {year: 2026, bytes: 3e12, months: months(3e12), playbackOnly: true},
  activity: {viewers: 3, plays: 4, seconds: 18000, plex: 7200, silo: 10800, plexPlays: 1, siloPlays: 3, months: months(18000)},
  records: {longest: {name: 'Plex user', title: 'Plex movie'}},
};

// Keep assertions about which data is shown independent of the shared page styling.
function render(scope, changes = {}, unit = 2) {
  return window.ReViewTraffic({...source, ...changes}, {
    state: {dataYear: 2026, scope, unit}, units: ['MB','GB','TB','PB'], unitHelp: ['megabytes','gigabytes','terabytes','petabytes'],
    volume: (b, i) => b / 1e6 / 1000 ** i, fmt: String, hours: s => String(s / 3600),
    stats: items => items.map(([,n,label]) => n + ' ' + label).join(', '),
    pageHead: (label, context, actions = '') => label + ' ' + context + actions,
    tabs: () => 'unit selector', button: (cmd,label) => cmd + ' ' + label, icon: () => '',
    bars: (title, values, names, fmt) => title + ' ' + (fmt ? fmt(values[0]) : values[0]/3600 + ' h'),
    dataFacts: (bytes, year, format) => 'Comparisons for ' + format(bytes) + ' in ' + year,
  });
}

test('Combined Data counts linked viewers once and separates remote Plex from total Silo transfers', () => {
  const page = render('all');
  assert.match(page, /5 Hours watched, 4 Plays, 3 Active viewers/);
  assert.match(page, /Plex.*Remote only[\s\S]*2 TB[\s\S]*2 h watched · 1 play/);
  assert.match(page, /Silo.*Local \+ remote[\s\S]*3 TB[\s\S]*3 h watched · 3 plays/);
  assert.match(page, /Hours watched by month · 2026 5 h/);
  assert.match(page, /scope Explore Plex/);
  assert.match(page, /scope Explore Silo/);
  assert.doesNotMatch(page, /5 TB|7 TB|9 TB|Plex movie|downloads|Comparisons/);
  const gb = render('all', {}, 1);
  assert.match(gb, /2000 GB/);
  assert.match(gb, /3000 GB/);
});

test('Silo Data uses only selected-year Silo bytes for the UTC chart and fun facts', () => {
  const page = render('silo', {silo: {...source.silo, playbackOnly: false}}, 1);
  assert.match(page, /includes downloads/);
  assert.match(page, /Monthly breakdown · 2026 \(UTC\) 3000 GB/);
  assert.match(page, /Comparisons for 3000 GB in 2026/);
  assert.match(page, /scope All servers/);
  assert.doesNotMatch(page, /Plex movie|2000 GB|9000 GB/);
});

test('Missing transfer data, missing watch history and zero bytes remain distinct', () => {
  const unknown = render('silo', {silo: null});
  assert.match(unknown, /data total is unavailable/);
  assert.match(unknown, /4 Plays/);
  assert.doesNotMatch(unknown, /0 TB|Comparisons|unit selector|Monthly breakdown/);
  const zero = render('silo', {silo: {year: 2026, bytes: 0}, activity: null});
  assert.match(zero, /0 <span>TB/);
  assert.match(zero, /Viewing history is unavailable/);
  assert.doesNotMatch(zero, /0 Plays|Comparisons/);
  const partial = render('all', {bandwidth: null, activity: {...source.activity, silo: null, siloPlays: null}});
  assert.match(partial, /Only Plex viewing history/);
  assert.match(partial, /Unavailable/);
  assert.match(partial, /3 TB/);
  assert.doesNotMatch(partial, /0 h watched|0 plays|NaN|undefined/);
});

test('Silo data from a different year never appears under the current selection', () => {
  for (const changes of [{year: 2025}, {silo: {...source.silo, year: 2025}}]) {
    assert.doesNotMatch(render('silo', changes), /Comparisons|Monthly breakdown|3 <span>TB/);
  }
});
