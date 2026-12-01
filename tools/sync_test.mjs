// node tools/sync_test.mjs  — run the Airtable sync against the real base with a fake hub; prints a summary.
import { readFileSync, writeFileSync } from 'node:fs';
import { syncAll } from '../src/sync.js';
// AIRTABLE_API_KEY=… AIRTABLE_BASE=app… [CRM_BASE=app… CRM_DIRECTORY_TABLE=tbl…] node tools/sync_test.mjs [out.json]
const { AIRTABLE_API_KEY, AIRTABLE_BASE, CRM_BASE, CRM_DIRECTORY_TABLE } = process.env;
if (!AIRTABLE_API_KEY || !AIRTABLE_BASE) { console.error('Set AIRTABLE_API_KEY and AIRTABLE_BASE.'); process.exit(1); }
const env = { AIRTABLE_API_KEY, AIRTABLE_BASE, CRM_BASE, CRM_DIRECTORY_TABLE };
const saved = {};
const hub = { async putPeople(w, people, meta) { saved[w] = { people, meta }; return { v: 1, changed: true }; } };
const t0 = Date.now();
const r = await syncAll(env, hub);
console.log('report', JSON.stringify(r), (Date.now() - t0) + 'ms');
for (const w of Object.keys(saved)) {
  const ps = saved[w].people;
  console.log(w, ps.length, 'people;', ps.filter(p => p.role === 'speaker').map(p => p.name).join(', '));
  console.log('  roles', JSON.stringify(ps.reduce((a, p) => (a[p.role] = (a[p.role] || 0) + 1, a), {})), 'photos', ps.filter(p => p._photo).length,
    'crm-bios', ps.filter(p => p.bio).length, 'registered', ps.filter(p => p._registered).length, 'unmatched', ps.filter(p => p._unmatched).map(p => p.name));
  console.log('  sample orgs:', ps.slice(0, 12).map(p => `${p.name} [${p.org}]`).join('; '));
}
writeFileSync(process.argv[2] || '/dev/null', JSON.stringify(saved));
