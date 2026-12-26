// The program and the global settings of the Korg NTS-3 kaoss pad kit (docs/devices/korg-nts3.md). From Korg's MIDI implementation 1.00 and owner's manual.
// Numbers have their low byte first, as in the programs of its sister NTS-1 mkII and in the heads of its user units.
// An effect is 12 bytes: who made it, its number, its version; the unit's own have FF for the first and the last.
import { crc32 } from './korg-logue-units.js';
import { headOf2, shown2, PLATFORMS, TYPE } from './korg-logue-units2.js';
import { unitsOf } from './korg-prologue-units.js';

export const NAME = 'NTS-3', PRODUCT = 0x72, SIZE = 504, GLOBAL_SIZE = 32, FX = 4, SETTINGS = 8, TOP = 1023, PROGRAMS = 200, USER_SLOTS = 50;
export const upTo = (n) => Array.from({ length: n }, (_, i) => i);
const list = (l) => l.map((x, i) => [i, x]), FILTER = 'Cutoff,Resonance,LFO Rate,LFO Sync,LFO Depth,LFO Wave,Poles,Dry/Wet', ECHO = 'Time,Sync,Input,Feedback,High Damp,Spread,Dry/Wet', ROOM = 'Time,Depth,Tone,Dry/Wet', CLIP = 'Gain,Tone,Dry/Wet,Output';
/** The effects of the unit itself in the order of its list, with their settings; Silent stands behind the user effects. */
export const EFFECTS = [
  ['LPF', FILTER], ['BPF', FILTER], ['HPF', FILTER], ['EQ3', 'Low,Mid,High,LM Xover,MH Xover,Scale'], ['Isolator', 'Band,Mode,Output,LM Xover,MH Xover,Dry/Wet'],
  ['Chorus', 'Rate,Depth,Delay,Stereo,Dry/Wet'], ['Ensemble', 'Rate,Depth,Dry/Wet'], ['Flanger', 'Rate,Depth,Delay,Feedback,Polarity,Stereo,Dry/Wet'], ['Phaser', 'Rate,Depth,Feedback,Polarity,Stereo,Dry/Wet'], ['Tremolo', 'Rate,Sync,Wave,Shape,Dry/Wet'], ['Auto Pan', 'Rate,Sync,Wave,Shape,Dry/Wet'],
  ['Delay', ECHO], ['Ping Pong Delay', ECHO], ['High Pass Delay', 'Time,Sync,Input,Feedback,Cutoff,Spread,Dry/Wet'], ['Tape Echo', 'Time,Sync,Input,Feedback,Mod Depth,High Damp,Dry/Wet'],
  ['Hall Reverb', ROOM], ['Room Reverb', ROOM], ['Space Reverb', ROOM], ['Riser Reverb', ROOM], ['Submarine Reverb', ROOM],
  ['Looper', 'Note,FwdBwd,Speed,Dry/Wet'], ['Grain Shifter', 'Grain,Cycle,Dry/Wet'], ['Vinyl Break', 'Speed,Scratch,Dry/Wet'], ['Pitch Shifter', 'Shift,Mode,Dry/Wet'], ['Ring Modulator', 'Freq,Tone,Dry/Wet'],
  ['Decimator', 'Sample,Bit,Tone,Dry/Wet'], ['Soft Clip', CLIP], ['Hard Clip', CLIP], ['Sine Fold', CLIP], ['Fuzz', 'Tone,Depth,Gain'], ['Compressor', 'Threshold,Ratio,Attack,Release,Output,Makeup,Dry/Wet'], ['Limiter', 'Gain,Knee,Ceiling,Dry/Wet'],
  ['OSC Sustain', 'Pitch,Wave,Release,NoiseMix,Dry/Wet'], ['OSC Drop', 'Pitch,Wave,Release,Drop,Dry/Wet'], ['OSC Wobble', 'Pitch,Wave,LFO Rate,LFO Depth,LFO Wave,Dry/Wet'], ['Silent', ''],
].map(([name, s]) => ({ name, settings: s ? s.split(',') : [] }));
export const SILENT = EFFECTS.length - 1, ROUTINGS = ['Serial', 'SerPar', 'ParSer', '1 Para', '2 by 2', '3 to 1'], ASSIGNS = ['None', 'X', 'Y', 'Depth'], CURVES = ['Linear', 'Exp', 'Log', 'Toggle', 'Min clip', 'Max clip'];
/** The signal's way for each routing: chains in parallel, then what follows them. before / lanes / after hold the numbers of the effects. */
export const WAYS = [{ before: [0, 1, 2, 3] }, { before: [0, 1], lanes: [[2], [3]] }, { lanes: [[0], [1]], after: [2, 3] }, { lanes: [[0, 1, 2], [3]] }, { lanes: [[0, 1], [2, 3]] }, { lanes: [[0], [1], [2]], after: [3] }];

const u16 = (d, o) => d[o] | d[o + 1] << 8, s16 = (d, o) => (u16(d, o) << 16) >> 16, u32 = (d, o) => (u16(d, o) | d[o + 2] << 16 | d[o + 3] << 24) >>> 0, put16 = (d, o, v) => { d[o] = v & 255; d[o + 1] = v >> 8 & 255; };
const text = (d, o, n) => { const l = [...d.subarray(o, o + n)], end = l.indexOf(0); return String.fromCharCode(...(end < 0 ? l : l.slice(0, end)).filter((c) => c > 31 && c < 127)).trim(); };
export const fxAt = (k) => 32 + 116 * k;
const settingAt = (k, i) => fxAt(k) + 52 + 8 * i, flat = (t) => String(t).toLowerCase().replace(/[^a-z0-9]/g, ''), NAMES = new Map(EFFECTS.map((e, i) => [flat(e.name), i]));

// ---------------------------------------------------------------- effects: the unit's own, or a user unit
const USER = 1000;
/** The value of a user effect in a list: from who made it, its number and its version, so it stays the same in another slot. */
export const userValue = (id) => USER + crc32(Uint8Array.from(id).subarray(0, 12)) % 1000000;
export const typeOf = (d, k) => { const o = fxAt(k); return u32(d, o) === 0xffffffff ? NAMES.get(flat(text(d, o + 12, 20))) ?? Math.min(SILENT, u32(d, o + 4)) : userValue(d.subarray(o, o + 12)); };
export const typeName = (d, k) => { const v = typeOf(d, k); return v < USER ? EFFECTS[v].name : text(d, fxAt(k) + 12, 20) || 'User effect'; };
export const loaded = (ctx) => Object.entries(unitsOf(ctx)?.fx ?? {}).map(([slot, u]) => ({ ...u, slot: Number(slot), value: u.id ? userValue(u.id) : null })).sort((a, b) => a.slot - b.slot);
/** The number of an effect in the unit's list, and how long the list is; null: the loaded effects were not read, so nobody knows. */
export function numberOf(v, ctx) {
  if (!unitsOf(ctx)) return null; const mine = loaded(ctx), total = EFFECTS.length + mine.length; if (v < USER) return { n: v === SILENT ? total - 1 : v, total };
  const at = mine.findIndex((u) => u.value === v); return at < 0 ? null : { n: SILENT + at, total };
}
const put = (d, o, s) => { put16(d, o, s.value); put16(d, o + 2, s.min); put16(d, o + 4, s.max); d[o + 6] = s.assign; d[o + 7] = s.curve; };
/** Writes an effect into block k with a plain start for its settings: a user unit brings its own; those of the unit's effects are not known, so the first two lie on the pad and the mix on DEPTH. */
export function setType(d, k, v, ctx) {
  const o = fxAt(k), e = EFFECTS[v], u = e ? null : loaded(ctx).find((x) => x.value === v); if (!e && !u) return;
  if (e) { d.fill(255, o, o + 12); d.set([v, 0, 0, 0], o + 4); } else d.set(u.id, o);
  d.fill(0, o + 12, o + 32); [...(e ?? u).name].slice(0, 19).forEach((c, i) => { d[o + 12 + i] = c.charCodeAt(0) & 127; });
  upTo(SETTINGS).forEach((i) => { const name = e?.settings[i]; put(d, settingAt(k, i), u ? u.maps?.[i] ?? { value: 0, min: 0, max: 0, assign: 0, curve: 0 } : { value: name ? 512 : 0, min: 0, max: name ? TOP : 0, assign: !name ? 0 : name === 'Dry/Wet' ? 3 : i < 2 ? i + 1 : 0, curve: 0 }); });
  masks(d, k);
}
/** Which settings the pad and DEPTH move: a bit for each, from what the settings say. */
function masks(d, k) { [[3, 38], [1, 40], [2, 42]].forEach(([a, at]) => put16(d, fxAt(k) + at, upTo(SETTINGS).reduce((m, i) => m | (d[settingAt(k, i) + 6] === a ? 1 << i : 0), 0))); }
/** What setting i of block k is: { name, unit } ; null: this effect has fewer. unit: the setting of a user effect with its range. */
export function settingOf(d, k, i, ctx) {
  const v = typeOf(d, k); if (v < USER) return EFFECTS[v].settings[i] ? { name: EFFECTS[v].settings[i] } : null;
  const l = loaded(ctx).find((u) => u.value === v)?.params; return !l ? { name: `Setting ${i + 1}` } : l[i]?.name ? { name: l[i].name, unit: l[i] } : null;
}

// ---------------------------------------------------------------- the program
const word = { size: 2, littleEndian: true }, percent = (v) => `${(v / 10.23).toFixed(1)}%`, typed = (t) => { const v = Number.parseFloat(String(t)); return Number.isFinite(v) ? Math.max(0, Math.min(TOP, Math.round(v * 10.23))) : null; };
const db = (v) => { const x = v / TOP * 24 - 12; return `${x > 0.049 ? '+' : ''}${(Math.abs(x) < 0.05 ? 0 : x).toFixed(1)} dB`; }, sect = (k) => `fx${k + 1}`;
const bit = (key, label, group, section, offset, n, names, more) => ({ key, label, group, section, offset, size: 1, options: list(names), get: (d) => d[offset] >> n & 1, set: (d, v) => { d[offset] = d[offset] & ~(1 << n) | (v ? 1 << n : 0); }, ...more });
const ON = ['Off', 'On'], cc2 = (msb) => [msb, msb + 32];
const RAW = 'As the program holds it: what the display shows for it is not known.';
function setting(k, i) {
  const o = settingAt(k, i), group = `Setting ${i + 1}`, section = sect(k), key = (s) => `f${k + 1}s${i + 1}${s}`;
  const amount = (s, label, at) => ({
    key: key(s), label, group, section, offset: o + at, ...word, signed: true, min: -TOP, max: TOP, control: 'number',
    dynamic: (d, ctx) => { const x = settingOf(d, k, i, ctx), u = x?.unit; return !x ? { hidden: true } : !u ? { help: RAW } : u.type === TYPE.onOff ? { options: list(ON) } : { min: u.min, max: u.max, format: (v) => shown2(u, v) }; },
  });
  const here = (more) => (d, ctx) => (settingOf(d, k, i, ctx) ? more?.(d, ctx) ?? {} : { hidden: true });
  return [
    { key: key('n'), label: 'Name', group, section, offset: o, size: 1, readOnly: true, generator: false, options: [[0, `Setting ${i + 1}`]], get: () => 0, set: () => {}, dynamic: here((d, ctx) => ({ options: [[0, settingOf(d, k, i, ctx).name]] })) },
    { key: key('a'), label: 'Moved by', group, section, offset: o + 6, size: 1, options: list(ASSIGNS), get: (d) => Math.min(3, d[o + 6]), set: (d, v) => { d[o + 6] = v; masks(d, k); }, help: 'What moves this setting from Min to Max: the pad left to right (X), the pad up (Y), or FX DEPTH. None: it stays at Value.', dynamic: here() },
    amount('v', 'Value', 0), amount('l', 'Min', 2), amount('h', 'Max', 4),
    { key: key('c'), label: 'Curve', group, section, offset: o + 7, size: 1, options: list(CURVES), get: (d) => Math.min(5, d[o + 7] & 127), set: (d, v) => { d[o + 7] = d[o + 7] & 128 | v; }, dynamic: here() },
    { key: key('p'), label: 'Polarity', group, section, offset: o + 7, size: 1, options: list(['Unipolar', 'Bipolar']), get: (d) => d[o + 7] >> 7, set: (d, v) => { d[o + 7] = d[o + 7] & 127 | (v ? 128 : 0); }, dynamic: here() },
  ];
}
function block(k) {
  const o = fxAt(k), section = sect(k), pos = (key, label, at, msb, help) => ({ key: `f${k + 1}${key}`, label, group: 'Pad', section, offset: o + at, ...word, min: 0, max: TOP, control: 'knob', format: percent, parse: typed, cc: cc2(msb), help });
  return [
    { key: `f${k + 1}type`, label: 'Type', group: 'Effect', section, offset: o, size: 1, fx: k, relayout: true, cc: [80 + k], options: EFFECTS.map((e, i) => [i, e.name]), get: (d) => typeOf(d, k), set: (d, v) => setType(d, k, v),
      dynamic: (d, ctx) => {
        const now = typeOf(d, k), mine = loaded(ctx).filter((u) => u.id), own = EFFECTS.map((e, i) => [i, e.name]), options = [...own.slice(0, SILENT), ...mine.map((u) => [u.value, `User ${u.slot + 1}: ${u.name}`]), own[SILENT]];
        if (now >= USER && !mine.some((u) => u.value === now)) options.push([now, `User: ${typeName(d, k)}`]); return { options: options.filter(([v], i) => options.findIndex(([w]) => w === v) === i), set: (x, v) => setType(x, k, v, ctx) };
      } },
    bit(`f${k + 1}on`, 'On', 'Effect', section, o + 32, 0, ON, { cc: [106 + 4 * k] }),
    { key: `f${k + 1}in`, label: 'Input', group: 'Effect', section, offset: o + 33, size: 1, options: list(['Stereo', 'Mid', 'Side']) },
    { key: `f${k + 1}gain`, label: 'Output Gain', group: 'Effect', section, offset: o + 36, ...word, min: 0, max: TOP, control: 'knob', format: db, parse: (t) => { const v = Number.parseFloat(String(t)); return Number.isFinite(v) ? Math.max(0, Math.min(TOP, Math.round((v + 12) / 24 * TOP))) : null; }, help: 'Module common parameter Out Gain' },
    bit(`f${k + 1}rel`, 'Release Mode', 'Release', section, o + 32, 3, ['Thru', 'Silent'], { help: 'What comes out while nobody touches the pad: the dry signal, or silence.' }),
    { key: `f${k + 1}time`, label: 'Release Time', group: 'Release', section, offset: o + 34, ...word, min: 0, max: TOP, control: 'knob', help: 'How slowly the effect fades after the pad is let go' },
    pos('x', 'X', 46, 16 + 4 * k, 'Where the effect stands on the pad, left to right'), pos('y', 'Y', 48, 17 + 4 * k, 'Where the effect stands on the pad, bottom to top'), pos('d', 'Depth', 44, 18 + 4 * k, 'Where FX DEPTH stands for this effect'),
    bit(`f${k + 1}hold`, 'Pad Freeze', 'Pad', section, o + 32, 1, ON, { cc: [105 + 4 * k], help: 'Keeps the effect at X and Y' }), bit(`f${k + 1}dhold`, 'Depth Freeze', 'Pad', section, o + 32, 2, ON),
    ...upTo(SETTINGS).flatMap((i) => setting(k, i)),
  ];
}
export const PROGRAM = [{ key: 'routing', label: 'Routing', group: 'Program', section: 'program', offset: 29, size: 1, options: list(ROUTINGS) }, ...upTo(FX).flatMap(block)];
export const BY_KEY = new Map(PROGRAM.map((p) => [p.key, p]));
export const putValue = (d, key, v) => { const p = BY_KEY.get(key); if (p.set) p.set(d, v); else if (p.size === 2) put16(d, p.offset, v); else d[p.offset] = v; return d; };
export const getValue = (d, key) => { const p = BY_KEY.get(key); return p.get ? p.get(d) : p.size !== 2 ? d[p.offset] : p.signed ? s16(d, p.offset) : u16(d, p.offset); };

const is = (d, o, t) => [...t].every((c, i) => d[o + i] === c.charCodeAt(0));
export const isProgram = (d) => d?.length === SIZE && is(d, 0, 'PROG') && is(d, SIZE - 4, 'PRED'), isGlobal = (d) => d?.length === GLOBAL_SIZE && is(d, 0, 'GLOB') && is(d, GLOBAL_SIZE - 4, 'GLED');
const NAME_OK = /^[ \-0-9A-Z_a-z]$/;
export const nameAt = (d) => text(d, 12, 16), setName = (d, t) => { const l = [...String(t)].filter((c) => NAME_OK.test(c)).slice(0, 16); upTo(16).forEach((i) => { d[12 + i] = l[i]?.charCodeAt(0) ?? 0; }); return d; };
export const nameField = { length: 16, allow: (c) => NAME_OK.test(typeof c === 'number' ? String.fromCharCode(c) : c), get: nameAt, set: setName, help: 'Up to 16 characters: letters, digits, space, - and _.' };
export function initProgram(name = 'Init') {
  const d = new Uint8Array(SIZE); d.set([80, 82, 79, 71, 0, 0, 1, 0]); d.set([80, 82, 69, 68], SIZE - 4); setName(d, name);
  [0, 11, 15, 5].forEach((t, k) => { setType(d, k, t); d[fxAt(k) + 32] = k ? 0 : 1; for (const s of ['gain', 'x', 'y', 'd']) putValue(d, `f${k + 1}${s}`, 512); }); return d;
}

// ---------------------------------------------------------------- live messages: [controller, value] pairs
/** What goes as controllers: the places on the pad with their exact values (low bits first), and the switch. null: only in the whole program. */
export function messagesFor(p, v) {
  if (!p.cc || p.fx !== undefined || p.key.endsWith('hold')) return null;
  return p.options ? [[p.cc[0], v ? 127 : 0]] : [[p.cc[1], (v & 7) << 4], [p.cc[0], v >> 3]];
}
const BY_CC = new Map(PROGRAM.flatMap((p) => (p.cc ?? []).map((c, i) => [c, { p, low: i === 1 }])));
export const ofCC = (c) => BY_CC.get(c);
/** Reads the controllers the unit sends: next(controller, value, data) -> { p, v } or null. A new effect comes with settings no controller tells: { p } alone. */
export function decoder() {
  const lows = new Map();
  return (c, v, d) => {
    const hit = BY_CC.get(c); if (!hit) return null; const { p, low } = hit; if (p.fx !== undefined) return { p };
    if (p.options) return { p, v: v > 63 ? 1 : 0 }; if (low) { lows.set(p.key, v); return { p, v: getValue(d, p.key) & ~7 | v >> 4 }; } return { p, v: v << 3 | (lows.get(p.key) ?? 0) >> 4 };
  };
}
/** The controller value for entry n of a list of `total`. The document gives n = value / (128 / total); whether the unit rounds 128 / total down first is not known (whole). */
export function selection({ n, total }, whole) {
  const step = whole ? Math.floor(128 / total) : 128 / total; if (whole) return n * step + (step >> 1);
  const mid = Math.floor((n + 0.5) * step); return mid < n * step ? mid + 1 : mid; // the whole number nearest to the middle of its part
}

// ---------------------------------------------------------------- global settings
const g = (offset, key, label, group, names, more = {}) => ({ key, label, group, offset, size: 1, options: list(names), ...more });
export const GLOBAL = [
  g(4, 'ingain', 'Input Gain', 'Audio input', [-85, -36, -24, -18, -12, -9, -6, -3, -2, -1, 0, 1, 2, 3, 6, 9].map((x) => `${x > 0 ? '+' : ''}${x} dB`)), g(5, 'mono', 'Audio Input', 'Audio input', ['Stereo', 'Mono']),
  g(13, 'channel', 'MIDI Channel', 'MIDI', upTo(16).map((i) => String(i + 1))), g(12, 'route', 'MIDI Route', 'MIDI', ['USB + MIDI', 'USB'], { help: 'The unit has a USB socket only; its manual describes both choices.' }), g(10, 'short', 'Short Messages', 'MIDI', ON, { help: 'Program changes and control changes. The live edits need it.' }), g(11, 'nrpn', 'NRPN Messages', 'MIDI', ON, { help: 'The unit sends and takes the settings of the effects as NRPNs. The editor does not need it.' }),
  g(9, 'clock', 'Clock Source', 'Clock and sync', ['Internal', 'Auto']), g(8, 'tempo', 'Tempo Range', 'Clock and sync', ['Narrow (56-240)', 'Wide (10-600)']), g(6, 'syncout', 'Sync Out Polarity', 'Clock and sync', ['Rise', 'Fall']), g(7, 'syncin', 'Sync In Polarity', 'Clock and sync', ['Rise', 'Fall']), g(14, 'syncunit', 'Sync Unit', 'Clock and sync', ['2 steps', 'Every step']),
  g(15, 'power', 'Auto Power Off', 'Other', ON),
];
export const initGlobal = () => { const d = new Uint8Array(GLOBAL_SIZE); d.set([71, 76, 79, 66]); d.fill(255, 16, 28); d.set([71, 76, 69, 68], 28); d[4] = 6; d[9] = d[10] = d[15] = 1; return d; };

/** What the editor keeps of a unit in a slot, from the head the unit sends; the shorter form of Korg's table too. */
export function slotOf(h) {
  const P = PLATFORMS.nts3, x = h.length >= P.params && u32(h, 0) === P.head ? headOf2(h, P) : null;
  if (!x) return { name: text(h, 18, 14) || '(no name)', version: `${h[16]}.${h[15]}.${h[14]}`, id: [...h.subarray(6, 18)] };
  const at = P.params + P.each * P.most, maps = h.length < P.head ? undefined : upTo(P.most).map((i) => { const o = at + 8 * i; return { assign: h[o] & 3, curve: h[o + 1], min: s16(h, o + 2), max: s16(h, o + 4), value: s16(h, o + 6) }; });
  return { name: x.name, version: x.version, id: [...h.subarray(12, 24)], params: x.params, ...(maps ? { maps } : {}) };
}
