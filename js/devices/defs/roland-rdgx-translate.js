// Setups and live sets of the Roland RD-700GX family in the shared sound model (core/mainlib/common.js): the zones or layers that are on
// are sampled tones by their names; a tone wheel tone is its nine drawbars as sine partials. docs/devices/roland-rd700gx.md
import { COMMON_MODEL, emptyReport, unit } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, tidy, nearestName, effectKind, hashBytes } from './translate-helpers.js';

const isNum = Number.isFinite, SEMIS = [-12, 7, 0, 12, 19, 24, 28, 31, 36];
/** Tones for plain waves, by name; the first one that the unit has. */
const PLAIN = { saw: ['Saw Lead 1'], square: ['Square Lead', 'Simple SQR'], sine: ['Simple Sine', '2600 Sine'] }, LIKE = { supersaw: 'saw', pulse: 'square', triangle: 'sine' };
/** Multi-effects for a kind of effect of another instrument. */
const KINDS = { eq: 'Equalizer', overdrive: 'Overdrive', distortion: 'Distortion', phaser: 'Phaser', enhancer: 'Enhancer', wah: 'Auto wah', filter: 'Super filter', rotary: 'Rotary', compressor: 'Compressor', limiter: 'Limiter', gate: 'Gate', chorus: 'Chorus', flanger: 'Flanger', delay: 'Delay', pitch: 'Pitch shifter', reverb: 'Reverb', tremolo: 'Tremolo', pan: 'Auto pan', ring: 'Ring modulator', slicer: 'Slicer', lofi: 'LoFi compress' };

/**
 * family: its name in the library; zones: how many zones or layers; size, init, safe, nameOf, setName: the object; zone(d, i): the offsets of zone or layer i ({on, low, high,
 * transpose, tone, level, coarse, fine, mono, porta, time, bend, chorus, reverb, wheel (none: no drawbars)}); toneGet, tonePut, TONE_AT,
 * TONES, WHEELS: its tones; effects: names of the multi-effects; at: offsets of the
 * effect blocks and of the zone whose effect works; mfxType(d), setFx(d, kind, type).
 */
export function rdgxTranslator({ family, zones: many, size, init, safe, nameOf, setName, zone, toneGet, tonePut, TONE_AT, TONES, WHEELS, effects, at, mfxType, setFx }) {
  const ZONES = Array.from({ length: many }, (_, i) => i), names = TONES.map((t) => t.name), plain = (w) => Math.max(0, ...(PLAIN[LIKE[w] ?? w] ?? PLAIN.saw).map((s) => names.indexOf(s)));

  function toCommon(d) {
    const zones = ZONES.map((i) => zone(d, i)), on = zones.filter((z) => d[z.on]), first = on[0] ?? zones[0];
    const osc = on.flatMap((z) => {
      const v = toneGet(d, z.tone), wheel = z.wheel !== undefined && WHEELS.includes(v), coarse = d[z.transpose] - 64 + d[z.coarse] - 64, fine = d[z.fine] - 64, level = on.length > 1 ? unit(d[z.level]) : 1; // (one zone: its level is the level of the sound)
      if (wheel) return SEMIS.map((s, i) => ({ on: d[z.wheel + 2 + i] > 0, wave: 'sine', coarse: s + coarse, fine, level: (level * d[z.wheel + 2 + i]) / 8 }));
      return [{ on: true, wave: `rom:${TONE_AT.get(v)?.name ?? 'Tone'}`, coarse, fine, level }];
    });
    const mfx = mfxType(d), chorus = d[at.chorus], send = (o, k) => unit(d[o]) * unit(d[k]);
    return {
      model: COMMON_MODEL, kind: 'patch', name: nameOf(d).trim() || 'Sound', osc,
      voice: { mode: ['mono', 'poly', 'legato'][d[first.mono]], bendUp: d[first.bend], bendDown: d[first.bend], portamento: { on: !!d[first.porta], time: unit(d[first.time] * 16 + d[first.time + 1]) } },
      amp: { level: on.length > 1 ? 1 : unit(d[first.level]) },
      effects: {
        ...(mfx && d[at.mfx] ? { modulation: { type: effects[mfx], level: 1 } } : {}),
        ...(chorus ? { [chorus === 2 ? 'delay' : 'chorus']: { type: chorus === 2 ? 'delay' : 'chorus', level: send(at.chorus + 1, first.chorus) } } : {}),
        ...(d[at.reverb] ? { reverb: { type: ['', 'Reverb', 'Room', 'Hall', 'Plate', 'Reverb', 'Cathedral'][d[at.reverb]], level: send(at.reverb + 1, first.reverb) } } : {}),
      },
      extra: { family, model: family, match: hashBytes(d), setup: toBase64(d) },
    };
  }

  function fromCommon(c, base) {
    const r = emptyReport();
    if (c?.extra?.family === family && c.extra.setup) {
      const d = fromBase64(c.extra.setup);
      if (d.length === size) { r.mapped.push('the whole sound (the same instrument)'); return { data: safe(d), report: tidy(r), choices: [] }; }
    }
    const d = base?.length === size ? safe(base) : init();
    if (c?.name) setName(d, String(c.name).replace(/[^ -~]/g, ' '));
    const all = (c?.osc ?? []).filter((x) => x && x.on !== false && (x.level ?? 1) > 0), sines = all.filter((x) => x.wave === 'sine'), isOrgan = sines.length > 1 && zone(d, 0).wheel !== undefined, jobs = [];
    if (isOrgan) jobs.push({ wheel: true });
    for (const x of isOrgan ? all.filter((o) => o.wave !== 'sine') : all) jobs.push({ x });
    if (!jobs.length) jobs.push({ x: { wave: 'saw' } });
    const used = jobs.slice(0, many), text = (x) => String(x.wave ?? 'saw').replace(/^\w+:/, ''), sampled = (x) => /^(rom|sample):/.test(x.wave ?? '');
    if (jobs.length > many) r.dropped.push(`${jobs.length - many} oscillator(s) beyond the ${many} zones`);
    for (const i of ZONES) {
      const job = used[i], z = zone(d, i, true);
      d[z.on] = job ? 1 : 0;
      if (!job) continue;
      d[z.low] = 0; d[z.high] = 87; d[z.transpose] = 64; d[z.coarse] = 64; d[z.fine] = 64;
      const amp = c?.amp?.level ?? 1, v = c?.voice ?? {};
      if (job.wheel) {
        const bars = Array(9).fill(0);
        let far = false;
        for (const x of sines) { const semi = isNum(x.coarse) ? x.coarse : 0, [off, k] = SEMIS.map((s, n) => [Math.abs(s - semi), n]).sort((a, b) => a[0] - b[0])[0]; if (off) far = true; bars[k] = Math.max(bars[k], clamp(8 * Math.min(1, x.level ?? 1), 0, 8)); }
        tonePut(d, z.tone, WHEELS[0], i); d[z.wheel] = 0; d.set(bars, z.wheel + 2); d[z.level] = clamp(127 * Math.min(1, amp), 0, 127);
        (far ? r.approximated : r.mapped).push(far ? 'Oscillators > drawbars (sine tones at fixed pitches)' : 'Drawbars');
      } else {
        const x = job.x, near = sampled(x) ? nearestName(text(x), names) : -1, n = near >= 0 ? near : plain(x.wave ?? 'saw'), exact = names[n].toLowerCase() === text(x).toLowerCase();
        tonePut(d, z.tone, TONES[n].v, i);
        (exact ? r.mapped : r.approximated).push(exact ? `Tone ${names[n]}` : `${text(x)} > tone ${names[n]}`);
        d[z.transpose] = 64 + clamp((isNum(x.coarse) ? x.coarse : 0) + 12 * (v.octave ?? 0), -48, 48);
        if (isNum(x.fine)) d[z.fine] = 64 + clamp(x.fine, -50, 50);
        d[z.level] = clamp(127 * Math.min(1, (x.level ?? 1) * amp), 0, 127);
      }
      if (v.mode) d[z.mono] = { mono: 0, unison: 0, legato: 2 }[v.mode] ?? 1;
      if (v.portamento) { d[z.porta] = v.portamento.on ? 1 : 0; if (isNum(v.portamento.time)) { const t = clamp(127 * v.portamento.time, 0, 127); d[z.time] = t >> 4; d[z.time + 1] = t & 15; } }
      if (isNum(v.bendUp)) d[z.bend] = clamp(v.bendUp, 0, 24);
    }
    putEffects(used.map((_, i) => zone(d, i)));
    if (c?.filter) r.dropped.push('Filter');
    if (c?.amp?.env && ((c.amp.env.attack ?? 0) > 0.05 || (c.amp.env.sustain ?? 1) < 0.95)) r.dropped.push('Envelopes');
    if (c?.lfo?.length) r.dropped.push('LFOs');
    return { data: safe(d), report: tidy(r), choices: [] };

    function putEffects(zones) {
      const send = (k, v) => { for (const z of zones) d[z[k]] = v; };
      for (const k of ['mfx', 'chorus', 'reverb']) setFx(d, k, 0);
      send('chorus', 0); send('reverb', 0);
      const mfx = (n, exact, word) => { d[at.mfx] = 1; setFx(d, 'mfx', n); if (zones.length > 1 && at.source !== undefined) { d[at.source] = 0; d[at.source + 1] = 2; } (exact ? r.mapped : r.approximated).push(exact ? `Effect ${effects[n]}` : `Effect ${word} > ${effects[n]} (its settings at their first values)`); };
      for (const [k, e] of Object.entries(c?.effects ?? {})) {
        if (!e || (e.level ?? 0) <= 0) continue;
        const word = String(e.type || k), level = clamp(127 * Math.min(1, e.level), 0, 127), exact = effects.findIndex((s) => s.toLowerCase() === word.toLowerCase()), kind = /^(reverb|delay|rotary)$/.test(k) ? k : effectKind(word) || effectKind(k), like = effects.indexOf(KINDS[kind]);
        if (k === 'reverb' || (kind === 'reverb' && exact < 0)) { setFx(d, 'reverb', /room/i.test(word) ? 2 : /plate/i.test(word) ? 4 : /cath/i.test(word) ? 6 : /hall/i.test(word) ? 3 : 1); d[at.reverb + 1] = 127; send('reverb', level); r.mapped.push('Reverb'); }
        else if (k !== 'chorus' && k !== 'delay' && exact > 0 && !mfxType(d)) mfx(exact, true, word);
        else if ((kind === 'chorus' || kind === 'delay') && !d[at.chorus]) { setFx(d, 'chorus', kind === 'chorus' ? 1 : 2); d[at.chorus + 1] = 127; d[at.chorus + 2] = 0; send('chorus', level); r.mapped.push(kind === 'chorus' ? 'Chorus' : 'Delay'); }
        else if (like > 0 && !mfxType(d)) mfx(like, false, word);
        else r.dropped.push(`Effect ${word}`);
      }
    }
  }
  return { toCommon, fromCommon };
}
