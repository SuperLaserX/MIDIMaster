// Roland VK-88 (2002): the registration that plays (tone wheel organ with drawbars for two manuals and pedals, three orchestral parts,
// rotary, reverb), the 64 registrations of the user memory and the system settings over SysEx. Ranges and first values from its own OS
// (roland-ckp-fw.js, by tools/roland/ckp). docs/devices/roland-vk88.md
import { ckp, A, range, split, listed, around, noteName, drawbar, barRow, orOff, OFF_ON, CHANNEL, FEET, TUNE, regLabel } from './roland-ckp.js';
import { ckpTranslator } from './roland-ckp-translate.js';
import { ckpTones } from './roland-ckp-tone.js';

const N = 'VK-88', MODEL = [0x00, 0x65];
const HIGH = split('Strings|Large Choir|Gospel Choir|Synth Pad|Brass|Wood Winds|Jazz Scat|Accordion'), LOW = split('Piano|E.Piano 1|E.Piano 2|Clavi|Vibes|Harpsichord|A.Bass|E.Bass');
const TONES = { Upper: HIGH, Lower: LOW, Pedal: LOW }, PARTS = Object.keys(TONES);
const POLARITY = listed('Standard|Reverse'), VELOCITY = { ...listed('Original|Modified'), help: 'Modified: follows the velocity sense and offset.' }, FIVE = around(64);
const FOOT = listed('Rotary slow / fast|Rotary speed|Rotary brake|Orchestral glide|Next registration|Previous registration|Overdrive|Orchestral expression|D Beam sync|Crescendo|Ring modulator|Wheel brake|Spring shock');
const PEDALBOARD = listed('Rotary slow / fast|Rotary brake|Orchestral glide|Next registration|Previous registration|Hold|Sequencer start / stop|Sequencer reset');
const LEVER = listed('Off|Rotary slow / fast|Rotary brake|Overdrive|Crescendo|Ring modulator|Wheel brake|Spring shock|D Beam sync');
const CHANNELS = split('Control|Upper organ|Lower organ|Pedal organ|Drums|Spring shock|Upper orchestral|Lower orchestral|Pedal orchestral'), EXTERNAL = split('External upper|External lower|External pedal');
const channel = (i, name) => ['MIDI channel', 'Channel', { ...CHANNEL, section: `ch${i}`, name }];

const LOOKS = {
  basic: {
    0: ['Tuning', 'Master tune', TUNE], 4: ['Tuning', 'Key transpose', around(64)],
    5: ['Pedals', 'Control pedal 1', FOOT], 6: ['Pedals', 'Pedal 1 polarity', POLARITY], 7: ['Pedals', 'Control pedal 2', FOOT], 8: ['Pedals', 'Pedal 2 polarity', POLARITY],
    9: ['Pedals', 'Pedalboard left switch', PEDALBOARD], 10: ['Pedals', 'Pedalboard right switch', PEDALBOARD], 11: ['Pedals', 'Hold pedal', listed('Organ and orchestral|Orchestral')], 12: ['Pedals', 'Hold polarity', POLARITY],
    13: ['Organ control', 'Bender', listed('Off|Rotary slow / fast')], 14: ['Organ control', 'Modulation lever', LEVER], 15: ['Organ control', 'Aftertouch', LEVER], 16: ['Organ control', 'Bend range', { format: (v) => (v ? String(v) : 'Off'), help: 'In semitones.' }],
    17: ['D Beam light', 'Light', listed('Normal|Multi')], 18: ['D Beam light', 'Auto color', { options: [[0, 'Off'], [1, '20 s'], ...range(9, (i) => [i + 2, `${i + 1} min`])], help: 'The time after which the button changes its color by itself.' }],
    ...Object.fromEntries(PARTS.flatMap((s, i) => [['Bender', OFF_ON], ['Modulation', OFF_ON], ['Velocity', VELOCITY], ['Glide', OFF_ON]].map(([l, look], k) => [19 + 4 * i + k, [`${s} orchestral`, l, look]]))),
    31: ['Orchestral velocity', 'Sense', { help: 'Higher: the velocity changes the volume more.' }], 32: ['Orchestral velocity', 'Offset', { help: 'Higher: soft notes are louder.' }], 33: ['Orchestral velocity', 'Pedal velocity', { ...listed('Original|Fixed'), help: 'Fixed: the pedal part always plays at the level beside this.' }], 34: ['Orchestral velocity', 'Pedal fixed level'],
  },
  midi: {
    ...Object.fromEntries(CHANNELS.map((s, i) => [i, channel(i, s)])), ...Object.fromEntries(EXTERNAL.map((s, i) => [13 + i, channel(9 + i, s)])),
    9: ['MIDI', 'Drawbars by MIDI', { ...OFF_ON, help: 'Sound controller messages move the drawbars.' }], 10: ['MIDI', 'General controllers', { ...OFF_ON, help: 'Wheel brake, glide, rotary speed and rotary brake by general purpose controllers.' }], 11: ['MIDI', 'Program changes', { ...OFF_ON, help: 'On: a program change selects a registration.' }], 12: ['MIDI', 'Keyboards send to', listed('Internal|External')],
  },
  percussion: {
    0: ['Percussion levels', 'Soft level'], 1: ['Percussion levels', 'Normal level'], 2: ['Percussion levels', 'Slow time'], 3: ['Percussion levels', 'Fast time'], 4: ['Percussion levels', 'Recharge time', { help: 'How long the percussion needs before it sounds in full again.' }], 5: ['Percussion levels', 'Drawbar level', { help: 'The level of the drawbars while the percussion is on.' }],
    6: ['Crescendo', 'D Beam crescendo'], 7: ['Crescendo', 'Organ crescendo'], 8: ['Organ', 'Fold back', { ...OFF_ON, help: 'On: the lowest octave repeats the one above, as on old organs.' }], 9: ['Organ', 'Lower vibrato and chorus', listed('Lower and pedal|Lower')],
  },
  cabinet: {
    ...Object.fromEntries(split('level|rise time|fall time|fast speed|slow speed|spread').flatMap((s, i) => [[2 * i, ['Rotary woofer', `Woofer ${s}`]], [2 * i + 1, ['Rotary tweeter', `Tweeter ${s}`]]])),
    12: ['Rotary cabinet', 'Mic distance'], 13: ['Rotary cabinet', 'Randomize', { help: 'Higher: the rotors turn less evenly.' }], 14: ['Organ equalizer', 'Bass', FIVE], 15: ['Organ equalizer', 'Middle', FIVE], 16: ['Organ equalizer', 'Treble', FIVE],
    17: ['Rotary cabinet', 'Light follows', listed('Tweeter|Woofer')], 18: ['Outputs', 'Tone cabinet effects', { ...listed('All|To equalizer'), help: 'What the ROTARY TONE CABINET jack carries. All: ring modulator, overdrive, equalizer, amp, tone and reverb.' }], 19: ['Outputs', 'Reverb order', listed('Rotary > reverb|Reverb > rotary|Parallel')],
  },
  common: {
    0: ['Split', 'Split', { ...OFF_ON, help: 'Splits the lower manual.' }], 1: ['Split', 'Split point', { format: noteName }],
    2: ['D Beam', 'D Beam', OFF_ON], 3: ['D Beam', 'Function', listed('Crescendo|Rotary speed|Ring modulator|Wheel brake|Spring shock')], 4: ['D Beam', 'Rotary speed', listed('Slow / fast|Continuous')],
    5: ['Rotary', 'Slow / fast button', listed('Slow|Fast')], 6: ['Orchestral keyboard', 'Expression pedal', { ...listed('Normal|Upper orchestral|Lower orchestral|Lower and pedal orchestral'), help: 'The parts that the expression pedal changes.' }],
    ...Object.fromEntries(PARTS.flatMap((s, i) => [
      [7 + 5 * i, [`${s} part`, `${s} part`, OFF_ON]], [8 + 5 * i, [`${s} part`, 'Tone', { options: TONES[s].map((t, k) => [k, `${k + 1} ${t}`]), program: true }]], [9 + 5 * i, [`${s} part`, 'Level']], [10 + 5 * i, [`${s} part`, 'Octave', around(64)]], [11 + 5 * i, [`${s} part`, 'Expression', OFF_ON]],
    ])),
    22: ['Orchestral keyboard', 'Upper part plays on', listed('Upper|Lower')], 23: ['Orchestral keyboard', 'Lower part plays on', listed('Upper|Lower')], 24: ['Bender and aftertouch', 'Organ control', { ...OFF_ON, help: 'On: the bender and the lever change the organ as the System page says.' }],
    25: ['Bender and aftertouch', 'Bend range', { help: 'In semitones.' }], 26: ['Bender and aftertouch', 'Modulation sense'], 27: ['Bender and aftertouch', 'Aftertouch sense'], 49: ['Pedal part', 'Voice', listed('Poly|Mono')],
    ...Object.fromEntries(PARTS.flatMap((s, i) => [[28 + 7 * i, [`External ${s.toLowerCase()}`, 'Bank MSB', orOff()]], [30 + 7 * i, [`External ${s.toLowerCase()}`, 'Bank LSB', orOff()]], [32 + 7 * i, [`External ${s.toLowerCase()}`, 'Program Change Sent', orOff(1)]], [34 + 7 * i, [`External ${s.toLowerCase()}`, 'Sends', OFF_ON]]])),
  },
  organ: {
    ...Object.fromEntries(FEET.flatMap((s, i) => [[i, ['Drawbars', `Upper ${s}`, drawbar(s)]], [9 + i, ['Drawbars', `Lower ${s}`, drawbar(s)]]])), 18: ['Drawbars', "Pedal 16'", drawbar("16'")], 19: ['Drawbars', "Pedal 8'", drawbar("8'")],
    20: ['Pedal organ', 'Sustain', OFF_ON], 21: ['Pedal organ', 'Sustain time'], 22: ['Pedal organ', 'Attack', OFF_ON], 23: ['Pedal organ', 'Attack time'], 24: ['Pedal organ', 'Attack level'],
    25: ['Percussion', 'Percussion', OFF_ON], 26: ['Percussion', 'Harmonic', listed('Second|Third')], 27: ['Percussion', 'Volume', listed('Normal|Soft')], 28: ['Percussion', 'Decay', listed('Fast|Slow')],
    29: ['Tone wheels', 'Wheel type', { ...listed('Vintage 1|Vintage 2|Clean|Solid|Type 5'), help: 'The unit has five types. Type 5 is not in the manual and has no light on the unit.' }], 30: ['Tone wheels', 'Leakage', { help: 'The noise of the other wheels.' }], 31: ['Tone wheels', 'Key on click'], 32: ['Tone wheels', 'Key off click'],
  },
  effects: {
    0: ['Vibrato and chorus', 'Upper', OFF_ON], 1: ['Vibrato and chorus', 'Lower', OFF_ON], 2: ['Vibrato and chorus', 'Type', listed('V-1|V-2|V-3|C-1|C-2|C-3')], 3: ['Vibrato and chorus', 'Vintage', { ...listed("'50|'60|'70"), help: 'The years of the organ that it follows.' }],
    4: ['Rotary', 'Speed', { help: '0 is slow, 127 is fast.' }], 5: ['Rotary', 'Brake', OFF_ON], 6: ['Rotary', 'Bypass', { ...OFF_ON, help: 'On: the organ goes around the rotary speaker.' }], 7: ['Amp', 'Amp type', listed('Type I|Type II|Type III|Type IV')], 8: ['Amp', 'Overdrive', { format: (v) => (v ? String(v) : 'Off') }], 9: ['Amp', 'Tone', around(64)],
    10: ['Ring modulator', 'Ring modulator', OFF_ON], 11: ['Ring modulator', 'Frequency'], 12: ['Reverb', 'Type', listed('Room|Hall|Church|Spring')], 13: ['Reverb', 'Level'], 14: ['Reverb', 'Time'], 15: ['Orchestral effect', 'E.Piano chorus', { help: 'The chorus of the electric pianos.' }],
  },
};
const REG = A('10 00 00 00'), MAIN = new Set(['Drawbars', 'Percussion', 'Vibrato and chorus', 'Rotary', 'Amp', 'Tone wheels', 'Reverb', 'Ring modulator', 'Pedal organ']), page = (g) => (MAIN.has(g) ? 'organ' : /^External/.test(g) ? 'external' : 'orchestral');
const K = ckp({
  N, id: 'VK-88', model: MODEL, looks: LOOKS,
  blocks: {
    registration: [{ row: 'common', key: 'c', at: REG, section: page }, { row: 'organ', key: 'o', at: REG + A('00 10 00'), section: page }, { row: 'effects', key: 'f', at: REG + A('00 20 00'), section: page }],
    system: [
      { row: 'basic', key: 's', at: 0, section: () => 'system' }, { row: 'midi', key: 'm', at: A('00 01 00'), section: () => 'midi' },
      { row: 'percussion', key: 'q', at: A('00 02 00'), section: () => 'organ' }, { row: 'cabinet', key: 'r', at: A('00 03 00'), section: () => 'organ' },
    ],
  },
  channel: (ctx) => (ctx?.loaded?.has('system') ? ctx.data.system[35] & 15 : 0),
  demo(d, i, part) {
    d.set(range(9, (k) => (k < 3 || k > 8 - (i & 7) ? 8 : (i * (k + 1)) % 9)), part.organ.offset); d[part.organ.offset + 29] = i % 4; d[part.effects.offset + 12] = i % 4;
    PARTS.forEach((_, p) => { d[7 + 5 * p] = (i >> p) & 1; d[8 + 5 * p] = (i + p) % 8; });
    return d;
  },
});
const { BUILT, part, safe, defaults } = K, organ = part.organ.offset, fx = part.effects.offset;

// ------------------------------------------------------------------ the sounds behind the tones; the manual does not name them
const demo = (i) => (mem) => TONES[PARTS[i]][mem.get(REG + 8 + 5 * i)] ?? 'Tone';
const T = K.withTones(ckpTones({
  K, N, id: 'VK-88', uid: 'roland-vk88',
  places: {
    patch: [
      ...PARTS.map((s, i) => ({ key: s.toLowerCase(), label: `${s} part`, at: A(['11 60 00 00', '12 00 00 00', '12 20 00 00'][i]), demo: demo(i) })),
      { key: 'shock', label: 'Spring shock', at: A('13 00 00 00'), demo: () => 'SpringRev' },
    ],
    rhythm: [{ key: 'drums', label: 'Drums', at: A('13 30 00 00'), demo: () => 'VK Pop Kit' }],
  },
  synth: { saw: 'OB Pad' }, labels: { patch: 'Tone', rhythm: 'Drums' }, noFx: `the ${N} plays the effects of the registration`,
  note: 'Not in the manual. Heard at once. The unit loses your changes when you select another tone or registration: keep the sound in the library.',
}));

// ------------------------------------------------------------------ the editor
const TR = ckpTranslator({
  family: 'roland-vk88', size: BUILT.registration.size, init: () => defaults('registration'), safe: (d) => safe('registration', d), nameOf: () => '',
  organ: { bars: organ, allBars: 20, percussion: organ + 25, rotary: fx + 6, rotaryOff: true, speed: fx + 4, vibrato: [fx, fx + 2], overdrive: fx + 8 },
  parts: PARTS.map((s, i) => ({ on: 7 + 5 * i, level: 9 + 5 * i, octave: 10 + 5 * i, name: (d) => TONES[s][d[8 + 5 * i]] ?? 'Tone', tones: TONES[s].map((name, v) => ({ v, name })), put: (d, v) => { d[8 + 5 * i] = v; }, ...(i ? {} : { plain: { '': 'Synth Pad' } }) })),
  bend: 25, bendMax: 24, reverb: { type: fx + 12, level: fx + 13, names: ['Room', 'Hall', 'Church', 'Spring'] },
});
const def = {
  ...K.def,
  unitSetup: [
    { name: 'MIDI program change switch', value: 'ON', where: '[BANK] + [TONE WHEEL], then [6] with the light of [BANK] on', need: 'loading the registrations of the unit.', more: 'It is on when the unit leaves the factory. Turn the VIBRATO AND CHORUS knob to the right for ON.' },
  ],
  coverage: 'Edits the registration that plays: drawbars of both manuals and the pedals, orchestral parts, rotary and reverb, and the sounds behind the tones. Reads and stores all 64 registrations and the system settings. Checked with its own operating system in an emulator, not on hardware.',
  objects: [
    {
      key: 'registration', page: 'Registration', icon: '♫', label: 'Registration', autoLoad: true, ...K.object('registration'), category: () => 'organ',
      toCommon: (d) => TR.toCommon(d), fromCommon: (c, base) => TR.fromCommon(c, base),
      sections: [{ key: 'organ', label: 'Organ' }, { key: 'orchestral', label: 'Orchestral and keyboard' }, { key: 'external', label: 'External parts' }],
      layout: [
        { group: 'Drawbars', wide: true, rows: [barRow('Upper', 'o', 0, 9), barRow('Lower', 'o', 9, 9), barRow('Pedal', 'o', 18, 2)] },
        ...['Percussion', 'Vibrato and chorus', 'Rotary', 'Amp', 'Tone wheels', 'Reverb', 'Ring modulator', 'Pedal organ', ...PARTS.map((s) => `${s} part`), 'Orchestral keyboard', 'Orchestral effect', 'Split', 'Bender and aftertouch', 'D Beam', ...PARTS.map((s) => `External ${s.toLowerCase()}`)].map((group) => ({ group })),
      ],
      groupInfo: { Drawbars: { note: '0 is pushed in, 8 is pulled out.' }, 'External upper': { note: 'Sent to another instrument when you load the registration.' } },
      sendAll: { label: `Send to ${N}`, memory: false, build: (d, ctx) => K.write('registration', d, ctx.deviceId) },
      note: 'Edits the sound that plays, heard at once.',
      generator: { exclude: ['Split', 'Bender and aftertouch', 'D Beam', 'Orchestral keyboard', ...PARTS.map((s) => `External ${s.toLowerCase()}`)], parts: [{ key: 'organ', label: 'Organ', sections: ['organ'] }, { key: 'orchestral', label: 'Orchestral', sections: ['orchestral'] }] },
      slots: { ...K.slots, note: () => 'After Store, press VIBRATO AND CHORUS [UPPER] on the unit: this keeps the registration after power-off. Until then, the buttons of the unit wait for it.' },
    },
    ...T.objects,
    {
      key: 'system', page: 'System', icon: '⚙', label: 'System', mainlib: false, autoLoad: true, ...K.object('system'), sections: [{ key: 'system', label: 'System' }, { key: 'organ', label: 'Organ' }, { key: 'midi', label: 'MIDI' }],
      layout: ['Tuning', 'Pedals', 'Organ control', 'D Beam light', ...PARTS.map((s) => `${s} orchestral`), 'Orchestral velocity', 'Percussion levels', 'Organ', 'Organ equalizer', 'Rotary woofer', 'Rotary tweeter', 'Rotary cabinet', 'Crescendo', 'Outputs', 'MIDI', 'MIDI channel'].map((group) => ({ group })),
      note: 'Used at once. To keep the settings, hold [WRITE] on the unit and press the button of the registration that plays. This also stores the sound that plays there.',
      multi: { page: 'MIDI channels', label: 'Parts', count: CHANNELS.length + EXTERNAL.length, section: (i) => `ch${i}`, partLabel: (i) => [...CHANNELS, ...EXTERNAL][i], columns: [{ label: 'Channel', params: ['Channel'], role: 'channel' }], note: 'The control channel selects the registrations. The external parts send only.' },
    },
  ],
  _test: { ...K, T, LOOKS, PARTS, TONES, organ, fx, regLabel },
};
export default def;
