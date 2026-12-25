import { requireWrite, getAdmin, hashPassword, json, rand } from '../../_lib/auth.js';

export async function onRequestPost({ request, env }) {
  const g = await requireWrite(request, env);
  if (g.error) return g.error;
  let body;
  try { body = await request.json(); } catch (_) { return json({ error: '请求格式错误' }, 400); }
  const oldPwd = body.oldPassword || '';
  const newPwd = body.newPassword || '';
  if (newPwd.length < 8) return json({ error: '新密码至少 8 位' }, 400);
  const admin = await getAdmin(env);
  if ((await hashPassword(oldPwd, admin.salt)) !== admin.hash) return json({ error: '原密码错误' }, 401);
  admin.salt = rand(16);
  admin.hash = await hashPassword(newPwd, admin.salt);
  await env.XINPRESS_KV.put('admin', JSON.stringify(admin));
  return json({ ok: true });
}
