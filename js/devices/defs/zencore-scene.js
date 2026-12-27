// The scene, system and arpeggio data of Roland's Juno-X and Jupiter-X: objects made of the blocks of zencore-scene-data.js
// and of the shared ZEN-Core effect blocks. Used by zencore-synth.js, which adds the pages, messages and the tones.
//
//   const B = sceneBlocks(Z, structs)      structs: name -> [bytes, rows], one unit's set
//   B.layout(kind, [{ struct | fx, addr, ...where }])   { size, blocks, params, byKey, requests, init } as Z.read takes it
//     fx: 'mfx', 'chorus', 'reverb', or 'plain' with types: [{ name, rows }] (zencore-layout.js plainFxParams)
//
// A signed value without an offset (Grid Offset, Offset Velocity, AMP MOD, the noise suppressor's threshold) is taken as
// two's complement. The MV-1, which shares this format, stores the highest value when it gets a negative one, so such a
// value is shown, never chosen here and never sent (withoutNegative). Assumed for these units, not measured.

import { dt1, dt1Chunks, intToAddr } from '../../core/midi/roland.js';
import { noteName } from '../../core/music.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { display } from './zencore-layout.js';
import { LONG } from './zencore-scene-data.js';

export const slug = (s) => s.replace(/ \((CC|RPN)#[^)]*\)/g, '').toLowerCase().replace(/#/g, 's').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
const noteFormat = (v) => `${noteName(v)} (${v})`;
const FX = {
  mfx: { size: 144, switchAt: 1 }, plain: { size: 144 }, chorus: { size: 84 }, reverb: { size: 83 },
};
export const NEGATIVE_HELP = 'Values below this can only be set on the unit';

export function sceneBlocks(Z, structs) {
  /** The parameters of one block. where: { prefix, section, group: name | (label) -> name, labels: {document name: name on the screen}, more: {document name: extra} } */
  function rowParams(struct, base, { prefix = '', section, group, labels = {}, more = {} }) {
    return structs[struct][1].filter((r) => r[3]).map(([o, n, bias, name, text, lo, hi, first]) => {
      const t = typeof text === 'number' ? LONG[text] : text;
      const p = { key: `${prefix}${slug(name)}`, label: labels[name] ?? name, section, group: typeof group === 'function' ? group(name) : group, offset: base + o, min: lo, max: hi, default: first ?? (lo <= 0 && hi >= 0 ? 0 : lo), ...(t === 'KEY' ? { format: noteFormat } : t ? display(t, lo, hi) : {}) };
      if (n > 1) p.nibbles = n; else p.size = 1;
      if (bias) p.bias = bias;
      if (p.options?.length === 2 && p.options[0][1] === 'OFF' && p.options[1][1] === 'ON') p.control = 'switch';
      if (lo + bias < 0) { // signed: see the header
        const zero = 0 - bias;
        Object.assign(p, { signed: true, negative: true, default: Math.max(zero, p.default), help: NEGATIVE_HELP });
        p.dynamic = (d) => ({ min: Math.min(zero, readParam(d, { ...p, dynamic: undefined })) });
      }
      Object.assign(p, more[name]);
      return p;
    });
  }

  function layout(kind, spec) {
    let off = 0;
    const blocks = [];
    const params = [];
    const fixed = []; // [offset, nibbles, value] of reserved fields that are not 0
    for (const s of spec) {
      const size = s.struct ? structs[s.struct][0] : FX[s.fx].size;
      blocks.push({ key: s.key ?? s.struct ?? s.fx, part: s.part ?? null, addr: s.addr, off, size });
      if (s.fx === 'mfx') params.push(...Z.mfxParams(off, { prefix: s.prefix, section: s.section, group: s.group, ctrlGroup: `${s.group} control` }));
      else if (s.fx === 'plain') params.push(...Z.plainFxParams(off, s));
      else if (s.fx === 'chorus') params.push(...Z.chorusParams(off, s));
      else if (s.fx === 'reverb') params.push(...Z.reverbParams(off, s));
      else {
        params.push(...(s.params ? s.params(off) : rowParams(s.struct, off, s)));
        for (const [o, n, , name, , lo] of structs[s.struct][1]) if (!name) fixed.push([off + o, n, lo]);
      }
      off += size;
    }
    // internal: a field the unit's screen does not show for any model; kept, and known to init and the translators only
    const L = { kind, size: off, blocks, params: params.filter((p) => !p.internal), byKey: new Map(params.map((p) => [p.key, p])), span: blocks.at(-1).addr + blocks.at(-1).size };
    L.request = L.span;
    L.requests = blocks.map((b) => [b.addr, b.size]); // start and size as printed in the address map
    L.block = (key, part = null) => blocks.find((b) => b.key === key && b.part === part);
    L.p = (key) => { const p = L.byKey.get(key); if (!p) throw new Error(`${kind}: no parameter ${key}`); return p; };
    L.init = () => {
      const d = new Uint8Array(L.size);
      for (const p of params) writeParam(d, { ...p, dynamic: undefined }, p.default ?? 0);
      for (const b of spec.map((s, i) => ({ ...s, off: blocks[i].off }))) {
        if (b.fx === 'mfx') Z.setType(d, b.off, 0, 16, 32, Z.mfxTypes, 0);
        else if (b.fx === 'plain') Z.setType(d, b.off, 0, 16, 32, b.types ?? Z.mfxTypes, 0);
        else if (b.fx === 'chorus') Z.setType(d, b.off, 1, 4, 20, Z.chorusTypes, b.key === 'dly' ? 7 : 1);
        else if (b.fx === 'reverb') Z.setType(d, b.off, 1, 3, 20, Z.reverbTypes, 1);
      }
      for (const [o, n, v] of fixed) for (let i = 0; i < n; i++) d[o + i] = n > 1 ? (v >> (4 * (n - 1 - i))) & 15 : v;
      return d;
    };
    return L;
  }
  /** The document's names of a block's rows, in the order of rowParams. */
  const rowNames = (struct) => structs[struct][1].filter((r) => r[3]).map((r) => r[3]);
  return { rowParams, rowNames, layout };
}

/** The signed parameters of data that hold a negative value: they are not sent. */
export const negatives = (L, data) => L.params.filter((p) => p.negative && readParam(data, { ...p, dynamic: undefined }) + (p.bias || 0) < 0);

/** DT1 messages for a whole object, the bytes of negative values left out (see the header). */
export function writeObject(Z, dev, L, base, data) {
  const skip = negatives(L, data).map((p) => [p.offset, p.offset + p.nibbles]).sort((a, b) => a[0] - b[0]);
  return L.blocks.flatMap((b) => {
    const out = [];
    let from = b.off;
    const send = (to) => { if (to > from) out.push(...dt1Chunks(Z.model, dev, intToAddr(base + b.addr + from - b.off), data.subarray(from, to), Z.options.chunk)); };
    for (const [a, z] of skip) if (a >= b.off && a < b.off + b.size) { send(a); from = z; }
    send(b.off + b.size);
    return out;
  });
}

/** The DT1 of one changed parameter; nothing for a negative value. */
export function changeObject(Z, dev, L, base, p, data) {
  if (p.negative && readParam(data, { ...p, dynamic: undefined }) + (p.bias || 0) < 0) return [];
  if (p.sendBytes) { const w = Z.locate(L, p.sendBytes[0]); return [dt1(Z.model, dev, intToAddr(base + w.addr), Array.from(data.subarray(p.sendBytes[0], p.sendBytes[0] + p.sendBytes[1])))]; }
  return Z.change(dev, L, base, p, data);
}
