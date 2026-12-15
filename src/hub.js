// One Durable Object holds everything organizers edit, so two organizers never overwrite each other:
// per-weekend state (w:W1), the people snapshot synced from the Google Sheet (p:W1), a change log, and a
// version counter that every attendee's page polls.
import { DurableObject } from 'cloudflare:workers';
import { seedWorkshop, workshopMeta, WIDS } from './seed.js';
import { applyOps, canOne, roundCutoff, roundStart } from './ops.js';

const HISTORY = 80;                 // undoable changes kept per weekend
const ATTENDEE_KEYS = new Set(['sgdPicks', 'oneReqs', 'onesHonored']);

export class Hub extends DurableObject {
  async version() { return (await this.ctx.storage.get('v')) || 1; }
  async bump() { const v = (await this.version()) + 1; await this.ctx.storage.put('v', v); return v; }

  async workshop(w) {
    if (!WIDS.includes(w)) throw new Error('unknown workshop ' + w);
    let st = await this.ctx.storage.get('w:' + w);
    if (!st) { st = seedWorkshop(w); await this.ctx.storage.put('w:' + w, st); }
    return st;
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

  // Saves a workshop and remembers what it replaced, so any edit from the organizer page can be undone.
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

  // Puts a workshop back to just before change `id`, undoing that change and everything after it. Topic picks and 1:1
  // requests belong to attendees, so they stay. The undo is itself logged and can be undone.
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
    const same = JSON.stringify(old.people) === JSON.stringify(people);
    await this.ctx.storage.put('p:' + w, { people, at: Date.now(), meta });
    return same ? { v: await this.version(), changed: false } : { v: await this.bump(), changed: true };
  }

  // Sign-in throttle: more than 30 wrong passcodes in 10 minutes locks that door for everyone for 10 minutes.
  async tooMany(kind) {
    const now = Date.now(), list = ((await this.ctx.storage.get('fail:' + kind)) || []).filter(t => now - t < 600000);
    return list.length >= 30;
  }
  async failed(kind) {
    const now = Date.now(), list = ((await this.ctx.storage.get('fail:' + kind)) || []).filter(t => now - t < 600000);
    list.push(now); await this.ctx.storage.put('fail:' + kind, list.slice(-60));
  }

  async syncError() { return (await this.ctx.storage.get('syncError')) || ''; }
  async setSyncError(msg) { await this.ctx.storage.put('syncError', msg ? { msg, at: Date.now() } : ''); }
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

  // Feedback is kept here for the organizers' download, and marked once it is in the Google Sheet.
  async queueFeedback(entry) {
    const q = (await this.ctx.storage.get('fbq')) || [];
    q.push(entry); await this.ctx.storage.put('fbq', q);
  }
  async pendingFeedback() { return (await this.ctx.storage.get('fbq')) || []; }
  async markFeedback(id, fields) { await this.ctx.storage.put('fbq', ((await this.ctx.storage.get('fbq')) || []).map(x => x.id === id ? { ...x, ...fields } : x)); }

  // Organizer escape hatch: put a workshop back to the seed (keeps people, log and reports).
  async reset(w) { await this.ctx.storage.put('w:' + w, seedWorkshop(w)); return this.bump(); }
}
