// These scenes use only the selected account’s recap. The optional concessions are local to the player.
window.ReViewEncore = ({esc,button,icon,kicker,cover,fmt,many})=>{
  const date=value=>new Date(value+'T12:00').toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'});
  const title=item=>`<b>${esc(item.title)}</b>`;
  function doubleFeature({first,second,day,gapSeconds}){
    const label='The unexpected double feature';
    const gap=Math.round(gapSeconds/60);
    const poster=item=>`<figure>${cover(item)}
      <figcaption>${title(item)}${item.year?` <small>${esc(item.year)}</small>`:''}</figcaption></figure>`;
    return {label,glyph:'movies',items:[first,second],cover:first,backdrop:second,
      detail:first.genre+' → '+second.genre,description:first.title+' → '+second.title,
      content:()=>`<div class="encore encore-pair">
        <div>${kicker(label)}
          <h1 class="display${Math.max(first.genre.length,second.genre.length)>11?' encore-long':''}">${esc(first.genre)}
            <span class="gold">${icon('arrow')}${esc(second.genre)}</span></h1>
          <p>You finished both films ${gapSeconds<60?'back to back':`with about ${many(gap,'minute')} between them`}.</p>
          <span class="aside">${icon('calendar')}${date(day)}</span>
        </div>
        <div class="encore-films">${poster(first)}${poster(second)}
          <i aria-hidden="true">${icon('arrow')}</i></div>
      </div>`};
  }
  function comeback(item){
    const label='The comeback tour',gap=many(item.days,'day');
    return {label,glyph:'refresh',cover:item,backdrop:item,detail:gap+' away',description:item.title,
      content:()=>`<div class="encore encore-return">
        <div>${kicker(label)}
          <h1 class="display"><span class="gold">${fmt(item.days)}</span> days</h1>
          <p>Your longest break from a series ended when you came back to ${title(item)}.</p>
          <div class="encore-dates"><span><small>Last played</small>${date(item.start)}</span>
            <i aria-hidden="true">${icon('arrow')}</i><span><small>Back on</small>${date(item.end)}</span></div>
        </div>
        <div class="encore-dial">
          <svg aria-hidden="true" viewBox="0 0 300 300" fill="none" stroke="currentColor">
            <circle cx="150" cy="150" r="141" opacity=".5" stroke-width="8" pathLength="480" stroke-dasharray="1 3"/>
            <circle cx="150" cy="150" r="141" stroke-width="15" pathLength="360" stroke-dasharray="1 29"/>
            <path d="M66 54A127 127 0 1 1 23 150" stroke-width="2"/>
            <path d="M12 161l11-12 11 12" stroke-linecap="round" stroke-linejoin="round" stroke-width="3"/>
            <circle cx="66" cy="54" r="5" fill="currentColor"/>
          </svg>${cover(item)}
        </div>
      </div>`};
  }
  function hiddenGem(item,year){
    const {viewers,audience}=item;
    const label='The hidden gem',detail=fmt(viewers)+' of '+fmt(audience);
    return {label,glyph:'star',cover:item,backdrop:item,detail:detail+' viewers',description:item.title,
      content:()=>`<div class="encore encore-gem">
        <div>${kicker(label)}
          <h1 class="display"><span class="gold">${fmt(viewers)}</span> of ${fmt(audience)}</h1>
          <p>${viewers===1?'Only you':`You and ${many(viewers-1,'other')}`} finished ${title(item)}.</p>
          <span class="aside">${many(audience,'viewer')} finished at least one movie in ${esc(year)}.</span>
        </div>
        <div class="encore-jewel">
          <svg aria-hidden="true" viewBox="0 0 320 320" fill="none" stroke="currentColor">
            <path d="M160 4 282 60l32 86-154 170L6 146l32-86Z M6 146h308M38 60l122 256L282 60H38 M6 146 160 4l154 142 "/>
            <path fill="currentColor" d="M43 32q0 26 19 28-19 0-19 28 0-28-19-28 19-2 19-28M283 119q0 23 16 24-16 0-16 24 0-24-16-24 16-1 16-24M70 208q0 15 11 16-11 0-11 16 0-16-11-16 11-1 11-16"/>
          </svg>${cover(item)}
        </div>
      </div>`};
  }

  // Prices arrive as decimals. Multiply integer cents before formatting each total.
  const extras={popcorn:'Popcorn',drink:'Drink'};
  const names={ticket:'Ticket',...extras};
  let currency,money;
  function quote(d,state){
    const p=d.prices,plays=d.movies?.plays;
    if(!Number.isSafeInteger(plays)||plays<1||!/^[A-Z]{3}$/.test(p?.currency)||
      !Object.keys(names).every(k=>Number.isFinite(p[k])&&p[k]>=0&&p[k]<=9999.99)) return;
    if(currency!==p.currency){
      currency=p.currency;
      money=new Intl.NumberFormat('en-GB',{style:'currency',currency,minimumFractionDigits:2,maximumFractionDigits:2});
    }
    let cents=0;
    const rows=Object.entries(names).map(([key,name])=>{
      const unit=Math.round(100*p[key]),enabled=key==='ticket'||!!state[key];
      const subtotal=unit*plays;
      if(enabled) cents+=subtotal;
      return {key,name,unit:money.format(unit/100),subtotal:enabled?money.format(subtotal/100):'—'};
    });
    return {plays,rows,total:money.format(cents/100)};
  }
  const symbols={
    popcorn:'M5 10h14l-2 11H7L5 10Zm4 1 1 9m5-9-1 9M6 10a3 3 0 0 1 1-6 3.2 3.2 0 0 1 6-1 2.7 2.7 0 0 1 5 2 2.7 2.7 0 1 1 0 5',
    drink:'M5 8h14l-1.6 13H6.6L5 8Zm-1 0h16m-7 0 2-6h4M10 12l.5 5',
  };
  function extra(key,state){
    return button('box-extra',`<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      stroke-linecap="round" stroke-linejoin="round" stroke-width="1.7"><path d="${symbols[key]}"/></svg>
      ${extras[key]}<i aria-hidden="true"></i>`,'','box-extra',`aria-pressed="${!!state[key]}" data-value="${key}"`);
  }
  function receipt(q,year){
    return `<div class="box-receipt">
      <div class="box-marquee">★ <b>Re-View Cinema</b> ★</div>
      <div class="box-serial"><span>Season ${esc(year)}</span><span>${many(q.plays,'admission')}</span></div>
      <table aria-label="Estimated cinema costs">
        <thead><tr><th>Item</th><th>Each</th><th>Subtotal</th></tr></thead>
        <tbody>${q.rows.map(r=>`<tr><th scope="row">${r.name}</th><td>${r.unit}</td><td data-charge="${r.key}">${r.subtotal}</td></tr>`).join('')}</tbody>
        <tfoot><tr><th colspan="2" scope="row">Estimate</th><td data-charge="total">${q.total}</td></tr></tfoot>
      </table>
      <div class="box-barcode" aria-hidden="true"></div>
    </div>`;
  }
  function boxOffice(q,d,state){
    const label='The box office';
    return {label,glyph:'movies',detail:q.total,description:many(q.plays,'movie play')+' at cinema prices',
      preview:()=>`<i class="box-preview" aria-hidden="true"><em>★ Re-View Cinema ★</em><strong>${q.total}</strong><i class="box-barcode"></i></i>`,
      content:()=>`<div class="encore box-office">
        <div>${kicker(label)}
          <h1 class="display gold" aria-live="polite" aria-atomic="true">${q.total}</h1>
          <p>What ${many(q.plays,'movie play')} might have cost at the cinema.</p>
          <div class="box-extras" role="group" aria-label="Add one per movie play">
            ${extra('popcorn',state)}${extra('drink',state)}
          </div>
          <span class="aside">One ticket per play, plus any extras you choose.</span>
        </div>
        ${receipt(q,d.year)}
      </div>`};
  }
  function toggle(d,state,node){
    const key=node.dataset.value,scene=node.closest('.box-office');
    if(!Object.hasOwn(extras,key)||!scene) return;
    state[key]=!state[key];
    const q=quote(d,state);
    if(!q) return;
    node.setAttribute('aria-pressed',String(state[key]));
    scene.querySelector('h1').textContent=q.total;
    scene.querySelector('[data-charge="total"]').textContent=q.total;
    scene.querySelector(`[data-charge="${key}"]`).textContent=q.rows.find(r=>r.key===key).subtotal;
  }
  function admin(prices){
    if(!prices) return '';
    const currencies=Intl.supportedValuesOf?.('currency')||['EUR','USD','GBP','AUD','CAD','JPY','NZD','CHF','NOK','DKK','SEK'];
    const options=[...new Set(['EUR','USD','GBP',prices.currency,...currencies])].map(code=>
      `<option${code===prices.currency?' selected':''}>${esc(code)}</option>`).join('');
    return `<h2>Cinema prices</h2>
      <form class="box-prices box" aria-label="Cinema prices">
        <p>These prices apply to everyone’s cinema estimate. Each movie play counts as one ticket. Viewers can add popcorn and a drink.</p>
        <div class="box-fields">
          <label>Currency<select name="currency">${options}</select></label>
          ${Object.entries(names).map(([key,name])=>`<label>${name}<input required type="number" inputmode="decimal"
            name="${key}" min="0" max="9999.99" step="0.01" value="${esc(prices[key])}"></label>`).join('')}
        </div>
        <div class="cluster"><button type="submit" class="action primary">Save prices</button><span role="status"></span></div>
      </form>`;
  }
  function chapters(d,state={}){
    const {doubleFeature:pair,comeback:show}=d.retrospective||{},gem=d.highlights?.hiddenGem;
    const list=[];
    if(pair) list.push(doubleFeature(pair));
    if(show) list.push(comeback(show));
    if(gem) list.push(hiddenGem(gem,d.year));
    const q=quote(d,state);
    if(q) list.push(boxOffice(q,d,state));
    return list;
  }
  return {chapters,toggle,admin};
};
