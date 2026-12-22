// Waldorf Protein sound <-> the shared synth model (core/mainlib/common.js).
//
// A Protein sound has four layers, each a full voice: two wavetable oscillators (the Microwave 1 tables; waves 61, 62
// and 63 of every table are triangle, square and sawtooth), Dirt noise, a filter (low-pass or high-pass, 24 or 12 dB,
// or a drive), wave / filter / amp envelopes, two LFOs and an eight-slot mod matrix; two effects in series for the
// sound. Every continuous value is a 0..1 float already (bipolar ones centred at 0.5).
//
// The shared model reads the layer that plays (Solo A-D, or the first active layer in Multi): its oscillators and
// noise, filter and envelopes, amp, LFOs, the LFO 1 to pitch / cutoff slots of its matrix, the voice mode, glide and
// bend range, and the two effects. Everything else (the other layers, the matrix, arp and sequencer, chords) stays in
// `extra` (family "waldorf-protein"): a Protein sound comes back exactly. A sound from another family goes into
// layer A, which then plays solo.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes, nearestName } from './translate-helpers.js';
import { WAVETABLE_NAMES } from './waldorf-protein-data.js';

const FAMILY = 'waldorf-protein';
const r3 = (v) => Math.round(v * 1000) / 1000;
const unit = (v) => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : null);
const TABLES = Array.from({ length: 64 }, (_, k) => (WAVETABLE_NAMES[k < 32 ? k : k + 24] || '').trim());
const BASIC = { 61: 'triangle', 62: 'square', 63: 'saw' };
const BASIC_AT = { triangle: 61, square: 62, pulse: 62, saw: 63, sine: 61, supersaw: 63, 'triangle-mod': 61 };
const LFO_WAVES = ['sine', 'triangle', 'square', 'saw-down', 'saw', 'random', 'sample-hold']; // Sine Triangle Pulse Saw "Saw Up" Random "S & H"
const LFO_FROM = { sine: 0, triangle: 1, square: 2, pulse: 2, 'saw-down': 3, saw: 4, 'saw-up': 4, random: 5, 'sample-glide': 5, 'sample-hold': 6 };
const FILTERS = [['lpf', 24], ['lpf', 12], ['hpf', 24], ['hpf', 12]];
const FX = { chorus: 1, flanger: 2, phaser: 3, tremolo: 4, drive: 5, compressor: 6, eq: 7, delay: 8, reverb: 9 };
const FX_NAMES = ['bypass', 'chorus', 'flanger', 'phaser', 'tremolo', 'drive', 'compressor', 'eq', 'delay', 'reverb'];
const SRC_LFO1 = 4;
const DST = { pitch: 3, cutoff: 9 };

/** S: the definition's sound helpers {initSound, getF, setF, indexOf}. */
export function proteinTranslator(S) {
  const f = (d, tag) => S.getF(d, S.indexOf(tag));
  const n = (d, tag, steps) => Math.max(0, Math.min(steps - 1, Math.trunc(f(d, tag) + 1e-4)));
  const put = (d, tag, v) => { const u = unit(v); if (u === null) return false; S.setF(d, S.indexOf(tag), Math.fround(u)); return true; };
  const putN = (d, tag, k) => S.setF(d, S.indexOf(tag), k);

  /** The layer that plays: Solo X, or the first active one in Multi (A when none is). */
  function playing(d) {
    const mode = n(d, 'lymd', 5);
    if (mode < 4) return mode;
    for (let L = 0; L < 4; L++) if (n(d, `act${L + 1}`, 2) === 1) return L;
    return 0;
  }

  function toCommon(d) {
    const L = playing(d) + 1;
    const g = (b) => r3(f(d, `${b}${L}`));
    const bip = (b) => r3((f(d, `${b}${L}`) - 0.5) * 2);
    const osc = [1, 2].map((k) => {
      const table = n(d, `w${k}t${L}`, 64);
      const pos = n(d, `w${k}p${L}`, 64);
      const moving = Math.abs(f(d, `w${k}e${L}`) - 0.5) > 1e-3;
      return {
        wave: BASIC[pos] && !moving ? BASIC[pos] : `rom:${TABLES[table]}`,
        coarse: n(d, `o${k}s${L}`, 49) - 24, fine: Math.round(bip(`o${k}d`) * 100), level: g(`o${k}v`), control1: r3(pos / 63),
      };
    });
    if (f(d, `nsv${L}`) > 0) osc.push({ wave: 'noise', level: g('nsv') });
    // the matrix's LFO 1 slots to pitch and cutoff
    const lfoTo = (dst) => {
      let sum = 0;
      for (let s = 1; s <= 8; s++) if (n(d, `ms${s}${L}`, 35) === SRC_LFO1 && n(d, `md${s}${L}`, 27) === dst) sum += (f(d, `ma${s}${L}`) - 0.5) * 2;
      return r3(Math.max(-1, Math.min(1, sum)));
    };
    const fty = n(d, `fty${L}`, 6);
    const [type, slope] = FILTERS[fty] || [null, null];
    const mode = n(d, `plm${L}`, 3);
    const fxOf = (k) => FX_NAMES[n(d, `fxt${k}`, 10)];
    const fx = [fxOf(1), fxOf(2)];
    const effects = {};
    const mod = fx.find((x) => ['chorus', 'flanger', 'phaser'].includes(x));
    if (mod) effects.modulation = { type: mod, level: r3(f(d, { chorus: 'chdw', flanger: 'fldw', phaser: 'phdw' }[mod])) };
    if (fx.includes('delay')) effects.delay = { type: 'stereo', time: r3(f(d, 'dldl')), feedback: r3(f(d, 'dlfb')), level: r3(f(d, 'dldw')) };
    if (fx.includes('reverb')) effects.reverb = { level: r3(f(d, 'rvdw')), decay: r3(f(d, 'rvti')) };
    const pb = n(d, `pbr${L}`, 13);
    return {
      model: COMMON_MODEL, kind: 'patch',
      voice: { mode: ['poly', 'mono', 'legato'][mode], portamento: { on: f(d, `gli${L}`) > 0, time: g('gli') }, bendUp: pb, bendDown: pb },
      osc,
      mix: { balance: r3(Math.max(-1, Math.min(1, f(d, `o2v${L}`) - f(d, `o1v${L}`)))) },
      pitch: { lfo1: lfoTo(DST.pitch) },
      filter: {
        ...(type ? { type, slope } : {}), cutoff: g('fcu'), resonance: g('fre'), keyTrack: bip('fkt'), envDepth: bip('fce'), lfo1: lfoTo(DST.cutoff),
        env: { attack: g('fea'), decay: g('fed'), sustain: g('fes'), release: g('fer') },
      },
      amp: { level: g('lav'), env: { attack: g('aea'), decay: g('aed'), sustain: g('aes'), release: g('aer') } },
      lfo: [{ wave: LFO_WAVES[n(d, `l1h${L}`, 7)], rate: g('l1p') }, { wave: LFO_WAVES[n(d, `l2h${L}`, 7)], rate: g('l2p') }],
      effects,
      velocity: { on: true, depths: { amp: g('ave') } },
      extra: { family: FAMILY, model: FAMILY, layer: 'ABCD'[L - 1], sound: toBase64(d), match: hashBytes(d) },
    };
  }

  function fromCommon(c, base) {
    const d = base && base.length === S.initSound().length ? Uint8Array.from(base) : S.initSound();
    const r = emptyReport();
    if (c.extra?.family === FAMILY && c.extra.sound) {
      const src = fromBase64(c.extra.sound);
      d.set(src.subarray(0, d.length));
      r.mapped.push('the whole sound (same family)');
      return { data: d, report: r };
    }
    const L = 1; // layer A, solo
    const M = (b, v, what) => { if (put(d, `${b}${L}`, v)) r.mapped.push(what); };
    putN(d, 'lymd', 0);
    putN(d, `act${L}`, 1);
    r.mapped.push('layer A (Solo A)');

    const oscs = (c.osc || []).filter((o) => o && o.on !== false);
    const noise = oscs.find((o) => o.wave === 'noise');
    const tonal = oscs.filter((o) => o !== noise);
    tonal.slice(0, 2).forEach((o, i) => {
      const k = i + 1;
      const w = String(o.wave || 'saw');
      if (w.startsWith('rom:')) {
        const t = nearestName(w.slice(4), TABLES);
        if (t >= 0 && TABLES[t].toLowerCase() === w.slice(4).trim().toLowerCase()) { putN(d, `w${k}t${L}`, t); r.mapped.push(`oscillator ${k} wavetable ${TABLES[t]}`); }
        else { putN(d, `w${k}t${L}`, Math.max(0, t)); putN(d, `w${k}p${L}`, 63); r.approximated.push(`oscillator ${k} ${w.slice(4)} → ${t >= 0 ? TABLES[t] : 'sawtooth'}`); }
        if (Number.isFinite(o.control1)) putN(d, `w${k}p${L}`, Math.round(Math.max(0, Math.min(1, o.control1)) * 63));
      } else {
        const pos = BASIC_AT[w];
        putN(d, `w${k}t${L}`, 0);
        putN(d, `w${k}l${L}`, 0);
        putN(d, `w${k}p${L}`, pos ?? 63);
        if (pos !== undefined && ['saw', 'square', 'triangle'].includes(w)) r.mapped.push(`oscillator ${k} ${w}`);
        else r.approximated.push(`oscillator ${k} ${w} → ${BASIC[pos ?? 63]}`);
      }
      put(d, `w${k}e${L}`, 0.5); // no wave envelope: the wave stays where it is put
      if (typeof o.coarse === 'number') {
        const s = Math.round(o.coarse);
        putN(d, `o${k}s${L}`, Math.max(0, Math.min(48, s + 24)));
        if (Math.abs(s) > 24) r.approximated.push(`oscillator ${k} transpose ${s} → ${s > 0 ? '+24' : '-24'}`);
        else r.mapped.push(`oscillator ${k} transpose`);
      } else if (o.coarse) r.dropped.push(`oscillator ${k} transpose ${o.coarse}`);
      if (Number.isFinite(o.fine)) M(`o${k}d`, 0.5 + Math.max(-100, Math.min(100, o.fine)) / 200, `oscillator ${k} fine tune`);
      if (o.sync) r.dropped.push(`oscillator ${k} sync (the Protein has none)`);
      if (o.pulseWidth != null && /square|pulse/.test(w)) r.dropped.push(`oscillator ${k} pulse width`);
    });
    const levels = tonal.slice(0, 2).map((o) => o.level);
    const bal = c.mix?.balance;
    const lv = (i) => (Number.isFinite(levels[i]) ? levels[i] : Number.isFinite(bal) ? (i === 0 ? Math.min(1, 1 - bal) : Math.min(1, 1 + bal)) : i === 0 ? 1 : 0);
    M('o1v', lv(0), 'oscillator 1 level');
    M('o2v', tonal.length > 1 ? lv(1) : 0, 'oscillator 2 level');
    if (tonal.length > 2) r.dropped.push(`${tonal.length - 2} oscillator(s) beyond two`);
    M('nsv', noise ? noise.level ?? 1 : 0, 'noise');
    if (c.mix?.crossMod || c.mix?.ring) r.dropped.push('cross modulation / ring (the Protein has none)');

    const flt = c.filter || {};
    if (flt.type) {
      const hp = flt.type === 'hpf';
      putN(d, `fty${L}`, (hp ? 2 : 0) + (flt.slope && flt.slope <= 12 ? 1 : 0));
      if (flt.type === 'lpf' || hp) r.mapped.push(`${flt.type} filter`); else r.approximated.push(`${flt.type} filter → low-pass 24 dB`);
    }
    M('fcu', flt.cutoff, 'cutoff');
    M('fre', flt.resonance, 'resonance');
    if (Number.isFinite(flt.keyTrack)) M('fkt', 0.5 + flt.keyTrack / 2, 'key tracking');
    if (Number.isFinite(flt.envDepth)) M('fce', 0.5 + flt.envDepth / 2, 'filter envelope depth');
    const fe = flt.env || {};
    M('fea', fe.attack, 'filter attack'); M('fed', fe.decay, 'filter decay'); M('fes', fe.sustain, 'filter sustain'); M('fer', fe.release, 'filter release');

    const amp = c.amp || {};
    M('lav', amp.level, 'level');
    const ae = amp.env || {};
    M('aea', ae.attack, 'amp attack'); M('aed', ae.decay, 'amp decay'); M('aes', ae.sustain, 'amp sustain'); M('aer', ae.release, 'amp release');
    if (amp.pan && amp.pan !== 'off') r.dropped.push(`pan ${amp.pan}`);
    if (Number.isFinite(c.velocity?.depths?.amp)) M('ave', Math.abs(c.velocity.depths.amp), 'velocity to volume');

    const v = c.voice || {};
    if (v.mode) {
      const m = { poly: 0, mono: 1, legato: 2, unison: 1 }[v.mode];
      if (m !== undefined) { putN(d, `plm${L}`, m); (v.mode === 'unison' ? r.approximated : r.mapped).push(v.mode === 'unison' ? 'unison → mono' : `voice mode ${v.mode}`); }
    }
    if (v.portamento) M('gli', v.portamento.on === false ? 0 : v.portamento.time ?? 0, 'glide');
    if (Number.isFinite(v.bendUp)) { putN(d, `pbr${L}`, Math.max(0, Math.min(12, Math.round(v.bendUp)))); r.mapped.push('bend range'); }
    if (Number.isFinite(v.bendDown) && Number.isFinite(v.bendUp) && v.bendDown !== v.bendUp) r.approximated.push('bend down → the same range as up');

    (c.lfo || []).slice(0, 2).forEach((l, i) => {
      if (!l) return;
      M(`l${i + 1}p`, l.rate, `LFO ${i + 1} rate`);
      if (l.wave != null) {
        const k = LFO_FROM[l.wave];
        if (k !== undefined) { putN(d, `l${i + 1}h${L}`, k); r.mapped.push(`LFO ${i + 1} ${l.wave}`); } else r.dropped.push(`LFO ${i + 1} wave ${l.wave}`);
      }
      if (l.fade) r.dropped.push(`LFO ${i + 1} fade`);
    });
    // LFO 1 to pitch / cutoff: matrix slots that are off
    const slotFor = (dst, amount, what) => {
      if (!Number.isFinite(amount) || amount === 0) return;
      for (let s = 1; s <= 8; s++) {
        if (n(d, `ms${s}${L}`, 35) !== 0) continue;
        putN(d, `ms${s}${L}`, SRC_LFO1);
        putN(d, `md${s}${L}`, dst);
        put(d, `ma${s}${L}`, 0.5 + Math.max(-1, Math.min(1, amount)) / 2);
        r.mapped.push(what);
        return;
      }
      r.dropped.push(`${what} (no free matrix slot)`);
    };
    slotFor(DST.pitch, c.pitch?.lfo1, 'LFO 1 to pitch');
    slotFor(DST.cutoff, flt.lfo1, 'LFO 1 to cutoff');
    if (c.pitch?.envDepth) r.dropped.push('pitch envelope');

    // effects: FX 1 then FX 2 (each type once)
    const e = c.effects || {};
    const want = [];
    if (e.modulation?.level) {
      const t = String(e.modulation.type || 'chorus').toLowerCase();
      const k = /flang/.test(t) ? 'flanger' : /phas/.test(t) ? 'phaser' : 'chorus';
      want.push([k, { chorus: 'chdw', flanger: 'fldw', phaser: 'phdw' }[k], e.modulation.level]);
      if (!/chor|flang|phas/.test(t)) r.approximated.push(`${t} → chorus`);
    }
    if (e.delay?.level) want.push(['delay', 'dldw', e.delay.level]);
    if (e.reverb?.level) want.push(['reverb', 'rvdw', e.reverb.level]);
    want.slice(0, 2).forEach(([k, mixTag, level], i) => {
      putN(d, `fxt${i + 1}`, FX[k]);
      put(d, mixTag, level);
      r.mapped.push(`${k} (FX ${i + 1})`);
    });
    for (const [k] of want.slice(2)) r.dropped.push(`${k} (two effects at a time)`);
    if (want.length < 2) putN(d, `fxt${want.length + 1}`, 0);
    if (want.length < 1) putN(d, 'fxt2', 0);
    if (e.delay?.level && want.slice(0, 2).some(([k]) => k === 'delay')) {
      put(d, 'dlfb', e.delay.feedback);
      if (Number.isFinite(e.delay.time)) { put(d, 'dldl', e.delay.time); put(d, 'dldr', e.delay.time); }
    }
    if (e.reverb?.level && want.slice(0, 2).some(([k]) => k === 'reverb')) put(d, 'rvti', e.reverb.decay);
    return { data: d, report: tidy(r) };
  }

  return { toCommon, fromCommon, playing };
}
