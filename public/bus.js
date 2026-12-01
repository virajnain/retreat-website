// A bus point person's page: one stop's check-in and nothing else. The link holds the key; see busCheckin in src/index.js.
const q = new URLSearchParams(location.search), w = q.get('w'), bus = q.get('bus'), key = q.get('key');
const api = `/api/bus?${new URLSearchParams({ w, bus, key })}`;
const box = document.getElementById('bus');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const tel = s => { const d = String(s || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, ''); return d.length === 10 ? `<a href="tel:+1${d}">${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}</a>` : esc(s); };
let D = null, leg = null, saving = 0;

const onBoard = id => !!((D.checkin[leg] || {})[id]);
const button = p => `<button type="button" data-ck="${esc(p.id)}" aria-pressed="${onBoard(p.id)}">${p.photo ? `<img src="${esc(p.photo)}" alt="" width="30" height="30" style="object-fit:cover;border-radius:50%" onerror="this.remove()">` : ''}${esc(p.name)}</button>`;
function block(title, people) {
  if (!people.length) return '';
  const missing = people.filter(p => !onBoard(p.id));
  return `<h2>${esc(title)} <span class="mini">${people.length - missing.length} of ${people.length} on board</span></h2>
    <div class="ck">${people.map(button).join('')}</div>
    ${missing.length ? `<p class="mini">Missing: ${missing.map(p => `${esc(p.name)}${p.phone ? ` (${tel(p.phone)})` : ''}`).join(', ')}</p>` : ''}`;
}
function draw() {
  const mine = D.riders.filter(p => p.bus === bus), unknown = D.riders.filter(p => !p.bus), other = D.riders.filter(p => p.bus && p.bus !== bus);
  const open = box.querySelector('.other')?.open;
  const boarded = mine.filter(p => onBoard(p.id)).length;
  box.innerHTML = `<h1 class="big">${esc(D.stop.name)} bus</h1><p class="place">${esc(D.stop.place)}</p>
    <p class="legs"><button type="button" class="chip" data-leg="out" aria-pressed="${leg === 'out'}">Friday out</button><button type="button" class="chip" data-leg="back" aria-pressed="${leg === 'back'}">Sunday back</button></p>
    <div class="stat"><div><b class="big-n">${boarded}</b><span>on board</span></div><div><b class="big-n">${mine.length - boarded}</b><span>not yet</span></div></div>
    <p class="hint">Tap people as they get on. Tap again to undo.</p>
    ${block(`${D.stop.name} riders`, mine)}${block('Bus not on file', unknown)}
    ${other.length ? `<details class="other"${open ? ' open' : ''}><summary>Someone from another stop got on here</summary><div class="ck" style="margin-top:8px">${other.map(button).join('')}</div></details>` : ''}`;
}
async function load() {
  const r = await fetch(api, { cache: 'no-store' }), d = await r.json().catch(() => ({}));
  if (!r.ok) { box.innerHTML = `<h1 class="big">Bus check-in</h1><p>${esc(d.error || 'This link isn’t working.')} Ask an organizer for a new one.</p>`; return false; }
  D = d; leg = leg || d.leg; draw(); return true;
}
box.addEventListener('click', async e => {
  const l = e.target.closest('[data-leg]'); if (l) { leg = l.dataset.leg; draw(); return; }
  const b = e.target.closest('[data-ck]'); if (!b) return;
  const person = b.dataset.ck, on = !onBoard(person), mark = v => { const m = D.checkin[leg] = D.checkin[leg] || {}; if (v) m[person] = 1; else delete m[person]; };
  mark(on); draw(); saving++;
  try {
    const r = await fetch(api, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ leg, person, on }) });
    if (!r.ok) throw new Error();
  } catch { mark(!on); draw(); alert('That didn’t save. Check your signal and try again.'); }
  saving--;
});
if (await load()) setInterval(() => { if (document.visibilityState === 'visible' && !saving) load().catch(() => {}); }, 15000);
