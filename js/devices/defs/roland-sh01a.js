// Roland SH-01A (operating system 1.08): a patch as controllers and as a backup file, patterns as backup files.
// docs/devices/roland-sh01a.md. The values of a patch are those of the unit, 0-255; a controller moves them in steps of 2.
import { table, controlObject, fileObject, fileButtons, filesOf, airDef, transport, chooser, programOf, upTo, linesOf, partsOf, line, put, get, list, onOff, signed } from './roland-air-control.js';
import { notePattern } from './roland-air-notes.js';
import { sh01aTranslator } from './roland-sh01a-translate.js';

const UNIT = 'SH-01A', G = { lfo: 'MODULATOR', vco: 'VCO', mix: 'SOURCE MIXER', vcf: 'VCF', vca: 'VCA', env: 'ENV', ctl: 'CONTROLLER', porta: 'PORTAMENTO', mode: 'Voices', chord: 'Chord', unit: 'Unit' };
// [name in a file, label, card, range, first, help, controller, more], in the order of a file
const PATCH_ROWS = [
  ['LfoRate', 'LFO RATE', G.lfo, 255, 128, 'The speed of the modulator.', 3], ['LfoMode', 'LFO.M', G.lfo, list('OrG', 'Adv'), 0, 'The LFO mode of the menu, with the words of its display.', 79],
  ['LfoWaveform', 'WAVEFORM', G.lfo, list('Sawtooth', 'Reverse sawtooth', 'Triangle', 'Square', 'RANDOM', 'NOISE'), 2, 'The waveform of the modulator.', 12], ['VcoModDepth', 'MOD', G.vco, 255, 0, 'How far the modulator moves the pitch.', 13],
  ['VcoRange', 'RANGE', G.vco, list('64\'', '32\'', '16\'', '8\'', '4\'', '2\''), 3, 'The octave of the oscillator.', 14], ['VcoPulseWidth', 'PULSE WIDTH', G.vco, 255, 0, 'The pulse width, or the amount of its modulation.', 15],
  ['VcoPwmSource', 'PWM source', G.vco, list('MAN', 'LFO', 'ENV'), 0, 'What moves the pulse width.', 16],
  ['MixPwmLevel', 'Pulse', G.mix, 255, 0, 'The level of the pulse wave.', 19], ['MixSawLevel', 'Saw', G.mix, 255, 255, 'The level of the sawtooth wave.', 20], ['MixSubLevel', 'SUB OSC', G.mix, 255, 0, 'The level of the sub oscillator.', 21],
  ['MixSubType', 'SUB OSC type', G.mix, list('2 octaves down', '1 octave down', '2 octaves down, narrow'), 1, 'The pitch and the pulse of the sub oscillator.', 22], ['MixNoiseLevel', 'NOISE', G.mix, 255, 0, 'The level of the noise.', 23],
  ['VcfCutoff', 'FREQ', G.vcf, 255, 200, 'The brightness of the filter.', 74], ['VcfResonance', 'RES', G.vcf, 255, 0, 'The peak at the cutoff frequency.', 71], ['VcfEnvDepth', 'ENV', G.vcf, 255, 0, 'How far the envelope moves the filter.', 24],
  ['VcfModDepth', 'MOD', G.vcf, 255, 0, 'How far the modulator moves the filter.', 25], ['VcfKeyFollow', 'KYBD', G.vcf, 255, 0, 'How far the filter follows the keys.', 26],
  ['VcaEnvMode', 'VCA', G.vca, list('GATE', 'ENV'), 1, 'What opens the amplifier: the key or the envelope.', 28], ['EnvTrgMode', 'Trigger', G.env, list('GATE', 'LFO', 'GATE+TRIG'), 2, 'What starts the envelope.', 29],
  ['EnvAttack', 'ATTACK', G.env, 255, 0, 'How slowly the sound starts.', 73], ['EnvDecay', 'DECAY', G.env, 255, 128, 'How long the sound falls to the sustain level.', 75], ['EnvSustain', 'SUSTAIN', G.env, 255, 255, 'The level while you hold the key.', 30], ['EnvRelease', 'RELEASE', G.env, 255, 60, 'How long the sound ends after you let go.', 72],
  ['AsgnMode', 'Mode', G.mode, list('MONO', 'UNISON', 'POLY', 'CHORD'), 0, 'How the four voices play.', 80],
  ['BendDepthVco', 'BENDER VCO', G.ctl, 240, 40, 'How far the bender moves the pitch.', 18], ['BendDepthVcf', 'BENDER VCF', G.ctl, 255, 0, 'How far the bender moves the filter.', 27], ['ModDepth', 'LFO MOD', G.ctl, 255, 0, 'How far the modulation control moves the pitch.', 17],
  ['PortamentoMode', 'Mode', G.porta, list('ON', 'AUTO', 'OFF'), 2, 'AUTO: only notes you play tied glide.', 31], ['PortamentoTime', 'TIME', G.porta, 255, 0, 'How long a glide takes.', 5], ['NoiseMode', 'nS.Md', G.mix, list('OrG', 'vArI'), 0, 'The noise mode of the menu, with the words of its display.', 78],
];
const PATCH = table([
  ...PATCH_ROWS.map(([key, label, group, what, first, help, cc, more]) => [key, label, group, what, first, help, { cc, ...(what === 240 ? { how: 'wide' } : {}), ...more }]),
  ...[2, 3, 4].flatMap((n) => [[`SW${n}`, `Voice ${n}`, G.chord, onOff, 0, 'The voice plays in the chord.', { cc: 79 + n }], [`SHIFT${n}`, `Voice ${n} shift`, G.chord, 12, 0, 'Semitones from the key you play.', { min: -12, cc: 83 + n, how: 'centre', format: signed }]]),
]);
/** A value the file leaves out is 0 in the unit, and a value out of range is limited. */
const readPatch = (text) => {
  const d = PATCH.init(Object.fromEntries(PATCH.params.map((p) => [p.key, 0])));
  for (const [name, value] of linesOf(text)) { const n = /^AsgnChord (\d)$/.exec(name)?.[1]; if (n) { const s = partsOf(value); put(PATCH, d, `SW${n}`, s.SW?.[0]); put(PATCH, d, `SHIFT${n}`, s.SHIFT?.[0]); } else put(PATCH, d, name, value); }
  return d;
};
const writePatch = (d) => PATCH_ROWS.map(([k]) => line(k, get(PATCH, d, k))).join('') + [2, 3, 4].map((n) => line(`AsgnChord ${n}`, `SW=${get(PATCH, d, `SW${n}`)},SHIFT=${get(PATCH, d, `SHIFT${n}`)}`)).join('');
const PATTERN = notePattern({ steps: 100, voices: 4, scales: ['1/4', '1/8', '1/16', '1/32', '1/4 triplet', '1/8 triplet', '1/16 triplet'], scale: 2, last: 100, part: 25 });
const TUNE = table([
  ['tune', 'tUnE', G.unit, 63, 0, 'The pitch of the whole unit. 0 is the middle.', { min: -64, cc: 76, how: 'centre', format: signed }],
  ['transpose', 'TRANSPOSE', G.unit, { options: [[-1, 'L'], [0, 'M'], [1, 'H']] }, 0, 'An octave down or up.', { min: -1, cc: 77, how: 'centre' }],
]);

// ------------------------------------------------------------------ the pages
const two = (n) => String(n).padStart(2, '0'), PLACE = [['Bank', 1, 8], ['Number', 1, 8]];
const KINDS = {
  patch: { what: 'patch', is: (t) => /^\s*LfoRate\s*=/m.test(t) && /^VcfCutoff\s*=/m.test(t), read: readPatch, write: writePatch, numbers: PLACE, file: (b, n) => `SH01A_PATCH${b}_${two(n)}.PRM` },
  pattern: { what: 'pattern', is: (t) => /^STEP 1\s*=\s*REST=/m.test(t) && !/GATE=/.test(t), read: PATTERN.read, write: PATTERN.write, numbers: PLACE, file: (b, n) => `SH01A_PTN${b}_${two(n)}.PRM` },
};
const PAGE = { patch: 'Patch', pattern: 'Pattern', unit: 'Unit' }, CARDS = [G.lfo, G.vco, G.mix, G.vcf, G.vca, G.env, G.ctl, G.porta, G.mode, G.chord];
const chordOnly = (p) => (p.group === G.chord ? { ...p, dynamic: (d) => ({ hidden: get(PATCH, d, 'AsgnMode') !== 3 }) } : p);
const PATCHES = chooser(UNIT, 'Patch', upTo(64).map((i) => [i, `${(i >> 3) + 1}-${(i & 7) + 1}`]), programOf, 'With CCMd on the unit then sends all controls of the patch.');
const patchPage = controlObject(UNIT, PATCH, {
  key: 'patch', page: PAGE.patch, icon: '◆', label: 'Patch', layout: CARDS.map((group) => ({ group })), actions: [...transport(UNIT), PATCHES, ...fileButtons(UNIT, KINDS.patch)],
  note: 'The controls of the unit move this page too. To read a patch, set CCMd to On in the menu of the unit, then use Patch…: the unit sends all controls of the patch. No program can store a patch: use a backup file, or the unit.',
  generator: { exclude: [G.ctl, G.mode, G.chord], parts: CARDS.map((g) => ({ key: g, label: g, groups: [g] })) }, ...sh01aTranslator(PATCH),
});
patchPage.params = patchPage.params.map(chordOnly);
const pages = [
  patchPage,
  fileObject(UNIT, KINDS.pattern, { key: 'pattern', page: PAGE.pattern, icon: '▦', label: 'Pattern', ...PATTERN.page, note: 'Backup files only: the unit has no message for its patterns. Disk mode: hold [MENU] at power on. Put a saved file into RESTORE, folder PATTERN, eject the drive, then press [MENU].' }),
  controlObject(UNIT, TUNE, { key: 'unit', page: PAGE.unit, icon: '⚙', label: 'Unit', layout: [{ group: G.unit }], generator: false, mainlib: false }),
];

export default airDef({
  unit: UNIT, pages, programs: 64, extra: { 1: 'Modulation', 11: 'Expression', 64: 'Hold', 65: 'Portamento' },
  coverage: 'Plays every value of a patch with controllers, both ways. Selects a patch. Opens and saves patches and 100 step patterns as backup files. Checked with its own OS 1.08 in an emulator, not on hardware.',
  ports: { input: /SH-?01A/i, output: /SH-?01A/i },
  unitSetup: [
    { name: 'CH', value: 'the channel chosen here', where: '[MENU], then [4]. Turn [TEMPO/VALUE] to CH, press [1], turn the knob', need: 'notes and controllers in both directions.', more: '[MENU] leaves the menu. It also has "SYnC". Auto, Midi or USb is right for Play and Stop from here.' },
    { name: 'CCMd', value: 'On', where: 'the same menu as CH', need: 'the Patch page to show the patch that you select.', more: 'CC Output Mode. On: the unit sends all controls of a patch when you select it. Off: only the controls you move.' },
  ],
  files: filesOf(UNIT, KINDS, (k) => PAGE[k]),
  midiNotes: ['Controllers 1 modulation, 11 expression, 64 hold, 65 portamento, and pitch bend.', 'A controller has 0-127. The unit has 0-255, so a control moves in steps of 2 over MIDI. A backup file keeps every step.'],
  _test: { PATCH, PATTERN, TUNE, KINDS, PATCH_ROWS },
});
