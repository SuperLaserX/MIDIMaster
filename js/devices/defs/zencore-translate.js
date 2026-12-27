// ZEN-Core tones and drum kits <-> the shared synth model (core/mainlib/common.js), for every ZEN-Core editor.
//
//   const TR = zencoreTranslator(Z, { id: 'roland-mv1', model: 'MV-1' });
//   TR.toneToCommon(d), TR.toneFromCommon(c, base), TR.kitToCommon(d), TR.kitFromCommon(c, base)
//
// A tone has four partials, each a PCM wave, a virtual analog wave, a SuperSAW or noise with its own filter, amplifier,
// envelopes and LFOs. Partials that are on read as oscillators; the first one's filter, envelopes and LFOs as the voice's.
// The envelopes' four times and levels read as ADSR (T1 attack, T2 + T3 decay, L3 sustain, T4 release). The exact bytes
// travel in `extra` (family "roland-zencore"), so any ZEN-Core instrument with the same layout restores them.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { clamp, tidy, nearestName, effectKind, hashBytes, placeFeatureReported, optionFeatures } from './translate-helpers.js';
import { setName, waveName, instName, instByName, instOf, KIT_FIRST, KIT_KEYS } from './zencore-layout.js';
import { WAVES, INSTS } from './zencore-waves.js';
import { needsOf } from './zencore-record.js';

const FAMILY = 'roland-zencore';
const [PCM, VA, SYNC, SUPERSAW, NOISE] = [0, 1, 2, 3, 4];
const VA_IDS = ['saw', 'square', 'triangle', 'sine', 'ramp', 'juno', 'triangle', 'triangle', 'sine'];
const ALL_WAVES = Object.entries(WAVES).flatMap(([id, names]) => names.map((n, i) => ({ id: Number(id), n: i + 1, name: n }))).filter((w) => w.name && !/^Dummy/.test(w.name));
const WAVE_NAMES = ALL_WAVES.map((w) => w.name);
const INST_ALL = Object.values(INSTS).flat();
const EFFECTS = { chorus: 'Chorus', flanger: 'Flanger', phaser: 'Phaser 1', tremolo: 'Tremolo', rotary: 'Rotary', distortion: 'Distortion', eq: 'Equalizer', delay: 'Delay' };

/** Head Library category of each ZEN-Core tone category. */
export const CATEGORY_IDS = ['none', 'ac-piano', 'ac-piano', 'el-piano', 'el-piano', 'el-piano', 'organ', 'organ', 'organ', 'keyboards', 'keyboards', 'keyboards', 'accordion', 'harmonica', 'bell', 'mallet', 'ac-guitar', 'el-guitar', 'dist-guitar', 'bass', 'bass', 'synth-bass', 'plucked', 'strings', 'strings', 'orchestra', 'ac-brass', 'ac-brass', 'wind', 'flute', 'sax', 'flute', 'vox', 'vox', 'hard-lead', 'synth-brass', 'soft-pad', 'bell', 'other-synth', 'synth-fx', 'techno-synth', 'pulsating', 'pulsating', 'beat-groove', 'hit-stab', 'sound-fx', 'drums', 'percussion', 'combination', 'none'];
const CATEGORY_BACK = { fretted: 22, ethnic: 22, 'soft-lead': 34, 'bright-pad': 36, 'techno-synth': 40, pulsating: 42 };

export function zencoreTranslator(Z, { id, model }) {
  const T = Z.tone.byKey;
  const K = Z.kit.byKey;
  const io = (map, d, r) => ({
    g: (key) => readParam(d, map.get(key)),
    set: (key, v, what) => { if (v === undefined || v === null || Number.isNaN(v)) return; writeParam(d, map.get(key), v); if (what && r) r.mapped.push(what); },
  });
  for (const key of ['p1_osc_type', 'p1_va_waveform', 'p1_tvf_env_time_1', 'p1_l1_waveform', 'c_mono_poly']) if (!T.has(key)) throw new Error(`ZEN-Core: no parameter ${key}`);
  const LFOS = optionFeatures('lfo-wave', T.get('p1_l1_waveform').options, id).map((f) => (f.label === 'SAW-DW' ? { ...f, id: 'saw-down' } : f));
  const FILTERS = optionFeatures('filter-type', T.get('p1_tvf_filter_type').options, id).map((f) => (/^LPF\d/.test(f.label) ? { ...f, id: 'lpf' } : f));
  // one list of what an oscillator can be: the VA waves, then SuperSAW and noise
  const OSCS = [...T.get('p1_va_waveform').options.map(([v, l], i) => ({ value: v, label: l, id: VA_IDS[i] })), { value: 100, label: 'SuperSAW', id: 'supersaw' }, { value: 101, label: 'Noise', id: 'noise' }];
  const setOsc = (d, p, v) => {
    const { set } = io(T, d);
    set(`${p}_osc_type`, v === 100 ? SUPERSAW : v === 101 ? NOISE : VA);
    if (v < 100) set(`${p}_va_waveform`, v);
  };
  const P4 = ['p1', 'p2', 'p3', 'p4'];
  const u = (v) => v / 1023;

  // ---------------------------------------------------------------- tone
  function waveOf(g, p) {
    const t = g(`${p}_osc_type`);
    if (t === VA) return VA_IDS[g(`${p}_va_waveform`)] ?? 'saw';
    if (t === SUPERSAW) return 'supersaw';
    if (t === NOISE) return 'noise';
    if (t === SYNC) return 'saw';
    const w = [g(`${p}_wave_group_type`), g(`${p}_wave_group_id`), g(`${p}_wave_l`)];
    const name = waveName(...w);
    return name ? `rom:${name}` : `zencore-wave:${w.join('-')}`;
  }
  const env = (g, p, k) => ({
    attack: u(g(`${p}_${k}_env_time_1`)), decay: Math.min(1, u(g(`${p}_${k}_env_time_2`) + g(`${p}_${k}_env_time_3`))),
    sustain: u(g(`${p}_${k}_env_level_3`)), release: u(g(`${p}_${k}_env_time_4`)),
  });
  function toneToCommon(d) {
    const { g } = io(T, d);
    const on = P4.filter((p) => g(`${p}_partial_switch`));
    const p = on[0] ?? 'p1';
    const osc = on.map((q) => ({
      wave: waveOf(g, q), coarse: g(`${q}_coarse_tune`), fine: g(`${q}_fine_tune`), level: g(`${q}_level`) / 127, pan: Math.max(-1, g(`${q}_pan`) / 63),
      ...(g(`${q}_osc_type`) === VA ? { pulseWidth: g(`${q}_pulse_width`) / 127, pwmDepth: g(`${q}_pwm_depth`) / 63 } : {}),
      ...(g(`${q}_osc_type`) === SUPERSAW ? { control1: g(`${q}_supersaw_detune`) / 127 } : {}), ...(g(`${q}_osc_type`) === SYNC ? { sync: true } : {}),
    }));
    const ft = FILTERS[g(`${p}_tvf_filter_type`)]?.id;
    const [a1, a2] = [osc[0]?.level ?? 0, osc[1]?.level ?? 0];
    const lfo = (n) => ({ wave: LFOS[g(`${p}_l${n}_waveform`)]?.id ?? 'sine', rate: u(g(`${p}_l${n}_rate`)), fade: u(g(`${p}_l${n}_fade_time`)) });
    const depth = (n, what) => g(`${p}_l${n}_${what}_depth`) / 100;
    const mfx = Z.mfxTypes[g('mfx_type')];
    const effects = {};
    if (g('mfx_type') && g('mfx_switch') && on.some((q) => g(`${q}_output_assign`) === 1)) effects.modulation = { type: mfx?.name ?? 'MFX', level: 1 };
    const send = (w) => Math.max(0, ...on.map((q) => g(`${q}_${w}_send_level`) / 127));
    if (send('chorus')) effects.chorus = { type: 'Chorus', level: send('chorus') };
    if (send('reverb')) effects.reverb = { type: 'Hall', level: send('reverb') };
    return {
      model: COMMON_MODEL, kind: 'patch',
      voice: {
        mode: g('c_unison_switch') ? 'unison' : g('c_mono_poly') ? 'poly' : g('c_legato_switch') ? 'legato' : 'mono', legato: !!g('c_legato_switch'),
        portamento: { on: !!g('c_portamento_switch'), time: u(g('c_portamento_time')) }, bendUp: g('c_bend_range_up'), bendDown: g('c_bend_range_down'), octave: clamp(g('c_octave_shift'), -2, 2),
      },
      osc, mix: { balance: osc.length > 1 && (a1 || a2) ? (a2 - a1) / Math.max(a1, a2) : -1 },
      pitch: { lfo1: depth(1, 'pitch'), lfo2: depth(2, 'pitch'), envDepth: g(`${p}_pitch_env_depth`) / 100, target: 'osc1+2',
        env: { attack: u(g(`${p}_pitch_env_time_1`)), decay: Math.min(1, u(g(`${p}_pitch_env_time_2`) + g(`${p}_pitch_env_time_3`))) } },
      filter: { type: ft || 'lpf', cutoff: ft ? u(g(`${p}_tvf_cutoff_frequency`)) : 1, resonance: u(g(`${p}_tvf_resonance`)), keyTrack: g(`${p}_tvf_cutoff_keyfollow`) / 100,
        slope: [12, 18, 24][g(`${p}_filter_slope`)], envDepth: g(`${p}_tvf_env_depth`) / 63, lfo1: depth(1, 'tvf'), lfo2: depth(2, 'tvf'), env: env(g, p, 'tvf') },
      amp: { level: g('c_level') / 127, lfo1: depth(1, 'tva'), lfo2: depth(2, 'tva'), env: env(g, p, 'tva'), pan: 'off' },
      lfo: [lfo(1), lfo(2)], effects,
      extra: { family: FAMILY, model: id, tone: toBase64(d), match: hashBytes(d.subarray(16)) },
    };
  }

  /** The exact bytes of a family member's object, or null when its layout is another one. */
  const exact = (c, what, L) => {
    if (c.extra?.family !== FAMILY || !c.extra[what]) return null;
    const b = fromBase64(c.extra[what]);
    return b.length === L.size ? b : what === 'tone' ? otherSize(b, L) : null;
  };
  /**
   * The same tone from a model whose Synth Partial blocks, a tone's last four, are a byte shorter or longer: that byte is
   * reserved. Those with the longer block (Jupiter-X) also store the portamento curve one higher.
   */
  function otherSize(b, L) {
    const [mine, theirs] = [29, 30].includes(Z.options.synthPartial) ? [Z.options.synthPartial, 59 - Z.options.synthPartial] : [];
    const head = L.size - 4 * mine;
    if (!mine || b.length !== head + 4 * theirs) return null;
    const d = new Uint8Array(L.size);
    d.set(b.subarray(0, head));
    for (let p = 0; p < 4; p++) d.set(b.subarray(head + p * theirs, head + p * theirs + 29), head + p * mine);
    const curve = Z.tone.byKey.get('c_portamento_curve_type');
    const [lo, hi] = Z.options.portamentoCurve;
    d[curve.offset] = Math.max(lo, Math.min(hi, d[curve.offset] + (mine === 30 ? 1 : -1)));
    return d;
  }

  function envInto(set, p, k, e) {
    if (k === 'tvf') { set(`${p}_tvf_env_level_0`, 0); set(`${p}_tvf_env_level_4`, 0); }
    set(`${p}_${k}_env_time_1`, e.attack * 1023); set(`${p}_${k}_env_level_1`, 1023);
    set(`${p}_${k}_env_time_2`, (e.decay ?? 0) * 1023); set(`${p}_${k}_env_level_2`, (e.sustain ?? 1) * 1023);
    set(`${p}_${k}_env_time_3`, 0); set(`${p}_${k}_env_level_3`, (e.sustain ?? 1) * 1023); set(`${p}_${k}_env_time_4`, (e.release ?? 0) * 1023);
  }
  function setWave(d, set, p, o, k, r, choices) {
    const w = String(o.wave || 'saw');
    const own = /^zencore-wave:(\d+)-(\d+)-(\d+)$/.exec(w);
    const rom = /^rom:(.*)$/.exec(w);
    const pcm = (type, group, n) => { set(`${p}_osc_type`, PCM); set(`${p}_wave_group_type`, type); set(`${p}_wave_group_id`, group); set(`${p}_wave_l`, n, `Partial ${k} wave`); set(`${p}_wave_r`, 0); };
    if (own) { pcm(...own.slice(1).map(Number)); return; }
    if (rom) {
      const hit = ALL_WAVES.find((x) => x.name === rom[1]);
      const at = hit ? null : nearestName(rom[1], WAVE_NAMES);
      const x = hit ?? ALL_WAVES[at];
      if (x) { pcm(0, x.id, x.n); if (!hit) r.approximated.push(`Wave ${rom[1]} → ${x.name}`); return; }
      setOsc(d, p, 0); r.approximated.push(`Wave ${rom[1]} → SAW`); return;
    }
    if (/^[a-z0-9-]+:/.test(w)) { setOsc(d, p, 0); r.approximated.push(`Wave ${w} → SAW (another instrument's own wave)`); return; }
    setOsc(d, p, placeFeatureReported(r, choices, `OSC ${k} wave`, 'osc-wave', w, OSCS, 'saw', { apply: (x, v) => setOsc(x, p, v ?? 0) }));
  }
  function toneFromCommon(c, base) {
    const d = Uint8Array.from(base);
    const r = emptyReport();
    const same = exact(c, 'tone', Z.tone);
    if (same) { d.set(same); r.mapped.push(`all ${d.length} tone bytes (same family: ${c.extra.model})`); r.dropped.push(...needsOf(Z, d).filter((x) => x.kind === 'wave').map((x) => `It uses ${x.text}`)); return { data: d, report: r }; }
    const { g, set } = io(T, d, r);
    const oscs = (c.osc || []).filter((o) => o && o.on !== false);
    if (!oscs.length) oscs.push({ wave: 'saw' });
    if (oscs.length > 4) r.dropped.push(`${oscs.length - 4} oscillator(s) beyond the 4 partials`);
    const used = P4.slice(0, Math.min(4, oscs.length));
    const [v, f, a, pt] = [c.voice || {}, c.filter || {}, c.amp || {}, c.pitch || {}];
    const choices = [];
    // the levels carry the balance already; without them it sets partials 1 and 2
    const bal = oscs.length > 1 && !oscs.some((o) => o.level !== undefined) ? c.mix?.balance ?? 0 : 0;
    const all = (key) => ({ apply: (x, val, first) => { for (const p of used) { const q = T.get(`${p}_${key}`); writeParam(x, q, val === null ? readParam(first, q) : val); } } });
    const fType = f.type || f.cutoff !== undefined ? placeFeatureReported(r, choices, 'Filter type', 'filter-type', f.type || 'lpf', FILTERS.filter((x) => x.id), 'lpf', all('tvf_filter_type')) : null;
    const lfo = (c.lfo || []).slice(0, 2).map((l, j) => (l?.wave ? placeFeatureReported(r, choices, `LFO ${j + 1} wave`, 'lfo-wave', l.wave, LFOS.filter((x) => x.id), 'triangle', all(`l${j + 1}_waveform`)) : null));
    for (const p of P4) set(`${p}_partial_switch`, used.includes(p) ? 1 : 0);
    used.forEach((p, k) => {
      const o = oscs[k];
      const n = k + 1;
      setWave(d, set, p, o, n, r, choices);
      if (typeof o.coarse === 'number') { set(`${p}_coarse_tune`, o.coarse, `Partial ${n} coarse tune`); if (Math.abs(o.coarse) > 48) r.approximated.push(`Partial ${n} coarse → ±48`); }
      else if (typeof o.coarse === 'string') { set(`${p}_coarse_tune`, o.coarse === 'wide+' ? 24 : -24); r.approximated.push(`OSC ${n} range ${o.coarse} → two octaves`); }
      if (o.fine !== undefined) set(`${p}_fine_tune`, o.fine, `Partial ${n} fine tune`);
      const bf = k === 0 ? (bal > 0 ? 1 - bal : 1) : k === 1 ? (bal < 0 ? 1 + bal : 1) : 1;
      set(`${p}_level`, 127 * (o.level ?? 1) * bf, `Partial ${n} level`);
      if (typeof o.pan === 'number') set(`${p}_pan`, o.pan * 63);
      if (o.pulseWidth !== undefined) set(`${p}_pulse_width`, o.pulseWidth * 127, `Partial ${n} pulse width`);
      if (o.pwmDepth !== undefined) set(`${p}_pwm_depth`, o.pwmDepth * 63);
      if (g(`${p}_osc_type`) === SUPERSAW && o.control1 !== undefined) set(`${p}_supersaw_detune`, o.control1 * 127);
      if (fType !== null) { set(`${p}_tvf_filter_type`, fType); set(`${p}_filter_type`, 0); }
      if (f.cutoff !== undefined) set(`${p}_tvf_cutoff_frequency`, f.cutoff * 1023, 'Cutoff');
      if (f.resonance !== undefined) set(`${p}_tvf_resonance`, f.resonance * 1023, 'Resonance');
      if (f.keyTrack !== undefined) set(`${p}_tvf_cutoff_keyfollow`, f.keyTrack * 100, 'Cutoff keyfollow');
      if (f.slope !== undefined) set(`${p}_filter_slope`, f.slope >= 24 ? 2 : f.slope >= 18 ? 1 : 0, 'Filter slope');
      if (f.envDepth !== undefined) set(`${p}_tvf_env_depth`, f.envDepth * 63, 'Filter envelope depth');
      if (f.env) { envInto(set, p, 'tvf', f.env); r.mapped.push('Filter envelope'); }
      if (a.env) { envInto(set, p, 'tva', a.env); r.mapped.push('Amp envelope'); }
      const tgt = pt.target || 'osc1+2';
      const here = tgt === 'osc1+2' || (tgt === 'osc1' && k === 0) || (tgt === 'osc2' && k === 1);
      if (pt.envDepth) {
        set(`${p}_pitch_env_depth`, here ? pt.envDepth * 100 : 0, 'Pitch envelope');
        if (pt.env) { set(`${p}_pitch_env_time_1`, (pt.env.attack ?? 0) * 1023); set(`${p}_pitch_env_time_2`, (pt.env.decay ?? 0) * 1023); set(`${p}_pitch_env_time_3`, 0); set(`${p}_pitch_env_level_0`, 0); set(`${p}_pitch_env_level_1`, 511); for (const x of [2, 3, 4]) set(`${p}_pitch_env_level_${x}`, 0); }
      }
      [1, 2].forEach((j) => {
        const l = (c.lfo || [])[j - 1];
        if (lfo[j - 1] != null) set(`${p}_l${j}_waveform`, lfo[j - 1]);
        if (l?.rate !== undefined) { set(`${p}_l${j}_rate_sync`, 0); set(`${p}_l${j}_rate`, l.rate * 1023, `LFO ${j} rate`); }
        if (l?.fade !== undefined) set(`${p}_l${j}_fade_time`, l.fade * 1023);
        if (pt[`lfo${j}`] !== undefined) set(`${p}_l${j}_pitch_depth`, here ? pt[`lfo${j}`] * 100 : 0, `Pitch LFO ${j}`);
        if (f[`lfo${j}`] !== undefined) set(`${p}_l${j}_tvf_depth`, f[`lfo${j}`] * 100, `Filter LFO ${j}`);
        if (a[`lfo${j}`] !== undefined) set(`${p}_l${j}_tva_depth`, a[`lfo${j}`] * 100, `Amp LFO ${j}`);
      });
    });
    if (oscs.some((o) => o.sync)) { if (used.length > 1) { set('c_structure1_2', 1); r.approximated.push('Oscillator sync → SYNC between partials 1 and 2'); } else r.dropped.push('Oscillator sync'); }
    if (c.mix?.crossMod) r.dropped.push('Cross modulation');
    if (v.mode) { set('c_mono_poly', v.mode === 'mono' || v.mode === 'legato' ? 0 : 1, 'Voice mode'); set('c_legato_switch', v.mode === 'legato' ? 1 : 0); set('c_unison_switch', v.mode === 'unison' ? 1 : 0); }
    if (v.portamento) { set('c_portamento_switch', v.portamento.on ? 1 : 0, 'Portamento'); if (v.portamento.time !== undefined) set('c_portamento_time', v.portamento.time * 1023); }
    if (typeof v.bendUp === 'number') set('c_bend_range_up', v.bendUp, 'Bend range');
    if (typeof v.bendDown === 'number') set('c_bend_range_down', v.bendDown);
    if (typeof v.octave === 'number') set('c_octave_shift', v.octave, 'Octave');
    if (a.level !== undefined) set('c_level', a.level * 127, 'Level');
    effectsInto(c.effects || {}, set, used, r);
    if (c.velocity?.on || c.controller?.depths) r.dropped.push('Velocity and controller depths');
    return { data: d, report: tidy(r), choices };
  }
  function effectsInto(fx, set, used, r) {
    const mod = fx.modulation?.level > 0 ? fx.modulation : null;
    const dly = fx.delay?.level > 0 ? fx.delay : null;
    const want = mod ?? dly;
    if (want) {
      const kind = mod ? effectKind(mod.type) : 'delay';
      const i = Z.mfxTypes.findIndex((t) => t.name.toLowerCase() === String(want.type || '').toLowerCase());
      const n = i > 0 ? i : Z.mfxTypes.findIndex((t) => t.name === EFFECTS[kind]);
      if (n > 0) {
        set('mfx_type', n, `MFX ${Z.mfxTypes[n].name}`); set('mfx_switch', 1);
        for (const p of used) set(`${p}_output_assign`, 1);
        if (i !== n) r.approximated.push(`Effect ${want.type || 'delay'} → MFX ${Z.mfxTypes[n].name} (its settings at their defaults)`);
      } else r.dropped.push(`Effect ${want.type || ''}`.trim());
      if (mod && dly) r.dropped.push('Delay (a tone has one MFX)');
    }
    if (fx.chorus?.level > 0) for (const p of used) set(`${p}_chorus_send_level`, fx.chorus.level * 127, 'Chorus send');
    if (fx.reverb?.level > 0) { for (const p of used) set(`${p}_reverb_send_level`, fx.reverb.level * 127, 'Reverb send'); r.approximated.push('Reverb → the send level (the reverb belongs to the project)'); }
  }

  // ---------------------------------------------------------------- kit
  const NOTES = Array.from({ length: KIT_KEYS }, (_, i) => KIT_FIRST + i);
  function kitToCommon(d) {
    const { g } = io(K, d);
    const notes = NOTES.filter((n) => instOf(g(`k${n}_inst`))[2]).map((n) => ({
      note: n, wave: `rom:${instName(g(`k${n}_inst`))}`, coarse: g(`k${n}_key_offset`), fine: g(`k${n}_fine_tune_offset`), level: g(`k${n}_level`) / 127,
      pan: Math.max(-1, g(`k${n}_pan`) / 63), muteGroup: g(`k${n}_mute_group`),
    }));
    return { model: COMMON_MODEL, kind: 'rhythm', notes, extra: { family: FAMILY, model: id, kit: toBase64(d), match: hashBytes(d.subarray(16)) } };
  }
  function kitFromCommon(c, base) {
    const d = Uint8Array.from(base);
    const r = emptyReport();
    const same = exact(c, 'kit', Z.kit);
    if (same) { d.set(same); r.mapped.push(`all ${d.length} drum kit bytes (same family: ${c.extra.model})`); return { data: d, report: r }; }
    const { set } = io(K, d, r);
    let mapped = 0;
    for (const n of NOTES) set(`k${n}_inst`, 0);
    for (const x of (c.notes || []).filter((q) => q && typeof q.note === 'number')) {
      if (!K.has(`k${x.note}_inst`)) { r.dropped.push(`Key ${x.note} (a kit has keys ${NOTES[0]}-${NOTES.at(-1)})`); continue; }
      const want = String(x.wave || '').replace(/^rom:/, '');
      let code = instByName(want);
      if (code === null) { const i = nearestName(want, INST_ALL); if (i > 0) { code = instByName(INST_ALL[i]); r.approximated.push(`${want} → ${INST_ALL[i]}`); } }
      if (code === null) { r.dropped.push(`Key ${x.note}: ${want || 'no sound'}`); continue; }
      const k = `k${x.note}_`;
      set(`${k}inst`, code);
      if (x.level !== undefined) set(`${k}level`, x.level * 127);
      if (typeof x.pan === 'number') set(`${k}pan`, x.pan * 63);
      if (typeof x.coarse === 'number') set(`${k}key_offset`, x.coarse);
      if (typeof x.fine === 'number') set(`${k}fine_tune_offset`, x.fine);
      if (x.muteGroup !== undefined) set(`${k}mute_group`, x.muteGroup);
      if (x.filter?.cutoff < 1 || x.env) r.approximated.push('Filter and envelope: the instruments\' own');
      mapped++;
    }
    r.mapped.push(`${mapped} drum key(s): instrument, level, pan, tuning, mute group`);
    return { data: d, report: tidy(r) };
  }

  return {
    toneToCommon, toneFromCommon, kitToCommon, kitFromCommon, setName, model,
    toneCategory: (d) => CATEGORY_IDS[readParam(d, T.get('c_category'))] ?? 'none',
    setToneCategory: (d, cat) => { const n = CATEGORY_BACK[cat] ?? CATEGORY_IDS.indexOf(cat); if (n > 0) writeParam(d, T.get('c_category'), n); return d; },
  };
}
