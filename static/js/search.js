/* 新页 XinPress · 全站文章搜索（客户端 index.json 检索，免后端） */
(function () {
  var mask = document.getElementById('xpSearchMask');
  var modal = document.getElementById('xpSearchModal');
  var input = document.getElementById('xpSearchInput');
  var results = document.getElementById('xpSearchResults');
  var countEl = document.getElementById('xpSearchCount');
  var closeBtn = document.getElementById('xpSearchClose');
  if (!mask || !modal || !input || !results) return;

  var cache = null, loading = null, activeIdx = -1, items = [];

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function hl(text, terms) {
    var out = esc(text);
    if (!terms.length) return out;
    terms.forEach(function (t) {
      if (!t) return;
      var re = new RegExp('(' + t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'gi');
      out = out.replace(re, '<mark>$1</mark>');
    });
    return out;
  }
  function load() {
    if (cache) return Promise.resolve(cache);
    if (loading) return loading;
    loading = fetch('/index.json', { credentials: 'same-origin' })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function (d) { cache = Array.isArray(d.posts) ? d.posts : []; return cache; })
      .catch(function () { cache = []; return cache; });
    return loading;
  }

  function render(q) {
    q = (q || '').trim().toLowerCase();
    var terms = q ? q.split(/\s+/).filter(Boolean) : [];
    items = cache.filter(function (p) {
      if (!terms.length) return true;
      var cats = Array.isArray(p.categories) ? p.categories.join(' ') : (p.categories || '');
      var tags = Array.isArray(p.tags) ? p.tags.join(' ') : (p.tags || '');
      var hay = ((p.title || '') + ' ' + (p.summary || '') + ' ' + (p.content || '') + ' ' + cats + ' ' + tags).toLowerCase();
      return terms.every(function (t) { return hay.indexOf(t) > -1; });
    }).slice(0, 30);
    activeIdx = -1;
    if (countEl) countEl.textContent = items.length;

    if (!items.length) {
      results.innerHTML = '<div class="xp-search-empty">' + (q ? '没有找到相关文章' : '暂无文章') + '</div>';
      return;
    }
    results.innerHTML = items.map(function (p, i) {
      var cat = (Array.isArray(p.categories) && p.categories.length)
        ? '<span class="r-cat">' + hl(p.categories.join('/'), terms) + '</span>' : '';
      var ex = (p.summary || (p.content || '')).replace(/<[^>]+>/g, '');
      if (ex.length > 76) ex = ex.slice(0, 76) + '…';
      return '<a href="' + esc(p.url) + '" data-i="' + i + '" target="_blank" rel="noopener noreferrer">' + cat +
        '<span class="r-title">' + hl(p.title, terms) + '</span>' +
        '<div class="r-excerpt">' + hl(ex, terms) + '</div></a>';
    }).join('');
  }

  function open() {
    mask.classList.add('open');
    modal.classList.add('open');
    document.body.style.overflow = 'hidden';
    load().then(function () {
      render(input.value);
      input.focus();
      input.select();
    });
  }
  function close() {
    mask.classList.remove('open');
    modal.classList.remove('open');
    document.body.style.overflow = '';
  }
  function setActive(i) {
    var links = results.querySelectorAll('a[data-i]');
    if (!links.length) return;
    activeIdx = Math.max(0, Math.min(links.length - 1, i));
    links.forEach(function (a, idx) { a.classList.toggle('active', idx === activeIdx); });
    links[activeIdx].scrollIntoView({ block: 'nearest' });
  }

  document.querySelectorAll('.xp-search-trigger').forEach(function (btn) {
    btn.addEventListener('click', function (e) { e.preventDefault(); open(); });
  });
  if (closeBtn) closeBtn.addEventListener('click', close);
  mask.addEventListener('click', close);
  input.addEventListener('input', function () { render(input.value); });
  input.addEventListener('keydown', function (e) {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive(activeIdx + 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(activeIdx - 1); }
    else if (e.key === 'Enter' && activeIdx >= 0 && items[activeIdx]) {
      e.preventDefault(); window.open(items[activeIdx].url, '_blank', 'noopener');
    }
  });
  document.addEventListener('keydown', function (e) {
    var tag = (e.target && e.target.tagName || '').toLowerCase();
    var typing = tag === 'input' || tag === 'textarea' || (e.target && e.target.isContentEditable);
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); modal.classList.contains('open') ? close() : open(); }
    else if (e.key === 'Escape' && modal.classList.contains('open')) close();
    else if (e.key === '/' && !typing && !modal.classList.contains('open')) { e.preventDefault(); open(); }
  });
})();
