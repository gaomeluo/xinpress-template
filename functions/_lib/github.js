// 服务端托管 GitHub Contents API（凭证来自环境变量，客户端零令牌）
export const GH_API = 'https://api.github.com';

export function ghConfig(env) {
  const token = env.GITHUB_TOKEN || '';
  const repo = (env.GITHUB_REPO || '').replace(/^https?:\/\/github\.com\//, '').replace(/\.git$/, '');
  const branch = env.GITHUB_BRANCH || 'main';
  return { token, repo, branch };
}

export function ghHeaders(token) {
  return {
    'Authorization': 'Bearer ' + token,
    'Accept': 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'xinpress-cms'
  };
}

export async function ghFetch(env, path, init = {}) {
  const { token, repo } = ghConfig(env);
  if (!token || !repo) throw new Error('服务端未配置 GITHUB_TOKEN / GITHUB_REPO');
  const url = GH_API + path.replace(/^\/repos\/[^/]+\/[^/]+/, '/repos/' + repo);
  const headers = { ...ghHeaders(token), ...(init.headers || {}) };
  const resp = await fetch(url, { ...init, headers, redirect: 'follow' });
  const text = await resp.text();
  let data;
  try { data = JSON.parse(text); } catch (_) { data = text; }
  return { ok: resp.ok, status: resp.status, data };
}

export async function getFile(env, path, branch) {
  const { branch: defBranch } = ghConfig(env);
  return ghFetch(env, `/repos/{owner}/{repo}/contents/${path}?ref=${encodeURIComponent(branch || defBranch)}`);
}

export async function putFile(env, path, contentBase64, message, sha) {
  const { branch } = ghConfig(env);
  const body = { message: message || 'Update ' + path, content: contentBase64, branch };
  if (sha) body.sha = sha;
  return ghFetch(env, `/repos/{owner}/{repo}/contents/${path}`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  });
}

export async function deleteFile(env, path, sha, message) {
  const { branch } = ghConfig(env);
  const body = { message: message || 'Delete ' + path, sha, branch };
  return ghFetch(env, `/repos/{owner}/{repo}/contents/${path}`, {
    method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  });
}

export async function listTree(env, branch) {
  const { branch: defBranch } = ghConfig(env);
  return ghFetch(env, `/repos/{owner}/{repo}/git/trees/${encodeURIComponent(branch || defBranch)}?recursive=1`);
}
