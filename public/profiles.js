// A two-server installation can show combined totals and per-server details.
window.ReViewProfiles = ({state, accountAction, button, avatar, icon, fmt, many, hours, esc, rank, labelValue}) => {
  const sources={all:'All servers',plex:'Plex',silo:'Silo'};
  const dot=key=>`<i class="source-dot ${key}" aria-hidden="true"></i>`;
  const sourceName=key=>`<span class="source-name">${dot(key)}${sources[key]}</span>`;
  const scopeName=()=>sources[state.scope];
  const scopePicker=()=>`<label class="source-picker">${dot(state.scope)}
    <select aria-label="Server">${Object.entries(sources).map(([id,name])=>`<option value="${id}"${id===state.scope?' selected':''}${id==='plex'&&['home','compare','archive'].includes(state.page)&&state.viewer.startsWith('silo:')?' disabled':''}>${name}</option>`).join('')}</select>${icon('down')}</label>`;
  const splitBand=(part,width=100)=>`<span class="watch-band" aria-hidden="true"><span style="width:${width}%">${part.plex?`<i style="flex:${Number(part.plex)}"></i>`:''}${part.silo?`<i class="silo" style="flex:${Number(part.silo)}"></i>`:''}</span></span>`;
  const timeStr=seconds=>seconds<3600?Math.round(seconds/60)+' min':fmt(Math.round(seconds/360)/10)+' h';
  const bySource=(part,key)=>`<span class="by-source">${sourceName(key)} <b>${timeStr(part[key])}</b></span>`;
  const active=part=>['plex','silo'].filter(key=>part[key]||part[key+'Plays']);
  function splitLabels(part){
    if(!part) return '';
    return `<span class="source-legend">${active(part).map(key=>bySource(part,key)).join('')}</span>`;
  }
  function sourceRow(d){
    const part=d.split;
    if(!part) return '';
    const keys=active(part);
    if(!keys.length) return '';
    const joined=state.scope==='all' && d.profiles?.plex && d.profiles?.silo;
    const detail=['plex','silo'].filter(k=>keys.includes(k)||joined);
    return `<section class="source-track" aria-label="Watch time by server">
      <div class="sources">
        <div class="mix">${bySource(part,keys[0])}${splitBand(part)}${keys.length>1?bySource(part,'silo'):`<small>${many(d.plays,'play')}</small>`}</div>
        ${button('toggle-split',(joined?'Linked profiles':'Watch history')+icon('down'),joined?'link':'clock','textlink split-toggle',`aria-expanded="${!!state.breakdown}" aria-controls="watch-detail"`)}
      </div>
      <div class="watch-detail" id="watch-detail" ${state.breakdown?'':'hidden'}>
        <div class="detail-title"><h3>${joined?'Two profiles, one Re-View':scopeName()+' · '+d.year}</h3>
        ${state.page==='home'?accountAction('textlink'):''}</div>
        ${detail.map(k=>`<div class="source-line">${sourceName(k)}<b>${esc(d.profiles?.[k]||d.user.name)}</b><span>${many(part[k+'Plays']||0,'play')}</span><b>${timeStr(part[k]||0)}</b></div>`).join('')}
        <div class="source-line total-line"><b>${joined?'Combined':'Total'}</b><span>${many(d.plays,'play')}</span><b>${timeStr(d.totalSeconds)}</b></div>
        <p>${part.duplicates?`${fmt(part.duplicates)} imported ${part.duplicates===1?'copy':'copies'} skipped. `:''}${joined?'A confirmed copy counts once. Watch it again and both plays count.':state.scope==='all'?'Only one profile has activity for this viewer.':'Only plays on '+scopeName()+' are included.'}</p>
      </div>
    </section>`;
  }
  function rankedViewer(v,i,mine,top){
    const part=v.split;
    const label=esc(v.name)+(mine?' (you)':'');
    const link=part.plex&&part.silo?`<span class="linked-mark" aria-label="Linked profiles">${icon('link')}</span>`:'';
    const who=mine?button('home',label,'','score-name','aria-label="View your Re-View"'):label;
    const favourites=esc([v.topShow,v.topMovie].filter(Boolean).join(' · '));
    return `<li class="score-row ${mine?'current':''}">${rank(i)}${avatar(v.name,v.thumb)}
      <div class="stretch"><div class="score-who"><span class="label">${who}${link}</span><small>${many(v.plays,'play')}</small></div>
      ${state.scope==='all'?splitLabels(part):`<small>${favourites}</small>`}</div>
      ${splitBand(part,100*v.seconds/(top||1))}${labelValue(hours(v.seconds)+' h')}</li>`;
  }
  const scoreNote=board=>`<div class="score-note">${many(board.viewers.length,'viewer')} · Ranked by watch time${state.scope==='all'?' · Linked profiles share one spot.':''}</div>`;

  return {scopeName, scopePicker, sourceRow, splitLabels, scoreNote, rankedViewer};
};
