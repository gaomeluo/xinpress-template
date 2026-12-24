/* 免数据库静态站 · 文章后台
 * 数据层：GitHub Contents API（经同源 /api/v3 反代），令牌仅存本机 localStorage
 */
(function () {
  'use strict';

  const K = {
    repo: 'sbs_repo', branch: 'sbs_branch', token: 'sbs_token', theme: 'sbs_theme',
  };
  const POST_DIR = 'content/posts/';
  const UPLOAD_DIR = 'static/img/uploads/';
  const $ = (id) => document.getElementById(id);

  const state = {
    repo: '', branch: 'main', token: '', user: '',
    tree: [], index: [], current: null, dirty: false,
    tags: [], cats: [], vditor: null, engine: 'textarea',
    tab: 'split', draftTimer: null, loadingSave: false,
  };

  // ---------- 工具 ----------
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toast = (msg, isErr) => {
    const el = $('toast');
    el.textContent = msg;
    el.className = 'toast show' + (isErr ? ' err' : '');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => { el.className = 'toast'; }, 2600);
  };
  const status = (msg) => { $('status').textContent = msg || ''; };
  const utf8ToB64 = (str) => {
    const bytes = new TextEncoder().encode(str);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    }
    return btoa(bin);
  };
  const b64ToUtf8 = (b64) => {
    const bin = atob((b64 || '').replace(/\s/g, ''));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  };
  const sanitize = (html) => {
    const d = document.createElement('div');
    d.innerHTML = html;
    d.querySelectorAll('script,iframe,object,embed,style,link,meta').forEach((n) => n.remove());
    d.querySelectorAll('*').forEach((n) => {
      for (const a of Array.from(n.attributes)) {
        if (/^on/i.test(a.name) || /^(href|src)$/i.test(a.name) && /^\s*javascript:/i.test(a.value)) {
          n.removeAttribute(a.name);
        }
      }
    });
    return d.innerHTML;
  };

  // ---------- GitHub API ----------
  async function api(path, opts) {
    opts = opts || {};
    const headers = {
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      Authorization: 'token ' + state.token,
    };
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch('/api/v3' + path, {
      method: opts.method || 'GET',
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
    let data = null;
    try { data = await res.json(); } catch (_) {}
    if (!res.ok) {
      const msg = (data && (data.message || data.error)) || ('HTTP ' + res.status);
      const e = new Error(msg);
      e.status = res.status;
      throw e;
    }
    return data;
  }
  const repoPath = (tail) => '/repos/' + state.repo + '/' + tail;

  // ---------- Front Matter ----------
  function parseFM(text) {
    const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text || '');
    const fm = { title: '', date: '', slug: '', categories: [], tags: [], cover: '', draft: false };
    if (!m) return { fm, body: text || '' };
    const lines = m[1].split(/\r?\n/);
    let key = null;
    for (const line of lines) {
      const kv = /^([A-Za-z0-9_-]+)\s*:\s*(.*)$/.exec(line);
      if (kv) {
        key = kv[1];
        const val = kv[2].trim();
        if (key === 'categories' || key === 'tags') {
          fm[key] = parseList(val);
        } else if (key === 'draft') {
          fm.draft = /^true$/i.test(val);
        } else if (key === 'title' || key === 'date' || key === 'slug' || key === 'cover') {
          fm[key] = val.replace(/^["']|["']$/g, '');
        }
      } else if (/^\s*-\s+/.test(line) && (key === 'categories' || key === 'tags')) {
        fm[key].push(line.replace(/^\s*-\s+/, '').trim().replace(/^["']|["']$/g, ''));
      }
    }
    return { fm, body: (text || '').slice(m[0].length) };
  }
  function parseList(val) {
    val = (val || '').trim();
    if (!val) return [];
    if (val.startsWith('[')) {
      return val.slice(1, -1).split(',').map((x) => x.trim().replace(/^["']|["']$/g, '')).filter(Boolean);
    }
    return val ? [val.replace(/^["']|["']$/g, '')] : [];
  }
  const yamlStr = (v) => {
    const s = String(v == null ? '' : v);
    return /[:#\[\]{}"'\n]/.test(s) ? '"' + s.replace(/"/g, '\\"') + '"' : s;
  };
  function stringifyFM(fm, body) {
    const lines = ['---'];
    lines.push('title: ' + yamlStr(fm.title || '无标题'));
    lines.push('date: ' + yamlStr(fm.date || localDate()));
    lines.push('slug: ' + yamlStr(fm.slug || ''));
    lines.push('categories: [' + (fm.categories || []).map(yamlStr).join(', ') + ']');
    lines.push('tags: [' + (fm.tags || []).map(yamlStr).join(', ') + ']');
    lines.push('cover: ' + yamlStr(fm.cover || ''));
    if (fm.draft) lines.push('draft: true');
    lines.push('---', '');
    return lines.join('\n') + (body || '');
  }
  function localDate() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, '0');
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) +
      'T' + p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds()) + '+08:00';
  }

  // ---------- 编辑内核抽象 ----------
  function getBody() {
    return state.vditor ? state.vditor.getValue() : $('body').value;
  }
  function setBody(v) {
    if (state.vditor) state.vditor.setValue(v || '');
    else $('body').value = v || '';
    onBodyChange();
  }
  function onBodyChange() {
    state.dirty = true;
    if (state.vditor) { renderPreview(); updateFoot(); }
    scheduleDraft();
  }
  function insertText(text) {
    if (state.vditor) { state.vditor.insertValue(text); onBodyChange(); return; }
    const ta = $('body');
    const s = ta.selectionStart, e = ta.selectionEnd;
    ta.value = ta.value.slice(0, s) + text + ta.value.slice(e);
    ta.selectionStart = ta.selectionEnd = s + text.length;
    ta.focus();
    onBodyChange();
  }
  function wrapText(before, after, placeholder) {
    if (state.vditor) {
      state.vditor.insertValue(before + placeholder + after);
      onBodyChange();
      return;
    }
    const ta = $('body');
    const s = ta.selectionStart, e = ta.selectionEnd;
    const sel = ta.value.slice(s, e) || placeholder;
    ta.value = ta.value.slice(0, s) + before + sel + after + ta.value.slice(e);
    ta.selectionStart = s + before.length;
    ta.selectionEnd = s + before.length + sel.length;
    ta.focus();
    onBodyChange();
  }
  function renderPreview() {
    const el = $('preview');
    if (!window.marked) { el.textContent = '预览组件未加载（离线时不影响编辑与保存）'; return; }
    try {
      const html = marked.parse ? marked.parse(getBody()) : marked(getBody());
      el.innerHTML = sanitize(html);
      if (window.hljs) el.querySelectorAll('pre code').forEach((c) => { try { hljs.highlightElement(c); } catch (_) {} });
    } catch (e) { el.textContent = '预览渲染失败：' + e.message; }
  }
  function updateFoot() {
    const body = getBody();
    $('wordcount').textContent = body.length + ' 字符';
    $('status').textContent = state.dirty ? '● 有未保存改动' : (state.current ? '已同步 · ' + state.current.path : '就绪');
  }
  function updateGutter() {
    const lines = $('body').value.split('\n').length;
    let s = '';
    for (let i = 1; i <= lines; i++) s += i + '\n';
    $('gutter').textContent = s;
  }
  function scheduleDraft() {
    clearTimeout(state.draftTimer);
    const key = 'sbs_draft:' + state.repo + ':' + (state.current ? state.current.path : 'new');
    state.draftTimer = setTimeout(() => {
      try {
        if (state.dirty) localStorage.setItem(key, JSON.stringify({
          title: $('f-title').value, body: getBody(), ts: Date.now(),
        }));
      } catch (_) {}
    }, 1200);
  }
  function clearDraft() {
    const key = 'sbs_draft:' + state.repo + ':' + (state.current ? state.current.path : 'new');
    try { localStorage.removeItem(key); } catch (_) {}
  }
  function checkDraft() {
    const key = 'sbs_draft:' + state.repo + ':' + (state.current ? state.current.path : 'new');
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return;
      const d = JSON.parse(raw);
      if (d.body && d.body !== getBody() && confirm('检测到本机的未保存草稿（' + new Date(d.ts).toLocaleString() + '），是否恢复？')) {
        $('f-title').value = d.title || $('f-title').value;
        setBody(d.body);
        toast('已恢复本地草稿');
      }
    } catch (_) {}
  }
  function initVditor() {
    if (window.__vditorFailed || !window.Vditor) {
      state.engine = 'textarea';
      $('engine-label').textContent = '原生编辑';
      return;
    }
    try {
      state.vditor = new Vditor('vditor', {
        height: '100%',
        mode: 'sv',
        theme: document.documentElement.dataset.theme === 'dark' ? 'dark' : 'classic',
        cache: { enable: false },
        toolbar: [
          'headings', 'bold', 'italic', 'strike', 'link', 'list', 'ordered-list',
          'quote', 'code', 'inline-code', 'insert-before', 'insert-after', 'table', '|',
          'undo', 'redo', 'outline', 'preview', 'fullscreen',
        ],
        preview: { hljs: window.hljs ? { enable: true } : { enable: false } },
        upload: {
          handler: async (files) => {
            const urls = [];
            for (const f of files) {
              try { urls.push('![](' + await uploadImage(f) + ')'); }
              catch (e) { toast('上传失败：' + e.message, true); }
            }
            if (urls.length) state.vditor.insertValue(urls.join('\n'));
            return null;
          },
        },
        input: onBodyChange,
      });
      state.engine = 'vditor';
      $('engine-label').textContent = 'Vditor 分屏';
      document.querySelector('.tabs').classList.add('hidden');
    } catch (e) {
      state.engine = 'textarea';
      $('engine-label').textContent = '原生编辑';
    }
  }
  function switchEngine(useVditor) {
    if (useVditor) {
      $('vditor').classList.remove('hidden');
      $('edit-area').classList.add('hidden');
      if (!state.vditor) initVditor();
    } else {
      $('vditor').classList.add('hidden');
      $('edit-area').classList.remove('hidden');
    }
  }

  // ---------- 登录 ----------
  function readSaved() {
    state.repo = localStorage.getItem(K.repo) || '';
    state.branch = localStorage.getItem(K.branch) || 'main';
    state.token = localStorage.getItem(K.token) || '';
    $('login-repo').value = state.repo;
    $('login-branch').value = state.branch;
    $('login-token').value = state.token;
    const theme = localStorage.getItem(K.theme) || 'light';
    document.documentElement.dataset.theme = theme;
  }
  async function doLogin() {
    const repo = $('login-repo').value.trim().replace(/^https?:\/\/github\.com\//, '').replace(/\.git$/, '');
    const branch = $('login-branch').value.trim() || 'main';
    const token = $('login-token').value.trim();
    const err = $('login-err');
    err.hidden = true;
    if (!/^[^/\s]+\/[^/\s]+$/.test(repo)) { err.textContent = '仓库格式应为 owner/repo'; err.hidden = false; return; }
    if (!token) { err.textContent = '请填写 GitHub 个人访问令牌'; err.hidden = false; return; }
    state.repo = repo; state.branch = branch; state.token = token;
    $('btn-login').disabled = true;
    try {
      const me = await api('/user');
      state.user = me.login || '';
      localStorage.setItem(K.repo, repo);
      localStorage.setItem(K.branch, branch);
      localStorage.setItem(K.token, token);
      $('login-gate').classList.add('hidden');
      $('app').classList.remove('hidden');
      $('repo-label').textContent = repo + ' @ ' + branch;
      $('user').textContent = '@' + state.user;
      await loadTree();
    } catch (e) {
      err.textContent = e.status === 401 ? '令牌无效或已过期，请检查后重试' : '连接失败：' + e.message;
      err.hidden = false;
    } finally {
      $('btn-login').disabled = false;
    }
  }
  async function checkOAuthConfig() {
    try {
      const res = await fetch('/oauth-config');
      const cfg = await res.json();
      if (cfg.enabled) $('btn-oauth').classList.remove('hidden');
    } catch (_) {}
  }
  function logout() {
    [K.repo, K.branch, K.token].forEach((k) => localStorage.removeItem(k));
    state.token = '';
    $('app').classList.add('hidden');
    $('login-gate').classList.remove('hidden');
    $('login-token').value = '';
  }

  // ---------- 文章列表 ----------
  async function loadTree() {
    $('list-loading').textContent = '加载中…';
    $('list-loading').classList.remove('hidden');
    try {
      const data = await api(repoPath('git/trees/' + encodeURIComponent(state.branch) + '?recursive=1'));
      state.tree = (data.tree || []).filter((n) => n.type === 'blob' && n.path.startsWith(POST_DIR) && /\.md$/i.test(n.path));
      state.index = state.tree.map((n) => {
        const slug = n.path.slice(POST_DIR.length).replace(/\.md$/i, '');
        return { path: n.path, slug, sha: n.sha, title: slug, date: '', draft: false };
      }).sort((a, b) => b.slug.localeCompare(a.slug));
      renderList();
      $('list-loading').classList.add('hidden');
      // 后台补充标题 / 日期 / 草稿状态，限制并发
      const queue = state.index.slice(0, 60);
      let ptr = 0;
      const workers = Array.from({ length: 5 }, async () => {
        while (ptr < queue.length) {
          const item = queue[ptr++];
          try {
            const raw = await getRaw(item.path);
            const { fm } = parseFM(raw);
            item.title = fm.title || item.slug;
            item.date = (fm.date || '').slice(0, 10);
            item.draft = fm.draft;
            renderList();
          } catch (_) {}
        }
      });
      await Promise.all(workers);
    } catch (e) {
      $('list-loading').textContent = '加载失败：' + e.message;
      toast('文章列表加载失败：' + e.message, true);
    }
  }
  function renderList() {
    const kw = ($('search').value || '').trim().toLowerCase();
    const list = state.index.filter((p) => !kw || p.title.toLowerCase().includes(kw) || p.slug.toLowerCase().includes(kw));
    $('list-count').textContent = list.length + ' 篇';
    $('post-list').innerHTML = list.map((p) => `
      <li data-path="${esc(p.path)}" class="${state.current && state.current.path === p.path ? 'active' : ''}">
        <div class="t">${esc(p.title)}</div>
        <div class="m"><span>${esc(p.date || p.slug)}</span>${p.draft ? '<span class="badge draft">草稿</span>' : ''}</div>
      </li>`).join('');
  }
  async function getRaw(path) {
    const d = await api(repoPath('contents/' + path.split('/').map(encodeURIComponent).join('/') + '?ref=' + encodeURIComponent(state.branch)));
    return { text: b64ToUtf8(d.content), sha: d.sha };
  }

  // ---------- 打开 / 新建 ----------
  async function openPost(path) {
    if (state.dirty && !confirm('当前文章有未保存改动，确定切换吗？')) return;
    try {
      const { text, sha } = await getRaw(path);
      const { fm, body } = parseFM(text);
      state.current = { path, sha, fm };
      fillForm(fm, body);
      state.dirty = false;
      clearDraft();
      checkDraft();
      $('empty').classList.add('hidden');
      $('editor').classList.remove('hidden');
      renderList();
      updateFoot();
      renderPreview();
    } catch (e) { toast('打开失败：' + e.message, true); }
  }
  function newPost() {
    if (state.dirty && !confirm('当前文章有未保存改动，确定新建吗？')) return;
    const slug = 'post-' + Date.now().toString(36);
    state.current = { path: POST_DIR + slug + '.md', sha: null, fm: { draft: true }, isNew: true };
    fillForm({ title: '', date: localDate().slice(0, 10), slug, categories: [], tags: [], cover: '', draft: true }, '');
    state.dirty = false;
    clearDraft();
    $('empty').classList.add('hidden');
    $('editor').classList.remove('hidden');
    renderList();
    updateFoot();
    renderPreview();
    $('f-title').focus();
  }
  function fillForm(fm, body) {
    $('f-title').value = fm.title || '';
    $('f-slug').value = fm.slug || '';
    $('f-cover').value = fm.cover || '';
    $('f-date').value = (fm.date || '').slice(0, 10);
    state.tags = (fm.tags || []).slice();
    state.cats = (fm.categories || []).slice();
    renderChips();
    setBody(body);
    state.dirty = false;
  }
  function collectForm() {
    return {
      title: $('f-title').value.trim() || '无标题',
      slug: ($('f-slug').value.trim() || 'post-' + Date.now().toString(36)).replace(/^\/+|\/+$/g, ''),
      categories: state.cats.slice(),
      tags: state.tags.slice(),
      cover: $('f-cover').value.trim(),
      date: $('f-date').value ? $('f-date').value + 'T00:00:00+08:00' : localDate(),
      draft: false,
    };
  }
  function renderChips() {
    $('chips-tags').innerHTML = state.tags.map((t, i) => `<span class="chip">${esc(t)} <b data-k="tags" data-i="${i}">×</b></span>`).join('');
    $('chips-cats').innerHTML = state.cats.map((t, i) => `<span class="chip">${esc(t)} <b data-k="cats" data-i="${i}">×</b></span>`).join('');
  }
  function pushCombo(kind, val) {
    val = (val || '').trim();
    if (!val) return;
    const arr = kind === 'tags' ? state.tags : state.cats;
    if (!arr.includes(val)) arr.push(val);
    renderChips();
    state.dirty = true;
  }

  // ---------- 保存 / 删除 ----------
  async function savePost(publish) {
    if (!state.current || state.loadingSave) return;
    const fm = collectForm();
    fm.draft = !publish;
    const content = stringifyFM(fm, getBody());
    const target = POST_DIR + fm.slug + '.md';
    const old = state.current.path;
    const put = (path, bodyObj) => api(repoPath('contents/' + path.split('/').map(encodeURIComponent).join('/')), {
      method: 'PUT',
      body: Object.assign({ message: (publish ? 'publish ' : 'draft ') + fm.title, content: utf8ToB64(content), branch: state.branch }, bodyObj || {}),
    });
    state.loadingSave = true;
    setButtons(true);
    status('保存中…');
    try {
      let res;
      if (!state.current.isNew && target !== old) {
        res = await put(target, {});                       // 改名：先建新
        await api(repoPath('contents/' + old.split('/').map(encodeURIComponent).join('/')), {
          method: 'DELETE', body: { message: 'rename ' + old + ' -> ' + target, sha: state.current.sha, branch: state.branch },
        });
      } else {
        res = await put(target, state.current.sha ? { sha: state.current.sha } : {});
      }
      state.current = { path: target, sha: res.content.sha, fm };
      state.dirty = false;
      clearDraft();
      const item = state.index.find((p) => p.path === old);
      if (item) { item.path = target; item.slug = fm.slug; item.title = fm.title; item.draft = fm.draft; item.sha = res.content.sha; }
      else state.index.push({ path: target, slug: fm.slug, sha: res.content.sha, title: fm.title, date: fm.date.slice(0, 10), draft: fm.draft });
      renderList();
      updateFoot();
      toast(publish ? '已发布，约 1 分钟后生效' : '草稿已保存');
    } catch (e) {
      toast('保存失败：' + e.message, true);
      status('保存失败：' + e.message);
    } finally {
      state.loadingSave = false;
      setButtons(false);
    }
  }
  function setButtons(on) {
    $('btn-savedraft').disabled = on;
    $('btn-publish').disabled = on;
  }
  async function deletePost() {
    if (!state.current || state.current.isNew) return;
    if (!confirm('确定删除「' + $('f-title').value + '」？此操作会直接删除仓库中的文件。')) return;
    try {
      await api(repoPath('contents/' + state.current.path.split('/').map(encodeURIComponent).join('/')), {
        method: 'DELETE', body: { message: 'delete ' + state.current.path, sha: state.current.sha, branch: state.branch },
      });
      state.index = state.index.filter((p) => p.path !== state.current.path);
      const p = state.current.path;
      state.current = null;
      clearDraft();
      $('editor').classList.add('hidden');
      $('empty').classList.remove('hidden');
      renderList();
      toast('已删除 ' + p);
    } catch (e) { toast('删除失败：' + e.message, true); }
  }
  async function uploadImage(file) {
    if (!file) return '';
    const safe = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').toLowerCase();
    const name = Date.now() + '-' + safe;
    const path = UPLOAD_DIR + name;
    const res = await api(repoPath('contents/' + path.split('/').map(encodeURIComponent).join('/')), {
      method: 'PUT',
      body: { message: 'upload ' + name, content: utf8ToB64(await fileToBase64(file)), branch: state.branch },
    });
    return '/img/uploads/' + name;
  }
  function fileToBase64(file) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result).split(',')[1] || '');
      r.onerror = () => reject(new Error('读取文件失败'));
      r.readAsDataURL(file);
    });
  }

  // ---------- 工具栏命令 ----------
  function runCmd(cmd) {
    if (cmd === 'upload') { $('img-input').click(); return; }
    if (state.vditor) {
      const map = { bold: 'bold', italic: 'italic', h2: 'headings', link: 'link', image: 'image', quote: 'quote', code: 'inline-code', codeblock: 'code', ul: 'list', ol: 'ordered-list', table: 'table', hr: 'line' };
      const el = map[cmd] && state.vditor.toolbar.elements && state.vditor.toolbar.elements[map[cmd]];
      if (el) { el.click(); return; }
    }
    switch (cmd) {
      case 'bold': wrapText('**', '**', '粗体文字'); break;
      case 'italic': wrapText('*', '*', '斜体文字'); break;
      case 'h2': insertText('\n## 标题\n'); break;
      case 'link': wrapText('[', '](https://example.com)', '链接文字'); break;
      case 'image': insertText('![](https://example.com/image.png)'); break;
      case 'quote': insertText('\n> 引用内容\n'); break;
      case 'code': wrapText('`', '`', 'code'); break;
      case 'codeblock': insertText('\n```js\n// 代码\n```\n'); break;
      case 'table': insertText('\n| 列1 | 列2 |\n| --- | --- |\n| 内容 | 内容 |\n'); break;
      case 'hr': insertText('\n---\n'); break;
      case 'ul': insertText('\n- 列表项\n'); break;
      case 'ol': insertText('\n1. 列表项\n'); break;
    }
  }

  // ---------- 主题 ----------
  function applyTheme(t) {
    document.documentElement.dataset.theme = t;
    localStorage.setItem(K.theme, t);
    if (state.vditor) { try { state.vditor.setTheme(t === 'dark' ? 'dark' : 'classic'); } catch (_) {} }
  }

  // ---------- 事件绑定 ----------
  function bind() {
    $('btn-login').addEventListener('click', doLogin);
    $('login-token').addEventListener('keydown', (e) => { if (e.key === 'Enter') doLogin(); });
    $('btn-logout').addEventListener('click', logout);
    $('btn-oauth').addEventListener('click', () => {
      const w = window.open('/auth', 'oauth', 'width=600,height=720');
      window.addEventListener('message', function h(e) {
        if (e.origin !== location.origin) return;
        if (e.data === 'authorizing:github' && e.source === w) {
          w.postMessage('authorizing:github', location.origin);
          return;
        }
        if (typeof e.data === 'string' && e.data.indexOf('authorization:github:success:') === 0) {
          try {
            const token = JSON.parse(e.data.slice('authorization:github:success:'.length)).token;
            $('login-token').value = token;
            window.removeEventListener('message', h);
            doLogin();
          } catch (_) {}
        }
      });
      return w;
    });

    $('btn-new').addEventListener('click', newPost);
    $('btn-savedraft').addEventListener('click', () => savePost(false));
    $('btn-publish').addEventListener('click', () => savePost(true));
    $('btn-del').addEventListener('click', deletePost);
    $('btn-refresh').addEventListener('click', loadTree);
    $('btn-theme').addEventListener('click', () => applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'));
    $('search').addEventListener('input', renderList);
    $('post-list').addEventListener('click', (e) => {
      const li = e.target.closest('li[data-path]');
      if (li) openPost(li.dataset.path);
    });
    $('chips-tags').addEventListener('click', (e) => {
      if (e.target.dataset.k === 'tags') { state.tags.splice(+e.target.dataset.i, 1); renderChips(); state.dirty = true; }
    });
    $('chips-cats').addEventListener('click', (e) => {
      if (e.target.dataset.k === 'cats') { state.cats.splice(+e.target.dataset.i, 1); renderChips(); state.dirty = true; }
    });
    [['f-tags-input', 'tags'], ['f-cats-input', 'cats']].forEach(([id, kind]) => {
      $(id).addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); pushCombo(kind, $(id).value); $(id).value = ''; }
        if (e.key === 'Backspace' && !$(id).value) {
          const arr = kind === 'tags' ? state.tags : state.cats;
          if (arr.length) { arr.pop(); renderChips(); state.dirty = true; }
        }
      });
    });
    ['f-title', 'f-slug', 'f-cover', 'f-date'].forEach((id) => {
      $(id).addEventListener('input', () => { state.dirty = true; updateFoot(); scheduleDraft(); });
    });
    $('body').addEventListener('input', () => { updateGutter(); onBodyChange(); updateFoot(); });
    $('body').addEventListener('scroll', () => { $('gutter').scrollTop = $('body').scrollTop; });
    $('body').addEventListener('keydown', (e) => {
      if (e.key === 'Tab') { e.preventDefault(); insertText('  '); }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') { e.preventDefault(); wrapText('**', '**', '粗体文字'); }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'i') { e.preventDefault(); wrapText('*', '*', '斜体文字'); }
    });
    $('toolbar').addEventListener('click', (e) => {
      const b = e.target.closest('.tb[data-cmd]');
      if (b) runCmd(b.dataset.cmd);
    });
    document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => {
      document.querySelectorAll('.tab').forEach((x) => x.classList.remove('active'));
      t.classList.add('active');
      state.tab = t.dataset.tab;
      const area = $('edit-area');
      area.className = 'edit-area' + (state.tab === 'write' ? ' only-write' : state.tab === 'preview' ? ' only-preview' : '');
      renderPreview();
    }));
    $('img-input').addEventListener('change', async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      try { insertText('![](' + await uploadImage(f) + ')'); toast('图片已上传'); }
      catch (err) { toast('上传失败：' + err.message, true); }
      e.target.value = '';
    });
    document.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        savePost(!e.shiftKey); // Ctrl+S 发布，Ctrl+Shift+S 存草稿
      }
    });
    window.addEventListener('beforeunload', (e) => {
      if (state.dirty) { e.preventDefault(); e.returnValue = ''; }
    });
    window.addEventListener('message', (e) => {
      if (e.origin !== location.origin) return;
      if (typeof e.data === 'string' && e.data.indexOf('authorization:github:error:') === 0) {
        toast('GitHub 授权失败', true);
      }
    });
  }

  // ---------- 启动 ----------
  readSaved();
  bind();
  checkOAuthConfig();
  if (state.token && state.repo) doLogin();
})();
