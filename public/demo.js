// Demo data for the design mockups and ?demo=1. Same shape as GET /api/bootstrap.
// Everyone here is an invented attendee named after a historical scientist or writer;
// the orgs are made up too, so nothing in a mockup can be mistaken for the real roster.

const P = (id, name, role, org, extra = {}) => ({ id, name, role, org, ...extra });

const people = [
  P('hopper', 'Grace Hopper', 'participant', 'Harvard junior', { pron: 'she/her',
    bio: 'Works on compilers and evals for agentic coding tools. Spent the summer at a small interpretability startup.',
    ask: 'Eval design, what it is like to work at a startup, Boston bouldering.',
    help: 'Happy to read drafts or talk through research ideas on evals.',
    needs: 'Figuring out whether to apply to PhDs or go straight to a lab.',
    contact: 'Slack or grace@example.edu' }),
  P('turing', 'Alan Turing', 'speaker', 'Bayside Lab', { pron: 'he/him',
    bio: 'Leads the model organisms team at Bayside Lab. Previously a postdoc in computational biology.',
    ask: 'Scheming evals, hiring at Bayside, long-distance running.', help: 'Career advice for people moving into alignment research.' }),
  P('arendt', 'Hannah Arendt', 'speaker', 'Institute for Machine Policy', { pron: 'she/her',
    bio: 'Runs the compute governance program at the Institute for Machine Policy. Former congressional staffer.',
    ask: 'How a bill actually moves, export controls, policy fellowships.', help: 'Introductions to people in DC.' }),
  P('wiener', 'Norbert Wiener', 'speaker', 'MIT, mechanical engineering', { pron: 'he/him',
    bio: 'Professor working on control theory for learned systems and what it says about oversight.',
    ask: 'Control theory, grad school, teaching.' }),
  P('mcclintock', 'Barbara McClintock', 'speaker', 'Copper Beech Research', { pron: 'she/her',
    bio: 'Research scientist on interpretability; studies features that change during fine-tuning.',
    ask: 'Sparse autoencoders, research taste, gardening.' }),
  P('shannon', 'Claude Shannon', 'speaker', 'Harbor AI', { pron: 'he/him',
    bio: 'Works on the security of model weights. Builds odd machines on weekends.',
    ask: 'Weight security, juggling, what labs look for in security hires.' }),
  P('carson', 'Rachel Carson', 'speaker', 'Commonwealth Policy Lab', { pron: 'she/her',
    bio: 'Writes about AI incidents and the case for reporting requirements.',
    ask: 'Incident reporting, writing for a general audience.' }),
  P('lovelace', 'Ada Lovelace', 'organizer', 'Harvard (AIST)', { pron: 'she/her', phone: '(617) 555-0142',
    bio: 'Co-runs this weekend. Find her for anything about rooms, the bus or the schedule.' }),
  P('feynman', 'Richard Feynman', 'organizer', 'MIT (MAIA)', { pron: 'he/him', phone: '(617) 555-0187',
    bio: 'Co-runs this weekend from the MAIA side. Also on bongos at the fire pit.' }),
  P('noether', 'Emmy Noether', 'organizer', 'Harvard (AIST)', { pron: 'she/her', ch: true, phone: '(617) 555-0119',
    bio: 'Community health point person for the weekend. Come to her with anything, big or small.' }),
  P('meitner', 'Lise Meitner', 'organizer', 'MIT (MAIA)', { pron: 'she/her', ch: true, phone: '(857) 555-0164',
    bio: 'Community health point person for the weekend, from the MAIA side.' }),
];

const FIRST = ['Kurt Gödel', 'John von Neumann', 'Marie Curie', 'Carl Sagan', 'Chien-Shiung Wu', 'Srinivasa Ramanujan',
  'Mary Somerville', 'Florence Nightingale', 'Hedy Lamarr', 'Katherine Johnson', 'Dorothy Vaughan', 'Rosalind Franklin',
  'Niels Bohr', 'Enrico Fermi', 'Erwin Schrödinger', 'Paul Dirac', 'Sophie Germain', 'Émilie du Châtelet',
  'Henrietta Leavitt', 'Cecilia Payne', 'Vera Rubin', 'Frances Allen', 'Edsger Dijkstra', 'John McCarthy',
  'Marvin Minsky', 'Herbert Simon', 'Allen Newell', 'Joseph Weizenbaum', 'Isaac Asimov', 'Mary Jackson'];
const SCHOOLS = ['Harvard senior', 'MIT junior', 'Harvard Law School', 'MIT freshman', 'Tufts senior', 'Harvard sophomore',
  'MIT senior', 'Northeastern junior', 'Harvard Kennedy School', 'Brown junior'];
const ASKS = ['Mechanistic interpretability, chess', 'AI and labor markets', 'Compute governance, rowing',
  'Formal verification', 'RL from human feedback', 'State AI bills', 'Model evaluations', 'Forecasting',
  'Biosecurity', 'Debate (the competitive kind)', 'AI and elections', 'Cooperative AI'];
FIRST.forEach((name, i) => {
  const id = name.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').split(' ').pop().replace(/[^a-z]/g, '');
  people.push(P(id, name, 'participant', SCHOOLS[i % SCHOOLS.length], {
    pron: ['she/her', 'he/him', 'they/them'][i % 3],
    bio: i % 4 === 3 ? '' : ['Did the intro fellowship last spring and wants to try research this summer.', 'Came in through a reading group; mostly interested in governance.', 'Took the policy fellowship and now helps run it.'][i % 3],
    ask: ASKS[i % ASKS.length],
    help: i % 2 ? 'Can share notes from the fellowship readings.' : '',
    needs: i % 3 ? 'Deciding what to work on next summer.' : '',
  }));
});

const S = (id, day, start, end, title, kind, extra = {}) => ({ id, day, start, end, title, kind, ...extra });
const sessions = [
  S('f-bus', 'fri', '16:15', '17:15', 'Buses leave Cambridge', 'travel', { place: 'Harvard and MIT',
    text: 'One bus from each campus. Harvard: 74 Mount Auburn St. MIT: 84 Massachusetts Ave (Student Center). Please be there 15 minutes early; the bus leaves on time.' }),
  S('f-arrive', 'fri', '17:15', '17:45', 'Arrive and settle into rooms', 'house', { place: 'Essex Woods' }),
  S('f-dinner', 'fri', '17:45', '18:45', 'Dinner', 'meal', { place: 'Dining room' }),
  S('f-open', 'fri', '18:45', '19:30', 'Opening session', 'plenary', { place: 'Great room', required: true,
    speakers: ['lovelace', 'feynman'], text: 'Why we are here, how the weekend works, and a few icebreakers.' }),
  S('f-break', 'fri', '19:30', '19:45', 'Break', 'break'),
  S('f-talk', 'fri', '19:45', '20:30', 'What should the field do in the next two years?', 'talk', { place: 'Great room',
    speakers: ['turing'], text: 'A frank account of where alignment research stands, what is bottlenecked on people, and where students can actually help.' }),
  S('f-free', 'fri', '20:30', '', 'Free time', 'free', { place: 'All over',
    text: 'Games in the dining room, the fire pit out back, and the hot tub until 11.' }),

  S('s-quiet', 'sat', '08:30', '10:30', 'Quiet morning', 'free', { place: 'Anywhere', text: 'Sleep in, read, or walk the marsh trail.' }),
  S('s-bfast', 'sat', '09:00', '10:30', 'Breakfast', 'meal', { place: 'Dining room' }),
  S('s-talk1', 'sat', '10:45', '11:30', 'Do models already scheme?', 'talk', { place: 'Great room', speakers: ['mcclintock'],
    text: 'What we have seen in the wild and in the lab, what counts as evidence, and which experiments would change our minds.' }),
  S('s-break1', 'sat', '11:30', '11:45', 'Break', 'break'),
  S('s-splitA', 'sat', '11:45', '12:45', 'How policy research gets used', 'talk', { place: 'Library', group: 'split1',
    speakers: ['arendt'], track: 'Policy', text: 'Which memos change minds in Washington, and how to write one.' }),
  S('s-splitB', 'sat', '11:45', '12:45', 'Feedback loops in learned controllers', 'talk', { place: 'Sunroom', group: 'split1',
    speakers: ['wiener'], track: 'Technical', text: 'Control theory as a lens on oversight of systems that learn.' }),
  S('s-lunch', 'sat', '12:45', '13:45', 'Lunch', 'meal', { place: 'Dining room' }),
  S('s-sgd1', 'sat', '13:45', '14:30', 'Small-group discussions, round 1', 'sgd', { place: 'Rooms are on the posters',
    text: 'Speakers and organizers each host a topic. Pick one, then switch for round 2.' }),
  S('s-sgd2', 'sat', '14:30', '15:15', 'Small-group discussions, round 2', 'sgd', { place: 'Rooms are on the posters' }),
  S('s-walk', 'sat', '15:15', '16:15', 'Walk to the ocean', 'free', { place: 'Meet on the porch',
    text: 'About 15 minutes each way along the marsh. Wear shoes that can get muddy.' }),
  S('s-talk2', 'sat', '16:15', '17:00', 'Securing model weights', 'talk', { place: 'Great room', speakers: ['shannon'] }),
  S('s-break2', 'sat', '17:00', '17:15', 'Break', 'break'),
  S('s-ones1', 'sat', '17:15', '17:45', '1:1s, round 1', 'ones', { place: 'Your pair picks a spot' }),
  S('s-ones2', 'sat', '17:45', '18:15', '1:1s, round 2', 'ones', { place: 'Your pair picks a spot' }),
  S('s-dinner', 'sat', '18:30', '19:30', 'Dinner', 'meal', { place: 'Dining room' }),
  S('s-talk3', 'sat', '19:30', '20:15', 'A year of incident reports', 'talk', { place: 'Great room', speakers: ['carson'],
    was: { start: '19:45' } }),
  S('s-free', 'sat', '20:15', '', 'Fire pit, games and s’mores', 'free', { place: 'Out back' }),

  S('u-bfast', 'sun', '09:00', '10:00', 'Breakfast and pack up', 'meal', { place: 'Dining room',
    text: 'Bring your bags down before 10:30. Strip your bed and leave the sheets in a pile.' }),
  S('u-rooms', 'sun', '10:30', '10:30', 'Rooms emptied', 'house', { place: 'Bags on the porch' }),
  S('u-talk', 'sun', '10:30', '11:15', 'Careers in AI safety', 'talk', { place: 'Great room', speakers: ['lovelace', 'feynman'],
    text: 'Internships, fellowships and jobs, and what to do in the next month.' }),
  S('u-ones3', 'sun', '11:30', '12:00', '1:1s, round 3', 'ones', { place: 'Your pair picks a spot' }),
  S('u-lunch', 'sun', '12:00', '13:00', 'Lunch', 'meal', { place: 'Dining room' }),
  S('u-close', 'sun', '13:00', '14:00', 'Closing session and group photo', 'plenary', { place: 'Great room', required: true }),
  S('u-sgd', 'sun', '14:00', '14:45', 'Office hours with the speakers', 'sgd', { place: 'Great room', status: 'cancelled' }),
  S('u-bus', 'sun', '15:30', '16:45', 'Buses back to Cambridge', 'travel', { place: 'Driveway',
    text: 'Both buses stop at MIT (84 Massachusetts Ave) and Harvard (74 Mount Auburn St).' }),
];

const SGD = {
  's-sgd1': [
    { id: 't1', host: 'turing', title: 'What a model organism of misalignment needs', place: 'Library', n: 6 },
    { id: 't2', host: 'arendt', title: 'Writing a policy memo people read', place: 'Sunroom', n: 8 },
    { id: 't3', host: 'shannon', title: 'If weights leak, what then?', place: 'Porch', n: 4 },
    { id: 't4', host: 'carson', title: 'Incident reporting regimes', place: 'Dining room', n: 5 },
  ],
  's-sgd2': [
    { id: 't5', host: 'mcclintock', title: 'Reading features in fine-tuned models', place: 'Library', n: 7 },
    { id: 't6', host: 'wiener', title: 'Oversight as a control problem', place: 'Sunroom', n: 3 },
    { id: 't7', host: 'lovelace', title: 'Starting an AI safety group at your school', place: 'Porch', n: 6 },
  ],
};
export const DEMO = {
  ok: true,
  demo: true,
  v: 'demo-1',
  draft: false,
  viewer: { id: 'hopper', name: 'Grace Hopper', role: 'participant' },
  workshop: {
    id: 'W2', label: 'Workshop 2', title: 'AIST × MAIA Workshop', dates: 'November 13–15, 2026', short: 'Nov 13–15',
    tz: 'America/New_York',
    days: [{ key: 'fri', date: '2026-11-13', name: 'Friday' }, { key: 'sat', date: '2026-11-14', name: 'Saturday' },
      { key: 'sun', date: '2026-11-15', name: 'Sunday' }],
    venue: { name: 'Essex Woods', address: '1 Conomo Point Rd, Essex, MA 01929',
      mapUrl: 'https://maps.google.com/?q=1+Conomo+Point+Rd,+Essex,+MA+01929',
      wifi: { name: 'EssexWoods-Guest', pass: 'lorem-ipsum' } },
    bus: { out: '16:15', arrive: '17:15', back: '15:30', backArrive: '16:45',
      stops: [{ key: 'harvard', name: 'Harvard', place: '74 Mount Auburn St', mapUrl: 'https://maps.google.com/?q=74+Mount+Auburn+St,+Cambridge,+MA' },
        { key: 'mit', name: 'MIT', place: '84 Massachusetts Ave (Student Center)', mapUrl: 'https://maps.google.com/?q=84+Massachusetts+Ave,+Cambridge,+MA' }] },
    links: {
      chat: { label: 'Workshop group chat', url: '#' }, conduct: { label: 'Code of conduct', url: '#' },
      feedback: { label: 'Feedback form', url: '#' }, reimburse: { label: 'Reimbursement form', url: '#' },
      photos: { label: 'Shared photo album', url: '#' }, careers: { label: 'Careers and next steps slides', url: '#' },
    },
    contacts: ['lovelace', 'feynman'],
  },
  sessions,
  people,
  sgd: SGD,
  me: {
    picks: { 's-sgd1': 't2' },
    bus: 'harvard',
    room: { name: 'Room 7', note: 'Second floor, end of the east hall', mates: ['curie', 'franklin', 'wu'] },
    ones: [
      { session: 's-ones1', with: 'turing', spot: 'the porch' },
      { session: 's-ones2', with: 'godel', spot: 'the library' },
      { session: 'u-ones3', with: 'arendt', spot: 'the fire pit' },
    ],
    diet: 'Vegetarian',
  },
  announcements: [
    { id: 'a2', at: Date.parse('2026-11-14T10:05:00-05:00'), text: 'Rachel Carson’s talk moved to 7:30 so dinner can run long.', pinned: false },
    { id: 'a1', at: Date.parse('2026-11-13T21:40:00-05:00'), text: 'Hot tub closes at 11 tonight. Towels are in the hall closet by the stairs.', pinned: false },
  ],
  ch: {
    ids: ['noether', 'meitner'],
    blurb: 'If anything this weekend makes you uncomfortable, or you just want to talk something through, find Emmy or Lise. Anything you tell them stays with them unless someone is in danger.',
  },
  info: {
    packing: [
      { t: 'Laptop and chargers' }, { t: 'Notebook and pen' }, { t: 'Warm layers and a rain jacket', n: 'It is November on the coast' },
      { t: 'Shoes that can get muddy', n: 'For the walk to the ocean' }, { t: 'Swimsuit', n: 'There is a hot tub' },
      { t: 'Toiletries and a towel' }, { t: 'Any medications you take' }, { t: 'Snacks you can’t live without' },
      { t: 'Cards, games or an instrument' },
    ],
    house: [
      'Quiet hours are 1 am to 8 am in the bedroom wings.',
      'No shoes upstairs; there is a rack by the door.',
      'Rooms must be emptied by 10:30 on Sunday.',
    ],
    emergency: { hospital: 'Addison Gilbert Hospital', address: '298 Washington St, Gloucester, MA', phone: '(978) 283-4000',
      mapUrl: 'https://maps.google.com/?q=Addison+Gilbert+Hospital+Gloucester' },
  },
};
