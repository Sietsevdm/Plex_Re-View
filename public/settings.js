// The server supplies labels for the viewer's own verified identities only.
window.ReViewSettings = (account, { icon, esc, button, accountAction }) => {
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
    </div>
  </section>`;
};

// Keep the saved alias and Taste Twin choice intact while anonymity overrides both.
window.updateReviewSettings = form => {
  const { displayName, anonymous, tasteTwin } = form.elements;
  displayName.disabled = tasteTwin.disabled = anonymous.checked;
};
