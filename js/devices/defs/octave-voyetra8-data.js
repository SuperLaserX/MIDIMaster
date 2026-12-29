// Octave-Plateau Voyetra Eight: the 40 bytes of a program, the 24 of a step, the 57 of the velocity tapers and pedals, the panel's buttons and the
// messages of both program versions (revision 3 and 4). A setting of one bit counts when it is 0, in programs only. docs/devices/octave-voyetra8.md.
export const PROGRAM = 40, STEP = 24, TOUCH = 57, SLOTS = 100, RIGHT = 126, LEFT = 127;
export const upTo = (n) => Array.from({ length: n }, (_, i) => i), two = (n) => String(n).padStart(2, '0');
const OFF_ON = [[0, 'Off'], [1, 'On']], list = (names) => names.map((n, i) => [i, n]);

// ------------------------------------------------------------------ fields
const bits = (offset, shift, width) => { const m = (1 << width) - 1; return { offset, size: 1, get: (d) => (d[offset] >> shift) & m, set: (d, v) => { d[offset] = (d[offset] & ~(m << shift)) | ((v & m) << shift); } }; };
const num = (group, key, label, offset, more = {}) => ({ group, key, label, ...bits(offset, 0, 7), min: 0, max: 127, ...more });
const pick = (group, key, label, offset, shift, names, more = {}) => ({ group, key, label, ...bits(offset, shift, names.length > 4 ? 3 : names.length > 2 ? 2 : 1), min: 0, options: list(names), ...more });
/** A switch: on = 0 in a program, on = 1 in a step. */
const low = (group, key, label, offset, bit, help, more = {}) => ({ group, key, label, offset, size: 1, min: 0, options: OFF_ON, control: 'switch', help, get: (d) => ((d[offset] >> bit) & 1) ^ 1, set: (d, v) => { d[offset] = (d[offset] & ~(1 << bit)) | (v ? 0 : 1 << bit); }, ...more });
const high = (group, key, label, offset, bit, help) => ({ group, key, label, ...bits(offset, bit, 1), min: 0, options: OFF_ON, control: 'switch', help });

// ------------------------------------------------------------------ program
export const G = { vco1: 'VCO 1', vco2: 'VCO 2', mix: 'Mix', filter: 'Filter', env1: 'ADSR 1', env2: 'ADSR 2 (loudness)', times: 'Envelope times', lfo1: 'LFO 1', lfo2: 'LFO 2', glide: 'Glide', velocity: 'Velocity', a: 'Modulation bank A', b: 'Modulation bank B', c: 'Modulation bank C', d: 'Modulation bank D' };
export const SOURCES = ['DC (always on)', 'LFO 2', 'LFO 1', 'LFO 1 square', 'VCO 1', 'VCO 2', 'ADSR 1', 'ADSR 2'], WAVES = ['Sine', 'Triangle', 'Sawtooth', 'Sample and hold'];
const PWM = ['LFO 1', 'LFO 2', 'ADSR 1', 'ADSR 2'], MODES = ['Reset to zero', 'ADR', 'Unconditional retrigger', 'Normal'];
const MODE_HELP = 'ADR: falls to Sustain and goes on to Release, also while the key is held. Unconditional retrigger: a new key waits until the attack is done. Reset to zero: starts from zero at each key.';
export const NULL_PITCH = 72, semis = (v) => `${v > NULL_PITCH ? '+' : ''}${v - NULL_PITCH} st`, cents = (v) => `${v > 64 ? '+' : ''}${Math.round((v - 64) / 1.28)} ct`;
const pitch = { format: semis, help: 'In semitones, from the pitch of the unit\'s null program.' };
const eg = (n, a) => { const g = n === 1 ? G.env1 : G.env2; return [num(g, `attack${n}`, 'Attack', a), num(g, `decay${n}`, 'Decay', a + 1), num(g, `sustain${n}`, 'Sustain', n === 1 ? 0x1c : 0x18), num(g, `release${n}`, 'Release', n === 1 ? 0x1b : 0x17), pick(g, `mode${n}`, 'Mode', 0x1f, n === 1 ? 0 : 2, MODES, { help: MODE_HELP })]; };
const third = ['ADSR 1', 'ADSR 1', 'Noise', 'Filter pedal'];
const bank = (i) => {
  const g = [G.a, G.b, G.c, G.d][i], k = 'abcd'[i], to = 4 + (i >> 1), sh = i & 1 ? 0 : 4, bit = 7 - i;
  return [
    pick(g, `${k}Source`, 'Source', i, 4, SOURCES), low(g, `${k}Invert`, 'Invert source', i, 7),
    { group: g, key: `${k}Depth`, label: 'Depth', offset: 6 + i, size: 1, min: 0, max: 255 },
    // the panel lets one of the two switch the other off; a program can hold both
    { group: g, key: `${k}Touch`, label: 'First controller', offset: i, size: 1, min: 0, options: list(['None', 'Velocity', third[i], `Velocity and ${third[i]}`]), help: 'VELOCITY and the button below it on the panel. What "Velocity" follows is set in the Velocity group.', get: (d) => (((d[i] >> 3) & 1) ^ 1) | ((((d[0x1e] >> bit) & 1) ^ 1) << 1), set: (d, v) => { d[i] = (d[i] & ~8) | (v & 1 ? 0 : 8); d[0x1e] = (d[0x1e] & ~(1 << bit)) | (v & 2 ? 0 : 1 << bit); }, bytes: [i, 0x1e] },
    low(g, `${k}PlusX`, '+X controls', i, 2, 'The joystick to the right.'), low(g, `${k}MinusX`, '-X controls', i, 1, 'The joystick to the left.'), low(g, `${k}Pressure`, 'Pressure controls', i, 0),
    low(g, `${k}Vco1`, 'To VCO 1', to, sh), low(g, `${k}Vco2`, 'To VCO 2', to, sh + 1), low(g, `${k}Cutoff`, 'To cutoff', to, sh + 2), low(g, `${k}Q`, 'To resonance', to, sh + 3),
  ];
};
export const PARAMS = [
  num(G.vco1, 'freq1', 'Frequency', 0x0d, pitch), num(G.vco1, 'detune', 'Detune', 0x22, { format: cents }), num(G.vco1, 'pw1', 'Pulse width', 0x0f),
  low(G.vco1, 'pulse1', 'Pulse', 0x11, 7), low(G.vco1, 'saw1', 'Sawtooth', 0x16, 7), low(G.vco1, 'tri1', 'Triangle', 0x15, 7), low(G.vco1, 'sub1', 'Sub octave', 0x14, 7, 'A square one octave lower.'),
  low(G.vco1, 'track1', 'Keyboard', 0x0e, 7, 'Off: VCO 1 keeps its pitch on every key.'), low(G.vco1, 'sync', 'Sync', 0x17, 7, 'VCO 1 follows the cycles of VCO 2. Set it higher than VCO 2.'), low(G.vco1, 'fm', 'Linear FM', 0x22, 7, 'The waves of VCO 2 modulate VCO 1. Set VCO 1 higher than VCO 2.'), low(G.vco1, 'bypass', 'Bypass filter', 0x1b, 7, 'VCO 1 goes to the VCA without the filter.'),
  { group: G.vco1, key: 'pwm1', label: 'PWM depth', ...bits(0x25, 4, 4), min: 0, max: 15 }, pick(G.vco1, 'pwmSource1', 'PWM source', 0x20, 0, PWM), low(G.vco1, 'pwmTrack1', 'PWM keyboard track', 0x20, 7, 'Less PWM on low keys.'),
  num(G.vco2, 'freq2', 'Frequency', 0x0e, pitch), num(G.vco2, 'pw2', 'Pulse width', 0x26), low(G.vco2, 'pulse2', 'Pulse', 0x12, 7), low(G.vco2, 'saw2', 'Sawtooth', 0x1a, 7), low(G.vco2, 'tri2', 'Triangle', 0x19, 7), low(G.vco2, 'sub2', 'Sub octave', 0x18, 7, 'A square one octave lower.'),
  { group: G.vco2, key: 'pwm2', label: 'PWM depth', ...bits(0x25, 0, 4), min: 0, max: 15 }, pick(G.vco2, 'pwmSource2', 'PWM source', 0x20, 3, PWM), low(G.vco2, 'pwmTrack2', 'PWM keyboard track', 0x21, 7, 'Less PWM on low keys.'),
  num(G.mix, 'vol1', 'VCO 1', 0x10), num(G.mix, 'vol2', 'VCO 2', 0x11), num(G.mix, 'noise', 'Noise', 0x0c), num(G.mix, 'volume', 'Program volume', 0x21),
  num(G.filter, 'cutoff', 'Cutoff (Fc)', 0x13), num(G.filter, 'q', 'Resonance (Q)', 0x12), num(G.filter, 'envDepth', 'ADSR 1 depth', 0x14), low(G.filter, 'fTrack', 'Keyboard track', 0x13, 7), low(G.filter, 'fHalf', 'Half track', 0x1d, 7, 'With Keyboard track on: half as much.'),
  ...eg(1, 0x19), ...eg(2, 0x15),
  low(G.times, 'tTrack', 'Keyboard decay and release', 0x0c, 7, 'Shorter times on high keys.'), low(G.times, 'tHalf', 'Half keyboard', 0x0d, 7, 'With the one before on: half as much.'), low(G.times, 'velAttack', 'Velocity attack', 0x0a, 7, 'Fast keys shorten the attack.'), low(G.times, 'velHalf', 'Half velocity', 0x0b, 7, 'With the one before on: half as much.'),
  pick(G.times, 'relModify', 'Release Defeat gives', 0x20, 6, ['The decay time', 'No release'], { help: 'What Release Defeat of a step puts in place of the release.' }),
  num(G.lfo1, 'rate1', 'Rate', 0x0b), pick(G.lfo1, 'wave1', 'Waveform', 0x1d, 5, WAVES), { group: G.lfo1, key: 'delay', label: 'Delay', ...bits(0x1d, 0, 4), min: 0, max: 15, help: 'Works in the modulation banks only.' }, low(G.lfo1, 'trig1', 'Keyboard trigger', 0x1f, 6, 'Each key starts the LFO again.'), low(G.lfo1, 'lTrack1', 'Keyboard track', 0x24, 6, 'Faster on high keys.'), low(G.lfo1, 'lHalf1', 'Half track', 0x24, 4, 'With Keyboard track on: half as much.'),
  num(G.lfo2, 'rate2', 'Rate', 0x23), pick(G.lfo2, 'wave2', 'Waveform', 0x1e, 2, WAVES), low(G.lfo2, 'trig2', 'Keyboard trigger', 0x1f, 5, 'Each key starts the LFO again.'), low(G.lfo2, 'lTrack2', 'Keyboard track', 0x24, 5, 'Faster on high keys.'), low(G.lfo2, 'lHalf2', 'Half track', 0x24, 3, 'With Keyboard track on: half as much.'),
  num(G.glide, 'glide', 'Time', 0x0a), pick(G.glide, 'glideType', 'Type', 0x1f, 4, ['Glissando', 'Glide'], { help: 'Glissando goes in semitones.' }),
  low(G.velocity, 'vca', 'Velocity to VCA', 0x1c, 7, 'Fast keys are louder.'), pick(G.velocity, 'follow', 'Bank controller', 0x23, 7, ['Keyboard position', 'Velocity'], { help: 'What Velocity in the modulation banks follows (VELOCITY or KBD TRACK on the panel).' }), low(G.velocity, 'touchInvert', 'Invert it', 0x24, 7),
  pick(G.velocity, 'taper', 'Taper', 0x27, 0, ['Factory 3', 'Factory 2', 'Factory 1', 'User'], { help: 'How key speed becomes velocity. Revision 4.' }), low(G.velocity, 'clipVca', 'Clip VCA', 0x27, 3, 'Revision 4: the clip points of the factory taper limit the loudness.'), low(G.velocity, 'clipBank', 'Clip modulation banks', 0x27, 4, 'Revision 4: the clip points of the factory taper limit the banks.'),
  pick(G.velocity, 'taper3', 'Taper, revision 3', 0x1f, 7, ['User', 'Factory'], { help: 'Revision 4 uses Taper.' }),
  ...upTo(4).flatMap(bank),
];
/** The start sound, ours: two sawtooths, one a little higher, an open filter that closes, LFO 1 to the pitch on the joystick. */
export function initProgram() {
  const d = new Uint8Array(PROGRAM).fill(0xff); for (let i = 6; i < 10; i++) d[i] = 0;
  const START = { freq1: 72, freq2: 72, detune: 70, pw1: 64, pw2: 64, saw1: 1, saw2: 1, track1: 1, pwm1: 0, pwm2: 0, pwmSource1: 0, pwmSource2: 0, vol1: 90, vol2: 90, noise: 0, volume: 100, cutoff: 80, q: 10, envDepth: 30, fTrack: 1, attack1: 0, decay1: 60, sustain1: 60, release1: 40, attack2: 2, decay2: 50, sustain2: 110, release2: 35, mode1: 3, mode2: 3, rate1: 70, wave1: 1, delay: 0, rate2: 50, wave2: 0, glide: 0, aSource: 2, aDepth: 20, aPlusX: 1, aVco1: 1, aVco2: 1, bSource: 0, cSource: 0, dSource: 0 };
  for (const [k, v] of Object.entries(START)) { const p = PARAMS.find((x) => x.key === k); if (p.set) p.set(d, v); else d[p.offset] = v; }
  return d;
}

// ------------------------------------------------------------------ step
export const SG = { mode: 'Keyboard', right: 'Right side', left: 'Left side', arpR: 'Arpeggiator', arpL: 'Arpeggiator, left side', trimR: 'Trimmers, right', trimL: 'Trimmers, left', sync: 'Sync', voices: 'Voices switched off' };
const ARP = ['Down', 'Random', 'Up', 'Up and down'], OCTAVES = ['1 octave down', 'Normal', '1 octave up', 'Not used (3)'], NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const ASSIGN = ['Normal', 'Normal, single voice', 'Circular', 'Circular, single voice'], ASSIGN_HELP = 'Single voice: one key at a time always plays the same voice.';
/** The split key counts down from note 96. */
export const splitNote = (v) => { const n = 96 - v; return `${NOTES[n % 12]}${Math.floor(n / 12) - 1}`; };
const trim = (group, side, i, label, help) => { const offset = (side ? 13 : 6) + i; return { group, key: `${side ? 'l' : 'r'}Trim${i}`, label, offset, size: 1, min: -128, max: 127, help, format: (v) => `${v > 0 ? '+' : ''}${v}`, get: (d) => (d[offset] << 24) >> 24, set: (d, v) => { d[offset] = v & 255; } }; };
const TRIMS = [['Attack', 'Both envelopes.'], ['Release', 'Both envelopes.'], ['Cutoff'], ['Glide'], ['LFO 1 rate'], ['Detune'], ['Volume']];
const side = (l, program) => {
  const g = l ? SG.left : SG.right, k = l ? 'l' : 'r';
  return [{ group: g, key: `${k}Program`, label: 'Program', ...bits(l ? 2 : 1, 0, 7), min: 0, ...program }, pick(g, `${k}Octave`, 'Octave', l ? 4 : 3, 6, OCTAVES), high(g, `${k}Unison`, 'Unison', 0, l ? 5 : 4), pick(g, `${k}Assign`, 'Key assignment', 0x15, l ? 2 : 0, ASSIGN, { help: ASSIGN_HELP }),
    high(g, `${k}Release`, 'Release Defeat', 0x17, l ? 1 : 0, 'Revision 4. Revision 3 does not keep it in a step.'), high(g, `${k}Bend`, 'Pitch Bend Defeat', l ? 2 : 1, 7), high(g, `${k}Pressure`, 'Pressure Defeat', 0x14, l ? 2 : 3), high(g, `${k}Vca`, 'Velocity to VCA', 0x14, l ? 5 : 4)];
};
export const stepParams = (program) => [
  pick(SG.mode, 'mode', 'Mode', 0, 6, ['Layer', 'Split', 'Whole 8', 'Whole 8 and Split'], { help: 'Whole 8 plays the right program on all 8 voices. Layer and Split give each side 4 voices.' }), { group: SG.mode, key: 'split', label: 'Split key', ...bits(4, 0, 6), min: 0, max: 63, format: splitNote, help: 'For Split.' },
  ...side(0, program), ...side(1, program),
  high(SG.arpR, 'rArp', 'Right on', 0, 2), high(SG.arpR, 'lArp', 'Left on', 0, 3, 'In Split only.'), pick(SG.arpR, 'rMode', 'Mode', 0, 0, ARP), { group: SG.arpR, key: 'speed', label: 'Speed', ...bits(5, 0, 7), min: 0, max: 127 }, high(SG.arpR, 'retrigger', 'Retrigger', 3, 3, 'A new key starts the clock again.'), high(SG.arpR, 'external', 'External clock', 0x15, 4, 'The ARPEG CLOCK IN jack.'),
  high(SG.arpR, 'rAuto', 'Octave jump, right', 0x14, 6, 'Not with Unison.'), high(SG.arpR, 'lAuto', 'Octave jump, left', 0x14, 7, 'Not with Unison.'), high(SG.arpR, 'rGate', 'Keyboard gate, right', 0x15, 5, 'All held keys sound together at the speed of the arpeggiator.'), high(SG.arpR, 'lGate', 'Keyboard gate, left', 0x15, 6, 'All held keys sound together at the speed of the arpeggiator.'),
  pick(SG.arpL, 'lMode', 'Mode', 0x14, 0, ARP), pick(SG.arpL, 'source', 'Clock', 3, 0, ['Arpeggiator clock', 'LFO 1', 'LFO 2', 'Not used (3)']),
  high(SG.sync, 'sync1', 'LFO 1 left to right', 3, 4, 'The left side follows the right one.'), high(SG.sync, 'sync2', 'LFO 2 left to right', 3, 5, 'The left side follows the right one.'), high(SG.sync, 'syncArp', 'Arpeggiator left to right', 3, 2, 'The left side follows the right one.'),
  ...TRIMS.map(([l, h], i) => trim(SG.trimR, 0, i, l, h)), ...TRIMS.map(([l, h], i) => trim(SG.trimL, 1, i, l, h)),
  ...upTo(8).map((i) => high(SG.voices, `voice${i}`, `Voice ${i} (${i < 4 ? 'right' : 'left'})`, 0x16, i, 'Revision 4. In Layer, switching off a left voice also switches off its right one.')),
];
export function initStep() { const d = new Uint8Array(STEP); d[0] = 0x82; d[3] = 0x40; d[4] = 0x40 | 36; d[5] = 64; d[0x14] = 2; return d; }

// ------------------------------------------------------------------ the panel's buttons
export const NORMAL = 64; // added: the button alone. Without it the unit takes it as pressed with A440 held
export const BUTTONS = [[6, 'Whole 8'], [2, 'Split'], [3, 'Layer'], [0, 'Unison Left'], [1, 'Unison Right'], [4, 'Hold Left'], [5, 'Hold Right'], [20, 'Glide Right'], [21, 'Glide Left'], [24, 'Octave Right'], [25, 'Octave Left'], [40, 'Pitch Bend Defeat Right'], [41, 'Pitch Bend Defeat Left'], [48, 'Release Defeat Right'], [49, 'Release Defeat Left'], [51, 'Arpeggiator Left'], [50, 'Arpeggiator Right'], [52, 'Arpeggiator Pause'], [58, 'Arpeggiator Up'], [56, 'Arpeggiator Down'], [57, 'Arpeggiator Random'], [18, 'Reverse'], [19, 'Forward'], [32, 'Call Right'], [33, 'Call Left'], [34, 'Step Enable'], [30, 'Autotune'], [43, 'Audio Mute'], [29, 'Edit']];
/** They write into the memory or start the tape: never pressed from here. */
export const NEVER = new Map([[26, 'Tape Load'], [27, 'Tape Dump'], [28, 'Store'], [35, 'Step Load']]);
export const PEDAL = [...BUTTONS, [28, 'Store'], [35, 'Step Load'], ...upTo(10).map((i) => [8 + i, `Key ${i}`]), [26, 'Tape Load'], [27, 'Tape Dump']];

// ------------------------------------------------------------------ velocity and pedals (revision 4, write only). Here byte 0 is address 5A20
export const TG = { taper: 'User velocity taper', clip: 'Clip points of the factory tapers', pedal: (n) => `Footswitch ${n}` };
const JACKS = ['B left', 'B right', 'A left', 'A right'];
const place = (key, label, offset) => ({ group: '', key, label, offset, size: 1, min: 0, control: 'list', options: [[255, 'None'], ...PEDAL] });
export const TOUCH_PARAMS = [
  ...upTo(15).map((i) => ({ group: TG.taper, key: `speed${i}`, label: `Speed ${i.toString(16).toUpperCase()}`, ...bits(8 + i, 0, 7), min: 0, max: 127, help: i === 0 ? 'The fastest keys.' : i === 14 ? 'The slowest keys.' : undefined })),
  ...[1, 2, 3].flatMap((n) => [{ group: TG.clip, key: `low${n}`, label: `Factory ${n} lowest`, ...bits(n, 0, 7), min: 0, max: 127 }, { group: TG.clip, key: `high${n}`, label: `Factory ${n} highest`, ...bits(4 + n, 0, 7), min: 0, max: 127 }]),
  ...upTo(4).flatMap((i) => { const g = TG.pedal(JACKS[i]), o = 0x26 + 3 * i; return [{ group: g, key: `kind${i}`, label: 'Mode', offset: o, size: 1, min: 0, options: [[0, 'Toggle'], [1, 'Momentary']], get: (d) => d[o] >> 7, set: (d, v) => { d[o] = v ? 255 : 0; }, help: 'Momentary: also pressed when you let the footswitch go.' }, { ...place(`one${i}`, 'First button', o + 1), group: g }, { ...place(`other${i}`, 'Second button', o + 2), group: g }]; }),
];
/** Ours: an even taper, no clipping, the footswitches the unit has after its first power on. The last two lines are fixed in the unit. */
export function initTouch() {
  const d = new Uint8Array(TOUCH); for (let i = 0; i < 15; i++) d[8 + i] = Math.round(127 - (i * 127) / 14); d.fill(127, 4, 8);
  d.set([255, 48, 49, 0, 52, 255, 255, 4, 5, 255, 0, 1, 0, 18, 255, 0, 19, 255], 0x26); d[0x38] = 0xa5; return d;
}
export const touchMsg = (d) => { const b = Uint8Array.from(d); b[0x38] = 0xa5; return Uint8Array.from([0xf0, 3, 0x56, ...halves(b.reverse()), 0xf7]); };

// ------------------------------------------------------------------ messages
const halves = (b) => [...b].flatMap((x) => [x & 15, x >> 4]);
/** Revision 3: groups of 7 bytes, then their top bits, the first one's highest. */
const sevens = (b) => { const o = []; for (let i = 0; i < b.length; i += 7) { let top = 0; for (let k = 0; k < 7; k++) { const x = b[i + k] ?? 0; top = (top << 1) | (x >> 7); o.push(x & 127); } o.push(top); } return o; };
const KIND = { program: 1, step: 2 }, SIZE = { program: PROGRAM, step: STEP };
/** A program or step for a unit of revision 3 or 4. */
export function dump(kind, slot, d, rev) {
  const n = SIZE[kind], b = Uint8Array.from(d).subarray(0, n), cmd = 0x40 | KIND[kind];
  if (rev === 3) { const body = sevens(b); return Uint8Array.from([0xf0, 3, cmd, body.length + 5, 0, slot, n - 1, ...body, 0xf7]); }
  const full = new Uint8Array(kind === 'program' ? 45 : 30); full.set(b); return Uint8Array.from([0xf0, 3, cmd, 0, slot, ...halves(full), 0xf7]);
}
/** What a message is: {kind, slot, rev, bytes}; null when it is not a whole program or step. */
export function parse(raw) {
  if (raw?.[0] !== 0xf0 || raw[1] !== 3 || raw.at(-1) !== 0xf7) return null;
  const kind = { 1: 'program', 2: 'step' }[raw[2] & 63]; if (!kind) return null;
  const n = SIZE[kind], bytes = new Uint8Array(n);
  if (raw[3] === 0 && raw.length === (kind === 'program' ? 96 : 66)) { for (let i = 0; i < n; i++) bytes[i] = (raw[5 + 2 * i] & 15) | ((raw[6 + 2 * i] & 15) << 4); return { kind, slot: raw[4], rev: 4, bytes }; }
  const groups = Math.ceil(n / 7); if (raw[4] !== 0 || raw[6] !== n - 1 || raw.length !== 8 + groups * 8) return null;
  for (let i = 0; i < n; i++) { const g = Math.floor(i / 7); bytes[i] = raw[7 + g * 8 + (i % 7)] | (((raw[7 + g * 8 + 7] >> (6 - (i % 7))) & 1) << 7); }
  return { kind, slot: raw[5], rev: 3, bytes };
}
export const request = (kind, slot) => Uint8Array.from([0xf0, 3, kind === 'program' ? 0x46 : 0x47, slot, 0xf7]);
/** One byte of an edit buffer. Never for a stored program: revision 4 then writes over byte 0 of it instead. */
export const change = (buffer, at, v) => [0xf0, 3, 0x4a, 0, buffer, at, v & 15, v >> 4, 0xf7];
export const button = (code) => [0xf0, 3, 0x4b, 0, code, 0xf7];
export const NORMAL_PAGE = [0xf0, 3, 0x49, 0xf7], VERSION = [0xf0, 3, 0x4e, 0xf7], callStep = (i) => [0xf0, 3, 0x40, i, 0xf7], keyboard = (on) => [0xf0, 3, 0x43, on ? 0 : 1, 0xf7];
/** Calls a program as the panel does: the only way both revisions know, for either side. */
export const callProgram = (left, i) => [NORMAL_PAGE, ...[left ? 33 : 32, 8 + Math.floor(i / 10), 8 + (i % 10)].map((b) => button(NORMAL + b))];
const LENGTH = { 0x40: 5, 0: 5, 0x43: 5, 0x46: 5, 0x47: 5, 0x49: 4, 0x4a: 9, 0x4b: 6, 0x4c: 5, 0x0c: 5, 8: 4, 0x48: 4, 0x4e: 4, 0x0e: 4, 0x4f: 6, 0x0f: 6, 0x56: 118 };
/** The unit counts bytes and does not look for the end: a message of a wrong length swallows the next ones. */
export const rightLength = (raw) => parse(raw) !== null || LENGTH[raw[2]] === raw.length;
export function parseTouch(raw) {
  if (raw?.[0] !== 0xf0 || raw[1] !== 3 || (raw[2] & 63) !== 0x16 || raw.length !== 118) return null;
  return Uint8Array.from(upTo(TOUCH), (i) => { const k = 3 + 2 * (TOUCH - 1 - i); return (raw[k] & 15) | ((raw[k + 1] & 15) << 4); });
}
/** How long the unit is away after a program or step, in ms (measured in both programs, with some room). */
export const waitAfter = (raw, rev) => (parse(raw)?.slot >= RIGHT ? (rev === 4 ? 110 : 220) : 90);
