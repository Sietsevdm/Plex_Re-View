// Loaded only by the self-hosted app. Authentication stays in the server's HTTP-only cookies.
const live = (() => {
  let siloEnabled = false;
  async function api(path, method = 'GET', data, signal, headers, keepalive = false) {
    const options = { method, cache: 'no-store' };
    if (keepalive) options.keepalive = true;
    if (headers) options.headers = headers;
    if (signal) options.signal = signal;
    if (data) {
      options.headers = { 'Content-Type': 'application/json' };
      options.body = JSON.stringify(data);
    }
    const response = await fetch('/api/' + path, options);
    const body = await response.json().catch(() => null);
    // Signed-out /me discloses only the available provider. Signed-in /me
    // distinguishes Silo history from the optional Silo login method.
    if (path === 'me' && (response.ok || response.status === 401)) {
      siloEnabled = body?.siloLoginEnabled === true;
    }
    if (!response.ok) {
      const message = body?.error || response.statusText || `Request failed (${response.status})`;
      throw Object.assign(new Error(message), { status: response.status });
    }
    if (!body) throw new Error('Re-View returned an unexpected response. Please try again.');
    return body;
  }

  async function plexLogin({link = false, linkToken, signal, library = false, spoilers}) {
    const { clientId, code, flowId } = link
      ? await api(library ? 'library/plex/start' : 'link/plex/start', 'POST', { linkToken }, signal)
      : await api('auth/pin', 'POST', { spoilers });
    if (signal?.aborted) return;
    if (link && (typeof flowId !== 'string' || !flowId)) throw new Error('Start a new Plex link request.');
    const query = new URLSearchParams({
      clientID: clientId,
      code,
      forwardUrl: location.origin + location.pathname,
      'context[device][product]': library ? 'Re-View (Plex library)' : link ? 'Re-View (link to Silo)' : 'Re-View',
    });
    sessionStorage.setItem('rvLogin', link ? 'link:' + flowId : '1');
    location.href = 'https://app.plex.tv/auth#?' + query;
  }

  // Plex may redirect the browser just before the PIN is confirmed.
  const approval = flowId => flowId ? { link:true, flowId } : {};

  async function finishLogin(flowId) {
    try {
      for (let attempt = 0; attempt < 40; attempt++) {
        const result = await api('auth/check', 'POST', approval(flowId));
        if (result.ok) {
          if (flowId && !result.linked && !result.reconnected) throw new Error('Plex could not verify the account link.');
          return result;
        }
        await new Promise(resolve => setTimeout(resolve, 1500));
      }
      throw new Error('Plex sign-in timed out. Please try again.');
    } finally {
      sessionStorage.removeItem('rvLogin');
    }
  }

  async function connect() {
    let approvalResult;
    const mode = sessionStorage.getItem('rvLogin');
    const flowId = mode?.startsWith('link:') ? mode.slice(5) : '';
    // Plex redirects to the root. Going back to the link screen abandons
    // the redirect without polling a PIN the viewer chose not to approve.
    if (mode && mode !== '1' && (!flowId || location.hash === '#accounts')) {
      sessionStorage.removeItem('rvLogin');
    } else if (mode) {
      try {
        approvalResult = await finishLogin(flowId);
      } catch (error) {
        const viewer = await api('me').catch(() => null);
        if (flowId && viewer) return { ...viewer, linkError: error.message };
        throw error;
      }
      if (flowId) return { ...await api('me'), ...(approvalResult.reconnected ? { reconnected:true } : { linkComplete:true }) };
    }
    try {
      const viewer = await api('me');
      // Only a completed primary Plex login gets the extra sign-in step.
      // A restored cookie, link callback or library renewal must skip it.
      return approvalResult?.ok && viewer.provider === 'plex' ? { ...viewer, offerLink: true } : viewer;
    } catch (error) {
      if (error.status === 401) return null;
      throw error;
    }
  }

  async function load(page, year, server, compareToken, viewerToken) {
    const params = new URLSearchParams();
    if (year != null) params.set('year', year);
    if (server) params.set('server', server);
    if (page === 'data') return api(params.size ? 'data?' + params : 'data');
    if (page === 'leaderboard' || page === 'admin') return api(`${page}?${params}`);
    if (page !== 'home') throw new Error('Unknown Re-View page.');
    const headers=compareToken ? { 'X-Review-Compare': compareToken } :
      viewerToken ? { 'X-Review-Viewer':viewerToken } : null;
    return api('wrapped?' + params, 'GET', null, null, headers);
  }

  function privateGet(path, viewerToken, params = {}, scope) {
    const query = new URLSearchParams(params);
    if (scope) query.set('scope', scope);
    return api(path + (query.size ? '?' + query : ''), 'GET', null, null, { 'X-Review-Viewer':viewerToken });
  }

  return {
    connect, signIn: spoilers => plexLogin({spoilers}), load,
    get siloEnabled() { return siloEnabled; },
    startSilo: (signal, spoilers) => api('auth/silo/start', 'POST', { spoilers }, signal),
    linkPlex: (linkToken, signal) => plexLogin({link:true, linkToken, signal}),
    reconnectPlex: (linkToken, signal) => plexLogin({link:true, linkToken, signal, library:true}),
    linkSilo: (linkToken, signal) => api('link/silo/start', 'POST', { linkToken }, signal),
    unlink: linkToken => api('link/unlink', 'POST', { linkToken }),
    saveSettings: data => api('settings', 'POST', data),
    savePlayback: (year, scope, patch, healthToken) =>
      api('playback', 'POST', {year, scope, patch, healthToken}, null, null, true),
    savePrices: (prices, healthToken) => api('admin/prices', 'POST', {prices, healthToken}),
    health: (healthToken, refresh = false) => api('health', 'POST', {healthToken, refresh}),
    genres: refs => api('genres', 'POST', {refs}),
    spotlight: refs => api('spotlight', 'POST', {refs}),
    onThisDay: (scope, token) => privateGet('on-this-day', token, {}, scope),
    archive: (scope, token) => privateGet('archive', token, {}, scope),
    titleHistory: (ref, token, offset = 0) => privateGet('title-history', token, {ref, offset}),
    retrospective: (year, scope, token) => privateGet('retrospective', token, {year}, scope),
    recommendations: (year, scope, token) => privateGet('recommendations', token, {year}, scope),
    watchpath: (year, guideToken, refresh = false) => api('watchpath', 'POST', {year, guideToken, refresh}),
    pollSilo: (signal, flowId) => api('auth/silo/poll', 'POST', approval(flowId), signal),
    selectSilo: (profile, signal, flowId) => api('auth/silo/select', 'POST', { ...profile, ...approval(flowId) }, signal),
    cancelSilo: flowId => api('auth/silo/cancel', 'POST', approval(flowId)),
    signOut: () => api('logout', 'POST'),
    refresh: () => api('admin/refresh', 'POST'),
  };
})();
