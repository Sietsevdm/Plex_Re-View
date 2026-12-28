import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const source=readFileSync(new URL('./public/playback.js',import.meta.url),'utf8');

function player(mode='playback'){
  const events={},steps=[],window={};
  const root={addEventListener:(name,fn)=>{events[name]=fn}};
  runInNewContext(source,{window,document:root});
  const screen={
    isConnected:true,
    matches:selectors=>selectors.split(',').includes('.'+mode),
    querySelector(selector){
      if(selector.includes('.between')) return {getBoundingClientRect:()=>({bottom:80})};
      if(selector==='.segments') return {parentElement:{getBoundingClientRect:()=>({top:720})}};
      const cmd=selector.match(/data-cmd="([^"]+)"/)[1];
      return {cmd,disabled:this.disabled};
    },
    getBoundingClientRect:()=>({width:400,left:10}),
  };
  window.ReViewPlayback({}).bindTouch(root,button=>steps.push(button.cmd));
  function fire(name,x,y=320,opts={}){
    const target={closest:selector=>selector.includes('.playback')?screen:opts.onControl};
    events['pointer'+name]({pointerType:'touch',pointerId:1,isPrimary:true,target,
      clientX:x,clientY:y,timeStamp:name==='down'?0:180,...opts});
  }
  function drag(from,to,options={}){
    fire('down',from,options.y,options);
    fire('up',to,options.endY??options.y,{timeStamp:options.duration??180});
  }
  return {screen,steps,fire,drag};
}

test('right taps and left-to-right swipes use Next, including during credits',()=>{
  for(const mode of ['playback','credit-roll']){
    const {steps,drag}=player(mode);
    drag(355,355);drag(50,50);drag(90,330);drag(350,150);
    assert.deepEqual(steps,['next','prev','next','prev'].map(c=>mode==='credit-roll'?'roll-'+c:c));
  }
});

test('only deliberate single-finger gestures on free space can change chapters',()=>{
  const {steps,screen,fire,drag}=player();
  drag(200,201);drag(360,360,{y:40});drag(360,360,{y:780});
  drag(330,330,{onControl:true});drag(350,350,{pointerType:'mouse'});
  drag(350,350,{duration:800});drag(320,342);drag(60,300,{endY:560});
  fire('down',340);fire('move',340,420);fire('up',340);
  fire('down',50);fire('cancel',80);fire('up',320);
  fire('down',50);fire('down',210,320,{isPrimary:false,pointerId:2});fire('up',320);
  screen.disabled=true;drag(90,300);
  screen.disabled=false;fire('down',80);screen.isConnected=false;fire('up',300);
  assert.deepEqual(steps,[]);
  for(const mode of ['quiz-screen','exploring']){
    const p=player(mode);
    p.drag(60,300);p.drag(355,355);
    assert.deepEqual(p.steps,[]);
  }
});
