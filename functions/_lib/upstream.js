// 无损系统更新：区分「系统程序文件」与「用户数据」，升级时只覆盖前者
import { ghConfig } from './github.js';

export const DEFAULT_UPSTREAM = 'gaomeluo/xinpress-template';

export function upstreamRepo(env) {
  return String((env && env.XINPRESS_UPSTREAM) || DEFAULT_UPSTREAM)
    .replace(/^https?:\/\/github\.com\//, '').replace(/\.git$/, '').replace(/\/+$/, '');
}

// 用户数据：任何情况下都不覆盖、不删除
export function isUserData(p) {
  return p === 'data/site.json'
    || p.startsWith('content/')
    || p.startsWith('static/uploads/')
    || p.startsWith('static/themes/')
    || p.startsWith('backup/')
    || p === 'wrangler.toml';      // 客户自建 KV / 站点名等部署配置
}

// 系统程序文件：随版本升级覆盖
export function isSystemFile(p) {
  if (isUserData(p)) return false;
  if (p.includes('..') || p.startsWith('/')) return false;
  return p === 'hugo.toml'
    || p === 'data/version.json'
    || p === 'static/_headers'
    || p === 'README.md'
    || /^(layouts|functions|archetypes)\//.test(p)
    || /^\.github\/workflows\//.test(p)
    || /^static\/(admin|css|js|images|blog|lxx)\//.test(p);
}

export async function upstreamFetch(env, path, init = {}) {
  const { token } = ghConfig(env);
  const headers = {
    'Accept': 'application/vnd.github+json',
    'User-Agent': 'xinpress-cms',
    'X-GitHub-Api-Version': '2022-11-28',
    ...(token ? { 'Authorization': 'Bearer ' + token } : {}),
    ...(init.headers || {})
  };
  const url = 'https://api.github.com/repos/' + upstreamRepo(env) + path;
  const resp = await fetch(url, { ...init, headers, redirect: 'follow' });
  const text = await resp.text();
  let data;
  try { data = JSON.parse(text); } catch (_) { data = text; }
  return { ok: resp.ok, status: resp.status, data };
}
