// The invented cast from public/demo.js, shaped as if it came from Airtable. Local dev and the preview copy use it,
// so neither ever holds real attendees: rooms, buses, a few not registered, and two speakers with limited availability.
import { DEMO } from '../public/demo.js';

const ROOMS = ['1', '2', '3', '4', '5', '6', '7', 'Loft'];
export const demoPeople = () => DEMO.people.map((p, i) => ({
  id: p.id, name: p.name, role: p.role, org: p.org, pron: p.pron, bio: p.bio, ask: p.ask, help: p.help, needs: p.needs, contact: p.contact,
  _names: [p.name], _registered: i % 6 !== 5, _room: p.role === 'speaker' ? '' : ROOMS[i % ROOMS.length], _bus: ['harvard', 'mit', 'harvard', 'none'][i % 4],
  _phone: p.phone || '', ...(p.id === 'carson' ? { _virtual: true, note: 'Joining virtually' } : p.id === 'shannon' ? { _satOnly: true, note: 'Here Saturday only' } : {}),
}));
