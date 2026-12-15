// Small shared helpers: JSON responses, cookies, HMAC signing, name/email keys.

export const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers } });
export const bad = (msg, status = 400) => json({ ok: false, error: msg }, status);

export function cookies(req) {
  const out = {};
  for (const part of (req.headers.get('cookie') || '').split(/;\s*/)) {
    const i = part.indexOf('='); if (i > 0) out[part.slice(0, i)] = decodeURIComponent(part.slice(i + 1));
  }
  return out;
}
export const setCookie = (name, value, maxAgeSec) =>
  `${name}=${encodeURIComponent(value)}; Path=/; Max-Age=${maxAgeSec}; HttpOnly; Secure; SameSite=Lax`;

const enc = new TextEncoder();
const keyCache = new Map();
async function hmacKey(secret) {
  if (!keyCache.has(secret)) keyCache.set(secret, crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']));
  return keyCache.get(secret);
}
export async function sign(secret, msg) {
  const sig = await crypto.subtle.sign('HMAC', await hmacKey(secret), enc.encode(msg));
  return b64url(new Uint8Array(sig));
}
export const b64url = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0;
}

// Signed, expiring token: "<payload>.<exp>.<sig>" where payload has no dots.
export async function makeToken(secret, purpose, payload, ttlSec) {
  const exp = Math.floor(Date.now() / 1000) + ttlSec;
  return `${payload}.${exp}.${(await sign(secret, `${purpose}:${payload}:${exp}`)).slice(0, 32)}`;
}
export async function readToken(secret, purpose, token) {
  const m = /^([^.]+)\.(\d+)\.([\w-]{32})$/.exec(token || ''); if (!m) return null;
  if (+m[2] < Date.now() / 1000) return null;
  const want = (await sign(secret, `${purpose}:${m[1]}:${m[2]}`)).slice(0, 32);
  return safeEqual(want, m[3]) ? m[1] : null;
}
// Non-expiring short signature for links that live in emails and calendar apps.
export const linkSig = async (secret, purpose, id) => (await sign(secret, `${purpose}:${id}`)).slice(0, 24);

export const normEmail = e => String(e || '').trim().toLowerCase();
export const nameKey = n => String(n || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z\s]/g, ' ').replace(/\s+/g, ' ').trim();
export const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
export const uid = (p = '') => p + crypto.getRandomValues(new Uint32Array(2)).reduce((s, n) => s + n.toString(36), '').slice(0, 10);
export const clean = (s, max = 2000) => String(s ?? '').replace(/\u0000/g, '').trim().slice(0, max);
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Minutes east of UTC in a time zone on a date, and a wall-clock time there as epoch ms (so daylight saving is handled).
export function tzOffMin(date, tz) {
  const d = new Date(date + 'T12:00:00Z');
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
    .formatToParts(d).map(x => [x.type, x.value]));
  return (Date.UTC(+p.year, p.month - 1, +p.day, +p.hour, +p.minute) - d.getTime()) / 60000;
}
export const zoned = (date, hhmm, tz) => { const [y, mo, d] = date.split('-').map(Number), [h, m] = hhmm.split(':').map(Number); return Date.UTC(y, mo - 1, d, h, m) - tzOffMin(date, tz) * 60000; };
// Today's date (YYYY-MM-DD) where the event is.
export const todayIn = (tz, ms = Date.now()) => new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date(ms));
