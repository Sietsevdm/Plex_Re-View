// Extra chapters and collectibles use only the signed-in viewer's selected year and source.
window.ReViewCollection = ({button,cover,esc,icon,kicker,big,number,hours,months,many,fmt,pct})=>{
  const emblems=[
    // Popcorn carton, crescent and stars, torch, headstone, server and heart, two linked reels.
    'M13 21l4 20h16l4-20Z M20 23l2 15m3-15v15m5-15-2 15 M14 20a5 5 0 0 1 4-8 7 7 0 0 1 14 0 5 5 0 0 1 4 8 M17 18l1-2m6 2 2-3m5 3 1-1',
    'M29 9A16 16 0 1 0 41 31 14 14 0 0 1 29 9Z M36 9v9m-4.5-4.5h9 M30 21v5m-2.5-2.5h5 M41 23v4m-2-2h4',
    'M25 42C4 36 15 21 17 19q0 7 5 7C18 14 27 14 25 6q11 6 8 19 4-2 4-6c8 17-5 23-12 23ZM25 42Q16 36 26 27Q35 36 25 42Z',
    'M9 40h32m-28-1V21a12 12 0 0 1 24 0v18M22 18v12l9-6Z M9 39l-2-6m34 6 2-6M16 35h8',
    'M35 21H11V10h28v12 M16 15h1m5 0h1 M22 36H11V25h13m-8 5h1 M33 41l-7-7c-5-7 4-12 7-6 4-6 12 0 7 6Z',
    'M7 25a10 10 0 1 1 20 0 10 10 0 1 1-20 0ZM23 25a10 10 0 1 1 20 0 10 10 0 1 1-20 0Z M13 24l5 4v-8l-5 4ZM33 22v6m4-6v6'
  ];
  const rarities=['Gold','Epic','Legendary','Rare','Rare','Gold'];
  function badges(d){
    const h=d.highlights;
    const earnedHours=seconds=>fmt(Math.floor(seconds/360)/10);
    const direct=h.directPlays===d.plays;
    const both=[d.split?.plex,d.split?.silo].filter(x=>x>0).length;
    const available=[
      ['Marathon Master','Watch 10 hours in one day.',d.binge?.seconds||0,36000,earnedHours(d.binge?.seconds||0)+' / 10 h'],
      ['Midnight Director','Watch 100 hours between midnight and 5 am.',h.nightSeconds,360000,earnedHours(h.nightSeconds)+' / 100 h'],
      ['Unstoppable','Watch for 30 consecutive days.',d.streak,30,fmt(d.streak)+' / 30 days'],
      ['Grave Digger','Stop 30 movie plays before halfway.',d.abandoned,30,fmt(d.abandoned)+' / 30 plays'],
      ['Server’s Best Friend','Use Direct Play for every play. Conversions, direct streams and unknown methods don’t count.',h.directPlays,d.plays,
        direct?'100% direct play':fmt(h.directPlays)+' / '+fmt(d.plays)+' direct plays'],
    ];
    if(d.split) available.push(['Double Agent','Link your accounts and watch on both services in the same year. Select All servers to see combined progress.',both,2,both+' / 2 services']);
    return available.map(([name,rule,value,goal,progress],i)=>({
      i,name,rule,progress,rarity:rarities[i],unlocked:goal>0&&value>=goal,ratio:Math.min(1,value/(goal||1))
    }));
  }
  function medal(b){
    return `<span class="medal tone-${b.i}" aria-hidden="true"><svg viewBox="0 0 100 110">
      <path d="M25 59 12 108l19-9 12 8 8-47m-1 0 9 47 12-8 17 9-13-49" fill="currentColor" opacity=".62"/>
      <path d="M29 66 19 98l13-6 7 6 8-34m7 0 7 34 8-6 12 6-10-32" stroke="currentColor" stroke-width="2" fill="#141621"/>
      <path d="M50 2 84 15 98 49 84 83 50 96 16 83 2 49 16 15Z" fill="currentColor"/>
      <path d="M50 2 84 15 98 49 50 49ZM50 49 16 83 50 96 84 83Z" fill="#000" opacity=".24"/>
      <path d="M50 2 16 15 2 49Z M84 83 98 49 50 96Z" fill="#fff" opacity=".53"/>
      <circle cx="50" cy="49" r="39" fill="#14151c"/>
      <circle cx="50" cy="49" r="36" stroke="currentColor" stroke-width="1.5" stroke-dasharray="1.6 3.1" fill="currentColor" fill-opacity=".09"/>
      <g fill="none" stroke="currentColor" stroke-width="2.7" stroke-linecap="round" stroke-linejoin="round" transform="translate(21 19) scale(1.16)">
        <path d="${emblems[b.i]}"/>
      </g>
      <path fill="currentColor" d="m50 70 2 4 4 1-3 3 .6 4-3.6-2-3.6 2 .6-4-3-3 4-1Z"/>
    </svg></span>`;
  }
  function achievements(d,selected,chapter=false){
    if(!d.highlights||!d.plays) return '';
    const items=badges(d), count=items.filter(x=>x.unlocked).length;
    const current=items[selected]||items.find(b=>b.unlocked)||items[0];
    const tiles=items.map(b=>button('award',medal(b)+`<b>${b.name}</b>
      <small>${icon(b.unlocked?'check':'lock')}${b.unlocked?b.rarity:'Locked'}</small>`,'','award tone-'+b.i,
      `data-value="${b.i}" aria-pressed="${current===b}" data-earned="${b.unlocked}"`)).join('');
    return `<section class="vault${chapter?' award-chapter':' shelf'}" aria-label="Achievements">
      <div class="between">${chapter?big('Your <span class="gold">awards</span>'):'<h2>Achievements</h2>'}<span class="award-total">${icon('trophy')} ${count} of ${items.length} unlocked</span></div>
      <div class="awards" style="--count:${items.length}">${tiles}</div>
      <div class="award-detail tone-${current.i}" aria-live="polite">
        <div class="stretch"><strong>${current.name}</strong> <span>${current.rarity} · ${current.unlocked?'Unlocked':'Locked'}</span>
          <p>${current.rule}</p></div>
        <div class="award-progress"><b>${current.progress}</b><progress value="${current.ratio}" max="1" aria-label="${current.name} progress"></progress></div>
      </div>
    </section>`;
  }

  // Draw three bands of buildings and selectively light up their windows.
  // The late-night watch share determines the sky, moon and occupied floors.
  let sky;
  function city(share){
    if(sky?.share===share) return sky.html;
    let seed=127;
    const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
    const intensity=Math.min(1,share*4);
    let towers='',windows='',stars='',lamps='';
    for(let i=0;i<130;i++){
      const x=Math.floor(random()*800),y=Math.floor(random()*260);
      stars+=`M${x} ${y}h${i%4?1:2}`;
    }
    for(let layer=0;layer<3;layer++){
      let row='',lights='',edge='',glow='';
      for(let x=0;x<800;){
        const w=Math.floor(15+random()*26)+layer*6;
        const y=Math.floor(334-Math.pow(random(),1.7)*(110+layer*16)+layer*31-50*Math.sin(x/210));
        row+=`M${x} 436V${y}h${w}V436Z`;
        edge+=`M${x} ${y}h${w}v${436-y}`;
        if(w>31){
          row+=`M${x+6} ${y}v-10h${w-15}v10`;
          if(random()>.55){
            const mast=16+Math.floor(random()*27);
            row+=`M${x+13} ${y}v-${mast}h2v${mast}`;
            lamps+=`M${x+13} ${y-mast}h2`;
          }
        }
        for(let top=y+9;top<431;top+=7)for(let left=x+5;left<x+w-4;left+=7){
          if(random()>.12-intensity*.08&&random()>.08+intensity*.36) continue;
          const slot=`M${left} ${top}h3`;
          if(random()>.65) glow+=slot;
          else lights+=slot;
        }
        x+=w+Math.floor(random()*4);
      }
      towers+=`<g opacity="${[.46,.75,1][layer]}"><path fill="${['#313957','#1b233d','#0b1120'][layer]}" d="${row}"/>
        <path d="${edge}" fill="none" stroke="#bcc8ed" opacity=".18"/><path d="${lights}" stroke="#8eb8e6" stroke-width="2" opacity=".48"/>
        <path d="${glow}" stroke="#ffd19b" stroke-width="2" class="window-glow"/></g>`;
      if(layer===2) windows=glow;
    }
    const html=`<div class="midnight" style="--horizon:${intensity>.65?'#4c70af':intensity>.2?'#96639f':'#e18c62'}" aria-hidden="true">
      <svg viewBox="0 0 800 495"><path d="${stars}" stroke="white" opacity=".75" stroke-linecap="round" class="star-glow"/>
        <circle cx="568" cy="105" r="${34+intensity*22}" fill="#ffefcd" class="night-moon"/>
        ${towers}<path d="${lamps}" stroke-width="3" stroke="#ff825f" class="star-glow"/>
        <path d="M0 437H800" stroke="#ffd9bd" opacity=".4"/>
        <path d="${windows}" stroke="#efbc83" opacity=".42" stroke-width="4" transform="translate(0 574) scale(1 -0.32)"/>
      </svg></div>`;
    sky={share,html};
    return html;
  }
  function posterYear(calendar,month){
    const index=calendar[month]?.pick?month:calendar.findIndex(m=>m.pick);
    const current=calendar[index]?.pick;
    if(!current) return '';
    const tiles=calendar.map(({pick},i)=>{
      const label=months[i].slice(0,3);
      if(!pick) return `<div class="month-tile muted"><span>—</span><small>${label}</small></div>`;
      return button('month-pick',cover(pick)+`<small>${label}</small>`,'','month-tile',
        `data-value="${i}" aria-label="${months[i]} · ${esc(pick.title)} · ${hours(pick.seconds)} h" aria-pressed="${i===index}"`);
    }).join('');
    return `<div class="poster-year"><div>${kicker('Your year in posters')}${big('Twelve months.<br><span class="gold">One reel.</span>')}
      <p>Each month’s most watched movie or series. Pick a poster to see its watch time.</p>
      <div class="reel-readout" aria-live="polite"><small>${months[index]} · ${hours(current.seconds)} h</small><strong>${esc(current.title)}</strong></div></div>
      <div class="month-posters">${tiles}</div></div>`;
  }
  function platforms(d){
    const rows=d.highlights.calendar, s=d.split;
    const high=Math.max(1,...rows.map(m=>m.plex+m.silo));
    return `<div class="journey">${kicker('The platform switch')}${big('<span class="gold">'+hours(s.plex)+' h</span> on Plex<br><span class="sea">'+hours(s.silo)+' h</span> on Silo')}
      <p>See how you split your viewing time between servers each month.</p>
      <div class="journey-chart">${rows.map((m,i)=>{
        const title=months[i]+' · Plex '+hours(m.plex)+' h · Silo '+hours(m.silo)+' h';
        return button('source-month',`<span><i style="height:${m.silo/high*100}%"></i><i style="height:${m.plex/high*100}%"></i></span>${months[i].slice(0,3)}`,'','',`aria-label="${title}" data-value="${i}"`);
      }).join('')}</div>
      <small role="status">Select a month for the breakdown.</small></div>`;
  }
  function chapters(d,{month,award},dawn){
    const h=d.highlights;
    if(!h||!d.plays) return [];
    const {calendar,nightSeconds,rescued,comfort,rewatches}=h;
    const result=[];
    const add=(label,glyph,detail,description,html,item,illustration)=>result.push({
      label,glyph,detail,description,html,cover:item,illustration
    });
    const picks=calendar.filter(m=>m.pick);
    if(picks.length) add('Your year in posters','calendar',many(picks.length,'month'),picks.map(m=>m.pick.title).join(' · '),
      posterYear(calendar,month),picks[0].pick);
    const share=nightSeconds/d.totalSeconds||0;
    add('The Night Owl','clock',hours(nightSeconds)+' h','Watched between midnight and 5 am.',
      `<div class="owl">${city(share)}<div>${kicker('The Night Owl')}${number(hours(nightSeconds),hours(nightSeconds)==='1'?'hour':'hours')}
      <p>${pct(nightSeconds,d.totalSeconds)} of your watch time fell between midnight and 5 am.</p>
      <span class="aside">${nightSeconds?(share>.15?'The city sleeps. Your watchlist doesn’t.':'A few late screenings made the cut.'):'You left the midnight screenings to someone else.'}</span></div></div>`);
    if(comfort) add('Your comfort show','shows',comfort.title,many(comfort.repeats,'repeat viewing')+' across '+many(comfort.episodes,'episode')+'.',
      `<div class="comfort"><div>${kicker('Your comfort show')}${big(esc(comfort.title))}<p>You came back for ${many(comfort.repeats,'repeat viewing')} across ${many(comfort.episodes,'episode')} you’d already finished.</p><span class="aside">You knew the ending. That was the point.</span></div>${cover(comfort)}</div>`,comfort);
    const names=items=>items.map(t=>t.title+(t.code?' · '+t.code:'')).join(', ');
    if(rewatches.length) add('The Rewatch King','refresh',rewatches[0].title+' × '+rewatches[0].completions,names(rewatches),
      `<div class="replays">${kicker('The Rewatch King')}${big('Worth a <span class="gold">replay.</span>')}
        <div class="replay-list">${rewatches.map(t=>`<div>${cover(t)}<div><strong>${esc(t.title)}</strong><small>${t.code||'Movie'} · ${t.completions} complete plays</small></div></div>`).join('')}</div></div>`,rewatches[0]);
    if(rescued.count) add('Back from the Grave','movies',many(rescued.count,'movie'),names(rescued.titles),
      `<div class="revival">${kicker('Back from the Grave')}${number(rescued.count,rescued.count===1?'movie':'movies')}
        <p>You stopped before halfway, then came back and finished ${rescued.count===1?'it':'them'}.</p>
        <div>${rescued.titles.map(t=>`<figure>${cover(t)}<figcaption>${esc(t.title)}</figcaption></figure>`).join('')}</div></div>`,rescued.titles[0],dawn);
    if(d.split?.plex&&d.split.silo) add('The platform switch','layers',pct(d.split.silo,d.totalSeconds)+' on Silo',
      hours(d.split.plex)+' h on Plex · '+hours(d.split.silo)+' h on Silo',platforms(d));
    const awards=badges(d),earned=awards.filter(b=>b.unlocked);
    add('Achievements','trophy',earned.length+' of '+awards.length+' unlocked',earned.map(b=>b.name).join(' · ')||'The collection starts here.',achievements(d,award,true));
    return result;
  }
  return {chapters,achievements,posterYear};
};
