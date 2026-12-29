// Kits of the LXR family <-> the shared synth model (core/mainlib/common.js). A kit is seven rhythm notes (the hi-hat is closed and
// open), each with its sound; its first drum is also the sound a synth reads. The same model gets every byte back; the other
// model of the family gets every setting it has too (convert).
import { COMMON_MODEL, emptyReport, unit } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, tidy, hashBytes } from './translate-helpers.js';
import { VOICES, NAME, at, nameOf, putName, LFO_VOICE } from './lxr-kit.js';

const num = (v) => typeof v === 'number' && Number.isFinite(v);
const BACK = { sine: 0, triangle: 1, 'triangle-mod': 1, feedback: 0, saw: 2, supersaw: 2, square: 3, noise: 4 };
const FILTERS = ['lpf', 'hpf', 'bpf', 'bpf', 'bpf', 'bpf', 'lpf', null], LFOS = ['sine', 'triangle', 'saw', 'saw', 'square', 'sample-hold', 'saw', 'saw'];
/** The kit's voices as rhythm notes: [label, voice 1-6, key, envelope decay]. Keys are General MIDI's for such a sound. */
const NOTES = [[VOICES[0], 1, 36, 'dec1'], [VOICES[1], 2, 45, 'dec2'], [VOICES[2], 3, 48, 'dec3'], [VOICES[3], 4, 38, 'dec4'], [VOICES[4], 5, 39, 'dec5'], ['Closed hat', 6, 42, 'decc6'], ['Open hat', 6, 46, 'deco6']];
const KINDS = [[/open.*hat|hat.*open/i, [6]], [/hat|hh\b/i, [5]], [/snare|sd\b/i, [3]], [/clap|cym|crash|ride|cowbell|shak|tamb/i, [4]], [/kick|bass ?drum|bd\b/i, [0]], [/tom|perc|conga|bongo|drum/i, [1, 2]]];
const KEYS = { 35: [0], 36: [0], 37: [3], 38: [3], 39: [4], 40: [3], 42: [5], 44: [5], 46: [6], 41: [1], 43: [1], 45: [1], 47: [2], 48: [2], 50: [2], 49: [4], 51: [4], 52: [4], 53: [4], 55: [4], 57: [4], 59: [4] };

/** A kit of one model for the other: every setting both have as it is, targets by the parameter they stand for. */
export function convert(from, a, to, r) {
  const d = to.initKit(), text = (x) => from.WAVES[x]?.[1];
  const wave = (x) => {
    if (x < 5) return x;
    if (text(x) === 'Cymbal') { r.approximated.push('Cymbal waveform → Noise'); return 4; }
    if (text(x) === 'PWM') { r.approximated.push('PWM waveform → Rectangle'); return 3; }
    r.dropped.push('Samples of the user as waveforms (now Sine)'); return 0;
  };
  d.set(a.subarray(0, NAME));
  for (const p of to.PARAMS) {
    const q = from.BY_P.get(p.P);
    if (!q || q.label !== p.label) continue;
    const x = a[q.offset];
    let v = x;
    if (p.target) { const P = from.TARGETS[x] ?? 0; v = to.placeOf(P); if (P && !v) r.dropped.push(`${q.group} target ${from.targetLabel(x)}`); }
    else if (p.waves) v = wave(x);
    else if (p.options && !p.options.some(([k]) => k === x)) { v = p.options[0][0]; if (p.label === 'Output') r.approximated.push('Output FX → Stereo 1'); }
    if (p.set) p.set(d, v); else d[p.offset] = v;
    if (p.target === 'lfo') d[at(LFO_VOICE + p.part)] = v ? d[at(LFO_VOICE + p.part)] : a[at(LFO_VOICE + p.part)];
  }
  if (from.BY_KEY.has('fxtype') && a[from.BY_KEY.get('fxtype').offset]) r.dropped.push('The effect');
  if (from.BY_KEY.has('nte1') && !to.BY_KEY.has('nte1')) r.dropped.push('MIDI notes of the voices');
  r.mapped.push('Every setting both units have');
  return d;
}

/** U: { id, model (kitModel), waves: its waveforms in words of the shared model, pw }; family(): [{ id, model }] of the others. */
export function lxrTranslator(U, family = () => []) {
  const { model } = U, { BY_KEY, SIZE, initKit, SPAN, BY_P, TARGETS } = model, FAMILY = U.id, wave = (x) => U.waves[x] ?? 'sine';
  const get = (d, id) => { const p = BY_KEY.get(id); return p ? d[p.offset] : undefined; };
  const put = (d, id, v) => { const p = BY_KEY.get(id); if (!p || !num(v)) return; const x = p.options ? v : clamp(v, 0, p.max); if (p.set) p.set(d, x); else d[p.offset] = x; };

  function sound(d, v, decay) {
    const g = (id) => get(d, id + v), w = g('wave'), osc = [], pan = g('pan');
    const main = { on: true, wave: wave(w), coarse: g('coarse') - 60, fine: Math.round((g('fine') - 63) * 0.8), level: 1, ...(U.pw && w === 5 ? { pulseWidth: unit(g('pw')) } : {}) };
    if (v === 4) { main.level = 1 - unit(g('nmix')); osc.push(main, { on: true, wave: 'noise', level: unit(g('nmix')) }); }
    else if (v < 4) { osc.push(main); if (g('fmmod') === 1 && g('fmamt')) { main.level = 1 - unit(g('fmamt')); osc.push({ on: true, wave: wave(g('fmwav')), coarse: g('fmfrq') - 60, fine: 0, level: unit(g('fmamt')) }); } }
    else osc.push(main);
    const type = FILTERS[g('ftyp')], dest = get(d, `ldst${v}`), target = { coarse: 'pitch', ffrq: 'filter', vol: 'amp', pan: 'pan' }[BY_P.get(TARGETS[dest])?.key.replace(/\d$/, '')];
    const own = dest >= SPAN[v - 1][0] && dest <= SPAN[v - 1][1];
    return {
      osc,
      ...(type ? { filter: { type, slope: 12, cutoff: unit(g('ffrq')), resonance: unit(g('fres')), envDepth: 0 } } : {}),
      ...(v < 5 ? { pitch: { envDepth: unit(g('pamt')), env: { attack: 0, decay: unit(g('mdec')) } } } : {}),
      amp: { level: unit(g('vol')), pan: 'manual', env: { attack: unit(g('atk')), decay: unit(get(d, decay)), sustain: 0, release: 0 } },
      ...(g('lamt') && own && target ? { lfo: [{ wave: LFOS[g('lwav')] ?? 'sine', rate: unit(g('lfrq')), fade: 0, target, depth: unit(g('lamt')) }] } : {}),
      ...(g('drv') ? { effects: { distortion: { type: 'overdrive', level: unit(g('drv')) } } } : {}),
      voicePan: (pan - 63) / 63,
    };
  }

  function toCommon(d) {
    const notes = NOTES.map(([label, v, note, decay]) => {
      const { voicePan, ...s } = sound(d, v, decay);
      return { note, label, name: label, level: unit(get(d, `vol${v}`)), pan: Math.max(-1, Math.min(1, voicePan)), muteGroup: v === 6 ? 1 : 0, sound: s };
    });
    return { model: COMMON_MODEL, kind: 'rhythm', name: nameOf(d), voice: { mode: 'mono' }, ...notes[0].sound, notes, extra: { family: FAMILY, model: FAMILY, match: hashBytes(d.slice(8)), kit: toBase64(d) } };
  }

  /** One sound into one place of NOTES. */
  function place(d, i, s, r) {
    const [, v, , decay] = NOTES[i], w = (id, x) => put(d, id + v, x);
    const list = (s.osc ?? []).filter((o) => o && o.on !== false && (o.level ?? 1) > 0), tone = list.find((o) => o.wave !== 'noise'), noise = list.find((o) => o.wave === 'noise');
    const main = v === 4 ? tone ?? noise : tone && noise && v >= 5 ? noise : tone ?? noise;
    if (main) {
      const name = String(main.wave ?? 'sine'), k = BACK[name];
      if (k == null) r.approximated.push(`${name.replace(/^\w+:/, '')} → Sine`); else r.mapped.push('Waveform');
      w('wave', U.pw && num(main.pulseWidth) && k === 3 ? 5 : k ?? 0); if (U.pw && num(main.pulseWidth)) w('pw', main.pulseWidth * 127);
      if (num(main.coarse)) { w('coarse', 60 + main.coarse); r.mapped.push('Pitch'); }
      if (num(main.fine)) w('fine', 63 + main.fine / 0.8);
    }
    if (v === 4) { const a = tone ? tone.level ?? 1 : 0, b = noise ? noise.level ?? 1 : 0; if (a + b) w('nmix', (127 * b) / (a + b)); if (b) r.mapped.push('Noise'); }
    const second = list.find((o) => o !== main && !(v === 4 && o === noise));
    if (second && v < 4) {
      const a = main.level ?? 1, b = second.level ?? 1;
      w('fmmod', 1); w('fmwav', BACK[second.wave] ?? 0); w('fmamt', (127 * b) / (a + b)); if (num(second.coarse)) w('fmfrq', 60 + second.coarse); r.approximated.push('Second oscillator → FM oscillator, mixed');
    } else { if (v < 4) w('fmamt', 0); if (second) r.dropped.push('Second oscillator'); }
    if (list.length > 2) r.dropped.push('Oscillators beyond the second');
    if (s.filter) {
      const k = { lpf: 0, hpf: 1, bpf: 2 }[s.filter.type]; w('ftyp', k ?? 7); if (num(s.filter.cutoff)) w('ffrq', s.filter.cutoff * 127); if (num(s.filter.resonance)) w('fres', s.filter.resonance * 127); r.mapped.push('Filter');
      if (s.filter.envDepth) r.dropped.push('Filter envelope');
    } else w('ftyp', 7);
    if (s.pitch && v < 5) { w('pamt', Math.max(0, s.pitch.envDepth ?? 0) * 127); if (num(s.pitch.env?.decay)) w('mdec', s.pitch.env.decay * 127); if ((s.pitch.envDepth ?? 0) < 0) r.dropped.push('Pitch envelope from below'); else r.mapped.push('Pitch envelope'); }
    const e = s.amp?.env;
    if (e) { if (num(e.attack)) w('atk', e.attack * 127); put(d, decay, (e.sustain ?? 0) > 0.5 ? 110 : (e.decay ?? 0.3) * 127); r.mapped.push('Envelope'); if (e.sustain > 0) r.approximated.push('Sustain → a longer decay'); }
    if (num(s.amp?.level)) w('vol', s.amp.level * 127);
    const l = (s.lfo ?? []).find((x) => x && ['pitch', 'filter', 'amp', 'pan'].includes(x.target) && num(x.depth));
    if (l) { const t = { pitch: 'coarse', filter: 'ffrq', amp: 'vol', pan: 'pan' }[l.target], P = BY_KEY.get(t + v).P, [a] = SPAN[v - 1]; put(d, `ldst${v}`, TARGETS.indexOf(P, a)); w('lamt', Math.abs(l.depth) * 127); w('lsnc', 0); if (num(l.rate)) w('lfrq', l.rate * 127); w('lwav', { sine: 0, triangle: 1, saw: 2, square: 4, 'sample-hold': 5 }[l.wave] ?? 0); r.approximated.push('LFO'); } else { w('lamt', 0); if (s.lfo?.length) r.dropped.push('LFOs'); }
    const fx = Object.values(s.effects ?? {}).filter((x) => x && (x.level ?? 0) > 0), bad = fx.find((x) => /dist|drive|fuzz/i.test(x.type ?? ''));
    w('drv', bad ? bad.level * 127 : 0); if (bad) r.mapped.push('Overdrive'); if (fx.length > (bad ? 1 : 0)) r.dropped.push('Effects other than overdrive');
  }

  function fromCommon(c, base) {
    const r = emptyReport();
    if (c?.extra?.family === FAMILY && c.extra.kit) {
      const d = fromBase64(c.extra.kit);
      if (d.length === SIZE) { r.mapped.push('The whole kit (the same instrument)'); return { data: d, report: tidy(r), choices: [] }; }
    }
    const kin = c?.extra?.kit && family().find((x) => x.id === c.extra.family);
    if (kin) { const d = fromBase64(c.extra.kit); if (d.length === kin.model.SIZE) return { data: convert(kin.model, d, model, r), report: tidy(r), choices: [] }; }
    let d = Uint8Array.from(base?.length === SIZE ? base : initKit());
    if (c?.name) d = putName(d, c.name);
    const notes = (c?.notes ?? []).filter((n) => n?.sound), taken = new Set();
    if (notes.length) {
      const free = (list) => (list ?? []).find((i) => !taken.has(i));
      const todo = notes.map((n) => { const text = `${n.label ?? ''} ${n.name ?? ''}`; const own = NOTES.findIndex(([l]) => l === n.label), i = free(own < 0 ? [] : [own]) ?? free(KINDS.find(([re]) => re.test(text))?.[1]) ?? free(KEYS[n.note]); if (i != null) taken.add(i); return [n, i]; });
      let left = 0;
      for (const [n, at] of todo) {
        const i = at ?? free([0, 1, 2, 3, 4, 5, 6]);
        if (i == null) { left++; continue; }
        taken.add(i);
        place(d, i, n.sound, r);
        if (num(n.level)) put(d, `vol${NOTES[i][1]}`, n.level * 127);
        if (num(n.pan)) put(d, `pan${NOTES[i][1]}`, 63 + n.pan * 63);
      }
      if (left) r.dropped.push(`${left} drum sound${left === 1 ? '' : 's'}: the unit has seven`);
      if (taken.has(5) && taken.has(6)) r.approximated.push('Closed and open hat share one sound: only their decays differ');
    } else if (c?.osc?.length) { place(d, 0, c, r); r.approximated.push('One sound: it becomes Drum 1, the other voices stay'); } else r.dropped.push('Drum sounds made of samples: this instrument has none');
    return { data: d, report: tidy(r), choices: [] };
  }
  return { toCommon, fromCommon };
}
