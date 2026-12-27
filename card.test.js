import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {runInNewContext} from 'node:vm';

const source = readFileSync(new URL('./public/card.js', import.meta.url), 'utf8');
const {drawReviewCard, reviewCardControls} = runInNewContext(source + '\n({drawReviewCard, reviewCardControls})', {
  document: {fonts: {load: async () => []}},
});
const hero = {naturalWidth:1920,naturalHeight:1080};
const poster = {naturalWidth:500,naturalHeight:750};
const art = {naturalWidth:900,naturalHeight:900};
const d = {
  year:2026, plays:240, totalSeconds:720000, streak:19, server:{rank:7},
  user:{name:'ViewerX',thumb:'private-avatar'}, twin:{name:'OtherViewer'},
  shows:{top:[{title:'A show',plays:6,seconds:12600}]}, movies:{top:[]},
};
const chapter = {number:8,label:'Biggest binge',value:'12 hours',description:'Three movies in one day',art};

// Inspect the actual text and image commands sent to the export canvas.
async function render(overrides) {
  const lines = [], images = [];
  const noop = () => {};
  const gradient = () => ({addColorStop: noop});
  const ctx = {
    fillRect:noop, save:noop, restore:noop, beginPath:noop, arc:noop, fill:noop, roundRect:noop, clip:noop,
    createLinearGradient:gradient, createRadialGradient:gradient,
    drawImage(image) { images.push(image); },
    measureText(text) {
      const size = parseFloat(this.font.split(' ')[1]);
      return {actualBoundingBoxAscent:size*.75, width:Array.from(text).length*size*.48};
    },
    fillText(text,x,y) {
      assert.ok(x>=0 && x<1080 && y>=0 && y<1920);
      assert.doesNotMatch(text,/undefined|NaN|\p{Surrogate}/u);
      lines.push(text);
    },
  };
  const canvas = {getContext:type=>type==='2d'?ctx:null};
  await drawReviewCard({canvas,d,hero,poster,server:'ServerY',persona:'The Loyalist',...overrides});
  assert.deepEqual([canvas.width,canvas.height],[1080,1920]);
  return {text:lines.join(' '),images};
}

test('share options escape chapter labels, default to hiding names and preserve selection', () => {
  const defaults = reviewCardControls();
  assert.match(defaults, /value="-1" selected>Full recap/);
  assert.match(defaults, /data-card="privacy" checked/);
  const html = reviewCardControls({labels:['<u> & "test"'],chapterIndex:0,design:'ticket',privacy:false});
  assert.match(html,/value="0" selected>&#60;u&#62; &#38; &#34;test&#34;/);
  assert.match(html,/value="ticket" selected>Cinema ticket/);
  assert.doesNotMatch(html,/<u>|checked/);
});

for (const design of ['classic', 'poster', 'ticket']) {
  test(design + ' exports a full recap with optional viewer and server credits', async () => {
    const named = await render({design,privacy:false});
    assert.match(named.text,/ViewerX/);
    assert.match(named.text,/ServerY/);
    const hidden = await render({design,privacy:true});
    assert.match(hidden.text,/200 Hours watched/);
    assert.match(hidden.text,/19 Day streak/);
    assert.match(hidden.text,/THE LOYALIST/);
    assert.doesNotMatch(hidden.text,/ViewerX|ServerY|OtherViewer/);
    assert.deepEqual(hidden.images,design==='classic'?[hero,poster]:[hero]);
  });

  test(design + ' uses only the chosen chapter and omits all identity fields in private mode', async () => {
    const result = await render({design,chapter,privacy:true});
    assert.match(result.text,/CHAPTER 08/);
    assert.match(result.text,/BIGGEST BINGE/);
    assert.match(result.text,/12 HOURS/);
    assert.match(result.text,/Three movies in one day/);
    assert.doesNotMatch(result.text,/ViewerX|ServerY|OtherViewer|Hours watched|THE LOYALIST|A show/);
    assert.deepEqual(result.images,[art]);
  });

  test(design + ' handles missing images, numeric zero and long names', async () => {
    const result = await render({
      design,d:{...d,user:{name:'🍿'.repeat(200)}},hero:null,poster:null,
      chapter:{...chapter,art:null,label:'The graveyard',value:0},
    });
    assert.match(result.text,/THE GRAVEYARD 0 /);
    assert.match(result.text,/🍿…/);
    assert.deepEqual(result.images,[]);
  });
}
