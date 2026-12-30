// Nord Wave 2: a layer to and from the common form of a sound. The waveform is not in it: the unit does not tell which one plays.
import { COMMON_MODEL, emptyReport, unit, fromUnit } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes } from './translate-helpers.js';
import { LAYER, DELAY_BPM } from './clavia-nordwave2-data.js';

export const FAMILY = 'clavia-nordwave2';
const num = Number.isFinite, round3 = (v) => Math.round(v * 1000) / 1000, SPAN = LAYER.map((r) => r.hi - r.lo), LOW = LAYER.map((r) => r.lo), SIZE = LAYER.length;
const FILTER = [['lpf', 12], ['lpf', 24], ['lpf', 24], ['lpf', 24], ['bpf', 24], ['hpf', 24]], WAVE = ['triangle', 'saw', 'saw-down', 'square', 'sample-hold'], MODE = ['poly', 'legato', 'mono'];
const WAVE_TO = { triangle: 0, sine: 0, saw: 1, 'saw-up': 1, 'saw-down': 2, square: 3, 'sample-hold': 4, random: 4 }, FX = ['TREMOLO', 'AUTO PAN', 'RING MODULATOR', 'PHASER', 'CHORUS', 'ENSEMBLE', 'VIBE'], ROOM = ['Booth', 'Room', 'Stage', 'Hall', 'Cathedral'];
const BENDS = [1, 2, 3, 4, 5, 7, 10, 12];

export function layerToCommon(d, at) {
  const g = (k) => d[at[k]] + LOW[at[k]], u = (k) => round3(unit(g(k))), env = (n, s = true) => ({ attack: u(`${n}Atk`), decay: u(`${n}Dec`), ...(s ? { sustain: u(`${n}Sus`), release: u(`${n}Rel`) } : {}) }), [type, slope] = FILTER[g('fltType')], effects = {}, lfo = g('lfoDest'), mod = g('modDest'), amount = round3(g('modAmt') / 60);
  if (g('fx')) effects.modulation = { type: FX[g('fxType')], rate: u('fxRate'), depth: u('fxAmt'), level: 1 };
  if (g('delay')) effects.delay = { type: g('pingPong') ? 'PING PONG' : 'STEREO', time: Math.round(60000 / DELAY_BPM[g('dlyRate')]), feedback: u('dlyFbk'), level: u('dlyMix') };
  if (g('reverb')) effects.reverb = { type: ROOM[g('rvbType')], time: round3((g('rvbType') + 1) / 5), level: u('rvbMix') };
  if (g('eq') && g('eqDrive')) effects.distortion = { type: 'DRIVE', drive: u('eqDrive'), level: 1 };
  const data = d.slice(0, SIZE);
  return {
    model: COMMON_MODEL, kind: 'patch', voice: { mode: g('unison') && !g('voice') ? 'unison' : MODE[g('voice')], portamento: { on: g('glide') > 0, time: u('glide') } }, osc: [{ wave: 'own:Waveform', coarse: g('semi') + 12 * g('octave'), fine: g('fine'), level: 1 }],
    pitch: { lfo1: lfo === 2 ? u('lfoAmt') : 0, envDepth: mod === 2 ? amount : 0 },
    filter: g('filter') ? { type, slope, cutoff: u('cutoff'), resonance: u('reso'), keyTrack: round3(g('fltTrack') / 3), envDepth: round3(u('fltAmt') * (g('fltInv') ? -1 : 1)), lfo1: lfo === 3 ? u('lfoAmt') : 0, env: env('flt') } : { type: 'lpf', slope: 24, cutoff: 1, resonance: 0, keyTrack: 0, envDepth: 0, lfo1: 0, env: env('flt') },
    velocity: { on: g('ampVel') > 0, depths: { level: round3(g('ampVel') / 3) } }, amp: { level: 1, env: env('amp') }, lfo: [{ wave: WAVE[g('lfoWave')], rate: u('lfoRate') }], effects, extra: { family: FAMILY, model: FAMILY, data: toBase64(data), match: hashBytes(data) },
  };
}

export function layerFromCommon(c, init, at) {
  const d = init(), x = c?.extra;
  if (x?.family === FAMILY && x.data) { const b = fromBase64(x.data); if (b.length === SIZE && b.every((v, i) => v <= SPAN[i])) { d.set(b); return { data: d, report: { ...emptyReport(), mapped: ['Layer (exact)'] } }; } }
  const r = emptyReport(), put = (k, v) => { const i = at[k]; d[i] = Math.max(0, Math.min(SPAN[i], Math.round(v) - LOW[i])); }, U = (k, v, what) => { if (num(v)) { put(k, fromUnit(Math.max(0, Math.min(1, v)))); if (what) r.mapped.push(what); } };
  const osc = (c?.osc ?? []).filter((o) => o && o.on !== false), v = c?.voice ?? {}, f = c?.filter ?? {}, a = c?.amp ?? {}, p = c?.pitch ?? {}, fx = c?.effects ?? {}, l = c?.lfo?.[0], live = (e) => e && (e.level ?? 1) > 0, used = new Set();
  if (osc.length) { r.dropped.push(`Waveform ${osc[0].wave ?? ''}: choose it on the unit`.replace('  ', ' ')); let n = Number(osc[0].coarse) || 0; if (Math.abs(n) > 24) { const o = Math.trunc(n / 12); put('octave', o); n -= 12 * o; } put('semi', n); put('fine', Number(osc[0].fine) || 0); r.mapped.push('Pitch'); }
  if (osc.length > 1) r.dropped.push(`${osc.length - 1} more oscillators: a layer has one`);
  if (v.mode) { put('voice', Math.max(0, MODE.indexOf(v.mode))); if (v.mode === 'unison') put('unison', 2); r.mapped.push(`Voices: ${v.mode}`); } if (v.portamento) U('glide', v.portamento.on === false ? 0 : v.portamento.time, 'Glide'); if (num(v.bendUp) && !BENDS.includes(Math.abs(v.bendUp))) r.dropped.push('Pitch bend range'); else if (num(v.bendUp)) r.dropped.push('Pitch bend range: on the Program page');
  if (f.type) { const n = f.type === 'lpf' ? (f.slope <= 12 ? 0 : 1) : FILTER.findIndex(([t]) => t === f.type); put('fltType', n < 0 ? 1 : n); (n < 0 ? r.approximated : r.mapped).push(`Filter ${f.type}${n < 0 ? ' as LP24' : ''}`); }
  U('cutoff', f.cutoff, 'Cutoff'); U('reso', f.resonance, 'Resonance'); if (num(f.keyTrack)) put('fltTrack', Math.max(0, f.keyTrack) * 3); if (num(f.envDepth)) { U('fltAmt', Math.abs(f.envDepth), 'Filter envelope amount'); put('fltInv', f.envDepth < 0 ? 1 : 0); }
  for (const [e, n, what] of [[f.env, 'flt', 'Filter'], [a.env, 'amp', 'Amp']]) if (e) for (const [k, t] of [['Atk', 'attack'], ['Dec', 'decay'], ['Sus', 'sustain'], ['Rel', 'release']]) U(n + k, e[t], `${what} ${t}`);
  const vel = c?.velocity; if (vel?.on === false) put('ampVel', 0); else if (num(vel?.depths?.level)) put('ampVel', Math.abs(vel.depths.level) * 3);
  if (p.envDepth) { put('modDest', 2); put('modAmt', p.envDepth * 60); r.approximated.push('Pitch by envelope: its times are not taken'); }
  if (l) { const n = WAVE_TO[l.wave]; put('lfoWave', n ?? 0); (n === undefined ? r.approximated : r.mapped).push(`LFO: ${l.wave ?? 'triangle'}`); U('lfoRate', l.rate); }
  if (p.lfo1) { put('lfoDest', 2); U('lfoAmt', Math.abs(p.lfo1), 'Pitch by LFO'); if (f.lfo1) r.dropped.push('Filter by LFO: the LFO has one destination'); } else if (f.lfo1) { put('lfoDest', 3); U('lfoAmt', Math.abs(f.lfo1), 'Filter by LFO'); }
  if (c?.lfo?.[1]) r.dropped.push('LFO 2');
  const m = live(fx.modulation) ? fx.modulation : live(fx.chorus) ? { type: 'CHORUS', ...fx.chorus } : null;
  if (m) { const t = String(m.type ?? ''), n = /ring/i.test(t) ? 2 : /pan/i.test(t) ? 1 : /trem/i.test(t) ? 0 : /phas/i.test(t) ? 3 : /ens/i.test(t) ? 5 : /vibe/i.test(t) ? 6 : 4; put('fx', 1); put('fxType', n); U('fxRate', m.rate); U('fxAmt', m.depth); (n === 4 && !/chorus/i.test(t) ? r.approximated : r.mapped).push(`${t || 'Effect'} as ${FX[n]}`); used.add('modulation').add('chorus'); }
  if (live(fx.delay)) { const e = fx.delay, ms = num(e.time) ? (e.time <= 1 ? e.time * 1000 : e.time) : 400; put('delay', 1); put('dlyRate', DELAY_BPM.reduce((b, x2, i) => (Math.abs(60000 / x2 - ms) < Math.abs(60000 / DELAY_BPM[b] - ms) ? i : b), 0)); put('pingPong', /ping/i.test(e.type) ? 1 : 0); U('dlyFbk', e.feedback); U('dlyMix', e.level ?? 0.4); r.mapped.push('Delay'); used.add('delay'); }
  if (live(fx.reverb)) { const e = fx.reverb, n = ROOM.findIndex((t) => t.toLowerCase() === String(e.type).toLowerCase()); put('reverb', 1); put('rvbType', n >= 0 ? n : /hall/i.test(e.type) ? 3 : /cath|church/i.test(e.type) ? 4 : /room/i.test(e.type) ? 1 : num(e.time) ? Math.min(4, e.time * 5) : 2); U('rvbMix', e.level ?? 0.4); (n >= 0 ? r.mapped : r.approximated).push(`Reverb as ${ROOM[d[at.rvbType]]}`); used.add('reverb'); }
  if (live(fx.distortion)) { put('eq', 1); U('eqDrive', fx.distortion.drive ?? 0.4); r.approximated.push('Distortion as Drive'); used.add('distortion'); }
  for (const k of Object.keys(fx)) if (live(fx[k]) && !used.has(k)) r.dropped.push(`Effect ${k}`);
  return { data: d, report: tidy(r) };
}
