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

export async function createAdmin(env, username, password) {
  const salt = rand(16);
  const hash = await hashPassword(password, salt);
  const rec = { username: username.trim(), salt, hash, created: Date.now() };
  await env.XINPRESS_KV.put('admin', JSON.stringify(rec));
  return rec;
}

export async function getAdmin(env) {
  const raw = await env.XINPRESS_KV.get('admin');
  return raw ? JSON.parse(raw) : null;
}

export async function verifyPassword(admin, password) {
  const h = await hashPassword(password, admin.salt);
  return h === admin.hash;
}

async function getSecret(env) {
  if (env.SESSION_SECRET) return env.SESSION_SECRET;
  let s = await env.XINPRESS_KV.get('session_secret');
  if (!s) { s = rand(32); await env.XINPRESS_KV.put('session_secret', s); }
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
  const [body, sig] = cookie.split('.');
  const expect = await hmac(await getSecret(env), body);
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

export async function isAuthed(request, env) {
  const payload = await verifySession(env, getCookie(request, 'xp_session'));
  if (!payload) return false;
  const admin = await getAdmin(env);
  return !!(admin && admin.username === payload.u);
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
