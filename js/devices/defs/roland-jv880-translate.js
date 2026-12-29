// Roland JV-880 patch, performance and rhythm set <-> the shared synth model (core/mainlib/common.js).
//
// A patch has up to four tones, each a wave with its own pitch, filter (TVF) and amplifier (TVA) envelopes and two LFOs.
// Every tone that is switched on reads as an oscillator (`rom:<wave name>`); the first one's filter, amplifier, pitch envelope
// and LFOs are the voice's. T1 = attack, T2 + T3 = decay, L3 = sustain, T4 = release. The bytes are kept in `extra` (family
// "roland-jv80"), so a JV-880 gets its own data back exactly. The JV-80, JV-90 and JV-1000 use the same translator; between
// two of the family the bytes both have are copied block by block (SHAPES: their blocks differ in length).

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { JV90_WAVES } from './roland-jv80-docs.js';
import { clamp, tidy, nearestName, effectKind, hashBytes, optionFeatures, featureIds, placeFeatureReported, ownFeature, ownSynthWaves, romSynthWave, featureChoice } from './translate-helpers.js';

const FAMILY = 'roland-jv80';
/** Bytes of a tone, a part and a rhythm key, the rhythm set's keys, and how many internal waves a model has. */
const SHAPES = {
  'roland-jv880': { tone: 116, part: 35, note: 52, low: 36, high: 96, waves: 129 },
  'roland-jv80': { tone: 115, part: 34, note: 51, low: 36, high: 96, waves: 129 },
  'roland-jv90': { tone: 117, part: 37, note: 52, low: 28, high: 103, waves: 152 },
  'roland-jv1000': { tone: 117, part: 37, note: 52, low: 36, high: 96, waves: 152 },
};
// The Head Library's table of plain synth waves, filter types and LFO waves lists Roland's names under the JV-2080,
// which took them over from the JV-880 (JP-8 Saw excepted): the JV-880's own lists are looked up there.
const NAMING = 'roland-jv2080';
const KF16 = [-100, -70, -50, -30, -10, 0, 10, 20, 30, 40, 50, 70, 100, 120, 150, 200];
const REVERBS = ['ROOM1', 'ROOM2', 'STAGE1', 'STAGE2', 'HALL1', 'HALL2', 'DELAY', 'PAN-DLY'];
const TONES = ['t0', 't1', 't2', 't3'];

/** Place of a key in the data of a rhythm set: 36-96 first, then the JV-90's 28-35 and 97-103. */
const keyPlace = (k) => (k < 36 ? 61 + k - 28 : k > 96 ? 69 + k - 97 : k - 36);

export function jv880Translator({ patch, perf, rhythm, waves: WAVES, modelId: MODEL_ID = 'roland-jv880', unit: UNIT = 'JV-880', keys: KEYS }) {
  const MINE = SHAPES[MODEL_ID];
  const [LOW, HIGH] = [Math.min(...KEYS), Math.max(...KEYS)];
  const finder = (params) => {
    const map = new Map(params.map((p) => [`${p.section}|${p.label}`, p]));
    return (s, l) => { const p = map.get(`${s}|${l}`); if (!p) throw new Error(`${UNIT}: no parameter ${s} ${l}`); return p; };
  };
  const PP = finder(patch); const FP = finder(perf); const RP = finder(rhythm);
  const io = (P, d, r) => ({
    g: (s, l) => readParam(d, P(s, l)),
    set: (s, l, v, what) => { if (v === undefined || v === null || Number.isNaN(v)) return; const p = P(s, l); writeParam(d, p, clamp(v, p.min, p.max)); if (what) r.mapped.push(what); },
  });
  const LFO_WAVES = featureIds('lfo-wave', PP('t0', 'LFO1 waveform').options, NAMING);
  const FILTERS = featureIds('filter-type', PP('t0', 'TVF type').options, NAMING);
  const filterFeats = () => optionFeatures('filter-type', PP('t0', 'TVF type').options, NAMING).filter((x) => x.id);
  const lfoFeats = () => optionFeatures('lfo-wave', PP('t0', 'LFO1 waveform').options, NAMING);
  const applyAll = (sections, label) => (x, v, init) => { for (const s of sections) { const q = PP(s, label); writeParam(x, q, v === null ? readParam(init, q) : v); } };

  // ------------------------------------------------------------ waves
  const waveOf = (g, s) => {
    const [group, n] = [g(s, 'Wave group'), g(s, 'Wave')];
    const name = group === 0 ? WAVES[n] : null; // which board or card the EXP and PCM waves are on is not in the data
    return name ? ownFeature('osc-wave', name, NAMING) || `rom:${name}` : `jv80-wave:${group}-${n}`;
  };
  function setWave(set, s, o, k, r, P, choices = null) {
    const w = String(o.wave || 'saw');
    let t = null;
    const own = /^jv80-wave:(\d)-(\d+)$/.exec(w);
    if (own) t = [Number(own[1]), Number(own[2])];
    const rom = /^rom:(.*)$/.exec(w);
    if (!t && rom) {
      const i = WAVES.indexOf(rom[1]);
      if (i >= 0) t = [0, i];
      else { const near = nearestName(rom[1], WAVES); if (near >= 0) { t = [0, near]; r.approximated.push(`Wave ${rom[1]} → ${WAVES[near]}`); } }
    }
    if (!t) {
      const sw = romSynthWave(w, NAMING, WAVES, 'Synth Saw 1');
      t = [0, sw.index];
      if (!sw.exact) {
        r.approximated.push(`OSC ${k} ${w} → ${sw.name}`);
        if (choices) {
          const options = ownSynthWaves(NAMING, WAVES).map(([i, n]) => [i, n]);
          if (!options.some(([i]) => i === sw.index)) options.push([sw.index, sw.name]);
          choices.push(featureChoice(`OSC ${k} wave`, 'osc-wave', w, options, sw.index, { apply: (x, v, init) => {
            writeParam(x, P(s, 'Wave group'), v === null ? readParam(init, P(s, 'Wave group')) : 0); writeParam(x, P(s, 'Wave'), v === null ? readParam(init, P(s, 'Wave')) : v);
          } }));
        }
      }
    }
    set(s, 'Wave group', t[0]); set(s, 'Wave', t[1], `Tone ${k} wave`);
  }
  const env4 = (g, s, k) => ({
    attack: g(s, `${k}-ENV T1`) / 127, decay: (g(s, `${k}-ENV T2`) + g(s, `${k}-ENV T3`)) / 254, sustain: g(s, `${k}-ENV L3`) / 127, release: g(s, `${k}-ENV T4`) / 127,
  });
  const envInto = (set, s, k, e) => {
    set(s, `${k}-ENV T1`, (e.attack ?? 0) * 127); set(s, `${k}-ENV L1`, 127);
    set(s, `${k}-ENV T2`, (e.decay ?? 0) * 127); set(s, `${k}-ENV L2`, (e.sustain ?? 1) * 127);
    set(s, `${k}-ENV T3`, 0); set(s, `${k}-ENV L3`, (e.sustain ?? 1) * 127); set(s, `${k}-ENV T4`, (e.release ?? 0) * 127);
  };

  // ------------------------------------------------------------ chorus and reverb
  function effectsOf(g, chorusSend, reverbSend) {
    const out = {};
    if (chorusSend) {
      out.chorus = { type: 'Chorus', level: (g('common', 'Chorus level') / 127) * chorusSend, rate: g('common', 'Chorus rate') / 127, depth: g('common', 'Chorus depth') / 127 };
      out.modulation = { type: 'Chorus', level: out.chorus.level };
    }
    if (reverbSend) {
      const type = REVERBS[g('common', 'Reverb type')];
      const level = (g('common', 'Reverb level') / 127) * reverbSend;
      const time = g('common', 'Reverb time') / 127;
      if (/D(E)?LA?Y/.test(type)) out.delay = { type: type === 'DELAY' ? 'mono-long' : 'panning-lr', time, feedback: g('common', 'Reverb feedback') / 127, level };
      else out.reverb = { type, level, time };
    }
    return out;
  }
  /** Sets the common block; returns the sends [chorus, reverb] 0-1. */
  function effectsInto(set, fx, r) {
    let chorus = fx?.chorus?.level || 0;
    const mod = fx?.modulation;
    if (mod?.level > 0 && !chorus) {
      if (['chorus', 'other', 'flanger', 'phaser', 'tremolo', 'rotary'].includes(effectKind(mod.type))) { chorus = mod.level; if (effectKind(mod.type) !== 'chorus') r.approximated.push(`Effect ${mod.type} → chorus`); } else r.dropped.push(`Effect ${mod.type}`);
    }
    if (chorus) {
      set('common', 'Chorus level', 127, 'Chorus');
      if (fx.chorus?.rate !== undefined) set('common', 'Chorus rate', fx.chorus.rate * 127);
      if (fx.chorus?.depth !== undefined) set('common', 'Chorus depth', fx.chorus.depth * 127);
    }
    const rv = fx?.reverb?.level > 0 ? fx.reverb : null;
    const dl = fx?.delay?.level > 0 ? fx.delay : null;
    if (rv) {
      const name = String(rv.type || '').toUpperCase();
      let t = REVERBS.indexOf(name);
      if (t < 0 || t > 5) { t = /ROOM/.test(name) ? 0 : /STAGE|PLATE/.test(name) ? 2 : 4; r.approximated.push(`Reverb ${rv.type || ''} → ${REVERBS[t]}`.replace('  ', ' ')); }
      set('common', 'Reverb type', t, 'Reverb type');
      if (dl) r.dropped.push('Delay (the one reverb / delay block is the reverb)');
    } else if (dl) {
      set('common', 'Reverb type', /pan/i.test(dl.type || '') ? 7 : 6, 'Delay (reverb type DELAY)');
      if (dl.feedback !== undefined) set('common', 'Reverb feedback', dl.feedback * 127);
    }
    const x = rv || dl;
    if (x) { set('common', 'Reverb level', 127); if (x.time !== undefined) set('common', 'Reverb time', x.time * 127); }
    return [chorus, x?.level || 0];
  }

  /** Copy `src` of a model of shape `from` into `d` of shape `to`: what both have; the rest of `d` stays. */
  function reshape(field, src, from, d, to) {
    const copy = (at, n, into, m) => d.set(src.subarray(at, at + Math.min(n, m)), into);
    if (field === 'rhythm') { for (let k = Math.max(from.low, to.low); k <= Math.min(from.high, to.high); k++) copy(keyPlace(k) * from.note, from.note, keyPlace(k) * to.note, to.note); return; }
    const [common, n, size, count] = field === 'patch' ? [34, from.tone, to.tone, 4] : [31, from.part, to.part, 8];
    copy(0, common, 0, common);
    for (let i = 0; i < count; i++) copy(common + i * n, n, common + i * size, size);
  }
  /** The JV-880's bytes of a sound, so that the same sound has the same match on every model. */
  function matchOf(field, d) {
    if (MODEL_ID === 'roland-jv880') return hashBytes(field === 'rhythm' ? d : d.subarray(12));
    const to = SHAPES['roland-jv880'];
    const x = new Uint8Array(field === 'rhythm' ? 61 * to.note : field === 'patch' ? 34 + 4 * to.tone : 31 + 8 * to.part);
    reshape(field, d, MINE, x, to);
    return hashBytes(field === 'rhythm' ? x : x.subarray(12));
  }
  /** Internal waves this model does not have become the one with the nearest name. */
  function placeWaves(d, params, r) {
    for (const p of params) {
      if (p.label !== 'Wave' || readParam(d, p) < WAVES.length || d[p.offset - 1] !== 0) continue;
      const name = JV90_WAVES[readParam(d, p)] || '';
      const near = Math.max(0, nearestName(name, WAVES));
      writeParam(d, p, near);
      r.approximated.push(`Wave ${name || 'unknown'} → ${WAVES[near]}`);
    }
  }
  /** The same family's bytes: whole from the same model, block by block from another. */
  function exact(c, field, d, r, what) {
    const from = SHAPES[c.extra?.model];
    if (c.extra?.family !== FAMILY || !c.extra[field] || !from) return null;
    const src = fromBase64(c.extra[field]);
    if (from === MINE) {
      d.set(src.subarray(0, d.length));
      r.mapped.push(`all ${Math.min(src.length, d.length)} ${what} bytes (same family: ${c.extra.model})`);
      return { data: d, report: r };
    }
    reshape(field, src, from, d, MINE);
    r.mapped.push(`${what}: every setting both units have (same family: ${c.extra.model})`);
    if (field === 'performance') {
      const media = (i) => (from.part > 35 ? src[31 + i * from.part + 0x23] : 0);
      const lost = [0, 1, 2, 3, 4, 5, 6, 7].filter((i) => MINE.part < 36 && media(i));
      if (lost.length) r.approximated.push(`Patches of part ${lost.map((i) => i + 1).join(', ')} left to choose (from a patch group the ${UNIT} does not have)`);
      if (from.part < 36 && MINE.part > 35) for (let i = 0; i < 8; i++) d[31 + i * MINE.part + 0x23] = 0;
      r.approximated.push('Patch numbers are kept: check that the memories hold the same patches');
    } else placeWaves(d, field === 'patch' ? patch : rhythm, r);
    if (field === 'rhythm' && (from.low < MINE.low || from.high > MINE.high)) r.dropped.push(`Keys outside ${MINE.low}-${MINE.high}`);
    return { data: d, report: r };
  }

  // ------------------------------------------------------------ patch
  function patchToCommon(d) {
    const { g } = io(PP, d);
    const on = TONES.filter((s) => g(s, 'Tone switch'));
    const t = on[0] || 't0';
    const s64 = (l) => (g(t, l) - 64) / 63;
    const pan = (s) => { const v = g(s, 'TVA pan'); return v > 127 ? 0 : clamp(v, 1, 127) / 63 - 64 / 63; };
    const osc = on.map((s) => ({ wave: waveOf(g, s), coarse: g(s, 'Pitch coarse') - 64, fine: g(s, 'Pitch fine') - 64, level: g(s, 'TVA level') / 127, pan: pan(s) }));
    const ft = FILTERS[g(t, 'TVF type')];
    const most = (l) => Math.max(0, ...on.map((s) => g(s, l) / 127));
    const [a1, a2] = [osc[0]?.level ?? 0, osc[1]?.level ?? 0];
    const lfo = (n) => ({ wave: LFO_WAVES[g(t, `LFO${n} waveform`)], rate: g(t, `LFO${n} rate`) / 127, fade: Math.min(127, g(t, `LFO${n} delay`)) / 127 });
    const solo = g('common', 'Key assign'); const legato = !!g('common', 'Legato');
    return {
      model: COMMON_MODEL, kind: 'patch',
      voice: {
        mode: solo ? (legato ? 'legato' : 'mono') : 'poly', legato, portamento: { on: !!g('common', 'Porta switch'), time: g('common', 'Porta time') / 127 },
        bendUp: g('common', 'Bend range up'), bendDown: 64 - g('common', 'Bend range down'), octave: 0,
      },
      osc, mix: { balance: osc.length > 1 && (a1 || a2) ? (a2 - a1) / Math.max(a1, a2) : -1 },
      pitch: {
        lfo1: s64('LFO1 pitch depth'), lfo2: s64('LFO2 pitch depth'), envDepth: (g(t, 'P-ENV depth') - 64) / 12,
        env: { attack: g(t, 'P-ENV T1') / 127, decay: (g(t, 'P-ENV T2') + g(t, 'P-ENV T3')) / 254 }, target: 'osc1+2',
      },
      filter: {
        type: ft || 'lpf', cutoff: ft ? g(t, 'TVF cutoff freq') / 127 : 1, resonance: g(t, 'TVF resonance') / 127, keyTrack: KF16[g(t, 'TVF keyfollow')] / 100,
        envDepth: s64('F-ENV depth'), lfo1: s64('LFO1 TVF depth'), lfo2: s64('LFO2 TVF depth'), env: env4(g, t, 'F'),
      },
      amp: { level: g('common', 'Level') / 127, lfo1: s64('LFO1 TVA depth'), lfo2: s64('LFO2 TVA depth'), env: env4(g, t, 'A'), pan: 'off' },
      lfo: [lfo(1), lfo(2)], effects: effectsOf(g, most('Output chorus send'), most('Output reverb send')),
      extra: { family: FAMILY, model: MODEL_ID, patch: toBase64(d), match: matchOf('patch', d) },
    };
  }

  function patchFromCommon(c, base) {
    const d = Uint8Array.from(base);
    const r = emptyReport();
    const same = exact(c, 'patch', d, r, 'patch');
    if (same) return same;
    const { set } = io(PP, d, r);
    const oscs = (c.osc || []).filter((o) => o && o.on !== false);
    if (!oscs.length) oscs.push({ wave: 'saw' });
    if (oscs.length > 4) r.dropped.push(`${oscs.length - 4} oscillator(s) beyond the 4 tones`);
    const used = TONES.slice(0, Math.min(4, oscs.length));
    const a = c.amp || {}; const f = c.filter || {}; const p = c.pitch || {}; const v = c.voice || {};
    const [l1, l2] = c.lfo || [];
    const bal = oscs.length > 1 ? (c.mix?.balance ?? 0) : -1;
    const choices = [];
    const fType = f.type || f.cutoff !== undefined ? placeFeatureReported(r, choices, 'Filter type', 'filter-type', f.type || 'lpf', filterFeats(), 'lpf', { apply: applyAll(used, 'TVF type') }) : null;
    const lWave = [l1, l2].map((l, j) => (l?.wave ? placeFeatureReported(r, choices, `LFO ${j + 1} wave`, 'lfo-wave', l.wave, lfoFeats(), 'triangle', { apply: applyAll(used, `LFO${j + 1} waveform`) }) : null));
    const [chorus, reverb] = effectsInto(set, c.effects, r);
    for (const s of TONES) set(s, 'Tone switch', used.includes(s) ? 1 : 0);
    used.forEach((s, k) => {
      const o = oscs[k];
      setWave(set, s, o, k + 1, r, PP, choices);
      if (typeof o.coarse === 'number') { set(s, 'Pitch coarse', 64 + o.coarse, `Tone ${k + 1} coarse tune`); if (Math.abs(o.coarse) > 48) r.approximated.push(`Tone ${k + 1} coarse → ±48`); } else if (typeof o.coarse === 'string') { set(s, 'Pitch coarse', o.coarse === 'wide+' ? 88 : 40); r.approximated.push(`OSC ${k + 1} range ${o.coarse} → two octaves`); }
      if (o.fine !== undefined) set(s, 'Pitch fine', 64 + o.fine, `Tone ${k + 1} fine tune`);
      const bf = k === 0 ? (bal > 0 ? 1 - bal : 1) : k === 1 ? (bal < 0 ? 1 + bal : 1) : 1;
      set(s, 'TVA level', 127 * (o.level ?? 1) * bf, `Tone ${k + 1} level`);
      if (typeof o.pan === 'number') set(s, 'TVA pan', Math.min(127, 64 + o.pan * 63));
      if (o.sync) r.dropped.push('Oscillator sync');
      if (fType !== null) set(s, 'TVF type', fType);
      if (f.cutoff !== undefined) set(s, 'TVF cutoff freq', f.cutoff * 127, 'Cutoff');
      if (f.resonance !== undefined) set(s, 'TVF resonance', f.resonance * 127, 'Resonance');
      if (f.keyTrack !== undefined) set(s, 'TVF keyfollow', KF16.reduce((b, x, i) => (Math.abs(x - f.keyTrack * 100) < Math.abs(KF16[b] - f.keyTrack * 100) ? i : b), 0), 'Cutoff keyfollow');
      if (f.envDepth !== undefined) set(s, 'F-ENV depth', 64 + f.envDepth * 63, 'Filter envelope depth');
      if (f.env) { envInto(set, s, 'F', f.env); set(s, 'F-ENV L4', 0); r.mapped.push('Filter envelope'); }
      if (f.lfo1 !== undefined) set(s, 'LFO1 TVF depth', 64 + f.lfo1 * 63);
      if (f.lfo2 !== undefined) set(s, 'LFO2 TVF depth', 64 + f.lfo2 * 63);
      if (a.env) { envInto(set, s, 'A', a.env); r.mapped.push('Amp envelope'); }
      if (a.lfo1 !== undefined) set(s, 'LFO1 TVA depth', 64 + a.lfo1 * 63);
      if (a.lfo2 !== undefined) set(s, 'LFO2 TVA depth', 64 + a.lfo2 * 63);
      const tgt = p.target || 'osc1+2';
      const here = tgt === 'osc1+2' || (tgt === 'osc1' && k === 0) || (tgt === 'osc2' && k === 1) ? 1 : 0;
      if (p.lfo1 !== undefined) set(s, 'LFO1 pitch depth', 64 + here * p.lfo1 * 63, 'Pitch LFO 1');
      if (p.lfo2 !== undefined) set(s, 'LFO2 pitch depth', 64 + here * p.lfo2 * 63, 'Pitch LFO 2');
      if (p.envDepth) {
        set(s, 'P-ENV depth', 64 + here * p.envDepth * 12, 'Pitch envelope');
        set(s, 'P-ENV T1', (p.env?.attack ?? 0) * 127); set(s, 'P-ENV L1', 127); set(s, 'P-ENV T2', (p.env?.decay ?? 0) * 127); set(s, 'P-ENV L2', 64);
        set(s, 'P-ENV T3', 0); set(s, 'P-ENV L3', 64); set(s, 'P-ENV T4', 0); set(s, 'P-ENV L4', 64);
      }
      [l1, l2].forEach((l, j) => {
        if (!l) return;
        if (lWave[j] !== null) set(s, `LFO${j + 1} waveform`, lWave[j]);
        if (l.rate !== undefined) set(s, `LFO${j + 1} rate`, l.rate * 127, `LFO ${j + 1} rate`);
        if (l.fade !== undefined) set(s, `LFO${j + 1} delay`, l.fade * 127);
      });
      set(s, 'Output chorus send', chorus * 127); set(s, 'Output reverb send', reverb * 127);
    });
    if (p.target === 'xmod') r.approximated.push('Pitch modulation of cross modulation → the tones\' pitch');
    if (c.mix?.ring || c.mix?.crossMod) r.dropped.push('Ring and cross modulation');
    if (v.mode) {
      set('common', 'Key assign', v.mode === 'mono' || v.mode === 'legato' ? 1 : 0, 'Key assign');
      set('common', 'Legato', v.mode === 'legato' || v.legato ? 1 : 0);
      if (v.mode === 'unison') r.approximated.push('Unison → POLY');
    }
    if (v.portamento) { set('common', 'Porta switch', v.portamento.on ? 1 : 0, 'Portamento'); set('common', 'Porta time', (v.portamento.time ?? 0) * 127); }
    if (v.bendUp !== undefined) set('common', 'Bend range up', v.bendUp, 'Bend range up');
    if (v.bendDown !== undefined) set('common', 'Bend range down', 64 - v.bendDown, 'Bend range down');
    if (v.octave) for (const s of used) { const q = PP(s, 'Pitch coarse'); set(s, 'Pitch coarse', readParam(d, q) + v.octave * 12, 'Octave shift (the tones\' pitch)'); }
    if (a.level !== undefined) set('common', 'Level', a.level * 127, 'Patch level');
    if (a.pan && a.pan !== 'off') r.dropped.push(`Pan mode ${a.pan}`);
    if (c.tone && (c.tone.bass || c.tone.treble)) r.dropped.push('Tone (bass/treble)');
    if (c.velocity?.depths && Object.keys(c.velocity.depths).length) r.dropped.push('Velocity depths');
    if (c.controller?.depths && Object.keys(c.controller.depths).length) r.dropped.push('Controller depths');
    return { data: d, report: tidy(r), choices };
  }

  // ------------------------------------------------------------ performance: 7 patch parts and the rhythm part
  const PARTS = Array.from({ length: 8 }, (_, i) => `p${i}`);
  function perfToCommon(d) {
    const { g } = io(FP, d);
    return {
      model: COMMON_MODEL, kind: 'performance', keyMode: 'multi',
      parts: PARTS.map((s) => ({
        on: !!g(s, 'Rx switch'), channel: g(s, 'Rx channel'), program: { number: g(s, 'Patch') }, level: g(s, 'Level') / 127, pan: clamp(g(s, 'Pan'), 1, 127) / 63 - 64 / 63,
        transpose: g(s, 'Tune coarse') - 64, fine: g(s, 'Tune fine') - 64, low: 0, high: 127, rhythm: s === 'p7',
      })),
      effects: effectsOf((s, l) => g(s, l), PARTS.some((s) => g(s, 'Chorus')) ? 1 : 0, PARTS.some((s) => g(s, 'Reverb')) ? 1 : 0),
      extra: { family: FAMILY, model: MODEL_ID, performance: toBase64(d), match: matchOf('performance', d) },
    };
  }
  function perfFromCommon(c, base) {
    const d = Uint8Array.from(base);
    const r = emptyReport();
    const same = exact(c, 'performance', d, r, 'performance');
    if (same) return same;
    const { set } = io(FP, d, r);
    const parts = (c.parts || []).filter(Boolean);
    const layered = ['single', 'dual', 'layer', 'split', 'velocity-switch'].includes(c.keyMode);
    if (layered && new Set(parts.map((p) => p.channel)).size > 1) r.approximated.push(`${c.keyMode} → parts on one channel (part 1's), so they play together`);
    const ch0 = typeof parts[0]?.channel === 'number' ? parts[0].channel : 0;
    const free = PARTS.slice(0, 7);
    let limits = false;
    parts.forEach((p, i) => {
      const s = p.rhythm ? 'p7' : free.shift();
      if (!s) { r.dropped.push(`Part ${i + 1}`); return; }
      const k = Number(s.slice(1)) + 1;
      set(s, 'Rx switch', p.on === false ? 0 : 1, `Part ${k} receive switch`);
      const ch = layered ? ch0 : p.channel;
      if (typeof ch === 'number') set(s, 'Rx channel', ch & 15, `Part ${k} channel`);
      if (p.level !== undefined) set(s, 'Level', p.level * 127, `Part ${k} level`);
      if (typeof p.pan === 'number') set(s, 'Pan', 64 + p.pan * 63);
      if (typeof p.transpose === 'number') { set(s, 'Tune coarse', 64 + p.transpose, `Part ${k} transpose`); if (Math.abs(p.transpose) > 48) r.approximated.push(`Part ${k} transpose ${p.transpose} → ±48`); }
      if (typeof p.fine === 'number') set(s, 'Tune fine', 64 + p.fine);
      if ((p.low ?? 0) > 0 || (p.high ?? 127) < 127) limits = true;
    });
    for (const s of free) set(s, 'Rx switch', 0);
    if (limits || c.keyMode === 'split') r.dropped.push('Key ranges and split (the parts have none)');
    if (parts.length) r.approximated.push(`Part patches left to choose (another model's program numbers do not apply to the ${UNIT})`);
    if (typeof c.tempo === 'number') r.dropped.push('Tempo');
    if (c.arpeggio?.on) r.dropped.push('Arpeggio');
    const [chorus, reverb] = effectsInto(set, c.effects, r);
    if (c.effects) for (const s of PARTS) { set(s, 'Chorus', chorus ? 1 : 0); set(s, 'Reverb', reverb ? 1 : 0); }
    return { data: d, report: tidy(r) };
  }

  // ------------------------------------------------------------ rhythm set
  function rhythmToCommon(d) {
    const { g } = io(RP, d);
    const notes = KEYS.filter((k) => g(`k${k}`, 'Tone switch')).map((k) => {
      const s = `k${k}`; const ft = FILTERS[g(s, 'TVF type')]; const pan = g(s, 'TVA pan');
      return {
        note: k, wave: waveOf(g, s), coarse: g(s, 'Pitch coarse') - k, fine: g(s, 'Pitch fine') - 64, level: g(s, 'TVA level') / 127, pan: pan > 127 ? 0 : clamp(pan, 1, 127) / 63 - 64 / 63,
        muteGroup: g(s, 'Mute group'), sustain: !!g(s, 'ENV mode'), filter: { type: ft || 'lpf', cutoff: ft ? g(s, 'TVF cutoff freq') / 127 : 1, resonance: g(s, 'TVF resonance') / 127 }, env: env4(g, s, 'A'),
      };
    });
    return { model: COMMON_MODEL, kind: 'rhythm', notes, extra: { family: FAMILY, model: MODEL_ID, rhythm: toBase64(d), match: matchOf('rhythm', d) } };
  }
  function rhythmFromCommon(c, base) {
    const d = Uint8Array.from(base);
    const r = emptyReport();
    const same = exact(c, 'rhythm', d, r, 'rhythm set');
    if (same) return same;
    const { set } = io(RP, d, r);
    for (const k of KEYS) set(`k${k}`, 'Tone switch', 0);
    let n = 0;
    for (const nt of (c.notes || []).filter((x) => typeof x?.note === 'number')) {
      if (nt.note < LOW || nt.note > HIGH) { r.dropped.push(`Key ${nt.note} (the rhythm set has keys ${LOW}-${HIGH})`); continue; }
      const s = `k${nt.note}`;
      set(s, 'Tone switch', 1);
      setWave(set, s, nt, nt.note, r, RP);
      set(s, 'Pitch coarse', typeof nt.coarse === 'number' ? nt.note + nt.coarse : 60); // the key whose pitch is heard; C4 = as sampled
      if (nt.fine !== undefined) set(s, 'Pitch fine', 64 + nt.fine);
      if (nt.level !== undefined) set(s, 'TVA level', nt.level * 127);
      if (typeof nt.pan === 'number') set(s, 'TVA pan', Math.min(127, 64 + nt.pan * 63));
      if (nt.muteGroup !== undefined) set(s, 'Mute group', nt.muteGroup);
      if (nt.sustain !== undefined) set(s, 'ENV mode', nt.sustain ? 1 : 0);
      if (nt.filter) {
        set(s, 'TVF type', placeFeatureReported({ mapped: [], approximated: [] }, [], 'Filter type', 'filter-type', nt.filter.type || 'lpf', filterFeats(), 'lpf', {}));
        if (nt.filter.cutoff !== undefined) set(s, 'TVF cutoff freq', nt.filter.cutoff * 127);
        if (nt.filter.resonance !== undefined) set(s, 'TVF resonance', nt.filter.resonance * 127);
      }
      if (nt.env) envInto(set, s, 'A', nt.env); else if (nt.decay !== undefined) set(s, 'A-ENV T3', nt.decay * 127);
      n++;
    }
    r.mapped.push(`${n} drum key(s): wave, tuning, level, pan`);
    return { data: d, report: tidy(r) };
  }

  /** Write a 12-character name. */
  const setName = (d, name) => { for (let i = 0; i < 12; i++) d[i] = clamp(String(name ?? '').charCodeAt(i) || 32, 32, 127); };
  return { patchToCommon, patchFromCommon, perfToCommon, perfFromCommon, rhythmToCommon, rhythmFromCommon, setName };
}
