# Workshop portal

The portal we built for the AIST × MAIA workshop weekends at Essex Woods in Fall 2026: three weekends, about 45 people
each, used on phones at a house with patchy signal. One Cloudflare Worker with a Durable Object (`src/hub.js`) and a
plain static app (`public/`). No build step and no dependencies.

This is a copy of our code with our Airtable ids, links and people taken out. It runs as a demo out of the box. To run
it for your own event you will need to change the parts listed under "Making it yours".

## Try it

```
node tools/localdev.mjs 8807
```

Open http://localhost:8807. This runs the real Worker in Node with an in-memory hub and the invented people from
`public/demo.js` on every weekend, so the whole organizer page works and a restart starts over. Attendees sign in with a
demo name ("Grace Hopper"). The organizer page is `/admin`, passcode `dev-pass`.

`python3 tools/devserver.py` serves `public/` alone with no caching; `/?demo=1&t=2026-11-14T11:20` shows the demo
weekend with the clock frozen.

## What it does

- **Attendees**: what's on now and next, the whole schedule (a calendar: hour ruler, blocks as tall as the session is long, parallel talks side by side, three days on one time scale on a laptop and one day at a time on a phone, a red now-line), their 1:1s, small-group topics, room and roommates,
  bus stop and times, names and faces with search (and a names quiz), packing list, community health contacts with
  an anonymous note box, a calendar subscription, and an offline copy for when there's no signal at the house.
- **Organizers** (`/admin`): readiness checklist, schedule editor, 1:1s, rooms, people (role, hide, community
  health, on-site contacts), announcements, bus check-in, settings, anonymous notes, change log, projector board link.
- **1:1s** is a grid of everyone against each round. "Pair everyone" fills every round at once (schools mixed, speakers
  with students, no pair twice, no roommates or two organizers, locked pairs and rounds that have happened left alone).
  Click a cell to pick someone's partner from a ranked list; whoever that leaves without a partner is re-paired and the
  message says who moved. Away/back, lock, meeting spot and "copy the list" are in the same picker. It's all a draft
  until Save (kept in localStorage, with Undo); when another organizer saves, rounds you haven't touched take their
  version and rounds you have are flagged.
  An open tab redraws itself when someone else changes the weekend, unless you're mid-edit (then it says so).
- **1:1 requests**: attendees ask to meet up to 3 people from a person's page, until 30 minutes before each round.
  Only organizers see them. Pairing puts them first, and the 10-minute cron moves in any that arrive after pairings are
  saved, once per round at its cutoff (locked pairs stay; the old partners pair up; the change log shows what moved).
- **Bus point people** get a secret link per stop from the Bus check-in tab (`/bus`): that stop's check-in only, no
  passcode, phone numbers for that stop's riders only. Links stop working after the weekend; the change log shows their taps.
- **Feedback (`/feedback`):** session list comes from the live schedule. Responses wait in the Hub until Airtable has them
  (Fall Feedback Responses and Fall Feedback Session Ratings); nothing identifies the sender unless they type a name.
- **Undo:** every edit keeps what it replaced, so the Changes tab and Ace can go back to any of the last 80 changes per
  weekend. Check-ins, topic picks and 1:1 requests stay.
- **Ace**, our Slack bot, edits the same data from a Slack channel through the API below. It can also start a code
  change: a coding agent makes it, it goes to a preview copy with invented people, and an approver merges it from
  Slack. The three workflows and the setup script for that are in `docs/ci/` (move them to `.github/workflows/` to use them).


## How people get in

| Who | How |
|---|---|
| Attendees and speakers | `/signin`: type your full name. It matches any spelling we have (roster, speaker list, registration form), ignores accents, case and hyphens, and accepts a nickname that starts the real first name ("Matt" for "Matthew") when the surname matches. Two people with the same name get asked which one they are. |
| Organizers | `/admin` with the organizer passcode. Organizers can open anyone's page (`/?w=W2&as=<id>`, or click a name on People). |
| The TV at the house | Admin → "Copy TV link" copies a short `http://…/tv/<code>` link that works for all three weekends, made for the TV's 2015 browser (`src/tv.js`). `/board?w=…&key=…` is the same board for modern browsers. |
| Calendar apps | Each person's page has a subscribe link (`/api/ics?k=<id>.<sig>`), signed so it works without a cookie. |


Read this before you put real people's details behind it: anyone who knows an attendee's full name can sign in as them.
That was a choice we made for a small event where everyone already had the list. If yours is different, put a shared
passcode in front of `/signin`.

## Where the data comes from

- **Edited in the portal** (Durable Object `Hub`, `src/hub.js`): schedule, 1:1 pairs, small-group topics and picks,
  announcements, settings (Wi-Fi, bus times, links, community health, packing list), per-person overrides (room, role,
  hidden, phone), bus check-ins, anonymous notes, and a change log. Every edit is a list of ops (`src/ops.js`) applied
  all-or-nothing; the admin page and Ace send the same ops.
- **Synced from Airtable every 10 minutes** (`src/sync.js`): the roster, confirmed speakers, and each weekend's
  registration form (photo, pronouns, the public profile answers, bus choice, room, dietary needs, lodging
  preferences). Health answers are never copied.
- Photos are proxied through `/photo/<attachment id>` (Airtable URLs expire) and cached at the edge.

## Making it yours

- `src/seed.js`: the weekends and their dates, the starting schedule, venue, bus stops, packing list, nearest hospital,
  and the Airtable record and table ids for each weekend.
- `src/sync.js`: this reads our Airtable tables and our registration form's questions by name ("Roster (participants &
  organizers)", "Please upload a photo", and so on). Yours will differ. The job of the file is to return a list of people
  per weekend, so you can replace it with any source that does that.
- `src/feedback.js` and `public/feedback.js`: the feedback form's questions and the two Airtable tables it writes to.
- `wrangler.toml`: base ids and `PUBLIC_URL`.
- The name "AIST/MAIA Workshop" and the address `workshop.aist.now` are written into the pages (`public/*.html`,
  `public/app.js`, `public/board.html`, `src/index.js`, `src/tv.js`, `src/ics.js`, `public/manifest.webmanifest`).
- The picture of the house is our venue. `tools/gen_lodge.py` made it with an image model from venue photos that are not
  in this repository; `tools/process_art.py` turns a raw picture into `public/img/lodge.webp` and `lodge-wide.webp`.

## Deploy

```
npx wrangler deploy
```

Secrets (`npx wrangler secret put NAME`): `AIRTABLE_API_KEY`, `COOKIE_SECRET`, `ADMIN_PASSCODE`, `ACE_KEY`.
Rotating `COOKIE_SECRET` signs everyone out and changes the calendar links.
`html_handling = "none"` in `[assets]` matters: without it Workers Assets redirects `/admin.html` to `/admin` and the Worker loops.

`npx wrangler deploy --env preview` deploys a second copy with invented people and no Airtable.

## API for Ace

`Authorization: Bearer $ACE_KEY`. `GET /api/ace/workshops`, `GET /api/ace/schedule?w=W1`, `GET /api/ace/people?w=W1&q=name`,
`GET /api/ace/ones?w=W1`, `POST /api/ace/apply {w, ops, actor}`. A name in an op must match exactly one person on that
weekend's list, or the edit fails and the error lists the candidates with their ids (speakers and topic hosts may also be
guests typed by name). Every op checks its values (times, links, people, session ids) before anything is saved.
Op reference: `src/ops.js`.


## Other tools

- `node tools/sync_test.mjs out.json` runs the Airtable sync from Node against your base with a fake hub.
- `node tools/shots.mjs <dir> "name|url|width[|height[|js]]" …` takes headless Chrome screenshots (the optional js runs
  first, e.g. a click); set `COOKIES="ws_s=…"` (from a curl sign-in) and `COOKIE_URL` for signed-in pages.

## License

MIT for the code. The fonts in `public/fonts/` are Barlow Condensed and Libre Franklin, both under the SIL Open Font License.
