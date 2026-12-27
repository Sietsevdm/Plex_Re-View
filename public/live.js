// Loaded only by the self-hosted app. Authentication stays in the server's HTTP-only cookies.
const live = (() => {
  async function api(path, method = 'GET', data) {
    const options = { method, cache: 'no-store' };
    if (data) {
      options.headers = { 'Content-Type': 'application/json' };
      options.body = JSON.stringify(data);
    }
    const response = await fetch('/api/' + path, options);
    const body = await response.json().catch(() => null);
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
    try {
      if (sessionStorage.getItem('rvLogin')) await finishLogin();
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
    setLink: (year, change) => api('admin/links?' + new URLSearchParams({year}), 'POST', change),
    signOut: () => api('logout', 'POST'),
    refresh: () => api('admin/refresh', 'POST'),
  };
})();
