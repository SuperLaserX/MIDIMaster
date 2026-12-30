// Objects made of the XV family's blocks (roland-xv-map.js): the parameters of each block at its address, the DT1 they send, a bank and
// program picker, name fields and envelope graphs. Used by roland-xv.js and by the units that share the blocks (roland-sd-common.js).

import { readParam, writeParam } from '../../core/model/memmap.js';
import { dt1, dt1Chunks, intToAddr } from '../../core/midi/roland.js';
import { byteName, charRange, paramChanges } from '../generic/namefield.js';
import { blockParams, rowsOf, fxFirst, fxShape } from './roland-xv-map.js';

export const NAME_HELP = 'Letters, digits, space and ASCII punctuation';
export const TONE_CARDS = ['Key', 'Wave', 'Wave 1', 'Wave 2', 'Wave 3', 'Wave 4', 'Pitch', 'Filter', 'Amplifier', 'LFO 1', 'LFO 2', 'Pan', 'Output'];

// ------------------------------------------------------------------ envelope graphs
const envelopeOf = (prefix, levels, extra = {}) => (ps) => {
  const key = (label) => ps.find((p) => p.label === label)?.key;
  const times = [1, 2, 3, 4].map((i) => key(`${prefix}-env time ${i}`));
  const lv = levels.map((i) => key(`${prefix}-env level ${i}`));
  if ([...times, ...lv].some((k) => !k)) return false;
  return prefix === 'A' ? { times, levels: [...lv, 0], start: 0, sustain: 2, ...extra } : { times, levels: lv.slice(1), start: lv[0], sustain: 2, ...extra };
};
export const ENVELOPES = {
  Pitch: { envelope: envelopeOf('P', [0, 1, 2, 3, 4], { bipolar: true }) },
  Filter: { envelope: envelopeOf('F', [0, 1, 2, 3, 4]) },
  Amplifier: { envelope: envelopeOf('A', [1, 2, 3]) },
};

/**
 * The Fantom generation, MC-909 and MC-808: the two ends of a tone's or a wave's range do not cross, the OS moves the other one along (a beam's
 * range may be reversed). By a slip its check leaves out tone 4 where only that tone is written, so there both ends are sent.
 */
export function rangeEnds({ params, rebase }, sysex) {
  for (const low of params) {
    const which = /^(Tone|Wave) (\d) .*range lower$/i.exec(low.label);
    if (!which) continue;
    const high = params.find((p) => p.offset === low.offset + 1);
    low.after = (d) => { if (d[low.offset] > d[high.offset]) d[high.offset] = d[low.offset]; };
    high.after = (d) => { if (d[high.offset] < d[low.offset]) d[low.offset] = d[high.offset]; };
    if (/^Tone 4/i.test(which[0])) {
      // (sent before after() has moved the other end: the message says where it goes)
      const send = (ends) => (_v, ctx, d) => dt1(sysex, ctx.deviceId, intToAddr(rebase(low.address)), ends(d[low.offset], d[high.offset]));
      low.send = send((a, b) => [a, Math.max(a, b)]);
      high.send = send((a, b) => [Math.min(a, b), b]);
    }
  }
}

/**
 * sysex: the model ID bytes; model: the unit's key in roland-xv-map.js; caps: what its wave lists offer (waveParams).
 * bankOptions(kinds, now, ctx) and programOptions(kinds, msb, lsb, now, ctx): the lists of a sound picker.
 */
export function xvBlocks({ sysex, model, caps, bankOptions, programOptions }) {
  const sizeOf = (fw) => rowsOf(model, fw).reduce((s, r) => s + r[1], 0);

  /** blocks: [{fw, key, address, section, group?, label?(l), plain?}] (plain: keep the label without label() for the translators); rebase(address): where the object being edited lies. */
  function build(blocks, rebase = (a) => a) {
    const params = [];
    const parts = [];
    let offset = 0;
    for (const b of blocks) {
      const size = sizeOf(b.fw);
      parts.push({ address: b.address, offset, size, fw: b.fw, section: b.section });
      for (const q of blockParams(model, b.fw, { group: b.group, caps })) {
        const at = q.offset;
        const p = { ...q, key: `${b.key}_${q.index}`, section: b.section, offset: offset + at, address: b.address + at };
        if (b.plain) p.plain = p.label;
        if (b.label) p.label = b.label(p.label);
        // the card's name is left out on the card: what stays starts with a capital
        if (p.label.startsWith(`${p.group} `)) p.label = `${p.group} ${p.label.charAt(p.group.length + 1).toUpperCase()}${p.label.slice(p.group.length + 2)}`;
        const typeOffset = offset;
        p.typeOffset = typeOffset;
        const raw = { nibbles: p.nibbles, offset: p.offset, bias: p.bias };
        p.read = (d) => readParam(d, raw);
        if (q.dynamic) p.dynamic = (d, ctx) => q.dynamic(d, ctx, p);
        const n = p.nibbles || 1;
        p.send = (_v, ctx, d) => dt1(sysex, ctx.deviceId, intToAddr(rebase(p.address)), Array.from(d.slice(p.offset, p.offset + n)));
        if (p.wave === 'type') {
          // under a group ID of the type before it the unit finds no wave: a new type goes out with its own first ID, the 4 nibbles behind it
          const first = (v) => { const id = caps.wave?.firstId?.(v) ?? caps.rom?.id ?? 1; return [12, 8, 4, 0].map((k) => (id >> k) & 15); };
          p.after = (d, v) => { d.set(first(v), p.offset + 1); return null; };
          // (sent before p.after: the ID in d is still the old type's, but for `from`, one sound to another)
          p.send = (v, ctx, d, from) => dt1(sysex, ctx.deviceId, intToAddr(rebase(p.address)), [d[p.offset], ...(from ? d.slice(p.offset + 1, p.offset + 5) : first(v))]);
        }
        if (p.fx) {
          // chosen on the page: the type's first values; from one sound to another (from): the sound's own
          const f = fxShape(model, p.fx);
          p.after = (d, v) => { d.set(fxFirst(model, p.fx, v), typeOffset + f.first); return null; };
          p.send = (v, ctx, d, from) => [
            dt1(sysex, ctx.deviceId, intToAddr(rebase(p.address)), [v]),
            ...dt1Chunks(sysex, ctx.deviceId, intToAddr(rebase(p.address) + f.first), from ? d.slice(typeOffset + f.first, typeOffset + f.first + f.params * 4) : Uint8Array.from(fxFirst(model, p.fx, v))),
          ];
        }
        delete p.kind;
        params.push(p);
      }
      offset += size;
    }
    return { size: offset, params, parts, rebase };
  }
  /** Three bytes MSB, LSB, program as a bank list and a program list: the unit loads the sound, so all three go out. */
  function soundPicker(built, part, first, kinds, labels) {
    const at = part.offset + first;
    const row = (l) => built.params.find((p) => p.offset === at + l);
    const [m, l, p] = [row(0), row(1), row(2)];
    const send = (_v, ctx, d) => dt1(sysex, ctx.deviceId, intToAddr(built.rebase(part.address + first)), Array.from(d.slice(at, at + 3)));
    Object.assign(m, {
      label: labels[0], size: 2, min: 0, max: 0x3fff, default: m.default * 128 + l.default, relayout: true, input: undefined, send,
      get: (d) => d[at] * 128 + d[at + 1], set: (d, v) => { d[at] = v >> 7; d[at + 1] = v & 127; },
      dynamic: (d, ctx) => ({ options: bankOptions(kinds, d[at] * 128 + d[at + 1], ctx) }), bank: true,
    });
    Object.assign(p, { label: labels[1], send, dynamic: (d, ctx) => ({ options: programOptions(kinds, d[at], d[at + 1], d[at + 2], ctx) }), format: undefined, options: undefined, program: true });
    built.params.splice(built.params.indexOf(l), 1);
  }

  const defaults = (built) => {
    const d = new Uint8Array(built.size);
    for (const p of built.params) if (!p.dynamic || !p.get) writeParam(d, { ...p, dynamic: undefined, options: undefined }, p.default); else p.set(d, p.default);
    return d;
  };

  /** Card order: the signal path first, then the rest as the unit stores it. */
  const cardOrder = (built, first) => [...new Set([...first, ...built.params.map((p) => p.group)])].filter((g) => g !== 'Name' && built.params.some((p) => p.group === g)).map((group) => ({ group }));
  const nameFieldOf = (built) => ({
    ...byteName({ at: 0, length: 12 }), chars: charRange(32, 126), group: 'Name', help: NAME_HELP,
    send: (d, ctx, before) => paramChanges(built, built.params.filter((p) => p.group === 'Name').slice(0, 12).map((p) => p.key), d, ctx, before),
  });

  return { sizeOf, build, soundPicker, defaults, cardOrder, nameFieldOf };
}
