// The settings of the MoonWind and MoonWind Mk II with their displays' texts, from their programs (jomox-moonwind-format.js).
// A setting with a controller is heard at once; the others (LATER) after Store.
import { word, setWord, AT, STEPS, TRACKS, upTo } from './jomox-moonwind-format.js';

export const LATER = 'No controller: heard after Store.';
const chOf = (ctx) => (ctx?.channel ?? 0) & 15, cc = (ctx, n, v) => [0xb0 | chOf(ctx), n, v & 127];
const list = (names) => names.map((n, i) => [i, n]), n3 = (v) => String(v).padStart(3, '0');

// ------------------------------------------------------------------ the names behind the numbers
export const SHAPES = ['Lp', 'Hp', 'Bp', 'Nt'], ROUTINGS = ['Stereo', 'Parallel', 'Serial', 'Feedback', 'Feedbk P'];
export const INPUTS = { mk1: ['FilFX', '---FX', 'Fil--'], mk2: ['FilFX', '---FX', 'Fil--', 'NzeFX'] };
export const WAVES = ['Sdo', 'Sup', 'Tri', 'Sin', 'R50', 'R75', 'R87', 'R25', 'R12'];
/** LFO rates from 128 on follow the tempo. */
export const SYNCS = ['S32', 'S16', 'S8h', 'S4h', 'S2h', 'S1B', 'S2B', 'S4B', 'S8B', 'S3t', 'S6t', 'S8t', 'S4t', 'S2t', 'S1t'];
export const EFFECTS = [
  ['Chorus+Reverb', 'Revb', 'Rate', 'CMix'], ['Flanger+Reverb', 'Revb', 'Rate', 'FMix'], ['Tremolo+Reverb', 'Revb', 'Rate', 'TMix'], ['Pitch Shift', 'Ptch', '', ''],
  ['Pitch Echo', 'Ptch', 'Dely', 'Echo'], ['Test no FX', '', '', ''], ['Reverb 1', 'Time', 'HFil', 'LFil'], ['Reverb 2', 'Time', 'HFil', 'LFil'],
  ['Stereo Delay', 'TimL', 'TimR', 'PPng'], ['Delay + Chorus', 'Time', 'DMix', 'CMix'], ['Wave Guide 1', 'PipA', 'Rflx', 'Filt'], ['Wave Guide 2', 'PipA', 'PipB', 'Rflx'],
  ['Bit Crusher', 'Bits', 'Quan', 'Chor'], ['Warp Tracker', 'Trac', 'VCO', 'Chor'], ['Warp 2', 'Pipe', 'LFRt', 'Warp'], ['Formant Voxer', 'F1pt', 'F2dt', 'Revb'],
];
export const CV_TO = ['Cutoff', 'Q', 'Resonce', 'Fil Mde', 'LFO Rat', 'LFO Int', 'LFO Wav', 'FX Par1', 'FX Par2', 'FX Par3', 'FXFeedb', 'FX ALG', 'NoisVol', 'MetalNz', 'CutSlid', 'VCA'];
/** Clock divider -> the length of a step, as the manual lists it. */
const STEP_LENGTH = { 1: '1/32', 2: '1/16', 3: '1/8 triplet', 4: '1/8', 6: '1/4 triplet', 8: '1/4', 12: '1/2 triplet', 16: '1/2', 32: '1/1' };

export const G = {
  left: 'Filter left', right: 'Filter right', route: 'Routing', noise: 'Noise', fx: 'Effect', lfoL: 'LFO left', lfoR: 'LFO right', amt: 'Envelope amounts',
  fil: 'FIL Envelope', vca: 'VCA Envelope', out: 'VCA', cv: 'CV inputs',
};
const rateText = (v) => SYNCS[v - 128] ?? n3(v);
const rateOf = (t) => { const s = String(t).trim(), i = SYNCS.findIndex((x) => x.toLowerCase() === s.toLowerCase()); return i >= 0 ? 128 + i : /^\d+$/.test(s) ? Number(s) : null; };
const six = (v) => (v > 31 ? `${v} or ${v + 64}` : String(v));

/** The settings of a preset; base: where it stands (in a sequence of the first MoonWind). live: false for no controllers. */
export function presetParams(m, base = 0, live = true) {
  const two = m.key === 'mk2', P = [];
  /** bits of word w. ccs(v, ctx): its messages; alone: the message writes the whole word, so it goes out only while the rest is 0 */
  const add = (group, key, label, w, { shift = 0, bits = 14, ccs, alone, help, ...more }) => {
    const mask = (1 << bits) - 1;
    P.push({
      group, key, label, offset: base + 2 * w, size: 2, get: (d) => word(d, w, base) >> shift & mask, set: (d, v) => setWord(d, w, word(d, w, base) & ~(mask << shift) | (v & mask) << shift, base),
      help: [help, live && !ccs ? LATER : ''].filter(Boolean).join(' '),
      ...(live && ccs ? { send: (v, ctx, d) => (alone && d && word(d, w, base) & ~(mask << shift) & 0xffff ? null : ccs(v, ctx)) } : {}), ...more,
    });
  };
  const quarter = (n) => ({ min: 0, max: 511, ccs: (v, ctx) => cc(ctx, n, v >> 2), help: 'By MIDI in steps of 4; exact after Store.' });
  const cut = (n) => ({ min: 0, max: 511, ccs: (v, ctx) => [cc(ctx, n, v >> 7), cc(ctx, n + 1, v & 127)] });
  const q = two ? [22, 24, 23, 25] : [1, 2, 7, 3];
  [[G.left, 'l', 0], [G.right, 'r', 1]].forEach(([g, k, i]) => {
    add(g, `cut.${k}`, 'Cutoff', i, cut(16 + 2 * i)); add(g, `q.${k}`, 'Q', 2 + i, quarter(q[i])); add(g, `res.${k}`, 'Resonance', 4 + i, quarter(q[2 + i]));
    add(g, `shape.${k}`, 'Shape', 22 + i, { bits: 2, options: list(SHAPES), alone: true, ccs: (v, ctx) => cc(ctx, 115 + i, v), help: 'Low-pass, high-pass, band-pass or notch.' });
  });
  add(G.route, 'routing', 'Filter routing', 21, { bits: 3, options: list(ROUTINGS), alone: true, ccs: (v, ctx) => cc(ctx, 117, v), help: 'How the two filters are wired.' });
  add(G.route, 'input', 'Input routing', 24, { bits: 2, options: list(INPUTS[m.key]), ccs: (v, ctx) => cc(ctx, 118, v), help: `FilFX: filter and effect. ---FX: the effect alone. Fil--: the filter alone.${two ? ' NzeFX: not in the manual.' : ''}` });
  add(G.route, 'offset', 'Link offset', 25, { bits: 16, signed: true, min: -511, max: 511, get: (d) => word(d, 25, base) << 16 >> 16, set: (d, v) => setWord(d, 25, v, base), help: 'Right cutoff against the left one with Link on O.' });

  add(G.noise, 'noise', 'Noise', 20, two
    ? { shift: 4, bits: 10, min: 0, max: 1023, set: (d, v) => setWord(d, 20, word(d, 20, base) & 15 | Math.min(511, v) << 4, base), format: (v) => (v ? n3(v) : 'Off'), parse: (t) => (/^off$/i.test(t.trim()) ? 0 : Number(t)), help: '001 is white noise, higher is more metallic. The unit goes to 999, but takes only up to 511 by MIDI.' }
    : { shift: 4, bits: 9, min: 0, max: 511, format: (v) => (v ? n3(v) : 'Off'), parse: (t) => (/^off$/i.test(t.trim()) ? 0 : Number(t)), help: '001 is white noise, higher is more metallic.' });
  /** Seven bits, of which the Mk II's messages carry six. */
  const seven = (group, key, label, w, help) => add(group, key, label, w, { shift: 8, bits: 6, min: 0, max: 63, format: six, set: (d, v) => { const x = Math.min(31, v); setWord(d, w, word(d, w, base) & 255 | x << 8, base); }, help: [help, 'By MIDI 0-31.'].filter(Boolean).join(' ') });
  if (two) seven(G.noise, 'nvol', 'Volume', 21);

  add(G.fx, 'fx', 'Effect', 20, { bits: 4, options: list(EFFECTS.map((e) => e[0])), alone: true, relayout: true, ccs: (v, ctx) => cc(ctx, 110, v) });
  const fxMax = two ? 127 : 254, half = (n) => (two ? { bits: 8, ccs: (v, ctx) => cc(ctx, n, v) } : { ccs: (v, ctx) => cc(ctx, n, v >> 1) });
  for (const i of [0, 1, 2]) add(G.fx, `p${i + 1}`, `Parameter ${i + 1}`, 8 + i, { min: 0, max: fxMax, ...half(111 + i), dynamic: (d) => { const t = EFFECTS[word(d, 20, base) & 15][i + 1]; return { label: t || `Parameter ${i + 1}` }; } });
  add(G.fx, 'fb', 'Feedback', 11, { min: 0, max: fxMax, ...half(114) });

  [[G.lfoL, 'l', 12, 100], [G.lfoR, 'r', 15, 103]].forEach(([g, k, w, n]) => {
    const own = two ? 8 : 14;
    add(g, `rate.${k}`, 'Rate', w, { bits: own, min: 0, max: 127 + SYNCS.length, alone: two, ccs: (v, ctx) => (v < 128 ? cc(ctx, n, v) : null), format: rateText, parse: rateOf, help: 'S32 (1/32 note) to S1t (one bar of triplets) follow the tempo: heard after Store.' });
    add(g, `int.${k}`, 'Intensity', w + 2, { bits: own, min: 0, max: 127, alone: two, ccs: (v, ctx) => cc(ctx, n + 1, v) });
    add(g, `wave.${k}`, 'Wave', w + 1, two ? { bits: 8, min: 0, max: 63, format: n3, alone: true, ccs: (v, ctx) => (v < 9 ? cc(ctx, n + 2, v) : null), help: 'The unit draws the wave. By MIDI 000-008; the others are heard after Store.' }
      : { options: list(WAVES), ccs: (v, ctx) => cc(ctx, n + 2, v), help: 'Sdo, Sup: saw down, up. R50 to R12: pulses.' });
  });
  if (two) add(G.lfoL, 'slide', 'Slide', 26, { bits: 5, min: 0, max: 31, format: (v) => String(v + 1).padStart(2, '0'), parse: (t) => Number(t) - 1, help: 'From one step of the sequencer to the next, for both filters. 01: none.' });
  [['l', 'Left', 18, 106], ['r', 'Right', 19, 108]].forEach(([k, label, w, n]) => add(G.amt, `env.${k}`, label, w, {
    signed: true, min: -127, max: 127, get: (d) => word(d, w, base) << 16 >> 16, set: (d, v) => setWord(d, w, v, base), format: (v) => (v > 0 ? `+${v}` : String(v)),
    ccs: (v, ctx) => [cc(ctx, n, v > 0 ? 1 : 0), cc(ctx, n + 1, v > 0 ? v - 1 : v + 127)], help: two ? 'How much the FIL Envelope moves the cutoff.' : 'How much the envelope of the input moves the cutoff.',
  }));
  if (two) {
    add(G.out, 'gain', 'Gain', 7, { min: 0, max: 127 }); add(G.out, 'vcam', 'VCAm', 6, { min: 0, max: 127 });
    [['a', 'Attack', 8, 12], ['d', 'Decay', 9, 14], ['s', 'Sustain', 10, 13], ['r', 'Release', 11, 15]].forEach(([k, label, f, v]) => { seven(G.fil, `fil.${k}`, label, f); seven(G.vca, `vca.${k}`, label, v); });
    const AMOUNT = { 1: [24, 9], 2: [24, 2], 3: [23, 9], 4: [23, 2], 5: [22, 9], 6: [22, 2] }, DEST = { 1: [27, 0], 2: [27, 4], 3: [27, 8], 4: [27, 12], 5: [26, 8], 6: [26, 12] };
    const high = (v) => (v > 15 ? v + 96 : v);
    for (const n of upTo(6, 1)) {
      const [dw, ds] = DEST[n], [aw, as] = AMOUNT[n], side = n < 4 ? 'left' : 'right';
      const four = (v) => (v > 1 ? v + 12 : v); // two of the four bits travel, and the unit repeats the upper one
      add(G.cv, `cv${n}.to`, `CV${n} to`, dw, { shift: ds, bits: 4, keepNext: true, lineStart: true, options: ds === 12 ? [0, 1, 14, 15].map((v) => [v, CV_TO[v]]) : list(CV_TO), help: `Of the ${side} filter.${ds === 12 ? ' By MIDI only these four.' : ''}`,
        ...(ds === 12 ? { get: (d) => four(word(d, dw, base) >> 12 & 3) } : {}) });
      // bits 9-15: five travel
      add(G.cv, `cv${n}.amt`, `CV${n} amount`, aw, as === 9 ? { min: 0, max: 31, get: (d) => word(d, aw, base) >> 9 & 31, set: (d, v) => setWord(d, aw, word(d, aw, base) & 511 | high(v) << 9, base), format: (v) => String(high(v)), parse: (t) => { const v = Number(t); return v < 64 ? Math.min(15, v) : Math.max(0, v - 96); }, help: 'By MIDI 0-15 and 112-127.' }
        : { shift: 2, bits: 7, min: 0, max: 127 });
    }
  }
  return P;
}
export const presetSections = (m) => [
  { key: 'filter', label: 'Filters', groups: [G.left, G.right, G.route, ...(m.key === 'mk2' ? [G.out] : []), G.noise] }, { key: 'mod', label: m.key === 'mk2' ? 'LFOs and envelopes' : 'LFOs and envelope', groups: [G.lfoL, G.lfoR, G.amt, ...(m.key === 'mk2' ? [G.fil, G.vca] : [])] },
  { key: 'fx', label: 'Effect', groups: [G.fx] }, ...(m.key === 'mk2' ? [{ key: 'cv', label: 'CV', groups: [G.cv] }] : []),
];

// ------------------------------------------------------------------ a sequence
export const SG = { play: 'Sequence', steps: 'Steps' };
export const TRACK_NAMES = ['Cutoff L', 'Cutoff R', 'Q L', 'Q R', 'Reso L', 'Reso R'];
export const stepsPerBar = (d) => Math.min(32, word(d, AT.last) + 1), barsMost = (d) => Math.floor(STEPS / stepsPerBar(d)), stepsUsed = (d) => Math.min(STEPS, stepsPerBar(d) * Math.max(1, word(d, AT.bars)));
export function seqParams(m, presets) {
  const at = (w, more) => ({ group: SG.play, offset: 2 * w, size: 2, get: (d) => word(d, w), set: (d, v) => setWord(d, w, v), ...more });
  const low = (w) => ({ get: (d) => word(d, w) & 255, set: (d, v) => setWord(d, w, word(d, w) & 0xff00 | v) });
  return [
    at(AT.bpm, { key: 'bpm', label: 'Tempo', min: 200, max: 3300, format: (v) => (v / 10).toFixed(1), parse: (t) => { const x = Number(String(t).replace(',', '.')); return Number.isFinite(x) ? Math.round(x * 10) : null; } }),
    at(AT.last, { key: 'last', label: 'Steps per bar', min: 0, max: 31, relayout: true, format: (v) => String(v + 1), parse: (t) => Number(t) - 1, set: (d, v) => { setWord(d, AT.last, v); setWord(d, AT.bars, Math.min(barsMost(d), Math.max(1, word(d, AT.bars)))); } }),
    at(AT.bars, { key: 'bars', label: 'Bars', min: 1, max: STEPS, dynamic: (d) => ({ max: barsMost(d) }), help: 'A sequence has 64 steps at most.' }),
    at(AT.clock, { key: 'div', label: 'Clock divider', min: 1, max: 64, ...(m.key === 'mk2' ? low(AT.clock) : {}), format: (v) => (STEP_LENGTH[v] ? `${v} (${STEP_LENGTH[v]})` : String(v)), parse: (t) => Number.parseInt(t, 10), help: 'How long a step is: 2 is 1/16.' }),
    ...(m.key === 'mk2' ? [at(AT.clock, { key: 'preset', label: 'Preset', get: (d) => word(d, AT.clock) >> 8 & 63, set: (d, v) => setWord(d, AT.clock, word(d, AT.clock) & 255 | Math.min(31, v) << 8), options: upTo(32).map((i) => [i, n3(i)]),
      // a dump can say 32-63: any preset from there on
      dynamic: (d, ctx) => { const v = word(d, AT.clock) >> 8 & 63; return { options: [...presets(ctx), ...(v > 31 ? [[v, `${n3(v)} or higher`]] : [])] }; }, help: 'The preset it plays with. By MIDI 000-031.' })] : []),
    ...upTo(TRACKS).flatMap((t) => upTo(STEPS).map((s) => ({ group: SG.steps, key: `t${t}s${s + 1}`, label: `${TRACK_NAMES[t]} Step ${s + 1}`, offset: 2 * (s * TRACKS + t), size: 2, get: (d) => Math.min(511, word(d, s * TRACKS + t)), set: (d, v) => setWord(d, s * TRACKS + t, v), min: 0, max: 511 }))),
  ];
}
