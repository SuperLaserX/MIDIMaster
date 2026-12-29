// The data of the MFB Tanzmaus (program 1.63) and the Tanzbär Lite (1.3a): the messages, the bytes of a pattern and the controllers of the sounds.
// Everything here comes from the units' own programs, run in an emulator (tools/mfb/check_tanz.py). docs/devices/mfb-tanzmaus.md, mfb-tanzbar-lite.md.
//
// A pattern goes as blocks of 264 bytes: F0 00 21 0B <4 Tanzmaus | 5 Tanzbär Lite> 00 03 00 <block, 2 bytes> <the bytes, 7 bits a time, low bits
// first> <sum, 4 bytes> F7. The first byte of block 0 is the number of the pattern in the selected bank; the pattern has a sum of its own at its end.

export const upTo = (n) => Array.from({ length: n }, (_, i) => i), clamp = (v, a, b) => Math.max(a, Math.min(b, Math.round(v)));
export const STEPS = 32, SLOTS = 16, BANKS = 4, BLOCK = 264;

// ------------------------------------------------------------------ messages
export function crc16(b, from = 0, to = b.length) { let c = 0; for (let i = from; i < to; i++) { c ^= b[i]; for (let k = 0; k < 8; k++) c = c & 1 ? (c >> 1) ^ 0xa001 : c >> 1; } return c; }
export function crc7(b) { let c = 0; for (const x of b) { let d = x ^ (c << 1); if (d & 0x80) d ^= 9; c = (d ^ (c & 0x78) ^ (c << 4) ^ ((c >> 3) & 15)) & 0x7f; } return c; }
export function pack7(b) { const o = []; let v = 0, n = 0; for (const x of b) { v |= x << n; n += 8; while (n >= 7) { o.push(v & 127); v >>= 7; n -= 7; } } if (n) o.push(v & 127); return o; }
export function unpack7(b) { const o = []; let v = 0, n = 0; for (const x of b) { v |= x << n; n += 7; if (n >= 8) { o.push(v & 255); v >>= 8; n -= 8; } } return Uint8Array.from(o); }
const head = (M, type) => [0xf0, 0, 0x21, 0x0b, M.model, 0, type];
export function blockMessage(M, no, bytes) {
  const m = [...head(M, 3), 0, (no >> 7) & 127, no & 127, ...pack7(bytes)], c = crc16(m, 1);
  return Uint8Array.from([...m, (c >> 15) & 1, (c >> 8) & 127, (c >> 7) & 1, c & 127, 0xf7]);
}
/** The bytes with their sum, as the unit stores them. number: the place in the bank. */
export function sealed(M, d, number = d[0]) {
  const o = Uint8Array.from({ length: M.size }, (_, i) => d[i] ?? 0); o[0] = number & 15;
  const c = crc16(o, 0, M.size - 4); o[M.size - 4] = c & 255; o[M.size - 3] = c >> 8; o[M.size - 2] = 0; o[M.size - 1] = 0; return o;
}
export const isSealed = (M, d) => crc16(d, 0, M.size - 4) === (d[M.size - 4] | (d[M.size - 3] << 8));
export function patternMessages(M, d, number) { const b = sealed(M, d, number); return upTo(M.blocks).map((i) => blockMessage(M, i, b.subarray(i * BLOCK, (i + 1) * BLOCK))); }
/** One message of the unit: { type, block, bytes, ok }, or null for everything else. */
export function parse(M, raw) {
  if (!raw || raw.length < 8 || raw[raw.length - 1] !== 0xf7 || raw[0] !== 0xf0 || raw[1] || raw[2] !== 0x21 || raw[3] !== 0x0b || raw[4] !== M.model || raw[5]) return null;
  if (raw[6] !== 3) return { type: raw[6], ok: false };
  if (raw.length < 16) return { type: 3, block: 0, bytes: new Uint8Array(0), ok: false };
  const n = raw.length, c = crc16(raw, 1, n - 5), sum = (raw[n - 5] << 15) | (raw[n - 4] << 8) | (raw[n - 3] << 7) | raw[n - 2], block = (raw[8] << 7) | raw[9], bytes = unpack7(raw.slice(10, n - 5));
  return { type: 3, block, bytes, ok: c === sum && block < M.blocks && bytes.length === Math.min(BLOCK, M.size - block * BLOCK) };
}
/** Whole patterns in messages: [{ number, bytes, msgs, at }]. A pattern with a missing or damaged block is left out. */
export function patternsIn(M, msgs) {
  const out = []; let part = [], first = 0;
  msgs.forEach((raw, at) => {
    const m = parse(M, raw); if (m?.type !== 3) return;
    if (m.block === 0) { part = []; first = at; }
    if (!m.ok || m.block !== part.length) { part = []; if (m.block || !m.ok) return; }
    part.push({ raw, bytes: m.bytes });
    if (part.length === M.blocks) { const d = Uint8Array.from(part.flatMap((x) => [...x.bytes])); if (isSealed(M, d) && d[0] < SLOTS) out.push({ number: d[0], bytes: d, msgs: part.map((x) => Uint8Array.from(x.raw)), at: first }); part = []; }
  });
  return out;
}

// ------------------------------------------------------------------ values: what a setting has in a pattern, and as a controller
const f32 = new DataView(new ArrayBuffer(4));
const read = (d, at, w) => (w === 1 ? d[at] : w === 2 ? d[at] | (d[at + 1] << 8) : (upTo(4).forEach((i) => f32.setUint8(i, d[at + i])), f32.getFloat32(0, true) || 0));
const write = (d, at, w, v) => { if (w === 4) { f32.setFloat32(0, v, true); upTo(4).forEach((i) => { d[at + i] = f32.getUint8(i); }); } else { d[at] = v & 255; if (w === 2) d[at + 1] = v >> 8; } };
/** A knob without a curve. fine: the pattern page shows its own numbers. low: the lowest value it gives. */
const lin = (max, { fine = false, low = 0, w = 2 } = {}) => ({ w, n: (fine ? max : 127) + 1, first: fine ? low : 0, raw: (v) => (fine ? clamp(v, low, max) : clamp((v * max) / 127, low, max)), pos: (r) => (fine ? clamp(r, 0, max) : r <= low ? 0 : clamp((Math.min(r, max) * 127) / max, 0, 127)), knob: (v) => (fine ? (v * 127) / max : v), of: (c) => (fine ? clamp((c * max) / 127, low, max) : c) });
/** A knob with one of the program's curves of 64 points. */
const curve = (table, mul, w = 2) => {
  const near = (r) => { let best = 0; table.forEach((t, i) => { if (Math.abs(t * mul - r) < Math.abs(table[best] * mul - r)) best = i; }); return best; };
  return { w, n: 64, first: 0, raw: (v) => table[v] * mul, pos: near, knob: (v) => v * 2, of: (c) => c >> 1, format: (v) => String(v * 2) };
};
/** A knob with n positions. */
const few = (n, mul = 1, div = 128 / n) => ({ w: 1, n, first: 0, raw: (v) => v * mul, pos: (r) => clamp(r / mul, 0, n - 1), knob: (v) => Math.ceil(v * div), of: (c) => Math.min(n - 1, Math.floor(c / div)) });
const list = (texts, raws, near, ccs, w = 1) => ({ w, n: texts.length, first: 0, texts, raw: (v) => raws[v], pos: near, knob: (v) => ccs[v], of: (c) => ccs.reduce((a, x, i) => (c >= x ? i : a), 0) });

// the curves of the knobs: 64 points each
const DECAY = [0, 12, 22, 32, 52, 62, 72, 82, 92, 102, 112, 120, 128, 136, 144, 150, 156, 164, 170, 174, 178, 182, 185, 188, 191, 194, 197, 200, 202, 204, 206, 208, 210, 212, 214, 216, 218, 220, 222, 224, 226, 228, 230, 232, 234, 236, 238, 239, 240, 241, 242, 243, 244, 245, 246, 247, 248, 249, 250, 251, 252, 253, 254, 254];
const TONE = [50, 80, 110, 130, 150, 170, 190, 193, 205, 210, 214, 217, 220, 223, 226, 229, 231, 233, 235, 236, 237, 238, 239, 240, 240, 241, 241, 242, 242, 243, 243, 244, 244, 244, 245, 245, 245, 246, 246, 246, 247, 247, 247, 248, 248, 248, 249, 249, 249, 250, 250, 250, 251, 251, 251, 252, 252, 252, 253, 253, 253, 254, 254, 254];
const PITCH = [50, 100, 200, 300, 400, 500, 600, 700, 830, 840, 850, 860, 870, 875, 880, 885, 890, 895, 900, 905, 910, 915, 920, 925, 930, 935, 940, 945, 950, 955, 960, 965, 970, 975, 980, 985, 988, 992, 996, 998, 1000, 1002, 1004, 1006, 1008, 1010, 1012, 1014, 1015, 1016, 1017, 1018, 1019, 1020, 1020, 1021, 1021, 1022, 1022, 1022, 1023, 1023, 1023, 1023];
const KICK = [0, 10, 22, 33, 44, 55, 63, 72, 81, 87, 95, 101, 107, 113, 119, 125, 130, 135, 140, 145, 150, 155, 160, 167, 171, 178, 184, 190, 196, 201, 206, 210, 214, 218, 221, 224, 227, 230, 233, 236, 238, 240, 242, 243, 245, 246, 247, 248, 248, 249, 249, 250, 250, 251, 251, 252, 252, 252, 253, 253, 253, 254, 254, 254];
const CLAP = [0, 12, 42, 52, 62, 72, 82, 92, 102, 112, 122, 130, 138, 146, 154, 160, 166, 174, 180, 184, 188, 192, 195, 198, 201, 204, 207, 210, 212, 214, 216, 218, 220, 222, 224, 226, 228, 230, 232, 234, 236, 238, 239, 240, 242, 243, 244, 245, 246, 247, 248, 249, 250, 251, 251, 252, 252, 253, 253, 253, 254, 254, 254, 254];

const PAN = ['Left', 'Center', 'Right'];
/** The sample a memory number is: 0-3 and 4-7 the short ones of SP1 and SP2, then eight each of 1 second, then four each of 2 seconds. */
export const SAMPLES = 16, memoryOf = (sp, n) => (n < 4 ? sp * 4 + n : n < 12 ? 8 + sp * 8 + n - 4 : 24 + sp * 4 + n - 12);
export const sampleOf = (m) => { const sp = m < 8 ? m >> 2 : m < 24 ? (m - 8) >> 3 : ((m - 24) >> 2) & 1; return [sp, upTo(SAMPLES).find((n) => memoryOf(sp, n) === (m & 31))]; };
export const sampleSeconds = (n) => (n < 4 ? 0.5 : n < 12 ? 1 : 2), samplePage = (m) => (m < 8 ? m * 91 : m < 24 ? 728 + (m - 8) * 182 : 3640 + (m - 24) * 364), sampleWords = (n) => sampleSeconds(n) * 44000;
const sampleList = (sp) => { const own = [...upTo(16).map((n) => memoryOf(sp, n)), ...upTo(16).map((n) => memoryOf(1 - sp, n))]; return { ...list(own.map((m) => { const [s, n] = sampleOf(m); return s === sp ? String(n + 1) : `SP${s + 1} ${n + 1}`; }), own, (r) => Math.max(0, own.indexOf(r & 31)), upTo(32).map((i) => Math.min(127, i * 8))), own: 16 }; };

const p = (key, label, at, kind, cc, start, help) => ({ key, label, at, ...kind, cc, start, help });
const LFO_TICKS = [96, 48, 32, 24, 16, 12, 8, 6, 5, 4, 3, 1], LFO_TEXTS = ['1/1', '1/2', '1/4T', '1/4', '1/8T', '1/8', '1/16T', '1/16', '1/32T', '1/32', '1/64T', '1/64'];
const HELP = { impulse: 'The strength of the click at the start', attack: 'How slowly the sound comes in' };
const MAUS = {
  id: 'mfb-tanzmaus', name: 'Tanzmaus', model: 4, size: 0xda4, blocks: 14, last: 0x1c2, mutes: 0x1ca, flams: 0x1d7, lfo: 0xa78, lfoWide: true, lfoSpeeds: 12, both: 0xd98, scale: 0xd99, shuffle: 0xd9c, maps: 9,
  levels: [1500, 2048, 3048, 4095],
  tracks: [
    { key: 'BD', name: 'Bass Drum', at: 0x2b8, stride: 12, gm: 36, params: [
      p('attack', 'Attack', 0, lin(4095), 2, 0, HELP.attack), p('decay', 'Decay', 2, curve(DECAY, 1, 1), 64, 32), p('pitch', 'Pitch', 4, curve(PITCH, 1), 65, 32, 'The amount by which the pitch falls at the start'), p('tune', 'Tune', 6, lin(4095, { fine: true }), 3, 1200),
      p('noise', 'Noise', 8, few(8, 4), 4, 0), p('noiseDecay', 'Noise decay', 9, curve(DECAY, 1, 1), 5, 16), p('impulse', 'Impulse', 10, few(16), 66, 8, HELP.impulse), p('dist', 'Distortion', 11, few(8, 32), 6, 0)] },
    { key: 'SD', name: 'Snare Drum', at: 0x438, stride: 8, gm: 38, params: [
      p('tune', 'Tune', 4, lin(4095, { fine: true }), 11, 2000), p('decay', 'Tone decay', 0, curve(TONE, 1, 1), 71, 24), p('noise', 'Noise', 2, lin(4095), 13, 80), p('noiseDecay', 'Noise decay', 1, curve(DECAY, 1, 1), 67, 30), p('impulse', 'Impulse', 6, few(8), 70, 4, HELP.impulse)] },
    { key: 'RS', name: 'Rimshot', gm: 37, params: [] },
    { key: 'CP', name: 'Clap', at: 0x838, stride: 8, gm: 39, params: [
      p('attack', 'Attack', 4, lin(1023), 76, 0, HELP.attack), p('decay', 'Decay', 0, curve(DECAY, 4), 75, 30), p('filter', 'Filter', 2, lin(4095), 18, 64), p('impulse', 'Impulse', 6, few(16), 77, 8, HELP.impulse)] },
    { key: 'TT', name: 'Tom', at: 0x938, stride: 10, gm: 45, levels: [1628, 2176, 3048, 4095], params: [
      p('attack', 'Attack', 6, lin(4095), 79, 0, HELP.attack), p('decay', 'Decay', 0, curve(DECAY, 4), 20, 32), p('pitch', 'Pitch', 4, curve(DECAY, 2), 82, 20, 'The amount by which the pitch falls at the start'), p('tune', 'Tune', 2, lin(4095, { fine: true }), 19, 1800),
      p('impulse', 'Impulse', 9, few(8), 78, 4, HELP.impulse), p('pan', 'Pan', 8, list(PAN, [0, 127, 255], (r) => (r < 85 ? 0 : r < 170 ? 1 : 2), [0, 64, 127]), 73, 1)] },
    ...[0, 1].map((sp) => ({ key: `SP${sp + 1}`, name: `Sample ${sp + 1}`, at: 0x538 + sp * 0x180, stride: 12, gm: [56, 70][sp], params: [
      p('attack', 'Attack', 8, lin(255), [88, 93][sp], 0, HELP.attack), p('decay', 'Decay', 2, lin(4095), [85, 90][sp], 127), p('tune', 'Tune', 4, lin(4095, { fine: true, w: 4 }), [84, 89][sp], 2048),
      p('sample', 'Sample', 0, sampleList(sp), [86, 91][sp], 0, 'Samples 1 to 4 last half a second, 5 to 12 one second, 13 to 16 two seconds'),
      p('source', 'Sound', 10, list([`SP${sp + 1}`, 'ALT'], [2 * sp, 2 * sp + 1], (r) => r & 1, [0, 64]), null, 0, `SP${sp + 1} or its second sound, ALT, plays the step. One mute, level and note of its own each`)] })),
  ],
  lfos: [[0, 'BD'], [3, 'CP'], [4, 'TT'], [5, 'SP1'], [6, 'SP2']],
  // the sounds with a note and a channel of their own, in the unit's order
  sounds: [['BD', 0], ['SD', 1], ['RS', 2], ['CP', 3], ['TT', 4], ['SP1', 5], ['ALT 1', 5], ['SP2', 6], ['ALT 2', 6]],
};
const lite = (key, label, at, cc, start, w = 2) => p(key, label, at, curve(DECAY, w === 1 ? 1 : 2, w), cc, start);
const PAN3 = () => list(PAN, [0, 1, 3], (r) => (r < 1 ? 0 : r < 2 ? 1 : 2), [0, 42, 126]);
const LITE = {
  id: 'mfb-tanzbar-lite', name: 'Tanzbär Lite', model: 5, size: 0xd28, blocks: 13, last: 0x2c2, mutes: 0x2cd, flams: 0x2dd, lfo: 0xa9e, lfoWide: false, lfoSpeeds: 8, both: 0xd1e, scale: 0xd1f, shuffle: 0xd22, maps: 11,
  levels: [1424, 2048, 3048, 4095],
  tracks: [
    { key: 'BD', name: 'Bass Drum', at: 0x43e, stride: 6, gm: 36, levels: [1500, 2048, 3048, 4095], params: [p('decay', 'Decay', 0, curve(KICK, 1, 1), 64, 32), p('tone', 'Tone', 2, lin(4095), 2, 64), p('tune', 'Tune', 4, lin(4095, { fine: true }), 3, 1200)] },
    { key: 'SD', name: 'Snare Drum', at: 0x4fe, stride: 6, gm: 38, params: [p('tune', 'Tone', 4, lin(1023, { fine: true }), 11, 500, 'The pitch of the snare'), lite('decay', 'Decay', 0, 67, 28, 1), p('noise', 'Noise', 2, lin(4095), 13, 80)] },
    { key: 'RS', name: 'Rimshot', gm: 37, down: true, params: [] },
    { key: 'CP', name: 'Clap', at: 0x65e, stride: 8, gm: 39, levels: [1324, 2048, 3048, 4095], params: [p('attack', 'Attack', 4, curve(CLAP, 4), 76, 0, HELP.attack), p('decay', 'Decay', 0, curve(CLAP, 4), 75, 30), p('filter', 'Filter', 2, lin(4095), 18, 64), p('impulse', 'Impulse', 6, few(16), 77, 8, HELP.impulse)] },
    { key: 'TT', name: 'Tom', at: 0x75e, stride: 6, gm: 45, levels: [1024, 2048, 3048, 4095], params: [p('decay', 'Decay', 0, curve(DECAY, 16), 20, 30), p('tune', 'Tune', 2, lin(4095, { fine: true }), 19, 1800), p('pan', 'Pan', 4, PAN3(), 73, 1)] },
    { key: 'CO', name: 'Conga', at: 0x81e, stride: 6, gm: 63, levels: [1024, 2048, 3048, 4095], params: [p('decay', 'Decay', 0, curve(DECAY, 16), 78, 24), p('tune', 'Tune', 2, lin(4095, { fine: true }), 79, 2400), p('pan', 'Pan', 4, PAN3(), 82, 1)] },
    { key: 'CB', name: 'Cowbell', at: 0xa1e, stride: 4, gm: 56, levels: [1824, 2048, 3048, 4095], params: [lite('decay', 'Decay', 0, 85, 24, 1), p('tune', 'Tune', 2, lin(4095, { fine: true }), 84, 2048)] },
    { key: 'CL', name: 'Claves', at: 0x8de, stride: 4, gm: 75, levels: [1824, 2048, 3048, 4095], params: [lite('decay', 'Decay', 0, 87, 20), p('tune', 'Tune', 2, lin(4095, { fine: true }), 86, 2048)] },
    { key: 'CY', name: 'Cymbal', at: 0x95e, stride: 6, gm: 49, params: [lite('decay', 'Decay', 0, 88, 40), p('tone', 'Tone', 4, lin(1010, { low: 20 }), 92, 64), p('tune', 'Tune', 2, few(8, 4, 18), 89, 4)] },
    { key: 'OH', name: 'Open Hi-Hat', at: 0x5de, stride: 2, gm: 46, params: [lite('decay', 'Decay', 0, 90, 36)] },
    { key: 'HH', name: 'Closed Hi-Hat', at: 0x61e, stride: 2, gm: 42, params: [lite('decay', 'Decay', 0, 91, 10)] },
  ],
  lfos: [[0, 'BD'], [3, 'CP'], [4, 'TT/CO'], [6, 'CB'], [7, 'CL']],
  sounds: ['BD', 'SD', 'RS', 'CP', 'TT', 'CO', 'CB', 'CL', 'CY', 'OH', 'HH'].map((k, i) => [k, i]),
};
export const MODELS = { maus: MAUS, lite: LITE };
for (const M of Object.values(MODELS)) { M.tracks.forEach((t, i) => { t.index = i; t.levels ??= M.levels; }); M.maps = M.sounds.length; }

// ------------------------------------------------------------------ a pattern
export const SCALES = [[6, '1/16'], [3, '1/32'], [4, '1/16T'], [8, '1/8T'], [12, '1/8']];
export const getParam = (t, q, d, s) => q.pos(read(d, t.at + t.stride * s + q.at, q.w)), setParam = (t, q, d, s, v) => write(d, t.at + t.stride * s + q.at, q.w, q.raw(v));
/** How loud a step is, as the velocity of a note: 0 off, the lowest is accent 1. */
export const lowest = (t) => (t.down ? 32 : t.levels[0] >> 5);
const at = (t, s) => 2 + 64 * t.index + 2 * s, ACC = [32, 64, 95, 127];
export function levelOf(t, d, s) { const r = read(d, at(t, s), 2); return !r ? 0 : t.down ? ACC[clamp(4 - r, 0, 3)] : clamp(r >> 5, 1, 127); }
export function setLevel(t, d, s, v) {
  let r = 0;
  if (v > 0) { if (t.down) r = 4 - (v >= 112 ? 3 : v >= 80 ? 2 : v >= 48 ? 1 : 0); else { const i = t.levels.findIndex((x) => x >> 5 === v); r = i >= 0 ? t.levels[i] : clamp(v << 5, t.levels[0], 4095); } }
  write(d, at(t, s), 2, r);
}
export const flamAt = (M, t, s) => M.flams + 32 * t.index + s;
/** 0 off, 1 to 7 two more hits, 8 one, 9 to 15 three. */
export const FLAMS = ['Off', ...[10, 15, 20, 25, 30, 35, 40].map((x) => `2 x ${x} ms`), '1 x 62 ms', ...[10, 15, 20, 25, 30, 35, 40].map((x) => `3 x ${x} ms`)];
export const lfoAt = (M, i, what, s) => M.lfo + (M.lfoWide ? 160 : 128) * i + { on: 0, amount: 32, speed: M.lfoWide ? 96 : 64, wave: M.lfoWide ? 128 : 96 }[what] + (what === 'amount' && M.lfoWide ? 2 * s : s);
export const lengthOf = (M, d) => (d[M.both] ? 32 : 16);
/** The step a track ends with counts for both halves. */
export const plays = (M, d, t, s) => (s & 15) <= (d[M.last + t.index] & 15) && s < lengthOf(M, d);
/** Our own start pattern: no steps, every step with a usable sound, so that a hit drawn on the page is heard. */
export function initPattern(M) {
  const d = new Uint8Array(M.size); d.fill(15, M.last, M.last + (M.model === 4 ? 8 : 11)); d[M.scale] = 6;
  for (const t of M.tracks) for (const q of t.params) for (const s of upTo(STEPS)) setParam(t, q, d, s, q.start);
  M.lfos.forEach((_l, i) => upTo(STEPS).forEach((s) => { d[lfoAt(M, i, 'speed', s)] = 24; if (M.lfoWide) write(d, lfoAt(M, i, 'amount', s), 2, 1024); else d[lfoAt(M, i, 'amount', s)] = 2; }));
  return sealed(M, d, 0);
}
export const hits = (M, d, t) => upTo(STEPS).filter((s) => levelOf(t, d, s) && plays(M, d, t, s)).length;
export function patternWord(M, d) { const w = M.tracks.map((t) => [t.key, hits(M, d, t)]).filter(([, n]) => n).map(([k, n]) => `${k} ${n}`); return w.length ? w.join(', ') : '--'; }

const step = (s, name) => `Step ${s + 1} ${name}`;
const levelText = (t) => (v) => { if (!v) return 'Off'; const i = t.down ? ACC.indexOf(v) : t.levels.findIndex((x) => x >> 5 === v); return i >= 0 ? `Accent ${i + 1}` : String(v); };
const LFO_WAVES = ['Sine up', 'Sine down', 'Saw up', 'Saw down'];
/** The settings of a pattern; `at` is the first byte of a setting, the pages show 32 steps as lanes. */
export function patternParams(M) {
  const sec = (key, group) => ({ section: key, group });
  const u8 = (base, key, label, o, more) => ({ ...base, key, label, offset: o, size: 1, min: 0, ...more });
  return [
    ...M.tracks.flatMap((t) => {
      const b = sec(t.key, t.name), low = lowest(t);
      const level = t.down ? upTo(STEPS).map((s) => u8(b, `${t.key}.${s}.level`, step(s, 'Level'), at(t, s), { size: 2, options: ['Off', 'Accent 1', 'Accent 2', 'Accent 3', 'Accent 4'].map((x, i) => [i, x]), get: (d) => { const r = read(d, at(t, s), 2); return r ? 5 - clamp(r, 1, 4) : 0; }, set: (d, v) => write(d, at(t, s), 2, v ? 5 - v : 0) }))
        : upTo(STEPS).map((s) => u8(b, `${t.key}.${s}.level`, step(s, 'Level'), at(t, s), { size: 2, max: 128 - low, format: (v) => levelText(t)(v && v + low - 1), get: (d) => { const v = levelOf(t, d, s); return v && Math.max(1, v - low + 1); }, set: (d, v) => setLevel(t, d, s, v && v + low - 1) }));
      return [...level,
        ...upTo(STEPS).map((s) => u8(b, `${t.key}.${s}.flam`, step(s, 'Flam'), flamAt(M, t, s), { options: FLAMS.map((x, i) => [i, x]) })),
        ...t.params.flatMap((q) => upTo(STEPS).map((s) => ({ ...b, key: `${t.key}.${s}.${q.key}`, label: step(s, q.label), offset: t.at + t.stride * s + q.at, size: q.w, min: q.first, max: q.n - 1, ...(q.texts ? { options: q.texts.map((x, i) => [i, x]) } : {}), ...(q.format ? { format: q.format } : {}), get: (d) => Math.max(q.first, getParam(t, q, d, s)), set: (d, v) => setParam(t, q, d, s, v) })))];
    }),
    ...M.lfos.flatMap(([, name], i) => {
      const b = sec('LFO', `LFO ${name}`), A = (w, s) => lfoAt(M, i, w, s);
      return [
        ...upTo(STEPS).map((s) => u8(b, `lfo${i}.${s}.on`, step(s, 'Start'), A('on', s), { options: [[0, 'Off'], [1, 'On']], control: 'switch', get: (d) => (d[A('on', s)] ? 1 : 0) })),
        ...upTo(STEPS).map((s) => (M.lfoWide ? { ...b, key: `lfo${i}.${s}.amount`, label: step(s, 'Amount'), offset: A('amount', s), size: 2, min: 0, max: 127, get: (d) => clamp((Math.min(4095, read(d, A('amount', s), 2)) * 127) / 4095, 0, 127), set: (d, v) => write(d, A('amount', s), 2, clamp((v * 4095) / 127, 0, 4095)) } : u8(b, `lfo${i}.${s}.amount`, step(s, 'Amount'), A('amount', s), { max: 4 }))),
        ...upTo(STEPS).map((s) => u8(b, `lfo${i}.${s}.speed`, step(s, 'Speed'), A('speed', s), { options: [[0, 'Not set'], ...LFO_TEXTS.slice(0, M.lfoSpeeds).map((x, k) => [k + 1, x])], get: (d) => LFO_TICKS.indexOf(d[A('speed', s)]) + 1, set: (d, v) => { d[A('speed', s)] = v ? LFO_TICKS[v - 1] : 0; } })),
        ...upTo(STEPS).map((s) => u8(b, `lfo${i}.${s}.wave`, step(s, 'Wave'), A('wave', s), { options: LFO_WAVES.map((x, k) => [k, x]) })),
      ];
    }),
    u8(sec('all', 'Pattern'), 'both', 'Steps', M.both, { options: [[0, '16 (A)'], [1, '32 (A and B)']], get: (d) => (d[M.both] ? 1 : 0), help: 'With A and B the 32 steps play one after the other' }),
    u8(sec('all', 'Pattern'), 'scale', 'Scale', M.scale, { options: SCALES.map(([v, x]) => [v, x]), control: 'select', help: 'The length of one step' }),
    u8(sec('all', 'Pattern'), 'shuffle', 'Shuffle', M.shuffle, { max: 15 }),
    ...M.tracks.map((t) => u8(sec('all', 'Last step'), `last.${t.key}`, t.name, M.last + t.index, { max: 15, format: (v) => String(v + 1), control: 'knob' })),
    ...M.sounds.map(([name], i) => u8(sec('all', 'Mute'), `mute.${i}`, name, muteAt(M, i), { options: [[0, 'Off'], [1, 'On']], control: 'switch', get: (d) => (d[muteAt(M, i)] ? 1 : 0) })),
    ...M.lfos.map(([, name], i) => u8(sec('all', 'Mute'), `mute.lfo${i}`, `LFO ${name}`, lfoMute(M, i), { options: [[0, 'Off'], [1, 'On']], control: 'switch', get: (d) => (d[lfoMute(M, i)] ? 1 : 0) })),
  ];
}
export const muteAt = (M, i) => M.mutes + i, lfoMute = (M, i) => (M.model === 4 && i === 4 ? 0xd9a : M.mutes + M.sounds.length + i);

// ------------------------------------------------------------------ the live sounds: one controller each
/** [{ t, q, cc, map, label }]: map is the sound whose channel the controller goes to. */
export function controllers(M) {
  const out = [];
  M.tracks.forEach((t) => {
    const map = M.sounds.findIndex(([, k]) => k === t.index);
    for (const q of t.params) {
      if (q.cc === null) continue;
      if (q.key === 'sample') { out.push({ t, q, cc: q.cc, map, key: `${t.key}.sample`, label: `Sample ${t.key}` }, { t, q, cc: q.cc + 1, map: map + 1, key: `${t.key}.alt`, label: 'Sample ALT' }); continue; }
      out.push({ t, q, cc: q.cc, map, key: `${t.key}.${q.key}`, label: q.label });
    }
  });
  return out;
}
/** A setting's position (of the pattern) from the controller's value, and the other way. */
export const fromCC = (q, v) => q.of(v), toCC = (q, v) => clamp(q.knob(v), 0, 127);
export const levelsText = (M) => { const [, b, c, d] = M.levels; return `${M.tracks.some((t) => t.levels[0] !== M.levels[0]) ? 'low' : M.levels[0] >> 5}, ${b >> 5}, ${c >> 5} and ${d >> 5}`; };

// ------------------------------------------------------------------ samples (Tanzmaus)
/** The messages that put 12-bit values into the sample `n` (0-15) of SP1 or SP2 (sp 0, 1): the whole place, silence behind the sound. */
export function* sampleMessages(M, sp, n, values) {
  const words = sampleWords(n), page = samplePage(memoryOf(sp, n)), pages = Math.ceil(words / 264);
  yield Uint8Array.from([...head(M, 6), n, 0xf7]);
  for (let g = 0; g < pages; g++) for (let k = 0; k < 11; k++) {
    const b = [0, 0x21, 0x0b, M.model, 0, 5, (page + g) & 127, (page + g) >> 7, k];
    for (let i = 0; i < 24; i++) { const at = g * 264 + k * 24 + i, v = at < values.length && at < words ? values[at] : 2048; b.push(v & 127, v >> 7); }
    yield Uint8Array.from([0xf0, ...b, crc7(b), 0xf7]);
  }
  yield Uint8Array.from([...head(M, 7), 0xf7]);
}
export const sampleCount = (n) => Math.ceil(sampleWords(n) / 264) * 11 + 2;
