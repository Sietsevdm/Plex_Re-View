// The long poster list is only rendered for the visible chapter. Keep chapter
// descriptions cheap for the picker, bookmarks, quiz, and individual share cards.
window.ReViewReel=({esc,button,icon,kicker,cover,historyButton,posterURL,wideURL,hours,many,fmt})=>{
  const date=value=>new Date(value+'T12:00').toLocaleDateString('en-GB',{day:'numeric',month:'short'});
  const length=seconds=>seconds<360 ? Math.max(1,Math.round(seconds/60))+' min' : hours(seconds)+' h';
  const display=html=>`<h1 class="display">${html}</h1>`;
  const gold=value=>`<span class="gold">${value}</span>`;
  const name=t=>`<b>${esc(t.title)}</b>`;
  const pick=(t,body,cls)=>button('history',body,'',cls,
    `data-ref="${esc(t.artRef)}" data-title="${esc(t.title)}" aria-label="Viewing history for ${esc(t.title)} · ${length(t.seconds)}"`);

  function opening(d){
    const list=[];
    for(let i=0;i<3;i++) for(const top of [d.shows.top,d.movies.top]){
      const item=top[i];
      if(!item||list.length>=4) continue;
      const wide=wideURL(item);
      const poster=posterURL(item);
      if(wide||poster) list.push({item,wide,poster});
    }
    const shots=list.map(({item,wide,poster},i)=>`<figure style="--n:${i};--run:${4.8/list.length}s">
      <img alt="" class="${wide?'':'poster-wash'}" src="${esc(wide||poster)}" ${wide&&poster?'data-poster="'+esc(poster)+'"':''} fetchpriority="${i?'auto':'high'}">
      <figcaption>${esc(item.title)}</figcaption></figure>`).join('');
    return `<div class="reel-opening${shots?'':' title-only'}">
      <div class="reel-footage" aria-hidden="true">${shots}</div>
      <div class="reel-name"><b><img alt="" src="/logo.svg?v=3"> Re-View</b>
      ${display(esc(d.user.name))}${kicker('Your '+d.year+' in film &amp; TV')}</div></div>`;
  }

  function pilots(items){
    const label='The pilot graveyard',detail=many(items.length,'pilot');
    return {label,glyph:'shows',detail,description:'One episode, no return visit.',
      illustration:{src:'assets/pilot-graveyard.jpg',alt:'Abandoned televisions glow with static in a deserted showroom.',motion:'static',tier:0},
      content:()=>`<div class="reel-pilots">
        ${kicker(label)}${display(gold(fmt(items.length))+(items.length===1?' pilot':' pilots'))}
        <p>You watched episode one. The showroom’s still waiting for episode two.</p>
        <div class="pilot-list" tabindex="0" aria-label="Series with only one recorded play">
          ${items.map(t=>pick(t,cover(t,null,true)+`<span>${name(t)}<small>Season 1 · Episode 1</small></span><time>${date(t.day)}</time>${icon('next')}`,'pilot-row')).join('')}
        </div></div>`};
  }
  function obsession(t){
    const label='The obsession',detail=t.percent+'%';
    return {label,detail,glyph:'flame',cover:t,backdrop:t,description:t.title+' · '+many(t.days,'day'),
      content:()=>`<div class="reel-focus">
        ${kicker(label)}${display(gold(detail))}
        <p>For <b>${many(t.days,'day')}</b>, ${name(t)} took up ${detail} of your watch time.</p>
        <div class="reel-range"><span>${date(t.start)}</span><i style="--share:${t.percent}%"></i><span>${date(t.end)}</span></div>
        <small>${length(t.seconds)} of ${length(t.totalSeconds)} watched</small>${historyButton(t)}
      </div>`};
  }
  function twist(t){
    const label='The plot twist';
    return {label,glyph:'movies',cover:t,backdrop:t,detail:t.usualGenre+' → '+t.genre,description:t.title,
      content:()=>`<div class="reel-twist">
        <div>${kicker(label)}${display(esc(t.usualGenre)+'<br>'+gold(icon('arrow')+esc(t.genre)))}
          <p>After ${fmt(t.count)} ${esc(t.usualGenre.toLowerCase())} titles, you changed course with ${name(t)}.</p>
          <div class="aside">${date(t.day)} · ${t.type==='tv'?'TV series':'Movie'}</div>
        </div>${pick(t,cover(t,null,true),'twist-poster')}
      </div>`};
  }
  function collector(guide){
    const items=guide.completed,label='The franchise collector',detail=many(items.length,'franchise');
    return {label,glyph:'trophy',detail,description:items.slice(0,3).map(t=>t.name).join(' · '),
      items:items.slice(0,3).map(t=>t.poster),cover:items[0].poster,
      content:()=>`<div class="reel-collector">
        ${kicker(label)}${display(gold(fmt(items.length))+(items.length===1?' collection':' collections'))}
        <p>Completed in ${guide.year} · All linked accounts · Watchpath</p>
        <div class="reel-cabinet" aria-label="Completed franchises">
        ${items.map(t=>{
          const link=/^https?:\/\//i.test(guide.url)?`href="${esc(guide.url)}#watch/${encodeURIComponent(t.id)}" target="_blank" rel="noopener noreferrer"`:'';
          return `<a ${link} class="franchise-prize">
            <span class="prize-poster">${cover(t.poster,null,true)}<i>${icon('trophy')}</i></span>
            <b>${esc(t.name)} ${link?icon('external'):''}</b>
            <small>${date(t.day)} · ${t.total} / ${t.total} complete</small>
          </a>`;
        }).join('')}</div>
      </div>`};
  }
  function otherSide({personal,server,audience}){
    const label='The other side',items=[...personal,...server];
    const column=(heading,rows,own)=>!rows.length?'':`<section>
      <h3>${heading}</h3>
      ${rows.map(t=>{
        const count=own&&!t.viewers?'Only you':own?many(t.viewers,'other viewer'):many(t.viewers,'viewer');
        const row=cover(t,null,true)+`<span>${name(t)}<small>${count}${own?' · '+length(t.seconds)+' for you':''}</small></span>`;
        return own?pick(t,row+icon('next'),'contrast-row'):`<div class="contrast-row">${row}</div>`;
      }).join('')}
    </section>`;
    return {label,items,glyph:'twin',cover:items[0],detail:many(audience,'other viewer'),description:'Your favourites and the server’s picks.',
      content:()=>`<div class="reel-contrast">${kicker(label)}
        ${display('You '+gold('vs')+' the server')}
        <div class="contrast-columns">${column('Your underdogs',personal,true)}${column('Server favourites you skipped',server,false)}</div>
        <span class="aside">Compared with ${many(audience,'other viewer')} this year.</span></div>`};
  }
  // The cut retains the original monthly reel. The full view can switch
  // between it and the entire weighted wall without requesting another recap.
  function wall(items,old,partial){
    const label='Your year in posters';
    return {label,glyph:'movies',items:items.slice(0,3),cover:items[0],detail:many(items.length,'title'),
      description:'Sized by watch time'+(partial?' · Partial history':''),
      content:()=>`<div class="poster-switch">
        ${old?`<div class="tabs reel-tabs" role="group" aria-label="Poster view">
          ${button('poster-mode','All titles','movies','','data-value="all" aria-pressed="true"')}
          ${button('poster-mode','Monthly picks','calendar','','data-value="months" aria-pressed="false"')}
        </div>`:''}
        <div class="poster-overview">
          <div class="reel-editorial"><div>${kicker(label)}${display(gold(fmt(items.length))+(items.length===1?' title':' titles'))}
          <p>Larger posters mean more watch time. Select a title for its viewing history.${partial?' Some history is missing.':''}</p></div>
          <input type="search" placeholder="Find a movie or show" aria-label="Find a movie or show" maxlength="160" class="reel-search"></div>
          <div class="mosaic" tabindex="0" aria-label="All titles by watch time">${tiles(items)}</div>
        </div>
        ${old?`<div class="poster-months" hidden>${old.html}</div>`:''}
      </div>`};
  }
  function tiles(items,query='',page=0){
    const q=query.toLowerCase().trim();
    const matches=q ? items.filter(t=>t.title.toLowerCase().includes(q)) : items;
    const high=items[0].seconds||1, start=page*60;
    const cards=matches.slice(start,start+60).map(t=>{
      const size=t.seconds>=high*.7?3:t.seconds>=high*.26?2:1;
      return pick(t,cover(t,null,true)+`<span>${esc(t.title)}<small>${length(t.seconds)}</small></span>`,'mosaic-tile size-'+size);
    }).join('');
    const more=matches.length>start+60?button('more-posters','Show more','down','action minor',`data-value="${page+1}"`):'';
    return cards+more||'<p role="status">No titles found.</p>';
  }
  function changeView(node,mode){
    const parent=node.closest('.poster-switch');
    for(const tab of parent.querySelectorAll('[data-cmd=poster-mode]')) tab.setAttribute('aria-pressed',String(node===tab));
    parent.querySelector('.poster-overview').hidden=mode==='months';
    parent.querySelector('.poster-months').hidden=mode!=='months';
  }
  function add(entries,d){
    const r=d.retrospective||{},other=d.highlights?.otherSide;
    if(r.pilotGraveyard?.length) entries.push(pilots(r.pilotGraveyard));
    if(r.obsession) entries.push(obsession(r.obsession));
    if(r.plotTwist) entries.push(twist(r.plotTwist));
    if(d.collector?.completed?.length) entries.push(collector(d.collector));
    if(other) entries.push(otherSide(other));
  }
  // Keep the chapter in the same position while lifetime history loads.
  // If that request fails, the monthly picks and ranked titles can still
  // supply the screening without guessing an annual title count.
  function posterItems(d){
    const annual=d.retrospective?.yearInPosters;
    if(annual?.length) return annual;
    const fallback=[...d.shows.top,...d.movies.top,...(d.highlights?.calendar||[]).map(m=>m.pick)].filter(Boolean);
    return [...new Map(fallback.map(t=>[t.artRef||[t.type,t.title,t.year].join('|'),t])).values()];
  }
  function finale(d,monthly){
    const annual=d.retrospective?.yearInPosters;
    const items=posterItems(d);
    if(!items.length) return null;
    const scene=annual?.length?wall(annual,monthly,d.retrospective.partial):monthly||wall(items,null,true);
    return {...scene,finale:true,detail:annual?.length?scene.detail:'Movie and TV highlights'};
  }
  function screening(d,scene){
    return `<div class="poster-finale" role="img" aria-label="Your year in posters. Your movie and series posters assemble into the Re-View logo.">
      <canvas aria-hidden="true"></canvas>
      <div class="final-title">${kicker(esc(d.year)+' · Your year in')}${display('Posters'+gold('.'))}</div>
      <img class="final-mark" src="/logo.svg?v=3" alt="">
      <div class="final-billing"><strong>Re-View</strong>${kicker(esc(d.year)+' · '+esc(scene.detail))}</div>
    </div>`;
  }
  function updates(data){
    const services=Object.entries({plex:'Plex',silo:'Silo',watchpath:'Watchpath catalog'}).filter(([key])=>data?.[key]>0);
    if(!services.length) return '';
    return `<div class="reel-updates">${icon('refresh')} <b>Last updated</b>
      ${services.map(([key,label])=>{
        const at=new Date(data[key]);
        return `<span>${label} <time datetime="${at.toISOString()}">${at.toLocaleString('en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})}</time></span>`;
      }).join('')}
    </div>`;
  }
  return {opening,add,finale,screening,posterItems,changeView,tiles,updates};
};
