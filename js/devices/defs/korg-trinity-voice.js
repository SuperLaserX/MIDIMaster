// Korg Trinity: the pages of a Solo program (bank S, SOLO-TRI) and a MOSS program (bank M, MOSS-TRI): 521 bytes, three insert
// slots and the two master effects behind the voice. Rows: korg-trinity-voices.js.

import { fromBase64 } from '../../core/mainlib/format.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { noteName } from '../../core/music.js';
import { putText } from './korg-trinity-codec.js';
import * as D from './korg-trinity-voices.js';
import * as F from './korg-trinity-fx.js';
import { masters, blankSlot } from './korg-trinity-init.js';
import { nameKeys, category, programInserts, masterParams } from './korg-trinity-params.js';

export const VOICE = { size: 521, fx: 415, slots: 3, master: 481 };
const SECTION = { common: 'Common', pitch: 'Pitch', osc1: 'OSC 1', osc2: 'OSC 2', sub: 'Sub / Noise', shape: 'Wave Shape', mixer: 'Mixer', filter1: 'Filter 1', filter2: 'Filter 2', amp: 'Amp', dist: 'Voice FX', eg: 'EG', lfo: 'LFO' };
const signed = (v) => (v > 0 ? `+${v}` : String(v));
const list = (t) => t.map((x, i) => [i, x]);
/** Solo: the model of each oscillator by OSC Set (null: one oscillator). 0 standard, 1 comb, 2 VPM, 3 modulation, 4 brass, 5 reed, 6 pluck. */
const SETS = [[0, 0], [0, 1], [0, 2], [0, 3], [1, 1], [1, 2], [1, 3], [2, 2], [2, 3], [4, null], [5, null], [6, null]];

/** How a row's kind is stored and shown. */
function kind(k, min, max) {
  if (k[0] === 'L') return { options: list(D.LISTS[Number(k.slice(1))]) };
  if (k === 'b') return { options: list(['OFF', 'ON']) };
  if (k === 'n') return { format: noteName };
  if (k === 'p') return { signed: min < 0, format: F.panText };
  if (k === 'o') return { signed: true, format: (v) => (v < 0 ? 'OFF' : String(v)) };
  if (k[0] === 'x') { const step = Number(k.slice(1)); return { signed: true, format: (v) => `${v < 0 ? '-' : '+'}${Math.abs(v * step).toFixed(step < 0.1 ? 2 : 1)}` }; }
  if (k[0] === '+') return { format: (v) => String(v + Number(k.slice(1))) };
  if (k === 's') return { signed: true, format: signed };
  return { signed: min < 0 };
}

export function voiceModel(which) {
  const R = D[which.toUpperCase()];
  const solo = which === 'solo';
  const at = (id, sub) => { const r = R.rows.find((x) => x[0] === id && x[1] === sub); return r[2]; };
  const type = solo ? at(0x1c, 0) : at(0x3b, 0);
  const type2 = solo ? null : at(0x3b, 1);
  /** The two oscillators' models; null: the program has one. */
  const plan = (d) => (solo ? SETS[Math.min(d[type], 11)] : [d[type], d[type] > 8 ? null : d[type2]]);
  const byRow = new Map();
  const value = (d, id, sub) => readParam(d, byRow.get(`${id}.${sub}`));

  function shown(sect, card, when, id, sub) {
    const tests = [];
    if (when >= 0) tests.push((d) => plan(d)[sect === 'osc2' ? 1 : 0] === when);
    if (/^OSC ?2/.test(card)) tests.push((d) => plan(d)[1] !== null);
    if (solo) {
      if (id === 0x34 && sub > 1) { const m = sub === 2 ? 0 : sub < 9 ? 1 : 2; tests.push((d) => value(d, 0x34, 0) === m); }
      if (id === 0x28 && sub) tests.push((d) => value(d, 0x28, 0) === (sub < 16 ? 0 : 1));
    } else {
      if (sect === 'filter2' && !(id === 0x41 && sub === 1)) tests.push((d) => !value(d, 0x41, 1));
      if (id === 0x43 || id === 0x44) tests.push((d) => value(d, id - 2, 2) === 4);
      if (id >= 0x4b && id <= 0x4e && sub >= 2 && (sub < 7 || sub > 11)) tests.push((d) => value(d, id, 11) === (sub > 11 ? 1 : 0));
    }
    return tests.length ? (d) => tests.every((t) => t(d)) : null;
  }
  const params = R.rows.map(([id, sub, offset, bits, s, c, label, k, min, max, bias, when]) => {
    const card = R.cards[c];
    const section = /^(Oscillators|Multi Oscillator Synthesis Setup)$/.test(card) ? 'common' : R.sections[s];
    const base = { key: `v${id}_${sub}`, label, group: card, section, page: id + 1, item: sub };
    if (/^c\d/.test(k)) { const p = category(base.key, label, offset, bits % 100, Number(k[1]), base); byRow.set(`${id}.${sub}`, p); return p; }
    const p = { ...base, offset, ...(bits ? { shift: bits % 100, bits: Math.floor(bits / 100) } : {}), min, max, ...kind(k, min, max), ...(bias ? { bias } : {}) };
    if (!solo && id === 0x3a && sub === 5) { delete p.bias; p.get = (d) => (d[offset] ? Math.min(max, Math.max(0, d[offset] - bias)) : 0); p.set = (d, v) => { d[offset] = v ? v + bias : 0; }; }
    if (bias && p.bias) p.get = (d) => Math.min(max, Math.max(min, d[offset] - bias));
    if (p.get && p.bias) { delete p.bias; p.set = (d, v) => { d[offset] = v + bias; }; }
    const set = R.sets[`${id.toString(16)}.${sub.toString(16)}`];
    if (set) {
      // another type: the unit loads its own values into the model's bytes
      Object.assign(p, { relayout: true, owns: set.at, get: (d) => Math.min(max, d[offset]), set: (d, v) => { set.at.forEach((a, i) => { d[a] = set.by[v][i]; }); d[offset] = v; } });
    }
    if ((solo && ((id === 0x34 && !sub) || (id === 0x28 && !sub))) || (!solo && ((sub === 2 && (id === 0x41 || id === 0x42)) || (id === 0x41 && sub === 1) || (sub === 11 && id >= 0x4b && id <= 0x4e)))) p.relayout = true;
    const show = shown(R.sections[s], card, when, id, sub);
    if (show) p.dynamic = (d) => (show(d) ? {} : { hidden: true });
    byRow.set(`${id}.${sub}`, p);
    return p;
  });
  const all = [...nameKeys(0), ...params, ...programInserts({ fx: VOICE.fx, count: 3, slots: () => 3, chained: false }), ...masterParams(VOICE.master)];
  // bytes the unit has no parameter for
  const used = new Uint8Array(VOICE.size); used.fill(1, 0, 16); used.fill(1, VOICE.fx);
  for (const p of params) used[p.offset] = 1;
  used.forEach((u, i) => { if (!u) all.push({ key: `spare${i}`, label: `Byte ${i}`, group: 'Kept', section: 'common', offset: i, min: 0, max: 255, hidden: true, readOnly: true, generator: false }); });

  const sections = [...R.sections.map((key) => ({ key, label: SECTION[key] })), { key: 'inserts', label: 'Insert FX' }, { key: 'master', label: 'Master FX' }];
  return {
    which, params: all, sections, plan, rows: byRow,
    /** Sets a parameter by the unit's numbers (hexadecimal in the maker's order). */
    put: (d, id, sub, v) => { const p = byRow.get(`${id}.${sub}`); writeParam(d, p, Math.max(p.min ?? 0, Math.min(p.max ?? 127, Math.round(v)))); }, value,
    init: () => { const d = Uint8Array.from(fromBase64(R.init)); for (const p of params) if (p.min !== undefined && p.get && !p.owns) writeParam(d, p, readParam(d, p)); putText(d, 0, 16, solo ? 'Init Solo' : 'Init MOSS'); for (let n = 0; n < VOICE.slots; n++) blankSlot(d, VOICE.fx + F.SLOT * n); masters(d, VOICE.master); return d; },
    emptySection: (s) => (s === 'osc2' ? 'The selected oscillator type has one oscillator.' : null),
    /** Change numbers the unit also accepts for a parameter of another page: the same byte. */
    alias: solo ? { '36.0': [35, 0] } : { '66.0': [65, 0], '66.1': [65, 1], '76.14': [75, 14], '77.14': [75, 14], '78.14': [75, 14] },
  };
}
export const SOLO = voiceModel('solo');
export const MOSS = voiceModel('moss');
export const VOICES = { solo: SOLO, moss: MOSS };
