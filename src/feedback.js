// Feedback from /feedback. Every response is kept in the Hub (the organizer page's Feedback download reads it) and, if
// SHEET.feedbackTab is set, added as a row to that tab of the Google Sheet. Rows not yet in the sheet are retried by
// the 10-minute cron, so nothing is lost if Google or the house wifi has a bad moment.
import { clean } from './util.js';
import { SHEET } from './config.js';
import { appendRows } from './google.js';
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

const COLUMNS = [['Weekend', f => f.w], ['Submitted', f => new Date(f.at).toISOString()], ['Name', f => f.name], ['Overall thoughts', f => f.overall],
  ['Recommend (1-10)', f => f.recommend], ['Favorite part', f => f.favorite], ['Least favorite part', f => f.least], ['Best three conversations', f => f.conversations],
  ['Clarity on uncertainties (1-10)', f => f.clarity], ['Understand opportunities (1-10)', f => f.opportunities], ['Clarity on next steps (1-10)', f => f.nextSteps],
  ['People comfortable reaching out to', f => f.reachOut], ['Worth it (1-10)', f => f.worth], ['Programming and how we can help', f => f.programming],
  ['Advice for next time', f => f.advice], ['Favorite snacks and meals', f => f.food], ['Anything else', f => f.other],
  // Session ratings in one cell, a line each: "Opening session: 4/5 (highlight) – loved the icebreakers"
  ['Session ratings', f => f.sessions.map(s => `${s.session}: ${s.na ? 'didn’t attend' : s.rating ? `${s.rating}/5` : 'no rating'}${s.star ? ' (highlight)' : ''}${s.comment ? ` – ${s.comment}` : ''}`).join('\n')]];
export const feedbackRow = f => COLUMNS.map(([, get]) => { const v = get(f); return v == null ? '' : v; });
export const feedbackHeading = () => COLUMNS.map(([h]) => h);

export async function flushFeedback(env, hub) {
  if (!SHEET.id || !SHEET.feedbackTab) return;
  const todo = (await hub.pendingFeedback()).filter(f => !f.sent);
  if (!todo.length) return;
  await appendRows(env, SHEET.id, SHEET.feedbackTab, feedbackHeading(), todo.map(feedbackRow));
  for (const f of todo) await hub.markFeedback(f.id, { sent: Date.now() });
}

// Everything, for the organizer page's download (a CSV that opens in any spreadsheet).
export function feedbackCsv(list) {
  const cell = v => { const s = String(v ?? ''); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  return [feedbackHeading(), ...list.map(feedbackRow)].map(r => r.map(cell).join(',')).join('\r\n') + '\r\n';
}
