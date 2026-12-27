// 批量读取文章/页面列表：按批读取并合并，避免 Cloudflare 单请求 subrequest 上限（50）
// 前端传 ?offset=0&limit=40，直到 hasMore=false；无参数时默认读取首批。
import { isAuthed, json, unauthorized } from '../_lib/auth.js';
import { getFile, listTree, ghConfig } from '../_lib/github.js';

export const postsCacheKey = (env) => 'posts_index:' + ghConfig(env).repo;

function parseMeta(content) {
  const m = content.match(/^---\s*\r?\n([\s\S]*?)\r?\n---\s*\r?\n?([\s\S]*)$/);
  if (!m) return { meta: {}, body: content };
  const meta = {};
  for (const line of m[1].split(/\r?\n/)) {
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

async function mapLimit(items, limit, fn) {
  const result = new Array(items.length);
  let idx = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (idx < items.length) {
      const i = idx++;
      try { result[i] = await fn(items[i]); }
      catch (e) { result[i] = null; }
    }
  }));
  return result;
}

export async function onRequest({ request, env }) {
  if (!(await isAuthed(request, env))) return unauthorized();
  const url = new URL(request.url);
  const offset = Math.max(0, parseInt(url.searchParams.get('offset') || '0', 10) || 0);
  const limit = Math.min(40, Math.max(1, parseInt(url.searchParams.get('limit') || '40', 10) || 40));

  const tree = await listTree(env);
  if (!tree.ok) return json({ error: '读取仓库失败', detail: tree.data }, tree.status || 502);
  const all = (tree.data.tree || [])
    .filter((t) => t.type === 'blob' && /^content\/(posts|pages)\/[^/]+\.md$/.test(t.path))
    .sort((a, b) => a.path.localeCompare(b.path));
  const batch = all.slice(offset, offset + limit);
  const rows = await mapLimit(batch, 6, async (f) => {
    const r = await getFile(env, f.path);
    if (!r.ok) return null;
    const content = r.data.content
      ? new TextDecoder().decode(Uint8Array.from(atob(r.data.content.replace(/\n/g, '')), (c) => c.charCodeAt(0)))
      : '';
    const { meta } = parseMeta(content);
    return {
      path: f.path,
      sha: r.data.sha,
      title: meta.title || f.path.split('/').pop().replace(/\.md$/, ''),
      date: meta.date || '',
      slug: meta.slug || '',
      categories: Array.isArray(meta.categories) ? meta.categories : (meta.categories ? [meta.categories] : []),
      tags: Array.isArray(meta.tags) ? meta.tags : (meta.tags ? [meta.tags] : []),
      draft: meta.draft === true || meta.draft === 'true',
      cover: meta.cover || '',
      url: meta.url || ''
    };
  });
  const ok = rows.filter(Boolean).sort((a, b) => String(b.date).localeCompare(String(a.date)));
  return json({
    posts: ok.filter((x) => x.path.startsWith('content/posts/')),
    pages: ok.filter((x) => x.path.startsWith('content/pages/')),
    failed: batch.length - ok.length,
    total: all.length,
    offset,
    limit,
    hasMore: offset + limit < all.length
  });
}
