// E-mu Proteus 2000 family (OS 2.26): the parameters of a preset, of the setup (master, MIDI, effects, 32 or 16 channels, beats),
// the program map, the user tunings and the arpeggiator patterns, by the numbers the unit's own SysEx gives them. Ranges and texts
// are those the OS takes and shows (tools/emu/p2k, docs/devices/emu-proteus2000.md).
// M.cs: the Command Stations (OS 2.00): four more controllers, another dump of the setup with more in it, and a sequencer
// (docs/devices/emu-commandstation.md). Their preset is kept as the family's with the four behind it, so presets go between them.
// M.a2k: the Audity 2000 (OS 2.01): no beats, riffs or post-delay, 16 multisetups, fewer cords (docs/devices/emu-audity2000.md). Its
// preset is kept as the family's too; its dump has no word for the post-delay.
// M.kb: the keyboards (PK-6, MK-6, XK-6, Halo), from E-mu's "Proteus Family SysEx 2.2" only (docs/devices/emu-p2kkeyboards.md): the
// Command Stations' preset, no sequencer, and a setup kept by its numbers, whatever dump the unit has.
// A preset's bytes are those of its dump: 16 characters, then the values as words of 14 bits, low seven bits first.
import * as FW from './emu-p2k-fw.js';

export const OFF = -1, NAME_LENGTH = 16, LAYERS = 4, CORDS = 24, PRESET_CORDS = 12;
export const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
/** Key names as the unit writes them: 60 is C3. */
export const keyName = (n) => `${NOTES[n % 12]}${Math.floor(n / 12) - 2}`;
export const KEYS = Array.from({ length: 128 }, (_, n) => [n, keyName(n)]);
const seq = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i), digits = (n, w) => String(n).padStart(w, '0');

export const wordAt = (d, o) => { const v = (d[o] & 127) | ((d[o + 1] & 127) << 7); return v > 8191 ? v - 16384 : v; };
export const setWordAt = (d, o, v) => { d[o] = v & 127; d[o + 1] = (v >> 7) & 127; return d; };
const at = (offset) => ({ offset, size: 2, get: (d) => wordAt(d, offset), set: (d, v) => { setWordAt(d, offset, v); } });
/** Names from 0 on, or [value, name] pairs. */
const list = (names, from = 0) => ({ options: names.map((n, i) => (Array.isArray(n) ? n : [i + from, n])) });
const signed = (max, min = -max, unit = '') => ({ min, max, format: (v) => `${v > 0 ? '+' : ''}${v}${unit}` });
const upto = (max, unit = '') => ({ min: 0, max, ...(unit ? { format: (v) => `${v}${unit}` } : {}) });
const ONOFF = list(['off', 'on']), ABLE = list(['disabled', 'enabled']);
const DB = { min: -96, max: 10, format: (v) => `${v >= 0 ? '+' : ''}${v}dB` };
const PAN = { min: -64, max: 63, format: (v) => (v ? `${digits(Math.abs(v), 2)}${v < 0 ? 'L' : 'R'}` : '00') };
/** A time in the unit's 0-127, or a note value of the tempo (-25 to -1). */
const timed = (text, help) => ({ min: -25, max: 127, format: (v) => (v < 0 ? FW.STEPS[v + 25] : text(v)), help });
const KEY = { options: KEYS };

// ------------------------------------------------------------------ what the unit holds: its sound ROMs
/** { user: number of user presets, roms: [{ id, name, presets, instruments: [names] | count, arps: [names], riffs: [names] }], arp: true | false | undefined, delay } */
export const layoutOf = (M, ctx) => { const l = ctx?.settings?.p2k; return l?.roms && Array.isArray(l.roms) ? l : M.layout; };
/** Does the unit have the arpeggiators and beats? As its display said, else as the model is known. */
export const hasArp = (M, ctx) => layoutOf(M, ctx).arp ?? M.arp;
export const romName = (l, id) => (id ? l.roms.find((r) => r.id === id)?.name || `ROM ${id}` : 'User');
/** A number within a ROM and the ROM's ID as one value: a list picks both. */
export const REF = 16384;
export const ref = (rom, n) => rom * REF + n, refRom = (v) => Math.floor(v / REF), refNum = (v) => v % REF;
/** A preset's number as the unit shows it: 128 to a bank, the bank small behind it (300: 044 in bank 2). */
export const presetLabel = (n) => `${digits(n & 127, 3)}${'\u2070\u00b9\u00b2\u00b3\u2074\u2075\u2076\u2077'[n >> 7] ?? `/${n >> 7}`}`;
export const bankOf = (rom, n) => rom * 16 + (n >> 7);
export const bankParts = (b) => ({ rom: b >> 4, from: (b & 15) * 128 });
export const banksOf = (l) => [[0, l.user], ...l.roms.map((r) => [r.id, r.presets])].flatMap(([rom, n]) => seq(0, Math.ceil(n / 128) - 1).map((b) => [bankOf(rom, b * 128), `${romName(l, rom)} bank ${b}`]));
export const countOf = (l, b) => { const { rom, from } = bankParts(b); return Math.max(0, Math.min(128, (rom ? l.roms.find((r) => r.id === rom)?.presets ?? 0 : l.user) - from)); };
function presetChoices(l, ctx, off) {
  const names = ctx?.names?.preset, out = off ? [[OFF, 'off']] : [];
  for (const [rom, count] of [[0, l.user], ...l.roms.map((r) => [r.id, r.presets])]) {
    const w = romName(l, rom);
    for (let n = 0; n < count; n++) out.push([ref(rom, n), `${w} ${presetLabel(n)}${names?.get?.(`${bankOf(rom, n)}:${n & 127}`) ? ` ${String(names.get(`${bankOf(rom, n)}:${n & 127}`)).trim()}` : ''}`]);
  }
  return out;
}
const itemsOf = (r, kind) => (Array.isArray(r[kind]) ? r[kind] : []);
/** Instruments, riffs or arpeggiator patterns of the ROMs, as the unit named them. */
const romChoices = (l, kind, w) => l.roms.flatMap((r) => itemsOf(r, kind).map((name, n) => [ref(r.id, n), `${romName(l, r.id)} ${digits(n, w)} ${name}`]));
const patternChoices = (l, ctx) => [...seq(0, 99).map((n) => { const name = ctx?.names?.pattern?.get?.(`0:${n}`); return [ref(0, n), `User ${digits(n, 3)}${name ? ` ${String(name).trim()}` : ''}`]; }), ...romChoices(l, 'arps', 3)];
/**
 * Two words, a number and its ROM ID, as one list. offs: the value for "off" (the number is -1). A value the unit's ROMs do not
 * hold stays in the list.
 */
function refParam(M, numAt, romAt, choices, what) {
  const get = (d) => { const n = wordAt(d, numAt); return n < 0 ? OFF : ref(Math.max(0, wordAt(d, romAt)), n); };
  const set = (d, v) => { if (v < 0) setWordAt(d, numAt, OFF); else { setWordAt(d, numAt, refNum(v)); setWordAt(d, romAt, refRom(v)); } };
  const missing = (v, l) => [v, v < 0 ? 'none' : `${romName(l, refRom(v))} ${what === 'preset' ? presetLabel(refNum(v)) : digits(refNum(v), what === 'instrument' ? 4 : 3)} (${what} not in the unit)`];
  return {
    offset: numAt, size: 2, get, set, control: 'list', options: choices(M.layout, null), romAt,
    dynamic: (d, ctx) => { const l = layoutOf(M, ctx), o = choices(l, ctx), v = get(d); return { options: o.some(([x]) => x === v) ? o : [missing(v, l), ...o] }; },
  };
}
/** Hidden while test(data, ctx) says so; keeps a parameter's own dynamic part. */
const hide = (p, test) => { const own = p.dynamic; p.dynamic = (d, ctx) => { const o = own?.(d, ctx) ?? {}; return { ...o, hidden: !!o.hidden || !!test(d, ctx) }; }; return p; };

/** Low and high of a range as the unit keeps them: one pushes the other along, and the fades fit in between. */
function rangePair(low, high, posLow, posHigh, fades = []) {
  const fit = (d) => { for (const f of fades) setWordAt(d, f.offset, Math.min(wordAt(d, f.offset), wordAt(d, posHigh) - wordAt(d, posLow))); };
  low.after = (d, v) => { if (v > wordAt(d, posHigh)) setWordAt(d, posHigh, v); fit(d); };
  high.after = (d, v) => { if (v < wordAt(d, posLow)) setWordAt(d, posLow, v); fit(d); };
  for (const f of fades) { const top = f.max; f.dynamic = (d) => ({ max: Math.max(0, Math.min(top, wordAt(d, posHigh) - wordAt(d, posLow))) }); }
}

// ------------------------------------------------------------------ a preset
const COMMON = [[915, 52], [1025, 19], [1153, 16], [1281, 20]], LAYER = [[1409, 31], [1537, 3], [1665, 10], [1793, 42], [1921, 72]];
const total = (l) => l.reduce((a, [, n]) => a + n, 0);
export const COMMON_WORDS = total(COMMON), LAYER_WORDS = total(LAYER), PRESET_SIZE = NAME_LENGTH + 2 * (COMMON_WORDS + LAYERS * LAYER_WORDS);
const place = (blocks, num) => { let i = 0; for (const [from, n] of blocks) { if (num >= from && num < from + n) return i + num - from; i += n; } return -1; };
/** The controllers M-P of a Command Station: in its dump after number 966, here behind everything else. */
const CS_CTL = 967, CS_CTL_BYTES = 8, CS_CTL_AT = NAME_LENGTH + 2 * COMMON[0][1];
export const presetSize = (M) => PRESET_SIZE + (M?.cs || M?.kb ? CS_CTL_BYTES : 0);
/** Does a keyboard's preset have the four controllers M-P? Its own dump tells (layout.wire). */
const shortWire = (M, ctx) => !!M?.kb && (ctx ? layoutOf(M, ctx) : M.known?.() ?? M.layout).wire === PRESET_SIZE;
/** A preset as the unit sends it, and back; the other kind of unit's preset gets the four controllers (off) or loses them. */
export const presetOut = (d, M) => (shortWire(M) ? d.subarray(0, PRESET_SIZE) : M?.a2k ? Uint8Array.from([...d.subarray(0, presetAt(1043)), ...d.subarray(presetAt(1043) + 2)]) : d.length > PRESET_SIZE ? Uint8Array.from([...d.subarray(0, CS_CTL_AT), ...d.subarray(PRESET_SIZE), ...d.subarray(CS_CTL_AT, PRESET_SIZE)]) : d);
export const presetIn = (d) => (d.length === PRESET_SIZE - 2 ? Uint8Array.from([...d.subarray(0, presetAt(1043)), 0, 0, ...d.subarray(presetAt(1043))]) : d.length > PRESET_SIZE ? Uint8Array.from([...d.subarray(0, CS_CTL_AT), ...d.subarray(CS_CTL_AT + CS_CTL_BYTES), ...d.subarray(CS_CTL_AT, CS_CTL_AT + CS_CTL_BYTES)]) : d);
/** The Audity 2000's dump: without the word of number 1043. */
export const A2K_WIRE = PRESET_SIZE - 2;
export const wireSize = (M) => (M?.a2k ? A2K_WIRE : shortWire(M) ? PRESET_SIZE : presetSize(M));
/** A preset of another kind of unit, as this model has them: what it has not is off or at its nearest. */
export function fitPreset(M, from) {
  const d = Uint8Array.from(fitSize(M, from)), names = (l) => new Set(l.map(([v]) => v)), only = (num, ok, layer) => { if (!ok.has(pv(d, num, layer))) setPv(d, num, 0, layer); }, near = (num, max, layer) => setPv(d, num, Math.max(-max, Math.min(max, pv(d, num, layer))), layer);
  if (!M?.a2k) { for (let k = 0; k < LAYERS; k++) for (let i = 0; i < CORDS; i++) if (pv(d, 1922 + 3 * i, k) === FW.A2K_ONLY_TO) setPv(d, 1922 + 3 * i, 0, k); return d; }
  const lists = [FW.A2K_PRESET_FROM, FW.A2K_PRESET_TO, FW.A2K_LAYER_FROM, FW.A2K_LAYER_TO].map(names);
  for (let i = 0; i < PRESET_CORDS; i++) { only(931 + 3 * i, lists[0]); only(932 + 3 * i, lists[1]); }
  for (let k = 0; k < LAYERS; k++) { for (let i = 0; i < CORDS; i++) { only(1921 + 3 * i, lists[2], k); only(1922 + 3 * i, lists[3], k); } near(1429, 36, k); }
  near(1284, 24); near(1293, 24); near(1036, 1); setPv(d, 1043, 0); return d;
}
function fitSize(M, d) { if (d.length === presetSize(M)) return d; const x = new Uint8Array(presetSize(M)).fill(127); x.set(d.subarray(0, Math.min(d.length, x.length))); return x; }
/** Where a preset parameter is in its dump; layer 0-3 for a layer's parameter. */
export const presetAt = (num, layer) => (num >= CS_CTL && num < CS_CTL + 4 ? PRESET_SIZE + 2 * (num - CS_CTL) : NAME_LENGTH + 2 * (layer === undefined ? place(COMMON, num) : COMMON_WORDS + layer * LAYER_WORDS + place(LAYER, num)));
export const layerRange = (k) => [NAME_LENGTH + 2 * (COMMON_WORDS + k * LAYER_WORDS), 2 * LAYER_WORDS];
export const pv = (d, num, layer) => wordAt(d, presetAt(num, layer)), setPv = (d, num, v, layer) => setWordAt(d, presetAt(num, layer), v);

export const SECTIONS = [{ key: 'common', label: 'Preset' }, { key: 'fx', label: 'Effects' }, { key: 'arp', label: 'Arpeggiator' }, ...seq(1, LAYERS).flatMap((n) => [{ key: `l${n}`, label: `Layer ${n}` }, { key: `c${n}`, label: `L${n} cords` }])];
/** The three envelopes: number of the mode, number of the first rate, name. */
export const ENVELOPES = [[1793, 1794, 'Volume envelope'], [1806, 1807, 'Filter envelope'], [1819, 1820, 'Auxiliary envelope']];
/** Rate and level pairs in their order in the dump, and in the order they are played. */
const STAGES = ['Attack 1', 'Decay 1', 'Release 1', 'Attack 2', 'Decay 2', 'Release 2'];
export const PLAYED = [0, 3, 1, 4, 2, 5];
const CONTROLLERS = [...'ABCDEFGH'].map((l, i) => [915 + i, l]).concat([...'IJKL'].map((l, i) => [924 + i, l]));

/** The arpeggiator's settings, for the preset (from 1025) and the master (from 641). */
function arpParams(M, base, [speed, romNum, last], put, posOf) {
  const only = (p) => hide(p, (_d, ctx) => !hasArp(M, ctx)), add = (n, label, more) => only(put(base + n, label, more));
  add(0, 'Status', ONOFF);
  add(1, 'Mode', list(FW.ARP_MODES));
  const pattern = { ...refParam(M, posOf(base + 2), posOf(romNum), patternChoices, 'pattern'), rom: romNum };
  hide(add(2, 'Pattern', pattern), (d) => wordAt(d, posOf(base + 1)) !== 7);
  hide(only(put(speed, 'Pattern speed', list(FW.ARP_SPEEDS))), (d) => wordAt(d, posOf(base + 1)) !== 7);
  add(3, 'Note value', list(FW.NOTE_VALUES, 1));
  add(4, 'Velocity', { ...upto(127), format: (v) => (v ? String(v) : 'played') });
  add(5, 'Gate', { min: 1, max: 100, format: (v) => `${v}%` });
  add(6, 'Extension count', upto(15)); add(7, 'Extension interval', { min: 1, max: 16 });
  add(8, 'Sync', list(['key sync', 'quantized']));
  add(9, M.a2k ? 'Delay' : 'Pre-delay', list(['off', ...FW.NOTE_VALUES])); add(10, 'Duration', list(['off', ...FW.NOTE_VALUES]));
  if (!M.a2k) only(put(last, 'Post-delay', list(['off', ...FW.NOTE_VALUES])));
  add(11, 'Recycle', list(M.a2k ? ['off', 'on'] : FW.RECYCLE)); add(12, 'Keyboard thru', ONOFF); add(13, 'Latch', ONOFF);
  const low = add(14, 'Key range low', KEY), high = add(15, 'Key range high', KEY), pl = posOf(base + 14), ph = posOf(base + 15);
  // (in a preset one end pushes the other; in the master settings it stops there)
  if (base > 1000) rangePair(low, high, pl, ph);
  else [[low, (d) => ({ options: KEYS.filter(([n]) => n <= wordAt(d, ph)) })], [high, (d) => ({ options: KEYS.filter(([n]) => n >= wordAt(d, pl)) })]].forEach(([p, f]) => { const own = p.dynamic; p.dynamic = (d, ctx) => ({ ...own(d, ctx), ...f(d) }); });
}
/** The four sends of a preset's effects (the master's: 640 less). */
export const SENDS_A = [1157, 1158, 1159, 1167], SENDS_B = [1164, 1165, 1166, 1168];
/** Which effects B have a delay time of their own. */
export const FXB_WITH_DELAY = seq(18, 26);
/** The effects: algorithm, its settings and the four sends, for A and B. alg0: whether 0 is a choice (a preset takes the master's effect). */
function effectParams(put, posOf, A, B, alg0, zero = []) {
  const algA = put(A, 'A', 'Algorithm', list(FW.FXA.map((n, i) => [i, n]).slice(alg0 ? 0 : 1))), algB = put(B, 'B', 'Algorithm', list(FW.FXB.map((n, i) => [i, n]).slice(alg0 ? 0 : 1)));
  // (the unit loads the algorithm's own settings with it)
  algA.after = (d, v) => { const s = v ? FW.FXA_START[v - 1] : zero[0]; if (s) { setWordAt(d, posOf(A + 1), s[0]); setWordAt(d, posOf(A + 2), s[1]); } };
  algB.after = (d, v) => { const s = v ? FW.FXB_START[v - 1] : zero[1]; if (s) s.forEach((x, i) => setWordAt(d, posOf(B + 1 + i), x)); };
  algA.relayout = algB.relayout = true;
  const offA = (d) => alg0 && !wordAt(d, posOf(A)), offB = (d) => alg0 && !wordAt(d, posOf(B));
  hide(put(A + 1, 'A', 'Decay', upto(90)), offA); hide(put(A + 2, 'A', 'HF damp', upto(127)), offA); hide(put(A + 3, 'A', 'FxB to FxA', { ...upto(127), help: 'How much of effect B goes into effect A' }), offA);
  hide(put(B + 1, 'B', 'Feedback', upto(127)), offB); hide(put(B + 2, 'B', 'LFO rate', upto(127)), offB);
  hide(put(B + 3, 'B', 'Delay', { min: -12, max: 127, format: (v) => (v < 0 ? FW.FXB_DELAY[v + 12] : `${5 * v}ms`), help: 'Note values follow the tempo' }), (d) => !FXB_WITH_DELAY.includes(wordAt(d, posOf(B))));
  return [offA, offB];
}

export function presetParams(M) {
  const out = [];
  const add = (num, section, group, label, more, layer) => { const p = { key: layer === undefined ? `p${num}` : `l${layer + 1}.${num}`, num, layer, section, group, label, ...at(presetAt(num, layer)), ...more }; out.push(p); return p; };
  const pos = (num) => presetAt(num), KEY_FADE = 127, from = (l) => list(M.cs || M.kb ? l.flatMap((x) => (x[0] === 43 ? [x, ...FW.CS_FROM] : [x])) : l);
  CONTROLLERS.concat(M.cs || M.kb ? [...'MNOP'].map((l, i) => [CS_CTL + i, l]) : []).forEach(([n, l]) => add(n, 'common', 'Initial controllers', `Controller ${l}`, { min: OFF, max: 127, format: (v) => (v < 0 ? 'off' : digits(v, 3)), help: 'Sent when the preset is selected; the MIDI number is on the Setup page' }));
  if (M.kb) out.filter((p) => p.num >= CS_CTL && p.num < CS_CTL + 4).forEach((p) => hide(p, (_d, ctx) => shortWire(M, ctx ?? {})));
  add(923, 'common', 'Keyboard and tempo', 'Keyboard tuning', { ...list(FW.TUNINGS), help: 'User1-12: the User tunings page' });
  add(930, 'common', 'Keyboard and tempo', 'Tempo offset', list([[-1, 'use current tempo / 2'], [0, 'use current tempo'], [1, 'use current tempo X 2']]));
  if (M.a2k) [928, 929, 1043].forEach((n) => add(n, 'common', 'Keyboard and tempo', 'Reserved', { hidden: true, min: -8192, max: 8191 })); // (no page: a riff, and the post-delay its dump has not)
  else add(928, 'common', 'Keyboard and tempo', 'Audition riff', { ...refParam(M, pos(928), pos(929), (l) => romChoices(l, 'riffs', 3), 'riff'), rom: 929, help: 'What the Audition button plays' });
  for (const [k, base, rom] of [[1, 1281, 1299], [2, 1290, 1300]]) {
    const g = `Link ${k}`, off = (d) => wordAt(d, pos(base)) < 0, link = (n, label, more) => hide(add(base + n, 'common', g, label, more), off);
    add(base, 'common', g, 'Preset', { ...refParam(M, pos(base), pos(rom), (l, ctx) => presetChoices(l, ctx, true), 'preset'), rom, help: 'Plays together with this preset', relayout: true });
    link(1, 'Volume', DB); link(2, 'Pan', PAN); link(3, 'Transpose', { ...signed(M.a2k ? 24 : 127), help: 'Semitones' });
    link(4, 'Delay', timed(String, 'Note values follow the tempo'));
    rangePair(link(5, 'Key low', KEY), link(6, 'Key high', KEY), pos(base + 5), pos(base + 6)); rangePair(link(7, 'Velocity low', upto(127)), link(8, 'Velocity high', upto(127)), pos(base + 7), pos(base + 8));
  }
  const cords = (n, base, section, group, from, to, layer) => { for (let i = 0; i < n; i++) { add(base + 3 * i, section, group, `${digits(i + 1, 2)} Source`, from, layer); add(base + 1 + 3 * i, section, group, `${digits(i + 1, 2)} Destination`, to, layer); add(base + 2 + 3 * i, section, group, `${digits(i + 1, 2)} Amount`, signed(100), layer); } };
  cords(PRESET_CORDS, 931, 'common', 'Preset cords', from(M.a2k ? FW.A2K_PRESET_FROM : FW.PRESET_FROM), list(M.a2k ? FW.A2K_PRESET_TO : FW.PRESET_TO));

  const fx = (num, k, label, more) => add(num, 'fx', k === 'A' ? 'Effect A' : 'Effect B', label, more), send = { ...upto(100, '%'), help: 'For the layers and channels whose output is that send' };
  const offs = effectParams(fx, pos, 1153, 1160, true, M.a2k ? FW.A2K_FX_ZERO : []);
  [[SENDS_A, 'A', offs[0]], [SENDS_B, 'B', offs[1]]].forEach(([nums, k, off]) => { for (let i = 0; i < 4; i++) hide(fx(nums[i], k, `Send ${i + 1}`, send), off); });
  arpParams(M, 1025, [1041, 1042, 1043], (num, label, more) => add(num, 'arp', 'Arpeggiator', label, more), pos);

  for (let k = 0; k < LAYERS; k++) {
    const s = `l${k + 1}`, A = (num, group, label, more) => add(num, s, group, label, more, k), v = (num) => (d) => wordAt(d, presetAt(num, k)), pl = (num) => presetAt(num, k);
    A(1409, 'Instrument', 'Instrument', { ...refParam(M, pl(1409), pl(1439), (l) => romChoices(l, 'instruments', 4), 'instrument'), rom: 1439 });
    A(1410, 'Instrument', 'Volume', DB); A(1411, 'Instrument', 'Pan', PAN);
    A(1412, 'Instrument', 'Mix output', { ...list(['Send1~main', 'Send2', 'Send3', 'Send4'].map((x) => x.replace('~', ' ~ '))), help: 'The effect send; a channel can have its own. Send2-4 go to the Sub outputs with plugs in them' });
    A(1438, 'Instrument', 'Assign group', { ...list(FW.GROUPS), help: 'The voices the layer may use' });
    A(1436, 'Instrument', 'Sound start', upto(127)); A(1435, 'Instrument', 'Sound delay', M.cs ? { min: -26, max: 127, format: (x) => (x === -26 ? 'keyup' : x < 0 ? FW.STEPS[x + 25] : String(x)), help: 'Note values follow the tempo; keyup: when the key is let go' } : timed(String, 'Note values follow the tempo'));
    A(1434, 'Instrument', 'Loop', { ...ONOFF, help: 'No page of the unit shows it' });
    A(1425, 'Pitch', 'Tuning coarse', { ...signed(36), help: 'Semitones' }); A(1426, 'Pitch', 'Tuning fine', { ...signed(63), help: '1/64 of a semitone' });
    A(1429, 'Pitch', 'Transpose', { ...signed(M.a2k ? 36 : 127), help: 'Semitones: other keys of the instrument at their own pitch' }); A(1430, 'Pitch', 'Nontranspose', { ...ONOFF, help: 'on: every key sounds at one pitch' });
    A(1431, 'Pitch', 'Bend range', list([[-1, 'use master bendrange'], ...seq(0, 12).map((n) => [n, `+/- ${n} semitones`])]));
    A(1427, 'Pitch', 'Chorus', { ...upto(100), format: (x) => (x ? `${x}%` : 'off'), help: 'Two voices a note' }); hide(A(1428, 'Pitch', 'Chorus width', upto(100, '%')), (d) => !v(1427)(d));
    A(1437, 'Pitch', 'Solo mode', list(FW.SOLO)); A(1432, 'Pitch', 'Glide rate', { ...upto(127), format: (x) => FW.GLIDE[x], help: 'Seconds an octave' }); A(1433, 'Pitch', 'Glide curve', list(FW.CURVES));
    for (const [n, w, opt] of [[1413, 'Key', true], [1417, 'Velocity', false], [1421, 'Realtime', false]]) {
      const low = A(n, `Crossfade ranges ${k + 1}`, `${w} Low`, opt ? KEY : upto(127)), f1 = A(n + 1, `Crossfade ranges ${k + 1}`, `${w} Low fade`, upto(opt ? KEY_FADE : 127)), high = A(n + 2, `Crossfade ranges ${k + 1}`, `${w} High`, opt ? KEY : upto(127)), f2 = A(n + 3, `Crossfade ranges ${k + 1}`, `${w} High fade`, upto(opt ? KEY_FADE : 127));
      rangePair(low, high, pl(n), pl(n + 2), [f1, f2]);
    }
    A(1537, 'Filter', 'Type', { ...list(FW.FILTERS), help: 'Name, order and kind, as on the unit' }); hide(A(1538, 'Filter', 'Frequency', upto(255)), (d) => v(1537)(d) === 127); hide(A(1539, 'Filter', 'Q', upto(127)), (d) => v(1537)(d) === 127);
    for (const [base, g] of [[1665, 'LFO 1'], [1670, 'LFO 2']]) {
      A(base + 1, g, 'Shape', list(FW.LFO_SHAPES)); A(base, g, 'Rate', timed((x) => FW.LFO_RATE[x], 'Note values follow the tempo')); A(base + 2, g, 'Delay', timed(String, 'Note values follow the tempo'));
      A(base + 3, g, 'Variation', upto(100)); A(base + 4, g, 'Sync', list(['key sync', 'free run']));
    }
    ENVELOPES.forEach(([mode, base, g], e) => {
      A(mode, g, 'Mode', { ...list(e ? [[1, 'time-based'], [2, 'tempo-based']] : ['factory', 'time-based', 'tempo-based']), ...(e ? {} : { help: 'factory: the instrument\'s own envelope' }) });
      if (e) A(1832 + e, g, 'Repeat', { ...ONOFF, help: 'No page of the unit shows it' });
      else A(1832, g, 'Reserved', { hidden: true, ...upto(1) });
      const off = (d) => !v(mode)(d);
      for (const i of PLAYED) {
        const rate = hide(A(base + 2 * i, g, `${STAGES[i]} rate`, upto(127)), off), own = rate.dynamic;
        rate.format = (x) => String(x); rate.dynamic = (d, ctx) => ({ ...own(d, ctx), ...(v(mode)(d) === 2 ? { format: (x) => FW.ENV_NOTES[x] ?? String(x) } : {}) });
        hide(A(base + 1 + 2 * i, g, `${STAGES[i]} level`, e ? signed(100, -100, '%') : upto(100, '%')), off);
      }
    });
    cords(CORDS, 1921, `c${k + 1}`, `PatchCords ${k + 1}`, from(M.a2k ? FW.A2K_LAYER_FROM : FW.LAYER_FROM), list(M.a2k ? FW.A2K_LAYER_TO : FW.LAYER_TO), k);
  }
  return out;
}

export const presetName = (d) => String.fromCharCode(...Array.from(d.subarray(0, NAME_LENGTH), (c) => Math.max(32, c))).trimEnd();
/** The fourth character is always a colon (three letters of category before it): a name without one keeps the category it had. */
export function setPresetName(d, name) {
  let s = String(name ?? '');
  if (s[3] !== ':') s = `${presetName(d)[3] === ':' ? presetName(d).slice(0, 3) : 'syn'}:${s}`;
  s = s.padEnd(NAME_LENGTH).slice(0, NAME_LENGTH);
  for (let i = 0; i < NAME_LENGTH; i++) { const c = s.charCodeAt(i); d[i] = c >= 32 && c <= 127 ? c : 32; }
  return d;
}

/** The unit's own preset ":default": one layer with the first instrument of the unit's sound ROM, and the cords every E-mu preset starts from. */
export function initPreset(M, name = 'ini:Init') {
  const d = new Uint8Array(presetSize(M)), rom = (M.known?.() ?? M.layout).roms[0]?.id ?? 0, ROM_IDS = [929, 1042, 1299, 1300, 1439], put = ([n, v], k) => setPv(d, n, ROM_IDS.includes(n) ? rom : v, k);
  (M.a2k ? FW.A2K_COMMON : FW.DEFAULT_COMMON).forEach((x) => put(x)); d.fill(127, PRESET_SIZE); // (controllers M-P: off)
  for (let k = 0; k < LAYERS; k++) { FW.DEFAULT_LAYER.forEach((x) => put(x, k)); if (!k) FW.DEFAULT_FIRST.forEach((x) => put(x, k)); }
  return setPresetName(d, name);
}

// ------------------------------------------------------------------ the setup: master, MIDI, effects, channels, beats
/** The setup message after its command: counts, a name of 16 characters, then the values. */
export const SETUP_NAME = 14, SETUP_DATA = 30;
const SETUP = [...seq(257, 260), ...seq(264, 279), 385, 386, 388, ...seq(391, 409), ...seq(513, 528), ...seq(641, 661), 139, 140, 141];
/** The Audity 2000's: the same order without the beats, and at the end the room of sixteen channels more, always 0. */
const A2K_SETUP = [...seq(257, 260), ...seq(264, 270), 385, 386, 388, ...seq(391, 409), ...seq(513, 528), ...seq(641, 660), 139, 140, 141], A2K_SETUP_SIZE = 750, A2K_HEAD = [11, 22, 16, 20, 3, 16, 9];
/** Its setup without what is behind the channels: the unit does not fill that part, so parts of its last message may stand there. */
export const a2kSetup = (d) => { const x = new Uint8Array(A2K_SETUP_SIZE); x.set(d.subarray(0, channelsAt({ a2k: true }) + 18 * 16)); return x; };
export const isA2kSetup = (d) => A2K_HEAD.every((v, i) => wordAt(d, 2 * i) === v);
const setupOrder = (M) => (M.a2k ? A2K_SETUP : SETUP);
export const CHANNEL_NUMBERS = seq(130, 138), TRIGGERS = 24, PARTS = 16;
export const channelsAt = (M) => SETUP_DATA + 2 * setupOrder(M).length;
const triggersAt = (M) => channelsAt(M) + 18 * M.channels + 4, partsAt = (M) => triggersAt(M) + 4 * TRIGGERS + 4;
/** A Command Station's setup, its dump after the command: kind, number, ROM ID, 15 groups [first number, how many, elements, first word],
 * the values, and a sum (7F is always taken). The name has a word for each character. */
const CS_GROUPS = [[142, 16, 1, 0], [257, 4, 1, 16], [264, 26, 1, 20], [385, 4, 1, 46], [391, 19, 1, 50], [411, 13, 1, 69], [513, 16, 1, 82], [641, 21, 1, 98], [139, 3, 1, 119], [130, 6, 32, 122], [137, 2, 32, 314], [170, 6, 16, 378], [179, 3, 16, 474], [160, 2, 24, 522], [164, 3, 16, 570]];
const CS_DATA = 9 + 8 * CS_GROUPS.length, CS_SETUP = CS_DATA + 2 * 618 + 1;
export const PADS = 16; // (a Command Station's trigger buttons, and its knobs)
/** A keyboard's setup, two bytes a value: numbers that are there once, and those of a channel (130 on) or a trigger (160 on). */
const KB_ONE = [...seq(142, 157), ...seq(257, 260), ...seq(264, 269), ...seq(271, 289), 385, 386, 388, ...seq(391, 409), ...seq(411, 417), 421, ...seq(513, 528), ...seq(641, 661), 139, 140, 141];
const KB_MANY = [[130, 6, 16], [137, 2, 16], [160, 2, 24], [164, 3, 16], [170, 5, 16], [190, 5, 16]].map((g, i, l) => [...g, KB_ONE.length + l.slice(0, i).reduce((a, [, n, each]) => a + n * each, 0)]);
const KB_WORDS = KB_MANY.reduce((a, [, n, each]) => a + n * each, KB_ONE.length);
/** Every number of a keyboard's setup as [number, element]; the element is undefined for a number that is there once. */
export const KB_NUMBERS = [...KB_ONE.map((n) => [n]), ...KB_MANY.flatMap(([n, count, each]) => seq(0, each - 1).flatMap((k) => seq(n, n + count - 1).map((x) => [x, k])))];
/** The number that chooses an element: the channel, or the layer, which chooses triggers and parts too. */
export const kbSelect = (num) => (num < 139 ? 129 : 898);
/** The values of a setup dump 60 as [number, element, value]: its groups say what is in it. */
export function readGroups(d) {
  const groups = [], n = wordAt(d, 7), out = []; let o = 9 + 8 * n; if (n < 1 || n > 64 || d.length < o) return null;
  for (let i = 0; i < n; i++) groups.push([0, 2, 4, 6].map((k) => wordAt(d, 9 + 8 * i + k)));
  for (const [num, count, first, each] of groups) for (let k = first; k < first + each; k++) for (let i = 0; i < count; i++, o += 2) { if (o + 1 >= d.length) return null; out.push([num + i, k, wordAt(d, o)]); }
  return out;
}
export const setupSize = (M) => (M.kb ? 2 * KB_WORDS : M.cs ? CS_SETUP : M.a2k ? A2K_SETUP_SIZE : partsAt(M) + 6 * PARTS);
/** Multisetups the user may store; the factory one comes behind them. */
export const userSetups = (M) => (M.a2k ? 15 : 63);
/** Where a setup number is; index: the channel, trigger or part of a number that has one. */
export function setupAt(M, num, index) {
  if (M.kb) { const g = KB_MANY.find(([n, count, each]) => num >= n && num < n + count && (index ?? 0) < each), i = KB_ONE.indexOf(num); return g ? 2 * (g[3] + (index ?? 0) * g[1] + num - g[0]) : i < 0 ? -1 : 2 * i; }
  if (M.cs) { const g = CS_GROUPS.find(([n, count, each]) => num >= n && num < n + count && (index ?? 0) < each); return g ? CS_DATA + 2 * (g[3] + (index ?? 0) * g[1] + num - g[0]) : -1; }
  if (index === undefined) { const i = setupOrder(M).indexOf(num); return i < 0 ? -1 : SETUP_DATA + 2 * i; }
  if (M.a2k && num > 138) return -1;
  if (num === 160 || num === 161) return triggersAt(M) + 4 * index + 2 * (num - 160);
  if (num >= 164 && num <= 166) return partsAt(M) + 6 * index + 2 * (num - 164);
  return channelsAt(M) + 18 * index + 2 * (num - 130);
}
export const sv = (M, d, num, index) => wordAt(d, setupAt(M, num, index));
/** Channels as the unit names them: 01A to 16B, or 01 to 16 on a unit with one MIDI input. */
export const channelName = (M, c) => (M.channels > 16 ? `${digits((c & 15) + 1, 2)}${c > 15 ? 'B' : 'A'}` : digits(c + 1, 2));
const TRIGGER_NAMES = [...seq(1, 16).map((n) => `Part ${n}`), ...seq(1, 4).map((n) => `Group ${n}`), 'Start / stop', 'Clear parts', 'Mute', 'Trigger hold'];
export const setupSections = (M) => [{ key: 'common', label: 'Master' }, { key: 'midi', label: 'Controllers' }, ...(M.cs || M.kb ? [{ key: 'panel', label: M.kb ? 'Keys and triggers' : 'Keys and pads' }] : []), { key: 'fx', label: 'Effects' }, { key: 'arp', label: 'Arpeggiator' }, ...(M.a2k ? [] : [{ key: 'beats', label: 'Beats' }]), ...seq(0, M.channels - 1).map((c) => ({ key: `ch${c}`, label: `Channel ${channelName(M, c)}` }))];

export function setupParams(M) {
  const CS = !!M.cs, KB = !!M.kb, out = [], pos = (n) => setupAt(M, n), chans = seq(0, M.channels - 1).map((c) => [c, channelName(M, c)]);
  const add = (num, section, group, label, more, index) => { const p = { key: index === undefined ? `s${num}` : `${num < 139 ? 'c' : num < 162 ? 't' : num < 167 ? 'b' : num < 176 ? 'g' : 'k'}${index + 1}.${num}`, num, index, section, group, label, ...at(setupAt(M, num, index)), ...more }; out.push(p); return KB ? hide(p, (_d, ctx) => !!layoutOf(M, ctx).absent?.includes(num)) : p; }; // (a keyboard: what it does not answer is not shown)
  const arp = (p) => hide(p, (_d, ctx) => !hasArp(M, ctx));
  add(385, 'common', 'MIDI', 'Mode', { ...list(['omni', 'poly', 'multi']), help: 'multi: every channel plays its own preset' });
  add(139, 'common', 'MIDI', 'Basic channel', { options: chans, help: 'The channel the display shows. The Preset page edits its preset' });
  add(386, 'common', 'MIDI', 'Mode change', { ...list(['ignored', 'accepted']), help: 'Mode messages from MIDI' });
  add(388, 'common', 'MIDI', 'Device ID', { options: seq(0, 126).map((n) => [n, digits(n, 3)]), readOnly: true, help: 'Set it on the unit (MIDI SYSEX DEVICE ID)' });
  add(405, 'common', 'MIDI', 'SysEx packet delay', { min: 0, max: 8000, input: 'number', control: 'number', format: (v) => `${v} ms`, help: 'Milliseconds between the parts of a preset dump' });
  add(404, 'common', CS || KB ? 'MIDI out' : 'MIDI', 'Knobs MIDI out', list(["don't transmit", 'transmit']));
  if (CS) {
    add(415, 'common', 'MIDI out', 'Keyboard MIDI out', list(["don't transmit", 'transmit']));
    add(416, 'common', 'MIDI out', 'Transmit MIDI clock', list(['off', 'on - MIDI A Out', 'on - MIDI B Out', 'on - MIDI A & B Out']));
    add(417, 'common', 'MIDI out', 'Merge MIDI in to out A', ONOFF); add(418, 'common', 'MIDI out', 'Merge MIDI in to out B', ONOFF);
    add(419, 'common', 'MIDI', 'MIDI in channels 1-16', { ...list(['A', 'B']), help: 'What the first MIDI input plays: channels 01A-16A or 01B-16B' });
    add(420, 'common', 'MIDI', 'Rechannelize input', { ...list(['off', 'always', 'on record']), help: 'What comes in goes to the destination of the current track' });
    add(422, 'common', 'Sequencer', 'External start / stop', { ...list(['ignored', 'accepted']), help: 'MIDI start and stop run the sequencer' });
    add(423, 'common', 'Sequencer', 'Chained patterns', list(['keep constant tempo', 'change to new tempo']));
    add(387, 'common', 'MIDI', 'Reserved', { hidden: true, ...upto(1) });
  }
  if (KB) {
    add(415, 'common', 'MIDI out', 'Keyboard MIDI out', list(["don't transmit", 'transmit']));
    add(416, 'common', 'MIDI out', 'Transmit MIDI clock', list(['off', 'MIDI out A', 'MIDI out B', 'both']));
    add(417, 'common', 'MIDI out', 'Merge MIDI in to out', ONOFF);
  }
  // (without arps the unit's page has riffs only, its two choices the first and third of the others)
  if (M.a2k) add(657, 'common', 'MIDI', 'Arp MIDI out', list(["don't transmit", 'transmit']));
  else { const outs = add(657, 'common', CS || KB ? 'MIDI out' : 'MIDI', 'Arp / riff MIDI out', list(["don't transmit", 'transmit arps', 'transmit riff', 'transmit both'])); outs.dynamic = (_d, ctx) => (hasArp(M, ctx) ? {} : { label: 'Riff MIDI out', options: [[1, "don't transmit"], [2, 'transmit']] }); }
  add(658, 'common', CS ? 'Sequencer' : 'MIDI', 'Song start', list(M.a2k ? ['disabled', 'enabled'] : ['disabled', 'resyncs arps', 'resyncs riff', 'resyncs arps & riffs']));
  add(257, 'common', 'Playing', 'Base tempo', { min: 0, max: 300, format: (v) => (v ? `${v} bpm` : CS ? 'ext' : 'use MIDI'), help: '0: MIDI clock' });
  add(259, 'common', 'Playing', 'Transpose', { ...signed(24), help: 'Semitones' }); add(260, 'common', 'Playing', 'Tune', { ...signed(63), help: '1/64 of a semitone' });
  add(264, 'common', 'Playing', 'Bend range', { options: seq(0, 12).map((n) => [n, `+/- ${n} semitones`]) }); add(265, 'common', 'Playing', 'Velocity curve', list(['linear', ...seq(1, 13).map(String)]));
  if (!M.a2k) { add(275, 'common', 'Playing', 'Riff tempo', list(['use riff tempo', 'use current tempo'])); add(276, 'common', 'Playing', 'Riff controllers', list(['use riff controllers', 'ignore riff controllers'])); }
  add(267, 'common', 'Panel and output', 'Preset quick edit', { ...ABLE, help: 'The knobs edit the preset from the main screen' }); add(268, 'common', 'Panel and output', 'Deep edit', { ...ABLE, help: 'The knobs edit the values on the display' }); add(269, 'common', 'Panel and output', 'Edit all layers', ABLE);
  add(266, 'common', 'Panel and output', 'Output format', { ...(M.a2k ? list(['analog', 'S/PDIF', 'AES pro']) : list(['S/PDIF', 'AES pro'], 1)), help: 'Of the digital output', ...(M.digital || KB ? {} : { hidden: true }) }); // (kept by the 64-voice units too, without a page)
  if (!M.a2k) add(279, 'common', 'Panel and output', 'Multisetup', { ...upto(63), readOnly: true, help: 'The multisetup restored last' });

  const CTL = { options: [...seq(1, 31), ...seq(64, 95)].map((n) => [n, String(n)]), control: 'cc' };
  [...'ABCDEFGH'].forEach((l, i) => add(391 + i, 'midi', 'Realtime controllers', `Controller ${l}`, CTL)); [...'IJKL'].forEach((l, i) => add(406 + i, 'midi', 'Realtime controllers', `Controller ${l}`, CTL));
  for (let i = 0; i < 3; i++) add(399 + i, 'midi', 'Footswitches', `Footswitch ${i + 1}`, { options: seq(64, 95).map((n) => [n, String(n)]), control: 'cc' });
  if (CS || KB) [...'MNOP'].forEach((l, i) => add(411 + i, 'midi', 'Realtime controllers', `Controller ${l}`, CTL));
  const TEMPO = list([[-3, 'off'], [-2, 'mono pressure (Mpr)'], [-1, 'pitch wheel (Pwh)'], ...seq(1, 31).map((n) => [n, `controller ${n}`])]);
  add(402, 'midi', 'Tempo controllers', 'Tempo up', TEMPO); add(403, 'midi', 'Tempo controllers', 'Tempo down', TEMPO); add(141, 'midi', 'Tempo controllers', 'Channel', { options: chans });

  if (CS) {
    const WHERE = list(['int', 'ext', 'both', 'seq']), to = { options: [[-1, 'Basic'], ...chans] }, places = 'int: the sounds; ext: MIDI out; seq: the current track';
    const K = (n, label, more) => add(n, 'panel', 'Keyboard', label, more);
    K(280, 'Keyboard channel', to); K(285, 'Keyboard transpose', { ...signed(36), help: 'Semitones' }); K(284, 'Local control', ONOFF); K(421, 'Local control change', { ...list(['ignored', 'accepted']), help: 'Controller 122 from MIDI' });
    K(281, 'Channel aftertouch curve', list(['off', '1', '2', '3', '4'])); K(282, 'Poly aftertouch curve', list(['off', '1', '2', '3', '4']));
    K(283, 'Reserved', { hidden: true, min: 1, max: 17 }); K(288, 'Reserved', { hidden: true, ...upto(2) }); // (a keyboard's velocity curve and pedal: no page of these units)
    add(286, 'panel', 'Footswitch jacks', 'Jack 1 function', list(FW.CS_FOOTSWITCH)); add(287, 'panel', 'Footswitch jacks', 'Jack 2 function', list(FW.CS_FOOTSWITCH));
    add(289, 'panel', 'Trigger buttons', 'Trigger buttons function', { ...list(['Play Note Events', 'Play Beats Parts', 'Select Patterns']), relayout: true });
    const does = (v) => (d) => wordAt(d, pos(289)) !== v;
    for (let i = 0; i < PADS; i++) {
      const T = (n, label, more, v) => hide(add(n, 'panel', 'Trigger buttons', `T${i + 1} ${label}`, more, i), does(v));
      T(170, 'note', KEY, 0); T(171, 'velocity', { ...upto(127), control: 'number' }, 0); T(173, 'latch', ONOFF, 0); T(172, 'channel', to, 0); T(174, 'goes to', { ...WHERE, help: places }, 0);
      T(175, 'pattern', { control: 'list', options: patternNumbers(null, null), dynamic: (_d, ctx) => ({ options: patternNumbers(null, ctx) }) }, 2);
    }
    for (let i = 0; i < PADS; i++) { const N = (n, label, more) => add(n, 'panel', 'Programmable knobs', `K${i + 1} ${label}`, more, i); N(179, 'controller', { options: seq(1, 119).map((n) => [n, String(n)]), control: 'cc' }); N(180, 'channel', to); N(181, 'goes to', { ...WHERE, help: places }); }
  }
  if (KB) {
    const to = { options: [[-1, 'Basic'], ...chans] }, K = (n, label, more) => add(n, 'panel', 'Keyboard', label, more), CURVE = { min: 0, max: 17, control: 'number', help: 'How many there are depends on the model' };
    K(280, 'Keyboard channel', to); K(285, 'Keyboard transpose', { ...signed(36), help: 'Semitones' }); K(284, 'Local control', ONOFF); K(421, 'Local control change', { ...list(['ignored', 'accepted']), help: 'Controller 122 from MIDI' });
    K(283, 'Keyboard velocity curve', { ...CURVE, min: 1 }); K(281, 'Channel aftertouch curve', { ...CURVE, max: 4 }); K(282, 'Poly aftertouch curve', { ...CURVE, max: 4 });
    [286, 287].forEach((n, i) => add(n, 'panel', 'Pedals', `Footswitch ${i + 1} function`, list(['foot controller', 'start / stop', 'play', 'stop', 'punch in / out', 'tap tempo', 'channel up', 'channel down', 'sequence up', 'sequence down', 'preset up', 'preset down']))); add(288, 'panel', 'Pedals', 'Pedal function', list(['foot controller', 'channel volume', 'master volume']));
    add(289, 'panel', 'Trigger buttons', 'Trigger buttons function', { ...list(['play notes', 'play beats']), help: 'More choices are shown with their number if the unit has them' }).dynamic = (d, ctx) => { const top = Math.max(layoutOf(M, ctx).triggers ?? 1, wordAt(d, pos(289))); return { options: seq(0, top).map((n) => [n, ['play notes', 'play beats'][n] ?? `setting ${n + 1} of the unit`]), hidden: !!layoutOf(M, ctx).absent?.includes(289) }; };
    for (let i = 0; i < PADS; i++) {
      const T = (n, label, more) => add(n, 'panel', 'Trigger buttons', `T${i + 1} ${label}`, more, i);
      T(170, 'note', KEY); T(171, 'velocity', { ...upto(127), control: 'number' }); T(173, 'latch', ONOFF); T(172, 'channel', to); T(174, 'goes to', { ...list(['int', 'ext', 'both', 'seq']), help: 'int: the sounds; ext: MIDI out; both: the two of them' });
    }
    const SENDS = { options: [[-1, 'off'], ...seq(0, 127).map((n) => [n, String(n)])] };
    for (let i = 0; i < PADS; i++) {
      const S = (n, label, more) => add(n, 'panel', 'Preset select buttons', `T${i + 1} ${label}`, more, i);
      S(190, 'preset', { ...refParam(M, setupAt(M, 190, i), setupAt(M, 191, i), (l, ctx) => presetChoices(l, ctx, false), 'preset'), rom: 191 });
      S(192, 'sends bank MSB', SENDS); S(193, 'sends bank LSB', SENDS); S(194, 'sends program', SENDS);
    }
  }
  add(258, 'fx', 'Effects', 'FX mode', list(['bypassed', 'enabled']));
  add(140, 'fx', 'Effects', 'FX multimode control', { options: [[-1, 'use master settings'], ...chans.map(([c, n]) => [c, `preset on channel ${n.replace(/^0/, '')}`])], help: 'In multi mode: whose effects are heard' });
  const fx = (num, k, label, more) => add(num, 'fx', k === 'A' ? 'Master effect A' : 'Master effect B', label, more);
  effectParams(fx, pos, 513, 520, false);
  [[SENDS_A, 'A'], [SENDS_B, 'B']].forEach(([nums, k]) => { for (let i = 0; i < 4; i++) fx(nums[i] - 640, k, `Send ${i + 1}`, upto(100, '%')); });
  arpParams(M, 641, [659, 660, 661], (num, label, more) => add(num, 'arp', 'Master arpeggiator', label, more), pos);

  if (M.a2k) add(270, 'common', 'Panel and output', 'Reserved', { hidden: true, ...upto(1) });
  else beats();
  function beats() {
    const G = 'Beats mode';
    arp(add(271, 'beats', G, 'Status', list(['off', 'on', 'P (preset)', 'M (master)']))); const basic = { options: [[-1, 'Basic'], ...chans] };
    arp(add(272, 'beats', G, 'Beats channel', basic)); arp(add(273, 'beats', G, 'Trigger channel', basic)); arp(add(274, 'beats', G, 'Trigger offset', { ...signed(127), help: 'Keys' }));
    arp(add(278, 'beats', G, 'Master riff', { ...refParam(M, pos(278), pos(277), (l) => romChoices(l, 'riffs', 3), 'riff'), rom: 277 }));
    if (!KB) add(270, 'beats', G, 'Reserved', { hidden: true, ...upto(1) });
    for (let i = 0; i < PARTS; i++) {
      const P = (num, label, more) => arp(add(num, 'beats', 'Beats parts', `Part ${i + 1} ${label}`, more, i));
      P(164, 'velocity', { min: -1, max: 120, format: (v) => (v < 0 ? 'trigger vel' : `${v}%`) }); P(165, 'transpose', { ...signed(36), help: 'Semitones' }); P(166, 'group', list(['none', '1', '2', '3', '4']));
  }
  for (let i = 0; i < TRIGGERS; i++) { arp(add(160, 'beats', 'Beats triggers', `${TRIGGER_NAMES[i]} key`, KEY, i)); arp(add(161, 'beats', 'Beats triggers', `${TRIGGER_NAMES[i]} latch`, list(['unlatch', 'latched', '1-bar']), i)); }
  }

  for (let c = 0; c < M.channels; c++) {
    const C = (num, label, more) => add(num, `ch${c}`, 'Channel', label, more, c);
    C(135, 'MIDI', ONOFF); C(130, 'Preset', { ...refParam(M, setupAt(M, 130, c), setupAt(M, 138, c), (l, ctx) => presetChoices(l, ctx, false), 'preset'), rom: 138 });
    C(131, 'Volume', upto(127)); C(132, 'Pan', { min: 0, max: 127, format: (v) => PAN.format(v - 64) });
    C(133, 'Mix output', list([[-1, 'use preset'], [0, 'Send1 ~ main'], [1, 'Send2'], [2, 'Send3'], [3, 'Send4']]));
    arp(C(134, 'Arp', list([[-2, 'off'], [-1, 'on'], [0, 'P (preset)'], [1, 'M (master)']])));
    C(137, 'Program change', { ...ONOFF, help: 'Takes program changes' });
    if (!CS && !KB) C(136, 'Reserved', { hidden: true, ...upto(127) });
  }
  return out;
}
/** Where the characters of a setup's name are. */
export const setupChars = (d) => seq(0, 15).map((i) => (d.length === 2 * KB_WORDS ? 2 * i : d.length === CS_SETUP ? CS_DATA + 2 * i : SETUP_NAME + i));
export const setupName = (d) => String.fromCharCode(...setupChars(d).map((i) => Math.max(32, d[i]))).trimEnd();
export function setSetupName(d, name) { const s = String(name ?? '').padEnd(16).slice(0, 16); setupChars(d).forEach((at, i) => { const c = s.charCodeAt(i); d[at] = c >= 32 && c <= 127 ? c : 32; }); return d; }
/** The head of a Command Station's setup dump, and its sum. */
function csFrame(d) { d.set([0, 1, 0, 0, 0, 0, 0, CS_GROUPS.length, 0]); CS_GROUPS.forEach(([n, count, each], i) => [n, count, 0, each].forEach((v, k) => setWordAt(d, 9 + 8 * i + 2 * k, v))); d[CS_SETUP - 1] = 127; return d; }
export const csSetup = (d) => { const x = Uint8Array.from(d); x[CS_SETUP - 1] = 127; return x; };
/** Does a setup dump have the groups this editor knows? */
export const isCsSetup = (d) => d.length === CS_SETUP && csFrame(new Uint8Array(CS_SETUP)).every((x, i) => (i > 2 && i < 7) || i >= CS_DATA || d[i] === x);
export function initSetup(M) {
  if (M.a2k) { const d = new Uint8Array(A2K_SETUP_SIZE); A2K_HEAD.forEach((v, i) => setWordAt(d, 2 * i, v)); FW.A2K_SETUP.forEach(([n, v]) => setWordAt(d, setupAt(M, n), v)); for (let c = 0; c < M.channels; c++) [[130, c], [131, 127], [132, 64], [133, -1], [135, 1], [137, 1]].forEach(([n, v]) => setWordAt(d, setupAt(M, n, c), v)); return setSetupName(d, 'User Setup'); }
  const d = new Uint8Array(setupSize(M)), rom = M.layout.roms[0]?.id ?? 0, put = (n, v, i) => { if (!M.kb || setupAt(M, n, i) >= 0) setWordAt(d, setupAt(M, n, i), v); };
  if (M.cs) csFrame(d); else if (!M.kb) [20, 22, 16, 21, 3, M.channels, 9].forEach((v, i) => setWordAt(d, 2 * i, v));
  setSetupName(d, 'User Setup');
  [[257, 128], [258, 1], [264, 2], [266, 1], [267, 1], [271, 2], [272, -1], [273, -1], [277, rom], [385, 0], [386, 1], [399, 64], [400, 65], [401, 66], [402, 17], [403, 16], [405, 300], [406, 78], [407, 79], [408, 91], [409, 93],
    [513, 1], [514, 40], [515, 96], [517, 10], [518, 20], [519, 30], [520, 1], [521, 32], [523, 60], [644, 10], [646, 1], [648, 1], [656, 127], [657, 1], [658, 3], [140, -1], [141, M.channels - 1]].forEach(([n, v]) => put(n, v));
  for (let i = 0; i < 8; i++) put(391 + i, 21 + i);
  for (let c = 0; c < M.channels; c++) [[130, c], [131, 127], [132, 64], [133, -1], [135, 1], [137, 1]].forEach(([n, v]) => put(n, v, c));
  if (!M.cs && !M.kb) { setWordAt(d, triggersAt(M) - 4, TRIGGERS); setWordAt(d, triggersAt(M) - 2, 2); setWordAt(d, partsAt(M) - 4, PARTS); setWordAt(d, partsAt(M) - 2, 3); }
  for (let i = 0; i < TRIGGERS; i++) put(160, 36 + i, i);
  for (let i = 0; i < PARTS; i++) { put(164, -1, i); put(166, 1 + (i >> 2), i); }
  if (M.kb) {
    [[269, 1], [280, -1], [281, 1], [282, 0], [283, 1], [284, 1], [411, 1], [412, 3], [413, 82], [414, 83], [415, 1], [421, 1]].forEach(([n, v]) => put(n, v));
    for (let i = 0; i < PADS; i++) { put(170, 60 + i, i); put(171, 64, i); put(172, -1, i); put(174, 0, i); put(190, i, i); [192, 193, 194].forEach((n) => put(n, -1, i)); }
  }
  if (M.cs) { // (what a new unit has otherwise)
    [[269, 1], [280, -1], [281, 1], [283, 5], [284, 1], [288, 1], [289, 1], [385, 2], [386, 0], [391, 74], [392, 71], [393, 25], [394, 26], [395, 73], [396, 75], [397, 85], [398, 72], [407, 77], [408, 27], [409, 28], [411, M.controllers?.[0] ?? 1], [412, M.controllers?.[1] ?? 3], [413, 82], [414, 83], [415, 1], [422, 1],
      [521, 0], [522, 3], [523, 0], [641, 1], [657, 0]].forEach(([n, v]) => put(n, v));
    for (let i = 0; i < PADS; i++) { put(170, 60, i); put(171, 64, i); put(172, -1, i); put(174, 3, i); put(175, i, i); put(179, 1, i); put(180, -1, i); put(181, 3, i); }
    for (let i = 0; i < TRIGGERS; i++) { put(160, i < 20 ? 12 + i : i - 20, i); put(161, 1, i); }
  }
  return d;
}

// ------------------------------------------------------------------ the Command Stations' sequencer: 1024 user patterns, 512 user songs and those of the ROMs
export const USER_PATTERNS = 1024, USER_SONGS = 512, EMPTY = 'Empty Sequence';
/** The slot list holds both kinds: a bank of 128 as { song, rom, from }. */
const SONGS = 65536;
export const seqBankOf = (song, rom, n) => (song ? SONGS : 0) + bankOf(rom, n);
export const seqBankParts = (b) => ({ song: b >= SONGS, ...bankParts(b % SONGS) });
const seqLists = (l, song) => [[0, song ? USER_SONGS : USER_PATTERNS], ...(l?.roms ?? []).map((r) => [r.id, itemsOf(r, song ? 'songs' : 'patterns').length])];
export const seqBanks = (l) => [false, true].flatMap((song) => seqLists(l, song).flatMap(([rom, n]) => seq(0, Math.ceil(n / 128) - 1).map((b) => [seqBankOf(song, rom, b * 128), `${rom ? romName(l, rom) : 'User'} ${song ? 'songs' : 'patterns'} ${b}`])));
export const seqCount = (l, b) => { const { song, rom, from } = seqBankParts(b); return Math.max(0, Math.min(128, (seqLists(l, song).find(([r]) => r === rom)?.[1] ?? 0) - from)); };
/** The unit numbers them in one row: the user's, then each ROM's in the order it names the ROMs. */
export function seqNumber(l, b, i) { const { song, rom, from } = seqBankParts(b); let n = 0; for (const [r, count] of seqLists(l, song)) { if (r === rom) return n + from + i; n += count; } return -1; }
export const seqName = (l, ctx, b, i) => { const { song, rom, from } = seqBankParts(b); return rom ? l.roms.find((r) => r.id === rom)?.[song ? 'songs' : 'patterns']?.[from + i] : ctx?.names?.seq?.get?.(`${b}:${i}`); };
function seqChoices(l, ctx, song) {
  const out = []; let at = 0;
  for (const [rom, count] of seqLists(l, song)) { for (let n = 0; n < count; n++) { const name = seqName(l, ctx, seqBankOf(song, rom, n), n & 127); out.push([at + n, `${rom ? romName(l, rom) : 'User'} ${presetLabel(n)}${name ? ` ${String(name).trim()}` : ''}`]); } at += count; }
  return out;
}
/** User patterns only (a trigger button's). */
function patternNumbers(_l, ctx) { return seqChoices(null, ctx, false); }
export const SEQ_NUMBERS = [4231, 4222, 4252, 4251, 4245, 4253, 4254, 4242, 4246], SEQ_SIZE = 2 * SEQ_NUMBERS.length;
export function seqParams() {
  const add = (num, group, label, more) => ({ key: `q${num}`, num, group, label, ...at(2 * SEQ_NUMBERS.indexOf(num)), ...more }), pick = (song) => ({ control: 'list', options: seqChoices(null, null, song), dynamic: (d, ctx) => { const o = seqChoices(ctx?.settings?.p2k, ctx, song), v = wordAt(d, song ? 2 : 0); return { options: o.some(([x]) => x === v) ? o : [...o, [v, `number ${v} (not read yet)`]] }; } });
  return [
    add(4231, 'Play', 'Pattern', pick(false)), add(4222, 'Play', 'Song', { ...pick(true), help: 'Heard in song mode' }),
    add(4245, 'Pattern', 'Length', { options: seq(1, 32).map((n) => [n, `${n} bar${n > 1 ? 's' : ''}`]) }),
    add(4251, 'Pattern', 'Meter beats', { min: 1, max: 99, control: 'number' }), add(4252, 'Pattern', 'Meter unit', list(['1', '2', '4', '8', '16', '32', '64'].map((x) => `/${x}`))),
    add(4242, 'Recording', 'Quantize', { ...list(FW.CS_QUANTIZE), help: 'As on the unit: whl, hlf, then 4 for 1/4; t triplet, d dotted' }), add(4246, 'Recording', 'Count-in', list(['0', '1', '2', '3'])),
    add(4253, 'Recording', 'Metronome', { ...list(['off', 'on', 'rec']), help: 'rec: only while recording' }), add(4254, 'Recording', 'Metronome value', list(FW.CS_METRONOME)),
  ];
}
export const initSeq = () => { const d = new Uint8Array(SEQ_SIZE); [[4245, 1], [4251, 4], [4252, 2], [4254, 2]].forEach(([n, v]) => setWordAt(d, 2 * SEQ_NUMBERS.indexOf(n), v)); return d; };

// ------------------------------------------------------------------ the program map, the tunings, the arpeggiator patterns
export const MAP_SIZE = 512, QUARTERS = [0, 1, 2, 3].map((q) => ({ key: `q${q}`, label: `${digits(q * 32, 3)}-${digits(q * 32 + 31, 3)}` }));
export const mapParams = (M) => seq(0, 127).map((n) => ({ key: `map${n}`, n, section: `q${n >> 5}`, group: `Programs ${digits(n & ~7, 3)}-${digits(n | 7, 3)}`, label: `Program ${digits(n, 3)}`, ...refParam(M, 2 * n, 256 + 2 * n, (l, ctx) => presetChoices(l, ctx, false), 'preset') }));
export const initMap = () => { const d = new Uint8Array(MAP_SIZE); for (let n = 0; n < 128; n++) setWordAt(d, 2 * n, n); return d; };

/** Twelve tables of 128 keys, three bytes each: the key it sounds as, then the fraction (the unit keeps 1/64 of a semitone). */
export const TUNINGS = 12, TUNING_SIZE = 384;
export const tuningParams = () => seq(0, TUNINGS - 1).flatMap((t) => seq(0, 127).flatMap((n) => {
  const o = t * TUNING_SIZE + 3 * n, base = { t, n, group: `User ${t + 1}`, size: 1 };
  return [{ key: `t${t}k${n}`, ...base, label: `${keyName(n)} sounds as`, offset: o, options: KEYS.map(([k, name]) => [k, `${name} (${digits(k, 3)})`]), get: (d) => d[o], set: (d, v) => { d[o] = v; } },
    { key: `t${t}f${n}`, ...base, label: `${keyName(n)} fine`, offset: o + 1, min: 0, max: 63, control: 'number', help: '1/64 of a semitone', get: (d) => d[o + 1] >> 1, set: (d, v) => { d[o + 1] = v << 1; d[o + 2] = 0; } }];
}));
export const initTunings = () => { const d = new Uint8Array(TUNINGS * TUNING_SIZE); for (let t = 0; t < TUNINGS; t++) for (let n = 0; n < 128; n++) d[t * TUNING_SIZE + 3 * n] = n; return d; };

/** A pattern as its message has it after the command: number, steps, values a step, loop, twelve characters, then the steps. */
/** (its ROM ID comes last) */
export const PATTERN_SIZE = 278, STEPS = 32, PATTERN_NAME = 8, PATTERN_DATA = 20, PATTERN_LOOP = 6;
export const STEP = { tie: -49, rest: -50, skip: -51, end: -52 };
export function patternParams() {
  const out = [], word = (key, group, label, o, more) => { const p = { key, group, label, ...at(o), ...more }; out.push(p); return p; };
  const step = (i) => PATTERN_DATA + 8 * i;
  // (the unit moves the loop point itself when the end moves, has no page for it and plays every pattern from step 1 again)
  word('loop', 'Pattern', 'Loop point', PATTERN_LOOP, { ...upto(31), num: 783, hidden: true });
  const KEYS_OF = [[STEP.end, 'end'], [STEP.skip, 'skip'], [STEP.rest, 'rest'], [STEP.tie, 'tie'], ...seq(-48, 48).map((n) => [n, n >= 0 ? `+${n}` : String(n)])];
  for (let i = 0; i < STEPS; i++) {
    const o = step(i), g = i < 16 ? 'Steps 01-16' : 'Steps 17-32', key = (d) => wordAt(d, o), W = (k, label, more, test) => { const p = word(`s${i}.${k}`, g, `${digits(i + 1, 2)} ${label[0].toUpperCase()}${label.slice(1)}`, o + 2 * k, { num: 784 + k, step: i, ...more }); return test ? hide(p, test) : p; };
    W(0, 'key', { options: KEYS_OF, control: 'list', help: 'Semitones from the key played' });
    W(1, 'velocity', { ...upto(127), control: 'number', format: (v) => (v ? String(v) : 'ply'), help: '0 (ply): as played' }, (d) => key(d) < -48);
    W(2, 'duration', list(FW.NOTE_VALUES, 1), (d) => key(d) <= STEP.skip); W(3, 'repeat', { options: seq(0, 31).map((n) => [n, `x${n + 1}`]) }, (d) => key(d) <= STEP.skip);
  }
  return out;
}
/** The steps before the first "end". */
const stepsUsed = (d) => { for (let i = 0; i < STEPS; i++) if (wordAt(d, PATTERN_DATA + 8 * i) === STEP.end) return i; return STEPS; };
const STEP_CARD = {
  note: 'Key: semitones up or down from the key played; below -48 a step can tie the note before it on, rest, be skipped, or end the pattern there. Velocity: 0 (ply) plays as hard as the key. Duration: a note value (d dotted, t triplet). Repeat: how often the step plays before the next one.',
  steps: { end: stepsUsed },
};
export const PATTERN_INFO = { 'Steps 01-16': STEP_CARD, 'Steps 17-32': STEP_CARD };
export const patternName = (d) => String.fromCharCode(...Array.from(d.subarray(PATTERN_NAME, PATTERN_NAME + 12), (c) => Math.max(32, c))).trimEnd();
export function setPatternName(d, name) { const s = String(name ?? '').padEnd(12).slice(0, 12); for (let i = 0; i < 12; i++) { const c = s.charCodeAt(i); d[PATTERN_NAME + i] = c >= 32 && c <= 127 ? c : 32; } return d; }
export function initPattern() {
  const d = new Uint8Array(PATTERN_SIZE); setWordAt(d, 2, STEPS); setWordAt(d, 4, 4); setWordAt(d, PATTERN_LOOP, 1); setPatternName(d, 'New pattern');
  for (let i = 0; i < STEPS; i++) [i ? STEP.end : 0, 0, 10, 0].forEach((v, k) => setWordAt(d, PATTERN_DATA + 8 * i + 2 * k, v));
  return d;
}
