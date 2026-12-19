// The retreat portal.
//   attendees  type their full name (plus the event passcode, if EVENT_PASSCODE is set) -> 120-day cookie
//   organizers /admin with the organizer passcode -> 30-day cookie; can view any weekend or anyone's page
// State lives in the Hub Durable Object; people come from the Google Sheet every 10 minutes (src/sync.js).
import { Hub } from './hub.js';
import { syncAll } from './sync.js';
import { WORKSHOPS, WIDS, workshopMeta } from './seed.js';
import { EVENT, SHEET, FORMS } from './config.js';
const hasSheet = () => !!(SHEET.id || FORMS.some(f => f.sheet));
import { json, bad, cookies, setCookie, makeToken, readToken, linkSig, safeEqual, clean, esc, b64url, todayIn } from './util.js';
import { icsFor } from './ics.js';
import { canOne } from './ops.js';
import { cleanFeedback, flushFeedback, feedbackCsv } from './feedback.js';
import { driveThumb, serviceEmail } from './google.js';
export { Hub };

const hubOf = env => env.HUB.get(env.HUB.idFromName('hub'));
const DAY = 86400;

// Per-isolate cache so a room full of phones polling once a minute costs a handful of Durable Object calls.
const memo = new Map();
async function cached(key, ttlMs, fn) {
  const hit = memo.get(key); if (hit && hit.exp > Date.now()) return hit.val;
  const val = await fn(); memo.set(key, { val, exp: Date.now() + ttlMs }); return val;
}
const forget = () => memo.clear();

/* ---------------- who is asking ---------------- */

async function viewer(req, env) {
  const c = cookies(req);
  const pid = await readToken(env.COOKIE_SECRET, 'sess', c.ws_s);
  const tok = await readToken(env.COOKIE_SECRET, 'admin', c.ws_a);
  return { pid, admin: !!tok, adminName: tok ? orgName(tok) : '' };
}
// The organizer cookie carries the name they signed in with (base64url, since tokens can't hold dots); it goes in the log.
const packName = n => b64url(new TextEncoder().encode(n));
const orgName = t => { if (t === 'org') return ''; try { return new TextDecoder().decode(Uint8Array.from(atob(t.replace(/-/g, '+').replace(/_/g, '/')), ch => ch.charCodeAt(0))); } catch { return ''; } };
// Everyone on each weekend's roster, minus the people organizers have hidden there (they can't sign in or be seen).
async function allPeople(env) {
  return cached('people', 15000, async () => {
    const hub = hubOf(env), out = {};
    for (const w of WIDS) { const { st, pp } = await hub.read(w); const over = st.people || {}; out[w] = pp.people.filter(p => !(over[p.id] || {}).hidden); }
    return out;
  });
}
// Which weekend to show: the one asked for (if they're in it), else the next or current one they're in.
function pickWorkshop(pid, admin, all, asked) {
  const mine = WIDS.filter(w => admin || (all[w] || []).some(p => p.id === pid));
  if (asked && mine.includes(asked)) return { w: asked, mine };
  const today = todayIn(EVENT.timeZone);
  const upcoming = mine.find(w => WORKSHOPS[w].dates[2] >= today);
  return { w: upcoming || mine[mine.length - 1] || null, mine };
}

/* ---------------- bootstrap ---------------- */

const roomName = r => (r == null || r === '') ? '' : /^\d+$/.test(String(r)) ? `Room ${r}` : String(r);
function publicPerson(p, o = {}, st, w) {
  const contact = (st.settings.contacts || []).includes(p.id), ch = ((st.settings.ch || {}).ids || []).includes(p.id);
  return {
    id: p.id, name: p.name, role: o.role || p.role, org: o.org || p.org, pron: p.pron, bio: p.bio, ask: p.ask, help: p.help,
    needs: p.needs, contact: p.contact, note: p.note || undefined, ch: ch || undefined, one: canOne(p, o, st.settings.ones) || undefined,
    photo: p._photo ? `/photo/${p._photo.id}?w=${w}` : null,
    phone: (contact || ch) ? (o.phone || p._phone || undefined) : undefined,
  };
}
export function buildBootstrap(w, st, pp, v, pid, admin) {
  const over = st.people || {};
  const raw = pp.people.filter(p => !(over[p.id] || {}).hidden), visible = new Set(raw.map(p => p.id));
  const people = raw.map(p => publicPerson(p, over[p.id], st, w));
  const s = st.settings;
  let me = null;
  const self = pid && raw.find(p => p.id === pid);
  if (self) {
    const o = over[pid] || {};
    const room = roomName(o.room ?? self._room);
    const mates = room ? raw.filter(p => p.id !== pid && roomName((over[p.id] || {}).room ?? p._room) === room).map(p => p.id) : [];
    me = {
      bus: o.bus || self._bus || '', busRaw: self._busRaw || '',
      room: room ? { name: room, note: o.roomNote || '', mates } : null,
      ones: (s.ones || {}).released ? st.ones.filter(x => [x.a, x.b, x.c].includes(pid)).map(x => {
        const others = [x.a, x.b, x.c].filter(y => y && y !== pid && visible.has(y));
        return others.length ? { session: x.session, with: others[0], also: others[1] || '', spot: x.spot } : null;
      }).filter(Boolean) : [],   // pairings stay hidden from attendees until an organizer publishes them
      diet: self._diet || '', registered: !!self._registered,
      picks: Object.fromEntries(Object.entries(st.sgdPicks || {}).map(([sid, m]) => [sid, m[pid]]).filter(([, t]) => t)),
      oneReqs: (st.oneReqs || {})[pid] || [],
    };
  }
  return {
    ok: true, v, serverNow: Date.now(), draft: !!st.draft,
    viewer: self ? { id: pid, name: self.name, role: (over[pid] || {}).role || self.role, admin } : { id: null, name: admin ? 'Organizer' : '', role: 'organizer', admin },
    workshop: { ...workshopMeta(w), venue: s.venue, bus: s.bus, links: { feedback: { label: 'Feedback form', url: '/feedback' }, ...Object.fromEntries(Object.entries(s.links || {}).filter(([, l]) => l && l.url)) }, contacts: s.contacts || [] },   // the built-in feedback form unless they link their own
    sessions: st.sessions, people,
    sgd: Object.fromEntries(Object.entries(st.sgd || {}).map(([sid, topics]) => {
      const picks = Object.values((st.sgdPicks || {})[sid] || {});
      return [sid, topics.map(t => ({ ...t, n: picks.filter(x => x === t.id).length }))];
    })),
    me, allOnes: admin ? st.ones : undefined,
    announcements: st.announcements, ch: { ids: (s.ch || {}).ids || [], blurb: (s.ch || {}).blurb || '' },
    info: s.info || {}, synced: pp.at,
  };
}

/* ---------------- pages ---------------- */

async function asset(env, req, path) {
  const u = new URL(req.url); u.pathname = path; u.search = '';
  return env.ASSETS.fetch(new Request(u, req));
}
async function appShell(env, req, cfg = {}) {
  const res = await asset(env, req, '/index.html');
  if (!Object.keys(cfg).length) return new Response(res.body, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
  return new HTMLRewriter().on('head', { element(el) { el.prepend(`<script>window.WS_CONFIG=${JSON.stringify(cfg)}</script>`, { html: true }); } })
    .transform(new Response(res.body, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } }));
}
const NAME = esc(EVENT.name);
const page = (env, title, body) => new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex"><title>${title}</title><link rel="icon" href="/img/icon.svg" type="image/svg+xml">
<link rel="preload" href="/fonts/barlow-condensed-700.woff2" as="font" type="font/woff2" crossorigin><link rel="stylesheet" href="/app.css"></head>
<body><main class="gate">${body}</main></body></html>`, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });

// With EVENT_PASSCODE set, signing in takes the passcode as well as a name, so knowing someone's name isn't enough.
const signinPage = (env, err = '', typed = '', choices = [], code = '') => page(env, `Sign in · ${NAME}`, `
  <figure class="gate-art"><img src="/img/hero.webp" alt=""></figure>
  <h1>${NAME}</h1>
  <p>Enter your full name${env.EVENT_PASSCODE ? ' and the passcode from your invitation' : ''}.</p>
  <form method="post" action="/api/auth/name" class="stack">
    <input name="name" value="${esc(typed)}" placeholder="Full name" autocomplete="name" autocapitalize="words" required aria-label="Full name" ${choices.length ? '' : 'autofocus'}>
    ${env.EVENT_PASSCODE ? `<input name="code" value="${esc(code)}" placeholder="Passcode" autocomplete="off" autocapitalize="none" required aria-label="Passcode">` : ''}
    <button class="btn solid" type="submit">Enter</button>
  </form>
  ${choices.length ? `<div class="which"><p>There’s more than one ${esc(typed)}. Which one are you?</p>
    ${choices.map(c => `<form method="post" action="/api/auth/name"><input type="hidden" name="name" value="${esc(typed)}"><input type="hidden" name="code" value="${esc(code)}"><input type="hidden" name="pick" value="${esc(c.id)}">
      <button class="btn" type="submit">${esc(c.name)}${c.org ? `, ${esc(c.org)}` : ''}</button></form>`).join('')}</div>` : ''}
  <p class="err" role="alert">${err}</p>`);

const adminLoginPage = (env, err = '', name = '') => page(env, `Organizers · ${NAME}`, `
  <h1>Organizers</h1>
  <form method="post" action="/api/admin/login" class="stack">
    <input name="name" placeholder="Your name" autocomplete="name" required aria-label="Your name" value="${esc(name)}"${name ? '' : ' autofocus'}>
    <input name="code" type="password" placeholder="Organizer passcode" autocomplete="current-password" required aria-label="Organizer passcode"${name ? ' autofocus' : ''}>
    <button class="btn solid" type="submit">Sign in</button></form>
  <p class="err" role="alert">${err}</p>`);

/* ---------------- handlers ---------------- */

async function formOrJson(req) {
  const ct = req.headers.get('content-type') || '';
  if (ct.includes('application/json')) return req.json().catch(() => ({}));
  const f = await req.formData().catch(() => null); return f ? Object.fromEntries(f) : {};
}
const redirect = (to, cookie) => new Response(null, { status: 303, headers: { location: to, ...(cookie ? { 'set-cookie': cookie } : {}) } });

const normName = n => String(n || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/-/g, ' ')
  .replace(/[^\p{L}\s]/gu, '').trim().replace(/\s+/g, ' ');
// Exact match on any spelling we have (roster, speaker list, registration form); failing that, same surname and one
// first name starting the other ("Matt" / "Matthew"). Several hits = ask which.
// One word only matches someone listed under exactly that one word ("Luna"), never a first name on its own.
function findByName(all, typed) {
  const k = normName(typed); if (!k) return [];
  const uniq = new Map(); for (const w of WIDS) for (const p of all[w] || []) if (!uniq.has(p.id)) uniq.set(p.id, p);
  const people = [...uniq.values()], names = p => (p._names || [p.name]).map(normName);
  const exact = people.filter(p => names(p).includes(k)); if (exact.length) return exact;
  if (!k.includes(' ')) return [];
  const t = k.split(' '), f = t[0], l = t[t.length - 1];
  if (f.length < 3) return [];
  return people.filter(p => names(p).some(n => { const u = n.split(' '); return u[u.length - 1] === l && u[0].length >= 3 && (u[0].startsWith(f) || f.startsWith(u[0])); }));
}
async function signInName(req, env) {
  const body = await formOrJson(req), typed = clean(body.name, 120), code = clean(body.code, 80);
  if (env.EVENT_PASSCODE) {
    const hub = hubOf(env);
    if (await hub.tooMany('signin')) return signinPage(env, 'Too many wrong tries. Wait 10 minutes.', typed);
    if (!safeEqual(code.toLowerCase(), String(env.EVENT_PASSCODE).trim().toLowerCase())) { await hub.failed('signin'); return signinPage(env, 'That passcode isn’t right. It’s in your invitation email.', typed); }
  }
  const hits = findByName(await allPeople(env), typed);
  const pick = body.pick ? hits.find(p => p.id === body.pick) : hits.length === 1 ? hits[0] : null;
  if (!pick) {
    if (hits.length > 1) return signinPage(env, '', typed, hits.map(p => ({ id: p.id, name: p.name, org: p.org })), code);
    return signinPage(env, `We couldn’t find that name. Try your full name as it appears on your registration, or ask ${esc(EVENT.contact || 'an organizer')}.`, typed, [], code);
  }
  return redirect('/', setCookie('ws_s', await makeToken(env.COOKIE_SECRET, 'sess', pick.id, 120 * DAY), 120 * DAY));
}

async function bootstrap(req, env, url) {
  const me = await viewer(req, env);
  if (!me.pid && !me.admin) return bad('sign in', 401);
  const all = await allPeople(env);
  let pid = me.pid;
  const as = url.searchParams.get('as');
  if (me.admin && as) pid = as;                       // organizers can open anyone's page to check it
  const { w, mine } = pickWorkshop(pid, me.admin && !as, all, url.searchParams.get('w'));
  if (!w) return bad('You aren’t on the list yet. If that’s wrong, tell an organizer.', 403);
  const { st, pp, v } = await cached('read:' + w, 8000, () => hubOf(env).read(w));
  const data = buildBootstrap(w, st, pp, v, pid, me.admin);
  data.mine = mine.map(x => ({ id: x, label: WORKSHOPS[x].label, dates: workshopMeta(x).short }));
  if (pid) data.icsUrl = `/api/ics?k=${pid}.${await linkSig(env.COOKIE_SECRET, 'ics', pid)}`;
  return json(data);
}

async function photo(req, env, url, attId) {
  const me = await viewer(req, env);
  if (!me.pid && !me.admin) return new Response('sign in', { status: 401 });
  // Cached at Cloudflare for a week, so Google is asked once per photo, not once per phone.
  const cache = caches.default, key = new Request('https://photo.cache/v2/' + attId);
  let res = await cache.match(key);
  if (!res) {
    const all = await allPeople(env), w = url.searchParams.get('w');
    const p = (all[w] || WIDS.flatMap(x => all[x])).find(x => x._photo && x._photo.id === attId);
    if (!p) return new Response('not found', { status: 404 });
    let up;
    try { up = p._photo.kind === 'drive' ? await driveThumb(env, p._photo.ref) : await fetch(p._photo.ref); } catch { up = null; }
    if (!up || !up.ok || !/^image\//.test(up.headers.get('content-type') || 'image/')) return new Response('photo unavailable', { status: 502 });
    res = new Response(up.body, { headers: { 'content-type': up.headers.get('content-type') || 'image/jpeg', 'cache-control': 'public, max-age=604800' } });
    await cache.put(key, res.clone());
  }
  return new Response(res.body, { headers: { 'content-type': res.headers.get('content-type'), 'cache-control': 'private, max-age=86400' } });
}

async function pickTopic(req, env) {
  const me = await viewer(req, env);
  if (!me.pid) return bad('Only attendees can pick a topic', 401);
  const b = await req.json().catch(() => ({}));
  const all = await allPeople(env), { w } = pickWorkshop(me.pid, false, all, b.w);
  if (!w) return bad('not on a roster', 403);
  try { const r = await hubOf(env).pick(w, String(b.session || ''), me.pid, b.topic ? String(b.topic) : null); forget(); return json({ ok: true, ...r }); }
  catch (e) { return bad(String(e.message || e)); }
}

async function requestOne(req, env) {
  const me = await viewer(req, env);
  if (!me.pid) return bad('Only attendees can request a 1:1', 401);
  const b = await req.json().catch(() => ({}));
  const all = await allPeople(env), { w } = pickWorkshop(me.pid, false, all, b.w);
  if (!w) return bad('not on a roster', 403);
  try { const r = await hubOf(env).requestOne(w, me.pid, String(b.target || ''), b.on !== false); forget(); return json({ ok: true, ...r }); }
  catch (e) { return bad(String(e.message || e)); }
}

// The end-of-weekend form. It stores nothing about who sent it: signing in only keeps strangers out.
async function feedback(req, env, ctx) {
  const me = await viewer(req, env);
  if (!me.pid && !me.admin) return bad('Sign in first.', 401);
  const b = await req.json().catch(() => ({}));
  if (!WIDS.includes(b.w)) return bad('unknown workshop');
  if (!Number.isInteger(b.recommend) || b.recommend < 1 || b.recommend > 10) return bad('Please answer the recommend question.');
  await hubOf(env).queueFeedback({ id: crypto.randomUUID(), at: Date.now(), w: b.w, ...cleanFeedback(b) });   // kept even if the sheet write fails
  ctx.waitUntil(flushFeedback(env, hubOf(env)).catch(e => console.error('feedback', e)));
  return json({ ok: true });
}

async function report(req, env) {
  const me = await viewer(req, env);
  if (!me.pid && !me.admin) return bad('sign in', 401);
  const b = await req.json().catch(() => ({}));
  const text = clean(b.text, 4000); if (!text) return bad('empty');
  const all = await allPeople(env), { w } = pickWorkshop(me.pid, me.admin, all);
  await hubOf(env).report({ w, text, reach: clean(b.reach, 300) });   // deliberately not who sent it
  return json({ ok: true });
}

async function ics(env, url) {
  const [pid, sig] = String(url.searchParams.get('k') || '').split('.');
  if (!pid || !safeEqual(sig || '', await linkSig(env.COOKIE_SECRET, 'ics', pid))) return new Response('bad link', { status: 403 });
  const all = await allPeople(env), { mine } = pickWorkshop(pid, false, all);
  const parts = [];
  for (const w of mine) { const { st, pp } = await hubOf(env).read(w); parts.push({ w, st, pp }); }
  return new Response(icsFor(parts, pid), { headers: { 'content-type': 'text/calendar; charset=utf-8', 'cache-control': 'no-store',
    'content-disposition': `inline; filename="${EVENT.shortName.replace(/[^\w]+/g, '-').toLowerCase() || 'retreat'}.ics"` } });
}

/* ---------------- organizers ---------------- */

async function adminState(env, w) {
  const { st, pp, v } = await hubOf(env).read(w);
  return { ok: true, v, w, meta: workshopMeta(w), weekends: WIDS.map(x => ({ id: x, short: workshopMeta(x).short })), st, people: pp.people.map(p => ({ ...p, _photo: undefined, photo: p._photo ? `/photo/${p._photo.id}?w=${w}` : null })),
    synced: pp.at, syncMeta: pp.meta || {}, setup: { sheet: hasSheet(), google: !!serviceEmail(env), serviceEmail: serviceEmail(env), feedbackTab: SHEET.feedbackTab || '',
      eventPasscode: !!env.EVENT_PASSCODE, lastSyncError: (await hubOf(env).syncError()) || '' } };
}

async function admin(req, env, url, path) {
  if (path === '/api/admin/login') {
    const b = await formOrJson(req), hub = hubOf(env);
    const name = clean(b.name, 60).replace(/\s+/g, ' ');
    const no = msg => (req.headers.get('accept') || '').includes('json') ? bad(msg, 401) : adminLoginPage(env, msg, name);
    if (!name) return no('Put your name in, so the change log shows who changed what.');
    if (await hub.tooMany('admin')) return no('Too many wrong tries. Wait 10 minutes.');
    if (!env.ADMIN_PASSCODE || !safeEqual(clean(b.code), env.ADMIN_PASSCODE)) { await hub.failed('admin'); await new Promise(r => setTimeout(r, 900)); return no('That passcode isn’t right.'); }
    const c = setCookie('ws_a', await makeToken(env.COOKIE_SECRET, 'admin', packName(name), 30 * DAY), 30 * DAY);
    return (req.headers.get('accept') || '').includes('json') ? json({ ok: true }, 200, { 'set-cookie': c }) : redirect('/admin', c);
  }
  const me = await viewer(req, env); if (!me.admin) return bad('organizers only', 401);
  if (req.method === 'POST' && !sameOrigin(req, url)) return bad('cross-site request', 403);
  const w = url.searchParams.get('w') || 'W1';
  if (!WIDS.includes(w) && !['/api/admin/log', '/api/admin/reports', '/api/admin/sync', '/api/admin/feedback.csv'].includes(path)) return bad('unknown weekend');
  if (path === '/api/admin/state') return json({ ...(await adminState(env, w)), me: me.adminName });
  if (path === '/api/admin/apply' && req.method === 'POST') {
    const b = await req.json().catch(() => ({}));
    try { const r = await hubOf(env).apply(b.w || w, b.ops || [], me.adminName || 'Organizer (web)'); forget(); return json({ ok: true, ...r }); }
    catch (e) { return bad(String(e.message || e)); }
  }
  if (path === '/api/admin/sync' && req.method === 'POST') { const r = await runSync(env); forget(); return r.ok ? json({ ok: true, report: r.report }) : bad(r.error, 502); }
  if (path === '/api/admin/feedback.csv') return new Response(feedbackCsv(await hubOf(env).pendingFeedback()), { headers: { 'content-type': 'text/csv; charset=utf-8', 'cache-control': 'no-store',
    'content-disposition': `attachment; filename="feedback-${new Date().toISOString().slice(0, 10)}.csv"` } });
  if (path === '/api/admin/undo' && req.method === 'POST') {
    const b = await req.json().catch(() => ({}));
    try { const r = await hubOf(env).undo(b.w || w, Number(b.id), me.adminName || 'Organizer (web)'); forget(); return json({ ok: true, ...r }); }
    catch (e) { return bad(String(e.message || e)); }
  }
  if (path === '/api/admin/log') return json({ ok: true, log: await hubOf(env).log(200) });
  if (path === '/api/admin/reports') {
    if (req.method === 'POST') { const b = await req.json().catch(() => ({})); await hubOf(env).markReports(b.ids || [], b.read); }
    return json({ ok: true, reports: await hubOf(env).reports() });
  }
  if (path === '/api/admin/reset' && req.method === 'POST') {
    const b = await req.json().catch(() => ({})); if (b.confirm !== `reset ${w}`) return bad(`send {"confirm":"reset ${w}"}`);
    const v = await hubOf(env).reset(w); forget(); return json({ ok: true, v });
  }
  return bad('not found', 404);
}
const sameOrigin = (req, url) => { const o = req.headers.get('origin'); return !o || o === url.origin; };
// A sync that fails (sheet not shared, a column renamed) is remembered, so the organizer page can say what went wrong.
async function runSync(env) {
  const hub = hubOf(env);
  try { const report = await syncAll(env, hub); await hub.setSyncError(''); return { ok: true, report }; }
  catch (e) { const error = String(e.message || e); await hub.setSyncError(error); return { ok: false, error }; }
}

/* ---------------- event name and app manifest, from src/config.js ---------------- */

const eventJs = () => new Response(`window.EVENT=${JSON.stringify({ name: EVENT.name, shortName: EVENT.shortName })};`,
  { headers: { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-cache' } });
const manifest = () => json({ name: EVENT.name, short_name: EVENT.shortName, start_url: '/#now', display: 'standalone', background_color: '#F3EEE3', theme_color: '#F3EEE3',
  icons: [{ src: '/img/icon.svg', sizes: 'any', type: 'image/svg+xml' }, { src: '/img/icon-192.png', sizes: '192x192', type: 'image/png' }, { src: '/img/icon-512.png', sizes: '512x512', type: 'image/png' }] },
  200, { 'content-type': 'application/manifest+json', 'cache-control': 'no-cache' });

/* ---------------- router ---------------- */

async function route(req, env, url, ctx) {
  const path = url.pathname;
  if (path === '/signin') return signinPage(env);
  if (path === '/signout') {
    const h = new Headers({ location: '/signin' });
    h.append('set-cookie', setCookie('ws_s', '', 0)); h.append('set-cookie', setCookie('ws_a', '', 0));
    return new Response(null, { status: 303, headers: h });
  }
  if (path === '/api/auth/name' && req.method === 'POST') return signInName(req, env);
  if (path === '/api/bootstrap') return bootstrap(req, env, url);
  if (path === '/api/v') {
    const me = await viewer(req, env); if (!me.pid && !me.admin) return bad('sign in', 401);
    return json({ v: await cached('v', 10000, () => hubOf(env).version()) });
  }
  if (path.startsWith('/photo/')) return photo(req, env, url, path.slice(7));
  if (path === '/event.js') return eventJs();
  if (path === '/robots.txt') return new Response('User-agent: *\nDisallow: /\n', { headers: { 'content-type': 'text/plain' } });   // keep every page out of search engines
  if (path === '/manifest.webmanifest') return manifest();
  if (path === '/api/pick' && req.method === 'POST') return sameOrigin(req, url) ? pickTopic(req, env) : bad('cross-site request', 403);
  if (path === '/api/one-request' && req.method === 'POST') return sameOrigin(req, url) ? requestOne(req, env) : bad('cross-site request', 403);
  if (path === '/api/feedback' && req.method === 'POST') return sameOrigin(req, url) ? feedback(req, env, ctx) : bad('cross-site request', 403);
  if (path === '/feedback') { const me = await viewer(req, env); return me.pid || me.admin ? asset(env, req, '/feedback.html') : redirect('/signin'); }
  if (path === '/api/report' && req.method === 'POST') return sameOrigin(req, url) ? report(req, env) : bad('cross-site request', 403);
  if (path === '/api/ics') return ics(env, url);
  if (path.startsWith('/api/admin/')) return admin(req, env, url, path);
  if (path === '/admin') { const me = await viewer(req, env); return me.admin && me.adminName ? asset(env, req, '/admin.html') : adminLoginPage(env); }   // older cookies have no name: ask once
  if (path === '/demo') return appShell(env, req, { demo: true });
  if (path === '/' || path === '/index.html') {
    const me = await viewer(req, env);
    if (!me.pid && !me.admin) return redirect('/signin');
    return appShell(env, req);
  }
  return env.ASSETS.fetch(req);
}

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    try {
      return await route(req, env, url, ctx);   // await, so a handler's rejection lands here instead of Cloudflare's error page
    } catch (e) {
      console.error(e);
      return bad('Something went wrong on our side: ' + String(e.message || e), 500);
    }
  },
  async scheduled(event, env, ctx) {
    if (!hasSheet()) return;   // nothing to sync until a sheet is set up
    ctx.waitUntil(runSync(env).then(r => r.ok ? console.log('sync', JSON.stringify(r.report)) : console.error('sync failed', r.error)));
    ctx.waitUntil(flushFeedback(env, hubOf(env)).catch(e => console.error('feedback failed', e)));
    ctx.waitUntil(hubOf(env).honorDue().then(r => { if (r.length) console.log('1:1 requests', JSON.stringify(r)); }, e => console.error('1:1 requests failed', e)));
  },
};
