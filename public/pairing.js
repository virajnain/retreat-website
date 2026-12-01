// How 1:1 pairs get made. The organizers' page and the server (Ace's "pair everyone") both use this, so they can't drift apart.
export const pairKey = (x, y) => x < y ? x + '|' + y : y + '|' + x;
const members = g => [g.a, g.b, g.c].filter(Boolean);

// How good a pair is: requests first, then mix schools, put speakers with students, never repeat a pair from another round,
// and don't spend a 1:1 on two speakers, two organizers, a speaker and an organizer, or two roommates.
export function makeScore({ met, wants, isSpeaker, isOrganizer, school, room }) {
  const score = (a, b) => (met.has(pairKey(a.id, b.id)) ? -100 : 30 * (wants(a.id, b.id) + wants(b.id, a.id))) + (school(a) !== school(b) ? 3 : 0) + (isSpeaker(a) !== isSpeaker(b) ? 2 : 0)
    - (isSpeaker(a) && isSpeaker(b) ? 6 : 0) - (isOrganizer(a) && isOrganizer(b) ? 4 : 0) - ((isSpeaker(a) && isOrganizer(b)) || (isOrganizer(a) && isSpeaker(b)) ? 3 : 0) - (room(a) && room(a) === room(b) ? 2 : 0);
  score.met = met;
  return score;
}
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
// The best pairing we can find: greedy from many shuffles, then partner swaps between pairs while they help.
export function pairUp(people, score) {
  let best = null;
  for (let t = 0; t < 120; t++) {
    const left = shuffle([...people]), pairs = []; let total = 0;
    while (left.length > 1) {
      const a = left.shift(); let bi = 0, bs = -1e9;
      for (let i = 0; i < left.length; i++) { const s = score(a, left[i]) + Math.random(); if (s > bs) { bs = s; bi = i; } }
      pairs.push([a, left.splice(bi, 1)[0]]); total += bs;
    }
    if (!best || total > best.total) best = { pairs, total, odd: left[0] || null };
  }
  const pairs = best ? best.pairs : [];
  for (let k = 0; k < 4000 && pairs.length > 1; k++) {
    const i = Math.floor(Math.random() * pairs.length), j = Math.floor(Math.random() * pairs.length); if (i === j) continue;
    const [a, b] = pairs[i], [c, d] = pairs[j], now = score(a, b) + score(c, d), x = score(a, c) + score(b, d), y = score(a, d) + score(b, c);
    if (x > now && x >= y) { pairs[i] = [a, c]; pairs[j] = [b, d]; } else if (y > now) { pairs[i] = [a, d]; pairs[j] = [b, c]; }
  }
  return { groups: pairs.map(([a, b]) => ({ a: a.id, b: b.id, c: '', spot: '', locked: false })), odd: best ? best.odd : null };
}
// Someone left over takes the spare person from a trio (so both become pairs), or else joins the pair they fit best.
export function placeOdd(groups, x, score, keep, byId) {
  const open = groups.filter(g => !g.locked && !keep.has(g) && members(g).every(byId));
  const trio = open.find(g => g.c);
  if (trio) {
    const m = members(trio).map(byId).sort((p, q) => score(x, q) - score(x, p))[0], rest = members(trio).filter(id => id !== m.id);
    Object.assign(trio, { a: rest[0], b: rest[1], c: '' });
    groups.push({ a: x.id, b: m.id, c: '', spot: '', locked: false });
    return;
  }
  let best = null, bs = -1e9;
  for (const g of open) { const s = score(x, byId(g.a)) + score(x, byId(g.b)); if (s > bs) { bs = s; best = g; } }
  if (best) best.c = x.id;
}
