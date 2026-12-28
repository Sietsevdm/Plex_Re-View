// The server supplies labels for the viewer's own verified identities only.
window.ReViewSettings = (account, { icon, esc, button, accountAction, spoilerControl }) => {
  const { displayName = '', anonymous = false, tasteTwin = true } = account.settings || {};
  const provider = account.provider === 'silo' ? 'silo' : 'plex';
  const names = account.identities || { [provider]: account.name };
  const labels = { plex: 'Plex', silo: 'Silo' };
  const both = account.linked || account.siloLoginEnabled;
  const action = both ? accountAction('action') : '';
  const fallback = names.plex || names.silo || 'Your profile name';
  const disabled = anonymous ? ' disabled' : '';
  function identity(key) {
    const current = key === provider;
    const name = names[key] || (current ? account.name : '');
    return `<li class="provider-identity ${key}${!name ? ' unlinked' : ''}">
      <span class="provider-symbol">${icon(key === 'plex' ? 'play' : 'screen')}</span>
      <span class="stretch">
        <span class="provider-label">${labels[key]}${current ? '<small>Signed in</small>' : ''}</span>
        <b>${esc(name || 'Not linked')}</b>
      </span>
    </li>`;
  }
  const note = account.linked
    ? 'Either account opens your combined recap. If you share a Silo account, protect your profile with a PIN.'
    : both ? 'Link both accounts to combine your watch history into one recap and one leaderboard spot.'
    : 'Your full recap is private. Other viewers can see shared rankings and server records.';
  return `<section class="route settings-page" aria-labelledby="settings-title">
    <div class="settings-content">
      ${button('home','Back to My Re-View','back','textlink')}
      <h1 class="display" id="settings-title" tabindex="-1">Account <span class="gold">settings</span></h1>
      <div class="settings-grid">
        <section class="settings-panel settings-connections">
          <h2>${icon(account.linked ? 'link' : 'user')}${account.linked ? 'Linked accounts' : 'Your sign-in'}</h2>
          <ul>${identity(provider)}${both ? identity(provider === 'silo' ? 'plex' : 'silo') : ''}</ul>
          <p>${note}</p>
          ${action}
        </section>
        <form class="viewer-settings settings-panel" method="post" aria-labelledby="privacy-title">
          <h2 id="privacy-title">${icon('lock')}Profile &amp; privacy</h2>
          <p>${account.linked ? 'These choices apply to both accounts across all years.' : 'These choices apply to all years.'}</p>
          <label class="display-name">
            <b>Public display name</b>
            <input type="text" name="displayName" maxlength="32" autocomplete="off" spellcheck="false"
              aria-label="Public display name" aria-describedby="display-hint" value="${esc(displayName)}" placeholder="${esc(fallback)}"${disabled}>
            <small id="display-hint">
              <span class="when-public">Leave blank to use your profile name. Up to 32 characters.</span>
              <span class="when-anonymous">Your name and profile picture are hidden while you’re anonymous.</span>
            </small>
          </label>
          <label class="setting-toggle">
            <span class="stretch"><b id="anonymous-label">Appear anonymously</b>
              <small id="anonymous-hint">Show as “Anonymous” on the leaderboard and in server records. Your rank and totals stay visible.</small>
            </span>
            <input type="checkbox" role="switch" name="anonymous" aria-labelledby="anonymous-label" aria-describedby="anonymous-hint"${anonymous ? ' checked' : ''}>
          </label>
          <label class="setting-toggle">
            <span class="stretch"><b id="twin-label">Taste Twin</b>
              <small id="twin-hint">
                <span class="when-public">Find a viewer who shares your favourites and let others match with you.</span>
                <span class="when-anonymous">Matching is paused while you’re anonymous. Your preference is saved.</span>
              </small>
            </span>
            <input type="checkbox" role="switch" name="tasteTwin" aria-labelledby="twin-label" aria-describedby="twin-hint"${tasteTwin ? ' checked' : ''}${disabled}>
          </label>
          <div class="settings-actions">
            <button type="submit" class="action primary">${icon('check')}Save changes</button>
            <p class="settings-status" role="status" aria-live="polite" aria-atomic="true"></p>
          </div>
        </form>
      </div>
      ${spoilerControl?`<section class="settings-panel playback-settings">
        <div><h2>Spoiler-free mode</h2><p>Keep stats, favourites and highlights hidden on the homepage until you reach the recap summary for that year and server selection.</p>
        <span class="playback-note" role="status"></span></div>${spoilerControl(!!account.playback?.spoilers,'action minor')}</section>`:''}
      ${account.healthToken ? `<section class="settings-panel health-panel" id="connection-health" aria-labelledby="health-title">
        ${window.ReViewHealth({loading:true},{icon,esc})}
      </section>` : ''}
    </div>
  </section>`;
};

// Keep this panel independent of the form. A background check should never
// discard an unsaved display name or interrupt a privacy change.
window.ReViewHealth = ({plex, silo, watchpath, error, loading} = {}, {icon,esc}) => {
  function time(label, value) {
    if (!Number.isFinite(value) || value <= 0) return '';
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return '';
    const stamp = date.toLocaleString('en-GB',{day:'numeric', month:'short', hour:'2-digit', minute:'2-digit'});
    return `<small class="health-time">${label} <time datetime="${date.toISOString()}">${esc(stamp)}</time></small>`;
  }
  function card(name, state, tone, explanation, extra = '') {
    return `<li><div class="health-heading"><b>${name}</b>
      <span class="health-state ${tone}">${state}</span></div>
      <small>${explanation}</small>${extra}</li>`;
  }
  function personal(name, source) {
    if (source.link === 'off') return card(name,'Sign-in off','quiet','Silo sign-in is disabled on this server.');
    if (source.link === 'unlinked') return card(name,'Not linked','quiet',`Link ${name} to include your viewing here.`);
    const primary = source.link === 'signed-in';
    const history = source.history === 'available' ? 'Playback history is available.'
      : source.history === 'partial' ? 'Some playback history is missing.' : 'Playback history is unavailable.';
    const stamp = source.checkedAt ? time('Last successful library check',source.checkedAt) : time('History checked',source.historyAt);
    if (source.status === 'library') {
      return source.history === 'available'
        ? card(name,primary?'Signed in':'Linked','good','Watched titles and playback history are available.',stamp)
        : card(name,'Partial','warn','Watched titles are available. ' + history,stamp);
    }
    if (source.status === 'history') {
      return source.history === 'available' ? card(name,'History only','quiet','Playback history is available. Library checks are off.',stamp)
        : card(name,source.history === 'partial'?'Partial':'Unavailable','warn',history,stamp);
    }
    if (source.status === 'catalog') return card(name,'Waiting','warn','Library checks need the Watchpath catalog. ' + history,stamp);
    if (source.status === 'partial') return card(name,'Partial','warn','Some watched titles couldn’t be checked. ' + history,stamp);
    if (source.status === 'missing') return card(name,'Unavailable','bad','Your linked account is no longer available on this server.');
    if (['signin','discovery','server'].includes(source.status)) {
      const message = source.status === 'server' ? 'Plex didn’t list the server for this account.'
        : source.status === 'discovery' ? 'Plex couldn’t find the server.'
        : primary && name === 'Silo' ? 'Sign in again with Silo to check watched titles.' : 'Reconnect to check watched titles.';
      const action = !primary ? ['accounts','Manage link'] : name === 'Plex' ? ['reconnect-plex','Reconnect Plex'] : null;
      const link = action ? `<button type="button" class="textlink" data-cmd="${action[0]}">${action[1]}</button>` : '';
      return card(name,source.status === 'signin'?'Sign-in needed':'Check access','warn',message+' '+history,stamp+link);
    }
    return card(name,'Unavailable','bad','Couldn’t check watched titles. ' + history,stamp);
  }
  function catalog() {
    const stamp = time('Catalog checked',watchpath.checkedAt);
    if (watchpath.status === 'off') return card('Watchpath','Off','quiet','Franchise guides are disabled on this server.');
    if (watchpath.status === 'available') return card('Watchpath','Available','good','Provides franchise guides and viewing order.',stamp);
    if (watchpath.status === 'cached') return card('Watchpath','Cached','warn','Couldn’t refresh the catalog. Using the last copy.',stamp);
    return card('Watchpath','Unavailable','bad','Couldn’t load the franchise catalog.');
  }
  return `<div class="health-toolbar">
    <h2 id="health-title">${icon('link')}Connection health</h2>
    <button class="textlink" type="button" data-cmd="refresh-health" ${loading?'disabled':''}>${icon('refresh')}${loading?'Checking…':'Check again'}</button>
  </div>
  <div role="status" aria-live="polite" aria-busy="${!!loading}">
    <p class="settings-status"></p>
    ${error ? '<p>Couldn’t check your connections. Try again in a moment.</p>' : ''}
    ${plex && silo && watchpath ? `<ul class="health-list">${personal('Plex',plex)}${personal('Silo',silo)}${catalog()}</ul>`
      : loading ? '<p>Checking your accounts and franchise guides. Large libraries can take a minute.</p>' : ''}
  </div>`;
};

// Keep the saved alias and Taste Twin choice intact while anonymity overrides both.
window.updateReviewSettings = form => {
  const { displayName, anonymous, tasteTwin } = form.elements;
  displayName.disabled = tasteTwin.disabled = anonymous.checked;
};
