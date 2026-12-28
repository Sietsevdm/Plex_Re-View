// Only the loopback preview loads these fictional viewing patterns.
window.ReViewReelSample=demo=>{
  const series=new Set(['Severance','The Bear','Shogun','Slow Horses','The Last of Us','Succession','Andor',
    'Reacher','Breaking Bad','The Office','Bluey','Ted Lasso','Stranger Things','Better Call Saul','Taskmaster','Dark']);
  for(const {stories} of Object.values(demo.years)) for(const d of Object.values(stories)){
    if(!d.plays||!d.highlights) continue;
    const day=value=>d.year+'-'+value;
    const played=[...d.shows.top,...d.movies.top];
    const card=title=>{
      const pick=played.find(item=>item.title===title);
      return {title,type:series.has(title)?'tv':'movie',seconds:pick?.seconds||6200,plays:pick?.plays||1};
    };
    const exclude=['Breaking Bad','The Office','Arrival 2: Just Kidding','Gladiator'];
    const r=d.retrospective??={};
    r.yearInPosters=Object.keys(demo.assets).filter(t=>!exclude.includes(t)).map(card).sort((a,b)=>b.seconds-a.seconds);
    r.pilotGraveyard=['Dark','Reacher','Succession','Andor'].map((title,i)=>({...card(title),seconds:3120,day:day(['09-19','07-11','04-25','01-06'][i])}));
    r.obsession={...card('Severance'),start:day('04-03'),end:day('04-20'),days:18,percent:83,seconds:59760,totalSeconds:72000};
    r.plotTwist={...card('Paddington 2'),genre:'Family',usualGenre:'Crime',count:11,day:day('06-16')};
    d.highlights.otherSide={audience:24,
      personal:[{...card('Shogun'),viewers:0},{...card('Slow Horses'),viewers:1},{...card('Arrival'),viewers:2}],
      server:[{...card('Breaking Bad'),viewers:18},{...card('The Office'),viewers:13},{...card('Gladiator'),viewers:11}]};
    d.collector={year:d.year,completed:[
      {name:'Dune',total:2,day:day('10-18'),poster:card('Dune: Part Two')},
      {name:'The Matrix',total:4,day:day('07-05'),poster:card('The Matrix')},
      {name:'Paddington',total:3,day:day('03-21'),poster:card('Paddington 2')},
    ]};
    const now=Date.now();
    d.updated={plex:now-120000,silo:now-60000,watchpath:now-900000};
  }
};
