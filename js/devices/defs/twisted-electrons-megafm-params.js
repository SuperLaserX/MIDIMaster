// Twisted Electrons MEGAfm: the controls of its sound and its settings, with the texts of its display. The bytes:
// -megafm-data.js; docs/devices/twisted-electrons-megafm.md.

import * as M from './twisted-electrons-megafm-data.js';

const { AT, OPS } = M;
const list = (names) => names.map((n, i) => [i, n]);
const OFF_ON = list(['Off', 'On']);
const quarter = (v) => `${v >> 2}${['', '.25', '.5', '.75'][v & 3]}`;
const half = (v) => `${v >> 1}${v & 1 ? '.5' : ''}`;
const parseNumber = (scale, max) => (t) => { const n = Number(String(t).replace(',', '.')); return Number.isFinite(n) ? Math.max(0, Math.min(max, Math.round(n * scale))) : null; };
const SHOWS = 'The display shows the whole number.';

/** A fader or knob kept as one byte: `shift` drops the bits a stored preset does not keep. */
const fader = (key, label, at, shift, nrpn, more = {}) => ({
  key, label, offset: at, min: 0, max: 255 >> shift, nrpn, control: 'fader',
  get: (d) => d[at] >> shift, set: (d, v) => { d[at] = v << shift; }, ...more,
});
const plain = (key, label, at, max, nrpn, more = {}) => ({ key, label, offset: at, min: 0, max, nrpn, ...more });
const amount = (key, label, at, nrpn, more = {}) => fader(key, label, at, 0, nrpn, { control: 'knob', format: quarter, parse: parseNumber(4, 255), ...more });

export const VOICE_MODES = ['Poly 12', 'Wide 6', 'Dual CH3', 'Unison', 'Wide 4', 'Wide 3'];
export const ARP_MODES = ['Off', 'Up', 'Down', 'Up and down', 'Random 1', 'Random 2', 'Sequence 1', 'Sequence 2'];
const ARP_TEXTS = ['OF', 'UP', 'dn', 'Ud', 'r1', 'r2', 'S1', 'S2'];
export const SHAPES = ['Square', 'Square, inverted', 'Triangle', 'Saw', 'Ramp', 'Random', 'Random, 8 steps', 'Random, 16 steps', 'Random, 32 steps'];
const SHAPE_TEXTS = ['S', 'S-', 'tr', 'SA', 'rA', '', '08', '16', '32'];
export const DIVISIONS = ['4 bars', '2 bars', '1 bar', '1/2', '1/3', '1/4', '1/6', '1/8', '1/12', '1/16', '1/24', '1/32', '1/48'];
const division = (v) => Math.floor((v * 12) / 255);
export const clocked = (ctx, key) => !!ctx?.data?.global?.[M.SETTING.get(key).at];
/** A rate: a number, or a note length while the unit follows a clock (its settings). */
const rate = (key, label, at, nrpn, clock, more = {}) => amount(key, label, at, nrpn, { ...more,
  dynamic: (_d, ctx) => (clocked(ctx, clock) ? { format: (v) => `${DIVISIONS[division(v)]} (${quarter(v)})`, help: 'A note length while a MIDI clock runs (Settings, MIDI clock).' } : {}) });

/** What the chip plays for each stored detune step: the unit looks its value up past the end of its table. */
export const DETUNE_HEARD = [0, 0, 0, 1, 1, 3, -1, -3];
const DETUNES = DETUNE_HEARD.map((x, i) => [i, `${i > 3 ? '+' : ''}${i - 3} (${x ? `plays ${x > 0 ? '+' : ''}${x}` : 'plays none'})`]);
const ratioText = (v) => `x${(v / 127 + 0.2).toFixed(2)}`;
const isDual = (d) => d[AT.voice] === 2;
export const ENVELOPE_MODES = ['Off', 'Saw lamp: up and down', 'Triangle lamp: falls again'];
const sections = ['voice', 'op1', 'op2', 'op3', 'op4', 'lfo', 'arp', 'links'];
const targetTitle = (g) => `${g === 'LFOs' ? 'LFO' : g} targets`;
export const SECTIONS = [['voice', 'Voice'], ['op1', 'OP1'], ['op2', 'OP2'], ['op3', 'OP3'], ['op4', 'OP4'], ['lfo', 'LFOs'], ['arp', 'Arp and sequence'], ['links', 'LFO targets']].map(([key, label]) => ({ key, label }));

const opParams = (n) => {
  const { at, rs } = OPS[n - 1], b = 1000 * (n + 1), k = (x) => `op${n}${x}`, s = { section: sections[n] };
  return [
    fader(k('detune'), 'Detune', at, 5, b, { ...s, group: `OP${n} Pitch`, control: 'list', options: DETUNES, dynamic: (d) => ({ hidden: isDual(d) }), help: 'The steps of the fader; the display shows 99 for the lowest three. The chip plays what is in brackets, in every firmware from 5.0 to 5.3.' }),
    { key: k('ratio'), label: 'Pitch ratio', offset: at, min: 0, max: 255, nrpn: b, control: 'knob', ...s, group: `OP${n} Pitch`, format: ratioText, dynamic: (d) => ({ hidden: !isDual(d) }),
      help: 'In Dual CH3 the detune fader sets this operator\'s own pitch. A stored preset keeps 8 steps of it.' },
    fader(k('mult'), 'Multiple', at + 1, 4, b + 1, { ...s, group: `OP${n} Pitch`, control: 'list', options: Array.from({ length: 16 }, (_, i) => [i, i ? String(i) : '.5']) }),
    fader(k('level'), 'Level', at + 2, 1, b + 2, { ...s, group: `OP${n} Level`, format: half, parse: parseNumber(2, 127), help: SHOWS }),
    fader(k('attack'), 'Attack', at + 4, 3, b + 3, { ...s, group: `OP${n} Envelope`, format: (v) => (v === 31 ? '31 (silent)' : String(v)), help: 'Higher is slower. At 31 the operator does not start.' }),
    fader(k('decay'), 'Decay', at + 5, 3, b + 4, { ...s, group: `OP${n} Envelope`, format: (v) => (v === 31 ? '31 (holds)' : String(v)), help: 'Higher is slower. At 31 the level stays.' }),
    fader(k('sustain'), 'Sustain level', at + 7, 4, b + 5, { ...s, group: `OP${n} Envelope`, help: 'Higher is louder.' }),
    fader(k('sustainRate'), 'Sustain rate', at + 6, 3, b + 6, { ...s, group: `OP${n} Envelope`, format: (v) => (v === 31 ? '31 (holds)' : String(v)), help: 'The fall after the decay while the key is held. Higher is slower.' }),
    fader(k('release'), 'Release', at + 8, 4, b + 7, { ...s, group: `OP${n} Envelope`, help: 'Higher is slower.' }),
    plain(k('env'), 'Loop', AT.env + n - 1, 2, b + 8, { ...s, group: `OP${n} Envelope`, options: list(ENVELOPE_MODES), help: 'Repeats the envelope while the key is held. On the unit: hold LOOP, move a fader of the operator, then select Saw or Triangle.' }),
    fader(k('rs'), 'Rate scaling', rs, 6, b + 9, { ...s, group: `OP${n} Level`, control: 'list', options: list(['0', '1', '2', '3']), help: 'Higher keys play faster envelopes. On the unit: hold LOOP and move the detune fader.' }),
  ];
};

const TARGET_NAMES = new Map([...OPS.flatMap((o, i) => [['Detune', 0], ['Multiple', 1], ['Level', 2], ['Attack', 4], ['Decay', 5], ['Sustain level', 7], ['Sustain rate', 6], ['Release', 8]].map(([l, x]) => [o.at + x, [`OP${i + 1}`, l]])),
  ...[1, 2, 3].flatMap((n) => [[34 + 2 * n, ['LFOs', `LFO ${n} rate`]], [35 + 2 * n, ['LFOs', `LFO ${n} depth`]]]),
  [42, ['Other', 'Algorithm']], [43, ['Other', 'Feedback']], [46, ['Other', 'Arp rate']], [47, ['Other', 'Arp range']], [48, ['Other', 'Vibrato rate']], [49, ['Other', 'Vibrato depth']], [50, ['Other', 'Fat']]]);
export const targetName = (t) => TARGET_NAMES.get(t)?.join(' ').replace('LFOs ', '').replace('Other ', '') ?? `target ${t}`;
const linkParams = [0, 1, 2].flatMap((l) => [...TARGET_NAMES].map(([t, [group, label]]) => ({
  key: `link${l + 1}_${t}`, label, section: 'links', group: targetTitle(group), offset: M.linkAt(l, t).at, min: 0, max: 1, options: OFF_ON, control: 'switch', nrpn: 1000 + l,
  get: (d) => M.linked(d, l, t), set: (d, v) => M.setLink(d, l, t, v), value: (d) => (t << 1) | M.linked(d, l, t),
})));

export const stepText = (v) => (v === M.REST ? 'Rest' : v === 127 ? '0' : `${v > 127 ? '+' : ''}${v - 127}`);
const parseStep = (t) => { if (/^\s*r/i.test(t)) return M.REST; const n = Number(t); return Number.isFinite(n) ? Math.max(0, Math.min(254, Math.round(n) + 127)) : null; };
const cents = (v) => 1200 * Math.log2((1 + v / 255) / (1 + 128 / 255));

export const SOUND = [
  { ...fader('algorithm', 'Algorithm', 42, 5, 231), section: 'voice', group: 'Algorithm', control: 'list', options: list(['1', '2', '3', '4', '5', '6', '7', '8']) },
  { ...fader('feedback', 'Feedback', 43, 5, 230), section: 'voice', group: 'Algorithm', control: 'knob', help: 'Of operator 1.' },
  plain('voiceMode', 'Voice mode', AT.voice, 5, 208, { section: 'voice', group: 'Voices', options: list(VOICE_MODES),
    help: 'Not used while MPE is on. Wide 4 lights all four lamps, Wide 3 the last three.' }),
  amount('fat', 'Fat', 50, 228, { section: 'voice', group: 'Voices', help: `Spreads the voices in pitch. ${SHOWS}` }),
  plain('glide', 'Glide', AT.glide, 15, 221, { section: 'voice', group: 'Voices', control: 'knob', value: (d) => d[AT.glide] << 4, help: 'On the unit: hold VOICE MODE and turn FAT.' }),
  plain('octave', 'Octave', AT.octave, 3, 209, { section: 'voice', group: 'Pitch and volume', options: [[0, '0'], [1, '1 (+2 octaves)'], [2, '2 (+4 octaves)'], [3, '3 (+6 octaves)']], help: 'The display shows 0 to 3. Each step raises the sound by two octaves.' }),
  plain('fine', 'Fine tune', AT.fine, 255, 220, { section: 'voice', group: 'Pitch and volume', control: 'knob', format: (v) => `${cents(v) > 0 ? '+' : ''}${Math.round(cents(v))} cents`, help: 'The display shows 32 to 0 below the middle and 0 to 32 above it. On the unit: hold VOICE MODE and turn VOLUME.' }),
  { key: 'volume', label: 'Volume', section: 'voice', group: 'Pitch and volume', offset: AT.volume, min: 0, max: 127, nrpn: 229, control: 'knob', format: half, parse: parseNumber(2, 127),
    get: (d) => d[AT.volume] >> 1, set: (d, v) => { d[AT.volume] = v << 1; }, help: `Each preset keeps its own (Settings can ignore it). ${SHOWS}` },
  rate('vibRate', 'Vibrato rate', 48, 501, 'vibClock', { section: 'voice', group: 'Vibrato', format: (v) => `${v >> 3}${v & 7 ? `.${Math.floor((v & 7) * 1.25)}` : ''}`, parse: parseNumber(8, 255), help: `${SHOWS} 0: no vibrato.` }),
  amount('vibDepth', 'Vibrato depth', 49, 502, { section: 'voice', group: 'Vibrato', help: SHOWS }),
  ...[1, 2, 3, 4].flatMap(opParams),
  ...[0, 1, 2].flatMap((i) => {
    const g = { section: 'lfo', group: `LFO ${i + 1}` };
    return [
      plain(`lfo${i + 1}shape`, 'Shape', AT.shape + i, 8, 100 + i, { ...g, options: SHAPES.map((x, v) => [v, SHAPE_TEXTS[v] ? `${x} (${SHAPE_TEXTS[v]})` : x]), help: 'A stored preset keeps only Random; its length stays as it is set on the unit.' }),
      rate(`lfo${i + 1}rate`, 'Rate', 36 + 2 * i, 222 + i, `lfoClock${i + 1}`, { ...g, help: `${SHOWS} At 0 the LFO stands still: ${['velocity', 'the mod wheel', 'aftertouch'][i]} can then move its targets directly.` }),
      amount(`lfo${i + 1}depth`, 'Depth', 37 + 2 * i, 225 + i, { ...g, help: SHOWS }),
      plain(`lfo${i + 1}loop`, 'Loop', AT.loop + i, 1, 103 + i, { ...g, options: OFF_ON, control: 'switch' }),
      plain(`lfo${i + 1}retrig`, 'Retrigger', AT.retrig + i, 1, 106 + i, { ...g, options: OFF_ON, control: 'switch', help: 'Starts again with each key.' }),
    ];
  }),
  plain('arpMode', 'Mode', AT.arp, 7, 300, { section: 'arp', group: 'Arpeggiator', options: ARP_MODES.map((x, i) => [i, `${x} (${ARP_TEXTS[i]})`]), help: 'Sequence 1 plays the steps by itself. Sequence 2 goes one step on with each key.' }),
  { ...amount('arpRate', 'Rate', 46, 302, { section: 'arp', group: 'Arpeggiator', help: SHOWS }),
    // a loaded preset counts the note length in another way than the knob does (firmware 5.0 to 5.3)
    dynamic: (_d, ctx) => (clocked(ctx, 'arpClock') ? { format: (v) => { const set = DIVISIONS[division(v)], loaded = DIVISIONS[Math.floor((v * 10) / 255)]; return `${set}${loaded === set ? '' : `, loaded ${loaded}`} (${quarter(v)})`; },
      help: 'A note length while a MIDI clock runs. The unit plays the longer one (loaded) after it loads the preset, until the rate is moved.' } : {}) },
  { ...fader('arpRange', 'Range', 47, 6, 303), section: 'arp', group: 'Arpeggiator', control: 'list', options: list(['1 octave', '2 octaves', '3 octaves', '4 octaves']), get: (d) => d[47] >> 6, set: (d, v) => { d[47] = v << 6; } },
  { key: 'steps', label: 'Steps', section: 'arp', group: 'Sequence', offset: AT.steps, min: 1, max: 16, control: 'list', seq: true, options: Array.from({ length: 16 }, (_, i) => [i + 1, String(i + 1)]) },
  ...Array.from({ length: 16 }, (_, i) => ({ key: `step${i + 1}`, label: `Step ${i + 1}`, section: 'arp', group: 'Sequence', offset: AT.seq + i, min: 0, max: i ? 255 : 254, default: 127, seq: true, format: stepText, parse: parseStep,
    ...(i ? {} : { help: 'The first step cannot rest: the unit would load its own sequence in place of a preset that starts so.' }) })),
  ...linkParams,
];

const LINK_GROUPS = ['OP1', 'OP2', 'OP3', 'OP4', 'LFOs', 'Other'];
export const LAYOUT = [
  { group: 'Algorithm', wide: true }, { group: 'Voices' }, { group: 'Pitch and volume' }, { group: 'Vibrato' },
  ...[1, 2, 3, 4].flatMap((n) => [`OP${n} Pitch`, `OP${n} Level`, `OP${n} Envelope`].map((group) => ({ group }))),
  { group: 'LFO 1' }, { group: 'LFO 2' }, { group: 'LFO 3' }, { group: 'Arpeggiator' }, { group: 'Sequence', wide: true },
  ...LINK_GROUPS.map((g) => ({ group: targetTitle(g), rows: [0, 1, 2].map((l) => ({ label: `LFO ${l + 1}`, keys: [...TARGET_NAMES].filter(([, [x]]) => x === g).map(([t]) => `link${l + 1}_${t}`) })) })),
];

// ------------------------------------------------------------------ settings
const CHANNELS = Array.from({ length: 16 }, (_, i) => [i + 1, String(i + 1)]);
const setting = (key, label, group, more = {}) => { const s = M.SETTING.get(key); return { key, label, group, offset: s.at, min: s.min, max: s.max, setting: key, ...(s.max === 1 && !more.options ? { options: OFF_ON, control: 'switch' } : {}), ...more }; };
/** The five settings without a message of their own: read and written in the unit's tool mode. */
const tool = (key, label, group, more = {}) => setting(key, label, group, { ...more,
  dynamic: (d, ctx) => (d[M.VERSION_AT] === 0 ? { hidden: true } : (ctx?.channel ?? 0) === 15 ? { readOnly: true, help: 'Not while the MEGAfm listens on channel 16: these messages would move its knobs.' } : {}) });
export const SETTINGS = [
  setting('priority', 'Note priority', 'Playing', { options: [[0, 'Low (Lo)'], [1, 'High (hi)'], [2, 'Last (LA)']], help: 'In Dual CH3 and Unison.' }),
  setting('mpe', 'MPE', 'Playing', { help: 'On: 12 voices, one MIDI channel each. The voice mode is not used.' }),
  setting('fatMode', 'Fat range', 'Playing', { options: [[0, 'Semitone (1S)'], [1, 'Octave (1o)']], control: 'list' }),
  setting('fatSpread', 'Fat spread', 'Playing'),
  tool('fatTuning', 'New fat tuning', 'Playing'),
  tool('wideModes', 'Wide 4 and Wide 3 on the button', 'Playing', { help: 'Adds the two modes to the VOICE MODE button. The voice mode here reaches them always.' }),
  setting('stereo', 'Stereo in Dual CH3', 'Playing', { help: 'On: both chips play each note. Off: they take turns.' }),
  setting('ignoreVol', 'Ignore the preset volume', 'Playing'),
  setting('lfoVel', 'Velocity to LFO 1 depth', 'Modulation'), setting('lfoMod', 'Mod wheel to LFO 2 depth', 'Modulation'), setting('lfoAt', 'Aftertouch to LFO 3 depth', 'Modulation'),
  ...[1, 2, 3].map((n) => setting(`lfoClock${n}`, `LFO ${n}`, 'MIDI clock')), setting('arpClock', 'Arpeggiator', 'MIDI clock'), setting('vibClock', 'Vibrato', 'MIDI clock'),
  tool('channel', 'MIDI channel', 'MIDI', { options: CHANNELS, control: 'list', help: 'On the unit: hold ARP MODE and press PRESET UP or DOWN.', after: (_d, v) => `The MEGAfm now listens on channel ${v}. Select it in the editor too.` }),
  tool('bendUp', 'Pitch bend up', 'MIDI', { control: 'list', options: Array.from({ length: 48 }, (_, i) => [i + 1, `${i + 1} semitone${i ? 's' : ''}`]) }),
  tool('bendDown', 'Pitch bend down', 'MIDI', { control: 'list', options: Array.from({ length: 48 }, (_, i) => [i + 1, `${i + 1} semitone${i ? 's' : ''}`]) }),
  setting('thru', 'MIDI thru', 'MIDI', { help: 'On: the unit passes on what it receives and sends no knobs.' }),
  setting('pickup', 'Knobs pick up', 'Panel', { help: 'A knob works from the point where it meets the stored value.' }),
  setting('feedback', 'Show MIDI changes', 'Panel', { help: 'The display shows each value that comes over MIDI.' }),
  setting('brightness', 'Brightness', 'Panel', { control: 'knob' }),
];
export const SETTINGS_LAYOUT = ['Playing', 'Modulation', 'MIDI clock', 'MIDI', 'Panel'].map((group) => ({ group }));
