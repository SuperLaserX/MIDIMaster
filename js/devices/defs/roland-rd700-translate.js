// Setups of the Roland RD-700 in the shared sound model (core/mainlib/common.js): the keyboard zones that are on are sampled tones by
// their names; a tone wheel tone is its nine drawbars as sine partials. docs/devices/roland-rd700.md
import { COMMON_MODEL, emptyReport, unit } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, tidy, nearestName, effectKind, hashBytes } from './translate-helpers.js';

const isNum = Number.isFinite, SEMIS = [-12, 7, 0, 12, 19, 24, 28, 31, 36];
const PLAIN = { saw: 'Saw Mass', supersaw: 'Saw Mass', square: 'SquareLead 1', pulse: 'SquareLead 2', triangle: 'JX SqrCarpet', sine: 'Mellow Bars', '': 'Soft Pad 1' };
/** Multi-effects for a kind of effect of another instrument. */
const KINDS = { eq: 1, overdrive: 2, distortion: 3, phaser: 4, enhancer: 6, wah: 7, rotary: 8, compressor: 9, limiter: 10, chorus: 14, flanger: 15, delay: 17, pitch: 22, reverb: 24, tremolo: 62, pan: 63 };

/** P: the offsets of the blocks (local 13 bytes, part 16, tone 14, wheel 11 bytes each); see roland-rd700.js for the rest. */
export function rdTranslator({ family, size, init, safe, nameOf, setName, PLACE: P, TONE_AT, TONES, WHEELS, toneGet, tonePut, FX, fxNames, setFx }) {
  const zones = [0, 1, 2].map((i) => P.local + 13 * i), partAt = (z, d) => d[z + 12], names = TONES.map((t) => t.name), effects = fxNames('mfx');
  const param = (d, kind, k) => { const o = P[kind] + FX[kind].first + 4 * k; return d[o] * 4096 + d[o + 1] * 256 + d[o + 2] * 16 + d[o + 3] - 32768; };

  function toCommon(d) {
    // the zones that sound: with the mode Single only Upper 1
    const mode = d[0x4f], on = zones.filter((z, i) => (i === 0 ? d[z + 5] || mode === 0 : d[z + 5] && (mode === 3 || mode === i)));
    const osc = on.flatMap((z) => {
      const n = partAt(z, d), p = P.part + 16 * n, t = P.tone + 14 * n, v = toneGet(d, p), wheel = WHEELS.indexOf(v), coarse = d[z + 4] - 64 + d[t] - 64, fine = d[t + 1] - 64, level = on.length > 1 ? unit(d[p + 4]) : 1; // (one zone: its level is the level of the sound)
      if (wheel >= 0) return SEMIS.map((s, i) => ({ on: d[P.wheel + 11 * wheel + 2 + i] > 0, wave: 'sine', coarse: s + coarse, fine, level: (level * d[P.wheel + 11 * wheel + 2 + i]) / 8 }));
      return [{ on: true, wave: `rom:${TONE_AT.get(v)?.name ?? 'Tone'}`, coarse, fine, level }];
    });
    const n = partAt(zones[0], d), t = P.tone + 14 * n, mfx = d[P.mfx], chorus = d[P.chorus];
    return {
      model: COMMON_MODEL, kind: 'patch', name: nameOf(d).trim() || 'Setup', osc,
      voice: { mode: ['mono', 'poly', 'legato'][d[t + 3]], bendUp: d[t + 10], bendDown: d[t + 10], portamento: { on: !!d[t + 4], time: unit(d[t + 5]) } },
      amp: { level: on.length > 1 ? 1 : unit(d[P.part + 16 * partAt(on[0] ?? zones[0], d) + 4]) },
      effects: {
        ...(d[0x68] && mfx && d[P.part + 16 * n + 6] ? { modulation: { type: effects[mfx], level: 1 } } : {}),
        ...(chorus && d[P.chorus + 1] ? (chorus === 1 ? { chorus: { type: 'chorus', level: unit(d[P.chorus + 1]) * unit(d[t + 11]), rate: Math.min(1, param(d, 'chorus', 0) / 125) } } : { delay: { type: 'delay', level: unit(d[P.chorus + 1]) * unit(d[t + 11]) } }) : {}),
        ...(d[P.reverb] && d[P.reverb + 1] ? { reverb: { type: ['', 'Reverb', 'Room', 'Hall', 'Plate'][d[P.reverb]], level: unit(d[P.reverb + 1]) * unit(d[t + 12]) } } : {}),
      },
      extra: { family, model: family, match: hashBytes(d), setup: toBase64(d) },
    };
  }

  function fromCommon(c, base) {
    const r = emptyReport();
    if (c?.extra?.family === family && c.extra.setup) {
      const d = fromBase64(c.extra.setup);
      if (d.length === size) { r.mapped.push('the whole setup (the same instrument)'); return { data: safe(d), report: tidy(r), choices: [] }; }
    }
    const d = base?.length === size ? safe(base) : init();
    if (c?.name) setName(d, String(c.name).replace(/[^ -~]/g, ' '));
    const all = (c?.osc ?? []).filter((x) => x && x.on !== false && (x.level ?? 1) > 0), sines = all.filter((x) => x.wave === 'sine'), isOrgan = sines.length > 1, jobs = [];
    if (isOrgan) jobs.push({ wheel: true });
    for (const x of isOrgan ? all.filter((o) => o.wave !== 'sine') : all) jobs.push({ x });
    if (!jobs.length) jobs.push({ x: { wave: 'saw' } });
    const used = jobs.slice(0, 3), text = (x) => String(x.wave ?? 'saw').replace(/^\w+:/, ''), sampled = (x) => /^(rom|sample):/.test(x.wave ?? '');
    if (jobs.length > 3) r.dropped.push(`${jobs.length - 3} oscillator(s) beyond the three zones`);
    d[0x4f] = [0, 1, 3][used.length - 1];
    zones.forEach((z, i) => {
      const job = used[i], p = P.part + 16 * i, t = P.tone + 14 * i;
      d[z + 5] = job ? 1 : 0;
      if (!job) return;
      d[z] = 21; d[z + 1] = 108; d[z + 12] = i; d[t] = 64; d[t + 1] = 64;
      const amp = c?.amp?.level ?? 1;
      if (job.wheel) {
        const bars = Array(9).fill(0);
        let far = false;
        for (const x of sines) { const semi = isNum(x.coarse) ? x.coarse : 0, [off, k] = SEMIS.map((s, n) => [Math.abs(s - semi), n]).sort((a, b) => a[0] - b[0])[0]; if (off) far = true; bars[k] = Math.max(bars[k], clamp(8 * Math.min(1, x.level ?? 1), 0, 8)); }
        tonePut(d, p, WHEELS[0]); d[P.wheel] = 0; d.set(bars, P.wheel + 2); d[z + 4] = 64; d[p + 4] = clamp(127 * Math.min(1, amp), 0, 127);
        (far ? r.approximated : r.mapped).push(far ? 'Oscillators > drawbars (sine tones at fixed pitches)' : 'Drawbars');
      } else {
        const x = job.x, near = sampled(x) ? nearestName(text(x), names) : -1, n = near >= 0 ? near : Math.max(0, names.indexOf(PLAIN[x.wave] ?? PLAIN[''])), exact = names[n].toLowerCase() === text(x).toLowerCase();
        tonePut(d, p, TONES[n].v);
        (exact ? r.mapped : r.approximated).push(exact ? `Tone ${names[n]}` : `${text(x)} > tone ${names[n]}`);
        const semi = (isNum(x.coarse) ? x.coarse : 0) + 12 * (c?.voice?.octave ?? 0);
        d[z + 4] = 64 + clamp(semi, -48, 48);
        if (isNum(x.fine)) d[t + 1] = 64 + clamp(x.fine, -50, 50);
        d[p + 4] = clamp(127 * Math.min(1, (x.level ?? 1) * amp), 0, 127);
      }
      const v = c?.voice ?? {};
      if (v.mode) d[t + 3] = { mono: 0, unison: 0, legato: 2 }[v.mode] ?? 1;
      if (v.portamento) { d[t + 4] = v.portamento.on ? 1 : 0; if (isNum(v.portamento.time)) d[t + 5] = clamp(127 * v.portamento.time, 0, 127); }
      if (isNum(v.bendUp)) d[t + 10] = clamp(v.bendUp, 0, 24);
    });
    putEffects(used.length);
    if (c?.filter) r.dropped.push('Filter');
    if (c?.amp?.env && ((c.amp.env.attack ?? 0) > 0.05 || (c.amp.env.sustain ?? 1) < 0.95)) r.dropped.push('Envelopes');
    if (c?.lfo?.length) r.dropped.push('LFOs');
    return { data: safe(d), report: tidy(r), choices: [] };

    function putEffects(parts) {
      const send = (k, v) => { for (let i = 0; i < parts; i++) d[P.tone + 14 * i + k] = v; };
      d[0x68] = 0; setFx(d, 'mfx', 0); setFx(d, 'chorus', 0); setFx(d, 'reverb', 0); send(11, 0); send(12, 0);
      const mfx = (n, exact, word) => { d[0x68] = 1; d[0x69] = 0; d[0x6a] = 2; setFx(d, 'mfx', n); for (let i = 0; i < parts; i++) d[P.part + 16 * i + 6] = 1; (exact ? r.mapped : r.approximated).push(exact ? `Effect ${effects[n]}` : `Effect ${word} > ${effects[n]} (its settings at their first values)`); };
      for (const [k, e] of Object.entries(c?.effects ?? {})) {
        if (!e || (e.level ?? 0) <= 0) continue;
        const word = String(e.type || k), level = clamp(127 * Math.min(1, e.level), 0, 127), exact = effects.findIndex((s) => s.toLowerCase() === word.toLowerCase()), kind = /^(reverb|delay|rotary)$/.test(k) ? k : effectKind(word) || effectKind(k);
        if (k === 'reverb' || (kind === 'reverb' && exact < 0)) { setFx(d, 'reverb', /room/i.test(word) ? 2 : /plate/i.test(word) ? 4 : 3); d[P.reverb + 1] = 127; send(12, level); r.mapped.push('Reverb'); }
        else if (exact > 0 && !d[P.mfx]) mfx(exact, true, word);
        else if ((kind === 'chorus' || kind === 'delay') && !d[P.chorus]) { setFx(d, 'chorus', kind === 'chorus' ? 1 : 2); d[P.chorus + 1] = 127; d[P.chorus + 2] = 0; send(11, level); r.mapped.push(kind === 'chorus' ? 'Chorus' : 'Delay'); }
        else if (KINDS[kind] && !d[P.mfx]) mfx(KINDS[kind], false, word);
        else r.dropped.push(`Effect ${word}`);
      }
    }
  }
  return { toCommon, fromCommon };
}
