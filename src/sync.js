// Google Sheets -> people for each weekend. Runs every 10 minutes and from the organizer page's "Sync now" button.
// Two ways to use it (src/config.js):
//   registration forms only   everyone who fills in a form (and doesn't answer "No" to attending) is on the list
//   roster + registrations    the roster tab decides who is coming; their registration adds photo, profile, room and so on
// A weekend can read several forms (students and speakers, say), each from its own sheet with its own role.
// Only the columns named in FORMS are read, so any other question on a form (health, for example) is never copied.
import { SHEET, WEEKENDS, FORMS } from './config.js';
import { WIDS } from './seed.js';
import { readTab, driveId } from './google.js';
import { normEmail, nameKey } from './util.js';

// The cell under the first heading that starts with `start` (ignoring case and spacing). '' when the form doesn't ask it.
function cellOf(row, start) {
  if (!start) return '';
  const want = start.toLowerCase().replace(/\s+/g, ' ').trim();
  const k = Object.keys(row).find(h => h.toLowerCase().replace(/\s+/g, ' ').trim().startsWith(want));
  return k ? row[k] : '';
}
const cut = (v, max = 600) => String(v || '').trim().slice(0, max);
const roleOf = v => /speaker/i.test(v) ? 'speaker' : /organi[sz]er/i.test(v) ? 'organizer' : 'participant';
const hex = async s => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map(b => b.toString(16).padStart(2, '0')).join('');
// A person's id has to stay the same from sync to sync (1:1 pairs and rooms point at it), so it comes from their email, or their name.
export const personId = async (email, name) => 'p-' + (await hex(normEmail(email) || 'name:' + nameKey(name))).slice(0, 12);

// A photo cell: a Google Form upload (a Drive link) or any https link to an image. Several uploads: the first one.
async function photoOf(v) {
  const first = String(v || '').split(/[,\s]+/).find(Boolean) || '';
  const d = driveId(first);
  if (d) return { id: 'd' + d, kind: 'drive', ref: d };
  if (/^https:\/\/\S+$/i.test(first)) return { id: 'u' + (await hex(first)).slice(0, 20), kind: 'url', ref: first };
  return null;
}
// Which bus stop someone picked, by the stop names in Settings. "No", "Driving myself" and the like mean no bus.
function busOf(answer, stops) {
  const a = String(answer || '').toLowerCase(); if (!a) return '';
  const hit = (stops || []).find(s => a.includes(String(s.name).toLowerCase()) || a === s.key);
  if (hit) return hit.key;
  return /^(no|none|not|n\/a)\b|driv|own way|my own|car\b/i.test(a) ? 'none' : '';
}

// The forms a weekend reads: those that name it, or every form without a weekend if it's the first weekend.
const formsFor = w => FORMS.map((f, i) => ({ ...f, i })).filter(f => f.weekend ? f.weekend === w : w === WIDS[0]);
// A form's answer to one of the named questions.
const ans = (r, k) => r ? cellOf(r, (FORMS[r._form].columns || {})[k]) : '';

export async function syncAll(env, hub) {
  if (!FORMS.length && !SHEET.id) throw new Error('Add your registration form to FORMS in src/config.js, then deploy again.');
  const missing = FORMS.find(f => !(f.sheet || SHEET.id));
  if (missing) throw new Error(`A form in src/config.js (tab “${missing.tab}”) has no sheet: set its sheet, or SHEET.id.`);
  const report = {};
  for (const w of WIDS) {
    const W = WEEKENDS[w];
    let st = await hub.workshop(w);
    const stops = ((st.settings || {}).bus || {}).stops || [];
    const rosterRows = W.rosterTab ? await readTab(env, SHEET.id, W.rosterTab) : null;

    // People sometimes send a form twice. Keep each email's latest answers on each form (including a later "no, not
    // coming"). Someone on two forms with the same email keeps the first form's answers.
    const regs = [];
    for (const f of formsFor(w)) {
      const latest = [], byMail = {};
      for (const r of await readTab(env, f.sheet || SHEET.id, f.tab)) {
        r._form = f.i;
        const e = normEmail(ans(r, 'email'));
        if (e && byMail[e] != null) latest[byMail[e]] = r; else { if (e) byMail[e] = latest.length; latest.push(r); }
      }
      regs.push(...latest.filter(r => cut(ans(r, 'name')) && !/^no\b/i.test(ans(r, 'attending'))));
    }
    const regByEmail = {}, regByName = {};
    for (const r of regs) { const e = normEmail(ans(r, 'email')); if (e && !regByEmail[e]) regByEmail[e] = r; const k = nameKey(ans(r, 'name')); if (!regByName[k]) regByName[k] = r; }
    const used = new Set();
    const findReg = (email, name) => {
      const e = normEmail(email); if (e && regByEmail[e] && !used.has(regByEmail[e])) return regByEmail[e];
      const k = nameKey(name); return k && regByName[k] && !used.has(regByName[k]) ? regByName[k] : null;
    };

    const people = [];
    const add = async (base, r) => {
      const f = k => ans(r, k), form = r ? FORMS[r._form] : {};
      if (r) used.add(r);
      // The form's extra questions, in the order the config lists them: [{ label, text }]
      const more = Object.entries(form.extra || {}).map(([label, col]) => ({ label: cut(label, 80), text: cut(cellOf(r, col), 2000) })).filter(x => x.text);
      const emails = [...new Set([base.email, f('email')].map(normEmail).filter(Boolean))];
      people.push({
        id: await personId(emails[0], base.name), name: cut(base.name, 120), role: base.role || form.role || roleOf(f('role')), org: cut(base.org || f('affiliation'), 120),
        pron: cut(f('pronouns'), 40), bio: cut(f('bio'), 3000), ask: cut(f('ask'), 2000), help: cut(f('help'), 3000), needs: cut(f('needs'), 3000),
        contact: cut(f('contact'), 500), more: more.length ? more : undefined, note: base.note || undefined,
        _photo: await photoOf(f('photo')), _email: emails[0] || '', _emails: emails,
        _names: [...new Set([base.name, f('name')].map(n => cut(n, 120)).filter(Boolean))],
        _phone: cut(base.phone || f('phone'), 40), _bus: busOf(f('bus'), stops), _busRaw: cut(f('bus'), 120),
        _room: cut(f('room'), 60), _diet: cut(f('diet'), 300).replace(/^(none|no|n\/a|nope)\.?$/i, ''),
        _lodging: cut(f('lodging'), 300), _roommate: cut(f('roommate'), 200),
        _registered: !!r, _form: r ? r._form : undefined, ...(base.unmatched ? { _unmatched: true } : {}),
      });
    };

    const Q = SHEET.roster, dropKeys = new Set((st.dropped || []).map(d => d.key)), dropMails = new Set((st.dropped || []).flatMap(d => d.emails));
    const isDropped = (name, email) => dropKeys.has(nameKey(name)) || dropMails.has(normEmail(email));
    if (rosterRows) {
      for (const row of rosterRows) {
        const name = cut(cellOf(row, Q.name)); if (!name) continue;
        const email = cellOf(row, Q.email), role = cellOf(row, Q.role);
        await add({ name, email, role: role ? roleOf(role) : '', org: cellOf(row, Q.affiliation), phone: cellOf(row, Q.phone) }, findReg(email, name));
      }
      // People who left the roster since the last sync go on the weekend's dropped list, so their registration doesn't
      // bring them back below. Anyone back on the roster comes off it. A sudden mass exodus is more likely a mistake
      // in the sheet than real, so that is reported instead of acted on.
      const named = new Set(people.flatMap(p => p._names).map(nameKey)), ids = new Set(people.map(p => p.id)), mails = new Set(people.flatMap(p => p._emails));
      const prev = (await hub.people(w)).people;
      const gone = prev.filter(p => !p._unmatched && !ids.has(p.id) && !(p._names || [p.name]).some(n => named.has(nameKey(n))));
      const back = (st.dropped || []).filter(d => named.has(d.key) || d.emails.some(e => mails.has(e)));
      if (gone.length > Math.max(3, prev.length / 4)) { report[w + 'Dropped'] = `skipped: ${gone.length} people left the roster at once`; gone.length = 0; }
      const ops = [...gone.map(p => ({ op: 'person.drop', name: p.name, emails: p._emails || [p._email] })), ...back.map(d => ({ op: 'person.undrop', key: d.key }))];
      if (ops.length) { await hub.apply(w, ops, 'Sheet sync'); st = await hub.workshop(w); dropKeys.clear(); dropMails.clear(); (st.dropped || []).forEach(d => { dropKeys.add(d.key); d.emails.forEach(e => dropMails.add(e)); }); }
      // Registrations that matched nobody on the roster: keep them (they registered) but flag them for organizers.
      for (const r of regs) {
        const name = ans(r, 'name');
        if (used.has(r) || named.has(nameKey(name)) || isDropped(name, ans(r, 'email'))) continue;
        named.add(nameKey(name));
        await add({ name, unmatched: true }, r);
      }
    } else {
      for (const r of regs) { const name = ans(r, 'name'); if (!isDropped(name, ans(r, 'email'))) await add({ name }, r); }
    }

    // Two rows for one person (same email, or same name with no email) would share an id: keep the first.
    const seen = new Set(), list = people.filter(p => !seen.has(p.id) && seen.add(p.id));
    const order = { speaker: 0, organizer: 1, participant: 2 };
    list.sort((a, b) => order[a.role] - order[b.role] || a.name.localeCompare(b.name));
    const res = await hub.putPeople(w, list, { roster: rosterRows ? rosterRows.length : null, registered: list.filter(p => p._registered).length });
    report[w] = { people: list.length, registered: list.filter(p => p._registered).length, photos: list.filter(p => p._photo).length, changed: res.changed };
  }
  return report;
}
