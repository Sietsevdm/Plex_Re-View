// These chapters describe a single viewer, source selection and year.
// The server supplies the rankings. Keep date-only values in their local day.
window.ReViewEras = ({esc,button,cover,kicker,icon,fmt,hours,months})=>{
  const date=value=>new Date(value+'T12:00').toLocaleDateString('en-GB',{day:'numeric',month:'short'});
  const duration=seconds=>seconds<60?Math.round(seconds)+' sec':seconds<3600?Math.round(seconds/60)+' min':hours(seconds)+' h';
  const unit=(n,name)=>fmt(n)+' '+name+(n===1?'':'s');
  const title=item=>esc(item.title)+(item.year?' <small>('+esc(item.year)+')</small>':'');
  // Use elapsed time for the speed record. Two calendar dates can be only
  // a couple of hours apart if the last episode finished after midnight.
  function elapsed(seconds) {
    const days=Math.floor(seconds/86400),h=Math.floor(seconds/3600)%24,m=Math.floor(seconds/60)%60;
    if(days) return h?days+'d '+h+'h':unit(days,'day');
    if(h) return m?h+'h '+m+'m':unit(h,'hour');
    return duration(seconds);
  }

  function releases(t) {
    const same=t.oldest.year===t.newest.year && t.oldest.title===t.newest.title && t.oldest.type===t.newest.type;
    const film=(item,label)=>`<figure>${cover(item)}
      <figcaption><small>${label} · ${esc(item.year)}</small><b>${esc(item.title)}</b></figcaption></figure>`;
    return `<div class="era-frame era-releases">
      <div>${kicker('Time machine')}
        <h1 class="display">The <span class="gold">${esc(t.decade)}s</span></h1>
        <p>Your favourite decade with <b>${duration(t.seconds)}</b> watched.</p>
        <span class="aside">Based on release years for ${fmt(t.known)} of ${unit(t.total,'title')}.</span>
      </div>
      <div class="era-pair">${same?film(t.oldest,'Released'):
        film(t.oldest,'Oldest')+film(t.newest,'Newest')}</div>
    </div>`;
  }
  function almost(item) {
    return `<div class="era-frame">
      <div>${kicker('The one that got away')}
        <h1 class="display gold">${fmt(item.percent)}%</h1>
        <h2>${title(item)}</h2>
        <div class="era-track" aria-hidden="true"><i style="width:${Number(item.percent)}%"></i></div>
        <p>You stopped on ${date(item.day)}. No finish recorded.</p>
      </div>
      <div class="era-feature">${cover(item)}</div>
    </div>`;
  }
  function discovery(item) {
    const dates=date(item.start)+(item.start===item.end?'':' – '+date(item.end));
    const [value,label]=elapsed(item.elapsedSeconds).split(' ');
    return `<div class="era-frame">
      <div>${kicker('Your biggest discovery')}
        <h1 class="display"><span class="gold">${value}</span> ${label}</h1>
        <h2>${title(item)}</h2>
        <p>${unit(item.episodes,'episode')} across ${unit(item.seasons,'season')}</p>
        <span class="era-dates">${icon('calendar')}${dates}</span>
        <span class="aside">Your fastest series from first play to final episode, among shows we could verify.</span>
      </div>
      <div class="era-feature">${cover(item)}</div>
    </div>`;
  }
  function selection(row) {
    const pick=(item,label,symbol)=>item?`<figure>${cover(item)}
      <figcaption><small>${icon(symbol)}${label} · ${duration(item.seconds)}</small>
        <b>${esc(item.title)}</b></figcaption></figure>`:'';
    const genre=row.genre;
    return `<div class="era-frame">
      <div>${kicker('Your viewing evolution')}
        <h1 class="display">${months[row.month-1]}</h1>
        <p>${duration(row.seconds)} watched</p>
        ${genre?`<div class="era-genre"><small>Top genre · ${duration(genre.seconds)}</small>
          <strong>${esc(genre.name)}</strong></div>`:'<span class="aside">No genre information this month.</span>'}
      </div>
      <div class="era-pair">${pick(row.movie,'Top movie','movies')}${pick(row.show,'Top show','shows')}</div>
    </div>`;
  }
  function evolution(rows,selected,partial) {
    const highest=Math.max(...rows.map(r=>r.seconds));
    return `<div class="era-evolution">
      <div class="era-selection" aria-live="polite" aria-atomic="true">${selection(selected)}</div>
      <div class="era-months" role="group" aria-label="Viewing time by month">${rows.map(row=>{
        const active=row===selected, name=months[row.month-1];
        const label=name+', '+(row.seconds?duration(row.seconds)+' watched':'no viewing recorded');
        const bar=`<i style="height:${100*row.seconds/highest}%;--month:${row.month}" aria-hidden="true"></i>`;
        return button('era-month',bar+'<span>'+name.slice(0,3)+'</span>','','era-month',
          `aria-label="${label}" data-value="${row.month}" aria-pressed="${active}" tabindex="${active?0:-1}"${row.seconds?'':' disabled'}`);
      }).join('')}</div>
      <small class="studio-note">Select a month to see your favourites by time watched.${partial?' Some records are incomplete.':''}</small>
    </div>`;
  }
  function selectMonth(d,state,node) {
    const row=d.retrospective?.evolution?.find(r=>r.month===Number(node.dataset.value) && r.seconds>0);
    if(!row) return;
    const view=node.closest('.era-evolution');
    state.eraMonth=row.month;
    for(const choice of view.querySelectorAll('.era-month')){
      choice.setAttribute('aria-pressed',String(choice===node));
      choice.tabIndex=choice===node?0:-1;
    }
    const detail=view.querySelector('.era-selection');
    detail.innerHTML=selection(row);
    return detail;
  }
  // Keep the chapter player's arrow shortcuts outside the month selector.
  function monthKey(event) {
    const node=event.target.closest('[data-cmd="era-month"]');
    if(!node) return false;
    const enabled=[...node.parentElement.querySelectorAll('button:enabled')];
    const i=enabled.indexOf(node);
    const step={ArrowLeft:i-1,ArrowRight:i+1,Home:0,End:enabled.length-1};
    if(!Object.hasOwn(step,event.key)) return false;
    event.preventDefault();
    const next=enabled[(step[event.key]+enabled.length)%enabled.length];
    next.focus();
    next.click();
    return true;
  }
  function chapters(d,state) {
    const {timeMachine:t,gotAway:g,discovery:s,evolution:rows=[],partial}=d.retrospective||{};
    const list=[];
    if(t) list.push({label:'Time machine',glyph:'clock',cover:t.newest,backdrop:t.newest,
      detail:t.decade+'s',description:duration(t.seconds)+' watched from my favourite decade.',content:()=>releases(t)});
    if(g) list.push({label:'The one that got away',glyph:'movies',cover:g,backdrop:g,
      detail:fmt(g.percent)+'% watched',description:g.title,content:()=>almost(g)});
    if(s) list.push({label:'Your biggest discovery',glyph:'shows',cover:s,backdrop:s,
      detail:elapsed(s.elapsedSeconds),description:s.title+' · '+unit(s.episodes,'episode'),content:()=>discovery(s)});
    const active=rows.filter(r=>r.seconds>0);
    if(active.length) {
      const month=active.find(r=>r.month===state.eraMonth)||active[0];
      list.push({label:'Your viewing evolution',glyph:'chart',detail:months[month.month-1]+' · '+duration(month.seconds),
        thumbnail:'assets/viewing-evolution.jpg',
        description:[month.genre?.name,month.movie?.title,month.show?.title].filter(Boolean).join(' · ')||'Time watched this month',
        content:()=>evolution(rows,month,partial)});
    }
    return list;
  }
  return {chapters,selectMonth,monthKey};
};
