// INTEGRA-7 sounds <-> the shared synth model (js/core/mainlib/common.js). Within the family the whole object travels in extra.data, so
// INTEGRA-7 -> INTEGRA-7 is exact, and a SuperNATURAL synth tone and a JD-XA digital synth tone are the same bytes. Other instruments
// get the semantic sections: a PCM synth tone as up to four oscillators with the filter, amplifier and LFOs of its first partial that
// is on, a SuperNATURAL acoustic tone as its one instrument, the two drum kits as their notes, a studio set as a performance of 16 parts.

import { COMMON_MODEL, unit, fromUnit, bipolar, fromBipolar, emptyReport } from '../../core/mainlib/common.js';
import { clamp, tidy, nearestName, ownFeature, romSynthWave, ownSynthWaves, placeFeatureReported } from './translate-helpers.js';
import { text, io, exact, extra as extraOf, setVoice, snSynthTranslator } from './roland-sn-translate.js';
import { WAVES, DRUMS, INSTRUMENTS as OWN } from './roland-integra7-fw.js';
import { SRX_WAVES } from './roland-srx-waves.js';

const DEV = 'roland-integra7', JV = 'roland-jv2080'; // the internal PCM waves keep the JV's names: the alias table lists those
const FILTERS = ['off', 'lpf', 'bpf', 'hpf', 'peak', 'lpf', 'lpf']; // OFF LPF BPF HPF PKG LPF2 LPF3
const LFO_ID = { SIN: 'sine', TRI: 'triangle', 'SAW-UP': 'saw', 'SAW-DW': 'saw-down', SQR: 'square', RND: 'random', TRP: 'trapezoid', 'S&H': 'sample-hold', CHS: 'chaos' };
const isKit = (bank) => [86, 88, 92, 96, 120].includes(bank >> 7);
const s63 = (v) => bipolar(v, 0, 63);

/**
 * The rest of the settings are for a unit of the same family (the Aerophone AE-10) that has other waves, fewer parts or not every kind of
 * tone (a kind that BUILT lacks has no translator): dev, model: its ID and name; waves, instruments: its lists; expansions: {number: wave
 * names}; toneOf(g, d): {program, rhythm} of a part; setKit(g, d): gives a part a drum kit and tells which;
 * own: the wave group picker's value of the unit's own waves; synthWaves: [[number, label, shared wave]] where the waves have no names of their own; inExpansion:
 * what to report for a wave of an expansion, null: nothing.
 */
export function integraTranslator(BUILT, {
  PART, INST_AT, INST, modifyFirst, KEYS, SN_KEYS, dev = DEV, model = 'INTEGRA-7', waves = WAVES.pcm, instruments: INSTRUMENTS = OWN, expansions = SRX_WAVES,
  toneOf = (g, d) => { const bank = g.get(d, 'Tone Bank Select MSB'); return { program: { bank, number: g.get(d, 'Tone Program Number') }, rhythm: isKit(bank) }; },
  setKit = (g, d) => { g.set(d, 'Tone Bank Select MSB', 88 * 128 + 64); g.set(d, 'Tone Program Number', 0); return 'the first preset SN drum kit'; },
  own = 1, synthWaves = null, inExpansion = (rom, id) => `Wave ${rom} is in the SRX${String(id).padStart(2, '0')} expansion (it must be loaded)`,
}) {
  const extra = (kind, d) => extraOf(`${dev}-${kind}`, model, d);
  const same = (c, kind, base, what) => exact(c, `${dev}-${kind}`, base, what);

  // ---------------------------------------------------------------- SuperNATURAL synth tone
  const SN = BUILT.synth && snSynthTranslator(BUILT.synth, { dev: DEV, model: 'INTEGRA-7', families: [`${DEV}-synth`, 'roland-jdxa-digital'], what: 'SuperNATURAL synth tone', tag: 'integra7', waves: WAVES.synth });

  // ---------------------------------------------------------------- PCM waves
  /** The shared name of a wave: a synth wave's own, else rom:<name>. pre: '' or 'WMTn '. */
  function waveOf(g, d, pre) {
    const group = g.get(d, `${pre}Wave Group Type`), n = g.get(d, `${pre}Wave Number L (Mono)`);
    const plain = group === own && synthWaves?.find((x) => x[0] === n)?.[2];
    if (plain) return plain;
    const name = group === own ? waves[n - 1] : expansions[group - 16384]?.[n - 1];
    return name ? (group === own && ownFeature('osc-wave', name, JV)) || `rom:${name}` : null;
  }
  function setWave(g, d, pre, wave, r, choices, what) {
    const w = String(wave ?? 'saw'), rom = /^rom:(.*)$/.exec(w)?.[1];
    let group = own, n = 0;
    if (rom) {
      n = waves.indexOf(rom) + 1;
      if (!n) for (const [id, names] of Object.entries(expansions)) { const i = names.indexOf(rom); if (i >= 0) { group = 16384 + Number(id); n = i + 1; const note = inExpansion(rom, id); if (note) r.approximated.push(note); break; } }
      if (!n) { const i = nearestName(rom, waves); if (i >= 0) { n = i + 1; r.approximated.push(`Wave ${rom} → ${waves[i]}`); } }
    }
    if (!n && synthWaves) n = placeFeatureReported(r, choices, what, 'osc-wave', w, synthWaves.map(([value, label, id]) => ({ value, label, id })), 'saw', { param: g.p(`${pre}Wave Number L (Mono)`).key });
    if (!n) {
      const x = romSynthWave(w, JV, waves, 'JP-8 Saw A');
      n = x.index + 1;
      if (!x.exact) placeFeatureReported(r, choices, what, 'osc-wave', w, ownSynthWaves(JV, waves).map(([i, label, id]) => ({ value: i + 1, label, id })), 'saw', { param: g.p(`${pre}Wave Number L (Mono)`).key });
    }
    g.set(d, `${pre}Wave Group Type`, group); g.set(d, `${pre}Wave Number L (Mono)`, n); g.set(d, `${pre}Wave Number R`, 0);
  }
  const env4 = (g, d, pre) => ({
    attack: unit(g.get(d, `${pre} Env Time 1`)), decay: Math.min(1, unit(g.get(d, `${pre} Env Time 2`)) + unit(g.get(d, `${pre} Env Time 3`))),
    sustain: unit(g.get(d, `${pre} Env Level 3`)), release: unit(g.get(d, `${pre} Env Time 4`)),
  });
  function setEnv4(g, d, pre, e) {
    if (!e) return;
    [e.attack ?? 0, e.decay ?? 0, 0, e.release ?? 0].forEach((v, i) => g.set(d, `${pre} Env Time ${i + 1}`, fromUnit(v)));
    [0, 1, e.sustain ?? 1, e.sustain ?? 1, 0].forEach((v, i) => g.set(d, `${pre} Env Level ${i}`, fromUnit(v))); // the amplifier has levels 1 to 3 only
  }

  // ---------------------------------------------------------------- PCM synth tone
  const PC = io(BUILT.pcm, 'common'), PM = io(BUILT.pcm, 'pmt'), PT = [0, 1, 2, 3].map((n) => io(BUILT.pcm, `t${n}`));
  const lfoIds = () => PT[0].options('LFO1 Waveform').map(([value, label]) => ({ value, label, id: LFO_ID[label] })).filter((x) => x.id);
  const filterIds = () => PT[0].options('TVF Filter Type').map(([value, label]) => ({ value, label, id: FILTERS[value] }));
  function pcmToCommon(d) {
    const on = [0, 1, 2, 3].filter((n) => PM.get(d, `PMT${n + 1} Partial Switch`));
    const g = PT[on[0] ?? 0], type = FILTERS[g.get(d, 'TVF Filter Type')];
    return {
      model: COMMON_MODEL, kind: 'patch', name: text(d, 12),
      voice: {
        mode: PC.get(d, 'Mono/Poly') ? 'poly' : PC.get(d, 'Legato Switch') ? 'legato' : 'mono', legato: !!PC.get(d, 'Legato Switch'), portamento: { on: !!PC.get(d, 'Portamento Switch'), time: unit(PC.get(d, 'Portamento Time')) },
        bendUp: PC.get(d, 'Pitch Bend Range Up'), bendDown: PC.get(d, 'Pitch Bend Range Down'), octave: PC.get(d, 'Octave Shift'),
      },
      osc: on.map((n) => ({ wave: waveOf(PT[n], d, '') ?? 'saw', coarse: PT[n].get(d, 'Partial Coarse Tune'), fine: PT[n].get(d, 'Partial Fine Tune'), level: unit(PT[n].get(d, 'Partial Level')), pan: bipolar(PT[n].get(d, 'Partial Pan'), 64, 63) })),
      pitch: { lfo1: s63(g.get(d, 'LFO1 Pitch Depth')), lfo2: s63(g.get(d, 'LFO2 Pitch Depth')), envDepth: g.get(d, 'Pitch Env Depth') / 12, env: { attack: unit(g.get(d, 'Pitch Env Time 1')), decay: Math.min(1, unit(g.get(d, 'Pitch Env Time 2')) + unit(g.get(d, 'Pitch Env Time 3'))) } },
      filter: {
        type, cutoff: type === 'off' ? 1 : unit(g.get(d, 'TVF Cutoff Frequency')), resonance: unit(g.get(d, 'TVF Resonance')), keyTrack: g.get(d, 'TVF Cutoff Keyfollow') / 10, envDepth: s63(g.get(d, 'TVF Env Depth')),
        lfo1: s63(g.get(d, 'LFO1 TVF Depth')), lfo2: s63(g.get(d, 'LFO2 TVF Depth')), env: env4(g, d, 'TVF'),
      },
      amp: { level: unit(PC.get(d, 'PCM Tone Level')), lfo1: s63(g.get(d, 'LFO1 TVA Depth')), lfo2: s63(g.get(d, 'LFO2 TVA Depth')), env: env4(g, d, 'TVA') },
      lfo: [1, 2].map((k) => ({ wave: lfoIds().find((f) => f.value === g.get(d, `LFO${k} Waveform`))?.id ?? 'triangle', rate: Math.min(1, unit(g.get(d, `LFO${k} Rate`))), fade: unit(g.get(d, `LFO${k} Fade Time`)) })),
      extra: extra('pcm', d),
    };
  }
  function pcmFromCommon(c, base) {
    const all = same(c, 'pcm', base, 'PCM synth tone');
    if (all) return all;
    const d = Uint8Array.from(base), r = emptyReport(), choices = [], v = c.voice ?? {};
    if (v.mode) { PC.set(d, 'Mono/Poly', ['mono', 'legato'].includes(v.mode) ? 0 : 1); PC.set(d, 'Legato Switch', v.mode === 'legato' || v.legato ? 1 : 0); r.mapped.push('voice mode'); if (v.mode === 'unison') r.approximated.push('Unison → POLY'); }
    setVoice(PC, d, v);
    if (v.octave !== undefined) PC.set(d, 'Octave Shift', v.octave);
    let oscs = (c.osc ?? []).filter((o) => o && o.on !== false);
    if (oscs.length > 4) r.dropped.push(`${oscs.length - 4} oscillators beyond the four partials`);
    if (!oscs.length) oscs = [{ wave: 'saw' }];
    const { filter: f, amp: a, pitch: p } = c;
    PT.forEach((g, n) => {
      const o = oscs[n];
      PM.set(d, `PMT${n + 1} Partial Switch`, o ? 1 : 0);
      if (!o) return;
      setWave(g, d, '', o.wave, r, choices, `Osc ${n + 1} wave`);
      if (typeof o.coarse === 'number') g.set(d, 'Partial Coarse Tune', o.coarse);
      g.set(d, 'Partial Fine Tune', o.fine ?? 0); g.set(d, 'Partial Level', fromUnit(o.level ?? 1));
      if (typeof o.pan === 'number') g.set(d, 'Partial Pan', fromBipolar(o.pan, 64, 63));
      if (f) {
        g.set(d, 'TVF Filter Type', placeFeatureReported(r, choices, 'Filter type', 'filter-type', f.type ?? 'lpf', filterIds(), 'lpf', { param: g.p('TVF Filter Type').key }));
        g.set(d, 'TVF Cutoff Frequency', fromUnit(f.cutoff ?? 1)); g.set(d, 'TVF Resonance', fromUnit(f.resonance)); g.set(d, 'TVF Cutoff Keyfollow', Math.round((f.keyTrack ?? 0) * 10)); g.set(d, 'TVF Env Depth', Math.round((f.envDepth ?? 0) * 63)); setEnv4(g, d, 'TVF', f.env);
      }
      if (a) setEnv4(g, d, 'TVA', a.env);
      for (const k of [1, 2]) {
        const l = c.lfo?.[k - 1];
        g.set(d, `LFO${k} Pitch Depth`, Math.round((p?.[`lfo${k}`] ?? 0) * 63)); g.set(d, `LFO${k} TVF Depth`, Math.round((f?.[`lfo${k}`] ?? 0) * 63)); g.set(d, `LFO${k} TVA Depth`, Math.round((a?.[`lfo${k}`] ?? 0) * 63));
        if (!l) continue;
        if (l.wave !== undefined) g.set(d, `LFO${k} Waveform`, placeFeatureReported(r, choices, `LFO ${k} wave`, 'lfo-wave', l.wave, lfoIds(), 'triangle', { param: g.p(`LFO${k} Waveform`).key }));
        g.set(d, `LFO${k} Rate`, fromUnit(l.rate)); g.set(d, `LFO${k} Fade Time`, fromUnit(l.fade));
      }
      if (p?.envDepth) { g.set(d, 'Pitch Env Depth', Math.round(p.envDepth * 12)); [0, 63, 0, 0, 0].forEach((x, i) => g.set(d, `Pitch Env Level ${i}`, x)); [p.env?.attack ?? 0, p.env?.decay ?? 0, 0, 0].forEach((x, i) => g.set(d, `Pitch Env Time ${i + 1}`, fromUnit(x))); }
    });
    r.mapped.push('oscillators');
    if (f) r.mapped.push('filter');
    if (a) { PC.set(d, 'PCM Tone Level', fromUnit(a.level ?? 1)); r.mapped.push('amplifier'); }
    if (c.mix?.ring) r.dropped.push('ring modulation (set a structure on the Partial mix page)');
    if (c.effects) r.dropped.push('effects (set the tone\'s MFX on its page)');
    return { data: d, report: tidy(r), ...(choices.length ? { choices } : {}) };
  }

  // ---------------------------------------------------------------- SuperNATURAL acoustic tone
  const SA = io(BUILT.acoustic, 'common');
  function acousticToCommon(d) {
    return {
      model: COMMON_MODEL, kind: 'patch', name: text(d, 16), voice: { mode: SA.get(d, 'Mono/Poly') ? 'poly' : 'mono', octave: SA.get(d, 'Octave Shift') },
      osc: [{ wave: `rom:${INST.get(SA.get(d, 'Inst Variation'))?.[2] ?? 'Concert Grand'}`, coarse: 0, fine: 0, level: 1 }], amp: { level: unit(SA.get(d, 'Tone Level')) }, extra: extra('acoustic', d),
    };
  }
  function acousticFromCommon(c, base) {
    const all = same(c, 'acoustic', base, 'SuperNATURAL acoustic tone');
    if (all) return all;
    const d = Uint8Array.from(base), r = emptyReport(), v = c.voice ?? {};
    const wave = String(c.osc?.[0]?.wave ?? ''), wanted = /^rom:(.*)$/.exec(wave)?.[1] ?? '';
    let i = wanted ? nearestName(wanted, INSTRUMENTS.map((x) => x[2])) : -1;
    if (i < 0 && c.name) i = nearestName(c.name, INSTRUMENTS.map((x) => x[2])); // "Warm Strings"
    if (i >= 0) {
      const x = INSTRUMENTS[i];
      d.set([x[0], x[1], ...modifyFirst(x)], INST_AT);
      if (x[2] === wanted) r.mapped.push('instrument'); else r.approximated.push(`${wanted || c.name} → instrument ${x[2]}`);
    } else r.dropped.push(`the oscillators (a SuperNATURAL acoustic tone plays one instrument: choose it on the page)`);
    if (v.mode) { SA.set(d, 'Mono/Poly', ['mono', 'legato'].includes(v.mode) ? 0 : 1); r.mapped.push('voice mode'); }
    if (v.octave !== undefined) SA.set(d, 'Octave Shift', v.octave);
    if (c.amp?.level !== undefined) { SA.set(d, 'Tone Level', fromUnit(c.amp.level)); r.mapped.push('level'); }
    if (c.filter) r.dropped.push('filter (this kind of tone has offsets only)');
    if (c.effects) r.dropped.push('effects (set the tone\'s MFX on its page)');
    return { data: d, report: tidy(r) };
  }

  // ---------------------------------------------------------------- SuperNATURAL drum kit
  const SD = Object.fromEntries((BUILT.drums ? SN_KEYS : []).map((k) => [k, io({ params: BUILT.drums.params.filter((p) => p.key.startsWith(`n${k}_`)) }, 'notes')]));
  function drumsToCommon(d) {
    const out = SN_KEYS.filter((k) => SD[k].get(d, 'Inst Number')).map((k) => ({
      note: k, wave: `rom:${DRUMS[SD[k].get(d, 'Inst Number') - 1] ?? ''}`, level: unit(SD[k].get(d, 'Level')), pan: bipolar(SD[k].get(d, 'Pan'), 64, 63),
    }));
    return { model: COMMON_MODEL, kind: 'rhythm', name: text(d, 16), notes: out, extra: extra('drums', d) };
  }
  /** The notes of a rhythm sound laid on this kit; what(note, set): the kit's own part. */
  function kitNotes(c, r, from, to, what) {
    let n = 0;
    for (const x of (c.notes ?? []).filter((y) => typeof y?.note === 'number')) { if (x.note < from || x.note > to) r.dropped.push(`note ${x.note} (the kit has ${from} to ${to})`); else { what(x); n++; } }
    r.mapped.push(`${n} drum notes: sound, level, pan`);
  }
  function drumsFromCommon(c, base) {
    const all = same(c, 'drums', base, 'SuperNATURAL drum kit');
    if (all) return all;
    const d = Uint8Array.from(base), r = emptyReport();
    kitNotes(c, r, SN_KEYS[0], SN_KEYS.at(-1), (x) => {
      const g = SD[x.note], wanted = String(x.wave ?? '').replace(/^rom:/, ''), i = nearestName(wanted, DRUMS);
      if (i >= 0) { g.set(d, 'Inst Number', i + 1); if (DRUMS[i] !== wanted) r.approximated.push(`${wanted} → ${DRUMS[i]}`); } else r.approximated.push(`note ${x.note}: ${wanted || 'its sound'} is not here, the instrument stays`);
      if (x.level !== undefined) g.set(d, 'Level', fromUnit(x.level));
      if (typeof x.pan === 'number') g.set(d, 'Pan', fromBipolar(x.pan, 64, 63));
    });
    return { data: d, report: tidy(r) };
  }

  // ---------------------------------------------------------------- PCM drum kit
  const PK = Object.fromEntries(KEYS.map((k) => [k, io({ params: BUILT.pcmkit.params.filter((p) => p.section === `k${k}`) }, `k${k}`)]));
  function pcmkitToCommon(d) {
    const out = KEYS.filter((k) => PK[k].get(d, 'WMT1 Wave Switch') && PK[k].get(d, 'WMT1 Wave Number L (Mono)')).map((k) => {
      const g = PK[k], type = FILTERS[g.get(d, 'TVF Filter Type')];
      return {
        note: k, wave: waveOf(g, d, 'WMT1 ') ?? 'saw', coarse: g.get(d, 'Partial Coarse Tune') - 60 + g.get(d, 'WMT1 Wave Coarse Tune'), fine: g.get(d, 'Partial Fine Tune'), level: unit(g.get(d, 'Partial Level')), pan: bipolar(g.get(d, 'Partial Pan'), 64, 63),
        muteGroup: g.get(d, 'Mute Group'), sustain: !!g.get(d, 'Partial Env Mode'), filter: { type, cutoff: type === 'off' ? 1 : unit(g.get(d, 'TVF Cutoff Frequency')), resonance: unit(g.get(d, 'TVF Resonance')) }, env: env4(g, d, 'TVA'),
      };
    });
    return { model: COMMON_MODEL, kind: 'rhythm', name: text(d, 12), notes: out, extra: extra('pcmkit', d) };
  }
  function pcmkitFromCommon(c, base) {
    const all = same(c, 'pcmkit', base, 'PCM drum kit');
    if (all) return all;
    const d = Uint8Array.from(base), r = emptyReport(), choices = [];
    for (const k of KEYS) for (const w of [1, 2, 3, 4]) PK[k].set(d, `WMT${w} Wave Switch`, 0);
    kitNotes(c, r, KEYS[0], KEYS.at(-1), (x) => {
      const g = PK[x.note];
      g.set(d, 'WMT1 Wave Switch', 1); setWave(g, d, 'WMT1 ', x.wave, r, choices, `Note ${x.note} wave`);
      g.set(d, 'Partial Coarse Tune', clamp(60 + (typeof x.coarse === 'number' ? x.coarse : 0), 0, 127)); g.set(d, 'WMT1 Wave Coarse Tune', 0); g.set(d, 'Partial Fine Tune', x.fine ?? 0);
      if (x.level !== undefined) g.set(d, 'Partial Level', fromUnit(x.level));
      if (typeof x.pan === 'number') g.set(d, 'Partial Pan', fromBipolar(x.pan, 64, 63));
      if (x.muteGroup !== undefined) g.set(d, 'Mute Group', x.muteGroup);
      if (x.sustain !== undefined) g.set(d, 'Partial Env Mode', x.sustain ? 1 : 0);
      if (x.filter) { g.set(d, 'TVF Filter Type', Math.max(0, FILTERS.indexOf(x.filter.type ?? 'lpf'))); g.set(d, 'TVF Cutoff Frequency', fromUnit(x.filter.cutoff ?? 1)); g.set(d, 'TVF Resonance', fromUnit(x.filter.resonance)); }
      if (x.env) setEnv4(g, d, 'TVA', x.env); else if (x.decay !== undefined) g.set(d, 'TVA Env Time 3', fromUnit(x.decay));
    });
    return { data: d, report: tidy(r), ...(choices.length ? { choices } : {}) };
  }

  // ---------------------------------------------------------------- studio set
  const SP = PART.map((_p, n) => io(BUILT.studio, `p${n}`)), SC = io(BUILT.studio, 'common');
  function studioToCommon(d) {
    const part = (g) => ({
      on: !!g.get(d, 'Part Switch') && !g.get(d, 'Mute Switch'), channel: g.get(d, 'Receive Channel'), ...toneOf(g, d),
      level: unit(g.get(d, 'Part Level')), pan: bipolar(g.get(d, 'Part Pan'), 64, 63), transpose: g.get(d, 'Part Coarse Tune') + 12 * g.get(d, 'Part Octave Shift'), fine: g.get(d, 'Part Fine Tune'),
      low: g.get(d, 'Keyboard Range Lower'), high: g.get(d, 'Keyboard Range Upper'), velLow: g.get(d, 'Velocity Range Lower'), velHigh: g.get(d, 'Velocity Range Upper'),
    });
    return { model: COMMON_MODEL, kind: 'performance', name: text(d, 16), keyMode: 'multi', tempo: SC.get(d, 'Studio Set Tempo'), parts: SP.map(part), extra: extra('studio', d) };
  }
  function studioFromCommon(c, base) {
    const all = same(c, 'studio', base, 'studio set');
    if (all) return all;
    const d = Uint8Array.from(base), r = emptyReport(), parts = (c.parts ?? []).filter(Boolean);
    if (c.tempo) SC.set(d, 'Studio Set Tempo', Math.round(c.tempo));
    SP.forEach((g, n) => {
      const p = parts[n];
      if (!p) { if (parts.length) g.set(d, 'Part Switch', 0); return; }
      const put = (key, l, f = (x) => x) => { if (typeof p[key] === 'number') g.set(d, l, f(p[key])); };
      if (p.on !== undefined) g.set(d, 'Part Switch', p.on ? 1 : 0);
      put('channel', 'Receive Channel', (x) => x & 15); put('level', 'Part Level', fromUnit); put('pan', 'Part Pan', (x) => fromBipolar(x, 64, 63)); put('transpose', 'Part Coarse Tune'); put('fine', 'Part Fine Tune');
      put('low', 'Keyboard Range Lower'); put('high', 'Keyboard Range Upper'); put('velLow', 'Velocity Range Lower', (x) => Math.max(1, x)); put('velHigh', 'Velocity Range Upper');
      if (p.rhythm && !toneOf(g, d).rhythm) r.approximated.push(`part ${n + 1} plays ${setKit(g, d)}`);
      r.mapped.push(`part ${n + 1}`);
    });
    if (parts.length) r.approximated.push('the sounds of the parts are left to choose (another instrument\'s program numbers do not apply)');
    if (parts.length > SP.length) r.dropped.push(`${parts.length - SP.length} parts beyond the ${SP.length}`);
    return { data: d, report: tidy(r) };
  }

  return {
    synthToCommon: SN?.toCommon, synthFromCommon: SN?.fromCommon, pcmToCommon, pcmFromCommon, acousticToCommon, acousticFromCommon, drumsToCommon, drumsFromCommon, pcmkitToCommon, pcmkitFromCommon, studioToCommon, studioFromCommon,
  };
}
