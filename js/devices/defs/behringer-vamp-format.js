// Behringer V-Amp family: the four models with MIDI, their lists, presets and messages (docs/devices/behringer-vamp.md).
// The layouts, defaults and ranges are from the units' own software, run in an emulator; the names are from Behringer's manuals.
export const GTR_AMPS = ['American Blues', 'Modern Class A', 'Tweed Combo', 'Classic Clean', 'Brit. Blues', 'Brit. Class A', 'Brit. Classic', 'Brit. Hi Gain', 'Rectified Hi Gain', 'Modern Hi Gain', 'Fuzz Box', 'Ultimate V-Amp', 'Drive V-Amp', 'Crunch V-Amp', 'Clean V-Amp', 'Tube Preamp',
  'And Deluxe', 'Custom Class A', 'Small Combo', 'Black Twin', 'And Custom', 'Non Top Boost', 'Classic 50 W', 'Brit. Class A 15 W', 'Rectified Head', 'Savage Beast', 'Custom Hi Gain', 'Ultimate Plus', 'Calif. Drive', 'Custom Drive', 'Calif. Clean', 'Custom Clean', 'Preamp bypass'];
export const GTR_CABS = ['No speaker simulation', '1 x 8" Vintage Tweed', '4 x 10" Vintage Bass', '4 x 10" V-Amp Custom', '1 x 12" Mid Combo', '1 x 12" Blackface', '1 x 12" Brit. \'60', '1 x 12" Deluxe \'52', '2 x 12" Twin Combo', '2 x 12" US Class A', '2 x 12" V-Amp Custom', '2 x 12" Brit. \'67', '4 x 12" Vintage 30', '4 x 12" Standard \'78', '4 x 12" Off Axis', '4 x 12" V-Amp Custom'];
export const GTR_FX = ['Echo', 'Delay', 'Ping pong', 'Phaser + delay', 'Flanger + delay 1', 'Flanger + delay 2', 'Chorus + delay 1', 'Chorus + delay 2', 'Chorus + compressor', 'Compressor', 'Auto wah', 'Phaser', 'Chorus', 'Flanger', 'Tremolo', 'Rotary'];
export const REVERBS = ['Tiny room', 'Small room', 'Medium room', 'Large room', 'Ultra room', 'Small spring', 'Medium spring', 'Short ambience', 'Long ambience'];
export const BASS_AMPS = ['British \'60s', 'British \'70s', 'British \'80s', 'British Pop', 'Thunderbird', 'Mosound', 'Rock Classic', 'Rock 2', 'Silver Panel', 'White Panel', 'Red Panel', 'Gold Panel', 'Californian', 'Jazz Tone', 'Bottom End', 'Tube Preamp',
  'British Class A', 'Modern Hi Gain', 'NuMetal Gain', 'Custom Hi Gain', 'Ultimate Plus', 'Crunch V-Amp', 'Drive V-Amp', 'Brit. High Gain', 'Piezo Sim.', 'Mic. Sim.', 'Magnetic EQ', 'Piezo EQ', 'Black Twin', 'Organ Classic', 'British Classic', 'Classic Clean', 'Preamp bypass'];
export const BASS_CABS = ['No speaker simulation', '8 x 10" Ampeg SVT \'97', '4 x 10" Trace Elliot', '4 x 10" SWR Goliath', '4 x 10" Ampeg', 'Gallien Krueger B120', '4 x 12" \'68 Marshall', '1 x 15" Ampeg B15', '1 x 15" Polytone A101', '2 x 15" Vox AC100', '2 x 15" Mesa/Boogie', '2 x 15" Fender Bassman', '1 x 15" + horn, Leslie 760', '1 x 18" SWR', '1 x 18" Ampeg SVT 18E', '1 x 18" + 1 x 12" Sunn Coliseum', '1 x 8" Tweed', '1 x 12" Mid', '2 x 12" Twin Combo', '2 x 12" V-Amp Custom', '4 x 12" Vintage 30', '4 x 12" \'78 Std.', '4 x 12" Off Axis', '4 x 12" V-Amp Custom'];
export const BASS_FX = ['VCF + flanger', 'Delay + chorus', 'Stereo delay', 'Delay / loop', 'Reverb', 'Ambience', 'Voice box', 'Ultrabass', 'P-Funk\'n', 'Auto wah', 'Rotary cabinet', 'Phaser', 'Flanger', 'Chorus', 'Stereo chorus', 'Synth'];
/** The crossover of the bass models: Hz by value, 0 = off (the unit shows Hz / 10). */
export const XOVER = [0, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 22, 24, 26, 28, 30, 32, 34, 36, 38, 40, 42, 44, 46, 48, 50, 52, 54, 56, 58, 60, 63, 66, 69, 72, 75, 78, 81, 84, 87, 90, 93, 96, 99].map((v) => v * 10);

/** Effect blocks: name and the settings of its bytes (null: the unit does not use the byte). */
export const GTR_PRE = [['Off'], ['Compressor', 'Sensitivity', 'Attack'], ['Auto wah', 'Speed', 'Depth', 'Base frequency*', 'Character']];
export const GTR_DELAY = ['Delay', 'Echo', 'Ping pong'];
export const GTR_POST = [['Rotary', 'Speed', 'Depth'], ['Phaser', 'Speed', 'Depth', 'Feedback*'], ['Tremolo', 'Speed'], ['Chorus, mono', 'Speed', 'Depth'], ['Chorus, stereo', 'Speed', 'Depth'], ['Flanger, mono', 'Speed', 'Depth', 'Feedback*'], ['Flanger, stereo', 'Speed', 'Depth', 'Feedback*']];
export const BASS_PRE = [['Off (MIDI wah)'], ['P-Funk\'n', 'Depth', 'Sensitivity', 'Base frequency'], ['Auto wah', 'Depth', 'Sensitivity', 'Base frequency']];
export const BASS_POST = [
  ['VCF + flanger', 'VCF mix', 'Flanger mix', 'Flanger speed / depth', 'Flanger feedback', 'VCF frequency', 'VCF Q', 'VCF speed'],
  ['Delay + chorus', 'Delay mix', 'Chorus mix', 'Feedback', 'Feedback low-pass', 'Chorus speed / depth', '#', '#'],
  ['Stereo delay', 'Delay mix', 'Feedback', null, 'Feedback low-pass', null, '#', '#'],
  ['Delay / loop', 'Delay mix', 'Feedback', null, null, null, null, 'Loop delay time'],
  ['Reverb', 'Reverb mix', 'Decay', 'Damping', 'Diffusion'],
  ['Ambience', 'Ambience', 'Decay', 'Size'],
  ['Voice box', 'Mix', 'Vowel', 'Pedal', null, null, null, 'Speed'],
  ['Ultrabass', 'Sub mix', 'Sensitivity'],
  ['Rotary cabinet', 'Mix', 'Balance', 'Split frequency', null, null, null, 'Speed'],
  ['Phaser', 'Mix', 'Feedback', 'Feedback low-pass', 'Stereo spread', null, null, 'Speed'],
  ['Flanger', 'Mix', 'Speed / depth', 'Intensity'],
  ['Chorus', 'Mix', 'Speed / depth', 'Intensity'],
  ['Stereo chorus', 'Mix', 'Speed / depth', 'Intensity'],
  ['Synth', 'Synth mix', 'Variation', null, 'Interval', 'Key'],
  ['MIDI synth', 'Synth mix', 'Variation', null, null, 'Reverb'],
  ['Off'],
];
/** What the unit sets when an effect is selected: guitar bytes 16-31; bass bytes 27-38. */
export const GTR_FX_SETS = [
  [0, 64, 64, 64, 64, 1, 24, 0, 0, 45, 88, 4, 27, 73, 64, 0], [0, 64, 64, 64, 64, 0, 24, 25, 32, 38, 82, 4, 27, 73, 64, 0], [0, 64, 64, 64, 64, 2, 57, 97, 0, 38, 96, 4, 27, 73, 64, 0], [0, 64, 64, 64, 64, 0, 31, 0, 32, 47, 69, 1, 31, 100, 89, 84],
  [0, 64, 64, 64, 64, 0, 31, 0, 32, 47, 63, 6, 31, 91, 20, 91], [0, 64, 64, 64, 64, 2, 12, 96, 0, 36, 96, 6, 39, 63, 7, 70], [0, 64, 64, 64, 64, 0, 29, 68, 32, 55, 50, 4, 27, 73, 64, 62], [0, 64, 64, 64, 64, 2, 27, 20, 0, 30, 97, 4, 43, 43, 64, 63],
  [1, 66, 48, 64, 64, 0, 32, 0, 0, 0, 0, 4, 27, 73, 64, 63], [1, 66, 48, 64, 64, 0, 32, 0, 0, 0, 0, 4, 27, 73, 64, 0], [2, 55, 83, 71, 66, 0, 32, 0, 0, 0, 0, 4, 27, 73, 64, 0], [0, 64, 64, 64, 64, 0, 32, 0, 0, 0, 0, 1, 34, 127, 95, 100],
  [0, 64, 64, 64, 64, 0, 32, 0, 0, 0, 0, 4, 19, 76, 64, 68], [0, 64, 64, 64, 64, 0, 32, 0, 0, 0, 0, 6, 31, 69, 24, 96], [0, 64, 64, 64, 64, 0, 32, 0, 0, 0, 0, 2, 83, 64, 64, 80], [0, 64, 64, 64, 64, 0, 32, 0, 0, 0, 0, 0, 73, 127, 64, 91]];
export const BASS_FX_SETS = [
  [0, 0, 0, 0, 0, 100, 50, 40, 100, 64, 30, 70], [0, 64, 64, 64, 1, 40, 50, 40, 100, 64, 30, 0], [0, 64, 64, 64, 2, 40, 30, 0, 100, 0, 20, 0], [0, 64, 64, 64, 3, 45, 30, 0, 0, 0, 0, 45], [0, 64, 64, 64, 4, 40, 90, 40, 100, 0, 0, 0], [0, 64, 64, 64, 5, 60, 60, 25, 0, 0, 0, 0],
  [0, 64, 64, 64, 6, 126, 25, 0, 0, 0, 0, 75], [0, 64, 64, 64, 7, 64, 64, 0, 0, 0, 0, 0], [1, 100, 64, 110, 15, 0, 0, 0, 0, 0, 0, 0], [2, 100, 100, 0, 15, 0, 0, 0, 0, 0, 0, 0], [0, 64, 64, 64, 8, 80, 64, 64, 0, 0, 0, 100], [0, 64, 64, 64, 9, 100, 70, 35, 100, 0, 0, 64],
  [0, 64, 64, 64, 10, 90, 50, 100, 0, 0, 0, 0], [0, 64, 64, 64, 11, 90, 50, 50, 0, 0, 0, 0], [0, 64, 64, 64, 12, 50, 20, 20, 0, 0, 0, 0], [0, 64, 64, 64, 13, 64, 127, 0, 3, 0, 0, 0]];

/** byte: [CC, highest value] in the order of the preset; null: the unit keeps 0 there. */
const f = (cc, max = 127) => [cc, max];
export const GTR = {
  size: 48, values: 32, amp: 7, fx: 8, fxOn: 9, cab: 11, fxAt: 16, fxSets: GTR_FX_SETS, amps: GTR_AMPS, cabs: GTR_CABS, fxs: GTR_FX, delayAt: 22, delayMax: 117 * 128 + 127, model: 0x11,
  ampCabs: [2, 9, 1, 8, 12, 11, 12, 12, 15, 15, 14, 15, 15, 15, 15, 0, 5, 12, 1, 8, 12, 11, 10, 6, 15, 15, 15, 15, 5, 5, 15, 5, 0],
  bytes: [f(12), f(13), f(14), f(15), f(16), f(17), f(18), f(61, 32), f(60, 15), f(21, 1), f(22, 1), f(23, 15), f(24, 8), f(25, 15), f(26, 1), f(27), f(44, 2), f(45), f(46), f(47), f(48), f(49, 2), f(50, 117), f(51), f(52), f(53), f(54), f(55, 6), f(56), f(57), f(58), f(59)],
};
export const BASS = {
  size: 56, values: 40, amp: 7, fx: 8, fxOn: 13, cab: 15, fxAt: 27, fxSets: BASS_FX_SETS, amps: BASS_AMPS, cabs: BASS_CABS, fxs: BASS_FX, delayAt: 37, delayMax: 127 * 128 + 127, model: 0x13,
  ampCabs: [6, 6, 2, 9, 16, 7, 1, 1, 11, 3, 3, 4, 10, 8, 14, 0, 18, 23, 20, 21, 23, 21, 20, 21, 0, 0, 0, 0, 18, 12, 21, 19, 0],
  bytes: [f(12), f(13), f(14), f(15), f(16), f(17), f(18), f(61, 32), null, f(24), f(22), f(26), null, f(21, 1), f(38, 1), f(23, 23), f(28, 49), f(29), f(25, 15), f(30), f(31), f(33, 4), f(34), f(35), f(36), f(37), f(27), f(48, 2), f(49), f(50), f(51), f(39, 15), f(40), f(41), f(42), f(43), f(44), f(45), f(46), null],
};
BASS.maxOf = (i) => (i === 8 ? 15 : i === 12 || i === 39 ? 127 : BASS.bytes[i][1]); GTR.maxOf = (i) => GTR.bytes[i][1];

// ---------------------------------------------------------------- messages
export const PRESETS = 125;
export const isVamp = (raw, model) => raw?.[0] === 0xf0 && raw[1] === 0 && raw[2] === 0x20 && raw[3] === 0x32 && raw[5] === model && raw.at(-1) === 0xf7;
export const cmdOf = (raw) => raw[6];
/** The messages of one model. They go to channel 7F, which every unit hears; its answers carry its own MIDI channel. */
export function messages(F) {
  const m = (...b) => [0xf0, 0, 0x20, 0x32, 0x7f, F.model, ...b, 0xf7], is = (raw) => isVamp(raw, F.model);
  return {
    hello: () => m(1), text: () => m(0x65), setText: (s) => m(0x25, ...[...s.padEnd(16)].slice(0, 16).map((c) => c.charCodeAt(0) & 127)), channel: (c) => m(0x22, c & 15),
    get: (n) => m(0x60, n), getAll: () => m(0x61), put: (n, d) => m(0x20, n, F.size, ...Array.from(d, (v) => v & 127)), all: (list) => m(0x21, PRESETS, F.size, ...list.flatMap((d) => Array.from(d))),
    is, isPreset: (raw) => is(raw) && raw[6] === 0x20 && raw[8] === F.size && raw.length === 10 + F.size && (raw[7] < PRESETS || raw[7] === 0x7f), isAll: (raw) => is(raw) && raw[6] === 0x21 && raw[7] === PRESETS && raw[8] === F.size && raw.length === 10 + PRESETS * F.size,
    isEdit: (raw) => is(raw) && raw[6] === 0x20 && raw[7] === 0x7f && raw.length === 10 + F.size && raw[8] === F.size, isText: (raw) => is(raw) && raw[6] === 0x25 && raw.length === 24, isHello: (raw) => is(raw) && raw[6] === 2,
    presetFrom: (raw) => Uint8Array.from(raw.slice(9, 9 + F.size)), presetsFrom: (raw) => Array.from({ length: PRESETS }, (_, n) => Uint8Array.from(raw.slice(9 + n * F.size, 9 + (n + 1) * F.size))),
    textFrom: (raw) => String.fromCharCode(...raw.slice(7, -1)).trim(),
  };
}

// ---------------------------------------------------------------- presets
export const nameOf = (F, d) => String.fromCharCode(...Array.from(d.slice(F.values, F.values + 16), (c) => (c >= 32 && c < 127 ? c : 32))).trimEnd();
export function setName(F, d, s) { const t = String(s ?? '').padEnd(16); for (let i = 0; i < 16; i++) { const c = t.charCodeAt(i); d[F.values + i] = c >= 32 && c < 127 ? c : 32; } return d; }
/** Values into the ranges that the unit knows; gives the number of bytes changed. */
export function fit(F, d) {
  let n = 0; const put = (i, v) => { if (d[i] !== v) { d[i] = v; n++; } };
  for (let i = 0; i < F.values; i++) put(i, F.bytes[i] === null && i !== F.fx ? 0 : Math.min(F.maxOf(i), d[i]));
  for (let i = F.values; i < F.size; i++) if (d[i] < 32 || d[i] > 126) put(i, 32);
  return n;
}
export const prepare = (F, data) => { const d = Uint8Array.from({ length: F.size }, (_, i) => data?.[i] ?? 0); fit(F, d); return d; };
/** Bytes 12 and 39 of the bass models are not used; the unit writes over them. */
export const same = (F, a, b) => a.length === b.length && a.every((v, i) => v === b[i] || (i < F.values && F.bytes[i] === null && i !== F.fx));
export function selectFx(F, d, t) { d[F.fx] = t; F.fxSets[t].forEach((v, i) => { d[F.fxAt + i] = v; }); d[F.fxOn] = 1; return d; }
export function selectAmp(F, d, a) { d[F.amp] = a; d[F.cab] = F.ampCabs[a]; return d; }
