// 告诉前端是否配置了可选的 GitHub OAuth 登录
export async function onRequest({ env }) {
  return new Response(JSON.stringify({ enabled: Boolean((env.GITHUB_CLIENT_ID || '').trim()) }), {
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}
