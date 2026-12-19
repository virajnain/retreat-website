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
// dates are the Friday, Saturday and Sunday. rosterTab is optional (see SHEET.roster below).
export const WEEKENDS = {
  W1: { label: 'Spring retreat', dates: ['2027-04-09', '2027-04-10', '2027-04-11'], rosterTab: '' },
};

// The Google Sheet the site uses by default: for the roster tab, feedback, and any form below without its own sheet.
// Share every sheet the site reads with the service account's email (SETUP.md, step 3).
export const SHEET = {
  id: '',   // the long part of the sheet's address: docs.google.com/spreadsheets/d/<this part>/edit

  // Optional roster tab: a list your organizers keep of who is accepted. With a roster, it decides who is coming;
  // registrations add photos and profiles and are matched by email or name. Leave rosterTab '' to let everyone who
  // registers in.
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

// The registration forms, read every 10 minutes. One is usual; use two if, say, students and speakers fill in
// different forms. Each form's responses are a tab in a sheet (Responses → Link to Sheets in Google Forms).
//   sheet    the sheet's id, if it isn't SHEET.id above
//   tab      the responses tab, usually 'Form Responses 1'
//   role     what everyone from this form is: 'participant', 'speaker' or 'organizer'. Leave '' to use the role column.
//   weekend  which weekend it's for (only matters if you run several)
//   columns  the start of the column heading for each answer, so 'Full name' matches "Full name (as on your name tag)".
//            Leave a question '' if your form doesn't ask it. Only these columns are ever read, so anything else on
//            the form (health questions, emergency contacts) is never copied.
//   extra    more questions to show on people's profiles: { 'Label on the profile': 'start of the column heading' }
export const FORMS = [
  {
    sheet: '', tab: 'Form Responses 1', role: '', weekend: 'W1',
    columns: {
      name: 'Full name',                          // required
      email: 'Email',                             // strongly recommended: matches people to the roster and to repeat submissions
      attending: 'Will you be attending',         // an answer of "No" leaves that person out
      role: 'Are you joining as',                 // an answer containing "speaker" or "organizer"; anything else is a participant
      affiliation: 'School or organization',      // shown under their name; used to mix schools in 1:1s
      pronouns: 'Pronouns',
      photo: 'Photo',                             // a Google Form file upload, or a link to an image
      bio: 'Short bio',
      ask: 'Ask me about',
      help: 'How can you help other participants',
      needs: 'How can others help you',
      contact: 'How should people reach you',     // links show up clickable
      phone: 'Phone',                             // only organizers see it, plus attendees for on-site contacts
      diet: 'Dietary',                            // only organizers and the person see it
      bus: 'Bus',                                 // matched against the bus stop names in Settings
      room: 'Room',                               // usually filled in later by organizers
      lodging: 'Lodging preferences',
      roommate: 'Roommate request',
    },
    extra: {},
  },
];
