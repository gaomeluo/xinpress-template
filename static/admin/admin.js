/* 新页 XinPress · 仿 WordPress 核心 CMS 后台（零依赖原生 JS） */
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const api = async (path, opts = {}) => {
  const r = await fetch(path, { credentials: 'same-origin', headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) }, ...opts });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || ('HTTP ' + r.status));
  return d;
};
const toast = (msg) => { const t = $('toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast._t); toast._t = setTimeout(() => t.hidden = true, 2600); };
let state = { status: {}, files: [], siteCfg: null, postCache: null };

/* ---------- 启动 ---------- */
async function boot() {
  try { state.status = await api('/api/auth/status'); }
  catch (e) { showGate(); return showGateError('无法连接后端：' + e.message); }
  configGate();
  if (state.status.loggedIn) enterApp(); else showGate();
}
function configGate() {
  const init = !state.status.initialized;
  $('gate-title').textContent = init ? '创建管理员账号' : '登录后台';
  $('gate-sub').textContent = init ? '首次使用：设置管理员用户名和密码，之后即可管理站点' : '使用管理员账号密码登录，无需 GitHub 令牌';
  $('g-submit-text').textContent = init ? '创建并进入' : '登录';
  $('g-pass').placeholder = init ? '至少 8 位密码' : '请输入密码';
  $('gate-tip').textContent = init ? '账号密码经 PBKDF2 加密存于 Cloudflare KV' : '新页 XinPress · 内容管理';
  // 仅在演示站显示体验账号，客户自建站不会出现
  const isDemo = location.hostname === 'web.inurl.link';
  $('gate-demo').hidden = !(isDemo && !init);
}
function showGateError(msg) { $('gate-err').textContent = msg; $('gate-err').hidden = false; }
function showGate() {
  $('gate').hidden = false; $('gate').style.display = 'flex';
  $('app').hidden = true; $('app').style.display = 'none';
}
function enterApp() {
  $('gate').hidden = true; $('gate').style.display = 'none';
  $('app').hidden = false; $('app').style.display = 'block';
  $('who').textContent = state.status.username || '';
  navigate('dashboard');
}

$('g-eye').addEventListener('click', () => {
  const p = $('g-pass');
  const show = p.type === 'password';
  p.type = show ? 'text' : 'password';
  $('g-eye').textContent = show ? '隐藏' : '显示';
  $('g-eye').setAttribute('aria-label', show ? '隐藏密码' : '显示密码');
});
$('g-fill').addEventListener('click', () => {
  $('g-user').value = '825370356@qq.com';
  $('g-pass').value = 'gaomeluo168+';
  $('gate-err').hidden = true;
  $('g-user').focus();
});

$('gate-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('gate-err').hidden = true;
  const init = !state.status.initialized;
  const username = $('g-user').value.trim();
  const password = $('g-pass').value;
  if (!username) return showGateError('请输入用户名');
  if (!password) return showGateError('请输入密码');
  if (init && password.length < 8) return showGateError('密码至少需要 8 位');
  const btn = $('g-submit'), label = $('g-submit-text');
  btn.disabled = true; label.textContent = init ? '创建中…' : '登录中…';
  try {
    await api(init ? '/api/auth/setup' : '/api/auth/login', { method: 'POST', body: JSON.stringify({ username, password }) });
    // 登录后状态立即回读，确保 Cookie 已生效
    let attempts = 0;
    do {
      state.status = await api('/api/auth/status');
      if (state.status.loggedIn) break;
      await new Promise((r) => setTimeout(r, 300));
    } while (++attempts < 4);
    if (!state.status.loggedIn) throw new Error('会话未生效，请重试');
    configGate(); enterApp();
  } catch (err) { showGateError(err.message); }
  finally { btn.disabled = false; label.textContent = init ? '创建并进入' : '登录'; }
});
$('btn-logout').addEventListener('click', async () => {
  await api('/api/auth/logout', { method: 'POST' });
  state.status = await api('/api/auth/status');
  configGate(); showGate();
});

/* ---------- 导航 ---------- */
async function navigate(view) {
  document.querySelectorAll('.menu').forEach((m) => m.classList.toggle('active', m.dataset.view === view));
  const main = $('main');
  main.innerHTML = '<p class="muted">加载中…</p>';
  try {
    if (!state.files.length) await loadTree();
    if (['site', 'themes', 'migrate'].includes(view) && !state.siteCfg) await loadSiteCfg();
    const views = {
      dashboard: viewDashboard, posts: () => viewList('posts'), pages: () => viewList('pages'),
      'new-post': () => viewEditor('posts', null), media: viewMedia, themes: viewThemes,
      site: viewSite, migrate: viewMigrate, settings: viewSettings
    };
    await (views[view] || viewDashboard)();
  } catch (e) { main.innerHTML = `<div class="err">${esc(e.message)}</div>`; }
}
document.querySelectorAll('.menu').forEach((m) => m.addEventListener('click', () => navigate(m.dataset.view)));

async function loadTree() { const d = await api('/api/content'); state.files = d.files || []; }
async function loadPosts(force = false) {
  if (!force && state.postCache) return state.postCache;
  const d = await api('/api/posts');
  state.postCache = d;
  return d;
}
async function loadSiteCfg() {
  const f = state.files.find((x) => x.path === 'data/site.json');
  if (!f) throw new Error('缺少 data/site.json');
  const d = await api('/api/content/data/site.json');
  state.siteCfg = { sha: d.sha, data: JSON.parse(d.content) };
}
async function saveSiteCfg(msg) {
  await api('/api/content/data/site.json', {
    method: 'PUT', body: JSON.stringify({ content: JSON.stringify(state.siteCfg.data, null, 2), sha: state.siteCfg.sha, message: msg || '更新站点设置' })
  });
  await loadTree(); await loadSiteCfg();
}

/* ---------- front matter 解析 ---------- */
function parsePost(content) {
  const m = content.match(/^---\s*\n([\s\S]*?)\n---\s*\n?([\s\S]*)$/);
  if (!m) return { meta: {}, body: content };
  const meta = {};
  for (const line of m[1].split('\n')) {
    const kv = line.match(/^([a-zA-Z0-9_-]+):\s*(.*)$/);
    if (!kv) continue;
    let v = kv[2].trim().replace(/^["']|["']$/g, '');
    if (v.startsWith('[')) { try { v = JSON.parse(v.replace(/'/g, '"')); } catch (_) { v = []; } }
    meta[kv[1]] = v;
  }
  return { meta, body: m[2] };
}
function buildPost(meta, body) {
  const fmt = (v) => Array.isArray(v) ? JSON.stringify(v) : (/[:\n"']/.test(String(v)) ? '"' + String(v).replace(/"/g, '\\"') + '"' : String(v));
  const fm = Object.entries(meta).filter(([, v]) => v !== undefined && v !== '' && !(Array.isArray(v) && !v.length))
    .map(([k, v]) => k + ': ' + fmt(v)).join('\n');
  return '---\n' + fm + '\n---\n\n' + body.trim() + '\n';
}
const listMd = (dir) => state.files.filter((f) => f.path.startsWith(dir) && f.path.endsWith('.md'));

/* ---------- 仪表盘 ---------- */
async function viewDashboard() {
  const posts = listMd('content/posts/').length, pages = listMd('content/pages/').length;
  const media = state.files.filter((f) => f.path.startsWith('static/uploads/')).length;
  const theme = state.siteCfg?.data?.theme || 'corporate';
  const themeName = { corporate: '企业官网', blog: '个人博客', landing: '单页落地' }[theme] || theme;
  $('main').innerHTML = `
    <h1>仪表盘</h1>
    <div class="card-grid">
      <div class="stat-card"><div class="n">${posts}</div><div class="l">文章</div></div>
      <div class="stat-card"><div class="n">${pages}</div><div class="l">页面</div></div>
      <div class="stat-card"><div class="n">${media}</div><div class="l">媒体文件</div></div>
      <div class="stat-card"><div class="n" style="font-size:18px">${esc(themeName)}</div><div class="l">当前主题</div></div>
    </div>
    <div class="panel" style="margin-top:18px">
      <h2>快捷操作</h2>
      <div class="actions" style="margin-top:0">
        <button class="btn btn-primary" onclick="window.__nav('new-post')">✎ 写新文章</button>
        <button class="btn" onclick="window.__nav('media')">🖼 上传图片</button>
        <button class="btn" onclick="window.__nav('themes')">🎨 切换主题</button>
        <button class="btn" onclick="window.__nav('migrate')">📥 迁移老站</button>
        <a class="btn" href="/" target="_blank">↗ 查看站点</a>
      </div>
    </div>
    <div class="panel" id="dash-recent"><h2>最近文章</h2>${recentTable(6)}</div>
    <div class="panel"><h2>当前状态</h2>
      <p class="muted" style="margin:0">仓库：<code>${esc(state.status.repo || '未配置')}</code> · 保存后自动触发 Cloudflare Pages 重建，约 1 分钟生效。</p>
    </div>`;
  try { const d = await loadPosts(); $('dash-recent').innerHTML = '<h2>最近文章</h2>' + recentTable(6, d); } catch (_) {}
}

function recentTable(limit = 6, data = null) {
  const rows = ((data && data.posts) || state.postCache?.posts || []).slice(0, limit);
  if (!rows.length) return '<p class="muted">加载中…</p>';
  return `<table><thead><tr><th>标题</th><th>日期</th><th>状态</th><th>操作</th></tr></thead><tbody>
    ${rows.map((r) => `<tr>
      <td><b>${esc(r.title)}</b><br><span class="muted" style="font-size:11px">${esc(r.path)}</span></td>
      <td>${esc(String(r.date).slice(0, 10))}</td>
      <td><span class="badge ${r.draft ? 'draft' : 'pub'}">${r.draft ? '草稿' : '已发布'}</span></td>
      <td><div class="row-actions"><button class="btn btn-sm" onclick="window.__edit('posts', '${encodeURIComponent(r.path)}')">编辑</button></div></td>
    </tr>`).join('')}
  </tbody></table>`;
}

/* ---------- 文章 / 页面列表 ---------- */
async function viewList(dir) {
  const label = dir === 'posts' ? '文章' : '页面';
  $('main').innerHTML = `<h1>${label} <button class="btn btn-primary btn-sm" style="margin-left:10px" onclick="window.__nav('${dir === 'posts' ? 'new-post' : 'pages'}')">+ 新建</button></h1>
    <div class="panel"><p class="muted">加载中…</p></div>`;
  let rows = [];
  try {
    const d = await loadPosts();
    rows = dir === 'posts' ? d.posts : d.pages;
  } catch (e) {
    // 批量接口异常时回退到逐文件读取（带失败容忍）
    const files = listMd(dir + '/');
    const res = await Promise.all(files.map(async (f) => {
      try {
        const d = await api('/api/content/' + f.path);
        const { meta } = parsePost(d.content);
        return { path: f.path, sha: d.sha, title: meta.title || f.path, date: meta.date || '', draft: meta.draft === true || meta.draft === 'true', slug: meta.slug || '' };
      } catch (_) { return null; }
    }));
    rows = res.filter(Boolean);
  }
  rows.sort((a, b) => String(b.date).localeCompare(String(a.date)));
  $('main').innerHTML = `
    <h1>${label} <span class="muted" style="font-size:14px;font-weight:400;margin-left:8px">共 ${rows.length} 篇</span>
      <button class="btn btn-primary btn-sm" style="margin-left:10px" onclick="window.__nav('${dir === 'posts' ? 'new-post' : 'pages'}')">+ 新建</button></h1>
    <div class="panel">
      <div style="margin-bottom:12px"><input id="list-search" type="text" placeholder="搜索标题或路径…" style="max-width:320px"></div>
      <div id="list-body">${postTable(dir, rows)}</div>
    </div>`;
  const input = $('list-search');
  if (input) input.addEventListener('input', () => {
    const q = input.value.trim().toLowerCase();
    $('list-body').innerHTML = postTable(dir, rows.filter((r) => !q || (r.title + ' ' + r.path).toLowerCase().includes(q)));
  });
}

function postTable(dir, rows) {
  return rows.length ? `<table><thead><tr><th>标题</th><th>日期</th><th>状态</th><th>操作</th></tr></thead><tbody>
    ${rows.map((r) => `<tr>
      <td><b>${esc(r.title)}</b><br><span class="muted" style="font-size:11px">${esc(r.path)}</span></td>
      <td>${esc(String(r.date).slice(0, 10))}</td>
      <td><span class="badge ${r.draft ? 'draft' : 'pub'}">${r.draft ? '草稿' : '已发布'}</span></td>
      <td><div class="row-actions">
        <button class="btn btn-sm" onclick="window.__edit('${dir}', '${encodeURIComponent(r.path)}')">编辑</button>
        <button class="btn btn-sm" onclick="window.__toggle('${encodeURIComponent(r.path)}', '${encodeURIComponent(r.sha)}', ${r.draft})">${r.draft ? '发布' : '转草稿'}</button>
        <button class="btn btn-sm btn-danger" onclick="window.__del('${encodeURIComponent(r.path)}', '${encodeURIComponent(r.sha)}')">删除</button>
      </div></td></tr>`).join('')}
  </tbody></table>` : '<p class="muted">暂无内容，点右上角新建。</p>';
}

/* ---------- 编辑器 ---------- */
let editorCtx = null;
async function viewEditor(dir, path) {
  let meta = { title: '', date: new Date().toISOString().slice(0, 10) + 'T12:00:00+08:00', slug: '', categories: ['随笔'], tags: [], cover: '', draft: false };
  let body = '', sha = null;
  if (path) {
    const d = await api('/api/content/' + path);
    const p = parsePost(d.content);
    meta = { ...meta, ...p.meta }; body = p.body; sha = d.sha;
  }
  editorCtx = { dir, path, sha, meta };
  $('main').innerHTML = `
    <h1>${path ? '编辑' : '新建'}${dir === 'posts' ? '文章' : '页面'}</h1>
    <div class="panel">
      <label>标题</label><input id="e-title" type="text" value="${esc(meta.title)}" placeholder="请输入标题">
      <div class="form-row">
        <div><label>Slug（URL 标识）</label><input id="e-slug" type="text" value="${esc(meta.slug)}" placeholder="留空自动生成"></div>
        <div><label>日期</label><input id="e-date" type="text" value="${esc(meta.date)}"></div>
      </div>
      <div class="form-row">
        <div><label>分类（逗号分隔）</label><input id="e-cats" type="text" value="${esc(Array.isArray(meta.categories) ? meta.categories.join(', ') : meta.categories)}"></div>
        <div><label>标签（逗号分隔）</label><input id="e-tags" type="text" value="${esc(Array.isArray(meta.tags) ? meta.tags.join(', ') : meta.tags)}"></div>
      </div>
      <label>封面图 URL</label><input id="e-cover" type="text" value="${esc(meta.cover || '')}" placeholder="可留空，或从媒体库复制">
      <div class="checkbox"><input id="e-draft" type="checkbox" ${meta.draft === true || meta.draft === 'true' ? 'checked' : ''}><label for="e-draft" style="margin:0">保存为草稿（不发布上线）</label></div>
    </div>
    <div class="panel">
      <div class="toolbar" id="e-toolbar">
        <button data-cmd="bold">B 加粗</button><button data-cmd="italic">I 斜体</button>
        <button data-cmd="h2">H2</button><button data-cmd="link">链接</button>
        <button data-cmd="image">图片</button><button data-cmd="code">代码</button>
        <button data-cmd="quote">引用</button><button data-cmd="ul">列表</button>
        <button data-cmd="table">表格</button>
      </div>
      <div class="editor-grid">
        <textarea id="e-body" class="md-area" placeholder="用 Markdown 写作…">${esc(body)}</textarea>
        <div id="e-preview" class="preview"></div>
      </div>
      <div class="actions">
        <button class="btn btn-primary" id="e-save">保存</button>
        <button class="btn" onclick="window.__nav('${dir === 'posts' ? 'posts' : 'pages'}')">返回列表</button>
      </div>
    </div>`;
  const ta = $('e-body'), pv = $('e-preview');
  const render = () => { pv.innerHTML = miniMd(ta.value); };
  ta.addEventListener('input', render); render();
  $('e-toolbar').addEventListener('click', (e) => {
    const cmd = e.target.dataset.cmd; if (!cmd) return;
    const insert = { bold: ['**', '**', '加粗'], italic: ['*', '*', '斜体'], h2: ['## ', '', '标题'], link: ['[', '](https://)', '链接文字'], image: ['![', '](https://)', '图片说明'], code: ['`', '`', '代码'], quote: ['> ', '', '引用'], ul: ['- ', '', '列表项'], table: ['| 列1 | 列2 |\n| --- | --- |\n| ', ' |  |\n', '内容'] }[cmd];
    const s = ta.selectionStart, t = ta.selectionEnd, sel = ta.value.slice(s, t) || insert[2];
    ta.value = ta.value.slice(0, s) + insert[0] + sel + insert[1] + ta.value.slice(t);
    ta.focus(); render();
  });
  $('e-save').addEventListener('click', async () => {
    const title = $('e-title').value.trim();
    if (!title) return toast('请填写标题');
    const slug = $('e-slug').value.trim() || slugify(title) || ('post-' + Date.now());
    const cats = splitList($('e-cats').value), tags = splitList($('e-tags').value);
    const meta2 = {
      title, date: $('e-date').value.trim(), slug, categories: cats, tags,
      cover: $('e-cover').value.trim(), draft: $('e-draft').checked
    };
    if (editorCtx.meta.url) meta2.url = editorCtx.meta.url; // 保留迁移文章的原始 URL
    const content = buildPost(meta2, ta.value);
    const path = `${dir}/${slug}.md`;
    try {
      await api('/api/content/' + path, { method: 'PUT', body: JSON.stringify({ content, sha, message: (path ? 'Update ' : 'Create ') + title }) });
      toast('已保存，约 1 分钟后生效');
      state.postCache = null;
      await loadTree();
      navigate(dir === 'posts' ? 'posts' : 'pages');
    } catch (err) { toast('保存失败：' + err.message); }
  });
}
const splitList = (s) => (s || '').split(/[,，]/).map((x) => x.trim()).filter(Boolean);
const slugify = (s) => s.toLowerCase().replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
window.__edit = (dir, path) => viewEditor(dir, decodeURIComponent(path));
window.__nav = navigate;

window.__toggle = async (path, sha, wasDraft) => {
  path = decodeURIComponent(path); sha = decodeURIComponent(sha);
  try {
    const d = await api('/api/content/' + path);
    const p = parsePost(d.content);
    p.meta.draft = !wasDraft;
    await api('/api/content/' + path, { method: 'PUT', body: JSON.stringify({ content: buildPost(p.meta, p.body), sha: d.sha, message: (wasDraft ? 'Publish ' : 'Unpublish ') + path }) });
    toast(wasDraft ? '已发布' : '已转为草稿');
    state.postCache = null;
    await loadTree(); navigate('posts');
  } catch (e) { toast(e.message); }
};
window.__del = async (path, sha) => {
  path = decodeURIComponent(path); sha = decodeURIComponent(sha);
  if (!confirm('确定删除 ' + path + '？此操作会提交一次删除 commit。')) return;
  try {
    await api('/api/content/' + path + '?sha=' + encodeURIComponent(sha), { method: 'DELETE' });
    toast('已删除'); state.postCache = null; await loadTree(); navigate('posts');
  } catch (e) { toast(e.message); }
};

/* 极简 Markdown 预览 */
function miniMd(src) {
  let h = esc(src);
  h = h.replace(/```([\s\S]*?)```/g, '<pre>$1</pre>')
    .replace(/^### (.*)$/gm, '<h3>$1</h3>').replace(/^## (.*)$/gm, '<h2>$1</h2>').replace(/^# (.*)$/gm, '<h1>$1</h1>')
    .replace(/!\[([^\]]*)\]\(([^)]+)\)/g, '<img src="$2" alt="$1">')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank">$1</a>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/^> (.*)$/gm, '<blockquote>$1</blockquote>').replace(/^- (.*)$/gm, '<li>$1</li>')
    .replace(/\n\n/g, '</p><p>');
  return '<p>' + h + '</p>';
}

/* ---------- 媒体库 ---------- */
async function viewMedia() {
  const imgs = state.files.filter((f) => f.path.startsWith('static/uploads/') && /\.(png|jpe?g|gif|webp|svg|avif)$/i.test(f.path));
  $('main').innerHTML = `
    <h1>媒体库</h1>
    <div class="upload-zone" id="up-zone">点击选择图片上传（PNG / JPG / WebP / GIF / SVG，≤4MB）<br><input type="file" id="up-file" accept="image/*" hidden></div>
    <div class="panel"><h2>已上传（${imgs.length}）</h2>
      <div class="media-grid">
        ${imgs.map((f) => `<div class="media-item"><img src="/${esc(f.path)}" alt="" loading="lazy"><div class="cap">/${esc(f.path)}<br><button class="btn btn-sm" style="margin-top:4px" onclick="window.__copy('/${esc(f.path)}')">复制地址</button></div></div>`).join('') || '<p class="muted">暂无图片</p>'}
      </div>
    </div>`;
  $('up-zone').addEventListener('click', () => $('up-file').click());
  $('up-file').addEventListener('change', async (e) => {
    const file = e.target.files[0]; if (!file) return;
    toast('上传中…');
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const d = await api('/api/media', { method: 'POST', body: JSON.stringify({ dataUrl: reader.result, name: file.name.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9_-]/g, '') }) });
        toast('上传成功：' + d.url); await loadTree(); navigate('media');
      } catch (err) { toast('上传失败：' + err.message); }
    };
    reader.readAsDataURL(file);
  });
}
window.__copy = (url) => { navigator.clipboard?.writeText('![](' + location.origin + url + ')'); toast('已复制 Markdown 图片语法'); };

/* ---------- 主题切换 ---------- */
async function viewThemes() {
  const cur = state.siteCfg.data.theme || 'corporate';
  const themes = [
    { id: 'corporate', name: '企业官网', desc: '大气首屏、数据指标、服务卡片、行动号召，适合公司与产品' },
    { id: 'blog', name: '个人博客', desc: '清爽阅读、文章列表、作者侧栏与分类，适合长期写作' },
    { id: 'landing', name: '单页落地', desc: '个人主页 / 作品集，问候、简介、经历时间线、联系方式' }
  ];
  $('main').innerHTML = `
    <h1>外观 · 主题</h1>
    <p class="muted">点击卡片切换，全站自适应；保存后约 1 分钟重建生效。主题内容可在「站点设置」里替换图文。</p>
    <div class="theme-grid">
      ${themes.map((t) => `<div class="theme-card theme-${t.id} ${cur === t.id ? 'active' : ''}" data-t="${t.id}">
        <div class="theme-thumb"><div class="bar"></div><div class="big"></div><div class="line"></div><div class="line" style="width:70%"></div></div>
        <div class="theme-info"><b>${t.name} ${cur === t.id ? '✓ 当前' : ''}</b><span>${t.desc}</span></div>
      </div>`).join('')}
    </div>`;
  document.querySelectorAll('.theme-card').forEach((card) => card.addEventListener('click', async () => {
    const t = card.dataset.t;
    if (t === state.siteCfg.data.theme) return toast('已在使用该主题');
    state.siteCfg.data.theme = t;
    try { await saveSiteCfg('Switch theme to ' + t); toast('主题已切换，约 1 分钟后生效'); navigate('themes'); }
    catch (e) { toast('切换失败：' + e.message); }
  }));
}

/* ---------- 站点设置（含三套主题的图文替换） ---------- */
async function viewSite() {
  const d = state.siteCfg.data;
  const field = (path, label, val, type = 'text') => `<label>${esc(label)}</label><input data-k="${path}" type="${type}" value="${esc(val ?? '')}">`;
  $('main').innerHTML = `
    <h1>站点设置</h1>
    <div class="panel"><h2>基础信息</h2>
      ${field('site.name', '站点名称', d.site.name)}
      ${field('site.description', '站点描述', d.site.description)}
      ${field('site.footer', '页脚版权', d.site.footer)}
      ${field('site.icp', 'ICP 备案号（可留空）', d.site.icp)}
      ${field('site.logo', 'Logo 图片 URL（可留空）', d.site.logo)}
    </div>
    <div class="panel"><h2>企业官网主题内容</h2>
      ${field('corporate.hero.eyebrow', '首屏标签', d.corporate.hero.eyebrow)}
      ${field('corporate.hero.title', '首屏主标题', d.corporate.hero.title)}
      ${field('corporate.hero.subtitle', '首屏副标题', d.corporate.hero.subtitle)}
      ${field('corporate.hero.image', '首屏配图 URL（留空用内置示意图）', d.corporate.hero.image)}
      ${field('corporate.cta.title', '底部行动区标题', d.corporate.cta.title)}
      ${field('corporate.cta.subtitle', '底部行动区说明', d.corporate.cta.subtitle)}
      <div class="form-row">
        ${field('corporate.cta.button_text', '按钮文字', d.corporate.cta.button_text)}
        ${field('corporate.cta.button_url', '按钮链接', d.corporate.cta.button_url)}
      </div>
    </div>
    <div class="panel"><h2>个人博客主题内容</h2>
      ${field('blog.author', '作者名', d.blog.author)}
      ${field('blog.bio', '作者简介', d.blog.bio)}
      ${field('blog.avatar', '头像 URL', d.blog.avatar)}
    </div>
    <div class="panel"><h2>单页落地主题内容（图文可替换）</h2>
      ${field('landing.logo', 'Logo 图片 URL', d.landing.logo)}
      ${field('landing.hero.greeting', '问候语', d.landing.hero.greeting)}
      ${field('landing.hero.name_prefix', '自我介绍前缀', d.landing.hero.name_prefix)}
      ${field('landing.hero.name', '名字', d.landing.hero.name)}
      ${field('landing.hero.intro', '一句话介绍', d.landing.hero.intro)}
      ${field('landing.hero.avatar', '头像 / 主图 URL', d.landing.hero.avatar)}
      ${field('landing.about.title', '关于区标题', d.landing.about.title)}
      ${field('landing.about.body', '关于区正文', d.landing.about.body)}
      ${field('landing.about.image', '关于区配图 URL', d.landing.about.image)}
      ${field('landing.contact.email', '联系邮箱', d.landing.contact.email)}
      ${field('landing.contact.note', '联系说明', d.landing.contact.note)}
    </div>
    <div class="actions"><button class="btn btn-primary" id="site-save">保存全部设置</button></div>`;
  $('site-save').addEventListener('click', async () => {
    document.querySelectorAll('[data-k]').forEach((el) => setPath(state.siteCfg.data, el.dataset.k, el.value));
    try { await saveSiteCfg('Update site settings'); toast('设置已保存，约 1 分钟后生效'); }
    catch (e) { toast('保存失败：' + e.message); }
  });
}
function setPath(obj, path, val) {
  const keys = path.split('.'); let o = obj;
  for (let i = 0; i < keys.length - 1; i++) o = o[keys[i]];
  o[keys[keys.length - 1]] = val;
}

/* ---------- 网站迁移 ---------- */
async function viewMigrate() {
  $('main').innerHTML = `
    <h1>网站迁移向导</h1>
    <div class="panel">
      <h2>把老站内容搬到新页</h2>
      <p class="muted">输入你自己的老站网址，自动抓取文章正文与图片转成 Markdown，并<strong>保留原有 URL 路径</strong>；把老域名 CNAME 指向本站即可实现访客网址不变。</p>
      <label>老站网址</label><input id="m-url" type="text" placeholder="https://your-old-site.com/">
      <div class="form-row">
        <div><label>迁移模式</label><select id="m-mode"><option value="single">单篇文章</option><option value="sitemap">从 sitemap 批量迁移</option></select></div>
        <div><label>批量上限（仅 sitemap 模式）</label><input id="m-limit" type="text" value="30"></div>
      </div>
      <div class="actions"><button class="btn btn-primary" id="m-go">开始迁移</button></div>
      <div id="m-out" style="margin-top:16px"></div>
    </div>`;
  $('m-go').addEventListener('click', async () => {
    const out = $('m-out');
    out.innerHTML = '<p class="muted">正在抓取并转换，请稍候…</p>';
    try {
      const d = await api('/api/migrate', {
        method: 'POST', body: JSON.stringify({ url: $('m-url').value.trim(), mode: $('m-mode').value, limit: +$('m-limit').value || 30 })
      });
      await loadTree();
      out.innerHTML = `<div class="panel"><h2>迁移结果：成功 ${d.results.filter((x) => x.ok).length} / ${d.total}</h2>
        <table><thead><tr><th>原标题 / 网址</th><th>状态</th><th>保留路径</th></tr></thead><tbody>
        ${d.results.map((r) => `<tr><td>${esc(r.title || r.url)}<br><span class="muted" style="font-size:11px">${esc(r.url)}</span></td>
          <td>${r.ok ? '<span class="badge pub">成功</span>' : '<span class="badge draft">失败</span>'}</td>
          <td>${esc(r.path || r.error || '')}</td></tr>`).join('')}
        </tbody></table></div>`;
      toast('迁移完成');
    } catch (e) { out.innerHTML = `<div class="err">${esc(e.message)}</div>`; }
  });
}

/* ---------- 账号设置 ---------- */
async function viewSettings() {
  $('main').innerHTML = `
    <h1>账号设置</h1>
    <div class="panel"><h2>修改密码</h2>
      <label>原密码</label><input id="s-old" type="password">
      <label>新密码（至少 8 位）</label><input id="s-new" type="password">
      <div class="actions"><button class="btn btn-primary" id="s-save">更新密码</button></div>
    </div>
    <div class="panel"><h2>部署信息</h2>
      <p class="muted" style="margin:0">仓库：<code>${esc(state.status.repo || '未配置')}</code><br>
      服务端凭证由环境变量提供，浏览器端无需任何令牌。修改密码后需重新登录。</p>
    </div>`;
  $('s-save').addEventListener('click', async () => {
    try {
      await api('/api/auth/password', { method: 'POST', body: JSON.stringify({ oldPassword: $('s-old').value, newPassword: $('s-new').value }) });
      toast('密码已更新，请重新登录');
      state.status = await api('/api/auth/status'); configGate(); showGate();
    } catch (e) { toast('修改失败：' + e.message); }
  });
}

boot();
