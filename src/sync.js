// Airtable -> people snapshot for each weekend. Runs on the cron and from the admin "Sync now" button.
// Sources, in order of authority:
//   Workshops."Roster (participants & organizers)"  who is coming (links to Application rows)
//   Application                                      name, school, AIST/MAIA, organizer or participant
//   Workshop Participation + Speakers                confirmed speakers for that weekend
//   W1/W2/W3 LF (the registration form)              photo, pronouns and the public profile answers,
//                                                    bus choice, room number, dietary needs
//   CRM Directory (AIST)                             headshot + short bio for members who opted in to
//                                                    Names & Faces, until they upload a photo on the form
// Only the fields listed here are read. Health answers on the form are never copied.
import { WORKSHOPS, WIDS } from './seed.js';
import { normEmail, nameKey } from './util.js';

const AT = 'https://api.airtable.com/v0/';
async function list(env, base, table, params = {}) {
  const out = []; let offset;
  do {
    const u = new URL(AT + base + '/' + encodeURIComponent(table));
    for (const [k, v] of Object.entries(params)) (Array.isArray(v) ? v : [v]).forEach(x => u.searchParams.append(k, x));
    u.searchParams.set('pageSize', '100'); if (offset) u.searchParams.set('offset', offset);
    const r = await fetch(u, { headers: { Authorization: 'Bearer ' + env.AIRTABLE_API_KEY } });
    if (!r.ok) throw new Error(`Airtable ${r.status} on ${table}: ${(await r.text()).slice(0, 200)}`);
    const j = await r.json(); out.push(...j.records); offset = j.offset;
  } while (offset);
  return out;
}
const byIds = async (env, base, table, ids, fields) => {
  const out = [];
  for (let i = 0; i < ids.length; i += 40) {
    const chunk = ids.slice(i, i + 40);
    out.push(...await list(env, base, table, { filterByFormula: `OR(${chunk.map(id => `RECORD_ID()='${id}'`).join(',')})`, 'fields[]': fields }));
  }
  return out;
};

const first = (f, ...names) => {
  for (const n of names) {
    const keys = Object.keys(f), k = keys.find(x => x === n) || keys.find(x => x.startsWith(n));
    if (k && f[k] != null && f[k] !== '') return f[k];
  }
  return null;
};
const txt = (v, max = 600) => v == null ? '' : String(Array.isArray(v) ? v.join(', ') : (typeof v === 'object' ? v.name || '' : v)).trim().slice(0, max);
const sel = v => v == null ? '' : (typeof v === 'object' ? v.name || '' : String(v));
const photoOf = att => {
  const a = Array.isArray(att) ? att.find(x => /^image\//.test(x.type || '') || /\.(jpe?g|png|webp|heic|gif)$/i.test(x.filename || '')) : null;
  if (!a) return null;
  return { id: a.id, url: (a.thumbnails && (a.thumbnails.large || a.thumbnails.full) || a).url };
};
function busOf(choice, method) {
  const c = sel(choice);
  if (/harvard/i.test(c)) return 'harvard';
  if (/\bmit\b/i.test(c)) return 'mit';
  if (/neither/i.test(sel(method))) return 'none';
  return '';
}
// "Harvard sophomore", "CMU graduate student", "MIT (MAIA)" for organizers.
function orgLine(app) {
  const raw = sel(app.University);
  let uni = !raw || /^other/i.test(raw) ? (txt(app['School (filled in)'], 80) || txt(app['University/Student Status (other)'], 80)) : raw;
  const group = sel(app['AIS Group Affiliation']).replace('Not affiliated with AIST or MAIA', '');
  if (!uni && group === 'CBAI') return 'CBAI';
  if (app.Role === 'Organizer') return uni ? `${uni}${group ? ` (${group})` : ''}` : group;
  const status = sel(app['Student Status']);
  const st = status && !/not a student/i.test(status) ? status.toLowerCase() : '';
  return uni && st ? `${uni} ${st}` : uni || (st ? st.charAt(0).toUpperCase() + st.slice(1) : '');
}

export async function syncAll(env, hub) {
  const B = env.AIRTABLE_BASE;
  const report = {};
  const workshops = await byIds(env, B, 'Workshops', WIDS.map(w => WORKSHOPS[w].record), ['Workshop', 'Roster (participants & organizers)', 'Workshop Participation']);
  const recOf = Object.fromEntries(workshops.map(r => [r.id, r.fields]));
  const rosterIds = [...new Set(workshops.flatMap(r => r.fields['Roster (participants & organizers)'] || []))];
  const apps = await byIds(env, B, 'Application', rosterIds, ['Name', 'Email', 'University', 'School (filled in)', 'University/Student Status (other)',
    'Student Status', 'AIS Group Affiliation', 'Role', 'Phone number', 'Member or intro fellow']);
  const appById = Object.fromEntries(apps.map(r => [r.id, r.fields]));
  const partIds = [...new Set(workshops.flatMap(r => r.fields['Workshop Participation'] || []))];
  const parts = await byIds(env, B, 'Workshop Participation', partIds, ['Speaker', 'Workshop', 'Speaking Format', 'Attendance', 'Invitation Status']);
  const spIds = [...new Set(parts.flatMap(p => p.fields.Speaker || []))];
  const speakers = spIds.length ? await byIds(env, B, 'Speakers', spIds, ['Speaker', 'Email', 'Alternate emails', 'Affiliation', 'Talk', 'Phone']) : [];
  const spById = Object.fromEntries(speakers.map(r => [r.id, r.fields]));

  // AIST members who opted in to Names & Faces: their CRM headshot and bio fill gaps until the form has them.
  let crm = {};
  try {
    const rows = await list(env, env.CRM_BASE, env.CRM_DIRECTORY_TABLE, { filterByFormula: `{Names & Faces opt-in}='Yes, include me'`, 'fields[]': ['Name', 'Email', 'Headshot', 'Short bio'] });
    for (const r of rows) {
      const e = normEmail(r.fields.Email), k = nameKey(r.fields.Name);
      const v = { photo: photoOf(r.fields.Headshot), bio: txt(r.fields['Short bio'], 1500) };
      if (e) crm['e:' + e] = v; if (k) crm['n:' + k] = v;
    }
  } catch (e) { report.crmError = String(e.message || e); }

  for (const w of WIDS) {
    const W = WORKSHOPS[w], wrec = workshops.find(r => r.id === W.record);
    if (!wrec) { report[w] = 'workshop record missing'; continue; }
    const lf = await list(env, B, W.lf, {});
    // People sometimes send the form twice. Keep each email's latest answers (including a later "no, not coming").
    const latest = [], byMail = {};
    for (const r of lf.map(r => ({ id: r.id, at: Date.parse(r.createdTime) || 0, f: r.fields })).sort((a, b) => a.at - b.at)) {
      const e = normEmail(r.f.Email);
      if (e && byMail[e] != null) latest[byMail[e]] = r; else { if (e) byMail[e] = latest.length; latest.push(r); }
    }
    const lfRows = latest.filter(r => !/^no$/i.test(sel(first(r.f, 'Are you joining the retreat'))));
    const lfByEmail = {}, lfByName = {};
    for (const r of lfRows) { const e = normEmail(r.f.Email); if (e) lfByEmail[e] = r; const k = nameKey(r.f.Name); if (k) lfByName[k] = r; }
    const used = new Set();
    const findLf = (emails, name) => {
      for (const e of emails.map(normEmail).filter(Boolean)) if (lfByEmail[e] && !used.has(lfByEmail[e].id)) return lfByEmail[e];
      const k = nameKey(name); return k && lfByName[k] && !used.has(lfByName[k].id) ? lfByName[k] : null;
    };
    const people = [];
    const fromLf = (p, r, emails) => {
      const f = r ? r.f : {};
      if (r) used.add(r.id);
      const c = crm['e:' + emails.map(normEmail).find(e => crm['e:' + e])] || crm['n:' + nameKey(p.name)] || null;
      const photo = photoOf(first(f, 'Please upload a photo')) || (c && c.photo) || null;
      Object.assign(p, {
        pron: txt(first(f, 'What are your preferred pronouns'), 40),
        bio: txt(first(f, 'Bio'), 3000) || (c && c.bio) || p.bio || '',
        ask: txt(first(f, 'Ask me about'), 2000), help: txt(first(f, 'How can you help other participants'), 3000),
        needs: txt(first(f, 'How can others help you'), 3000), contact: txt(first(f, 'What are good ways for other participants to contact you'), 500),
        career: txt(first(f, 'Career goals'), 2000),
        _photo: photo, _lf: r ? r.id : null, _email: emails.map(normEmail).filter(Boolean)[0] || normEmail(f.Email),
        _emails: [...new Set([...emails, f.Email].map(normEmail).filter(Boolean))],
        _names: [...new Set([p.name, txt(f.Name, 120)].filter(Boolean))],
        _phone: txt(first(f, "What's your phone number")) || p._phone || '',
        _bus: busOf(first(f, 'Bus choice'), first(f, 'Transportation methods')), _busRaw: sel(first(f, 'Bus choice')),
        _room: first(f, 'Room assignment') != null ? String(first(f, 'Room assignment')) : '',
        _diet: [txt(first(f, 'Do you have any dietary restrictions')).replace(/Other \(this will bring up a text box\)/, '').replace(/^None$/, ''), txt(first(f, 'Dietary Restrictions or allergies'))].filter(Boolean).join('; '),
        _times: txt(first(f, 'What times do you arrive/depart', 'Which days/times are you planning'), 300),
        _lodging: txt(first(f, 'What are your lodging preferences'), 300), _roommate: txt(first(f, 'Is there anyone you would like to room with'), 200),
        _registered: !!r,
      });
      people.push(p);
    };
    for (const id of wrec.fields['Roster (participants & organizers)'] || []) {
      const a = appById[id]; if (!a) continue;
      const role = a.Role === 'Organizer' ? 'organizer' : 'participant';
      fromLf({ id, name: txt(a.Name, 120), role, org: orgLine(a), group: sel(a['AIS Group Affiliation']), _phone: txt(a['Phone number']) },
        findLf([a.Email], a.Name), [a.Email]);
    }
    for (const pid of wrec.fields['Workshop Participation'] || []) {
      const p = parts.find(x => x.id === pid); if (!p) continue;
      const status = sel(p.fields['Invitation Status']);
      if (!/confirmed|sent reg form/i.test(status)) continue;
      const sid = (p.fields.Speaker || [])[0], s = spById[sid]; if (!s) continue;
      if (people.some(x => x.id === sid)) continue;
      const emails = [s.Email, ...String(s['Alternate emails'] || '').split(/[,\s;]+/)];
      const att = sel(p.fields.Attendance), fmt = sel(p.fields['Speaking Format']).trim();
      fromLf({ id: sid, name: txt(s.Speaker, 120), role: 'speaker', org: txt(s.Affiliation, 120), talk: txt(s.Talk, 300), _phone: txt(s.Phone),
        note: [/virtual/i.test(fmt) ? 'Joining virtually' : '', /saturday only/i.test(att) ? 'Here Saturday only' : /session only/i.test(att) ? 'Here for their session' : ''].filter(Boolean).join('. '),
        _virtual: /virtual/i.test(fmt) || undefined, _satOnly: /saturday only/i.test(att) || undefined, _sessionOnly: /session only/i.test(att) || undefined },
        findLf(emails, s.Speaker), emails);
    }
    // People who left the roster since the last sync go on the weekend's dropped list, so their registration form
    // doesn't bring them back below. Anyone back on the roster comes off it. A sudden mass exodus is more likely
    // an Airtable hiccup than real, so that is reported instead of acted on.
    const named = new Set(people.flatMap(p => p._names || [p.name]).map(nameKey));
    const ids = new Set(people.map(p => p.id)), mails = new Set(people.flatMap(p => p._emails || []));
    const prev = (await hub.people(w)).people;
    let st = await hub.workshop(w);
    const gone = prev.filter(p => !p._unmatched && !ids.has(p.id) && !(p._names || [p.name]).some(n => named.has(nameKey(n))));
    const back = (st.dropped || []).filter(d => named.has(d.key) || d.emails.some(e => mails.has(e)));
    if (gone.length > Math.max(3, prev.length / 4)) { report[w + 'Dropped'] = `skipped: ${gone.length} people left the roster at once`; gone.length = 0; }
    const dropOps = [...gone.map(p => ({ op: 'person.drop', name: p.name, emails: p._emails || [p._email] })), ...back.map(d => ({ op: 'person.undrop', key: d.key }))];
    if (dropOps.length) { await hub.apply(w, dropOps, 'Airtable sync'); st = await hub.workshop(w); }
    const dropKeys = new Set((st.dropped || []).map(d => d.key)), dropMails = new Set((st.dropped || []).flatMap(d => d.emails));
    // Registrations that matched nobody on the roster: keep them (they registered for this weekend) but flag them for organizers.
    // A second form from someone already listed, under another email, is the same person, not a new one.
    for (const r of lfRows) {
      if (used.has(r.id) || named.has(nameKey(r.f.Name))) continue;
      if (dropKeys.has(nameKey(r.f.Name)) || dropMails.has(normEmail(r.f.Email))) continue;
      named.add(nameKey(r.f.Name));
      const role = /speaker/i.test(sel(first(r.f, 'Are you joining as a speaker', 'Will you be joining as'))) ? 'speaker' : /organizer/i.test(sel(first(r.f, 'Are you joining as a speaker', 'Will you be joining as'))) ? 'organizer' : 'participant';
      fromLf({ id: r.id, name: txt(r.f.Name, 120), role, org: '', _unmatched: true }, r, [r.f.Email]);
    }
    const order = { speaker: 0, organizer: 1, participant: 2 };
    people.sort((a, b) => order[a.role] - order[b.role] || a.name.localeCompare(b.name));
    const res = await hub.putPeople(w, people, { roster: (wrec.fields['Roster (participants & organizers)'] || []).length, registered: people.filter(p => p._registered).length });
    report[w] = { people: people.length, registered: people.filter(p => p._registered).length, photos: people.filter(p => p._photo).length, changed: res.changed };
  }
  return report;
}
