import { getAdmin, createAdmin, signSession, sessionCookie, json } from '../../_lib/auth.js';

export async function onRequestPost({ request, env }) {
  if (await getAdmin(env)) return json({ error: '管理员已初始化，请直接登录' }, 403);
  let body;
  try { body = await request.json(); } catch (_) { return json({ error: '请求格式错误' }, 400); }
  const username = (body.username || '').trim();
  const password = body.password || '';
  if (!/^[a-zA-Z0-9_.@+-]{3,64}$/.test(username)) return json({ error: '用户名需 3-64 位字母/数字/邮箱' }, 400);
  if (password.length < 8) return json({ error: '密码至少 8 位' }, 400);
  try { await createAdmin(env, username, password); }
  catch (e) { return json({ error: e.message || '初始化失败' }, 500); }
  const token = await signSession(env, username);
  return json({ ok: true, username }, 200, { 'Set-Cookie': sessionCookie(token) });
}
