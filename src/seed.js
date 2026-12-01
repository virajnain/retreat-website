// Defaults for the three Fall 2026 weekends. A workshop's state starts from here the first time it is
// read; after that the Durable Object holds it and organizers edit it (admin page or Ace in #fall-workshops).
// The schedule is last year's Essex Woods programme moved onto this year's bus times (4:15 pm out on
// Friday, 3:30 pm back on Sunday) and starts as a draft.
//
// record = that weekend's row in the Workshops table; lf = the table its registration form fills. Put your own ids here.

export const WORKSHOPS = {
  W1: { label: 'Workshop 1', dates: ['2026-11-06', '2026-11-07', '2026-11-08'], record: 'recXXXXXXXXXXXXX1', lf: 'tblXXXXXXXXXXXXX1', select: 'W1 · Nov 6–8' },
  W2: { label: 'Workshop 2', dates: ['2026-11-13', '2026-11-14', '2026-11-15'], record: 'recXXXXXXXXXXXXX2', lf: 'tblXXXXXXXXXXXXX2', select: 'W2 · Nov 13–15' },
  W3: { label: 'Workshop 3', dates: ['2026-11-20', '2026-11-21', '2026-11-22'], record: 'recXXXXXXXXXXXXX3', lf: 'tblXXXXXXXXXXXXX3', select: 'W3 · Nov 20–22' },
};
export const WIDS = Object.keys(WORKSHOPS);

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export function workshopMeta(w) {
  const W = WORKSHOPS[w], [d0, , d2] = W.dates;
  const m = +d0.slice(5, 7) - 1, a = +d0.slice(8), b = +d2.slice(8);
  return {
    id: w, label: W.label, title: 'AIST × MAIA Workshop', tz: 'America/New_York',
    dates: `${MONTHS[m]} ${a}–${b}, ${d0.slice(0, 4)}`, short: `${MONTHS[m].slice(0, 3)} ${a}–${b}`,
    days: [['fri', 'Friday'], ['sat', 'Saturday'], ['sun', 'Sunday']].map(([key, name], i) => ({ key, name, date: W.dates[i] })),
  };
}

const S = (id, day, start, end, title, kind, extra = {}) => ({ id, day, start, end, title, kind, speakers: [], ...extra });
export const seedSessions = () => [
  S('fri-bus', 'fri', '16:15', '17:15', 'Buses leave Cambridge', 'travel', { place: 'Harvard and MIT',
    text: 'One bus from each campus: 74 Mount Auburn St (Harvard) and 84 Massachusetts Ave (MIT Student Center). Be there 15 minutes early; the bus leaves on time.' }),
  S('fri-arrive', 'fri', '17:15', '17:45', 'Arrive at Essex Woods and settle in', 'house', { place: 'Essex Woods' }),
  S('fri-dinner', 'fri', '17:45', '18:45', 'Dinner', 'meal', { place: 'Dining room' }),
  S('fri-open', 'fri', '18:45', '19:30', 'Opening session', 'plenary', { place: 'Main room', required: true }),
  S('fri-break', 'fri', '19:30', '19:45', 'Break', 'break'),
  S('fri-talk', 'fri', '19:45', '20:30', 'Talk', 'talk', { place: 'Main room' }),
  S('fri-free', 'fri', '20:30', '', 'Free time', 'free', { place: 'All over', text: 'Happy hour, games in the dining area, and the fire pit.' }),

  S('sat-quiet', 'sat', '09:00', '11:00', 'Optional reading block', 'free', { place: 'Anywhere' }),
  S('sat-bfast', 'sat', '09:30', '10:30', 'Breakfast', 'meal', { place: 'Dining room' }),
  S('sat-talk1', 'sat', '11:00', '11:45', 'Talk', 'talk', { place: 'Main room' }),
  S('sat-break1', 'sat', '11:45', '12:00', 'Break', 'break'),
  S('sat-split-a', 'sat', '12:00', '13:00', 'Talk', 'talk', { place: 'Main room', group: 'split1' }),
  S('sat-split-b', 'sat', '12:00', '13:00', 'Talk', 'talk', { place: 'Second room', group: 'split1' }),
  S('sat-lunch', 'sat', '13:00', '14:00', 'Lunch', 'meal', { place: 'Dining room' }),
  S('sat-sgd1', 'sat', '14:00', '14:45', 'Small-group discussions, round 1', 'sgd', { place: 'Rooms are on the posters',
    text: 'Speakers and grad students each lead a discussion on their work. Pick one, then switch for round 2.' }),
  S('sat-sgd2', 'sat', '14:45', '15:30', 'Small-group discussions, round 2', 'sgd', { place: 'Rooms are on the posters' }),
  S('sat-walk', 'sat', '15:30', '16:30', 'Break and walk to the ocean', 'free', { place: 'Meet on the porch' }),
  S('sat-talk2', 'sat', '16:30', '17:15', 'Talk', 'talk', { place: 'Main room' }),
  S('sat-break2', 'sat', '17:15', '17:30', 'Break', 'break'),
  S('sat-ones1', 'sat', '17:30', '18:00', '1:1s, round 1', 'ones', { place: 'Your pair picks a spot' }),
  S('sat-ones2', 'sat', '18:00', '18:30', '1:1s, round 2', 'ones', { place: 'Your pair picks a spot' }),
  S('sat-dinner', 'sat', '18:30', '19:30', 'Dinner', 'meal', { place: 'Dining room' }),
  S('sat-talk3', 'sat', '19:30', '20:30', 'Talk', 'talk', { place: 'Main room' }),
  S('sat-free', 'sat', '20:30', '', 'Free time', 'free', { place: 'All over', text: 'Happy hour, games, and s’mores and a jam session at the fire pit.' }),

  S('sun-bfast', 'sun', '09:30', '10:30', 'Breakfast and pack up', 'meal', { place: 'Dining room' }),
  S('sun-talk1', 'sun', '10:30', '11:15', 'Talk', 'talk', { place: 'Main room' }),
  S('sun-rooms', 'sun', '11:00', '11:00', 'Bedrooms emptied', 'house', { place: 'Bags by the door' }),
  S('sun-talk2', 'sun', '11:30', '12:15', 'Talk', 'talk', { place: 'Main room' }),
  S('sun-ones3', 'sun', '12:15', '12:45', '1:1s, round 3', 'ones', { place: 'Your pair picks a spot' }),
  S('sun-lunch', 'sun', '12:45', '13:45', 'Lunch', 'meal', { place: 'Dining room' }),
  S('sun-careers', 'sun', '13:45', '14:30', 'Careers in AI safety and next steps', 'plenary', { place: 'Main room' }),
  S('sun-close', 'sun', '14:30', '15:15', 'Closing session and group photo', 'plenary', { place: 'Main room', required: true }),
  S('sun-bus', 'sun', '15:30', '16:45', 'Buses back to Cambridge', 'travel', { place: 'Driveway',
    text: 'Both buses stop at 84 Massachusetts Ave (MIT) and 74 Mount Auburn St (Harvard), back around 4:45.' }),
];

export const seedSettings = () => ({
  venue: { name: 'Essex Woods', full: 'Essex Woods Retreat Center', address: '1 Conomo Point Rd, Essex, MA 01929',
    mapUrl: 'https://maps.app.goo.gl/FnPZzM6wJhR9yEae9', wifi: null },
  bus: { out: '16:15', arrive: '17:15', back: '15:30', backArrive: '16:45',
    stops: [
      { key: 'harvard', name: 'Harvard', place: '74 Mount Auburn St', mapUrl: 'https://maps.app.goo.gl/AtfDmaABRz4LGCDJ8' },
      { key: 'mit', name: 'MIT', place: '84 Massachusetts Ave (Student Center)', mapUrl: 'https://maps.app.goo.gl/DyYhybfdW6iJPETf7' },
    ] },
  links: {
    conduct: null,   // { label: 'Code of conduct', url: 'https://…' }
    careers: null,
    chat: null, feedback: null, reimburse: null, photos: null, register: null,
  },
  contacts: [],
  ch: { ids: [], blurb: 'If anything this weekend makes you uncomfortable, or you’d like to talk something through, find one of the people below.' },
  info: {
    packing: [
      { t: 'Laptop, phone and chargers' },
      { t: 'Notebook and pen' },
      { t: 'Warm layers and a rain jacket', n: 'November on the coast' },
      { t: 'Shoes you can walk to the ocean in', n: 'The path can be muddy' },
      { t: 'Swimsuit', n: 'There is a hot tub' },
      { t: 'Toothbrush, toothpaste, body wash, shampoo, deodorant' },
      { t: 'Any medications you take' },
      { t: 'Any specific food you’ll want' },
      { t: 'Cards, board games or an instrument for free time' },
    ],
    house: [
      'Wear what you wear to lecture; there’s no dress code.',
      'Bedrooms must be emptied by 11 am on Sunday.',
      'Submit reimbursement requests within 30 days of the workshop.',
    ],
    emergency: { hospital: 'Addison Gilbert Hospital (24-hour emergency room)', address: '298 Washington St, Gloucester, MA 01930',
      phone: '(978) 283-4000', mapUrl: 'https://maps.google.com/?q=Addison+Gilbert+Hospital,+298+Washington+St,+Gloucester,+MA' },
  },
  ones: { includeSpeakers: true, includeOrganizers: false },
});

// Who sees the "share your career doc" pop-up (settings.careerNag), filled in once per weekend the first time it's read.
// Keyed by weekend, e.g. { W2: ['rec…', 'rec…'] }. Organizers edit the list from there.
export const CAREER_NAG_SEED = {};

export const seedWorkshop = w => ({ w, draft: true, sessions: seedSessions(), ones: [], announcements: [], settings: seedSettings(), people: {}, checkin: {}, sgd: {}, sgdPicks: {} });
