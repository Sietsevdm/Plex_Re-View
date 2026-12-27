// Fictional monthly picks using the offline preview's existing poster library.
window.ReViewErasSample = demo=>{
  const picks=[
    ['Science Fiction','Dune: Part Two',2024,'Severance',2022],
    ['Comedy','Paddington 2',2017,'The Office',2005],
    ['Drama','Oppenheimer',2023,'Succession',2018],
    ['Action','Mad Max: Fury Road',2015,'Reacher',2022],
    ['Mystery','Arrival',2016,'Slow Horses',2022],
    ['Adventure','Jaws',1975,'Andor',2022],
    ['Comedy','Hot Fuzz',2007,'Ted Lasso',2020],
    ['Drama','Parasite',2019,'The Bear',2022],
    ['Science Fiction','Interstellar',2014,'Stranger Things',2016],
    ['Crime','The Grand Budapest Hotel',2014,'Better Call Saul',2015],
    ['Animation','Spirited Away',2001,'Bluey',2018],
    ['Thriller','Inception',2010,'Breaking Bad',2008],
  ];
  const film=(title,year,seconds)=>({title,year,seconds,type:'movie'});
  const series=(title,year,seconds)=>({title,year,seconds,type:'tv'});
  for(const {stories} of Object.values(demo.years)){
    for(const [id,d] of Object.entries(stories)){
      if(!d.plays||d.retrospective) continue;
      const shift=(Number(id)-1+demo.me.years.indexOf(d.year))%picks.length;
      const peak=d.months.indexOf(Math.max(...d.months));
      const date=day=>[d.year,String(peak+1).padStart(2,'0'),day].join('-');
      const dark=series('Dark',2017,81540);
      const start=(d.year-2)+'-05-18',end=d.year+'-03-16';
      const elapsedSeconds=(Date.parse(end)-Date.parse(start))/1000;
      const evolution=d.months.map((seconds,i)=>{
        const month=i+1;
        if(!seconds) return {month,seconds,genre:null,movie:null,show:null};
        const [name,movie,year,show,premiere]=picks[(i+shift)%picks.length];
        return {month,seconds,
          genre:{name:i===peak?'Mystery':name,seconds:Math.max(i===peak?dark.seconds:0,Math.round(seconds*.36))},
          movie:film(movie,year,Math.round(seconds*.085)),
          show:i===peak?dark:series(show,premiere,Math.round(seconds*.17))};
      });
      d.retrospective={
        timeMachine:{oldest:film('Jaws',1975,7440),newest:film('Dune: Part Two',2024,9960),
          decade:2020,seconds:Math.round(d.totalSeconds*.46),known:58,total:60},
        gotAway:{...film('Heat',1995,8880),percent:87,day:date('03')},
        discovery:{...dark,start:date('12'),end:date('16'),days:5,elapsedSeconds:350100,episodes:26,seasons:3},
        lateBloomer:{...film('Jaws',1975,7440),day:date('06')},
        longGoodbye:{...series('Breaking Bad',2008,164250),start,end,days:elapsedSeconds/86400+1,elapsedSeconds,episodes:62,seasons:5},
        movieNight:{weekday:5,minute:1230,genre:'Science Fiction',seconds:7440,plays:Math.max(1,Math.floor(.73*d.movies.plays)),film:film('Dune: Part Two',2024,9600)},
        rabbitHole:{role:'director',name:'Christopher Nolan',items:[
          {...film('Inception',2010,8880),day:d.year+'-02-02'},
          {...film('Interstellar',2014,10140),day:d.year+'-02-09'},
          {...film('Oppenheimer',2023,10800),day:d.year+'-02-15'}]},
        evolution,partial:false,
      };
    }
  }
};
