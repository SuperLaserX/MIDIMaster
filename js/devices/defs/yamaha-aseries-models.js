// Yamaha A3000 (version 2), A4000 and A5000: what differs between the three. Their editors are made from the same modules, yamaha-aseries-*.js.
// Read from their OS (2.00 and 1.50); docs/devices/yamaha-a3000.md, docs/devices/yamaha-a4000.md. No DOM.

/** f(model) once for each model: what a module keeps in it belongs to one unit. */
export const each = (f) => { const made = new Map(); return (M) => { if (!made.has(M)) made.set(M, f(M)); return made.get(M); }; };

export const A3000 = {
  id: 'yamaha-a3000', name: 'A3000', os: '2.00', year: 1997, code: '0278', codes: ['0278'], later: false, effects: 3, channels: 16,
  size: { SP: 0x12c, SB: 0x114, MEMBER: 0x14, PG: 0xe8, LINK: 0x38, WD: 0x49, SQ: 0x48, SY: 0x348 }, count: 0x10c, flags: 0xfc, fx: [0x60, 0x88, 0xb0], type: 7, recFx: 0x110,
  protect: [4, 29, 0, 0, 0, 2], deaf: { '4,30,0,0,0,2': 'the device number' }, fileVersion: 2,
};
const later = {
  os: '1.50', year: 1999, codes: ['0474', '0475'], later: true,
  size: { SP: 0x150, SB: 0x138, MEMBER: 0x14, PG: 0x198, LINK: 0x38, WD: 0x49, SQ: 0x48, SY: 0xfe0 }, count: 0x130, flags: 0x120, type: 6, recFx: 0x320,
  protect: [4, 2, 0, 0, 0, 16], deaf: { '4,7,0,0,0,16': 'the device number', '4,8,0,0,0,16': 'the MIDI port it hears' }, fileVersion: 4,
};
export const A4000 = { ...later, id: 'yamaha-a4000', name: 'A4000', code: '0474', effects: 3, channels: 16, fx: [0x60, 0x88, 0xb0] };
export const A5000 = { ...later, id: 'yamaha-a5000', name: 'A5000', code: '0475', effects: 6, channels: 32, fx: [0x60, 0x88, 0xb0, 0xe8, 0x110, 0x138] };
/** A3000 has no type byte of its own beside the number; the others keep the A3000's number too, for the first three effects. */
export const oldType = (M, at, v) => (M.later && M.fx.indexOf(at) < 3 ? [at + 7, v > 54 ? 0 : v] : null);
