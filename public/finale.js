// The poster finale shares the player's clock. One small texture atlas and
// one canvas replace hundreds of animated DOM elements and decoded originals.
window.ReViewFinale=(()=>{
  const duration=12000,cols=60,rows=40;
  const clamp=x=>Math.max(0,Math.min(1,x));
  const ease=x=>{x=clamp(x);return x*x*(3-2*x)};
  const mix=(a,b,t)=>a+(b-a)*t;
  const noise=i=>{const n=Math.sin(35.81*i+11.36)*15617.733;return n-Math.floor(n)};
  const sheet=(w,h)=>{
    const canvas=document.createElement('canvas');
    canvas.width=w;canvas.height=h;
    return canvas.getContext('2d');
  };

  // Sample the real app icon, ignoring the dark glass behind the two arcs.
  // Unequal grid dimensions leave room for upright 2:3 movie posters.
  function sampleLogo(pixels){
    const tiles=[];
    for(let i=0;i<cols*rows;i++){
      const red=pixels[i*4],green=pixels[i*4+1],blue=pixels[i*4+2];
      if(Math.max(red,green)<145) continue;
      const x=(i%cols+.5)/cols-.5,y=(Math.floor(i/cols)+.5)/rows-.5;
      const angle=Math.atan2(y,x);
      tiles.push({x,y,angle,mint:blue>red,delay:.91*((angle+Math.PI)/(2*Math.PI))+.09*noise(i)});
    }
    return tiles.sort((a,b)=>a.angle-b.angle);
  }

  function positions(tiles,w,h,diameter){
    const across=Math.ceil(Math.sqrt(tiles.length*w/h*1.5));
    const down=Math.ceil(tiles.length/across);
    const startWidth=Math.max(w/across,h/down/1.5);
    const slots=tiles.map((_,i)=>{
      const x=i%across+.5-across/2;
      const y=(Math.floor(i/across)+.5-down/2)*1.5;
      return {x:x*startWidth,y:y*startWidth,angle:Math.atan2(y,x)+.16*noise(i)};
    }).sort((a,b)=>a.angle-b.angle);
    return tiles.map((tile,i)=>({
      ...tile,from:slots[i],startWidth,diameter,
      tx:tile.x*diameter,ty:tile.y*diameter-Math.min(h*.074,diameter*.16),
      offset:(noise(i+48)-.5)*diameter*.24,
      // Every tile has a stable place on resize, repeat viewing and pause.
      art:Math.floor(noise(i+684)*65536),
    }));
  }

  function mount(el,urls,still){
    const canvas=el.querySelector('canvas'),ctx=canvas.getContext('2d');
    if(!ctx||!urls.length) return null;
    const icon=el.querySelector('.final-mark');
    const tw=96,th=144;
    const sources=[...new Set(urls)].slice(0,256);
    const atlas=sheet(tw*16,th*Math.ceil(sources.length/16));
    if(!atlas) return null;
    let tiles=[],layout=[],width=0,height=0,previous=-1,time=0,next=0,closed=false;
    const images=new Set();
    let loaded=0,dirty=true,pending=0;
    function resize(){
      const w=canvas.clientWidth,h=canvas.clientHeight;
      if(!w||!h) return;
      const scale=Math.min(window.devicePixelRatio||1,2,2304/Math.max(w,h));
      width=canvas.width=Math.round(w*scale);height=canvas.height=Math.round(h*scale);
      // Reserve space for the name and player controls on short screens.
      const diameter=Math.min(w*1.04,h*.69,Math.max(h*.46,h-(w<=620?212:272)));
      layout=positions(tiles,width,height,diameter*scale);
      el.style.setProperty('--diameter',diameter+'px');
      dirty=true;
      draw(time);
    }
    const observer=new ResizeObserver(resize);
    observer.observe(canvas);
    function mask(){
      if(closed||tiles.length||!icon.naturalWidth) return;
      try{
        const sampler=sheet(cols,rows);
        sampler.drawImage(icon,0,0,cols,rows);
        tiles=sampleLogo(sampler.getImageData(0,0,cols,rows).data);
        resize();
      }catch{ /* The static logo remains visible if canvas reads are unavailable. */ }
    }
    icon.addEventListener('load',mask);
    // Limit simultaneous lookups, including when a viewer jumps directly
    // to the finale with cold artwork caches. Failed images leave no holes.
    function load(){
      if(closed||next>=sources.length||!el.isConnected) return;
      const img=new Image();
      images.add(img);
      img.decoding='async';
      img.fetchPriority='low';
      img.onload=img.onerror=()=>{
        images.delete(img);
        if(closed||!el.isConnected) return;
        if(img.naturalWidth){
          atlas.drawImage(img,(loaded%16)*tw,Math.floor(loaded/16)*th,tw,th);
          loaded++;
          dirty=true;
          // A burst of cache hits should paint only once, even while paused.
          if(!pending) pending=requestAnimationFrame(()=>{pending=0;if(dirty) draw(time)});
        }
        load();
      };
      img.src=sources[next++];
    }
    function draw(ms){
      if(closed) return;
      time=ms;
      const t=still?9.6:ms/1000;
      const frame=Math.floor(t*30);
      if(!dirty&&previous===frame) return;
      previous=frame;dirty=false;
      const ready=!!(loaded&&layout.length);
      const resolve=ease((t-6.65)/1.45);
      el.style.setProperty('--intro',still?0:ready?1-ease((t-1.6)/1.2):1-resolve);
      el.style.setProperty('--billed',resolve);
      el.style.setProperty('--mark',ready?0:resolve);
      el.style.setProperty('--exit',still?1:1-ease((t-11.35)/.65));
      if(!ready) return;
      ctx.clearRect(0,0,width,height);
      const zoom=1+3.1*(1-ease((t+.4)/4.6));
      const firstReveal=.55+.45*ease(t/.5);
      const titleShade=.58+.42*ease((t-1.6)/1.8);
      const photoAlpha=firstReveal*titleShade;
      for(let i=0;i<layout.length;i++){
        const p=layout[i], k=ease((t-2.65-p.delay*2.35)/3.08);
        const sweep=Math.sin(k*Math.PI), wave=sweep*p.offset;
        const x=width*.5+mix(p.from.x*zoom,p.tx,k)-wave*Math.sin(p.angle);
        const y=height*.5+mix(p.from.y*zoom,p.ty,k)+wave*Math.cos(p.angle);
        const size=mix(p.startWidth*zoom,p.diameter/cols,k);
        const w=Math.max(1,size-Math.min(size*.045,3)),h=w*1.5;
        if(x<-w||y<-h||x>width+w||y>height+h) continue;
        // Fill immediately from the first few posters. Replace repetitions
        // as more arrive without reassigning tiles that already have a source.
        const index=i%sources.length;
        const slot=index<loaded?index:p.art%Math.min(loaded,5);
        const left=x-w/2,top=y-h/2;
        ctx.globalAlpha=photoAlpha;
        ctx.drawImage(atlas.canvas,(slot%16)*tw,Math.floor(slot/16)*th,tw,th,left,top,w,h);
        if(k>.3){
          ctx.globalAlpha=(.46+.24*noise(i+1))*ease((k-.3)/.7);
          ctx.fillStyle=p.mint?'#42f2d5':'#ffb317';
          ctx.fillRect(left,top,w,h);
        }
      }
      ctx.globalAlpha=1;
    }
    mask();
    for(let i=0;i<5;i++) load();
    return {draw,stop(){
      closed=true;
      if(pending) cancelAnimationFrame(pending);
      observer.disconnect();
      icon.removeEventListener('load',mask);
      for(const img of images){img.onload=img.onerror=null;img.removeAttribute('src')}
      images.clear();
      atlas.canvas.width=canvas.width=0;
    }};
  }
  return {mount,duration};
})();
