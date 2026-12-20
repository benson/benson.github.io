(() => {
  const { rank } = window.LaunchRank;
  const API = document.querySelector('meta[name="launch-api"]').content;
  const PUBLISHABLE_KEY = document.querySelector('meta[name="launch-clerk-publishable-key"]').content;
  const CACHE_KEY = 'launch-state-v1';

  const $ = id => document.getElementById(id);
  const q = $('q');
  const list = $('list');
  const statusEl = $('status');
  const editor = $('editor');
  const editToggle = $('edit-toggle');
  const signedOut = $('signed-out');

  let clerk = null;
  let state = loadCache();
  let editing = false;
  let loadedOnce = false;

  function loadCache() {
    try {
      const raw = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
      if (raw && Array.isArray(raw.items)) return { items: raw.items, usage: raw.usage || {} };
    } catch {}
    return { items: [], usage: {} };
  }

  function saveCache() {
    try { localStorage.setItem(CACHE_KEY, JSON.stringify(state)); } catch {}
  }

  function setStatus(text) { statusEl.textContent = text || ''; }

  function absoluteUrl(url) {
    try { return new URL(url, 'https://bensonperry.com/').href; } catch { return url; }
  }

  function shortWhere(url) {
    try {
      const u = new URL(absoluteUrl(url));
      const path = u.pathname.replace(/\/$/, '');
      return u.hostname === 'bensonperry.com' ? (path || '/') : u.hostname.replace(/^www\./, '') + path;
    } catch { return url; }
  }

  // ---------- rendering ----------

  function render() {
    const query = q.value;
    const ranked = rank(state.items, state.usage, query);
    list.replaceChildren(...ranked.map((item, i) => row(item, i === 0 && query.trim() !== '')));
    if (loadedOnce && !ranked.length) setStatus(query.trim() ? 'no matches' : 'nothing here yet. tap edit to add links.');
    else if (statusEl.dataset.sticky !== '1') setStatus('');
    if (editing) renderHidden();
  }

  function row(item, isTop) {
    const li = document.createElement('li');
    if (isTop) li.className = 'top';
    const a = document.createElement('a');
    a.href = absoluteUrl(item.url);
    const name = document.createElement('span');
    name.className = 'name';
    name.textContent = item.name;
    a.append(name);
    if (item.pinned) {
      const pin = document.createElement('span');
      pin.className = 'pin';
      pin.textContent = 'pinned';
      a.append(pin);
    }
    const where = document.createElement('span');
    where.className = 'where';
    where.textContent = item.desc ? shortWhere(item.url) + ' · ' + item.desc : shortWhere(item.url);
    a.append(where);
    a.addEventListener('click', ev => {
      if (editing) { ev.preventDefault(); return; }
      ev.preventDefault();
      open(item);
    });
    li.append(a);

    if (editing) {
      const actions = document.createElement('span');
      actions.className = 'actions';
      actions.append(
        actionButton(item.pinned ? 'unpin' : 'pin', () => updateItem(item.id, { pinned: !item.pinned })),
        actionButton('hide', () => updateItem(item.id, { hidden: true }))
      );
      li.append(actions);
    }
    return li;
  }

  function actionButton(label, onClick) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.addEventListener('click', onClick);
    return b;
  }

  function renderHidden() {
    const hidden = state.items.filter(it => it.hidden);
    const hl = $('hidden-list');
    hl.replaceChildren(...hidden.map(item => {
      const li = document.createElement('li');
      const a = document.createElement('a');
      a.href = absoluteUrl(item.url);
      a.textContent = item.name;
      a.addEventListener('click', ev => ev.preventDefault());
      const actions = document.createElement('span');
      actions.className = 'actions';
      actions.append(
        actionButton('unhide', () => updateItem(item.id, { hidden: false })),
        actionButton('delete', () => removeItem(item.id))
      );
      li.append(a, actions);
      return li;
    }));
    if (!hidden.length) {
      const li = document.createElement('li');
      li.className = 'where';
      li.textContent = 'none';
      hl.append(li);
    }
  }

  // ---------- api ----------

  async function token() {
    if (!clerk?.session) return null;
    return clerk.session.getToken();
  }

  async function api(path, options = {}) {
    const t = await token();
    if (!t) throw Object.assign(new Error('signed out'), { code: 'signed_out' });
    const res = await fetch(API + path, {
      ...options,
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + t, ...(options.headers || {}) },
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(body.error || 'request failed'), { code: body.error, status: res.status });
    return body;
  }

  async function refresh() {
    try {
      const body = await api('/state');
      state = { items: body.items || [], usage: body.usage || {} };
      loadedOnce = true;
      statusEl.dataset.sticky = '';
      saveCache();
      editToggle.hidden = false;
      render();
    } catch (err) {
      if (err.code === 'unclaimed') return tryClaim();
      if (err.code === 'not_owner') return sticky('this account is not the launcher owner.');
      if (err.code === 'signed_out') return showSignedOut();
      sticky(state.items.length ? 'offline, showing the saved list.' : 'could not load: ' + err.message);
    }
  }

  async function tryClaim() {
    const code = new URLSearchParams(location.search).get('claim');
    if (!code) return sticky('this launcher has no owner yet. open the setup link to claim it.');
    try {
      await api('/claim', { method: 'POST', body: JSON.stringify({ code }) });
      history.replaceState(null, '', location.pathname);
      await refresh();
    } catch (err) {
      sticky('claim failed: ' + err.message);
    }
  }

  function sticky(text) {
    statusEl.dataset.sticky = '1';
    setStatus(text);
  }

  async function saveItems(items) {
    const prev = state.items;
    state.items = items;
    saveCache();
    render();
    try {
      const body = await api('/items', { method: 'PUT', body: JSON.stringify({ items }) });
      state.items = body.items;
      saveCache();
      render();
    } catch (err) {
      state.items = prev;
      saveCache();
      render();
      sticky('could not save: ' + err.message);
    }
  }

  function updateItem(id, patch) {
    saveItems(state.items.map(it => {
      if (it.id !== id) return it;
      const next = { ...it, ...patch };
      if (!next.pinned) delete next.pinned;
      if (!next.hidden) delete next.hidden;
      return next;
    }));
  }

  function removeItem(id) {
    saveItems(state.items.filter(it => it.id !== id));
  }

  // ---------- opening ----------

  async function open(item) {
    const usage = state.usage[item.id] || { count: 0 };
    state.usage[item.id] = { last: Date.now(), count: (usage.count || 0) + 1 };
    saveCache();
    try {
      // Record the open, but never hold up navigation for long.
      const t = await Promise.race([token(), new Promise(r => setTimeout(() => r(null), 400))]);
      if (t) {
        fetch(API + '/open', {
          method: 'POST',
          keepalive: true,
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + t },
          body: JSON.stringify({ id: item.id }),
        }).catch(() => {});
      }
    } catch {}
    q.value = '';
    location.href = absoluteUrl(item.url);
  }

  // ---------- auth ----------

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src;
      s.async = true;
      s.crossOrigin = 'anonymous';
      s.dataset.clerkPublishableKey = PUBLISHABLE_KEY;
      s.onload = resolve;
      s.onerror = () => reject(new Error('failed to load ' + src));
      document.head.append(s);
    });
  }

  function clerkDomain() {
    return atob(PUBLISHABLE_KEY.split('_')[2]).slice(0, -1);
  }

  async function initClerk() {
    const domain = clerkDomain();
    await loadScript(`https://${domain}/npm/@clerk/ui@1/dist/ui.browser.js`);
    await loadScript(`https://${domain}/npm/@clerk/clerk-js@6/dist/clerk.browser.js`);
    let c = window.Clerk;
    if (typeof c === 'function') c = new c(PUBLISHABLE_KEY);
    await c.load({ publishableKey: PUBLISHABLE_KEY, ui: { ClerkUI: window.__internal_ClerkUICtor } });
    clerk = c;
    let wasSignedIn = !!clerk.user;
    clerk.addListener(() => {
      const signedIn = !!clerk.user;
      if (signedIn && !wasSignedIn) { signedOut.hidden = true; refresh(); }
      if (!signedIn && wasSignedIn) showSignedOut();
      wasSignedIn = signedIn;
    });
    if (clerk.user) refresh();
    else showSignedOut();
  }

  function showSignedOut() {
    state = { items: [], usage: {} };
    try { localStorage.removeItem(CACHE_KEY); } catch {}
    editToggle.hidden = true;
    setEditing(false);
    render();
    signedOut.hidden = false;
  }

  $('sign-in').addEventListener('click', () => {
    clerk?.openSignIn({ forceRedirectUrl: location.href, signUpForceRedirectUrl: location.href });
  });

  $('sign-out').addEventListener('click', () => clerk?.signOut({ redirectUrl: location.pathname }));

  // ---------- editing ----------

  function setEditing(on) {
    editing = on;
    editor.hidden = !on;
    editToggle.textContent = on ? 'done' : 'edit';
    render();
  }

  editToggle.addEventListener('click', () => setEditing(!editing));

  $('add-form').addEventListener('submit', ev => {
    ev.preventDefault();
    const f = ev.target;
    const name = f.name.value.trim();
    let url = f.url.value.trim();
    if (!name || !url) return;
    if (!/^https?:\/\//i.test(url) && !url.startsWith('/')) url = url.includes('.') ? 'https://' + url : '/' + url;
    const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'link';
    let id = base;
    for (let n = 2; state.items.some(it => it.id === id); n++) id = base + '-' + n;
    const aliases = f.aliases.value.split(',').map(s => s.trim()).filter(Boolean);
    saveItems(state.items.concat({ id, name, url, aliases }));
    f.reset();
  });

  // ---------- search ----------

  q.addEventListener('input', render);
  $('search-form').addEventListener('submit', ev => {
    ev.preventDefault();
    const top = rank(state.items, state.usage, q.value)[0];
    if (top && !editing) open(top);
  });

  function focusSearch() {
    if (!editing) q.focus({ preventScroll: true });
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      focusSearch();
      if (clerk?.user) refresh();
    }
  });
  window.addEventListener('pageshow', () => { q.value = ''; render(); focusSearch(); });

  render();
  focusSearch();
  initClerk().catch(err => sticky('sign-in failed to load: ' + err.message));
})();
