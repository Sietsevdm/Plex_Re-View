// Only titles go to the optional metadata provider. The watch list and
// ranking remain local to the authenticated viewer, including linked plays.
const key = ({type,title}) => type + '/' + title.normalize('NFKC').trim().toLowerCase();
function ids(item) {
  return [item.guid].flat().map(g=>/^(?:com\.plexapp\.agents\.)?(?:tmdb|themoviedb):\/\/(?:(?:movie|tv|show)\/)?(\d+)(?:\?|$)/i.exec(g)?.[1])
    .filter(Boolean).map(id=>item.type+'/'+id);
}
function work(row) {
  const tv=row.media_type==='episode';
  const title=tv?row.grandparent_title:row.title;
  if (typeof title!=='string'||!title.trim()||(!tv&&row.media_type!=='movie')) return;
  const year=Number(tv?row.grandparent_year:row.year);
  const ratingKey=tv?row.grandparent_rating_key:row.rating_key;
  const refs=[row.guid,row.guids].flat().filter(Boolean);
  const series=refs.map(g=>/^(com\.plexapp\.agents\.(?:thetvdb|themoviedb):\/\/\d+)\/\d+\/\d+(?:\?|$)/i.exec(g)?.[1]);
  const guid=tv?[row.grandparent_guid,row.grandparent_guids,...series].flat().filter(Boolean):refs;
  const thumb=/^\d+$/.test(ratingKey)?'/library/metadata/'+ratingKey+'/thumb':null;
  return {type:tv?'tv':'movie',title:title.trim(),year:year||null,guid,thumb};
}

export async function recommend({rows,year,scope,partial,register,related}) {
  const seen=new Set(), totals=new Map(), picks=[];
  // Even when the recap is filtered, don't suggest something watched on
  // the other server. A mirrored event belongs in either server's recap.
  for(const row of rows) {
    const item=work(row);
    if(!item) continue;
    const name=key(item);
    seen.add(name);
    for(const id of ids(item)) seen.add(id);
    if(scope!=='all'&&row.source!==scope&&!row.duplicate) continue;
    if(new Date(Number(row.started||row.date)*1000).getFullYear()!==year) continue;
    const id=name+'/'+item.year;
    const entry=totals.get(id)||{item,seconds:0,plays:0};
    entry.seconds+=Number(row.play_duration||row.duration)||0;
    entry.plays++;
    totals.set(id,entry);
  }
  const ranked=[...totals.values()].sort((a,b)=>b.seconds-a.seconds);
  const seeds=[ranked[0],ranked.find(x=>x.item.type!==ranked[0]?.item.type)||ranked[1]].filter(Boolean);
  if(!partial&&related) {
    const deadline=Date.now()+6000;
    const lists=await Promise.all(seeds.map(async ({item})=>{
      try { return await related(item,deadline); } catch { return []; }
    }));
    // Interleave film and TV picks instead of letting the longest series
    // fill every slot. Skip known titles even when their translation differs.
    for(let i=0;i<20&&picks.length<3;i++) {
      for(const [j,list] of lists.entries()) {
        const item=list?.[i];
        if(!item||seen.has(key(item))||ids(item).some(id=>seen.has(id))) continue;
        seen.add(key(item));
        for(const id of ids(item)) seen.add(id);
        const {title,year,type}=item;
        picks.push({title,type,year,artRef:register(item),reason:'Because you watched '+seeds[j].item.title});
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
