// Boss DR-880 kits, total sound controls and guitar effects <-> the shared model (core/mainlib/common.js).
// A kit is its 60 instruments as rhythm notes 35-97 (instrument, level, pan, reverb send, pitch, mute group); its bass
// tone and insert effects, and everything else, travel in `extra` (family boss-dr880), so another DR-880 gets every
// byte. The two effect objects read as effects (reverb, delay, modulation, amp).
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, effectKind, hashBytes, nearestName, tidy } from './translate-helpers.js';
import * as D from './boss-dr880-data.js';
import * as S from './boss-dr880-model.js';

const FAMILY = 'boss-dr880';
const exact = (what, d) => ({ family: FAMILY, model: FAMILY, what, data: toBase64(d), match: hashBytes(d) });
const own = (c, what, size) => { if (c?.extra?.family !== FAMILY || c.extra.what !== what) return null; const d = fromBase64(c.extra.data); return d.length === size ? d : null; };
const num = (v) => typeof v === 'number' && Number.isFinite(v);

export function kitToCommon(d) {
  const notes = S.SLOTS.map(({ note, pad }) => {
    const o = 0x10 + 12 * (note - S.FIRST_NOTE);
    return { note, label: pad, name: D.INSTS[S.instAt(d, note)] ?? '', level: d[o + 2] / 127, pan: Math.max(-1, (d[o + 3] - 64) / 63), sends: { reverb: d[o + 4] / 127 }, coarse: d[o + 5] - 60, fine: (d[o + 6] << 24) >> 24, muteGroup: d[o + 11] };
  });
  return { model: COMMON_MODEL, kind: 'rhythm', name: S.nameOf(d), notes, extra: exact('kit', d) };
}
export function kitFromCommon(c, base) {
  const r = emptyReport(), mine = own(c, 'kit', S.KIT_SIZE);
  if (mine) { r.mapped.push('the whole kit'); return { data: mine, report: r }; }
  const std = S.firstKit(), d = Uint8Array.from(base?.length === S.KIT_SIZE ? base : std);
  if (c?.name) S.putName(d, 0, 12, String(c.name));
  const notes = (c?.notes ?? []).filter((n) => num(n?.note));
  let named = 0, near = 0, out = 0;
  for (const n of notes) {
    if (n.note < 35 || n.note > 98) { out++; continue; }
    const o = 0x10 + 12 * (n.note - S.FIRST_NOTE), name = String(n.name || n.sound || n.wave || n.label || '').replace(/^rom:/, '').trim();
    let k = D.INSTS.findIndex((x) => x.toLowerCase() === name.toLowerCase());
    if (k >= 0) named++; else { near++; k = nearestName(name, D.INSTS); if (k < 0) k = S.instAt(std, n.note); }
    d[o] = k & 255; d[o + 1] = k >> 8;
    if (num(n.level)) d[o + 2] = clamp(n.level * 127, 0, 127);
    if (num(n.pan)) d[o + 3] = clamp(64 + n.pan * 63, 0, 127);
    if (num(n.sends?.reverb)) d[o + 4] = clamp(n.sends.reverb * 127, 0, 127);
    const semis = (n.coarse ?? 0) + (n.fine ?? 0) / 100, whole = Math.round(semis);
    if (Math.abs(whole) > 50) r.approximated.push('pitches beyond 50 semitones');
    d[o + 5] = clamp(60 + whole, 10, 110); d[o + 6] = clamp((semis - whole) * 100, -50, 50) & 255;
    d[o + 11] = num(n.muteGroup) ? clamp(n.muteGroup, 0, 31) : 0;
  }
  if (named) r.mapped.push(`${named} instrument(s) by name`);
  if (near) r.approximated.push(`${near} instrument(s) by the nearest name or by their note: listen and choose`);
  if (notes.length) r.mapped.push('level, pan, reverb send, pitch and mute group'); else r.dropped.push('no drum notes in the source sound');
  if (out) r.dropped.push(`${out} note(s) outside 35-98`);
  return { data: d, report: tidy(r) };
}

const text = (list, d) => { const [, , off, lo, , t] = list; return S.textsOf(t)?.[d[off] - lo] ?? ''; };
const find = (table, p) => table.find((x) => x[0] === p);
const level = (d, table, p) => { const x = find(table, p); return (d[x[2]] - x[3]) / (x[4] - x[3]); };
const put = (d, table, p, v) => { const x = find(table, p); if (num(v)) d[x[2]] = clamp(x[3] + v * (x[4] - x[3]), x[3], x[4]); };

export function tscToCommon(d) {
  const effects = d[23] ? { reverb: { type: text(find(D.TSC, 0xa9), d), time: level(d, D.TSC, 0xaa), preDelay: level(d, D.TSC, 0xab), level: level(d, D.TSC, 0xae) } } : {};
  return { model: COMMON_MODEL, kind: 'effect', name: S.nameOf(d), effects, extra: exact('tsc', d) };
}
const ROOMS = [['HALL', /HALL|CATHEDRAL|CHURCH/i], ['PLATE', /PLATE/i], ['ROOM', /./]];
function setReverb(d, table, p, fx, r) {
  const names = S.textsOf(find(table, p.type)[5]), want = ROOMS.find(([, re]) => re.test(fx.type || 'ROOM'))[0];
  d[find(table, p.on)[2]] = 1; d[find(table, p.type)[2]] = /AMBIEN/i.test(fx.type ?? '') && names.includes('AMBIENCE') ? 0 : names.indexOf(want);
  put(d, table, p.time, fx.time); put(d, table, p.level, fx.level);
  r.approximated.push('reverb type, time and level');
}
export function tscFromCommon(c, base) {
  const r = emptyReport(), mine = own(c, 'tsc', S.TSC_SIZE);
  if (mine) { r.mapped.push('the whole total sound control'); return { data: mine, report: r }; }
  const d = Uint8Array.from(base?.length === S.TSC_SIZE ? base : S.presetTsc(0)), fx = c?.effects ?? {};
  if (c?.name) S.putName(d, 0, 12, String(c.name));
  if (fx.reverb) { setReverb(d, D.TSC, { on: 0xa8, type: 0xa9, time: 0xaa, level: 0xae }, fx.reverb, r); put(d, D.TSC, 0xab, fx.reverb.preDelay); } else r.dropped.push('no reverb in the source sound');
  if (fx.delay || fx.modulation || fx.chorus) r.dropped.push('delay and modulation (this has an EQ and a reverb)');
  return { data: d, report: tidy(r) };
}

// the blocks of each effect type: [on, type or fx select, ...]
const BLOCKS = [
  { amp: [0xbb, 0xbc, 0xbd, 0xc2], fx: [0xc5, 0xc6], delay: [0xe1, 0xe2, 0xe3, 0xe4], reverb: [0xe5, 0xe6, 0xe7, 0xe9], mod: { CHORUS: [0xd1, 0xd2], PHASER: [0xd4, 0xd5], FLANGER: [0xd8, 0xd9], TREMOLO: [0xdc, 0xdd], PAN: [0xdf, 0xe0] } },
  { amp: [0xf0, 0xf1, 0xf2, 0xf7], fx: [0xfa, 0xfb], delay: [0x112, 0x113, 0x114, 0x115], mod: { CHORUS: [0x102, 0x103], PHASER: [0x105, 0x106], FLANGER: [0x109, 0x10a], TREMOLO: [0x10d, 0x10e], PAN: [0x110, 0x111] } },
  { reverb: [0x123, 0x124, 0x125, 0x127], chorus: [0x11f, 0x120, 0x121, 0x122] },
];
const at = (p) => find(D.GFX, p)[2];
export function gfxToCommon(d) {
  const b = BLOCKS[d[12]] ?? BLOCKS[0], effects = {}, on = (x) => d[at(x[0])] === 1;
  if (b.reverb && on(b.reverb)) effects.reverb = { type: text(find(D.GFX, b.reverb[1]), d), time: level(d, D.GFX, b.reverb[2]), level: level(d, D.GFX, b.reverb[3]) };
  if (b.delay && on(b.delay)) { const t = (d[at(b.delay[1])] << 8) | d[at(b.delay[1]) + 1]; effects.delay = { type: 'Delay', ms: t <= 1200 ? t : undefined, time: Math.min(1, t / 1200), feedback: level(d, D.GFX, b.delay[2]), level: level(d, D.GFX, b.delay[3]) }; }
  if (b.fx && on(b.fx)) { const type = text(find(D.GFX, b.fx[1]), d), m = b.mod[type]; effects.modulation = m ? { type, rate: Math.min(1, d[at(m[0])] / 100), depth: level(d, D.GFX, m[1]), level: 1 } : { type, level: 1 }; }
  if (b.chorus && on(b.chorus)) effects.chorus = { type: 'Chorus', rate: Math.min(1, d[at(b.chorus[1])] / 100), depth: level(d, D.GFX, b.chorus[2]), level: level(d, D.GFX, b.chorus[3]) };
  if (b.amp && on(b.amp)) effects.distortion = { type: text(find(D.GFX, b.amp[1]), d), drive: level(d, D.GFX, b.amp[2]), level: level(d, D.GFX, b.amp[3]) };
  return { model: COMMON_MODEL, kind: 'effect', name: S.nameOf(d), effects, extra: exact('gfx', d) };
}
export function gfxFromCommon(c, base) {
  const r = emptyReport(), mine = own(c, 'gfx', S.GFX_SIZE);
  if (mine) { r.mapped.push('the whole guitar effect'); return { data: mine, report: r }; }
  const d = Uint8Array.from(base?.length === S.GFX_SIZE ? base : S.presetGfx(0)), fx = c?.effects ?? {}, b = BLOCKS[0];
  if (c?.name) S.putName(d, 0, 12, String(c.name));
  d[12] = 0;
  for (const x of [b.amp, b.fx, b.delay, b.reverb]) d[at(x[0])] = 0;
  if (fx.reverb) setReverb(d, D.GFX, { on: 0xe5, type: 0xe6, time: 0xe7, level: 0xe9 }, fx.reverb, r);
  if (fx.delay) {
    const o = at(0xe2), t = clamp(num(fx.delay.ms) ? fx.delay.ms : (fx.delay.time ?? 0.3) * 1200, 0, 1200);
    d[at(0xe1)] = 1; d[o] = t >> 8; d[o + 1] = t & 255;
    put(d, D.GFX, 0xe3, fx.delay.feedback); put(d, D.GFX, 0xe4, num(fx.delay.level) ? fx.delay.level * 100 / 120 : undefined);
    r.approximated.push('delay time, feedback and level');
  }
  const mod = fx.modulation ?? fx.chorus;
  if (mod) {
    const type = { chorus: 'CHORUS', phaser: 'PHASER', flanger: 'FLANGER', tremolo: 'TREMOLO' }[effectKind(mod.type ?? 'chorus')];
    if (type) { d[at(0xc5)] = 1; d[at(0xc6)] = S.textsOf(find(D.GFX, 0xc6)[5]).indexOf(type); const [rate, depth] = b.mod[type]; if (num(mod.rate)) d[at(rate)] = clamp(mod.rate * 100, 0, 100); put(d, D.GFX, depth, mod.depth); r.approximated.push(`${type.toLowerCase()} rate and depth`); } else r.dropped.push(`effect ${mod.type}`);
  }
  if (fx.distortion) { d[at(0xbb)] = 1; put(d, D.GFX, 0xbd, fx.distortion.drive); r.approximated.push('drive as amp gain: choose the amp type'); }
  if (!fx.reverb && !fx.delay && !mod && !fx.distortion) r.dropped.push('no effect in the source sound');
  return { data: d, report: tidy(r) };
}
/** The whole memory: only another DR-880 can read it. */
export const memoryToCommon = (d, name) => ({ model: COMMON_MODEL, kind: 'sequence', name, extra: exact('memory', d) });
export function memoryFromCommon(c, base, empty) {
  const r = emptyReport();
  if (c?.extra?.family === FAMILY && c.extra.what === 'memory') { r.mapped.push('the whole memory'); return { data: fromBase64(c.extra.data), report: r }; }
  r.dropped.push('patterns and songs of another model (they do not translate)');
  return { data: Uint8Array.from(base?.length ? base : empty()), report: r };
}
