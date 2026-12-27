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

function contentGuid(item, tv) {
  const ref = /^(movie|series)-(tmdb|imdb|tvdb)-(tt\d+|\d+)$/.exec(item.content_id);
  if (ref && (ref[1] === 'series') === tv && (ref[2] === 'imdb') === ref[3].startsWith('tt'))
    return ref[2] + '://' + ref[3];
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
    const ref = contentGuid(item, tv);
    if (ref) guids.push(ref);
  }
  return tv
    ? { media_type:'episode', grandparent_title:title, grandparent_year:year, grandparent_guids:guids }
    : { media_type:'movie', title, year, guids };
}

function flags(item, plex, tv) {
  const state = tv ? item.user_data : item.user_state;
  // Silo omits movie user_state without a profile. Do not interpret that
  // response as an explicit unwatched flag and erase a history completion.
  if (!plex && (!tv || state != null) && typeof state?.played !== 'boolean') throw invalid();
  const played = plex ? item.viewCount > 0 : state?.played === true;
  const resume = plex ? item.viewOffset : state?.position_seconds ?? item.position_seconds;
  return { played, started: played || resume > 0 || (!plex && state?.is_in_progress === true) };
}

// Catalog-level evidence is enough to exclude a recommendation. It cannot
// establish which episodes were finished, or even that an entire film was.
const positive = value => (typeof value === 'number' || typeof value === 'string') &&
  Number.isFinite(Number(value)) && Number(value) > 0;
function seenInListing(item, plex, tv) {
  if (plex) return positive(item.viewCount) || positive(item.viewOffset) || (tv && positive(item.viewedLeafCount));
  return positive(item.position_seconds) || [item.user_state, item.user_data].some(state =>
    state?.played === true || state?.is_in_progress === true || positive(state?.position_seconds));
}

export async function readLibrary(provider, get, seasonsFor, signal) {
  const plex = provider === 'plex';
  if (!plex && provider !== 'silo') throw new Error('Unknown library');
  const records = new Map(), shows = new Set(), jobs = [], seenTitles = new Map();
  let partial = false, requests = 0, seenPartial = false;

  function remember(row, item, tv) {
    if (seenPartial) return;
    const field = tv ? 'grandparent_guids' : 'guids';
    const guids = row[field].map(id => id.split('?')[0]).filter(id =>
      /^(?:com\.plexapp\.agents\.)?(?:themoviedb|thetvdb|tmdb|tvdb|imdb|plex):\/\/[\w/-]+$/i.test(id));
    // Keep an embedded TMDB ID even when the listing provides only IMDb.
    const ref = !plex && contentGuid(item, tv);
    if (ref && !guids.some(id => id.split(':')[0] === ref.split(':')[0])) guids.push(ref);
    if (!guids.length && !(row.title || row.grandparent_title)?.trim()) return;
    const identity = { ...row, [field]:guids };
    const key = JSON.stringify(identity);
    if (seenTitles.has(key)) return;
    if (seenTitles.size >= maxRows) { seenPartial = true; return; }
    seenTitles.set(key, identity);
  }

  // Use one pool for listing pages and episode reads. New catalog pages go
  // first so a long show cannot stall discovery of unrelated films.
  function schedule(path, visit, priority = false, unsupported) {
    if (++requests > maxRequests || signal?.aborted) { partial = true; return; }
    const task = async () => {
      try { visit(await get(path)); }
      catch (error) {
        if (unsupported && [400, 422].includes(error.code)) return unsupported();
        throw error;
      }
    };
    if (priority) jobs.unshift(task);
    else jobs.push(task);
  }

  function add(key, row) {
    const prior = records.get(key);
    if (prior) {
      prior.played ||= row.played;
      prior.started ||= row.started;
      return prior;
    }
    if (records.size >= maxRows) throw invalid();
    records.set(key, row);
    return row;
  }

  // Only a fully traversed series (Plex) or season (Silo) can establish
  // which episodes actually exist, independent of other libraries or pages.
  function complete(rows) {
    for (const row of rows) row.seasonComplete = true;
  }

  function discover(item, tv) {
    const row = metadata(item, tv, plex);
    // Include non-franchise titles, without scheduling any extra reads.
    let started = seenInListing(item, plex, tv);
    if (started) remember(row, item, tv);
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
    const show = item;

    function episode(item, season, rows) {
      if (!number(season)) throw invalid();
      // Plex's existing allLeaves request may supply evidence from a season
      // outside the franchise. Never schedule a season just for this check.
      if (!started && seenInListing(item, plex, false)) { remember(row, show, true); started = true; }
      if (!wanted.has(season)) return;
      const start = plex ? item.index : item.episode_number;
      const end = (plex ? item.indexEnd : item.episode_number_end) || start;
      if (!number(start) || !start || !number(end) || end < start || end - start >= 500) throw invalid();
      const status = flags(item, plex, true);
      for (let n = start; n <= end; n++) {
        const key = 'episode/' + id + '/' + season + '/' + n;
        rows.add(add(key, { ...row, parent_media_index:season, media_index:n, ...status }));
      }
    }

    if (plex) {
      const rows = new Set();
      plexPages('/library/metadata/' + id + '/allLeaves', e => episode(e, e.parentIndex, rows), () => complete(rows));
    } else {
      const path = '/catalog/series/' + id + '/seasons';
      schedule(path, list => {
        if (!Array.isArray(list?.items)) throw invalid();
        if (list.page?.has_more) partial = true;
        const scheduled = new Set();
        for (const { season_number:season } of list.items) {
          if (!number(season)) { partial = true; continue; }
          if (!wanted.has(season) || scheduled.has(season)) continue;
          scheduled.add(season);
          // A season can be absent, an alternate cut, or contain specials.
          // Its rollup count alone cannot identify the watched episodes.
          schedule(path + '/' + season + '/episodes', page => {
            if (!Array.isArray(page?.items)) throw invalid();
            const rows = new Set();
            let valid = !page.page?.has_more;
            for (const e of page.items) {
              if (e?.season_number != null && e.season_number !== season) { valid = false; continue; }
              try { episode(e, season, rows); } catch { valid = false; }
            }
            if (valid) complete(rows);
            else partial = true;
          });
        }
      });
    }
  }

  function plexPages(path, visit, finish) {
    let valid = true, offset = 0, previous, total;
    function nextPage() {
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
        previous = first;
        offset += items.length;
        if (total != null && page.totalSize != null && total !== page.totalSize) throw invalid();
        total ??= page.totalSize ?? (page.size > items.length ? page.size : null);
        if (total != null && (!number(total) || total < offset || (!items.length && total > offset))) throw invalid();
        for (const item of items) {
          try { visit(item); } catch { partial = true; valid = false; }
        }
        if (total == null ? items.length === pageSize : offset < total) nextPage();
        else if (valid) finish?.();
      }, !finish);
    }
    nextPage();
  }

  // Start series immediately: on large libraries a single mixed cursor can
  // spend the whole deadline paging through movies. Older servers may reject
  // or ignore a scope, in which case switch once to the mixed listing.
  let mixed = false;
  function useMixed() {
    if (mixed) return;
    mixed = true;
    siloPages('video');
  }
  function siloPages(type, cursor, seen = new Set()) {
    const query = new URLSearchParams({ type, limit:pageSize });
    if (cursor) query.set('cursor', cursor);
    schedule('/catalog?' + query, data => {
      if (mixed && type !== 'video') return;
      if (!Array.isArray(data?.items) || data.items.length > pageSize) throw invalid();
      if (type !== 'video' && data.items.some(item => item?.type !== type)) return useMixed();
      if (data.page?.has_more) {
        const next = data.page.next_cursor;
        if (typeof next !== 'string' || !next || !data.items.length || seen.has(next)) partial = true;
        else { seen.add(next); siloPages(type, next, seen); }
      }
      for (const item of data.items) {
        if (item?.type !== 'movie' && item?.type !== 'series') continue;
        try { discover(item, item.type === 'series'); } catch { partial = true; }
      }
    }, true, type === 'video' ? undefined : useMixed);
  }

  if (plex) {
    schedule('/library/sections', data => {
      const sections = data?.MediaContainer?.Directory;
      if (!Array.isArray(sections)) throw invalid();
      for (const section of sections) {
        if (section.type !== 'movie' && section.type !== 'show') continue;
        plexPages('/library/sections/' + segment(section.key) + '/all',
          item => discover(item, section.type === 'show'));
      }
    });
  } else {
    siloPages('movie');
    siloPages('series');
  }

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
  return { rows:[...records.values()], partial:partial || !!signal?.aborted,
    ...(seenTitles.size && { seen:[...seenTitles.values()] }), ...(seenPartial && { seenPartial }) };
}
