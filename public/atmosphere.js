// Transparent, silent effects over the original stills. Chapter anchors use a 768 × 512 frame.
const chapterMotion = (() => {
  'use strict';
  const {sin,cos,PI}=Math, turn=PI*2;
  const fraction=x=>x-Math.floor(x);
  const seed=i=>fraction(sin(i*12.9898+7.13)*43758.5453);
  const pulse=x=>.5+.5*sin(x);
  const cache=new Map();
  function texture(key,size,paint){
    if(!cache.has(key)){
      const buffer=document.createElement('canvas');
      buffer.width=buffer.height=size;
      const ctx=buffer.getContext('2d');
      if(!ctx) return null;
      paint(ctx,size);
      cache.set(key,buffer);
    }
    return cache.get(key);
  }

  // Cache the light falloff and irregular vapor shapes. No per-frame pixel processing.
  function glow(c,x,y,rx,ry,color,opacity){
    if(opacity<=0) return;
    const sprite=texture(color,96,(p,s)=>{
      const r=s/2, g=p.createRadialGradient(r,r,0,r,r,r);
      g.addColorStop(0,color);
      g.addColorStop(.28,color+'9c');
      g.addColorStop(.65,color+'2a');
      g.addColorStop(1,color+'00');
      p.fillStyle=g;
      p.fillRect(0,0,s,s);
    });
    c.globalAlpha=Math.min(1,opacity);
    c.drawImage(sprite,x-rx,y-ry,2*rx,2*ry);
    c.globalAlpha=1;
  }
  function vapor(c,x,y,w,h,angle,alpha,warm=false){
    const cloud=texture(warm?'steam':'mist',128,(p,s)=>{
      const pixels=p.createImageData(s,s);
      for(let y=0;y<s;y++) for(let x=0;x<s;x++){
        const i=(y*s+x)*4;
        const edge=Math.max(0,1-((x-64)**2+(y-64)**2)/4096);
        if(!edge) continue;
        let density=0;
        for(let size=32;size>=2;size/=2){
          const u=x/size, v=y/size, a=fraction(u), b=fraction(v);
          const k=Math.floor(u)+Math.floor(v)*137+size*101;
          density+=((1-b)*((1-a)*seed(k)+a*seed(k+1))
            +b*((1-a)*seed(k+137)+a*seed(k+138))-.43)*Math.sqrt(size/32);
        }
        pixels.data[i]=warm?255:154;
        pixels.data[i+1]=warm?236:195;
        pixels.data[i+2]=warm?217:223;
        pixels.data[i+3]=Math.max(0,density)*edge*edge*430;
      }
      p.putImageData(pixels,0,0);
    });
    c.save();
    c.translate(x,y);
    c.rotate(angle);
    c.globalAlpha=alpha;
    c.drawImage(cloud,-w/2,-h/2,w,h);
    c.restore();
  }

  const fanColors=['#45dfff','#31ff92','#ffb920','#ff6513','#ff3025'];
  // Curved moving blades, a stationary hub and a second, fixed grille in front.
  function fan(c,x,y,t,tier){
    const color=fanColors[tier];
    const rotor=texture('rotor'+tier,216,p=>{
      p.translate(108,108);
      p.scale(2,2);
      const shading=p.createRadialGradient(0,0,11,0,0,49);
      shading.addColorStop(0,'#00000000');
      shading.addColorStop(.23,'#06080bda');
      shading.addColorStop(.83,'#06080bb0');
      shading.addColorStop(1,'#00000000');
      p.fillStyle=shading;
      p.fillRect(-50,-50,100,100);
      const metal=p.createLinearGradient(-7,-12,10,-46);
      metal.addColorStop(0,color+'22');
      metal.addColorStop(.62,color);
      metal.addColorStop(1,color+'00');
      p.fillStyle=metal;
      for(let i=0;i<6;i++){
        p.beginPath();
        p.moveTo(-7,-13);
        p.bezierCurveTo(-22,-29,-9,-48,14,-46);
        p.quadraticCurveTo(23,-44,27,-36);
        p.bezierCurveTo(2,-39,8,-17,0,-14);
        p.closePath();
        p.fill();
        p.rotate(turn/6);
      }
    });
    const grid=texture('grid',216,p=>{
      p.translate(108,108);
      p.scale(2,2);
      p.beginPath();
      p.arc(0,0,45,0,turn);
      p.clip();
      p.beginPath();
      for(let i=-8;i<=8;i++) for(let j=-7;j<=7;j++){
        const dx=i*6.6, dy=(j+(i&1)*.5)*7.62;
        p.moveTo(dx+4.4,dy);
        for(let k=1;k<=6;k++) p.lineTo(dx+4.4*cos(k*PI/3),dy+4.4*sin(k*PI/3));
      }
      p.strokeStyle='#090c0e';
      p.lineWidth=1.05;
      p.stroke();
    });
    const speed=[.21,.52,.9,1.35,1.85][tier];
    c.save();
    c.translate(x,y);
    c.save();
    c.rotate(turn*speed*t+x);
    c.globalAlpha=[.55,.88,.86,.75,.63][tier];
    c.drawImage(rotor,-54,-54,108,108);
    c.restore();
    c.globalAlpha=.68;
    c.drawImage(grid,-54,-54,108,108);
    c.restore();
    const brightness=pulse(t*(1.9+tier)+x*.04);
    glow(c,x,y,72,65,color,.035+brightness*.11);
    glow(c,x,453,41,108,color,.04+brightness*.16);
  }

  function server(c,t,tier){
    const color=fanColors[tier];
    fan(c,364,272,t,tier);
    fan(c,509,272,t,tier);
    // Drive activity and corresponding reflections on the floor.
    for(let i=0;i<6;i++){
      const x=[363,458,559][i%3], y=(i<3?350:385)+i%3*2;
      const activity=pulse(t*(3+tier*2)+i*2.7+sin(t*3+i))**3;
      glow(c,x,y,12,11,'#06090c',.9*activity);
      glow(c,x,y,15,12,tier?color:'#ffbb32',.55*(1-activity));
      glow(c,x,450+i*4,5,50,tier?color:'#ffbb32',.22*(1-activity));
    }
    // Light runs along the curved film path, wide on input and narrow on output.
    const film=fraction(t*(.27+.11*tier));
    glow(c,film*275,268-13*sin(film*turn),43,35,'#ffc252',.42*sin(film*PI));
    glow(c,616+120*film,290-5*sin(film*turn),20,9,'#ffb32d',.56*sin(film*PI));
    glow(c,445,173,134,42,color,.025+.075*pulse(t*2.2));
    if(tier===1||tier===2){
      const blink=Math.max(0,1-Math.abs(t%4.7-2.6)/.13);
      if(blink){
        for(const x of (tier===1?[390,501]:[397,500])){
          c.save();
          c.translate(x,tier===1?176:179);
          // Close the lids towards the center, leaving a luminous slit.
          const gap=21*(1-blink);
          c.beginPath();
          c.arc(0,0,23,0,turn);
          c.clip();
          c.fillStyle=tier===1?'#03110c':'#170d05';
          c.fillRect(-23,-23,46,23-gap);
          c.fillRect(-23,gap,46,23-gap);
          glow(c,0,0,22,3,color,blink);
          c.restore();
        }
      }
    }
    if(tier>=2){
      const drop=tier===2?[561,159]:[552,210];
      glow(c,drop[0]-5,drop[1]-10+18*pulse(t*2.6),3,6,'#c4f6ff',pulse(t*3.1)**3);
    }
    if(tier<3) return;
    // Successive curls climb out of each vent, cooling and dispersing as they rise.
    for(const x of [386,530]){
      glow(c,x,113,49,12,color,(tier===4 ? .65:.27)*pulse(t*5+x));
      for(let i=0;i<14;i++){
        const age=fraction(i/14+t*(tier===4 ? .73:.51));
        const drift=age*(25+16*sin(t*3-age*8+x));
        vapor(c,x+drift+9*sin(i),115-139*age,36+114*age,53+83*age,
          age*3+sin(i),(.36+.08*(tier-3))*sin(PI*age),true);
      }
    }
    if(tier!==4) return;
    for(let i=0;i<34;i++){
      const age=fraction(t*(1.05+seed(i)*.67)+seed(i+53));
      const vx=seed(i+12)*175-87, vy=98+seed(i+38)*155;
      const x=(i%2?386:530)+vx*age, y=113-vy*age+67*age*age;
      const intensity=sin(age*PI);
      glow(c,x,y,5,5,'#ff6316',intensity);
      c.strokeStyle='#ffcb53';
      c.lineWidth=1.3;
      c.globalAlpha=intensity;
      c.beginPath();c.moveTo(x,y);c.lineTo(x-vx*.036,y+(vy-134*age)*.036);c.stroke();
      c.globalAlpha=1;
    }
  }

  // Position each flame at the wick painted into its own photograph.
  const candles=[
    [],
    [[442,345,1]],
    [[316,353,.77],[359,332,1.08],[638,401,1.15]],
    [[269,383,.54],[291,336,.43],[316,314,.61],[327,306,.67],[356,282,.45],
     [437,304,.57],[451,287,.74],[464,289,.8],[597,337,.8],[607,346,.68],
     [618,342,.65],[597,412,.92],[572,431,.43],[720,358,.68],[464,406,.43],[333,244,.46],[220,244,.36]],
    [[490,413,.72],[476,423,.47],[583,437,.61],[659,467,.81],[368,317,.38],
     [491,259,.32],[563,270,.41],[398,262,.38],[316,385,.33],[422,373,.36],[651,376,.32],[704,365,.35]],
  ];
  function flame(c,x,y,size,t){
    const phase=t+x*.73;
    const wind=sin(phase*6)+.6*sin(phase*11.3);
    const strength=.7+.18*sin(phase*9.4)+.09*sin(phase*18)+.08*sin(phase*3.2);
    glow(c,x,y,73*size,63*size,'#ff9120',.45*strength);
    glow(c,x,y-5*size,22*size,33*size,'#ffad31',strength);
    c.save();
    c.translate(x,y);
    c.scale(size,size);
    c.fillStyle='#ffface';
    c.beginPath();c.moveTo(0,1);
    c.quadraticCurveTo(-5,-1,wind*3,-16*strength);
    c.quadraticCurveTo(5,-2,0,1);c.fill();
    c.restore();
  }

  function graveyard(c,t,tier){
    const day=tier===0;
    const breeze=sin(t*.72);
    if(day){
      glow(c,675,109,166,126,'#ffe7a2',.21+.21*pulse(t*1.35));
      // Dust hangs in the shaft of sunlight between the branches and the reel.
      c.save();
      c.translate(670,108);c.rotate(-.43);
      for(let i=0;i<5;i++){
        c.rotate(-.054);
        glow(c,-165,5*breeze,205,8+5*sin(i),'#ffe7a4',.09+.085*sin(t*1.7+i));
      }
      c.restore();
      glow(c,639+12*breeze,171+10*breeze,16,12,'#fff6ce',pulse(t*2.7)**5);
    }else{
      // Haze in the distance travels more slowly than the low foreground mist.
      for(let i=0;i<9;i++){
        const age=fraction(i*.618+t*(i<6 ? .032:.055));
        const horizon=[0,253,278,219,330][tier];
        vapor(c,age*900-80,(i<6?horizon:434)+24*sin(i*3+t*.59),330,95+27*sin(i),
          .1*sin(i+t*.25),(.26+.12*sin(t+i))*sin(PI*age));
      }
      if(tier===2||tier===3){
        const [x,y]=tier===2?[670,45]:[600,68];
        glow(c,x,y,127,108,'#d7f0ff',.1+.2*pulse(t*.9));
        vapor(c,x+118*sin(t*.4),y+9*breeze,210,63,-.19,.47);
      }
      if(tier===1){
        // Tumbling autumn leaves catch the last light against the grass.
        for(let i=0;i<7;i++){
          const a=fraction(t/(7+seed(i)*3)+i/7);
          const x=171+seed(i)*316+132*a+20*sin(i+15*a);
          const y=86+285*a+7*sin(23*a+i);
          c.save();
          c.translate(x,y);c.rotate(6*a+sin(17*a+i));
          c.scale(.45+.54*sin(13*a+i),1);
          c.globalAlpha=sin(a*PI)*.88;c.fillStyle=i%2?'#ab5925':'#e69b45';
          c.beginPath();c.moveTo(0,-6);c.quadraticCurveTo(-7,1,1,6);
          c.quadraticCurveTo(6,0,0,-6);c.fill();c.restore();
        }
      }
      for(const [x,y,size] of candles[tier]) flame(c,x,y,size,t);
    }
    if(tier===4){
      // A slow chase around the marquee and distant thunder behind the roof.
      for(let i=0;i<24;i++){
        const u=i/23, x=454+137*u;
        const light=.2+.8*pulse(i*.87-t*5)**3;
        for(const y of [177-7*u,207-13*u]) glow(c,x,y-8*sin(PI*u),4,4,'#ffe59c',light);
      }
      const storm=Math.exp(-(((t%6.8-2.7)/.34)**2));
      glow(c,414,82,147,120,'#c7e6ff',storm*.53);
      glow(c,406,105,66,100,'#e1f3ff',storm*.39);
      glow(c,532,87,42,37,'#ffac29',.16+.2*pulse(t*1.8));
      for(let i=0;i<120;i++){
        const y=fraction(seed(i)+t*(.56+.56*seed(i+53)))*554-20;
        const x=seed(i+97)*865-80-y*.18;
        c.strokeStyle='rgba(200,225,249,.19)';
        c.lineWidth=.55+seed(i+21)*.55;
        c.beginPath();c.moveTo(x,y);c.lineTo(x-1.6,y+9);c.stroke();
      }
    }else{
      for(let i=0;i<(day?74:25);i++){
        const a=fraction(seed(i)+t*(.066+.084*seed(i+87)));
        const x=148+seed(i+2)*554+31*sin(i+t*.78)+a*47;
        const y=(day?382:439)-(day?273:192)*a+26*sin(i*3.17+t);
        const b=sin(PI*a)*pulse(t*(1+seed(i))+i*3)**2;
        const r=.7+seed(i+14)*2.1;
        glow(c,x,y,r*3,r*3,'#ffbf45',b*.49);
        glow(c,x,y,r,r,'#fff1a4',b);
      }
    }
  }

  function projector(c,t,x,y,count){
    glow(c,x,y,41,26,'#67f6ff',.2+.14*pulse(t*3));
    for(let i=0;i<count;i++){
      const a=fraction(seed(i)+t*(.03+.04*seed(i+51)));
      const px=225+373*seed(i+29)+15*sin(t*.4+i);
      const py=y+(a-.5)*(x-px)*.35;
      glow(c,px,py,1.5,1.5,'#ceffff',.55*sin(PI*a)*pulse(t+i));
    }
  }
  // Late-night viewing brings out more dust in the projector beam.
  function owl(c,t,tier){
    projector(c,t,631,65,16+9*tier);
  }
  function lion(c,t){
    projector(c,t,628,62,54);
    glow(c,532,67,13,13,'#fff2c4',.76*pulse(t*1.6)**12);
  }
  function cat(c,t){
    glow(c,527,63,84,84,'#ffb744',.075+.085*pulse(t*1.22));
    glow(c,449,239,93,93,'#90e1ff',.09*pulse(t*2.17));
    // Droplets slide down the window just above the cat's ears.
    for(let i=0;i<34;i++){
      const x=630+seed(i)*136;
      const y=fraction(t*(.13+seed(i+6)*.18)+seed(i+26))*75;
      c.fillStyle='rgba(186,226,255,'+.44*pulse(2*t+i)+')';
      c.fillRect(x,y,.5+seed(i+8)*.5,1.5+3*seed(i+2));
    }
  }
  function phoenix(c,t){
    flame(c,333,388,.65,t);
    flame(c,371,404,.65,t);
    flame(c,666,442,.8,t);
    glow(c,516,373,106,65,'#ffb32a',.28+.18*pulse(t*2));
    for(let i=0;i<34;i++){
      const a=fraction(seed(i)+t*(.08+.07*seed(i+23)));
      const x=508+(seed(i+71)-.5)*(94+320*a)+14*sin(9*a+i);
      const y=368-343*a;
      const brightness=sin(PI*a)*pulse(3*t+i);
      glow(c,x,y,5,5,'#ff9b27',brightness*.54);
      glow(c,x,y,1.6,2,'#fff4bf',brightness);
    }
  }

  // Two cubic curves trace the bright rims in the 1672 × 941 sign-in still.
  // The film and the pictures inside it stay fixed underneath this overlay.
  const filmEdges=[
    [592,789,565,217,1532,373,1590,154],
    [609,871,706,667,1587,532,1597,289],
  ];
  let filmDust;
  function film(c,t){
    const warm='#ffc770', gold='#ffe5ad';
    glow(c,1390,90,120,18,warm,.16+.09*cos(.71*t));
    glow(c,858,861,92,18,gold,.11+.08*sin(.9*t));
    for(let i=0;i<filmEdges.length;i++){
      const [x0,y0,x1,y1,x2,y2,x3,y3]=filmEdges[i];
      const k=fraction(t*.095+i*.49+.2), u=1-k, light=sin(k*PI);
      const x=u*u*u*x0+3*u*u*k*x1+3*u*k*k*x2+k*k*k*x3;
      const y=u*u*u*y0+3*u*u*k*y1+3*u*k*k*y2+k*k*k*y3;
      const dx=u*u*(x1-x0)+2*u*k*(x2-x1)+k*k*(x3-x2);
      const dy=u*u*(y1-y0)+2*u*k*(y2-y1)+k*k*(y3-y2);
      c.save();
      c.translate(x,y);
      c.rotate(Math.atan2(dy,dx));
      glow(c,0,0,127,27,warm,.28*light);
      glow(c,0,0,67,7,gold,.29*light);
      c.restore();
    }

    filmDust??=Array.from({length:300},(_,i)=>Array.from({length:6},(_,j)=>seed(6*i+j)));
    // Ease the foreground dust towards the viewer without moving the poster titles.
    const push=.015*(1-cos(.183*t));
    c.fillStyle=gold;
    for(const [u,v,z,p,q,r] of filmDust){
      const age=fraction(v+t*(.012+p*.013));
      const depth=1+z*push;
      const x=1100+(u*1343-700+20*sin(q*turn+t*.41)+age*59)*depth;
      const y=445+(465-age*920+7*cos(t*.85+p*turn))*depth;
      const a=sin(PI*age)*(.21+.175*sin(r*turn+t*(.57+z)))*(.4+.56*z);
      c.globalAlpha=a;
      c.beginPath();
      c.arc(x,y,(.74+z*z*2.9)*depth,0,turn);
      c.fill();
      if(z>.82) glow(c,x,y,6.4,6.4,warm,a*.57);
    }
    c.globalAlpha=1;
  }

  // A fixed field of near and far particles. Each has its own phase and
  // velocity so there is no repeating strip or movement of the photograph.
  let particles;
  function weather(c,t,{kind,width:w,height:h,x,y}){
    particles??=Array.from({length:200},(_,i)=>Array.from({length:5},(_,j)=>seed(5*i+j)));
    const rain=kind==='rain', snow=kind==='snow', sun=kind==='dust';
    const tone=sun?'#ffd27d':rain?'#a1deff':snow?'#dceeff':'#ffeadd';
    const lightX=x*w, lightY=y*h, span=Math.min(w,h);
    const breeze=sin(.47*t);
    glow(c,lightX,lightY,span*.48,span*.36,tone,.05+.08*pulse(.75*t));
    if(sun){
      // Faint shafts fan out below the sun and through the passing dust.
      c.save();
      c.translate(lightX,lightY);
      c.rotate(.45+.028*breeze);
      for(let i=0;i<3;i++){
        c.rotate(.1+.02*i);
        glow(c,0,.25*span,span*(.02+.016*i),.4*span,tone,.02+.037*pulse(t*.53+2*i));
      }
      c.restore();
    }

    const density=Math.min(1,Math.sqrt(w*h/1500000));
    const count=Math.ceil((rain?200:snow?105:sun?170:85)*density);
    for(let i=0;i<count;i++){
      const [u,v,z,phase,pace]=particles[i];
      const depth=z*z, wave=phase*turn;
      if(rain){
        const py=fraction(v+t*(255+depth*342+pace*85)/(h+36))*(h+36)-18;
        const slope=.11+.04*pace;
        const px=fraction(u+(5*breeze-slope*py)/w)*w;
        const length=6+depth*12;
        c.strokeStyle='#d5efff';
        c.lineWidth=.65+.65*depth;
        c.globalAlpha=(.13+.22*depth)*(.55+.45*pulse(wave+t*1.6));
        c.beginPath();c.moveTo(px,py);c.lineTo(px-slope*length,py+length);c.stroke();
        continue;
      }
      const speed=(snow?44:sun?17:9)*(.54+depth+.48*pace);
      const life=fraction(v+t*speed/h);
      const dy=(snow?life:1-life)*h;
      const wind=(sun?1.42:.19)*t*speed+15*sin(wave+t*.61)+breeze*depth*17;
      const px=fraction(u+wind/w)*w;
      const py=dy+sin(wave+t*(.74+pace*.55))*(snow?4:11);
      const flicker=pulse(t*(.67+pace)+wave);
      const a=sin(life*PI)*(.38+.5*depth)*(.55+.45*flicker);
      const r=(snow?1.15:.95)+depth*(snow?2.1:1.88);
      if(depth>.72) glow(c,px,py,r*3.5,r*3.5,tone,.37*a);
      glow(c,px,py,r*1.6,r*1.6,sun?'#ffedb9':'#f0f8ff',a);
    }
    c.globalAlpha=1;
  }

  // One clock for all visible layers. Stop when offscreen, paused or in a hidden tab.
  let observer, frame=0, last=0;
  const visible=new Map(), waiting=new Map();
  const backdrops=new WeakMap(), onScreen=new Set();
  function release(layer){
    waiting.get(layer)?.();
    onScreen.delete(layer);
    visible.delete(layer);
    layer.querySelector('canvas[data-atmosphere]')?.remove();
  }
  function tick(now){
    frame=0;
    if(document.hidden) return;
    if(now-last>=1000/30-1){
      last=now;
      for(const [layer,draw] of visible){
        if(!layer.isConnected) release(layer);
        else draw(now/1000);
      }
    }
    if(visible.size) frame=requestAnimationFrame(tick);
  }
  function wake(){
    if(!frame&&visible.size&&!document.hidden) frame=requestAnimationFrame(tick);
  }
  document.addEventListener('visibilitychange',wake);
  // The projector can finish sampling either before or after intersection.
  // Retain only the numeric lighting parameters while a slide is offscreen.
  function backdrop(layer,lighting){
    const prior=backdrops.get(layer);
    if(prior===lighting || (prior&&lighting&&prior.kind===lighting.kind&&prior.x===lighting.x&&
       prior.y===lighting.y&&prior.width===lighting.width&&prior.height===lighting.height)) return;
    if(lighting) backdrops.set(layer,lighting);
    else backdrops.delete(layer);
    if(!onScreen.has(layer)) return;
    visible.delete(layer);
    layer.querySelector('canvas[data-atmosphere]')?.remove();
    if(lighting) mount(layer,lighting);
  }
  function mount(layer,lighting){
    const paint=lighting?weather:{server,graveyard,owl,phoenix,lion,cat,film}[layer.dataset.motion];
    if(!paint) return;
    const canvas=document.createElement('canvas');
    const width=lighting?lighting.width:paint===film?1672:768, height=lighting?lighting.height:paint===film?941:512;
    // Bound the pixel cost even on high-DPI, ultrawide and tall scroll views.
    const scale=lighting?Math.min(1,1440/width,1080/height,Math.sqrt(1000000/(width*height))):
      paint!==film&&layer.clientWidth>768?1.5:1;
    canvas.width=Math.max(1,Math.floor(width*scale));canvas.height=Math.max(1,Math.floor(height*scale));
    if(lighting) canvas.setAttribute('data-weather',lighting.kind);
    canvas.setAttribute('data-atmosphere','');
    canvas.setAttribute('aria-hidden','true');
    const c=canvas.getContext('2d');
    if(!c) return;
    c.scale(scale,scale);
    if(paint===film) c.globalCompositeOperation='screen';
    const tier=lighting||Number(layer.dataset.tier);
    layer.append(canvas);
    visible.set(layer,t=>{
      c.clearRect(0,0,width,height);
      paint(c,t,tier);
    });
    wake();
  }
  function sync(root,enabled){
    observer?.disconnect();
    observer=null;
    for(const cancel of waiting.values()) cancel();
    for(const layer of visible.keys()) release(layer);
    onScreen.clear();
    cancelAnimationFrame(frame);
    frame=0;
    for(const canvas of root.querySelectorAll('canvas[data-atmosphere]')) canvas.remove();
    if(!enabled || typeof IntersectionObserver!=='function') return;
    const originals='.chapter-art[data-motion],.film-strip[data-motion="film"]';
    const photos='main > .hero:not(.login) > .photo,.screen:is(.playback,[data-scene]) > :is(.photo,.wash)';
    const reduced=typeof matchMedia==='function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    const layers=root.querySelectorAll(reduced?originals:originals+','+photos);
    if(!layers.length) return;
    observer=new IntersectionObserver((entries,source)=>{
      if(source!==observer) return;
      for(const {target,isIntersecting,intersectionRatio} of entries){
        if(!isIntersecting||intersectionRatio<.01||!target.isConnected){
          release(target);
        }else if(!visible.has(target)&&!waiting.has(target)){
          if(!target.dataset.motion){
            onScreen.add(target);
            const lighting=backdrops.get(target);
            if(lighting) mount(target,lighting);
            continue;
          }
          const img=target.querySelector('img');
          if(!img) continue;
          if(img.naturalWidth) mount(target);
          else {
            const ready=()=>{
              waiting.delete(target);
              if(source===observer&&target.isConnected) mount(target);
            };
            img.addEventListener('load',ready,{once:true});
            waiting.set(target,()=>{
              waiting.delete(target);
              img.removeEventListener('load',ready);
            });
          }
        }
      }
    },{threshold:.01});
    for(const layer of layers) observer.observe(layer);
  }
  return Object.assign(sync,{backdrop});
})();
