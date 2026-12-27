import { requireWrite, json } from '../_lib/auth.js';
import { putFile } from '../_lib/github.js';

// 网站迁移向导：抓取老站 URL -> 转 Markdown -> 落仓并保留原 URL 路径
const decodeEntities = (s) => s
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<')
  .replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n));

const strip = (s) => decodeEntities(s.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();

function htmlToMarkdown(html, baseUrl) {
  let h = html
    .replace(/<(script|style|noscript|svg|nav|footer|header|aside)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '');
  // 优先取 article / main 正文
  const m = h.match(/<(article|main)\b[^>]*>([\s\S]*?)<\/\1>/i);
  if (m && m[2].length > 200) h = m[2];
  const abs = (u) => { try { return new URL(u, baseUrl).href; } catch (_) { return u; } };
  h = h
    .replace(/<h1[^>]*>([\s\S]*?)<\/h1>/gi, '\n\n# $1\n\n')
    .replace(/<h2[^>]*>([\s\S]*?)<\/h2>/gi, '\n\n## $1\n\n')
    .replace(/<h3[^>]*>([\s\S]*?)<\/h3>/gi, '\n\n### $1\n\n')
    .replace(/<h([4-6])[^>]*>([\s\S]*?)<\/h\1>/gi, '\n\n#### $2\n\n')
    .replace(/<pre[^>]*><code[^>]*>([\s\S]*?)<\/code><\/pre>/gi, '\n\n```\n$1\n```\n\n')
    .replace(/<pre[^>]*>([\s\S]*?)<\/pre>/gi, '\n\n```\n$1\n```\n\n')
    .replace(/<blockquote[^>]*>([\s\S]*?)<\/blockquote>/gi, '\n\n> $1\n\n')
    .replace(/<img[^>]*src=["']([^"']+)["'][^>]*>/gi, (_, src) => '\n\n![](' + abs(decodeEntities(src)) + ')\n\n')
    .replace(/<a[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (_, href, txt) => '[' + strip(txt) + '](' + abs(decodeEntities(href)) + ')')
    .replace(/<(strong|b)[^>]*>([\s\S]*?)<\/\1>/gi, '**$2**')
    .replace(/<(em|i)[^>]*>([\s\S]*?)<\/\1>/gi, '*$2*')
    .replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, '\n- $1')
    .replace(/<\/?(ul|ol)[^>]*>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n\n')
    .replace(/<\/div>/gi, '\n')
    .replace(/<[^>]+>/g, '');
  return decodeEntities(h)
    .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n')
    .replace(/^\s+|\s+$/g, '');
}

function slugify(s, fallback) {
  const ascii = s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return ascii || 'post-' + (fallback || Date.now());
}

function yamlStr(s) {
  return '"' + String(s || '').replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, ' ') + '"';
}

function assertPublicUrl(raw) {
  const u = new URL(raw);
  if (!/^https?:$/.test(u.protocol)) throw new Error('仅支持 http/https');
  const host = u.hostname;
  if (host === 'localhost' || /^127\.|^10\.|^192\.168\.|^169\.254\.|^0\./.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host) || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new Error('不允许抓取内网地址');
  }
  return u;
}

async function fetchText(url) {
  // 手动跟随重定向，确保每一跳都校验目标地址，避免跳转到内网（SSRF）
  let cur = url;
  for (let i = 0; i < 6; i++) {
    assertPublicUrl(cur);
    const resp = await fetch(cur, {
      redirect: 'manual',
      headers: { 'User-Agent': 'Mozilla/5.0 (XinPress Migrator)', 'Accept': 'text/html,application/xml,text/xml,*/*' }
    });
    if (resp.status >= 300 && resp.status < 400 && resp.headers.get('location')) {
      cur = new URL(resp.headers.get('location'), cur).href;
      continue;
    }
    if (!resp.ok) throw new Error('抓取失败 HTTP ' + resp.status);
    return await resp.text();
  }
  throw new Error('重定向次数过多');
}

export async function onRequestPost({ request, env }) {
  const g = await requireWrite(request, env);
  if (g.error) return g.error;
  let body;
  try { body = await request.json(); } catch (_) { return json({ error: '请求格式错误' }, 400); }
  const url = (body.url || '').trim();
  const mode = body.mode || 'single';
  const prefix = 'content/posts/';
  try {
    new URL(url);
  } catch (_) { return json({ error: '请输入完整的网址（含 http:// 或 https://）' }, 400); }

  let targets = [];
  if (mode === 'sitemap') {
    const smUrl = url.endsWith('.xml') ? url : new URL('/sitemap.xml', url).href;
    const xml = await fetchText(smUrl);
    const locs = [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)].map((m) => m[1]);
    targets = locs.filter((x) => /^https?:/.test(x) && !x.endsWith('.xml')).slice(0, Math.min(body.limit || 30, 50));
    if (!targets.length) return json({ error: 'sitemap 中未找到文章链接' }, 400);
  } else {
    targets = [url];
  }

  const results = [];
  for (const target of targets) {
    try {
      const html = await fetchText(target);
      const title = (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1];
      const t = strip(title || '导入文章');
      const md = htmlToMarkdown(html, target);
      if (md.length < 40) { results.push({ url: target, ok: false, error: '正文内容过少' }); continue; }
      const dateMatch = html.match(/(?:datePublished|pubdate|published_time)["':=\s]+"?(\d{4}-\d{2}-\d{2})/i);
      const date = (dateMatch ? dateMatch[1] : new Date().toISOString().slice(0, 10)) + 'T12:00:00+08:00';
      const u = new URL(target);
      const slug = slugify(u.pathname.split('/').filter(Boolean).pop() || t, Date.now());
      const origPath = u.pathname + (u.search || '');
      const fm = '---\n' +
        'title: ' + yamlStr(t) + '\n' +
        'date: "' + date + '"\n' +
        'slug: ' + yamlStr(slug) + '\n' +
        'url: ' + yamlStr(origPath) + '\n' +
        'categories: ["导入"]\n' +
        'tags: []\n' +
        'cover: ""\n' +
        'draft: false\n' +
        '---\n\n';
      const bytes = new TextEncoder().encode(fm + md);
      let bin = ''; for (const b of bytes) bin += String.fromCharCode(b);
      const r = await putFile(env, prefix + slug + '.md', btoa(bin), 'Migrate ' + target);
      results.push({ url: target, ok: r.ok, title: t, slug, path: origPath, lines: md.split('\n').length });
    } catch (e) {
      results.push({ url: target, ok: false, error: e.message });
    }
  }
  return json({ ok: results.some((x) => x.ok), total: results.length, results });
}
