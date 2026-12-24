// Roland SC-88, SC-88VL, SC-88Pro and SC-8850 (roland-sc88-common.js): Head Library translators (intdocs/HEAD_LIBRARY.md). The 32 parts as a
// multi-part performance, a drum map and a user drum set as rhythm notes, a user instrument as a tone, the reverb, chorus,
// delay and EQ as effects; on the SC-88Pro also a user effect as an effect and a user patch as a performance of two parts. The
// units keep every byte of each other's; what only the SC-88Pro has (its tone map, the insertion effect) goes to the nearest
// the others have. The parts, effects and drum maps of the Sound
// Canvases with one 16-part module (family roland-gs) go into module A, with the SC-55 tone map.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { BLOCK_OF_PART } from './roland-gs.js';
import { GS_FAMILY } from './roland-gs-translate.js';
import { clamp, tidy, hashBytes } from './translate-helpers.js';
import { FX, PATCH_PART, PATCH_PART_SIZE } from './roland-sc88pro-efx.js';

export const SC88_FAMILY = 'roland-sc88';
/** Units with one memory layout: 2 SC-88, 3 SC-88Pro, 4 SC-8850, SC-8820 and SC-D70, the last two with two of its four groups (also how many tone maps they have). */
const KIND = { 'roland-sc88pro': 3, 'roland-sk88pro': 3, 'roland-sc8850': 4, 'roland-sc8820': 4, 'roland-scd70': 4 }, kindOf = (id) => KIND[id] ?? 2;
const num = (v) => typeof v === 'number' && !Number.isNaN(v);
const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '');
const MODIFY = [['cutoff', 0x32], ['resonance', 0x33], ['attack', 0x34], ['decay', 0x35], ['release', 0x36]];
const GS_PART = 112, GS_MAP = 908;

export function sc88Translators({ defaults, id, name, P, X, PORT, PARTS, SYSTEM, DRUM, toneName, kitOf, ALL_KITS, mapOf, isRhythm, drumByte, USER_TABLE, kitNote, REVERBS, CHORUSES, REVERB_PRESETS, CHORUS_PRESETS, DELAYS, DELAY_PRESETS, DELAY_MS, TONES, TOP, fxs, FX_AT, GROUPS }) {
  const partParam = new Map(PARTS.filter((p) => p.mid === 0x10).map((p) => [`${p.module}:${p.block}:${p.a}`, p]));
  const part = (m, b, a) => partParam.get(`${m}:${b}:${a}`);
  const S = Object.fromEntries(SYSTEM.map((p) => [p.key, p]));
  const exact = (key, d) => ({ family: SC88_FAMILY, model: id, [key]: toBase64(d), match: hashBytes(d) });
  const saved = (c, family, key) => (c?.extra?.family === family && c.extra[key] ? fromBase64(c.extra[key]) : null);
  /** The bytes of a unit of this family as they were, or null. `convert(src, d, r)`: between the SC-88Pro and the others. */
  const own = (c, key, d, what, convert) => {
    const src = saved(c, SC88_FAMILY, key);
    if (!src) return null;
    const r = emptyReport();
    if (kindOf(c.extra.model) === TOP && src.length === d.length) {
      d.set(src);
    } else if (convert) convert(src, d, r); else return null;
    r.mapped.push(`all ${src.length} ${what} bytes (same family)`);
    return { data: d, report: tidy(r) };
  };
  // [map, bank, program] by name: the unit's own map before the older ones, a main tone before a variation
  const BY_NAME = new Map();
  Array.from({ length: TOP }, (_, i) => TOP - i).forEach((map) => TONES[map - 1].flatMap((list, pc) => list.map(([bank, n]) => [map, bank, pc, n])).sort((a, b) => a[1] - b[1]).forEach(([m, bank, pc, n]) => { if (!BY_NAME.has(norm(n))) BY_NAME.set(norm(n), [m, bank, pc]); }));
  const findKit = (n) => ALL_KITS.find((k) => norm(k.name) === norm(n));
  const oneOutput = !!PARTS.find((p) => p.label === 'Output')?.readOnly;
  const SLOTS = GROUPS.flatMap((m) => BLOCK_OF_PART.map((b) => [m, b]));
  const label = (i) => `Part ${'ABCD'[i >> 4]}${String((i & 15) + 1).padStart(2, '0')}`;

  /** A tone of the SC-88Pro's own map on a unit without it: by name, by number, or the main tone. */
  const older = (bank, pc, n, r) => {
    const hit = BY_NAME.get(norm(n)) ?? (toneName(TOP, bank, pc) || bank === 64 || bank === 65 ? [TOP, bank, pc] : [TOP, 0, pc]);
    r.approximated.push(`${n || 'Tone'} → ${toneName(...hit) ?? 'user instrument'}`);
    return hit;
  };

  // ---------------------------------------------------------------- parts
  /** Between units of different kinds: the bytes and groups both have; a tone map this one lacks goes to the nearest tone. */
  const convertParts = (c) => (src, d, r) => {
    const keep = d.slice(), from = src.length / (16 * (GS_PART + 33)), groups = Math.min(from, GROUPS.length), size = 16 * (GS_PART + 32);
    d.set(src.subarray(0, groups * size));
    for (let i = 0; i < groups * 16; i++) d[PORT + i] = Math.min(src[from * size + i], groups - 1);
    if (from > groups) r.dropped.push('Groups C and D');
    SLOTS.slice(0, groups * 16).forEach(([m, b], i) => {
      const o = P(m, b), x = X(m, b);
      if (Math.min(TOP, kindOf(c.extra.model)) < 3) d.set(keep.subarray(x + 15, x + 32), x + 15); // output, effect switch, what comes with the tone
      if (oneOutput) d[x + 15] = 0;
      if ((d[x] || d[x + 1]) <= TOP) { d[x + 1] = Math.min(d[x + 1], TOP); return; }
      const n = c.parts?.[i]?.name;
      if (d[o + 5] & 0x10) { const kit = findKit(n) ?? kitOf(TOP, d[o + 1]); if (d[o + 1] < 64 && kit) { d[o + 1] = kit.pc; d[x] = kit.map; } else d[x] = TOP; if (!kit) d[o + 1] = 0; } else [d[x], d[o], d[o + 1]] = older(d[o], d[o + 1], n, r);
      d[x + 1] = TOP;
    });
    r.dropped.push(...(TOP === 2 ? ['Outputs and insertion effect switches'] : []));
  };
  function partsToCommon(d) {
    const parts = SLOTS.map(([m, b], i) => {
      const g = (a) => readParam(d, part(m, b, a)), bank = d[P(m, b)], pc = d[P(m, b) + 1], map = mapOf(d, m, b), rhythm = isRhythm(d, m, b);
      return {
        label: label(i), on: g(0x02) < 16 && !!g(0x19), channel: g(0x02) < 16 ? g(0x02) : null, name: (rhythm ? kitOf(map, pc)?.name : toneName(map, bank, pc)) ?? '',
        program: { bank, number: pc }, level: g(0x19) / 127, pan: g(0x1c) === 0 ? null : (g(0x1c) - 64) / 63, transpose: g(0x16) - 64, fine: ((g(0x2a) - 8192) * 100) / 8192,
        low: g(0x1d), high: g(0x1e), rhythm, sends: { chorus: g(0x21) / 127, reverb: g(0x22) / 127, delay: g(0x2c) / 127 },
        modify: Object.fromEntries(MODIFY.map(([k, a]) => [k, (g(a) - 64) / 64])),
      };
    });
    return { model: COMMON_MODEL, kind: 'performance', keyMode: 'multi', parts, extra: exact('parts', d) };
  }

  /** The 16 parts of a one-module Sound Canvas: the settings both have, byte for byte. */
  function gsParts(src, d) {
    for (let b = 0; b < 16; b++) {
      const o = P(0, b), s = src.subarray(b * GS_PART, (b + 1) * GS_PART), x = X(0, b);
      for (let i = 0; i < GS_PART; i++) if (i < 0x18 || (i >= 0x26 && i !== 0x2b && i !== 0x37 && !(i > 0x2b && (i - 0x2b) % 12 === 0))) d[o + i] = s[i];
      for (let i = 0x1a; i < 0x26; i++) d[o + i] = s[i] & 127;
      d[x] = 1; d[x + 1] = 1; // the SC-55 map
      d.fill(64, x + 5, x + 15);
      d[PORT + b] = 0;
    }
    const r = emptyReport();
    r.mapped.push('Parts A01-A16: every setting, with the SC-55 tone map');
    return { data: d, report: r };
  }

  function partsFromCommon(c, base) {
    const d = Uint8Array.from(base), same = own(c, 'parts', d, 'part', convertParts(c));
    if (same) return same;
    const gs = saved(c, GS_FAMILY, 'parts');
    if (gs?.length === 16 * GS_PART) return gsParts(gs, d);
    const r = emptyReport(), all = (c.parts || []).filter(Boolean), rhythm = all.find((p) => p.rhythm);
    const free = SLOTS.filter(([m, b]) => !(rhythm && !b) && !(m && !b)); // drum part: A10; B10 stays a drum part
    const place = rhythm ? [[[0, 0], rhythm]] : [];
    all.filter((p) => p !== rhythm).forEach((p, i) => { if (free[i]) place.push([free[i], p]); else r.dropped.push(`Part ${all.indexOf(p) + 1} (no free part left)`); });
    let kept = 0;
    for (const [[m, b], p] of place) {
      const who = label(SLOTS.findIndex(([x, y]) => x === m && y === b));
      const set = (a, v, what) => { if (!num(v)) return; const q = part(m, b, a); writeParam(d, q, q.options ? v : clamp(Math.round(v), q.min, q.max)); if (what) r.mapped.push(`${who} ${what}`); };
      const kit = p === rhythm ? findKit(p.name) : null, hit = p === rhythm ? kit && [kit.map, 0, kit.pc] : BY_NAME.get(norm(p.name));
      if (p !== rhythm && isRhythm(d, m, b)) d[P(m, b) + 5] &= 0x8f;
      if (p === rhythm && !isRhythm(d, m, b)) d[P(m, b) + 5] = (d[P(m, b) + 5] & 0x8f) | 0x30;
      if (hit) { d[X(m, b)] = hit[0]; d[P(m, b)] = hit[1]; d[P(m, b) + 1] = hit[2]; r.mapped.push(`${who} tone ${p.name}`); } else kept++;
      if (num(p.channel)) set(0x02, p.channel & 15, 'channel');
      if (p.on === false) set(0x02, 16, 'off');
      if (num(p.level)) set(0x19, p.level * 127, 'level');
      if (num(p.pan)) set(0x1c, clamp(64 + p.pan * 63, 1, 127));
      if (num(p.transpose)) { set(0x16, 64 + clamp(p.transpose, -24, 24), 'key shift'); if (Math.abs(p.transpose) > 24) r.approximated.push(`${who} transpose ${p.transpose} → ±24 (the key shift's range)`); }
      if (num(p.fine)) set(0x2a, 8192 + (p.fine * 8192) / 100);
      set(0x1d, p.low, 'key range');
      set(0x1e, p.high);
      if (num(p.sends?.chorus)) set(0x21, p.sends.chorus * 127);
      if (num(p.sends?.reverb)) set(0x22, p.sends.reverb * 127);
      if (num(p.sends?.delay)) set(0x2c, p.sends.delay * 127);
      for (const [k, a] of MODIFY) if (num(p.modify?.[k])) set(a, 64 + p.modify[k] * 64);
    }
    if (kept) r.approximated.push(`${kept} part ${kept === 1 ? 'tone' : 'tones'} left as they were (no ${name} tone of that name)`);
    if (c.arpeggio?.on) r.dropped.push(`Arpeggio (the ${name} has none)`);
    return { data: d, report: tidy(r) };
  }

  // ---------------------------------------------------------------- drum notes: a table by column, 0-6 as DRUM lists them
  const SWITCH = 7;
  const notesOf = (d, at, extra = () => ({})) => {
    const notes = [];
    for (let n = 0; n < 128; n++) {
      const g = (k) => d[at(k, n)], sw = g(SWITCH);
      if (!(sw & 0x10) || !g(1)) continue;
      notes.push({ note: n, coarse: g(0) - n, level: g(1) / 127, pan: g(3) === 0 ? null : (g(3) - 64) / 63, muteGroup: g(2), sends: { reverb: g(4) / 127, chorus: g(5) / 127, delay: g(6) / 127 }, noteOff: !!(sw & 1), ...extra(n) });
    }
    return notes;
  };
  function notesInto(d, at, c, r) {
    const notes = (c.notes || []).filter((x) => x && num(x.note) && x.note >= 0 && x.note < 128);
    for (const x of notes) {
      const set = (k, v, lo = 0) => { if (num(v)) d[at(k, x.note)] = clamp(Math.round(v), lo, 127); };
      if (num(x.coarse)) set(0, x.note + x.coarse);
      if (num(x.level)) set(1, x.level * 127);
      set(2, x.muteGroup);
      if (num(x.pan)) set(3, 64 + x.pan * 63, 1);
      ['reverb', 'chorus', 'delay'].forEach((k, i) => { if (num(x.sends?.[k])) set(4 + i, x.sends[k] * 127); });
      const s = at(SWITCH, x.note);
      d[s] = (typeof x.noteOff === 'boolean' ? (x.noteOff ? 1 : 0) : d[s] & 1) | 0x10 | (d[s] & 0xee);
    }
    r.mapped.push(`${notes.length} drum notes: pitch, level, pan, group, sends`);
    if (notes.some((x) => x.wave || x.filter)) r.dropped.push(`Drum sounds, filters and envelopes (the ${name} plays its own sounds)`);
    return notes;
  }
  const mapAt = (k, n) => drumByte(0, k, n);
  const drumsToCommon = (d) => ({ model: COMMON_MODEL, kind: 'rhythm', notes: notesOf(d, mapAt), extra: exact('drums', d) });
  function drumsFromCommon(c, base) {
    const d = Uint8Array.from(base), same = own(c, 'drums', d, 'drum map', (src, x, r) => { x.set(src.subarray(0, x.length)); if (src.length > x.length) r.dropped.push('Drum maps of groups C and D'); });
    if (same) return same;
    const r = emptyReport(), gs = saved(c, GS_FAMILY, 'drums');
    if (gs?.length === 2 * GS_MAP) {
      for (const i of [0, 1]) d.set(gs.subarray(i * GS_MAP, (i + 1) * GS_MAP), drumByte(i, 0, 0));
      r.mapped.push('Maps A Drum 1 and A Drum 2: every setting');
      return { data: d, report: r };
    }
    notesInto(d, mapAt, c, r);
    return { data: d, report: tidy(r) };
  }

  const KIT = 0x590, userAt = (k, n) => USER_TABLE[DRUM[k].u] + n;
  const kitsToCommon = (d) => ({
    model: COMMON_MODEL, kind: 'rhythm', extra: exact('userKits', d),
    notes: notesOf(d, userAt, (n) => { const l = kitNote(d[0x400 + n], d[0x480 + n], d[0x500 + n]); return l ? { name: l } : {}; }),
  });
  function kitsFromCommon(c, base) {
    const d = Uint8Array.from(base), same = own(c, 'userKits', d, 'user drum set', (src, x, r) => {
      const keep = x.slice(), names = new Map((c.notes || []).map((n) => [n.note, n.name]));
      x.set(src);
      let moved = 0;
      for (const s of [0, 1]) for (let n = 0; n < 128; n++) {
        const at = s * KIT + n;
        if (x[at + 0x400] <= TOP) continue;
        const want = s ? '' : norm(names.get(n)), k = want && ALL_KITS.find((kit) => kit.notes.some(([, l]) => norm(l) === want));
        if (k) { x[at + 0x400] = k.map; x[at + 0x480] = k.pc; x[at + 0x500] = k.notes.find(([, l]) => norm(l) === want)[0]; } else if (kitNote(TOP, x[at + 0x480], x[at + 0x500])) x[at + 0x400] = TOP; else for (const t of [0x400, 0x480, 0x500]) x[at + t] = keep[at + t];
        moved++;
      }
      if (moved) r.approximated.push(`${moved} drum sounds of the ${kindOf(c.extra.model) === 4 ? 'SC-8850' : 'SC-88Pro'}'s kits → the nearest here`);
    });
    if (same) return same;
    const r = emptyReport(), notes = notesInto(d, userAt, c, r);
    let named = 0;
    for (const x of notes) {
      const want = norm(x.name);
      if (!want) continue;
      for (const k of ALL_KITS) { const hit = k.notes.find(([, l]) => norm(l) === want); if (hit) { d[0x400 + x.note] = k.map; d[0x480 + x.note] = k.pc; d[0x500 + x.note] = hit[0]; named++; break; } }
    }
    if (named) r.mapped.push(`${named} drum sounds by name`);
    return { data: d.length === 2 * KIT ? d : base, report: tidy(r) };
  }

  // ---------------------------------------------------------------- a user instrument
  const MOD_AT = [['cutoff', 5], ['resonance', 6], ['attack', 7], ['decay', 8], ['release', 9]];
  const toneToCommon = (d) => ({
    model: COMMON_MODEL, kind: 'performance', keyMode: 'single', extra: exact('userTone', d),
    parts: [{ label: 'Tone', on: true, name: toneName(d[0], d[1], d[2]) ?? '', program: { bank: d[1], number: d[2] }, level: 1, modify: Object.fromEntries(MOD_AT.map(([k, at]) => [k, (d[at] - 64) / 64])) }],
  });
  function toneFromCommon(c, base) {
    const d = Uint8Array.from(base), same = own(c, 'userTone', d, 'user instrument', (src, x, r) => { x.set(src); if (x[0] > TOP) x.set(older(x[1], x[2], c.parts?.[0]?.name, r), 0); });
    if (same) return same;
    const r = emptyReport(), p = (c.parts || []).find((x) => x && !x.rhythm) ?? {}, hit = BY_NAME.get(norm(p.name)) ?? BY_NAME.get(norm(c.name));
    if (hit) { d.set(hit, 0); r.mapped.push(`Tone ${toneName(...hit)}`); } else r.approximated.push(`Tone left as it was (no ${name} tone of that name)`);
    for (const [k, at] of MOD_AT) if (num(p.modify?.[k])) d[at] = clamp(Math.round(64 + p.modify[k] * 64), 0, 127);
    if ((c.parts || []).length > 1) r.dropped.push('All parts but the first');
    return { data: d, report: tidy(r) };
  }

  // ---------------------------------------------------------------- reverb, chorus, delay, EQ of module A
  const FX4 = 72 + 4;
  function effectsToCommon(d) {
    const v = (k) => readParam(d, S[`A_${k}`]), g = (k) => v(k) / 127, type = REVERBS[v('revChar')];
    const effects = {
      chorus: { type: CHORUSES[v('choMacro')], level: g('choLevel'), rate: g('choRate'), depth: g('choDepth'), feedback: g('choFb') },
      delay: { type: DELAYS[v('dlyMacro')], level: g('dlyLevel'), ms: DELAY_MS[v('dlyTime') - 1], feedback: Math.abs(v('dlyFb') - 64) / 64 },
    };
    if (!/delay/i.test(type)) effects.reverb = { type, level: g('revLevel'), time: g('revTime') };
    if (fxs) effects.insert = { type: fxs.effectOf(fxs.typeAt(d, FX_AT)).name };
    return { model: COMMON_MODEL, kind: 'effect', effects, extra: exact('effects', d) };
  }

  function effectsFromCommon(c, base) {
    const d = Uint8Array.from(base), same = own(c, 'effects', d, 'effect and master', (src, x, r) => {
      const keep = x.slice(FX4, FX4 + 32);
      const other = kindOf(c.extra.model), both = other > 2 && TOP > 2;
      x.set(src.subarray(0, other === 4 || TOP === 4 ? 136 : 274)); // the SC-8850 has no second module
      if (!both || x[FX4] === 0x40) x.set(keep, FX4); // the insertion effect; a user effect goes by its type
      if (both && src[FX4] === 0x40) insertInto(x, FX4, { insert: c.effects?.insert }, r);
      if (TOP === 2) r.dropped.push('Insertion effect');
    });
    if (same) return same;
    const r = emptyReport(), gs = saved(c, GS_FAMILY, 'effects');
    if (gs?.length === 72) { // the reserve bytes have no use here
      for (let i = 0; i < 0x3a; i++) if (i < 24 || (i >= 0x2a && i !== 0x31)) d[S.A_tune.offset + i] = gs[i];
      r.mapped.push('Module A: master, reverb and chorus, every setting');
      r.dropped.push(`Voice reserve (the ${name} has none)`);
      return { data: d, report: r };
    }
    const fx = c.effects ?? {};
    const set = (k, v) => { const p = S[`A_${k}`]; if (num(v)) writeParam(d, p, clamp(Math.round(v * 127), p.min ?? 0, p.max ?? 127)); };
    const preset = (macro, first, rows, t) => { d[S[`A_${macro}`].offset] = t; rows[t].forEach((v, i) => { d[S[`A_${first}`].offset + i] = v; }); };
    if (fx.reverb) {
      const n = String(fx.reverb.type ?? ''), t = Math.max(0, REVERBS.findIndex((x) => (/room/i.test(n) ? /room/i : /plate/i.test(n) ? /plate/i : /hall/i).test(x)));
      preset('revMacro', 'revChar', REVERB_PRESETS, t);
      set('revLevel', fx.reverb.level); set('revTime', fx.reverb.time);
      r.approximated.push(`${n || 'Reverb'} → ${REVERBS[t]}`);
    }
    const mod = fx.chorus ?? fx.modulation;
    if (mod) {
      const t = /flang/i.test(String(mod.type ?? '')) ? 5 : 2;
      preset('choMacro', 'choLpf', CHORUS_PRESETS, t);
      set('choLevel', mod.level); set('choRate', mod.rate); set('choDepth', mod.depth); set('choFb', mod.feedback);
      r.approximated.push(`${mod.type || 'Chorus'} → ${CHORUSES[t]}`);
      if (fx.chorus && fx.modulation) r.dropped.push('Modulation (the chorus takes its place)');
    }
    if (fx.delay) {
      const t = /pan|ping/i.test(String(fx.delay.type ?? '')) ? 4 : 0;
      preset('dlyMacro', 'dlyLpf', DELAY_PRESETS, t);
      set('dlyLevel', fx.delay.level);
      if (num(fx.delay.ms)) { const best = DELAY_MS.reduce((a, x, i) => (Math.abs(x - fx.delay.ms) < Math.abs(DELAY_MS[a] - fx.delay.ms) ? i : a), 0); d[S.A_dlyTime.offset] = best + 1; if (fx.delay.ms > 1000) r.approximated.push(`Delay ${Math.round(fx.delay.ms)} ms → 1 s (the longest)`); }
      if (num(fx.delay.feedback)) d[S.A_dlyFb.offset] = clamp(Math.round(64 + fx.delay.feedback * 63), 0, 127);
      r.approximated.push(`${fx.delay.type || 'Delay'} → ${DELAYS[t]}`);
    }
    const inserted = fxs ? insertInto(d, FX_AT, fx, r, ['reverb', 'chorus', 'modulation', 'delay']) : null;
    for (const k of Object.keys(fx)) if (!['reverb', 'chorus', 'modulation', 'delay', inserted].includes(k)) r.dropped.push(`Effect: ${k}`);
    return { data: d, report: tidy(r) };
  }

  // ---------------------------------------------------------------- SC-88Pro: insertion and user effects, user patches
  const LIKE = [[/over ?drive|tube/i, 'Overdrive'], [/dist|fuzz|amp/i, 'Distortion'], [/phas/i, 'Phaser'], [/wah/i, 'Auto Wah'], [/rotary|leslie/i, 'Rotary'], [/flang/i, 'StereoFlanger'], [/trem/i, 'Tremolo'], [/pan/i, 'Auto Pan'], [/limit/i, 'Limiter'], [/comp/i, 'Compressor'], [/enhanc|excit/i, 'Enhancer'], [/pitch|harmon/i, '2PitchShifter'], [/lo-?fi|bit/i, 'Lo-Fi 1'], [/eq/i, 'Stereo-EQ'], [/gate/i, 'Gate Reverb'], [/chorus|ensemble/i, 'Stereo Chorus'], [/delay|echo/i, 'Stereo Delay'], [/rev|hall|room|plate/i, 'Reverb']];
  /** The effect of a common sound that fits an insertion effect best, with that type's starting values; returns its key. */
  function insertInto(d, at, fx, r, not = []) {
    for (const [k, e] of Object.entries(fx).sort(([a]) => (a === 'insert' ? -1 : 0))) {
      if (not.includes(k) || !e) continue;
      const want = `${e.type ?? ''} ${k}`, hit = fxs.EFFECTS.find((x) => norm(x.name) === norm(e.type)) ?? fxs.EFFECTS.find((x) => x.name === LIKE.find(([re]) => re.test(want))?.[1]);
      if (!hit) continue;
      [d[at], d[at + 1]] = hit.type;
      fxs.typeChosen(d, at, hit.type[0] * 256 + hit.type[1]);
      if (norm(hit.name) === norm(e.type)) r.mapped.push(`Effect ${hit.name}`); else r.approximated.push(`${e.type || k} → ${hit.name}`);
      return k;
    }
    return null;
  }
  const effectToCommon = (d) => ({ model: COMMON_MODEL, kind: 'effect', effects: { insert: { type: fxs.effectOf(fxs.typeAt(d, 0)).name } }, extra: exact('userEffect', d) });
  function effectFromCommon(c, base) {
    const d = Uint8Array.from(base), same = own(c, 'userEffect', d, 'user effect');
    if (same) return same;
    const r = emptyReport(), key = insertInto(d, 0, c.effects ?? {}, r);
    if (!key) r.approximated.push('Effect left as it was (none like it)');
    for (const k of Object.keys(c.effects ?? {})) if (k !== key) r.dropped.push(`Effect: ${k}`);
    return { data: d.subarray(0, FX), report: tidy(r) };
  }
  // the two parts of a patch as parts A01 and A02
  const partAt = (q) => PATCH_PART + q * PATCH_PART_SIZE;
  const partsOf = (d) => { const x = defaults('gsParts')(); for (const q of [0, 1]) { x.set(d.subarray(partAt(q), partAt(q) + GS_PART), P(0, q + 1)); x.set(d.subarray(partAt(q) + GS_PART, partAt(q) + PATCH_PART_SIZE), X(0, q + 1)); } return x; };
  const patchToCommon = (d) => ({ ...partsToCommon(partsOf(d)), parts: partsToCommon(partsOf(d)).parts.slice(0, 2), extra: exact('userPatch', d) });
  function patchFromCommon(c, base) {
    const d = Uint8Array.from(base), same = own(c, 'userPatch', d, 'user patch');
    if (same) return same;
    const all = (c.parts || []).filter(Boolean), two = all.filter((p) => !p.rhythm).slice(0, 2);
    const { data: x, report } = partsFromCommon({ ...c, parts: two, extra: undefined }, partsOf(d));
    for (const q of [0, 1]) { d.set(x.subarray(P(0, q + 1), P(0, q + 1) + GS_PART), partAt(q)); d.set(x.subarray(X(0, q + 1), X(0, q + 1) + 32), partAt(q) + GS_PART); }
    if (all.length > two.length) report.dropped.push(`${all.length - two.length} parts (a patch has two, without drums)`);
    return { data: d, report: tidy(report) };
  }

  return { effectToCommon, effectFromCommon, patchToCommon, patchFromCommon, partsToCommon, partsFromCommon, drumsToCommon, drumsFromCommon, kitsToCommon, kitsFromCommon, toneToCommon, toneFromCommon, effectsToCommon, effectsFromCommon };
}
