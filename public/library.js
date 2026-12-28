// Private, on-demand views. No history or recommendations in local storage.
window.ReViewLibrary = ({root,esc,icon,button,round,kicker,hours,many,cover,previewURL,posterURL,localTime}) => {
  const img = (item) => {
    const src=previewURL(item), poster=posterURL(item);
    if(!src&&!poster) return '';
    return `<img alt="" loading="lazy" src="${esc(src||poster)}" ${src&&poster?'data-poster="'+esc(poster)+'"':''}>`;
  };
  function archive(data,name,year){
    const cards=data.years.map(y=>{
      const t=y.favourite;
      return button('open-year',`${img(t)}
        <span class="archive-info">
          <span class="archive-title">${y.year}${icon('play')}</span>
          <strong>${esc(t?.title||'Your Re-View')}</strong>
          <small>${hours(y.seconds)} h watched · ${many(y.plays,'play')}</small>
        </span>${y.year===year?'<span class="archive-here">Selected</span>':''}`,
        '','archive-cover',`data-value="${y.year}" aria-label="Open ${y.year} Re-View · ${esc(t?.title)}"`);
    }).join('');
    return `<section class="pad archive">
      <div class="between">${kicker(esc(name)+'’s collection')}${button('home','My Re-View','back','textlink')}</div>
      <h1 class="display">Re-View <span class="gold">archive</span></h1>
      <p>${cards?'Each cover features your most watched title that year. Choose a year to open its recap.':'No recaps found for this selection.'}</p>
      ${data.partial?'<p role="status">Some history is unavailable. Years or totals may be missing.</p>':''}
      <div class="archive-grid">${cards}</div></section>`;
  }

  const modal = (kind,label,content) => {
    const el=document.createElement('dialog');
    el.className='library-dialog '+kind;
    el.setAttribute('aria-label',label);
    el.innerHTML=round('dismiss-library','Close '+label,'close','round library-close')+content;
    el.addEventListener('close',()=>el.remove(),{once:true});
    el.addEventListener('click',e=>{
      if(e.target!==el) return;
      const r=el.getBoundingClientRect();
      if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom) el.close();
    });
    root.append(el);
    el.showModal();
    return el;
  };
  const time=(at,clock=true)=>new Date(at*1000).toLocaleString('en-GB',{...localTime,
    day:'numeric',month:'short',year:'numeric',...(clock&&{hour:'2-digit',minute:'2-digit'})});
  const duration=seconds=>{
    const mins=Math.round(seconds/60);
    return mins>=60?Math.floor(mins/60)+' h '+(mins%60?mins%60+' min':''):mins>0?mins+' min':'<1 min';
  };
  const sources={plex:'Plex',silo:'Silo',both:'Plex + Silo'};
  function plays(items) {
    return items.map(x=>`<li>
        <div><strong>${esc([...new Set([x.code,x.title].filter(Boolean))].join(' · ')||'Viewing')}</strong>
        <time>${x.at?time(x.at):'Date unavailable'}</time></div>
        <span class="history-source" data-provider="${esc(x.source)}">${sources[x.source]||''}</span>
        <span>${duration(x.seconds)}</span></li>`).join('');
  }
  async function history(item,load,onError){
    const el=modal('title-history','viewing history',`<header>${img(item)}
        ${cover(item,null,true)}<div>${kicker('Your viewing history')}
        <h2>${esc(item.title)}</h2><p data-totals role="status">Looking through your plays…</p></div></header>
        <section><div data-range></div><ol></ol><div data-more></div></section>`);
    const totals=el.querySelector('[data-totals]'),rows=el.querySelector('ol'),more=el.querySelector('[data-more]');
    async function page(offset){
      if(more.firstElementChild) more.firstElementChild.disabled=true;
      try{
        const data=await load(offset);
        if(!el.isConnected||!el.open) return;
        if(!offset){
          totals.textContent=data.plays?many(data.plays,'play')+' · '+duration(data.seconds)+' watched':
            data.partial?'No plays in the available history.':'No plays recorded for this title.';
          el.querySelector('[data-range]').innerHTML=`<div class="between">
            <b>All years</b><small>${data.firstAt&&data.lastAt?time(data.firstAt,false)+' – '+time(data.lastAt,false):''}</small>
          </div>${data.partial?'<p>Some history is unavailable. The list may be incomplete.</p>':''}`;
        }
        const start=rows.children.length;
        rows.insertAdjacentHTML('beforeend',plays(data.items));
        more.innerHTML=data.nextOffset!=null?button('older','Show older plays','down','action minor'):'';
        if(more.firstElementChild) more.firstElementChild.onclick=()=>page(data.nextOffset);
        if(offset&&rows.children[start]){
          rows.children[start].tabIndex=-1;
          rows.children[start].focus();
        }
      }catch(error){
        if(!el.open||!el.isConnected||onError(error)) return;
        if(!offset) totals.textContent='Couldn’t load your history.';
        more.innerHTML=error.status===404?'<p>Reload the recap to renew this title.</p>':button('older','Try again','refresh','action minor');
        if(more.querySelector('button')) more.firstElementChild.onclick=()=>page(offset);
      }
    }
    await page(0);
  }
  function guides(guide){
    if(!guide||!/^https?:\/\//i.test(guide.url)) return '';
    const link=(title,path)=>`<a href="${esc(guide.url+'#'+path)}" target="_blank" rel="noopener noreferrer">${esc(title)}${icon('external')}</a>`;
    const entries=[...(guide.unfinished||[]).filter(p=>p.verified).slice(0,1),...(guide.suggestions||[])].slice(0,3);
    return `<div class="between"><h3>Watchpath</h3>${link('All franchises','franchises')}</div>
      ${guide.loading?'<small>Checking your franchise progress…</small>':''}
      ${guide.cached?'<small>Showing your last saved progress.</small>':''}
      ${guide.unavailable?'<small>Franchise suggestions are temporarily unavailable.</small>':''}
      ${entries.map(p=>`<div class="guide-next">${link(p.name,'watch/'+encodeURIComponent(p.id))}
        <span>${p.verified?'Up next · '+esc(p.gap):esc(p.reason)+' · Start with '+esc(p.first)}</span></div>`).join('')}`;
  }
  async function after(d,load,onError) {
    const el=modal('after-credits','recommendations',`${kicker('Inspired by your '+d.year+' favourites')}
      <h2 class="display">After the <span class="gold">credits</span></h2>
      <div data-picks role="status">Finding your next watch…</div><div data-guides>${guides(d.watchpath)}</div>`);
    const body=el.querySelector('[data-picks]');
    try {
      const result=await load();
      if(!el.isConnected||!el.open) return;
      const picks=result.picks?.length?result.picks:result.revisits||[];
      const note=result.partial?'Some history is unavailable. New suggestions are paused.':'';
      body.innerHTML=`${note?'<p>'+note+'</p>':''}${picks.length?`<h3>${result.picks?.length?'You might like':'Worth another watch'}</h3>
        <div class="next-grid">${picks.map(p=>`<article>${cover(p)}
          <div><small>${p.type==='tv'?'TV series':'Movie'}${p.year?' · '+esc(p.year):''}</small>
          <strong>${esc(p.title)}</strong><p>${esc(p.reason)}</p></div></article>`).join('')}</div>`:
        '<p>No personal picks available for this year yet.</p>'}`;
    } catch(error) {
      if(!el.isConnected||!el.open||onError(error)) return;
      body.textContent='Couldn’t load your picks. Please try again later.';
    }
  }
  return {archive,history,after,guides};
};
