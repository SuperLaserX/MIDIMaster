// Evolution EVS-1 sounds and groups <-> the shared model of the Head Library (core/mainlib/common.js).
//
// An EVS-1 sound carries its bytes (family "evolution-evs1") and comes back whole. For other instruments its heard
// oscillators, the envelope on the first of them and its LFOs are described. A sound from elsewhere becomes algorithm 13,
// three waves side by side: the EVS-1 has no filter there, so a filter only chooses between plainer and brighter waves.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { clamp, hashBytes, nearestName, tidy } from './translate-helpers.js';
import { WAVES, ALGORITHMS, PRESET_NAMES } from './evolution-evs1-data.js';
import * as X from './evolution-evs1-protocol.js';

const FAMILY = 'evolution-evs1';
const { D } = X;
const FEATURE = { Sine: 'sine', Triangle: 'triangle', Square: 'square', Sawtooth: 'saw', 'Noise 3': 'noise', 'Noise 4': 'noise' };
const NEAR = { supersaw: 'saw', 'double-saw': 'saw', ramp: 'saw', 'hq-saw': 'saw', feedback: 'saw', xmod: 'saw', 'triangle-mod': 'triangle', pulse: 'square' };
const BRIGHT = { saw: ['Smooth sawtooth', 'Sawtooth'], square: ['Square smoothed', 'Square'], triangle: ['Triangle'], sine: ['Sine'], noise: ['Noise 3'] };
const LFO_TO = ['sine', 'triangle', 'square', 'saw-up', 'saw-down', 'pulse', 'pulse', 'random', 'random'];
const LFO_FROM = { sine: 0, triangle: 1, 'triangle-mod': 1, square: 2, saw: 3, 'saw-up': 3, 'saw-down': 4, pulse: 5, random: 7, 'sample-hold': 7, 'sample-glide': 7, noise: 7 };
const s8 = (b) => (b & 0x80 ? b - 256 : b);

export function evs1Translator({ soundParams, groupParams, initSound, initGroup }) {
  const io = (params, d) => { const map = new Map(params.map((p) => [p.key, p])); return { get: (k) => readParam(d, map.get(k)), set: (k, v) => writeParam(d, map.get(k), v) }; };
  const extra = (key, d, from) => ({ family: FAMILY, model: FAMILY, [key]: toBase64(d), match: hashBytes(from) });
  function own(c, key, size, clean, r) {
    if (c?.extra?.family !== FAMILY || !c.extra[key]) return null;
    const d = fromBase64(c.extra[key]);
    if (d.length !== size) return null;
    r.mapped.push(`all ${size} bytes`);
    return { data: clean(d), report: r };
  }
  /** How far envelope or LFO data at `at` moves algorithm parameter n (1-10): its depth, -1..1, or null. */
  const reach = (d, at, n) => { for (const o of [at, at + 2]) if (d[D + o] === n && d[D + o + 1]) return s8(d[D + o + 1]) / 127; return null; };

  function soundToCommon(d) {
    const { get } = io(soundParams, d);
    const a = ALGORITHMS[Math.min(27, d[D + 0x6a])];
    const index = (kind, id) => a.params.findIndex(([k, l]) => k === kind && l.startsWith(`Osc ${id} `)) + 1;
    const ids = a.ops.map(([id]) => id).filter((id) => typeof id === 'number' && index('P', id) && a.outs.includes(id));
    if (!ids.length) ids.push(1);
    const levelEnv = (n) => [0, 1, 2, 3].find((e) => n && reach(d, 16 * e + 12, n) !== null);
    const transpose = s8(d[D + 0x6b]);
    const osc = ids.map((id) => {
      const p = index('P', id), v = index('V', id), l = index('L', id);
      const wave = v ? WAVES[Math.min(31, d[D + 0x6a + 2 * v])] : 'Sine';
      const at = D + 0x6a + 2 * p, follows = !(d[at + 1] & 0x80), e = levelEnv(l);
      return { wave: FEATURE[wave] || `rom:${wave}`, coarse: follows ? d[at + 1] - 64 + transpose : 0, fine: Math.round(s8(d[at]) * 100 / 256), level: e === undefined ? 0 : Math.abs(reach(d, 16 * e + 12, l)) };
    });
    const main = levelEnv(index('L', ids[0])) ?? 0;
    const E = (k) => get(`e${main + 1}${k}`);
    const end = E('end'), held = E('sus');
    const slow = (r) => 1 - r / 127;
    const pitch = index('P', ids[0]);
    const lfo = [0, 1].map((n) => ({ wave: LFO_TO[Math.min(8, get(`l${n + 1}wave`))], rate: get(`l${n + 1}speed`) / 127, fade: get(`l${n + 1}delay`) / 127 }));
    return {
      model: COMMON_MODEL, kind: 'patch', name: X.nameOf(d, 0), voice: { mode: 'poly' }, osc,
      pitch: { lfo1: reach(d, 0x43, pitch) ?? 0, lfo2: reach(d, 0x4a, pitch) ?? 0 },
      amp: { env: {
        attack: slow(E('r1')), decay: end > 1 ? slow(E('r2')) : 0, sustain: held ? E(`l${held}`) / 127 : 0,
        release: end > held && held ? slow(E(`r${held + 1}`)) : slow(E(`r${end}`)),
      } },
      lfo, extra: extra('sound', d, d.subarray(D)),
    };
  }

  function waveFor(name, what, bright, r) {
    const w = String(name || 'saw');
    const rom = /^(rom|sample):(.*)$/.exec(w);
    if (rom) {
      const i = nearestName(rom[2], WAVES);
      if (i < 0) { r.approximated.push(`${what} wave ${rom[2]} → Sawtooth (no wave of that name)`); return WAVES.indexOf('Sawtooth'); }
      if (WAVES[i] === rom[2]) r.mapped.push(`${what} wave`); else r.approximated.push(`${what} wave ${rom[2]} → ${WAVES[i]}`);
      return i;
    }
    const f = BRIGHT[w] ? w : NEAR[w] || 'saw';
    if (f === w) r.mapped.push(`${what} wave`); else r.approximated.push(`${what} wave ${w} → ${f}`);
    const ladder = BRIGHT[f];
    return WAVES.indexOf(ladder[bright ? ladder.length - 1 : 0]);
  }

  function soundFromCommon(c) {
    const r = emptyReport();
    const whole = own(c, 'sound', X.SOUND, X.tidySound, r);
    if (whole) return whole;
    const d = initSound();
    const { set } = io(soundParams, d);
    X.setName(d, 0, c.name);
    const all = (c.osc || []).filter((o) => o && o.on !== false);
    if (!all.length) all.push({ wave: 'saw' });
    if (all.length > 3) r.dropped.push(`${all.length - 3} oscillator(s) beyond three`);
    set('alg', 12);
    const f = c.filter;
    const low = f && (!f.type || f.type === 'lpf');
    const bright = !low || (f.cutoff ?? 1) + (f.envDepth ?? 0) * 0.5 > 0.55;
    if (f) (low ? r.approximated : r.dropped).push(low ? 'Filter → plainer or brighter waves (this algorithm has none)' : `Filter ${f.type} (this algorithm has none)`);
    const level = [0, 0, 0];
    for (let i = 0; i < 3; i++) {
      const o = all[i];
      if (!o) { set(`p${i + 7}wave`, 0); continue; }
      const what = `Oscillator ${i + 1}`;
      set(`p${i + 7}wave`, waveFor(o.wave, what, bright, r));
      if (o.coarse && typeof o.coarse !== 'number') r.approximated.push(`${what} range ${o.coarse} → 0`);
      set(`p${i + 1}coarse`, typeof o.coarse === 'number' ? o.coarse : 0);
      set(`p${i + 1}fine`, clamp((o.fine ?? 0) * 2.56, -128, 127));
      if (o.sync) r.dropped.push('Oscillator sync');
      if (o.pulseWidth !== undefined || o.pwmDepth) r.dropped.push('Pulse width');
      const balance = all.length === 2 ? c.mix?.balance ?? 0 : 0;
      level[i] = clamp((o.level ?? 1) * (i === 0 ? Math.min(1, 1 - balance) : Math.min(1, 1 + balance)) * (c.amp?.level ?? 1) * 127, 0, 127);
    }
    // one amplifier envelope: the first envelope reaches two levels, the second the third
    const a = { attack: 0, decay: 0.4, sustain: 1, release: 0.2, ...c.amp?.env };
    const rate = (x) => clamp((1 - x) * 127, 1, 127);
    for (const e of [0, 1]) {
      const at = D + 16 * e;
      d.fill(0xff, at, at + 12);
      d.set(e && !level[2] ? [127, 0x80, 255, 255, 255, 255] : [rate(a.attack), 127, 0x80 | rate(a.decay), clamp(a.sustain * 127, 0, 127), rate(a.release), 0x80], at);
      d.set(e ? (level[2] ? [6, level[2], 0, 0] : [0, 0, 0, 0]) : [4, level[0], level[1] ? 5 : 0, level[1]], at + 12);
    }
    if (c.amp?.env) r.mapped.push('Amplifier envelope');
    [c.lfo?.[0], c.lfo?.[1]].forEach((l, i) => {
      const depth = c.pitch?.[`lfo${i + 1}`] ?? 0;
      if (!l && !depth) return;
      const at = D + 0x40 + 7 * i;
      if (l?.wave && LFO_FROM[l.wave] === undefined) r.approximated.push(`LFO ${i + 1} ${l.wave} → triangle`);
      d[at] = LFO_FROM[l?.wave] ?? 1;
      if (l?.rate !== undefined) d[at + 2] = clamp(l.rate * 127, 0, 127);
      if (l?.fade !== undefined) d[at + 1] = clamp(l.fade * 127, 0, 127);
      if (depth) { const v = clamp(depth * 127, -127, 127) & 0xff; d.set([1, v, all.length > 1 ? 2 : 0, all.length > 1 ? v : 0], at + 3); r.mapped.push(`LFO ${i + 1} → pitch`); if (all.length > 2) r.approximated.push(`LFO ${i + 1} reaches two oscillators`); }
      if (f?.[`lfo${i + 1}`] || c.amp?.[`lfo${i + 1}`]) r.dropped.push(`LFO ${i + 1} to filter or level`);
    });
    const vel = c.velocity?.depths?.amp;
    if (typeof vel === 'number' && vel) {
      const v = clamp(vel * 127, -127, 127);
      [0, 1, 2].filter((i) => level[i]).forEach((i) => { set(`m${i + 1}dest`, 4 + i); set(`m${i + 1}vel`, v); });
      r.mapped.push('Velocity → level');
    }
    if (c.pitch?.envDepth) r.dropped.push('Pitch envelope');
    if (c.mix?.ring) r.dropped.push('Ring modulation');
    if (c.mix?.crossMod) r.dropped.push('Cross modulation');
    if (c.voice?.mode && c.voice.mode !== 'poly') r.dropped.push(`Voice mode ${c.voice.mode} (the EVS-1 plays polyphonic)`);
    if (c.voice?.portamento?.on) r.dropped.push('Portamento');
    if (c.voice?.bendUp !== undefined || c.voice?.bendDown !== undefined) r.dropped.push('Pitch bend range (one for the whole EVS-1, on its Utilities page)');
    if (Object.values(c.effects || {}).some((e) => e && e.type && (e.level ?? 1) > 0)) r.dropped.push('Effects (the EVS-1 has none)');
    return { data: X.tidySound(d), report: tidy(r) };
  }

  function groupToCommon(d) {
    const { get } = io(groupParams, d);
    const parts = Array.from({ length: 8 }, (_, p) => {
      const g = (k) => get(`g${p + 1}${k}`), n = g('sound');
      return { on: g('ch') > 0, channel: Math.max(0, g('ch') - 1), program: n, bank: n < 20 ? 'user' : 'preset', name: n >= 20 ? PRESET_NAMES[n - 20] || `Drum kit ${n - 97}` : `Sound ${n}`,
        low: g('lo'), high: g('hi'), level: g('vol') / 99, pan: g('pan') / 7, transpose: g('trans'), fine: g('tune') };
    });
    return { model: COMMON_MODEL, kind: 'performance', name: X.nameOf(d, 72), keyMode: 'multi', parts, extra: extra('group', d, d.subarray(0, 72)) };
  }
  function groupFromCommon(c) {
    const r = emptyReport();
    const whole = own(c, 'group', X.GROUP, X.tidyGroup, r);
    if (whole) return whole;
    const d = initGroup();
    const { set } = io(groupParams, d);
    X.setName(d, 72, c.name);
    const parts = (c.parts || []).filter((p) => p && p.on !== false);
    if (parts.length > 8) r.dropped.push(`${parts.length - 8} part(s) beyond eight`);
    for (let p = 0; p < 8 && parts.length; p++) {
      const x = parts[p], put = (k, v) => set(`g${p + 1}${k}`, v);
      if (!x) { put('ch', 0); continue; }
      if (Number.isInteger(x.channel) && x.channel >= 0 && x.channel < 16) put('ch', x.channel + 1);
      if (typeof x.level === 'number') put('vol', x.level * 99);
      if (typeof x.pan === 'number') put('pan', x.pan * 7);
      if (typeof x.transpose === 'number') { put('trans', x.transpose); if (Math.abs(x.transpose) > 12) r.approximated.push(`Part ${p + 1} transpose ${x.transpose} → ±12`); }
      if (typeof x.fine === 'number') put('tune', x.fine);
      put('hi', x.high ?? 102); put('lo', Math.min(x.low ?? 24, x.high ?? 102));
    }
    if (parts.length) { r.mapped.push('Parts: channel, keys, volume, pan, transpose, detune'); r.approximated.push('Sounds left to choose (another instrument\'s program numbers do not apply)'); }
    return { data: X.tidyGroup(d), report: tidy(r) };
  }
  return { soundToCommon, soundFromCommon, groupToCommon, groupFromCommon };
}
