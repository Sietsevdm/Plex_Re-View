// get() belongs to one verified viewer. Neither the catalog nor an upstream
// response can choose a server address, a profile, or an authentication header.
const pageSize = 200;
const concurrency = 6;
const maxRequests = 2000;
const maxRows = 25000;
const invalid = () => new Error('Incomplete library response');
const number = value => Number.isSafeInteger(value) && value >= 0;

function segment(value) {
  if (typeof value !== 'string' && !number(value)) throw invalid();
  if (!String(value).trim() || value === '.' || value === '..') throw invalid();
  return encodeURIComponent(value);
}

function metadata(item, tv, plex) {
  const title = typeof item.title === 'string' ? item.title : '';
  const year = Number(item.year) || undefined;
  const guids = plex
    ? [item.guid, ...(item.Guid || []).map(x => x?.id || x)].filter(id => typeof id === 'string')
    : ['imdb', 'tmdb', 'tvdb'].filter(key => item[key + '_id']).map(key => key + '://' + item[key + '_id']);
  // Silo also embeds an external ID in some content IDs, even when the
  // listing omits external fields. A bare local ID is never a TMDB ID.
  if (!plex && !guids.length) {
    const ref = /^(movie|series)-(tmdb|imdb|tvdb)-(tt\d+|\d+)$/.exec(item.content_id);
    if (ref && (ref[1] === 'series') === tv && (ref[2] === 'imdb') === ref[3].startsWith('tt'))
      guids.push(ref[2] + '://' + ref[3]);
  }
  return tv
    ? { media_type:'episode', grandparent_title:title, grandparent_year:year, grandparent_guids:guids }
    : { media_type:'movie', title, year, guids };
}

function flags(item, plex, tv) {
  const state = tv ? item.user_data : item.user_state;
  // Silo omits movie user_state without a profile. Do not interpret that
  // response as an explicit unwatched flag and erase a history completion.
  if (!plex && !tv && typeof state?.played !== 'boolean') throw invalid();
  const played = plex ? item.viewCount > 0 : state?.played === true;
  const resume = plex ? item.viewOffset : state?.position_seconds ?? item.position_seconds;
  return { played, started: played || resume > 0 || (!plex && state?.is_in_progress === true) };
}

export async function readLibrary(provider, get, seasonsFor, signal) {
  const plex = provider === 'plex';
  if (!plex && provider !== 'silo') throw new Error('Unknown library');
  const records = new Map(), shows = new Set(), jobs = [];
  let partial = false, requests = 0;

  // Use one pool for listing pages and episode reads. New catalog pages go
  // first so a long show cannot stall discovery of unrelated films.
  function schedule(path, visit, priority = false) {
    if (++requests > maxRequests || signal?.aborted) { partial = true; return; }
    const task = async () => visit(await get(path));
    if (priority) jobs.unshift(task);
    else jobs.push(task);
  }

  function add(key, row) {
    const prior = records.get(key);
    if (prior) {
      prior.played ||= row.played;
      prior.started ||= row.started;
    } else if (records.size < maxRows) records.set(key, row);
    else partial = true;
  }

  function discover(item, tv) {
    const row = metadata(item, tv, plex);
    const matches = seasonsFor(row);
    if (!matches.length) return;
    const id = segment(plex ? item.ratingKey : item.content_id);
    if (!tv) {
      add('movie/' + id, { ...row, ...flags(item, plex, false) });
      return;
    }
    if (shows.has(id)) return;
    shows.add(id);
    const wanted = new Set(matches.filter(number));

    function episode(item, season) {
      if (!number(season)) throw invalid();
      if (!wanted.has(season)) return;
      const start = plex ? item.index : item.episode_number;
      const end = (plex ? item.indexEnd : item.episode_number_end) || start;
      if (!number(start) || !start || !number(end) || end < start || end - start >= 500) throw invalid();
      const status = flags(item, plex, true);
      for (let n = start; n <= end; n++) {
        add('episode/' + id + '/' + season + '/' + n,
          { ...row, parent_media_index:season, media_index:n, ...status });
      }
    }

    if (plex) {
      plexPages('/library/metadata/' + id + '/allLeaves', e => episode(e, e.parentIndex));
    } else {
      const path = '/catalog/series/' + id + '/seasons';
      schedule(path, list => {
        if (!Array.isArray(list?.items)) throw invalid();
        const scheduled = new Set();
        for (const { season_number:season } of list.items) {
          if (!number(season)) { partial = true; continue; }
          if (!wanted.has(season) || scheduled.has(season)) continue;
          scheduled.add(season);
          // A season can be absent, an alternate cut, or contain specials.
          // Its rollup count alone cannot identify the watched episodes.
          schedule(path + '/' + season + '/episodes', page => {
            if (!Array.isArray(page?.items)) throw invalid();
            for (const e of page.items) {
              if (e.season_number != null && e.season_number !== season) { partial = true; continue; }
              try { episode(e, season); } catch { partial = true; }
            }
          });
        }
      });
    }
  }

  function plexPages(path, visit, priority = false, offset = 0, previous, knownTotal) {
    const query = new URLSearchParams({
      includeGuids:1, 'X-Plex-Container-Start':offset, 'X-Plex-Container-Size':pageSize,
    });
    schedule(path + '?' + query, data => {
      const page = data?.MediaContainer;
      const items = page?.Metadata ?? (page?.size === 0 ? [] : null);
      if (!Array.isArray(items) || items.length > pageSize ||
          (page.offset != null && page.offset !== offset)) throw invalid();
      const first = items[0]?.ratingKey;
      if (first != null && previous === first) throw invalid();
      const next = offset + items.length;
      const total = page.totalSize ?? knownTotal ?? (page.size > items.length ? page.size : null);
      if (total != null && (!number(total) || total < next || (!items.length && total > next))) throw invalid();
      if (total == null ? items.length === pageSize : next < total)
        plexPages(path, visit, priority, next, first, total);
      for (const item of items) {
        try { visit(item); } catch { partial = true; }
      }
    }, priority);
  }

  const cursors = new Set();
  function siloPages(cursor) {
    const query = new URLSearchParams({ type:'video', limit:pageSize });
    if (cursor) query.set('cursor', cursor);
    schedule('/catalog?' + query, data => {
      if (!Array.isArray(data?.items) || data.items.length > pageSize) throw invalid();
      if (data.page?.has_more) {
        const next = data.page.next_cursor;
        if (typeof next !== 'string' || !next || !data.items.length || cursors.has(next)) partial = true;
        else { cursors.add(next); siloPages(next); }
      }
      for (const item of data.items) {
        if (item?.type !== 'movie' && item?.type !== 'series') continue;
        try { discover(item, item.type === 'series'); } catch { partial = true; }
      }
    }, true);
  }

  if (plex) {
    schedule('/library/sections', data => {
      const sections = data?.MediaContainer?.Directory;
      if (!Array.isArray(sections)) throw invalid();
      for (const section of sections) {
        if (section.type !== 'movie' && section.type !== 'show') continue;
        plexPages('/library/sections/' + segment(section.key) + '/all',
          item => discover(item, section.type === 'show'), true);
      }
    });
  } else siloPages();

  // Jobs may add more jobs. Let other sections finish if any single call
  // fails and keep upstream errors (which may contain private URLs) local.
  await new Promise(resolve => {
    let active = 0;
    function pump() {
      while (active < concurrency && jobs.length && !signal?.aborted) {
        active++;
        jobs.shift()().catch(() => { partial = true; }).finally(() => { active--; pump(); });
      }
      if (!active) resolve();
    }
    pump();
  });
  return { rows:[...records.values()], partial:partial || !!signal?.aborted };
}
