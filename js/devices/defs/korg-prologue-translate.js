// prologue programs <-> the shared model (core/mainlib/common.js). The main timbre is the sound, the sub timbre a layer; the
// multi engine is oscillator 3. `extra` keeps the unit's own bytes, so another prologue takes the program back exactly.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy } from './translate-helpers.js';
import { pitchCents, pitchEgCents, egPercent, nearest, nameAt } from './korg-logue-params.js';
import { read, put as write, initProgram, unisonCents, MOD_FX, ENGINE, POLY, MONO, UNISON } from './korg-prologue-params.js';

const ID = 'korg-prologue', WAVE = ['square', 'triangle', 'saw'], FOOT = [-12, 0, 12, 24], MODES = ['poly', 'mono', 'unison', 'poly'], RING = 0, SYNC = 2, TO_CUTOFF = 0, TO_PITCH = 2, SPLIT = 2, SUB = 126;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(v))), signed = (v) => Math.max(-511, v - 512) / 511, REVERB = 2, OPEN = 0.004;

function timbreToCommon(d, t) {
  const g = (k) => read(d, `${t}_${k}`), u = (k) => g(k) / 1023, eg = (p) => ({ attack: u(`${p}A`), decay: u(`${p}D`), sustain: u(`${p}S`), release: u(`${p}R`) });
  const to = g('lfotarget'), lfo = signed(g('lfoint')), mode = g('mode'), engine = g('engine'), bend = pitchEgCents(g('pegint')) / 4800;
  const osc = (n) => ({ wave: WAVE[g(`v${n}wave`)] ?? 'saw', coarse: FOOT[g(`v${n}oct`)], fine: pitchCents(g(`v${n}pitch`)), control1: u(`v${n}shape`), level: u(`v${n}level`), ...(n === 2 && g('ring') === SYNC ? { sync: true } : {}) });
  const multi = { wave: engine === ENGINE.noise ? 'noise' : engine === ENGINE.vpm ? 'sine' : `rom:User ${g('user') + 1}`, coarse: FOOT[g('moct')], control1: u(['nshape', 'vshape', 'ushape'][engine] ?? 'nshape'), level: u('mlevel') };
  return {
    voice: { mode: MODES[mode], ...(mode === UNISON ? { unisonDetune: unisonCents(g('depth')) } : {}), portamento: { on: g('porta') > 0, time: g('porta') / 127 }, bendUp: g('bendup'), bendDown: -g('benddown'), octave: read(d, 'octave') - 2 },
    osc: [osc(1), osc(2), ...(g('mlevel') ? [multi] : [])], mix: { crossMod: u('xmod'), ring: g('ring') === RING },
    pitch: { lfo1: to === TO_PITCH ? lfo : 0, envDepth: bend, ...(Math.abs(bend) > OPEN ? { env: { attack: u('egA'), decay: u('egD') } } : {}), target: g('pegtarget') === 0 ? 'osc2' : 'osc1+2' },
    filter: { type: 'lpf', slope: 12, cutoff: u('cutoff'), resonance: u('resonance'), envDepth: egPercent(g('egint')) / 100, keyTrack: g('keytrack') / 2, velocity: g('egvel') / 127, lfo1: to === TO_CUTOFF ? lfo : 0, env: eg('eg') },
    amp: { level: 1, env: eg('amp') }, lfo: [{ wave: WAVE[g('lfowave')] ?? 'triangle', rate: u('lforate') }],
  };
}

export function toCommon(d) {
  const x = (k) => read(d, k) / 1023, sub = read(d, 'subon'), reverb = read(d, 'dlrv') === REVERB, wet = Math.max(0, Math.min(1, 1 - (read(d, 'drywet') - 1) / 1023)), effects = {};
  if (read(d, 'modon')) effects.modulation = { type: (MOD_FX.find(([v]) => v === read(d, 'modtype'))?.[1] ?? 'chorus').toLowerCase(), rate: x('modspeed'), level: x('moddepth') };
  if (read(d, 'dlrvon')) effects[reverb ? 'reverb' : 'delay'] = reverb ? { type: 'reverb', time: x('dlrvtime'), level: wet } : { type: 'delay', time: x('dlrvtime'), feedback: x('dlrvdepth'), level: wet };
  if (read(d, 'm_drive')) effects.drive = { type: 'drive', level: read(d, 'm_drive') / 2 };
  return {
    model: COMMON_MODEL, kind: 'patch', name: nameAt(d), ...timbreToCommon(d, 'm'), ...(Object.keys(effects).length ? { effects } : {}),
    ...(sub ? { keyMode: read(d, 'type') === SPLIT ? 'split' : 'dual', ...(read(d, 'type') === SPLIT ? { splitPoint: read(d, 'split') } : {}), layers: [timbreToCommon(d, 's')] } : {}),
    extra: { family: ID, model: ID, program: toBase64(d) },
  };
}

function timbreFromCommon(d, t, c, r) {
  const at = t === 's' ? 'Sub timbre: ' : '', done = (what) => what && r.mapped.push(at + what), near = (what) => r.approximated.push(at + what), lost = (what) => r.dropped.push(at + what);
  const put = (k, v, what) => { if (Number.isFinite(v)) { write(d, `${t}_${k}`, Math.round(v)); done(what); } }, full = (k, x, what) => { if (Number.isFinite(x)) put(k, clamp(x * 1023, 0, 1023), what); }, both = (k, x, what) => { if (Number.isFinite(x)) put(k, clamp(512 + x * 511, 0, 1023), what); };
  const all = (c?.osc || []).filter(Boolean), v = c?.voice || {}, f = c?.filter, isNoise = (o) => /noise/.test(o.wave), noises = all.filter(isNoise), tones = all.filter((o) => !isNoise(o));
  if (all.length) {
    const bal = c.mix?.balance;
    for (const i of [0, 1]) {
      const o = tones[i], n = i + 1; if (!o) { put(`v${n}level`, 0); continue; }
      const wave = String(o.wave || 'saw'), plain = { supersaw: 'saw', pulse: 'square', sine: 'triangle', 'triangle-mod': 'triangle' }[wave] ?? wave, w = WAVE.indexOf(plain);
      put(`v${n}wave`, w < 0 ? 2 : w, `VCO ${n} Wave`); if (plain !== wave || w < 0) near(`VCO ${n} Wave ${wave.replace(/^rom:/, '')} as ${WAVE[w < 0 ? 2 : w]}`);
      const total = (typeof o.coarse === 'number' ? o.coarse * 100 : 0) + (Number.isFinite(o.fine) ? o.fine : 0), oct = clamp(total / 1200, -1, 2), rest = total - 1200 * oct; // the octave switch, then the PITCH knob
      put(`v${n}oct`, oct + 1); put(`v${n}pitch`, nearest(pitchCents, rest), `VCO ${n} Pitch`); if (Math.abs(rest) > 1200) near(`VCO ${n} Pitch (out of range)`);
      if (Number.isFinite(o.pulseWidth) && plain === 'square') full(`v${n}shape`, Math.min(1, Math.abs(o.pulseWidth - 0.5) * 2)); else full(`v${n}shape`, o.control1, `VCO ${n} Shape`);
      full(`v${n}level`, o.level ?? (Number.isFinite(bal) ? Math.min(1, i ? 1 + bal : 1 - bal) : 1), `VCO ${n} Level`);
    }
    // the multi engine has the noise, or else a third oscillator
    const level = c.mix?.noise ?? noises[0]?.level ?? (noises.length ? 1 : 0), third = tones[2];
    if (level > 0.02) { put('engine', ENGINE.noise); put('noise', 0); full('nshape', noises[0]?.control1 ?? 1); full('mlevel', level, 'Noise'); if (third) lost(`oscillators 3-${tones.length}`); } else if (third && (third.level ?? 1) > 0.02) {
      const oct = clamp((typeof third.coarse === 'number' ? third.coarse : 0) / 12, -1, 2);
      put('engine', ENGINE.vpm); put('vpm', 0); full('vshape', third.wave === 'sine' ? third.control1 ?? 0 : 0.2); put('moct', oct + 1); full('mlevel', third.level ?? 1, 'Multi Engine'); if (third.wave !== 'sine') near(`oscillator 3 (${String(third.wave).replace(/^rom:/, '')}) as VPM`); if (tones.length > 3) lost(`oscillators 4-${tones.length}`);
    }
    const sync = tones.slice(0, 2).some((o) => o.sync); put('ring', c.mix?.ring ? RING : sync ? SYNC : 1, 'Ring/Sync'); if (c.mix?.ring && sync) lost('Sync (the switch is on Ring)');
    full('xmod', c.mix?.crossMod, 'Cross Mod Depth');
  }
  if (v.mode) { put('mode', v.mode === 'unison' ? UNISON : v.mode === 'poly' ? POLY : MONO, 'Voice Mode'); put('depth', v.mode === 'unison' ? clamp(((v.unisonDetune ?? 10) * 1023) / 50, 0, 1023) : 0); if (v.mode === 'legato') { put('legato', 1); near('Voice Mode legato as Mono with EG Legato'); } }
  if (v.portamento) put('porta', v.portamento.on === false ? 0 : clamp((v.portamento.time ?? 0) * 127, 0, 127), 'Portamento');
  if (Number.isFinite(v.bendUp)) put('bendup', clamp(Math.abs(v.bendUp), 0, 12), 'Bend Range'); if (Number.isFinite(v.bendDown)) put('benddown', clamp(Math.abs(v.bendDown), 0, 12)); if (Math.max(Math.abs(v.bendUp ?? 0), Math.abs(v.bendDown ?? 0)) > 12) near('Bend Range (12 at most)');
  const env = (p, e, what) => { if (e) { full(`${p}A`, e.attack ?? 0); full(`${p}D`, e.decay ?? 0); full(`${p}S`, e.sustain ?? 1); full(`${p}R`, e.release ?? 0, what); } };
  if (f) {
    if (f.type === 'off' || f.type === 'hpf') { full('cutoff', 1); full('resonance', 0); if (f.type === 'hpf') { put('lowcut', 1); near('the high pass filter as Low Cut'); } } else { full('cutoff', f.cutoff, 'Cutoff'); full('resonance', f.resonance, 'Resonance'); if (f.type && f.type !== 'lpf') near(`filter type ${f.type} as a low pass`); }
    if (f.slope > 12) near(`filter slope ${f.slope} dB as 12 dB`);
    if (Number.isFinite(f.envDepth)) put('egint', nearest(egPercent, f.envDepth * 100), 'Filter EG Int');
    if (Number.isFinite(f.keyTrack)) put('keytrack', clamp(f.keyTrack * 2, 0, 2), 'Keyboard Track'); if (Number.isFinite(f.velocity)) put('egvel', clamp(f.velocity * 127, 0, 127), 'EG Velocity');
    env('eg', f.env, 'EG');
  }
  if (c?.filter2?.type && c.filter2.type !== 'off') lost('filter 2');
  env('amp', c?.amp?.env, 'Amp EG');
  if (Number.isFinite(c?.pitch?.envDepth)) { put('pegint', nearest(pitchEgCents, c.pitch.envDepth * 4800), 'Pitch EG Int'); put('pegtarget', c.pitch.target === 'osc2' ? 0 : 2, 'Pitch EG Target'); if (Math.abs(c.pitch.envDepth) > OPEN && Math.abs(f?.envDepth ?? 0) > OPEN && c.pitch.env) near('the pitch envelope (one EG for cutoff and pitch)'); else if (Math.abs(c.pitch.envDepth) > OPEN && c.pitch.env && !f?.env) { full('egA', c.pitch.env.attack ?? 0); full('egD', c.pitch.env.decay ?? 0); put('egS', 0); } }
  const l = c?.lfo?.[0];
  if (l) { let w = WAVE.indexOf(l.wave); if (w < 0) { w = l.wave === 'saw-down' ? 2 : 1; if (l.wave) near(`LFO Wave ${l.wave} as ${WAVE[w]}`); } put('lfowave', w, 'LFO Wave'); full('lforate', l.rate, 'LFO Rate'); }
  const to = [[TO_PITCH, c?.pitch?.lfo1, 'pitch'], [TO_CUTOFF, f?.lfo1, 'cutoff']].filter(([, x]) => Number.isFinite(x) && Math.abs(x) > OPEN).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
  if (to.length) { put('lfotarget', to[0][0], 'LFO Target'); both('lfoint', to[0][1], 'LFO Int'); if (to[1]) lost(`LFO to ${to[1][2]} (one target)`); }
  if (c?.lfo?.[1] && (c.pitch?.lfo2 || f?.lfo2 || c.amp?.lfo2)) lost('LFO 2');
}

export function fromCommon(c) {
  const r = emptyReport();
  if (c?.extra?.family === ID && c.extra.program) { const b = fromBase64(c.extra.program); if (b.length === 336) { r.mapped.push('the whole program'); return { data: b, report: r }; } }
  const d = initProgram(c?.name || 'Init'), put = (k, v, what) => { if (Number.isFinite(v)) { write(d, k, Math.round(v)); if (what) r.mapped.push(what); } }, full = (k, x, what) => { if (Number.isFinite(x)) put(k, clamp(x * 1023, 0, 1023), what); };
  timbreFromCommon(d, 'm', c || {}, r); if (Number.isFinite(c?.voice?.octave)) put('octave', clamp(c.voice.octave, -2, 2) + 2, 'Octave');
  const layers = c?.layers || [];
  if (layers[0]) { timbreFromCommon(d, 's', layers[0], r); put('subon', 1, 'Sub Timbre'); put('type', c.keyMode === 'split' ? SPLIT : 0, 'Timbre Type'); if (c.keyMode === 'split' && Number.isFinite(c.splitPoint)) put('split', clamp(c.splitPoint, 0, 127), 'Split Point'); if (c.keyMode === 'multi') r.approximated.push('two parts on their own channels as a layer'); if (layers.length > 1) r.dropped.push(`layers 2-${layers.length} (two timbres)`); } else d.copyWithin(80 + SUB, 80, 80 + SUB);
  const e = c?.effects || {}, wet = (x) => put('drywet', clamp((1 - Math.max(0, Math.min(1, x ?? 0.4))) * 1023, 0, 1023) + 1);
  for (const [k, x] of Object.entries(e)) {
    if (!x) continue; const kind = `${k} ${x.type ?? ''}`.toLowerCase();
    if (/drive|dist/.test(kind)) put('m_drive', clamp((x.level ?? 0.5) * 2, 0, 2), 'Drive');
    else if (/delay|echo/.test(kind)) { put('dlrvon', 1); put('dlrv', 1); full('dlrvtime', x.time ?? 0.5); full('dlrvdepth', x.feedback ?? 0.3, 'Delay'); wet(x.level); if (e.reverb) r.dropped.push('the reverb (delay or reverb)'); }
    else if (/reverb/.test(kind)) { if (!e.delay) { put('dlrvon', 1); put('dlrv', REVERB); full('dlrvtime', x.time ?? 0.5, 'Reverb'); wet(x.level); } }
    else if (k === 'modulation' || /chorus|ensemble|phas|flang/.test(kind)) { const t = /ensemble/.test(kind) ? 2 : /phas/.test(kind) ? 3 : /flang/.test(kind) ? 4 : 1; put('modon', 1); put('modtype', t, 'Mod Effect'); full('modspeed', x.rate ?? 0.4); full('moddepth', x.level ?? 0.5); if (t === 1 && !/chorus/.test(kind)) r.approximated.push(`effect ${x.type || k} as Chorus`); }
    else r.dropped.push(`effect ${x.type || k}`);
  }
  return { data: d, report: tidy(r) };
}
