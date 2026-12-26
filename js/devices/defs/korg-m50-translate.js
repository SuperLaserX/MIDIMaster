// Korg M50 family <-> the shared synth model (core/mainlib/common.js). A program: one or two oscillators of up to four multisamples
// by velocity (the first one on is read), each with its filters, amp and two LFOs; or a drum kit. OSC1's filter A, amp and LFOs are the
// voice's; the EGs (start, attack, decay, break, slope, sustain, release) read as ADSR. Combinations and songs: 16 parts. Everything
// is also kept in `extra`, so another unit of the same model restores it exactly.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { clamp, tidy, nearestName, effectKind, hashBytes } from './translate-helpers.js';
import { layoutOf } from './korg-m50-layout.js';
import { BLOCKS, KEYS, PARTS, NAME, programLabel, loadEffect, taken, keyOffset, isDrums, hasOsc2 } from './korg-m50-params.js';

const WAVE_OF = [[/^Saw(Up)?([-+ ].*)?$|^OBSAW/, 'saw'], [/^Square/, 'square'], [/^Sine/, 'sine'], [/^Triangle/, 'triangle'], [/^Pulse/, 'pulse'], [/^Noise( [12])?$/, 'noise'], [/^POWER SAW$/, 'supersaw'], [/^SawDown|^Ramp/, 'ramp']];
const WAVES = { saw: 'Saw', square: 'Square', sine: 'Sine', triangle: 'Triangle-MG', pulse: 'Pulse-33%', noise: 'Noise', supersaw: 'POWER SAW', 'double-saw': 'POWER SAW', ramp: 'Ramp', juno: 'Saw', feedback: 'Saw', xmod: 'Saw', 'hq-saw': 'Saw', 'hq-square': 'Square', 'la-saw': 'Saw', 'la-square': 'Square', 'triangle-mod': 'Triangle-MG' };
const EXACT = ['saw', 'square', 'sine', 'triangle', 'noise', 'pulse', 'supersaw', 'ramp'];
const LFO_OF = ['triangle', 'saw', 'square', 'sine', 'sine', 'triangle', 'saw-down', 'saw', 'triangle', 'triangle', 'saw', 'saw', 'sample-hold', 'sample-hold', 'sample-hold', 'random', 'random', 'random'];
const LFO_TO = { triangle: 0, saw: 1, 'saw-down': 6, square: 2, sine: 3, 'sample-hold': 12, 'sample-glide': 15, random: 15, trapezoid: 0, chaos: 15 };
const FX_FOR = { chorus: 'Stereo Chorus', flanger: 'Stereo Flanger', phaser: 'Stereo Phaser', tremolo: 'Stereo Tremolo', rotary: 'Rotary Speaker', distortion: 'OD/Hi.Gain Wah', eq: 'St.Parametric4EQ', delay: 'Stereo/CrossDelay', reverb: 'Reverb Hall', other: 'Stereo Chorus' };
const num = (v) => typeof v === 'number' && !Number.isNaN(v);

/** params, init: by kind (korg-m50-objects.js) -> { program, combi, song, kit, pattern: { toCommon, fromCommon } } */
export function m50Translator(T, params, init) {
  const FAMILY = T.id, LAYERS = Array.from({ length: T.layers }, (_, i) => i + 1);
  const whole = (c, kind) => (c?.extra?.family === FAMILY && c.extra[kind] ? fromBase64(c.extra[kind]) : null);
  const kept = (kind, d) => ({ family: FAMILY, model: T.id, [kind]: toBase64(d), match: hashBytes(d.subarray(NAME)) });
  const exact = (kind, src, word) => ({ data: Uint8Array.from(src.slice(0, T.size[kind])), report: { ...emptyReport(), mapped: [`the whole ${word} (another ${T.name})`] } });
  const finder = (list, keyOf) => { const m = new Map(); for (const p of list) if (!p.fx && !m.has(keyOf(p))) m.set(keyOf(p), p); return (k) => { const p = m.get(k); if (!p) throw new Error(`${T.name}: no parameter ${k}`); return p; }; };
  const io = (find, d, r) => ({
    g: (a, b) => readParam(d, find(`${a}|${b}`)),
    set: (a, b, v, what) => { if (!num(v)) return; const p = find(`${a}|${b}`); writeParam(d, { ...p, ...(p.dynamic?.(d, {}) ?? {}) }, Math.round(v)); if (what && r) r.mapped.push(what); },
  });
  const byCard = (p) => `${p.group}|${p.label}`, byPart = (p) => `${p.section}|${p.label}`;
  const F = { program: finder(params.program, byCard), combi: finder(params.combi.filter((p) => p.part === undefined), byCard), song: finder(params.song.filter((p) => p.part === undefined), byCard) };
  const Part = { combi: finder(params.combi.filter((p) => p.part !== undefined), byPart), song: finder(params.song.filter((p) => p.part !== undefined), byPart) };

  // ------------------------------------------------------------ effects
  function effectsOf(kind, d) {
    const { g } = io(F[kind], d), out = {};
    for (const b of BLOCKS) {
      if (b.key === 'TFX' || !d[b.type] || taken(T, d, b) || !g(b.key, 'On')) continue;
      const type = T.EFFECTS[d[b.type]]?.[0] ?? '', k = effectKind(type), level = b.chain ? 1 : g(b.key, 'Return Level') / 127;
      const at = k === 'reverb' || k === 'delay' ? k : out.modulation ? 'chorus' : 'modulation';
      if (!out[at]) out[at] = { type, level };
    }
    return out;
  }
  function effectsInto(kind, d, fx, r) {
    const { set } = io(F[kind], d, r), sends = [0, 0];
    const put = (key, e, want) => {
      const b = BLOCKS.find((x) => x.key === key), names = T.EFFECTS.map((x) => x[0]);
      let i = names.indexOf(e.type);
      if (i <= 0 || i >= T.double) { i = names.indexOf(FX_FOR[want] ?? FX_FOR.other); r.approximated.push(`${e.type || want} → ${names[i]} (its own starting settings)`); }
      loadEffect(T, d, b, i); set(key, 'On', 1, `Effect ${key}`);
    };
    const on = (e) => (e?.level > 0 ? e : null), mod = on(fx?.modulation) ?? on(fx?.chorus), dl = on(fx?.delay), rv = on(fx?.reverb);
    if (mod) put('IFX1', mod, effectKind(mod.type || ''));
    if (dl) { put('MFX1', dl, 'delay'); set('MFX1', 'Return Level', 127); sends[0] = dl.level; }
    if (rv) { put('MFX2', rv, 'reverb'); set('MFX2', 'Return Level', 127); sends[1] = rv.level; }
    if (mod) { set('IFX1', 'Send 1', sends[0] * 127); set('IFX1', 'Send 2', sends[1] * 127); }
    return { insert: !!mod, sends };
  }

  // ------------------------------------------------------------ program
  const nameOf = (stereo, v) => T.samples[stereo]?.[v];
  const waveOf = (stereo, v) => { const n = nameOf(stereo, v); return n === undefined ? 'saw' : WAVE_OF.find(([re]) => re.test(n))?.[1] ?? `rom:${n}`; };
  const eg = (g, card) => ({ attack: g(card, 'Attack Time') / 99, decay: Math.min(99, g(card, 'Decay Time') + g(card, 'Slope Time')) / 99, sustain: Math.max(0, g(card, 'Sustain Level')) / 99, release: g(card, 'Release Time') / 99 });
  function programToCommon(d) {
    if (T.isOtherProgram?.(d)) return T.otherToCommon(d, { params: params.program, effects: effectsOf('program', d), extra: kept('program', d) });
    const { g } = io(F.program, d), mode = g('Oscillator Mode', 'Oscillator Mode');
    const oscOf = (o) => {
      const at = `(OSC${o})`, tune = g(`Pitch ${at}`, 'Tune');
      const layers = LAYERS.filter((k) => g(`Multisample ${k} ${at}`, 'On')).map((k) => waveOf(g(`Multisample ${k} ${at}`, 'Bank'), g(`Multisample ${k} ${at}`, 'Multisample')));
      return { on: layers.length > 0, wave: layers[0] ?? 'saw', coarse: 12 * g(`Pitch ${at}`, 'Octave') + g(`Pitch ${at}`, 'Transpose') + Math.trunc(tune / 100), fine: tune % 100, level: g('Oscillator Mix', `OSC${o} Volume`) / 127, ...(layers.length > 1 ? { velocityLayer: layers[1] } : {}) };
    };
    const kitOf = (o) => ({ wave: `${FAMILY}-kit:${g(`Multisample 1 (OSC${o})`, 'Multisample')}`, coarse: 0, fine: 0, level: g('Oscillator Mix', `OSC${o} Volume`) / 127 });
    const osc = (hasOsc2(mode) ? [1, 2] : [1]).map(isDrums(mode) ? kitOf : oscOf);
    const lfo = (n) => ({ wave: LFO_OF[g(`OSC1 LFO${n}`, 'Waveform')] ?? 'triangle', rate: g(`OSC1 LFO${n}`, 'Frequency') / 99, fade: g(`OSC1 LFO${n}`, 'Fade') / 99 });
    const P1 = 'Pitch (OSC1)', PL = 'Pitch EG & LFO (OSC1)', FA = 'Filter A (OSC1)', a1 = g('Amp & Driver (OSC1)', 'Amp Level') / 127, pan = g('Pan & Sends (OSC1)', 'Pan');
    const mono = g('Oscillator Mode', 'Voice Assign');
    return {
      model: COMMON_MODEL, kind: 'patch',
      voice: { mode: mono ? (g('Oscillator Mode', 'Mono Legato') ? 'legato' : 'mono') : g('Unison', 'Unison') ? 'unison' : 'poly', portamento: { on: !!g('Portamento (OSC1)', 'Enable'), time: g('Portamento (OSC1)', 'Time') / 127 }, bendUp: g(P1, 'JS +X'), bendDown: -g(P1, 'JS -X') },
      osc, mix: { balance: osc.length > 1 ? (osc[1].level - osc[0].level) / Math.max(osc[0].level, osc[1].level, 0.01) : -1 },
      pitch: { lfo1: g(PL, 'LFO1 Intensity') / 115, lfo2: g(PL, 'LFO2 Intensity') / 115, envDepth: g(PL, 'Pitch EG Intensity') / 115, env: { attack: g('Pitch EG', 'Attack Time') / 99, decay: g('Pitch EG', 'Decay Time') / 99 }, target: 'osc1+2' },
      filter: {
        type: ['lpf', 'hpf', 'bpf', 'notch'][g(FA, 'Type')], slope: g('Filter Routing (OSC1)', 'Filter Routing') === 3 ? 24 : 12, cutoff: g(FA, 'Bypass') ? 1 : g(FA, 'Frequency') / 99, resonance: g(FA, 'Resonance') / 99,
        keyTrack: g('Filter A Modulation (OSC1)', 'Keyboard Track to A') / 99, envDepth: g('Filter A Modulation (OSC1)', 'EG Intensity') / 99, lfo1: g('Filter A LFO (OSC1)', 'LFO1 Intensity') / 99, lfo2: g('Filter A LFO (OSC1)', 'LFO2 Intensity') / 99, env: eg(g, 'Filter EG (OSC1)'),
      },
      amp: { level: a1, lfo1: g('Amp Modulation (OSC1)', 'LFO1 Intensity') / 99, lfo2: g('Amp Modulation (OSC1)', 'LFO2 Intensity') / 99, pan: pan === 0 ? 'auto' : 'off', env: eg(g, 'Amp EG (OSC1)') },
      lfo: [lfo(1), lfo(2)], effects: effectsOf('program', d), extra: kept('program', d),
    };
  }
  /** A wave -> [bank, multisample]. */
  function multisample(w, r, what) {
    const rom = /^rom:(.*)$/.exec(String(w ?? ''))?.[1];
    if (rom) {
      for (const [bank, names] of [...T.samples.entries()].reverse()) { const i = names.indexOf(rom); if (i >= 0) return [bank, i]; }
      const i = nearestName(rom, T.MULTISAMPLES);
      r.approximated.push(`${what}: ${rom} → ${i >= 0 ? T.MULTISAMPLES[i] : 'Saw (no similar multisample)'}`);
      return [0, i >= 0 ? i : T.MULTISAMPLES.indexOf('Saw')];
    }
    const want = WAVES[w] ?? 'Saw', name = [want, `${want} 1`].find((x) => T.MULTISAMPLES.includes(x)) ?? 'Saw';
    if (!EXACT.includes(w) || (name === 'Saw' && w !== 'saw')) r.approximated.push(`${what}: ${w ?? 'its wave'} → ${name}`);
    return [0, T.MULTISAMPLES.indexOf(name)];
  }
  function egInto(set, card, e) {
    if (!e) return;
    const s = (e.sustain ?? 1) * 99;
    for (const [l, v] of [['Start Level', 0], ['Attack Time', (e.attack ?? 0) * 99], ['Attack Level', 99], ['Decay Time', (e.decay ?? 0) * 99], ['Break Level', s], ['Slope Time', 0], ['Sustain Level', s], ['Release Time', (e.release ?? 0) * 99]]) set(card, l, v);
  }
  function programFromCommon(c, base) {
    const mine = whole(c, 'program');
    if (mine) return exact('program', mine, 'program');
    const d = Uint8Array.from(base?.length === T.size.program && !T.isOtherProgram?.(base) ? base : init.program()), r = emptyReport(), { set } = io(F.program, d, r);
    const osc = (c.osc || []).filter((o) => o && o.on !== false);
    if (!osc.length) osc.push({ wave: 'saw' });
    const double = osc.length > 1;
    if (osc.length > 2) r.dropped.push(`${osc.length - 2} oscillator(s) beyond two`);
    set('Oscillator Mode', 'Oscillator Mode', double ? 1 : 0, double ? 'Double mode' : 'Single mode');
    const bal = double ? c.mix?.balance ?? 0 : 0, f = c.filter || {}, a = c.amp || {}, p = c.pitch || {}, v = c.voice || {};
    osc.slice(0, 2).forEach((o, k) => {
      const at = `(OSC${k + 1})`, [bank, ms] = multisample(o.wave, r, `OSC${k + 1}`), M1 = `Multisample 1 ${at}`;
      set(M1, 'On', 1); set(M1, 'Bank', bank); set(M1, 'Multisample', ms, `OSC${k + 1} multisample`); set(M1, 'Level', 127); set(M1, 'Bottom Velocity', 1);
      for (const n of LAYERS.slice(1)) set(`Multisample ${n} ${at}`, 'On', 0);
      set('Oscillator Mix', `OSC${k + 1} Volume`, 127 * (o.level ?? 1) * (k === 0 ? Math.min(1, 1 - bal) : Math.min(1, 1 + bal)), `OSC${k + 1} level`);
      if (num(o.coarse)) {
        const oct = clamp(Math.floor((o.coarse + 6) / 12), -2, 1), t = clamp(o.coarse - 12 * oct, -12, 12);
        set(`Pitch ${at}`, 'Octave', oct); set(`Pitch ${at}`, 'Transpose', t, `OSC${k + 1} tuning`);
        if (oct * 12 + t !== o.coarse) r.approximated.push(`OSC${k + 1} pitch ${o.coarse} → ${oct * 12 + t}`);
      }
      if (num(o.fine)) set(`Pitch ${at}`, 'Tune', clamp(o.fine, -1200, 1200));
      if (o.sync) r.dropped.push('Oscillator sync');
      if (f.type) { const t = { lpf: 0, hpf: 1, bpf: 2, notch: 3, brf: 3 }[f.type]; set(`Filter A ${at}`, 'Type', t ?? 0); if (t === undefined) r.approximated.push(`Filter ${f.type} → Low Pass`); }
      if (f.slope) set(`Filter Routing ${at}`, 'Filter Routing', f.slope === 12 ? 0 : 3);
      set(`Filter A ${at}`, 'Bypass', 0);
      for (const [card, l, x, scale, what] of [
        [`Filter A ${at}`, 'Frequency', f.cutoff, 99, 'Cutoff'], [`Filter A ${at}`, 'Resonance', f.resonance, 99, 'Resonance'], [`Filter A Modulation ${at}`, 'Keyboard Track to A', f.keyTrack, 99, 'Filter keyboard track'], [`Filter A Modulation ${at}`, 'EG Intensity', f.envDepth, 99, 'Filter EG intensity'],
        [`Filter A LFO ${at}`, 'LFO1 Intensity', f.lfo1, 99], [`Filter A LFO ${at}`, 'LFO2 Intensity', f.lfo2, 99], [`Amp & Driver ${at}`, 'Amp Level', a.level, 127, 'Amp level'], [`Amp Modulation ${at}`, 'LFO1 Intensity', a.lfo1, 99], [`Amp Modulation ${at}`, 'LFO2 Intensity', a.lfo2, 99],
        [`Pitch EG & LFO ${at}`, 'LFO1 Intensity', p.lfo1, 115, 'Pitch LFO'], [`Pitch EG & LFO ${at}`, 'LFO2 Intensity', p.lfo2, 115], [`Pitch EG & LFO ${at}`, 'Pitch EG Intensity', p.envDepth, 115, 'Pitch EG intensity'], [`Pitch ${at}`, 'JS +X', v.bendUp, 1, 'Bend range'], [`Pitch ${at}`, 'JS -X', num(v.bendDown) ? -v.bendDown : null, 1],
      ]) if (num(x)) set(card, l, x * scale, what);
      if (f.env) { egInto(set, `Filter EG ${at}`, f.env); r.mapped.push('Filter EG'); }
      if (a.env) { egInto(set, `Amp EG ${at}`, a.env); r.mapped.push('Amp EG'); }
      if (a.pan === 'auto') set(`Pan & Sends ${at}`, 'Pan', 0, 'Random pan');
      if (v.portamento) { set(`Portamento ${at}`, 'Enable', v.portamento.on ? 1 : 0, 'Portamento'); set(`Portamento ${at}`, 'Time', (v.portamento.time ?? 0) * 127); }
      (c.lfo || []).slice(0, 2).forEach((l, n) => {
        if (!l) return;
        const card = `OSC${k + 1} LFO${n + 1}`;
        if (l.wave) { set(card, 'Waveform', LFO_TO[l.wave] ?? 0, `LFO${n + 1}`); if (LFO_TO[l.wave] === undefined) r.approximated.push(`LFO${n + 1} ${l.wave} → Triangle`); }
        if (num(l.rate)) set(card, 'Frequency', l.rate * 99);
        if (num(l.fade)) set(card, 'Fade', l.fade * 99);
      });
    });
    if (p.env) { for (const [l, x] of [['Start Level', 0], ['Attack Time', (p.env.attack ?? 0) * 99], ['Attack Level', 99], ['Decay Time', (p.env.decay ?? 0) * 99], ['Break Level', 0], ['Slope Time', 0], ['Release Level', 0]]) set('Pitch EG', l, x); r.mapped.push('Pitch EG'); }
    if (v.mode) { set('Oscillator Mode', 'Voice Assign', v.mode === 'mono' || v.mode === 'legato' ? 1 : 0, 'Voice mode'); set('Oscillator Mode', 'Mono Legato', v.mode === 'legato' ? 1 : 0); set('Unison', 'Unison', v.mode === 'unison' ? 1 : 0); }
    if (c.mix?.ring || c.mix?.crossMod) r.dropped.push('Ring and cross modulation');
    const fx = effectsInto('program', d, c.effects, r);
    set('Bus', 'Bus Select', fx.insert ? 1 : 0);
    for (const k of double ? [1, 2] : [1]) for (const n of [1, 2]) set(`Pan & Sends (OSC${k})`, `Send ${n} (MFX${n})`, fx.insert ? 0 : fx.sends[n - 1] * 127);
    if (c.velocity?.depths && Object.keys(c.velocity.depths).length) r.dropped.push('Velocity depths');
    if (c.controller?.depths && Object.keys(c.controller.depths).length) r.dropped.push('Controller depths');
    return { data: d, report: tidy(r) };
  }

  // ------------------------------------------------------------ combination and song
  const TEMPO = layoutOf(T).tempo, KIND = { combi: ['combination', 'combination'], song: ['performance', 'song'] };
  // status: 0 Off, INT, then a timbre's EXT, EX2, a song track's BTH, EXT, EX2
  const plays = (kind, s) => s === 1 || (kind === 'song' && s === 2);
  function partsToCommon(kind, d) {
    const parts = Array.from({ length: PARTS }, (_, t) => {
      const g = (l) => readParam(d, Part[kind](`t${t}|${l}`)), ch = g('MIDI Channel'), pan = g('Pan'), v = g('Program');
      return { on: plays(kind, g('Status')) && !g('Play / Mute'), channel: ch === 16 ? 0 : ch, bank: programLabel(T, v).replace(/\d+$/, ''), program: v & 127, level: g('Volume') / 127, pan: pan === 0 ? 0 : (pan - 64) / 63, transpose: g('Transpose'), fine: g('Detune (BPM Adjust)'), low: g('Bottom Key'), high: g('Top Key'), velLow: g('Bottom Velocity'), velHigh: g('Top Velocity'), global: ch === 16 };
    });
    const on = parts.filter((p) => p.on), one = on.every((p) => p.channel === on[0].channel && p.global === on[0].global);
    const keyMode = kind === 'song' || !one ? 'multi' : on.length < 2 ? 'single' : on.some((p) => p.low > 0 || p.high < 127) ? 'split' : on.some((p) => p.velLow > 1 || p.velHigh < 127) ? 'velocity-switch' : 'layer';
    const tempo = kind === 'combi' ? readParam(d, F.combi(TEMPO)) : readParam(d, F.song(T.karma ? TEMPO : 'Song|Tempo'));
    return { model: COMMON_MODEL, kind: KIND[kind][0], keyMode, tempo: tempo / 100, parts: parts.map(({ global: _g, ...p }) => p), effects: effectsOf(kind, d), extra: kept(kind, d) };
  }
  function partsFromCommon(kind, c, base) {
    const mine = whole(c, kind);
    if (mine) return exact(kind, mine, KIND[kind][1]);
    const d = Uint8Array.from(base?.length === T.size[kind] ? base : init[kind]()), r = emptyReport(), other = kind === 'combi' ? 'song' : 'combi', src = whole(c, other);
    if (src) {
      // one layout up to the end of the parts; only the statuses differ
      const name = d.slice(0, NAME); d.set(src.slice(0, T.size.combi)); d.set(name);
      for (let t = 0; t < PARTS; t++) { const s = readParam(src, Part[other](`t${t}|Status`)); writeParam(d, Part[kind](`t${t}|Status`), plays(other, s) ? 1 : 0); }
      r.mapped.push('Effects, arpeggiators, controls and all 16 parts');
      if (kind === 'combi') r.dropped.push('The patterns and tempo of the song');
      return { data: d, report: r };
    }
    const set = (t, l, v, what) => { if (!num(v)) return; writeParam(d, Part[kind](`t${t}|${l}`), Math.round(v)); if (what) r.mapped.push(what); };
    const parts = (c.parts || []).filter((p) => p && p.on !== false), layered = ['single', 'dual', 'layer', 'split', 'velocity-switch'].includes(c.keyMode);
    if (parts.length > PARTS) r.dropped.push(`${parts.length - PARTS} part(s) beyond ${PARTS}`);
    const fx = effectsInto(kind, d, c.effects, r);
    for (let t = 0; t < PARTS; t++) {
      const p = parts[t];
      set(t, 'Status', p ? 1 : 0);
      if (!p) continue;
      set(t, 'Bottom Key', p.low ?? 0); set(t, 'Top Key', p.high ?? 127); set(t, 'Bottom Velocity', Math.max(1, p.velLow ?? 1)); set(t, 'Top Velocity', Math.max(1, p.velHigh ?? 127));
      set(t, 'MIDI Channel', layered ? (kind === 'combi' ? 16 : 0) : num(p.channel) ? p.channel & 15 : t); set(t, 'Play / Mute', 0);
      if (num(p.level)) set(t, 'Volume', p.level * 127);
      if (num(p.pan)) set(t, 'Pan', clamp(64 + p.pan * 63, 1, 127));
      if (num(p.transpose)) set(t, 'Transpose', clamp(p.transpose, -60, 60));
      if (num(p.fine)) set(t, 'Detune (BPM Adjust)', clamp(p.fine, -1200, 1200));
      set(t, 'Bus Select', fx.insert ? 2 : 1); set(t, 'Send 1', fx.insert ? 0 : fx.sends[0] * 127); set(t, 'Send 2', fx.insert ? 0 : fx.sends[1] * 127);
    }
    if (c.keyMode === 'split' && num(c.splitPoint) && parts.length > 1) { set(0, 'Bottom Key', c.splitPoint); set(1, 'Top Key', c.splitPoint - 1); r.mapped.push('Split point'); }
    if (parts.length) { r.mapped.push('Parts: channel, level, pan, transpose, tuning, key and velocity zones'); r.approximated.push('Programs left to choose (another instrument\'s program numbers do not fit)'); }
    if (num(c.tempo) && kind === 'combi') writeParam(d, F.combi(TEMPO), clamp(c.tempo, 40, 300) * 100);
    return { data: d, report: tidy(r) };
  }

  // ------------------------------------------------------------ drum kit
  const Key = new Map(params.kit.map((p) => [`${p.note}|${p.column}`, p]));
  const DS = T.drumSamples;
  function kitToCommon(d) {
    const notes = [];
    for (let k = 0; k < KEYS; k++) {
      const g = (l) => readParam(d, Key.get(`${k}|${l}`));
      if (!g('Assign')) continue; // the key plays the sample of the next key above it
      const s = LAYERS.find((n) => g(`${n}: On`));
      if (!s) continue;
      const v = g(`${s}: Drumsample`), pan = g('Pan');
      notes.push({ note: k, wave: `rom:${DS[g(`${s}: Bank`)]?.[v] ?? v}`, coarse: g(`${s}: Transpose`), fine: g(`${s}: Tune`), level: (g(`${s}: Level`) + 99) / 198, pan: pan === 0 ? 0 : (pan - 64) / 63, muteGroup: g('Exclusive Group'),
        filter: { type: 'lpf', cutoff: (g(`${s}: Cutoff`) + 64) / 127, resonance: (g(`${s}: Resonance`) + 64) / 127 }, env: { attack: (g(`${s}: Attack`) + 64) / 127, decay: (g(`${s}: Decay`) + 64) / 127 } });
    }
    return { model: COMMON_MODEL, kind: 'rhythm', notes, extra: kept('kit', d) };
  }
  function kitFromCommon(c, base) {
    const mine = whole(c, 'kit');
    if (mine) return exact('kit', mine, 'drum kit');
    const d = Uint8Array.from(base?.length === T.size.kit ? base : init.kit()), r = emptyReport();
    let n = 0;
    for (const x of (c.notes || []).filter((y) => Number.isInteger(y?.note) && y.note >= 0 && y.note < KEYS)) {
      const set = (l, v) => { if (num(v)) writeParam(d, Key.get(`${x.note}|${l}`), Math.round(v)); }, name = /^rom:(.*)$/.exec(String(x.wave ?? ''))?.[1];
      let bank = 0, s = name ? DS[0].indexOf(name) : -1;
      if (name && s < 0) { bank = DS.findIndex((x) => x.includes(name)); if (bank >= 0) s = DS[bank].indexOf(name); else { bank = 0; s = nearestName(name, DS[0]); if (s >= 0) r.approximated.push(`Key ${x.note}: ${name} → ${DS[0][s]}`); } }
      if (s < 0) { r.dropped.push(`Key ${x.note}: ${x.wave || 'its sound'} (no similar drum sample)`); continue; }
      const at = keyOffset(T, x.note); d[at + 1] = bank; d[at + 2] = s >> 8; d[at + 3] = s & 255;
      set('Assign', 1); set('Note On Receive', 1); set('1: On', 1); set('1: Bottom Velocity', 1);
      for (const k of LAYERS.slice(1)) set(`${k}: On`, 0);
      if (num(x.coarse)) set('1: Transpose', clamp(x.coarse, -64, 63));
      if (num(x.fine)) set('1: Tune', clamp(x.fine, -99, 99));
      if (num(x.level)) set('1: Level', x.level * 198 - 99);
      if (num(x.filter?.cutoff)) set('1: Cutoff', x.filter.cutoff * 127 - 64);
      if (num(x.filter?.resonance)) set('1: Resonance', x.filter.resonance * 127 - 64);
      if (num(x.env?.attack)) set('1: Attack', x.env.attack * 127 - 64);
      if (num(x.env?.decay)) set('1: Decay', x.env.decay * 127 - 64);
      if (num(x.pan)) set('Pan', clamp(64 + x.pan * 63, 1, 127));
      if (num(x.muteGroup)) set('Exclusive Group', clamp(x.muteGroup, 0, 127));
      n++;
    }
    r.mapped.push(`${n} drum key(s): drum sample, tuning, level, pan, exclusive group`);
    return { data: d, report: tidy(r) };
  }

  return {
    program: { toCommon: programToCommon, fromCommon: programFromCommon }, kit: { toCommon: kitToCommon, fromCommon: kitFromCommon },
    combi: { toCommon: (d) => partsToCommon('combi', d), fromCommon: (c, b) => partsFromCommon('combi', c, b) }, song: { toCommon: (d) => partsToCommon('song', d), fromCommon: (c, b) => partsFromCommon('song', c, b) },
    ...(!T.size.pattern ? {} : { pattern: {
      toCommon: (d) => ({ model: COMMON_MODEL, kind: 'arp-pattern', extra: kept('pattern', d) }),
      fromCommon: (c, base) => { const mine = whole(c, 'pattern'); return mine ? exact('pattern', mine, 'pattern') : { data: Uint8Array.from(base?.length === T.size.pattern ? base : init.pattern()), report: { ...emptyReport(), dropped: ['an arpeggio pattern of another model (no shared pattern format)'] } }; },
    } }),
  };
}
