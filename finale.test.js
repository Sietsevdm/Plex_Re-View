import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {runInNewContext} from 'node:vm';

const script=readFileSync(new URL('./public/finale.js',import.meta.url),'utf8');

function screen(still=false,count=20){
  const window={}, styles={}, images=[], frames=new Map(), listeners=new Set();
  let serial=0, disconnected=false;
  const requestAnimationFrame=fn=>{frames.set(++serial,fn);return serial};
  const cancelAnimationFrame=id=>frames.delete(id);
  const flush=()=>{for(const [id,fn] of [...frames]){frames.delete(id);fn(0)}};
  const icon={naturalWidth:512,addEventListener:(_,fn)=>listeners.add(fn),removeEventListener:(_,fn)=>listeners.delete(fn)};
  const ctx={tiles:[],colours:new Set(),passes:0,
    drawImage(...args){this.tiles.push(args.slice(-4))},
    fillRect(){this.colours.add(this.fillStyle)},
    clearRect(){this.passes++;this.tiles=[]},
  };
  const canvas={clientWidth:1280,clientHeight:720,getContext:()=>ctx};
  const el={isConnected:true,querySelector:s=>s==='canvas'?canvas:icon,style:{setProperty:(k,v)=>styles[k]=v}};
  const document={createElement(){
    const sheet={getContext:()=>({canvas:sheet,drawImage(){},getImageData(x,y,w,h){
      // Synthetic two-colour logo surrounded by a dark border.
      const data=new Uint8ClampedArray(w*h*4);
      for(let j=h/4;j<h*.75;j++) for(let i=w/4;i<w*.75;i++)
        data.set(i<w/2?[250,180,25,255]:[50,240,220,255],(j*w+i)*4);
      return {data};
    }})};
    return sheet;
  }};
  class Image {
    constructor(){images.push(this)}
    finish(ok=true){this.naturalWidth=ok?300:0;(ok?this.onload:this.onerror)()}
    removeAttribute(key){delete this[key]}
  }
  class ResizeObserver {observe(){} disconnect(){disconnected=true}}
  runInNewContext(script,{window,document,Image,ResizeObserver,requestAnimationFrame,cancelAnimationFrame});
  const urls=Array.from({length:count},(_,i)=>'poster-'+i);
  const player=window.ReViewFinale.mount(el,urls,still);
  return {player,canvas,styles,ctx,images,frames,flush,listeners,disconnected:()=>disconnected};
}

test('the finale draws hundreds of upright posters, holds a paused frame and releases pending loads',()=>{
  const {player,canvas,ctx,images,frames,flush,listeners,disconnected}=screen();
  assert.equal(images.length,5);
  images[0].finish(false);
  images[1].finish();
  images[2].finish();
  assert.equal(frames.size,1);
  assert.equal(ctx.passes,0);
  flush();
  assert.equal(ctx.passes,1);
  player.draw(9500);
  assert.equal(ctx.tiles.length,600);
  assert.ok(ctx.tiles.every(([x,y,w,h])=>Number.isFinite(x+y+w+h)&&w>0&&h>w));
  assert.equal(ctx.colours.size,2);
  const passes=ctx.passes;
  player.draw(9500);
  assert.equal(ctx.passes,passes);
  images[3].finish();
  const beforeStop=ctx.passes;
  assert.equal(frames.size,1);
  player.stop();
  assert.equal(frames.size,0);
  player.draw(9600);
  flush();
  assert.equal(ctx.passes,beforeStop);
  assert.equal(canvas.width,0);
  assert.ok(disconnected());
  assert.equal(listeners.size,0);
  assert.ok(images.slice(4).every(img=>!img.onload&&!img.onerror&&!img.src));
});

test('a large year uses a bounded atlas and batches poster loads into one frame',()=>{
  const {player,images,flush,ctx}=screen(true,1000);
  for(const image of images) image.finish();
  assert.equal(images.length,256);
  flush();
  assert.equal(ctx.passes,1);
  player.stop();
});

test('reduced motion resolves immediately and all failed posters leave the static logo visible',()=>{
  for(const ok of [true,false]){
    const {player,ctx,styles,images,flush}=screen(true,1);
    images[0].finish(ok);
    flush();
    player.draw(0);
    assert.equal(ctx.tiles.length,ok?600:0);
    assert.equal(Number(styles['--mark']),ok?0:1);
    assert.equal(Number(styles['--billed']),1);
    const passes=ctx.passes;
    player.draw(11000);
    assert.equal(ctx.passes,passes);
    player.stop();
  }
});
