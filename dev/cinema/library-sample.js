// Standalone preview only. Reconstruct fictional play dates from the fixture's
// yearly leaderboard totals. No services are contacted by this demo.
window.ReViewLibrarySample = (demo,viewer) => {
  const years=demo.me.years.map(year=>demo.years[year].stories[viewer]).filter(d=>d?.plays);
  const works=d=>[...d.shows.top,...d.movies.top,...(d.binge?.titles||[]),
    ...(d.retrospective?.pilotGraveyard||[]),...(d.retrospective?.yearInPosters||[]),
    d.retrospective?.discovery,d.retrospective?.gotAway,...(d.retrospective?.evolution||[]).flatMap(r=>[r.movie,r.show])].filter(Boolean);
  function archive(){
    return {years:years.map(d=>({year:d.year,seconds:d.totalSeconds,plays:d.plays,
      favourite:[...d.movies.top,...d.shows.top].sort((a,b)=>b.seconds-a.seconds)[0]}))};
  }
  function history(title,offset){
    const events=[];
    for(const d of years){
      const item=works(d).find(x=>x.title===title);
      if(!item) continue;
      const count=item.plays||item.episodes||1;
      const tv=item.type==='tv'||d.shows.top.includes(item);
      for(let i=0;i<count;i++){
        const end=Math.floor(item.seconds*(i+1)/count);
        events.push({title,seconds:end-Math.floor(item.seconds*i/count),source:'plex',
          code:tv?'S0'+(1+Math.floor(i%18/9))+'E0'+(1+i%9):'',
          at:Date.UTC(d.year,0,1+Math.floor(i*348/count),18+i%4,(17*i+9)%60)/1000});
      }
    }
    events.sort((a,b)=>b.at-a.at);
    return {title,items:events.slice(offset,offset+25),plays:events.length,
      seconds:events.reduce((sum,r)=>sum+r.seconds,0),firstAt:events.at(-1)?.at,lastAt:events[0]?.at,
      nextOffset:offset+25<events.length?offset+25:null};
  }
  function recommendations(d){
    const pool=[['Gladiator','movie',2000],['Taskmaster','tv',2015],['Top Gun: Maverick','movie',2022],
      ['The Last of Us','tv',2023],['Shogun','tv',2024]];
    const watched=new Set(years.flatMap(works).map(t=>t.title));
    return {picks:pool.filter(([name])=>!watched.has(name)).slice(0,3).map(([title,type,year])=>{
      const seed=d[type==='tv'?'shows':'movies'].top[0];
      return {title,type,year,reason:seed?'Because you watched '+seed.title:'For your next movie night'};
    })};
  }
  return {archive,history,recommendations};
};
