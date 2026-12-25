// Yamaha RS7000: Head Library translators (intdocs/HEAD_LIBRARY.md): the 16 parts as a multi-part performance, the three effects as effects.
// Its own bytes travel along. Voices and kits of other units are found by their names; part n is always on channel n.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, tidy, hashBytes } from './translate-helpers.js';
import * as X from './yamaha-rs7000-tg.js';

const FAMILY = 'yamaha-rs7000', NAME = 'RS7000', SIZE = X.PART_SIZE;
const num = (v) => typeof v === 'number' && !Number.isNaN(v), norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '');
const BY_NAME = new Map();
for (const [bank] of X.BANK_OPTIONS) {
  const msb = bank >> 7, lsb = bank & 127;
  if (!X.isSampleBank(msb)) for (const [pgm, label] of X.voiceOptions(msb, lsb)) { const key = `${X.isKitBank(msb) ? 'kit' : 'voice'} ${norm(label.slice(4))}`; if (!BY_NAME.has(key)) BY_NAME.set(key, { msb, lsb, pgm }); }
}
const voiceFor = (p) => BY_NAME.get(`${p.rhythm ? 'kit' : 'voice'} ${norm(p.name)}`) ?? (p.rhythm ? { msb: 126, lsb: 0, pgm: 0 } : null);
const at = (part, key) => X.PARAMS.parts.find((q) => q.key === `p${part}_${key}`);
/** Settings that count from 40h: [name in the model, place]. */
const MODIFY = [['cutoff', 0x49], ['resonance', 0x4a], ['attack', 0x3b], ['decay', 0x3c], ['release', 0x3e]];
const same = (c, what) => c.extra?.family === FAMILY && c.extra[what];
const keep = (c, what, d) => { const src = fromBase64(c.extra[what]); d.set(src.subarray(0, d.length)); return { data: d, report: { ...emptyReport(), mapped: [`all ${d.length} bytes (same family)`] } }; };

export function partsToCommon(d) {
  const parts = Array.from({ length: X.PARTS }, (_, p) => {
    const g = (a) => d[p * SIZE + a];
    return {
      label: X.partLabel(p), on: true, channel: p, name: X.voiceName(g(0), g(1), g(2)), program: { bank: g(0) * 128 + g(1), number: g(2) }, level: g(3) / 127, pan: (g(4) - 64) / 63, transpose: g(0x35) - 64, fine: ((g(0x36) << 8) + g(0x37) - 128) / 10,
      low: 0, high: 127, rhythm: X.isKitBank(g(0)), sends: { chorus: g(0x11) / 127, reverb: g(0x12) / 127 }, modify: Object.fromEntries(MODIFY.map(([k, a]) => [k, (g(a) - 64) / 63])),
    };
  });
  return { model: COMMON_MODEL, kind: 'performance', keyMode: 'multi', parts, extra: { family: FAMILY, model: FAMILY, parts: toBase64(d), match: hashBytes(d) } };
}
export function partsFromCommon(c, base) {
  const d = Uint8Array.from(base), r = emptyReport();
  if (same(c, 'parts')) return keep(c, 'parts', d);
  const parts = (c.parts || []).filter(Boolean), place = new Map();
  for (const p of parts) if (num(p.channel) && p.channel < X.PARTS && !place.has(p.channel)) place.set(p.channel, p);
  for (const p of parts) {
    if ([...place.values()].includes(p)) continue;
    const i = Array.from({ length: X.PARTS }, (_, k) => k).find((k) => !place.has(k));
    if (i === undefined) { r.dropped.push(`Part ${parts.indexOf(p) + 1} (${X.PARTS} parts at most)`); continue; }
    place.set(i, p);
    if (num(p.channel)) r.approximated.push(`${X.partLabel(i)} plays on channel ${i + 1}, not ${p.channel + 1}`);
  }
  let unnamed = 0, limits = false;
  for (const [i, p] of place) {
    const o = i * SIZE, name = X.partLabel(i), v = voiceFor(p), set = (a, x, lo = 0, hi = 127, what = null) => { if (!num(x)) return; d[o + a] = clamp(x, lo, hi); if (what) r.mapped.push(`${name} ${what}`); };
    if (v) { at(i, 'bank').set(d, v.msb * 128 + v.lsb); at(i, 'voice').set(d, v.pgm); r.mapped.push(`${name} voice`); } else unnamed++;
    if (p.on === false) { set(3, 0); r.approximated.push(`${name} off: volume 0`); } else if (num(p.level)) set(3, p.level * 127, 0, 127, 'level');
    if (num(p.pan)) set(4, 64 + p.pan * 63, 1);
    if (num(p.transpose)) { set(0x35, 64 + p.transpose, 40, 88, 'pitch'); if (Math.abs(p.transpose) > 24) r.approximated.push(`${name} transpose ${p.transpose}: 24 semitones at most`); }
    if (num(p.fine)) { const x = clamp(128 + p.fine * 10, 0, 255); d[o + 0x36] = 0; d[o + 0x37] = x; }
    if (num(p.sends?.chorus)) set(0x11, p.sends.chorus * 127);
    if (num(p.sends?.reverb)) set(0x12, p.sends.reverb * 127);
    for (const [k, a] of MODIFY) if (num(p.modify?.[k])) set(a, 64 + p.modify[k] * 63);
    if ((num(p.low) && p.low > 0) || (num(p.high) && p.high < 127)) limits = true;
  }
  if (unnamed) r.approximated.push(`Part voices left as they were (another model's program numbers do not apply to the ${NAME})`);
  if (limits) r.dropped.push(`Note limits (the ${NAME} has none)`);
  if (c.arpeggio?.on) r.dropped.push('Arpeggio (set it in the song or style)');
  return { data: d, report: tidy(r) };
}

// ---- Effects ------------------------------------------------------------------------------------------------------
const MODULATION = /^(CHORUS|CELESTE|SYMPHONIC|ENSEMBLE|FLANGER|TMP-FLNG|PHASER|TMP-PHASE|V-FLANGER|D-FLANGER|D-PHASER)/, DELAY = /^(DELAY LR|DELAY LCR|ECHO|CROSS-DLY)/, REVERB = /^(HALL|ROOM|STAGE|PLATE)/;
/** A setting of an effect by the unit's name: { value, min, max, text, put(v) } or null. */
function setting(kind, d, name) {
  const x = X.FX[kind], t = X.typeOf(kind, d), row = t && x.kinds[t[2]].find((e) => name.test(e[2]));
  if (!row) return null;
  const p = X.PARAMS.effects.find((q) => q.key === `${kind}P${row[0] + 1}`), v = p.dynamic(d), a = p.offset;
  return { value: (d[a] << 8) | d[a + 1], min: v.min, max: v.max, text: (n) => (v.options ? v.options.find(([k]) => k === n)?.[1] ?? '' : v.format(n)), put: (n) => { const y = clamp(n, v.min, v.max); d[a] = y >> 8; d[a + 1] = y & 255; } };
}
const share = (s) => (s.value - s.min) / (s.max - s.min);
const nearest = (s, want) => { let best = s.min; for (let v = s.min; v <= s.max; v++) if (Math.abs(parseFloat(s.text(v)) - want) < Math.abs(parseFloat(s.text(best)) - want)) best = v; return best; };
export function effectsToCommon(d) {
  const effects = {};
  for (const kind of ['reverb', 'delay', 'variation']) {
    const t = X.typeOf(kind, d), type = t?.[0], level = d[X.FX[kind].tail[0][1]] / 127;
    if (!type || type === 'OFF') continue;
    if (REVERB.test(type) && !effects.reverb) { const s = setting(kind, d, /^REVERB TIME/); effects.reverb = { type, level, time: share(s), seconds: parseFloat(s.text(s.value)) }; } else if (DELAY.test(type) && !effects.delay) {
      const s = setting(kind, d, /^DELAY TIME/), f = setting(kind, d, /^FEEDBACK LEVEL/), ms = parseFloat(s.text(s.value));
      effects.delay = { type, level, ms, time: share(s), feedback: Math.abs(f.value - 64) / 63 };
    } else if (MODULATION.test(type)) {
      const k = effects.chorus || !/^(CHORUS|CELESTE|SYMPH|ENS)/.test(type) ? 'modulation' : 'chorus', s = setting(kind, d, /^LFO SPEED/), dep = setting(kind, d, /^LFO DEPTH/);
      if (!effects[k]) effects[k] = { type, level, ...(s ? { rate: share(s) } : {}), ...(dep ? { depth: share(dep) } : {}) };
    } else if (!effects.other) effects.other = { type, level };
  }
  return { model: COMMON_MODEL, kind: 'effect', effects, extra: { family: FAMILY, model: FAMILY, effects: toBase64(d), match: hashBytes(d) } };
}
export function effectsFromCommon(c, base) {
  const d = Uint8Array.from(base), r = emptyReport(), fx = c.effects ?? {};
  if (same(c, 'effects')) return keep(c, 'effects', d);
  const choose = (kind, name, e) => { X.loadType(kind, X.FX[kind].types.find((t) => t[0] === name)[1], d); if (num(e.level)) d[X.FX[kind].tail[0][1]] = clamp(e.level * 127, 0, 127); r.approximated.push(`${e.type || kind} becomes ${name}`); };
  const part = (kind, name, v) => { const s = setting(kind, d, name); if (s && num(v)) s.put(s.min + v * (s.max - s.min)); };
  if (fx.reverb) {
    const n = String(fx.reverb.type ?? '');
    choose('reverb', /room/i.test(n) ? 'ROOM 1' : /plate/i.test(n) ? 'PLATE' : /stage/i.test(n) ? 'STAGE 1' : 'HALL 1', fx.reverb);
    if (num(fx.reverb.seconds)) { const s = setting('reverb', d, /^REVERB TIME/); s.put(nearest(s, fx.reverb.seconds)); } else part('reverb', /^REVERB TIME/, fx.reverb.time);
  }
  const mod = fx.chorus ?? fx.modulation, n = String(mod?.type ?? '');
  if (mod) {
    choose('delay', /flang/i.test(n) ? 'FLANGER 1' : /phas/i.test(n) ? 'PHASER 1' : /celeste/i.test(n) ? 'CELESTE 1' : 'CHORUS 1', mod);
    part('delay', /^LFO SPEED/, mod.rate); part('delay', /^LFO DEPTH/, mod.depth);
    if (fx.chorus && fx.modulation) r.dropped.push(`Modulation (the ${NAME} took the chorus)`);
  }
  if (fx.delay) {
    const kind = mod ? 'variation' : 'delay';
    choose(kind, 'DELAY LR', fx.delay);
    for (const name of [/^DELAY TIME L/, /^DELAY TIME R/, /^FEEDBACK TIME L/, /^FEEDBACK TIME R/]) if (num(fx.delay.ms)) { const s = setting(kind, d, name); if (s) s.put(nearest(s, fx.delay.ms)); } else part(kind, name, fx.delay.time);
    const f = setting(kind, d, /^FEEDBACK LEVEL/);
    if (num(fx.delay.feedback)) f.put(64 + fx.delay.feedback * 63);
  }
  for (const k of Object.keys(fx)) if (!['reverb', 'chorus', 'modulation', 'delay'].includes(k)) r.dropped.push(`Effect: ${k}`);
  return { data: d, report: tidy(r) };
}
