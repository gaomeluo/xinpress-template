import { getAdmin, getSession, json, demoEnabled, DEMO_USER, DEMO_PASS } from '../../_lib/auth.js';
import { ghConfig } from '../../_lib/github.js';

export async function onRequest({ request, env }) {
  const admin = await getAdmin(env);
  const session = await getSession(request, env);
  const { repo, token } = ghConfig(env);
  return json({
    initialized: !!admin,
    loggedIn: !!session,
    username: session ? session.username : null,
    role: session ? session.role : null,
    readOnly: session ? session.readOnly : false,
    demoEnabled: demoEnabled(request, env),
    // 仅演示站下发只读体验账号，标准系统接口不返回该字段
    demoAccount: demoEnabled(request, env) ? { username: DEMO_USER, password: DEMO_PASS } : null,
    kvReady: !!(env && env.XINPRESS_KV),
    repoConfigured: !!(repo && token),
    repo
  });
}
