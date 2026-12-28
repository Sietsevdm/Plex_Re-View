import { setImmediate as yieldTurn } from 'node:timers/promises';
import { dayKey, dayNum, episodeNumbers, mediaLibrary, namedMedia, progress, providerIds, secs, when } from './stats.js';

const canonical = text => text.normalize('NFKC').trim().toLowerCase();
const localYear = row => when(row).getFullYear();
const release = value => /^\d{4}$/.test(value) && Number(value) >= 1870 &&
  Number(value) <= new Date().getFullYear()+1 ? Number(value) : null;
const ranked = (a,b) => b.seconds-a.seconds || a.item.title.localeCompare(b.item.title);
const validId = id => Number.isSafeInteger(id) || (typeof id==='string' && !!id.trim());
const video = row => (row?.media_type==='movie'||row?.media_type==='episode') && validId(row.user_id);

// Upstream has already merged linked accounts and mirror events. A production
// may still have several keys after a library replacement or a title change.
// Prefer stable provider IDs, then a matching title and production year.
function workIndex(describe) {
  const keys = new Map(), providers = new Map(), names = new Map();
  return function work(item,row) {
    if (keys.has(item.identity)) return keys.get(item.identity);
    const info = describe(item,row), year = release(info.year);
    const ids = providerIds(info.guid).map(id => info.type+'/'+id);
    const label = info.type+'/'+canonical(item.title);
    const editions = names.get(label) || new Map();
    const matches = new Set(ids.map(id => providers.get(id)).filter(Boolean));
    let title = matches.values().next().value || (year && editions.get(year));
    if (matches.size > 1) for (const t of matches) t.uncertain = true;
    if (title && ((title.year && year && title.year !== year) ||
        ids.some(id => title.ids.has(id.split(':')[0]) && title.ids.get(id.split(':')[0]) !== id))) {
      title.uncertain = true;
      title = null;
    }
    title ||= {type:info.type,year,ids:new Map(),visits:0};
    title.year ||= year;
    for (const t of editions.values()) {
      if (t !== title && (!year || !t.year || year === t.year)) t.uncertain = title.uncertain = true;
    }
    editions.set(year,title);
    names.set(label,editions);
    for (const id of ids) {
      const source=id.split(':')[0];
      if (title.ids.has(source) && title.ids.get(source)!==id) title.uncertain=true;
      title.ids.set(source,id);
      providers.set(id,title);
    }
    keys.set(item.identity,title);
    return title;
  };
}

function posterCard({item,title,seconds,plays},library) {
  return {title:item.title,type:title.type,year:title.year,seconds,plays,...library.poster(item)};
}

function addPlay(list,title,item,seconds) {
  let total = list.get(title);
  if (!total) {
    total = {title,item,seconds:0,plays:0};
    list.set(title,total);
  }
  total.seconds += seconds;
  total.plays++;
  return total;
}

// A local-day prefix sum supplies the denominator for every candidate window.
// Only endpoints on days the title actually played can lengthen the story.
function obsession(works, totals, card) {
  for (let i=1;i<totals.length;i++) totals[i] += totals[i-1];
  let best;
  for (const work of works) {
    if (work.days.size < 3 || work.seconds < 10800) continue;
    const days = [...work.days.values()].sort((a,b)=>a.index-b.index);
    for (let i=0;i<days.length;i++) {
      let seconds=0, plays=0;
      for (let j=i;j<days.length;j++) {
        const span=days[j].index-days[i].index+1;
        if (span>31) break;
        seconds+=days[j].seconds;
        plays+=days[j].plays;
        if (j-i<2 || span<7 || seconds<10800) continue;
        const totalSeconds=totals[days[j].index]-totals[days[i].index-1];
        const share=seconds/totalSeconds;
        // Reward a sustained concentration of viewing time over an isolated
        // high percentage on a quiet weekend.
        const score=seconds*share*share;
        if (share<.5 || (best && score<=best.score)) continue;
        best={work,seconds,plays,score,start:days[i].day,end:days[j].day,days:span,totalSeconds,
          percent:Math.round(share*100)};
      }
    }
  }
  if (!best) return null;
  const {work,score,...window} = best;
  return {...card(work),...window};
}

function addGenres(work, values) {
  for (const entry of Array.isArray(values) ? values : []) {
    const name=entry?.name ?? entry?.tag ?? entry;
    if (typeof name !== 'string' || name.length>64 || !name.trim() || /^(unknown|n\/a|none)$/i.test(name.trim())) continue;
    const key=canonical(name).replace(/^sci[ -]?fi$/,'science fiction');
    if (!work.genres.has(key)) work.genres.set(key,name.trim());
  }
}

// Compare a first substantial play with earlier plays only. A 40-episode
// season contributes all its viewing time and just one distinct title.
function plotTwist(events, card) {
  const genres = new Map(), seen = new Set();
  let known=0, top, best;
  for (const {work,at,day,seconds,finished} of events.sort((a,b)=>a.at-b.at)) {
    if (!work.genres.size || (seconds<600 && !finished)) continue;
    const fresh=!seen.has(work);
    if (fresh && top?.count>=3 && top.seconds>=known*.4 && !work.genres.has(top.key)) {
      const [key,genre]=[...work.genres].sort(([a],[b])=>(genres.get(a)?.seconds||0)-(genres.get(b)?.seconds||0))[0];
      const familiar=(genres.get(key)?.seconds||0)/known;
      const score=top.seconds*(top.seconds/known)*(1-familiar);
      if (familiar<=.1 && (!best || score>best.score))
        best={work,day,genre,usualGenre:top.name,count:top.count,score};
    }
    for (const [key,name] of work.genres) {
      const group=genres.get(key)||{key,name,seconds:0,count:0};
      group.seconds+=seconds;
      if (fresh) group.count++;
      genres.set(key,group);
      if (!top || group.seconds>top.seconds) top=group;
    }
    known+=seconds;
    seen.add(work);
  }
  if (!best) return null;
  const {work,score,...detail}=best;
  return {...card(work),...detail};
}

// Personal, scoped all-years history. No additional catalogue requests.
export function buildSpotlight({rows,userId,year,partial=false,register,titleGenres=[]}) {
  const mine=Array.isArray(rows) && validId(userId) ? rows.filter(r=>video(r) && String(r.user_id)===String(userId) &&
    (r.media_type==='episode' || localYear(r)===year)) : [];
  const library=mediaLibrary(mine.filter(namedMedia),register,[],true);
  const work=workIndex(item=>library.describe(item));
  const card=entry=>posterCard(entry,library);
  const annual=new Map(), events=[], totals=new Float64Array(367), unnamed=new Set();
  const origin=dayNum(year+'-01-01');
  for (const row of mine) {
    const item=namedMedia(row), date=when(row), selected=date.getFullYear()===year;
    const seconds=secs(row);
    if (!Number.isFinite(seconds) || seconds<=0) continue;
    const day=selected && dayKey(date), index=selected && dayNum(day)-origin+1;
    if (selected) totals[index]+=seconds;
    if (!item) {
      if (row.media_type==='episode') {
        if (row.grandparent_rating_key!=null) unnamed.add('key/'+row.grandparent_rating_key);
        for (const id of providerIds([row.grandparent_guid,row.grandparent_guids])) unnamed.add('tv/'+id);
      }
      continue;
    }
    const title=work(item);
    // Earlier, later, incomplete and even undated episodes all count as
    // evidence against a claim that the viewer only played the pilot.
    title.visits++;
    if (!selected) continue;
    const entry=addPlay(annual,title,item,seconds);
    if (partial) continue;
    const finished=progress(row)>=90;
    const episode=title.type==='tv' && episodeNumbers(row);
    if (episode?.season===1 && episode.episode===1 && finished) entry.pilot=day;
    entry.days ??= new Map();
    const bucket=entry.days.get(day)||{day,index,seconds:0,plays:0};
    bucket.seconds+=seconds;
    bucket.plays++;
    entry.days.set(day,bucket);
    entry.genres ??= new Map();
    addGenres(entry,title.type==='tv'?row.grandparent_genres??row.genres:row.genres);
    if (titleGenres instanceof Map) addGenres(entry,titleGenres.get(item.identity));
    events.push({work:entry,at:+date,day,seconds,finished});
  }
  const works=[...annual.values()].sort(ranked);
  const yearInPosters=works.map(card);
  if (partial) return {yearInPosters,pilotGraveyard:[],obsession:null,plotTwist:null};
  for (const t of works) {
    if (t.genres.size || !Array.isArray(titleGenres)) continue;
    const matching=titleGenres.filter(c=>c?.type===t.title.type && c.title===t.item.title &&
      (!t.title.year || !c.year || Number(c.year)===t.title.year));
    if (matching.length===1) addGenres(t,matching[0].genres);
  }
  const pilotGraveyard=works.filter(t=>t.pilot && t.title.visits===1 && !t.title.uncertain &&
    !unnamed.has('key/'+t.item.key) && ![...t.title.ids.values()].some(id=>unnamed.has(id)))
    .map(t=>({...card(t),day:t.pilot}));
  return {yearInPosters,pilotGraveyard,obsession:obsession(works,totals,card),plotTwist:plotTwist(events,card)};
}

// Receive the same merged year and server scope as buildWrapped. Never use
// single-viewer history to infer popularity, or return individual identities.
export async function buildOtherSide(rows,userId,year,register) {
  if (!Array.isArray(rows) || !validId(userId) || !Number.isInteger(year)) return null;
  const from=new Date(year,0,1)/1000, until=new Date(year+1,0,1)/1000;
  const work=workIndex((item,r)=>item.kind==='shows'
    ? {type:'tv',year:r.grandparent_year,guid:[r.grandparent_guid,r.grandparent_guids]}
    : {type:'movie',year:r.year,guid:[r.guid,r.guids]});
  const mine=new Map(), others=new Map(), audience=new Set();
  // Yield between batches on large servers. Resolve full poster metadata
  // for the six visible works at most, never for the entire server.
  const self=String(userId);
  for (let i=0;i<rows.length;i++) {
    if (i && i%1024===0) await yieldTurn();
    const row=rows[i];
    if (!video(row)) continue;
    const at=Number(row.started||row.date);
    if (!(at>=from && at<until)) continue;
    const item=namedMedia(row);
    if (!item) continue;
    const id=String(row.user_id), own=id===self;
    const title=work(item,row);
    const total=addPlay(own?mine:others,title,item,secs(row));
    total.sample ??= row;
    if (!own) {
      (total.viewers ??= new Set()).add(id);
      audience.add(id);
    }
  }
  if (!mine.size || audience.size<5) return null;
  const viewers=t=>others.get(t.title)?.viewers.size||0;
  const summary=t=>({...posterCard(t,mediaLibrary([t.sample],register)),viewers:viewers(t)});
  function offer(top,t) {
    if (top.length===10 && ranked(t,top[9])>=0) return;
    top.push(t);
    top.sort(ranked);
    if (top.length>10) top.pop();
  }
  const favourites=[],popular=[];
  let scanned=0;
  for (const t of mine.values()) {
    if (++scanned%1024===0) await yieldTurn();
    if (!t.title.uncertain) offer(favourites,t);
  }
  for (const t of others.values()) {
    if (++scanned%1024===0) await yieldTurn();
    if (!t.title.uncertain && viewers(t)>=3) offer(popular,t);
  }
  const personal=favourites.filter(t=>viewers(t)*2<audience.size)
    .sort((a,b)=>viewers(a)-viewers(b)||ranked(a,b)).slice(0,3).map(summary);
  const server=popular.filter(t=>!mine.has(t.title)).slice(0,3).map(summary);
  return personal.length || server.length ? {personal,server,audience:audience.size} : null;
}
