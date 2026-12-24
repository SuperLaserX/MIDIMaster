// Presets of the E-mu Proteus 2000 family <-> the shared model (core/mainlib/common.js).
//
// A preset is up to four layers, each an instrument (a sample from a sound ROM) with its own filter, two LFOs, three envelopes and 24
// cords. Sounding layers become oscillators; filter, LFOs and envelopes are those of the first. What moves pitch, cutoff and volume is
// read from the cords. The models share their numbering, so `extra` carries the whole preset (family "emu-p2k"); an instrument of a
// sound ROM the unit has not is matched by name among those it has.
//
// Assumptions: rates are fractions of 0-127, a cord of 100 is full depth; with the volume envelope at "factory" the instrument's own
// is not known and is left out. A translated sound starts from the unit's own default preset, whose first cords are the usual ones;
// what they do not have goes into the free cords 19-24.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { paramIO, tidy, placeFeatureReported, nearestName, hashBytes, clamp, effectKind, optionFeatures } from './translate-helpers.js';
import * as FW from './emu-p2k-fw.js';
import * as P from './emu-p2k-params.js';

const FAMILY = 'emu-p2k', SHAPES = { [-1]: 'sample-hold', 0: 'triangle', 1: 'sine', 2: 'saw', 3: 'square' };
const code = (list, name) => list.find(([, n]) => n === name)[0], FROM = (n) => code(FW.LAYER_FROM, n), TO = (n) => code(FW.LAYER_TO, n);
const PITCH = TO('Pitch'), CUT = TO('FiltFreq'), VOL = TO('AmpVol'), RES = TO("'FiltRes"), WHEEL = FROM('ModWhl');
const LFOS = [[FROM('Lfo1+-'), FROM('Lfo1+')], [FROM('Lfo2+-'), FROM('Lfo2+')]], AUX = [FROM('AuxEnv+'), FROM('AuxEnv+-')], FIL = [FROM('FilEnv+'), FROM('FilEnv+-')], VEL = [FROM('Vel+'), FROM('Vel+-'), FROM('Vel<')], KEY = [FROM('Key+'), FROM('Key+-')];
const KINDS = { LPF: 'lpf', HPF: 'hpf', BPF: 'bpf' };
/** A filter's text as the shared model's type and slope; null where it has none (EQs, vowels, phasers...). */
const kindOf = (name) => { const m = / (\d+) (LPF|HPF|BPF)$/.exec(name); return m && { type: KINDS[m[2]], slope: 6 * Number(m[1]) }; };
const FILTERS = FW.FILTERS.map(([v, n]) => [v, n, kindOf(n)]).filter(([, , k]) => k);
const u = (v, max = 127) => Math.max(0, Math.min(1, v / max)), plain = (name) => String(name ?? '').replace(/^.{3}:/, '');
const isDelay = (n) => /Delay$/.test(FW.FXA[n] ?? '') || /^(Multitap|3 Tap)/.test(FW.FXA[n] ?? '');

export function p2kTranslator(M, params) {
  const layoutNow = () => M.known();
  const instruments = () => layoutNow().roms.flatMap((r) => (Array.isArray(r.instruments) ? r.instruments.map((name, n) => [P.ref(r.id, n), plain(name)]) : []));
  const nameOf = (rom, n) => plain(layoutNow().roms.find((r) => r.id === rom)?.instruments?.[n]) || null;
  const features = () => optionFeatures('osc-wave', instruments(), M.id);

  function instrument(id, what, r, choices, key) {
    const text = String(id).replace(/^(rom|sample):/, ''), rom = text !== String(id), feats = features();
    if (!feats.length) { r.dropped.push(`${what} ${text} (the unit's instruments are not known yet: connect it)`); return null; }
    const own = feats.find((f) => f.label.toLowerCase() === text.toLowerCase());
    if (own) { r.mapped.push(what); return own.value; }
    const near = rom ? nearestName(text, feats.map((f) => f.label)) : -1, list = near >= 0 ? feats.map((f, i) => (i === near ? { ...f, id: f.id ?? 'relative' } : f)) : feats;
    return placeFeatureReported(r, choices, what, 'osc-wave', id, list, near >= 0 ? list[near].id : 'saw', { param: key });
  }

  function keep(c, d, r, choices) {
    const from = fromBase64(c.extra.preset); d.set(from.subarray(0, d.length));
    r.mapped.push(`all values (same family: ${c.extra.model})`);
    if (!!M.a2k !== (c.extra.model === 'emu-audity2000')) { const fit = P.fitPreset(M, d); if (fit.some((x, i) => x !== d[i])) { d.set(fit); r.dropped.push('What only the other unit has (some cords, wider transpositions, post-delay)'); } }
    const roms = layoutNow().roms, has = (rom, n) => { const x = roms.find((q) => q.id === rom); return !!x && n < (x.instruments?.length ?? 0); };
    for (let k = 0; k < P.LAYERS; k++) {
      const n = P.pv(d, 1409, k), rom = P.pv(d, 1439, k); if (has(rom, n) || (!n && P.pv(d, 1410, k) <= -96)) continue;
      const v = instrument(`rom:${c.extra.names?.[k] ?? `${rom}/${n}`}`, `Layer ${k + 1} instrument`, r, choices, `l${k + 1}.1409`); if (v !== null) { P.setPv(d, 1439, P.refRom(v), k); P.setPv(d, 1409, P.refNum(v), k); }
    }
    for (const [i, num, rom] of [[1, 1281, 1299], [2, 1290, 1300]]) if (c.extra.model !== M.id && P.pv(d, num) >= 0) { P.setPv(d, num, P.OFF); r.dropped.push(`Link ${i} (a preset number of the other unit, ROM ID ${P.pv(d, rom)})`); }
  }

  const sounding = (d) => [0, 1, 2, 3].filter((k) => P.pv(d, 1410, k) > -96 && nameOf(P.pv(d, 1439, k), P.pv(d, 1409, k)) !== null || (P.pv(d, 1410, k) > -96 && P.pv(d, 1409, k) > 0));

  function toCommon(d) {
    const on = sounding(d), f = on[0] ?? 0, v = (n, k = f) => P.pv(d, n, k);
    const cords = Array.from({ length: P.CORDS }, (_, i) => [v(1921 + 3 * i), v(1922 + 3 * i), v(1923 + 3 * i)]);
    const amount = (from, to) => Math.max(-1, Math.min(1, cords.reduce((a, [s, t, x]) => a + (from.includes(s) && t === to ? x / 100 : 0), 0)));
    const env = (b, lv) => ({ attack: u(v(b) + v(b + 6), 254), decay: u(v(b + 2) + v(b + 8), 254), sustain: lv ? u(Math.abs(v(b + 9)), 100) : 0, release: u(v(b + 4) + v(b + 10), 254) });
    const cut = kindOf(FW.FILTERS.find(([x]) => x === v(1537))?.[1] ?? ''), solo = v(1437), bend = v(1431), fxA = P.pv(d, 1153), fxB = P.pv(d, 1160), send = (l) => Math.max(...l.map((n) => P.pv(d, n))) / 100;
    return {
      model: COMMON_MODEL, kind: 'patch', name: P.presetName(d).replace(/^...:/, '').trim(),
      voice: { mode: !solo ? 'poly' : solo === 1 ? 'mono' : 'legato', portamento: { on: v(1432) > 0, time: u(v(1432)) }, ...(bend >= 0 ? { bendUp: bend, bendDown: bend } : {}) },
      osc: on.map((k) => { const name = nameOf(P.pv(d, 1439, k), P.pv(d, 1409, k)), id = name && optionFeatures('osc-wave', [[0, name]], M.id)[0].id; return { on: true, wave: id ?? `rom:${name ?? `${P.pv(d, 1439, k)}/${P.pv(d, 1409, k)}`}`, coarse: P.pv(d, 1425, k), fine: Math.round((P.pv(d, 1426, k) / 64) * 100), level: u(P.pv(d, 1410, k) + 48, 58) }; }),
      pitch: { lfo1: amount(LFOS[0], PITCH), lfo2: amount(LFOS[1], PITCH), envDepth: amount(AUX, PITCH), env: { attack: env(1820).attack, decay: env(1820).decay }, target: 'osc1+2' },
      ...(cut ? { filter: { ...cut, cutoff: u(v(1538), 255), resonance: u(v(1539)), keyTrack: amount(KEY, CUT), envDepth: amount(FIL, CUT), lfo1: amount(LFOS[0], CUT), lfo2: amount(LFOS[1], CUT), env: env(1807, true) } } : {}),
      amp: { level: on.length ? 1 : 0, lfo1: amount(LFOS[0], VOL), lfo2: amount(LFOS[1], VOL), pan: on.every((k) => !P.pv(d, 1411, k)) ? 'off' : 'manual', ...(v(1793) ? { env: env(1794, true) } : {}) },
      lfo: [1665, 1670].map((b) => ({ wave: SHAPES[v(b + 1)] ?? 'triangle', rate: v(b) < 0 ? 0.4 : u(v(b)), fade: v(b + 2) < 0 ? 0.4 : u(v(b + 2)) })),
      effects: {
        ...(fxA && send(P.SENDS_A) ? { [isDelay(fxA) ? 'delay' : 'reverb']: { type: FW.FXA[fxA], time: u(P.pv(d, 1154), 90), level: send(P.SENDS_A) } } : {}),
        ...(fxB && send(P.SENDS_B) ? { modulation: { type: FW.FXB[fxB], level: send(P.SENDS_B) } } : {}),
      },
      velocity: { on: true, depths: Object.fromEntries([['level', amount(VEL, VOL)], ...(cut ? [['cutoff', amount(VEL, CUT)]] : [])].filter(([, x]) => x)) },
      extra: { family: FAMILY, model: M.id, names: [0, 1, 2, 3].map((k) => nameOf(P.pv(d, 1439, k), P.pv(d, 1409, k))), preset: toBase64(d), match: hashBytes(d) },
    };
  }

  function fromCommon(c, base) {
    const d = Uint8Array.from(base), r = emptyReport(), choices = [], { set } = paramIO(params, r);
    if (c.extra?.family === FAMILY && c.extra.preset) { keep(c, d, r, choices); return { data: d, report: tidy(r), choices }; }
    d.set(P.initPreset(M)); if (c.name) P.setPresetName(d, `${c.kind === 'rhythm' ? 'kit' : 'syn'}:${c.name}`);
    const p = (n, v, what) => set(d, `p${n}`, v, what), L = (k, n, v, what) => set(d, `l${k + 1}.${n}`, v, what), s = (x, max = 100) => clamp((x ?? 0) * max, -max, max);
    [...P.SENDS_A, ...P.SENDS_B].forEach((n) => p(n, 0)); p(915, 0); p(918, 0); p(931 + 2, 0); p(943 + 2, 0); // (controllers A and D at 0: the default's cords open the filter with A; its B and C cords add to the effects)
    if (c.kind === 'rhythm') {
      const feats = features(), kit = feats.find((f) => /kit|drum/i.test(f.label)) ?? feats[0]; L(0, 1537, 127);
      if (kit) { set(d, 'l1.1409', kit.value); r.approximated.push(`Drum kit → ${kit.label}`); choices.push({ what: 'Drum kit', wanted: c.name || 'drum kit', kind: 'osc-wave', id: 'rom:drums', options: feats.map((f) => [f.value, f.label]), suggested: kit.value, param: 'l1.1409' }); }
      r.dropped.push('The drums\' own sounds and settings (the unit has ready-made kits)');
      return { data: d, report: tidy(r), choices };
    }
    const v = c.voice || {}, a = c.amp || {}, ph = c.pitch || {}, fl = c.filter, bal = c.mix?.balance ?? 0, on = (c.osc || []).filter((o) => o && o.on !== false), list = on.slice(0, P.LAYERS);
    if (on.length > P.LAYERS) r.dropped.push('Oscillators beyond four');
    if (!list.length) list.push({ wave: 'saw' });
    list.forEach((o, k) => {
      const w = instrument(o.wave || 'saw', `Layer ${k + 1} instrument`, r, choices, `l${k + 1}.1409`); if (w !== null) L(k, 1409, w);
      let coarse = typeof o.coarse === 'number' ? Math.round(o.coarse) : 0;
      if (typeof o.coarse === 'string') { coarse = o.coarse === 'wide+' ? 24 : -24; r.approximated.push(`Oscillator ${k + 1} range ${o.coarse} → two octaves`); }
      coarse += clamp((v.octave ?? 0) * 12, -24, 24);
      if (Math.abs(coarse) > 36) r.approximated.push(`Oscillator ${k + 1} pitch beyond three octaves: clipped`);
      L(k, 1425, clamp(coarse, -36, 36), 'Pitch'); L(k, 1426, clamp(((o.fine ?? 0) / 100) * 64, -63, 63));
      const lev = (o.level ?? (k === 1 ? Math.min(1, 1 + bal) : k ? 1 : Math.min(1, 1 - bal))) * (a.level ?? 1); L(k, 1410, lev <= 0 ? -96 : clamp(lev * 58 - 48, -48, 10), 'Levels');
      voice(k);
    });
    function voice(k) {
      if (a.env) { L(k, 1793, 1); stages(1794, a.env, true); r.mapped.push('Amplifier envelope'); }
      function stages(b, e, held) { [[0, e.attack], [2, e.decay], [4, e.release ?? 0]].forEach(([i, x]) => { const t = clamp((x ?? 0) * 254, 0, 254); L(k, b + i, Math.min(127, t)); L(k, b + 6 + i, Math.max(0, t - 127)); }); const sus = held ? clamp((e.sustain ?? 1) * 100, 0, 100) : 0; [[1, 100], [7, 100], [3, clamp((100 + sus) / 2, 0, 100)], [9, sus], [5, 0], [11, 0]].forEach(([i, x]) => L(k, b + i, x)); if ((e.decay ?? 0) * 254 <= 127) L(k, b + 3, sus); }
      if (v.mode && v.mode !== 'poly') { L(k, 1437, v.mode === 'legato' ? 2 : 1); r.mapped.push('Voice mode'); if (v.mode === 'unison') r.approximated.push('unison → solo mode'); }
      if (v.portamento?.on) L(k, 1432, clamp((v.portamento.time ?? 0.3) * 127, 1, 127), 'Portamento');
      if (typeof v.bendUp === 'number') { L(k, 1431, clamp(Math.abs(v.bendUp), 0, 12), 'Bend range'); if (typeof v.bendDown === 'number' && Math.abs(v.bendDown) !== Math.abs(v.bendUp)) r.dropped.push('Another bend range down'); }
      const cord = (from, to, x, what) => {
        const at = Array.from({ length: P.CORDS }, (_, i) => i), get = (i, n) => P.pv(d, 1921 + n + 3 * i, k);
        const i = at.find((q) => get(q, 0) === from && get(q, 1) === to) ?? (x ? at.find((q) => q >= 18 && !get(q, 0)) : undefined);
        if (i === undefined) { if (x) r.dropped.push(`${what} (no free cord)`); return; }
        L(k, 1921 + 3 * i, from); L(k, 1922 + 3 * i, to); L(k, 1923 + 3 * i, s(x)); if (x) r.mapped.push(what);
      };
      [1665, 1670].forEach((b, n) => {
        const l = c.lfo?.[n]; if (!l) return; const shape = Object.entries(SHAPES).find(([, x]) => x === l.wave)?.[0];
        if (l.wave) { L(k, b + 1, shape ?? 0, shape === undefined ? undefined : `LFO ${n + 1} shape`); if (shape === undefined) r.approximated.push(`LFO ${n + 1} ${l.wave} → triangle`); }
        if (l.rate !== undefined) L(k, b, clamp(l.rate * 127, 0, 127), `LFO ${n + 1} rate`); L(k, b + 2, clamp((l.fade ?? 0) * 127, 0, 127));
        cord(LFOS[n][0], PITCH, ph[`lfo${n + 1}`], `LFO ${n + 1} to pitch`); cord(LFOS[n][0], VOL, a[`lfo${n + 1}`], `LFO ${n + 1} to volume`); cord(LFOS[n][0], CUT, fl?.[`lfo${n + 1}`], `LFO ${n + 1} to the filter`);
      });
      if (ph.envDepth) { cord(AUX[1], PITCH, ph.envDepth, 'Pitch envelope'); stages(1820, ph.env ?? {}, false); }
      const vel = c.velocity?.on === false ? {} : c.velocity?.depths ?? { level: 0.4 };
      cord(VEL[2], VOL, vel.level, 'Velocity to the level');
      if (!fl) { L(k, 1537, 127); return; }
      const want = fl.type ?? 'lpf', slope = fl.slope ?? 24, best = [...FILTERS].sort((x, y) => (x[2].type !== want) - (y[2].type !== want) || Math.abs(x[2].slope - slope) - Math.abs(y[2].slope - slope))[0];
      L(k, 1537, best[0]); if (best[2].type === want && best[2].slope === slope) r.mapped.push('Filter'); else r.approximated.push(`Filter ${want} ${slope} dB → ${best[1]}`);
      L(k, 1538, clamp((fl.cutoff ?? 1) * 255, 0, 255), 'Cutoff'); L(k, 1539, clamp((fl.resonance ?? 0) * 127, 0, 127), 'Resonance');
      cord(KEY[0], CUT, fl.keyTrack, 'Filter key track'); cord(FIL[1], CUT, fl.envDepth, 'Filter envelope'); if (fl.env) stages(1807, fl.env, true); cord(VEL[1], CUT, vel.cutoff, 'Velocity to the filter');
    }
    for (const [k, e] of Object.entries(c.effects || {})) {
      if (!e || e.on === false || (e.level ?? 1) <= 0) continue;
      const kind = k === 'reverb' || k === 'delay' ? k : effectKind(e.type), A = kind === 'reverb' || kind === 'delay', names = A ? FW.FXA : FW.FXB, own = names.indexOf(e.type);
      const alg = own > 0 ? own : A ? (kind === 'delay' ? 7 : 4) : { chorus: 1, flanger: 8, phaser: 8, distortion: 28, vibrato: 27 }[kind];
      const at = A ? 1153 : 1160, sends = A ? 1157 : 1164;
      if (!alg || P.pv(d, sends)) { r.dropped.push(`Effect ${e.type ?? k}`); continue; }
      p(at, alg); (A ? FW.FXA_START : FW.FXB_START)[alg - 1].forEach((x, i) => p(at + 1 + i, x)); if (A && e.time !== undefined) p(1154, clamp(e.time * 90, 0, 90)); p(sends, clamp((e.level ?? 0.3) * 100, 1, 100));
      if (own > 0) r.mapped.push(`Effect ${e.type}`); else r.approximated.push(`Effect ${e.type ?? k} → ${names[alg]}`);
    }
    if (c.osc?.some((o) => o?.sync)) r.dropped.push('Oscillator sync');
    if (c.osc?.some((o) => o?.pulseWidth !== undefined || o?.pwmDepth)) r.dropped.push('Pulse width');
    if (c.mix?.ring || c.mix?.crossMod) r.dropped.push('Ring / cross modulation');
    if (c.tone && (c.tone.bass || c.tone.treble)) r.dropped.push('Tone (bass/treble)');
    if (c.controller?.depths && Object.keys(c.controller.depths).length) r.dropped.push('Controller depths');
    return { data: d, report: tidy(r), choices };
  }
  return { toCommon, fromCommon };
}
