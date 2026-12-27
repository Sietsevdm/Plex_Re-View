// Turns a year of normalized playback history into a viewer's Re-View.
const secs = r => Number(r.play_duration ?? r.duration) || 0;
export const emptySplit = () => ({ plex: 0, silo: 0, plexPlays: 0, siloPlays: 0, duplicates: 0 });
function addSource(split, row) {
  split[row.source] += secs(row);
  split[row.source + 'Plays']++;
  if (row.duplicate) split.duplicates++;
  return split;
}
const breakdown = rows => ['plex', 'silo'].includes(rows[0]?.source) ? { split: rows.reduce(addSource, emptySplit()) } : {};
const when = r => new Date((r.started || r.date) * 1000);
const pad = n => String(n).padStart(2, '0');
const dayKey = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const dayNum = k => { const [y, m, d] = k.split('-').map(Number); return Date.UTC(y, m - 1, d) / 864e5; };
const sum = rows => rows.reduce((s, r) => s + secs(r), 0);

const plexThumbPath = /^\/library\/metadata\/(\d+)\/thumb(?:\/(\d+))?$/;
export const plexArtPath = /^\/library\/metadata\/(\d+)\/art(?:\/(\d+))?$/;
// Keep the public key unchanged, but never mix a title with a numeric ID, a
// series with a movie, or two known release years when a rating key is absent.
function titleInfo(kind, ratingKey, title, year) {
  const identity = (ratingKey || ratingKey === 0)
    ? `${kind}:id:${ratingKey}` : `${kind}:title:${year || ''}:${title}`;
  return { kind, identity, key: ratingKey || title, title };
}
const grand = r => titleInfo('shows', r.grandparent_rating_key, r.grandparent_title, r.grandparent_year);
const movie = r => ({ ...titleInfo('movies', r.rating_key, r.title, r.year), year: r.year });
const media = r => r.media_type === 'episode' ? grand(r) : r.media_type === 'movie' ? movie(r) : null;

function newest(current, candidate, id) {
  if (!candidate || candidate[1] !== id) return current;
  return !current || Number(candidate[2]) > Number(current[2] || 0) ? candidate : current;
}

// Different plays can expose different providers for the same Plex item.
// Only legacy episode paths embed the series ID before the season/episode.
const legacySeries = /^(com\.plexapp\.agents\.(?:thetvdb|themoviedb):\/\/\d+)\/\d+\/\d+(?:\?|$)/i;
function collectGuids(image, values, fromEpisode = false) {
  if (!values) return;
  for (const value of Array.isArray(values) ? values : [values]) {
    const raw = typeof value === 'string' ? value : value?.id;
    if (typeof raw !== 'string') continue;
    const guid = fromEpisode ? legacySeries.exec(raw.trim())?.[1] : raw.trim();
    if (!guid || /^plex:\/\//i.test(guid)) continue;
    (image.guids ??= new Set()).add(guid);
  }
}

// History rows for the same title can have different artwork versions or no artwork.
// Resolve them once so the rankings, bookends, twin and backdrops use the same images.
function mediaLibrary(rows, register) {
  const library = new Map();
  for (const r of rows) {
    const item = media(r);
    if (!item?.key) continue;
    const { kind, identity, title } = item;
    const show = kind === 'shows';
    const image = library.get(identity) || {};
    image.title ||= title;
    image.year ||= (show ? r.grandparent_year : r.year) || null;
    if (register) {
      if (show) {
        collectGuids(image, r.grandparent_guids);
        collectGuids(image, r.grandparent_guid);
      }
      collectGuids(image, r.guids, show);
      collectGuids(image, r.guid, show);
    }
    const ratingKey = show ? r.grandparent_rating_key : r.rating_key;
    const thumb = plexThumbPath.exec(show ? r.grandparent_thumb : r.thumb);
    const art = plexArtPath.exec(show ? r.grandparent_art : r.art);
    // The grouping key can be a title like "1917". Only use IDs from Plex metadata.
    if (!image.id) {
      const id = /^\d+$/.test(ratingKey) ? String(ratingKey) : null;
      image.id = [id, thumb?.[1], art?.[1]].find(key => key &&
        (!show || (key !== String(r.rating_key) && key !== String(r.parent_rating_key))));
    }
    image.thumb = newest(image.thumb, thumb, image.id);
    image.art = newest(image.art, art, image.id);
    if (show) {
      // Tautulli usually returns a season poster. Only use it as show art if the ID
      // matches, or as the last available poster when the show itself has no ID.
      const poster = plexThumbPath.exec(r.thumb);
      image.thumb = newest(image.thumb, poster, image.id);
      image.art = newest(image.art, plexArtPath.exec(r.art), image.id);
      image.fallback ||= poster?.[0];
    }
    library.set(identity, image);
  }
  // Only register titles that make it onto the page. Repeated appearances share one reference.
  function lookup(item) {
    const image = library.get(item?.identity);
    if (!image) return { thumb: null, art: null };
    if (image.resolved) return image.resolved;
    const { id, title, year } = image;
    const thumb = image.thumb?.[0] || (id ? `/library/metadata/${id}/thumb` : image.fallback || null);
    const art = image.art?.[0] || (id ? `/library/metadata/${id}/art` : null);
    const resolved = { thumb, art };
    if (register && title) {
      const type = item.kind === 'shows' ? 'tv' : 'movie';
      const guids = image.guids ? [...image.guids] : [];
      const guid = guids.length > 1 ? guids : guids[0] ?? null;
      resolved.artRef = register({ type, title, year, thumb, art, guid });
    }
    image.resolved = resolved;
    return resolved;
  }
  function poster(item) {
    const { art, ...fields } = lookup(item);
    return fields;
  }
  function withPoster(item) {
    const { kind, identity, ...fields } = item;
    return { ...fields, ...poster(item) };
  }
  function backdropFor(favorite) {
    if (!(favorite?.seconds > 0)) return null;
    const { kind, title, seconds } = favorite;
    return { kind, title, seconds, ...lookup(favorite) };
  }
  return { poster, withPoster, backdropFor };
}

function top(rows, keyFn, n = 5) {
  const m = new Map();
  for (const r of rows) {
    const k = keyFn(r);
    if (!k?.key) continue;
    const key = k.identity || k.key;
    const e = m.get(key) || { ...k, seconds: 0, plays: 0, viewers: new Set() };
    e.seconds += secs(r);
    e.plays++;
    if (r.source === 'plex' || r.source === 'silo') addSource(e.split ??= emptySplit(), r);
    e.viewers.add(String(r.user_id));
    m.set(key, e);
  }
  return [...m.values()].sort((a, b) => b.seconds - a.seconds).slice(0, n).map(e => ({ ...e, viewers: e.viewers.size }));
}

const inYear = (rows, year) => rows.filter(r => when(r).getFullYear() === year);
const isTranscode = r => r.transcode_decision === 'transcode';

// The other viewer whose watch time overlaps most with yours: per shared title, the smaller of
// both people's share of their own watch time, summed (1 = identical taste, 0 = nothing in common).
function tasteTwin(rows, userId, byId, withPoster) {
  const profiles = new Map();
  for (const r of rows) {
    const k = media(r);
    if (!k?.key) continue;
    const id = String(r.user_id);
    const p = profiles.get(id) || { total: 0, titles: new Map(), name: r.friendly_name || r.user };
    const t = p.titles.get(k.identity) || { ...k, seconds: 0 };
    t.seconds += secs(r);
    p.total += secs(r);
    p.titles.set(k.identity, t);
    profiles.set(id, p);
  }
  const me = profiles.get(String(userId));
  if (!me?.total) return null;
  let best = null;
  for (const [id, p] of profiles) {
    if (id === String(userId) || !p.total) continue;
    let score = 0;
    const shared = [];
    for (const [key, t] of me.titles) {
      const o = p.titles.get(key);
      if (!o) continue;
      score += Math.min(t.seconds / me.total, o.seconds / p.total);
      shared.push(t);
    }
    if (score > 0 && (!best || score > best.score)) best = { id, score, shared, name: p.name };
  }
  if (!best) return null;
  const u = byId.get(best.id) || {};
  const shared = best.shared.sort((a, b) => b.seconds - a.seconds).slice(0, 3).map(withPoster);
  return {
    name: u.friendly_name || u.username || best.name,
    thumb: u.user_thumb || u.thumb,
    match: Math.round(best.score * 100),
    shared: shared.map(t => t.title),
    sharedThumbs: shared.map(t => t.thumb || null),
    ...(shared.some(t => 'artRef' in t) && { sharedRefs: shared.map(t => t.artRef ?? null) }),
  };
}

export function buildLeaderboard(allRows, year, users = [], register) {
  const rows = inYear(allRows, year);
  const { withPoster } = mediaLibrary(rows, register);
  const byId = new Map(users.map(u => [String(u.user_id), u]));
  const months = Array(12).fill(0);
  for (const r of rows) months[when(r).getMonth()] += secs(r);
  const viewers = top(rows, r => ({ key: String(r.user_id) }), Infinity).map(v => {
    const mine = rows.filter(r => String(r.user_id) === v.key);
    const u = byId.get(v.key) || {};
    return {
      id: v.key,
      name: u.friendly_name || u.username || mine[0].friendly_name || mine[0].user,
      thumb: u.user_thumb || u.thumb,
      seconds: v.seconds,
      plays: v.plays,
      ...(v.split && { split: v.split }),
      topShow: top(mine.filter(r => r.media_type === 'episode'), grand, 1)[0]?.title,
      topMovie: top(mine.filter(r => r.media_type === 'movie'), movie, 1)[0]?.title,
      transcodes: mine.filter(isTranscode).length,
    };
  });
  return {
    year,
    seconds: sum(rows),
    plays: rows.length,
    ...breakdown(rows),
    months,
    viewers,
    shows: top(rows.filter(r => r.media_type === 'episode'), grand, 25).map(withPoster),
    movies: top(rows.filter(r => r.media_type === 'movie'), movie, 25).map(withPoster),
    platforms: top(rows, r => ({ key: r.platform, title: r.platform }), 5),
  };
}

// Count the part of a play that falls between midnight and 05:00 in the
// server timezone. Split at local midnight so late-evening starts count too.
function afterMidnight(row) {
  const start = when(row).getTime(), end = start + secs(row) * 1000;
  if (!Number.isFinite(end) || end <= start) return 0;
  const day = new Date(start);
  day.setHours(0, 0, 0, 0);
  let total = 0;
  // Bound malformed upstream durations. A normal play touches at most two dates.
  for (let i=0; i<8 && day.getTime()<end; i++) {
    const stop = new Date(day);
    stop.setHours(5);
    total += Math.max(0, Math.min(end, stop.getTime()) - Math.max(start, day.getTime()));
    day.setDate(day.getDate() + 1);
  }
  return total / 1000;
}

function progress(row) {
  const raw = row.percent_complete;
  if (typeof raw !== 'number' && !(typeof raw === 'string' && raw.trim())) return NaN;
  const value = Number(raw);
  return value >= 0 && value <= 100 ? value : NaN;
}
function namedMedia(row) {
  const item = media(row);
  return typeof item?.title === 'string' && item.title.trim() && secs(row) > 0 ? item : null;
}

// Use completions, not the number of presses of Play. A resumed film can
// come back from the grave without counting as a second complete viewing.
function highlights(sorted, poster) {
  const calendar = Array.from({length:12}, () => []);
  const totals = new Map(), returning = new Map(), recovered = [];
  // Only movie and episode plays with a known, positive duration belong in
  // the fingerprint. Keep the denominators so unknown progress stays unknown.
  const fingerprint = {seconds:0, bingeSeconds:0, lateSeconds:0, repeatFinishes:0,
    identifiedFinishes:0, titles:0, identifiedPlays:0, finishes:0, knownProgress:0};
  const videoDays = new Map(), titles = new Set(), hours = new Set(), filmsToday = new Set();
  let today, tripleBill = false, loop = false, encore = false;
  let nightSeconds = 0, directPlays = 0;
  for (const row of sorted) {
    const date = when(row), late = afterMidnight(row), seconds = secs(row);
    calendar[date.getMonth()].push(row);
    nightSeconds += late;
    if (/^direct[ _-]?play$/i.test(row.transcode_decision)) directPlays++;
    const episode = row.media_type === 'episode';
    if ((!episode && row.media_type !== 'movie') || !Number.isFinite(seconds) || seconds <= 0) continue;
    const day = dayKey(date), percent = progress(row);
    if (day !== today) {
      today = day;
      filmsToday.clear();
    }
    videoDays.set(day,(videoDays.get(day)||0)+seconds);
    hours.add(date.getHours());
    fingerprint.seconds += seconds;
    fingerprint.lateSeconds += late;
    const item = namedMedia(row);
    if (item?.key) {
      titles.add(item.identity);
      fingerprint.identifiedPlays++;
    }
    if (!Number.isFinite(percent)) continue;
    fingerprint.knownProgress++;
    if (percent >= 90) fingerprint.finishes++;
    if (!item?.key) continue;
    const { parent_media_index: season, media_index: number } = row;
    if (episode && (season == null || number == null || !/^\d+$/.test(season) || !/^\d+$/.test(number))) continue;
    const code = episode ? `S${pad(Number(season))}E${pad(Number(number))}` : '';
    const key = JSON.stringify([item.identity, code]);
    const record = totals.get(key) || { item, code, completions:0, finishDays:0 };
    totals.set(key, record);
    if (!episode && percent < 50) record.stopped ??= date.getTime();
    if (percent < 90) continue;
    fingerprint.identifiedFinishes++;
    if (record.completions) fingerprint.repeatFinishes++;
    if (record.lastDay !== day) {
      record.lastDay = day;
      record.finishDays++;
      if (episode) loop ||= record.finishDays >= 3;
      else {
        filmsToday.add(item.identity);
        tripleBill ||= filmsToday.size >= 3;
        encore ||= !!record.recovered;
      }
    }
    if (record.stopped < date.getTime() && !record.recovered) {
      recovered.push(item);
      record.recovered = true;
    }
    if (++record.completions > 1 && episode) {
      const show = returning.get(item.identity) || { item, repeats:0, episodes:0 };
      show.repeats++;
      if (record.completions === 2) show.episodes++;
      returning.set(item.identity, show);
    }
  }
  fingerprint.titles = titles.size;
  for (const seconds of videoDays.values()) {
    if (seconds >= 3 * 3600) fingerprint.bingeSeconds += seconds;
  }
  const comfort = [...returning.values()].sort((a,b) => b.repeats-a.repeats)[0];
  const card = item => ({title:item.title,...poster(item)});
  // Locked names and conditions never travel with a recap or the client bundle.
  const secrets = [];
  if (tripleBill) secrets.push({id:6, name:'Triple Bill', rule:'Finish three different movies on the same day.'});
  if (loop) secrets.push({id:7, name:'Déjà View', rule:'Finish the same episode on three different days.'});
  if (encore) secrets.push({id:8, name:'Undead Encore', rule:'Stop a movie before halfway, come back to finish it, then finish it again on a later day.'});
  if (hours.size === 24) secrets.push({id:9, name:'Around the Clock', rule:'Start a movie or episode in every hour of the day over the course of the year.'});
  return {
    nightSeconds, directPlays,
    ...(fingerprint.seconds ? {fingerprint} : {}),
    ...(secrets.length ? {secrets} : {}),
    calendar: calendar.map(rows => {
      const best = top(rows, namedMedia, 1)[0];
      return {
        pick: best && best.seconds > 0 ? {...card(best), seconds:best.seconds} : null,
        plex:sum(rows.filter(r=>r.source==='plex')), silo:sum(rows.filter(r=>r.source==='silo')),
      };
    }),
    rescued: {count:recovered.length, titles:recovered.slice(0,3).map(card)},
    comfort: comfort ? {...card(comfort.item), repeats:comfort.repeats, episodes:comfort.episodes} : null,
    rewatches:[...totals.values()].filter(r=>r.completions>1)
      .sort((a,b)=>b.completions-a.completions).slice(0,3)
      .map(r=>({...card(r.item), code:r.code, completions:r.completions})),
  };
}

export function buildWrapped(allRows, userId, year, users = [], register, twinAllowed = () => true) {
  const rows = inYear(allRows, year);
  const mine = rows.filter(r => String(r.user_id) === String(userId));

  const perUser = new Map();
  for (const r of rows) perUser.set(String(r.user_id), (perUser.get(String(r.user_id)) || 0) + secs(r));
  const ranking = [...perUser.entries()].sort((a, b) => b[1] - a[1]);

  const hours = Array(24).fill(0), weekdays = Array(7).fill(0), months = Array(12).fill(0);
  const days = new Map();
  for (const r of mine) {
    const d = when(r), s = secs(r);
    hours[d.getHours()] += s;
    weekdays[d.getDay()] += s;
    months[d.getMonth()] += s;
    days.set(dayKey(d), (days.get(dayKey(d)) || 0) + s);
  }

  let streak = 0, run = 0, prev = null, streakEnd = null;
  for (const k of [...days.keys()].sort()) {
    const n = dayNum(k);
    run = prev !== null && n - prev === 1 ? run + 1 : 1;
    if (run > streak) { streak = run; streakEnd = k; }
    prev = n;
  }

  const [bingeDay, bingeSeconds] = [...days.entries()].sort((a, b) => b[1] - a[1])[0] || [];
  const bingeRows = mine.filter(r => dayKey(when(r)) === bingeDay);
  const episodes = mine.filter(r => r.media_type === 'episode');
  const movies = mine.filter(r => r.media_type === 'movie');
  const { poster, withPoster, backdropFor } = mediaLibrary(mine, register);
  const topShows = top(episodes, grand), topMovies = top(movies, movie);
  // A stable sort keeps movies first on a tie. Preserve the single-image field for older clients.
  const backdrops = [backdropFor(topMovies[0]), backdropFor(topShows[0])]
    .filter(Boolean).sort((a, b) => b.seconds - a.seconds);
  const first = backdrops[0];
  const backdrop = first ? { title: first.title, seconds: first.seconds, art: first.art } : null;
  const sorted = [...mine].sort((a, b) => when(a) - when(b));
  const label = r => r && { title: r.full_title || r.title, at: r.started || r.date, ...poster(media(r)) };
  // Rank only the selected day's plays, combining episodes under their series.
  const bingeTop = top(bingeRows, namedMedia, 3);

  return {
    year,
    totalSeconds: sum(mine),
    plays: mine.length,
    ...breakdown(mine),
    shows: { plays: episodes.length, seconds: sum(episodes), count: new Set(episodes.map(r => grand(r).identity)).size, top: topShows.map(withPoster) },
    movies: { plays: movies.length, seconds: sum(movies), top: topMovies.map(withPoster) },
    backdrop, backdrops,
    hours, weekdays, months,
    activeDays: days.size,
    streak, streakEnd,
    binge: bingeDay && {
      day: bingeDay, seconds: bingeSeconds,
      top: bingeTop[0] && withPoster(bingeTop[0]),
      titles: bingeTop.map(item => ({ title: item.title, seconds: item.seconds, ...poster(item) })),
    },
    platforms: top(mine, r => ({ key: r.platform, title: r.platform }), 3),
    highlights: highlights(sorted, poster),
    abandoned: movies.filter(r => progress(r) < 50).length,
    transcodes: mine.filter(isTranscode).length,
    twin: twinAllowed(String(userId)) ? tasteTwin(rows.filter(r=>twinAllowed(String(r.user_id))), userId,
      new Map(users.map(u => [String(u.user_id), u])), withPoster) : null,
    first: label(sorted[0]),
    last: label(sorted.at(-1)),
    server: { rank: ranking.findIndex(([id]) => id === String(userId)) + 1, users: ranking.length, seconds: sum(rows) },
  };
}

// Plex bandwidth buckets ({ at: unix seconds, bytes, lan }) -> remote-only totals per year, newest year first.
// Local network (lan) traffic is ignored on purpose: only data that actually left the house counts.
export function bandwidthByYear(stats) {
  stats = stats.filter(s => !s.lan);
  const years = new Map();
  for (const s of stats) {
    const date = new Date(s.at * 1000), year = date.getFullYear();
    const e = years.get(year) || { year, bytes: 0, months: Array(12).fill(0) };
    const bytes = Number(s.bytes) || 0;
    e.bytes += bytes;
    e.months[date.getMonth()] += bytes;
    years.set(year, e);
  }
  const list = [...years.values()].sort((a, b) => b.year - a.year);
  return {
    years: list,
    bytes: list.reduce((t, y) => t + y.bytes, 0),
    since: stats.length ? Math.min(...stats.map(s => s.at)) : null,
  };
}
