// The URL contains only a franchise ID. Progress and sign-in stay in each app.
window.ReViewWatchpath = (guide, {esc, icon, cover}) => {
  if (!guide || !/^https?:\/\//i.test(guide.url)) return '';
  const {url, year, unfinished = [], suggestions = [], sync = {status:'history'}} = guide;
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
  const sharing = sync.status==='mixed' || sync.status==='synced';
  const source = sharing ? sync.providers.map(p=>p==='plex'?'Plex':'Silo').join(' + ') : '';
  const last = sharing ? new Date(sync.syncedAt).toLocaleString('en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}) : '';
  const messages = {
    history:'Estimated from your playback history across all years.',
    offline:'Watchpath sync is unavailable. Showing an estimate from your playback history.',
    consent:'Using playback history. To include watched titles, turn on sharing in Watchpath and sync your library.',
    synced:`Watchpath · ${source} · Last updated ${last}`,
    mixed:`Watchpath · ${source} · Last updated ${last}. Using history for your other account.`,
  };
  const header = guide.loading ? 'Checking lifetime progress…' : guide.unavailable ?
    'Couldn’t load your franchise progress. Try refreshing in a moment.' : messages[sync.status];
  return `<section class="watchpath shelf" aria-label="Watchpath" aria-busy="${!!guide.loading}">
    <div class="between">
      <h2>Explore with Watchpath</h2>
      <div class="wp-links">
        <button type="button" class="textlink" data-cmd="refresh-guide" ${guide.loading?'disabled':''}>${icon('refresh')}Refresh progress</button>
        ${link('textlink','franchises', 'All franchises')}
      </div>
    </div>
    <div class="wp-status" role="status"><span>${esc(header)}</span>
      ${sync.status==='consent'||sync.status==='mixed'?link('textlink','settings','Watchpath settings'):''}</div>
    ${guide.partial?'<p>Some history is unavailable. Suggestions are paused until it loads.</p>':''}
    ${unfinished.length?`<h3>Unfinished franchises</h3>
      <p>All years · Your ${esc(year)} viewing comes first. Each movie or season counts as one entry in release order.</p>
      ${grid(unfinished.slice(0,3),progress)}
      ${unfinished.length>3?`<details><summary>More unfinished franchises (${unfinished.length-3})</summary>${grid(unfinished.slice(3),progress)}</details>`:''}`:''}
    ${!guide.loading&&!guide.unavailable&&!guide.partial&&!unfinished.length?'<p>No unfinished franchises found across your viewing history.</p>':''}
    ${suggestions.length?`<h3>Your next adventure</h3>${grid(suggestions,adventure)}`:''}
  </section>`;
};
