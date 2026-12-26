// The Roland RD-700GX (2008), RD-700NX (2010) and RD-300NX (2011): one address map in two generations. This module builds the editor of
// each from its descriptor (roland-rd700gx.js, roland-rd700nx.js, roland-rd300nx.js) and the tables of its own operating system
// (roland-rdgx-fw.js). docs/devices/roland-rd700gx.md
//
// GX: a setup has 16 parts and four keyboard zones that play them. NX: a live set has four layers, each with its own tone.
// The sound that plays is in the temporary area. Only the [WRITE] button of the unit stores it.
import { rq1, dt1, dt1Chunks, readBlock, intToAddr, addrToInt, parseDt1 } from '../../core/midi/roland.js';
import * as fw from './roland-rdgx-fw.js';
import { A, range, split, listed, around, noteName, signed, drawbar, orOff, OFF_ON, CHANNEL, FEET } from './roland-ckp.js';
import { fxLabel, fxLook, typeNames, isNoteSwitch } from './roland-rdgx-texts.js';
import { rdgxTranslator } from './roland-rdgx-translate.js';

const ZERO = 32768, HIDDEN = 'Not in the manual.', ZONES = split('Upper 1|Upper 2|Lower 1|Lower 2');
const at3 = (msb, lsb, pc) => msb * 16384 + lsb * 128 + pc, num3 = (n) => String(n).padStart(3, '0');
const nib = (v, n = 4) => range(n, (i) => (v >> (4 * (n - 1 - i))) & 15);
const valueAt = (d, at, n) => { let v = n > 1 ? 0 : d[at]; if (n > 1) for (let i = 0; i < n; i++) v = v * 16 + (d[at + i] & 15); return v; };
const low = (s) => s.charAt(0).toLowerCase() + s.slice(1);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ------------------------------------------------------------------ texts of the values
const CC = { 1: 'Modulation', 2: 'Breath', 4: 'Foot type', 5: 'Portamento time', 6: 'Data entry', 7: 'Volume', 8: 'Balance', 10: 'Pan', 11: 'Expression', 16: 'General purpose 1', 17: 'General purpose 2', 18: 'General purpose 3', 19: 'General purpose 4', 64: 'Hold 1', 65: 'Portamento', 66: 'Sostenuto', 67: 'Soft', 68: 'Legato', 69: 'Hold 2', 71: 'Resonance', 72: 'Release time', 73: 'Attack time', 74: 'Cutoff', 75: 'Decay time', 76: 'Vibrato rate', 77: 'Vibrato depth', 78: 'Vibrato delay', 80: 'General purpose 5', 81: 'General purpose 6', 82: 'General purpose 7', 83: 'General purpose 8', 84: 'Portamento control', 91: 'Reverb', 92: 'Tremolo', 93: 'Chorus', 94: 'Celeste', 95: 'Phaser' };
export const ccName = (n) => `CC ${n}${CC[n] ? ` ${CC[n]}` : ''}`;
export const pick = (l) => ({ options: l.flatMap((s, i) => (s ? [[i, s]] : [])), control: 'list' });
const PEDAL = split('Bend up|Bend down|Aftertouch|Octave up|Octave down|Start / stop|Tap tempo');
const COUPLE = split('Off|Couple +1 octave|Couple -1 octave|Couple +2 octaves|Couple -2 octaves|Couple +5th|Couple -4th|Octave up|Octave down|Start / stop|Tap tempo');
const FX_JOBS = split('Multi-effect 1 on / off|Multi-effect 2 on / off|Multi-effect 1 control|Multi-effect 2 control');
const JOBS = {
  gx: { cc: ['Off', ...range(31, (i) => ccName(i + 1)), ...range(63, (i) => ccName(i + 33))], pedal: [...PEDAL, 'Rhythm play / stop', 'Arpeggio on / off', 'Song play / stop', 'Audio Key on / off', ...FX_JOBS], more: ['Next setup', 'Previous setup'], slider: PEDAL.slice(0, 3), button: [...COUPLE, 'Song play / stop'], buttonMore: ['Next setup', 'Previous setup', 'Panel lock'] },
  nx: { cc: ['Off', ...range(128, ccName)], pedal: [...PEDAL, 'Rhythm play / stop', 'Song play / stop', 'Song to the start', ...FX_JOBS, 'Rotary speed', 'Sound Focus value'], more: ['Next live set', 'Previous live set'], slider: [...PEDAL.slice(0, 3), ...FX_JOBS.slice(2)], button: [...COUPLE, 'Song play / stop', 'Song to the start', 'Song back', 'Song forward', ...FX_JOBS.slice(0, 2), 'Rotary speed'], buttonMore: ['Next live set', 'Previous live set', 'Panel lock'] },
};
const SOURCE = pick(['Off', ...range(95, (i) => (i === 31 ? 'Off (32)' : ccName(i + 1))), 'Pitch bend', 'Aftertouch', ...range(4, (i) => `System control ${i + 1}`)]);
const KEY = { format: (v) => noteName(21 + v) }, PAN = { format: (v) => (v < 64 ? `L${64 - v}` : v > 64 ? `${v - 64}R` : '0') }, SIGNED = around(64), SEMI = { ...around(64), help: 'In semitones.' }, CENTS = { ...around(64), help: 'In cents.' };
const DB = { format: (v) => `${signed((v - 64) / 5, 1)} dB` }, Q = listed('0.5|1.0|2.0|4.0|8.0'), SHAPE = listed('Shelving|Peaking'), VELOCITY = { format: (v) => (v ? String(v) : 'Real'), help: 'Real: by the force of the keys. A number: always this velocity.' };
const hz = (s) => ({ options: split(s).map((x, i) => [i, `${x.replace('k', ' k')}${x.includes('k') ? '' : ' '}Hz`]) }), THIRDS = '16|20|25|31|40|50|63|80|100|125|160|200|250|315|400|500|630|800|1k|1.25k|1.6k|2k|2.5k|3.15k|4k|5k|6.3k|8k|10k|12.5k|16k', FREQ = hz(THIRDS), part = (from, n) => hz(split(THIRDS).slice(from, from + n).join('|'));
const RATIO = listed('1:1.0|1:1.1|1:1.2|1:1.4|1:1.6|1:1.8|1:2.0|1:2.5|1:3.2|1:4.0|1:5.6|1:8.0|1:16|1:infinite'), OUT = split('MIDI OUT 1|MIDI OUT 2|MIDI OUT 3|USB'), PORTS = { PORT: pick(['All', ...OUT]), PORT_INT: pick(['All', 'Internal', ...OUT]) };
const MODE = (s) => ({ ...listed(s === 'gx' ? 'Setup|System' : 'Live set|System') }), POLARITY = listed('Standard|Reverse'), ZONE = listed(ZONES.join('|')), SLIDER = listed(FEET.join('|'), 1);
const HALF = { format: (v) => signed((v - 512) / 10, 1) }, TUNING = { format: (v) => `${(440 * 2 ** ((v - 1024) / 12000)).toFixed(1)} Hz`, help: 'In steps of 0.1 cent.' };

/** The RD-300NX has one multi-effect, one MIDI OUT and three layers: it has no use for some of the values. */
const ONE = (l) => l.map((s) => (/^Multi-effect 2/.test(s) ? null : s.replace(/^Multi-effect 1/, 'Multi-effect')));
const SMALL = { pedal: ONE(JOBS.nx.pedal), slider: ONE(JOBS.nx.slider), button: ONE(JOBS.nx.button) }, PORTS_SMALL = { PORT: pick(['All', 'MIDI OUT', null, null, 'USB']), PORT_INT: pick(['All', 'Internal', 'MIDI OUT', null, null, 'USB']) };

/** By block and by the name of the value in the OS: [card, label, more]. A value that is not here is kept as it is and not shown. */
export function looks(U) {
  const g = U.gx ? 'gx' : 'nx', J = U.small ? { ...JOBS.nx, ...SMALL } : JOBS[g], { PORT, PORT_INT } = U.small ? PORTS_SMALL : PORTS, name4 = (z) => (U.small && z === 'Lower 1' ? 'Lower' : z), own = U.gx ? 'setup' : 'live set', fcSystem = pick([...J.cc, ...J.pedal, ...J.more]), fcSet = pick([...J.cc, ...J.pedal]), slider = pick([...J.cc, ...J.slider]);
  const bands = (card) => Object.fromEntries(['Low', 'Mid', 'High'].flatMap((b) => [['Attack time', 'attack', {}], ['Release time', 'release', {}], ['Threshold', 'threshold', { format: (v) => `${v - 36} dB` }], ['Ratio', 'ratio', RATIO], ['Level', 'level', { format: (v) => `${v} dB` }]].map(([n, label, x]) => [`${b} band ${n}`, [`${card}: ${low(b)} band`, `${b} ${label}`, x]])));
  const split2 = (card) => (U.gx ? { 'Split Freq Low': [card, 'Low / mid split', part(11, 7)], 'Split Freq High': [card, 'Mid / high split', part(21, 7)] } : { 'Split Freq Low': [card, 'Low / mid split', part(4, 14)], 'Split Freq High': [card, 'Mid / high split', part(14, 14)] });
  const receive = (card) => Object.fromEntries([['Bank Select Switch', 'bank select'], ['Program Change Switch', 'program change'], [U.gx ? 'Bender Switch' : 'Bender Switch#2', 'pitch bend'], [U.gx ? 'Modulation Switch' : 'Modulation Switch#2', 'modulation'], ['Volume Switch', 'volume'], ['Pan Switch', 'pan'], ['Hold-1 Switch', 'hold 1'], ['Expression', 'expression']].map(([n, s]) => [`Receive ${n}`, [card, `Receive ${s}`, OFF_ON]]));
  const keys = (card) => ({
    'Keyboard Range Lower': [card, 'Lowest key', KEY], 'Keyboard Range Upper': [card, 'Highest key', KEY], 'Velocity Range Lower': [card, 'Lowest velocity'], 'Velocity Range Upper': [card, 'Highest velocity'], 'Velocity Sensitivity': [card, 'Velocity sensitivity', SIGNED], 'Velocity Max': [card, 'Velocity limit'], 'keyboard Transpose': [card, 'Transpose', SEMI],
  });
  const controllers = (card, pre = '') => Object.fromEntries([['Damper Switch', 'Damper pedal'], ['FC1 Switch', 'Pedal FC1'], ['FC2 Switch', 'Pedal FC2'], ['Modulation Switch', 'Modulation'], ['Bender Switch', 'Pitch bend'], ['Control Switch (MFX)', 'Multi-effect knobs'], ...ZONES.flatMap((z) => ['Swtch', 'Switch'].map((w) => [`Control Slider ${w} (${z.replace(' ', '').toUpperCase()})`, `Slider ${name4(z)}`])), ['S1 Switch', 'Button S1'], ['S2 Switch', 'Button S2']].map(([n, s]) => [`${pre}${n}`, [card, s, OFF_ON]]));
  const sent = [['Level', 'Level (CC# 7)', 'Level and pan', 'Level'], ['Pan', 'Pan(CC# 10)', 'Level and pan', 'Pan', PAN], ['Coarse Tune', 'Coarse Tune', 'Tuning', 'Coarse tune', SEMI], ['Fine Tune', 'Fine Tune', 'Tuning', 'Fine tune', CENTS], ['Mono/Poly', 'Mono/Poly', 'Portamento', 'Voice', listed('Mono|Poly')], ['Portamento', 'Portamento Switch Value', 'Portamento', 'Portamento', OFF_ON], ['Portamento Time', 'Portamento Time', 'Portamento', 'Portamento time'],
    ...['Cutoff', 'Resonance', 'Attack Time', 'Decay Time', 'Release Time'].map((s) => [s, s, 'Sound', s.replace(' T', ' t'), SIGNED]), ['Pitch Bend Range', 'Pitch Bend Range', 'Tuning', 'Bend range', { help: 'In semitones.' }], ['Modulation Depth', 'Modulation Depth', 'Tuning', 'Modulation depth', { help: 'In cents.' }], ['Chorus Level', 'Chorus Level', 'Level and pan', 'Chorus'], ['Reverb Level', 'Reverb Level', 'Level and pan', 'Reverb']];
  const EQ = (band, n = '') => ({ [`EQ ${band} Frequency${n ? '#2' : ''}`]: ['Equalizer', `${band}${n && ' 2'}${band === 'Mid' && !n ? ' 1' : ''} frequency`, FREQ], [`EQ ${band} Gain${n ? '#2' : ''}`]: ['Equalizer', `${band}${n && ' 2'}${band === 'Mid' && !n ? ' 1' : ''} gain`, DB], [`EQ ${band} Q${n ? '#2' : ''}`]: ['Equalizer', `${band}${n && ' 2'}${band === 'Mid' && !n ? ' 1' : ''} Q`, Q] });
  const tuneTen = around(64), wheelOnly = { only: 'wheel' };
  const all = {
    system: {
      'Master Tune': ['Tuning and level', 'Master tune', TUNING], 'Master Level': ['Tuning and level', 'Master level'], 'Audio Level': ['Tuning and level', 'Audio level', { help: 'The level of songs from USB memory and of Audio Key.' }],
      'EQ Mode': ['From', 'Equalizer from', { ...MODE(g), help: `System: the equalizer stays when you select another ${own}.` }], 'SoundControl Mode': ['From', 'Compressor from', MODE(g)], 'Pedal Mode': ['From', 'Pedals from', MODE(g)], 'S1S2 Mode': ['From', 'S1 and S2 from', MODE(g)], 'S1/S2 Mode': ['From', 'S1 and S2 from', MODE(g)], 'Tone Remain': ['Tuning and level', 'Tone remain', { ...OFF_ON, help: 'On: held notes sound on when you select another tone.' }],
      ...Object.fromEntries(['SETUP', 'Live Set'].map((s) => [`${s} Control Channel`, ['MIDI', 'Control channel', { options: [...range(16, (i) => [i, String(i + 1)]), [16, 'Off']], help: `A program change on this channel selects a ${own}.` }]])),
      'Clock Source': ['MIDI', 'Clock', listed('Internal|MIDI')], 'Clock Out': ['MIDI', 'Clock out', OFF_ON],
      'Damper Polarity': ['Pedals', 'Damper polarity', POLARITY], 'FC1 Polarity': ['Pedals', 'FC1 polarity', POLARITY], 'FC2 Polarity': ['Pedals', 'FC2 polarity', POLARITY], 'System FC1 Assign': ['Pedals', 'Pedal FC1', fcSystem], 'System FC2 Assign': ['Pedals', 'Pedal FC2', fcSystem],
      ...Object.fromEntries(['S1', 'S2'].map((s) => [`System ${s} Assign`, ['Pedals', `Button ${s}`, pick([...J.button, ...J.buttonMore])]])),
    },
    sound: { 'Compressor Switch': ['Compressor', 'Compressor', OFF_ON], ...bands('Compressor'), ...split2('Compressor'), 'Knob Value': ['Compressor', 'Knob', { format: (v) => (v ? String(v) : 'Original') }] },
    setSound: { 'SoundControl Switch': ['Compressor', 'Compressor', OFF_ON], ...bands('Compressor'), ...split2('Compressor') },
    vlink: { 'V-Link Switch': ['V-LINK', 'V-LINK', OFF_ON], Switch: ['V-LINK', 'V-LINK', OFF_ON], Mode: ['V-LINK', 'Mode', listed('Bank and program|Note')], 'Lowest No': ['V-LINK', 'Lowest number'], 'Transmit Channel': ['V-LINK', 'Channel', CHANNEL], 'Output Port': ['V-LINK', 'Port', PORT], 'Key Range Lower': ['V-LINK', 'Lowest key', KEY], 'Key Range Upper': ['V-LINK', 'Highest key', KEY], 'Local Control': ['V-LINK', 'Local control', OFF_ON] },
    common: {
      ...(U.gx ? {} : Object.fromEntries(range(16, (i) => [`Voice Reserve ${i + 1}`, ['Voice reserve', `Part ${i + 1}`, { format: (v) => (v === 64 ? 'Full' : String(v)) }]]))),
      ...Object.fromEntries(['SETUP', 'Live Set'].map((s) => [`${s} Tempo`, ['Rhythm', 'Tempo', { max: 255, help: 'Beats per minute. The unit takes no more than 255 over MIDI.' }]])),
      'FC 1 Assign': ['Pedals and buttons', 'Pedal FC1', fcSet], 'FC 2 Assign': ['Pedals and buttons', 'Pedal FC2', fcSet], 'MFX Knob1 Assgin': ['Pedals and buttons', 'Control knob 1', listed('Off|Multi-effect 1|Tempo')], 'MFX Knob2 Assgin': ['Pedals and buttons', 'Control knob 2', listed('Off|Multi-effect 2|Tempo')],
      'S1 Assign': ['Pedals and buttons', 'Button S1', pick(J.button)], 'S2 Assign': ['Pedals and buttons', 'Button S2', pick(J.button)], 'S1 State': ['Pedals and buttons', 'S1 state', OFF_ON], 'S2 State': ['Pedals and buttons', 'S2 state', OFF_ON],
      'Slider Select': ['Sliders', 'Sliders set', listed(U.gx ? 'Zone level|Controllers' : 'Layer level|Controllers')], ...Object.fromEntries(ZONES.map((z) => [`Slider Assign (${z.replace(' ', '').toUpperCase()})`, ['Sliders', name4(z), slider]])),
      'Sound Focus Switch': ['Sound Focus', 'Sound Focus', OFF_ON], 'Sound Focus Assign': ['Sound Focus', 'Type', { ...listed(U.small ? 'Off|Piano|EP 1|EP 2|EP 3|Tone 1|Tone 2' : 'Off|Piano type 1|Piano type 2|E.Piano type|Sound lift|Enhancer|Mid boost'), max: 6 }], 'Sound Focus Value': ['Sound Focus', 'Value'],
      'EQ Switch': ['Equalizer', 'Equalizer', OFF_ON], 'EQ Input Gain': ['Equalizer', 'Input gain', { format: (v) => `${signed(v - 15)} dB` }], 'EQ Low Type': ['Equalizer', 'Low type', SHAPE], 'EQ High Type': ['Equalizer', 'High type', SHAPE], ...EQ('Low'), ...EQ('Mid'), ...EQ('Mid', 2), ...EQ('High'),
      'Key Touch Velocity': ['Key touch', 'Velocity', VELOCITY], 'Key Touch Curve Type': ['Key touch', 'Key touch', listed('Super light|Light|Medium|Heavy|Super heavy', 1)], 'Key Touch Curve offset': ['Key touch', 'Touch offset', SIGNED], 'Key Touch Velocity Delay Sens': ['Key touch', 'Velocity delay', { ...SIGNED, help: 'How the time to the note follows the force of the keys.' }], 'Key Touch Velocity Key Follow': ['Key touch', 'Velocity key follow', { ...SIGNED, help: 'How the force that a key needs follows its place.' }], 'Key Touch Mode': ['Key touch', 'Touch mode', listed('Mode 1|Mode 2')], 'Key Off Position': ['Key touch', 'Key off position', listed('Standard|Deep')],
      'Split Switch (Internal)': ['Keyboard', 'Split', OFF_ON], 'Split Switch (External)': ['Keyboard', 'Split of the MIDI zones', OFF_ON], 'Current Control Zone': ['Keyboard', 'Zone of the panel', { ...ZONE, help: 'The zone that the TONE SELECT buttons and the knobs change.' }],
      'MFX Source': ['Effects', 'Multi-effects of', { ...ZONE, help: 'For the choices with several parts: the zone whose multi-effects work.' }], 'MFX Destination': ['Effects', 'Multi-effects work on', { ...listed('Each zone has its own|Parts with the same effect|All parts') }], 'MFX Control Destination': ['Effects', 'Multi-effect knobs change', ZONE], 'Reverb Switch': ['Effects', 'Reverb', OFF_ON], 'Chorus Switch': ['Effects', 'Chorus and delay', OFF_ON],
      ...Object.fromEntries(ZONES.flatMap((z) => ['ON', 'OFF'].map((o) => [`Harmonic Bar Assign (${z.replace(' ', '').toUpperCase()}:${o})`, ['Drawbars on the sliders', `${z}, lamp ${o.toLowerCase()}`, SLIDER]]))),
      'V-Link Switch': ['Pedals and buttons', 'V-LINK', OFF_ON],
    },
    play: {
      'Rhythm Pattern': ['Rhythm', 'Pattern', { options: split(U.patterns).map((s, i) => [i, `${num3(i + (U.gx ? 1 : 0))} ${s}`]), control: 'list' }], 'Rhythm Accent': ['Rhythm', 'Accent', { format: (v) => `${v}%` }], 'Rhythm Set Change Enable': ['Rhythm', 'Change rhythm set', { ...OFF_ON, help: 'On: a pattern brings its own rhythm set.' }], 'Rhythm MIDI Out Channel': ['Rhythm', 'MIDI channel out', { options: [[0, 'Off'], ...range(16, (i) => [i + 1, String(i + 1)])] }], 'Rhythm Output Port': ['Rhythm', 'Port', PORT_INT],
      'Rhythm Level': ['Rhythm', 'Level'], 'Audio Level': ['Song', 'Audio level'], 'Song Level': ['Song', 'Song level'], 'Song Output Port': ['Song', 'Port', PORT_INT],
      'Arpeggio Zone': ['Arpeggio', 'Plays', listed(['All', ...ZONES].join('|'))], 'Arpeggio Switch': ['Arpeggio', 'Arpeggio', OFF_ON], 'Arpeggio Style': ['Arpeggio', 'Style', { max: 127, options: split(U.styles ?? '').slice(0, 128).map((s, i) => [i, `${num3(i + 1)} ${s}`]), control: 'list', help: 'The styles 129-150 can be chosen on the unit only.' }], 'Arpeggio Motif': ['Arpeggio', 'Motif', listed('Up (low)|Up (low and high)|Up|Down (low)|Down (low and high)|Down|Up and down (low)|Up and down (low and high)|Up and down|Random (low)|Random|Phrase')],
      'Arpeggio Accent': ['Arpeggio', 'Accent rate', { format: (v) => `${v}%` }], 'Arpeggio Velocity': ['Arpeggio', 'Velocity', VELOCITY], 'Arpeggio Octave Range': ['Arpeggio', 'Octave range', SIGNED], 'Arpeggio Hold': ['Arpeggio', 'Hold', OFF_ON], 'Key Range Lower': ['Arpeggio', 'Lowest key', KEY], 'Key Range Upper': ['Arpeggio', 'Highest key', KEY],
      'Rhythm Arpeggio Grid': ['Rhythm', 'Grid', listed('1/4|1/8|1/8 light swing|1/8 heavy swing|1/12|1/16|1/16 light swing|1/16 heavy swing|1/24')], 'Rhythm Arpeggio Duration': ['Rhythm', 'Duration', { ...listed('30%|40%|50%|60%|70%|80%|90%|100%|120%|Full'), help: 'Grid and duration are for the rhythm and the arpeggio.' }],
    },
    chorus: { 'Chorus Level': ['Chorus and delay', 'Level'], 'Chorus Output Select': ['Chorus and delay', 'Goes to', listed('Main|Reverb|Main and reverb')] },
    reverb: { 'Reverb Level': ['Reverb', 'Level'] },
    mfx: { 'MFX Switch': ['Multi-effect', 'Switch', OFF_ON] },
    internal: U.gx ? { ...keys('Keys'), 'Zone Switch': ['Keys', 'Zone', OFF_ON], 'Part Assign': ['Keys', 'Plays', { options: range(16, (i) => [i, `Part ${i + 1}`]) }], ...controllers('Keys') }
      : { 'Layer Switch': ['Layer', 'Layer', OFF_ON], 'Layer Level (CC# 7)': ['Layer', 'Level'], 'Layer Pan (CC# 10)': ['Layer', 'Pan', PAN], 'Chorus Amount': ['Layer', 'Chorus'], 'Reverb Amount': ['Layer', 'Reverb'], ...keys('Keys'), ...controllers('Controllers', 'Receive '), ...receive('MIDI') },
    external: {
      ...keys('Keys'), 'Zone Switch': ['Keys', 'MIDI zone', OFF_ON], 'Layer Switch': ['Keys', 'MIDI zone', OFF_ON], ...controllers('Controllers'),
      'Transmit Port': ['Channel and program', 'Port', PORT], 'Transmit Channel': ['Channel and program', 'Channel', CHANNEL], 'Transmit Bank Select MSB (CC# 0)': ['Channel and program', 'Bank MSB', { ...orOff(), sw: 'Transmit Bank Select MSB Switch' }], 'Transmit Bank Select LSB (CC# 32)': ['Channel and program', 'Bank LSB', { ...orOff(), sw: 'Transmit Bank Select LSB Switch' }], 'Transmit Program Change#': ['Channel and program', 'Program Change Sent', { ...orOff(1), program: true, sw: 'Transmit Program Change Switch' }],
      ...Object.fromEntries(sent.flatMap(([sw, value, card, label, x = {}]) => [[`Transmit ${sw} Switch`, [card, `Send ${low(label)}`, { ...OFF_ON, keepNext: true }]], [`Transmit ${value}`, [card, label, x]]])),
      ...Object.fromEntries([1, 2].flatMap((n) => [[`Transmit Control Change ${n} Switch`, [`Controller ${n}`, 'Send', OFF_ON]], [`Transmit Control Change ${n} Number`, [`Controller ${n}`, 'Controller', { options: range(128, (i) => [i, ccName(i)]), control: 'list' }]], [`Transmit Control Change ${n} Value`, [`Controller ${n}`, 'Value']]])),
    },
    part: {
      'Receive Channel': ['MIDI', 'Channel', CHANNEL], 'Mute Switch': ['Part', 'Mute', OFF_ON], 'Part Level (CC# 7)': ['Part', 'Level'], 'Part Pan (CC# 10)': ['Part', 'Pan', PAN], 'Chorus Amount': ['Part', 'Chorus'], 'Reverb Amount': ['Part', 'Reverb'], ...receive('MIDI'),
      'Coarse Tune': ['Playing', 'Coarse tune', SEMI], 'Fine Tune': ['Playing', 'Fine tune', CENTS], 'Mono/Poly': ['Playing', 'Voice', listed('Mono|Poly|Mono legato')], 'Pitch Bend Range': ['Playing', 'Bend range', { help: 'In semitones.' }], 'Portamento Switch': ['Playing', 'Portamento', OFF_ON], 'Portamento Time': ['Playing', 'Portamento time'],
      Cutoff: ['Sound', 'Cutoff', SIGNED], Resonance: ['Sound', 'Resonance', SIGNED], 'Attack Time': ['Sound', 'Attack time', SIGNED], 'Decay Time': ['Sound', 'Decay time', SIGNED], 'Release Time': ['Sound', 'Release time', SIGNED],
      'MFX1 Switch': ['Tone', 'Multi-effect 1', OFF_ON], 'MFX2 Switch': ['Tone', 'Multi-effect 2', OFF_ON],
    },
    piano: {
      'Tone Number': ['Piano Designer', 'Piano', { options: U.pianos.map((s, i) => [i, `${i + 1} ${s}`]), hidden: true }], 'Stereo Width': ['Piano Designer', 'Stereo width', { only: 'piano' }], Nuance: ['Piano Designer', 'Nuance', { ...listed('Type 1|Type 2|Type 3'), only: 'piano', help: 'Changes the phase of the left and right sound.' }], 'Duplex Scale Level': ['Piano Designer', 'Duplex scale', { only: 'piano', help: 'The string parts beside the sounding part.' }], 'Hammer Noise Level': ['Piano Designer', 'Hammer noise', { ...tuneTen, only: 'piano' }], 'Damper Noise Level': ['Piano Designer', 'Damper noise', { only: 'piano' }], 'String Resonance Level': ['Piano Designer', 'String resonance', { only: 'piano' }], 'KeyOffSound Level': ['Piano Designer', 'Key off resonance', { only: 'piano' }],
      'Velocity Gain Squeeze': ['Piano Designer', 'Sound lift', { only: 'piano', help: 'Soft notes get louder.' }], 'Sound Lift': ['Piano Designer', 'Sound lift', { only: 'piano', help: 'Soft notes get louder.' }], 'Tone Charactor': ['Piano Designer', 'Tone character', { ...tuneTen, only: 'piano' }], DYNAMICS: ['Piano Designer', 'Dynamics', { ...listed('Off|Type 1|Type 2|Type 3'), only: 'piano' }], 'DYNAMICS LEVEL': ['Piano Designer', 'Dynamics level', { only: 'piano' }],
      'Stretch Tune': ['Piano Designer', 'Stretch tune', { ...OFF_ON }], 'Micro Tune Type': ['Piano Designer', U.gx ? 'Tuning of the keys' : 'Stretch tune', U.gx ? { options: [[0, 'Preset'], [1, 'User'], ...range(14, (i) => [i + 2, String(i + 1)])], help: 'User: the values on the page Tuning.' } : { ...listed('Off|Preset|User'), help: 'User: the values on the page Tuning.' }],
    },
    epiano: {
      ModelType: ['E.Piano Designer', 'Model', { options: U.models.map((s, i) => [i, s]), ...(U.gx ? { only: 'epiano' } : { hidden: true }) }], 'Tuning Type': ['E.Piano Designer', 'Tuning', { ...listed('Type 1|Type 2'), only: 'epiano' }], 'ToneBar Fork Angle': ['E.Piano Designer', 'Bar angle', { ...SIGNED, only: 'epiano' }], 'ToneBar Bell Lebel': ['E.Piano Designer', 'Bell / thump', { ...SIGNED, only: 'epiano' }], 'Bell Character': ['E.Piano Designer', 'Bell character', { ...SIGNED, only: 'epiano' }], 'KeyOff Mute Sound Level': ['E.Piano Designer', 'Key off noise', { ...SIGNED, only: 'epiano' }], 'HAM Noise Lelve': ['E.Piano Designer', 'Hum noise', { ...SIGNED, only: 'epiano' }], 'Damper Sound Level': ['E.Piano Designer', 'Damper noise', { ...SIGNED, only: 'epiano' }], 'Pickup Distance': ['E.Piano Designer', 'Pickup distance', { ...SIGNED, only: 'epiano' }],
    },
    wheel: { 'Percussion Harmonic': ['Tone Wheel', 'Percussion', { ...listed('Off|2nd|3rd'), ...wheelOnly }], 'Percussion Decay': ['Tone Wheel', 'Percussion decay', { ...listed('Slow|Fast'), ...wheelOnly }], ...Object.fromEntries(FEET.map((s) => [`Harmonic Bar ${s}`, ['Tone Wheel', s, { ...drawbar(s), ...wheelOnly }]])) },
  };
  if (U.small) for (const block of Object.values(all)) for (const s of Object.keys(block)) if (/^EQ |LOWER2|^Harmonic Bar Assign|^MFX Control Dest/.test(s)) delete block[s];
  return all;
}

// ------------------------------------------------------------------ tones
/** 'msb.lsb.pc~name|name|msb.lsb.pc~name ...' -> [value of the three bytes, name]: a name without a bank has the next program. */
export const tonesOf = (s) => { let v = 0; return split(s).map((x) => { const m = /^(\d+)\.(\d+)\.(\d+)~(.*)$/.exec(x); v = m ? at3(+m[1], +m[2], +m[3]) : v + 1; return [v, m ? m[4] : x]; }); };
/** The expansion boards behind the bank LSB 0-26 (patches: MSB 93, rhythm sets: 92), as on the RD-700. */
const SRX = [1, 2, 3, 4, 5, 5, 5, 6, 6, 6, 6, 7, 7, 7, 7, 8, 8, 8, 8, 9, 9, 9, 9, 10, 11, 0, 12];
const SRX_NAME = split('Dynamic Drum Kits|Concert Piano|Studio SRX|Symphonique Strings|Supreme Dance|Complete Orchestra|Ultimate Keys|Platinum Trax|World Collection|Big Brass Ensemble|Complete Piano|Classic EPs');
export const srx = (msb, word) => range(12, (k) => [`SRX-${String(k + 1).padStart(2, '0')} ${SRX_NAME[k]}${msb === 92 ? ', rhythm sets' : ''}`, SRX.flatMap((id, lsb) => (id === k + 1 ? [lsb] : [])).slice(0, msb === 92 ? 1 : 9).flatMap((lsb, i) => range(128, (pc) => [at3(msb, lsb, pc), `${word} ${i * 128 + pc + 1}`]))]);
const KIND = { 112: 'wheel', 113: 'epiano', 114: 'piano' };

/** The editor of a unit. U: see roland-rd700gx.js. */
export function rdStage(U) {
  const { N, model: MODEL, id: UNIT, gx } = U;
  U.pianos = U.tones.flatMap(([, s]) => tonesOf(s)).filter(([v]) => (gx ? v >> 7 === 87 * 128 + 64 && (v & 127) < 26 : v >> 14 === 114)).map(([, s]) => s);
  const LOOK = looks(U), own = gx ? 'setup' : 'live set', Own = gx ? 'Setup' : 'Live set', LAYERS = U.small ? ['Upper 1', 'Upper 2', 'Lower'] : ZONES, PARTS = gx ? 16 : LAYERS.length;
  const PART_NAMES = gx ? range(16, (i) => `Part ${i + 1}`) : LAYERS, [MFX, CHORUS, REVERB] = fw.FX_OF[UNIT].map((l) => l.flatMap(([a, n]) => fw.TYPES.slice(a, a + n))), FX_NAMES = typeNames(MFX);
  // in the numbers of the manual: from 1, through all groups
  let no = 0;
  const GROUPS = U.tones.map(([label, s]) => [label, tonesOf(s).map(([v, name]) => [v, `${num3(++no)} ${name}`])]);
  if (gx) GROUPS.push(...srx(93, 'Patch'), ...srx(92, 'Rhythm set'));
  const TONE_AT = new Map(GROUPS.flatMap(([, l], g) => l.map(([v, text], i) => [v, { v, g, i, text, name: text.replace(/^\d{3} /, '') }])));
  const ALL_TONES = GROUPS.flatMap(([, l]) => l), otherTone = (v) => `Bank ${v >> 14}/${(v >> 7) & 127}, program ${(v & 127) + 1}`;
  const TONES = U.tones.flatMap((_, g) => GROUPS[g][1].map(([v]) => TONE_AT.get(v))), WHEELS = range(10, (i) => at3(112, 0, i));
  /** Which designer a tone has: its piano, its electric piano or its drawbars. */
  const designer = (v) => (gx && TONE_AT.get(v)?.g === 0 ? 'piano' : KIND[v >> 14] ?? '');
  const toneAt = (d, o) => at3(d[o], d[o + 1], d[o + 2]), tonePut = (d, o, v) => { d[o] = v >> 14; d[o + 1] = (v >> 7) & 127; d[o + 2] = v & 127; };

  // ---------------------------------------------------------------- the blocks
  const TEMP = A('10 00 00 00'), at = (hh, mm) => TEMP + (hh << 14) + (mm << 7), MFX_COUNT = gx ? 8 : U.small ? 1 : 8;
  /** The first byte of the parts of an effect block. */
  const F = gx ? { type: 2, control: 0, source: 1, src: 4, assign: 12, at: 16 } : { type: 3, control: 1, source: 2, src: 5, assign: 13, at: 17 };
  const each = (n, row, key, place, section) => range(n, (i) => ({ row, n: i, key: `${key}${i}`, at: place(i), section: (g) => section(g, i) }));
  const inCard = (map, other) => (g) => map[g] ?? other;
  const PLAY = { Rhythm: 'play', Arpeggio: 'play', Song: 'play', Equalizer: 'fx', Effects: 'fx', 'Sound Focus': 'fx', 'Key touch': 'zones', Keyboard: 'zones' };
  const SETUP = [
    { row: 'common', key: 'c', at: at(0, 0), section: inCard(PLAY, 'common') }, { row: 'play', key: 'r', at: at(0, 2), section: () => 'play' },
    ...(gx ? [{ row: 'setSound', key: 'q', at: at(0, 3), section: () => 'comp' }] : []),
    { row: 'chorus', key: 'h', at: at(0, 4), section: () => 'fx' }, { row: 'reverb', key: 'v', at: at(0, 6), section: () => 'fx' },
    ...each(MFX_COUNT, 'mfx', 'm', (i) => at(0, 0x10 + 2 * i), (g, i) => `f${i >> 1}`),
    ...(U.resonance ? [{ row: 'mfx', key: 'm8', n: 8, at: at(0, 0x20), section: () => 'fx' }] : []),
    ...each(LAYERS.length, 'internal', 'z', (i) => at(0, 0x30 + i), (g, i) => (gx ? 'zones' : `p${i}`)), ...each(LAYERS.length, 'external', 'x', (i) => at(0, 0x40 + i), (g, i) => `x${i}`),
    ...each(PARTS, 'part', 't', (i) => at(1, i), (g, i) => `p${i}`), ...each(PARTS, 'piano', 'a', (i) => at(2, 0x20 * i), (g, i) => `p${i}`),
    ...(U.designers ? [...each(PARTS, 'epiano', 'e', (i) => at(6, i), (g, i) => `p${i}`), ...each(PARTS, 'wheel', 'w', (i) => at(7, i), (g, i) => `p${i}`)] : []),
  ];
  const SYS = [
    { row: 'system', key: 's', at: 0, section: () => 'system' }, { row: 'sound', key: 'q', at: A('00 00 02 00'), section: () => 'sound' }, { row: 'favorite', key: 'f', at: A('00 00 03 00'), section: () => 'favorite' },
    { row: 'vlink', key: 'l', at: A(gx ? '00 00 04 00' : '00 00 05 00'), section: () => 'system' }, ...(gx ? [] : [{ row: 'buttons', key: 'b', at: A('00 00 06 00'), section: () => 'favorite' }]),
  ];
  /** The first card of a block that several zones or effects have on one page gets its own name. */
  const cardOf = (b, group) => (gx && b.row === 'internal' ? ZONES[b.n] : b.row === 'mfx' ? (b.n === 8 ? 'Resonance' : U.small ? group : `${group} ${(b.n & 1) + 1}`) : group);
  const rowsFor = (row) => { let o = 0; return (fw.ROWS[UNIT][row] ?? fw.ROWS.rdnx[row]).flatMap(([n, min, max, first, name, times = 1]) => range(times, () => { const r = [o, n, min, max, first, name]; o += n; return r; })); };

  /** GX: the arpeggio style has one byte for 150 styles, and above 128 its reply is no valid MIDI. So it goes in a message of its own; BEYOND stands for a style that cannot be read or sent. */
  const LONE = 'Arpeggio Style', BEYOND = 128, STYLE = gx ? rowsFor('play').find((r) => r[5] === LONE)[0] : -1, isLone = (p, o) => gx && p.row === 'play' && o === STYLE;
  /** A block in messages of 128 bytes at most, cut between values: the unit takes and gives no value in halves. */
  const cut = (table, from = 0, end = Infinity) => {
    const out = [];
    let join = false;
    for (const [o, n, , , , name] of table) { if (o < from || o >= end) continue; const last = out.at(-1), alone = name === LONE; if (join && !alone && last[1] + n <= 128) last[1] += n; else out.push([o, n]); join = !alone; }
    return out;
  };
  function build(blocks) {
    const params = [], parts = [];
    let size = 0;
    for (const b of blocks) {
      const base = size, table = rowsFor(b.row), length = table.at(-1)[0] + table.at(-1)[1], L = LOOK[b.row] ?? {}, nameAt = (s) => table.find((r) => r[5] === s)?.[0];
      const add = (p) => {
        const q = { section: b.section(p.group), ...p, group: cardOf(b, p.group), key: `${b.key}_${p.at}`, offset: base + p.at, address: b.at + p.at, block: b.row, n: b.n ?? 0 }, n = q.nibbles || q.size || 1;
        q.send ??= (_v, ctx, d) => dt1(MODEL, ctx.deviceId, intToAddr(q.address), Array.from(d.slice(q.offset, q.offset + n)));
        // the RD-300NX has the jobs of a second multi-effect in its own live sets: not offered, but shown and kept
        if (U.small && q.options && !q.dynamic && !q.get && q.options.length <= q.max - q.min) { const l = q.options; q.dynamic = (d) => { const v = valueAt(d, q.offset, n); return l.some(([x]) => x === v) ? {} : { options: [...l, [v, 'Without function']] }; }; }
        params.push(q);
      };
      const taken = new Set((CUSTOM[b.row] ?? (() => []))(add, base, b, table, nameAt));
      for (const [at, n, min, max, first, name] of table) {
        if (taken.has(at)) continue;
        const [group, label, { only, ...extra } = {}] = L[name] ?? ['Not shown', `Reserved ${at}`, { hidden: true, help: "Reserved in the maker's map. Kept as it is." }];
        add({ at, min, max, default: first, ...(n > 1 ? { nibbles: n } : {}), group, label, ...extra, ...(only ? { dynamic: (d) => ({ hidden: designer(toneAt(d, toneOffset(b.n))) !== only }) } : {}) });
      }
      parts.push({ row: b.row, n: b.n ?? 0, key: b.key, address: b.at, offset: base, size: length, pieces: cut(table) });
      size += length;
    }
    params.sort((x, y) => x.offset - y.offset);
    return { size, params, parts };
  }
  const put = (d, o, n, v) => { for (let i = 0; i < n; i++) d[o + i] = n > 1 ? (v >> (4 * (n - 1 - i))) & 15 : v; };
  const blockOf = (row, n = 0) => BUILT.setup.parts.find((p) => p.row === row && p.n === n);
  const TONE_IN_PART = gx ? 2 : 0;
  let partBase = 0, partSize = 0; // the first byte of the block of the first part in a setup, set below
  const toneOffset = (n) => partBase + n * partSize + TONE_IN_PART;

  /** What belongs to a tone: the number of its piano, or of its electric piano (GX: the electric piano is chosen in its designer). */
  function followed(n, v) {
    const kind = designer(v), one = (row, x) => { const p = blockOf(row, n); return p && x >= 0 ? [{ offset: p.offset, address: p.address, v: x }] : []; };
    if (kind === 'piano') return one('piano', gx ? TONE_AT.get(v).i : Math.min(3 * ((v >> 7) & 127) + (v & 127), U.pianos.length - 1));
    return kind === 'epiano' && !gx ? one('epiano', EPIANOS.indexOf(v)) : [];
  }
  const follow = (d, n) => { for (const x of followed(n, toneAt(d, toneOffset(n)))) d[x.offset] = x.v; };
  const EPIANOS = TONES.filter((t) => t.v >> 14 === 113).map((t) => t.v);
  /** GX: the unit notes the type of a multi-effect at the part that the zone plays too. */
  function mirror(d, n) {
    const m = blockOf('mfx', n), z = blockOf('internal', n >> 1), p = blockOf('part', d[z.offset + nameIn('internal', 'Part Assign')] & 15);
    d.set(d.slice(m.offset + F.type, m.offset + F.type + 2), p.offset + nameIn('part', `MFX${(n & 1) + 1} Type`));
  }

  // ---------------------------------------------------------------- effects
  const typesOf = { mfx: MFX, chorus: CHORUS, reverb: REVERB }, FIRST = { mfx: F.at, chorus: 4, reverb: 3 }, SLOTS = { mfx: 32, chorus: 20, reverb: 20 }, FX_CARD = { mfx: 'Multi-effect', chorus: 'Chorus and delay', reverb: 'Reverb' };
  const paramsOf = (kind, t) => typesOf[kind][Math.min(t, typesOf[kind].length - 1)].at(-1);
  const fxTypeAt = (kind, d, base) => (kind === 'mfx' ? d[base + F.type] * 16 + d[base + F.type + 1] : d[base]);
  const fxValues = (kind, t) => range(SLOTS[kind], (k) => nib(ZERO + (paramsOf(kind, t)[k]?.[1] ?? 0))).flat();
  const RESONANCE = MFX.findIndex((t) => t[0] === 'SYM.RESONCE'); // of the NX: a block that plays nothing else
  /** Source and depth of the fourth control of a multi-effect: the unit takes none from MIDI. GX: the resonance has the damper pedal there. */
  const fourth = (t) => (gx && t === RESONANCE ? [64, 127] : [0, 64]);
  /** Puts a type with its first values into the bytes of a block. */
  function setFx(d, kind, base, t) {
    if (kind === 'mfx') { d.set(nib(t, 2), base + F.type); d.set(MFX[t][1], base + F.assign); d.set(fourth(t), base + F.src + 6); } else d[base] = t;
    d.set(fxValues(kind, t), base + FIRST[kind]);
  }
  function fxParams(add, base, kind) {
    for (let k = 0; k < SLOTS[kind]; k++) {
      add({
        at: FIRST[kind] + 4 * k, nibbles: 4, bias: ZERO, min: Math.min(0, ...typesOf[kind].map((t) => t.at(-1)[k]?.[2] ?? 0)), max: Math.max(1, ...typesOf[kind].map((t) => t.at(-1)[k]?.[3] ?? 0)), default: 0, group: FX_CARD[kind], label: `Parameter ${k + 1}`, fxParam: k, fx: kind, fxBase: base,
        dynamic: (d) => {
          const p = paramsOf(kind, fxTypeAt(kind, d, base))[k];
          if (!p) return { hidden: true };
          const [name, , min, max, texts, sync] = p, v = sync ? d[base + FIRST[kind] + 4 * sync[0] + 3] : 0;
          return { label: fxLabel(name), min, max, ...fxLook(texts, min), relayout: isNoteSwitch(texts), hidden: !!sync && v !== sync[1] };
        },
      });
    }
    return range(4 * SLOTS[kind], (i) => FIRST[kind] + i);
  }
  function fxType(add, base, b, kind, table) {
    const types = typesOf[kind], first = kind === 'mfx' ? F.type : 0, end = FIRST[kind] + 4 * SLOTS[kind], names = kind === 'mfx' ? FX_NAMES : typeNames(types);
    add({
      at: first, ...(kind === 'mfx' ? { nibbles: 2 } : {}), min: 0, max: types.length - 1, default: 0, group: FX_CARD[kind], label: kind === 'mfx' ? 'Type' : 'Effect', options: names.map((s, i) => [i, kind === 'mfx' ? `${num3(i)} ${s}` : s]), relayout: true, control: 'list', fxKind: kind,
      hidden: b.n === 8, help: 'A new type starts with its own first values.',
      after: (d, v) => { setFx(d, kind, base, Math.min(v, types.length - 1)); if (gx && kind === 'mfx') mirror(d, b.n); return null; },
      send: (_v, ctx, d) => cut(table, first, end).map(([o, n]) => dt1(MODEL, ctx.deviceId, intToAddr(b.at + o), Array.from(d.slice(base + o, base + o + n)))),
    });
  }
  const MOST = 255; // of a number of three digits over MIDI, see write()
  /** GX: what the parts have not reserved. The unit gives no part more than that. */
  const VOICES = rowsFor('common').filter((r) => /^Voice Reserve/.test(r[5])).map((r) => r[0]), voicesLeft = (d) => Math.max(0, 64 - VOICES.reduce((n, o) => n + d[o], 0));
  const CUSTOM = {
    mfx(add, base, b, table) {
      fxType(add, base, b, 'mfx', table);
      const type = (d) => MFX[Math.min(fxTypeAt('mfx', d, base), MFX.length - 1)], controls = (d) => split(type(d)[2]), card = 'Multi-effect control', few = (d) => controls(d).length < 2;
      add({ at: F.control, min: 0, max: 1, default: 1, group: card, label: 'Control', ...OFF_ON, help: HIDDEN, dynamic: (d) => ({ hidden: few(d) }) });
      add({ at: F.source, min: 0, max: 101, default: 16, group: card, label: 'Knob sends', ...SOURCE, help: HIDDEN, dynamic: (d) => ({ hidden: few(d) }) });
      for (let i = 0; i < 3; i++) { // the map has a fourth, but the unit does not take its source
        add({ at: F.src + 2 * i, min: 0, max: 101, default: 0, group: card, label: `Source ${i + 1}`, ...SOURCE, help: HIDDEN, dynamic: (d) => ({ hidden: few(d) }) });
        add({ at: F.src + 2 * i + 1, min: 1, max: 127, default: 64, group: card, label: `Depth ${i + 1}`, ...SIGNED, help: `How far the source changes its setting, and which way. ${HIDDEN}`, dynamic: (d) => ({ hidden: few(d) }) });
        add({ at: F.assign + i, min: 0, max: 16, default: 0, group: card, label: `Changes ${i + 1}`, options: range(17, (k) => [k, String(k)]), fxAssign: true, fxBase: base, help: HIDDEN, dynamic: (d) => { const l = controls(d); return { hidden: l.length < 2, max: l.length - 1, options: l.map((s, k) => [k, fxLabel(s)]) }; } });
      }
      return [F.control, F.source, F.type, F.type + 1, ...range(6, (i) => F.src + i), ...range(3, (i) => F.assign + i), ...fxParams(add, base, 'mfx')];
    },
    // GX: see LONE. NX: the unit takes the rhythm set of a pattern from the pattern, not from MIDI
    play(add, base, b, table, nameAt) {
      if (gx) { const [group, label, x] = LOOK.play[LONE], o = base + STYLE; add({ at: STYLE, min: 0, max: 127, default: 0, group, label, ...x, dynamic: (d) => (d[o] === BEYOND ? { max: BEYOND, options: [...x.options, [BEYOND, '129-150, chosen on the unit']] } : {}) }); return [STYLE]; }
      const at = nameAt('Rhythm Pattern'), set = nameAt('Rhythm Set for Rhythm Pattern'), kits = split(U.kits).map((s, i) => [i, `${i + 1} ${s}`]), [group, label, x] = LOOK.play['Rhythm Pattern'], [, , min, max, first] = table.find((r) => r[0] === at);
      add({ at, nibbles: 2, min, max, default: first, group, label, ...x, send: (_v, ctx, d) => [dt1(MODEL, ctx.deviceId, intToAddr(b.at + at), Array.from(d.slice(base + at, base + at + 2))), rq1(MODEL, ctx.deviceId, intToAddr(b.at + set), 1)] });
      add({ at: set, min: 0, max: kits.length - 1, default: 0, group, label: 'Rhythm set', options: kits, control: 'list', help: 'Comes with the pattern. Another set can be chosen on the unit only.', dynamic: (d) => ({ options: [kits[d[base + set]] ?? kits[0]] }), generator: false, send: () => [] });
      return [at, at + 1, set];
    },
    chorus(add, base, b, table) { fxType(add, base, b, 'chorus', table); return [0, ...fxParams(add, base, 'chorus')]; },
    reverb(add, base, b, table) { fxType(add, base, b, 'reverb', table); return [0, ...fxParams(add, base, 'reverb')]; },
    // bank and program of a part: the group of tones and the tone
    part(add, base, b, _table, nameAt) {
      const o = nameAt('Tone Bank Select MSB (CC# 0)'), groups = GROUPS.map(([s], i) => [i, s]), now = (d) => toneAt(d, base + o), groupOf = (d) => TONE_AT.get(now(d))?.g ?? GROUPS.length;
      const put = (d, v) => { tonePut(d, base + o, v); follow(d, b.n); }, send = (_v, ctx, d) => [dt1(MODEL, ctx.deviceId, intToAddr(b.at + o), Array.from(d.slice(base + o, base + o + 3))), ...followed(b.n, toneAt(d, base + o)).map((x) => dt1(MODEL, ctx.deviceId, intToAddr(x.address), [x.v]))];
      add({ at: o, size: 2, group: 'Tone', label: 'Group', min: 0, max: GROUPS.length, default: 0, options: groups, relayout: true, get: groupOf, set: (d, v) => { if (v < GROUPS.length && v !== groupOf(d)) put(d, GROUPS[v][1][0][0]); }, send, dynamic: (d) => (groupOf(d) < GROUPS.length ? {} : { options: [...groups, [GROUPS.length, 'Other bank']] }) });
      add({ at: o + 2, group: 'Tone', label: 'Tone', min: 0, max: at3(127, 127, 127), default: TONES[0].v, program: true, control: 'list', relayout: true, options: ALL_TONES, get: now, set: put, send, dynamic: (d) => { const g = groupOf(d), v = now(d); return { options: g < GROUPS.length ? GROUPS[g][1] : [[v, otherTone(v)]] }; } });
      const taken = [o, o + 1, o + 2];
      if (gx) for (const n of [1, 2]) { const t = nameAt(`MFX${n} Type`); add({ at: t, nibbles: 2, min: 0, max: MFX.length - 1, default: 0, group: 'Tone', label: `Multi-effect ${n} type`, options: FX_NAMES.map((s, i) => [i, `${num3(i)} ${s}`]), control: 'list', help: 'The unit puts the type of the zone here. With "Parts with the same effect" it selects the parts.' }); taken.push(t, t + 1); }
      return taken;
    },
    // the tuning of the 128 keys has a page of its own
    piano(_add, _base, _b, table) { return table.filter((r) => r[5] === 'MicroTune').map((r) => r[0]); },
    external(add, base, b, table, nameAt) {
      const taken = [];
      for (const [name, [group, label, x]] of Object.entries(LOOK.external)) {
        if (!x?.sw) continue;
        const { sw, ...rest } = x, o = nameAt(name);
        add({ at: o - 1, size: 2, min: 0, max: 128, default: 128, group, label, ...rest, get: (d) => (d[base + o - 1] ? d[base + o] : 128), set: (d, v) => { d[base + o - 1] = v < 128 ? 1 : 0; if (v < 128) d[base + o] = v; } });
        if (nameAt(sw) !== o - 1) throw new Error(`${N}: ${name}`);
        taken.push(o - 1, o);
      }
      return taken;
    },
    common(add, base, _b, table) {
      const taken = [];
      for (const [o, n, min, max, first, name] of table) {
        if (/Name$/.test(name)) { add({ at: o, min, max, default: first, group: 'Name', label: `Letter ${o + 1}`, hidden: true }); taken.push(o); }
        const voice = gx && /^Voice Reserve (\d+)$/.exec(name);
        if (voice) { add({ at: o, min, max, default: first, group: 'Voice reserve', label: `Part ${voice[1]}`, format: (v) => (v === 64 ? 'Full' : String(v)), help: 'The 16 parts share 64 voices.', dynamic: (d) => ({ max: d[base + o] + voicesLeft(d) }) }); taken.push(o); }
        const m = /^(Upper|Lower)([12]) Tone Category (\d+)$/.exec(name);
        if (m) {
          const list = GROUPS[+m[3] - 1 === 9 ? 9 : +m[3] - 1][1], all = +m[3] === 10 ? [...GROUPS[9][1], ...GROUPS[10][1]] : list;
          add({ at: o, nibbles: n, min, max: Math.min(all.length - 1, MOST), default: first, group: `Tone buttons ${m[1].toLowerCase()} ${m[2]}`, label: U.buttons[m[3] - 1], options: all.slice(0, MOST + 1).map(([, s], i) => [i, s]), control: 'list', help: `The tone that this TONE SELECT button calls.${m[2] === '2' ? ` ${HIDDEN}` : ''}`, dynamic: (d) => { const v = valueAt(d, base + o, n); return v < Math.min(all.length, MOST + 1) ? {} : { max: v, options: [...all.slice(0, MOST + 1).map(([, s], i) => [i, s]), [v, all[v]?.[1] ?? `Tone ${v + 1} of the button`]] }; } });
          taken.push(...range(n, (i) => o + i));
        }
      }
      return taken;
    },
    favorite(add, base, _b, table) {
      if (gx) { for (const [o, , min, max, first] of table) add({ at: o, min, max, default: first, group: `Bank ${'ABCD'[Math.floor(o / 10)]}`, label: `Button ${o % 10}`, program: true, control: 'list', options: range(101, (i) => [i, i ? `Setup ${num3(i)}` : 'Setup 000 (One Touch)']) }); return table.map((r) => r[0]); }
      const taken = [];
      const one = (l) => (U.small ? l.map((s, i) => (i % 3 ? null : s.replace(/ 1$/, ''))) : l);
      for (const [i, s] of one(['One Touch Piano 1', 'One Touch Piano 2', 'One Touch Piano 3', 'One Touch E.Piano 1', 'One Touch E.Piano 2', 'One Touch E.Piano 3']).entries()) { if (!s) continue; add({ at: i, min: 0, max: 127, default: 0, group: 'One Touch buttons', label: s, options: range(128, (v) => [v, String(v + 1)]), control: 'list', help: 'The sound that the button calls.' }); taken.push(i); }
      for (let i = 0; i < (U.small ? 24 : 40); i++) {
        const o = 6 + 4 * i, now = (d) => d[base + o] * 1000 + valueAt(d, base + o + 1, 3);
        add({ at: o, size: 4, min: 0, max: 3999, default: 0, group: `Bank ${'ABCD'[Math.floor(i / 10)]}`, label: `Button ${i % 10}`, program: true, control: 'list', options: SETS, get: now, set: (d, v) => { d[base + o] = Math.floor(v / 1000); d.set(nib(v % 1000, 3), base + o + 1); } });
        taken.push(...range(4, (k) => o + k));
      }
      return taken;
    },
    buttons(add, _base, _b, table) {
      const taken = [], many = U.setButtons.length;
      table.forEach(([o, , min, max, first]) => {
        if (o < 6 ? U.small && o % 3 : (o - 6) % 10 >= many) return;
        taken.push(o);
        const [group, label] = o < 6 ? ['One Touch variations', `${o < 3 ? 'Piano' : 'E.Piano'}${U.small ? '' : ` ${(o % 3) + 1}`}`] : o < 16 ? ['Preset variations', U.setButtons[o - 6]] : ['User variations', U.setButtons[o - 16]];
        add({ at: o, min, max, default: first, group, label, format: (v) => String(v + 1), help: 'The variation that the button calls first.' });
      });
      return taken;
    },
  };
  /** The live sets by category (one touch piano, one touch E.Piano, preset, user) as one list: the category in thousands. */
  const CATEGORY = gx ? [] : [['One Touch Piano', split(U.sets[0])], ['One Touch E.Piano', split(U.sets[1])], ['Preset', split(U.sets[2])], ['User', range(U.small ? 160 : 200, () => '')]];
  const SETS = CATEGORY.flatMap(([word, l], c) => l.map((s, i) => [1000 * c + i, `${word} ${num3(i + 1)}${s ? ` ${s}` : ''}`]));

  { let o = 0; for (const b of SETUP) { const t = rowsFor(b.row).at(-1), size = t[0] + t[1]; if (b.row === 'part') { partBase ||= o; partSize = size; } o += size; } }
  const BUILT = { setup: build(SETUP), system: build(SYS) };
  const S = BUILT.setup, NAME_LEN = gx ? 12 : 16, SET_SIZE = S.size;
  // the page Tuning: one part at a time. Which one is a byte of the editor behind those of the unit
  {
    const micro = rowsFor('piano').find((r) => r[5] === 'MicroTune')[0], pianos = S.parts.filter((p) => p.row === 'piano'), chosen = (d) => pianos[Math.min(d[SET_SIZE], PARTS - 1)];
    S.params.push({ key: 'tune_part', section: 'tuning', group: 'Keys of', label: gx ? 'Part' : 'Layer', offset: SET_SIZE, min: 0, max: PARTS - 1, default: 0, options: PART_NAMES.map((s, i) => [i, s]), relayout: true, help: 'The part whose keys this page shows.', send: () => [] });
    for (let k = 0; k < 128; k++) {
      const o = (d) => chosen(d).offset + micro + 4 * k;
      S.params.push({ key: `tune_${k}`, section: 'tuning', group: `Octave ${Math.floor(k / 12) - 1}`, label: noteName(k), offset: pianos[0].offset + micro + 4 * k, min: 12, max: 1012, default: 512, ...HALF, help: 'In cents.', get: (d) => valueAt(d, o(d), 4), set: (d, v) => put(d, o(d), 4, v), send: (_v, ctx, d) => dt1(MODEL, ctx.deviceId, intToAddr(chosen(d).address + micro + 4 * k), Array.from(d.slice(o(d), o(d) + 4))) });
    }
    S.size++;
  }

  // ---------------------------------------------------------------- valid values
  /** A value outside its range goes to its first value; an effect number or a value the type does not have too. */
  function safe(kind, data) {
    const built = BUILT[kind], d = new Uint8Array(built.size);
    d.set(Uint8Array.from(data).slice(0, built.size));
    for (const b of built.parts) if (b.n === 8 && b.row === 'mfx') { if (fxTypeAt('mfx', d, b.offset) !== RESONANCE) setFx(d, 'mfx', b.offset, RESONANCE); } else if (['mfx', 'chorus', 'reverb'].includes(b.row) && fxTypeAt(b.row, d, b.offset) >= typesOf[b.row].length) setFx(d, b.row, b.offset, 0);
    for (const b of built.parts) for (const [o, n, min, max, first, name] of tables[b.row]) {
      if (/^(MFX|Chorus|Reverb) (Parameter|Type)/.test(name)) continue;
      const v = valueAt(d, b.offset + o, n);
      if (v < min || v > (/^MFX\d Type/.test(name) ? MFX.length - 1 : max)) put(d, b.offset + o, n, first); else if (isLone(b, o) && v > BEYOND) d[b.offset + o] = BEYOND; else if (n > 1) put(d, b.offset + o, n, v);
    }
    for (const b of built.parts) if (b.row === 'mfx') { const t = fxTypeAt('mfx', d, b.offset); d.set(fourth(t), b.offset + F.src + 6); }
    if (gx && kind === 'setup') { let left = 64; for (const o of VOICES) { d[o] = Math.min(d[o], left); left -= d[o]; } }
    for (const p of built.params) {
      if (p.fxParam === undefined && !p.fxAssign) continue;
      const kind2 = p.fxAssign ? 'mfx' : p.fx, t = typesOf[kind2][fxTypeAt(kind2, d, p.fxBase)], q = p.fxAssign ? [0, 0, 0, split(t[2]).length - 1] : t.at(-1)[p.fxParam] ?? [0, 0, 0, 0], n = p.fxAssign ? 1 : 4, zero = p.fxAssign ? 0 : ZERO, v = valueAt(d, p.offset, n) - zero;
      if (v < q[2] || v > q[3]) put(d, p.offset, n, q[1] + zero);
    }
    if (kind === 'setup' && d[SET_SIZE] >= PARTS) d[SET_SIZE] = 0;
    return d;
  }
  const tables = Object.fromEntries([...new Set([...SETUP, ...SYS].map((b) => b.row))].map((row) => [row, rowsFor(row)]));
  function defaults(kind) {
    const built = BUILT[kind], d = new Uint8Array(built.size);
    for (const b of built.parts) for (const [o, n, , , first] of tables[b.row]) put(d, b.offset + o, n, first);
    if (kind === 'system') return d;
    for (const b of built.parts) {
      if (typesOf[b.row]) setFx(d, b.row, b.offset, b.row === 'mfx' ? (b.n === 8 ? RESONANCE : 0) : 1);
      if (b.row === 'part') { if (gx) d[b.offset] = b.n; tonePut(d, b.offset + TONE_IN_PART, TONES[0].v); }
      if (b.row === 'internal') { d[b.offset + nameIn('internal', gx ? 'Zone Switch' : 'Layer Switch')] = b.n ? 0 : 1; if (gx) d[b.offset + nameIn('internal', 'Part Assign')] = b.n; }
      if (b.row === 'external') { d[b.offset + nameIn('external', gx ? 'Zone Switch' : 'Layer Switch')] = 0; d[b.offset + nameIn('external', 'Transmit Channel')] = b.n; }
    }
    NAME.set(d, gx ? 'New Setup' : 'New Live Set');
    return d;
  }
  const nameIn = (row, name) => { const r = tables[row].find((x) => x[5] === name); if (!r) throw new Error(`${N}: ${row} ${name}`); return r[0]; };
  const NAME = {
    length: NAME_LEN, get: (d) => String.fromCharCode(...d.slice(0, NAME_LEN)).trimEnd(),
    set: (d, s) => { const t = String(s ?? '').replace(/[^ -~]/g, ' ').slice(0, NAME_LEN).padEnd(NAME_LEN); for (let i = 0; i < NAME_LEN; i++) d[i] = t.charCodeAt(i); return d; },
  };

  // ---------------------------------------------------------------- reading and writing
  const read = (api, a, size) => readBlock(api.g.client, MODEL, api.ctx.deviceId, intToAddr(a), size);
  async function fetchBlocks(api, kind) {
    const out = defaults(kind);
    for (const p of BUILT[kind].parts) for (const [o, n] of p.pieces) {
      try { out.set(await read(api, p.address + o, n), p.offset + o); } catch (e) { if (!isLone(p, o)) throw e; out[p.offset + o] = BEYOND; }
    }
    return out;
  }
  /** The order of a whole write. The unit takes level and pan only while a part receives them, and looks at that after the message: so that comes on
   *  first, then level and pan alone. It loses the first digit of a number of three digits (tempo, tone buttons): 255 is the most it takes. GX: the zones first and the parts last, because the unit
   *  copies the type of an effect to the part that its zone plays, and all voices free before new ones are reserved. */
  const HEARS = gx ? ['part', 'Receive Volume Switch'] : ['internal', 'Receive Volume Switch'], LEVEL_PAN = nameIn(HEARS[0], gx ? 'Part Level (CC# 7)' : 'Layer Level (CC# 7)'), ORDER = gx ? { internal: 0, part: 2 } : {};
  function write(kind, data, dev) {
    const d = safe(kind, data);
    if (kind === 'setup') for (const [o, n] of tables.common) if (n === 3 && valueAt(d, o, 3) > MOST) put(d, o, 3, MOST);
    const one = (p, o, bytes) => dt1(MODEL, dev, intToAddr(p.address + o), Array.from(bytes)), piece = (p, o, n) => one(p, o, d.slice(p.offset + o, p.offset + o + n)), place = (p) => ORDER[p.row] ?? 1;
    return [...BUILT[kind].parts].sort((a, b) => place(a) - place(b)).flatMap((p) => [
      ...(p.row === 'common' && gx ? [one(p, VOICES[0], VOICES.map(() => 0))] : []), ...(p.row === HEARS[0] ? [one(p, nameIn(...HEARS), [1, 1]), piece(p, LEVEL_PAN, 2)] : []), ...p.pieces.filter(([o]) => !(isLone(p, o) && d[p.offset + o] === BEYOND)).map(([o, n]) => piece(p, o, n)),
    ]);
  }
  function lay(kind, d, raw) {
    const p = parseDt1(raw, MODEL);
    if (!p?.ok) return false;
    const a = addrToInt(p.addr);
    let hit = false;
    for (const b of BUILT[kind].parts) for (let i = Math.max(0, b.address - a); i < p.data.length && a + i < b.address + b.size; i++) { d[b.offset + a + i - b.address] = p.data[i]; hit = true; }
    return hit;
  }
  const kindOf = (a) => Object.keys(BUILT).find((k) => BUILT[k].parts.some((p) => a >= p.address && a < p.address + p.size)) ?? null;
  const isData = (raw) => !!parseDt1(raw, MODEL);
  const fromSyx = (kind) => (msgs) => {
    const d = defaults(kind), seen = new Set();
    if (gx && kind === 'setup') d[blockOf('play').offset + STYLE] = BEYOND; // a file may lack it
    let any = false;
    for (const m of msgs) {
      const p = parseDt1(m, MODEL), a = p?.ok ? addrToInt(p.addr) : -1;
      if (kindOf(a) !== kind || (p.data.length > 8 && seen.has(a))) continue; // the first one of a file with several
      if (p.data.length > 8) seen.add(a);
      any = lay(kind, d, m) || any;
    }
    return any ? safe(kind, d) : null;
  };
  /** All requests of a sound, the style first: its answer may not come, see LONE. */
  const askAll = (kind) => (ctx) => BUILT[kind].parts.flatMap((b) => b.pieces.map(([o, n]) => [isLone(b, o) ? 0 : 1, rq1(MODEL, ctx.deviceId, intToAddr(b.address + o), n)])).sort((x, y) => x[0] - y[0]).map((x) => x[1]);
  const isStyle = (raw) => gx && addrToInt(parseDt1(raw, MODEL)?.addr ?? [0, 0, 0, 0]) === blockOf('play').address + STYLE;
  const enough = (kind) => (gx && kind === 'setup' ? (got) => got.filter((m) => !isStyle(m)).length >= expect(kind) - 1 : expect(kind));

  // ---------------------------------------------------------------- the memory
  const count = (bank) => (gx ? 100 : CATEGORY[bank][1].length), PRESET = gx ? [] : CATEGORY.slice(0, 3).map(([, l]) => l), USER_NAMES = A('00 00 50 00'), USER = gx ? 0 : 3;
  /** Selects a stored sound. GX: a program change on the control channel, which is off when the unit leaves the factory: then it is set to 16 first. */
  function recall(ctx, bank, i) {
    if (!gx) return [dt1(MODEL, ctx.deviceId, intToAddr(A('10 08 00 0C')), [bank, ...nib(i, 3)])];
    const now = ctx?.loaded?.has('system') ? ctx.data.system[5] : 16, ch = now < 16 ? now : 15;
    return [...(now < 16 ? [] : [dt1(MODEL, ctx.deviceId, [0, 0, 0, 5], [15])]), [0xb0 | ch, 0, 85], [0xb0 | ch, 32, 0], [0xc0 | ch, i]];
  }
  /** GX: the name of a stored setup, by selecting it. */
  const nameOfSetup = async (api, b, i) => { for (const m of recall(api.ctx, b, i)) await api.send(m); await sleep(api.g?.demo ? 0 : 700); return nameText(await read(api, TEMP, NAME_LEN)); };
  const slotNo = (bank, i) => `${gx ? 'Setup' : CATEGORY[bank][0]} ${num3(i + 1)}`, nameText = (b) => String.fromCharCode(...b).trimEnd();

  // ---------------------------------------------------------------- simulator (demo mode, tests)
  const DEMO = ['Demo Grand', 'Demo EP Pad', 'Demo Organ', 'Demo Strings', 'Demo Clav', 'Demo Choir', 'Demo Brass', 'Demo Bass'];
  const at$ = (row, n, name) => blockOf(row, n).offset + nameIn(row, name), LEVEL = gx ? ['part', 'Part Level (CC# 7)'] : ['internal', 'Layer Level (CC# 7)'], ZONE_ON = gx ? 'Zone Switch' : 'Layer Switch';
  function demo(i) {
    const d = defaults('setup'), pick = (n, k) => { const l = GROUPS[n % U.tones.length][1]; return l[k % l.length][0]; }, two = i % 3 === 1;
    NAME.set(d, `${DEMO[i % DEMO.length]}${i < DEMO.length ? '' : ` ${1 + Math.floor(i / DEMO.length)}`}`);
    tonePut(d, toneOffset(0), i % DEMO.length === 2 && U.designers ? WHEELS[i % 10] : pick(i, i)); follow(d, 0);
    if (two) { d[at$('internal', 1, ZONE_ON)] = 1; tonePut(d, toneOffset(1), pick(i + 3, i >> 1)); follow(d, 1); d[at$(...LEVEL.toSpliced(1, 0, 1))] = 80; }
    if (U.designers) d.set(range(9, (n) => (n < 3 ? 8 : (i * (n + 1)) % 9)), blockOf('wheel').offset + 2);
    if (i % 4 === 3) { setFx(d, 'mfx', blockOf('mfx').offset, 23); if (gx) mirror(d, 0); }
    return safe('setup', d);
  }
  function simulate() {
    const mem = new Map(), lie = (kind, d) => { for (const p of BUILT[kind].parts) for (let i = 0; i < p.size; i++) mem.set(p.address + i, d[p.offset + i]); };
    const names = gx ? [] : range(count(USER), (i) => nameText(demo(i).slice(0, NAME_LEN)));
    lie('system', defaults('system')); lie('setup', demo(0));
    if (!gx) names.forEach((s, i) => [...s.padEnd(16)].forEach((c, k) => mem.set(USER_NAMES + 16 * i + k, c.charCodeAt(0))));
    const load = (bank, i) => { const d = demo(i); if (!gx && bank !== USER) NAME.set(d, PRESET[bank][i]); lie('setup', d); };
    let bank = 0;
    return {
      mem,
      handle(d) {
        const s = d[0] & 0xf0, control = (d[0] & 15) === mem.get(5);
        if (s === 0xb0) { if (control && d[1] === 0) bank = d[2]; return []; }
        if (s === 0xc0) { if (control && gx && bank === 85 && d[1] < 100) load(0, d[1]); return []; }
        if (d[0] !== 0xf0) return null;
        if (d[1] === 0x7e && d[3] === 0x06 && d[4] === 0x01) return [[0xf0, 0x7e, 0x10, 0x06, 0x02, 0x41, MODEL[2], 0x02, 0, 0, 0, 1, 0, 0, 0xf7]];
        if (!isOurs(d)) return null;
        const p = parseDt1(d, MODEL);
        if (p) {
          if (!p.ok) return [];
          const a = addrToInt(p.addr), l = Array.from(p.data);
          if (!gx && a === A('10 08 00 0C') && l.length === 4) { const n = l[1] * 256 + l[2] * 16 + l[3]; if (l[0] <= USER && n < count(l[0])) load(l[0], n); return []; }
          l.forEach((v, i) => { if (mem.has(a + i)) mem.set(a + i, v); });
          return [];
        }
        if (d[6] !== 0x11) return [];
        const a = addrToInt(Array.from(d.slice(7, 11))), size = addrToInt(Array.from(d.slice(11, 15))), out = [];
        if (!gx && a >= USER_NAMES && a < USER_NAMES + 16 * names.length) out.push(...dt1Chunks(MODEL, d[2], intToAddr(a), range(size, (i) => mem.get(a + i) ?? 0)));
        for (const p2 of ['setup', 'system'].flatMap((k) => BUILT[k].parts)) { const f = Math.max(a, p2.address), t = Math.min(a + size, p2.address + p2.size); if (t > f) out.push(...dt1Chunks(MODEL, d[2], intToAddr(f), range(t - f, (i) => mem.get(f + i)))); }
        return out;
      },
    };
  }

  // ---------------------------------------------------------------- messages in words, files
  const hex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(' '), isOurs = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && MODEL.every((b, i) => raw[3 + i] === b), WORDS = { setup: `${Own} that plays`, system: 'System' };
  function describe(raw) {
    const p = parseDt1(raw, MODEL);
    if (p) { const a = addrToInt(p.addr), k = kindOf(a); return `${N} DT1 ${hex(p.addr)} (${p.data.length} bytes)${k ? `: ${WORDS[k]}` : !gx && a === A('10 08 00 0C') ? `: selects ${slotNo(p.data[0] & 3, p.data[1] * 256 + p.data[2] * 16 + p.data[3])}` : ''}${p.ok ? '' : ' checksum error'}`; }
    return isOurs(raw) && raw[6] === 0x11 ? `${N} RQ1 ${hex(raw.slice(7, 11))} size ${addrToInt(Array.from(raw.slice(11, 15)))}` : null;
  }
  const nameOf = (d) => NAME.get(d);
  /** A SysEx file split into the objects it holds: a name block starts the next setup. */
  function libraryItems(msgs) {
    const items = [], has = new Map(); // the places that a sound of the file has already: a place again is the next sound
    for (const m of msgs) {
      const p = parseDt1(m, MODEL), a = p?.ok ? addrToInt(p.addr) : -1, kind = a < 0 ? null : kindOf(a), place = `${a} ${p?.data.length}`;
      let it = items.findLast((x) => x.object === kind);
      if (it && kind === 'setup' && (has.get(it).has(place) || (isStyle(m) && it.msgs.length >= expect('setup') - 1))) it = null;
      if (!it) { const n = items.filter((x) => x.object === kind).length; it = { key: `${kind ?? 'other'}${n || ''}`, label: kind ? `${kind === 'setup' ? Own : 'System'}${n ? ` ${n + 1}` : ''}` : 'Other messages', object: kind, name: '', msgs: [] }; items.push(it); has.set(it, new Set()); }
      if (kind === 'setup' && a === S.parts[0].address && p.data.length > NAME_LEN) it.name = nameText(p.data.slice(0, NAME_LEN));
      has.get(it).add(place); it.msgs.push(m);
    }
    return items;
  }

  // ---------------------------------------------------------------- the definition
  const TR = rdgxTranslator({
    family: U.family, zones: LAYERS.length, size: S.size, init: () => defaults('setup'), safe: (d) => safe('setup', d), nameOf, setName: NAME.set, TONE_AT, TONES, WHEELS, effects: FX_NAMES, toneGet: toneAt,
    tonePut: (d, o, v, i) => { tonePut(d, o, v); follow(d, i); },
    zone(d, i, own_ = false) {
      if (gx && own_) d[at$('internal', i, 'Part Assign')] = i;
      const n = gx ? d[at$('internal', i, 'Part Assign')] & 15 : i, p = (s) => at$('part', n, s), z = (s) => at$('internal', i, s), either = (a, b) => (gx ? p(a) : z(b));
      return {
        on: z(ZONE_ON), low: z('Keyboard Range Lower'), high: z('Keyboard Range Upper'), transpose: z('keyboard Transpose'), tone: toneOffset(n), level: either('Part Level (CC# 7)', 'Layer Level (CC# 7)'), chorus: either('Chorus Amount', 'Chorus Amount'), reverb: either('Reverb Amount', 'Reverb Amount'),
        coarse: p('Coarse Tune'), fine: p('Fine Tune'), mono: p('Mono/Poly'), bend: p('Pitch Bend Range'), porta: p('Portamento Switch'), time: p('Portamento Time'), ...(U.designers ? { wheel: blockOf('wheel', n).offset } : {}),
      };
    },
    at: { mfx: blockOf('mfx').offset, chorus: blockOf('chorus').offset, reverb: blockOf('reverb').offset, ...(gx ? { source: at$('common', 0, 'MFX Source') } : {}) },
    mfxType: (d) => fxTypeAt('mfx', d, blockOf('mfx').offset), setFx: (d, k, t) => { setFx(d, k, blockOf(k).offset, t); if (gx && k === 'mfx') mirror(d, 0); },
  });
  const object = (kind) => ({
    init: () => defaults(kind), params: BUILT[kind].params, size: BUILT[kind].size, cols: 3,
    receive: (raw, data) => { const d = Uint8Array.from(data); return lay(kind, d, raw) ? d : null; },
    toSyx: (d, ctx) => write(kind, d, ctx.deviceId).flat(), fromSyx: fromSyx(kind), fetch: (api) => fetchBlocks(api, kind),
  });
  const EQ = (s) => `c_${nameIn('common', `EQ ${s}`)}`, band = (type, b, n = '') => ({ type, freq: EQ(`${b} Frequency${n}`), gain: EQ(`${b} Gain${n}`), q: EQ(`${b} Q${n}`) });
  const expect = (kind) => BUILT[kind].parts.reduce((n, p) => n + p.pieces.length, 0), seconds = Math.ceil((S.size / 3125) * 1.25 + 1);
  const CATS = { Piano: 'piano', Concert: 'piano', Studio: 'piano', Brilliant: 'piano', Organ: 'organ', Strings: 'strings', 'Strings / pad': 'strings', Pad: 'pad', Guitar: 'guitar', 'Guitar / bass': 'guitar', Bass: 'bass', 'Brass / winds': 'brass', Brass: 'brass', 'Brass / synth': 'brass', 'Voice / synth': 'vocal', 'Choir / scat': 'vocal', Synth: 'synth', 'Rhythm sets': 'drums', Mallet: 'mallet' };
  const mfxPages = U.small ? [{ key: 'f0', label: 'Multi-effect' }] : range(4, (i) => ({ key: `f${i}`, label: `Multi-effects ${ZONES[i]}` })), parts = PART_NAMES.map((label, i) => ({ key: `p${i}`, label }));
  const banks = gx ? [[0, 'Setups']] : [[3, 'User'], [2, 'Preset'], [0, 'One Touch Piano'], [1, 'One Touch E.Piano']];

  return {
    sysex: { manufacturer: [0x41], model: MODEL, deviceIdDefault: 0x10 },
    minGap: 20,
    gapAfter: (raw) => ((raw[0] & 0xf0) === 0xc0 || (!gx && isOurs(raw) && raw[6] === 0x12 && hex(raw.slice(7, 11)) === '10 08 00 0c') ? 700 : 0),
    speedTest: { target: { object: 'setup', label: Own } },
    describe, simulate, libraryItems,
    identity: (raw) => raw?.[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 0x06 && raw[4] === 0x02 && raw[5] === 0x41 && raw[6] === MODEL[2] && raw[7] === 0x02,
    recognise: (raw) => !!parseDt1(raw, MODEL)?.ok, isOwn: isOurs, isRequest: (raw) => isOurs(raw) && raw[6] === 0x11,
    fullDump: [
      { request: WORDS.setup, accept: isData, expect: enough('setup') }, { request: 'System', accept: isData, expect: expect('system') },
      ...range(count(USER), (i) => ({ label: slotNo(USER, i), entry: gx ? 'Setups' : 'Live sets, user', group: gx ? 'Setups' : 'Live sets, user', bytes: (ctx) => [...recall(ctx, USER, i), ...askAll('setup')(ctx)], accept: isData, expect: enough('setup'), seconds })),
    ],
    // reading the memory plays its sounds one after another: put back what played before
    afterFullDump: async ({ ctx, results, send }) => {
      if (!results.slice(2).some((r) => r?.messages?.length)) return;
      const d = fromSyx('setup')([results[0]?.messages ?? []].flat());
      if (d) for (const m of write('setup', d, ctx.deviceId)) await send(m);
    },
    requests: ['setup', 'system'].map((k) => ({ label: WORDS[k], bytes: askAll(k) })),
    ...(U.unitSetup ? { unitSetup: U.unitSetup } : {}),
    coverage: U.coverage,
    objects: [
      {
        key: 'setup', page: Own, icon: '♫', label: Own, autoLoad: true, ...object('setup'), name: nameOf, category: (d) => CATS[GROUPS[TONE_AT.get(toneAt(d, toneOffset(0)))?.g]?.[0]] ?? 'keys',
        nameField: { ...NAME, help: `Up to ${NAME_LEN} letters, digits and signs.`, send: (d, ctx) => [dt1(MODEL, ctx.deviceId, intToAddr(TEMP), Array.from(d.slice(0, NAME_LEN)))] }, setName: (d, s) => { NAME.set(d, s); },
        toCommon: (d) => TR.toCommon(d), fromCommon: (c, base) => TR.fromCommon(c, base),
        sections: gx
          ? [{ key: 'zones', label: 'Keyboard' }, ...parts, { key: 'fx', label: 'Chorus, reverb and EQ' }, ...mfxPages, { key: 'comp', label: 'Sound Control' }, { key: 'play', label: 'Rhythm and arpeggio' }, { key: 'common', label: 'Buttons, pedals and voices' }, ...ZONES.map((s, i) => ({ key: `x${i}`, label: `MIDI ${s}` })), { key: 'tuning', label: 'Tuning' }]
          : [...parts, { key: 'fx', label: U.small ? 'Chorus and reverb' : 'Chorus, reverb and EQ' }, ...mfxPages, { key: 'play', label: 'Rhythm and song' }, { key: 'zones', label: 'Keyboard' }, { key: 'common', label: 'Buttons, pedals and voices' }, ...LAYERS.map((s, i) => ({ key: `x${i}`, label: `MIDI ${s}` })), { key: 'tuning', label: 'Tuning' }],
        layout: [
          { group: 'Tone' }, ...(gx ? ZONES : ['Layer']).map((group) => ({ group })), ...(U.designers ? [{ group: 'Tone Wheel', wide: true, rows: [{ label: 'Drawbars', keys: range(PARTS, (n) => range(9, (k) => `w${n}_${2 + k}`)).flat() }] }] : []),
          ...['Piano Designer', 'E.Piano Designer', 'Part', 'Playing', 'Sound', 'Keyboard', 'Keys', 'Controllers', 'Key touch', 'Channel and program', 'Level and pan', 'Tuning', 'Portamento', 'Controller 1', 'Controller 2', 'Multi-effect', 'Multi-effect control', 'Multi-effect 1', 'Multi-effect control 1', 'Multi-effect 2', 'Multi-effect control 2', 'Effects', 'Chorus and delay', 'Reverb', 'Equalizer', 'Sound Focus', 'Resonance', 'Compressor', 'Compressor: low band', 'Compressor: mid band', 'Compressor: high band', 'Rhythm', 'Arpeggio', 'Song', 'Pedals and buttons', 'Sliders', 'Drawbars on the sliders', 'Voice reserve', 'MIDI', ...(gx ? ZONES.map((z) => `Tone buttons ${low(z)}`) : []), 'Keys of', ...range(11, (i) => `Octave ${i - 1}`)].map((group) => ({ group })),
        ],
        groupInfo: {
          Sound: { envelope: false }, 'Voice reserve': { note: 'Voices kept free for a part.' },
          ...(gx ? Object.fromEntries(ZONES.map((z) => [z, { note: 'Its tone is on the page of the part that it plays.' }])) : { Resonance: { note: `The strings that sound along while the damper pedal is held. ${HIDDEN}` } }),
          'Keys of': { note: gx ? 'Heard with "Tuning of the keys" on User, on the page of the part.' : 'Heard with "Stretch tune" on User, on the page of the layer.' },
          ...(U.small ? {} : { Equalizer: { note: 'The curve shows the low and high bands as shelves.', eq: { range: 15, db: (v) => (v - 64) / 5, bands: [band('lowshelf', 'Low'), band('peak', 'Mid'), band('peak', 'Mid', '#2'), band('highshelf', 'High')] } } }),
          ...(U.fxNote ? { 'Multi-effect 2': { note: U.fxNote } } : {}),
        },
        sendAll: { label: `Send to the ${N}`, memory: false, build: (d, ctx) => write('setup', d, ctx.deviceId) },
        note: `Edits the ${own} that plays, heard at once. To store it, press ${gx ? '[SETUP WRITE]' : '[WRITE]'} on the unit.`,
        generator: { exclude: [...(gx ? ZONES : ['Layer']), 'Keyboard', 'Key touch', 'Keys', 'Controllers', 'Controller 1', 'Controller 2', 'Drawbars on the sliders', 'Sliders', 'Song', 'Voice reserve', 'Pedals and buttons', 'MIDI', 'Channel and program', 'Level and pan', 'Portamento', 'Tuning', 'Tone', 'Keys of', ...range(4, (i) => `Tone buttons ${low(ZONES[i])}`), ...range(11, (i) => `Octave ${i - 1}`)], parts: [{ key: 'parts', label: gx ? 'Parts' : 'Layers', sections: parts.map((p) => p.key) }, { key: 'fx', label: 'Effects', sections: ['fx', ...mfxPages.map((p) => p.key)] }, { key: 'play', label: gx ? 'Rhythm and arpeggio' : 'Rhythm', sections: ['play'] }] },
        ...(gx ? { multi: { page: 'MIDI channels', label: 'Parts', count: 16, section: (i) => `p${i}`, partLabel: (i) => PART_NAMES[i], columns: [{ label: 'Channel', params: ['Channel'], role: 'channel' }, { label: 'Tone', params: ['Group', 'Tone'], role: 'patch' }, { label: 'Level', params: ['Level'] }, { label: 'Pan', params: ['Pan'] }], note: 'The zones of the keyboard play the parts 1 to 4 at first.' } } : {}),
        slots: {
          label: gx ? 'Setups' : 'Live sets', banks, count, ...(gx ? { scannable: () => true, scanNote: () => 'Selects the 100 setups one after another, for about 90 seconds. The setup that plays comes back afterwards, with its edits.' } : {}), slotLabel: (_b, i) => num3(i + 1), name: nameOf, recall: (b, i, ctx) => recall(ctx, b, i),
          ...(gx ? {} : { names: (b) => (b === USER ? null : PRESET[b]), scannable: (b) => b === USER, autoNames: [USER] }),
          fetch: async (api, b, i) => { for (const m of recall(api.ctx, b, i)) await api.send(m); await sleep(api.g?.demo ? 0 : 700); return fetchBlocks(api, 'setup'); },
          ...(gx ? {
            fetchName: nameOfSetup,
            scanBank: async (api, b, onName, stop) => { const before = await fetchBlocks(api, 'setup'); try { for (let i = 0; i < 100 && !stop?.(); i++) onName(i, await nameOfSetup(api, b, i)); } finally { for (const m of write('setup', before, api.ctx.deviceId)) await api.send(m); } },
          } : {
            fetchName: async (api, _b, i) => nameText(await read(api, USER_NAMES + 16 * i, 16)),
            scanBank: async (api, _b, onName, stop) => { for (let i = 0; i < count(USER) && !stop?.(); i += 8) { const d = await read(api, USER_NAMES + 16 * i, 128); for (let k = 0; k < 8; k++) onName(i + k, nameText(d.slice(16 * k, 16 * k + 16))); } },
          }),
          writable: () => false,
          note: () => (gx ? 'Edit selects the setup on the unit. With its control channel off, the editor sets it to 16.' : 'Edit loads the live set on the unit and reads it here.'),
        },
      },
      {
        key: 'system', page: 'System', icon: '⚙', label: 'System', mainlib: false, autoLoad: true, ...object('system'), sections: [{ key: 'system', label: 'System' }, { key: 'sound', label: gx ? 'Sound Control' : 'Compressor' }, { key: 'favorite', label: gx ? 'Favorites' : 'Favorites and buttons' }],
        layout: ['Tuning and level', 'MIDI', 'Pedals', 'From', 'V-LINK', 'Compressor', 'Compressor: low band', 'Compressor: mid band', 'Compressor: high band', 'One Touch buttons', 'Bank A', 'Bank B', 'Bank C', 'Bank D', ...(gx ? [] : ['One Touch variations', 'Preset variations', 'User variations'])].map((group) => ({ group })),
        sendAll: { label: `Send to the ${N}`, memory: false, build: (d, ctx) => write('system', d, ctx.deviceId) },
        note: gx ? 'Used at once. To keep a change after power off, press [EDIT], then [F1] (WRITE) on the unit.' : 'Used at once. "Keep the favorites" stores the favorites. For the system and V-LINK settings, press [LAYER EDIT] (WRITE) in the EDIT screen of the unit.',
        ...(gx ? {} : { actions: [{ label: 'Keep the favorites', sends: true, title: `Stores the favorites that the unit uses now. ${HIDDEN}`, run: async (api) => { if (!(await api.confirm('Keep the favorites', `Store the favorites that the ${N} uses now? They replace the stored ones. ${HIDDEN}`, 'Store'))) return false; await api.send(dt1(MODEL, api.ctx.deviceId, intToAddr(A('10 08 00 00')), [1])); return true; } }] }),
      },
    ],
    _test: { MODEL, BUILT, GROUPS, TONE_AT, TONES, WHEELS, MFX, FX_NAMES, CHORUS, REVERB, F, SETS, TR, tables, toneAt, toneOffset, blockOf, nameIn, designer, follow, setFx, mirror, safe, defaults, write, recall, fromSyx, demo, count, expect },
  };
}
