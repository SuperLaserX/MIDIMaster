// Akai AX73 (1986) and VX90, its rack: six voices of one VCO, noise or a sampler input, VCF, two envelopes and an LFO, 100
// programs. One OS for both (1.1, 1.2, 1.2a, 1.4a), read and run in an emulator (tools/akai/ax73_machine.mjs);
// docs/devices/akai-ax73.md.
//
// - SysEx: `F0 47 <bytes> F7` (receiver 585D / 586F) writes the bytes into the program memory as they are, from program 00
//   on: 52 bytes a program. No channel, no address, no check, and MEMORY PROTECT is not looked at. More than 5200 bytes
//   would run into the unit's settings and stack: never sent from here.
// - Nothing makes the unit send a program: they come out by TAPE only (akai-ax73-tape.js).
// - So a sound is heard by writing program 00 and choosing it: the unit plays a copy, and the old program 00 can go back
//   behind it when it is known. A program change ends the notes held.
// - The unit takes 256 bytes ahead of its work. The AX73 works them off at about 1400 a second (its keyboard scan costs the
//   time), slower than MIDI brings them: seven programs in one message are safe, nine are not. The VX90 keeps up.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { compatibleIds } from '../../core/mainlib/compatible.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { parseWav, writeWav, floatToInt16 } from '../../core/wav.js';
import { h, clear, toast, confirmDialog, formDialog, pickFiles, downloadBlob, shortNote, splitSysex } from '../../core/ui/dom.js';
import { paramIO, tidy, adsr, hashBytes, clamp } from './translate-helpers.js';
import { LCD_A00, byteName, charRange } from '../generic/namefield.js';
import { encodeTape, decodeTape } from './akai-ax73-tape.js';

export const SIZE = 52, COUNT = 100, BANK = SIZE * COUNT;
/** The most programs the AX73 is sent in one message; the VX90 takes all 100. */
export const AX73_AT_ONCE = 7;
const two = (n) => String(n).padStart(2, '0');

// ------------------------------------------------------------------ the 52 bytes
const NAME = { ...byteName({ at: 40, length: 12, map: LCD_A00 }), chars: charRange(32, 96, LCD_A00), upper: true };
export const programName = (d) => NAME.get(d).trim();

const onOff = [[0, 'Off'], [1, 'On']];
const list = (names) => names.map((n, i) => [i, n]);
const KEYS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
/** A key as the unit writes it: 3C is middle C (MIDI note 60, stored as 48). */
export const keyLabel = (v) => `${Math.max(0, Math.floor(v / 12) - 1)}${KEYS[v % 12]}`;
const plus = (v) => (v > 50 ? `+${v - 50}` : String(v - 50));
const amount = (group, key, label, extra = {}) => ({ group, key, label, min: 0, max: 100, ...extra });
const depth = (group, key, label, extra = {}) => amount(group, key, label, { format: plus, ...extra });
const choice = (group, key, label, options, extra = {}) => ({ group, key, label, options, ...extra });
const G = { vco: 'VCO', mix: 'Noise and sampler', vcf: 'VCF', env1: 'Envelope 1', env2: 'Envelope 2', vca: 'VCA', lfo: 'LFO', play: 'Playing', wheel: 'Wheels', split: 'MIDI split' };
/** One a byte, in the order of the memory; the unit's own names (E00 ... E71) in the help. */
export const PARAMS = [
  choice(G.vco, 'octave', 'Octave', list(["16'", "8'", "4'", "2'"]), { e: 'E00 VCOaOCT' }),
  choice(G.vco, 'wave', 'Waveform', list(['Sawtooth', 'Triangle', 'Pulse', 'Saw + Triangle']), { e: 'E01 VCOaWF' }),
  amount(G.vco, 'pw', 'Pulse Width', { e: 'E02 VCOaPW', help: 'Pulse waveform only.' }),
  amount(G.vco, 'pwm', 'PWM Speed', { e: 'E03 VCOaPWMS', help: 'Speed of the pulse width modulation; none while Pulse Width is 0.' }),
  amount(G.vco, 'pitchEnv', 'Envelope to Pitch', { e: 'E04 VCOaEG', help: 'Envelope 2.' }),
  choice(G.mix, 'noise', 'Noise', onOff, { control: 'switch', e: 'E05 NOISEb' }),
  choice(G.mix, 'sampler', 'Sampler', onOff, { control: 'switch', e: 'E06 SAMPLERb', help: 'The SAMPLER IN jack as the second sound. While on, the unit also plays the sampler over MIDI OUT, one channel for each of the six voices.' }),
  amount(G.mix, 'balance', 'Balance', { e: 'E07 a-b BAL.', get: (d) => 100 - Math.min(100, d[7]), set: (d, v) => { d[7] = 100 - v; }, help: '0: only the VCO. 100: only noise and sampler.' }),
  amount(G.vcf, 'cutoff', 'Cutoff', { e: 'E10 VCF FREQ' }),
  amount(G.vcf, 'reso', 'Resonance', { e: 'E11 VCF RESO' }),
  amount(G.vcf, 'owfm', 'VCO to Cutoff', { e: 'E12 VCF OWFM', help: 'The VCO waveform modulates the filter.' }),
  depth(G.vcf, 'vcfEnv', 'Envelope Depth', { e: 'E13 VCF EG' }),
  amount(G.vcf, 'keyFollow', 'Key Follow', { e: 'E14 VCF KEYF' }),
  depth(G.vcf, 'vcfVelo', 'Velocity', { e: 'E15 VCF VELO', help: 'How much the key speed changes Envelope Depth. No effect while that is 0.' }),
  amount(G.vcf, 'hpf', 'High-pass', { e: 'E16 HPF' }),
  choice(G.env1, 'egSel', 'Filter follows', list(['Envelope 2', 'Envelope 1']), { e: 'E20 EG SEL (A#F, A=F)', help: 'Which envelope moves the filter.' }),
  amount(G.env1, 'a1', 'Attack', { e: 'E21' }), amount(G.env1, 'd1', 'Decay', { e: 'E22' }), amount(G.env1, 's1', 'Sustain', { e: 'E23' }), amount(G.env1, 'r1', 'Release', { e: 'E24' }),
  amount(G.env2, 'a2', 'Attack', { e: 'E25' }), amount(G.env2, 'd2', 'Decay', { e: 'E26' }), amount(G.env2, 's2', 'Sustain', { e: 'E27' }), amount(G.env2, 'r2', 'Release', { e: 'E28' }),
  amount(G.vca, 'level', 'Level', { e: 'E30 VCA LVL.' }),
  depth(G.vca, 'vcaVelo', 'Velocity', { e: 'E31 VCA VELO' }),
  choice(G.lfo, 'lfoDest', 'Destination', list(['Off', 'VCO', 'VCF', 'VCA']), { e: 'E40 LFO SEL.' }),
  choice(G.lfo, 'lfoWave', 'Waveform', list(['Saw down', 'Saw up', 'Triangle', 'Square', 'Random']), { e: 'E41 LFO WF' }),
  amount(G.lfo, 'lfoRate', 'Speed', { e: 'E42 LFO FREQ' }),
  amount(G.lfo, 'lfoDepth', 'Depth', { e: 'E43 LFO DP' }),
  amount(G.lfo, 'lfoDelay', 'Delay', { e: 'E44 LFO DEL' }),
  choice(G.play, 'chorus', 'Chorus', list(['Off', '1', '2']), { e: 'E45 CHORUS' }),
  choice(G.play, 'assign', 'Voices', list(['Poly', 'Dual', 'Unison']), { e: 'E50 ASSIGN', help: 'Poly: six notes. Dual: three notes of two voices. Unison: one note of all six.' }),
  amount(G.play, 'porta', 'Portamento', { e: 'E51 SOL PORT', help: 'Dual and Unison only.' }),
  amount(G.play, 'detune', 'Detune', { e: 'E52 DETUNE', help: 'Dual and Unison only.' }),
  amount(G.wheel, 'bend', 'Bend Range', { e: 'E60 WH BND O', max: 12, help: 'Semitones.' }),
  amount(G.wheel, 'bendVcf', 'Bend to Cutoff', { e: 'E61 WH BND F' }),
  amount(G.wheel, 'wheel', 'Mod Wheel Depth', { e: 'E62 WH MOD', help: 'How much the wheel adds to the LFO.' }),
  choice(G.split, 'split', 'Keyboard split', list(['Off', 'Own voices above', 'Own voices below']), { e: 'E70 MIDI SP (OFF, UPP, LOW)', keyboard: true, relayout: true, help: 'The keys on the other side go to MIDI OUT only, six channels up.' }),
  { group: G.split, key: 'splitKey', label: 'Split key', options: Array.from({ length: 128 - 12 }, (_, i) => [i + 12, keyLabel(i + 12)]), e: 'E71 MIDI SPP', keyboard: true, help: 'The lowest key of the upper side. 3C is middle C.', dynamic: (d) => ({ hidden: !splitOf(d) }) },
].map((p, i) => ({ offset: i, size: 1, ...p, help: [p.help, `On the unit: ${p.e}.`].filter(Boolean).join(' ') }));
const splitOf = (d) => (d[38] < 3 ? d[38] : 0);
const BY_KEY = new Map(PARAMS.map((p) => [p.key, p]));
const LAYOUT = Object.values(G);

export function initProgram() {
  const d = new Uint8Array(SIZE).fill(32);
  const v = { octave: 1, balance: 100, cutoff: 70, vcfEnv: 60, keyFollow: 50, vcfVelo: 50, egSel: 1, d1: 50, s1: 80, r1: 30, d2: 50, s2: 80, r2: 30, level: 80, vcaVelo: 50, lfoWave: 2, lfoRate: 50, bend: 2, wheel: 30, splitKey: 48, pw: 50 };
  for (const p of PARAMS) d[p.offset] = v[p.key] ?? 0;
  NAME.set(d, 'INIT');
  return d;
}

/** The value the unit itself makes of byte i of a program it loads (582 display checks: docs, tests). */
export function tidyByte(i, v) {
  if (i >= 40) return v >= 32 && v < 96 ? v : 32;
  if ([0, 1, 26].includes(i)) return v & 3;
  if ([5, 6, 15].includes(i)) return v & 1;
  if ([31, 32, 38].includes(i)) return v < 3 ? v : 0;
  if (i === 27) return v < 5 ? v : 0;
  if (i === 35) return Math.min(v, 12);
  return i === 39 ? Math.min(127, Math.max(12, v)) : Math.min(v, 100);
}
export const tidyProgram = (d) => Uint8Array.from({ length: SIZE }, (_, i) => tidyByte(i, d[i] & 0x7f));
const tidyAll = (bytes) => { const out = new Uint8Array(bytes.length); for (let i = 0; i + SIZE <= bytes.length; i += SIZE) out.set(tidyProgram(bytes.subarray(i, i + SIZE)), i); return out; };

// ------------------------------------------------------------------ messages
const chOf = (ctx) => (ctx?.channel ?? 0) & 15;
const pc = (ctx, n) => [0xc0 | chOf(ctx), n];
/** The first programs of the memory, from 00 on. */
export function memoryMsg(bytes) {
  if (!bytes.length || bytes.length % SIZE || bytes.length > BANK) throw new Error('whole programs only, 100 at most');
  return [0xf0, 0x47, ...tidyAll(bytes), 0xf7];
}
/** Other Akai units use 47 too, each in its own form: this one is whole programs, every byte in its range. */
export function programsOf(raw) {
  if (raw?.[0] !== 0xf0 || raw[1] !== 0x47 || raw[raw.length - 1] !== 0xf7) return null;
  const n = raw.length - 3;
  if (n < SIZE || n > BANK || n % SIZE) return null;
  const d = Uint8Array.from(raw).subarray(2, 2 + n);
  for (let i = 0; i < n; i++) if (d[i] > 127 || (i % SIZE === 39 ? false : tidyByte(i % SIZE, d[i]) !== d[i])) return null;
  return d;
}

// ------------------------------------------------------------------ translator
const FAMILY = 'akai-ax73';
const VCO_WAVES = ['saw', 'triangle', 'square', 'saw'], LFO_WAVES = ['saw', 'saw', 'triangle', 'square', 'sample-hold'];
function toCommon(d) {
  const { get } = paramIO(PARAMS);
  const u = (k) => get(d, k) / 100, b = (k) => (get(d, k) - 50) / 50;
  const env = (n) => adsr(u(`a${n}`), u(`d${n}`), u(`s${n}`), u(`r${n}`));
  const second = d[5] || d[6] ? u('balance') : 0;
  const dest = d[26] & 3, dp = u('lfoDepth');
  return {
    model: COMMON_MODEL, kind: 'patch', name: programName(d),
    voice: { mode: d[32] === 2 ? 'unison' : 'poly', portamento: { on: d[32] > 0 && d[33] > 0, time: u('porta') }, bendUp: d[35], bendDown: d[35], unisonDetune: Math.round(u('detune') * 50) },
    osc: [
      { wave: VCO_WAVES[d[1] & 3], coarse: 12 * ((d[0] & 3) - 1), fine: 0, ...((d[1] & 3) === 2 ? { pulseWidth: u('pw') } : {}) },
      ...(d[5] ? [{ wave: 'noise' }] : []),
    ],
    mix: { balance: 2 * second - 1 },
    pitch: { envDepth: u('pitchEnv'), env: { attack: u('a2'), decay: u('d2') }, lfo1: dest === 1 ? dp : 0 },
    filter: { type: 'lpf', slope: 24, cutoff: u('cutoff'), resonance: u('reso'), keyTrack: u('keyFollow'), envDepth: b('vcfEnv'), lfo1: dest === 2 ? dp : 0, env: env(d[15] & 1 ? 1 : 2) },
    amp: { level: u('level'), lfo1: dest === 3 ? dp : 0, env: env(1) },
    lfo: [{ wave: LFO_WAVES[d[27]] || 'triangle', rate: u('lfoRate'), fade: u('lfoDelay') }],
    ...(d[31] ? { effects: { modulation: { type: 'chorus', level: 0.5 } } } : {}),
    velocity: { on: d[25] !== 50 || d[13] !== 50, depths: { 'amp.level': b('vcaVelo'), 'filter.envDepth': b('vcfVelo') } },
    extra: { family: FAMILY, model: FAMILY, program: toBase64(d), match: hashBytes(d) },
  };
}
function fromCommon(c, base) {
  const d = Uint8Array.from(base);
  const r = emptyReport();
  const named = () => { if (c.name) NAME.set(d, [...String(c.name).toUpperCase()].map((x) => (NAME.chars.includes(x) ? x : ' ')).join('').slice(0, 12)); };
  if (c.extra?.family === FAMILY && c.extra.program) { d.set(fromBase64(c.extra.program).subarray(0, SIZE)); if (c.name && c.name !== programName(d)) named(); r.mapped.push('the whole program (same model)'); return { data: d, report: r }; }
  const { set } = paramIO(PARAMS, r);
  const u = (k, v, what) => { if (Number.isFinite(v)) set(d, k, clamp(100 * v, 0, 100), what); };
  const b = (k, v, what) => { if (Number.isFinite(v)) set(d, k, clamp(50 + 50 * v, 0, 100), what); };
  const env = (n, e, what) => { if (!e) return; u(`a${n}`, e.attack, what); u(`d${n}`, e.decay); u(`s${n}`, e.sustain); u(`r${n}`, e.release); };
  const oscs = (c.osc || []).filter(Boolean);
  const main = oscs.find((o) => o.wave && o.wave !== 'noise') || {};
  const w = String(main.wave || 'saw');
  const wave = /tri|sine/.test(w) ? 1 : /square|pulse/.test(w) ? 2 : 0;
  set(d, 'wave', wave, 'oscillator waveform');
  if (!/^(saw|triangle|square|pulse)$/.test(w)) r.approximated.push(`waveform ${w} as ${['a sawtooth', 'a triangle', 'a pulse'][wave]}`);
  if (wave === 2) u('pw', main.pulseWidth ?? 0.5, 'pulse width');
  const oct = Math.round((Number(main.coarse) || 0) / 12) + (c.voice?.octave || 0);
  set(d, 'octave', clamp(1 + oct, 0, 3), 'octave');
  const noise = oscs.some((o) => o.wave === 'noise');
  set(d, 'noise', noise ? 1 : 0); set(d, 'sampler', 0);
  set(d, 'balance', noise ? clamp(50 + 50 * (c.mix?.balance ?? 0), 0, 100) : 0, noise ? 'noise level' : undefined);
  if (oscs.filter((o) => o.wave !== 'noise').length > 1) r.dropped.push('the second oscillator (the unit has one)');
  if (c.mix?.ring || c.mix?.crossMod) r.dropped.push('ring and cross modulation');
  const f = c.filter;
  if (f) {
    u('cutoff', f.cutoff, 'filter cutoff'); u('reso', f.resonance, 'resonance'); u('keyFollow', f.keyTrack, 'filter key follow'); b('vcfEnv', f.envDepth, 'filter envelope depth');
    if (f.type && f.type !== 'lpf') r.approximated.push(`filter type ${f.type} as low-pass`);
  }
  env(1, c.amp?.env, 'amplifier envelope');
  if (f?.env) { set(d, 'egSel', 0); env(2, f.env, 'filter envelope'); }
  if (Number.isFinite(c.pitch?.envDepth)) { u('pitchEnv', Math.abs(c.pitch.envDepth), 'pitch envelope depth'); if (c.pitch.envDepth && f?.env) r.approximated.push('pitch envelope: the filter\'s envelope moves the pitch'); }
  u('level', c.amp?.level, 'level');
  const lfo = c.lfo?.[0];
  const to = [0, c.pitch?.lfo1, f?.lfo1, c.amp?.lfo1].map((x) => Math.abs(Number(x) || 0));
  const dest = to.indexOf(Math.max(...to.slice(1)));
  const on = to[dest] > 0 ? dest : 0;
  set(d, 'lfoDest', on); u('lfoDepth', to[dest], on ? 'LFO depth' : undefined);
  if (to.filter(Boolean).length > 1) r.dropped.push('the LFO\'s other destinations (one at a time)');
  if (lfo) {
    const at = { triangle: 2, sine: 2, saw: 1, square: 3, 'sample-hold': 4 }[lfo.wave];
    if (at != null) set(d, 'lfoWave', at, 'LFO waveform');
    u('lfoRate', lfo.rate, 'LFO speed'); u('lfoDelay', lfo.fade, 'LFO delay');
  }
  if (c.effects?.modulation) { const chorus = /chorus|ensemble/i.test(c.effects.modulation.type || ''); set(d, 'chorus', chorus && c.effects.modulation.level > 0 ? 1 : 0, chorus ? 'chorus' : undefined); if (!chorus) r.dropped.push(`${c.effects.modulation.type || 'modulation effect'}`); }
  if (c.effects?.delay?.level) r.dropped.push('delay');
  const v = c.voice || {};
  if (v.mode) { set(d, 'assign', v.mode === 'poly' ? 0 : 2, 'voice mode'); if (/mono|legato/.test(v.mode)) r.approximated.push('one voice as Unison (all six)'); }
  if (Number.isFinite(v.unisonDetune)) u('detune', v.unisonDetune / 50, 'detune');
  if (v.portamento) u('porta', v.portamento.on ? v.portamento.time : 0, 'portamento');
  if (Number.isFinite(v.bendUp)) set(d, 'bend', clamp(v.bendUp, 0, 12), 'bend range');
  const vel = c.velocity;
  if (vel) { const k = vel.on === false ? {} : vel.depths || {}; const find = (re) => Object.entries(k).find(([n]) => re.test(n))?.[1]; b('vcaVelo', find(/amp|level|volume/i) ?? 0, 'velocity'); b('vcfVelo', find(/filter|cutoff/i) ?? 0); }
  named();
  return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ the editor
export function makeEditor({ vx90 }) {
  const model = vx90 ? 'VX90' : 'AX73';
  const E = vx90 ? { ch: 'E70', pc: 'E71' } : { ch: 'E72', pc: 'E73' };
  const params = PARAMS.filter((p) => !vx90 || !p.keyboard);
  /** The unit cannot send its programs: this copy stands in for them. known: it is what the unit holds (its own recording,
   *  or sent from here). live: changes go to the unit, through program 00. */
  const unit = { programs: null, known: false, live: false, g: null };
  const programAt = (i) => unit.programs.slice(i * SIZE, (i + 1) * SIZE);
  const keep = () => { unit.g?.host?.device?.update?.({ ax73Programs: unit.programs ? toBase64(unit.programs) : null, ax73Known: unit.known }); unit.g?.emit?.('names', 'program'); };
  function setCopy(bytes, known) { unit.programs = tidyAll(bytes); unit.known = known; keep(); }

  // how many programs one message may write; without a copy only program 00, as it has none before it
  const most = vx90 ? COUNT : AX73_AT_ONCE;
  const reach = () => (unit.known ? most : 1);
  const at = (b, i) => (b ? reach() + i : i);

  /** Program 00 with the sound, chosen, and what was there put back behind it when that is known. */
  const play = (d, ctx) => [memoryMsg(d), pc(ctx, 0), ...(unit.known ? [memoryMsg(programAt(0))] : [])];
  function storeInto(n, d, ctx) {
    if (n >= reach()) return [];
    const bytes = new Uint8Array((n + 1) * SIZE);
    if (n) bytes.set(unit.programs.subarray(0, n * SIZE));
    bytes.set(tidyProgram(d), n * SIZE);
    if (unit.programs) { unit.programs.set(tidyProgram(d), n * SIZE); keep(); }
    return [memoryMsg(bytes), pc(ctx, n)];
  }
  const liveText = () => (unit.known ? 'Program 00, then put back' : 'Program 00 (overwritten)');

  const program = {
    key: 'program', page: 'Program', icon: '◆', label: 'Program', size: SIZE, init: initProgram, params, cols: 3, name: programName,
    nameField: { ...NAME, help: 'Up to 12 capitals, digits and signs.', send: (d, ctx) => (unit.live ? play(d, ctx) : null) },
    layout: LAYOUT.filter((g) => params.some((p) => p.group === g)).map((group) => ({ group })),
    groupInfo: {
      [G.env1]: { note: 'The VCA; also the filter when "Filter follows" says so.' },
      [G.env2]: { note: 'The VCO pitch; also the filter when "Filter follows" says so.' },
      [G.split]: { note: 'The unit\'s own keyboard only.' },
    },
    target: { label: 'Changes go to', title: 'The unit has no way in but its memory: program 00 is written and selected', options: () => [['off', 'Nowhere'], ['on', liveText()]], value: () => (unit.live ? 'on' : 'off'), set: (v) => { unit.live = v === 'on'; unit.g?.emit?.('badge', 'program'); } },
    badge: () => (unit.live ? { text: 'Live', kind: 'live', title: 'Each change is written to program 00 and selected; notes held end' } : { text: 'Not sent', kind: '', title: 'Select "Changes go to" to hear changes on the unit' }),
warning: () => (unit.live ? null : 'Changes are not sent yet: set "Changes go to" to hear them.'),
    note: `Each change ends the notes held. To keep a sound on any number, press WRITE on the ${model}. The unit cannot send its programs: the All programs page reads a recording of its TAPE OUT. After a WRITE on the unit, read it again: the editor puts back the programs it knows.`,
    // the level alone has a controller, which leaves the notes and the memory alone
    sendParam: (p, v, d, ctx) => (!unit.live ? null : p.key === 'level' ? [0xb0 | chOf(ctx), 7, v] : play(d, ctx)),
    sendAll: { label: 'Send', title: 'Write program 00 and select it', build: play, question: () => (unit.known ? null : `This overwrites program 00 of the ${model}, which cannot be read back first. Go on?`) },
    toSyx: (d) => memoryMsg(d),
    fromSyx: (msgs) => { for (const m of msgs) { const p = programsOf(m); if (p) return p.slice(0, SIZE); } return null; },
    generator: { send: 'all', parts: [{ key: 'osc', label: 'Oscillator', groups: [G.vco, G.mix] }, { key: 'vcf', label: 'Filter', groups: [G.vcf] }, { key: 'env', label: 'Envelopes', groups: [G.env1, G.env2] }, { key: 'vca', label: 'VCA', groups: [G.vca] }, { key: 'lfo', label: 'LFO', groups: [G.lfo] }, { key: 'play', label: 'Playing and wheels', groups: [G.play, G.wheel, G.split] }], exclude: ['sampler', 'split', 'splitKey'] },
    slots: {
      label: 'Programs',
      banks: () => { const n = reach(); return n >= COUNT ? [[0, 'Programs']] : [[0, n === 1 ? 'Program 00' : `Programs 00-${two(n - 1)}`], [1, `Programs ${two(n)}-99`]]; },
      count: (b) => (b ? COUNT - reach() : reach()),
      slotLabel: (b, i) => two(at(b, i)),
      names: (b) => Array.from({ length: b ? COUNT - reach() : reach() }, (_, i) => (unit.programs ? programName(programAt(at(b, i))) : null)),
      fetch: async (api, b, i) => {
        if (!unit.programs) throw new Error(`The ${model} cannot send its programs. Open a recording of its TAPE OUT, or a file, on the All programs page.`);
        return programAt(at(b, i));
      },
      recall: (b, i, ctx) => pc(ctx, at(b, i)),
      writable: (b) => b === 0,
      store: (b, i, ctx, d) => storeInto(at(b, i), d, ctx),
      storeQuestion: (b, i) => { const n = at(b, i); return n === 0 ? `Store the sound into program 00? This replaces what is there${unit.known ? '' : ', which cannot be read back first'}.` : `Store the sound into program ${two(n)}? The programs before it are sent again from the editor's copy: what was changed on the ${model} itself since then is lost.`; },
      note: (b) => (b === 0 ? (unit.known ? 'Names and Edit come from the editor\'s copy.' : 'The unit writes from program 00 on, so other numbers need a copy of its programs first (All programs page).')
        : unit.known ? `Out of reach over MIDI: the AX73 loses bytes of longer messages. Send the sound, then hold WRITE on the unit and select the number.` : 'Play works; Edit and Store need a copy of the programs (All programs page).'),
    },
    toCommon, fromCommon,
  };

  // ---------------------------------------------------------------- all programs: files and tape
  async function openFile(ctx) {
    const [f] = await pickFiles('.wav,.syx');
    if (!f) return false;
    const buf = await f.arrayBuffer();
    if (/\.wav$/i.test(f.name)) {
      const w = parseWav(buf);
      // a stereo recording may hold the tape signal on one side only
      const all = w.channels.map((c) => decodeTape(c, w.sampleRate)).sort((a, b) => b.reduce((s, r) => s + r.data.length - 20 * r.bad, 0) - a.reduce((s, r) => s + r.data.length - 20 * r.bad, 0))[0] || [];
      if (!all.length) throw new Error('No complete AX73 or VX90 recording found in this file. Record all of it, uncompressed, without clipping.');
      const r = all.find((x) => x.data.length === BANK) || all[0];
      if (r.bad && !(await confirmDialog('Recording damaged', `${r.bad} of ${r.data.length} bytes could not be read. Use the rest?`, 'Use it', true))) return false;
      if (r.data.length === BANK) { setCopy(r.data, !r.bad); return `100 programs read from the recording${r.bad ? ', some damaged' : ''}`; }
      const pick = await formDialog('One bank', [{ key: 'b', label: 'Saved from', type: 'select', value: '0', options: Array.from({ length: 10 }, (_, b) => ({ value: String(b), label: `Bank ${b} (programs ${b}0-${b}9)` })) }], 'Open', 'The recording does not say which bank it is.');
      if (!pick) return false;
      const b = Number(pick.b);
      const whole = unit.programs?.slice() ?? blank();
      whole.set(r.data, b * 10 * SIZE);
      setCopy(whole, unit.known && !r.bad);
      return `Programs ${b}0-${b}9 read from the recording`;
    }
    const found = splitSysex(buf).map(programsOf).filter(Boolean).sort((a, b) => b.length - a.length)[0];
    if (!found) throw new Error('No AX73 or VX90 programs in this file.');
    const whole = unit.programs?.slice() ?? blank();
    whole.set(found);
    setCopy(whole, false);
    return `${found.length / SIZE} program${found.length > SIZE ? 's' : ''} opened. The ${model} still has its own.`;
  }
  const blank = () => { const w = new Uint8Array(BANK); for (let i = 0; i < COUNT; i++) w.set(initProgram(), i * SIZE); return w; };
  const wavOf = (bytes) => writeWav([floatToInt16(encodeTape(bytes))], 44100);

  function programsPage(root, g) {
    const run = (what, f) => async () => { try { const said = await f(); if (said) toast(said, 'good'); } catch (err) { g.error(err, what); } render(); };
    async function sendAll() {
      if (!(await confirmDialog('Send all programs', `This replaces all 100 programs of the ${model}, whatever its MEMORY PROTECT says. They cannot be read back first: record its TAPE OUT if you want to keep them.`, 'Send', true))) return null;
      await g.client.send(Uint8Array.from(memoryMsg(unit.programs)));
      g.client.sendNow?.(Uint8Array.from(pc(g.ctx, 0)));
      unit.known = true; keep();
      return 'All programs sent';
    }
    async function saveWav() {
      const pick = await formDialog('Save a tape recording', [{ key: 'b', label: 'Programs', type: 'select', value: 'all', options: [{ value: 'all', label: 'All 100 (90 seconds)' }, ...Array.from({ length: 10 }, (_, b) => ({ value: String(b), label: `${b}0-${b}9` }))] }], 'Save');
      if (!pick) return null;
      const part = pick.b === 'all' ? unit.programs : unit.programs.slice(Number(pick.b) * 10 * SIZE, (Number(pick.b) + 1) * 10 * SIZE);
      downloadBlob(wavOf(part), `${model}-${pick.b === 'all' ? 'all' : `bank${pick.b}`}.wav`, 'audio/wav');
      return null;
    }
    function render() {
      clear(root);
      const has = !!unit.programs;
      root.append(h('div.card', h('h3', 'All programs'),
        h('p', !has ? 'No copy of the programs yet.' : unit.known ? `The editor's copy is what the ${model} held when it was read or sent.` : `The editor's copy comes from a file: the ${model} still has its own programs.`),
        h('div.row', h('button.btn', { onclick: run('Opening the file', () => openFile(g.ctx)), title: 'A recording (.wav) of the unit\'s TAPE OUT, or a .syx file' }, 'Open file…'),
          vx90 ? h('button.btn', { disabled: !has || !g.connected, onclick: run('Sending', sendAll), title: 'Replace the unit\'s 100 programs' }, 'Send all…') : null,
          h('button.btn', { disabled: !has, onclick: run('Saving', saveWav), title: 'A .wav to play into the unit\'s TAPE IN' }, 'Save tape recording…'),
          h('button.btn', { disabled: !has, onclick: () => downloadBlob(Uint8Array.from(memoryMsg(unit.programs)), `${model}-programs.syx`) }, 'Save .syx')),
        shortNote(`To read the ${model}: record its TAPE OUT on the computer as an uncompressed .wav, press TAPE, SAVE, SAVE, and open the file here after "SAVE END". To load a recording: MEMORY PROTECT off, press TAPE, LOAD, LOAD, then play the file into TAPE IN. Keep SysEx for other Akai units off this cable: the ${model} would write it into its programs.${vx90 ? '' : ' All 100 programs reach the AX73 by tape only: over MIDI it loses bytes of long messages.'}`)));
      if (has) {
        const list = h('div.grid', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(11rem, 1fr))', gap: '2px 12px' } });
        for (let i = 0; i < COUNT; i++) list.append(h('button.btn.small', { style: { textAlign: 'left' }, title: 'Open on the Program page', onclick: () => { g.setObjectData('program', programAt(i)); g.nav('program'); } }, `${two(i)}  ${programName(programAt(i)) || '(no name)'}`));
        root.append(h('div.card', list));
      }
    }
    render();
    return { destroy() {} };
  }

  // ---------------------------------------------------------------- demo mode
  function simulate() {
    const names = ['STRINGS', 'BRASS', 'PIANO', 'CLAV', 'BASS', 'WIND', 'BELL', 'ORGAN', 'LEAD', 'DRUM'];
    const mem = blank();
    for (let i = 0; i < COUNT; i++) {
      const d = mem.subarray(i * SIZE, (i + 1) * SIZE);
      d[1] = i % 4; d[8] = 30 + ((i * 7) % 60); d[9] = (i * 3) % 60; d[16] = i < 10 ? 40 : 0; d[31] = i % 3; NAME.set(d, `${names[i % 10]} ${1 + Math.floor(i / 10)}`);
    }
    const st = { mem, channel: 0, pcOn: true, number: 0, edit: mem.slice(0, SIZE) };
    Object.assign(unit, { g: null, live: true }); unit.programs = mem.slice(); unit.known = true;
    return {
      state: st,
      handle(b) {
        if (b[0] === 0xf0 && b[1] === 0x47) { const d = Uint8Array.from(b).subarray(2, b.length - 1); st.mem.set(d.subarray(0, BANK)); return null; }
        if (b[0] === (0xc0 | st.channel) && st.pcOn) { st.number = Math.min(99, b[1]); st.edit = tidyProgram(st.mem.subarray(st.number * SIZE, (st.number + 1) * SIZE)); return [[0xb0 | st.channel, 127, 0]]; }
        if (b[0] === (0xb0 | st.channel) && b[1] === 7) st.edit[24] = Math.min(100, b[2]);
        return null;
      },
    };
  }

  /** Too long for the AX73: null, or why it is not sent. */
  const tooLong = (raw) => { const p = programsOf(raw); return p && p.length > most * SIZE ? `the ${model} loses bytes of messages with more than ${most} programs; use a tape recording (All programs page)` : null; };
  return {
    simulate,
    coverage: 'Edits all 40 settings and the name of a program, heard through program 00. Selects programs. Reads and writes the unit\'s own tape recordings (one bank or all 100). The unit has no message that sends a program back. Checked with its own OS in an emulator, not on hardware.',
    // no def.sysex: the messages have no device ID
    minGap: 5,
    // worked off at about 1400 bytes a second at worst: leave it time for 1000
    gapAfter: (b) => (b[0] !== 0xf0 ? ((b[0] & 0xf0) === 0xc0 ? 10 : 0) : vx90 ? 20 : Math.ceil(b.length * 0.7)),
    deviceIds: compatibleIds(vx90 ? 'akai-vx90' : 'akai-ax73'),
    unitSetup: [
      { name: 'EDIT', value: 'Off (its light is out)', where: 'EDIT button', need: 'hearing what is sent.', required: true, more: 'In Edit mode the unit still takes programs into its memory, but no program change.' },
      { name: 'MIDI PC', value: 'ENA', where: `EDIT, BANK, then ${E.pc.slice(1).split('').join(' and ')} (${E.pc}), VALUE`, need: 'hearing what is sent and selecting programs.', required: true },
      { name: 'MIDI CH', value: 'The channel selected here', where: `EDIT, BANK, then ${E.ch.slice(1).split('').join(' and ')} (${E.ch}), VALUE`, need: 'hearing what is sent and selecting programs.', required: true },
    ],
    recognise: (raw) => !!programsOf(raw),
    isOwn: (raw) => !!programsOf(raw),
    describe: (raw) => { const p = programsOf(raw); return p ? `${model} program${p.length > SIZE ? `s 00-${two(p.length / SIZE - 1)}` : ` 00 ${programName(p)}`}` : null; },
    libraryItems: (msgs) => msgs.flatMap((m, k) => { const p = programsOf(m); return p ? Array.from({ length: p.length / SIZE }, (_, i) => { const data = p.slice(i * SIZE, (i + 1) * SIZE); return { key: `${k}:${i}`, label: p.length > SIZE ? `Program ${two(i)}` : 'Program', name: programName(data), object: 'program', data, msgs: [Uint8Array.from(memoryMsg(data))] }; }) : []; }),
    skipOnSend: tooLong,
    sendQuestion: (msgs) => { const n = Math.max(0, ...msgs.map((m) => (tooLong(m) ? 0 : (programsOf(m)?.length ?? 0) / SIZE))); return n ? `This overwrites program${n > 1 ? `s 00-${two(n - 1)}` : ' 00'} of the ${model}, which cannot be read back first.` : null; },
    restore: async (g) => {
      const s = g.host.device.value;
      Object.assign(unit, { g, live: false, programs: null, known: false });
      if (s.ax73Programs) { const b = fromBase64(s.ax73Programs); if (b.length === BANK) { unit.programs = b; unit.known = !!s.ax73Known; } }
    },
    objects: [program],
    pages: [{ key: 'programs', label: 'All programs', icon: '▦', view: programsPage }],
    _unit: unit, _test: { play, storeInto, setCopy, reach, blank, wavOf, openFile, tooLong },
  };
}

export default makeEditor({ vx90: false });
export const vx90 = makeEditor({ vx90: true });
