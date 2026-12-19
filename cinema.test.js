import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {setImmediate} from 'node:timers/promises';
import {runInNewContext} from 'node:vm';
import {buildWrapped} from './stats.js';

const script = readFileSync(new URL('./public/cinema.js', import.meta.url), 'utf8');

// Exercise the real page router and renderer without an account or an external server.
async function page(hash, response, profile={}) {
  const events = {};
  const root = {
    querySelector: () => null, querySelectorAll: () => [],
    addEventListener: (name, fn) => { events[name] = fn; },
  };
  const user = {id:'1', name:'Viewer', server:'Cinema', years:[2026,2025], ...profile};
  runInNewContext(script, {
    live: {connect: async () => user, load: async () => response},
    document: {getElementById: () => root, addEventListener() {}},
    window: {addEventListener() {}, scrollTo() {}}, location: {hash},
    matchMedia: () => ({matches:true}), cancelAnimationFrame() {},
    IntersectionObserver: class { disconnect() {} observe() {} },
  });
  await setImmediate();
  return {
    html: () => root.innerHTML,
    click: cmd => events.click({target:{closest: () => ({dataset:{cmd}})}}),
  };
}

test('Data keeps all eight comparisons and four server records with dynamic values', async () => {
  const years = Array.from({length:12}, (_, i) => ({year:2026-i,bytes:4e9}));
  const {html} = await page('#data', {
    bandwidth: {bytes:48e9, years},
    records: {
      longest: {name:'Sam & Jo',title:'<Film>',seconds:7200},
      peak: {streams:4,date:'2026-01-01'}, totalPlays:1720,
      added: {year:2026,movies:11,shows:12,episodes:93},
    },
  });
  assert.equal(html().match(/class="box record"/g)?.length,12);
  assert.match(html(),/Your shelves are relieved this was streamed/);
  assert.match(html(),/12,000 songs/);
  assert.match(html(),/12<\/strong><p>full-HD movies/);
  assert.match(html(),/Your ISP sends its regards/);
  assert.match(html(),/Sam &#38; Jo watched &#60;Film&#62; in one go\. Hydrate, please/);
  assert.match(html(),/Thursday 1 January/);
  assert.match(html(),/1,720<\/strong><p>plays all-time/);
  assert.match(html(),/12 new shows and 93 new episodes/);
});

test('server records remain available without Plex bandwidth statistics', async () => {
  const {html} = await page('#data', {bandwidth:null,records:{totalPlays:0}});
  assert.doesNotMatch(html(), /Fun facts/);
  assert.match(html(), /0<\/strong><p>plays all-time/);
});

test('production home and scrolling chapters use the viewer’s Plex artwork', async () => {
  const row = {started:Date.parse('2026-02-01T10:00')/1000,duration:3600,media_type:'episode',
    grandparent_title:'Series',grandparent_rating_key:33,full_title:'Series - S01E01',platform:'TV'};
  const rows = [1,2].map(user_id => ({...row,user_id}));
  const data = {...buildWrapped(rows,1,2026),user:{name:'Viewer'},elapsedDays:90};
  const {html,click} = await page('',data);
  assert.match(html(),/\/api\/img\?src=%2Flibrary%2Fmetadata%2F33%2Fart/);
  assert.doesNotMatch(html(),/Homepage backdrops|backdrop rotation|Artwork credits/);
  assert.doesNotMatch(html(),/Switch demo viewer|Demo data|>Admin<|assets\/dunes/);
  await click('scroll');
  assert.match(html(),/First and last plays/);
  assert.match(html(),/Taste twin/);
  assert.match(html(),/1 of 90 days/);
  assert.match(html(),/%2Flibrary%2Fmetadata%2F33%2Fthumb/);
});

test('both hero images and chapter posters use the signed-in viewer’s references, even without Plex keys', async () => {
  const base = {started:Date.parse('2026-03-01T10:00')/1000,platform:'TV'};
  const rows = [1,2].flatMap(user_id => [
    {...base,user_id,media_type:'episode',grandparent_title:'Series',full_title:'Series - S01E01',duration:3600},
    {...base,user_id,media_type:'movie',title:'Film & Co',started:base.started+4000,duration:5400},
  ]);
  const data = {...buildWrapped(rows,1,2026,[],({type})=>'ref-'+type),user:{name:'Viewer'},elapsedDays:90};
  const {html,click} = await page('',data,{tmdbEnabled:true});
  assert.match(html(),/Most watched movie/);
  assert.match(html(),/Show movie backdrop for Film &#38; Co/);
  assert.match(html(),/Show TV show backdrop for Series/);
  assert.match(html(),/Resume backdrop rotation/); // prefers-reduced-motion
  assert.match(html(),/Artwork credits/);
  for(const type of ['tv','movie']) assert.ok(html().includes('/api/img?ref=ref-'+type+'&#38;kind=art'));
  await click('scroll');
  for(const type of ['tv','movie']) assert.ok(html().includes('/api/img?ref=ref-'+type+'&#38;kind=thumb'));
  assert.doesNotMatch(html(),/assets\/dunes|themoviedb\.org\/3/);
});
