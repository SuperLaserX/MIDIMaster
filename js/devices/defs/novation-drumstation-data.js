// Novation Drum Station (1996, program V1.2): the 27 sounds of a program, the settings of the unit and the messages. Everything comes from the unit's
// program and was checked by running it (tools/bassstation/check-drum.mjs). docs/devices/novation-drumstation.md.
export const upTo = (n) => Array.from({ length: n }, (_, i) => i), two = (n) => String(n).padStart(2, '0');
// A program is 140 bytes in a message and in this editor, 136 in the memory: there the last 12 are packed (pack, unpack).
export const PROGRAM = 140, RECORD = 136, FACTORY = 25, USER = 15, COUNT = 40, MEMORY = 0x800, SETTINGS = 0x7fb, CURRENT = 0x7fd;

// ------------------------------------------------------------------ the sounds, in the unit's own order (the assign banks count so)
// at: the first byte. Its bytes in order: the settings of `has`, front cut, output. cc: of the settings, then front cut, output, distortion.
const S = (kit, code, name, at, has, cc) => ({ kit, code, name, at, has: has.split(' '), cc });
export const SOUNDS = [
  S(909, 'BD', 'Bass Drum', 0x00, 'tune level attack decay', { tune: 76, attack: 77, decay: 78, cut: 105, out: 106, dist: 107 }),
  S(909, 'SD', 'Snare Drum', 0x0a, 'tune level tone snappy', { tune: 79, tone: 80, snappy: 81, cut: 108, out: 109, dist: 110 }),
  S(909, 'LT', 'Low Tom', 0x14, 'tune level decay', { tune: 85, decay: 86, cut: 82, out: 83, dist: 84 }),
  S(909, 'MT', 'Mid Tom', 0x19, 'tune level decay', { tune: 90, decay: 91, cut: 87, out: 88, dist: 89 }),
  S(909, 'HT', 'High Tom', 0x23, 'tune level decay', { tune: 95, decay: 96, cut: 92, out: 93, dist: 94 }),
  S(909, 'RS', 'Rim Shot', 0x06, 'tune level', { tune: 98, out: 97 }),
  S(909, 'CP', 'Hand Clap', 0x10, 'tune level', { tune: 100, out: 99 }),
  S(909, 'CH', 'Closed Hi-Hat', 0x1e, 'tune level decay', { tune: 102, decay: 103, out: 111, dist: 101 }),
  S(909, 'OH', 'Open Hi-Hat', 0x32, 'tune level decay', { tune: 104, decay: 113, out: 112 }),
  S(909, 'CC', 'Crash Cymbal', 0x28, 'tune level decay', { tune: 115, decay: 116, out: 114 }),
  S(909, 'RC', 'Ride Cymbal', 0x2d, 'tune level decay', { tune: 118, decay: 119, out: 117 }),
  S(808, 'BD', 'Bass Drum', 0x37, 'tune level tone decay', { tune: 23, tone: 24, decay: 25, cut: 20, out: 21, dist: 22 }),
  S(808, 'SD', 'Snare Drum', 0x45, 'tune level tone snappy', { tune: 29, tone: 30, snappy: 31, cut: 26, out: 27, dist: 28 }),
  S(808, 'LT', 'Low Tom', 0x50, 'tune level decay', { tune: 35, decay: 36, cut: 32, out: 33, dist: 34 }),
  S(808, 'MT', 'Mid Tom', 0x5a, 'tune level decay', { tune: 40, decay: 41, cut: 37, out: 38, dist: 39 }),
  S(808, 'HT', 'High Tom', 0x64, 'tune level decay', { tune: 45, decay: 46, cut: 42, out: 43, dist: 44 }),
  S(808, 'RS', 'Rim Shot', 0x3d, 'tune level', { tune: 48, out: 47 }),
  S(808, 'CP', 'Hand Clap', 0x41, 'tune level', { tune: 50, out: 49 }),
  S(808, 'CB', 'Cowbell', 0x69, 'tune level', { tune: 53, out: 51, dist: 52 }),
  S(808, 'CH', 'Closed Hi-Hat', 0x4b, 'tune level decay', { tune: 55, decay: 56, out: 54 }),
  S(808, 'OH', 'Open Hi-Hat', 0x55, 'tune level decay', { tune: 58, decay: 59, out: 57 }),
  S(808, 'CC', 'Crash Cymbal', 0x5f, 'level tone decay', { tone: 61, decay: 62, out: 60 }),
  S(808, 'C1', 'Low Conga', 0x75, 'tune level', { tune: 65, out: 63, dist: 64 }),
  S(808, 'C2', 'Mid Conga', 0x71, 'tune level', { tune: 68, out: 66, dist: 67 }),
  S(808, 'C3', 'High Conga', 0x6d, 'tune level', { tune: 71, out: 69, dist: 70 }),
  S(808, 'MA', 'Maracas', 0x79, 'tune level', { tune: 73, out: 72 }),
  S(808, 'CL', 'Claves', 0x7d, 'tune level', { tune: 75, out: 74 }),
].map((s, i) => ({ ...s, index: i, id: `${s.kit}${s.code}`, label: `${s.kit} ${s.name}` }));
export const BANKS = 0x81, KIT = 0x8b; // four assign banks; which kit has the General MIDI notes

// ------------------------------------------------------------------ notes: the sound of each MIDI note, for both settings of the General MIDI kit
const A = [0, 5, 1, 6, 2, 3, 7, 4, 9, 10, 8], B = [11, 16, 12, 17, 13, 14, 19, 15, 21, null, 20];
const TOP = [[56, 18], [62, 24], [63, 23], [64, 22], [70, 25], [75, 26]];
const notesOf = (low, high) => new Map([...low.map((s, i) => [24 + i, s]), ...high.map((s, i) => [36 + i, s]), ...TOP].filter(([, s]) => s !== null));
export const NOTES = [
  notesOf(A, [11, 16, 12, 17, 12, 13, 19, 13, 19, 14, 20, 14, 15, 21, 15, 10]), // the TR-808 from C2 (36)
  notesOf(B, [0, 5, 1, 6, 1, 2, 7, 2, 7, 3, 8, 3, 4, 9, 4, 10]),                // the TR-909 from C2 (36)
];
/** The notes of a sound, the lowest first. */
export const notesFor = (d, i) => [...NOTES[d[KIT] & 1]].filter(([, s]) => s === i).map(([n]) => n);
/** The note to play a sound with: the one of the General MIDI map when it has one. */
export const mainNote = (d, i) => { const n = notesFor(d, i); return n.find((x) => x >= 36) ?? n[0]; };
/** The first note of each assign bank: 12 notes, one semitone apart. */
export const BANK_NOTES = [12, 84, 96, 108];

// ------------------------------------------------------------------ program
export const OUTPUTS = ['Left 4', 'Left 3', 'Left 2', 'Left 1', 'Centre', 'Right 1', 'Right 2', 'Right 3', 'Right 4', ...upTo(6).map((i) => `Individual ${i + 1}`)], STEREO = 9;
const WORDS = { tune: 'Tune', level: 'Level', tone: 'Tone', attack: 'Attack', decay: 'Decay', snappy: 'Snappy' };
export const cutAt = (s) => s.at + s.has.length, outAt = (s) => cutAt(s) + 1;
const low = (offset) => ({ offset, size: 1, get: (d) => d[offset] & 127, set: (d, v) => { d[offset] = (d[offset] & 128) | (v & 127); } });
const top = (offset) => ({ offset, size: 1, min: 0, options: [[0, 'Off'], [1, 'On']], control: 'switch', get: (d) => d[offset] >> 7, set: (d, v) => { d[offset] = (d[offset] & 127) | (v ? 128 : 0); } });
export const PARAMS = [
  ...SOUNDS.flatMap((s) => {
    const base = { section: `k${s.kit}`, group: s.name }, key = (k) => `${s.id}.${k}`, vary = s.has.filter((k) => k !== 'level');
    return [
      ...s.has.map((k, i) => ({ ...base, key: key(k), label: WORDS[k], min: 0, max: 127, ...low(s.at + i), cc: s.cc[k], ...(k === 'level' ? {} : { format: (v, d) => (d && d[s.at + i] & 128 ? 'Velocity' : String(v)) }), ...(s.id === '808SD' && k === 'snappy' ? { help: 'Velocities above 64 add up to 37 to it.' } : {}) })),
      { ...base, key: key('cut'), label: 'Front cut', min: 0, max: 99, ...low(cutAt(s)), cc: s.cc.cut, format: (v) => (v ? `${v} ms` : 'Off'), help: 'Leaves out the start of the sound.' },
      { ...base, key: key('dist'), label: 'Distortion', min: 0, max: 15, offset: outAt(s), size: 1, cc: s.cc.dist, format: (v) => (v ? String(v) : 'Off'), get: (d) => d[outAt(s)] >> 4, set: (d, v) => { d[outAt(s)] = (d[outAt(s)] & 15) | ((v & 15) << 4); } },
      { ...base, key: key('out'), label: 'Output', offset: outAt(s), size: 1, min: 0, options: OUTPUTS.map((t, i) => [i, t]), cc: s.cc.out, help: 'A place in the stereo output, or one of the individual outputs.', get: (d) => d[outAt(s)] & 15, set: (d, v) => { d[outAt(s)] = (d[outAt(s)] & 0xf0) | (v & 15); } },
      { ...base, key: key('off'), label: 'Note off', ...top(cutAt(s)), help: 'The end of the note stops the sound.' },
      { ...base, key: key('levelV'), label: 'Velocity: level', ...top(s.at + s.has.indexOf('level')), help: 'Off: every note plays at full loudness, as with velocity 127.' },
      ...vary.map((k) => ({ ...base, key: key(`${k}V`), label: `Velocity: ${WORDS[k].toLowerCase()}`, ...top(s.at + s.has.indexOf(k)), help: `The velocity of the note is the ${WORDS[k].toLowerCase()}; the knob then does nothing.` })),
    ];
  }),
  { section: 'notes', group: 'General MIDI kit', key: 'gm', label: 'Kit from note 36 (C2)', offset: KIT, size: 1, min: 0, control: 'select', options: [[0, 'TR-808'], [1, 'TR-909']], get: (d) => d[KIT] & 1, set: (d, v) => { d[KIT] = v & 1; }, help: 'The other kit is then on notes 24 to 34. Cowbell, congas, maracas and claves keep their notes.' },
  ...upTo(4).map((i) => ({ section: 'notes', group: 'Assign banks', key: `bank${i}`, label: `Bank ${'ABCD'[i]} (notes ${BANK_NOTES[i]}-${BANK_NOTES[i] + 11})`, offset: BANKS + i, size: 1, min: 0, options: SOUNDS.map((s) => [s.index, s.label]) })),
];
const byKey = new Map(PARAMS.map((p) => [p.key, p]));
export const paramOf = (key) => byKey.get(key) ?? null;
export const setIn = (d, key, v) => { const p = byKey.get(key); if (p.set) p.set(d, v); else d[p.offset] = v; };
export const getIn = (d, key) => { const p = byKey.get(key); return p.get ? p.get(d) : d[p.offset]; };
/** The start program, ours: every knob in the middle, all levels up, velocity to level. */
export function initProgram() {
  const d = new Uint8Array(PROGRAM);
  for (const s of SOUNDS) { s.has.forEach((k, i) => { d[s.at + i] = k === 'level' ? 0x80 | 110 : 64; }); d[outAt(s)] = 4; }
  upTo(4).forEach((i) => { d[BANKS + i] = [11, 0, 13, 18][i]; }); d[KIT] = 1; return d;
}
/** Only what the unit has a meaning for. */
export function usable(d) {
  const o = Uint8Array.from({ length: PROGRAM }, (_, i) => d[i] ?? 0);
  for (const s of SOUNDS) { const c = cutAt(s), e = outAt(s); o[c] = (o[c] & 128) | Math.min(99, o[c] & 127); if ((o[e] & 15) > 14) o[e] = (o[e] & 0xf0) | 14; }
  upTo(10).forEach((i) => { o[BANKS + i] = Math.min(i < 4 ? 26 : 31, o[BANKS + i]); }); o[KIT] &= 1; return o;
}
/** 140 bytes of a message to the 136 of the memory: eleven numbers of five bits and the kit in the last seven. */
export function pack(d) {
  const o = Uint8Array.from(d.subarray(0, RECORD)); o.fill(0, BANKS);
  upTo(11).forEach((i) => upTo(5).forEach((b) => { if ((d[BANKS + i] >> b) & 1) { const at = i * 5 + b; o[BANKS + (at >> 3)] |= 1 << (at & 7); } }));
  return o;
}
export function unpack(r) {
  const o = new Uint8Array(PROGRAM); o.set(r.subarray(0, BANKS));
  upTo(10).forEach((i) => upTo(5).forEach((b) => { const at = i * 5 + b; if ((r[BANKS + (at >> 3)] >> (at & 7)) & 1) o[BANKS + i] |= 1 << b; }));
  o[KIT] = (r[RECORD - 1] >> 2) & 1; return o; // of the last number the unit reads one bit
}
/** Bytes 85 to 8A: kept as they are, no part of the unit's program reads them. */
export const SPARE = [0x85, 0x86, 0x87, 0x88, 0x89, 0x8a];

// ------------------------------------------------------------------ controllers
const CC = new Map(PARAMS.filter((p) => p.cc).map((p) => [p.cc, p]));
/** A program after a controller of the unit's own list; null when it sets nothing. */
export function control(d, cc, v) {
  const p = CC.get(cc); if (!p) return null; const kind = p.key.split('.')[1], o = Uint8Array.from(d);
  if (kind === 'out') { if (p.get(d) >= STEREO) return null; p.set(o, (v >> 4) + ((v >> 3) & 1)); } else p.set(o, kind === 'cut' ? Math.min(99, v) : kind === 'dist' ? v >> 3 : v);
  return o;
}
/** The controller [cc, value] that sets `p` to its value in `d`; null when there is none. */
export function toCC(p, d) {
  if (!p.cc) return null; const kind = p.key.split('.')[1], v = p.get(d);
  if (kind === 'out') return v < STEREO ? [p.cc, Math.min(127, v * 16)] : null;
  return [p.cc, kind === 'dist' ? v * 8 : v];
}
/** A sound of the program uses an individual output. */
export const individual = (d) => SOUNDS.some((s) => (d[outAt(s)] & 15) >= STEREO);

// ------------------------------------------------------------------ settings of the unit (from 7FB on)
/** The factory programs as the manual lists them. */
export const FACTORY_NAMES = ['Classic TR909 V1', 'FX TR909/TR808', 'Garage 909/808', 'Classic TR909 V2', 'Hardcore TR909', 'Rave/Jungle TR808', 'Classic TR808 V1', 'Tune Me Up', 'Cut TR909', 'Dynamic TR909', 'Cut TR808', 'Grunge TR909', 'Dynamic TR808', 'Grunge TR808', 'Classic TR909 V3', 'Power TR909', 'Power TR808', 'A Bit Off TR909', 'A Bit Off TR808', 'Velo TR909', 'VeloDis TR909', 'VeloTom TR909', 'VeloTom TR808', 'Classic TR909 Ind.', 'Classic TR808 Ind.'];
const channel = (key, label, offset, help) => ({ group: 'MIDI', key, label, offset, size: 1, min: 1, options: upTo(16).map((i) => [i + 1, String(i + 1)]), help });
export const SETTINGS_SIZE = 4, initSettings = () => Uint8Array.from([10, 32, 25, 10]);
export const SETTING_PARAMS = [
  channel('rx', 'Receive channel', 3, 'After a change here, select the same channel on the Connect page.'), channel('tx', 'Transmit channel', 0),
  { group: 'Auto-trigger', key: 'pace', label: 'Length of a step', offset: 1, size: 1, min: 2, max: 255, help: 'For the AUDITION button. A larger number is slower.' },
  { group: 'At power on', key: 'program', label: 'Program', offset: 2, size: 1, min: 0, options: upTo(COUNT).map((i) => [i, i < FACTORY ? `${two(i)} ${FACTORY_NAMES[i]}` : `${two(i)} User`]), help: 'The program that was selected last.' },
];

// ------------------------------------------------------------------ messages
const HEAD = [0xf0, 0, 0x20, 0x29, 2, 1], halves = (b) => [...b].flatMap((x) => [x >> 4, x & 15]);
const message = (type, bytes) => Uint8Array.from([...HEAD, type, ...halves(bytes), 0xf7]);
export const single = (d) => message(0x22, usable(d));
/** The memory from its start: the user programs 25, 26, ... or all of it. */
export const memory = (bytes) => message(0x11, bytes);
/** {kind: 'program' | 'memory', bytes, odd, whole}; null for everything else. */
export function parse(raw) {
  if (!raw || raw.length < 8 || raw.at(-1) !== 0xf7 || HEAD.some((x, i) => raw[i] !== x)) return null;
  const kind = { 0x22: 'program', 0x11: 'memory' }[raw[6]]; if (!kind) return null;
  const n = raw.length - 8, bytes = Uint8Array.from({ length: n >> 1 }, (_, i) => ((raw[7 + 2 * i] & 15) << 4) | (raw[8 + 2 * i] & 15));
  return { kind, bytes, odd: n % 2 === 1, whole: n === 2 * (kind === 'program' ? PROGRAM : MEMORY) };
}
/** The user programs in a memory, from 25 on. */
export const programsOf = (bytes) => upTo(Math.min(USER, Math.floor(bytes.length / RECORD))).map((i) => ({ slot: FACTORY + i, bytes: unpack(bytes.subarray(i * RECORD, (i + 1) * RECORD)) }));
