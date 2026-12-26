// Korg M3 with the EXB-RADIAS: the pages of a RADIAS program, its tone adjust, the vocoder of a combination and song. A program is of one
// kind, EDS or RADIAS, by its bank: INT-A to E have EDS programs, INT-F RADIAS ones, each user bank one of them. What OSC1's two controls
// are, the DWGS names and the tone adjust list are the OS 2.0.5's. docs/devices/korg-m3.md.
import { fromRows, list, pad, shown, partOffset } from './korg-m50-params.js';
import { ranged } from './korg-m50-limits.js';
import { cprintf } from './korg-microx-params.js';
import { readParam } from '../../core/model/memmap.js';
import { COMMON_MODEL } from '../../core/mainlib/common.js';

const MODE = 0xcb8, RADIAS = 3, OSC1 = 0xd42;
export const isRadias = (d) => (d[MODE] & 7) === RADIAS;
/** The banks (as the parts have them) known to have RADIAS programs: INT-F always, a user bank when the unit has sent one. */
export const radiasBanks = new Set([5]);
/** What an answer with programs tells of its bank. */
export function learnBank(m) { if (m?.kind !== 'program' || !(m.bank >= 17)) return; if (m.type === 0x0e || m.type === 0x10) radiasBanks.add(m.bank); else radiasBanks.delete(m.bank); }

export const DWGS = [...['SynSine', 'SynWave'].flatMap((w) => list(7, (i) => `${w}${i + 1}`)), ...list(4, (i) => `SynWire${i + 1}`), '5thSaw', '5thSqu', ...list(9, (i) => `Digi${i + 1}`), ...list(3, (i) => `E.Piano${i + 1}`), ...list(5, (i) => `Organ${i + 1}`),
  'Clav1', 'Clav2', 'Guitar1', 'Guitar2', ...list(3, (i) => `E.Bass${i + 1}`), ...list(3, (i) => `Bell${i + 1}`), 'Endless', 'SynVox1', 'SynVox2', ...list(3, (i) => `VoxPad${i + 1}`), 'FlutePad', 'EP Pad1', 'EP Pad2', ...list(8, (i) => `Noise${i + 1}`)];
const FORMANT = 4, NOISE = 5, DWGS_WAVE = 6, AUDIO = 7;
const plain = { min: 0, max: 127, options: null, format: (v) => pad(v) }, centred = { min: -63, max: 63, options: null, format: (v) => cprintf('%+03d', v) };
const balance = (v) => (v < 64 ? `L${pad(Math.max(1, v))}` : v === 64 ? 'C064' : `R${pad(v)}`);
/** What OSC1's Control 1 and 2 are now: { label, min, max, ... }. */
function control(n, d) {
  const wave = d[OSC1] & 15, mod = (d[OSC1] >> 4) & 3;
  if (n === 1) {
    if (wave < FORMANT) return { ...plain, label: ['Waveform Modulation', 'Cross Modulation Depth', 'Unison Detune', 'VPM Depth'][mod] };
    return { [FORMANT]: { ...plain, label: 'Formant Width' }, [NOISE]: { ...plain, label: 'Resonance' }, [AUDIO]: { ...centred, label: 'Gain' } }[wave] ?? { hidden: true };
  }
  if (wave < FORMANT) return [{ ...plain, label: 'LFO1 Modulation Intensity' }, { ...plain, label: 'LFO1 Modulation Intensity' }, { ...plain, label: 'Unison Phase' }, { label: 'VPM Harmonics', min: 1, max: 32, options: null, format: (v) => pad(v, 2) }][mod];
  return { [FORMANT]: { ...centred, label: 'Formant Offset' }, [NOISE]: { ...plain, label: 'LPF/HPF Mix', format: (v) => (v <= 1 ? 'LPF' : v === 64 ? 'CNT' : v > 126 ? 'HPF' : pad(v)) },
    [DWGS_WAVE]: { label: 'Wave Select', min: 0, max: 63, options: DWGS.map((w, i) => [i, `${pad(i, 2)}: ${w}`]) }, [AUDIO]: { ...plain, label: 'Balance', format: balance } }[wave] ?? { hidden: true };
}
/** The value of a control as the unit shows it, from its byte, and back. */
const centredNow = (n, d) => { const wave = d[OSC1] & 15; return wave === (n === 1 ? AUDIO : FORMANT); };
const harmonics = (n, d) => n === 2 && (d[OSC1] & 15) < FORMANT && ((d[OSC1] >> 4) & 3) === 3;
const controlParam = (p, n) => ({
  ...p, min: -63, max: 127,
  get: (d) => { const v = d[p.offset]; return centredNow(n, d) ? v - 64 : harmonics(n, d) ? (v >> 2) + 1 : v; },
  set: (d, v) => { d[p.offset] = centredNow(n, d) ? v + 64 : harmonics(n, d) ? (v - 1) * 4 : v; },
  dynamic: (d) => control(n, d),
});

/** The RADIAS part's settings as its own board has them (each proved by change messages): signed ones from 0 up with 64 in the middle, Formant
 *  Shift 0, 1, 2, 3, 4 for 0, +1, +2, -1, -2, the levels of Formant Hold with the low byte first. The tables have the shown range only. */
function middle(p) {
  const at = p.offset, { signed: _s, bits: _b, shift: _h, ...rest } = p;
  if (/^Hold \d/.test(p.label)) return { ...p, get: (d) => d[at] | (d[at + 1] << 8), set: (d, v) => { d[at] = v & 255; d[at + 1] = v >> 8; } };
  if (!p.signed) return p;
  return p.bits ? { ...rest, get: (d) => { const v = Math.min(4, d[at] >> p.shift); return v > 2 ? 2 - v : v; }, set: (d, v) => { d[at] = (d[at] & ((1 << p.shift) - 1)) | ((v < 0 ? 2 - v : v) << p.shift); } } : { ...rest, get: (d) => d[at] - 64, set: (d, v) => { d[at] = v + 64; } };
}

/** Cards of the pages both kinds share that only an EDS program has. */
const EDS_ONLY = /^(Oscillator Mode|Unison|Key Zone|Scale|Pitch EG( .*)?|Common LFO( .*)?|Common Keyboard Track \d)$/;
const hideIf = (p, no) => { const own = p.dynamic; return { ...p, dynamic: (d, ctx) => (no(d) ? { hidden: true } : own?.(d, ctx) ?? {}) }; };
const RELABEL = { 'OSC1 Volume': 'RADIAS Volume', 'OSC1 Play / Mute': 'RADIAS Play / Mute' };

/** The steps of a modulation sequence: for a pitch no more than two octaves (the unit takes nothing else). Shown as a grid, SEQUENCES. */
const PITCHES = [1, 5], sequenceAt = (group) => 0xdd0 + 0x12 * (Number(group.slice(-1)) - 1);
function sequenceStep(p) {
  const m = /^Step (\d+)$/.exec(p.label), at = sequenceAt(p.group);
  return m ? { ...ranged(p, (d) => (PITCHES.includes(d[at]) ? [-24, 24] : [null, null])), twice: true, group: `${p.group} Steps`, step: Number(m[1]) - 1 } : p;
}
export const sequenceGrids = (params) => Object.fromEntries([1, 2, 3].map((n) => [`Mod Sequence ${n} Steps`, {
  wide: true, note: 'What each step adds to the destination. For Pitch and OSC2 Semitone: semitones, -24 to +24.',
  pattern: () => ({ length: 16, column: 'step', stepLabel: (i) => String(i + 1), lanes: [{ label: 'Value', kind: 'bar', min: -63, max: 63, zero: 0, steps: params.filter((p) => p.group === `Mod Sequence ${n} Steps`).sort((a, b) => a.step - b.step) }] }),
}]));
const ENABLE = 45; // of a timbre or track: bit 7 Enable RADIAS

/** A program's parameters with those of a RADIAS program: each shows for its own kind. */
export function withRadias(T, params) {
  const shared = params.map((p) => {
    if (p.label === 'Oscillator Mode') return { ...p, dynamic: (d) => (isRadias(d) ? { readOnly: true, options: [[RADIAS, 'RADIAS']], help: 'The program\'s bank decides it.' } : {}) };
    if (/^o1_/.test(p.key) || EDS_ONLY.test(p.group) || (p.group === 'Vector Volume' && /^OSC2/.test(p.label))) return hideIf(p, isRadias);
    if (RELABEL[p.label]) { const own = p.dynamic; return { ...p, dynamic: (d, ctx) => ({ ...(own?.(d, ctx) ?? {}), ...(isRadias(d) ? { label: RELABEL[p.label] } : {}) }) }; }
    return p;
  });
  const own = fromRows(T.RADIAS, { T, prefix: 'r', object: 'program', section: (page) => (page === 'Voice' ? 'Basic' : page) }).map((p) => {
    p = middle(p);
    if (p.group === 'Oscillator 1') { const c = /^Control (\d)$/.exec(p.label); if (c) p = controlParam(p, Number(c[1])); else if (p.label === 'Audio In') p = hideIf(p, (d) => (d[OSC1] & 15) !== AUDIO); else p = { ...p, whole: true, relayout: true }; }
    if (/^Mod Sequence \d$/.test(p.group)) p = sequenceStep(p);
    return hideIf(p, (d) => !isRadias(d));
  });
  return [...shared, ...bands(own)];
}
/** The timbre or track that the vocoder takes: one with Enable RADIAS on. For another one the unit takes the next lower that has it (084C7BDC, 083EEEC0). */
function carrier(T, p) {
  const can = (d, v) => v === 0 || !!(d[partOffset(T, v - 1) + ENABLE] & 0x80);
  return { ...p, set: (d, v) => { while (!can(d, v)) v--; d[p.offset] = v; }, dynamic: (d) => ({ options: p.options.filter(([v]) => v === d[p.offset] || can(d, v)), help: 'Only those with Enable RADIAS on.' }) };
}
/** Enable RADIAS: the unit takes no more than four timbres or tracks with it. */
function enabler(T, p) {
  const room = (d) => list(16, (t) => partOffset(T, t) + ENABLE).filter((at) => at !== p.offset && d[at] & 0x80).length < 4;
  return { ...p, set: (d, v) => { d[p.offset] = (d[p.offset] & 0x7f) | (v && (d[p.offset] & 0x80 || room(d)) ? 0x80 : 0); }, dynamic: (d) => (d[p.offset] & 0x80 || room(d) ? {} : { options: [[0, 'Off']], max: 0, help: 'Four have it already.' }) };
}
/** The vocoder's 16 bands: one card, a step grid with a column for each band. */
export function bands(params, T) {
  return params.map((p) => {
    if (p.section === 'Vocoder') p = middle(p);
    if (T && p.label === 'Enable RADIAS') return enabler(T, p);
    if (T && p.group === 'Vocoder Carrier' && p.label === 'Source 1 Select') return carrier(T, p);
    const m = /^Vocoder (Level|Pan|Formant Hold)$/.exec(p.group);
    return m ? { ...p, group: 'Vocoder Bands', lane: m[1], band: Number(p.label.match(/\d+$/)[0]) - 1, label: `Band ${p.label.match(/\d+$/)[0]} ${m[1]}` } : p;
  });
}
export const bandGrid = (params) => {
  const lane = (name, more) => ({ label: name, kind: 'bar', steps: params.filter((p) => p.lane === name && p.band !== undefined).sort((a, b) => a.band - b.band), ...more });
  return { wide: true, note: 'The 16 bands of the vocoder, low to high.', pattern: () => ({ length: 16, column: 'band', stepLabel: (i) => String(i + 1), lanes: [
    lane('Level', { min: 0, max: 127, zero: 0 }), lane('Pan', { min: 0, max: 127, zero: 64, offset: -64, hint: '-63 left, 0 centre, +63 right.' }), lane('Formant Hold', { min: 0, max: 32767, zero: 0, hint: 'The level that Formant Hold keeps, 0-32767.' }),
  ] }) };
};
export const RADIAS_SECTIONS = [['Pitch/Osc', 'OSC'], ['RADIAS Filter', 'Filter'], ['RADIAS Amp', 'Amp'], ['RADIAS EG/LFO', 'EG/LFO'], ['Virtual Patch', 'Virtual Patch'], ['Mod Sequence', 'Mod Sequence'], ['Vocoder', 'Vocoder']].map(([key, label]) => ({ key, label }));

// ------------------------------------------------------------------ tone adjust
/** The RADIAS destinations from byte 30h on: [name, card, label of the setting it moves]. */
const OWN = [['OSC1 Waveform', 'Oscillator 1', 'Waveform'], ['OSC1 Mod', 'Oscillator 1', 'OSC Mod'], ['OSC1 Control1', 'Oscillator 1', 'Control 1'], ['OSC1 Control2', 'Oscillator 1', 'Control 2'], ['OSC2 Waveform', 'Oscillator 2', 'Waveform'], ['OSC2 Mod', 'Oscillator 2', 'OSC Mod'],
  ['OSC2 Semitone', 'Oscillator 2', 'Semitone'], ['OSC2 Tune', 'Oscillator 2', 'Tune'], ['OSC1 Level', 'Mixer', 'OSC1 Level'], ['OSC2 Level', 'Mixer', 'OSC2 Level'], ['Noise Level', 'Mixer', 'Noise Level'],
  ['Filter A Type/Balance', 'Filter Routing', 'Filter A Type/Balance'], ['Filter A Cutoff', 'Filter A', 'Frequency'], ['Filter A Resonance', 'Filter A', 'Resonance'], ['Filter A EG1 Intensity', 'Filter A', 'EG1 Intensity'], ['Filter A Velocity Sens', 'Filter A', 'Velocity Sens'],
  ['Filter B Type', 'Filter Routing', 'Filter B Type'], ['Filter B Cutoff', 'Filter B', 'Frequency'], ['Filter B Resonance', 'Filter B', 'Resonance'], ['Filter B EG1 Intensity', 'Filter B', 'EG1 Intensity'], ['Filter B Velocity Sens', 'Filter B', 'Velocity Sens'],
  ['Drive / Wave Shape', 'Drive / Wave Shape', 'Drive / Wave Shape'], ['Drive / WS Position', 'Drive / Wave Shape', 'Position'], ['Drive / WS Depth', 'Drive / Wave Shape', 'Depth'], ['Wave Shape Type', 'Drive / Wave Shape', 'Wave Shape Type'], ['Punch Level', 'Amp', 'Punch Level'],
  ['LFO1 Waveform', 'LFO1', 'Waveform'], ['LFO1 Shape', 'LFO1', 'Shape'], ['LFO2 Waveform', 'LFO2', 'Waveform'], ['LFO2 Shape', 'LFO2', 'Shape'], ['Mod Seq', 'Mod Sequence', 'On'], ['Mod Seq Type', 'Mod Sequence', 'Sequence Type'], ['Mod Seq Last Step', 'Mod Sequence', 'Last Step'], ['Mod Seq Resolution', 'Mod Sequence', 'Resolution']];
const FIRST = 0x30, NOT_THERE = new Set([21, 25, 29, 30, 34]), COMMON = 35;
/** The tone adjust list of a RADIAS sound: { name, byte, min, max, options | format }. common: that of an EDS program, [name, min, max, shown]. */
export function radiasAdjust(T, common) {
  return (T.radiasAdjust ??= [
    ...common.slice(0, COMMON).flatMap((c, n) => (NOT_THERE.has(n) ? [] : [{ ...c, byte: n, ...(n === 32 ? { max: 16 } : {}) }])),
    ...OWN.map(([name, card, label], i) => { const r = T.RADIAS.find((x) => x[1] === card && x[2] === label); return { name, byte: FIRST + i, min: r[5], max: r[6], options: null, format: null, ...shown(T, r[7], r[5], r[6]), absolute: true }; }),
  ]);
}
/** Whether a program, or part t of a combination or song, is a RADIAS program. */
export const plainRadias = (T) => (d, part) => (part === undefined ? isRadias(d) : radiasBanks.has(d[partOffset(T, part) + 1]));

// ------------------------------------------------------------------ to the shared synth model
const WAVES = ['saw', 'square', 'triangle', 'sine', 'rom:Formant', 'noise', 'rom:DWGS', 'rom:Audio In'], LFOS = [['saw', 'square', 'triangle', 'sample-hold'], ['saw', 'square', 'sine', 'sample-hold']];
/** A RADIAS program -> the shared model. g(card, label): its value; effects, extra: as the EDS programs have them. */
export function radiasToCommon(d, { g, effects, extra }) {
  const wave1 = d[OSC1] & 15, env = (c) => ({ attack: g(c, 'Attack Time') / 127, decay: g(c, 'Decay Time') / 127, sustain: g(c, 'Sustain Level') / 127, release: g(c, 'Release Time') / 127 });
  const v = d[0xd3c], tune = g('Pitch', 'Tune'), l1 = g('Mixer', 'OSC1 Level') / 127, l2 = g('Mixer', 'OSC2 Level') / 127, type = g('Filter Routing', 'Filter A Type/Balance'), noise = g('Mixer', 'Noise Level') / 127;
  const lfo = (n) => ({ wave: LFOS[n - 1][g(`LFO${n}`, 'Waveform')] ?? 'triangle', rate: g(`LFO${n}`, 'Frequency') / 127, fade: 0 }), mod2 = g('Oscillator 2', 'OSC Mod');
  return {
    model: COMMON_MODEL, kind: 'patch', voice: { mode: d[0xd24] & 0x80 ? 'unison' : v & 0x80 ? 'poly' : 'mono', portamento: { on: g('Portamento', 'Time') > 0, time: g('Portamento', 'Time') / 127 }, bendUp: Math.abs(g('Pitch', 'Bend Range')), bendDown: Math.abs(g('Pitch', 'Bend Range')) },
    osc: [{ on: l1 > 0, wave: wave1 === DWGS_WAVE ? `rom:${DWGS[d[0xd44] & 63]}` : WAVES[wave1] ?? 'saw', coarse: g('Pitch', 'Transpose'), fine: tune, level: l1 }, { on: l2 > 0, wave: WAVES[g('Oscillator 2', 'Waveform')], coarse: g('Pitch', 'Transpose') + g('Oscillator 2', 'Semitone'), fine: tune + g('Oscillator 2', 'Tune'), level: l2, sync: mod2 >= 2 }],
    mix: { balance: (l2 - l1) / Math.max(l1, l2, 0.01), noise, ring: mod2 === 1 || mod2 === 3 ? 1 : 0 },
    filter: { type: type < 48 ? 'lpf' : type < 80 ? 'hpf' : type < 112 ? 'bpf' : 'lpf', slope: type < 16 ? 24 : 12, cutoff: type === 127 ? 1 : g('Filter A', 'Frequency') / 127, resonance: g('Filter A', 'Resonance') / 127, keyTrack: g('Filter A', 'Keyboard Track') / 63, envDepth: g('Filter A', 'EG1 Intensity') / 63, env: env('EG1') },
    amp: { level: g('Amp', 'Amp Level') / 127, env: env('EG2') }, lfo: [lfo(1), lfo(2)], effects, extra,
  };
}
export const radiasRead = (params) => { const m = new Map(params.filter((p) => /^r\d+$/.test(p.key)).map((p) => [`${p.group}|${p.label}`, p])); return (d) => (card, label) => readParam(d, m.get(`${card}|${label}`)); };
