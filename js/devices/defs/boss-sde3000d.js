// Boss SDE-3000D dual digital delay (2023): from its MIDI Implementation 1.00 and Reference Manual (fromDocs, docs/devices/boss-sde3000d.md).
//
//   F0 41 dev 01 05 01 11 <address 4> <size 4> cs F7    request
//   F0 41 dev 01 05 01 12 <address 4> <data> cs F7      data, both ways. A write to a memory is kept
//   20 00 00 00: the sound that plays. 20 10 00 00 + n * 00 10 00 00: memories A.01-A.04, B.01-B.04, C.01-C.92
//     in each: 00 00 the delays (70 bytes), 00 10 00 the controls (42), 00 20 00 eight assigns (112)
//   00 00 00 00: system (125), 00 00 10 00: MIDI (54), 10 00 00 00: the memory of each program change (128)

import { rq1, dt1, parseDt1, intToAddr, addrToInt, readBlock } from '../../core/midi/roland.js';
import { emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { storeKeeper } from './store-keeper.js';
import { programList } from '../generic/program-list.js';
import { range, clamp, msOf, modulationOf } from './boss-me-multi.js';

const ID = 'boss-sde3000d', NAME = 'SDE-3000D', MODEL = [1, 5, 1], MEMORIES = 100, A = (a, b = 0, c = 0, d = 0) => ((a * 128 + b) * 128 + c) * 128 + d, U8 = (m) => Uint8Array.from(m);
const lay = (list) => { let size = 0; const parts = list.map(([address, n, label]) => { const p = { address, size: n, offset: size, label }; size += n; return p; }); return { parts, size }; };
const TEMP = A(0x20), memoryAt = (i) => TEMP + (i + 1) * A(0, 0x10), MEM = lay([[0, 0x46, 'delays'], [A(0, 0, 0x10), 0x2a, 'controls'], [A(0, 0, 0x20), 0x70, 'assigns']]);
const SYS = lay([[0, 0x7d, 'system'], [A(0, 0, 0x10), 0x36, 'MIDI'], [A(0x10), 128, 'program map']]), CTL = MEM.parts[1].offset, ASG = MEM.parts[2].offset, MIDI = SYS.parts[1].offset, MAP = SYS.parts[2].offset;
export const memoryName = (i) => (i < 4 ? `A.0${i + 1}` : i < 8 ? `B.0${i - 3}` : `C.${String(i - 7).padStart(2, '0')}`);
const slotOf = (b, i) => [0, 4, 8][b] + i;

// ------------------------------------------------------------------ texts
const list = (s, more) => ({ options: s.split('|').map((t, i) => [i, t]), control: 'list', ...more }), ONOFF = { options: [[0, 'Off'], [1, 'On']], control: 'switch' }, CHANNELS = range(16, 1).map((c) => `Channel ${c}`);
const FUNCTIONS = 'Off|Tap tempo (BPM)|Tap DDL 1 and 2|Tap DDL 1 left|Tap DDL 1 right|Tap DDL 2 left|Tap DDL 2 right|DDL 1 and 2 on/off|DDL 1 on/off|DDL 2 on/off|Hold DDL 1 and 2|Hold DDL 1|Hold DDL 2|Moment DDL 1 and 2|Moment DDL 1|Moment DDL 2|Bypass|Next memory|Previous memory|Go to a memory';
const FN_SHORT = FUNCTIONS.split('|').slice(0, 19).join('|'), GOTO = 19, HOLD1 = [10, 11], HOLD2 = [10, 12];
const PEDALS = 'Off|Foot volume|DDL 1 left time|DDL 1 right time|DDL 2 left time|DDL 2 right time|DDL 1 feedback|DDL 2 feedback|DDL 1 output|DDL 2 output|DDL 1 rate|DDL 2 rate|DDL 1 depth|DDL 2 depth|Direct level';
const TARGETS = 'DDL 1 on/off|DDL 1 left time|DDL 1 right time|DDL 1 feedback|DDL 1 output|DDL 1 rate|DDL 1 depth|DDL 1 modulation|DDL 1 feedback phase|DDL 2 on/off|DDL 2 left time|DDL 2 right time|DDL 2 feedback|DDL 2 output|DDL 2 rate|DDL 2 depth|DDL 2 modulation|DDL 2 feedback phase|Direct level|Foot volume on/off|Pedal position';
const CCS = [...range(31, 1), ...range(32, 64)], CC = { ...list(['Off', ...CCS.map((c) => `CC ${c}`)].join('|')) };
const SOURCES = [...range(5, 1).map((n) => `CTL ${n}`), 'EXP 1', 'EXP 2', ...range(4, 1).map((n) => `GA-FC CH ${n}`), 'GA-FC panel', 'GA-FC effects', 'GA-FC EXP 1', 'GA-FC EXP 2', 'GA-FC S1', 'GA-FC S2', ...CCS.map((c) => `CC ${c}`)].join('|');
const MODE = list('Toggle|Moment'), PREF = list('Memory|System', { help: 'Memory: each memory has its own settings. System: the settings on the System page.' }), CURVE = list('Slow 1|Slow 2|Normal|Fast');
const NOTES = ['1/16', '1/8 triplet', '1/16 dotted', '1/8', '1/4 triplet', '1/8 dotted', '1/4', '1/2 triplet', '1/4 dotted', '1/2', '1/1 triplet', '1/2 dotted', '1/1'], BEATS = [1 / 4, 1 / 3, 3 / 8, 1 / 2, 2 / 3, 3 / 4, 1, 4 / 3, 3 / 2, 2, 8 / 3, 3, 4];
const RATES = [...NOTES].reverse(), NOTE_AT = 30000;
const LOW = ['Flat', 20, 25, 31.5, 40, 50, 63, 80, 100, 125, 160, 200, 250, 315, 400, 500, 630, 800], HIGH = [630, 800, 1000, 1250, 1600, 2000, 2500, 3150, 4000, 5000, 6300, 8000, 10000, 12500, 'Flat'], hz = (v) => (v === 'Flat' ? v : v < 1000 ? `${v} Hz` : `${v / 1000} kHz`);
const MS = { format: (v) => `${(v / 10).toFixed(1)} ms`, parse: (t) => Math.round(Number.parseFloat(t) * (/\d\s*s/i.test(t) ? 10000 : 10)) }, RATE = { max: 112, format: (v) => RATES[v - 100] ?? String(v), parse: (t) => { const i = RATES.indexOf(String(t).trim()); return i >= 0 ? 100 + i : Number.parseInt(t, 10); } };
const timeText = (v) => NOTES[v - NOTE_AT - 1] ?? MS.format(v), timeParse = (t) => { const i = NOTES.indexOf(String(t).trim()); return i >= 0 ? NOTE_AT + 1 + i : MS.parse(t); };

// ------------------------------------------------------------------ bytes
const nib = (d, o, n) => { let v = 0; for (let i = 0; i < n; i++) v = v * 16 + (d[o + i] & 15); return v; }, putNib = (d, o, n, v) => { for (let i = 0; i < n; i++) d[o + i] = (v >> (4 * (n - 1 - i))) & 15; };
const ask = (ctx, at, n) => rq1(MODEL, ctx?.deviceId ?? 0x10, intToAddr(at), n), say = (ctx, at, data) => dt1(MODEL, ctx?.deviceId ?? 0x10, intToAddr(at), Array.from(data));
const sender = (L, base) => (o, n) => (_v, ctx, d) => { const p = L.parts.findLast((x) => x.offset <= o); return say(ctx, base + p.address + o - p.offset, d.slice(o, o + n)); };
/** The settings of an object: add(offset, key, card, label, highest, more). */
function table(L, base) {
  const params = [], send = sender(L, base);
  const add = (o, key, group, label, max, more = {}) => { const n = more.nibbles ?? more.size ?? 1, p = { key, offset: o, group, label, min: 0, max: more.options ? more.options.at(-1)[0] : max, default: 0, control: 'knob', send: send(o, n), ...more }; params.push(p); return p; };
  return { params, add, send };
}
/** The lowest and highest value of a controller: what they mean follows its function. */
const kindOf = (name) => (/time/.test(name) ? { max: NOTE_AT + 13, format: timeText, parse: timeParse } : /rate/.test(name) ? RATE : /on\/off|modulation|phase/.test(name) ? { max: 1, format: (v) => (v ? 'On' : 'Off'), parse: (t) => (/^(on|1)$/i.test(String(t).trim()) ? 1 : 0) } : /volume|level|position/.test(name) ? { max: 100 } : { max: 99 });
const bound = (names, at, hidden = () => false) => ({ nibbles: 4, control: 'text', max: NOTE_AT + 13, dynamic: (d) => (hidden(d) ? { hidden: true } : { format: undefined, parse: undefined, ...kindOf(names[d[at]] ?? '') }) });
/** One footswitch or pedal: function, mode, memory and hold levels. `at` holds the place of each byte. */
function control(add, key, group, at, more = {}) {
  const fn = (d) => d[at.fn];
  if (at.pref !== undefined) add(at.pref, `${key}pref`, group, 'Settings from', 1, { ...PREF, ...more });
  add(at.fn, `${key}fn`, group, 'Function', 19, { ...list(at.memory === undefined ? FN_SHORT : FUNCTIONS), ...more });
  add(at.mode, `${key}mode`, group, 'Mode', 1, { ...MODE, ...more, help: 'Toggle: on and off in turn. Moment: on while you hold the switch.', dynamic: (d) => ({ hidden: [0, 1, 2, 3, 4, 5, 6, 17, 18, 19].includes(fn(d)) }) });
  if (at.memory !== undefined) add(at.memory, `${key}memory`, group, 'Memory', 99, { ...PICK, ...more, dynamic: (d) => ({ hidden: fn(d) !== GOTO }) });
  for (const [k, set] of [[0, HOLD1], [1, HOLD2]]) add(at.hold + k, `${key}hold${k + 1}`, group, `Hold level DDL ${k + 1}`, 120, { ...more, default: 100, dynamic: (d) => ({ hidden: !set.includes(fn(d)) }) });
}
const PICK = { ...programList({ object: 'memory', count: MEMORIES, label: memoryName, slot: (v) => (v < 4 ? [0, v] : v < 8 ? [1, v - 4] : [2, v - 8]) }), control: 'list' };
function pedal(add, key, group, { pref, fn, low, high }, more = {}) {
  if (pref !== undefined) add(pref, `${key}pref`, group, 'Settings from', 1, { ...PREF, ...more });
  add(fn, `${key}fn`, group, 'Function', 14, { ...list(PEDALS), ...more });
  for (const [o, k, label] of [[low, 'min', 'Lowest value'], [high, 'max', 'Highest value']]) { add(o, `${key}${k}`, group, label, 0, { ...bound(PEDALS.split('|'), fn, (d) => !d[fn]), ...more, default: k === 'max' ? 100 : 0 }); }
}

// ------------------------------------------------------------------ a memory
const M = table(MEM, TEMP), { add } = M;
add(0x00, 'structure', 'Structure', 'Connection', 2, list('Series|Parallel 1|Parallel 2', { help: 'Series: DDL 1 goes into DDL 2. Parallel 1: both side by side. Parallel 2: DDL 1 to the left output, DDL 2 to the right.' }));
add(0x01, 'bpm', 'Structure', 'Tempo', 250, { nibbles: 2, min: 40, default: 120, control: 'text', format: (v) => `${v} BPM`, parse: (t) => Number.parseInt(t, 10) });
add(0x39, 'keep', 'Structure', 'Keep the tempo', 1, { ...ONOFF, help: 'On: the tempo stays when you select another memory.' });
add(0x03, 'modLink', 'Structure', 'Modulation link', 2, { ...list('In phase|Reversed|Off'), help: 'The phase of the modulation of DDL 2 against DDL 1.', dynamic: (d) => ({ hidden: d[0] !== 2 }) });
/** A delay: `t` is its first byte, 25 bytes in the same order for both. */
const DELAYS = [[1, 0x04, 0x36, 0x3b, 0x42], [2, 0x1d, 0x37, 0x3c, 0x44]].map(([n, t, out, carry, offset]) => ({ n, t, out, carry, offset, L: t + 3, R: t + 7, x2: t + 0x13 }));
for (const { n, t, out, carry, offset, L, R, x2 } of DELAYS) {
  const g = `DDL ${n}`, k = `d${n}`, eq = `DDL ${n} feedback EQ`, mod = `DDL ${n} modulation`, linked = (d) => d[t + 2] !== 0, limit = (d) => (d[x2] ? 30000 : 15000);
  add(t, `${k}on`, g, 'On', 1, { ...ONOFF, default: n === 1 ? 1 : 0 });
  add(t + 1, `${k}type`, g, 'Type', 1, list('Stereo|Pan', { help: 'Pan: the time is split between the left and the right output.' }));
  add(t + 2, `${k}link`, g, 'Time link', 2, { ...list('Off|On|Offset'), default: 1, help: 'On: one time for left and right. Off: each its own time. Offset: the right time follows the left time at a distance.' });
  for (const [o, side, off] of [[L, 'L', () => false], [R, 'R', linked]]) {
    const word = side === 'L' ? 'Left' : 'Right', name = (d) => (side === 'L' && linked(d) ? 'Time' : `${word} time`);
    add(o, `${k}note${side}`, g, `${word} time as`, 13, { size: 4, ...list(['Milliseconds', ...NOTES.map((x) => `${x} note`)].join('|')), get: (d) => Math.max(0, nib(d, o, 4) - NOTE_AT), set: (d, v) => putNib(d, o, 4, v ? NOTE_AT + v : clamp(noteTime(d, o), 0, limit(d))), dynamic: (d) => ({ hidden: off(d), label: `${name(d)} as` }) });
    add(o, `${k}time${side}`, g, `${word} time`, 30000, { size: 4, default: n === 1 ? 5000 : 2500, control: 'text', ...MS, get: (d) => Math.min(30000, nib(d, o, 4)), set: (d, v) => putNib(d, o, 4, v), dynamic: (d) => (off(d) || nib(d, o, 4) > NOTE_AT ? { hidden: true } : { max: limit(d), label: name(d) }) });
  }
  add(offset, `${k}offset`, g, 'Offset of the right time', 198, { nibbles: 2, default: 99, format: (v) => `${v > 99 ? '+' : ''}${v - 99} ms`, parse: (x) => Number.parseInt(x, 10) + 99, dynamic: (d) => ({ hidden: d[t + 2] !== 2 }) });
  const both = M.send(L, 8);
  add(x2, `${k}x2`, g, 'Time x2', 1, { ...ONOFF, help: 'On: times up to 3000 ms. Off: up to 1500 ms.', set: (d, v) => { d[x2] = v; for (const o of [L, R]) if (!v && nib(d, o, 4) > 15000 && nib(d, o, 4) <= NOTE_AT) putNib(d, o, 4, 15000); }, get: (d) => d[x2], send: (v, ctx, d) => [M.send(x2, 1)(v, ctx, d), both(v, ctx, d)] });
  add(t + 0x0b, `${k}fb`, g, 'Feedback', 99, { default: 20 });
  add(out, `${k}out`, g, 'Output', 99, { default: 35 });
  add(t + 0x14, `${k}filter`, g, 'Filter', 1, { ...ONOFF, help: 'A softer delay, for an echo.' });
  add(t + 0x15, `${k}phase`, g, 'Delay phase', 1, { ...ONOFF, help: 'On: turns the phase of the delay sound round.' });
  add(t + 0x17, `${k}fbphase`, g, 'Feedback phase', 1, { ...ONOFF, help: 'On: turns the phase of the feedback round.' });
  add(carry, `${k}carry`, g, 'Carryover', 1, { ...ONOFF, default: 1, help: 'On: the delay fades out by itself when you switch it off or select another memory.' });
  add(t + 0x16, `${k}mod`, mod, 'Modulation', 1, ONOFF);
  add(t + 0x0c, `${k}rate`, mod, 'Rate', 112, { ...RATE, default: 30 });
  add(t + 0x0d, `${k}depth`, mod, 'Depth', 99, { default: 15 });
  add(t + 0x0e, `${k}wave`, mod, 'Waveform', 1, list('Triangle|Sine', { help: 'Triangle: the wave of the first SDE-3000.' }));
  add(t + 0x0f, `${k}lr`, mod, 'Left and right', 1, list('In phase|Reversed'));
  const user = (d) => ({ hidden: d[t + 0x18] !== 2 });
  add(t + 0x18, `${k}eq`, eq, 'Type', 2, { ...list('Off|Original|User'), default: 1, help: 'Original: the sound of the first SDE-3000.' });
  add(t + 0x10, `${k}low`, eq, 'Low cut', 17, { ...list(LOW.map(hz).join('|')), dynamic: user });
  add(t + 0x11, `${k}high`, eq, 'High cut', 14, { ...list(HIGH.map(hz).join('|')), default: 14, dynamic: user });
  add(t + 0x12, `${k}gain`, eq, 'High cut gain', 24, { default: 24, format: (v) => `${v - 24} dB`, parse: (x) => Number.parseInt(x, 10) + 24, dynamic: user });
}
/** The milliseconds of a note at the tempo of the memory, when a time goes back from a note to milliseconds. */
function noteTime(d, o) { const v = nib(d, o, 4); return v > NOTE_AT ? (BEATS[v - NOTE_AT - 1] * 600000) / Math.max(40, nib(d, 1, 2)) : v; }
add(0x38, 'direct', 'Output', 'Direct level', 100, { default: 60, help: '60: the direct sound leaves as loud as it came in.' });
add(0x3a, 'gain', 'Output', 'Output gain', 24, { default: 12, format: (v) => `${v > 12 ? '+' : ''}${v - 12} dB`, parse: (t) => Number.parseInt(t, 10) + 12 });
const volume = (put, at, o, prefix = {}) => { put(at, 'fvOn', 'Foot volume', 'On', 1, { ...ONOFF, ...prefix }); put(at + 1, 'fvPos', 'Foot volume', 'Pedal position', 100, { default: 100, ...prefix }); put(at + 2, 'fvMin', 'Foot volume', 'Lowest volume', 100, prefix); put(at + 3, 'fvMax', 'Foot volume', 'Highest volume', 100, { default: 100, ...prefix }); put(at + 4, 'fvCurve', 'Foot volume', 'Curve', 3, { ...CURVE, default: 2, ...prefix }); };
volume(add, 0x3d);
for (const n of range(5)) control(add, `c${n + 1}`, n ? `CTL ${n + 1}` : 'TAP/CTL 1', { fn: CTL + n, mode: CTL + 7 + n, memory: n ? CTL + 0x0b + n : undefined, hold: CTL + 0x10 + 2 * n });
for (const n of range(2)) pedal(add, `e${n + 1}`, `EXP ${n + 1}`, { fn: CTL + 5 + n, low: CTL + 0x1a + 8 * n, high: CTL + 0x1e + 8 * n });
for (const n of range(8)) {
  const o = ASG + 14 * n, g = `Assign ${n + 1}`, k = `a${n + 1}`, off = (d) => !d[o], when = { dynamic: (d) => ({ hidden: off(d) }) };
  add(o, `${k}on`, g, 'On', 1, ONOFF); add(o + 1, `${k}source`, g, 'Source', 79, { ...list(SOURCES), default: n, ...when }); add(o + 3, `${k}target`, g, 'Target', 20, { ...list(TARGETS), ...when }); add(o + 2, `${k}mode`, g, 'Mode', 1, { ...MODE, ...when });
  for (const [x, w, label] of [[4, 'min', 'Lowest value'], [8, 'max', 'Highest value']]) add(o + x, `${k}${w}`, g, label, 0, { ...bound(TARGETS.split('|'), o + 3, off), default: w === 'max' ? 1 : 0 });
  add(o + 12, `${k}lo`, g, 'Active from', 126, { ...when, help: 'The part of the way of the controller that works.' }); add(o + 13, `${k}hi`, g, 'Active to', 127, { min: 1, default: 127, ...when });
}
const DDL = (g) => (/^DDL 1/.test(g) ? 'd1' : /^DDL 2/.test(g) ? 'd2' : /^(TAP|CTL|EXP)/.test(g) ? 'controls' : /^Assign/.test(g) ? 'assigns' : 'main');
for (const p of M.params) p.section = DDL(p.group);

// ------------------------------------------------------------------ system
const S = table(SYS, 0), sys = S.add;
sys(0x00, 'output', 'Input and output', 'Output', 2, list('Stereo|Left direct, right effect|Direct sound off')); sys(0x01, 'unity', 'Input and output', 'Unity gain', 2, list('+4 dBm|-10 dBm|-20 dBm')); sys(0x02, 'input', 'Input and output', 'Input volume', 100, { min: 1, default: 50 });
sys(0x03, 'bypass', 'Input and output', 'Bypass', 1, list('DSP|Analog', { help: 'DSP: like the first SDE-3000. Analog: a direct path through the unit.' }));
sys(0x74, 'display', 'Panel', 'Display', 3, list('Input level|Values|Tempo|Memory')); sys(0x75, 'fsMode', 'Panel', 'Footswitches', 1, list('Manual|Memory', { help: 'Manual: the switches turn the delays on and off. Memory: they select one of two memories.' })); sys(0x76, 'memMode', 'Panel', 'Memory change', 1, list('Immediate|Wait'));
sys(0x04, 'extMin', 'Panel', 'First memory for the switches', 99, PICK); sys(0x05, 'extMax', 'Panel', 'Last memory for the switches', 99, { ...PICK, default: 99 });
sys(0x77, 'fvPref', 'Foot volume', 'Settings from', 1, PREF); volume(sys, 0x78);
for (const n of range(5)) control(sys, `c${n + 1}`, n ? `CTL ${n + 1}` : 'TAP/CTL 1', { pref: 8 + n, fn: 0x0f + n, mode: 0x16 + n, memory: n ? 0x1a + n : undefined, hold: 0x1f + 2 * n });
for (const n of range(2)) { pedal(sys, `e${n + 1}`, `EXP ${n + 1}`, { pref: 0x0d + n, fn: 0x14 + n, low: 0x29 + 8 * n, high: 0x2d + 8 * n }); sys(6 + n, `e${n + 1}hold`, `EXP ${n + 1}`, 'Keep the position', 1, { ...ONOFF, help: 'On: the position of the pedal stays when you select another memory with the same function.' }); }
sys(0x39, 'gafc', 'GA-FC', 'GA-FC connected', 1, { ...ONOFF, help: 'Switch this on before you connect the foot controller. Off: the jack takes CTL 4, CTL 5 and EXP 2.' });
range(8).forEach((n) => control(sys, `g${n}`, ['GA-FC S1', 'GA-FC S2', 'GA-FC CH 1', 'GA-FC CH 2', 'GA-FC CH 3', 'GA-FC CH 4', 'GA-FC panel', 'GA-FC effects'][n], { fn: 0x4c + n, mode: 0x54 + n, memory: 0x5c + n, hold: 0x64 + 2 * n }));
pedal(sys, 'gp1', 'GA-FC EXP 1', { fn: 0x3a, low: 0x3b, high: 0x3f }); pedal(sys, 'gp2', 'GA-FC EXP 2', { fn: 0x43, low: 0x44, high: 0x48 });
const midi = (o, ...a) => sys(MIDI + o, ...a);
midi(0, 'rx', 'MIDI', 'Receive channel', 16, { ...list(['Off', ...CHANNELS].join('|')), default: 1 }); midi(1, 'tx', 'MIDI', 'Transmit channel', 17, { ...list(['Off', ...CHANNELS, 'As receive'].join('|')), default: 17 });
[['Program change in', 1], ['Program change out', 1], ['Control change in', 1], ['Control change out', 1]].forEach(([t, v], i) => midi(2 + i, `sw${i}`, 'MIDI', t, 1, { ...ONOFF, default: v }));
midi(0x32, 'sync', 'MIDI', 'Tempo from', 3, list('Unit|USB|MIDI|USB or MIDI')); midi(0x33, 'clock', 'MIDI', 'Clock that is sent', 2, list('Of the unit|From USB|From MIDI')); midi(0x34, 'thru', 'MIDI', 'MIDI thru', 3, list('Off|To USB|To MIDI|To both')); midi(0x35, 'usbThru', 'MIDI', 'USB thru', 3, list('Off|To USB|To MIDI|To both'));
const CC_NAMES = ['DDL 1 left time', 'DDL 1 right time', 'DDL 2 left time', 'DDL 2 right time', 'DDL 1 feedback', 'DDL 2 feedback', 'DDL 1 output', 'DDL 2 output', 'DDL 1 rate', 'DDL 2 rate', 'DDL 1 depth', 'DDL 2 depth', 'TAP/CTL 1', 'CTL 2', 'CTL 3', 'CTL 4', 'CTL 5', 'EXP 1', 'EXP 2', 'Bypass', 'DDL 1 on/off', 'DDL 2 on/off',
  'Tap DDL 1 and 2', 'Tap DDL 1 left', 'Tap DDL 1 right', 'Tap DDL 2 left', 'Tap DDL 2 right', 'DDL 1 hold', 'DDL 2 hold', 'DDL 1 moment', 'DDL 2 moment', 'Send/return', 'Direct level', 'Pedal position', 'DDL 1 filter', 'DDL 2 filter', 'DDL 1 time x2', 'DDL 2 time x2', 'DDL 1 delay phase', 'DDL 2 delay phase', 'DDL 1 modulation', 'DDL 2 modulation', 'DDL 1 feedback phase', 'DDL 2 feedback phase'];
CC_NAMES.forEach((t, i) => midi(6 + i, `cc${i}`, /DDL 1(?! and)/.test(t) ? 'Controllers of DDL 1' : /DDL 2/.test(t) && !/and/.test(t) ? 'Controllers of DDL 2' : 'Other controllers', t.replace(/^(Tap )?DDL [12] /, (_m, tap) => (tap ? 'Tap ' : '')).replace(/^./, (c) => c.toUpperCase()), 63, { ...CC }));
range(128).forEach((i) => sys(MAP + i, `map${i}`, `Program changes ${32 * (i >> 5) + 1}-${32 * (i >> 5) + 32}`, `Program ${i + 1}`, 99, { ...PICK, default: Math.min(i, 99) }));
for (const p of S.params) p.section = /^GA-FC/.test(p.group) ? 'gafc' : /^(TAP|CTL|EXP)/.test(p.group) ? 'controls' : /^(MIDI|Controllers|Other)/.test(p.group) ? 'midi' : /^Program/.test(p.group) ? 'map' : 'main';

const write = (d, p, v) => { if (p.set) p.set(d, v); else if (p.nibbles) putNib(d, p.offset, p.nibbles, v); else d[p.offset] = v; }, value = (d, p) => (p.get ? p.get(d) : p.nibbles ? nib(d, p.offset, p.nibbles) : d[p.offset]);
function defaults(L, params) { const d = new Uint8Array(L.size); for (const p of params) if (!/note[LR]$/.test(p.key)) write(d, p, p.default); return d; }
const init = () => defaults(MEM, M.params), initSystem = () => defaults(SYS, S.params);
/** Values that the document allows: anything else becomes the starting value. */
function fit(L, params, data) { const d = U8(data).slice(0, L.size); for (const p of params) { if (/note[LR]$/.test(p.key)) continue; const v = value(d, p); if (/time[LR]$/.test(p.key)) { if (nib(d, p.offset, 4) > NOTE_AT + 13) write(d, p, p.default); } else if (v < p.min || v > p.max) write(d, p, p.default); } return d; }
const K = Object.fromEntries(M.params.map((p) => [p.key, p])), get = (d, k) => value(d, K[k]), put = (d, k, v) => write(d, K[k], v);
const timeOf = (d, { L }) => timeText(nib(d, L, 4)).replace('.0 ms', ' ms'), tag = (d) => DELAYS.filter((x) => d[x.t]).map((x) => timeOf(d, x)).join(' + ') || 'Delays off';

// ------------------------------------------------------------------ messages
const parse = (raw) => { const p = parseDt1(U8(raw), MODEL); return p?.ok ? { at: addrToInt(p.addr), data: p.data } : null; }, ours = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && MODEL.every((b, i) => raw[3 + i] === b);
/** Where an address belongs: {kind, slot: -1 what plays, part, offset}. */
function whereIs(a) {
  const find = (L, base, kind, slot) => { const i = L.parts.findIndex((p) => a >= base + p.address && a < base + p.address + p.size); return i < 0 ? null : { kind, slot, part: i, offset: L.parts[i].offset + a - base - L.parts[i].address }; };
  if (a < TEMP) return find(SYS, 0, 'system', -1);
  const n = Math.floor((a - TEMP) / A(0, 0x10)); return n > MEMORIES ? null : find(MEM, TEMP + n * A(0, 0x10), 'memory', n - 1);
}
const blocks = (L, base, d, ctx) => L.parts.map((p) => say(ctx, base + p.address, d.slice(p.offset, p.offset + p.size)));
const play = (d, ctx) => blocks(MEM, TEMP, fit(MEM, M.params, d), ctx), store = (i, d, ctx) => blocks(MEM, memoryAt(i), fit(MEM, M.params, d), ctx), sendSystem = (d, ctx) => blocks(SYS, 0, fit(SYS, S.params, d), ctx);
function gather(msgs) {
  const out = new Map();
  for (const m of msgs) { const p = parse(m), w = p && whereIs(p.at); if (!w) continue; const L = w.kind === 'memory' ? MEM : SYS, key = `${w.kind}${w.slot}`; if (!out.has(key)) out.set(key, { kind: w.kind, slot: w.slot, data: new Uint8Array(L.size), have: new Set(), msgs: [] }); const x = out.get(key), end = L.parts[w.part].offset + L.parts[w.part].size; p.data.forEach((v, i) => { if (w.offset + i < end) { x.data[w.offset + i] = v; x.have.add(w.offset + i); } }); x.msgs.push(m); }
  return [...out.values()].filter((x) => x.have.size === x.data.length);
}
const read = async (api, L, base) => { const d = new Uint8Array(L.size); for (const p of L.parts) d.set(await readBlock(api.g.client, MODEL, api.ctx.deviceId, intToAddr(base + p.address), p.size), p.offset); return d; };
const readMemory = (api, i) => read(api, MEM, memoryAt(i)), sendTo = async (api, msgs) => { for (const m of msgs) await api.g.client.send(U8(m)); }, same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const receive = (kind, L) => (raw, data) => { const p = parse(raw), w = p && whereIs(p.at); if (w?.kind !== kind || w.slot !== -1) return null; const d = U8(data), end = L.parts[w.part].offset + L.parts[w.part].size; p.data.forEach((v, i) => { if (w.offset + i < end) d[w.offset + i] = v; }); return d; };
const placeOf = (k) => { const p = MEM.parts[k % 4]; return [memoryAt(k >> 2) + p.address, p]; };
const keeper = storeKeeper({
  unit: NAME, what: 'part', keyOf: (m) => { const p = parse(m), w = p && whereIs(p.at); return w?.kind === 'memory' && w.slot >= 0 ? 4 * w.slot + w.part : null; }, label: (k) => `memory ${memoryName(k >> 2)} (${placeOf(k)[1].label})`,
  ask: (k, ctx) => ask(ctx, placeOf(k)[0], placeOf(k)[1].size), answers: (k) => (raw) => { const p = parse(raw); return p?.at === placeOf(k)[0] && p.data.length === placeOf(k)[1].size; },
});

// ------------------------------------------------------------------ the shared model
function toCommon(d) {
  const on = DELAYS.filter((x) => d[x.t]), one = (x) => ({ type: 'Delay', ms: Math.round(noteTime(d, x.L) / 10), feedback: get(d, `d${x.n}fb`) / 99, level: get(d, `d${x.n}out`) / 99 }), effects = {};
  if (on.length) effects.delay = one(on[0]); if (on[1]) effects.delay2 = one(on[1]);
  const x = on.find((y) => get(d, `d${y.n}mod`) && get(d, `d${y.n}depth`)); if (x && get(d, `d${x.n}rate`) < 100) effects.modulation = { type: 'Chorus', rate: get(d, `d${x.n}rate`) / 99, depth: get(d, `d${x.n}depth`) / 99, level: get(d, `d${x.n}out`) / 99 };
  return { model: 1, kind: 'effect', name: tag(d), effects, extra: { family: ID, model: ID, data: Array.from(d), match: hashBytes(d) } };
}
function fromCommon(c) {
  const r = emptyReport(), x = c?.extra; if (x?.family === ID && Array.isArray(x.data) && x.data.length === MEM.size) { r.mapped.push('Memory (exact)'); return { data: fit(MEM, M.params, x.data), report: tidy(r) }; }
  const fx = Object.fromEntries(Object.entries(c?.effects ?? {}).filter(([, e]) => e && (e.level ?? 1) > 0)), d = init(), used = new Set(), delays = Object.keys(fx).filter((k) => /^delay|^echo/i.test(k) || /delay|echo/i.test(fx[k].type ?? '')).slice(0, 2), m = modulationOf(fx);
  put(d, 'd1on', 0);
  delays.forEach((k, i) => { const e = fx[k], n = i + 1, ms = Math.round(msOf(e)), v = clamp(10 * ms, 0, 30000); used.add(k); r.mapped.push(`Delay in DDL ${n}`); if (ms > 3000) r.approximated.push(`Delay ${ms} ms > 3000 ms`); put(d, `d${n}on`, 1); put(d, `d${n}x2`, v > 15000 ? 1 : 0); put(d, `d${n}timeL`, v); put(d, `d${n}timeR`, v); put(d, `d${n}fb`, clamp(99 * (e.feedback ?? 0.3), 0, 99)); put(d, `d${n}out`, clamp(99 * (e.level ?? 0.4), 0, 99)); });
  if (delays.length > 1) put(d, 'structure', 1);
  if (m && !used.has(m[0])) { const [k, e] = m; used.add(k); r.approximated.push(`${e.type ?? 'Modulation'} as the modulation of DDL 1`); if (!delays.length) { put(d, 'd1on', 1); put(d, 'd1timeL', 120); put(d, 'd1timeR', 120); put(d, 'd1fb', 0); put(d, 'd1out', clamp(99 * (e.level ?? 0.6), 0, 99)); } put(d, 'd1mod', 1); if (Number.isFinite(e.rate)) put(d, 'd1rate', clamp(99 * Math.min(1, e.rate), 0, 99)); if (Number.isFinite(e.depth)) put(d, 'd1depth', clamp(99 * Math.min(1, e.depth), 0, 99)); }
  for (const k of Object.keys(fx)) if (!used.has(k)) r.dropped.push(`${k[0].toUpperCase()}${k.slice(1)}`); if (!used.size) r.dropped.push('No effect here that this unit has');
  return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ demo unit
function simulate() {
  const demo = (i) => { const d = init(); put(d, 'd1timeL', 1500 + 370 * (i % 30)); put(d, 'd1timeR', 1500 + 370 * (i % 30)); if (i % 3 === 1) { put(d, 'd2on', 1); put(d, 'd2timeL', 800 + 150 * (i % 20)); put(d, 'structure', 1); } if (i % 4 === 2) { put(d, 'd1mod', 1); put(d, 'd1noteL', 1 + (i % 13)); } return d; };
  const st = { memories: range(MEMORIES).map(demo), edit: demo(0), system: initSystem() }, of = (w) => (w.kind === 'system' ? st.system : w.slot < 0 ? st.edit : st.memories[w.slot]);
  return { state: st, handle(raw) {
    if ((raw[0] & 0xf0) === 0xc0) { if (st.system[MIDI + 2] && (raw[0] & 15) + 1 === st.system[MIDI]) st.edit = U8(st.memories[st.system[MAP + raw[1]]]); return []; }
    if (raw[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 6 && raw[4] === 1) return [U8([0xf0, 0x7e, 0x10, 6, 2, 0x41, 1, 5, 0, 0, 0, 0, 0, 0, 0xf7])];
    if (!ours(raw)) return [];
    if (raw[6] === 0x11) { const a = addrToInt(Array.from(raw.slice(7, 11))), n = addrToInt(Array.from(raw.slice(11, 15))), w = whereIs(a); if (!w) return []; const L = w.kind === 'system' ? SYS : MEM, p = L.parts[w.part]; return [U8(say({ deviceId: raw[2] }, a, of(w).slice(w.offset, Math.min(p.offset + p.size, w.offset + n))))]; }
    const p = parse(raw), w = p && whereIs(p.at); if (w) { const L = w.kind === 'system' ? SYS : MEM, e = L.parts[w.part]; of(w).set(p.data.slice(0, e.offset + e.size - w.offset), w.offset); } return [];
  } };
}

// ------------------------------------------------------------------ pages
const cards = (params) => [...new Set(params.map((p) => p.group))].map((group) => ({ group }));
const memory = {
  key: 'memory', page: 'Memory', icon: '◆', label: 'Memory', size: MEM.size, cols: 3, autoLoad: true, init, name: tag, params: M.params, needs: ['sysex', 'reply'], toCommon, fromCommon,
  sections: [{ key: 'main', label: 'Main' }, { key: 'd1', label: 'DDL 1' }, { key: 'd2', label: 'DDL 2' }, { key: 'controls', label: 'Switches and pedals' }, { key: 'assigns', label: 'Assigns' }], layout: cards(M.params),
  groupInfo: { 'TAP/CTL 1': { note: 'Used when the switch takes its settings from the memory (System page).' } },
  note: 'The sound that plays: changes are heard at once.', fetch: async (api) => fit(MEM, M.params, await read(api, MEM, TEMP)), receive: receive('memory', MEM),
  sendAll: { label: `Send to the ${NAME}`, title: 'The sound that plays (heard, not stored)', memory: false, build: play }, toSyx: (d, ctx) => play(d, ctx).flat(), fromSyx: (msgs) => { const x = gather(msgs).find((y) => y.kind === 'memory'); return x ? fit(MEM, M.params, x.data) : null; },
  actions: [{ label: 'Init', title: 'A plain delay (not sent until you change something or press Send)', run: (api) => api.setData(init()) }, keeper.putBack],
  slots: {
    label: 'Memories', banks: [[0, 'Bank A'], [1, 'Bank B'], [2, 'Bank C']], count: (b) => (Number(b) === 2 ? 92 : 4), slotLabel: (b, i) => memoryName(slotOf(b, i)), name: tag, needs: ['sysex', 'reply'], storeNeeds: ['sysex', 'reply'],
    note: () => 'The unit keeps no names: the list shows the delay times. Its display keeps the old number.', recall: () => [], play: async (api, b, i) => sendTo(api, play(await readMemory(api, slotOf(b, i)), api.ctx)),
    fetch: async (api, b, i) => { const d = fit(MEM, M.params, await readMemory(api, slotOf(b, i))); await sendTo(api, play(d, api.ctx)); return d; }, fetchName: async (api, b, i) => { const p = MEM.parts[0], d = init(); d.set(await readBlock(api.g.client, MODEL, api.ctx.deviceId, intToAddr(memoryAt(slotOf(b, i)) + p.address), p.size), 0); return tag(d); },
    store: (b, i, ctx, d) => store(slotOf(b, i), d, ctx), stored: async (api, b, i, d) => same(await readMemory(api, slotOf(b, i)), fit(MEM, M.params, d)),
  },
};
const system = {
  key: 'system', mainlib: false, page: 'System', icon: '⚙', label: 'System', size: SYS.size, cols: 3, namesFrom: ['memory'], init: initSystem, params: S.params, needs: ['sysex', 'reply'],
  sections: [{ key: 'main', label: 'Main' }, { key: 'controls', label: 'Switches and pedals' }, { key: 'gafc', label: 'GA-FC' }, { key: 'midi', label: 'MIDI' }, { key: 'map', label: 'Program map' }], layout: cards(S.params),
  groupInfo: { 'Program changes 1-32': { note: 'The memory that each program change selects.' }, 'Controllers of DDL 1': { note: 'The controller numbers that the unit takes and sends.' } },
  note: 'Changes are used at once.', fetch: async (api) => fit(SYS, S.params, await read(api, SYS, 0)), receive: receive('system', SYS),
  sendAll: { label: `Send to the ${NAME}`, title: 'Replaces the system settings and the program map', memory: true, question: `Replace the system settings and the program map of the ${NAME}?`, build: sendSystem }, toSyx: (d, ctx) => sendSystem(d, ctx).flat(), fromSyx: (msgs) => { const x = gather(msgs).find((y) => y.kind === 'system'); return x ? fit(SYS, S.params, x.data) : null; },
};
const labelOf = (w) => (w.kind === 'system' ? 'System' : w.slot < 0 ? 'Sound that plays' : `Memory ${memoryName(w.slot)}`), step = (label, entry, at, size) => ({ label, entry, group: entry, bytes: (ctx) => ask(ctx, at, size), accept: (raw) => { const p = parse(raw); return !!p && p.at >= at && p.at < at + size; }, expect: 1, timeout: 2500, seconds: 0.1 });

export default {
  coverage: 'Edits both delays, switches, pedals and assigns of a memory, stores the 100 memories, and edits the system, GA-FC and MIDI settings with the program map. Built from Boss\'s documents, not checked on a unit.',
  fromDocs: true, keyboard: false, sysex: { manufacturer: [0x41], model: MODEL, deviceIdDefault: 0x10 }, minGap: 20, identity: (raw) => raw?.[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 6 && raw[4] === 2 && raw[5] === 0x41 && raw[6] === 1 && raw[7] === 5 && !raw[8],
  unitSetup: [{ name: 'Device ID', value: '17', where: '[SETUP] button, MIDI, Device ID', need: 'reading, changes and storing.', more: 'Another number works too: set the same number on this page.' }],
  recognise: (raw) => !!parse(raw), isOwn: ours, isRequest: (raw) => ours(raw) && raw[6] === 0x11, beforeWrite: keeper.beforeWrite, gapAfter: (raw) => { const p = parse(raw), w = p && whereIs(p.at); return w?.kind === 'memory' && w.slot >= 0 ? 60 : 0; },
  describe: (raw) => { if (!ours(raw)) return null; const p = parse(raw), a = p?.at ?? (raw[6] === 0x11 ? addrToInt(Array.from(raw.slice(7, 11))) : null), w = a === null ? null : whereIs(a); return !p && raw[6] === 0x12 ? `${NAME} message that is damaged` : `${NAME} ${raw[6] === 0x11 ? 'request: ' : ''}${w ? `${labelOf(w)}, ${(w.kind === 'system' ? SYS : MEM).parts[w.part].label}` : 'unknown address'}`; },
  skipOnSend: (raw) => (!ours(raw) || raw[6] === 0x11 || (parse(raw) && whereIs(parse(raw).at)) ? null : 'it is damaged, or its address is not one of the unit'), simulate,
  libraryItems: (msgs) => gather(msgs).map((x) => ({ key: `${x.kind}${x.slot}`, label: labelOf(x), msgs: x.msgs, object: x.kind, data: x.data, name: x.kind === 'memory' ? tag(x.data) : '' })),
  objects: [memory, system], requests: [{ label: 'Sound that plays', bytes: (ctx) => MEM.parts.map((p) => ask(ctx, TEMP + p.address, p.size)) }, { label: 'System settings', bytes: (ctx) => SYS.parts.map((p) => ask(ctx, p.address, p.size)) }],
  fullDump: [...SYS.parts.map((p) => step(`System settings, ${p.label}`, 'System', p.address, p.size)), ...range(MEMORIES).flatMap((i) => MEM.parts.map((p) => step(`Memory ${memoryName(i)}, ${p.label}`, `Bank ${memoryName(i)[0]}`, memoryAt(i) + p.address, p.size)))],
  _test: { MODEL, MEM, SYS, TEMP, memoryAt, whereIs, play, store, sendSystem, gather, fit: (d) => fit(MEM, M.params, d), get, put, nib, M, S, say, ask, init, initSystem, tag },
};
