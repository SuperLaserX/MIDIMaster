// Sequential Circuits Prophet 2000 (keyboard) / 2002 / 2002+ (racks), 1985-1987: 12-bit sampler, eight voices with
// analog filters and amplifiers, 16 sounds (samples with their analog settings) in two memory halves, 16 maps
// (keyboard layouts with global scalings), 12 presets (two maps, keyboard mode, LFO, stack, arpeggiator, MIDI). One
// editor for every OS (2000 v3.0 and v4.x, 2002 v3.1, 2000 / 2002+ v4.3B): their MIDI receivers and senders are the
// same code. From the OS (6809; the 4.3B listing re/sequential/prophet2000/work/p43b.c.lst) run in an emulator: the
// value texts are its own display routines' (tools/sequential/p2k_texts.mjs), the messages were run through its
// receiver (tools/sequential/check_p2000.mjs). The names are the parameter matrix's (the panel) and the "Prophet 2000
// System Exclusive" document's (manual CM2000C, 8-16 to 8-28). docs/devices/seq-prophet2000.md.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes } from './translate-helpers.js';
import {
  SOUND_SIZE, PRESET_SIZE, MAP_SIZE, SOUNDS, PRESETS, MAPS, ADDRESSES, STAT, RATES, getAddr, setAddr,
  requestSound, requestPreset, requestMap, soundFrame, presetFrame, mapFrame,
  isSound, isPreset, isMap, isRequest, soundOf, presetOf, mapOf, dumpNumber, encodeBytes,
  isSdsHeader, isSdsPacket, sdsPacketOk, sdsPacketWords, sdsHeader, sdsPacket, parseSdsHeader, handshake, WORDS_PER_PACKET,
  copySound, copySettings, copyMap, parseP2s, parseP2p, parseP2m, writeP2p, writeP2m,
} from './seq-prophet2000-format.js';

export * from './seq-prophet2000-format.js';

// ------------------------------------------------------------------ value texts (the OS's display routines)
// The display is two 7-segment digits and a sign / "1" column. A3B5: 0-199 ("1" for the hundreds); A3D9: the value / 2;
// A36F: the value - 128 with a sign (-128 shows -127); A447: a note (24 = C0, 36 = C1 the 2000's lowest key, "+" =
// sharp); lists from the 7-segment tables at D827-D92A. Where the display shows a two-letter code, its meaning follows.
const NOTE = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteName = (n) => `${NOTE[n % 12]}${Math.floor(n / 12) - 2}`;
const half = (v) => String(v >> 1);
export const bip = (v) => { const x = v - 128 === -128 ? -127 : v - 128; return x > 0 ? `+${x}` : String(x); };
const rateText = (v) => (v === 63 ? 'in (infinite)' : String(v));
const susText = (v) => (v === 0 ? 'OF (off)' : half(v));
const named = (list, from = 0) => list.map((t, i) => [i + from, t]);
const NOTES = Array.from({ length: 88 }, (_, i) => [21 + i, noteName(21 + i)]);
const OFF_ON = [[0, 'OF'], [1, 'On']];
const LFO_DEST = named(['OF (off)', 'LF (LFO)', 'in (inverted LFO)']);
const KEY_MODES = named(['ME (merge)', 'SP (split)', 'rO (right only)', 'LO (left only)', 'LA (layer)', 'PC (positional crossfade)', 'VS (velocity switch)', 'VC (velocity crossfade)', 'MC (mod wheel crossfade)']);
const MIDI_MODES = named(['0 (off)', '1 (omni)', '3A (base channel)', '3b (left / right channels)', '4 (channel = sound)', '1. (1, voice expansion)', '3.A (3A, voice expansion)', '3.b (3B, voice expansion)', '4. (4, voice expansion)']);
// Prophet2012's description of the modes (its MIDI Mode tooltip), with the manual's terms
const MIDI_MODE_HELP = 'MIDI mode 0: SysEx only. 1: omni. 3A: the base channel. 3B: the left map on the left channel, the right map on the right channel. 4: notes only, the channel picks the sound (sound n = channel n). The point (1. 3.A 3.b 4.) adds voice expansion (MIDI overflow): 1. omni without voice stealing, 3.A no MIDI sent outside the channel, 3.b no modulation on the right channel, 4. mode 4 with local off.';
const MAP_NAMES = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'A', 'b', 'C', 'd', 'E', 'F', 'G']; // D8D0
const CHANNELS = Array.from({ length: 16 }, (_, i) => [i, String(i + 1)]);
const MIDI_OPTIONS = ['Transmit Mod Wheel', 'Transmit Pitch Wheel', 'Transmit Program Changes', 'Transmit Mod Wheel as Pressure', 'Receive Mod Wheel', 'Receive Pitch Wheel', 'Receive Program Changes', 'Receive Pressure'];
const pct = (v) => `${bip(v)} (${Math.round((v / 128) * 100)} %)`;

// ------------------------------------------------------------------ the sound (76 bytes)
const u8 = (key, label, group, offset, extra = {}) => ({ key, label, group, offset, size: 1, min: 0, max: 255, ...extra });
const env = (g, base, isAmp) => [
  u8(`${g}Attack`, 'Attack', isAmp ? 'Amplifier' : 'Filter Envelope', base + 4, { max: 62, format: String, help: '0 = instant on. The panel sets 0-62.' }),
  u8(`${g}Decay`, 'Decay', isAmp ? 'Amplifier' : 'Filter Envelope', base + 2, { min: 1, max: 63, format: rateText }),
  u8(`${g}Sustain`, 'Sustain', isAmp ? 'Amplifier' : 'Filter Envelope', base + 3, { format: susText, help: 'The display shows the value / 2 (0-127); 0 is OF.' }),
  u8(`${g}Release`, 'Release', isAmp ? 'Amplifier' : 'Filter Envelope', base + 0, { min: 1, max: 63, format: rateText }),
  u8(`${g}AltRelease`, 'Alternate Release', isAmp ? 'Amplifier' : 'Filter Envelope', base + 1, { min: 1, max: 63, format: rateText, help: 'Used instead of Release while the ALTERNATE RELEASE footswitch (or CC 64 / 69) is down; the panel shows it as RELEASE then.' }),
  u8(`${g}Peak`, isAmp ? 'Velocity: Amplifier Peak' : 'Velocity: Filter Peak', 'Velocity', base + 5, { format: bip, help: '128 = 0 (no velocity effect).' }),
];
/** Cutoff and resonance: 16-bit words the panel sets in 256 steps (cutoff v << 7, low bits 7F when v is odd; resonance
 *  v << 6 | 3F; C639 / C606); the knob is the panel's step, the display its half. */
const word16 = (key, label, offset, shift, low) => ({
  key, label, group: 'Filter', offset, size: 2, min: 0, max: 255, format: half, knobScale: 'raw',
  get: (d) => ((d[offset] << 8) | d[offset + 1]) >> shift,
  set: (d, v) => { const w = (v << shift) | low(v); d[offset] = (w >> 8) & 0xff; d[offset + 1] = w & 0xff; },
  help: `A 16-bit value (bytes ${offset}-${offset + 1}); the panel sets it in 256 steps and shows half the step.`,
});
const signed8 = (v) => (v > 127 ? v - 256 : v);
const statBit = (key, label, bit, options, help) => ({ key, label, group: 'Sample', offset: 44, size: 1, shift: bit, bits: 1, options, control: 'switch', ...(help ? { help } : {}) });

export const SOUND_PARAMS = [
  ...env('amp', 0, true),
  word16('cutoff', 'Cut-off', 14, 7, (v) => (v & 1 ? 0x7f : 0)),
  word16('resonance', 'Resonance', 12, 6, () => 0x3f),
  u8('kbTrack', 'Keyboard Track', 'Filter', 17, { format: half }),
  u8('envAmount', 'Envelope Amount', 'Filter', 16, { format: bip }),
  ...env('fil', 6, false),
  u8('velAttack', 'Velocity: Attack Rate', 'Velocity', 18, { format: bip }),
  u8('velRelease', 'Velocity: Release Rate', 'Velocity', 19, { format: bip }),
  u8('velStart', 'Velocity Sample Start Point', 'Velocity', 45, { format: bip, help: 'How velocity moves the sample\'s start (VELOCITY SAMPLE START POINT; 128 = none).' }),
  u8('rootKey', 'Root Key', 'Sample', 46, { min: 21, max: 108, options: NOTES, help: 'The key the sample was recorded at (TUNE SAMPLE); C1 = the 2000\'s lowest key.' }),
  u8('fineTune', 'Fine Tune', 'Sample', 47, { max: 22, format: (v) => `${v} (${v ? `-${Math.round(v * 4.5)}` : 0} cents)`, help: 'TUNE SAMPLE\'s INC / DEC steps: each tunes the sample about 4.5 cents flat. The display keeps showing the root key.' }),
  u8('rate', 'Rate', 'Sample', 72, { options: RATES.map(([v, hz, , t]) => [v, `${t} (${(hz / 1000).toFixed(3)} kHz)`]), help: 'The sample rate (RATE, in kHz).' }),
  statBit('sustainLoop', 'Sustain Loop', 0, OFF_ON, 'Forward loop between Sustain Loop Start and End while the key is held.'),
  statBit('releaseLoop', 'Release Loop', 1, OFF_ON),
  statBit('loopMode', 'Release Loop Mode', 2, [[0, 'FO (forward)'], [1, 'bF (back and forth)']], 'MODE: bF also turns the sustain loop off (C6B1: the two cannot be on together).'),
  statBit('reverse', 'Reverse Sample', 3, [[0, 'FO (forward)'], [1, 'rE (reverse)']]),
  statBit('allocated', 'In Memory', 4, [[0, 'deleted'], [1, 'in memory']], 'Off when the sound was deleted (DELETE).'),
  statBit('sampled', 'Sampled', 5, [[0, 'no'], [1, 'yes']], 'On once the sound holds a recording (RECORD SAMPLE or a Sample Dump).'),
  { key: 'statSpare', label: 'Status Bits 6-7', group: 'Unused', offset: 44, size: 1, shift: 6, bits: 2, min: 0, max: 3, control: 'number', help: 'The OS keeps only bits 0-5 of the sample status (it never stores these two).' },
  ...ADDRESSES.map(([o, key, label, help]) => ({ key, label, group: 'Memory', offset: o, size: 3, min: 0, max: 0x7ffff, control: 'number', format: (v) => `${v} (${v.toString(16).toUpperCase()}h)`, help: `${help ? `${help} ` : ''}A word address in the sample memory (3 bytes, high first). Normally set by the Prophet: sent with Send only when "Send with memory positions" is used.`.trim() })),
  ...Array.from({ length: 8 }, (_, k) => [
    { key: `mapKey${k + 1}`, label: 'Root Plays At', group: `Map Slot ${k + 1}`, offset: 48 + k, size: 1, min: -87, max: 88, signed: true,
      dynamic: (d) => ({ format: (v) => (v === 88 ? 'OF (not in this map)' : `${noteName(Math.max(0, d[46] + v))} (${v > 0 ? '+' : ''}${v})`) }),
      help: 'BUILD KEYBOARD MAP: the key the sound\'s root key plays at in this map (its transposition, STRANS); OF = the sound is not in the map. Map slots 1-8 are maps 1-8 for sounds 1-8 and maps 9-G for sounds 9-16.' },
    { key: `mapHigh${k + 1}`, label: 'High Key', group: `Map Slot ${k + 1}`, offset: 56 + k, size: 1, min: 21, max: 108, options: NOTES, help: 'The highest key of the sound in this map (SHIKEY).' },
    { key: `mapMix${k + 1}`, label: 'Relative Mix', group: `Map Slot ${k + 1}`, offset: 64 + k, size: 1, min: 0, max: 255, format: half, help: 'RELATIVE MIX of the sound in this map (SRELMIX).' },
  ]).flat(),
  ...[73, 74, 75].map((o) => ({ key: `spare${o}`, label: `Byte ${o}`, group: 'Unused', offset: o, size: 1, min: 0, max: 255, control: 'number', help: 'Not used by the OS (it keeps the byte and sends it back).' })),
];

// ------------------------------------------------------------------ the preset (47 bytes)
const mapPick = (key, label, o) => ({
  key, label, group: 'Maps', offset: o, size: 2, options: MAP_NAMES.map((t, i) => [i, t]),
  get: (d) => ((d[o + 1] & 1) << 3) | (d[o] & 7), set: (d, v) => { d[o] = v & 7; d[o + 1] = (v >> 3) & 1; },
  help: `SELECT MAPS (bytes ${o}-${o + 1}: the map 1-8 within its half, then the half).`,
});
const spareBits = (key, label, group, o, mask, help) => ({ key, label, group: 'Unused', offset: o, size: 1, min: 0, max: mask, control: 'number', get: (d) => d[o] & mask, set: (d, v) => { d[o] = (d[o] & ~mask) | (v & mask); }, help });
export const PRESET_PARAMS = [
  mapPick('leftMap', 'Left Map', 0), mapPick('rightMap', 'Right Map', 2),
  u8('kbMode', 'Keyboard Mode', 'Keyboard', 10, { max: 8, options: KEY_MODES }),
  u8('split', 'Split Point', 'Keyboard', 11, { min: 21, max: 108, options: NOTES }),
  u8('velThreshold', 'Velocity Threshold', 'Keyboard', 14, { max: 127, format: String, help: 'The velocity that switches between the maps in the VS and VC keyboard modes.' }),
  { key: 'transpose', label: 'Transpose', group: 'Keyboard', offset: 12, size: 1, min: -12, max: 12, signed: true, format: (v) => (v > 0 ? `+${v}` : String(v)) },
  u8('dynAlloc', 'Dynamic Allocation', 'Keyboard', 13, { max: 2, options: [[0, 'OF (off)'], [1, 'On'], [2, 'FO (the selected sound)']], help: 'FO (OS 4.x only; A04C in 4.3B): notes play the sound selected with SOUND NUMBER instead of the maps.' }),
  u8('pwRange', 'Pitch Wheel Range', 'Keyboard', 26, { max: 4, format: String, help: 'In +/- semitones (the panel sets 1-4).' }),
  u8('lfoRate', 'Rate', 'LFO', 4, { format: (v) => (v === 0 ? 'dC (the MOD wheel directly)' : half(v)), help: 'dC: the MOD wheel sets the destinations directly.' }),
  u8('lfoAmount', 'Initial Amount', 'LFO', 5, { format: half, help: 'Modulation present whatever the MOD wheel position.' }),
  u8('lfoVel', 'Velocity Amount', 'LFO', 6, { format: bip, help: 'How much key velocity adds to the modulation.' }),
  u8('lfoVibrato', 'Vibrato', 'LFO', 7, { max: 2, options: LFO_DEST }),
  u8('lfoFilter', 'Filter', 'LFO', 8, { max: 2, options: LFO_DEST }),
  u8('lfoAmp', 'Amp', 'LFO', 9, { max: 2, options: LFO_DEST }),
  { key: 'stackVoices', label: 'Number of Voices', group: 'Stack', offset: 15, size: 1, shift: 0, bits: 2, options: named(['1', '2', '4', '8']) },
  { key: 'stackOn', label: 'Stack On With the Preset', group: 'Stack', offset: 15, size: 1, shift: 5, bits: 1, options: OFF_ON, control: 'switch', help: 'EXECUTE on NUMBER OF VOICES ("+" on the display): the preset turns stack mode on.' },
  u8('stackDelay', 'Delay', 'Stack', 16, { max: 127, format: String }),
  u8('stackDetune', 'Detune', 'Stack', 17, { max: 63, format: String }),
  { key: 'arpMode', label: 'Mode', group: 'Arpeggiator', offset: 18, size: 1, shift: 0, bits: 3, options: named(['Ud (up / down)', 'UP (up)', 'dn (down)', 'AS (assign)', 'rA (random)', '5 (not used)', '6 (not used)', '7 (not used)']) },
  { key: 'arpOn', label: 'Arpeggiator On With the Preset', group: 'Arpeggiator', offset: 18, size: 1, shift: 4, bits: 1, options: OFF_ON, control: 'switch', help: 'EXECUTE on MODE ("+"): the preset turns the arpeggiator on.' },
  u8('arpOctaves', 'Number of Octaves', 'Arpeggiator', 19, { min: 1, max: 3, format: String }),
  u8('arpRepeats', 'Repeats per Key', 'Arpeggiator', 20, { max: 6, options: named(['1', '2', '3', '4', '8', '16', 'rA (random)']) }),
  u8('arpRate', 'Rate', 'Arpeggiator', 21, { format: (v) => (v === 0 ? 'MI (MIDI clock)' : v >= 200 ? `${v} (shown +${v - 200})` : String(v)), help: 'MI: clocked by MIDI. The display shows 200-255 as +00 to +55.' }),
  u8('arpLatch', 'Transpose', 'Arpeggiator', 22, { max: 2, options: named(['nL (normal)', 'AL (auto-latch)', 'ET (extend)']), help: 'The arpeggiator\'s TRANSPOSE (latch mode).' }),
  u8('arpSplit', 'Split Point', 'Arpeggiator', 24, { min: 21, max: 108, options: NOTES }),
  u8('arpSplitType', 'Split', 'Arpeggiator', 25, { max: 2, options: named(['OF (off)', '+ (above the split point)', '- (below the split point)']), help: 'Above / below: the arpeggiator plays only the keys above or below its split point; the others play normally.' }),
  u8('midiMode', 'Mode', 'MIDI', 27, { max: 8, options: MIDI_MODES, help: MIDI_MODE_HELP }),
  u8('midiLeft', 'Base / Left Channel', 'MIDI', 30, { max: 15, options: CHANNELS, help: 'CHANNEL "-n".' }),
  u8('midiRight', 'Right Channel', 'MIDI', 29, { max: 15, options: CHANNELS, help: 'CHANNEL "+n" (mode 3B).' }),
  ...MIDI_OPTIONS.map((label, k) => ({ key: `midiOpt${k + 1}`, label: `${k + 1} ${label}`, group: 'MIDI Options', offset: 28, size: 1, shift: k, bits: 1, options: OFF_ON, control: 'switch', help: `OPTIONS ${k + 1} (bit ${k}; "+" on the display when on).` })),
  spareBits('stackSpare', 'Number of Voices: Other Bits', 'Stack', 15, 0xdc, 'The OS sets only bits 0-1 and 5 (it reads the byte without bit 5 as the panel value).'),
  spareBits('arpSpare', 'Arpeggiator Mode: Other Bits', 'Arpeggiator', 18, 0xe8, 'The OS sets only bits 0-2 and 4.'),
  u8('spare23', 'Byte 23 (ARPTRANON)', 'Unused', 23, { control: 'number', help: '"Not used" (the System Exclusive document); the OS never reads it.' }),
  ...Array.from({ length: 16 }, (_, i) => u8(`spare${31 + i}`, `Byte ${31 + i}`, 'Unused', 31 + i, { control: 'number', help: 'Not used by the OS (kept and sent back).' })),
];

// ------------------------------------------------------------------ the map (22 bytes of global patch scaling)
const MAP_LABELS = [
  ['mAmpRelease', 'Release', 'Amplifier'], ['mAmpAltRelease', 'Alternate Release', 'Amplifier'], ['mAmpDecay', 'Decay', 'Amplifier'], ['mAmpSustain', 'Sustain', 'Amplifier'], ['mAmpAttack', 'Attack', 'Amplifier'], ['mAmpPeak', 'Amplifier Peak', 'Velocity'],
  ['mFilRelease', 'Release', 'Filter'], ['mFilAltRelease', 'Alternate Release', 'Filter'], ['mFilDecay', 'Decay', 'Filter'], ['mFilSustain', 'Sustain', 'Filter'], ['mFilAttack', 'Attack', 'Filter'], ['mFilPeak', 'Filter Peak', 'Velocity'],
  ['mResonance', 'Resonance', 'Filter'], ['mResonanceLow', 'Resonance (low byte)', 'Unused'], ['mCutoff', 'Cut-off', 'Filter'], ['mCutoffLow', 'Cut-off (low byte)', 'Unused'],
  ['mEnvAmount', 'Envelope Amount', 'Filter'], ['mKbTrack', 'Keyboard Track', 'Filter'], ['mVelAttack', 'Attack Rate', 'Velocity'], ['mVelRelease', 'Release Rate', 'Velocity'],
  ['mDirection', 'Reverse Sample', 'Sample'], ['mVelStart', 'Velocity Sample Start Point', 'Sample'],
];
export const MAP_PARAMS = MAP_LABELS.map(([key, label, group], o) => (group === 'Unused'
  ? u8(key, label, group, o, { control: 'number', help: '"Not used - always set to 80H" (the System Exclusive document); the OS never reads it.' })
  : key === 'mDirection'
    ? u8(key, label, group, o, { format: (v) => `${bip(v)} (${v & 0x80 ? 'not reversed' : 'reversed'})`, help: 'REVERSE SAMPLE in the map: a negative value (bit 7 clear) plays every sound of the map the other way round. The Prophet tests only bit 7 (A75F); the System Exclusive document, and Prophet2012, use bit 3, which the Prophet ignores.' })
    : u8(key, label, group, o, { format: pct, help: 'A scaling of the sounds\' own value: 128 = 100 % (unchanged), 0-255 = 0-200 %. The display shows the value - 128 with a point.' })));

// ------------------------------------------------------------------ initial data (the OS's SIZE defaults, B960)
/** A new sound as the OS's SIZE makes it (B960): the record cleared, then these. */
export function initSound() {
  const d = new Uint8Array(SOUND_SIZE);
  d[0] = d[2] = d[6] = d[8] = 0x2d;
  for (const o of [3, 5, 9, 11, 16, 18, 19, 45]) d[o] = 0x80;
  d[14] = 0x7f;
  d[44] = STAT.NOT_DELETED; d[46] = 0x3c; d.fill(0x58, 48, 56); d.fill(0x48, 56, 64); d.fill(0xff, 64, 72);
  return d;
}
export function initPreset() {
  const d = new Uint8Array(PRESET_SIZE);
  d.set([0, 0, 0, 0, 0x42, 0, 0x80, 0, 0, 0, 0, 0x3c, 0, 0, 0x40, 0, 0, 0x15, 0, 1, 0, 0x64, 0, 0, 0x3c, 0, 2, 1, 0xff, 0, 0]);
  return d;
}
export const initMap = () => new Uint8Array(MAP_SIZE).fill(0x80);

// ------------------------------------------------------------------ translators (family "sequential-prophet2000")
const FAMILY = 'sequential-prophet2000';
const r3 = (x) => Math.round(x * 1000) / 1000;
const unitOf = (v, max) => r3(Math.max(0, Math.min(1, v / max)));
const bipOf = (v) => r3(Math.max(-1, Math.min(1, (v - 128) / 127)));
const pick = (params, key) => params.find((p) => p.key === key);
const getP = (params, d, key) => { const p = pick(params, key); return p.get ? p.get(d) : (d[p.offset] >> (p.shift ?? 0)) & ((1 << (p.bits ?? 8)) - 1); };
// rates: 0-62 attack (0 = instant), decay / release 1-63 (63 = infinite): longer is higher, as times 0..1
const envCommon = (d, g) => ({ attack: unitOf(d[g + 4], 62), decay: unitOf(d[g + 2] - 1, 62), sustain: unitOf(d[g + 3], 255), release: unitOf(d[g] - 1, 62) });
function soundToCommon(d) {
  return {
    model: COMMON_MODEL, kind: 'patch', name: '',
    osc: [{ wave: `sample:${FAMILY}`, root: d[46], fine: -r3(d[47] * 4.5) / 100, reverse: !!(d[44] & STAT.REVERSE) }],
    pitch: { root: d[46] },
    filter: { type: 'lpf', slope: 24, cutoff: unitOf(getP(SOUND_PARAMS, d, 'cutoff'), 255), resonance: unitOf(getP(SOUND_PARAMS, d, 'resonance'), 255), envDepth: bipOf(d[16]), keyTrack: unitOf(d[17], 255), env: envCommon(d, 6) },
    amp: { level: 1, env: envCommon(d, 0) },
    velocity: { amp: bipOf(d[5]), filter: bipOf(d[11]), attack: bipOf(d[18]), release: bipOf(d[19]), start: bipOf(d[45]) },
    extra: { family: FAMILY, model: FAMILY, object: 'sound', sound: toBase64(d), match: hashBytes(d.subarray(0, 20)) },
  };
}
const setEnv = (d, g, e, r, what) => {
  if (!e) return;
  if (e.attack != null) d[g + 4] = Math.round(Math.max(0, Math.min(1, e.attack)) * 62);
  if (e.decay != null) d[g + 2] = 1 + Math.round(Math.max(0, Math.min(1, e.decay)) * 62);
  if (e.sustain != null) d[g + 3] = Math.round(Math.max(0, Math.min(1, e.sustain)) * 255);
  if (e.release != null) d[g] = 1 + Math.round(Math.max(0, Math.min(1, e.release)) * 62);
  r.mapped.push(what);
};
const toByte = (b) => Math.max(0, Math.min(255, Math.round(128 + (b ?? 0) * 127)));
function soundFromCommon(c, base) {
  const d = Uint8Array.from(base ?? initSound());
  const r = emptyReport();
  if (c.extra?.family === FAMILY && c.extra.sound) {
    const s = fromBase64(c.extra.sound);
    d.set(s.subarray(0, 20), 0); d[44] = (d[44] & ~(STAT.SUSTAIN_LOOP | STAT.RELEASE_LOOP | STAT.BACK_FORTH | STAT.REVERSE)) | (s[44] & 0x0f);
    d[45] = s[45]; d[47] = s[47]; d[72] = s[72];
    r.mapped.push('the analog settings, loop modes, fine tune and rate (same family; the sample, its positions and the maps stay this slot\'s)');
    return { data: d, report: r };
  }
  const f = c.filter || {};
  const cut = pick(SOUND_PARAMS, 'cutoff'), res = pick(SOUND_PARAMS, 'resonance');
  if (f.cutoff != null) { cut.set(d, Math.round(Math.max(0, Math.min(1, f.cutoff)) * 255)); r.mapped.push('cutoff'); }
  if (f.resonance != null) { res.set(d, Math.round(Math.max(0, Math.min(1, f.resonance)) * 255)); r.mapped.push('resonance'); }
  if (f.envDepth != null) { d[16] = toByte(f.envDepth); r.mapped.push('filter envelope amount'); }
  if (f.keyTrack != null) { d[17] = Math.round(Math.max(0, Math.min(1, f.keyTrack)) * 255); r.mapped.push('keyboard track'); }
  setEnv(d, 6, f.env, r, 'filter envelope');
  setEnv(d, 0, c.amp?.env, r, 'amp envelope');
  if (c.velocity) { if (c.velocity.amp != null) d[5] = toByte(c.velocity.amp); if (c.velocity.filter != null) d[11] = toByte(c.velocity.filter); r.mapped.push('velocity'); }
  if (f.type && f.type !== 'lpf') r.approximated.push(`${f.type} filter -> the low-pass filter`);
  if (c.osc?.length) r.dropped.push('oscillators and waves (a sound plays its own sample: send one on the Samples page)');
  if (c.lfo?.length) r.dropped.push('LFOs (the LFO is the preset\'s)');
  return { data: d, report: tidy(r) };
}
function presetToCommon(d) {
  const mode = d[10];
  const keyMode = ['layer', 'split', 'single', 'single', 'layer', 'split', 'velocity-switch', 'velocity-switch', 'layer'][mode] ?? 'single';
  return {
    model: COMMON_MODEL, kind: 'performance', name: '', keyMode, splitPoint: d[11],
    parts: [{ on: mode !== 2, program: getP(PRESET_PARAMS, d, 'leftMap'), transpose: signed8(d[12]) }, { on: mode !== 3, program: getP(PRESET_PARAMS, d, 'rightMap'), transpose: signed8(d[12]) }],
    lfo: [{ wave: 'triangle', rate: unitOf(d[4], 255), depth: unitOf(d[5], 255), target: d[8] ? 'filter' : d[7] ? 'pitch' : d[9] ? 'amp' : 'pitch' }],
    voice: { mode: (d[15] & 3) ? 'unison' : 'poly', bend: d[26] },
    extra: { family: FAMILY, model: FAMILY, object: 'preset', preset: toBase64(d), match: hashBytes(d.subarray(0, 31)) },
  };
}
function presetFromCommon(c, base) {
  const d = Uint8Array.from(base ?? initPreset());
  const r = emptyReport();
  if (c.extra?.family === FAMILY && c.extra.preset) { d.set(fromBase64(c.extra.preset).subarray(0, PRESET_SIZE)); r.mapped.push('the whole preset (same family)'); return { data: d, report: r }; }
  const km = { single: 2, layer: 4, dual: 4, split: 1, 'velocity-switch': 6, multi: 0 }[c.keyMode];
  if (km !== undefined) { d[10] = km; r.mapped.push('keyboard mode'); }
  if (Number.isFinite(c.splitPoint)) { d[11] = Math.max(21, Math.min(108, c.splitPoint)); r.mapped.push('split point'); }
  const t = c.parts?.[0]?.transpose;
  if (Number.isFinite(t)) { d[12] = Math.max(-12, Math.min(12, Math.round(t))) & 0xff; r.mapped.push('transpose'); }
  const l = c.lfo?.[0];
  if (l) { if (l.rate != null) d[4] = Math.max(1, Math.round(l.rate * 255)); if (l.depth != null) d[5] = Math.round(l.depth * 255); r.mapped.push('LFO'); }
  if (c.voice?.bend != null) d[26] = Math.max(0, Math.min(4, Math.round(c.voice.bend)));
  if (c.parts?.length) r.approximated.push('parts -> the left and right maps stay as they are (maps are numbers, not sounds)');
  return { data: d, report: tidy(r) };
}
function mapToCommon(d) {
  return { model: COMMON_MODEL, kind: 'map', name: '', extra: { family: FAMILY, model: FAMILY, object: 'map', map: toBase64(d), match: hashBytes(d) } };
}
function mapFromCommon(c, base) {
  const d = Uint8Array.from(base ?? initMap());
  const r = emptyReport();
  if (c.extra?.family === FAMILY && c.extra.map) { d.set(fromBase64(c.extra.map).subarray(0, MAP_SIZE)); r.mapped.push('the whole map (same family)'); return { data: d, report: r }; }
  r.dropped.push('a map holds only the Prophet\'s scalings: nothing of another instrument\'s sound fits it');
  return { data: d, report: r };
}

// ------------------------------------------------------------------ demo mode (answers as the OS does)
function simulate() {
  const st = {
    // each half's eight sounds side by side in its first map (map 1, map 9): a sixth to a ninth apart
    sounds: Array.from({ length: SOUNDS }, (_, n) => {
      const d = initSound(); setAddr(d, 20, n * 0x4000 + (n >= 8 ? 0x20000 : 0)); for (const o of [23, 26, 32]) setAddr(d, o, getAddr(d, 20)); for (const o of [29, 35, 38]) setAddr(d, o, getAddr(d, 20) + 0x0fff); setAddr(d, 41, getAddr(d, 20) + 0x3fff); d[44] = 0x31;
      const k = n & 7; d[56] = 36 + 9 * (k + 1); d[46] = d[56] - 5; d[48] = 0; return d;
    }),
    presets: Array.from({ length: PRESETS }, () => initPreset()), maps: Array.from({ length: MAPS }, () => initMap()),
    cur: { s: 0, p: 0, m: 0 }, rx: null,
    word: (n, i) => (2048 + Math.round(1500 * Math.sin((i * (n + 1) * Math.PI) / 64))) & 0xfff,
  };
  const ack = (k = 0) => handshake('ack', k);
  return {
    state: st,
    handle(b) {
      if (b[0] >= 0xc0 && b[0] < 0xd0) { if (b[1] < 12) st.cur.p = b[1]; return []; }
      if (b[0] !== 0xf0) return null;
      if (b[1] === 0x7e) {
        if (b[3] === 0x03) { // Sample Dump request: header + all packets (open loop)
          const n = b[4] & 15; st.cur.s = n;
          const s = st.sounds[n];
          if (!(s[44] & STAT.SAMPLED)) return [handshake('cancel')];
          const len = getAddr(s, 41) - getAddr(s, 20);
          const words = Uint16Array.from({ length: len + 1 }, (_, i) => st.word(n, i));
          const out = [sdsHeader({ number: n, length: len, period: 32000, loopStart: getAddr(s, 26) - getAddr(s, 20), loopEnd: getAddr(s, 29) - getAddr(s, 20) })];
          for (let k = 0; k * WORDS_PER_PACKET < words.length; k++) out.push(sdsPacket(words, k * WORDS_PER_PACKET, k));
          return out;
        }
        if (b[3] === 0x01 && isSdsHeader(b)) { const h = parseSdsHeader(b); st.rx = { left: h.length + 1, h }; return [ack()]; }
        if (b[3] === 0x02 && isSdsPacket(b) && st.rx) {
          if (!sdsPacketOk(b)) return [handshake('nak', b[4])];
          st.rx.left -= WORDS_PER_PACKET;
          if (st.rx.left <= 0) {
            const s = st.sounds[st.cur.s]; const sb = getAddr(s, 20); const len = st.rx.h.length + 1;
            setAddr(s, 23, sb); setAddr(s, 38, sb + st.rx.h.length); setAddr(s, 26, sb + st.rx.h.loopStart); setAddr(s, 29, sb + st.rx.h.loopEnd); s[44] = 0x31;
            if (getAddr(s, 41) < sb + len - 1) setAddr(s, 41, sb + len - 1);
            st.rx = null; return [handshake('cancel')];
          }
          return [ack(b[4])];
        }
        return [];
      }
      if (b[1] !== 0x01) return null;
      if (b[2] === 0x00 && b.length >= 4) {
        const pp = b[3];
        if (pp < 0x10) { st.cur.s = pp; return [soundFrame(st.sounds[pp], pp)]; }
        // the OS answers with the preset that is current and selects the new one after (FBE7 / F4C1)
        if (pp >= 0x40 && pp < 0x4c) { const was = st.cur.p; st.cur.p = pp - 0x40; return [presetFrame(st.presets[was], pp - 0x40)]; }
        if (pp >= 0x60 && pp < 0x70) { st.cur.m = pp - 0x60; return [mapFrame(st.maps[pp - 0x60], pp - 0x60)]; }
        return [];
      }
      if (b[2] === 0x11 && b.length >= 6) {
        if (b[3] === 0x7e || b[3] === 0x7f) {
          if (b[3] === 0x7e) st.sounds.forEach((d, k) => { if (b[4] === k || (b[4] === 0x10 && k < 8) || (b[4] === 0x11 && k >= 8) || b[4] === 0x12) d[44] = 0; });
          return [ack()];
        }
        if (isSound(b)) { const nd = soundOf(b); const s = st.sounds[st.cur.s]; if (b[3] < 0x30) { nd.set(s.subarray(20, 44), 20); nd[46] = s[46]; nd.set(s.subarray(48, 72), 48); } st.sounds[st.cur.s] = nd; }
        else if (isPreset(b)) st.presets[st.cur.p] = presetOf(b);
        else if (isMap(b)) st.maps[st.cur.m] = mapOf(b);
        return [];
      }
      return [];
    },
  };
}

// ------------------------------------------------------------------ the definition
const soundName = (n) => `Sound ${n + 1}${n < 8 ? ` (A${n + 1})` : ` (B${n - 7})`}`;
const presetName = (n) => `Preset ${n + 1}${n < 6 ? ' (A)' : ' (B)'}`;
const mapName = (n) => `Map ${MAP_NAMES[n]}`;
/** A sound or map dump goes into the current one: its request (which also answers) selects it first. */
const selectThen = (req, frame) => [req, frame];
// which slot each page edits: Send writes there (the Prophet's dumps always go into its current sound / preset / map,
// so the slot's request goes first and selects it); Edit on a slot makes it this page's slot
const cur = { sound: 0, preset: 0, map: 0 };
const target = (key, count, name) => ({ label: 'Slot', options: () => Array.from({ length: count }, (_, i) => [i, name(i)]), value: () => cur[key], set: (v) => { cur[key] = Number(v); } });
const reqOf = { sound: requestSound, preset: requestPreset, map: requestMap };
const SOUND_LAYOUT = ['Amplifier', 'Filter', 'Filter Envelope', 'Velocity', 'Sample', 'Memory', ...Array.from({ length: 8 }, (_, k) => `Map Slot ${k + 1}`), 'Unused'].map((group) => ({ group }));
const GAP_REQUEST = 120; // ms: the OS answers a request with up to 157 bytes before it takes the next message

// ------------------------------------------------------------------ live sending (Prophet2012's online mode)
// The Prophet takes no single values: with Live on, each change sends the whole sound / preset / map into the slot
// chosen above, selected by its request first when the slot changed or nothing was sent for a while (the panel may
// have selected another). A sound goes as 00-2F (the unit keeps its memory positions, root key and map slots), or as
// 30h + n for a root key or map slot change when the page's positions are those last read from that slot.
const LIVE_SELECT_MS = 5000;
const live = { on: false, last: { sound: [-1, 0], preset: [-1, 0], map: [-1, 0] } };
const readFrom = new Map(); // sound slot -> the record last read from the unit (its positions)
const KEYS_NEED_POSITIONS = new Set(['rootKey', ...Array.from({ length: 8 }, (_, k) => [`mapKey${k + 1}`, `mapHigh${k + 1}`, `mapMix${k + 1}`]).flat()]);
const samePositions = (a, b) => !!a && !!b && a.subarray(20, 44).every((x, i) => x === b[20 + i]);
function liveOut(kind, data, p) {
  if (!live.on) return null;
  const n = cur[kind];
  let frame;
  if (kind === 'sound') {
    if (p.group === 'Memory') return null; // positions go only with "Send with memory positions"
    const force = KEYS_NEED_POSITIONS.has(p.key) && samePositions(data, readFrom.get(n));
    if (KEYS_NEED_POSITIONS.has(p.key) && !force) return null;
    frame = soundFrame(data, n, force);
  } else frame = kind === 'preset' ? presetFrame(data, n) : mapFrame(data, n);
  const [was, at] = live.last[kind];
  const now = Date.now();
  live.last[kind] = [n, now];
  return was === n && now - at < LIVE_SELECT_MS ? [frame] : [reqOf[kind](n), frame];
}
const liveAction = () => ({
  get label() { return live.on ? 'Live: on' : 'Live: off'; },
  title: 'Live on (for every page of this Prophet): each change is sent at once (the whole record, into the slot chosen above), as Prophet2012\'s online mode does. Off: the buttons send.',
  run: (api) => { live.on = !live.on; live.last = { sound: [-1, 0], preset: [-1, 0], map: [-1, 0] }; api.refresh(); },
});
const liveNote = (kind, what) => (live.on ? ` Live: each change is sent at once as the whole ${what}${kind === 'sound' ? ' (memory positions only with the button; the root key and map slots only after the sound was read with Edit)' : ''}.` : '');

/** A transfer through the Samples page's job runner (the port to itself, its progress in the busy bar). */
const job = async (api, title, fn) => (await import('./seq-prophet2000-samples.js')).runJob(api.g, title, fn);
const slotOptions = (count, name) => Array.from({ length: count }, (_, i) => ({ value: String(i), label: name(i) }));
async function openFile(accept) {
  const { pickFiles } = await import('../../core/ui/dom.js');
  const [file] = await pickFiles(accept);
  return file ? { file, bytes: new Uint8Array(await file.arrayBuffer()) } : null;
}
async function saveFile(bytes, name) {
  const { downloadBlob, safeFileName } = await import('../../core/ui/dom.js');
  downloadBlob(bytes, safeFileName(name));
}

export default {
  credits: 'With ideas and concepts adopted from Prophet2012. Thanks to its creator, Marius Goebel.',
  simulate,
  coverage: 'Edits the Prophet 2000 / 2002 / 2002+ sounds (the analog settings, loops, root key, tuning, rate and every map slot\'s key range and mix), presets (maps, keyboard mode, LFO, stack, arpeggiator, MIDI) and maps (the global scalings), live or by Send; shows what each map plays (its keys and scaled settings); copies sounds, settings and maps on the unit; sends samples (WAV / AIFF / .p2s at 16, 31 or 42 kHz, 12 bits, with their loop and root key) and reads them by Sample Dump, making room in the sample memory as the unit does; backs up and restores the whole unit with its samples (Prophet2012\'s .p2k files) and opens its .p2s / .p2p / .p2m files; keeps everything in the Branch Library. Checked by running its v3.0, v4.x and v4.3B OS in an emulator.',
  sysex: { manufacturer: [0x01], deviceIdDefault: 0 },
  minGap: 20,
  gapAfter: (bytes) => (isRequest(bytes) ? GAP_REQUEST : bytes?.[2] === 0x11 && (bytes[3] === 0x7e || bytes[3] === 0x7f) ? 6000 : isSound(bytes) ? 80 : 0),
  recognise: (raw) => isSound(raw) || isPreset(raw) || isMap(raw),
  isOwn: (raw) => raw?.[0] === 0xf0 && raw[1] === 0x01 && raw.length >= 4 && [0x00, 0x11, 0x7a, 0x7e].includes(raw[2]),
  isRequest,
  // the 2000 and the 2002 load each other's patches natively (their group in js/core/mainlib/compatible.js COMPATIBLE)
  deviceIds: ['sequential-prophet2000', 'sequential-prophet2002'],
  // the editor's own Samples page replaces the generic Sample Dump page (js/devices/generic/module.js)
  sds: false,
  describe: (raw) => {
    if (raw?.[0] !== 0xf0 || raw[1] !== 0x01) return null;
    if (isRequest(raw)) { const pp = raw[3]; return `Prophet 2000 request: ${pp < 0x10 ? soundName(pp) : pp >= 0x40 && pp < 0x4c ? presetName(pp - 0x40) : pp >= 0x60 && pp < 0x70 ? mapName(pp - 0x60) : `${pp.toString(16)}h (ignored)`}`; }
    if (isSound(raw)) return `Prophet 2000 ${soundName(dumpNumber(raw))}${raw[3] >= 0x30 ? ' (with its memory positions)' : ''}`;
    if (isPreset(raw)) return `Prophet 2000 ${presetName(dumpNumber(raw))}`;
    if (isMap(raw)) return `Prophet 2000 ${mapName(dumpNumber(raw))}`;
    if (raw[2] === 0x11 && raw[3] === 0x7e) return `Prophet 2000: delete ${raw[4] < 16 ? soundName(raw[4]) : ['memory half A', 'memory half B', 'all memory'][raw[4] - 16] ?? '?'}`;
    if (raw[2] === 0x11 && raw[3] === 0x7f) return `Prophet 2000: recover the memory of ${soundName(raw[4] & 15)}`;
    if (raw[2] === 0x7a) return `Prophet 2000: MIDI speed ${Math.round(500000 / (raw[3] || 16))} baud`;
    if (raw[2] === 0x7e) return 'Prophet 2000: all MIDI options on';
    return null;
  },
  libraryItems: (msgs) => msgs.flatMap((m, i) => {
    if (isSound(m)) { const n = dumpNumber(m); return [{ key: String(i), label: soundName(n), name: '', object: 'sound', data: soundOf(m), msgs: [m] }]; }
    if (isPreset(m)) { const n = dumpNumber(m); return [{ key: String(i), label: presetName(n), name: '', object: 'preset', data: presetOf(m), msgs: [m] }]; }
    if (isMap(m)) { const n = dumpNumber(m); return [{ key: String(i), label: mapName(n), name: '', object: 'map', data: mapOf(m), msgs: [m] }]; }
    return [];
  }),
  pages: [{
    key: 'p2k-samples', label: 'Samples', icon: '∿',
    view: (root, g) => {
      let v = null;
      import('./seq-prophet2000-samples.js').then((m) => { v = m.samplesPage(root, g); }).catch((err) => g.error(err, 'Samples page'));
      return { destroy: () => v?.destroy?.() };
    },
  }, {
    key: 'p2k-keymaps', label: 'Key Maps', icon: '▤',
    view: (root, g) => {
      let v = null;
      import('./seq-prophet2000-keymaps.js').then((m) => { v = m.keyMapsPage(root, g); }).catch((err) => g.error(err, 'Key Maps page'));
      return { destroy: () => v?.destroy?.() };
    },
  }],
  objects: [
    {
      key: 'sound', page: 'Sounds', icon: '∿', label: 'Sound', size: SOUND_SIZE, init: initSound, params: SOUND_PARAMS, cols: 3, layout: SOUND_LAYOUT, notLive: true,
      name: () => '',
      warning: () => `The Prophet takes no single-value changes: Send writes the whole sound into the slot chosen above (its sample, memory positions and map slots stay as they are on the unit).${liveNote('sound', 'sound')}`,
      sendParam: (p, v, data) => liveOut('sound', data, p),
      groupInfo: {
        Amplifier: { envelope: { keys: { attack: 'ampAttack', decay: 'ampDecay', sustain: 'ampSustain', release: 'ampRelease' } } },
        'Filter Envelope': { envelope: { keys: { attack: 'filAttack', decay: 'filDecay', sustain: 'filSustain', release: 'filRelease' } } },
        Memory: { table: true, note: 'Word addresses in the sample memory. The Prophet sets them when it samples, loads, deletes or recovers; the Samples page changes them for a new sample.' },
        Unused: { table: true, note: 'Bytes the OS keeps but never uses (docs/devices/seq-prophet2000.md).' },
      },
      target: target('sound', SOUNDS, soundName),
      sendAll: { label: 'Send to the slot', build: (data) => selectThen(requestSound(cur.sound), soundFrame(data, cur.sound)) },
      actions: [liveAction(), {
        label: 'Send with memory positions', title: 'Sends the sound as 30h + n: the Prophet takes its memory positions and map slots as they are here (only for positions read from this unit)',
        run: async (api) => {
          const n = cur.sound;
          if (!(await api.confirm(`Send ${soundName(n)} with its memory positions and map slots? Wrong positions make the sound play other memory.`))) return;
          api.send([requestSound(n), soundFrame(api.data, n, true)]);
        },
      }, {
        label: 'Copy to…', title: 'Copy a sound on the Prophet into another sound: its settings, with its key mapping, or with its sample too (Prophet2012\'s Copy Sound)',
        run: async (api) => {
          const r = await api.form('Copy a sound', [
            { key: 'from', label: 'From', type: 'select', value: String(cur.sound), options: slotOptions(SOUNDS, soundName) },
            { key: 'to', label: 'To', type: 'select', value: String((cur.sound + 1) % SOUNDS), options: slotOptions(SOUNDS, soundName) },
            { key: 'what', label: 'Copy', type: 'select', value: 'settings', options: [
              { value: 'settings', label: 'The settings (envelopes, filter, velocity)' },
              { value: 'mapping', label: 'The settings and the key mapping (loop modes, root key, tuning, rate, map slots)' },
              { value: 'sample', label: 'Everything, with the sample (by Sample Dump: slow)' }] },
          ], 'Copy', 'Works on the Prophet\'s own sounds (each read first). The destination keeps its memory positions; with the sample it gets new memory when its own is too small.');
          if (!r || r.from === r.to) return;
          const from = Number(r.from), to = Number(r.to);
          const d = await job(api, `Copying ${soundName(from)} to ${soundName(to)}`, (io, prog) => copySound(io, from, to, { mapping: r.what !== 'settings', sample: r.what === 'sample', ch: api.g.channel ?? 0, status: (t) => prog(0, t) }));
          if (d) { readFrom.set(to, d); if (cur.sound === to) api.setData(d); api.toast(`${soundName(from)} copied to ${soundName(to)}`, 'good'); }
        },
      }, {
        label: 'Settings to all', title: 'Copy this slot\'s sound settings (envelopes, filter, velocity) on the Prophet to all 16 sounds (Prophet2012\'s Copy Parameters to all)',
        run: async (api) => {
          const n = cur.sound;
          if (!(await api.confirm(`Copy the settings of ${soundName(n)} (as it is on the Prophet: send your changes first) to all 16 sounds? Their samples, loops and map slots stay.`))) return;
          const ok = await job(api, 'Copying the settings to all sounds', async (io, prog) => { await copySettings(io, n, Array.from({ length: SOUNDS }, (_, k) => k), { status: (t) => prog(0, t) }); return true; });
          if (ok) api.toast('Settings copied to all 16 sounds', 'good');
        },
      }, {
        label: 'Open .p2s', title: 'Load the settings of a Prophet2012 sound file (.p2s) into this page (its sample goes in on the Samples page)',
        run: async (api) => {
          const f = await openFile('.p2s');
          if (!f) return;
          try { api.setData(parseP2s(f.bytes).sound); api.toast(`${f.file.name}: loaded (Send writes it)`, 'good'); } catch (err) { api.toast(err.message, 'bad'); }
        },
      }],
      toSyx: (data) => soundFrame(data, 0),
      fromSyx: (msgs) => { for (const m of msgs) if (isSound(m)) return soundOf(m); return null; },
      slots: {
        label: 'Sounds', banks: [[0, 'Memory']], count: SOUNDS, slotLabel: (b, i) => soundName(i), needs: 'reply',
        fetch: async (api, b, i) => { cur.sound = i; const d = await api.request(requestSound(i), (raw) => isSound(raw), (raw) => soundOf(raw)); readFrom.set(i, Uint8Array.from(d)); return d; },
        store: (b, i, ctx, data) => selectThen(requestSound(i), soundFrame(data, i)),
        recall: (b, i) => [requestSound(i)],
        writable: () => true,
        note: () => 'Edit reads a sound; Store writes its settings into that sound (the sample and its memory stay); Play makes it the current sound.',
      },
      toCommon: soundToCommon, fromCommon: soundFromCommon,
    },
    {
      key: 'preset', page: 'Presets', icon: '◆', label: 'Preset', size: PRESET_SIZE, init: initPreset, params: PRESET_PARAMS, cols: 3, notLive: true,
      layout: ['Maps', 'Keyboard', 'LFO', 'Stack', 'Arpeggiator', 'MIDI', 'MIDI Options', 'Unused'].map((group) => ({ group })),
      name: () => '',
      warning: () => `Send writes the whole preset into the slot chosen above and selects it.${liveNote('preset', 'preset')}`,
      sendParam: (p, v, data) => liveOut('preset', data, p),
      actions: [liveAction(), {
        label: 'Open .p2p', title: 'Load a Prophet2012 preset file (.p2p) into this page',
        run: async (api) => {
          const f = await openFile('.p2p');
          if (!f) return;
          try { api.setData(parseP2p(f.bytes)); api.toast(`${f.file.name}: loaded (Send writes it)`, 'good'); } catch (err) { api.toast(err.message, 'bad'); }
        },
      }, { label: 'Save .p2p', title: 'Save this page\'s preset as a Prophet2012 preset file (.p2p)', run: (api) => saveFile(writeP2p(api.data), `${presetName(cur.preset)}.p2p`) }],
      groupInfo: { Unused: { table: true, note: 'Bytes the OS keeps but never uses (docs/devices/seq-prophet2000.md).' } },
      target: target('preset', PRESETS, presetName),
      sendAll: { label: 'Send to the slot', build: (data) => selectThen(requestPreset(cur.preset), presetFrame(data, cur.preset)) },
      toSyx: (data) => presetFrame(data, 0),
      fromSyx: (msgs) => { for (const m of msgs) if (isPreset(m)) return presetOf(m); return null; },
      slots: {
        label: 'Presets', banks: [[0, 'Memory']], count: PRESETS, slotLabel: (b, i) => presetName(i), needs: 'reply',
        // a preset request answers with the preset that was current, then selects it (FBE7): asked twice
        fetch: async (api, b, i) => { cur.preset = i; await api.request(requestPreset(i), (raw) => isPreset(raw), (raw) => presetOf(raw)); return api.request(requestPreset(i), (raw) => isPreset(raw), (raw) => presetOf(raw)); },
        store: (b, i, ctx, data) => selectThen(requestPreset(i), presetFrame(data, i)),
        recall: (b, i) => [requestPreset(i)],
        writable: () => true,
        note: () => 'Edit reads a preset (asked twice: the Prophet answers a request with the preset that was selected, then selects the new one); Store writes it; Play selects it (by its request, which needs no MIDI option).',
      },
      toCommon: presetToCommon, fromCommon: presetFromCommon,
    },
    {
      key: 'map', page: 'Maps', icon: '▦', label: 'Map', size: MAP_SIZE, init: initMap, params: MAP_PARAMS, cols: 3, notLive: true,
      layout: ['Amplifier', 'Filter', 'Velocity', 'Sample', 'Unused'].map((group) => ({ group })),
      name: () => '',
      warning: () => `A map's global patch scaling: each value scales the same setting of every sound in the map. Its keyboard layout is in the sounds (their map slots); the Key Maps page shows both.${liveNote('map', 'map')}`,
      sendParam: (p, v, data) => liveOut('map', data, p),
      actions: [liveAction(), {
        label: 'Copy to…', title: 'Copy a map on the Prophet to another map, with its sounds\' key mapping when both are in the same half (Prophet2012\'s map copy with Copy Sound Mappings)',
        run: async (api) => {
          const r = await api.form('Copy a map', [
            { key: 'from', label: 'From', type: 'select', value: String(cur.map), options: slotOptions(MAPS, mapName) },
            { key: 'to', label: 'To', type: 'select', value: String((cur.map + 1) % MAPS), options: slotOptions(MAPS, mapName) },
            { key: 'mapping', label: 'Also the key mapping', type: 'select', value: 'yes', options: [{ value: 'yes', label: 'Yes: each sound\'s high key, transposition and mix in that map (same half only)' }, { value: 'no', label: 'No: the scalings only' }] },
          ], 'Copy', 'Maps 1-8 belong to sounds 1-8, maps 9-G to sounds 9-16: the key mapping copies only within one half.');
          if (!r || r.from === r.to) return;
          const from = Number(r.from), to = Number(r.to);
          const ok = await job(api, `Copying ${mapName(from)} to ${mapName(to)}`, async (io, prog) => { await copyMap(io, from, to, { mapping: r.mapping === 'yes', status: (t) => prog(0, t) }); return true; });
          if (ok) api.toast(`${mapName(from)} copied to ${mapName(to)}${r.mapping === 'yes' && from >> 3 !== to >> 3 ? ' (scalings only: the maps are in different halves)' : ''}`, 'good');
        },
      }, {
        label: 'Open .p2m', title: 'Load a Prophet2012 map file (.p2m) into this page',
        run: async (api) => {
          const f = await openFile('.p2m');
          if (!f) return;
          try { api.setData(parseP2m(f.bytes)); api.toast(`${f.file.name}: loaded (Send writes it)`, 'good'); } catch (err) { api.toast(err.message, 'bad'); }
        },
      }, { label: 'Save .p2m', title: 'Save this page\'s map as a Prophet2012 map file (.p2m)', run: (api) => saveFile(writeP2m(api.data), `${mapName(cur.map)}.p2m`) }],
      groupInfo: { Unused: { table: true, note: 'Bytes the OS keeps but never uses (docs/devices/seq-prophet2000.md).' } },
      target: target('map', MAPS, mapName),
      sendAll: { label: 'Send to the slot', build: (data) => selectThen(requestMap(cur.map), mapFrame(data, cur.map)) },
      toSyx: (data) => mapFrame(data, 0),
      fromSyx: (msgs) => { for (const m of msgs) if (isMap(m)) return mapOf(m); return null; },
      slots: {
        label: 'Maps', banks: [[0, 'Memory']], count: MAPS, slotLabel: (b, i) => mapName(i), needs: 'reply',
        fetch: (api, b, i) => { cur.map = i; return api.request(requestMap(i), (raw) => isMap(raw), (raw) => mapOf(raw)); },
        store: (b, i, ctx, data) => selectThen(requestMap(i), mapFrame(data, i)),
        recall: (b, i) => [requestMap(i)],
        writable: () => true,
      },
      toCommon: mapToCommon, fromCommon: mapFromCommon,
    },
  ],
  requests: [
    ...Array.from({ length: SOUNDS }, (_, n) => ({ label: soundName(n), bytes: () => requestSound(n), needs: 'reply' })),
    ...Array.from({ length: PRESETS }, (_, n) => ({ label: presetName(n), bytes: () => requestPreset(n), needs: 'reply' })),
    ...Array.from({ length: MAPS }, (_, n) => ({ label: mapName(n), bytes: () => requestMap(n), needs: 'reply' })),
  ],
  // the control data: every sound, preset and map (the samples go by Sample Dump: the Samples page saves them as WAV)
  fullDump: [
    ...Array.from({ length: SOUNDS }, (_, n) => ({ label: soundName(n), bytes: () => requestSound(n), expect: 1, timeout: 3000, seconds: 0.2, accept: (raw) => isSound(raw), ...(n === 0 ? { entry: 'Sounds' } : {}) })),
    // a preset request answers with the preset that was current and then selects the one asked for (FBE7): each preset
    // is selected by a request whose answer is not kept, then asked for
    ...Array.from({ length: PRESETS }, (_, n) => [
      { label: `Select ${presetName(n)}`, group: 'Presets', bytes: () => requestPreset(n), end: (raw) => isPreset(raw), silentOk: true, timeout: 3000, seconds: 0.2 },
      { label: presetName(n), group: 'Presets', bytes: () => requestPreset(n), expect: 1, timeout: 3000, seconds: 0.2, accept: (raw) => isPreset(raw), ...(n === 0 ? { entry: 'Presets' } : {}) },
    ]).flat(),
    ...Array.from({ length: MAPS }, (_, n) => ({ label: mapName(n), bytes: () => requestMap(n), expect: 1, timeout: 3000, seconds: 0.2, accept: (raw) => isMap(raw), ...(n === 0 ? { entry: 'Maps' } : {}) })),
  ],
  // a dump sent back goes into the unit's current sound / preset / map: its request goes first, and the dump waits for
  // the answer (the OS answers a request before it takes the next message)
  rewriteOnSend: (bytes) => (isSound(bytes) ? [requestSound(dumpNumber(bytes)), bytes] : isPreset(bytes) ? [requestPreset(dumpNumber(bytes)), bytes] : isMap(bytes) ? [requestMap(dumpNumber(bytes)), bytes] : null),
  awaitOnSend: (bytes) => {
    if (!isRequest(bytes)) return null;
    const pp = bytes[3];
    const answer = pp < 0x10 ? (raw) => isSound(raw) : pp >= 0x40 && pp < 0x4c ? (raw) => isPreset(raw) : pp >= 0x60 && pp < 0x70 ? (raw) => isMap(raw) : null;
    return answer ? { answer, ok: () => true, timeout: 3000 } : null;
  },
};

export const _test = { SOUND_PARAMS, PRESET_PARAMS, MAP_PARAMS, simulate, soundToCommon, soundFromCommon, presetToCommon, presetFromCommon, mapToCommon, mapFromCommon, encodeBytes };
