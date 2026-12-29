// Peavey Spectrum Synth <-> the shared synth model (core/mainlib/common.js): two or four waves, a filter and an amplifier with their own
// envelopes for each pair, LFO 1 for the pitch. A program carries its own bytes in extra.sound, so it comes back as it was.
import { emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, paramIO, tidy, hashBytes, nearestName, featureChoice } from './translate-helpers.js';
import * as D from './peavey-spectrum-data.js';
import { PARAMS } from './peavey-spectrum-params.js';

const FAMILY = 'peavey-spectrumsynth', ok = (v) => typeof v === 'number' && Number.isFinite(v), io = paramIO(PARAMS), KEYBOARD = 2, LFO1 = 9, LFO2 = 10;
const SYNTH = { sine: 'sine', tri: 'triangle', saw: 'saw', ramp: 'saw', square: 'square', 'white noise': 'noise' }, LFOS = ['triangle', 'saw', 'saw', 'square', 'sample-hold'], KINDS = ['lpf', 'lpf', 'bpf', 'hpf'];
const width = (name) => (/^pwm\d+$/.test(name) ? Number(name.slice(3)) / 100 : null), WIDTHS = D.WAVES.map((n, i) => [i, n === 'square' ? 0.5 : width(n)]).filter(([, w]) => w !== null);

export function toCommon(data) {
  const d = Uint8Array.from(data), v = (k) => io.get(d, k), u = (k) => v(k) / 99, type = v('type'), p = type === 1 ? 2 : 1;
  const depth = (id, n, src) => Array.from({ length: n }, (_, i) => i + 1).reduce((s, i) => s + (v(`${id}Mod${i}`) === src ? u(`${id}Sens${i}`) : 0), 0);
  const env = (id) => ({ attack: v(`${id}Attack`) / 127, decay: Math.min(1, v(`${id}Decay`) / 127), sustain: v(`${id}Sustain`) / 127, release: Math.min(1, v(`${id}Release`) / 127) });
  const osc = (type === 0 ? [1, 2] : type === 1 ? [3, 4] : [1, 2, 3, 4]).map((n) => {
    const name = D.WAVES[v(`osc${n}Wave`)], w = width(name ?? ''), wave = w !== null ? 'square' : SYNTH[name] ?? (name ? `rom:${name}` : null);
    return { on: !!wave && v(`osc${n}Level`) > 0, ...(wave ? { wave } : {}), level: u(`osc${n}Level`), coarse: v(`osc${n}Coarse`), fine: v(`osc${n}Fine`), ...(w !== null ? { pulseWidth: w } : {}), ...(n % 2 && v(`sync${(n + 1) / 2}`) ? { sync: true } : {}) };
  });
  const f = `filter${p}`, first = `osc${2 * p - 1}`, span = Math.min(12, v(`${first}Range`)) / 12, bend = v('bend');
  return {
    model: 1, kind: 'patch', name: D.presetName(d), voice: { mode: v('solo') ? 'mono' : 'poly', bendUp: bend, bendDown: bend, ...(v('porta') ? { portamento: { on: true, time: u('portaTime') } } : {}) }, osc,
    pitch: { lfo1: depth(first, 2, LFO1) * span, lfo2: depth(first, 2, LFO2) * span },
    filter: { type: KINDS[v(`${f}Type`)] ?? 'lpf', cutoff: u(`${f}Cutoff`), resonance: u(`${f}Res`), keyTrack: depth(f, 3, KEYBOARD), envDepth: u(`${f}Env`), lfo1: depth(f, 3, LFO1), lfo2: depth(f, 3, LFO2), env: env(`fenv${p}`) },
    amp: { level: u(`volume${p}`), env: env(`aenv${p}`) },
    lfo: [1, 2].map((n) => ({ wave: LFOS[v(`lfo${n}Shape`)] ?? 'triangle', rate: u(`lfo${n}Rate`), fade: u(`lfo${n}Fade`) })),
    velocity: { on: v(`aenv${p}Vel`) !== 0 || v(`fenv${p}Vel`) !== 0 },
    extra: { family: FAMILY, model: FAMILY, sound: toBase64(d), match: hashBytes(d) },
  };
}
export function fromCommon(c) {
  const r = emptyReport(), choices = [], mine = c?.extra?.family === FAMILY && c.extra.sound ? fromBase64(c.extra.sound) : null;
  if (mine?.length === D.SIZE) { r.mapped.push('the whole program (Spectrum Synth)'); return { data: D.safe(mine), report: r, choices }; }
  const d = D.initProgram(), { set, param } = paramIO(PARAMS, r), to = (v, max = 99) => clamp((ok(v) ? v : 0) * max, 0, max), both = (v) => clamp((ok(v) ? v : 0) * 99, -99, 99);
  const all = (c?.osc ?? []).filter((o) => o && o.on !== false), used = all.slice(0, 4), pairs = used.length > 2 ? [1, 2] : [1]; if (all.length > 4) r.dropped.push('the oscillators after the fourth');
  if (pairs.length > 1) set(d, 'type', 2, 'more than two oscillators, as a layer');
  if (used.length) for (let n = 1; n <= 2 * pairs.length; n++) {
    const o = used[n - 1]; if (!o) { set(d, `osc${n}Level`, 0); continue; }
    const name = String(o.wave ?? 'saw'), rom = /^rom:/.test(name) ? name.slice(4) : null, direct = Object.keys(SYNTH).find((k) => SYNTH[k] === name);
    let i = direct ? D.WAVES.indexOf(direct) : rom ? nearestName(rom, D.WAVES) : -1, exact = !!direct || (rom !== null && D.WAVES[i] === rom);
    if (name === 'square' && ok(o.pulseWidth)) { const w = Math.min(o.pulseWidth, 1 - o.pulseWidth), best = WIDTHS.reduce((a, b) => (Math.abs(b[1] - w) < Math.abs(a[1] - w) ? b : a)); i = best[0]; exact = Math.abs(best[1] - w) < 0.03; }
    if (i < 0) i = D.WAVES.indexOf('saw');
    set(d, `osc${n}Wave`, i);
    if (exact) r.mapped.push(`the wave of oscillator ${n}`); else { r.approximated.push(`the wave ${name.replace(/^rom:/, '')} as ${D.WAVES[i]}`); choices.push(featureChoice(`the wave of oscillator ${n}`, 'osc-wave', name, param(`osc${n}Wave`).options, i, { param: `osc${n}Wave` })); }
    set(d, `osc${n}Level`, ok(o.level) ? to(Math.min(1, o.level)) : 80);
    if (ok(o.coarse)) { let x = Math.round(o.coarse); if (Math.abs(x) > 24) r.approximated.push('the pitch, moved by octaves'); while (x > 24) x -= 12; while (x < -24) x += 12; set(d, `osc${n}Coarse`, x); }
    if (ok(o.fine)) set(d, `osc${n}Fine`, clamp(o.fine, -99, 99));
    if (o.sync) set(d, `sync${(n + 1) >> 1}`, 1, 'oscillator sync'); if (o.pwmDepth) r.dropped.push('the pulse width modulation');
    if (c?.pitch?.lfo1) { set(d, `osc${n}Range`, 12); set(d, `osc${n}Mod1`, LFO1); set(d, `osc${n}Sens1`, both(c.pitch.lfo1)); if (n === 1) r.mapped.push('the vibrato'); }
  }
  if (c?.mix?.ring || c?.mix?.crossMod) r.dropped.push('ring and cross modulation');
  const envelope = (id, e, what) => { set(d, `${id}Attack`, to(e.attack, 127), what); set(d, `${id}Decay`, to(e.decay, 127)); set(d, `${id}Sustain`, to(e.sustain ?? 1, 127)); set(d, `${id}Release`, to(e.release, 127)); }, f = c?.filter;
  for (const p of pairs) {
    const id = `filter${p}`, once = (t) => (p === 1 ? t : undefined);
    if (c?.amp?.env) envelope(`aenv${p}`, c.amp.env, once('the envelope of the level')); if (ok(c?.amp?.level)) set(d, `volume${p}`, to(Math.min(1, c.amp.level)), once('the level'));
    if (c?.velocity?.on) set(d, `aenv${p}Vel`, 40);
    if (!f || !ok(f.cutoff)) continue;
    set(d, `${id}Type`, f.type === 'hpf' ? 3 : f.type === 'bpf' ? 2 : f.slope === 12 ? 0 : 1); set(d, `${id}Cutoff`, to(Math.min(1, f.cutoff)), once('the filter')); set(d, `${id}Res`, to(Math.min(1, f.resonance ?? 0)));
    if (f.envDepth) set(d, `${id}Env`, both(f.envDepth)); if (f.env) envelope(`fenv${p}`, f.env, once('the envelope of the filter'));
    [[KEYBOARD, f.keyTrack], [LFO1, f.lfo1], [LFO2, f.lfo2]].filter(([, x]) => x).forEach(([src, x], i) => { set(d, `${id}Mod${i + 1}`, src); set(d, `${id}Sens${i + 1}`, both(clamp(x * 99, -99, 99) / 99)); });
  }
  if (c?.velocity?.on) r.approximated.push('the velocity, on the level'); if (c?.pitch?.envDepth) r.dropped.push('the envelope of the pitch');
  (c?.lfo ?? []).slice(0, 2).forEach((l, i) => { if (!l) return; const w = LFOS.indexOf(l.wave === 'sine' ? 'triangle' : l.wave); if (l.wave === 'sine') r.approximated.push('the LFO wave sine as TRI'); if (w >= 0) set(d, `lfo${i + 1}Shape`, w); if (ok(l.rate)) set(d, `lfo${i + 1}Rate`, to(Math.min(1, l.rate)), `LFO ${i + 1}`); set(d, `lfo${i + 1}Amount`, 99); if (ok(l.fade)) set(d, `lfo${i + 1}Fade`, to(Math.min(1, l.fade))); });
  const v = c?.voice; if (ok(v?.bendUp)) set(d, 'bend', clamp(v.bendUp, 0, 24), 'the bend range'); if (['mono', 'legato', 'unison'].includes(v?.mode)) set(d, 'solo', 1, 'one note at a time');
  if (v?.portamento?.on) { set(d, 'porta', 1, 'the portamento'); set(d, 'portaTime', to(Math.min(1, v.portamento.time ?? 0.2))); }
  if (Object.values(c?.effects ?? {}).some((x) => x?.level)) r.dropped.push('the effects: the unit has none');
  return { data: d, report: tidy(r), choices };
}
