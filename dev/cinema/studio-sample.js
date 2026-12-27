// Fictional additions to the offline snapshot. No provider calls or live account data.
window.ReViewStudioSample = (demo,studio)=>{
  const people=['','Denis Villeneuve','Christopher Nolan','Paul King','Timothée Chalamet',
    'Adam Scott','Matthew McConaughey','Zendaya','Amy Adams','Anne Hathaway'];
  // Sample origins and selected credits, in director, actor and actress order.
  const credits={
    'Dune: Part Two':['US CA',1,4,7], Arrival:['US CA',1,0,8],
    Interstellar:['US GB',2,6,9], 'Paddington 2':['GB FR',3],
    Parasite:['KR'], 'Spirited Away':['JP'], 'The Matrix':['US AU'], Dark:['DE'],
    Severance:['US',0,5], Inception:['US GB',2], Oppenheimer:['US GB',2],
    Prisoners:['US',1], 'Blade Runner 2049':['US CA GB',1],
    'The Grand Budapest Hotel':['DE US'], 'Slow Horses':['GB'], 'Ted Lasso':['US GB'],
    'Mad Max: Fury Road':['AU US'], 'Hot Fuzz':['GB FR'], Taskmaster:['GB'], Alien:['US GB'], Arcane:['US FR']
  };
  function row({title,seconds}){
    const [origins,dir,actor,actress]=credits[title]||['US'];
    const cast=id=>id?[{id,name:people[id],seconds,profilePath:demo.faces?.[id]}]:[];
    return {countries:origins.split(' '),directors:cast(dir),actors:cast(actor),actresses:cast(actress)};
  }
  function marathon({day,titles}){
    // Use a fixed clock for this fictional screening, even across a daylight-saving change.
    const time=new Date(day+'T19:00Z'),clock=()=>time.toISOString().slice(11,16);
    const start=clock();
    const plays=titles.map(({title,seconds},i)=>{
      if(i) time.setUTCMinutes(time.getUTCMinutes()+8);
      const at=clock();
      time.setUTCSeconds(time.getUTCSeconds()+seconds);
      return {title,at,seconds};
    });
    return {day,start,endDay:time.toISOString().slice(0,10),end:clock(),gapMinutes:15,
      seconds:plays.reduce((sum,p)=>sum+p.seconds,0),plays:plays.length,titles:plays};
  }
  const now=new Date();
  function memories(films){
    const items=[];
    for(let yearsAgo=1;yearsAgo<=3;yearsAgo++){
      const year=now.getFullYear()-yearsAgo;
      const date=new Date(year,now.getMonth(),now.getDate(),20,15);
      if(date.getMonth()!==now.getMonth()) continue;
      const day=[year,now.getMonth()+1,now.getDate()].map(n=>String(n).padStart(2,'0')).join('-');
      const {title,plays,seconds}=films[yearsAgo-1];
      items.push({year,yearsAgo,day,at:date.getTime()/1000,title,seconds:Math.round(seconds/plays)});
    }
    return {items};
  }
  const years=demo.me.years.map(y=>demo.years[y].stories);
  for(const id of Object.keys(years[0])){
    const stories=years.map(y=>y[id]);
    const latest=stories.find(d=>d.plays);
    if(!latest) continue;
    const illustrated=t=>demo.assets[t.title];
    const memoriesForViewer=memories(latest.movies.top.filter(illustrated));
    for(const d of stories){
      d.memories??=memoriesForViewer;
      if(!d.plays) continue;
      const movies=d.movies.top.filter(illustrated);
      const titles=[...d.movies.top.map(t=>({...t,type:'movie'})),...d.shows.top.map(t=>({...t,type:'tv'}))];
      // Fill out the snapshot’s top fives with illustrated films and series below them.
      ['Dune: Part Two','Arrival','Interstellar','Paddington 2','Parasite','Spirited Away','The Matrix','Dark'].forEach((title,i)=>{
        if(!titles.some(t=>t.title===title)) titles.push({title,type:title==='Dark'?'tv':'movie',seconds:21000-i*900,plays:3});
      });
      titles.sort((a,b)=>b.seconds-a.seconds);
      const covers=titles.filter(illustrated);
      const nightSeconds=d.hours.slice(0,5).reduce((a,b)=>a+b,0),finishes=d.plays-d.abandoned;
      const binge=d.binge.seconds>=28800,share=binge?81:53;
      const h=d.highlights??={
        nightSeconds,directPlays:d.plays-d.transcodes,
        calendar:d.months.map((seconds,i)=>({plex:seconds,silo:0,pick:seconds?{
          title:covers[i%covers.length].title,seconds:Math.min(covers[i%covers.length].seconds,Math.round(seconds/6))}:null})),
        comfort:{title:d.shows.top[0].title,repeats:8,episodes:5},
        rewatches:movies.slice(0,3).map(t=>({title:t.title,completions:Math.ceil(t.plays*.7)})),
        rescued:{count:3,titles:movies.slice(0,3)},
        secrets:[{id:7,name:'Déjà View',rule:'Finish the same episode on three different days.'}],
        fingerprint:{seconds:d.totalSeconds,bingeSeconds:Math.round(d.totalSeconds*share/100),
          lateSeconds:nightSeconds,repeatFinishes:Math.round(finishes*.21),identifiedFinishes:finishes,
          titles:d.shows.count+Math.round(d.movies.plays*.45),identifiedPlays:d.plays,finishes,knownProgress:d.plays}
      };
      h.personality??=binge?{id:'binge',name:'The Binge Machine',description:'You like settling in for a long watch.',
        reason:share+'% of your watch time came on days with at least three hours of viewing.'}:
        {id:'balanced',name:'The All-Rounder',description:'You set your own viewing rhythm.',
          reason:'You watched on '+d.activeDays+' days. Your longest streak lasted '+d.streak+' days.'};
      h.marathon??=marathon(d.binge);
      h.titles??=titles;
      d.spotlight=studio.rank(h.titles,h.titles.map(row));
    }
  }
};
