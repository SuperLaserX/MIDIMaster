// Patches of a Polyend synthesizer (Synth, Play+) to and from the shared model (core/mainlib/common.js). Any engine is described; another
// instrument's sound becomes a VAP patch (two virtual analog oscillators), or FAT when it is one supersaw.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes } from './translate-helpers.js';

const ENV = ['Attack', 'Decay', 'Sustain', 'Release'];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), low = (t) => t.toLowerCase();
const morph = (v) => (v < 0.25 ? 'triangle' : v < 0.75 ? 'saw' : 'square');
/** X: the unit's codec (polyend-patch-codec.js). other(engine, name, group) -> [name, group] where the unit calls a value something else;
 *  drums: { is(d), toCommon(d), fromCommon(c, base, report) } for an engine that is a drum kit. */
export function patchTranslator(X, { family: FAMILY, unit, other = (_e, n, g) => [n, g], drums = null }) {
  /** Reads and writes values of a patch by the unit's names. */
  function names(d) {
    const e = X.engineOf(d), at = (name, where) => { const [n, group] = other(e, name, where); return e.specs.findIndex((s) => s.name === n && (!group || s.group === group)); }, has = (n, g) => at(n, g) >= 0;
    return { e, has, value: (n, g) => X.valueOf(d, at(n, g)), knob: (n, g) => { const i = at(n, g); return X.toKnob(X.specOf(d, i), X.valueOf(d, i)); }, text: (n, g) => { const i = at(n, g); return X.showValue(X.specOf(d, i), X.valueOf(d, i)); },
      put: (n, g, v) => { const i = at(n, g); if (i < 0 || !Number.isFinite(v)) return false; const s = X.specOf(d, i); X.setValue(d, i, clamp(s.list || s.whole ? Math.round(v) : v, s.lo, s.hi)); return true; },
      turn: (n, g, t) => { const i = at(n, g); if (i < 0 || !Number.isFinite(t)) return false; X.setValue(d, i, X.fromKnob(X.specOf(d, i), clamp(t, 0, 1))); return true; } };
  }
  function oscillators(d, N) {
    const { e, value, has } = N, two = (a, b) => [{ ...a, level: clamp(1 - value('Mix'), 0, 1) }, { ...b, level: clamp(1 + value('Mix'), 0, 1) }];
    const noise = has('Noise', 'Oscillator') ? Math.abs(value('Noise', 'Oscillator')) : has('Noise Mix') ? Math.abs(value('Noise Mix')) : 0, more = noise > 0.005 ? [{ wave: 'noise', level: noise }] : [];
    switch (e.name) {
      case 'ACD': return [{ wave: 'saw', level: value('Saw Mix') }, { wave: 'square', level: value('Square Mix'), pulseWidth: value('PW') }, { wave: 'square', coarse: -12, level: value('Sub Mix') }].filter((o) => o.level > 0.005).concat(more);
      case 'FAT': return [{ wave: 'supersaw', level: 1, control1: value('Fatness') }, ...more];
      case 'VAP': return [...two(...[1, 2].map((k) => { const pw = value(`PW ${k}`), wave = morph(value(`Shape ${k}`)); return { wave: wave === 'square' && Math.abs(pw) > 0.01 ? 'pulse' : wave, coarse: Math.round(value(`Tune ${k}`)), fine: Math.round(value('Finetune') + (k === 2 ? value('Detune') : 0)), ...(Math.abs(pw) > 0.01 ? { pulseWidth: 0.5 + 0.9 * pw } : {}), ...(k === 2 && value('Sync', 'Oscillator') ? { sync: true } : {}) }; })), ...more];
      case 'WAVS': return [...two(...[0, 1].map((k) => ({ wave: `sample:${X.samplePath(d, k)}`, coarse: Math.round(value(`Tune ${k + 1}`)), control1: value(`Position ${k + 1}`) }))), ...more];
      case 'PHZ': return two(...[1, 2].map((k) => ({ wave: 'saw', coarse: Math.round(value(`Tune ${k}`)), control1: value(`Shape ${k}`) })));
      case 'WTFM': return [1, 2].map((k) => ({ wave: 'sine', coarse: Math.round(12 * Math.log2((value(`Ratio ${k}`) + 1) / 4)), fine: Math.round(value(`Finetune ${k}`)), level: 1 }));
      case 'GRAIN': return [{ wave: `sample:${X.samplePath(d, 0)}`, coarse: Math.round(value('Tune')), fine: Math.round(value('Finetune')), level: 1 }];
      case 'DWA': return two(...[0, 1].map((k) => ({ wave: `sample:${X.samplePath(d, k)}`, coarse: Math.round(X.valueOf(d, k ? 13 : 4)), fine: Math.round(X.valueOf(d, k ? 14 : 5)) })));
      case 'DIRT': return [{ wave: morph(value('Shape')), level: 1 }, { wave: 'square', coarse: -12, level: value('Sub Mix') }].filter((o) => o.level > 0.005).concat(more);
      default: return [{ wave: 'feedback', coarse: Math.round(value('Tune')), fine: Math.round(value('Finetune')), level: 1 }];
    }
  }
  function toCommon(d) {
    if (drums?.is(d)) return drums.toCommon(d);
    const N = names(d), { e, has, knob, text, value } = N, env = (g) => (has('Attack', g) ? Object.fromEntries(ENV.map((k) => [low(k), knob(k, g)])) : undefined), type = has('Type', 'Filter') ? text('Type', 'Filter') : '';
    const lfo = ['LFO', 'LFO 1', 'LFO 2'].filter((g) => has('Waveform', g)).map((g) => ({ wave: ['triangle', 'sine', 'saw', 'saw-down', 'square', 'sample-hold'][Math.round(value('Waveform', g))] ?? 'triangle', ...(has('Frequency', g) ? { rate: knob('Frequency', g) } : {}) }));
    const bytes = X.writePatch(d);
    return {
      model: COMMON_MODEL, kind: 'patch', name: X.nameOf(d), voice: { mode: 'poly', portamento: { on: value('Glide Time') > 0.005, time: knob('Glide Time') } }, osc: oscillators(d, N),
      filter: has('Cutoff') ? { type: /^HP/.test(type) ? 'hpf' : /^BP/.test(type) ? 'bpf' : 'lpf', slope: /12/.test(type) ? 12 : 24, cutoff: knob('Cutoff'), resonance: clamp(value('Resonance') / 1.5, 0, 1), ...(has('Note Track') ? { keyTrack: clamp(value('Note Track'), 0, 1) } : {}), envDepth: 2 * knob('Env Amount') - 1, env: env('Filter envelope') } : { type: 'lpf', cutoff: has('Brightness') ? value('Brightness') : 1, resonance: 0 },
      amp: { level: has('Volume') ? clamp(value('Volume') / 2, 0, 1) : 0.5, env: env('Amp envelope') ?? env('Exciter envelope') }, lfo,
      extra: { family: FAMILY, model: FAMILY, engine: e.name, sound: toBase64(bytes), match: hashBytes(bytes) },
    };
  }
  function fromCommon(c, base) {
    const r = emptyReport();
    if (c.extra?.family === FAMILY && c.extra.sound) { const d = X.readPatch(fromBase64(c.extra.sound), c.name ?? ''); if (d) { r.mapped.push('the whole patch (same family)'); return { data: d, report: r }; } }
    if (drums && c.kind === 'rhythm' && c.notes?.length) return { data: drums.fromCommon(c, base, r), report: tidy(r) };
    const all = (c.osc || []).filter((o) => o && o.on !== false), osc = all.filter((o) => o.wave !== 'noise'), noise = all.find((o) => o.wave === 'noise'), fat = osc.length === 1 && osc[0].wave === 'supersaw';
    const id = fat ? 2 : 4, d = base?.[0] === id ? Uint8Array.from(base) : X.initPatch(id), N = names(d); X.setName(d, String(c.name ?? '').slice(0, 40)); r.mapped.push('name');
    if (fat) { N.put('Fatness', null, osc[0].control1 ?? 0.3); r.mapped.push('Osc 1'); }
    else {
      const pair = osc.slice(0, 2), levels = pair.map((o) => o.level ?? 1); if (osc.length > 2) r.approximated.push(`${osc.length} oscillators -> the first two`);
      pair.forEach((o, i) => {
        const k = i + 1, shape = { triangle: 0, sine: 0, saw: 0.5, 'saw-down': 0.5, supersaw: 0.5, square: 1, pulse: 1 }[o.wave], semis = Number.isFinite(o.coarse) ? o.coarse : o.semitone ?? 0;
        if (shape === undefined || o.wave === 'sine' || o.wave === 'supersaw') r.approximated.push(`Osc ${k}: ${o.wave} -> ${shape === 0 ? 'triangle' : 'saw'}`);
        N.put(`Shape ${k}`, null, shape ?? 0.5); N.put(`Tune ${k}`, null, semis); N.put(`PW ${k}`, null, o.wave === 'pulse' && Number.isFinite(o.pulseWidth) ? (o.pulseWidth - 0.5) / 0.9 : 0);
        if (Math.abs(semis) > 36) r.approximated.push(`Osc ${k}: ${semis} semitones -> 36`); r.mapped.push(`Osc ${k}`);
      });
      const fine = pair.map((o) => o.fine ?? o.cents ?? 0), apart = fine.length > 1 ? Math.abs(fine[1] - fine[0]) : 0; N.put('Detune', null, apart); N.put('Finetune', null, Math.min(...(fine.length ? fine : [0])));
      if (levels.length) N.put('Mix', null, levels.length < 2 || !levels[1] ? -1 : !levels[0] ? 1 : levels[1] > levels[0] ? 1 - levels[0] / levels[1] : levels[1] / levels[0] - 1);
      N.put('Sync', 'Oscillator', pair[1]?.sync ? 1 : 0);
    }
    N.put('Noise', 'Oscillator', noise ? noise.level ?? 0.5 : 0); if (noise) r.mapped.push('noise');
    const f = c.filter ?? {}, types = (N.e.specs.find((s) => s.name === 'Type').list), want = f.type === 'hpf' ? 'HP' : f.type === 'bpf' ? 'BP' : f.type === 'notch' ? 'Notch' : 'LP', deep = (f.slope ?? 24) >= 24 ? '24' : '12';
    const pick = [types.findIndex((t) => t.startsWith(want) && t.endsWith(deep)), types.findIndex((t) => t.startsWith(want)), 0].find((i) => i >= 0); N.put('Type', 'Filter', pick); r.mapped.push('filter type'); if (!types[pick].startsWith(want)) r.approximated.push(`filter ${f.type} -> low-pass`);
    N.turn('Cutoff', null, f.cutoff ?? 1); N.put('Resonance', null, 1.5 * (f.resonance ?? 0)); r.mapped.push('cutoff', 'resonance'); if (f.keyTrack != null && N.put('Note Track', null, f.keyTrack)) r.mapped.push('key tracking');
    N.turn('Env Amount', null, ((f.envDepth ?? 0) + 1) / 2); r.mapped.push('filter envelope depth');
    for (const [g, e, what] of [['Filter envelope', f.env, 'filter'], ['Amp envelope', c.amp?.env, 'amp']]) if (e) for (const k of ENV) if (e[low(k)] != null) { N.turn(k, g, e[low(k)]); r.mapped.push(`${what} ${low(k)}`); }
    if (c.amp?.level != null) N.put('Volume', null, 2 * c.amp.level);
    const glide = c.voice?.portamento; if (glide) { N.turn('Glide Time', null, glide.on ? glide.time ?? 0.3 : 0); if (glide.on) r.mapped.push('glide'); }
    if (['mono', 'legato', 'unison'].includes(c.voice?.mode)) r.approximated.push(`one voice -> set the number of voices on the ${unit}`);
    (Array.isArray(c.lfo) ? c.lfo : [c.lfo]).filter(Boolean).slice(0, fat ? 1 : 2).forEach((x, i) => {
      const g = fat ? 'LFO' : `LFO ${i + 1}`; N.put('Waveform', g, { triangle: 0, sine: 1, saw: 2, 'saw-up': 2, 'saw-down': 3, square: 4, 'sample-hold': 5, random: 5 }[x.wave] ?? 0); if (x.rate != null) { N.turn('Frequency', g, x.rate); r.mapped.push(`${g} rate`); }
      // its targets in places of the matrix of their own: 1 and 2 for the first LFO, 3 and 4 for the second
      const to = { pitch: ['Osc1 Pitch', 'Osc2 Pitch'], cutoff: ['Filter Cutoff'], filter: ['Filter Cutoff'], amp: ['Volume'], pw: ['Osc1 PW', 'Osc2 PW'] }[x.target] ?? [];
      let done = false;
      for (const [j, name] of to.entries()) { const n = 2 * i + j + 1, l = N.e.specs.find((s) => s.name === `Dest ${n}`)?.list; if (!x.depth || !l) continue; const place = l.findIndex((t) => t === name || t === `${name}M`); if (place < 0) continue; N.put(`Src ${n}`, null, 3 + i); N.put(`Dest ${n}`, null, place); N.put(`Amt ${n}`, null, x.depth); done = true; }
      if (done) r.mapped.push(g); else if (x.depth) r.dropped.push(`${g} to ${x.target ?? 'its target'}`);
    });
    return { data: d, report: tidy(r) };
  }
  return { toCommon, fromCommon };
}
