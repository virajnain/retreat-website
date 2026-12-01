// Ace's edits to the workshops Airtable base, through the portal so they use its key and land in the change log.
// Only the fields below can change, and select values must already exist (no typecast), so a slip can't invent new
// options. Each change records the old value, so the log says exactly what to put back.
import { WORKSHOPS } from './seed.js';

export const EDITABLE = {
  'Application': ['Final decision', 'Assigned workshop', 'Organizer weekends', 'Other Notes'],
  'Workshop Participation': ['Invitation Status', 'Attendance', 'Speaking Format', 'Attendance Notes'],
  'Speakers': ['Response status', 'Notes'],
  'Guest Tracker': ['Status', 'Workshops', 'Comms Status', 'Notes'],
};
const NAME = { 'Application': 'Name', 'Speakers': 'Speaker', 'Guest Tracker': 'Name', 'Workshop Participation': null };
const REC = /^rec[A-Za-z0-9]{14}$/;

async function at(env, path, init = {}) {
  const r = await fetch(`https://api.airtable.com/v0/${env.AIRTABLE_BASE}/${path}`, { ...init,
    headers: { Authorization: 'Bearer ' + env.AIRTABLE_API_KEY, 'content-type': 'application/json' } });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Airtable said no: ${body?.error?.message || body?.error?.type || r.status}`);
  return body;
}
const show = v => v == null || v === '' || (Array.isArray(v) && !v.length) ? '(empty)' : Array.isArray(v) ? v.join(', ') : String(v).slice(0, 80);

// { table, record, fields } -> one-line summaries for the log
export async function editRecord(env, { table, record, fields }) {
  if (!EDITABLE[table]) throw new Error(`Ace can only edit ${Object.keys(EDITABLE).join(', ')}.`);
  if (!REC.test(record || '')) throw new Error('record must be an Airtable record id (rec…).');
  const bad = Object.keys(fields || {}).filter(f => !EDITABLE[table].includes(f));
  if (!Object.keys(fields || {}).length || bad.length) throw new Error(`In ${table}, Ace can only change: ${EDITABLE[table].join(', ')}.`);
  const t = encodeURIComponent(table), before = (await at(env, `${t}/${record}`)).fields || {};
  await at(env, `${t}/${record}`, { method: 'PATCH', body: JSON.stringify({ fields }) });
  const who = NAME[table] ? before[NAME[table]] || record : record;
  return Object.keys(fields).map(f => `Airtable ${table} “${who}”: ${f} ${show(before[f])} → ${show(fields[f])}`);
}

// Add or take someone off a weekend's roster (the Workshops row's roster link). The portal picks it up on its next sync.
export async function setRoster(env, { workshop, application, add }) {
  const w = WORKSHOPS[workshop];
  if (!w) throw new Error('workshop must be W1, W2 or W3');
  if (!REC.test(application || '')) throw new Error('application must be an Application record id (rec…).');
  const field = 'Roster (participants & organizers)';
  const cur = ((await at(env, `Workshops/${w.record}`)).fields || {})[field] || [];
  const person = ((await at(env, `Application/${application}`)).fields || {}).Name || application;
  const next = add ? [...new Set([...cur, application])] : cur.filter(x => x !== application);
  if (next.length === cur.length) return [`Airtable roster: ${person} was already ${add ? 'on' : 'off'} the ${workshop} roster`];
  await at(env, `Workshops/${w.record}`, { method: 'PATCH', body: JSON.stringify({ fields: { [field]: next } }) });
  return [`Airtable roster: ${add ? 'added' : 'removed'} ${person} ${add ? 'to' : 'from'} ${workshop}`];
}
