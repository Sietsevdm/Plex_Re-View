import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {runInNewContext} from 'node:vm';

const window={};
for(const name of ['studio','collection']){
  runInNewContext(readFileSync(new URL('./public/'+name+'.js',import.meta.url),'utf8'),{window});
}
const ui={
  esc:String,icon:()=>'',big:String,kicker:String,number:String,hours:String,fmt:String,pct:String,
  many:(n,label)=>n+' '+label+(n===1?'':'s'),
  button:(cmd,content,icon,classes,attrs)=>'<button '+attrs+'>'+content+'</button>',
};
const collection=window.ReViewCollection(ui),studio=window.ReViewStudio(ui);

test('the award scene and thumbnail use the earned count including secrets, independent of selection',()=>{
  const d={plays:200,streak:1,abandoned:0,totalSeconds:720000,binge:{seconds:2400},
    highlights:{nightSeconds:0,directPlays:0,calendar:[],rewatches:[],rescued:{count:0},secrets:[]}};
  const check=(count,prize,summary)=>{
    const scene=collection.chapters(d,{}).find(s=>s.label==='Achievements');
    assert.equal(collection.earned(d).length,count);
    assert.equal(scene.detail,summary);
    assert.equal(scene.thumbnail,'assets/prize-'+prize+'.jpg');
    assert.ok(scene.html.includes('src="'+scene.thumbnail+'"'));
    const selected=collection.achievements(d,2,true);
    assert.ok(selected.includes('src="'+scene.thumbnail+'"'));
    assert.match(selected,/Unstoppable progress/);
    assert.ok(collection.achievements(d).includes(summary));
  };
  check(0,'slate','0 of 5 unlocked');
  d.highlights.secrets.push({id:6,name:'Triple Bill',rule:'Three movies.'});
  check(1,'ticket','0 of 5 unlocked + 1 secret');
  d.streak=30;
  check(2,'reel','1 of 5 unlocked + 1 secret');
  d.abandoned=30;
  check(3,'reel','2 of 5 unlocked + 1 secret');
  d.highlights.nightSeconds=360000;
  check(4,'camera','3 of 5 unlocked + 1 secret');
  d.binge.seconds=36000;
  check(5,'camera','4 of 5 unlocked + 1 secret');
  d.split={plex:360000,silo:360000};
  check(6,'crown','5 of 6 unlocked + 1 secret');
  d.highlights.secrets.push({id:7,name:'Déjà View',rule:'Three days.'});
  check(7,'crown','5 of 6 unlocked + 2 secrets');
  assert.equal(collection.achievements({...d,plays:0}),'');
});

test('personality scenes and thumbnails follow the trait, keeping the year and explanation',()=>{
  const groups={
    'portrait-marathon':['binge','completionist','weekend'],
    'portrait-explorer':['explorer'],
    'portrait-night':['night-owl'],
    'portrait-rewind':['rewatcher','ritualist','loyalist'],
    'viewing-personality':['film-critic','cinephile','casual','balanced','unknown'],
  };
  for(const [art,ids] of Object.entries(groups)) for(const id of ids){
    const p={id,name:'The Viewer',reason:'Your watch history',description:'Your style'};
    const scene=studio.persona(p,2024);
    assert.equal(scene.thumbnail,'assets/'+art+'.jpg');
    assert.equal(scene.detail,p.name);
    for(const text of ['src="'+scene.thumbnail+'"','2024','Viewer',p.description,p.reason])
      assert.ok(scene.html.includes(text),text);
  }
});
