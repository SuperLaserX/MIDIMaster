// Kawai K5000 sounds <-> the shared model of the Head Library (core/mainlib/common.js).
//
// Single: each source becomes an oscillator, an additive one with its loud harmonics (and the nearest plain wave as its
// name), a PCM one by the wave's name. Filter, amplifier, pitch and LFO come from the first additive source heard, else
// the first. Plain waves from elsewhere become additive sources, sampled ones the PCM wave whose name is nearest. The
// harmonics' envelopes, the soft harmonics and the formant filter stay in the bytes, which every sound carries (family
// "kawai-k5000") and gets back whole. Multi: its four sections.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { clamp, hashBytes, tidy, nearestName } from './translate-helpers.js';
import { SINGLE, MULTI, SOURCES, SECTIONS, HARMONICS, SOFT, LOUD, ENVS, WAVES, FIRST_WAVE, kitAt, waveOf, sourcesOf, isAdditive, fxType, nameOf, setName, MULTI_BANKS } from './kawai-k5000-params.js';

const FAMILY = 'kawai-k5000';
const SERIES = { saw: (h) => 1 / h, square: (h) => (h % 2 ? 1 / h : 0), triangle: (h) => (h % 2 ? 1 / (h * h) : 0), sine: (h) => (h === 1 ? 1 : 0) };
const NEAR = { supersaw: 'saw', 'double-saw': 'saw', ramp: 'saw', juno: 'saw', 'hq-saw': 'saw', 'la-saw': 'saw', feedback: 'saw', xmod: 'saw', 'hq-square': 'square', 'la-square': 'square', pulse: 'square', 'triangle-mod': 'triangle' };
const NOISE = 360; // 361 White Noise Looped
const LFOS = ['triangle', 'square', 'saw', 'sine', 'sample-hold'];
const LFO_FROM = { triangle: 0, 'triangle-mod': 0, square: 1, pulse: 1, saw: 2, 'saw-up': 2, 'saw-down': 2, sine: 3, 'sample-hold': 4, random: 4 };
const NAMES = WAVES.map(([, t]) => t.replace(/^\d+ /, ''));
/** Kinds of effect: a type of the K5000's for a name from elsewhere. */
const KINDS = [[/flang/i, 25], [/phas/i, 35], [/trem/i, 33], [/pan/i, 19], [/rotary|leslie/i, 39], [/ensemble/i, 29], [/celest/i, 31], [/dist/i, 45], [/overdrive|\bod\b|drive/i, 44], [/wah/i, 40], [/excit/i, 42], [/enhanc/i, 43], [/chor/i, 21]];
const REVERB_KINDS = [[/room|stage/i, 3], [/plate/i, 6], [/reverse/i, 9], [/delay/i, 10], [/./, 0]];

/** The plain wave whose harmonics are nearest to these amplitudes. */
function nearest(list) {
  const len = Math.hypot(...list.map(([, a]) => a)) || 1;
  let best = 'saw', most = -1;
  for (const [id, f] of Object.entries(SERIES)) {
    const own = Math.hypot(...list.map(([h]) => f(h))) || 1, like = list.reduce((a, [h, x]) => a + x * f(h), 0) / len / own;
    if (like > most + 1e-9) [best, most] = [id, like];
  }
  return best;
}

export function k5000Translator({ P, INIT, labelOf, levelFor, partials }) {
  const maps = Object.fromEntries(Object.entries(P).map(([k, l]) => [k, new Map(l.map((p) => [p.key, p]))]));
  const io = (object, d) => ({ get: (k) => readParam(d, maps[object].get(k)), set: (k, v) => writeParam(d, maps[object].get(k), Math.round(v)) });
  const extra = (key, d) => ({ family: FAMILY, model: FAMILY, [key]: toBase64(d), match: hashBytes(d) });
  function own(c, key, size, r) {
    if (c?.extra?.family !== FAMILY || !c.extra[key]) return null;
    const d = fromBase64(c.extra[key]);
    if (d.length !== size) return null;
    r.mapped.push(`all ${size} bytes (K5000)`);
    return { data: Uint8Array.from(d), report: r };
  }

  // ---------------------------------------------------------------- effects, a single's or a multi's
  function effectsOf(d, get) {
    const out = {}, rev = fxType(d, 0);
    if (rev && get('f01') > 0) out.reverb = { type: rev[0], level: get('f01') / 100 };
    for (let u = 1; u <= 4; u++) {
      const t = fxType(d, u), level = get(`f${u}1`) / 100;
      if (!t || !(level > 0)) continue;
      const slot = /DLY/.test(t[0]) ? 'delay' : /REF/.test(t[0]) ? 'reverb' : 'modulation';
      if (!out[slot]) out[slot] = { type: t[0], level };
    }
    return out;
  }
  function effectsInto(d, set, fx, r) {
    set('f01', 0); set('f02', 0);
    for (let u = 1; u <= 4; u++) { set(`t${u}`, u < 3 ? 21 : 17); set(`f${u}1`, 0); }
    const list = Object.entries(fx || {}).filter(([, e]) => e && typeof e === 'object' && e.type && (e.level ?? 1) > 0);
    let u = 1;
    for (const [slot, e] of list) {
      const wet = clamp((e.level ?? 0.5) * 100, 1, 100), name = String(e.type);
      if (slot === 'reverb' || /reverb|hall|room|plate/i.test(name)) { set('t0', REVERB_KINDS.find(([re]) => re.test(name))[1]); set('f01', wet); set('f02', wet); r.approximated.push(`Reverb ${name} → ${fxType(d, 0)[0]}`); continue; }
      const type = slot === 'delay' || /delay|echo/i.test(name) ? 17 : KINDS.find(([re]) => re.test(name))?.[1];
      if (!type || u > 4) { r.dropped.push(`Effect ${name}`); continue; }
      set(`t${u}`, type); set(`f${u}1`, wet); r.approximated.push(`Effect ${name} → ${fxType(d, u)[0]}`); u++;
    }
  }

  // ---------------------------------------------------------------- single
  function singleToCommon(d) {
    const { get } = io('single', d), n = sourcesOf(d);
    const osc = Array.from({ length: n }, (_, s) => {
      const g = (k) => get(`s${s + 1}${k}`), base = { on: g('on') === 1 && g('vol') > 0, coarse: g('coarse'), fine: Math.round(g('fine') * 50 / 63), level: g('vol') / 127 };
      if (!isAdditive(d, s)) { const w = waveOf(d, s); return { wave: `rom:${NAMES[w - FIRST_WAVE] ?? `K5000W wave ${w + 1}`}`, ...base }; }
      const all = partials(d, s).filter(([, a]) => a > 0), top = Math.max(0, ...all.map(([, a]) => a));
      const list = all.map(([h, a]) => [h, Math.round(a / (top || 1) * 1e4) / 1e4]);
      return { wave: nearest(list.length ? list : [[1, 1]]), harmonics: list, ...base, on: base.on && list.length > 0 };
    });
    let main = osc.findIndex((o, s) => o.on && isAdditive(d, s));
    if (main < 0) main = Math.max(0, osc.findIndex((o) => o.on));
    const g = (k) => get(`s${main + 1}${k}`), time = (v) => v / 127, solo = get('poly');
    return {
      model: COMMON_MODEL, kind: 'patch', name: nameOf('single')(d),
      voice: { mode: solo ? 'mono' : 'poly', portamento: { on: get('porta') === 1, time: 1 - get('pspeed') / 127 }, bendUp: g('bpitch'), bendDown: g('bpitch') },
      osc,
      pitch: { lfo1: g('lvib') / 63, envDepth: g('patkl') / 63, env: { attack: time(g('patk')), decay: time(g('pdcy')) } },
      filter: {
        type: g('fmode') ? 'hpf' : 'lpf', on: g('dcf') === 0, cutoff: g('cutoff') / 127, resonance: g('res') / 7, keyTrack: g('fks') / 63, envDepth: g('fdepth') / 63, lfo1: g('lgrw') / 63,
        env: { attack: time(g('fatk')), decay: time(g('fd1')), sustain: Math.max(0, g('fl2') / 63), release: time(g('frel')) },
      },
      amp: { level: get('vol') / 127, lfo1: g('ltrm') / 63, env: { attack: time(g('aatk')), decay: time(g('ad1')), sustain: g('al2') / 127, release: time(g('arel')) } },
      lfo: [{ wave: LFOS[g('lwave')] || 'triangle', rate: g('lspeed') / 127, fade: g('lfade') / 127 }],
      velocity: { on: g('avl') > 0 || g('fvel') !== 0, depths: { amp: g('avl') / 63, cutoff: g('fvel') / 63 } },
      effects: effectsOf(d, get),
      extra: extra('single', d),
    };
  }

  function singleFromCommon(c, base) {
    const r = emptyReport(), same = own(c, 'single', SINGLE, r);
    if (same) return same;
    const d = Uint8Array.from(base?.length === SINGLE ? base : INIT.single()), { set } = io('single', d);
    if (c.name) setName('single')(d, c.name);
    const all = (c.osc || []).filter((o) => o && o.on !== false);
    if (c.mix?.noise) all.push({ wave: 'noise', level: typeof c.mix.noise === 'number' ? c.mix.noise : 0.5 });
    if (!all.length) all.push({ wave: 'saw' });
    if (all.length > SOURCES) r.dropped.push(`${all.length - SOURCES} oscillator(s) beyond the six sources`);
    const used = all.slice(0, SOURCES), count = Math.max(2, used.length);
    set('sources', count); set('am', 0);
    const f = c.filter, a = c.amp || {}, p = c.pitch || {}, l = c.lfo?.[0], v = c.velocity, vo = c.voice || {};
    const loudest = Math.max(0.01, ...used.map((o) => o.level ?? 1));
    for (let s = 0; s < count; s++) {
      const o = used[s], k = (x, y) => set(`s${s + 1}${x}`, y), name = `S${s + 1}`;
      k('on', o ? 1 : 0);
      if (!o) continue;
      const w = String(o.wave || 'saw');
      const rom = /^rom:|^sample:/.test(w) ? nearestName(w.replace(/^(rom|sample):/, ''), NAMES) : -1;
      if (w === 'noise') { k('type', 0); k('wave', NOISE); r.mapped.push(`${name} noise`); } else if (rom >= 0 && !o.harmonics?.length) {
        k('type', 0); k('wave', FIRST_WAVE + rom); r.approximated.push(`${name} ${w.replace(/^(rom|sample):/, '')} → ${NAMES[rom]}`);
      } else {
        k('type', 1);
        const at = kitAt(s);
        d.set(INIT.single().subarray(at, at + ENVS), at);
        let level;
        if (o.harmonics?.length) {
          const m = new Map(o.harmonics), high = o.harmonics.every(([h]) => h > HARMONICS);
          k('grp', high ? 1 : 0); level = (h) => m.get(h + (high ? 64 : 0)) ?? 0; r.mapped.push(`${name} harmonics`);
          if (!high && o.harmonics.some(([h]) => h > HARMONICS)) r.dropped.push(`${name} harmonics above the 64th`);
        } else {
          const plain = SERIES[w] ? w : NEAR[w];
          level = SERIES[plain || 'saw'];
          if (plain === w) r.mapped.push(`${name} ${w} as harmonics`); else r.approximated.push(`${name} wave ${w.replace(/^(rom|sample):/, '')} → ${plain || 'saw'} harmonics`);
        }
        for (let h = 1; h <= HARMONICS; h++) { d[at + SOFT + h - 1] = d[at + LOUD + h - 1] = levelFor(level(h)); d.set([127, 63, 127, 63, 127, 63, 127, 0], at + ENVS + (h - 1) * 8); }
      }
      k('vol', clamp((o.level ?? 1) / loudest * 126, 0, 127));
      const coarse = typeof o.coarse === 'number' ? o.coarse : 0;
      if (Math.abs(coarse) > 24) r.approximated.push(`${name} ${coarse} semitones → ${Math.sign(coarse) * 24}`);
      k('coarse', clamp(coarse, -24, 24)); k('fine', clamp((o.fine ?? 0) * 63 / 50, -63, 63)); k('fixed', 0);
      if (o.sync) r.dropped.push('Oscillator sync');
      if (o.pwmDepth) r.dropped.push('Pulse width modulation');
      // what the source has of its own: filter, amplifier, pitch, LFO
      const usable = f && f.on !== false && (!f.type || f.type === 'lpf' || f.type === 'hpf');
      k('dcf', usable ? 0 : 1);
      if (usable) {
        k('fmode', f.type === 'hpf' ? 1 : 0);
        if (typeof f.cutoff === 'number') k('cutoff', f.cutoff * 127);
        if (typeof f.resonance === 'number') k('res', f.resonance * 7);
        k('fks', clamp((f.keyTrack ?? 0) * 63, -63, 63)); k('fdepth', clamp((f.envDepth ?? 0) * 63, -63, 63)); k('lgrw', Math.abs(f.lfo1 ?? 0) * 63);
        if (f.env) { const hold = (f.env.sustain ?? 1) * 63; k('fatk', (f.env.attack ?? 0) * 127); k('fd1', (f.env.decay ?? 0.5) * 127); k('fl1', hold); k('fd2', 0); k('fl2', hold); k('frel', (f.env.release ?? 0.2) * 127); }
      }
      if (a.env) { const hold = (a.env.sustain ?? 1) * 127; k('aatk', (a.env.attack ?? 0) * 127); k('ad1', (a.env.decay ?? 0.5) * 127); k('al1', hold); k('ad2', 0); k('al2', hold); k('arel', (a.env.release ?? 0.2) * 127); }
      k('ltrm', Math.abs(a.lfo1 ?? 0) * 63); k('lvib', Math.abs(p.lfo1 ?? 0) * 63);
      k('pstart', 0); k('patkl', clamp((p.envDepth ?? 0) * 63, -63, 63)); k('patk', (p.env?.attack ?? 0) * 127); k('pdcy', (p.env?.decay ?? 0) * 127);
      if (l) { k('lwave', LFO_FROM[l.wave] ?? 0); if (typeof l.rate === 'number') k('lspeed', l.rate * 127); if (typeof l.fade === 'number') k('lfade', l.fade * 127); }
      if (v) { const on = v.on !== false; k('avl', on ? Math.abs(v.depths?.amp ?? 0) * 63 : 0); k('fvel', on ? clamp((v.depths?.cutoff ?? v.depths?.filter ?? 0) * 63, -63, 63) : 0); }
      if (vo.bendUp !== undefined || vo.bendDown !== undefined) k('bpitch', clamp(Math.max(vo.bendUp ?? 0, vo.bendDown ?? 0), 0, 24));
    }
    if (f && f.on !== false) { if (!f.type || f.type === 'lpf' || f.type === 'hpf') r.mapped.push('Filter → DCF'); else r.dropped.push(`Filter ${f.type}`); }
    if (typeof a.level === 'number') set('vol', a.level * 127);
    if (a.env) r.mapped.push('Amplifier envelope');
    if (l) { if (l.wave && LFO_FROM[l.wave] === undefined) r.approximated.push(`LFO 1 ${l.wave} → TRI`); r.mapped.push('LFO 1'); }
    if (p.lfo2 || f?.lfo2 || a.lfo2) r.dropped.push('LFO 2');
    if (v) r.mapped.push('Velocity');
    if (vo.bendUp !== undefined || vo.bendDown !== undefined) { r.mapped.push('Pitch bend range'); if ((vo.bendUp ?? 0) !== (vo.bendDown ?? 0)) r.approximated.push('Bend up and down: one range for both'); }
    if (vo.portamento) { set('porta', vo.portamento.on ? 1 : 0); if (typeof vo.portamento.time === 'number') set('pspeed', 127 - vo.portamento.time * 127); r.mapped.push('Portamento'); }
    if (vo.mode) { set('poly', vo.mode === 'poly' ? 0 : 1); if (vo.mode !== 'poly' && vo.mode !== 'mono') r.approximated.push(`${vo.mode} mode → SOLO1`); }
    if (c.mix?.ring) r.dropped.push('Ring modulation');
    effectsInto(d, set, c.effects, r);
    return { data: d, report: tidy(r) };
  }

  // ---------------------------------------------------------------- multi
  function multiToCommon(d) {
    const { get } = io('multi', d);
    const parts = Array.from({ length: SECTIONS }, (_, n) => {
      const g = (k) => get(`p${n + 1}${k}`), v = g('single'), bank = MULTI_BANKS.find(([b]) => b === v >> 7)?.[1];
      return { on: g('on') === 1, channel: maps.multi.has('p1ch') ? g('ch') : 0, program: v & 127, bank: bank ?? 'K5000W', name: bank ? labelOf('single', { A: 0, D: 2, E: 3, F: 4 }[bank], v & 127) : `K5000W ${v}`, low: g('lo'), high: g('hi'), level: g('vol') / 127, pan: g('pan') / 63, transpose: g('trns'), fine: Math.round(g('fine') * 50 / 63) };
    });
    return { model: COMMON_MODEL, kind: 'performance', name: nameOf('multi')(d), keyMode: 'multi', parts, effects: effectsOf(d, get), extra: extra('multi', d) };
  }
  function multiFromCommon(c, base) {
    const r = emptyReport(), same = own(c, 'multi', MULTI, r);
    if (same) return same;
    const d = Uint8Array.from(base?.length === MULTI ? base : INIT.multi()), { set } = io('multi', d);
    if (c.name) setName('multi')(d, c.name);
    const parts = (c.parts || []).filter((p) => p && p.on !== false);
    if (parts.length > SECTIONS) r.dropped.push(`${parts.length - SECTIONS} part(s) beyond the four sections`);
    for (let n = 0; n < SECTIONS; n++) {
      const p = parts[n], s = (k, v) => set(`p${n + 1}${k}`, v);
      if (!p) { if (parts.length) s('on', 0); continue; }
      s('on', 1);
      if (maps.multi.has('p1ch') && Number.isInteger(p.channel) && p.channel >= 0 && p.channel < 16) s('ch', p.channel);
      const lo = clamp(p.low ?? 0, 0, 127), hi = clamp(p.high ?? 127, 0, 127);
      s('lo', Math.min(lo, hi)); s('hi', Math.max(lo, hi));
      if (typeof p.level === 'number') s('vol', p.level * 127);
      if (typeof p.transpose === 'number') s('trns', clamp(p.transpose, -24, 24));
      if (typeof p.fine === 'number') s('fine', clamp(p.fine * 63 / 50, -63, 63));
      if (typeof p.pan === 'number') s('pan', clamp(p.pan * 63, -63, 63));
    }
    if (parts.length) { r.mapped.push('Sections: channel, zone, level, pan, transpose, tune'); r.approximated.push('Singles left to choose (another instrument\'s program numbers do not apply)'); }
    effectsInto(d, set, c.effects, r);
    return { data: d, report: tidy(r) };
  }
  return { singleToCommon, singleFromCommon, multiToCommon, multiFromCommon };
}
