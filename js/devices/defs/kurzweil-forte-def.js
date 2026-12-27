// The definition of the Kurzweil Forte SE and Forte: the PC4's (kurzweil-pc4-def.js), whose objects and messages they have, with their own
// sounds, words, controls and pages. Read from OS 2.20 and 4.12 and checked against them in an emulator (docs/devices/kurzweil-forte.md).

import * as DATA from './kurzweil-pc4-data.js';
import { FX as FXS } from './kurzweil-pc4-fx.js';
import * as K from './kurzweil-pc4-model.js';
import { pc4Params } from './kurzweil-pc4-params.js';
import { pc4Def, KINDS as PC4_KINDS, RAW as PC4_RAW } from './kurzweil-pc4-def.js';

export const { HEAD } = K.M; export const range = (a, n) => Array.from({ length: n }, (_, i) => a + i), without = (o, keys) => Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k)));
/** The global settings: the PC4's up to 1939 bytes. */
const G = { ...K.MODEL_OF.G, SIZES: [107, 394, 906, 130, 326, 76], SIZE: 1939 };
const COUNTS = [25, 30];

// ------------------------------------------------------------------ texts that are not the PC4's
/** The names of MIDI controllers as sources of a function: [number, name]. */
const SOURCES = [[10, 'Pan'], [11, 'Expression'], ...[12, 13, 21, 22, 23, 28, 29, 31].map((n) => [n, `MIDI ${n}`]), [19, 'Ctl D'], [41, 'Data+Press'], [64, 'Sustain'], [66, 'Sostenuto'], [67, 'Soft Pedal'], [69, 'Freeze'], [82, 'Ctl G'], [90, 'MIDI 90'], [254, 'Slider I+Sw9'], [255, 'Soft Pedal+ModWhl']];
const DESTINATIONS = [...[[2, 'Breath'], [4, 'Foot'], [5, 'Portamento Time'], [6, 'Data'], [7, 'Volume'], [8, 'Balance'], [16, 'Ctl A'], [17, 'Ctl B'], [18, 'Ctl C'], [19, 'Ctl D']].map(([n, t]) => [n, `${t} (MIDI ${n})`]), [159, 'Arp Glissando (159)'], [169, 'KB3 Mutes (169)'], [179, 'Favorites (179)']];
const UNUSED = new Set([-2, 148, 163, 164, 165, 166, 167, ...range(182, 8)]);
const STEPS = '3 Step|+3 Step|4 Step|+4 Step|5 Step|+5 Step|6 Step|+6 Step|7 Step|+7 Step|8 Step|+8 Step|10 Step|+10 Step|12 Step|+12 Step';
export const changed = (k, list, from = DATA.TEXTS) => { const [lo, all] = from[k], t = all.split('|'); for (const [v, s] of list) t[v - lo] = s; return [lo, t.join('|')]; };
const STEP_TEXTS = [0, `${DATA.TEXTS[26][1].split('|').slice(0, 29).join('|')}|${STEPS}`];
export const SE_TEXTS = {
  ...DATA.TEXTS, 11: changed(11, SOURCES), 152: changed(152, SOURCES), 194: changed(194, DESTINATIONS), 26: STEP_TEXTS,
  114: changed(114, [[0, 'Standard'], [5, 'Unused']]), 137: [0, 'Auto|Primary|Secondary'], 187: [0, 'Instant|Pass Entry'], 190: [0, 'List|Large|Favorites'],
};

// ------------------------------------------------------------------ the controls of a zone, by the unit's names
const letters = [...'ABCDEFGHI'];
const CONTROLS = {
  ctl: [['Pitch Wheel Up', 0], ['Pitch Wheel Down', 1], ['Mod Wheel', 2], ['Pressure', 3]], sliders: letters.map((c, i) => [`Slider ${c}`, i < 4 ? 4 + i : 10 + i]), pedals: [['CC Pedal 1', 8]],
};
const SWITCHES = {
  switches: [['Variation', 4], ...range(0, 9).map((i) => [`Switch ${i + 1}`, 8 + i]), ['Arp Switch', 3]], pedals: [['Sw.Pedal 1a', 5], ['Sw.Pedal 1b', 17], ['Sw.Pedal 2a', 6], ['Sw.Pedal 2b', 7]], keys: range(0, 12).map((i) => [`Key ${i + 1}`, 18 + i]),
};

// ------------------------------------------------------------------ categories, and what the pages leave out
const CATEGORIES = [['None'], ['Piano', 'German', 'Japanese', 'Triple Strike'], ['E.Piano', 'Tine EP 77', 'Tine EP 73', 'Breakfast in America'], ['Clavier', 'Clavier', 'Harpsichord', 'Celeste'], ['Organ', 'B3', 'Italian Combo', 'British Combo'], ['Leads'], ['Pads'], ['Synth'], ['SynBass'], ['Strings'], ['Brass'], ['Winds'], ['Ensemble'], ['Guitar', 'Acoustic', 'Electric'], ['Bass', 'Acoustic', 'Electric'], ['Drums'], ['Perc'], ['Voices'], ['Mallets'], ['Hybrid'], ['Misc']];
const SUBCATEGORY = HEAD + 0x0b;
const MASTER_ONLY = /^(tune|transpose|inton|intonkey|remap|velmap|pressmap|tempo|clock|clockout|progtempo|ingain|ingate|fxmode|display|select|lock|autooff|offtime|song|mode|basic|sysex|bank|ano|localkbd|pcmode|rvmap|rpmap|ctlsetup|dest|xpc|xsetups|xtrans|xvmap|xpmap|gm|trx|ttx|sw\d|cc1|press|multictl|rotary|pednoise|aux\d|alloc\d|c\d+\.)/;
const MASTER_GONE = /^aux\dout$/;
const SETUP_GONE = /^(pads|ribbon|outpair|mfx\.|eq\.|comp\.|cc\.|riff\.)|\.(pair|ccs)$|^aux\dout$|^zone@(ccseq|riff)$/;
const PROGRAM_GONE = /^(pads\.|pad@|cc\.|tuning$)/;
const KEPT = 'Heard once the multi is stored: the unit takes this part in no other way.';

/** What a unit has of its own: texts, controls and switches of a zone, parameters it has none of, destinations it has none of, pages it has none of;
 *  vel: a multi's key velocities are taken live; records: the version of a zone's lists of controllers; statuses: what a zone's status can be; follows: a zone's status is the state of its own Mute Zone switch (the unit takes it from there); exits: a zone's volume and pan on leaving; userType: it has the settings User Type and S.Buttons; sliders: what that page is called; globals(out, swap, own, count): the last word on its global settings. These are the SE's. */
const SE_PANEL = {
  texts: SE_TEXTS, controls: CONTROLS, switches: SWITCHES, programGone: PROGRAM_GONE, setupGone: SETUP_GONE, masterOnly: MASTER_ONLY, masterGone: MASTER_GONE, unused: UNUSED, hidden: ['ribbon', 'knobs', 'pads', 'ccseq', 'riff', 'masterfx'], vel: false, records: 4, statuses: [1, 2, 3, 4], follows: false, exits: false, userType: true, sliders: 'Sliders',
  globals(out, swap, own, count) {
    for (const key of ['trx', 'ttx']) swap(key, { options: count(['Off', 'System Real Time', 'MMC', 'All']) });
    swap('select', { options: [[0, 'Category'], [1, 'ID number'], [2, 'Enter Button']] });
    out.push(own('overrides', 'KB3', 'kb3trig', 0x573, 'KB3 Trigger', { choices: count(['Low', 'High']), help: 'Where a key of an organ program sounds: at the top of its way (High) or further down.' }));
  },
};

/** Where the switches of the zone at z are that mute it (Destination 149) and have a state to start with. */
const muters = (d, z) => range(0, K.r32(d, z + K.Z.SW + 4)).map((s) => z + K.Z.SW + 8 + s * K.SW).filter((a) => d[a + 3] === 0 && K.M.u16(d, a + 4) === 149 && d[a + 0x20] !== 255);

/** A choice without the values that this unit has no words for. */
const named = (list) => list.map((p) => (p.options?.some(([, t]) => /^\(\d+\)$/.test(t)) ? { ...p, options: p.options.filter(([, t]) => !/^\(\d+\)$/.test(t)) } : p));
/** A page without what the units have none of, in their own words. */
const edited = (U) => (page, list, { value, count }) => {
  const own = (section, group, key, at, label, o) => value(HEAD + at, { key, section, group, label, ...o });
  if (page === 'program') {
    return list.filter((p) => !U.programGone.test(p.key)).map((p) => {
      if (p.key === 'category') return { ...p, options: CATEGORIES.map(([n], i) => [i, n]) };
      return p.key === 'subcategory' ? { ...p, dynamic: (d) => { const c = CATEGORIES[d[HEAD + 0x0a]] ?? [], now = d[SUBCATEGORY]; return c.length < 2 && !now ? { hidden: true } : { options: [[0, 'Default'], ...c.slice(1).map((n, i) => [i + 1, n]), ...(now >= c.length && now ? [[now, String(now)]] : [])] }; } } : p;
    });
  }
  if (page === 'setup') {
    return list.filter((p) => !U.setupGone.test(p.key)).map((p) => {
      if (!U.vel && /^sw\.vel\d$/.test(p.key)) return { ...p, help: KEPT };
      if (/^z\d+\.status$/.test(p.key)) return { ...p, dynamic: (d, ctx) => { const now = p.get(d); return { ...p.dynamic?.(d, ctx), options: p.options.filter(([v]) => U.statuses.includes(v) || v === now) }; }, ...(U.follows ? { set: (d, v) => { p.set(d, v); const z = K.M.zoneAt(parseInt(p.key.slice(1), 10) - 1); if (v < 3) for (const a of muters(d, z)) d[a + 0x20] = v - 1; } } : {}) };
      if (U.follows && p.key === 'sw.entry') return { ...p, set: (d, v) => { p.set(d, v); for (let z = 0; z < K.M.zonesOf(d); z++) { const [a] = muters(d, K.M.zoneAt(z)); if (a && d[K.M.zoneAt(z) + 2] < 3) d[K.M.zoneAt(z) + 2] = d[a + 0x20] + 1; } } };
      return (p.key === 'sw.to' || p.key.endsWith('.to')) && p.options ? { ...p, options: p.options.filter(([v]) => !U.unused.has(v)) } : p;
    });
  }
  const out = list.filter((p) => U.masterOnly.test(p.key) && !U.masterGone.test(p.key)), swap = (key, p) => { const i = out.findIndex((x) => x.key === key); out[i] = { ...out[i], ...p, dynamic: undefined }; };
  swap('fxmode', { options: [[0, 'Performance'], [1, 'Multitrack']] });
  swap('pcmode', { options: count(['Extended', 'K2600', 'Favorites']) });
  if (U.userType) out.splice(out.findIndex((p) => p.key === 'display'), 0, own('global', 'Panel', 'usertype', 0x56b, 'User Type', { n: 2, choices: [[0, 'Regular'], [1, 'Advanced']], help: 'Advanced: the unit shows all its program pages.' }), own('global', 'Panel', 'softbuttons', 0x572, 'S.Buttons', { choices: count(['Octave', 'Arp', 'Rec/Play']), help: 'What the two soft buttons do.' }));
  U.globals(out, swap, own, count);
  return out;
};

/** The global settings as the units start with them, where they are not the PC4's: [place, byte, ...]. */
const word = (v) => [v >> 8, v & 255];
export const START = [
  [0x22, 1], [0x2e, 255], [0x71, ...Array(12).fill(1), 0, 0, 0, 0], [0x1cc, 1], [0x1fb, ...range(0, 16).flatMap((b) => word(128 * b + 1))], [0x21b, ...range(0, 16).flatMap((i) => word(16 * i + 1))],
  ...range(1, 7).map((b) => [0x21b + 48 * b, ...range(0, 16).flatMap((i) => word(256 * b + 16 * i + 1))]), ...range(0, 8).map((b) => [0x39b + 48 * b, ...range(0, 16).flatMap((i) => word(256 * b + 16 * i + 1))]),
  [0x56b, 0, 0, 0, 0], [0x570, 0], [0x573, 0], [0x74a, 1], [0x75b, 255, 255, 255, 244], [0x762, 0], [0x766, 0], [0x77f, 1], [0x786, 128], [0x78a, 128], [0x78e, 0, 0, 0, 1],
];
/** UNIT: its name; N: the names of its factory objects; os: its version; model: its number in its messages; identity: what its identity reply says. */
export function forteDef({ UNIT, unitId, N, os, D = {}, model, identity, zones, algorithms, start = START, gone, kinds = [], unitSetup, family = 'kurzweil-forte', setupFamily, panel = {} }) {
  const U = { ...SE_PANEL, ...panel };
  const M = K.modelLike(model, { G, S: { ...K.MODEL_OF.S, ZONES: zones } });
  const data = { ...DATA, ...D, TEXTS: U.texts, ALGS: Object.fromEntries(Object.entries(DATA.ALGS).filter(([a]) => algorithms(Number(a)))) }, FX = without(FXS, ['601']);
  const base = pc4Params(N, { D: data, FX, M, controls: U.controls, switches: U.switches, exits: U.exits, edit: (...a) => named(edited(U)(...a)) }), X = { ...base, chainParams: () => named(base.chainParams()) };
  return pc4Def({
    UNIT, unitId, N, RECORDS: U.records, M, X, D: data, USER: 8, OWN: 8, COUNTS, gone, hide: U.hidden, sliders: U.sliders, family, setupFamily,
    kinds: { ...without(PC4_KINDS, ['ccseq', 'tuning'].filter((k) => !kinds.includes(k))), qa: { ...PC4_KINDS.qa, label: 'Favorites Bank', many: 'Favorites Banks' } },
    raw: { ...PC4_RAW, ...(kinds.includes('ccseq') ? {} : { [K.TYPE.CCSEQ]: ['CC Sequence', 'CC Sequences'] }), ...(kinds.includes('tuning') ? {} : { [K.TYPE.TUNING]: ['Tuning Map', 'Tuning Maps'] }) },
    masterOf: (d) => { const out = d.slice(0, HEAD + G.SIZE); for (const [at, ...bytes] of start) out.set(bytes, HEAD + at); return out; },
    def: {
      extra: { reply: [7, model[0], 0], identity, zoneOn: [2, 3], qaForm: 3, qaNote: 'What the ten Favorites buttons select.', bankName: (b, type) => (b === 8 && type === K.M.T.PROGRAM ? '1024-1151' : undefined) },
      coverage: `Edits the ${UNIT}'s programs (every layer, function, FM voice, the KB3 organ), multis with their ${zones} zones, effects chains, arpeggiators, patterns, Favorites banks, maps, and the global, MIDI and channel settings (OS ${os}). Checked with its own OS in an emulator, not on hardware.`,
      unitSetup,
    },
  });
}
