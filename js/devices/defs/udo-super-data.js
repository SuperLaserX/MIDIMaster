// UDO Super 6, Super Gemini and Super 8: the controls that the owner's manuals give (Super 6: version 1.4, 2024, pages 119-131;
// Super Gemini / Super 8: version 1.0, 2024, pages 115-128), and the waveform files (.ws6). docs/devices/udo-super-6.md
// A setting has one control change; a slider also has an NRPN with 14 bits: 1024 + the number of its control change.

const list = (text) => text.split('|').map((s) => { const m = /^(\d+) (.+)$/.exec(s); return [Number(m[1]), m[2]]; });
const OFF_ON = '0 Off|64 On', HALF = '0 Off|43 1/2|85 On', RANGES = "21 32'|43 16'|64 8'|85 4'|107 2'", SWING = '0 Off|26 1|51 2|77 3|102 4', ARP = '0 Up|26 Down|51 Up and down|77 Random|102 Sequencer', WAVES = '0 Sine|21 Sawtooth|43 Square|64 Triangle|85 Noise';
/** [control change, key, label, group, options, 'slider' or 'centre' (a slider whose middle is 0), help]. s6 / gem: only for that model. */
const ROWS = [
  [29, 'wave1', 'Waveform', 'DDS 1', `${WAVES}|107 Alternative waveform`, 'Which alternative waveform plays is chosen on the unit'],
  [30, 'range1', 'Range', 'DDS 1', `0 64'|${RANGES}`, 'The octave'],
  [31, 'wave2', 'Waveform', 'DDS 2', `${WAVES}|107 Pulse`, 'The pulse takes its width from PW'],
  [34, 'range2', 'Range', 'DDS 2', `0 LFO|${RANGES}`, 'LFO: silent, it only modulates. Its place can then play a sub oscillator, see Mode', { cc: { gem: 106 } }],
  [35, 'tune2', 'Tune', 'DDS 2', 'centre', 'Up and down from the middle'],
  [36, 'mode2', 'Mode', 'DDS 2', { s6: '0 Normal|43 X-Fade / sub oscillator|85 Sync / audio in', gem: '0 Normal / sub oscillator off|43 Ring / sub oscillator square|85 Sync / sub oscillator sine' }, 'The second meaning counts when Range is LFO'],
  [21, 'pitchlfo', 'LFO 1', 'DDS modulator', 'slider', 'How far LFO 1 moves the pitch'],
  [22, 'pitchenv', 'Envelope 1', 'DDS modulator', 'slider', 'How far envelope 1 moves the pitch'],
  [23, 'pitchto', 'Pitch destination', 'DDS modulator', '0 DDS 1|43 Both|85 DDS 2', 'Which oscillators the two move'],
  [24, 'super', 'Super', 'DDS modulator', HALF, 'Seven oscillators in place of one on DDS 1'],
  [25, 'pw', 'PW / Detune', 'DDS modulator', 'slider', 'Pulse width of DDS 2 and, with Super on, the spread of DDS 1'],
  [26, 'pwm', 'PWM / Wave', 'DDS modulator', 'slider', 'How far the pulse width of DDS 2 and the wave of DDS 1 are moved'],
  [27, 'pwmsrc', 'PWM source', 'DDS modulator', { s6: '0 LFO 1|43 Both|85 Envelope 1', gem: '0 Manual|43 LFO 1|85 Envelope 1' }, 'What moves the pulse width and the wave'],
  [28, 'xmod', 'Cross mod', 'DDS modulator', 'slider', 'DDS 2 modulates DDS 1. With Sync it is the other way round'],
  [94, 'drift', 'Drift', 'DDS modulator', 'slider', 'Random differences, as on an old synthesizer'],
  [37, 'mix', 'Mix', 'Mixer', 'centre', { s6: 'Left DDS 1, right DDS 2. With X-Fade it is the split point', gem: 'Left DDS 1, right DDS 2 or the sub oscillator' }],
  [10, 'pan', 'Pan', 'Mixer', 'centre', 'Place of the layer', { only: 'gem' }],
  [74, 'cutoff', 'Cutoff', 'Filter', 'slider', 'Low-pass filter, 24 dB per octave'],
  [71, 'reso', 'Resonance', 'Filter', 'slider', 'It sings by itself at the top'],
  [40, 'hpf', 'High-pass', 'Filter', '0 Off|43 Fixed|85 Track', 'Track: it follows the cutoff', { only: 's6' }],
  [95, 'hpfreq', 'High-pass cutoff', 'Filter', 'slider', { s6: 'Counts with High-pass: Fixed', gem: 'High-pass filter, 6 dB per octave' }],
  [41, 'drive', 'Drive', 'Filter', '0 Off|43 1|85 2', 'Overdrive in the filter'],
  [43, 'track', 'Key track', 'Filter', HALF, 'The cutoff follows the keys'],
  [45, 'filtenv', 'Envelope', 'Filter', 'slider', 'How far the envelope opens the filter'],
  [44, 'filtsrc', 'Envelope source', 'Filter', '0 Envelope 1|43 1 + 2|85 Envelope 2', 'Which envelope moves the filter'],
  [46, 'filtlfo', 'LFO 1', 'Filter', 'slider', 'How far LFO 1 moves the cutoff'],
  [47, 'filtdds', 'DDS 2', 'Filter', 'slider', 'How far DDS 2 moves the cutoff'],
  [7, 'level', 'Envelope level', 'VCA', 'slider', 'Volume of the sound'],
  [92, 'amplfo', 'LFO 1', 'VCA', 'slider', 'How far LFO 1 moves the volume'],
  [109, 'ampdds', 'DDS 2', 'VCA', 'slider', 'How far DDS 2 moves the volume', { only: 'gem' }],
  [49, 'ampmode', 'Envelope', 'VCA', '0 Envelope 2|43 Fixed 1 (gate)|85 Fixed 2 (gate, release)', 'What shapes the volume'],
  [48, 'dynamics', 'Dynamics', 'VCA', HALF, 'How much the velocity counts'],
  [53, 'a1', 'Attack', 'Envelope 1', 'slider', '1 ms to 10 s'], [54, 'd1', 'Decay', 'Envelope 1', 'slider', '1 ms to 10 s'], [55, 's1', 'Sustain', 'Envelope 1', 'slider', 'Level while a key is held'], [56, 'r1', 'Release', 'Envelope 1', 'slider', '1 ms to 10 s'],
  [52, 'ah1', 'Attack hold', 'Envelope 1', 'slider', 'Wait before the attack, 0 to 10 s'], [32, 'dh1', 'Decay hold', 'Envelope 1', 'slider', 'Wait after the attack, 0 to 10 s'],
  [50, 'mode1', 'Mode', 'Envelope 1', '0 Normal|43 Inverted|85 Loop', 'Loop: attack, decay hold and decay repeat'], [51, 'track1', 'Key track', 'Envelope 1', HALF, 'Decay and release get shorter on high keys'],
  [73, 'a2', 'Attack', 'Envelope 2', 'slider', '1 ms to 10 s'], [57, 'd2', 'Decay', 'Envelope 2', 'slider', '1 ms to 10 s'], [58, 's2', 'Sustain', 'Envelope 2', 'slider', 'Level while a key is held'], [72, 'r2', 'Release', 'Envelope 2', 'slider', '1 ms to 10 s'],
  [33, 'dh2', 'Decay hold', 'Envelope 2', 'slider', 'Wait after the attack, 0 to 10 s'],
  [16, 'lfowave', 'Waveform', 'LFO 1', { s6: '0 Triangle|21 Square|43 Random|64 Sawtooth|85 HF|107 HF track', gem: '0 Triangle|21 Reverse sawtooth|43 Random|64 Square|85 HF|107 HF track' }, 'HF: 20 Hz to 20 kHz. HF track: it follows the keys'],
  [17, 'lforate', 'Rate', 'LFO 1', 'slider', 'With Clock sync it goes in parts of the beat'], [18, 'lfodelay', 'Delay', 'LFO 1', 'slider', 'Time until the LFO is heard'],
  [19, 'lfophase', 'LR phase', 'LFO 1', 'slider', 'Difference between left and right. Without Binaural: how far the voices are spread'],
  [20, 'lfomode', 'Mode', 'LFO 1', '0 Free (HF: normal)|43 Once (HF: to DDS 1)|85 Reset (HF: to DDS 2)', 'The second meaning counts with HF and HF track'],
  [60, 'lfo2trig', 'Trigger', 'LFO 2', { s6: '0 Trigger|43 Aftertouch + trigger|85 On', gem: '0 Trigger|43 Aftertouch + trigger|85 On, aftertouch bends' }, 'What starts LFO 2'],
  [105, 'lfo2wave', 'Waveform', 'LFO 2', '0 Sine|21 Reverse sawtooth|43 Sample and hold|64 Square|85 Sawtooth|107 Noise', 'The shape of LFO 2', { only: 'gem' }],
  [62, 'lfo2rate', 'Rate', 'LFO 2', 'slider', 'Speed of LFO 2'], [63, 'lfo2delay', 'Delay', 'LFO 2', 'slider', 'Time until LFO 2 is heard'], [110, 'lfo2mod', 'Rate modulation', 'LFO 2', 'slider', 'Moves the rate of LFO 2', { only: 'gem' }],
  [70, 'lfo2pitch', 'Pitch', 'LFO 2', 'slider', 'How far LFO 2 moves the oscillators'], [75, 'lfo2filt', 'Filter', 'LFO 2', 'slider', 'How far LFO 2 moves the cutoff'], [42, 'lfo2amp', 'Volume', 'LFO 2', 'slider', 'How far LFO 2 moves the volume', { only: 'gem' }],
  [76, 'bendpitch', 'Bend pitch', 'Performance control', 'slider', 'How far the bender moves the pitch: up to an octave'], [77, 'bendfilt', 'Bend filter', 'Performance control', 'slider', 'How far the bender moves the cutoff'],
  [61, 'perfto', 'Pitch destination', 'Performance control', '0 DDS 1|43 Both|85 DDS 2', 'Which oscillators the bender and LFO 2 move'], [5, 'porta', 'Portamento', 'Performance control', 'slider', 'Up to 10 s'],
  [78, 'voice', 'Voice assign', 'Voices', { s6: '0 Poly 2|26 Poly 1|51 Unison|77 Legato|102 Solo', gem: '0 Solo|32 Legato|64 Poly 1|96 Poly 2' }, 'How the keys share the voices'],
  [79, 'unison', 'Unison size', 'Voices', { s6: '0 3 voices|26 6 voices|51 6 voices, octave|77 6 voices, octave and fifth|102 6 voices, major chord', gem: '1 Half of the voices|2 All voices|3 Octave|4 Fifth and octave' }, 'The voices of one key'],
  [80, 'binaural', 'Binaural', 'Voices', OFF_ON, 'Two voices for each key, one for each ear'],
  [86, 'arpon', 'On', 'Arpeggiator and sequencer', OFF_ON, 'Starts the arpeggiator or the sequencer with the next key'], [85, 'arpmode', 'Mode', 'Arpeggiator and sequencer', ARP, 'Sequencer: the sequence that is loaded in the unit'], [82, 'arprange', 'Range', 'Arpeggiator and sequencer', '0 1 octave|32 2 octaves|64 3 octaves|96 4 octaves', 'Octaves of the arpeggio'],
  [83, 'swing', 'Swing', 'Arpeggiator and sequencer', SWING, 'Delays each second step'], [87, 'arphold', 'Hold', 'Arpeggiator and sequencer', OFF_ON, 'The notes go on after you release the keys'],
  [107, 'clockdiv', 'Clock divider', 'Arpeggiator and sequencer', '0 Whole notes|16 Half notes|32 Quarter notes|48 Eighth notes|64 Sixteenth notes|70 Thirty-second notes|96 Quarter note triplets|102 Eighth note triplets', 'Length of a step', { only: 'gem' }],
  [81, 'sync', 'Clock sync', 'Arpeggiator and sequencer', OFF_ON, 'LFO 1 and the delay follow the tempo'],
  [3, 'tempo', 'Tempo', 'Arpeggiator and sequencer', 'slider', 'The manual gives no BPM for the values', { shared: true }], [84, 'extclock', 'External clock', 'Arpeggiator and sequencer', OFF_ON, 'The tempo comes from MIDI Clock', { shared: true }],
  [93, 'chorus', 'Chorus', 'Effects', '0 Off|32 Chorus I|64 Chorus II|96 Chorus I + II', 'The chorus comes before the delay'], [12, 'dtime', 'Delay time', 'Effects', 'slider', '1 ms to 1 s. With Clock sync it goes in parts of the beat'], [13, 'dfeed', 'Delay feedback', 'Effects', 'slider', 'How often the echo repeats'], [91, 'dlevel', 'Delay level', 'Effects', 'slider', 'Loudness of the echo'],
  [69, 'dfreeze', 'Delay freeze', 'Effects', OFF_ON, 'Holds what is in the delay'],
];
/** What a Super Gemini or Super 8 has once for both layers. */
const PERFORMANCE = [
  [104, 'modlayer', 'Modulation layer', 'Layers', '0 Both|43 Lower|85 Upper', 'Which layers the modulation reaches'], [65, 'portalayer', 'Portamento layer', 'Layers', '0 Both|43 Lower|85 Upper', 'Which layers have portamento'],
  [108, 'layertune', 'Layer detune', 'Tuning', 'centre', 'Up to 7 semitones up and down. On the Super Gemini it moves the lower layer'], [111, 'perftune', 'Performance detune', 'Tuning', 'centre', 'Up to 7 semitones up and down'],
];
const CONTROLLERS = [
  [1, 'modlever', 'Modulation lever', 'Controllers', 'coarse', 'CC 1'], [4, 'foot', 'Foot controller', 'Controllers', 'coarse', 'CC 4: the expression pedal in the modulation matrix'], [11, 'express', 'Expression', 'Controllers', 'coarse', 'CC 11'], [2, 'ribbon', 'Ribbon', 'Controllers', 'coarse', 'CC 2', { only: 'gem' }], [34, 'ribbonfine', 'Ribbon fine', 'Controllers', 'coarse', 'CC 34', { only: 'gem' }],
  [64, 'sustain', 'Sustain pedal', 'Controllers', OFF_ON, 'CC 64'], [67, 'octave', 'Octave', 'Controllers', '0 -2|26 -1|51 0|77 +1|102 +2', 'As the octave switch'],
];
const pick = (v, kind) => (v && typeof v === 'object' ? v[kind] : v);
const rowsFor = (rows, kind) => rows.filter((r) => !r[6]?.only || r[6].only === kind).map(([cc, key, label, group, how, help, more = {}]) => {
  const h = pick(how, kind), slider = h === 'slider' || h === 'centre';
  return { cc: more.cc?.[kind] ?? cc, key, label, group, help: pick(help, kind), slider, centre: h === 'centre', coarse: h === 'coarse', shared: !!more.shared, options: slider || h === 'coarse' ? null : list(h) };
});
/** kind: 's6' or 'gem' -> {patch, performance, controllers} */
export function tables(kind) {
  const all = rowsFor(ROWS, kind);
  return kind === 's6' ? { patch: all, performance: [], controllers: rowsFor(CONTROLLERS, kind) } : { patch: all.filter((r) => !r.shared), performance: [...all.filter((r) => r.shared).map((r) => ({ ...r, group: 'Tempo' })), ...rowsFor(PERFORMANCE, kind)], controllers: rowsFor(CONTROLLERS, kind) };
}

export const TOP = 16383, MIDDLE = 8192;
/** 7 bits -> 14 bits, so that 0 stays 0, 64 the middle and 127 the top. */
export const wide = (v) => (v <= 64 ? v << 7 : Math.round(MIDDLE + (v - 64) * (TOP - MIDDLE) / 63));
export const nrpnOf = (cc) => 1024 + cc;
export const nrpnMessages = (ch, cc, v) => [[0xb0 | ch, 99, 8], [0xb0 | ch, 98, cc], [0xb0 | ch, 6, v >> 7], [0xb0 | ch, 38, v & 127]];

// ------------------------------------------------------------------ waveform files: 4096 samples, 16 bits, signed, no header
export const WAVE = 4096, WAVE_TOP = 512;
/** A .ws6 file (DMNO: .wd4, 2048 samples) -> samples -1..1. The low byte comes first, as in the waveforms inside UDO's patch files. */
export function readWave(buffer, size = WAVE) {
  const b = new Uint8Array(buffer); if (b.length !== 2 * size) throw new Error(`A waveform file has ${2 * size} bytes, this one has ${b.length}.`);
  const v = new DataView(b.buffer, b.byteOffset, b.length); return Float32Array.from({ length: size }, (_, i) => v.getInt16(2 * i, true) / 32768);
}
export function writeWave(x) {
  const b = new Uint8Array(2 * x.length), v = new DataView(b.buffer); for (let i = 0; i < x.length; i++) v.setInt16(2 * i, Math.max(-32768, Math.min(32767, Math.round(x[i] * 32767))), true); return b;
}
