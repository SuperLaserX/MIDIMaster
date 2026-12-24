// The patches of the Roland JP-08, JU-06 and JX-03: every setting, its place, range and value texts, from the operating system
// the three share (1.21). docs/devices/roland-boutique.md says where each comes from. The words on the cards are those of the panels.
//
// A patch is a set of blocks; a value takes two bytes of four bits each. Every model keeps the blocks of all three, and uses its
// own and the two they share.

export const upTo = (n) => Array.from({ length: n }, (_, i) => i);
const names = (...list) => ({ options: list.map((t, v) => [v, t]) });
const FEET = names("64'", "32'", "16'", "8'", "4'", "2'"), ONOFF = names('OFF', 'ON'), POLARITY = { ...names('INVERT', 'NORMAL') };

/** The octave and semitone VCO-2 of the JP-08 plays: the first value of each of the 61 steps from 64' (-36) to 2' (+24). */
const STEP_AT = [0, 3, 5, 8, 10, 13, 15, 17, 20, 22, 25, 27, 29, 35, 40, 45, 50, 55, 60, 65, 70, 75, 80, 85, 89, 97, 103, 109, 115, 121, 127, 134, 140, 146, 152, 158, 164, 170, 175, 180, 185, 190, 195, 200, 205, 210, 215, 220, 224, 228, 230, 233, 235, 238, 240, 242, 245, 247, 250, 252, 254];
export const jpSemitones = (v) => { let i = 0; while (i + 1 < STEP_AT.length && STEP_AT[i + 1] <= v) i++; return i - 36; };
export const jpRangeOf = (semi) => { const i = Math.max(0, Math.min(60, Math.round(semi) + 36)); return i === 60 ? 255 : i ? (STEP_AT[i] + STEP_AT[i + 1] - 1) >> 1 : 0; };
const plus = (v, text = String(Math.abs(v))) => `${v > 0 ? '+' : v < 0 ? '-' : ''}${text}`;
export const jpRangeText = (v) => { const s = jpSemitones(v), oct = Math.round(s / 12), rest = s - 12 * oct; return `${["64'", "32'", "16'", "8'", "4'", "2'"][oct + 3]}${rest ? ` ${plus(rest)}` : ''}`; };
/** Fine tuning in cents: half a cent a step, 120 to 135 are the middle. */
export const cents = (v) => (v < 120 ? (v - 120) / 2 : v > 135 ? (v - 135) / 2 : 0);
export const centsOf = (c) => (Math.abs(c) < 0.25 ? 128 : Math.max(0, Math.min(255, Math.round(c > 0 ? 135 + 2 * c : 120 + 2 * c))));
/** TUNE of the JX-03 in semitones: a sixth of a semitone a step, next to nothing between 120 and 135. */
export const jxSemitones = (v) => (v < 120 ? (v - 120) / 6 : v > 135 ? (v - 135) / 6 : 0);
export const jxTuneOf = (s) => (Math.abs(s) < 0.1 ? 128 : Math.max(0, Math.min(255, Math.round(s > 0 ? 135 + 6 * s : 120 + 6 * s))));
const centsText = (v) => plus(cents(v), Math.abs(cents(v)).toFixed(1)), semiText = (v) => plus(jxSemitones(v), Math.abs(jxSemitones(v)).toFixed(2));

/**
 * One value: [key, label, group, max or its texts, default, help, more]. A number instead of a list: that many reserved values
 * (always 0; the units have no name or use for them).
 */
const env = (k, group) => [[`${k}a`, 'A', group, 255, 0, 'Attack time.'], [`${k}d`, 'D', group, 255, 0, 'Decay time.'], [`${k}s`, 'S', group, 255, 255, 'Sustain level.'], [`${k}r`, 'R', group, 255, 0, 'Release time.']];
const P = { lfo: 'LFO', mod: 'VCO MOD', osc1: 'VCO-1', osc2: 'VCO-2', dco: 'DCO', dco1: 'DCO-1', dco2: 'DCO-2', dcoMod: 'DCO modulation', hpf: 'HPF', vcf: 'VCF', vca: 'VCA', env: 'Envelope', env1: 'ENV-1', env2: 'ENV-2', chorus: 'Chorus', delay: 'Delay', play: 'Playing', more: 'Not on the panel' };
export const G = P;
const DELAY_TIME = ['lfoDelay', 'DELAY TIME', P.lfo, 255, 0, 'How long after a note the LFO reaches its full depth.'], RATE = ['lfoRate', 'RATE', P.lfo, 255, 0, 'Speed of the LFO.'];
const KEY = ['vcfKey', 'KEY FOLLOW', P.vcf, 255, 0, 'How far the cutoff follows the keyboard.'];

export const BLOCKS = {
  // ---------------------------------------------------------------- JP-08
  0x00: [RATE, DELAY_TIME, ['lfoWave', 'WAVE', P.lfo, names('SIN', 'TRI', 'SAW', 'SQR', 'RANDOM', 'NOISE'), 0, 'SAW falls: the panel draws it reversed.'], 5],
  0x01: [
    ['vcoLfo', 'LFO MOD', P.mod, 255, 0, 'How far the LFO moves the pitch.'], ['vcoEnv', 'ENV MOD', P.mod, 255, 0, 'How far ENV-1 moves the pitch.'], ['modDest', 'FREQ MOD', P.mod, names('VCO-2', 'VCO-1&VCO-2', 'VCO-1'), 0, 'Which oscillator LFO MOD and ENV MOD move.'],
    ['pw', 'PULSE WIDTH MOD', P.mod, 255, 0, 'The pulse width (MANUAL), or how far the LFO or ENV-1 moves it.'], ['pwSrc', 'PWM SOURCE', P.mod, names('ENV-1', 'MANUAL', 'LFO'), 0, 'What sets the pulse width.'],
    ['xmod', 'CROSS MOD', P.osc1, 255, 0, 'VCO-2 modulates the frequency of VCO-1.'], ['range1', 'RANGE', P.osc1, FEET, 0, 'The octave of VCO-1.'], ['wave1', 'WAVE', P.osc1, names('SIN', 'TRI', 'SAW', 'PWM', 'SQR', 'NOISE'), 0, 'The wave of VCO-1.'],
    ['sync', 'SYNC', P.osc2, ONOFF, 0, 'VCO-2 starts its wave again with each one of VCO-1.'], ['range2', 'RANGE', P.osc2, 255, 0, 'The octave of VCO-2, and the semitones between.', { control: 'knob', format: jpRangeText }], ['tune2', 'TUNE', P.osc2, 255, 128, 'Fine tuning of VCO-2 in cents.', { control: 'knob', format: centsText }],
    ['wave2', 'WAVE', P.osc2, names('SIN', 'SAW', 'SQR', 'SIN-L', 'SAW-L', 'SQR-L'), 0, 'The wave of VCO-2. L: LOW FREQ on the panel, as slow as an LFO.'], ['mix', 'SOURCE MIX', P.osc2, 255, 0, 'Balance: 0 only VCO-1, 255 only VCO-2.', { control: 'knob' }], 5,
  ],
  0x02: [
    ['hpf', 'CUTOFF', P.hpf, 255, 0, 'High-pass filter: takes away the lows.'], ['cutoff', 'CUTOFF', P.vcf, 255, 255, 'Cutoff frequency.'], ['reso', 'RES', P.vcf, 255, 0, 'Resonance.'], ['slope', 'SLOPE', P.vcf, names('-24dB', '-12dB'), 1, 'How steeply the filter cuts, for each octave.'],
    ['vcfEnv', 'ENV MOD', P.vcf, 255, 0, 'How far the envelope moves the cutoff.'], ['vcfSrc', 'ENV', P.vcf, names('ENV2', 'ENV1'), 0, 'The envelope ENV MOD uses.'], ['vcfLfo', 'LFO MOD', P.vcf, 255, 0, 'How far the LFO moves the cutoff.'], KEY, 5,
  ],
  0x03: [['level', 'LEVEL', P.vca, 255, 255, 'Loudness of the patch.'], ['vcaLfo', 'LFO MOD', P.vca, names('0', '1', '2', '3'), 0, 'How far the LFO moves the loudness, in four steps.'], 5],
  0x04: [...env('env1', P.env1), ['env1Pol', 'POLARITY', P.env1, POLARITY, 0, 'INVERT turns the envelope upside down.'], 5],
  0x05: [...env('env2', P.env2), ['envKey', 'KEY FOLLOW', P.env2, names('OFF', 'ENV1', 'ENV2', 'ENV1+2'), 0, 'The envelopes that get shorter for higher notes.'], 5],
  // ---------------------------------------------------------------- JU-06
  0x06: [RATE, DELAY_TIME, 5],
  0x07: [
    ['range1', 'RANGE', P.dco, names("16'", "8'", "4'"), 1, 'The octave of the DCO.'], ['vcoLfo', 'LFO', P.dco, 255, 0, 'How far the LFO moves the pitch.'], ['pw', 'PWM', P.dco, 255, 0, 'The pulse width (MAN), or how far the LFO moves it.'], ['pwSrc', 'PWM BY', P.dco, names('MAN', 'LFO'), 0, 'What sets the pulse width.'],
    ['sqr', 'SQUARE', P.dco, ONOFF, 1, 'The square and pulse wave.'], ['saw', 'SAWTOOTH', P.dco, ONOFF, 0, 'The sawtooth wave.'], ['sub', 'SUB', P.dco, 255, 0, 'Level of the sub oscillator, an octave lower.'], ['noise', 'NOISE', P.dco, 255, 0, 'Level of the noise.'], 5,
  ],
  0x08: [
    ['hpf', 'FREQ', P.hpf, 255, 0, 'High-pass filter: takes away the lows.'], ['cutoff', 'FREQ', P.vcf, 255, 255, 'Cutoff frequency.'], ['reso', 'RES', P.vcf, 255, 0, 'Resonance.'], ['vcfPol', 'ENV POLARITY', P.vcf, POLARITY, 0, 'INVERT: the envelope lowers the cutoff.'],
    ['vcfEnv', 'ENV', P.vcf, 255, 0, 'How far the envelope moves the cutoff.'], ['vcfLfo', 'LFO', P.vcf, 255, 0, 'How far the LFO moves the cutoff.'], ['vcfKey', 'KYBD', P.vcf, 255, 0, 'How far the cutoff follows the keyboard.'], 5,
  ],
  0x09: [['vcaMode', 'VCA BY', P.vca, names('GATE', 'ENV'), 0, 'GATE: full level while a key is held.'], ['level', 'LEVEL', P.vca, 255, 0, 'Loudness of the patch.'], 5],
  0x0a: [...env('env', P.env), 5],
  // ---------------------------------------------------------------- JX-03
  0x0b: [['lfoWave', 'WAVEFORM', P.lfo, names('SIN', 'SAW', 'SAW REVERSE', 'SQR', 'RND', 'NOISE'), 0, 'In the order of the panel; the operating system has only their numbers.'], RATE, DELAY_TIME, 5],
  0x0c: [
    ['range1', 'RANGE', P.dco1, FEET, 0, 'The octave of DCO-1.'], ['wave1', 'WAVEFORM', P.dco1, names('SIN', 'TRI', 'SAW', 'SQR(N)', 'SQR', 'NOISE(P)'), 0, 'SQR(N): an asymmetrical pulse. NOISE(P): pink noise.'], ['lfo1', 'FREQ MOD LFO', P.dco1, ONOFF, 0, 'The LFO moves the pitch of DCO-1.'], ['envTo1', 'FREQ MOD ENV', P.dco1, ONOFF, 0, 'The envelope moves the pitch of DCO-1.'],
    ['range2', 'RANGE', P.dco2, FEET, 0, 'The octave of DCO-2.'], ['wave2', 'WAVEFORM', P.dco2, names('SIN', 'TRI', 'SAW', 'SQR(N)', 'SQR', 'NOISE(W)'), 0, 'SQR(N): an asymmetrical pulse. NOISE(W): white noise.'], ['tune2', 'TUNE', P.dco2, 255, 128, 'Pitch of DCO-2 in semitones.', { format: semiText }], ['fine2', 'FINE TUNE', P.dco2, 255, 128, 'Fine tuning of DCO-2 in cents.', { format: centsText }],
    ['xmod', 'CROSS MOD', P.dco2, names('OFF', 'SYNC1', 'SYNC2', 'METAL1', 'METAL2', 'RING'), 0, 'SYNC: DCO-2 follows DCO-1. METAL: DCO-2 modulates DCO-1. RING: one times the other. 2 is stronger than 1.'], ['lfo2', 'FREQ MOD LFO', P.dco2, ONOFF, 0, 'The LFO moves the pitch of DCO-2.'], ['envTo2', 'FREQ MOD ENV', P.dco2, ONOFF, 0, 'The envelope moves the pitch of DCO-2.'],
    ['vcoLfo', 'LFO', P.dcoMod, 255, 0, 'How far the LFO moves the pitch, for each DCO it is switched on for.'], ['vcoEnv', 'ENV', P.dcoMod, 255, 0, 'How far the envelope moves the pitch, for each DCO it is switched on for.'], ['vcoPol', 'POLARITY', P.dcoMod, POLARITY, 0, 'INVERT: the envelope lowers the pitch.'], 5,
  ],
  0x0d: [
    ['mix', 'SOURCE MIX', P.vcf, 255, 128, 'Balance: 0 only DCO-1, 255 only DCO-2.'], ['hpf', 'HPF', P.vcf, 255, 0, 'High-pass filter: takes away the lows.'], ['cutoff', 'CUTOFF FREQ', P.vcf, 255, 255, 'Cutoff frequency.'], ['reso', 'RESONANCE', P.vcf, 255, 0, 'Resonance.'],
    ['vcfEnv', 'ENV MOD', P.vcf, 255, 0, 'How far the envelope moves the cutoff.'], ['vcfPol', 'POLARITY', P.vcf, POLARITY, 0, 'INVERT: the envelope lowers the cutoff.'], ['vcfLfo', 'LFO MOD', P.vcf, 255, 0, 'How far the LFO moves the cutoff.'], ['vcfKey', 'PITCH FOLLOW', P.vcf, 255, 0, 'How far the cutoff follows the keyboard.'], 5,
  ],
  0x0e: [['vcaMode', 'VCA BY', P.vca, names('GATE', 'ENV'), 0, 'GATE: full level while a key is held.'], ['level', 'LEVEL', P.vca, 255, 255, 'Loudness of the patch.'], 5],
  0x0f: [...env('env', P.env), 5],
  // ---------------------------------------------------------------- all three. DELAY LPF and TEMPO SYNC change nothing (null: kept as they are)
  0x10: [['chorus', 'CHORUS', P.chorus, names('OFF', 'TYPE1', 'TYPE2', 'TYPE3'), 0, ''], ['delay', 'LEVEL', P.delay, 15, 0, 'Loudness of the delay. 0: off.'], ['delayTime', 'TIME', P.delay, 15, 0, 'Time of the delay.'], ['delayFb', 'FEEDBACK', P.delay, 15, 0, 'How often the delay repeats.'], null, 5],
  0x11: [['porta', 'PORTAMENTO', P.play, ONOFF, 0, 'Glides from note to note.'], ['portaTime', 'PORTA TIME', P.play, 255, 100, 'How long the glide takes.'], ['portaMode', 'PORTA MODE', P.more, names('ALWAYS', 'LEGATO'), 0, 'LEGATO: glides only while the last key is still held.'],
    ['assign', 'ASSIGN MODE', P.play, names('POLY1', 'POLY2', 'SOLO', 'UNISON'), 0, 'SOLO: one note. UNISON: all voices on one note.'], ['bend', 'BEND RANGE', P.play, 24, 2, 'Pitch bend in semitones.'], null, 5],
};
export const NAME = 0x13, NAME_LENGTH = 16;

const rows = (group, ...lists) => ({ group, rows: lists.map((keys) => ({ label: '', keys })) });
const ENV = (k) => [`${k}a`, `${k}d`, `${k}s`, `${k}r`], ENV_KEYS = (k) => ({ envelope: { keys: { attack: `${k}a`, decay: `${k}d`, sustain: `${k}s`, release: `${k}r` } } });
const SHARED = (chorus) => [...(chorus ? [rows(P.chorus, ['chorus'])] : []), rows(P.delay, ['delay', 'delayTime', 'delayFb']), rows(P.play, ['assign', 'porta'], ['portaTime', 'bend']), rows(P.more, chorus ? ['portaMode'] : ['chorus', 'portaMode'])];

/** Banks of the memory: [first patch, label]. label(n): the patch as the panel's buttons name it. */
const EIGHTS = { banks: [[0, 'Patches 11 to 88']], per: 64, label: (n) => `${(n >> 3) + 1}${(n & 7) + 1}` };
export const MODELS = {
  jp08: {
    id: 'roland-jp08', name: 'JP-08', model: 0x1c, blocks: [0x00, 0x01, 0x02, 0x03, 0x04, 0x05, 0x10, 0x11], parts: true, fader: true, chorusHelp: 'The JP-08 plays it, but has no button for it.', off: ['chorus', 'portaMode'],
    ...EIGHTS, base: { range1: 3, wave1: 2, wave2: 1, range2: jpRangeOf(0), mix: 128, pwSrc: 1, modDest: 1, cutoff: 180, vcfKey: 128, level: 200, env1Pol: 1, env1d: 100, env1s: 128, env1r: 60, env2d: 100, env2s: 200, env2r: 60, lfoRate: 120 },
    layout: [rows(P.lfo, ['lfoWave'], ['lfoRate', 'lfoDelay']), rows(P.mod, ['modDest', 'pwSrc'], ['vcoLfo', 'vcoEnv', 'pw']), rows(P.osc1, ['range1', 'wave1'], ['xmod']), rows(P.osc2, ['wave2', 'sync'], ['range2', 'tune2', 'mix']), rows(P.hpf, ['hpf']), rows(P.vcf, ['slope', 'vcfSrc'], ['cutoff', 'reso', 'vcfEnv', 'vcfLfo', 'vcfKey']),
      rows(P.vca, ['vcaLfo'], ['level']), rows(P.env1, ENV('env1'), ['env1Pol']), rows(P.env2, ENV('env2'), ['envKey']), ...SHARED(false)],
    info: { [P.env1]: ENV_KEYS('env1'), [P.env2]: { note: 'Also the envelope of the VCA.', ...ENV_KEYS('env2') } },
  },
  ju06: {
    id: 'roland-ju06', name: 'JU-06', model: 0x1d, blocks: [0x06, 0x07, 0x08, 0x09, 0x0a, 0x10, 0x11], fader: true, chorusHelp: 'TYPE1 and TYPE2 are the CHORUS 1 and CHORUS 2 buttons.', off: ['portaMode'],
    ...EIGHTS, base: { saw: 1, sqr: 0, vcfPol: 1, vcaMode: 1, level: 160, cutoff: 180, vcfKey: 128, envd: 100, envs: 200, envr: 50, lfoRate: 120 },
    layout: [rows(P.lfo, ['lfoRate', 'lfoDelay']), rows(P.dco, ['range1', 'pwSrc', 'sqr', 'saw'], ['vcoLfo', 'pw', 'sub', 'noise']), rows(P.hpf, ['hpf']), rows(P.vcf, ['vcfPol'], ['cutoff', 'reso', 'vcfEnv', 'vcfLfo', 'vcfKey']), rows(P.vca, ['vcaMode'], ['level']), rows(P.env, ENV('env')), ...SHARED(true)],
    info: { [P.env]: ENV_KEYS('env') },
  },
  jx03: {
    id: 'roland-jx03', name: 'JX-03', model: 0x1e, blocks: [0x0b, 0x0c, 0x0d, 0x0e, 0x0f, 0x10, 0x11], chorusHelp: 'TYPE1 is the chorus of the JX-03; the other two are not on its panel.', off: ['portaMode'],
    banks: [[0, 'Bank A (preset)'], [1, 'Bank B (preset)'], [2, 'Bank C (user)'], [3, 'Bank D']], per: 16, label: (n) => `${'ABCD'[n >> 4]}${(n & 15) + 1}`,
    base: { range1: 3, wave1: 2, range2: 3, wave2: 2, cutoff: 180, vcfKey: 128, vcoPol: 1, vcfPol: 1, vcaMode: 1, level: 200, envd: 100, envs: 200, envr: 50, lfoRate: 120 },
    layout: [rows(P.dco1, ['range1', 'wave1'], ['lfo1', 'envTo1']), rows(P.dco2, ['range2', 'wave2', 'xmod'], ['tune2', 'fine2'], ['lfo2', 'envTo2']), rows(P.dcoMod, ['vcoLfo', 'vcoEnv'], ['vcoPol']), rows(P.vcf, ['mix', 'hpf', 'cutoff', 'reso'], ['vcfLfo', 'vcfKey', 'vcfEnv'], ['vcfPol']), rows(P.vca, ['vcaMode'], ['level']), rows(P.lfo, ['lfoWave'], ['lfoDelay', 'lfoRate']), rows(P.env, ENV('env')), ...SHARED(true)],
    info: { [P.env]: ENV_KEYS('env') },
  },
};
