// Moog Minimoog Voyager panel <-> the shared synth model (core/mainlib/common.js). A panel comes back exactly from `extra`.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes, clamp } from './translate-helpers.js';

const FAMILY = 'moog-minimoog-voyager', TOP = 16383, MID = 8192, SIDE = MID - 1;
const num = (v) => typeof v === 'number' && Number.isFinite(v), part = (v) => Math.max(0, Math.min(1, v)), side = (v) => Math.max(-1, Math.min(1, v));
// the wave knob goes from triangle over sawtooth and square to a narrow pulse
const waveAt = (v) => (v < 2700 ? { wave: 'triangle' } : v < 8000 ? { wave: 'saw' } : { wave: 'square', pulseWidth: Math.max(0.05, 1 - Math.max(0, v - 10900) / (TOP - 10900)) });
const waveTo = (o) => (/tri|sine/.test(o.wave) ? 0 : /square|pulse/.test(o.wave) ? 10900 + (1 - (num(o.pulseWidth) ? part(o.pulseWidth) : 1)) * (TOP - 10900) : 5461);
const SEMI = 7; // the frequency knobs: a fifth down to a fifth up

export function voyagerTranslator(T) {
  const envs = ['attack', 'decay', 'sustain', 'release'];
  function toCommon(d) {
    const g = (k) => T.get(d, k), env = (k) => Object.fromEntries(envs.map((x) => [x, g(`${k}.${x}`) / TOP])), u = (k) => g(k) / TOP, b = (k) => side((g(k) - MID) / SIDE);
    const osc = [1, 2, 3].map((i) => { const cents = i === 1 ? 0 : b(`osc${i}.freq`) * SEMI * 100, semi = Math.round(cents / 100); return { on: g(`mix.osc${i}on`) > 0 && u(`mix.osc${i}`) > 0, ...waveAt(g(`osc${i}.wave`)), coarse: (g(`osc${i}.octave`) / 16 - 2) * 12 + semi, fine: Math.round(cents - semi * 100), level: u(`mix.osc${i}`), ...(i === 2 ? { sync: g('osc.sync') > 0 } : {}) }; });
    if (g('mix.noiseon')) osc.push({ on: true, wave: 'noise', level: u('mix.noise') });
    const wheel = g('mw.source') === 0 || g('mw.source') === 16;
    return {
      model: COMMON_MODEL, kind: 'patch', name: '', voice: { mode: 'mono', portamento: { on: g('glide.on') > 0, time: u('glide.rate') } },
      osc, mix: { balance: 0, ring: false, crossMod: g('osc.fm') ? 0.5 : 0 },
      filter: { type: 'lpf', slope: 24, cutoff: u('flt.cutoff'), resonance: u('flt.reso'), keyTrack: u('flt.kb'), envDepth: b('flt.env'), env: env('fenv') },
      amp: { level: u('volume'), env: env('venv'), pan: 'off' }, lfo: [{ wave: wheel && g('mw.source') === 16 ? 'square' : 'triangle', rate: u('lfo.rate'), fade: 0 }],
      extra: { family: FAMILY, model: FAMILY, program: toBase64(d), match: hashBytes(d) },
    };
  }
  function fromCommon(c, base) {
    const r = emptyReport();
    if (c.extra?.family === FAMILY && c.extra.program) { const d = Uint8Array.from(base); d.set(fromBase64(c.extra.program).subarray(0, d.length)); r.mapped.push('the whole panel (the same instrument)'); return { data: d, report: r }; }
    const d = T.init(), set = (k, v, what) => { if (num(v)) { T.set(d, k, v); if (what) r.mapped.push(what); } }, U = (k, v, what) => { if (num(v)) set(k, part(v) * TOP, what); }, B = (k, v, what) => { if (num(v)) set(k, MID + side(v) * SIDE, what); };
    const env = (k, e, what) => { if (!e) return; for (const x of envs) U(`${k}.${x}`, e[x]); r.mapped.push(what); };
    const all = (c.osc || []).filter((o) => o && o.on !== false), noise = all.find((o) => o.wave === 'noise'), oscs = all.filter((o) => o.wave !== 'noise');
    if (all.length) for (const i of [1, 2, 3]) {
      const o = oscs[i - 1], what = `Oscillator ${i}`; set(`mix.osc${i}on`, o ? 64 : 0); if (!o) { set(`mix.osc${i}`, 0); continue; }
      const bal = c.mix?.balance ?? 0; U(`mix.osc${i}`, 0.8 * (num(o.level) ? o.level : i === 1 ? 1 - Math.max(0, bal) : i === 2 ? 1 + Math.min(0, bal) : 1), `${what} level`);
      set(`osc${i}.wave`, waveTo(o), `${what} wave`); if (!/^(triangle|saw|square|pulse)$/.test(o.wave ?? 'saw')) r.approximated.push(`${what} wave ${o.wave} → ${/sine|tri/.test(o.wave) ? 'triangle' : 'sawtooth'}`);
      const semi = o.coarse === 'wide+' ? 24 : o.coarse === 'wide-' ? -24 : o.coarse ?? 0, cents = semi * 100 + (o.fine || 0), oct = clamp(i === 1 ? cents / 1200 : Math.trunc((cents + 499 * Math.sign(cents)) / 1200), -2, 3), rest = cents - oct * 1200;
      set(`osc${i}.octave`, 32 + 16 * oct, `${what} pitch`);
      if (i > 1) { B(`osc${i}.freq`, rest / (SEMI * 100)); if (Math.abs(rest) > SEMI * 100) r.approximated.push(`${what} pitch: out of range`); } else if (Math.abs(rest) > 1) r.approximated.push('Oscillator 1 pitch → the nearest octave');
    }
    if (oscs.length > 3) r.dropped.push(`${oscs.length - 3} oscillator(s) beyond three`);
    if (noise) { set('mix.noiseon', 64); U('mix.noise', 0.8 * (noise.level ?? 1), 'Noise level'); }
    if (oscs.some((o) => o.sync)) set('osc.sync', 64, 'Oscillator sync');
    if (c.mix?.crossMod) { set('osc.fm', 64); r.approximated.push('Cross modulation → 3-1 FM'); }
    if (c.mix?.ring) r.dropped.push('Ring modulator');
    const v = c.voice || {}, f = c.filter || {}, a = c.amp || {}, x = (c.lfo || [])[0], p = c.pitch || {};
    if (v.mode === 'poly' || v.mode === 'unison') r.approximated.push('Poly → one voice');
    if (v.portamento) { set('glide.on', v.portamento.on === false || !v.portamento.time ? 0 : 64, 'Glide'); U('glide.rate', v.portamento.time); }
    if (f.type === 'hpf' || f.type === 'bpf') { set('flt.mode', 64); r.approximated.push(`Filter ${f.type} → high pass / low pass`); } else if (f.type) { r.mapped.push('Filter type'); if (num(f.slope) && f.slope !== 24) r.approximated.push(`${f.slope} dB slope → 24 dB`); }
    U('flt.cutoff', f.cutoff, 'Cutoff'); U('flt.reso', num(f.resonance) ? f.resonance : undefined, 'Resonance'); if (num(f.keyTrack)) U('flt.kb', Math.max(0, f.keyTrack), 'Filter keyboard amount'); B('flt.env', f.envDepth, 'Envelope amount to filter');
    env('fenv', f.env, 'Filter envelope'); env('venv', a.env, 'Volume envelope'); if (a.env?.release || f.env?.release) set('release', 64);
    if (num(a.level)) U('volume', a.level * 0.7, 'Level');
    if (x) { U('lfo.rate', x.rate, 'LFO rate'); set('mw.source', /square/.test(x.wave) ? 16 : /sample/.test(x.wave) ? 48 : 0, 'LFO wave (mod wheel bus)'); if (x.wave && !/^(triangle|square|sample-hold)$/.test(x.wave)) r.approximated.push(`LFO ${x.wave} → triangle`); if (x.fade) r.dropped.push('LFO fade in'); }
    const toPitch = Math.abs(p.lfo1 || 0), toCut = Math.abs(f.lfo1 || 0);
    if (toPitch || toCut) { set('pd.source', T.get(d, 'mw.source')); set('pd.dest', toPitch >= toCut ? 0 : 48); set('pd.shape', 96); U('pd.amount', Math.max(toPitch, toCut), `LFO to ${toPitch >= toCut ? 'pitch' : 'filter'} (pedal / ON bus)`); if (toPitch && toCut) r.dropped.push('The second LFO route'); }
    if (p.lfo2 || f.lfo2) r.dropped.push('LFO 2 (there is one LFO)');
    if (c.velocity?.on) r.dropped.push('Velocity'); if (a.pan && a.pan !== 'off') r.dropped.push('Pan'); if (c.name) r.dropped.push('The name (MIDI cannot set it)');
    for (const [k, y] of Object.entries(c.effects || {})) if (y && (y.level ?? 0) > 0) r.dropped.push(`Effect ${y.type || k}`);
    return { data: d, report: tidy(r) };
  }
  return { toCommon, fromCommon };
}
