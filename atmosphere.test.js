import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {runInNewContext} from 'node:vm';

function canvas() {
  const gradient = () => ({addColorStop() {}});
  const ctx = {
    draws:0, clears:0, positions:[], motes:[], marks:[],
    createLinearGradient:gradient, createRadialGradient:gradient,
    createImageData:(w,h) => ({data:new Uint8ClampedArray(w*h*4)}),
    clearRect(...bounds) { this.clears++; this.bounds=bounds; this.positions=[]; this.motes=[]; this.marks=[]; },
    translate(x,y) { this.positions.push([x,y]); },
    arc(x,y,r) { this.motes.push([x,y,r]); },
    drawImage(sprite,...coords) {
      assert.ok(sprite.width && sprite.height && coords.every(Number.isFinite));
      this.marks.push(coords);
      this.draws++;
    },
    moveTo(x,y) {this.marks.push([x,y]);},
  };
  for (const name of ['save','restore','rotate','scale','beginPath','closePath',
    'lineTo','bezierCurveTo','quadraticCurveTo','clip','stroke','fill','fillRect','putImageData']) {
    ctx[name] = () => {};
  }
  return {ctx, getContext:() => ctx, setAttribute(k,v) {this[k]=v;}};
}

test('chapter and film effects share one visible clock and release their canvases when disabled', () => {
  const tiers = {server:5,graveyard:5,owl:5,phoenix:1,lion:1,cat:1,film:1};
  const layers = Object.entries(tiers).flatMap(([motion,length]) => Array.from({length}, (_,i) => ({
    dataset:{motion,tier:String(i)}, clientWidth:i%2 ? 960 : 520, isConnected:true,
    image:{naturalWidth:1536},
    querySelector(selector) { return selector==='img' ? this.image : this.canvas; },
    append(node) {
      assert.ok(!this.canvas,'duplicate canvas');
      this.canvas = node;
      node.remove = () => { delete this.canvas; };
    },
  })));
  const canvases = () => layers.map(layer => layer.canvas).filter(Boolean);
  const film=layers.find(layer=>layer.dataset.motion==='film');
  const root = {querySelectorAll(selector){
    if(selector==='canvas[data-atmosphere]') return canvases().filter(c=>c['data-atmosphere']!==undefined);
    assert.match(selector,/\.film-strip\[data-motion="film"\]/);
    assert.match(selector,/\.chapter-art\[data-motion\]/);
    return layers;
  }};
  const pending = new Map(), events = {};
  let id = 0, observer;
  const document = {hidden:false, createElement:canvas, addEventListener(name,fn) { events[name]=fn; }};
  class IntersectionObserver {
    constructor(callback) { observer=this; this.callback=callback; this.targets=[]; }
    observe(target) { this.targets.push(target); }
    disconnect() { this.targets=[]; }
    show(isIntersecting) { this.callback(this.targets.map(target => ({target,isIntersecting})),this); }
  }
  const script = readFileSync(new URL('./public/atmosphere.js',import.meta.url),'utf8');
  const mount = runInNewContext(script+'\nchapterMotion', {
    document, IntersectionObserver,
    requestAnimationFrame(fn) { pending.set(++id,fn); return id; },
    cancelAnimationFrame(key) { pending.delete(key); },
  });
  function tick(now) {
    assert.equal(pending.size,1);
    const [[key,fn]] = pending;
    pending.delete(key);
    fn(now);
  }

  mount(root,true);
  assert.equal(pending.size,0);
  observer.show(true);
  observer.show(true);
  assert.equal(canvases().length,layers.length);
  tick(2600);
  for (const {ctx} of canvases()) assert.ok(ctx.clears===1 && ctx.draws>0);
  const {ctx}=film.canvas;
  assert.equal(film.canvas['aria-hidden'],'true');
  assert.deepEqual([film.canvas.width,film.canvas.height],[1672,941]);
  assert.deepEqual(ctx.bounds,[0,0,1672,941]);
  const glints=ctx.positions, motes=ctx.motes;
  assert.equal(glints.length,2);
  assert.ok(glints.every(([x,y])=>x>=590&&x<1600&&y>=150&&y<875));
  assert.ok(motes.length>0&&motes.every(([x,y,r])=>Number.isFinite(x)&&Number.isFinite(y)&&r>0));

  document.hidden=true;
  events.visibilitychange();
  tick(2650);
  assert.equal(pending.size,0);
  for (const {ctx} of canvases()) assert.equal(ctx.clears,1);
  document.hidden=false;
  events.visibilitychange();
  tick(2700);
  for (const {ctx} of canvases()) assert.equal(ctx.clears,2);
  assert.notDeepEqual(ctx.positions,glints);
  assert.notDeepEqual(ctx.motes,motes);

  observer.show(false);
  tick(2750);
  assert.equal(pending.size,0);
  assert.equal(canvases().length,0);
  observer.show(true);
  assert.equal(pending.size,1);
  mount(root,false);
  assert.equal(pending.size,0);
  assert.equal(canvases().length,0);
});

test('a late sign-in image cannot restart paused or offscreen effects or replace a static frame', () => {
  const image = new EventTarget();
  const still = {remove(){assert.fail('The static artwork was removed');}};
  const layer = {
    dataset:{motion:'film'}, isConnected:true, clientWidth:1672,
    querySelector(selector) {
      if(selector==='img') return image;
      if(selector==='canvas') return still;
      return this.overlay;
    },
    append(node) {assert.ok(!this.overlay);this.overlay=node;node.remove=()=>{delete this.overlay;};},
  };
  const root = {querySelectorAll(selector){
    if(selector.includes('.film-strip')) return [layer];
    if(selector==='canvas[data-atmosphere]') return layer.overlay?[layer.overlay]:[];
    return [still];
  }};
  let observer, frames=0, loads=0;
  image.addEventListener('load',()=>loads++);
  class IntersectionObserver {
    constructor(callback){this.callback=callback;observer=this;}
    observe(target){this.target=target;}
    disconnect(){}
    show(isIntersecting){this.callback([{target:this.target,isIntersecting}],this);}
  }
  const script=readFileSync(new URL('./public/atmosphere.js',import.meta.url),'utf8');
  const mount=runInNewContext(script+'\nchapterMotion',{
    document:{createElement:canvas,addEventListener(){}},IntersectionObserver,
    requestAnimationFrame(){frames++;return 1;},cancelAnimationFrame(){},
  });
  mount(root,false);
  assert.equal(observer,undefined);
  mount(root,true);
  observer.show(true);
  observer.show(false);
  image.dispatchEvent(new Event('load'));
  observer.show(true);
  mount(root,false);
  image.dispatchEvent(new Event('load'));
  assert.equal(frames,0);
  assert.equal(layer.overlay,undefined);
  mount(root,true);
  observer.show(true);
  observer.show(true);
  image.dispatchEvent(new Event('load'));
  assert.equal(loads,3);
  assert.equal(frames,1);
  assert.ok(layer.overlay);
  mount(root,false);
  assert.equal(layer.overlay,undefined);
});

test('only visible signed-in backgrounds animate, with distinct moving particles and no stale slides',()=>{
  const layers=Array.from({length:35},()=>({
    dataset:{},isConnected:true,
    querySelector(){return this.canvas;},
    append(el){assert.ok(!this.canvas);this.canvas=el;el.remove=()=>{delete this.canvas;};},
  }));
  const [hero,story]=layers;
  const root={querySelectorAll(selector){
    if(selector==='canvas[data-atmosphere]') return layers.map(layer=>layer.canvas).filter(Boolean);
    if(!selector.includes('.photo')) return [];
    assert.match(selector,/\.hero:not\(\.login\)/);
    assert.match(selector,/\.playback/);
    assert.match(selector,/\[data-scene\]/);
    return layers;
  }};
  let observer,clock,reduced=false;
  class IntersectionObserver {
    constructor(callback){this.callback=callback;observer=this;}
    observe(){}
    disconnect(){}
    show(target,ratio=1){this.callback([{target,isIntersecting:true,intersectionRatio:ratio}],this);}
  }
  const mount=runInNewContext(readFileSync(new URL('./public/atmosphere.js',import.meta.url),'utf8')+'\nchapterMotion',{
    document:{createElement:canvas,addEventListener(){}},IntersectionObserver,
    matchMedia:()=>({matches:reduced}),
    requestAnimationFrame(fn){assert.ok(!clock);clock=fn;return 1;},cancelAnimationFrame(){clock=null;},
  });
  let time=1000;
  function tick(){const step=clock;clock=null;step(time+=50);}
  const light={width:3840,height:2160,x:.6,y:.2,kind:'dust'};
  mount(root,true);
  for(const layer of layers) mount.backdrop(layer,light);
  assert.ok(!clock);
  observer.show(hero);
  observer.show(story,0);
  assert.equal(layers.filter(l=>l.canvas).length,1);
  for(const kind of ['dust','rain','snow','ambient']){
    mount.backdrop(hero,{...light,kind});
    const canvas=hero.canvas;
    assert.equal(canvas['data-weather'],kind);
    assert.equal(canvas['aria-hidden'],'true');
    assert.ok(canvas.width*canvas.height<=1000000);
    mount.backdrop(hero,{...light,kind});
    assert.equal(hero.canvas,canvas);
    tick();
    const old=canvas.ctx.marks;
    tick();
    const steps=canvas.ctx.marks.map(([x,y],i)=>[x-old[i][0],y-old[i][1]]);
    assert.ok(steps.flat().every(Number.isFinite));
    assert.ok(new Set(steps.map(([dx,dy])=>dx+dy)).size>40);
  }
  observer.show(story);
  mount.backdrop(hero,undefined);
  assert.equal(hero.canvas,undefined);
  assert.ok(story.canvas);
  observer.show(story,0);
  tick();
  assert.ok(!clock);
  observer.show(hero);
  assert.ok(!hero.canvas);
  mount.backdrop(hero,light);
  assert.ok(hero.canvas);
  const stale=observer;
  mount(root,false);
  stale.show(hero);
  assert.ok(!clock&&!hero.canvas);
  reduced=true;
  mount(root,true);
  assert.equal(observer,stale);
  reduced=false;
  mount(root,true);
  observer.show(hero);
  assert.ok(hero.canvas);
  hero.isConnected=false;
  tick();
  assert.ok(!clock&&!hero.canvas);
});
