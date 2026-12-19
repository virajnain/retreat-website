// Google Sheets and Drive, signed in as the service account in the GOOGLE_SERVICE_ACCOUNT secret (the JSON key file).
// No libraries: the service account's sign-in is a JWT signed with its private key, using the Worker's built-in crypto.
import { b64url } from './util.js';

const SCOPES = 'https://www.googleapis.com/auth/spreadsheets https://www.googleapis.com/auth/drive.readonly';
let cached = null;   // { token, exp } for this Worker instance; a token lasts an hour

function account(env) {
  if (!env.GOOGLE_SERVICE_ACCOUNT) throw new Error('GOOGLE_SERVICE_ACCOUNT is not set. See SETUP.md, step 3.');
  try { const a = JSON.parse(env.GOOGLE_SERVICE_ACCOUNT); if (a.client_email && a.private_key) return a; } catch {}
  throw new Error('GOOGLE_SERVICE_ACCOUNT should be the whole JSON key file you downloaded from Google Cloud.');
}
export const serviceEmail = env => { try { return account(env).client_email; } catch { return ''; } };

async function token(env) {
  if (cached && cached.exp > Date.now() + 60000) return cached.token;
  const a = account(env), now = Math.floor(Date.now() / 1000), enc = new TextEncoder();
  const part = o => b64url(enc.encode(JSON.stringify(o)));
  const unsigned = `${part({ alg: 'RS256', typ: 'JWT' })}.${part({ iss: a.client_email, scope: SCOPES, aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 })}`;
  const der = Uint8Array.from(atob(a.private_key.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '')), c => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, enc.encode(unsigned)));
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${b64url(sig)}` }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw new Error(`Google sign-in failed: ${j.error_description || j.error || r.status}`);
  cached = { token: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 };
  return cached.token;
}

async function google(env, url, init = {}) {
  const r = await fetch(url, { ...init, headers: { ...(init.headers || {}), Authorization: 'Bearer ' + await token(env) } });
  if (!r.ok) {
    const msg = ((await r.json().catch(() => ({}))).error || {}).message || r.status;
    if (r.status === 403 || r.status === 404) throw new Error(`Google said “${msg}”. Is the sheet shared with ${serviceEmail(env)}?`);
    throw new Error(`Google said “${msg}”`);
  }
  return r;
}
const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets/';
const range = tab => encodeURIComponent(`'${String(tab).replace(/'/g, "''")}'`);

// A tab as a list of rows, each an object keyed by the column heading. Blank rows are skipped.
export async function readTab(env, sheetId, tab) {
  let r;
  try { r = await google(env, `${SHEETS}${sheetId}/values/${range(tab)}?valueRenderOption=FORMATTED_VALUE&dateTimeRenderOption=FORMATTED_STRING`); }
  catch (e) { if (/parse range/i.test(e.message)) throw new Error(`The sheet has no tab called “${tab}”. Check the tab names in src/config.js against the tabs at the bottom of the sheet.`); throw e; }
  const [head = [], ...rows] = (await r.json()).values || [];
  const keys = head.map(h => String(h || '').trim());
  return rows.filter(row => row.some(c => String(c ?? '').trim())).map((row, i) => ({ _row: i + 2, ...Object.fromEntries(keys.map((k, j) => [k, String(row[j] ?? '').trim()])) }));
}

// Add rows at the bottom of a tab, making the tab (with a heading row) first if it isn't there yet.
export async function appendRows(env, sheetId, tab, heading, rows) {
  const meta = await (await google(env, `${SHEETS}${sheetId}?fields=sheets.properties.title`)).json();
  if (!(meta.sheets || []).some(s => s.properties.title === tab)) {
    await google(env, `${SHEETS}${sheetId}:batchUpdate`, { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ requests: [{ addSheet: { properties: { title: tab } } }] }) });
    rows = [heading, ...rows];
  }
  await google(env, `${SHEETS}${sheetId}/values/${range(tab)}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ values: rows }) });
}

// A file from Drive (a photo uploaded through a Google Form). The service account needs access to it: share the
// form's upload folder with the service account's email.
export async function driveFile(env, fileId) {
  return google(env, `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`);
}
// A small version of a Drive image, about `size` pixels on its longer side: a few dozen KB instead of a phone photo's
// several MB, and always a JPEG or PNG, so iPhone HEIC photos show in every browser. Drive makes these itself; for a
// file that isn't public, the link has to be fetched signed in. Falls back to the original if Drive has no thumbnail.
export async function driveThumb(env, fileId, size = 480) {
  try {
    const meta = await (await google(env, `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?fields=thumbnailLink&supportsAllDrives=true`)).json();
    if (meta.thumbnailLink) {
      const r = await fetch(meta.thumbnailLink.replace(/=s\d+$/, '') + `=s${size}`, { headers: { Authorization: 'Bearer ' + await token(env) } });
      if (r.ok && /^image\//.test(r.headers.get('content-type') || '')) return r;
    }
  } catch {}   // no thumbnail to be had: the original will do
  return driveFile(env, fileId);
}
// "https://drive.google.com/open?id=X", ".../file/d/X/view" or a bare id → X
export const driveId = s => (/[?&]id=([\w-]{20,})/.exec(s) || /\/d\/([\w-]{20,})/.exec(s) || [])[1] || '';
