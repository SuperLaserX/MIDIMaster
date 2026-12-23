// Boss DS-330 and Roland SC-33, Single mode: Head Library translators (intdocs/HEAD_LIBRARY.md). A tone (a ROM tone, an optional LOW or
// SUB tone, FAT, reverb, chorus and offsets to the tone's own filter and envelope) as a patch; the drum set's level and
// effects as effects. The filter, resonance and envelope values are offsets of -50..+50: 0.5 is the tone's own.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, tidy, hashBytes, nearestName, placeFeature } from './translate-helpers.js';

const num = (v) => typeof v === 'number' && !Number.isNaN(v);
const REL = (v) => (v - 14) / 100; // 0Eh-72h -> 0..1
const toRel = (u) => clamp(14 + u * 100, 14, 114);
// its tones that are plain synth waves, by the shared model's names
const WAVES = [['saw', 'Saw Wave'], ['square', 'Square Wave'], ['sine', 'Sine Wave']];
const ENV = [['attack', 33], ['decay', 34], ['release', 35]];

export function drSynthTranslators({ id: ID, name: NAME, D, toneDefault, toneName, variationName }) {
  // every tone the module has: [program, variation, name]
  const ALL = D.TONES.flatMap((_, pc) => D.VARIATIONS[pc].map((_v, v) => [pc, v, variationName(pc, v)]));
  const NAMES = ALL.map(([, , n]) => n);
  const FEATS = WAVES.map(([id, label]) => ({ id, label, value: NAMES.indexOf(label) }));
  const wave = (n) => WAVES.find(([, x]) => x === n)?.[0] ?? `rom:${n}`;
  const extra = (key, d) => ({ family: ID, model: ID, [key]: toBase64(d), match: hashBytes(d) });
  const native = (c, key, d) => {
    if (c?.extra?.family !== ID || !c.extra[key]) return null;
    const src = fromBase64(c.extra[key]);
    d.set(src.subarray(0, d.length));
    const r = emptyReport();
    r.mapped.push(`all ${Math.min(src.length, d.length)} bytes (same family)`);
    return { data: d, report: r };
  };

  // the effect bytes of a tone and of the drum set: where each lies
  const TONE_FX = { revOn: 16, type: 9, revLevel: 18, time: 10, fb: 11, choOn: 17, choLevel: 19, delay: 12, rate: 13, depth: 14, choFb: 15 };
  const DRUM_FX = { revOn: 8, type: 1, revLevel: 10, time: 2, fb: 3, choOn: 9, choLevel: 11, delay: 4, rate: 5, depth: 6, choFb: 7 };
  const effectsOf = (d, A) => {
    const u = (k) => d[A[k]] / 127, out = {};
    if (d[A.choOn]) out.chorus = { type: 'Chorus', level: u('choLevel'), rate: u('rate'), depth: u('depth'), feedback: u('choFb') };
    if (d[A.revOn]) {
      const type = D.REVERBS[d[A.type]];
      if (d[A.type] >= 6) out.delay = { type, level: u('revLevel'), time: u('time'), feedback: u('fb') };
      else out.reverb = { type, level: u('revLevel'), time: u('time') };
    }
    return out;
  };
  const effectsTo = (fx = {}, d, A, r) => {
    const set = (k, v) => { if (num(v)) d[A[k]] = clamp(v * 127, 0, 127); };
    const rev = fx.reverb ?? fx.delay;
    d[A.revOn] = rev ? 1 : 0;
    if (rev) {
      const n = String(rev.type ?? '');
      const find = (re) => Math.max(0, D.REVERBS.findIndex((x) => re.test(x)));
      d[A.type] = !fx.reverb ? find(/pan/i.test(n) ? /^pan/i : /^delay/i) : find(/room/i.test(n) ? /room/i : /plate/i.test(n) ? /plate/i : /hall/i);
      set('revLevel', rev.level);
      set('time', rev.time);
      if (!fx.reverb) set('fb', rev.feedback);
      r.approximated.push(`${n || (fx.reverb ? 'Reverb' : 'Delay')} → ${D.REVERBS[d[A.type]]}`);
      if (fx.reverb && fx.delay) r.dropped.push('Delay (the reverb takes its place)');
    }
    const mod = fx.chorus ?? fx.modulation;
    d[A.choOn] = mod ? 1 : 0;
    if (mod) {
      set('choLevel', mod.level);
      set('rate', mod.rate);
      set('depth', mod.depth);
      set('choFb', mod.feedback);
      r.approximated.push(`${mod.type || 'Chorus'} → chorus`);
      if (fx.chorus && fx.modulation) r.dropped.push('Modulation (the chorus takes its place)');
    }
    for (const k of Object.keys(fx)) if (fx[k] && !['reverb', 'chorus', 'modulation', 'delay'].includes(k)) r.dropped.push(`Effect: ${k}`);
  };

  function toneToCommon(d) {
    const osc = [{ wave: wave(toneName(d)), coarse: 0, fine: 0 }];
    if (d[5] === 1) osc.push({ wave: wave(variationName(d[1], d[37])), coarse: 0, fine: 0, level: d[2] / 127, high: d[0] });
    if (d[5] === 2) osc.push({ wave: wave(variationName(d[3], d[38])), coarse: 0, fine: 0, level: d[4] / 127 });
    return {
      model: COMMON_MODEL, kind: 'patch', name: toneName(d),
      voice: { mode: d[24] ? 'poly' : 'mono', portamento: { on: !!d[29], time: d[30] / 127 }, bendUp: d[20] - 64, bendDown: d[20] - 64 },
      osc,
      filter: { cutoff: REL(d[31]), resonance: REL(d[32]) },
      amp: { level: d[7] / 127, env: Object.fromEntries(ENV.map(([k, a]) => [k, REL(d[a])])) },
      lfo: [{ rate: REL(d[25]), fade: REL(d[27]) }],
      effects: effectsOf(d, TONE_FX),
      extra: extra('tone', d),
    };
  }

  /** The module's tone for a wave or a sound's name: [program, variation, exact]. */
  function place(w) {
    if (!w) return null;
    const plain = String(w).replace(/^(rom|sample):/, '');
    const same = NAMES.findIndex((n) => n.toLowerCase() === plain.toLowerCase());
    if (same >= 0) return [...ALL[same].slice(0, 2), true];
    if (plain === String(w)) { const s = placeFeature('osc-wave', w, FEATS, 'saw'); return [...ALL[s.value].slice(0, 2), s.exact]; }
    const i = nearestName(plain, NAMES);
    return i >= 0 ? [...ALL[i].slice(0, 2), false] : null;
  }

  function toneFromCommon(c, base) {
    const d = Uint8Array.from(base ?? toneDefault(0));
    const kept = native(c, 'tone', d);
    if (kept) return kept;
    const r = emptyReport();
    const osc = (c.osc || []).filter((o) => o?.wave && o.wave !== 'noise');
    const say = (what, w, p) => (p[2] ? r.mapped : r.approximated).push(p[2] ? what : `${what} ${String(w).replace(/^(rom|sample):/, '')} → ${variationName(p[0], p[1])}`);
    // the sound's own name first ("Slow Strings"), then its first wave
    const byName = NAMES.findIndex((n) => n.toLowerCase() === String(c.name ?? '').trim().toLowerCase());
    const main = byName >= 0 ? [...ALL[byName].slice(0, 2), true] : place(osc[0]?.wave);
    if (main) { [d[39], d[36]] = main; say('Tone', osc[0]?.wave ?? c.name, main); } else if (osc[0]) r.approximated.push(`Tone ${osc[0].wave} → ${toneName(d)} (none like it)`);
    const sub = byName < 0 && osc[1] ? place(osc[1].wave) : null;
    d[5] = sub ? 2 : 0;
    if (sub) { [d[3], d[38]] = sub; d[4] = num(osc[1].level) ? clamp(osc[1].level * 127, 0, 127) : 100; say('SUB tone', osc[1].wave, sub); }
    if (osc.length > 2) r.dropped.push(`Oscillators 3-${osc.length} (a tone and a SUB tone at most)`);
    if (osc.some((o) => num(o.coarse) && o.coarse !== 0)) r.dropped.push(`Oscillator tuning (the ${NAME} layers tones at the same pitch)`);
    const v = c.voice ?? {};
    if (v.mode) { d[24] = v.mode === 'poly' ? 1 : 0; r.mapped.push('Mono / poly'); }
    if (v.portamento) { d[29] = v.portamento.on ? 1 : 0; if (num(v.portamento.time)) d[30] = clamp(v.portamento.time * 127, 0, 127); r.mapped.push('Portamento'); }
    if (num(v.bendUp)) { d[20] = 64 + clamp(Math.abs(v.bendUp), 0, 24); r.mapped.push('Bend range'); }
    // an absolute cutoff or time becomes an offset around the ROM tone's own
    const offs = [[c.filter?.cutoff, 31], [c.filter?.resonance, 32], ...ENV.map(([k, a]) => [c.amp?.env?.[k], a]), [c.lfo?.[0]?.rate, 25]];
    let some = false;
    for (const [x, a] of offs) if (num(x)) { d[a] = toRel(x); some = true; }
    if (some) r.approximated.push('Filter, envelope and vibrato rate → offsets to the tone\'s own');
    if (num(c.amp?.level)) { d[7] = clamp(c.amp.level * 127, 0, 127); r.mapped.push('Level'); }
    if (c.filter?.type && c.filter.type !== 'lpf') r.dropped.push(`Filter type ${c.filter.type} (the tone's own filter is used)`);
    effectsTo(c.effects, d, TONE_FX, r);
    return { data: d, report: tidy(r) };
  }

  function drumToCommon(d) {
    return { model: COMMON_MODEL, kind: 'effect', effects: effectsOf(d, DRUM_FX), extra: extra('drumset', d) };
  }
  function drumFromCommon(c, base) {
    const d = Uint8Array.from(base);
    const kept = native(c, 'drumset', d);
    if (kept) return kept;
    const r = emptyReport();
    effectsTo(c.effects, d, DRUM_FX, r);
    return { data: d, report: tidy(r) };
  }
  return { toneToCommon, toneFromCommon, drumToCommon, drumFromCommon };
}
