// The starting point for each weekend: a sample schedule and settings. A weekend starts from here the first time
// it is read; after that organizers change everything on the organizer page (Schedule and Settings tabs), so you
// don't need to edit this file. Edit it only if you want a different starting schedule for every future retreat.
import { EVENT, WEEKENDS } from './config.js';

export const WORKSHOPS = WEEKENDS;
export const WIDS = Object.keys(WEEKENDS);

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export function workshopMeta(w) {
  const W = WEEKENDS[w], [d0, , d2] = W.dates;
  const m0 = +d0.slice(5, 7) - 1, m2 = +d2.slice(5, 7) - 1, a = +d0.slice(8), b = +d2.slice(8);
  const span = m0 === m2 ? `${MONTHS[m0]} ${a}–${b}` : `${MONTHS[m0]} ${a} – ${MONTHS[m2]} ${b}`;
  const short = m0 === m2 ? `${MONTHS[m0].slice(0, 3)} ${a}–${b}` : `${MONTHS[m0].slice(0, 3)} ${a} – ${MONTHS[m2].slice(0, 3)} ${b}`;
  return {
    id: w, label: W.label, title: EVENT.name, tz: EVENT.timeZone,
    dates: `${span}, ${d0.slice(0, 4)}`, short,
    days: [['fri', 'Friday'], ['sat', 'Saturday'], ['sun', 'Sunday']].map(([key, name], i) => ({ key, name, date: W.dates[i] })),
  };
}

const S = (id, day, start, end, title, kind, extra = {}) => ({ id, day, start, end, title, kind, speakers: [], ...extra });
export const seedSessions = () => [
  S('fri-travel', 'fri', '16:00', '17:00', 'Travel to the venue', 'travel', { place: 'See Getting there on the Info page' }),
  S('fri-arrive', 'fri', '17:00', '17:45', 'Arrive and settle in', 'house'),
  S('fri-dinner', 'fri', '17:45', '18:45', 'Dinner', 'meal', { place: 'Dining room' }),
  S('fri-open', 'fri', '18:45', '19:30', 'Opening session', 'plenary', { place: 'Main room', required: true }),
  S('fri-break', 'fri', '19:30', '19:45', 'Break', 'break'),
  S('fri-talk', 'fri', '19:45', '20:30', 'Talk', 'talk', { place: 'Main room' }),
  S('fri-free', 'fri', '20:30', '', 'Free time', 'free', { place: 'All over', text: 'Games, snacks and conversation.' }),

  S('sat-bfast', 'sat', '08:30', '09:30', 'Breakfast', 'meal', { place: 'Dining room' }),
  S('sat-talk1', 'sat', '09:45', '10:30', 'Talk', 'talk', { place: 'Main room' }),
  S('sat-break1', 'sat', '10:30', '10:45', 'Break', 'break'),
  S('sat-split-a', 'sat', '10:45', '11:45', 'Talk', 'talk', { place: 'Main room', group: 'split1' }),
  S('sat-split-b', 'sat', '10:45', '11:45', 'Talk', 'talk', { place: 'Second room', group: 'split1' }),
  S('sat-lunch', 'sat', '12:00', '13:00', 'Lunch', 'meal', { place: 'Dining room' }),
  S('sat-sgd1', 'sat', '13:00', '13:45', 'Small-group discussions, round 1', 'sgd', { place: 'Rooms are listed on each topic',
    text: 'Speakers and organizers each lead a discussion. Pick one, then switch for round 2.' }),
  S('sat-sgd2', 'sat', '13:45', '14:30', 'Small-group discussions, round 2', 'sgd', { place: 'Rooms are listed on each topic' }),
  S('sat-free1', 'sat', '14:30', '15:30', 'Break and walk outside', 'free'),
  S('sat-talk2', 'sat', '15:30', '16:15', 'Talk', 'talk', { place: 'Main room' }),
  S('sat-break2', 'sat', '16:15', '16:30', 'Break', 'break'),
  S('sat-ones1', 'sat', '16:30', '17:00', '1:1s, round 1', 'ones', { place: 'Your pair picks a spot' }),
  S('sat-ones2', 'sat', '17:00', '17:30', '1:1s, round 2', 'ones', { place: 'Your pair picks a spot' }),
  S('sat-dinner', 'sat', '18:00', '19:00', 'Dinner', 'meal', { place: 'Dining room' }),
  S('sat-talk3', 'sat', '19:00', '19:45', 'Talk', 'talk', { place: 'Main room' }),
  S('sat-free', 'sat', '19:45', '', 'Free time', 'free', { place: 'All over' }),

  S('sun-bfast', 'sun', '08:30', '09:30', 'Breakfast and pack up', 'meal', { place: 'Dining room' }),
  S('sun-talk1', 'sun', '09:45', '10:30', 'Talk', 'talk', { place: 'Main room' }),
  S('sun-rooms', 'sun', '10:30', '10:30', 'Bedrooms emptied', 'house', { place: 'Bags by the door' }),
  S('sun-ones3', 'sun', '10:45', '11:15', '1:1s, round 3', 'ones', { place: 'Your pair picks a spot' }),
  S('sun-careers', 'sun', '11:30', '12:15', 'Next steps in AI safety', 'plenary', { place: 'Main room' }),
  S('sun-lunch', 'sun', '12:15', '13:15', 'Lunch', 'meal', { place: 'Dining room' }),
  S('sun-close', 'sun', '13:15', '14:00', 'Closing session and group photo', 'plenary', { place: 'Main room', required: true }),
  S('sun-travel', 'sun', '14:30', '15:30', 'Travel home', 'travel'),
];

export const seedSettings = () => ({
  venue: { name: 'The venue', full: '', address: '', mapUrl: '', wifi: null, note: '' },
  // Leave stops empty if people get there on their own; the Info page then shows the address and the note instead.
  bus: { out: '16:00', arrive: '17:00', back: '14:30', backArrive: '15:30', stops: [], note: '' },
  links: { conduct: null, chat: null, feedback: null, reimburse: null, photos: null, register: null, careers: null },
  contacts: [],
  ch: { ids: [], blurb: 'If anything this weekend makes you uncomfortable, or you’d like to talk something through, find one of the people below.' },
  info: {
    packing: [
      { t: 'Laptop, phone and chargers' },
      { t: 'Notebook and pen' },
      { t: 'Warm layers and a rain jacket' },
      { t: 'Shoes for walking outside' },
      { t: 'Toothbrush, toothpaste and toiletries' },
      { t: 'Any medications you take' },
      { t: 'Cards, board games or an instrument for free time' },
    ],
    house: [
      'There’s no dress code.',
      'Bedrooms must be emptied by 10:30 am on Sunday.',
    ],
    emergency: null,   // { hospital, address, phone, mapUrl }: set it on the organizer page (Settings)
  },
  ones: { includeSpeakers: true, includeOrganizers: false },
});

export const seedWorkshop = w => ({ w, draft: true, sessions: seedSessions(), ones: [], announcements: [], settings: seedSettings(), people: {}, sgd: {}, sgdPicks: {} });
