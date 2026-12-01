// Every edit to a workshop (admin page, Ace in Slack) is a list of ops applied here, all-or-nothing.
// Each op returns a one-line summary so Ace can say exactly what it changed and the log stays readable.
import { HHMM, uid, clean, nameKey, normEmail } from './util.js';
import { makeScore, pairKey, pairUp, placeOdd } from '../public/pairing.js';

const KINDS = ['talk', 'plenary', 'sgd', 'ones', 'meal', 'break', 'free', 'travel', 'house'];
const DAYS = ['fri', 'sat', 'sun'];
const SETTABLE = new Set(['venue.name', 'venue.full', 'venue.address', 'venue.mapUrl', 'venue.wifi', 'venue.note',
  'bus.out', 'bus.arrive', 'bus.back', 'bus.backArrive', 'bus.stops', 'bus.note',
  'links.chat', 'links.feedback', 'links.reimburse', 'links.conduct', 'links.photos', 'links.careers', 'links.careerDoc', 'links.register',
  'contacts', 'ch.ids', 'careerNag', 'ch.blurb', 'info.packing', 'info.house', 'info.emergency', 'ones.includeSpeakers', 'ones.includeOrganizers', 'ones.released']);
const ROLES = ['participant', 'speaker', 'organizer'];
const bool = v => v === true || v === 1 || /^(true|yes|1)$/i.test(String(v));   // Ace sometimes sends "false" as text
// An announcement time: ms, or an ISO time (Eastern unless it says otherwise). Later times wait until then to show.
const when = v => {
  if (v == null || v === '') return Date.now();
  const ms = typeof v === 'number' ? v : Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(v) ? v : v + '-05:00');
  if (!Number.isFinite(ms)) throw new Error(`at should be a time like 2026-11-14T10:00 (got ${v})`);
  return ms;
};
// 1:1 requests: an attendee asks to meet someone, and each round takes requests until 30 minutes before it starts.
const ONE_CUTOFF_MS = 30 * 60000;
export const roundStart = (s, days) => { const d = days.find(x => x.key === s.day); return d ? Date.parse(`${d.date}T${s.start}:00-05:00`) : NaN; };   // November is all EST
export const roundCutoff = (s, days) => roundStart(s, days) - ONE_CUTOFF_MS;
// Who can be in a 1:1 at all. The admin page's inOnes() applies the same rule.
export function canOne(p, o = {}, set = {}) {
  if (o.hidden) return false;
  const role = o.role || p.role;
  if (role === 'speaker') return set.includeSpeakers !== false && !p._virtual && !p._sessionOnly;
  return role === 'participant' || (role === 'organizer' && !!set.includeOrganizers);
}
const groupMembers = g => [g.a, g.b, g.c].filter(Boolean);
function metPairs(st) {
  const met = new Set();
  for (const g of st.ones) for (const a of groupMembers(g)) for (const b of groupMembers(g)) if (a < b) met.add(pairKey(a, b));
  return met;
}
// "Pair everyone" on the server, for Ace: every round that hasn't started, keeping locked pairs. Same scoring as the organizers' page.
function pairAll(st, people, days) {
  const over = id => (st.people || {})[id] || {}, byId = id => people.find(p => p.id === id);
  const org = p => over(p.id).org || p.org || '', role = p => over(p.id).role || p.role;
  const room = p => { const o = over(p.id).room; return String(o != null ? o : p._room ?? ''); };
  const school = p => /harvard/i.test(org(p)) ? 'harvard' : /\bmit\b/i.test(org(p)) ? 'mit' : 'other';
  const wants = (a, b) => ((st.oneReqs || {})[a] || []).includes(b);
  const open = st.sessions.filter(s => s.kind === 'ones' && s.status !== 'cancelled' && !(roundStart(s, days) <= Date.now()));
  st.ones = st.ones.filter(o => o.locked || !open.some(r => r.id === o.session));
  for (const r of open) {
    const met = new Map();
    for (const g of st.ones) if (g.session !== r.id) for (const a of groupMembers(g)) for (const b of groupMembers(g)) if (a < b) met.set(pairKey(a, b), 1);
    const score = makeScore({ met, wants, isSpeaker: p => role(p) === 'speaker', isOrganizer: p => role(p) === 'organizer', school, room });
    const keep = st.ones.filter(o => o.session === r.id), taken = new Set(keep.flatMap(groupMembers));
    const pool = people.filter(p => canOne(p, over(p.id), st.settings.ones) && !(p._satOnly && r.day !== 'sat') && !(over(p.id).away || []).includes(r.id) && !taken.has(p.id));
    const { groups, odd } = pairUp(pool, score), all = [...keep, ...groups];
    if (odd) placeOdd(all, odd, score, new Set(), byId);
    st.ones = st.ones.filter(o => o.session !== r.id).concat(all.map(g => ({ id: g.id || uid('o-'), session: r.id, a: g.a, b: g.b, c: g.c || '', spot: g.spot || '', ...(g.locked ? { locked: true } : {}) })));
  }
  return open;
}
// At a round's cutoff, move requested people together in the saved pairings. Their old partners pair up, so
// everyone keeps a partner. Locked pairs stay put, and so do pairs that already give someone their request.
// One request per person per round; whatever doesn't fit carries over to the next round.
function honorRequests(st, s) {
  const reqs = st.oneReqs || {}, met = metPairs(st), groups = st.ones.filter(o => o.session === s.id);
  const groupOf = id => groups.find(g => groupMembers(g).includes(id)), wants = (a, b) => (reqs[a] || []).includes(b);
  const fixed = new Set(groups.filter(g => g.locked || groupMembers(g).some(a => groupMembers(g).some(b => wants(a, b)))));
  const got = id => (reqs[id] || []).filter(x => met.has(pairKey(id, x))).length;
  const open = Object.keys(reqs).flatMap(a => reqs[a].map((b, i) => ({ a, b, i }))).filter(r => !met.has(pairKey(r.a, r.b)))
    .sort((x, y) => wants(y.b, y.a) - wants(x.b, x.a) || got(x.a) - got(y.a) || x.i - y.i);
  const made = [], repeats = [];
  for (const { a, b } of open) {
    const ga = groupOf(a), gb = groupOf(b);
    if (!ga || !gb || ga === gb || fixed.has(ga) || fixed.has(gb)) continue;
    const rest = [...groupMembers(ga).filter(x => x !== a), ...groupMembers(gb).filter(x => x !== b)];
    Object.assign(ga, { a, b, c: '' });
    Object.assign(gb, { a: rest[0], b: rest[1], c: rest.length === 3 ? rest[2] : '' });
    if (rest.length === 4) { const g = { id: uid('o-'), session: s.id, a: rest[2], b: rest[3], c: '', spot: '' }; st.ones.push(g); groups.push(g); }
    if (met.has(pairKey(rest[0], rest[1]))) repeats.push([rest[0], rest[1]]);
    met.add(pairKey(a, b)); met.add(pairKey(rest[0], rest[1])); fixed.add(ga); made.push([a, b]);
  }
  return { made, repeats };
}
const ID = /^[A-Za-z0-9_-]{1,40}$/;   // session ids end up in links and attributes, so keep them plain
const isUrl = u => typeof u === 'string' && u.length <= 800 && /^https?:\/\/[^\s"'<>]+$/i.test(u);
const LINK_LABELS = { register: 'Registration form', chat: 'Workshop group chat', feedback: 'Feedback form', reimburse: 'Reimbursement form',
  conduct: 'Code of conduct', photos: 'Shared photo album', careers: 'Careers and next steps slides', careerDoc: 'Career doc template' };
const PERSON_FIELDS = {
  room: v => clean(v, 60), roomNote: v => clean(v, 300), phone: v => clean(v, 40), org: v => clean(v, 120),
  role: v => { const r = String(v).toLowerCase(); if (!ROLES.includes(r)) throw new Error(`role must be ${ROLES.join(', ')}`); return r; },
  hidden: v => bool(v), ch: v => bool(v),
  bus: (v, st) => { const keys = (((st.settings.bus || {}).stops) || []).map(x => x.key).concat('none'); if (!keys.includes(v)) throw new Error(`bus must be ${keys.join(', ')}`); return v; },
  away: (v, st) => { if (!Array.isArray(v)) throw new Error('away must be a list of session ids'); return v.filter(id => st.sessions.some(x => x.id === id)); },
};

const toMin = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
const fromMin = m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const fmt = t => { if (!t) return 'late'; const [h, m] = t.split(':').map(Number); return `${((h + 11) % 12) + 1}${m ? ':' + String(m).padStart(2, '0') : ''} ${h < 12 ? 'am' : 'pm'}`; };
const DAYNAME = { fri: 'Friday', sat: 'Saturday', sun: 'Sunday' };
const label = s => `“${s.title}” (${DAYNAME[s.day]} ${fmt(s.start)})`;
// "Games till 1 am": an end before the start means the next morning, if it starts in the evening and ends by 6.
const overnight = s => !!s.end && toMin(s.end) < toMin(s.start);

function checkSession(s) {
  if (!DAYS.includes(s.day)) throw new Error(`day must be fri, sat or sun (got ${s.day})`);
  if (!HHMM.test(s.start)) throw new Error(`start must be HH:MM, 24-hour (got ${s.start})`);
  if (s.end && !HHMM.test(s.end)) throw new Error(`end must be HH:MM, 24-hour, or empty for "late" (got ${s.end})`);
  if (overnight(s) && !(toMin(s.start) >= 17 * 60 && toMin(s.end) <= 6 * 60)) throw new Error(`${s.title}: end ${s.end} is before start ${s.start}`);
  if (!s.title) throw new Error('every session needs a title');
  if (!KINDS.includes(s.kind)) throw new Error(`kind must be one of ${KINDS.join(', ')} (got ${s.kind})`);
}

function sessionFields(src, base = {}) {
  const s = { ...base };
  for (const k of ['day', 'start', 'end', 'title', 'kind', 'place', 'text', 'group', 'track', 'status']) if (k in src) s[k] = src[k] == null ? '' : clean(src[k], k === 'text' ? 3000 : 300);
  if ('speakers' in src) s.speakers = (Array.isArray(src.speakers) ? src.speakers : [src.speakers]).filter(Boolean).map(x => clean(x, 120));
  if ('required' in src) s.required = !!src.required;
  if (s.status && !['cancelled', ''].includes(s.status)) s.status = '';
  return s;
}

// What each setting may hold, so a slip from Ace or a stale tab can't break the Info page for everyone.
function settingValue(path, v, pid) {
  const want = what => { throw new Error(`${path} should be ${what}`); };
  const url = x => { if (x == null || x === '') return ''; if (!isUrl(x)) want('a link starting with https://'); return x; };
  const [a, b] = path.split('.');
  if (a === 'bus' && ['out', 'arrive', 'back', 'backArrive'].includes(b)) { if (!HHMM.test(v || '')) want('a 24-hour time like 16:15'); return v; }
  if (a === 'links') {
    if (v == null || v === '') return null;
    const u = typeof v === 'string' ? v : (v || {}).url;
    if (!isUrl(u)) want('a link starting with https://');
    return { label: clean((typeof v === 'object' && v.label) || LINK_LABELS[b] || b, 80), url: u };
  }
  if (a === 'ones') { if (typeof v === 'string' && /^(true|false|yes|no)$/i.test(v)) return bool(v); if (typeof v !== 'boolean') want('true or false'); return v; }
  if (path === 'venue.wifi') {
    if (v == null || v === '' || (typeof v === 'object' && !v.name)) return null;
    if (typeof v !== 'object' || typeof v.name !== 'string') want('{ name, pass }');
    return { name: clean(v.name, 80), pass: clean(v.pass, 80) };
  }
  if (path === 'venue.mapUrl') return url(v);
  if (path === 'contacts' || path === 'ch.ids' || path === 'careerNag') { if (!Array.isArray(v)) want('a list of people'); return [...new Set(v.map(pid))]; }
  if (path === 'info.packing') {
    if (!Array.isArray(v)) want('a list of { t, n }');
    return v.map(x => typeof x === 'string' ? { t: clean(x, 200) } : { t: clean((x || {}).t, 200), ...((x || {}).n ? { n: clean(x.n, 200) } : {}) }).filter(x => x.t);
  }
  if (path === 'info.house') { if (!Array.isArray(v)) want('a list of lines'); return v.map(x => clean(x, 400)).filter(Boolean); }
  if (path === 'info.emergency') {
    if (!v || typeof v !== 'object') want('{ hospital, address, phone, mapUrl }');
    return { hospital: clean(v.hospital, 200), address: clean(v.address, 200), phone: clean(v.phone, 40), mapUrl: url(v.mapUrl) };
  }
  if (path === 'bus.stops') {
    if (!Array.isArray(v) || !v.length) want('a list of stops');
    return v.map(x => { if (!x || !/^[a-z0-9-]{1,20}$/.test(x.key || '') || !x.name) want('stops like { key: "harvard", name, place, mapUrl }');
      return { key: x.key, name: clean(x.name, 60), place: clean(x.place, 120), mapUrl: url(x.mapUrl) }; });
  }
  if (v != null && typeof v !== 'string') want('text');   // venue.name/full/address/note, bus.note, ch.blurb
  return clean(v, 1200);
}

// Remember where a session used to be once the schedule is published, for the "moved" marker on /admin.
function markMoved(st, old, s) {
  if (st.draft) return;
  const was = { ...(old.was || {}) };
  for (const k of ['day', 'start', 'place']) if (old[k] && old[k] !== (s[k] || '') && was[k] == null) was[k] = old[k];   // gaining a room isn't a move
  for (const k of Object.keys(was)) if (was[k] === s[k]) delete was[k];
  if (Object.keys(was).length) s.was = was; else delete s.was;
}

export function applyOps(st, ops, people = [], ctx = {}) {
  const out = [];
  const find = id => { const s = st.sessions.find(x => x.id === id); if (!s) throw new Error(`no session with id ${id}`); return s; };
  const known = new Set(people.map(p => p.id));
  const pid = id => { if (!id) throw new Error('missing person'); if (!known.has(id)) throw new Error(`no one with id ${id} on this weekend’s list`); return id; };
  if (!Array.isArray(ops)) throw new Error('ops must be a list');
  for (const op of ops) {
    switch (op.op) {
      case 'session.upsert': {
        const src = op.session || {};
        if (src.id && st.sessions.some(x => x.id === src.id)) {
          const old = find(src.id), s = sessionFields(src, old);
          checkSession(s);
          // "was": null clears the moved marker; "quiet": true moves a session without adding one.
          if ('was' in src && src.was == null) delete s.was;
          else if (!bool(src.quiet)) markMoved(st, old, s);
          const d = [];
          if (old.title !== s.title) d.push(`renamed “${s.title}”`);
          if (old.day !== s.day || old.start !== s.start) d.push(`moved to ${old.day !== s.day ? DAYNAME[s.day] + ' ' : ''}${fmt(s.start)}`);
          else if ((old.end || '') !== (s.end || '')) d.push(`now ends ${fmt(s.end)}`);
          if ((old.place || '') !== (s.place || '')) d.push(s.place ? `in ${s.place}` : 'no room listed');
          if (JSON.stringify(old.speakers || []) !== JSON.stringify(s.speakers || [])) d.push((s.speakers || []).length ? `speakers ${(s.speakers || []).map(x => name(people, x)).join(', ')}` : 'no speakers');
          for (const k of ['kind', 'text', 'status', 'group', 'track']) if ((old[k] || '') !== (s[k] || '')) d.push(k === 'text' ? 'new description' : `${k} ${s[k] || 'cleared'}`);
          if (!!old.required !== !!s.required) d.push(s.required ? 'everyone should come' : 'optional');
          if (old.was && !s.was) d.push('no longer marked moved');
          st.sessions[st.sessions.indexOf(old)] = s;
          out.push(d.length ? `${label(old)}: ${d.join('; ')}` : `No change to ${label(s)}`);
        } else {
          if (src.id != null && !ID.test(String(src.id))) throw new Error(`a session id can only use letters, digits, - and _ (got ${src.id})`);
          const s = sessionFields(src, { id: src.id != null ? String(src.id) : uid('s-'), speakers: [], kind: 'talk', end: '' });
          checkSession(s); st.sessions.push(s); out.push(`Added ${label(s)}`);
        }
        break;
      }
      case 'session.delete': {
        const s = find(op.id); st.sessions = st.sessions.filter(x => x !== s); st.ones = st.ones.filter(o => o.session !== s.id);
        if (st.sgd) delete st.sgd[s.id]; if (st.sgdPicks) delete st.sgdPicks[s.id];
        out.push(`Deleted ${label(s)}`); break;
      }
      case 'session.cancel': { const s = find(op.id); s.status = op.cancelled === false ? '' : 'cancelled'; out.push(`${s.status ? 'Cancelled' : 'Restored'} ${label(s)}`); break; }
      case 'schedule.shift': {
        // Push (or pull) everything on a day from a time onward, e.g. "lunch ran long, slide the afternoon 15 min"
        if (!DAYS.includes(op.day) || !HHMM.test(op.from) || !Number.isInteger(op.minutes) || Math.abs(op.minutes) > 240) throw new Error('schedule.shift needs day, from (HH:MM) and whole minutes (±240)');
        const except = Array.isArray(op.except) ? op.except : [];
        const moved = st.sessions.filter(s => s.day === op.day && toMin(s.start) >= toMin(op.from) && !except.includes(s.id));
        for (const s of moved) {
          const old = { ...s }, ns = toMin(s.start) + op.minutes; if (ns < 0 || ns >= 24 * 60) throw new Error(`shifting ${s.title} leaves the day`);
          s.start = fromMin(ns);
          if (s.end) {   // ends may run past midnight, but only into the small hours
            let e = toMin(s.end) + (overnight(old) ? 1440 : 0) + op.minutes;
            if (e >= 1440 && !(ns >= 17 * 60 && e - 1440 <= 360)) e = 1439;
            s.end = fromMin(e % 1440);
          }
          if (!bool(op.quiet)) markMoved(st, old, s);
        }
        out.push(`Shifted ${moved.length} sessions on ${DAYNAME[op.day]} from ${fmt(op.from)} by ${op.minutes > 0 ? '+' : ''}${op.minutes} min`);
        break;
      }
      case 'ones.set': {
        const s = find(op.session); if (s.kind !== 'ones') throw new Error(`${s.title} is not a 1:1 round`);
        const pairs = (Array.isArray(op.pairs) ? op.pairs : []).map(p => Array.isArray(p) ? { a: p[0], b: p[1], c: p[2] || '', spot: p[3] || '' } : (p || {}));
        const seen = new Set();
        for (const p of pairs) for (const x of [p.a, p.b, p.c].filter(Boolean)) { if (seen.has(x)) throw new Error(`${name(people, x)} is in two pairs in ${s.title}`); seen.add(x); }
        st.ones = st.ones.filter(o => o.session !== s.id).concat(pairs.map(p => ({ id: uid('o-'), session: s.id, a: pid(p.a), b: pid(p.b), c: p.c ? pid(p.c) : '', spot: clean(p.spot, 120), ...(bool(p.locked) ? { locked: true } : {}) })));
        out.push(`Set ${pairs.length} pairings for ${s.title}`);
        break;
      }
      case 'ones.pair': {
        const s = find(op.session); if (s.kind !== 'ones') throw new Error(`${s.title} is not a 1:1 round`);
        if (pid(op.a) === pid(op.b)) throw new Error('a pair needs two different people');
        const involved = new Set([op.a, op.b]);
        const dropped = st.ones.filter(o => o.session === s.id && (involved.has(o.a) || involved.has(o.b) || involved.has(o.c)));
        st.ones = st.ones.filter(o => !dropped.includes(o)).concat([{ id: uid('o-'), session: s.id, a: pid(op.a), b: pid(op.b), c: '', spot: clean(op.spot, 120) }]);
        out.push(`Paired ${name(people, op.a)} with ${name(people, op.b)} for ${s.title}${dropped.length ? ` (replacing ${dropped.length} pairing${dropped.length > 1 ? 's' : ''})` : ''}`);
        break;
      }
      case 'ones.unpair': {
        const s = find(op.session), before = st.ones.length;
        st.ones = st.ones.filter(o => !(o.session === s.id && [o.a, o.b, o.c].includes(op.person)));
        out.push(`Removed ${name(people, op.person)} from ${before - st.ones.length} pairing(s)`);
        break;
      }
      case 'careerdoc.set': {   // an attendee's own career doc: only they and the organizers ever see it
        const docs = st.careerDocs = st.careerDocs || {}, who = pid(op.person), url = String(op.url || '').trim();
        if (url && !isUrl(url)) throw new Error('That doesn’t look like a link. Paste the whole thing, starting with https://');
        if (url) docs[who] = { url, at: Date.now() }; else delete docs[who];
        out.push(`${name(people, who)} ${url ? 'saved' : 'removed'} their career doc link`); break;
      }
      case 'ones.pairAll': {
        const open = pairAll(st, people, ctx.days || []);
        out.push(open.length ? `Paired everyone for ${open.map(s => s.title).join(', ')}` : 'No 1:1 rounds left to pair'); break;
      }
      case 'ones.request': {
        const reqs = st.oneReqs = st.oneReqs || {}, who = pid(op.person), mine = reqs[who] || [];
        if (op.on === false) {
          reqs[who] = mine.filter(x => x !== op.target); if (!reqs[who].length) delete reqs[who];
          out.push(`${name(people, who)} cancelled a 1:1 request`); break;
        }
        if (pid(op.target) === who) throw new Error('You can’t request a 1:1 with yourself.');
        if (!mine.includes(op.target)) reqs[who] = [...mine, op.target];   // no cap on open requests (lifted 2026-11-14)
        out.push(`${name(people, who)} requested a 1:1 with ${name(people, op.target)}`); break;
      }
      case 'ones.honor': {
        const s = find(op.session); if (s.kind !== 'ones') throw new Error(`${s.title} is not a 1:1 round`);
        st.onesHonored = { ...(st.onesHonored || {}), [s.id]: Date.now() };
        const { made, repeats } = honorRequests(st, s);
        if (made.length) out.push(`Requests for ${s.title}: paired ${made.map(([a, b]) => `${name(people, a)} with ${name(people, b)}`).join(', ')}`);
        if (repeats.length) out.push(`To make that work, ${repeats.map(([a, b]) => `${name(people, a)} and ${name(people, b)}`).join(', ')} meet a second time`);
        break;
      }
      case 'ones.spot': { const o = st.ones.find(x => x.id === op.id); if (!o) throw new Error('no such pairing'); o.spot = clean(op.spot, 120); out.push(`Set the spot for a pairing to ${o.spot || 'their choice'}`); break; }
      case 'announce': {
        const text = clean(op.text, 600); if (!text) throw new Error('empty announcement');
        st.announcements.unshift({ id: uid('a-'), at: when(op.at), text, pinned: bool(op.pinned), by: clean(op.by, 80) });
        st.announcements = st.announcements.slice(0, 60);
        out.push(`Announced: ${text}`); break;
      }
      case 'announce.delete': { const a = st.announcements.find(x => x.id === op.id); if (!a) throw new Error('no such announcement'); st.announcements = st.announcements.filter(x => x !== a); out.push(`Removed the announcement “${a.text.slice(0, 60)}”`); break; }
      case 'announce.pin': { const a = st.announcements.find(x => x.id === op.id); if (!a) throw new Error('no such announcement'); a.pinned = bool(op.pinned); out.push(`${a.pinned ? 'Pinned' : 'Unpinned'} “${a.text.slice(0, 60)}”`); break; }
      case 'settings.set': {
        if (!SETTABLE.has(op.path)) throw new Error(`can't set ${op.path}`);
        const val = settingValue(op.path, op.value, pid);
        const [a, b] = op.path.split('.'); if (b) { st.settings[a] = st.settings[a] || {}; st.settings[a][b] = val; } else st.settings[a] = val;
        out.push(`Set ${op.path}`); break;
      }
      case 'settings.toggle': {   // tick one person on or off, so two organizers' open tabs can't undo each other's ticks
        if (!['ch.ids', 'contacts', 'careerNag'].includes(op.path)) throw new Error('settings.toggle works on ch.ids, contacts and careerNag');
        const [a, b] = op.path.split('.'), on = op.on !== false;
        const cur = new Set((b ? (st.settings[a] || {})[b] : st.settings[a]) || []);
        if (on) cur.add(pid(op.value)); else cur.delete(op.value);
        if (b) { st.settings[a] = st.settings[a] || {}; st.settings[a][b] = [...cur]; } else st.settings[a] = [...cur];
        out.push(`${on ? 'Added' : 'Removed'} ${name(people, op.value)} ${on ? 'to' : 'from'} ${a === 'ch' ? 'community health' : a === 'careerNag' ? 'the career doc reminder list' : 'the on-site contacts'}`); break;
      }
      case 'person.set': {
        const cur = st.people[pid(op.person)] || {};
        for (const [k, v] of Object.entries(op.fields || {})) {
          if (!PERSON_FIELDS[k]) throw new Error(`can't set ${k} on a person (only ${Object.keys(PERSON_FIELDS).join(', ')})`);
          const val = v === null || v === '' || v === false ? null : PERSON_FIELDS[k](v, st);
          if (val == null || val === '' || val === false || (Array.isArray(val) && !val.length)) delete cur[k]; else cur[k] = val;
        }
        if (Object.keys(cur).length) st.people[op.person] = cur; else delete st.people[op.person];
        out.push(`Updated ${name(people, op.person)}: ${Object.keys(op.fields || {}).join(', ')}`); break;
      }
      case 'rooms.set': {   // { assignments: { pid: 'Room 4' | '' } }
        let n = 0;
        for (const [p, room] of Object.entries(op.assignments || {})) {
          const cur = st.people[pid(p)] || {}; if (room) cur.room = clean(room, 60); else delete cur.room;
          if (Object.keys(cur).length) st.people[p] = cur; else delete st.people[p]; n++;
        }
        out.push(`Set rooms for ${n} ${n === 1 ? 'person' : 'people'}`); break;
      }
      case 'sgd.set': {   // small-group discussion topics for one round: [{host, title, place}]
        const s = find(op.session); if (s.kind !== 'sgd') throw new Error(`${s.title} is not a small-group round`);
        st.sgd = st.sgd || {}; st.sgdPicks = st.sgdPicks || {};
        const old = st.sgd[s.id] || [];
        st.sgd[s.id] = (op.topics || []).filter(t => t && (t.title || t.host)).map(t => {
          const keep = old.find(o => (t.id && o.id === t.id) || (o.title === t.title && o.host === t.host));
          return { id: keep ? keep.id : uid('t-'), host: clean(t.host, 120), title: clean(t.title, 200), place: clean(t.place, 80) };
        });
        const ids = new Set(st.sgd[s.id].map(t => t.id)), picks = st.sgdPicks[s.id] || {};
        for (const k of Object.keys(picks)) if (!ids.has(picks[k])) delete picks[k];
        out.push(`Set ${st.sgd[s.id].length} topics for ${s.title}`); break;
      }
      case 'sgd.add': {   // one more topic: { session, topic: { host, title, place } }
        const s = find(op.session); if (s.kind !== 'sgd') throw new Error(`${s.title} is not a small-group round`);
        const t = op.topic || {}, title = clean(t.title, 200); if (!title) throw new Error('a topic needs a title');
        st.sgd = st.sgd || {}; const list = st.sgd[s.id] = st.sgd[s.id] || [];
        if (list.some(x => x.title.toLowerCase() === title.toLowerCase())) throw new Error(`${s.title} already has “${title}”`);
        list.push({ id: uid('t-'), host: clean(t.host, 120), title, place: clean(t.place, 80) });
        out.push(`Added “${title}”${t.host ? ` (${name(people, t.host)})` : ''} to ${s.title}`); break;
      }
      case 'sgd.remove': {   // { session, topic: topic id or its exact title }; clears anyone who had picked it
        const s = find(op.session), list = (st.sgd || {})[s.id] || [], key = String(op.topic || '').trim().toLowerCase();
        const t = list.find(x => x.id === op.topic) || list.find(x => x.title.toLowerCase() === key);
        if (!t) throw new Error(`${s.title} has no topic “${op.topic}”`);
        st.sgd[s.id] = list.filter(x => x !== t);
        const picks = (st.sgdPicks || {})[s.id] || {}; let n = 0;
        for (const k of Object.keys(picks)) if (picks[k] === t.id) { delete picks[k]; n++; }
        out.push(`Removed “${t.title}” from ${s.title}${n ? ` (${n} sign-up${n > 1 ? 's' : ''} cleared)` : ''}`); break;
      }
      case 'sgd.pick': {
        const s = find(op.session); st.sgdPicks = st.sgdPicks || {}; const picks = st.sgdPicks[s.id] = st.sgdPicks[s.id] || {};
        if (op.topic && !((st.sgd || {})[s.id] || []).some(t => t.id === op.topic)) throw new Error('no such topic');
        if (op.topic) picks[pid(op.person)] = op.topic; else delete picks[op.person];
        out.push(`${name(people, op.person)} ${op.topic ? 'picked a topic' : 'cleared their pick'} for ${s.title}`); break;
      }
      case 'draft': st.draft = bool(op.value); out.push(st.draft ? 'Marked the schedule as a draft' : 'Published the schedule (changes now show as moved)'); break;
      case 'checkin': {
        const leg = op.leg === 'back' ? 'back' : 'out'; st.checkin = st.checkin || {}; st.checkin[leg] = st.checkin[leg] || {};
        if (op.on) st.checkin[leg][pid(op.person)] = Date.now(); else delete st.checkin[leg][op.person];
        out.push(`${op.on ? 'Checked in' : 'Unchecked'} ${name(people, op.person)} (${leg})`); break;
      }
      // Someone who dropped out. The sync keeps registrations from people who aren't on the roster, so it
      // checks this list and leaves them off; the Airtable sync adds people here when they leave the roster.
      case 'person.drop': {   // { person } from this weekend's list, or { name, emails } from the sync
        const p = op.person ? people.find(x => x.id === pid(op.person)) : { name: clean(op.name, 120), _emails: op.emails || [] };
        const key = nameKey(p.name); if (!key) throw new Error('missing name');
        const emails = [...new Set([p._email, ...(p._emails || [])].map(normEmail).filter(Boolean))];
        st.dropped = (st.dropped || []).filter(d => d.key !== key);
        st.dropped.push({ key, name: p.name, emails, at: Date.now() });
        out.push(`Dropped ${p.name} from this weekend`); break;
      }
      case 'person.undrop': {   // { key } or { name }
        const key = op.key || nameKey(op.name || ''), d = (st.dropped || []).find(x => x.key === key);
        if (!d) throw new Error(`no one called ${op.name || op.key} is on the dropped list`);
        st.dropped = st.dropped.filter(x => x !== d);
        out.push(`Brought back ${d.name}`); break;
      }
      default: throw new Error(`unknown op ${op.op}`);
    }
  }
  st.sessions.sort((a, b) => DAYS.indexOf(a.day) - DAYS.indexOf(b.day) || toMin(a.start) - toMin(b.start));
  return out;
}
const name = (people, id) => (people.find(p => p.id === id) || {}).name || id;
