// The roll is a separate, seekable sequence using the recap player's clock.
window.ReViewCredits = ({esc, icon, cover, hours, many, button, round, brand, kicker, backdropImage, earned}) => {
  const pad = i => String(i).padStart(2,'0');
  const top = d => [...d.shows.top.slice(0,5), ...d.movies.top.slice(0,5)];
  const refs = d => [...new Set(top(d).map(t=>t.artRef).filter(Boolean))];

  // A multi-genre film contributes its watch time to each distinct genre.
  // Never describe the top-ten sample as the viewer's entire catalogue.
  function genres(d) {
    const totals = new Map();
    for (const item of top(d)) {
      const values = item.genres || d.creditTags?.get(item.artRef) || [];
      for (const name of new Set(values)) totals.set(name,(totals.get(name)||0)+item.seconds);
    }
    return [...totals].sort((a,b)=>b[1]-a[1]).slice(0,4);
  }

  function genreList(d) {
    const rows = genres(d);
    if (!rows.length) return `<p>${d.creditTags === null ? 'Checking your top titles…' : 'No genre information for these titles.'}</p>`;
    return rows.map(([name,time],i)=>line(i,name,hours(time)+' h')).join('')+
      '<p>Each title counts toward all of its genres.</p>';
  }

  const line = (i,title,detail) => `<div class="roll-line" style="--i:${i}"><small>${pad(i+1)}</small><b>${esc(title)}</b><span>${detail}</span></div>`;
  const stack = items => `<div class="roll-stack">${items.slice(0,3).map(t=>cover(t)).join('')}</div>`;

  function acts(d) {
    const shows=d.shows.top.slice(0,5), movies=d.movies.top.slice(0,5), cast=top(d);
    const awards=earned(d);
    const chapters=[];
    for(const [items,name,label] of [[shows,'TV shows','Starring'],[movies,'Movies','On the big screen']]){
      if(!items.length) continue;
      chapters.push({name, art:items[0], visual:stack(items), label,
        content:items.map((t,i)=>line(i,t.title,hours(t.seconds)+' h')).join('')});
    }
    if(cast.length) chapters.push({name:'Genres', label:'From your top titles', art:cast[2]||cast[0],
      visual:stack([movies[1],shows[1],movies[0]||shows[0]].filter(Boolean)),
      content:`<div class="roll-genres" aria-live="polite">${genreList(d)}</div>`});
    chapters.push({name:'Achievements',label:'Special recognition',art:cast[3]||cast[0],
      visual:`<div class="roll-emblem">${icon('trophy')}</div>`,
      content:awards.length ? `<div class="roll-awards">${awards.map(name=>`<span>${icon('star')}${esc(name)}</span>`).join('')}</div>
        <p>${many(d.activeDays,'active day')} · ${many(d.plays,'play')} · ${hours(d.totalSeconds)} h watched</p>` :
        line(0,'Days you watched',many(d.activeDays,'day')) + line(1,'Longest streak',many(d.streak,'day')) +
        line(2,'Biggest binge',hours(d.binge.seconds)+' h')});
    chapters.push({name:'The end',label:'Thanks for watching',art:movies[0]||shows[0],
      content:`<strong>${esc(d.user.name)}</strong><p>${d.year} · ${hours(d.totalSeconds)} hours in the audience</p>${button('after','After the credits','star','action primary')}`});
    return chapters;
  }

  function page(d,index,paused) {
    const all=acts(d), act=all[index], last=index===all.length-1;
    const steps=all.map(({name},i)=>round('roll-step',name,'',i===index?'active':i<index?'visited':'',
      `data-value="${i}"${i===index?' aria-current="step"':''}`)).join('');
    return `<section class="screen credit-roll" aria-label="The closing credits">
      <div class="roll-backdrop">${act.art?backdropImage(act.art):''}</div>
      <div class="between">${brand()}<div class="row"><small>${d.year} · Closing credits</small>${round('back','Close credits','close')}</div></div>
      <div class="roll-act${last?' roll-finale':''}" aria-live="${paused?'polite':'off'}">
        ${act.visual||''}
        <div class="roll-text">${kicker(act.label)}<h1 class="display">${act.name}<span class="gold">.</span></h1>${act.content}</div>
      </div>
      <div><div class="segments">${steps}</div><div class="transport">
        <span class="badge">${pad(index+1)} / ${pad(all.length)}</span>
        <div class="row">${round('roll-prev','Previous credit','prev','round',index?'':'disabled')}
          ${last?round('roll-replay','Replay credits','refresh','round primary'):round('pause',paused?'Play':'Pause',paused?'play':'pause','round primary')}
          ${round('roll-next','Next credit','next','round',last?'disabled':'')}</div>
        ${button('back','Finish','check','textlink')}</div></div>
    </section>`;
  }
  return {refs,genreList,page,count:d=>acts(d).length};
};
