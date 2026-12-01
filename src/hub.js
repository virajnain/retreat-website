// One Durable Object holds everything organizers edit, so Ace and the admin page never overwrite each
// other: per-workshop state (w:W1), the people snapshot synced from Airtable (p:W1), a change log, and a
// version counter that every attendee's page polls.
import { DurableObject } from 'cloudflare:workers';
import { seedWorkshop, workshopMeta, WIDS, CAREER_NAG_SEED } from './seed.js';
import { applyOps, canOne, roundCutoff, roundStart } from './ops.js';
import { demoPeople } from './demo-people.js';

const HISTORY = 80;                 // undoable changes kept per weekend
const FILE_CHUNK = 1024 * 1024;
const ATTENDEE_KEYS = new Set(['checkin', 'sgdPicks', 'oneReqs', 'onesHonored', 'careerDocs']);

export class Hub extends DurableObject {
  async version() { return (await this.ctx.storage.get('v')) || 1; }
  async bump() { const v = (await this.version()) + 1; await this.ctx.storage.put('v', v); return v; }

  async workshop(w) {
    if (!WIDS.includes(w)) throw new Error('unknown workshop ' + w);
    let st = await this.ctx.storage.get('w:' + w);
    if (!st) { st = seedWorkshop(w); await this.ctx.storage.put('w:' + w, st); }
    return this.seedCareerNag(w, st);
  }
  // One time per weekend: the career doc reminder list from CAREER_NAG_SEED, as a logged (and undoable) settings.set.
  // Waits for the first Airtable sync, skips anyone not on the weekend's list, and never runs again after that,
  // even if an undo or reset later removes the setting.
  async seedCareerNag(w, st) {
    const seed = CAREER_NAG_SEED[w], flag = 'seeded:careerNag:' + w;
    if (!seed || 'careerNag' in (st.settings || {}) || await this.ctx.storage.get(flag)) return st;
    const { people } = await this.people(w); if (!people.length) return st;
    const known = new Set(people.map(p => p.id)), ids = seed.filter(id => known.has(id));
    await this.ctx.storage.put(flag, true);
    if (!ids.length) return st;   // e.g. the preview copy's invented people: nothing to remind, nothing to log
    const next = structuredClone(st), changes = applyOps(next, [{ op: 'settings.set', path: 'careerNag', value: ids }], people);
    if (ids.length < seed.length) changes.push(`${seed.length - ids.length} of the listed people aren’t on this weekend’s list, so they were left off`);
    await this.commit(w, st, next, 'Career doc reminder setup', changes.map(c => c === 'Set careerNag' ? `Turned on the career doc reminder for ${ids.length} people` : c));
    return next;
  }
  async people(w) { return (await this.ctx.storage.get('p:' + w)) || { people: [], at: 0 }; }

  // Everything a page needs in one call: state + synced people + version.
  async read(w) { const [st, pp, v] = await Promise.all([this.workshop(w), this.people(w), this.version()]); return { st, pp, v }; }

  async apply(w, ops, actor = 'someone') {
    const before = await this.workshop(w), st = structuredClone(before);
    const pp = await this.people(w);
    const changes = applyOps(st, ops, pp.people, { days: workshopMeta(w).days });     // throws on any bad op; nothing is saved
    // A dropped person leaves the lists now, not at the next sync.
    const gone = new Set(ops.filter(o => o.op === 'person.drop' && o.person).map(o => o.person));
    if (gone.size) await this.ctx.storage.put('p:' + w, { ...pp, people: pp.people.filter(p => !gone.has(p.id)) });
    if (ops.some(o => o.op === 'announce')) st.announcements.forEach(a => { if (!a.by) a.by = actor; });
    return this.commit(w, before, st, actor, changes);
  }

  // Saves a workshop and remembers what it replaced, so any edit from the admin page or Ace can be undone.
  async commit(w, before, st, actor, changes) {
    await this.ctx.storage.put('w:' + w, st);
    const v = await this.bump();
    const log = (await this.ctx.storage.get('log')) || [];
    if (changes.length) {
      const id = ((await this.ctx.storage.get('hseq')) || 0) + 1, undo = {}, idx = (await this.ctx.storage.get('hidx:' + w)) || [];
      for (const k of new Set([...Object.keys(before), ...Object.keys(st)])) if (JSON.stringify(before[k]) !== JSON.stringify(st[k])) undo[k] = before[k] ?? null;
      idx.push(id);
      for (const old of idx.splice(0, Math.max(0, idx.length - HISTORY))) await this.ctx.storage.delete(`hist:${w}:${old}`);
      await this.ctx.storage.put({ hseq: id, [`hist:${w}:${id}`]: undo, ['hidx:' + w]: idx });
      log.unshift({ id, at: Date.now(), w, actor, changes });
    }
    await this.ctx.storage.put('log', log.slice(0, 400));
    return { v, changes };
  }

  // Puts a workshop back to just before change `id`, undoing that change and everything after it. Check-ins, topic picks
  // and 1:1 requests belong to attendees, so they stay. The undo is itself logged and can be undone.
  async undo(w, id, actor = 'someone') {
    const idx = (await this.ctx.storage.get('hidx:' + w)) || [];
    if (!idx.includes(id)) throw new Error('That change is too old to undo, or it’s from another weekend.');
    const before = await this.workshop(w), st = structuredClone(before);
    for (const n of idx.filter(x => x >= id).reverse()) {
      const undo = (await this.ctx.storage.get(`hist:${w}:${n}`)) || {};
      for (const [k, val] of Object.entries(undo)) if (!ATTENDEE_KEYS.has(k)) { if (val === null) delete st[k]; else st[k] = val; }
    }
    const what = (((await this.ctx.storage.get('log')) || []).find(l => l.id === id) || { changes: [] }).changes[0] || 'a change';
    return this.commit(w, before, st, actor, [`Undid “${what.slice(0, 80)}” and everything after it`]);
  }
  async history(w, n = 40) { return ((await this.ctx.storage.get('log')) || []).filter(l => l.w === w && l.id).slice(0, n); }

  // Images people send Ace. Stored in chunks because one stored value is capped; served only to signed-in people.
  async putFile(bytes, type, name) {
    const id = crypto.randomUUID().replace(/-/g, ''), u8 = new Uint8Array(bytes), n = Math.ceil(u8.length / FILE_CHUNK);
    for (let i = 0; i < n; i++) await this.ctx.storage.put(`file:${id}:${i}`, u8.slice(i * FILE_CHUNK, (i + 1) * FILE_CHUNK));
    await this.ctx.storage.put('file:' + id, { type, name, n, size: u8.length, at: Date.now() });
    return id;
  }
  async getFile(id) {
    const meta = await this.ctx.storage.get('file:' + id); if (!meta) return null;
    const out = new Uint8Array(meta.size); let at = 0;
    for (let i = 0; i < meta.n; i++) { const c = await this.ctx.storage.get(`file:${id}:${i}`); out.set(c, at); at += c.length; }
    return { type: meta.type, bytes: out };
  }

  // An attendee choosing a small-group topic: saved and versioned, but kept out of the organizers' change log.
  async pick(w, session, person, topic) {
    const st = structuredClone(await this.workshop(w));
    applyOps(st, [{ op: 'sgd.pick', session, person, topic }], (await this.people(w)).people);
    await this.ctx.storage.put('w:' + w, st);
    return { v: await this.bump() };
  }

  // An attendee asking to meet someone. Like pick(), it stays out of the organizers' change log.
  async requestOne(w, person, target, on) {
    const st = structuredClone(await this.workshop(w)), { people } = await this.people(w), days = workshopMeta(w).days;
    if (on) {
      const ok = id => { const p = people.find(x => x.id === id); return !!p && canOne(p, (st.people || {})[id], st.settings.ones); };
      if (!st.sessions.some(s => s.kind === 'ones' && s.status !== 'cancelled' && roundCutoff(s, days) > Date.now())) throw new Error('Requests for 1:1s have closed.');
      if (!ok(person) || !ok(target)) throw new Error('That person isn’t in the 1:1s.');
    }
    applyOps(st, [{ op: 'ones.request', person, target, on }], people);
    await this.ctx.storage.put('w:' + w, st);
    return { v: await this.bump(), reqs: (st.oneReqs || {})[person] || [] };
  }

  // An attendee's own career doc link. Like pick(), it stays out of the organizers' change log.
  async setCareerDoc(w, person, url) {
    const st = structuredClone(await this.workshop(w));
    applyOps(st, [{ op: 'careerdoc.set', person, url }], (await this.people(w)).people);
    await this.ctx.storage.put('w:' + w, st);
    return { v: await this.bump() };
  }

  // Every 10 minutes: any round past its request cutoff but not started takes its requests, once.
  async honorDue(now = Date.now()) {
    const out = [];
    for (const w of WIDS) {
      const st = await this.workshop(w), days = workshopMeta(w).days;
      const due = st.sessions.filter(s => s.kind === 'ones' && s.status !== 'cancelled' && !(st.onesHonored || {})[s.id] && roundCutoff(s, days) <= now && now < roundStart(s, days));
      if (due.length) out.push({ w, ...(await this.apply(w, due.map(s => ({ op: 'ones.honor', session: s.id })), '1:1 requests')) });
    }
    return out;
  }

  async putPeople(w, people, meta = {}) {
    const old = await this.people(w);
    // Airtable re-signs attachment URLs on every read, so compare without them or every sync looks like a change.
    const stable = list => JSON.stringify(list.map(p => ({ ...p, _photo: p._photo ? p._photo.id : null })));
    const same = stable(old.people) === stable(people);
    await this.ctx.storage.put('p:' + w, { people, at: Date.now(), meta });
    return same ? { v: await this.version(), changed: false } : { v: await this.bump(), changed: true };
  }

  // Sign-in throttle: more than 30 wrong passcodes in 10 minutes locks that door for everyone for 10 minutes.
  // Personal links keep working, so a lockout only slows the fallback path.
  async tooMany(kind) {
    const now = Date.now(), list = ((await this.ctx.storage.get('fail:' + kind)) || []).filter(t => now - t < 600000);
    return list.length >= 30;
  }
  async failed(kind) {
    const now = Date.now(), list = ((await this.ctx.storage.get('fail:' + kind)) || []).filter(t => now - t < 600000);
    list.push(now); await this.ctx.storage.put('fail:' + kind, list.slice(-60));
  }

  // A change made somewhere else (Airtable), recorded so the Changes tab and Ace's history show it.
  async note(w, actor, changes) {
    const log = (await this.ctx.storage.get('log')) || [];
    log.unshift({ at: Date.now(), w, actor, changes });
    await this.ctx.storage.put('log', log.slice(0, 400));
  }
  async log(n = 100) { return ((await this.ctx.storage.get('log')) || []).slice(0, n); }

  async report(entry) {
    const list = (await this.ctx.storage.get('reports')) || [];
    list.unshift({ id: crypto.randomUUID(), at: Date.now(), ...entry });
    await this.ctx.storage.put('reports', list.slice(0, 300));
    return list.length;
  }
  async reports() { return (await this.ctx.storage.get('reports')) || []; }
  async markReports(ids, read) {
    const list = (await this.ctx.storage.get('reports')) || [];
    for (const r of list) if (ids.includes(r.id)) r.read = !!read;
    await this.ctx.storage.put('reports', list); return true;
  }

  // Feedback waits here until Airtable has it, so a bad connection or an Airtable outage never loses a response.
  async queueFeedback(entry) {
    const q = (await this.ctx.storage.get('fbq')) || [];
    q.push(entry); await this.ctx.storage.put('fbq', q);
  }
  async pendingFeedback() { return (await this.ctx.storage.get('fbq')) || []; }
  async markFeedback(id, fields) { await this.ctx.storage.put('fbq', ((await this.ctx.storage.get('fbq')) || []).map(x => x.id === id ? { ...x, ...fields } : x)); }
  async clearFeedback(id) { await this.ctx.storage.put('fbq', ((await this.ctx.storage.get('fbq')) || []).filter(x => x.id !== id)); }

  // The preview copy runs on invented people, so a code change can be tried without touching real attendees.
  async seedPreview() {
    if ((await this.people('W1')).people.length) return;
    const people = demoPeople();
    for (const w of WIDS) await this.putPeople(w, people, { roster: people.length, registered: people.length });
  }

  // Organizer escape hatch: put a workshop back to the seed (keeps people, log and reports).
  async reset(w) { await this.ctx.storage.put('w:' + w, seedWorkshop(w)); return this.bump(); }
}
