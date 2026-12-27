// Only enabled for a two-server installation. Identity matching and access checks
// happen on the server. No profile directory is sent to ordinary viewers.
window.ReViewProfiles = ({state, admin, button, tabs, avatar, icon, fmt, many, hours, esc, rank, labelValue, pageHead, list}) => {
  const sources={all:'All servers',plex:'Plex',silo:'Silo'};
  const dot=key=>`<i class="source-dot ${key}" aria-hidden="true"></i>`;
  const sourceName=key=>`<span class="source-name">${dot(key)}${sources[key]}</span>`;
  const scopeName=()=>sources[state.scope];
  const adminTabs=()=>tabs('admin-tab',{links:'Profile links',overview:'Server overview'},state.adminTab,'Admin tools');
  const scopePicker=()=>`<label class="source-picker">${dot(state.scope)}
    <select aria-label="Server">${Object.entries(sources).map(([id,name])=>`<option value="${id}"${id===state.scope?' selected':''}${id==='plex'&&['home','user'].includes(state.page)&&state.user.startsWith('silo:')?' disabled':''}>${name}</option>`).join('')}</select>${icon('down')}</label>`;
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
        ${admin()?button('links','Manage links','link','textlink'):''}</div>
        ${detail.map(k=>`<div class="source-line">${sourceName(k)}<b>${esc(d.profiles?.[k]||d.user.name)}</b><span>${many(part[k+'Plays']||0,'play')}</span><b>${timeStr(part[k]||0)}</b></div>`).join('')}
        <div class="source-line total-line"><b>${joined?'Combined':'Total'}</b><span>${many(d.plays,'play')}</span><b>${timeStr(d.totalSeconds)}</b></div>
        <p>${part.duplicates?`${fmt(part.duplicates)} imported ${part.duplicates===1?'copy':'copies'} skipped. `:''}${joined?'A confirmed copy counts once. Watch it again and both plays count.':state.scope==='all'?'Only one profile has activity for this viewer.':'Only plays on '+scopeName()+' are included.'}</p>
      </div>
    </section>`;
  }
  function rankedViewer(v,i,mine,top){
    const part=v.split;
    const action=mine?'home':admin()?'viewer':null;
    const label=esc(v.name)+(mine?' (you)':'');
    const link=part.plex&&part.silo?`<span class="linked-mark" aria-label="Linked profiles">${icon('link')}</span>`:'';
    const who=action?button(action,label,'','score-name',`data-value="${esc(v.id)}" aria-label="View ${esc(v.name)}’s Re-View"`):label;
    const favourites=esc([v.topShow,v.topMovie].filter(Boolean).join(' · '));
    return `<li class="score-row ${mine?'current':''}">${rank(i)}${avatar(v.name,v.thumb)}
      <div class="stretch"><div class="score-who"><span class="label">${who}${link}</span><small>${many(v.plays,'play')}</small></div>
      ${state.scope==='all'?splitLabels(part):`<small>${favourites}</small>`}</div>
      ${splitBand(part,100*v.seconds/(top||1))}${labelValue(hours(v.seconds)+' h')}</li>`;
  }
  const scoreNote=board=>`<div class="score-note">${many(board.viewers.length,'viewer')} · Ranked by watch time${state.scope==='all'?' · Linked profiles share one spot.':''}</div>`;

  // Links are explicit. Even identical display names start unselected.
  const draft={plex:'',silo:''};
  let last=null;
  function select(key,id){
    if(key!=='plex'&&key!=='silo') return;
    draft[key]=id;
    last=null;
  }
  function changed(change,undo){
    last=undo?null:change;
    draft.plex=change.link?'':change.plexId;
    draft.silo=change.link?'':change.siloId;
  }
  function pending(cmd,id,links){
    if(cmd==='undo-link') return last && {...last,link:!last.link};
    if(cmd==='unpair'&&Object.hasOwn(links,id)) return {plexId:id,siloId:links[id],link:false};
    if(cmd==='pair'&&draft.plex&&draft.silo) return {plexId:draft.plex,siloId:draft.silo,link:true};
    return null;
  }
  function directory(profiles){
    const withNames=profiles.map(p=>({...p,label:p.username&&p.username!==p.name?p.name+' ('+p.username+')':p.name}));
    const labels=new Set(), duplicates=new Set();
    for(const {label} of withNames){
      if(labels.has(label)) duplicates.add(label);
      labels.add(label);
    }
    for(const p of withNames) if(duplicates.has(p.label)) p.label+=' · '+p.id;
    return new Map(withNames.map(p=>[p.id,p]));
  }
  function selector(key,choices,selected){
    return `<label>${sourceName(key)}
      <span class="pick-name">${selected?avatar(selected.name):''}<select aria-label="${sources[key]} profile" data-pair="${key}">
        <option value="" disabled${selected?'':' selected'}>Choose profile</option>
        ${choices.map(p=>`<option value="${esc(p.id)}"${p===selected?' selected':''}>${esc(p.label)}</option>`).join('')}
      </select>${icon('down')}</span>
    </label>`;
  }
  function linksPage({plex,silo,links,viewers,siloLoginEnabled}){
    const p=directory(plex), s=directory(silo);
    const rows=Object.entries(links), used=new Set(Object.values(links));
    const plexChoices=[...p.values()].filter(item=>!Object.hasOwn(links,item.id));
    const siloChoices=[...s.values()].filter(item=>!used.has(item.id));
    const a=plexChoices.find(item=>item.id===draft.plex), b=siloChoices.find(item=>item.id===draft.silo);
    const board=new Map(viewers.map((v,i)=>[v.id,{...v,rank:i+1}]));
    const title=(map,id)=>esc(map.get(id)?.label||id);
    const view=(id,label,aria='')=>button('combined-view',label,'play','action minor',`data-value="${esc(id)}" ${aria}`);
    let hint='';
    if(last && (last.link?links[last.plexId]===last.siloId:!links[last.plexId]&&!used.has(last.siloId))){
      const v=board.get(last.plexId);
      const left=title(p,last.plexId),right=title(s,last.siloId);
      const names=left===right?left+'’s Plex and Silo profiles':left+' on Plex and '+right+' on Silo';
      hint=`<div class="pair-confirm" role="status">${icon('check')}<div class="stretch"><b>${names} ${last.link?'are now linked':'are separate again'}.</b><p>${last.link&&v?hours(v.seconds)+' h combined · #'+v.rank+' on the leaderboard':many(viewers.length,'viewer')+' on the leaderboard'}</p></div>${last.link&&v?view(last.plexId,'View recap'):''}${button('undo-link','Undo','','textlink')}</div>`;
    }
    const builder=(plexChoices.length&&siloChoices.length)?`<section class="pair-builder">
        <div class="pick-two">${selector('plex',plexChoices,a)}
          <span class="pair-chain">${icon('link')}</span>${selector('silo',siloChoices,b)}</div>
        <div class="preview-pair">
          <div class="stretch" aria-live="polite">${a&&b?`
          <span class="source-legend">${bySource({plex:a.seconds},'plex')}<span>+</span>${bySource({silo:b.seconds},'silo')}</span>
          <div class="preview-total"><b>${timeStr(a.seconds+b.seconds)}</b> · ${many(a.plays+b.plays,'play')} in ${state.year} before duplicate checks</div>`:'<small>Choose a profile from each server to preview their combined history.</small>'}</div>
          ${button('pair','Link profiles','link','action primary',a&&b?'':'disabled')}
        </div>
      </section>`:`<p class="note">No unlinked ${plexChoices.length?'Silo':'Plex'} profiles available.</p>`;
    return `<div class="route links-page">${pageHead('Profile links','Admin · Plex + Silo',button('combined-board','Leaderboard','trophy','action minor'))}
      ${adminTabs()}<p class="link-intro">Link profiles that belong to the same person. They’ll share one recap and one leaderboard spot across all years. ${siloLoginEnabled?'Anyone who signs in with either profile can see the combined watch history.':'The Plex account will be able to see the Silo profile’s watch history.'}</p>
      ${hint}${builder}
      <h2>Linked profiles · ${rows.length}</h2>
      ${list(rows,([pid,sid])=>{
        const v=board.get(pid);
        return `<li class="pair-row">
          <div class="pair-names"><span>${sourceName('plex')}<b>${title(p,pid)}</b></span>${icon('link')}<span>${sourceName('silo')}<b>${title(s,sid)}</b></span></div>
          <div class="pair-amount"><b>${hours(v?.seconds||0)} h</b><small>${many(v?.plays||0,'play')}</small></div>
          ${v?view(pid,'View',`aria-label="View ${title(p,pid)}’s combined Re-View"`):''}
          ${button('unpair','Unlink','','textlink',`data-value="${esc(pid)}" aria-label="Unlink ${title(p,pid)} and ${title(s,sid)}"`)}
        </li>`;
      },'No profiles linked yet.')}
      <p class="note">${many(viewers.length,'active viewer')} from ${many(plex.length+silo.length,'profile')} in ${state.year}.</p></div>`;
  }
  return {scopeName, scopePicker, sourceRow, splitLabels, scoreNote, rankedViewer, adminTabs, linksPage, select, changed, pending};
};
