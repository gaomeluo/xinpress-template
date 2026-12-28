// 无损系统更新：只同步系统程序文件，绝不触碰 site.json / content / uploads / themes
import { requireWrite, isAuthed, json, unauthorized, demoEnabled } from '../_lib/auth.js';
import { getFile, ghFetch, ghConfig } from '../_lib/github.js';
import { upstreamFetch, upstreamRepo, isSystemFile, isUserData } from '../_lib/upstream.js';

const PLAN_KEY = 'system_update_plan';
const INSTALL_ID_KEY = 'xp_install_id';
const STATS_ENDPOINT = 'https://xinpress.inurl.link/api/stats/ping';
const BATCH = 14; // 每批最多处理文件数，控制 Cloudflare 单请求 subrequest 数（< 50）

/* 匿名装机心跳：仅上报随机 install_id + 版本号 + 部署类型，不含邮箱/域名/IP。
   异步非阻塞，失败静默，绝不影响后台检查更新。 */
async function pingStats(kv, version, deploy, ctx) {
  try {
    let id = kv ? await kv.get(INSTALL_ID_KEY) : null;
    if (!id) {
      id = (globalThis.crypto?.randomUUID
        ? globalThis.crypto.randomUUID()
        : Date.now().toString(36) + Math.random().toString(36).slice(2, 10));
      if (kv) await kv.put(INSTALL_ID_KEY, id);
    }
    const task = fetch(STATS_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ install_id: id, version: version || '', deploy: deploy || 'cloud' }),
      signal: AbortSignal.timeout(3000)
    }).catch(() => {});
    if (ctx && ctx.waitUntil) ctx.waitUntil(task);
    else await Promise.race([task, new Promise((r) => setTimeout(r, 250))]);
  } catch (_) {}
}

const b64dec = (s) => new TextDecoder().decode(Uint8Array.from(atob((s || '').replace(/\n/g, '')), (c) => c.charCodeAt(0)));
const readVer = async (fetcher, env) => {
  const r = await fetcher(env, '/contents/data/version.json');
  if (!r.ok || !r.data || !r.data.content) return null;
  try { return JSON.parse(b64dec(r.data.content)); } catch (_) { return null; }
};

function cmpVer(a, b) {
  const x = String(a || '0.0.0').split('.').map((n) => parseInt(n, 10) || 0);
  const y = String(b || '0.0.0').split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0);
  }
  return 0;
}

export async function onRequest({ request, env, ctx }) {
  if (request.method !== 'GET' && request.method !== 'POST') return json({ error: '不支持的方法' }, 405);
  const isDemo = demoEnabled(request, env);
  if (request.method === 'POST') {
    // 演示站含专属预览资源，禁止对标准模板仓执行覆盖式升级
    if (isDemo) return json({ error: '演示站不支持系统更新，请下载标准系统自行部署' }, 403);
    const g = await requireWrite(request, env);
    if (g.error) return g.error;
  } else if (!(await isAuthed(request, env))) return unauthorized();

  const upstream = upstreamRepo(env);
  const kv = env.XINPRESS_KV;
  const localVer = await readVer((e, p) => getFile(e, p.replace(/^\/contents\//, '')), env);
  const remoteVer = await readVer(upstreamFetch, env);
  if (!remoteVer || !remoteVer.version) return json({ error: '无法读取上游版本信息，请稍后重试' }, 502);

  /* ---------- GET：检查更新（同时上报匿名心跳） ---------- */
  if (request.method === 'GET') {
    // 演示站不计入装机统计
    if (!isDemo) {
      const deploy = env && env.XP_STANDALONE ? 'server' : 'cloud';
      await pingStats(kv, localVer?.version || '0.0.0', deploy, ctx);
    }
    let plan = null;
    try { if (kv) plan = JSON.parse(await kv.get(PLAN_KEY) || 'null'); } catch (_) {}
    return json({
      current: localVer?.version || '0.0.0',
      latest: remoteVer.version,
      released: remoteVer.released || '',
      changelog: remoteVer.changelog || [],
      notice: remoteVer.notice || '',
      upstream,
      demoOnly: isDemo,
      hasUpdate: cmpVer(remoteVer.version, localVer?.version || '0.0.0') > 0,
      inProgress: !!(plan && plan.cursor < plan.toUpdate.length),
      progress: plan ? { done: plan.cursor, total: plan.toUpdate.length } : null
    });
  }

  /* ---------- POST：执行/继续升级 ---------- */
  let body = {};
  try { body = await request.json(); } catch (_) {}
  let plan = null;
  try { if (kv) plan = JSON.parse(await kv.get(PLAN_KEY) || 'null'); } catch (_) {}

  // 开始新一轮升级：计算系统文件差异并建立计划
  if (body.action !== 'continue' || !plan) {
    const [uTree, lTree] = await Promise.all([
      upstreamFetch(env, '/git/trees/main?recursive=1'),
      ghFetch(env, '/repos/{owner}/{repo}/git/trees/main?recursive=1')
    ]);
    if (!uTree.ok || !lTree.ok) return json({ error: '读取仓库目录失败，请检查 GITHUB_TOKEN 权限' }, 502);
    const uFiles = (uTree.data.tree || []).filter((t) => t.type === 'blob' && isSystemFile(t.path));
    const lMap = Object.fromEntries((lTree.data.tree || []).filter((t) => t.type === 'blob').map((t) => [t.path, t.sha]));
    const uPaths = new Set(uFiles.map((t) => t.path));
    const toUpdate = uFiles.filter((t) => lMap[t.path] !== t.sha).map((t) => ({ path: t.path, sha: t.sha }));
    const toDelete = Object.keys(lMap).filter((p) => isSystemFile(p) && !uPaths.has(p));
    plan = { upstream, version: remoteVer.version, toUpdate, toDelete, cursor: 0, started: Date.now() };
  }

  // 分批把上游 blob 内容写入客户仓（Git blob 内容寻址，sha 跨仓一致）
  const end = Math.min(plan.cursor + BATCH, plan.toUpdate.length);
  const doneNow = [];
  for (let i = plan.cursor; i < end; i++) {
    const f = plan.toUpdate[i];
    const b = await upstreamFetch(env, '/git/blobs/' + f.sha);
    if (!b.ok || typeof b.data?.content !== 'string') {
      return json({ error: '读取上游文件失败：' + f.path, detail: b.status }, 502);
    }
    const w = await ghFetch(env, '/repos/{owner}/{repo}/git/blobs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: b.data.content, encoding: 'base64' })
    });
    if (!w.ok) return json({ error: '写入文件失败：' + f.path, detail: w.data }, 502);
    doneNow.push(f.path);
  }
  plan.cursor = end;

  // 尚未处理完：保存进度，让前端继续下一批
  if (plan.cursor < plan.toUpdate.length) {
    try { if (kv) await kv.put(PLAN_KEY, JSON.stringify(plan), { expirationTtl: 1800 }); } catch (_) {}
    return json({ ok: true, done: false, progress: { done: plan.cursor, total: plan.toUpdate.length }, updated: doneNow });
  }

  // 全部就绪：单次 Git Trees commit 应用变更（含删除上游已移除的旧系统文件）
  const tree = [
    ...plan.toUpdate.map((f) => ({ path: f.path, mode: '100644', type: 'blob', sha: f.sha })),
    ...plan.toDelete.map((p) => ({ path: p, mode: '100644', type: 'blob', sha: null }))
  ];
  const { branch, repo } = ghConfig(env);
  if (tree.length) {
    const ref = await ghFetch(env, `/repos/{owner}/{repo}/git/ref/heads/${encodeURIComponent(branch)}`);
    if (!ref.ok) return json({ error: '读取分支失败' }, 502);
    const parent = ref.data.object.sha;
    const base = await ghFetch(env, `/repos/{owner}/{repo}/git/commits/${parent}`);
    const t = await ghFetch(env, '/repos/{owner}/{repo}/git/trees', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ base_tree: base.data.tree.sha, tree })
    });
    if (!t.ok) return json({ error: '生成提交树失败', detail: t.data }, 502);
    const c = await ghFetch(env, '/repos/{owner}/{repo}/git/commits', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: `chore: update XinPress system to v${remoteVer.version}`, tree: t.data.sha, parents: [parent] })
    });
    if (!c.ok) return json({ error: '创建提交失败', detail: c.data }, 502);
    const p = await ghFetch(env, `/repos/{owner}/{repo}/git/refs/heads/${encodeURIComponent(branch)}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sha: c.data.sha })
    });
    if (!p.ok) return json({ error: '更新分支失败' }, 502);
    try { if (kv) await kv.delete('posts_index:' + repo); } catch (_) {}
    try { if (kv) await kv.delete(PLAN_KEY); } catch (_) {}
    return json({
      ok: true, done: true, version: remoteVer.version,
      updated: plan.toUpdate.map((f) => f.path), deleted: plan.toDelete,
      commit: c.data.sha.slice(0, 7), protected: ['data/site.json', 'content/', 'static/uploads/', 'static/themes/']
    });
  }
  try { if (kv) await kv.delete(PLAN_KEY); } catch (_) {}
  return json({ ok: true, done: true, version: localVer?.version || remoteVer.version, upToDate: true });
}
