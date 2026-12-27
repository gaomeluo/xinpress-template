import { requireWrite, json } from '../_lib/auth.js';
import { getFile, putFile } from '../_lib/github.js';

const MIME_EXT = {
  'image/png': 'png', 'image/jpeg': 'jpg', 'image/jpg': 'jpg', 'image/gif': 'gif',
  'image/webp': 'webp', 'image/svg+xml': 'svg', 'image/avif': 'avif'
};

export async function onRequest({ request, env }) {
  const g = await requireWrite(request, env);
  if (g.error) return g.error;
  let body;
  try { body = await request.json(); } catch (_) { return json({ error: '请求格式错误' }, 400); }
  const dataUrl = body.dataUrl || '';
  const m = dataUrl.match(/^data:([^;]+);base64,([A-Za-z0-9+/=\s]+)$/);
  if (!m) return json({ error: '图片格式错误' }, 400);
  const mime = m[1], b64 = m[2].replace(/\s/g, '');
  const ext = MIME_EXT[mime];
  if (!ext) return json({ error: '不支持的图片类型: ' + mime }, 400);
  // 限制单图 4MB
  if (b64.length > 4 * 1024 * 1024 * 1.34) return json({ error: '图片不能超过 4MB' }, 413);
  const rawName = body.name || (Date.now() + '-' + Math.random().toString(36).slice(2, 8));
  const safeName = rawName.replace(/[^a-zA-Z0-9._-]/g, '').replace(/^\.+/, '') || (Date.now() + '-' + Math.random().toString(36).slice(2, 8));
  const path = 'static/uploads/' + safeName + '.' + ext;
  const r = await putFile(env, path, b64, 'Upload ' + path);
  if (!r.ok) return json({ error: '上传失败', detail: r.data }, r.status);
  // Hugo 会把 static/ 下的文件映射到站点根，例如 static/uploads/a.png -> /uploads/a.png
  return json({ ok: true, url: '/' + path.replace(/^static\//, ''), path });
}
