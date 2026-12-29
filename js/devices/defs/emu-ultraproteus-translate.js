// Presets of the E-mu UltraProteus <-> the shared model (core/mainlib/common.js).
//
// A preset is two instruments (samples), each with its own level, pitch, pan, alternate volume envelope and Z-plane filter: they
// become two oscillators; the first sounding one gives the amplifier envelope and the filter. What moves pitch, volume and filter
// is read from the modulation cords. Effects belong to the midimap, not to the preset.
// `extra` carries the values (family "emu-ultraproteus"). The instruments and filters are found by the names the unit gave when it
// was connected: without them the preset keeps the instruments it has, and the report says so.
//
// Assumptions: times are fractions of 0-99, an amount of 127 is full depth; Morph is the cutoff of the filters called ...Pole;
// with the alternate envelope off, the instrument's own envelope is not known and is left out.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { paramIO, tidy, placeFeatureReported, nearestName, hashBytes, clamp } from './translate-helpers.js';
import * as P from './emu-ultraproteus-params.js';

const FAMILY = 'emu-ultraproteus', SHAPES = ['sample-hold', 'triangle', 'sine', 'saw', 'square'];
const PLAIN = { 'Oct 1 Sine': 'sine', Triangle: 'triangle', Square: 'square', Sawtooth: 'saw', 'Noise Non-X': 'noise' };
const KITS = ['Standard 1', 'Rock Perc 1', 'G. MIDI 1'], NEEDS_NAMES = 'connect the unit once: its own lists give the names';
const { P: A, L: I } = P, LAYERS = [A.pri, A.sec];
const PWHL = 0, LFO = [7, 8], AUX = 9, KEY = 0, VEL = 1, TO = { pitch: 1, volume: 4, morph: 34 };
const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const u = (v, max = 127) => Math.max(0, Math.min(1, v / max)), sum1 = (l) => Math.max(-1, Math.min(1, l.reduce((a, b) => a + b, 0)));
/** The low pass filters by their names: poles and Q; null for all others. */
export const poleFilter = (name) => { const m = /(\d) ?pole/i.exec(name ?? ''), q = /(lo|md|mid|hi)q/i.exec(name ?? ''); return m && q ? { type: 'lpf', slope: 6 * Number(m[1]), resonance: { lo: 0.1, md: 0.4, mid: 0.4, hi: 0.7 }[q[1].toLowerCase()] } : null; };

export function ultraTranslator(params) {
  const feats = () => P.layoutOf(null).instruments.filter(([, n]) => !/^(none|off)$/i.test(n)).map(([value, label]) => ({ value, label, id: PLAIN[label] ?? null }));

  function instrument(id, what, r, choices, key) {
    const list = feats(), text = String(id).replace(/^(rom|sample):/, ''), rom = text !== String(id);
    const own = list.find((f) => norm(f.label) === norm(text));
    if (own) { r.mapped.push(what); return own.value; }
    const near = rom ? nearestName(text, list.map((f) => f.label)) : -1;
    const l = near >= 0 ? list.map((f, i) => (i === near ? { ...f, id: f.id ?? 'relative' } : f)) : list;
    return placeFeatureReported(r, choices, what, 'osc-wave', id, l, near >= 0 ? l[near].id : 'saw', { param: key });
  }

  function toCommon(d, ctx) {
    const l = P.layoutOf(ctx), w = (n) => P.word(d, n), sounds = (b) => !P.isNone(l, w(b)), on = LAYERS.filter(sounds), f = on[0] ?? A.pri;
    const cords = (base) => Array.from({ length: P.CORDS }, (_, i) => [w(base + 3 * i), w(base + 3 * i + 1), w(base + 3 * i + 2)]);
    const rt = cords(A.rt), no = cords(A.on), own = f === A.sec ? 2 : 1, hits = (to) => ([, b]) => b === to || b === to + own;
    const by = (list, from, to, scale = 1) => sum1(list.filter((c) => c[0] === from && hits(to)(c)).map((c) => (c[2] / 127) * scale));
    const lfo = [A.lfo1, A.lfo2], moved = (n, to) => by(rt, LFO[n], to, w(lfo[n] + 4) / 127), aux = (to) => by(rt, AUX, to, w(A.aux + 6) / 127);
    const env = (at) => ({ attack: u(w(at), 99), decay: u(Math.min(99, w(at + 1) + w(at + 2)), 99), sustain: u(w(at + 3), 99), release: u(w(at + 4), 99) });
    const bend = w(A.bend), wheel = rt.some((c) => c[0] === PWHL && hits(TO.pitch)(c)), filterName = l.filters.find(([n]) => n === w(f + I.filter))?.[1] ?? null, pole = w(f + I.filterReverse) ? null : poleFilter(filterName);
    const wave = (b) => { const n = P.instrumentName(l, w(b)); return PLAIN[n] ?? `rom:${n ?? `Set ${w(b) >> 8} no. ${w(b) & 255}`}`; };
    return {
      model: COMMON_MODEL, kind: 'patch', name: P.nameOf(d),
      voice: { mode: w(f + I.solo) ? 'mono' : 'poly', portamento: { on: !!w(f + I.portRate), time: u(w(f + I.portRate)) }, ...(bend < 13 && wheel ? { bendUp: bend, bendDown: bend } : {}) },
      osc: LAYERS.map((b) => ({ on: sounds(b), wave: wave(b), coarse: w(b + I.coarse), fine: Math.round((w(b + I.fine) / 64) * 100), level: u(w(b + I.volume)) })),
      pitch: { lfo1: moved(0, TO.pitch), lfo2: moved(1, TO.pitch), envDepth: aux(TO.pitch), env: { attack: u(w(A.aux + 1), 99), decay: u(w(A.aux + 3), 99) }, target: 'osc1+2' },
      ...(pole ? { filter: { ...pole, cutoff: u(w(f + I.morph), 255), keyTrack: by(no, KEY, TO.morph), envDepth: aux(TO.morph), lfo1: moved(0, TO.morph), lfo2: moved(1, TO.morph), env: env(A.aux + 1) } } : {}),
      amp: { level: Math.max(0, ...on.map((b) => u(w(b + I.volume)))), lfo1: moved(0, TO.volume), lfo2: moved(1, TO.volume), pan: on.every((b) => !w(b + I.pan)) ? 'off' : 'manual', ...(w(f + I.alt) ? { env: env(f + I.attack) } : {}) },
      lfo: lfo.map((b) => ({ wave: SHAPES[w(b)] ?? 'triangle', rate: u(w(b + 1)), fade: u(w(b + 2)) })),
      velocity: { on: true, depths: Object.fromEntries([['level', by(no, VEL, TO.volume)], ...(pole ? [['cutoff', by(no, VEL, TO.morph)]] : [])].filter(([, x]) => x)) },
      extra: { family: FAMILY, model: FAMILY, names: LAYERS.map((b) => P.instrumentName(l, w(b))), preset: toBase64(d), match: hashBytes(d) },
    };
  }

  function fromCommon(c, base) {
    const d = Uint8Array.from(base), r = emptyReport(), choices = [], { set } = paramIO(params, r), l = P.layoutOf(null), list0 = feats();
    if (c.extra?.family === FAMILY && c.extra.preset) { d.set(fromBase64(c.extra.preset).subarray(0, d.length)); r.mapped.push(`all ${d.length / 2} values`); return { data: d, report: tidy(r), choices }; }
    const p = (n, v, what) => { const q = params.find((x) => x.num === n && !/^f.\.\dl/.test(x.key)); if (q) set(d, q.key, v, what); }, raw = (n, v) => P.setWord(d, n, v);
    d.set(P.initPreset(c.name || 'Init')); raw(A.on + 2, 0);
    const cord = { on: [], rt: [[PWHL, TO.pitch, 0]] };
    const finish = () => {
      for (const [k, at, free] of [['on', A.on, [KEY, 0, 0]], ['rt', A.rt, [PWHL, 0, 0]]]) for (let i = 0; i < P.CORDS; i++) (cord[k][i] ?? free).forEach((v, j) => p(at + 3 * i + j, v));
      return { data: d, report: tidy(r), choices };
    };
    const sound = (b, id, what) => { if (list0.length) raw(b, instrument(id, what, r, choices, `p${b}`)); else r.dropped.push(`${what} (${NEEDS_NAMES})`); };
    raw(A.sec, 0);
    if (c.kind === 'rhythm') {
      const kit = KITS.map((n) => list0.find((f) => f.label === n)).find(Boolean) ?? list0[0];
      if (kit) { raw(A.pri, kit.value); r.approximated.push(`Drum kit -> ${kit.label}`); choices.push({ what: 'Drum kit', wanted: c.name || 'drum kit', kind: 'osc-wave', id: 'rom:drums', options: list0.map((f) => [f.value, f.label]), suggested: kit.value, param: `p${A.pri}` }); }
      cord.on.push([VEL, TO.volume, 64]);
      r.dropped.push('The drums\' own sounds and settings (the unit has ready-made kits)');
      return finish();
    }
    const s = (x, max = 127) => Math.round(clamp((x ?? 0) * max, -max, max)), v = c.voice || {}, a = c.amp || {}, ph = c.pitch || {}, fl = c.filter || {}, bal = c.mix?.balance ?? 0;
    const sounding = (c.osc || []).filter((o) => o && o.on !== false), list = sounding.slice(0, 2);
    if (sounding.length > 2) r.dropped.push('Oscillators beyond two');
    if (!list.length) list.push({ wave: 'saw' });
    // the low pass of the unit's list that comes nearest: its poles first, then its Q
    const poles = l.filters.map(([id, n]) => [id, poleFilter(n), n]).filter(([, f]) => f), slope = fl.slope ?? 24, res = fl.resonance ?? 0;
    const pole = !c.filter || (fl.type && fl.type !== 'lpf') ? null : poles.sort((x, y) => Math.abs(x[1].slope - slope) - Math.abs(y[1].slope - slope) || Math.abs(x[1].resonance - res) - Math.abs(y[1].resonance - res))[0];
    list.forEach((o, n) => {
      const b = LAYERS[n], W = n ? 'Secondary' : 'Primary';
      sound(b, o.wave || 'saw', `${W} instrument`);
      let coarse = typeof o.coarse === 'number' ? Math.round(o.coarse) : 0;
      if (typeof o.coarse === 'string') { coarse = o.coarse === 'wide+' ? 24 : -24; r.approximated.push(`Oscillator ${n + 1} range ${o.coarse} -> two octaves`); }
      coarse += clamp((v.octave ?? 0) * 12, -24, 24);
      if (Math.abs(coarse) > 36) r.approximated.push(`Oscillator ${n + 1} pitch beyond three octaves: clipped`);
      p(b + I.coarse, clamp(coarse, -36, 36), 'Pitch'); p(b + I.fine, Math.round(clamp(((o.fine ?? 0) / 100) * 64, -64, 64)));
      p(b + I.volume, Math.round(clamp((o.level ?? (n ? Math.min(1, 1 + bal) : Math.min(1, 1 - bal))) * (a.level ?? 1) * 127, 0, 127)), 'Levels');
      if (a.env) { p(b + I.alt, 1); [a.env.attack, 0, a.env.decay, a.env.sustain ?? 1, a.env.release].forEach((x, i) => p(b + I.attack + i, Math.round(clamp((x ?? 0) * 99, 0, 99)))); r.mapped.push('Amplifier envelope (alternate envelope)'); }
      if (v.mode && v.mode !== 'poly') p(b + I.solo, 2);
      if (v.portamento?.on) p(b + I.portRate, Math.round(clamp((v.portamento.time ?? 0.3) * 127, 1, 127)), 'Portamento');
      if (pole) { p(b + I.filter, pole[0]); p(b + I.morph, Math.round(clamp((fl.cutoff ?? 1) * 255, 0, 255))); }
    });
    if (c.filter) {
      if (pole) r.approximated.push(`Filter -> ${pole[2]}, its Morph as the cutoff`);
      else if ((fl.cutoff ?? 1) < 1 || fl.envDepth || (fl.type && fl.type !== 'lpf')) r.dropped.push(`Filter (${l.filters.length ? 'no filter of this kind by its name' : NEEDS_NAMES})`);
    }
    if (v.mode) { r.mapped.push('Voice mode'); if (!['poly', 'mono'].includes(v.mode)) r.approximated.push(`${v.mode} -> solo mode`); }
    if (typeof v.bendUp === 'number') { p(A.bend, clamp(Math.abs(v.bendUp), 0, 12), 'Bend range'); if (typeof v.bendDown === 'number' && Math.abs(v.bendDown) !== Math.abs(v.bendUp)) r.dropped.push('Another bend range down'); }
    // every cord has its own amount: an LFO and the auxiliary envelope stay at full
    const move = (from, to, x, what) => { if (!x) return; cord.rt.push([from, to, s(x)]); r.mapped.push(what); };
    [A.lfo1, A.lfo2].forEach((b, n) => {
      const o = c.lfo?.[n], moves = [[TO.pitch, ph[`lfo${n + 1}`], 'pitch'], [TO.volume, a[`lfo${n + 1}`], 'volume'], ...(pole ? [[TO.morph, fl[`lfo${n + 1}`], 'the filter']] : [])];
      if (o) {
        if (o.wave) { const i = SHAPES.indexOf(o.wave); p(b, i < 0 ? 1 : i, i < 0 ? undefined : `LFO ${n + 1} shape`); if (i < 0) r.approximated.push(`LFO ${n + 1} ${o.wave} -> Triangle`); }
        if (o.rate !== undefined) p(b + 1, Math.round(clamp(o.rate * 127, 0, 127)), `LFO ${n + 1} rate`);
        p(b + 2, Math.round(clamp((o.fade ?? 0) * 127, 0, 127)));
      }
      p(b + 4, moves.some(([, x]) => x) ? 127 : 0);
      for (const [to, x, name] of moves) move(LFO[n], to, x, `LFO ${n + 1} to ${name}`);
    });
    // one auxiliary envelope: the filter's, else the pitch's
    const cutEnv = pole && fl.envDepth, e = cutEnv ? fl.env : ph.env, five = [e?.attack, 0, e?.decay, cutEnv ? e?.sustain ?? 1 : 0, cutEnv ? e?.release : 0];
    p(A.aux + 6, cutEnv || ph.envDepth ? 127 : 0); if (cutEnv || ph.envDepth) five.forEach((x, i) => p(A.aux + 1 + i, Math.round(clamp((x ?? 0) * 99, 0, 99))));
    if (cutEnv) move(AUX, TO.morph, fl.envDepth, 'Filter envelope (auxiliary)');
    if (ph.envDepth) { move(AUX, TO.pitch, ph.envDepth, 'Pitch envelope (auxiliary)'); if (cutEnv) r.approximated.push('Pitch envelope: the filter\'s'); }
    if (c.velocity?.on !== false) { const x = c.velocity?.depths?.level, cut = c.velocity?.depths?.cutoff; cord.on.push([VEL, TO.volume, s(x ?? 0.5)]); if (x) r.mapped.push('Velocity to the level'); if (cut && pole) { cord.on.push([VEL, TO.morph, s(cut)]); r.mapped.push('Velocity to the filter'); } }
    if (fl.keyTrack && pole) { cord.on.push([KEY, TO.morph, s(fl.keyTrack)]); r.mapped.push('Filter key track'); }
    if (c.osc?.some((o) => o?.sync)) r.dropped.push('Oscillator sync');
    if (c.osc?.some((o) => o?.pulseWidth !== undefined || o?.pwmDepth)) r.dropped.push('Pulse width');
    if (c.mix?.ring || c.mix?.crossMod) r.dropped.push('Ring / cross modulation');
    if (c.tone && (c.tone.bass || c.tone.treble)) r.dropped.push('Tone (bass/treble)');
    if (c.controller?.depths && Object.keys(c.controller.depths).length) r.dropped.push('Controller depths');
    for (const [k, x] of Object.entries(c.effects || {})) if (x && x.on !== false && (x.level ?? 1) > 0) r.dropped.push(`Effect ${x.type || k} (effects belong to the midimap)`);
    return finish();
  }
  return { toCommon, fromCommon };
}
