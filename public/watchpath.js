// The URL contains only a franchise ID. Progress and sign-in stay in each app.
window.ReViewWatchpath = (guide, {esc, icon, cover}) => {
  if (!guide || !/^https?:\/\//i.test(guide.url)) return '';
  const {url, year, unfinished = [], suggestions = []} = guide;
  const link = (className, fragment, children) =>
    `<a class="${className}" href="${esc(url)}#${esc(fragment)}" target="_blank" rel="noopener noreferrer">${children}${icon('external')}</a>`;
  function progress(p) {
    return link('wp-card','watch/' + p.id, `${cover(p.poster)}
      <span class="stretch">
        <strong>${esc(p.name)}</strong>
        <small>${p.finished} of ${p.total} entries finished</small>
        <progress value="${p.finished}" max="${p.total}" aria-label="${esc(p.name)} progress"></progress>
        <span class="wp-detail">Still to finish · ${esc(p.gap)}</span>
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
  return `<section class="watchpath shelf" aria-label="Watchpath">
    <div class="between">
      <h2>Explore with Watchpath</h2>
      ${link('textlink','franchises', 'All franchises')}
    </div>
    ${guide.unavailable?'<p>The Watchpath catalog is temporarily unavailable.</p>':''}
    ${unfinished.length?`<h3>Unfinished franchises</h3>
      <p>Based on your ${esc(year)} viewing here. Open a franchise to see your full progress in Watchpath.</p>
      ${grid(unfinished.slice(0,3),progress)}
      ${unfinished.length>3?`<details><summary>More unfinished franchises (${unfinished.length-3})</summary>${grid(unfinished.slice(3),progress)}</details>`:''}`:''}
    ${suggestions.length?`<h3>Your next adventure</h3>${grid(suggestions,adventure)}`:''}
  </section>`;
};
