// Yamaha PSR-280 and PSR-350: their programs answer a memory read that no manual has. The editor asks only for the few ranges below, which hold the
// settings of its pages, and never lets another read or another service message out. Traced in the units' own programs, see docs/devices/yamaha-psr280.md.
import { UNKNOWN } from './live-rows.js';

const nibbles = (v, n) => Array.from({ length: n }, (_, i) => (v >>> (4 * (n - 1 - i))) & 15), bytes8 = (v) => nibbles(v, 8);
/** first: a read that goes before, so that the start of the next one gets the nibble 9 (isAnswer). voices: 2 bytes for each channel, the number of its sound; parts: the effect types, then blocks of 32 parts, the first 16 are the MIDI channels. */
export const SPECS = {
  'PSR-280': { voices: 0x42d59c, parts: 0x42d5fc, settings: [0x42d590, 0x42d7c7], first: [0x42d500, 0x42d697], panel: [] },
  'PSR-350': { voices: 0x41f368, parts: 0x41f3c8, settings: [0x41f368, 0x41f643], sound: true, gate: [0x4222fe, 0x4222fe], panel: [[0x4222fe, 0x4222fe], [0x421046, 0x421055], [0x421bd2, 0x421bd2], [0x4211fc, 0x421204]] },
};
/** The question for start to end (both included). The PSR-280 has no place for bits 4 to 7 of the start. */
export const ask = (name, [start, end]) => { const a = nibbles(start, 6); return name === 'PSR-280' ? [0xf0, 0x43, 0x73, 0x6e, 0x12, 0, ...a.slice(0, 4), a[5], 0, 0, ...nibbles(end, 6), 0, 0, 0xf7] : [0xf0, 0x43, 0x73, 1, 0x0e, ...bytes8(start), ...bytes8(end), 0xf7]; };
const ranges = (name) => (SPECS[name] ? [SPECS[name].settings, ...(SPECS[name].first ? [SPECS[name].first] : []), ...SPECS[name].panel] : []), same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
/** One of the editor's own questions: its range, else undefined. */
export const asked = (name, raw) => ranges(name).find((r) => same(ask(name, r), [...raw]));
/** The answer to a range. The PSR-280 loses one nibble of the start (bits 4 to 7) and takes the one of the end of the read before: see `first`. */
export const isAnswer = (name, raw, [start, end]) => {
  if (raw?.length < 21 || !same([0xf0, 0x43, 0x73, 0x12], [...raw.slice(0, 4)])) return false;
  const at = (i) => raw.slice(i, i + 6).reduce((v, x) => v * 16 + x, 0), from = at(6), loose = SPECS[name].first?.[0] === start ? 0xf0 : 0;
  return at(14) === end && (from & ~loose) === (start & ~loose) && raw.length === 21 + 2 * (end - from + 1);
};
export const answer = (name, [start, end], at) => { const o = [0xf0, 0x43, 0x73, 0x12, ...bytes8(start), ...bytes8(end)]; if (name === 'PSR-280') o[4] = o[12] = 2; for (let a = start; a <= end; a++) o.push(at(a) >> 4, at(a) & 15); return [...o, 0xf7]; };
const question = (api, name, r) => api.request(ask(name, r), (raw) => isAnswer(name, raw, r), (raw) => Uint8Array.from({ length: (raw.length - 21) / 2 }, (_, i) => (raw[20 + 2 * i] << 4) | raw[21 + 2 * i]));
const read = async (api, name, r) => { if (SPECS[name].first) await question(api, name, SPECS[name].first); const d = await question(api, name, r); return (a) => d[a - r[0]]; };

// ------------------------------------------------------------------ what the bytes mean
// Levels are kept as an attenuation: 94 steps for volumes, 64 for the sends. The lists give the step of each value 0 to 127.
const steps = (text) => text.split(' ').flatMap((t) => { const [v, n] = t.split('*'); return Array(Number(n ?? 1)).fill(Number(v)); });
const VOLUME = steps('255 224 192 174 160 150 141 134 128 123 118 113 109 106 102 99 96 93 91 88 86 83 81 79 77 75 74 72 70 68 67 65 64 62 61 60 58 57 56 55 54 52 51 50 49 48 47 46 45 44 43 42 41*2 40 39 38 37 36*2 35 34 33*2 32 31 30*2 29 28*2 27 26*2 25 24*2 23*2 22 21*2 20*2 19*2 18*2 17*2 16 15*2 14*2 13*3 12*2 11*2 10*2 9*2 8*3 7*2 6*2 5*3 4*2 3*3 2*3 1*2 0*2');
const SEND = steps('255 112 96 87 80 75 71 67 64 61 59 57 55 53 51 49 48 47 45 44 43 42 41 40 39 38 37 36 35 34 33*2 32 31*2 30 29*2 28 27*2 26*2 25*2 24*2 23*2 22*2 21*2 20*2 19*3 18*2 17*3 16*3 15*2 14*3 13*4 12*3 11*3 10*4 9*3 8*4 7*4 6*5 5*4 4*5 3*5 2*5 1*5 0*3');
const EFFECT_AT = { // the effect types in the order of the editor's lists
  reverb: [1, [0, 1, 2, 4, 5, 7, 8, 10, 11, 3, 6, 9]], chorus: [3, [0, 4, 2, 6, 7, 1, 3, 5]],
  dsp: [5, [0, 1, 2, 4, 5, 7, 8, 10, 11, 17, 18, 19, 20, 25, 23, 27, 28, 30, 40, 32, 37, 34, 38, 39, 36, 51, 13, 14, 15, 16, 21, 44, 45, 42, 43, 47, 48, 46, 49, 3, 6, 9, 12, 22, 24, 26, 29, 31, 33, 35, 41, 50]],
};
const PART = { reverb: 0x48, chorus: 0x68, dsp: 0x88, dry: 0xa8, volume: 0xe8, expression: 0x108, pan: 0x129, bend: 0x149, coarse: 0x169, fine: 0x18a, resonance: 0x1ec, brightness: 0x20c, release: 0x24c, attack: 0x26c };
const TUNING = 0x1ca, /** 2 bytes, 1.28 for a cent */ tuneStep = (v) => Math.trunc((v - 128) * 1.28), MASTER = 0x128, i16 = (h, l) => ((h << 24) >> 16) | l;
/** What the unit keeps for the value v of a level, and the other way: several values make one step, of which `shown` or the first value `def` comes back. */
const level = (table) => ({ to: (v) => [table[v]], from: ([b], shown, def) => (table[shown] === b ? shown : table[def] === b ? def : table.indexOf(b)) });
const plain = { to: (v) => [v], from: ([b]) => b }, around = (f) => ({ to: (v) => [f(v) & 255], from: ([b], shown, def) => (((f(shown) ^ b) & 255) === 0 ? shown : ((f(def) ^ b) & 255) === 0 ? def : Array.from({ length: 128 }, (_, v) => v).findIndex((v) => ((f(v) ^ b) & 255) === 0)) });
const wide = (k) => ({ bytes: 2, to: (v) => { const x = k * (v - 64); return [(x >> 8) & 255, x & 255]; }, from: ([h, l]) => i16(h, l) / k + 64 });
const KIND = { volume: level(VOLUME), expression: level(VOLUME), reverb: level(SEND), chorus: level(SEND), dsp: level(SEND), dry: level(SEND), pan: plain, bend: plain, coarse: around((v) => v - 64), fine: wide(2), resonance: around((v) => Math.floor((v - 64) / 2)), brightness: wide(16), release: around((v) => v - 64), attack: around((v) => v - 64) };

/** The codec of one unit. numbers: the program's number for each voice of the list (base 36), list: [[value, name]...], effectRows: the rows of the page Effects. */
export function memory(name, numbers, list, effectRows) {
  const spec = SPECS[name], of = new Map(numbers.split(' ').map((t, i) => [Number.parseInt(t, 36), list[i][0]])), number = new Map([...of].map(([n, v]) => [v, n]));
  const effects = {
    from: (at, key, shown) => {
      if (EFFECT_AT[key]) return effectRows.find((r) => r.key === key).options[EFFECT_AT[key][1].indexOf(at(spec.parts + EFFECT_AT[key][0]))]?.[0] ?? null;
      if (key === 'tuning') { const x = i16(at(spec.parts + TUNING), at(spec.parts + TUNING + 1)); return Array.from({ length: 201 }, (_, i) => 28 + i).find((v) => tuneStep(v) === x) ?? null; }
      return KIND.volume.from([at(spec.parts + MASTER)], shown, 127);
    },
    put: (set, key, v) => { if (EFFECT_AT[key]) set(spec.parts + EFFECT_AT[key][0], EFFECT_AT[key][1][effectRows.find((r) => r.key === key).options.findIndex(([x]) => x === v)]); else if (key === 'tuning') { set(spec.parts + TUNING, (tuneStep(v) >> 8) & 255); set(spec.parts + TUNING + 1, tuneStep(v) & 255); } else set(spec.parts + MASTER, VOLUME[v]); },
  };
  const channels = {
    from: (at, r, shown) => { const k = r.key.replace(/\d+$/, ''); if (k === 'voice') return of.get((at(spec.voices + 2 * r.c) << 8) | at(spec.voices + 2 * r.c + 1)) ?? null; const t = KIND[k], a = spec.parts + PART[k] + r.c * (t.bytes ?? 1); return t.from([at(a), t.bytes ? at(a + 1) : 0], shown, r.start); },
    put: (set, r, v) => { const k = r.key.replace(/\d+$/, ''); if (k === 'voice') { const n = number.get(v) ?? 0xffff, a = spec.voices + 2 * r.c; set(a, n >> 8); set(a + 1, n & 255); return; } const t = KIND[k]; t.to(v).forEach((b, i) => set(spec.parts + PART[k] + r.c * (t.bytes ?? 1) + i, b)); },
  };
  /** Reads a page: rows with their value from(at, row, value shown now). A value outside a row's range or list stays "?". */
  const fetchRows = (rows, from) => async (api) => {
    const at = await read(api, name, spec.settings), old = api.data, params = new Map(api.obj.params.map((p) => [p.key, p])), d = api.obj.init();
    for (const r of rows) { const p = params.get(r.key), v = from(at, r, p.get(old)); if (v === null || v === UNKNOWN || (r.options ? !r.options.some(([x]) => x === v) : !(v >= p.min && v <= p.max))) continue; d[p.offset] = 1; p.set(d, v); }
    return d;
  };
  return { spec, effects, channels, fetchEffects: fetchRows(effectRows, (at, r, shown) => effects.from(at, r.key, shown)), fetchChannels: (rows) => fetchRows(rows, channels.from) };
}

// ------------------------------------------------------------------ PSR-350: the page Panel
export const GATE_ON = 0x7f, NOT_READ = 0xff, NO_CHORD = 0x22, AT = { gate: 0, style: 1, section: 2, volume: 3, mute: 4, acmp: 5, root: 6, type: 7, bass: 8, size: 9 };
// The first 35 names are Yamaha's standard list, the others say their notes. The notes of all are in the program at 6359EH.
const CHORDS = 'Maj Maj6 Maj7 Maj7(#11) Maj(9) Maj7(9) Maj6(9) aug min min6 min7 min7b5 min(9) min7(9) min7(11) minMaj7 minMaj7(9) dim dim7 7th 7sus4 7b5 7(9) 7(#11) 7(13) 7(b9) 7(b13) 7(#9) Maj7aug 7aug 1+8 1+5 sus4 1+2+5 cancel Maj7b5 Majb5 minMaj7b5 1+b2+b3 1+b2+b5 1+b2+5 1+b2+b7 1+2+3'.split(' '), NOTES = 'C C# D Eb E F F# G Ab A Bb B'.split(' ');
/** r, t: root and type; b: the bass note. A root above 0FH would go to the style engine as a raw command; 31H, 0 is the only one used: the accompaniment on (last byte but one 7FH) or off (0). */
const chord = (r, t, b) => [0xf0, 0x43, 0x7e, 2, r, t, b, 0x7f, 0xf7], isChord = (raw) => raw[2] === 0x7e && raw[3] === 2 && raw.length === 9 && raw[7] === 0x7f && ((raw[4] < 12 && raw[5] < CHORDS.length && raw[6] < 12) || (raw[4] === 0x31 && raw[5] === 0 && (raw[6] === 0 || raw[6] === 0x7f)));
/** What the unit then keeps, 4211FCH to 421204H: root, type, bass, ..., the accompaniment. */
export const applyChord = (u, raw) => { if (raw[4] === 0x31) { u.acmp = raw[6]; if (!raw[6]) u.chord = [0, NO_CHORD, 0]; } else if (u.acmp) u.chord = [...raw.slice(4, 7)]; };
export const DANGER = 'Hold all four keys. Without the C#3 the unit starts its test program, which has a "Factory" item: switch it off at once and press nothing.';
const SAVE_FIRST = 'First save your songs and registrations on a disk with SAVE on the unit.', KEYS = 'Then hold C#2, F2, G#2 and C#3, and switch the unit on (C3 is the middle C).';
/** [value sent, name on the unit, the section that is then current in its memory] */
const SECTIONS = [[0, 'INTRO', 8], [8, 'MAIN A', 0], [9, 'MAIN B', 5], [0x18, 'FILL A~B', 2], [0x19, 'FILL B~A', 6], [0x20, 'ENDING', 9]];
const own = (...b) => [0xf0, 0x43, 0x73, 1, 0x11, ...b, 0xf7];
export const isPanel = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x43 && raw.at(-1) === 0xf7 && (isChord(raw) || (raw[2] === 0x73 && raw[3] === 0x57 && raw.length === 10 && raw[8] < 106) || (raw[2] === 0x7e && raw[3] === 0 && raw.length === 7 && SECTIONS.some(([v]) => v === raw[4]))
  || (raw[2] === 0x73 && raw[3] === 1 && raw[4] === 0x11 && raw.length === 9 && ((raw[5] < 16 && raw[6] === 0x19) || (raw[5] >= 8 && raw[5] < 16 && raw[6] === 0x61))));
export function panelObject(styles) {
  const name = 'PSR-350', list = styles.split('|').map((t, i) => [i, `${i + 1} ${t}`]), off = (d) => d[AT.gate] !== GATE_ON, hide = (d) => (off(d) ? { hidden: true } : {}), quiet = (d) => (off(d) || !d[AT.acmp] ? { hidden: true } : {});
  const sendChord = (_v, _c, d) => { if (!d || off(d) || !d[AT.acmp]) return []; const r = d[AT.root], b = d[AT.bass]; return r > 11 ? chord(0, NO_CHORD, 0) : chord(r, d[AT.type], b > 11 ? r : b); };
  const p = (key, label, group, send, o) => ({ key, label, group, offset: AT[key], min: 0, max: 127, dynamic: hide, send: (v, c, d) => (d && off(d) ? [] : send(v)), ...o });
  const params = [
    { key: 'gate', label: 'Style messages', group: 'Switch-on setting', offset: AT.gate, readOnly: true, control: 'list', options: [[NOT_READ, 'Not read'], [GATE_ON, 'Available'], [0, 'Not available']] },
    p('style', 'Style', 'Style', (v) => [0xf0, 0x43, 0x73, 0x57, 0, 0, 0, 0, v, 0xf7], { options: list, control: 'list' }),
    p('section', 'Section', 'Style', (v) => [0xf0, 0x43, 0x7e, 0, v, 0x7f, 0xf7], { options: SECTIONS.map(([v, t]) => [v, t]), control: 'list', help: 'The unit goes on to a MAIN section by itself after an INTRO or a FILL.' }),
    p('volume', 'Accompaniment Volume', 'Style', (v) => own(0, 0x19, v), {}),
    p('acmp', 'Accompaniment', 'Chord', null, { options: [[0, 'Off'], [0x7f, 'On']], control: 'switch', help: 'Off: only the rhythm plays. The light on the unit does not change.', send: (v, _c, d) => { if (d && off(d)) return []; if (d && !v) { d[AT.root] = NOTES.length; d[AT.type] = 0; d[AT.bass] = NOTES.length; } return chord(0x31, 0, v ? 0x7f : 0); } }),
    p('root', 'Chord Root', 'Chord', null, { options: [...NOTES.map((t, i) => [i, t]), [NOTES.length, 'None']], dynamic: quiet, send: sendChord, help: 'A chord on the keys and STOP on the unit replace it.' }),
    p('type', 'Chord Type', 'Chord', null, { options: CHORDS.map((t, i) => [i, t]).filter(([i]) => i !== NO_CHORD), dynamic: quiet, send: sendChord }),
    p('bass', 'Chord Bass', 'Chord', null, { options: [[NOTES.length, 'As the root'], ...NOTES.map((t, i) => [i, t])], dynamic: quiet, send: sendChord }),
    ...Array.from({ length: 8 }, (_, i) => ({ ...p(`part${i}`, `Channel ${i + 9}`, 'Accompaniment parts', (v) => own(8 + i, 0x61, v ? 0 : 1), { options: [[0, 'Off'], [1, 'On']], control: 'switch' }), offset: AT.mute, get: (d) => (d[AT.mute] >> i) & 1, set: (d, v) => { d[AT.mute] = (d[AT.mute] & ~(1 << i)) | (v ? 1 << i : 0); } })),
  ];
  const status = (d) => (d[AT.gate] === GATE_ON ? 'The unit takes the messages of this page until it is switched off.' : `${d[AT.gate] === NOT_READ ? 'Use Get to read the unit.' : 'Not available: the unit ignores the messages of this page.'} ${SAVE_FIRST} ${KEYS} ${DANGER}`);
  return {
    key: 'panel', page: 'Panel', icon: '▦', label: 'Panel', size: AT.size, cols: 3, params, mainlib: false, generator: false, name: () => '',
    init: () => { const d = new Uint8Array(AT.size); d[AT.gate] = NOT_READ; d[AT.section] = 9; d[AT.volume] = 100; d[AT.mute] = 0xff; d[AT.root] = d[AT.bass] = NOTES.length; return d; },
    note: 'The style and its accompaniment. START and STOP stay on the unit.',
    groupInfo: { 'Switch-on setting': { note: status } },
    fetch: async (api) => {
      const [gate, state, volume, chords] = SPECS[name].panel, d = api.obj.init(); d[AT.gate] = (await read(api, name, gate))(gate[0]) === GATE_ON ? GATE_ON : 0; if (off(d)) return d;
      const at = await read(api, name, state); d[AT.mute] = at(0x421046); d[AT.style] = Math.min(105, at(0x421055)); d[AT.section] = SECTIONS.find(([, , n]) => n === at(0x421051))?.[0] ?? 9; d[AT.volume] = Math.min(127, (await read(api, name, volume))(volume[0]));
      const c = await read(api, name, chords), [r, t, b] = [0, 1, 2].map((i) => c(chords[0] + i)); d[AT.acmp] = c(chords[1]) ? 0x7f : 0; if (d[AT.acmp] && r < 12 && t < CHORDS.length && t !== NO_CHORD) { d[AT.root] = r; d[AT.type] = t; if (b < 12 && b !== r) d[AT.bass] = b; }
      return d;
    },
  };
}
export const panelSetup = [
  { name: 'Style messages', value: 'available', where: 'Hold all four keys C#2, F2, G#2 and C#3, and switch the unit on', need: 'the page Panel.', more: 'C3 is the middle C. The next switch-on without these keys turns the messages off again.' },
  { name: 'Test program', value: 'not started', where: 'Without the C#3 it starts, with a "Factory" item: switch it off at once, press nothing', need: 'keeping your data. First save songs and registrations on a disk (SAVE).' },
];
export const describePanel = (raw, styles) => (!isPanel(raw) ? null : isChord(raw) ? (raw[4] === 0x31 ? `PSR-350 Accompaniment: ${raw[6] ? 'on' : 'off'}` : raw[5] === NO_CHORD ? 'PSR-350 Chord: none' : `PSR-350 Chord: ${NOTES[raw[4]]} ${CHORDS[raw[5]]}${raw[6] === raw[4] ? '' : ` / ${NOTES[raw[6]]}`}`) : raw[3] === 0x57 ? `PSR-350 Style: ${raw[8] + 1} ${styles.split('|')[raw[8]]}` : raw[2] === 0x7e ? `PSR-350 Section: ${SECTIONS.find(([v]) => v === raw[4])[1]}` : raw[6] === 0x19 ? `PSR-350 Accompaniment Volume: ${raw[7]}` : `PSR-350 accompaniment, channel ${raw[5] + 1}: ${raw[7] ? 'off' : 'on'}`);
export const _test = { VOLUME, SEND, EFFECT_AT, KIND, PART, SECTIONS, CHORDS, chord };
