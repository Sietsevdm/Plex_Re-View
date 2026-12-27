// The studio chapters use the same signed artwork and player as the rest of the recap.
window.ReViewStudio = ({esc,icon,button,tabs,kicker,big,many,cover,historyButton,day})=>{
  const roles={directors:'Directors',actors:'Actors',actresses:'Actresses'};
  const region=new Intl.DisplayNames('en',{type:'region'});
  const length=seconds=>{
    const mins=Math.max(1,Math.round(seconds/60));
    return mins>=60?Math.floor(mins/60)+'h'+(mins%60?' '+mins%60+'m':''):mins+'m';
  };
  const names=list=>list.map(x=>x.title).join(' · ');
  function rank(titles,rows){
    const people={directors:new Map(),actors:new Map(),actresses:new Map()},places=new Map();
    const counts={directors:0,actors:0,actresses:0,countries:0};
    const sorted=map=>[...map.values()].sort((a,b)=>b.seconds-a.seconds);
    titles.forEach((title,i)=>{
      const row=rows[i];
      if(!row) return;
      for(const field of Object.keys(people)){
        if(row.coverage?.[field]||row[field]?.length) counts[field]++;
        for(const p of row[field]||[]){
          const credits=people[field];
          if(!credits.has(p.id)) credits.set(p.id,{...p,seconds:0,items:[]});
          const person=credits.get(p.id);
          if(!person.items.includes(title)){
            person.items.push(title);
            person.seconds+=p.seconds;
          }
        }
      }
      const codes=new Set((row.countries||[]).filter(code=>/^[A-Z]{2}$/.test(code)));
      if(codes.size) counts.countries++;
      for(const code of codes){
        if(!places.has(code)) places.set(code,{code,name:region.of(code)||code,seconds:0,items:[]});
        const entry=places.get(code);
        entry.seconds+=title.seconds;
        entry.items.push(title);
      }
    });
    return {counts,total:titles.length,countries:sorted(places),
      ...Object.fromEntries(Object.keys(people).map(role=>[role,sorted(people[role]).slice(0,5)]))};
  }
  function creditScene(data,state){
    const options=Object.fromEntries(Object.entries(roles).filter(([role])=>data[role].length));
    const role=Object.hasOwn(options,state.role)?state.role:Object.keys(options)[0];
    if(!role) return '';
    const people=data[role],current=people.find(p=>p.id===state.person)||people[0];
    const parts=current.name.split(' '),last=parts.pop();
    const choice=Object.keys(options).length>1?tabs('role',options,role,'Credit type'):kicker(options[role]);
    return `<div class="chair">
      <div>${kicker('The Director’s Chair')}${choice}
        <div aria-live="polite">
          ${big(esc(parts.join(' '))+' <span class="gold">'+esc(last)+'</span>')}
          <p>${length(current.seconds)} · ${many(current.items.length,'title')}</p>
          <div class="filmography">${esc(names(current.items))}</div>
        </div>
      </div>
      <div class="chair-cast" style="--count:${Math.min(3,people.length)}">${people.map((p,i)=>{
        const portrait=p.profilePath?`<span class="portrait"><b>${esc(p.name.split(' ').map(w=>w[0]).slice(0,2).join(''))}</b><img alt="" src="${esc(p.profilePath)}"></span>`:cover(p.items[0],null,true);
        return button('person',`${portrait}<span><b>${esc(p.name)}</b><small>${length(p.seconds)}</small></span><i>${i+1}</i>`,'','cast-choice',
          `data-value="${p.id}" aria-pressed="${p===current}"`);
      }).join('')}</div>
      <small class="studio-note">Ranked by time watched · ${roles[role]} credited on ${data.counts[role]} of your top ${data.total} titles. ${role==='directors'?'TV counts only episodes with a director credit.':'Cast credits reflect the title or season, not minutes on screen.'}</small>
    </div>`;
  }
  function map(places=[],current){
    const byCode=new Map(places.map(p=>[p.code,p]));
    const paths=Object.entries(window.ReViewCountries).map(([code,path])=>{
      const match=byCode.get(code);
      if(!match) return `<path d="${path}"/>`;
      if(!current) return `<path fill="var(--gold)" d="${path}"/>`;
      return `<path class="origin ${match===current?'selected':''}" data-country="${code}" d="${path}" style="--density:${.35+.5*Math.sqrt(match.seconds/places[0].seconds)}"><title>${esc(match.name)} · ${length(match.seconds)}</title></path>`;
    });
    return `<svg class="world-map" viewBox="0 0 1080 432" aria-hidden="true">${paths.join('')}</svg>`;
  }
  function worldScene(data,state){
    const places=data.countries;
    if(!places.length) return '';
    const current=places.find(p=>p.code===state.country)||places[0];
    return `<div class="world-stage">
      <div class="world-detail">
        ${kicker('Around the World')}
        ${big('<span class="gold">'+places.length+'</span> '+(places.length===1?'country':'countries'))}
        <label><select aria-label="Country of origin" data-origin>${places.map(p=>`<option value="${p.code}" ${p===current?'selected':''}>${esc(p.name)}</option>`).join('')}</select>${icon('down')}</label>
        <div aria-live="polite"><p>${length(current.seconds)} · ${many(current.items.length,'title')}</p>
          <div class="filmography">${esc(names(current.items))}</div></div>
      </div>
      <figure>${map(places,current)}
        <figcaption><span>Less time <i></i> More</span><small>Natural Earth · 5.1.1</small></figcaption>
      </figure>
      <small class="studio-note">Origins from TMDB for ${data.counts.countries} of your top ${data.total} titles. Co-productions count in each country. The list includes small islands.</small>
    </div>`;
  }
  function metadata(which,d,state){
    const data=d.spotlight;
    const chair=which==='chair';
    const result=data?.counts&&(chair?creditScene(data,state):worldScene(data,state));
    const error=data?.error;
    const note=error?'TMDB couldn’t be reached.':data?.counts?'TMDB returned no '+(chair?'credits':'countries')+' for these titles.':'Looking up your most watched titles on TMDB…';
    return `<div class="studio-meta" data-studio="${which}">${result||(
      kicker('Your year in film')+big(chair?'The Director’s Chair':'Around the World')+
      `<p role="status">${note}</p>`+(error||data?.counts?button('retry-spotlight','Try again','refresh','action minor'):'')
    )}</div>`;
  }
  function chapters(d,state){
    const h=d.highlights||{},scenes=[];
    if(d.spotlight&&h.titles?.length){
      const director=d.spotlight.directors?.[0],places=d.spotlight.countries;
      scenes.push({label:'The Director’s Chair',glyph:'movies',detail:director?.name||'Cast and directors',
        description:director?length(director.seconds)+' of directing credits':'The people behind my favourites.',
        content:()=>metadata('chair',d,state)},
        {label:'Around the World',glyph:'map',detail:places?.length?places.length+(places.length===1?' country':' countries'):'Countries of origin',
          preview:()=>`<i class="map-preview">${map(places)}</i>`,
          description:places?.length?places.slice(0,4).map(p=>p.name).join(' · '):'Where my favourites came from.',
          content:()=>metadata('world',d,state)});
    }
    const marathon=h.marathon;
    if(marathon?.titles?.length){
      scenes.push({label:'The Midnight Marathon',glyph:'clock',detail:length(marathon.seconds),
        description:many(marathon.plays,'play')+' in one sitting.',cover:marathon.titles[0],
        content:()=>timeline(marathon,state)});
    }
    return scenes;
  }
  function timeline(m,state){
    const selected=m.titles[state.playIndex]||m.titles[0];
    return `<div class="marathon">
      ${kicker('The Midnight Marathon')}
      <div class="marathon-head">${big('<span class="gold">'+length(m.seconds)+'</span>')}
        <div><p>${day(m.day)}</p><small>${esc(m.start)} – ${esc(m.end)}${m.day!==m.endDay?' · '+day(m.endDay):''} · ${many(m.plays,'play')}</small></div>
      </div>
      <div class="time-film" style="--count:${m.titles.length}">${m.titles.map((p,i)=>
        button('marathon',`<time>${esc(p.at)}</time><i></i>${cover(p,null,true)}`,'','time-play',
          `aria-label="${esc([p.at,p.title,p.code].filter(Boolean).join(' · '))}" data-value="${i}" aria-pressed="${p===selected}"`)).join('')}</div>
      <p class="play-name" role="status">${esc([selected.title,selected.code].filter(Boolean).join(' · '))} <span>· ${length(selected.seconds)}</span>${historyButton?.(selected)||''}</p>
      <small class="studio-note">Longest session at any hour. Breaks up to ${m.gapMinutes} minutes keep a session together. Only viewing time counts.${m.plays>m.titles.length?' Showing '+m.titles.length+' of '+m.plays+' plays.':''}</small>
    </div>`;
  }
  function persona(p,year){
    const symbol=({'night-owl':'clock',rewatcher:'refresh',ritualist:'calendar',loyalist:'star',weekend:'calendar',
      binge:'flame',cinephile:'movies',explorer:'map',completionist:'check','film-critic':'star',casual:'play',balanced:'layers'})[p.id]||'trophy';
    return {label:'Your viewing personality',glyph:'star',detail:p.name,description:p.reason,
      preview:()=>`<i class="persona-preview">${icon(symbol)}</i>`,
      html:`<div class="screen-persona">
        <div>${kicker('Your viewing personality')}${big('The<br><span class="gold">'+esc(p.name.replace(/^The /,''))+'</span>')}
        <p>${esc(p.description)}</p><span class="aside">${esc(p.reason)}</span></div>
        <div class="festival" aria-hidden="true"><div>${icon(symbol)}</div><b>RE-VIEW</b><strong>${esc(year)}</strong>
          <svg viewBox="0 0 240 240" fill="currentColor">${[1,-1].map(side=>`<g transform="translate(120 120) scale(${side} 1)">
            <path d="M5 108C-78 93 -111 12 -52 -77" fill="none" stroke="currentColor" stroke-width="2"/>
            ${Array.from({length:13},(_,i)=>`<g transform="rotate(${i*10-72}) translate(-81 6)"><path d="M0 0 Q-24 -15 -15 -30 Q-1 -16 0 0 M2 0 Q2 -18 17 -24 Q19 -7 2 0"/></g>`).join('')}
          </g>`).join('')}</svg></div>
      </div>`};
  }
  function anniversary(data){
    if(!data?.items?.length) return '';
    return `<section class="anniversary"><div class="between"><h2>On this day</h2><small>${esc(new Date(data.items[0].day+'T12:00').toLocaleDateString('en-GB',{day:'numeric',month:'long'}))} · ${data.partial?'Available history':'Longest play each year'}</small></div>
      <div class="anniversary-list">${data.items.map(p=>`<article>${cover(p)}<div>
        <span class="kicker">${many(p.yearsAgo,'year')} ago</span><h3>${esc(p.title)}</h3>
        <small>${esc([p.year,p.code,length(p.seconds)].filter(Boolean).join(' · '))}</small></div></article>`).join('')}</div></section>`;
  }
  // The closing summary is a stop screen. Divide the minute among the preceding scenes.
  function cut(all){
    const labels=['Total watch time','Top show','Top movie','The Director’s Chair','Around the World',
      'The Midnight Marathon','Biggest binge','Your year in posters','Achievements','Your viewing personality',
      'Viewer personality','Longest streak','Daily rhythm','Bookends','Your breakdown','Trusty sidekick'];
    const picks=labels.map(label=>all.find(s=>s.label===label)).filter(Boolean).slice(0,10);
    return [...picks,all.at(-1)];
  }
  return {rank,chapters,persona,anniversary,metadata,timeline,cut};
};
