// Extract colours and a point of interest locally from already loaded Re-View
// artwork. Keep only the small numeric summaries for this browser session.
window.ReViewProjector = (() => {
  'use strict';
  const views = new WeakMap();
  const clamp = (n,low=0,high=1) => Math.min(high,Math.max(low,n));

  // Keep the hue, lifting darker colours until small labels have at least
  // 7:1 contrast on a #20242c surface. The same tone works under dark icons.
  function palette(hue) {
    const linear = n => n <= .04045 ? n/12.92 : ((n+.055)/1.055)**2.4;
    for (let l=.60; l<=.96; l+=.02) {
      const rgb = [0,8,4].map(n => {
        const k=(n+hue/30)%12;
        return l-.89*(1-l)*clamp(Math.min(k-3,9-k),-1,1);
      });
      const [r,g,b] = rgb.map(linear);
      if (.2126*r+.7152*g+.0722*b >= .47) {
        return {accent:'rgb('+rgb.map(v=>Math.round(v*255)).join(',')+')',wash:'hsl('+hue+' 76% 34%)'};
      }
    }
  }

  function analyse(img) {
    const canvas=document.createElement('canvas');
    const scale=80/Math.max(img.naturalWidth,img.naturalHeight);
    const w=canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));
    const h=canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));
    const c=canvas.getContext('2d',{willReadFrequently:true});
    if (!c) return {};
    c.drawImage(img,0,0,w,h);
    const pixels=c.getImageData(0,0,w,h).data;
    const hues=new Float32Array(24), light=new Float32Array(w*h);
    const cols=12, rows=8, grid=new Float32Array(cols*rows);
    // Infer the mood and centre of light from the same tiny sample used for
    // framing. High values carry more weight than the surrounding sky.
    let count=0, warmth=0, brightness=0, pale=0, energy=0, cx=0, cy=0;
    for (let p=0; p<light.length; p++) {
      const i=4*p, r=pixels[i], g=pixels[i+1], b=pixels[i+2];
      if (pixels[i+3]<160) continue;
      const max=Math.max(r,g,b), chroma=max-Math.min(r,g,b);
      if (max>50 && chroma>23) {
        const hue=max===r?(g-b)/chroma:max===g?2+(b-r)/chroma:4+(r-g)/chroma;
        hues[(Math.round(hue*4)+24)%24]+=chroma;
      }
      const x=p%w, y=Math.floor(p/w), l=.299*r+.587*g+.114*b;
      light[p]=l;
      count++;
      warmth+=r-b;
      brightness+=l;
      if (l>164 && chroma<70) pale++;
      const power=Math.max(0,l-90)**3;
      energy+=power; cx+=(x+.5)*power; cy+=(y+.5)*power;
      if (!x || !y) continue;
      // Local contrast is the primary signal. Give warm, skin-like patches
      // a small boost across a range of luminances, never a hard requirement.
      const cb=128+.564*(b-l), cr=128+.713*(r-l);
      const warm=cb>75 && cb<126 && cr>134 && cr<178 && l>25 && l<245;
      const detail=Math.min(120,Math.abs(l-light[p-1])+Math.abs(l-light[p-w]));
      grid[Math.floor(y*rows/h)*cols+Math.floor(x*cols/w)]+=detail+(warm?22:0);
    }
    // Merge neighbouring bins so two similar hues do not lose to a small
    // contrasting patch. Uncoloured stills retain the standard gold theme.
    const votes=hues.map((n,i)=>n+.55*(hues[(i+23)%24]+hues[(i+1)%24]));
    const best=Math.max(...votes);
    const colours=best>w*h*1.6 ? palette(votes.indexOf(best)*15) : null;
    let focus=null, peak=0;
    const average=grid.reduce((a,b)=>a+b)/grid.length;
    for (let i=0;i<grid.length;i++) {
      const col=i%cols, row=Math.floor(i/cols);
      const x=(col+.5)/cols, y=(row+.5)/rows;
      const adjacent=(col?grid[i-1]:0)+(col<cols-1?grid[i+1]:0)+(grid[i-cols]||0)+(grid[i+cols]||0);
      const score=(grid[i]+adjacent*.36)*(1-.42*y)*(.88+.12*x);
      if (score>peak && score>average*2.9 && score>w*h*.04) {
        focus={x,y,w:.18,h:.24};
        peak=score;
      }
    }
    const kind=warmth>count*16?'dust':
      pale>count*.17 && brightness>count*116?'snow':
      warmth<-count*9 && brightness<count*116?'rain':'ambient';
    const weather=count?{kind,x:energy?cx/(w*energy):.72,y:energy?cy/(h*energy):.26}:null;
    return {colours,focus,weather};
  }

  // Where supported, let the local detector refine the first-pass crop.
  // Store normalised rectangles only. Detection can be unavailable or denied.
  async function detect(img) {
    const w=img.naturalWidth, h=img.naturalHeight;
    try {
      const detector=new window.FaceDetector({fastMode:true,maxDetectedFaces:5});
      const faces=await detector.detect(img);
      return faces.map(({boundingBox:b})=>({
        x:(b.x+b.width/2)/w, y:(b.y+b.height/2)/h, w:b.width/w, h:b.height/h,
      })).filter(b=>b.x>=0&&b.x<=1&&b.y>=0&&b.y<=1&&b.w>0&&b.w<=1&&b.h>0&&b.h<=1)
        .sort((a,b)=>b.w*b.h-a.w*a.h);
    } catch { return []; }
  }
  function subject({focus,faces},visibleX,visibleY) {
    if (!faces?.length) return focus;
    const main=faces[0];
    if (faces.length===1) return main;
    const group=faces.filter(f=>f.w*f.h>=main.w*main.h*.32);
    const left=Math.min(...group.map(f=>f.x-f.w/2)), right=Math.max(...group.map(f=>f.x+f.w/2));
    const top=Math.min(...group.map(f=>f.y-f.h/2)), bottom=Math.max(...group.map(f=>f.y+f.h/2));
    if (right-left>visibleX || bottom-top>visibleY) return main;
    return {x:(left+right)/2,y:(top+bottom)/2,w:right-left,h:bottom-top};
  }

  // object-position percentages refer to the excess image size, not the
  // viewport. Keep prominent features in the clear area opposite the copy.
  function frame(section,img,data,hero,credits) {
    const width=img.clientWidth, height=img.clientHeight;
    if (!width || !height) return;
    const mast=hero?clamp(height-section.clientHeight,0,height*.4):0;
    const ratio=img.naturalWidth/img.naturalHeight;
    const fullHeight=Math.max(width/ratio,height);
    const box=subject(data,width/(fullHeight*ratio),(height-mast)/fullHeight);
    if (!box) return;
    // When the very top of the uncropped image is already behind the glass
    // masthead, move only the artwork down into the available headroom.
    const gap=clamp(Math.ceil(mast-Math.max(0,box.y-box.h/2)*fullHeight),0,mast);
    const scaled=Math.max(width/ratio,height-gap);
    const position=(centre,size,extent,space,headroom,aim)=>{
      const overflow=extent-space;
      if (overflow<1) return 50;
      const start=(centre-size/2)*extent-headroom;
      const end=(centre+size/2)*extent-space;
      const target=centre*extent-headroom-(space-headroom)*aim;
      // Allow a little breathing room instead of clipping the face at the
      // crop boundary when object-position rounds to a screen pixel.
      const margin=Math.min(space*.025,(start-end)/2);
      const crop=end<=start?clamp(target,end+margin,start-margin):target;
      return Math.round(clamp(crop/overflow)*1000)/10;
    };
    const x=position(box.x,box.w,scaled*ratio,width,0,credits ? .28 : .68);
    const y=position(box.y,box.h,scaled,height-gap,mast-gap,hero ? .38 : .44);
    img.style.setProperty('--projector-origin',x+'% '+y+'%');
    img.style.setProperty('--projector-gap',gap+'px');
    img.setAttribute('data-framed','');
    return {x:x/100,y:y/100,gap};
  }

  // Follow the existing object-fit crop without moving or redrawing the
  // artwork itself. A poster used as a wash gets only soft ambient light.
  function lighting(img,weather,crop,canFrame) {
    if (!weather) return;
    const width=img.clientWidth, height=img.clientHeight;
    if (!width || !height) return;
    if (!canFrame) return {kind:'ambient',x:.72,y:.26,width,height};
    if (!crop) {
      const [x,y]=getComputedStyle(img).objectPosition.split(' ').map(parseFloat);
      crop={x:x/100,y:y/100,gap:0};
    }
    const scale=Math.max(width/img.naturalWidth,(height-crop.gap)/img.naturalHeight);
    const x=(weather.x-crop.x)*img.naturalWidth*scale+crop.x*width;
    const y=(weather.y-crop.y)*img.naturalHeight*scale+crop.y*(height-crop.gap)+crop.gap;
    return {kind:weather.kind,x:clamp(x/width),y:clamp(y/height),width,height};
  }

  function refresh(root) { views.get(root)?.schedule(); }
  function update(root,section,cache) {
    if (!section.isConnected) return;
    const hero=section.classList.contains('hero'), credits=section.classList.contains('credit-roll');
    const img=section.querySelector(hero?'[data-scene-art].current img':
      '.photo img,.wash img,.chapter-art img,.roll-backdrop img');
    const src=img?.currentSrc||img?.src;
    let data;
    const canFrame=img && !img.classList.contains('poster-wash') && !img.closest('.wash,.chapter-art');
    if (src && img.complete && img.naturalWidth && img.naturalHeight) {
      data=cache.get(src);
      if (!data) {
        try {
          if (new URL(src,document.baseURI).origin===location.origin ||
              /^data:image\/(?:jpe?g|png|webp|avif);base64,/i.test(src)) data=analyse(img);
        } catch { /* Canvas readback can be blocked even for local artwork. */ }
        data ||= {};
        if (cache.size>=40) cache.delete(cache.keys().next().value);
        cache.set(src,data);
      }
      if (canFrame && 'focus' in data && !data.checked && typeof window.FaceDetector==='function') {
        data.checked=true;
        detect(img).then(faces=>{
          if (!faces.length) return;
          data.faces=faces;
          refresh(root);
        });
      }
    }
    if (data?.colours) {
      section.style.setProperty('--projector-accent',data.colours.accent);
      section.style.setProperty('--projector-wash',data.colours.wash);
      section.setAttribute('data-projected','');
    } else {
      section.removeAttribute('data-projected');
      section.style.removeProperty('--projector-accent');
      section.style.removeProperty('--projector-wash');
    }
    let crop;
    if (canFrame && (data?.focus||data?.faces)) crop=frame(section,img,data,hero,credits);
    else if (img) {
      img.removeAttribute('data-framed');
      img.style.removeProperty('--projector-origin');
      img.style.removeProperty('--projector-gap');
    }
    if (typeof chapterMotion==='function' && !credits) {
      const layer=section.querySelector(':scope > :is(.photo,.wash)');
      if (layer) chapterMotion.backdrop?.(layer,lighting(img,data?.weather,crop,canFrame));
    }
  }

  function clear(root) {
    views.get(root)?.stop();
    views.delete(root);
  }
  function mount(root) {
    const cache=views.get(root)?.cache||new Map();
    clear(root);
    const active=new Set();
    let request=0;
    const draw=()=>{
      request=0;
      for (const section of active) update(root,section,cache);
    };
    const schedule=()=>{request ||= requestAnimationFrame(draw);};
    const resize=window.ResizeObserver && new window.ResizeObserver(schedule);
    const scroll=window.IntersectionObserver && new window.IntersectionObserver(entries=>{
      for (const e of entries) {
        if (e.isIntersecting) active.add(e.target);
        else active.delete(e.target);
      }
      schedule();
    },{rootMargin:'320px 0px'});
    if (!resize) window.addEventListener('resize',schedule);
    views.set(root,{cache,schedule,stop(){
      scroll?.disconnect();
      resize?.disconnect();
      window.removeEventListener('resize',schedule);
      cancelAnimationFrame(request);
    }});
    for (const section of root.querySelectorAll('main > .hero:not(.login),.screen')) {
      const continuous=section.hasAttribute('data-scene');
      if (!continuous && !section.classList.contains('hero') && !section.querySelector('.segments')) continue;
      if (continuous && scroll) scroll.observe(section);
      else active.add(section);
      resize?.observe(section);
    }
    draw();
  }
  return {mount,refresh,clear};
})();
