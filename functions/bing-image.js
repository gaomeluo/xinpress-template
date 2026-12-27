// Cloudflare Pages Function: 把侧边栏的 header 背景换成微软 Bing 每日一图。
// 由边缘服务端拉取图片并直接返回图片二进制（缓存 6 小时），浏览器只访问本站域名，
// 避免国内直连 www.bing.com 缓慢或超时；API 不可用时返回渐变占位图，永不阻塞页面。

const API =
  'https://www.bing.com/HPImageArchive.aspx?format=js&idx=0&n=1&mkt=zh-CN';

const PLACEHOLDER =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 240">' +
  '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">' +
  '<stop offset="0" stop-color="#2f6bff"/><stop offset="1" stop-color="#7c3aed"/>' +
  '</linearGradient></defs><rect width="400" height="240" fill="url(#g)"/></svg>';

export async function onRequest() {
  try {
    const res = await fetch(API, {
      headers: { 'User-Agent': 'Mozilla/5.0' },
    });
    const data = await res.json();
    // 把原图缩到 Bing 支持的 800x600（54KB，原 1366x768 为 170KB），侧栏更省流量、国内更快
    const imgUrl =
      'https://www.bing.com' + data.images[0].url.replace(/1920x1080/g, '800x600');
    const img = await fetch(imgUrl, {
      headers: { 'User-Agent': 'Mozilla/5.0' },
    });
    if (!img.ok || !img.body) throw new Error('Bing image fetch failed: ' + img.status);
    return new Response(img.body, {
      status: 200,
      headers: {
        'Content-Type': img.headers.get('Content-Type') || 'image/jpeg',
        'Cache-Control': 'public, max-age=21600, s-maxage=21600',
      },
    });
  } catch (e) {
    return new Response(PLACEHOLDER, {
      status: 200,
      headers: {
        'Content-Type': 'image/svg+xml',
        'Cache-Control': 'public, max-age=3600',
      },
    });
  }
}
