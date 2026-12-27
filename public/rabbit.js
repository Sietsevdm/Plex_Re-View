// Reuse the spotlight's credits and the recap's local calendar dates. No
// viewing dates or watch history need to travel to a catalogue service.
window.ReViewRabbit = ({esc,cover,icon,kicker})=>{
  const roles={director:'director',franchise:'franchise',actor:'cast member'};
  const date=day=>new Date(day+'T00:00:00Z');
  const valid=day=>/^\d{4}-\d\d-\d\d$/.test(day)&&Number.isFinite(+date(day))&&date(day).toISOString().slice(0,10)===day;
  const span=items=>(date(items.at(-1).day)-date(items[0].day))/86400000+1;
  const chronological=(a,b)=>a.day.localeCompare(b.day)||(a.order||0)-(b.order||0);

  function find(d,response){
    const rows=Array.isArray(response)?response:response?.titles;
    if(!Array.isArray(rows)) return d.retrospective?.rabbitHole||null;
    const groups=new Map();
    const titles=(d.highlights?.titles||[]).filter(t=>t.artRef).slice(0,20);
    titles.forEach((item,i)=>{
      const row=rows[i];
      if(!row||!item.title||!valid(item.day)||(d.year&&+item.day.slice(0,4)!==+d.year)) return;
      const work=row.work??(item.type+':'+item.title.trim().toLowerCase());
      function add(role,credit){
        if(!Object.hasOwn(roles,role)||!Number.isSafeInteger(credit?.id)||credit.id<=0||
            typeof credit.name!=='string'||!credit.name.trim()) return;
        const key=role+':'+credit.id;
        if(!groups.has(key)) groups.set(key,{role,name:credit.name,works:new Map()});
        const works=groups.get(key).works;
        if(!works.has(work)||chronological(item,works.get(work))<0) works.set(work,item);
      }
      for(const person of row.directors||[]) add('director',person);
      for(const person of [...(row.actors||[]),...(row.actresses||[])]) add('actor',person);
      for(const person of row.shared||[]) add(person.role,person);
      if(item.type==='movie') add('franchise',row.collection);
    });

    // Prefer a two- or three-title run within 30 days. Among those, show
    // the longest run, then the tightest dates. Keep seasonal links when
    // there is no close run, without implying these were consecutive plays.
    const options=[];
    for(const {role,name,works} of groups.values()){
      const ordered=[...works.values()].sort(chronological);
      for(let i=0;i<ordered.length-1;i++){
        for(let n=2;n<=3&&i+n<=ordered.length;n++){
          const items=ordered.slice(i,i+n);
          options.push({role,name,items,days:span(items)});
        }
      }
    }
    const priority={director:0,franchise:1,actor:2};
    const best=options.sort((a,b)=>(a.days>30)-(b.days>30)||b.items.length-a.items.length||
      a.days-b.days||priority[a.role]-priority[b.role])[0];
    return best?{role:best.role,name:best.name,items:best.items}:null;
  }

  function chapter(hole){
    if(!hole?.name||!Object.hasOwn(roles,hole.role)||!(hole.items?.length>=2)) return null;
    const {role,name}=hole,items=hole.items.slice(0,3);
    if(items.some(item=>!valid(item?.day))) return null;
    items.sort(chronological);
    const days=span(items),duration=days===1?'on the same day':'in '+days+' days';
    const line=items.length+' '+(items.every(t=>t.type==='movie')?'movies':'titles')+' '+duration;
    const link=role==='franchise'?'One franchise':'One '+roles[role]+' in common';
    const label='The rabbit hole';
    const words=name.split(' '),last=words.pop();
    const stops=()=>items.map(item=>`<li>
        ${cover(item)}
        <time datetime="${esc(item.day)}">${date(item.day).toLocaleDateString('en-GB',{day:'numeric',month:'short',timeZone:'UTC'})}</time>
        <b>${esc(item.title)}</b>
      </li>`).join('');
    return {label,glyph:'layers',detail:name,description:line+' · '+link,items,
      cover:items[0],backdrop:items[0],
      content:()=>`<div class="rabbit">
        <div>
          ${kicker(label)}
          <h1 class="display${name.length>27?' rabbit-long':''}">${esc(words.join(' '))} <span class="gold">${esc(last)}</span></h1>
          <p>${line}. <b>${link}.</b></p>
          <span class="aside">${icon('calendar')} First plays among your top titles in ${items[0].day.slice(0,4)}</span>
        </div>
        <ol aria-label="Viewing timeline">${stops()}</ol>
      </div>`};
  }
  return {find,chapter};
};
