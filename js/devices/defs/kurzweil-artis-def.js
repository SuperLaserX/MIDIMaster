// The definition of the Kurzweil Artis and Artis SE: the SP4's (kurzweil-sp4-def.js), whose objects and messages they have, with their own sounds,
// words and controls. Read from OS 1.31 and 1.11 and checked against them in an emulator (docs/devices/kurzweil-artis.md).

import * as D from './kurzweil-pc3-data.js';
import { ARTIS } from './kurzweil-sp4-model.js';
import { sp4Params } from './kurzweil-sp4-params.js';
import { sp4Def, starting, OWN_KINDS } from './kurzweil-sp4-def.js';

const { HEAD, T, zoneAt, zonesOf, u16 } = ARTIS;
/** The PC3's algorithms and the two that came after it, with what each block offers. */
const DATA = { ...D, ALGS: { ...D.ALGS,
  3200: [[0, 3, [60, 94, 95, 100, 106]], [4, 1, [60, 75, 76, 77, 79, 80]]],
  3201: [[0, 2, [2, 3, 4, 51, 60, 64, 66, 67, 73, 74, 84, 86, 87, 90, 92, 97, 99, 105]], [3, 1, [60, 75, 76, 77, 79, 80]], [4, 1, [15, 16, 19, 20, 27, 45, 60, 70, 72, 78, 82, 83, 85, 88, 89, 98, 104, 115, 116, 117]]],
} };
const GLOBAL = ['tune', 'velmap', 'keyaction', 'fxmode', 'kb3trig', 'sysex', 'bank', 'localkbd', 'dest', 'xpc', 'xtrans'];
const HAS = /^(Pitch Wheel Up|Pitch Wheel Down|Mod Wheel|Pressure|Slider [A-I]|CC Pedal 1|Foot Switch [123]|Switch|Arp Switch|Programmable Switch [5-9])$/;
/** What the panel calls the controls of a zone. */
const CALLED = { 'CC Pedal 1': 'CC Pedal', 'Foot Switch 1': 'Pedal SW1a', 'Programmable Switch 9': 'Pedal SW1b', 'Foot Switch 2': 'Pedal SW2a', 'Foot Switch 3': 'Pedal SW2b', Switch: 'Variation button', 'Programmable Switch 5': 'Switch 1', 'Programmable Switch 6': 'Switch 2', 'Programmable Switch 7': 'Switch 3', 'Programmable Switch 8': 'Switch 4', 'Arp Switch': 'Switch 5' };
const ORDER = ['Pedal SW1a', 'Pedal SW1b', 'Pedal SW2a', 'Pedal SW2b', 'Variation button', 'Switch 1', 'Switch 2', 'Switch 3', 'Switch 4', 'Switch 5'];
const multi = (t) => t.replace(/\bsetup/g, 'multi').replace(/\bSetup/g, 'Multi');
function named(p, tools) {
  if (/^c\d+\.lockpan$/.test(p.key)) return tools.value(p.offset, { key: p.key, section: p.section, group: p.group, label: p.label, choices: tools.OFF_ON }); // (the PC3 keeps 2 for On)
  const group = CALLED[p.group] ?? multi(p.group ?? ''), out = { ...p, group, label: multi(p.label), ...(p.help ? { help: multi(p.help) } : {}) };
  if (p.key === 'fxmode') return { ...out, label: 'FX Select', options: [[0, 'Performance'], [1, 'Multi']] };
  if (p.key === 'mfx.mode') return { ...out, options: p.options.map(([v, t]) => [v, multi(t)]) };
  return out;
}
const kb3trig = (tools) => ({ ...tools.value(HEAD + 0x41, { key: 'kb3trig', section: 'global', group: 'Keyboard', label: 'KB3 Trigger', choices: [[0, 'Low'], [1, 'High']] }), help: 'Where a key of an organ program sounds: at the top of its way (High) or further down.' });
/** A zone's entry volume and entry pan are one value with the entry of every control that is assigned to volume or pan: the unit keeps them the
 *  same, whichever is set (None stays alone). */
const ONE = [[7, 0x1b], [10, 0x1d]];
function linked(p, tools, zoneOf) {
  const both = (d, a, cc, at, v) => { if (v < 0 || v > 127) return; d[a + at] = v; for (const [, o] of tools.CONTROLLERS) if (u16(d, a + o) === cc) d[a + o + 0x10] = v; };
  const own = /^z(\d)\.(vol|pan)$/.exec(p.key), ctl = tools.CONTROLLERS.find(([g]) => p.key === `${g}.entry`);
  if (own) { const [cc, at] = ONE[own[2] === 'vol' ? 0 : 1]; return { ...p, set: (d, v) => { p.set(d, v); both(d, zoneAt(own[1] - 1), cc, at, v); } }; }
  return ctl ? { ...p, set: (d, v) => { const a = zoneAt(zoneOf(d)), hit = ONE.find(([cc]) => cc === u16(d, a + ctl[1])); p.set(d, v); if (hit) both(d, a, ...hit, v); } } : p;
}
function artisParams(N, M) {
  const X = sp4Params({ N, M, DATA, global: GLOBAL, has: HAS, own: { switches: 9 }, named, add: (tools) => [kb3trig(tools)] });
  /** The switches in the order of the panel. */
  const place = (p) => { const i = p.section === 'switches' ? ORDER.indexOf(p.group) : -1; return p.view ? -1 : i; };
  return { ...X, setupParams: () => { const all = X.setupParams().map((p) => linked(p, X.tools, X.shownZone)), at = all.findIndex((p) => p.section === 'switches'), mine = all.filter((p) => p.section === 'switches').sort((a, b) => place(a) - place(b)); return [...all.slice(0, at).filter((p) => p.section !== 'switches'), ...mine, ...all.slice(at).filter((p) => p.section !== 'switches')]; } };
}
/** The global settings as the unit starts with them, where they are not the PC3's; 254 is the multi "Artis Control". */
const start = starting([[1, 0x0f], [8, 4], [0x0c, 4], [0x1e, 1], [0x22, 1], [0x2c, 254], [0x2f, 4], [0x31, 4], [0x34, 1], [0x42, 1]]);

const KINDS = { ...OWN_KINDS, setup: { type: T.SETUP, label: 'Multi', many: 'Multis' } };
const own = (b, type) => (type === T.PROGRAM || type === T.SETUP ? { 0: '1-128, factory', 1: '129-256, factory', 2: '257-384, own', 3: '385-512, own', 8: '1025-1152, over MIDI only' }[b] : undefined);

/** The MIDI controller that moves a control of a program without entry values, where it is not the control's own number. */
const MOVED_BY = { 6: 12, 70: 88, 71: 87, 72: 89, 73: 86, 88: 90, 92: 81, 93: 83, 94: 85, 95: 82 };

/** UNIT: its name; N: the names of its factory sounds; M: its model; product: its number; os: [the update's version, its own word for it]. */
export const artisDef = ({ UNIT, unitId, N, M, product, os, letters, organ, unitSetup }) => sp4Def({
  UNIT, unitId, X: artisParams(N, M), M, DATA, start, SETUP: 'multi', kinds: KINDS, organ, setupFamily: 'kurzweil-artis-multi', byName: true, movedBy: MOVED_BY,
  titles: { pedals: 'CC pedal', switches: 'Switches, pedals', masterfx: 'Master effects' },
  banks: (type) => (type === T.PROGRAM || type === T.SETUP ? [2, 3, 0, 1, 8] : null),
  FULL: { own: { [T.PROGRAM]: [2, 2], [T.SETUP]: [2, 2] }, more: [8, 1], changed: { [T.PROGRAM]: 2, [T.SETUP]: 2 } },
  extra: {
    identity: [0, product, ...[...letters].map((c) => c.charCodeAt(0))], first: { [T.PROGRAM]: 257, [T.SETUP]: 257 }, restores: '', bankName: own,
    storeNote: (type, id) => ((type === T.PROGRAM || type === T.SETUP) && id > 512 ? ` The unit's own buttons store ${type === T.PROGRAM ? 'programs' : 'multis'} in 257-512: this one is reached over MIDI only.` : ''),
  },
  coverage: `Edits the ${UNIT}'s programs (every layer, function, the KB3 organ, entry values), multis with their four zones, arpeggiators and riffs, effects chains, patterns, velocity maps, and the global, MIDI and channel settings (OS ${os}). Checked with its own OS in an emulator, not on hardware.`,
  unitSetup,
});
