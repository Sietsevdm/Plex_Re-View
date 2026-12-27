import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {runInNewContext} from 'node:vm';

function canvas() {
  const gradient = () => ({addColorStop() {}});
  const ctx = {
    draws:0, clears:0,
    createLinearGradient:gradient, createRadialGradient:gradient,
    createImageData:(w,h) => ({data:new Uint8ClampedArray(w*h*4)}),
    clearRect() { this.clears++; },
    drawImage(sprite,...coords) {
      assert.ok(sprite.width && sprite.height && coords.every(Number.isFinite));
      this.draws++;
    },
  };
  for (const name of ['save','restore','translate','rotate','scale','beginPath','closePath',
    'moveTo','lineTo','bezierCurveTo','quadraticCurveTo','arc','clip','stroke','fill','fillRect','putImageData']) {
    ctx[name] = () => {};
  }
  return {ctx, getContext:() => ctx, setAttribute() {}};
}

test('all chapter effects share one visible clock and release their canvases when disabled', () => {
  const tiers = {server:5,graveyard:5,owl:5,phoenix:1,lion:1,cat:1};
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
  const root = {querySelectorAll: selector => selector==='.chapter-art canvas' ? canvases() : layers};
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

  document.hidden=true;
  events.visibilitychange();
  tick(2650);
  assert.equal(pending.size,0);
  for (const {ctx} of canvases()) assert.equal(ctx.clears,1);
  document.hidden=false;
  events.visibilitychange();
  tick(2700);
  for (const {ctx} of canvases()) assert.equal(ctx.clears,2);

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
