// DigiTech RP family (RP150, RP155, RP250, RP255, RP355, RP500, RP1000): a preset as the editor keeps it, its controls, its texts and the translator.
// Built from documents, not checked on a unit: docs/devices/digitech-rp500.md and digitech-rp-family.md. What each unit has: digitech-rp-models.js.
// The unit sends a preset as a list of (setting number, block, value). Here: 16 bytes for the name, a fixed row for each setting that the editor knows, then the settings it does not know, unchanged.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy } from './translate-helpers.js';

const NAME_ROOM = 16, ROW = 5, OTHERS = 80;
const range = (n, from = 0) => Array.from({ length: n }, (_, i) => from + i), clampTo = (v, a, b) => Math.max(a, Math.min(b, Math.round(v))), num = (v) => typeof v === 'number' && Number.isFinite(v), opts = (l) => l.map((t, i) => [i, t]);

// ------------------------------------------------------------------ ranges
const near = (min, max, f) => (t) => { const v = Number.parseFloat(String(t).replace('−', '-')); return Number.isFinite(v) ? range(max - min + 1, min).reduce((a, n) => (Math.abs(f(n) - v) < Math.abs(f(a) - v) ? n : a), min) : null; };
const say = (min, max, f, show) => ({ min, max, format: (v) => show(f(v), v), parse: near(min, max, f) }), signed = (v) => (v > 0 ? `+${v}` : String(v)), hz = (l) => opts(l.split(' ').map((t) => (/k$/.test(t) ? `${t.slice(0, -1)} kHz` : `${t} Hz`)));
const lastIs = (word) => ({ min: 0, max: 100, format: (v) => (v === 100 ? word : String(v)), parse: (t) => (new RegExp(word.slice(0, 3), 'i').test(t) ? 100 : Number.parseInt(t, 10)) });
/** The older units count the delay time in steps of 10 ms up to 990 ms, then of 0.1 s up to 5 s. */
const timeFrom = (ms) => (ms < 995 ? clampTo(ms / 10 - 1, 0, 98) : clampTo(ms / 100 + 89, 99, 139)), timeTo = (v) => (v < 99 ? 10 * (v + 1) : 100 * (v - 89)), plainHz = (from, max) => ({ min: 0, max, format: (v) => `${v + from} Hz`, parse: (t) => { const v = Number.parseFloat(t); return Number.isFinite(v) ? clampTo((/k/i.test(t) ? 1000 * v : v) - from, 0, max) : null; } });
const lfoHz = (v) => (v < 95 ? (v + 5) / 100 : (v - 85) / 10);
export const RANGES = {
  n: { min: 0, max: 99 }, n49: { min: 0, max: 49 }, n15: { min: 0, max: 15 }, n4: say(0, 3, (v) => v + 1, String), wah: { min: 0, max: 12 }, tone: say(0, 90, (v) => (v + 10) / 10, (x) => x.toFixed(1)), on: { options: [[0, 'Off'], [1, 'On']], control: 'switch' }, rep: lastIs('Hold'), inf: lastIs('Infinite'),
  loose: { options: opts(['Loose', 'Tight']) }, wave: { options: opts(['Triangle', 'Sine', 'Square']) }, odd: { options: opts(['Odd', 'Even']) }, vibe: { options: opts(['Chorus', 'Vibrato']) }, width: { options: opts(['Wide', 'Medium', 'Narrow']) }, bal: { min: 0, max: 198, format: (v) => (v === 99 ? 'Centre' : v < 99 ? `Left ${99 - v}` : `Right ${v - 99}`), parse: (t) => { const n = Number.parseInt(String(t).replace(/\D+/g, ''), 10); return /^\s*l/i.test(t) ? 99 - n : /^\s*r/i.test(t) ? 99 + n : 99; } },
  whammy: { options: opts(['1 octave up', '2 octaves up', '2nd down', '2nd down, pedal reversed', '4th down', '1 octave down', '2 octaves down', 'Dive bomb', 'Harmony: minor 3rd to major 3rd', 'Harmony: 2nd to major 3rd', 'Harmony: 3rd to 4th', 'Harmony: 4th to 5th', 'Harmony: 5th to octave', 'Harmony: octave up', 'Harmony: octave down', 'Harmony: octave up to down']) },
  shift: { options: opts(['Octave down', '7th down', '6th down', '5th down', '4th down', '3rd down', '2nd down', '2nd up', '3rd up', '4th up', '5th up', '6th up', '7th up', 'Octave up']) }, key: { options: opts(['E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B', 'C', 'Db', 'D', 'Eb']) }, scale: { options: opts(['Major', 'Minor', 'Dorian', 'Mixolydian', 'Lydian', 'Harmonic minor']) },
  semi: say(0, 48, (v) => v - 24, (x) => `${signed(x)} semitone${Math.abs(x) === 1 ? '' : 's'}`), cents: say(0, 48, (v) => v - 24, (x) => `${signed(x)} cent${Math.abs(x) === 1 ? '' : 's'}`), eq: say(0, 24, (v) => v - 12, (x) => `${signed(x)} dB`), lfo: say(0, 185, lfoHz, (x) => `${x < 1 ? x.toFixed(2) : x.toFixed(1)} Hz`),
  ...Object.fromEntries([['t5000', 5000, 0], ['t4990', 4990, 0], ['t4650', 4650, 0], ['echo', 760, 110], ['dm', 286, 24]].map(([k, max, from]) => [k, { min: 0, max, format: (v) => `${v + from} ms`, parse: (t) => { const v = Number.parseFloat(t); return Number.isFinite(v) ? clampTo((/\ds|\d s/.test(t) ? 1000 * v : v) - from, 0, max) : null; } }])),
  time: { min: 0, max: 139, format: (v) => (v < 99 ? `${10 * (v + 1)} ms` : `${((v - 89) / 10).toFixed(1)} s`), parse: (t) => { const v = Number.parseFloat(t); return Number.isFinite(v) ? timeFrom(/\d\s*s/i.test(t) ? 1000 * v : v) : null; } },
  mid: plainHz(300, 4700), treble: plainHz(500, 7500), peak: { options: opts(['High peak', 'Low peak']) },
  lowHz: { options: hz('60 63 67 71 75 80 85 90 95 100 106 112 118 125 132 140 150 160 170 180 190 200 212 224 236 250 265 280 300 315 335 355 375 400 425 450 475 500'), control: 'list' }, midHz: { options: hz('300 315 335 355 375 400 425 450 475 500 530 560 600 630 670 710 750 800 850 900 950 1k 1.06k 1.12k 1.18k 1.25k 1.32k 1.4k 1.5k 1.6k 1.7k 1.8k 1.9k 2k 2.12k 2.24k 2.36k 2.5k 2.65k 2.8k 3k 3.15k 3.35k 3.55k 3.75k 4k'), control: 'list' }, highHz: { options: hz('2k 2.12k 2.24k 2.36k 2.5k 2.65k 2.8k 3k 3.15k 3.35k 3.55k 3.75k 4k 4.25k 4.5k 4.75k 5k 5.3k 5.6k 6k 6.3k 6.7k 7.1k 7.5k 8k'), control: 'list' },
};
const DEFAULT = { n: 50, n49: 25, wah: 0, tone: 40, eq: 12, bal: 99, semi: 24, cents: 34, t5000: 400, t4990: 400, t4650: 400, echo: 290, dm: 276, rep: 30, lowHz: 13, midHz: 14, highHz: 12, width: 1, shift: 8, lfo: 95, on: 0, time: 39, mid: 700, treble: 3500 };

// ------------------------------------------------------------------ the settings
const HELP = {
  Sustain: 'How long a note stays at the same level', Tone: 'Higher: brighter', Sensitivity: 'Higher: the effect reacts to softer playing', Output: 'Level after the effect', Drive: 'How much it distorts', Overdrive: 'How much it distorts', Gain: 'How much it distorts', Distortion: 'How much it distorts', Clean: 'Clean sound mixed in', Volume: 'Level after the effect',
  Filter: 'Higher: more treble is taken away', 'Mid frequency': 'Where the mid control works', Smear: 'As on the DOD Gonkulator', Suck: 'As on the DOD Gonkulator', Heave: 'Level after the effect', Gunk: 'How much it distorts', Butt: 'Low frequencies', Face: 'High frequencies', Loud: 'Level after the effect', Grunge: 'How much it distorts', Speed: 'How fast the effect moves', Rate: 'How fast the effect moves', Depth: 'How strong the movement is', Width: 'How strong the movement is',
  Regeneration: 'How much of the effect goes back into it', 'LFO start': 'Where the movement starts at each note', Manual: 'The delay that the flanger starts from', Color: 'A sharper sound', Harmonics: 'Which harmonics the flanger brings out', Waveform: 'The shape of the movement', Doppler: 'How much the pitch moves', Crossover: 'Where horn and rotor divide: 200 Hz at 0, 1600 Hz at 99', 'Vibrato / pan': '0: only vibrato. 99: the full stereo image', Blend: 'Balance between the effect and the dry sound',
  Vox: 'The kind of voice', Balance: 'Left and right of the effect', 'Pedal position': 'What the pedal moves', Mix: 'How much of the effect you hear', 'Shift amount': 'How far the second note is from yours', Threshold: 'Higher: only strong signals open the gate', Release: 'How long the effect takes to end', Attenuation: 'How much the closed gate takes away', Time: 'Time between the repeats. The tap switch sets it too', Repeats: 'How many repeats. Hold: they never end', 'Repeat rate': 'Time between the repeats',
  'Ducker threshold': 'How loud you must play to lower the repeats', 'Ducker level': 'How far the repeats go down while you play', Echo: 'Level of the repeats', Wow: 'Slow pitch changes, as of a worn tape', Flutter: 'Fast pitch changes, as of a worn tape', 'Pre-delay': 'Time before the reverb starts', Decay: 'How long the reverb is', Liveliness: 'How much treble the reverb has', 'Dry level': 'Level of your own signal',
  Level: 'Level after the effect', Intensity: 'How strong the effect is', Range: 'How far the effect moves', Attack: 'How fast the effect starts', Low: 'Low frequencies', High: 'High frequencies', Mid: 'Middle frequencies', 'Mid level': 'Middle frequencies', Fuzz: 'How much it distorts', 'Loose / tight': 'Tight: less bass', Enhance: 'How much of the effect goes back into it', Key: 'Key of the harmony', Scale: 'Scale of the harmony', '1 octave down': 'Level of the note one octave down', '2 octaves down': 'Level of the note two octaves down', 'Chorus / vibrato': 'Chorus: with your dry signal', Bass: 'Low frequencies of the amp', Treble: 'High frequencies of the amp', 'Mid boost': 'More middle frequencies', 'HP / LP': 'As the switch of the pedal', Frequency: 'Where the filter works', 'Tap ratio': 'Time of the second repeat, as a part of the first',
};

/** M: a unit of digitech-rp-models.js. */
export function makePreset(M) {
  const FAMILY = `digitech-${M.model.toLowerCase()}`, NAME = M.nameLength, K = M.kinds;
  const two = !!M.twoAmps, amp = (key, label, at, cab) => ({ key, label, at, on: K.eqTypes ? 265 : null, type: 2496, kinds: K.amp, start: 311, cab, typeHelp: 'The unit chooses the cabinet that belongs to it' }), eqBlock = (key, label, at) => ({ key, label, at, on: 3212, type: 3202, kinds: K.eqTypes, start: 1472, typeHelp: 'Each curve starts from its own frequencies', help: { Bass: 'Boost or cut', Mid: 'Boost or cut', Treble: 'Boost or cut', Presence: 'Boost or cut of the highest frequencies', 'Mid frequency': 'Where the mid control works', 'Treble frequency': 'Where the treble control works' } });
  const BLOCKS = [
    K.pickup && { key: 'pickup', label: 'Pickup', at: 2, on: 65, type: 64, kinds: K.pickup, start: 65, typeHelp: 'Makes one kind of pickup sound like the other' },
    { key: 'wah', label: 'Wah', at: 3, on: 129, type: 128, kinds: K.wah, start: 132, typeHelp: 'Based on a Cry Baby, a DigiTech full range wah, or a Clyde McCoy' },
    { key: 'comp', label: 'Compressor', at: 4, on: 193, type: 207, kinds: K.comp, start: 195, typeHelp: 'Keeps the level even, notes last longer' },
    { key: 'dist', label: 'Distortion', at: 6, on: 2433, type: 2432, kinds: K.dist, start: 1280, typeHelp: 'The distortion pedal before the amp' },
    amp('amp', two ? 'Amp A' : 'Amp', 8, 9), two && amp('ampB', 'Amp B', 10, 11), K.eqTypes && eqBlock('eq', two ? 'Equalizer A' : 'Equalizer', 24), two && eqBlock('eqB', 'Equalizer B', 25),
    { key: 'gate', label: 'Noise gate', at: 12, on: 705, type: 704, kinds: K.gate, start: 768, typeHelp: 'Gate: silence while you do not play. Swell: each note fades in' },
    { key: 'fx', label: 'Chorus / FX', at: 14, on: 769, type: 768, kinds: K.fx, start: 889, typeHelp: `One effect at a time: chorus to ${K.fx.some(([n]) => n === 901) ? 'octaver' : 'harmony'}` },
    { key: 'delay', label: 'Delay', at: 15, on: 1857, type: 1856, kinds: K.delay, start: K.eqTypes ? 1045 : 1052, typeHelp: 'The unit loads the values of the new type' },
    { key: 'reverb', label: 'Reverb', at: 16, on: 1921, type: 1920, kinds: K.reverb, start: 1147, typeHelp: 'The room' },
  ].filter(Boolean);
  const EQ_AT = 24, CAB = 2560, EQ_ON = 3212, CHANNEL = 256;
  /** seen: settings that the sources give for the family, not by name for this unit. The page shows them when the unit sends them. */
  const rows = new Map(), row = (id, at, more) => { const k = `${id}@${at}`, r = rows.get(k) ?? { id, at, key: k, kinds: new Map(), ...more }; rows.set(k, r); return r; };
  for (const b of BLOCKS) {
    if (b.on) row(b.on, b.at, { group: b.label, label: 'On', range: 'on', help: `Switches the ${b.label.toLowerCase()} on` });
    row(b.type, b.at, { group: b.label, label: 'Type', type: b, start: b.start, range: null, help: b.typeHelp });
    for (const [n, , list] of b.kinds) for (const [id, label, r] of list) row(id, b.at, { group: b.label, block: b, range: r, help: b.help?.[label] }).kinds.set(n, label);
    if (b.cab) row(CAB, b.cab, { group: b.label, label: 'Cabinet', list: K.cab.map(([v, t]) => [v, t]), start: 576, help: 'The speakers. A new amp chooses its own' });
  }
  if (two) row(CHANNEL, 7, { group: 'Amp channel', label: 'Plays', list: [[0, 'Amp A'], [1, 'Amp B']], start: 0, help: 'The amp that you hear. The footswitch Amp A/B changes it too' });
  if (M.ampLoop) row(3649, 33, { group: 'Amp loop', label: 'On', range: 'on', help: 'An amp or preamp in the loop plays in place of the amp of the unit' });
  if (M.multiplier) row(1904, 15, { group: 'Delay', label: 'Tap multiplier', list: [[2176, 'Half note'], [2177, 'Quarter note'], [2178, 'Dotted eighth'], [2179, 'Eighth note'], [2180, 'Quarter triplet']], start: 2177, help: 'The note that the tap switch sets' });
  if (K.eq) row(EQ_ON, EQ_AT, { group: 'Equalizer', label: 'On', range: 'on', help: 'Switches the equalizer on' }); for (const [id, label, r] of K.eq ?? []) row(id, EQ_AT, { group: 'Equalizer', label, range: r, help: r === 'eq' ? 'Boost or cut' : r === 'width' ? 'How wide the band is' : 'Where the band works' });
  const EXP = row(8194, 19, { group: 'Expression pedal', label: 'Moves', assign: true, seen: !M.pedal, help: 'What the pedal moves. The unit sets the limits again after a change' }), HEEL = row(8195, 19, { group: 'Expression pedal', label: 'Heel', limit: 19, seen: !M.pedal, help: 'Value with the heel down' }), TOE = row(8196, 19, { group: 'Expression pedal', label: 'Toe', limit: 19, seen: !M.pedal, start: 99, help: 'Value with the toe down' });
  row(8195, 20, { group: 'Expression pedal', label: 'Wah heel', range: 'n', start: 0, help: 'Wah position with the heel down' }); row(8196, 20, { group: 'Expression pedal', label: 'Wah toe', range: 'n', start: 99, help: 'Wah position with the toe down' });
  if (M.place) row(770, 14, { group: 'Chorus / FX', label: 'Place', seen: M.place === 'seen', list: [[1543, 'Before the distortion'], [1544, 'After the noise gate']], start: 1544, help: 'Where the effect sits in the chain' });
  if (M.lfos) for (const [at, n] of [[22, 1], [23, 2]]) { const seen = M.lfos === 'seen'; const group = `LFO ${n}`; row(8258, at, { group, label: 'Moves', assign: true, seen, help: 'What this LFO moves by itself' }); row(8259, at, { group, label: 'Lowest', limit: at, seen, help: 'Lowest value it reaches' }); row(8260, at, { group, label: 'Highest', limit: at, seen, start: 99, help: 'Highest value it reaches' }); row(8263, at, { group, label: 'Waveform', range: 'wave', seen, help: 'The shape of the movement' }); row(8262, at, { group, label: 'Speed', range: 'lfo', seen, help: 'How fast it moves' }); }
  row(2626, 13, { group: 'Volume', label: 'Before the effects', range: 'n', seen: !M.volumes, start: 99, help: 'Volume before chorus, delay and reverb: the repeats ring out' }); row(2626, 17, { group: 'Volume', label: 'After the effects', range: 'n', seen: !M.volumes, start: 99, help: 'Volume after the reverb' }); row(2626, 18, { group: 'Volume', label: 'Preset level', range: 'n', seen: !M.volumes, start: 80, help: 'Level of this preset' });
  const LIST = [...rows.values()].sort((a, b) => a.at - b.at || a.id - b.id); LIST.forEach((r, i) => { r.i = i; r.start ??= r.assign ? 0 : r.range ? DEFAULT[r.range] ?? 0 : 0; });
  const OTHER_AT = NAME_ROOM + LIST.length * ROW; const SIZE = OTHER_AT + 1 + 7 * OTHERS;

  // ------------------------------------------------------------------ reading and writing the rows
  const place = (r) => NAME_ROOM + r.i * ROW, u32 = (d, o) => ((d[o] << 24) | (d[o + 1] << 16) | (d[o + 2] << 8) | d[o + 3]) >>> 0, put32 = (d, o, v) => { d[o] = v >>> 24; d[o + 1] = v >>> 16; d[o + 2] = v >>> 8; d[o + 3] = v; };
  const rowOf = (id, at) => rows.get(`${id}@${at}`), has = (d, r) => !!d[place(r)];
  const valueOf = (d, r) => (has(d, r) ? u32(d, place(r) + 1) : r.start), setValue = (d, r, v) => { d[place(r)] = 1; put32(d, place(r) + 1, v); return d; }, clear = (d, r) => { d.fill(0, place(r), place(r) + ROW); };
  const others = (d) => range(d[OTHER_AT]).map((n) => { const o = OTHER_AT + 1 + 7 * n; return [d[o] << 8 | d[o + 1], d[o + 2], u32(d, o + 3)]; });
  /** One value from the unit. False when there is no room (never seen: a preset has about 70 values). */
  function putAny(d, id, at, v) {
    const r = rowOf(id, at); if (r) { setValue(d, r, v); return true; }
    const n = others(d).findIndex((x) => x[0] === id && x[1] === at), k = n < 0 ? d[OTHER_AT] : n; if (k >= OTHERS) return false; if (n < 0) d[OTHER_AT]++; const o = OTHER_AT + 1 + 7 * k; d[o] = id >> 8; d[o + 1] = id & 255; d[o + 2] = at; put32(d, o + 3, v); return true;
  }
  /** [[number, block, value]] in the order of the blocks. */
  const settingsOf = (d) => [...LIST.filter((r) => has(d, r)).map((r) => [r.id, r.at, valueOf(d, r)]), ...others(d)].sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  const nameOf = (d) => { let s = ''; for (let i = 0; i < NAME_ROOM && d[i]; i++) s += String.fromCharCode(d[i]); return s.replace(/\s+$/, ''); };
  const setName = (d, t) => { d.fill(0, 0, NAME_ROOM); [...String(t ?? '')].filter((c) => c >= ' ' && c <= '~').slice(0, NAME_ROOM).forEach((c, i) => { d[i] = c.charCodeAt(0); }); return d; };
  function presetFrom(name, list) { const d = setName(new Uint8Array(SIZE), name); for (const [id, at, v] of [...list].sort((a, b) => a[1] - b[1] || a[0] - b[0])) putAny(d, id, at, v); return d; }

  const typeRow = (b) => rowOf(b.type, b.at), typeOf = (d, b) => valueOf(d, typeRow(b)), kindOf = (b, n) => b.kinds.find((k) => k[0] === n);
  const blockOf = (key) => BLOCKS.find((b) => b.key === key), isOn = (d, b) => (b.on ? valueOf(d, rowOf(b.on, b.at)) === 1 : true), kindName = (d, b) => kindOf(b, typeOf(d, b))?.[1] ?? `Type ${typeOf(d, b)}`;
  /** A new type: values of the old one go, those of the new one start at the editor's own values. The unit loads its own values; the page reads them then. */
  function setType(d, b, n) {
    const now = kindOf(b, n)?.[2].map(([id]) => id) ?? []; setValue(d, typeRow(b), n);
    for (const r of LIST) if (r.block === b) { if (!now.includes(r.id)) clear(d, r); else if (!has(d, r)) setValue(d, r, r.start); } return d;
  }
  const inUse = (d, r) => (r.block ? r.kinds.has(typeOf(d, r.block)) : !r.seen || has(d, r));
  const labelOf = (r, d) => { const t = r.block ? r.kinds.get(typeOf(d, r.block)) ?? [...r.kinds.values()][0] : r.label; return `${r.group}: ${t.toLowerCase() === t.toUpperCase() ? t : t[0].toLowerCase() + t.slice(1)}`; };

  // ------------------------------------------------------------------ what a pedal or an LFO can move
  const session = { links: null };
  const code = (r) => r.at * 65536 + r.id, assignable = (d) => LIST.filter((r) => !r.assign && !r.limit && !r.type && !r.list && r.at !== 20 && (inUse(d, r) || (r.id === 2626 && r.at !== 18)));
  function targets(d, now) {
    const list = session.links ? session.links.map(([id, at]) => ({ id, at, r: rowOf(id, at) })) : assignable(d).map((r) => ({ id: r.id, at: r.at, r })), out = [[0, 'Nothing'], ...list.map((x) => [x.at * 65536 + x.id, x.r ? labelOf(x.r, d) : `Setting ${x.id} of block ${x.at}`])].filter(([v], i, all) => all.findIndex((x) => x[0] === v) === i);
    if (!out.some(([v]) => v === now)) { const r = rowOf(now % 65536, Math.floor(now / 65536)); out.push([now, r ? labelOf(r, d) : `Setting ${now % 65536} of block ${Math.floor(now / 65536)}`]); } return out;
  }
  /** Heel, toe and the limits of an LFO have the range of what they move. */
  const limitRange = (d, at) => { const v = valueOf(d, at === 19 ? EXP : rowOf(8258, at)), r = v ? rowOf(v % 65536, Math.floor(v / 65536)) : null; const x = RANGES[r?.range ?? 'n']; return x.options ? { options: x.options, min: 0, max: x.options.length - 1 } : { ...x }; };

  const listOf = (r) => (r.type ? r.type.kinds.map(([v, t]) => [v, t]) : r.list), withNow = (list, v) => (list.some(([x]) => x === v) ? list : [...list, [v, `Unknown (${v})`]]);
  const GROUPS = ['Pickup', 'Wah', 'Compressor', 'Distortion', 'Amp', 'Amp channel', 'Amp A', 'Equalizer A', 'Amp B', 'Equalizer B', 'Amp loop', 'Equalizer', 'Noise gate', 'Chorus / FX', 'Delay', 'Reverb', 'Volume', 'Expression pedal', 'LFO 1', 'LFO 2'].filter((g) => LIST.some((r) => r.group === g));
  /** On the page: type, switch, times, the other settings as the manual has them, the level last. */
  const rank = (r) => { const t = r.block ? [...r.kinds.values()][0] : r.label; return r.type ? 0 : t === 'On' ? 1 : !r.block ? (r.id === 770 ? 5 : r.id === 1904 ? 2.5 : 3) : ['Time', 'Repeat rate'].includes(t) ? 2 : ['Level', 'Volume', 'Output', 'Loud', 'Heave', 'Dry level'].includes(t) ? 4 : 3; };
  const params = [...rows.values()].map((r, i) => [r, i]).sort(([a, i], [b, j]) => GROUPS.indexOf(a.group) - GROUPS.indexOf(b.group) || rank(a) - rank(b) || i - j).map(([r]) => {
    const get = (d) => valueOf(d, r), first = r.block ? [...r.kinds.values()][0] : r.label, p = { key: `${r.group.toLowerCase().replace(/[^a-z0-9]+/g, '')}.${r.id}.${r.at}`, label: first, group: r.group, offset: place(r), get, set: (d, v) => { setValue(d, r, v); }, help: r.help ?? HELP[first] ?? first, row: r };
    if (r.type) return { ...p, control: 'list', options: listOf(r), set: (d, v) => { if (v !== get(d) || !has(d, r)) setType(d, r.type, v); }, dynamic: (d) => ({ options: withNow(listOf(r), get(d)) }) };
    if (r.list) return { ...p, control: 'list', options: r.list, dynamic: (d) => ({ options: withNow(r.list, get(d)), hidden: !inUse(d, r) }) };
    if (r.assign) return { ...p, control: 'list', options: [[0, 'Nothing']], set: (d, v) => { if (v === get(d) && has(d, r)) return; setValue(d, r, v); const x = limitRange(d, r.at), [lo, hi] = r.at === 19 ? [HEEL, TOE] : [rowOf(8259, r.at), rowOf(8260, r.at)]; if (r.at === 19 || has(d, lo)) { setValue(d, lo, x.min); setValue(d, hi, x.max); } }, dynamic: (d) => ({ options: targets(d, get(d)), hidden: !inUse(d, r) }) };
    if (r.limit) return { ...p, min: 0, max: 99, dynamic: (d) => { const x = limitRange(d, r.limit), v = get(d); return { ...x, ...(x.options ? { options: withNow(x.options, v) } : { max: Math.max(x.max, v) }), hidden: !inUse(d, r) || !valueOf(d, r.limit === 19 ? EXP : rowOf(8258, r.limit)) }; } };
    const x = RANGES[r.range]; return { ...p, ...x, dynamic: (d) => { const t = r.block ? r.kinds.get(typeOf(d, r.block)) : r.label, v = get(d); return { hidden: !inUse(d, r), ...(t ? { label: t, help: r.range === 'wah' ? 'Boost of the wah: 0 to +12 dB in the manual' : r.block?.cab && t === 'Level' ? 'Volume of the amp' : r.help ?? HELP[t] } : {}), ...(x.options ? { options: withNow(x.options, v) } : v > x.max ? { max: v } : {}) }; } };
  });
  const by = new Map(params.map((p) => [`${p.row.id}@${p.row.at}`, p]));

  /** A preset with the editor's own values. */
  function init(name = 'Init', set = {}) {
    const d = setName(new Uint8Array(SIZE), name);
    for (const b of BLOCKS) { if (b.on) setValue(d, rowOf(b.on, b.at), b.cab ? 1 : 0); setType(d, b, b.start); } for (const r of LIST) if (!r.block && !r.seen && !has(d, r)) setValue(d, r, r.start);
    for (const [k, v] of Object.entries(set)) { const b = blockOf(k); if (b) { setType(d, b, v); if (b.on) setValue(d, rowOf(b.on, b.at), 1); } else { const [id, at] = k.split('@').map(Number); putAny(d, id, at, v); } } return d;
  }

  // ------------------------------------------------------------------ translator
  const unit = (v) => Math.max(0, Math.min(1, v)), plain = (t) => String(t ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
  /** The value of a setting of the block by one of its labels, or undefined. */
  const find = (d, b, labels) => { for (const [id, label] of kindOf(b, typeOf(d, b))?.[2] ?? []) if (labels.includes(label)) return rowOf(id, b.at); return null; }, read = (d, b, ...labels) => { const r = find(d, b, labels); return r ? valueOf(d, r) : undefined; };
  const part = (d, b, ...labels) => { const v = read(d, b, ...labels); return v === undefined ? undefined : unit(v / 99); }, shown = (v, r) => RANGES[r].options.find(([x]) => x === v)?.[1], freq = (t) => Number.parseFloat(t) * (/kHz/.test(t ?? '') ? 1000 : 1);
  const DRIVE = ['Drive', 'Overdrive', 'Gain', 'Distortion', 'Grunge', 'Gunk', 'Fuzz', 'Sustain'], OUT = ['Level', 'Volume', 'Output', 'Loud', 'Heave'], EQ = ['Low', 'Mid', 'High'], PITCH = [1344, 1345, 1346, 1347, 901], delayFrom = (r) => ({ echo: 110, dm: 24 }[r.range] ?? 0);
  const eqRow = (label) => LIST.find((r) => r.at === EQ_AT && r.label === label), stepsOf = (v) => [-12, -11, -9, -7, -5, -4, -2, 2, 4, 5, 7, 9, 11, 12][v] ?? 0;
  const defined = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
  /** The amp and the equalizer that play. */
  const channelOf = (d) => (two && valueOf(d, rowOf(CHANNEL, 7)) === 1 ? 'B' : '');
  const hzOf = (d, b, label) => { const q = find(d, b, [label]); return q ? valueOf(d, q) + { mid: 300, treble: 500 }[q.range] : undefined; };
  function eqOf(d) {
    if (K.eq) return valueOf(d, rowOf(EQ_ON, EQ_AT)) ? { type: 'EQ', bands: EQ.map((n) => ({ name: n, kind: 'peak', hz: freq(shown(valueOf(d, eqRow(`${n} frequency`)), `${n.toLowerCase()}Hz`)), gain: valueOf(d, eqRow(`${n} level`)) - 12 })) } : null;
    const b = blockOf(`eq${channelOf(d)}`); return isOn(d, b) ? { type: kindName(d, b), bands: [['Bass', 'lowshelf', 100], ['Mid', 'peak', hzOf(d, b, 'Mid frequency')], ['Treble', 'highshelf', hzOf(d, b, 'Treble frequency')]].map(([name, kind, hz]) => ({ name, kind, hz, gain: (read(d, b, name) ?? 12) - 12 })) } : null;
  }
  function setEq(d, bands, r) {
    if (K.eq) { const free = new Set(EQ); setValue(d, rowOf(EQ_ON, EQ_AT), 1); for (const b of bands) { const n = EQ.filter((k) => free.has(k)).sort((p, q) => Math.abs(Math.log({ Low: 170, Mid: 1100, High: 4500 }[p] / b.hz)) - Math.abs(Math.log({ Low: 170, Mid: 1100, High: 4500 }[q] / b.hz)))[0]; if (!n) { r.dropped.push(`EQ band at ${Math.round(b.hz)} Hz`); continue; } free.delete(n); const list = RANGES[`${n.toLowerCase()}Hz`].options; setValue(d, eqRow(`${n} frequency`), list.reduce((a, o) => (Math.abs(Math.log(freq(o[1]) / b.hz)) < Math.abs(Math.log(freq(list[a][1]) / b.hz)) ? o[0] : a), 0)); setValue(d, eqRow(`${n} level`), clampTo(b.gain + 12, 0, 24)); } r.approximated.push('EQ as three bands'); return; }
    const b = blockOf('eq'), centre = { Bass: 100, Mid: 1000, Treble: 4000 }, free = new Set(Object.keys(centre)); setType(d, b, 1472); setValue(d, rowOf(b.on, b.at), 1); for (const n of free) setValue(d, find(d, b, [n]), 12);
    for (const x of bands) { const n = [...free].sort((p, q) => Math.abs(Math.log(centre[p] / x.hz)) - Math.abs(Math.log(centre[q] / x.hz)))[0]; if (!n) { r.dropped.push(`EQ band at ${Math.round(x.hz)} Hz`); continue; } free.delete(n); setValue(d, find(d, b, [n]), clampTo(x.gain + 12, 0, 24)); const q = find(d, b, [`${n} frequency`]); if (q) setValue(d, q, clampTo(x.hz - { mid: 300, treble: 500 }[q.range], 0, RANGES[q.range].max)); } r.approximated.push('EQ: bass, mid and treble');
  }
  /** Delay times in ms; null when the sources give only a number from 0 to 99. */
  const delayMs = (d, r) => { const v = valueOf(d, r); return r.range === 'time' ? timeTo(v) : r.range === 'n' ? undefined : v + delayFrom(r); };
  function toCommon(d0) {
    const d = Uint8Array.from(d0), e = {}, B = Object.fromEntries(BLOCKS.map((b) => [b.key, b])), stages = [], t = (k) => kindName(d, B[k]), A = B[`amp${channelOf(d)}`];
    if (isOn(d, B.comp)) stages.push(defined({ type: 'compressor', style: t('comp'), amount: part(d, B.comp, 'Sustain', 'Sensitivity') })); if (isOn(d, B.gate)) stages.push(defined({ type: typeOf(d, B.gate) === 769 ? 'swell' : 'gate', amount: part(d, B.gate, 'Threshold', 'Sensitivity') })); if (stages.length) e.dynamics = { type: stages[0].type, level: 1, stages };
    const amp = isOn(d, A) && kindOf(A, typeOf(d, A)) && typeOf(d, A) !== 306 ? { type: kindName(d, A), cabinet: K.cab.find(([v]) => v === valueOf(d, rowOf(CAB, A.cab)))?.[1], drive: part(d, A, 'Gain') ?? 0, level: part(d, A, 'Level') } : null;
    if (isOn(d, B.dist)) e.distortion = defined({ type: t('dist'), drive: part(d, B.dist, ...DRIVE) ?? 0.5, level: part(d, B.dist, ...OUT), ...(amp ? { amp } : {}) }); else if (amp) e.distortion = defined({ ...amp, amp });
    if (isOn(d, B.wah)) e.wah = { type: t('wah'), level: 1 };
    const eq = eqOf(d); if (eq) e.eq = eq;
    if (isOn(d, B.fx)) { const n = typeOf(d, B.fx), level = part(d, B.fx, 'Level', 'Mix', 'Volume') ?? 1; if (PITCH.includes(n)) e.pitch = defined({ type: t('fx'), cents: { 1347: 100 * ((read(d, B.fx, 'Shift amount') ?? 24) - 24), 1346: (read(d, B.fx, 'Shift amount') ?? 24) - 24, 1345: 100 * stepsOf(read(d, B.fx, 'Shift amount')), 901: -1200 }[n], level: n === 901 ? part(d, B.fx, '1 octave down') : level }); else e.modulation = defined({ type: t('fx'), rate: part(d, B.fx, 'Speed', 'Rate'), depth: part(d, B.fx, 'Depth', 'Width', 'Intensity', 'Range'), feedback: part(d, B.fx, 'Regeneration', 'Color'), level }); }
    if (isOn(d, B.delay)) { const r = find(d, B.delay, ['Time', 'Repeat rate']), ms = r ? delayMs(d, r) : undefined; e.delay = defined({ type: t('delay'), ms, time: ms === undefined ? undefined : ms / 1000, feedback: part(d, B.delay, 'Repeats', 'Intensity'), level: part(d, B.delay, 'Level', 'Volume', 'Mix', 'Echo') }); }
    if (isOn(d, B.reverb)) e.reverb = defined({ type: t('reverb'), time: part(d, B.reverb, 'Decay'), level: part(d, B.reverb, 'Level') });
    const tone = amp ? defined({ bass: read(d, A, 'Bass') === undefined ? undefined : (read(d, A, 'Bass') - 40) / 50, treble: read(d, A, 'Treble') === undefined ? undefined : (read(d, A, 'Treble') - 40) / 50 }) : {}, data = Array.from(d);
    return { model: COMMON_MODEL, kind: 'effect', name: nameOf(d), ...(Object.keys(tone).length ? { tone } : {}), effects: e, extra: { family: FAMILY, model: M.model, data, match: hashBytes(data) } };
  }
  function fromCommon(c) {
    const r = emptyReport(), x = c?.extra; if (x?.family === FAMILY && Array.isArray(x.data) && x.data.length === SIZE) { r.mapped.push('Preset (exact)'); const d = Uint8Array.from(x.data); if (c.name && c.name !== nameOf(d)) setName(d, c.name.slice(0, NAME)); return { data: d, report: tidy(r) }; }
    const d = init(String(c?.name || 'Init').slice(0, NAME)), fx = c?.effects ?? {}, live = (e) => (e && (e.level ?? 1) > 0 ? e : null), B = Object.fromEntries(BLOCKS.map((b) => [b.key, b])), exact = (k, t) => B[k].kinds.find((n) => plain(n[1]) === plain(t))?.[0], first = (k, ...list) => list.find((n) => kindOf(B[k], n)) ?? B[k].start;
    const use = (k, n) => { setType(d, B[k], n); if (B[k].on) setValue(d, rowOf(B[k].on, B[k].at), 1); }, put = (k, labels, v) => { const q = num(v) ? find(d, B[k], labels) : null; if (q) setValue(d, q, clampTo(99 * unit(v), 0, RANGES[q.range].max ?? 1)); }, told = (same, what) => (same ? r.mapped : r.approximated).push(what), done = new Set();
    const dyn = live(fx.dynamics) ?? live(fx.compressor), stages = dyn ? (Array.isArray(dyn.stages) ? dyn.stages : [{ ...dyn, type: dyn.type || 'compressor' }]) : []; if (fx.gate) stages.push({ type: 'gate', ...fx.gate }); for (const k of ['dynamics', 'compressor', 'gate']) done.add(k);
    for (const s of stages) { const t = String(s?.type ?? ''); if (/gate|suppress|swell/i.test(t)) { use('gate', /swell/i.test(t) ? 769 : 768); put('gate', ['Threshold', 'Sensitivity'], s.amount); told(false, 'Noise gate'); } else if (/comp|limit|sustain|dyna/i.test(t) || !t) { const n = exact('comp', s.style ?? s.type); use('comp', n ?? 195); put('comp', ['Sustain', 'Sensitivity'], s.amount); told(n !== undefined, 'Compressor'); } else r.dropped.push(t); }
    const setAmp = (a) => { const t = String(a.type ?? ''), drive = a.drive ?? 0.5, same = exact('amp', t), n = same ?? first('amp', /direct|none/i.test(t) ? 306 : /acoust/i.test(t) ? (kindOf(B.amp, 340) ? 340 : 341) : /jazz|jc/i.test(t) ? (kindOf(B.amp, 375) ? 375 : 311) : /ac-?\d|vox|class a/i.test(t) ? 323 : /brit|marsh|plexi|jcm/i.test(t) ? (drive > 0.6 ? 317 : 314) : /rect|modern|metal|hi.?gain/i.test(t) ? 321 : /tweed|bassm/i.test(t) ? 309 : /clean|twin|fender|amer/i.test(t) ? 311 : drive > 0.7 ? 321 : drive > 0.35 ? 317 : 311); setType(d, B.amp, n); if (B.amp.on) setValue(d, rowOf(B.amp.on, B.amp.at), 1); const cab = K.cab.find(([, l]) => plain(l) === plain(a.cabinet)); if (cab) setValue(d, rowOf(CAB, B.amp.cab), cab[0]); put('amp', ['Gain'], a.drive); put('amp', ['Level'], a.level); told(same !== undefined, `Amp: ${kindName(d, B.amp)}`); };
    const g = live(fx.distortion); done.add('distortion'); done.add('amp'); if (g) { const pedal = exact('dist', g.type), isAmp = exact('amp', g.type) !== undefined || /amp|combo|stack|clean/i.test(g.type ?? ''); if (g.amp) setAmp(g.amp); if (!g.amp && isAmp && pedal === undefined) setAmp(g); else if (!(g.amp && exact('amp', g.type) !== undefined)) { const t = String(g.type ?? ''); use('dist', pedal ?? (/fuzz/i.test(t) ? first('dist', 1296, 1288) : /rat|rodent/i.test(t) ? 1281 : /metal/i.test(t) ? 1289 : /dist/i.test(t) ? 1282 : 1280)); put('dist', DRIVE, g.drive ?? g.amount); put('dist', OUT, g.level); told(pedal !== undefined, `Distortion: ${kindName(d, B.dist)}`); } }
    if (live(fx.amp)) setAmp(fx.amp); if (!g && !live(fx.amp)) { setType(d, B.amp, 306); setValue(d, rowOf(CAB, B.amp.cab), 570); r.approximated.push('No amp: Direct, without a cabinet'); } for (const [k, l] of [['bass', 'Bass'], ['treble', 'Treble']]) { const q = find(d, B.amp, [l]); if (q && num(c?.tone?.[k])) setValue(d, q, clampTo(40 + 50 * c.tone[k], 0, 90)); }
    const wah = live(fx.wah); done.add('wah'); if (wah) { const n = exact('wah', wah.type), auto = /auto|touch|env/i.test(wah.type ?? ''); if (auto && !live(fx.modulation)) { use('fx', 906); told(false, 'Wah as envelope filter'); } else { use('wah', n ?? 132); told(n !== undefined, 'Wah'); } }
    const bands = (Array.isArray(fx.eq?.bands) ? fx.eq.bands : []).filter((b) => num(b?.gain) && b.gain && num(b.hz)); done.add('eq'); if (bands.length) setEq(d, bands, r);
    const pitch = live(fx.pitch) ?? live(fx.harmonizer), mods = [['modulation', live(fx.modulation)], ['chorus', fx.chorus && !fx.modulation ? { type: 'chorus', ...live(fx.chorus) } : null], ['pitch', pitch]]; for (const k of ['modulation', 'chorus', 'pitch', 'harmonizer']) done.add(k); let taken = isOn(d, B.fx);
    for (const [k, m] of mods) {
      if (!m || (k === 'chorus' && !live(fx.chorus))) continue; const t = String(m.type ?? ''), same = exact('fx', t), n = same ?? (k === 'pitch' ? (/oct/i.test(t) ? first('fx', 901, 1347) : /detun/i.test(t) || Math.abs(m.cents ?? 1200) < 100 ? 1346 : /whamm/i.test(t) ? 1344 : 1347) : /flang/i.test(t) ? 893 : /phas/i.test(t) ? 897 : /vibe/i.test(t) ? first('fx', 912, 865) : /rot|lesl/i.test(t) ? 865 : /trem/i.test(t) ? 862 : /pan/i.test(t) ? 863 : /vibr/i.test(t) ? 864 : /filter|env/i.test(t) ? 906 : 889);
      if (taken) { r.dropped.push(`${t || k}: the chorus / FX block is in use`); continue; } taken = true; use('fx', n); put('fx', ['Speed', 'Rate'], m.rate); put('fx', ['Depth', 'Width', 'Intensity', 'Range'], m.depth); put('fx', ['Regeneration', 'Color'], num(m.feedback) ? Math.abs(m.feedback) : undefined); put('fx', ['Level', 'Mix', 'Volume', '1 octave down'], m.level); if (num(m.cents)) { if (n === 1347) setValue(d, rowOf(1730, 14), clampTo(24 + m.cents / 100, 0, 48)); if (n === 1346) setValue(d, rowOf(1668, 14), clampTo(24 + m.cents, 0, 48)); if (n === 1345) { const list = range(14).map(stepsOf); setValue(d, rowOf(2754, 14), list.reduce((a, s, i) => (Math.abs(s - m.cents / 100) < Math.abs(list[a] - m.cents / 100) ? i : a), 0)); } } told(same !== undefined, `Chorus / FX: ${kindName(d, B.fx)}`);
    }
    const dly = live(fx.delay); done.add('delay'); if (dly) { const t = String(dly.type ?? ''), same = exact('delay', t); use('delay', same ?? (/ana|bbd/i.test(t) ? first('delay', 1053, 1046) : /tape|echo/i.test(t) ? first('delay', 1056, 1049) : /ping|pong/i.test(t) ? first('delay', 1055, 1048) : /rev/i.test(t) ? first('delay', 1064, 1045) : /mod/i.test(t) ? first('delay', 1054, 1047) : first('delay', 1052, 1045))); const q = find(d, B.delay, ['Time', 'Repeat rate']), ms = num(dly.ms) ? dly.ms : num(dly.time) ? 1000 * dly.time : null; if (q && ms !== null && q.range === 'time') { setValue(d, q, timeFrom(ms)); if (ms > 5000) r.approximated.push('Delay time: 5000 ms at most'); } else if (q && ms !== null && q.range === 'n') r.dropped.push('Delay time: the unit gives no time in ms'); else if (q && ms !== null) { const from = delayFrom(q), max = RANGES[q.range].max; setValue(d, q, clampTo(ms - from, 0, max)); if (ms > max + from) r.approximated.push(`Delay time: ${max + from} ms at most`); } put('delay', ['Repeats', 'Intensity'], dly.feedback); put('delay', ['Level', 'Volume', 'Mix', 'Echo'], dly.level); told(same !== undefined, 'Delay'); }
    const rev = live(fx.reverb); done.add('reverb'); if (rev) { const t = String(rev.type ?? ''), same = exact('reverb', t); use('reverb', same ?? (/spring|twin/i.test(t) ? 1146 : /plate/i.test(t) ? 1151 : /room/i.test(t) ? 1148 : /ambien/i.test(t) ? 1150 : /studio/i.test(t) ? 1149 : 1147)); put('reverb', ['Decay'], num(rev.seconds) ? rev.seconds / 8 : rev.time); put('reverb', ['Level'], rev.level); told(same !== undefined, 'Reverb'); }
    for (const k of Object.keys(fx)) if (fx[k] && !done.has(k)) r.dropped.push(`Effect ${fx[k].type || k}`); return { data: d, report: tidy(r) };
  }
  return { RANGES, FAMILY, NAME, BLOCKS, CAB, CHANNEL, EXP, GROUPS, HEEL, LIST, SIZE, TOE, blockOf, by, clear, fromCommon, inUse, init, isOn, kindName, labelOf, nameOf, others, params, presetFrom, putAny, rowOf, session, setName, setType, setValue, settingsOf, toCommon, two, valueOf };
}
