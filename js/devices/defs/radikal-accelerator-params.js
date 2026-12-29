// The settings of the Radikal Technologies Accelerator that its manual lists with an NRPN number (chapter 13.1, 346 numbers), with
// the names of its display pages. Built from the manual: the OS updates are encrypted. See docs/devices/radikal-accelerator.md.

/** Where a value starts in the editor's data: two bytes each, signed, in the order of LIST. */
export const u7 = 'u7', s7 = 's7', u14 = 'u14', s14 = 's14';
const LIST = [];
/** nrpn: the number as the manual prints it (0x0401 is CC 99 = 8, CC 98 = 1). type: "7 Bit", "7 Bit signed", "14 Bit", "14 Bit signed". */
const add = (nrpn, type, key, section, group, label, more = {}) => { LIST.push({ nrpn, type, key, section, group, label, ...more }); };
const up = (n) => Array.from({ length: n }, (_, i) => i);
const two = (n) => String(n + 1).padStart(2, '0');

// ------------------------------------------------------------------ lists
// The manual gives the names, not their numbers. Where its texts and its matrix sheet agree on an order, the names stand beside the
// numbers; every such card says so. Where they do not, the list shows numbers only.
const numbered = (names) => names.map((n, i) => [i, `${i} · ${n}`]);
const NONE = 'NONE';
export const SOURCES = [NONE, 'LFO1', 'LFO2', 'LFO3', 'TRACK LFO', 'LFO1 ABS', 'LFO2 ABS', 'LFO3 ABS', 'TRACK LFO ABS',
  ...up(6).map((i) => `ADSR${i + 1}`), ...up(6).map((i) => `ADSR${i + 1}D`), 'PITCH', 'MODWHL', 'AFTT', 'AFTTM', 'EXP', 'EXPM', 'VELOC', 'VELOCM',
  ...up(8).map((i) => `CTRL${i + 1}`), 'KEY', 'SEQ1', 'SEQ2', 'SEQ3', 'RND', 'RNDSQ', 'BUTTON1', 'BUTTON2', 'HOLD', 'RELEASE', 'OFFVEL', 'OFFVELM', 'ACCX', 'ACCY'];
const VCO_TARGETS = ['TUNE', 'WAVE', 'TLM', 'VOLUME', 'PM2', 'PM3'];
export const TARGETS = [NONE, 'TUNE', ...up(3).flatMap((i) => VCO_TARGETS.map((t) => `VCO${i + 1}${t}`)), 'RINGVOL', 'NOISVOL',
  'FLT1CUT', 'FLT1RES', 'OUT1VOL', 'OUT1PAN', 'FLT2CUT', 'FLT2RES', 'OUT2VOL', 'OUT2PAN', 'FLTNCUT', 'FLTNRES',
  ...up(3).flatMap((i) => [`LFO${i + 1}DPH`, `LFO${i + 1}RTE`]), 'STRTUNE', 'STRFB', 'STRDAMP', 'STRWET',
  ...['ATT', 'DEC', 'REL'].flatMap((s) => up(6).map((i) => `EG${i + 1}${s}`)), ...up(32).map((i) => `MDDPH${i + 1}`)];
export const GLOBAL_TARGETS = [NONE, 'TLFODPH', 'TLFORTE', 'FXBYP', 'FXWET', 'DISWET', 'DLYWET', 'CHRWET', 'PHSWET', 'LESWET', 'REVWET', 'LESSPD', 'ORGCLK', 'ORGPERC'];
export const EQ_TYPES = ['Flat', 'Peak', 'High shelf', 'Low shelf', 'LoPas', 'HiPas', 'Band pass', 'Notch', 'All pass'];
const list = (names) => ({ options: numbered(names), control: 'list' });
const NUMBER = { control: 'number' };
/** The eight filter types: LP, HP, BP and notch with 12 and 24 dB; the manual shows no order for them. */
const FILTER = { options: up(8).map((i) => [i, `Type ${i}`]), control: 'list', help: 'Low-pass, high-pass, band-pass and notch with 12 or 24 dB. The manual gives no numbers: read the name on the unit' };

// ------------------------------------------------------------------ the sound
const VCO_HELP = { wave: 'Sine, triangle, sawtooth (63), rectangle', scale: '12: a semitone for each key', phase: '0: the oscillator runs freely', tlm: 'Time linearity. With a rectangle: the pulse width' };
for (const i of up(3)) {
  const n = i + 1, S = `vco${n}`, at = (nrpn, type, key, group, label, more) => add(nrpn + i, type, `${S}.${key}`, S, group, label, more);
  at(0x0808, u7, 'wave', 'Wave', 'WAVEFRM', { help: VCO_HELP.wave }); at(0x0828, s14, 'tlm', 'Wave', 'TLM', { help: VCO_HELP.tlm });
  if (!i) add(0x0401, u7, 'vco1.sync', S, 'Wave', 'SYNC', { help: 'VCO 1 follows VCO 2; 127 is a hard sync' });
  at(0x0858, u7, 'phase', 'Wave', 'PHASE', { help: VCO_HELP.phase });
  if (!i) add(0x0402, u7, 'vco1.inv', S, 'Wave', 'INV', { options: [[0, 'Off'], [1, 'On']], control: 'switch', help: 'The waveform runs backwards' });
  at(0x0810, s14, 'coarse', 'Pitch', 'COARSE', { min: -127, max: 127, unit: ' st', ...NUMBER }); at(0x0818, s14, 'fine', 'Pitch', 'FINETNE', { unit: ' ct' });
  at(0x0820, s14, 'offset', 'Pitch', 'FREQOFF', { help: 'Detune in hertz: the same beating over all keys' }); at(0x0860, s7, 'scale', 'Pitch', 'SCALE', { help: VCO_HELP.scale });
  at(0x0830, u7, 'pm2', 'Phase modulation', 'VCO2PM'); at(0x0838, u7, 'pm3', 'Phase modulation', 'VCO3PM');
  at(0x0840, u7, 'volume', 'Level', 'VOLUME'); at(0x0848, u7, 'feed1', 'Level', 'FEED1', { help: 'Into filter 1' }); at(0x0850, u7, 'feed2', 'Level', 'FEED2', { help: 'Into filter 2' });
}
add(0x0408, u7, 'ring.volume', 'vco3', 'Ring modulator', 'RINGVOL', { help: 'VCO 2 with VCO 3' });
add(0x0409, u7, 'ring.feed1', 'vco3', 'Ring modulator', 'RINGF1'); add(0x040a, u7, 'ring.feed2', 'vco3', 'Ring modulator', 'RINGF2');

add(0x0405, u7, 'noise.volume', 'noise', 'Noise', 'NOISVOL'); add(0x0406, u7, 'noise.feed1', 'noise', 'Noise', 'NOISEF1'); add(0x0407, u7, 'noise.feed2', 'noise', 'Noise', 'NOISEF2');
for (const i of up(3)) { // filter 3 of the listing is the noise filter
  const n = i + 1, S = i === 2 ? 'noise' : `flt${n}`, G = i === 2 ? 'Noise filter' : 'Filter';
  const at = (nrpn, type, key, group, label, more) => add(nrpn + i, type, `flt${n}.${key}`, S, group, label, more);
  at(0x0900, s14, 'cutoff', G, 'CUTOFF'); at(0x0908, u7, 'reso', G, 'RESO'); at(0x0910, u7, 'type', G, 'FLTTYPE', FILTER); at(0x0918, s7, 'key', G, 'KEYSCL', { help: 'Higher keys open the filter' });
  if (!i) add(0x0404, u7, 'flt1.to2', S, G, 'F1TOF2', { help: 'Filter 1 into filter 2' });
  at(0x0920, u7, 'level', G, 'LEVEL'); at(0x0928, s14, 'pan', G, 'PAN');
}
add(0x0410, s14, 'str.coarse', 'str', 'String filter', 'COARSE', { min: -127, max: 127, unit: ' st', ...NUMBER }); add(0x0411, s14, 'str.fine', 'str', 'String filter', 'FINE');
add(0x0417, s14, 'str.wet', 'str', 'String filter', 'WET', { min: -127, max: 127, help: '0: bypassed. 127: only the string filter goes into filter 2. Below 0: with the phase turned' });
add(0x0413, s14, 'str.feedback', 'str', 'String filter', 'STRFBK', { help: 'Below 0: the phase is turned' }); add(0x0412, u7, 'str.damp', 'str', 'String filter', 'STRDAMP', { help: 'Takes away highs' });
add(0x0414, u7, 'str.lodamp', 'str', 'String filter', 'LODAMP', { help: 'Takes away lows' });
add(0x0415, s14, 'str.bend', 'str', 'String filter', 'INIBEND', { help: 'Above 0: the note starts higher' }); add(0x0416, u7, 'str.glide', 'str', 'String filter', 'GLIDE', { help: 'How long the bend takes' });

add(0x0403, s14, 'voice.trim', 'vca', 'Voice', 'VCETRIM', { help: 'Makes sounds equally loud' });
for (const [b, name] of [[0, 'Low'], [1, 'Mid'], [2, 'Hi']]) {
  const L = name.toUpperCase();
  add(0x0420 + b, u7, `veq.freq${b}`, 'vca', `${name} EQ`, `${L}FRQ`); add(0x0426 + b, u7, `veq.q${b}`, 'vca', `${name} EQ`, `${L}Q`, b === 1 ? {} : { help: 'At the lowest values: a shelf' });
  add(0x0423 + b, s14, `veq.gain${b}`, 'vca', `${name} EQ`, `${L}GAIN`);
}
add(0x041e, u7, 'veq.q', 'vca', 'EQ in the list only', 'EQ Q', { help: 'The manual\'s NRPN list has it, its display pages do not' });

const ENV = [['attack', 'ATTACK', 0x08c0], ['hold', 'HOLD', 0x08c8], ['decay', 'DECAY', 0x08d0], ['sustain', 'SUSTAIN', 0x08d8], ['release', 'RELEASE', 0x08e0]];
export const envGroup = (i) => ['E1: VCA 1', 'E2: VCA 2', 'E3: filter 1', 'E4: filter 2', 'E5', 'E6'][i];
for (const i of up(6)) for (const [key, label, nrpn] of ENV) add(nrpn + i, u7, `env${i + 1}.${key}`, 'env', envGroup(i), label, key === 'release' ? { help: 'Values near 0 can click' } : {});
for (const i of up(3)) {
  const G = `LFO ${i + 1}`, at = (nrpn, key, label, more) => add(nrpn + i, u7, `lfo${i + 1}.${key}`, 'lfo', G, label, more);
  at(0x0890, 'wave', 'WAVEFORM', { help: 'Sine, triangle, sawtooth, rectangle, random' }); at(0x0880, 'rate', 'LFORATE', { help: 'The lowest values are notes, 4/1 to 1/32' });
  at(0x0888, 'depth', 'DEPTH'); at(0x0898, 'phase', 'PHASE', { help: '0: runs freely' });
}
for (const i of up(32)) {
  const G = `Node ${two(i)}`;
  add(0x0620 + i, u7, `mod${i + 1}.source`, 'mod', G, 'Source', list(SOURCES)); add(0x0660 + i, u7, `mod${i + 1}.target`, 'mod', G, 'Target', list(TARGETS)); add(0x06a0 + i, s14, `mod${i + 1}.depth`, 'mod', G, 'Depth', NUMBER);
}
for (const i of up(8)) {
  const G = `Global ${two(i)}`;
  add(0x0700 + i, u7, `gmod${i + 1}.source`, 'gmod', G, 'Source', NUMBER); add(0x0720 + i, u7, `gmod${i + 1}.target`, 'gmod', G, 'Target', list(GLOBAL_TARGETS)); add(0x0740 + i, s14, `gmod${i + 1}.depth`, 'gmod', G, 'Depth', NUMBER);
}

// ------------------------------------------------------------------ playing, bus, organ
add(0x040c, s7, 'bend.down', 'play', 'Pitch bend', 'BendDn', { unit: ' st', ...NUMBER }); add(0x040b, s7, 'bend.up', 'play', 'Pitch bend', 'BendUp', { unit: ' st', ...NUMBER });
add(0x0458, u7, 'mono.mode', 'play', 'Mono and glide', 'MonoMd', list(['Poly', 'Last', 'High', 'Low'])); add(0x0459, u7, 'mono.trigger', 'play', 'Mono and glide', 'MonoTrg', list(['Legto', 'Retrg', 'Reset']));
add(0x0451, u7, 'glide.mode', 'play', 'Mono and glide', 'GlMode', list(['OFF', 'Legto', 'ALL'])); add(0x0454, u7, 'glide.down', 'play', 'Mono and glide', 'GlideDn'); add(0x0453, u7, 'glide.up', 'play', 'Mono and glide', 'GlideUp');
add(0x0455, u7, 'glide.quantize', 'play', 'Mono and glide', 'GlideQz', { help: 'Glides in steps' });
add(0x040d, u7, 'part.volume', 'bus', 'Bus', 'VOLUME', { help: 'Volume of the part' }); add(0x0469, u7, 'limit.hard', 'bus', 'Bus', 'LIMHARD', { help: 'Drives the bus into saturation' });
add(0x046a, u7, 'limit.gain', 'bus', 'Bus', 'Limit Gain', { help: 'In the manual\'s NRPN list only' }); add(0x046b, s14, 'bus.trim', 'bus', 'Bus', 'BUSTRIM');
add(0x046d, u7, 'bus.main', 'bus', 'Bus', 'TOMAIN', { help: '0: silent at the main output' }); add(0x046e, u7, 'bus.aux', 'bus', 'Bus', 'TOAUX');
add(0x046c, u7, 'bus.direct', 'bus', 'Bus', 'DIRECTIN', { help: 'Gain of the audio inputs. 0: muted' });
add(0x0441, u7, 'master.volume', 'bus', 'Whole unit', 'Master Volume', { help: 'Not sent with a whole sound' });
for (const [i, f] of ['16\'', '5 1/3\'', '8\'', '4\'', '2 2/3\'', '2\'', '1 3/5\'', '1 1/3\'', '1\''].entries()) add(0x0481 + i, u7, `organ.bar${i + 1}`, 'organ', 'Footages', f, { control: 'fader' });
add(0x0480, u7, 'organ.volume', 'organ', 'Organ', 'Volume');
for (const [nrpn, key, label] of [[0x0490, 'soft', 'Soft volume'], [0x0491, 'hard', 'Hard volume'], [0x0492, 'short', 'Short time'], [0x0493, 'long', 'Long time'], [0x0494, 'clickvol', 'Click volume'], [0x0495, 'percrelease', 'Perc release'],
  [0x0496, 'perchard', 'Perc hard'], [0x0497, 'perclong', 'Perc long'], [0x0498, 'click', 'Click'], [0x0499, 'percussion', 'Percussion']]) add(nrpn, u7, `organ.${key}`, 'organ', 'Click and percussion', label);

// ------------------------------------------------------------------ effects
const wet = (nrpn, S, help = 'Balance of effect and dry sound') => add(nrpn, u7, `${S}.wet`, S, WET[S], 'WET', { help });
const WET = { dis: 'Distortion', dly: 'Delay', phs: 'Phaser', les: 'Leslie', chr: 'Chorus', rev: 'Reverb' };
/** An EQ of the effects: type, frequency, Q and gain; q: null where the listing has no number for it. */
const eq = (S, G, key, freq, type, q, gain) => {
  add(type, u7, `${key}.type`, S, G, 'TYPE', list(EQ_TYPES)); add(freq, u7, `${key}.freq`, S, G, 'FREQ'); if (q) add(q, u7, `${key}.q`, S, G, 'Q');
  add(gain, s14, `${key}.gain`, S, G, 'GAIN', { help: 'For peak and shelf only' });
};
add(0x0507, u7, 'dis.pre', 'dis', WET.dis, 'PREGAIN'); add(0x0508, s14, 'dis.post', 'dis', WET.dis, 'PSTGAIN'); wet(0x0504, 'dis');
add(0x0505, u7, 'dis.drive', 'dis', 'In the list only', 'DIS Drive', { help: 'The manual\'s NRPN list has it, its display pages do not' }); add(0x0506, u7, 'dis.type', 'dis', 'In the list only', 'DIS Type', { ...NUMBER, help: 'The manual\'s NRPN list has it, its display pages do not' });
eq('dis', 'Distortion EQ', 'diseq', 0x0500, 0x0501, 0x0502, 0x0503);
add(0x0511, u14, 'dly.time', 'dly', WET.dly, 'DLYTIM', { ...NUMBER, help: 'Notes at the lowest values, then pitches, then milliseconds. The unit shows which' }); add(0x0513, u14, 'dly.feedback', 'dly', WET.dly, 'DLYFBK', { max: 255 });
add(0x0515, u14, 'dly.spread', 'dly', WET.dly, 'SPREAD', { max: 255, help: '0: mono' }); add(0x0512, u14, 'dly.pre', 'dly', WET.dly, 'PDLYTIM', { ...NUMBER, help: 'Notes at the lowest values, then milliseconds' }); wet(0x0510, 'dly');
add(0x0516, u7, 'dly.rate', 'dly', WET.dly, 'DLYRATE', { help: 'The lowest values are notes' }); add(0x0517, u14, 'dly.depth', 'dly', WET.dly, 'LFODPTH', { max: 255 });
eq('dly', 'Delay EQ', 'dlyeq', 0x0518, 0x0519, 0x051a, 0x051b); eq('dly', 'Feedback EQ', 'fbeq', 0x051c, 0x051d, null, 0x051f);
const u = (S, rows) => { for (const [nrpn, key, label, help] of rows) add(nrpn, u7, `${S}.${key}`, S, WET[S], label, help ? { help } : {}); };
u('phs', [[0x0551, 'rate', 'PHSRATE', 'Notes at the lowest values, then off, then free speeds'], [0x0554, 'low', 'PHSLOFR', 'With the rate off: moves the phaser by hand'], [0x0555, 'high', 'PHSHIFR'], [0x0552, 'width', 'WIDTH'], [0x0553, 'feedback', 'PHSFBK']]); wet(0x0550, 'phs');
u('les', [[0x0561, 'xover', 'XOVER', 'Where bass and treble speaker meet'], [0x0562, 'speed', 'SLWFST', '0: slow. 127: fast']]); wet(0x0560, 'les');
for (const [k, name, a] of [['lo', 'Bass speaker', 0], ['hi', 'Treble speaker', 1]]) {
  const L = k.toUpperCase(), s = (nrpn, key, label, help) => add(nrpn, u7, `les.${key}${k}`, 'les', name, `${label}${L}`, { help });
  s(0x0566 + 4 * a, 'gain', 'GAIN'); s(0x0564 + 4 * a, 'slow', 'SLRT', 'Slow speed'); s(0x0565 + 4 * a, 'fast', a ? 'FSTR' : 'FSTRT', 'Fast speed'); s(0x0563 + 4 * a, 'width', 'WIDTH');
  s(0x056b + a, 'on', 'VELON', 'How fast it speeds up'); s(0x056d + a, 'off', 'VELOFF', 'How fast it slows down');
}
u('chr', [[0x0544, 'rate', 'CHRRATE', 'The lowest values are notes'], [0x0542, 'depth', 'DEPTH'], [0x0541, 'delay', 'DELAY'], [0x0545, 'damp', 'CHRDAMP', 'Takes away highs'], [0x0546, 'width', 'WIDTH'], [0x0543, 'feedback', 'CHR Feedbck', 'In the manual\'s NRPN list only']]); wet(0x0540, 'chr');
u('rev', [[0x0531, 'size', 'ROOMSIZ'], [0x0532, 'damp', 'REVDAMP', 'Takes away highs'], [0x0534, 'feedback', 'REVFBK'], [0x0533, 'width', 'WIDTH']]); add(0x0535, u14, 'rev.pre', 'rev', WET.rev, 'PDELAY', NUMBER); wet(0x0530, 'rev');
eq('rev', 'Reverb EQ', 'reveq', 0x0536, 0x0537, 0x0538, 0x0539);
eq('eq', 'Post EQ', 'posteq', 0x0528, 0x0529, 0x052a, 0x052b); add(0x052c, u7, 'fx.wet', 'eq', 'All effects', 'FX Wet', { help: '63: every effect as it is set' });

export const SECTIONS = [['play', 'PLAY'], ['vco1', 'VCO1'], ['vco2', 'VCO2'], ['vco3', 'VCO3'], ['noise', 'NOISE'], ['flt1', 'FLT1'], ['flt2', 'FLT2'], ['str', 'STR'], ['vca', 'VCA'], ['env', 'ENV'], ['lfo', 'LFO'],
  ['mod', 'MOD'], ['gmod', 'GMOD'], ['bus', 'BUS'], ['organ', 'ORGAN'], ['dis', 'DIS'], ['dly', 'DLY'], ['phs', 'PHS'], ['les', 'LES'], ['chr', 'CHR'], ['rev', 'REV'], ['eq', 'EQ']];

/** Ranges of the editor. "14 Bit signed" values: the manual shows -255 for a cutoff and states -127 to 127 for WET; -255 to 255 is taken for the others. */
const RANGE = { u7: [0, 127], s7: [-64, 63], u14: [0, 16383], s14: [-255, 255] };
export const PARAMS = LIST.map((p, i) => ({ ...p, offset: 2 * i, size: 2, signed: true, ...(p.options ? {} : { min: p.min ?? RANGE[p.type][0], max: p.max ?? RANGE[p.type][1] }) }));
export const SIZE = 2 * PARAMS.length;
export const BY_KEY = new Map(PARAMS.map((p) => [p.key, p]));
export const BY_NRPN = new Map(PARAMS.map((p) => [p.nrpn, p]));
