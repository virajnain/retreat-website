// Everything that makes this portal yours. Edit this file, then deploy (see SETUP.md).
// The browser gets a copy of EVENT through /event.js, so it shows up on every page.

export const EVENT = {
  name: 'AI Safety Retreat',         // the header, page titles, sign-in page, calendar name
  shortName: 'Retreat',              // the label under the home-screen icon on phones
  timeZone: 'America/New_York',      // where the retreat happens: https://en.wikipedia.org/wiki/List_of_tz_database_time_zones
  // Optional: who people ask about the site itself. Shown on the sign-in page when a name isn't found.
  contact: 'an organizer',
};

// One entry per weekend. Most groups run one; add W2, W3 … to run several from the same site.
// dates are the Friday, Saturday and Sunday. Each weekend reads its own registration tab (and roster tab, if you use one).
export const WEEKENDS = {
  W1: { label: 'Spring retreat', dates: ['2027-04-09', '2027-04-10', '2027-04-11'], registrationTab: 'Form Responses 1', rosterTab: '' },
};

// Where attendees come from: one Google Sheet, read every 10 minutes. Share it with the service account's email (SETUP.md).
export const SHEET = {
  id: '',   // the long part of the sheet's address: docs.google.com/spreadsheets/d/<this part>/edit

  // The registration form's questions. Each value is the start of the column heading in the sheet, so
  // 'Your full name' matches "Your full name (as you'd like it on your name tag)". Leave one '' if your form doesn't ask it.
  // Only these columns are ever read. Anything else on the form (health questions, for example) is never copied.
  registration: {
    name: 'Full name',                          // required
    email: 'Email',                             // strongly recommended: matches people to the roster and to repeat submissions
    attending: 'Will you be attending',         // optional: an answer of "No" leaves that person out
    role: 'Are you joining as',                 // optional: an answer containing "speaker" or "organizer"; anything else is a participant
    affiliation: 'School or organization',      // shown under their name; used to mix schools in 1:1s
    pronouns: 'Pronouns',
    photo: 'Photo',                             // a Google Form file upload, or a link to an image
    bio: 'Short bio',
    ask: 'Ask me about',
    help: 'How can you help other participants',
    needs: 'How can others help you',
    contact: 'How should people reach you',
    phone: 'Phone',                             // only organizers see it, plus attendees for on-site contacts
    diet: 'Dietary',                            // only organizers and the person see it
    bus: 'Bus',                                 // matched against the bus stop names in Settings
    room: 'Room',                               // usually filled in later by organizers
    lodging: 'Lodging preferences',
    roommate: 'Roommate request',
  },

  // Optional roster tab: a list your organizers keep of who is accepted. Leave rosterTab '' above to let everyone who
  // registers in. With a roster, it decides who is coming; registrations add photos and profiles and are matched by email or name.
  roster: {
    name: 'Name',
    email: 'Email',
    role: 'Role',
    affiliation: 'Affiliation',
    phone: 'Phone',
  },

  // The tab the feedback form writes to. It is created if it doesn't exist. Leave '' to keep feedback only in the
  // organizer page's Feedback download.
  feedbackTab: 'Feedback',
};
