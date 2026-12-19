# Setting up your retreat portal

This guide takes you from nothing to a working site for your retreat. Plan on about an hour the first time. Each group
runs its own copy, so your attendees' details stay in your own Google and Cloudflare accounts.

**What you need**

- A Google account (for the registration form, the sheet, and a free Google Cloud project)
- A free [Cloudflare](https://dash.cloudflare.com/sign-up) account (it hosts the site)
- A computer with [Node.js](https://nodejs.org) 22.15 or newer, and a terminal (Terminal on a Mac, PowerShell on Windows)
- Optional: a [GitHub](https://github.com) account, to keep your copy of the code

**What it costs:** nothing, for a normal retreat. See [Costs](#costs) at the end.

---

## 1. Get the code

On the template's GitHub page, click **Use this template** (or **Fork**) to make your own copy, then download it:

```
git clone https://github.com/YOUR-ACCOUNT/YOUR-COPY.git
cd YOUR-COPY
```

No GitHub? Click **Code → Download ZIP** on the template page, unzip it, and open a terminal in that folder.

Check that it runs: `node tools/localdev.mjs`, then open http://localhost:8807 and sign in as "Grace Hopper". That's the
demo with invented people. Press Ctrl+C in the terminal to stop it.

## 2. Make the registration form and its sheet

The site reads attendees from a Google Sheet. The easiest sheet is the one a Google Form fills in.

1. Make a [Google Form](https://forms.google.com) for registration. Ask whatever you need. The site can use the answers
   to these questions, and the headings below are what it looks for by default (you can change them in step 4):

   | Question | Default heading | Notes |
   |---|---|---|
   | Full name | `Full name` | Required. This is what people type to sign in, so ask for the name they go by. |
   | Email | `Email` | Turn on **Collect email addresses** in the form's settings. Used to spot repeat submissions. |
   | Will you be attending? | `Will you be attending` | Optional. Anyone who answers "No" is left out. |
   | Are you joining as a participant, speaker or organizer? | `Are you joining as` | Optional. Or set roles on the organizer page. |
   | School or organization | `School or organization` | Shown under their name, and used to mix schools in 1:1s. |
   | Pronouns | `Pronouns` | |
   | Photo of yourself | `Photo` | A **File upload** question (images only). See the note below. |
   | Short bio | `Short bio` | |
   | Ask me about | `Ask me about` | |
   | How can you help other participants? | `How can you help other participants` | |
   | How can others help you? | `How can others help you` | |
   | How should people reach you? | `How should people reach you` | |
   | Phone number | `Phone` | Only organizers see it. |
   | Dietary restrictions | `Dietary` | Only organizers and the person see it. |
   | Which bus stop? | `Bus` | Only if you run a bus. Answers should contain the stop names you set in Settings. |
   | Lodging preferences / Roommate request | `Lodging preferences`, `Roommate request` | Shown to organizers on the Rooms tab. |

   Any other question (health questions, for example) is fine to ask: the site never reads columns that aren't listed.

2. In the form, open **Responses → Link to Sheets → Create a new spreadsheet**. That sheet is the one the site reads. Its
   first tab is called **Form Responses 1**.

   **Two forms?** If, say, students and speakers fill in different forms, that's fine: each form gets its own sheet,
   and you list both in step 4, each with the role everyone on it has. You can also point the site at another tab, such
   as a cleaned-up copy of the responses with only the people who are coming.

3. Optional: **a roster tab.** If you accept people first and want only accepted people to get in, add a tab to the same
   sheet called `Roster` with columns `Name`, `Email`, `Role` and `Affiliation`. Then only people on the roster are on
   the site, and their registration answers fill in their profile. Without a roster, everyone who registers is in.

**About photos.** A File upload question saves photos to your Google Drive, in a folder named after the form
("... (File responses)"). People need to be signed in to Google to upload. The site doesn't show the uploads
themselves, which are often several MB each: it asks Drive for a small version of each one (about 480 pixels, a few
dozen KB), which loads quickly on venue Wi-Fi and turns iPhone HEIC photos into JPEGs every browser can show.

## 3. Give the site a Google "robot account"

The site reads your sheet by signing in as a *service account*, a Google account for programs. Setting one up takes
about 10 minutes, and nothing in this step costs money or needs a credit card.

1. Go to [console.cloud.google.com](https://console.cloud.google.com) and make a new project (the project picker at
   the top → **New project**). Name it after your retreat.
2. Turn on two APIs. Search the top bar for **Google Sheets API**, open it and click **Enable**. Do the same for
   **Google Drive API** (used only to show photos).
3. Make the account: **APIs & Services → Credentials → Create credentials → Service account**. Give it a name like
   `retreat-portal` and click **Done**. You can skip the optional steps.
4. Get its key: click the new service account, open the **Keys** tab, **Add key → Create new key → JSON**. A file
   downloads. **Treat it like a password:** don't email it around or commit it to GitHub.
5. Open the key file in a text editor and find `client_email`. It looks like
   `retreat-portal@your-project.iam.gserviceaccount.com`.
6. Share with that email, the same way you'd share with a person:
   - **The sheet:** Share → paste the email → **Editor** (Editor lets it add feedback; Viewer works if you don't want
     feedback in the sheet). With two forms, share both sheets.
   - **The photos folder** in Google Drive ("... (File responses)"): Share → the email → **Viewer**. With two forms,
     share both folders.

*If your university's Google account won't let you do this* (some schools block service account keys, or sharing
with addresses outside the school), do steps 1–6 with a personal Gmail account, and make the form and sheet from that
account too.

## 4. Tell the site about your retreat

Open `src/config.js` in any text editor and fill it in:

- **EVENT:** your retreat's name, the short name for phone home screens, and the time zone it happens in.
- **WEEKENDS:** the Friday, Saturday and Sunday dates. If you made a roster tab, put its name in `rosterTab`.
- **SHEET.id:** from your sheet's address, `docs.google.com/spreadsheets/d/`**`this-long-part`**`/edit`.
- **FORMS:** one entry per registration form.
  - `tab`: the tab with its responses (`Form Responses 1` unless you renamed it).
  - `sheet`: only if this form's responses are in a different sheet from SHEET.id; put that sheet's id here.
  - `role`: `'speaker'` if everyone on this form is a speaker (or `'organizer'`); leave `''` for participants, or to
    use the form's own role question.
  - `columns`: the start of each column heading. If your form says "What's your full name? (This is a public
    answer)", put `What's your full name`. Leave `''` for questions your form doesn't ask.
  - `extra`: any other questions to show on profiles, like `{ 'A key uncertainty of mine': 'One of my most important' }`.

Then check that the site can read the sheet:

```
node tools/check_sheet.mjs path/to/your-key.json
```

It lists everyone who would be on the site, and warns you about any column it couldn't find. Fix `src/config.js`
until the list looks right. Nothing is changed by running it.

## 5. Put it online with Cloudflare

1. In `wrangler.toml`, change `name = "retreat-portal"` to a name for your group, like `uchicago-retreat`. Your free
   address will be `https://uchicago-retreat.YOUR-ACCOUNT.workers.dev`.
2. Sign in to Cloudflare from the terminal (a browser window opens):
   ```
   npx wrangler login
   ```
3. Put the site online:
   ```
   npx wrangler deploy
   ```
   It prints your site's address at the end.
4. Add the secrets. Each command asks you to paste or type a value, except the first, which reads your key file:
   ```
   npx wrangler secret put GOOGLE_SERVICE_ACCOUNT < path/to/your-key.json
   npx wrangler secret put COOKIE_SECRET
   npx wrangler secret put ADMIN_PASSCODE
   npx wrangler secret put EVENT_PASSCODE
   ```
   - `COOKIE_SECRET`: any long random string. To make one, run
     `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`.
   - `ADMIN_PASSCODE`: the passcode organizers use at `/admin`. Share it only with organizers.
   - `EVENT_PASSCODE`: a word attendees type along with their name, like `pinecone`. Put it in your acceptance email.
     It isn't case-sensitive. Without it, anyone who knows an attendee's full name could sign in as them. You can skip
     it if that's fine for your event.

   Secrets take effect right away, with no need to deploy again.

## 6. Set it up from the organizer page

Go to `https://your-address/admin`, enter your name and the organizer passcode, and open **Readiness**. It lists
everything still to do, and each line links to the place you fix it:

- **People → Sync now** pulls your sheet straight away (after that it syncs every 10 minutes). If something's wrong,
  the error says what, such as a tab name that doesn't match.
- **Settings:** the venue's name, address and map link, Wi-Fi, bus stops and times (leave stops empty if people travel
  on their own), the nearest hospital, links, the packing list and house notes.
- **Schedule:** the site starts with a sample weekend. Rename, move, add and delete sessions until it's yours, then
  **Publish**. Sessions of kind "Small groups" get topics; sessions of kind "1:1 round" get pairings.
- **People:** tick who appears as **community health** contacts and **on-site contacts** (their phone numbers become
  visible to attendees). Change anyone's role here.
- **Rooms:** type a room for each person. They see their room and roommates on their own page.

To check what an attendee sees, click any name on the People tab.

## 7. Use a picture of your venue

The header shows a generic lakeside picture. To use your venue instead, take any photo or illustration of it and run:

```
python3 tools/make_background.py my-venue.jpg
npx wrangler deploy
```

It writes `public/img/hero.webp` (phones) and `hero-wide.webp` (laptops), fading the edges into the page. If the
interesting part ends up off-center, pass `--focus 0.3 0.5` (left of center) or similar. If a wide picture loses too
much on phones, give a second, narrower one with `--phone narrow.jpg`. It needs Python with Pillow and NumPy
(`pip install pillow numpy`).

## 8. Optional: your own address

To use an address like `retreat.yourgroup.org` instead of `workers.dev`, add the domain to Cloudflare, then in the
Cloudflare dashboard open **Workers & Pages → your worker → Settings → Domains & Routes → Add custom domain**.

---

## Running the weekend

**Two weeks before**
- Send the site's address and the event passcode to attendees. Ask them to add it to their home screen; it then works
  without signal.
- Watch **Readiness**: registrations, photos, speakers on talks, small-group topics.

**The week before**
- Assign rooms. Fill in small-group topics (open the session on the Schedule tab).
- **1:1s → Pair everyone**, check it over, **Save**, then **Publish to attendees** when you're ready for people to see
  their partners. Attendees can keep requesting 1:1s until 30 minutes before each round; requests that come in after
  you save are moved in automatically at that cutoff, and the Changes tab shows what moved.

**At the retreat**
- **Announce** posts a message to the top of everyone's page within a minute.
- If the schedule slips, **Schedule → Shift part of a day** moves everything after a time by some minutes.
- Someone leaving early? On the 1:1s tab, click their cell and choose **Away this round**; their partner gets re-paired.
- Check **Notes** for anonymous messages from the community health box.

**After**
- Attendees get the feedback form on their page. Responses arrive in the **Feedback** tab of your sheet within 10
  minutes, and **Feedback → Download** has all of them at any time.

**The next retreat:** change the dates in `src/config.js` and deploy. To start the schedule and pairings over, use
**Settings → Start this weekend over**. Or, to keep the old weekend, add a `W2` entry to `WEEKENDS`, give its forms
`weekend: 'W2'`, and the organizer page gets a switch between weekends.

## Costs

| | Cost | Why it's free for a retreat |
|---|---|---|
| Cloudflare Workers (the site) | $0 on the free plan | The free plan allows 100,000 requests a day; 50 people checking their phones all weekend use a small fraction. Static files are free and unlimited. If a limit were ever hit, requests fail for the rest of that day instead of billing you. |
| Cloudflare Durable Objects (the database) | $0 on the free plan | Included in the free plan, with up to 1 GB of storage. |
| Google Sheets and Drive APIs | $0 | Free within Google's per-minute limits. The site makes a handful of requests every 10 minutes. No billing account or card is needed. |
| Google Forms and Sheets | $0 | |
| A custom domain | Optional, about $10–15 a year | `workers.dev` addresses are free. |

## When something goes wrong

| What you see | What to do |
|---|---|
| "Google said … Is the sheet shared with …@….iam.gserviceaccount.com?" | Share the sheet with that exact email (step 3.6). |
| "The sheet has no tab called …" | The tab name in `src/config.js` must match the tab at the bottom of the sheet exactly. |
| People are missing | Run `node tools/check_sheet.mjs your-key.json`. Is the name column right? Did they answer "No" to attending? With a roster, are they on it? |
| Someone can't sign in | They type their name as it appears on the People tab. A nickname works if it starts their first name ("Matt" for "Matthew") and the surname matches. Check the event passcode too. |
| Photos don't show | Share the form's "(File responses)" folder with the service account email, and turn on the Google Drive API (step 3.2). Someone without a photo shows their initials. |
| Someone's profile shows an old or odd answer | If a person sends a form twice with the same email, their latest submission is used. Delete the row you don't want in the sheet; the site catches up within 10 minutes (or click **Sync now**). |
| "GOOGLE_SERVICE_ACCOUNT is not set" | Run the first command in step 5.4 again, pointing at the key file. |
| Organizers can't sign in | The passcode is the `ADMIN_PASSCODE` secret; set it again with `npx wrangler secret put ADMIN_PASSCODE`. |
| You want to see the site's logs | `npx wrangler tail` streams them while you use the site. |
