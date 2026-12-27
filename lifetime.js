import { seconds, titleRows } from './sources.js';

// Personal history spans years, never a server-wide /wrapped response or
// another viewer's activity. Each upstream is cached separately.
const cacheMs = 5 * 60e3;
const deadlineMs = 15000;
const pageSize = 1000;
const maxPages = 50;
const unavailable = () => ({ rows: [], partial: true });
const sameId = (value, id) => (typeof value === 'string' || Number.isSafeInteger(value)) && String(value) === id;

// Keep only fields used to match titles, count plays and resolve metadata.
// In particular, do not cache provider user names, devices or network data.
function playback(row, source, id) {
  if (!sameId(row?.user_id, id) || !['movie', 'episode'].includes(row.media_type)) return;
  const seconds = Number(row.play_duration ?? row.duration);
  if (!Number.isFinite(seconds) || seconds <= 0) return;
  const item = { source, user_id: id, media_type: row.media_type, play_duration: seconds, duration: seconds };
  for (const key of ['title', 'grandparent_title']) {
    if (typeof row[key] === 'string') item[key] = row[key];
  }
  for (const key of ['year', 'rating_key', 'grandparent_year', 'grandparent_rating_key',
    'parent_media_index', 'media_index', 'percent_complete', 'started', 'date']) {
    if (typeof row[key] === 'string' || Number.isFinite(row[key])) item[key] = row[key];
  }
  // Tautulli can return Unix seconds as strings. Only keep numeric episode
  // stops in the personal history cache, never raw provider fields.
  if (row.media_type === 'episode') {
    const stop = typeof row.stopped === 'string' && /^\d+$/.test(row.stopped) ? Number(row.stopped) : row.stopped;
    if (Number.isSafeInteger(stop) && stop > Number(item.started || item.date) && stop <= Date.now()/1000)
      item.stopped = stop;
  }
  for (const key of ['genres', 'grandparent_genres']) {
    if (!Array.isArray(row[key])) continue;
    const names = row[key].map(v => v?.name ?? v?.tag ?? v)
      .filter(v => typeof v === 'string' && v.trim() && v.length <= 64).slice(0, 32);
    if (names.length) item[key] = names;
  }
  for (const key of ['guid', 'guids', 'grandparent_guid', 'grandparent_guids']) {
    const value = row[key];
    if (!value) continue;
    const ids = (Array.isArray(value) ? value : [value]).map(ref => ref?.id ?? ref).filter(v => typeof v === 'string');
    if (ids.length) item[key] = ids.length === 1 ? ids[0] : ids;
  }
  return item;
}

// Paginate the event list only. First/last play and totals always describe
// the whole movie or series, including repeat plays on either linked source.
export function titleHistory(rows, item, offset = 0) {
  const at = r => Number(r.started || r.date);
  const plays = titleRows(rows, item).filter(r => Number.isFinite(at(r)) && at(r) > 0)
    .sort((a,b) => at(b) - at(a));
  const end = offset + 25;
  const index = n => /^\d{1,6}$/.test(n) ? String(Number(n)).padStart(2, '0') : '';
  const items = plays.slice(offset, end).map(r => {
    const season = index(r.parent_media_index), episode = index(r.media_index);
    return {
      at:at(r), seconds:seconds(r), source:r.duplicate ? 'both' : r.source,
      code:item.type === 'tv' && season && episode ? 'S' + season + 'E' + episode : '',
      title:typeof r.title === 'string' ? r.title : '',
    };
  });
  return {
    title:item.title, type:item.type, plays:plays.length, seconds:plays.reduce((sum,r) => sum + seconds(r), 0),
    firstAt:plays.length ? at(plays.at(-1)) : null, lastAt:plays.length ? at(plays[0]) : null,
    items, nextOffset:end < plays.length ? end : null,
  };
}

async function plexHistory(tautulli, id, signal) {
  const rows = [], seen = new Set();
  let start = 0;
  for (let page = 0; page < maxPages; page++) {
    if (signal.aborted) break;
    let result;
    try {
      result = await tautulli('get_history', {
        user_id: id, start, length: pageSize, grouping: 1, include_activity: 0, include_archived: 1,
        order_column: 'started', order_dir: 'desc',
      }, signal);
    } catch { break; }
    const data = result?.data, count = Number(result?.recordsFiltered);
    if (!Array.isArray(data) || data.length > pageSize) break;
    // A server ignoring the offset must not multiply viewing times.
    let repeated = false;
    for (const row of data) {
      const item = playback(row, 'plex', id);
      if (!item) continue;
      if (row.row_id != null) {
        if (seen.has(row.row_id)) { repeated = true; continue; }
        seen.add(row.row_id);
      }
      rows.push(item);
    }
    start += data.length;
    if (result.recordsFiltered == null || !Number.isSafeInteger(count) || count < start || repeated) break;
    if (start === count) return { rows, partial: false };
    if (!data.length) break;
  }
  return { rows, partial: true };
}

async function siloHistory(silo, id, signal) {
  const result = await silo.profileHistory(id, signal);
  const rows = [];
  for (const row of result.rows) {
    const item = playback(row, 'silo', id);
    if (item) rows.push(item);
  }
  return { rows, partial: result.partial };
}

// Each provider has an independent deadline, including pagination. Abort
// network I/O first so an interrupted reader can keep earlier pages.
async function bounded(load) {
  const controller = new AbortController();
  const cutoff = setTimeout(() => controller.abort(), deadlineMs - 500);
  let stop;
  try {
    const result = await Promise.race([
      load(controller.signal),
      new Promise(resolve => { stop = setTimeout(() => resolve(unavailable()), deadlineMs); }),
    ]);
    if (!result.partial) result.checkedAt = Date.now();
    return result;
  } catch {
    return unavailable();
  } finally {
    clearTimeout(cutoff);
    clearTimeout(stop);
  }
}

export async function lifetimeHistory({ tautulli, silo, plexId, siloId, cached, refresh = false, details = false }) {
  // Never cache the combined history. A link can change while either
  // provider's per-viewer cache is still warm.
  const tasks = [];
  if (plexId != null) tasks.push(typeof plexId === 'string' && /^\d+$/.test(plexId)
    ? cached('watchpath:plex:' + plexId, cacheMs, () => bounded(signal => plexHistory(tautulli, plexId, signal)), refresh)
    : unavailable());
  if (siloId != null) tasks.push(silo && typeof siloId === 'string' && /^silo:\d+:.+$/.test(siloId)
    ? cached('watchpath:' + siloId, cacheMs, () => bounded(signal => siloHistory(silo, siloId, signal)), refresh)
    : unavailable());
  const histories = await Promise.all(tasks);
  const describe = h => ({ history:!h.partial ? 'available' : h.rows.length ? 'partial' : 'unavailable',
    historyAt:h.checkedAt });
  return {
    rows: histories.flatMap(h => h.rows.map(row => ({ ...row }))),
    partial: histories.some(h => h.partial),
    ...(details && { sources:{
      ...(plexId != null && { plex:describe(histories[0]) }),
      ...(siloId != null && { silo:describe(histories.at(-1)) }),
    } }),
  };
}
