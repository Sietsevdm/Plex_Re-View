// The URL contains only a franchise ID. Progress and sign-in stay in each app.
window.ReViewWatchpath = (guide, {esc, icon, cover}) => {
  if (!guide || !/^https?:\/\//i.test(guide.url)) return '';
  const {url, year, suggestions = [], sources = {}} = guide;
  const unfinished = (guide.unfinished || []).filter(p=>p.verified);
  const unconfirmed = guide.unconfirmed || (guide.unfinished || []).filter(p=>!p.verified);
  const link = (className, fragment, children) =>
    `<a class="${className}" href="${esc(url)}#${esc(fragment)}" target="_blank" rel="noopener noreferrer">${children}${icon('external')}</a>`;
  function progress(p) {
    return `<div class="wp-card">${cover(p.poster)}${link('wp-open','watch/' + p.id, `
      <span class="stretch">
        <strong>${esc(p.name)}</strong>
        <small>${p.finished} of ${p.total} entries ${p.unknown?.length||!p.verified?'confirmed':'finished'}</small>
        <progress value="${p.finished}" max="${p.total}" aria-label="${esc(p.name)} progress"></progress>
        <span class="wp-detail">${p.verified ? 'Up next' : 'Couldn’t verify'} · ${esc(p.gap)}</span>
        ${p.unknown?.length>1&&!p.verified?`<small>+ ${p.unknown.length-1} more to verify</small>`:''}
      </span>`)}</div>`;
  }
  function adventure(p, i) {
    return link('wp-card wp-pick','watch/' + p.id, `<span aria-hidden="true" class="wp-number">0${i+1}</span>
      <span class="stretch">
        <small>${esc(p.reason)}</small>
        <strong>${esc(p.name)}</strong>
        <span class="wp-detail">Start with ${esc(p.first)}</span>
      </span>`);
  }
  const grid = (cards, tile) => `<div class="wp-grid">${cards.map(tile).join('')}</div>`;
  const label = key => key === 'plex' ? 'Plex' : 'Silo';
  const names = state => Object.keys(sources).filter(k => sources[k]===state).map(label).join(' + ');
  const direct = names('library');
  const incomplete = names('partial');
  const fallback = names('history');
  const unavailable = names('unavailable');
  const secondary = guide.provider === 'plex' ? 'silo' : 'plex';
  const needsAccess = source => ['signin','server','discovery'].includes(sources[source]);
  const plex = guide.provider==='plex' && needsAccess('plex');
  const reconnect = needsAccess(secondary);
  const details = [];
  if (direct) {
    const checked = new Date(guide.checkedAt);
    const time = checked.toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'});
    const date = checked.toDateString()===new Date().toDateString() ? '' :
      checked.toLocaleDateString('en-GB',{day:'numeric',month:'short'})+' ';
    details.push(`Watched status from ${direct} · Checked ${date}at ${time}.`);
  }
  if (incomplete) details.push(`Some ${incomplete} titles couldn’t be checked. Playback history fills in where possible.`);
  if (fallback) details.push(`Using playback history for ${fallback}.`);
  if (unavailable) details.push(`${unavailable} library unavailable. Using playback history for now.`);
  if (sources.plex==='discovery') details.push('Plex server lookup failed. Reconnect Plex to try again.');
  if (sources.plex==='server') details.push('Plex didn’t list the configured server for your account. Check server access before reconnecting.');
  if (sources.plex==='signin') details.push('Reconnect Plex to check watched titles.');
  if (sources.silo==='signin') details.push(reconnect?'Reconnect Silo to check watched titles.':'Sign in again with Silo to check watched titles.');
  const busy = !!(guide.loading || guide.updating);
  const ready = !busy && !guide.unavailable;
  if (guide.updating) details.push('Updating progress…');
  if (guide.cached) details.push('Couldn’t refresh progress. Showing your last saved results.');
  const header = guide.loading ? 'Checking lifetime progress…' : guide.unavailable ?
    'Couldn’t load your franchise progress. Try refreshing in a moment.' :
    details.join(' ') || 'Estimated from your playback history across all years.';
  return `<section class="watchpath shelf" aria-label="Watchpath" aria-busy="${busy}">
    <div class="between">
      <h2>Explore with Watchpath</h2>
      <div class="wp-links">
        <button type="button" class="textlink" data-cmd="refresh-guide" ${busy?'disabled':''}>${icon('refresh')}Refresh progress</button>
        ${link('textlink','franchises', 'All franchises')}
      </div>
    </div>
    <div class="wp-status" role="status"><span>${esc(header)}</span>
      ${ready&&plex?'<button type="button" class="textlink" data-cmd="reconnect-plex">Reconnect Plex</button>':''}
      ${ready&&reconnect?'<button type="button" class="textlink" data-cmd="accounts">Manage link</button>':''}</div>
    ${guide.partial?'<p>Some history is unavailable. Suggestions are paused until it loads.</p>':''}
    ${unfinished.length?`<h3>Unfinished franchises</h3>
      <p>All years · Your ${esc(year)} viewing comes first. Each movie or season counts as one entry in release order.</p>
      ${grid(unfinished.slice(0,3),progress)}
      ${unfinished.length>3?`<details><summary>More unfinished franchises (${unfinished.length-3})</summary>${grid(unfinished.slice(3),progress)}</details>`:''}`:''}
    ${unconfirmed.length?`<details class="wp-unknown"><summary>Unconfirmed progress (${unconfirmed.length})</summary>
      <p>These franchises have missing library or playback records. Open a guide to check your progress.</p>
      ${grid(unconfirmed,progress)}</details>`:''}
    ${ready&&!guide.partial&&!unfinished.length&&!unconfirmed.length?'<p>No unfinished franchises found across your viewing history.</p>':''}
    ${suggestions.length?`<h3>Your next adventure</h3>${grid(suggestions,adventure)}`:''}
  </section>`;
};
