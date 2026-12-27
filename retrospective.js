import { dayKey, dayNum, episodeNumbers, mediaLibrary, namedMedia, progress, secs, when } from './stats.js';

const release = value => /^\d{4}$/.test(value) && Number(value) >= 1870 &&
  Number(value) <= new Date().getFullYear() + 1 ? Number(value) : null;
const canonical = text => text.normalize('NFKC').trim().toLowerCase();
function genres(title, values) {
  for (const genre of Array.isArray(values) ? values : []) {
    const name = genre?.name ?? genre?.tag ?? genre;
    if (typeof name === 'string' && name.trim() && name.length <= 64 && !title.genres.has(canonical(name)))
      title.genres.set(canonical(name), name.trim());
  }
}

// Ignore specials, but require every regular episode in every season.
// Merely having a contiguous run in the playback log proves nothing about
// the length of a series. A new season in production also disqualifies it.
function completeSeries(info, finished) {
  if (!['Ended','Canceled'].includes(info?.status) || !Array.isArray(info.seasons)) return null;
  const regular = info.seasons.filter(s => s?.season_number !== 0);
  if (!regular.length || (info.number_of_seasons != null && info.number_of_seasons !== regular.length)) return null;
  const counts = new Map();
  let episodes = 0;
  for (const row of regular) {
    const season = row?.season_number, count = row?.episode_count;
    if (!Number.isSafeInteger(season) || season < 1 || season > regular.length || counts.has(season) ||
        !Number.isSafeInteger(count) || count < 1) return null;
    counts.set(season, count);
    episodes += count;
  }
  if (episodes < 2 || episodes !== finished.size ||
      (info.number_of_episodes != null && info.number_of_episodes !== episodes)) return null;
  let end = 0;
  for (const {season, episode, at} of finished.values()) {
    if (episode > (counts.get(season) || 0)) return null;
    end = Math.max(end, at);
  }
  return {episodes, seasons:counts.size, end};
}

function providers(item, library) {
  return [library.describe(item).guid].flat().filter(Boolean)
    .map(g => g.split('?')[0].toLowerCase().replace(/^com\.plexapp\.agents\./,'')
      .replace(/^themoviedb:/,'tmdb:').replace(/^thetvdb:/,'tvdb:'))
    .filter(g => /^(?:tmdb|imdb|tvdb):\/\/(?:(?:movie|show|tv|series)\/)?(?:tt)?\d+$/.test(g))
    .map(g => item.kind + '/' + g.replace(/\/\/(?:movie|show|tv|series)\//,'//'));
}

// Older Plex libraries can change rating keys when titles are re-added.
// Suppress an uncertain first watch or unfinished play on a matching name
// unless the release years distinguish two different productions.
function exclusions(library) {
  const keys = new Set(), names = new Map(), guids = new Set();
  const name = item => item.kind + '/' + canonical(item.title);
  return {
    add(item, year) {
      if (!keys.has(item.identity)) {
        keys.add(item.identity);
        for (const id of providers(item, library)) guids.add(id);
      }
      const years = names.get(name(item)) || new Set();
      years.add(year);
      names.set(name(item), years);
    },
    has(item) {
      const years = names.get(name(item));
      return keys.has(item.identity) || (!!years && (!item.year || years.has(null) || years.has(item.year))) ||
        providers(item, library).some(id => guids.has(id));
    },
  };
}

// A change of Plex key or display language must not reset a series. Join
// editions only on a stable provider ID or the same title and premiere year.
// Never combine separate remakes to fabricate a complete run.
function seriesRuns(library) {
  const works = new Map(), aliases = new Map(), editions = new Map();
  return item => {
    if (works.has(item.identity)) return works.get(item.identity);
    const ids = providers(item, library), year = release(library.describe(item).year);
    const name = canonical(item.title), keys = [...ids, JSON.stringify([name, year])];
    const matches = new Set(keys.map(key => aliases.get(key)).filter(Boolean));
    const run = matches.values().next().value || {
      year, ids:new Map(), pilot:Infinity, finished:new Map(),
    };
    if (matches.size > 1) for (const other of matches) other.uncertain = true;
    if (matches.size && !year && !ids.some(id => aliases.has(id))) run.uncertain = true;
    if (year && run.year && year !== run.year) run.uncertain = true;
    run.year ||= year;
    const otherEditions = editions.get(name) || new Set();
    for (const other of otherEditions) {
      if (other !== run && (!run.year || !other.year)) other.uncertain = run.uncertain = true;
    }
    otherEditions.add(run);
    editions.set(name, otherEditions);
    for (const id of ids) {
      const source = id.split(':')[0];
      if (run.ids.has(source) && run.ids.get(source) !== id) run.uncertain = true;
      run.ids.set(source, id);
    }
    for (const key of keys) aliases.set(key, run);
    works.set(item.identity, run);
    return run;
  };
}

function finish(records, numbers, end) {
  const key = numbers.season + '.' + numbers.episode;
  if (!records.has(key) || records.get(key).at > end) records.set(key, {...numbers, at:end});
}

// Use watched seconds for movie plays of ten minutes or more. Local half-hours
// and weekdays, breaking frequency ties by watch time, then the earlier bin.
function movieProfile(plays, card) {
  if (!plays.length) return null;
  const bins = n => Array.from({length:n}, (_,i) => ({i, count:0, seconds:0}));
  const days = bins(7), slots = bins(48), movies = new Map(), tags = new Map();
  const mode = list => list.sort((a,b) => b.count-a.count || b.seconds-a.seconds || a.i-b.i)[0].i;
  for (const {t, date, seconds} of plays) {
    const slot = date.getHours()*2 + Math.floor(date.getMinutes()/30);
    for (const bin of [days[date.getDay()], slots[slot]]) {
      bin.count++;
      bin.seconds += seconds;
    }
    movies.set(t, (movies.get(t) || 0) + seconds);
    for (const [key, name] of t.genres) {
      const entry = tags.get(key) || {name, seconds:0};
      entry.seconds += seconds;
      tags.set(key, entry);
    }
  }
  const [genre] = [...tags].sort((a,b) => b[1].seconds-a[1].seconds || a[0].localeCompare(b[0]));
  const [film, watched] = [...movies].filter(([t]) => !genre || t.genres.has(genre[0]))
    .sort((a,b) => b[1]-a[1] || a[0].title.localeCompare(b[0].title))[0];
  const sorted = plays.map(p => p.seconds).sort((a,b) => a-b), mid = Math.floor(sorted.length/2);
  const seconds = sorted.length%2 ? sorted[mid] : (sorted[mid-1]+sorted[mid])/2;
  return {weekday:mode(days), minute:mode(slots)*30, genre:genre?.[1].name ?? null,
    seconds, plays:plays.length, film:card(film, watched)};
}

// Give likely complete series and frequently watched titles first use of
// the finite metadata budget. Missing metadata never delays the main recap.
async function enrich(titles, metadata, deadline, allowPlex) {
  if (!metadata || Date.now() >= deadline) return;
  const queue = titles.filter(t => t.candidate || !t.year || !t.genres.size)
    .sort((a,b) => Number(b.candidate)-Number(a.candidate) || b.seconds-a.seconds).slice(0,60);
  let timer, closed = false;
  async function worker() {
    while (!closed && queue.length && Date.now() < deadline) {
      const t = queue.shift();
      try {
        const info = await metadata({...t.input, year:t.year}, {series:t.candidate, deadline, allowPlex});
        if (closed || !info) continue;
        t.year ||= release(info.year);
        if (!t.genres.size) genres(t, info.genres);
        if (t.candidate) t.series = info;
      } catch { /* Continue with playback fields and the remaining titles. */ }
    }
  }
  try {
    await Promise.race([
      Promise.all(Array.from({length:Math.min(4, queue.length)}, worker)),
      new Promise(resolve => { timer = setTimeout(resolve, Math.max(0, deadline - Date.now())); }),
    ]);
  } finally { closed = true; clearTimeout(timer); }
}

// The caller scopes and deduplicates linked histories before this additional
// owner check. Years are local calendar years, just as in buildWrapped.
export async function buildRetrospective({rows, userId, year, partial = false, register, metadata,
  deadline = Date.now()+6500}) {
  const mine = rows.filter(r => String(r.user_id) === String(userId) && namedMedia(r));
  const library = mediaLibrary(mine, register, [], true);
  const current = new Map(), exclude = exclusions(library), prior = exclusions(library);
  const runFor = seriesRuns(library), films = [];
  const from = new Date(year,0,1)/1000, until = new Date(year+1,0,1)/1000;
  for (const row of mine) {
    const item = namedMedia(row), date = when(row), watched = date.getFullYear();
    const tv = item.kind === 'shows', production = release(tv ? row.grandparent_year : row.year);
    const percent = progress(row), numbers = tv && episodeNumbers(row);
    // Watch time excludes pauses. Use a recorded stop for completion dates,
    // leaving time watched and the recap's start-year attribution untouched.
    const at = date.getTime()/1000;
    const end = tv && Number.isSafeInteger(row.stopped) && row.stopped > at && row.stopped <= Date.now()/1000
      ? row.stopped : at + secs(row);
    // Even an unfinished earlier play disqualifies a first encounter.
    // An undated play cannot safely be assumed to have happened later.
    if (watched < year || !watched) prior.add(item, production);
    if (tv ? (watched < year || !watched) && numbers?.season !== 0 : percent >= 90)
      exclude.add(item, production);
    let run, crossing = false;
    if (!partial && tv && (!watched || at < until)) {
      run = runFor(item);
      if ((!watched || at <= 0) && numbers?.season !== 0) run.uncertain = true;
      if (production && run.year && production !== run.year) run.uncertain = true;
      if (numbers?.season > 0 && numbers.episode > 0 && at > 0) {
        if (numbers.season === 1 && numbers.episode === 1) run.pilot = Math.min(run.pilot, at);
        if (percent >= 90 && end < until) {
          finish(run.finished, numbers, end);
          crossing = at < from && end >= from;
        }
      }
    }
    if (watched !== year && !crossing) continue;
    let t = current.get(item.identity);
    if (!t) {
      const input = library.describe(item);
      t = {...item, input, year:release(input.year), seconds:0, genres:new Map(), months:new Map(),
        finished:new Map(), first:Infinity, firstSeen:Infinity, run};
      current.set(item.identity, t);
    }
    // A New Year's Eve finale can finish in January. Credit its viewing
    // time only to the year it started, as in the main recap.
    if (watched !== year) continue;
    t.firstSeen = Math.min(t.firstSeen, at);
    t.year ||= production;
    t.seconds += secs(row);
    t.months.set(date.getMonth(), (t.months.get(date.getMonth()) || 0) + secs(row));
    genres(t, tv ? row.grandparent_genres ?? row.genres : row.genres);
    if (!tv && secs(row) >= 600) films.push({t, date, seconds:secs(row)});
    if (tv && numbers?.season !== 0) {
      t.first = Math.min(t.first, at);
      if (numbers?.episode > 0 && percent >= 90) finish(t.finished, numbers, end);
    }
    if (!tv && percent >= 70 && percent < 90 && (!t.stop || t.stop.percent < percent ||
        (t.stop.percent === percent && at > t.stop.at))) t.stop = {percent, at};
  }
  const titles = [...current.values()].sort((a,b) => b.seconds-a.seconds || a.title.localeCompare(b.title));
  for (const t of titles) {
    const run = t.run;
    t.longRun = !!(run && !run.uncertain && !run.considered && run.finished.size >= 2 &&
      run.finished.has('1.1') && [...run.finished.values()].some(e => e.at >= from));
    if (t.longRun) run.considered = true;
    t.candidate = t.longRun || (!partial && t.finished.size >= 2 && t.finished.has('1.1') && !exclude.has(t));
  }
  // Only a Plex member or a verified linked viewer has a numeric owner ID.
  // An unlinked Silo recap can use TMDB without searching the Plex catalog.
  await enrich(titles, metadata, deadline, /^\d+$/.test(userId));

  function card(t, seconds = t.seconds) {
    if (register && !t.artRef) t.artRef = register({...t.input, year:t.year});
    return {title:t.title, type:t.input.type, year:t.year, seconds, thumb:t.input.thumb, artRef:t.artRef};
  }
  let oldest, newest, known = 0, almost, fastest, longest, late;
  const decades = new Map();
  for (const t of titles) {
    if (t.longRun) {
      const series = completeSeries(t.series, t.run.finished);
      if (series && series.end >= from && series.end < until) {
        const start = t.run.pilot, elapsedSeconds = series.end - start;
        if (!longest || elapsedSeconds > longest.elapsedSeconds)
          longest = {t, ...series, start, elapsedSeconds};
      }
    }
    if (!t.seconds) continue;
    if (t.year) {
      known++;
      if (!oldest || t.year < oldest.year) oldest = t;
      if (!newest || t.year > newest.year) newest = t;
      const decade = Math.floor(t.year/10)*10;
      decades.set(decade, (decades.get(decade) || 0) + t.seconds);
      if (!partial && t.year <= year && !prior.has(t) && (!late || t.year < late.year ||
          (t.year === late.year && t.firstSeen < late.firstSeen))) late = t;
    }
    if (partial || (!t.stop && !t.candidate) || exclude.has(t)) continue;
    if (t.stop && (!almost || t.stop.percent > almost.stop.percent ||
        (t.stop.percent === almost.stop.percent && t.stop.at > almost.stop.at))) almost = t;
    if (!t.candidate) continue;
    const series = completeSeries(t.series, t.finished);
    if (!series || new Date(series.end*1000).getFullYear() !== year) continue;
    const elapsedSeconds = series.end - t.first;
    if (!fastest || elapsedSeconds < fastest.elapsedSeconds) fastest = {t, ...series, start:t.first, elapsedSeconds};
  }
  const [decade, seconds] = [...decades].sort((a,b) => b[1]-a[1] || a[0]-b[0])[0] || [];
  const total = titles.filter(t => t.seconds).length;
  const timeMachine = oldest ? {oldest:card(oldest), newest:card(newest), decade, seconds, known, total} : null;
  // Truncate rather than displaying 89.99% as a finished 90% play.
  const gotAway = almost ? {...card(almost), percent:Math.floor(almost.stop.percent*10)/10,
    day:dayKey(new Date(almost.stop.at*1000))} : null;
  function runCard(run) {
    if (!run) return null;
    const {t, episodes, seasons, elapsedSeconds} = run;
    const start = dayKey(new Date(run.start*1000)), end = dayKey(new Date(run.end*1000));
    return {...card(t), start, end, days:dayNum(end)-dayNum(start)+1, episodes, seasons, elapsedSeconds};
  }
  const lateBloomer = late ? {...card(late), day:dayKey(new Date(late.firstSeen*1000))} : null;
  const movieNight = partial ? null : movieProfile(films, card);

  const evolution = Array.from({length:12}, (_, i) => {
    const month = {month:i+1, seconds:0, genre:null, movie:null, show:null};
    const byGenre = new Map(), winners = {};
    for (const t of titles) {
      const seconds = t.months.get(i);
      if (!seconds) continue;
      month.seconds += seconds;
      const kind = t.input.type === 'movie' ? 'movie' : 'show';
      if (!winners[kind] || winners[kind].seconds < seconds) winners[kind] = {t, seconds};
      for (const [key, name] of t.genres) {
        const genre = byGenre.get(key) || {name, seconds:0};
        genre.seconds += seconds;
        byGenre.set(key, genre);
      }
    }
    for (const [kind, {t, seconds}] of Object.entries(winners)) month[kind] = card(t, seconds);
    month.genre = [...byGenre.values()].sort((a,b) => b.seconds-a.seconds || a.name.localeCompare(b.name))[0] || null;
    return month;
  });
  return {timeMachine, gotAway, discovery:runCard(fastest), longGoodbye:runCard(longest), lateBloomer, movieNight, evolution,
    partial:partial || titles.some(t => !t.year || !t.genres.size || (t.candidate && !t.series?.status))};
}
