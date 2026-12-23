// Yamaha TG33 voice and multi <-> the shared synth model (core/mainlib/common.js).
//
// A voice is two or four elements (Configuration A-B or A-B-C-D): A and C play AWM waves (samples), B and D FM
// waves (two operators). Each has its own wave, note shift, level, LFO (wave, speed, delay, PM, AM), envelope (AR,
// D1R, D2R, RR and the levels IL, AL, D1L, D2L) and velocity sensitivity; the level vector mixes them, and one
// effect (reverbs and delays) follows. The TG33 has no filter.
//
// The shared model reads: the elements as oscillators (osc 1 = A, 2 = B, 3 = C, 4 = D), their waves as `rom:<name>`
// (or a synth wave the alias table names: OSC:Saw 1 is a saw; OSC:Saw 2 stays a ROM name, so it comes back), element A's envelope and LFO as the voice's, the
// level vector's first position as the balance of A and B, and the effect by kind. Going the other way, the voice's
// waves go to the elements (an FM element gets an FM wave, loading the wave's operators as the TG33 does), and the
// envelope and LFO to every element in use.
//
// A multi is 16 parts, part n on MIDI channel n: a voice (Internal or Preset, 11-88), level, detune, note shift
// and pan; the effect as a voice's. Voice numbers only mean something on a TG33, so another instrument's parts set
// the layout and leave the voices to choose.
//
// Both keep the whole data in `extra` (family "yamaha-tg33"): a TG33 sound comes back byte for byte.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { clamp, tidy, nearestName, hashBytes, ownFeature, romSynthWave, effectKind } from './translate-helpers.js';
import { AWM_WAVES, FM_WAVES, EFFECTS } from './yamaha-tg33-fw.js';
import { readVector, vectorWrites, mixAt } from './yamaha-tg33-vector-data.js';

const FAMILY = 'yamaha-tg33';
const DEV = 'yamaha-tg33';
const SECTIONS = ['elA', 'elB', 'elC', 'elD'];
const LFO_WAVES = ['saw-down', 'triangle', 'square', 'sample-hold', 'saw'];
const LFO_FROM = { 'saw-down': 0, triangle: 1, sine: 1, square: 2, 'sample-hold': 3, random: 3, 'sample-glide': 3, saw: 4, 'saw-up': 4 };
// the TG33's effects by what they are (its names do not all say: Rev Club, Doubler, Pan Ref)
const EFFECT_KIND = ['reverb', 'reverb', 'reverb', 'reverb', 'reverb', 'delay', 'delay', 'delay', 'delay', 'delay', 'reverb', 'reverb', 'reverb', 'delay+reverb', 'delay+reverb', 'distortion+reverb'];

/** The number a value's text shows ("-50cent" -50, "- 3" -3, "99" 99). */
const num = (label) => { const m = /[-+]?\s*\d+/.exec(String(label)); return m ? Number(m[0].replace(/\s/g, '')) : NaN; };
/** What the TG33 shows for a parameter, as a number. */
function shownOf(d, p) {
  const v = readParam(d, p);
  const o = p.options?.find(([x]) => x === v);
  return o ? num(o[1]) : v;
}

/** How the TG33 keeps what its relatives keep elsewhere (the SY35: yamaha-sy35-translate.js gives its own). */
const TG33 = {
  unit: 'TG33', family: FAMILY, awm: AWM_WAVES, fm: FM_WAVES,
  four: (d) => (d[0] & 1) === 1,
  unnamed: (d) => Uint8Array.from([...d.subarray(0, 0x0c), ...d.subarray(0x14)]), // a voice without its name
  steps: (d) => readVector(d, 'level').steps,
  setVector: (d, kind, steps) => { for (const [o, v] of vectorWrites(d, kind, steps, false)) d[o] = v; },
  effect: (d, get) => [get('Balance') / 127, get('Send')],
  setEffect: (level, set, get) => { if (level === null) set('Send', 0); else { set('Balance', clamp(level * 127, 0, 127)); if (get('Send') === 0) set('Send', 100); } },
};

/** VOICE, MULTI: the parameters of yamaha-tg33.js (or of a relative, with its `U`). */
export function tg33Translator(VOICE, MULTI, U = TG33) {
  const find = (list, pred, what) => { const p = list.find(pred); if (!p) throw new Error(`${U.unit}: no parameter ${what}`); return p; };
  const C = (label) => find(VOICE, (p) => p.section === 'common' && p.label === label, label);
  const E = (el, group, label) => find(VOICE, (p) => p.section === SECTIONS[el] && p.group === group && p.label === label, `${SECTIONS[el]} ${group} ${label}`);
  const M = (label, part) => find(MULTI, (p) => (part === undefined ? p.section === 'common' : p.part === part) && p.label === label, `${label} ${part ?? ''}`);

  /** Write a value the way the TG33 takes it: its own follow-ups run too (a wave loads its settings, MAX bits...). */
  const put = (d, p, v) => { writeParam(d, p, v); p.after?.(d, readParam(d, p), {}); };
  /** Write the option whose text shows the number nearest `target`. */
  function putShown(d, p, target) {
    let best = p.options[0][0];
    let err = Infinity;
    for (const [x, l] of p.options) { const e = Math.abs(num(l) - target); if (e < err) { err = e; best = x; } }
    put(d, p, best);
  }

  const four = U.four;
  const used = (d) => (four(d) ? [0, 1, 2, 3] : [0, 1]);
  const fm = (el) => (el & 1) === 1;
  const waveName = (d, el) => (fm(el) ? U.fm : U.awm)[readParam(d, E(el, 'Wave', 'Wave'))];

  // ------------------------------------------------------------ effect
  function effectOf(type, level, send) {
    if (!(level > 0) || !(send > 0)) return {};
    const name = EFFECTS[type];
    const out = {};
    for (const k of EFFECT_KIND[type].split('+')) {
      const slot = k === 'reverb' ? 'reverb' : k === 'delay' ? 'delay' : 'modulation';
      out[slot] = { type: name, level };
    }
    return out;
  }
  /** The TG33 effect for the shared model's effects: {type, level} or null; what could not be kept is reported. */
  function effectFor(fx, r) {
    const want = Object.entries(fx || {}).filter(([, e]) => e && e.level > 0 && e.type).map(([slot, e]) => ({ slot, e, kind: slot === 'reverb' || slot === 'delay' ? slot : effectKind(e.type) }));
    if (!want.length) return null;
    const exact = want.map(({ e }) => EFFECTS.findIndex((n) => n.toUpperCase() === String(e.type).toUpperCase())).find((i) => i >= 0);
    const level = Math.max(...want.map((w) => w.e.level));
    if (exact !== undefined) { r.mapped.push(`Effect ${EFFECTS[exact]}`); return { type: exact, level }; }
    const rev = want.find((w) => w.kind === 'reverb');
    const dly = want.find((w) => w.kind === 'delay');
    const dist = want.find((w) => w.kind === 'distortion');
    let type;
    if (dist) type = 15;
    else if (dly && rev) type = 13;
    else if (rev) {
      const n = String(rev.e.type).toUpperCase();
      type = /ROOM/.test(n) ? 1 : /PLATE/.test(n) ? 2 : /CLUB/.test(n) ? 3 : /GATE/.test(n) ? 12 : /EARLY|\bE\.?\s?R\b/.test(n) ? 11 : 0;
    } else if (dly) type = /PING|PONG|CROSS/.test(String(dly.e.type).toUpperCase()) ? 9 : 5;
    for (const w of want) if (![rev, dly, dist].includes(w)) r.dropped.push(`Effect ${w.e.type} (the ${U.unit}'s effects are reverbs and delays)`);
    if (type === undefined) return null;
    r.approximated.push(`Effect ${want.filter((w) => [rev, dly, dist].includes(w)).map((w) => w.e.type).join(' + ')} → ${EFFECTS[type]}`);
    return { type, level };
  }

  // ------------------------------------------------------------ voice
  function voiceToCommon(d) {
    const els = used(d);
    const osc = els.map((el) => {
      const name = waveName(d, el);
      return {
        wave: ownFeature('osc-wave', name, DEV) || `rom:${name}`,
        coarse: shownOf(d, E(el, 'Freq.', 'Shift')),
        fine: 0,
        level: shownOf(d, E(el, 'Volume', 'Level')) / 99,
      };
    });
    const eg = (el) => {
      const g = (label) => readParam(d, E(el, 'Envelope', label));
      const lv = (label) => shownOf(d, E(el, 'Envelope', label)) / 99;
      // a rate of 0 stops the envelope there: D1R 0 holds the attack level, D2R 0 the decay 1 level
      if (g('D1R') === 0) return { attack: 1 - g('AR') / 63, decay: 0, sustain: lv('AL'), release: 1 - g('RR') / 63 };
      return { attack: 1 - g('AR') / 63, decay: 1 - g('D1R') / 63, sustain: g('D2R') === 0 ? lv('D1L') : lv('D2L'), release: 1 - g('RR') / 63 };
    };
    const lfoOf = (el) => ({
      wave: LFO_WAVES[readParam(d, E(el, 'LFO', 'LFO Wave'))] || 'triangle',
      rate: readParam(d, E(el, 'LFO', 'Speed')) / 31,
      fade: shownOf(d, E(el, 'LFO', 'Delay')) / 99,
    });
    const first = U.steps(d)[0];
    const mix = mixAt(first.x, first.y);
    const vel = shownOf(d, E(0, 'Sensitivity', 'Velocity'));
    const range = readParam(d, C('Range'));
    return {
      model: COMMON_MODEL, kind: 'patch',
      voice: { mode: 'poly', bendUp: range, bendDown: range },
      osc,
      mix: { balance: Math.max(mix.A, mix.B) ? (mix.B - mix.A) / Math.max(mix.A, mix.B) : 0 },
      pitch: { lfo1: readParam(d, E(0, 'LFO', 'PM')) / 31 },
      amp: { level: Math.max(...osc.map((o) => o.level)), lfo1: readParam(d, E(0, 'LFO', 'AM')) / 15, env: eg(0) },
      lfo: [lfoOf(0)],
      effects: effectOf(readParam(d, C('Effect Type')), ...U.effect(d, (label) => readParam(d, C(label)))),
      velocity: { on: vel !== 0, depths: { amp: vel / 5 } },
      extra: { family: U.family, model: U.family, voice: toBase64(d), match: hashBytes(U.unnamed(d)) },
    };
  }

  function voiceFromCommon(c, base) {
    const d = Uint8Array.from(base);
    const r = emptyReport();
    if (c.extra?.family === U.family && c.extra.voice) {
      const src = fromBase64(c.extra.voice);
      d.set(src.subarray(0, d.length));
      r.mapped.push(`all ${Math.min(src.length, d.length)} voice bytes (same family)`);
      return { data: d, report: r };
    }
    const oscs = (c.osc || []).filter((o) => o && o.on !== false);
    if (!oscs.length) oscs.push({ wave: 'saw' });
    if (oscs.length > 4) r.dropped.push(`${oscs.length - 4} oscillator(s) beyond the ${U.unit}'s four elements`);
    const n = oscs.length > 2 ? 4 : 2;
    put(d, C('Configuration'), n === 4 ? 1 : 0);
    r.mapped.push(`Configuration ${n === 4 ? 'A-B-C-D' : 'A-B'}`);
    if (oscs.length === 3) r.approximated.push('Three oscillators → four elements (D a copy of B)');
    if (oscs.length === 1) r.approximated.push('One oscillator → elements A and B (B the same wave on FM)');
    const pick = (el) => oscs[el] || oscs[el - 2] || oscs[0];
    const a = c.amp || {};
    const els = n === 4 ? [0, 1, 2, 3] : [0, 1];
    const letter = (el) => 'ABCD'[el];

    for (const el of els) {
      const o = pick(el);
      // the wave: a ROM name, else the TG33's own synth wave (an FM element: its FM list)
      const names = fm(el) ? U.fm : U.awm;
      const w = String(o.wave || 'saw');
      let wave = -1;
      const rom = /^rom:(.*)$/.exec(w);
      if (rom) {
        wave = nearestName(rom[1], names);
        if (wave >= 0 && names[wave] !== rom[1]) r.approximated.push(`${letter(el)} wave ${rom[1]} → ${names[wave]}`);
      }
      if (wave < 0) {
        const sw = romSynthWave(w.replace(/^rom:/, ''), DEV, names, fm(el) ? 'OSC 1:Saw 1' : 'OSC:Saw 1');
        wave = sw.index;
        if (!sw.exact) r.approximated.push(`${letter(el)} wave ${w} → ${sw.name}`);
      }
      put(d, E(el, 'Wave', 'Wave'), wave); // loads the wave's LFO and operators, as the TG33 does
      r.mapped.push(`${letter(el)} wave`);
      if (typeof o.coarse === 'number') {
        putShown(d, E(el, 'Freq.', 'Shift'), clamp(o.coarse, -12, 12));
        if (Math.abs(o.coarse) > 12) r.approximated.push(`${letter(el)} ${o.coarse} semitones → ±12`);
      } else if (typeof o.coarse === 'string') r.approximated.push(`${letter(el)} range ${o.coarse} → no shift`);
      if (o.fine) r.dropped.push(`${letter(el)} fine tune (the detune vector detunes the elements)`);
      putShown(d, E(el, 'Volume', 'Level'), 99 * (a.level ?? 1) * (o.level ?? 1));

      // the envelope: USER, from the voice's amp envelope
      if (a.env) {
        const e = a.env;
        put(d, E(el, 'Envelope', 'EG Type'), 0);
        const rate = (label, t) => put(d, E(el, 'Envelope', label), clamp((1 - (t ?? 0)) * 63, 0, 63));
        const level = (label, x) => putShown(d, E(el, 'Envelope', label), 99 * x);
        rate('AR', e.attack); rate('D1R', e.decay); rate('D2R', 1); rate('RR', e.release);
        level('IL', 0); level('AL', 1); level('D1L', e.sustain ?? 1); level('D2L', e.sustain ?? 1);
      }
      // the LFO
      const l = (c.lfo || [])[0];
      if (l) {
        const wv = LFO_FROM[l.wave];
        if (l.wave && wv === undefined) r.approximated.push(`LFO ${l.wave} → Triangle`);
        put(d, E(el, 'LFO', 'LFO Wave'), wv ?? 1);
        put(d, E(el, 'LFO', 'Speed'), clamp((l.rate ?? 0.5) * 31, 0, 31));
        putShown(d, E(el, 'LFO', 'Delay'), 99 * (l.fade ?? 0));
      }
      put(d, E(el, 'LFO', 'PM'), clamp(Math.abs(c.pitch?.lfo1 || 0) * 31, 0, 31));
      if (a.lfo1) put(d, E(el, 'LFO', 'AM'), clamp(Math.abs(a.lfo1) * 15, 0, 15));
      const vel = c.velocity?.depths?.amp;
      if (typeof vel === 'number') putShown(d, E(el, 'Sensitivity', 'Velocity'), clamp(vel * 5, -5, 5));
    }
    if (a.env) r.mapped.push('Envelope (every element, USER)');
    if ((c.lfo || [])[0]) r.mapped.push('LFO (every element)');
    if (c.pitch?.lfo1) r.mapped.push('Pitch LFO depth (PM)');
    if (a.lfo1) r.mapped.push('Amplitude LFO depth (AM)');
    if (c.pitch?.lfo2 || a.lfo2) r.dropped.push('LFO 2 depths (one LFO per element)');
    if (c.pitch?.envDepth) r.dropped.push(`Pitch envelope (the ${U.unit} has none)`);

    // the mix: the level vector holds one position (A at the top, B at the bottom; the centre plays all four)
    const bal = n === 2 ? (c.mix?.balance ?? 0) : 0;
    for (const kind of ['level', 'detune']) U.setVector(d, kind, [{ x: 0, y: kind === 'level' ? clamp(-bal * 31, -31, 31) : 0, time: 0 }]);
    r.mapped.push(n === 2 ? 'Balance (the level vector\'s position)' : 'Vector at the centre (all four elements)');

    // voice
    const v = c.voice || {};
    if (v.bendUp !== undefined || v.bendDown !== undefined) {
      put(d, C('Range'), clamp(Math.max(v.bendUp ?? 0, v.bendDown ?? 0), 0, 12));
      r.mapped.push('Pitch bend range');
      if ((v.bendUp ?? 0) !== (v.bendDown ?? 0)) r.approximated.push('Bend up/down → one pitch bend range');
    }
    if (v.mode && v.mode !== 'poly') r.dropped.push(`Voice mode ${v.mode} (the ${U.unit} plays polyphonic)`);
    if (v.portamento?.on) r.dropped.push(`Portamento (the ${U.unit} has none)`);
    if (v.octave) r.dropped.push('Octave shift');
    const f = c.filter;
    if (f && (f.cutoff !== undefined && f.cutoff < 0.98 || (f.resonance ?? 0) > 0.05 || f.envDepth)) r.dropped.push(`Filter (the ${U.unit} has none)`);
    if (c.mix?.ring) r.dropped.push('Ring modulator');
    if (c.mix?.crossMod) r.dropped.push('Cross modulation');
    if (oscs.some((o) => o.sync)) r.dropped.push('Oscillator sync');

    // effect
    const fx = effectFor(c.effects, r);
    if (fx) {
      put(d, C('Effect Type'), fx.type);
      U.setEffect(fx.level, (label, v) => put(d, C(label), v), (label) => readParam(d, C(label)));
    } else U.setEffect(null, (label, v) => put(d, C(label), v));
    if (c.tone && (c.tone.bass || c.tone.treble)) r.dropped.push('Tone (bass/treble)');
    if (c.controller?.depths && Object.keys(c.controller.depths).length) r.dropped.push('Controller depths');
    return { data: d, report: tidy(r) };
  }

  // ------------------------------------------------------------ multi
  function multiToCommon(d) {
    const parts = Array.from({ length: 16 }, (_, n) => {
      const pan = readParam(d, M('Pan', n));
      return {
        on: readParam(d, M('On', n)) === 1, channel: n,
        program: readParam(d, M('Voice', n)), bank: readParam(d, M('Bank', n)) ? 'preset' : 'internal',
        level: shownOf(d, M('Level', n)) / 99,
        transpose: shownOf(d, M('Note Shift', n)),
        fine: shownOf(d, M('Detune', n)),
        ...(pan < 5 ? { pan: (pan - 2) / 2 } : {}),
      };
    });
    return {
      model: COMMON_MODEL, kind: 'performance', keyMode: 'multi', parts,
      effects: effectOf(readParam(d, M('Effect Type')), readParam(d, M('Balance')) / 127, readParam(d, M('Send G1'))),
      extra: { family: FAMILY, model: 'yamaha-tg33', multi: toBase64(d), match: hashBytes(Uint8Array.from([...d.subarray(0, 0x0d), ...d.subarray(0x15)])) },
    };
  }

  function multiFromCommon(c, base) {
    const d = Uint8Array.from(base);
    const r = emptyReport();
    if (c.extra?.family === FAMILY && c.extra.multi) {
      const src = fromBase64(c.extra.multi);
      d.set(src.subarray(0, d.length));
      r.mapped.push(`all ${Math.min(src.length, d.length)} multi bytes (same family)`);
      return { data: d, report: r };
    }
    // part n plays MIDI channel n: each part goes to its channel's part, else to the first free one
    const parts = (c.parts || []).filter((p) => p && p.on !== false);
    const at = new Array(16).fill(null);
    let moved = 0;
    for (const p of parts) {
      let n = Number.isInteger(p.channel) && p.channel >= 0 && p.channel < 16 && !at[p.channel] ? p.channel : at.indexOf(null);
      if (n < 0) { r.dropped.push(`Parts beyond the TG33's 16`); break; }
      if (n !== p.channel && Number.isInteger(p.channel)) moved++;
      at[n] = p;
    }
    if (moved) r.approximated.push(`${moved} part(s) on another channel (each TG33 part plays its own channel)`);
    at.forEach((p, n) => {
      put(d, M('On', n), p ? 1 : 0);
      if (!p) return;
      if (p.level !== undefined) putShown(d, M('Level', n), 99 * p.level);
      if (typeof p.transpose === 'number') putShown(d, M('Note Shift', n), clamp(p.transpose, -24, 24));
      if (typeof p.fine === 'number') putShown(d, M('Detune', n), clamp(p.fine, -50, 50));
      if (typeof p.pan === 'number') put(d, M('Pan', n), clamp(2 + p.pan * 2, 0, 4));
    });
    if (parts.length) {
      r.mapped.push('Parts: on, level, note shift, detune, pan');
      r.approximated.push('Part voices left to choose (another instrument\'s program numbers do not apply to the TG33)');
    }
    if (parts.some((p) => p.low !== undefined && p.low > 0 || p.high !== undefined && p.high < 127)) r.dropped.push('Key ranges (TG33 parts play the whole keyboard)');
    const fx = effectFor(c.effects, r);
    if (fx) { put(d, M('Effect Type'), fx.type); put(d, M('Balance'), clamp(fx.level * 127, 0, 127)); }
    if (c.tempo) r.dropped.push('Tempo and arpeggio');
    return { data: d, report: tidy(r) };
  }

  return { voiceToCommon, voiceFromCommon, multiToCommon, multiFromCommon, effectOf, effectFor };
}
