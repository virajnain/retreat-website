# Workshop portal

The portal for the AIST × MAIA workshop weekends. One Cloudflare Worker with a Durable Object (`src/hub.js`)
and a plain static app (`public/`). README.md explains how it fits together. Real attendees use this on their phones.

## Rules
- `src/ops.js` is the only place state changes. New edits are new ops, so the admin page, Ace and the log stay in step.
- No build step and no dependencies: plain ES modules. `public/pairing.js` is shared by the browser and the Worker.
- Keep the existing look. Tokens are in `public/app.css`; no decorative motion, no tilted or slanted shapes.
- Attendee data stays private: never send phone numbers, diets or health answers anywhere new.
- Never put secrets in the repo.

## Checking a change
- `node --check <file>` on every file you touch.
- `node tools/localdev.mjs 8807` runs the real Worker with invented people (organizer passcode `dev-pass`).

## Deploying
`npx wrangler deploy`. `docs/ci/` has the GitHub Actions setup we use, where merging to `main` deploys.
