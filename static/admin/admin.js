/* 新页 XinPress · 仿 WordPress 核心 CMS 后台（零依赖原生 JS） */
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const api = async (path, opts = {}) => {
  const method = (opts.method || 'GET').toUpperCase();
  if (state.status?.readOnly && method !== 'GET' && !/^\/api\/auth\/(login|logout)$/.test(path)) {
    toast('演示账号为只读模式，仅供查看');
    throw new Error('演示账号为只读模式，无法修改内容');
  }
  const r = await fetch(path, { credentials: 'same-origin', headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) }, ...opts });
  const d = await r.json().catch(() => ({}));
  if (r.status === 401) {
    // 登录/初始化接口的 401 是账号密码错误，需展示服务端真实原因，不能误报「登录已过期」
    const isAuthAttempt = /^\/api\/auth\/(login|setup)(?:\?|$)/.test(path);
    if (!isAuthAttempt) {
      state.status = { ...state.status, loggedIn: false };
      showGate();
      toast('登录已过期，请重新登录');
    }
    throw new Error(isAuthAttempt ? (d.error || '用户名或密码错误') : '登录已过期，请重新登录');
  }
  if (r.status === 403 && d.error) { toast(d.error); throw new Error(d.error); }
  if (!r.ok) throw new Error(d.error || ('HTTP ' + r.status));
  return d;
};
const toast = (msg) => { const t = $('toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast._t); toast._t = setTimeout(() => t.hidden = true, 2600); };
let state = { status: {}, files: [], siteCfg: null, postCache: null };

/* ---------- 统一图片上传：优先外部图床（粘贴截图自动上传），否则本地媒体库 ---------- */
async function uploadImages(files) {
  if (!state.siteCfg) { try { await loadSiteCfg(); } catch (_) {} }
  const host = state.siteCfg?.data?.imageHost;
  if (host && host.enabled && host.url) {
    const fd = new FormData();
    for (const f of files) {
      const ext = ((f.type || '').split('/')[1] || 'png').replace('jpeg', 'jpg');
      const name = f.name || ('paste-' + new Date().toISOString().replace(/[:.]/g, '-') + '.' + ext);
      fd.append('files', f, name);
    }
    let r;
    try { r = await fetch(host.url, { method: 'POST', body: fd }); }
    catch (e) { throw new Error('无法连接图床，请检查网络'); }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || ('上传失败 HTTP ' + r.status));
    if (!j.ok || !Array.isArray(j.uploaded) || !j.uploaded.length) throw new Error('图床上传返回异常');
    return j.uploaded.map((u) => u.url);
  }
  const urls = [];
  for (const f of files) {
    const dataUrl = await new Promise((resolve, reject) => {
      const rd = new FileReader();
      rd.onload = () => resolve(rd.result);
      rd.onerror = reject;
      rd.readAsDataURL(f);
    });
    const d = await api('/api/media', { method: 'POST', body: JSON.stringify({ dataUrl, name: (f.name || 'image').replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9_-]/g, '') }) });
    urls.push(d.url);
  }
  return urls;
}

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
  if (state.status.kvReady === false) {
    $('gate-tip').textContent = '⚠ 尚未绑定 KV 命名空间 XINPRESS_KV，请先在 Cloudflare Pages → Settings → Functions 绑定';
  }
  // 仅在演示站（服务端下发 demoAccount）显示体验账号，标准系统前端源码与界面均无演示账号
  const acc = state.status.demoAccount;
  const isDemo = !!acc && !init;
  const box = $('gate-demo');
  if (isDemo) {
    box.innerHTML = '<div class="gate-demo-top"><span>演示体验账号（只读，仅可浏览后台）</span><button type="button" id="g-fill">一键填入</button></div>'
      + '<div class="gate-demo-val">' + esc(acc.username) + ' <span>/</span> ' + esc(acc.password) + '</div>';
    $('g-fill').addEventListener('click', () => {
      $('g-user').value = acc.username;
      $('g-pass').value = acc.password;
      $('gate-err').hidden = true;
      $('g-user').focus();
    });
  } else box.innerHTML = '';
  box.hidden = !isDemo;
  $('gate-sub').textContent = init ? '首次使用：设置管理员用户名和密码，之后即可管理站点'
    : isDemo ? '使用管理员账号登录管理，或使用演示账号只读体验' : '使用管理员账号密码登录，无需 GitHub 令牌';
}
function showGateError(msg) { $('gate-err').textContent = msg; $('gate-err').hidden = false; }
function showGate() {
  $('gate').hidden = false; $('gate').style.display = 'flex';
  $('app').hidden = true; $('app').style.display = 'none';
}
function enterApp() {
  $('gate').hidden = true; $('gate').style.display = 'none';
  $('app').hidden = false; $('app').style.display = 'block';
  const ro = !!state.status.readOnly;
  document.body.classList.toggle('readonly', ro);
  $('ro-badge').hidden = !ro;
  $('who').textContent = (state.status.username || '') + (ro ? ' · 演示访客' : '');
  // 系统更新面向客户标准系统；演示站含专属预览资源，不提供更新入口
  const updMenu = document.querySelector('.sidebar .menu[data-view="update"]');
  if (updMenu) updMenu.hidden = !!state.status.demoEnabled;
  navigate('dashboard');
  // 匿名装机心跳 + 官方公告（非演示站，异步静默，失败不影响后台）
  if (!state.status.demoEnabled) {
    fetch('/api/update').then((r) => r.ok ? r.json() : null).then((d) => {
      if (!d) return;
      const tip = d.notice || (d.hasUpdate ? `发现新版本 v${d.latest}，可在「系统更新」一键无损升级` : '');
      if (!tip) return;
      const key = 'xp_notice_' + (d.latest || '') + '_' + tip.slice(0, 24);
      if (sessionStorage.getItem(key)) return;
      const bar = document.createElement('div');
      bar.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 20px;background:#eef4ff;border-bottom:1px solid #d6e3ff;color:#245bff;font-size:13px;font-weight:600';
      bar.innerHTML = '<span>📢 ' + esc(tip) + '</span><span style="display:flex;gap:8px;flex-shrink:0">'
        + '<button type="button" id="xp-notice-go" style="border:1px solid #b9cfff;background:#fff;color:#245bff;border-radius:6px;padding:4px 10px;font-size:12px;font-weight:600;cursor:pointer">'
        + (d.hasUpdate ? '立即更新' : '知道了') + '</button>'
        + '<button type="button" id="xp-notice-x" style="border:0;background:transparent;color:#64748b;font-size:16px;cursor:pointer" aria-label="关闭">×</button></span>';
      const host = document.querySelector('#app .admin-bar');
      if (host) host.insertAdjacentElement('afterend', bar);
      const go = bar.querySelector('#xp-notice-go');
      if (go) go.addEventListener('click', () => d.hasUpdate ? navigate('update') : (sessionStorage.setItem(key, '1'), bar.remove()));
      const x = bar.querySelector('#xp-notice-x');
      if (x) x.addEventListener('click', () => { sessionStorage.setItem(key, '1'); bar.remove(); });
    }).catch(() => {});
  }
}



$('g-eye').addEventListener('click', () => {
  const p = $('g-pass');
  const show = p.type === 'password';
  p.type = show ? 'text' : 'password';
  $('g-eye').textContent = show ? '隐藏' : '显示';
  $('g-eye').setAttribute('aria-label', show ? '隐藏密码' : '显示密码');
});
$('gate-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('gate-err').hidden = true;
  const init = !state.status.initialized;
  const username = $('g-user').value.trim();
  const password = $('g-pass').value.trim();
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
  document.body.classList.remove('readonly');
  $('ro-badge').hidden = true;
  configGate(); showGate();
});

/* ---------- 导航 ---------- */
async function navigate(view) {
  document.querySelectorAll('.menu').forEach((m) => m.classList.toggle('active', m.dataset.view === view));
  const main = $('main');
  main.innerHTML = '<p class="muted">加载中…</p>';
  try {
    if (!state.files.length) await loadTree();
    if (['dashboard', 'site', 'themes', 'migrate', 'new-post', 'categories'].includes(view) && !state.siteCfg) { try { await loadSiteCfg(); } catch (_) {} }
    const views = {
      dashboard: viewDashboard, posts: () => viewList('posts'), pages: () => viewList('pages'),
      'new-post': () => viewEditor(state.newDir || 'posts', null), categories: viewCategories,
      media: viewMedia, themes: viewThemes,
      site: viewSite, migrate: viewMigrate, update: viewUpdate, settings: viewSettings
    };
    await (views[view] || viewDashboard)();
  } catch (e) { main.innerHTML = `<div class="err">${esc(e.message)}</div>`; }
}
document.querySelectorAll('.menu').forEach((m) => m.addEventListener('click', () => navigate(m.dataset.view)));

async function loadTree() { const d = await api('/api/content'); state.files = d.files || []; }
async function loadPosts(force = false) {
  if (!force && state.postCache) return state.postCache;
  // 分批拉取：规避 Cloudflare 单请求 subrequest 上限（文章多时一次读全会失败）
  const merged = { posts: [], pages: [], failed: 0, total: 0 };
  let offset = 0, hasMore = true, guard = 0;
  while (hasMore && guard++ < 60) {
    const d = await api('/api/posts?offset=' + offset + '&limit=40');
    (d.posts || []).forEach((x) => merged.posts.push(x));
    (d.pages || []).forEach((x) => merged.pages.push(x));
    merged.failed += d.failed || 0;
    merged.total = d.total || merged.total;
    hasMore = !!d.hasMore;
    offset += d.limit || 40;
  }
  const byDate = (a, b) => String(b.date).localeCompare(String(a.date));
  merged.posts.sort(byDate);
  merged.pages.sort(byDate);
  state.postCache = merged;
  return merged;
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
    let v = kv[2].trim();
    if (v.startsWith('"')) { try { v = JSON.parse(v); } catch (_) { v = v.replace(/^"|"$/g, ''); } }
    else v = v.replace(/^'|'$/g, '');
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

/* 前台实际生效主题（用于核对后台保存与线上部署是否一致） */
async function liveTheme() {
  try {
    const r = await fetch('/?_xp=' + Date.now(), { cache: 'no-store' });
    const html = await r.text();
    const m = html.match(/<body[^>]*data-theme=["']?([a-z0-9_-]+)/i);
    return m ? m[1] : null;
  } catch (_) { return null; }
}
const themeLabel = (t) => ({ corporate: '企业官网', blog: '个人博客', landing: '单页落地' }[t] || t);

/* ---------- 仪表盘 ---------- */
async function viewDashboard() {
  const posts = listMd('content/posts/').length, pages = listMd('content/pages/').length;
  const media = state.files.filter((f) => f.path.startsWith('static/uploads/')).length;
  const live = await liveTheme();
  const theme = state.siteCfg?.data?.theme || live || 'corporate';
  const themeName = themeLabel(theme);
  const synced = !live || live === theme;
  $('main').innerHTML = `
    <h1>仪表盘</h1>
    ${state.status.readOnly ? '<p class="ro-note">当前为 <b>只读演示账号</b>：可以自由点击左侧菜单、查看文章/分类/主题/站点设置，所有写入操作已禁用。需要真实管理站点请使用管理员账号登录。</p>' : ''}
    <div class="card-grid">
      <div class="stat-card"><div class="n">${posts}</div><div class="l">文章</div></div>
      <div class="stat-card"><div class="n">${pages}</div><div class="l">页面</div></div>
      <div class="stat-card"><div class="n">${media}</div><div class="l">媒体文件</div></div>
      <div class="stat-card"><div class="n" style="font-size:18px">${esc(themeName)}</div><div class="l">当前主题 ${synced ? '· 已上线' : '· 重建中'}</div></div>
    </div>
    ${synced ? '' : `<p class="ro-note" id="theme-sync-note">主题已保存为「${esc(themeName)}」，前台仍在显示「${esc(themeLabel(live))}」，正在自动重建，通常 1 分钟内生效。</p>`}
    <div class="panel" style="margin-top:18px">
      <h2>快捷操作</h2>
      <div class="actions" style="margin-top:0">
        <button class="btn btn-primary" onclick="window.__nav('new-post')">✎ 写新文章</button>
        <button class="btn" onclick="window.__nav('media')">▣ 上传图片</button>
        <button class="btn" onclick="window.__nav('themes')">◈ 切换主题</button>
        <button class="btn" onclick="window.__nav('migrate')">⇩ 迁移老站</button>
        <a class="btn" href="/" target="_blank">↗ 查看站点</a>
      </div>
    </div>
    <div class="panel" id="dash-recent"><h2>最近文章</h2>${recentTable(6)}</div>
    <div class="panel"><h2>当前状态</h2>
      <p class="muted" style="margin:0">仓库：<code>${esc(state.status.repo || '未配置')}</code> · 保存后自动触发 Cloudflare Pages 重建，约 1 分钟生效。</p>
    </div>`;
  try { const d = await loadPosts(); $('dash-recent').innerHTML = '<h2>最近文章</h2>' + recentTable(6, d); } catch (_) {}
  if (!synced) {
    let n = 0;
    const timer = setInterval(async () => {
      const l = await liveTheme();
      if (l === theme) { clearInterval(timer); const el = $('theme-sync-note'); if (el) el.remove(); $('main')?.querySelectorAll('.stat-card .l').forEach((x) => { if (x.textContent.includes('重建中')) x.textContent = '当前主题 · 已上线'; }); }
      else if (++n > 18) clearInterval(timer);
    }, 10000);
  }
}

function recentTable(limit = 6, data = null) {
  const rows = ((data && data.posts) || state.postCache?.posts || []).slice(0, limit);
  if (!rows.length) return '<p class="muted">加载中…</p>';
  return `<table class="list-table"><thead><tr><th>标题</th><th>日期</th><th>状态</th><th>操作</th></tr></thead><tbody>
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
  return rows.length ? `<table class="list-table"><thead><tr><th>标题</th><th>日期</th><th>状态</th><th>操作</th></tr></thead><tbody>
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
              <button type="button" class="ed-mini-btn" id="ed-cover-pick" title="上传或选择图片">选图</button>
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
  // 双栏按「源行号」精确对齐：预览每个块带 data-ln，绝不反写 textarea.scrollTop。
  // 即使在文章中部插入链接/图片导致字符数变化，改动点之后也不会累积错位；打字也不会自动下滑。
  const mdLineHeight = () => parseFloat(getComputedStyle(ta).lineHeight) || 25.65;
  function syncPreviewScroll() {
    const lh = mdLineHeight();
    const topLine = ta.scrollTop / lh;
    const blocks = pv.querySelectorAll('[data-ln]');
    if (!blocks.length) { if (pv.scrollTop) pv.scrollTop = 0; return; }
    // 编辑区到达顶/底时，预览同步到顶/底，避免末行留白
    if (ta.scrollTop <= 2) { if (pv.scrollTop) pv.scrollTop = 0; return; }
    if (ta.scrollTop >= ta.scrollHeight - ta.clientHeight - 2) {
      const end = Math.max(0, pv.scrollHeight - pv.clientHeight);
      if (Math.abs(pv.scrollTop - end) > 1) pv.scrollTop = end;
      return;
    }
    let idx = 0;
    for (let i = 0; i < blocks.length; i++) {
      if (+blocks[i].dataset.ln <= topLine + 0.001) idx = i; else break;
    }
    const cur = blocks[idx], next = blocks[idx + 1];
    const curLn = +cur.dataset.ln;
    const nextLn = next ? +next.dataset.ln : curLn + 1;
    const pvTop = pv.getBoundingClientRect().top;
    const curY = cur.getBoundingClientRect().top - pvTop + pv.scrollTop;
    const nextY = next ? (next.getBoundingClientRect().top - pvTop + pv.scrollTop) : pv.scrollHeight;
    const frac = Math.min(1, Math.max(0, (topLine - curLn) / Math.max(1, nextLn - curLn)));
    const target = curY + frac * (nextY - curY);
    if (Math.abs(pv.scrollTop - target) > 1) pv.scrollTop = target;
  }
  const render = () => {
    pv.innerHTML = miniMd(normalizeBoldMd(ta.value));
    const txt = ta.value.replace(/```[\s\S]*?```/g, '').replace(/!\[[^\]]*\]\([^)]+\)/g, '').replace(/[#*`>\[\]()_-]/g, '');
    const cn = (txt.match(/[\u4e00-\u9fa5]/g) || []).length;
    const en = (txt.match(/[a-zA-Z0-9]+/g) || []).length;
    const words = cn + en;
    $('ed-count').textContent = words.toLocaleString() + ' 字';
    $('ed-read').textContent = '约 ' + Math.max(1, Math.ceil(words / 350)) + ' 分钟阅读';
    $('ed-save-state').textContent = '未保存更改';
    syncPreviewScroll();
  };
  ta.addEventListener('input', () => { pushUndo(); render(); });
  render();
  ta.addEventListener('scroll', syncPreviewScroll, { passive: true });
  // 预览里图片加载完成后高度会变化，重新按当前编辑区位置对齐，避免粘贴截图后左右错位
  pv.addEventListener('load', (e) => { if (e.target && e.target.tagName === 'IMG') syncPreviewScroll(); }, true);

  // 保持编辑区滚动位置：避免 ta.focus() 时浏览器按被重置到末尾的选区把视图滚到结尾
  const keepCaretView = (keepTop, caretPos) => {
    ta.focus({ preventScroll: true });
    ta.setSelectionRange(caretPos, caretPos);
    const caretY = (ta.value.slice(0, caretPos).match(/\n/g) || []).length * mdLineHeight();
    if (caretY >= keepTop && caretY <= keepTop + ta.clientHeight) ta.scrollTop = keepTop;
  };
  const replaceSel = (pre, post, def) => {
    const s = ta.selectionStart, t = ta.selectionEnd, sel = ta.value.slice(s, t) || def;
    const keepTop = ta.scrollTop;
    ta.value = ta.value.slice(0, s) + pre + sel + post + ta.value.slice(t);
    keepCaretView(keepTop, s + pre.length + sel.length);
    pushUndo(); render();
  };
  // 剪贴板粘贴截图自动上传到图床（与么罗博客一致；非图片粘贴走默认行为）
  ta.addEventListener('paste', async (e) => {
    const cd = e.clipboardData;
    if (!cd || !cd.items) return;
    const files = [];
    for (const it of cd.items) {
      if (it.kind === 'file' && /^image\//.test(it.type)) {
        const f = it.getAsFile();
        if (f && f.size) files.push(f);
      }
    }
    if (!files.length) return;
    e.preventDefault();
    toast('图片上传中…（' + files.length + ' 张）');
    try {
      const urls = await uploadImages(files);
      replaceSel(urls.map((u) => '![](' + u + ')\n').join(''), '', '');
      toast('已上传并插入 ' + urls.length + ' 张图片');
    } catch (err) { toast('上传失败：' + err.message); }
  });

  const prefixLines = (prefix, def) => {
    const s = ta.selectionStart, t = ta.selectionEnd;
    const keepTop = ta.scrollTop;
    const ls = ta.value.lastIndexOf('\n', s - 1) + 1;
    const le = ta.value.indexOf('\n', t);
    const end = le < 0 ? ta.value.length : le;
    const chunk = ta.value.slice(ls, end) || def;
    const next = chunk.split('\n').map((l) => prefix + l).join('\n');
    ta.value = ta.value.slice(0, ls) + next + ta.value.slice(end);
    keepCaretView(keepTop, ls + prefix.length);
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
      <div class="ed-upload-line"><input type="file" id="md-file" accept="image/*" hidden><button type="button" class="btn" id="md-pick">▣ 上传本地图片到媒体库</button><span class="muted" id="md-msg"></span></div>
      <div class="actions"><button class="btn btn-primary" id="md-ok">插入</button><button class="btn" id="md-cancel">取消</button></div>`;
    modal.hidden = false;
    $('md-url').focus();
    $('md-pick').addEventListener('click', () => $('md-file').click());
    $('md-file').addEventListener('change', async (e) => {
      const file = e.target.files[0]; if (!file) return;
      $('md-msg').textContent = '上传中…';
      try {
        const urls = await uploadImages([file]);
        $('md-url').value = urls[0]; $('md-msg').textContent = '上传成功';
        loadTree();
      } catch (err) { $('md-msg').textContent = '上传失败：' + err.message; }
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
    if (cmd === 'undo') { const v = undoStack.pop(); if (v !== undefined) { const keepTop = ta.scrollTop; redoStack.push(ta.value); ta.value = v; ta.scrollTop = keepTop; render(); } return; }
    if (cmd === 'redo') { const v = redoStack.pop(); if (v !== undefined) { const keepTop = ta.scrollTop; undoStack.push(ta.value); ta.value = v; ta.scrollTop = keepTop; render(); } return; }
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
      const s = ta.selectionStart, keepTop = ta.scrollTop;
      const ls = ta.value.lastIndexOf('\n', s - 1) + 1, le = ta.value.indexOf('\n', s);
      const end = le < 0 ? ta.value.length : le;
      const chunk = ta.value.slice(ls, end) || '列表项';
      ta.value = ta.value.slice(0, ls) + chunk.split('\n').map((l, i) => (i + 1) + '. ' + l).join('\n') + ta.value.slice(end);
      ta.scrollTop = keepTop;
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
    syncPreviewScroll();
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
    const content = buildPost(meta2, normalizeBoldMd(ta.value));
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

/* 中文加粗规范化：CommonMark/Goldmark 要求 ** 作 opener 时左侧为空白/标点、右侧非标点，
   作 closer 时左侧非标点、右侧为空白/标点；中文「字**《...》**」会判为非法定界符而原样显示星号。
   逐对校验 **...** 的定界条件，仅在失效侧补一个空格，让前台与预览一致，不误伤合法加粗 */
function normalizeBoldMd(src) {
  const lines = (src || '').split('\n');
  let fence = false;
  const isWord = (c) => !!c && /[\u4e00-\u9fa5A-Za-z0-9]/.test(c);
  const isPunc = (c) => !!c && /[《「『（(\[【，。、：；！？…"'“‘》」』）)】\]"'”’]/.test(c);
  return lines.map((line) => {
    if (/^\s*```/.test(line)) { fence = !fence; return line; }
    if (fence) return line;
    return line.replace(/\*\*([^*\n]+?)\*\*/g, (m, body, off, full) => {
      const b = off > 0 ? full[off - 1] : '';
      const a = off + m.length < full.length ? full[off + m.length] : '';
      const f = body[0] || '', l = body[body.length - 1] || '';
      const pre = (isWord(b) && isPunc(f)) ? ' ' : '';
      const post = (isWord(a) && isPunc(l)) ? ' ' : '';
      return pre + m + post;
    });
  }).join('\n');
}

/* 极简 Markdown 预览：逐块渲染并标注源行号 data-ln，供双栏按行精确对齐 */
function miniMd(src) {
  const lines = (src || '').split('\n');
  const inline = (t) => esc(t)
    .replace(/!\[([^\]]*)\]\(([^)]+)\)/g, '<img src="$2" alt="$1">')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank">$1</a>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/`([^`]+)`/g, '<code>$1</code>');
  const special = (l) => /^(#{1,6}\s|```|>|\s*[-*+]\s|\s*\d+\.\s|\s*\||\s*(-{3,}|\*{3,}|_{3,})\s*$)/.test(l);
  const out = [];
  let i = 0;
  while (i < lines.length) {
    const ln = i, line = lines[i];
    if (/^```/.test(line)) {
      let j = i + 1;
      while (j < lines.length && !/^```/.test(lines[j])) j++;
      out.push('<pre data-ln="' + ln + '">' + esc(lines.slice(i + 1, j).join('\n')) + '</pre>');
      i = j + 1; continue;
    }
    if (!line.trim()) { i++; continue; }
    const h = line.match(/^(#{1,6})\s+(.*)$/);
    if (h) { const lv = h[1].length; out.push('<h' + lv + ' data-ln="' + ln + '">' + inline(h[2]) + '</h' + lv + '>'); i++; continue; }
    if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) { out.push('<hr data-ln="' + ln + '">'); i++; continue; }
    if (/^>\s?/.test(line)) {
      const buf = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) { buf.push(lines[i].replace(/^>\s?/, '')); i++; }
      out.push('<blockquote data-ln="' + ln + '">' + inline(buf.join(' ')) + '</blockquote>');
      continue;
    }
    if (/^\s*\|/.test(line) && i + 1 < lines.length && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1])) {
      const row = (r) => r.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      const head = row(lines[i]); i += 2;
      const rows = [];
      while (i < lines.length && /^\s*\|/.test(lines[i])) { rows.push(row(lines[i])); i++; }
      out.push('<table data-ln="' + ln + '"><thead><tr>' + head.map((c) => '<th>' + inline(c) + '</th>').join('') + '</tr></thead><tbody>' +
        rows.map((r) => '<tr>' + r.map((c) => '<td>' + inline(c) + '</td>').join('') + '</tr>').join('') + '</tbody></table>');
      continue;
    }
    if (/^\s*(?:[-*+]|\d+\.)\s+/.test(line)) {
      const buf = [];
      while (i < lines.length && /^\s*(?:[-*+]|\d+\.)\s+/.test(lines[i])) { buf.push(lines[i].replace(/^\s*(?:[-*+]|\d+\.)\s+/, '')); i++; }
      out.push('<ul data-ln="' + ln + '">' + buf.map((x) => '<li>' + inline(x) + '</li>').join('') + '</ul>');
      continue;
    }
    const buf = [line]; i++;
    while (i < lines.length && lines[i].trim() && !special(lines[i])) { buf.push(lines[i]); i++; }
    out.push('<p data-ln="' + ln + '">' + inline(buf.join('\n')).replace(/\n/g, '<br>') + '</p>');
  }
  return out.join('') || '<p class="muted" style="font-size:13px">开始写作后，这里会显示排版效果…</p>';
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
    try {
      const urls = await uploadImages([file]);
      toast('上传成功：' + urls[0]); await loadTree(); navigate('media');
    } catch (err) { toast('上传失败：' + err.message); }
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

/* 从 WordPress / 其他 CMS 主题 style.css 提取元信息与主色，生成静态站兼容主题 */
function wpStyleToTheme(css, id, name) {
  const header = css.slice(0, 4000);
  const get = (k) => (header.match(new RegExp('^\\s*' + k + '\\s*:\\s*(.+)$', 'im')) || [])[1]?.trim() || '';
  const wpName = get('Theme Name') || name || id;
  const wpDesc = get('Description') || '';
  const wpVer = get('Version') || '1.0';
  // 统计 CSS 中出现频率较高的彩色 hex，取最醒目的作为强调色
  const colors = (css.match(/#([0-9a-f]{6}|[0-9a-f]{3})\b/gi) || []).map((x) => x.toLowerCase());
  const freq = {};
  for (const c of colors) freq[c] = (freq[c] || 0) + 1;
  const isGray = (h) => {
    const s = h.replace('#', '');
    const r = parseInt(s.length === 3 ? s[0] + s[0] : s.slice(0, 2), 16);
    const g = parseInt(s.length === 3 ? s[1] + s[1] : s.slice(2, 4), 16);
    const b = parseInt(s.length === 3 ? s[2] + s[2] : s.slice(4, 6), 16);
    return Math.max(r, g, b) - Math.min(r, g, b) < 28;
  };
  const ranked = Object.entries(freq).sort((a, b) => b[1] - a[1]);
  const accent = ranked.find(([c]) => !isGray(c) && !/^(#fff|#ffffff|#000|#000000)$/.test(c))?.[0] || '#3b5bdb';
  const dark = ranked.find(([c]) => isGray(c) && parseInt(c.slice(1, 3), 16) < 90)?.[0] || '#1e293b';
  const body = `/* 由 WordPress 主题「${wpName}」配色自动生成 · 新页 XinPress 静态兼容版 */
body[data-theme="${id}"]{
  --accent:${accent}; --text:${dark}; --bg:#ffffff; --surface:#f8fafc;
  --border:#e2e8f0; --muted:#64748b; --soft:${accent}14; --radius:12px;
}
body[data-theme="${id}"] .site-header,
body[data-theme="${id}"] .blog-header{border-bottom:2px solid ${accent}}
body[data-theme="${id}"] .btn-primary,
body[data-theme="${id}"] .blog-write{background:${accent};border-color:${accent}}
`;
  const meta = { id, name: wpName, desc: (wpDesc || '').slice(0, 100) || '从 WordPress 主题提取配色生成', version: wpVer, source: 'wordpress' };
  return { css: body, meta };
}

async function uploadThemeZip(file) {
  const entries = await unzipEntries(await file.arrayBuffer());
  const text = (u8) => new TextDecoder().decode(u8);
  const byBase = (base) => entries.find((e) => e.name.split('/').pop() === base);
  let cssEntry = byBase('theme.css');
  let cfgEntry = byBase('theme.json');
  let meta = {};
  let fromWp = false, wpName = '';
  const wpStyle = byBase('style.css');
  const wpFunctions = entries.some((e) => e.name.split('/').pop() === 'functions.php');

  if (!cssEntry && wpStyle && wpFunctions) {
    // WordPress 主题包：提取配色与元信息，转换为静态站可用的换肤主题
    const generated = wpStyleToTheme(text(wpStyle.data), '', file.name.replace(/\.zip$/i, ''));
    cssEntry = { name: 'theme.css', data: new TextEncoder().encode(generated.css) };
    cfgEntry = { name: 'theme.json', data: new TextEncoder().encode(JSON.stringify(generated.meta, null, 2)) };
    meta = generated.meta;
    fromWp = true; wpName = generated.meta.name;
  } else if (!cssEntry && wpStyle && /Theme Name\s*:/i.test(text(wpStyle.data).slice(0, 1500))) {
    const generated = wpStyleToTheme(text(wpStyle.data), '', file.name.replace(/\.zip$/i, ''));
    cssEntry = { name: 'theme.css', data: new TextEncoder().encode(generated.css) };
    cfgEntry = { name: 'theme.json', data: new TextEncoder().encode(JSON.stringify(generated.meta, null, 2)) };
    meta = generated.meta;
    fromWp = true; wpName = generated.meta.name;
  }
  if (!cssEntry) throw new Error('未识别到主题：请上传含 theme.css 的新页主题包，或 WordPress 主题 ZIP（含 style.css / functions.php）');
  if (cfgEntry) { try { meta = JSON.parse(text(cfgEntry.data)); } catch (_) { throw new Error('theme.json 格式错误'); } }
  let id = String(meta.id || file.name.replace(/\.zip$/i, '') || '').toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-|-$/g, '');
  if (!id || BUILTIN_THEMES.some((t) => t.id === id)) id = 'theme-' + Date.now().toString(36);
  if (fromWp) meta.desc = '从 WordPress 主题「' + wpName + '」提取配色生成（静态站兼容）';
  const allowed = entries.filter((e) => {
    const base = e.name.split('/').pop();
    return base === 'theme.css' || base === 'theme.json' || /^preview\.(png|jpe?g|gif|webp|svg)$/i.test(base)
      || (fromWp && /^screenshot\.(png|jpe?g|gif|webp)$/i.test(base));
  });
  const files = [];
  for (const e of allowed) {
    const base = e.name.split('/').pop();
    const target = base === 'theme.css' ? 'theme.css' : (base === 'theme.json' ? 'theme.json'
      : (/^screenshot\./i.test(base) ? 'preview.' + base.split('.').pop().replace(/jpeg/i, 'jpg') : base.replace(/\.jpeg$/i, '.jpg')));
    await api('/api/content/static/themes/' + id + '/' + target, {
      method: 'PUT', body: JSON.stringify({ base64: bytesToB64(e.data), message: 'Upload theme ' + id + '/' + target })
    });
    files.push(target);
  }
  if (!files.includes('theme.css')) {
    await api('/api/content/static/themes/' + id + '/theme.css', {
      method: 'PUT', body: JSON.stringify({ base64: bytesToB64(cssEntry.data), message: 'Upload theme ' + id + '/theme.css' })
    });
    files.push('theme.css');
  }
  if (!files.includes('theme.json')) {
    await api('/api/content/static/themes/' + id + '/theme.json', {
      method: 'PUT', body: JSON.stringify({ base64: bytesToB64(new TextEncoder().encode(JSON.stringify(meta, null, 2))), message: 'Upload theme ' + id + '/theme.json' })
    });
    files.push('theme.json');
  }
  const custom = state.siteCfg.data.custom_themes || [];
  const entry = { id, name: meta.name || id, desc: meta.desc || meta.description || '', version: meta.version || '1.0', files, source: meta.source || 'xinpress' };
  const idx = custom.findIndex((x) => x.id === id);
  idx >= 0 ? (custom[idx] = entry) : custom.push(entry);
  state.siteCfg.data.custom_themes = custom;
  await saveSiteCfg('Add theme ' + id);
  return { entry, fromWp, wpName };
}

/* 可视化换肤：无需写 CSS，选配色即可生成主题包 */
const PALETTES = [
  { name: '靛蓝经典', accent: '#3b5bdb', text: '#1e293b', bg: '#ffffff', surface: '#f8fafc' },
  { name: '墨绿书卷', accent: '#0f766e', text: '#1c1917', bg: '#fdfcf8', surface: '#f5f3ec' },
  { name: '暖橘晨光', accent: '#ea580c', text: '#292524', bg: '#fffdf9', surface: '#fef3e7' },
  { name: '玫瑰豆沙', accent: '#be185d', text: '#27272a', bg: '#fffafb', surface: '#fdf2f6' },
  { name: '暗夜天青', accent: '#38bdf8', text: '#e2e8f0', bg: '#0f172a', surface: '#1e293b' }
];
const makePaletteCss = (id, p) => `/* 新页可视化换肤：${p.name} */
body[data-theme="${id}"]{
  --accent:${p.accent}; --text:${p.text}; --bg:${p.bg}; --surface:${p.surface};
  --border:${p.bg === '#ffffff' ? '#e2e8f0' : '#334155'}; --muted:#64748b;
  --soft:${p.accent}18; --radius:12px;
}
body[data-theme="${id}"] .site-header,
body[data-theme="${id}"] .blog-header{border-bottom:2px solid ${p.accent}}
body[data-theme="${id}"] .btn-primary,
body[data-theme="${id}"] .blog-write{background:${p.accent};border-color:${p.accent}}
`;

async function viewThemes() {
  const cur = state.siteCfg.data.theme || 'corporate';
  const custom = state.siteCfg.data.custom_themes || [];
  $('main').innerHTML = `
    <h1>外观 · 主题</h1>
    <p class="muted">点击卡片切换，全站自适应；保存后约 1 分钟重建生效。主题内容可在「站点设置」里替换图文。</p>
    <div class="theme-grid">
      ${BUILTIN_THEMES.map((t) => `<div class="theme-card theme-${t.id} ${cur === t.id ? 'active' : ''}" data-t="${t.id}">
        <div class="theme-thumb" style="padding:0;height:150px"><img src="/admin/thumbs/${t.id}.webp?v=20261225j" alt="${t.name}缩略图" style="width:100%;height:100%;object-fit:cover;object-position:top center;display:block"></div>
        <div class="theme-info"><b>${t.name} ${cur === t.id ? '✓ 当前' : ''}</b><span>${t.desc}</span></div>
      </div>`).join('')}
      ${custom.map((t) => `<div class="theme-card theme-custom ${cur === t.id ? 'active' : ''}" data-t="${esc(t.id)}">
        <div class="theme-thumb" style="padding:0;height:150px"><img src="${(t.files || []).some((f) => /^preview\./.test(f)) ? '/themes/' + esc(t.id) + '/' + (t.files || []).find((f) => /^preview\./.test(f)) : '/admin/thumbs/blog.webp?v=20261225j'}" alt="${esc(t.name)}缩略图" style="width:100%;height:100%;object-fit:cover;object-position:top center"></div>
        <div class="theme-info"><b>${esc(t.name)} ${cur === t.id ? '✓ 当前' : ''}</b><span>${esc(t.desc || '自定义主题')} · v${esc(t.version || '1.0')}</span>
          <div class="row-actions" style="margin-top:8px">
            <button class="btn btn-sm" onclick="event.stopPropagation();window.__editCss('${esc(t.id)}')">编辑 CSS</button>
            <button class="btn btn-sm btn-danger" onclick="event.stopPropagation();window.__delTheme('${esc(t.id)}')">删除</button>
          </div>
        </div>
      </div>`).join('')}
    </div>
    <div class="panel" style="margin-top:18px">
      <h2>可视化换肤（不会写代码也能做主题）</h2>
      <p class="muted" style="margin:0 0 12px">选一套配色或自定义颜色，点「生成并应用」即可自动创建一套新主题，无需手写 CSS。</p>
      <div id="palette-list" class="palette-list">${PALETTES.map((p, i) => `<button type="button" class="palette-chip" data-p="${i}"><i style="background:${p.accent}"></i>${p.name}</button>`).join('')}</div>
      <div class="form-row" style="margin-top:12px">
        <label>主题名称<input id="pal-name" value="我的主题" placeholder="例如：品牌蓝"></label>
        <label>强调色<input id="pal-accent" type="color" value="#3b5bdb"></label>
        <label>文字色<input id="pal-text" type="color" value="#1e293b"></label>
        <label>背景色<input id="pal-bg" type="color" value="#ffffff"></label>
      </div>
      <div class="actions" style="margin-top:10px"><button class="btn btn-primary" id="pal-apply">生成并应用</button></div>
    </div>
    <div class="panel" style="margin-top:18px">
      <h2>上传主题包（支持新页 ZIP / WordPress 主题 ZIP）</h2>
      <p class="muted" style="margin:0 0 12px">
        · <b>新页主题包</b>：含 <code>theme.css</code>（必需）、<code>theme.json</code>、<code>preview.png</code>，可直接换肤。<br>
        · <b>WordPress / Typecho 等 CMS 主题 ZIP</b>：直接上传即可自动识别 <code>style.css</code>，提取主题名与主色生成同色系兼容主题。<br>
        <span style="color:#b45309">说明：WP 主题是 PHP 模板，依赖 WordPress 运行环境与数据库，无法在静态站 1:1 直接运行；这里做的是「配色与品牌风格一键迁移」，布局沿用新页内置模板。</span>
      </p>
      <div class="upload-zone" id="theme-drop">点击选择 ZIP 主题包，或拖拽到此处（≤ 4MB）<br><input type="file" id="theme-zip" accept=".zip,application/zip" hidden></div>
      <div class="actions"><button class="btn" id="theme-sample">下载示例主题包（暗夜极简）</button></div>
    </div>`;
  document.querySelectorAll('.theme-card').forEach((card) => card.addEventListener('click', async () => {
    const t = card.dataset.t;
    if (t === state.siteCfg.data.theme) return toast('已在使用该主题');
    state.siteCfg.data.theme = t;
    try {
      await saveSiteCfg('Switch theme to ' + t);
      toast('主题已保存，等待线上重建生效…');
      navigate('themes');
      let n = 0;
      const timer = setInterval(async () => {
        const l = await liveTheme();
        if (l === t) { clearInterval(timer); toast('主题「' + themeLabel(t) + '」已在前台生效'); }
        else if (++n > 18) { clearInterval(timer); toast('重建时间较长，请稍后刷新前台确认'); }
      }, 8000);
    }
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
      const res = await uploadThemeZip(file);
      toast(res.fromWp
        ? '已识别 WordPress 主题「' + res.wpName + '」，按配色生成兼容主题「' + res.entry.name + '」，点卡片即可切换'
        : '主题「' + res.entry.name + '」已上传，点卡片即可切换');
      navigate('themes');
    } catch (err) { toast('上传失败：' + err.message); zone.textContent = '点击选择 ZIP 主题包，或拖拽到此处（≤ 4MB）'; }
  }
  $('theme-sample').addEventListener('click', () => {
    const blob = makeStoreZip([['midnight/theme.css', SAMPLE_CSS], ['midnight/theme.json', SAMPLE_JSON]]);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = 'xinpress-theme-midnight.zip'; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  document.querySelectorAll('[data-p]').forEach((chip) => chip.addEventListener('click', () => {
    const p = PALETTES[+chip.dataset.p];
    document.querySelectorAll('[data-p]').forEach((x) => x.classList.remove('on'));
    chip.classList.add('on');
    $('pal-name').value = p.name;
    $('pal-accent').value = p.accent; $('pal-text').value = p.text; $('pal-bg').value = p.bg;
  }));
  $('pal-apply').addEventListener('click', async () => {
    const name = ($('pal-name').value || '').trim() || '我的主题';
    const id = 'pal-' + Date.now().toString(36);
    const p = { name, accent: $('pal-accent').value, text: $('pal-text').value, bg: $('pal-bg').value, surface: $('pal-bg').value === '#0f172a' ? '#1e293b' : '#f8fafc' };
    try {
      await api('/api/content/static/themes/' + id + '/theme.css', {
        method: 'PUT', body: JSON.stringify({ content: makePaletteCss(id, p), message: 'Create palette theme ' + id })
      });
      const custom = state.siteCfg.data.custom_themes || [];
      custom.push({ id, name, desc: '可视化配色主题', version: '1.0', source: 'palette', files: ['theme.css'] });
      state.siteCfg.data.custom_themes = custom;
      state.siteCfg.data.theme = id;
      await saveSiteCfg('Apply palette theme ' + id);
      toast('主题「' + name + '」已生成并应用，等待线上重建…');
      navigate('themes');
    } catch (e) { toast('生成失败：' + e.message); }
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

/* 顶部导航栏编辑器（主站 + 单页落地） */
const navRows = (key, items) => (items || []).map((x, i) => `<div class="ed-repeat-row" data-nav-row="${key}" data-i="${i}">
  <input data-nav-label="${key}" value="${esc(x.label || '')}" placeholder="菜单名称">
  <input data-nav-url="${key}" value="${esc(x.url || '')}" placeholder="链接地址，如 /posts/ 或 https://...">
  <label class="nav-blank"><input type="checkbox" data-nav-blank="${key}" ${x.blank ? 'checked' : ''}> 新窗口</label>
  <button type="button" class="btn btn-sm btn-danger" data-nav-del="${key}" data-i="${i}">删除</button>
</div>`).join('');
const navPanel = (key, title, items) => `<div class="panel"><h2>${title}</h2>
  <div id="nav-${key}">${navRows(key, items)}</div>
  <div class="actions" style="margin-top:8px"><button type="button" class="btn btn-sm" data-nav-add="${key}">+ 新增菜单项</button></div>
</div>`;
const collectNav = (key) => Array.from(document.querySelectorAll(`[data-nav-label="${key}"]`)).map((el) => {
  const row = el.closest('.ed-repeat-row');
  return {
    label: el.value.trim(),
    url: row?.querySelector(`[data-nav-url="${key}"]`)?.value.trim() || '',
    blank: !!row?.querySelector(`[data-nav-blank="${key}"]`)?.checked
  };
}).filter((x) => x.label || x.url);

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
      <p class="muted" style="margin:12px 0 0">分类在左侧「▥ 分类」中单独管理，支持自定义标题与 URL 路径。</p>
    </div>
    <div class="panel"><h2>图片上传 / 图床</h2>
      <p class="muted" style="margin:0 0 12px">启用外部图床后，写作时<strong>粘贴截图自动上传</strong>，选图也直接上传并返回永久外链（如 <code>https://img.inurl.link/api/paste-upload</code>）；关闭则存入本站媒体库。</p>
      <label class="nav-blank" style="display:inline-flex;margin-bottom:10px"><input type="checkbox" data-k="imageHost.enabled" ${d.imageHost?.enabled ? 'checked' : ''}> 启用外部图床（粘贴截图自动上传）</label>
      ${field('imageHost.url', '图床上传接口 URL', d.imageHost?.url)}
    </div>
    <div class="panel"><h2>右侧栏模块（博客首页 / 分类页 / 文章页）</h2>
      <p class="muted" style="margin:0 0 12px">勾选需要显示的右侧栏模块，取消勾选即隐藏；全部取消时正文自动占满宽度。</p>
      <div style="display:flex;flex-wrap:wrap;gap:10px 22px">
        <label class="nav-blank" style="display:inline-flex"><input type="checkbox" data-k="sidebar.author" ${d.sidebar?.author !== false ? 'checked' : ''}> 博主卡片（横幅 / 头像 / 社交按钮）</label>
        <label class="nav-blank" style="display:inline-flex"><input type="checkbox" data-k="sidebar.recent" ${d.sidebar?.recent !== false ? 'checked' : ''}> 最新文章</label>
        <label class="nav-blank" style="display:inline-flex"><input type="checkbox" data-k="sidebar.tags" ${d.sidebar?.tags !== false ? 'checked' : ''}> 标签云</label>
        <label class="nav-blank" style="display:inline-flex"><input type="checkbox" data-k="sidebar.categories" ${d.sidebar?.categories !== false ? 'checked' : ''}> 分类目录</label>
      </div>
    </div>
    ${navPanel('main', '顶部导航栏 · 企业官网 / 个人博客', d.nav)}
    ${navPanel('landing', '顶部导航栏 · 单页落地', d.landing?.nav)}
    <div class="panel"><h2>文章评论区（Giscus · GitHub Discussions 驱动）</h2>
      <p class="muted" style="margin:0 0 12px">基于 GitHub Discussions 的免费评论系统，无需数据库。留空则关闭评论；客户可换成自己的仓库与 Discussion 分类。</p>
      <label class="nav-blank" style="display:inline-flex;margin-bottom:10px"><input type="checkbox" data-k="comments.enabled" ${d.comments?.enabled ? 'checked' : ''}> 启用文章评论</label>
      ${field('comments.repo', 'GitHub 仓库（owner/repo）', d.comments?.repo)}
      ${field('comments.repoId', '仓库 ID（R_...）', d.comments?.repoId)}
      <div class="form-row">${field('comments.category', 'Discussion 分类名', d.comments?.category)}${field('comments.categoryId', '分类 ID（DIC_...）', d.comments?.categoryId)}</div>
      <div class="form-row">${field('comments.theme', '评论框主题（light / dark）', d.comments?.theme)}${field('comments.lang', '语言（zh-CN）', d.comments?.lang)}</div>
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
      <div class="form-row">${field('landing.hero.button_text', '主按钮文字', d.landing.hero.button_text)}${field('landing.hero.button_url', '主按钮链接', d.landing.hero.button_url)}</div>
      <div class="form-row">${field('landing.header_cta.label', '顶栏右侧按钮文字（留空隐藏）', d.landing.header_cta?.label)}${field('landing.header_cta.url', '顶栏右侧按钮链接', d.landing.header_cta?.url)}</div>
      ${field('landing.about.title', '关于区标题', d.landing.about.title)}
      ${field('landing.about.body', '关于区正文', d.landing.about.body)}
      ${field('landing.about.image', '关于区配图 URL', d.landing.about.image)}
      ${field('landing.contact.email', '联系邮箱', d.landing.contact.email)}
      ${field('landing.contact.note', '联系说明', d.landing.contact.note)}
      <h3 style="font-size:13px;color:var(--accent);margin:18px 0 0">人像右侧 4 个社交按钮（按原站弧形顺序）</h3>
      ${(d.landing.social || []).slice(0, 4).map((s, i) => `<div class="ed-repeat-row">
        <input data-k="landing.social.${i}.label" value="${esc(s.label)}" placeholder="名称">
        <input data-k="landing.social.${i}.url" value="${esc(s.url)}" placeholder="链接">
        <select data-k="landing.social.${i}.icon"><option value="facebook" ${s.icon === 'facebook' ? 'selected' : ''}>Facebook</option><option value="github" ${s.icon === 'github' ? 'selected' : ''}>GitHub</option><option value="twitter" ${s.icon === 'twitter' ? 'selected' : ''}>X / Twitter</option><option value="linkedin" ${s.icon === 'linkedin' ? 'selected' : ''}>LinkedIn</option></select>
      </div>`).join('')}
    </div>
    <div class="actions"><button class="btn btn-primary" id="site-save">保存全部设置</button></div>`;
  const collect = () => {
    document.querySelectorAll('[data-k]').forEach((el) => {
      const v = el.type === 'checkbox' ? el.checked : el.value;
      setPath(state.siteCfg.data, el.dataset.k, v);
    });
    state.siteCfg.data.nav = collectNav('main');
    state.siteCfg.data.landing.nav = collectNav('landing');
  };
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
  document.querySelectorAll('[data-nav-add]').forEach((b) => b.addEventListener('click', () => {
    collect();
    const key = b.dataset.navAdd;
    const arr = key === 'main' ? state.siteCfg.data.nav : (state.siteCfg.data.landing.nav = state.siteCfg.data.landing.nav || []);
    arr.push({ label: '新菜单', url: '/', blank: false });
    viewSite();
  }));
  $('main').onclick = (e) => {
    const del = e.target.closest('[data-nav-del]');
    if (!del) return;
    collect();
    const key = del.dataset.navDel, i = +del.dataset.i;
    if (key === 'main') state.siteCfg.data.nav.splice(i, 1);
    else state.siteCfg.data.landing.nav.splice(i, 1);
    viewSite();
  };
  $('site-save').addEventListener('click', async () => {
    collect();
    try { await saveSiteCfg('Update site settings'); toast('设置已保存，约 1 分钟后生效'); }
    catch (e) { toast('保存失败：' + e.message); }
  });
}
function setPath(obj, path, val) {
  const keys = path.split('.'); let o = obj;
  for (let i = 0; i < keys.length - 1; i++) {
    if (!o[keys[i]] || typeof o[keys[i]] !== 'object') o[keys[i]] = {};
    o = o[keys[i]];
  }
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

/* ---------- 无损系统更新 ---------- */
async function viewUpdate() {
  const d = await api('/api/update');
  const ro = !!state.status.readOnly;
  const canUpdate = !ro && (d.hasUpdate || d.inProgress);
  const notice = state.updNotice || '';
  state.updNotice = '';
  $('main').innerHTML = `
    <h1>系统更新</h1>
    <div class="panel">
      <h2>新页 XinPress 版本</h2>
      <p class="muted" style="margin:0 0 14px">一键同步官方最新程序文件。更新<strong>只覆盖系统代码</strong>，您的文章、页面、站点设置、分类、上传图片与自定义主题均完好保留。</p>
      <div class="upd-grid">
        <div class="upd-card"><div class="l">当前版本</div><div class="n">v${esc(d.current)}</div></div>
        <div class="upd-card"><div class="l">最新版本</div><div class="n">v${esc(d.latest)}</div></div>
        <div class="upd-card"><div class="l">发布日期</div><div class="n" style="font-size:15px">${esc(d.released || '—')}</div></div>
      </div>
      <div id="upd-status" class="upd-status ${d.hasUpdate && !notice ? 'has' : 'ok'}">
        ${notice ? esc(notice) : d.inProgress ? '上次更新未完成，点击继续同步。' : d.hasUpdate ? '发现新版本，可一键无损升级。' : '当前已是最新版本 ✓'}
      </div>
      <div id="upd-progress" class="upd-progress" hidden><div id="upd-bar" class="upd-bar"></div><span id="upd-txt"></span></div>
      <div class="actions">
        ${canUpdate ? '<button class="btn btn-primary" id="upd-run">' + (d.inProgress ? '继续更新' : '立即更新到 v' + esc(d.latest)) + '</button>' : ''}
        <button class="btn" id="upd-check">检查更新</button>
      </div>
      <p class="muted" style="margin:12px 0 0;font-size:12px">上游模板：<code>${esc(d.upstream)}</code> · 受保护目录：<code>data/site.json</code>、<code>content/</code>、<code>static/uploads/</code>、<code>static/themes/</code>、<code>wrangler.toml</code></p>
    </div>
    ${(d.changelog || []).length ? `<div class="panel"><h2>v${esc(d.latest)} 更新日志</h2><ul class="upd-log">${d.changelog.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}
    <div class="panel"><h2>更新说明</h2>
      <p class="muted" style="margin:0">更新提交到您自己的 GitHub 仓库后，Cloudflare Pages 会自动重建并上线（约 1 分钟）。若您手动修改过系统模板文件，升级将恢复为官方版本；站点设置文章内容不受影响。</p>
    </div>`;

  const setStatus = (msg, cls = 'ok') => { const el = $('upd-status'); if (el) { el.textContent = msg; el.className = 'upd-status ' + cls; } };
  const setProgress = (done, total) => {
    const box = $('upd-progress'); if (!box) return;
    box.hidden = false;
    $('upd-bar').style.width = Math.round(done / Math.max(total, 1) * 100) + '%';
    $('upd-txt').textContent = `正在同步系统文件 ${done} / ${total}`;
  };
  $('upd-check').addEventListener('click', () => viewUpdate());
  const run = $('upd-run');
  if (run) run.addEventListener('click', async () => {
    run.disabled = true; run.textContent = '正在更新…';
    try {
      let res = await api('/api/update', { method: 'POST', body: JSON.stringify({ action: 'start' }) });
      while (res && !res.done) {
        setProgress(res.progress.done, res.progress.total);
        res = await api('/api/update', { method: 'POST', body: JSON.stringify({ action: 'continue' }) });
      }
      state.updNotice = res?.upToDate ? '当前已是最新版本，无需更新'
        : `升级成功：v${res.version}（${(res.updated || []).length} 个文件更新，${(res.deleted || []).length} 个旧文件清理），约 1 分钟后自动生效，内容与设置未受影响`;
      toast('系统更新完成，内容与设置未受影响');
      await viewUpdate();
    } catch (e) {
      setStatus('更新失败：' + e.message, 'has');
      toast('更新失败：' + e.message);
      run.disabled = false; run.textContent = '重试更新';
    }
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
