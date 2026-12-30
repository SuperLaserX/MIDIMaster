// Viscount Legend '70s programs and FM voices <-> the shared synth model of the Head Library (core/mainlib/common.js).
// A program is many instruments at once. Its Synth-8 is the part that the shared model can describe; a program without it gives the name of what plays. `extra` brings a program back exactly.
import { COMMON_MODEL, emptyReport, unit } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, effectKind, hashBytes, tidy } from './translate-helpers.js';
import { dxTranslator } from './yamaha-dx-translate.js';
import { AT, PARTS, SIZE, NAME, FM_SIZE, FM_NAME, FX_AT, fxKind, clean, nameOf, setName, initProgram, initFm, fromDx, toDx } from './viscount-legend-70s-params.js';

/** The number of On and of Note shift in each part. */
const ON_AT = [1, 2, 1, 1, 0, 0, 2, 2, 0, 2], SHIFT_AT = [6, 7, 6, 6, 0, 0, 7, 7, 0, 7];
const FAMILY = 'viscount-legend-70s', S = AT[5], WAVE = ['saw', 'saw', 'saw', 'supersaw', 'supersaw', 'triangle', 'triangle', 'triangle', 'triangle', 'triangle', 'square', 'square', 'square', 'square', 'square', 'square'], LFO = ['triangle', 'triangle', 'sine', 'saw', 'saw-down', 'square', 'sine', 'sine', 'random', 'sample-hold'], u = (v) => unit(v), b = (v) => clamp((v - 64) * 1000 / 63, -1000, 1000) / 1000;
const ROM = { 0: 'electric piano', 1: 'synth', 2: 'clavinet', 3: 'acoustic piano', 6: 'fm piano', 7: 'synth', 9: 'fm piano' }, FXT = { Tremolo: 'tremolo', Chorus: 'chorus', Flanger: 'flanger', Phaser: 'phaser', Wah: 'wah', Amp: 'overdrive', Delay: 'delay', Comp: 'compressor', Rotary: 'rotary', Ring: 'ring' }, REVERB = ['room', 'hall', 'hall', 'plate', 'spring', 'delay'];
export const programPart = {
  toCommon(d0) {
    const d = clean(d0), s = (i) => d[S[i]], on = (p) => d[AT[p][ON_AT[p]]] > 0, effects = {}, synth = on(5);
    [0, 1].forEach((n) => { const at = FX_AT[n], k = fxKind(d, n); if (d[at] && FXT[k]) effects[`effect${n + 1}`] = { type: FXT[k], level: k === 'Delay' ? u(d[at + 13]) : u(d[at + 7]), rate: u(d[at + 8]) }; }); if (d[366]) effects.reverb = { type: REVERB[d[367]] ?? 'hall', level: u(d[373]), time: u(d[369]) };
    const osc = [19, 24].map((i) => ({ on: s(i + 3) > 0, wave: WAVE[s(i)], coarse: s(i + 1) - 64, fine: s(i + 2) - 64, level: u(s(i + 3)), ...(i === 24 && s(29) ? { sync: true } : {}) })), others = [0, 3, 2, 1, 7, 6, 9].filter(on);
    return {
      model: COMMON_MODEL, kind: 'patch', name: nameOf(d), voice: { mode: ['poly', 'mono', 'legato'][s(61)], portamento: { on: s(62) > 0, time: u(s(62)) }, bendUp: s(68), bendDown: s(68), octave: 0 }, osc: synth || !others.length ? osc : others.slice(0, 3).map((p) => ({ on: true, wave: `rom:${ROM[p]}`, coarse: d[AT[p][SHIFT_AT[p]]] - 64, fine: 0, level: 1 })),
      ...(synth ? { filter: { type: ['lpf', 'lpf', 'bpf', 'bpf', 'hpf', 'hpf', 'notch', 'notch'][s(32)], slope: [12, 24, 6, 12, 12, 24, 6, 12][s(32)], cutoff: u(s(30)), resonance: u(s(31)), keyTrack: b(s(34)), envDepth: b(s(43)), env: { attack: u(s(41)), decay: u(s(42)), sustain: 0, release: u(s(42)) } }, amp: { level: u(s(1)), lfo1: 0, lfo2: 0, pan: 'off', env: { attack: u(s(36)), decay: u(s(37)), sustain: u(s(38)), release: u(s(39)) } }, lfo: [47, 54].map((i) => ({ wave: LFO[s(i)], rate: u(s(i + 1)), fade: u(s(i + 5)) })), pitch: { lfo1: s(47) && s(50) < 3 ? u(s(49)) : 0, lfo2: s(54) && s(57) < 3 ? u(s(56)) : 0, envDepth: b(s(44)), env: { attack: u(s(41)), decay: u(s(42)) } }, velocity: { on: s(40) > 0, depths: { amp: u(s(40)) } } } : { amp: { level: 1, lfo1: 0, lfo2: 0, pan: 'off', env: { attack: 0, decay: 0, sustain: 1, release: 0 } } }),
      effects, extra: { family: FAMILY, match: hashBytes(d), data: toBase64(d) },
    };
  },
  fromCommon(c, base) {
    const r = emptyReport(), x = c?.extra; if (x?.family === FAMILY && x.data) { const own = fromBase64(x.data); if (own.length === SIZE) { r.mapped.push('the whole program'); return { data: clean(own), report: tidy(r) }; } }
    const d = clean(base || initProgram()), put = (i, v, what) => { if (v === undefined || v === null || Number.isNaN(v)) return; d[S[i]] = clamp(v, 0, 127); if (what) r.mapped.push(what); }, k = (v) => (v === undefined ? undefined : Math.max(0, Math.min(1, v)) * 127), bi = (v) => (v === undefined ? undefined : 64 + 63 * v); setName(d, c?.name || 'Init');
    PARTS.forEach((_t, p) => { d[AT[p][ON_AT[p]]] = +(p === 5); }); r.approximated.push('The sound is made with the Synth-8; the other parts are off'); const oscs = (c?.osc || []).filter((o) => o && o.on !== false); if (oscs.length > 2) r.dropped.push('Oscillators after the second');
    [19, 24].forEach((i, n) => { const o = oscs[n]; if (!o) { put(i + 3, n || oscs.length ? 0 : 100); return; } const w = String(o.wave || 'saw'), wave = /square|pulse/.test(w) ? 10 : /super/.test(w) ? 3 : /tri|sine/.test(w) ? 5 : 0; put(i, wave); (/^(saw|square|triangle|supersaw)$/.test(w) ? r.mapped : r.approximated).push(`Oscillator ${n + 1} wave`); const semis = o.coarse === 'wide-' ? -24 : o.coarse === 'wide+' ? 24 : Number(o.coarse) || 0; put(i + 1, clamp(64 + semis, 40, 88), `Oscillator ${n + 1} pitch`); put(i + 2, clamp(64 + (Number(o.fine) || 0), 14, 114)); put(i + 3, k(o.level ?? 0.8), `Oscillator ${n + 1} level`); if (o.sync) put(29, 1, 'Sync'); });
    const f = c?.filter, a = c?.amp, e = a?.env, v = c?.voice, l = c?.lfo || []; if (f) { put(32, f.type === 'hpf' ? (f.slope > 12 ? 5 : 4) : f.type === 'bpf' ? 3 : f.type === 'notch' ? 7 : f.slope && f.slope <= 12 ? 0 : 1, 'Filter type'); put(30, k(f.cutoff ?? 1), 'Cutoff'); put(31, k(f.resonance ?? 0), 'Resonance'); put(34, bi(f.keyTrack ?? 0)); put(43, bi(f.envDepth ?? 0), 'Filter envelope'); if (f.env) { put(41, k(f.env.attack)); put(42, k(f.env.decay)); if ((f.env.sustain ?? 0) > 0.05) r.approximated.push('Filter envelope: it has no sustain here'); } } else put(30, 127);
    if (e) { put(36, k(e.attack)); put(37, k(e.decay)); put(38, k(e.sustain)); put(39, k(e.release)); r.mapped.push('Level envelope'); } put(1, k(a?.level === undefined ? 0.8 : Math.max(0.3, a.level))); put(61, { mono: 1, legato: 2 }[v?.mode] ?? 0, 'Voice mode'); if (v?.portamento) put(62, v.portamento.on ? k(v.portamento.time ?? 0) : 0, 'Portamento'); if (Number.isFinite(v?.bendUp)) put(68, clamp(v.bendUp, 1, 12)); if (v?.mode === 'unison') put(67, 4);
    [47, 54].forEach((i, n) => { const q = l[n], depth = [c?.pitch?.lfo1, c?.pitch?.lfo2][n]; if (!q?.wave) return; const w = LFO.indexOf(q.wave, 1); put(i, w > 0 ? w : 1); put(i + 1, k(q.rate ?? 0.5), `LFO ${n + 1}`); put(i + 5, k(q.fade ?? 0)); if (depth) { put(i + 2, k(Math.abs(depth))); put(i + 3, 0); } }); d[FX_AT[0]] = d[FX_AT[1]] = d[366] = 0; let next = 0;
    for (const [key, x2] of Object.entries(c?.effects || {})) {
      if (!x2 || (x2.level ?? 0) <= 0) continue; const t = `${key} ${x2.type || ''}`.toLowerCase(), kind = effectKind(x2.type || key), level = clamp(127 * Math.min(1, x2.level), 0, 127);
      if (/reverb|hall|room|plate|spring|church|cathed/.test(t)) { d[366] = 1; d[367] = /room/.test(t) ? 0 : /plate/.test(t) ? 3 : /spring/.test(t) ? 4 : 1; d[368] = 0; d[373] = level; d[AT[5][3]] = 100; r.mapped.push('Reverb'); continue; }
      const cat = /trem/.test(t) ? 0 : /chor|ensem/.test(t) ? 1 : /flang/.test(t) ? 2 : /phas/.test(t) ? 3 : /wah/.test(t) ? 4 : ['overdrive', 'distortion'].includes(kind) || /drive|dist|amp/.test(t) ? 5 : /delay|echo/.test(t) ? 6 : -1; if (cat < 0 || next > 1) { r.dropped.push(`Effect ${x2.type || key}`); continue; }
      const at = FX_AT[next++]; d.fill(64, at + 7, at + 22); d[at] = 1; d[at + 2] = 1; d[at + 4] = cat; d[at + 5] = 0; d[at + 6] = 0; for (const i of [10, 11, 12]) d[at + i] = cat === 5 ? 64 : d[at + i]; if (cat === 6) { d[at + 10] = 0; d[at + 13] = level; } else { d[at + 7] = level; d[at + 8] = Number.isFinite(x2.rate) ? clamp(127 * x2.rate, 0, 127) : 64; d[at + 9] = cat === 0 ? 1 : 64; d[at + (cat < 2 ? 11 : 12)] = cat === 5 ? 64 : 0; } d[AT[5][2]] = next > 1 ? 4 : 2; r.approximated.push(`Effect ${x2.type || key}`);
    }
    return { data: clean(d), report: tidy(r) };
  },
};

const dx = dxTranslator({ model: "Legend '70s", init: () => { const v = toDx(initFm()); return v; }, extraOf: () => ({}) });
export const fmPart = {
  toCommon(d) { const c = dx.toCommon(toDx(d)); return { ...c, name: nameOf(d, FM_NAME, 10), extra: { ...c.extra, legend70s: toBase64(Uint8Array.from(d.slice(155, FM_SIZE))) } }; },
  fromCommon(c, base) { const part = base?.[FM_SIZE] ?? 0, { data, report } = dx.fromCommon(c), d = fromDx(data, initFm('INIT VOICE', part)); if (c?.name) setName(d, c.name, FM_NAME, 10, 32); const x = c?.extra?.legend70s; if (x) d.set(fromBase64(x).slice(0, 5), 155); return { data: d, report }; },
};
export { NAME };
