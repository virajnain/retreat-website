// Feedback from /feedback, sent on to the workshops Airtable base: one row in Fall Feedback Responses and one linked row
// per session in Fall Feedback Session Ratings. Responses wait in the Hub until Airtable accepts them, and the 10-minute
// cron retries, so nothing is lost if Airtable or the house wifi has a bad moment.
import { clean } from './util.js';

// Table ids in the workshops base. Put your own here.
const RESPONSES = 'tblXXXXXXXXXXXXXX', RATINGS = 'tblXXXXXXXXXXXXXX';
const TEXT = 8000;
const score = (v, hi) => Number.isInteger(v) && v >= 1 && v <= hi ? v : null;
const words = (v, max = TEXT) => String(v ?? '').slice(0, max).trim();

export function cleanFeedback(b) {
  const sessions = Object.entries(b.sessions && typeof b.sessions === 'object' ? b.sessions : {}).slice(0, 60).map(([label, v]) => ({
    session: clean(label, 200), rating: score(v?.rating, 5), star: !!v?.star && v?.rating === 5, na: !!v?.na, comment: words(v?.comment) })).filter(s => s.session && (s.rating || s.na || s.comment));
  const pdoom = b.pdoom === '' || b.pdoom == null ? null : Number(b.pdoom);
  return { name: clean(b.name, 120), overall: words(b.overall), recommend: score(b.recommend, 10), favorite: words(b.favorite), least: words(b.least), conversations: words(b.conversations),
    clarity: score(b.clarity, 10), opportunities: score(b.opportunities, 10), nextSteps: score(b.nextSteps, 10), reachOut: clean(b.reachOut, 120), worth: score(b.worth, 10),
    programming: words(b.programming), advice: words(b.advice), pdoom: Number.isFinite(pdoom) && pdoom >= 0 && pdoom <= 100 ? Math.round(pdoom) : null, food: words(b.food), other: words(b.other), sessions };
}

async function create(env, table, records) {
  const r = await fetch(`https://api.airtable.com/v0/${env.AIRTABLE_BASE}/${encodeURIComponent(table)}`, { method: 'POST',
    headers: { Authorization: 'Bearer ' + (env.AIRTABLE_FEEDBACK_KEY || env.AIRTABLE_API_KEY), 'content-type': 'application/json' }, body: JSON.stringify({ records, typecast: true }) });
  if (!r.ok) throw new Error(`Airtable ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return (await r.json()).records;
}
const compact = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== '' && v !== false));

export async function flushFeedback(env, hub) {
  if (env.PREVIEW) return;
  for (const f of await hub.pendingFeedback()) {
    // Progress is saved after each write, so a retry carries on from there and never writes a row twice.
    let { row, done = 0 } = f;
    if (!row) [{ id: row }] = await create(env, RESPONSES, [{ fields: compact({ Workshop: f.w, Submitted: new Date(f.at).toISOString(), Name: f.name, 'Overall thoughts': f.overall, 'Recommend (1-10)': f.recommend,
      'Favorite part': f.favorite, 'Least favorite part': f.least, 'Best three conversations': f.conversations, 'Clarity on uncertainties (1-10)': f.clarity, 'Understand opportunities (1-10)': f.opportunities,
      'Clarity on next steps (1-10)': f.nextSteps, 'People comfortable reaching out to': f.reachOut, 'Worth it (1-10)': f.worth, 'Programming and how we can help': f.programming,
      'Advice for next time': f.advice, 'p(doom) %': f.pdoom, 'Favorite snacks and meals': f.food, 'Anything else': f.other }) }]);
    await hub.markFeedback(f.id, { row });
    for (; done < f.sessions.length; done += 10) {
      await create(env, RATINGS, f.sessions.slice(done, done + 10).map(s => ({ fields: compact({ Session: s.session, Workshop: f.w, Response: [row],
        'Rating (1-5)': s.rating, Highlight: s.star, "Didn't attend": s.na, Comment: s.comment }) })));
      await hub.markFeedback(f.id, { done: done + 10 });
    }
    await hub.clearFeedback(f.id);
  }
}
