// Nord Lead 4 sounds <-> the shared synth model (core/mainlib/common.js). Two oscillators, FM or sync between them, one filter,
// three envelopes, two LFOs with one destination each, morphs of wheel and velocity, one effect and delay or reverb. The seven
// Impulse Morphs have no place in the model: the same instrument gets them back from `extra`.
import { COMMON_MODEL, emptyReport, unit, fromUnit } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { paramIO, tidy, placeFeatureReported, hashBytes, effectKind } from './translate-helpers.js';
import { D } from './clavia-nordlead4-data.js';
import { programParams, SLOTS, BENDS, EFFECTS, WAVETABLES, FILTERS } from './clavia-nordlead4-params.js';

const FAMILY = 'clavia-nordlead4';
const PARAMS = programParams();
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const s8 = (v) => (v << 24) >> 24;
const fx = (id) => D.nS + id;
const around = (v) => Math.max(-1, Math.min(1, (v - 60) / 60)), fromAround = (u) => Math.max(0, Math.min(120, Math.round(60 + u * 60)));
const WAVES = ['triangle', 'saw', 'square', 'pulse', 'pulse', null, 'sine'], WIDTHS = [0, 0, 0, 0.34, 0.8, 0, 0];
const FILTER = [['lpf', 12], ['lpf', 24], ['lpf', 48], ['bpf', 12], ['hpf', 24], ['lpf', 24], ['lpf', 24]];
const LFO1_IDS = ['square', 'saw', 'saw', 'saw', 'saw', 'triangle'], LFO2_IDS = ['square', 'saw', 'saw', 'random', 'sample-hold', 'triangle'];
const DEPTHS = { cutoff: 50, resonance: 51, 'filter envelope': 52, level: 53, mix: 35 };
const UNISON = [0, 6, 12, 20];
/** Delay time by the OS's own curve (its table, 16 steps apart), in ms. */
const MS = [1356, 915, 611, 403, 260, 162, 95, 48, 18];
const delayMs = (v) => { const k = Math.min(7, v >> 4), n = k === 7 ? 15 : 16, x = (v - 16 * k) / n; return MS[k] + (MS[k + 1] - MS[k]) * x; };
const LFO2 = (d) => around(d[17]), LFO1 = (d) => (d[60] ? 0 : around(d[9]));

export function programToCommon(d) {
  const mix = unit(d[35]), amt = [LFO1(d), LFO2(d)], to = (n, list) => (list.includes(d[n ? 13 : 5]) ? amt[n] : 0), mod = d[33];
  const env = (a) => ({ attack: unit(d[a]), decay: unit(d[a + 1]), sustain: unit(d[a + 2]), release: unit(d[a + 3]) });
  const osc = (n, w) => ({
    on: n ? mix > 0 : mix < 1, wave: w === 5 ? (n ? 'noise' : `rom:${WAVETABLES[d[28]]?.[1] ?? 'None'}`) : w === 2 && to(0, [5]) ? 'pulse' : WAVES[w], coarse: n && w !== 5 ? d[31] - 60 : 0, fine: n && w !== 5 ? Math.sign(d[32] - 60) * Math.round(Math.abs(d[32] - 60) * 5 / 6) || 0 : 0,
    level: Math.min(1, 2 * (n ? mix : 1 - mix)), pulseWidth: WIDTHS[w], pwmDepth: w === 2 ? to(0, [5]) : 0, ...(!n && mod > 3 ? { sync: true, control1: unit(d[34]) } : {}),
  });
  const morph = (k) => Object.fromEntries(Object.entries(DEPTHS).map(([name, i]) => [name, s8(d[D.morphAt(i, k)]) / 127]).filter(([, v]) => v));
  const wheel = morph(0), vel = morph(1);
  if (d[40] && !vel.level) vel.level = 1;
  if (d[47] && !vel['filter envelope'] && d[52] !== 60) vel['filter envelope'] = 1;
  const text = BENDS[d[71]] ?? '2', bend = d[71] > 10 ? [2, d[71] === 11 ? 12 : 24] : [Number(text) || 0, Number(text) || 0];
  const pitchEnv = d[23] >= 2 && d[23] <= 4 ? around(d[22]) : 0, [type, slope] = FILTER[d[45]], effects = {};
  if (d[fx(8)]) effects.modulation = { type: ['Bit Crusher', 'Compressor', 'Drive', 'Talk 1', 'Talk 2', 'Comb'][d[fx(9)]], level: 1, amount: unit(d[fx(10)]) };
  if (d[fx(0)] && d[fx(11)]) effects.reverb = { type: ['Room Reverb', 'Room Reverb', 'Stage Reverb', 'Hall Reverb'][d[fx(6)]], time: [0.2, 0.2, 0.5, 0.8][d[fx(6)]], level: unit(d[fx(4)]) };
  if (d[fx(0)] && !d[fx(11)]) effects.delay = { type: 'Delay', time: Math.min(1, delayMs(d[fx(13)]) / 1500), feedback: d[fx(5)] / 3, level: unit(d[fx(4)]) };
  return {
    model: COMMON_MODEL, kind: 'patch', name: D.nameAt(d, D.BODY),
    voice: { mode: ['poly', 'legato', 'mono'][d[1]], portamento: { on: d[2] > 0, time: unit(d[2]) }, octave: d[0] - 2, bendUp: bend[0], bendDown: bend[1], ...(d[54] ? { unisonDetune: UNISON[d[54]] } : {}) },
    osc: [osc(0, d[26]), osc(1, d[30])],
    mix: { balance: 2 * mix - 1, crossMod: mod > 0 && mod < 4 ? unit(d[34]) : 0, ring: 0 },
    pitch: { lfo1: to(0, [3]), lfo2: to(1, [2, 3, 4]), envDepth: pitchEnv, env: { attack: unit(d[20]), decay: unit(d[21]) }, target: d[23] === 4 ? 'osc2' : 'osc1+2' },
    filter: { type, slope, cutoff: unit(d[50]), resonance: unit(d[51]), keyTrack: d[46] / 3, envDepth: around(d[52]), lfo1: to(0, [0]), lfo2: to(1, [0]), env: env(41) },
    amp: { level: unit(d[53]), lfo1: to(0, [4]), lfo2: 0, pan: to(1, [5]) ? 'auto' : 'off', env: env(36) },
    lfo: [{ wave: LFO1_IDS[d[4]], rate: unit(d[8]) }, { wave: LFO2_IDS[d[12]], rate: unit(d[16]) }],
    velocity: { on: Object.keys(vel).length > 0, depths: vel },
    ...(Object.keys(wheel).length ? { controller: { depths: wheel } } : {}),
    ...(d[60] && d[61] ? { arp: { on: true, mode: ['up', 'down', 'updown', 'random', 'chord'][d[63]] } } : {}),
    ...(Object.keys(effects).length ? { effects } : {}),
    extra: { family: FAMILY, model: FAMILY, match: hashBytes(d), program: toBase64(d) },
  };
}

function exact(c, key, size, r) {
  if (c.extra?.family !== FAMILY || !c.extra[key]) return null;
  const d = fromBase64(c.extra[key]);
  if (d.length !== size) return null;
  r.mapped.push(`the whole ${key} (the same instrument)`);
  return d;
}

export function programFromCommon(c, base) {
  const r = emptyReport();
  const whole = exact(c, 'program', D.SIZE, r);
  if (whole) return { data: D.clean(whole), report: tidy(r) };
  let d = Uint8Array.from(base?.length === D.SIZE ? base : D.initProgram());
  const io = paramIO(PARAMS, r), choices = [];
  const set = (k, v, what) => io.set(d, k, v, what);
  const U = (k, v, what) => { if (num(v)) set(k, fromUnit(v), what); };
  const feats = (k, ids) => io.param(k).options.map(([value, label]) => ({ value, label, id: ids[value] ?? null }));
  const semi = (v) => (v === 'wide+' ? 24 : v === 'wide-' ? -24 : v ?? 0);
  d.fill(0, D.nV, D.BODY); // no morphs and no chord bits from the sound that was there
  set('chordOn', 0);

  const all = (c.osc || []).filter((o) => o && o.on !== false && (o.level ?? 1) > 0), pwm = Math.max(0, ...all.map((o) => Math.abs(o.pwmDepth || 0)));
  if (all.length) {
    const ownWave = (o) => (String(o?.wave).startsWith('rom:') ? WAVETABLES.findIndex(([, n]) => n === o.wave.slice(4)) : -1);
    const noise = all.find((o) => o.wave === 'noise'), tuned = all.filter((o) => o.wave !== 'noise');
    let o1 = tuned[0] || null, o2 = tuned[1] || noise || null;
    if (ownWave(o1) < 0 && ownWave(o2) >= 0) [o1, o2] = [o2, o1]; // only oscillator 1 has the wavetables
    const swapped = o1 === tuned[1] && !!o1;
    [[o1, 1], [o2, 2]].forEach(([o, n]) => {
      if (!o) return;
      const own = n === 1 ? ownWave(o) : -1, what = `Oscillator ${n} waveform`;
      if (own >= 0) { set('wave1', 5); set('wavetable', own, what); return; }
      const id = o.wave === 'supersaw' ? 'saw' : o.wave || 'saw';
      if (id === 'pulse') { const w = o.pwmDepth ? 0 : o.pulseWidth ?? 0; set(`wave${n}`, w < 0.17 ? 2 : w < 0.57 ? 3 : 4, what); if (Math.min(...[0, 0.34, 0.8].map((x) => Math.abs(x - w))) > 0.03) r.approximated.push('Pulse width → 50%, 33% or 10%'); return; }
      set(`wave${n}`, placeFeatureReported(r, choices, what, 'osc-wave', id, feats(`wave${n}`, ['triangle', 'saw', 'square', 'pulse', null, n === 2 ? 'noise' : null, 'sine']).filter((f) => n === 2 || f.value !== 5), 'saw', { param: `wave${n}` }));
      if (o.wave === 'supersaw') r.approximated.push('Super saw → saw with unison');
    });
    const root = o1 ? semi(o1.coarse) * 100 + (o1.fine || 0) : 0, oct = Math.round(root / 1200);
    set('octave', 2 + Math.max(-2, Math.min(2, oct + (c.voice?.octave || 0))), root || c.voice?.octave ? 'Octave shift' : null);
    if (Math.abs(root - 1200 * oct) > 1) r.approximated.push('Oscillator 1 pitch → octave shift');
    if (o2 && o2.wave !== 'noise') {
      const cent = semi(o2.coarse) * 100 + (o2.fine || 0) - (o1 ? root : 0), st = Math.max(-60, Math.min(60, Math.round(cent / 100)));
      set('semi', 60 + st, 'Oscillator 2 pitch'); set('fine', 60 + Math.max(-60, Math.min(60, Math.round((cent - st * 100) * 6 / 5)))); set('track2', 0);
    }
    if (o2?.wave === 'noise') { set('noiseFreq', 120); set('noiseRes', 0); set('noiseTrack', 1); }
    const a = o1 ? o1.level ?? 1 : 0, b = o2 ? o2.level ?? 1 : 0;
    const balance = num(c.mix?.balance) && o1 && o2 ? (swapped ? -c.mix.balance : c.mix.balance) : null;
    set('mix', balance != null ? fromUnit((balance + 1) / 2) : a + b ? fromUnit(b / (a + b)) : 0, 'Osc mix');
    const kept = [o1, o2].filter(Boolean).length; if (all.length > kept) r.dropped.push(`${all.length - kept} oscillator(s) beyond two`);
    const fm = Math.abs(c.mix?.crossMod || 0), sync = all.find((o) => o.sync);
    set('oscMod', 0); set('oscModAmount', 0);
    if (sync && !(fm > 0.5)) { set('oscMod', 5); U('oscModAmount', sync.control1 ?? 0.3, 'Sync'); if (fm) r.dropped.push('Cross modulation (one oscillator modulation at a time)'); } else if (fm) { set('oscMod', 1); U('oscModAmount', fm, 'Cross modulation (FM)'); if (sync) r.dropped.push('Sync (one oscillator modulation at a time)'); }
    if (c.mix?.ring) r.dropped.push('Ring modulation');
  }

  const v = c.voice || {};
  if (v.mode) set('mode', { mono: 2, unison: 2, legato: 1 }[v.mode] ?? 0, 'Play mode');
  set('unison', v.unisonDetune ? (v.unisonDetune < 9 ? 1 : v.unisonDetune < 16 ? 2 : 3) : v.mode === 'unison' || all[0]?.wave === 'supersaw' ? 2 : 0, v.unisonDetune || v.mode === 'unison' ? 'Unison' : null);
  if (v.portamento) U('glide', v.portamento.on === false ? 0 : v.portamento.time ?? 0, 'Glide');
  if (num(v.bendUp)) {
    const steps = BENDS.map((b, i) => (i === 0 ? 0 : i < 11 ? Number(b) : 99));
    let k = steps.reduce((b, s, i) => (Math.abs(s - v.bendUp) < Math.abs(steps[b] - v.bendUp) ? i : b), 0);
    if (v.bendUp === 2 && (v.bendDown === 12 || v.bendDown === 24)) k = v.bendDown === 12 ? 11 : 12; else if (steps[k] !== v.bendUp || (num(v.bendDown) && v.bendDown !== v.bendUp)) r.approximated.push('Bend range');
    set('bend', k, 'Bend range');
  }

  const f = c.filter || {};
  if (f.type) {
    const at = placeFeatureReported(r, choices, 'Filter type', 'filter-type', f.type, FILTERS.map((label, value) => ({ value, label, id: ['lpf', null, null, 'bpf', 'hpf', null, null][value] })), 'lpf', { param: 'filterType' }), want = f.slope ?? 24;
    set('filterType', at === 0 ? (want >= 36 ? 2 : want >= 18 ? 1 : 0) : at);
    const got = FILTER[d[45]][1]; if (f.slope && f.slope !== got) r.approximated.push(`${f.slope} dB slope → ${got} dB`);
  } else if (c.osc) { set('filterType', 1); set('freq', 127); }
  U('freq', f.cutoff, 'Filter frequency'); U('resonance', f.resonance, 'Resonance'); set('drive', 0);
  if (num(f.keyTrack)) set('track', Math.max(0, Math.min(3, Math.round(f.keyTrack * 3))), 'Filter keyboard track');
  if (num(f.envDepth)) set('filterEnv', fromAround(f.envDepth), 'Filter envelope amount');
  const env = (e, pre, what) => { if (e) { U(`${pre}Attack`, e.attack); U(`${pre}Decay`, e.decay); U(`${pre}Sustain`, e.sustain ?? 1); U(`${pre}Release`, e.release); r.mapped.push(what); } };
  env(f.env, 'f', 'Filter envelope'); env(c.amp?.env, 'a', 'Amplifier envelope'); U('level', c.amp?.level, 'Output level');
  if (c.pitch) {
    const depth = c.pitch.envDepth || 0;
    set('mDest', c.pitch.target === 'osc2' ? 4 : 3); set('mAmount', fromAround(depth), depth ? 'Pitch envelope' : null); set('mRelMode', 0);
    U('mAttack', c.pitch.env?.attack); U('mDecay', c.pitch.env?.decay);
  }

  // each LFO has one destination, LFO 1 none for the pitch of both oscillators: what suits LFO 2 better goes there
  const wants = (n) => [[c.pitch?.[`lfo${n}`], 'pitch'], [f[`lfo${n}`], 'filter'], [c.amp?.[`lfo${n}`], 'level'], ...(n === 1 ? [[pwm, 'pulse width']] : [[c.amp?.pan === 'auto' ? 0.5 : 0, 'pan']])].filter(([x]) => num(x) && x).sort((a, b) => Math.abs(b[0]) - Math.abs(a[0]));
  const DEST = [{ filter: 0, level: 4, 'pulse width': 5 }, { filter: 0, pitch: 3, pan: 5 }], src = [[1, wants(1)], [2, wants(2)]], place = [null, null];
  if (src[0][1][0]?.[1] === 'pitch' && (!src[1][1].length || DEST[0][src[1][1][0][1]] != null)) src.reverse(); // vibrato by LFO 1: the two change places
  src.forEach(([n, list], k) => { const hit = list.find(([, what]) => DEST[k][what] != null); place[k] = { n, hit }; for (const x of list) if (x !== hit) r.dropped.push(`LFO ${n} to ${x[1]} (one destination each)`); });
  set('arpMode', 0); set('arpOn', 0);
  place.forEach(({ n, hit }, k) => {
    const x = c.lfo?.[n - 1], to = `lfo${k + 1}`;
    if (!x && !hit) return;
    set(`${to}Amount`, hit ? fromAround(hit[0]) : 60, hit ? `LFO ${n} to ${hit[1]}` : null); if (hit) set(`${to}Dest`, DEST[k][hit[1]]);
    set(`${to}Sync`, 0); U(`${to}Rate`, x?.rate, `LFO ${n} rate`);
    if (x?.wave) set(`${to}Wave`, placeFeatureReported(r, choices, `LFO ${n} waveform`, 'lfo-wave', x.wave, feats(`${to}Wave`, k ? ['square', null, 'saw', 'random', 'sample-hold', 'triangle'] : ['square', null, 'saw', null, null, 'triangle']), 'triangle', { param: `${to}Wave` }));
    if (x?.fade) r.dropped.push(`LFO ${n} fade`);
    if (n !== k + 1 && hit) r.approximated.push(`LFO ${n} → LFO ${k + 1}, which reaches the pitch or leaves it free`);
  });

  set('vibrato', 0); set('aVelocity', 0); set('fVelocity', 0);
  [[c.velocity?.on === false ? {} : c.velocity?.depths || {}, 1, 'Velocity'], [c.controller?.depths || {}, 0, 'Mod wheel']].forEach(([list, k, what]) => {
    for (const [n, x] of Object.entries(list)) {
      if (!num(x) || !x) continue;
      if (k === 1 && x > 0 && n === 'level') { set('aVelocity', 1, 'Velocity to level'); continue; }
      if (k === 1 && x === 1 && n === 'filter envelope') { set('fVelocity', 1, 'Velocity to filter envelope'); continue; }
      const i = DEPTHS[n];
      if (i == null) { r.dropped.push(`${what} to ${n}`); continue; }
      d[D.morphAt(i, k)] = Math.max(-127, Math.min(127, Math.round(x * 127))) & 255; r.mapped.push(`${what} to ${n}`);
    }
  });
  if (c.arp?.on) {
    set('arpMode', 1); set('arpOn', 1, 'Arpeggiator'); const m = { up: 0, down: 1, updown: 2, random: 3, chord: 4 }[c.arp.mode]; if (m != null) set('arpDir', m);
    if (place[0].hit) r.dropped.push(`LFO ${place[0].n} (the arpeggiator takes the place of LFO 1)`);
  }

  set('fxOn', 0); set('spaceOn', 0);
  const list = Object.entries(c.effects || {}).filter(([, x]) => x && (x.level ?? 0) > 0).map(([k, x]) => [k === 'delay' || k === 'reverb' ? k : effectKind(x.type || k), x]);
  const space = list.filter(([k]) => k === 'delay' || k === 'reverb').sort((a, b) => b[1].level - a[1].level);
  space.slice(1).forEach(([, x]) => r.dropped.push(`Effect ${x.type || 'delay or reverb'} (delay or reverb, not both)`));
  if (space.length) {
    const [kind, x] = space[0], t = String(x.type || '').toLowerCase();
    set('spaceOn', 1); set('spaceType', kind === 'reverb' ? 1 : 0, kind === 'reverb' ? 'Reverb' : 'Delay'); U('spaceMix', x.level);
    if (kind === 'reverb') set('reverbType', t.includes('room') ? 1 : t.includes('stage') ? 2 : t.includes('hall') || !num(x.time) ? 3 : 1 + Math.min(2, Math.floor(x.time * 3)));
    else {
      set('delaySync', 0); if (num(x.time)) { const ms = x.time * 1500; let best = 0; for (let i = 1; i < 128; i++) if (Math.abs(delayMs(i) - ms) < Math.abs(delayMs(best) - ms)) best = i; set('delayTime', best); }
      if (num(x.feedback)) set('feedback', Math.max(0, Math.min(3, Math.round(x.feedback * 3))));
    }
  }
  for (const [kind, x] of list.filter((e) => !space.includes(e))) {
    const t = String(x.type || '').toLowerCase(), at = /crush/.test(t) ? 0 : /compress/.test(t) ? 1 : /talk 2/.test(t) ? 4 : /talk|formant/.test(t) ? 3 : /comb/.test(t) ? 5 : kind === 'distortion' ? 2 : kind === 'phaser' || kind === 'flanger' ? 5 : null;
    if (at == null || d[fx(8)]) { r.dropped.push(`Effect ${x.type || kind}`); continue; }
    set('fxOn', 1); set('fxType', at, `Effect ${EFFECTS[at]}`); U('fxAmount', x.amount ?? x.rate ?? x.level);
    if (kind === 'phaser' || kind === 'flanger') r.approximated.push(`${x.type} → Comb`);
  }
  if (c.tone && (c.tone.bass || c.tone.treble)) r.dropped.push('Tone (bass/treble)');
  if (c.name) d = D.withName(d, D.BODY, c.name);
  return { data: D.clean(d), report: tidy(r), choices };
}

export function perfToCommon(d) {
  const mask = d[3], first = [0, 1, 2, 3].find((s) => (mask >> s) & 1) ?? 0;
  const said = (s) => { const at = D.PERF_SOUND + s * D.BODY, w = d[at + 26]; return w === 5 ? WAVETABLES[d[at + 28]]?.[1] ?? 'None' : ['Triangle', 'Sawtooth', 'Pulse', 'Pulse', 'Pulse', '', 'Sine'][w]; };
  return {
    ...programToCommon(D.slotProgram(d, first)), kind: 'performance', name: D.nameAt(d, D.PERF_NAME),
    parts: SLOTS.map((l, s) => ({ part: s + 1, name: `Slot ${l}: ${said(s)}`, on: !!((mask >> s) & 1), channel: null })),
    extra: { family: FAMILY, model: FAMILY, match: hashBytes(d), performance: toBase64(d) },
  };
}
export function perfFromCommon(c, base) {
  const r = emptyReport();
  const whole = exact(c, 'performance', D.PERF_SIZE, r);
  if (whole) return { data: whole, report: tidy(r) };
  let d = Uint8Array.from(base?.length === D.PERF_SIZE ? base : D.initPerf());
  const res = programFromCommon(c, D.initProgram());
  d.set(res.data.subarray(0, D.BODY), D.PERF_SOUND); d[3] = 1; d[1] = 0;
  if (c.name) d = D.withName(d, D.PERF_NAME, c.name);
  res.report.approximated.push('One sound: slot A plays it, the other slots are off');
  return { data: d, report: res.report, choices: [] };
}
