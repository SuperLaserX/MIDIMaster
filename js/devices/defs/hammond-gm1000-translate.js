// Hammond GM-1000: Head Library translators (intdocs/HEAD_LIBRARY.md). The 16 parts as a multi-part performance, a drum map
// as rhythm notes, reverb and chorus as effects.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, tidy, hashBytes } from './translate-helpers.js';
import * as M from './hammond-gm1000-memory.js';
import { TONES, KITS } from './hammond-gm1000-data.js';

const { F, S, at, upTo } = M, num = (v) => typeof v === 'number' && !Number.isNaN(v), norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '');
const FAMILY = 'hammond-gm1000';
export const REVERBS = ['ROOM1', 'ROOM2', 'ROOM3', 'HALL1', 'HALL2', 'PLATE', 'DELAY', 'CHURCH'];
export const CHORUSES = ['CHORUS1', 'CHORUS2', 'LESLIE S', 'LESLIE F', 'ECHO', 'FLANGER', 'DELAY1', 'DELAY2'];
const MODIFY = [['cutoff', 2], ['resonance', 3], ['attack', 4], ['decay', 5], ['release', 6]];
const exact = (key, d) => ({ family: FAMILY, model: FAMILY, [key]: toBase64(d), match: hashBytes(d) });
const kept = (c, key, d) => {
  if (c?.extra?.family !== FAMILY || !c.extra[key]) return null;
  const src = fromBase64(c.extra[key]);
  return src.length === d.length ? { data: Uint8Array.from(src), report: { ...emptyReport(), mapped: ['everything (same model)'] } } : null;
};
const BY_NAME = new Map();
TONES.flatMap((l, pc) => l.map(([bank, n]) => [bank, pc, n])).sort((a, b) => a[0] - b[0]).forEach(([bank, pc, n]) => { if (!BY_NAME.has(norm(n))) BY_NAME.set(norm(n), [bank, pc]); });
const pan = (v) => (clamp(v, 1, 127) - 64) / 63, share = (v) => clamp(v * 127, 0, 127);

export function partsToCommon(d) {
  const parts = upTo(16).map((i) => {
    const g = (f) => d[at(i, f)], rhythm = g(F.type) > 0;
    return {
      label: `Part ${i + 1}`, on: true, channel: g(F.channel), rhythm, name: rhythm ? M.kitName(g(F.tone)) : M.toneName(g(F.bank), g(F.tone)), program: { bank: g(F.bank), number: g(F.tone) },
      level: g(F.volume) / 127, pan: pan(g(F.pan)), transpose: g(F.keyShift) - 64, fine: 0, sends: { reverb: g(F.reverb) / 127, chorus: g(F.chorus) / 127 },
      modify: Object.fromEntries(MODIFY.map(([k, n]) => [k, (g(F.sound + n) - 64) / 64])),
    };
  });
  return { model: COMMON_MODEL, kind: 'performance', keyMode: 'multi', parts, extra: exact('parts', d) };
}
export function partsFromCommon(c, base) {
  const d = Uint8Array.from(base), own = kept(c, 'parts', d);
  if (own) return own;
  const r = emptyReport(), parts = (c.parts || []).filter(Boolean), drums = parts.find((p) => p.rhythm);
  const free = upTo(16).filter((i) => !drums || i !== 9), place = drums ? [[9, drums]] : []; // the drums go to part 10
  parts.filter((p) => p !== drums).forEach((p, k) => { if (free[k] === undefined) r.dropped.push(`Part ${parts.indexOf(p) + 1} (16 parts at most)`); else place.push([free[k], p]); });
  let left = 0, zones = false, off = 0;
  for (const [i, p] of place) {
    const put = (f, v, what) => { if (num(v)) { d[at(i, f)] = v; if (what) r.mapped.push(`Part ${i + 1} ${what}`); } };
    const type = p === drums ? 1 : 0;
    if ((d[at(i, F.type)] > 0) !== !!type) { d[at(i, F.type)] = type; d[at(i, F.bank)] = 0; d[at(i, F.tone)] = 0; }
    const kit = type && KITS.find(([, n]) => norm(n) === norm(p.name)), tone = !type && BY_NAME.get(norm(p.name));
    if (kit) put(F.tone, kit[0], `kit ${p.name}`); else if (tone) { d[at(i, F.bank)] = tone[0]; put(F.tone, tone[1], `sound ${p.name}`); } else left++;
    if (num(p.channel)) put(F.channel, p.channel & 15, 'channel');
    if (num(p.level)) put(F.volume, p.on === false ? 0 : share(p.level), 'volume');
    if (p.on === false) { d[at(i, F.volume)] = 0; off++; }
    if (num(p.pan)) put(F.pan, clamp(64 + p.pan * 63, 1, 127), 'pan');
    if (num(p.transpose)) { put(F.keyShift, 64 + clamp(p.transpose, -24, 24), 'key shift'); if (Math.abs(p.transpose) > 24) r.approximated.push(`Part ${i + 1} transpose ${p.transpose}: held at 24`); }
    if (num(p.sends?.reverb)) put(F.reverb, share(p.sends.reverb), 'reverb');
    if (num(p.sends?.chorus)) put(F.chorus, share(p.sends.chorus), 'chorus');
    for (const [k, n] of MODIFY) if (num(p.modify?.[k])) put(F.sound + n, clamp(64 + p.modify[k] * 64, 1, 127), k);
    if ((num(p.low) && p.low > 0) || (num(p.high) && p.high < 127)) zones = true;
  }
  // one kit a map
  const kit = drums ? d[at(9, F.tone)] : null;
  if (kit !== null) upTo(16).forEach((i) => { if (d[at(i, F.type)] === 1) d[at(i, F.tone)] = kit; });
  if (left) r.approximated.push(`${left} part ${left === 1 ? 'sound' : 'sounds'} left as ${left === 1 ? 'it was' : 'they were'} (no GM-1000 sound of that name)`);
  if (off) r.approximated.push('Parts that are off: volume 0 (the GM-1000 has no part off)');
  if (zones) r.dropped.push('Key ranges (the GM-1000 has none)');
  if (c.arpeggio?.on) r.dropped.push('Arpeggio (the GM-1000 has none)');
  return { data: d, report: tidy(r) };
}

const T = { pitch: 0, level: 1, pan: 2, reverb: 3, chorus: 4 };
export function drumsToCommon(d) {
  const notes = [], v = (t, k) => { const x = d[M.drumAt(0, t, k)]; return x === M.KIT ? null : x; };
  for (let k = M.KEYS[0]; k <= M.KEYS[1]; k++) {
    if (upTo(5).every((t) => v(t, k) === null)) continue;
    const n = { note: k }, sends = {};
    if (v(T.pitch, k) !== null) n.coarse = v(T.pitch, k) - 60;
    if (v(T.level, k) !== null) n.level = v(T.level, k) / 127;
    if (v(T.pan, k) !== null) n.pan = pan(v(T.pan, k));
    if (v(T.reverb, k) !== null) sends.reverb = v(T.reverb, k) / 127;
    if (v(T.chorus, k) !== null) sends.chorus = v(T.chorus, k) / 127;
    notes.push(Object.keys(sends).length ? { ...n, sends } : n);
  }
  return { model: COMMON_MODEL, kind: 'rhythm', notes, extra: exact('drums', d) };
}
export function drumsFromCommon(c, base) {
  const d = Uint8Array.from(base), own = kept(c, 'drums', d);
  if (own) return own;
  const r = emptyReport(), all = (c.notes || []).filter((x) => x && num(x.note)), notes = all.filter((x) => x.note >= M.KEYS[0] && x.note <= M.KEYS[1]);
  for (const x of notes) {
    const put = (t, v) => { if (num(v)) d[M.drumAt(0, t, x.note)] = clamp(v, 0, 127); };
    if (num(x.coarse)) put(T.pitch, 60 + x.coarse);
    if (num(x.level)) put(T.level, x.level * 127);
    if (num(x.pan)) put(T.pan, clamp(64 + x.pan * 63, 1, 127));
    if (num(x.sends?.reverb)) put(T.reverb, x.sends.reverb * 127);
    if (num(x.sends?.chorus)) put(T.chorus, x.sends.chorus * 127);
  }
  r.mapped.push(`${notes.length} drum keys on map 1: pitch, level, pan, sends`);
  if (all.length > notes.length) r.dropped.push(`${all.length - notes.length} keys outside ${M.KEYS.join('-')}`);
  if (notes.some((x) => x.wave || x.filter || x.muteGroup)) r.dropped.push('Drum sounds, filters and choke groups (the kit\'s own play)');
  return { data: d, report: tidy(r) };
}

export function effectsToCommon(d) {
  const rev = REVERBS[d[S.reverb]], cho = CHORUSES[d[S.chorus]], effects = {}, level = d[S.reverbLevel] / 127, time = d[S.reverbTime] / 127;
  effects[rev === 'DELAY' ? 'delay' : 'reverb'] = { type: rev, level, time };
  effects.chorus = { type: cho, level: d[S.chorusLevel] / 127, ...(d[S.chorus] < 4 ? { rate: d[S.chorusRate] / 37 } : {}) };
  return { model: COMMON_MODEL, kind: 'effect', effects, extra: exact('system', d) };
}
export function effectsFromCommon(c, base) {
  const d = Uint8Array.from(base), own = kept(c, 'system', d);
  if (own) return own;
  const r = emptyReport(), fx = c.effects ?? {}, rev = fx.reverb ?? fx.delay, mod = fx.chorus ?? fx.modulation;
  if (rev) {
    const n = String(rev.type ?? ''), t = REVERBS.includes(n) ? REVERBS.indexOf(n) : !fx.reverb ? 6 : /plate/i.test(n) ? 5 : /church|cathedral/i.test(n) ? 7 : /room/i.test(n) ? 1 : 4;
    d[S.reverb] = d[S.character] = t; [d[S.lpf], d[S.reverbTime]] = M.REVERB_SETS[t];
    if (num(rev.level)) d[S.reverbLevel] = share(rev.level);
    if (num(rev.time)) d[S.reverbTime] = share(rev.time);
    (REVERBS.includes(n) ? r.mapped : r.approximated).push(`${n || (fx.reverb ? 'Reverb' : 'Delay')} as ${REVERBS[t]}`);
    if (fx.reverb && fx.delay) r.dropped.push('Delay (the reverb takes its place)');
  }
  if (mod) {
    const n = String(mod.type ?? ''), t = CHORUSES.includes(n) ? CHORUSES.indexOf(n) : /flang/i.test(n) ? 5 : /rotary|leslie/i.test(n) ? 2 : 1;
    d[S.chorus] = t; if (t < 4) d[S.chorusRate] = M.CHORUS_RATES[t];
    if (num(mod.level)) d[S.chorusLevel] = share(mod.level);
    if (num(mod.rate) && t < 4) d[S.chorusRate] = clamp(mod.rate * 37, 0, 37);
    (CHORUSES.includes(n) ? r.mapped : r.approximated).push(`${n || 'Chorus'} as ${CHORUSES[t]}`);
    if (fx.chorus && fx.modulation) r.dropped.push('Modulation (the chorus takes its place)');
  }
  for (const k of Object.keys(fx)) if (!['reverb', 'chorus', 'modulation', 'delay'].includes(k)) r.dropped.push(`Effect: ${k}`);
  return { data: d, report: tidy(r) };
}
