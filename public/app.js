// The AIST/MAIA workshop portal: one page, five hash routes (now, schedule, people, info, me).
// Data comes from /api/bootstrap (or demo.js with ?demo=1) and is kept in localStorage so the schedule
// still opens with no signal at the house. Polls /api/v once a minute while the page is open.

const qs = new URLSearchParams(location.search);
const CFG = window.WS_CONFIG || {};
const DEMO_MODE = qs.has('demo') || !!CFG.demo;
const ART = { phone: 'img/lodge.webp', wide: 'img/lodge-wide.webp' };

// ?t=2026-11-14T11:20 freezes the clock (Eastern time unless an offset is given) to preview any moment.
const parseT = t => { if (!t) return null; const ms = Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(t) ? t : t + '-05:00'); return Number.isFinite(ms) ? ms : null; };
let FROZEN = parseT(qs.get('t') || CFG.t);

let D = null;          // bootstrap payload
let skew = 0;          // server clock minus ours
let lastFetch = 0;
let offline = false;
const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};
const list = names => names.length < 3 ? names.join(' and ') : names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1];
const ext = (url, text) => `<a href="${esc(url)}" target="_blank" rel="noopener">${text}</a>`;

/* ---------------- time ---------------- */

const nowMs = () => FROZEN ?? (Date.now() + skew);
const tz = () => (D && D.workshop.tz) || 'America/New_York';
const offCache = {};
function tzOffMin(date) {               // minutes east of UTC in the event's zone on that date
  if (offCache[date] != null) return offCache[date];
  const d = new Date(date + 'T12:00:00Z');
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz(), hourCycle: 'h23', year: 'numeric',
    month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(d).map(x => [x.type, x.value]));
  return (offCache[date] = (Date.UTC(+p.year, p.month - 1, +p.day, +p.hour, +p.minute) - d.getTime()) / 60000);
}
const dayInfo = key => D.workshop.days.find(d => d.key === key);
function abs(dayKey, hhmm) {
  const day = dayInfo(dayKey); if (!day || !hhmm) return null;
  const [h, m] = hhmm.split(':').map(Number);
  const [y, mo, dd] = day.date.split('-').map(Number);
  return Date.UTC(y, mo - 1, dd, h, m) - tzOffMin(day.date) * 60000;
}
const startOf = s => abs(s.day, s.start);
function endOf(s) {
  if (!s.end) return startOf(s) + 4 * 3600e3;     // "till late": call it four hours
  const e = abs(s.day, s.end); return e < startOf(s) ? e + 864e5 : e;   // ends after midnight
}
const live = s => s.status !== 'cancelled';
function hm(hhmm, withSuffix = true) {
  if (!hhmm) return '';
  const [h, m] = hhmm.split(':').map(Number);
  return `${((h + 11) % 12) + 1}${m ? ':' + String(m).padStart(2, '0') : ''}${withSuffix ? (h < 12 ? ' am' : ' pm') : ''}`;
}
function range(a, b) {
  if (!b) return hm(a) + ' till late';
  if (a === b) return hm(a);
  return (+a.split(':')[0] < 12) === (+b.split(':')[0] < 12) ? `${hm(a, false)}–${hm(b)}` : `${hm(a)}–${hm(b)}`;
}
const clockOf = ms => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz(), hourCycle: 'h23', hour: '2-digit',
    minute: '2-digit', weekday: 'long' }).formatToParts(new Date(ms)).map(x => [x.type, x.value]));
  return { hhmm: `${p.hour}:${p.minute}`, weekday: p.weekday };
};
const dayKeyOf = ms => { const c = new Intl.DateTimeFormat('en-CA', { timeZone: tz() }).format(new Date(ms));
  return (D.workshop.days.find(d => d.date === c) || {}).key || null; };
function until(ms) {
  const m = Math.round((ms - nowMs()) / 60000);
  if (m <= 0) return 'now';
  if (m < 60) return `in ${m} min`;
  const h = Math.floor(m / 60), r = m % 60;
  if (h < 24) return r && h < 6 ? `in ${h} h ${r} min` : `in ${h} h`;
  const days = Math.round(m / 1440); return days === 1 ? 'tomorrow' : `in ${days} days`;
}
const minsLeft = s => Math.max(0, Math.round((endOf(s) - nowMs()) / 60000));
const shortDate = date => { const [, m, d] = date.split('-').map(Number); return `${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m - 1]} ${d}`; };

/* ---------------- data helpers ---------------- */

const byId = id => D.people.find(p => p.id === id);
// Speakers can be guests typed in by name; an Airtable id with nobody behind it (someone hidden) shows as nothing.
const nameOf = id => { const p = byId(id); return p ? p.name : /^rec[A-Za-z0-9]{14}$/.test(id || '') ? '' : id; };
// a cancelled session just isn't on the schedule; organizers still see it on /admin
const sessById = id => D.sessions.find(s => s.id === id && live(s));
const sorted = () => D.sessions.filter(live).sort((a, b) => startOf(a) - startOf(b) || (a.group || '').localeCompare(b.group || ''));
const dayList = key => sorted().filter(s => s.day === key);
const first = n => String(n || '').split(' ')[0];
// Sessions split by last name say so in the title: "Career docs (last names A–M)". Each person sees which one is theirs.
// Speakers aren't in the split, and an organizer viewing with no name of their own sees both, unmarked.
const nameRange = s => { const m = /\(last names ([A-Z])[–-]([A-Z])\)\s*$/.exec(s.title || ''); return m ? `${m[1]}–${m[2]}` : ''; };
const myInitial = () => (!D.viewer || !D.viewer.id || D.viewer.role === 'speaker') ? '' : (String(D.viewer.name).trim().split(/\s+/).pop().normalize('NFD').replace(/[^A-Za-z]/g, '')[0] || '').toUpperCase();
const splitFit = s => { const r = nameRange(s), l = myInitial(); return r && l ? l >= r[0] && l <= r[2] : null; };   // true, false, or null when it doesn't apply
const notForMe = s => splitFit(s) === false;
const RANK = { talk: 0, plenary: 0, sgd: 1, ones: 1, meal: 2, travel: 2, house: 3, free: 4, break: 5 };
function current() {
  const t = nowMs();
  return sorted().filter(s => live(s) && !notForMe(s) && startOf(s) <= t && t < endOf(s) && s.start !== s.end)
    .sort((a, b) => (RANK[a.kind] ?? 3) - (RANK[b.kind] ?? 3));
}
function nextGroup() {             // the sessions at the next start time (split talks start together); breaks don't count
  const t = nowMs();
  const up = sorted().filter(s => live(s) && !notForMe(s) && startOf(s) > t && s.kind !== 'break' && s.start !== s.end);
  if (!up.length) return [];
  const t0 = startOf(up[0]); return up.filter(s => startOf(s) === t0);
}
function phase() {
  const all = sorted().filter(live); if (!all.length) return 'before';
  const t = nowMs();
  if (t < startOf(all[0])) return 'before';
  if (t > Math.max(...all.map(endOf))) return 'after';
  return 'during';
}
function myItems() {               // the viewer's own 1:1s and talks, on top of the shared schedule
  const items = [];
  for (const o of (D.me && D.me.ones) || []) {
    const s = sessById(o.session); if (!s) continue;
    items.push({ kind: 'one', s, p: byId(o.with), p2: o.also ? byId(o.also) : null, spot: o.spot });
  }
  const me = D.viewer && D.viewer.id;
  for (const s of D.sessions) if (live(s) && (s.speakers || []).includes(me)) items.push({ kind: 'talk', s });
  return items.sort((a, b) => startOf(a.s) - startOf(b.s));
}
const nextMine = () => myItems().find(i => endOf(i.s) > nowMs());
const oneFor = sid => ((D.me && D.me.ones) || []).find(o => o.session === sid);
const myStop = () => (D.workshop.bus.stops || []).find(s => s.key === (D.me && D.me.bus));
// Speaker names for the line under a title. A name already in the title ("Talk: Ann Lee") isn't shown twice.
const who = s => (s.speakers || []).map(nameOf).filter(n => n && !(s.title || '').includes(n));

/* ---------------- small renderers ---------------- */

function initials(name) { const w = String(name).split(/\s+/).filter(Boolean); return ((w[0] || '')[0] || '') + ((w.length > 1 ? w[w.length - 1][0] : '') || ''); }
function face(p, size = 'm') {
  if (!p) return '';
  return `<span class="face ${size}" aria-hidden="true"><b>${esc(initials(p.name))}</b>${p.photo ? `<img src="${esc(p.photo)}" alt="" loading="lazy" decoding="async" onerror="this.remove()">` : ''}</span>`;
}
const roleLabel = p => p.role === 'speaker' ? 'Speaker' : p.role === 'organizer' ? (p.ch ? 'Organizer, community health' : 'Organizer') : '';
const linkify = t => esc(t).replace(/https?:\/\/[^\s<]+/g, u => `<a href="${u}" target="_blank" rel="noopener">${u.replace(/^https?:\/\//, '')}</a>`);
// Session descriptions: links, **bold**, and line breaks (kept by white-space: pre-line on .sheet-text).
const richText = t => linkify(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/!\[([^\]]*)\]\((\/file\/[a-f0-9]{32})\)/g, '<img class="up-img" src="$2" alt="$1" loading="lazy">');

/* ---------------- shell ---------------- */

const ROUTES = ['now', 'schedule', 'people', 'info', 'me'];
function route() {
  const h = decodeURIComponent(location.hash.slice(1)) || 'now';
  const [view, arg] = h.split('/');
  return { view: ROUTES.includes(view) ? view : (view === 's' ? 'schedule' : 'now'), arg, raw: h };
}

function shell() {
  const w = D.workshop, me = D.viewer ? byId(D.viewer.id) : null;
  const contacts = (w.contacts || []).map(byId).filter(Boolean);
  document.title = `${w.label} · AIST/MAIA Workshop`;
  $('#app').innerHTML = `
    <header class="top">
      <a class="brand" href="#now"><span class="brand-main">AIST/MAIA Workshop</span><span class="brand-sub">${esc(w.venue.name)}, ${esc(w.short || w.dates)}</span></a>
      <nav class="tabs" aria-label="Sections">${[['now', 'Now'], ['schedule', 'Schedule'], ['people', 'People'], ['info', 'Info']].map(([v, l]) => `<a href="#${v}" data-tab="${v}">${l}</a>`).join('')}</nav>
      <a class="me-btn" href="#me" data-tab="me" aria-label="Your weekend">${me ? face(me, 's') : '<span class="face s"></span>'}</a>
    </header>
    <div class="status-line" id="statusLine" hidden></div>
    <main id="view" tabindex="-1"></main>
    <footer class="foot"><p>Questions during the weekend: ${contacts.length ? list(contacts.map(p => `<a href="#people/${esc(p.id)}">${esc(first(p.name))}</a>`)) : 'ask any organizer'}.</p></footer>
    <dialog id="sheet" class="sheet"><div class="sheet-in" id="sheetIn"></div></dialog>
    <dialog id="nag" class="sheet nag" aria-labelledby="nagTitle"><div class="sheet-in" id="nagIn"></div></dialog>
    <div class="toast" id="toast" role="status" aria-live="polite"></div>`;
  headHeight();
  // Esc, the X, "Remind me later" and a tap outside all close it, and any of those snoozes it until the next visit.
  $('#nag').addEventListener('click', e => { if (e.target.id === 'nag' || e.target.closest('[data-nag-close]')) closeNag(); });
  $('#nag').addEventListener('close', nagLater);
  $('#sheet').addEventListener('click', e => { if (e.target.id === 'sheet') closeSheet(); });
  $('#sheet').addEventListener('close', () => { if (/^#(s|p)\//.test(location.hash)) history.replaceState(null, '', '#' + (lastView || 'now')); });
}

// The sticky day tabs and column headings sit just under the sticky header, whatever height it has on this phone.
function headHeight() { const h = $('.top'); if (h) document.documentElement.style.setProperty('--headH', h.offsetHeight + 'px'); }
window.addEventListener('resize', headHeight);

let lastView = 'now';
function render() {
  if (!D) return;
  const r = route();
  if (r.raw.startsWith('s/')) { if (!$('#view').innerHTML) draw(lastView); openSession(r.raw.slice(2)); return; }
  if (r.view === 'people' && r.arg) { draw('people'); openPerson(r.arg); return; }
  draw(r.view, r.arg);
}
function draw(view, arg) {
  lastView = view;
  $$('.tabs a, .me-btn').forEach(a => a.toggleAttribute('aria-current', a.dataset.tab === view));
  $('#view').innerHTML = ({ now: viewNow, schedule: viewSchedule, people: viewPeople, info: viewInfo, me: viewMe })[view](arg);
  afterDraw(view);
  statusLine();
}

/* ---------------- now ---------------- */

function agoText(ms) {
  const m = Math.round((nowMs() - ms) / 60000);
  if (m < 1) return 'Just now';
  if (m < 60) return `${m} min ago`;
  const sameDay = dayKeyOf(ms) && dayKeyOf(ms) === dayKeyOf(nowMs());
  return new Intl.DateTimeFormat('en-US', { timeZone: tz(), ...(sameDay ? {} : { weekday: 'long' }), hour: 'numeric', minute: '2-digit' }).format(new Date(ms)).replace(' AM', ' am').replace(' PM', ' pm');
}
function announcements(limit = 3) {
  const items = [...(D.announcements || [])].filter(a => a.at <= nowMs()).sort((a, b) => (b.pinned - a.pinned) || b.at - a.at).slice(0, limit);
  if (!items.length) return '';
  return `<section class="ann" aria-label="Announcements">${items.map(a => `<p class="ann-item"><span class="ann-when">${esc(agoText(a.at))}</span>${richText(a.text)}</p>`).join('')}</section>`;
}
function nowCard(s) {
  const one = oneFor(s.id), p = s.end ? Math.min(1, (nowMs() - startOf(s)) / (endOf(s) - startOf(s))) : null;
  const title = one && one.with ? `1:1 with ${nameOf(one.with)}` : s.title;
  return `<a class="card strip${p != null ? ' live' : ''}" href="#s/${esc(s.id)}"${p != null ? ` style="--p:${p.toFixed(3)}"` : ''}>
    <span class="card-label">Now</span>
    <span class="card-title">${esc(title)}</span>
    ${who(s).length ? `<span class="card-who">${esc(list(who(s)))}</span>` : ''}
    <span class="card-time">${s.end ? `Until ${hm(s.end)}, ${minsLeft(s)} min left` : 'Till late'}</span>
    ${(one && one.spot) || s.place ? `<span class="card-place">${esc(one && one.spot ? one.spot : s.place)}</span>` : ''}
  </a>`;
}
function nextCard(nxt) {
  if (!nxt.length) return '';
  const s0 = nxt[0], when = `${hm(s0.start)}, ${until(startOf(s0))}`;
  if (nxt.length === 1) {
    const one = oneFor(s0.id);
    return `<a class="card strip" href="#s/${esc(s0.id)}"><span class="card-label">Next</span>
      <span class="card-title">${esc(one && one.with ? `1:1 with ${nameOf(one.with)}` : s0.title)}</span>
      ${who(s0).length ? `<span class="card-who">${esc(list(who(s0)))}</span>` : ''}
      <span class="card-time">${when}</span>${s0.place ? `<span class="card-place">${esc(s0.place)}</span>` : ''}</a>`;
  }
  return `<div class="card strip"><span class="card-label">Next</span><span class="card-time">${when}. ${nxt.length === 2 ? 'Two' : nxt.length} at the same time:</span>
    ${nxt.map(s => `<a class="choice-opt" href="#s/${esc(s.id)}"><span class="card-title">${esc(s.title)}</span>
      <span class="card-who">${esc(list(who(s)))}${s.place ? `${who(s).length ? ', ' : ''}<span class="soft">${esc(s.place)}</span>` : ''}</span></a>`).join('')}</div>`;
}
function mineBlock(item) {
  if (!item) return '';
  const s = item.s, today = dayInfo(s.day).name === clockOf(nowMs()).weekday;
  const when = `${today ? '' : dayInfo(s.day).name + ', '}${range(s.start, s.end)}, ${until(startOf(s))}`;
  if (item.kind === 'one') {
    const p = item.p || { name: 'someone', id: '' };
    return `<section class="mine"><h2 class="h-small">Your next 1:1</h2>
      <a class="mine-row" href="#people/${esc(p.id)}">${face(p, 'l')}
        <span class="mine-text"><span class="mine-what">${esc(p.name)}${item.p2 ? ` and ${esc(item.p2.name)}` : ''}</span>
        <span class="mine-when">${esc(when)}</span>
        <span class="mine-where">${esc(item.spot ? `Meet at ${item.spot}` : 'Pick a spot together')}</span>
        ${p.ask ? `<span class="mine-ask">Ask about: ${esc(p.ask)}</span>` : ''}</span></a></section>`;
  }
  return `<section class="mine"><h2 class="h-small">Your talk</h2><a class="mine-row" href="#s/${esc(s.id)}">
    <span class="mine-text"><span class="mine-what">${esc(s.title)}</span><span class="mine-when">${esc(when)}</span>${s.place ? `<span class="mine-where">${esc(s.place)}</span>` : ''}</span></a></section>`;
}
function laterToday(skip = []) {
  const t = nowMs(), dk = dayKeyOf(t), skipIds = new Set(skip.map(s => s.id));
  const items = sorted().filter(s => s.day === dk && startOf(s) > t && live(s) && !notForMe(s) && s.kind !== 'break' && !skipIds.has(s.id)).slice(0, 6);
  if (!items.length) return '';
  return `<section class="later"><h2 class="h-small">Later today</h2><ol class="rows">${items.map(row).join('')}</ol>
    <a class="btn more" href="#schedule/${esc(dk)}">All of ${esc(dayInfo(dk).name)}</a></section>`;
}
function houseLines() {
  const w = D.workshop, room = D.me && D.me.room, ch = ((D.ch && D.ch.ids) || []).map(byId).filter(Boolean);
  const mates = room ? (room.mates || []).map(byId).filter(Boolean).map(p => first(p.name)) : [];
  const lines = [
    room && `<li><b>Your room:</b> <a href="#info/room">${esc(room.name)}</a>${mates.length ? `, with ${esc(list(mates))}` : ''}</li>`,
    w.venue.wifi && `<li><b>Wi-Fi:</b> ${esc(w.venue.wifi.name)}${w.venue.wifi.pass ? `, password ${esc(w.venue.wifi.pass)}` : ''}</li>`,
    ch.length && `<li><b>Community health:</b> ${list(ch.map(p => `<a href="#people/${esc(p.id)}">${esc(first(p.name))}</a>`))}</li>`,
    `<li><b>Address:</b> ${ext(w.venue.mapUrl, esc(w.venue.address))}</li>`,
  ].filter(Boolean);
  return `<section class="strip"><ul class="house-lines">${lines.join('')}</ul></section>`;
}
function beforeBlock() {
  const w = D.workshop, stop = myStop(), L = w.links || {};
  const done = store.get('ws_pack', {}), packN = (D.info.packing || []).length, packDone = Object.values(done).filter(Boolean).length;
  return `<section class="before">
    <h1 class="big">The bus leaves ${until(abs(w.days[0].key, w.bus.out))}</h1>
    <p class="lede">${esc(dayInfo(w.days[0].key).name)} at ${hm(w.bus.out)} from ${stop ? `${esc(stop.place)} (${esc(stop.name)})` : 'Harvard and MIT'}. Please arrive 15 minutes early!</p>
    <ul class="checklist">
      ${D.me && !D.me.registered && L.register ? `<li class="todo">${ext(L.register.url, 'Fill in the registration form')} <span class="count">photo, bus, food</span></li>` : ''}
      <li><a href="#info/bus">${stop ? `Your bus: ${esc(stop.name)}, ${esc(stop.place)}` : 'Bus stops and times'}</a></li>
      <li><a href="#info/packing">Packing list</a> <span class="count">${packDone ? `${packDone} of ${packN} packed` : `${packN} things`}</span></li>
      <li><a href="#info/room">${D.me && D.me.room ? `Your room: ${esc(D.me.room.name)}` : 'Rooms go up the week before'}</a></li>
      <li><a href="#people">See who’s coming</a> <span class="count">${D.people.length} people</span></li>
    </ul></section>`;
}
function afterBlock() {
  const L = D.workshop.links || {};
  const items = [
    L.feedback && `<li>${ext(L.feedback.url, 'Feedback form')} <span class="count">5 min</span></li>`,
    L.reimburse && `<li>${ext(L.reimburse.url, 'Reimbursements')} <span class="count">within 30 days</span></li>`,
    L.careers && `<li>${ext(L.careers.url, 'Careers and next steps slides')}</li>`,
    L.careerDoc && `<li>${ext(L.careerDoc.url, 'Career doc template')}</li>`,
    L.photos && `<li>${ext(L.photos.url, 'Photos from the weekend')}</li>`,
  ].filter(Boolean);
  return `<section class="after-block"><h1 class="big">Thanks for coming</h1>${items.length ? `<ul class="checklist" style="margin-top:22px">${items.join('')}</ul>` : ''}</section>`;
}
function viewNow() {
  const ph = phase(), cur = current(), nxt = nextGroup();
  return `<figure class="art"><picture><source media="(min-width: 760px)" srcset="${ART.wide}"><img src="${ART.phone}" alt="" decoding="async"></picture></figure>
    ${announcements()}
    ${ph === 'before' ? beforeBlock() : ph === 'after' ? afterBlock() : `
      <div class="cards">${cur.slice(0, 2).map(nowCard).join('')}${nextCard(nxt)}</div>
      ${mineBlock(nextMine())}${laterToday(nxt)}`}
    ${houseLines()}`;
}

/* ---------------- schedule ---------------- */

// Small-group rounds: the posters, on the phone. Your pick shows on the row; the sheet lists every topic.
const topicsOf = sid => ((D.sgd || {})[sid] || []);
const myPick = sid => topicsOf(sid).find(t => t.id === ((D.me && D.me.picks) || {})[sid]);
function sgdLine(s) {
  if (s.kind !== 'sgd' || !topicsOf(s.id).length) return '';
  const t = myPick(s.id);
  return t ? `<span class="r-one">You: ${esc(t.title)}${t.place ? `, ${esc(t.place)}` : ''}</span>` : `<span class="r-sub">${topicsOf(s.id).length} topics to choose from</span>`;
}
function row(s) {
  const t = nowMs(), running = startOf(s) <= t && t < endOf(s) && s.start !== s.end;
  const past = endOf(s) <= t, one = oneFor(s.id), p1 = one && byId(one.with);
  return `<li class="row k-${esc(s.kind)}${running ? ' running' : ''}${past ? ' past' : ''}${notForMe(s) ? ' notyours' : ''}">
    <a href="#s/${esc(s.id)}">
      <span class="r-time">${s.start === s.end ? hm(s.start) : range(s.start, s.end)}</span>
      <span class="r-body">
        <span class="r-title">${esc(s.title)}</span>
        ${splitFit(s) ? '<span class="r-one">Your group</span>' : ''}
        ${who(s).length ? `<span class="r-who">${esc(list(who(s)))}</span>` : ''}
        ${p1 ? `<span class="r-one">${face(p1, 'xs')} With ${esc(p1.name)}${one.spot ? ` at ${esc(one.spot)}` : ''}</span>` : ''}
        ${sgdLine(s)}${s.track ? `<span class="r-sub">${esc(s.track)}</span>` : ''}
      </span>
      <span class="r-place">${esc(s.place || '')}</span>
    </a></li>`;
}
/* The schedule is a calendar, like a paper programme: an hour ruler down the side, every session a block as tall as it
   is long, parallel talks side by side, and one shared time scale so noon on Friday sits level with noon on Sunday. */
const minOf = hhmm => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };
const LATE = 120;                                   // "till late" is drawn two hours long
function span(s) {                                  // [start, end] in minutes from midnight; an end after midnight runs past 1440
  const a = minOf(s.start);
  let b = s.end ? minOf(s.end) : a + LATE;
  if (b < a) b += 1440;
  return [a, Math.max(b, a + (s.start === s.end ? 20 : 15))];   // a marker like "Bedrooms emptied" still gets room to be read
}
const realEnd = s => { const a = minOf(s.start); let b = s.end ? minOf(s.end) : a + LATE; if (b < a) b += 1440; return b; };
// A short item (a 5-minute break) is drawn taller than it lasts. If that would run into whatever starts when it ends,
// start the long blocks that begin inside it just below it, so the block before keeps its lines and nothing goes into lanes.
function fitShort(items) {
  for (const it of items) {
    if (it.b <= it.rb) continue;
    // Draw it from its real start; whatever starts inside that drawing begins below it (those are long blocks with room to spare).
    for (const o of items) if (o !== it && o.ra >= it.rb && o.ra < it.b && o.b - it.b >= 20) o.a = it.b;
  }
  return items;
}
// Overlapping sessions share the width: each cluster of overlaps is split into as many lanes as it needs.
function inLanes(items) {
  const out = []; let cluster = [], end = -1;
  const flush = () => { const n = Math.max(...cluster.map(x => x.lane + 1)); cluster.forEach(x => { x.lanes = n; }); out.push(...cluster); cluster = []; };
  for (const it of items) {
    if (cluster.length && it.ra >= end) { flush(); end = -1; }
    const used = new Set(cluster.filter(x => x.rb > it.ra).map(x => x.lane));
    let lane = 0; while (used.has(lane)) lane++;
    it.lane = lane; cluster.push(it); end = Math.max(end, it.rb);
  }
  if (cluster.length) flush();
  return out;
}
const hourLabels = (off, end) => { let out = ''; for (let m = off; m <= end; m += 60) out += `<span style="--t:${m}">${hm(`${String((m / 60) % 24).padStart(2, '0')}:00`)}</span>`; return out; };
function calBlock(it) {
  const s = it.s, d = it.b - it.a, narrow = it.lanes > 1, one = oneFor(s.id), p1 = one && byId(one.with), t = nowMs();
  const running = startOf(s) <= t && t < endOf(s) && s.start !== s.end, past = endOf(s) <= t;
  const size = d <= 20 ? 's' : d <= 40 && !narrow ? 'm' : 'l';
  const cls = ['cb', 'k-' + esc(s.kind), size, narrow && 'narrow', running && 'running', past && 'past', s.required && 'req', splitFit(s) && 'yours', notForMe(s) && 'notyours'].filter(Boolean).join(' ');
  const time = size === 's' ? hm(s.start) : s.start === s.end ? hm(s.start) : range(s.start, s.end);
  const topics = s.kind === 'sgd' ? topicsOf(s.id) : [], mine = topics.length && myPick(s.id);
  return `<a class="${cls}" href="#s/${esc(s.id)}" style="--t:${it.a};--d:${it.b - it.a};--lane:${it.lane};--lanes:${it.lanes}">
    <span class="cb-time">${running ? '<b class="cb-now">Now</b> ' : ''}${esc(time)}${s.required && size === 'l' ? ' <b class="cb-req">Everyone</b>' : ''}</span>
    <b class="cb-title">${esc(s.title)}</b>
    ${splitFit(s) ? '<span class="cb-you">Your group</span>' : ''}
    ${p1 ? `<span class="cb-one">With ${esc(p1.name)}${one.also && byId(one.also) ? ` and ${esc(byId(one.also).name)}` : ''}${one.spot ? `, ${esc(one.spot)}` : ''}</span>` : ''}
    ${topics.length ? `<span class="cb-one${mine ? '' : ' soft'}">${mine ? `You: ${esc(mine.title)}${mine.place ? `, ${esc(mine.place)}` : ''}` : `${topics.length} topics to choose from`}</span>` : ''}
    ${who(s).length ? `<span class="cb-who">${esc(list(who(s)))}</span>` : ''}
    ${s.place ? `<span class="cb-place">${esc(s.place)}</span>` : ''}</a>`;
}
function viewSchedule(arg) {
  const days = D.workshop.days, today = dayKeyOf(nowMs());
  const sel = days.find(d => d.key === arg) ? arg : (today || days[0].key);
  const per = days.map(day => {
    const items = inLanes(fitShort(sorted().filter(s => s.day === day.key).map(s => { const [a, b] = span(s); return { s, a, b, ra: minOf(s.start), rb: realEnd(s) }; })).sort((x, y) => x.ra - y.ra || y.rb - x.rb));
    return { day, items, off: items.length ? Math.floor(Math.min(...items.map(i => i.a)) / 60) * 60 : 0, end: items.length ? Math.ceil(Math.max(...items.map(i => i.b)) / 60) * 60 : 0 };
  });
  const filled = per.filter(x => x.items.length);
  const head = `<header class="page-head"><h1 class="big">Schedule</h1>${D.draft ? '<p class="draft">This is a draft. Times may still change.</p>' : ''}${filled.length ? '<p class="cal-hint">Tap any session for details.</p>' : ''}</header>`;
  if (!filled.length) return `${head}<p class="soft">The schedule isn’t up yet.</p>`;
  const allOff = Math.min(...filled.map(x => x.off)), allEnd = Math.max(...filled.map(x => x.end)), t = nowMs(), nowMin = minOf(clockOf(t).hhmm);
  const nowTag = `<span class="cal-nowlab" style="--t:${nowMin}">${esc(hm(clockOf(t).hhmm, false))}</span>`, nowIn = day => dayKeyOf(t) === day && nowMin >= allOff && nowMin <= allEnd;
  return `${head}
    <div class="day-tabs chips" role="tablist">${days.map(d => `<a class="chip" role="tab" href="#schedule/${esc(d.key)}" aria-selected="${d.key === sel}">${esc(d.name)}<span class="dd"> ${esc(shortDate(d.date))}</span></a>`).join('')}</div>
    <div class="cal" style="--allOff:${allOff};--allLen:${allEnd - allOff};--n:${days.length}">
      <div class="cal-ruler" aria-hidden="true">${hourLabels(allOff, allEnd)}${days.some(d => nowIn(d.key)) ? nowTag : ''}</div>
      ${per.map(({ day, items, off, end }, i) => `<section class="cal-day" data-day="${esc(day.key)}"${day.key === sel ? ' data-sel' : ''} style="--c:${i + 2};--off-m:${off};--len-m:${Math.max(60, end - off)}" aria-label="${esc(day.name)}">
        <h2 class="cal-h">${esc(day.name)} <span>${esc(shortDate(day.date))}</span></h2>
        <div class="cal-body"><div class="cal-hrs" aria-hidden="true">${hourLabels(off, end)}${nowIn(day.key) ? nowTag : ''}</div>
          <div class="cal-lanes">${nowIn(day.key) ? '<div class="cal-now" style="--t:' + nowMin + '" aria-label="Now"></div>' : ''}${items.length ? items.map(calBlock).join('') : '<p class="cal-empty">Nothing yet.</p>'}</div></div></section>`).join('')}
    </div>`;
}

/* ---------------- session and person sheets ---------------- */

function openSheet(html) {
  const d = $('#sheet'); $('#sheetIn').innerHTML = `<button class="x" type="button" aria-label="Close" data-close>×</button>${html}`;
  if (!d.open) { try { d.showModal(); } catch { d.setAttribute('open', ''); } }
  $('#sheetIn').scrollTop = 0;
}
function closeSheet() { const d = $('#sheet'); if (d && d.open) d.close(); }
function topicsBlock(s) {
  const items = topicsOf(s.id); if (!items.length) return '';
  const mine = myPick(s.id);
  return `<div class="topics"><h3 class="h-small">Topics</h3><ul>${items.map(t => {
    const host = byId(t.host), on = mine && mine.id === t.id;
    return `<li class="${on ? 'on' : ''}">${host ? face(host, 'm') : ''}<span class="tp"><b>${esc(t.title)}</b>
      <span class="soft">${esc(nameOf(t.host))}${t.place ? `, ${esc(t.place)}` : ''}${t.n ? `. ${t.n} going` : ''}</span></span>
      ${D.me ? `<button type="button" class="btn pick" data-pick="${esc(t.id)}" data-sess="${esc(s.id)}" aria-pressed="${!!on}">${on ? 'You’re going' : 'Join'}</button>` : ''}</li>`;
  }).join('')}</ul></div>`;
}
function splitNote(s, others) {
  const fit = splitFit(s), mine = others.find(x => splitFit(x));
  if (fit) return `<p class="hl">This is your group: last names ${esc(nameRange(s))}.</p>`;
  if (fit === false) return `<p class="hl">This one is for last names ${esc(nameRange(s))}.${mine ? ` You’re at <a href="#s/${esc(mine.id)}">${esc(mine.title)}</a>.` : ''}</p>`;
  return '';
}
// The career doc: everyone copies the template, then pastes their own copy's sharing link so organizers can open it.
const hasCareerDocs = () => D.sessions.some(s => /career doc/i.test(s.title) && live(s));
const careerTplBtn = () => { const tpl = (D.workshop.links || {}).careerDoc; return tpl ? ext(tpl.url, 'Open the career doc').replace('<a ', '<a class="btn solid" ') : ''; };
// The form attendees paste their link into. The session sheet and the reminder pop-up share it (and its submit handler).
function careerForm(id = 'careerUrl', note = true) {
  const mine = (D.me && D.me.careerDoc) || '';
  return `<form class="career-form" data-careerform><label for="${id}"><b>Your doc’s sharing link</b></label>
      <div><input id="${id}" name="url" type="url" inputmode="url" autocomplete="off" placeholder="https://docs.google.com/document/d/…" value="${esc(mine)}"><button type="submit" class="btn">${mine ? 'Update' : 'Save'}</button></div>
      <p class="soft">${note ? 'In your copy, click Share and set it to “Anyone with the link can comment,” then paste the link here. ' : ''}Only the organizers can see it.</p></form>`;
}
function careerBlock() {
  const tpl = careerTplBtn(), self = D.me && D.viewer.id && !qs.get('as');
  return `${tpl ? `<p class="sheet-actions">${tpl}</p><p class="soft">Make your own copy, then fill it in.</p>` : ''}
    ${self ? careerForm() : ''}`;
}

// The career doc reminder: a big pop-up for the people the organizers listed (settings.careerNag) until they save a link.
// Closing it hides it for this visit; it comes back the next time they open the portal.
const nagKey = () => 'ws_nag_' + D.workshop.id;
const nagDue = () => !DEMO_MODE && !qs.get('as') && !!(D.me && D.viewer.id && D.me.careerNag && !D.me.careerDoc);
function nagLater() { try { sessionStorage.setItem(nagKey(), '1'); } catch {} }
function nagSnoozed() { try { return sessionStorage.getItem(nagKey()) === '1'; } catch { return false; } }
function closeNag() { const d = $('#nag'); if (d && d.open) d.close(); }
function maybeNag() {
  const d = $('#nag'); if (!d) return;
  if (!nagDue()) { closeNag(); return; }
  if (d.open || nagSnoozed()) return;
  const tpl = careerTplBtn();
  $('#nagIn').innerHTML = `<button class="x" type="button" aria-label="Close" data-nag-close>×</button>
    <h2 class="sheet-title" id="nagTitle">Share your career doc</h2>
    <p class="nag-lede">The organizers don’t have your career doc yet. It takes a minute:</p>
    <ol class="nag-steps">
      <li>Open the career doc template and make your own copy (File → Make a copy).${tpl ? `<span class="nag-btn">${tpl}</span>` : ''}</li>
      <li>Fill it in.</li>
      <li>In your copy, click Share and set General access to “Anyone with the link can comment.”</li>
      <li>Copy the link and paste it below, then tap Save.</li>
    </ol>
    ${careerForm('nagUrl', false)}
    <p class="nag-msg" id="nagMsg" role="alert"></p>
    <p class="nag-later"><button class="btn" type="button" data-nag-close>Remind me later</button></p>`;
  try { d.showModal(); } catch { d.setAttribute('open', ''); }
  $('#nagIn').scrollTop = 0;
}
function openSession(id) {
  const s = sessById(id); if (!s) return;
  const one = oneFor(s.id), p1 = one && byId(one.with);
  const sp = (s.speakers || []).map(byId).filter(Boolean);
  const par = s.group ? sorted().filter(x => x.group === s.group && x.day === s.day && x.start === s.start && x.id !== s.id) : [];
  openSheet(`<p class="sheet-when">${esc(dayInfo(s.day).name)}, ${range(s.start, s.end)}</p>
    <h2 class="sheet-title">${esc(s.title)}</h2>
    ${s.place ? `<p class="sheet-place">${esc(s.place)}</p>` : ''}
    ${splitNote(s, par)}
    ${s.required ? '<p>Everyone should come to this one.</p>' : ''}
    ${s.text ? `<p class="sheet-text">${richText(s.text)}</p>` : ''}
    ${/career doc/i.test(s.title) ? careerBlock() : ''}
    ${p1 ? `<div class="sheet-one"><h3 class="h-small">Your 1:1</h3><a class="person-row" href="#people/${esc(p1.id)}">${face(p1, 'l')}<span><b>${esc(p1.name)}</b>
      ${p1.org ? `<br><span class="soft">${esc(p1.org)}</span>` : ''}<br>${esc(one.spot ? `Meet at ${one.spot}` : 'Pick a spot together')}
      ${p1.ask ? `<br><span class="soft">Ask about: ${esc(p1.ask)}</span>` : ''}</span></a></div>` : ''}
    ${s.kind === 'ones' && !p1 ? '<p class="soft">Your partner shows up here once the pairings are made.</p>' : ''}
    ${s.kind === 'ones' ? oneRoundNote(s, !!p1) : ''}
    ${s.kind === 'sgd' ? topicsBlock(s) : ''}
    ${sp.length ? `<div class="sheet-people">${sp.map(p => `<a class="person-row" href="#people/${esc(p.id)}">${face(p, 'l')}<span><b>${esc(p.name)}</b>${p.org ? `<br><span class="soft">${esc(p.org)}</span>` : ''}${p.bio ? `<br><span class="bio">${esc(p.bio)}</span>` : ''}</span></a>`).join('')}</div>` : ''}
    ${par.length ? `<p class="soft">At the same time: ${list(par.map(x => `<a href="#s/${esc(x.id)}">${esc(x.title)}</a>${x.place ? ` in the ${esc(x.place.replace(/^the /i, ''))}` : ''}`))}.</p>` : ''}
    <p class="sheet-actions"><a class="btn" href="${icsHref(s)}" download="${esc(s.title.replace(/[^\w]+/g, '-'))}.ics">Add to calendar</a></p>`);
}
// 1:1 requests: open until 30 minutes before each round. Whoever is requested isn't told; only organizers see them.
const oneCutoff = s => startOf(s) - 30 * 60000;
const nextOneRound = () => sorted().find(s => s.kind === 'ones' && live(s) && oneCutoff(s) > nowMs());
const canRequestOnes = () => !!(D.me && D.viewer.id && (byId(D.viewer.id) || {}).one);
const myOneReqs = () => (D.me && D.me.oneReqs) || [];
function cutoffLabel(s) {
  const c = clockOf(oneCutoff(s)), today = dayKeyOf(nowMs()) === s.day;
  return `${today ? '' : dayInfo(s.day).name + ' at '}${hm(c.hhmm)}`;
}
function oneRoundNote(s, paired) {
  if (!canRequestOnes() || !live(s) || oneCutoff(s) <= nowMs()) return '';
  const names = myOneReqs().map(byId).filter(Boolean).map(p => first(p.name));
  return `<p class="soft">Want to meet someone in particular? Open <a href="#people">their page</a> and request a 1:1 by ${esc(cutoffLabel(s))}.${paired ? ' This pairing may change until then.' : ''}${names.length ? ` You’ve requested ${esc(list(names))}.` : ''}</p>`;
}
function oneRequestBlock(p) {
  const on = myOneReqs().includes(p.id), next = nextOneRound();
  if (!canRequestOnes() || !p.one || p.id === D.viewer.id || !(next || on)) return '';
  return `<p class="sheet-actions"><button type="button" class="btn pick" data-onereq="${esc(p.id)}" aria-pressed="${on}">${on ? '1:1 requested' : 'Request a 1:1'}</button></p>
    <p class="soft">${on ? 'Tap to cancel. ' : ''}${next ? `We’ll try to pair you in the next round you can both make. Requests for the next round close ${next.day === dayKeyOf(nowMs()) ? 'at ' : ''}${esc(cutoffLabel(next))}. ` : ''}Only the organizers see this.</p>`;
}
async function toggleOneRequest(id, btn) {
  const on = !myOneReqs().includes(id), done = reqs => { D.me.oneReqs = reqs; openPerson(id); };
  if (DEMO_MODE) return done(on ? [...myOneReqs(), id] : myOneReqs().filter(x => x !== id));
  btn.disabled = true;
  try {
    const r = await fetch('/api/one-request', { method: 'POST', headers: { 'content-type': 'application/json' }, credentials: 'same-origin', body: JSON.stringify({ target: id, on, w: D.workshop.id }) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) { btn.disabled = false; return toast(d.error || 'That didn’t save. Try again when you have signal.'); }
    done(d.reqs);
    if (!qs.get('as')) store.set('ws_cache', { at: Date.now(), data: D });
  } catch { btn.disabled = false; toast('That didn’t save. Try again when you have signal.'); }
}
function openPerson(id) {
  const p = byId(id); if (!p) return;
  const talks = D.sessions.filter(s => (s.speakers || []).includes(p.id) && live(s));
  const ones = ((D.me && D.me.ones) || []).filter(o => o.with === p.id || o.also === p.id).map(o => sessById(o.session)).filter(Boolean);
  const mate = D.me && D.me.room && (D.me.room.mates || []).includes(p.id);
  openSheet(`<div class="person-head">${face(p, 'xl')}<div><h2 class="sheet-title">${esc(p.name)}</h2>
      ${[p.pron, p.org].filter(Boolean).length ? `<p class="soft">${esc([p.pron, p.org].filter(Boolean).join(', '))}</p>` : ''}${roleLabel(p) ? `<p class="pc-role">${esc(roleLabel(p))}</p>` : ''}</div></div>
    ${p.bio ? `<p class="sheet-text person-bio">${esc(p.bio)}</p>` : ''}
    ${ones.length ? `<p class="hl">Your 1:1 with ${esc(first(p.name))}: ${esc(list(ones.map(s => `${dayInfo(s.day).name} at ${hm(s.start)}`)))}</p>` : ''}
    ${mate ? `<p class="hl">${esc(first(p.name))} is in your room.</p>` : ''}
    ${ones.length ? '' : oneRequestBlock(p)}
    ${p.note ? `<p class="soft">${esc(p.note)}</p>` : ''}
    <dl class="qa">
      ${p.ask ? `<dt>Ask me about</dt><dd>${esc(p.ask)}</dd>` : ''}
      ${p.help ? `<dt>How I can help</dt><dd>${esc(p.help)}</dd>` : ''}
      ${p.needs ? `<dt>How you can help me</dt><dd>${esc(p.needs)}</dd>` : ''}
      ${p.contact ? `<dt>Reach me</dt><dd>${linkify(p.contact)}</dd>` : ''}
      ${p.phone ? `<dt>Phone</dt><dd><a href="tel:${esc(p.phone.replace(/[^\d+]/g, ''))}">${esc(p.phone)}</a></dd>` : ''}
    </dl>
    ${talks.length ? `<h3 class="h-small">Speaking</h3><ol class="rows">${talks.map(row).join('')}</ol>` : ''}`);
}

/* ---------------- people ---------------- */

let pFilter = 'all', pQuery = '';
function peopleList() {
  const q = pQuery.trim().toLowerCase(), order = { speaker: 0, organizer: 1, participant: 2 };
  return D.people.filter(p => {
    if (pFilter === 'speakers' && p.role !== 'speaker') return false;
    if (pFilter === 'organizers' && p.role !== 'organizer') return false;
    if (pFilter === 'harvard' && !/harvard/i.test(p.org || '')) return false;
    if (pFilter === 'mit' && !/\bmit\b/i.test(p.org || '')) return false;
    if (pFilter === 'other' && (/harvard|\bmit\b/i.test(p.org || '') || p.role !== 'participant')) return false;
    return !q || [p.name, p.org, p.ask, p.bio, p.help].some(x => String(x || '').toLowerCase().includes(q));
  }).sort((a, b) => (order[a.role] - order[b.role]) || a.name.localeCompare(b.name));
}
function viewPeople() {
  const F = [['all', 'Everyone'], ['speakers', 'Speakers'], ['organizers', 'Organizers'], ['harvard', 'Harvard'], ['mit', 'MIT'], ['other', 'Other schools']];
  return `<header class="page-head"><h1 class="big">People</h1><p class="lede">${D.people.length} people are coming.</p></header>
    <div class="people-tools"><input class="search" id="pq" type="search" placeholder="Search by name, school or topic" value="${esc(pQuery)}" autocomplete="off" aria-label="Search people">
      <div class="chips" role="group" aria-label="Show">${F.map(([k, l]) => `<button type="button" class="chip" data-pf="${k}" aria-pressed="${pFilter === k}">${l}</button>`).join('')}</div></div>
    <ul class="people" id="plist">${peopleCards()}</ul>
    <p class="quiz-link"><a class="btn" href="#people" data-quiz>Quiz yourself on names</a></p>`;
}
function peopleCards() {
  const items = peopleList();
  if (!items.length) return `<li class="empty">Nobody matches “${esc(pQuery)}”.</li>`;
  return items.map(p => `<li class="pc"><a href="#people/${esc(p.id)}">${face(p, 'l')}<span class="pc-name">${esc(p.name)}</span>${p.org ? `<span class="pc-org">${esc(p.org)}</span>` : ''}${roleLabel(p) ? `<span class="pc-role">${esc(roleLabel(p))}</span>` : ''}${p.bio ? `<span class="pc-bio">${esc(p.bio)}</span>` : ''}</a></li>`).join('');
}
// A face and four names. The score stays in this browser.
function quiz() {
  const pool = D.people.filter(p => p.photo);
  if (pool.length < 4) { toast('Not enough photos yet. Try again once people have filled in the registration form.'); return; }
  const ans = pool[Math.floor(Math.random() * pool.length)];
  const opts = [ans, ...pool.filter(p => p !== ans).sort(() => Math.random() - .5).slice(0, 3)].sort(() => Math.random() - .5);
  const sc = store.get('ws_quiz', { r: 0, n: 0 });
  openSheet(`<h2 class="sheet-title">Who is this?</h2>${sc.n ? `<p class="soft">${sc.r} of ${sc.n} right so far</p>` : ''}<div class="quiz-face">${face(ans, 'xxl')}</div>
    <div class="quiz-opts">${opts.map(o => `<button type="button" class="btn" data-qa="${esc(o.id)}" data-qr="${esc(ans.id)}">${esc(o.name)}</button>`).join('')}</div>`);
}

/* ---------------- info ---------------- */

function viewInfo() {
  const w = D.workshop, stop = myStop(), L = w.links || {}, me = D.me || {};
  const ch = ((D.ch && D.ch.ids) || []).map(byId).filter(Boolean);
  const done = store.get('ws_pack', {}), e = D.info.emergency;
  const toc = [['bus', 'Getting there'], ['room', 'Your room'], ['packing', 'Packing list'], ['health', 'Community health'], ['house', 'The house'], ...(hasCareerDocs() ? [['career', 'Career doc']] : []), ['after', 'After']];
  const tel = n => esc(String(n).replace(/[^\d+]/g, ''));
  return `<header class="page-head"><h1 class="big">Info</h1><nav class="toc chips">${toc.map(([k, l]) => `<a class="chip" href="#info/${k}">${l}</a>`).join('')}</nav></header>
  <section class="info-sec strip" id="sec-bus"><h2 class="h-sec">Getting there</h2>
    <p>The buses leave at ${hm(w.bus.out)} on ${esc(dayInfo(w.days[0].key).name)}, one from each campus. Please arrive 15 minutes early!</p>
    <ul class="stops">${w.bus.stops.map(st => `<li><b>${esc(st.name)}:</b> ${ext(st.mapUrl, esc(st.place))}${stop && stop.key === st.key ? ' <span class="yours">(your stop)</span>' : ''}</li>`).join('')}</ul>
    <p>You get to ${esc(w.venue.name)} around ${hm(w.bus.arrive)}. On ${esc(dayInfo(w.days[2].key).name)} the buses leave at ${hm(w.bus.back)} and get back to Cambridge around ${hm(w.bus.backArrive)}.</p>
    <p class="soft">Driving yourself? The address is ${ext(w.venue.mapUrl, esc(w.venue.address))}. Tell an organizer so nobody waits for you.</p></section>
  <section class="info-sec strip" id="sec-room"><h2 class="h-sec">Your room</h2>
    ${me.room ? `<p class="big-fact">${esc(me.room.name)}</p>${me.room.note ? `<p>${esc(me.room.note)}</p>` : ''}
      ${(me.room.mates || []).length ? `<p>You’re sharing with:</p><ul class="mates">${me.room.mates.map(byId).filter(Boolean).map(p => `<li><a href="#people/${esc(p.id)}">${face(p, 'm')}<span>${esc(p.name)}</span></a></li>`).join('')}</ul>` : '<p>You have this room to yourself.</p>'}`
      : '<p>Rooms go up here a few days before the weekend.</p>'}
    ${me.diet ? `<p class="soft">Food on file for you: ${esc(me.diet)}. If that’s wrong, tell an organizer.</p>` : ''}</section>
  <section class="info-sec strip" id="sec-packing"><h2 class="h-sec">Packing list</h2>
    <ul class="pack">${(D.info.packing || []).map((it, i) => `<li><label><input type="checkbox" data-pack="${i}" ${done[i] ? 'checked' : ''}><span>${esc(it.t)}${it.n ? ` <span class="soft">(${esc(it.n.charAt(0).toLowerCase() + it.n.slice(1))})</span>` : ''}</span></label></li>`).join('')}</ul></section>
  <section class="info-sec strip" id="sec-health"><h2 class="h-sec">Community health</h2>
    ${D.ch && D.ch.blurb ? `<p>${esc(D.ch.blurb)}</p>` : ''}
    ${ch.length ? `<ul class="ch">${ch.map(p => `<li><a href="#people/${esc(p.id)}">${face(p, 'l')}</a><span><b>${esc(p.name)}</b>${p.phone ? `<br><a href="tel:${tel(p.phone)}">${esc(p.phone)}</a> or <a href="sms:${tel(p.phone)}">text</a>` : ''}</span></li>`).join('')}</ul>` : ''}
    <details class="report"><summary>Send a note without your name</summary>
      <form id="reportForm"><textarea name="text" rows="4" required aria-label="Your note" placeholder="Something that happened, or something that would make the weekend better"></textarea>
      <input name="reach" aria-label="How to reach you (optional)" placeholder="How to reach you, if you want a reply (optional)"><button type="submit" class="btn solid">Send</button></form></details>
    ${L.conduct ? `<p>${ext(L.conduct.url, 'Code of conduct')}</p>` : ''}
    ${e ? `<p class="soft">In an emergency, call 911. The nearest hospital is ${esc(e.hospital)}, ${ext(e.mapUrl, esc(e.address))}, ${esc(e.phone)}.</p>` : ''}</section>
  <section class="info-sec strip" id="sec-house"><h2 class="h-sec">The house</h2>
    <ul class="house">
      ${w.venue.wifi ? `<li>Wi-Fi: ${esc(w.venue.wifi.name)}${w.venue.wifi.pass ? `, password ${esc(w.venue.wifi.pass)}` : ''}</li>` : ''}
      <li>${ext(w.venue.mapUrl, esc(w.venue.address))}</li>
      ${(D.info.house || []).map(t => `<li>${esc(t)}</li>`).join('')}
      ${L.chat ? `<li>${ext(L.chat.url, esc(L.chat.label))}</li>` : ''}</ul></section>
  ${hasCareerDocs() ? `<section class="info-sec strip" id="sec-career"><h2 class="h-sec">Career doc</h2>${careerBlock()}</section>` : ''}
  ${['feedback', 'reimburse', 'careers', 'careerDoc', 'photos'].some(k => L[k]) ? `<section class="info-sec strip" id="sec-after"><h2 class="h-sec">After the weekend</h2><ul class="links">
    ${['feedback', 'reimburse', 'careers', 'careerDoc', 'photos'].filter(k => L[k]).map(k => `<li>${ext(L[k].url, esc(L[k].label))}${k === 'reimburse' ? ' <span class="soft">(within 30 days)</span>' : ''}</li>`).join('')}</ul></section>` : ''}`;
}

/* ---------------- me ---------------- */

function viewMe() {
  const p = D.viewer && byId(D.viewer.id), me = D.me || {}, stop = myStop(), items = myItems();
  const lines = [
    `<li><b>Bus:</b> ${stop ? `${esc(stop.name)}, ${esc(dayInfo(D.workshop.days[0].key).name)} at ${hm(D.workshop.bus.out)}` : 'not on file yet'}</li>`,
    `<li><b>Room:</b> ${me.room ? `<a href="#info/room">${esc(me.room.name)}</a>` : 'not posted yet'}</li>`,
    me.diet ? `<li><b>Food:</b> ${esc(me.diet)}</li>` : '',
  ].join('');
  return `<header class="page-head person-head">${p ? face(p, 'xl') : ''}<div><h1 class="big">${esc(p ? p.name : 'Organizer view')}</h1>
    <p class="soft">${esc(D.workshop.label)}, ${esc(D.workshop.dates)}</p></div></header>
  ${p ? `<section class="strip"><ul class="house-lines">${lines}</ul></section>` : ''}
  <section class="me-sec"><h2 class="h-sec">Your weekend</h2>${items.length ? `<ol class="rows">${items.map(i => row(i.s)).join('')}</ol>` : '<p class="soft">Your 1:1s and talks show up here once they’re set.</p>'}</section>
  ${D.icsUrl || DEMO_MODE ? `<section class="me-sec"><h2 class="h-sec">In your calendar</h2>
    <p>Subscribing keeps the weekend up to date in your calendar, 1:1s included.</p>
    <p>${D.icsUrl ? `<a class="btn" href="${esc(D.icsUrl.replace(/^\//, 'webcal://' + location.host + '/'))}">Subscribe</a> <span class="soft">or</span> <a href="${esc(D.icsUrl)}">download a copy</a>` : '<a class="btn" href="#me">Subscribe</a>'}</p></section>` : ''}
  <section class="me-sec"><p class="soft">On a phone, add this page to your home screen. It keeps working without signal at the house.</p></section>
  ${(D.mine || []).length > 1 ? `<section class="me-sec"><h2 class="h-sec">Your weekends</h2><p>${D.mine.map(m => m.id === D.workshop.id ? `<b>${esc(m.label)}, ${esc(m.dates)}</b>` : `<a href="?w=${esc(m.id)}#now">${esc(m.label)}, ${esc(m.dates)}</a>`).join('<br>')}</p></section>` : ''}
  ${D.viewer && D.viewer.admin ? `<section class="me-sec"><p><a class="btn" href="/admin">Organizer tools</a></p></section>` : ''}
  ${DEMO_MODE ? '' : `<section class="me-sec"><p>${p ? `Not ${esc(first(p.name))}? ` : ''}<a href="/signout" data-signout>Sign out</a></p></section>`}`;
}

/* ---------------- one session to a calendar file ---------------- */

function icsHref(s) {
  const fmt = ms => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const one = oneFor(s.id), title = one && one.with ? `1:1 with ${nameOf(one.with)}` : s.title;
  const body = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//AIST MAIA//Workshop//EN', 'BEGIN:VEVENT', `UID:${s.id}@workshop.aist.now`,
    `DTSTAMP:${fmt(Date.now())}`, `DTSTART:${fmt(startOf(s))}`, `DTEND:${fmt(Math.max(endOf(s), startOf(s) + 15 * 60000))}`,
    `SUMMARY:${title.replace(/[,;]/g, '\\$&')}`, `LOCATION:${(one && one.spot || s.place || D.workshop.venue.name).replace(/[,;]/g, '\\$&')}`,
    'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
  return 'data:text/calendar;charset=utf-8,' + encodeURIComponent(body);
}

/* ---------------- events ---------------- */

let scrolledFor = '';
function afterDraw(view) {
  if (view === 'info') { const sec = route().arg; if (sec) { const el = document.getElementById('sec-' + sec); if (el) el.scrollIntoView({ block: 'start' }); } }
  if (view === 'people') { const inp = $('#pq'); if (inp) inp.addEventListener('input', () => { pQuery = inp.value; $('#plist').innerHTML = peopleCards(); }); }
  // Open the schedule at the red now-line, once per visit: the 30-second refresh must not pull you back while you scroll.
  if (view !== 'schedule') scrolledFor = '';
  else if (!FROZEN && scrolledFor !== route().raw) { scrolledFor = route().raw; const n = $('.cal-now'); if (n && n.offsetParent) n.scrollIntoView({ block: 'center' }); }
}
document.addEventListener('click', async e => {
  const out = e.target.closest('[data-signout]');
  if (out) {   // a shared laptop shouldn't keep the last person's offline copy, packing ticks or photos
    e.preventDefault();
    for (const k of ['ws_cache', 'ws_pack', 'ws_quiz']) try { localStorage.removeItem(k); } catch {}
    try { await Promise.all((await caches.keys()).map(k => caches.delete(k))); } catch {}
    location.href = '/signout'; return;
  }
  const t = e.target.closest('[data-pf],[data-close],[data-quiz],[data-qa],[data-pick],[data-onereq]');
  if (!t) return;
  if (t.dataset.pick) pickTopic(t.dataset.sess, t.dataset.pick);
  if (t.dataset.onereq) toggleOneRequest(t.dataset.onereq, t);
  else if (t.dataset.pf) { pFilter = t.dataset.pf; $$('[data-pf]').forEach(b => b.setAttribute('aria-pressed', b === t)); $('#plist').innerHTML = peopleCards(); }
  else if (t.hasAttribute('data-close')) closeSheet();
  else if (t.hasAttribute('data-quiz')) { e.preventDefault(); quiz(); }
  else if (t.dataset.qa) {
    const ok = t.dataset.qa === t.dataset.qr, sc = store.get('ws_quiz', { r: 0, n: 0 });
    store.set('ws_quiz', { r: sc.r + (ok ? 1 : 0), n: sc.n + 1 });
    $$('[data-qa]').forEach(b => { b.disabled = true; if (b.dataset.qa === b.dataset.qr) b.classList.add('right'); });
    if (!ok) t.classList.add('wrong');
    setTimeout(quiz, ok ? 650 : 1400);
  }
});
document.addEventListener('change', e => {
  const t = e.target;
  if (t.dataset && t.dataset.pack != null) { const d = store.get('ws_pack', {}); d[t.dataset.pack] = t.checked; store.set('ws_pack', d); }
});
document.addEventListener('submit', async e => {
  if (e.target.matches('[data-careerform]')) {
    e.preventDefault();
    const f = e.target, btn = f.querySelector('button'), url = f.url.value.trim();
    // The toast sits under an open pop-up, so a problem saving from the pop-up is also written inside it.
    const fail = msg => { toast(msg); if (f.closest('#nag')) $('#nagMsg').textContent = msg; };
    if (DEMO_MODE) return toast('Saved. (This is the demo, so it went nowhere.)');
    btn.disabled = true; if (f.closest('#nag')) $('#nagMsg').textContent = '';
    try {
      const r = await fetch('/api/career-doc', { method: 'POST', headers: { 'content-type': 'application/json' }, credentials: 'same-origin', body: JSON.stringify({ url, w: D.workshop.id }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) return fail(d.error || 'That didn’t save. Try again when you have signal.');
      D.me.careerDoc = url; btn.textContent = url ? 'Update' : 'Save';
      if (!qs.get('as')) store.set('ws_cache', { at: Date.now(), data: D });
      if (url) closeNag();   // shared: the reminder is done, here and (since the server knows) on every device
      toast(url ? 'Saved. The organizers can see your doc now.' : 'Removed.');
    } catch { fail('That didn’t save. Try again when you have signal.'); } finally { btn.disabled = false; }
    return;
  }
  if (e.target.id !== 'reportForm') return;
  e.preventDefault();
  const f = e.target, btn = f.querySelector('button');
  if (DEMO_MODE) { f.innerHTML = '<p>Sent. (This is the demo, so it went nowhere.)</p>'; return; }
  btn.disabled = true;
  try {
    const r = await fetch('/api/report', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: f.text.value, reach: f.reach.value }) });
    if (!r.ok) throw new Error();
    f.innerHTML = '<p>Sent. It reached the organizers without your name on it.</p>';
  } catch { btn.disabled = false; toast('That didn’t send. Try again, or find one of the community health people.'); }
});
window.addEventListener('hashchange', render);
document.addEventListener('touchstart', () => {}, { passive: true });   // iOS Safari only applies :active with a touch listener on the page

async function pickTopic(sid, tid) {
  const cur = ((D.me && D.me.picks) || {})[sid], next = cur === tid ? null : tid;
  const bump = (id, d) => { const t = topicsOf(sid).find(x => x.id === id); if (t) t.n = Math.max(0, (t.n || 0) + d); };
  if (cur) bump(cur, -1); if (next) bump(next, 1);
  D.me.picks = { ...(D.me.picks || {}), [sid]: next || undefined };
  openSession(sid); draw(lastView, route().arg);
  if (DEMO_MODE) return;
  try {
    const r = await fetch('/api/pick', { method: 'POST', headers: { 'content-type': 'application/json' }, credentials: 'same-origin', body: JSON.stringify({ session: sid, topic: next, w: D.workshop.id }) });
    if (!r.ok) throw new Error();
    if (!qs.get('as')) store.set('ws_cache', { at: Date.now(), data: D });
  } catch { toast('That didn’t save. Try again when you have signal.'); }
}
function toast(msg) { const t = $('#toast'); if (!t) return; t.textContent = msg; t.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), 3600); }
function statusLine() {
  const el = $('#statusLine'); if (!el) return;
  const at = new Intl.DateTimeFormat('en-US', { timeZone: tz(), hour: 'numeric', minute: '2-digit' }).format(new Date(lastFetch)).replace(' AM', ' am').replace(' PM', ' pm');
  el.hidden = !offline; el.textContent = offline ? `No connection. This is the schedule as of ${at}.` : '';
}

/* ---------------- boot ---------------- */

async function loadLive() {
  const pass = new URLSearchParams(); for (const k of ['w', 'as']) if (qs.get(k)) pass.set(k, qs.get(k));
  const r = await fetch('/api/bootstrap' + (pass.toString() ? '?' + pass : ''), { credentials: 'same-origin', cache: 'no-store' });
  if (r.status === 401) return 'signin';
  if (!r.ok) throw new Error('bootstrap ' + r.status);
  const data = await r.json();
  if (data.serverNow) skew = data.serverNow - Date.now();
  lastFetch = Date.now(); offline = false;
  if (!qs.get('as')) store.set('ws_cache', { at: lastFetch, data });   // an organizer looking at someone's page isn't that someone
  return data;
}
async function boot() {
  if (DEMO_MODE) {
    D = (await import('./demo.js')).DEMO;
  } else {
    try {
      const d = await loadLive();
      if (d === 'signin') { location.replace('/signin'); return; }
      D = d;
    } catch {
      const c = store.get('ws_cache'); if (!c) { $('#app').innerHTML = '<p class="boot-err">Can’t reach the workshop site. Check your connection and reload.</p>'; return; }
      D = c.data; lastFetch = c.at; offline = true;
    }
  }
  shell(); render(); maybeNag();
  setInterval(() => { if (!FROZEN && document.visibilityState === 'visible' && ['now', 'schedule'].includes(lastView) && !$('#sheet').open) draw(lastView, route().arg); }, 30000);
  if (!DEMO_MODE) {
    setInterval(poll, 60000);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') poll(); });
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
  }
}
async function poll() {
  if (document.visibilityState !== 'visible') return;
  try {
    const r = await fetch('/api/v', { cache: 'no-store', credentials: 'same-origin' });
    if (!r.ok) throw new Error();
    const { v } = await r.json(); offline = false;
    if (v !== D.v) {
      const d = await loadLive(); if (d === 'signin') return;
      const hadAnn = (D.announcements || []).length, oldSched = JSON.stringify([D.sessions, D.me && D.me.ones, D.me && D.me.room]);
      D = d; if (!$('#sheet').open) render(); else statusLine();
      maybeNag();
      if ((d.announcements || []).length > hadAnn) toast('New announcement');
      else if (JSON.stringify([d.sessions, d.me && d.me.ones, d.me && d.me.room]) !== oldSched) toast('The schedule changed');
    } else statusLine();
  } catch { offline = true; statusLine(); }
}
boot();
