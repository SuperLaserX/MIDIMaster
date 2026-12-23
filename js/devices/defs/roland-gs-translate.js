// Roland GS sound modules (roland-gs.js): Head Library translators (intdocs/HEAD_LIBRARY.md). The 16 parts as a
// multi-part performance, a drum map as rhythm notes, the reverb and chorus as effects. The parts,
// maps and effects are GS memory, not one model's: every GS module (family roland-gs) keeps every byte.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { clamp, tidy, hashBytes } from './translate-helpers.js';

export const GS_FAMILY = 'roland-gs';
const num = (v) => typeof v === 'number' && !Number.isNaN(v);
const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '');
const ORDER = [1, 2, 3, 4, 5, 6, 7, 8, 9, 0, 10, 11, 12, 13, 14, 15]; // the blocks of parts 1-16
const SIZE = 112;
const MODIFY = [['cutoff', 0x32], ['resonance', 0x33], ['attack', 0x34], ['decay', 0x35], ['release', 0x36]];

export function gsTranslators({ id, name, tones, reverbs, reverbPresets, chorusPresets, kits, toneName, kitOf, SYSTEM, PARTS, isRhythm, drumByte }) {
  const partParam = new Map(PARTS.filter((p) => p.mid === 0x10).map((p) => [`${p.block}:${p.a}`, p]));
  const P = (b, a) => partParam.get(`${b}:${a}`);
  const S = Object.fromEntries(SYSTEM.map((p) => [p.key, p]));
  const own = (c, key, d) => c?.extra?.family === GS_FAMILY && c.extra[key] && fromBase64(c.extra[key]).length === d.length;
  // another GS model's bytes: its limits can be wider (filter range, voices), and a unit ignores what is out of its own
  const hold = (params, d) => {
    const held = [];
    for (const p of params) {
      if (p.options || p.dynamic || p.readOnly || p.text || !(p.max > p.min)) continue;
      const v = readParam(d, p), to = clamp(v, p.min, p.max);
      if (num(v) && v !== to) { writeParam(d, p, to); held.push(p.block === undefined ? p.label : `${p.label} (part ${ORDER.indexOf(p.block) + 1})`); }
    }
    return held;
  };
  const holdReserve = (d) => { // more than the voices there are: the unit drops all 16; the first parts keep theirs
    let left = S.reserve1?.max ?? 0, cut = false;
    if (!left) return [];
    for (const b of ORDER) {
      const p = S[`reserve${b}`], v = readParam(d, p), to = Math.min(v, left);
      if (v !== to) { writeParam(d, p, to); cut = true; }
      left -= to;
    }
    return cut ? ['Voice reserve'] : [];
  };
  const keepAll = (c, key, d, what) => {
    const src = fromBase64(c.extra[key]);
    d.set(src.subarray(0, d.length));
    const r = emptyReport();
    r.mapped.push(`all ${Math.min(src.length, d.length)} ${what} bytes (same family)`);
    if (c.extra.model !== id) {
      const held = key === 'parts' ? hold(PARTS, d) : key === 'effects' ? [...hold(SYSTEM, d), ...holdReserve(d)] : [];
      if (held.length) r.approximated.push(`Held at the ${name}'s limits: ${held.slice(0, 6).join(', ')}${held.length > 6 ? ` and ${held.length - 6} more` : ''}`);
    }
    return { data: d, report: r };
  };
  const exact = (key, d) => ({ family: GS_FAMILY, model: id, [key]: toBase64(d), match: hashBytes(d) });
  const BY_NAME = new Map();
  // a name in several banks: the main tone before a variation or the MT-32 set
  tones.flatMap((list, pc) => list.map(([bank, n]) => [bank, pc, n])).sort((a, b) => a[0] - b[0]).forEach(([bank, pc, n]) => { if (!BY_NAME.has(norm(n))) BY_NAME.set(norm(n), [bank, pc]); });

  // ---------------------------------------------------------------- parts
  function partsToCommon(d) {
    const parts = ORDER.map((b, i) => {
      const g = (a) => readParam(d, P(b, a));
      const bank = d[b * SIZE], pc = d[b * SIZE + 1], rhythm = isRhythm(d, b);
      return {
        label: `Part ${i + 1}`, on: g(0x02) < 16 && !!g(0x08), channel: g(0x02) < 16 ? g(0x02) : null,
        name: (rhythm ? kitOf(pc)?.name : toneName(bank, pc)) ?? '', program: { bank, number: pc },
        level: g(0x19) / 127, pan: g(0x1c) === 0 ? null : (g(0x1c) - 64) / 63, transpose: g(0x16) - 64, fine: 0,
        low: g(0x1d), high: g(0x1e), rhythm, sends: { chorus: g(0x21) / 127, reverb: g(0x22) / 127 },
        modify: Object.fromEntries(MODIFY.map(([k, a]) => [k, (g(a) - 64) / 50])),
      };
    });
    return { model: COMMON_MODEL, kind: 'performance', keyMode: 'multi', parts, extra: exact('parts', d) };
  }

  function partsFromCommon(c, base) {
    const d = Uint8Array.from(base);
    if (own(c, 'parts', d)) return keepAll(c, 'parts', d, 'part');
    const r = emptyReport();
    const parts = (c.parts || []).filter(Boolean);
    const rhythm = parts.find((p) => p.rhythm);
    const free = rhythm ? ORDER.filter((b) => b !== 0) : ORDER.slice(); // a drum part goes to part 10
    const place = rhythm ? [[0, rhythm]] : [];
    parts.filter((p) => p !== rhythm).forEach((p, i) => { if (free[i] === undefined) r.dropped.push(`Part ${parts.indexOf(p) + 1} (16 parts at most)`); else place.push([free[i], p]); });
    let kept = 0;
    for (const [b, p] of place) {
      const part = `Part ${ORDER.indexOf(b) + 1}`;
      const set = (a, v, what) => { if (!num(v)) return; writeParam(d, P(b, a), v); if (what) r.mapped.push(`${part} ${what}`); };
      const hit = p === rhythm ? kits.find((k) => norm(k.name) === norm(p.name)) : BY_NAME.get(norm(p.name));
      if (hit) { [d[b * SIZE], d[b * SIZE + 1]] = p === rhythm ? [0, hit.pc] : hit; r.mapped.push(`${part} tone ${p.name}`); } else kept++;
      if (num(p.channel)) set(0x02, p.channel & 15, 'channel');
      if (p.on === false) set(0x02, 16, 'off');
      if (num(p.level)) set(0x19, p.level * 127, 'level');
      if (num(p.pan)) set(0x1c, clamp(64 + p.pan * 63, 1, 127));
      if (num(p.transpose)) { set(0x16, 64 + clamp(p.transpose, -24, 24), 'key shift'); if (Math.abs(p.transpose) > 24) r.approximated.push(`${part} transpose ${p.transpose} → ±24 (the key shift's range)`); }
      set(0x1d, p.low, 'key range');
      set(0x1e, p.high);
      if (num(p.sends?.chorus)) set(0x21, p.sends.chorus * 127);
      if (num(p.sends?.reverb)) set(0x22, p.sends.reverb * 127);
      for (const [k, a] of MODIFY) if (num(p.modify?.[k])) set(a, clamp(64 + p.modify[k] * 50, P(b, a).min, P(b, a).max));
    }
    if (kept) r.approximated.push(`${kept} part ${kept === 1 ? 'tone' : 'tones'} left as they were (no ${name} tone of that name)`);
    if (c.arpeggio?.on) r.dropped.push(`Arpeggio (the ${name} has none)`);
    return { data: d, report: tidy(r) };
  }

  // ---------------------------------------------------------------- drum map 1 as rhythm notes (both maps travel in extra)
  function drumsToCommon(d) {
    const notes = [];
    for (let n = 0; n < 128; n++) {
      const g = (k) => d[drumByte(0, k, n)], sw = g(6);
      if (!(sw & 0x10) || !g(1)) continue;
      notes.push({ note: n, coarse: g(0) - n, level: g(1) / 127, pan: g(3) === 0 ? null : (g(3) - 64) / 63, muteGroup: g(2), sends: { reverb: g(4) / 127, chorus: g(5) / 127 }, noteOff: !!(sw & 1) });
    }
    return { model: COMMON_MODEL, kind: 'rhythm', notes, extra: exact('drums', d) };
  }

  function drumsFromCommon(c, base) {
    const d = Uint8Array.from(base);
    if (own(c, 'drums', d)) return keepAll(c, 'drums', d, 'drum map');
    const r = emptyReport();
    const notes = (c.notes || []).filter((x) => x && num(x.note) && x.note >= 0 && x.note < 128);
    for (const x of notes) {
      const set = (k, v, lo = 0) => { if (num(v)) d[drumByte(0, k, x.note)] = clamp(v, lo, 127); };
      if (num(x.coarse)) set(0, x.note + x.coarse);
      if (num(x.level)) set(1, x.level * 127);
      set(2, x.muteGroup);
      if (num(x.pan)) set(3, 64 + x.pan * 63, 1);
      if (num(x.sends?.reverb)) set(4, x.sends.reverb * 127);
      if (num(x.sends?.chorus)) set(5, x.sends.chorus * 127);
      const at = drumByte(0, 6, x.note);
      d[at] = (typeof x.noteOff === 'boolean' ? (x.noteOff ? 1 : 0) : d[at] & 1) | 0x10 | (d[at] & 0xee);
    }
    r.mapped.push(`${notes.length} drum notes: pitch, level, pan, group, sends`);
    if (notes.some((x) => x.wave || x.filter)) r.dropped.push(`Drum sounds, filters and envelopes (the ${name} plays the kit's own sounds)`);
    return { data: d, report: tidy(r) };
  }

  // ---------------------------------------------------------------- reverb and chorus
  function effectsToCommon(d) {
    const g = (k) => readParam(d, S[k]) / 127;
    const type = reverbs[readParam(d, S.revChar)];
    const effects = { chorus: { type: 'Chorus', level: g('choLevel'), rate: g('choRate'), depth: g('choDepth'), feedback: g('choFb') } };
    if (/dly|delay/i.test(type)) effects.delay = { type, level: g('revLevel'), time: g('revTime'), feedback: g('revFb') };
    else effects.reverb = { type, level: g('revLevel'), time: g('revTime') };
    return { model: COMMON_MODEL, kind: 'effect', effects, extra: exact('effects', d) };
  }

  function effectsFromCommon(c, base) {
    const d = Uint8Array.from(base);
    if (own(c, 'effects', d)) return keepAll(c, 'effects', d, 'effect and master');
    const r = emptyReport();
    const fx = c.effects ?? {};
    const set = (k, v) => { if (num(v)) writeParam(d, S[k], clamp(v * 127, 0, 127)); };
    const rev = fx.reverb ?? fx.delay;
    if (rev) {
      const n = String(rev.type ?? '');
      const find = (re) => Math.max(0, reverbs.findIndex((x) => re.test(x)));
      const t = !fx.reverb ? find(/pan/i.test(n) ? /pan/i : /^delay/i) : find(/room/i.test(n) ? /room/i : /plate/i.test(n) ? /plate/i : /hall/i);
      d[S.revMacro.offset] = t;
      reverbPresets[t].forEach((v, i) => { d[S.revChar.offset + i] = v; });
      set('revLevel', rev.level);
      set('revTime', rev.time);
      if (!fx.reverb) set('revFb', rev.feedback);
      r.approximated.push(`${n || (fx.reverb ? 'Reverb' : 'Delay')} → ${reverbs[t]}`);
      if (fx.reverb && fx.delay) r.dropped.push('Delay (the reverb takes its place)');
    }
    const mod = fx.chorus ?? fx.modulation;
    if (mod) {
      const t = /flang/i.test(String(mod.type ?? '')) ? 5 : 2;
      d[S.choMacro.offset] = t;
      chorusPresets[t].forEach((v, i) => { d[S.choLpf.offset + i] = v; });
      set('choLevel', mod.level);
      set('choRate', mod.rate);
      set('choDepth', mod.depth);
      set('choFb', mod.feedback);
      r.approximated.push(`${mod.type || 'Chorus'} → chorus`);
      if (fx.chorus && fx.modulation) r.dropped.push('Modulation (the chorus takes its place)');
    }
    for (const k of Object.keys(fx)) if (!['reverb', 'chorus', 'modulation', 'delay'].includes(k)) r.dropped.push(`Effect: ${k}`);
    return { data: d, report: tidy(r) };
  }

  return { partsToCommon, partsFromCommon, drumsToCommon, drumsFromCommon, effectsToCommon, effectsFromCommon };
}
