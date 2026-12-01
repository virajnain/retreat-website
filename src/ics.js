// Subscribable calendar for one person: every session of their weekend(s) plus their own 1:1s.
// Times go out in UTC; calendar apps show them in local time.
import { workshopMeta } from './seed.js';

function tzOffMin(date, tz) {
  const d = new Date(date + 'T12:00:00Z');
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
    .formatToParts(d).map(x => [x.type, x.value]));
  return (Date.UTC(+p.year, p.month - 1, +p.day, +p.hour, +p.minute) - d.getTime()) / 60000;
}
const at = (date, hhmm, tz) => { const [h, m] = hhmm.split(':').map(Number); const [y, mo, d] = date.split('-').map(Number); return Date.UTC(y, mo - 1, d, h, m) - tzOffMin(date, tz) * 60000; };
const stamp = ms => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
const escTxt = s => String(s || '').replace(/\\/g, '\\\\').replace(/[,;]/g, m => '\\' + m).replace(/\n/g, '\\n');
const fold = line => { const out = []; let s = line; while (s.length > 74) { out.push(s.slice(0, 74)); s = ' ' + s.slice(74); } out.push(s); return out.join('\r\n'); };

export function icsFor(parts, pid) {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//AIST MAIA//Workshop portal//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'X-WR-CALNAME:AIST × MAIA workshop', 'REFRESH-INTERVAL;VALUE=DURATION:PT1H', 'X-PUBLISHED-TTL:PT1H'];
  const now = stamp(Date.now());
  for (const { w, st, pp } of parts) {
    const meta = workshopMeta(w), tz = meta.tz, dateOf = k => meta.days.find(d => d.key === k).date;
    const names = Object.fromEntries(pp.people.map(p => [p.id, p.name]));
    const mine = (st.settings.ones || {}).released ? st.ones.filter(o => [o.a, o.b, o.c].includes(pid)) : [];
    for (const s of st.sessions) {
      if (s.status === 'cancelled' || s.kind === 'break') continue;
      const date = dateOf(s.day), start = at(date, s.start, tz);
      const end = !s.end ? start + 4 * 3600e3 : at(date, s.end, tz) + (s.end < s.start ? 864e5 : 0);   // "till late" = 4 h; past midnight = next day
      const one = mine.find(o => o.session === s.id);
      const who = one ? [one.a, one.b, one.c].filter(x => x && x !== pid).map(x => names[x] || x).join(' and ') : '';
      const title = one ? `1:1 with ${who}` : s.title + ((s.speakers || []).length ? ` (${s.speakers.map(x => names[x] || x).join(', ')})` : '');
      lines.push('BEGIN:VEVENT', `UID:${w}-${s.id}@workshop.aist.now`, `DTSTAMP:${now}`, `DTSTART:${stamp(start)}`, `DTEND:${stamp(Math.max(end, start + 15 * 60000))}`,
        fold(`SUMMARY:${escTxt(title)}`), fold(`LOCATION:${escTxt(one && one.spot ? one.spot : s.place || st.settings.venue.name)}`),
        ...(s.text ? [fold(`DESCRIPTION:${escTxt(s.text)}`)] : []), 'END:VEVENT');
    }
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}
