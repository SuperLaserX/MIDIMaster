// Z3 sounds and programs to and from the common sound format. The Z3 plays Yamaha's four-operator chip with eight waveforms (the TX81Z's), so
// a sound goes through a 4-operator DX voice (yamaha-dx4.js): algorithm, feedback, frequencies, envelopes and waveforms carry over as they are,
// the levels, the LFO and the velocity through their scales. The Z3's own bytes travel in extra.z3: a Z3 sound comes back exactly.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, tidy, hashBytes } from './translate-helpers.js';
import { ACED4, ACED_AT, ALGORITHMS4, CRS_STEP, NAME4, VCED4, acedBase4, dx4Translator, opBase4 } from './yamaha-dx4.js';
import { outToTl, tlToOut } from './yamaha-fb01-translate.js';
import * as P from './korg-z3-params.js';

const { AT, OPS, PAT, STRINGS } = P, SIZE = ACED_AT + ACED4;
const sc = (v, from, to) => Math.max(0, Math.min(to, Math.round((v * to) / from)));

/** A Z3 sound as a TX81Z voice (VCED, operator switches, additional data). */
export function toVced(d) {
  const v = new Uint8Array(SIZE);
  OPS.forEach(({ dx }, i) => {
    const g = (k) => d[AT[k] + i], t = opBase4(dx), a = ACED_AT + acedBase4(dx), dt = g('dt1');
    v[t] = g('ar'); v[t + 1] = g('d1r'); v[t + 2] = g('d2r'); v[t + 3] = Math.max(1, g('rr')); v[t + 4] = 15 - g('sl'); v[t + 5] = sc(g('kbd'), 15, 99); v[t + 6] = g('ks');
    v[t + 8] = g('ame'); v[t + 9] = sc(g('vel'), 15, 7); v[t + 10] = tlToOut(g('tl')); v[t + 11] = P.crsOf(g('mul'), g('dt2')); v[t + 12] = dt < 4 ? 3 + dt : 7 - dt;
    v[a + 2] = g('mul') ? g('fine') : Math.min(7, g('fine')); v[a + 3] = g('wave'); v[a + 4] = g('shift');
  });
  v[52] = d[P.ALG]; v[53] = d[P.FB]; v[54] = sc(d[P.LFO_RATE], 255, 99); v[56] = sc(d[P.PMD], 127, 99); v[57] = sc(d[P.AMD], 127, 99); v[59] = d[P.LFO_WAVE]; v[60] = d[P.PMS]; v[61] = d[P.AMS];
  v[62] = 24; v[64] = 2; v[67] = 99; for (let i = 0; i < 10; i++) v[NAME4 + i] = i < P.NAME ? d[i] : 32;
  for (let i = 0; i < 6; i++) v[87 + i] = i < 3 ? 99 : 50;
  v[VCED4] = 15; v[ACED_AT + 20] = Math.max(...OPS.map((_, i) => d[AT.rate + i])); return v;
}
/** A 4-operator DX voice as a Z3 sound. */
export function fromVced(v) {
  const d = P.initSound();
  OPS.forEach(({ dx }, i) => {
    const s = (k, x) => { d[AT[k] + i] = x; }, t = opBase4(dx), a = ACED_AT + acedBase4(dx), step = CRS_STEP[v[t + 11] & 63], det = v[t + 12] - 3;
    s('ar', v[t]); s('d1r', v[t + 1]); s('d2r', v[t + 2]); s('rr', v[t + 3]); s('sl', 15 - (v[t + 4] & 15)); s('kbd', sc(v[t + 5], 99, 15)); s('ks', v[t + 6]); s('ame', v[t + 8] ? 1 : 0); s('vel', sc(v[t + 9], 7, 15)); s('tl', outToTl(v[t + 10]));
    s('mul', step >> 2); s('dt2', step & 3); s('dt1', det < 0 ? 4 - det : det); s('fine', v[a + 2]); s('wave', v[a + 3]); s('shift', v[a + 4]); s('rev', 0); s('rate', v[ACED_AT + 20]);
  });
  d.set([v[52], v[53], v[59], sc(v[54], 99, 255), sc(v[56], 99, 127), v[60], sc(v[57], 99, 127), v[61]], P.ALG);
  return P.tidySound(P.withName(d, String.fromCharCode(...v.subarray(NAME4, NAME4 + 10)).trimEnd()));
}

const TR = dx4Translator({ model: 'Z3', init: () => toVced(P.initSound()), aced: true, at: false, size: SIZE });
export function soundToCommon(d) {
  const c = TR.toCommon(toVced(d)); delete c.voice; // a Z3 sound holds no play mode
  return { ...c, name: P.nameOf(d), extra: { ...c.extra, z3: toBase64(Uint8Array.from(d)), match: hashBytes(P.withName(d, '')) } };
}
export function soundFromCommon(c, base) {
  const x = c?.extra, mine = x?.z3 ? fromBase64(x.z3) : null;
  if (mine?.length === P.SOUND) { const r = emptyReport(); r.mapped.push('the whole sound (a Z3 sound)'); return { data: P.withName(P.tidySound(mine), c.name ?? P.nameOf(mine)), report: r }; }
  const { data: v, report } = TR.fromCommon(c, null), four = x?.family === 'yamaha-dx' && x.ops === 4 && x.vced4;
  if (four) {
    report.mapped = [`algorithm, feedback, frequencies and envelopes (${x.model || '4-operator'} voice)`]; report.approximated.push('LFO rate and depths, output levels, velocity and level scaling on the Z3\'s scales');
    if (v[55]) report.dropped.push('LFO delay (the Z3 has none)');
    if (v[62] !== 24) report.dropped.push('voice transpose (a Z3 program has a transpose for each string)');
    if (v[63] || v[66]) report.dropped.push('mono mode and portamento');
    if (OPS.some(({ dx }) => v[ACED_AT + acedBase4(dx)])) report.dropped.push('fixed operator frequencies');
    if (OPS.some(({ dx }) => v[opBase4(dx) + 7])) report.dropped.push('EG bias sensitivity');
  } else {
    const o = clamp(v[62], 0, 48) - 24; // the octave of another synthesizer's sound: into the operators where they reach
    if (o) report.dropped.push(`the octave shift ${o > 0 ? '+' : ''}${o / 12}`);
    if (v[63]) report.dropped.push('mono mode'); if (v[66]) report.dropped.push('portamento'); if (v[55]) report.dropped.push('LFO delay (the Z3 has none)');
    if (c?.voice?.bendUp !== undefined) report.dropped.push('the bend range (a setting of a Z3 program)');
    // the depth needs a sensitivity on the chip
    if (v[56] && !v[60]) v[60] = 3; if (v[57]) { v[61] ||= 1; for (const n of ALGORITHMS4[v[52] & 7].carriers) v[opBase4(n) + 8] = 1; }
  }
  return { data: P.withName(fromVced(v), c?.name ?? P.nameOf(fromVced(v))), report: tidy(report) };
}

// ------------------------------------------------------------------ program: six strings, each a part
export function programToCommon(d) {
  const parts = P.upTo(STRINGS).map((i) => ({ on: true, ...(d[PAT.channel + i] ? { channel: d[PAT.channel + i] - 1 } : {}), bank: 'internal', program: d[PAT.sound + i], level: d[PAT.level + i] / 15, transpose: d[PAT.transpose + i] - 12, ...(d[PAT.bend + i] ? { bendUp: d[PAT.bend + i] } : {}) }));
  return { model: COMMON_MODEL, kind: 'performance', name: '', keyMode: 'multi', parts, extra: { family: P.FAMILY, model: 'Z3', program: toBase64(Uint8Array.from(d)), match: hashBytes(d) } };
}
export function programFromCommon(c, base) {
  const r = emptyReport(), mine = c?.extra?.family === P.FAMILY && c.extra.program ? fromBase64(c.extra.program) : null;
  if (mine?.length === P.PROGRAM) { r.mapped.push('the whole program (a Z3 program)'); return { data: P.tidyProgram(mine), report: r }; }
  const d = Uint8Array.from(base), all = (c?.parts || []).filter((p) => p && p.on !== false), used = all.slice(0, STRINGS);
  if (all.length > STRINGS) r.dropped.push(`${all.length - STRINGS} part${all.length - STRINGS > 1 ? 's' : ''} beyond the six strings`);
  used.forEach((p, i) => {
    if (Number.isInteger(p.channel)) d[PAT.channel + i] = (p.channel & 15) + 1;
    if (typeof p.level === 'number') d[PAT.level + i] = clamp(15 * p.level, 0, 15);
    if (typeof p.transpose === 'number') { const t = clamp(p.transpose, -12, 12); d[PAT.transpose + i] = t + 12; if (t !== p.transpose) r.approximated.push(`Part ${i + 1}: ${p.transpose} semitones as ${t}`); }
  });
  if (used.length) { r.mapped.push('Parts as strings: channel, level, transpose'); r.approximated.push('Sounds left to choose (the numbers of another instrument do not apply)'); }
  if (used.some((p) => (p.low ?? 0) > 0 || (p.high ?? 127) < 127)) r.dropped.push('key ranges');
  if (used.some((p) => p.pan)) r.dropped.push('pan');
  const fx = Object.entries(c?.effects || {}).filter(([, e]) => e?.level > 0);
  if (fx.some(([k, e]) => /reverb/i.test(e.type || k))) { d[PAT.reverb] = 1; r.approximated.push('reverb as Reverb on'); }
  if (fx.some(([k, e]) => !/reverb/i.test(e.type || k))) r.dropped.push('effects other than reverb');
  return { data: P.tidyProgram(d), report: tidy(r) };
}
