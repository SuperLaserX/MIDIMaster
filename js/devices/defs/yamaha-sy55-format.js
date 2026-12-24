// Yamaha SY55 and TG55 (one OS, 1.06): voices, drum sets, multis and the system settings as editor data, and the messages for them
// (docs/devices/yamaha-sy55.md). The data are the units' own memories:
//   voice: 469 bytes: common 0-36, a mix of 9 bytes per element at 37, four elements of 99 bytes at 73
//   drum set: 525 bytes: common 0-36, 61 keys (C1-C6) of 8 bytes at 37;  multi: 160 bytes: common 0-15, 16 parts of 9 bytes;  system: 16
import * as D from './yamaha-sy55-data.js';
import { programChoices } from '../generic/program-list.js';

export const YAMAHA = 0x43, MODEL = 0x35, NAME_LEN = 10;
export const MIX = 37, EL = 73, EL_SIZE = 99, VOICE_SIZE = 469, DRUM_SIZE = 525, KEY_AT = 37, KEYS = 61, FIRST_KEY = 36, MULTI_SIZE = 160, PART_AT = 16, SYSTEM_SIZE = 16;
export const MODE = 0, EFFECT = 0x0b, DEVICE_AT = 6, PROTECT_AT = 7, PROGRAM_AT = 8, DRUM_MODE = 10;
export const KEY_ON = 0x20, PART_ON = 0x40;
const F1 = 0x1a, F2 = 0x33;
export const elements = (d) => ({ 5: 1, 6: 2, 7: 4 }[d[MODE]] ?? 4);
export const elAt = (e) => EL + EL_SIZE * e;
export const mixAt = (e) => MIX + 9 * e;
const HPF_TOP = 114; // the highest cutoff of a high pass
const WIDE = new Set([1, 0x2f, 0x30, 0x31, 0x32, 0x48, 0x49, 0x4a, 0x4b, 0x5c, 0x5d, 0x5e, 0x5f]); // bytes of an element with 8 bits: two bytes in a dump

// ------------------------------------------------------------------ messages
const dev = (ctx) => (ctx?.deviceId ?? 0) & 15;
export const change = (ctx, group, sub, param, v) => [0xf0, YAMAHA, 0x10 | dev(ctx), MODEL, group, sub, 0, param, v >> 7, v & 127, 0xf7];
export const tuneMsg = (ctx, v) => [0xf0, YAMAHA, 0x10 | dev(ctx), 4, 0x40, v & 127, 0xf7];
/** A panel key by message: pressed and released. */
export const KEY = { exit: 8, voice: 3, edit: 4, multi: 0x11 };
export const key = (ctx, name) => [change(ctx, 0x0d, 0, KEY[name], 0), change(ctx, 0x0d, 0, KEY[name], 0x40)];
export const toVoice = (ctx) => [...key(ctx, 'exit'), ...key(ctx, 'voice')];
export const toMulti = (ctx) => [...key(ctx, 'exit'), ...key(ctx, 'multi')];
export const protectOff = (ctx) => change(ctx, 0x0f, 0, PROTECT_AT, 0);

const ID = { voice: 'VC', drum: 'VC', multi: 'MU', system: 'SY' }, text = (s) => Array.from(s, (c) => c.charCodeAt(0));
export const INTERNAL = 0, PRESET = 2, EDIT = 0x7f;
export const askDump = (ctx, kind, from = 0, number = 0) => [0xf0, YAMAHA, 0x20 | dev(ctx), 0x7a, ...text(`LM  8103${ID[kind]}`), ...new Array(14).fill(0), from, number, 0xf7];
const pair = (b) => [b >> 7, b & 127];

function voiceBytes(d) {
  const n = elements(d), out = Array.from(d.subarray(0, MIX + 9 * n), (b) => b & 127);
  for (let e = 0; e < n; e++) for (let o = 0; o < EL_SIZE; o++) { const b = d[elAt(e) + o]; out.push(...(WIDE.has(o) ? pair(b) : [b & 127])); }
  return out;
}
function drumBytes(d) {
  const out = Array.from(d.subarray(0, KEY_AT), (b) => b & 127);
  for (let i = KEY_AT; i < DRUM_SIZE; i++) out.push(...((i - KEY_AT) % 8 === 2 ? pair(d[i]) : [d[i] & 127]));
  return out;
}
/** A dump: number is the memory (0-63 voices, 0-15 multis); to EDIT it goes to what plays, anything else is stored. */
export function dumpMsg(ctx, kind, to, number, d) {
  const data = kind === 'voice' ? voiceBytes(d) : kind === 'drum' ? drumBytes(d) : Array.from(d, (b) => b & 127);
  const body = [...text(`LM  8103${ID[kind]}`), ...new Array(14).fill(0), to, number, ...data];
  return [0xf0, YAMAHA, dev(ctx), 0x7a, body.length >> 7, body.length & 127, ...body, -body.reduce((a, b) => a + b, 0) & 127, 0xf7];
}
function voiceData(b) {
  const n = { 5: 1, 6: 2, 7: 4 }[b[0]];
  if (!n || b.length !== MIX + 9 * n + n * (EL_SIZE + WIDE.size)) return null;
  const d = voiceInit();
  d.set(b.subarray(0, MIX + 9 * n));
  let i = MIX + 9 * n;
  for (let e = 0; e < n; e++) for (let o = 0; o < EL_SIZE; o++) { d[elAt(e) + o] = WIDE.has(o) ? (b[i] << 7) | b[i + 1] : b[i]; i += WIDE.has(o) ? 2 : 1; }
  return d;
}
function drumData(b) {
  if (b.length !== KEY_AT + KEYS * 9) return null;
  const d = new Uint8Array(DRUM_SIZE);
  d.set(b.subarray(0, KEY_AT));
  for (let i = KEY_AT, j = KEY_AT; i < DRUM_SIZE; i++) { const wide = (i - KEY_AT) % 8 === 2; d[i] = wide ? (b[j] << 7) | b[j + 1] : b[j]; j += wide ? 2 : 1; }
  return d;
}
/** A dump taken apart: { kind: 'voice' | 'drum' | 'multi' | 'system' | 'song', from (0 internal, 2 preset, 5 card, 7F what plays), no, data }; null: another message. */
export function parseDump(raw) {
  if (raw?.[0] !== 0xf0 || raw[1] !== YAMAHA || raw[2] & 0xf0 || raw[3] !== 0x7a || raw.at(-1) !== 0xf7) return null;
  const n = raw[4] * 128 + raw[5], id = String.fromCharCode(...raw.slice(6, 16));
  if (raw.length !== n + 8 || !/^LM  (8103(VC|MU|SY|S[SQA])|NSEQ  )$/.test(id)) return null;
  let sum = 0;
  for (let i = 6; i < raw.length - 1; i++) { if (raw[i] > 127) return null; sum += raw[i]; }
  if (sum & 127) return null;
  const body = Uint8Array.from(raw.slice(32, -2)), at = { from: raw[30], no: raw[31] };
  if (id.endsWith('VC')) { const drum = body[0] === DRUM_MODE, data = drum ? drumData(body) : voiceData(body); return data && { kind: drum ? 'drum' : 'voice', ...at, data }; }
  if (id.endsWith('MU')) return body.length === MULTI_SIZE ? { kind: 'multi', ...at, data: body } : null;
  if (id.endsWith('SY')) return body.length === SYSTEM_SIZE ? { kind: 'system', ...at, data: body } : null;
  return { kind: 'song', from: 0, no: 0, data: body };
}
/** A setting's message taken apart: { group, sub, param, value }; { tune } for the master tune; { status } what the unit reports (docs). */
export function parseChange(raw) {
  if (raw?.[0] !== 0xf0 || raw[1] !== YAMAHA || (raw[2] & 0xf0) !== 0x10 || raw.at(-1) !== 0xf7) return null;
  if (raw.length === 7 && raw[3] === 4 && raw[4] === 0x40) return { tune: raw[5] };
  if (raw.length !== 11 || raw[3] !== MODEL) return null;
  return raw[4] === 0x7f ? { status: raw[9] } : { group: raw[4], sub: raw[5], param: raw[7], value: (raw[8] << 7) | raw[9] };
}

// where a byte of the data is in the units' messages: [group, sub, param]
const effectAddress = (at) => [8, 0, at - EFFECT];
export function voiceAddress(at) {
  if (at >= EFFECT && at < EFFECT + 5) return effectAddress(at);
  if (at < MIX) return [2, 0, at];
  if (at < EL) return [3, Math.floor((at - MIX) / 9) << 4, (at - MIX) % 9];
  const e = Math.floor((at - EL) / EL_SIZE), o = (at - EL) % EL_SIZE;
  if (o < F1 || o >= 0x4f) return [7, e << 4, o];
  return o >= F2 && o < 0x4c ? [9, (e << 4) | 0x40, o - F2] : [9, e << 4, o - F1];
}
export const drumAddress = (at) => (at < KEY_AT ? voiceAddress(at) : [4, FIRST_KEY + ((at - KEY_AT) >> 3), (at - KEY_AT) & 7]);
export const multiAddress = (at) => (at >= EFFECT && at < PART_AT ? effectAddress(at) : at < PART_AT ? [0, 0, at] : [1, Math.floor((at - PART_AT) / 9), (at - PART_AT) % 9]);
/** ... and back: the byte a message of the unit is about, -1 for another. */
export function voiceAt({ group, sub, param }) {
  const e = (sub >> 4) & 3;
  if (group === 8) return param < 5 ? EFFECT + param : -1;
  if (group === 2) return param < MIX ? param : -1;
  if (group === 3) return param < 9 ? mixAt(e) + param : -1;
  if (group === 7) return param < EL_SIZE ? elAt(e) + param : -1;
  if (group === 9) return param >= 0x32 ? (param < 0x35 ? elAt(e) + F1 + param : -1) : param < 0x19 ? elAt(e) + (sub & 0x40 ? F2 : F1) + param : -1;
  return -1;
}
export const drumAt = (m) => (m.group === 4 ? (m.sub >= FIRST_KEY && m.sub < FIRST_KEY + KEYS && m.param < 8 ? KEY_AT + 8 * (m.sub - FIRST_KEY) + m.param : -1) : [2, 8].includes(m.group) ? voiceAt(m) : -1);
export const multiAt = (m) => (m.group === 8 ? voiceAt(m) : m.group === 0 ? (m.param < 0x0b ? m.param : -1) : m.group === 1 && m.sub < 16 && m.param < 9 ? PART_AT + 9 * m.sub + m.param : -1);

/** ms from the start of a message until the unit is ready for the next (measured with its OS). */
export function gapAfter(b) {
  if ((b[0] & 0xf0) === 0xc0) return 60;
  if (b[0] !== 0xf0 || b[1] !== YAMAHA) return 0;
  const wire = Math.ceil(b.length * 0.32), kind = b[2] & 0xf0;
  if (kind === 0x20) return b[12] === 0x56 ? 280 : b[12] === 0x4d ? 110 : 60;
  if (kind === 0x10) return b[4] === 0x0d ? 40 : b[4] === 8 ? (b[7] ? 40 : 75) : b[4] === 0x0f ? 20 : wire + 4;
  return wire + (b[14] === 0x53 ? 130 : 30);
}

// ------------------------------------------------------------------ parameters
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteName = (v) => `${NOTES[v % 12]}${Math.floor(v / 12) - 2}`;
const plus = (v) => (v > 0 ? `+${v}` : String(v));
const list = (names, from = 0) => names.map((n, i) => [from + i, n]);
const range = (a, b, f = String) => Array.from({ length: b - a + 1 }, (_, i) => [a + i, f(a + i)]);
const p = (k, label, group, offset, more = {}) => ({ key: k, label, group, offset, size: 1, ...more });
const upTo = (max, more = {}) => ({ min: 0, max, ...more });
const SIGNED = { bias: 64, min: -64, max: 63, format: plus };
const NOTE = { options: range(0, 127, noteName), control: 'list' };
const SWITCH = { options: list(['off', 'on']), control: 'switch' };
/** Sign and size in one byte: the bit `sign` is the minus. */
const sized = (at, max, sign) => ({ min: -max, max, format: plus, get: (d) => (d[at] & sign ? -(d[at] & (sign - 1)) : d[at] & (sign - 1)), set: (d, v) => { d[at] = v < 0 ? sign | -v : v; } });
const seven = (at) => sized(at, 7, 8);
const panText = (v) => (v === 0 ? 'C' : v < 0 ? `L${-v}` : `R${v}`);
const PAN = { bias: 32, min: -31, max: 31, format: panText };
const offset8 = (at) => ({ min: -127, max: 127, format: plus, get: (d) => d[at] - 128, set: (d, v) => { d[at] = v + 128; } });
const FULL_NAMES = { 1: 'Modulation', 2: 'Breath', 4: 'Foot Controller', 5: 'Portamento Time', 6: 'Data Entry', 7: 'Volume', 8: 'Balance', 10: 'Pan', 11: 'Expression', 64: 'Hold 1', 65: 'Portamento', 66: 'Sostenuto', 67: 'Soft', 69: 'Hold 2', 91: 'Effect', 92: 'Tremolo', 93: 'Chorus', 94: 'Celeste', 95: 'Phaser', 96: 'Data increment', 97: 'Data decrement', 98: 'NRPN', 99: 'NRPN', 100: 'RPN', 101: 'RPN' };
const CONTROLLER = { options: range(0, 121, (v) => (v === 121 ? 'Aftertouch' : D.CONTROLLERS[v] ? `CC ${v} ${FULL_NAMES[v] ?? D.CONTROLLERS[v]}` : `CC ${v}`)), control: 'list' };
export const waveText = (bank, v) => (bank ? `Card ${v + 1}` : D.WAVES[v] ? `${v + 1} ${D.WAVES[v]}` : String(v + 1));
const waveView = (bankAt) => (d) => (d[bankAt] ? { options: range(0, 98, (v) => waveText(1, v)), min: 0, max: 98 } : { options: range(0, D.WAVES.length - 1, (v) => waveText(0, v)), min: 0, max: D.WAVES.length - 1 });
const WAVE = (bankAt) => ({ options: range(0, 98, (v) => waveText(0, v)), control: 'list', dynamic: waveView(bankAt) });
const WAVE_BANK = { options: list(['Internal', 'Card']), relayout: true, help: 'Card: the waves of the card in the wave slot; without that card the unit takes only its first.' };

/** The effect: a type and the three settings it has. */
export function effectParams(group, section, hidden = () => false) {
  const at = EFFECT, q = (k, label, o, more) => ({ ...p(k, label, group, at + o, more), section });
  const view = (more) => (d, ctx) => (hidden(d) ? { hidden: true } : more?.(d, ctx) ?? {});
  return [
    q('fxtype', 'Type', 0, { options: list(D.EFFECTS.map((e) => e[0]), 1), relayout: true, dynamic: view(), set: (d, v) => { if (d[at] !== v) { d[at] = v; effectStart(d); } } }),
    q('fxlevel', 'Output Level', 1, upTo(100, { format: (v) => `${v} %`, dynamic: view() })),
    ...[0, 1, 2].map((i) => q(`fx${i + 1}`, `Setting ${i + 1}`, 2 + i, upTo(100, { dynamic: view((d) => {
      const [label, kind] = D.EFFECTS[d[at] - 1]?.[1][i] ?? [`Setting ${i + 1}`, 'pct100'], [unit, texts] = D.KINDS[kind];
      const show = (t) => (unit && !/^thru/.test(t) ? `${t} ${unit}` : t);
      return kind === 'dir' ? { label, options: list(texts), min: 0, max: 1 } : { label, min: 0, max: texts.length - 1, format: (v) => show(texts[v] ?? String(v)) };
    }) }))),
  ];
}
/** Our own start values of an effect type; the unit loads its own when a type is chosen, so the editor sends these along. */
export function effectStart(d) {
  const START = { sec: 14, lpf: 9, ms50: 20, ms300: 50, ms152: 30, half: 30, hpf: 0, size: 20, dir: 0, db: 6, bright: 6, pct99: 30, pct100: 60 };
  (D.EFFECTS[d[EFFECT] - 1]?.[1] ?? []).forEach(([, kind], i) => { d[EFFECT + 2 + i] = START[kind]; });
}

/** A chain of break points: each stays between its neighbours, as on the unit. */
const breakPoint = (at, i) => (d) => { const min = i ? d[at + i - 1] + 1 : 0, max = i < 3 ? d[at + i + 1] - 1 : 127; return { options: range(Math.min(min, d[at + i]), Math.max(max, d[at + i]), noteName) }; };
const scaling = (k, group, bp, ofs) => [0, 1, 2, 3].flatMap((i) => [
  p(`${k}bp${i + 1}`, `Break Point ${i + 1}`, group, bp + i, { ...NOTE, relayout: true, dynamic: breakPoint(bp, i) }), p(`${k}of${i + 1}`, `Offset ${i + 1}`, group, ofs + i, offset8(ofs + i)),
]);

function element(e) {
  const at = elAt(e), mx = mixAt(e), on = (d) => e < elements(d), K = (s) => `e${e + 1}_${s}`, RATE = upTo(63), LEVEL = SIGNED;
  const wrap = (section) => (x) => ({ ...x, key: K(x.key), section, dynamic: (d, ctx) => (on(d) ? x.dynamic?.(d, ctx) ?? {} : { hidden: true }) });
  const filter = (n, f) => {
    const g = `Filter ${n}`, eg = `Filter ${n} EG`, moved = (d) => d[f + 2] !== 1, q = (k, label, o, more) => p(`f${n}${k}`, label, eg, f + o, { ...more, dynamic: (d) => (moved(d) ? {} : { hidden: true }) });
    return [
      p(`f${n}type`, 'Type', g, f, { options: list(n === 1 ? ['through', 'low pass', 'high pass'] : ['through', 'low pass']), relayout: n === 1, set: (d, v) => { d[f] = v; if (v === 2) d[f + 1] = Math.min(HPF_TOP, d[f + 1]); } }),
      p(`f${n}cut`, 'Cutoff', g, f + 1, upTo(127, { dynamic: (d) => (d[f] === 2 ? { max: HPF_TOP } : {}) })),
      p(`f${n}mode`, 'Mode', g, f + 2, { options: list(['EG', 'LFO', 'EGVA']), relayout: true, help: 'What moves the cutoff: the filter\'s own envelope (EG, EGVA) or the element\'s LFO.' }),
      ...['1', '2', '3', '4'].map((x, i) => q(`r${x}`, `Rate ${x}`, 3 + i, RATE)), q('rr1', 'Release Rate 1', 7, RATE), q('rr2', 'Release Rate 2', 8, RATE),
      ...['0', '1', '2', '3', '4'].map((x, i) => q(`l${x}`, `Level ${x}`, 9 + i, LEVEL)), q('rl1', 'Release Level 1', 0x0e, LEVEL), q('rl2', 'Release Level 2', 0x0f, LEVEL),
      q('rs', 'Rate Scaling', 0x10, seven(f + 0x10)), ...scaling(`f${n}`, `Filter ${n} level scaling`, f + 0x11, f + 0x15),
    ];
  };
  return [
    ...[
      p('bank', 'Wave Bank', 'Wave', at, { ...WAVE_BANK, set: (d, v) => { d[at] = v; if (!v) d[at + 1] = Math.min(D.WAVES.length - 1, d[at + 1]); } }), p('wave', 'Wave', 'Wave', at + 1, WAVE(at)),
      p('fix', 'Frequency Mode', 'Wave', at + 2, { options: list(['normal', 'fixed']), relayout: true, help: 'fixed: every key plays the note selected here.' }), p('note', 'Fixed Note', 'Wave', at + 3, { ...NOTE, dynamic: (d) => (d[at + 2] ? {} : { hidden: true }) }), p('tune', 'Tune', 'Wave', at + 4, SIGNED),
      p('vol', 'Volume', 'Mix', mx, upTo(127)), p('det', 'Detune', 'Mix', mx + 1, seven(mx + 1)), p('shift', 'Note Shift', 'Mix', mx + 2, SIGNED), p('pan', 'Pan', 'Mix', mx + 7, PAN), p('ef', 'Effect Balance', 'Mix', mx + 8, upTo(100, { format: (v) => `${v} %`, help: 'How much of the element goes through the effect.' })),
      p('nlo', 'Note Limit Low', 'Limits', mx + 3, NOTE), p('nhi', 'Note Limit High', 'Limits', mx + 4, NOTE), p('vlo', 'Velocity Limit Low', 'Limits', mx + 5, { min: 1, max: 127 }), p('vhi', 'Velocity Limit High', 'Limits', mx + 6, { min: 1, max: 127 }),
      p('amode', 'Mode', 'Amplitude EG', at + 0x4f, { options: list(['normal', 'hold']), relayout: true, help: 'hold: starts at full level for the Hold Time, without an attack.' }),
      p('ar1', 'Rate 1', 'Amplitude EG', at + 0x50, { ...RATE, dynamic: (d) => ({ label: d[at + 0x4f] ? 'Hold Time' : 'Rate 1' }) }), p('ar2', 'Rate 2', 'Amplitude EG', at + 0x51, RATE), p('al2', 'Level 2', 'Amplitude EG', at + 0x55, RATE), p('ar3', 'Rate 3', 'Amplitude EG', at + 0x52, RATE),
      p('al3', 'Level 3', 'Amplitude EG', at + 0x56, RATE), p('ar4', 'Rate 4', 'Amplitude EG', at + 0x53, RATE), p('arr', 'Release Rate', 'Amplitude EG', at + 0x54, RATE), p('ars', 'Rate Scaling', 'Amplitude EG', at + 0x57, seven(at + 0x57)),
      ...scaling('a', 'Level scaling', at + 0x58, at + 0x5c),
      p('avel', 'Velocity', 'Sensitivity', at + 0x60, seven(at + 0x60)), p('avr', 'Velocity to Rate', 'Sensitivity', at + 0x61, SWITCH), p('ams', 'Amplitude Mod', 'Sensitivity', at + 0x62, seven(at + 0x62)), p('pms', 'Pitch Mod', 'Sensitivity', at + 5, upTo(7)),
      p('lwave', 'Wave', 'LFO', at + 0x17, { options: list(['triangle', 'saw down', 'saw up', 'square', 'sine', 'sample & hold']) }), p('lspd', 'Speed', 'LFO', at + 0x12, upTo(99)), p('ldly', 'Delay', 'LFO', at + 0x13, upTo(99)), p('lph', 'Phase', 'LFO', at + 0x18, upTo(99)),
      p('lpm', 'Pitch Mod Depth', 'LFO', at + 0x14, upTo(127)), p('lam', 'Amplitude Mod Depth', 'LFO', at + 0x15, upTo(127)), p('lcm', 'Cutoff Mod Depth', 'LFO', at + 0x16, upTo(127, { help: 'For a filter whose Mode is LFO.' })),
      ...['0', '1', '2', '3'].map((x, i) => p(`pl${x}`, `Level ${x}`, 'Pitch EG', at + 0x0a + i, LEVEL)), ...['1', '2', '3'].map((x, i) => p(`pr${x}`, `Rate ${x}`, 'Pitch EG', at + 6 + i, RATE)), p('prr', 'Release Rate', 'Pitch EG', at + 9, RATE), p('prl', 'Release Level', 'Pitch EG', at + 0x0e, LEVEL),
      p('prng', 'Range', 'Pitch EG', at + 0x0f, { options: [[3, '1/2 octave'], [2, '1 octave'], [1, '2 octaves']] }), p('prs', 'Rate Scaling', 'Pitch EG', at + 0x10, seven(at + 0x10)), p('pvel', 'Velocity', 'Pitch EG', at + 0x11, SWITCH),
    ].map(wrap(`el${e + 1}`)),
    ...[...filter(1, at + F1), ...filter(2, at + F2), p('res', 'Resonance', 'Both filters', at + 0x4c, upTo(99)), p('fvel', 'Velocity Sens', 'Both filters', at + 0x4d, seven(at + 0x4d)), p('fmod', 'Mod Sens', 'Both filters', at + 0x4e, seven(at + 0x4e))].map(wrap(`fl${e + 1}`)),
  ];
}
const inSection = (section, params) => params.map((x) => ({ ...x, section }));
const pick = (k, label, at, more) => p(k, label, 'Controllers', at, more);
export const VOICE_PARAMS = [
  ...inSection('voice', [
    p('mode', 'Mode', 'Voice', MODE, { options: [[5, '1 element'], [6, '2 elements'], [7, '4 elements']], relayout: true }), p('volume', 'Total Volume', 'Voice', 0x22, upTo(127)),
    p('bend', 'Pitch Bend Range', 'Voice', 0x10, upTo(12)), p('atbias', 'Aftertouch Pitch Bias', 'Voice', 0x11, { ...sized(0x11, 12, 16), help: 'Semitones at full aftertouch.' }), p('random', 'Random Pitch', 'Voice', 0x20, upTo(7)),
    ...[['Pitch Mod', 0x12], ['Amplitude Mod', 0x14], ['Cutoff Mod', 0x16], ['Cutoff', 0x18], ['EG Bias', 0x1c], ['Volume', 0x1e]].flatMap(([name, at], i) => [pick(`c${i}`, `${name} Controller`, at, CONTROLLER), pick(`c${i}r`, i === 5 ? 'Volume Minimum' : `${name} Range`, at + 1, upTo(127))]),
  ]),
  ...effectParams('Effect', 'voice'), ...[0, 1, 2, 3].flatMap(element),
];
export const VOICE_SECTIONS = [['voice', 'Voice'], ...[1, 2, 3, 4].flatMap((n) => [[`el${n}`, `Element ${n}`], [`fl${n}`, `Element ${n} filters`]])].map(([k, label]) => ({ key: k, label }));

/** 'SY55' has no outputs to choose; the TG55 has two single ones beside the stereo pair. */
const OUTPUTS = ['Stereo', 'off', '1', '2', '1 + 2', 'as the voice'];
const flags = (at) => ({ get: (d) => (d[at] >> 6) & 1, set: (d, v) => { d[at] = (d[at] & 0x3f) | (v << 6); } });
const output = (k, group, at, n) => p(k, 'Output', group, at, { options: list(OUTPUTS.slice(0, n)), get: (d) => d[at] & 7, set: (d, v) => { d[at] = (d[at] & 0x78) | v; } });

const drumColumns = (tg) => ['on', 'bank', 'wave', 'vol', 'tune', 'shift', 'pan', 'ef', 'alt', ...(tg ? ['out'] : [])];
export const drumParams = (tg) => [
  ...inSection('set', [p('volume', 'Total Volume', 'Drum set', 0x22, upTo(127)), pick('c5', 'Volume Controller', 0x1e, CONTROLLER), pick('c5r', 'Volume Minimum', 0x1f, upTo(127))]), ...effectParams('Effect', 'set'),
  ...inSection('keys', Array.from({ length: KEYS }, (_, i) => {
    const at = KEY_AT + 8 * i, n = FIRST_KEY + i, g = noteName(n), bit = (b) => ({ get: (d) => (d[at] >> b) & 1, set: (d, v) => { d[at] = (d[at] & ~(1 << b)) | (v << b); } });
    const all = {
      on: () => p(`on${n}`, 'On', g, at, { ...SWITCH, ...bit(5), help: 'Off: the key is silent; its settings are sent when it is switched on.' }), alt: () => p(`alt${n}`, 'Alternate Group', g, at, { ...SWITCH, ...bit(6), help: 'Keys with it on cut each other off (closed and open hi-hat).' }),
      bank: () => p(`bank${n}`, 'Wave Bank', g, at + 1, { ...WAVE_BANK, set: (d, v) => { d[at + 1] = v; if (!v) d[at + 2] = Math.min(D.WAVES.length - 1, d[at + 2]); } }), wave: () => p(`wave${n}`, 'Wave', g, at + 2, { ...WAVE(at + 1), relayout: true }),
      vol: () => p(`vol${n}`, 'Volume', g, at + 3, upTo(127)), tune: () => p(`tune${n}`, 'Tune', g, at + 4, SIGNED), shift: () => p(`shift${n}`, 'Note Shift', g, at + 5, { ...SIGNED, min: -48, max: 36 }), pan: () => p(`pan${n}`, 'Pan', g, at + 6, PAN), ef: () => p(`ef${n}`, 'Effect Balance', g, at + 7, upTo(100, { format: (v) => `${v} %` })),
      out: () => output(`out${n}`, g, at, 5),
    };
    return drumColumns(tg).map((c) => all[c]());
  }).flat()),
];
export const DRUM_SECTIONS = [{ key: 'keys', label: 'Keys' }, { key: 'set', label: 'Set' }];
/** The keys of a drum set as the page's table. */
export const drumKit = (params, tg) => ({
  section: 'keys', label: 'Keys C1 - C6', octave: -2,
  maps: (d) => [{ key: 'set', label: nameOf(d, 1), kit: { label: nameOf(d, 1), notes: Array.from({ length: KEYS }, (_, i) => i).filter((i) => d[KEY_AT + 8 * i] & KEY_ON).map((i) => ({ note: FIRST_KEY + i, label: waveText(d[KEY_AT + 8 * i + 1], d[KEY_AT + 8 * i + 2]).replace(/^\d+ /, '') })) } }],
  columns: [['on', 'On'], ['bank', 'Bank'], ['wave', 'Wave'], ['vol', 'Volume'], ['tune', 'Tune'], ['shift', 'Shift'], ['pan', 'Pan'], ['ef', 'Effect'], ['alt', 'Alt. Group'], ...(tg ? [['out', 'Output']] : [])].map(([k, label]) => ({ key: k, label, ...(k === 'on' ? { dims: true } : {}) })),
  param: (() => { const by = new Map(params.map((x) => [x.key, x])); return (_m, c, note) => by.get(`${c}${note}`); })(),
  channel: (_m, g) => g.ctx.channel,
});

export const voiceNumber = (bank, i) => `${bank === 1 ? 'P' : 'I'}${String(i + 1).padStart(2, '0')}`;
/** The voices of a bank by number and name; 63 and 64 are the drum sets. */
const voiceChoices = (bank, ctx) => programChoices(ctx, { count: 64, label: (v) => voiceNumber(bank, v), names: { get: (k) => {
  const v = Number(k.split(':')[1]);
  return bank === 1 ? D.PRESET_VOICES[v] : (v < 62 ? ctx?.names?.voice : ctx?.names?.drum)?.get?.(`0:${v < 62 ? v : v - 62}`);
} } });
const ownEffect = (d) => d[0x0a] > 0;
export const multiParams = (tg) => [
  ...inSection('common', [p('source', 'Effect', 'Multi', 0x0a, { options: list(['the multi\'s own', ...Array.from({ length: 16 }, (_, i) => `of channel ${i + 1}'s voice`)]), relayout: true, control: 'list' })]),
  ...effectParams('Effect', 'common', ownEffect),
  ...Array.from({ length: 16 }, (_, n) => {
    const at = PART_AT + 9 * n, g = `Channel ${n + 1}`, on = (d) => !!(d[at] & 0x40);
    return [
      p('on', 'On', g, at, { ...SWITCH, ...flags(at), relayout: true }), p('bank', 'Bank', g, at + 1, { options: list(['Internal', 'Preset']), relayout: true }),
      p('voice', 'Voice', g, at + 2, { options: voiceChoices(0, null), control: 'list', dynamic: (d, ctx) => ({ options: voiceChoices(d[at + 1], ctx) }) }),
      p('vol', 'Volume', g, at + 3, upTo(127)), p('tune', 'Tune', g, at + 4, SIGNED), p('shift', 'Note Shift', g, at + 5, SIGNED), p('pan', 'Pan', g, at + 6, { ...PAN, min: -32, format: (v) => (v === -32 ? 'voice' : panText(v)), help: 'voice: as each voice has it.' }),
      p('ef', 'Effect Level', g, at + 7, upTo(100, { format: (v) => `${v} %` })), p('res', 'Reserved Notes', g, at + 8, upTo(16, { help: 'Notes kept free for this channel.' })), ...(tg ? [output('out', g, at, 6)] : []),
    ].map((x) => ({ ...x, key: `p${n + 1}_${x.key}`, section: `p${n + 1}`, dynamic: x.key === 'on' ? undefined : (d, ctx) => (on(d) ? x.dynamic?.(d, ctx) ?? {} : { hidden: true }) }));
  }).flat(),
];
export const MULTI_SECTIONS = [{ key: 'common', label: 'Multi' }, ...Array.from({ length: 16 }, (_, n) => ({ key: `p${n + 1}`, label: `Channel ${n + 1}` }))];

const CHANNELS = range(0, 15, (v) => String(v + 1));
export const systemParams = (tg) => [
  p('tune', 'Master Tune', 'Unit', 1, SIGNED), p('trans', 'Transpose', 'Unit', 0, SIGNED), p('curve', 'Velocity Curve', 'Unit', 2, { options: list(['1 normal', '2 soft 1', '3 soft 2', '4 easy', '5 wide', '6 hard', '7 cross 1', '8 cross 2']) }), p('fx', 'Effect', 'Unit', 9, SWITCH),
  p('rx', 'Receive Channel', 'MIDI', 4, { options: [...CHANNELS, [16, 'omni']], help: 'For voices. A multi listens to all 16 channels.' }), p('notes', 'Receive Notes', 'MIDI', 0x0b, { options: list(['all', 'odd', 'even']), help: 'odd and even: two units share the notes.' }),
  ...(tg ? [] : [p('tx', 'Keyboard Channel', 'MIDI', 3, { options: CHANNELS }), p('local', 'Local', 'MIDI', 5, SWITCH)]),
  p('prog', 'Program Change', 'MIDI', PROGRAM_AT, { options: list(['off', 'normal', 'direct']), help: 'normal: 0-63 select a voice of the bank in use. direct: 122-127 select a bank first.' }), p('protect', 'Bulk Protect', 'MIDI', PROTECT_AT, { ...SWITCH, help: 'On: voices are not taken into memory. Store switches it off.' }),
  p('dev', 'Device Number', 'MIDI', DEVICE_AT, { options: [[0, 'off'], ...range(1, 16), [17, 'all']], readOnly: true, help: 'Set on the unit: with another number it stops answering this editor.' }),
  p('card', 'Card Bank', 'Unit', 0x0a, { options: list(['1', '2']), control: 'list', help: 'The half of a voice card in use.' }),
];
/** What a changed setting sends. */
const send = (address) => (x, _v, d, ctx) => change(ctx, ...address(x.offset), d[x.offset]);
/** The new effect type, then our start values for it. */
const effectMsgs = (d, ctx) => [0, 2, 3, 4].map((i) => change(ctx, 8, 0, i, d[EFFECT + i]));
export const sendVoiceParam = (x, v, d, ctx) => (x.key === 'mode' ? dumpMsg(ctx, 'voice', EDIT, 0, d) : x.key === 'fxtype' ? effectMsgs(d, ctx) : /_bank$/.test(x.key) ? [0, 1].map((i) => change(ctx, ...voiceAddress(x.offset + i), d[x.offset + i])) : send(voiceAddress)(x, v, d, ctx));
/** A key or a part that is off takes no settings: they stay on the page and all go when it is switched on. */
const block = (address, d, ctx, from, size) => Array.from({ length: size }, (_, i) => change(ctx, ...address(from + i), d[from + i]));
export const sendDrumParam = (x, v, d, ctx) => (x.key === 'fxtype' ? effectMsgs(d, ctx) : x.section === 'keys' ? sendKey(x, d, ctx) : send(drumAddress)(x, v, d, ctx));
function sendKey(x, d, ctx) {
  const from = x.offset - ((x.offset - KEY_AT) & 7);
  if (!(d[from] & KEY_ON)) return /^on/.test(x.key) ? change(ctx, ...drumAddress(from), d[from]) : null;
  return /^on/.test(x.key) ? block(drumAddress, d, ctx, from, 8) : /^bank/.test(x.key) ? block(drumAddress, d, ctx, from + 1, 2) : change(ctx, ...drumAddress(x.offset), d[x.offset]);
}
export function sendMultiParam(x, v, d, ctx) {
  if (x.key === 'fxtype') return effectMsgs(d, ctx);
  if (x.section === 'common') return send(multiAddress)(x, v, d, ctx);
  const from = x.offset - ((x.offset - PART_AT) % 9), on = /_on$/.test(x.key);
  return !(d[from] & PART_ON) ? (on ? change(ctx, ...multiAddress(from), d[from]) : null) : on ? block(multiAddress, d, ctx, from, 9) : change(ctx, ...multiAddress(x.offset), d[x.offset]);
}
export const sendSystemParam = (x, _v, d, ctx) => (x.offset === 1 ? tuneMsg(ctx, d[1]) : change(ctx, 0x0f, 0, x.offset, d[x.offset]));
/** The system settings as they may be sent: with the unit's own device number and card bank, the protection off. */
export function systemToSend(d, ctx) {
  const own = ctx?.data?.system, out = Uint8Array.from(d);
  out[DEVICE_AT] = own?.length === SYSTEM_SIZE ? own[DEVICE_AT] : dev(ctx) + 1;
  return out;
}

// ------------------------------------------------------------------ names, start contents
const clean = (c) => (c >= 32 && c < 126 ? c : 32);
/** at: 1 in a voice and a drum set, 0 in a multi. */
export const nameOf = (d, at = 1) => String.fromCharCode(...Array.from(d.subarray(at, at + NAME_LEN), clean)).trimEnd();
export const setName = (d, s, at = 1) => { for (let i = 0; i < NAME_LEN; i++) d[at + i] = clean(String(s ?? '').charCodeAt(i)); return d; };
export const nameChanges = (ctx, d, before, at = 1) => Array.from({ length: NAME_LEN }, (_, i) => at + i).filter((i) => d[i] !== before?.[i]).map((i) => change(ctx, at ? 2 : 0, 0, i, d[i]));

export function elementInit(d, e) {
  const at = elAt(e);
  d.set([127, 0, 64, 0, 127, 1, 127, 32, 50], mixAt(e));
  d.fill(0, at, at + EL_SIZE);
  d[at + 1] = 38; d[at + 3] = 60; d[at + 4] = 64; d[at + 5] = 3; // the saw wave
  d.set([40, 40, 40, 63, 64, 64, 64, 64, 64, 2], at + 6); // a flat pitch envelope of one octave
  d.set([60, 0, 0, 0, 0, 0, 0], at + 0x12);
  for (const f of [at + F1, at + F2]) { d.set([0, 127, 0, 63, 63, 63, 63, 63, 63], f); d.fill(64, f + 9, f + 0x10); d.set([24, 48, 72, 96, 128, 128, 128, 128], f + 0x11); }
  d.set([0, 63, 40, 30, 0, 45, 63, 63], at + 0x4f);
  d.set([24, 48, 72, 96, 128, 128, 128, 128, 3, 0, 0], at + 0x58);
}
const start = (size) => { const d = new Uint8Array(size); setName(d, 'Init'); d[EFFECT] = 1; d[EFFECT + 1] = 100; effectStart(d); d.set([2, 0, 1, 20, 12, 0, 1, 0, 12, 0, 0, 0, 2, 0, 14, 0], 0x10); d[0x22] = 127; return d; };
export function voiceInit() { const d = start(VOICE_SIZE); d[MODE] = 5; for (let e = 0; e < 4; e++) elementInit(d, e); return d; }
export function drumInit() {
  const d = start(DRUM_SIZE);
  d[MODE] = DRUM_MODE;
  d.fill(0, 0x10, 0x22); d[0x1e] = 14;
  const at = { 36: 58, 37: 64, 38: 61, 39: 71, 40: 62, 41: 66, 42: 67, 43: 66, 44: 67, 45: 65, 46: 68, 47: 65, 48: 65, 49: 69, 51: 70, 56: 72, 70: 73 }; // plain waves of our choice where General MIDI has them
  for (let i = 0; i < KEYS; i++) { const n = FIRST_KEY + i, w = at[n]; d.set([w === undefined ? 0 : KEY_ON | ([42, 44, 46].includes(n) ? 0x40 : 0), 0, w ?? 0, 110, 64, 64, 32, 20], KEY_AT + 8 * i); }
  return d;
}
export function multiInit() {
  const d = new Uint8Array(MULTI_SIZE);
  setName(d, 'Init', 0); d[EFFECT] = 1; d[EFFECT + 1] = 100; effectStart(d);
  for (let n = 0; n < 16; n++) d.set([n ? 0 : 0x40, 0, 0, 127, 64, 64, 32, 50, 0], PART_AT + 9 * n);
  return d;
}
export const systemInit = () => Uint8Array.from([64, 64, 0, 0, 16, 1, 1, 0, 2, 1, 0, 0, 0, 0, 0, 0]);
