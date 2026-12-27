import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {runInNewContext} from 'node:vm';

const source=file=>readFileSync(new URL(file,import.meta.url),'utf8');
const window={};
runInNewContext(source('public/quiz.js'),{window});
const months=Array.from({length:12},(_,i)=>new Date(2026,i,1).toLocaleDateString('en-GB',{month:'long'}));
const hours=s=>(s<36000?Math.round(s/360)/10:Math.round(s/3600)).toLocaleString('en-GB');
const quiz=window.ReViewQuiz({months,hours,
  esc:value=>String(value).replace(/[&<>"]/g,c=>'&#'+c.charCodeAt(0)+';'),
  button:(cmd,html,id,cls,attrs='')=>`<button class="${cls}" data-cmd="${cmd}" ${attrs}>${html}</button>`,
  icon:name=>`<svg data-icon="${name}"></svg>`,kicker:s=>`<div>${s}</div>`,
});
const demo=runInNewContext(source('dev/cinema/sample.js')+';sample');
const story=demo.years[2026].stories[1];
const answer=round=>round.options[round.answer];

test('three stable, replayable rounds precede the matching stats for each active demo viewer',()=>{
  for(const {stories} of Object.values(demo.years)) for(const d of Object.values(stories)){
    const rounds=quiz.rounds(d);
    if(!d.plays){assert.equal(rounds.length,0);continue;}
    assert.deepEqual(Array.from(rounds,r=>r.before),['Total watch time','Top movie','Busiest month']);
    assert.equal(answer(rounds[0]),hours(d.totalSeconds)+' hours');
    assert.equal(answer(rounds[1]),d.movies.top[0].title);
    assert.equal(answer(rounds[2]),months[d.months.indexOf(Math.max(...d.months))]);
    assert.deepEqual(quiz.rounds(d),rounds);
    const retry=quiz.rounds(d,1);
    for(const [i,r] of rounds.entries()){
      assert.equal(new Set(r.options).size,3);
      assert.equal(answer(retry[i]),answer(r));
      assert.notEqual(retry[i].answer,r.answer);
    }
  }
});

test('a tied or duplicate movie list uses TV, then viewing days when the show choices are ambiguous',()=>{
  const top=[{title:'One',seconds:120},{title:'Two',seconds:120},{title:'Three',seconds:30}];
  const tied={...story,movies:{top}};
  const second=quiz.rounds(tied)[1];
  assert.equal(second.before,'Top show');
  assert.equal(answer(second),story.shows.top[0].title);
  const limited={...tied,activeDays:3,elapsedDays:3,shows:{top:[...top,{title:'Thrée',seconds:12}]}};
  const fallback=quiz.rounds(limited)[1];
  assert.equal(fallback.before,'Your breakdown');
  assert.equal(answer(fallback),'3 days');
  assert.deepEqual([...fallback.options].sort(),['1 day','2 days','3 days']);
  const duplicate={...tied,shows:{top:[top[0],top[2],{title:'THRÉE!',seconds:12}]}};
  assert.equal(quiz.rounds(duplicate)[1].before,'Your breakdown');
});

test('sparse histories still have distinct durations and never grade an equally busy month as a miss',()=>{
  const d={plays:1,year:2026,elapsedDays:1,activeDays:1,
    movies:{plays:1,top:[]},shows:{plays:0,top:[]},months:[500,500,...Array(10).fill(0)]};
  for(const totalSeconds of [1,45,59,60,68,85,90,120,360,3599,3600,35999,36000]) {
    const [time,breakdown,month]=quiz.rounds({...d,totalSeconds});
    assert.equal(new Set(time.options).size,3);
    assert.equal(answer(breakdown),'Movies only');
    assert.equal(answer(month),'January');
    assert.ok(!month.options.includes('February'));
  }
  const flat=quiz.rounds({...d,totalSeconds:1200,months:Array(12).fill(100)})[2];
  assert.match(flat.prompt,/first/);
  assert.equal(answer(flat),'January');
});

test('before answering the rendered overlay reveals no ranking, artwork, hidden markers or answer keys',()=>{
  const rounds=quiz.rounds(story);
  for(const [i,round] of rounds.entries()){
    const html=quiz.view(rounds,i,[]);
    assert.equal(html.match(/data-cmd="quiz-answer"/g).length,3);
    assert.match(html,/data-cmd="quiz-skip"/);
    assert.doesNotMatch(html,/Correct|quiz-next|quiz-replay|quiz-feedback|<img|disabled|thumb|artRef|data-cmd="card"/);
    const altered=rounds.map(r=>({...r,answer:(r.answer+1)%3,reveal:'SPOILER'}));
    assert.equal(quiz.view(altered,i),html);
    assert.ok(!html.includes(round.reveal));
  }
});

test('feedback locks choices, handles skipped rounds, escapes titles and only scores this attempt',()=>{
  const unsafe={...story,movies:{top:[{title:'<Film & title>',seconds:500000},...story.movies.top.slice(1)]}};
  const rounds=quiz.rounds(unsafe);
  const answers=[-1,rounds[1].answer,(rounds[2].answer+1)%3];
  const second=quiz.view(rounds,1,answers.slice(0,2));
  assert.match(second,/You got it!/);
  assert.doesNotMatch(second,/<Film|quiz-replay/);
  assert.match(second,/&#60;Film &#38; title&#62;/);
  const last=quiz.view(rounds,2,answers);
  assert.doesNotMatch(quiz.view(rounds,2,[answers[0],null,answers[2]]),/Your score|quiz-replay/);
  assert.match(quiz.view(rounds,1,answers),/Your score/);
  assert.equal(last.match(/ disabled/g).length,3);
  assert.match(last,/Correct answer/);
  assert.match(last,/Your answer/);
  assert.match(last,/1 \/ 3/);
  assert.match(last,/data-cmd="quiz-next"/);
  assert.match(last,/data-cmd="quiz-replay"/);
  assert.match(quiz.view(rounds,2,rounds.map(r=>r.answer)),/3 \/ 3/);
  assert.doesNotMatch(quiz.view(quiz.rounds(unsafe,1),0,[]),/Your score|disabled/);
});
