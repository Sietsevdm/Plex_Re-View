import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {setImmediate} from 'node:timers/promises';
import {runInNewContext} from 'node:vm';
import {buildWrapped} from './stats.js';

const script = ['profiles','traffic','settings','collection','watchpath','card','compare','credits','countries','studio','eras','quiz','warmup','rabbit','encore','finale','reel','playback','library','cinema']
  .map(name => readFileSync(new URL('./public/'+name+'.js', import.meta.url), 'utf8')).join('\n');

// Exercise the real page router and renderer without an account or an external server.
async function page(hash, response, profile={}, sample, onChart, capture) {
  const events = {};
  const records = {
    set innerHTML(html) {
      root.innerHTML = root.innerHTML.replace(/(<section class="server-records"[^>]*>)[\s\S]*?<\/section>/, (_, start) => start + html + '</section>');
    },
  };
  const root = {
    get innerHTML(){return this.markup},
    set innerHTML(html){this.markup=html;capture?.render(html)},
    querySelector: selector => selector==='.server-records' ? records : capture?.lookup(selector)??null,
    querySelectorAll: selector => selector==='.chart' && onChart ? [onChart(root.innerHTML)] : [],
    addEventListener: (name, fn) => { events[name] = fn; },
    style: {setProperty() {}}, classList: {toggle() {}},
  };
  const location={hash};
  const window = {addEventListener(name,fn){events[name]=fn}, scrollTo() {}};
  if(capture?.interval) window.setInterval=capture.interval;
  window.parent = window;
  const user = {id:'1', name:'Viewer', server:'Cinema', years:[2026,2025], ...profile};
  runInNewContext(script, {
    live: {connect: async () => user, load: typeof response==='function' ? response : async () => response},
    document: {getElementById: () => root, addEventListener() {}, fonts:{load:async()=>[]}},
    ...capture?.browser,
    sample, window, location,
    matchMedia: () => ({matches:true}), cancelAnimationFrame() {},
    IntersectionObserver: class { disconnect() {} observe() {} },
  });
  await setImmediate();
  return {
    html: () => root.innerHTML,
    changeYear: value => events.change({target:{matches:sel=>sel==='.year select',value:String(value)}}),
    changeScope: value => events.change({target:{matches:sel=>sel==='.source-picker select',value}}),
    compareYear: (compare,value) => events.change({target:{matches:()=>false,dataset:{compare},value:String(value)}}),
    navigate: hash => {location.hash=hash;return events.hashchange()},
    click: (cmd, value, element={}) => events.click({target:{closest: () => ({dataset:{cmd,value},...element})}}),
    cardOption: (card,value)=>events.change({target:{matches:()=>false,dataset:{card},value:String(value),checked:value}}),
  };
}

function buttons(html, cmd) {
  return (html.match(/<button\b[^>]*>[\s\S]*?<\/button>/g) ?? [])
    .filter(button => button.includes(`data-cmd="${cmd}"`));
}

function buttonValue(button) {
  const value = button?.match(/data-value="([^"]+)"/)?.[1];
  assert.ok(value,'Expected a button with a value');
  return value;
}

// Device approval uses a controllable clock and only the server's public fields.
async function loginPage(client={}, {dialog,portrait=false}={}) {
  const events={}, timers=new Map(), selections=[];
  const location={hash:'#admin',pathname:'/'};
  let signedIn=false;
  const user={id:'silo:99:profile',provider:'silo',name:'Mila',years:[2026],siloEnabled:true};
  let prompt;
  const root={
    append(element){assert.equal(element,dialog)},
    querySelector:sel=>sel==='.link-prompt'?prompt:null,querySelectorAll:()=>[],
    insertAdjacentHTML(where,html){
      assert.equal(where,'beforeend');
      prompt={html,isConnected:true,showModal(){this.open=true},remove(){prompt=null}};
    },
    addEventListener:(name,fn)=>{events[name]=fn},
    classList:{toggle(){}},style:{setProperty(){}},
  };
  const live={
    siloEnabled:true,
    connect:async()=>signedIn?user:null,
    load:async (route,year,scope)=>{selections.push([route,year,scope]);return recap(2)},
    startSilo:async()=>({status:'pending',userCode:'1234-5678',verificationUrl:'https://silo.example/activate?code=12345678',interval:6}),
    pollSilo:async()=>({status:'profiles',profiles:[
      {id:'a',name:'Mila <A>',hasPin:true},{id:'b',name:'Mila B',hasPin:false},
    ]}),
    selectSilo:async profile=>{selections.push({...profile});signedIn=true;return {status:'ok'}},
    cancelSilo:async()=>{},
    ...client,
  };
  runInNewContext(script,{
    live, location, URL, AbortController,
    history:{replaceState(_,__,url){location.hash=url.slice(location.pathname.length)}},
    document:{getElementById:()=>root,addEventListener(name,fn){events[name]=fn},
      createElement(tag){assert.equal(tag,'dialog');return dialog}},
    window:{HTMLDialogElement:class {},addEventListener(name,fn){events[name]=fn},scrollTo(){}},
    setTimeout(fn,delay){timers.set(fn,delay);return fn},
    clearTimeout(id){timers.delete(id)},
    cancelAnimationFrame(){},matchMedia:query=>({matches:query==='(orientation: portrait)'?portrait:true}),
    IntersectionObserver:class {disconnect(){} observe(){}},
  });
  await setImmediate();
  return {
    html:()=>root.innerHTML, selections,
    prompt:()=>prompt?.open?prompt.html:'',
    closePrompt(value){assert.ok(prompt?.open);prompt.returnValue=value;return prompt.onclose()},
    escape:()=>events.keydown({key:'Escape',preventDefault(){}}),
    navigate:hash=>{location.hash=hash;return events.hashchange()},
    click:(cmd,value,element={})=>events.click({target:{closest:()=>({dataset:{cmd,value},setAttribute(){},...element})}}),
    timerCount:()=>timers.size,
    freeze:()=>events.pagehide({persisted:true}),
    restore:()=>events.pageshow({persisted:true}),
    nextPoll(delay=6000){
      assert.equal(timers.size,1);
      const [[fn,ms]]=timers;
      assert.equal(ms,delay);
      timers.delete(fn);
      return fn();
    },
    async pin(value){
      const pin={value};
      await events.submit({target:{matches:q=>q==='.silo-pin',elements:{pin}},preventDefault(){}});
      assert.equal(pin.value,'');
    },
  };
}

test('the sign-in trailer loads one local cut on demand and releases playback on close',async()=>{
  for(const portrait of [false,true]){
    const calls=[],fallback={hidden:true};
    const video={
      async play(){calls.push('play')},pause(){calls.push('pause')},
      removeAttribute(name){delete this[name]},load(){calls.push('load')},
    };
    const dialog={
      setAttribute(){},querySelector:selector=>selector==='video'?video:fallback,
      showModal(){calls.push('show')},close(){this.onclose()},remove(){calls.push('remove')},
    };
    const {html,click}=await loginPage({siloEnabled:portrait},{dialog,portrait});
    assert.match(buttons(html(),'trailer')[0],/aria-haspopup="dialog".*Watch trailer/);
    assert.doesNotMatch(html(),/<video|\.mp4/);
    await click('trailer',null,{focus(){calls.push('focus')}});
    assert.equal(video.src,portrait?'/trailers/re-view-mobile.mp4':'/trailers/re-view.mp4');
    assert.match(dialog.innerHTML,/controls playsinline muted/);
    assert.ok(dialog.innerHTML.includes(`href="${video.src}" download`));
    if(portrait) {video.onerror();assert.equal(fallback.hidden,false)}
    dialog.onclick({target:dialog});
    assert.equal(video.src,undefined);
    assert.deepEqual(calls,['show','play','pause','load','remove','focus']);
    if(portrait) {await click('silo-start');assert.equal(buttons(html(),'trailer').length,0)}
  }
});

test('sign-in defaults to a protected recap and sends only a deliberate change to either provider',async()=>{
  const choices=[];
  for(const provider of ['login','silo-start']){
    const app=await loginPage({
      signIn:async spoilers=>choices.push(spoilers),
      startSilo:async(_,spoilers)=>{choices.push(spoilers);return {status:'pending',userCode:'1234-5678'}},
    });
    assert.match(buttons(app.html(),'login-spoilers')[0],/role="switch"\s+aria-checked="true"/);
    assert.match(buttons(app.html(),'silo-start')[0],/src="\/assets\/silo-mark\.svg"/);
    await app.click('login-spoilers');
    await app.click(provider);
  }
  assert.deepEqual(choices,[false,false]);
});

test('only configured Silo servers offer another provider alongside Plex', async () => {
  const {html}=await loginPage({siloEnabled:false});
  assert.match(html(),/Sign in with Plex/);
  assert.doesNotMatch(html(),/Sign in with Silo/);
});

test('local film artwork respects reduced motion and can be toggled without restarting Silo approval', async () => {
  const {html,click,timerCount,nextPoll}=await loginPage();
  assert.match(html(),/data-motion="film"/);
  assert.match(html(),/src="assets\/year-in-film-2026\.jpg"/);
  assert.match(buttons(html(),'motion')[0],/aria-pressed="false"/);
  await click('silo-start');
  await click('motion');
  assert.equal(timerCount(),1);
  await nextPoll();
  assert.match(buttons(html(),'motion')[0],/aria-pressed="true"/);
  await click('motion');
  await click('silo-profile','0');
  assert.match(html(),/silo-pin/);
  assert.match(buttons(html(),'motion')[0],/aria-pressed="false"/);
});

test('a Silo PIN retry stays on the profile screen and later opens the signed-in viewer’s home', async () => {
  let attempts=0;
  const {html,click,pin,nextPoll,selections}=await loginPage({
    async selectSilo(profile){
      if(++attempts===1) throw Object.assign(new Error('Incorrect PIN.'),{status:403});
      if(attempts===2) throw Object.assign(new Error('Try again later.'),{status:429});
      this.connect=async()=>({provider:'silo',id:'silo:99:a',name:'Mila',years:[2026],siloEnabled:true});
      selections.push({...profile});
      return {status:'ok'};
    },
  });
  assert.match(html(),/Sign in with Silo/);
  await click('silo-start');
  assert.match(html(),/1234 5678/);
  assert.match(html(),/href="https:\/\/silo\.example\/activate\?code=12345678" target="_blank" rel="noopener noreferrer"/);
  await nextPoll();
  assert.match(html(),/Mila &#60;A&#62;/);
  assert.doesNotMatch(html(),/1234 5678/);
  await click('silo-profile','0');
  assert.match(html(),/type="password" maxlength="72" required autocomplete="off"/);
  await pin('0001');
  assert.match(html(),/Incorrect PIN/);
  assert.doesNotMatch(html(),/0001/);
  await pin('0002');
  assert.match(html(),/Try again later/);
  await pin('0003');
  assert.deepEqual(selections,[{id:'a',pin:'0003'},['home',2026,'all']]);
  assert.doesNotMatch(html(),/data-cmd="admin"|0003|Profile PIN/);
});

test('approval of a single PIN-free profile opens the home page directly', async () => {
  const {html,click,selections,nextPoll,timerCount}=await loginPage({
    async pollSilo(){
      this.connect=async()=>({provider:'silo',id:'silo:99:a',name:'Mila',years:[2026],siloEnabled:true});
      return {status:'ok'};
    },
  });
  await click('silo-start');
  await nextPoll();
  assert.deepEqual(selections,[['home',2026,'all']]);
  assert.match(html(),/My Re-View/);
  assert.equal(timerCount(),0);
});

test('a profile without a PIN can be chosen after backing out of a protected one', async () => {
  const {html,click,selections,nextPoll}=await loginPage();
  await click('silo-start');
  await nextPoll();
  await click('silo-profile','0');
  await click('silo-back');
  await click('silo-profile','1');
  assert.deepEqual(selections,[{id:'b'},['home',2026,'all']]);
  assert.match(html(),/My Re-View/);
});

test('polling respects server timing, suppresses invalid URLs and returns to sign-in after expiry', async () => {
  let attempts=0;
  const {html,click,nextPoll,timerCount}=await loginPage({
    startSilo:async()=>({status:'pending',userCode:'0000-0001',verificationUrl:'javascript:alert(1)',interval:6}),
    pollSilo:async()=>{
      if(++attempts===1) return {status:'pending',interval:12};
      throw Object.assign(new Error(),{status:410});
    },
  });
  await click('silo-start');
  assert.match(html(),/0000 0001/);
  assert.doesNotMatch(html(),/Open Silo|javascript:/);
  await nextPoll();
  await nextPoll(12000);
  assert.match(html(),/Silo code expired/);
  assert.match(html(),/Sign in with Silo/);
  assert.equal(timerCount(),0);
});

test('cancellation discards a late approval and stops polling', async () => {
  const gate=Promise.withResolvers();
  let pollSignal,cancels=0;
  const {html,click,nextPoll,selections,timerCount}=await loginPage({
    pollSilo:signal=>{pollSignal=signal;return gate.promise},
    cancelSilo:async()=>{cancels++},
  });
  await click('silo-start');
  const pending=nextPoll();
  await click('silo-cancel');
  assert.ok(pollSignal.aborted);
  assert.equal(cancels,1);
  gate.resolve({status:'ok'});
  await pending;
  assert.equal(timerCount(),0);
  assert.deepEqual(selections,[]);
  assert.match(html(),/Sign in with Silo/);
  assert.doesNotMatch(html(),/Waiting for approval/);
});

test('a restored tab checks the active cookie instead of restoring the previous Silo profiles',async()=>{
  const {html,click,nextPoll,freeze,restore}=await loginPage();
  await click('silo-start');
  await nextPoll();
  assert.match(html(),/Mila B/);
  freeze();
  assert.equal(html(),'');
  await restore();
  assert.match(html(),/Sign in with Silo/);
  assert.doesNotMatch(html(),/Mila B|1234 5678/);
});

test('a standalone Silo viewer can switch to Plex on the leaderboard and Data, with no admin privileges', async () => {
  for(const hash of ['#leaderboard','#data']){
    const calls=[];
    const {html,changeScope,navigate}=await page(hash,async (route,year,scope)=>{
      calls.push(scope);
      return route==='home'?recap(2):{year,viewers:[]};
    },{siloEnabled:true,id:'silo:23:guest',provider:'silo'});
    assert.doesNotMatch(html(),/data-cmd="admin"|<option value="plex" disabled>/);
    await changeScope('plex');
    assert.deepEqual(calls,['all','plex']);
    await navigate('');
    assert.deepEqual(calls,['all','plex','all']);
    assert.match(html(),/<option value="all" selected>/);
    assert.match(html(),/<option value="plex" disabled>/);
  }
});

test('main navigation pairs icons with labels and marks one current page for each role', async () => {
  for (const [hash,isAdmin,current] of [['',false,'home'],['#admin',false,'home'],['#user/2',true,'home'],['#data',true,'data']]) {
    const data = current==='data' ? {bandwidth:null,records:{totalPlays:0}} : recap(2);
    const {html} = await page(hash,data,{isAdmin});
    const nav = html().match(/<nav aria-label="Main">(.*?)<\/nav>/)[1];
    const links = [...nav.matchAll(/data-cmd="([^"]+)"([^>]*)><svg aria-hidden="true".*?<\/svg>([^<]+)<\/button>/g)];
    const labels = ['My Re-View','Leaderboard','Data'];
    if(isAdmin) labels.push('Admin');
    assert.deepEqual(links.map(link=>link[3]),labels);
    assert.deepEqual(links.filter(link=>link[2].includes('aria-current="page"')).map(link=>link[1]),[current]);
    assert.doesNotMatch(nav,/undefined/);
    assert.match(html(),/aria-label="Year"/);
    assert.equal(html().includes('<option value="" selected>All time</option>'),current==='data');
  }
});

test('multi-server home and empty recaps respond to the selected scope without exposing admin controls', async () => {
  const calls=[];
  const load=async (route,year,scope)=>{
    calls.push([route,year,scope]);
    return {...recap(2),plays:scope==='silo'?0:2,profiles:{plex:'Viewer',silo:'Viewer <2>'},
      split:{plex:5400,silo:4200,plexPlays:1,siloPlays:1,duplicates:1}};
  };
  const {html,changeScope,click}=await page('#admin',load,{siloEnabled:true});
  assert.deepEqual(calls,[['home',2026,'all']]);
  assert.match(html(),/All servers/);
  assert.match(html(),/Viewer &#60;2&#62;/);
  assert.match(html(),/1 imported copy skipped/);
  assert.doesNotMatch(html(),/Profile links|Manage links|data-cmd="admin"/);
  await changeScope('silo');
  assert.match(html(),/No plays<br>on Silo/);
  await click('scope','all');
  assert.deepEqual(calls.map(c=>c[2]),['all','silo','all']);
  assert.match(html(),/Overall rank/);
});

test('the admin overview shows only aggregate figures and refresh, including on the previous links route',async()=>{
  for(const hash of ['#admin','#admin/links','#admin/overview']){
    const load=async route=>{
      assert.equal(route,'admin');
      return {seconds:10800,plays:3,activeUsers:2,totalUsers:4,months:Array(12).fill(0),
        platforms:[{title:'TV',plays:2,seconds:7200}],viewers:[{name:'Private name',id:'3'}]};
    };
    const {html}=await page(hash,load,{isAdmin:true,siloEnabled:true});
    assert.match(html(),/Server overview/);
    assert.match(html(),/Active viewers/);
    assert.match(html(),/Refresh data/);
    assert.match(html(),/Watch time by month/);
    assert.match(html(),/Devices/);
    assert.doesNotMatch(html(),/Private name|All users|Profile links|Choose profile|data-pair|data-cmd="viewer"/);
  }
});

const plexSession={id:'1',name:'Alex <P>',provider:'plex',siloEnabled:true,siloLoginEnabled:true,
  years:[2026],linked:false,linkToken:'session-link-token'};
const siloSession={...plexSession,id:'silo:22:default',provider:'silo'};

test('Plex viewers can start Silo linking or restore missing access from a protected homepage',async()=>{
  for(const linked of [true,false]){
    let token;
    const app=await loginPage({
      connect:async()=>({...plexSession,linked,needsSiloSignIn:linked,reconnectLibrary:linked}),
      load:async()=>({...recap(3),playback:{spoilers:true}}),
      linkSilo:async proof=>{token=proof;return {status:'pending',flowId:'new',userCode:'1234-5678'}},
    });
    await app.navigate('');
    assert.match(buttons(app.html(),'home-silo')[0],/silo-mark\.svg.*Sign in with Silo/);
    assert.doesNotMatch(app.html(),/Hours watched|Your top 5/);
    await app.click('home-silo');
    assert.equal(token,plexSession.linkToken);
    assert.match(app.html(),/Waiting for approval/);
  }
  for(const profile of [siloSession,{...plexSession,linked:true},{...plexSession,siloLoginEnabled:false}]){
    const app=await loginPage({connect:async()=>profile});
    await app.navigate('');
    assert.equal(buttons(app.html(),'home-silo').length,0);
  }
});

test('a fresh Plex login asks about Silo before loading any recap and can continue without linking',async()=>{
  for(const value of ['skip','']){
    let first=true;
    const app=await loginPage({connect:async()=>{
      if(!first) return plexSession;
      first=false;
      return {...plexSession,offerLink:true};
    }});
    assert.deepEqual(app.selections,[]);
    assert.match(app.html(),/Alex &#60;P&#62;.*on Plex/);
    assert.match(buttons(app.html(),'add-silo')[0],/silo-mark\.svg.*Sign in with Silo/);
    assert.match(buttons(app.html(),'skip-silo')[0],/Continue with Plex/);
    assert.doesNotMatch(app.html(),/session-link-token|<select|Your top 5|My Re-View|premiere-lock/);
    if(value==='skip') await app.click('skip-silo');
    else await app.escape();
    assert.deepEqual(app.selections,[['home',2026,'all']]);
    assert.equal(app.prompt(),'');
    assert.match(app.html(),/Link Silo account/);
    await app.navigate('');
    assert.equal(app.prompt(),'');
    assert.equal(buttons(app.html(),'add-silo').length,0);
    await app.navigate('#accounts');
    assert.match(app.html(),/data-cmd="link-start"/);
  }
});

test('cancelling Silo sign-in returns to the choice and keeps the original Plex login',async()=>{
  const calls=[];
  const app=await loginPage({
    connect:async()=>({...plexSession,offerLink:!calls.length}),
    linkSilo:async token=>{
      calls.push(token);
      return {status:'pending',userCode:'1234-5678',flowId:'the-link'};
    },
  });
  assert.deepEqual(calls,[]);
  await app.click('add-silo');
  assert.deepEqual(calls,[plexSession.linkToken]);
  assert.match(app.html(),/1234 5678/);
  await app.click('silo-cancel');
  assert.equal(app.prompt(),'');
  assert.deepEqual(app.selections,[]);
  assert.match(app.html(),/Continue with Plex/);
  await app.click('skip-silo');
  assert.deepEqual(app.selections,[['home',2026,'all']]);
});

test('the first homepage request waits for the selected Silo profile and its PIN',async()=>{
  let linked=false;
  const app=await loginPage({
    connect:async()=>({...plexSession,linked,offerLink:!linked,healthToken:linked?'both':'plex'}),
    linkSilo:async token=>{
      assert.equal(token,plexSession.linkToken);
      return {status:'pending',userCode:'1234-5678',interval:6,flowId:'choice'};
    },
    selectSilo:async ({id,pin},signal,flowId)=>{
      assert.equal(id,'a');
      assert.equal(pin,'0123');
      assert.equal(flowId,'choice');
      linked=true;
      return {status:'ok',linked:true};
    },
    load:async (route,year,scope,compare,proof)=>{
      app.selections.push([route,scope,proof]);return recap(2);
    },
  });
  await app.click('add-silo');
  await app.nextPoll();
  await app.click('silo-profile','0');
  assert.deepEqual(app.selections,[]);
  await app.pin('0123');
  assert.deepEqual(app.selections,[['home','all','both']]);
  assert.match(app.html(),/Plex and Silo linked/);
});

test('a missing linked library is optional and a failed approval still allows continuing',async()=>{
  let first=true;
  const app=await loginPage({
    connect:async()=>{
      const profile={...plexSession,linked:true,needsSiloSignIn:true,reconnectLibrary:true,offerLink:first};
      first=false;return profile;
    },
    linkSilo:async()=>{throw new Error('Try again <later>')},
  });
  assert.match(app.html(),/Reconnect Silo/);
  assert.match(app.html(),/history stays combined/);
  await app.click('add-silo');
  assert.match(app.html(),/Try again &#60;later&#62;/);
  assert.deepEqual(app.selections,[]);
  await app.click('skip-silo');
  assert.deepEqual(app.selections,[['home',2026,'all']]);
  assert.match(app.html(),/Manage link/);
});

test('a first Silo sign-in offers Plex only after approval and optional profile choice',async()=>{
  for(const choose of [true,false]){
    const calls=[];
    function approved(){
      this.connect=async()=>siloSession;
      return {status:'ok',offerLink:true};
    }
    const app=await loginPage({
      ...(choose?{selectSilo:approved}:{pollSilo:approved}),
      linkPlex:async token=>calls.push(token),
    });
    await app.click('silo-start');
    assert.equal(app.prompt(),'');
    await app.nextPoll();
    if(choose){
      assert.equal(app.prompt(),'');
      await app.click('silo-profile','1');
    }
    assert.match(app.prompt(),/on Silo/);
    assert.match(app.prompt(),/Sign in with Plex/);
    assert.deepEqual(calls,[]);
    await app.closePrompt('link');
    assert.deepEqual(calls,[siloSession.linkToken]);
  }
});

test('restored, linked and ineligible viewers skip the prompt',async()=>{
  for(const options of [{offerLink:false},{linked:true},{siloLoginEnabled:false},{linkToken:null},{linkComplete:true},{reconnected:true}]){
    const app=await loginPage({connect:async()=>({...plexSession,offerLink:true,...options})});
    assert.equal(app.prompt(),'');
    assert.equal(buttons(app.html(),'add-silo').length,0);
    assert.deepEqual(app.selections,[['home',2026,'all']]);
  }
});

test('a Plex viewer links only after Silo approval and PIN verification, then reloads their own recap',async()=>{
  let session=plexSession;
  const calls=[];
  const {html,click,pin,nextPoll,navigate,selections}=await loginPage({
    connect:async()=>session,
    linkSilo:async (token,signal)=>{
      calls.push(['start',token,signal.aborted]);
      return {status:'pending',userCode:'1234-5678',interval:6,flowId:'the-link'};
    },
    pollSilo:async (signal,flowId)=>{
      calls.push(['poll',flowId]);
      return {status:'profiles',profiles:[{id:'p',name:'Alex S',hasPin:true},{id:'q',name:'Sam',hasPin:false}]};
    },
    selectSilo:async (choice,signal,flowId)=>{
      calls.push(['select',flowId,{...choice}]);
      session={...session,linked:true};
      return {status:'ok',linked:true};
    },
  });
  assert.match(html(),/Link Silo account/);
  assert.doesNotMatch(html(),/Link Plex account|session-link-token/);
  await navigate('#accounts');
  assert.match(html(),/Signed in with Plex/);
  assert.match(html(),/Alex &#60;P&#62;/);
  assert.match(html(),/automatically link/);
  assert.deepEqual(calls,[]);
  await click('link-start');
  await nextPoll();
  assert.match(html(),/Choose your own Silo profile/);
  await click('silo-profile','0');
  await pin('2379');
  assert.deepEqual(calls,[['start','session-link-token',false],['poll','the-link'],['select','the-link',{id:'p',pin:'2379'}]]);
  assert.deepEqual(selections,[['home',2026,'all'],['home',2026,'all']]);
  assert.match(html(),/Plex and Silo linked/);
  assert.match(html(),/Manage link/);
  assert.doesNotMatch(html(),/Sam|session-link-token|2379|data-cmd="admin"/);
});

test('Silo approval cancellation or a link conflict preserves the Plex session and clears device details',async()=>{
  let cancels=0;
  const {html,click,navigate,nextPoll}=await loginPage({
    connect:async()=>plexSession,
    linkSilo:async()=>({status:'pending',userCode:'1234-5678',interval:6,flowId:'the-link'}),
    cancelSilo:async flowId=>{assert.equal(flowId,'the-link');cancels++},
    pollSilo:async()=>{throw Object.assign(new Error('Already linked.'),{status:409})},
  });
  await navigate('#accounts');
  await click('link-start');
  await click('silo-cancel');
  assert.equal(cancels,1);
  assert.match(html(),/Signed in with Plex/);
  await click('link-start');
  await nextPoll();
  assert.match(html(),/Already linked\./);
  assert.match(html(),/Signed in with Plex/);
  assert.match(html(),/data-cmd="link-start"/);
  assert.doesNotMatch(html(),/1234 5678|Plex and Silo linked/);
});

test('a late or incomplete Silo link start never becomes a regular sign-in or cancels another tab’s approval',async()=>{
  const pending=Promise.withResolvers();
  let calls=0,cancels=0;
  const {html,click,navigate,timerCount}=await loginPage({
    connect:async()=>plexSession,
    linkSilo:async()=>++calls===1?pending.promise:{status:'pending',userCode:'1234-5678',interval:6},
    cancelSilo:async()=>{cancels++},
  });
  await navigate('#accounts');
  const opening=click('link-start');
  await click('silo-cancel');
  pending.resolve({status:'pending',flowId:'late',userCode:'1234-5678',interval:6});
  await opening;
  assert.equal(cancels,0);
  assert.equal(timerCount(),0);
  assert.match(html(),/Signed in with Plex/);
  await click('link-start');
  assert.match(html(),/Start a new Silo link request/);
  assert.doesNotMatch(html(),/1234 5678/);
  assert.equal(timerCount(),0);
});

test('a Silo viewer can start Plex verification, recover from an expired link and retry',async()=>{
  let starts=0;
  const {html,click,navigate}=await loginPage({
    connect:async()=>siloSession,
    linkPlex:async (token,signal)=>{
      assert.equal(token,siloSession.linkToken);
      assert.equal(signal.aborted,false);
      if(++starts===1) throw Object.assign(new Error('Verification expired.'),{status:410});
    },
  });
  assert.match(html(),/Link Plex account/);
  await navigate('#accounts');
  assert.match(html(),/Signed in with Silo/);
  assert.equal(starts,0);
  await click('link-start');
  assert.match(html(),/Verification expired/);
  assert.match(html(),/Signed in with Silo/);
  await click('link-start');
  assert.equal(starts,2);
  assert.match(html(),/Opening Plex/);
});

test('a failed Plex callback retains a signed-in Silo viewer and successfully linked sessions stay viewers',async()=>{
  const failed=await loginPage({connect:async()=>({...siloSession,linkError:'Another link is active.'})});
  assert.match(failed.html(),/Another link is active/);
  assert.match(failed.html(),/Signed in with Silo/);
  const success=await loginPage({connect:async()=>({...siloSession,linked:true,linkComplete:true,id:'1'})});
  assert.match(success.html(),/Plex and Silo linked/);
  assert.match(success.html(),/Manage link/);
  assert.doesNotMatch(success.html(),/data-cmd="admin"/);
});

test('a linked Plex viewer can renew either library separately from Manage link',async()=>{
  const session={...plexSession,linked:true,reconnectLibrary:true,reconnectPlex:true};
  const calls=[];
  const app=await loginPage({
    connect:async()=>session,
    reconnectPlex:async token=>{calls.push(token);},
  });
  await app.navigate('#accounts');
  assert.match(app.html(),/Reconnect Plex/);
  assert.match(app.html(),/Reconnect Silo/);
  await app.click('reconnect-plex');
  assert.deepEqual(calls,[session.linkToken]);
});

test('linked viewers can reconnect the same library without unlinking or changing the primary login',async()=>{
  const session={...plexSession,linked:true,reconnectLibrary:true};
  const app=await loginPage({
    connect:async()=>session,
    linkSilo:async token=>{
      assert.equal(token,session.linkToken);
      return {status:'pending',userCode:'1234-5678',interval:6,flowId:'reconnect'};
    },
    pollSilo:async()=>({status:'ok',linked:true,reconnected:true}),
  });
  await app.navigate('#accounts');
  assert.match(app.html(),/Reconnect Silo/);
  await app.click('link-start');
  assert.match(app.html(),/Approve in/);
  await app.nextPoll();
  assert.match(app.html(),/Account verified/);
  assert.doesNotMatch(app.html(),/Plex and Silo linked/);
});

test('unlink needs confirmation and a fresh session token even if Silo sign-in was turned off',async()=>{
  let session={...plexSession,siloLoginEnabled:false,linked:true};
  const calls=[];
  const {html,click,navigate}=await loginPage({
    connect:async()=>session,
    unlink:async token=>{calls.push(token);session={...session,linked:false};return {ok:true}},
  });
  assert.match(html(),/Manage link/);
  await navigate('#accounts');
  await click('unlink');
  assert.deepEqual(calls,[]);
  await click('unlink-confirm');
  assert.match(html(),/Your original watch history stays on each server/);
  await click('unlink-back');
  assert.deepEqual(calls,[]);
  await click('unlink-confirm');
  await click('unlink');
  assert.deepEqual(calls,[session.linkToken]);
  assert.match(html(),/Accounts unlinked/);
  assert.doesNotMatch(html(),/data-cmd="accounts"|data-cmd="link-start"/);
});

test('a slow Silo response cannot replace a newer Plex selection', async () => {
  const request = Promise.withResolvers();
  const load=async (_,year,scope)=>scope==='silo'?request.promise:recap(2);
  const {html,changeScope}=await page('',load,{siloEnabled:true});
  const earlier=changeScope('silo');
  await changeScope('plex');
  request.resolve({...recap(2),warning:'Earlier request'});
  await earlier;
  assert.match(html(),/<option value="plex" selected>/);
  assert.doesNotMatch(html(),/Earlier request/);
});

test('switching data years refreshes Silo transfer totals and the eight facts, with all-time retained on Plex', async () => {
  const load=async (route,year,server)=>{
    assert.equal(route,'data');
    return {year,bandwidth:{bytes:1e12,years:[{year:2026,bytes:1e12}]},
      silo:{year,bytes:year===2026?2e12:3e12},activity:{viewers:3,plays:20,seconds:36000,plex:3600,silo:32400},
      warning:server==='all'?'Some <records> unavailable':null};
  };
  const {html,click,changeYear,changeScope}=await page('#data',load,{siloEnabled:true});
  assert.match(html(),/Some &#60;records&#62; unavailable/);
  assert.match(html(),/Explore Silo/);
  assert.doesNotMatch(html(),/All time/);
  await click('scope','silo');
  assert.match(html(),/2 <span>TB/);
  await changeYear(2025);
  assert.match(html(),/3 <span>TB/);
  assert.match(html(),/Fun facts · 2025/);
  assert.equal(html().match(/class="box record"/g)?.length,8);
  await changeScope('plex');
  assert.match(html(),/All time/);
  assert.match(html(),/No remote streaming data available for 2025/);
});

test('shared rankings show active viewers without exposing profile IDs or routes to other recaps', async () => {
  const id='silo:10:profile%20A';
  const board={viewers:[{id:'1',name:'Viewer',plays:2,seconds:7200,split:{plex:3600,silo:3600}},
    {id,name:'Mila',plays:1,seconds:3600,split:{plex:0,silo:3600}}]};
  for(const isAdmin of [false,true]){
    const {html}=await page('#leaderboard',board,{isAdmin,siloEnabled:true});
    assert.match(html(),/Viewer \(you\)/);
    assert.match(html(),/Mila/);
    assert.match(html(),/Linked profiles share one spot/);
    assert.ok(!html().includes(id));
    assert.doesNotMatch(html(),/data-cmd="viewer"|View Mila|Profile links/);
    const params=[];
    const load=async (...args)=>{params.push(args);return recap(2)};
    const profile=await page('#user/'+encodeURIComponent(id),load,{isAdmin,siloEnabled:true,healthToken:'my-session'});
    assert.deepEqual(params,[['home',2026,'all',undefined,'my-session']]);
    assert.doesNotMatch(profile.html(),/Viewing Mila|All users/);
  }
});

test('Data keeps all eight comparisons and four server records with dynamic values', async () => {
  const years = Array.from({length:12}, (_, i) => ({year:2026-i,bytes:4e9}));
  const {html} = await page('#data', {
    bandwidth: {bytes:48e9, years},
    records: {
      longest: {name:'Sam & Jo',title:'<Film>',seconds:7200},
      peak: {streams:4,date:'2026-01-01'}, totalPlays:1720,
      added: {year:2026,movies:11,shows:12,episodes:93},
    },
  });
  assert.equal(html().match(/class="box record"/g)?.length,12);
  assert.match(html(),/Your shelves are relieved this was streamed/);
  assert.match(html(),/12,000 songs/);
  assert.match(html(),/12<\/strong><p>full-HD movies/);
  assert.match(html(),/Your ISP sends its regards/);
  assert.match(html(),/Sam &#38; Jo watched &#60;Film&#62; in one go\. Hydrate, please/);
  assert.match(html(),/Thursday 1 January/);
  assert.match(html(),/1,720<\/strong><p>plays all-time/);
  assert.match(html(),/12 new shows and 93 new episodes/);
});

test('equal yearly totals highlight only the year in the readout', async () => {
  const years = [2026,2025,2024].map(year=>({year,bytes:1e12}));
  const {html} = await page('#data',{bandwidth:{bytes:3e12,years}});
  const active = buttons(html(),'bar').filter(b=>b.includes('class="bar active"'));
  assert.equal(active.length,1);
  const readout = html().match(/class="readout"[^>]*>([^<]+)/)[1];
  assert.ok(active[0].includes(`aria-label="${readout}"`));
});

test('selecting 2024 replaces the 2026 peak and restores the selection after previews', async () => {
  const years = [{year:2026,bytes:105.4e12},{year:2025,bytes:92e12},{year:2024,bytes:61.84e12}];
  const events = {}, readout = {};
  let bars;
  await page('#data',{bandwidth:{bytes:259.24e12,years}}, {}, null, html=>{
    readout.textContent = html.match(/class="readout"[^>]*>([^<]+)/)[1];
    bars = buttons(html,'bar').map(button=>{
      const attrs = Object.fromEntries([...button.matchAll(/(aria-[a-z]+)="([^"]+)"/g)].map(([,k,v])=>[k,v]));
      const classList = new Set(button.match(/class="([^"]+)"/)[1].split(' '));
      classList.remove = classList.delete;
      return {classList, closest(){return this}, getAttribute:k=>attrs[k], setAttribute:(k,v)=>{attrs[k]=String(v)}};
    });
    return {
      nextElementSibling:readout,
      querySelector:sel=>sel==='.bar.active'?bars.find(b=>b.classList.has('active')):null,
      addEventListener:(name,fn)=>events[name]=fn,
    };
  });
  const [selected,other,peak] = bars;
  const check = bar=>{
    assert.deepEqual(bars.filter(b=>b.classList.has('active')),[bar]);
    assert.equal(readout.textContent,bar.getAttribute('aria-label'));
  };
  check(peak);
  events.click({target:selected});
  check(selected);
  assert.equal(readout.textContent,'2024 · 61.84 TB');
  assert.equal(selected.getAttribute('aria-pressed'),'true');
  events.pointerover({target:other});
  check(other);
  events.pointerleave();
  check(selected);
  events.focusin({target:peak});
  check(peak);
  events.focusout();
  check(selected);
  events.click({target:other});
  events.pointerleave();
  check(other);
  assert.equal(selected.getAttribute('aria-pressed'),'false');
  events.click({target:other});
  events.pointerleave();
  check(peak);
  assert.equal(other.getAttribute('aria-pressed'),'false');
});

test('Data switches the total, monthly chart, all eight fun facts and records together', async () => {
  const sample = loadSample();
  const {html,click,changeYear} = await page('#data',null,{},sample);
  assert.match(html(),/55.15 <span>TB/);
  assert.match(html(),/5,000<\/strong><p>plays all-time/);
  assert.equal(buttons(html(),'data-year').length,5);
  const facts = () => [...html().matchAll(/class="box record"><strong>([^<]+)/g)].slice(0,8).map(m=>m[1]);
  const all = facts();
  await click('bar','2024');
  assert.match(html(),/<option value="2024" selected>2024/);
  assert.match(html(),/Data streamed remotely by everyone in 2024/);
  assert.match(html(),/11.4 <span>TB/);
  assert.match(html(),/Monthly breakdown · 2024/);
  assert.equal(buttons(html(),'bar').length,17);
  assert.deepEqual(buttons(html(),'bar').filter(b=>b.includes('aria-pressed="true"')).map(buttonValue),['2024']);
  assert.match(html(),/Fun facts · 2024/);
  assert.deepEqual(facts(),['7,914,707','2,425','456','51.6','89','19','2,849','7,598']);
  assert.match(html(),/Server records · 2024/);
  assert.match(html(),/0<\/strong><p>plays recorded in 2024\. Data totals and play counts can start on different dates/);
  assert.match(html(),/105<\/strong><p>new movies added in 2024/);
  assert.doesNotMatch(html(),/Busiest|plays all-time|longest session|Oppenheimer/);
  const annual = facts();
  await click('unit','1');
  assert.match(html(),/11,400 <span>GB/);
  assert.deepEqual(facts(),annual);
  await changeYear(2025);
  assert.match(html(),/2,500<\/strong><p>plays in 2025/);
  assert.match(html(),/Mad Max/);
  assert.doesNotMatch(html(),/Fun facts · 2024|Oppenheimer/);
  await click('data-year','');
  assert.match(html(),/55,150 <span>GB/);
  assert.doesNotMatch(html(),/Monthly breakdown/);
  assert.deepEqual(facts(),all);
  await click('data-year','2024');
  assert.deepEqual(facts(),annual);
  await click('bar','2024');
  assert.deepEqual(facts(),all);
  const direct = await page('#data/2024',null,{},sample);
  assert.match(direct.html(),/11.4 <span>TB/);
});

test('Data explains remote viewing, changes of unit and what the records count', async () => {
  const {html,click} = await page('#data/2025',null,{},loadSample());
  assert.match(html(),/computer running Plex.*over the internet.*remote stream.*your own Wi-Fi/);
  assert.match(html(),/Choose a year to update the whole page/);
  assert.match(html(),/Taller bars mean more data/);
  assert.match(html(),/same home network as the Plex server/);
  assert.match(html(),/streams playing at once/);
  assert.doesNotMatch(html(),/people watching at the same time|start on different dates/);
  assert.match(html(),/same movie twice counts as two plays/);
  for(const [unit,name] of ['megabytes','gigabyte','terabyte','petabyte'].entries()){
    await click('unit',String(unit));
    const total = html().match(/<strong aria-live="polite">([\d.,]+) <span>([A-Z]+)<\/span>/);
    assert.ok(html().includes(name+' ('+total[2]+')'));
    assert.ok(html().includes('Here’s what '+total[1]+' '+total[2]+' looks like'));
    assert.match(html(),/Each comparison is an estimate/);
  }
});

test('late server records and legacy all-time responses cannot overwrite a selected year', async () => {
  const pending = new Map();
  const years = [{year:2026,bytes:5e12},{year:2025,bytes:3e12},{year:2024,bytes:2e12}];
  const {html,click,changeYear} = await page('#data',async (route,year)=>{
    assert.equal(route,'data');
    if(year===null) return {bandwidth:{bytes:10e12,years},records:{totalPlays:700}};
    return new Promise(resolve=>pending.set(year,resolve));
  });
  const first = click('bar','2024');
  assert.match(html(),/2 <span>TB/);
  assert.match(html(),/Loading server records/);
  assert.doesNotMatch(html(),/plays all-time/);
  const second = changeYear(2025);
  pending.get(2025)({year:2025,records:{totalPlays:321}});
  await second;
  pending.get(2024)({year:2024,records:{totalPlays:99}});
  await first;
  assert.match(html(),/321<\/strong><p>plays in 2025/);
  assert.match(html(),/3 <span>TB/);
  const legacy = changeYear(2026);
  pending.get(2026)({records:{totalPlays:700}});
  await legacy;
  assert.match(html(),/Server records unavailable for 2026/);
  assert.doesNotMatch(html(),/700<\/strong>/);
  await changeYear('');
  assert.match(html(),/700<\/strong><p>plays all-time/);
});

test('missing yearly bandwidth keeps the year selector and scoped records without lifetime facts', async () => {
  const {html,changeYear} = await page('#data',async (route,year)=>({
    year,bandwidth:{bytes:1e12,years:[{year:2026,bytes:1e12}]},records:{totalPlays:year?1:240},
  }));
  await changeYear(2025);
  assert.match(html(),/No remote streaming data available for 2025/);
  assert.match(html(),/1<\/strong><p>play in 2025/);
  assert.doesNotMatch(html(),/Fun facts|bar active|plays all-time/);
  await changeYear('');
  assert.match(html(),/Fun facts/);
});

test('server records remain available without Plex bandwidth statistics', async () => {
  const response={bandwidth:null,bandwidthError:'Add PLEX_TOKEN',records:{totalPlays:0}};
  const {html} = await page('#data', response);
  assert.doesNotMatch(html(), /Fun facts|start on different dates|PLEX_TOKEN/);
  assert.match(html(), /Plex streaming totals are unavailable/);
  assert.match(html(), /0<\/strong><p>plays recorded all-time/);
  const admin = await page('#data',response,{isAdmin:true});
  assert.match(admin.html(),/Add PLEX_TOKEN/);
});

test('production home and scrolling chapters use the viewer’s Plex artwork', async () => {
  const row = {started:Date.parse('2026-02-01T10:00')/1000,duration:3600,media_type:'episode',
    grandparent_title:'Series',grandparent_rating_key:33,full_title:'Series - S01E01',platform:'TV'};
  const rows = [1,2].map(user_id => ({...row,user_id}));
  const data = {...buildWrapped(rows,1,2026),user:{name:'Viewer'},elapsedDays:90};
  const {html,click} = await page('',data);
  assert.match(html(),/\/api\/img\?src=%2Flibrary%2Fmetadata%2F33%2Fart/);
  assert.doesNotMatch(html(),/Homepage backdrops|backdrop rotation|Artwork credits/);
  assert.doesNotMatch(html(),/Switch demo viewer|Demo data|>Admin<|assets\/dunes/);
  assert.match(buttons(html(),'feature')[0],/1 episode\b/);
  assert.ok(buttons(html(),'moment').some(b => b.includes('Top show')));
  assert.doesNotMatch(html(),/NaN|kind=logo|The graveyard/);
  await click('scroll');
  assert.match(html(),/First and last plays/);
  assert.match(html(),/Taste twin/);
  assert.match(html(),/1 of 90 days/);
  assert.match(html(),/%2Flibrary%2Fmetadata%2F33%2Fthumb/);
});

test('both hero images and chapter posters use the signed-in viewer’s references, even without Plex keys', async () => {
  const base = {started:Date.parse('2026-03-01T10:00')/1000,platform:'TV'};
  const rows = [1,2].flatMap(user_id => [
    {...base,user_id,media_type:'episode',grandparent_title:'Series',full_title:'Series - S01E01',duration:3600},
    {...base,user_id,media_type:'movie',title:'Film & Co',started:base.started+4000,duration:5400},
  ]);
  const data = {...buildWrapped(rows,1,2026,[],({type})=>'ref-'+type),user:{name:'Viewer'},elapsedDays:90};
  const {html,click} = await page('',data,{tmdbEnabled:true});
  assert.match(html(),/Most watched movie/);
  assert.match(html(),/Show movie backdrop for Film &#38; Co/);
  assert.match(html(),/Show TV show backdrop for Series/);
  assert.match(html(),/Resume backdrop rotation/); // prefers-reduced-motion
  assert.match(html(),/Artwork credits/);
  const [feature] = buttons(html(),'feature');
  assert.match(feature,/\/api\/img\?ref=ref-movie&#38;kind=logo/);
  assert.match(feature.replace(/<[^>]*>/g,''),/Film &#38; Co/);
  assert.match(feature,/1 play\b/);
  assert.doesNotMatch(html(),/NaN/);
  for(const type of ['tv','movie']) assert.ok(html().includes('/api/img?ref=ref-'+type+'&#38;kind=art'));
  const tiles = buttons(html(),'moment').join('');
  assert.match(tiles,/ref=ref-tv&#38;kind=preview/);
  assert.doesNotMatch(tiles,/kind=art/);
  await click('scroll');
  for(const type of ['tv','movie']) assert.ok(html().includes('/api/img?ref=ref-'+type+'&#38;kind=thumb'));
  assert.doesNotMatch(html(),/assets\/dunes|themoviedb\.org\/3/);
});

function recap(count) {
  const start = Date.parse('2026-03-01T10:00')/1000;
  const titles = ['Silo','Film & Co','Vikings','Fourth'];
  const rows = titles.slice(0,count).map((title,i) => ({
    user_id:1,started:start+i*6000,duration:5400-i*1200,platform:'TV',title,
    ...(i%2===0 ? {media_type:'episode',grandparent_title:title} : {media_type:'movie',percent_complete:30}),
  }));
  const register = ({title}) => 'ref-'+titles.indexOf(title);
  return {...buildWrapped(rows,1,2026,[],register),user:{name:'Viewer'},elapsedDays:90};
}

const scenePhoto=html=>html.match(/<div class="photo"><img [^>]*>/)?.[0];
test('quiz pauses before real chapters, scores a single guess and keeps normal playback independent',async()=>{
  const {html,click}=await page('',recap(4));
  assert.equal(buttons(html(),'quiz-start').length,1);
  await click(undefined); // A regular form button has no player command.
  await click('quiz-start');
  const question=i=>{
    assert.ok(html().includes('Question '+i+' of 3'));
    assert.equal(buttons(html(),'quiz-answer').length,3);
    assert.doesNotMatch(html(),/class="segments|data-cmd="card"|class="photo"/);
  };
  question(1);
  await click('quiz-answer','0');
  const feedback=html();
  await click('quiz-answer','1');
  assert.equal(html(),feedback);
  await click('quiz-next');
  assert.match(html(),/Total watch time/);
  await click('next');
  question(2);
  await click('quiz-skip');
  assert.match(html(),/Skipped/);
  await click('quiz-next');
  await click('prev');
  assert.doesNotMatch(html(),/quiz-scene/);
  const month=buttonValue(buttons(html(),'goto').find(b=>b.includes('Busiest month')));
  await click('goto',month);
  question(3);
  await click('quiz-answer',buttonValue(buttons(html(),'quiz-answer').find(b=>b.includes('March'))));
  assert.match(html(),/Your score.+[12] \/ 3/);
  await click('quiz-replay');
  question(1);
  await click('back');
  for(const mode of ['play','cut']){
    await click(mode);
    assert.doesNotMatch(html(),/quiz-scene/);
    await click('back');
  }
});

test('highlights show one small batch and the quiz remains in the hero when folded',async()=>{
  const {sample}=studioSample();
  const {html,click}=await page('',null,{},sample);
  assert.equal(buttons(html(),'moment').filter(b=>!b.includes(' hidden>')).length,4);
  assert.equal(buttons(html(),'highlights-next').length,1);
  await click('highlights-toggle');
  assert.match(html(),/id="chapter-highlights" class="stills" hidden/);
  assert.match(buttons(html(),'highlights-toggle')[0],/aria-expanded="false"/);
  assert.equal(buttons(html(),'highlights-next').length,0);
  assert.ok(html().indexOf('Play with quiz')<html().indexOf('Chapter highlights'));
  await click('quiz-start');
  assert.ok(html().includes('Question 1 of 3'));
  await click('quiz-answer','1');
  await click('back');
  assert.match(html(),/id="chapter-highlights" class="stills" hidden/);
  await click('resume');
  assert.equal(buttons(html(),'quiz-next').length,1);
  assert.ok(html().includes('Question 1 of 3'));
});

test('spoiler-free mode hides personal results and still supports resuming before the finale',async()=>{
  const {sample}=studioSample();
  const {html,click}=await page('',null,{},sample);
  await click('spoilers');
  const hidden=()=>{
    assert.ok(html().includes('premiere-lock'));
    assert.doesNotMatch(html(),/Chapter highlights|Hours watched|Your top 5|Total watch time|Severance|data-scene-art/);
    assert.equal(buttons(html(),'quiz-start').length,1);
  };
  hidden();
  await click('play');
  await click('next');
  await click('back');
  hidden();
  assert.equal(buttons(html(),'resume').length,1);
  await click('resume');
  assert.match(buttons(html(),'goto').find(b=>b.includes('aria-current="step"')),/Your breakdown/);
  await click('goto',buttonValue(buttons(html(),'goto').at(-1)));
  await click('back');
  assert.equal(buttons(html(),'resume').length,0);
  assert.ok(html().includes('Chapter highlights'));
});

test('resuming a quiz after history changes never re-scores old answers',async()=>{
  const d=recap(4),saved=[];
  const live={
    connect:async()=>({id:'1',name:'Viewer',years:[2026],healthToken:'proof'}),
    load:async()=>d,
    savePlayback:async(year,scope,patch,proof)=>{saved.push({year,scope,patch,proof})},
  };
  const {html,click}=await page('',null,{},null,null,{browser:{live},render(){},lookup(){}});
  await click('quiz-start');
  await click('quiz-answer','2');
  await click('back');
  assert.equal(saved.at(-1).year,2026);
  assert.equal(saved.at(-1).proof,'proof');
  assert.equal(saved.at(-1).patch.resume.quiz.answers[0],2);
  assert.equal(saved.at(-1).patch.resume.chapter,'total-watch-time');
  d.totalSeconds+=7200;
  await click('resume');
  assert.equal(buttons(html(),'quiz-next').length,0);
  await click('forget');
  assert.equal(buttons(html(),'quiz-answer').length,3);
});

test('genre lighting respects production year and avoids ambiguous title matches',()=>{
  const window={};
  runInNewContext(readFileSync(new URL('./public/playback.js',import.meta.url),'utf8'),{window});
  const {tone}=window.ReViewPlayback({});
  const titleGenres=['Horror','Sci-Fi & Fantasy','Comedy'].map((genre,i)=>({
    type:'movie',title:'Example',year:1990+i,genres:[genre],
  }));
  const d={retrospective:{titleGenres}};
  assert.deepEqual(titleGenres.map(item=>tone(d,item)),['horror','scifi','comedy']);
  assert.equal(tone(d,{title:'Example'}),'');
  assert.equal(tone(d,{...titleGenres[0],kind:'shows',type:undefined}),'');
});

test('credits refresh the highlights even if no two titles share a credit',async()=>{
  const d=recap(4);
  let html='';
  const shelf={contains:()=>false,set outerHTML(s){html=s}};
  const live={
    connect:async()=>({name:'Sam',id:'1',server:'Cinema',years:[2026],tmdbEnabled:true}),
    load:async()=>d,
    spotlight:async refs=>({titles:refs.map((_,i)=>({work:i,directors:[{id:i+1,name:'Director '+i,seconds:100}]}))})
  };
  await page('',null,{},null,null,{browser:{live},render(){},lookup:s=>s==='.moments'?shelf:null});
  assert.match(html,/Director 0/);
  assert.doesNotMatch(html,/The rabbit hole/);
});

test('projector yields to the recap and a late shared credit preserves previously installed chapters',async()=>{
  const d=recap(4);
  let release;
  const frames=[],calls=[];
  const live={
    connect:async()=>({name:'Sam',id:'1',server:'Cinema',years:[2026],tmdbEnabled:true}),
    load:async()=>d,
    retrospective:async()=>({lateBloomer:{title:'Film & Co',type:'movie',year:1990,day:'2026-03-01'}}),
    spotlight:async refs=>{
      calls.push(refs);
      return new Promise(resolve=>{release=resolve});
    }
  };
  const view=await page('',null,{},null,null,{browser:{live},render:html=>frames.push(html),lookup(){}});
  assert.ok(frames.some(s=>s.includes('warmup-machine')&&s.includes('Loading your 2026')));
  assert.doesNotMatch(view.html(),/warmup-machine/);
  await view.click('play');
  const goto=title=>buttonValue(buttons(view.html(),'goto').find(b=>b.includes(title)));
  await view.click('goto',goto('Server leaderboard'));
  release({titles:calls[0].map((_,i)=>({work:i,actors:[{id:7,name:'Sam Sample',seconds:120}]}))});
  await setImmediate();
  await view.click('chapters');
  assert.match(buttons(view.html(),'goto').find(b=>b.includes('Server leaderboard')),/aria-current="step"/);
  assert.ok(goto('The late bloomer'));
  await view.click('goto',goto('The rabbit hole'));
  assert.match(view.html(),/Sam <span class="gold">Sample/);
  assert.equal(calls.length,1);
});

test('a saved Watchpath shelf renders without a new check and keeps cards during a refresh', async()=>{
  const calls=[], checks=[];
  const guide={url:'https://guide.test/',year:2026,sources:{plex:'history'},
    suggestions:[{id:'one',name:'A new adventure',first:'Part one',reason:'Your favourites'}]};
  let updating=false;
  const live={
    connect:async()=>({name:'Sam',id:'1',server:'My server',years:[2026]}),
    load:async()=>({...recap(2),guideToken:'proof',watchpath:{...guide,updating}}),
    watchpath:async(...args)=>{
      calls.push(args);
      return new Promise(resolve=>checks.push(resolve));
    },
  };
  const shelf={};
  const open=()=>page('',null,{},null,null,{browser:{live},render(){},lookup:s=>s==='.watchpath'?shelf:null});
  const fresh=await open();
  assert.match(fresh.html(),/A new adventure/);
  assert.doesNotMatch(fresh.html(),/Checking lifetime progress|Updating progress/);
  assert.deepEqual(calls,[]);
  const manual=fresh.click('refresh-guide');
  assert.match(shelf.outerHTML,/Updating progress…[\s\S]*A new adventure/);
  assert.deepEqual(calls,[[2026,'proof',true]]);
  checks.shift()(guide);
  await manual;
  updating=true;
  const stale=await open();
  assert.match(stale.html(),/Updating progress…[\s\S]*A new adventure/);
  assert.deepEqual(calls[1],[2026,'proof',false]);
  checks.shift()({url:guide.url,unavailable:true});
  await setImmediate();
  assert.match(shelf.outerHTML,/Showing your last saved results[\s\S]*A new adventure/);
  assert.doesNotMatch(shelf.outerHTML,/Updating progress/);
  const retry=stale.click('refresh-guide');
  checks.shift()({...guide,suggestions:[]});
  await retry;
  assert.doesNotMatch(shelf.outerHTML,/A new adventure|Updating progress/);
});

test('opening a personal archive year also makes older recaps selectable in Then vs now', async()=>{
  const calls=[];
  const live={
    connect:async()=>({name:'Sam',id:'1',server:'My server',years:[2026,2025],healthToken:'proof',compareToken:'compare',tmdbEnabled:true}),
    async archive(scope,token){
      assert.equal(token,'proof');
      return {years:[{year:2012,seconds:3600,plays:1,favourite:{title:'Title <one>',artRef:'cover'}}],partial:true};
    },
    async load(route,year){calls.push(year);return {...recap(2),year}}
  };
  const view=await page('#archive',null,{},null,null,{browser:{live},render(){},lookup(){}});
  assert.match(view.html(),/Title &#60;one&#62;/);
  assert.match(view.html(),/ref=cover&#38;kind=preview/);
  assert.match(view.html(),/Some history is unavailable/);
  await view.click('open-year','2012');
  await view.navigate('');
  assert.match(view.html(),/option value="2012" selected/);
  await view.navigate('#compare');
  assert.deepEqual(calls,[2012,2026,2012]);
  assert.match(view.html(),/data-compare="to"[^>]*>[^]*?<option value="2012" selected/);
});

test('late retrospective chapters preserve the current story and title history uses opaque viewer references',async()=>{
  const d=recap(4);
  let finish;
  const live={
    connect:async()=>({name:'Sam',id:'1',server:'My server',years:[2026,2025],healthToken:'viewer-proof'}),
    load:async()=>d,
    retrospective:async(year,scope,token)=>{
      assert.equal(token,'viewer-proof');
      assert.equal(year,2026);
      return new Promise(resolve=>{finish=resolve});
    }
  };
  const view=await page('',null,{},null,null,{browser:{live},render(){},lookup(){}});
  assert.match(view.html(),/After the credits/);
  await view.click('play');
  const goto=label=>buttonValue(buttons(view.html(),'goto').find(b=>b.includes(label)));
  const before=goto('Server leaderboard');
  await view.click('goto',before);
  finish({gotAway:{title:'Unfinished',type:'movie',year:2017,percent:87,day:'2026-03-04',artRef:'opaque'}});
  await setImmediate();
  await view.click('chapters');
  assert.equal(Number(goto('Server leaderboard')),Number(before)+1);
  assert.match(buttons(view.html(),'goto').find(b=>b.includes('Server leaderboard')),/aria-current="step"/);
  await view.click('goto',goto('The one that got away'));
  assert.match(view.html(),/data-ref="opaque" data-title="Unfinished"/);
  assert.match(view.html(),/87%/);
});
test('the poster wall retains monthly picks, bounds the initial grid, and uses private references',async()=>{
  const d=recap(4);
  const items=Array.from({length:72},(_,i)=>({title:'Film <'+i+'>',artRef:'mine-'+i,seconds:i?100:5400,type:'movie'}));
  d.retrospective={yearInPosters:items};
  d.updated={plex:1660500000000,watchpath:1660500000000};
  const view=await page('',d);
  assert.match(view.html(),/Last updated[^]*?Plex <time[^]*?Watchpath catalog <time/);
  assert.doesNotMatch(view.html(),/mosaic-tile/);
  await view.click('play');
  const entries=buttons(view.html(),'goto').filter(b=>b.includes('Your year in posters'));
  assert.equal(entries.length,1);
  await view.click('goto',buttonValue(entries[0]));
  assert.equal(buttons(view.html(),'history').filter(b=>b.includes('mosaic-tile')).length,60);
  assert.match(view.html(),/mosaic-tile size-3[^>]+data-ref="mine-0"/);
  assert.match(view.html(),/mosaic-tile size-1/);
  assert.match(view.html(),/Monthly picks/);
  assert.match(view.html(),/data-cmd="more-posters"/);
  assert.doesNotMatch(view.html(),/Film <0>|mine-60|undefined|NaN/);
});

test('the full recap ends with the poster finale, with access to the wall and a return from credits',async()=>{
  const d=recap(4);
  d.retrospective={yearInPosters:[{title:'One',artRef:'mine',seconds:5400,type:'movie'}]};
  const {click,html}=await page('',d);
  await click('play');
  const steps=buttons(html(),'goto');
  assert.match(steps.at(-1),/Your year in posters/);
  await click('goto',buttonValue(steps.at(-2)));
  assert.equal(buttons(html(),'play-finale').length,1);
  await click('explore-posters');
  assert.match(html(),/mosaic-tile size-3/);
  await click('play-finale');
  assert.match(html(),/poster-finale[^]*?1 title/);
  assert.doesNotMatch(html(),/mosaic-tile/);
  assert.match(buttons(html(),'goto').at(-1),/aria-current="step"/);
  await click('credits');
  assert.match(html(),/The closing credits/);
  await click('back');
  assert.match(html(),/poster-finale/);
  assert.match(buttons(html(),'pause')[0],/aria-label="Play"/);
  await click('prev');
  assert.match(html(),/Play finale/);
});

test('late Watchpath trophies preserve the current chapter and carry only franchise links',async()=>{
  const d=recap(4),url='https://guide.test/';
  d.watchpath={url,loading:true};
  d.guideToken='proof';
  let finish;
  const live={
    connect:async()=>({name:'Sam',id:'1',server:'My server',years:[2026],healthToken:'viewer-proof'}),
    load:async()=>d,
    watchpath:async()=>new Promise(resolve=>{finish=resolve}),
  };
  const view=await page('',null,{},null,null,{browser:{live},render(){},lookup(){}});
  await view.click('play');
  const go=name=>view.click('goto',buttonValue(buttons(view.html(),'goto').find(b=>b.includes(name))));
  await go('Server leaderboard');
  finish({url,year:2026,completed:[{id:'sample',name:'Film & Co',day:'2026-03-01',total:3,poster:{title:'Film',artRef:'p'}}]});
  await setImmediate();
  await view.click('chapters');
  assert.match(buttons(view.html(),'goto').find(b=>b.includes('Server leaderboard')),/aria-current="step"/);
  await go('The franchise collector');
  assert.match(view.html(),/href="https:\/\/guide.test\/#watch\/sample" target="_blank" rel="noopener noreferrer"/);
  assert.match(view.html(),/Film &#38; Co/);
  assert.doesNotMatch(view.html(),/viewer-proof|undefined|NaN/);
});

test('service updates replace an idle dashboard but never interrupt a screening',async()=>{
  let poll,now=1700000000000,loads=0;
  const live={connect:async()=>({name:'Sam',id:'1',server:'My server',years:[2026],healthToken:'proof'}),
    load:async(page,year,scope,compare,token)=>{
      assert.equal(token,'proof');
      return {...recap(++loads+1),updated:{plex:now}};
    }};
  const view=await page('',null,{},null,null,{browser:{live,Date:class extends Date{static now(){return now}}},
    interval(fn){poll=fn},render(){},lookup(){}});
  await poll();
  assert.equal(loads,1);
  await view.click('play');
  now+=600001;
  await poll();
  assert.equal(loads,1);
  await view.click('back');
  await poll();
  assert.equal(loads,2);
  assert.ok(view.html().includes(new Date(now).toISOString()));
});
const photoSource=html=>scenePhoto(html)?.match(/src="([^"]+)"/)?.[1];

test('Then vs now selects any two years on the same account and keeps the original recap year',async()=>{
  const calls=[];
  const view=await page('#compare',async (route,year,scope,key)=>{
    calls.push([route,year,scope,key]);
    return {...recap(3),year};
  },{years:[2026,2025,2024],siloEnabled:true,compareToken:'demo'});
  assert.deepEqual(calls,[['home',2025,'all','demo'],['home',2026,'all','demo']]);
  assert.doesNotMatch(view.html(),/<select aria-label="Year">/);
  await view.compareYear('from',2024);
  assert.match(view.html(),/data-compare="from"[^>]*>[^]*?<option value="2024" selected/);
  await view.click('compare-swap');
  await view.changeScope('silo');
  assert.deepEqual(calls.slice(-2),[['home',2026,'silo','demo'],['home',2024,'silo','demo']]);
  // Selecting the opposite year flips the pair and does not request the same year twice.
  await view.compareYear('from',2024);
  assert.match(view.html(),/data-compare="to"[^>]*><option value="2026" selected/);
  await view.navigate('');
  assert.deepEqual(calls.at(-1),['home',2026,'silo',undefined]);
});

test('closing credits include ranked titles, weighted genres and discovered badges, with replay and exit',async()=>{
  const d=recap(4);
  d.shows.top[0].genres=['Mystery','Mystery','<Drama>'];
  d.movies.top[0].genres=['Action','<Drama>'];
  d.highlights.secrets=[{id:6,name:'Surprise & delight',rule:'A discovery'}];
  const {html,click}=await page('',d);
  await click('credits');
  assert.match(html(),/The closing credits/);
  assert.match(html(),/Silo/);
  assert.equal(buttons(html(),'roll-step').length,5);
  await click('roll-next');
  assert.match(html(),/Film &#38; Co/);
  await click('roll-next');
  assert.match(html(),/&#60;Drama&#62;<\/b><span>2.7 h/);
  assert.match(html(),/Mystery<\/b><span>1.5 h/);
  assert.doesNotMatch(html(),/<Drama>/);
  await click('roll-next');
  assert.match(html(),/Surprise &#38; delight/);
  assert.doesNotMatch(html(),/Midnight Director/);
  await click('roll-next');
  assert.match(html(),/Thanks for watching/);
  await click('roll-replay');
  assert.match(html(),/TV shows/);
  await click('back');
  assert.match(html(),/class="feature-links"/);
});

test('a TV-only year skips the film credits and can return to the chapter picker',async()=>{
  const {html,click}=await page('',recap(1));
  await click('browse');
  await click('credits');
  assert.equal(buttons(html(),'roll-step').length,4);
  await click('roll-next');
  assert.match(html(),/No genre information/);
  await click('back');
  assert.match(html(),/path-steps/);
});

test('recap backgrounds alternate both top fives in chapter order across jumps and scrolling',async()=>{
  const rows=Array.from({length:12},(_,i)=>({
    user_id:1,started:new Date(2026,2,i+1,19).getTime()/1000,duration:7200-i*200,platform:'TV',
    ...(i%2===0?{media_type:'episode',grandparent_title:'Show '+i,title:'Pilot'}:{media_type:'movie',title:'Film '+i}),
  }));
  const data={...buildWrapped(rows,1,2026,[],({title})=>title.split(' ')[1]),user:{name:'Viewer'},elapsedDays:90,
    previous:{year:2025,totalSeconds:7200}};
  const {html,click}=await page('',data);
  const src=n=>'/api/img?ref='+n+'&#38;kind=art';
  assert.equal(buttons(html(),'backdrop').length,2);
  await click('play');
  const labels=buttons(html(),'goto').map(b=>b.match(/aria-label="([^"]+)"/)[1]);
  const streak=labels.indexOf('Longest streak');
  assert.equal(photoSource(html()),src(0));
  await click('goto',String(streak));
  const chosen=photoSource(html());
  assert.ok(chosen&&chosen!==src(0));
  assert.match(scenePhoto(html()),/fetchpriority="high"/);
  await click('prev');
  await click('next');
  assert.equal(photoSource(html()),chosen);
  await click('scroll');
  const scenes=html().split(/<section class="screen" data-scene="\d+">/).slice(1);
  assert.equal(photoSource(scenes[streak]),chosen);
  const generic=scenes.filter(scenePhoto);
  assert.deepEqual(generic.map(photoSource),[0,1,2,3,4,5,6,7,8,9,0,1].map(src));
  for(const entry of generic){
    const tag=scenePhoto(entry);
    assert.match(tag,/loading="lazy"/);
    assert.ok(tag.includes('data-poster="'+photoSource(entry).replace('kind=art','kind=thumb')+'"'));
  }
  for(const label of ['Top show','Top movie','Biggest binge','Bookends','Transcode shame','The graveyard','The Night Owl']){
    const entry=scenes[labels.indexOf(label)];
    assert.ok(entry,label);
    assert.equal(scenePhoto(entry),undefined,label);
  }
});

test('single-library recaps skip missing or duplicate images and can fall back to a poster',async()=>{
  const data=recap(1);
  data.shows.top.push(
    {...data.shows.top[0],title:'Duplicate'},
    {title:'No art',seconds:1200,plays:1},
    {title:'Poster only',seconds:600,plays:1,thumb:'/library/metadata/64/thumb'},
  );
  const {html,click}=await page('',data);
  await click('play');
  assert.match(scenePhoto(html()),/ref=ref-0&#38;kind=art/);
  await click('next');
  assert.match(scenePhoto(html()),/class="poster-wash" src="\/api\/img\?src=%2Flibrary%2Fmetadata%2F64%2Fthumb"/);
  await click('scroll');
  assert.doesNotMatch(html(),/src=""|undefined|NaN/);
});

test('movie-only highlights and spotlight work without artwork or a TMDB reference', async () => {
  const rows = [10,14].map(hour => ({
    user_id:1,started:new Date(2026,2,1,hour).getTime()/1000,duration:5400,
    media_type:'movie',title:'Film & Co',platform:'TV',
  }));
  const data = {...buildWrapped(rows,1,2026),user:{name:'Viewer'},elapsedDays:90};
  const {html,click} = await page('',data,{tmdbEnabled:true});
  const [feature] = buttons(html(),'feature');
  assert.match(feature,/2 plays/);
  assert.match(feature.replace(/<[^>]*>/g,''),/Film &#38; Co/);
  const [peek] = buttons(html(),'peek');
  assert.match(peek,/aria-label="Quick view for Film &#38; Co"/);
  assert.equal(buttonValue(peek),buttonValue(buttons(html(),'poster')[0]));
  assert.ok(buttons(html(),'moment').some(b => b.includes('Top movie')));
  assert.doesNotMatch(html(),/Homepage backdrops|kind=logo|src=""|NaN|undefined/);
  await click('browse');
  assert.match(html(),/Top movie/);
  assert.doesNotMatch(html(),/Top show|src=""|NaN|undefined/);
});

test('the plain title remains available with a signed reference when TMDB is disabled', async () => {
  const {html} = await page('',recap(1),{tmdbEnabled:false});
  const [feature] = buttons(html(),'feature');
  assert.match(feature.replace(/<[^>]*>/g,''),/Silo/);
  assert.doesNotMatch(html(),/kind=logo/);
});

test('missing binge title lists on older servers do not break the homepage or chapters', async () => {
  const data = recap(1);
  delete data.binge.titles;
  const {html,click} = await page('',data);
  const binge = buttons(html(),'moment').find(b => b.includes('Biggest binge'));
  await click('moment',buttonValue(binge));
  assert.match(html(),/Mostly Silo/);
  assert.doesNotMatch(html(),/src=""|NaN|undefined/);
});

test('the map and list share chapter order, current chapter and unique visit count', async () => {
  const {html,click} = await page('',recap(3));
  const highlights = buttons(html(),'moment');
  const index = buttonValue(highlights.find(b => b.includes('Biggest binge')));
  await click('moment',index);
  assert.match(html(),/Just one more/);
  await click('chapters');
  const map = buttons(html(),'goto');
  assert.ok(map.length > highlights.length);
  assert.ok(html().includes(`1 of ${map.length} visited`));
  assert.match(map[index],/aria-current="step"/);
  assert.match(map[index],/Biggest binge/);
  assert.ok(buttons(html(),'layout').some(b => b.includes('Map') && b.includes('aria-pressed="true"')));
  await click('layout','list');
  assert.ok(buttons(html(),'layout').some(b => b.includes('List') && b.includes('aria-pressed="true"')));
  assert.deepEqual(buttons(html(),'goto').map(buttonValue),map.map(buttonValue));
  await click('goto',index);
  await click('next');
  await click('back');
  await click('browse');
  assert.ok(html().includes(`2 of ${map.length} visited`));
  assert.match(buttons(html(),'goto')[Number(index)+1],/aria-current="step"/);
});

test('Biggest binge shows up to three signed posters and a watch time even for a single title', async () => {
  for (const count of [1,2,3,4]) {
    const data = recap(count);
    const {html,click} = await page('',data);
    await click('scroll');
    assert.match(html(),/“Just one more,” you said\. Several times\./);
    const figure = html().match(/<figure class="binge-posters">[\s\S]*?<\/figure>/)?.[0];
    assert.ok(figure);
    assert.deepEqual([...figure.matchAll(/src="\/api\/img\?ref=ref-(\d)&#38;kind=thumb"/g)].map(m=>Number(m[1])),
      [0,1,2].slice(0,count));
    assert.match(figure,/<strong>Silo<\/strong>.*1 h 30 min/);
    assert.equal((figure.match(/data-cmd="binge"/g)||[]).length,count===1?0:Math.min(count,3));
    if(count>1) assert.match(figure,/aria-label="Film &#38; Co, 1 h 10 min"/);
  }
});

// Capture what the real PNG renderer would draw, including which image was loaded.
// Browser-native sharing is replaced with an in-memory File receiver.
async function sharingPage(sample) {
  let elements={}, hold=false, release;
  const sent=[];
  const capture={
    browser:{
      File, Image: class {naturalWidth=1200;naturalHeight=800;async decode(){}},
      navigator:{canShare:()=>true,share:async data=>sent.push(data)},
    },
    lookup:selector=>elements[selector],
    render(markup){
      if(elements.canvas) elements.canvas.isConnected=false;
      elements={};
      if(!markup.includes('<canvas class="print"')) return;
      const lines=[],images=[];
      const noop=()=>{}, gradient=()=>({addColorStop:noop});
      const ctx={
        beginPath:noop,clip:noop,roundRect:noop,fillRect:noop,save:noop,restore:noop,arc:noop,fill:noop,
        createLinearGradient:gradient,createRadialGradient:gradient,
        drawImage:image=>images.push(image.src),
        measureText:text=>({actualBoundingBoxAscent:80,width:String(text).length*6}),
        fillText:text=>lines.push(text),
      };
      elements.canvas={
        isConnected:true,getContext:()=>ctx,
        toBlob(done,type){
          const send=()=>done(new Blob([JSON.stringify({images,text:lines.join(' ')})],{type}));
          if(hold){hold=false;release=send}
          else send();
        },
      };
      elements['.status']={};
      elements['[data-cmd=share]']={hidden:true};
      elements['[data-cmd=download]']={disabled:true};
    },
  };
  const data=recap(3);
  data.user={name:'ViewerSecret',thumb:'/avatar-secret'};
  data.platforms[0].title='DeviceSecret';
  data.twin={name:'TwinSecret',match:82,thumb:'/twin-secret',shared:['Silo'],sharedRefs:['ref-0']};
  const app=await page(sample?'#chapter-preview':'',data,{name:'ViewerSecret',server:'ServerSecret'},sample,null,capture);
  return {
    ...app,
    delayExport(){hold=true},
    finishExport(){release()},
    async exported(){
      await setImmediate();
      assert.equal(elements['[data-cmd=download]'].disabled,false,elements['.status'].textContent);
      assert.equal(elements['[data-cmd=share]'].hidden,false);
      await app.click('share');
      const {files,title}=sent.shift();
      assert.equal(title,'My Re-View');
      assert.equal(files.length,1);
      assert.equal(files[0].name,'re-view-2026.png');
      assert.equal(files[0].type,'image/png');
      return JSON.parse(await files[0].text());
    },
  };
}

const privateInfo=/ViewerSecret|ServerSecret|TwinSecret|DeviceSecret|avatar-secret|twin-secret/;

test('home and final recap open a private full card, preserving design and optional name credits',async()=>{
  const {click,html,cardOption,exported}=await sharingPage();
  await click('card');
  assert.match(html(),/value="-1" selected>Full recap/);
  assert.match(html(),/value="classic" selected>Classic/);
  assert.match(html(),/data-card="privacy" checked/);
  assert.doesNotMatch(html(),privateInfo);
  const full=await exported();
  assert.match(full.text,/Hours watched/);
  assert.doesNotMatch(JSON.stringify(full),privateInfo);
  await cardOption('design','ticket');
  await cardOption('privacy',false);
  assert.match(html(),/value="ticket" selected>Cinema ticket/);
  assert.match(html(),/ViewerSecret/);
  const titled=await exported();
  assert.match(titled.text,/ADMIT ONE/);
  assert.match(titled.text,/ViewerSecret/);
  assert.match(titled.text,/ServerSecret/);
  assert.doesNotMatch(titled.text,/TwinSecret|DeviceSecret/);
  await click('back');
  await click('play');
  assert.match(buttons(html(),'goto').at(-1),/Your year in posters/);
  await click('goto',buttonValue(buttons(html(),'goto').at(-2)));
  const [share]=buttons(html(),'card');
  assert.match(share,/Share card/);
  assert.doesNotMatch(share,/data-value=/);
  await click('card');
  assert.doesNotMatch(html(),privateInfo);
  assert.deepEqual(await exported(),full);
});

test('each chapter can be selected in the card editor without leaking names, avatar or device',async()=>{
  const {click,html,cardOption,exported}=await sharingPage();
  await click('card');
  const chapters=[...html().matchAll(/<option value="(\d+)">([^<]+)<\/option>/g)];
  assert.ok(chapters.some(([, ,name])=>name==='Taste twin'));
  assert.ok(chapters.some(([, ,name])=>name==='Achievements'));
  await cardOption('design','poster');
  for(const [,index,name] of chapters){
    await cardOption('chapter',index);
    assert.ok(html().includes('value="'+index+'" selected>'+name));
    assert.match(html(),/value="poster" selected>Film poster/);
    const card=await exported();
    // The viewer's private summary has no shareable chapter, but it does
    // occupy a slot in the player immediately before the poster finale.
    const number=Number(index)+(name==='Your year in posters'?2:1);
    assert.ok(card.text.includes('CHAPTER '+String(number).padStart(2,'0')));
    assert.ok(card.text.includes(name.toUpperCase()),name);
    assert.doesNotMatch(html()+JSON.stringify(card),privateInfo);
    assert.doesNotMatch(card.text,/undefined|NaN|<span|Hours watched/);
    if(name==='Taste twin') assert.match(card.text,/82% MATCH Silo/);
    if(name==='The graveyard') assert.ok(card.images.some(src=>src.endsWith('graveyard-lone.jpg')));
  }
  await cardOption('chapter','-1');
  assert.match((await exported()).text,/Hours watched/);
});

test('a late named PNG cannot replace a private export after changing privacy',async()=>{
  const app=await sharingPage();
  await app.click('card');
  await app.exported();
  app.delayExport();
  await app.cardOption('privacy',false);
  await setImmediate();
  await app.cardOption('privacy',true);
  await setImmediate();
  app.finishExport();
  const actual=await app.exported();
  assert.doesNotMatch(JSON.stringify(actual),privateInfo);
});

test('a shared chapter and its editor use the same backdrop selected for playback',async()=>{
  const {html,click,exported}=await sharingPage();
  await click('play');
  const index=buttonValue(buttons(html(),'goto').find(b=>b.includes('aria-label="Daily rhythm"')));
  await click('goto',index);
  const src=photoSource(html());
  assert.match(src,/ref=ref-2&#38;kind=art/);
  await click('card',index);
  assert.equal(photoSource(html()),src);
  assert.ok((await exported()).images.includes(src.replace('&#38;','&')));
});

test('story and scroll share the selected chapter and return to the original view',async()=>{
  const {click,html,exported}=await sharingPage();
  await click('play');
  const scenes=buttons(html(),'goto');
  const movie=buttonValue(scenes.find(b=>b.includes('aria-label="Top movie"')));
  await click('goto',movie);
  const [share]=buttons(html(),'card');
  assert.match(share,/Share chapter/);
  assert.equal(buttonValue(share),movie);
  await click('card',movie);
  assert.match(html(),/selected>Top movie/);
  const card=await exported();
  assert.match(card.text,/TOP MOVIE FILM & CO/);
  assert.ok(card.images.includes('/api/img?ref=ref-1&kind=thumb'));
  await click('back');
  assert.match(buttons(html(),'goto')[movie],/aria-current="step"/);
  await click('scroll');
  const chapterButtons=buttons(html(),'card').filter(b=>b.includes('Share chapter'));
  assert.deepEqual(chapterButtons.map(buttonValue),scenes.filter((_,i)=>i!==scenes.length-2).map(buttonValue));
  await click('card',buttonValue(chapterButtons[movie]));
  assert.deepEqual(await exported(),card);
  await click('back');
  assert.match(html(),/class="continuous"/);
});

test('a shortened preview shares the matching chapter from the full list',async()=>{
  const {click,html,exported}=await sharingPage(loadSample());
  await click('next');
  await click('card',buttonValue(buttons(html(),'card')[0]));
  assert.match(html(),/selected>Transcode shame/);
  assert.match((await exported()).text,/TRANSCODE SHAME 18%/);
});

test('poster and achievement selections update the detail and stay selected when reopened',async()=>{
  const data=recap(3);
  data.highlights.calendar[9].pick={title:'October film',seconds:3600};
  const {click,html}=await page('',data);
  const award={classList:{contains:()=>false}}, posters={};
  await click('award','2',{closest:()=>award});
  assert.match(award.outerHTML,/Unstoppable progress/);
  await click('play');
  const calendar=buttonValue(buttons(html(),'goto').find(b=>b.includes('Your year in posters')));
  await click('goto',calendar);
  const october=buttons(html(),'month-pick').find(b=>b.includes('October film'));
  await click('month-pick',buttonValue(october),{closest:()=>posters});
  assert.match(posters.outerHTML,/October · 1 h<\/small><strong>October film/);
  await click('next');
  await click('goto',calendar);
  assert.match(html(),/October · 1 h<\/small><strong>October film/);
  await click('back');
  assert.match(html(),/Unstoppable progress/);
});

async function openTranscode({click,html}) {
  await click('play');
  const index = html().match(/aria-label="Transcode shame" data-value="(\d+)"/)?.[1];
  assert.ok(index);
  await click('goto',index);
}

const serverFiles = ['transcode-relaxed','transcode-balanced','transcode-mild','transcode','transcode-overloaded'];
const graveyardFiles = ['graveyard-empty','graveyard-lone','graveyard','graveyard-crowded','graveyard-overflow'];

function assertMotionFrame(html,kind,files,src,image) {
  const tier = files.findIndex(file => src.endsWith('/'+file+'.jpg'));
  assert.notEqual(tier,-1,src);
  const frames = [...html.matchAll(/<div class="chapter-art" data-motion="([^"]+)" data-tier="(\d+)">([\s\S]*?)<\/div>/g)]
    .filter(match => match[1]===kind);
  assert.equal(frames.length,1,`Expected one ${kind} motion frame`);
  assert.equal(Number(frames[0][2]),tier,`Wrong motion tier for ${src}`);
  assert.deepEqual(frames[0][3].match(/<img [^>]*>/g),[image]);
}

function assertTranscode(html,percent,src) {
  const images = html.match(/<img [^>]*src="\/?assets\/transcode[^"]*\.jpg"[^>]*>/g) ?? [];
  assert.equal(images.length,1,`Expected one server illustration at ${percent}%`);
  assert.match(images[0],/alt="[^"]+"/);
  assert.ok(images[0].includes(`src="${src}"`),`Expected ${src} at ${percent}%, saw ${images[0]}`);
  assertMotionFrame(html,'server',serverFiles,src,images[0]);
  assert.ok(html.includes(`data-number="${percent}%">${percent}%</span>`));
}

test('the transcode illustration follows the rounded percentage in both player and scrolling modes', async () => {
  const cases = [
    [0,100,0,'transcode-relaxed'],
    [20,100,20,'transcode-relaxed'],
    [204,1000,20,'transcode-relaxed'],
    [205,1000,21,'transcode-balanced'],
    [21,100,21,'transcode-balanced'],
    [40,100,40,'transcode-balanced'],
    [41,100,41,'transcode-mild'],
    [60,100,60,'transcode-mild'],
    [61,100,61,'transcode'],
    [80,100,80,'transcode'],
    [81,100,81,'transcode-overloaded'],
    [100,100,100,'transcode-overloaded'],
  ];
  const data = recap(1);
  for (const [transcodes,plays,percent,art] of cases) {
    const view = await page('',{...data,transcodes,plays});
    const src = '/assets/'+art+'.jpg';
    await view.click('scroll');
    assertTranscode(view.html(),percent,src);
    await openTranscode(view);
    assertTranscode(view.html(),percent,src);
  }
});

function assertGraveyard(html,count,src) {
  const images = html.match(/<img [^>]*src="\/?assets\/graveyard[^"]*\.jpg"[^>]*>/g) ?? [];
  assert.equal(images.length,1,`Expected one graveyard illustration for ${count} abandoned movies`);
  assert.match(images[0],/alt="[^"]+"/);
  assert.ok(images[0].includes(`src="${src}"`),`Expected ${src}, saw ${images[0]}`);
  assertMotionFrame(html,'graveyard',graveyardFiles,src,images[0]);
  const unit = count===1?'movie':'movies';
  assert.ok(html.includes(`data-number="${count}">${count}</span> ${unit}</h1>`),`Expected ${count} ${unit}`);
  if(count===0) assert.doesNotMatch(html,/You stopped watching before|Life’s too short for bad movies/);
}

test('the graveyard follows the number of abandoned movies in both player and scrolling modes', async () => {
  const cases = [
    [0,'graveyard-empty'],
    [1,'graveyard-lone'], [4,'graveyard-lone'],
    [5,'graveyard'], [14,'graveyard'],
    [15,'graveyard-crowded'], [29,'graveyard-crowded'],
    [30,'graveyard-overflow'], [42,'graveyard-overflow'],
  ];
  const data = recap(2);
  for (const [abandoned,file] of cases) {
    const view = await page('',{...data,abandoned});
    const src = '/assets/'+file+'.jpg';
    await view.click('scroll');
    assertGraveyard(view.html(),abandoned,src);
    await openTranscode(view);
    await view.click('next');
    assertGraveyard(view.html(),abandoned,src);
  }
});

test('illustrated collection chapters keep their artwork across the map, player and scroll view', async () => {
  const data = recap(2);
  data.highlights.rescued = {count:1,titles:[data.movies.top[0]]};
  data.highlights.comfort = {...data.shows.top[0],repeats:2,episodes:1};
  data.highlights.rewatches = [{...data.shows.top[0],code:'S01E01',completions:3}];
  const illustrations = [
    ['The Night Owl','night-owl'],['Back from the Grave','back-from-grave'],
    ['Your comfort show','comfort-show'],['The Rewatch King','rewatch-king'],
  ];
  const {html,click} = await page('',data);
  await click('browse');
  const steps = buttons(html(),'goto');
  for (const [label,file] of illustrations) {
    const step = steps.find(button => button.includes(label));
    assert.ok(step.includes('src="assets/'+file+'.jpg"'));
    await click('goto',buttonValue(step));
    assert.ok(html().includes('src="/assets/'+file+'.jpg"'));
    assert.doesNotMatch(html(),/class="photo"|graveyard-empty\.jpg/);
  }
  await click('scroll');
  for (const [,file] of illustrations) assert.ok(html().includes('src="/assets/'+file+'.jpg"'));
  assertGraveyard(html(),data.abandoned,'/assets/graveyard-lone.jpg');
});

test('a viewer with no plays gets the empty year page, not a graveyard recap', async () => {
  const {html} = await page('',recap(0),{years:[2026]});
  assert.match(html(),/No plays<br>in 2026/);
  assert.doesNotMatch(html(),/data-cmd="play"|The graveyard|graveyard.*\.jpg|Switch demo viewer/);
});

test('direct play keeps the sysadmin message and TV-only viewers skip the graveyard', async () => {
  const direct = await page('',recap(1));
  await direct.click('scroll');
  assert.match(direct.html(),/Your devices are a sysadmin’s dream\./);
  assert.doesNotMatch(direct.html(),/The graveyard|graveyard[^"]*\.jpg/);
  await openTranscode(direct);
  assert.doesNotMatch(direct.html(),/aria-label="The graveyard"/);

  const {html,click} = await page('',{...recap(2),transcodes:1});
  await click('scroll');
  assertTranscode(html(),50,'/assets/transcode-mild.jpg');
  await openTranscode({html,click});
  assertTranscode(html(),50,'/assets/transcode-mild.jpg');
});

function loadSample() {
  return runInNewContext(readFileSync(new URL('./dev/cinema/sample.js',import.meta.url),'utf8')+'\nsample');
}

function studioSample() {
  const window={};
  for(const file of ['./public/studio.js','./dev/cinema/studio-sample.js']){
    runInNewContext(readFileSync(new URL(file,import.meta.url),'utf8'),{window});
  }
  const studio=window.ReViewStudio({});
  const sample=loadSample();
  window.ReViewStudioSample(sample,studio);
  return {sample,studio};
}

test('the full player, map, list and cut follow the same story and keep quiz answers under wraps',async()=>{
  const {sample}=studioSample();
  const window={};
  for(const name of ['Eras','Encore','Reel']){
    const file='./dev/cinema/'+name.toLowerCase()+'-sample.js';
    runInNewContext(readFileSync(new URL(file,import.meta.url),'utf8'),{window});
    window['ReView'+name+'Sample'](sample);
  }
  const {html,click}=await page('',null,{},sample);
  await click('browse');
  const labels=()=>buttons(html(),'goto').map(b=>b.match(/<strong>([^<]+)<\/strong>/)[1]);
  const map=labels();
  assert.equal(new Set(map).size,map.length);
  assert.equal(html().match(/class="chapter-act"/g).length,8);
  const order=['Total watch time','Your breakdown','Top show','Top movie','2025 vs 2026','Busiest month',
    'Your viewing evolution','Biggest binge','The Midnight Marathon','The Director’s Chair','The rabbit hole',
    'The obsession','The franchise collector','Transcode shame','The graveyard','Back from the Grave',
    'The pilot graveyard','Server leaderboard','The other side','Your viewing fingerprint','Your viewing personality',
    'Achievements','Sietse · 2026','Your year in posters'];
  assert.deepEqual(map.filter(s=>order.includes(s)),order);
  await click('layout','list');
  assert.deepEqual(labels(),map);
  await click('chapters');
  const timeline=()=>buttons(html(),'goto').map(b=>b.match(/aria-label="([^"]+)"/)[1]);
  assert.deepEqual(timeline(),map);
  await click('back');
  await click('cut');
  const cut=timeline();
  assert.deepEqual(cut.slice(0,-1),map.filter(s=>cut.slice(0,-1).includes(s)));
  assert.equal(cut.at(-1),map.at(-2));
});

test('illustrated chapter highlights keep their personal captions and artwork in both pickers',async()=>{
  const {sample}=studioSample();
  const window={};
  runInNewContext(readFileSync(new URL('./dev/cinema/eras-sample.js',import.meta.url),'utf8'),{window});
  window.ReViewErasSample(sample);
  const {html,click}=await page('',null,{},sample);
  const check=(cmd)=>{
    for(const [chapter,caption] of [['evolution',/January · /],['personality',/The Binge Machine/]]){
      const card=buttons(html(),cmd).find(b=>b.includes('Your viewing '+chapter));
      const art=chapter==='personality'?'portrait-marathon':'viewing-evolution';
      assert.ok(card?.includes(`src="assets/${art}.jpg"`),chapter+' '+cmd);
      assert.match(card,caption);
    }
  };
  check('moment');
  await click('browse');
  check('goto');
  await click('layout','list');
  check('goto');
});

test('the 60s cut includes all four studio chapters and preserves the current chapter in the full picker', async () => {
  const {sample}=studioSample();
  const {html,click}=await page('',null,{},sample);
  assert.match(html(),/On this day/);
  await click('cut');
  assert.match(html(),/The Director’s Cut/);
  const steps=buttons(html(),'goto');
  assert.equal(steps.length,11);
  for(const title of ['The Director’s Chair','Around the World','The Midnight Marathon','Your viewing personality']){
    const matches=steps.filter(step=>step.includes(title));
    assert.equal(matches.length,1,title);
    await click('goto',buttonValue(matches[0]));
    assert.ok(html().includes('>'+title+'<'));
    assert.doesNotMatch(html(),/src=""|NaN|undefined/);
  }
  await click('chapters');
  const chapters=buttons(html(),'goto');
  assert.ok(chapters.length>steps.length);
  assert.match(chapters.find(b=>b.includes('aria-current="step"')),/Your viewing personality/);
  await click('goto',buttonValue(chapters.at(-1)));
  assert.match(html(),/Roll credits/);
  assert.match(chapters.at(-1),/Your year in posters/);
  assert.doesNotMatch(html(),/60s cut/);
});

test('studio rankings deduplicate credits, keep roles separate and report partial origin coverage', () => {
  const {studio}=studioSample();
  const person={id:1,name:'A',seconds:1200};
  const data=studio.rank([{seconds:2400},{seconds:3000},{seconds:600}],[
    {directors:[person,person],actors:[{...person,seconds:2400}],countries:['CA','US','CA']},
    {directors:[{...person,seconds:1800},{id:2,name:'B',seconds:3000}],countries:['US']},
    null,
  ]);
  assert.equal(data.total,3);
  assert.equal(data.counts.countries,2);
  assert.equal(data.countries[0].code,'US');
  assert.equal(data.countries[0].seconds,5400);
  assert.equal(data.countries[1].seconds,2400);
  assert.equal(data.directors.find(p=>p.id===1).seconds,3000);
  assert.equal(data.actors[0].seconds,2400);
  assert.equal(data.actresses.length,0);
  assert.equal(studio.anniversary({items:[]}), '');
});

test('empty TMDB results let viewers retry both studio chapters without breaking the short cut', async () => {
  const {sample,studio}=studioSample();
  const viewer=sample.years[2026].stories[sample.me.id];
  viewer.spotlight=studio.rank(viewer.highlights.titles,[]);
  const {html,click}=await page('',null,{},sample);
  await click('cut');
  const steps=buttons(html(),'goto');
  for(const name of ['The Director’s Chair','Around the World']){
    await click('goto',buttonValue(steps.find(step=>step.includes(name))));
    assert.match(html(),/TMDB returned no/);
    assert.equal(buttons(html(),'retry-spotlight').length,1);
    assert.equal(buttons(html(),'goto').length,steps.length);
  }
});

test('the demo workload picker shows all five frames without changing the viewer’s history', async () => {
  const sample = loadSample();
  const {html,click} = await page('#transcode-preview',null,{},sample);
  const viewer = sample.years[2026].stories[sample.me.id];
  const before = viewer.transcodes;
  for (const [i,file] of serverFiles.entries()) {
    await click('workload',String(i));
    assertTranscode(html().split('<div class="workloads"')[0],10+20*i,'assets/'+file+'.jpg');
    assert.ok(html().includes(`data-value="${i}" aria-pressed="true"`));
  }
  assert.equal(viewer.transcodes,before);
});

test('the graveyard preview picker shows five example counts without changing the viewer’s history', async () => {
  const sample = loadSample();
  const before = JSON.stringify(sample);
  const {html,click} = await page('#graveyard-preview',null,{},sample);
  const counts = [0,1,8,23,42];
  for (const [i,count] of counts.entries()) {
    await click('workload',String(i));
    const [scene,picker] = html().split('<div class="workloads"');
    assertGraveyard(scene,count,'assets/'+graveyardFiles[i]+'.jpg');
    assert.equal(picker.match(/data-cmd="workload"/g)?.length,5);
    assert.equal(picker.match(/aria-pressed="true"/g)?.length,1);
    assert.ok(picker.includes(`data-value="${i}" aria-pressed="true"`));
    assert.ok(JSON.stringify(sample)===before,'The picker must leave the sample history unchanged');
  }
});

test('with reduced motion, preview art starts still and switching sets preserves tier and playback preference', async () => {
  for (const start of ['#transcode-preview','#graveyard-preview']) {
    const {html,click} = await page(start,null,{},loadSample());
    const startsOnServer = start==='#transcode-preview';
    const motionButton = () => html().match(/<button [^>]*data-cmd="motion"[^>]*>/)?.[0];
    assert.match(motionButton(),/aria-pressed="false"/);
    function check(onServer,playing) {
      const [scene,picker] = html().split('<div class="workloads"');
      if(onServer) assertTranscode(scene,70,'assets/transcode.jpg');
      else assertGraveyard(scene,23,'assets/graveyard-crowded.jpg');
      assert.match(picker,/data-value="3" aria-pressed="true"/);
      assert.match(html(),/<button [^>]*data-cmd="switchart"/);
      assert.ok(motionButton().includes(`aria-pressed="${playing}"`),`Expected motion ${playing} for ${start}`);
    }
    await click('workload','3');
    check(startsOnServer,false);
    await click('motion');
    await click('switchart');
    check(!startsOnServer,true);
    await click('switchart');
    check(startsOnServer,true);
    await click('motion');
    await click('switchart');
    check(!startsOnServer,false);
  }
});

test('the chapter preview uses local posters and relative illustration URLs', async () => {
  const sample = loadSample();
  const {html,click} = await page('#chapter-preview',null,{},sample);
  assert.match(html(),/“Just one more,” you said\. Several times\./);
  for(const name of ['matrix','parasite','interstellar']) assert.ok(html().includes('src="assets/'+name+'.jpg"'));
  await click('next');
  assertTranscode(html(),18,'assets/transcode-relaxed.jpg');
  await click('next');
  assertGraveyard(html(),23,'assets/graveyard-crowded.jpg');
});
