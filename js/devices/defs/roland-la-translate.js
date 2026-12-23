// Roland LA tones, patches and rhythm setups <-> the shared synth model (core/mainlib/common.js).
//
// A tone has four partials in two pairs; the shared model has one voice with two oscillators. Partials 1 and 2 (pair 1) are
// read and written; when pair 1 is muted and pair 2 is not, pair 2 is read. Envelopes: T1 attack, T2-T4 decay, sustain level,
// T5 release. Reverb belongs to the unit, not to the tone.
//
// Between LA units the tone's own bytes travel in `extra.tone` and stay exact, except the PCM waves: the MT-32 / CM-32L and the
// D-110 have different wave ROMs. Waves go by the pairs that preset sounds of one name play (MT_TO_D110), as open choices.

import { readParam, writeParam } from '../../core/model/memmap.js';
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, tidy, hashBytes, optionFeatures, placeFeature, featureChoice, nearestName } from './translate-helpers.js';
import { MT_TO_D110 } from './roland-la-fw.js';

const FAMILY = 'roland-la';
const u = (v, max = 100) => Math.max(0, Math.min(1, v / max));
const ratio = (t) => { const m = /^(-?)(\d+)(?:\/(\d+))?$/.exec(t); return m ? (m[1] ? -1 : 1) * Number(m[2]) / Number(m[3] || 1) : null; };
/** A wave of one ROM in another: 'mt' (MT-32, CM-32L) or 'd110'; null: no counterpart known. */
export function otherWave(from, to, w) {
  if (from === to) return w;
  if (to === 'd110') return w < 128 && MT_TO_D110[w] ? MT_TO_D110[w] - 1 : null;
  const i = MT_TO_D110.indexOf(w + 1);
  return i < 0 ? null : i;
}

export function laTranslator(M) {
  const { cfg, toneParams, pOf, initTone, cleanTone, cleanSetup, cleanRhythm, readText, writeText, STRUCTURES, isPcm, partialAt, PARTS, KEY0, KEYS, keys } = M;
  const { id, rom, waves } = cfg;
  const waveName = (w) => waves[w].replace(/^\d+ ?/, '').replace(/[()]/g, '').trim();
  const pcmOf = (k) => pOf(`p${k + 1}`, 'WG PCM Wave');
  const KF = pOf('p1', 'WG Pitch Keyfollow').options.map(([, t]) => ratio(t));
  const kfIndex = (x, n) => { let best = 3; for (let i = 0; i < n; i++) if (KF[i] !== null && Math.abs(KF[i] - x) < Math.abs(KF[best] - x)) best = i; return best; };
  const synthFeats = () => optionFeatures('osc-wave', pOf('p1', 'WG Waveform').options, id);
  const extraOf = (kind, d) => ({ family: FAMILY, model: id, rom, waves: waves.length, [kind]: toBase64(d) });

  // ------------------------------------------------------------ tone -> shared model
  function toneToCommon(d) {
    const pair = !(d[12] & 3) && d[12] & 12 ? 1 : 0;
    const ks = [pair * 2, pair * 2 + 1];
    const g = (k, name) => readParam(d, pOf(`p${k + 1}`, name));
    const env = (k, kind) => ({
      attack: u(g(k, `${kind} ENV Time 1`)), decay: u(g(k, `${kind} ENV Time 2`) + g(k, `${kind} ENV Time 3`) + g(k, `${kind} ENV Time 4`), 300),
      sustain: d[13] ? 0 : u(g(k, `${kind} ENV Sustain Level`)), release: u(g(k, `${kind} ENV Time 5`)),
    });
    const osc = ks.map((k) => {
      const pcm = isPcm(d, k);
      const w = g(k, 'WG PCM Wave');
      return {
        on: !!(d[12] & (1 << k)), wave: pcm ? `rom:${waveName(w) || `LA wave ${w + 1}`}` : g(k, 'WG Waveform') ? 'saw' : 'square',
        coarse: g(k, 'WG Pitch Coarse') - 36, fine: g(k, 'WG Pitch Fine') - 50, level: u(g(k, 'TVA Level')),
        ...(pcm ? {} : { pulseWidth: u(g(k, 'WG Pulse Width')) }), keyfollow: KF[g(k, 'WG Pitch Keyfollow')] ?? 1,
      };
    });
    const main = osc[0].on || !osc[1].on ? ks[0] : ks[1];
    const synth = ks.find((k) => !isPcm(d, k) && d[12] & (1 << k));
    const depth = g(main, 'P-ENV Depth') / 10;
    const [, , ring] = STRUCTURES[d[10 + pair]] || STRUCTURES[0];
    return {
      model: COMMON_MODEL, kind: 'patch', voice: { mode: 'poly' }, osc, mix: { balance: 0, ring: !!ring },
      pitch: {
        lfo1: u(g(main, 'LFO Depth')), envDepth: depth * Math.max(-1, Math.min(1, (g(main, 'P-ENV Level 0') - g(main, 'P-ENV Sustain Level')) / 50)),
        env: { attack: u(g(main, 'P-ENV Time 1')), decay: u(g(main, 'P-ENV Time 2') + g(main, 'P-ENV Time 3'), 200) }, target: 'osc1+2',
      },
      ...(synth === undefined ? {} : { filter: {
        type: 'lpf', cutoff: u(g(synth, 'TVF Cutoff Freq')), resonance: u(g(synth, 'TVF Resonance'), 30), keyTrack: KF[g(synth, 'TVF Freq Keyfollow')] ?? 0,
        envDepth: u(g(synth, 'TVF ENV Depth')), env: env(synth, 'TVF'),
      } }),
      amp: { level: 1, env: env(main, 'TVA'), pan: 'off' },
      lfo: [{ wave: 'triangle', rate: u(g(main, 'LFO Rate')) }],
      tones: d[12] & 3 && d[12] & 12 ? 2 : 1,
      extra: { ...extraOf('tone', d.subarray(0, 246)), match: hashBytes(d.subarray(10, 246)) },
    };
  }

  /** The bytes of another LA unit's tone: only PCM waves need a place in this unit's ROM. */
  function fromFamily(c) {
    const raw = fromBase64(c.extra.tone);
    const r = emptyReport(), choices = [];
    const d = cleanTone(raw);
    r.mapped.push('All partials, exactly');
    for (let k = 0; k < 4; k++) {
      if (!isPcm(raw, k)) continue;
      const at = partialAt(k);
      const w = ((raw[at + 4] >> 1) * 128 + raw[at + 5]) % (c.extra.waves || 256);
      if (c.extra.rom === rom && w < waves.length) continue;
      const to = c.extra.rom === rom ? null : otherWave(c.extra.rom, rom, w);
      const on = raw[12] & (1 << k);
      const p = pcmOf(k);
      writeParam(d, p, to ?? 0);
      if (!on) continue;
      const wanted = String(c.osc?.[k & 1]?.wave || '').replace(/^rom:/, '');
      const name = `wave ${w + 1}${wanted && (k >> 1) === ((raw[12] & 3) || !(raw[12] & 12) ? 0 : 1) ? ` ${wanted}` : ''}`;
      r.approximated.push(`Partial ${k + 1} ${name} → ${waves[to ?? 0]}${to === null ? ' (no counterpart known)' : ''}`);
      choices.push(featureChoice(`Partial ${k + 1} wave`, 'osc-wave', `rom:${name}`, p.options, to ?? 0, { param: p.key }));
    }
    return { data: d, report: tidy(r), choices };
  }

  // ------------------------------------------------------------ shared model -> tone
  function toneFromCommon(c, base) {
    if (c.extra?.family === FAMILY && c.extra.tone && fromBase64(c.extra.tone).length === 246) return fromFamily(c);
    const d = cleanTone(Uint8Array.from(base || initTone()));
    const r = emptyReport(), choices = [];
    const set = (k, name, v, what = null) => {
      if (v === undefined || v === null || Number.isNaN(v)) return;
      const p = pOf(`p${k + 1}`, name);
      writeParam(d, p, clamp(v, p.min, p.max));
      if (what) r.mapped.push(what);
    };
    const osc = (c.osc || []).slice(0, 2).map((o) => ({ ...o }));
    while (osc.length < 2) osc.push({ on: false, wave: 'saw' });
    if ((c.osc || []).length > 2) r.dropped.push(`Oscillators 3-${c.osc.length}`);
    const names = waves.map((_, i) => waveName(i));
    const noise = names.indexOf('Noise');
    const plan = osc.map((o) => {
      const w = String(o.wave || 'saw');
      const rom = /^(?:rom|sample):(.*)$/.exec(w);
      if (rom) {
        const hit = names.findIndex((x) => x && x.toLowerCase() === rom[1].trim().toLowerCase());
        if (hit >= 0) return { pcm: hit, exact: true, id: w };
        const i = nearestName(rom[1], names);
        return { pcm: i >= 0 ? i : 0, exact: false, id: w };
      }
      if (w === 'noise' && noise >= 0) return { pcm: noise, exact: true, id: w };
      const pl = placeFeature('osc-wave', w, synthFeats(), ['triangle', 'sine', 'triangle-mod'].includes(w) ? 'square' : 'saw');
      return { wave: pl.value, exact: pl.exact, id: w };
    });
    const types = plan.map((p) => (p.pcm === undefined ? 'S' : 'P'));
    const ring = c.mix?.ring ? 1 : 0;
    // synthesizer + PCM exists with ring modulation only: then the PCM partial goes first
    let order = [0, 1];
    if (types.join('') === 'SP' && !ring) { order = [1, 0]; r.approximated.push('Oscillators 1 and 2 swapped (PCM partial first)'); }
    const t = order.map((i) => types[i]);
    let st = STRUCTURES.findIndex((s) => s[0] === t[0] && s[1] === t[1] && s[2] === ring && !s[3]);
    if (st < 0) st = STRUCTURES.findIndex((s) => s[0] === t[0] && s[1] === t[1]);
    d[10] = st;
    r.mapped.push('Oscillators');
    const amp = c.amp || {};
    const envelope = (k, kind, e) => {
      if (!e) return;
      const s = (e.sustain ?? 1) * 100;
      set(k, `${kind} ENV Time 1`, (e.attack ?? 0) * 100); set(k, `${kind} ENV Level 1`, 100);
      set(k, `${kind} ENV Time 2`, (e.decay ?? 0) * 100); set(k, `${kind} ENV Level 2`, s); set(k, `${kind} ENV Time 3`, 0); set(k, `${kind} ENV Level 3`, s);
      set(k, `${kind} ENV Time 4`, 0); set(k, `${kind} ENV Sustain Level`, s); set(k, `${kind} ENV Time 5`, (e.release ?? 0) * 100);
    };
    d[12] = 0; d[13] = 0;
    order.forEach((i, k) => {
      const o = osc[i], pl = plan[i];
      if (o.on !== false) d[12] |= 1 << k;
      const coarse = typeof o.coarse === 'number' ? o.coarse + 12 * (c.voice?.octave || 0) : 0;
      set(k, 'WG Pitch Coarse', 36 + coarse, 'Oscillator tuning');
      if (coarse < -36 || coarse > 60) r.approximated.push(`Oscillator ${i + 1} coarse ${coarse} → limit`);
      set(k, 'WG Pitch Fine', 50 + (o.fine || 0)); set(k, 'WG Pitch Keyfollow', kfIndex(o.keyfollow ?? 1, 15));
      set(k, 'TVA Level', 100 * (amp.level ?? 1) * (o.level ?? 1) * Math.min(1, 1 + (i ? 1 : -1) * (c.mix?.balance ?? 0)));
      if (pl.pcm !== undefined) {
        const p = pcmOf(k); writeParam(d, p, pl.pcm);
        if (!pl.exact && o.on !== false) { r.approximated.push(`Oscillator ${i + 1} ${String(pl.id).replace(/^rom:|^sample:/, '')} → ${waves[pl.pcm]}`); choices.push(featureChoice(`Oscillator ${i + 1} wave`, 'osc-wave', pl.id, p.options, pl.pcm, { param: p.key })); }
      } else {
        const p = pOf(`p${k + 1}`, 'WG Waveform'); writeParam(d, p, pl.wave);
        if (!pl.exact && o.on !== false) { const ch = featureChoice(`Oscillator ${i + 1} wave`, 'osc-wave', pl.id, p.options, pl.wave, { param: p.key }); choices.push(ch); r.approximated.push(`Oscillator ${i + 1} ${ch.wanted} → ${p.options[pl.wave][1]}`); }
        set(k, 'WG Pulse Width', (o.pulseWidth ?? 0) * 100);
        const f = c.filter;
        if (f) {
          set(k, 'TVF Cutoff Freq', (f.cutoff ?? 1) * 100, 'Filter'); set(k, 'TVF Resonance', (f.resonance ?? 0) * 30); set(k, 'TVF Freq Keyfollow', kfIndex(f.keyTrack ?? 0, 15));
          set(k, 'TVF ENV Depth', Math.abs(f.envDepth ?? 0) * 100); envelope(k, 'TVF', f.env);
        }
      }
      envelope(k, 'TVA', amp.env);
      const p = c.pitch || {};
      set(k, 'LFO Depth', Math.abs(p.lfo1 ?? 0) * 100); if (c.lfo?.[0]) set(k, 'LFO Rate', (c.lfo[0].rate ?? 0.5) * 100);
      if (p.envDepth) {
        set(k, 'P-ENV Depth', Math.abs(p.envDepth) * 10); set(k, 'P-ENV Level 0', p.envDepth > 0 ? 100 : 0); set(k, 'P-ENV Time 1', (p.env?.attack ?? 0) * 100);
        for (const l of ['Level 1', 'Level 2', 'Sustain Level', 'End Level']) set(k, `P-ENV ${l}`, 50);
      }
    });
    if (amp.env) r.mapped.push('Amplifier envelope');
    if (c.pitch?.lfo1) r.mapped.push('Pitch LFO');
    if (c.pitch?.envDepth) r.mapped.push('Pitch envelope');
    if (c.lfo?.[0]?.wave && c.lfo[0].wave !== 'triangle') r.approximated.push(`LFO ${c.lfo[0].wave} → the one LFO wave`);
    if (c.filter) {
      if (!types.includes('S')) r.dropped.push('Filter (PCM partials have none)');
      if (c.filter.type && c.filter.type !== 'lpf') r.approximated.push(`Filter ${c.filter.type} → low pass`);
      if ((c.filter.envDepth ?? 0) < 0) r.approximated.push('Negative filter envelope → positive');
      if (c.filter.lfo1 || c.filter.lfo2) r.dropped.push('Filter LFO');
    }
    if (c.mix?.sync) r.dropped.push('Oscillator sync');
    if (c.mix?.crossMod) r.dropped.push('Cross modulation');
    if (amp.lfo1 || amp.lfo2) r.dropped.push('Amplifier LFO');
    if (c.voice?.mode && c.voice.mode !== 'poly') r.dropped.push(`${c.voice.mode} (tones are always polyphonic)`);
    if (c.voice?.portamento?.on) r.dropped.push('Portamento');
    if (c.tone?.bass || c.tone?.treble) r.dropped.push('Bass and treble');
    const fx = Object.values(c.effects || {}).filter((x) => x && (x.level ?? 1) > 0);
    if (fx.length) r.dropped.push('Effects (reverb belongs to the unit, not to the tone)');
    if (c.velocity) r.dropped.push('Velocity depths');
    if (c.controller) r.dropped.push('Controller depths');
    writeText(d, 0, String(c.name || readText(base || initTone(), 0)));
    return { data: d, report: tidy(r), choices };
  }

  // ------------------------------------------------------------ parts (a D-110 patch, or the parts of an MT-32)
  function setupToCommon(d) {
    return {
      model: COMMON_MODEL, kind: 'performance', keyMode: 'multi',
      parts: [...PARTS.map((p) => {
        const at = 31 + 12 * p;
        return { on: d[22 + p] < 16, channel: d[22 + p] & 15, program: { number: d[at] * 64 + d[at + 1] }, level: u(d[at + 8]), pan: (7 - d[at + 9]) / 7, transpose: d[at + 2] - 24, fine: d[at + 3] - 50, low: cfg.keyRange ? d[at + 10] : 0, high: cfg.keyRange ? d[at + 11] : 127, rhythm: false };
      }), { on: d[30] < 16, channel: d[30] & 15, level: u(d[127]), low: 0, high: 127, rhythm: true }],
      extra: { ...extraOf('setup', d.subarray(0, 128)), match: hashBytes(d.subarray(10)) },
    };
  }
  function setupFromCommon(c, base) {
    const r = emptyReport();
    if (c.extra?.family === FAMILY && c.extra.setup) {
      const raw = fromBase64(c.extra.setup);
      if (raw.length === 128) {
        const other = c.extra.rom !== rom;
        if (rom === 'mt' && other) { raw[10] = raw[10] > 7 ? 0 : [0, 0, 1, 1, 2, 3, 3, 3][raw[10]]; for (const p of PARTS) raw[31 + 12 * p + 6] = raw[31 + 12 * p + 6] ? 1 : 0; }
        if (rom === 'd110' && other) { raw[10] = raw[10] > 7 ? 8 : [0, 2, 4, 5][Math.min(3, raw[10])]; if (!raw[31 + 11] && !raw[43 + 11]) for (const p of PARTS) raw[31 + 12 * p + 11] = 127; }
        if (!other && raw[10] >= (cfg.reverbs?.length ?? 4)) r.approximated.push(`Reverb type ${raw[10] + 1} → Tap delay`); // the MT-100 has more types
        if (other) r.approximated.push('Tone numbers and reverb type: the units have different preset tones and reverbs');
        r.mapped.push('Parts, channels, partial reserve');
        return { data: cleanSetup(raw), report: tidy(r) };
      }
    }
    const d = cleanSetup(Uint8Array.from(base));
    const free = [...PARTS];
    let rhythm = false;
    (c.parts || []).filter(Boolean).forEach((p, i) => {
      if (p.rhythm) { if (rhythm) { r.dropped.push(`Part ${i + 1} (a second rhythm part)`); return; } rhythm = true; d[30] = p.on === false ? 16 : (p.channel ?? 9) & 15; if (p.level !== undefined) d[127] = clamp(p.level * 100, 0, 100); r.mapped.push('Rhythm part'); return; }
      const k = free.shift();
      if (k === undefined) { r.dropped.push(`Part ${i + 1}`); return; }
      const at = 31 + 12 * k;
      d[22 + k] = p.on === false || typeof p.channel !== 'number' ? 16 : p.channel & 15;
      if (p.level !== undefined) d[at + 8] = clamp(p.level * 100, 0, 100);
      if (typeof p.pan === 'number') d[at + 9] = clamp(7 - p.pan * 7, 0, 14);
      if (typeof p.transpose === 'number') { d[at + 2] = clamp(24 + p.transpose, 0, 48); if (Math.abs(p.transpose) > 24) r.approximated.push(`Part ${k + 1} transpose ${p.transpose} → ±24`); }
      if (typeof p.fine === 'number') d[at + 3] = clamp(50 + p.fine, 0, 100);
      if ((p.low ?? 0) > 0 || (p.high ?? 127) < 127) { if (cfg.keyRange) { d[at + 10] = clamp(p.low ?? 0, 0, 127); d[at + 11] = clamp(p.high ?? 127, 0, 127); } else r.dropped.push('Key ranges'); }
      r.mapped.push(`Part ${k + 1}: channel, level, pan, tuning`);
    });
    if ((c.parts || []).length) { for (const k of free) d[22 + k] = 16; r.approximated.push('Tones of the parts left to choose'); }
    if (typeof c.tempo === 'number') r.dropped.push('Tempo');
    if (c.arpeggio?.on) r.dropped.push('Arpeggio');
    if (Object.values(c.effects || {}).some(Boolean)) r.dropped.push('Effects');
    return { data: d, report: tidy(r) };
  }

  // ------------------------------------------------------------ rhythm setup
  const sounds = cfg.names[cfg.rhythmFirst ? 2 : 3];
  function rhythmToCommon(d) {
    const notes = [];
    for (let i = 0; i < KEYS; i++) {
      const [n, level, pan] = d.subarray(i * 4, i * 4 + 3);
      if (n === 127) continue;
      notes.push({ note: KEY0 + i, wave: `rom:${n < 64 ? `Internal tone ${n + 1}` : sounds[n - 64] ?? ''}`, level: u(level), pan: (7 - pan) / 7 });
    }
    return { model: COMMON_MODEL, kind: 'rhythm', notes, extra: { ...extraOf('rhythm', d), match: hashBytes(d) } };
  }
  function rhythmFromCommon(c, base) {
    const r = emptyReport();
    if (c.extra?.family === FAMILY && c.extra.rhythm && c.extra.rom === rom) {
      const raw = fromBase64(c.extra.rhythm);
      if (raw.length === KEYS * 4) {
        let lost = 0;
        for (let i = 0; i < KEYS; i++) if (raw[i * 4] !== 127 && (i >= keys || raw[i * 4] >= 64 + sounds.length || (cfg.rhythmFirst && raw[i * 4] < 64))) { raw[i * 4] = 127; lost++; }
        if (lost) r.dropped.push(`${lost} key(s) that this unit or its sounds lack`);
        r.mapped.push('Every key');
        return { data: cleanRhythm(raw), report: tidy(r) };
      }
    }
    const d = cleanRhythm(Uint8Array.from(base));
    for (let i = 0; i < KEYS; i++) d[i * 4] = 127;
    let n = 0;
    for (const x of c.notes || []) {
      if (typeof x?.note !== 'number') continue;
      if (x.note < KEY0 || x.note >= KEY0 + keys) { r.dropped.push(`Key ${x.note} (the setup has keys ${KEY0}-${KEY0 + keys - 1})`); continue; }
      const at = (x.note - KEY0) * 4;
      const want = String(x.wave || '').replace(/^(rom|sample):/, '');
      const s = drumSound(want, x.note, sounds);
      d[at] = 64 + s.index;
      if (!s.exact) r.approximated.push(`Key ${x.note} ${want || 'sound'} → ${sounds[s.index]}`);
      if (x.level !== undefined) d[at + 1] = clamp(x.level * 100, 0, 100);
      if (typeof x.pan === 'number') d[at + 2] = clamp(7 - x.pan * 7, 0, 14);
      n++;
    }
    r.mapped.push(`${n} key(s): sound, level, pan`);
    return { data: d, report: tidy(r) };
  }
  return { toneToCommon, toneFromCommon, setupToCommon, setupFromCommon, rhythmToCommon, rhythmFromCommon };
}

// a drum sound by its name, else by the General MIDI key it sits on
const DRUMS = [
  [/kick|bass ?drum|\bbd\b|bsdrum/i, /bd$|bassdrum/i], [/rim|stick/i, /rim shot/i], [/snare|\bsd\b/i, /sd$|snaredrum/i], [/clap/i, /clap/i], [/open.*hat|hat.*open|\boh/i, /openhihat/i], [/hat|\bch\b/i, /cl?sd ?hihat/i],
  [/(hi|high).*tom|tom.*(hi|1)/i, /hi ?tom/i], [/low.*tom|tom.*(lo|3)/i, /low ?tom/i], [/tom/i, /mid ?tom/i], [/ride/i, /ride cym/i], [/crash|cym|splash|china/i, /crash cym/i], [/cowbell/i, /cowbell/i], [/tamb/i, /tambourine/i], [/bongo/i, /bongo/i],
  [/conga/i, /conga/i], [/timb/i, /timbale/i], [/agogo/i, /agogo/i], [/cabasa|shaker/i, /cabasa/i], [/marac/i, /maracas/i], [/whis/i, /whis/i], [/clave|block/i, /claves/i],
];
const GM = { 35: 0, 36: 0, 37: 1, 38: 2, 39: 3, 40: 2, 41: 7, 42: 5, 43: 7, 44: 5, 45: 8, 46: 4, 47: 8, 48: 6, 49: 10, 50: 6, 51: 9, 52: 10, 53: 9, 54: 12, 55: 10, 56: 11, 57: 10, 59: 9, 60: 13, 61: 13, 62: 14, 63: 14, 64: 14, 65: 15, 66: 15, 67: 16, 68: 16, 69: 17, 70: 18, 71: 19, 72: 19, 75: 20, 76: 20, 77: 20 };
function drumSound(name, note, sounds) {
  const same = sounds.findIndex((s) => s.toLowerCase() === name.trim().toLowerCase());
  if (same >= 0) return { index: same, exact: true };
  const row = DRUMS.find(([re]) => re.test(name)) || DRUMS[GM[note]] || DRUMS[2];
  return { index: Math.max(0, sounds.findIndex((s) => row[1].test(s))), exact: false };
}
