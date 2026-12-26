// Siel DK-600 / Opera 6 and Expander: the 20 bytes of a program, its message and its place in a tape, as the unit's own program reads
// and writes them (docs/devices/siel-dk600.md). Names and bits: the owner's manual, the panel boards and the key routines of the ROM.
export const NAME = 'DK-600', SIZE = 20, PROGRAMS = 95, BANK = SIZE * PROGRAMS;
export const progName = (n) => String(n).padStart(2, '0');
export const channel = (ctx) => (ctx?.channel ?? 0) & 15;

// ------------------------------------------------------------------ messages
/** F0 21 01, program, the 20 bytes from the last to the first (low half first), F7. The unit has no request for it. */
export const isOurs = (b) => b[0] === 0xf0 && b[1] === 0x21 && b[2] === 1 && b[b.length - 1] === 0xf7;
export const isProgram = (b) => isOurs(b) && b.length === 45 && b[3] < PROGRAMS && b.subarray(4, -1).every((x) => x < 16);
export function programMessage(n, d) {
  const m = new Uint8Array(45); m.set([0xf0, 0x21, 1, n]); m[44] = 0xf7;
  for (let i = 0; i < SIZE; i++) { const v = d[SIZE - 1 - i]; m[4 + 2 * i] = v & 15; m[5 + 2 * i] = v >> 4; }
  return m;
}
export const programOf = (m) => Uint8Array.from({ length: SIZE }, (_, i) => { const k = 4 + 2 * (SIZE - 1 - i); return m[k] | (m[k + 1] << 4); });
/** The unit takes the next program only after this controller (it sends it too when RECORD is pressed). */
export const OPEN = 87;
export const openMessage = (ctx) => Uint8Array.from([0xb0 | channel(ctx), OPEN, 127]);
export const isOpen = (b) => (b[0] & 0xf0) === 0xb0 && b[1] === OPEN && b[2] > 0;
/** twice: a knob that was turned on the panel stays in control until a program has arrived, and may write its value into that program
 *  while it comes in. The second time it has let go. */
export const writeMessages = (ctx, n, d, twice = false) => { const m = n >= 0 && n < PROGRAMS ? [openMessage(ctx), programMessage(n, d)] : []; return twice ? [...m, ...m] : m; };

// ------------------------------------------------------------------ settings
const pair = (a, b, both = `${a} + ${b}`) => ({ options: [[0, 'Off'], [1, a], [2, b], [3, both]], control: 'list' });
const ON_OFF = { options: [[0, 'Off'], [1, 'On']], control: 'switch' }, FEET = { options: [[0, '16\''], [1, '8\''], [3, '4\'']], control: 'list' };
const AB = pair('DCO A', 'DCO B'), WAVES = pair('Saw', 'Square');
const knob = (key, label, group, offset, help) => ({ key, label, group, offset, min: 0, max: 255, ...(help ? { help } : {}) });
const bits = (key, label, group, offset, shift, look, help) => {
  const m = look.options.length > 2 ? 3 : 1;
  return { key, label, group, offset, at: shift, bits: m, get: (d) => (d[offset] >> shift) & m, set: (d, v) => { d[offset] = (d[offset] & ~(m << shift)) | ((v & m) << shift); }, ...look, ...(help ? { help } : {}) };
};
const HALF = 'With 128 the square wave is a true square.';
export const GROUPS = ['DCO A', 'DCO B', 'Noise', 'VCF', 'Dynamic A.D.S.R.', 'LFO I/II', 'LFO III', 'Modulation wheels'];
export const PARAMS = [
  bits('wavesA', 'Waves', GROUPS[0], 17, 3, WAVES), bits('footA', 'Footage', GROUPS[0], 19, 0, FEET), knob('pwA', 'Pulse width', GROUPS[0], 4, HALF),
  bits('wavesB', 'Waves', GROUPS[1], 17, 5, WAVES), bits('footB', 'Footage', GROUPS[1], 19, 2, FEET), knob('pwB', 'Pulse width', GROUPS[1], 6, HALF),
  knob('coarse', 'Coarse detune', GROUPS[1], 8, '255: the pitch of DCO A. 0: about 8 semitones lower.'), knob('fine', 'Fine detune', GROUPS[1], 7, 'About half a semitone up or down, 128 is the middle.'),
  bits('half', 'Half', GROUPS[1], 17, 7, ON_OFF, 'DCO B at half the level (6 dB less).'),
  knob('noise', 'Volume', GROUPS[2], 5),
  knob('cutoff', 'Cutoff', GROUPS[3], 14), knob('resonance', 'Resonance', GROUPS[3], 15, 'From about 150 the filter sounds by itself.'), knob('amount', 'A.D.S.R. amount', GROUPS[3], 13), bits('track', 'Keyboard tracking', GROUPS[3], 18, 4, ON_OFF),
  knob('attack', 'Attack', GROUPS[4], 9), knob('decay', 'Decay', GROUPS[4], 10), knob('sustain', 'Sustain', GROUPS[4], 11), knob('release', 'Release', GROUPS[4], 12),
  bits('adsr', 'Destinations', GROUPS[4], 18, 2, pair('VCF', 'VCA'), 'Without VCA the keys switch the sound on and off.'),
  bits('dynamics', 'Dynamics', GROUPS[4], 18, 0, pair('A.D.S.R. level', 'Attack time', 'Level + attack time'), 'What the velocity changes.'),
  bits('pitch', 'Pitch', GROUPS[5], 16, 4, AB, 'LFO I goes to DCO A, LFO II to DCO B.'), knob('depth1', 'Depth', GROUPS[5], 0), knob('speed1', 'Speed', GROUPS[5], 1, 'About 0.4 to 40 Hz.'),
  bits('waves3', 'Waves', GROUPS[6], 16, 6, pair('Triangle', 'Square')), knob('depth3', 'Depth', GROUPS[6], 2), knob('speed3', 'Speed', GROUPS[6], 3, 'About 0.1 to 10 Hz.'),
  bits('pwm', 'P.W.M.', GROUPS[6], 17, 0, AB), bits('lfoVcf', 'To VCF', GROUPS[6], 17, 2, ON_OFF),
  bits('wheel1', 'Pitch', GROUPS[7], 16, 0, AB, 'The first wheel bends these oscillators by about 3 semitones.'), bits('wheel2', 'Depth', GROUPS[7], 16, 2, pair('LFO I/II', 'LFO III'), 'The second wheel adds to the depth of these LFOs.'),
];
export const BY_KEY = new Map(PARAMS.map((p) => [p.key, p]));
export const get = (d, key) => { const p = BY_KEY.get(key); return p.get ? p.get(d) : d[p.offset]; };
export const set = (d, key, v) => { const p = BY_KEY.get(key); if (p.set) p.set(d, v); else d[p.offset] = v; return d; };
/** Only what belongs to the sound: the panel stores lamps of the mode and program switches in the free bits, and the unit removes them. */
export function tidy(d) { const e = Uint8Array.from({ length: SIZE }, (_, i) => d[i] ?? 0); e[18] &= 0x1f; e[19] &= 0x0f; for (const k of ['footA', 'footB']) if (get(e, k) === 2) set(e, k, 3); return e; }
export const make = (values) => { const d = new Uint8Array(SIZE); for (const [k, v] of Object.entries(values)) set(d, k, v); return d; };
/** A plain saw. */
export const initProgram = () => make({ wavesA: 1, footA: 1, footB: 1, pwA: 128, pwB: 128, coarse: 255, fine: 128, cutoff: 200, track: 1, sustain: 255, release: 30, adsr: 2, dynamics: 1, speed1: 100, speed3: 100, waves3: 1, wheel1: 3, wheel2: 1 });
