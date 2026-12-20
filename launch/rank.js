// Ordering and quick search for the launcher. Loaded in the browser as a
// classic script (sets window.LaunchRank) and required by the node tests.
(function (root) {
  function norm(s) {
    return String(s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
  }

  function words(s) {
    return norm(s).split(/[^a-z0-9]+/).filter(Boolean);
  }

  // Searchable path of a URL, e.g. "/webcam/" -> "webcam".
  function slug(url) {
    try {
      const u = new URL(url, 'https://bensonperry.com');
      const path = u.pathname.replace(/^\/+|\/+$/g, '');
      if (u.hostname === 'bensonperry.com') return path;
      return (u.hostname.replace(/^www\./, '') + (path ? ' ' + path : ''));
    } catch {
      return '';
    }
  }

  function isSubsequence(q, s) {
    let i = 0;
    for (let j = 0; j < s.length && i < q.length; j++) if (s[j] === q[i]) i++;
    return i === q.length;
  }

  // Lower tier is a better match. null means no match.
  function matchTier(item, query) {
    const q = norm(query).trim();
    if (!q) return 0;
    const name = norm(item.name);
    const aliases = (item.aliases || []).map(norm);
    const path = norm(slug(item.url));
    if (aliases.includes(q)) return 0;
    if (name.startsWith(q)) return 1;
    if (aliases.some(a => a.startsWith(q))) return 1;
    const ws = words(item.name).concat(words(path));
    if (ws.some(w => w.startsWith(q))) return 2;
    const initials = words(item.name).map(w => w[0]).join('');
    if (initials.length > 1 && initials.startsWith(q)) return 3;
    const compactName = name.replace(/[^a-z0-9]/g, '');
    if (name.includes(q) || compactName.includes(q) || path.includes(q)) return 4;
    if (q.length >= 2 && isSubsequence(q, compactName)) return 5;
    return null;
  }

  function lastOpened(usage, id) {
    return (usage && usage[id] && usage[id].last) || 0;
  }

  function byRecency(usage) {
    return (a, b) =>
      lastOpened(usage, b.id) - lastOpened(usage, a.id) ||
      norm(a.name).localeCompare(norm(b.name));
  }

  // items: [{id, name, url, aliases, pinned, hidden}]
  // usage: {id: {last: epochMs, count}}
  function rank(items, usage, query) {
    const visible = (items || []).filter(it => !it.hidden);
    const q = norm(query).trim();
    if (!q) {
      const pinned = visible.filter(it => it.pinned);
      const rest = visible.filter(it => !it.pinned).sort(byRecency(usage));
      return pinned.concat(rest);
    }
    const recency = byRecency(usage);
    return visible
      .map(it => ({ it, tier: matchTier(it, q) }))
      .filter(x => x.tier !== null)
      .sort((a, b) => a.tier - b.tier || recency(a.it, b.it))
      .map(x => x.it);
  }

  const api = { rank, matchTier, slug, norm };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.LaunchRank = api;
})(typeof window !== 'undefined' ? window : globalThis);
