// The end-of-weekend feedback form. Sessions come from the live schedule, so each weekend gets its own list. Answers
// autosave on the phone, and the form sends no sign of who filled it in: a name is only attached if someone types one.
const box = document.getElementById('fb'), pill = document.getElementById('saved');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const SOCIAL = 'Unstructured social time';
const RATED = ['talk', 'plenary', 'sgd', 'ones'];
// Who led small groups, by weekend and last-name half, rated one by one. A weekend not listed here gets a single "Small groups" item.
const SGD_LEADERS = {};   // e.g. { W1: { 'A–M': ['Ada Lovelace', 'Alan Turing'], 'N–Z': ['Alan Turing'] } }
// Topics for talks titled only with the speaker's name, keyed by speaker.
const TALK_TOPICS = {};   // e.g. { W1: { 'Ada Lovelace': 'Notes on the analytical engine' } }
// What to rate under social time. A weekend not listed here gets a single "Unstructured social time" item.
// Speakers who aren't on that weekend's people list, so their talk isn't labelled with a record id.
const SPEAKER_NAMES = {};   // e.g. { recXXXXXXXXXXXXXX: 'Ada Lovelace' }
const SOCIAL_ITEMS = { W1: ['Hot tub', 'Social deduction games', 'Logic workshop'], W2: ['Hot tub', 'Social deduction games', 'Bonfire'] };
// Sessions split by last name say so in the title: "Career docs (last names A–M)".
const rangeOf = s => (/\(last names ([A-Z])[–-]([A-Z])\)\s*$/.exec(s.title || '') || []).slice(1).join('–');
const SCALES = [['clarity', 'How much do you agree: “During this workshop, I gained clarity on my main uncertainties, questions and disagreements about working on AI safety.”'],
  ['opportunities', 'How much do you agree: “I now feel like I understand what opportunities exist to get involved in AI safety.”'],
  ['nextSteps', 'How much do you agree: “This workshop helped me get clarity on next steps I want to take.”']];

let D, KEY, S, HALVES = [];
const fresh = sessions => ({ name: '', half: '', overall: '', recommend: null, favorite: '', least: '', conversations: '', clarity: null, opportunities: null, nextSteps: null,
  reachOut: '', worth: null, programming: '', advice: '', food: '', other: '',
  sessions: Object.fromEntries(sessions.map(s => [s.label, { rating: null, star: false, na: false, comment: '' }])) });

// One entry per thing worth rating: 1:1 rounds become one, and the same session run twice (split groups) becomes one.
// half: the last-name half to show. '' leaves split sessions out until one is picked, 'all' lists every session once.
function sessionList(d, half = '') {
  const names = { ...SPEAKER_NAMES, ...Object.fromEntries(d.people.map(p => [p.id, p.name])) };
  const order = { fri: 0, sat: 1, sun: 2 }, seen = new Map();
  const live = d.sessions.filter(s => RATED.includes(s.kind) && s.status !== 'cancelled').sort((a, b) => order[a.day] - order[b.day] || a.start.localeCompare(b.start));
  for (const s of live) {
    const range = rangeOf(s);
    if (range && half !== 'all' && range !== half) continue;
    const leaders = s.kind === 'sgd' && (SGD_LEADERS[d.workshop.id] || {})[range];
    if (leaders) { for (const n of leaders) { const label = `Small group discussions: ${n}`; if (!seen.has(label)) seen.set(label, { label, day: s.day }); } continue; }
    const speaker = names[(s.speakers || [])[0]] || (s.speakers || [])[0], topic = s.kind === 'talk' && (TALK_TOPICS[d.workshop.id] || {})[speaker];
    const base = topic ? `Talk: ${topic} (${speaker})` : s.title.replace(/\s*\(last names [^)]*\)\s*$/, '');
    const who = (s.speakers || []).map(x => names[x] || x).filter(n => !base.includes(n));
    const label = s.kind === 'ones' ? '1:1s' : base + (who.length ? ` (${who.join(', ')})` : '');
    if (!seen.has(label)) seen.set(label, { label, day: s.day });
  }
  for (const label of SOCIAL_ITEMS[d.workshop.id] || [SOCIAL]) seen.set(label, { label, day: 'all' });
  return [...seen.values()];
}
const scale = (key, lo, hi) => `<div class="scale" data-scale="${key}">${Array.from({ length: hi - lo + 1 }, (_, i) => `<button type="button" data-v="${lo + i}">${lo + i}</button>`).join('')}</div>`;
const text = (key, label, opts = '') => `<div class="fld"><label class="lbl" for="f-${key}">${label}</label><textarea id="f-${key}" data-key="${key}"${opts}></textarea></div>`;

function drawSessions() {
  const list = sessionList(D, S.half);
  dayOf = Object.fromEntries(list.map(s => [s.label, s.day]));
  const dayName = Object.fromEntries(D.workshop.days.map(d => [d.key, d.name]));
  const days = [...new Set(list.map(s => s.day))];
  document.getElementById('sess-list').innerHTML = `${HALVES.length && !S.half ? '<p class="hint">Pick your last name above to see all of your sessions.</p>' : ''}
    ${days.map(day => `${day === 'all' ? `<p class="day">${SOCIAL_ITEMS[D.workshop.id] ? SOCIAL : 'Whole weekend'}</p>` : `<p class="day"><span>${esc(dayName[day])}</span><button type="button" class="link" data-day="${day}">I wasn’t here ${esc(dayName[day])}</button></p>`}
      ${list.filter(s => s.day === day).map(s => `<div class="sess" data-s="${esc(s.label)}"><p class="t">${esc(s.label)}</p>
        <div class="row">${scale('s', 1, 5)}<button type="button" class="star" data-star aria-label="Mark as a highlight" data-tip="If it really blew you away" hidden>★</button>
          <button type="button" class="link" data-more>Say more?</button><button type="button" class="link" data-na>Didn’t attend</button></div>
        <textarea data-comment aria-label="More about ${esc(s.label)}" hidden></textarea></div>`).join('')}`).join('')}`;
}
function draw() {
  box.innerHTML = `<h1 class="big">Feedback</h1>
  <form id="form" novalidate>
    <div class="fld"><label class="lbl" for="f-name">Your name</label><input type="text" id="f-name" data-key="name" autocomplete="off"><p class="hint">Optional.</p></div>
    ${HALVES.length ? `<div class="fld"><div class="scale wide" role="group" aria-label="Your last name">${HALVES.map(h => `<button type="button" data-half="${esc(h)}">Last name ${esc(h)}</button>`).join('')}</div></div>` : ''}
    ${text('overall', 'What did you think of the workshop overall?')}
    <div class="fld" id="q-recommend"><span class="lbl req">How likely would you be to recommend this workshop to a friend or colleague interested in AI safety?</span>${scale('recommend', 1, 10)}<div class="caps"><span>Not likely</span><span>Extremely likely</span></div></div>
    <h2>Sessions</h2><p class="hint">How valuable did you find each one? 1 is not at all and 5 is extremely.</p>
    <div id="sess-list"></div>
    <h2>Takeaways</h2>
    ${text('favorite', 'What was your favorite part of this workshop?')}${text('least', 'What was your least favorite part of this workshop?')}
    ${text('conversations', 'Over the whole workshop, who are three people you’ve personally had the best conversations with or gotten the most from?')}
    ${SCALES.map(([k, q]) => `<div class="fld"><span class="lbl">${esc(q)}</span>${scale(k, 1, 10)}<div class="caps"><span>Strongly disagree</span><span>Strongly agree</span></div></div>`).join('')}
    <div class="fld"><label class="lbl" for="f-reachOut">How many people highly involved with AI safety (professionals, organizers, grad students) do you feel comfortable reaching out to after this workshop?</label><input type="text" id="f-reachOut" data-key="reachOut" inputmode="numeric"></div>
    <div class="fld"><span class="lbl">How much do you agree: “It was worth it for me personally to come to this workshop.”</span>${scale('worth', 1, 10)}<div class="caps"><span>Strongly disagree</span><span>Strongly agree</span></div></div>
    <h2>In your words</h2>
    ${text('programming', 'What programming or activities would you find valuable if AIST and MAIA organized them? How can we be helpful to you?')}
    ${text('advice', 'If you were helping plan the next version of this workshop, what would be your advice?')}    ${text('food', 'What were your favorite snacks and meals?')}${text('other', 'Anything else you’d like to share?')}
    <div class="fld" id="nudge" hidden><label class="lbl" for="f-name2">You left your name blank, which is completely fine. If you’ve changed your mind, we’d really appreciate it.</label><input type="text" id="f-name2" autocomplete="off"></div>
    <p class="errline" id="err" role="alert"></p>
    <button type="submit" class="btn solid send" id="send">Send feedback</button>
  </form>`;
  drawSessions();
}
function paint() {
  box.querySelectorAll('[data-half]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.half === S.half)));
  box.querySelectorAll('[data-scale]').forEach(el => { if (el.dataset.scale === 's') return; el.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(+b.dataset.v === S[el.dataset.scale]))); });
  box.querySelectorAll('[data-key]').forEach(el => { if (document.activeElement !== el) el.value = S[el.dataset.key] ?? ''; });
  box.querySelectorAll('.sess').forEach(card => {
    const v = S.sessions[card.dataset.s];
    card.classList.toggle('na', v.na);
    card.querySelectorAll('.scale button').forEach(b => { b.setAttribute('aria-pressed', String(+b.dataset.v === v.rating)); b.disabled = v.na; });
    const star = card.querySelector('[data-star]'), more = card.querySelector('[data-more]'), note = card.querySelector('[data-comment]'), na = card.querySelector('[data-na]');
    star.hidden = v.rating !== 5; star.setAttribute('aria-pressed', String(v.star));
    more.hidden = !v.rating || v.open || !!v.comment; note.hidden = !(v.rating && (v.open || v.comment));
    if (document.activeElement !== note) note.value = v.comment;
    na.setAttribute('aria-pressed', String(v.na));
    if (na) na.hidden = !!v.rating;
  });
  box.querySelectorAll('[data-day]').forEach(b => { const cards = [...box.querySelectorAll('.sess')].filter(c => dayOf[c.dataset.s] === b.dataset.day); b.setAttribute('aria-pressed', String(cards.every(c => S.sessions[c.dataset.s].na))); });
  nudge();
}
// Asks again for a name only while the name box is empty. Once someone starts typing here it stays, so it can't vanish mid-word.
const nudge = () => { document.getElementById('nudge').hidden = !!S.name.trim() && !document.getElementById('f-name2').value; };
let dayOf = {}, pillT;
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(S)); } catch {}
  clearTimeout(pillT); pill.classList.add('on'); pillT = setTimeout(() => pill.classList.remove('on'), 1200);
}
function wire() {
  box.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b || b.type === 'submit') return;
    const card = b.closest('.sess'), v = card && S.sessions[card.dataset.s], group = b.closest('[data-scale]');
    if ('half' in b.dataset) { S.half = b.dataset.half; drawSessions(); }
    else if (group && card) { const n = +b.dataset.v; v.rating = v.rating === n ? null : n; if (v.rating !== 5) v.star = false; }
    else if (group) { const k = group.dataset.scale, n = +b.dataset.v; S[k] = S[k] === n ? null : n; document.getElementById('q-recommend').classList.remove('err'); }
    else if ('star' in b.dataset) v.star = !v.star;
    else if ('more' in b.dataset) v.open = true;
    else if ('na' in b.dataset) { v.na = !v.na; if (v.na) Object.assign(v, { rating: null, star: false }); }
    else if (b.dataset.day) {
      const names = Object.keys(dayOf).filter(k => dayOf[k] === b.dataset.day), on = !names.every(k => S.sessions[k].na);
      for (const k of names) { S.sessions[k].na = on; if (on) Object.assign(S.sessions[k], { rating: null, star: false }); }
    } else return;
    paint(); save();
    if ('more' in b.dataset) card.querySelector('[data-comment]').focus();
  });
  box.addEventListener('input', e => {
    const el = e.target;
    if (el.dataset.key) S[el.dataset.key] = el.value;
    else if ('comment' in el.dataset) S.sessions[el.closest('.sess').dataset.s].comment = el.value;
    else if (el.id === 'f-name2') S.name = el.value;
    else return;
    if (el.dataset.key === 'name') nudge();
    save();
  });
  box.addEventListener('submit', async e => {
    e.preventDefault();
    const err = document.getElementById('err'), send = document.getElementById('send');
    if (!S.recommend) { const q = document.getElementById('q-recommend'); q.classList.add('err'); q.scrollIntoView({ block: 'center' }); err.textContent = 'Please answer the recommend question.'; return; }
    send.disabled = true; err.textContent = '';
    try {
      const { half, ...answers } = S;   // the last-name half only picks which sessions to show, so it stays on the phone
      answers.sessions = Object.fromEntries(Object.entries(S.sessions).filter(([k]) => dayOf[k]));   // only what's on screen, in case they switched halves
      const r = await fetch('/api/feedback', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...answers, w: D.workshop.id }) });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error);
      try { localStorage.removeItem(KEY); localStorage.setItem(KEY + ':sent', '1'); } catch {}
      done();
    } catch (x) { send.disabled = false; err.textContent = x.message || 'That didn’t send. Your answers are saved here, so try again when you have signal.'; }
  });
}
function done() {
  box.innerHTML = '<h1 class="big">Thank you</h1><p>Your feedback is in. We read everything, and it shapes the next workshop.</p><p><a class="btn" href="/">Back to the portal</a></p>';
  scrollTo(0, 0);
}
// A short link can open /feedback?w=W2, so people on more than one weekend's list get the one the link is for.
const askedW = new URLSearchParams(location.search).get('w');
const r = await fetch('/api/bootstrap' + (/^W\d$/.test(askedW || '') ? '?w=' + askedW : ''), { credentials: 'same-origin' });
if (r.status === 401) location.href = '/signin';
D = await r.json();
const list = sessionList(D, 'all');
HALVES = [...new Set(D.sessions.filter(s => s.status !== 'cancelled').map(rangeOf).filter(Boolean))].sort();
KEY = 'ws_feedback_' + D.workshop.id;
let sent = false; try { sent = !!localStorage.getItem(KEY + ':sent'); } catch {}
S = fresh(list);
try { const old = JSON.parse(localStorage.getItem(KEY) || 'null'); if (old) S = { ...S, ...old, sessions: { ...S.sessions, ...Object.fromEntries(Object.entries(old.sessions || {}).filter(([k]) => S.sessions[k])) } }; } catch {}
if (sent) done(); else { draw(); wire(); paint(); }
