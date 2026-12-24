// Roland MV-1: a looper clip (INST1 and INST2 only) as one object: its 60 looper bytes, its MFX, and the four mix values,
// which are in the clip's part block. Bytes and how each was found: docs/devices/roland-mv1.md 4.7. Used by roland-mv1.js.
//
// The name, byte 10h (1 when the clip holds a sample) and the bytes without a name are read, kept and never sent.

import { knobName, signed, withNegative } from './roland-mv1-clip.js';

const list = (names, first = 0) => names.map((n, i) => [i + first, n]);
const plus = (v) => (v > 0 ? `+${v}` : String(v));
const SIZE = 60;
const MFX_AT = SIZE;
const MIX_AT = SIZE + 144; // level, pan, then delay send, reverb send
const TYPE_AT = MIX_AT + 4;
const CTRL_AT = TYPE_AT + 1; // what CTRL 1-4 change: 4 x 4 nibbles, read only
const BB = 128 * 128;
export const LOOPER = 2; // a clip's type byte

/** An unused looper block of the unit (OS 1.82). */
const START = (() => {
  const d = new Uint8Array(SIZE); d.fill(0x20, 0, 16);
  d.set([0, 2, 0, 0, 0, 0, 50, 50, 0, 1, 2, 14, 14, 0], 0x10);
  d[0x31] = 1; d.set([0, 0, 6, 4, 1, 16, 127, 0, 0], 0x33);
  return d;
})();

const at = (section, group) => (key, label, offset, more) => ({ key, label, section, group, offset, size: 1, default: 0, ...more });
const mix = at('looper', 'Mix'), pitch = at('looper', 'Pitch and stretch'), play = at('looper', 'Playback'), sample = at('looper', 'Sample');
const nib = (p, n) => ({ ...p, size: undefined, nibbles: n });
const POINT_HELP = 'The unit of this value is not known. The MV-1 keeps it inside the sample: Get shows what it took';
/** Knob targets inside the looper block (4000h on), named on the unit's screen; the others are those of every clip. */
const LOOP_KNOBS = { 0x4014: 'Pitch Fine', 0x4015: 'Reverse' };
const target = (v) => LOOP_KNOBS[v] ?? knobName(v) ?? (v ? `Unknown (${v})` : 'None');
const params = [
  sample('has_sample', 'Holds a sample', 0x10, { options: list(['NO', 'YES']), readOnly: true }),
  nib(sample('tempo', 'Tempo', 0x1a, { min: 2000, max: 25000, default: 12000, readOnly: true, format: (v) => `${(v / 100).toFixed(2)} BPM`, help: 'Probably the sample\'s tempo' }), 4),
  mix('level', 'Level', MIX_AT, { min: 0, max: 127, default: 100 }),
  mix('pan', 'Pan', MIX_AT + 1, { bias: 64, min: -64, max: 63, format: (v) => (v < 0 ? `L${-v}` : v ? `${v}R` : '0') }),
  mix('delay_send', 'Delay Send', MIX_AT + 2, { min: 0, max: 127 }),
  mix('reverb_send', 'Reverb Send', MIX_AT + 3, { min: 0, max: 127 }),
  withNegative(pitch('chrom', 'Pitch Chrom', 0x12, signed(-24, 24))),
  nib(pitch('fine', 'Pitch Fine', 0x13, { signed: true, min: -100, max: 100, format: plus }), 2),
  nib(pitch('shift', 'Pitch Shift', 0x33, { min: 0, max: 400, default: 100, format: (v) => `${v} %`, input: 'number', help: 'Not used while PitchStrch is OFF' }), 4),
  pitch('stretch', 'PitchStrch', 0x11, { options: list(['OFF', 'TYPE1', 'TYPE2']), default: 2, help: 'OFF: the sample gets longer by changing its pitch. TYPE1 suits melodies, TYPE2 rhythms' }),
  pitch('window', 'Str Window', 0x3a, { options: list(['1.0', '0.75', '0.5', '0.375', '0.25']), help: 'Higher sounds better; lower can help with large changes' }),
  play('reverse', 'Reverse', 0x15, { options: list(['OFF', 'ON']), control: 'switch' }),
  nib(play('steps', 'Step Length', 0x31, { min: 1, max: 128, default: 16, format: (v) => `${v} step${v === 1 ? '' : 's'}`, input: 'number' }), 2),
  ...[0, 1, 2, 3].map((n) => nib(at('looper', 'Knobs')(`ctrl${n + 1}`, `CTRL ${n + 1}`, CTRL_AT + 4 * n, { min: 0, max: 0xffff, readOnly: true, format: target, help: 'What the knob changes on this clip. It is selected on the MV-1' }), 4)),
  nib(sample('start', 'Start', 0x1e, { min: 0, max: 0x7fffffff, input: 'number', help: POINT_HELP }), 8),
  nib(sample('end', 'End', 0x26, { signed: true, min: -0x7fffffff, max: 0, input: 'number', format: (v) => (v ? String(v) : '0 (the sample\'s end)'), help: `0 is the sample's end, earlier points are below 0. ${POINT_HELP}` }), 8),
];

/**
 * The layouts. Z: the ZEN-Core toolkit; clipAt(n), loopAt(n): addresses of clip n. Returns { size, params, init, layout(n) };
 * layout(n) has absolute addresses, because a clip and its looper block lie at different steps.
 */
export function looperClip(Z, clipAt, loopAt) {
  const fx = Z.effects([{ key: 'mfx', addr: 0, prefix: 'mfx_', section: 'mfx', group: 'MFX' }]);
  const all = [...params, ...fx.params.map((p) => ({ ...p, offset: p.offset + MFX_AT, ...shifted(p, MFX_AT) }))];
  const size = CTRL_AT + 16;
  const init = () => { const d = new Uint8Array(size); d.set(START); d.set(fx.init(), MFX_AT); d.set([100, 64, 0, 0, LOOPER], MIX_AT); d.set([4, 0, 1, 4, 4, 0, 1, 5, 2, 0, 1, 5, 2, 0, 1, 4], CTRL_AT); return d; };
  const layout = (n) => {
    const part = clipAt(n) + BB;
    const blocks = [['looper', loopAt(n), 0, SIZE], ['mfx', loopAt(n) + 128, MFX_AT, 144], ['mix', part, MIX_AT, 2], ['sends', part + 0x14, MIX_AT + 2, 2], ['type', clipAt(n) + 0x14, TYPE_AT, 1],
      ...[0, 1, 2, 3].map((k) => [`ctrl${k + 1}`, part + 0x29 + 60 * k, CTRL_AT + 4 * k, 4])]
      .map(([key, addr, off, bytes]) => ({ key, part: null, addr, off, size: bytes }));
    return { kind: 'looper', size, blocks, requests: blocks.map((b) => [b.addr, b.size]) };
  };
  return { size, params: all, init, layout };
}
/** A parameter whose functions read the object at its own offsets, moved behind `by` bytes. */
function shifted(p, by) {
  const out = {};
  if (p.dynamic) out.dynamic = (d, ctx) => p.dynamic(d.subarray(by), ctx);
  if (p.after) out.after = (d, v, ctx) => p.after(d.subarray(by), v, ctx);
  if (p.get) out.get = (d) => p.get(d.subarray(by));
  if (p.set) out.set = (d, v) => p.set(d.subarray(by), v);
  return out;
}
export const typeOf = (d) => d[TYPE_AT];
export const sampleName = (d) => String.fromCharCode(...d.subarray(0, 16)).replace(/[^\x20-\x7e]/g, ' ').trim();
