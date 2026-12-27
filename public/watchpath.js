// The URL contains only a franchise ID. Progress and sign-in stay in each app.
window.ReViewWatchpath = (guide, {esc, icon, cover}) => {
  if (!guide || !/^https?:\/\//i.test(guide.url)) return '';
  const {url, year, unfinished = [], suggestions = [], sources = {}} = guide;
  const link = (className, fragment, children) =>
    `<a class="${className}" href="${esc(url)}#${esc(fragment)}" target="_blank" rel="noopener noreferrer">${children}${icon('external')}</a>`;
  function progress(p) {
    return link('wp-card','watch/' + p.id, `${cover(p.poster)}
      <span class="stretch">
        <strong>${esc(p.name)}</strong>
        <small>${p.finished} of ${p.total} entries finished</small>
        <progress value="${p.finished}" max="${p.total}" aria-label="${esc(p.name)} progress"></progress>
        <span class="wp-detail">${p.verified ? 'Up next' : 'No finish recorded'} · ${esc(p.gap)}</span>
      </span>`);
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
  const signin = sources[guide.provider] === 'signin';
  const reconnect = !signin && sources[secondary] === 'signin' && !guide.loading && !guide.unavailable;
  const details = [];
  if (direct) {
    const time = new Date(guide.checkedAt).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'});
    details.push(`Watched status from ${direct} · Checked at ${time}.`);
  }
  if (incomplete) details.push(`Some ${incomplete} titles couldn’t be checked. Using playback history for those titles.`);
  if (fallback) details.push(`Using playback history for ${fallback}.`);
  if (unavailable) details.push(`${unavailable} library unavailable. Using playback history for now.`);
  if (signin) details.push(`Using playback history. Sign out and sign back in with ${label(guide.provider)} to check watched titles.`);
  if (reconnect) details.push(`Using playback history for ${label(secondary)} until you reconnect.`);
  const header = guide.loading ? 'Checking lifetime progress…' : guide.unavailable ?
    'Couldn’t load your franchise progress. Try refreshing in a moment.' :
    details.join(' ') || 'Estimated from your playback history across all years.';
  return `<section class="watchpath shelf" aria-label="Watchpath" aria-busy="${!!guide.loading}">
    <div class="between">
      <h2>Explore with Watchpath</h2>
      <div class="wp-links">
        <button type="button" class="textlink" data-cmd="refresh-guide" ${guide.loading?'disabled':''}>${icon('refresh')}Refresh progress</button>
        ${link('textlink','franchises', 'All franchises')}
      </div>
    </div>
    <div class="wp-status" role="status"><span>${esc(header)}</span>
      ${reconnect?'<button type="button" class="textlink" data-cmd="accounts">Manage link</button>':''}</div>
    ${guide.partial?'<p>Some history is unavailable. Suggestions are paused until it loads.</p>':''}
    ${unfinished.length?`<h3>Unfinished franchises</h3>
      <p>All years · Your ${esc(year)} viewing comes first. Each movie or season counts as one entry in release order.</p>
      ${grid(unfinished.slice(0,3),progress)}
      ${unfinished.length>3?`<details><summary>More unfinished franchises (${unfinished.length-3})</summary>${grid(unfinished.slice(3),progress)}</details>`:''}`:''}
    ${!guide.loading&&!guide.unavailable&&!guide.partial&&!unfinished.length?'<p>No unfinished franchises found across your viewing history.</p>':''}
    ${suggestions.length?`<h3>Your next adventure</h3>${grid(suggestions,adventure)}`:''}
  </section>`;
};
