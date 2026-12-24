// 可选：GitHub OAuth 弹窗握手（配置 GITHUB_CLIENT_ID / GITHUB_CLIENT_SECRET 后启用）
// GitHub OAuth App 的 callback URL 必须设为 https://<你的域名>/auth/callback
export async function onRequest({ request, env }) {
  const origin = new URL(request.url).origin;
  const clientId = (env.GITHUB_CLIENT_ID || '').trim();
  if (!clientId) return new Response('未配置 GITHUB_CLIENT_ID', { status: 500 });
  const gh = 'https://github.com/login/oauth/authorize?' + new URLSearchParams({
    client_id: clientId,
    redirect_uri: origin + '/auth/callback',
    scope: 'repo',
  }).toString();
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>授权中…</title></head><body><script>
(function(){var O=${JSON.stringify(origin)},G=${JSON.stringify(gh)},d=false;
function go(){if(d)return;d=true;location=G;}
addEventListener('message',function(e){if(e.origin===O&&e.data==='authorizing:github')go();});
if(opener)opener.postMessage('authorizing:github',O);setTimeout(go,2000);})();
</script></body></html>`;
  return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
}
