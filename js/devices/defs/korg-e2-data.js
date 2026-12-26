// What the Korg electribe 2 and electribe sampler (2014) send and keep: messages, the bytes of a pattern and of the global
// settings, pattern files. From the units' own programs, 2.02 both, run in an emulator (tools/korg/e2).
// docs/devices/korg-electribe2.md.
//
// One pattern: 0x4000 bytes. Head (name, tempo, scale, master effect), 24 motion sequences, 16 parts of 816 bytes (48 bytes of
// settings, then 64 steps of 12 bytes), and the pattern that follows (chain).
import * as N from './korg-e2-names.js';

export const upTo = (n) => Array.from({ length: n }, (_, i) => i);
export const PATTERN = 0x4000, PATTERNS = 250, PARTS = 16, STEPS = 64, MOTIONS = 24, GLOBAL = 256, TICKS = 96, TIE = 127;
const PART = 0x800, PART_SIZE = 816, STEP = 48, SLOT_PART = 0x100, SLOT_DEST = 0x118, SLOT_VALUES = 0x130, CHAIN = 0x3b00, REPEAT = 0x3b02;
export const three = (n) => String(n).padStart(3, '0'), patternLabel = (i) => three(i + 1), partAt = (n) => PART + PART_SIZE * n, stepAt = (n, s) => partAt(n) + STEP + 12 * s;
export const u16 = (d, o) => d[o] | d[o + 1] << 8, put16 = (d, o, v) => { d[o] = v & 255; d[o + 1] = v >> 8 & 255; };
const s8 = (v) => v << 24 >> 24, ascii = (t) => [...t].map((c) => c.charCodeAt(0));

// ------------------------------------------------------------------ 8-bit data in 7-bit bytes: high bits first, then seven values
export function enc(d) {
  const out = new Uint8Array(d.length + Math.ceil(d.length / 7)); let o = 0;
  for (let i = 0; i < d.length; i += 7) { const at = o++; for (let k = 0; k < 7 && i + k < d.length; k++) { out[at] |= d[i + k] >> 7 << k; out[o++] = d[i + k] & 127; } }
  return out;
}
export function dec(b) {
  const out = []; for (let i = 0; i < b.length; i += 8) for (let k = 0; k < 7 && i + 1 + k < b.length; k++) out.push(b[i + 1 + k] | (b[i] >> k & 1) << 7);
  return Uint8Array.from(out);
}

// ------------------------------------------------------------------ messages
export const chOf = (ctx) => (ctx?.channel ?? 0) & 15;
const DATA_AT = { 0x40: 7, 0x4c: 9, 0x51: 7 }, SIZE = { 0x40: PATTERN, 0x4c: PATTERN, 0x51: GLOBAL };
const TAGS = { [PATTERN]: ['PTST', 0x3bfc, 'PTED'], [GLOBAL]: ['GLST', 0xfc, 'GLED'] };
/** Does it carry the marks that the unit checks? */
export const goodBytes = (d) => { const t = TAGS[d?.length]; return !!t && ascii(t[0]).every((c, i) => d[i] === c) && ascii(t[2]).every((c, i) => d[t[1] + i] === c); };

function messages(id) {
  const msg = (ctx, fn, ...rest) => Uint8Array.of(0xf0, 0x42, 0x30 | chOf(ctx), 0, 1, id, fn, ...rest, 0xf7);
  const big = (ctx, fn, head, d) => { const e = enc(d), out = new Uint8Array(8 + head.length + e.length); out.set([0xf0, 0x42, 0x30 | chOf(ctx), 0, 1, id, fn, ...head]); out.set(e, 7 + head.length); out[out.length - 1] = 0xf7; return out; };
  const isOurs = (b) => b?.[0] === 0xf0 && b[1] === 0x42 && (b[2] & 0xf0) === 0x30 && b[3] === 0 && b[4] === 1 && b[5] === id, fnOf = (b) => (isOurs(b) && b.length > 7 ? b[6] : null);
  return {
    isOurs, fnOf, is: (...f) => (b) => f.includes(fnOf(b)),
    /** The bytes that a dump carries; null: damaged. */
    dump: (b) => { const f = fnOf(b), at = DATA_AT[f]; if (!at || b[b.length - 1] !== 0xf7) return null; const d = dec(b.subarray ? b.subarray(at, -1) : b.slice(at, -1)); return d.length === SIZE[f] && goodBytes(d) ? d : null; },
    numberOf: (b) => b[7] | b[8] << 7,
    M: {
      askPattern: (c) => msg(c, 0x10), askStored: (c, i) => msg(c, 0x1c, i & 127, i >> 7), askGlobal: (c) => msg(c, 0x0e),
      pattern: (c, d) => big(c, 0x40, [], d), store: (c, i, d) => big(c, 0x4c, [i & 127, i >> 7], d), global: (c, d) => big(c, 0x51, [], d),
      /** One setting of the pattern being edited. bank 0: the pattern; 0x10 + part; 2 as `kind`: a motion value. */
      set: (c, bank, kind, id2, v) => msg(c, 0x41, bank & 127, bank >> 7, kind, id2, v & 127, v >> 7 & 127, v >> 14 & 127),
      select: (c, i) => { const ch = chOf(c); return Uint8Array.of(0xb0 | ch, 0, 0, 0xb0 | ch, 32, i >> 7, 0xc0 | ch, i & 127); },
    },
  };
}

// ------------------------------------------------------------------ names of values
export const ONOFF = [[0, 'Off'], [1, 'On']];
const words = (l) => l.map((x, i) => [i, x]), KEYS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteName = (v) => `${KEYS[v % 12]}${Math.floor(v / 12) - 1}`, sign = (v) => (v > 0 ? `+${v}` : String(v)), panText = (v) => (v ? `${v < 0 ? 'L' : 'R'}${Math.abs(v)}` : 'Center');
export const gateText = (v) => (v > 96 ? 'TIE' : String(v));
export const BEATS = ['16', '32', '8 Tri', '16 Tri'], PPQ = [4, 8, 3, 6].map((n) => n * TICKS); // (beat 16: four steps a quarter note)
const VOICES = ['Mono1', 'Mono2', 'Poly1', 'Poly2'], MOTION = ['Off', 'Smooth', 'Trigger Hold'];
const MOD_TYPES = N.MOD_SOURCES.flatMap((a) => N.MOD_DESTS.map((b) => `${a} ${b}`));
const sampleStart = (v) => `${Math.floor((v < 64 ? v : 127 - v) * 100 / 64)} % ${v < 64 ? 'FWD' : 'REV'}`;
/** The sampler's oscillators end here; a higher number is a sample. */
export const FIRST_SAMPLE = 18, SAMPLES = 1000, USER_SAMPLE = 500;

/** Settings of a part: key: [label, group, byte, number in message 41 (null: the whole pattern has to go), what]. */
const SIGNED = { signed: true, min: -63, max: 63, format: sign };
const PART_SETTINGS = {
  osc: ['Oscillator', 'Oscillator', 0x08, 0x08, 'osc'], pitch: ['Pitch', 'Oscillator', 0x24, 0x1c, SIGNED], glide: ['Glide', 'Oscillator', 0x25, 0x1d], edit: ['Osc Edit', 'Oscillator', 0x0b, 0x06],
  filter: ['Filter Type', 'Filter', 0x0c, 0x0a, N.FILTERS], cutoff: ['Cutoff', 'Filter', 0x0d, 0x0b], reso: ['Resonance', 'Filter', 0x0e, 0x0c], egint: ['EG Int', 'Filter', 0x0f, 0x0d, SIGNED],
  mod: ['Mod Type', 'Modulation', 0x10, 0x0e, MOD_TYPES], speed: ['Mod Speed', 'Modulation', 0x11, 0x0f], depth: ['Mod Depth', 'Modulation', 0x12, 0x10],
  attack: ['Attack', 'Amp', 0x14, 0x11], decay: ['Decay/Release', 'Amp', 0x15, 0x12], ampeg: ['Amp EG', 'Amp', 0x1a, 0x15, 1], level: ['Level', 'Amp', 0x18, 0x13], pan: ['Pan', 'Amp', 0x19, 0x14, { ...SIGNED, format: panText }],
  ifxon: ['Insert FX', 'Insert FX', 0x20, 0x19, 1], ifx: ['Type', 'Insert FX', 0x21, 0x1a, N.IFX], ifxedit: ['IFX Edit', 'Insert FX', 0x22, 0x1b], send: ['MFX Send', 'Insert FX', 0x1b, 0x16, 1],
  mute: ['Mute', 'Part', 0x01, 0x01, 1], last: ['Last Step', 'Part', 0x00, 0x00, 'last'], voice: ['Voice Assign', 'Part', 0x02, 0x02, VOICES], prio: ['Priority', 'Part', 0x06, null, ['Normal', 'High']],
  motion: ['Motion Seq', 'Part', 0x03, 0x03, MOTION], padvel: ['Trigger Pad Velocity', 'Part', 0x04, 0x04, 1], scale: ['Scale Mode', 'Part', 0x05, 0x05, 1], groove: ['Groove', 'Part', 0x1c, 0x17, N.GROOVES], gdepth: ['Groove Depth', 'Part', 0x1d, 0x18],
  spare: ['Value 0Ah', 'Part', 0x0a, 0x07, 1],
};
// a new type brings its own values for these: they follow it in the same send
const FOLLOW = { osc: ['edit'], mod: ['speed', 'depth'], ifx: ['ifxedit'] };
/** Control changes of a part, on the channel of its number, both ways. */
const CC = { level: 7, pan: 10, reso: 71, decay: 72, attack: 73, cutoff: 74, pitch: 80, glide: 81, edit: 82, egint: 83, depth: 85, speed: 86, ifxedit: 87, ifxon: 104, send: 105 }, BY_CC = new Map(Object.entries(CC).map(([k, v]) => [v, k]));
/** What a motion sequence moves: number in the pattern -> setting. A value is kept as value + 1, 0: none. */
const DESTS = [null, 'spare', 'pitch', 'glide', 'edit', 'cutoff', 'reso', 'egint', 'depth', 'speed', 'level', 'pan', 'attack', 'decay', 'ifxedit', 'mfxx', 'mfxy', 'ifxon', 'send', 'mfxon'];
export const MFX_SLOT = 17, isMfx = (k) => /^mfx/.test(k ?? '');
const MFX_NAMES = { mfxx: 'MFX X', mfxy: 'MFX Y', mfxon: 'MFX On' };

export const nameOf = (d, at = 0x10, n = 16) => { let t = ''; for (let i = 0; i < n && d[at + i]; i++) t += d[at + i] > 31 && d[at + i] < 127 ? String.fromCharCode(d[at + i]) : '_'; return t.trimEnd(); };
export function setName(d, t) { const e = Uint8Array.from(d), s = String(t ?? '').replace(/[^ -~]/g, '_').slice(0, 16).trimEnd(); for (let i = 0; i < 17; i++) e[0x10 + i] = i < s.length ? s.charCodeAt(i) : 0; return e; }
export const tempoOf = (d) => u16(d, 0x22) / 10, bars = (d) => (d[0x25] & 3) + 1, lastOf = (d, n) => d[partAt(n)] & 15 || 16, beatOf = (d) => Math.min(3, d[0x26]), chainOf = (d) => u16(d, CHAIN);

export function initPattern() {
  const d = new Uint8Array(PATTERN); d.set(ascii('PTST')); d.set(ascii('PTED'), 0x3bfc); d.set(ascii('Init'), 0x10); put16(d, 0x22, 1200);
  d[0x25] = 0; d[0x29] = 2; d[0x2a] = 17; d[0x31] = 28; d[0x3d] = 3; d[0x3e] = 112; d[0x3f] = 110; d[0x40] = 1;
  for (const n of upTo(PARTS)) { const p = partAt(n); d[p + 2] = 3; d[p + 3] = d[p + 4] = 1; d[p + 0x0d] = d[p + 0x15] = 127; d[p + 0x11] = 33; d[p + 0x18] = 100; d[p + 0x22] = 20; for (const s of upTo(STEPS)) { const o = stepAt(n, s); d[o + 1] = 72; d[o + 2] = 96; } }
  return d;
}

// ------------------------------------------------------------------ steps
export const notesAt = (d, n, s) => { const o = stepAt(n, s) + 4, l = []; for (let k = 0; k < 4; k++) if (d[o + k]) l.push(d[o + k] - 1 & 127); return l; };
/** A step that sounds: on, with a note. */
export const plays = (d, n, s) => d[stepAt(n, s)] === 1 && notesAt(d, n, s).length > 0;
export const isEmpty = (d) => upTo(PARTS).every((n) => !upTo(16 * bars(d)).some((s) => plays(d, n, s)));
export const patternWord = (d) => [nameOf(d), `${tempoOf(d)} BPM`, isEmpty(d) ? 'empty' : ''].filter(Boolean).join(', ');
const cellKey = (c) => (c ? `${c.notes.join(' ')}/${c.vel}/${c.gate}/${c.trig}` : '');
/** The step as it is heard: its gate, and whether it strikes after a tied step. */
function cellOf(d, n, s) {
  if (!plays(d, n, s)) return null;
  const o = stepAt(n, s), before = s > 0 && plays(d, n, s - 1) && d[stepAt(n, s - 1) + 1] > 96, notes = [...new Set(notesAt(d, n, s))].sort((a, b) => a - b);
  const goesOn = before && !d[o + 3] && notes.join() === [...new Set(notesAt(d, n, s - 1))].sort((a, b) => a - b).join();
  return { notes, vel: d[o + 2] & 127, gate: Math.min(97, d[o + 1]), trig: !goesOn };
}

/** Everything that belongs to one of the two units. which: 'synth' (electribe 2) or 'sampler'. */
export function unitData(which) {
  const S = which === 'sampler', id = S ? 0x24 : 0x23, name = S ? 'electribe sampler' : 'electribe 2', msg = messages(id), { M } = msg, ends = S ? 'e2s' : 'e2';
  const names = { list: null }; // sample value -> name, from an opened card file (korg-e2-pages.js)
  const sampleText = (v) => (v < FIRST_SAMPLE ? N.OSC_SAMPLER[v] : `${three(v + 1)}${names.list?.get(v) ? ` ${names.list.get(v)}` : v >= USER_SAMPLE ? ' User' : ''}`);
  let made = null, madeOf = 0;
  const oscList = () => { if (!S) return OSC; if (madeOf !== names.list) { madeOf = names.list; made = upTo(SAMPLES - 1).map((v) => [v, sampleText(v)]); } return made; };
  const OSC = S ? null : N.OSC_SYNTH.map((x, i) => [i, `${three(i + 1)} ${x}`]), oscText = (v) => (S ? sampleText(v) : N.OSC_SYNTH[v] ?? String(v)), isSample = (v) => S && v >= FIRST_SAMPLE, soundOf = (d, n) => oscText(u16(d, partAt(n) + 8));
  // the sampler has one filter of each kind: it turns the others into these when it takes a pattern
  const settings = { ...PART_SETTINGS, ...(S ? { filter: [...PART_SETTINGS.filter.slice(0, 4), N.FILTERS.map((x, i) => [i, x]).filter(([i]) => [0, 1, 7, 12].includes(i))], spare2: ['Value 26h', 'Part', 0x26, 0x1e] } : {}) };

  /** A pattern as the unit has it once it is the one being edited: MFX On starts as MFX Hold. In a memory it stays as sent. */
  const taken = (d) => { const e = Uint8Array.from(d); e[0x3c] = e[0x41]; if (S) for (const n of upTo(PARTS)) { const o = partAt(n) + 0x0c, v = e[o]; e[o] = v > 16 ? v : v > 11 ? 12 : v > 6 ? 7 : v ? 1 : 0; } return e; };

  // ---------------------------------------------------------------- one setting as messages
  const valueAt = (d, n, key) => { const [, , at, , what] = settings[key], v = d[partAt(n) + at]; return key === 'osc' ? u16(d, partAt(n) + 8) : what?.signed ? s8(v) : v; };
  function partMessages(ctx, d, n, key) {
    if (settings[key][3] === null) return null;
    return [key, ...(FOLLOW[key] ?? [])].map((k) => M.set(ctx, 0x10 | n, 0, settings[k][3], valueAt(d, n, k)));
  }
  /** A motion value alone: the program of both units puts it into sequence 3 (steps 64-127: sequence 4) whatever the message
   *  says (c0042700 hands its table number on as the sequence). The others need the whole pattern. */
  const motionMessage = (ctx, d, k) => (k >= 128 && k < 256 ? [M.set(ctx, 0, 2, k - 128, d[SLOT_VALUES + k])] : null);
  /** live of a parameter -> messages, or null: the whole pattern has to go. */
  const liveOf = (ctx, d, [n, key]) => (n === 'p' ? [M.set(ctx, 0, 0, key[0], key[1](d))] : n === 'm' ? motionMessage(ctx, d, 64 * key[0] + key[1]) : partMessages(ctx, d, n, key));
  /** Part n's setting as its control change, or null. v: as the pattern keeps it. */
  const ccOf = (n, key, v) => (CC[key] === undefined ? null : Uint8Array.of(0xb0 | n, CC[key], settings[key][4]?.signed ? Math.max(1, v + 64) : settings[key][4] === 1 ? (v ? 127 : 0) : v & 127));
  /** A control change heard: into d. -> true when it was a setting. */
  function takeCC(d, ch, cc, v) {
    const key = BY_CC.get(cc); if (!key) return false;
    const [, , at, , what] = settings[key]; d[partAt(ch) + at] = what?.signed ? Math.max(-63, v - 64) & 255 : what === 1 ? (v ? 1 : 0) : v; return true;
  }

  // ---------------------------------------------------------------- motion sequences
  const slotPart = (d, i) => d[SLOT_PART + i], destAt = (d, i) => (d[SLOT_PART + i] ? DESTS[d[SLOT_DEST + i]] ?? null : null), motionAt = (d, i, s) => d[SLOT_VALUES + 64 * i + s] - 1;
  const destLabel = (key) => MFX_NAMES[key] ?? settings[key]?.[0] ?? '?', signedDest = (key) => !!settings[key]?.[4]?.signed;
  const motionName = (d, i) => { const p = slotPart(d, i); return !p ? 'Free' : p === MFX_SLOT ? destLabel(destAt(d, i)) : `Part ${p} ${destLabel(destAt(d, i))}`; };
  const motionText = (key, v) => (v < 0 ? 'None' : signedDest(key) ? (key === 'pan' ? panText : sign)(Math.max(-63, v - 64)) : settings[key]?.[4] === 1 || key === 'mfxon' ? (v ? 'On' : 'Off') : String(v));

  // ---------------------------------------------------------------- settings of a pattern
  const BYTE = { min: 0, max: 127, size: 1 }, half = (group, s) => (s < 32 ? group : `${group} (33-64)`), hiddenStep = (s) => ({ dynamic: (d) => ({ hidden: s >= 16 * bars(d) }) });
  const chainList = [[0, 'Off'], ...upTo(PATTERNS).map((i) => [i + 1, patternLabel(i)])];
  function patternParams() {
    const ps = [], P = (key, label, group, section, o) => ps.push({ key, label, group, section, ...o }), C = 'pattern', one = (cc, of) => ['p', [cc, of]], at = (o) => (d) => d[o];
    P('tempo', 'Tempo', 'Pattern', C, { offset: 0x22, size: 2, min: 200, max: 3000, control: 'knob', unit: 'BPM', format: (v) => (v / 10).toFixed(1), get: (d) => u16(d, 0x22), set: (d, v) => put16(d, 0x22, v), parse: (t) => { const v = parseFloat(String(t).replace(',', '.')); return Number.isFinite(v) ? Math.round(v * 10) : null; }, live: one(0x11, (d) => u16(d, 0x22)) });
    P('swing', 'Swing', 'Pattern', C, { offset: 0x24, size: 1, signed: true, min: -48, max: 48, format: (v) => `${Math.abs(v) === 48 ? sign(v / 48 * 50) : sign(v)} %`, live: one(0x13, (d) => s8(d[0x24])) });
    P('length', 'Length', 'Pattern', C, { offset: 0x25, size: 1, options: upTo(4).map((i) => [i, `${i + 1} (${16 * (i + 1)} steps)`]), relayout: true });
    P('beat', 'Beat', 'Pattern', C, { offset: 0x26, size: 1, options: words(BEATS), help: 'What a step is.', live: one(0x15, at(0x26)) });
    P('key', 'Key', 'Pattern', C, { offset: 0x27, size: 1, options: words(KEYS), live: one(0x16, at(0x27)) });
    P('scaletype', 'Scale', 'Pattern', C, { offset: 0x28, size: 1, options: words(N.SCALES), control: 'list', live: one(0x17, at(0x28)) });
    P('chords', 'Chord Set', 'Pattern', C, { offset: 0x29, size: 1, options: upTo(5).map((i) => [i, String(i + 1)]), live: one(0x18, at(0x29)) });
    P('level', 'Level', 'Pattern', C, { offset: 0x2a, size: 1, min: 0, max: 127, get: (d) => 127 - (d[0x2a] & 127), set: (d, v) => { d[0x2a] = 127 - v; } });
    P('gatearp', 'Gate Arp Pattern', 'Pattern', C, { offset: 0x31, size: 1, min: 0, max: 49, format: (v) => String(v + 1) });
    P('alt13', 'Alternate 13-14', 'Pattern', C, { offset: 0x44, size: 1, options: ONOFF, control: 'switch', help: 'Parts 13 and 14: a note of one stops the other.' });
    P('alt15', 'Alternate 15-16', 'Pattern', C, { offset: 0x45, size: 1, options: ONOFF, control: 'switch', help: 'Parts 15 and 16: a note of one stops the other.' });
    P('chain', 'Chain To', 'Chain', C, { offset: CHAIN, size: 2, options: chainList, control: 'list', get: (d) => chainOf(d), set: (d, v) => put16(d, CHAIN, v), help: 'The pattern that plays next, with Chain Mode on (Global).' });
    P('repeat', 'Chain Repeat', 'Chain', C, { offset: REPEAT, size: 1, min: 1, max: 64, get: (d) => Math.max(1, d[REPEAT]), set: (d, v) => { d[REPEAT] = v; }, help: 'How many times this pattern plays before that.' });
    P('mfx', 'Type', 'Master FX', C, { offset: 0x3d, size: 1, options: words(N.MFX), control: 'list', live: one(0x24, at(0x3d)) });
    P('mfxx', 'X', 'Master FX', C, { offset: 0x3e, ...BYTE, live: one(0x25, at(0x3e)) }); P('mfxy', 'Y', 'Master FX', C, { offset: 0x3f, ...BYTE, live: one(0x26, at(0x3f)) });
    P('mfxon', 'On', 'Master FX', C, { offset: 0x3c, size: 1, options: ONOFF, control: 'switch', live: one(0x23, at(0x3c)), help: 'As a finger on the touch pad. When a pattern is sent or selected, this starts as MFX Hold.' });
    P('mfxhold', 'MFX Hold', 'Master FX', C, { offset: 0x41, size: 1, options: ONOFF, control: 'switch', relayout: true, set: (d, v) => { d[0x41] = v; if (v) d[0x3c] = 1; }, live: one(0x28, at(0x41)) });
    for (const n of upTo(PARTS)) {
      const S1 = `p${n}`, o = partAt(n);
      for (const [key, [label, group, at1, cc, what]] of Object.entries(settings)) {
        const G = group === 'Part' ? `Part ${n + 1}` : `Part ${n + 1} ${group}`, base = { offset: o + at1, ...(cc === null ? {} : { live: [n, key] }) };
        if (what === 'osc') P(S1 + key, S ? 'Sample / Osc' : label, G, S1, { ...base, size: 2, options: S ? upTo(SAMPLES - 1).map((v) => [v, sampleText(v)]) : OSC, control: 'list', relayout: S, get: (d) => u16(d, o + at1), set: (d, v) => put16(d, o + at1, v), ...(S ? { dynamic: () => ({ options: oscList() }), help: '019-500: factory samples. 501-999: your own (page Samples).' } : {}) });
        else if (what === 'last') P(S1 + key, label, G, S1, { ...base, size: 1, options: [...upTo(15).map((i) => [i + 1, String(i + 1)]), [0, '16']], help: 'The part starts again after this step of each bar.' });
        else if (what === 1) P(S1 + key, label, G, S1, { ...base, size: 1, options: ONOFF, control: 'switch', ...(key === 'spare' ? { help: 'The unit keeps it and shows it nowhere.' } : key === 'scale' ? { help: 'The keys play notes of the scale.' } : {}) });
        else if (Array.isArray(what)) P(S1 + key, label, G, S1, { ...base, size: 1, options: Array.isArray(what[0]) ? what : words(what), ...(what.length > 6 ? { control: 'list' } : {}), ...(key === 'motion' ? { help: 'Smooth: values glide. Trigger Hold: a note takes the value of its step.' } : {}) });
        else P(S1 + key, label, G, S1, { ...base, ...BYTE, ...(what ?? {}), ...(key === 'edit' && S ? { dynamic: (d) => (isSample(u16(d, o + 8)) ? { label: 'Start Point', format: sampleStart } : {}) } : key === 'decay' && S ? { dynamic: (d) => (isSample(u16(d, o + 8)) ? { label: 'Gate Time' } : {}) } : key === 'spare2' ? { help: 'The unit keeps it and shows it nowhere.' } : {}) });
      }
      for (const s of upTo(STEPS)) {
        const a = stepAt(n, s), G = half(`Steps Part ${n + 1}`, s), T = `Step ${s + 1}`;
        P(`${S1}on${s}`, T, G, S1, { offset: a, size: 1, options: ONOFF, set: (d, v) => { d[a] = v; if (v && !d[a + 4]) { d[a + 4] = 61; d[a + 3] = 1; } }, get: (d) => d[a] & 1, ...hiddenStep(s) });
        for (const k of upTo(4)) P(`${S1}n${k}s${s}`, `${T} Note ${k + 1}`, G, S1, { offset: a + 4 + k, size: 1, min: k ? 0 : 1, max: 128, format: (v) => (v ? noteName(v - 1) : '-'), ...hiddenStep(s) });
        P(`${S1}gate${s}`, `${T} Gate`, G, S1, { offset: a + 1, size: 1, min: 0, max: 97, format: gateText, get: (d) => Math.min(97, d[a + 1]), set: (d, v) => { d[a + 1] = v > 96 ? TIE : v; }, ...hiddenStep(s) });
        P(`${S1}vel${s}`, `${T} Velocity`, G, S1, { offset: a + 2, size: 1, min: 1, max: 127, ...hiddenStep(s) });
        P(`${S1}trig${s}`, `${T} Trigger`, G, S1, { offset: a + 3, size: 1, options: ONOFF, ...hiddenStep(s) });
      }
    }
    for (const i of upTo(MOTIONS)) {
      const S1 = `m${i >> 3}`, G = `Motion ${i + 1}`;
      P(`mo${i}part`, 'Part', G, S1, { offset: SLOT_PART + i, size: 1, options: [[0, 'Free'], ...upTo(PARTS).map((n) => [n + 1, `Part ${n + 1}`]), [MFX_SLOT, 'Master FX']], relayout: true, set: (d, v) => { d[SLOT_PART + i] = v; if (v && isMfx(DESTS[d[SLOT_DEST + i]]) !== (v === MFX_SLOT) || v && !DESTS[d[SLOT_DEST + i]]) d[SLOT_DEST + i] = DESTS.indexOf(v === MFX_SLOT ? 'mfxx' : 'cutoff'); if (!v) d[SLOT_DEST + i] = 0; } });
      P(`mo${i}dest`, 'Setting', G, S1, { offset: SLOT_DEST + i, size: 1, options: DESTS.map((k, j) => [j, k ? destLabel(k) : '-']), relayout: true, dynamic: (d) => ({ hidden: !slotPart(d, i), options: DESTS.map((k, j) => [j, k ? destLabel(k) : '-']).filter(([j]) => j && isMfx(DESTS[j]) === (slotPart(d, i) === MFX_SLOT)) }), help: 'What this sequence moves. One setting goes in one sequence only.' });
      for (const s of upTo(STEPS)) P(`mo${i}v${s}`, `Step ${s + 1}`, half(G, s), S1, { offset: SLOT_VALUES + 64 * i + s, size: 1, min: -1, max: 127, get: (d) => Math.min(127, motionAt(d, i, s)), set: (d, v) => { d[SLOT_VALUES + 64 * i + s] = v + 1; }, live: ['m', [i, s]], dynamic: (d) => ({ hidden: !slotPart(d, i) || s >= 16 * bars(d), format: (v) => motionText(destAt(d, i), v) }) });
    }
    return ps;
  }

  // ---------------------------------------------------------------- pattern <-> the shared groove model (a step: TICKS)
  const modelParts = (d) => upTo(PARTS).map((n) => ({ key: `p${n}`, label: d ? `${n + 1} ${soundOf(d, n)}` : `Part ${n + 1}`, kind: 'melodic', channel: n, range: [0, 127] }));
  /** Notes of the pattern; tied steps are one long note. */
  function notesOf(d) {
    const out = [];
    for (const n of upTo(PARTS)) {
      let long = null;
      for (const s of upTo(16 * bars(d))) {
        const c = cellOf(d, n, s); if (!c) { long = null; continue; }
        const gate = c.gate > 96 ? TICKS : Math.max(1, c.gate);
        if (long && !c.trig) for (const e of long) e.gate += gate;
        else { long = c.notes.map((note) => ({ part: `p${n}`, tick: s * TICKS, note, vel: Math.max(1, c.vel), gate })); out.push(...long); }
      }
    }
    return out;
  }
  function toModel(d) {
    const events = notesOf(d);
    for (const i of upTo(MOTIONS)) { const p = slotPart(d, i); if (p && destAt(d, i)) for (const s of upTo(16 * bars(d))) { const v = motionAt(d, i, s); if (v >= 0) events.push({ part: p === MFX_SLOT ? 'p0' : `p${p - 1}`, tick: s * TICKS, ctl: `m${i}`, value: Math.min(127, v) }); } }
    return { name: nameOf(d), ppq: PPQ[beatOf(d)], timeSig: beatOf(d) === 2 ? [3, 4] : [4, 4], tempo: tempoOf(d), swing: 0.5 + Math.max(0, s8(d[0x24])) / 200, length: 16 * bars(d) * TICKS, parts: modelParts(d), events, dests: upTo(MOTIONS).map((i) => (slotPart(d, i) ? { part: slotPart(d, i), key: destAt(d, i) } : null)), looks: { data: d }, bar: 16 * TICKS };
  }
  /** Notes -> the steps of each part: Map `${part}/${step}` -> { notes, vel, gate, trig }. more: notes that no step has room for. */
  function cellsOf(events, steps) {
    const cells = new Map(); let more = 0, other = 0;
    const byStart = new Map();
    for (const e of events) if (e.ctl === undefined && e.note !== undefined) {
      const n = Number(/^p(\d+)$/.exec(e.part)?.[1] ?? -1), s = Math.floor(e.tick / TICKS + 0.001); if (n < 0 || n >= PARTS) { other++; continue; } if (s < 0 || s >= steps) continue;
      const k = `${n}/${s}`, l = byStart.get(k) ?? []; if (l.some((x) => x.note === e.note)) continue; if (l.length < 4) l.push(e); else more++; byStart.set(k, l);
    }
    const starts = (n, s) => byStart.has(`${n}/${s}`);
    for (const [k, l] of byStart) {
      const [n, s0] = k.split('/').map(Number), notes = l.map((e) => Math.max(0, Math.min(127, e.note))).sort((a, b) => a - b), vel = Math.max(1, Math.min(127, Math.max(...l.map((e) => e.vel ?? 96))));
      for (let left = Math.max(...l.map((e) => e.gate ?? TICKS * 0.75)), s = s0; left > 0 && s < steps && (s === s0 || !starts(n, s)); s++, left -= TICKS) cells.set(`${n}/${s}`, { notes, vel, gate: left > TICKS ? 97 : Math.max(1, Math.round(left)), trig: s === s0 });
    }
    // a note that reaches the next note without a gap
    for (const [k, c] of cells) { const [n, s] = k.split('/').map(Number); if (c.gate > 96 && !cells.has(`${n}/${s + 1}`)) c.gate = 96; }
    return { cells, more, other };
  }
  /** The groove pattern back into the bytes: only steps that differ change. more: notes left out of chords; other: notes of no part. */
  function fromModel(p, d0) {
    let d = Uint8Array.from(d0);
    if (Math.abs((p.tempo ?? tempoOf(d)) - tempoOf(d)) > 0.0501) put16(d, 0x22, Math.round(Math.max(20, Math.min(300, p.tempo)) * 10));
    const n0 = bars(d), count = Math.max(1, Math.min(4, Math.ceil((p.length ?? n0 * 16 * TICKS) / (16 * TICKS)))), steps = 16 * count;
    d[0x25] = count - 1;
    const now = cellsOf(p.events, steps), was = cellsOf(notesOf(d), steps);
    for (const n of upTo(PARTS)) for (const s of upTo(steps)) {
      const c = now.cells.get(`${n}/${s}`) ?? null, o = stepAt(n, s); if (cellKey(c) === cellKey(was.cells.get(`${n}/${s}`) ?? null)) continue;
      if (!c) { d[o] = d[o + 3] = 0; continue; }
      d[o] = 1; d[o + 1] = c.gate > 96 ? TIE : c.gate; d[o + 2] = c.vel; d[o + 3] = c.trig ? 1 : 0; for (const k of upTo(4)) d[o + 4 + k] = c.notes[k] === undefined ? 0 : c.notes[k] + 1;
    }
    const ctl = new Map(); for (const e of p.events) if (e.ctl !== undefined) ctl.set(`${e.ctl}/${Math.floor(e.tick / TICKS + 0.001)}`, e.value);
    for (const i of upTo(MOTIONS)) if (slotPart(d, i) && destAt(d, i)) for (const s of upTo(steps)) { const v = ctl.get(`m${i}/${s}`), a = SLOT_VALUES + 64 * i + s, next = v === undefined ? 0 : Math.max(0, Math.min(127, Math.round(v))) + 1; if (Math.min(128, d[a]) !== next) d[a] = next; }
    return { data: d, more: now.more, other: now.other };
  }
  /** The rows under the notes of a part: its motion sequences; those of the master effect are with part 1. */
  const controls = (p, part) => { const key = part?.key ?? part; return (p?.dests ?? []).flatMap((x, i) => (!x?.key || key && key !== (x.part === MFX_SLOT ? 'p0' : `p${x.part - 1}`) ? [] : [{ key: `m${i}`, label: destLabel(x.key), min: 0, max: 127, format: (v) => motionText(x.key, v) }])); };
  /** a -> b as single settings, when they can carry every difference (at most `most`); else null. */
  function changesOf(ctx, a, b, most = 24) {
    const out = []; let rest = 0;
    for (let i = 0; i < PATTERN; i++) if (a[i] !== b[i]) { if (i >= SLOT_VALUES && i < SLOT_VALUES + 64 * MOTIONS) { const m = motionMessage(ctx, b, i - SLOT_VALUES); if (!m) return null; out.push(...m); } else if (i === 0x22 || i === 0x23) rest = 1; else return null; if (out.length > most) return null; }
    if (rest) out.push(M.set(ctx, 0, 0, 0x11, u16(b, 0x22)));
    return out;
  }

  // ---------------------------------------------------------------- global settings
  const G1 = (key, label, group, offset, o) => ({ key, label, group, offset, size: 1, ...(Array.isArray(o) ? { options: words(o) } : o) }), OO = ['Off', 'On'];
  const GLOBAL_PARAMS = [
    G1('clock', 'Clock Mode', 'MIDI and sync', 0x28, { options: words(['Internal', 'Auto', 'External USB', 'External MIDI', 'External Sync']), help: 'Auto: follows Start, Stop and clock from MIDI when they come in.' }),
    G1('channel', 'MIDI Channel', 'MIDI and sync', 0x29, { options: upTo(16).map((c) => [c, String(c + 1)]), readOnly: true, help: 'For pattern changes and this editor. Set it on the unit: it keeps its own when it takes these settings.' }),
    G1('rx', 'MIDI RX Filter', 'MIDI and sync', 0x2b, { options: words(['Off', 'Short', 'Short + Program']), help: 'What the unit ignores. Short: notes and knobs. This editor needs Off.' }),
    G1('tx', 'MIDI TX Filter', 'MIDI and sync', 0x2a, { options: words(['Off', 'Short', 'Short + Program']), help: 'What the unit does not send.' }),
    G1('polarity', 'Sync Polarity', 'MIDI and sync', 0x11, ['Hi', 'Lo']), G1('syncunit', 'Sync Unit', 'MIDI and sync', 0x12, ['1 Step', '2 Steps']),
    G1('metronome', 'Metronome', 'Playing', 0x10, ['Off', 'Rec 0', 'Rec 1', 'Rec 2', 'On']), G1('ptnlock', 'Pattern Change Lock', 'Playing', 0x13, OO), G1('tempolock', 'Tempo Lock', 'Playing', 0x24, OO), G1('chainmode', 'Chain Mode', 'Playing', 0x1f, OO),
    G1('velocity', 'Velocity Curve', 'Playing', 0x1b, ['Heavy', 'Normal', 'Light', 'Const96']), G1('knob', 'Knob Mode', 'Playing', 0x1c, ['Jump', 'Catch', 'Value Scale']), G1('trigger', 'Trigger Mode', 'Playing', 0x1d, ['Normal', 'Seq 1st', 'Seq Play']), G1('touch', 'Touch Scale Range', 'Playing', 0x26, { options: upTo(4).map((i) => [i, `${i + 1} Oct`]) }),
    G1('thru', 'Audio In Thru', 'Unit', 0x14, OO), G1('contrast', 'LCD Contrast', 'Unit', 0x1e, { min: 18, max: 32, format: (v) => String(v - 17), readOnly: true, help: 'Set it on the unit: it keeps its own.' }), G1('battery', 'Battery Type', 'Unit', 0x20, ['Ni-MH', 'Alkaline']), G1('off', 'Auto Power Off', 'Unit', 0x21, ['Disable', '4 Hours']), G1('save', 'Power Save', 'Unit', 0x25, ['Disable', 'Auto', 'Enable']),
    ...upTo(64).map((i) => ({ key: `set${i}`, label: `Pad ${i % 16 + 1}`, group: `Pattern Set ${(i >> 4) + 1}`, section: 'sets', offset: 0x78 + i, size: 1, options: upTo(PATTERNS).map((n) => [n, patternLabel(n)]), control: 'list' })),
  ];
  function initGlobal() { const d = new Uint8Array(GLOBAL); d.set(ascii('GLST')); d[5] = 1; d.set(ascii('GLED'), 0xfc); d[0x1b] = 1; d[0x1e] = 25; d[0x21] = 1; d[0x25] = 1; for (const i of upTo(64)) d[0x78 + i] = i; return d; }

  // ---------------------------------------------------------------- files of the memory card
  const HEAD = 0x100, FIRST = 0x10100, head = () => { const h = new Uint8Array(HEAD).fill(255); h.fill(0, 0, 0x24); h.set(ascii('KORG')); h.set(ascii(S ? 'e2sampler' : 'electribe'), 0x10); h[0x20] = 1; return h; };
  const file = {
    one: `.${ends}pat`, all: `.${ends}allpat`,
    isOurs: (b) => b?.length > HEAD && nameOf(b, 0) === 'KORG' && nameOf(b, 0x10) === (S ? 'e2sampler' : 'electribe'),
    /** -> { patterns: [bytes], global } or null. */
    open(b) {
      if (!file.isOurs(b)) return null;
      if (b.length === HEAD + PATTERN) { const d = b.slice(HEAD); return goodBytes(d) ? { patterns: [d], global: null } : null; }
      if (b.length !== FIRST + PATTERNS * PATTERN) return null;
      const g = b.slice(HEAD, HEAD + GLOBAL), patterns = upTo(PATTERNS).map((i) => b.slice(FIRST + i * PATTERN, FIRST + (i + 1) * PATTERN));
      return patterns.every(goodBytes) ? { patterns, global: goodBytes(g) ? g : null } : null;
    },
    buildOne: (d) => { const out = new Uint8Array(HEAD + PATTERN); out.set(head()); out.set(d, HEAD); return out; },
    buildAll: (patterns, global) => { const out = new Uint8Array(FIRST + PATTERNS * PATTERN).fill(255); out.set(head()); out.set(global, HEAD); patterns.forEach((d, i) => out.set(d, FIRST + i * PATTERN)); return out; },
  };
  return {
    which, S, id, name, full: `Korg ${name}`, ...msg, settings, PATTERN_PARAMS: patternParams(), GLOBAL_PARAMS, KEPT: [0x1e, 0x29], initGlobal, liveOf, ccOf, takeCC, changesOf, soundOf, oscText, isSample, names, valueAt, taken,
    slotPart, destAt, motionAt, motionName, motionText, destLabel, modelParts, toModel, fromModel, controls, half, file,
  };
}
