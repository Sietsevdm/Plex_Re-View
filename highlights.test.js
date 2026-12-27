import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {runInNewContext} from 'node:vm';
import {buildWrapped} from './stats.js';
import {combine} from './sources.js';

const hour = 3600;
const at = local => Date.parse(local) / 1000;
const start = at('2026-01-01T12:00');
const film = (day, fields={}) => ({
  started:start + day * 86400, user_id:1, media_type:'movie', rating_key:11,
  title:'Example', duration:hour, percent_complete:100, ...fields,
});
const episode = (day, number, fields={}) => film(day, {
  media_type:'episode', title:'Episode', rating_key:100+Number(number),
  grandparent_rating_key:22, grandparent_title:'Series', parent_media_index:1, media_index:number,
  ...fields,
});
const recap = (rows, register) => buildWrapped(rows, '1', 2026, [], register);

test('empty highlights contain no plays, posters or progress from another viewer or year', () => {
  const d = recap([film(0,{user_id:2}),film(-1),film(365)]);
  assert.deepEqual(d.highlights, {
    calendar:Array(12).fill({pick:null,plex:0,silo:0}), comfort:null, rewatches:[],
    rescued:{count:0,titles:[]}, nightSeconds:0, directPlays:0,
  });
  assert.equal(achievements(d),'');
  assert.equal(fingerprint(d),'');
  assert.deepEqual(Array.from(earned(d)),[]);
  assert.equal(chapters(d,{}).length,0);
});

test('night time counts only actual seconds between local midnight and 05:00', () => {
  const rows = [
    film(0,{started:at('2026-01-01T23:30'),duration:2*hour}),
    film(0,{started:at('2026-01-03T04:45'),duration:hour}),
    film(0,{started:at('2026-01-04T05:00')}),
    film(0,{started:at('2026-01-05T23:00')}),
    film(0,{started:null,date:at('2026-01-06T00:00'),play_duration:300}),
    film(0,{started:at('2026-01-07T04:00'),play_duration:0}),
  ];
  assert.equal(recap(rows).highlights.nightSeconds, 5400+900+300);
  const overnight = film(0,{started:at('2026-01-10T23:30'),duration:26*hour});
  assert.equal(recap([overnight]).highlights.nightSeconds, 6.5*hour);
  // A local clock change can shorten or extend the interval.
  for (const date of ['2026-03-29','2026-10-25']) {
    const started = at(date+'T00:00');
    assert.equal(recap([film(0,{started,duration:7*hour})]).highlights.nightSeconds,at(date+'T05:00')-started);
  }
});

test('each month ranks by total time per series or movie and reuses the authorized poster', () => {
  const rows = [
    episode(3,1,{duration:1100}), episode(6,2,{duration:900}),
    film(7,{title:'Series',duration:1999}), film(40), film(42),
    film(80,{duration:0}), film(100,{duration:90000,user_id:2}),
    film(340,{title:'December',rating_key:33}),
  ];
  const registered = [];
  const d = recap(rows, item => {registered.push(item.type+' '+item.title);return 'art'+registered.length});
  const calendar = d.highlights.calendar;
  assert.equal(calendar.length,12);
  assert.deepEqual(calendar[0].pick, {title:'Series',seconds:2000,thumb:'/library/metadata/22/thumb',artRef:d.shows.top[0].artRef});
  assert.equal(calendar[1].pick.seconds,2*hour);
  assert.equal(calendar[1].pick.artRef,d.movies.top[0].artRef);
  assert.ok(calendar.slice(2,11).every(m=>!m.pick));
  assert.equal(calendar[11].pick.title,'December');
  assert.deepEqual(registered.sort(),['movie December','movie Series','tv Series']);
});

test('unknown or out-of-range completion never counts towards abandoning, recovering or replaying', () => {
  const invalid = [undefined,null,'','  ',false,true,'bad',-1,'101',NaN,Infinity];
  const rows = invalid.map((percent_complete,i)=>film(i,{percent_complete}));
  const d = recap([...rows,film(15)]);
  assert.equal(d.abandoned,0);
  assert.equal(d.highlights.rescued.count,0);
  assert.deepEqual(d.highlights.rewatches,[]);
  assert.equal(d.highlights.calendar[0].pick.seconds,(invalid.length+1)*hour);
  const valid = recap([film(0,{percent_complete:'0'}),film(1,{percent_complete:' 90 '})]);
  assert.equal(valid.abandoned,1);
  assert.equal(valid.highlights.rescued.count,1);
});

test('untitled, empty and non-video plays cannot win a month or generate highlight posters', () => {
  const rows = [
    film(0,{title:null,percent_complete:5}),film(1,{title:null}),film(2,{title:null}),
    episode(3,1,{grandparent_title:'  '}),episode(4,1,{grandparent_title:'  '}),
    film(5,{media_type:'track',duration:36000}),
    film(6,{title:'Only valid item',rating_key:33,duration:20}),
    film(32,{play_duration:0}),film(33,{duration:0}),
  ];
  const h = recap(rows).highlights;
  assert.equal(h.calendar[0].pick.title,'Only valid item');
  assert.equal(h.calendar[1].pick,null);
  assert.deepEqual(h.rewatches,[]);
  assert.equal(h.comfort,null);
  assert.equal(h.rescued.count,0);
});

test('linked sources share titles and ignore mirrored plays in highlights and awards', () => {
  const profile = 'silo:2:home';
  const p = film(0,{percent_complete:25});
  const s = film(0,{user_id:profile,rating_key:'silo:film',percent_complete:25});
  const rows = combine([p],[s,{...s,started:at('2026-02-01T12:00'),percent_complete:95}],
    [{user_id:'1'}],[{user_id:profile}],new Map([['1',profile]]),'all').rows;
  const d = recap(rows);
  const {calendar,rescued,rewatches} = d.highlights;
  assert.equal(d.split.duplicates,1);
  assert.deepEqual(calendar.slice(0,2).map(m=>[m.plex,m.silo]),[[hour,0],[0,hour]]);
  assert.equal(calendar[1].pick.thumb,calendar[0].pick.thumb);
  assert.equal(rescued.count,1);
  assert.deepEqual(rewatches,[]);
  assert.equal(d.abandoned,1);
  assert.match(achievements(d,5),/2 \/ 2 services/);
  const journey = chapters(d,{}).find(c=>c.label==='The platform switch');
  assert.equal((journey.html.match(/data-cmd="source-month"/g)||[]).length,12);
  assert.match(journey.html,/January · Plex 1 h · Silo 0 h/);
  assert.match(journey.html,/February · Plex 0 h · Silo 1 h/);
});

test('rescuing a movie needs a later completion, counts once per title and shows at most three posters', () => {
  const rows = [];
  for(let i=1;i<=4;i++) {
    const movie={title:'Movie '+i,rating_key:i};
    rows.push(film(i,{...movie,percent_complete:'49'}),film(i+5,{...movie,percent_complete:'90'}));
  }
  rows.push(film(11,{rating_key:1,title:'Movie 1',percent_complete:20}),film(13,{rating_key:1,title:'Movie 1'}));
  const {rescued,rewatches} = recap(rows.reverse()).highlights;
  assert.equal(rescued.count,4);
  assert.deepEqual(rescued.titles.map(t=>t.title),['Movie 1','Movie 2','Movie 3']);
  assert.deepEqual(rewatches.map(t=>[t.title,t.completions]),[['Movie 1',2]]);
});

test('resumes, incomplete plays, remakes and identical timestamps never invent a recovery', () => {
  const rows = [
    film(0,{percent_complete:50}),film(1),
    film(2,{percent_complete:49}),film(2),film(3,{percent_complete:89.99}),
    film(4,{title:'Remake',rating_key:null,year:1982,percent_complete:10}),
    film(5,{title:'Remake',rating_key:null,year:2022}),
    episode(6,1,{percent_complete:20}),episode(7,1),
  ];
  const {rescued,rewatches,comfort} = recap(rows).highlights;
  assert.equal(rescued.count,0);
  assert.equal(comfort,null);
  assert.equal(rewatches.length,1);
  assert.equal(rewatches[0].completions,2);
});

test('comfort show counts distinct repeated episodes and ranks by repeat completions', () => {
  const rows = [
    episode(0,'03',{parent_media_index:'01'}),episode(1,3),episode(2,3),
    episode(3,3,{parent_media_index:2}),episode(4,3,{parent_media_index:2}),
    episode(5,3,{percent_complete:89}), episode(6,3,{parent_media_index:0}),
    episode(7,null),episode(8,null),episode(9,'?'),episode(10,'?'),
    episode(11,3,{parent_media_index:null}),episode(12,3,{parent_media_index:null}),
    ...[13,14,15,16].map(day=>film(day)),
    ...[17,18].map(day=>episode(day,3,{grandparent_title:'Other',grandparent_rating_key:44})),
  ];
  const {comfort,rewatches} = recap(rows.reverse()).highlights;
  assert.deepEqual(comfort,{title:'Series',thumb:'/library/metadata/22/thumb',repeats:3,episodes:2});
  assert.deepEqual(rewatches.map(t=>[t.title,t.code,t.completions]),[
    ['Example','',4],['Series','S01E03',3],['Series','S02E03',2],
  ]);
});

test('Direct Play requires an explicit playback method on every play', () => {
  const methods = ['direct play','direct_play','DirectPlay','DIRECT-PLAY','direct stream','transcode',undefined];
  const d = recap(methods.map((transcode_decision,i)=>film(i,{transcode_decision})));
  assert.equal(d.highlights.directPlays,4);
  assert.match(achievements(d,4),/4 \/ 7 direct plays/);
  assert.match(achievements(d),/0 of 5 unlocked/);
  assert.doesNotMatch(achievements(d),/Double Agent/);
});

// Run the same collection renderer as the browser with the app's formatting helpers.
const window = {};
runInNewContext(readFileSync(new URL('./public/collection.js',import.meta.url),'utf8'),{window});
const esc = s => String(s).replace(/[<>"'&]/g,c=>'&#'+c.charCodeAt(0)+';');
const {achievements,chapters,posterYear,fingerprint,earned} = window.ReViewCollection({
  button:(cmd,text,_,type,attrs)=>'<button data-cmd="'+cmd+'" '+attrs+'>'+text+'</button>',
  cover:item=>'<span>'+esc(item.title)+'</span>',
  esc, icon:()=>'', kicker:String, big:String, number:String,
  hours:seconds=>String(seconds/hour), months:'January February March April May June July August September October November December'.split(' '),
  many:(n,t)=>n+' '+t+(n===1?'':'s'),fmt:String,pct:(n,t)=>Math.round(n*100/(t||1))+'%',
});

test('fingerprint uses one title per series but counts rewatches of individual numbered episodes', () => {
  const d = recap([
    episode(0,1),episode(0,2,{started:start+hour}),episode(0,1,{started:start+2*hour}),
    episode(1,1,{parent_media_index:2,percent_complete:90}),episode(2,null),film(3,{percent_complete:89}),
  ]);
  assert.deepEqual(d.highlights.fingerprint,{
    seconds:6*hour,bingeSeconds:3*hour,lateSeconds:0,repeatFinishes:1,identifiedFinishes:4,
    titles:2,identifiedPlays:6,finishes:5,knownProgress:6,
  });
  const scene = chapters(d,{}).find(c=>c.label==='Your viewing fingerprint');
  assert.equal(scene.detail,'50% bingeing');
  for (const html of [scene.html,fingerprint(d)]) {
    assert.match(html,/<svg class="radar"/);
    assert.match(html,/at least 3 hours/);
    assert.match(html,/midnight and 5 am/);
    assert.match(html,/90% of the runtime/);
    assert.deepEqual([...html.matchAll(/<dt>([^<]+)<\/dt>\s*<dd><b>([^<]+)<\/b>/g)].map(m=>m.slice(1)),[
      ['Bingeing','50%'],['Late nights','0%'],['Rewatches','25%'],['Variety','33%'],['Completion','83%'],
    ]);
  }
});

test('missing progress and unidentified items never become false zeroes on the radar', () => {
  const d = recap([film(0,{title:null,percent_complete:null})]);
  const html = fingerprint(d);
  assert.equal((html.match(/<b>—<\/b>/g)||[]).length,3);
  assert.equal((html.match(/<circle /g)||[]).length,2);
  assert.match(html,/No data/);
  assert.doesNotMatch(html,/NaN|undefined|Infinity|<g class="radar-line"><polygon/);
  const zero = fingerprint(recap([film(0,{percent_complete:0})]));
  assert.match(zero,/<dt>Completion<\/dt>\s*<dd><b>0%/);
  assert.match(zero,/<dt>Rewatches<\/dt>\s*<dd><b>—/);
  assert.equal(fingerprint(recap([film(0,{duration:0})])),'');
});

test('fingerprint and secret awards follow the source filter, counting linked mirrors just once', () => {
  const id = 'silo:2:home';
  const a = film(0), b = film(0,{rating_key:12,title:'Second',started:start+hour});
  const c = film(0,{rating_key:'silo:3',title:'Third',started:start+2*hour,user_id:id});
  const byScope = scope => recap(combine([a,b],[{...a,user_id:id,rating_key:'silo:1'},c],
    [{user_id:'1'}],[{user_id:id}],new Map([['1',id]]),scope).rows);
  const both = byScope('all');
  assert.equal(both.highlights.fingerprint.bingeSeconds,3*hour);
  assert.equal(both.highlights.fingerprint.repeatFinishes,0);
  assert.equal(both.highlights.fingerprint.titles,3);
  assert.deepEqual(Array.from(earned(both)),['Double Agent','Triple Bill']);
  for(const scope of ['plex','silo']){
    const single = byScope(scope);
    assert.equal(single.highlights.fingerprint.bingeSeconds,0);
    assert.equal(single.highlights.secrets,undefined);
    assert.doesNotMatch(achievements(single,6),/Triple Bill|three different movies|Secret achievements/);
  }
});

test('only discovered secrets reach the viewer, award detail, chapter summary and credits', () => {
  const plays = [
    episode(0,1),episode(0,1,{started:start+hour}),episode(1,1),episode(2,1,{percent_complete:89}),
    episode(2,1,{user_id:2}),episode(-1,1),film(3,{percent_complete:25}),film(4),film(4,{started:start+hour}),
  ];
  const before = recap(plays);
  assert.equal(before.highlights.secrets,undefined);
  assert.deepEqual(Array.from(earned(before)),[]);
  assert.doesNotMatch(achievements(before,7),/Secret achievements/);
  const after = recap([...plays,episode(5,1),film(6)].reverse());
  assert.deepEqual(Array.from(earned(after)),['Déjà View','Undead Encore']);
  const page = achievements(after,7);
  assert.match(page,/data-value="7" aria-pressed="true"/);
  assert.match(page,/Finish the same episode on three different days/);
  assert.match(achievements(after,8,true),/finish it again on a later day/);
  assert.match(chapters(after,{}).find(c=>c.label==='Achievements').description,/Déjà View · Undead Encore/);
  assert.doesNotMatch(JSON.stringify(after)+page,/Triple Bill|Around the Clock/);
  assert.doesNotMatch(readFileSync(new URL('./public/collection.js',import.meta.url),'utf8'),
    /Triple Bill|Déjà View|Undead Encore|Around the Clock|three different movies|three different days/);
});

test('Around the Clock needs a valid start in all 24 local hours, independent of progress reports', () => {
  const plays = Array.from({length:24},(_,i)=>film(0,{
    started:new Date(2026,0,i+1,i).getTime()/1000,percent_complete:null,
  }));
  assert.deepEqual(Array.from(earned(recap(plays))),['Around the Clock']);
  const last = plays.pop();
  for(const patch of [{media_type:'track'},{duration:0},{user_id:3}]){
    assert.equal(recap([...plays,{...last,...patch}]).highlights.secrets,undefined);
  }
});

test('all six awards unlock exactly at their goals and show capped progress', () => {
  const d = recap(Array.from({length:30},(_,day)=>film(day,{
    started:new Date(2026,0,1+day,day<20?0:12).getTime()/1000,
    duration:(day===0?10:day<20?5:1)*hour, source:day<15?'plex':'silo',
    percent_complete:20, transcode_decision:'direct_play',
  })));
  const html = achievements(d,4);
  assert.match(html,/6 of 6 unlocked/);
  assert.match(html,/100% direct play/);
  assert.equal((html.match(/data-earned="true"/g)||[]).length,6);
  assert.equal((html.match(/aria-pressed="true"/g)||[]).length,1);
  assert.match(achievements({...d,streak:90},2),/<progress value="1" max="1" aria-label="Unstoppable progress"/);
  const below = {...d,streak:29,abandoned:29,binge:{seconds:10*hour-1},split:{plex:hour,silo:0},
    highlights:{...d.highlights,nightSeconds:100*hour-1,directPlays:29}};
  assert.match(achievements(below),/0 of 6 unlocked/);
  assert.match(achievements(below,5),/1 \/ 2 services/);
  const chapter = chapters(d,{}).find(c=>c.label==='Achievements');
  assert.equal(chapter.detail,'6 of 6 unlocked');
  assert.match(chapter.description,/Marathon Master.*Midnight Director.*Unstoppable.*Grave Digger.*Server’s Best Friend.*Double Agent/);
});

test('illustrated repeat chapters keep separate episode counts and one poster per ranked title', () => {
  const d = recap([film(1)]);
  const show = {title:'A Very Long <Show> & Friends',repeats:4,episodes:2};
  d.highlights.comfort = show;
  for (let count=1;count<=3;count++) {
    d.highlights.rewatches = Array.from({length:count},(_,i)=>({
      title:i?'Film '+i:show.title,code:i?null:'S02E05',completions:4-i,
    }));
    const scenes = chapters(d,{});
    const comfort = scenes.find(c=>c.label==='Your comfort show');
    const replays = scenes.find(c=>c.label==='The Rewatch King');
    assert.match(comfort.html,/4 repeat viewings<\/strong> across 2 episodes/);
    assert.equal((replays.html.match(/<figure>/g)||[]).length,count);
    assert.match(replays.html,/S02E05[\s\S]+4 complete plays/);
    if(count>1) assert.match(replays.html,/Movie[\s\S]+3 complete plays/);
    for (const scene of [comfort,replays]) {
      assert.equal(scene.cover.title,show.title);
      assert.match(scene.html,/&#60;Show&#62; &#38; Friends/);
      assert.doesNotMatch(scene.html,/<Show>/);
    }
  }
});

test('chapters depend on actual viewing, with escaped title text and selectable month details', () => {
  const first = recap([film(40,{title:'<Film>'})]);
  const sparse = chapters(first,{});
  assert.deepEqual(Array.from(sparse,c=>c.label),['Your year in posters','The Night Owl','Your viewing fingerprint','Achievements']);
  const poster = posterYear(first.highlights.calendar,0);
  assert.match(poster,/February · 1 h/);
  assert.equal((poster.match(/class="month-tile muted"/g)||[]).length,11);
  assert.doesNotMatch(poster,/<Film>/);
  assert.match(poster,/&#60;Film&#62;/);
  const active = recap([episode(0,4),episode(1,4),film(2,{percent_complete:19}),film(40),film(41,{started:at('2026-02-15T00:00')})]);
  const rich = chapters(active,{month:1});
  assert.match(rich.find(c=>c.label==='Your year in posters').html,/February · 2 h/);
  const revival = rich.find(c=>c.label==='Back from the Grave');
  assert.equal(revival.illustration.src,'assets/back-from-grave.jpg');
  assert.equal(revival.illustration.motion,'phoenix');
  assert.match(revival.html,/<figcaption>/);
  const comfort = rich.find(c=>c.label==='Your comfort show');
  assert.equal(comfort.cover.title,'Series');
  assert.equal(comfort.illustration.motion,'cat');
  assert.match(comfort.html,/1 repeat viewing<\/strong> across 1 episode /);
  const replays = rich.find(c=>c.label==='The Rewatch King');
  assert.equal(replays.illustration.motion,'lion');
  assert.match(replays.html,/S01E04[\s\S]+2 complete plays/);
  const owl = rich.find(c=>c.label==='The Night Owl');
  const early = sparse.find(c=>c.label==='The Night Owl');
  assert.equal(owl.illustration.src,'assets/night-owl.jpg');
  assert.equal(owl.illustration.motion,'owl');
  assert.ok(owl.illustration.tier>early.illustration.tier);
  assert.notEqual(owl.html,early.html);
});
