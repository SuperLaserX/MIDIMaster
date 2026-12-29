// Performances of the Roland A-90EX in the shared sound model (core/mainlib/common.js): the internal zones that are on are sampled sounds by their names.
// Attack, decay, release and brightness are offsets to values that the manual does not give. docs/devices/roland-a90ex.md
import { COMMON_MODEL, emptyReport, unit } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, tidy, nearestName, effectKind, hashBytes } from './translate-helpers.js';
import { PATCHES, REVERBS } from './roland-a90ex-data.js';

const isNum = Number.isFinite, PLAIN = { saw: 'Sawteeth', supersaw: 'Synth Lead 1', square: 'SquareLead', pulse: 'Pulse Lead', sine: 'SquareLead', triangle: 'SquareLead' };
const FAMILY = 'roland-a90ex';

/** zone(n): where the internal zone n starts. fx: where the reverb type is. */
export function a90Translator({ size, init, safe, title, setTitle, zone, fx }) {
  const used = (d) => { const on = [0, 1, 2, 3].filter((n) => d[zone(n)]); return on.length ? on : [0]; };
  function toCommon(d) {
    const on = used(d), z = zone(on[0]), solo = on.length === 1, reverb = unit(d[fx + 1]) * unit(d[z + 0x11]), chorus = unit(d[fx + 5]) * unit(d[z + 0x13]), delay = d[fx] > 5;
    const osc = on.map((n) => { const o = zone(n); return { on: true, wave: `rom:${PATCHES[d[o + 0x15]]}`, coarse: d[o + 9] - 64, fine: d[o + 0x56] - 64, level: solo ? 1 : unit(d[o + 0x0d]) }; });
    const gains = [['Low', 'lowshelf', 11], ['Mid', 'peak', 12], ['High', 'highshelf', 13]].map(([name, kind, o]) => ({ name, kind, gain: d[fx + o] - 64 }));
    return {
      model: COMMON_MODEL, kind: 'patch', name: title(d), osc, voice: {}, amp: { level: solo ? unit(d[z + 0x0d]) : 1 },
      effects: { ...(chorus ? { chorus: { type: 'chorus', level: chorus, rate: unit(d[fx + 6]), depth: unit(d[fx + 7]) } } : {}), ...(reverb ? (delay ? { delay: { type: 'delay', level: reverb, feedback: unit(d[fx + 4]) } } : { reverb: { type: REVERBS[d[fx]].replace(/ \d$/, ''), level: reverb } }) : {}), ...(gains.some((b) => b.gain) ? { eq: { type: 'EQ', level: 1, bands: gains } } : {}) },
      extra: { family: FAMILY, model: FAMILY, match: hashBytes(d), performance: toBase64(d) },
    };
  }
  function fromCommon(c, base) {
    const r = emptyReport();
    if (c?.extra?.family === FAMILY && c.extra.performance) { const d = fromBase64(c.extra.performance); if (d.length === size) { r.mapped.push('the whole performance (the same instrument)'); return { data: safe(d), report: tidy(r), choices: [] }; } }
    const d = base?.length === size ? safe(base) : init(), all = (c?.osc ?? []).filter((x) => x && x.on !== false && (x.level ?? 1) > 0), jobs = (all.length ? all : [{ wave: 'saw' }]).slice(0, 4), octave = 12 * (c?.voice?.octave ?? 0);
    if (all.length > 4) r.dropped.push(`${all.length - 4} oscillator(s) beyond the four internal zones`);
    setTitle(d, String(c?.name ?? ''));
    for (let n = 0; n < 4; n++) {
      const x = jobs[n], o = zone(n); d[o] = x ? 1 : 0; if (!x) continue;
      const text = String(x.wave ?? 'saw').replace(/^\w+:/, ''), near = /^(rom|sample):/.test(x.wave ?? '') ? nearestName(text, PATCHES) : -1, patch = near >= 0 ? near : PATCHES.indexOf(PLAIN[x.wave] ?? 'Sawteeth'), exact = PATCHES[patch].toLowerCase() === text.toLowerCase();
      d[o + 1] = 1; d[o + 7] = 0; d[o + 8] = 127; d[o + 9] = 64 + clamp((isNum(x.coarse) ? x.coarse : 0) + octave, -36, 36); d[o + 0x56] = 64 + clamp(isNum(x.fine) ? x.fine : 0, -50, 50);
      d[o + 0x15] = patch; d[o + 0x16] = 1; d[o + 0x0d] = clamp(127 * Math.min(1, (x.level ?? 1) * (c?.amp?.level ?? 1)), 0, 127); d[o + 0x0e] = 1; for (const k of [0x11, 0x13]) { d[o + k] = 0; d[o + k + 1] = 1; }
      (exact ? r.mapped : r.approximated).push(exact ? `Patch ${PATCHES[patch]}` : `${text} > patch ${PATCHES[patch]}`);
    }
    const send = (k, level) => { for (let n = 0; n < jobs.length; n++) d[zone(n) + k] = clamp(127 * Math.min(1, level), 0, 127); }, fx4 = c?.effects ?? {}, on = (e) => e && (e.level ?? 1) > 0;
    d[fx + 11] = 64; d[fx + 12] = 64; d[fx + 13] = 64;
    for (const [k, e] of Object.entries(fx4)) {
      if (!on(e)) continue;
      const word = String(e.type || k), kind = /^(reverb|delay|chorus|eq)$/.test(k) ? k : effectKind(word) || effectKind(k), level = e.level ?? 1;
      if (kind === 'reverb') { d[fx] = /room/i.test(word) ? 0 : /stage/i.test(word) ? 2 : 4; d[fx + 1] = 127; send(0x11, level); (/room|stage|hall/i.test(word) ? r.mapped : r.approximated).push(`Reverb as ${REVERBS[d[fx]]}`); }
      else if (kind === 'delay' && !on(fx4.reverb)) { d[fx] = 6; d[fx + 1] = 127; if (isNum(e.feedback)) d[fx + 4] = clamp(127 * e.feedback, 0, 127); send(0x11, level); r.approximated.push('Delay (its time at the first value)'); }
      else if (kind === 'chorus') { d[fx + 5] = 127; if (isNum(e.rate)) d[fx + 6] = clamp(127 * e.rate, 0, 127); if (isNum(e.depth)) d[fx + 7] = clamp(127 * e.depth, 0, 127); send(0x13, level); r.mapped.push('Chorus'); }
      else if (kind === 'eq' && e.bands?.some((b) => b?.gain)) { for (const b of e.bands) { const t = b?.kind ?? b?.name ?? ''; if (b && isNum(b.gain)) d[fx + (/low/i.test(t) ? 11 : /high/i.test(t) ? 13 : 12)] = 64 + clamp(b.gain, -15, 15); } r.approximated.push('Equalizer gains'); }
      else r.dropped.push(`Effect ${word}`);
    }
    if (c?.filter) r.dropped.push('Filter');
    if (c?.amp?.env && ((c.amp.env.attack ?? 0) > 0.05 || (c.amp.env.sustain ?? 1) < 0.95)) r.dropped.push('Envelopes');
    if (c?.lfo?.length) r.dropped.push('LFOs');
    return { data: safe(d), report: tidy(r), choices: [] };
  }
  return { toCommon, fromCommon };
}
