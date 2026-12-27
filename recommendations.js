// Only external catalogue IDs identify works across servers. An ordinary
// episode GUID identifies that episode, not its show. Older Plex agents
// embedded the series ID before the season and episode in a single path.
function guids(type,refs,episode=false) {
  const result=[];
  for(const ref of refs.flat()) {
    const raw=ref?.id??ref;
    if(typeof raw!=='string') continue;
    const value=raw.trim().toLowerCase().split('?')[0].replace(/^com\.plexapp\.agents\./,'');
    const match=/^(tmdb|themoviedb|tvdb|thetvdb|imdb):\/\/(?:(movie|tv|show|series)\/)?(tt\d+|\d+)(\/\d+\/\d+)?\/?$/.exec(value);
    if(!match) continue;
    const [,source,kind,id,path]=match;
    if(kind&&(kind==='movie')!==(type==='movie')) continue;
    if((episode&&!path)||(path&&type!=='tv')) continue;
    if((source==='imdb')!==id.startsWith('tt')||/^(tt)?0+$/.test(id)) continue;
    const provider=source==='themoviedb'?'tmdb':source==='thetvdb'?'tvdb':source;
    result.push(provider+'://'+id);
  }
  return result;
}

// Loose names are only for exclusion. Preserve the existing, stricter seed
// ranking and never collide a numeric title with a catalogue identifier.
function keys({type,title,originalTitle,year,guid}) {
  const result=guid.map(id=>type+'/'+id);
  for(const raw of [title,originalTitle]) {
    if(typeof raw!=='string') continue;
    let name=raw.normalize('NFKD').replace(/\p{M}/gu,'').trim();
    if(type==='tv') name=name.replace(/\s\([A-Z]{2}\)$/,'').trimEnd();
    name=name.replace(/(?:\(\d{4}\)|\[\d{4}\])$/,'').toLowerCase()
      .replace(/&/g,'and').replace(/[^\p{L}\p{N}]/gu,'');
    if(!name) continue;
    const key=type+'/title/'+name;
    result.push(key);
    // Match a bare year suffix only against that work's actual release year.
    // A number in the title itself (e.g. Blade Runner 2049) stays significant.
    if(year) result.push(key+year);
  }
  return result;
}
function work(row) {
  const tv=row.media_type==='episode';
  if(!tv&&row.media_type!=='movie') return;
  const type=tv?'tv':'movie';
  const raw=tv?row.grandparent_title:row.title;
  const title=typeof raw==='string'?raw.trim():'';
  const year=Number(tv?row.grandparent_year:row.year);
  const ratingKey=tv?row.grandparent_rating_key:row.rating_key;
  const guid=guids(type,[row.guid,row.guids],tv);
  if(tv) guid.push(...guids(type,[row.grandparent_guid,row.grandparent_guids]));
  const thumb=/^\d+$/.test(ratingKey)?'/library/metadata/'+ratingKey+'/thumb':null;
  return {type,title,year:year||null,guid,thumb};
}

export async function recommend({rows,seenRows=[],year,scope,partial,register,related}) {
  const seen=new Set(), totals=new Map(), picks=[];
  function remember(row) {
    const item=work(row);
    if(item) for(const key of keys(item)) seen.add(key);
    return item;
  }
  // Even when the recap is filtered, don't suggest something watched on
  // the other server. A mirrored event belongs in either server's recap.
  for(const row of rows) {
    const item=remember(row);
    if(!item?.title) continue;
    if(scope!=='all'&&row.source!==scope&&!row.duplicate) continue;
    if(new Date(Number(row.started||row.date)*1000).getFullYear()!==year) continue;
    const id=item.type+'/'+item.title.normalize('NFKC').toLowerCase()+'/'+item.year;
    const entry=totals.get(id)||{item,seconds:0,plays:0};
    entry.seconds+=Number(row.play_duration||row.duration)||0;
    entry.plays++;
    totals.set(id,entry);
  }
  const ranked=[...totals.values()].sort((a,b)=>b.seconds-a.seconds);
  const seeds=[ranked[0],ranked.find(x=>x.item.type!==ranked[0]?.item.type)||ranked[1]].filter(Boolean);
  if(!partial&&related&&seeds.length) {
    // Viewer library records only veto picks. They never add plays, become
    // seeds, or leave this request as part of a provider call or response.
    for(const row of seenRows) remember(row);
    const deadline=Date.now()+6000;
    const lists=await Promise.all(seeds.map(async ({item:{title,type,year,guid}})=>{
      try { return await related({title,type,year,guid},deadline); } catch { return []; }
    }));
    // Interleave film and TV picks instead of letting the longest series
    // fill every slot. Skip known titles even when their translation differs.
    for(let i=0;i<20&&picks.length<3;i++) {
      for(const [j,list] of lists.entries()) {
        const item=list?.[i];
        if(!item||typeof item.title!=='string'||!item.title.trim()) continue;
        const {title,year,type,guid,originalTitle}=item;
        const aliases=keys({title,year,type,originalTitle,guid:guids(type,[guid,item.guids])});
        // A title matched by name can turn up on the other shortlist under
        // a different language but the same ID. Retain all of its aliases.
        const known=aliases.some(key=>seen.has(key));
        for(const key of aliases) seen.add(key);
        if(known) continue;
        picks.push({title,type,year,artRef:register({title,year,type,guid}),reason:'Because you watched '+seeds[j].item.title});
        if(picks.length===3) break;
      }
    }
  }
  // With no metadata service, give the viewer an honest rewatch pick.
  const revisits=[];
  if(!picks.length) for(const {item,plays} of seeds) {
    const {title,type,year:release}=item;
    revisits.push({title,type,year:release,artRef:register(item),
      reason:plays===1?'A favourite from '+year:plays+' plays in '+year});
  }
  return {picks,revisits,partial};
}
