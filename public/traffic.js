// The Plex library reports remote playback; Silo can include local traffic and downloads.
// Combine people and watch time, but never add these two byte counts.
window.ReViewTraffic = function (source, ui) {
  const { state, stats, pageHead, button, tabs, units, unitHelp, volume, fmt, hours, icon, bars, months, dataFacts } = ui;
  const { dataYear: year, unit, scope } = state;
  const single = scope === 'silo';
  const heading = single ? 'Silo' : 'Plex + Silo';
  const present = value => Number.isFinite(value) && value >= 0;
  const inUnits = bytes => volume(bytes, unit) + ' ' + units[unit];
  const switchTo = (id, label, symbol = '') => button('scope', label, symbol, 'textlink', `data-value="${id}"`);
  const title = pageHead(single ? 'Data transferred' : 'Server activity', heading + ' · ' + year,
    single ? switchTo('all', 'All servers', 'back') : '');
  if (source.year !== year) {
    return `<div class="route data-page">${title}<p class="note">No data available for this year.</p></div>`;
  }

  const { activity, bandwidth } = source;
  const plexBytes = bandwidth?.years?.find(row => row.year === year)?.bytes;
  const silo = source.silo?.year === year ? source.silo : null;
  const description = silo?.playbackOnly === false
    ? 'Silo includes downloads as well as streams on its home network and over the internet.'
    : 'Silo counts streams on its home network and over the internet.';
  const plexHistoryOnly = !single && present(activity?.plex) && !present(activity?.silo);
  const selector = tabs('unit', units, unit, 'Data unit');
  const hasMonths = data => Array.isArray(data) && data.length === 12 && data.every(present) && data.some(n => n > 0);

  function viewing() {
    if (!activity) return '<p class="note">Viewing history is unavailable for this year.</p>';
    const stat = (value, format = fmt) => present(value) ? format(value) : '—';
    return stats([
      ['clock', stat(activity.seconds, hours), 'Hours watched'],
      ['play', stat(activity.plays), 'Plays'],
      ['twin', stat(activity.viewers), 'Active viewers'],
    ]);
  }

  function watchChart() {
    if (!hasMonths(activity?.months)) return '';
    return `<h2>${plexHistoryOnly ? 'Plex watch time' : 'Watch time'}</h2>${bars('Hours watched by month · ' + year, activity.months, months)}`;
  }

  function card(id, name, label, bytes) {
    const seconds = activity?.[id], plays = activity?.[id + 'Plays'];
    const details = [];
    if (present(seconds)) details.push(hours(seconds) + ' h watched');
    if (present(plays)) details.push(fmt(plays) + (plays === 1 ? ' play' : ' plays'));
    return `<article class="box stream-volume ${id}">
      <div class="between"><h3>${name}</h3><small>${label}</small></div>
      <strong>${present(bytes) ? inUnits(bytes) : 'Unavailable'}</strong>
      ${details.length ? `<p>${details.join(' · ')}</p>` : ''}
      ${switchTo(id, 'Explore ' + name + icon('next'))}
    </article>`;
  }

  if (!single) {
    const hasVolume = present(plexBytes) || present(silo?.bytes);
    const intro = plexHistoryOnly ? 'Only Plex viewing history is available for this year.'
      : 'Linked Plex and Silo profiles count as one viewer. Their watch time includes plays from both servers.';
    return `<div class="route data-page">
      ${title}
      <p class="data-intro">${intro}</p>
      ${viewing()}
      <div class="between year-heading"><h2>Data transferred</h2>${hasVolume ? selector : ''}</div>
      <p class="data-caption">Plex counts streams sent over the internet. ${description} We show the totals separately.</p>
      <div class="grid2" aria-live="polite">
        ${card('plex', 'Plex', 'Remote only', plexBytes)}
        ${card('silo', 'Silo', 'Local + remote', silo?.bytes)}
      </div>
      ${hasVolume ? `<p class="note">${unitHelp[unit]}${present(silo?.bytes) ? ' Silo groups transfers by UTC date.' : ''}</p>` : ''}
      ${watchChart()}
    </div>`;
  }

  const bytes = silo?.bytes;
  const total = present(bytes) ? `<div class="datahead">
    <p>Data sent by Silo in ${year} (UTC)</p>
    <div class="between"><strong aria-live="polite">${volume(bytes, unit)} <span>${units[unit]}</span></strong>
      ${selector}</div>
    <p class="unit-help">${unitHelp[unit]}</p>
  </div>` : `<p class="note">Silo’s data total is unavailable for ${year}.</p>`;
  const monthly = hasMonths(silo?.months) ?
    `<h2>Data by month</h2>${bars('Monthly breakdown · ' + year + ' (UTC)', silo.months, months, inUnits)}` : '';
  return `<div class="route data-page">
    ${title}<p class="data-intro">${description}</p>${total}${monthly}
    ${present(bytes) && bytes > 0 ? dataFacts(bytes, year, inUnits) : ''}
    <h2>All viewing on Silo</h2>${viewing()}${watchChart()}
  </div>`;
};
