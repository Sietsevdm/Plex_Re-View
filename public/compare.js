// The two recaps come from the same signed-in viewer and server selection.
// Each year owns its date range, artwork and figures, including on swap.
window.ReViewCompare = ({esc, icon, cover, backdrop, fmt, button}) => {
  const months = ['January','February','March','April','May','June','July','August','September','October','November','December'];
  const valid = value => Number.isFinite(value) && value >= 0;
  const duration = seconds => seconds >= 3600 ? fmt(seconds / 3600) + ' h'
    : seconds >= 60 ? fmt(Math.round(seconds / 60)) + ' min' : fmt(seconds) + ' s';
  const dayRate = data => Math.round(data.totalSeconds / data.elapsedDays);

  function period(year, data) {
    // The server counts calendar days in its own timezone. Use the same day
    // number even when the viewer's browser is on the other side of midnight.
    const days = new Date(Date.UTC(year, 1, 29)).getUTCDate() === 29 ? 366 : 365;
    const elapsed = data?.elapsedDays;
    if (!Number.isInteger(elapsed) || elapsed < 1 || elapsed > days) return null;
    const end = new Date(Date.UTC(year, 0, elapsed));
    const month = end.getUTCMonth();
    return {month, partial:elapsed < days, label:'1 Jan – ' + end.getUTCDate() + ' ' + months[month].slice(0, 3)};
  }

  function side(year, data) {
    if (data?.year !== year || !valid(data.totalSeconds) || !valid(data.plays)) return {year, problem:'History unavailable'};
    const warning = data.warning;
    if (!data.plays) return {year, problem:warning ? 'History incomplete' : 'No plays recorded', warning};
    return {year, data, warning, range:period(year, data)};
  }

  function card({data, year, range, problem}, key, years) {
    const options = years.map(y => `<option value="${y}"${year === y ? ' selected' : ''}>${y}</option>`).join('');
    return `<section class="compare-card" aria-label="Watch time in ${year}">
      <div class="photo">${data ? backdrop(data) : ''}</div>
      <label class="compare-picker">
        ${icon('calendar')}<select data-compare="${key}" aria-label="${key === 'from' ? 'First' : 'Second'} year">${options}</select>${icon('down')}
      </label>
      ${problem ? `<strong class="compare-empty">${problem}</strong>` :
        `<div><small>${range?.label || 'Watch time'}</small>
          <strong class="compare-total">${duration(data.totalSeconds)}</strong>
          <span>Watched · ${fmt(data.plays)} ${data.plays === 1 ? 'play' : 'plays'}</span></div>`}
    </section>`;
  }

  function summary(first, second) {
    const a = first.data, b = second.data;
    if (!first.range || !second.range) return 'Only recorded plays are available. The date range is unknown.';
    if (first.range.partial || second.range.partial) {
      const current = first.range.partial ? a.year : b.year;
      const delta = dayRate(b) - dayRate(a);
      const change = delta ? `You averaged <b>${duration(Math.abs(delta))} ${delta > 0 ? 'more' : 'less'} per day</b> in ${b.year} than in ${a.year}.` :
        'Your daily average was the same in both years.';
      return `${current} is still in progress. ${change}`;
    }
    if (!a.totalSeconds || !b.totalSeconds) return 'Watch time includes all recorded plays in each year.';
    const delta = b.totalSeconds - a.totalSeconds;
    if (!delta) return 'You watched for exactly the same amount of time in both years.';
    const percent = Math.abs(delta) / a.totalSeconds * 100;
    const change = percent < .1 ? 'less than 0.1%' : fmt(percent) + '%';
    return `You watched <b>${duration(Math.abs(delta))} ${delta > 0 ? 'more' : 'less'}</b> in ${b.year} than in ${a.year}, a change of ${change}.`;
  }

  function metrics(a, b, daily) {
    const rows = [
      ['Daily average', daily && dayRate(a), daily && dayRate(b), duration],
      ['Movie plays', a.movies?.plays, b.movies?.plays],
      ['Episode plays', a.shows?.plays, b.shows?.plays],
      ['TV shows', a.shows?.count, b.shows?.count],
      ['Active days', a.activeDays, b.activeDays],
      ['Longest streak', a.streak, b.streak, n => fmt(n) + (n === 1 ? ' day' : ' days')],
    ].filter(([,x,y]) => valid(x) || valid(y));
    if (!rows.length) return '';
    const lines = rows.map(([name, x, y, show = fmt]) => {
      const diff = y - x;
      const change = !valid(x) || !valid(y) ? '—' : !diff ? 'Same' : (diff > 0 ? '+' : '−') + show(Math.abs(diff));
      return `<tr><th scope="row">${name}</th><td>${valid(x) ? show(x) : '—'}</td>
        <td>${valid(y) ? show(y) : '—'}</td><td>${change}</td></tr>`;
    }).join('');
    return `<section><h2>By the numbers</h2>
      <table aria-label="Viewing changes from ${a.year} to ${b.year}">
        <thead><tr><th scope="col">Metric</th><th scope="col">${a.year}</th><th scope="col">${b.year}</th><th scope="col">Change</th></tr></thead>
        <tbody>${lines}</tbody>
      </table></section>`;
  }

  function timeline(first, second) {
    const pair = [first, second];
    if (pair.some(({data, range}) => !range || !Array.isArray(data.months) || data.months.length !== 12)) return '';
    const values = months.map((_, i) => pair.map(({data, range}) => i <= range.month ? data.months[i] : null));
    const high = Math.max(...values.flat().filter(valid));
    if (!(high > 0)) return '';
    const read = i => months[i] + pair.map(({year, range}, j) => {
      const n = values[i][j];
      return ' · ' + year + ' ' + (i > range.month ? 'upcoming' : valid(n) ? duration(n) : 'unavailable');
    }).join('');
    const peak = values.findIndex(row => row.includes(high));
    // Reuse the recap chart's keyboard, pointer and pin interactions.
    const bars = values.map((pair, i) => `<button type="button" class="bar${i === peak ? ' active' : ''}" aria-pressed="false" aria-label="${read(i)}">
      <span aria-hidden="true">${pair.map(n => `<i style="--h:${valid(n) ? 100 * n / high : 0}%"></i>`).join('')}</span>
      <small>${months[i][0]}<span class="compare-month">${months[i].slice(1,3)}</span></small>
    </button>`).join('');
    return `<section><h2>Watch time by month</h2>
      <div class="chartbox">
        <div class="compare-key"><span>${first.year}</span><span>${second.year}</span></div>
        <div class="chart" role="group" aria-label="Monthly watch time">${bars}</div>
        <span class="readout" aria-live="polite">${read(peak)}</span>
      </div></section>`;
  }

  function favourites(pair) {
    const categories = [['movies','Movie'], ['shows','TV show']];
    const titles = pair.map(({data, year}) => `<article><h3>${year}</h3>
      ${categories.map(([kind, label]) => {
        const item = data[kind]?.top?.[0];
        if (!item?.title) return `<p>${label} · ${data[kind]?.plays === 0 ? 'No plays' : 'Unavailable'}</p>`;
        return `<figure>${cover(item)}<figcaption><small>${label}</small><strong>${esc(item.title)}</strong>
          ${valid(item.seconds) ? `<span>${duration(item.seconds)}</span>` : ''}</figcaption></figure>`;
      }).join('')}</article>`).join('');
    return `<section><h2>Most watched</h2><div class="compare-picks">${titles}</div></section>`;
  }

  return ({years, from, to, left, right, scope}) => {
    const options = [...new Set(years.filter(y => Number.isInteger(y) && y >= 2000 && y <= 9999))];
    const heading = `<div class="between"><div class="kicker">${scope}</div>${button('home','My Re-View','back','textlink')}</div>
      <h1 class="display">Then <span class="gold">vs</span> now</h1>`;
    if (options.length < 2) return `<div class="route compare-page">${heading}<p class="note">Two years are needed to compare your viewing.</p></div>`;
    const first = side(options.includes(from) ? from : options[1], left);
    const second = side(options.includes(to) ? to : options[0], right);
    const pair = [first, second], different = first.year !== second.year;
    const ready = different && pair.every(s => s.data && !s.warning);
    const warnings = pair.filter(s => s.warning).map(s => s.year + ' · ' + esc(s.warning));
    const info = !different ? 'Choose two different years.' : warnings.length ? warnings.join(' ') :
      ready ? summary(first,second) : 'Choose two years with recorded plays to see changes.';
    const swap = '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8h18l-4-4M21 16H3l4 4"/></svg>';
    return `<div class="route compare-page">${heading}
      <div class="compare-pair">${card(first,'from',options)}${card(second,'to',options)}
        ${button('compare-swap',swap,'','round','aria-label="Swap years" title="Swap years"' + (different ? '' : ' disabled'))}
      </div>
      <p class="compare-summary" role="status">${info}</p>
      ${ready ? `<div class="compare-details">${metrics(first.data, second.data, !!first.range && !!second.range)}${timeline(first,second)}</div>
        ${favourites(pair)}` : ''}
    </div>`;
  };
};
