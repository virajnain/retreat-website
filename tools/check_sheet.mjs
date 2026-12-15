// Check your Google Sheet before deploying: reads it the way the site will and prints who would be on the list.
//   node tools/check_sheet.mjs path/to/service-account-key.json
// Nothing is written anywhere. Uses SHEET and WEEKENDS from src/config.js.
import { registerHooks } from 'node:module';
import { readFile } from 'node:fs/promises';

registerHooks({ resolve: (spec, ctx, next) => spec === 'cloudflare:workers'
  ? { url: 'data:text/javascript,export class DurableObject {}', shortCircuit: true } : next(spec, ctx) });
const { syncAll } = await import('../src/sync.js');
const { SHEET, WEEKENDS } = await import('../src/config.js');
const { seedWorkshop } = await import('../src/seed.js');

const keyFile = process.argv[2];
if (!keyFile) { console.log('usage: node tools/check_sheet.mjs path/to/service-account-key.json'); process.exit(1); }
const env = { GOOGLE_SERVICE_ACCOUNT: await readFile(keyFile, 'utf8') };
const out = {};
const hub = {   // just enough of the real Hub for a dry run
  async workshop(w) { return seedWorkshop(w); },
  async people() { return { people: [] }; },
  async apply() { return { changes: [] }; },
  async putPeople(w, people) { out[w] = people; return { changed: true }; },
};

console.log(`Reading sheet ${SHEET.id || '(SHEET.id is empty in src/config.js)'} as ${JSON.parse(env.GOOGLE_SERVICE_ACCOUNT).client_email}\n`);
try {
  const report = await syncAll(env, hub);
  for (const [w, people] of Object.entries(out)) {
    console.log(`${w} (${WEEKENDS[w].label}): ${people.length} people, ${people.filter(p => p._photo).length} with photos`);
    for (const p of people) console.log(`  ${p.name.padEnd(28)} ${p.role.padEnd(12)} ${(p.org || '').slice(0, 30).padEnd(31)} ${p._email || '(no email)'}${p._photo ? '  photo' : ''}${p._unmatched ? '  NOT ON ROSTER' : ''}`);
    const FIELD = { email: '_email', affiliation: 'org', pronouns: 'pron', photo: '_photo', bio: 'bio', ask: 'ask', help: 'help', needs: 'needs', contact: 'contact',
      phone: '_phone', diet: '_diet', bus: '_busRaw', room: '_room', lodging: '_lodging', roommate: '_roommate' };
    const blank = Object.entries(SHEET.registration).filter(([k, col]) => col && FIELD[k] && people.some(p => p._registered) && people.every(p => !p[FIELD[k]]));
    if (blank.length) console.log(`\n  No one has an answer for: ${blank.map(([k, col]) => `${k} ("${col}")`).join(', ')}. If your form asks these, check the column headings in src/config.js.`);
    console.log('');
  }
  for (const [k, v] of Object.entries(report)) if (typeof v === 'string') console.log(`${k}: ${v}`);
} catch (e) { console.error('Problem: ' + e.message); process.exit(1); }
