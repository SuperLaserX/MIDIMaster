// Nord Drum 2 and 3P programs <-> the shared synth model (core/mainlib/common.js). A kit is six rhythm notes, one per channel, each
// with its sound (oscillator, noise, filter, decay, pitch bend, level, pan); its first channel is also the sound a synth
// reads. The same model gets every byte back from `extra`.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, tidy, hashBytes } from './translate-helpers.js';
import { CHANNELS, NOTES, range } from './clavia-norddrum-common.js';

const num = (v) => typeof v === 'number' && Number.isFinite(v);
const FILTERS = [['lpf', 12], ['lpf', 24], ['bpf', 6], ['bpf', 12], ['hpf', 12], ['hpf', 24], ['hpf', 24]];

/** t: how the model holds its wave names, the tone / noise balance and its middles (see clavia-norddrum2.js). */
export function kitTranslator(family, D, t) {
  const top = (id) => D.FIELDS[`${id}1`].max, mid = (id) => top(id) / 2;
  function sound(d, c) {
    const g = (id) => D.read(d, id + (c + 1)), w = t.waves[g('wave')] ?? 'A1', tone = t.toneLevel(g), noise = t.noiseLevel(g), [type, slope] = FILTERS[g('ftype')] ?? FILTERS[0];
    return {
      osc: [{ on: tone > 0, wave: t.wave(w), coarse: g('pitch') / 2 - 60, fine: 0, level: tone }, { on: noise > 0, wave: 'noise', level: noise }],
      filter: { type, slope, cutoff: g('ffreq') / 50, resonance: g('fres') / 20, envDepth: g('nenv') / mid('nenv') - 1, env: { attack: 0, decay: g('ndec') / 50, sustain: 0, release: 0 } },
      pitch: { envDepth: t.bend ? t.bend.read(g) : g('bend') / mid('bend') - 1, env: { attack: 0, decay: g('btime') / 50 } },
      amp: { level: g('level') / 50, pan: 'manual', env: { attack: 0, decay: g(tone >= noise ? 'dec' : 'ndec') / 50, sustain: 0, release: 0 } },
      ...(g('dist') ? { effects: { distortion: { type: ['overdrive', 'lo-fi', 'ring mod'][g('dty')] ?? 'overdrive', level: g('dist') / 50 } } } : {}),
    };
  }
  function toCommon(d) {
    const notes = range(CHANNELS).map((c) => {
      const g = (id) => D.read(d, id + (c + 1)), s = sound(d, c);
      return { note: NOTES[c], label: `CH ${c + 1}`, name: s.osc[0].on ? `Tone ${t.waves[g('wave')] ?? g('wave')}` : 'Noise', level: g('level') / 50, pan: g('pan') / mid('pan') - 1, muteGroup: g('mute'), sound: s };
    });
    return { model: COMMON_MODEL, kind: 'rhythm', name: '', voice: { mode: 'mono' }, ...sound(d, 0), notes, extra: { family, model: family, match: hashBytes(d), kit: toBase64(d) } };
  }
  /** One sound into one channel. */
  function put(d, c, s, r) {
    const n = c + 1, w = (id, v) => D.write(d, id + n, clamp(v, 0, D.FIELDS[id + n].max)), list = (s.osc || []).filter((o) => o && o.on !== false && (o.level ?? 1) > 0);
    const tone = list.find((o) => o.wave !== 'noise'), noise = list.find((o) => o.wave === 'noise'), extraOscs = list.filter((o) => o !== tone && o !== noise).length;
    if (tone) {
      const name = String(tone.wave ?? 'sine'), own = t.waves.indexOf(/^rom:Drum (\w+)$/.exec(name)?.[1] ?? '');
      const k = own >= 0 ? own : t.waves.indexOf(t.back[name] ?? t.percussion);
      w('wave', Math.max(0, k));
      (own >= 0 || t.back[name] ? r.mapped : r.approximated).push(own >= 0 || t.back[name] ? 'Wave' : `${name.replace(/^\w+:/, '')} → ${t.waves[k]}`);
      const semis = num(tone.coarse) ? tone.coarse + (tone.fine ?? 0) / 100 : 0;
      w('pitch', (60 + semis) * 2); r.mapped.push('Pitch');
    }
    if (extraOscs) r.dropped.push(`${extraOscs} oscillator(s) beyond tone and noise`);
    if (list.length) t.setMix(w, tone ? tone.level ?? 1 : 0, noise ? noise.level ?? 1 : 0);
    if (s.filter) {
      const f = s.filter, k = FILTERS.findIndex(([a, b]) => a === f.type && b >= Math.min(24, f.slope ?? 12));
      w('ftype', k < 0 ? 1 : k); if (num(f.cutoff)) w('ffreq', f.cutoff * 50); if (num(f.resonance)) w('fres', f.resonance * 20);
      if (num(f.envDepth)) w('nenv', (1 + f.envDepth) * mid('nenv')); if (num(f.env?.decay)) w('ndec', f.env.decay * 50);
      r.approximated.push('Filter → the noise\'s filter');
    }
    if (num(s.pitch?.envDepth)) { if (t.bend) t.bend.write(w, s.pitch.envDepth); else w('bend', (1 + s.pitch.envDepth) * mid('bend')); if (num(s.pitch.env?.decay)) w('btime', s.pitch.env.decay * 50); r.mapped.push('Pitch bend'); }
    const e = s.amp?.env;
    if (e) { const v = (e.sustain ?? 0) > 0.5 ? 50 : (e.decay ?? 0.3) * 50; if (tone) w('dec', v); if (!s.filter?.env) w('ndec', v); if (e.attack > 0.05) r.dropped.push('Attack of the envelope'); r.approximated.push('Envelope → Decay'); }
    if (num(s.amp?.level)) w('level', s.amp.level * 50);
    if (s.lfo?.length) r.dropped.push('LFOs');
    const fx = Object.values(s.effects ?? {}).filter((x) => x && (x.level ?? 0) > 0), bad = fx.find((x) => /dist|drive|fuzz|lo-fi|ring/i.test(x.type ?? ''));
    if (bad) { w('dist', bad.level * 50); w('dty', /ring/i.test(bad.type) ? 2 : /lo-fi/i.test(bad.type) ? 1 : 0); r.mapped.push('Distortion'); }
    if (fx.length > (bad ? 1 : 0)) r.dropped.push('Effects other than distortion');
  }
  function fromCommon(c, base) {
    const r = emptyReport();
    if (c?.extra?.family === family && c.extra.kit) {
      const d = fromBase64(c.extra.kit);
      if (d.length === D.SIZE) { r.mapped.push('the whole kit (the same instrument)'); return { data: d, report: tidy(r), choices: [] }; }
    }
    const d = Uint8Array.from(base?.length === D.SIZE ? base : D.init()), notes = (c?.notes ?? []).filter((n) => n?.sound).slice(0, CHANNELS);
    if (notes.length) {
      notes.forEach((n, i) => { put(d, i, n.sound, r); if (num(n.level)) D.write(d, `level${i + 1}`, n.level * 50); if (num(n.pan)) D.write(d, `pan${i + 1}`, (1 + n.pan) * mid('pan')); D.write(d, `mute${i + 1}`, n.muteGroup ? 1 : 0); });
    } else if (c?.osc?.length) { put(d, 0, c, r); r.approximated.push('One sound: it becomes CH 1, the other channels stay'); } else r.dropped.push('Drum sounds made of samples: this instrument has none');
    return { data: d, report: tidy(r), choices: [] };
  }
  return { toCommon, fromCommon };
}
