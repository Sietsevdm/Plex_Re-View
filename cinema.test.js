import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {setImmediate} from 'node:timers/promises';
import {runInNewContext} from 'node:vm';
import {buildWrapped} from './stats.js';

const script = readFileSync(new URL('./public/cinema.js', import.meta.url), 'utf8');

// Exercise the real page router and renderer without an account or an external server.
async function page(hash, response, profile={}, sample) {
  const events = {};
  const root = {
    querySelector: () => null, querySelectorAll: () => [],
    addEventListener: (name, fn) => { events[name] = fn; },
    style: {setProperty() {}}, classList: {toggle() {}},
  };
  const window = {addEventListener() {}, scrollTo() {}};
  window.parent = window;
  const user = {id:'1', name:'Viewer', server:'Cinema', years:[2026,2025], ...profile};
  runInNewContext(script, {
    live: {connect: async () => user, load: async () => response},
    document: {getElementById: () => root, addEventListener() {}},
    sample, window, location: {hash},
    matchMedia: () => ({matches:true}), cancelAnimationFrame() {},
    IntersectionObserver: class { disconnect() {} observe() {} },
  });
  await setImmediate();
  return {
    html: () => root.innerHTML,
    click: (cmd, value) => events.click({target:{closest: () => ({dataset:{cmd,value}})}}),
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

function recap(count) {
  const start = Date.parse('2026-03-01T10:00')/1000;
  const titles = ['Silo','Film & Co','Vikings','Fourth'];
  const rows = titles.slice(0,count).map((title,i) => ({
    user_id:1,started:start+i*6000,duration:5400-i*1200,platform:'TV',title,
    ...(i%2===0 ? {media_type:'episode',grandparent_title:title} : {media_type:'movie',percent_complete:30}),
  }));
  const register = ({title}) => 'ref-'+titles.indexOf(title);
  return {...buildWrapped(rows,1,2026,[],register),user:{name:'Viewer'},elapsedDays:90};
}

test('Biggest binge shows up to three signed posters and a watch time even for a single title', async () => {
  for (const count of [1,2,3,4]) {
    const data = recap(count);
    const {html,click} = await page('',data);
    await click('scroll');
    assert.match(html(),/“Just one more,” you said\. Several times\./);
    const figure = html().match(/<figure class="binge-posters">[\s\S]*?<\/figure>/)?.[0];
    assert.ok(figure);
    assert.deepEqual([...figure.matchAll(/src="\/api\/img\?ref=ref-(\d)&#38;kind=thumb"/g)].map(m=>Number(m[1])),
      [0,1,2].slice(0,count));
    assert.match(figure,/<strong>Silo<\/strong>.*1 h 30 min/);
    assert.equal((figure.match(/data-cmd="binge"/g)||[]).length,count===1?0:Math.min(count,3));
    if(count>1) assert.match(figure,/aria-label="Film &#38; Co, 1 h 10 min"/);
  }
});

async function openTranscode({click,html}) {
  await click('play');
  const index = html().match(/aria-label="Transcode shame" data-value="(\d+)"/)?.[1];
  assert.ok(index);
  await click('goto',index);
}

function assertTranscode(html,percent,src) {
  const images = html.match(/<img [^>]*src="\/?assets\/transcode[^"]*\.jpg"[^>]*>/g) ?? [];
  assert.equal(images.length,1,`Expected one server illustration at ${percent}%`);
  assert.match(images[0],/alt="[^"]+"/);
  assert.ok(images[0].includes(`src="${src}"`),`Expected ${src} at ${percent}%, saw ${images[0]}`);
  assert.ok(html.includes(`data-number="${percent}%">${percent}%</span>`));
}

test('the transcode illustration follows the rounded percentage in both player and scrolling modes', async () => {
  const cases = [
    [0,100,0,'transcode-relaxed'],
    [20,100,20,'transcode-relaxed'],
    [204,1000,20,'transcode-relaxed'],
    [205,1000,21,'transcode-balanced'],
    [21,100,21,'transcode-balanced'],
    [40,100,40,'transcode-balanced'],
    [41,100,41,'transcode-mild'],
    [60,100,60,'transcode-mild'],
    [61,100,61,'transcode'],
    [80,100,80,'transcode'],
    [81,100,81,'transcode-overloaded'],
    [100,100,100,'transcode-overloaded'],
  ];
  const data = recap(1);
  for (const [transcodes,plays,percent,art] of cases) {
    const view = await page('',{...data,transcodes,plays});
    const src = '/assets/'+art+'.jpg';
    await view.click('scroll');
    assertTranscode(view.html(),percent,src);
    await openTranscode(view);
    assertTranscode(view.html(),percent,src);
  }
});

test('direct play keeps the sysadmin message and only abandoned movies get a graveyard', async () => {
  const direct = await page('',recap(1));
  await direct.click('scroll');
  assert.match(direct.html(),/Your devices are a sysadmin’s dream\./);
  assert.doesNotMatch(direct.html(),/graveyard\.jpg|The graveyard/);

  const {html,click} = await page('',{...recap(2),transcodes:1});
  await click('scroll');
  assertTranscode(html(),50,'/assets/transcode-mild.jpg');
  assert.match(html(),/<img alt="A film reel [^"]+" src="\/assets\/graveyard\.jpg"/);
  assert.match(html(),/data-number="1">1<\/span> movie<\/h1>/);
  await openTranscode({html,click});
  assertTranscode(html(),50,'/assets/transcode-mild.jpg');
  await click('next');
  assert.match(html(),/src="\/assets\/graveyard\.jpg"/);
});

test('the demo workload picker shows all five frames without changing the viewer’s history', async () => {
  const sample = runInNewContext(readFileSync(new URL('./dev/cinema/sample.js',import.meta.url),'utf8')+'\nsample');
  const {html,click} = await page('#transcode-preview',null,{},sample);
  const viewer = sample.years[2026].stories[sample.me.id];
  const before = viewer.transcodes;
  for (const [i,file] of ['transcode-relaxed','transcode-balanced','transcode-mild','transcode','transcode-overloaded'].entries()) {
    await click('workload',String(i));
    assertTranscode(html().split('<div class="workloads"')[0],10+20*i,'assets/'+file+'.jpg');
    assert.ok(html().includes(`data-value="${i}" aria-pressed="true"`));
  }
  assert.equal(viewer.transcodes,before);
});

test('the chapter preview uses local posters and relative illustration URLs', async () => {
  const sample = runInNewContext(readFileSync(new URL('./dev/cinema/sample.js',import.meta.url),'utf8')+'\nsample');
  const {html,click} = await page('#chapter-preview',null,{},sample);
  assert.match(html(),/“Just one more,” you said\. Several times\./);
  for(const name of ['matrix','parasite','interstellar']) assert.ok(html().includes('src="assets/'+name+'.jpg"'));
  await click('next');
  assertTranscode(html(),18,'assets/transcode-relaxed.jpg');
  await click('next');
  assert.match(html(),/src="assets\/graveyard\.jpg"/);
});
