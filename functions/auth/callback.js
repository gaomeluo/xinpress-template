// 可选：GitHub OAuth 回调，换 token 后经 postMessage 发回后台弹窗父窗口
export async function onRequest({ request, env }) {
  const origin = new URL(request.url).origin;
  const code = new URL(request.url).searchParams.get('code');
  const clientId = (env.GITHUB_CLIENT_ID || '').trim();
  const secret = (env.GITHUB_CLIENT_SECRET || '').trim();
  if (!code) return new Response('缺少 code', { status: 400 });
  if (!clientId || !secret) return new Response('未配置 OAuth 环境变量', { status: 500 });
  const r = await fetch('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_id: clientId, client_secret: secret, code, redirect_uri: origin + '/auth/callback' }),
  });
  const j = await r.json();
  const msg = j.access_token
    ? 'authorization:github:success:' + JSON.stringify({ token: j.access_token })
    : 'authorization:github:error:' + JSON.stringify(j);
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>登录完成</title></head><body><script>
try{if(opener)opener.postMessage(${JSON.stringify(msg)},${JSON.stringify(origin)});}catch(e){}
setTimeout(function(){close();},400);
</script></body></html>`;
  return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
}
