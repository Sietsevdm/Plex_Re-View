// Extra chapters and collectibles use only the signed-in viewer's selected year and source.
window.ReViewCollection = ({button,cover,historyButton,esc,icon,kicker,big,number,hours,months,many,fmt,pct})=>{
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
  const secretEmblem='M25 7 30 18 42 20 33 29 35 41 25 35 15 41 17 29 8 20 20 18Z M25 19v8m-4-4h8';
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
  function secrets(d){
    return (d.highlights.secrets||[]).filter(b=>Number.isInteger(b.id)&&b.id>=emblems.length).map(({id,name,rule})=>({
      i:id,name,rule,rarity:'Secret',unlocked:true,progress:'Discovered',ratio:1
    }));
  }
  // Secret discoveries count towards the prize, but they never inflate
  // the displayed fraction of regular achievements.
  function awards(d){
    const items=badges(d), bonus=secrets(d);
    const unlocked=items.filter(b=>b.unlocked);
    const names=[...unlocked,...bonus].map(b=>b.name);
    const summary=unlocked.length+' of '+items.length+' unlocked'+(bonus.length?' + '+many(bonus.length,'secret'):'');
    const thumbnail=names.length>=6?'assets/prize-crown.jpg':names.length>=4?'assets/prize-camera.jpg':
      names.length>=2?'assets/prize-reel.jpg':names.length?'assets/prize-ticket.jpg':'assets/prize-slate.jpg';
    return {items,bonus,names,summary,thumbnail};
  }
  function earned(d){
    if(!d.highlights||!d.plays) return [];
    return awards(d).names;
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
        <path d="${emblems[b.i]||secretEmblem}"/>
      </g>
      <path fill="currentColor" d="m50 70 2 4 4 1-3 3 .6 4-3.6-2-3.6 2 .6-4-3-3 4-1Z"/>
    </svg></span>`;
  }
  function achievements(d,selected,chapter=false){
    if(!d.highlights||!d.plays) return '';
    return vault(awards(d),selected,chapter);
  }
  function vault({items,bonus,summary,thumbnail},selected,chapter){
    const current=items[selected]||bonus.find(b=>b.i===selected)||items.find(b=>b.unlocked)||bonus[0]||items[0];
    const total=`<span class="award-total">${icon('trophy')} ${summary}</span>`;
    const tiles=items.map(b=>button('award',medal(b)+`<b>${b.name}</b>
      <small>${icon(b.unlocked?'check':'lock')}${b.unlocked?b.rarity:'Locked'}</small>`,'','award tone-'+b.i,
      `data-value="${b.i}" aria-pressed="${current===b}" data-earned="${b.unlocked}"`)).join('');
    return `<section class="vault${chapter?' award-chapter':' shelf'}" aria-label="Achievements">
      ${chapter?`<div class="award-stage"><div>${big('Your <span class="gold">awards</span>')}${total}</div>
        <img src="${thumbnail}" alt="" loading="lazy"></div>`:
        `<div class="between"><h2>Achievements</h2>${total}</div>`}
      <div class="awards" style="--count:${items.length}">${tiles}</div>
      ${bonus.length?`<div class="secret-awards"><strong>Secret achievements</strong>${bonus.map(b=>
        button('award',medal(b)+esc(b.name),'','secret-award tone-'+b.i,
          `data-value="${b.i}" aria-pressed="${current===b}" data-earned="true"`)).join('')}</div>`:''}
      <div class="award-detail tone-${current.i}" aria-live="polite">
        <div class="stretch"><strong>${esc(current.name)}</strong> <span>${current.rarity} · ${current.unlocked?'Unlocked':'Locked'}</span>
          <p>${esc(current.rule)}</p></div>
        <div class="award-progress"><b>${current.progress}</b><progress value="${current.ratio}" max="1" aria-label="${esc(current.name)} progress"></progress></div>
      </div>
    </section>`;
  }

  function axes(f){
    return [
      ['Bingeing','Time on days you watched at least 3 hours',f.bingeSeconds,f.seconds],
      ['Late nights','Watch time between midnight and 5 am',f.lateSeconds,f.seconds],
      ['Rewatches','Completed plays that were repeats this year',f.repeatFinishes,f.identifiedFinishes],
      ['Variety','Different movies and series per 100 named plays',f.titles,f.identifiedPlays],
      ['Completion','Plays reaching 90% of the runtime, when recorded',f.finishes,f.knownProgress],
    ].map(([label,definition,n,total])=>{
      const ratio=Number.isFinite(n)&&Number.isFinite(total)&&n>=0&&n<=total&&total>0?n/total:null;
      return {label,definition,ratio,value:ratio==null?'—':pct(n,total)};
    });
  }
  function radar(metrics){
    const labels=[[240,15],[420,126],[340,306],[140,306],[60,126]];
    const point=(i,r)=>{
      const angle=2*Math.PI*i/metrics.length;
      return [(240+122*r*Math.sin(angle)).toFixed(1),(174-122*r*Math.cos(angle)).toFixed(1)];
    };
    const points=metrics.map((m,i)=>m.ratio==null?null:point(i,m.ratio));
    // Break the line on either side of an unknown axis. Zero still has a dot.
    const shape=points.includes(null)?points.map((p,i)=>{
      const next=points[(i+1)%points.length];
      return p&&next?`<path d="M${p}L${next}"/>`:'';
    }).join(''):`<polygon points="${points.join(' ')}"/>`;
    return `<svg class="radar" viewBox="0 0 480 340" aria-hidden="true">
      <g class="radar-grid">
        ${[1,.75,.5,.25].map(r=>`<polygon points="${metrics.map((_,i)=>point(i,r)).join(' ')}"/>`).join('')}
        ${metrics.map((_,i)=>`<path d="M240 174L${point(i,1)}"/>`).join('')}
      </g>
      <g class="radar-line">${shape}</g>
      ${points.map(p=>p?`<circle cx="${p[0]}" cy="${p[1]}" r="4.3"/>`:'').join('')}
      ${metrics.map(({label,value},i)=>`<text x="${labels[i][0]}" y="${labels[i][1]}">${label}<tspan x="${labels[i][0]}" dy="22">${value}</tspan></text>`).join('')}
    </svg>`;
  }
  function fingerprint(d,chapter=false){
    const f=d.highlights?.fingerprint;
    if(!f?.seconds) return '';
    const metrics=axes(f);
    return `<section class="fingerprint${chapter?'':' shelf'}" aria-label="Your viewing fingerprint">
      ${chapter?big('Your viewing <span class="gold">fingerprint</span>'):'<h2>Your viewing fingerprint</h2>'}
      <div class="fingerprint-panel">
        <figure>${radar(metrics)}<figcaption>0% at the centre · 100% at the edge</figcaption></figure>
        <div class="fingerprint-key">
          <dl>${metrics.map(({label,definition,value,ratio})=>`<div><dt>${label}</dt>
            <dd><b>${value}</b>${definition}${ratio==null?' · No data':''}</dd></div>`).join('')}</dl>
          <small>Movies and episodes with recorded watch time · Server time</small>
        </div>
      </div>
    </section>`;
  }
  function posterYear(calendar,month){
    const index=calendar[month]?.pick?month:calendar.findIndex(m=>m.pick);
    const current=calendar[index]?.pick;
    if(!current) return '';
    const tiles=calendar.map(({pick},i)=>{
      const label=months[i].slice(0,3);
      if(!pick) return `<div class="month-tile muted"><span>—</span><small>${label}</small></div>`;
      return button('month-pick',cover(pick,null,true)+`<small>${label}</small>`,'','month-tile',
        `data-value="${i}" aria-label="${months[i]} · ${esc(pick.title)} · ${hours(pick.seconds)} h" aria-pressed="${i===index}"`);
    }).join('');
    return `<div class="poster-year"><div>${kicker('Your year in posters')}${big('Twelve months.<br><span class="gold">One reel.</span>')}
      <p>Each month’s most watched movie or series. Pick a poster to see its watch time.</p>
      <div class="reel-readout" aria-live="polite"><small>${months[index]} · ${hours(current.seconds)} h</small><strong>${esc(current.title)}</strong>${historyButton?.(current)||''}</div></div>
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
  function chapters(d,{month,award}){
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
      `<div class="owl">${kicker('The Night Owl')}${number(hours(nightSeconds),hours(nightSeconds)==='1'?'hour':'hours')}
      <p>${pct(nightSeconds,d.totalSeconds)} of your watch time fell between midnight and 5 am.</p>
      <span class="aside">${nightSeconds?(share>.15?'The city sleeps. Your watchlist doesn’t.':'A few late screenings made the cut.'):'You left the midnight screenings to someone else.'}</span></div>`,null,{
        src:'assets/night-owl.jpg',motion:'owl',tier:Math.min(4,Math.round(share*16)),
        alt:'An owl with popcorn watches a late screening under a blue projector beam.'
      });
    if(comfort){
      const repeats=many(comfort.repeats,'repeat viewing'),episodes=many(comfort.episodes,'episode');
      add('Your comfort show','shows',comfort.title,repeats+' across '+episodes+'.',
        `<div class="comfort${comfort.title.length>18?' long-title':''}">${kicker('Your comfort show')}${big(esc(comfort.title))}
          <div class="comfort-details">${cover(comfort)}<div>
            <p>You came back for <strong class="gold">${repeats}</strong> across ${episodes} you’d already finished.</p>
            <span class="aside">You knew the ending. That was the point.</span>
          </div></div></div>`,comfort,{
          src:'assets/comfort-show.jpg',motion:'cat',tier:0,
          alt:'A ginger cat snuggles under a knitted blanket with one paw on the remote as rain falls outside.'
        });
    }
    const names=items=>items.map(t=>t.title+(t.code?' · '+t.code:'')).join(', ');
    if(rewatches.length) add('The Rewatch King','refresh',rewatches[0].title+' × '+rewatches[0].completions,names(rewatches),
      `<div class="replays">${kicker('The Rewatch King')}${big('Worth a <span class="gold">replay.</span>')}
        <div class="replay-list">${rewatches.map(t=>`<figure>${cover(t)}<figcaption>
          <strong>${esc(t.title)}</strong><small>${esc(t.code||'Movie')}</small><small class="gold">${many(t.completions,'complete play')}</small>
        </figcaption></figure>`).join('')}</div></div>`,rewatches[0],{
          src:'assets/rewatch-king.jpg',motion:'lion',tier:0,
          alt:'A crowned lion rests a paw on the remote from a velvet throne in a cinema.'
        });
    if(rescued.count) add('Back from the Grave','movies',many(rescued.count,'movie'),names(rescued.titles),
      `<div class="revival">${kicker('Back from the Grave')}${number(rescued.count,rescued.count===1?'movie':'movies')}
        <p>You stopped before halfway, then came back and finished ${rescued.count===1?'it':'them'}.</p>
        <div>${rescued.titles.map(t=>`<figure>${cover(t)}<figcaption>${esc(t.title)}</figcaption></figure>`).join('')}</div></div>`,rescued.titles[0],{
          src:'assets/back-from-grave.jpg',motion:'phoenix',tier:0,
          alt:'A phoenix made of golden film rises from a film can in a moonlit cemetery.'
        });
    if(d.split?.plex&&d.split.silo) add('The platform switch','layers',pct(d.split.silo,d.totalSeconds)+' on Silo',
      hours(d.split.plex)+' h on Plex · '+hours(d.split.silo)+' h on Silo',platforms(d));
    if(h.fingerprint?.seconds){
      const values=axes(h.fingerprint).filter(m=>m.ratio!=null).map(m=>m.value+' '+m.label.toLowerCase());
      add('Your viewing fingerprint','chart',values[0],values.slice(1).join(' · '),fingerprint(d,true));
    }
    const prizes=awards(d);
    result.push({label:'Achievements',glyph:'trophy',detail:prizes.summary,thumbnail:prizes.thumbnail,
      description:prizes.names.join(' · ')||'The collection starts here.',html:vault(prizes,award,true)});
    return result;
  }
  return {chapters,achievements,posterYear,fingerprint,earned};
};
