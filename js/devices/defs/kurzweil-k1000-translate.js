// K1000 family programs <-> the shared model of the Head Library (core/mainlib/common.js).
//
// Each layer becomes an oscillator: its sound file, pitch and level; the first layer gives the amplifier's envelope, the vibrato
// (LFO 1 to pitch, LFO 2 to volume) and the effect. These units have no filter: a sound from elsewhere gets a sawtooth or square wave
// as bright as its filter lets through. A program goes along whole (family "kurzweil-k1000"); another model of the family that
// lacks a sound file gets the nearest by name.
//
// Assumptions: times and rates are places on the unit's own scales (0 to 1), 0 dB is full level, a depth of 100 ct or 24 dB is 1.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, hashBytes, nearestName, tidy, effectKind, featureChoice } from './translate-helpers.js';
import { NAMES } from './kurzweil-k1000-names.js';
import { PARAMS } from './kurzweil-k1000-data.js';
import {
  T, readObject, objectBytes, nameOf, setName, layers, layerAt, get, set, moduleAt, addModule, addSegment, segments, newLayer, chooseEffect, effectPage, parse, lengthOf,
} from './kurzweil-k1000-model.js';

const FAMILY = 'kurzweil-k1000', SF = 0x46;
const SYNTH = { saw: ['Sawtooth'], square: ['Square Wave', '1/3 Wid Pulse'], pulse: ['1/3 Wid Pulse', 'Square Wave'], sine: ['Sine Wave'], triangle: ['Sine Wave'], noise: ['High Noise', 'Sawtooth'] };
const DULL = { saw: [['VDull Saw', 'VDull Sawth'], ['Dull Sawtooth'], ['SliteDull Saw', 'Slt Dull Saw'], ['Sawtooth']], square: [['Sine Wave'], ['SliteDull Sqr', 'Slt Dull Sqr'], ['Square Wave']] };
const FEATURE = { Sawtooth: 'saw', 'Square Wave': 'square', 'Sine Wave': 'sine', 'High Noise': 'noise' };
const NEAR = { supersaw: 'saw', 'double-saw': 'saw', ramp: 'saw', juno: 'saw', 'hq-saw': 'saw', feedback: 'saw', xmod: 'saw', 'triangle-mod': 'triangle' };
const SHAPE = { triangle: 'Triangle', sine: 'Sine', saw: 'Sawtooth', square: 'Square', 'sample-hold': 'White Nz' };
const LFO1 = 72, LFO2 = 73, NONE = 0, ON = 127;
/** The places of a parameter on its scale. */
const scale = (p) => PARAMS[p][5].flatMap(([a, n]) => Array.from({ length: n + 1 }, (_, i) => a + i));
const placeOf = (p, v) => { const s = scale(p); let best = 0; s.forEach((x, i) => { if (Math.abs(x - v) < Math.abs(s[best] - v)) best = i; }); return best / (s.length - 1); };
const valueAt = (p, u) => { const s = scale(p); return s[clamp((u ?? 0) * (s.length - 1), 0, s.length - 1)]; };
const level = (dB) => Math.max(0, Math.min(1, 10 ** (dB / 20))), decibels = (u) => (u <= 0 ? -48 : clamp(20 * Math.log10(u), -48, 0));

export function k1000Translator({ id, image, params, init }) {
  const names = NAMES[image][SF], ids = Object.keys(names).map(Number), byName = new Map(ids.map((i) => [names[i], i]));
  const shapes = NAMES[image][0x44], shapeId = (n) => Number(Object.keys(shapes).find((i) => shapes[i] === n) ?? 1);
  const firstOf = (list) => list.map((n) => byName.get(n)).find((x) => x !== undefined);
  const sources = Object.fromEntries(Object.entries(SYNTH).map(([k, l]) => [k, firstOf(l) ?? ids[0]]));
  const shapeWord = (i) => ({ Sine: 'sine', Triangle: 'triangle', Sawtooth: 'saw', Square: 'square' }[String(shapes[i] ?? '').replace(/^\+/, '')] ?? (/Nz|Random/i.test(shapes[i] ?? '') ? 'sample-hold' : 'triangle'));

  function toCommon(d) {
    const all = layers(d), l = all[0]?.id ?? 1, g = (p, n = l) => get(d, p, n), lfo = [], pitch = { target: 'osc1+2' }, amp = {}, effects = {};
    const fx = get(d, 0x1008, l), name = params.fxText(fx);
    if (fx > 1) {
      const page = effectPage(fx) << 8, find = (label) => params.menu(MENU_OF[page >> 8]).find((p) => label.test(PARAMS[p][6])), val = (label) => { const p = find(label); return p ? g(p) : null; };
      const rate = find(/Rate$/), depth = val(/^(Max )?De?pth$/), shape = val(/^Shape$/);
      if (rate && /Vib|Trm|Tremolo/.test(name)) { const trem = /Trm|Tremolo/.test(name); lfo[trem ? 1 : 0] = { wave: shape ? shapeWord(shape) : 'sine', rate: placeOf(rate, g(rate)), fade: find(/^Ramp$/) ? placeOf(find(/^Ramp$/), val(/^Ramp$/)) : 0 }; if (trem) { lfo[0] ??= { wave: 'sine', rate: 0 }; amp.lfo2 = Math.max(-1, Math.min(1, depth / 24)); } else pitch.lfo1 = Math.max(-1, Math.min(1, depth / 100)); }
      if (/Chr|Chorus|Leslie|Phaser|Echo/.test(name)) effects[/Echo/.test(name) ? 'delay' : 'modulation'] = { type: name.replace(/\d$/, ''), level: 0.5 };
    } else if (fx === 0) {
      for (const [n, page] of [[0, 0x1c], [1, 0x1d]]) if (moduleAt(d, page, l) >= 0) lfo[n] = { wave: shapeWord(g(page << 8 | 3)), rate: placeOf(page << 8 | 1, g(page << 8 | 1)), fade: 0 };
      if (lfo[1]) lfo[0] ??= { wave: 'sine', rate: 0 };
      for (const [n, s] of [[1, LFO1], [2, LFO2]]) { if (g(0x3e00) === s) pitch[`lfo${n}`] = g(0x3e03) / 100; else if (g(0x3e04) === s) pitch[`lfo${n}`] = g(0x3e06) / 100; if (g(0x3f00) === s) amp[`lfo${n}`] = Math.max(-1, Math.min(1, g(0x3f03) / 24)); }
    }
    const s = segments(d, 0x38, l);
    if (s) {
      const time = (at, n) => { let x = 0; for (let i = 0; i < n; i++) x += placeOf(0x3800 + at + 2 * i, g(0x3800 + at + 2 * i)); return Math.min(1, x); }, peak = Array.from({ length: s.attack }, (_, i) => g(0x3801 + 2 * i)), top = peak.indexOf(Math.max(...peak)), decays = g(0x380e) === 0;
      amp.env = { attack: time(0, top + 1), decay: decays ? placeOf(0x380f, g(0x380f)) : time(2 * (top + 1), s.attack - top - 1), sustain: decays ? 0 : peak.at(-1) / 100, release: Math.min(1, time(0x12, s.release) + (g(0x3820) === 0 ? placeOf(0x3821, g(0x3821)) : 0)) };
    }
    amp.level = Math.max(...all.map((x) => level(g(0x1001, x.id)))); amp.pan = all.every((x) => g(0x1016, x.id) === 0) ? 'off' : 'manual';
    const bend = g(0x1010) / 2, dyn = g(0x100a);
    return {
      model: COMMON_MODEL, kind: 'patch', name: nameOf(d), voice: { mode: get(d, 0x101) === 3 ? 'mono' : 'poly', ...(g(0x100f) === 1 || !bend ? {} : { bendUp: Math.abs(bend), bendDown: Math.abs(bend) }) },
      osc: all.map((x) => { const n = names[g(0x1000, x.id)]; return { on: g(0x1009, x.id) !== 126, wave: FEATURE[n] ?? `rom:${n ?? g(0x1000, x.id)}`, coarse: g(0x1005, x.id), fine: g(0x1006, x.id), level: level(g(0x1001, x.id)), low: g(0x1003, x.id), high: g(0x1004, x.id) }; }),
      pitch, amp, ...(lfo.length ? { lfo } : {}), ...(Object.keys(effects).length ? { effects } : {}), velocity: { on: dyn > 0, depths: dyn ? { level: Math.min(1, dyn / 60) } : {} },
      extra: { family: FAMILY, model: id, sounds: Object.fromEntries(soundsOf(d).map(([, v]) => [v, names[v] ?? String(v)])), program: toBase64(objectBytes(d)), match: hashBytes(objectBytes(d).subarray(2)) },
    };
  }
  /** Every layer's sound file, the effects' own layers too: [[address, ID]]. */
  const soundsOf = (d) => parse(d).kids.filter((k) => k.type === 0x51).map((k) => { const a = layerAt(d, k.id) + 4; return [a, d[a]]; });

  function fromCommon(c, base = null) {
    const r = emptyReport(), choices = [];
    if (c?.extra?.family === FAMILY && c.extra.program) {
      const d = readObject(T.PROGRAM, fromBase64(c.extra.program));
      if (d) {
        d[1] = (base ?? d)[1];
        r.mapped.push(c.extra.model === id ? `all ${lengthOf(d)} bytes` : `the whole program (same family: ${c.extra.model})`);
        const seen = new Set();
        if (c.extra.model !== id) for (const [a, was] of soundsOf(d)) {
          const wanted = c.extra.sounds?.[was]; if (!wanted || names[was] === wanted) continue;
          const own = byName.get(wanted), near = own ?? ids[nearestName(wanted, ids.map((i) => names[i]))] ?? ids[0]; d[a] = near;
          if (own === undefined && !seen.has(was)) { seen.add(was); r.approximated.push(`Sound file ${wanted} → ${names[near]}`); choices.push(featureChoice('Sound file', 'osc-wave', `rom:${wanted}`, ids.map((i) => [i, names[i]]), near, { apply: (x, v) => { x[a] = v ?? near; } })); }
        }
        return { data: d, report: tidy(r), choices };
      }
    }
    const d = init(); d[1] = (base ?? d)[1];
    if (c?.name) setName(d, c.name);
    const v = c?.voice || {}, a = c?.amp || {}, ph = c?.pitch || {}, bal = c?.mix?.balance ?? 0, cut = c?.filter ? Math.max(0, Math.min(1, (c.filter.cutoff ?? 1) + Math.max(0, c.filter.envDepth ?? 0) * 0.5)) : null;
    // LFOs, before the layers: a compiled effect may need a free layer, the plain ones here do not
    const vib = ph.lfo1 || ph.lfo2, trem = a.lfo1 || a.lfo2, sounding = (c?.osc || []).filter((o) => o && o.on !== false), list = sounding.slice(0, 4);
    if (sounding.length > 4) r.dropped.push('Oscillators beyond four');
    if (!list.length) list.push({ wave: c?.kind === 'rhythm' ? 'rom:drums' : 'saw' });
    chooseEffect(d, 1, 0);
    list.forEach((o, n) => {
      const l = n ? newLayer(d) : 1, wave = String(o.wave || 'saw'), rom = /^(rom|sample):(.*)$/.exec(wave), what = `Oscillator ${n + 1} wave`; let sf;
      if (rom) {
        sf = byName.get(rom[2]);
        if (sf !== undefined) r.mapped.push(what);
        else { const i = nearestName(rom[2], ids.map((x) => names[x])); sf = i >= 0 ? ids[i] : sources.saw; r.approximated.push(`${what} ${rom[2]} → ${names[sf]}`); choices.push(featureChoice(what, 'osc-wave', wave, ids.map((x) => [x, names[x]]), sf, { apply: (x, val) => set(x, 0x1000, val ?? sf, l) })); }
      } else {
        const f = SYNTH[wave] ? wave : NEAR[wave] ?? 'saw'; sf = sources[f];
        const ladder = cut !== null && cut < 0.95 ? (DULL[f] ?? []).map(firstOf).filter((x) => x !== undefined) : [];
        if (ladder.length) { sf = ladder[clamp(cut * (ladder.length - 1), 0, ladder.length - 1)]; }
        if (f === wave && FEATURE[names[sf]] === f) r.mapped.push(what); else r.approximated.push(`${what} ${wave} → ${names[sf]}`);
      }
      set(d, 0x1000, sf, l);
      let coarse = typeof o.coarse === 'number' ? Math.round(o.coarse) : o.coarse === 'wide+' ? 24 : o.coarse === 'wide-' ? -24 : 0; coarse += Math.round((v.octave ?? 0) * 12);
      set(d, 0x1005, clamp(coarse, -60, 60), l); set(d, 0x1006, clamp(o.fine ?? 0, -100, 100), l); r.mapped.push('Pitch of the oscillators');
      const lev = (o.level ?? (list.length > 1 ? Math.min(1, n ? 1 + bal : 1 - bal) : 1)) * (a.level ?? 1); set(d, 0x1001, decibels(lev), l); r.mapped.push('Levels');
      if (typeof o.low === 'number') set(d, 0x1003, clamp(o.low, 12, 108), l); if (typeof o.high === 'number') set(d, 0x1004, clamp(o.high, 12, 108), l);
      if (typeof v.bendUp === 'number') set(d, 0x1010, clamp(Math.abs(v.bendUp) * 2, 0, 6), l);
      const vel = c?.velocity?.on === false ? 0 : c?.velocity?.depths?.level ?? 0.5; set(d, 0x100a, clamp(Math.abs(vel) * 60, 0, 90), l);
      if (a.env) {
        addModule(d, 0x38, l); const e = a.env, held = (e.sustain ?? 1) > 0;
        set(d, 0x3800, valueAt(0x3800, e.attack), l); set(d, 0x3801, 100, l);
        if (held && (e.sustain ?? 1) < 1) { addSegment(d, 0x38, l, false, 1); set(d, 0x3802, valueAt(0x3802, e.decay), l); set(d, 0x3803, clamp(e.sustain * 100, 0, 100), l); }
        set(d, 0x380e, held ? 1 : 0, l); if (!held) set(d, 0x380f, valueAt(0x380f, e.decay), l);
        set(d, 0x3820, 0, l); set(d, 0x3821, valueAt(0x3821, e.release), l);
        r.mapped.push('Amplifier envelope');
      }
      const use = (at, src, lfo) => { addModule(d, at, l); const q = at << 8; set(d, q | 3, shapeId(SHAPE[lfo?.wave] ?? 'Triangle'), l); set(d, q | 1, valueAt(q | 1, lfo?.rate ?? 0.4), l); set(d, q, valueAt(q, lfo?.rate ?? 0.4), l); set(d, q | 2, NONE, l); return src; };
      const which = (one, two) => (one ? c?.lfo?.[0] : two ? c?.lfo?.[1] : null);
      if (vib) { const src = use(0x1c, LFO1, which(ph.lfo1, ph.lfo2)); addModule(d, 0x3e, l); set(d, 0x3e00, src, l); set(d, 0x3e01, ON, l); set(d, 0x3e02, 0, l); set(d, 0x3e03, clamp(vib * 100, -100, 100), l); r.mapped.push('LFO to pitch'); }
      if (trem) { const src = use(0x1d, LFO2, which(a.lfo1, a.lfo2)); addModule(d, 0x3f, l); set(d, 0x3f00, src, l); set(d, 0x3f01, ON, l); set(d, 0x3f02, 0, l); set(d, 0x3f03, clamp(trem * 24, -48, 48), l); r.mapped.push('LFO to volume'); }
    });
    if (!vib && !trem) chooseEffectIfFree(d, c, r);
    if (typeof v.bendUp === 'number') { if (Math.abs(v.bendUp) > 3) r.approximated.push('Bend range → three semitones'); else r.mapped.push('Bend range'); }
    if (v.mode && v.mode !== 'poly') { set(d, 0x101, 3); r[v.mode === 'mono' ? 'mapped' : 'approximated'].push(`Voice mode ${v.mode}${v.mode === 'mono' ? '' : ' → Mono'}`); }
    if (v.portamento?.on) r.dropped.push('Portamento');
    if (c?.filter && cut < 0.95) r.approximated.push('Filter → a wave as bright as it lets through');
    else if (c?.filter && ((c.filter.resonance ?? 0) > 0 || c.filter.lfo1 || c.filter.lfo2)) r.dropped.push('Filter (the unit has none)');
    if (ph.envDepth) r.dropped.push('Pitch envelope');
    if (c?.osc?.some((o) => o?.sync)) r.dropped.push('Oscillator sync');
    if (c?.mix?.ring || c?.mix?.crossMod) r.dropped.push('Ring / cross modulation');
    for (const [k, e] of Object.entries(c?.effects || {})) if (e && e.on !== false && (e.level ?? 1) > 0 && !r.approximated.some((t) => t.startsWith(`Effect ${e.type || k} `))) r.dropped.push(`Effect ${e.type || k}`);
    return { data: d, report: tidy(r), choices };
  }
  /** A chorus from elsewhere becomes the unit's, when a layer is free for its second voice. */
  function chooseEffectIfFree(d, c, r) {
    const e = Object.entries(c?.effects || {}).find(([k, x]) => x && x.on !== false && (x.level ?? 1) > 0 && k !== 'delay' && ['chorus', 'phaser'].includes(effectKind(x.type)));
    const fx = e ? { chorus: 10, phaser: 13 }[effectKind(e[1].type)] : 1;
    if (chooseEffect(d, 1, fx)) { if (e) r.approximated.push(`Effect ${e[1].type || e[0]} → ${params.fxText(fx)}`); } else chooseEffect(d, 1, 1);
  }
  const MENU_OF = params.effectMenus;
  return { toCommon, fromCommon };
}
