// node tools/localdev.mjs [port]: the real Worker (src/index.js) running in Node, with an in-memory Durable
// Object, public/ as the static assets and the invented people from public/demo.js on every weekend in src/config.js.
// For trying the organizer page end to end without touching the live data. Nothing is written to disk;
// restarting starts over. Organizer passcode: dev-pass. Attendees sign in with a demo name ("Grace Hopper").
import { registerHooks } from 'node:module';
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';

registerHooks({ resolve: (spec, ctx, next) => spec === 'cloudflare:workers'
  ? { url: 'data:text/javascript,export class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }', shortCircuit: true }
  : next(spec, ctx) });
const { default: worker } = await import('../src/index.js');
const { Hub } = await import('../src/hub.js');
const { demoPeople } = await import('../src/demo-people.js');
const { WIDS } = await import('../src/seed.js');
const { DEMO } = await import('../public/demo.js');

const port = +process.argv[2] || 8807;
const PUB = new URL('../public/', import.meta.url).pathname;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.webp': 'image/webp', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };

const m = new Map();
const storage = { async get(k) { return m.has(k) ? structuredClone(m.get(k)) : undefined; }, async put(k, v) { for (const [key, val] of typeof k === 'object' ? Object.entries(k) : [[k, v]]) m.set(key, structuredClone(val)); }, async delete(k) { m.delete(k); } };
const hub = new Hub({ storage }, {});
globalThis.caches = { default: { match: async () => undefined, put: async () => {} } };

const people = demoPeople();
for (const w of WIDS) {
  await hub.putPeople(w, people, { roster: people.length, registered: people.filter(p => p._registered).length });
  // The demo's venue, bus stops and info, so every page has something to show. Organizers set these on the Settings tab.
  const { venue, bus } = DEMO.workshop;
  await hub.apply(w, [['venue.name', venue.name], ['venue.address', venue.address], ['venue.wifi', venue.wifi], ['bus.stops', bus.stops],
    ['info.emergency', DEMO.info.emergency], ['contacts', DEMO.workshop.contacts], ['ch.ids', DEMO.ch.ids]].map(([path, value]) => ({ op: 'settings.set', path, value })), 'Local demo');
}

const env = {
  HUB: { idFromName: () => 'hub', get: () => hub },
  COOKIE_SECRET: 'local-dev-secret', ADMIN_PASSCODE: 'dev-pass', ...(process.env.EVENT_PASSCODE ? { EVENT_PASSCODE: process.env.EVENT_PASSCODE } : {}),
  ASSETS: { async fetch(req) {
    const path = normalize(decodeURIComponent(new URL(req.url).pathname)).replace(/^(\.\.[/\\])+/, '');
    try { return new Response(await readFile(join(PUB, path)), { headers: { 'content-type': TYPES[extname(path)] || 'application/octet-stream', 'cache-control': 'no-store' } }); }
    catch { return new Response('not found', { status: 404 }); }
  } },
};

http.createServer(async (req, res) => {
  try {
    const chunks = []; for await (const c of req) chunks.push(c);
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) if (v != null && !['host', 'connection', 'content-length'].includes(k)) headers.set(k, Array.isArray(v) ? v.join(', ') : v);
    const r = await worker.fetch(new Request(`http://localhost:${port}${req.url}`, { method: req.method, headers,
      body: ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.concat(chunks) }), env, { waitUntil() {} });
    const out = {}; r.headers.forEach((v, k) => { if (k !== 'set-cookie') out[k] = v; });
    const set = r.headers.getSetCookie().map(c => c.replace(/;\s*Secure/i, ''));   // plain http on localhost
    if (set.length) out['set-cookie'] = set;
    res.writeHead(r.status, out); res.end(Buffer.from(await r.arrayBuffer()));
  } catch (e) { console.error(e); res.writeHead(500); res.end(String(e)); }
}).listen(port, () => console.log(`retreat portal (local, demo people) on http://localhost:${port}  organizer passcode: dev-pass`));
