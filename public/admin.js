// Organizer tools. Every change is a list of ops POSTed to /api/admin/apply (src/ops.js), so the change log
// records each one and any of them can be undone.

import { makeScore, pairKey, pairUp, placeOdd } from '/pairing.js';

const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const qs = new URLSearchParams(location.search);
const weekend = x => /^W\d+$/.test(x || '') ? x : null;
const A = { w: weekend(qs.get('w')) || weekend(localStorage.getItem('adm_w')) || 'W1', tab: location.hash.slice(1) || 'ready', data: null, sel: null, reports: [], log: [] };
const EVENT_NAME = (window.EVENT && window.EVENT.name) || 'Retreat';
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
  del(k) { try { localStorage.removeItem(k); } catch {} },
};
const TABS = [['ready', 'Readiness'], ['schedule', 'Schedule'], ['ones', '1:1s'], ['rooms', 'Rooms'], ['people', 'People'], ['announce', 'Announce'], ['settings', 'Settings'], ['notes', 'Notes'], ['feedback', 'Feedback'], ['log', 'Changes']];
const KINDS = [['talk', 'Talk'], ['plenary', 'Everyone (opening, closing)'], ['sgd', 'Small groups'], ['ones', '1:1 round'], ['meal', 'Meal'], ['break', 'Break'], ['free', 'Free time'], ['travel', 'Travel'], ['house', 'House (rooms, bags)']];
const DAYN = { fri: 'Friday', sat: 'Saturday', sun: 'Sunday' };

const hm = t => { if (!t) return 'late'; const [h, m] = t.split(':').map(Number); return `${((h + 11) % 12) + 1}${m ? ':' + String(m).padStart(2, '0') : ''} ${h < 12 ? 'am' : 'pm'}`; };
const busName = k => k === 'none' ? 'Not riding' : ((((A.data.st.settings.bus || {}).stops) || []).find(s => s.key === k) || {}).name || '';
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dayDate = iso => { const [, m, d] = String(iso).split('-').map(Number); return m ? `${MON[m - 1]} ${d}` : ''; };
const P = () => A.data.people;
const over = id => (A.data.st.people || {})[id] || {};
const nm = id => (P().find(p => p.id === id) || { name: id }).name;
const roleOf = p => over(p.id).role || p.role, orgOf = p => over(p.id).org || p.org || '';
// The group someone counts as for mixing schools: their affiliation without the year or degree (src/ops.js has the same rule).
const school = p => String(orgOf(p)).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z\s]/g, ' ')
  .replace(/\b(freshman|sophomore|junior|senior|first year|second year|third year|fourth year|undergrad\w*|grad\w* student|phd|masters?|student|alum\w*|class of \d+|\d{2,4})\b/g, '').replace(/\s+/g, ' ').trim() || 'other';
function flash(msg, err) {
  const f = document.createElement('div'); f.className = 'flash' + (err ? ' err' : ''); f.textContent = msg;
  const bar = document.querySelector('.o-save'); if (bar) f.style.bottom = (bar.offsetHeight + 12) + 'px';   // keep clear of the Save bar
  document.body.append(f); setTimeout(() => f.remove(), err ? 6000 : Math.min(7000, 2600 + msg.length * 25));
}

async function api(path, body) {
  const r = await fetch(path, body ? { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify(body) } : { headers: { accept: 'application/json' } });
  if (r.status === 401) { location.href = '/admin'; throw new Error('signed out'); }
  const j = await r.json().catch(() => ({ ok: false, error: 'bad response' }));
  if (!j.ok) throw new Error(j.error || 'failed');
  return j;
}
async function load() { A.data = await api('/api/admin/state?w=' + A.w); syncOnes(); stale(false); }

// Another organizer (or the sync) changed something. Redraw quietly if you're not in the middle of an edit; otherwise say so.
const dirty = () => [...document.querySelectorAll('#pane input:not([type=search]):not(#ospot), #pane textarea, #pane select')].some(el =>
  el.type === 'checkbox' ? el.checked !== el.defaultChecked : el.tagName === 'SELECT' ? [...el.options].some(o => o.selected !== o.defaultSelected) : el.value !== el.defaultValue);
const view = d => JSON.stringify([d.st, d.people]);
async function poll() {
  if (document.visibilityState !== 'visible' || !A.data) return;
  try {
    const r = await fetch('/api/v', { cache: 'no-store' }); if (!r.ok) return;
    const { v } = await r.json(); if (v === A.data.v) return;
    const next = await api('/api/admin/state?w=' + A.w);
    if (view(next) === view(A.data)) { A.data.v = next.v; return; }
    if (O.pick) return;   // try again on the next poll, once the picker is closed
    if (A.sel || dirty()) { stale(true); return; }
    const y = scrollY; A.data = next; syncOnes(); render(); scrollTo(0, y);
  } catch {}
}
function stale(on) {
  const el = document.getElementById('stale');
  if (!on) { if (el) el.remove(); return; }
  if (el) return;
  const bar = document.createElement('div'); bar.id = 'stale'; bar.className = 'flash stale';
  bar.innerHTML = `Someone else just made a change. Finish what you’re doing, then <button class="linkish" data-act="reload">load their changes</button>.`;
  document.body.append(bar);
}
async function apply(ops, okMsg) {
  try {
    const r = await api('/api/admin/apply', { w: A.w, ops });
    await load(); render(); flash(okMsg || r.changes.join('; '));
    return true;
  } catch (e) { flash(e.message, true); return false; }
}

function shell() {
  const ws = A.data.weekends || WEEKENDS.map(id => ({ id, short: '' }));
  document.title = `Organizers · ${EVENT_NAME}`;
  $('#app').innerHTML = `<header class="adm-top"><h1>${esc(EVENT_NAME)} organizers</h1>
      ${ws.length > 1 ? `<nav class="ws chips" aria-label="Weekend">${ws.map(x => `<button class="chip" data-w="${x.id}" aria-pressed="${x.id === A.w}"><b>${x.id}</b>${x.short ? ` ${esc(x.short)}` : ''}</button>`).join('')}</nav>` : ''}
      <div class="adm-tools">${A.data.me ? `<span class="who">Signed in as <b>${esc(A.data.me)}</b></span>` : ''}
        <a href="/?w=${A.w}" target="_blank" rel="noopener">Attendee view</a><a href="/signout" data-signout>Sign out</a></div></header>
    <nav class="adm-tabs">${TABS.map(([k, l]) => `<button data-tab="${k}" aria-pressed="${k === A.tab}">${l}${k === 'notes' && A.reports.some(r => !r.read) ? ` <span class="n">${A.reports.filter(r => !r.read).length}</span>` : ''}${k === 'ones' && onesDirty() ? ' <span class="n" title="Not saved">not saved</span>' : ''}</button>`).join('')}</nav>
    <main id="pane"></main>`;
}
function render() {
  shell();
  $('#pane').innerHTML = (({ ready, schedule, ones, rooms, people, announce, settings, notes, feedback, log })[A.tab] || ready)();
  if (A.tab === 'schedule' && A.sel) { const el = $('#editor'); if (el) el.scrollIntoView({ block: 'nearest' }); }
  if (A.tab === 'ones') afterOnes();
}

/* ---------------- readiness ---------------- */

const LINKLABEL = { register: 'Registration form link', chat: 'Group chat link', reimburse: 'Reimbursement form link', photos: 'Photo album link' };
function ready() {
  const st = A.data.st, s = st.settings, ppl = P().filter(p => !over(p.id).hidden);
  const talks = st.sessions.filter(x => x.kind === 'talk' && x.status !== 'cancelled');
  const tba = talks.filter(x => !(x.speakers || []).length || /^talk$/i.test(x.title.trim()));
  const reg = ppl.filter(p => p._registered).length, sleepers = ppl.filter(p => roleOf(p) !== 'speaker'), roomed = sleepers.filter(p => roomOf(p)).length;
  const rounds = st.sessions.filter(x => x.kind === 'ones'), paired = rounds.filter(r => st.ones.some(o => o.session === r.id)).length;
  const sgd = st.sessions.filter(x => x.kind === 'sgd'), topics = sgd.filter(r => ((st.sgd || {})[r.id] || []).length).length;
  const photos = ppl.filter(p => p.photo).length, bus = ppl.filter(p => over(p.id).bus || p._bus).length, stops = ((s.bus || {}).stops || []).length;
  const up = A.data.setup || {}, err = up.lastSyncError;
  const rows = [
    [up.sheet && up.google && !err, 'Google Sheet connected', !up.google ? 'The GOOGLE_SERVICE_ACCOUNT secret isn’t set (SETUP.md, step 3)' : !up.sheet ? 'SHEET.id in src/config.js is empty (SETUP.md, step 4)'
      : err ? `The last sync failed: ${err.msg}` : `Reading the sheet as ${up.serviceEmail}. Last synced ${A.data.synced ? new Date(A.data.synced).toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit' }) : 'not yet'}`, 'people'],
    [up.eventPasscode, 'Sign-in passcode', up.eventPasscode ? 'Attendees need the passcode as well as their name' : 'Off: anyone who knows an attendee’s full name can sign in as them. Set EVENT_PASSCODE (SETUP.md) unless that’s fine for your event', 'ready'],
    [!!((s.venue || {}).address), 'Venue address', (s.venue || {}).address || 'Not set', 'settings'],
    [!st.draft, 'Schedule published', st.draft ? 'Still a draft. Publish once times are firm; after that, changes show attendees what moved.' : 'Published', 'schedule'],
    [!tba.length, 'Talks have speakers and titles', tba.length ? `${tba.length} of ${talks.length} talks still say “Talk” or have no speaker: ${tba.map(x => `${DAYN[x.day].slice(0, 3)} ${hm(x.start)}`).join(', ')}` : 'All set', 'schedule'],
    [topics === sgd.length, 'Small-group topics posted', `${topics} of ${sgd.length} rounds have topics`, 'schedule'],
    [paired === rounds.length, '1:1 pairings made', `${paired} of ${rounds.length} rounds`, 'ones'],
    [reg === ppl.length, 'Registration forms in', `${reg} of ${ppl.length}`, 'people'],
    [roomed === sleepers.length, 'Rooms assigned', `${roomed} of ${sleepers.length} people staying over`, 'rooms'],
    ...(stops ? [[bus >= ppl.length - talks.length, 'Bus choices on file', `${bus} of ${ppl.length}`, 'people']] : []),
    [photos === ppl.length, 'Photos', `${photos} of ${ppl.length} (from the registration form)`, 'people'],
    [!!(s.info || {}).emergency, 'Nearest hospital', ((s.info || {}).emergency || {}).hospital || 'Not set', 'settings'],
    [((s.ch || {}).ids || []).length > 0, 'Community health people chosen', ((s.ch || {}).ids || []).map(nm).join(', ') || 'Tick them in the CH column on People', 'people'],
    [(s.contacts || []).length > 0, 'On-site contacts chosen', (s.contacts || []).map(nm).join(', ') || 'Tick them in the Contact column on People (their phone shows to attendees)', 'people'],
    [!!(s.venue || {}).wifi, 'Wi-Fi', (s.venue || {}).wifi ? s.venue.wifi.name : 'Not set', 'settings'],
    ...Object.keys(LINKLABEL).map(k => [!!((s.links || {})[k] || {}).url, LINKLABEL[k], ((s.links || {})[k] || {}).url ? 'Set' : 'Not set', 'settings']),
  ];
  const left = rows.filter(r => !r[0]).length;
  return `<h2>Readiness for ${esc(A.data.meta.label)}, ${esc(A.data.meta.dates)}</h2><p class="hint">${left ? `${left} things left.` : 'Everything is set.'} Each line links to where you fix it.</p>
    <div class="tbl"><table><tbody>${rows.map(([ok, what, detail, tab]) => `<tr><td style="width:70px">${ok ? '<span class="ok">Done</span>' : '<span class="warn">To do</span>'}</td>
      <td style="width:260px"><button class="linkish" data-tab="${tab}">${esc(what)}</button></td><td class="mini">${esc(detail)}</td></tr>`).join('')}</tbody></table></div>`;
}

/* ---------------- schedule ---------------- */

function schedule() {
  const st = A.data.st;
  const col = d => `<section><h2>${DAYN[d]} <span class="mini">${dayDate(A.data.meta.days.find(x => x.key === d).date)}</span></h2>
    ${st.sessions.filter(s => s.day === d).map(s => `<div class="sess k-${s.kind}${s.status === 'cancelled' ? ' cancelled' : ''}${A.sel === s.id ? ' sel' : ''}" data-edit="${esc(s.id)}">
      <span class="t">${hm(s.start)}${s.end && s.end !== s.start ? '–' + hm(s.end) : s.end ? '' : '–late'}</span>
      <span class="ttl">${esc(s.title)}${s.group ? ' <span class="mini">(parallel)</span>' : ''}</span>
      <span class="sub">${[(s.speakers || []).map(nm).join(', '), s.place].filter(Boolean).map(esc).join(', ')}${s.was ? ', <span class="warn">moved</span>' : ''}</span></div>`).join('')}
    <p><button class="linkish" data-new="${d}">+ Add a session on ${DAYN[d]}</button></p></section>`;
  return `<h2>Schedule</h2>
    <p class="hint">${st.draft ? '<b>Draft.</b> Attendees see a “this is a draft” line.' : '<b>Published.</b> Attendees see each session at its current time. Cancelled sessions disappear for them.'}
      <button class="linkish" data-act="draft">${st.draft ? 'Publish the schedule' : 'Mark as draft again'}</button></p>
    <p class="hint">Click a session to edit it.</p>
    ${A.sel ? editor() : ''}
    <details class="hint"><summary>Shift part of a day</summary>
      <div class="form"><label class="f">Day<select id="shDay">${['fri', 'sat', 'sun'].map(d => `<option value="${d}">${DAYN[d]}</option>`).join('')}</select></label>
      <label class="f">Everything from<input id="shFrom" type="time" value="14:00"></label>
      <label class="f">By (minutes, negative = earlier)<input id="shMin" type="number" value="15" step="5"></label>
      <div class="row-actions"><button class="btn" data-act="shift">Shift</button></div></div></details>
    <div class="days">${['fri', 'sat', 'sun'].map(col).join('')}</div>`;
}
function editor() {
  const isNew = A.sel.startsWith('new:'), s = isNew ? { day: A.sel.slice(4), start: '12:00', end: '12:45', title: '', kind: 'talk', place: '', speakers: [], text: '' } : A.data.st.sessions.find(x => x.id === A.sel);
  if (!s) return '';
  const names = P().map(p => `<option value="${esc(p.name)}">`).join('');
  return `<div class="form" id="editor">
    <label class="f wide">Title<input id="eTitle" value="${esc(s.title)}" placeholder="e.g. What does interpretability tell us?"></label>
    <label class="f">Day<select id="eDay">${['fri', 'sat', 'sun'].map(d => `<option value="${d}"${d === s.day ? ' selected' : ''}>${DAYN[d]}</option>`).join('')}</select></label>
    <label class="f">Starts<input id="eStart" type="time" value="${esc(s.start)}"></label>
    <label class="f">Ends (blank = late)<input id="eEnd" type="time" value="${esc(s.end)}"></label>
    <label class="f">Kind<select id="eKind">${KINDS.map(([k, l]) => `<option value="${k}"${k === s.kind ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
    <label class="f">Where<input id="ePlace" value="${esc(s.place || '')}" placeholder="Main room"></label>
    <label class="f wide">Speakers (comma-separated; names from the roster link to their profile)<input id="eSpk" list="peopleNames" value="${esc((s.speakers || []).map(nm).join(', '))}"><datalist id="peopleNames">${names}</datalist></label>
    <label class="f wide">Description<textarea id="eText">${esc(s.text || '')}</textarea></label>
    <label class="f">Parallel group (same name = side by side)<input id="eGroup" value="${esc(s.group || '')}" placeholder="split1"></label>
    <label class="f">Track label<input id="eTrack" value="${esc(s.track || '')}" placeholder="Policy"></label>
    <label class="f">Everyone should come<select id="eReq"><option value="">No</option><option value="1"${s.required ? ' selected' : ''}>Yes</option></select></label>
    ${!isNew && s.kind === 'sgd' ? `<label class="f wide">Topics, one per line: Host | Topic | Room ${(() => { const tp = (A.data.st.sgd || {})[s.id] || [], pk = Object.values((A.data.st.sgdPicks || {})[s.id] || {}); return tp.length ? `<span class="mini">(signed up: ${tp.map(t => `${esc(t.title.slice(0, 24))} ${pk.filter(x => x === t.id).length}`).join(', ')})</span>` : ''; })()}
      <textarea id="eTopics" rows="6" placeholder="Ada Lovelace | Notes on the analytical engine | Library">${esc(((A.data.st.sgd || {})[s.id] || []).map(t => [nm(t.host), t.title, t.place].join(' | ')).join('\n'))}</textarea></label>` : ''}
    <div class="row-actions"><button class="btn" data-act="save">${isNew ? 'Add session' : 'Save'}</button>
      ${isNew ? '' : `<button class="btn ghost" data-act="cancelSess">${s.status === 'cancelled' ? 'Un-cancel' : 'Cancel session'}</button><button class="btn danger" data-act="delSess">Delete</button>`}
      <button class="linkish" data-act="close">Close</button></div></div>`;
}
function readEditor() {
  const ids = Object.fromEntries(P().map(p => [p.name.toLowerCase(), p.id]));
  const spk = $('#eSpk').value.split(',').map(x => x.trim()).filter(Boolean).map(x => ids[x.toLowerCase()] || x);
  return { title: $('#eTitle').value.trim(), day: $('#eDay').value, start: $('#eStart').value, end: $('#eEnd').value, kind: $('#eKind').value,
    place: $('#ePlace').value.trim(), speakers: spk, text: $('#eText').value.trim(), group: $('#eGroup').value.trim(), track: $('#eTrack').value.trim(), required: !!$('#eReq').value };
}

/* ---------------- 1:1s ---------------- */

// The 1:1s tab is a draft: a grid of everyone against each round, edited here and sent to attendees only on
// Save. The draft lives in localStorage (so a reload keeps it) and every step can be undone. O.base is the
// saved state the draft started from; when someone else saves, rounds this page hasn't touched take their
// version and rounds it has touched get flagged.
const O = { w: null, base: null, work: null, undo: [], pick: null, pickQ: '', q: '', show: 0, clash: new Set() };
const clone = x => JSON.parse(JSON.stringify(x));
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const fold = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const rounds = () => A.data.st.sessions.filter(s => s.kind === 'ones');
const byId = id => P().find(p => p.id === id);
const members = g => [g.a, g.b, g.c].filter(Boolean);
const andList = xs => xs.length < 3 ? xs.join(' and ') : xs.slice(0, -1).join(', ') + ' and ' + xs[xs.length - 1];
const roundNo = r => rounds().findIndex(x => x.id === r.id) + 1;
const groupsIn = r => O.work.pairs[r.id] || (O.work.pairs[r.id] = []);
const groupOf = (r, id) => groupsIn(r).find(g => members(g).includes(id));
// A round that has started is history: re-pairing everyone leaves it alone.
function tzOffMin(date) {   // minutes east of UTC in the event's time zone on that date
  const d = new Date(date + 'T12:00:00Z'), p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: A.data.meta.tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(d).map(x => [x.type, x.value]));
  return (Date.UTC(+p.year, p.month - 1, +p.day, +p.hour, +p.minute) - d.getTime()) / 60000;
}
const started = r => {
  const d = (A.data.meta.days || []).find(x => x.key === r.day); if (!d) return false;
  const [y, mo, dd] = d.date.split('-').map(Number), [h, m] = r.start.split(':').map(Number);
  return Date.now() > Date.UTC(y, mo - 1, dd, h, m) - tzOffMin(d.date) * 60000;
};

function savedOnes() {
  const pairs = {}, away = {};
  for (const r of rounds()) pairs[r.id] = A.data.st.ones.filter(o => o.session === r.id).map(o => ({ a: o.a, b: o.b, c: o.c || '', spot: o.spot || '', locked: !!o.locked }));
  for (const p of P()) { const a = (over(p.id).away || []).filter(id => pairs[id]).sort(); if (a.length) away[p.id] = a; }
  return { pairs, away };
}
function syncOnes() {   // after every load
  const saved = savedOnes();
  if (O.w !== A.w) {
    const kept = store.get('adm_ones_' + A.w);
    Object.assign(O, { w: A.w, base: kept ? kept.base : saved, work: kept ? kept.work : clone(saved), undo: [], pick: null, clash: new Set(), restored: kept ? kept.at : 0 });
  }
  for (const r of Object.keys(saved.pairs)) {
    const mine = O.work.pairs[r] || [], was = O.base.pairs[r] || [];
    if (same(mine, was)) O.work.pairs[r] = clone(saved.pairs[r]);
    else if (!same(mine, saved.pairs[r]) && !same(was, saved.pairs[r])) O.clash.add(r);
  }
  for (const r of Object.keys(O.work.pairs)) if (!saved.pairs[r]) delete O.work.pairs[r];
  for (const id of new Set([...Object.keys(saved.away), ...Object.keys(O.base.away), ...Object.keys(O.work.away)]))
    if (same(O.work.away[id] || [], O.base.away[id] || [])) { if (saved.away[id]) O.work.away[id] = [...saved.away[id]]; else delete O.work.away[id]; }
  O.base = saved;
  for (const r of [...O.clash]) if (same(O.work.pairs[r] || [], saved.pairs[r] || [])) O.clash.delete(r);
  persist();
}
const dirtyRounds = () => rounds().filter(r => !same(O.work.pairs[r.id] || [], O.base.pairs[r.id] || []));
const dirtyAway = () => [...new Set([...Object.keys(O.work.away), ...Object.keys(O.base.away)])].filter(id => !same(O.work.away[id] || [], O.base.away[id] || []));
const onesDirty = () => !!(O.work && (dirtyRounds().length || dirtyAway().length));
function persist() { if (!O.w) return; if (onesDirty()) store.set('adm_ones_' + O.w, { base: O.base, work: O.work, at: Date.now() }); else store.del('adm_ones_' + O.w); }
// Every change to the draft goes through here, so it can be undone.
function edit(fn) {
  const before = JSON.stringify(O.work), msg = fn();
  if (JSON.stringify(O.work) !== before) { O.undo.push(before); if (O.undo.length > 80) O.undo.shift(); persist(); }
  render(); if (msg) flash(msg);
}

// Who belongs in the 1:1s at all, and who can be paired in a given round.
function inOnes(p) {
  const set = A.data.st.settings.ones || {}, role = roleOf(p);
  if (over(p.id).hidden) return false;
  if (role === 'speaker') return set.includeSpeakers !== false && !p._virtual && !p._sessionOnly;
  return role === 'participant' || (role === 'organizer' && !!set.includeOrganizers);
}
const here = (p, r) => !(p._satOnly && r.day !== 'sat');
const awayIn = (id, r) => (O.work.away[id] || []).includes(r.id);
const pool = r => P().filter(p => inOnes(p) && here(p, r) && !awayIn(p.id, r));

const wants = (a, b) => ((A.data.st.oneReqs || {})[a] || []).includes(b);
const requested = (a, b) => wants(a, b) || wants(b, a);
function scorer(r) {
  const met = new Map();
  rounds().forEach((x, i) => { if (x.id !== r.id) for (const g of O.work.pairs[x.id] || []) for (const a of members(g)) for (const b of members(g)) if (a < b) met.set(pairKey(a, b), i + 1); });
  return makeScore({ met, wants, isSpeaker: p => roleOf(p) === 'speaker', isOrganizer: p => roleOf(p) === 'organizer', school, room: roomOf });
}
function pairRound(r) {   // keeps locked pairs
  const groups = groupsIn(r).filter(g => g.locked), taken = new Set(groups.flatMap(members)), score = scorer(r);
  const { groups: made, odd } = pairUp(pool(r).filter(p => !taken.has(p.id)), score);
  O.work.pairs[r.id] = [...groups, ...made];
  if (odd) placeOdd(O.work.pairs[r.id], odd, score, new Set(), byId);
}
function fill(r, keep = new Set()) {   // pair whoever has no partner, leaving everyone else where they are
  const groups = groupsIn(r), taken = new Set(groups.flatMap(members)), score = scorer(r);
  const free = pool(r).filter(p => !taken.has(p.id)); if (!free.length) return;
  const { groups: made, odd } = pairUp(free, score);
  groups.push(...made);
  if (odd) placeOdd(groups, odd, score, keep, byId);
}
function takeOut(r, id) {   // the partner of someone taken out is free again; a trio just becomes a pair
  O.work.pairs[r.id] = groupsIn(r).filter(g => {
    if (!members(g).includes(id)) return true;
    const rest = members(g).filter(x => x !== id);
    if (rest.length < 2) return false;
    Object.assign(g, { a: rest[0], b: rest[1], c: '' }); return true;
  });
}
// What else moved in a round, for the message after an edit: "Bo Chen and Dee Fox now meet."
const partnersIn = r => new Map(groupsIn(r).flatMap(g => members(g).map(id => [id, members(g).filter(x => x !== id).sort().join('+')])));
function knockOn(r, before, skip) {
  const after = partnersIn(r), moved = groupsIn(r).filter(g => members(g).some(id => !skip.has(id) && before.get(id) !== after.get(id)));
  const alone = pool(r).filter(p => !after.has(p.id)).map(p => p.name);
  return [...moved.slice(0, 3).map(g => `${andList(members(g).map(nm))} now meet.`), moved.length > 3 ? `${moved.length - 3} more pairs changed.` : '',
    alone.length ? `${andList(alone)} ${alone.length === 1 ? 'has' : 'have'} no partner.` : ''].filter(Boolean).join(' ');
}

function problems() {
  const out = [];
  for (const r of rounds()) {
    const seen = new Set();
    for (const g of groupsIn(r)) for (const id of members(g)) {
      const p = byId(id), n = roundNo(r);
      if (!p) out.push({ r, id, why: `someone no longer on the list is in a pair in round ${n}` });
      else if (seen.has(id)) out.push({ r, id, why: `${p.name} is in two pairs in round ${n}` });
      else if (awayIn(id, r)) out.push({ r, id, why: `${p.name} is marked away but paired in round ${n}` });
      else if (!here(p, r)) out.push({ r, id, why: `${p.name} is paired in round ${n} but is only here Saturday` });
      else if (!inOnes(p)) out.push({ r, id, why: `${p.name} is paired in round ${n} but ${over(id).hidden ? 'is hidden' : p._virtual ? 'is joining virtually' : roleOf(p) === 'organizer' ? 'organizers are left out' : 'speakers are left out'}` });
      seen.add(id);
    }
  }
  return out;
}
function stats(r) {
  const groups = groupsIn(r), score = scorer(r), taken = new Set(groups.flatMap(members));
  return {
    n: groups.length, trios: groups.filter(g => g.c).length, free: pool(r).filter(p => !taken.has(p.id)),
    repeats: groups.filter(g => members(g).some(a => members(g).some(b => a < b && score.met.has(pairKey(a, b))))).length,
    mixed: groups.filter(g => new Set(members(g).map(id => school(byId(id) || {}))).size > 1).length,
  };
}

const face = p => `<span class="face xs" aria-hidden="true"><b>${esc(String(p.name || '').split(/\s+/).filter(Boolean).map((w, i, a) => i === 0 || i === a.length - 1 ? w[0] : '').join(''))}</b>${p.photo ? `<img src="${esc(p.photo)}" alt="" loading="lazy" onerror="this.remove()">` : ''}</span>`;
function onesPeople() {
  const rank = { speaker: 0, organizer: 1, participant: 2 }, paired = new Set(rounds().flatMap(r => groupsIn(r).flatMap(members)));
  return P().filter(p => inOnes(p) || paired.has(p.id)).sort((a, b) => rank[roleOf(a)] - rank[roleOf(b)] || a.name.localeCompare(b.name));
}
function ones() {
  const rs = rounds();
  if (!rs.length) return '<h2>1:1s</h2><p class="hint">Add a session of kind “1:1 round” on the Schedule tab first.</p>';
  const set = A.data.st.settings.ones || {}, any = rs.some(r => groupsIn(r).length), probs = problems();
  const out = P().filter(p => !over(p.id).hidden && roleOf(p) === 'speaker' && (p._virtual || p._sessionOnly));
  return `<div class="o-top"><div><h2>1:1s</h2>
      <p class="hint">${any ? 'Click anyone’s partner to change it. Whoever that leaves without a partner gets paired again, and nothing reaches attendees until you save.' : 'Nobody is paired yet. One click pairs every round: schools mixed, speakers with students, nobody meeting the same person twice.'}</p></div>
      <div class="o-go"><button class="btn solid" data-act="pairAll">${any ? 'Re-pair everyone' : 'Pair everyone'}</button>
      ${any ? `<span class="mini">Keeps locked pairs${rs.some(started) ? ' and rounds that have happened' : ''}.</span>` : ''}
      <button class="btn${set.released ? ' ghost' : ' solid'}" data-act="oRelease">${set.released ? 'Hide from attendees' : 'Publish to attendees'}</button>
      <span class="mini">${set.released ? 'Attendees can see their partners.' : 'Hidden: attendees can’t see any partners yet.'}</span></div></div>
    <div class="o-bar"><span class="mini">Who’s in:</span>
      <label class="tick"><input type="checkbox" data-oset="includeSpeakers"${set.includeSpeakers !== false ? ' checked' : ''}> speakers at the house</label>
      <label class="tick"><input type="checkbox" data-oset="includeOrganizers"${set.includeOrganizers ? ' checked' : ''}> organizers</label>
      ${out.length ? `<span class="mini">Never paired: ${out.map(p => `${esc(p.name)} (${p._virtual ? 'joining virtually' : 'here for their session only'})`).join(', ')}</span>` : ''}
      <input type="search" id="oq" placeholder="Find someone" value="${esc(O.q)}" aria-label="Find someone in the grid" autocomplete="off"></div>
    ${requestsList()}
    ${probs.length ? `<div class="o-probs"><p><b>${probs.length === 1 ? 'One thing to fix' : `${probs.length} things to fix`}:</b> ${esc(probs.slice(0, 3).map(x => x.why).join('; '))}${probs.length > 3 ? `; and ${probs.length - 3} more` : ''}.</p>
      <button class="btn" data-act="ofix">Take them out and re-pair their partners</button></div>` : ''}
    <div class="o-rounds chips" role="tablist" aria-label="Round">${rs.map((r, i) => `<button class="chip" role="tab" data-oshow="${i}" aria-selected="${O.show === i}">Round ${i + 1}</button>`).join('')}</div>
    <div class="o-grid" id="ogrid" data-show="${O.show}" style="--n:${rs.length}">${grid()}</div>
    ${saveBar()}<div class="o-pick" id="opick" hidden></div>`;
}
// What attendees asked for. Requests made after pairing still count: the server moves them in at each round's cutoff.
function requestsList() {
  const all = Object.entries(A.data.st.oneReqs || {}).flatMap(([a, list]) => list.map(b => ({ a, b })));
  if (!all.length) return '';
  const paired = ({ a, b }) => rounds().find(r => groupsIn(r).some(g => members(g).includes(a) && members(g).includes(b)));
  const open = all.filter(x => !paired(x)).length;
  return `<details class="o-reqs"><summary>${all.length} 1:1 request${all.length === 1 ? '' : 's'}, ${open ? `${open} not paired yet` : 'all paired'}</summary>
    <p class="mini">Pairing puts these first. Requests stay open until 30 minutes before each round, and any that come in after you save get moved in automatically at that cutoff.</p>
    <ul>${all.map(x => { const r = paired(x); return `<li>${esc(nm(x.a))} asked for ${esc(nm(x.b))}: ${r ? `round ${roundNo(r)}` : '<span class="warn">not paired yet</span>'}</li>`; }).join('')}</ul></details>`;
}
function grid() {
  const rs = rounds(), scores = rs.map(scorer), q = fold(O.q.trim());
  const rows = onesPeople().filter(p => !q || fold(p.name).includes(q) || fold(orgOf(p)).includes(q));
  const head = rs.map((r, i) => {
    const s = stats(r), changed = dirtyRounds().includes(r);
    const line = !s.n ? 'Nobody paired yet.' : `${s.n - s.trios} pairs${s.trios ? ` and ${s.trios === 1 ? 'a trio' : s.trios + ' trios'}` : ''}. ${s.mixed} of ${s.n} mix schools. ${s.repeats ? `<span class="warn">${s.repeats} repeat${s.repeats > 1 ? 's' : ''}.</span>` : 'No repeats.'}`;
    return `<div class="o-hd c${i}"><p class="o-hd-t"><b>Round ${i + 1}</b> <span>${DAYN[r.day]} ${hm(r.start)}</span>${changed ? '<span class="o-unsaved">not saved</span>' : started(r) ? '<span class="mini">has happened</span>' : ''}</p>
      <p class="o-hd-s">${line}${s.free.length && s.n ? ` <span class="warn">${s.free.length} without a partner.</span> <button class="linkish" data-ofill="${esc(r.id)}">Pair ${s.free.length === 1 ? 'them' : 'them up'}</button>` : ''}</p>
      ${O.clash.has(r.id) ? `<p class="warn o-hd-s">Someone else saved this round after you started. Saving replaces their version. <button class="linkish" data-otheirs="${esc(r.id)}">Use theirs</button></p>` : ''}
      <p class="o-hd-a"><button class="linkish" data-orepair="${esc(r.id)}">${s.n ? 'Re-pair this round' : 'Pair this round'}</button>${s.n ? `<button class="linkish" data-ocopy="${esc(r.id)}">Copy the list</button>` : ''}</p></div>`;
  }).join('');
  const body = rows.map(p => `<div class="o-name">${face(p)}<span><span class="nm">${esc(p.name)}</span><span class="org">${esc([roleOf(p) !== 'participant' ? roleOf(p) : '', orgOf(p), p.note].filter(Boolean).join(', '))}</span></span></div>
    ${rs.map((r, i) => cell(p, r, i, scores[i])).join('')}`).join('');
  return `<div class="o-hd o-hd-name"><p class="o-hd-t"><b>${rows.length === onesPeople().length ? `${rows.length} people` : `${rows.length} of ${onesPeople().length}`}</b></p></div>${head}${body || `<p class="o-empty">Nobody matches “${esc(O.q)}”.</p>`}`;
}
function cell(p, r, i, score) {
  const g = groupOf(r, p.id), on = O.pick && O.pick.r === r.id && O.pick.p === p.id;
  let body;
  if (!here(p, r)) body = `<span class="o-none">Not here ${DAYN[r.day]}</span>`;
  else if (awayIn(p.id, r)) body = '<span class="o-none">Away</span>';
  else if (!g) body = !inOnes(p) ? '<span class="o-none">Not included</span>' : groupsIn(r).length ? '<span class="o-gap">No partner</span>' : '<span class="o-add">Choose a partner</span>';
  else {
    const others = members(g).filter(x => x !== p.id), rep = others.find(x => score.met.has(pairKey(p.id, x)));
    body = `<span class="o-who">${others.map(x => { const q = byId(x) || { name: 'someone removed' }; return `<span class="o-p">${face(q)}${esc(q.name)}</span>`; }).join('<span class="o-and">and</span>')}</span>
      ${rep ? `<span class="o-warn">Also met in round ${score.met.get(pairKey(p.id, rep))}</span>` : ''}${others.some(x => requested(p.id, x)) ? '<span class="o-meta">Requested</span>' : ''}${g.spot || g.locked ? `<span class="o-meta">${[g.spot ? esc(g.spot) : '', g.locked ? 'locked' : ''].filter(Boolean).join(', ')}</span>` : ''}`;
  }
  return `<button type="button" class="o-cell c${i}${on ? ' on' : ''}${g && g.locked ? ' locked' : ''}" data-ocell="${esc(r.id)}" data-p="${esc(p.id)}" aria-label="${esc(p.name)}, round ${i + 1}">${body}</button>`;
}
function saveBar() {
  if (!onesDirty()) return '';
  const rs = dirtyRounds().map(r => 'round ' + roundNo(r)), aw = dirtyAway().length;
  const what = [rs.length ? `Changes to ${andList(rs)}` : '', aw ? `${aw} ${aw === 1 ? 'person' : 'people'} marked away or back` : ''].filter(Boolean).join(', and ');
  return `<div class="o-save" role="region" aria-label="Unsaved 1:1 changes"><p>${what}. Not saved yet; attendees see it once you save.</p>
    <button class="linkish" data-act="oundo"${O.undo.length ? '' : ' disabled'}>Undo</button><button class="linkish" data-act="odiscard">Discard</button><button class="btn solid" data-act="osave">Save</button></div>`;
}

// The partner picker: best fits first (no partner yet, other school, speaker for a student, never met).
function candidates(r, p) {
  const score = scorer(r), mine = new Set(members(groupOf(r, p.id) || { a: p.id })), q = fold(O.pickQ.trim());
  return pool(r).filter(c => !mine.has(c.id) && (!q || fold(c.name).includes(q) || fold(orgOf(c)).includes(q))).map(c => {
    const cg = groupOf(r, c.id);
    return { c, cg, met: score.met.get(pairKey(p.id, c.id)), fit: score(p, c) + (cg ? 0 : 3) - (cg && cg.locked ? 50 : 0) };
  }).sort((a, b) => b.fit - a.fit).slice(0, q ? 40 : 8);
}
function candList(r, p) {
  const list = candidates(r, p);
  if (!list.length) return `<li class="mini">${O.pickQ ? 'Nobody by that name is free to pair in this round.' : 'Nobody else is in this round.'}</li>`;
  return list.map(({ c, cg, met }, i) => `<li><button type="button" class="${i === 0 ? 'active' : ''}" data-ocand="${esc(c.id)}">${face(c)}<span class="nm">${esc(c.name)}</span>
    <span class="why${met ? ' bad' : !cg ? ' good' : ''}">${[requested(p.id, c.id) ? 'requested' : '', met ? `met in round ${met}` : '', !cg ? 'no partner yet' : `with ${andList(members(cg).filter(x => x !== c.id).map(nm))}${cg.locked ? ' (locked)' : ''}`, orgOf(c)].filter(Boolean).map(esc).join(', ')}</span></button></li>`).join('');
}
function picker() {
  const r = rounds().find(x => x.id === O.pick.r), p = r && byId(O.pick.p);
  if (!r || !p) return '';
  const head = `<p class="o-pick-h"><b>${esc(p.name)}</b> in round ${roundNo(r)}, ${DAYN[r.day]} ${hm(r.start)}</p>`;
  if (!here(p, r)) return `${head}<p class="mini">${esc(p.name)} is only here on Saturday.</p>`;
  if (awayIn(p.id, r)) return `${head}<p class="mini">Marked away for this round.</p><p><button class="btn" data-act="oback">Back for this round</button></p>`;
  if (!inOnes(p)) return `${head}<p class="mini">${esc(p.name)} isn’t in the 1:1s (see Who’s in).</p><p><button class="btn" data-act="oout">Take them out of this round</button></p>`;
  const g = groupOf(r, p.id), others = g ? members(g).filter(x => x !== p.id) : [];
  return `${head}<p class="mini">${g ? `Meeting ${esc(andList(others.map(nm)))}. Pick someone else and the people left over get re-paired.` : 'No partner yet. Pick one.'}</p>
    <input type="search" id="opq" placeholder="Find someone" value="${esc(O.pickQ)}" autocomplete="off" aria-label="Find a partner">
    <ul class="o-cands" id="ocands">${candList(r, p)}</ul>
    <div class="o-pick-f">${g ? `<label class="mini">Meet at <input id="ospot" value="${esc(g.spot)}" placeholder="their choice" maxlength="120"></label>
      <button class="linkish" data-act="olock">${g.locked ? 'Unlock' : 'Lock this pair'}</button>` : ''}<button class="linkish" data-act="oaway">Away this round</button></div>`;
}
function afterOnes() {
  const tabs = $('.adm-tabs'), gridEl = $('#ogrid');
  if (gridEl && tabs) gridEl.style.setProperty('--stick', tabs.offsetHeight + 'px');
  if (O.restored) { flash(`Your unsaved 1:1 changes from ${new Date(O.restored).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).replace(' AM', ' am').replace(' PM', ' pm')} are still here.`); O.restored = 0; }
  const box = $('#opick'), cellEl = O.pick && document.querySelector(`[data-ocell="${CSS.escape(O.pick.r)}"][data-p="${CSS.escape(O.pick.p)}"]`);
  if (!box) return;
  if (!cellEl) { O.pick = null; box.hidden = true; return; }
  box.innerHTML = picker(); box.hidden = false;
  const c = cellEl.getBoundingClientRect(), w = Math.min(380, innerWidth - 24);
  box.style.width = w + 'px';
  box.style.left = Math.max(12, Math.min(c.left + scrollX, scrollX + innerWidth - w - 12)) + 'px';
  const h = box.offsetHeight, below = innerHeight - c.bottom, above = c.top - (($('.adm-tabs') || {}).offsetHeight || 0);
  box.style.top = (below < h + 12 && above > below ? c.top + scrollY - h - 6 : c.bottom + scrollY + 6) + 'px';   // open upward near the bottom of the screen
  const f = $('#opq'); if (f) { f.focus({ preventScroll: true }); f.setSelectionRange(f.value.length, f.value.length); }
  const b = box.getBoundingClientRect(); if (b.bottom > innerHeight || b.top < 0) box.scrollIntoView({ block: 'nearest' });
}
function openPick(rid, pid) { O.pick = O.pick && O.pick.r === rid && O.pick.p === pid ? null : { r: rid, p: pid }; O.pickQ = ''; render(); }
function choose(pid) {
  const r = rounds().find(x => x.id === O.pick.r), x = byId(O.pick.p), y = byId(pid); if (!r || !x || !y) return;
  O.pick = null;
  edit(() => {
    const before = partnersIn(r);
    takeOut(r, x.id); takeOut(r, y.id);
    const g = { a: x.id, b: y.id, c: '', spot: '', locked: false };
    groupsIn(r).push(g); fill(r, new Set([g]));
    return `${x.name} meets ${y.name} in round ${roundNo(r)}. ${knockOn(r, before, new Set([x.id, y.id]))}`.trim();
  });
}
function setAway(on) {
  const r = rounds().find(x => x.id === O.pick.r), p = byId(O.pick.p); if (!r || !p) return;
  O.pick = null;
  edit(() => {
    const before = partnersIn(r), cur = new Set(O.work.away[p.id] || []);
    if (on) cur.add(r.id); else cur.delete(r.id);
    if (cur.size) O.work.away[p.id] = [...cur].sort(); else delete O.work.away[p.id];
    if (on) takeOut(r, p.id);
    fill(r);
    const g = groupOf(r, p.id);
    return on ? `${p.name} is away for round ${roundNo(r)}. ${knockOn(r, before, new Set([p.id]))}`.trim()
      : `${p.name} is back for round ${roundNo(r)}${g ? `, with ${andList(members(g).filter(x => x !== p.id).map(nm))}` : ''}. ${knockOn(r, before, new Set([p.id, ...(g ? members(g) : [])]))}`.trim();
  });
}

/* ---------------- rooms ---------------- */

const roomOf = p => { const o = over(p.id).room; const r = o != null ? o : p._room; return r == null || r === '' ? '' : (/^\d+$/.test(String(r)) ? 'Room ' + r : String(r)); };
function rooms() {
  const sleepers = P().filter(p => !over(p.id).hidden && roleOf(p) !== 'speaker' || roomOf(p));
  const groups = {}; for (const p of sleepers) { const r = roomOf(p) || '(unassigned)'; (groups[r] = groups[r] || []).push(p); }
  const names = Object.keys(groups).sort((a, b) => a === '(unassigned)' ? 1 : b === '(unassigned)' ? -1 : a.localeCompare(b, undefined, { numeric: true }));
  return `<h2>Rooms</h2><p class="hint">Room numbers from the sheet show up here on their own. Type a room (“4”, “Loft”, “Organizer cabin”) to change one, then save. People see their room and roommates on their page.</p>
    <div class="rooms">${names.map(r => `<div class="room"><h3>${esc(r)} <span class="mini">${groups[r].length}</span></h3><ul>${groups[r].map(p => `<li>${esc(p.name)} <span class="mini">${esc(p._lodging || '')}${p._roommate ? '; wants to room with ' + esc(p._roommate) : ''}</span></li>`).join('')}</ul></div>`).join('')}</div>
    <h2>Assign</h2><div class="tbl"><table><thead><tr><th>Name</th><th>Role</th><th>Room</th><th>Form says</th><th>Lodging preference</th></tr></thead><tbody>
    ${P().filter(p => !over(p.id).hidden).map(p => `<tr><td>${esc(p.name)}</td><td class="mini">${esc(over(p.id).role || p.role)}</td>
      <td><input data-room="${esc(p.id)}" value="${esc(over(p.id).room ?? '')}" placeholder="${esc(p._room ? 'Room ' + p._room : '')}" size="12"></td>
      <td class="mini">${esc(p._room || '')}</td><td class="mini">${esc(p._lodging || '')}${p._roommate ? '; wants to room with ' + esc(p._roommate) : ''}</td></tr>`).join('')}
    </tbody></table></div><p><button class="btn" data-act="saveRooms">Save rooms</button></p>`;
}

/* ---------------- people ---------------- */

function people() {
  const st = A.data.st, ch = new Set(st.settings.ch?.ids || []), contacts = new Set(st.settings.contacts || []);
  const synced = A.data.synced ? new Date(A.data.synced).toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit' }) : 'never';
  const err = (A.data.setup || {}).lastSyncError, stops = ((st.settings.bus || {}).stops || []).length;
  return `<h2>People</h2><p class="hint">From the Google Sheet, every 10 minutes. Last synced ${esc(synced)}; ${A.data.syncMeta.registered || 0} of ${P().length} have registered. Attendees sign in by typing their name, so a name here is how they get in. Click a name to see their page. <button class="btn ghost" data-act="sync">Sync now</button></p>
    ${err ? `<p class="hint warn">The last sync failed (${esc(new Date(err.at).toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit' }))}): ${esc(err.msg)}</p>` : ''}
    <div class="tbl"><table><thead><tr><th></th><th>Name</th><th>Role</th>${stops ? '<th>Bus</th>' : ''}<th>Room</th><th>Diet</th><th>Phone</th><th title="Shown on Info as a community health contact">CH</th><th title="Listed as an on-site contact with their phone">Contact</th><th>Hide</th></tr></thead><tbody>
    ${P().map(p => `<tr${over(p.id).hidden ? ' class="cancelled"' : ''}>
      <td>${p.photo ? `<img src="${esc(p.photo)}" alt="" width="34" height="34" style="object-fit:cover;border-radius:50%">` : ''}</td>
      <td><a href="/?w=${A.w}&as=${encodeURIComponent(p.id)}" target="_blank" title="See ${esc(p.name)}’s page">${esc(p.name)}</a><br><span class="mini">${esc(p.org || '')}${p._registered ? '' : ', <span class="warn">not registered yet</span>'}${p._unmatched ? `, <span class="warn">not on the roster</span> <button class="linkish" data-drop="${esc(p.id)}" title="They registered but aren’t coming: take them off every list for good">drop</button>` : ''}</span></td>
      <td><select data-role="${esc(p.id)}">${['participant', 'speaker', 'organizer'].map(r => `<option${(over(p.id).role || p.role) === r ? ' selected' : ''}>${r}</option>`).join('')}</select></td>
      ${stops ? `<td class="mini">${esc(busName(over(p.id).bus || p._bus) || p._busRaw || '')}</td>` : ''}<td class="mini">${esc(roomOf(p))}</td><td class="mini">${esc(p._diet || '')}</td><td class="mini">${esc(over(p.id).phone || p._phone || '')}</td>
      <td><input type="checkbox" data-ch="${esc(p.id)}"${ch.has(p.id) ? ' checked' : ''}></td><td><input type="checkbox" data-contact="${esc(p.id)}"${contacts.has(p.id) ? ' checked' : ''}></td>
      <td><input type="checkbox" data-hide="${esc(p.id)}"${over(p.id).hidden ? ' checked' : ''}></td></tr>`).join('')}
    </tbody></table></div>
    ${(st.dropped || []).length ? `<h2>Dropped</h2><p class="hint">Off every list, even if they filled in the registration form. Removing someone from the roster tab puts them here.</p>
    <ul class="log">${st.dropped.map(d => `<li>${esc(d.name)} <span class="mini">${esc(new Date(d.at).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }))}</span> <button class="linkish" data-undrop="${esc(d.key)}">bring back</button></li>`).join('')}</ul>` : ''}
    <h2>Kitchen</h2><p class="hint">${(() => { const d = {}; P().forEach(p => (p._diet || '').split(/[;,]/).map(x => x.trim()).filter(Boolean).forEach(x => d[x] = (d[x] || 0) + 1)); return Object.entries(d).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${esc(k)}: ${n}`).join(', ') || 'No dietary needs recorded yet.'; })()}</p>`;
}

/* ---------------- announce ---------------- */

function announce() {
  const list = A.data.st.announcements;
  return `<h2>Announce</h2><p class="hint">Goes to the top of everyone’s Now page within a minute.</p>
    <div class="form"><label class="f wide">Message<textarea id="aText" placeholder="Hot tub closes at 11 tonight."></textarea></label>
    <label class="f"><span><input type="checkbox" id="aPin"> Keep at the top</span></label><div class="row-actions"><button class="btn" data-act="post">Post</button></div></div>
    <ul class="log">${list.map(a => `<li>${a.pinned ? '<b>Pinned.</b> ' : ''}<b>${esc(new Date(a.at).toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit' }))}</b> ${esc(a.text)} <span class="mini">${esc(a.by || '')}</span>
      <button class="linkish" data-pin="${esc(a.id)}" data-on="${a.pinned ? '' : '1'}">${a.pinned ? 'unpin' : 'pin'}</button> <button class="linkish" data-delann="${esc(a.id)}">delete</button></li>`).join('') || '<li class="mini">Nothing posted yet.</li>'}</ul>`;
}

/* ---------------- settings ---------------- */

function settings() {
  const s = A.data.st.settings, L = s.links || {}, v = s.venue || {}, b = s.bus || {}, info = s.info || {}, e = info.emergency || {};
  const link = (k, label) => `<label class="f">${label}<input data-link-url="${k}" value="${esc((L[k] || {}).url || '')}" placeholder="https://…"></label>`;
  return `<h2>Settings for ${esc(A.data.meta.label)}</h2><p class="hint">Blank links are hidden from attendees.${(A.data.weekends || []).length > 1 ? ' Settings are per weekend.' : ''}</p>
    <div class="form">
      <h3 class="f wide">The venue</h3>
      <label class="f">Name (short, for the header)<input id="vName" value="${esc(v.name || '')}" placeholder="Pine Lodge"></label>
      <label class="f wide">Address<input id="vAddr" value="${esc(v.address || '')}" placeholder="12 Lake Rd, Town, ST 00000"></label>
      <label class="f wide">Map link<input id="vMap" value="${esc(v.mapUrl || '')}" placeholder="https://maps.google.com/?q=…"></label>
      <label class="f">Wi-Fi network<input id="wifiName" value="${esc(v.wifi?.name || '')}"></label><label class="f">Wi-Fi password<input id="wifiPass" value="${esc(v.wifi?.pass || '')}"></label>
      <h3 class="f wide">Getting there</h3>
      <label class="f wide">Bus stops, one per line: Name | Where | Map link <span class="mini">(leave empty if people travel on their own)</span><textarea id="bStops" rows="3" placeholder="North campus | 100 College Ave | https://maps.google.com/?q=…">${esc((b.stops || []).map(x => [x.name, x.place, x.mapUrl].filter((y, i) => y || i < 2).join(' | ')).join('\n'))}</textarea></label>
      <label class="f">Bus leaves Friday<input id="bOut" type="time" value="${esc(b.out || '')}"></label><label class="f">Arrives<input id="bArr" type="time" value="${esc(b.arrive || '')}"></label>
      <label class="f">Bus leaves Sunday<input id="bBack" type="time" value="${esc(b.back || '')}"></label><label class="f">Back on campus<input id="bBackArr" type="time" value="${esc(b.backArrive || '')}"></label>
      <label class="f wide">Travel note (parking, carpools, train times)<textarea id="bNote">${esc(b.note || '')}</textarea></label>
      <h3 class="f wide">Links</h3>
      ${link('register', 'Registration form (for people who haven’t filled it in)')}${link('chat', 'Group chat')}${link('feedback', 'Feedback form (blank = the built-in one)')}${link('reimburse', 'Reimbursement form')}${link('conduct', 'Code of conduct')}${link('photos', 'Photo album')}${link('careers', 'Next steps slides')}
      <h3 class="f wide">Safety</h3>
      <label class="f">Nearest hospital<input id="hName" value="${esc(e.hospital || '')}" placeholder="County General (24-hour ER)"></label>
      <label class="f">Its phone<input id="hPhone" value="${esc(e.phone || '')}"></label>
      <label class="f wide">Its address<input id="hAddr" value="${esc(e.address || '')}"></label>
      <label class="f wide">Its map link<input id="hMap" value="${esc(e.mapUrl || '')}" placeholder="https://maps.google.com/?q=…"></label>
      <h3 class="f wide">Info page</h3>
      <label class="f wide">Community health note<textarea id="chBlurb">${esc(s.ch?.blurb || '')}</textarea></label>
      <label class="f wide">Packing list (one per line; “item | note”)<textarea id="pack" rows="8">${esc((info.packing || []).map(x => x.t + (x.n ? ' | ' + x.n : '')).join('\n'))}</textarea></label>
      <label class="f wide">House notes (one per line)<textarea id="house">${esc((info.house || []).join('\n'))}</textarea></label>
      <div class="row-actions"><button class="btn" data-act="saveSettings">Save settings</button></div></div>
    <p class="hint">Community health people and on-site contacts are ticked on the People tab.</p>
    <details class="hint"><summary>Start this weekend over</summary><p>Puts the schedule, 1:1s, announcements and settings back to the starting draft. People and the change log are kept.</p><button class="btn danger" data-act="reset">Reset ${esc(A.data.meta.label)}</button></details>`;
}

/* ---------------- notes + log ---------------- */

function feedback() {
  const up = A.data.setup || {};
  return `<h2>Feedback</h2><p class="hint">Attendees fill in the feedback form at <a href="/feedback" target="_blank" rel="noopener">${esc(location.host)}/feedback</a> (it’s linked from their page after the weekend). Nothing records who sent a response unless they type their name.</p>
    <p class="hint">${up.feedbackTab && up.sheet ? `Each response is also added to the <b>${esc(up.feedbackTab)}</b> tab of your Google Sheet within 10 minutes.` : 'Responses are kept here. Set SHEET.feedbackTab in src/config.js to also get them in your Google Sheet.'}</p>
    <p><a class="btn" href="/api/admin/feedback.csv" download>Download every response (CSV)</a></p>`;
}
function notes() {
  return `<h2>Anonymous notes</h2><p class="hint">From the box on the Info page. Nothing records who sent them.</p>
    ${A.reports.map(r => `<div class="note-item${r.read ? '' : ' unread'}"><p>${esc(r.text)}</p><p class="mini">${esc(r.w || '')}, ${esc(new Date(r.at).toLocaleString('en-US'))}${r.reach ? '. Reply to: ' + esc(r.reach) : ''}
      <button class="linkish" data-read="${esc(r.id)}" data-v="${r.read ? '' : '1'}">${r.read ? 'mark unread' : 'mark read'}</button></p></div>`).join('') || '<p class="mini">None yet.</p>'}`;
}
function log() {
  return `<h2>Changes</h2><p class="hint">Every edit from this page, the sheet sync and the 1:1 requests.</p><ul class="log">${A.log.map(l => `<li><span class="mini">${esc(new Date(l.at).toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit' }))}, ${esc(l.w)}, ${esc(l.actor)}</span>${l.id ? ` <button class="linkish" data-undo="${esc(l.id)}" data-undow="${esc(l.w)}">Undo back to here</button>` : ''}<br>${l.changes.map(esc).join('<br>')}</li>`).join('')}</ul>`;
}

/* ---------------- events ---------------- */

document.addEventListener('click', async e => {
  if (e.target.closest('[data-signout]')) {   // don't leave an attendee view's offline copy on this computer
    e.preventDefault();
    for (const k of ['ws_cache', 'ws_pack', 'ws_quiz']) try { localStorage.removeItem(k); } catch {}
    try { await Promise.all((await caches.keys()).map(k => caches.delete(k))); } catch {}
    location.href = '/signout'; return;
  }
  const t = e.target.closest('button, [data-edit], [data-new]'); if (!t) return;
  const d = t.dataset;
  if (d.w) { A.w = d.w; localStorage.setItem('adm_w', A.w); A.sel = null; await load(); render(); return; }
  if (d.tab) { A.tab = d.tab; history.replaceState(null, '', '#' + d.tab); if (d.tab === 'notes') A.reports = (await api('/api/admin/reports')).reports; if (d.tab === 'log') A.log = (await api('/api/admin/log')).log; render(); return; }
  if (d.edit) { A.sel = d.edit; render(); return; }
  if (d.new) { A.sel = 'new:' + d.new; render(); return; }
  if (d.ocell) { openPick(d.ocell, d.p); return; }
  if (d.ocand) { choose(d.ocand); return; }
  if (d.oshow != null) { O.show = +d.oshow; render(); return; }
  if (d.otheirs) { const r = rounds().find(x => x.id === d.otheirs); edit(() => { O.work.pairs[r.id] = clone(O.base.pairs[r.id] || []); O.clash.delete(r.id); return `Round ${roundNo(r)} is back to the saved version.`; }); return; }
  if (d.orepair) { const r = rounds().find(x => x.id === d.orepair); edit(() => { pairRound(r); return `Re-paired round ${roundNo(r)} (locked pairs kept).`; }); return; }
  if (d.ofill) { const r = rounds().find(x => x.id === d.ofill); edit(() => { const before = partnersIn(r); fill(r); return knockOn(r, before, new Set()) || 'Everyone has a partner.'; }); return; }
  if (d.ocopy) {
    const r = rounds().find(x => x.id === d.ocopy);
    const text = `${r.title}, ${DAYN[r.day]} ${hm(r.start)}\n` + groupsIn(r).map(g => andList(members(g).map(nm)) + (g.spot ? ` (${g.spot})` : '')).sort().join('\n');
    try { await navigator.clipboard.writeText(text); flash(`Copied round ${roundNo(r)}: ${groupsIn(r).length} pairs, one per line.`); } catch { prompt('Round ' + roundNo(r), text); }
    return;
  }
  if (d.undo) {
    if (!confirm('Undo this change and everything after it on this weekend? Topic picks and 1:1 requests stay.')) return;
    try { await api('/api/admin/undo', { w: d.undow, id: Number(d.undo) }); await load(); A.log = (await api('/api/admin/log')).log; render(); flash('Undone.'); } catch (e) { flash(e.message, true); }
    return;
  }
  if (d.pin) { await apply([{ op: 'announce.pin', id: d.pin, pinned: !!d.on }]); return; }
  if (d.drop) { const p = P().find(x => x.id === d.drop); if (p && confirm(`Drop ${p.name}? They come off the rooms and 1:1s. You can bring them back below.`)) await apply([{ op: 'person.drop', person: d.drop }]); return; }
  if (d.undrop) { await apply([{ op: 'person.undrop', key: d.undrop }]); return; }
  if (d.delann) { await apply([{ op: 'announce.delete', id: d.delann }]); return; }
  if (d.read) { await api('/api/admin/reports', { ids: [d.read], read: !!d.v }); A.reports = (await api('/api/admin/reports')).reports; render(); return; }
  switch (d.act) {
    case 'close': A.sel = null; render(); break;
    case 'save': {
      const s = readEditor(); const isNew = A.sel.startsWith('new:');
      const ops = [{ op: 'session.upsert', session: isNew ? s : { id: A.sel, ...s } }];
      if ($('#eTopics') && s.kind === 'sgd') {   // topics only belong to a small-group round
        const ids = Object.fromEntries(P().map(p => [p.name.toLowerCase(), p.id]));
        ops.push({ op: 'sgd.set', session: A.sel, topics: $('#eTopics').value.split('\n').map(l => l.split('|').map(x => x.trim())).filter(x => x[0] || x[1])
          .map(([host, title, place]) => ({ host: ids[(host || '').toLowerCase()] || host || '', title: title || '', place: place || '' })) });
      }
      if (await apply(ops)) { A.sel = null; render(); }
      break;
    }
    case 'cancelSess': { const s = A.data.st.sessions.find(x => x.id === A.sel); await apply([{ op: 'session.cancel', id: A.sel, cancelled: s.status !== 'cancelled' }]); break; }
    case 'delSess': if (t.dataset.sure) { if (await apply([{ op: 'session.delete', id: A.sel }])) { A.sel = null; render(); } } else { t.dataset.sure = 1; t.textContent = 'Click again to delete'; } break;
    case 'draft': await apply([{ op: 'draft', value: !A.data.st.draft }]); break;
    case 'shift': await apply([{ op: 'schedule.shift', day: $('#shDay').value, from: $('#shFrom').value, minutes: parseInt($('#shMin').value, 10) }]); break;
    case 'oRelease': {
      const on = !(A.data.st.settings.ones || {}).released;
      if (confirm(on ? 'Show every saved pairing to attendees now?' : 'Hide all pairings from attendees?')) await apply([{ op: 'settings.set', path: 'ones.released', value: on }], on ? 'Published. Attendees can see their partners.' : 'Hidden from attendees.');
      break;
    }
    case 'pairAll': edit(() => {
      const keep = rounds().filter(started);
      for (const r of rounds()) if (!keep.includes(r)) O.work.pairs[r.id] = groupsIn(r).filter(g => g.locked);
      for (const r of rounds()) if (!keep.includes(r)) pairRound(r);
      return `Paired everyone${keep.length ? ` except in ${andList(keep.map(r => 'round ' + roundNo(r)))}, which has happened` : ''}. Check it over, then save.`;
    }); break;
    case 'osave': {
      const rs = dirtyRounds(), ops = dirtyAway().map(id => ({ op: 'person.set', person: id, fields: { away: (O.work.away[id] || []).length ? O.work.away[id] : null } }))
        .concat(rs.map(r => ({ op: 'ones.set', session: r.id, pairs: groupsIn(r).map(g => ({ a: g.a, b: g.b, c: g.c, spot: g.spot, locked: g.locked })) })));
      if (await apply(ops, rs.length && (A.data.st.settings.ones || {}).released ? `Saved. Attendees in ${andList(rs.map(r => 'round ' + roundNo(r)))} see their partners now.` : 'Saved.')) { O.undo = []; O.clash.clear(); persist(); render(); }
      break;
    }
    case 'odiscard': edit(() => { O.work = clone(O.base); O.clash.clear(); return 'Back to what’s saved. Undo brings your changes back.'; }); break;
    case 'oundo': if (O.undo.length) { O.work = JSON.parse(O.undo.pop()); O.pick = null; persist(); render(); flash('Undone'); } break;
    case 'ofix': edit(() => { for (const x of problems()) takeOut(x.r, x.id); for (const r of rounds()) fill(r); return 'Fixed. Their partners have new partners.'; }); break;
    case 'oaway': setAway(true); break;
    case 'oback': setAway(false); break;
    case 'oout': { const r = rounds().find(x => x.id === O.pick.r), id = O.pick.p; O.pick = null; edit(() => { takeOut(r, id); fill(r); return `Taken out of round ${roundNo(r)}.`; }); break; }
    case 'olock': { const r = rounds().find(x => x.id === O.pick.r), id = O.pick.p; edit(() => { const g = groupOf(r, id); if (!g) return ''; g.locked = !g.locked; return g.locked ? 'Locked. Re-pairing leaves this pair alone.' : 'Unlocked.'; }); break; }
    case 'saveRooms': {
      const asg = {}; document.querySelectorAll('[data-room]').forEach(i => { const cur = over(i.dataset.room).room ?? ''; if (i.value.trim() !== String(cur)) asg[i.dataset.room] = i.value.trim(); });
      if (!Object.keys(asg).length) { flash('Nothing changed'); break; }
      await apply([{ op: 'rooms.set', assignments: asg }]); break;
    }
    case 'post': { const text = $('#aText').value.trim(); if (!text) break; await apply([{ op: 'announce', text, pinned: $('#aPin').checked }], 'Posted'); break; }
    case 'sync': t.disabled = true; t.textContent = 'Syncing…'; try { const r = await api('/api/admin/sync', {}); await load(); render(); flash('Synced: ' + Object.entries(r.report).filter(([k]) => /^W\d+$/.test(k)).map(([k, v]) => typeof v === 'string' ? `${k}: ${v}` : `${v.people || 0} people, ${v.photos || 0} with photos`).join('; ')); } catch (err) { await load().catch(() => {}); render(); flash(err.message, true); } break;
    case 'saveSettings': {   // send only what changed here, so an old tab can't put back what someone else just set
      const s = A.data.st.settings, ops = [];
      const set = (path, value, cur) => { if (JSON.stringify(value ?? null) !== JSON.stringify(cur ?? null)) ops.push({ op: 'settings.set', path, value }); };
      set('venue.name', $('#vName').value.trim(), s.venue?.name || ''); set('venue.address', $('#vAddr').value.trim(), s.venue?.address || ''); set('venue.mapUrl', $('#vMap').value.trim(), s.venue?.mapUrl || '');
      set('venue.wifi', $('#wifiName').value.trim() ? { name: $('#wifiName').value.trim(), pass: $('#wifiPass').value.trim() } : null, s.venue?.wifi);
      // Each stop keeps its key (riders' choices point at it) as long as its name stays the same.
      const oldStops = s.bus?.stops || [], keyFor = (name, i) => (oldStops.find(x => x.name === name) || {}).key || (name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 20) || 'stop') + (oldStops.some(x => x.key === name) ? '-' + i : '');
      set('bus.stops', $('#bStops').value.split('\n').map(l => l.split('|').map(x => x.trim())).filter(x => x[0]).map(([name, place, mapUrl], i) => ({ key: keyFor(name, i), name, place: place || '', mapUrl: mapUrl || '' })), oldStops);
      set('bus.note', $('#bNote').value.trim(), s.bus?.note || '');
      const hosp = { hospital: $('#hName').value.trim(), address: $('#hAddr').value.trim(), phone: $('#hPhone').value.trim(), mapUrl: $('#hMap').value.trim() };
      set('info.emergency', hosp.hospital ? hosp : null, s.info?.emergency || null);
      for (const [id, k] of [['bOut', 'out'], ['bArr', 'arrive'], ['bBack', 'back'], ['bBackArr', 'backArrive']]) if ($('#' + id).value) set('bus.' + k, $('#' + id).value, s.bus?.[k]);
      const LABELS = { register: 'Registration form', chat: 'Group chat', feedback: 'Feedback form', reimburse: 'Reimbursement form', conduct: 'Code of conduct', photos: 'Shared photo album', careers: 'Next steps slides' };
      document.querySelectorAll('[data-link-url]').forEach(i => { const k = i.dataset.linkUrl, u = i.value.trim(), cur = (s.links || {})[k];
        if (u !== ((cur || {}).url || '')) ops.push({ op: 'settings.set', path: 'links.' + k, value: u ? { label: (cur || {}).label || LABELS[k], url: u } : null }); });
      set('ch.blurb', $('#chBlurb').value.trim(), s.ch?.blurb || '');
      set('info.packing', $('#pack').value.split('\n').map(l => l.trim()).filter(Boolean).map(l => { const [t, n] = l.split('|').map(x => x.trim()); return n ? { t, n } : { t }; }), s.info?.packing || []);
      set('info.house', $('#house').value.split('\n').map(l => l.trim()).filter(Boolean), s.info?.house || []);
      if (!ops.length) { flash('Nothing changed'); break; }
      await apply(ops, 'Settings saved'); break;
    }
    case 'reload': await load(); render(); break;
    case 'reset': if (t.dataset.sure) { await api('/api/admin/reset?w=' + A.w, { confirm: `reset ${A.w}` }); await load(); render(); flash('Back to the starting draft'); } else { t.dataset.sure = 1; t.textContent = 'Click again to reset'; } break;
  }
});
document.addEventListener('change', async e => {
  const t = e.target, d = t.dataset;
  if (d.role) await apply([{ op: 'person.set', person: d.role, fields: { role: t.value === (P().find(p => p.id === d.role) || {}).role ? null : t.value } }]);
  else if (d.hide) await apply([{ op: 'person.set', person: d.hide, fields: { hidden: t.checked ? true : null } }]);
  else if (d.ch) await apply([{ op: 'settings.toggle', path: 'ch.ids', value: d.ch, on: t.checked }]);
  else if (d.contact) await apply([{ op: 'settings.toggle', path: 'contacts', value: d.contact, on: t.checked }]);
  else if (d.oset) {
    const who = d.oset === 'includeOrganizers' ? 'Organizers' : 'Speakers';
    await apply([{ op: 'settings.set', path: 'ones.' + d.oset, value: t.checked }], t.checked ? `${who} are in. Re-pair a round to mix them in with everyone.` : `${who} are left out now. Fix the pairs they were in, above the grid.`);
  }
  else if (t.id === 'ospot' && O.pick) { const r = rounds().find(x => x.id === O.pick.r), id = O.pick.p; edit(() => { const g = groupOf(r, id); if (g) g.spot = t.value.trim().slice(0, 120); return ''; }); }
});
document.addEventListener('input', e => {
  if (e.target.id === 'oq') { O.q = e.target.value; $('#ogrid').innerHTML = grid(); }
  if (e.target.id === 'opq' && O.pick) { O.pickQ = e.target.value; const r = rounds().find(x => x.id === O.pick.r); $('#ocands').innerHTML = candList(r, byId(O.pick.p)); }
});
// Picker keys: arrows move, Enter picks, Esc closes. Cmd/Ctrl+Z undoes a 1:1 change when you're not typing.
document.addEventListener('keydown', e => {
  if (A.tab !== 'ones') return;
  if (O.pick && e.key === 'Escape') { O.pick = null; render(); return; }
  if (O.pick && ['ArrowDown', 'ArrowUp', 'Enter'].includes(e.key) && e.target.id === 'opq') {
    const bs = [...document.querySelectorAll('#ocands [data-ocand]')], i = bs.findIndex(b => b.classList.contains('active'));
    if (e.key === 'Enter') { e.preventDefault(); if (bs[Math.max(0, i)]) choose(bs[Math.max(0, i)].dataset.ocand); return; }
    e.preventDefault(); const j = Math.max(0, Math.min(bs.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)));
    bs.forEach((b, k) => b.classList.toggle('active', k === j)); if (bs[j]) bs[j].scrollIntoView({ block: 'nearest' }); return;
  }
  if ((e.metaKey || e.ctrlKey) && e.key === 'z' && !e.shiftKey && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) && O.undo.length) { e.preventDefault(); O.work = JSON.parse(O.undo.pop()); O.pick = null; persist(); render(); flash('Undone'); }
});
// A click anywhere else closes the picker.
document.addEventListener('pointerdown', e => { if (O.pick && !e.target.closest('#opick, [data-ocell]')) { O.pick = null; render(); } }, true);

(async () => {
  try {
    await load();
    A.reports = (await api('/api/admin/reports')).reports;
    if (A.tab === 'log') A.log = (await api('/api/admin/log')).log;
    render();
    setInterval(poll, 20000);
    document.addEventListener('visibilitychange', poll);
  } catch (e) { $('#app').innerHTML = `<p class="boot-err">${esc(e.message)}</p>`; }
})();
