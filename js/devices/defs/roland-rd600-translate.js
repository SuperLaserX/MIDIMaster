// Setups of the Roland RD-600 in the shared sound model (core/mainlib/common.js): the INT parts that are on are sampled tones by their names.
// The envelope and brightness of a tone are offsets to values the manual does not give. docs/devices/roland-rd600.md
import { COMMON_MODEL, emptyReport, unit } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, tidy, nearestName, effectKind, hashBytes } from './translate-helpers.js';
import { TONES, EFX, REVERBS } from './roland-rd600-data.js';

const isNum = Number.isFinite, PLAIN = { saw: 'Sawteeth', supersaw: 'Synth Lead 1', square: 'SquareLead', pulse: 'Pulse Lead', sine: 'SquareLead', triangle: 'SquareLead' };
/** EFX types for a kind of effect of another instrument. */
const KINDS = { overdrive: 1, distortion: 2, phaser: 3, enhancer: 5, wah: 6, rotary: 7, compressor: 8, limiter: 9, chorus: 13, flanger: 14, delay: 16, pitch: 21, reverb: 23, tremolo: 11, filter: 0 }, NONE = 40;

export function rd600Translator({ family, size, init, safe, title, INT_AT, partOf, rxAt, toneAt, toneOf, KNOWN, FX_OFF: FX, isOn }) {
  function toCommon(d) {
    const on = [0, 1].filter((n) => isOn(d, n)), used = on.length ? on : [0], t = toneAt(toneOf(d, partOf(d, used[0])));
    const osc = used.map((n) => { const p = partOf(d, n), tone = toneAt(toneOf(d, p)); return { on: true, wave: `rom:${TONES[toneOf(d, p)]}`, coarse: d[INT_AT[n] + 4] - 64 + d[tone + 1] - 64 + (d[2] ? d[3] - 64 : 0), fine: d[tone + 2] - 64, level: used.length > 1 ? unit(d[rxAt(p) + 1]) : 1 }; });
    const src = d[4] & 1, efx = d[toneAt(toneOf(d, partOf(d, src))) + 11], chorus = unit(d[FX + 5]) * unit(d[t + 4]), reverb = unit(d[FX + 1]) * unit(d[t + 3]);
    return {
      model: COMMON_MODEL, kind: 'patch', name: title(d), osc, voice: { bendUp: d[t + 5], bendDown: 64 - d[t + 6] }, amp: { level: used.length > 1 ? 1 : unit(d[rxAt(partOf(d, used[0])) + 1]) },
      effects: { ...(efx !== NONE && used.some((n) => d[5 + n]) ? { modulation: { type: EFX[efx][0], level: 1 } } : {}), ...(d[9] && chorus ? { chorus: { type: 'chorus', level: chorus, rate: unit(d[FX + 6]), depth: unit(d[FX + 7]) } } : {}), ...(d[8] && reverb ? (d[FX] > 5 ? { delay: { type: 'delay', level: reverb, feedback: unit(d[FX + 4]) } } : { reverb: { type: REVERBS[d[FX]].replace(/ \d$/, ''), level: reverb } }) : {}) },
      extra: { family, model: family, match: hashBytes(d), setup: toBase64(d) },
    };
  }

  function fromCommon(c, base) {
    const r = emptyReport();
    if (c?.extra?.family === family && c.extra.setup) { const d = fromBase64(c.extra.setup); if (d.length === size) { r.mapped.push('the whole setup (the same instrument)'); return { data: safe(d), report: tidy(r), choices: [] }; } }
    const d = base?.length === size ? safe(base) : init(), all = (c?.osc ?? []).filter((x) => x && x.on !== false && (x.level ?? 1) > 0), jobs = (all.length ? all : [{ wave: 'saw' }]).slice(0, 2), v = c?.voice ?? {}, taken = [];
    if (all.length > 2) r.dropped.push(`${all.length - 2} oscillator(s) beyond the two parts of the keyboard`);
    d[1] = 0; d[2] = 0; d[4] = 0;
    for (const n of [0, 1]) {
      const x = jobs[n], i = INT_AT[n]; d[i + 5] = x ? 1 : 0; if (!x) continue;
      const text = String(x.wave ?? 'saw').replace(/^\w+:/, ''), near = /^(rom|sample):/.test(x.wave ?? '') ? nearestName(text, TONES) : -1, tone = near >= 0 ? near : TONES.indexOf(PLAIN[x.wave] ?? 'Sawteeth'), exact = TONES[tone].toLowerCase() === text.toLowerCase(), p = n, t = toneAt(tone);
      d[i + 12] = p; d[i] = 108; d[i + 1] = 21; d[rxAt(p)] = tone; d[rxAt(p) + 1] = clamp(127 * Math.min(1, (x.level ?? 1) * (c?.amp?.level ?? 1)), 0, 127); d[KNOWN + tone] = 1; taken.push(t);
      d[i + 4] = 64 + clamp((isNum(x.coarse) ? x.coarse : 0) + 12 * (v.octave ?? 0), -48, 48); d[t + 1] = 64; d[t + 2] = 64 + clamp(isNum(x.fine) ? x.fine : 0, -50, 50);
      if (isNum(v.bendUp)) d[t + 5] = clamp(v.bendUp, 0, 12); if (isNum(v.bendDown)) d[t + 6] = 64 - clamp(v.bendDown, 0, 48);
      (exact ? r.mapped : r.approximated).push(exact ? `Tone ${TONES[tone]}` : `${text} > tone ${TONES[tone]}`);
    }
    d[5] = 0; d[6] = 0; for (const t of taken) { d[t + 3] = 0; d[t + 4] = 0; d[t + 11] = NONE; }
    const efx = (n, exact, word) => { d[5] = 1; d[6] = jobs.length > 1 ? 1 : 0; for (const t of taken) { d[t + 11] = n; d[t + 12] = 100; d[t + 13] = 64; d[t + 14] = 64; } (exact ? r.mapped : r.approximated).push(exact ? `Effect ${EFX[n][0]}` : `Effect ${word} > ${EFX[n][0]} (its settings at their first values)`); };
    let used = false;
    for (const [k, e] of Object.entries(c?.effects ?? {})) {
      if (!e || (e.level ?? 0) <= 0) continue;
      const word = String(e.type || k), level = clamp(127 * Math.min(1, e.level), 0, 127), exact = EFX.findIndex(([s]) => s.toLowerCase() === word.toLowerCase()), kind = /^(reverb|delay|rotary)$/.test(k) ? k : effectKind(word) || effectKind(k), send = (o) => { for (const t of taken) d[t + o] = level; };
      if (k === 'reverb' || (kind === 'reverb' && exact < 0)) { d[8] = 1; d[FX] = /room/i.test(word) ? 0 : /stage/i.test(word) ? 2 : 4; d[FX + 1] = 127; send(3); r.mapped.push('Reverb'); }
      else if (k === 'chorus') { d[9] = 1; d[FX + 5] = 127; if (isNum(e.rate)) d[FX + 6] = clamp(127 * e.rate, 0, 127); if (isNum(e.depth)) d[FX + 7] = clamp(127 * e.depth, 0, 127); send(4); r.mapped.push('Chorus'); }
      else if (!used && (exact >= 0 || KINDS[kind] !== undefined)) { used = true; efx(exact >= 0 ? exact : KINDS[kind], exact >= 0, word); }
      else r.dropped.push(`Effect ${word}`);
    }
    if (c?.filter) r.dropped.push('Filter');
    if (c?.amp?.env && ((c.amp.env.attack ?? 0) > 0.05 || (c.amp.env.sustain ?? 1) < 0.95)) r.dropped.push('Envelopes');
    if (c?.lfo?.length) r.dropped.push('LFOs');
    return { data: safe(d), report: tidy(r), choices: [] };
  }
  return { toCommon, fromCommon };
}
