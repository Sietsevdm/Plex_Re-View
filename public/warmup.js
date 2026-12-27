// The projector exists only for the lifetime of the loading screen. All
// motion belongs to the SVG, with no timers or synthetic progress to finish.
window.ReViewWarmup = (() => {
  const repeat=(n,make)=>Array.from({length:n},(_,i)=>make(i)).join('');
  const dust=()=>repeat(28,i=>{
    const distance=14+(i*53)%186;
    const height=181+(13+distance*.44)*Math.sin(i*17)*.81;
    return `<circle class="warmup-grain" cx="${405+distance}" cy="${height.toFixed(1)}"
      r="${[.8,1.3,1,.65,1.6][i%5]}" style="animation-delay:-${i*.67}s;animation-duration:${4+i%4}s"/>`;
  });
  const reel=(x,side)=>`<g transform="translate(${x} 85)">
    <circle cx="4" cy="2" r="52" fill="#060b0e" stroke="url(#rv-w-rim)" stroke-width="2"/>
    <circle r="52" fill="url(#rv-w-metal)" stroke="url(#rv-w-rim)" stroke-width="2"/>
    <circle r="47" fill="none" stroke="#010710" stroke-width="3"/>
    <circle r="45" fill="none" stroke="url(#rv-w-rim)" opacity=".74"/>
    <g class="warmup-reel ${side}">
      <circle r="49.5" fill="none" stroke="#d4ffff" opacity=".42" stroke-width="1.5" stroke-dasharray="1 9.03"/>
      ${repeat(6,i=>`<g transform="rotate(${i*60})">
        <circle cy="-29" r="12.25" fill="#080d12" stroke="#16252a" stroke-width="2"/>
        <path d="M-12 -29a12 12 0 0 0 24 0" fill="none" stroke="#8bbcb8" opacity=".49"/>
        <path d="M-10 -25Q0 -29 10 -25M-8 -22Q0 -25 8 -22" fill="none" stroke="#364242" opacity=".8"/>
      </g>`)}
      <circle r="13" fill="#0b141a" stroke="url(#rv-w-brass)" stroke-width="2"/>
      <circle r="7" fill="url(#rv-w-brass)"/>
      <path d="M-3.5 0h7" stroke="#372119" stroke-width="2"/>
    </g>
  </g>`;
  const machine=()=>`<svg class="warmup-machine" viewBox="0 0 640 280" aria-hidden="true" focusable="false">
    <defs>
      <linearGradient id="rv-w-rim" x1="0" y1=".15" x2="1" y2=".6">
        <stop stop-color="#6ce2d2"/><stop offset=".46" stop-color="#506872"/>
        <stop offset=".75" stop-color="#433522"/><stop offset="1" stop-color="#ffbf58"/>
      </linearGradient>
      <linearGradient id="rv-w-metal" x2=".82" y2="1">
        <stop stop-color="#376065"/><stop offset=".34" stop-color="#1b303a"/>
        <stop offset=".72" stop-color="#0e171d"/><stop offset="1" stop-color="#4f3921"/>
      </linearGradient>
      <linearGradient id="rv-w-brass" x2="0" y2="1">
        <stop stop-color="#935421"/><stop offset=".21" stop-color="#ffdc8a"/>
        <stop offset=".44" stop-color="#ee9c2a"/><stop offset=".81" stop-color="#7c3e11"/>
        <stop offset="1" stop-color="#e4a241"/>
      </linearGradient>
      <linearGradient id="rv-w-glass" x2="0" y2="1">
        <stop stop-color="#080c12"/><stop offset=".2" stop-color="#648184"/>
        <stop offset=".32" stop-color="#203137"/><stop offset=".75" stop-color="#040608"/>
        <stop offset="1" stop-color="#44341d"/>
      </linearGradient>
      <linearGradient id="rv-w-light">
        <stop stop-color="#ffefac" stop-opacity=".85"/><stop offset=".32" stop-color="#ffc05e" stop-opacity=".42"/>
        <stop offset=".78" stop-color="#f8a436" stop-opacity=".1"/><stop offset="1" stop-color="#ffb31a" stop-opacity="0"/>
      </linearGradient>
      <radialGradient id="rv-w-halo">
        <stop stop-color="#fff5c1"/><stop offset=".15" stop-color="#ffca59" stop-opacity=".73"/>
        <stop offset=".43" stop-color="#ff9506" stop-opacity=".26"/><stop offset="1" stop-color="#ff9f0e" stop-opacity="0"/>
      </radialGradient>
      <radialGradient id="rv-w-reflection">
        <stop stop-color="#6cfff1" stop-opacity=".3"/><stop offset="1" stop-color="#29e0ca" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <ellipse cx="225" cy="141" rx="219" ry="138" fill="url(#rv-w-reflection)" opacity=".4"/>
    <ellipse cx="255" cy="246" rx="215" ry="19" fill="url(#rv-w-reflection)" opacity=".52"/>
    <ellipse cx="385" cy="246" rx="142" ry="13" fill="url(#rv-w-halo)" opacity=".31"/>
    <ellipse cx="270" cy="244" rx="114" ry="6" fill="#06090d"/>
    <g stroke="url(#rv-w-rim)" stroke-width="1.5" fill="url(#rv-w-metal)">
      <path d="M211 91h16l33 58h-19zM323 91h-16l-32 58h19z"/>
      <path d="M207 220h19l-15 24h-16zM318 220h-19l15 24h16z"/>
    </g>
    <path id="rv-w-film" fill="none" d="M169 93l-14 66q-3 15 13 19l21 6M335 159l32-9q13-4 9-17l-15-58"/>
    <use href="#rv-w-film" stroke="#5d4834" stroke-width="5"/>
    <use href="#rv-w-film" class="warmup-strip" stroke="#ffce72" stroke-width="3" stroke-dasharray="2 5"/>
    ${reel(212,'feed')}${reel(324,'takeup')}
    <circle cx="167" cy="166" r="10" fill="url(#rv-w-metal)" stroke="#81bbaf"/>
    <circle cx="167" cy="166" r="3" fill="#89d9ca"/>
    <circle cx="366" cy="138" r="9" fill="url(#rv-w-metal)" stroke="#b37c44"/>
    <circle cx="366" cy="138" r="3" fill="#ffb957"/>
    <rect x="183" y="146" width="172" height="81" rx="13" fill="#080d10" stroke="url(#rv-w-rim)" stroke-width="2"/>
    <rect x="178" y="141" width="172" height="81" rx="13" fill="url(#rv-w-metal)" stroke="url(#rv-w-rim)" stroke-width="2"/>
    <rect x="185" y="149" width="157" height="65" rx="8" fill="#091014" stroke="#425052"/>
    <rect x="187" y="151" width="153" height="61" rx="7" fill="url(#rv-w-metal)" opacity=".72"/>
    ${repeat(7,i=>`<rect x="${200+i*7}" y="161" width="3.5" height="30" rx="1.75" fill="#070e12" stroke="#406468" stroke-width=".6"/>`)}
    <path d="M201 200h18" stroke="#56f6d5" stroke-linecap="round" stroke-width="4"/>
    <circle cx="227" cy="200" r="2" fill="#ffb31a"/>
    <circle cx="268" cy="181" r="11" fill="url(#rv-w-glass)" stroke="#5e7b80"/>
    <circle cx="268" cy="181" r="5" fill="#0a1116"/>
    <circle cx="309" cy="181" r="22" fill="#101315" stroke="url(#rv-w-brass)" stroke-width="3"/>
    <circle cx="309" cy="181" r="16" stroke="#b98543" stroke-dasharray="1.5 4.78" stroke-width="4" fill="url(#rv-w-metal)"/>
    <path d="M309 181l7-7" stroke="#ffda91" stroke-width="3" stroke-linecap="round"/>
    <rect x="350" y="158" width="12" height="46" rx="4" fill="url(#rv-w-brass)"/>
    <rect x="360" y="162" width="39" height="38" rx="3" fill="url(#rv-w-glass)"/>
    ${repeat(4,i=>`<rect x="${366+i*5}" y="161" width="2.5" height="40" rx="1" fill="#060c11"/>`)}
    <rect x="390" y="158" width="15" height="46" rx="4" fill="url(#rv-w-brass)"/>
    <ellipse cx="405" cy="181" rx="6" ry="21" fill="#ffc352" stroke="#4c2b11" stroke-width="3"/>
    <g class="warmup-beam" fill="url(#rv-w-light)">
      <path d="M405 164L635 38v230L405 198Z" opacity=".62"/>
      <path d="M405 168L626 77v137L405 193Z" opacity=".53"/>
      <path d="M405 176L595 108v22L405 181Z" opacity=".37"/>
      <path d="M405 182L620 221v22L405 187Z" opacity=".28"/>
      <ellipse cx="406" cy="181" rx="89" ry="78" fill="url(#rv-w-halo)"/>
      <ellipse cx="409" cy="181" rx="113" ry="3" fill="url(#rv-w-halo)"/>
      <ellipse cx="405" cy="181" rx="4" ry="19" fill="#fff9d8"/>
    </g>
    <g fill="#ffecb5">${dust()}</g>
  </svg>`;
  let artwork;
  return (brandMarkup,message)=>`<section class="loading warmup" role="status">
    ${artwork??=machine()}
    ${brandMarkup}
    <p>${message}</p>
  </section>`;
})();
