// Optional controls for the fictional, loopback-only demos.
window.ReViewTour=({start,root,defaults,scenes,startQuiz,getQuiz,show})=>{
  const encore=start==='encore',home='My Re-View',prices='Cinema prices',spoilers='Spoiler-free mode',resume='Resume your recap',lighting='Genre lighting';
  const chapters=['The unexpected double feature','The comeback tour','The hidden gem','The box office'];
  const cues=['The late bloomer',chapters[1],chapters[0]];
  const night='Your perfect movie night',quiz='Quiz',awards='Achievements',persona='Your viewing personality';
  const weather='Living backdrops',machine='Projector';
  const reel=start==='reel'||start==='finale',intro='Opening sequence',updates='History updates';
  const wall='Poster wall',finale='Your year in posters',roll='Closing credits';
  const stops=reel?[finale,wall,roll,intro,'The pilot graveyard','The obsession','The plot twist',
    'The franchise collector','The other side','Your breakdown','Daily rhythm','Longest streak',updates,home]:
    encore?[home,quiz,...chapters,prices,spoilers,resume,lighting]:
    [night,'The rabbit hole','The late bloomer','The long goodbye',quiz,persona,awards,weather,machine];
  const profiles=[
    ['binge','The Binge Machine','You like settling in for a long watch.','68% of your time came on days with at least three hours of viewing.'],
    ['explorer','The Explorer','You rarely settle for one genre.','Your top picks cover 19 genres across 12 countries.'],
    ['night-owl','The Night Owl','Your prime time starts at midnight.','You watched 147 hours between midnight and 5 am.'],
    ['rewatcher','The Rewatcher','Favourites get a second run in your house.','You finished 43 movies more than once.'],
    ['balanced','The All-Rounder','You make room for a little of everything.','You split your time almost evenly between movies and shows.']
  ];
  const variations={
    [lighting]:['Horror · Jaws','Sci-fi · Severance','Comedy · Paddington 2'],
    [persona]:profiles.map(p=>p[1]),[awards]:['Slate','Ticket','Reel','Camera','Crown'],
    [weather]:['Severance','Dune: Part Two']
  };
  const nav=document.createElement('nav');
  nav.id='premiere-tour';
  nav.setAttribute('aria-label','Re-View preview');
  const arrow='<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.6" d="m6 3 5 5-5 5"/></svg>';
  nav.innerHTML=`<span>Preview</span><select class="cursor-interaction" aria-label="Preview feature"></select>
    <div><button class="cursor-interaction" type="button" aria-label="Previous feature">${arrow}</button>
    <button class="cursor-interaction" type="button" aria-label="Next feature">${arrow}</button></div>
    <select class="cursor-interaction" aria-label="Preview example" hidden></select>`;
  root.before(nav);
  const [feature,variant]=nav.querySelectorAll('select');
  const options=(select,names)=>select.replaceChildren(...names.map(name=>new Option(name,name)));
  options(feature,stops);
  const year=sample.years[defaults.year].stories;
  const original=year[defaults.viewer];
  let solo=false;
  function choose(name,index=0,restore=false){
    solo=name===quiz;
    year[defaults.viewer]=original;
    feature.value=name;
    variant.hidden=!variations[name];
    options(variant,variations[name]||[]);
    variant.selectedIndex=index;
    if(reel&&!restore){
      if(name===roll) return show({panel:'credits',reel:0,autoplay:true});
      if(name===finale||name===wall){
        const scene=scenes(original).findIndex(s=>s.label===finale);
        return show({panel:'story',scene,explorePosters:name===wall,autoplay:name===finale});
      }
      if(name===intro) return show({panel:'story',opening:true});
      if(name===home) return show({});
      if(name===updates){
        show({});
        root.querySelector('.reel-updates')?.scrollIntoView({block:'center'});
        return;
      }
    }
    if(encore&&!restore){
      if(name===home) return show({});
      if(name===prices) return show({page:'admin'});
      if(name===spoilers){
        original.playback={...original.playback,spoilers:true,finished:false};
        return show({});
      }
      if(name===resume){
        const saved=original.playback?.resume||{chapter:'the-comeback-tour',cut:false};
        original.playback={...original.playback,resume:saved};
        return show({});
      }
      if(name===lighting) name=cues[index];
    }
    if(name===weather) return !restore&&show({feature:index?'movies':'shows',rotate:false});
    if(name===machine) return !restore&&show({panel:'warmup'});
    if(solo){
      if(restore) return;
      show({});
      return startQuiz();
    }
    const h={...original.highlights};
    if(name===persona){
      const [id,title,description,reason]=profiles[index];
      h.personality={id,name:title,description,reason};
      year[defaults.viewer]={...original,highlights:h};
    }
    if(name===awards){
      const earned=[0,1,2,4,6][index];
      h.directPlays=earned>=5?original.plays:original.plays-1;
      h.nightSeconds=earned>=2?389000:86040;
      h.secrets=earned===6?[{id:6,name:'Double feature',rule:'Watch two movies back to back.'}]:[];
      year[defaults.viewer]={...original,highlights:h,split:null,
        binge:{...original.binge,seconds:earned?42000:22800},
        streak:earned>=3?35:13,abandoned:earned>=4?38:9};
    }
    if(restore) return;
    const scene=scenes(year[defaults.viewer]).findIndex(s=>s.label===name);
    show({panel:'story',scene});
  }
  feature.onchange=()=>choose(feature.value);
  variant.onchange=()=>choose(feature.value,variant.selectedIndex);
  nav.querySelectorAll('button').forEach((el,i)=>{
    el.onclick=()=>choose(stops[(stops.length+feature.selectedIndex+(i?1:-1))%stops.length]);
  });
  // The tour skips the intervening chapters. Play with quiz on the home
  // page keeps each question just before its matching chapter.
  root.addEventListener('click',event=>{
    const cmd=event.target.closest('[data-cmd]')?.dataset.cmd;
    if(!cmd) return;
    if(!cmd.startsWith('quiz-')) solo=false;
    if(cmd!=='award') year[defaults.viewer]=original;
  },true);
  root.addEventListener('click',event=>{
    if(!solo||event.target.closest('[data-cmd]')?.dataset.cmd!=='quiz-next') return;
    const run=getQuiz(),next=run?.rounds.find((_,i)=>run.answers[i]==null);
    if(!next) return;
    const step=[...root.querySelectorAll('.segments button')].find(el=>el.getAttribute('aria-label')===next.before);
    step?.click();
    solo=true;
  });
  new MutationObserver(()=>{
    const title=root.querySelector('.segments .active')?.getAttribute('aria-label');
    if(feature.value===lighting&&title===cues[variant.selectedIndex]) return;
    const active=reel?root.querySelector('.opening-screen')?intro:
      root.querySelector('.credit-roll')?roll:root.querySelector('.finale-screen.exploring')?wall:
      root.querySelector('.hero')?(feature.value===updates?updates:home):title:encore?
      root.querySelector('.quiz-scene')?quiz:root.querySelector('.box-prices')?prices:
      root.querySelector('.hero')?(feature.value===resume&&root.querySelector('.resume-line')?resume:
        root.querySelector('.premiere-lock')?spoilers:home):title:
      root.querySelector('.quiz-scene')?quiz:root.querySelector('.warmup')?machine:
      root.querySelector('.hero')?weather:title;
    if(!stops.includes(active)||feature.value===active) return;
    feature.value=active;
    variant.hidden=true;
  }).observe(root,{childList:true});
  return {
    example(){
      if(solo) return {name:quiz};
      if(!variant.hidden&&(year[defaults.viewer]!==original||feature.value===weather||feature.value===lighting))
        return {name:feature.value,index:variant.selectedIndex};
    },
    restore(value){
      year[defaults.viewer]=original;
      solo=false;
      variant.hidden=true;
      if(value?.name===quiz) return choose(quiz,0,true);
      if(value&&Object.hasOwn(variations,value.name)&&Number.isInteger(value.index)&&variations[value.name][value.index])
        choose(value.name,value.index,true);
    }
  };
};
