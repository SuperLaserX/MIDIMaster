// Live sets of the Roland RD-800 and programs of the RD-2000 in the shared sound model (core/mainlib/common.js): the layers or zones that
// are on are sampled tones by their names; an organ tone with harmonic bars is its nine bars as sine partials. docs/devices/roland-rd800.md
import { COMMON_MODEL, emptyReport, unit } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, tidy, nearestName, effectKind, hashBytes } from './translate-helpers.js';

const isNum = Number.isFinite, SEMIS = [-12, 7, 0, 12, 19, 24, 28, 31, 36], BAR0 = 64;
/** Tones for plain waves, by name; the first one that the unit has. */
const PLAIN = { saw: ['Saw Lead 1', 'Saw Lead'], square: ['Square Lead', 'Square Lead1', 'Simple SQR'], sine: ['Simple Sine', 'Sine Lead'] }, LIKE = { supersaw: 'saw', pulse: 'square', triangle: 'sine' };
/** Effects for a kind of effect of another instrument. */
const KINDS = { eq: 'Equalizer', overdrive: 'Overdrive', distortion: 'Distortion', phaser: 'Phaser 1', enhancer: 'Enhancer', wah: 'Auto wah', filter: 'Super filter', rotary: 'Rotary', compressor: 'Compressor', limiter: 'Limiter', gate: 'Gate', chorus: 'Chorus', flanger: 'Flanger', pitch: '2 voice pitch shifter', tremolo: 'Tremolo', pan: 'Auto pan', ring: 'Ring modulator', slicer: 'Slicer', lofi: 'LoFi compress' };
const LATER = new Set(['rotary', 'tremolo', 'pan']); // the kinds that go into the second effect of a layer

/**
 * family: its name in the library; zones: how many layers or zones; fxZones: how many of them have effects; size, init, safe, nameOf, setName:
 * the object; toneGet, tonePut, TONE_AT, TONES, WHEELS: its tones; effects: the names of the effect types, amps: those of the second effect;
 * zone(i): the offsets of layer i; fx(n), delay, reverb: the offsets of the effect blocks; fxType(d, n), setFx(d, kind, n, type).
 */
export function rdTranslator({ family, kin = [], zones: many, fxZones, size, init, safe, nameOf, setName, toneGet, tonePut, TONE_AT, TONES, WHEELS, effects, amps, zone, fx, delay, reverb, fxType, setFx }) {
  const ZONES = Array.from({ length: many }, (_, i) => i), names = TONES.map((t) => t.name), plain = (w) => Math.max(0, ...(PLAIN[LIKE[w] ?? w] ?? PLAIN.saw).map((s) => names.indexOf(s)));

  function toCommon(d) {
    const on = ZONES.filter((i) => d[zone(i).on]), n = on[0] ?? 0, first = zone(n);
    const osc = on.flatMap((i) => {
      const z = zone(i), v = toneGet(d, i), coarse = d[z.transpose] - 64 + d[z.coarse] - 64, fine = d[z.fine] - 64, level = on.length > 1 ? unit(d[z.level]) : 1; // (one layer: its level is the level of the sound)
      if (WHEELS.includes(v)) return SEMIS.map((s, k) => ({ on: d[z.bars + k] > BAR0, wave: 'sine', coarse: s + coarse, fine, level: (level * (d[z.bars + k] - BAR0)) / 8 }));
      return [{ on: true, wave: `rom:${TONE_AT.get(v)?.name ?? 'Tone'}`, coarse, fine, level }];
    });
    const runs = [0, 1].filter((k) => n < fxZones && d[fx(2 * n + k)]).map((k) => effects[fxType(d, 2 * n + k)]);
    return {
      model: COMMON_MODEL, kind: 'patch', name: nameOf(d).trim() || 'Sound', osc,
      voice: { mode: ['mono', 'poly', 'legato'][d[first.mono]] ?? 'poly', bendUp: d[first.bend], bendDown: d[first.bend], portamento: { on: d[first.porta] === 1, time: unit(d[first.time] * 16 + d[first.time + 1]) } },
      amp: { level: on.length > 1 ? 1 : unit(d[first.level]) },
      effects: {
        ...(runs[0] ? { modulation: { type: runs[0], level: 1 } } : {}), ...(runs[1] ? { tremolo: { type: runs[1], level: 1 } } : {}),
        ...(d[delay] ? { delay: { type: 'Delay', level: unit(d[delay + 3]) * unit(d[first.delay]) } } : {}),
        ...(d[first.reverb] ? { reverb: { type: 'Reverb', level: unit(d[reverb + 1]) * unit(d[first.reverb]) } } : {}),
      },
      extra: { family, model: family, match: hashBytes(d), setup: toBase64(d) },
    };
  }

  /** The RD-2000 EX has one value more for each zone, at the end: a sound of the RD-2000, or an older one, is that much shorter. */
  const fit = (d) => { if (Math.abs(d.length - size) !== many) return d; const out = init(); out.set(d.subarray(0, size)); return out; };

  function fromCommon(c, base) {
    const r = emptyReport();
    if (c?.extra?.family === family && c.extra.setup) {
      const d = fit(fromBase64(c.extra.setup));
      if (d.length === size) { r.mapped.push('the whole sound (the same instrument)'); return { data: safe(d), report: tidy(r), choices: [] }; }
    }
    if (kin.includes(c?.extra?.family) && c.extra.setup) { // the same map in another unit: whole, if this one has the tones
      const d = fit(fromBase64(c.extra.setup));
      if (d.length === size && ZONES.every((i) => !d[zone(i).on] || TONE_AT.has(toneGet(d, i)))) { r.mapped.push('the whole sound (the same address map)'); return { data: safe(d), report: tidy(r), choices: [] }; }
    }
    const d = base?.length === size ? safe(base) : init();
    if (c?.name) setName(d, String(c.name).replace(/[^ -~]/g, ' '));
    const all = (c?.osc ?? []).filter((x) => x && x.on !== false && (x.level ?? 1) > 0), sines = all.filter((x) => x.wave === 'sine'), isOrgan = sines.length > 1;
    const jobs = [...(isOrgan ? [{ wheel: true }] : []), ...(isOrgan ? all.filter((o) => o.wave !== 'sine') : all).map((x) => ({ x }))];
    if (!jobs.length) jobs.push({ x: { wave: 'saw' } });
    const used = jobs.slice(0, many), text = (x) => String(x.wave ?? 'saw').replace(/^\w+:/, ''), sampled = (x) => /^(rom|sample):/.test(x.wave ?? '');
    if (jobs.length > many) r.dropped.push(`${jobs.length - many} oscillator(s) beyond the ${many} layers`);
    for (const i of ZONES) {
      const job = used[i], z = zone(i);
      d[z.on] = job ? 1 : 0;
      if (!job) continue;
      d[z.low] = 21; d[z.high] = 108; d[z.transpose] = 64; d[z.coarse] = 64; d[z.fine] = 64;
      const amp = c?.amp?.level ?? 1, v = c?.voice ?? {};
      if (job.wheel) {
        const bars = Array(9).fill(0);
        let far = false;
        for (const x of sines) { const semi = isNum(x.coarse) ? x.coarse : 0, [off, k] = SEMIS.map((s, n) => [Math.abs(s - semi), n]).sort((a, b) => a[0] - b[0])[0]; if (off) far = true; bars[k] = Math.max(bars[k], clamp(8 * Math.min(1, x.level ?? 1), 0, 8)); }
        tonePut(d, i, WHEELS[0]); d.set(bars.map((b) => b + BAR0), z.bars); d[z.level] = clamp(127 * Math.min(1, amp), 0, 127);
        (far ? r.approximated : r.mapped).push(far ? 'Oscillators > drawbars (sine tones at fixed pitches)' : 'Drawbars');
      } else {
        const x = job.x, near = sampled(x) ? nearestName(text(x), names) : -1, n = near >= 0 ? near : plain(x.wave ?? 'saw'), exact = names[n].toLowerCase() === text(x).toLowerCase();
        tonePut(d, i, TONES[n].v);
        (exact ? r.mapped : r.approximated).push(exact ? `Tone ${names[n]}` : `${text(x)} > tone ${names[n]}`);
        d[z.transpose] = 64 + clamp((isNum(x.coarse) ? x.coarse : 0) + 12 * (v.octave ?? 0), -48, 48);
        if (isNum(x.fine)) d[z.fine] = 64 + clamp(x.fine, -50, 50);
        d[z.level] = clamp(127 * Math.min(1, (x.level ?? 1) * amp), 0, 127);
      }
      if (v.mode) d[z.mono] = { mono: 0, unison: 0, legato: 2 }[v.mode] ?? 1;
      if (v.portamento) { d[z.porta] = v.portamento.on ? 1 : 0; if (isNum(v.portamento.time)) { const t = clamp(127 * v.portamento.time, 0, 127); d[z.time] = t >> 4; d[z.time + 1] = t & 15; } }
      if (isNum(v.bendUp)) d[z.bend] = clamp(v.bendUp, 0, 24);
    }
    putEffects(used.map((_, i) => i));
    if (c?.filter) r.dropped.push('Filter');
    if (c?.amp?.env && ((c.amp.env.attack ?? 0) > 0.05 || (c.amp.env.sustain ?? 1) < 0.95)) r.dropped.push('Envelopes');
    if (c?.lfo?.length) r.dropped.push('LFOs');
    return { data: safe(d), report: tidy(r), choices: [] };

    function putEffects(layers) {
      const send = (k, v) => { for (const i of layers) d[zone(i)[k]] = v; }, own = layers.filter((i) => i < fxZones), busy = [false, false];
      for (const i of layers) if (i < fxZones) { d[fx(2 * i)] = 0; d[fx(2 * i + 1)] = 0; }
      d[delay] = 0; send('delay', 0); send('reverb', 0);
      /** The type goes into the second effect of each layer where it is one of its types, else into the first. */
      const run = (t, exact, word, second) => {
        const k = second && amps.includes(t) ? 1 : 0;
        if (busy[k]) { r.dropped.push(`Effect ${word}`); return; }
        busy[k] = true;
        for (const i of own) { setFx(d, 'mfx', 2 * i + k, t); d[fx(2 * i + k)] = 1; }
        (exact ? r.mapped : r.approximated).push(exact ? `Effect ${effects[t]}` : `Effect ${word} > ${effects[t]} (its settings at their first values)`);
      };
      for (const [k, e] of Object.entries(c?.effects ?? {})) {
        if (!e || (e.level ?? 0) <= 0) continue;
        const word = String(e.type || k), level = clamp(127 * Math.min(1, e.level), 0, 127), exact = effects.findIndex((s) => s.toLowerCase() === word.toLowerCase()), kind = /^(reverb|delay|rotary)$/.test(k) ? k : effectKind(word) || effectKind(k);
        if (k === 'reverb' || (kind === 'reverb' && exact < 0)) { setFx(d, 'reverb', 0, 3); d[reverb + 1] = 127; send('reverb', level); r.mapped.push('Reverb'); }
        else if (kind === 'delay' && !d[delay]) { setFx(d, 'delay', 0, 1); d[delay] = 1; d[delay + 3] = 127; send('delay', level); r.mapped.push('Delay'); }
        else if (exact >= 0 && exact !== effects.indexOf('Sympathetic resonance')) run(exact, true, word, k === 'tremolo' || LATER.has(kind));
        else if (KINDS[kind]) { const like = LATER.has(kind) ? amps.find((t) => effects[t].startsWith(KINDS[kind])) : undefined; run(like ?? effects.indexOf(KINDS[kind]), false, word, like !== undefined); }
        else r.dropped.push(`Effect ${word}`);
      }
    }
  }
  return { toCommon, fromCommon };
}
