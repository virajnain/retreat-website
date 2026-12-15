# Retreat portal

A template for retreat websites: one Cloudflare Worker with a Durable Object (`src/hub.js`) and a plain static app
(`public/`). Attendees come from a Google Sheet (`src/sync.js`). README.md explains how it fits together; SETUP.md is
the guide for groups setting up their own copy. Real attendees use this on their phones.

## Rules
- `src/config.js` is the only file a group should need to edit. Don't hard-code an event name, place or school anywhere else.
- `src/ops.js` is the only place state changes. New edits are new ops, so the organizer page and the log stay in step.
- No build step and no dependencies: plain ES modules. `public/pairing.js` is shared by the browser and the Worker.
- Keep the existing look. Tokens are in `public/app.css`; no decorative motion, no tilted or slanted shapes.
- Attendee data stays private: never send phone numbers, diets or other answers anywhere new, and read only the sheet
  columns listed in `src/config.js`.
- Never put secrets in the repo, including service account key files.

## Checking a change
- `node --check <file>` on every file you touch.
- `node tools/localdev.mjs 8807` runs the real Worker with invented people (organizer passcode `dev-pass`).
- `node tools/check_sheet.mjs key.json` reads a real sheet without writing anything.

## Deploying
`npx wrangler deploy`.
