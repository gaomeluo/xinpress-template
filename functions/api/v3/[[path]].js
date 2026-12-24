// GitHub API 受控反代：/api/v3/* -> https://api.github.com/*
// 安全约束：① 必须带 Authorization（无令牌直接 401，杜绝开放代理）
//           ② 仅放行编辑器必需的窄路径白名单
const ALLOW = [
  /^\/user$/,
  /^\/repos\/[^/]+\/[^/]+\/contents\/.*$/,
  /^\/repos\/[^/]+\/[^/]+\/git\/trees\/.*$/,
];

export async function onRequest({ request }) {
  const auth = request.headers.get('Authorization');
  if (!auth || !/^(token|Bearer)\s+\S+/i.test(auth)) {
    return new Response('Unauthorized: 缺少 GitHub 令牌', { status: 401 });
  }
  const url = new URL(request.url);
  const ghPath = url.pathname.replace(/^\/api\/v3/, '') + url.search;
  if (!ALLOW.some((re) => re.test(ghPath))) {
    return new Response('Forbidden: 路径不在白名单内', { status: 403 });
  }
  const headers = new Headers(request.headers);
  for (const h of ['host', 'cookie', 'cf-ray', 'cf-connecting-ip', 'cf-visitor',
    'cf-request-id', 'x-forwarded-for', 'x-forwarded-proto', 'x-real-ip', 'origin', 'referer']) {
    headers.delete(h);
  }
  headers.set('User-Agent', 'static-blog-editor');
  const init = { method: request.method, headers, redirect: 'follow' };
  if (request.method !== 'GET' && request.method !== 'HEAD') init.body = request.body;
  try {
    const resp = await fetch('https://api.github.com' + ghPath, init);
    const out = new Headers(resp.headers);
    out.delete('access-control-allow-origin');
    out.set('Cache-Control', 'no-store');
    return new Response(resp.body, { status: resp.status, headers: out });
  } catch (e) {
    return new Response('GitHub API 请求失败：' + e.message, { status: 502 });
  }
}
