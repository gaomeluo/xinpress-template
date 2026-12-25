// 文章浏览量：Cloudflare KV 计数（免数据库），无 KV 时优雅降级
import { json } from '../_lib/auth.js';

const cleanPath = (p) => {
  p = String(p || '').replace(/^\/+/, '').slice(0, 200);
  if (!p || p.includes('..') || /[?#]/.test(p)) return null;
  return p;
};

export async function onRequest({ request, env }) {
  const url = new URL(request.url);
  const path = cleanPath(url.searchParams.get('path'));
  if (!path) return json({ error: '缺少有效的 path 参数' }, 400);
  const kv = env.XINPRESS_KV;
  const key = 'views:' + path;

  if (request.method === 'GET') {
    let views = 0;
    try { if (kv) views = Number(await kv.get(key) || 0) || 0; } catch (_) {}
    return json({ views });
  }
  if (request.method === 'POST') {
    let views = 1;
    try {
      if (kv) {
        const cur = Number(await kv.get(key) || 0) || 0;
        views = cur + 1;
        await kv.put(key, String(views));
      }
    } catch (_) {}
    return json({ views });
  }
  return json({ error: '不支持的方法' }, 405);
}
