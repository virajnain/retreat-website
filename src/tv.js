// The board for the TV at the house, a 2015 Samsung (UN75J6630D). Its browser can't run public/board.html, which
// needs modern JavaScript and CSS, so here the Worker works out what's on and sends finished HTML. The page's only
// script is old-style JavaScript that swaps in fresh HTML, and the CSS sticks to floats, tables and plain colours.
// Keep the two boards in step: what counts as now and next is the same logic as render() in public/board.html.
import { esc } from './util.js';

const TZ = 'America/New_York', MAX_ROWS = 10;
const clock = ms => new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' }).format(new Date(ms)).toLowerCase();
const hm = t => { if (!t) return ''; const [h, m] = t.split(':').map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')}`; };
const ap = t => t ? (+t.split(':')[0] < 12 ? ' am' : ' pm') : '';
const text = s => esc(String(s ?? '').replace(/\p{Emoji_Presentation}\uFE0F?\s*/gu, ''));   // the TV has no emoji font and draws empty boxes
function offset(date) {
  const d = new Date(date + 'T12:00:00Z');
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(d).map(x => [x.type, x.value]));
  return (Date.UTC(+p.year, p.month - 1, +p.day, +p.hour, +p.minute) - d.getTime()) / 60000;
}

export const tvToday = ms => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date(ms));

export function tvFragment(D, t) {
  const abs = (day, hhmm) => {
    const date = D.workshop.days.find(d => d.key === day).date;
    const [h, m] = hhmm.split(':').map(Number), [y, mo, dd] = date.split('-').map(Number);
    return Date.UTC(y, mo - 1, dd, h, m) - offset(date) * 60000;
  };
  const start = s => abs(s.day, s.start);
  const end = s => { if (!s.end) return start(s) + 4 * 3600e3; const e = abs(s.day, s.end); return e < start(s) ? e + 864e5 : e; };   // "till late" = 4 h; past midnight = next day
  const today = tvToday(t);
  const day = D.workshop.days.find(d => d.date === today) || D.workshop.days.find(d => d.date > today) || D.workshop.days[2];
  const list = D.sessions.filter(s => s.day === day.key && s.kind !== 'break' && s.status !== 'cancelled').sort((a, b) => start(a) - start(b));
  const running = s => start(s) <= t && t < end(s) && s.start !== s.end;
  const cur = list.filter(s => running(s) && s.kind !== 'free');
  const curAny = cur.length ? cur : list.filter(running);
  const up = list.filter(s => start(s) > t), nextT = up[0] && start(up[0]), nxt = up.filter(s => start(s) === nextT);
  const wifi = (D.venue || {}).wifi;
  const mins = ms => Math.max(0, Math.round((ms - t) / 60000));
  const item = (s, isNow) => `<div class="item"><div class="strip"></div><div class="t">${hm(s.start)}${ap(s.start)}${s.end ? '–' + hm(s.end) + ap(s.end) : ''}</div>
    <div class="ttl">${text(s.title)}</div>${(s.speakers || []).length ? `<div class="who">${s.speakers.map(esc).join(', ')}</div>` : ''}
    <div class="where">${esc(s.place || '')}</div>${isNow && s.end ? `<div class="left">${mins(end(s))} min left</div>` : ''}
    ${(s.topics || []).length ? `<ul class="topics">${s.topics.map(x => `<li><b>${esc(x.title)}</b>, ${esc(x.host)}${x.place ? ` <span>(${esc(x.place)})</span>` : ''}</li>`).join('')}</ul>` : ''}</div>`;
  const rows = list.slice(); while (rows.length > MAX_ROWS && end(rows[0]) <= t) rows.shift();   // a long day drops what's over first
  return `<!--tv--><div class="hd"><div class="time">${clock(t)}</div><h1>AIST/MAIA Workshop</h1><p>${esc(day.name)} at ${esc(D.venue.name)}</p></div><div class="strip"></div>
  <div class="cols" id="cols"><div class="now" id="col-now">${curAny.length ? `<p class="label">Now</p>${curAny.slice(0, 2).map(s => item(s, true)).join('')}` : ''}
    ${nxt.length ? `<div class="next"><p class="label">Next, in ${mins(nextT)} min${nxt.length > 1 ? ', pick one' : ''}</p>${nxt.map(s => item(s, false)).join('')}</div>` : (!curAny.length ? '<p class="label">That’s everything today</p>' : '')}</div>
  <div class="day" id="col-day"><p class="label">${esc(day.name)}</p><table class="today">${rows.map(s => `<tr class="${running(s) ? 'on' : end(s) <= t ? 'past' : ''}"><td class="tt">${hm(s.start)}${ap(s.start)}</td><td class="n">${text(s.title)}</td><td class="w">${esc(s.place || '')}</td></tr>`).join('')}</table></div></div>
  <div class="ft"><table class="info"><tr><td class="site"><span>On your phone</span><b>workshop.aist.now</b></td>${wifi && wifi.name ? `<td><table class="wifi">
      <tr><th rowspan="2">Wi-Fi</th><td class="k">Network</td>${wifi.pass ? '<td class="k">Password</td>' : ''}</tr>
      <tr><td class="v">${esc(wifi.name)}</td>${wifi.pass ? `<td class="v">${esc(wifi.pass)}</td>` : ''}</tr></table></td>` : ''}</tr></table>
    <div class="ann">${(D.announcements || []).slice(0, 2).map(a => `<div><b>${clock(a.at)}</b>${text(a.text)}</div>`).join('')}</div></div>`;
}

export const tvPage = fragment => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="robots" content="noindex">
<title>Board · AIST/MAIA Workshop</title>
<noscript><meta http-equiv="refresh" content="60"></noscript>
<style>
@font-face { font-family: "Barlow Condensed"; font-weight: 600; src: url(/fonts/barlow-condensed-600.woff) format("woff"); }
@font-face { font-family: "Barlow Condensed"; font-weight: 700; src: url(/fonts/barlow-condensed-700.woff) format("woff"); }
@font-face { font-family: "Libre Franklin"; src: url(/fonts/libre-franklin.woff) format("woff"); }
html { font-size: 19.2px; font-size: 1vw; -webkit-text-size-adjust: none; }
html, body { margin: 0; height: 100%; overflow: hidden; cursor: none; }
body { background: #F3EEE3 url(/img/tv-ground.jpg) center; -webkit-background-size: cover; background-size: cover; color: #1B1F1F; font-family: "Libre Franklin", Arial, sans-serif; }
#b { position: absolute; top: 2.4rem; bottom: 1.4rem; left: 3.2rem; right: 3.2rem; overflow: hidden; }
.strip { height: .35rem; background: #0F89AB url(/img/tv-paint.jpg) center; }
.hd { height: 5.2rem; overflow: hidden; }
.hd h1 { float: left; margin: .9rem 2.2rem 0 0; font: 700 3rem/1 "Barlow Condensed", Arial, sans-serif; color: #0F89AB; }
.hd p { float: left; margin: 1.9rem 0 0; font-size: 1.5rem; color: #585F5D; }
.hd .time { float: right; font: 700 4.4rem/1 "Barlow Condensed", Arial, sans-serif; color: #0C6D88; }
.cols { position: absolute; top: 7.2rem; bottom: 7rem; left: 0; right: 0; overflow: hidden; }
.now { float: left; width: 48%; }
.day { float: right; width: 48%; }
.label { font: 600 1.9rem/1.1 "Barlow Condensed", Arial, sans-serif; color: #0C6D88; margin: 0 0 .5rem; }
.item { padding-bottom: .8rem; }
.item .t { margin-top: .9rem; font-size: 1.6rem; color: #585F5D; }
.item .ttl { font: 700 4.1rem/1 "Barlow Condensed", Arial, sans-serif; margin: .4rem 0; }
.item .who { font-size: 1.9rem; }
.item .where { font-size: 1.6rem; color: #585F5D; }
.item .left { font-size: 1.6rem; font-weight: 600; color: #B7412E; }
.next .ttl { font-size: 2.9rem; }
.topics { list-style: none; margin: .8rem 0 0; padding: 0; font-size: 1.5rem; }
.topics li { padding: .35rem 0; border-top: 1px solid #CFCAC0; }
.topics span { color: #585F5D; }
.today { width: 100%; border-collapse: collapse; table-layout: fixed; }
.today td { padding: .7rem .6rem .7rem 0; border-bottom: 1px solid #CFCAC0; font-size: 1.5rem; vertical-align: baseline; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.today .n { white-space: normal; }
.today .tt { width: 7.5rem; font: 700 1.9rem/1 "Barlow Condensed", Arial, sans-serif; }
.today .w { width: 12.5rem; padding-right: 0; color: #585F5D; font-size: 1.2rem; text-align: right; }
.today .on td { background: #EBE4D5; }
.today .on .tt { padding-left: .55rem; border-left: .35rem solid #0F89AB; color: #0C6D88; }
.today .past td { color: #B5B3AC; }
.ft { position: absolute; bottom: 0; left: 0; right: 0; height: 6.3rem; padding-top: .6rem; overflow: hidden; border-top: 1px solid #CFCAC0; font-size: 1.4rem; line-height: 1.2; }
/* The Wi-Fi card and site link float right; .ann's overflow makes it stop at their left edge, so announcements wrap beside them instead of running under them.
   Lines are 1.68rem (1.4rem x 1.2). The newest announcement gets up to 3 whole lines; the second gets whatever whole lines are left after a .2rem gap
   (.ann is 3 lines + the gap), so text is always cut between lines, and if the first fills all 3 the second doesn't show. */
.ann { overflow: hidden; max-height: 5.24rem; }
.ann div { overflow: hidden; max-height: 5.04rem; }
.ann div + div { margin-top: .2rem; }
.ann b { margin-right: .8rem; color: #0C6D88; }
.info { float: right; margin-left: 2.6rem; border-collapse: collapse; white-space: nowrap; }
.info td { padding: 0; vertical-align: bottom; }
.info .site { padding: 0 2.6rem .55rem 0; }
.info .site span { display: block; margin-bottom: .2rem; font-size: 1.3rem; color: #3E4442; }
.info .site b { font: 700 2.1rem/1 "Barlow Condensed", Arial, sans-serif; color: #0C6D88; }
.wifi { border-collapse: collapse; background: #FFFFFF; border: 1px solid #CFCAC0; border-left: .35rem solid #0F89AB; }
.wifi th { padding: .5rem 1.6rem .5rem 1.1rem; vertical-align: middle; text-align: left; font: 700 2.3rem/1 "Barlow Condensed", Arial, sans-serif; color: #0C6D88; }
.wifi .k { padding: .55rem 1.6rem 0 0; vertical-align: bottom; font-size: 1.3rem; color: #3E4442; }
.wifi .v { padding: .2rem 1.6rem .55rem 0; vertical-align: bottom; font: 700 2.1rem/1 "Barlow Condensed", Arial, sans-serif; color: #1B1F1F; }
#off { display: none; position: absolute; bottom: 1.4rem; right: 3.2rem; padding-left: 1rem; background: #F3EEE3; font-size: 1.5rem; color: #585F5D; }
</style>
</head>
<body>
<div id="b">${fragment}</div>
<div id="off">No connection, showing the last update</div>
<script>
// Old-style JavaScript on purpose: this has to run on the TV's 2015 browser. Check with an ES3/ES5 parser after editing.
(function () {
  var box = document.getElementById('b'), off = document.getElementById('off');
  var fails = 0, born = new Date().getTime();
  // The browser's toolbar takes part of the screen, and how much text a day has varies. Start at full size and
  // step down until both columns fit. Everything is sized in rem, so this one number scales the whole board.
  function fit() {
    var root = document.documentElement, size = (window.innerWidth || root.clientWidth) / 100, i, cols, now, day;
    for (i = 0; i < 16; i = i + 1) {
      root.style.fontSize = size + 'px';
      cols = document.getElementById('cols'); now = document.getElementById('col-now'); day = document.getElementById('col-day');
      if (!cols || (now.offsetHeight <= cols.clientHeight && day.offsetHeight <= cols.clientHeight)) break;
      size = size * 0.97;
    }
  }
  function done(ok, html) {
    if (ok) { fails = 0; box.innerHTML = html; off.style.display = 'none'; fit(); }
    else { fails = fails + 1; if (fails >= 3) off.style.display = 'block'; }
    // A fresh page every 6 hours keeps a long-running old browser healthy. Only when online: a failed reload would strand the TV on an error page.
    if (ok && new Date().getTime() - born > 216e5) location.reload();
  }
  function tick() {
    var x = new XMLHttpRequest();
    var sep = location.search ? '&' : '?';
    x.onreadystatechange = function () {
      if (x.readyState !== 4) return;
      done(x.status === 200 && x.responseText.indexOf('<!--tv-->') === 0, x.responseText);
    };
    x.open('GET', location.pathname + location.search + sep + 'f=1&_=' + new Date().getTime(), true);
    x.send(null);
  }
  fit();
  window.onload = fit;
  window.onresize = fit;
  setTimeout(fit, 2000);   // again once the fonts are in, since they change how much room the text takes
  setInterval(tick, 20000);
})();
</script>
</body>
</html>
`;
