// workshop.aist.now: the AIST/MAIA workshop portal.
//   attendees  type their full name (like praxis.forum) -> 120-day cookie
//   organizers /admin with the organizer passcode -> 30-day cookie; can view any workshop or anyone's page
//   Ace        Bearer ACE_KEY on /api/ace/* (schedule edits from #fall-workshops)
// State lives in the Hub Durable Object; people come from the workshop Airtable every 10 minutes.
import { Hub } from './hub.js';
import { syncAll } from './sync.js';
import { WORKSHOPS, WIDS, workshopMeta } from './seed.js';
import { json, bad, cookies, setCookie, makeToken, readToken, linkSig, safeEqual, nameKey, clean, esc, b64url } from './util.js';
import { icsFor } from './ics.js';
import { canOne } from './ops.js';
import { cleanFeedback, flushFeedback } from './feedback.js';
import { editRecord, setRoster } from './airtable-edit.js';
import { tvFragment, tvPage, tvToday } from './tv.js';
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
  const today = new Date(Date.now() - 5 * 3600e3).toISOString().slice(0, 10);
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
      careerDoc: ((st.careerDocs || {})[pid] || {}).url || '',
      careerNag: (s.careerNag || []).includes(pid),   // only yes/no: the list itself stays with the organizers
    };
  }
  return {
    ok: true, v, serverNow: Date.now(), draft: !!st.draft,
    viewer: self ? { id: pid, name: self.name, role: (over[pid] || {}).role || self.role, admin } : { id: null, name: admin ? 'Organizer' : '', role: 'organizer', admin },
    workshop: { ...workshopMeta(w), venue: s.venue, bus: s.bus, links: Object.fromEntries(Object.entries(s.links || {}).filter(([, l]) => l && l.url)), contacts: s.contacts || [] },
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
const page = (env, title, body) => new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex"><title>${title}</title><link rel="icon" href="/img/icon.svg" type="image/svg+xml">
<link rel="preload" href="/fonts/barlow-condensed-700.woff2" as="font" type="font/woff2" crossorigin><link rel="stylesheet" href="/app.css"></head>
<body><main class="gate">${body}</main></body></html>`, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });

const signinPage = (env, err = '', typed = '', choices = []) => page(env, 'Sign in · AIST/MAIA Workshop', `
  <figure class="gate-art"><img src="/img/lodge.webp" alt=""></figure>
  <h1>AIST/MAIA Workshop</h1>
  <p>Enter your full name.</p>
  <form method="post" action="/api/auth/name">
    <input name="name" value="${esc(typed)}" placeholder="Full name" autocomplete="name" autocapitalize="words" required aria-label="Full name" ${choices.length ? '' : 'autofocus'}>
    <button class="btn solid" type="submit">Enter</button>
  </form>
  ${choices.length ? `<div class="which"><p>There’s more than one ${esc(typed)} this fall. Which one are you?</p>
    ${choices.map(c => `<form method="post" action="/api/auth/name"><input type="hidden" name="name" value="${esc(typed)}"><input type="hidden" name="pick" value="${esc(c.id)}">
      <button class="btn" type="submit">${esc(c.name)}${c.org ? `, ${esc(c.org)}` : ''}</button></form>`).join('')}</div>` : ''}
  <p class="err" role="alert">${err}</p>`);

const adminLoginPage = (env, err = '', name = '') => page(env, 'Organizers · AIST/MAIA Workshop', `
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
  const body = await formOrJson(req), typed = clean(body.name, 120);
  const hits = findByName(await allPeople(env), typed);
  const pick = body.pick ? hits.find(p => p.id === body.pick) : hits.length === 1 ? hits[0] : null;
  if (!pick) {
    if (hits.length > 1) return signinPage(env, '', typed, hits.map(p => ({ id: p.id, name: p.name, org: p.org })));
    return signinPage(env, 'We couldn’t find that name. Try your full name as it appears on your registration, or ask an organizer.', typed);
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
  if (!w) return bad('You aren’t on a workshop roster yet. If that’s wrong, tell an organizer.', 403);
  const { st, pp, v } = await cached('read:' + w, 8000, () => hubOf(env).read(w));
  const data = buildBootstrap(w, st, pp, v, pid, me.admin);
  data.mine = mine.map(x => ({ id: x, label: WORKSHOPS[x].label, dates: workshopMeta(x).short }));
  if (pid) data.icsUrl = `/api/ics?k=${pid}.${await linkSig(env.COOKIE_SECRET, 'ics', pid)}`;
  return json(data);
}

async function photo(req, env, url, attId) {
  const me = await viewer(req, env);
  if (!me.pid && !me.admin) return new Response('sign in', { status: 401 });
  const cache = caches.default, key = new Request('https://photo.cache/' + attId);
  let res = await cache.match(key);
  if (!res) {
    const all = await allPeople(env), w = url.searchParams.get('w');
    const p = (all[w] || WIDS.flatMap(x => all[x])).find(x => x._photo && x._photo.id === attId);
    if (!p) return new Response('not found', { status: 404 });
    const up = await fetch(p._photo.url);
    if (!up.ok) return new Response('photo unavailable', { status: 502 });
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

// Bus point people: a secret link per stop, made on the organizers' Bus check-in tab, opens that stop's check-in and
// nothing else. Phone numbers are only for that stop's riders and anyone with no bus on file. Links die after the weekend.
async function busCheckin(req, env, url) {
  const w = url.searchParams.get('w'), bus = url.searchParams.get('bus');
  if (req.method === 'POST' && !sameOrigin(req, url)) return bad('cross-site request', 403);
  if (!WIDS.includes(w) || !safeEqual(url.searchParams.get('key') || '', await linkSig(env.COOKIE_SECRET, 'bus', `${w}.${bus}`))) return bad('This link isn’t right.', 403);
  const today = new Date(Date.now() - 5 * 3600e3).toISOString().slice(0, 10), last = WORKSHOPS[w].dates[2];
  if (today > last) return bad('This weekend is over, so this link has stopped working.', 403);
  const hub = hubOf(env), { st, pp } = await hub.read(w), over = st.people || {};
  const stop = ((st.settings.bus || {}).stops || []).find(s => s.key === bus);
  if (!stop) return bad('This link isn’t right.', 403);
  const busOf = p => (over[p.id] || {}).bus || p._bus || '';
  const riders = pp.people.filter(p => !(over[p.id] || {}).hidden && busOf(p) !== 'none');
  if (req.method === 'POST') {
    const b = await req.json().catch(() => ({})), person = String(b.person || '');
    if (!riders.some(p => p.id === person)) return bad('That person isn’t on a bus.');
    try { await hub.apply(w, [{ op: 'checkin', leg: b.leg, person, on: !!b.on }], `${stop.name} bus point person`); forget(); return json({ ok: true }); }
    catch (e) { return bad(String(e.message || e)); }
  }
  return json({ ok: true, stop: { name: stop.name, place: stop.place }, leg: today === last ? 'back' : 'out', checkin: st.checkin || {},
    riders: riders.map(p => ({ id: p.id, name: p.name, bus: busOf(p), photo: p._photo ? `/photo/${p._photo.id}?w=${w}` : null,
      phone: [bus, ''].includes(busOf(p)) ? ((over[p.id] || {}).phone || p._phone || undefined) : undefined })).sort((a, b) => a.name.localeCompare(b.name)) });
}

async function careerDoc(req, env) {
  const me = await viewer(req, env);
  if (!me.pid) return bad('Sign in as yourself to save your career doc.', 401);
  const b = await req.json().catch(() => ({}));
  const all = await allPeople(env), { w } = pickWorkshop(me.pid, false, all, b.w);
  if (!w) return bad('not on a roster', 403);
  try { const r = await hubOf(env).setCareerDoc(w, me.pid, b.url); forget(); return json({ ok: true, ...r }); }
  catch (e) { return bad(String(e.message || e)); }
}

// The end-of-weekend form. It stores nothing about who sent it: signing in only keeps strangers out.
async function feedback(req, env, ctx) {
  const me = await viewer(req, env);
  if (!me.pid && !me.admin) return bad('Sign in first.', 401);
  const b = await req.json().catch(() => ({}));
  if (!WIDS.includes(b.w)) return bad('unknown workshop');
  if (!Number.isInteger(b.recommend) || b.recommend < 1 || b.recommend > 10) return bad('Please answer the recommend question.');
  await hubOf(env).queueFeedback({ id: crypto.randomUUID(), at: Date.now(), w: b.w, ...cleanFeedback(b) });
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
    'content-disposition': 'inline; filename="aist-maia-workshop.ics"' } });
}

/* ---------------- organizers ---------------- */

async function adminState(env, w) {
  const { st, pp, v } = await hubOf(env).read(w);
  return { ok: true, v, w, meta: workshopMeta(w), weekends: WIDS.map(x => ({ id: x, short: workshopMeta(x).short })), st, people: pp.people.map(p => ({ ...p, _photo: undefined, photo: p._photo ? `/photo/${p._photo.id}?w=${w}` : null })),
    synced: pp.at, syncMeta: pp.meta || {} };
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
  if (!WIDS.includes(w) && !['/api/admin/log', '/api/admin/reports', '/api/admin/sync'].includes(path)) return bad('unknown workshop');
  if (path === '/api/admin/state') return json({ ...(await adminState(env, w)), me: me.adminName });
  if (path === '/api/admin/apply' && req.method === 'POST') {
    const b = await req.json().catch(() => ({}));
    try { const r = await hubOf(env).apply(b.w || w, b.ops || [], me.adminName || 'Organizer (web)'); forget(); return json({ ok: true, ...r }); }
    catch (e) { return bad(String(e.message || e)); }
  }
  if (path === '/api/admin/sync' && req.method === 'POST') { try { const r = await syncAll(env, hubOf(env)); forget(); return json({ ok: true, report: r }); } catch (e) { return bad(String(e.message || e), 502); } }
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
  if (path === '/api/admin/bus-link') { const bus = url.searchParams.get('bus'); return json({ ok: true, url: `${url.origin}/bus?${new URLSearchParams({ w, bus, key: await linkSig(env.COOKIE_SECRET, 'bus', `${w}.${bus}`) })}` }); }
  if (path === '/api/admin/board-link') return json({ ok: true, url: `${url.origin}/board?w=${w}&key=${await linkSig(env.COOKIE_SECRET, 'board', w)}`, tv: `http://${url.host}/tv/${await tvCode(env)}` });
  return bad('not found', 404);
}
const sameOrigin = (req, url) => { const o = req.headers.get('origin'); return !o || o === url.origin; };

/* ---------------- Ace ---------------- */

function matchPeople(people, q) {
  const k = nameKey(q); if (!k) return [];
  const exact = people.filter(p => nameKey(p.name) === k); if (exact.length) return exact;
  return people.filter(p => nameKey(p.name).includes(k) || k.split(' ').every(t => nameKey(p.name).split(' ').some(n => n.startsWith(t))));
}
// Turn a name into a roster id. `guest` = it may be someone not on the roster (a speaker or topic host), so keep the text.
function personRef(people, w, x, guest) {
  if (!x || people.some(p => p.id === x)) return x;
  const hits = matchPeople(people, x);
  if (hits.length === 1) return hits[0].id;
  if (hits.length > 1) throw new Error(`“${x}” could be ${hits.slice(0, 5).map(p => `${p.name}${p.org ? ` (${p.org})` : ''} = ${p.id}`).join(', ')}. Use the id.`);
  if (guest) return x;
  throw new Error(`No one called “${x}” is on the ${w} roster.`);
}
// An image Ace uploaded, for signed-in people only. Text points at it with ![label](/file/<id>).
async function file(req, env, id) {
  const me = await viewer(req, env);
  if (!me.pid && !me.admin) return new Response('sign in', { status: 401 });
  const f = /^[a-f0-9]{32}$/.test(id) ? await hubOf(env).getFile(id) : null;
  if (!f) return new Response('not found', { status: 404 });
  return new Response(f.bytes, { headers: { 'content-type': f.type, 'cache-control': 'private, max-age=86400', 'x-content-type-options': 'nosniff' } });
}
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];   // not SVG, which can carry scripts
const MAX_IMAGE = 8 * 1024 * 1024;

async function ace(req, env, url, path, ctx) {
  const auth = req.headers.get('authorization') || '';
  if (!env.ACE_KEY || !safeEqual(auth, 'Bearer ' + env.ACE_KEY)) return bad('unauthorized', 401);
  const hub = hubOf(env);
  if (path === '/api/ace/upload' && req.method === 'POST') {
    const type = (req.headers.get('content-type') || '').split(';')[0], bytes = await req.arrayBuffer();
    if (!IMAGE_TYPES.includes(type)) return bad('Only PNG, JPEG, WebP or GIF images can be uploaded.');
    if (!bytes.byteLength || bytes.byteLength > MAX_IMAGE) return bad('Images can be up to 8 MB.');
    const id = await hub.putFile(bytes, type, clean(url.searchParams.get('name'), 120));
    return json({ ok: true, path: `/file/${id}`, markdown: `![${clean(url.searchParams.get('name'), 60) || 'Image'}](/file/${id})` });
  }
  const today = new Date(Date.now() - 5 * 3600e3).toISOString().slice(0, 10);
  const defW = WIDS.find(x => WORKSHOPS[x].dates[2] >= today) || 'W3';
  const b = req.method === 'POST' ? await req.json().catch(() => ({})) : {};
  const w = b.w || url.searchParams.get('w') || defW;     // Ace sends the weekend in the body
  if (path === '/api/ace/workshops') return json({ ok: true, current: defW, workshops: WIDS.map(x => ({ id: x, ...workshopMeta(x) })) });
  if (!WIDS.includes(w)) return bad('workshop must be W1, W2 or W3');
  const { st, pp, v } = await hub.read(w);
  const people = pp.people.map(p => ({ id: p.id, name: p.name, role: (st.people[p.id] || {}).role || p.role, org: p.org, hidden: (st.people[p.id] || {}).hidden || undefined }));
  if (path === '/api/ace/schedule') {
    const topics = Object.fromEntries(Object.entries(st.sgd || {}).map(([sid, list]) => [sid, list.map(t => ({ ...t, host: (people.find(p => p.id === t.host) || { name: t.host }).name,
      going: Object.values((st.sgdPicks || {})[sid] || {}).filter(x => x === t.id).length }))]));
    return json({ ok: true, w, v, draft: st.draft, days: workshopMeta(w).days, sessions: st.sessions, topics, announcements: st.announcements.map(a => ({ id: a.id, at: a.at, text: a.text, pinned: a.pinned })), url: env.PUBLIC_URL });
  }
  // Everything else the organizers' page can see, except health-adjacent notes: settings, per-person overrides, requests, check-ins.
  if (path === '/api/ace/settings') {
    const nameOf = id => (people.find(p => p.id === id) || { name: id }).name;
    return json({ ok: true, w, settings: st.settings, overrides: Object.entries(st.people || {}).map(([id, o]) => ({ name: nameOf(id), room: o.room, roomNote: o.roomNote, bus: o.bus, away: o.away, role: o.role, hidden: o.hidden, org: o.org })),
      oneRequests: Object.entries(st.oneReqs || {}).flatMap(([a, list]) => list.map(x => ({ from: nameOf(a), to: nameOf(x) }))),
      checkedIn: Object.fromEntries(Object.entries(st.checkin || {}).map(([leg, m]) => [leg, Object.keys(m).map(nameOf)])) });
  }
  if (path === '/api/ace/history') return json({ ok: true, w, changes: (await hub.history(w)).map(l => ({ id: l.id, at: l.at, by: l.actor, changes: l.changes })) });
  if (path === '/api/ace/undo' && req.method === 'POST') {
    try { const r = await hub.undo(w, Number(b.id), clean(b.actor, 60) || 'Ace'); forget(); return json({ ok: true, w, ...r, url: env.PUBLIC_URL }); }
    catch (e) { return bad(String(e.message || e)); }
  }
  // The portal as one attendee sees it: their room, bus, 1:1s (only once published), groups and the links they get.
  if (path === '/api/ace/view') {
    try {
      const pid = personRef(people, w, url.searchParams.get('person') || '', false);
      const d = buildBootstrap(w, st, pp, v, pid, false), me = d.me || {}, nameOf = id => (people.find(p => p.id === id) || { name: id }).name;
      const last = String(d.viewer.name || '').trim().split(/\s+/).pop().normalize('NFD').replace(/[^A-Za-z]/g, '')[0]?.toUpperCase() || '';
      const groups = d.viewer.role === 'speaker' ? [] : st.sessions.filter(s => { const m = /\(last names ([A-Z])[–-]([A-Z])\)\s*$/.exec(s.title || ''); return m && last >= m[1] && last <= m[2]; }).map(s => `${s.day} ${s.start} ${s.title}`);
      return json({ ok: true, w, viewer: d.viewer, draftSchedule: d.draft, room: me.room ? { ...me.room, mates: me.room.mates.map(nameOf) } : null, bus: me.bus || null,
        onesPublished: !!(st.settings.ones || {}).released, ones: (me.ones || []).map(o => ({ session: o.session, with: nameOf(o.with), also: o.also ? nameOf(o.also) : undefined, spot: o.spot })),
        yourGroups: groups, smallGroupPicks: me.picks, oneRequests: (me.oneReqs || []).map(nameOf), careerDocShared: !!me.careerDoc,
        announcements: d.announcements.filter(a => !a.at || a.at <= Date.now()).map(a => a.text), links: Object.keys(d.workshop.links || {}), contacts: (d.workshop.contacts || []).map(nameOf) });
    } catch (e) { return bad(String(e.message || e)); }
  }
  if (path === '/api/ace/airtable' && req.method === 'POST') {
    try {
      const changes = b.roster ? await setRoster(env, b.roster) : await editRecord(env, b.change || {});
      await hub.note(w, clean(b.actor, 60) || 'Ace', changes);
      if (b.roster) ctx.waitUntil(syncAll(env, hub).catch(e => console.error('sync after roster change', e)));
      forget(); return json({ ok: true, w, changes });
    } catch (e) { return bad(String(e.message || e)); }
  }
  if (path === '/api/ace/people') { const q = nameKey(url.searchParams.get('q') || ''); return json({ ok: true, w, people: q ? people.filter(p => nameKey(p.name).includes(q) || q.split(' ').every(t => nameKey(p.name).includes(t))) : people }); }
  if (path === '/api/ace/ones') return json({ ok: true, w, rounds: st.sessions.filter(s => s.kind === 'ones').map(s => ({ id: s.id, title: s.title, day: s.day, start: s.start })),
    pairs: st.ones.map(o => ({ ...o, names: [o.a, o.b, o.c].filter(Boolean).map(id => (people.find(p => p.id === id) || { name: id }).name) })) });
  if (path === '/api/ace/apply' && req.method === 'POST') {
    try {
      if (!Array.isArray(b.ops) || !b.ops.length) throw new Error('ops must be a non-empty list');
      // Ace may name people instead of using ids. Names must match exactly one person; speakers and topic hosts may be guests.
      const ops = b.ops.map(op => {
        if (!op || typeof op !== 'object') throw new Error('each op must be an object');
        const must = x => personRef(people, w, x, false), guest = x => personRef(people, w, x, true);
        const sp = op.session && op.session.speakers;   // "Ann Lee, Bo Chen" or a list
        if (sp != null) op.session.speakers = (Array.isArray(sp) ? sp : String(sp).split(/\s*(?:,|;|\band\b)\s*/)).filter(Boolean).map(guest);
        for (const k of ['a', 'b', 'c', 'person']) if (op[k]) op[k] = must(op[k]);
        if (op.op === 'settings.set' && op.path === 'ones.released' && !/^Chanden\b/.test(clean(b.actor, 60))) throw new Error('Only Chanden can publish the 1:1s through Ace. Organizers can use the 1:1s tab.');
        if (op.op === 'settings.toggle' && op.value) op.value = must(op.value);
        if (op.op === 'settings.set' && ['contacts', 'ch.ids', 'careerNag'].includes(op.path) && Array.isArray(op.value)) op.value = op.value.map(must);
        if (op.assignments && typeof op.assignments === 'object') op.assignments = Object.fromEntries(Object.entries(op.assignments).map(([k, room]) => [must(k), room]));
        if (op.topic && typeof op.topic === 'object') op.topic = { ...op.topic, host: guest(op.topic.host) };
        if (Array.isArray(op.topics)) op.topics = op.topics.map(t => ({ ...t, host: guest(t.host) }));
        if (Array.isArray(op.pairs)) op.pairs = op.pairs.map(p => Array.isArray(p) ? p.map((x, i) => i < 3 && x ? must(x) : x) : { ...p, a: must(p.a), b: must(p.b), c: p.c ? must(p.c) : '' });
        return op;
      });
      const r = await hub.apply(w, ops, clean(b.actor, 60) || 'Ace'); forget(); return json({ ok: true, w, ...r, url: env.PUBLIC_URL });
    } catch (e) { return bad(String(e.message || e)); }
  }
  return bad('not found', 404);
}

/* ---------------- board ---------------- */

async function boardPayload(env, w) {
  const { st, pp, v } = await cached('read:' + w, 8000, () => hubOf(env).read(w));
  const names = Object.fromEntries(pp.people.map(p => [p.id, p.name]));
  return { ok: true, v, serverNow: Date.now(), workshop: workshopMeta(w),
    sessions: st.sessions.map(s => ({ ...s, speakers: (s.speakers || []).map(id => names[id] || id),
      topics: ((st.sgd || {})[s.id] || []).map(t => ({ host: names[t.host] || t.host, title: t.title, place: t.place })) })),
    announcements: st.announcements.slice(0, 4), venue: st.settings.venue };
}
async function boardData(env, url) {
  const w = url.searchParams.get('w');
  if (!WIDS.includes(w) || !safeEqual(url.searchParams.get('key') || '', await linkSig(env.COOKIE_SECRET, 'board', w))) return bad('bad board link', 403);
  return json(await boardPayload(env, w));
}

// /tv/<code>: the board for the TV's old browser (src/tv.js). The code is short and has no look-alike characters,
// because someone types it with a remote. One link covers all three weekends. It's shared as http:// so the TV
// doesn't depend on trusting a modern certificate; it carries the same schedule and names as the board.
const tvCode = async env => (await linkSig(env.COOKIE_SECRET, 'tv', 'all')).toLowerCase().replace(/[^a-km-np-z2-9]/g, '').slice(0, 6);
async function tv(env, url, code) {
  const html = (body, status = 200) => new Response(body, { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
  if (!safeEqual(code.toLowerCase(), await tvCode(env))) return html('<!doctype html><meta charset="utf-8"><title>Board</title><p>This TV link isn’t right. Copy a fresh one from the organizer page.</p>', 404);
  const frozen = url.searchParams.get('t'), at = frozen ? Date.parse(frozen + (/[zZ]|[+-]\d\d:?\d\d$/.test(frozen) ? '' : '-05:00')) : NaN;
  const t = Number.isNaN(at) ? Date.now() : at;
  const w = WIDS.find(x => WORKSHOPS[x].dates[2] >= tvToday(t)) || 'W3';
  const fragment = tvFragment(await boardPayload(env, w), t);
  return html(url.searchParams.has('f') ? fragment : tvPage(fragment));
}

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
  if (path.startsWith('/file/')) return file(req, env, path.slice(6));
  if (path === '/api/pick' && req.method === 'POST') return sameOrigin(req, url) ? pickTopic(req, env) : bad('cross-site request', 403);
  if (path === '/api/one-request' && req.method === 'POST') return sameOrigin(req, url) ? requestOne(req, env) : bad('cross-site request', 403);
  if (path === '/api/career-doc' && req.method === 'POST') return sameOrigin(req, url) ? careerDoc(req, env) : bad('cross-site request', 403);
  if (path === '/api/feedback' && req.method === 'POST') return sameOrigin(req, url) ? feedback(req, env, ctx) : bad('cross-site request', 403);
  if (path === '/feedback') { const me = await viewer(req, env); return me.pid || me.admin ? asset(env, req, '/feedback.html') : redirect('/signin'); }
  if (path === '/api/report' && req.method === 'POST') return sameOrigin(req, url) ? report(req, env) : bad('cross-site request', 403);
  if (path === '/api/ics') return ics(env, url);
  if (path.startsWith('/api/admin/')) return admin(req, env, url, path);
  if (path.startsWith('/api/ace/')) return ace(req, env, url, path, ctx);
  if (path === '/api/bus') return busCheckin(req, env, url);
  if (path === '/bus') return asset(env, req, '/bus.html');
  if (path === '/api/board') return boardData(env, url);
  if (path === '/board') return asset(env, req, '/board.html');
  const tvPath = /^\/tv\/([a-zA-Z0-9]+)\/?$/.exec(path);
  if (tvPath) return tv(env, url, tvPath[1]);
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
    if (env.PREVIEW) await hubOf(env).seedPreview();
    const url = new URL(req.url);
    try {
      return await route(req, env, url, ctx);   // await, so a handler's rejection lands here instead of Cloudflare's error page
    } catch (e) {
      console.error(e);
      return bad('Something went wrong on our side: ' + String(e.message || e), 500);
    }
  },
  async scheduled(event, env, ctx) {
    if (env.PREVIEW) return;   // the preview copy never reads Airtable
    ctx.waitUntil(syncAll(env, hubOf(env)).then(r => console.log('sync', JSON.stringify(r)), e => console.error('sync failed', e)));
    ctx.waitUntil(flushFeedback(env, hubOf(env)).catch(e => console.error('feedback failed', e)));
    ctx.waitUntil(hubOf(env).honorDue().then(r => { if (r.length) console.log('1:1 requests', JSON.stringify(r)); }, e => console.error('1:1 requests failed', e)));
  },
};
