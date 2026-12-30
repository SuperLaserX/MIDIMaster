// SH-201 patches <-> the shared synth model (core/mainlib/common.js). A patch has two tones of two oscillators: the tones that sound
// give up to four oscillators; filter, envelopes and LFOs come from the first of them. The exact bytes travel in `extra`.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { readParam, writeParam, readText } from '../../core/model/memmap.js';
import { clamp, tidy, hashBytes, effectKind } from './translate-helpers.js';

const ID = 'roland-sh201', WAVES = ['saw', 'square', 'pulse', 'triangle', 'sine', 'noise', 'feedback', 'supersaw', 'external'], PULSE = 2, FEEDBACK = 6, SUPER = 7;
const LFOS = ['triangle', 'sine', 'saw', 'square', 'trapezoid', 'sample-hold', 'random'], TYPES = ['off', 'lpf', 'hpf', 'bpf'], STAGES = [['A', 'attack'], ['D', 'decay'], ['S', 'sustain'], ['R', 'release']];
const num = (v) => typeof v === 'number' && Number.isFinite(v), abs1 = (v) => Math.max(-1, Math.min(1, v));

export function sh201Translator(params) {
  const by = new Map(params.map((p) => [p.key, { ...p, dynamic: undefined }])), P = (k) => { const p = by.get(k); if (!p) throw new Error(`SH-201: no ${k}`); return p; };
  const G = (d, t) => (k) => readParam(d, P(t + k)), side = (v) => (v - 64) / 63;
  const env = (g, e) => Object.fromEntries(STAGES.map(([s, name]) => [name, g(e + s) / 127]));

  function toCommon(d) {
    const c = G(d, ''), tones = c('keyMode') ? ['u', 'l'] : [c('keyPart') ? 'l' : 'u'], g = G(d, tones[0]);
    const osc = tones.flatMap((t) => {
      const x = G(d, t), bal = side(x('balance')), level = x('level') / 127, up = 12 * (x('octave') - 64);
      return [1, 2].map((n) => {
        const w = x(`osc${n}Wave`), pw = x(`osc${n}Pw`) / 127, mix = x('mixType') === 2 && n === 1 ? 1 : Math.min(1, 1 + (n === 1 ? -bal : bal));
        return { on: mix > 0, wave: WAVES[w], level: Math.max(0, mix) * (tones.length > 1 ? level : 1), coarse: x(`osc${n}Pitch`) - 64 + up, fine: x(`osc${n}Detune`) - 64, ...(w === PULSE ? { pulseWidth: 0.5 + pw * 0.45 } : w === SUPER || w === FEEDBACK ? { control1: pw } : {}), ...(x('mixType') === 1 && n === 1 ? { sync: true } : {}) };
      });
    });
    const depth = (key, to) => { const o = {}; for (const l of [1, 2]) { const v = (g(`lfo${l}${key}`) === to ? side(g(`lfo${l}Depth${key.at(-1)}`)) : 0); if (v) o[`lfo${l}`] = v; } return o; };
    const pitch = [1, 2].map((n) => side(g(`osc${n}EnvDepth`))), most = Math.abs(pitch[1]) > Math.abs(pitch[0]) ? 1 : 0;
    const fx = (on, send) => (c(on) && g(send) ? g(send) / 127 : 0), dl = fx('delayOn', 'delayDepth'), rv = fx('reverbOn', 'reverbDepth');
    return {
      model: COMMON_MODEL, kind: 'patch', name: readText(d, 0, 12).trim(), osc, tempo: c('tempo'),
      mix: g('mixType') === 2 ? { ring: 1 } : {},
      voice: { mode: ['poly', 'legato', 'mono'][g('poly')], portamento: { on: !!g('portamento'), time: g('portamentoTime') / 127 }, bendUp: g('bend'), bendDown: g('bend') },
      pitch: { ...depth('To1', 0), envDepth: pitch[most], env: { attack: g('pitchA') / 127, decay: g('pitchD') / 127, sustain: 0, release: 0 }, target: pitch[0] && pitch[1] ? 'osc1+2' : `osc${most + 1}` },
      filter: { type: TYPES[g('filterType')], slope: g('slope') ? 24 : 12, cutoff: g('cutoff') / 127, resonance: g('resonance') / 127, keyTrack: (g('keyFollow') - 64) / 10, envDepth: side(g('filterDepth')), env: env(g, 'filterEnv'), ...depth('To1', 2) },
      amp: { level: g('level') / 127, pan: abs1((g('pan') - 64) / 63), env: env(g, 'ampEnv'), ...depth('To2', 2) },
      lfo: [1, 2].map((l) => ({ wave: LFOS[g(`lfo${l}Shape`)], rate: g(`lfo${l}Rate`) / 127, fade: g(`lfo${l}Fade`) / 127, sync: !!g(`lfo${l}Sync`) })),
      effects: { ...(dl ? { delay: { type: 'Delay', level: dl, time: c('delayTime') / 127, feedback: Math.max(0, (c('feedback') - 49) / 49) } } : {}), ...(rv ? { reverb: { type: 'Reverb', level: rv, time: c('reverbTime') / 127 } } : {}) },
      ...(c('arp') ? { arpeggio: { on: true } } : {}),
      extra: { family: ID, model: ID, patch: toBase64(d), match: hashBytes(d) },
    };
  }

  function fromCommon(c, base) {
    const d = Uint8Array.from(base), r = emptyReport();
    if (c.extra?.family === ID && c.extra.patch) { const b = fromBase64(c.extra.patch); if (b.length === d.length) { d.set(b); r.mapped.push('the whole patch (same model)'); return { data: d, report: r }; } }
    const put = (t) => (k, v, what) => { if (!num(v)) return; const p = P(t + k), [lo, hi] = p.options ? [p.options[0][0], p.options.at(-1)[0]] : [p.min, p.max]; writeParam(d, p, clamp(v, lo, hi)); if (what) r.mapped.push(what); };
    const C = put(''), list = (c.osc || []).filter((o) => o && o.on !== false && (o.level ?? 1) > 0), v = c.voice || {}, f = c.filter || {}, a = c.amp || {}, pt = c.pitch || {}, m = c.mix || {}, fx = c.effects || {};
    if (list.length > 4) r.dropped.push(`${list.length - 4} oscillator(s) beyond four`);
    if (c.name !== undefined) { const s = String(c.name).slice(0, 12).padEnd(12); for (let i = 0; i < 12; i++) { const x = s.charCodeAt(i); d[i] = x > 31 && x < 126 ? x : 32; } r.mapped.push('Name'); }
    const tones = list.length > 2 ? ['u', 'l'] : ['u'];
    if (c.osc) { C('keyMode', tones.length - 1); C('keyPart', 0); if (tones.length > 1) r.mapped.push('Oscillators 3 and 4 → the lower tone'); }
    tones.forEach((t, k) => {
      const S = put(t), say = (what) => (k ? undefined : what), pair = list.slice(2 * k, 2 * k + 2), loud = Math.max(...pair.map((o) => o.level ?? 1), 0);
      if (c.osc) {
        const lv = [0, 1].map((i) => (pair[i] && loud ? (pair[i].level ?? 1) / loud : 0));
        S('balance', 64 + 63 * (loud ? lv[1] - lv[0] : 0), say('Oscillator balance'));
        pair.forEach((o, i) => {
          const n = i + 1, what = `Oscillator ${2 * k + n}`, wide = o.wave === 'square' && num(o.pulseWidth) && Math.abs(o.pulseWidth - 0.5) > 0.02;
          let w = wide ? PULSE : WAVES.indexOf(o.wave); if (w < 0) { w = 0; r.approximated.push(`${what} wave ${o.wave} → saw`); } else r.mapped.push(`${what} wave`);
          S(`osc${n}Wave`, w);
          if (w === PULSE) S(`osc${n}Pw`, (127 * Math.abs((o.pulseWidth ?? 0.5) - 0.5)) / 0.45); else if ((w === SUPER || w === FEEDBACK) && num(o.control1)) S(`osc${n}Pw`, o.control1 * 127);
          const cents = 100 * ((num(o.coarse) ? o.coarse : 0) + 12 * (v.octave ?? 0)) + (o.fine ?? 0), semi = clamp(cents / 100, -36, 36);
          S(`osc${n}Pitch`, 64 + semi, `${what} pitch`); S(`osc${n}Detune`, 64 + cents - 100 * semi); if (Math.abs(cents - 100 * semi) > 50) r.approximated.push(`${what} pitch`);
          if (o.pwmDepth) r.dropped.push(`${what} pulse width modulation`); if (num(o.pan) && o.pan) r.dropped.push(`${what} pan`);
        });
        S('mixType', pair.some((o) => o.sync) ? 1 : m.ring > 0 ? 2 : 0, pair.some((o) => o.sync) ? 'Sync' : m.ring > 0 ? 'Ring modulation' : undefined);
      }
      if (f.type) { const i = TYPES.indexOf(f.type); S('filterType', i < 0 ? 1 : i, say('Filter type')); if (i < 0 && !k) r.approximated.push(`Filter ${f.type} → low pass`); }
      if (num(f.slope)) { S('slope', f.slope > 18 ? 1 : 0); if (!k && ![12, 24].includes(f.slope)) r.approximated.push(`Filter slope ${f.slope} dB → ${f.slope > 18 ? 24 : 12} dB`); }
      S('cutoff', f.cutoff * 127, say('Cutoff')); S('resonance', f.resonance * 127, say('Resonance')); S('keyFollow', 64 + f.keyTrack * 10, say('Key follow')); S('filterDepth', 64 + f.envDepth * 63, say('Filter envelope depth'));
      for (const [id, e, what] of [['filterEnv', f.env, 'Filter envelope'], ['ampEnv', a.env, 'Amp envelope']]) if (e) { for (const [s, name] of STAGES) S(id + s, e[name] * 127); if (!k) r.mapped.push(what); }
      const own = k ? 0 : pt.envDepth || 0;
      for (const n of [1, 2]) S(`osc${n}EnvDepth`, 64 + 63 * (pt.target === `osc${3 - n}` ? 0 : own)); if (own && pt.env) { S('pitchA', pt.env.attack * 127); S('pitchD', pt.env.decay * 127, 'Pitch envelope'); }
      S('level', a.level * 127 * (tones.length > 1 && c.osc ? loud : 1), say('Level')); if (num(a.pan)) S('pan', 64 + 63 * a.pan, say('Pan'));
      // an LFO has two places: pitch or filter of oscillator 1, pitch or level of oscillator 2
      (c.lfo || []).slice(0, 2).forEach((l, i) => {
        const n = `lfo${i + 1}`; if (!l) return; let w = LFOS.indexOf(l.wave); if (l.wave && w < 0) { w = { 'saw-down': 2, 'saw-up': 2 }[l.wave] ?? 0; if (!k) r.approximated.push(`LFO ${l.wave} → ${LFOS[w]}`); }
        if (l.wave) S(`${n}Shape`, w, say(`LFO ${i + 1} wave`)); S(`${n}Rate`, l.rate * 127, say(`LFO ${i + 1} rate`)); if (num(l.rate)) S(`${n}Sync`, 0); S(`${n}Fade`, (l.fade ?? 0) * 127); if (l.sync && !k) r.approximated.push(`LFO ${i + 1} tempo sync → its rate`);
        const [p, cut, amp] = [pt[n] || 0, f[n] || 0, a[n] || 0];
        S(`${n}To1`, cut && Math.abs(cut) >= Math.abs(p) ? 2 : 0); S(`${n}Depth1`, 64 + 63 * (cut && Math.abs(cut) >= Math.abs(p) ? cut : p)); S(`${n}To2`, amp ? 2 : 0); S(`${n}Depth2`, 64 + 63 * (amp || p));
        if (k) return; if (cut && p) r.approximated.push(`LFO ${i + 1}: filter on destination 1, pitch ${amp ? 'left out' : 'on oscillator 2 only'}`); if (amp && p && !cut) r.approximated.push(`LFO ${i + 1}: pitch of oscillator 1 only`); if (p || cut || amp) r.mapped.push(`LFO ${i + 1} depth`);
      });
      if (v.mode) S('poly', { poly: 0, legato: 1, mono: 2 }[v.mode] ?? 0, say('Voice mode')); if (v.portamento) { S('portamento', v.portamento.on ? 1 : 0); S('portamentoTime', v.portamento.time * 127, say('Portamento')); } S('bend', v.bendUp, say('Bend range')); S('octave', 64);
      const echo = fx.delay?.level > 0 ? fx.delay : null, room = fx.reverb?.level > 0 ? fx.reverb : null; S('delayDepth', echo ? echo.level * 127 : 0); S('reverbDepth', room ? room.level * 127 : 0);
      if (!k) { C('delayOn', echo ? 1 : 0, echo ? 'Delay' : undefined); C('reverbOn', room ? 1 : 0, room ? 'Reverb' : undefined); if (echo) { C('delayTime', echo.time * 127); C('feedback', 49 + echo.feedback * 49); } if (room) C('reverbTime', room.time * 127); }
    });
    if (v.mode === 'unison') r.approximated.push('Unison → poly');
    C('tempo', c.tempo, num(c.tempo) ? 'Tempo' : undefined); C('arp', 0); if (c.arpeggio?.on) r.dropped.push('Arpeggio');
    for (const n of ['noise', 'crossMod']) if (m[n] > 0) r.dropped.push(n === 'noise' ? 'Noise level' : 'Cross modulation');
    for (const [k, e] of Object.entries(fx)) if (e?.level > 0 && !['delay', 'reverb'].includes(k)) { if (['overdrive', 'distortion'].includes(effectKind(e.type))) { for (const t of tones) { put(t)('overdrive', 1); put(t)('drive', e.level * 127); } r.approximated.push(`${e.type} → overdrive`); } else r.dropped.push(`Effect ${e.type || k}`); }
    if (c.velocity?.on) r.dropped.push('Velocity');
    return { data: d, report: tidy(r) };
  }
  return { toCommon, fromCommon };
}
