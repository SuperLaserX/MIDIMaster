// Korg 01/W programs, combinations, songs and drum kits <-> the shared model: the 03R/W's translators (its records are the same)
// with this unit's sounds. What only the 01/W has (wave shaping, modulation by the slider, timbres for MIDI OUT) stays in `extra`.

import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { emptyReport } from '../../core/mainlib/common.js';
import { tidy } from './translate-helpers.js';
import { unitTranslators, sliderLost } from './korg-03rw-translate.js';
import * as P3 from './korg-03rw-params.js';
import * as I3 from './korg-03rw-init.js';
import * as F from './korg-ai2-fx.js';
import { SIZE } from './korg-01w-codec.js';
import * as P from './korg-01w-params.js';
import * as I from './korg-01w-init.js';
import { MULTISOUNDS, DRUM_SOUNDS, PRO_DRUMS } from './korg-01w-data.js';

const FIXED = 101; // a part's number in the X5's form: 0 off, 1-100 bank A, 101 on the fixed programs of a unit that has them
const combi = P.LAYOUT.combi, song = P.LAYOUT.song, multi = P3.LAYOUT.multi;
// a song's settings travel as the multi of the 03R/W: effects, tracks, bend ranges
function songToMulti(d) {
  const m = I3.initMulti();
  m.set(d.slice(P.SONG_FX, P.SONG_FX + 29));
  for (let t = 0; t < 16; t++) { const a = P3.partAt(multi, t); m.set(d.slice(P.partAt(song, t), P.partAt(song, t) + 11), a); m[a + 10] = (d[t] & 15) | (d[16 + t] & 1 ? 0 : 0x10); }
  return m;
}
function multiToSong(m, base) {
  const d = Uint8Array.from(base?.length === SIZE.song ? base : I.initSong());
  d.set(m.slice(0, 29), P.SONG_FX);
  for (let t = 0; t < 16; t++) { const a = P3.partAt(multi, t); d.set([...m.slice(a, a + 10), m[a + 10] & 15], P.partAt(song, t)); d[t] = m[a + 10] & 15; d[16 + t] = m[a + 10] & 0x10 ? 0 : 3; }
  return d;
}
/** What only this unit has, for the report of another. */
function lost(kind, d) {
  if (kind === 'kit') return [];
  const out = sliderLost(d, { program: P.PROGRAM_FX, combi: combi.fx, multi: 0 }[kind]);
  if (kind === 'program') return [0, d[10] === 1 ? 1 : 0].some((o) => !(d[82 + P.OSC2 * o] & 0x80)) ? ['Wave shaping left out', ...out] : out;
  const L = kind === 'combi' ? combi : multi;
  const bankB = Array.from({ length: L.parts }, (_, t) => P.partAt(L, t)).some((a) => d[a] > 99 && !(d[a + 10] & 0x30));
  return bankB ? ['Programs of bank B \u2192 bank A', ...out] : out;
}

export function translators(pages, unitName) {
  const names = { MULTISOUNDS: MULTISOUNDS.slice(0, pages.pro ? 256 : 255), DRUM_SOUNDS: [...DRUM_SOUNDS, ...(pages.pro ? [...Array(120).fill(''), ...PRO_DRUMS] : [])], G_PROGRAMS: [] };
  let fixed = false;
  const T = unitTranslators({
    UNIT: '01w', D: names, SIZE: { ...SIZE, multi: P3.SIZE.multi }, shapes: true,
    P: {
      ...P, LAYOUT: { combi, multi }, BEND_AT: P3.BEND_AT, PROGRAMS: 1000,
      readProgram: (d, a) => (d[a + 10] & 0x30 ? 0 : 1 + (d[a] % 100)),
      writeProgram: (d, a, v) => { if (v >= FIXED) fixed = true; d[a] = v >= FIXED ? 0 : Math.max(0, v - 1); d[a + 10] = (d[a + 10] & ~0x30) | (v ? 0 : 0x10); },
    },
    I: { ...I, initMulti: I3.initMulti, powerOnMulti: I3.initMulti },
    lost,
  })(pages, unitName);
  /** The banks of the parts, which the X5's form does not have. */
  const banked = (c, d, L) => { c.parts.forEach((p, t) => { const n = d[P.partAt(L, t)]; p.bank = n > 99 ? 'B' : 'A'; p.program = n % 100; }); return c; };
  /** Effects made from another kind of unit's start from this unit's own values. */
  function own(x, c, fx) {
    if (x?.data && c?.extra?.family !== 'korg-ai2' && c?.effects) for (const e of [0, 1]) { const p = F.place(fx, e); const b = x.data.slice(p.balance, p.balance + 2); P.setType(x.data, fx, e, x.data[p.type]); x.data.set(b, p.balance); }
    return x;
  }
  const parts = (from) => (c, base) => { fixed = false; const x = from(c, base); if (fixed && x?.data) (x.report ??= emptyReport()).approximated.push('Fixed programs of bank G \u2192 A00'); return x; };
  return {
    programToCommon: T.programToCommon, programFromCommon: (c, base) => own(T.programFromCommon(c, base), c, P.PROGRAM_FX), kitToCommon: T.kitToCommon, kitFromCommon: T.kitFromCommon,
    combiToCommon: (d) => banked(T.combiToCommon(d), d, combi), combiFromCommon: parts((c, base) => own(T.combiFromCommon(c, base), c, combi.fx)),
    songToCommon: (d) => { const c = banked(T.multiToCommon(songToMulti(d)), d, song); c.extra.own.song = toBase64(d); return c; },
    songFromCommon: parts((c, base) => {
      const mine = c?.extra?.own?.unit === '01w' && c.extra.own.song ? fromBase64(c.extra.own.song) : null;
      if (mine?.length === SIZE.song) { const r = emptyReport(); r.mapped.push('All settings of the song'); return { data: Uint8Array.from(mine), report: tidy(r) }; }
      const x = own(T.multiFromCommon(c, base?.length === SIZE.song ? songToMulti(base) : undefined), c, 0);
      return x?.data ? { ...x, data: multiToSong(x.data, base) } : x;
    }),
  };
}
