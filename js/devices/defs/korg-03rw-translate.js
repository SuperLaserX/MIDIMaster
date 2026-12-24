// Korg 03R/W programs, combinations, multis and drum kits <-> the shared model, by way of the X5's record form.
//
// Its records are the X5's in another layout, so the X5 family's translators do the work on records in the X5's form with the
// 03R/W's sound numbers. `extra` carries the unit's own record (a 03R/W takes it whole) and the same record with the X5's sound
// numbers, which an X5 or 05R/W takes whole; the reverse way reads theirs. The 01/W uses this too (korg-01w-translate.js).

import { emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes } from './translate-helpers.js';
import { SIZE as SIZE5 } from './korg-ai2-codec.js';
import { PLATES } from './korg-ai2-fx.js';
import * as P5 from './korg-ai2-params.js';
import * as I5 from './korg-ai2-init.js';
import * as D5 from './korg-ai2-data.js';
import { translators as x5Translators } from './korg-ai2-translate.js';
import { SIZE as SIZE3, ORCH_HIT } from './korg-03rw-codec.js';
import * as P3 from './korg-03rw-params.js';
import * as I3 from './korg-03rw-init.js';
import * as D3 from './korg-03rw-data.js';

const FAMILY = 'korg-ai2';
// ------------------------------------------------------------------ pans: outputs C and D are pans here and sends on an X5
/** [pan, sends C and D] of an X5; prg: the value for the program's own. */
function panTo5(v) {
  if (v === 15) return [31, 0xaa];
  if (v === 14) return [15, 0x99];
  if (v > 10) return [255, v === 11 ? 0x90 : v === 12 ? 0x99 : 0x09];
  return [3 * v, 0];
}
function panFrom5(pan, sends) {
  if (pan === 31) return 15;
  if (pan > 31) { const [c, d] = [sends >> 4, sends & 15]; return c && d ? 12 : c ? 11 : d ? 13 : 5; }
  return Math.min(10, Math.round(pan / 3));
}

// ------------------------------------------------------------------ sound numbers
// The two units spell the same sound in different ways (TubulBel 1 / TubulBell1, WoodBlockH / WoodBlock1): the words without their
// numbers and endings are compared first, then these families of sounds.
const FAMILIES = [
  /shaker|maracas|cabasa/, /tech ?bass|syn(th)? ?bass|house ?bass|rez ?bass|mini ?bass|fm ?bass|^stick$/, /industr?y?|metal ?hit|oil ?drum/, /^pop|cork ?pop|drop$/, /belltree|bell tree|windbell|tri roll/, /ridecym|ride cym|ride edge/,
  /crash|crsh|splash|china|sagat/, /timbal/, /guiro|scrat/, /cow ?bell/, /tom/, /vibe|marimba|xylo|kalimba|malle?t/, /celest|glocken|musicbox|music box|brightbell/, /tubul/, /gong/, /taiko|orch b/, /ho?rn|brass 1|frh/, /recorder|ocarina|flute|shakh/, /bass?oon|oboe/, /cello|chorello|violin/,
  /e\.gui|e\.gui?tr|g\.guitar|overdr|dist|over drive|funky|gtr/, /a\.gui|bouzouki|mandl|uood|santur|sitar|tambura/, /ensemble|str(ing)?ens/, /pad|tron|glass vox|vox|voice/, /rotary|bx-?3|organ|musette|bandneon/, /syn sine|digital 1/, /scrat/, /snare|snr|snarerl/, /snap/, /clap|clps/, /sidest|side st|timb.*sid/, /cricket|bugs/,
  /steel|log drum|split drum/, /bell/, /conga|tabla|baya|bongo/, /kick|b\.drm/, /cym/, /spectrum|digital/, /pick/, /lub|slurp|zap/,
];
/** Pairs that neither the spelling nor the families give. */
const PAIRS = [['Gtr Harm', 'A.Gtr Harm'], ['Hi Hat', 'Close HH', 'Tite HH'], ['P.Pad', 'Synth Pad', 'White Pad'], ['Rev Thing', 'Thing'], ['Harp Up', 'Harp'], ['Syn Claps', 'Hand Claps'], ['Power', 'DistGuitar'], ['OverD', 'DistGuitar'], ['Over D', 'DistGuitar'],
  ['MuteD', 'DistGuitar'], ['M1 Piano', 'A.Piano'], ['Tite HH', 'Close HH', 'Hi Hat'], ['Open Cuica', 'Mute Conga'], ['Mute Cuica', 'Mute Conga'], ['Metronome', 'Claves'], ['TechBassLP', 'SynBass1LP'], ['Synth Pad', 'P.Pad'], ['White Pad', 'P.Pad'], ['Mega Pad', 'P.Pad'], ['MiniBass', 'SynthBass1']];
const ENDING = /(LP|NT| V)\d?$/;
const plain = (s) => s.replace(ENDING, '').toLowerCase().replace(/[^a-z]/g, '');
const common = (a, b) => { let n = 0; while (n < a.length && a[n] === b[n]) n++; return n; };
/** The nearest sound of the other list, or -1. */
function near(name, names) {
  if (!name) return -1;
  const exact = names.indexOf(name);
  if (exact >= 0) return exact;
  if (!/^Power ?S/.test(name)) for (const [from, ...to] of PAIRS) if (name.startsWith(from)) for (const t of to) { const i = names.findIndex((x) => x.startsWith(t)); if (i >= 0) return i; }
  const key = plain(name);
  const how = ENDING.exec(name)?.[1] ?? '';
  let [best, score] = [-1, 0];
  names.forEach((x, i) => {
    const k = plain(x);
    const n = common(key, k);
    const s = (k === key ? 100 : n >= Math.max(4, Math.min(key.length, k.length) - 2) ? 10 * n : 0) && ((k === key ? 100 : 10 * n) + ((ENDING.exec(x)?.[1] ?? '') === how ? 5 : 0));
    if (s > score) [best, score] = [i, s];
  });
  if (best >= 0) return best;
  const low = name.toLowerCase();
  for (const f of FAMILIES) if (f.test(low)) { const i = names.findIndex((x) => f.test(x.toLowerCase())); if (i >= 0) return i; }
  return -1;
}
const DRUM = 7;
/** The 01/W's modulation sources with the slider (7 on), as the ones the other units have. */
const FEWER = [0, 1, 2, 3, 4, 5, 6];
/** What `fewer` leaves out, for the report; at: the effects' block. */
export const sliderLost = (d, at) => ([17, 27].some((k) => d[at + k] > 6) ? ['Effects by the slider: only its other source stays'] : []);
const fewer = (d, at) => { for (const k of [at + 17, at + 27]) if (d[k] > 6) d[k] = FEWER[d[k] - 7]; return d; };
/** The numbers of the sounds of a record in the X5's form, from one unit's lists to another's. */
function renumber(kind, d, from, to, said) {
  const say = (what, a, b, none) => { if (a !== b) said.push(`${what} ${a ?? 'PCM card'} \u2192 ${b}${none ? ' (no similar sound)' : ''}`); };
  if (kind === 'program' && d[10] !== 2) {
    for (const [o, at] of [[1, 12], [2, 15]]) {
      if (o === 2 && d[10] !== 1) continue;
      const name = from.MULTISOUNDS[d[at] | (d[at + 1] << 8)];
      const found = near(name, to.MULTISOUNDS);
      const v = Math.max(0, found);
      say(`OSC ${o}`, name, to.MULTISOUNDS[v], found < 0);
      d[at] = v & 255; d[at + 1] = v >> 8;
    }
  }
  if (kind === 'kit') {
    for (let i = 0; i < d.length; i += DRUM) {
      if (!d[i]) continue;
      const name = from.DRUM_SOUNDS[d[i] - 1];
      const v = near(name, to.DRUM_SOUNDS);
      say(`#${i / DRUM}`, name, to.DRUM_SOUNDS[v] ?? 'No Assign', v < 0);
      d[i] = v + 1;
    }
  }
  return d;
}
/** The translators of a unit whose records are the 03R/W's: P, I, D, SIZE: its parameters, starting data, names, sizes; UNIT: its key in
 *  `extra`; turned: effect 2's plates have their EQ the other way round; shapes: it has wave shaping; lost: what its record says that
 *  an X5's cannot. A program or a kit goes between two such units in its own form, with the names of its sounds. */
export function unitTranslators({ UNIT, P, I, D, SIZE, turned = false, shapes = false, lost = () => [] }) {
  // ------------------------------------------------------------------ records
  function programTo5(d) {
    const o = new Uint8Array(SIZE5.program);
    o.set(d.slice(0, 40));
    for (const k of [0, 1]) {
      const from = 40 + P.OSC2 * k;
      const to = 40 + P5.OSC2 * k;
      o.set(d.slice(from, from + 42), to);
      const [pan, sends] = panTo5(d[from + 50]);
      o.set([sends, d[from + 47], d[from + 48], d[from + 49], pan], to + 42);
    }
    o.set(d.slice(P.PROGRAM_FX), P5.PROGRAM_FX);
    return fewer(plates(o, P5.PROGRAM_FX), P5.PROGRAM_FX);
  }
  const namesOf = (kind, d) => (kind === 'program' ? (d[10] === 2 ? [] : [0, 1].map((k) => D.MULTISOUNDS[d[12 + 3 * k] | (d[13 + 3 * k] << 8)] ?? null)) : kind === 'kit' ? Array.from({ length: d.length / DRUM }, (_, i) => (d[DRUM * i] ? D.DRUM_SOUNDS[d[DRUM * i] - 1] || null : '')) : null);
  /** The program or kit of a unit with the same records: its sounds found by their names. */
  function fromRelative(kind, own) {
    const d = own.names && ['program', 'kit'].includes(kind) && own[kind] ? Uint8Array.from(fromBase64(own[kind])) : null;
    if (d?.length !== SIZE[kind]) return null;
    const r = emptyReport();
    r.mapped.push(`The whole ${WORD[kind]} (the same record)`);
    const put = (what, name, names, none) => { const i = near(name, names); if (i < 0 || names[i] !== name) r.approximated.push(`${what} ${name ?? 'PCM card'} \u2192 ${i < 0 ? `${none} (no similar sound)` : names[i]}`); return i; };
    if (kind === 'kit') { own.names.forEach((n, i) => { if (n !== '') d[DRUM * i] = put(`#${i}`, n, D.DRUM_SOUNDS, 'No Assign') + 1; }); return { data: d, report: tidy(r) }; }
    own.names.forEach((n, k) => { if (k && d[10] !== 1) { d[15] = d[16] = 0; return; } const v = Math.max(0, put(`OSC ${k + 1}`, n, D.MULTISOUNDS, D.MULTISOUNDS[0])); d[12 + 3 * k] = v & 255; d[13 + 3 * k] = v >> 8; });
    if (!own.names.length && d[12] > 1 && shapes) { d[12] &= 1; r.approximated.push('ROM drum kit \u2192 one of this unit\'s kits'); }
    if (!shapes) { const plain = I.initProgram(); if ([82, 82 + P.OSC2].some((k) => !(d[k] & 0x80))) r.approximated.push('Wave shaping left out'); for (const k of [82, 82 + P.OSC2]) d.set(plain.slice(k, k + 5), k); }
    if (!shapes) { r.approximated.push(...sliderLost(d, P.PROGRAM_FX)); fewer(d, P.PROGRAM_FX); }
    if (!!own.turned !== turned && PLATES.includes(d[P.PROGRAM_FX + 1])) [d[P.PROGRAM_FX + 25], d[P.PROGRAM_FX + 26]] = [d[P.PROGRAM_FX + 26], d[P.PROGRAM_FX + 25]];
    return { data: d, report: tidy(r) };
  }
  /** Effect 2: the plates and the spring have EQ Low and High the other way round (korg-ai2-params.js, fxParams). */
  function plates(d, at) { if (turned && PLATES.includes(d[at + 1])) [d[at + 25], d[at + 26]] = [d[at + 26], d[at + 25]]; return d; }
  function programFrom5(o, base) {
    const d = Uint8Array.from(base?.length === SIZE.program ? base : I.initProgram());
    d.set(o.slice(0, 40));
    for (const k of [0, 1]) {
      const to = 40 + P.OSC2 * k;
      const from = 40 + P5.OSC2 * k;
      d.set(o.slice(from, from + 42), to);
      d.set([o[from + 43], o[from + 44], o[from + 45], panFrom5(o[from + 46], o[from + 42])], to + 47);
    }
    for (const at of [29, 41, 41 + P.OSC2]) if ((d[at] & 7) === 5) d[at] -= 2; // SQR2
    d.set(o.slice(P5.PROGRAM_FX), P.PROGRAM_FX);
    noParalel3(d, P.PROGRAM_FX);
    return plates(d, P.PROGRAM_FX);
  }
  /** Paralel3 (levels in place of the pans of outputs 3 and 4) does not exist here. */
  function noParalel3(d, at) {
    if (((d[at + 8] >> 4) & 3) !== 3) return false;
    d[at + 8] = (d[at + 8] & 0xcf) | 0x20;
    d[at + 6] = 101; d[at + 7] = 1;
    return true;
  }
  function partsTo5(kind, d) {
    const [L, L5] = [P.LAYOUT[kind], P5.LAYOUT[kind]];
    const o = new Uint8Array(SIZE5[kind]);
    o.set(d.slice(0, L.at));
    for (let t = 0; t < L.parts; t++) {
      const a = P.partAt(L, t);
      const b = P5.partAt(L5, t);
      const [pan, sends] = panTo5(d[a + 4] & 15);
      o.set([d[a], d[a + 1], d[a + 2], d[a + 3], pan, sends, d[a + 5], d[a + 6], d[a + 7], d[a + 8], d[a + 9] & 15, d[a + 10]], b);
      P5.writeProgram(o, b, P.readProgram(d, a));
      if (kind === 'multi') o[P5.BEND_AT + t] = d[P.BEND_AT + t];
    }
    return fewer(plates(o, L5.fx), L5.fx);
  }
  function partsFrom5(kind, o, r) {
    const [L, L5] = [P.LAYOUT[kind], P5.LAYOUT[kind]];
    const d = kind === 'combi' ? I.initCombi() : I.initMulti();
    d.set(o.slice(0, L.at));
    let other = false;
    for (let t = 0; t < L.parts; t++) {
      const a = P.partAt(L, t);
      const b = P5.partAt(L5, t);
      const v = P5.readProgram(o, b);
      if (v > P.PROGRAMS) other = true;
      d.set([0, o[b + 1], o[b + 2], o[b + 3], panFrom5(o[b + 4], o[b + 5]), o[b + 6], o[b + 7], o[b + 8], o[b + 9], (d[a + 9] & 0xf0) | (o[b + 10] & 15), o[b + 11] & 15], a);
      P.writeProgram(d, a, Math.min(v, P.PROGRAMS));
      if (kind === 'multi') d[P.BEND_AT + t] = o[P5.BEND_AT + t];
    }
    if (other) r?.approximated.push('The GM kits after the first \u2192 GM DrumKit (the only one here)');
    if (noParalel3(d, L.fx)) r?.approximated.push('Paralel3 \u2192 Paralel2');
    return plates(d, L.fx);
  }
  function kitTo5(d) {
    const o = Uint8Array.from(d);
    for (let i = 0; i < o.length; i += DRUM) {
      const [pan, sends] = panTo5(d[i + 2] & 15);
      const group = d[i + 2] >> 4;
      o[i + 2] = (pan > 31 ? 31 : pan) | ((group > 9 ? 7 : Math.min(group, 6)) << 5); o[i + 6] = sends;
    }
    return o;
  }
  function kitFrom5(o) {
    const d = Uint8Array.from(o);
    for (let i = 0; i < d.length; i += DRUM) {
      const pan = o[i + 2] & 31;
      const group = o[i + 2] >> 5;
      d[i + 2] = panFrom5(pan === 31 ? 255 : pan, o[i + 6]) | ((group === 7 ? 10 : group) << 4); d[i + 6] = 0;
    }
    return d;
  }


  const TO5 = { program: programTo5, combi: (d) => partsTo5('combi', d), multi: (d) => partsTo5('multi', d), kit: kitTo5 };
  const FROM5 = { program: programFrom5, combi: (o, _b, r) => partsFrom5('combi', o, r), multi: (o, _b, r) => partsFrom5('multi', o, r), kit: kitFrom5 };
  const WORD = { program: 'program', combi: 'combination', multi: 'multi', kit: 'drum kit' };

  return function translators(S, unitName) {
    // a full X5 multi goes in: an X5's tracks are put on the tracks of their channels
    const T = x5Translators(P5.series({ sounds: D.MULTISOUNDS.length, drums: D.DRUM_SOUNDS.length }, false), unitName, D);
    const own = (kind, d) => {
      const approximated = [...lost(kind, d)];
      const x5 = renumber(kind, TO5[kind](d), D, D5, approximated);
      return { family: FAMILY, model: unitName, [kind]: toBase64(x5), own: { unit: UNIT, turned, names: namesOf(kind, d), [kind]: toBase64(d) }, ...(approximated.length ? { approximated } : {}), match: hashBytes(d.subarray(kind === 'program' || kind === 'combi' ? 10 : 0)) };
    };
    const toCommon = (kind) => (d) => {
      const c = T[`${kind}ToCommon`](TO5[kind](d));
      if (kind === 'program' && d[10] !== 2) (c.osc || []).forEach((o, k) => { const v = d[12 + 3 * k] | (d[13 + 3 * k] << 8); if (v >= P.CARD) o.wave = `rom:PCM card C${String(v - P.CARD).padStart(3, '0')}`; });
      if (kind === 'program' && d[10] === 2 && d[12] > 1) c.osc[0].wave = `drum-kit:${d[12] + 1}`;
      return { ...c, extra: own(kind, d) };
    };
    const fromCommon = (kind) => (c, base) => {
      const mine = c?.extra?.own?.unit === UNIT && c.extra.own[kind] ? fromBase64(c.extra.own[kind]) : null;
      if (mine?.length === SIZE[kind]) { const r = emptyReport(); r.mapped.push(`The whole ${WORD[kind]}`); return { data: Uint8Array.from(mine), report: tidy(r) }; }
      const family = c?.extra?.family === FAMILY;
      const relative = family && c.extra.own ? fromRelative(kind, c.extra.own) : null;
      if (relative) return relative;
      const theirs = family && c.extra[kind] ? fromBase64(c.extra[kind]) : null;
      if (theirs?.length === SIZE5[kind]) { // of the X5 family: the same sound in its own form
        const r = emptyReport();
        r.mapped.push(`The whole ${WORD[kind]} (the same series)`);
        let o = renumber(kind, Uint8Array.from(theirs), D5, D, r.approximated);
        if (kind === 'multi') o = T.fitMulti(o, r);
        if (kind === 'program' && ((o[P5.PROGRAM_FX + 8] >> 4) & 3) === 3) r.approximated.push('Paralel3 \u2192 Paralel2');
        if (kind !== 'multi') r.approximated.push('Pans and sends \u2192 one pan');
        return { data: FROM5[kind](o, null, r), report: tidy(r) };
      }
      const base5 = base?.length === SIZE[kind] ? TO5[kind](base) : { program: I5.initProgram, combi: I5.initCombi, multi: I5.initMulti, kit: I5.initKit }[kind]();
      // parts of the family's other kind (a combination for a multi) carry the X5's form
      const x = T[`${kind}FromCommon`](c, base5);
      if (!x?.data) return x;
      const r = x.report ?? emptyReport();
      return { ...x, data: FROM5[kind](x.data, base, r), report: r };
    };
    return {
      fitKit: (d) => d, fitMulti: (d) => d,
      programToCommon: toCommon('program'), programFromCommon: fromCommon('program'), combiToCommon: toCommon('combi'), combiFromCommon: fromCommon('combi'),
      multiToCommon: toCommon('multi'), multiFromCommon: fromCommon('multi'), kitToCommon: toCommon('kit'), kitFromCommon: fromCommon('kit'),
    };
  };
}
export const translators = unitTranslators({ UNIT: '03rw', P: P3, I: I3, D: D3, SIZE: SIZE3, turned: true });
export { ORCH_HIT, near };
