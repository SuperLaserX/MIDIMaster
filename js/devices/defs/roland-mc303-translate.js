// Roland MC-303: Head Library translators (intdocs/HEAD_LIBRARY.md). The parts object (the 16-part sound module set-up)
// as a multi-part performance; the drum setup (MAP1 / MAP2) as rhythm notes. Same family: every byte kept.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { clamp, tidy, hashBytes } from './translate-helpers.js';
import { BLOCK_ORDER, blockLabel, drumOffset } from './roland-mc303-sm.js';

const FAMILY = 'roland-mc303';
const MODEL_ID = 'roland-mc303';

export function mc303Translators(partParams) {
  const P = (b, a, ctl = false) => partParams.find((p) => p.block === b && p.a === a && !!p.ctl === ctl);
  const tm = (b, i) => P(b, 0x30 + i);

  function partsToCommon(d) {
    const g = (b, a) => readParam(d, P(b, a));
    const parts = BLOCK_ORDER.map((b) => ({
      label: blockLabel(b),
      on: g(b, 0x02) < 16 && !!g(b, 0x08), channel: g(b, 0x02) < 16 ? g(b, 0x02) : null,
      program: { bank: d[b * 256], number: d[b * 256 + 1] },
      level: g(b, 0x19) / 127, pan: g(b, 0x1c) === 0 ? null : (g(b, 0x1c) - 64) / 63,
      transpose: g(b, 0x16) - 64, fine: 0,
      low: g(b, 0x1d), high: g(b, 0x1e), rhythm: g(b, 0x15) > 0,
      sends: { chorus: g(b, 0x21) / 127, reverb: g(b, 0x22) / 127 },
      // the tone modify offsets (-50..+50 around 64), as the common sound's relative amounts
      modify: { cutoff: (readParam(d, tm(b, 2)) - 64) / 50, resonance: (readParam(d, tm(b, 3)) - 64) / 50, attack: (readParam(d, tm(b, 4)) - 64) / 50, decay: (readParam(d, tm(b, 5)) - 64) / 50, release: (readParam(d, tm(b, 6)) - 64) / 50 },
    }));
    return {
      model: COMMON_MODEL, kind: 'performance', keyMode: 'multi', parts,
      extra: { family: FAMILY, model: MODEL_ID, parts: toBase64(d), match: hashBytes(d) },
    };
  }

  function partsFromCommon(c, base) {
    const d = Uint8Array.from(base);
    const r = emptyReport();
    if (c.extra?.family === FAMILY && c.extra.parts) {
      const src = fromBase64(c.extra.parts);
      d.set(src.subarray(0, d.length));
      r.mapped.push(`all ${Math.min(src.length, d.length)} part bytes (same family)`);
      return { data: d, report: r };
    }
    const set = (b, a, v, what) => { if (typeof v !== 'number' || Number.isNaN(v)) return; writeParam(d, P(b, a), Math.round(v)); if (what) r.mapped.push(what); };
    const parts = (c.parts || []).filter(Boolean);
    // a rhythm part goes to part R; the others to parts 1-7, then the RPS parts
    const order = BLOCK_ORDER.slice();
    const rhythm = parts.find((p) => p.rhythm);
    const melodic = parts.filter((p) => p !== rhythm);
    const place = [];
    if (rhythm) place.push([9, rhythm]);
    melodic.forEach((p, i) => { const b = order.filter((x) => x !== 9)[i]; if (b === undefined) r.dropped.push(`Part ${parts.indexOf(p) + 1} (16 parts at most)`); else place.push([b, p]); });
    for (const [b, p] of place) {
      const name = blockLabel(b);
      if (typeof p.channel === 'number') set(b, 0x02, p.channel & 15, `${name} channel`);
      if (p.on === false) set(b, 0x02, 16, `${name} off`);
      if (typeof p.level === 'number') set(b, 0x19, p.level * 127, `${name} level`);
      if (typeof p.pan === 'number') set(b, 0x1c, clamp(64 + p.pan * 63, 1, 127));
      if (typeof p.transpose === 'number') {
        set(b, 0x16, 64 + clamp(p.transpose, -24, 24), `${name} key shift`);
        if (Math.abs(p.transpose) > 24) r.approximated.push(`${name} transpose ${p.transpose} → ±24 (the key shift's range)`);
      }
      if (typeof p.low === 'number') set(b, 0x1d, p.low, `${name} key range`);
      if (typeof p.high === 'number') set(b, 0x1e, p.high);
      if (typeof p.sends?.chorus === 'number') set(b, 0x21, p.sends.chorus * 127);
      if (typeof p.sends?.reverb === 'number') set(b, 0x22, p.sends.reverb * 127);
      if (p.modify) for (const [k, i] of [['cutoff', 2], ['resonance', 3], ['attack', 4], ['decay', 5], ['release', 6]]) if (typeof p.modify[k] === 'number') set(b, 0x30 + i, 64 + clamp(p.modify[k] * 50, -50, 50));
    }
    if (place.length) r.approximated.push('Part tones left as they were (another model\'s program numbers do not apply to the MC-303)');
    if (c.arpeggio?.on) r.dropped.push('Arpeggio (set on the MC-303\'s panel)');
    return { data: d, report: tidy(r) };
  }

  return { partsToCommon, partsFromCommon };
}

const DRUM_NOTES = Array.from({ length: 128 }, (_, i) => i);

/** The drum setup (both maps) as rhythm notes (MAP1, then MAP2 as a second kit in extra). */
export function drumsToCommon(d, map = 0) {
  const g = (k, n) => d[drumOffset(map, k, n)];
  const notes = DRUM_NOTES.filter((n) => g(7, n)).map((n) => ({
    note: n, coarse: g(0, n) - n, level: g(1, n) / 127, pan: g(3, n) === 0 ? null : (g(3, n) - 64) / 63,
    muteGroup: g(2, n), sends: { reverb: g(4, n) / 127, chorus: g(5, n) / 127 }, noteOff: !!g(6, n),
  }));
  return { model: COMMON_MODEL, kind: 'rhythm', notes, extra: { family: FAMILY, model: MODEL_ID, drums: toBase64(d), map, match: hashBytes(d) } };
}

export function drumsFromCommon(c, base, map = 0) {
  const d = Uint8Array.from(base);
  const r = emptyReport();
  if (c.extra?.family === FAMILY && c.extra.drums) {
    const src = fromBase64(c.extra.drums);
    d.set(src.subarray(0, d.length));
    r.mapped.push(`all ${Math.min(src.length, d.length)} drum setup bytes (same family)`);
    return { data: d, report: r };
  }
  const s = (k, n, v) => { d[drumOffset(map, k, n)] = clamp(v, 0, 127); };
  let count = 0;
  for (const nt of (c.notes || []).filter((x) => x && typeof x.note === 'number' && x.note >= 0 && x.note < 128)) {
    const n = nt.note;
    s(7, n, 1);
    if (typeof nt.coarse === 'number') s(0, n, n + nt.coarse);
    if (typeof nt.level === 'number') s(1, n, nt.level * 127);
    if (typeof nt.muteGroup === 'number') s(2, n, nt.muteGroup);
    if (typeof nt.pan === 'number') s(3, n, clamp(64 + nt.pan * 63, 1, 127));
    if (typeof nt.sends?.reverb === 'number') s(4, n, nt.sends.reverb * 127);
    if (typeof nt.sends?.chorus === 'number') s(5, n, nt.sends.chorus * 127);
    if (typeof nt.noteOff === 'boolean') s(6, n, nt.noteOff ? 1 : 0);
    count++;
  }
  r.mapped.push(`${count} drum notes: pitch, level, pan, group, sends`);
  if ((c.notes || []).some((x) => x?.wave || x?.filter)) r.dropped.push('Drum sounds, filters and envelopes (the MC-303 plays the rhythm set\'s own sounds)');
  return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ the sequencer tables (roland-mc303-seq.js)
// Variations, RPS and pattern sets, song and pattern setups are the MC-303's own memory, not sounds: they travel whole
// between MC-303s (the same family) and are dropped for any other device.
const SEQ_FAMILY = 'roland-mc303-seq';
export function seqTableTranslators(key, label, init) {
  return {
    toCommon: (d) => ({ model: COMMON_MODEL, kind: 'sequence', name: label, extra: { family: SEQ_FAMILY, model: SEQ_FAMILY, table: key, memory: toBase64(Uint8Array.from(d)), match: hashBytes(Uint8Array.from(d)) } }),
    fromCommon: (c, base) => {
      const r = emptyReport();
      const size = init().length;
      if (c?.extra?.family === SEQ_FAMILY && c.extra.table === key && c.extra.memory) {
        const d = fromBase64(c.extra.memory);
        if (d.length === size) { r.mapped.push(`the whole ${label.toLowerCase()} table (MC-303)`); return { data: d, report: r }; }
      }
      r.dropped.push(`${label.toLowerCase()} of another device or table (they do not translate)`);
      return { data: Uint8Array.from(base?.length === size ? base : init()), report: tidy(r) };
    },
  };
}
