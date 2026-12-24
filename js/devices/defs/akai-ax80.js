// Akai AX80 (1984) with the replacement OS I2, K2 or L2: eight voices of two oscillators with a sub oscillator, VCF, two
// envelopes, four LFOs; 32 presets and 64 programs of 45 bytes, numbers only. Akai's own OS has no patch data over MIDI.
// Checked by running the whole OS K2 in an emulator (tools/akai/ax80_machine.mjs); docs/devices/akai-ax80.md.
//
// - `F0 47 7E pp <45 bytes> F7`, pp 0-63 (A1-B32): stores a program. The sound playing stays until a program change.
// - `F0 47 7E 40 <40h + n> vv F7`, or CC 64 + n on the unit's channel: setting n (1-45) of the sound playing, heard at once.
// - No channel in the SysEx, no answer, no request: the unit sends its 64 programs when Tape, then 30 are pressed.
// - Every message starts with F0 47 7E, which no other Akai editor here takes for its own.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { paramIO, tidy, adsr, hashBytes, clamp } from './translate-helpers.js';

export const SIZE = 45, COUNT = 64, PRESETS = 32;
/** Programs as the panel numbers them: A1-A32, B1-B32. */
export const label = (n) => `${n < 32 ? 'A' : 'B'}${(n & 31) + 1}`;
const SEND_STEPS = 'press Tape, then 30: all 64 programs, one message each (about 4 s). Tape again ends it';

// ------------------------------------------------------------------ the 45 settings, in the panel's order
const G = { osc1: 'OSC 1', osc2: 'OSC 2', vcf: 'VCF', vca: 'VCA', egA: 'EG: VCA', egF: 'EG: VCF', eg: 'EG routing', lfo1: 'LFO: OSC 1', lfo2: 'LFO: OSC 2', lfo3: 'LFO: VCF', pwm: 'Pulse width', lfo: 'LFO display' };
const onOff = [[0, 'Off'], [1, 'On']];
const WAVES = [[0, 'Off'], [1, 'Saw'], [2, 'Pulse'], [3, 'Saw + Pulse']];
const LFO_WAVE = [[0, '1 Square'], [1, '2 Saw down'], [2, '3 Saw up'], [3, '4 Triangle']];
const FEET = ["16'", "8'", "4'", "2'"];
const signed = (v) => (v === 50 ? '0' : v > 50 ? `+${v - 50}` : String(v - 50));
let count = 0;
const at = (group, key, name, more = {}) => { const offset = count++; return { group, key, label: name, offset, size: 1, ...(more.options ? {} : { min: 0, max: 99 }), ...more }; };
const depth = (help) => ({ format: signed, help });
const lfo = (n, g) => [at(g, `lfoDepth${n}`, 'Depth'), at(g, `lfoRate${n}`, 'Speed'), at(g, `lfoDelay${n}`, 'Delay'), at(g, `lfoWave${n}`, 'Waveform', { options: LFO_WAVE })];
const env = (n, g) => [at(g, `a${n}`, 'Attack'), at(g, `d${n}`, 'Decay'), at(g, `s${n}`, 'Sustain'), at(g, `r${n}`, 'Release'), at(g, `envKey${n}`, 'Key Follow')];
export const PARAMS = [
  at(G.osc1, 'range1', 'Range', { options: [[0, FEET[0]], [1, FEET[1]], [2, FEET[2]]] }),
  at(G.osc1, 'wave1', 'Waveform', { options: WAVES }),
  at(G.pwm, 'pw', 'Pulse Width'),
  at(G.pwm, 'pwm', 'PWM Speed', { help: 'Its own LFO.' }),
  at(G.osc1, 'sub', 'Sub Oscillator', { options: onOff, control: 'switch' }),
  at(G.osc1, 'level1', 'Level'),
  at(G.osc2, 'range2', 'Range + Interval', { options: Array.from({ length: 37 }, (_, i) => [i, `${FEET[Math.floor(i / 12)]}${i % 12 ? ` +${i % 12}` : ''}`]), help: 'Octave and semitones above it. It does not follow the range of OSC 1.' }),
  at(G.osc2, 'detune', 'Detune', depth('About 36 cents each way.')),
  at(G.osc2, 'wave2', 'Waveform', { options: WAVES }),
  at(G.osc2, 'xmod', 'Cross Mod', { options: [[0, 'Off'], [1, '1'], [2, '2']], help: 'The panel\'s numbers. They couple the two oscillators (sync, cross modulation).' }),
  at(G.osc2, 'pitchEnv', 'EG Depth', depth('Pitch.')),
  at(G.osc2, 'pitchEg', 'EG Select', { options: [[0, '1 VCF EG'], [1, '2 VCA EG']] }),
  at(G.osc2, 'level2', 'Level'),
  at(G.vcf, 'cutoff', 'Cut Off Freq.'), at(G.vcf, 'reso', 'Emphasis', { help: 'Resonance.' }), at(G.vcf, 'vcfEnv', 'EG Depth', depth('')),
  at(G.vcf, 'keyFollow', 'Key Follow'), at(G.vcf, 'vcfVel', 'Key Velocity', { help: 'Works on EG Depth: nothing at 0.' }), at(G.vcf, 'hpf', 'HPF'),
  ...lfo(1, G.lfo1),
  at(G.lfo, 'lfoPanel', 'Shown on the unit', { options: [[0, '1 OSC 1'], [1, '2 OSC 2'], [2, '3 VCF']], help: 'Which LFO the panel shows and edits. No effect on the sound.' }),
  ...env(1, G.egA),
  at(G.eg, 'egSelect', 'EG Select', { options: [[0, '1 VCA'], [1, '2 VCA + VCF'], [2, '3 VCF']], relayout: true, help: '2: the VCA envelope moves the filter too. 1 and 3 sound the same; they select what the panel shows.' }),
  at(G.vca, 'vcaVel', 'Key Velocity'), at(G.vca, 'level', 'Level'),
  ...lfo(2, G.lfo2), ...lfo(3, G.lfo3), ...env(2, G.egF),
];
const byKey = new Map(PARAMS.map((p) => [p.key, p]));
const maxOf = (p) => (p.options ? p.options.length - 1 : 99);
const LAYOUT = [G.osc1, G.osc2, G.pwm, G.vcf, G.vca, G.eg, G.egA, G.egF, G.lfo1, G.lfo2, G.lfo3, G.lfo];

const START = { range1: 1, wave1: 1, pw: 50, pwm: 0, level1: 99, range2: 12, detune: 54, wave2: 1, pitchEnv: 50, level2: 80, cutoff: 60, reso: 20, vcfEnv: 65, keyFollow: 50, vcfVel: 0, lfoRate1: 50, lfoRate2: 50, lfoRate3: 50, lfoWave1: 3, lfoWave2: 3, lfoWave3: 3, a1: 0, d1: 60, s1: 80, r1: 30, vcaVel: 30, level: 80, a2: 0, d2: 55, s2: 40, r2: 30 };
export function initProgram() { const d = new Uint8Array(SIZE); for (const [k, v] of Object.entries(START)) d[byKey.get(k).offset] = v; return d; }
/** The bytes as the unit takes them: a list value it does not have is played as the first, a number over 99 as 99. */
export const tidyProgram = (d) => Uint8Array.from(PARAMS, (p) => { const v = d[p.offset] ?? 0, m = maxOf(p); return v <= m ? v : p.options ? 0 : m; });

// ------------------------------------------------------------------ messages
const chOf = (ctx) => (ctx?.channel ?? 0) & 15;
const pc = (ctx, n) => [0xc0 | chOf(ctx), n];
const own = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x47 && raw[2] === 0x7e && raw[raw.length - 1] === 0xf7;
export const programMsg = (n, d) => { if (!(n >= 0 && n < COUNT)) throw new Error('programs A1-B32 only'); return [0xf0, 0x47, 0x7e, n, ...tidyProgram(d), 0xf7]; };
export const isProgram = (raw) => own(raw) && raw.length === SIZE + 5 && raw[3] < COUNT;
export const decodeProgram = (raw) => ({ n: raw[3], data: tidyProgram(Uint8Array.from(raw).subarray(4, 4 + SIZE)) });
export const settingMsg = (offset, v) => [0xf0, 0x47, 0x7e, 0x40, 0x41 + offset, v & 127, 0xf7];
const isSetting = (raw) => own(raw) && raw.length === 7 && raw[3] === 0x40 && raw[4] > 0x40 && raw[4] <= 0x40 + SIZE;
/** The whole sound into the one playing. What the panel shows (24, 30) goes first and the rest in order. */
export const allSettings = (d) => Array.from(tidyProgram(d), (v, i) => settingMsg(i, v));

// ------------------------------------------------------------------ translator
const FAMILY = 'akai-ax80';
const LFO_COMMON = ['square', 'saw', 'saw', 'triangle'];
function toCommon(d) {
  const { get } = paramIO(PARAMS), u = (k) => get(d, k) / 99, b = (k) => clamp(get(d, k) - 50, -49, 49) / 49;
  const eg = (n) => adsr(u(`a${n}`), u(`d${n}`), u(`s${n}`), u(`r${n}`)), both = get(d, 'egSelect') === 1;
  const osc = [], range2 = get(d, 'range2'), detune = Math.round(b('detune') * 36);
  const put = (wave, more) => { if (wave & 1) osc.push({ wave: 'saw', ...more }); if (wave & 2) osc.push({ wave: 'square', pulseWidth: u('pw'), ...more }); };
  const c1 = 12 * (get(d, 'range1') - 1);
  put(get(d, 'wave1'), { coarse: c1, fine: 0, level: u('level1') });
  put(get(d, 'wave2'), { coarse: range2 - 12, fine: detune, level: u('level2') });
  if (get(d, 'sub')) osc.push({ wave: 'square', coarse: c1 - 12, fine: 0, level: u('level1') });
  const total = u('level1') + u('level2'), e = get(d, 'pitchEg') ? eg(1) : eg(both ? 1 : 2);
  return {
    model: COMMON_MODEL, kind: 'patch', name: '', voice: { mode: 'poly' }, osc: osc.length ? osc : [{ wave: 'saw', coarse: 0, fine: 0, level: 0 }],
    mix: { balance: total ? (u('level2') - u('level1')) / total : 0, crossMod: get(d, 'xmod') ? 0.5 : 0 },
    pitch: { envDepth: b('pitchEnv'), env: { attack: e.attack, decay: e.decay }, lfo1: u('lfoDepth1'), ...(b('pitchEnv') ? { target: 'osc2' } : {}) },
    filter: { type: 'lpf', slope: 24, cutoff: u('cutoff'), resonance: u('reso'), keyTrack: u('keyFollow'), envDepth: b('vcfEnv'), lfo2: u('lfoDepth3'), env: eg(both ? 1 : 2) },
    amp: { level: u('level'), env: eg(1) },
    lfo: [1, 3].map((n) => ({ wave: LFO_COMMON[get(d, `lfoWave${n}`)], rate: u(`lfoRate${n}`), fade: u(`lfoDelay${n}`) })),
    velocity: { on: !!(get(d, 'vcaVel') || get(d, 'vcfVel')), depths: { 'amp level': u('vcaVel'), 'filter envelope': u('vcfVel') } },
    extra: { family: FAMILY, model: FAMILY, program: toBase64(d), match: hashBytes(d) },
  };
}
function fromCommon(c, base) {
  const d = Uint8Array.from(base), r = emptyReport();
  if (c.extra?.family === FAMILY && c.extra.program) { d.set(tidyProgram(fromBase64(c.extra.program))); r.mapped.push('the whole program (same model)'); return { data: d, report: r }; }
  const { set } = paramIO(PARAMS, r);
  const u = (k, v, what) => { if (Number.isFinite(v)) set(d, k, clamp(Math.round(99 * v), 0, 99), what); };
  const b = (k, v, what) => { if (Number.isFinite(v)) set(d, k, clamp(Math.round(50 + 49 * v), 1, 99), what); };
  const eg = (n, e, what) => { if (!e) return; u(`a${n}`, e.attack, what); u(`d${n}`, e.decay); u(`s${n}`, e.sustain); u(`r${n}`, e.release); };
  const oscs = (c.osc || []).filter((o) => o && o.wave && o.wave !== 'noise' && o.level !== 0);
  if ((c.osc || []).some((o) => o?.wave === 'noise')) r.dropped.push('noise (the unit has none)');
  // the first pitch goes to OSC 1, the next one to OSC 2; a saw and a pulse of one pitch are one oscillator here
  const wide = { 'wide-': -24, 'wide+': 24 };
  const pitchOf = (o) => (wide[o.coarse] ?? (Number(o.coarse) || 0)) + 12 * (c.voice?.octave || 0) + (Number(o.fine) || 0) / 100;
  const bitOf = (o) => (/square|pulse/.test(o.wave) ? 2 : 1), groups = [];
  for (const o of oscs) { const g = groups.find((x) => Math.abs(x.pitch - pitchOf(o)) < 0.005 && !(x.wave & bitOf(o))); if (g) { g.wave |= bitOf(o); g.level = Math.max(g.level, o.level ?? 1); } else groups.push({ pitch: pitchOf(o), wave: bitOf(o), level: o.level ?? 1, osc: o }); }
  if (oscs.some((o) => !/^(saw|square|pulse)$/.test(o.wave))) r.approximated.push(`waveforms: ${[...new Set(oscs.map((o) => o.wave).filter((w) => !/^(saw|square|pulse)$/.test(w)))].join(', ')} as a sawtooth`);
  // OSC 1 only has octaves: one that stands on an octave goes there
  const near = groups.findIndex((g) => Math.abs(g.pitch / 12 - Math.round(g.pitch / 12)) < 0.02);
  if (near > 0 && near < 2) groups.unshift(...groups.splice(near, 1));
  const [one, two] = groups, bal = Number(c.mix?.balance) || 0, lv = (g, i) => g.level * (oscs.some((o) => o.level != null) ? 1 : i ? 1 + Math.min(0, bal) : 1 - Math.max(0, bal));
  set(d, 'wave1', one?.wave ?? 0, one && 'oscillator waveforms'); set(d, 'wave2', two?.wave ?? 0); set(d, 'sub', 0);
  if (one) { set(d, 'range1', clamp(1 + Math.round(one.pitch / 12), 0, 2), 'oscillator pitch'); u('level1', lv(one, 0), 'oscillator levels'); if (Math.abs(one.pitch - 12 * (d[0] - 1)) > 0.01) r.approximated.push('oscillator 1 pitch: octaves only'); }
  if (two) {
    const semis = Math.round(two.pitch); set(d, 'range2', clamp(semis + 12, 0, 36)); u('level2', lv(two, 1)); b('detune', clamp((two.pitch - semis) * 100, -36, 36) / 36, 'detune');
    if (semis < -12 || semis > 24) r.approximated.push('oscillator 2 pitch beyond the range');
    const sub = groups[2]; if (sub && one && sub.wave === 2 && Math.abs(sub.pitch - (one.pitch - 12)) < 0.01) { set(d, 'sub', 1, 'sub oscillator'); groups.splice(2, 1); }
  } else u('level2', 0);
  if (groups.length > 2) r.dropped.push(`${groups.length - 2} more oscillator${groups.length > 3 ? 's' : ''}`);
  const pulse = oscs.find((o) => bitOf(o) === 2); if (pulse) u('pw', pulse.pulseWidth ?? 0.5, 'pulse width');
  if (oscs.some((o) => o.sync)) { r.dropped.push('oscillator sync (set Cross Mod by ear)'); }
  set(d, 'xmod', 0); if (c.mix?.ring || c.mix?.crossMod) r.dropped.push('ring and cross modulation (set Cross Mod by ear)');
  const f = c.filter;
  if (f) {
    u('cutoff', f.cutoff, 'filter cutoff'); u('reso', f.resonance, 'resonance'); u('keyFollow', f.keyTrack, 'filter key follow'); b('vcfEnv', f.envDepth, 'filter envelope depth');
    if (f.type && f.type !== 'lpf') r.approximated.push(`filter type ${f.type} as low-pass`);
    eg(2, f.env, 'filter envelope');
  }
  eg(1, c.amp?.env, 'amplifier envelope'); u('level', c.amp?.level, 'level'); set(d, 'egSelect', 0);
  if (Number.isFinite(c.pitch?.envDepth)) { b('pitchEnv', c.pitch.envDepth, 'pitch envelope depth'); if (c.pitch.envDepth) r.approximated.push('pitch envelope: the filter\'s envelope moves oscillator 2'); set(d, 'pitchEg', 0); }
  // three LFOs, one for each destination: each takes the wave and the speed of the one that moved it
  const lfoFor = (n, src, what) => {
    const l1 = Math.abs(Number(src?.lfo1) || 0), l2 = Math.abs(Number(src?.lfo2) || 0), from = l2 > l1 ? 1 : 0, l = c.lfo?.[from] || c.lfo?.[0];
    u(`lfoDepth${n}`, Math.max(l1, l2), what); if (l1 && l2) r.approximated.push(`${what}: one LFO of the two`);
    if (l) { const w = { triangle: 3, sine: 3, square: 0, saw: 1 }[l.wave]; if (w != null) set(d, `lfoWave${n}`, w, 'LFO waveform'); u(`lfoRate${n}`, l.rate, 'LFO speed'); u(`lfoDelay${n}`, l.fade ?? 0); if (l.wave === 'sample-hold') r.approximated.push('LFO: no random waveform'); }
  };
  lfoFor(1, c.pitch, 'pitch LFO depth'); lfoFor(2, c.pitch, 'pitch LFO depth'); lfoFor(3, f, 'filter LFO depth');
  if (c.amp?.lfo1 || c.amp?.lfo2) r.dropped.push('tremolo (no LFO on the VCA)');
  const vel = c.velocity?.on === false ? {} : c.velocity?.depths || {};
  if (c.velocity) { u('vcaVel', Math.abs(Number(vel['amp level']) || 0), 'velocity'); u('vcfVel', Math.abs(Number(vel['filter envelope']) || 0)); if (Object.entries(vel).some(([k, v]) => v && !['amp level', 'filter envelope'].includes(k))) r.dropped.push('velocity on other settings'); }
  for (const [k, e] of Object.entries(c.effects || {})) if (e?.level) r.dropped.push(e.type ? `${k}: ${e.type}` : k);
  if (c.voice?.mode && c.voice.mode !== 'poly') r.dropped.push('mono or unison (a button on the unit, not in the program)');
  if (c.voice?.portamento?.on) r.dropped.push('portamento');
  if (c.name) r.dropped.push('the name (programs have numbers only)');
  return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ what the unit sent from its panel
/** The last ones, kept 10 minutes and changed with every store: {at, programs: Map(n -> data)}. */
const unit = { at: 0, programs: null };
const kept = () => (unit.programs && Date.now() - unit.at < 600000 ? unit.programs : null);
function listenDump(api, { first = 60000, quiet = 1500 } = {}) {
  const tr = api.g?.transport;
  if (!tr?.on) return Promise.reject(new Error('No MIDI input is open to receive the programs.'));
  api.toast?.(`On the AX80 ${SEND_STEPS}.`, 'info');
  return new Promise((resolve, reject) => {
    const got = new Map(); let off = null;
    let timer = setTimeout(() => { off?.(); reject(new Error('Nothing arrived: on the AX80 press Tape, then 30.')); }, first);
    off = tr.on('sysex', (raw) => {
      if (!isProgram(raw)) return;
      const { n, data } = decodeProgram(raw); got.set(n, data); clearTimeout(timer);
      timer = setTimeout(() => { off(); Object.assign(unit, { at: Date.now(), programs: got }); resolve(got); }, quiet);
    });
    // demo mode: as if the buttons were pressed
    if (tr.sim?.dump && typeof tr._reply === 'function') tr.sim.dump().forEach((m, i) => tr._reply(m, 200 + 17 * i));
  });
}

/** The unit's side of the messages, as the OS takes them. */
export function simulate() {
  const vary = (i) => { const d = initProgram(); d[1] = 1 + (i % 3); d[6] = (i * 5) % 37; d[13] = 30 + ((i * 11) % 65); d[14] = (i * 7) % 80; d[24] = (i * 3) % 40; return d; };
  const st = { ch: 0, programs: Array.from({ length: COUNT }, (_, i) => vary(i)), presets: Array.from({ length: PRESETS }, (_, i) => vary(i + 7)), at: PRESETS, edit: null };
  const load = (n) => { st.at = Math.min(95, n); st.edit = (st.at < PRESETS ? st.presets[st.at] : st.programs[st.at - PRESETS]).slice(); };
  load(PRESETS);
  const put = (i, v) => { const p = PARAMS[i], m = maxOf(p); st.edit[i] = p.options ? Math.min(v, m) : Math.min(v, 99); };
  return {
    state: st,
    dump: () => st.programs.map((d, n) => programMsg(n, d)),
    handle(b) {
      if (!b.length) return null;
      const s = b[0] & 0xf0;
      if (b[0] < 0xf0 && (b[0] & 15) === st.ch) { if (s === 0xc0) load(b[1]); if (s === 0xb0 && b[1] > 64 && b[1] <= 64 + SIZE) put(b[1] - 65, b[2]); return null; }
      if (isProgram(b)) st.programs[b[3]] = Uint8Array.from(b).slice(4, 4 + SIZE);
      else if (isSetting(b)) put(b[4] - 0x41, b[5]);
      return null;
    },
  };
}

// ------------------------------------------------------------------ the editor
const BANKS = [[0, 'Bank A'], [32, 'Bank B'], [-32, 'Presets']];
export default {
  simulate,
  coverage: 'Edits all 45 settings of the sound playing, live. Stores programs A1-B32; reads them when the unit sends them from its panel. Needs a replacement OS that adds patch data over MIDI: with Akai\'s own OS nothing here works. Checked with that OS in an emulator, not on hardware.',
  sysex: { manufacturer: [0x47], deviceIdDefault: 0 },
  deviceId: false, identity: false, // the messages carry no channel, and nothing is answered
  minGap: 1,
  deviceIds: ['akai-ax80'],
  credits: 'Works with the "AX80 Rev I2, K2 and L2 Firmware" by R. (Bob) Grieb and an anonymous co-author. Thanks to both.',
  unitSetup: [
    { name: 'Operating system', value: 'I2, K2 or L2', where: 'The EPROM inside the unit', need: 'everything here. Akai\'s own OS (I, K, L) has no patch data over MIDI.', required: true },
    { name: 'Memory Protect', value: 'Off', where: 'Switch on the back', need: 'storing into bank A and B1-B14.' },
    { name: 'MIDI receive channel', value: 'The channel selected here', where: 'MIDI channel button (the display shows rC)', need: 'selecting programs. Editing works on any channel.' },
  ],
  recognise: isProgram,
  isOwn: own,
  isRequest: () => false,
  panelDump: { text: SEND_STEPS, quiet: 1500, expect: COUNT },
  describe: (raw) => {
    if (isProgram(raw)) return `AX80 program ${label(raw[3])}`;
    if (isSetting(raw)) { const p = PARAMS[raw[4] - 0x41]; return `AX80 ${p.group} ${p.label}: ${raw[5]}`; }
    return null;
  },
  libraryItems: (msgs) => msgs.flatMap((m, i) => { if (!isProgram(m)) return []; const { n, data } = decodeProgram(m); return [{ key: String(i), label: `Program ${label(n)}`, name: '', object: 'program', data, msgs: [m] }]; }),
  sendQuestion: (msgs) => { const l = msgs.filter(isProgram).map((m) => label(m[3])); return l.length ? `This replaces ${l.length > 3 ? `${l.length} programs (${l[0]}-${l.at(-1)})` : `program ${l.join(', ')}`} of the AX80. Go on?` : null; },
  objects: [{
    key: 'program', page: 'Program', icon: '◆', label: 'Program', size: SIZE, init: initProgram, params: PARAMS, cols: 3, name: () => '',
    layout: LAYOUT.map((group) => ({ group })),
    groupInfo: {
      [G.egF]: { note: 'Not used while EG Select is 2: the VCA envelope moves the filter.' },
      [G.pwm]: { note: 'For the pulse waves of the oscillators.' },
    },
    note: 'Changes go to the sound playing and are lost with the next program change: Store keeps them. The unit sends its programs only from its panel (Tape, then 30).',
    sendParam: (p, v) => settingMsg(p.offset, v),
    sendAll: { label: 'Send to the sound playing', build: (d) => allSettings(d) },
    toSyx: (d) => programMsg(COUNT - 1, d),
    fromSyx: (msgs) => { for (const m of msgs) if (isProgram(m)) return decodeProgram(m).data; return null; },
    generator: { send: 'all', exclude: ['lfoPanel'] },
    slots: {
      label: 'Programs', banks: BANKS, count: () => 32, slotLabel: (b, i) => (b < 0 ? `P${i + 1}` : label(b + i)), needs: 'reply',
      fetch: async (api, b, i) => {
        if (b < 0) throw new Error('The presets are in ROM and the unit cannot send them.');
        const d = (kept() || await listenDump(api)).get(b + i);
        if (!d) throw new Error(`Program ${label(b + i)} did not arrive.`);
        return Uint8Array.from(d);
      },
      store: (b, i, ctx, d) => { unit.programs?.set(b + i, tidyProgram(d)); return [programMsg(b + i, d), pc(ctx, PRESETS + b + i)]; },
      storeQuestion: (b, i) => `Store the sound into program ${label(b + i)}? This replaces what is there.`,
      recall: (b, i, ctx) => pc(ctx, b < 0 ? i : PRESETS + b + i),
      writable: (b) => b >= 0,
      scannable: () => false, // programs have no names
      note: (b) => (b < 0 ? 'In ROM: they can be played, not read.' : 'Edit waits until the unit sends its programs (press Tape, then 30 on it) and keeps them for 10 minutes.'),
    },
    toCommon, fromCommon,
  }],
};
export const _test = { unit, listenDump, LAYOUT, maxOf };
