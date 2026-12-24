// Programs and setups of the Alesis Ion, the Alesis Micron and the Akai Miniak <-> the shared synth model
// (core/mainlib/common.js), and between the three: they hold the same bytes, so a program of one goes to another whole, except
// for what the other has not (carry()).
//
// Three oscillators (sine, triangle to saw, pulse), two filters side by side, envelope 1 for the level, 2 for the filters and 3
// for the modulation; LFOs, velocity and envelope 3 work by the twelve modulation slots. The shared model has one filter: the
// louder one. Times are taken on their own logarithmic scale (0.5 ms to 30 s), LFO rates as 0.0076 to 25 Hz.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { categoryFromName } from '../../core/mainlib/categories.js';
import { paramIO, tidy, clamp, optionFeatures, placeFeatureReported, effectKind, hashBytes } from './translate-helpers.js';
import { PROGRAM_SIZE, SLOTS, CATEGORY_AT, NAME2_AT, topFreq, setFx1, setFx2 } from './alesis-ion-params.js';
import { putName, nameAt } from './alesis-ion-common.js';

const FAMILY = 'alesis-ion';
const WAVES = [[0, 'Sine'], [1, 'Saw'], [2, 'Square']], LFO_WAVES = [[0, 'Sine'], [2, 'Triangle'], [4, 'Saw'], [6, 'Square'], [16, 'Sample & Hold']];
const FILTERS = { 0: ['lpf', 24], 1: ['lpf', 24], 2: ['lpf', 12], 3: ['bpf', 12], 4: ['hpf', 12], 5: ['lpf', 24], 6: ['lpf', 18], 7: ['lpf', 24], 8: ['lpf', 48], 9: ['bpf', 24], 10: ['bpf', 36], 17: ['bpf', 24], 18: ['hpf', 24] };
const LFO1 = 12, LFO2 = 20, SH = 28, ENV3 = 11, PITCH = 1, SHAPE = 8, CUT = [27, 31]; // numbers of sources and destinations
const FX_NAMES = [null, 'Phaser', 'String Phaser', 'Flanger', 'Thru Zero Flanger', 'Chorus', 'Vocoder', 'Slap-back Delay'], FX2_NAMES = [null, 'Delay', 'Stereo Delay', 'Split Delay', 'Hall Reverb', 'Plate Reverb', 'Room Reverb'];
const CATEGORY = { 2: 'synth-bass', 3: 'hard-lead', 4: 'soft-pad', 5: 'strings', 6: 'synth-brass', 7: 'keyboards', 8: 'other-synth', 9: 'drums', 10: 'synth-fx' };
const OF_CATEGORY = [[/bass/, 2], [/lead/, 3], [/pad|vox/, 4], [/string|orchestra/, 5], [/brass|sax|wind|flute/, 6], [/piano|key|organ|bell|mallet|accordion/, 7], [/drum|percussion|beat/, 9], [/fx|hit/, 10]];
export const categoryNumber = (id) => OF_CATEGORY.find(([re]) => re.test(id ?? ''))?.[1] ?? 8;
const unit = (x) => Math.max(0, Math.min(1, x || 0)), both = (x) => Math.max(-1, Math.min(1, x || 0));
const RANGE = Math.log(3277), hertz = (v) => 0.01 * 10 ** ((5 * v) / 1023);
const rateTo = (v) => unit(1 + Math.log(hertz(v) / 25) / RANGE), rateFrom = (u) => clamp((Math.log10((25 * Math.exp((unit(u) - 1) * RANGE)) / 0.01) * 1023) / 5, 0, 1023);

/** Bytes that only one of the two families uses: [from, to). */
const OWN = [[0x17, 0x18], [0x5b, 0x5f], [0x63, 0x66], [0x87, 0x8c], [0x9d, 0xa2], [0x112, 0x113], [0x121, 0x13b]];

/** unit: 'ion', 'micron' or 'miniak'; model: its programModel; parts(d), build(parts, base): the setup side (alesis-ion.js, alesis-micron-common.js). */
export function ionTranslator({ unit: kind, model, id, title, getName, setName, setup }) {
  const ion = kind === 'ion', { get } = paramIO(model.params);
  /** A program of one of the three as this unit takes it. */
  function carry(from, sender, r) {
    const d = Uint8Array.from(from), other = sender === 'ion';
    r.mapped.push('the whole program');
    if (other === ion) { if (sender !== kind) r.approximated.push('Sources "M1/M2" are the sliders or wheels of each unit'); return d; }
    const start = model.init(), { set } = paramIO(model.params, r);
    for (const [a, b] of OWN) d.set(start.subarray(a, b), a);
    if (ion) {
      if (from[0x122]) r.dropped.push(`Effect 2 (${FX2_NAMES[from[0x122]] ?? from[0x122]})`);
      if (from[0x122] && from[0x121]) r.approximated.push('Balance of the effects');
      r.dropped.push('Category and knobs x, y, z');
      for (const o of ['o1', 'o2', 'o3']) set(d, `${o}.fine`, get(d, `${o}.fine`)); // the same pitch, Fine on the side of the semitone
      for (const f of ['f1', 'f2']) if (get(d, `${f}.freq`) > topFreq(get(d, `${f}.type`))) { set(d, `${f}.freq`, topFreq(get(d, `${f}.type`))); r.approximated.push('Filter frequency: 20 kHz at most with this filter'); }
      for (const l of ['l1', 'l2', 'sh']) { const v = get(d, `${l}.reset`); if (v > 4) { set(d, `${l}.reset`, v - 3); r.approximated.push('LFO reset "legato" → "key"'); } }
    } else {
      if (d[0x117] === 7) { const time = d[0x119], regen = d[0x11a]; setFx1(d, 0, kind); d[0x11f] = 1; setFx2(d, 1); set(d, 'fz.1', time); set(d, 'fz.2', regen); set(d, 'fx.bal', 50); r.approximated.push('Slap-back → delay mono'); }
      if (((from[0x9f] >> 6) & 3) !== 1) r.dropped.push('Arpeggiator: on this unit a pattern of a setup');
      d[CATEGORY_AT] = categoryNumber(categoryFromName(nameAt(d, 0))?.id);
      putName(d, NAME2_AT, nameAt(d, 0), 16);
    }
    return d;
  }

  /** The strongest slot that leads one of `sources` to `dst`: { source, depth }. */
  const slot = (d, dsts, from, to) => { let best = null; for (let i = 1; i <= SLOTS; i++) { const s = get(d, `m${i}.src`), l = get(d, `m${i}.lvl`) / 1000; if (s >= from && s <= to && dsts.includes(get(d, `m${i}.dst`)) && l && Math.abs(l) > Math.abs(best?.depth ?? 0)) best = { source: s, dst: get(d, `m${i}.dst`), depth: l }; } return best; };
  function toCommon(d) {
    const env = (k) => ({ attack: get(d, `e${k}.a`) / 255, decay: get(d, `e${k}.d`) / 255, sustain: unit(get(d, `e${k}.s`) / 100), release: Math.min(255, get(d, `e${k}.r`)) / 255 });
    const osc = [0, 1, 2].map((i) => {
      const o = `o${i + 1}`, w = get(d, `${o}.wave`), shape = get(d, `${o}.shape`), pwm = slot(d, [SHAPE + i], LFO1, SH);
      return { on: get(d, `x.${o}`) > 0, wave: ['sine', Math.abs(shape) > 33 ? 'saw' : 'triangle', 'square'][w] ?? 'saw', coarse: 12 * get(d, `${o}.oct`) + get(d, `${o}.semi`), fine: get(d, `${o}.fine`) / 10, ...(w === 2 ? { pulseWidth: 0.5 - shape / 200, pwmDepth: unit(Math.abs(pwm?.depth ?? 0)) } : {}), ...(i === 1 ? { sync: ion ? get(d, 'y.on') === 0 : get(d, 'y.on') > 0 } : {}) };
    });
    if (!osc[2].on) osc.pop();
    const f = get(d, 'l.f2') > get(d, 'l.f1') ? 1 : 0, id2 = `f${f + 1}`, [type, slope] = FILTERS[get(d, `${id2}.type`)] ?? ['lpf', 24];
    const follow = f && d[0x4b] ? clamp(get(d, 'f1.freq') + 1.023 * get(d, 'f2.off'), 0, 1023) : get(d, `${id2}.freq`);
    const pitch = [slot(d, [PITCH, 2, 3, 4], LFO1, LFO1 + 7), slot(d, [PITCH, 2, 3, 4], LFO2, LFO2 + 7)], cut = [slot(d, [CUT[f]], LFO1, LFO1 + 7), slot(d, [CUT[f]], LFO2, LFO2 + 7)];
    const e3 = slot(d, [PITCH, 2, 3, 4], ENV3, ENV3), wave = (n) => { let s = null; for (let i = 1; i <= SLOTS; i++) { const x = get(d, `m${i}.src`) - [LFO1, LFO2][n]; if (x >= 0 && x < 8 && get(d, `m${i}.lvl`)) { s = x; break; } } return ['sine', 'triangle', 'saw', 'square'][(s ?? 0) >> 1]; };
    const v1 = get(d, 'x.o1'), v2 = get(d, 'x.o2'), one = get(d, 'fx.type'), two = ion ? 0 : get(d, 'fz.type'), mix = ion ? (get(d, 'fx.mix') + 100) / 200 : (get(d, 'fx.mix') + 50) / 100, bal = ion ? 0 : (get(d, 'fx.bal') + 50) / 100, effects = {};
    if (one && mix) effects[one === 7 ? 'delay' : 'modulation'] = { type: FX_NAMES[one], level: unit(ion || !two ? mix : mix * Math.min(1, 2 * (1 - bal))) };
    if (two && mix) effects[two < 4 ? 'delay' : 'reverb'] = { type: FX2_NAMES[two], level: unit(one ? mix * Math.min(1, 2 * bal) : mix) };
    return {
      model: COMMON_MODEL, kind: 'patch', name: getName(d),
      voice: { mode: !get(d, 'v.poly') ? (get(d, 'e1.reset') ? 'legato' : 'mono') : (ion ? get(d, 'v.unison') === 0 : get(d, 'v.unison') > 0) ? 'unison' : 'poly', portamento: { on: ion ? get(d, 'p.on') === 0 : get(d, 'p.on') > 0, time: get(d, 'p.time') / 127 }, bendUp: get(d, 'o1.bend'), bendDown: get(d, 'o1.bend'), unisonDetune: get(d, 'v.detune') },
      osc,
      mix: { balance: v1 + v2 ? (v2 - v1) / Math.max(v1, v2) : 0, ring: get(d, 'x.ring') / 100, crossMod: get(d, 'f.level') / 1000 },
      pitch: { lfo1: both(pitch[0]?.depth), lfo2: both(pitch[1]?.depth), envDepth: both(e3?.depth), env: { attack: env(3).attack, decay: env(3).decay }, target: e3?.dst === 2 ? 'osc1' : e3?.dst === 3 ? 'osc2' : 'osc1+2' },
      filter: { type, slope, cutoff: get(d, `${id2}.type`) ? follow / 1023 : 1, resonance: get(d, `${id2}.res`) / 100, keyTrack: both(get(d, `${id2}.key`) / 100), envDepth: both(get(d, `${id2}.env`) / 100), lfo1: both(cut[0]?.depth), lfo2: both(cut[1]?.depth), env: env(2) },
      amp: { level: get(d, 'd.pgm') / 100, lfo1: both(slot(d, [49, 52], LFO1, LFO1 + 7)?.depth), lfo2: both(slot(d, [49, 52], LFO2, LFO2 + 7)?.depth), env: env(1), pan: get(d, `n.${id2}`) ? 'manual' : 'off' },
      lfo: [0, 1].map((n) => ({ wave: wave(n), rate: rateTo(get(d, `l${n + 1}.rate`)), fade: 0 })),
      effects,
      velocity: { on: get(d, 'e1.v') > 0, depths: {} },
      extra: { family: FAMILY, model: id, unit: kind, patch: toBase64(d), match: hashBytes(d.subarray(16, 0x117)), secondFilter: Math.min(get(d, 'l.f1'), get(d, 'l.f2')) > 0 },
    };
  }

  function fromCommon(c, base) {
    const r = emptyReport(), mine = c?.extra?.family === FAMILY && c.extra.patch ? fromBase64(c.extra.patch) : null;
    if (mine?.length === PROGRAM_SIZE) return { data: carry(mine, c.extra.unit, r), report: tidy(r) };
    const d = model.init(), { set } = paramIO(model.params, r), choices = [];
    if (base?.length === PROGRAM_SIZE) setName(d, getName(base));
    if (typeof c?.name === 'string' && c.name) setName(d, c.name);
    if (!ion) d[CATEGORY_AT] = categoryNumber(categoryFromName(getName(d))?.id);
    let slots = 0;
    const lead = (src, dst, depth, what) => { if (!depth) return; if (slots === SLOTS) { r.dropped.push(what); return; } slots++; set(d, `m${slots}.src`, src); set(d, `m${slots}.dst`, dst); set(d, `m${slots}.lvl`, both(depth) * 1000, what); set(d, `m${slots}.off`, 0); };
    const v = c.voice || {}, mono = v.mode === 'mono' || v.mode === 'legato';
    set(d, 'v.poly', mono ? 0 : 1, v.mode ? 'Voices' : undefined);
    if (v.mode === 'legato') for (const e of ['e1', 'e2', 'e3']) set(d, `${e}.reset`, 1);
    if (v.mode === 'unison') { set(d, 'v.unison', ion ? 0 : 2); if (ion) set(d, 'v.voices', 1); set(d, 'v.detune', clamp(v.unisonDetune ?? 10, 0, 100), 'Unison'); r.approximated.push('Unison with 4 voices a key'); }
    if (v.portamento) { set(d, 'p.on', v.portamento.on ? (ion ? 0 : 2) : ion ? 1 : 0, 'Portamento'); set(d, 'p.time', unit(v.portamento.time) * 127); }
    if (v.bendUp !== undefined || v.bendDown !== undefined) { const b = Math.abs(v.bendUp ?? v.bendDown); for (const o of ['o1', 'o2', 'o3']) set(d, `${o}.bend`, Math.min(12, b), 'Pitch bend'); if (b > 12) r.approximated.push('Pitch bend: 12 semitones at most'); if (v.bendDown !== undefined && Math.abs(v.bendDown) !== b) r.approximated.push('Pitch bend down: as far as up'); }
    // oscillators
    const list = c.osc || [], octave = 12 * (v.octave || 0), feats = optionFeatures('osc-wave', WAVES, id);
    ['o1', 'o2', 'o3'].forEach((o, i) => {
      const s = list[i];
      if (!s || s.on === false) { if (list.length) set(d, `x.${o}`, 0, s ? `Osc ${i + 1} off` : undefined); return; }
      const name = String(s.wave || 'saw'), tri = /^triangle/.test(name), noise = /noise/.test(name);
      const w = tri ? 1 : placeFeatureReported(r, choices, `Osc ${i + 1} wave`, 'osc-wave', name === 'pulse' ? 'square' : name, feats, 'saw', { apply: (x, val) => { if (val === null) return; model.rowOf.get(`${o}.wave`).set(x, val); model.rowOf.get(`${o}.shape`).set(x, val === 1 ? -100 : 0); } });
      set(d, `${o}.wave`, w); set(d, `${o}.shape`, w === 1 ? (tri ? 0 : -100) : w === 2 && s.pulseWidth !== undefined ? (0.5 - unit(s.pulseWidth)) * 200 : 0, tri ? `Osc ${i + 1} wave` : undefined);
      if (noise) { set(d, 'x.noise', 100, `Osc ${i + 1}: the noise source`); set(d, `x.${o}`, 0); } else set(d, `x.${o}`, 100);
      set(d, `b.${o}`, -50); if (noise) set(d, 'b.noise', -50);
      const semi = (typeof s.coarse === 'number' ? s.coarse : s.coarse === 'wide+' ? 24 : s.coarse === 'wide-' ? -24 : 0) + octave, at = clamp(semi, -43, 43), oct = Math.max(-3, Math.min(3, Math.round(at / 12)));
      if (at !== semi) r.approximated.push(`Osc ${i + 1}: 43 semitones at most`);
      set(d, `${o}.oct`, oct, `Osc ${i + 1} pitch`); set(d, `${o}.semi`, at - 12 * oct); set(d, `${o}.fine`, clamp(10 * (s.fine || 0), ion ? -995 : -999, ion ? 995 : 999));
      if (s.pwmDepth) lead(LFO2, SHAPE + i, unit(s.pwmDepth), `Osc ${i + 1} pulse width by LFO 2`);
      if (/^(rom|sample):/.test(name)) r.approximated.push(`Osc ${i + 1}: a sampled wave as an analog one`);
    });
    if (list[1]?.sync) set(d, 'y.on', ion ? 0 : 1, 'Sync');
    if (list.length > 3) r.dropped.push(`${list.length - 3} oscillator(s) beyond 3`);
    const m = c.mix || {};
    if (m.balance && list[0]?.on !== false && list[1] && list[1].on !== false) set(d, m.balance > 0 ? 'x.o1' : 'x.o2', (1 - Math.abs(m.balance)) * 100, 'Mix');
    if (m.ring) { set(d, 'x.ring', unit(m.ring) * 100, 'Ring modulator'); set(d, 'b.ring', -50); }
    if (m.crossMod) set(d, 'f.level', unit(m.crossMod) * 1000, 'FM (osc 2 to osc 1)');
    // filter 1 alone
    const f = c.filter || {}, want = Object.entries(FILTERS).filter(([k, [t]]) => k !== '0' && t === (f.type || 'lpf')).sort((a, b) => Math.abs(a[1][1] - (f.slope ?? 24)) - Math.abs(b[1][1] - (f.slope ?? 24)))[0] ?? ['1', ['lpf', 24]];
    set(d, 'f1.type', Number(want[0]), 'Filter type');
    if (f.type && f.type !== want[1][0]) r.approximated.push(`Filter ${f.type} → low pass`); else if (f.slope && f.slope !== want[1][1]) r.approximated.push(`${f.slope} dB slope → ${want[1][1]} dB`);
    set(d, 'l.f1', 100); set(d, 'l.f2', 0); set(d, 'l.pre', 0); set(d, 'n.f1', 0);
    if (f.cutoff !== undefined) set(d, 'f1.freq', Math.min(topFreq(Number(want[0])), unit(f.cutoff) * 1023), 'Filter frequency');
    if (f.resonance !== undefined) set(d, 'f1.res', unit(f.resonance) * 100, 'Resonance');
    set(d, 'f1.key', both(f.keyTrack) * 100, f.keyTrack !== undefined ? 'Filter key tracking' : undefined);
    set(d, 'f1.env', both(f.envDepth) * 100, f.envDepth !== undefined ? 'Filter envelope depth' : undefined);
    const envelope = (k, e, what) => { if (!e) return; const s = unit(e.sustain) * 100; set(d, `e${k}.a`, unit(e.attack) * 255, what); set(d, `e${k}.d`, unit(e.decay) * 255); set(d, `e${k}.s`, s); set(d, `e${k}.st`, 256); set(d, `e${k}.r`, unit(e.release ?? e.decay) * 255); };
    envelope(2, f.env, 'Filter envelope (envelope 2)'); envelope(1, c.amp?.env, 'Amp envelope (envelope 1)');
    if (c.amp?.level !== undefined) set(d, 'd.pgm', unit(c.amp.level) * 100, 'Level');
    // modulation
    const ph = c.pitch || {}, dst = ph.target === 'osc1' ? 2 : ph.target === 'osc2' ? 3 : PITCH, sources = [LFO1, LFO2], lfoFeats = optionFeatures('lfo-wave', LFO_WAVES, id);
    if (ph.envDepth) { envelope(3, { ...ph.env, sustain: 0, release: ph.env?.decay }, 'Pitch envelope (envelope 3)'); lead(ENV3, dst, ph.envDepth, 'Pitch envelope depth'); }
    (c.lfo || []).slice(0, 2).forEach((l, i) => {
      if (l?.wave) { const w = placeFeatureReported(r, choices, `LFO ${i + 1} wave`, 'lfo-wave', l.wave, lfoFeats, 'triangle', { apply: (x, val) => { if (val === null) return; for (let k = 1; k <= SLOTS; k++) { const s = model.rowOf.get(`m${k}.src`); if (s.get(x) === sources[i]) s.set(x, val === 16 ? SH : (i ? LFO2 : LFO1) + val); } } }); sources[i] = w === 16 ? SH : sources[i] + w; }
      if (l?.rate !== undefined) set(d, `${sources[i] === SH ? 'sh' : `l${i + 1}`}.rate`, rateFrom(l.rate), `LFO ${i + 1} rate`);
      if (l?.fade) r.dropped.push(`LFO ${i + 1} fade`);
    });
    for (const n of [0, 1]) { lead(sources[n], dst, ph[`lfo${n + 1}`], `Pitch by LFO ${n + 1}`); lead(sources[n], CUT[0], f[`lfo${n + 1}`], `Filter by LFO ${n + 1}`); lead(sources[n], 49, c.amp?.[`lfo${n + 1}`], `Level by LFO ${n + 1}`); }
    if (c.tone && (c.tone.bass || c.tone.treble)) r.dropped.push('Tone');
    // effects
    const used = [0, 0], level = [0, 0];
    for (const [k, e] of Object.entries(c.effects || {})) {
      if (!e || !((e.level ?? 0) > 0)) continue;
      const what = `${k} ${e.type || ''} ${effectKind(e.type || k)}`.toLowerCase(), reverb = /reverb|hall|room|plate/.test(what), delay = /delay|echo/.test(what);
      const one = reverb || delay ? (ion && delay ? 7 : 0) : /phas/.test(what) ? 1 : /flang/.test(what) ? 3 : /chorus|ensemble/.test(what) ? 5 : 0, two = ion ? 0 : reverb ? (/plate/.test(what) ? 5 : /room/.test(what) ? 6 : 4) : delay ? 1 : 0;
      if (one && !used[0]) { used[0] = one; level[0] = unit(e.level); } else if (two && !used[1]) { used[1] = two; level[1] = unit(e.level); } else { r.dropped.push(`Effect ${e.type || k}`); continue; }
      r.approximated.push(`Effect ${e.type || k}: the start values of the type`);
    }
    set(d, 'fx.type', used[0]); if (!ion) set(d, 'fz.type', used[1]);
    const top = Math.max(...level);
    set(d, 'fx.mix', ion ? 200 * top - 100 : 100 * top - 50); if (!ion && used[1]) set(d, 'fx.bal', used[0] ? 50 * (level[1] - level[0]) : 50);
    if (used[1] && used[1] < 4) { set(d, 'fz.1', 250); set(d, 'fz.2', 30); }
    if (used[1]) set(d, 'fz.3', 100);
    if (Object.keys(c.velocity?.depths || {}).length) r.dropped.push('Velocity depths');
    if (Object.keys(c.controller?.depths || {}).length) r.dropped.push('Controller depths');
    return { data: d, report: tidy(r), choices };
  }

  // ---------------------------------------------------------------- setups
  function setupToCommon(d) { return { model: COMMON_MODEL, kind: 'performance', keyMode: 'multi', name: getName(d), parts: setup.read(d), extra: { family: `${FAMILY}-setup`, model: id, unit: kind, setup: toBase64(d), match: hashBytes(d.subarray(16)) } }; }
  function setupFromCommon(c, base) {
    const r = emptyReport(), mine = c?.extra?.family === `${FAMILY}-setup` && c.extra.unit === kind && c.extra.setup ? fromBase64(c.extra.setup) : null;
    if (mine && setup.valid(mine)) { r.mapped.push('the whole setup'); return { data: Uint8Array.from(mine), report: r }; }
    const parts = (c?.parts || []).filter(Boolean), max = setup.max;
    if (parts.length > max) r.dropped.push(`${parts.length - max} part(s): a setup of the ${title} has ${max}`);
    const d = setup.build(parts.slice(0, max), base, r);
    if (typeof c?.name === 'string' && c.name) setName(d, c.name);
    if (parts.length) { r.mapped.push('on, MIDI channel, level, pan, transpose and key range of each part'); r.approximated.push(`programs left to choose (another model's numbers do not apply to the ${title})`); }
    return { data: d, report: tidy(r) };
  }
  return { toCommon, fromCommon, setupToCommon, setupFromCommon, category: (d) => (!ion && CATEGORY[d[CATEGORY_AT]]) || categoryFromName(getName(d))?.id || 'other-synth' };
}
