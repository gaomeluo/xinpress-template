// 账号密码（PBKDF2-SHA256）+ HMAC 签名 Cookie 会话
const enc = new TextEncoder();
const b64u = (buf) => {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const unb64u = (str) => {
  const s = str.replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(s + '='.repeat((4 - s.length % 4) % 4));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};
export const rand = (n = 16) => b64u(crypto.getRandomValues(new Uint8Array(n)));

export async function hashPassword(password, salt) {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: unb64u(salt), iterations: 10000, hash: 'SHA-256' }, key, 256);
  return b64u(bits);
}

function needKV(env) {
  if (!env || !env.XINPRESS_KV) {
    throw new Error('尚未绑定 KV 命名空间 XINPRESS_KV，请先在 Cloudflare Pages → Settings → Functions 绑定后重试');
  }
  return env.XINPRESS_KV;
}

export async function createAdmin(env, username, password) {
  const kv = needKV(env);
  const salt = rand(16);
  const hash = await hashPassword(password, salt);
  const rec = { username: username.trim(), salt, hash, created: Date.now() };
  await kv.put('admin', JSON.stringify(rec));
  return rec;
}

export async function getAdmin(env) {
  if (!env || !env.XINPRESS_KV) return null;
  try {
    const raw = await env.XINPRESS_KV.get('admin');
    return raw ? JSON.parse(raw) : null;
  } catch (_) { return null; }
}

// 全角字符（！～）与全角空格归一化为半角，兼容中文输入法下键入的字母/数字/符号
export function normalizeInput(s) {
  return String(s == null ? '' : s)
    .replace(/[\uFF01-\uFF5E]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xFEE0))
    .replace(/\u3000/g, ' ')
    .trim();
}

export async function verifyPassword(admin, password) {
  if (!password) return false;
  if ((await hashPassword(password, admin.salt)) === admin.hash) return true;
  const norm = normalizeInput(password);
  if (norm !== password && (await hashPassword(norm, admin.salt)) === admin.hash) return true;
  return false;
}

async function getSecret(env) {
  if (env.SESSION_SECRET) return env.SESSION_SECRET;
  const kv = needKV(env);
  let s = await kv.get('session_secret');
  if (!s) { s = rand(32); await kv.put('session_secret', s); }
  return s;
}

async function hmac(key, msg) {
  const k = await crypto.subtle.importKey('raw', enc.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64u(await crypto.subtle.sign('HMAC', k, enc.encode(msg)));
}

export async function signSession(env, username, ttl = 7 * 86400) {
  const payload = { u: username, exp: Math.floor(Date.now() / 1000) + ttl, nonce: rand(8) };
  const body = b64u(enc.encode(JSON.stringify(payload)));
  const sig = await hmac(await getSecret(env), body);
  return body + '.' + sig;
}

export async function verifySession(env, cookie) {
  if (!cookie || !cookie.includes('.')) return null;
  // 未绑定 KV 时不可能存在有效会话，优雅返回 null 而不是抛 500
  if (!env || !env.XINPRESS_KV) return null;
  const [body, sig] = cookie.split('.');
  let expect;
  try { expect = await hmac(await getSecret(env), body); }
  catch (_) { return null; }
  if (sig !== expect) return null;
  try {
    const payload = JSON.parse(new TextDecoder().decode(unb64u(body)));
    if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch (_) { return null; }
}

export function getCookie(request, name) {
  const c = request.headers.get('Cookie') || '';
  for (const part of c.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return null;
}

export const DEMO_USER = 'demo';
export const DEMO_PASS = 'demo123456';

// 仅演示站开启只读演示账号；客户自建站不受影响
export function demoEnabled(request, env) {
  if (env && env.DEMO_MODE === '1') return true;
  try { return new URL(request.url).hostname === 'web.inurl.link'; } catch (_) { return false; }
}

export async function getSession(request, env) {
  const payload = await verifySession(env, getCookie(request, 'xp_session'));
  if (!payload) return null;
  if (payload.u === DEMO_USER && demoEnabled(request, env)) {
    return { username: DEMO_USER, role: 'demo', readOnly: true };
  }
  const admin = await getAdmin(env);
  if (admin && admin.username === payload.u) {
    return { username: admin.username, role: 'admin', readOnly: false };
  }
  return null;
}

export async function isAuthed(request, env) {
  return !!(await getSession(request, env));
}

export const forbidden = () => json({ error: '演示账号为只读模式，无法修改内容。请使用管理员账号登录。' }, 403);
export async function requireWrite(request, env) {
  const s = await getSession(request, env);
  if (!s) return { error: unauthorized() };
  if (s.readOnly) return { error: forbidden() };
  return { session: s };
}

export const COOKIE = 'xp_session';
export function sessionCookie(value, maxAge = 7 * 86400) {
  return `${COOKIE}=${encodeURIComponent(value)}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${maxAge}`;
}
export function clearCookie() {
  return `${COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`;
}

export function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...extraHeaders }
  });
}
export const unauthorized = () => json({ error: '未登录或登录已过期' }, 401);
