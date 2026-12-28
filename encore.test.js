import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {runInNewContext} from 'node:vm';

const window={};
for(const name of ['public/encore','dev/cinema/encore-sample']){
  runInNewContext(readFileSync(new URL('./'+name+'.js',import.meta.url),'utf8'),{window});
}
const ui={
  esc:v=>String(v).replaceAll('<','&lt;'), icon:()=>'', kicker:String, fmt:String,
  many:(n,label)=>n+' '+label+(n===1?'':'s'),cover:({title})=>'<img alt="'+ui.esc(title)+'">',
  button:(cmd,content,icon,classes,attrs)=>'<button data-cmd="'+cmd+'" '+attrs+'>'+content+'</button>',
};
const {chapters,toggle,admin}=window.ReViewEncore(ui);
const story=()=>({year:2026,plays:9,movies:{plays:7},shows:{plays:2},highlights:{}});

test('encore chapters stay out of sparse years and keep their original films, dates and audience denominator',()=>{
  assert.equal(chapters(story()).length,0);
  const d=story(),demo={years:{2026:{stories:{a:d},admin:{}}}};
  window.ReViewEncoreSample(demo);
  assert.equal(demo.years[2026].admin.prices,d.prices);
  assert.equal(d.prices,demo.prices);
  const [pair,tour,gem,box]=chapters(d);
  assert.equal(pair.label,'The unexpected double feature');
  assert.equal(pair.detail,'Comedy → Horror');
  assert.match(pair.content(),/Paddington 2/);
  assert.match(pair.content(),/Jaws/);
  assert.match(pair.content(),/about 14 minutes/);
  assert.equal(tour.label,'The comeback tour');
  assert.equal(tour.detail,'193 days away');
  assert.match(tour.content(),/6 Nov 2025/);
  assert.match(tour.content(),/18 May 2026/);
  assert.equal(gem.label,'The hidden gem');
  assert.match(gem.content(),/Only you/);
  assert.match(gem.content(),/24 viewers finished at least one movie in 2026/);
  assert.equal(box.label,'The box office');
  assert.equal(box.detail,'€84.00');
  d.highlights.hiddenGem.viewers=2;
  assert.match(chapters(d)[2].content(),/You and 1 other finished/);
  assert.ok(d.retrospective.titleGenres.some(x=>x.title==='Severance'&&x.genres.includes('Science Fiction')));
});

test('genre and title metadata stays text, and a short gap is shown as back to back',()=>{
  const item={title:'<b>Title',genre:'<img onload=x>',year:2009};
  const [pair]=chapters({retrospective:{doubleFeature:{first:item,second:item,day:'2025-01-02',gapSeconds:35}}});
  const scene=pair.content();
  assert.doesNotMatch(scene,/<img onload|<b>Title/);
  assert.match(scene,/back to back/);
  assert.match(scene,/2 Jan 2025/);
});

test('box office counts movie plays, handles fractional prices, and updates optional additions independently',()=>{
  const prices={currency:'GBP',ticket:0.1,popcorn:0.2,drink:0.01};
  const d={...story(),prices},state={};
  const current=()=>chapters(d,state)[0];
  assert.equal(current().detail,'£0.70');
  const changes={};
  function click(key){
    const node={dataset:{value:key},setAttribute:(name,val)=>{changes[name]=val},
      closest:()=>({querySelector:name=>changes[name]={}})};
    toggle(d,state,node);
    assert.equal(changes.h1.textContent,current().detail);
    assert.equal(changes['[data-charge="total"]'].textContent,current().detail);
  }
  click('popcorn');
  assert.equal(current().detail,'£2.10');
  assert.equal(changes['aria-pressed'],'true');
  assert.equal(changes['[data-charge="popcorn"]'].textContent,'£1.40');
  click('drink');
  assert.equal(current().detail,'£2.17');
  click('popcorn');
  assert.equal(changes['aria-pressed'],'false');
  assert.equal(current().detail,'£0.77');
  assert.match(current().content(),/aria-pressed="true" data-value="drink"/);
  assert.equal(chapters(d)[0].detail,'£0.70');
  assert.equal(chapters({...d,movies:{plays:0}}).length,0);
  assert.equal(chapters({...d,prices:{...prices,currency:'???'}}).length,0);
  assert.equal(chapters({...d,prices:{...prices,ticket:-1}}).length,0);
  assert.equal(chapters({...d,prices:{...prices,ticket:0}})[0].detail,'£0.00');
});

test('the cinema price form includes one field for each price and a supported currency selector',()=>{
  const form=admin({currency:'EUR',ticket:14,popcorn:6.25,drink:0});
  assert.match(form,/<form class="box-prices /);
  assert.match(form,/<option selected>EUR<\/option>/);
  assert.match(form,/<option>GBP<\/option>/);
  assert.match(form,/<option>USD<\/option>/);
  assert.match(form,/name="popcorn" min="0" max="9999.99" step="0.01" value="6.25"/);
  assert.match(form,/name="drink" [^>]+value="0"/);
  assert.match(form,/name="ticket" [^>]+value="14"/);
  assert.match(form,/type="submit"/);
  assert.match(form,/role="status"/);
  assert.equal(admin(), '');
});
