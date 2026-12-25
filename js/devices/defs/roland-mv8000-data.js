// The patch file of the Roland MV-8000 and MV-8800: where each value of a patch stands, and its texts. Read from the units' own
// operating systems (parameter tables, writer and reader of the file, screens). docs/devices/roland-mv-8000.md.
//
// A field: [bit from the start of its block, bits, added to the shown value, lowest, highest, first value].
export const COMMON = {
  cat: [84, 7, 0, 0, 127, 0], level: [91, 7, 0, 0, 127, 127], pan: [98, 7, 64, -63, 63, 0], priority: [105, 1, 0, 0, 1, 0], coarse: [110, 7, 64, -48, 48, 0], fine: [117, 7, 64, -50, 50, 0],
  feel: [124, 7, 0, 0, 127, 0], mono: [131, 1, 0, 0, 1, 0], legato: [132, 1, 0, 0, 1, 0], retrig: [133, 1, 0, 0, 1, 0], porta: [134, 1, 0, 0, 1, 0], portaMode: [135, 1, 0, 0, 1, 0],
  portaType: [136, 1, 0, 0, 1, 0], portaStart: [137, 1, 0, 0, 1, 0], portaTime: [138, 7, 0, 0, 127, 20], cutoff: [145, 7, 64, -63, 63, 0], reso: [152, 7, 64, -63, 63, 0], attack: [159, 7, 64, -63, 63, 0],
  release: [166, 7, 64, -63, 63, 0], velo: [173, 7, 64, -63, 63, 0], smtBy: [180, 3, 0, 0, 4, 0], smtSens: [183, 7, 64, -63, 63, 0], cc: [190, 7, 0, 0, 119, 2], bendUp: [197, 6, 0, 0, 48, 2],
  bendDown: [203, 7, 64, -48, 0, -2], bendCutoff: [210, 7, 64, -63, 63, 0], bendLevel: [217, 7, 64, -63, 63, 0], aftPitch: [224, 7, 64, -48, 48, 0], aftCutoff: [231, 7, 64, -63, 63, 0], aftLevel: [238, 7, 64, -63, 63, 0],
  aftRate: [245, 7, 64, -63, 63, 0], aftLfoPitch: [252, 7, 64, -63, 63, 10], aftLfoFilter: [259, 7, 64, -63, 63, 0], aftLfoAmp: [266, 7, 64, -63, 63, 0], modRate: [273, 7, 64, -63, 63, 0], modLfoPitch: [280, 7, 64, -63, 63, 10],
  modLfoFilter: [287, 7, 64, -63, 63, 0], modLfoAmp: [294, 7, 64, -63, 63, 0], ctlPitch: [301, 7, 64, -48, 48, 0], ctlCutoff: [308, 7, 64, -63, 63, 0], ctlLevel: [315, 7, 64, -63, 63, 0], ctlRate: [322, 7, 64, -63, 63, 0],
  ctlLfoPitch: [329, 7, 64, -63, 63, 0], ctlLfoFilter: [336, 7, 64, -63, 63, 0], ctlLfoAmp: [343, 7, 64, -63, 63, 0],
};
export const PARTIAL = {
  cat: [84, 7, 0, 0, 127, 0], level: [91, 7, 0, 0, 127, 127], pan: [98, 7, 64, -63, 63, 0], out: [105, 5, 0, 1, 17, 1], dry: [110, 7, 0, 0, 127, 127], cho: [117, 7, 0, 0, 127, 100],
  rev: [124, 7, 0, 0, 127, 100], coarse: [131, 7, 64, -48, 48, 0], fine: [138, 7, 64, -50, 50, 0], smtVelo: [145, 1, 0, 0, 1, 1], assign: [146, 1, 0, 0, 1, 0], group: [147, 5, 0, 0, 31, 0],
  oneShot: [152, 1, 0, 0, 1, 0], fType: [993, 4, 0, 0, 3, 0], cutoff: [997, 7, 0, 0, 127, 127], reso: [1004, 7, 0, 0, 127, 0], fCurve: [1011, 2, 0, 0, 3, 1], fSens: [1013, 7, 64, -63, 63, 0],
  fSensA: [1020, 7, 64, -63, 63, 0], fSensR: [1027, 7, 64, -63, 63, 0], fSensDepth: [1034, 7, 64, -63, 63, 0], fL1: [1041, 7, 0, 0, 127, 127], fL2: [1048, 7, 0, 0, 127, 127], fL3: [1055, 7, 0, 0, 127, 127],
  fL4: [1062, 7, 0, 0, 127, 0], fT1: [1069, 8, 0, 0, 127, 0], fT2: [1077, 8, 0, 0, 127, 10], fT3: [1085, 8, 0, 0, 127, 10], fT4: [1093, 8, 0, 0, 127, 0], fDepth: [1101, 7, 64, -63, 63, 0],
  pDepth: [1108, 7, 64, -63, 63, 0], fKey: [1115, 7, 0, 21, 116, 60], fTimeKF: [1122, 7, 64, -63, 63, 0], fCutKF: [1129, 7, 64, -63, 63, 0], aCurve: [1136, 2, 0, 0, 3, 1], aSens: [1138, 7, 64, -63, 63, 0],
  aSensA: [1145, 7, 64, -63, 63, 0], aSensR: [1152, 7, 64, -63, 63, 0], aL1: [1159, 7, 0, 0, 127, 127], aL2: [1166, 7, 0, 0, 127, 127], aL3: [1173, 7, 0, 0, 127, 127], aT1: [1180, 8, 0, 0, 127, 0],
  aT2: [1188, 8, 0, 0, 127, 10], aT3: [1196, 8, 0, 0, 127, 10], aT4: [1204, 8, 0, 0, 127, 10], aKey: [1212, 7, 0, 21, 116, 60], aTimeKF: [1219, 7, 64, -63, 63, 0], aLevelKF: [1226, 7, 64, -63, 63, 0],
  lWave: [1233, 3, 0, 0, 7, 0], lRate: [1236, 8, 0, 0, 149, 102], lDetune: [1244, 7, 0, 0, 127, 0], lSync: [1251, 1, 0, 0, 1, 0], lDelay: [1252, 7, 0, 0, 127, 0], lDelayKF: [1259, 7, 64, -63, 63, 0],
  lPitch: [1266, 7, 64, -63, 63, 0], lFilter: [1273, 7, 64, -63, 63, 0], lAmp: [1280, 7, 64, -63, 63, 0], lPan: [1287, 7, 64, -63, 63, 0],
};
/** The points are 32 bits wide, but the units read only 25 of them. */
export const LAYER = {
  smp: [153, 16, 0, 0, 9999, 0], on: [169, 1, 0, 0, 1, 0], stereo: [170, 1, 0, 0, 1, 0], kf: [171, 6, 32, -16, 16, 0], level: [177, 7, 0, 0, 127, 127], pan: [184, 7, 64, -32, 38, 0],
  coarse: [191, 7, 64, -48, 48, 0], fine: [198, 7, 64, -50, 50, 0], low: [205, 7, 0, 1, 126, 1], lowFade: [212, 7, 0, 0, 125, 0], high: [219, 7, 0, 2, 127, 127], highFade: [226, 7, 0, 0, 125, 0],
  start: [233, 32, 0, 0, 33554431, 0], startFine: [265, 8, 0, 0, 255, 0], loop: [273, 32, 0, 0, 33554431, 0], loopFine: [305, 8, 0, 0, 255, 0], end: [313, 32, 0, 0, 33554431, 0], endFine: [345, 8, 0, 0, 255, 0],
  mode: [353, 3, 0, 0, 4, 1], tune: [356, 7, 64, -50, 50, 0],
};


export const CATEGORIES = 'No assign,AC.Piano,EL.Piano,Keyboards,Bell,Mallet,Organ,Accordion,Harmonica,AC.Guitar,EL.Guitar,DIST.Guitar,Bass,Synth Bass,Strings,Orchestra,Hit&Stab,Wind,Flute,AC.Brass,Synth Brass,Sax,Hard Lead,Soft Lead,Techno Synth,Pulsating,Synth FX,Other Synth,Bright Pad,Soft Pad,Vox,Plucked,Ethnic,Fretted,Percussion,Sound FX,Beat&Groove,Drums,Combination,S-7x0,AKAI'.split(',');
export const OUTPUTS = 'Mix,Aux1,Aux2,Aux3,Aux4,Mlt1,Mlt2,Mlt3,Mlt4,Mlt5,Mlt6,Mlt7,Mlt8,M1/2,M3/4,M5/6,M7/8'.split(',');
/** The LFO rates 128 to 149. */
export const RATE_NOTES = '1/64T,1/64,1/32T,1/32,1/16T,1/32.,1/16,1/8T,1/16.,1/8,1/4T,1/8.,1/4,1/2T,1/4.,1/2,1/1T,1/2.,1/1,2/1T,1/1.,2/1'.split(',');
const pan = (v) => (v ? `${v < 0 ? 'L' : 'R'}${Math.abs(v)}` : '0'), signed = (v) => (v > 0 ? `+${v}` : String(v)), NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteText = (v) => `${NOTES[v % 12]}${Math.floor(v / 12) - 1}`;
const list = (names, first = 0) => ({ options: (Array.isArray(names) ? names : names.split(',')).map((n, i) => [i + first, n]), control: 'select' });
const onOff = { options: [[0, 'Off'], [1, 'On']], control: 'switch' }, P = { format: signed }, category = list(CATEGORIES), curve = list('1,2,3,4');
const layerPan = (v) => ['Random', 'Key-', 'Key+', 'LFO-', 'LFO+', 'Alternate'][v - 33] ?? pan(v);

/** [key, label, group, help, more]. The ranges and the first values come from the tables above. */
export const COMMON_TEXT = [
  ['cat', 'Category', 'Patch', 'The kind of sound. The patch library of the unit sorts by it.', category],
  ['priority', 'Voice Priority', 'Patch', 'The notes that stay when the voices run out: the last or the loudest.', list('Last,Loud')],
  ['coarse', 'Coarse Tune', 'Patch', 'The pitch in semitones.', P], ['fine', 'Fine Tune', 'Patch', 'The pitch in cents.', P],
  ['feel', 'Analog Feel', 'Patch', 'Small random changes of pitch and level, as in an analog synthesizer.'],
  ['mono', 'Mono', 'Mono and portamento', 'On: one note at a time.', onOff], ['legato', 'Legato', 'Mono and portamento', 'On, with Mono: a new note under a held note changes the pitch only.', onOff],
  ['retrig', 'Legato Retrigger', 'Mono and portamento', 'On, with Legato: the sample starts again with each note.', onOff],
  ['porta', 'Portamento', 'Mono and portamento', 'The pitch glides from note to note.', onOff], ['portaMode', 'Portamento Mode', 'Mono and portamento', 'Normal: always. Legato: only under a held note.', list('Normal,Legato')],
  ['portaType', 'Portamento Type', 'Mono and portamento', 'Rate: a wide step takes longer. Time: every step takes the same time.', list('Rate,Time')],
  ['portaStart', 'Portamento Start', 'Mono and portamento', 'A note during a glide starts at the pitch now, or at the last note.', list('Pitch,Note')], ['portaTime', 'Portamento Time', 'Mono and portamento', 'The time of the glide.'],
  ['cutoff', 'Cutoff Offset', 'Offsets', 'Added to the cutoff of every partial.', P], ['reso', 'Resonance Offset', 'Offsets', 'Added to the resonance of every partial.', P], ['attack', 'Attack Offset', 'Offsets', 'Added to the attack of every partial.', P],
  ['release', 'Release Offset', 'Offsets', 'Added to the release of every partial.', P], ['velo', 'Velocity Sens Offset', 'Offsets', 'Added to the velocity sensitivity of every partial.', P],
  ['smtBy', 'SMT Control', 'SMT control', 'What moves through the velocity ranges of the four samples of a partial, beside the velocity.', list('Off,Bend,After Touch,Modulation,Control Change')], ['smtSens', 'SMT Control Sens', 'SMT control', 'How far it moves.', P],
  ['bendUp', 'Bend Range Up', 'Bend', 'Semitones with the bender at the right.', P], ['bendDown', 'Bend Range Down', 'Bend', 'Semitones with the bender at the left.', P],
  ['bendCutoff', 'Bend Filter', 'Bend', 'How far the bender moves the cutoff.', P], ['bendLevel', 'Bend Amplifier', 'Bend', 'How far the bender moves the level.', P],
  ...[['aft', 'After Touch', 'Aftertouch', true], ['mod', 'Modulation', 'Modulation', false], ['ctl', 'Control Change', 'Control Change', true]].flatMap(([k, group, what, all]) => [
    ...(k === 'ctl' ? [['cc', 'Control Change No.', group, 'The controller that this card uses.', { control: 'cc' }]] : []),
    ...(all ? [[`${k}Pitch`, `${what} Pitch`, group, `How far it moves the pitch, in semitones.`, P], [`${k}Cutoff`, `${what} Filter`, group, 'How far it moves the cutoff.', P], [`${k}Level`, `${what} Amplifier`, group, 'How far it moves the level.', P]] : []),
    [`${k}Rate`, `${what} LFO Rate`, group, 'How far it moves the speed of the LFO.', P], [`${k}LfoPitch`, `${what} LFO Pitch`, group, 'The vibrato it adds.', P],
    [`${k}LfoFilter`, `${what} LFO Filter`, group, 'The change of the cutoff by the LFO that it adds.', P], [`${k}LfoAmp`, `${what} LFO Amplifier`, group, 'The tremolo it adds.', P]]),
  ['level', 'Patch Level', 'Not on the screens', 'The level of the patch.'], ['pan', 'Patch Pan', 'Not on the screens', 'The place of the patch, left to right.', { format: pan }],
];
/** Per partial: [key, label, group, help, more, section]. */
export const PARTIAL_TEXT = [
  ...[['cat', 'Partial Category', 'The kind of sound.', category], ['level', 'Partial Level', 'The level of the partial.'], ['pan', 'Partial Pan', 'The place of the partial, left to right.', { format: pan }],
    ['coarse', 'Partial Coarse Tune', 'The pitch in semitones.', P], ['fine', 'Partial Fine Tune', 'The pitch in cents.', P], ['assign', 'Assign Type', 'Mult: the same key can sound more than once. Sngl: a new note ends the old one.', list('Mult,Sngl')],
    ['group', 'Exclusive Group', 'Partials of the same group stop each other, as an open and a closed hi-hat do.', { ...list(['Off', ...Array.from({ length: 31 }, (_, i) => String(i + 1))]) }],
    ['oneShot', 'One Shot Mode', 'On: the sample plays to its end, however short the note is.', onOff], ['smtVelo', 'SMT Velocity Control', 'On: the velocity ranges of the four samples count.', onOff]].map(([k, l, h, m]) => [k, l, 'Partial', h, m, 'partial']),
  ...[['out', 'Output', 'Where the partial goes.', list(OUTPUTS, 1)], ['cho', 'Delay/Chorus Send', 'The amount sent to the delay or chorus.'], ['rev', 'Reverb Send', 'The amount sent to the reverb.'], ['dry', 'Dry Level', 'The level beside the two sends. The unit has it on no screen.']].map(([k, l, h, m]) => [k, l, 'Output', h, m, 'partial']),
  ...[['fType', 'Filter Type', 'LPF cuts the high part, HPF the low part. BPF keeps the middle.', list('Off,LPF,BPF,HPF')], ['cutoff', 'Cutoff', 'Where the filter starts to work.'], ['reso', 'Resonance', 'The peak at the cutoff.']].map(([k, l, h, m]) => [k, l, 'Filter', h, m, 'filter']),
  ...[['fCurve', 'Filter Velocity Curve', 'How the velocity works on the filter.', curve], ['fSens', 'Velocity to Cutoff', 'How far the velocity moves the cutoff.', P], ['fSensDepth', 'Velocity to Depth', 'How far the velocity moves the depth of the envelope.', P],
    ['fSensA', 'Velocity to T1', 'How far the velocity moves the attack.', P], ['fSensR', 'Velocity to T4', 'How far the velocity moves the release.', P]].map(([k, l, h, m]) => [k, l, 'Filter velocity', h, m, 'filter']),
  ...[['fT1', 'Filter T1 (A)', 'The time to level 1.'], ['fL1', 'Filter L1', 'The level at the end of the attack.'], ['fT2', 'Filter T2', 'The time to level 2.'], ['fL2', 'Filter L2', 'The second level.'], ['fT3', 'Filter T3 (D)', 'The time to level 3.'],
    ['fL3', 'Filter L3 (S)', 'The level while you hold the key.'], ['fT4', 'Filter T4 (R)', 'The time after the key is up.'], ['fL4', 'Filter L4', 'The last level.'], ['fDepth', 'Envelope to Filter', 'How far the envelope moves the cutoff.', P], ['pDepth', 'Envelope to Pitch', 'How far the envelope moves the pitch.', P]].map(([k, l, h, m]) => [k, l, 'Filter envelope', h, m, 'filter']),
  ...[['fKey', 'Filter KF Point', 'The key where key follow does nothing.', { format: noteText }], ['fCutKF', 'Cutoff KF', 'How far the cutoff follows the keys.', P], ['fTimeKF', 'Filter Time KF', 'How far the times of the envelope follow the keys.', P]].map(([k, l, h, m]) => [k, l, 'Filter key follow', h, m, 'filter']),
  ...[['aCurve', 'Amp Velocity Curve', 'How the velocity works on the level.', curve], ['aSens', 'Velocity to Level', 'How far the velocity moves the level.', P], ['aSensA', 'Velocity to Amp T1', 'How far the velocity moves the attack.', P], ['aSensR', 'Velocity to Amp T4', 'How far the velocity moves the release.', P]].map(([k, l, h, m]) => [k, l, 'Amp velocity', h, m, 'amp']),
  ...[['aT1', 'Amp T1 (A)', 'The time to level 1.'], ['aL1', 'Amp L1', 'The level at the end of the attack.'], ['aT2', 'Amp T2', 'The time to level 2.'], ['aL2', 'Amp L2', 'The second level.'], ['aT3', 'Amp T3 (D)', 'The time to level 3.'], ['aL3', 'Amp L3 (S)', 'The level while you hold the key.'], ['aT4', 'Amp T4 (R)', 'The time to silence after the key is up.']].map(([k, l, h, m]) => [k, l, 'Amp envelope', h, m, 'amp']),
  ...[['aKey', 'Amp KF Point', 'The key where key follow does nothing.', { format: noteText }], ['aLevelKF', 'Level KF', 'How far the level follows the keys.', P], ['aTimeKF', 'Amp Time KF', 'How far the times of the envelope follow the keys.', P]].map(([k, l, h, m]) => [k, l, 'Amp key follow', h, m, 'amp']),
  ...[['lWave', 'Waveform', 'The shape of the LFO.', list('Sine,Triangle,Saw Up,Saw Down,Square,Random,Bend Up,Bend Down')], ['lRate', 'Rate', 'The speed, or a note length at the tempo of the song.', { format: (v) => RATE_NOTES[v - 128] ?? String(v), parse: (t) => { const i = RATE_NOTES.indexOf(t.trim()); return i < 0 ? Number(t) : 128 + i; } }],
    ['lDetune', 'Rate Detune', 'Small changes of the speed for each note.'], ['lSync', 'Key Sync', 'On: the LFO starts again with each note.', onOff], ['lDelay', 'Delay', 'The time before the LFO starts.'], ['lDelayKF', 'Delay KF', 'How far the delay follows the keys.', P]].map(([k, l, h, m]) => [k, l, 'LFO', h, m, 'lfo']),
  ...[['lPitch', 'LFO to Pitch', 'Vibrato.'], ['lFilter', 'LFO to Filter', 'The LFO moves the cutoff.'], ['lAmp', 'LFO to Amplifier', 'Tremolo.'], ['lPan', 'LFO to Pan', 'The LFO moves the sound left and right.']].map(([k, l, h]) => [k, l, 'LFO depth', h, P, 'lfo']),
];
/** Per sample of a partial (SMT 1 to 4): [key, label, help, more]. */
export const LAYER_TEXT = [
  ['smp', 'Sample', 'The sample in the file.', { control: 'select' }], ['on', 'Switch', 'On: the sample plays.', onOff], ['level', 'Level', 'The level of the sample.'], ['pan', 'Pan', 'Left to right. Above R32: random, by key, by LFO, or left and right in turn.', { format: layerPan }],
  ['coarse', 'Coarse', 'The pitch in semitones.', P], ['fine', 'Fine', 'The pitch in cents.', P], ['kf', 'Pitch KF', 'How far the pitch follows the keys. Norm is one semitone for each key.', { format: (v) => ({ 0: 'Off', 8: 'Norm', [-8]: 'Rev' })[v] ?? signed(v) }],
  ['low', 'Velocity Lower', 'The softest note that plays the sample.'], ['lowFade', 'Lower Fade', 'How far the sample fades out below that velocity.'], ['high', 'Velocity Upper', 'The hardest note that plays the sample.'], ['highFade', 'Upper Fade', 'How far the sample fades out above that velocity.'],
  ['mode', 'Loop Mode', 'How the sample plays.', list('Forward,One Shot,Alternate,Rev One Shot,Reverse')], ['tune', 'Loop Tune', 'The pitch of the loop in cents.', P],
  ['start', 'Start Point', 'The first frame that plays.', { control: 'number' }], ['startFine', 'Start Fine', 'The part of a frame, in 256ths.'], ['loop', 'Loop Point', 'The frame where the loop starts.', { control: 'number' }], ['loopFine', 'Loop Fine', 'The part of a frame, in 256ths.'],
  ['end', 'End Point', 'The frame where the sample ends.', { control: 'number' }], ['endFine', 'End Fine', 'The part of a frame, in 256ths.'],
  ['stereo', 'Stereo', 'As the sample itself is. The unit sets it when you choose a sample.', { readOnly: true, ...list('Mono,Stereo') }],
];
/** Values without a meaning in the operating systems: [first bit, bits]. They stay as they are. */
export const UNKNOWN = { common: [[106, 3], [109, 1]], partial: [[1294, 4]] };
