import { isAuthed, json, unauthorized, requireWrite } from '../../_lib/auth.js';
import { getFile, putFile, deleteFile, listTree } from '../../_lib/github.js';
import { postsCacheKey } from '../posts.js';

const bustCache = async (env) => {
  try { if (env.XINPRESS_KV) await env.XINPRESS_KV.delete(postsCacheKey(env)); } catch (_) {}
};

const ALLOW_PREFIX = ['content/', 'data/', 'static/uploads/', 'static/themes/'];
const BIN_EXT = /\.(png|jpe?g|gif|webp|svg|ico|woff2?|ttf)$/i;
const safePath = (p) => {
  try { p = decodeURIComponent(p).replace(/^\/+/, ''); }
  catch (_) { return null; }
  if (!p || p.includes('..') || !ALLOW_PREFIX.some((x) => p.startsWith(x))) return null;
  // 主题包仅允许样式、配置与预览图，禁止脚本/HTML，避免任意代码注入
  if (p.startsWith('static/themes/')) {
    if (!/^static\/themes\/[a-z0-9_-]+\/(theme\.css|theme\.json|preview\.(png|jpe?g|gif|webp|svg))$/i.test(p)) return null;
  }
  return p;
};

export async function onRequest({ request, env }) {
  const method = request.method;
  if (method !== 'GET' && method !== 'HEAD') {
    const g = await requireWrite(request, env);
    if (g.error) return g.error;
  } else if (!(await isAuthed(request, env))) return unauthorized();
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api\/content\/?/, '');

  // 列出仓库内容树
  if (!path && method === 'GET') {
    const r = await listTree(env);
    if (!r.ok) return json({ error: '读取仓库失败', detail: r.data }, r.status);
    const files = (r.data.tree || [])
      .filter((t) => t.type === 'blob' && ALLOW_PREFIX.some((x) => t.path.startsWith(x)))
      .map((t) => ({ path: t.path, size: t.size, sha: t.sha }));
    return json({ files });
  }

  const p = safePath(path);
  if (!p) return json({ error: '非法路径' }, 400);

  if (method === 'GET') {
    const r = await getFile(env, p);
    if (!r.ok) return json({ error: '文件不存在或读取失败', detail: r.data }, r.status);
    const raw = r.data.content ? r.data.content.replace(/\n/g, '') : '';
    if (BIN_EXT.test(p)) return json({ path: p, sha: r.data.sha, base64: raw, encoding: 'base64' });
    const content = raw ? new TextDecoder().decode(Uint8Array.from(atob(raw), (c) => c.charCodeAt(0))) : '';
    return json({ path: p, sha: r.data.sha, content });
  }

  if (method === 'PUT') {
    let body;
    try { body = await request.json(); } catch (_) { return json({ error: '请求格式错误' }, 400); }
    let b64;
    if (typeof body.base64 === 'string') {
      b64 = body.base64.replace(/\s/g, '');
      if (!/^[A-Za-z0-9+/]*={0,2}$/.test(b64)) return json({ error: '文件内容格式错误' }, 400);
    } else {
      const bytes = new TextEncoder().encode(body.content ?? '');
      let bin = '';
      for (const b of bytes) bin += String.fromCharCode(b);
      b64 = btoa(bin);
    }
    const r = await putFile(env, p, b64, body.message || 'Update ' + p, body.sha || undefined);
    if (!r.ok) return json({ error: '保存失败', detail: r.data }, r.status);
    await bustCache(env);
    return json({ ok: true, path: p, sha: r.data.content ? r.data.content.sha : null });
  }

  if (method === 'DELETE') {
    const sha = url.searchParams.get('sha');
    if (!sha) return json({ error: '缺少 sha' }, 400);
    const r = await deleteFile(env, p, sha, 'Delete ' + p);
    if (!r.ok) return json({ error: '删除失败', detail: r.data }, r.status);
    await bustCache(env);
    return json({ ok: true });
  }

  return json({ error: '不支持的方法' }, 405);
}
