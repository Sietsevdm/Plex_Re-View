// Loaded only by the self-hosted app. Authentication stays in the server's HTTP-only cookies.
const live = (() => {
  let siloEnabled = false;
  async function api(path, method = 'GET', data, signal) {
    const options = { method, cache: 'no-store' };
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

  async function signIn() {
    const { clientId, code } = await api('auth/pin', 'POST');
    const query = new URLSearchParams({
      clientID: clientId,
      code,
      forwardUrl: location.origin + location.pathname,
      'context[device][product]': 'Re-View',
    });
    sessionStorage.setItem('rvLogin', '1');
    location.href = 'https://app.plex.tv/auth#?' + query;
  }

  // Plex may redirect the browser just before the PIN is confirmed.
  async function finishLogin() {
    try {
      for (let attempt = 0; attempt < 40; attempt++) {
        if ((await api('auth/check', 'POST')).ok) return;
        await new Promise(resolve => setTimeout(resolve, 1500));
      }
      throw new Error('Plex sign-in timed out. Please try again.');
    } finally {
      sessionStorage.removeItem('rvLogin');
    }
  }

  async function connect() {
    if (sessionStorage.getItem('rvLogin')) {
      try {
        await finishLogin();
      } catch (error) {
        // Even a failed Plex redirect should offer any other configured provider.
        await api('me').catch(() => {});
        throw error;
      }
    }
    try {
      return await api('me');
    } catch (error) {
      if (error.status === 401) return null;
      throw error;
    }
  }

  async function load(page, year, user, server) {
    const params = new URLSearchParams();
    if (year != null) params.set('year', year);
    if (page === 'links') return api('admin/links?' + params);
    if (server) params.set('server', server);
    if (page === 'data') return api(params.size ? 'data?' + params : 'data');
    if (page === 'leaderboard' || page === 'admin') return api(`${page}?${params}`);
    if (page === 'user') params.set('user', user);
    else if (page !== 'home') throw new Error('Unknown Re-View page.');
    return api('wrapped?' + params);
  }

  return {
    connect, signIn, load,
    get siloEnabled() { return siloEnabled; },
    startSilo: signal => api('auth/silo/start', 'POST', {}, signal),
    pollSilo: signal => api('auth/silo/poll', 'POST', {}, signal),
    selectSilo: (profile, signal) => api('auth/silo/select', 'POST', profile, signal),
    cancelSilo: () => api('auth/silo/cancel', 'POST', {}),
    setLink: (year, change) => api('admin/links?' + new URLSearchParams({year}), 'POST', change),
    signOut: () => api('logout', 'POST'),
    refresh: () => api('admin/refresh', 'POST'),
  };
})();
