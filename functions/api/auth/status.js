import { getAdmin, isAuthed, json } from '../../_lib/auth.js';
import { ghConfig } from '../../_lib/github.js';

export async function onRequest({ request, env }) {
  const admin = await getAdmin(env);
  const authed = await isAuthed(request, env);
  const { repo, token } = ghConfig(env);
  return json({
    initialized: !!admin,
    loggedIn: authed,
    username: authed ? admin.username : null,
    repoConfigured: !!(repo && token),
    repo
  });
}
