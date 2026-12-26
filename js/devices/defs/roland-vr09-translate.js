// Sounds of the VR-09 and VR-730 in the shared sound model (core/mainlib/common.js). docs/devices/roland-vr09.md
// The drawbars of the upper part are nine sine partials; a part that is on is a sampled tone by its name.
import { COMMON_MODEL, emptyReport, unit, bipolar } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, tidy, nearestName, effectKind, hashBytes } from './translate-helpers.js';

const FAMILY = 'roland-vr09', num = Number.isFinite;
const SEMIS = [-12, 7, 0, 12, 19, 24, 28, 31, 36];
/** An effect of another unit as the nearest type: the multi-effect, or the delay. */
const INS = { phaser: 3, chorus: 6, flanger: 8, tremolo: 10, wah: 12, ring: 14, lofi: 15, distortion: 16, overdrive: 16, slicer: 17, pitch: 19, rotary: 0 };
const PLAIN = { saw: 'Saw Lead', supersaw: 'Super Saw', square: 'Square Lead', pulse: 'Square Lead', triangle: 'Sine Lead', noise: 'White Noise' };
/** Where the tones of another sound go: the upper parts, the piano or the synth ones by the group of the tone. */
const PIANO = /^(Piano|E\. piano|Clav|Other keyboards)$/;

export function vr09Translator({ built, defaults, safe, PARTS, TONE_AT, groups, MFX, DELAYS, REVERBS }) {
  const P = (group, label) => built.params.find((p) => p.group === group && p.label === label);
  const get = (d, group, label) => { const p = P(group, label); return p.get ? p.get(d) : d[p.offset]; };
  const set = (d, group, label, v) => { const p = P(group, label), x = clamp(v, p.min, p.max); if (p.set) p.set(d, x); else d[p.offset] = x; };
  const FEET = built.params.filter((p) => p.group === 'Drawbars' && p.label.startsWith('Upper ')).map((p) => p.offset);
  const TONES = groups.flatMap((g) => g.tones), names = TONES.map((t) => t.name);
  const on = (d, group) => get(d, group, 'Part') === 0;

  function toCommon(d) {
    const organ = get(d, 'Organ', 'Organ') === 0, parts = PARTS.map((p) => p[2]).filter((g) => on(d, g)), of = (g) => TONE_AT.get(get(d, g, 'Tone'))?.name ?? 'Tone', [one] = parts;
    const bars = organ ? SEMIS.map((s, i) => ({ on: d[FEET[i]] > 0, wave: 'sine', coarse: s, fine: 0, level: d[FEET[i]] / 8 })) : [];
    const tones = parts.map((g) => ({ on: true, wave: `rom:${of(g)}`, coarse: get(d, g, 'Octave') - 64, fine: 0, level: unit(get(d, g, 'Volume')) }));
    const vib = organ && get(d, 'Vibrato and chorus', 'Vibrato and chorus') ? get(d, 'Vibrato and chorus', 'Type') : -1, reverb = get(d, 'Reverb', 'Level');
    const send = organ ? get(d, 'Organ', 'Reverb') : one ? get(d, one, 'Reverb') : 0, delay = get(d, 'Delay', 'Level'), mfx = get(d, 'Multi-effect', 'Level');
    return {
      model: COMMON_MODEL, kind: 'patch', name: organ ? 'Organ' : one ? of(one) : 'Sound', osc: [...bars, ...tones],
      voice: { mode: 'poly', ...(one && !organ ? { portamento: { on: get(d, one, 'Portamento') === 1, time: unit(get(d, one, 'Portamento time')) } } : {}) },
      amp: { level: organ ? unit(get(d, 'Organ', 'Level')) : one ? unit(get(d, one, 'Volume')) : 0 },
      tone: organ ? { bass: bipolar(get(d, 'Organ', 'Low'), 64, 12), treble: bipolar(get(d, 'Organ', 'High'), 64, 12) } : undefined,
      effects: {
        ...(vib >= 0 ? { modulation: { type: vib < 3 ? 'vibrato' : 'chorus', rate: 0.5, level: ((vib % 3) + 1) / 3 } } : mfx ? { modulation: { type: MFX[get(d, 'Multi-effect', 'Type')], level: unit(mfx) } } : {}),
        ...(get(d, 'Effects', 'Overdrive') ? { distortion: { type: 'overdrive', level: unit(get(d, 'Effects', 'Overdrive')) } } : {}),
        ...(organ && get(d, 'Rotary', 'Rotary') ? { rotary: { type: 'rotary', level: 1, rate: get(d, 'Rotary', 'Speed') ? 1 : 0.2 } } : {}),
        ...(delay ? { delay: { type: DELAYS[get(d, 'Delay', 'Type')], level: unit(delay) } } : {}),
        ...(reverb && send ? { reverb: { type: REVERBS.find(([v]) => v === get(d, 'Reverb', 'Type'))?.[1] ?? 'HALL', level: unit(reverb) } } : {}),
      },
      extra: { family: FAMILY, model: FAMILY, match: hashBytes(d), sound: toBase64(d) },
    };
  }

  function fromCommon(c, base) {
    const r = emptyReport();
    if (c?.extra?.family === FAMILY && c.extra.sound) {
      const d = fromBase64(c.extra.sound);
      if (d.length === built.size) { r.mapped.push('the whole sound (the same instrument)'); return { data: safe(d), report: tidy(r), choices: [] }; }
    }
    const d = base?.length === built.size ? safe(base) : defaults(), sampled = (x) => /^(rom|sample):/.test(x.wave ?? ''), nearest = (x) => nearestName(String(x.wave).replace(/^\w+:/, ''), names);
    const all = (c?.osc ?? []).filter((x) => x && x.on !== false && (x.level ?? 1) > 0), organTone = (x) => sampled(x) && /organ|drawb|b-?3|tonewheel/i.test(x.wave) && nearest(x) < 0;
    const sines = all.filter((x) => x.wave === 'sine'), isOrgan = sines.length > 1 || all.some(organTone);
    set(d, 'Organ', 'Organ', isOrgan ? 0 : 1);
    for (const p of PARTS) set(d, p[2], 'Part', 1);
    if (isOrgan) {
      const bars = Array(9).fill(0);
      let far = sines.length < 2;
      for (const x of sines) {
        const [off, n] = SEMIS.map((s, i) => [Math.abs(s - (num(x.coarse) ? x.coarse : 0)), i]).sort((p, q) => p[0] - q[0])[0];
        if (off) far = true;
        bars[n] = Math.max(bars[n], clamp(8 * Math.min(1, x.level ?? 1), 0, 8));
      }
      if (sines.length < 2) bars.fill(8, 0, 3);
      bars.forEach((v, i) => { d[FEET[i]] = v; });
      (far ? r.approximated : r.mapped).push(far ? 'Oscillators > drawbars (sine tones at fixed pitches)' : 'Drawbars');
      if (num(c?.amp?.level)) set(d, 'Organ', 'Level', 127 * c.amp.level);
      if (num(c?.tone?.bass) || num(c?.tone?.treble)) { set(d, 'Organ', 'Low', 64 + 12 * (c.tone.bass || 0)); set(d, 'Organ', 'High', 64 + 12 * (c.tone.treble || 0)); r.mapped.push('Bass and treble'); }
    }
    const rest = isOrgan ? all.filter((x) => x.wave !== 'sine' && !organTone(x)) : all, want = rest.length || isOrgan ? rest : [{ wave: 'saw' }];
    const free = { piano: ['Upper piano', 'Upper piano 2'], synth: ['Upper synth', 'Upper synth 2'] }, used = [];
    for (const x of want.slice(0, isOrgan ? 1 : 2)) {
      let n = sampled(x) ? nearest(x) : -1;
      const text = x.wave?.replace(/^\w+:/, '') ?? 'saw', exact = n >= 0 && names[n].toLowerCase() === text.toLowerCase();
      if (n < 0) n = Math.max(0, nearestName(PLAIN[x.wave] ?? 'Saw Lead', names));
      const g = free[PIANO.test(TONES[n].group.label) ? 'piano' : 'synth'].shift();
      used.push(g);
      set(d, g, 'Tone', TONES[n].v); set(d, g, 'Part', 0); set(d, g, 'Volume', 127 * Math.min(1, (x.level ?? 1) * (isOrgan ? 1 : c?.amp?.level ?? 0.8)));
      (exact ? r.mapped : r.approximated).push(exact ? `Tone ${names[n]}` : `${text} > tone ${names[n]}`);
      const semi = (num(x.coarse) ? x.coarse : 0) + 12 * (c?.voice?.octave ?? 0), oct = clamp(semi / 12, -3, 3);
      set(d, g, 'Octave', 64 + 12 * oct);
      if (oct * 12 !== semi) r.approximated.push('Tuning > octaves');
      if (c?.voice?.portamento) { set(d, g, 'Portamento', c.voice.portamento.on ? 1 : 0); if (num(c.voice.portamento.time)) set(d, g, 'Portamento time', 127 * c.voice.portamento.time); r.mapped.push('Portamento'); }
    }
    if (want.length > used.length) r.dropped.push(`${want.length - used.length} oscillator(s) beyond the parts of a sound`);
    effects();
    if (c?.filter) r.dropped.push('Filter');
    if (c?.amp?.env && ((c.amp.env.attack ?? 0) > 0.05 || (c.amp.env.sustain ?? 1) < 0.95)) r.dropped.push('Envelopes');
    if (c?.lfo?.length) r.dropped.push('LFOs');
    return { data: safe(d), report: tidy(r), choices: [] };

    function effects() {
      set(d, 'Vibrato and chorus', 'Vibrato and chorus', 0); set(d, 'Effects', 'Overdrive', 0); set(d, 'Rotary', 'Rotary', 0); set(d, 'Multi-effect', 'Level', 0); set(d, 'Delay', 'Level', 0); set(d, 'Reverb', 'Level', 0);
      let insert = false;
      for (const [k, e] of Object.entries(c?.effects ?? {})) {
        if (!e || (e.level ?? 0) <= 0) continue;
        const t = String(e.type || k), level = 127 * Math.min(1, e.level), exact = MFX.findIndex((s) => s.toLowerCase() === t.toLowerCase()), kind = /^(reverb|delay|rotary)$/.test(k) ? k : /vibr/i.test(t) ? 'vibrato' : effectKind(t) || effectKind(k);
        if (kind === 'reverb') {
          const own = REVERBS.find(([, s]) => s.toLowerCase() === t.toLowerCase());
          set(d, 'Reverb', 'Type', own?.[0] ?? (/room/i.test(t) ? 2 : /spring/i.test(t) ? 7 : /plate/i.test(t) ? 5 : /church|cathed/i.test(t) ? 19 : 3)); set(d, 'Reverb', 'Level', level);
          r.mapped.push('Reverb');
        } else if (kind === 'delay') { set(d, 'Delay', 'Type', Math.max(0, DELAYS.findIndex((s) => s.toLowerCase() === t.toLowerCase()))); set(d, 'Delay', 'Level', level); r.mapped.push('Delay'); }
        else if (isOrgan && kind === 'rotary') { set(d, 'Rotary', 'Rotary', 1); set(d, 'Rotary', 'Speed', num(e.rate) && e.rate > 0.5 ? 1 : 0); r.mapped.push('Rotary'); }
        else if (kind === 'overdrive' || kind === 'distortion') { set(d, 'Effects', 'Overdrive', level); r.mapped.push('Overdrive'); }
        else if (isOrgan && (kind === 'vibrato' || kind === 'chorus') && exact < 0) { set(d, 'Vibrato and chorus', 'Vibrato and chorus', 1); set(d, 'Vibrato and chorus', 'Type', (kind === 'vibrato' ? 0 : 3) + clamp((3 * level) / 127 - 1, 0, 2)); r.approximated.push('Vibrato and chorus > the three strengths of the unit'); }
        else if (!insert && (exact >= 0 || INS[kind] !== undefined)) { insert = true; set(d, 'Multi-effect', 'Type', exact >= 0 ? exact : INS[kind]); set(d, 'Multi-effect', 'Level', level); for (const g of used) set(d, g, 'Effects', 1); (exact >= 0 ? r.mapped : r.approximated).push(exact >= 0 ? `Effect ${t}` : `Effect ${t} > ${MFX[INS[kind]]}`); }
        else r.dropped.push(`Effect ${t}`);
      }
    }
  }
  return { toCommon, fromCommon };
}
