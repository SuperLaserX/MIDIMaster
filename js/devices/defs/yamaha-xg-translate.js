// Head Library translators for the XG units (intdocs/HEAD_LIBRARY.md): the parts as a multi-part performance; a drum setup as
// rhythm notes; the reverb, chorus and variation as effects. The same family keeps every byte.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { clamp, tidy, hashBytes } from './translate-helpers.js';

const num = (v) => typeof v === 'number' && !Number.isNaN(v);

/** X: the unit's tables (xgCore) with the core's constants; family: its id in extra; name: as the reports call it;
 *  relatives: families whose bytes have the same layout; voiceFor(common part): optional, { msb, lsb, pgm } of the unit's own voice for it,
 *  or null; fixedChannels: true where part n is always on channel n: a part goes to the part of its channel, if that is free. */
export function xgTranslator({ X, family: FAMILY, name, relatives = [], voiceFor = null, fixedChannels = false }) {
  const same = (c) => c.extra?.family === FAMILY || relatives.includes(c.extra?.family);

  /** The parts and their voices. */
  function partsToCommon(d) {
    const parts = Array.from({ length: X.PARTS }, (_, p) => {
      const g = (a) => d[p * X.PART_SIZE + a];
      return {
        label: X.partLabel(p), on: g(4) < 64, channel: g(4) < 64 ? g(4) & 15 : null,
        name: X.voiceName(g(1), g(2), g(3)), program: { bank: g(1) * 128 + g(2), number: g(3) },
        level: g(0x0b) / 127, pan: g(0x0e) === 0 ? null : (g(0x0e) - 64) / 63, transpose: g(8) - 64, fine: 0,
        low: g(0x0f), high: g(0x10), rhythm: g(7) > 0,
        sends: { chorus: g(0x12) / 127, reverb: g(0x13) / 127 },
        modify: { cutoff: (g(0x18) - 64) / 63, resonance: (g(0x19) - 64) / 63, attack: (g(0x1a) - 64) / 63, decay: (g(0x1b) - 64) / 63, release: (g(0x1c) - 64) / 63 },
      };
    });
    return { model: COMMON_MODEL, kind: 'performance', keyMode: 'multi', parts, extra: { family: FAMILY, model: FAMILY, parts: toBase64(d), match: hashBytes(d) } };
  }

  function partsFromCommon(c, base) {
    const d = Uint8Array.from(base);
    const r = emptyReport();
    if (same(c) && c.extra.parts) {
      const src = fromBase64(c.extra.parts);
      // XG parts, 16, 32 or 64 of them, and the A/D parts behind them
      const split = (len) => { const n = len / X.PART_SIZE, ad = n % 16; return [n - ad, ad]; };
      const [from, fromAd] = split(src.length), [to, toAd] = split(d.length), n = Math.min(from, to), size = X.PART_SIZE;
      d.set(src.subarray(0, n * size));
      if (toAd && fromAd) d.set(src.subarray(from * size, (from + Math.min(fromAd, toAd)) * size), to * size);
      if (from > to) { for (let p = 0; p < n; p++) if (d[p * size + 4] >= to) d[p * size + 4] = 127; r.dropped.push(`Parts ${to + 1}-${from} (${to} parts at most)`); }
      r.mapped.push(`all ${(n + Math.min(fromAd, toAd)) * size} part bytes (same family)`);
      return { data: d, report: r };
    }
    const parts = (c.parts || []).filter(Boolean);
    const place = [];
    // a rhythm part goes to part 10, the first others to the free parts in order
    const rhythm = fixedChannels ? null : parts.find((p) => p.rhythm);
    if (rhythm) place.push([9, rhythm]);
    if (fixedChannels) for (const p of parts) if (num(p.channel) && p.channel < X.PARTS && !place.some(([i]) => i === p.channel)) place.push([p.channel, p]);
    const free = Array.from({ length: X.PARTS }, (_, i) => i).filter((i) => !place.some(([k]) => k === i));
    parts.filter((p) => !place.some(([, x]) => x === p)).forEach((p, i) => { if (free[i] === undefined) r.dropped.push(`Part ${parts.indexOf(p) + 1} (${X.PARTS} parts at most)`); else place.push([free[i], p]); });
    let unnamed = 0;
    for (const [i, p] of place) {
      const o = i * X.PART_SIZE, name = X.partLabel(i);
      const v = voiceFor?.(p);
      if (v) { d.set([v.msb, v.lsb, v.pgm], o + 1); d[o + 7] = X.isKitBank(v.msb) ? 1 : 0; r.mapped.push(`${name} voice`); } else unnamed++;
      const set = (a, v, lo = 0, hi = 127, what = null) => { if (!num(v)) return; d[o + a] = clamp(v, lo, hi); if (what) r.mapped.push(`${name} ${what}`); };
      if (num(p.channel)) set(4, p.channel & 15, 0, 15, 'channel');
      if (p.on === false) set(4, 127, 0, 127, 'off');
      if (num(p.level)) set(0x0b, p.level * 127, 0, 127, 'level');
      if (num(p.pan)) set(0x0e, 64 + p.pan * 63, 1, 127);
      if (num(p.transpose)) { set(8, 64 + p.transpose, 0x28, 0x58, 'note shift'); if (Math.abs(p.transpose) > 24) r.approximated.push(`${name} transpose ${p.transpose} → ±24 (the note shift's range)`); }
      set(0x0f, p.low, 0, 127, 'note limits');
      set(0x10, p.high);
      if (num(p.sends?.chorus)) set(0x12, p.sends.chorus * 127);
      if (num(p.sends?.reverb)) set(0x13, p.sends.reverb * 127);
      for (const [k, a] of [['cutoff', 0x18], ['resonance', 0x19], ['attack', 0x1a], ['decay', 0x1b], ['release', 0x1c]]) if (num(p.modify?.[k])) set(a, 64 + p.modify[k] * 63);
    }
    if (unnamed) r.approximated.push(`Part voices left as they were (another model's program numbers do not apply to the ${name})`);
    if (c.arpeggio?.on) r.dropped.push(`Arpeggio (the ${name} has none)`);
    return { data: d, report: tidy(r) };
  }

  /** Drum setup 1 as rhythm notes (both setups travel in extra). */
  function drumsToCommon(d, s = 0) {
    const notes = Array.from({ length: X.NOTES }, (_, i) => X.NOTE_LOW + i).filter((n) => d[X.drumAt(s, n, 10)]).map((n) => {
      const g = (k) => d[X.drumAt(s, n, k)];
      return { note: n, coarse: g(0) - 64, level: g(2) / 127, pan: g(4) === 0 ? null : (g(4) - 64) / 63, muteGroup: g(3), sends: { reverb: g(5) / 127, chorus: g(6) / 127 }, noteOff: !!g(9) };
    });
    return { model: COMMON_MODEL, kind: 'rhythm', notes, extra: { family: FAMILY, model: FAMILY, drums: toBase64(d), map: s, match: hashBytes(d) } };
  }

  function drumsFromCommon(c, base, s = 0) {
    const d = Uint8Array.from(base);
    const r = emptyReport();
    if (same(c) && c.extra.drums) {
      const src = fromBase64(c.extra.drums);
      d.set(src.subarray(0, d.length));
      r.mapped.push(`all ${Math.min(src.length, d.length)} drum setup bytes (same family)`);
      return { data: d, report: r };
    }
    const all = (c.notes || []).filter((x) => x && num(x.note));
    const fit = all.filter((x) => x.note >= X.NOTE_LOW && x.note <= X.NOTE_HIGH);
    for (const x of fit) {
      const set = (k, v, lo = 0) => { if (num(v)) d[X.drumAt(s, x.note, k)] = clamp(v, lo, 127); };
      set(10, 1);
      if (num(x.coarse)) set(0, 64 + x.coarse);
      if (num(x.level)) set(2, x.level * 127);
      set(3, x.muteGroup);
      if (num(x.pan)) set(4, 64 + x.pan * 63, 1);
      if (num(x.sends?.reverb)) set(5, x.sends.reverb * 127);
      if (num(x.sends?.chorus)) set(6, x.sends.chorus * 127);
      if (typeof x.noteOff === 'boolean') set(9, x.noteOff ? 1 : 0);
    }
    r.mapped.push(`${fit.length} drum notes: pitch, level, pan, group, sends`);
    if (all.length > fit.length) r.dropped.push(`${all.length - fit.length} notes outside 13-91 (the drum setup's range)`);
    if (all.some((x) => x.wave || x.filter)) r.dropped.push(`Drum sounds, filters and envelopes (the ${name} plays the kit's own sounds)`);
    return { data: d, report: tidy(r) };
  }

  // ------------------------------------------------------------------ effects
  const REVERB_MSB = new Set([1, 2, 3, 4, 0x10, 0x11, 0x13]);
  const VARIATION_KIND = { 5: 'delay', 6: 'delay', 7: 'delay', 8: 'delay' };
  /** The value of an effect type's own parameter by name, raw. */
  const slot = (kind, i) => X.PARAMS.effects.find((p) => p.key === `${kind}P${i + 1}`);
  const named = (kind, t, name) => { for (let i = 0; i < 16; i++) { const p = X.fxParam(kind, t, i); if (p && name.test(p.label)) return { i, ...p }; } return null; };
  const seconds = (p, v) => parseFloat(p.format(v));

  function reverbOf(kind, t, d, level) {
    const p = named(kind, t, /^reverb ?time$/i);
    const v = readParam(d, slot(kind, p.i));
    return { type: t[2], level, time: (v - p.min) / (p.max - p.min), seconds: seconds(p, v) };
  }
  function modulationOf(kind, t, d, level) {
    const out = { type: t[2], level };
    const rate = named(kind, t, /^LFO Freq/), depth = named(kind, t, /^LFO (PM )?(Dpt|Depth)/);
    if (rate) out.rate = readParam(d, slot(kind, rate.i)) / 127;
    if (depth) out.depth = readParam(d, slot(kind, depth.i)) / 127;
    return out;
  }

  /** The three effects (exact bytes in extra). The variation is a delay, a second reverb or a modulation by its type. */
  function effectsToCommon(d) {
    const effects = {};
    const [rev, cho, vari] = ['reverb', 'chorus', 'variation'].map((k) => X.typeOf(k, d));
    if (rev && rev[0]) effects.reverb = reverbOf('reverb', rev, d, d[0x0c] / 127);
    if (cho && cho[0]) effects.chorus = modulationOf('chorus', cho, d, d[0x2c] / 127);
    if (vari && vari[0]) {
      const level = d[0x5a] ? d[0x56] / 127 : 1; // Insertion mode: the whole part goes through it
      if (VARIATION_KIND[vari[0]] === 'delay') {
        const ms = readParam(d, slot('variation', 0)) / 10;
        const fb = named('variation', vari, /^(FB Level|Lch FBLevl)$/);
        effects.delay = { type: vari[2], level, ms, time: Math.min(1, ms / 715), feedback: fb ? Math.abs(readParam(d, slot('variation', fb.i)) - 64) / 63 : 0 };
      } else if (REVERB_MSB.has(vari[0])) { if (!effects.reverb) effects.reverb = reverbOf('variation', vari, d, level); } else effects.modulation = modulationOf('variation', vari, d, level);
    }
    return { model: COMMON_MODEL, kind: 'effect', effects, extra: { family: FAMILY, model: FAMILY, effects: toBase64(d), match: hashBytes(d) } };
  }

  // by name, or by number where a unit writes the names in its own way (the MU15: "Hall1")
  const TYPE_NUMBERS = { 'HALL 1': [1, 0], 'ROOM 1': [2, 0], 'STAGE 1': [3, 0], PLATE: [4, 0], 'CHORUS 1': [0x41, 0], 'CELESTE 1': [0x42, 0], 'FLANGER 1': [0x43, 0], 'DELAY L,R': [6, 0] };
  const typeNamed = (kind, name) => X.EFFECT_TYPES[kind].find((t) => t[2] === name) ?? X.EFFECT_TYPES[kind].find((t) => t[0] === TYPE_NUMBERS[name][0] && t[1] === TYPE_NUMBERS[name][1]);
  function effectsFromCommon(c, base) {
    const d = Uint8Array.from(base);
    const r = emptyReport();
    if (same(c) && c.extra.effects) {
      const src = fromBase64(c.extra.effects);
      d.set(src.subarray(0, d.length));
      r.mapped.push(`all ${Math.min(src.length, d.length)} effect bytes (same family)`);
      return { data: d, report: r };
    }
    const fx = c.effects ?? {};
    const choose = (kind, name) => { const t = typeNamed(kind, name); writeParam(d, X.PARAMS.effects.find((p) => p.key === `${kind}Type`), t[0] * 128 + t[1]); X.loadType(kind, t, d); return t; };
    const put = (kind, p, v) => { if (p && num(v)) writeParam(d, slot(kind, p.i), clamp(v, p.min, p.max)); };
    if (fx.reverb) {
      const n = String(fx.reverb.type ?? '');
      const t = choose('reverb', /room/i.test(n) ? 'ROOM 1' : /plate/i.test(n) ? 'PLATE' : /stage/i.test(n) ? 'STAGE 1' : 'HALL 1');
      const p = named('reverb', t, /^reverb ?time$/i);
      if (num(fx.reverb.seconds)) {
        let best = p.min;
        for (let v = p.min; v <= p.max; v++) if (Math.abs(seconds(p, v) - fx.reverb.seconds) < Math.abs(seconds(p, best) - fx.reverb.seconds)) best = v;
        put('reverb', p, best);
      } else if (num(fx.reverb.time)) put('reverb', p, p.min + fx.reverb.time * (p.max - p.min));
      if (num(fx.reverb.level)) d[0x0c] = clamp(fx.reverb.level * 127, 0, 127);
      r.approximated.push(`Reverb ${n || 'type'} → ${t[2]}`);
    }
    const mod = fx.chorus ?? fx.modulation;
    if (mod) {
      const n = String(mod.type ?? '');
      const t = choose('chorus', /flang/i.test(n) ? 'FLANGER 1' : /celeste/i.test(n) ? 'CELESTE 1' : 'CHORUS 1');
      if (num(mod.rate)) put('chorus', named('chorus', t, /^LFO Freq/), mod.rate * 127);
      if (num(mod.depth)) put('chorus', named('chorus', t, /^LFO (PM )?(Dpt|Depth)/), mod.depth * 127);
      if (num(mod.level)) d[0x2c] = clamp(mod.level * 127, 0, 127);
      r.approximated.push(`${n || 'Chorus'} → ${t[2]}`);
      if (fx.chorus && fx.modulation) r.dropped.push(`Modulation (the ${name} took the chorus)`);
    }
    if (fx.delay) {
      const t = choose('variation', 'DELAY L,R');
      const ms = num(fx.delay.ms) ? fx.delay.ms : num(fx.delay.time) ? fx.delay.time * 715 : null;
      if (ms !== null) for (const i of [0, 1, 2, 3]) put('variation', { i, ...X.fxParam('variation', t, i) }, ms * 10);
      if (num(fx.delay.feedback)) put('variation', named('variation', t, /^FB Level$/), 64 + fx.delay.feedback * 63);
      if (num(fx.delay.level)) d[0x56] = clamp(fx.delay.level * 127, 0, 127);
      d[0x5a] = 1; // System: every part can send to it
      r.approximated.push(`${fx.delay.type || 'Delay'} → ${t[2]} in the variation effect`);
    }
    for (const k of Object.keys(fx)) if (!['reverb', 'chorus', 'modulation', 'delay'].includes(k)) r.dropped.push(`Effect: ${k}`);
    return { data: d, report: tidy(r) };
  }

  return { partsToCommon, partsFromCommon, drumsToCommon, drumsFromCommon, effectsToCommon, effectsFromCommon };
}
