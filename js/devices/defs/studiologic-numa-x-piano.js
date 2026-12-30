// Studiologic Numa X Piano (73, 88 and GT, firmware 3.0.3). The controllers come from the maker's MIDI implementation chart, the programs
// and Favorites and their messages from the panel program, run in an emulator (tools/studiologic/numax_emu.py);
// docs/devices/studiologic-numa-x-piano.md.
//
// Programs and Favorites are read and stored as System Exclusive at USB. There is no message for the sound that plays now: its controls
// go as controllers on the Common Channel (or, for a few, on the channel of the zone). A setting without a controller counts from the
// next time the program is stored.
import { emptyReport, COMMON_MODEL } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { byteName } from '../generic/namefield.js';
import { programList } from '../generic/program-list.js';
import { hashBytes, tidy, clamp, nearestName } from './translate-helpers.js';
import { BANKS, SOUNDS, FX_A, FX_B, DELAYS, REVERBS, KNOB, STICK1, STICK2, TOUCH, PEDALS, TIMES } from './studiologic-numa-x-lists.js';

const NAME = 'Numa X Piano', FAMILY = 'studiologic-numa-x-piano', ZONES = [0, 1, 2, 3];
const seq = (n, f = (i) => i) => Array.from({ length: n }, (_, i) => f(i)), opts = (l) => l.map((t, i) => [i, t]);
const NOTE = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'], note = (v) => `${NOTE[v % 12]}${Math.floor(v / 12) - 1}`;
const cc = (ch, c, v) => [0xb0 | ch, c, v & 127], plus = (v) => `${v > 64 ? '+' : ''}${v - 64}`;
export const PROGRAMS = 250, FAVORITES = 16;
const pLabel = (n) => `P${String(n + 1).padStart(3, '0')}`, fLabel = (n) => `F${String(n + 1).padStart(2, '0')}`;

// ---------------------------------------------------------------- the messages
const HEAD = [0xf0, 0x00, 0x20, 0x1a, 0x00], KIND = { program: 6, favorite: 7 }, SIZE = { program: 300, favorite: 72 }, COUNT = { program: PROGRAMS, favorite: FAVORITES };
/** The number of the model in each message. 0D is the one in the panel program, 0F a model with another keyboard. */
export const MODELS = [0x0d, 0x0f, 0x0e];
const READ = 2, DUMP = 3; // (0 and 1 are the same between the unit's own processors)
const xor = (b, from, to) => { let x = 0; for (let i = from; i < to; i++) x ^= b[i]; return x; };
export const request = (kind, n, model = MODELS[0]) => [...HEAD, model, READ, 8, KIND[kind], 0, n >> 7, n & 127, 0xf7];
export function toMessage(kind, n, d, model = MODELS[0]) { const m = [...HEAD, model, DUMP, 8, KIND[kind], 0, n >> 7, n & 127, ...d]; return [...m, xor(m, 1, m.length), 0xf7]; }
/** { kind, n, model, data } of a whole program or Favorite, else null. */
export function fromMessage(raw) {
  if (!raw || HEAD.some((b, i) => raw[i] !== b) || !MODELS.includes(raw[5]) || (raw[6] !== DUMP && raw[6] !== 1) || raw[7] !== 8) return null;
  const kind = raw[8] === KIND.program ? 'program' : raw[8] === KIND.favorite ? 'favorite' : null; if (!kind || raw.length !== 14 + SIZE[kind] || raw[raw.length - 1] !== 0xf7) return null;
  const n = raw[10] << 7 | raw[11]; if (n >= COUNT[kind] || xor(raw, 1, raw.length - 2) !== raw[raw.length - 2]) return null;
  const data = Uint8Array.from(raw).slice(12, -2); return data.some((b) => b > 127) ? null : { kind, n, model: raw[5], data };
}
const isRead = (raw) => raw?.length === 13 && HEAD.every((b, i) => raw[i] === b) && raw[6] === READ && raw[7] === 8 && (raw[8] === 6 || raw[8] === 7) && (raw[10] << 7 | raw[11]) < (raw[8] === 6 ? PROGRAMS : FAVORITES);

// ---------------------------------------------------------------- a program: 300 bytes
const R = {
  zone: 0x12, split: 0x13, ranges: 0x14, point: 0x15, side: 0x16, bank: 0x1a, sound: 0x1e, status: 0x22, port: 0x26, channel: 0x2a, level: 0x2e, program: 0x32, msb: 0x36, lsb: 0x3a, low: 0x3e, high: 0x42,
  octave: 0x52, transpose: 0x56, touch: 0x5a, stick1x: 0x62, stick1y: 0x66, stick2: 0x6a, pedal: 0x6e, knob: 0x7a, midi: 0x8a, zoom: 0x8e, aOn: 0xbe, bOn: 0xc2, aType: 0xc6, bType: 0xca, aAmount: 0xce, bAmount: 0xd2, aP: 0xd6, bP: 0xe2,
  delayOn: 0xee, reverbOn: 0xef, delayType: 0xf0, reverbType: 0xf1, delaySend: 0xf2, reverbSend: 0xf6, delayP: 0xfa, reverbP: 0xfd, delayTo: 0x104, reverbTo: 0x108, high8: 0x10c, mark: 0x110, pan: 0x111, mono: 0x115,
}, LENGTH = 15;
/** Zoom controls: [place in a program, name, controller of the sound processor]. Synth sounds have twelve and two switches. */
const PIANO = [[0, 'Tone', 74], [1, 'Strings resonance', 45], [2, 'Duplex', 46], [3, 'Staccato', 116]], ELECTRIC = [[0, 'Gain', 80], [1, 'Offset', 81], [2, 'Tines', 82], [3, 'Preamp', 83]];
const PLAIN = [[0, 'Cutoff', 74], [1, 'Resonance', 71], [2, 'Attack', 73], [3, 'Release', 72]];
const SYNTH = [...PLAIN, [4, 'Filter attack', 85], [5, 'Filter decay', 86], [11, 'Filter sustain', 87], [6, 'Filter release', 88], [7, 'LFO rate', 105], [8, 'LFO depth', 106], [10, 'Glide', 5], [9, 'Velocity', 111]];
const zoomOf = (bank) => [PIANO, ELECTRIC, PLAIN, PLAIN, PLAIN, SYNTH, PLAIN, PLAIN][bank] ?? PLAIN;
/** An own program: one piano over all keys. */
function init() {
  const d = new Uint8Array(SIZE.program), all = (at, v) => ZONES.forEach((z) => { d[at + z] = typeof v === 'function' ? v(z) : v; });
  d[0] = 0x73; d.set([...'NEW PROGRAM    '].map((c) => c.charCodeAt(0)), 1);
  d[R.point] = 60; all(R.side, 1); d[R.status] = 1; all(R.port, 1); all(R.channel, (z) => z); all(R.level, 100); all(R.low, 21); all(R.high, 108); all(R.octave, 64); all(R.transpose, 64);
  for (let k = 0; k < 4; k++) all(R.knob + 4 * k, 20 + k); d.fill(64, R.zoom, R.zoom + 48); all(R.aType, 1); all(R.bType, 1); all(R.aAmount, 64); all(R.bAmount, 64); d.fill(64, R.aP, R.bP + 12);
  d[R.reverbOn] = 1; d[R.delayType] = 1; d[R.reverbType] = 3; d.set([55, 30, 30], R.delayP); d.set([64, 64, 64], R.reverbP); all(R.reverbSend, 20); all(R.reverbTo, 1); d[R.mark] = 0x55; all(R.pan, 64);
  return d;
}
const P = [], add = (key, label, section, group, offset, x = {}) => P.push({ key, label, section, group, offset, min: 0, max: 127, ...x });
const ON = { options: opts(['Off', 'On']), control: 'switch' }, STORED = 'You hear it when the program is stored.';
const bit = (at, n) => ({ offset: undefined, get: (d) => (d[at] >> n) & 1, set: (d, v) => { d[at] = v ? d[at] | (1 << n) : d[at] & ~(1 << n); } });
const send = (on, v) => (on ? v : 0);
/** A value whose 128 is a flag of its own, since a message carries seven bits. */
const wide = (at, flag, z) => ({ offset: undefined, get: (d) => ((d[at] === 0 && d[R.high8 + z] & flag) ? 128 : d[at]), set: (d, v) => { d[at] = v & 127; d[R.high8 + z] = v === 128 ? d[R.high8 + z] | flag : d[R.high8 + z] & ~flag; } });

add('split', 'Split', 'common', 'Keyboard', R.split, { ...ON, relayout: true, live: (d, c) => [cc(c, 9, d[R.split])] });
add('ranges', 'Split type', 'common', 'Keyboard', R.ranges, { options: opts(['One split point', 'A key range per zone']), relayout: true, dynamic: (d) => ({ hidden: !d[R.split] }), help: STORED });
add('point', 'Split point', 'common', 'Keyboard', R.point, { min: 21, max: 108, format: note, dynamic: (d) => ({ hidden: !d[R.split] || !!d[R.ranges] }), help: `The lowest key of the right side. ${STORED}` });
const master = (key, label, on, type, list, at, c, names) => {
  const type_ = (d, ch) => cc(ch, c, send(d[on], d[type]));
  add(`${key}.on`, 'On', 'common', label, on, { ...ON, live: (d, ch) => [type_(d, ch)] });
  add(`${key}.type`, 'Type', 'common', label, type, { options: opts(list), live: (d, ch) => [type_(d, ch)] });
  names.forEach(([n, x], i) => add(`${key}.p${i + 1}`, n, 'common', label, at + i, { ...x, live: (d, ch) => [cc(ch, c + 1 + i, d[at + i])] }));
};
master('delay', 'Delay', R.delayOn, R.delayType, DELAYS, R.delayP, 56, [['Time', { format: (v) => TIMES[v] ?? String(v) }], ['Feedback'], ['High damping']]);
master('reverb', 'Reverb', R.reverbOn, R.reverbType, REVERBS, R.reverbP, 60, [['Time'], ['Early reflections'], ['High damping']]);

const internal = (d, z) => !d[R.midi + z];
for (const z of ZONES) {
  const S = `z${z + 1}`, own = (x = {}) => ({ ...x, dynamic: (d, ctx) => { const more = x.dynamic?.(d, ctx) ?? {}; return { ...more, hidden: !internal(d, z) || !!more.hidden }; }, ...(x.live ? { live: (d, c) => (internal(d, z) ? x.live(d, c) : []) } : {}) });
  const outside = (x = {}) => ({ help: STORED, ...x, dynamic: (d) => ({ hidden: internal(d, z) }) });
  const q = (key, label, group, offset, x) => add(`${S}.${key}`, label, S, group, offset, x);
  const zoom = (d) => zoomOf(d[R.bank + z]), at = R.zoom + 12 * z;
  const zoomMsgs = (d, c, [i, , code]) => (i < 4 ? [cc(c, 40 + 4 * z + i, d[at + i])] : [cc(z, code, d[at + i]), ...(code === 5 ? [cc(z, 65, d[at + i] ? 65 : 1)] : code === 111 ? [cc(z, 110, 8 + Math.floor((d[at + i] * 119) / 127))] : [])]);
  const mono = (d) => { const m = d[R.mono + z] & 1, l = d[R.mono + z] & 2; return [cc(z, 126, m), cc(z, 68, m && !l ? 65 : 1)]; };
  const allZoom = (d, c) => [...zoom(d).flatMap((k) => zoomMsgs(d, c, k)), ...(zoom(d) === SYNTH ? mono(d) : [])];
  const bankMsgs = (d, c) => [cc(c, 16 + z, d[R.bank + z]), cc(c, 20 + z, d[R.sound + z]), ...allZoom(d, c)];

  q('status', 'Status', 'Zone', R.status + z, { options: opts(['Off', 'On', 'Muted']), live: (d, c) => [cc(c, 12 + z, d[R.status + z])], help: 'Muted: only MIDI plays the zone, not the keys.' });
  q('midi', 'Plays', 'Zone', R.midi + z, { options: opts(['A sound of the unit', 'MIDI out']), relayout: true, help: STORED });
  q('bank', 'Bank', 'Zone', R.bank + z, own({ options: opts(BANKS), relayout: true, set: (d, v) => { if (d[R.bank + z] !== v) d[R.sound + z] = 0; d[R.bank + z] = v; }, live: bankMsgs }));
  q('sound', 'Sound', 'Zone', R.sound + z, own({ options: seq(128, (i) => [i, String(i)]), keyRange: false, dynamic: (d) => ({ options: seq(128, (i) => { const n = SOUNDS[d[R.bank + z]]?.[i]; return [i, n ? `${i} ${n}` : String(i)]; }) }), live: (d, c) => bankMsgs(d, c).slice(1), help: 'The names are of the maker\'s list of 2023. Sounds that you added, and those of firmware 3, can have other names.' }));
  q('level', 'Level', 'Zone', R.level + z, { live: (d, c) => [cc(c, 33 + z, d[R.level + z])] });
  q('pan', 'Pan', 'Zone', R.pan + z, { format: (v) => (v === 64 ? 'Center' : v < 64 ? `L${64 - v}` : `R${v - 64}`), live: (d) => (internal(d, z) ? [cc(z, 10, d[R.pan + z])] : []) });
  q('octave', 'Octave', 'Zone', R.octave + z, { min: 61, max: 67, options: seq(7, (i) => [61 + i, plus(61 + i)]), help: STORED });
  q('transpose', 'Transpose', 'Zone', R.transpose + z, { min: 53, max: 75, format: plus, help: STORED });
  q('side', 'Side of the split', 'Zone', R.side + z, { options: opts(['Left', 'Right', 'Both']), dynamic: (d) => ({ hidden: !d[R.split] || !!d[R.ranges] }), help: STORED });
  q('low', 'Lowest key', 'Zone', R.low + z, { min: 21, max: 108, format: note, dynamic: (d) => ({ hidden: !d[R.split] || !d[R.ranges] }), help: STORED });
  q('high', 'Highest key', 'Zone', R.high + z, { min: 21, max: 108, format: note, dynamic: (d) => ({ hidden: !d[R.split] || !d[R.ranges] }), help: STORED });
  for (let i = 0; i < 12; i++) q(`zoom${i + 1}`, `Sound control ${i + 1}`, 'Sound', at + i, own({
    dynamic: (d) => { const k = zoom(d).find(([n]) => n === i); return k ? { label: k[1], ...(k[2] === 111 ? { format: (v) => String(127 - v) } : {}) } : { hidden: true }; }, format: (v) => String(v),
    live: (d, c) => { const k = zoom(d).find(([n]) => n === i); return k ? zoomMsgs(d, c, k) : []; },
  }));
  const synth = (x) => own({ ...ON, ...x, dynamic: (d) => ({ hidden: zoom(d) !== SYNTH }), live: mono });
  q('mono', 'Mono', 'Sound', undefined, synth(bit(R.mono + z, 0))); q('legato', 'Legato', 'Sound', undefined, synth({ ...bit(R.mono + z, 1), help: 'With Mono on. Firmware 3.0.3 ignores this setting when it loads a program: set it again to hear it.' }));
  for (const [X, list, on, type, amount, p, c0] of [['A', FX_A, R.aOn + z, R.aType + z, R.aAmount + z, R.aP + 3 * z, 68 + 5 * z], ['B', FX_B, R.bOn + z, R.bType + z, R.bAmount + z, R.bP + 3 * z, 100 + 5 * z]]) {
    const G = `Effect ${X}`, k = X.toLowerCase(), info = (d) => list[d[type]] ?? list[0];
    const all = (d, c) => { const v = send(d[on], info(d)[1]); return [cc(c, c0 + 1, v), ...(v ? [0, 1, 2].map((i) => cc(c, c0 + 2 + i, d[p + i])) : [])]; }; // (the unit sets the three controls when the type changes)
    q(`${k}.on`, 'On', G, on, own({ ...ON, live: all }));
    q(`${k}.type`, 'Type', G, type, own({ options: opts(list.map(([n]) => n)), relayout: true, live: all }));
    q(`${k}.amount`, 'Amount', G, amount, own({ live: (d, c) => [cc(c, c0, d[amount])] }));
    for (let i = 0; i < 3; i++) q(`${k}.p${i + 1}`, `Control ${i + 1}`, G, p + i, own({ dynamic: (d) => (info(d)[2][i] ? { label: info(d)[2][i] } : { hidden: true }), live: (d, c) => [cc(c, c0 + 2 + i, d[p + i])] }));
  }
  for (const [k, label, on, v, c0] of [['delay', 'Delay', R.delayTo + z, R.delaySend + z, 24], ['reverb', 'Reverb', R.reverbTo + z, R.reverbSend + z, 28]]) {
    // A send above 0 switches the effect itself on in the unit: its own switch goes after it.
    const [mOn, mType, mCc] = k === 'delay' ? [R.delayOn, R.delayType, 56] : [R.reverbOn, R.reverbType, 60];
    const live = (d, c) => [cc(c, c0 + z, send(d[on], d[v])), ...(d[mOn] && d[mType] ? [] : [cc(c, mCc, 0)])];
    q(`${k}To`, `${label} send`, 'Sends', on, own({ ...ON, live })); q(`${k}Send`, `${label} amount`, 'Sends', v, own({ live }));
  }
  q('touch', 'Aftertouch', 'Controllers', R.touch + z, { options: opts(TOUCH), help: STORED }); q('stick1x', 'Stick 1 X', 'Controllers', R.stick1x + z, { options: opts(STICK1), help: STORED }); q('stick1y', 'Stick 1 Y', 'Controllers', R.stick1y + z, { options: opts(STICK1), help: STORED });
  q('stick2', 'Stick 2 X', 'Controllers', R.stick2 + z, { options: opts(STICK2), help: STORED }); for (let i = 0; i < 3; i++) q(`pedal${i + 1}`, `Pedal ${i + 1}`, 'Controllers', R.pedal + 4 * i + z, { options: opts(PEDALS), help: STORED });
  q('port', 'MIDI port', 'MIDI out', R.port + z, outside({ options: opts(['MIDI DIN', 'MIDI USB']) })); q('channel', 'MIDI channel', 'MIDI out', R.channel + z, outside({ max: 15, options: seq(16, (n) => [n, String(n + 1)]) }));
  const LIST = [[0, 'Off'], ...seq(128, (n) => [n + 1, String(n)])];
  q('msb', 'Bank MSB', 'MIDI out', undefined, outside({ max: 128, options: LIST, ...wide(R.msb + z, 4, z) })); q('lsb', 'Bank LSB', 'MIDI out', undefined, outside({ max: 128, options: LIST, ...wide(R.lsb + z, 2, z) }));
  q('program', 'Program number', 'MIDI out', undefined, outside({ max: 128, options: [[0, 'Off'], ...seq(128, (n) => [n + 1, String(n + 1)])], ...wide(R.program + z, 1, z) }));
  q('noLevel', 'Volume', 'MIDI out', undefined, outside({ options: opts(['Sent', 'Not sent']), ...bit(R.high8 + z, 3) }));
  for (let i = 0; i < 4; i++) q(`knob${i + 1}`, `Knob ${i + 1}`, 'MIDI out', R.knob + 4 * i + z, outside({ options: opts(KNOB) }));
}
for (const p of P) if (p.options) { p.max = Math.max(...p.options.map(([v]) => v)); p.min = Math.min(...p.options.map(([v]) => v)); }
/** Values that the unit can hold. */
function check(d) {
  d[0] = 0x73; d[R.mark] = 0x55; d[R.zone] &= 3; ZONES.forEach((z) => { d[R.high8 + z] &= 15; d[R.mono + z] &= 3; });
  for (const p of P) { if (p.offset === undefined) continue; const v = d[p.offset]; if (v < p.min || v > p.max) d[p.offset] = p.options && !/octave$/.test(p.key) ? p.min : clamp(v, p.min, p.max); }
  return d;
}
/** Every live setting, for the sound that plays now. A zone must be on before the unit takes the rest. */
function live(d, c) {
  const used = ZONES.filter((z) => d[R.status + z] && internal(d, z)), out = used.map((z) => cc(c, 12 + z, 1)), skip = /\.(status|zoom\d+|mono|legato|sound|[ab]\.(type|p\d))$|^(delay|reverb)\.type$/;
  for (const p of P) if (p.live && !skip.test(p.key) && (p.section === 'common' || used.includes(+p.section[1] - 1))) out.push(...p.live(d, c));
  return [...out, ...ZONES.filter((z) => !used.includes(z) || d[R.status + z] !== 1).map((z) => cc(c, 12 + z, d[R.status + z]))];
}
const chan = (ctx) => ctx?.channel ?? 15;
/** A control moved on the panel, as the unit sends it on the Common Channel. */
function receive(raw, data, ctx) {
  if ((raw[0] & 0xf0) !== 0xb0 || (raw[0] & 15) !== chan(ctx)) return null;
  const c = raw[1], v = raw[2], d = Uint8Array.from(data), z = c & 3, set = (at, x = v) => { d[at] = x; return check(d); };
  if (c === 9) return set(R.split, v ? 1 : 0); if (c >= 12 && c < 16) return v < 3 ? set(R.status + z) : null;
  if (c >= 16 && c < 20) { if (v > 7) return null; if (d[R.bank + z] !== v) d[R.sound + z] = 0; return set(R.bank + z); } if (c >= 20 && c < 24) return set(R.sound + z);
  if (c >= 24 && c < 32) { const at = c < 28 ? [R.delayTo, R.delaySend] : [R.reverbTo, R.reverbSend]; d[at[0] + z] = v ? 1 : 0; if (v) { d[at[1] + z] = v; if (c < 28) d[R.delayOn] = 1; } return check(d); }
  if (c >= 33 && c < 37) return set(R.level + c - 33); if (c >= 40 && c < 56) return set(R.zoom + 12 * ((c - 40) >> 2) + z);
  if (c === 56 || c === 60) { const [on, type, n] = c === 56 ? [R.delayOn, R.delayType, 3] : [R.reverbOn, R.reverbType, 11]; if (v >= n) return null; d[on] = v ? 1 : 0; if (v) d[type] = v; return check(d); }
  if (c >= 57 && c < 60) return set(R.delayP + c - 57); if (c >= 61 && c < 64) return set(R.reverbP + c - 61);
  const b = c >= 100 && c < 120, n = b ? c - 100 : c - 68; if (n < 0 || n > 19) return null;
  const y = Math.floor(n / 5), k = n % 5; if (!k) return set((b ? R.bAmount : R.aAmount) + y); if (k > 1) return set((b ? R.bP : R.aP) + 3 * y + k - 2);
  const i = (b ? FX_B : FX_A).findIndex(([, x]) => x === v); if (i < 0) return null; d[(b ? R.bOn : R.aOn) + y] = i ? 1 : 0; if (i) d[(b ? R.bType : R.aType) + y] = i; return check(d);
}

// ---------------------------------------------------------------- reading
const states = new WeakMap(), none = {};
const stateOf = (ctx) => { const key = ctx?.data ?? none; if (!states.has(key)) states.set(key, { model: null }); return states.get(key); };
const modelOf = (ctx) => stateOf(ctx).model ?? MODELS[0];
/** Reads a program or a Favorite. The unit answers only to its own model number: the first read finds it. */
async function ask(api, kind, n) {
  const st = stateOf(api.ctx); let last;
  for (const m of st.model === null ? MODELS : [st.model]) {
    try {
      const r = await api.g.client.request(Uint8Array.from(request(kind, n, m)), { match: (_m, raw) => { const x = fromMessage(raw); return !!x && x.kind === kind && x.n === n; }, timeout: st.model === null ? 900 : 2500 });
      const x = fromMessage(Uint8Array.from(r.raw ?? r)); st.model = x.model; return x.data;
    } catch (e) { last = e; }
  }
  throw last;
}
const readProgram = async (api, n) => check(Uint8Array.from(await ask(api, 'program', n)));
const NAMED = byteName({ at: 1, length: LENGTH }), nameBox = { ...NAMED, help: '15 characters' };
const nameOf = (d) => NAMED.get(d).replace(/\0/g, ' ').trim();
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

// ---------------------------------------------------------------- Favorites: a name and 24 programs
const EMPTY = 255, F = seq(24, (i) => ({
  key: `f${i + 1}`, label: `Place ${i + 1}`, group: 'Programs', min: 0, max: EMPTY, ...programList({ object: 'program', values: [EMPTY, ...seq(PROGRAMS)], label: (v) => (v === EMPTY ? 'Empty' : pLabel(v)), slot: (v) => (v === EMPTY ? null : [0, v]) }),
  get: (d) => { const v = d[16 + i] << 7 | d[40 + i]; return v < PROGRAMS ? v : EMPTY; }, set: (d, v) => { d[16 + i] = v >> 7; d[40 + i] = v & 127; },
}));
function initFavorite() { const d = new Uint8Array(SIZE.favorite); d[0] = 0x73; d.set([...'NEW FAVORITE   '].map((c) => c.charCodeAt(0)), 1); F.forEach((p) => p.set(d, EMPTY)); return d; }

// ---------------------------------------------------------------- library
const ALL = SOUNDS.flatMap((l, b) => l.map((n, i) => ({ n, b, i }))), ALL_NAMES = ALL.map((s) => s.n);
const soundName = (d, z) => SOUNDS[d[R.bank + z]]?.[d[R.sound + z]] ?? `${BANKS[d[R.bank + z]]} ${d[R.sound + z]}`;
function keysOf(d, z) {
  if (!d[R.split]) return [0, 127]; if (d[R.ranges]) return [d[R.low + z], d[R.high + z]];
  return [[0, d[R.point] - 1], [d[R.point], 127], [0, 127]][d[R.side + z]];
}
function toCommon(d) {
  const parts = ZONES.map((z) => { const [keyLow, keyHigh] = keysOf(d, z), midi = !internal(d, z); return { label: `Zone ${z + 1}`, on: d[R.status + z] > 0 && !midi, channel: z, name: midi ? 'MIDI out' : soundName(d, z), program: { bank: d[R.bank + z], number: d[R.sound + z] }, level: d[R.level + z] / 127, transpose: 12 * (d[R.octave + z] - 64) + d[R.transpose + z] - 64, keyLow, keyHigh }; });
  return { model: COMMON_MODEL, kind: 'performance', name: nameOf(d), keyMode: d[R.split] ? 'split' : 'layer', parts, extra: { family: FAMILY, model: FAMILY, data: toBase64(d), match: hashBytes(d) } };
}
function fromCommon(c, base) {
  const r = emptyReport(), d = Uint8Array.from(base?.length === SIZE.program ? base : init());
  if (c?.extra?.family === FAMILY && c.extra.data) { const raw = fromBase64(c.extra.data); if (raw.length === SIZE.program) { r.mapped.push('every setting'); return { data: check(Uint8Array.from(raw)), report: r }; } }
  if (c?.name) { const t = String(c.name).slice(0, LENGTH).padEnd(LENGTH); for (let i = 0; i < LENGTH; i++) { const x = t.charCodeAt(i); d[1 + i] = x > 31 && x < 127 ? x : 32; } r.mapped.push('name'); }
  const parts = (c?.parts ?? []).filter((p) => p?.on !== false); let ranges = false; ZONES.forEach((z) => { d[R.status + z] = 0; d[R.midi + z] = 0; });
  parts.forEach((p, z) => {
    if (z > 3) { r.dropped.push(`part ${z + 1}: the ${NAME} has four zones`); return; }
    const k = p?.name ? nearestName(p.name, ALL_NAMES) : -1; if (k < 0) { r.dropped.push(`zone ${z + 1}: ${p?.name ?? 'no name'}`); return; }
    d[R.status + z] = 1; d[R.bank + z] = ALL[k].b; d[R.sound + z] = ALL[k].i; r.approximated.push(`zone ${z + 1}: ${ALL[k].n} for ${p.name}`);
    if (Number.isFinite(p.level)) d[R.level + z] = clamp(127 * Math.min(1, Math.max(0, p.level)), 0, 127);
    if (Number.isFinite(p.transpose)) { const o = clamp(Math.trunc(p.transpose / 12), -3, 3); d[R.octave + z] = 64 + o; d[R.transpose + z] = clamp(64 + p.transpose - 12 * o, 53, 75); }
    const lo = Number.isFinite(p.keyLow) ? p.keyLow : 0, hi = Number.isFinite(p.keyHigh) ? p.keyHigh : 127; d[R.low + z] = clamp(lo, 21, 108); d[R.high + z] = clamp(hi, 21, 108); if (d[R.low + z] > 21 || d[R.high + z] < 108) ranges = true;
  });
  if (!ZONES.some((z) => d[R.status + z])) d[R.status] = 1;
  d[R.split] = d[R.ranges] = ranges ? 1 : 0; if (ranges) r.mapped.push('key ranges');
  return { data: check(d), report: tidy(r) };
}

// ---------------------------------------------------------------- demo mode: the unit's side, as its program does it
function simulate() {
  const letters = (d, t) => { for (let i = 0; i < LENGTH; i++) d[1 + i] = t.charCodeAt(i) || 32; return d; }, made = new Map();
  const program = (n) => { if (!made.has(n)) { const d = init(); d[R.bank] = n % 8; d[R.sound] = (n >> 3) % SOUNDS[n % 8].length; made.set(n, letters(d, `DEMO ${soundName(d, 0).toUpperCase()}`)); } return made.get(n); };
  const favorites = seq(FAVORITES, (n) => { const d = letters(initFavorite(), `DEMO LIST ${n + 1}`); F.slice(0, 8).forEach((p, i) => p.set(d, 8 * n + i)); return d; });
  const st = { program, made, favorites, sound: Uint8Array.from(program(0)), unit: {}, zone: [] };
  return {
    state: st,
    handle(raw) {
      const b = Array.from(raw), m = fromMessage(b), k = b[0] & 0xf0, ch = b[0] & 15;
      if (isRead(b) && b[5] === MODELS[0]) { const n = b[10] << 7 | b[11], kind = b[8] === 6 ? 'program' : 'favorite'; return [toMessage(kind, n, kind === 'program' ? program(n) : favorites[n])]; }
      if (m && m.model === MODELS[0]) { if (m.kind === 'program') made.set(m.n, Uint8Array.from(m.data)); else favorites[m.n] = Uint8Array.from(m.data); return []; }
      if (k === 0xb0 && ch === 15) { if (b[1] === 0 || b[1] === 32) st.unit[b[1]] = b[2]; const d = receive(b, st.sound, { channel: 15 }); if (d) st.sound = d; }
      if (k === 0xc0 && ch === 15 && !st.unit[0]) { const n = (st.unit[32] ?? 0) << 7 | b[1]; if (n < PROGRAMS) st.sound = Uint8Array.from(program(n)); }
      if (k === 0xb0 && ch < 4) st.zone.push(b);
      return [];
    },
  };
}

// ---------------------------------------------------------------- the editor
const sections = [{ key: 'zones', label: 'Zones' }, { key: 'common', label: 'Keyboard and effects' }, ...ZONES.map((z) => ({ key: `z${z + 1}`, label: `Zone ${z + 1}` }))];
const program = {
  key: 'program', page: 'Program', icon: '♫', label: 'Program', size: SIZE.program, cols: 3, init, params: P, sections, name: nameOf, nameField: nameBox, receive, fetchOnOpen: false,
  multi: { tab: 'zones', label: 'Zones', count: () => 4, section: (i) => `z${i + 1}`, partLabel: (i) => `Zone ${i + 1}`, on: (i, d) => d[R.status + i] > 0, columns: [{ label: 'Status', params: ['Status'] }, { label: 'Sound', params: ['Bank', 'Sound'], role: 'patch' }, { label: 'Level', params: ['Level'] }, { label: 'Pan', params: ['Pan'] }, { label: 'Octave', params: ['Octave'] }] },
  note: 'You hear the sounds, levels and effects at once. Split ranges, octave, controllers and MIDI out count when you store the program.',
  sendParam: (p, _v, d, ctx) => (p.live ? p.live(d, chan(ctx)) : []),
  sendAll: { label: 'Send all', title: `The sounds, levels and effects to the ${NAME}. Nothing is stored`, memory: false, build: (d, ctx) => live(d, chan(ctx)) },
  toSyx: (d, ctx) => [toMessage('program', 0, d, modelOf(ctx))], fromSyx: (msgs) => { for (const m of msgs) { const x = fromMessage(m); if (x?.kind === 'program') return check(x.data); } return null; },
  generator: { exclude: (p) => !p.live || /^(split|z\d\.(status|midi|level|pan|delayTo|reverbTo))$/.test(p.key) },
  slots: {
    label: 'Programs', banks: [[0, 'Programs']], count: PROGRAMS, slotLabel: (_b, i) => pLabel(i), name: nameOf,
    fetchName: async (api, _b, i) => nameOf(await ask(api, 'program', i)), fetch: (api, _b, i) => readProgram(api, i),
    recall: (_b, i, ctx) => { const c = chan(ctx); return [cc(c, 0, 0), cc(c, 32, i >> 7), [0xc0 | c, i & 127]]; },
    store: (_b, i, ctx, d) => [toMessage('program', i, check(Uint8Array.from(d)), modelOf(ctx))],
    stored: async (api, _b, i, d) => same(await readProgram(api, i), check(Uint8Array.from(d))),
  },
  toCommon, fromCommon,
};
const favorite = {
  key: 'favorite', page: 'Favorites', icon: '★', label: 'Favorite', size: SIZE.favorite, cols: 1, init: initFavorite, params: F, name: nameOf, nameField: nameBox, fetchOnOpen: false, mainlib: false, generator: false, notLive: true, namesFrom: ['program'],
  note: 'A Favorite is a list of up to 24 programs. It has no live controls: store it.',
  toSyx: (d, ctx) => [toMessage('favorite', 0, d, modelOf(ctx))], fromSyx: (msgs) => { for (const m of msgs) { const x = fromMessage(m); if (x?.kind === 'favorite') return x.data; } return null; },
  slots: {
    label: 'Favorites', banks: [[0, 'Favorites']], count: FAVORITES, slotLabel: (_b, i) => fLabel(i), name: nameOf, fetch: (api, _b, i) => ask(api, 'favorite', i), fetchName: async (api, _b, i) => nameOf(await ask(api, 'favorite', i)),
    recall: (_b, i, ctx) => { const c = chan(ctx); return [cc(c, 0, 1), cc(c, 32, i), [0xc0 | c, 0]]; },
    store: (_b, i, ctx, d) => [toMessage('favorite', i, d, modelOf(ctx))], stored: async (api, _b, i, d) => same(await ask(api, 'favorite', i), d),
  },
};
const UNIT = [
  { key: 'volume', label: 'Volume', group: 'Unit', cc: 7, start: 100 },
  { key: 'assign', label: 'Assignable knob', group: 'Unit', cc: 3, start: 64, help: 'The setting that you gave this knob on the unit.' },
  { key: 'local', label: 'Keys play the unit', group: 'Unit', cc: 122, start: 1, options: opts(['Off', 'On']), control: 'switch', to: 127, help: 'Local control. The unit keeps it as its own setting.' },
].map((p, i) => ({ min: 0, max: p.options ? 1 : 127, offset: i, ...p }));
const unitMsg = (p, v, ctx) => cc(chan(ctx), p.cc, p.to ? v * p.to : v);
const unit = {
  key: 'unit', page: 'Unit', icon: '⚙', label: 'Unit settings', size: UNIT.length, cols: 3, init: () => Uint8Array.from(UNIT.map((p) => p.start)), params: UNIT, mainlib: false, autoLoad: false, name: () => '',
  sendParam: (p, v, _d, ctx) => [unitMsg(p, v, ctx)], note: 'These values are not part of a program. The global settings are only on the unit.',
  receive: (raw, data, ctx) => { const p = raw[0] === (0xb0 | chan(ctx)) && UNIT.find((x) => x.cc === raw[1]); if (!p) return null; const d = Uint8Array.from(data); d[p.offset] = p.to ? (raw[2] ? 1 : 0) : raw[2]; return d; },
  sendAll: { label: 'Send all', title: `All values of this page to the ${NAME}`, memory: false, build: (d, ctx) => UNIT.map((p) => unitMsg(p, d[p.offset], ctx)) },
};
const maker = (raw) => raw?.[0] === 0xf0 && raw[1] === 0 && raw[2] === 0x20 && raw[3] === 0x1a;
const step = (entry, kind, n, label) => ({ entry, group: entry, label, bytes: (ctx) => request(kind, n, modelOf(ctx)), accept: (raw) => { const m = fromMessage(raw); return !!m && m.kind === kind && m.n === n; }, expect: 1, timeout: 2500, seconds: 0.05 });
const labelOf = (m) => (m.kind === 'program' ? pLabel(m.n) : fLabel(m.n));
export default {
  sysex: { manufacturer: [0x00, 0x20, 0x1a] }, deviceId: false, identity: false, sds: false, defaultChannel: 15,
  gapAfter: (b) => (fromMessage(b) ? 60 : 0), // it writes each one to its memory
  coverage: 'Edits all settings of a program: four zones with sound, effects, sends, key ranges, controllers and MIDI out, and also delay and reverb. Reads and stores the 250 programs and the 16 Favorites. The global settings are only on the unit.',
  unitSetup: [
    { name: 'Connection', value: 'USB', need: 'reading and storing.', required: true, more: 'The unit sends its programs to USB only.' },
    { name: 'COMMON CHANNEL', value: '16', where: 'GLOBAL SETTINGS', need: 'live editing.', more: 'Use the same channel as this editor. A channel above 4 is best: the zones receive on 1 to 4.' },
    { name: 'COMMON CH. CC', value: 'SEND/RECEIVE', where: 'GLOBAL SETTINGS', need: 'live editing, and the page to follow the panel.' },
    { name: 'COMMON CH. PRG', value: 'SEND/RECEIVE', where: 'GLOBAL SETTINGS', need: 'choosing a program from the editor.' },
  ],
  simulate,
  recognise: (raw) => !!fromMessage(raw), isOwn: (raw) => !!fromMessage(raw), isRequest: isRead,
  describe: (raw) => { const m = fromMessage(raw); return m ? `${NAME} ${m.kind === 'program' ? 'program' : 'Favorite'} ${labelOf(m)} "${nameOf(m.data)}"` : isRead(raw) ? `${NAME} request ${raw[8] === 6 ? 'program' : 'Favorite'}` : null; },
  libraryItems: (msgs) => msgs.map((r) => [r, fromMessage(r)]).filter(([, m]) => m).map(([r, m], k) => ({ key: `${k}`, label: labelOf(m), name: nameOf(m.data), object: m.kind, data: m.kind === 'program' ? check(m.data) : m.data, msgs: [r] })),
  rewriteOnSend: (bytes, ctx) => { const m = fromMessage(bytes), to = modelOf(ctx); return m && m.model !== to ? [toMessage(m.kind, m.n, m.data, to)] : null; }, // a file of another model
  neverSend: (raw) => (maker(raw) && !fromMessage(raw) && !isRead(raw) ? `a message that the editor does not use on the ${NAME}` : raw?.[0] === 0xf0 && raw[1] === 0x7e && (raw[3] === 7 || raw[3] === 0x7b) ? `a file transfer: the ${NAME} takes files only from the maker's program` : raw?.[0] === 0xf0 && raw[4] === 0x1a && raw[5] === 0x78 ? `a service message of the ${NAME}` : null),
  objects: [program, favorite, unit],
  fullDump: [...seq(PROGRAMS, (n) => step('Programs', 'program', n, `Program ${pLabel(n)}`)), ...seq(FAVORITES, (n) => step('Favorites', 'favorite', n, `Favorite ${fLabel(n)}`))],
  midiNotes: [
    'Common Channel: 0 and 32 with a program change choose a program (0) or a Favorite (1). 9 split, 12-15 zone status, 16-19 bank, 20-23 sound, 24-31 delay and reverb sends, 33-36 levels, 40-55 sound controls, 56-63 delay and reverb, 68-87 effect A, 100-119 effect B.',
    'Zones 1 to 4 receive on MIDI channels 1 to 4.',
    'Program: F0 00 20 1A 00, model, 03 08 06 00, number (2 bytes), 300 bytes, their exclusive-or, F7. Request: 02 in place of 03, without data. Favorite: 07 in place of 06, 72 bytes.',
  ],
  _test: { R, P, F, UNIT, FX_A, FX_B, init, initFavorite, check, live, receive, nameOf, isRead, zoomOf, stateOf },
};
