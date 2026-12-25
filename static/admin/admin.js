/* 新页 XinPress · 仿 WordPress 核心 CMS 后台（零依赖原生 JS） */
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const api = async (path, opts = {}) => {
  const r = await fetch(path, { credentials: 'same-origin', headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) }, ...opts });
  const d = await r.json().catch(() => ({}));
  if (r.status === 401) {
    state.status = { ...state.status, loggedIn: false };
    showGate();
    toast('登录已过期，请重新登录');
    throw new Error('登录已过期，请重新登录');
  }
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
    if (['site', 'themes', 'migrate', 'new-post', 'categories'].includes(view) && !state.siteCfg) await loadSiteCfg();
    const views = {
      dashboard: viewDashboard, posts: () => viewList('posts'), pages: () => viewList('pages'),
      'new-post': () => viewEditor(state.newDir || 'posts', null), categories: viewCategories,
      media: viewMedia, themes: viewThemes,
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
  $('main').innerHTML = `<h1>${label} <button class="btn btn-primary btn-sm" style="margin-left:10px" onclick="window.__new('${dir}')">+ 新建</button></h1>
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
      <button class="btn btn-primary btn-sm" style="margin-left:10px" onclick="window.__new('${dir}')">+ 新建</button></h1>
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
const normalizeCats = (raw) => (Array.isArray(raw) ? raw : []).map((c) =>
  typeof c === 'string' ? { slug: c, title: c } : { slug: String(c.slug || ''), title: String(c.title || c.slug || '') }
).filter((c) => c.slug);

async function collectTaxonomies() {
  let posts = [], pages = [];
  try { const d = await loadPosts(); posts = d.posts || []; pages = d.pages || []; } catch (_) {}
  const cats = normalizeCats(state.siteCfg?.data?.taxonomies?.categories);
  const tags = new Set();
  [...posts, ...pages].forEach((p) => { (p.tags || []).forEach((x) => tags.add(x)); });
  return { cats, tags: [...tags].filter(Boolean).sort() };
}

const ICO = {
  undo: '<path d="M3 7v6h6"/><path d="M3.5 13a9 9 0 1 0 2.6-6.4L3 9"/>',
  redo: '<path d="M21 7v6h-6"/><path d="M20.5 13a9 9 0 1 1-2.6-6.4L21 9"/>',
  bold: '<path d="M6 4h7a4 4 0 0 1 0 8H6z"/><path d="M6 12h8a4 4 0 0 1 0 8H6z"/>',
  italic: '<path d="M19 4h-9M14 20H5M15 4 9 20"/>',
  strike: '<path d="M4 12h16"/><path d="M17 7c-.7-1.8-2.3-3-4.5-3C9.5 4 8 5.8 8 8c0 1.4.7 2.5 2 3.2"/><path d="M16 13.8c1.2.7 2 1.8 2 3.2 0 2.2-1.6 4-4.5 4-2.2 0-3.9-1.1-4.6-3"/>',
  code: '<path d="m8 8-4 4 4 4M16 8l4 4-4 4M14 4l-4 16"/>',
  quote: '<path d="M4 7h7v6H7l-1 4H4zM14 7h7v6h-4l-1 4h-2z"/>',
  ul: '<path d="M9 6h12M9 12h12M9 18h12"/><circle cx="4" cy="6" r="1.2"/><circle cx="4" cy="12" r="1.2"/><circle cx="4" cy="18" r="1.2"/>',
  ol: '<path d="M10 6h11M10 12h11M10 18h11"/><path d="M4 5h2v4M4 12h2l-2 3h2"/>',
  task: '<rect x="3" y="4" width="6" height="6" rx="1"/><path d="m4.5 7 1.3 1.3L8 6"/><path d="M12 7h9M3 17h2l2-2M11 17h10"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.5.5l2-2a5 5 0 0 0-7-7l-1.2 1.2"/><path d="M14 11a5 5 0 0 0-7.5-.5l-2 2a5 5 0 0 0 7 7l1.2-1.2"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="m21 16-5-5-5 5-3-3-5 5"/>',
  table: '<rect x="3" y="4" width="18" height="16" rx="1"/><path d="M3 10h18M3 15h18M9 4v16M15 4v16"/>',
  hr: '<path d="M3 12h18"/><path d="M6 8h12M6 16h12" opacity=".35"/>',
  upload: '<path d="M12 16V4m0 0-4 4m4-4 4 4"/><path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/>',
  full: '<path d="M8 3H3v5M16 3h5v5M8 21H3v-5M16 21h5v-5"/>',
  split: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M12 4v16"/>',
  write: '<rect x="3" y="4" width="18" height="16" rx="2"/>',
  eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/>'
};
const icoSvg = (cmd) => `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${ICO[cmd] || ''}</svg>`;
const btnIco = (cmd, title, label = '') => `<button type="button" class="ed-btn" data-cmd="${cmd}" title="${title}">${icoSvg(cmd)}${label ? '<span>' + label + '</span>' : ''}</button>`;
const modeBtn = (cmd, mode, title) => `<button type="button" class="ed-btn" data-mode="${mode}" title="${title}">${icoSvg(cmd)}</button>`;

async function viewEditor(dir, path) {
  let meta = { title: '', date: new Date().toISOString().slice(0, 10) + 'T12:00:00+08:00', slug: '', categories: [], tags: [], cover: '', draft: false };
  let body = '', sha = null;
  if (path) {
    const d = await api('/api/content/' + path);
    const p = parsePost(d.content);
    meta = { ...meta, ...p.meta }; body = p.body; sha = d.sha;
  }
  const tax = await collectTaxonomies();
  const selCats = Array.isArray(meta.categories) ? meta.categories : (meta.categories ? [meta.categories] : []);
  const selTags = Array.isArray(meta.tags) ? meta.tags : (meta.tags ? [meta.tags] : []);
  const picked = new Set(selTags);
  editorCtx = { dir, path, sha, meta };

  $('main').innerHTML = `
    <div class="ed-top"><div><h1>${path ? '编辑文章' : '新建文章'}</h1><p class="muted">Markdown 写作 · 保存即自动发布</p></div>
      <div class="ed-top-actions"><span id="ed-save-state" class="ed-save-state"></span>
        <button class="btn btn-primary" id="e-save">保存文章</button>
        <button class="btn" onclick="window.__nav('${dir === 'posts' ? 'posts' : 'pages'}')">返回列表</button></div>
    </div>
    <div class="editor-shell" id="editor-shell">
      <div class="panel ed-meta">
        <input id="e-title" class="ed-title" type="text" value="${esc(meta.title)}" placeholder="在这里输入文章标题…">
        <div class="ed-meta-grid">
          <div><label>Slug（URL 标识）</label><input id="e-slug" type="text" value="${esc(meta.slug)}" placeholder="留空自动生成"></div>
          <div><label>发布日期</label><input id="e-date" type="text" value="${esc(meta.date)}"></div>
          <div><label>分类</label><select id="e-cats"><option value="">未分类</option>${tax.cats.map((c) => `<option value="${esc(c.slug)}" ${selCats.includes(c.slug) ? 'selected' : ''}>${esc(c.title)}</option>`).join('')}</select></div>
          <div><label>缩略图（留空自动取正文首图，无图用默认封面）</label>
            <div class="ed-cover-row"><input id="e-cover" type="text" value="${esc(meta.cover || '')}" placeholder="/uploads/... 或 https://...">
              <button type="button" class="ed-mini-btn" id="ed-cover-pick" title="上传或选择图片">🖼</button>
              <button type="button" class="ed-mini-btn" id="ed-cover-first" title="取正文第一张图片">首图</button></div>
            <div class="ed-cover-preview" id="ed-cover-preview"></div>
          </div>
        </div>
        <div class="ed-meta-row">
          <div class="ed-tags-box"><label>标签（点选已有，或输入新标签回车创建）</label>
            <div id="tag-picker" class="tag-picker"></div>
            <input id="e-tag-new" type="text" placeholder="输入新标签后按回车…" style="margin-top:8px">
          </div>
          <div class="ed-draft-box"><label>&nbsp;</label>
            <div class="checkbox"><input id="e-draft" type="checkbox" ${meta.draft === true || meta.draft === 'true' ? 'checked' : ''}><label for="e-draft" style="margin:0">保存为草稿（不发布上线）</label></div>
          </div>
        </div>
      </div>

      <div class="panel ed-workspace" id="ed-workspace">
        <div class="ed-toolbar" id="e-toolbar">
          <div class="ed-group">${btnIco('undo', '撤销 Ctrl+Z')}${btnIco('redo', '重做 Ctrl+Y')}</div>
          <div class="ed-group"><select id="e-block" class="ed-select" title="段落格式"><option value="">正文</option><option value="h1">一级标题</option><option value="h2">二级标题</option><option value="h3">三级标题</option><option value="h4">四级标题</option></select></div>
          <div class="ed-group">${btnIco('bold', '加粗 Ctrl+B')}${btnIco('italic', '斜体 Ctrl+I')}${btnIco('strike', '删除线')}${btnIco('code', '行内代码')}</div>
          <div class="ed-group">${btnIco('quote', '引用')}${btnIco('ul', '无序列表')}${btnIco('ol', '有序列表')}${btnIco('task', '任务列表')}</div>
          <div class="ed-group">${btnIco('link', '插入链接 Ctrl+K')}${btnIco('image', '插入图片')}${btnIco('table', '插入表格')}${btnIco('hr', '分割线')}</div>
          <div class="ed-group">${btnIco('upload', '上传图片到媒体库')}</div>
          <div class="ed-spacer"></div>
          <div class="ed-group ed-modes">${modeBtn('split','split','双栏')}${modeBtn('write','write','仅编辑')}${modeBtn('eye','preview','仅预览')}${modeBtn('full','full','全屏')}</div>
        </div>
        <div class="editor-grid" id="ed-grid">
          <div class="ed-pane"><div class="ed-pane-label">MARKDOWN</div><textarea id="e-body" class="md-area" spellcheck="false" placeholder="开始写作… 支持 Markdown 语法，右侧实时预览">${esc(body)}</textarea></div>
          <div class="ed-pane"><div class="ed-pane-label">实时预览</div><div id="e-preview" class="preview"></div></div>
        </div>
        <div class="ed-status"><span id="ed-count">0 字</span><span id="ed-read">约 1 分钟阅读</span><span class="ed-status-spacer"></span><span>Markdown · Ctrl+S 保存</span></div>
      </div>
    </div>
    <div class="ed-modal" id="ed-modal" hidden><div class="ed-modal-card">
      <div class="ed-modal-head"><b id="ed-modal-title">插入</b><button type="button" id="ed-modal-close">✕</button></div>
      <div id="ed-modal-body"></div>
    </div></div>`;

  // 标签选择器
  const renderTags = () => {
    $('tag-picker').innerHTML = [...new Set([...tax.tags, ...picked])].map((t) =>
      `<button type="button" class="tag-chip ${picked.has(t) ? 'on' : ''}" data-tag="${esc(t)}">${esc(t)}</button>`).join('') || '<span class="muted" style="font-size:12px">暂无标签，可在下方新建</span>';
  };
  renderTags();
  $('tag-picker').addEventListener('click', (e) => {
    const b = e.target.closest('.tag-chip'); if (!b) return;
    const t = b.dataset.tag;
    picked.has(t) ? picked.delete(t) : picked.add(t);
    renderTags();
  });
  $('e-tag-new').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ',' || e.key === '，') {
      e.preventDefault();
      const t = e.target.value.trim().replace(/[,，]/g, '');
      if (t) { picked.add(t); e.target.value = ''; renderTags(); }
    }
  });

  // 缩略图预览 / 快捷取首图
  const coverPreview = () => {
    const v = $('e-cover').value.trim();
    $('ed-cover-preview').innerHTML = v ? `<img src="${esc(v)}" alt="缩略图预览">` : '<span>未设置缩略图 → 自动取正文第一张图，无图则用默认封面</span>';
  };
  $('e-cover').addEventListener('input', coverPreview);
  const firstImage = (src) => {
    const m = String(src).match(/!\[[^\]]*\]\(([^)]+)\)/);
    return m ? m[1].trim() : '';
  };
  $('ed-cover-first').addEventListener('click', () => {
    const img = firstImage($('e-body').value);
    if (!img) return toast('正文中还没有图片');
    $('e-cover').value = img; coverPreview(); toast('已取正文第一张图作为缩略图');
  });
  $('ed-cover-pick').addEventListener('click', () => openInsertModal('image', (url) => { $('e-cover').value = url; coverPreview(); }));
  coverPreview();

  // 编辑核心
  const ta = $('e-body'), pv = $('e-preview'), shell = $('editor-shell'), grid = $('ed-grid');
  const undoStack = [ta.value], redoStack = [];
  let stackTimer = null;
  const pushUndo = () => {
    clearTimeout(stackTimer);
    stackTimer = setTimeout(() => {
      if (undoStack[undoStack.length - 1] !== ta.value) { undoStack.push(ta.value); if (undoStack.length > 60) undoStack.shift(); redoStack.length = 0; }
    }, 350);
  };
  const render = () => {
    pv.innerHTML = miniMd(ta.value) || '<p class="muted" style="font-size:13px">开始写作后，这里会显示排版效果…</p>';
    const txt = ta.value.replace(/```[\s\S]*?```/g, '').replace(/!\[[^\]]*\]\([^)]+\)/g, '').replace(/[#*`>\[\]()_-]/g, '');
    const cn = (txt.match(/[\u4e00-\u9fa5]/g) || []).length;
    const en = (txt.match(/[a-zA-Z0-9]+/g) || []).length;
    const words = cn + en;
    $('ed-count').textContent = words.toLocaleString() + ' 字';
    $('ed-read').textContent = '约 ' + Math.max(1, Math.ceil(words / 350)) + ' 分钟阅读';
    $('ed-save-state').textContent = '未保存更改';
  };
  ta.addEventListener('input', () => { pushUndo(); render(); });
  render();

  const replaceSel = (pre, post, def) => {
    const s = ta.selectionStart, t = ta.selectionEnd, sel = ta.value.slice(s, t) || def;
    ta.value = ta.value.slice(0, s) + pre + sel + post + ta.value.slice(t);
    ta.focus();
    const c = s + pre.length + sel.length;
    ta.setSelectionRange(c, c);
    pushUndo(); render();
  };
  const prefixLines = (prefix, def) => {
    const s = ta.selectionStart, t = ta.selectionEnd;
    const ls = ta.value.lastIndexOf('\n', s - 1) + 1;
    const le = ta.value.indexOf('\n', t);
    const end = le < 0 ? ta.value.length : le;
    const chunk = ta.value.slice(ls, end) || def;
    const next = chunk.split('\n').map((l) => prefix + l).join('\n');
    ta.value = ta.value.slice(0, ls) + next + ta.value.slice(end);
    ta.focus(); ta.setSelectionRange(ls + prefix.length, ls + next.length);
    pushUndo(); render();
  };

  // 插入弹窗（链接 / 图片 / 上传）
  const modal = $('ed-modal');
  function openInsertModal(kind, done) {
    $('ed-modal-title').textContent = kind === 'link' ? '插入链接' : '插入图片';
    const isImg = kind === 'image';
    $('ed-modal-body').innerHTML = `
      <label>${isImg ? '图片地址（URL 或 /uploads/... 路径）' : '链接地址（URL）'}</label>
      <input id="md-url" type="text" placeholder="${isImg ? 'https://... 或点击下面上传' : 'https://...'}">
      ${isImg ? '<label>图片说明（可选）</label><input id="md-alt" type="text" placeholder="图片描述">' : '<label>链接文字</label><input id="md-text" type="text" placeholder="链接文字">'}
      <div class="ed-upload-line"><input type="file" id="md-file" accept="image/*" hidden><button type="button" class="btn" id="md-pick">📁 上传本地图片到媒体库</button><span class="muted" id="md-msg"></span></div>
      <div class="actions"><button class="btn btn-primary" id="md-ok">插入</button><button class="btn" id="md-cancel">取消</button></div>`;
    modal.hidden = false;
    $('md-url').focus();
    $('md-pick').addEventListener('click', () => $('md-file').click());
    $('md-file').addEventListener('change', (e) => {
      const file = e.target.files[0]; if (!file) return;
      $('md-msg').textContent = '上传中…';
      const reader = new FileReader();
      reader.onload = async () => {
        try {
          const d = await api('/api/media', { method: 'POST', body: JSON.stringify({ dataUrl: reader.result, name: file.name.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9_-]/g, '') }) });
          $('md-url').value = d.url; $('md-msg').textContent = '上传成功';
          loadTree();
        } catch (err) { $('md-msg').textContent = '上传失败：' + err.message; }
      };
      reader.readAsDataURL(file);
    });
    const close = () => { modal.hidden = true; };
    $('ed-modal-close').onclick = close; $('md-cancel').onclick = close;
    modal.onclick = (e) => { if (e.target === modal) close(); };
    $('md-ok').onclick = () => {
      const url = $('md-url').value.trim(); if (!url) return toast('请填写地址或上传图片');
      if (done) { done(url); close(); return; }
      const alt = isImg ? $('md-alt').value.trim() || '图片' : $('md-text').value.trim() || '链接文字';
      replaceSel(isImg ? '![' : '[', '](' + url + ')', alt);
      close();
    };
  }
  window.__openInsertModal = openInsertModal;

  const exec = (cmd) => {
    if (cmd === 'undo') { const v = undoStack.pop(); if (v !== undefined) { redoStack.push(ta.value); ta.value = v; render(); } return; }
    if (cmd === 'redo') { const v = redoStack.pop(); if (v !== undefined) { undoStack.push(ta.value); ta.value = v; render(); } return; }
    if (cmd === 'link') return openInsertModal('link');
    if (cmd === 'image') return openInsertModal('image');
    if (cmd === 'upload') return openInsertModal('image');
    if (cmd === 'bold') return replaceSel('**', '**', '加粗文字');
    if (cmd === 'italic') return replaceSel('*', '*', '斜体文字');
    if (cmd === 'strike') return replaceSel('~~', '~~', '删除线文字');
    if (cmd === 'code') return replaceSel('`', '`', '代码');
    if (cmd === 'quote') return prefixLines('> ', '引用内容');
    if (cmd === 'ul') return prefixLines('- ', '列表项');
    if (cmd === 'ol') {
      const s = ta.selectionStart, ls = ta.value.lastIndexOf('\n', s - 1) + 1, le = ta.value.indexOf('\n', s);
      const end = le < 0 ? ta.value.length : le;
      const chunk = ta.value.slice(ls, end) || '列表项';
      ta.value = ta.value.slice(0, ls) + chunk.split('\n').map((l, i) => (i + 1) + '. ' + l).join('\n') + ta.value.slice(end);
      pushUndo(); render(); return;
    }
    if (cmd === 'task') return prefixLines('- [ ] ', '待办事项');
    if (cmd === 'hr') return replaceSel('\n---\n', '', '');
    if (cmd === 'table') return replaceSel('\n| 列 1 | 列 2 | 列 3 |\n| --- | --- | --- |\n| ', ' |  |  |\n', '内容');
  };
  $('e-toolbar').addEventListener('click', (e) => {
    const b = e.target.closest('[data-cmd]');
    if (b) return exec(b.dataset.cmd);
    const m = e.target.closest('[data-mode]');
    if (!m) return;
    const mode = m.dataset.mode;
    shell.classList.remove('mode-split', 'mode-write', 'mode-preview', 'is-full');
    if (mode === 'full') { shell.classList.add('mode-split', 'is-full'); }
    else shell.classList.add('mode-' + mode);
    document.querySelectorAll('.ed-modes .ed-btn').forEach((x) => x.classList.toggle('on', x.dataset.mode === mode));
  });
  $('e-block').addEventListener('change', (e) => {
    const v = e.target.value; e.target.value = '';
    if (!v) return;
    const map = { h1: '# ', h2: '## ', h3: '### ', h4: '#### ' };
    prefixLines(map[v] || '', '标题');
  });
  ta.addEventListener('keydown', (e) => {
    const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && k === 's') { e.preventDefault(); $('e-save').click(); }
    else if ((e.ctrlKey || e.metaKey) && k === 'b') { e.preventDefault(); exec('bold'); }
    else if ((e.ctrlKey || e.metaKey) && k === 'i') { e.preventDefault(); exec('italic'); }
    else if ((e.ctrlKey || e.metaKey) && k === 'k') { e.preventDefault(); exec('link'); }
    else if ((e.ctrlKey || e.metaKey) && k === 'z' && !e.shiftKey) { e.preventDefault(); exec('undo'); }
    else if ((e.ctrlKey || e.metaKey) && (k === 'y' || (k === 'z' && e.shiftKey))) { e.preventDefault(); exec('redo'); }
    else if (k === 'Tab') { e.preventDefault(); replaceSel('  ', '', ''); }
  });

  $('e-save').addEventListener('click', async () => {
    const title = $('e-title').value.trim();
    if (!title) return toast('请填写标题');
    const slug = $('e-slug').value.trim() || slugify(title) || ('post-' + Date.now());
    const newTag = $('e-tag-new').value.trim().replace(/[,，]/g, '');
    if (newTag) picked.add(newTag);
    const cats = $('e-cats').value ? [$('e-cats').value] : [];
    const meta2 = {
      title, date: $('e-date').value.trim(), slug, categories: cats, tags: [...picked],
      cover: $('e-cover').value.trim(), draft: $('e-draft').checked
    };
    if (editorCtx.meta.url) meta2.url = editorCtx.meta.url; // 保留迁移文章的原始 URL
    const content = buildPost(meta2, ta.value);
    const target = editorCtx.path || `content/${dir}/${slug}.md`;
    $('e-save').disabled = true;
    try {
      await api('/api/content/' + target, { method: 'PUT', body: JSON.stringify({ content, sha, message: (sha ? 'Update ' : 'Create ') + title }) });
      $('ed-save-state').textContent = '✓ 已保存';
      toast('已保存，约 1 分钟后生效');
      state.postCache = null;
      await loadTree();
      navigate(dir === 'posts' ? 'posts' : 'pages');
    } catch (err) { toast('保存失败：' + err.message); }
    finally { $('e-save').disabled = false; }
  });
}

window.__new = (dir) => { state.newDir = dir; navigate('new-post'); };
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
/* ---------- 主题上传（ZIP 主题包，纯前端解压，零外部依赖） ---------- */
const BUILTIN_THEMES = [
  { id: 'corporate', name: '企业官网', desc: '大气首屏、数据指标、服务卡片、行动号召，适合公司与产品' },
  { id: 'blog', name: '个人博客', desc: '清爽阅读、文章列表、作者侧栏与分类，适合长期写作' },
  { id: 'landing', name: '单页落地', desc: '个人主页 / 作品集，问候、简介、经历时间线、联系方式' }
];

async function unzipEntries(buf) {
  const dv = new DataView(buf), u8 = new Uint8Array(buf);
  let eocd = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('不是有效的 ZIP 文件');
  const count = dv.getUint16(eocd + 10, true);
  let ptr = dv.getUint32(eocd + 16, true);
  const out = [];
  for (let i = 0; i < count; i++) {
    if (dv.getUint32(ptr, true) !== 0x02014b50) break;
    const method = dv.getUint16(ptr + 10, true);
    const csize = dv.getUint32(ptr + 20, true);
    const nlen = dv.getUint16(ptr + 28, true);
    const elen = dv.getUint16(ptr + 30, true);
    const clen = dv.getUint16(ptr + 32, true);
    const loff = dv.getUint32(ptr + 42, true);
    const name = new TextDecoder().decode(u8.subarray(ptr + 46, ptr + 46 + nlen));
    ptr += 46 + nlen + elen + clen;
    if (name.endsWith('/')) continue;
    if (dv.getUint32(loff, true) !== 0x04034b50) throw new Error('ZIP 目录损坏');
    const ln = dv.getUint16(loff + 26, true), le = dv.getUint16(loff + 28, true);
    const data = u8.subarray(loff + 30 + ln + le, loff + 30 + ln + le + csize);
    let content;
    if (method === 0) content = data.slice();
    else if (method === 8) {
      if (typeof DecompressionStream === 'undefined') throw new Error('当前浏览器不支持解压，请使用最新版 Chrome / Edge');
      const rs = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      content = new Uint8Array(await new Response(rs).arrayBuffer());
    } else throw new Error('不支持的压缩方式：' + method);
    out.push({ name, data: content });
  }
  if (!out.length) throw new Error('ZIP 中没有可用文件');
  return out;
}
const bytesToB64 = (u8) => {
  let bin = '';
  for (let i = 0; i < u8.length; i += 0x8000) bin += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(bin);
};
const makeStoreZip = (files) => {
  const enc = new TextEncoder(), parts = [], cd = [];
  let offset = 0;
  for (const [name, text] of files) {
    const nb = enc.encode(name), db = enc.encode(text);
    const lh = new Uint8Array(30 + nb.length), lv = new DataView(lh.buffer);
    lv.setUint32(0, 0x04034b50, true); lv.setUint16(4, 20, true); lv.setUint16(6, 0, true);
    lv.setUint32(18, db.length, true); lv.setUint32(22, db.length, true);
    lv.setUint16(26, nb.length, true); lh.set(nb, 30);
    parts.push(lh, db);
    const ch = new Uint8Array(46 + nb.length), cv = new DataView(ch.buffer);
    cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true);
    cv.setUint32(20, db.length, true); cv.setUint32(24, db.length, true);
    cv.setUint16(28, nb.length, true); cv.setUint32(42, offset, true); ch.set(nb, 46);
    cd.push(ch); offset += lh.length + db.length;
  }
  const cdSize = cd.reduce((a, b) => a + b.length, 0);
  const eo = new Uint8Array(22), ev = new DataView(eo.buffer);
  ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, files.length, true); ev.setUint16(10, files.length, true);
  ev.setUint32(12, cdSize, true); ev.setUint32(16, offset, true);
  return new Blob([...parts, ...cd, eo], { type: 'application/zip' });
};
const SAMPLE_CSS = `/* 示例主题：暗夜极简 —— 覆盖变量即可全局换肤 */
body[data-theme="midnight"]{
  --bg:#0f172a; --surface:#1e293b; --text:#e2e8f0; --muted:#94a3b8;
  --border:#334155; --accent:#38bdf8; --soft:#082f49; --radius:10px;
  --shadow:0 8px 32px rgba(0,0,0,.35);
}
body[data-theme="midnight"] .blog-header{background:rgba(15,23,42,.94)}
body[data-theme="midnight"] .blog-hero{background:linear-gradient(135deg,#0f172a,#1e293b)}
body[data-theme="midnight"] .blog-featured,
body[data-theme="midnight"] .blog-side .panel,
body[data-theme="midnight"] .post-item,
body[data-theme="midnight"] .blog-footer{background:#1e293b}
body[data-theme="midnight"] .blog-hero::after{background:radial-gradient(circle,rgba(56,189,248,.14),transparent 68%)}
`;
const SAMPLE_JSON = JSON.stringify({
  id: 'midnight', name: '暗夜极简', desc: '深色背景 + 天蓝强调色，基于内置博客布局换肤', version: '1.0'
}, null, 2);

async function uploadThemeZip(file) {
  const entries = await unzipEntries(await file.arrayBuffer());
  const text = (u8) => new TextDecoder().decode(u8);
  const cssEntry = entries.find((e) => e.name.split('/').pop() === 'theme.css');
  if (!cssEntry) throw new Error('主题包缺少 theme.css');
  const cfgEntry = entries.find((e) => e.name.split('/').pop() === 'theme.json');
  let meta = {};
  if (cfgEntry) { try { meta = JSON.parse(text(cfgEntry.data)); } catch (_) { throw new Error('theme.json 格式错误'); } }
  let id = String(meta.id || file.name.replace(/\.zip$/i, '') || '').toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-|-$/g, '');
  if (!id || BUILTIN_THEMES.some((t) => t.id === id)) id = 'theme-' + Date.now().toString(36);
  const allowed = entries.filter((e) => {
    const base = e.name.split('/').pop();
    return base === 'theme.css' || base === 'theme.json' || /^preview\.(png|jpe?g|gif|webp|svg)$/i.test(base);
  });
  const files = [];
  for (const e of allowed) {
    const base = e.name.split('/').pop();
    const target = base === 'theme.css' ? 'theme.css' : (base === 'theme.json' ? 'theme.json' : base.replace(/\.jpeg$/i, '.jpg'));
    await api('/api/content/static/themes/' + id + '/' + target, {
      method: 'PUT', body: JSON.stringify({ base64: bytesToB64(e.data), message: 'Upload theme ' + id + '/' + target })
    });
    files.push(target);
  }
  const custom = state.siteCfg.data.custom_themes || [];
  const entry = { id, name: meta.name || id, desc: meta.desc || meta.description || '', version: meta.version || '1.0', files };
  const idx = custom.findIndex((x) => x.id === id);
  idx >= 0 ? (custom[idx] = entry) : custom.push(entry);
  state.siteCfg.data.custom_themes = custom;
  await saveSiteCfg('Add theme ' + id);
  return entry;
}

async function viewThemes() {
  const cur = state.siteCfg.data.theme || 'corporate';
  const custom = state.siteCfg.data.custom_themes || [];
  $('main').innerHTML = `
    <h1>外观 · 主题</h1>
    <p class="muted">点击卡片切换，全站自适应；保存后约 1 分钟重建生效。主题内容可在「站点设置」里替换图文。</p>
    <div class="theme-grid">
      ${BUILTIN_THEMES.map((t) => `<div class="theme-card theme-${t.id} ${cur === t.id ? 'active' : ''}" data-t="${t.id}">
        <div class="theme-thumb" style="padding:0;height:150px"><img src="/admin/thumbs/${t.id}.webp?v=20261225i" alt="${t.name}缩略图" loading="lazy" style="width:100%;height:100%;object-fit:cover;object-position:top center;display:block"></div>
        <div class="theme-info"><b>${t.name} ${cur === t.id ? '✓ 当前' : ''}</b><span>${t.desc}</span></div>
      </div>`).join('')}
      ${custom.map((t) => `<div class="theme-card theme-custom ${cur === t.id ? 'active' : ''}" data-t="${esc(t.id)}">
        <div class="theme-thumb" style="padding:0;height:150px"><img src="${(t.files || []).some((f) => /^preview\./.test(f)) ? '/themes/' + esc(t.id) + '/' + (t.files || []).find((f) => /^preview\./.test(f)) : '/admin/thumbs/blog.webp?v=20261225i'}" alt="${esc(t.name)}缩略图" loading="lazy" style="width:100%;height:100%;object-fit:cover;object-position:top center"></div>
        <div class="theme-info"><b>${esc(t.name)} ${cur === t.id ? '✓ 当前' : ''}</b><span>${esc(t.desc || '自定义主题')} · v${esc(t.version || '1.0')}</span>
          <div class="row-actions" style="margin-top:8px">
            <button class="btn btn-sm" onclick="event.stopPropagation();window.__editCss('${esc(t.id)}')">编辑 CSS</button>
            <button class="btn btn-sm btn-danger" onclick="event.stopPropagation();window.__delTheme('${esc(t.id)}')">删除</button>
          </div>
        </div>
      </div>`).join('')}
    </div>
    <div class="panel" style="margin-top:18px">
      <h2>上传自定义主题（ZIP）</h2>
      <p class="muted" style="margin:0 0 12px">把 <code>theme.css</code>（必需）、<code>theme.json</code>（可选：id / name / desc / version）、<code>preview.png</code>（可选）打包成 ZIP 上传。CSS 可直接覆盖内置变量 <code>--bg / --surface / --text / --muted / --border / --accent</code> 实现一键换肤，也可用 <code>body[data-theme="你的主题ID"]</code> 精确控制。</p>
      <div class="upload-zone" id="theme-drop">点击选择 ZIP 主题包，或拖拽到此处（≤ 4MB）<br><input type="file" id="theme-zip" accept=".zip,application/zip" hidden></div>
      <div class="actions"><button class="btn" id="theme-sample">下载示例主题包（暗夜极简）</button></div>
    </div>`;
  document.querySelectorAll('.theme-card').forEach((card) => card.addEventListener('click', async () => {
    const t = card.dataset.t;
    if (t === state.siteCfg.data.theme) return toast('已在使用该主题');
    state.siteCfg.data.theme = t;
    try { await saveSiteCfg('Switch theme to ' + t); toast('主题已切换，约 1 分钟后生效'); navigate('themes'); }
    catch (e) { toast('切换失败：' + e.message); }
  }));
  const input = $('theme-zip'), zone = $('theme-drop');
  zone.addEventListener('click', () => input.click());
  zone.addEventListener('dragover', (e) => { e.preventDefault(); zone.style.borderColor = 'var(--accent)'; });
  zone.addEventListener('dragleave', () => { zone.style.borderColor = ''; });
  zone.addEventListener('drop', (e) => { e.preventDefault(); zone.style.borderColor = ''; if (e.dataTransfer.files[0]) doUpload(e.dataTransfer.files[0]); });
  input.addEventListener('change', () => { if (input.files[0]) doUpload(input.files[0]); input.value = ''; });
  async function doUpload(file) {
    if (file.size > 4 * 1024 * 1024) return toast('主题包不能超过 4MB');
    zone.textContent = '正在解压并上传主题…';
    try {
      const entry = await uploadThemeZip(file);
      toast('主题「' + entry.name + '」已上传，点卡片即可切换');
      navigate('themes');
    } catch (err) { toast('上传失败：' + err.message); zone.textContent = '点击选择 ZIP 主题包，或拖拽到此处（≤ 4MB）'; }
  }
  $('theme-sample').addEventListener('click', () => {
    const blob = makeStoreZip([['midnight/theme.css', SAMPLE_CSS], ['midnight/theme.json', SAMPLE_JSON]]);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = 'xinpress-theme-midnight.zip'; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
}
window.__editCss = async (id) => {
  const path = 'static/themes/' + id + '/theme.css';
  const d = await api('/api/content/' + path);
  $('main').innerHTML = `
    <h1>编辑主题样式 · ${esc(id)}</h1>
    <div class="panel">
      <label>theme.css（建议用 body[data-theme="${esc(id)}"] 限定作用域，避免影响内置主题）</label>
      <textarea id="css-edit" class="md-area" style="min-height:460px">${esc(d.content)}</textarea>
      <div class="actions"><button class="btn btn-primary" id="css-save">保存样式</button>
        <button class="btn" onclick="window.__nav('themes')">返回主题</button></div>
    </div>`;
  $('css-save').addEventListener('click', async () => {
    try {
      await api('/api/content/' + path, { method: 'PUT', body: JSON.stringify({ content: $('css-edit').value, sha: d.sha, message: 'Update theme CSS ' + id }) });
      toast('样式已保存，约 1 分钟后生效'); navigate('themes');
    } catch (e) { toast('保存失败：' + e.message); }
  });
};
window.__delTheme = async (id) => {
  if (!confirm('确定删除主题「' + id + '」及其样式文件？')) return;
  try {
    await loadTree();
    const files = state.files.filter((f) => f.path.startsWith('static/themes/' + id + '/'));
    for (const f of files) await api('/api/content/' + f.path + '?sha=' + encodeURIComponent(f.sha), { method: 'DELETE' });
    state.siteCfg.data.custom_themes = (state.siteCfg.data.custom_themes || []).filter((x) => x.id !== id);
    if (state.siteCfg.data.theme === id) state.siteCfg.data.theme = 'corporate';
    await saveSiteCfg('Remove theme ' + id);
    toast('主题已删除'); navigate('themes');
  } catch (e) { toast('删除失败：' + e.message); }
};

/* ---------- 分类管理（标题 + URL 路径自定义） ---------- */
let catDraft = [];
async function viewCategories() {
  const d = await api('/api/categories');
  catDraft = (d.categories || []).map((c) => ({ ...c, origSlug: c.slug }));
  $('main').innerHTML = `
    <h1>分类管理</h1>
    <p class="muted">分类的显示标题与 URL 路径都可自定义；修改后前台分类页、文章分类下拉会同步更新，改路径时已有文章的分类也会自动迁移。</p>
    <div class="panel">
      <h2>全部分类</h2>
      <div id="cat-list"></div>
      <div class="actions"><button class="btn btn-primary" id="cat-add">+ 新增分类</button>
        <button class="btn" id="cat-save">保存分类设置</button></div>
    </div>`;
  const render = () => {
    $('cat-list').innerHTML = catDraft.length ? `<table><thead><tr><th>分类标题</th><th>URL 路径（slug）</th><th>前台链接</th><th style="width:70px">操作</th></tr></thead><tbody>
      ${catDraft.map((c, i) => `<tr>
        <td><input class="cat-title" data-i="${i}" value="${esc(c.title)}" placeholder="例如：技术"></td>
        <td><input class="cat-slug" data-i="${i}" value="${esc(c.slug)}" placeholder="例如：tech"></td>
        <td><a href="/categories/${encodeURIComponent(c.slug || '')}/" target="_blank" rel="noopener">/categories/${esc(c.slug || '')}/</a></td>
        <td><button class="btn btn-sm btn-danger" data-del="${i}">删除</button></td>
      </tr>`).join('')}
    </tbody></table>` : '<p class="muted">暂无分类，点「新增分类」创建。</p>';
  };
  render();
  $('cat-list').addEventListener('input', (e) => {
    const i = e.target.dataset.i; if (i === undefined) return;
    if (e.target.classList.contains('cat-title')) catDraft[+i].title = e.target.value;
    if (e.target.classList.contains('cat-slug')) catDraft[+i].slug = e.target.value.trim().toLowerCase();
  });
  $('cat-list').addEventListener('click', (e) => {
    const b = e.target.closest('[data-del]'); if (!b) return;
    catDraft.splice(+b.dataset.del, 1); render();
  });
  $('cat-add').addEventListener('click', () => {
    catDraft.push({ title: '', slug: '', origSlug: null }); render();
    document.querySelectorAll('.cat-title')[catDraft.length - 1].focus();
  });
  $('cat-save').addEventListener('click', async () => {
    const renames = {};
    catDraft.forEach((c) => { if (c.origSlug && c.origSlug !== c.slug) renames[c.origSlug] = c.slug; });
    try {
      const r = await api('/api/categories', { method: 'POST', body: JSON.stringify({ categories: catDraft.map(({ title, slug }) => ({ title, slug })), renames }) });
      toast('分类已保存' + (r.updatedPosts ? '，同步更新 ' + r.updatedPosts + ' 篇文章' : '') + '，约 1 分钟生效');
      state.siteCfg = null; state.postCache = null;
      await loadTree(); await loadSiteCfg(); navigate('categories');
    } catch (err) { toast('保存失败：' + err.message); }
  });
}

/* ---------- 站点设置（含三套主题的图文替换） ---------- */
async function viewSite() {
  const d = state.siteCfg.data;
  const field = (path, label, val, type = 'text') => `<label>${esc(label)}</label><input data-k="${path}" type="${type}" value="${esc(val ?? '')}">`;
  const c = d.corporate;
  const stats = c.stats || [];
  const features = c.features || [];
  $('main').innerHTML = `
    <h1>站点设置</h1>
    <div class="panel"><h2>基础信息</h2>
      ${field('site.name', '站点名称', d.site.name)}
      ${field('site.description', '站点描述', d.site.description)}
      ${field('site.footer', '页脚版权', d.site.footer)}
      ${field('site.icp', 'ICP 备案号（可留空）', d.site.icp)}
      ${field('site.logo', 'Logo 图片 URL（可留空）', d.site.logo)}
      <p class="muted" style="margin:12px 0 0">分类在左侧「🗂 分类」中单独管理，支持自定义标题与 URL 路径。</p>
    </div>
    <div class="panel"><h2>企业官网主题内容（首页全部可自定义）</h2>
      <h3 style="font-size:13px;color:var(--accent);margin:18px 0 0">首屏</h3>
      ${field('corporate.hero.eyebrow', '首屏标签', c.hero.eyebrow)}
      ${field('corporate.hero.title', '首屏主标题', c.hero.title)}
      ${field('corporate.hero.subtitle', '首屏副标题', c.hero.subtitle)}
      <div class="form-row">
        ${field('corporate.hero.primary_text', '主按钮文字', c.hero.primary_text)}
        ${field('corporate.hero.primary_url', '主按钮链接', c.hero.primary_url)}
      </div>
      <div class="form-row">
        ${field('corporate.hero.secondary_text', '次按钮文字', c.hero.secondary_text)}
        ${field('corporate.hero.secondary_url', '次按钮链接', c.hero.secondary_url)}
      </div>
      ${field('corporate.hero.image', '首屏配图 URL（留空用内置示意图）', c.hero.image)}
      <h3 style="font-size:13px;color:var(--accent);margin:22px 0 0">数字指标（可增删）</h3>
      <div id="corp-stats">
        ${stats.map((x, i) => `<div class="ed-repeat-row">
          <input data-k="corporate.stats.${i}.num" value="${esc(x.num)}" placeholder="数值，如 0 / ¥0">
          <input data-k="corporate.stats.${i}.label" value="${esc(x.label)}" placeholder="说明">
          <button type="button" class="btn btn-sm btn-danger" data-del-stat="${i}">删除</button></div>`).join('')}
      </div>
      <div class="actions" style="margin-top:8px"><button type="button" class="btn btn-sm" id="corp-add-stat">+ 增加指标</button></div>
      <h3 style="font-size:13px;color:var(--accent);margin:22px 0 0">功能区标题</h3>
      ${field('corporate.features_head.kicker', '小标签', c.features_head?.kicker)}
      ${field('corporate.features_head.title', '区块标题', c.features_head?.title)}
      ${field('corporate.features_head.subtitle', '区块说明', c.features_head?.subtitle)}
      <h3 style="font-size:13px;color:var(--accent);margin:22px 0 0">功能卡片（可增删，图标可用 Emoji）</h3>
      <div id="corp-features">
        ${features.map((x, i) => `<div class="ed-repeat-card">
          <div class="form-row"><input data-k="corporate.features.${i}.icon" value="${esc(x.icon)}" placeholder="图标 Emoji"><input data-k="corporate.features.${i}.title" value="${esc(x.title)}" placeholder="功能标题"></div>
          <input data-k="corporate.features.${i}.desc" value="${esc(x.desc)}" placeholder="功能描述" style="margin-top:8px">
          <button type="button" class="btn btn-sm btn-danger" data-del-feat="${i}" style="margin-top:8px">删除此卡片</button></div>`).join('')}
      </div>
      <div class="actions" style="margin-top:8px"><button type="button" class="btn btn-sm" id="corp-add-feat">+ 增加功能卡片</button></div>
      <h3 style="font-size:13px;color:var(--accent);margin:22px 0 0">最新内容区 & 底部行动区</h3>
      <div class="form-row">
        ${field('corporate.posts_head.kicker', '最新内容小标签', c.posts_head?.kicker)}
        ${field('corporate.posts_head.title', '最新内容标题', c.posts_head?.title)}
      </div>
      ${field('corporate.cta.title', '底部行动区标题', c.cta.title)}
      ${field('corporate.cta.subtitle', '底部行动区说明', c.cta.subtitle)}
      <div class="form-row">
        ${field('corporate.cta.button_text', '按钮文字', c.cta.button_text)}
        ${field('corporate.cta.button_url', '按钮链接', c.cta.button_url)}
      </div>
    </div>
    <div class="panel"><h2>个人博客主题内容</h2>
      ${field('blog.author', '作者名', d.blog.author)}
      ${field('blog.bio', '作者简介', d.blog.bio)}
      ${field('blog.cover', '侧栏顶部横幅图片 URL', d.blog.cover)}
      ${field('blog.avatar', '侧栏圆形头像 URL', d.blog.avatar)}
      <div class="form-row">${field('blog.social.0.label', '社交按钮 1 文字', d.blog.social?.[0]?.label)}${field('blog.social.0.url', '社交按钮 1 链接', d.blog.social?.[0]?.url)}</div>
      <div class="form-row">${field('blog.social.1.label', '社交按钮 2 文字', d.blog.social?.[1]?.label)}${field('blog.social.1.url', '社交按钮 2 链接', d.blog.social?.[1]?.url)}</div>
      <div class="form-row">${field('blog.social.2.label', '社交按钮 3 文字', d.blog.social?.[2]?.label)}${field('blog.social.2.url', '社交按钮 3 链接', d.blog.social?.[2]?.url)}</div>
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
  const collect = () => document.querySelectorAll('[data-k]').forEach((el) => setPath(state.siteCfg.data, el.dataset.k, el.value));
  $('corp-add-stat').addEventListener('click', () => { collect(); state.siteCfg.data.corporate.stats.push({ num: '0', label: '新指标' }); viewSite(); });
  $('corp-add-feat').addEventListener('click', () => { collect(); state.siteCfg.data.corporate.features.push({ icon: '✦', title: '新功能', desc: '功能描述' }); viewSite(); });
  $('corp-stats').addEventListener('click', (e) => {
    const s = e.target.closest('[data-del-stat]');
    if (s) { collect(); state.siteCfg.data.corporate.stats.splice(+s.dataset.delStat, 1); viewSite(); }
  });
  $('corp-features').addEventListener('click', (e) => {
    const f = e.target.closest('[data-del-feat]');
    if (f) { collect(); state.siteCfg.data.corporate.features.splice(+f.dataset.delFeat, 1); viewSite(); }
  });
  $('site-save').addEventListener('click', async () => {
    collect();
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
