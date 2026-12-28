// One raw annual result per service. Links, identity, preferences and artwork
// permissions are always applied afterwards by the requesting viewer's route.
export function historyCache({now=Date.now, interval=600000, idle=1800000}={}) {
  const values=new Map();
  function load(entry) {
    if(entry.pending) return entry.pending;
    entry.pending=Promise.resolve().then(entry.read).then(rows=>{
      if(!Array.isArray(rows)) throw new Error('Invalid playback history');
      entry.rows=rows;
      entry.checkedAt=now();
      entry.failed=false;
      return rows;
    }).catch(error=>{
      entry.failed=true;
      throw error;
    }).finally(()=>{entry.pending=null});
    return entry.pending;
  }
  async function get(service,year,read) {
    const key=service+':'+year;
    const entry=values.get(key)||{service,year,read};
    values.set(key,entry);
    entry.usedAt=now();
    if(entry.rows&&!entry.failed&&entry.checkedAt+interval>now()) return entry.rows;
    return load(entry);
  }
  // Start just before expiry. Serve the current result while the new
  // request runs. A failed request never acquires a successful timestamp.
  async function tick(currentYear) {
    const tasks=[];
    for(const [key,entry] of values) {
      if(now()-entry.usedAt>=idle) { values.delete(key); continue; }
      if(entry.year===currentYear && !entry.pending && now()-(entry.attempt||entry.checkedAt||0)>=interval*.9
        && (!entry.rows || now()-entry.checkedAt>=interval*.9)) {
        entry.attempt=now();
        tasks.push(load(entry));
      }
    }
    await Promise.allSettled(tasks);
  }
  return {get,tick,clear:()=>values.clear(),updated:(service,year)=>values.get(service+':'+year)?.checkedAt};
}
