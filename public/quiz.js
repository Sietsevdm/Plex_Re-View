// A round overlays its reveal chapter. Keep quiz state out of chapter
// labels, thumbnails, the share picker and the short cut.
window.ReViewQuiz = ({esc,button,icon,kicker,hours,months})=>{
  const plural=(n,unit)=>n+' '+unit+(Number(n)===1?'':'s');
  const scale=s=>s<60?1:s<3600?60:3600;
  const watchTime=(s,step=scale(s))=>step===3600?plural(hours(s),'hour'):
    plural(Math.max(1,Math.round(s/step)),step===1?'second':'minute');

  // Sample both sides of the actual value. Deduplicate after formatting,
  // since two different durations can round to the same number of hours.
  function numbers(value,format,variant,limit=Infinity,step=1){
    const choices=new Set([format(value)]);
    const scales=[[.76,.89,1.18,1.31],[1.16,.82,1.28,.73],[1.27,1.12,.84,.72]][variant%3];
    for(const n of [...scales.map(scale=>value*scale),value+step,value+2*step,value-step,value-2*step]){
      if(n>=1&&n<=limit) choices.add(format(n));
      if(choices.size===3) break;
    }
    return [...choices];
  }
  function titles(top){
    const best=top?.[0];
    if(!best?.title?.trim()||!(best.seconds>0)||top[1]?.seconds===best.seconds) return [];
    const titles=new Map();
    for(const item of top){
      const name=item.title?.trim();
      if(!name||!item.seconds) continue;
      const key=name.normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')||name;
      if(!titles.has(key)) titles.set(key,name);
    }
    return [...titles.values()].slice(0,3);
  }

  // Rebuilding the player (e.g. after metadata loads) must not reshuffle an
  // answer under the viewer's finger. Increment the seed for a new attempt.
  function rounds(d,seed=0) {
    if(!d?.plays||!(d.totalSeconds>0)) return [];
    const list=[];
    const variation=Math.abs(Math.trunc(d.totalSeconds)+d.plays+Math.trunc(seed));
    function add(before,lead,accent,hint,choices,reveal){
      if(choices.length!==3) return;
      const [correct,...options]=choices;
      const n=Math.floor(variation/3**(list.length+1));
      const answer=(n+variation)%3;
      if(n%2) options.reverse();
      options.splice(answer,0,correct);
      list.push({before,prompt:lead+' '+accent,lead,accent,hint,options,answer,reveal});
    }
    const step=scale(d.totalSeconds);
    add('Total watch time','How long did you','watch in '+d.year+'?',
      'Count every movie and episode, including rewatches.',numbers(d.totalSeconds,s=>watchTime(s,step),variation,Infinity,step),
      'You watched '+watchTime(d.totalSeconds)+'.');
    const films=titles(d.movies?.top),shows=titles(d.shows?.top);
    if(films.length===3){
      add('Top movie','Which movie did you','watch most?', 'Go by total time watched, including replays.',films,
        films[0]+' took the top spot with '+watchTime(d.movies.top[0].seconds)+'.');
    }else if(shows.length===3){
      add('Top show','Which show did you','watch most?', 'Add up the minutes across all episodes.',shows,
        shows[0]+' took the top spot with '+watchTime(d.shows.top[0].seconds)+'.');
    }else if(d.activeDays>0){
      const limit=Math.min(d.elapsedDays||366,d.plays);
      if(limit>=3){
        add('Your breakdown','On how many days','did you watch?', 'One play or a whole marathon counts as one day.',
          numbers(d.activeDays,n=>plural(Math.round(n),'day'),variation+1,limit),'You watched on '+plural(d.activeDays,'day')+'.');
      }else{
        const options=['Movies only','TV shows only','Movies and TV shows'];
        const correct=d.movies?.plays?(d.shows?.plays?2:0):1;
        const [pick]=options.splice(correct,1);
        add('Your breakdown','What did you','watch?', 'Think of every play this year.',[pick,...options],
          'You watched '+pick.replace('Movies','movies')+'.');
      }
    }
    const ranked=(d.months||[]).map((seconds,i)=>({name:months[i],seconds})).sort((a,b)=>b.seconds-a.seconds);
    const peak=ranked[0];
    if(peak?.seconds>0){
      // The recap uses the first peak in a tie. Ask for the earliest if we
      // cannot supply two genuinely quieter months.
      const others=ranked.filter(row=>row.seconds<peak.seconds);
      const tied=ranked[1]?.seconds===peak.seconds;
      const earliest=others.length<2;
      add('Busiest month',earliest?'Which month first hit':'Which month had the',earliest?'your peak?':'most watch time?',
        earliest?'Several months tied. Choose the earliest.':tied?'There was a tie. Pick the busiest of these three.':'Every minute counts, from quick episodes to movie marathons.',
        [peak,...(earliest?ranked.slice(1,3):others.slice(0,2))].map(row=>row.name),
        'You watched '+watchTime(peak.seconds)+' in '+peak.name+'.');
    }
    return list;
  }

  function view(rounds,index,answers=[]) {
    const round=rounds[index];
    if(!round) return '';
    const {lead,accent,prompt,hint,options,answer}=round;
    const selected=answers[index],skipped=selected===-1;
    const revealed=skipped||(Number.isInteger(selected)&&selected>=0&&selected<options.length);
    const correct=selected===answer;
    const score=rounds.filter((r,i)=>answers[i]===r.answer).length;
    const complete=revealed&&rounds.every((_,i)=>Number.isInteger(answers[i]));
    const outcome=skipped?'Skipped':correct?'You got it!':'Not quite.';
    const heading=complete?`Your score <span class="gold">${score} / ${rounds.length}</span>`:
      `${esc(lead)} <span class="gold">${esc(accent)}</span>`;
    const choices=options.map((text,i)=>{
      const right=revealed&&i===answer,wrong=revealed&&i===selected&&!right;
      const state=right?'right':wrong?'wrong':'';
      const caption=right?(correct?'Your answer · Correct':'Correct answer'):wrong?'Your answer':'';
      const label=`<span class="quiz-letter">${'ABC'[i]}</span><span class="quiz-value">${esc(text)}${caption?`<small>${caption}</small>`:''}</span>`;
      const symbol=right?'check':wrong?'close':'arrow';
      return button('quiz-answer',label+icon(symbol),'','quiz-choice'+(state?' '+state:''),
        `data-value="${i}"${revealed?' disabled':''}`);
    }).join('');
    const progress=rounds.map((r,i)=>{
      const status=i===index&&!revealed?'current':answers[i]===r.answer?'right':answers[i]>=0?'wrong':'';
      return `<i class="${status}"></i>`;
    }).join('');
    const actions=revealed?
      button('quiz-next','Continue'+icon('arrow'),'','action primary')+
        (complete?button('quiz-replay','Try again','refresh','textlink'):''):
      button('quiz-skip','Skip question'+icon('next'),'','textlink');
    return `<div class="quiz">
      <div class="quiz-copy">
        ${kicker('How well do you know yourself?')}
        <h1 class="display">${heading}</h1>
        ${revealed?`<p class="quiz-feedback" role="status"><b>${outcome}</b> ${esc(round.reveal)}</p>`:
          `<p>${hint}</p>`}
        <div class="quiz-round"><span aria-hidden="true">${progress}</span>Question ${index+1} of ${rounds.length}</div>
      </div>
      <div class="quiz-controls">
        <div class="quiz-choices" role="group" aria-label="${esc(prompt)}">${choices}</div>
        <div class="quiz-actions">${actions}</div>
      </div>
    </div>`;
  }
  return {rounds,view};
};
