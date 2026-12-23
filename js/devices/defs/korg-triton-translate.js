// The classic Korg TRITON design's sounds <-> the shared synth model (core/mainlib/common.js). Its PCM programs, combinations, multis
// and drum kits have the microX's structure at other offsets, so they go through the microX's translator
// (korg-microx-translate.js) on the Rack's own parameters: IFX1 stands for the microX's one insert effect, IFX2-IFX5 are
// added here. An EXB-MOSS program is read here: two oscillators, the sub oscillator and noise, Filter1, the amp EG, the
// EGs and LFOs its pages route. Everything is kept in `extra` (family "korg-triton"): a Rack restores it exactly.

import { microxTranslator } from './korg-microx-translate.js';
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { clamp, tidy, effectKind, hashBytes } from './translate-helpers.js';
import { banksFor, perModel, TRITON_RACK, pad } from './korg-triton-model.js';
import { objectsFor } from './korg-triton-objects.js';
import { commandsFor } from './korg-triton-commands.js';

const FAMILY = 'korg-triton';

/** A model's translator. */
export const translateFor = perModel((MODEL) => {
  const { bankName, kitOfWord, wordOfKit, fitRecord, kitLabel } = banksFor(MODEL);
  const { BLOCKS, ifxTaken } = objectsFor(MODEL);
  const { copyCombiIntoMulti, copyMultiIntoCombi } = commandsFor(MODEL);
  const W = MODEL.words;
  
  const T = MODEL.data;
  const ID = MODEL.id;
  const NAME = MODEL.name;
  const MOSS_BUS_IFX = 1;
  /** The microX names of IFX1's fields, as its translator asks for them. */
  const IFX_ALIAS = { 'Insert Effect': 'Insert Effect', 'On/Off': 'IFX On/Off', 'Send1(MFX1)': 'Send1(MFX1)', 'Send2(MFX2)': 'Send2(MFX2)' };
  const withAliases = (params) => [...params, ...params.filter((p) => p.group === 'IFX1' && !p.fx && !p.spare && IFX_ALIAS[p.label]).map((p) => ({ ...p, group: 'IFX Setup', label: IFX_ALIAS[p.label], fwLabel: undefined })),
    // the KARMA's tempo, in the place of the arpeggiators'
    ...params.filter((p) => MODEL.karma && p.group === 'KARMA' && p.label === 'Tempo').map((p) => ({ ...p, group: 'Arp Setup', fwLabel: undefined }))];
  const extraOf = (object, d, more = {}) => ({ family: FAMILY, model: ID, [object]: toBase64(d), match: hashBytes(d.subarray(16)), ...more });
  /** The insert effects in use, IFX1 first (one a double-size effect covers is not). */
  const activeInserts = (d) => BLOCKS.slice(0, 5).filter((b, n) => d[b.type] && d[b.type + 1] & 0x40 && !ifxTaken(d, n)).map((b) => T.EFFECT_TYPES[d[b.type]]);
  function addInserts(effects, d) {
    const out = { ...effects };
    for (const name of activeInserts(d)) {
      const kind = effectKind(name);
      const at = kind === 'reverb' && !out.reverb ? 'reverb' : kind === 'delay' && !out.delay ? 'delay' : !out.modulation ? 'modulation' : !out.chorus && out.modulation.type !== name ? 'chorus' : null;
      if (at) out[at] = { type: name, level: 1 };
    }
    return out;
  }

  /** P: { program, mossprogram, combination, multi, drumkit } parameter lists (korg-triton-objects.js). */
  function tritonTranslator(P) {
    const model = { id: ID, key: MODEL.key.toLowerCase(), name: NAME, family: MODEL.family, multisamples: T.MULTISAMPLES, drumsamples: T.DRUMSAMPLES };
    const TX = microxTranslator({ program: withAliases(P.program), combination: withAliases(P.combination), multi: withAliases(P.multi), drumkit: P.drumkit }, model);
    /** A sound of this family: its bytes as they are; else null. */
    function same(object, c, base) {
      if (c.extra?.family !== FAMILY || !c.extra[object]) return null;
      const src = fromBase64(c.extra[object]);
      // a longer record goes whole: what is cut off is then told
      const d = src.length > base.length ? src : Uint8Array.from(base);
      d.set(src);
      const fit = fitRecord(object, d, c.extra.model);
      return { data: fit.data, report: { ...emptyReport(), approximated: fit.lost, mapped: [`all ${Math.min(src.length, fit.data.length)} ${object === 'mossprogram' ? 'program' : object} bytes (same family: ${c.extra.model})`] } };
    }
    /** Without the bytes of another family, which the microX's translator would take as its own. */
    const foreign = (c) => { const { extra, ...rest } = c; return { ...rest, ...(extra && extra.family !== 'korg-microx' && extra.family !== FAMILY ? { extra } : {}) }; };

    // ------------------------------------------------------------ PCM programs
    function programToCommon(d) {
      const c = TX.programToCommon(d);
      const drums = (d[0xcc] & 3) === 2;
      if (drums) c.osc[0].wave = `korg-triton-kit:${kitOfWord(((d[0xe6] << 8) | d[0xe7]) & 0xfff)}`;
      // samples in RAM or on an EXB-PCM board: numbers only
      else c.osc.forEach((o, k) => {
        const of = (l) => readParam(d, P.program.find((p) => p.group === `OSC${k + 1}` && p.label === l));
        const wave = (side) => { const bank = of(`${side} MS Bank`); const n = of(`${side} Multisample`); return bank ? MODEL.sampleBanks?.[bank]?.ms?.[n] ?? `sample:${bankName(bank)} ${pad(n)}` : null; };
        const [high, low] = [wave('High'), wave('Low')];
        if (high) o.wave = high;
        if (low && low !== o.wave) o.velocityLayer = low; else if (low) delete o.velocityLayer;
      });
      return { ...c, effects: addInserts(c.effects, d), extra: extraOf('program', d) };
    }
    function programFromCommon(c, base) {
      const own = same('program', c, base);
      if (own) return own;
      const kit = /^korg-(?:triton|microx)-kit:(\d+)$/.exec(String(c.osc?.[0]?.wave || ''));
      const x = foreign(c);
      const kitNumber = kit ? clamp(Number(kit[1]), 0, MODEL.kits + MODEL.gmKits - 1) : 0;
      if (kit) x.osc = [{ ...c.osc[0], wave: `korg-microx-kit:${wordOfKit(kitNumber)}` }];
      const out = TX.programFromCommon(x, base);
      if (kit) out.report.approximated.push(`Drum kit ${kit[1]}: ${kitNumber === Number(kit[1]) ? 'its number kept' : `now ${kitLabel(kitNumber)}`} (the kit itself is another item)`);
      return out;
    }

    // ------------------------------------------------------------ combinations, multis, drum kits
    const sound = (object, fn) => (d) => { const c = fn(d); return { ...c, effects: addInserts(c.effects, d), extra: extraOf(object, d, { globalChannel: c.extra.globalChannel }) }; };
    const other = { combination: 'multi', multi: 'combination' };
    const soundFrom = (object, fn) => (c, base) => {
      const own = same(object, c, base);
      if (own) return own;
      if (c.extra?.family === FAMILY && c.extra[other[object]]) {
        const { data: src, lost } = fitRecord(other[object], fromBase64(c.extra[other[object]]), c.extra.model);
        const r = emptyReport();
        r.approximated.push(...lost);
        r.mapped.push(`the effects, ${MODEL.karma ? 'KARMA functions' : 'arpeggiators'} and controls, and 8 timbres / tracks (same family)`);
        if (object === 'combination') r.dropped.push(`Tracks 9-16 of the ${W.one}, its patterns and RPPR`);
        const data = object === 'multi' ? copyCombiIntoMulti(P, base, src, { keepName: false }) : copyMultiIntoCombi(P, base, src, { keepName: false });
        return { data, report: r };
      }
      return fn(foreign(c), base);
    };
    const KG = new Map(P.drumkit.filter((p) => !p.spare).map((p) => [`${p.note}|${p.column}`, p]));
    function kitToCommon(d) {
      const c = TX.kitToCommon(d);
      for (const n of c.notes) { const bank = readParam(d, KG.get(`${n.note}|High Drumsample Bank`)); const s = readParam(d, KG.get(`${n.note}|High Drumsample`)); if (bank) n.wave = MODEL.sampleBanks?.[bank]?.ds?.[s] ?? `sample:${bankName(bank)} ${pad(s)}`; }
      return { ...c, extra: extraOf('drumkit', d) };
    }

    // ------------------------------------------------------------ EXB-MOSS programs
    const MP = new Map();
    for (const p of P.mossprogram) if (!p.spare && !p.fx && p.osc === undefined && p.perf === undefined && !MP.has(`${p.group}|${p.label}`)) MP.set(`${p.group}|${p.label}`, p);
    const MO = P.mossprogram.filter((p) => p.osc !== undefined);
    const mp = (g, l) => { const p = MP.get(`${g}|${l}`); if (!p) throw new Error(`EXB-MOSS program: no parameter ${g} ${l}`); return p; };
    const oscP = (d, o, name) => { const rows = T.MOSS_OSC[readParam(d, mp('Oscillators', `Oscillator${o + 1} Type`))]?.[3] || []; const r = rows.find((x) => x[0] === name); return r ? MO.find((p) => p.osc === o && p.slot === r[1]) : null; };
    const CARRIER = ['saw', 'square', 'triangle', 'sine'];
    const MODELS = { 7: 'Organ', 8: 'E.Piano', 9: 'Brass', 10: 'Sax', 11: 'Guitar', 12: 'Strings' };
    // an AMS number: 1-4 EG 1-4, 5 Amp EG, 6-9 LFO 1-4
    const isLfo = (a) => a >= 6 && a <= 9;
    const WAVES = ['triangle', 'triangle', 'triangle', 'sine', 'saw', 'saw', 'saw-down', 'saw-down', 'square', 'sample-hold', 'random', 'triangle', 'triangle', 'saw', 'saw', 'triangle', 'saw', 'saw-down'];
    const WAVE_TO = { triangle: 0, sine: 3, saw: 4, 'saw-down': 6, square: 8, 'sample-hold': 9, random: 10, 'sample-glide': 10, trapezoid: 0, chaos: 10 };
    const FILTER = ['lpf', 'hpf', 'bpf', 'notch', 'bpf'];
    const LFO_MAX = 199;

    function mossToCommon(d) {
      const g = (a, b) => readParam(d, mp(a, b));
      const types = [g('Oscillators', 'Oscillator1 Type'), g('Oscillators', 'Oscillator2 Type')];
      const val = (o, name) => { const p = oscP(d, o, name); return p ? readParam(d, p) : null; };
      const waveOf = (o) => {
        const t = types[o];
        if (t === 0) { const [tri, sine, main] = ['Triangle Level', 'Sine Level', 'Level'].map((n) => val(o, n) ?? 0); return tri > main && tri >= sine ? 'triangle' : sine > main ? 'sine' : val(o, 'Main Wave') ? 'pulse' : 'saw'; }
        if (t === 1) return 'noise';
        if (t === 6) return CARRIER[val(o, 'Slave Wave')] ?? 'saw';
        return MODELS[t] ? `rom:${MODELS[t]}` : CARRIER[val(o, 'Carrier Wave')] ?? 'saw';
      };
      const level = (name) => g('Mixer1 (to Filter1)', name) / 99;
      const pitch = (card, n) => ({ coarse: 12 * (g(card, `${n} Octave`) - 2) + g(card, `${n} Transpose`), fine: g(card, `${n} Tune`) });
      const osc = [{ wave: waveOf(0), ...pitch('OSC1 Pitch', 'OSC1'), level: level('OSC1 Level'), ...(types[0] === 6 ? { sync: true } : {}) }];
      if (types[0] < 9) osc.push({ wave: waveOf(1), ...pitch('OSC2 Pitch', 'OSC2'), level: level('OSC2 Level'), ...(types[1] === 6 ? { sync: true } : {}) });
      if (level('SubOSC Level')) osc.push({ wave: CARRIER[g('Sub Oscillator', 'SubOSC Waveform')], ...pitch('Sub OSC Pitch', 'SubOSC'), level: level('SubOSC Level') });
      if (level('Noise Level')) osc.push({ wave: 'noise', coarse: 0, fine: 0, level: level('Noise Level') });
      const heard = osc.filter((o) => o.level > 0);
      const two = types[0] < 9 && osc[0].level + osc[1].level > 0;
      const env = (n) => { const card = n === 4 ? 'Amp EG' : `EG${n + 1}`; return { attack: g(card, 'Attack Time') / 99, decay: (g(card, 'Decay Time') + g(card, 'Slope Time')) / 198, sustain: Math.max(0, g(card, 'Sustain Level')) / 99, release: g(card, 'Release Time') / 99 }; };
      // the modulation an LFO makes through a parameter's two AMS inputs
      const byLfo = (card, pairs, max) => { const out = [0, 0]; for (const [a, i] of pairs) { const s = g(card, a); if (isLfo(s) && s < 8) out[s - 6] = g(card, i) / max; } return out; };
      const pl = byLfo('OSC1 Pitch', [['Pitch AMS1', 'AMS1 Intensity'], ['Pitch AMS2', 'AMS2 Intensity']], 99);
      const fl = byLfo('Filter1', [['AMS1', 'AMS1 Intensity to A'], ['AMS2', 'AMS2 Intensity to A']], 99);
      const lfo = (n) => ({ wave: WAVES[g(`LFO${n}`, 'Waveform')] ?? 'triangle', rate: g(`LFO${n}`, 'Frequency') / LFO_MAX, fade: g(`LFO${n}`, 'Fade') / 99 });
      const effects = {};
      for (const [n, label] of [[1, 'Master Effect 1'], [2, 'Master Effect 2']]) {
        const t = g('MFX Setup', label);
        if (!t || !g('MFX Setup', `MFX${n} On/Off`)) continue;
        const e = { type: T.EFFECT_TYPES[t], level: (g('MFX Setup', `Return${n}`) / 127) * (g('Output', `Send${n}`) / 127) };
        const kind = effectKind(e.type);
        if (e.level) effects[kind === 'reverb' && !effects.reverb ? 'reverb' : kind === 'delay' && !effects.delay ? 'delay' : effects.modulation ? 'chorus' : 'modulation'] = e;
      }
      const assign = g('Program Basic', 'Voice Assign Mode');
      return {
        model: COMMON_MODEL, kind: 'patch',
        voice: {
          mode: g('Unison', 'Unison') ? 'unison' : assign === 2 ? 'poly' : assign === 1 ? 'legato' : 'mono', unisonDetune: g('Unison', 'Unison Detune'),
          portamento: { on: !!g('Portamento', 'Porta. Enable'), time: g('Portamento', 'Porta. Time') / 99 }, bendUp: g('Common Pitch', 'JS(+X) Intensity'), bendDown: -g('Common Pitch', 'JS(-X) Intensity'),
        },
        osc: heard.length ? heard : osc.slice(0, 1),
        mix: { balance: two ? (osc[1].level - osc[0].level) / Math.max(osc[0].level, osc[1].level) : -1, ...(types.includes(4) ? { ring: 1 } : {}), ...(types.includes(5) ? { crossMod: 1 } : {}) },
        pitch: { lfo1: pl[0], lfo2: pl[1], target: 'osc1' },
        filter: {
          type: FILTER[g('Filter1', 'Filter1 Type')], slope: 12, cutoff: g('Filter1', 'Frequency to A') / 99, resonance: g('Filter1', 'Resonance to A') / 99, keyTrack: g('Filter1', 'KBDTrk Ramp High') / 99,
          envDepth: g('Filter1', 'EG Intensity to A') / 99, lfo1: fl[0], lfo2: fl[1], env: env(g('Filter1', 'Frequency Mod.EG')),
        },
        amp: { level: g('Amp1', 'Amp1 Level') / 99, pan: g('Output', 'Pan') === 0 ? 'auto' : 'off', env: env(g('Amp1', 'Level Mod. EG')) },
        lfo: [lfo(1), lfo(2)],
        effects: addInserts(effects, d),
        extra: extraOf('mossprogram', d, { oscillators: types.map((t) => T.MOSS_OSC[t]?.[0]) }),
      };
    }

    function mossFromCommon(c, base) {
      const own = same('mossprogram', c, base);
      if (own) return own;
      const d = Uint8Array.from(base);
      const r = emptyReport();
      const set = (a, b, v, what) => { if (v === undefined || v === null || Number.isNaN(v)) return; const p = mp(a, b); writeParam(d, p, clamp(v, p.min, p.max)); if (what) r.mapped.push(what); };
      const setOsc = (o, name, v) => { const p = oscP(d, o, name); if (p) writeParam(d, p, Math.round(v)); };
      const all = (c.osc || []).filter((o) => o && o.on !== false);
      if (!all.length) all.push({ wave: 'saw' });
      const noise = all.filter((o) => o.wave === 'noise');
      const tuned = all.filter((o) => o.wave !== 'noise');
      const oscs = tuned.slice(0, 2);
      if (tuned.length > 3) r.dropped.push(`${tuned.length - 3} oscillator(s) beyond OSC1, OSC2 and the sub oscillator`);
      const plain = { saw: 'saw', 'saw-down': 'saw', ramp: 'saw', 'hq-saw': 'saw', 'la-saw': 'saw', juno: 'saw', supersaw: 'saw', 'double-saw': 'saw', square: 'pulse', pulse: 'pulse', 'hq-square': 'pulse', 'la-square': 'pulse', triangle: 'triangle', 'triangle-mod': 'triangle', sine: 'sine' };
      const wave = (o, what) => { const w = plain[o.wave] ?? 'saw'; if (!['saw', 'square', 'pulse', 'triangle', 'sine'].includes(o.wave)) r.approximated.push(`${what} ${o.wave} → ${w}`); return w; };
      const pitch = (card, n, o, what) => {
        if (typeof o.coarse === 'number') { const oct = clamp(Math.round(o.coarse / 12), -2, 1); const tr = clamp(o.coarse - 12 * oct, -12, 12); set(card, `${n} Octave`, oct + 2); set(card, `${n} Transpose`, tr, `${what} tuning`); if (12 * oct + tr !== Math.round(o.coarse)) r.approximated.push(`${what} coarse ${o.coarse} → ${12 * oct + tr}`); }
        if (typeof o.fine === 'number') { set(card, `${n} Tune`, o.fine); if (Math.abs(o.fine) > 50) r.approximated.push(`${what} fine ${o.fine} → ±50`); }
      };
      const mixer = (name, v) => { for (const m of ['Mixer1 (to Filter1)', 'Mixer2 (to Filter2)']) set(m, `${name} Level`, m.startsWith('Mixer1') ? v * 99 : 0); };
      set('Oscillators', 'Oscillator1 Type', 0); set('Oscillators', 'Oscillator2 Type', 0);
      [0, 1].forEach((o) => {
        const src = oscs[o];
        mixer(`OSC${o + 1}`, src ? src.level ?? 1 : 0);
        if (!src) return;
        const w = wave(src, `OSC ${o + 1} wave`);
        setOsc(o, 'Main Wave', w === 'pulse' ? 1 : 0);
        setOsc(o, 'Level', w === 'saw' || w === 'pulse' ? 99 : 0);
        setOsc(o, 'Triangle Level', w === 'triangle' ? 99 : 0);
        setOsc(o, 'Sine Level', w === 'sine' ? 99 : 0);
        if (src.sync) r.dropped.push('Oscillator sync');
        r.mapped.push(`OSC ${o + 1} wave and level`);
        pitch(`OSC${o + 1} Pitch`, `OSC${o + 1}`, src, `OSC ${o + 1}`);
      });
      const sub = tuned[2];
      mixer('SubOSC', sub ? sub.level ?? 1 : 0);
      if (sub) { const w = wave(sub, 'OSC 3 wave'); set('Sub Oscillator', 'SubOSC Waveform', { saw: 0, pulse: 1, triangle: 2, sine: 3 }[w], 'OSC 3 as the sub oscillator'); pitch('Sub OSC Pitch', 'SubOSC', sub, 'OSC 3'); }
      mixer('Noise', noise.length ? noise[0].level ?? 1 : 0);
      if (noise.length) r.mapped.push('Noise');
      const v = c.voice || {};
      if (v.mode) { set('Program Basic', 'Voice Assign Mode', v.mode === 'mono' ? 0 : v.mode === 'legato' ? 1 : 2, 'Voice assign mode'); set('Unison', 'Unison', v.mode === 'unison' ? 1 : 0); }
      if (v.mode === 'unison' && v.unisonDetune !== undefined) set('Unison', 'Unison Detune', v.unisonDetune);
      if (v.portamento) { set('Portamento', 'Porta. Enable', v.portamento.on ? 1 : 0, 'Portamento'); set('Portamento', 'Porta. Time', (v.portamento.time ?? 0) * 99); }
      set('Common Pitch', 'JS(+X) Intensity', v.bendUp, 'Bend range up');
      if (v.bendDown !== undefined) set('Common Pitch', 'JS(-X) Intensity', -v.bendDown, 'Bend range down');
      const envInto = (card, e, what) => {
        if (!e) return;
        set(card, 'Attack Time', (e.attack ?? 0) * 99, what); set(card, 'Attack Level', 99); set(card, 'Decay Time', Math.min(99, (e.decay ?? 0) * 198)); set(card, 'Break Level', (e.sustain ?? 1) * 99);
        set(card, 'Slope Time', Math.max(0, (e.decay ?? 0) * 198 - 99)); set(card, 'Sustain Level', (e.sustain ?? 1) * 99); set(card, 'Release Time', (e.release ?? 0) * 99);
        if (card !== 'Amp EG') { set(card, 'Start Level', 0); set(card, 'Release Level', 0); }
      };
      const f = c.filter || {};
      if (f.type) { const t = { lpf: 0, hpf: 1, bpf: 2, notch: 3 }[f.type]; set('Filter1', 'Filter1 Type', t ?? 0, 'Filter type'); if (t === undefined) r.approximated.push(`Filter ${f.type} → Low Pass`); }
      if (f.slope === 24) r.approximated.push('24 dB filter → 12 dB (Filter1 alone)');
      if (f.cutoff !== undefined) set('Filter1', 'Frequency to A', f.cutoff * 99, 'Cutoff');
      if (f.resonance !== undefined) set('Filter1', 'Resonance to A', f.resonance * 99, 'Resonance');
      if (f.keyTrack !== undefined) { set('Filter1', 'KBDTrk Ramp High', f.keyTrack * 99, 'Filter key track'); set('Filter1', 'KBDTrk Ramp Low', -f.keyTrack * 99); }
      if (f.envDepth !== undefined) set('Filter1', 'EG Intensity to A', f.envDepth * 99, 'Filter EG intensity');
      if (f.env) { set('Filter1', 'Frequency Mod.EG', 0); envInto('EG1', f.env, 'Filter EG (EG1)'); }
      const a = c.amp || {};
      if (a.level !== undefined) set('Amp1', 'Amp1 Level', a.level * 99, 'Amp level');
      if (a.env) { set('Amp1', 'Level Mod. EG', 4); envInto('Amp EG', a.env, 'Amp EG'); }
      if (a.pan === 'auto') set('Output', 'Pan', 0, 'Random pan');
      (c.lfo || []).slice(0, 2).forEach((l, k) => {
        if (!l) return;
        if (l.wave) { set(`LFO${k + 1}`, 'Waveform', WAVE_TO[l.wave] ?? 0, `LFO ${k + 1} wave`); if (WAVE_TO[l.wave] === undefined) r.approximated.push(`LFO ${k + 1} ${l.wave} → Triangle 0`); }
        if (l.rate !== undefined) set(`LFO${k + 1}`, 'Frequency', l.rate * LFO_MAX, `LFO ${k + 1} frequency`);
        if (l.fade !== undefined) set(`LFO${k + 1}`, 'Fade', l.fade * 99);
      });
      const p = c.pitch || {};
      for (const [k, depth] of [[1, p.lfo1], [2, p.lfo2]]) if (depth !== undefined) for (const o of [1, 2]) { set(`OSC${o} Pitch`, `Pitch AMS${k}`, depth ? 5 + k : 0, o === 1 ? `Pitch LFO ${k}` : null); set(`OSC${o} Pitch`, `AMS${k} Intensity`, depth * 99); }
      for (const [k, depth] of [[1, f.lfo1], [2, f.lfo2]]) if (depth !== undefined) { set('Filter1', `AMS${k}`, depth ? 5 + k : 0); set('Filter1', `AMS${k} Intensity to A`, depth * 99, `Filter LFO ${k}`); }
      if (p.env && p.envDepth) r.dropped.push('Pitch EG');
      if (c.mix?.ring || c.mix?.crossMod) r.dropped.push('Ring and cross modulation');
      // the effects as in a PCM program: an insert effect, delay and reverb as the master effects
      const fx = c.effects || {};
      const kindType = { chorus: 16, flanger: 20, phaser: 23, tremolo: 32, rotary: 40, distortion: 6, eq: 7, delay: 44, reverb: 52, other: 16 };
      const pick = (e, want) => { const i = T.EFFECT_TYPES.indexOf(String(e.type || '')); if (i > 0 && i < 90) return i; const t = kindType[want] ?? kindType.other; r.approximated.push(`${e.type || want} → ${T.EFFECT_TYPES[t]} (its settings at the type's defaults)`); return t; };
      const mod = fx.modulation?.level > 0 ? fx.modulation : fx.chorus?.level > 0 ? fx.chorus : null;
      set('IFX1', 'On/Off', mod ? 1 : 0);
      if (mod) { set('IFX1', 'Insert Effect', pick(mod, effectKind(mod.type || '')), 'Insert effect'); set('BUS', 'BUS Select', MOSS_BUS_IFX); } else set('BUS', 'BUS Select', 0);
      for (const [n, e, want] of [[1, fx.delay, 'delay'], [2, fx.reverb, 'reverb']]) {
        const on = e?.level > 0;
        set('MFX Setup', `MFX${n} On/Off`, on ? 1 : 0);
        if (on) { set('MFX Setup', `Master Effect ${n}`, pick(e, want), want === 'delay' ? 'Delay (master effect 1)' : 'Reverb (master effect 2)'); set('MFX Setup', `Return${n}`, 127); }
        if (mod) set('IFX1', `Send${n}(MFX${n})`, on ? e.level * 127 : 0); else set('Output', `Send${n}`, on ? e.level * 127 : 0);
      }
      return { data: d, report: tidy(r) };
    }

    // ------------------------------------------------------------ arpeggio patterns: kept whole within the family
    /** A KARMA's user GE: kept whole (only a KARMA plays it). */
    const geToCommon = (d) => ({ model: COMMON_MODEL, kind: 'generated-effect', extra: extraOf('userge', d) });
    function geFromCommon(c, base) {
      const r = emptyReport();
      const d = Uint8Array.from(base);
      if (c.extra?.family === FAMILY && c.extra.userge) { d.set(fromBase64(c.extra.userge).subarray(0, d.length)); r.mapped.push('the whole GE'); } else r.dropped.push('a generated effect of another maker');
      return { data: d, report: r };
    }
    const patternToCommon = (d) => ({ model: COMMON_MODEL, kind: 'arp-pattern', extra: extraOf('pattern', d) });
    function patternFromCommon(c, base) {
      // the microX family's user patterns are the same 320 bytes (its OS's ancestor's format)
      const d = Uint8Array.from(base);
      const r = emptyReport();
      if ([FAMILY, 'korg-microx'].includes(c.extra?.family) && c.extra.pattern) { d.set(fromBase64(c.extra.pattern).subarray(0, d.length)); r.mapped.push('the whole pattern (the same format)'); } else r.dropped.push('an arpeggio pattern of another model (no shared pattern format)');
      return { data: d, report: r };
    }

    return {
      programToCommon, programFromCommon, mossToCommon, mossFromCommon,
      combiToCommon: sound('combination', TX.combiToCommon), combiFromCommon: soundFrom('combination', TX.combiFromCommon),
      multiToCommon: sound('multi', TX.multiToCommon), multiFromCommon: soundFrom('multi', TX.multiFromCommon),
      geToCommon, geFromCommon, kitToCommon, kitFromCommon: (c, base) => same('drumkit', c, base) || TX.kitFromCommon(foreign(c), base),
      patternToCommon, patternFromCommon,
    };
  }
  return {
    tritonTranslator,
  };
});
export const {
  tritonTranslator,
} = translateFor(TRITON_RACK);
