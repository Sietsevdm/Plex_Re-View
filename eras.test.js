import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {runInNewContext} from 'node:vm';

const source=file=>readFileSync(new URL(file,import.meta.url),'utf8');
const window={};
runInNewContext(source('public/eras.js'),{window});
const esc=value=>String(value).replace(/[&<>"]/g,c=>'&#'+c.charCodeAt(0)+';');
const eras=window.ReViewEras({
  esc,fmt:n=>String(n),hours:n=>Math.round(n/3600),icon:()=>'',kicker:s=>s,
  months:Array.from({length:12},(_,i)=>new Date(2026,i,1).toLocaleDateString('en-GB',{month:'long'})),
  button:(cmd,html,icon,cls,attrs)=>`<button data-cmd="${cmd}" class="${cls}" ${attrs}>${html}</button>`,
  cover:item=>`<span class="cover">${esc(item.title)}</span>`,
});

test('each active offline story has illustrated era chapters matching its own monthly totals',()=>{
  const demo=runInNewContext(source('dev/cinema/sample.js')+';sample');
  runInNewContext(source('dev/cinema/eras-sample.js'),{window});
  window.ReViewErasSample(demo);
  for(const {stories} of Object.values(demo.years)) for(const d of Object.values(stories)){
    const chapters=eras.chapters(d,{});
    if(!d.plays){assert.equal(chapters.length,0);continue;}
    assert.deepEqual(Array.from(chapters,s=>s.label),
      ['Time machine','The late bloomer','The one that got away','Your biggest discovery',
        'The long goodbye','Your perfect movie night','Your viewing evolution']);
    const {timeMachine,gotAway,discovery,lateBloomer,longGoodbye,movieNight,evolution}=d.retrospective;
    for(const card of [timeMachine.oldest,timeMachine.newest,gotAway,discovery,lateBloomer,longGoodbye,movieNight.film])
      assert.ok(demo.assets[card.title]);
    for(const row of evolution){
      assert.equal(row.seconds,d.months[row.month-1]);
      if(row.seconds) assert.ok(demo.assets[row.movie.title] && demo.assets[row.show.title]);
    }
    const html=chapters.map(s=>s.content()).join('');
    assert.doesNotMatch(html,/undefined|NaN|Invalid Date/);
    assert.equal(html.match(/data-cmd="era-month"/g).length,12);
    assert.equal(html.match(/aria-pressed="true"/g).length,1);
  }
});

test('limited histories omit unsupported chapters and show a dated title once',()=>{
  const film={title:'<Film & title>',year:1988,seconds:60};
  const timeMachine={oldest:film,newest:film,known:1,total:2,decade:1980,seconds:60};
  const [chapter,...others]=eras.chapters({retrospective:{timeMachine,evolution:[{month:1,seconds:0}]}},{});
  assert.equal(others.length,0);
  const html=chapter.content();
  assert.equal(html.match(/class="cover"/g).length,1);
  assert.match(html,/1 of 2 titles/);
  assert.doesNotMatch(html,/<Film/);
});

test('a late-night discovery uses elapsed time even when two calendar dates are involved',()=>{
  const discovery={title:'One night',episodes:2,seasons:1,
    start:'2026-03-22',end:'2026-03-23',elapsedSeconds:5700,days:2};
  const [chapter]=eras.chapters({retrospective:{discovery}},{});
  assert.equal(chapter.detail,'1h 35m');
  assert.match(chapter.content(),/22 Mar – 23 Mar/);
  assert.doesNotMatch(chapter.content(),/2 days/);
});

test('the first-watch timeline and verified completion span include both years and their own artwork',()=>{
  const lateBloomer={title:'Old <film>',type:'movie',year:1975,day:'2026-03-08'};
  const longGoodbye={title:'Long <series>',year:2009,start:'2024-12-30',end:'2026-01-03',
    elapsedSeconds:369*86400+400,episodes:62,seasons:5};
  const [late,long]=eras.chapters({retrospective:{lateBloomer,longGoodbye}},{});
  assert.equal(late.backdrop,lateBloomer);
  assert.equal(late.detail,'51 years later');
  assert.match(late.content(),/Released.*1975.*8 Mar 2026/s);
  assert.equal(long.backdrop,longGoodbye);
  assert.equal(long.detail,'369 days');
  assert.match(long.content(),/62 episodes across 5 seasons.*30 Dec 2024.*3 Jan 2026/s);
  assert.doesNotMatch(late.content()+long.content(),/<film>|<series>/);
  const [fresh,short]=eras.chapters({retrospective:{
    lateBloomer:{...lateBloomer,year:2026,type:'tv'},
    longGoodbye:{...longGoodbye,start:'2026-01-02',elapsedSeconds:5700},
  }},{});
  assert.match(fresh.content(),/First aired/);
  assert.doesNotMatch(fresh.content(),/0 years/);
  assert.equal(short.detail,'1h 35m');
});

test('the cinema ticket uses the film backdrop and formats the four personal values, keeping the name off share details',()=>{
  const movieNight={film:{title:'Feature'},weekday:3,minute:1230,genre:'Science <Fiction>',
    seconds:7440,plays:14};
  const [scene]=eras.chapters({retrospective:{movieNight},year:2026,user:{name:'A <viewer>'}},{});
  assert.equal(scene.backdrop,movieNight.film);
  assert.equal(scene.detail,'Wednesday · 20:30');
  assert.equal(scene.description,'Science <Fiction> · 2h 04m');
  const html=scene.content();
  assert.match(html,/Your perfect movie night.*Wednesday.*20:30.*Science .*2h 04m/s);
  assert.match(html,/Reserved for A .*2026.*14 movie plays/s);
  assert.doesNotMatch(html,/<viewer>|<Fiction>/);
  const [unknown]=eras.chapters({retrospective:{movieNight:{...movieNight,weekday:0,
    minute:0,genre:null,seconds:600,plays:1}},year:2024},{});
  assert.equal(unknown.detail,'Sunday · 00:00');
  assert.match(unknown.content(),/No genre data.*10 min.*1 movie play lasting/s);
  assert.doesNotMatch(unknown.content(),/undefined|null|NaN/);
});

test('arrow shortcuts stay inside the month strip, skip gaps and update the share card selection',()=>{
  const d={retrospective:{partial:true,evolution:[
    {month:1,seconds:0},{month:2,seconds:350,movie:{title:'Film',seconds:350}},{month:3,seconds:0},
    {month:4,seconds:600,genre:{name:'<Genre>',seconds:500},show:{title:'<Show>',seconds:600}},
  ]}};
  const state={eraMonth:3};
  const [scene]=eras.chapters(d,state);
  const html=scene.content();
  assert.match(html,/February/);
  assert.match(html,/No genre information/);
  assert.match(html,/Some records are incomplete/);
  const detail={},view={querySelectorAll:()=>choices,querySelector:()=>detail};
  let focused;
  const choices=[1,2,3,4].map(month=>({
    dataset:{value:String(month)},setAttribute(name,value){this[name]=value;},
    closest:sel=>sel==='.era-evolution'?view:choices[month-1],
    parentElement:{querySelectorAll:()=>[choices[1],choices[3]]},
    focus(){focused=month;},click(){eras.selectMonth(d,state,this);},
  }));
  function key(key,target,expected){
    let prevented=false;
    assert.ok(eras.monthKey({key,target:choices[target-1],preventDefault(){prevented=true;}}));
    assert.ok(prevented);
    assert.equal(focused,expected);
    assert.equal(state.eraMonth,expected);
    assert.equal(choices[expected-1]['aria-pressed'],'true');
    assert.equal(choices.filter(n=>!n.tabIndex).length,1);
  }
  key('ArrowRight',2,4);
  assert.match(detail.innerHTML,/April/);
  assert.doesNotMatch(detail.innerHTML,/<Genre>|<Show>|Top movie/);
  assert.match(eras.chapters(d,state)[0].detail,/April/);
  key('ArrowRight',4,2);
  key('ArrowLeft',2,4);
  key('Home',4,2);
  key('End',2,4);
  assert.equal(eras.monthKey({key:'ArrowRight',target:{closest:()=>null}}),false);
});
