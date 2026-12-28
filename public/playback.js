// Private recap preferences, chapter bookmarks and genre cues.
window.ReViewPlayback=({demo,account,state,button,esc,kicker,quiz,onError})=>{
  // Keep the story independent of which service supplies a chapter. The
  // three quiz reveals occur in order, before related chapters give them away.
  const acts=[
    ['Your year at a glance',[
      'Total watch time','Your breakdown','Top show','Top shows','Top movie','Top movies','Year comparison','Bookends']],
    ['Your viewing rhythm',[
      'Daily rhythm','The Night Owl','Busiest month','Your viewing evolution',
      'Longest streak','Biggest binge','The Midnight Marathon']],
    ['Exploring your taste',[
      'The Director’s Chair','The rabbit hole','Around the World','Time machine','The late bloomer',
      'The plot twist','The unexpected double feature','Your perfect movie night','The box office']],
    ['Stories that stuck',[
      'Your biggest discovery','The obsession','Your comfort show','The Rewatch King',
      'The comeback tour','The long goodbye','The franchise collector']],
    ['Behind the scenes',['The platform switch','Trusty sidekick','Transcode shame']],
    ['Unfinished business',['The graveyard','Back from the Grave','The one that got away','The pilot graveyard']],
    ['On your server',['Server leaderboard','Taste twin','The other side','The hidden gem']],
    ['The closing act',[
      'Your viewing fingerprint','Your viewing personality','Viewer personality','Achievements','Your year in posters']],
  ];
  const order=new Map(acts.flatMap(([act,labels])=>labels.map(label=>[label,act]))
    .map(([label,act],rank)=>[label,{act,rank}]));
  function arrange(entries){
    for(const scene of entries){
      const place=order.get(scene.comparison?'Year comparison':scene.label);
      scene.act=place?.act||'The closing act';
      scene.rank=place?.rank??order.size;
    }
    return entries.sort((a,b)=>a.rank-b.rank);
  }
  // Use native buttons for each step so touch, keyboard and autoplay
  // share the same boundaries, quiz gates and chapter bookmarks.
  function bindTouch(root,step){
    let start;
    const interactive='button,a,input,select,textarea,label,summary,[contenteditable],[role=button],dialog,'+
      '.transport,.segments,.chart,.world-map,.pilot-list,.reel-cabinet,.poster-switch';
    const cancel=()=>{start=null};
    root.addEventListener('pointerdown',e=>{
      cancel();
      if(e.pointerType!=='touch'||!e.isPrimary||e.defaultPrevented) return;
      const screen=e.target.closest('.playback,.credit-roll');
      if(!screen||screen.matches('.quiz-screen,.exploring')||e.target.closest(interactive)) return;
      // When cinema mode hides the chrome it also hides its hit targets.
      // These regions should only wake the controls, never skip a chapter.
      const header=screen.querySelector(':scope > .between');
      const footer=screen.querySelector('.segments')?.parentElement;
      if(!header||!footer||e.clientY<=header.getBoundingClientRect().bottom||
          e.clientY>=footer.getBoundingClientRect().top) return;
      start={id:e.pointerId,x:e.clientX,y:e.clientY,time:e.timeStamp,screen,moved:false};
    },{passive:true});
    root.addEventListener('pointermove',e=>{
      if(!start||start.id!==e.pointerId) return;
      const dx=Math.abs(e.clientX-start.x),dy=Math.abs(e.clientY-start.y);
      if(dx>10||dy>10) start.moved=true;
      if(dy>14&&dy>dx) cancel();
    },{passive:true});
    root.addEventListener('pointercancel',cancel);
    root.addEventListener('pointerup',e=>{
      const touch=start;
      cancel();
      if(!touch||e.pointerId!==touch.id||!touch.screen.isConnected||document.hidden) return;
      const {screen,x,y,time,moved}=touch;
      const dx=e.clientX-x,dy=Math.abs(e.clientY-y),elapsed=e.timeStamp-time;
      const {width,left}=screen.getBoundingClientRect();
      let forward;
      if(!moved&&Math.abs(dx)<=10&&dy<=10&&elapsed<400){
        const side=(x-left)/width;
        if(side>.30&&side<.70) return;
        forward=side>=.70;
      }else if(elapsed<900&&Math.abs(dx)>=Math.max(44,Math.min(80,width*.13))&&Math.abs(dx)>dy*1.6){
        forward=dx>0;
      }else return;
      const cmd=(screen.matches('.credit-roll')?'roll-':'')+(forward?'next':'prev');
      const target=screen.querySelector(`[data-cmd="${cmd}"]`);
      if(target&&!target.disabled) step(target);
    });
    document.addEventListener('visibilitychange',cancel);
  }
  // Only a stable, public chapter identifier travels with the bookmark.
  // Never send chapter text, the summary title (which contains a name), or an index.
  function key(scene){
    if(scene.summary) return 'your-summary';
    return scene.label.normalize('NFKD').toLowerCase().replace(/['’]/g,'').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
  }
  const position=(list,resume)=>resume?list.findIndex(s=>key(s)===resume.chapter):-1;
  const locked=d=>!!(d.plays&&d.playback?.spoilers&&!d.playback.finished);
  let pending;
  function change(d,patch){
    const who=account(),{scope,year,viewer}=state();
    if(!who||!demo&&(!who.healthToken||!live.savePlayback)) return false;
    const prefs={};
    for(const k of ['spoilers','collapsed']) if(k in patch) prefs[k]=patch[k];
    if(d) d.playback={...d.playback,...patch};
    if(demo){
      for(const {stories} of Object.values(demo.years)){
        const story=stories[viewer];
        if(story) story.playback={...story.playback,...prefs};
      }
      return true;
    }
    const before=who.playback;
    who.playback={...who.playback,...prefs};
    // Serialize writes so quick chapter jumps cannot replace a newer bookmark
    // with an older one. A stale login cannot save to the next viewer.
    const save=async()=>{
      try{
        // Use the original identity proof even during navigation. The server
        // rejects it if this browser has switched accounts in the meantime.
        await live.savePlayback(year,scope,patch,who.healthToken);
        if(d) delete d.playbackError;
        return true;
      }catch(error){
        if(account()===who){
          for(const [key,value] of Object.entries(prefs)){
            if(who.playback[key]===value) who.playback[key]=!!before?.[key];
          }
          if(d) d.playbackError=true;
          onError(error,d);
        }
        return false;
      }
    };
    const job=pending?pending.then(save):save();
    pending=job;
    job.finally(()=>{if(pending===job) pending=null});
    return job;
  }
  // Detect changes in the question set without persisting titles or watch history.
  function revision(rounds){
    const text=JSON.stringify(rounds.map(r=>[r.before,r.prompt,r.options,r.answer]));
    let value=0;
    for(let i=0;i<text.length;i++) value=(Math.imul(value,31)+text.charCodeAt(i))>>>0;
    return value;
  }
  function mark(d,list,index,cut,run){
    if(!list[index]||!d.plays) return;
    if(index===list.length-1){
      if(!d.playback?.finished||d.playback.resume) change(d,{resume:null,finished:true});
      return;
    }
    const resume={chapter:key(list[index]),cut:!!cut};
    if(run){
      const {seed,index,answers}=run;
      resume.quiz={seed,index,answers:Array.from(answers,v=>v??null),revision:revision(run.rounds)};
    }
    if(d.playbackError||JSON.stringify(resume)!==JSON.stringify(d.playback?.resume)) change(d,{resume});
  }
  function attempt(d,{quiz:saved,chapter}){
    if(!saved||!Number.isSafeInteger(saved.seed)||!Array.isArray(saved.answers)) return null;
    const {seed,index}=saved;
    const rounds=quiz.rounds(d,seed);
    if(saved.revision!==revision(rounds)) return null;
    if(index>=0&&(!rounds[index]||key({label:rounds[index].before})!==chapter)) return null;
    const answers=rounds.map((_,i)=>[-1,0,1,2].includes(saved.answers[i])?saved.answers[i]:null);
    return {seed,rounds,answers,index};
  }
  function controls(d,hidden=false){
    const bookmark=d.playback?.resume;
    const kind=bookmark?.cut?'60s cut':bookmark?.quiz?'Quiz':'Full recap';
    const title=bookmark?.chapter.replaceAll('-',' ');
    const resume=bookmark?`<div class="resume-line">
      ${button('resume','Resume','play','action primary')}
      <span><b>${kind}</b><small>${hidden?'Saved chapter':esc(title)}</small></span>
      ${button('forget','Start over','refresh','textlink')}</div>`:'';
    const play=button('play','Play Re-View','play','action primary','aria-label="Play Re-View · Full recap"');
    // Keep every playback choice available even while another cut is saved.
    return resume+`<div class="cluster cuts play-options">
      ${!bookmark||bookmark.cut||bookmark.quiz?play:''}
      ${!bookmark?.quiz?button('quiz-start','Play with quiz','quiz','action quiz-launch'):''}
      ${!bookmark?.cut?button('cut','60s cut','movies','action short-cut','aria-label="The Director’s Cut · 60-second highlights"'):''}
      ${hidden?'':button('card','Share card','share','action','aria-label="Share card"')}
      </div><span class="playback-note" role="status">${d.playbackError?'Progress could not be saved. Check your connection.':''}</span>`;
  }
  function spoilerControl(enabled,style='textlink spoiler-switch'){
    return button('spoilers',enabled?'Spoiler-free on':'Spoiler-free',enabled?'lock':'eye',style,
      'aria-pressed="'+!!enabled+'" aria-label="Spoiler-free mode"');
  }
  function premiere(d,notice){
    return `<section class="hero pad premiere-lock">
      <div class="hero-heading"><div class="intro">
        ${kicker(esc(d.user.name)+'’s '+d.year+' Re-View')}
        <h1 class="display">No <span class="gold">spoilers.</span></h1>
        <p>Your stats and favourites will appear when you reach the final recap.</p>
        ${controls(d,true)}${notice}
        ${button('spoilers','Turn off spoiler-free mode','eye','textlink reveal-year','aria-pressed="true"')}
      </div>
      <div class="sealed-year" aria-hidden="true"><i></i><strong>${esc(d.year)}</strong><small>RE-VIEW &nbsp; • &nbsp; PRIVATE SCREENING</small></div>
      </div></section>`;
  }
  // Match verified production metadata. A remake, missing type or conflicting
  // match should never borrow another title’s genre.
  function tone(d,item){
    if(!item?.title) return '';
    const type=item.type==='movie'||item.kind==='movies'?'movie':
      ['tv','show','episode'].includes(item.type)||item.kind==='shows'?'tv':null;
    const rows=(d.retrospective?.titleGenres||[]).filter(row=>row.title===item.title&&
      (!type||row.type===type)&&(!item.year||!row.year||String(item.year)===String(row.year)));
    if(rows.length!==1) return '';
    const genres=(rows[0].genres||[]).map(g=>g.toLowerCase());
    if(genres.includes('horror')) return 'horror';
    if(genres.some(g=>['sci-fi & fantasy','sci-fi','science fiction','science fiction & fantasy'].includes(g))) return 'scifi';
    if(genres.includes('comedy')) return 'comedy';
    if(genres.includes('thriller')||genres.includes('mystery')) return 'noir';
    if(genres.includes('adventure')||genres.includes('fantasy')) return 'adventure';
    return '';
  }
  return {arrange,bindTouch,change,mark,locked,position,attempt,controls,spoilerControl,premiere,tone,settle:()=>pending};
};
