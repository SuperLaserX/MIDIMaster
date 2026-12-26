// Roland VK-8 (2002) and VK-8M (2003): the sound that plays (tone wheel organ with drawbars for two manuals and pedals, rotary, reverb;
// the VK-8 also one of eight other tones), the stored sounds and the system settings over SysEx. The two share a model ID and a map; each
// ignores what only the other has. Ranges and first values from their own OS (roland-ckp-fw.js, by tools/roland/ckp). docs/devices/roland-vk8.md
import { ckp, A, range, split, listed, around, noteName, drawbar, barRow, OFF_ON, CHANNEL, FEET, TUNE } from './roland-ckp.js';
import { ckpTranslator } from './roland-ckp-translate.js';
import { ckpTones } from './roland-ckp-tone.js';

const MODEL = [0x00, 0x4d], REG = A('10 00 00 00'), OTHER = { on: 8, tone: 9, level: 10, octave: 11 };
const TONES = split('Piano|Electric Piano 1|Electric Piano 2|Strings|Jazz Scat|Choir|Synth|Brass');
/** The tones 2 to 7 have a patch behind them; the piano and the brass come from another part of the OS. */
const hasPatch = (n) => n > 0 && n < 7, NO_PATCH = 'Piano and Brass have no tone that can be edited. Select one of the other six tones.';
const UNITS = {
  vk8: { N: 'VK-8', family: 0, word: 'Preset', perBank: 8, banks: 8, big: true },
  vk8m: { N: 'VK-8M', family: 1, word: 'Registration', perBank: 6, banks: 6, big: false },
};
const POLARITY = listed('Standard|Reverse'), FIVE = around(64);
const FOOT = listed('Rotary slow / fast|Rotary speed|Rotary brake|Other tones glide|Next preset|Overdrive|Other tones expression|D Beam sync|Crescendo|Ring modulator|Wheel brake|Spring shock');

export function vk8(which) {
  const { N, family, word, perBank, banks, big } = UNITS[which], DEV = `roland-${which}`, small = word.toLowerCase();
  const other = big ? 'VK-8M' : 'VK-8', none = (label) => ['Not used', label, { hidden: true, help: `Only the ${other} uses it. Kept as it is.` }];
  const only = (x) => (big ? x : none(x[1])), onlyM = (x) => (big ? none(x[1]) : x);
  // the parts with a MIDI channel, by the byte of the MIDI block
  const CHANNELS = Object.entries({ 0: 'Control', 1: 'Upper organ', 2: 'Lower organ', 3: 'Pedal organ', ...(big ? { 4: 'Other tones', 5: 'Drums' } : {}), 6: 'Spring shock' });

  const LOOKS = {
    basic: {
      0: ['Tuning', 'Master tune', TUNE], 4: only(['Tuning', 'Key transpose', around(64)]),
      5: only(['Pedals', 'Control pedal', FOOT]), 6: only(['Pedals', 'Control polarity', POLARITY]), 7: only(['Pedals', 'Hold polarity', POLARITY]),
      8: ['D Beam light', 'Light', listed('Normal|Multi')], 9: ['D Beam light', 'Auto color', { options: [[0, 'Off'], [1, '20 s'], ...range(9, (i) => [i + 2, `${i + 1} min`])], help: 'The time after which the button changes its color by itself.' }],
    },
    midi: {
      4: none('Other tones channel'), 5: none('Drums channel'),
      ...Object.fromEntries(CHANNELS.map(([at, name], i) => [at, ['MIDI channel', 'Channel', { ...CHANNEL, section: `ch${i}`, name }]])),
      7: ['MIDI', 'Drawbars by MIDI', { ...OFF_ON, help: 'Sound controller messages move the drawbars.' }], 8: ['MIDI', 'General controllers', { ...OFF_ON, help: 'Wheel brake, rotary speed and rotary brake by general purpose controllers.' }],
      9: ['MIDI', 'Program changes', { ...OFF_ON, help: `On: a program change selects a ${small}.` }], 10: ['MIDI', 'MIDI IN plays', { ...listed('Each part|Upper part'), help: 'Each part: by its channel (SEQUENCER MODE). Upper part: from every channel (SINGLE KEYBOARD MODE).' }],
    },
    percussion: {
      0: ['Organ', 'Key on click'], 1: ['Organ', 'Key off click'], 2: ['Percussion levels', 'Soft level'], 3: ['Percussion levels', 'Normal level'], 4: ['Percussion levels', 'Slow time'], 5: ['Percussion levels', 'Fast time'],
      6: ['Percussion levels', 'Recharge time', { help: 'How long the percussion needs before it sounds in full again.' }], 7: ['Percussion levels', 'Drawbar level', { help: 'The level of the drawbars while the percussion is on.' }],
      8: ['Crescendo', 'D Beam crescendo'], 9: only(['Crescendo', 'Organ crescendo']),
    },
    cabinet: {
      ...Object.fromEntries(split('level|rise time|fall time|fast speed|slow speed|spread').flatMap((s, i) => [[2 * i, ['Rotary woofer', `Woofer ${s}`]], [2 * i + 1, ['Rotary tweeter', `Tweeter ${s}`]]])),
      12: ['Rotary cabinet', 'Mic distance'], 13: ['Rotary cabinet', 'Randomize', { help: 'Higher: the rotors turn less evenly.' }], 14: ['Organ equalizer', 'Bass', FIVE], 15: ['Organ equalizer', 'Middle', FIVE], 16: ['Organ equalizer', 'Treble', FIVE],
      17: ['Rotary cabinet', 'Light follows', listed('Tweeter|Woofer')],
    },
    common: {
      0: only(['Split', 'Split', OFF_ON]), 1: only(['Split', 'Split point', { format: noteName }]), 2: only(['Other tones', 'Hold pedal', listed('Organ and other tones|Other tones')]),
      3: ['D Beam', 'D Beam', OFF_ON], 4: ['D Beam', 'Function', listed(`Crescendo|Rotary speed|Ring modulator|Wheel brake|Spring shock${big ? '' : '|Glissando'}`)], 5: ['D Beam', 'Rotary speed', listed('Slow / fast|Continuous')],
      6: ['Rotary', 'Slow / fast button', listed('Slow|Fast')], 7: only(['Expression pedal', 'Pedal changes', { ...listed('All|Other tones|Organ'), help: 'Other tones, Organ: the pedal brings in this sound beside the other one.' }]),
      [OTHER.on]: only(['Other tones', 'Other tones', OFF_ON]), [OTHER.tone]: only(['Other tones', 'Tone', { options: TONES.map((t, k) => [k, `${k + 1} ${t}`]), program: true }]), [OTHER.level]: only(['Other tones', 'Level']), [OTHER.octave]: only(['Other tones', 'Octave', FIVE]),
      12: only(['Other tones', 'Played by', listed('Upper part|Lower part|Pedal part')]), 13: only(['Split', 'Left side plays', { ...listed('Lower part|Pedal part'), help: 'The part on the left of the split point.' }]),
      14: onlyM(['Expression pedal', 'Pedal changes', { ...listed('Organ, then input|Organ and input|Organ'), help: 'The INPUT button: ACTIVE EXP, EXP, MIX. Input is the sound at the INPUT jacks.' }]),
    },
    organ: {
      ...Object.fromEntries(FEET.flatMap((s, i) => [[i, ['Drawbars', `Upper ${s}`, drawbar(s)]], [9 + i, ['Drawbars', `Lower ${s}`, drawbar(s)]]])), 18: ['Drawbars', "Pedal 16'", drawbar("16'")], 19: ['Drawbars', "Pedal 8'", drawbar("8'")],
      20: ['Percussion', 'Percussion', OFF_ON], 21: ['Percussion', 'Harmonic', listed('Second|Third')], 22: ['Percussion', 'Volume', listed('Normal|Soft')], 23: ['Percussion', 'Decay', listed('Fast|Slow')],
      24: ['Tone wheels', 'Wheel type', { ...listed('Vintage 1|Vintage 2|Clean|Type 4'), help: 'Vintage 1: an organ of the 70s. Vintage 2: of the 60s. Clean: no leakage. Type 4 is not in the manual, and the button on the unit does not select it.' }], 25: ['Tone wheels', 'Leakage', { help: 'The noise of the other wheels.' }],
    },
    effects: {
      0: ['Vibrato and chorus', 'Vibrato and chorus', OFF_ON], 1: ['Vibrato and chorus', 'Type', listed('V-1|V-2|V-3|C-1|C-2|C-3')], 2: ['Vibrato and chorus', 'Vintage', { ...listed("'50|'60|'70"), help: 'The years of the organ that it follows. The TONE WHEEL button on the unit changes this too.' }],
      3: ['Rotary', 'Speed', { help: '0 is slow, 127 is fast.' }], 4: ['Rotary', 'Brake', OFF_ON], 5: ['Rotary', 'Bypass', { ...OFF_ON, help: 'On: the organ goes around the rotary speaker.' }], 6: ['Amp', 'Amp type', listed('Type I|Type II|Type III|Type IV')], 7: ['Amp', 'Overdrive', { format: (v) => (v ? String(v) : 'Off') }], 8: ['Amp', 'Tone', around(64)],
      9: ['Ring modulator', 'Ring modulator', OFF_ON], 10: ['Ring modulator', 'Frequency'], 11: ['Reverb', 'Type', listed('Room|Hall|Church|Spring')], 12: ['Reverb', 'Level'], 13: ['Reverb', 'Time'], 14: only(['Other tones', 'E.Piano chorus', { help: 'The chorus of the two electric pianos.' }]),
    },
  };
  const ORGAN = ['Drawbars', 'Percussion', 'Vibrato and chorus', 'Rotary', 'Amp', 'Tone wheels', 'Reverb', 'Ring modulator'], page = () => 'organ';
  const system = (row, key, address, section) => ({ row, key, at: address, section: () => section });
  const K = ckp({
    N, id: N, model: MODEL, family, looks: LOOKS, stored: { word, banks, perBank, label: (i) => `${Math.floor(i / perBank) + 1}${(i % perBank) + 1}` },
    blocks: {
      registration: [['common', 'c', '00 00 00'], ['organ', 'o', '00 10 00'], ['effects', 'f', '00 20 00']].map(([row, key, a]) => ({ row, key, at: REG + A(a), section: page })),
      system: [system('basic', 's', 0, 'system'), system('midi', 'm', A('00 01 00'), 'midi'), system('percussion', 'q', A('00 02 00'), 'organ'), system('cabinet', 'r', A('00 03 00'), 'organ')],
    },
    channel: (ctx) => (ctx?.loaded?.has('system') ? ctx.data.system[midi] & 15 : 0),
    demo(d, i, part) {
      d.set(range(9, (k) => (k < 3 || k > 8 - (i & 7) ? 8 : (i * (k + 1)) % 9)), part.organ.offset); d[part.organ.offset + 24] = i % 3; d[part.effects.offset + 11] = i % 4;
      if (big) { d[OTHER.on] = i & 1; d[OTHER.tone] = (i + 4) % 8; }
      return d;
    },
  });
  const { BUILT, part, safe, defaults } = K, organ = part.organ.offset, fx = part.effects.offset, midi = part.midi.offset;

  // ---------------------------------------------------------------- the sounds behind the tones; the manuals do not name them
  const shock = { key: 'shock', label: 'Spring shock', at: A('13 00 00 00'), demo: () => 'SpringRev' };
  const T = K.withTones(ckpTones({
    K, N, id: N, uid: DEV,
    places: {
      patch: big ? [{ key: 'other', label: 'Other tones', at: A('11 60 00 00'), empty: async (read) => (hasPatch((await read(REG + OTHER.tone, 1))[0]) ? null : NO_PATCH), demo: (mem) => { const n = mem.get(REG + OTHER.tone); return hasPatch(n) ? TONES[n].slice(0, 12) : null; } }, shock] : [shock],
      rhythm: big ? [{ key: 'drums', label: 'Drums', at: A('13 30 00 00'), demo: () => 'VK Pop Kit' }] : [],
    },
    synth: {}, labels: { patch: big ? 'Tone' : 'Spring shock', rhythm: 'Drums' }, noFx: `the ${N} plays the effects of the ${small}`,
    note: big ? 'Not in the manual. Heard at once. The unit loses your changes when you select another tone: keep the sound in the library.' : 'The sound of the spring reverb that is hit. Not in the manual. Heard at once. The unit loses your changes at power-off: keep the sound in the library.',
  }));

  // ---------------------------------------------------------------- the editor
  const TR = ckpTranslator({
    family: DEV, size: BUILT.registration.size, init: () => defaults('registration'), safe: (d) => safe('registration', d), nameOf: () => '',
    organ: { bars: organ, allBars: 20, percussion: organ + 20, rotary: fx + 5, rotaryOff: true, speed: fx + 3, vibrato: [fx, fx + 1], overdrive: fx + 7 },
    parts: big ? [{ on: OTHER.on, level: OTHER.level, octave: OTHER.octave, name: (d) => TONES[d[OTHER.tone]] ?? 'Tone', tones: TONES.map((name, v) => ({ v, name })), put: (d, v) => { d[OTHER.tone] = v; }, plain: { '': 'Synth' } }] : [],
    reverb: { type: fx + 11, level: fx + 12, names: ['Room', 'Hall', 'Church', 'Spring'] },
  });
  const def = {
    ...K.def,
    unitSetup: big ? [
      { name: 'SUB KEYBOARD FUNCTION', value: 'OFF', where: 'Hold [UPPER] and [PEDAL], press [REVERB], then [3]', need: 'playing each part by its MIDI channel.', more: 'It is on when the unit leaves the factory: KEYBOARD IN then plays the lower part only. Turn the VIBRATO AND CHORUS knob to the left for OFF, then press [WRITE].' },
      { name: 'MIDI PROGRAM CHANGE SWITCH', value: 'ON', where: 'Hold [UPPER] and [PEDAL], press [REVERB], then [PRESET] and [5]', need: 'loading the presets of the unit.', more: 'It is on when the unit leaves the factory. Turn the VIBRATO AND CHORUS knob to the right for ON, then press [WRITE].' },
    ] : [
      { name: 'MIDI PROGRAM CHANGE SWITCH', value: 'ON', where: '[BANK] + [TONE WHEEL], [H-BAR PART] until green, then [3]', need: 'loading the registrations of the unit.', more: 'It is off when the unit leaves the factory. Turn the VIBRATO AND CHORUS knob to the right for ON, then press [WRITE]. Or use the System page.' },
      { name: 'MIDI IN FUNCTION', value: 'SEQUENCER MODE', where: 'Press [H-BAR PART] until it is lit', need: 'playing each part by its MIDI channel.', more: 'When the button is dark, every channel plays the upper part. The System page has the same setting.' },
    ],
    coverage: `Edits the ${small} that plays: drawbars of both manuals and the pedals, ${big ? 'other tones, ' : ''}rotary and reverb, and the ${big ? 'sounds behind the tones' : 'spring shock'}. Reads and stores all ${banks * perBank} ${small}s and the system settings. Checked with its own operating system in an emulator, not on hardware.`,
    objects: [
      {
        key: 'registration', page: word, icon: '♫', label: word, autoLoad: true, ...K.object('registration'), category: () => 'organ',
        toCommon: (d) => TR.toCommon(d), fromCommon: (c, base) => TR.fromCommon(c, base),
        layout: [
          { group: 'Drawbars', wide: true, rows: [barRow('Upper', 'o', 0, 9), barRow('Lower', 'o', 9, 9), barRow('Pedal', 'o', 18, 2)] },
          ...[...ORGAN.slice(1), ...(big ? ['Other tones', 'Split'] : []), 'Expression pedal', 'D Beam'].map((group) => ({ group })),
        ],
        groupInfo: { Drawbars: { note: '0 is pushed in, 8 is pulled out.' } },
        sendAll: { label: `Send to ${N}`, memory: false, build: (d, ctx) => K.write('registration', d, ctx.deviceId) },
        note: 'Edits the sound that plays, heard at once.',
        generator: { exclude: ['Split', 'D Beam', 'Expression pedal'] },
        slots: { ...K.slots, note: () => `After Store, press VIBRATO AND CHORUS [ON] on the unit: this keeps the ${small} after power-off. Until then, the buttons of the unit wait for it.` },
      },
      ...T.objects,
      {
        key: 'system', page: 'System', icon: '⚙', label: 'System', mainlib: false, autoLoad: true, ...K.object('system'), sections: [{ key: 'system', label: 'System' }, { key: 'organ', label: 'Organ' }, { key: 'midi', label: 'MIDI' }],
        layout: ['Tuning', ...(big ? ['Pedals'] : ['D Beam light']), 'Percussion levels', 'Organ', 'Organ equalizer', 'Rotary woofer', 'Rotary tweeter', 'Rotary cabinet', 'Crescendo', 'MIDI', 'MIDI channel'].map((group) => ({ group })),
        note: `Used at once. To keep the settings, hold [WRITE] on the unit and press the number of the ${small} that plays. This also stores the sound that plays there.`,
        multi: { page: 'MIDI channels', label: 'Parts', count: CHANNELS.length, section: (i) => `ch${i}`, partLabel: (i) => CHANNELS[i][1], columns: [{ label: 'Channel', params: ['Channel'], role: 'channel' }], note: `The control channel selects the ${small}s.` },
      },
    ],
    _test: { ...K, T, LOOKS, TONES, OTHER, organ, fx, midi, big, perBank, banks },
  };
  return def;
}
