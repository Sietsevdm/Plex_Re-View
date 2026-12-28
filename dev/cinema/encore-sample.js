// Fictional screenings and cinema prices for the offline preview.
window.ReViewEncoreSample = demo=>{
  demo.prices={currency:'EUR',ticket:12,popcorn:5,drink:3.5};
  const movie=(title,year,seconds)=>({title,year,seconds,type:'movie'});
  const first=movie('Paddington 2',2017,6180),second=movie('Jaws',1975,7440);
  const gem=movie('Spirited Away',2001,7500);
  const series={title:'Severance',year:2022,type:'tv',seconds:3250};
  const titleGenres=[
    [series,'Science Fiction','Mystery','Drama'],[first,'Comedy','Family'],[second,'Horror','Thriller','Adventure'],
    [gem,'Animation','Fantasy'],[movie('Dune: Part Two',2024),'Science Fiction','Adventure'],
    [movie('Interstellar',2014),'Science Fiction','Drama'],[movie('Oppenheimer',2023),'Drama','History'],
    [movie('Heat',1995),'Crime','Thriller'],[movie('Hot Fuzz',2007),'Comedy','Action'],
    [movie('Inception',2010),'Science Fiction','Action'],[movie('Arrival',2016),'Science Fiction','Drama'],
    [movie('The Matrix',1999),'Action','Science Fiction'],[movie('Parasite',2019),'Thriller','Drama'],
    [{title:'The Bear',year:2022,type:'tv'},'Drama','Comedy'],
    [{title:'The Last of Us',year:2023,type:'tv'},'Horror','Drama'],
  ].map(([{title,year,type},...genres])=>({title,year,type,genres}));
  for(const {stories,admin} of Object.values(demo.years)){
    if(admin) admin.prices=demo.prices;
    for(const d of Object.values(stories)){
      d.prices=demo.prices;
      if(!d.plays) continue;
      const r=d.retrospective??={};
      r.titleGenres=titleGenres;
      if(d.movies.plays>=2) r.doubleFeature={
        first:{...first,genre:'Comedy'},second:{...second,genre:'Horror'},
        day:d.year+'-08-03',gapSeconds:14*60,
      };
      if(d.shows.plays>=2 && d.year>series.year){
        const start=(d.year-1)+'-11-06',end=d.year+'-05-18';
        r.comeback={...series,start,end,days:(Date.parse(end)-Date.parse(start))/86400000};
      }
      // Illustrate a larger audience than the six fictional leaderboard entries.
      if(d.movies.plays && d.highlights) d.highlights.hiddenGem={...gem,viewers:1,audience:24};
    }
  }
};
