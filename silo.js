// Silo v2, using an administrator account key scoped to admin:monitor:read.
// Only finalized playback attempts count. A Plex import can update a profile's
// watched state without generating a new Silo playback session.
const invalid = () => new Error('Invalid or incomplete response from Silo');
const clean = value => typeof value === 'string' ? value.trim() : '';
const nonnegative = n => Number.isFinite(n) && n >= 0;

export function siloProfileId(id, profileId) {
  if (!(typeof id === 'string' || Number.isSafeInteger(id)) || !/^\d+$/.test(id)
    || typeof profileId !== 'string') throw invalid();
  return `silo:${id}:${encodeURIComponent(profileId)}`;
}

function profile(account, person) {
  // A household can have many profiles. IDs such as "default" repeat on
  // different accounts, and neither a profile name nor a username is stable.
  const name = clean(person.profile_name);
  return {
    user_id: siloProfileId(account.user_id, person.profile_id),
    friendly_name: name && !name.includes('@') ? name : 'Silo viewer',
  };
}

// Silo's internal/contentid format embeds a movie or *series* provider ID.
// Never pass a local numeric media ID off as a Plex rating key or a TMDB ID.
function titleFields(row) {
  const id = clean(row.media_item_id);
  const item = {
    media_type: row.media_type,
    title: clean(row.media_title),
    ...(id && { rating_key: 'silo:' + id }),
  };
  const episode = row.media_type === 'episode';
  const anchor = (episode ? /^episode-(tmdb|imdb|tvdb)-(tt\d+|\d+)-(\d+)-(\d+)$/ :
    /^movie-(tmdb|imdb|tvdb)-(tt\d+|\d+)$/).exec(id);
  if (anchor && (anchor[1] === 'imdb') === anchor[2].startsWith('tt')) {
    item[episode ? 'grandparent_guid' : 'guid'] = anchor[1] + '://' + anchor[2];
    if (episode) item.grandparent_rating_key = `silo:series-${anchor[1]}-${anchor[2]}`;
  }
  if (episode) {
    item.grandparent_title = clean(row.series_title);
    item.parent_media_index = row.season_number ?? (anchor && Number(anchor[3]));
    item.media_index = row.episode_number ?? (anchor && Number(anchor[4]));
    const pad = n => String(n).padStart(2, '0');
    const label = item.parent_media_index != null && item.media_index != null
      ? 'S' + pad(item.parent_media_index) + 'E' + pad(item.media_index) : item.title;
    item.full_title = [item.grandparent_title, label].filter(Boolean).join(' - ');
  }
  return item;
}

function session(row, start, end) {
  const { user_id, friendly_name } = profile(row, row);
  // Older history only kept the end position. Like Silo Insights, cap the
  // estimate at elapsed time so a resume point does not award hours of credit.
  const position = Math.max(0, Number(row.end_position_seconds) || 0);
  const seconds = row.measured === false || row.played_seconds == null
    ? Math.min(position, Math.max(0, end - start)) : row.played_seconds;
  if (!nonnegative(seconds)) throw invalid();
  const percent = row.completed ? 100 : row.duration_seconds > 0
    ? Math.min(100, 100 * position / row.duration_seconds) : undefined;
  return {
    start, end, seconds, percent,
    boundary: row.completed ? end + (row.end_reason === 'replaced' ? 300 : 0) : 0,
    fields: {
      source: 'silo', session_id: row.session_id, user_id, friendly_name, ...titleFields(row),
      platform: clean(row.device_platform) || clean(row.client_name) || 'Unknown',
      transcode_decision: row.video_decision === 'transcode' || row.play_method === 'transcode'
        ? 'transcode' : row.play_method,
    },
  };
}

// Match Silo Insights' viewing rules within each Re-View year. Resuming the
// same item within 24h continues an incomplete play. A completed play ends
// immediately, except for a five-minute Jellyfin playback-method handoff.
function groupSessions(sessions, personal) {
  sessions.sort((a, b) => a.start - b.start || a.end - b.end || a.fields.session_id.localeCompare(b.fields.session_id));
  const current = new Map(), plays = [];
  for (const s of sessions) {
    const { user_id, rating_key } = s.fields;
    const key = JSON.stringify([user_id, rating_key]);
    let play = current.get(key);
    if (!rating_key || !play || s.start > play.end + 86400 ||
        (play.previous.boundary && play.previous.boundary <= s.start) ||
        (play.boundary > play.previous.start && play.boundary <= s.start)) {
      play = { first: s, longest: s, end: s.end, seconds: 0, boundary: 0 };
      plays.push(play);
      current.set(key, play);
    }
    play.previous = s;
    play.seconds += s.seconds;
    play.end = Math.max(play.end, s.end);
    play.boundary = Math.max(play.boundary, s.boundary);
    if (s.percent != null) play.percent = Math.max(play.percent || 0, s.percent);
    if (s.seconds > play.longest.seconds) play.longest = s;
  }
  return plays.filter(p => p.boundary || p.seconds >= 30).map(p => ({
    ...p.first.fields,
    started: Math.floor(p.first.start),
    // Keep the actual end across pauses and overnight resumes only for
    // personal episode history. Never include it in server-wide results.
    ...(personal && p.first.fields.media_type === 'episode' && p.end > p.first.start && { stopped: Math.floor(p.end) }),
    duration: Math.round(p.seconds), play_duration: Math.round(p.seconds),
    percent_complete: p.percent,
    platform: p.longest.fields.platform,
    transcode_decision: p.longest.fields.transcode_decision,
  }));
}

export function siloBase(url) {
  let base;
  try { base = new URL(url); } catch { throw new Error('Invalid SILO_URL'); }
  if (!['http:', 'https:'].includes(base.protocol) || base.username || base.password || base.search || base.hash) {
    throw new Error('Invalid SILO_URL');
  }
  return base.href.replace(/\/+$/, '').replace(/\/api\/v2(?:\/admin)?$/, '');
}

export function createSilo({ url, apiKey, fetchImpl = fetch }) {
  if (!clean(apiKey)) throw new Error('Missing SILO_API_KEY');
  const prefix = siloBase(url) + '/api/v2/admin/';
  async function get(path, params, signal = AbortSignal.timeout(30000)) {
    let r;
    try {
      r = await fetchImpl(prefix + path + '?' + new URLSearchParams(params), {
        headers: { Accept: 'application/json', Authorization: 'Bearer ' + apiKey.trim() },
        redirect: 'error', signal,
      });
    } catch { throw new Error('Could not reach Silo'); }
    if (!r.ok) {
      await r.body?.cancel().catch(() => {});
      if (r.status === 401 || r.status === 403) throw new Error('Silo requires an administrator account key with admin:monitor:read');
      throw new Error('Silo returned HTTP ' + r.status);
    }
    // Drop upstream errors, including any echoed private URL, token or body.
    try { return await r.json(); } catch { throw invalid(); }
  }

  async function users() {
    const people = new Map();
    let offset = 0;
    do {
      const page = await get('insights/people', { range: 'all', limit: 100, offset });
      if (!Array.isArray(page?.accounts) || !Number.isSafeInteger(page.total_accounts) || page.total_accounts < 0) throw invalid();
      for (const account of page.accounts) {
        if (!Array.isArray(account?.profiles)) throw invalid();
        for (const person of account.profiles) {
          const entry = profile(account, person);
          people.set(entry.user_id, entry);
        }
      }
      offset += page.accounts.length;
      if (offset >= page.total_accounts) return [...people.values()];
      if (!page.accounts.length || offset > 10000) throw invalid();
    } while (true);
  }

  async function history(year) {
    const from = new Date(year, 0, 1), to = new Date(year + 1, 0, 1);
    const params = { started_after: from.toISOString(), started_before: to.toISOString() };
    const { rows } = await playback(params, { from, to });
    return rows;
  }

  // The profile ID alone isn't unique. Send both constraints on every page
  // and verify both again before accepting a session, even on older servers.
  async function profileHistory(id, signal) {
    const match = /^silo:(\d+):(.+)$/.exec(id);
    if (!match) throw invalid();
    const user_id = match[1], profile_id = decodeURIComponent(match[2]);
    if (profile_id === '.' || profile_id === '..' || siloProfileId(user_id, profile_id) !== id) throw invalid();
    return playback({ user_id, profile_id }, { signal });
  }

  async function playback(filters, { from = -Infinity, to = Infinity, signal }) {
    const params = { limit: 200, ...filters };
    const sessions = new Map(), cursors = new Set();
    let partial = false;
    try {
      do {
        signal?.throwIfAborted();
        const result = await get('playback-history', params, signal);
        if (!Array.isArray(result?.items) || typeof result.page?.has_more !== 'boolean') throw invalid();
        if (filters.user_id && result.items.length > params.limit) throw invalid();
        for (const row of result.items) {
          if (filters.user_id && (String(row?.user_id) !== filters.user_id || row?.profile_id !== filters.profile_id)) continue;
          if (!clean(row?.session_id)) throw invalid();
          const start = Date.parse(row.started_at), end = Date.parse(row.ended_at);
          if (!Number.isFinite(start) || !Number.isFinite(end)) throw invalid();
          if (start < from || start >= to || !['movie', 'episode'].includes(row.media_type)) continue;
          sessions.set(row.session_id, session(row, start / 1000, end / 1000));
        }
        if (!result.page.has_more) break;
        const cursor = result.page.next_cursor;
        if (!clean(cursor) || cursors.has(cursor) || !result.items.length) throw invalid();
        cursors.add(cursor);
        if (filters.user_id && cursors.size >= 250) throw invalid();
        params.cursor = cursor;
      } while (true);
    } catch (error) {
      // Only Watchpath can show partial progress. The yearly recap still
      // requires a complete response for the server totals and rankings.
      if (!filters.user_id) throw error;
      partial = true;
    }
    return { rows: groupSessions([...sessions.values()], !!filters.user_id), partial };
  }

  // Silo archives UTC days. Prefer estimated playback egress (including proxy
  // downloads Silo cannot distinguish), with a labelled all-traffic fallback.
  async function bandwidth(year) {
    const data = await get('insights/bandwidth', {
      range: 'custom', from_date: year + '-01-01', to_date: year + '-12-31', tz: 'UTC',
    });
    const playbackOnly = nonnegative(data?.summary?.playback_egress_bytes);
    const bytes = playbackOnly ? data.summary.playback_egress_bytes : data?.summary?.total_egress_bytes;
    if (!nonnegative(bytes) || !Array.isArray(data.points)) return null;
    if (!bytes && !data.points.length) return null;
    const months = Array(12).fill(0);
    for (const point of data.points) {
      const n = playbackOnly ? point.playback_egress_bytes : point.egress_bytes;
      const date = /^(\d{4})-(0[1-9]|1[0-2])-\d\d$/.exec(point.date);
      if (!date || Number(date[1]) !== year || !nonnegative(n)) return null;
      months[Number(date[2]) - 1] += n;
    }
    return { year, bytes, months, playbackOnly };
  }
  return { users, history, profileHistory, bandwidth };
}
