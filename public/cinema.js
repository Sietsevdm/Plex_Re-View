(() => {
  'use strict';
  const root = document.getElementById('rv-cinema');
  const $ = sel => root.querySelector(sel);
  // The standalone demo loads sample.js instead of the Plex client.
  const demo = typeof sample === 'undefined' ? null : sample;
  const embedded = !!demo && window.parent !== window;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let motion = !reduced.matches;
  const theme = { accent:'#ffb31a', corners:9, display:'Condensed', animated:true, spotlight:true, lights:true, rail:true };
  let pickerMode='map', openPeek=-1;
  const visited = new Map();
  function seenChapters(){
    const key=state.viewer+'-'+state.year+(state.scope||'');
    if(!visited.has(key)) visited.set(key,new Set());
    return visited.get(key);
  }
  function markVisited(index){
    const seen=seenChapters();
    seen.delete(index);
    seen.add(index);
  }
  let account = demo?.me, payload, servers, requestId = 0;
  const pages = {
    home:['My Re-View','home'], leaderboard:['Leaderboard','trophy'],
    data:['Data','chart'], admin:['Admin','settings'],
  };
  const boardTabs = {viewers:'Viewers',shows:'Top 25 shows',movies:'Top 25 movies',shame:'Transcode shame'};
  const defaults = {year:account?.years[0],dataYear:null,viewer:account?.id,page:'home',media:'shows',board:'viewers',unit:2,scene:0,panel:'',index:0,feature:'',rotate:!reduced.matches};
  let state = {...defaults}, paused = true, elapsed = 0, raf = 0, cardFile, lastSaved;
  const me = () => demo ? demo.years[state.year].stories[state.viewer].user : account;
  const admin = () => !!account?.isAdmin && account.provider!=='silo' && state.viewer === account.id;
  const wrapped = () => demo ? demo.years[state.year].stories[state.viewer] : payload;
  const serverName = () => servers?servers.scopeName():esc(account.server);
  const canManage = () => !demo && servers && (account.linked || account.siloLoginEnabled);
  const otherProvider = () => account.provider==='silo'?'Plex':'Silo';
  const accountAction = style => canManage()?button('accounts',account.linked?'Manage link':'Link '+otherProvider()+' account','link',style):'';
  const hasSilo = () => servers && state.scope!=='plex';
  const rankLabel = () => state.scope==='all'?'Overall rank':'Server rank';
  const localTime = demo ? {timeZone:'Europe/Amsterdam'} : {};
  const imageURL = path => path?.startsWith('/library/') ? '/api/img?src='+encodeURIComponent(path) : '';
  const mediaURL = (item,kind) => item?.artRef ? '/api/img?ref='+encodeURIComponent(item.artRef)+'&kind='+kind : imageURL(item?.[kind]);
  const posterURL = item => demo ? demo.assets[item?.title] : mediaURL(item,'thumb');
  const tileURL = item => demo ? posterURL(item) : mediaURL(item,'tile')||posterURL(item);
  const wideURL = item => demo ? demo.backdrops[item?.title] : mediaURL(item,'art');
  const previewURL = item => !demo && account?.tmdbEnabled && item?.artRef ? mediaURL(item,'preview') : wideURL(item);
  const backdropURL = d => wideURL(d?.backdrops?.[0] || (demo ? mostWatched(d) : d?.backdrop));
  const fmt = new Intl.NumberFormat('en-GB',{maximumFractionDigits:1}).format;
  const hours = s => fmt(s < 36000 ? Math.round(s/360)/10 : Math.round(s/3600));
  const percentage = (n,t) => Math.round(100*n/(t||1));
  const pct = (n,t) => percentage(n,t)+'%';
  const many = (n,t) => fmt(n)+' '+t+(n===1?'':'s');
  const esc = text => String(text??'').replace(/[<>"'&]/g,c=>'&#'+c.charCodeAt(0)+';');
  const peak = a => a.indexOf(Math.max(...a));
  const date = (value,opts) => new Date(value).toLocaleDateString('en-GB',opts);
  const day = value => date(value+'T12:00',{weekday:'long',day:'numeric',month:'long'});
  const timestamp = t => date(t*1000,{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',...localTime});
  const months = Array.from({length:12},(_,i)=>date(new Date(2026,i,1),{month:'long'}));
  const weekdays = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
  const times = Array.from({length:24},(_,i)=>String(i).padStart(2,'0')+':00');
  const iconPaths = {
    eye:'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z',
    quiz:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM9 9a3 3 0 1 1 4.5 2.6C12 12.35 12 13 12 14M12 17h.01',
    lock:'M5 10h14a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1ZM8 10V7a4 4 0 0 1 8 0v3M12 14v3',
    external:'M14 4h6v6M20 4l-9 9M9 5H5a1 1 0 0 0-1 1v13a1 1 0 0 0 1 1h13a1 1 0 0 0 1-1v-4',
    link:'M10 13a5 5 0 0 0 7.54.54l3-3A5 5 0 0 0 13.46 3.46l-1.72 1.72M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.08 7.08l1.72-1.72',
    layers:'m12 3 10 5-10 5L2 8l10-5ZM2 12l10 5 10-5M2 16l10 5 10-5',
    map:'M3 4a2 2 0 1 1 4 0 2 2 0 1 1-4 0ZM17 20a2 2 0 1 1 4 0 2 2 0 1 1-4 0ZM7 4h9a4 4 0 0 1 0 8H8a4 4 0 0 0 0 8h9',
    more:'M5 12h.2M12 12h.2M19 12h.2',
    home:'M3 10 12 2l9 8v11h-6v-7H9v7H3Z',
    settings:'M10 2h4l.6 2 1.5.6 1.9-1 2.4 2.4-1 1.9.6 1.5 2 .6v4l-2 .6-.6 1.5 1 1.9-2.4 2.4-1.9-1-1.5.6-.6 2h-4l-.6-2-1.5-.6-1.9 1L3.6 18l1-1.9-.6-1.5-2-.6v-4l2-.6.6-1.5-1-1.9L6 3.6l1.9 1L9.4 4ZM15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0Z',
    close:'M6 6l12 12M6 18 18 6', next:'m9 6 6 6-6 6', prev:'m15 6-6 6 6 6', down:'m6 9 6 6 6-6',
    back:'M20 12H4m7-7-7 7 7 7', up:'M12 20V4m-7 7 7-7 7 7', arrow:'M4 12h16m-7-7 7 7-7 7',
    calendar:'M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2M3 10h18M8 3v4m8-4v4',
    clock:'M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 1 1 19 0ZM12 6.3V12l3.8 2.2',
    trophy:'M6 3h12v5a6 6 0 1 1-12 0ZM6 5H2v1c0 3.5 2 5 5 5m11-6h4v1c0 3.5-2 5-5 5M12 14v4m-4 3h8m-7 0 3-3 3 3',
    shows:'M4 7h16q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V9q0-2 2-2M8 3l4 4 4-4',
    movies:'M3 10h18v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2ZM3 10 2 6q-.2-1 .9-1.2L18 1.7q1.2-.3 1.5.8l1 3.6ZM6.5 4l3.7 4.4m2.8-5.7 3.7 4.2',
    flame:'M12 22c5 0 8-3.4 8-8 0-2.7-1.2-5-3-7 .2 3-1.8 4.3-2.8 4.6C15 7 12.5 3.8 9.5 2c1 5-5.5 7.3-5.5 12 0 4.8 3.2 8 8 8Zm0 0c-4.1-1.3-3-4.7.5-7.5 3.1 3.4 3.2 6.5-.5 7.5Z',
    play:'M5.2 4.6c0-1.5 1.5-2.3 2.8-1.6l12.1 7.4a1.87 1.87 0 0 1 0 3.2L8 21c-1.3.8-2.8-.1-2.8-1.6Z',
    pause:'M5 4h5v16H5zm9 0h5v16h-5z',
    share:'M8.6 10.5 15.5 6.6M8.6 13.5l6.9 3.9M9 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0ZM21 5a3 3 0 1 1-6 0 3 3 0 1 1 6 0ZM21 19a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z',
    download:'M4 15v4q0 2 2 2h12q2 0 2-2v-4M12 3v12m-5-5 5 5 5-5',
    refresh:'M3 11a9 9 0 0 1 16-5l2 2m0-5v5h-5M21 13a9 9 0 0 1-16 5l-2-2m0 5v-5h5',
    user:'M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM4 21a8 7 0 0 1 16 0',
    logout:'M10 3H5a2 2 0 0 0-2 2v14q0 2 2 2h5m5-14 5 5-5 5m5-5H8',
    list:'M8 5h13M8 12h13M8 19h13M3 5h.3M3 12h.3M3 19h.3',
    chart:'M4 20v-6m5 6V7m6 13V4m5 16v-9',
    screen:'M4 3h16q2 0 2 2v11q0 2-2 2H4q-2 0-2-2V5q0-2 2-2M12 18v3m-4 0h8',
    star:'m12 2 3 6.5 7 1-5 5L18.2 22 12 18.4 5.8 22 7 14.5l-5-5 7-1Z',
    twin:'M8 3a3 3 0 1 1 0 6 3 3 0 1 1 0-6ZM1 20v-2a7 6 0 0 1 14 0v2M16 3a3 3 0 0 1 0 6m2 3a6 6 0 0 1 5 6v2',
    check:'M4 12l5 5L20 6'
  };
  function icon(id){
    if(id==='silo') return '<img class="silo-mark" src="/assets/silo-mark.svg" width="9" height="27" alt="">';
    const fill = ['play','pause'].includes(id);
    return `<svg aria-hidden="true" viewBox="0 0 24 24" fill="${fill?'currentColor':'none'}" stroke="${fill?'none':'currentColor'}" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.85"><path d="${iconPaths[id]}"/></svg>`;
  }
  const mark = '<img src="/logo.svg?v=4" alt="">';
  const warmup=message=>window.ReViewWarmup('<div class="brand">'+mark+'Re-View</div>',message);
  const button = (cmd,label,symbol='',style='action',extra='') => `<button type="button" class="${style}" data-cmd="${cmd}" ${extra}>${symbol?icon(symbol):''}${label}</button>`;
  const round = (cmd,label,symbol,style='round',extra='') => button(cmd,'',symbol,style,`aria-label="${esc(label)}" ${extra}`);
  const brand = () => button('home',mark+'Re-View','','brand','aria-label="Re-View home"');
  // Both lists are already ranked by total watch time, including every episode of each show.
  function mostWatched(d){
    const show = d.shows.top[0], movie = d.movies.top[0];
    const top = (show?.seconds||0) > (movie?.seconds||0) ? show : movie;
    return top?.seconds > 0 ? top : null;
  }
  const photo = image => `<div class="photo">${image}</div><div class="shade"></div>`;
  const art = (src = backdropURL(wrapped())) =>
    photo(src?`<img alt="" src="${esc(src)}"${demo && src===demo.backdrops.Severance?' class="focus-right"':''}>`:'');
  const kicker = s => `<div class="kicker">${s}</div>`;
  const big = s => `<h1 class="display">${s}</h1>`;
  const metric = (label,value,detail='',cls='') => `<div class="box ${cls}"><small>${label}</small><strong>${value}</strong>${detail?`<p>${detail}</p>`:''}</div>`;
  function avatar(name,thumb){
    const src = imageURL(thumb) || (/^https:\/\//.test(thumb) ? thumb : '');
    const letter = String(name||'?')[0].toUpperCase();
    const tone = ['#715133','#735274','#395069','#3d6557','#745052','#575187'][letter.charCodeAt(0)%6];
    return `<span class="avatar" aria-hidden="true" style="--tone:${tone}">${esc(letter)}${src?`<img alt="" referrerpolicy="no-referrer" src="${esc(src)}">`:''}</span>`;
  }
  function historyButton(item,overlay=false){
    if(!item?.artRef&&!demo) return '';
    return button('history',overlay?'':'Viewing history','clock',overlay?'open-history':'textlink history-link',
      `data-ref="${esc(item.artRef)}" data-title="${esc(item.title)}" aria-label="Viewing history for ${esc(item.title)}" aria-haspopup="dialog"`);
  }
  function cover(item,rank,passive=false){
    const src = posterURL(item);
    const title = item.title || 'Untitled';
    const hue = [...title].reduce((n,c)=>n+c.charCodeAt(0),0)%360;
    return `<span class="cover"><span class="fallback" aria-hidden="true" style="--hue:${hue}">${esc(title)}</span>${src?`<img src="${esc(src)}" alt="" loading="lazy">`:''}${rank?`<span class="number">${rank}</span>`:''}${passive?'':historyButton(item,true)}</span>`;
  }
  function tabs(cmd,options,current,label,icons=false){
    return `<div class="tabs ${cmd}" role="group" aria-label="${label}">${Object.entries(options).map(([v,name])=>button(cmd,name,icons?v:'','',`data-value="${v}" aria-pressed="${String(v)===String(current)}"`)).join('')}</div>`;
  }
  function dataYears(){
    const bandwidth=(demo?demo.data:payload)?.bandwidth;
    const years=new Set(account.years);
    for(const row of bandwidth?.years||[]) years.add(row.year);
    if(state.dataYear) years.add(state.dataYear);
    return [...years].filter(y=>Number.isInteger(y)&&y>=2000&&y<=account.years[0]).sort((a,b)=>b-a);
  }
  function header(){
    const nav = Object.entries(pages).filter(([id])=>id!=='admin'||admin()).map(([id,[name,symbol]])=>{
      return button(id,name,symbol,'',id===(['compare','archive'].includes(state.page)?'home':state.page)?'aria-current="page"':'');
    }).join('');
    const data=state.page==='data';
    const options=data?(hasSilo()?dataYears():[null,...dataYears()]):account.years;
    const selected=data?state.dataYear:state.year;
    const year = `<label class="year">${icon('calendar')}<select aria-label="Year">${options.map(y=>`<option value="${y??''}"${y===selected?' selected':''}>${y??'All time'}</option>`).join('')}</select>${icon('down')}</label>`;
    return `<header class="mast">${brand()}<nav aria-label="Main">${nav}</nav>
      <div class="row tools">${state.page==='settings'?'':(servers?.scopePicker()||'')+(['compare','archive'].includes(state.page)?'':year)}
        <div class="account">
          ${button('account',avatar(me().name,me().thumb)+icon('down'),'','row',`aria-label="${esc(me().name)} account" aria-expanded="false"`)}
          <div class="popover" hidden><div class="identity"><b>${esc(me().name)}</b><small>${serverName()} · ${admin()?'Admin':'Viewer'}</small></div>
          ${button('archive','Re-View archive','layers','')}
          ${!demo&&account.settingsToken?button('settings','Account settings','settings',''):''}
          ${accountAction('')}${demo?button('profiles','Switch demo viewer','user',''):''}${button('logout','Sign out','logout','')}</div>
        </div>
      </div></header>`;
  }
  const footer = () => `<footer class="footer pad"><div><small>${serverName()}${demo?' · Demo data':''}</small>
    ${account.tmdbEnabled?`<section class="credits" aria-label="Artwork credits">
      <a href="https://www.themoviedb.org" rel="noreferrer" target="_blank"><img src="/assets/tmdb.svg" alt="TMDB"></a>
      <small>This product uses the TMDB API but is not endorsed or certified by TMDB.</small></section>`:''}</div>
    <div class="cluster">${button('top','Back to top','up','textlink')}${button('logout','Sign out','logout','textlink')}</div></footer>`;
  function stats(list){
    const compact = {'Hours watched':'Hours','Day streak':'Streak','Server rank':'Rank','Overall rank':'Rank'};
    return `<div class="stats" style="--n:${list.length}">${list.map(([symbol,n,label])=>`<div class="stat">${icon(symbol)}<div><b data-number="${n}">${n}</b><small class="wide-label">${label}</small><small class="short-label">${compact[label]||label}</small></div></div>`).join('')}</div>`;
  }
  function bars(title,data,names,format=s=>hours(s)+' h',yearFilter=false){
    const selected=yearFilter && state.dataYear!=null;
    const initial=selected?names.indexOf(state.dataYear):peak(data);
    const high=Math.max(...data,1);
    const label = i => names===times ? (i%6===0?names[i].slice(0,2):'') : names===months?names[i][0]+'<span class="month-rest">'+names[i].slice(1,3)+'</span>':String(names[i]).slice(0,4);
    const read = i => esc(names[i])+' · '+format(data[i]);
    return `<div class="chartbox"><h3>${title}</h3><div class="chart" role="group" aria-label="${esc(title)}">${data.map((v,i)=>
      `<button class="bar${i===initial?' active':''}" data-cmd="bar"${yearFilter?` data-value="${names[i]}"`:''} aria-label="${read(i)}" aria-pressed="${selected&&i===initial}"><i style="--h:${(v/high*81).toFixed(2)}%"></i><small>${label(i)}</small></button>`).join('')}</div>
      <span class="readout" aria-live="polite">${initial>=0?read(initial):selected?state.dataYear+' · No data':''}</span></div>`;
  }
  function personality(d){
    const profile=d.highlights?.personality;
    if(profile) return [[true,profile.name,profile.reason]];
    const list = [
      [peak(d.hours)<5,'The Night Owl','Your prime time begins when everyone else is asleep.'],
      [d.binge?.seconds>=28800,'The Binge Machine','“One more episode” sounds a lot like a plan for the whole evening.'],
      [d.shows.count<=3&&d.shows.plays>=40,'The Loyalist','You found your favourites and stuck with them.'],
      [d.movies.seconds>=.6*(d.totalSeconds||1),'The Cinephile','You prefer a story that wraps up before bedtime. Usually.'],
      [d.streak>=21,'The Daily Ritualist','Your watch queue has a permanent place in your daily routine.'],
      [(d.weekdays[0]+d.weekdays[6])>=.45*(d.totalSeconds||1),'The Weekend Warrior','Friday night is the start of your very own film festival.'],
      [d.shows.count>=15,'The Channel Surfer','You gave plenty of pilots a chance this year.'],
      [d.abandoned>=5,'The Harsh Critic','A movie has half its runtime to win you over.']
    ].filter(x=>x[0]);
    return list.length?list:[[true,'The Casual Connoisseur','A little of everything, with time left for life off screen.']];
  }
  function summary(d){
    const lines = [
      ['Viewer personality',personality(d)[0][1]],['Top show',d.shows.top[0]?.title],['Top movie',d.movies.top[0]?.title],
      ['Taste twin',d.twin?.name],['Peak hour',times[peak(d.hours)]],['Favourite device',d.platforms[0]?.title]
    ];
    return `<dl class="summary-lines">${lines.filter(x=>x[1]).map(([label,v])=>`<div><dt>${label}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>`;
  }
  const introActions = () => `<div class="cluster cuts">${button('play','Play Re-View','play','action primary','aria-label="Play Re-View · Full recap"')}${button('cut','60s cut','movies','action short-cut','aria-label="The Director’s Cut · 60-second highlights"')}${button('card','Share card','share')}</div>`;
  // Sample the rendered poster locally. Neutral or unavailable art keeps the gold accent.
  function posterAccent(img){
    const canvas=document.createElement('canvas');
    canvas.width=16;canvas.height=24;
    const ctx=canvas.getContext('2d');
    if(!ctx) return;
    ctx.drawImage(img,0,0,16,24);
    const pixels=ctx.getImageData(0,0,16,24).data;
    const hues=Array(24).fill(0);
    for(let i=0;i<pixels.length;i+=4){
      const r=pixels[i], g=pixels[i+1], b=pixels[i+2];
      const high=Math.max(r,g,b), chroma=high-Math.min(r,g,b);
      if(chroma<24 || high<54 || pixels[i+3]<128) continue;
      const hue=high===r?(g-b)/chroma:high===g?2+(b-r)/chroma:4+(r-g)/chroma;
      hues[(Math.round(hue*4)+24)%24]+=chroma;
    }
    const peak=Math.max(...hues);
    if(peak>0) img.closest('.jacket').style.setProperty('--jacket',`hsl(${hues.indexOf(peak)*15} 79% 71%)`);
  }
  function topTitles(d){
    const category=d[state.media], tv=state.media==='shows';
    return `<div class="posters">${category.top.map((item,i)=>{
      const percent=pct(item.seconds,category.seconds);
      const plays=many(item.plays,tv?'episode':'play');
      return `<div class="jacket">
        <button data-cmd="poster" class="poster" data-value="${i}" style="animation-delay:${i*40}ms">
          ${cover(item,i+1,true)}<span class="title">${esc(item.title)}</span>
          <span class="jacket-line" aria-label="${percent} of your ${tv?'TV':'movie'} watch time"><i style="width:${percent}"></i></span>
          <small>${plays} · ${hours(item.seconds)} h</small>
        </button>
        ${round('peek','Quick view for '+item.title,'more','peek',`data-value="${i}" aria-expanded="false"`)}
      </div>`
    }).join('')}</div>`;
  }
  function dismissPeek(refocus=false){
    const active=$('.peek[aria-expanded=true]');
    $('.quick')?.remove(); openPeek=-1;
    if(active){active.setAttribute('aria-expanded','false');if(refocus)active.focus({preventScroll:true})}
  }
  function quickView(btn,i){
    const close=openPeek===i;
    dismissPeek();
    if(close) return;
    const cat=wrapped()[state.media], item=cat.top[i], tv=state.media==='shows';
    const parent=btn.closest('.jacket');
    const rect=parent.getBoundingClientRect(), scope=root.getBoundingClientRect();
    const left=Math.max(scope.left+10-rect.left,Math.min(rect.width/2-145,scope.right-rect.left-300));
    const share=pct(item.seconds,cat.seconds);
    const label='Quick view for '+item.title;
    openPeek=i;
    btn.setAttribute('aria-expanded','true');
    parent.insertAdjacentHTML('beforeend',`<aside class="quick" aria-label="${esc(label)}" style="left:${left}px">
      <div class="between"><b>#${i+1} ${tv?'TV show':'Movie'} · ${state.year}</b>${round('unpeek','Close quick view','close','peek-close')}</div>
      <h3>${esc(item.title)}</h3><span>${many(item.plays,tv?'episode':'play')} · ${bingeTime(item.seconds)}</span>
      <span class="jacket-line"><i style="width:${share}"></i></span>
      <p>${share} of your ${tv?'TV':'movie'} watch time</p>${servers?.splitLabels(item.split)||''}
      ${button('poster','View details','arrow','action minor',`data-value="${i}"`)}
    </aside>`);
    parent.querySelector('.quick').scrollIntoView({block:'nearest',behavior:'instant'});
  }
  const headline = () => `<h1 class="display">Your year<br><span class="gold">${state.scope==='all'?'in streaming.':state.scope==='silo'?'on Silo.':'on Plex.'}</span></h1>`;
  // The static preview and older servers only have ranked lists and a single backdrop.
  function features(d){
    if(d.backdrops) return d.backdrops.map(item=>({plays:d[item.kind].top[0]?.plays,...item}));
    return ['movies','shows'].map(kind=>{
      const top=d[kind].top[0];
      return top?.seconds>0 && {kind,...top,art:top===mostWatched(d)?d.backdrop?.art:null};
    }).filter(Boolean).sort((a,b)=>b.seconds-a.seconds);
  }
  const mediaLabel = kind => kind==='shows'?'TV show':'movie';
  // Avoid requesting a missing logo again every time the spotlight rotates.
  const missingLogos=new Set();
  function lettering(item){
    if(demo?.lettering) return demo.lettering(item.title,esc);
    const logo=account?.tmdbEnabled && item.artRef ? mediaURL(item,'logo') : '';
    return `<span class="wordmark">${esc(item.title)}</span>${logo&&!missingLogos.has(logo)?`<img class="title-logo" alt="" src="${esc(logo)}">`:''}`;
  }
  const featureLabel = item => `<span class="highlight-name">${lettering(item)}</span>
    <span class="byline">${icon(item.kind)}<b>Most watched ${mediaLabel(item.kind)}</b><span>${hours(item.seconds)} h</span><span>${many(item.plays,item.kind==='shows'?'episode':'play')}</span>${icon('next')}</span>`;
  function backdropImage(item,loading='fetchpriority="high"'){
    const wide=wideURL(item), poster=posterURL(item);
    if(!wide && !poster) return '';
    const cls=!wide?'poster-wash':demo && wide===demo.backdrops.Severance?'focus-right':'';
    return `<img alt="" class="${cls}" src="${esc(wide||poster)}" ${wide&&poster?'data-poster="'+esc(poster)+'"':''} ${loading}>`;
  }
  function featureStrip(items){
    if(items.length<2) return '';
    return `<div class="reel" role="group" aria-label="Homepage backdrops">
      ${items.map(item=>button('backdrop','','','shot',
        `data-value="${item.kind}" aria-pressed="${item.kind===state.feature}" aria-label="Show ${mediaLabel(item.kind)} backdrop for ${esc(item.title)}"`)).join('')}
      ${round('switchfeature','Previous backdrop','prev')}
      ${round('rotate',state.rotate?'Pause backdrop rotation':'Resume backdrop rotation',state.rotate?'pause':'play')}
      ${round('switchfeature','Next backdrop','next')}
    </div>`;
  }
  let featureTimer;
  function stopRotation(){
    if(featureTimer) clearTimeout(featureTimer);
    featureTimer=undefined;
  }
  function scheduleRotation(){
    stopRotation();
    const reel=$('.reel');
    if(!reel || reel.hidden || !state.rotate || document.hidden || !theme.animated || $('.link-prompt[open]')) return;
    featureTimer=setTimeout(()=>{
      if(!reel.isConnected) return;
      const next=$('.shot[aria-pressed=false]');
      const img=next && $(`[data-scene-art="${next.dataset.value}"] img`);
      if(img?.naturalWidth && !$('[data-cmd=feature]:focus')) selectFeature(next.dataset.value);
      else scheduleRotation();
    },8000);
  }
  function selectFeature(kind){
    const item=features(wrapped()).find(x=>x.kind===kind);
    const caption=$('[data-cmd=feature]');
    if(!item || !caption) return;
    state.feature=kind;
    for(const layer of root.querySelectorAll('[data-scene-art]')) layer.classList.toggle('current',layer.dataset.sceneArt===kind);
    for(const shot of root.querySelectorAll('.shot')) shot.setAttribute('aria-pressed',String(shot.dataset.value===kind));
    caption.dataset.value=kind;
    caption.dataset.caption=item.title;
    caption.setAttribute('aria-label',featureTitle(item));
    caption.innerHTML=featureLabel(item);
    setMood($('.hero'),wrapped(),item);
    window.ReViewProjector?.refresh(root);
    scheduleRotation();
  }
  function setRotation(on){
    state.rotate=on;
    const toggle=$('[data-cmd=rotate]');
    if(!toggle) return;
    toggle.innerHTML=icon(on?'pause':'play');
    toggle.setAttribute('aria-label',on?'Pause backdrop rotation':'Resume backdrop rotation');
    $('[data-cmd=feature]').setAttribute('aria-live',on?'off':'polite');
    scheduleRotation();
  }
  const featureTitle = item=>'Most watched '+mediaLabel(item.kind)+' · '+item.title+' · '+hours(item.seconds)+' hours · '+many(item.plays,item.kind==='shows'?'episode':'play')+'. View details';
  function home(d){
    const who = esc(d.user.name);
    const ranked = features(d);
    const available = ranked.filter(x=>wideURL(x)||posterURL(x));
    const items = available.length ? available : ranked.slice(0,1);
    const top = items.find(x=>x.kind===state.feature) || items[0];
    state.feature=top?.kind||'';
    const spotlight = top ? `<button type="button" class="title-art" data-cmd="feature" data-value="${top.kind}" data-caption="${esc(top.title)}" aria-label="${esc(featureTitle(top))}" aria-live="${state.rotate?'off':'polite'}">${featureLabel(top)}</button>` : '';
    const controls = featureStrip(items);
    const photos = items.map(item=>`<div data-scene-art="${item.kind}" class="${item===top?'current':''}">${backdropImage(item,item===top?'fetchpriority="high"':'fetchpriority="low"')}</div>`).join('');
    const latest = demo ? account.years.find(y=>demo.years[y].stories[state.viewer].plays) : account.years.find(y=>y!==d.year);
    const empty = servers&&state.scope!=='all'
      ? big('No plays<br>on '+serverName())+`<p>${who} has no activity here in ${d.year}.</p>${button('scope','Show all servers','layers','action primary','data-value="all"')}`
      : big('No plays<br>in '+d.year)+`<p>Looks like the couch had a year off.</p>${latest?button('latest','View '+latest,'calendar','action primary',`data-value="${latest}"`):demo?button('profiles','Switch demo viewer','user','action primary'):''}`;
    const intro = d.plays ? headline()+spotlight+playback.controls(d) : empty;
    const status=state.accountNotice&&account.linked?`<div class="link-result welcome" role="status">
      <i aria-hidden="true">${icon('play')}${icon('screen')}</i><div><b>Welcome, ${who}!</b><small>${state.accountNotice}</small></div></div>`:
      state.accountNotice?`<div class="link-result row" role="status">${icon('check')}${state.accountNotice}</div>`:'';
    const notice=status+(offerSilo()?`<div class="home-silo">
      ${button('home-silo','Sign in with Silo','silo','textlink')}
      <span>${account.linked?'Refresh your Silo library access.':'Combine your Plex and Silo history.'}</span>
    </div>`:'');
    if(playback.locked(d)) return playback.premiere(d,notice);
    const heading = `<div class="intro"><div class="intro-credits">${kicker(who+'’s '+d.year+' Re-View')}
      ${d.plays&&!d.playback?.finished?playback.spoilerControl(false):''}</div>${intro}${notice}</div>${controls}`;
    const guide=window.ReViewWatchpath?.(d.watchpath,{esc,icon,cover})||'';
    const shortcut=(cmd,name,desc,glyph)=>button(cmd,`<span><b>${name}</b><small>${desc}</small></span>${icon('next')}`,glyph,'feature-link');
    const links=`<div class="feature-links">
      ${account.years.length>1?shortcut('compare','Then vs now','Compare your viewing habits across two years.','chart'):''}
      ${shortcut('archive','Re-View archive','Revisit your collection of yearly recaps.','layers')}
      ${d.plays?shortcut('credits','The closing credits','Roll the credits on your '+d.year+' favourites.','movies')+
        shortcut('after','After the credits','Find your next watch based on this year’s favourites.','star'):''}</div>`;
    const memories=`<div data-anniversary>${studio.anniversary(d.memories)}</div>`;
    if(!d.plays) return `<section class="hero pad login">${photo(photos)}${heading}</section>
      <div class="pad">${memories}${links}${guide}${reel.updates(d.updated)}</div>`;
    const strip = stats([['clock',hours(d.totalSeconds),'Hours watched'],['movies',fmt(d.movies.plays),'Movies'],['shows',fmt(d.shows.plays),'Episodes'],['flame',d.streak,'Day streak'],['trophy','#'+d.server.rank,rankLabel()]]);
    const choices = Object.fromEntries([['shows','TV shows'],['movies','Movies']].filter(([k])=>d[k].top.length));
    if(!d[state.media].top.length) state.media = d.shows.top.length?'shows':'movies';
    const shelf = !d[state.media].top.length ? '' : `<section class="shelf"><div class="between"><h2>Your top 5</h2>${Object.keys(choices).length>1?tabs('media',choices,state.media,'Top titles',true):''}</div>${topTitles(d)}</section>`;
    const chapter = (ico,title,caption,html) => `<details><summary class="row"><span class="gold">${icon(ico)}</span><span class="stretch headline">${title}</span><small>${caption}</small>${icon('down')}</summary><div class="details">${html}</div></details>`;
    const p = d.previous, device = d.platforms[0], twin = d.twin, traits = personality(d);
    const compare = p ? metric('Watch time in '+p.year,hours(p.totalSeconds)+' h',many(p.plays,'play')+(p.samePeriod?' · 1 Jan – '+esc(p.until):''))+
      metric('Watch time in '+d.year,hours(d.totalSeconds)+' h',many(d.plays,'play')+' · '+change(d)+' vs '+p.year) : '';
    return `<section class="hero pad">${photo(photos)}${mood(d,top)}
      <div class="hero-heading">${heading}</div>
      <div class="hero-summary">${strip}${servers?.sourceRow(d)||''}</div>
    </section><div class="pad">${chapterShelf(d)}${shelf}
      ${memories}${links}
      ${collection.fingerprint(d)}
      ${collection.achievements(d,state.award)}
      ${guide}
      <section class="lower"><h2>Explore your year</h2><div class="chapterlist">
        ${chapter('chart','Viewing habits',many(d.activeDays,'active day'),`<div class="grid2">${bars('By hour',d.hours,times)}${bars('By month',d.months,months)}${compare}${metric('Time watched',(d.totalSeconds/86400).toFixed(1)+' days',many(d.plays,'play')+' · '+many(d.shows.count,'TV show'))}${metric('Favourite day',weekdays[peak(d.weekdays)],'Peak hour at '+times[peak(d.hours)]+', busiest month in '+months[peak(d.months)])}</div>`)}
        ${chapter('flame','Memorable days',hours(d.binge.seconds)+' h in one day',`<div class="grid2">${metric('Biggest binge',hours(d.binge.seconds)+' hours',day(d.binge.day)+' · '+esc(d.binge.top?.title))}${metric('Longest streak',many(d.streak,'day'),'Ending '+day(d.streakEnd))}${bookends(d)}</div>`)}
        ${chapter('screen','Devices & playback',esc(device?.title),`<div class="grid3">${d.platforms.map(t=>metric(esc(t.title),pct(t.seconds,d.totalSeconds),hours(t.seconds)+' h · '+many(t.plays,'play'))).join('')}${metric('Transcodes',pct(d.transcodes,d.plays),many(d.transcodes,'play')+' converted by the server')}${d.abandoned?metric('The graveyard',many(d.abandoned,'movie'),'Stopped before halfway') : ''}</div>`)}
        ${chapter('twin','Your server',twin?esc(twin.name)+' · '+twin.match+'% match':serverName(),`<div class="grid2">${metric('Rank on '+serverName(),'#'+d.server.rank+' of '+d.server.users,share(d)+' of total watch time')}${twin?`<div class="box shared-preview"><div><small>Taste twin</small><strong>${esc(twin.name)} · ${twin.match}%</strong><p>${esc(twin.shared.join(' · '))}</p></div>${sharedPosters(twin)}</div>`:''}</div><div class="space">${button('leaderboard','See leaderboard','trophy')}</div>`)}
        ${chapter('star','Viewer personality',traits[0][1],`<div class="grid2">${traits.map(([,name,line])=>metric(d.year,name,line,'persona')).join('')}</div>`)}
        ${chapter('list','Your summary',many(d.plays,'play'),summary(d)+'<div class="space">'+introActions()+'</div>')}
      </div></section>${reel.updates(d.updated)}</div>`;
  }
  const share = d => (100*d.totalSeconds/(d.server.seconds||1)).toFixed(1)+'%';
  const change = d => {
    if(!d.previous.totalSeconds) return 'New';
    const n = Math.round((d.totalSeconds/d.previous.totalSeconds-1)*100);
    return (n>=0?'+':'')+n+'%';
  };
  // Demo play labels include the episode code. Keep it separate from the series artwork key.
  function playInfo(play){
    const episode = /\s+-\s+(S\d+E\d+)$/i.exec(play.title);
    return {title:episode?play.title.slice(0,episode.index):play.title,episode:episode?.[1],thumb:play.thumb,artRef:play.artRef};
  }
  function playCard(label,play){
    const item = playInfo(play);
    return `<article class="box play-card">
      ${cover(item)}
      <div class="play-copy">
        <small>${label}</small>
        <strong>${esc(item.title)}</strong>
        ${item.episode?`<span class="episode">${esc(item.episode)}</span>`:''}
        <time datetime="${new Date(play.at*1000).toISOString()}">${timestamp(play.at)}</time>
      </div>
    </article>`;
  }
  const bookends = d => playCard('First play',d.first)+playCard('Most recent play',d.last);
  const sharedItem = (twin,i) => ({title:twin.shared[i],thumb:twin.sharedThumbs?.[i],artRef:twin.sharedRefs?.[i]});
  function sharedPosters(twin){
    return `<div class="shared-posters">${twin.shared.map((_,i)=>cover(sharedItem(twin,i))).join('')}</div>`;
  }
  function twinScene(twin){
    const name=esc(twin.name);
    const titles=esc(new Intl.ListFormat('en').format(twin.shared.map(t=>t||'Untitled')));
    return `<div class="twin-scene"><div class="copy">
      ${kicker('Taste twin')}${big(name+' <span class="gold">'+twin.match+'%</span>')}
      <p>You both kept coming back to ${titles}.</p>
      <span class="aside">Movie night at ${name}’s place?</span>
    </div>${sharedPosters(twin)}</div>`;
  }

  function list(items,render,empty='No plays recorded for this year.'){
    return items.length ? `<ol class="list">${items.map(render).join('')}</ol>` : `<div class="empty">${empty}</div>`;
  }
  const rank = i => `<span class="rank">${i+1}</span>`;
  const desc = (name,sub='') => `<div class="stretch"><span class="label">${esc(name)}</span>${sub?`<small>${esc(sub)}</small>`:''}</div>`;
  const labelValue = v => `<span class="metric">${v}</span>`;
  function titleList(top,kind,viewers=false){
    return list(top,(t,i)=>`<li>${rank(i)}${cover(t)}${desc(t.title,(viewers?many(t.viewers,'viewer')+' · ':'')+many(t.plays,kind==='shows'?'episode':'play'))}${labelValue(hours(t.seconds)+' h')}</li>`);
  }
  const pageHead = (title,context,actions='') => `<div class="between"><div>${kicker(context)}${big(title)}</div>${actions}</div>`;
  function leaderboard(board){
    let content;
    if(state.board==='movies'||state.board==='shows'){
      content = titleList(board[state.board],state.board,true);
    }else{
      const shame = state.board==='shame';
      const viewers = shame?board.viewers.filter(v=>v.plays>=5).sort((a,b)=>b.transcodes/b.plays-a.transcodes/a.plays):board.viewers;
      content = shame?'<p class="note">How often the server converted video for a device. Ranked by percentage, with at least five plays.</p>':'';
      content += list(viewers,(v,i)=>{
        const mine = v.id===state.viewer;
        if(servers&&!shame&&v.split) return servers.rankedViewer(v,i,mine,viewers[0].seconds);
        const sub = shame?fmt(v.transcodes)+' of '+many(v.plays,'play')+' transcoded':
          [v.topShow&&'Top show · '+v.topShow,v.topMovie&&'Top movie · '+v.topMovie].filter(Boolean).join('   /   ')||many(v.plays,'play');
        return `<li class="${mine?'current':''}">${rank(i)}${avatar(v.name,v.thumb)}${desc(v.name+(mine?' (you)':''),sub)}${labelValue(shame?pct(v.transcodes,v.plays):hours(v.seconds)+' h')}</li>`;
      },shame?'No viewers with at least five plays.':'No viewers this year.');
    }
    const note=servers&&state.board==='viewers'?servers.scoreNote(board):'';
    return `<div class="route">${pageHead('Leaderboard',serverName()+' · '+state.year)}${tabs('board',boardTabs,state.board,'Ranking') }${note}${content}</div>`;
  }
  function adminPage(a){
    const active = a.activeUsers ?? a.viewers.filter(v=>v.plays).length;
    return `<div class="route">
      ${pageHead('Server overview',serverName()+' · Admin',button('refresh','Refresh data','refresh','action minor'))}
      <div class="refresh-status" role="status"></div>
      ${encore.admin(a.prices)}
      ${stats([['clock',hours(a.seconds),'Hours streamed'],['play',fmt(a.plays),'Plays'],['twin',active+'/'+a.totalUsers,'Active viewers'],['user',active?hours(a.seconds/active):'0','Hours per viewer']])}
      <h2>Watch time by month</h2>${bars('Hours streamed',a.months,months)}
      <h2>Devices</h2>${list(a.platforms,(t,i)=>`<li>${rank(i)}<span class="device">${icon('screen')}</span>${desc(t.title,many(t.plays,'play'))}${labelValue(hours(t.seconds)+' h')}</li>`)}
      <p class="note">${servers?'Viewing':'Tautulli'} history is cached for 10 minutes. ${demo?'Refresh reloads the sample data in this preview.':'Refresh to get the latest viewing activity.'}</p></div>`;
  }
  const units = ['MB','GB','TB','PB'];
  const unitHelp = [
    '1,000 megabytes (MB) make 1 gigabyte (GB).',
    '1 gigabyte (GB) is 1,000 megabytes (MB).',
    '1 terabyte (TB) is 1,000 gigabytes (GB).',
    '1 petabyte (PB) is 1,000 terabytes (TB).',
  ];
  const volume = (b,u) => (b/1e6/1000**u).toLocaleString('en-GB',{maximumSignificantDigits:4});
  const readable = b => {const u=Math.max(0,units.findLastIndex((_,i)=>b>=1e6*1000**i));return volume(b,u)+' '+units[u]};
  const factNumber = v => Number(v).toLocaleString('en-GB',v>=100?{maximumFractionDigits:0}:{maximumSignificantDigits:3});
  const record = ([value,text]) => `<div class="box record"><strong>${value}</strong><p>${text}</p></div>`;
  function dataPage(source){
    if(hasSilo()) return window.ReViewTraffic(source,{state,stats,pageHead,button,tabs,units,unitHelp,volume,fmt,hours,icon,bars,dataFacts,esc,months});
    const {bandwidth:b,bandwidthError}=source;
    const year=state.dataYear, n=factNumber;
    const years=[...(b?.years||[])].reverse();
    const period=year?years.find(y=>y.year===year):b;
    const size=period?.bytes;
    const inUnits=v=>volume(v,state.unit)+' '+units[state.unit];
    const since=b?.since?' since '+date(b.since*1000,{month:'long',year:'numeric',...localTime}):'';
    const empty=year?'No remote streaming data available for '+year+'.':'No remote streams recorded yet.';
    const problem=bandwidthError&&!admin()?'Plex streaming totals are unavailable for this server.':bandwidthError;
    const total=size!=null && (year||size)?`<div class="datahead"><p>Data streamed remotely by everyone${year?' in '+year:since}</p>
        <div class="between"><strong aria-live="polite">${volume(size,state.unit)} <span>${units[state.unit]}</span></strong>
        ${tabs('unit',units,state.unit,'Data unit')}</div>
        <p class="unit-help">${unitHelp[state.unit]}</p></div>`:
      `<p class="note">${esc(problem||empty)}</p>`;
    let breakdown='';
    if(b?.bytes && years.length){
      const max=Math.max(...years.map(y=>y.bytes));
      const comparison=year?'':list(years,y=>`<li class="year-row"><button data-cmd="data-year" data-value="${y.year}">
        <span class="stretch"><span class="label">${y.year}${y.bytes===max?' · Busiest':''}</span><small>About ${n(y.bytes/4.7e9)} DVDs’ worth</small></span>
        ${labelValue(inUnits(y.bytes))}${icon('next')}</button></li>`);
      breakdown=`<div class="between year-heading"><h2>Remote streams by year</h2>
        ${year?button('data-year','All time','back','textlink','data-value=""'):''}</div>
        <p class="data-caption">Taller bars mean more data. That can happen when people watch for longer or choose higher video quality.</p>
        ${bars('Choose a year to update the whole page',years.map(y=>y.bytes),years.map(y=>y.year),inUnits,true)}
        ${!year?comparison:period?.months?.length===12&&size?bars('Monthly breakdown · '+year,period.months,months,inUnits):''}`;
    }
    return `<div class="route data-page">${pageHead('Data streamed',serverName()+' · '+(year||'All time'))}
      <p class="data-intro">The <b>server</b> is the computer running Plex. When it sends video over the internet, that’s a <b>remote stream</b>. If a friend runs Plex, watching on your own Wi-Fi counts too.</p>
      ${total}${breakdown}${dataFacts(size,year,inUnits)}
      <section class="server-records" aria-live="polite">${serverRecords(source)}</section></div>`;
  }
  function dataFacts(size,year,inUnits){
    if(!size) return '';
    const n=factNumber;
    const floppies = size/1.44e6, songs = size/4e6;
    const facts = [
      [n(floppies),`floppy disks. Stacked up that's ${n(floppies*3.3e-6)} km of plastic.`],
      [n(size/4.7e9),'DVDs. Your shelves are relieved this was streamed.'],
      [n(size/25e9),'Blu-ray discs, if you prefer your nostalgia in HD.'],
      [n(size*8/56000/31557600),'years to download it all over a 56k dial-up modem. Beeeeep-krrrrr.'],
      [n(size/128e9),'phones with 128 GB, filled to the brim. "Storage almost full."'],
      [n(songs*3.5/525600),`years of non-stop music, at about 4 MB per song (${n(songs)} songs).`],
      [n(size/4e9),'full-HD movies at roughly 4 GB each. Popcorn not included.'],
      [n(size/1.5e9),'months of a typical 1.5 GB-a-month phone plan. Your ISP sends its regards.']
    ];
    return `<h2>Fun facts${year?' · '+year:''}</h2><p>Here’s what ${inUnits(size)} looks like in everyday terms. Each comparison is an estimate.</p>
      <div class="grid4 space">${facts.map(record).join('')}</div>`;
  }
  function serverRecords(source){
    const year=state.dataYear, n=factNumber;
    const title=`<h2>Server records${year?' · '+year:''}</h2>`;
    if(source.loadingRecords) return title+'<p class="note">Loading server records…</p>';
    // Older servers only return lifetime records. Never label those as a single year.
    const r=demo && year?demo.recordsByYear?.[year]:(source.year??null)===year?source.records:null;
    const period=year?' in '+year:' all-time';
    const hasData=year?source.bandwidth?.years?.some(y=>y.year===year&&y.bytes>0):source.bandwidth?.bytes;
    const playText=r?.totalPlays===0
      ? 'plays recorded'+period+'.'+(hasData?' Data totals and play counts can start on different dates.':'')
      : (r?.totalPlays===1?'play':'plays')+period+'. Watching the same movie twice counts as two plays.';
    const records = [
      r?.longest && [hours(r.longest.seconds)+' h',`In the longest session, ${esc(r.longest.name)} watched ${esc(r.longest.title)} in one go${r.longest.at?' ('+timestamp(r.longest.at)+')':''}. Hydrate, please.`],
      r?.peak && [fmt(r.peak.streams),`${Number(r.peak.streams)===1?'stream':'streams'} playing at once on ${day(r.peak.date)}. The server’s busiest moment.`],
      r?.totalPlays!=null && [n(r.totalPlays),playText],
      r?.added && [n(r.added.movies),`new movies added in ${esc(r.added.year)}, plus ${n(r.added.shows)} new shows and ${n(r.added.episodes)} new episodes. The library keeps growing.`]
    ].filter(Boolean);
    const scope=r?.longest||r?.peak||r?.totalPlays!=null
      ? '<p class="data-caption">These records include everyone, even people watching on the same home network as the Plex server.</p>':'';
    return title+scope+(records.length?`<div class="grid2">${records.map(record).join('')}</div>`:
      `<p class="note">Server records unavailable${year?' for '+year:''}.</p>`);
  }
  const loginShell = (content,extra='',actions='') => `<div class="mast signin">
      <div class="brand">${mark}Re-View</div>
      <div class="row">${actions}${round('motion','Artwork motion',motion?'pause':'play','round',`aria-pressed="${motion}"`)}</div>
    </div>
    <section class="hero pad login film-opening">
      <div class="photo"><div class="film-strip" data-motion="film">
        <img src="assets/year-in-film-2026.jpg" alt="" fetchpriority="high">
      </div></div><div class="shade"></div>
      <div class="intro ${extra}">${content}</div>
    </section>`;
  function showOpening(markup){
    root.innerHTML=markup;
    syncMotion();
    top();
  }
  // Until the switch is touched, the server uses the verified viewer’s
  // saved choice. No previous viewer’s preference is kept on the device.
  let loginSpoilers;
  const loginHint=()=>loginSpoilers===undefined?'Returning viewers keep their saved setting.':
    loginSpoilers?'Spoiler-free mode will be saved to your account.':'Your results will appear as soon as you sign in.';
  function signedOut(error=''){
    const silo=!demo&&live.siloEnabled;
    const trailer=button('trailer','Watch trailer','play','action watch-trailer','aria-haspopup="dialog"');
    return loginShell(`${kicker('Your year in streaming')}${big('Your<br><span class="gold">Re-View</span>')}
      <p>Relive your favourite shows, movie nights and “just one more” episodes.</p>
      <div class="cluster providers">${button(demo?'profiles':'login','Sign in with Plex','play','action primary')}
        ${silo?button('silo-start','Sign in with Silo','silo','action silo-provider'):''}</div>
      <div class="signin-choice">
        <button type="button" class="signin-switch" data-cmd="login-spoilers" role="switch"
          aria-checked="${loginSpoilers!==false}" aria-describedby="spoiler-help">
          <i aria-hidden="true"></i>Spoiler-free mode
        </button>
        <small id="spoiler-help">Hide stats and highlights until the final chapter.
          <span aria-live="polite">${loginHint()}</span></small>
      </div>
      ${demo?'<small>Demo only · Choose a sample viewer</small>':''}${error?`<small role="alert">${esc(error)}</small>`:''}`,'',trailer);
  }
  function watchTrailer(trigger){
    // Choose once on opening so rotating the device never restarts the film.
    const portrait=matchMedia('(orientation: portrait)').matches;
    const src=portrait?'/trailers/re-view-mobile.mp4':'/trailers/re-view.mp4';
    if(!window.HTMLDialogElement) return location.assign(src);
    const dialog=document.createElement('dialog');
    dialog.className=portrait?'trailer vertical':'trailer';
    dialog.setAttribute('aria-labelledby','trailer-title');
    dialog.innerHTML=`<div class="row"><b id="trailer-title">Re-View trailer</b>
        ${round('dismiss-trailer','Close trailer','close','round','autofocus')}</div>
      <video aria-label="Re-View trailer" controls playsinline muted></video>
      <p role="alert" hidden>Couldn’t play the trailer. <a href="${src}" download>Download the MP4</a></p>`;
    const video=dialog.querySelector('video');
    video.onerror=()=>{
      video.hidden=true;
      dialog.querySelector('p').hidden=false;
    };
    dialog.onclick=e=>{if(e.target===dialog) dialog.close()};
    dialog.onclose=()=>{
      video.onerror=null;
      video.pause();
      video.removeAttribute('src');
      video.load();
      dialog.remove();
      trigger.focus({preventScroll:true});
      syncMotion();
    };
    root.append(dialog);
    dialog.showModal();
    if(typeof chapterMotion==='function') chapterMotion(root,false);
    video.src=src;
    video.play().catch(()=>{}); // Native controls stay available if autoplay is blocked.
  }

  const offerSilo=()=>canManage()&&account.provider==='plex'&&account.siloLoginEnabled&&account.linkToken&&
    (account.linked===false||account.needsSiloSignIn);
  function siloChoice(error=''){
    state.page='silo-choice';
    const linked=account.linked;
    const title=linked?'Reconnect <span>Silo</span>?':'Add <span>Silo</span> too?';
    const detail=linked
      ? 'Refresh your Watchpath progress with the same Silo profile. Your history stays combined either way.'
      : 'Link your Silo profile for one recap and one leaderboard spot across both services.';
    showOpening(loginShell(`${kicker('Signed in as '+esc(account.name)+' on Plex')}
      ${big(title)}
      <p>${detail}</p>
      ${error?`<small role="alert">${esc(error)}</small>`:''}
      <div class="cluster">
        ${button('add-silo',linked?'Reconnect Silo':'Sign in with Silo','silo','action primary')}
        ${button('skip-silo',linked?'Continue to Re-View':'Continue with Plex','arrow')}
      </div>
      <small>${linked?'You can reconnect later from your account menu.':'Either account can open your full recap. You can also link later from your account menu.'}</small>`,'device-login silo-choice'));
    const heading=$('.silo-choice h1');
    heading?.setAttribute('tabindex','-1');
    heading?.focus({preventScroll:true});
  }
  function skipSilo(){
    state.page='home';
    return route();
  }
  function startHomeLink(){
    stopRotation();
    history.replaceState(null,'',location.pathname+'#accounts');
    state.page='accounts';
    return startDevice(true);
  }
  function offerAccountLink(){
    if(!canManage()||account.linked!==false||!account.linkToken||!window.HTMLDialogElement) return;
    const to=otherProvider(), from=to==='Plex'?'Silo':'Plex';
    root.insertAdjacentHTML('beforeend',`<dialog class="link-prompt" aria-labelledby="link-title" aria-describedby="link-detail link-later">
      <form method="dialog">
        <div class="link-art" aria-hidden="true"><span>${icon('play')}</span>${icon('link')}<span>${icon('silo')}</span></div>
        <h2 class="display" id="link-title">Link <span class="gold">Plex</span> and <span class="silo">Silo</span>?</h2>
        <p id="link-detail">You’re signed in as <b>${esc(account.name)}</b> on ${from}. Link your ${to} account to combine your watch history into one recap and one leaderboard spot.</p>
        <div class="cluster">
          <button class="action primary" value="link" autofocus>${icon(to==='Silo'?'silo':'external')}Sign in with ${to}</button>
          <button class="action" value="skip">Not now</button>
        </div>
        <small id="link-later">You can link later from your account menu.</small>
        <button class="round plain" value="skip" aria-label="Close">${icon('close')}</button>
      </form>
    </dialog>`);
    const dialog=$('.link-prompt');
    stopRotation();
    dialog.onclose=()=>{
      if(!dialog.isConnected) return;
      dialog.remove();
      if(dialog.returnValue==='link') return startHomeLink();
      $('[data-cmd=account]')?.focus({preventScroll:true});
      scheduleRotation();
    };
    dialog.showModal();
  }

  // Show only the current sign-in. The server verifies the other provider
  // and chooses both sides of the link from the authenticated sessions.
  function accountPage(error=''){
    state.page='accounts';
    const {name,thumb,provider,linked}=account;
    const from=provider==='silo'?'Silo':'Plex', to=otherProvider();
    const confirm=linked&&state.confirmUnlink;
    const heading=confirm?'Unlink accounts?':linked?'Accounts <span>linked</span>':
      `Link <span class="${to.toLowerCase()}">${to}</span>`;
    const detail=confirm?'Your recaps and leaderboard entries will be separate again. Your original watch history stays on each server.':
      linked?'Your Plex and Silo history now share one recap and one leaderboard spot across all years.':
      `Sign in with your own ${to} account${to==='Silo'?' and choose your profile if prompted':''}. Re-View will automatically link both accounts.`;
    const permissions=confirm?`You’ll stay signed in with ${from}.`:
      'Linked accounts share your full recap. Admin access stays with authorized Plex sign-ins.';
    const reconnect=linked&&account.reconnectLibrary&&!confirm;
    const controls=confirm?button('unlink','Unlink accounts','','action primary')+button('unlink-back','Cancel'):
      linked?button('home','View my Re-View','play','action primary')+
        (account.reconnectPlex?button('reconnect-plex','Reconnect Plex','external'):'')+
        (reconnect?button('link-start','Reconnect '+to,'external'):'')+button('unlink-confirm','Unlink accounts'):
      button('link-start','Sign in with '+to,to==='Silo'?'silo':'external','action primary')+button('home','Cancel');
    showOpening(loginShell(`${kicker('Your accounts')}${big(heading)}
      <div class="link-identity row">${avatar(name,thumb)}
        <div class="stretch"><b>${esc(name)}</b><small>Signed in with ${from}</small></div>
        ${icon('link')}<span class="source-name"><i class="source-dot ${to.toLowerCase()}"></i>${to}</span>
      </div>
      <p>${detail}</p><small class="link-note">${permissions}</small>
      ${reconnect?'<small class="link-note">Use the same account or profile to refresh library access. Your link stays in place.</small>':''}
      ${error?`<small role="alert">${esc(error)}</small>`:''}
      <div class="cluster">${controls}</div>`,'device-login link-account'));
    $('.link-account .display')?.setAttribute('tabindex','-1');
    $('.link-account .display')?.focus({preventScroll:true});
  }
  async function unlink(){
    if(!state.confirmUnlink||!account.linked) return;
    state.confirmUnlink=false;
    const id=++requestId;
    deviceStep('<p role="status">Separating your recaps…</p>');
    try{
      await live.unlink(account.linkToken);
      if(id!==requestId) return;
      history.replaceState(null,'',location.pathname);
      return route({unlinked:true});
    }catch(error){
      if(id===requestId) return route({linkError:error.message});
    }
  }

  // The pending authorization lives in an HTTP-only cookie. Only the short
  // user code and the available profile choices are displayed in this tab.
  let device=null;
  const cancelDeviceButton=()=>button('silo-cancel','Cancel','','action');
  function deviceStep(content,focus){
    const title=state.page==='accounts'?'Your accounts':'Silo sign-in';
    showOpening(loginShell(kicker(title)+content,'device-login'));
    if(focus) $(focus)?.focus({preventScroll:true});
  }
  function showCode({userCode,verificationUrl}){
    let open='';
    if(verificationUrl){
      try{
        const url=new URL(verificationUrl);
        const local=['localhost','127.0.0.1','[::1]'].includes(url.hostname);
        if((url.protocol==='https:'||(local&&url.protocol==='http:'))&&!url.username&&!url.password){
          open=`<a href="${esc(url.href)}" target="_blank" rel="noopener noreferrer" class="action primary">Open Silo ${icon('external')}</a>`;
        }
      }catch{/* The code can still be entered manually. */}
    }
    deviceStep(`${big('Approve in <span>Silo</span>')}
      <p>${open?'Open Silo and approve Re-View. If prompted, enter this code.':'Open device activation on your Silo server and enter this code to approve Re-View.'} Then return here.</p>
      <output class="device-code" aria-label="Device code">${esc(userCode.replace('-',' '))}</output>
      <div class="cluster">${open}${cancelDeviceButton()}</div>
      <small role="status">Waiting for approval…</small>`,open?'.device-login a':'[data-cmd=silo-cancel]');
  }
  function chooseSiloProfile(error=''){
    const {profiles,selected}=device;
    const alert=error?`<small role="alert">${esc(error)}</small>`:'';
    if(selected?.hasPin){
      deviceStep(`${big('Profile <span>PIN</span>')}
        <form class="silo-pin" method="post" autocomplete="off">
          <label>Enter the Silo PIN for <b>${esc(selected.name)}</b>
            <input name="pin" type="password" maxlength="72" required autocomplete="off" spellcheck="false">
          </label>${alert}
          <div class="cluster"><button type="submit" class="action primary">Continue ${icon('arrow')}</button>
            ${profiles.length>1?button('silo-back','Change profile'):''}${cancelDeviceButton()}</div>
        </form>`,'.silo-pin input');
      return;
    }
    deviceStep(`${big(device.link?'Your <span>profile</span>':'Who’s <span>watching?</span>')}
      ${device.link?(account.linked?'<p>Choose the Silo profile already linked to your Plex account.</p>':
        `<p>Choose your own Silo profile to link to <b>${esc(account.name)}</b> on Plex.</p>`):''}
      <div class="device-choices">${profiles.map((p,i)=>button('silo-profile',
        avatar(p.name)+`<span class="stretch">${esc(p.name)}</span>`+(p.hasPin?`<span class="lock">${icon('lock')} PIN</span>`:'')+icon('next'),
        '','action',`data-value="${i}"`)).join('')}</div>
      ${alert}${cancelDeviceButton()}`,'[data-cmd=silo-profile]');
  }
  function clearDevice(){
    if(!device) return;
    clearTimeout(device.timer);
    device.controller.abort();
    device=null;
  }
  async function cancelDevice(){
    if(!device) return;
    const {link,flowId}=device;
    clearDevice();
    const id=++requestId;
    deviceStep('<p role="status">Cancelling sign-in…</p>');
    if(!link||flowId) try{await live.cancelSilo(flowId)}catch{/* The short-lived request also expires on the server. */}
    if(id!==requestId) return;
    if(link&&state.page==='silo-choice') return siloChoice();
    return link?route():showLogin();
  }
  async function startDevice(link=false){
    const plex=link&&account.provider==='silo';
    const flow=device={controller:new AbortController(),link};
    deviceStep(`<p role="status">${plex?'Opening Plex…':'Getting your Silo code…'}</p>${cancelDeviceButton()}`);
    if(!plex) return deviceRequest(flow,'start');
    try{await live.linkPlex(account.linkToken,flow.controller.signal)}
    catch(error){
      if(flow!==device) return;
      clearDevice();
      return route({linkError:error.message});
    }
  }
  async function deviceRequest(flow,action,profile){
    const signal=flow.controller.signal;
    try{
      const {link}=flow;
      const result=await (action==='start'?(link?live.linkSilo(account.linkToken,signal):live.startSilo(signal,loginSpoilers)):
        action==='select'?live.selectSilo(profile,signal,flow.flowId):live.pollSilo(signal,flow.flowId));
      if(flow!==device) return;
      if(link&&action==='start'){
        if(typeof result.flowId!=='string'||!result.flowId) throw new Error('Start a new Silo link request.');
        flow.flowId=result.flowId;
      }
      if(result.status==='ok'){
        if(link&&!result.linked) throw new Error('Silo could not verify the account link.');
        clearDevice();
        history.replaceState(null,'',location.pathname);
        return route({linked:link,reconnected:!!result.reconnected,offerLink:!link&&result.offerLink===true});
      }
      if(result.status==='profiles'&&Array.isArray(result.profiles)&&result.profiles.length){
        flow.profiles=result.profiles;
        flow.selected=flow.profiles.length===1&&flow.profiles[0].hasPin?flow.profiles[0]:null;
        return chooseSiloProfile();
      }
      if(result.status!=='pending'||(action==='start'&&!result.userCode)) throw new Error('Silo sign-in could not be completed. Please try again.');
      if(action==='start') showCode(result);
      flow.interval=Math.max(1,Number(result.interval)||flow.interval||5);
      flow.timer=setTimeout(()=>deviceRequest(flow,'poll'),flow.interval*1000);
    }catch(error){
      if(flow!==device) return;
      if(action==='select'&&[400,403,429].includes(error.status)){
        return chooseSiloProfile(error.message);
      }
      if(flow.link){
        clearDevice();
        return route({linkError:error.message});
      }
      showLogin(error.status===410?'Your Silo code expired. Sign in again to get a new code.':error.message);
    }
  }
  function authorizeProfile(pin){
    const {id}=device.selected;
    deviceStep(`<p role="status">${device.link?(account.linked?'Reconnecting Silo…':'Linking accounts…'):'Opening your Re-View…'}</p>${cancelDeviceButton()}`);
    return deviceRequest(device,'select',pin?{id,pin}:{id});
  }
  function profiles(){
    return `<section class="route"><div class="profiles">${button('back','Back','back','textlink')}${kicker(serverName())}<h2>Choose a demo viewer</h2>
      ${list(sample.years[2026].admin.viewers,v=>`<li><button class="row" data-cmd="signin" data-value="${v.id}">${avatar(v.name,v.thumb)}${desc(v.name,v.id===sample.me.id?'Admin':'Viewer')}${icon('next')}</button></li>`)}</div></section>`;
  }
  const closebar = () => `<div class="between">${brand()}${round('back','Close','close')}</div>`;
  const pad = n => String(n).padStart(2,'0');

  function spotlight(item,kind,index,asStory){
    const show = kind==='shows', group = show?'show':'movie';
    const comment = show?'The cast practically knows your name by now.':'The popcorn industry thanks you for your service.';
    const sub = (!demo && !show && item.year ? esc(item.year)+' · ' : '') + many(item.plays,show?'episode':'play')+' · '+hours(item.seconds)+' hours';
    const d = wrapped();
    return `<div class="copy">${kicker('Your #'+(index+1)+' '+group+' · '+state.year)}${big(esc(item.title))}<p>${sub}</p>
      <span class="aside">${asStory?comment:pct(item.seconds,d[kind].seconds)+' of your '+(show?'TV':'movie')+' watch time'}</span>${asStory?'':historyButton(item)}</div>${cover(item)}`;
  }
  const wash = item => posterURL(item)?`<div class="wash"><img src="${esc(posterURL(item))}" alt=""></div>`:art();
  const graveyardLevels = [
    {max:0, name:'Daybreak', src:'assets/graveyard-empty.jpg',
      alt:'Sunrise lights a silver reel and wildflowers in a clearing without a single grave.',aside:'The groundskeeper took the year off.'},
    {max:4, name:'First plot', src:'assets/graveyard-lone.jpg',
      alt:'One candle lights a solitary headstone and film reel at dusk.',aside:'Some films just don’t make the cut.'},
    {max:14, name:'Moonlight', src:'assets/graveyard.jpg',
      alt:'A film reel and a half-buried videocassette lie beside a headstone carved with a play button.',aside:'Life’s too short for bad movies.'},
    {max:29, name:'Crowded', src:'assets/graveyard-crowded.jpg',
      alt:'A raven watches over rows of headstones, old tapes and reels in the moonlight.',aside:'The groundskeeper’s working overtime.'},
    {max:Infinity, name:'Full house', src:'assets/graveyard-overflow.jpg',
      alt:'A cinema towers over a vast cemetery of abandoned films lit by hundreds of candles.',aside:'Your graveyard has its own cinema.'},
  ].map((item,tier)=>({...item,motion:'graveyard',tier}));
  const transcodeLevels = [
    {max:20, name:'Relaxed', src:'assets/transcode-relaxed.jpg',
      alt:'A server with cool blue fans and a contented smile shrinks a strip of film.',aside:'The fans barely stirred.'},
    {max:40, name:'Balanced', src:'assets/transcode-balanced.jpg',
      alt:'A smiling server with green lights steadily feeds film through its drives.',aside:'Just a steady hum behind the scenes.'},
    {max:60, name:'Mild', src:'assets/transcode-mild.jpg',
      alt:'A single bead of sweat appears as the server fans turn amber.',aside:'Is it getting warm in here?'},
    {max:80, name:'Sweating', src:'assets/transcode.jpg',
      alt:'A sweating server with glowing fans turns a wide filmstrip into a smaller one.',aside:'The server fans send their regards.'},
    {max:100, name:'Overloaded', src:'assets/transcode-overloaded.jpg',
      alt:'Steam and sparks fly from a frantic server with red-hot fans.',aside:'Even the cooling fans could use a fan.'},
  ].map((item,tier)=>({...item,motion:'server',tier}));
  const number = (value,suffix='') => `<h1 class="display big"><span class="gold" data-number="${value}">${value}</span> ${suffix}</h1>`;
  const collection=window.ReViewCollection({button,cover,historyButton,esc,icon,kicker,big,number,hours,months,many,fmt,pct});
  const studio=window.ReViewStudio({esc,icon,button,tabs,kicker,big,many,cover,historyButton,day});
  const rabbit=window.ReViewRabbit({esc,cover,icon,kicker});
  const quiz=window.ReViewQuiz({esc,button,icon,kicker,hours,months});
  const encore=window.ReViewEncore({esc,button,icon,kicker,cover,fmt,many});
  const reel=window.ReViewReel({esc,button,icon,kicker,cover,historyButton,posterURL,wideURL,hours,many,fmt});
  const playback=window.ReViewPlayback({demo,account:()=>account,state:()=>state,button,esc,kicker,quiz,
    onError(error,d){
      if(sessionError(error)||d&&d!==wrapped()) return;
      const el=$('.playback-note');
      if(el) el.textContent='Changes could not be saved. Check your connection.';
    }});
  let chapterLoads=[];
  let quizRun=null,tour=null;
  const eras=window.ReViewEras({esc,button,cover,kicker,icon,fmt,hours,months});
  const library=window.ReViewLibrary({root,esc,icon,button,round,kicker,hours,many,cover,previewURL,posterURL,localTime});
  const sampleLibrary=()=>window.ReViewLibrarySample(demo,state.viewer);
  if(demo) window.ReViewStudioSample?.(demo,studio);
  if(demo) window.ReViewErasSample?.(demo);
  if(demo) window.ReViewEncoreSample?.(demo);
  if(demo) window.ReViewReelSample?.(demo);
  const credits=window.ReViewCredits({esc,icon,cover,hours,many,button,round,brand,kicker,backdropImage,earned:collection.earned});
  const compareYears=window.ReViewCompare({esc,icon,cover,fmt,button,
    backdrop:d=>backdropImage(d.backdrops?.[0]||d.backdrop||mostWatched(d))});
  function illustratedScene(label,title,body,illustration,aside=illustration.aside){
    const html=`<div>${kicker(label)}${title}<p>${body}</p><span class="aside">${aside}</span></div>`;
    return {label,illustration,html};
  }
  function graveyardScene(count){
    const illustration=graveyardLevels.find(level=>count<=level.max);
    const body=count?'You stopped watching before the halfway point.':'You made it at least halfway through every movie you started.';
    return illustratedScene('The graveyard',number(count,count===1?'movie':'movies'),body,illustration);
  }
  function transcodeScene({transcodes,plays}){
    const rate=percentage(transcodes,plays);
    const illustration=transcodeLevels.find(level=>rate<=level.max);
    const aside=transcodes?illustration.aside:'Your devices are a sysadmin’s dream.';
    const body=`For ${fmt(transcodes)} of your ${many(plays,'play')}, the server converted video on the fly for your device.`;
    return illustratedScene('Transcode shame',number(rate+'%'),body,illustration,aside);
  }
  function bingeTime(seconds){
    const minutes=Math.max(1,Math.round(seconds/60));
    const h=Math.floor(minutes/60), m=minutes%60;
    return [h&&h+' h',m&&m+' min'].filter(Boolean).join(' ');
  }
  function bingeCaption(item){
    return `<strong>${esc(item.title)}</strong><span>${icon('clock')}${bingeTime(item.seconds)}</span>${historyButton(item)}`;
  }
  function bingePosters(items){
    const titles=items.slice(0,3);
    const picked=titles[state.bingeIndex]?state.bingeIndex:0;
    const posters=titles.map((item,i)=>titles.length===1 ? cover(item) :
      button('binge',cover(item,i+1,true),'','',`data-value="${i}" aria-pressed="${i===picked}" aria-label="${esc(item.title)}, ${bingeTime(item.seconds)}"`));
    return `<figure class="binge-posters"><div class="fan">${posters.join('')}</div>
      <figcaption aria-live="polite">${bingeCaption(titles[picked])}</figcaption></figure>`;
  }
  function detailsPage(d){
    const list = d[state.media].top, t = list[state.index];
    return `<section class="screen">${wash(t)}${closebar()}
      <div class="scene withposter" aria-live="polite">${spotlight(t,state.media,state.index,false)}</div>
      <div class="transport">${button('back','Top 5','back','textlink')}<div class="row">
      ${round('posterprev','Previous title','prev')}<span class="badge">${pad(state.index+1)} / ${pad(list.length)}</span>${round('posternext','Next title','next')}</div></div></section>`;
  }
  // Alternate ranks across the viewer's top five shows and films, starting
  // with the most watched. Assign by chapter order so jumping back, pausing
  // and switching to the scroll view all keep the same backgrounds.
  function chapterBackdrops(d,entries){
    const lists=features(d).map(first=>[first,...d[first.kind].top.slice(1,5)]);
    const pool=new Map();
    for(let i=0;i<5;i++) for(const list of lists){
      const item=list[i];
      if(!(item?.seconds>0)) continue;
      const src=wideURL(item)||posterURL(item);
      if(src&&!pool.has(src)) pool.set(src,item);
    }
    if(!pool.size) return;
    const picks=[...pool.values()];
    let next=0;
    for(const scene of entries){
      if(scene.cover||scene.illustration) continue;
      scene.backdrop=picks[next++%picks.length];
    }
  }
  function mood(d,item){
    return `<i class="genre-light" data-tone="${playback.tone(d,item)}" aria-hidden="true"></i>`;
  }
  function setMood(container,d,item){
    const layer=container?.querySelector?.('.genre-light');
    if(layer) layer.dataset.tone=playback.tone(d,item);
  }
  function scenes(d,short=false){
    const entries = [];
    function add(label,title,body,aside='',extra='',cover=null,illustration=''){
      const html=`<div>${kicker(label)}${title}${body?`<p>${body}</p>`:''}${extra}${aside?`<span class="aside">${aside}</span>`:''}</div>`;
      const scene={label,cover,illustration,html};
      entries.push(scene);
      return scene;
    }
    const days = d.elapsedDays;
    add('Total watch time',number(hours(d.totalSeconds),'hours'),`That’s <b>${(d.totalSeconds/86400).toFixed(1)} days</b> of screen time across ${many(d.plays,'play')}.${servers?.splitLabels(d.split)||''}`,d.totalSeconds>=2700000?'At this point, you deserve a film credit.':'Your couch remembers every minute.');
    add('Your breakdown',number(d.activeDays,'days'),`You pressed play on ${d.activeDays} of ${days} days in ${d.year}.`,'',stats([['shows',fmt(d.shows.plays),'Episodes'],['list',fmt(d.shows.count),'Shows'],['movies',fmt(d.movies.plays),'Movies']]));
    const prev = d.previous;
    if(prev){
      const was = prev.topShow, now = d.shows.top[0]?.title;
      add(prev.year+' vs '+d.year,number(change(d)),'Watch time compared with '+prev.year+(prev.samePeriod?' · 1 Jan – '+esc(prev.until)+' both years.':'.'),
        was&&now?(was===now?esc(was)+' was your top show two years running.':esc(now)+' took the top spot from '+esc(was)+'.'):'',
        `<div class="grid2">${metric(prev.year,hours(prev.totalSeconds)+' h',many(prev.plays,'play'))}${metric(d.year,hours(d.totalSeconds)+' h',many(d.plays,'play'))}</div>`).comparison=true;
    }
    for(const kind of ['shows','movies']){
      const top = d[kind].top;
      if(!top.length) continue;
      entries.push({label:kind==='shows'?'Top show':'Top movie',cover:top[0],poster:true,html:spotlight(top[0],kind,0,true)});
      if(top.length>1) add('Top '+kind,big(kind==='shows'?'The usual suspects':'Now showing'),'','',titleList(top,kind),top[1]);
    }
    entries.push(...studio.chapters(d,state));
    add('Daily rhythm',big(times[peak(d.hours)]),'Your peak hour. '+weekdays[peak(d.weekdays)]+' was your favourite day to watch.','',bars('Watch time by hour',d.hours,times));
    const m=peak(d.months);
    add('Busiest month',big(months[m]),hours(d.months[m])+' hours in a single month.','',bars('Watch time by month',d.months,months));
    if(d.binge){
      const {titles,top,seconds}=d.binge;
      const date=day(d.binge.day)+(top&&!titles?.length?' · Mostly '+esc(top.title):'');
      const total=hours(seconds);
      const heading=number(total,total==='1'?'hour':'hours');
      const aside='“Just one more,” you said. Several times.';
      const scene=add('Biggest binge',heading,date,aside,'',top);
      if(titles?.length){
        scene.html=`<div class="binge-scene">${scene.html}${bingePosters(titles)}</div>`;
      }
    }
    if(d.streak>1) add('Longest streak',number(d.streak,'days'),'Back-to-back viewing days, ending '+day(d.streakEnd)+'.','Consistency is a virtue. Even on the couch.');
    add('Bookends',big('First and last plays'),'','',`<div class="grid2 bookends">${bookends(d)}</div>`,playInfo(d.first));
    const device = d.platforms[0];
    if(device) add('Trusty sidekick',big(esc(device.title)),pct(device.seconds,d.totalSeconds)+' of your watch time was on this device.',d.platforms.length>1?'Also on rotation · '+esc(d.platforms.slice(1).map(p=>p.title).join(' and ')):'');
    entries.push(transcodeScene(d));
    if(d.movies.plays) entries.push(graveyardScene(d.abandoned));
    entries.push(...collection.chapters(d,state));
    entries.push(...eras.chapters(d,state));
    entries.push(...encore.chapters(d,state));
    reel.add(entries,d);
    const connection=rabbit.chapter(d.rabbitHole||d.retrospective?.rabbitHole);
    if(connection) entries.push(connection);
    add('Server leaderboard',number('#'+d.server.rank),`Out of ${many(d.server.users,'viewer')}. You made up <b>${share(d)}</b> of all watch time on ${serverName()}.`,d.server.rank===1?'The electricity bill salutes you.':'');
    if(d.twin) entries.push({label:'Taste twin',cover:sharedItem(d.twin,0),html:twinScene(d.twin)});
    if(d.highlights?.personality) entries.push(studio.persona(d.highlights.personality,d.year));
    else {
      const [main,...more] = personality(d);
      add('Viewer personality',big(main[1]),main[2],more.length?'Also a bit of '+more.map(t=>t[1]).join(' · '):'');
    }
    playback.arrange(entries);
    const oldPoster=entries.findIndex(s=>s.label==='Your year in posters');
    const finale=short?null:reel.finale(d,entries[oldPoster]);
    if(finale&&oldPoster>=0) entries.splice(oldPoster,1);
    const end=add(esc(d.user.name)+' · '+d.year,big('Your Re-View'),'','',
      stats([['clock',hours(d.totalSeconds),'Hours'],['play',fmt(d.plays),'Plays'],['flame',d.streak,'Day streak'],['trophy','#'+d.server.rank,rankLabel()]])+summary(d)+
      `<div class="cluster">${finale?button('play-finale','Play finale','movies','action primary'):button('credits','Roll credits','movies','action primary')}${button('card','Share card','share')}${button('leaderboard','Leaderboard','trophy')}</div>`);
    end.summary=true;
    end.act='The closing act';
    if(finale) entries.push({...finale,act:end.act});
    chapterBackdrops(d,entries);
    return entries;
  }
  function sceneFrame(s,live=false){
    const art=s.illustration;
    const illustration=art?`<div class="chapter-art" data-motion="${art.motion}" data-tier="${art.tier}"><img alt="${esc(art.alt)}" src="${demo?'':'/'}${esc(art.src)}" loading="lazy"></div>`:'';
    const layout=illustration?' illustrated':s.poster?' withposter':
      s.label==='Daily rhythm'?' rhythm-split':s.label==='Your breakdown'?' breakdown-split':
      s.label==='Longest streak'?' streak-centre':'';
    const background=art?'':s.backdrop?
      photo(backdropImage(s.backdrop,live?'fetchpriority="high"':'loading="lazy"')):wash(s.cover);
    const light=art?'':mood(wrapped(),s.cover||s.backdrop);
    return `${background}${light}<section class="scene${layout}"${live?' aria-live="polite"':''}>${illustration}${s.content?s.content():s.html}</section>`;
  }
  const previewLabels={'Biggest binge':'Biggest binge','Transcode shame':'Transcode','The graveyard':'Graveyard'};
  const artPreviews = {
    'transcode-preview':{levels:transcodeLevels,label:'Share of plays transcoded',unit:'%',
      scene:i=>transcodeScene({plays:500,transcodes:(transcodeLevels[i].max-10)*5})},
    'graveyard-preview':{levels:graveyardLevels,label:'Movies abandoned',unit:' movies',
      scene:i=>graveyardScene([0,1,8,23,42][i])},
  };
  const motionButton = () => button('motion','<span>Motion</span>',motion?'pause':'play','action minor',
    `aria-label="Artwork motion" aria-pressed="${motion}"`);
  function syncMotion(){
    root.classList.toggle('collection-paused',!motion||!theme.animated||(['story','credits'].includes(state.panel)&&paused));
    if(typeof chapterMotion==='function') chapterMotion(root,motion&&theme.animated&&(state.panel!=='story'||!paused));
  }
  function illustrationPreview(){
    const {levels,label,unit,scene}=artPreviews[state.preview];
    const choices=levels.map((item,i)=>{
      const min=i?levels[i-1].max+1:0;
      const range=item.max===Infinity?min+'+':item.max===min?String(min):min+'–'+item.max;
      const text=unit==='%'?range+unit:range+'<span>'+unit+'</span>';
      return button('workload',`<img src="${item.src}" alt=""><span><b>${item.name}</b><small>${text}</small></span>`,'','',
        `data-value="${i}" aria-pressed="${i===state.index}" aria-label="${item.name}, ${range}${unit}"`);
    });
    const server=state.preview==='transcode-preview';
    return `<section class="screen art-preview"><div class="between">${brand()}<div class="row">
      ${button('switchart',server?'Graveyard':'Server','refresh','action minor')}${motionButton()}${button('home','Full preview','back','action minor')}
      </div></div>${sceneFrame(scene(state.index),true)}
      <div class="workloads" role="group" aria-label="${label}">${choices.join('')}</div></section>`;
  }
  function playerScenes(d){
    const all=scenes(d,state.cut);
    if(state.cut) return studio.cut(all);
    return demo&&state.highlights?all.filter(s=>Object.hasOwn(previewLabels,s.label)):all;
  }
  function chapterInfo(d,s,i,n){
    if(s.glyph) return {glyph:s.glyph,detail:s.detail,src:s.thumbnail||s.illustration?.src||posterURL(s.cover)};
    const show=d.shows.top[0],film=d.movies.top[0];
    const details={
      'Total watch time':['clock',hours(d.totalSeconds)+' hours'],
      'Your breakdown':['calendar',many(d.activeDays,'active day')],
      'Top show':['shows',show?.title], 'Top movie':['movies',film?.title],
      'Top shows':['shows',many(d.shows.plays,'episode')], 'Top movies':['movies',many(d.movies.plays,'play')],
      'Daily rhythm':['clock',times[peak(d.hours)]], 'Busiest month':['chart',months[peak(d.months)]],
      'Biggest binge':['flame',d.binge&&hours(d.binge.seconds)+' hours'],
      'Longest streak':['flame',many(d.streak,'day')],Bookends:['calendar','First and last plays'],
      'Trusty sidekick':['screen',d.platforms[0]?.title],
      'Transcode shame':['screen',pct(d.transcodes,d.plays)+' transcoded'],
      'The graveyard':['movies',many(d.abandoned,'movie')+' abandoned'],
      'Server leaderboard':['trophy','#'+d.server.rank+' of '+d.server.users],
      'Taste twin':['twin',d.twin?.name+' · '+d.twin?.match+'%'],
      'Viewer personality':['star',personality(d)[0][1]]
    };
    const [glyph,detail]=details[s.label]||(s.summary?['share','Your summary']:['chart',d.previous?change(d)+' watch time':'Comparison']);
    const image=['Top show','Top movie','Biggest binge','Bookends'].includes(s.label);
    return {glyph,detail,src:s.illustration?.src||(image&&(posterURL(s.cover)||previewURL(s.cover)))};
  }
  function tileImage(src,glyph,poster){
    const fallback=poster && poster!==src?` data-poster="${esc(poster)}"`:'';
    return icon(glyph)+(src?`<img alt="" src="${esc(src)}"${fallback}>`:'');
  }
  function chapterShelf(d){
    const all=scenes(d);
    const choices=[d.shows.top.length?'Top show':'Top movie','Biggest binge','Transcode shame','The graveyard',
      'Achievements','The Night Owl','Your comfort show','The Rewatch King'];
    const featured=['The pilot graveyard','The obsession','The franchise collector','Your year in posters',
      'The plot twist','The other side','The unexpected double feature','The comeback tour','The hidden gem','The box office',
      'The rabbit hole','The late bloomer','Your perfect movie night','The long goodbye',
      'The Director’s Chair','Around the World','The Midnight Marathon','Your viewing personality',
      'Time machine','The one that got away','Your biggest discovery','Your viewing evolution'];
    const moments=[...featured,...choices].map(label=>all.findIndex(s=>s.label===label)).filter(i=>i>=0);
    const pages=Math.ceil(moments.length/4),page=Math.min(state.highlightPage||0,Math.max(0,pages-1));
    const folded=!!d.playback?.collapsed;
    const arrows=pages>1&&!folded?`<div class="page-arrows">
      ${round('highlights-prev','Previous highlights','prev')}<small aria-live="polite">${page+1} / ${pages}</small>
      ${round('highlights-next','Next highlights','next')}</div>`:'';
    return `<section class="moments" data-page="${page}" data-pages="${pages}"><div class="between moments-heading">
      <h2>${button('highlights-toggle','Chapter highlights'+icon('down'),'','fold-highlights',
        `aria-controls="chapter-highlights" aria-expanded="${!folded}"`)}</h2>
      <div class="row">${arrows}
      ${button('browse','All '+all.length+' chapters'+icon('next'),'map','textlink')}</div></div>
      <div id="chapter-highlights" class="stills"${folded?' hidden':''}>${moments.map((i,slot)=>{
        const s=all[i], {detail,src,glyph}=chapterInfo(d,s,i,all.length);
        const shots=s.label==='The Midnight Marathon'?d.highlights.marathon.titles:s.label==='Biggest binge'?d.binge.titles:s.items;
        const posters=s.label==='The Director’s Chair'
          ?(d.spotlight.directors?.length?d.spotlight.directors.slice(0,3).map(p=>p.profilePath||posterURL(p.items[0])):d.highlights.titles.slice(0,3).map(posterURL)).filter(Boolean)
          :(shots||[]).slice(0,3).map(posterURL).filter(Boolean);
        const montage=posters.length>1;
        const artwork=s.preview?s.preview():montage?posters.map(url=>`<span>${tileImage(url,glyph)}</span>`).join(''):
          s.illustration?tileImage(src,glyph):
          tileImage(previewURL(s.cover)||src||posters[0],glyph,posterURL(s.cover));
        const hue=s.label==='Transcode shame'?'#74b9ff':s.label==='The graveyard'?'#b9a2ff':s.label==='Biggest binge'?'#ffb654':'#6fd5c9';
        const hidden=Math.floor(slot/4)!==page;
        return `<button type="button" class="still" data-cmd="moment" data-value="${i}" style="--jacket:${hue}"${hidden?' hidden':''}>
          <span class="still-art ${montage?'montage':s.thumbnail?'chapter-still':''}" style="--slices:${posters.length}">${hidden||folded?artwork.replaceAll('<img ','<img loading="lazy" '):artwork}<b>${pad(i+1)}</b><span>${icon('play')}</span></span>
          <span class="still-caption">${s.label}${icon('next')}</span>
          <small>${esc(detail)}</small>
        </button>`;
      }).join('')}</div></section>`;
  }
  function chapterPicker(d,all){
    const visited=seenChapters(),n=all.length;
    const groups=[];
    all.forEach((s,i)=>{
      if(groups.at(-1)?.name!==s.act) groups.push({name:s.act,start:i,scenes:[]});
      groups.at(-1).scenes.push(s);
    });
    return `<section class="screen path-view">
      <div class="between">${brand()}<div class="row">${button('chapters',visited.size?'Resume':'Start','play','action minor') + round('back','Close Re-View','close')}</div></div>
      <div class="between path-title"><div>${kicker(esc(d.user.name)+'’s '+d.year+' Re-View')}<h2>Chapters</h2></div>
      <div class="cluster">${button('credits','Roll credits','movies','textlink')}${tabs('layout',{map:'Map',list:'List'},pickerMode,'Chapter view',true)}
      ${button('scroll','Scroll through','down','textlink')}</div></div>
      <div class="path-marker"><span>${visited.size} of ${n} visited</span><div>${all.map((s,i)=>`<i class="${visited.has(i)?'done':''} ${i===state.scene?'now':''}"></i>`).join('')}</div></div>
      ${groups.map(({name,start,scenes})=>`<section class="chapter-act">
        <h3>${esc(name)}<span>${pad(start+1)}${scenes.length>1?' – '+pad(start+scenes.length):''}</span></h3>
        <div class="path-steps ${pickerMode}">${scenes.map((s,slot)=>{
        const i=start+slot;
        const {glyph,detail,src}=chapterInfo(d,s,i,n);
        const col=slot%4, row=Math.floor(slot/4);
        const art=tileImage(src,glyph).replace('<img ','<img loading="lazy" ');
        return `<button type="button" data-cmd="goto" data-value="${i}" class="step ${visited.has(i)?'seen':''} ${row%2?'reverse':''}"
          style="--col:${row%2?4-col:col+1};--row:${row+1}" ${i===state.scene?'aria-current="step"':''}>
          <span class="step-art">${art}</span><span class="step-copy"><b>${pad(i+1)}</b><strong>${s.label}</strong><small>${esc(detail)}</small></span>
          ${i===state.scene?icon('play'):visited.has(i)?icon('check'):''}</button>`;
      }).join('')}</div></section>`).join('')}
    </section>`;
  }
  async function resumeRecap(restart=false){
    const d=wrapped(), saved=d.playback?.resume;
    if(!saved) return;
    if(restart&&saved.quiz) return startQuiz(saved.quiz.seed+1);
    const list=()=>saved.cut?studio.cut(scenes(d,true)):scenes(d);
    let index=restart?0:playback.position(list(),saved);
    if(index<0){
      const el=$('.playback-note');
      if(el) el.textContent='Finding your saved chapter…';
      const request=requestId;
      await Promise.allSettled(chapterLoads);
      if(request!==requestId||d!==wrapped()||state.panel||state.page!=='home') return;
      index=playback.position(list(),saved);
      if(el) el.textContent=index<0?'This chapter isn’t available. Start over to play from the beginning.':'';
      if(index<0) return;
    }
    state.cut=saved.cut;state.highlights=false;
    state.opening=!!restart&&!saved.cut&&!reduced.matches&&motion&&theme.animated;
    quizRun=playback.attempt(d,saved);
    if(saved.quiz&&!quizRun){
      const el=$('.playback-note');
      if(el) el.textContent='Your viewing stats have changed. Choose Start over for an updated quiz.';
      return;
    }
    state.scene=index;state.bingeIndex=elapsed=0;
    paused=reduced.matches||!theme.animated;
    openPanel('story');
  }
  function startQuiz(seed=0){
    quizRun={rounds:quiz.rounds(wrapped(),seed),answers:[],index:-1,seed};
    state.cut=state.highlights=false;
    state.scene=state.bingeIndex=elapsed=0;
    paused=reduced.matches||!theme.animated;
    if(state.panel==='story') return jump(0);
    openPanel('story');
  }
  function quizStep(cmd,value){
    if(!quizRun||quizRun.index<0||state.panel!=='story') return;
    const {index,rounds,answers,seed}=quizRun;
    if(cmd==='quiz-answer'||cmd==='quiz-skip'){
      const n=Number(value);
      if(answers[index]!=null||cmd==='quiz-answer'&&(!Number.isInteger(n)||!rounds[index].options[n])) return;
      answers[index]=cmd==='quiz-skip'?-1:n;
      render({animate:false,focus:'[data-cmd=quiz-next]'});
    }else if(answers[index]!=null){
      if(cmd==='quiz-replay') return startQuiz(seed+1);
      if(cmd!=='quiz-next') return;
      quizRun.index=-1;
      elapsed=0;
      render({focus:'[data-cmd=pause]'});
    }
  }
  function player(d){
    if(state.opening) return `<section class="screen playback opening-screen">
      <div class="between">${brand()}${round('back','Close Re-View','close')}</div>
      ${reel.opening(d)}
      <div><div class="segments"><i class="active"></i></div><div class="transport">
        ${round('pause',paused?'Play':'Pause',paused?'play':'pause','round primary')}
        ${button('next','Skip intro','next','action minor')}</div></div></section>`;
    const all=playerScenes(d);
    state.scene=Math.max(0,Math.min(all.length-1,state.scene));
    const s=all[state.scene], last=state.scene===all.length-1;
    const exploring=s.finale&&(state.explorePosters??reduced.matches);
    if(last&&!s.finale||exploring||state.panel==='chapters') paused=true;
    const top=`<div class="between">${brand()}${state.cut?kicker('The Director’s Cut'):''}<div class="row">${button('chapters',state.highlights||state.cut?'All chapters':'Chapters','list','action minor')}${round('back','Close Re-View','close')}</div></div>`;
    if(state.panel==='chapters') return chapterPicker(d,all);
    if(quizRun&&!state.cut){
      const {rounds,answers}=quizRun;
      const i=rounds.findIndex(r=>r.before===s.label);
      if(i>=0&&(answers[i]==null||quizRun.index===i)){
        quizRun.index=i;
        playback.mark(d,all,state.scene,false,quizRun);
        return `<section class="screen playback quiz-screen">
          <div class="between">${brand()}${round('back','Close Re-View','close')}</div>
          <section class="scene quiz-scene" aria-live="polite">${quiz.view(rounds,i,answers)}</section>
          <div></div></section>`;
      }
    }
    if(!state.highlights){
      markVisited(state.cut?scenes(d).findIndex(scene=>scene.label===s.label):state.scene);
      playback.mark(d,all,state.scene,state.cut,quizRun);
    }
    const timeline = all.map((x,i)=>{
      const active=i===state.scene;
      const style=active?'active':i<state.scene?'visited':'';
      const attrs=`data-value="${i}"${active?' aria-current="step"':''}`;
      return state.highlights?button('goto',previewLabels[x.label],'',style,attrs):round('goto',x.label,'',style,attrs);
    }).join('');
    if(s.finale){
      const animation=!exploring;
      const switcher=animation?button('explore-posters','Explore posters','movies','action minor'):
        button('play-finale',reduced.matches?'View logo':'Play finale','play','action minor');
      const controls=animation?round('pause',paused?'Play':'Pause',paused?'play':'pause','round primary')+
        round('restart-finale','Replay finale','refresh'):'';
      return `<section class="screen playback finale-screen${exploring?' exploring':''}">${top}
        ${animation?reel.screening(d,s):sceneFrame(s,true)}
        <div><div class="segments">${timeline}</div><div class="transport">
          ${switcher}<div class="row">${round('prev','Previous chapter','prev')}${controls}
          ${round('next','Next chapter · Closing credits','next')}</div>
          ${button('credits','Roll credits','movies','action minor')}</div></div></section>`;
    }
    return `<section class="screen playback">${top}${sceneFrame(s,true)}
      <div>${state.scene===0&&!state.highlights?`<span class="touch-tip">Tap right or swipe ${icon('arrow')} for the next chapter</span>`:''}
        <div class="segments${state.highlights?' highlights':''}">${timeline}</div><div class="transport">
        <span class="badge">${state.cut?'60s cut · <time data-left></time>':pad(state.scene+1)+' / '+pad(all.length)}</span>
        <div class="row">${round('prev','Previous chapter','prev','round',state.scene===0?'disabled':'')}
        ${last?round('play','Replay','refresh','round primary'):round('pause',paused?'Play':'Pause',paused?'play':'pause','round primary')}
        ${round('next','Next chapter','next','round',last?'disabled':'')}</div>
        ${s.summary&&!last?button('explore-posters','Explore posters','movies','action minor'):button(last?'back':'card',last?'Finish':'Share chapter',last?'check':'share','action minor',last?'':'data-value="'+state.scene+'"')}</div></div></section>`;
  }
  let scrollScenes;
  function continuous(d){
    const sections=scrollScenes=scenes(d);
    return `<div class="continuous"><div class="between pad story-head">${brand()}<div class="row">${motionButton()}${button('chapters','Chapters','list','action minor')}${round('back','Close Re-View','close')}</div></div>
      ${sections.map((s,i)=>`<section class="screen" data-scene="${i}">${sceneFrame(s)}
        <div class="between"><small>${pad(i+1)} / ${sections.length}</small>${s.summary?'':button('card','Share chapter','share','action minor',`data-value="${i}"`)}
        ${s.finale?button('play-finale','Play finale','play','action minor'):i<sections.length-1?round('advance','Next chapter','down','round',`data-value="${i+1}"`):button('back','Finish','check','action minor')}</div>
      </section>`).join('')}</div>`;
  }
  // Use curated text fields for exports. Never scrape chapter markup, which
  // can include account names, device names, and the name of a Taste Twin.
  const shareChapters=d=>scenes(d).filter(scene=>!scene.summary);
  function cardChapter(d,index){
    if(index<0) return null;
    const all=shareChapters(d), scene=all[index];
    if(!scene) return null;
    const {label}=scene;
    const top=items=>items.slice(0,3).map(t=>t.title).join(' · ');
    const pick=label==='Top show'?d.shows.top[0]:label==='Top movie'?d.movies.top[0]:null;
    const details={
      'Total watch time':[hours(d.totalSeconds)+' h',many(d.plays,'play')+' this year'],
      'Your breakdown':[many(d.activeDays,'active day'),many(d.movies.plays,'movie')+' · '+many(d.shows.plays,'episode')],
      'Top shows':['Top shows',top(d.shows.top)],
      'Top movies':['Top movies',top(d.movies.top)],
      'Daily rhythm':[times[peak(d.hours)],'My favourite day was '+weekdays[peak(d.weekdays)]+'.'],
      'Busiest month':[months[peak(d.months)],hours(Math.max(...d.months))+' hours in a single month'],
      'Biggest binge':[hours(d.binge?.seconds||0)+' h',top(d.binge?.titles||[])],
      'Longest streak':[many(d.streak,'day'),'Consecutive viewing days'],
      'Bookends':['First and last plays',[d.first?.title,d.last?.title].filter(Boolean).join(' · ')],
      'Trusty sidekick':[pct(d.platforms[0]?.seconds||0,d.totalSeconds),'of my viewing time was on one device.'],
      'Transcode shame':[pct(d.transcodes,d.plays),'of my plays needed a video conversion.'],
      'The graveyard':[many(d.abandoned,'movie'),'Stopped before the halfway point'],
      'Server leaderboard':['#'+d.server.rank,'Out of '+many(d.server.users,'viewer')],
      'Taste twin':[(d.twin?.match||0)+'% match',d.twin?.shared.join(' · ')],
      'Viewer personality':personality(d)[0].slice(1),
    };
    const [value,description]=pick?[pick.title,hours(pick.seconds)+' h · '+many(pick.plays,'play')]:
      details[label]||(scene.glyph?[scene.detail,scene.description]:[change(d),'Change in watch time']);
    return {number:index+1+Number(!!scene.finale),label,value,description,backdrop:scene.backdrop,
      src:scene.illustration?.src||posterURL(scene.cover||pick)};
  }
  function cardPage(d){
    const {privacy,design,chapterIndex}=state.card;
    const all=shareChapters(d), labels=all.map(s=>s.label);
    const backdrop=all[chapterIndex]?.backdrop;
    const title=labels[chapterIndex]||'Full recap';
    return `<section class="screen">${backdrop?photo(backdropImage(backdrop)):art()}${closebar()}<div class="share">
      <div class="copy">${kicker((privacy?'Re-View':esc(d.user.name))+' · '+d.year)}${big('Your share card')}
      <p>Save your highlights as a story-size image.</p>
      ${reviewCardControls({privacy,design,chapterIndex,labels})}
      <div class="cluster">${button('download','Save image','download','action primary','disabled')}
      ${button('share','Share','share','action','hidden')}</div>
      <small>PNG · 1080 × 1920</small><span class="status" role="status"></span></div>
      <canvas class="print" width="1080" height="1920" role="img" aria-label="${esc(title)} · ${d.year} ${esc(design)} share card"></canvas>
      </div></section>`;
  }
  async function prepareCard(){
    const d = wrapped(), fav = d.shows.top[0]||d.movies.top[0], canvas=$('canvas'), status=$('.status');
    cardFile = null;
    async function load(src){
      if(!src) return null;
      const image = new Image();
      image.src = src;
      try{await image.decode();return image}catch{return null}
    }
    try{
      const {design,privacy,chapterIndex}=state.card;
      const chapter=cardChapter(d,chapterIndex);
      const [hero,poster,logo,art] = await Promise.all([
        load(chapter?.backdrop?wideURL(chapter.backdrop):backdropURL(d)),
        load(posterURL(chapter?.backdrop||fav)),load('/logo.svg?v=4'),load(chapter?.src)
      ]);
      if(!canvas.isConnected) return;
      if(chapter) chapter.art=art;
      const opts = {canvas,d,design,privacy,chapter,persona:personality(d)[0][1],server:servers?.scopeName()||account.server,rankLabel:rankLabel(),hero,poster,logo,accent:theme.accent};
      await drawReviewCard(opts);
      if(!canvas.isConnected) return;
      const blob = await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
      if(!canvas.isConnected||!blob) return;
      cardFile = new File([blob],'re-view-'+d.year+'.png',{type:'image/png'});
      const save = $('[data-cmd=download]');
      if(embedded){
        save.textContent='View image';
        save.dataset.cmd='expand';
      }
      save.disabled=false;
      $('[data-cmd=share]').hidden=embedded||!navigator.canShare?.({files:[cardFile]});
    }catch(error){status.textContent='Image export is unavailable in this browser.'}
  }
  function saveFile(){
    if(!cardFile) return;
    const url = URL.createObjectURL(cardFile);
    const anchor = Object.assign(document.createElement('a'),{href:url,download:cardFile.name});
    anchor.click();
    setTimeout(()=>URL.revokeObjectURL(url),10000);
  }
  const duration = 8500;
  // Keep the idle clock across automatic chapter changes. Manual navigation,
  // a tap or keyboard input restores the controls without reflowing the scene.
  let idleSince=0, controlsHidden=false, wakeTap=false;
  function showControls(){
    idleSince=0;
    if(controlsHidden){
      controlsHidden=false;
      root.classList.toggle('cinema-idle',false);
    }
  }
  for(const name of ['pointermove','wheel']) root.addEventListener(name,showControls,{passive:true});
  root.addEventListener('pointerdown',e=>{
    // Touch browsers can aim a synthetic click at a newly revealed button.
    wakeTap=controlsHidden&&e.pointerType!=='mouse';
    showControls();
  },{passive:true});
  playback.bindTouch(root,target=>{
    // Swallow the trailing browser click after the new chapter mounts.
    wakeTap=true;
    showControls();
    target.click();
  });
  function idleControls(now){
    if(paused||document.hidden) return showControls();
    idleSince ||= now;
    if(!controlsHidden&&now-idleSince>3000){
      controlsHidden=true;
      root.classList.toggle('cinema-idle',true);
    }
  }
  function sessionError(error){
    if(error.status===401){showLogin();return true}
    if(error.status===409){clearSession();void route();return true}
    return false;
  }
  function showHistory(item){
    if(['story','credits'].includes(state.panel)&&!paused) togglePlay();
    return library.history(item,offset=>demo?sampleLibrary().history(item.title,offset):
      live.titleHistory(item.artRef,account.healthToken,offset),sessionError);
  }
  // Metadata can arrive after playback has started. Keep the active chapter
  // and visited markers tied to the same stories when the deck grows.
  function installChapters(d){
    const old=scenes(d);
    const labels=old.map(s=>s.label);
    if(d.moreChapters) d.retrospective=d.moreChapters;
    if(d.nextCollector) d.collector=d.nextCollector;
    delete d.nextCollector;
    if(d.nextRabbit) d.rabbitHole=d.nextRabbit;
    delete d.nextRabbit;
    delete d.moreChapters;
    const updated=scenes(d);
    const map=i=>updated.findIndex(s=>s.label===labels[i]);
    const seen=seenChapters(), before=[...seen];
    seen.clear();
    for(const i of before) if(map(i)>=0) seen.add(map(i));
    if(!state.cut&&map(state.scene)>=0) state.scene=map(state.scene);
  }
  function refreshChapters(d){
    if(state.panel&&state.panel!=='chapters') return;
    const shelf=$('.moments'), active=document.activeElement;
    const selected=(state.panel||shelf?.contains(active))?active?.dataset:null;
    const cmd=state.panel?'goto':'moment';
    const label=selected?.cmd===cmd?scenes(d)[Number(selected.value)]?.label:null;
    if(d.moreChapters||d.nextRabbit||d.nextCollector) installChapters(d);
    const focus=label?`[data-cmd=${cmd}][data-value="${scenes(d).findIndex(s=>s.label===label)}"]`:
      state.panel?'[data-cmd=chapters]':selected?.cmd?.startsWith('highlights-')?`[data-cmd=${selected.cmd}]`:'[data-cmd=browse]';
    if(state.panel) return render({animate:false,focus});
    if(shelf) shelf.outerHTML=chapterShelf(d);
    if(selected) $(focus)?.focus({preventScroll:true});
  }
  async function loadChapters(d){
    const id=requestId;
    try {
      const chapters=await live.retrospective(state.year,state.scope,account.healthToken);
      if(id!==requestId||payload!==d) return;
      d.moreChapters=chapters;
      refreshChapters(d);
      if(!state.panel) setMood($('.hero'),d,features(d).find(item=>item.kind===state.feature));
      else if(state.panel==='story'){
        const scene=playerScenes(d)[state.scene];
        setMood($('.screen'),{retrospective:chapters},scene?.cover||scene?.backdrop);
      }
    }catch(error){
      if(id===requestId&&payload===d) sessionError(error);
    }
  }
  async function loadSpotlight(d){
    if(demo||!d.spotlight||d.spotlight.pending||d.spotlight.counts||d.spotlight.error) return;
    const titles=d.highlights.titles.filter(t=>t.artRef).slice(0,20);
    const id=requestId;
    d.spotlight={pending:true};
    try{
      const {titles:rows}=await live.spotlight(titles.map(t=>t.artRef));
      if(id!==requestId||payload!==d) return;
      d.spotlight=studio.rank(titles,rows);
      const story=rabbit.find(d,rows);
      if(story) d.nextRabbit=story;
      refreshChapters(d);
    }catch(error){
      if(id!==requestId||payload!==d) return;
      if(error.status===401) return showLogin();
      if(error.status===409){clearSession();return route()}
      d.spotlight={error:true};
    }
    for(const node of root.querySelectorAll('[data-studio]')) node.outerHTML=studio.metadata(node.dataset.studio,d,state);
  }
  async function loadMemories(d){
    const id=requestId;
    try{
      const data=await live.onThisDay(state.scope,account.healthToken);
      if(id!==requestId||payload!==d) return;
      d.memories=data;
      const node=$('[data-anniversary]');
      if(node) node.innerHTML=studio.anniversary(data);
    }catch(error){
      if(id!==requestId||payload!==d) return;
      if(error.status===401) return showLogin();
      if(error.status===409){clearSession();return route()}
      // Memories are optional. A provider outage should never interrupt a recap.
    }
  }

  function rollStep(index,focus=''){
    const last=credits.count(wrapped())-1;
    state.reel=Math.max(0,Math.min(index,last));
    if(state.reel===last) paused=true;
    elapsed=state.reel===last?duration:0;
    render({reset:true,focus:focus||':is([data-cmd=pause],[data-cmd=roll-replay])'});
  }
  async function loadGenres(d){
    if(demo||d.creditTags!==undefined) return;
    const refs=credits.refs(d);
    if(!refs.length) return;
    d.creditTags=null;
    const id=requestId;
    let rows=[];
    try{
      rows=(await live.genres(refs)).genres;
    }catch(error){
      if(id!==requestId||payload!==d) return;
      if(error.status===401) return showLogin();
      if(error.status===409){clearSession();return route()}
    }
    if(id!==requestId||payload!==d) return;
    d.creditTags=new Map(refs.map((ref,i)=>[ref,rows[i]||[]]));
    const el=$('.roll-genres');
    if(el) el.innerHTML=credits.genreList(d);
  }

  let posterFilm;
  const stillFinale=()=>reduced.matches||!motion||!theme.animated;
  function startCredits(opener){
    elapsed=0;paused=reduced.matches||!theme.animated;
    state.reel=0;
    void loadGenres(wrapped());
    openPanel('credits',opener);
  }
  function timeline(){
    cancelAnimationFrame(raf);
    const segment=$('.segments .active');
    if(!segment) return;
    const roll=state.panel==='credits'&&motion&&theme.animated&&!reduced.matches?$('.credit-roll'):null;
    const countdown=state.panel==='story'&&state.cut?$('.playback [data-left]'):null;
    const finale=state.panel==='story'&&$('.poster-finale');
    const span=state.opening?7500:finale?window.ReViewFinale.duration:countdown?60000/(playerScenes(wrapped()).length-1):duration;
    let progress='';
    let last = performance.now();
    const update = now => {
      if(!root.isConnected) return;
      idleControls(now);
      if(!document.hidden&&!paused) elapsed += Math.max(0,Math.min(countdown?1000:100,now-last));
      last=now;
      const current=pct(Math.min(elapsed,span),span);
      if(current!==progress) segment.style.setProperty('--progress',progress=current);
      if(finale) posterFilm?.draw(elapsed);
      if(countdown){
        const remaining=Math.max(0,Math.ceil((60000-state.scene*span-elapsed)/1000));
        const time=Math.floor(remaining/60)+':'+pad(remaining%60);
        if(countdown.textContent!==time) countdown.textContent=time;
      }
      // The credits fade independently of the idle controls.
      if(roll) roll.classList.toggle('roll-ending',!paused&&elapsed>=duration-500);
      if(!paused){
        if(elapsed>=span){
          if(state.panel==='credits') rollStep(state.reel+1);
          else if(finale) startCredits($('[data-cmd=credits]'));
          else jump(state.scene+1,countdown?elapsed-span:0);
        }
        else raf=requestAnimationFrame(update);
      }
    };
    update(last);
  }
  function togglePlay(){
    const t=$('[data-cmd=pause]');
    if(!t) return;
    paused=!paused;
    showControls();
    t.innerHTML=icon(paused?'play':'pause');
    t.setAttribute('aria-label',paused?'Play':'Pause');
    syncMotion();
    timeline();
  }
  function countUp(scope=root){
    if(reduced.matches||!theme.animated) return;
    const elements = [...scope.querySelectorAll('[data-number]')];
    if(!elements.length) return;
    const start=performance.now();
    for(const el of elements){
      const parts=el.dataset.number.replaceAll(',','').match(/^([#+-]?)([0-9.]+)(%?)$/);
      if(!parts||parts[1]==='#') continue;
      const frame=now=>{
        if(!el.isConnected) return;
        const progress=Math.min(1,Math.max(0,(now-start)/650));
        const count=Number(parts[2])*(1-(1-progress)**3);
        el.textContent=progress===1?el.dataset.number:parts[1]+fmt(parts[2].includes('.')?count:Math.floor(count))+parts[3];
        if(progress<1) requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
    }
  }
  const reveal = new IntersectionObserver(items=>{
    for(const entry of items){
      if(!entry.isIntersecting) continue;
      entry.target.classList.add('in');
      countUp(entry.target);
      const section=entry.target.closest('[data-scene]');
      if(section && state.panel==='scroll'){
        const index=Number(section.dataset.scene),d=wrapped();
        markVisited(index);
        playback.mark(d,scrollScenes,index,false,null);
      }
      reveal.unobserve(entry.target);
    }
  },{threshold:.12});
  function bindCharts(){
    for(const chart of root.querySelectorAll('.chart')){
      const readout=chart.nextElementSibling;
      const initial=chart.querySelector('.bar.active');
      const initialText=readout.textContent;
      let active=initial, pinned=initial?.getAttribute('aria-pressed')==='true'?initial:null;
      // The gold bar, its label and the readout always describe the same value.
      function show(bar){
        if(bar===active) return;
        active?.classList.remove('active');
        active=bar;
        active?.classList.add('active');
        readout.textContent=active?.getAttribute('aria-label')||initialText;
      }
      const reset=()=>show(pinned||initial);
      const preview=e=>show(e.target.closest('.bar')||pinned||initial);
      chart.addEventListener('pointerover',preview);
      chart.addEventListener('pointerleave',reset);
      chart.addEventListener('focusin',preview);
      chart.addEventListener('focusout',reset);
      chart.addEventListener('click',e=>{
        const bar=e.target.closest('.bar');
        if(!bar) return;
        pinned?.setAttribute('aria-pressed','false');
        pinned=pinned===bar?null:bar;
        pinned?.setAttribute('aria-pressed','true');
        show(bar);
      });
    }
  }
  function applyTheme(){
    root.style.setProperty('--gold',theme.accent);
    root.style.setProperty('--round',theme.corners+'px');
    root.classList.toggle('rv-modern',theme.display==='Modern');
    root.classList.toggle('rv-still',!theme.animated);
    root.classList.toggle('classic-title',!theme.spotlight);
    root.classList.toggle('gold-light',!theme.lights);
    root.classList.toggle('no-rail',!theme.rail);
    if(!theme.animated&&!paused) togglePlay();
    if(!theme.animated) setRotation(false);
    syncMotion();
    if(state.panel==='card') prepareCard();
  }
  function restore(saved){
    const s = saved?.privateContent;
    if(!s||s.version!==1||s.start!==root.dataset.start) return;
    lastSaved=JSON.stringify(s);
    quizRun=null;
    tour?.restore(s.example);
    const identities = sample.years[2026].stories;
    state = {...defaults};
    if(account.years.includes(s.year)) state.year=s.year;
    if(dataYears().includes(s.dataYear)) state.dataYear=s.dataYear;
    if(Object.hasOwn(identities,s.viewer)) state.viewer=String(s.viewer);
    if(demo&&s.playback&&wrapped()){
      const {resume,spoilers,collapsed,finished}=s.playback;
      wrapped().playback={spoilers:!!spoilers,collapsed:!!collapsed,finished:!!finished,
        resume:typeof resume?.chapter==='string'?resume:null};
    }
    if(Number.isInteger(s.highlightPage)&&s.highlightPage>0) state.highlightPage=s.highlightPage;
    if(demo?.prices&&/^[A-Z]{3}$/.test(s.prices?.currency)&&
        ['ticket','popcorn','drink'].every(k=>Number.isFinite(s.prices[k])&&s.prices[k]>=0&&s.prices[k]<=9999.99)){
      const {ticket,popcorn,drink,currency}=s.prices;
      Object.assign(demo.prices,{ticket,popcorn,drink,currency});
    }
    state.popcorn=s.popcorn===true;
    state.drink=s.drink===true;
    if(Object.hasOwn(pages,s.page)&& (s.page!=='admin'||admin())) state.page=s.page;
    if(s.media==='movies') state.media=s.media;
    if(['shows','movies'].includes(s.feature)) state.feature=s.feature;
    if(typeof s.rotate==='boolean') state.rotate=s.rotate && !reduced.matches;
    if(Object.hasOwn(boardTabs,s.board)) state.board=s.board;
    if(Number.isInteger(s.unit)&&units[s.unit]) state.unit=s.unit;
    if(typeof s.motion==='boolean') motion=s.motion&&!reduced.matches;
    pickerMode=s.picker==='list'?'list':'map';
    if(Array.isArray(s.visited)) visited.set(state.viewer+'-'+state.year,new Set(s.visited.filter(i=>Number.isInteger(i)&&i>=0&&i<64)));
    if(Object.hasOwn(artPreviews,s.start)&&Object.hasOwn(artPreviews,s.preview)&&Number.isInteger(s.frame)&&artPreviews[s.preview].levels[s.frame]){
      state.panel='workloads';state.preview=s.preview;state.index=s.frame;
    }
    if(state.page==='home'&&wrapped()?.plays&&Number.isInteger(s.scene)){
      state.panel='story';
      if(s.pickerOpen) state.panel='chapters';
      state.highlights=root.dataset.start==='chapter-preview'&&s.highlights===true;
      state.cut=!state.highlights&&!s.pickerOpen&&s.cut===true;
      state.role=s.role;state.country=s.country;state.person=s.person;state.playIndex=s.playIndex;
      state.scene=s.scene;
      if(Number.isInteger(s.bingeIndex)&&wrapped().binge?.titles?.[s.bingeIndex]) state.bingeIndex=s.bingeIndex;
    }
    if(s.warmup&&tour) state.panel='warmup';
    const attempt=s.attempt;
    if(state.panel==='story'&&!state.cut&&Number.isSafeInteger(attempt?.seed)&&attempt.seed>=0){
      const rounds=quiz.rounds(wrapped(),attempt.seed);
      const answers=rounds.map((_,i)=>[-1,0,1,2].includes(attempt.answers?.[i])?attempt.answers[i]:null);
      quizRun={rounds,answers,seed:attempt.seed,index:attempt.index};
    }
    paused=true;elapsed=0;
  }
  function remember(){
    if(!embedded || !window.openai?.setWidgetState) return;
    const {page,year,media,viewer,unit,board,dataYear} = state;
    const modelContent = {view:page,year,section:state.panel||media};
    if(page==='data') Object.assign(modelContent,{year:dataYear,section:'Data streamed'});
    if(page==='home'){
      modelContent.viewer=wrapped().user.name;
      if(!playback.locked(wrapped())){
        modelContent.mostWatched=mostWatched(wrapped())?.title||null;
        modelContent.backdrop=features(wrapped()).find(x=>x.kind===state.feature)?.title||null;
      }
    }
    const privateContent = {version:1,start:root.dataset.start,page,year,dataYear,media,viewer,unit,board,feature:state.feature,rotate:state.rotate,motion,picker:pickerMode,visited:[...seenChapters()]};
    if(tour) privateContent.example=tour.example();
    if(demo&&wrapped()?.playback) privateContent.playback=wrapped().playback;
    if(demo?.prices) privateContent.prices={...demo.prices};
    if(state.popcorn) privateContent.popcorn=true;
    if(state.drink) privateContent.drink=true;
    if(state.highlightPage) privateContent.highlightPage=state.highlightPage;
    if(state.panel==='warmup') privateContent.warmup=true;
    if(state.panel==='chapters'){
      Object.assign(privateContent,{pickerOpen:true,scene:state.scene});
      modelContent.section='Chapter '+pickerMode;
    }
    if(openPeek>=0 && state.panel==='' && wrapped()?.[media]?.top[openPeek]){
      modelContent.quickView=wrapped()[media].top[openPeek].title;
      privateContent.peek=openPeek;
    }
    if(state.panel==='workloads'){
      const preview=artPreviews[state.preview];
      modelContent.section=preview.label;
      modelContent.illustration=preview.levels[state.index].name;
      modelContent.motion=motion;
      privateContent.preview=state.preview;
      privateContent.frame=state.index;
    }
    if(state.panel==='story'){
      const chapter=playerScenes(wrapped())[state.scene].label;
      modelContent.section=chapter;
      if(quizRun){
        const {seed,answers,index}=quizRun;
        if(index>=0) modelContent.section='Quiz';
        privateContent.attempt={seed,answers:[...answers],index};
      }
      if(chapter==='Biggest binge') modelContent.title=wrapped().binge.titles?.[state.bingeIndex||0]?.title;
      Object.assign(privateContent,{scene:state.scene,highlights:!!state.highlights,bingeIndex:state.bingeIndex||0,
        cut:!!state.cut,role:state.role,person:state.person,country:state.country,playIndex:state.playIndex});
    }
    lastSaved=JSON.stringify(privateContent);
    window.openai.setWidgetState({modelContent,privateContent}).catch(()=>{});
  }
  function top(){
    if(embedded) (document.getElementById('premiere-tour')||root).scrollIntoView({block:'start',behavior:'instant'});
    else window.scrollTo({top:0,behavior:'instant'});
  }
  // Match Watchpath's fade over the first 175px of artwork. Other pages use the solid end of the range.
  function updateGlass(){
    if(state.page!=='home'||state.panel) return;
    const mast=$('header.mast');
    if(!mast) return;
    const progress=String(Math.min(1,Math.max(0,window.scrollY/175)));
    if(mast.style.getPropertyValue('--nav-progress')!==progress) mast.style.setProperty('--nav-progress',progress);
  }
  window.addEventListener('scroll',updateGlass,{passive:true});
  function render({reset=false,animate=true,focus='',save=true}={}){
    openPeek=-1;
    cancelAnimationFrame(raf);
    posterFilm?.stop();
    posterFilm=null;
    reveal.disconnect();
    const d=wrapped(), year=demo?.years[state.year];
    if(state.panel!=='story') state.opening=false;
    if((d?.moreChapters||d?.nextRabbit||d?.nextCollector)&&['','chapters','story'].includes(state.panel)) installChapters(d);
    if(!state.panel) quizRun=null;
    let body;
    if(demo&&state.panel==='warmup') body=warmup('Loading your '+state.year+' Re-View…');
    else if(demo&&state.panel==='workloads') body=illustrationPreview();
    else if(state.panel==='profiles') body=profiles();
    else if(state.page==='logout') body=signedOut();
    else if(state.panel==='credits') body=credits.page(d,state.reel,paused);
    else if(state.panel==='card') body=cardPage(d);
    else if(state.panel==='scroll') body=continuous(d);
    else if(state.panel==='story'||state.panel==='chapters') body=player(d);
    else if(state.panel==='poster') body=detailsPage(d);
    else{
      const content = state.page==='archive'?library.archive(demo?sampleLibrary().archive():payload,me().name,state.year):
        state.page==='compare'?comparisonPage():state.page==='admin'&&admin()?adminPage(demo?year.admin:payload):
        state.page==='leaderboard'?leaderboard(demo?year.board:payload):state.page==='data'?dataPage(demo?demo.data:payload):home(d);
      const warning=payload?.warning?`<p class="pad source-warning" role="status">${esc(payload.warning)}</p>`:'';
      body=header()+'<main>'+warning+content+'</main>'+footer();
    }
    root.innerHTML=body;
    const stage=state.panel==='story'&&$('.poster-finale');
    if(stage){
      const urls=reel.posterItems(d).map(tileURL).filter(Boolean);
      posterFilm=window.ReViewFinale.mount(stage,urls,stillFinale());
      if(!posterFilm) stage.classList.add('logo-only');
    }else if(state.panel==='story'&&!paused&&$('.playback [data-cmd=play-finale]')){
      // Warm just the first batch during the summary so a cold library
      // can fill the opening frame without delaying the chapter change.
      for(const src of reel.posterItems(d).slice(0,5).map(tileURL).filter(Boolean)){
        const img=new Image();
        img.fetchPriority='low';
        img.src=src;
      }
    }
    if(paused||quizRun?.index>=0||!['story','credits'].includes(state.panel)) showControls();
    if(quizRun?.index>=0) focus=quizRun.answers[quizRun.index]==null?'[data-cmd=quiz-answer]':'[data-cmd=quiz-next]';
    if(embedded) root.querySelectorAll('button,select,summary').forEach(el=>el.classList.add('cursor-interaction'));
    syncMotion();
    scheduleRotation();
    window.ReViewProjector?.mount(root);
    bindCharts();
    if(state.panel==='scroll'){
      root.querySelectorAll('.scene').forEach(section=>reveal.observe(section));
    }else if(animate) countUp();
    if(reset) top();
    updateGlass();
    if(focus) $(focus)?.focus({preventScroll:true});
    if(state.panel==='card') prepareCard();
    if(state.panel==='story'||state.panel==='credits') timeline();
    if(save) remember();
  }
  function jump(index,carry=0,explore){
    state.explorePosters=explore;
    if(state.opening){state.opening=false;index=0}
    const blend=state.panel==='story'&&index!==state.scene&&motion&&theme.animated&&!reduced.matches;
    const previous=blend?$('.playback > :is(.photo,.wash),.playback .chapter-art'):null;
    // Illustrations are positioned inside the text layout. Keep their screen
    // coordinates during the dissolve, even when the next scene has no art.
    let artStyle;
    if(previous?.classList.contains('chapter-art')){
      const box=previous.getBoundingClientRect(),screen=$('.playback').getBoundingClientRect();
      const {maskImage,maskComposite}=getComputedStyle(previous);
      artStyle={width:box.width+'px',height:box.height+'px',top:(box.top-screen.top)+'px',
        left:(box.left-screen.left)+'px',maskImage,maskComposite};
    }
    state.scene=index;state.panel='story';elapsed=carry;
    render({reset:!embedded&&window.scrollY>0,focus:':is([data-cmd=pause],[data-cmd=next],[data-cmd=credits]):not(:disabled)'});
    const screen=blend&&$('.playback');
    if(!screen) return;
    screen.classList.add('projecting');
    if(previous){
      const dissolve=document.createElement('div');
      dissolve.className='dissolve';
      dissolve.setAttribute('aria-hidden','true');
      if(artStyle){
        previous.className='old-art';
        previous.querySelector('canvas')?.remove();
        Object.assign(previous.style,artStyle);
      }else previous.className=previous.classList.contains('wash')?'old-wash':'old-photo';
      dissolve.append(previous);
      screen.append(dissolve);
      dissolve.addEventListener('animationend',e=>{if(e.target===dissolve) dissolve.remove()});
    }
  }
  // One response belongs to one route. Discard slower requests after switching years or users.
  function clearSession(){
    posterFilm?.stop();
    posterFilm=null;
    quizRun=null;
    scrollScenes=null;
    chapterLoads=[];
    showControls();
    window.ReViewProjector?.clear(root);
    clearDevice();
    stopRotation();
    requestId++;
    account=null;payload=null;cardFile=null;servers=null;health=null;
    root.classList.toggle('multi-server',false);
    visited.clear();missingLogos.clear();openPeek=-1;
    state={...defaults,page:'logout'};
    cancelAnimationFrame(raf);
  }
  function showLogin(error=''){
    clearSession();
    showOpening(signedOut(error));
  }
  function loadError(error){
    if(error.status===401) return showLogin('Your session expired. Sign in again to continue.');
    root.innerHTML=(account?header():'')+`<section class="loading" role="alert">
      <h2>Couldn’t load your Re-View</h2><p>${esc(error.message)}</p>
      ${button('retry','Try again','refresh','action primary')}</section>`;
  }
  async function selectDataYear(year,focus,reset=false){
    if(state.page!=='data'||(year!==null&&!dataYears().includes(year))) return;
    if(hasSilo()&&year===null) return;
    state.dataYear=year;
    if(demo) return render({animate:false,focus,reset});
    if(!payload||hasSilo()) return loadPage(focus);
    // The full bandwidth series is already available. Only records need a new request.
    const id=++requestId;
    payload={...payload,year,records:null,loadingRecords:true};
    render({animate:false,focus,reset});
    try{
      const result=await live.load('data',year,state.scope);
      if(id!==requestId) return;
      if((result.year??null)===year) payload.records=result.records;
    }catch(error){
      if(id!==requestId) return;
      if(error.status===401) return showLogin();
    }
    payload.loadingRecords=false;
    const section=$('.server-records');
    if(section) section.innerHTML=serverRecords(payload);
  }
  async function loadGuide(refresh=false){
    const data=payload, id=requestId;
    if(demo||state.page!=='home'||!data?.guideToken||!data.watchpath) return;
    if(refresh&&(data.watchpath.loading||data.watchpath.updating)) return;
    const saved=data.watchpath;
    let canReuse=saved.year===state.year&&!saved.loading&&!saved.unavailable;
    if(refresh){
      data.watchpath={...saved,updating:true,cached:false};
      const el=$('.watchpath');
      if(el) el.outerHTML=window.ReViewWatchpath(data.watchpath,{esc,icon,cover});
    }
    let result;
    try{
      result=await live.watchpath(state.year,data.guideToken,refresh);
    }catch(error){
      if(id!==requestId||payload!==data) return;
      if(error.status===401) return showLogin();
      if(error.status===409){clearSession();return route()}
      result={url:saved.url,unavailable:true};
      if(error.status>=400&&error.status<500) canReuse=false;
    }
    if(id!==requestId||payload!==data) return;
    // Keep an already authorized shelf visible if Watchpath is still
    // starting up after a redeploy. Never hide a request to reconnect.
    if(result.unavailable&&canReuse)
      result={...saved,updating:false,cached:true};
    showGuide(data,result,refresh);
  }
  function showGuide(data,result,refresh){
    data.watchpath=result;
    if(result.completed?.length||data.collector?.completed?.length){
      data.nextCollector=result;
      refreshChapters(data);
    }
    const guides=$('[data-guides]');
    if(guides) guides.innerHTML=library.guides(result);
    const el=$('.watchpath');
    if(!el) return;
    el.outerHTML=window.ReViewWatchpath(result,{esc,icon,cover});
    if(refresh) $('[data-cmd=refresh-guide]')?.focus({preventScroll:true});
  }
  let health=null;
  async function checkHealth(refresh=false){
    const el=$('#connection-health'), id=requestId;
    if(!account?.healthToken||!el||health?.loading||state.page!=='settings') return;
    health={...health,loading:true};
    if(refresh) el.innerHTML=window.ReViewHealth(health,{icon,esc});
    let result;
    try{
      result=await live.health(account.healthToken,refresh);
    }catch(error){
      if(id!==requestId) return;
      if(error.status===401) return showLogin();
      result={error:true};
    }
    if(id!==requestId||state.page!=='settings') return;
    health=result;
    el.innerHTML=window.ReViewHealth(health,{icon,esc});
    if(refresh&&document.activeElement===document.body) $('[data-cmd=refresh-health]')?.focus({preventScroll:true});
  }
  function resetComparison(){
    state.to=state.year;
    state.from=account.years.find(y=>y<state.to)??account.years.find(y=>y!==state.to)??state.to;
  }
  function comparisonPage(){
    const {from,to,viewer}=state;
    const pair=demo?{left:demo.years[from]?.stories[viewer],right:demo.years[to]?.stories[viewer]}:payload;
    return compareYears({years:account.years,from,to,...pair,scope:serverName()});
  }
  async function comparisonData(){
    const load=year=>live.load('home',year,state.scope,account.compareToken);
    if(state.from===state.to) return {};
    const [left,right]=await Promise.all([load(state.from),load(state.to)]);
    return {left,right};
  }
  function changeComparison(side,year){
    if(state.page!=='compare'||!payload&&!demo) return;
    const focus=side?'[data-compare='+side+']':'[data-cmd=compare-swap]';
    if(side){
      if(!['from','to'].includes(side)||!account.years.includes(year)||state[side]===year) return;
      if(year!==state[side==='from'?'to':'from']){
        state[side]=year;
        if(!demo) return loadPage(focus);
        return render({focus,animate:false});
      }
    }
    [state.from,state.to]=[state.to,state.from];
    if(!demo) [payload.left,payload.right]=[payload.right,payload.left];
    render({focus,animate:false});
  }
  function enrichHome(data){
    if(live.onThisDay) void loadMemories(data);
    if(data.plays&&live.retrospective) chapterLoads.push(loadChapters(data));
    if(data.spotlight) chapterLoads.push(loadSpotlight(data));
    if(data.guideToken&&(data.watchpath?.loading||data.watchpath?.updating)) chapterLoads.push(loadGuide());
  }
  // Only swap a dashboard when it is safe to do so. Never interrupt a
  // screening, account prompt, open title, or unsaved account changes.
  let nextUpdate=0, polling=false;
  const idleHome=()=>account?.healthToken && state.page==='home' && !state.panel && !document.hidden &&
    payload?.updated && !playback.settle() && !payload.watchpath?.updating && !payload.watchpath?.loading &&
    openPeek<0 && !$('dialog[open],details[open],.popover:not([hidden]),input:focus,select:focus');
  async function updateHistory(){
    if(polling||Date.now()<nextUpdate||!idleHome()) return;
    const id=requestId,old=payload;
    polling=true;
    try{
      const fresh=await live.load('home',state.year,state.scope,undefined,account.healthToken);
      if(id!==requestId||old!==payload||!idleHome()) return;
      nextUpdate=Date.now()+600000;
      const changed=['plays','totalSeconds','warning','elapsedDays'].some(key=>old[key]!==fresh[key]) ||
        old.server?.rank!==fresh.server?.rank || old.server?.seconds!==fresh.server?.seconds ||
        JSON.stringify(old.playback)!==JSON.stringify(fresh.playback);
      if(!changed){
        old.updated=fresh.updated;
        const status=$('.reel-updates');
        if(status) status.outerHTML=reel.updates(old.updated);
        if(old.guideToken && (fresh.watchpath?.loading||fresh.watchpath?.updating)) await loadGuide();
        else if(fresh.watchpath) showGuide(old,fresh.watchpath,false);
        return;
      }
      if(fresh.warning&&!old.warning) return; // A transient outage shouldn't replace a complete recap.
      ++requestId;
      payload=fresh;
      fresh.collector=fresh.watchpath;
      chapterLoads=[];
      if(account.tmdbEnabled&&fresh.highlights?.titles?.some(t=>t.artRef)&&live.spotlight) fresh.spotlight={};
      const focused=document.activeElement?.dataset?.cmd;
      render({animate:false,focus:focused?'[data-cmd="'+focused+'"]':''});
      enrichHome(fresh);
    }catch(error){
      if(id===requestId&&!sessionError(error)) nextUpdate=Date.now()+120000;
    }finally{polling=false}
  }
  async function loadPage(focus='',offerLink=false){
    stopRotation();
    state.highlightPage=0;
    chapterLoads=[];
    missingLogos.clear();
    state.feature='';
    const id=++requestId;
    cancelAnimationFrame(raf);
    reveal.disconnect();
    payload=null;
    if(state.page==='data'&&hasSilo()&&!state.dataYear) state.dataYear=state.year;
    const message=state.page==='archive'?'Opening your archive…':state.page==='compare'?'Comparing your years…':state.page==='data'?'Loading streaming data…':'Loading your '+state.year+' Re-View…';
    root.innerHTML=header()+warmup(message);
    top();
    try{
      if(playback.settle()) await playback.settle();
      if(id!==requestId) return;
      const data=state.page==='archive'?await live.archive(state.scope,account.healthToken):
        state.page==='compare'?await comparisonData():await live.load(state.page,state.page==='data'?state.dataYear:state.year,state.scope,undefined,account.healthToken);
      if(id!==requestId) return;
      payload=data;
      if(state.page==='archive'){
        account.years=[...new Set([...account.years,...data.years.map(y=>y.year)])].sort((a,b)=>b-a);
      }
      if(state.page==='home'){
        data.collector=data.watchpath;
        if(account.tmdbEnabled&&data.highlights?.titles?.some(t=>t.artRef)&&live.spotlight) data.spotlight={};
        state.role=state.country=state.person=state.playIndex=state.eraMonth=undefined;
      }
      render({reset:true,focus});
      if(state.page==='home'&&location.hash==='#extras'&&!focus) $('.feature-links')?.scrollIntoView({block:'start'});
      // Start hero image requests before optional metadata work.
      if(state.page==='home'){
        nextUpdate=Date.now()+600000;
        enrichHome(data);
      }
    }catch(error){
      if(id!==requestId) return;
      // On retry, re-read the session before requesting any more personal data.
      if(['archive','compare','home'].includes(state.page)&&error.status===409) clearSession();
      return loadError(error);
    }
    if(offerLink&&id===requestId) offerAccountLink();
  }
  function changeScope(next){
    if(!servers||!['all','plex','silo'].includes(next)||next===state.scope) return;
    if(next==='plex'&&['home','compare','archive'].includes(state.page)&&state.viewer.startsWith('silo:')) return;
    state.scope=next;
    state.breakdown=false;
    return loadPage('.source-picker select');
  }
  async function route({linkError='',linked=false,unlinked=false,offerLink=false,reconnected=false}={}){
    if(device) return cancelDevice();
    // Re-read the current session on entry and exit. Another tab may have
    // signed out, linked or unlinked since the previous recap was loaded.
    const settingsTransition=state.page==='settings'||location.hash==='#settings';
    const fromChoice=state.page==='silo-choice';
    const previous=settingsTransition&&account?{id:account.id,year:state.year,scope:state.scope,dataYear:state.dataYear}:null;
    if(settingsTransition||fromChoice||state.page==='accounts'||location.hash==='#accounts') clearSession();
    const id=++requestId;
    if(!account){
      root.innerHTML=warmup('Connecting to Re-View…');
      try{
        if(playback.settle()) await playback.settle();
        if(id!==requestId) return;
        const profile=await live.connect();
        if(id!==requestId) return;
        if(!profile) return showLogin();
        loginSpoilers=undefined;
        account=profile;
        if(profile.linkError){
          linkError=profile.linkError;
          history.replaceState(null,'',location.pathname+'#accounts');
        }
        linked=linked||profile.linkComplete;
        reconnected=reconnected||profile.reconnected===true;
        offerLink=offerLink||profile.offerLink===true;
        state={...defaults,year:account.years[0],viewer:account.id};
        if(previous?.id===account.id&&previous.year>=2000&&previous.year<=account.years[0]){
          if(!account.years.includes(previous.year)) account.years.push(previous.year);
          state.year=previous.year;
          state.dataYear=previous.dataYear;
        }
        if(account.siloEnabled){
          state.scope=previous?.id===account.id&&previous.scope||'all';
          servers=window.ReViewProfiles({state,accountAction,button,avatar,icon,fmt,many,hours,esc,rank,labelValue});
          root.classList.toggle('multi-server',true);
        }
      }catch(error){if(id===requestId) showLogin(error.message);return}
    }
    if(location.hash==='#accounts'&&canManage()) return accountPage(linkError);
    if(location.hash==='#settings'&&account.settingsToken){
      state.page='settings';
      root.innerHTML=header()+window.ReViewSettings(account,{icon,esc,button,accountAction,spoilerControl:playback.spoilerControl})+footer();
      top();
      $('#settings-title')?.focus({preventScroll:true});
      if(account.healthToken) void checkHealth();
      return;
    }
    // Hold off on even requesting the recap until the viewer decides.
    // A failed Silo approval rechecks the session and leaves a way to skip.
    const ask=offerLink&&!linked&&!linkError&&!unlinked&&!reconnected;
    if((ask||fromChoice&&linkError)&&offerSilo()) return siloChoice(linkError);
    state.accountNotice=linkError?esc(linkError):reconnected?'Account verified for franchise progress.':
      linked&&account.linked?'Plex and Silo linked. Your recap now includes both.':
      unlinked&&!account.linked?'Accounts unlinked. Your recaps are separate again.':'';
    const [page] = location.hash.slice(1).split('/');
    const target=['compare','archive'].includes(page)||Object.hasOwn(pages,page)&&(page!=='admin'||admin())?page:'home';
    if(state.scope==='plex'&&['home','compare','archive'].includes(target)&&state.viewer.startsWith('silo:')) state.scope='all';
    if(target==='compare'&&state.page!=='compare') resetComparison();
    Object.assign(state,{page:target,panel:'',scene:0,index:0,bingeIndex:0,cut:false});
    paused=true;elapsed=0;
    return loadPage('',ask&&account.provider==='silo');
  }
  function go(page){
    quizRun=null;
    if(!demo){
      const hash=page==='home'?'':page;
      if(location.hash.slice(1)===hash) return route();
      location.hash=hash;
      return;
    }
    paused=true;elapsed=0;
    if(page==='compare') resetComparison();
    Object.assign(state,{page,panel:'',scene:0,index:0,feature:'',highlights:false,cut:false,bingeIndex:0});
    render({reset:true});
  }
  let returnTo='', beforePanel='', scrollBefore=0, homeFocus='', chapterScroll=0;
  let expanded=[];
  function openPanel(panel,opener=document.activeElement){
    if(!state.panel){
      expanded=[...root.querySelectorAll('details')].map(e=>e.open);
      scrollBefore=window.scrollY;
      const {cmd,value}=opener?.dataset||{};
      homeFocus=cmd==='moment'?`[data-cmd=moment][data-value="${value}"]`:['browse','cut','quiz-start','resume','forget'].includes(cmd)?`[data-cmd=${cmd}]`:'[data-cmd=play]';
    }
    beforePanel=state.panel;
    if(['scroll','chapters'].includes(beforePanel)) chapterScroll=window.scrollY;
    returnTo=opener?.dataset?.cmd||'';
    state.panel=panel;
    render({reset:true,focus:panel==='credits'?'[data-cmd=pause]':'[data-cmd=back]'});
  }
  function closePanel(){
    paused=true;
    const from = state.panel;
    state.panel=['card','credits'].includes(from)&&['story','scroll','chapters'].includes(beforePanel)?beforePanel:'';
    if(from==='credits') elapsed=state.panel==='story'&&playerScenes(wrapped())[state.scene]?.finale?9600:0;
    if(!state.panel){
      if(from==='scroll'){
        const sections=[...root.querySelectorAll('[data-scene]')];
        const current=sections.findIndex(el=>el.getBoundingClientRect().bottom>=window.innerHeight/2);
        const end=sections.at(-1)?.getBoundingClientRect().bottom<=window.innerHeight+2;
        if(end||current>=0) playback.mark(wrapped(),scrollScenes,end?sections.length-1:current,false,null);
        scrollScenes=null;
      }
      quizRun=null;state.highlights=state.cut=false;state.bingeIndex=0;state.explorePosters=undefined;
    }
    const target=from==='poster'&&returnTo!=='feature'?`[data-cmd=poster][data-value="${state.index}"]`:
      (['story','chapters','scroll'].includes(from)?homeFocus:returnTo?`[data-cmd="${returnTo}"]`:'');
    beforePanel='';
    render({animate:false,focus:target});
    if(!state.panel) root.querySelectorAll('details').forEach((el,i)=>el.open=!!expanded[i]);
    if(!embedded) window.scrollTo({top:state.panel==='story'?0:['scroll','chapters'].includes(state.panel)?chapterScroll:scrollBefore,behavior:'instant'});
  }
  function hideAccount(){
    const menu=$('.popover');if(!menu) return;
    menu.hidden=true;
    $('[data-cmd=account]').setAttribute('aria-expanded','false');
  }
  function stepPoster(delta){
    const count=wrapped()[state.media].top.length;
    state.index=(state.index+delta+count)%count;
    render({focus:delta>0?'[data-cmd=posternext]':'[data-cmd=posterprev]'});
  }
  document.addEventListener('visibilitychange',()=>{
    scheduleRotation();
    $('.opening-screen')?.classList.toggle('suspended',document.hidden);
    if(state.panel==='story'||state.panel==='credits'){
      if(document.hidden) cancelAnimationFrame(raf);
      else timeline();
    }
  });
  function setMotion(on){
    motion=on;
    const control=$('[data-cmd=motion]');
    if(control){
      control.setAttribute('aria-pressed',String(motion));
      control.querySelector('svg').outerHTML=icon(motion?'pause':'play');
    }
    syncMotion();
  }
  reduced.addEventListener?.('change',e=>{
    if(e.matches){setRotation(false);setMotion(false)}
  });
  root.addEventListener('load',e=>{
    const img=e.target;
    if(img.matches?.('.photo img,.roll-backdrop img,.wash img,.chapter-art img')) window.ReViewProjector?.refresh(root);
    if(img.matches?.('.title-logo')) img.classList.add('ready');
    if(img.matches?.('.jacket .cover img')){
      try{posterAccent(img)}catch{/* Colour sampling may be blocked by browser privacy settings. */}
    }
  },true);
  root.addEventListener('error',e=>{
    const img=e.target;
    if(img.matches?.('.portrait img')){img.remove();return}
    if(!img.matches?.('.photo img,.roll-backdrop img,.avatar img,.wash img,.cover img,.chapter-art img,.title-logo,.still-art img,.step-art img,.archive-cover img,.library-dialog header img,.reel-footage img')) return;
    if(img.matches('.title-logo')) missingLogos.add(img.getAttribute('src'));
    const illustration=img.closest('.chapter-art');
    if(illustration){
      illustration.parentElement.classList.remove('illustrated');
      illustration.remove();
      return;
    }
    if(img.dataset.poster){
      const {poster}=img.dataset;
      delete img.dataset.poster;
      img.classList.add('poster-wash');
      img.src=poster;
      return;
    }
    const layer=img.closest('[data-scene-art]');
    img.remove();
    window.ReViewProjector?.refresh(root);
    // No backdrop or poster for this title. Keep the other title on screen.
    const reel=$('.reel');
    if(layer && reel){
      reel.hidden=true;
      stopRotation();
      const other=$('[data-scene-art] img');
      if(other) selectFeature(other.parentElement.dataset.sceneArt);
    }
  },true);
  function chooseCountry(node,code){
    if(state.panel==='story'&&!paused) togglePlay();
    state.country=code;
    node.closest('[data-studio]').outerHTML=studio.metadata('world',wrapped(),state);
    $('[data-origin]')?.focus({preventScroll:true});
    remember();
  }
  root.addEventListener('change',e=>{
    if(e.target.matches('[data-origin]')) return chooseCountry(e.target,e.target.value);
    if(e.target.dataset?.compare) return changeComparison(e.target.dataset.compare,Number(e.target.value));
    if(e.target.matches('.viewer-settings input')){
      window.updateReviewSettings(e.target.form);
      e.target.form.querySelector('.settings-status').textContent='';
      return;
    }
    if(state.panel==='card'&&e.target.dataset?.card){
      const key=e.target.dataset.card;
      if(key==='design') state.card.design=e.target.value;
      if(key==='privacy') state.card.privacy=e.target.checked;
      if(key==='chapter') state.card.chapterIndex=Number(e.target.value);
      return render({animate:false,focus:`[data-card="${key}"]`});
    }
    if(servers&&e.target.matches('.source-picker select')) return changeScope(e.target.value);
    if(!e.target.matches('.year select')) return;
    if(state.page==='data') return selectDataYear(Number(e.target.value)||null,'.year select');
    state.year=Number(e.target.value);
    state.highlightPage=0;
    state.feature='';
    if(!demo) return loadPage('.year select');
    render({reset:true,focus:'.year select'});
  });
  window.addEventListener('resize',()=>{if(openPeek>=0) dismissPeek()});
  document.addEventListener('focusin',e=>{
    if(openPeek>=0 && !e.target.closest?.('.jacket')?.querySelector('.quick')) dismissPeek();
  });
  document.addEventListener('click',e=>{
    if(!e.target.closest?.('.account')) hideAccount();
    if(openPeek>=0&&!e.target.closest?.('.quick,.peek')){dismissPeek();remember()}
  });
  async function saveSettings(form){
    const {displayName,anonymous,tasteTwin}=form.elements;
    const submit=form.querySelector('button[type=submit]'), status=form.querySelector('.settings-status');
    if(submit.disabled) return;
    const data={settingsToken:account.settingsToken,displayName:displayName.value,anonymous:anonymous.checked,tasteTwin:tasteTwin.checked};
    const current=account;
    submit.disabled=displayName.disabled=anonymous.disabled=tasteTwin.disabled=true;
    status.textContent='Saving…';
    try{
      const result=await live.saveSettings(data);
      if(current!==account) return;
      account.settings=result.settings;
      account.settingsToken=result.settingsToken;
      displayName.value=result.settings.displayName;
      status.textContent='Changes saved.';
    }catch(error){
      if(current!==account) return;
      if(error.status===401) return showLogin('Your session expired. Sign in again to continue.');
      status.textContent=error.message;
    }finally{
      submit.disabled=anonymous.disabled=false;
      window.updateReviewSettings(form);
    }
  }
  async function savePrices(form){
    const btn=form.querySelector('button[type=submit]'),status=form.querySelector('[role=status]');
    if(!admin()||btn.disabled) return;
    const data=new FormData(form);
    const prices=Object.fromEntries(['currency','ticket','popcorn','drink'].map(key=>
      [key,key==='currency'?data.get(key):Number(data.get(key))]));
    btn.disabled=true;
    status.textContent='Saving…';
    try{
      if(demo){
        Object.assign(demo.prices,prices);
        remember();
      }
      else {
        const page=payload;
        const saved=await live.savePrices(prices,account.healthToken);
        if(page===payload) page.prices=saved.prices;
      }
      status.textContent='Cinema prices saved.';
    }catch(error){
      if(!sessionError(error)) status.textContent=error.message||'Could not save prices.';
    }finally{btn.disabled=false}
  }
  root.addEventListener('submit',e=>{
    if(e.target.matches('.box-prices')&&state.page==='admin'){
      e.preventDefault();
      return savePrices(e.target);
    }
    if(e.target.matches('.viewer-settings')&&state.page==='settings'){
      e.preventDefault();
      return saveSettings(e.target);
    }
    if(!e.target.matches('.silo-pin')) return;
    e.preventDefault();
    if(!device?.selected?.hasPin) return;
    const input=e.target.elements.pin;
    const pin=input.value;
    input.value='';
    if(pin) return authorizeProfile(pin);
  });
  root.addEventListener('click',async e=>{
    if(wakeTap&&e.detail){
      wakeTap=false;
      e.preventDefault();
      return;
    }
    const country=e.target.closest('[data-country]');
    if(country?.dataset?.country) return chooseCountry(country,country.dataset.country);
    const t=e.target.closest('button');
    if(!t||t.disabled) return;
    if(embedded&&state.page==='admin'&&t.form?.matches('.box-prices')){
      // The embedded preview can validate inputs but cannot submit forms.
      e.preventDefault();
      if(t.form.reportValidity()) await savePrices(t.form);
      return;
    }
    const {cmd,value}=t.dataset;
    if(cmd==='poster-mode'||cmd==='more-posters'){
      if(state.panel==='story'&&!paused) togglePlay();
      if(cmd==='poster-mode') return reel.changeView(t,value);
      const group=t.closest('.poster-overview');
      const query=group.querySelector('.reel-search').value;
      const previous=t.previousElementSibling;
      t.outerHTML=reel.tiles(reel.posterItems(wrapped()),query,Number(value));
      previous?.nextElementSibling?.focus({preventScroll:true});
      return;
    }
    if(cmd==='box-extra'){
      if(state.panel==='story'&&!paused) togglePlay();
      encore.toggle(wrapped(),state,t);
      return remember();
    }
    if(cmd==='resume'||cmd==='forget') return resumeRecap(cmd==='forget');
    if(cmd==='spoilers'){
      if(state.page==='settings'){
        const on=!account.playback?.spoilers;
        t.disabled=true;
        const ok=await playback.change(null,{spoilers:on});
        if(!t.isConnected) return;
        t.disabled=false;
        if(ok){
          $('.playback-note').textContent='';
          t.outerHTML=playback.spoilerControl(on,'action minor');
          $('.playback-settings button')?.focus({preventScroll:true});
        }
        return;
      }
      const d=wrapped();
      playback.change(d,{spoilers:!d.playback?.spoilers});
      return render({reset:true,focus:playback.locked(d)?'[data-cmd=spoilers]':'.cuts button'});
    }
    if(cmd?.startsWith('highlights-')){
      const d=wrapped(),shelf=$('.moments');
      if(cmd==='highlights-toggle') playback.change(d,{collapsed:!d.playback?.collapsed});
      else if(shelf){
        const {page,pages}=shelf.dataset;
        state.highlightPage=(Number(page)+Number(pages)+(cmd==='highlights-next'?1:-1))%Number(pages);
      }
      if(shelf){
        shelf.outerHTML=chapterShelf(d);
        $(`[data-cmd=${cmd}]`)?.focus({preventScroll:true});
        remember();
      }else render({animate:false});
      return;
    }
    if(cmd==='dismiss-library') return t.closest('dialog').close();
    if(cmd==='open-year'&&state.page==='archive'){
      state.year=Number(value);
      return go('home');
    }
    if(cmd==='after'){
      if(state.panel==='credits'&&!paused) togglePlay();
      const d=wrapped();
      return library.after(d,()=>demo?sampleLibrary().recommendations(d):
        live.recommendations(state.year,state.scope,account.healthToken),sessionError);
    }
    if(cmd==='history') return showHistory({title:t.dataset.title,artRef:t.dataset.ref});
    if(cmd==='era-month'){
      if(state.panel==='story'&&!paused) togglePlay();
      return eras.selectMonth(wrapped(),state,t);
    }
    if(cmd==='retry-spotlight'){
      const d=wrapped();
      if(d.spotlight?.pending) return;
      if(state.panel==='story'&&!paused) togglePlay();
      d.spotlight={};
      const section=t.closest('[data-studio]');
      section.outerHTML=studio.metadata(section.dataset.studio,d,state);
      return loadSpotlight(d);
    }
    if(cmd==='role'||cmd==='person'||cmd==='marathon'){
      if(state.panel==='story'&&!paused) togglePlay();
      if(cmd==='marathon'){
        state.playIndex=Number(value);
        t.closest('.marathon').outerHTML=studio.timeline(wrapped().highlights.marathon,state);
      }else{
        if(cmd==='role'){state.role=value;state.person=null}
        else state.person=Number(value);
        t.closest('[data-studio]').outerHTML=studio.metadata('chair',wrapped(),state);
      }
      $(`[data-cmd="${cmd}"][data-value="${value}"]`)?.focus({preventScroll:true});
      return remember();
    }
    if(cmd==='refresh-guide') return loadGuide(true);
    if(cmd==='refresh-health') return checkHealth(true);
    if(cmd==='compare-swap') return changeComparison();
    if(cmd==='credits'&&state.page==='home'&&wrapped()?.plays) return startCredits(t);
    if(cmd==='play-finale'||cmd==='restart-finale'||cmd==='explore-posters'){
      const explore=cmd==='explore-posters';
      paused=explore||stillFinale();
      const index=playerScenes(wrapped()).findIndex(scene=>scene.finale);
      if(index<0) return;
      if(state.panel==='scroll'){scrollScenes=null;top()}
      jump(index,0,explore);
      if(explore) $('[data-cmd=play-finale]')?.focus({preventScroll:true});
      return;
    }
    if(state.panel==='credits'){
      if(cmd==='roll-step') return rollStep(Number(value),'.segments .active');
      if(cmd==='roll-replay'){paused=false;return rollStep(0)}
      if(cmd==='roll-prev'||cmd==='roll-next') return rollStep(state.reel+(cmd==='roll-next'?1:-1));
    }
    if(cmd==='reconnect-plex'&&!demo&&account?.reconnectPlex&&account.linkToken){
      const id=requestId;
      t.disabled=true;
      try { await live.reconnectPlex(account.linkToken); }
      catch(error){
        if(id!==requestId) return;
        if(error.status===401) return showLogin('Your session expired. Sign in again to continue.');
        if(state.page!=='settings') return route({linkError:error.message});
        t.disabled=false;
        const status=$('#connection-health .settings-status');
        if(status) status.textContent=error.message||'Couldn’t reconnect Plex. Please try again.';
      }
      return;
    }
    if(cmd==='peek'){quickView(t,Number(value));remember();return}
    if(cmd==='unpeek'){dismissPeek(true);remember();return}
    if(cmd==='switchfeature'){
      const next=$('.shot[aria-pressed=false]');
      if(next){setRotation(false);selectFeature(next.dataset.value);remember()}
      return;
    }
    if(cmd==='moment'||cmd==='browse'){
      paused=true;elapsed=0;state.highlights=state.cut=false;state.bingeIndex=0;
      state.scene=cmd==='moment'?Number(value):([...seenChapters()].at(-1)??0);
      if(cmd==='moment'&&scenes(wrapped())[state.scene]?.finale) paused=stillFinale();
      return openPanel(cmd==='moment'?'story':'chapters',t);
    }
    if(cmd==='layout'){
      pickerMode=value;return render({animate:false,focus:`[data-cmd=layout][data-value="${value}"]`});
    }
    if(cmd==='motion'){
      setMotion(!motion);
      return remember();
    }
    if(cmd==='dismiss-trailer') return t.closest('dialog').close();
    if(cmd==='trailer') return watchTrailer(t);
    if(state.page==='logout'&&cmd==='login-spoilers'){
      loginSpoilers=loginSpoilers===false;
      t.setAttribute('aria-checked',String(loginSpoilers));
      const note=$('#spoiler-help span');
      if(note) note.textContent=loginHint();
      return;
    }
    if(cmd==='home-silo'&&state.page==='home'&&!device&&offerSilo()) return startHomeLink();
    if(state.page==='silo-choice'&&!device){
      if(cmd==='add-silo'&&offerSilo()) return startDevice(true);
      if(cmd==='skip-silo') return skipSilo();
    }
    if(!demo&&state.page==='logout'&&cmd==='silo-start'&&live.siloEnabled&&!device) return startDevice();
    if(device){
      if(cmd==='silo-cancel') return cancelDevice();
      if(cmd==='silo-back'){device.selected=null;return chooseSiloProfile()}
      if(cmd==='silo-profile'&&device.profiles?.[value]){
        device.selected=device.profiles[value];
        return device.selected.hasPin?chooseSiloProfile():authorizeProfile();
      }
      return;
    }
    if(!demo&&cmd==='login'){
      root.querySelectorAll('.providers button,.signin-switch,.watch-trailer').forEach(el=>{el.disabled=true});
      try{await live.signIn(loginSpoilers)}catch(error){showLogin(error.message)}
      return;
    }
    if(!demo&&cmd==='logout'){
      t.disabled=true;
      try{
        await live.signOut();
        history.replaceState(null,'',location.pathname);
        showLogin();
      }catch(error){loadError(error)}
      return;
    }
    if(cmd==='retry') return route();
    if(cmd==='account'){
      const menu=$('.popover');
      menu.hidden=!menu.hidden;t.setAttribute('aria-expanded',String(!menu.hidden));return;
    }
    hideAccount();
    if(cmd==='accounts'&&canManage()) return go('accounts');
    if(cmd==='settings'&&!demo&&account?.settingsToken) return go('settings');
    if(state.page==='accounts'&&canManage()){
      if(cmd==='link-start'&&(!account.linked||account.reconnectLibrary)&&account.linkToken) return startDevice(true);
      if(cmd==='unlink-confirm'||cmd==='unlink-back'){
        state.confirmUnlink=cmd==='unlink-confirm'&&account.linked;
        return accountPage();
      }
      if(cmd==='unlink'&&account.linkToken) return unlink();
    }
    if(servers){
      if(cmd==='scope') return changeScope(value);
      if(cmd==='toggle-split'){
        state.breakdown=!state.breakdown;
        $('.watch-detail').hidden=!state.breakdown;
        t.setAttribute('aria-expanded',String(state.breakdown));
        return;
      }
    }
    if(demo&&cmd==='switchart'&&state.panel==='workloads'){
      state.preview=state.preview==='transcode-preview'?'graveyard-preview':'transcode-preview';
      if(!embedded) window.history?.replaceState(null,'','#'+state.preview);
      return render({animate:false,focus:'[data-cmd=switchart]'});
    }
    if(demo&&cmd==='workload'&&state.panel==='workloads'&&artPreviews[state.preview].levels[Number(value)]){
      state.index=Number(value);
      return render({animate:false,focus:`[data-cmd=workload][data-value="${state.index}"]`});
    }
    if(cmd==='home'&&state.page==='logout') return;
    if(Object.hasOwn(pages,cmd)||['archive','compare','logout'].includes(cmd)) return go(cmd);
    if(cmd==='data-year'||(cmd==='bar'&&value)){
      const year=Number(value)||null;
      const clear=cmd==='bar'&&year===state.dataYear;
      return selectDataYear(clear?null:year,year&&!clear?`[data-cmd=bar][data-value="${year}"]`:'.year select',cmd==='data-year');
    }
    if(cmd==='top') return top();
    if(cmd==='latest'){state.year=Number(value);return go(state.page)}
    if(cmd==='media'){
      dismissPeek();
      state.media=value;
      for(const b of t.parentElement.children) b.setAttribute('aria-pressed',String(t===b));
      $('.posters').outerHTML=topTitles(wrapped());
      remember();return;
    }
    if(cmd==='unit'||cmd==='board'){
      state[cmd]=cmd==='unit'?Number(value):value;
      render({animate:false,focus:`[data-cmd="${cmd}"][data-value="${value}"]`});return;
    }
    if(cmd==='refresh'){
      const status=$('.refresh-status');
      t.disabled=true;
      if(!demo){
        status.textContent='Refreshing data…';
        try{
          await live.refresh();
          if(!t.isConnected) return;
          await loadPage('[data-cmd=refresh]');
          const current=$('.refresh-status');
          if(current) current.textContent='Data refreshed.';
        }catch(error){
          if(error.status===401) return showLogin();
          t.disabled=false;status.textContent=error.message;
        }
        return;
      }
      status.textContent='Refreshing demo data…';
      setTimeout(()=>{
        if(!t.isConnected) return;
        render({focus:'[data-cmd=refresh]'});
        $('.refresh-status').textContent='Sample data refreshed. No connection to Tautulli.';
      },520);return;
    }
    if(cmd==='backdrop'){
      setRotation(false);
      selectFeature(value);
      remember();return;
    }
    if(cmd==='rotate'){setRotation(!state.rotate);remember();return}
    if(demo&&cmd==='signin'){
      const primary=state.page==='logout';
      state={...defaults,year:primary?defaults.year:state.year,viewer:value};
      if(primary) playback.change(wrapped(),{spoilers:loginSpoilers??wrapped().playback?.spoilers??true});
      loginSpoilers=undefined;
      return go('home');
    }
    if(demo&&cmd==='profiles') return openPanel('profiles');
    if(cmd==='feature'){state.media=value;state.index=0;return openPanel('poster')}
    if(cmd==='poster'){
      state.index=Number(value);
      const item=wrapped()[state.media].top[state.index];
      if((!e.detail||e.target.matches?.('.cover, .cover *'))&&t.classList?.contains('poster')&&(item.artRef||demo))
        return showHistory(item);
      return openPanel('poster');
    }
    if(cmd==='posterprev'||cmd==='posternext') return stepPoster(cmd==='posternext'?1:-1);
    if(cmd==='back') return closePanel();
    if(cmd==='quiz-start') return startQuiz();
    if(cmd?.startsWith('quiz-')) return quizStep(cmd,value);
    if(cmd==='play'||cmd==='cut'){
      quizRun=null;
      if(state.panel!=='story') state.cut=cmd==='cut';
      paused=reduced.matches||!theme.animated;elapsed=0;state.scene=0;state.bingeIndex=0;
      if(state.panel==='story') return jump(0);
      state.opening=!state.cut&&!paused&&motion;
      return openPanel('story');
    }
    if(cmd==='pause') return togglePlay();
    if(cmd==='award'||cmd==='month-pick'||cmd==='source-month'){
      if(state.panel==='story'&&!paused) togglePlay();
      if(cmd==='source-month'){
        const group=t.closest('.journey');
        group.querySelectorAll('button').forEach(el=>el.setAttribute('aria-pressed',el===t));
        group.querySelector('[role=status]').textContent=t.getAttribute('aria-label');
      }else if(cmd==='award'){
        state.award=Number(value);
        const group=t.closest('.vault');
        group.outerHTML=collection.achievements(wrapped(),state.award,group.classList.contains('award-chapter'));
        $(`[data-cmd=award][data-value="${state.award}"]`)?.focus({preventScroll:true});
      }else{
        state.month=Number(value);
        t.closest('.poster-year').outerHTML=collection.posterYear(wrapped().highlights.calendar,state.month);
        $(`[data-cmd=month-pick][data-value="${state.month}"]`)?.focus({preventScroll:true});
      }
      return;
    }
    if(cmd==='binge'){
      if(!paused) togglePlay();
      state.bingeIndex=Number(value);
      const group=t.closest('.binge-posters');
      group.querySelectorAll('button').forEach(el=>el.setAttribute('aria-pressed',el===t));
      group.querySelector('figcaption').innerHTML=bingeCaption(wrapped().binge.titles[state.bingeIndex]);
      remember();
      return;
    }
    if(cmd==='scroll'){
      state.panel='scroll';paused=true;
      return render({reset:true,focus:'[data-cmd=back]'});
    }
    if(cmd==='advance'){
      $('[data-scene="'+value+'"]').scrollIntoView({block:'start',behavior:reduced.matches||!theme.animated?'instant':'smooth'});
      return;
    }
    if(cmd==='chapters'){
      if(state.highlights||state.cut){
        const label=playerScenes(wrapped())[state.scene].label;
        state.highlights=state.cut=false;
        state.scene=scenes(wrapped()).findIndex(s=>s.label===label);
      }
      if(state.panel==='scroll'){
        const current=[...root.querySelectorAll('[data-scene]')].find(el=>el.getBoundingClientRect().bottom>180);
        state.scene=Number(current?.dataset.scene||0);
      }
      state.panel=state.panel==='chapters'?'story':'chapters';paused=state.panel==='chapters'||reduced.matches||!theme.animated;
      return render({reset:true,focus:'[data-cmd=chapters]'});
    }
    if(cmd==='next'||cmd==='prev'||cmd==='goto'){
      if(state.panel==='chapters'){
        top();
        if(cmd==='goto'&&playerScenes(wrapped())[Number(value)]?.finale) paused=stillFinale();
      }
      if(cmd==='next'&&state.panel==='story'&&$('.finale-screen')) return startCredits(t);
      return jump(cmd==='goto'?Number(value):state.scene+(cmd==='next'?1:-1));
    }
    if(cmd==='card'){
      paused=true;
      let chapterIndex=value==null?-1:Number(value);
      if(chapterIndex>=0){
        const d=wrapped(), label=playerScenes(d)[chapterIndex]?.label;
        chapterIndex=shareChapters(d).findIndex(s=>s.label===label);
      }
      state.card={design:'classic',privacy:true,chapterIndex};
      return openPanel('card',t);
    }
    if(cmd==='download') return saveFile();
    if(cmd==='expand'){
      const image=new Image();
      image.src=$('canvas').toDataURL('image/png');image.alt=$('canvas').getAttribute('aria-label');
      $('.share').outerHTML=`<div class="expanded">${image.outerHTML}</div>`;
      return;
    }
    if(cmd==='share'&&cardFile){
      try{await navigator.share({files:[cardFile],title:'My Re-View'})}
      catch(err){if(err.name!=='AbortError'&&$('.status')) $('.status').textContent='Use Save image to share this card.'}
    }
  });
  root.addEventListener('input',e=>{
    if(!e.target.matches?.('.reel-search')) return;
    const grid=e.target.closest('.poster-overview').querySelector('.mosaic');
    grid.innerHTML=reel.tiles(reel.posterItems(wrapped()),e.target.value);
    grid.scrollTop=0;
  });
  for(const name of ['focusin','pointerdown','wheel']) root.addEventListener(name,e=>{
    if(state.panel==='story'&&!paused&&e.target.closest?.('.poster-switch,.pilot-list,.reel-cabinet')) togglePlay();
  },{passive:true});
  document.addEventListener('keydown',e=>{
    showControls();
    if($('dialog[open]')) return;
    if(device&&e.key==='Escape'){e.preventDefault();return cancelDevice()}
    if(state.page==='silo-choice'&&e.key==='Escape'){e.preventDefault();return skipSilo()}
    if(state.page==='accounts'&&e.key==='Escape'){
      e.preventDefault();
      if(state.confirmUnlink){state.confirmUnlink=false;return accountPage()}
      return go('home');
    }
    if(e.defaultPrevented||e.metaKey||e.ctrlKey||e.altKey||e.target.matches('select,input')) return;
    if(eras.monthKey(e)) return;
    if(e.key==='Escape'){
      if(openPeek>=0){dismissPeek(true);remember();return}
      if($('.popover:not([hidden])')){hideAccount();$('[data-cmd=account]').focus()}
      else if(state.panel) closePanel();
      return;
    }
    if(state.panel==='story'&&quizRun?.index>=0){
      if(e.key==='ArrowRight') $('[data-cmd=quiz-next]')?.click();
      if(/^[123]$/.test(e.key)) quizStep('quiz-answer',Number(e.key)-1);
      return;
    }
    if(state.panel==='story'||state.panel==='credits'){
      if(e.key==='ArrowRight'||e.key==='ArrowLeft'){
        const prefix=state.panel==='credits'?'roll-':'';
        e.preventDefault();$('[data-cmd='+prefix+(e.key==='ArrowRight'?'next':'prev')+']').click();
      }
      if(e.key===' '&&!e.target.closest('button')){e.preventDefault();togglePlay()}
    }
    if(state.panel==='poster'&&['ArrowRight','ArrowLeft'].includes(e.key)) stepPoster(e.key==='ArrowRight'?1:-1);
  });
  function startPreview(slug){
    if(!slug) return;
    if(slug==='archive'){state={...defaults,page:slug};return}
    if(Object.hasOwn(artPreviews,slug)){
      state={...defaults,panel:'workloads',preview:slug};
      paused=true;elapsed=0;
      return;
    }
    if(slug==='chapter-preview'){
      state={...defaults,panel:'story',highlights:true};
      elapsed=0;
      paused=true;
      return;
    }
    if(/^data(?:\/\d{4})?$/.test(slug)){
      const year=Number(slug.split('/')[1]);
      state={...defaults,page:'data',dataYear:dataYears().includes(year)?year:null};
      return;
    }
    if(account.years.includes(Number(slug))){
      state={...defaults,year:Number(slug)};
      return;
    }
    const chapters=scenes(sample.years[defaults.year].stories[defaults.viewer]);
    const index=chapters.findIndex(s=>s.label.toLowerCase().replaceAll(' ','-')===slug);
    if(index<0) return;
    state={...defaults,panel:'story',scene:index};
    elapsed=0;
    paused=true;
  }
  if(!demo){
    window.setInterval?.(updateHistory,60000);
    document.addEventListener('visibilitychange',updateHistory);
    // A back/forward cache snapshot can outlive a session or contain a pending
    // profile PIN. Drop it before freezing and recheck the cookie on restore.
    window.addEventListener('pagehide',e=>{
      if(e.persisted){clearSession();root.innerHTML=''}
    });
    window.addEventListener('pageshow',e=>{if(e.persisted) return route()});
    window.addEventListener('hashchange',route);
    route();
    return;
  }
  const start=embedded?root.dataset.start:location.hash.slice(1);
  if(['premiere','encore','reel','finale'].includes(start)&&window.ReViewTour){
    tour=window.ReViewTour({start,root,defaults,scenes,startQuiz,getQuiz:()=>quizRun,
      show(next){
        quizRun=null;
        state={...defaults,...next};
        paused=(!next.opening&&!next.autoplay)||reduced.matches;elapsed=0;
        render({reset:true});
      }});
    if(start==='premiere') startPreview('your-perfect-movie-night');
    if(start==='reel'||start==='finale'){
      startPreview('your-year-in-posters');
      state.explorePosters=start==='reel';
      paused=start==='reel'||stillFinale();
    }
  }else startPreview(start);
  if(embedded) restore(window.openai?.widgetState);
  if(!embedded) window.addEventListener('hashchange',()=>{
    if(!location.hash) return go('home');
    startPreview(location.hash.slice(1));
    render({reset:true});
  });
  render({save:false});
  function restorePreview(saved){
    const i=saved?.privateContent?.peek;
    if(!Number.isInteger(i)) return;
    const el=$('.peek[data-value="'+i+'"]');
    if(el) quickView(el,i);
  }
  if(embedded) restorePreview(window.openai?.widgetState);
  applyTheme();
  window.addEventListener('openai:set_globals',e=>{
    const saved=e.detail?.globals?.widgetState;
    if(saved?.privateContent&&JSON.stringify(saved.privateContent)!==lastSaved){
      restore(saved);render({save:false,animate:false});restorePreview(saved);
    }
  });
  if(globalThis.Tweak){
    const panel=new Tweak({container:root,onChange:applyTheme});
    panel.addToggle(theme,'spotlight',{label:'Spotlight title art'});
    panel.addToggle(theme,'lights',{label:'Poster colours'});
    panel.addToggle(theme,'rail',{label:'Chapter highlights'});
    panel.addColorPicker(theme,'accent',{label:'Accent',reference:'--gold'});
    panel.addSelect(theme,'display',{label:'Headline',options:['Condensed','Modern']});
    panel.addSlider(theme,'corners',{min:0,max:18,step:1,unit:'px',label:'Corner radius'});
    panel.addToggle(theme,'animated',{label:'Motion & autoplay'});
  }
})();
