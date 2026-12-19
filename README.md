# Retreat portal

A website for a weekend retreat, made for phones at a venue with patchy signal. Attendees see what's on now, the
schedule, their 1:1s, their room, who's coming, and the practical details. Organizers get one page to run the weekend
from: schedule, 1:1 pairings, rooms, announcements and settings.

It's a template, adapted from the portal AIST and MAIA built for their Fall 2026 workshop weekends. Each group runs its
own copy for free on Cloudflare, and attendee data comes from a Google Sheet (usually your registration form's responses).

**To set up your own copy, follow [SETUP.md](SETUP.md).** It takes about an hour the first time, and you need no
coding experience beyond copying commands into a terminal.

## Try it first

You need [Node.js](https://nodejs.org) 22.15 or newer.

```
node tools/localdev.mjs
```

Open http://localhost:8807 and sign in as "Grace Hopper", an invented attendee. The organizer page is
http://localhost:8807/admin, passcode `dev-pass`. Everyone in the demo is invented, and nothing is saved: restarting
starts over.

## What attendees get

- **Now:** what's happening and what's next, their next 1:1, announcements, and a countdown before the weekend starts.
- **Schedule:** a calendar with each session as tall as it is long, parallel talks side by side, and a red line at the
  current time. All three days on a laptop, one day at a time on a phone.
- **Small groups:** each round's topics, with a button to pick one.
- **1:1s:** who they're meeting each round and where. From anyone's profile they can request a 1:1 with them, until
  30 minutes before each round. Only organizers see requests.
- **People:** names, faces, affiliations and profiles, with search, filters by school, and a quiz for learning names.
  Photos are small versions made by Google Drive, so a page of 60 faces loads about 2 MB instead of 100.
- **Info:** getting there, their room and roommates, a packing list to tick off, community health contacts with an
  anonymous note box, house notes and Wi-Fi, and links for after the weekend.
- A calendar subscription, and an offline copy for when there's no signal.
- **Feedback** at `/feedback`: rate each session from the live schedule, plus a few questions. Anonymous unless they type a name.

## What organizers get (`/admin`)

- **Readiness:** a checklist of what's not set up yet, each line linking to where you fix it.
- **Schedule:** add, move, cancel and delete sessions; shift the rest of a day; draft or published.
- **1:1s:** a grid of everyone against each round. "Pair everyone" fills every round at once (schools mixed, speakers
  with students, nobody meeting twice, no roommates, requests first). Click any cell to change a partner; whoever that
  leaves alone is re-paired. Nothing reaches attendees until you save and publish. Requests that come in after you save
  are moved in automatically at each round's cutoff.
- **Rooms, People, Announce, Settings, Notes** (the anonymous box), **Feedback** (download every response) and
  **Changes** (every edit, with undo back to any point).

## How it works

One [Cloudflare Worker](https://developers.cloudflare.com/workers/) serves the site, with one Durable Object (a small
database) holding everything organizers edit. Every 10 minutes it reads your Google Sheet, sends new feedback to it, and
moves late 1:1 requests into the pairings. There is no build step and nothing to install besides Node.

Cloudflare's free plan covers a retreat many times over, and the Google Sheets API is free. See SETUP.md for the details.

| File | What it is |
|---|---|
| `src/config.js` | **The file you edit:** event name, dates, time zone, your registration forms and their column headings |
| `src/seed.js` | The starting schedule and settings (organizers change both on the organizer page) |
| `src/sync.js` | Reads the sheet into a list of people |
| `src/google.js` | Signs in to Google as your service account; reads the sheet, writes feedback, fetches photos |
| `src/index.js` | The Worker: sign-in, pages and the API |
| `src/hub.js`, `src/ops.js` | The Durable Object, and every change organizers can make |
| `public/` | The pages: `app.js` (attendees), `admin.js` (organizers), `feedback.js` |
| `public/img/hero*.webp` | The header picture. Make your own with `tools/make_background.py` |
| `tools/check_sheet.mjs` | Checks your sheet and prints who would be on the list, before you deploy |

## Who can see what

- Attendees sign in by typing their full name. **Set `EVENT_PASSCODE`** (SETUP.md, step 5) so a name alone isn't
  enough; without it, anyone who knows an attendee's full name can sign in as them.
- Phone numbers are shown only to organizers, except for the people you tick as on-site or community health contacts.
- Dietary needs are shown only to organizers and the person themselves.
- The site reads only the columns you list in `src/config.js`, so other answers on your form (health questions, for
  example) are never copied.

## Thanks

To the AIST and MAIA organizers, who built the original portal and shared it so other groups could use it.

## License

MIT for the code. The fonts in `public/fonts/` are Barlow Condensed and Libre Franklin, both under the SIL Open Font License.
