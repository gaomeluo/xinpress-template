import { getAdmin, verifyPassword, signSession, sessionCookie, json } from '../../_lib/auth.js';

export async function onRequestPost({ request, env }) {
  let body;
  try { body = await request.json(); } catch (_) { return json({ error: '请求格式错误' }, 400); }
  const admin = await getAdmin(env);
  if (!admin) return json({ error: '尚未初始化管理员账号' }, 400);
  const username = (body.username || '').trim();
  const password = body.password || '';
  if (username !== admin.username || !(await verifyPassword(admin, password))) {
    return json({ error: '用户名或密码错误' }, 401);
  }
  const token = await signSession(env, admin.username);
  return json({ ok: true, username: admin.username }, 200, { 'Set-Cookie': sessionCookie(token) });
}
