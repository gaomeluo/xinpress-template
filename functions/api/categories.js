// 分类管理：标题与 URL 路径（slug）均可自定义，自动生成 Hugo term 页并同步文章分类
import { isAuthed, json, unauthorized, requireWrite } from '../_lib/auth.js';
import { getFile, putFile, deleteFile, listTree } from '../_lib/github.js';
import { postsCacheKey } from './posts.js';

const b64enc = (s) => {
  const bytes = new TextEncoder().encode(s);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
};
const b64dec = (s) => new TextDecoder().decode(Uint8Array.from(atob((s || '').replace(/\n/g, '')), (c) => c.charCodeAt(0)));
const validSlug = (s) => /^[a-z0-9\u4e00-\u9fa5][a-z0-9\u4e00-\u9fa5_-]{0,39}$/i.test(s);

export async function onRequest({ request, env }) {
  if (request.method !== 'GET') {
    const g = await requireWrite(request, env);
    if (g.error) return g.error;
  } else if (!(await isAuthed(request, env))) return unauthorized();
  const kv = env.XINPRESS_KV;
  const bust = async () => { try { if (kv) await kv.delete(postsCacheKey(env)); } catch (_) {} };

  if (request.method === 'GET') {
    const [siteR, treeR] = await Promise.all([getFile(env, 'data/site.json'), listTree(env)]);
    if (!siteR.ok || !treeR.ok) return json({ error: '读取仓库失败' }, 502);
    const site = JSON.parse(b64dec(siteR.data.content));
    const raw = site.taxonomies?.categories || [];
    const categories = raw.map((c) => typeof c === 'string' ? { slug: c, title: c } : { slug: String(c.slug || ''), title: String(c.title || c.slug || '') });
    const counter = {};
    for (const t of (treeR.data.tree || [])) {
      if (t.type !== 'blob' || !/^content\/(posts|pages)\/[^/]+\.md$/.test(t.path)) continue;
    }
    return json({ categories });
  }

  if (request.method !== 'POST') return json({ error: '不支持的方法' }, 405);
  let body;
  try { body = await request.json(); } catch (_) { return json({ error: '请求格式错误' }, 400); }
  const cats = Array.isArray(body.categories) ? body.categories : null;
  if (!cats) return json({ error: '缺少分类数据' }, 400);
  const renames = body.renames || {};

  // 校验并去重
  const seen = new Set();
  const clean = [];
  for (const c of cats) {
    const slug = String(c.slug || '').trim().toLowerCase();
    const title = String(c.title || '').trim();
    if (!slug || !title) return json({ error: '分类的标题和路径都不能为空' }, 400);
    if (!validSlug(slug)) return json({ error: '分类路径仅支持字母、数字、中文、连字符和下划线，且不能以符号开头' }, 400);
    if (seen.has(slug)) return json({ error: '分类路径重复：' + slug }, 400);
    seen.add(slug);
    clean.push({ slug, title });
  }

  const [siteR, treeR] = await Promise.all([getFile(env, 'data/site.json'), listTree(env)]);
  if (!siteR.ok || !treeR.ok) return json({ error: '读取仓库失败' }, 502);
  const site = JSON.parse(b64dec(siteR.data.content));
  site.taxonomies = site.taxonomies || {};
  site.taxonomies.categories = clean;
  const sr = await putFile(env, 'data/site.json', b64enc(JSON.stringify(site, null, 2) + '\n'), 'Update categories', siteR.data.sha);
  if (!sr.ok) return json({ error: '保存分类配置失败', detail: sr.data }, sr.status);

  const tree = treeR.data.tree || [];
  const termFiles = new Map();
  const articles = [];
  for (const t of tree) {
    if (t.type !== 'blob') continue;
    const m = t.path.match(/^content\/categories\/([^/]+)\/_index\.md$/);
    if (m) termFiles.set(m[1], t);
    if (/^content\/(posts|pages)\/[^/]+\.md$/.test(t.path)) articles.push(t);
  }

  // 删除已移除分类的 term 页
  for (const [slug, t] of termFiles) {
    if (!seen.has(slug)) {
      const d = await deleteFile(env, t.path, t.sha, 'Remove category ' + slug);
      if (!d.ok) return json({ error: '删除分类页失败：' + slug, detail: d.data }, d.status);
    }
  }
  // 新建 / 更新 term 页（title 即自定义标题，URL 由 slug 决定）
  for (const c of clean) {
    const content = '---\ntitle: ' + JSON.stringify(c.title) + '\n---\n';
    const b64 = b64enc(content);
    const old = termFiles.get(c.slug);
    const r = await putFile(env, 'content/categories/' + c.slug + '/_index.md', b64, 'Update category ' + c.slug, old ? old.sha : undefined);
    if (!r.ok) return json({ error: '保存分类页失败：' + c.slug, detail: r.data }, r.status);
  }

  // 若修改了分类路径，同步替换文章 front matter 里的旧 slug
  const renamePairs = Object.entries(renames).filter(([a, b]) => a && b && a !== b);
  let updatedPosts = 0;
  if (renamePairs.length) {
    for (const t of articles) {
      const r = await getFile(env, t.path);
      if (!r.ok) continue;
      const text = b64dec(r.data.content);
      const fm = text.match(/^(---\s*\r?\n)([\s\S]*?)(\r?\n---\s*\r?\n?)/);
      if (!fm) continue;
      let changed = false;
      let head = fm[2].split(/\r?\n/).map((line) => {
        if (!/^categories:\s*\[/i.test(line)) return line;
        let arr;
        try { arr = JSON.parse(line.replace(/^categories:\s*/i, '').replace(/'/g, '"')); }
        catch (_) { return line; }
        if (!Array.isArray(arr)) return line;
        const next = arr.map((x) => {
          const hit = renamePairs.find(([a]) => a === String(x));
          if (hit) { changed = true; return hit[1]; }
          return x;
        });
        return 'categories: ' + JSON.stringify(next);
      }).join('\n');
      // 兼容 categories: xxx 单值写法
      head = head.split('\n').map((line) => {
        const m2 = line.match(/^categories:\s*([^\[\s].*)$/i);
        if (!m2) return line;
        const hit = renamePairs.find(([a]) => a === m2[1].trim().replace(/^["']|["']$/g, ''));
        if (!hit) return line;
        changed = true;
        return 'categories: [' + JSON.stringify(hit[1]) + ']';
      }).join('\n');
      if (!changed) continue;
      const w = await putFile(env, t.path, b64enc(fm[1] + head + fm[3] + text.slice(fm[0].length)), 'Sync category slug in ' + t.path, r.data.sha);
      if (w.ok) updatedPosts++;
    }
  }
  await bust();
  return json({ ok: true, categories: clean, updatedPosts });
}
