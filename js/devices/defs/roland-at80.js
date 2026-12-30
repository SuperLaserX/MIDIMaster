// Roland Atelier AT-80 and AT-90 organs (1996): the GS sound source behind MIDI IN, 28 voices, 16 parts, two drum maps, reverb and chorus. It takes the
// GS settings and never sends any (roland-gs-oneway.js over roland-sc-common.js). Made from its manual: MIDI Implementation p. 71-82, tone list
// p. 84-86, drum sets p. 69; both lists are the SC-50's, tone for tone.
// The AT-90 has the same tones, address map and starting values (its MIDI Implementation, 27 Feb 1996, and manual). Notes: docs/devices/roland-at80.md.
import { dt1 } from '../../core/midi/roland.js';
import { GS_MODEL } from './roland-gs.js';
import { UNITS } from './roland-sc-data.js';
import { soundCanvas } from './roland-sc-common.js';
import { oneWay } from './roland-gs-oneway.js';

const NAME = 'Atelier AT-80 / AT-90', LAST_CC = 95, PART9 = 9, dev = (ctx) => ctx?.deviceId ?? 0x10;
const NAME_AT = 8, NAME_LENGTH = 16; // in the SC-50's system memory: a name that the AT-80's map does not have
const noName = (hex) => hex.slice(0, 2 * NAME_AT) + '20'.repeat(NAME_LENGTH) + hex.slice(2 * (NAME_AT + NAME_LENGTH));
export const SC = soundCanvas({
  id: 'roland-at80', name: NAME, generation: 2, ident: /^$/, data: { ...UNITS.sc50, system: noName(UNITS.sc50.system) },
  options: { bendMin: 0x40, strictKits: true, trimReserve: true, voiceLimit: false },
  unitSetup: [
    { name: 'Computer switch', value: 'MIDI', where: 'On the back. Move it only while the organ is off.', need: 'the MIDI connectors.', required: true },
    { name: 'Rhythm and Composer', value: 'Stopped', where: 'Stop playback on the panel.', need: 'keeping what you send.', more: 'The arranger and songs play the same parts and change their settings.' },
  ],
  coverage: 'Edits the 16 GS parts, both drum maps, effects and master settings of the sound source behind MIDI IN. Not covered: the organ voices, rhythms and registrations of the panel, which have no MIDI message. The organ cannot send its settings. Made from Roland\'s documents. Not checked on hardware.',
});
export const { GS } = SC;
for (const p of GS.PARTS) if (p.mid === 0x10 && (p.a === 0x1f || p.a === 0x20)) p.max = LAST_CC;

// ------------------------------------------------------------------ starting values that differ from the SC-50's (p. 77-79)
const part9 = (a) => GS.PARTS.find((p) => p.block === PART9 && p.mid === 0x10 && p.a === a).wire;
const PART9_START = [[0x15, 2], [0x22, 41]]; // part 9 plays drum map 2
const REVERB_LEVEL = GS.SYSTEM.find((p) => p.key === 'revLevel').offset, REVERB_START = 43;

const system = (d, ctx) => GS.systemMessages(d, ctx).filter((m) => !(m[6] === 1 && m[7] === 0)); // its map has no patch name
const ONE = oneWay(SC, { name: NAME, build: { gsSystem: system }, unnamed: ['gsSystem'] }), { def } = ONE;
const object = (key) => def.objects.find((o) => o.key === key), startOf = { gsParts: object('gsParts').init, gsSystem: object('gsSystem').init };
object('gsParts').init = () => { const d = startOf.gsParts(); for (const [a, v] of PART9_START) part9(a).put(d, [v]); return d; };
object('gsSystem').init = () => { const d = startOf.gsSystem(); d[REVERB_LEVEL] = REVERB_START; return d; };

/** The GS reset button also sends the values above: the manual does not say if the reset itself or only power on gives them. */
export const startMessages = (ctx) => [...PART9_START.map(([a, v]) => dt1(GS_MODEL, dev(ctx), [0x40, 0x10 | PART9, a], [v])), dt1(GS_MODEL, dev(ctx), [0x40, 1, 0x33], [REVERB_START])];
for (const o of def.objects) o.actions = o.actions.map((a) => (a.label !== 'GS reset' ? a : { ...a, run: async (api) => { if (!(await a.run(api))) return false; api.send(startMessages(api.ctx)); return true; } }));

const RESET_WAIT = 50; // ms after a GS reset (p. 75)
export default { ...def, fromDocs: true, minGap: RESET_WAIT, deviceId: false,
  midiNotes: ['The GS parts receive on all 16 channels. The keyboards send on channels 13 (upper), 12 (lower) and 14 (pedal) unless changed on the organ.'] };
export const _test = { everything: ONE.everything, follow: ONE.follow };
