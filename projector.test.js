import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {runInNewContext} from 'node:vm';

const source=readFileSync(new URL('./public/projector.js', import.meta.url),'utf8');
const blue=()=>[15,69,219], orange=()=>[228,86,26];

function node(classes='') {
  const attributes=new Map(), properties=new Map();
  return {
    classList:{contains:name=>classes.split(' ').includes(name)},
    setAttribute:(name,value)=>attributes.set(name,value),
    removeAttribute:name=>attributes.delete(name), hasAttribute:name=>attributes.has(name),
    style:{setProperty:(name,value)=>properties.set(name,value), removeProperty:name=>properties.delete(name)},
    css:key=>properties.get('--projector-'+key),
  };
}
function image(src,pixel=blue,classes='') {
  return {...node(classes),src,pixel,complete:true,naturalWidth:1600,naturalHeight:900,
    clientWidth:1600,clientHeight:510,closest:()=>false};
}
function section(img,classes='hero'){
  return {...node(classes),img,isConnected:true,clientHeight:440,
    querySelector(selector){return selector==='.segments'?this.player:this.img;}};
}

function setup(sections,detect,backdrop) {
  let reads=0, observer, resize, next=0;
  const tasks=new Map(), root={querySelectorAll:()=>sections};
  const window={
    ResizeObserver:class {constructor(fn){resize=fn;} observe(){} disconnect(){}},
    IntersectionObserver:class {constructor(fn){observer=fn;} observe(){} disconnect(){}},
    removeEventListener(){},
  };
  if(detect) window.FaceDetector=class {detect(img){return detect(img);}};
  const document={baseURI:'https://test.local/',createElement(tag){
    assert.equal(tag,'canvas');
    let img;
    return {getContext:()=>({
      drawImage(source){img=source;},
      getImageData(x,y,w,h){
        reads++;
        assert.ok(w<=80&&h<=80);
        const data=new Uint8ClampedArray(4*w*h);
        for(let i=0;i<w*h;i++) data.set([...img.pixel(i%w/w,Math.floor(i/w)/h),255],4*i);
        return {data};
      },
    })};
  }};
  runInNewContext(source,{URL,document,window,location:new URL(document.baseURI),
    chapterMotion:backdrop&&Object.assign(()=>{},{backdrop}),
    getComputedStyle:()=>({objectPosition:'72% 45%'}),
    requestAnimationFrame(fn){tasks.set(++next,fn);return next;},cancelAnimationFrame(id){tasks.delete(id);},
  });
  const api=window.ReViewProjector;
  api.mount(root);
  return {
    get reads(){return reads;},refresh:()=>api.refresh(root),resize:()=>resize(),clear:()=>api.clear(root),
    visible(target,isIntersecting){observer([{target,isIntersecting}]);},
    frame(){for(const fn of tasks.values()) fn(); tasks.clear();},
  };
}

test('active slides change local colours, keep dark text legible, and reuse the pixel sample',()=>{
  const first=image('/blue'), hero=section(first), f=setup([hero]);
  const accent=hero.css('accent');
  const [r,g,b]=accent.match(/\d+/g).map(Number);
  assert.ok(b>r&&b>g);
  const linear=c=>((c/255+.055)/1.055)**2.4;
  assert.ok((.2126*linear(r)+.7152*linear(g)+.0722*linear(b)+.05)/.068>7);
  hero.img=image('/orange',orange);
  f.refresh();f.frame();
  assert.notEqual(hero.css('accent'),accent);
  assert.ok(hero.css('wash'));
  hero.img=first;
  f.refresh();f.resize();f.frame();
  assert.equal(hero.css('accent'),accent);
  assert.equal(f.reads,2);
});

test('missing, unready, neutral, foreign and privacy-blocked art have no stale theme',()=>{
  const hero=section(image('/ok')), f=setup([hero]);
  assert.ok(hero.hasAttribute('data-projected'));
  for(const img of [null,{...image('/loading'),complete:false},image('https://elsewhere.test/img'),
    image('/grey',()=>[90,90,90]),image('/denied',()=>{throw new Error('Canvas blocked');})]){
    hero.img=img;
    f.refresh();f.frame();
    assert.equal(hero.css('accent'),undefined);
    assert.equal(hero.hasAttribute('data-projected'),false);
  }
  assert.equal(f.reads,3);
});

test('fallback composition protects upper details from the mast and keeps right-hand details on narrow screens',()=>{
  const img=image('/subject',(x,y)=>x>.84&&y<.16?[203,132,88]:[12,14,16]);
  const f=setup([section(img)]);
  assert.ok(parseFloat(img.css('gap'))>0);
  assert.equal(img.css('origin'),'50% 0%');
  img.clientWidth=380;
  f.resize();f.frame();
  assert.ok(parseFloat(img.css('origin'))>85);
  assert.equal(f.reads,1);
});

test('late native detections cannot reframe the wrong slide or replace the fallback on a denied request',async()=>{
  let resolve;
  const first=image('/first'), second=image('/second',(x,y)=>x<.14&&y<.3?orange():[0,0,0]);
  first.clientWidth=second.clientWidth=350;
  const hero=section(first);
  const f=setup([hero],img=>img===first?new Promise(r=>{resolve=r;}):Promise.reject(new Error('unsupported')));
  hero.img=second;
  f.refresh();f.frame();
  const fallback=second.css('origin');
  assert.equal(parseFloat(fallback),0);
  resolve([{boundingBox:{x:1400,y:100,width:190,height:150}}]);
  await new Promise(setImmediate);
  f.frame();
  assert.equal(second.css('origin'),fallback);
  hero.img=first;
  f.refresh();f.frame();
  assert.equal(parseFloat(first.css('origin')),100);
});

test('playback frames groups when space allows and prioritises the largest face on narrow screens',async()=>{
  const img=image('/group');
  img.clientWidth=1000;
  img.clientHeight=900;
  const story=section(img,'screen playback');
  story.player=true;
  const map=section(image('/map'),'screen path-view');
  const f=setup([story,map],()=>[
    {boundingBox:{x:1050,y:190,width:185,height:200}},
    {boundingBox:{x:300,y:150,width:260,height:280}},
    {boundingBox:{x:1470,y:150,width:64,height:80}},
  ]);
  await new Promise(setImmediate);
  f.frame();
  assert.ok(story.css('accent'));
  assert.equal(map.css('accent'),undefined);
  const left=parseFloat(img.css('origin'))*6;
  assert.ok(left<=300 && left+1000>=1235);
  img.clientWidth=360;
  f.resize();f.frame();
  const mobile=parseFloat(img.css('origin'))*12.4;
  assert.ok(mobile<=300 && mobile+360>=560);
  assert.equal(f.reads,1);
});

test('only visible scroll chapters sample colour, with fixed positions for illustrations and poster washes',()=>{
  const illustration=section(image('/owl'),'screen'), poster=section(image('/poster',orange,'poster-wash'),'screen');
  illustration.img.closest=()=>true;
  for(const s of [illustration,poster]) s.setAttribute('data-scene','1');
  const f=setup([illustration,poster]);
  assert.equal(f.reads,0);
  for(const s of [illustration,poster]){
    f.visible(s,true);f.frame();
    assert.ok(s.css('accent'));
    assert.equal(s.img.css('origin'),undefined);
    f.visible(s,false);
  }
  assert.equal(f.reads,2);
  f.clear();
  f.refresh();f.frame();
  assert.equal(f.reads,2);
});

test('motion follows the current artwork, crop and light, including inline demo images, using the existing pixel read',()=>{
  const first=image('data:image/jpeg;base64,QQ==',(x,y)=>x>.85&&y<.2?[255,218,120]:[74,40,9]);
  const hero=section(first), layer={};
  hero.querySelector=selector=>selector.startsWith(':scope')?layer:hero.img;
  let lighting;
  const view=setup([hero],null,(target,data)=>{
    assert.equal(target,layer);
    lighting=data;
  });
  assert.equal(lighting.kind,'dust');
  assert.ok(lighting.x>.8&&lighting.y<.4);
  first.clientWidth=380;
  view.resize();view.frame();
  assert.equal(lighting.width,380);
  assert.ok(lighting.x>=0&&lighting.x<=1&&lighting.y>=0&&lighting.y<=1);
  assert.equal(view.reads,1);
  for(const [img,kind] of [
    [image('/dark',()=>[15,50,78]),'rain'],
    [image('/winter',()=>[205,223,236]),'snow'],
    [image('/muted',()=>[80,80,80]),'ambient'],
    [image('/cover',orange,'poster-wash'),'ambient'],
    [first,'dust'],
    [{...first,complete:false},undefined],
    [image('https://elsewhere.test/img'),undefined],
    [null,undefined],
  ]){
    hero.img=img;
    view.refresh();view.frame();
    assert.equal(lighting?.kind,kind);
  }
  assert.equal(view.reads,5);
});
