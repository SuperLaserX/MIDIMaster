// Patches of the Hammond XK-4 / XK-7 / SK PRO generation <-> the shared synth model (core/mainlib/common.js). An organ part is nine sine
// partials at the drawbars' pitches; the mono synth and the sampled voices of the SK PRO keep their filter and envelopes. Between editors
// of the same unit a page comes back exactly from `extra`.
import { COMMON_MODEL, emptyReport, unit } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes, clamp, adsr } from './translate-helpers.js';
import { upTo } from './hammond-packets.js';

const SEMIS = [-12, 7, 0, 12, 19, 24, 28, 31, 36], FX1 = ['tremolo', 'wah', 'ring modulator', 'compressor'], FX2 = ['auto pan', 'phaser', 'flanger', 'chorus', 'delay'];
const ALL_FX = ['tremolo', 'auto pan', 'wah', 'ring modulator', 'phaser', 'flanger', 'chorus', 'delay'];
const bar = (c, n) => (typeof c.bars === 'string' || c.bars < 0x100 ? `${c.bars}.${n}` : (c.bars + n).toString(16));
const REVERBS = ['Room', 'Room', 'Live', 'Hall', 'Hall', 'Church', 'Plate', 'Spring'];
const num = (v) => typeof v === 'number' && Number.isFinite(v), sampled = (o) => /^(rom|sample):/.test(o.wave || '');

export function armTranslate({ u, PAGES, initPage }) {
  /** Reads and writes values of a page by their ids. */
  const io = (page, d) => {
    const at = new Map(page.params.map((p) => [p.id, p]));
    return {
      has: (id) => at.has(id),
      get: (id) => { const p = at.get(id), v = d[p.offset] | (p.size === 2 ? d[p.offset + 1] << 8 : 0); return p.signed ? (v << 16) >> 16 : v; },
      put: (id, v) => { const p = at.get(id), lo = p.min ?? p.options[0][0], hi = p.max ?? p.options.at(-1)[0], x = clamp(v, Math.min(lo, 0), hi); d[p.offset] = x & 255; if (p.size === 2) d[p.offset + 1] = (x >> 8) & 255; },
    };
  };
  const envelope = (a, d, s, r) => adsr(unit(a), unit(d), unit(s), unit(r));
  const effectsOf = (x, c) => ({
    ...(c.drive && x.get(c.drive[0]) ? { distortion: { type: 'overdrive', level: unit(x.get(c.drive[1])) } } : {}),
    ...(c.fx1 && x.get(c.fx1[0]) ? { multi: { type: (c.fxAll ? ALL_FX : FX1)[x.get(c.fx1[1])] ?? 'tremolo', level: 0.5 } } : {}),
    ...(c.fx2 && x.get(c.fx2[0]) ? { multi2: { type: FX2[x.get(c.fx2[1])] ?? 'chorus', level: 0.5 } } : {}),
    ...(c.leslie && !x.get(c.leslie[0]) ? { rotary: { type: 'rotary', level: 1, rate: x.get(c.leslie[1]) ? 1 : 0.2 } } : {}),
    ...(c.vibrato && x.get(c.vibrato[0]) ? { modulation: { type: 'chorus', rate: 0.5, level: 0.5 } } : {}),
    ...(c.reverb && x.get(c.reverb[0]) ? { reverb: { type: REVERBS[x.get(c.reverb[1])] ?? 'Hall', level: unit(x.get(c.reverb[2])), time: unit(x.get(c.reverb[3])) } } : {}),
  });
  const TONE = (v) => (v - 9) / 9;

  function page(p) {
    const c = p.common, FAMILY = `${u.family}-${p.key}`, name = (d) => String.fromCharCode(...d.subarray(p.nameAt, p.nameAt + u.nameLength)).replace(/[^\x20-\x7e]/g, ' ').trimEnd();
    const exact = (d) => ({ family: FAMILY, model: u.family, match: hashBytes(d), sound: toBase64(d) });
    const same = (x, size) => { if (x?.extra?.family !== FAMILY || !x.extra.sound) return null; const d = fromBase64(x.extra.sound); return d.length === size ? d : null; };
    const setName = (d, t) => { for (let i = 0; i < u.nameLength; i++) { const k = String(t).charCodeAt(i); d[p.nameAt + i] = i < String(t).length && k >= 32 && k < 127 ? k : 32; } };
    if (!c) return {
      toCommon: (d) => ({ model: COMMON_MODEL, kind: 'sequence', name: name(d), extra: exact(d) }),
      fromCommon: (x, base) => { const r = emptyReport(), d = same(x, p.size); if (d) { r.mapped.push('all of it'); return { data: d, report: r }; } r.dropped.push(`everything: only another ${u.name} has this`); return { data: Uint8Array.from(base?.length === p.size ? base : initPage(p)()), report: r }; },
    };
    function toCommon(d) {
      const x = io(p, d), head = { model: COMMON_MODEL, kind: 'patch', name: name(d), extra: exact(d) }, plain = { level: 1, lfo1: 0, lfo2: 0, pan: 'off', env: { attack: 0, decay: 0, sustain: 1, release: 0 } };
      const tone = c.tone ? { tone: { bass: TONE(x.get(c.tone[0])), treble: TONE(x.get(c.tone[1])) } } : {};
      if (c.bars) return { ...head, voice: { mode: 'poly', octave: 0 }, osc: SEMIS.map((s, n) => ({ on: x.get(bar(c, n)) > 0, wave: 'sine', coarse: s, fine: 0, level: x.get(bar(c, n)) / 8 })), amp: plain, ...tone, effects: effectsOf(x, c) };
      if (c.mono) {
        const g = (n) => x.get(`${c.mono}.${n}`), t = g(16), wave = ['saw', 'saw', 'square', 'saw', 'sine', 'noise'][t] ?? 'saw';
        return { ...head, voice: { mode: 'mono', octave: g(14), bendUp: g(22), bendDown: g(23), portamento: { on: !!g(1), time: unit(g(3)) } }, osc: [{ on: true, wave, coarse: 0, fine: 0, level: 1, control1: unit(g(17)), control2: unit(g(18)) }],
          filter: { type: g(27) < 2 ? 'lpf' : 'hpf', slope: g(27) % 2 ? 24 : 12, cutoff: unit(g(29)), resonance: unit(g(30)), keyTrack: (g(31) - 64) / 64, envDepth: (g(32) - 64) / 64, lfo1: unit(g(34)), lfo2: 0, env: envelope(g(42), g(43), g(44), g(45)) },
          amp: { level: unit(g(36)), lfo1: unit(g(39)), lfo2: 0, pan: 'off', env: envelope(g(46), g(47), g(48), g(49)) }, lfo: [{ wave: ['triangle', 'square', 'square', 'saw', 'saw', 'sample-hold', 'sample-hold'][g(5)] ?? 'triangle', rate: unit(g(6)), fade: unit(g(7)) }], ...tone, effects: effectsOf(x, c) };
      }
      const G = c.parts, on = G.filter((g) => x.get(`${g}.0`)), g = on[0] ?? G[0], v = (n) => x.get(`${g}.${n}`);
      const kinds = p.params.find((q) => q.id === `${g}.52`).options;
      return { ...head, voice: { mode: 'poly', octave: 0 }, osc: on.map((k) => ({ on: true, wave: `rom:${kinds[x.get(`${k}.52`)]?.[1] ?? 'Sound'} ${x.get(`${k}.53`) + 1}`, coarse: x.get(`${k}.54`), fine: x.get(`${k}.55`) , level: unit(x.get(`${k}.81`)) })),
        filter: { type: v(68) ? 'hpf' : 'lpf', slope: 12, cutoff: unit(v(69)), resonance: unit(v(70)), keyTrack: Math.max(-1, Math.min(1, v(71) / 100)), envDepth: Math.max(-1, Math.min(1, v(78) / 100)), lfo1: 0, lfo2: 0, env: envelope(v(30), v(31), v(34), v(35)) },
        amp: { level: 1, lfo1: 0, lfo2: 0, pan: 'off', env: envelope(v(42), v(43), v(46), v(47)) }, ...tone, effects: effectsOf(x, c) };
    }
    function putEffects(x, c2, r) {
      const has = (k) => c[k];
      for (const [k, o] of Object.entries({ drive: 0, fx1: 0, fx2: 0, vibrato: 0, reverb: 0 })) if (has(k)) x.put(c[k][0], o);
      if (c.leslie) x.put(c.leslie[0], 1);
      const used = {};
      for (const [k, e] of Object.entries(c2?.effects || {})) {
        if (!e || (e.level ?? 0) <= 0) continue;
        const t = `${k} ${e.type || ''}`.toLowerCase(), word = e.type || k, level = Math.min(1, e.level);
        const one = (c.fxAll ? [/trem/, /pan(?!.*delay)/, /wah/, /ring/, /phas/, /flang/, /chor|ensemble/, /delay|echo/] : [/trem/, /wah/, /ring/, /compr/]).findIndex((q) => q.test(t)), two = [/pan(?!.*delay)/, /phas/, /flang/, /chor|ensemble/, /delay|echo/].findIndex((q) => q.test(t));
        if (/rotary|leslie/.test(t) && c.leslie) { x.put(c.leslie[0], 0); x.put(c.leslie[1], num(e.rate) && e.rate > 0.5 ? 1 : 0); r.mapped.push('Leslie'); }
        else if (/dist|drive|fuzz|amp/.test(t) && c.drive) { x.put(c.drive[0], 1); x.put(c.drive[1], level * 127); r.mapped.push('Overdrive'); }
        else if (/reverb|hall|room|plate|spring|church/.test(t) && c.reverb) { x.put(c.reverb[0], 1); if (c.reverb[4]) x.put(c.reverb[4], 1); x.put(c.reverb[1], /room/.test(t) ? 0 : /plate/.test(t) ? 6 : /spring/.test(t) ? 7 : /church/.test(t) ? 5 : 3); x.put(c.reverb[2], level * 127); if (num(e.time)) x.put(c.reverb[3], e.time * 127); r.mapped.push('Reverb'); }
        else if (one >= 0 && c.fx1 && !used.fx1) { used.fx1 = 1; x.put(c.fx1[0], 1); x.put(c.fx1[1], one); r.approximated.push(`${word} \u2192 effect 1`); }
        else if (two >= 0 && c.fx2 && !used.fx2 && two < (c.fx2[2] ?? 5)) { used.fx2 = 1; x.put(c.fx2[0], 1); x.put(c.fx2[1], two); r.approximated.push(`${word} \u2192 effect 2`); }
        else if (/vibr|chorus/.test(t) && c.vibrato && !used.v) { used.v = 1; x.put(c.vibrato[0], 1); r.approximated.push(`${word} \u2192 vibrato and chorus`); }
        else r.dropped.push(`Effect ${word}`);
      }
      if (c.tone && (num(c2?.tone?.bass) || num(c2?.tone?.treble))) { x.put(c.tone[0], 9 + 9 * (c2.tone.bass || 0)); x.put(c.tone[1], 9 + 9 * (c2.tone.treble || 0)); r.mapped.push('Bass and treble'); }
    }
    const putEnv = (x, ids, e) => { if (e) ['attack', 'decay', 'sustain', 'release'].forEach((k, i) => num(e[k]) && x.put(ids[i], e[k] * 127)); };
    function fromCommon(c2, base) {
      const r = emptyReport(), whole = same(c2, p.size);
      if (whole) { r.mapped.push('the whole patch (the same instrument)'); return { data: whole, report: tidy(r), choices: [] }; }
      const d = Uint8Array.from(base?.length === p.size ? base : initPage(p)()), x = io(p, d), all = (c2?.osc || []).filter((o) => o && o.on !== false && (o.level ?? 1) > 0), f = c2?.filter, a = c2?.amp?.env;
      setName(d, c2?.name || p.label); r.mapped.push('Name');
      putEffects(x, c2, r);
      if (c.bars) {
        const bars = Array(9).fill(0);
        let far = false, used = 0;
        for (const o of all) {
          if (sampled(o) && !/organ|drawb|b-?3/i.test(o.wave) || o.wave === 'noise') { r.dropped.push(o.wave === 'noise' ? 'Noise' : `${o.wave.replace(/^\w+:/, '')} (no sampled sounds here)`); continue; }
          if (sampled(o)) { [8, 8, 8].forEach((v, n) => { bars[n] = v; }); far = true; used++; continue; }
          const semi = num(o.coarse) ? o.coarse : 0, [off, n] = SEMIS.map((s, i) => [Math.abs(s - semi), i]).sort((p1, q) => p1[0] - q[0])[0];
          if (off || o.wave !== 'sine') far = true;
          bars[n] = Math.max(bars[n], clamp(8 * Math.min(1, o.level ?? 1), 0, 8)); used++;
        }
        if (!used) { [8, 8, 8].forEach((v, n) => { bars[n] = v; }); far = true; }
        bars.forEach((v, n) => x.put(bar(c, n), v));
        (far ? r.approximated : r.mapped).push(far ? 'Oscillators \u2192 drawbars (sine tones at fixed pitches)' : 'Drawbars');
        if (f) r.dropped.push('Filter (none for the organ)');
        if (a && (a.attack > 0.05 || a.sustain < 0.95)) r.dropped.push('Envelopes (none for the organ)');
        if (c2?.lfo?.length) r.dropped.push('LFOs');
        return { data: d, report: tidy(r), choices: [] };
      }
      if (c.mono) {
        const id = (n) => `${c.mono}.${n}`, o = all[0] ?? { wave: 'saw' }, w = sampled(o) ? 'saw' : o.wave;
        x.put(id(16), w === 'noise' ? 5 : w === 'square' ? 2 : w === 'sine' || w === 'triangle' ? 4 : o.sync ? 3 : all.length > 1 || w === 'supersaw' ? 0 : 1);
        r.approximated.push('Oscillators \u2192 one oscillator type');
        if (c2?.voice?.mode === 'poly') r.approximated.push('Polyphonic \u2192 one note at a time');
        if (c2?.voice?.portamento) { x.put(id(1), c2.voice.portamento.on ? 1 : 0); if (num(c2.voice.portamento.time)) x.put(id(3), c2.voice.portamento.time * 127); r.mapped.push('Portamento'); }
        if (num(c2?.voice?.octave)) x.put(id(14), c2.voice.octave);
        if (f) { x.put(id(27), (f.type === 'hpf' ? 2 : 0) + (f.slope === 12 ? 0 : 1)); if (num(f.cutoff)) x.put(id(29), f.cutoff * 127); if (num(f.resonance)) x.put(id(30), f.resonance * 127); if (num(f.envDepth)) x.put(id(32), 64 + 63 * f.envDepth); putEnv(x, [42, 43, 44, 45].map(id), f.env); (f.type === 'bpf' ? r.approximated : r.mapped).push('Filter'); }
        if (a) { putEnv(x, [46, 47, 48, 49].map(id), a); r.mapped.push('Amplifier envelope'); }
        if (c2?.lfo?.[0]) { const l = c2.lfo[0]; x.put(id(5), { triangle: 0, sine: 0, square: 1, saw: 3, 'sample-hold': 5 }[l.wave] ?? 0); if (num(l.rate)) x.put(id(6), l.rate * 127); r.mapped.push('LFO'); }
        return { data: d, report: tidy(r), choices: [] };
      }
      // sampled voices: the category by the words of a sound, the first sound of it
      const kinds = p.params.find((q) => q.id === `${c.parts[0]}.52`).options, WORDS = [/a\.? ?piano|grand|^piano/, /e\.? ?pi?a?no|rhodes|wurl|tine/, /harps/, /clav/, /vib|bell|glock|marimb|mallet/, /guit/, /sitar|koto|shami|banjo/, /sfx|effect|noise/, /brass|trump|tromb|horn|sax|flute|clar|oboe/, /string|violin|cello/, /choir|voice|vox/, /pad/, /bass/, /lead|saw|square/, /accord|harmonica/, /drum|perc|tom/];
      c.parts.forEach((g, i) => x.put(`${g}.0`, i < Math.max(1, Math.min(4, all.length)) ? 1 : 0));
      all.slice(0, 4).forEach((o, i) => {
        const g = c.parts[i], t = String(o.wave || '').replace(/^\w+:/, '').toLowerCase(), own = kinds.findIndex(([, k]) => sampled(o) && t.startsWith(`${k.toLowerCase()} `)), k = own >= 0 ? own : Math.max(0, sampled(o) ? WORDS.findIndex((q) => q.test(t)) : 13);
        x.put(`${g}.52`, k); x.put(`${g}.53`, own >= 0 ? (parseInt(t.match(/\d+$/)?.[0] ?? '1', 10) || 1) - 1 : 0);
        if (num(o.coarse)) x.put(`${g}.54`, o.coarse); if (num(o.fine)) x.put(`${g}.55`, o.fine); if (num(o.level)) x.put(`${g}.81`, o.level * 127);
        (own >= 0 ? r.mapped : r.approximated).push(`${t || 'Oscillator'} \u2192 ${kinds[k][1]}`);
        if (f && num(f.cutoff)) { x.put(`${g}.69`, f.cutoff * 127); if (num(f.resonance)) x.put(`${g}.70`, f.resonance * 127); putEnv(x, [30, 31, 34, 35].map((n) => `${g}.${n}`), f.env); }
        putEnv(x, [42, 43, 46, 47].map((n) => `${g}.${n}`), a);
      });
      if (all.length > 4) r.dropped.push('More than four oscillators');
      if (f) r.mapped.push('Filter'); if (a) r.mapped.push('Amplifier envelope');
      return { data: d, report: tidy(r), choices: [] };
    }
    return { toCommon, fromCommon };
  }
  return { page, pages: PAGES, upTo };
}
