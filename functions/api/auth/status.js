import { getAdmin, getSession, json, demoEnabled } from '../../_lib/auth.js';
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
    repoConfigured: !!(repo && token),
    repo
  });
}
