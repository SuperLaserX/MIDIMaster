// Registrations of the VR-760, VK-88, VK-8 and VK-8M in the shared sound model (core/mainlib/common.js): the drawbars are nine sine partials, a part
// that is on is a sampled tone by its name. docs/devices/roland-vr760.md
import { COMMON_MODEL, emptyReport, unit } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, tidy, nearestName, effectKind, hashBytes } from './translate-helpers.js';

const num = Number.isFinite, SEMIS = [-12, 7, 0, 12, 19, 24, 28, 31, 36], VIB = ['V-1', 'V-2', 'V-3', 'C-1', 'C-2', 'C-3'];

/**
 * where: the offsets of one unit. organ: {bars, level, fine, octave, reverb, percussion, rotary, rotaryOff (true: the byte is a bypass), speed,
 * vibrato: [switch, type], overdrive}; parts (none: everything becomes drawbars): [{on, level, octave, fine, reverb, mono, portamento: [switch, time], name(d), tones: [{v, name}],
 * put(d, v), plain: {wave: tone name, '': any other}}]; bend; reverb: {type, level, names}; effect: {on, part, names, type(d), put(d, t), kinds}.
 */
export function ckpTranslator({ family, size, init, safe, nameOf, setName, organ: O, parts: PARTS, bend, bendMax = 12, reverb: REV, effect: FX }) {
  const rotaryOn = (d) => !!d[O.rotary] !== !!O.rotaryOff;

  function toCommon(d) {
    const bars = SEMIS.map((s, i) => ({ on: d[O.bars + i] > 0, wave: 'sine', coarse: s + (O.octave ? 12 * (d[O.octave] - 64) : 0), fine: O.fine ? d[O.fine] - 64 : 0, level: d[O.bars + i] / 8 })), organ = bars.some((b) => b.on) || !!d[O.percussion];
    const on = PARTS.filter((p) => d[p.on]), [one] = on, solo = !organ && on.length === 1 ? one : null, type = FX && d[FX.on] && d[FX.part] ? FX.type(d) : 0;
    const send = organ && O.reverb ? unit(d[O.reverb]) : one?.reverb ? unit(d[one.reverb]) : 1, vib = d[O.vibrato[1]];
    const slide = on.find((p) => p.portamento), voiced = on.find((p) => p.mono);
    return {
      model: COMMON_MODEL, kind: 'patch', name: nameOf(d).trim() || (organ ? 'Organ' : one ? one.name(d) : 'Registration'),
      osc: [...(organ ? bars : []), ...on.map((p) => ({ on: true, wave: `rom:${p.name(d)}`, coarse: 12 * (d[p.octave] - 64), fine: p.fine ? d[p.fine] - 64 : 0, level: unit(d[p.level]) }))],
      voice: { mode: solo?.mono ? ['mono', 'poly', 'legato'][d[voiced.mono]] : 'poly', ...(bend === undefined ? {} : { bendUp: d[bend], bendDown: d[bend] }), ...(slide ? { portamento: { on: !!d[slide.portamento[0]], time: unit(d[slide.portamento[1]]) } } : {}) },
      amp: { level: organ && O.level ? unit(d[O.level]) : 1 },
      effects: {
        ...(organ && d[O.vibrato[0]] ? { modulation: { type: vib < 3 ? 'vibrato' : 'chorus', rate: 0.5, level: (vib % 3 + 1) / 3 } } : type ? { modulation: { type: FX.names[type], level: 1 } } : {}),
        ...(organ && d[O.overdrive] ? { distortion: { type: 'overdrive', level: unit(d[O.overdrive]) } } : {}),
        ...(organ && rotaryOn(d) ? { rotary: { type: 'rotary', level: 1, rate: d[O.speed] >= 64 ? 1 : 0.2 } } : {}),
        ...(d[REV.level] ? { reverb: { type: REV.names[d[REV.type]], level: unit(d[REV.level]) * send } } : {}),
      },
      extra: { family, model: family, match: hashBytes(d), registration: toBase64(d) },
    };
  }

  function fromCommon(c, base) {
    const r = emptyReport();
    if (c?.extra?.family === family && c.extra.registration) {
      const d = fromBase64(c.extra.registration);
      if (d.length === size) { r.mapped.push('the whole registration (the same instrument)'); return { data: safe(d), report: tidy(r), choices: [] }; }
    }
    const d = base?.length === size ? safe(base) : init(), put = (at, v, max = 127) => { if (num(v) && at !== undefined) d[at] = clamp(v, 0, max); };
    if (c?.name) setName?.(d, String(c.name).replace(/[^ -~]/g, ' '));
    const all = (c?.osc ?? []).filter((x) => x && x.on !== false && (x.level ?? 1) > 0), sampled = (x) => /^(rom|sample):/.test(x.wave ?? ''), text = (x) => String(x.wave ?? 'saw').replace(/^\w+:/, '');
    const near = (p, x) => (sampled(x) ? nearestName(text(x), p.tones.map((t) => t.name)) : -1);
    const organTone = (x) => sampled(x) && /organ|drawb|b-?3|tonewheel/i.test(x.wave) && PARTS.every((p) => near(p, x) < 0);
    const sines = all.filter((x) => x.wave === 'sine'), isOrgan = !PARTS.length || sines.length > 1 || all.some(organTone), bars = Array(9).fill(0);
    if (isOrgan) {
      let far = sines.length < 2;
      for (const x of sines) {
        const semi = num(x.coarse) ? x.coarse : 0, [off, n] = SEMIS.map((s, i) => [Math.abs(s - semi), i]).sort((p, q) => p[0] - q[0])[0];
        if (off) far = true;
        bars[n] = Math.max(bars[n], clamp(8 * Math.min(1, x.level ?? 1), 0, 8));
      }
      if (sines.length < 2) bars.fill(8, 0, 3);
      (far ? r.approximated : r.mapped).push(far ? 'Oscillators > drawbars (sine tones at fixed pitches)' : 'Drawbars');
      if (O.level && num(c?.amp?.level)) { put(O.level, 127 * c.amp.level); r.mapped.push('Level'); }
    }
    bars.forEach((v, i) => { d[O.bars + i] = v; });
    for (let i = 9; i < (O.allBars ?? 9); i++) d[O.bars + i] = 0;
    d[O.percussion] = 0;
    for (const p of PARTS) d[p.on] = 0;
    const rest = isOrgan ? all.filter((x) => x.wave !== 'sine' && !organTone(x)) : all, want = rest.length || isOrgan ? rest : [{ wave: 'saw' }], free = new Set(PARTS);
    let lost = 0;
    // sounds with a tone of that name first, then the others on the parts that are left
    const jobs = want.map((x) => ({ x, p: null, n: -1 }));
    for (const j of jobs) for (const p of free) { const n = near(p, j.x); if (n >= 0 && p.tones[n].name.toLowerCase() === text(j.x).toLowerCase()) { Object.assign(j, { p, n }); free.delete(p); break; } }
    for (const j of jobs) if (!j.p) for (const p of free) { const n = near(p, j.x); if (n >= 0) { Object.assign(j, { p, n }); free.delete(p); break; } }
    for (const j of jobs) if (!j.p) { const p = [...free].sort((a, b) => !!b.plain - !!a.plain)[0]; if (!p) { lost++; continue; } const name = p.plain?.[j.x.wave] ?? p.plain?.[''] ?? p.tones[0].name; Object.assign(j, { p, n: p.tones.findIndex((t) => t.name === name) }); free.delete(p); }
    for (const { x, p, n } of jobs) {
      if (!p) continue;
      const t = p.tones[n], exact = t.name.toLowerCase() === text(x).toLowerCase();
      d[p.on] = 1; p.put(d, t.v);
      (exact ? r.mapped : r.approximated).push(exact ? `Tone ${t.name}` : `${text(x)} > tone ${t.name}`);
      const semi = (num(x.coarse) ? x.coarse : 0) + 12 * (c?.voice?.octave ?? 0), oct = clamp(semi / 12, -2, 2);
      d[p.octave] = 64 + oct;
      if (oct * 12 !== semi) r.approximated.push('Tuning > octaves');
      if (p.fine && num(x.fine)) d[p.fine] = 64 + clamp(x.fine, -50, 50);
      put(p.level, 127 * Math.min(1, x.level ?? 1) * (isOrgan ? 1 : c?.amp?.level ?? 1));
      if (p.mono && c?.voice?.mode) d[p.mono] = { mono: 0, unison: 0, legato: 2 }[c.voice.mode] ?? 1;
      if (p.portamento && c?.voice?.portamento) { d[p.portamento[0]] = c.voice.portamento.on ? 1 : 0; put(p.portamento[1], 127 * (c.voice.portamento.time ?? 0)); }
    }
    if (bend !== undefined && num(c?.voice?.bendUp)) d[bend] = clamp(c.voice.bendUp, 1, bendMax);
    if (lost) r.dropped.push(`${lost} oscillator(s) beyond the ${PARTS.length ? `${PARTS.length} parts` : 'drawbars'}`);
    effects();
    if (c?.filter) r.dropped.push('Filter');
    if (c?.amp?.env && ((c.amp.env.attack ?? 0) > 0.05 || (c.amp.env.sustain ?? 1) < 0.95)) r.dropped.push('Envelopes');
    if (c?.lfo?.length) r.dropped.push('LFOs');
    return { data: safe(d), report: tidy(r), choices: [] };

    function effects() {
      d[O.vibrato[0]] = 0; d[O.overdrive] = 0; d[O.rotary] = O.rotaryOff ? 1 : 0; d[REV.level] = 0;
      if (FX) FX.put(d, 0);
      let used = !FX || !want.length;
      for (const [k, e] of Object.entries(c?.effects ?? {})) {
        if (!e || (e.level ?? 0) <= 0) continue;
        const t = String(e.type || k), level = Math.min(1, e.level), exact = FX ? FX.names.findIndex((s) => s.toLowerCase() === t.toLowerCase()) : -1;
        const kind = /^(reverb|delay|rotary)$/.test(k) ? k : /vibr/i.test(t) ? 'vibrato' : effectKind(t) || effectKind(k);
        if (k === 'reverb' || (kind === 'reverb' && exact < 0)) {
          const want = /room|plate/i.test(t) ? 'Room' : /church|cathed/i.test(t) ? 'Church' : /spring/i.test(t) ? 'Spring' : 'Hall';
          d[REV.type] = Math.max(0, REV.names.indexOf(want)); put(REV.level, 127 * level);
          put(O.reverb, 127); for (const p of PARTS) put(p.reverb, 127);
          r.mapped.push('Reverb');
        } else if (isOrgan && (kind === 'rotary' || /leslie/i.test(t))) { d[O.rotary] = O.rotaryOff ? 0 : 1; d[O.speed] = num(e.rate) && e.rate > 0.5 ? 127 : 0; r.mapped.push('Rotary'); }
        else if (isOrgan && (kind === 'overdrive' || kind === 'distortion')) { put(O.overdrive, 127 * level); r.mapped.push('Overdrive'); }
        else if (isOrgan && (kind === 'vibrato' || kind === 'chorus')) { d[O.vibrato[0]] = 1; d[O.vibrato[1]] = (kind === 'vibrato' ? 0 : 3) + clamp(3 * level - 1, 0, 2); r.approximated.push(`Vibrato and chorus > ${VIB[d[O.vibrato[1]]]}`); }
        else if (!used && (exact > 0 || FX.kinds[kind])) { const n = exact > 0 ? exact : FX.kinds[kind]; used = true; d[FX.on] = 1; FX.put(d, n); (exact > 0 ? r.mapped : r.approximated).push(exact > 0 ? `Effect ${FX.names[n]}` : `Effect ${t} > ${FX.names[n]} (its settings at their first values)`); }
        else r.dropped.push(`Effect ${t}`);
      }
    }
  }
  return { toCommon, fromCommon };
}
