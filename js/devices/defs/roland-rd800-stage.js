// The Roland RD-800 (2014), RD-2000 (2017) and RD-2000 EX: one address map and one Model ID in two sizes. This module builds the editor of each from
// its descriptor (roland-rd800.js, roland-rd2000.js, roland-rd2000ex.js) and the tables of their operating systems (roland-rd800-fw.js).
// docs/devices/roland-rd800.md
//
// RD-800: a live set has four layers for its own sounds and four for MIDI instruments. RD-2000: a program has eight zones of each kind, and
// effects for the first four. The sound that plays is in the temporary area. Only the [WRITE] button of the unit stores it.
import { rq1, dt1, dt1Chunks, readBlock, intToAddr, addrToInt, parseDt1 } from '../../core/midi/roland.js';
import * as fw from './roland-rd800-fw.js';
import { A, range, split, listed, around, noteName, signed, orOff, OFF_ON, CHANNEL, FEET } from './roland-ckp.js';
import { ccName } from './roland-rdgx.js';
import { fxLabel, look, typeNames, isNoteSwitch, jobs } from './roland-rd800-texts.js';
import { rdTranslator } from './roland-rd800-translate.js';

const MODEL = [0x00, 0x00, 0x75], ZERO = 32768, HIDDEN = 'Not in the manual.', PIECE = 128, BAR0 = 64;
const num3 = (n) => String(n).padStart(3, '0'), num4 = (n) => String(n).padStart(4, '0'), low = (s) => s.charAt(0).toLowerCase() + s.slice(1), clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const nib = (v, n = 4) => range(n, (i) => (v >> (4 * (n - 1 - i))) & 15);
const valueAt = (d, at, n) => { let v = n > 1 ? 0 : d[at]; if (n > 1) for (let i = 0; i < n; i++) v = v * 16 + (d[at + i] & 15); return v; };
const put = (d, o, n, v) => { for (let i = 0; i < n; i++) d[o + i] = n > 1 ? (v >> (4 * (n - 1 - i))) & 15 : v; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ------------------------------------------------------------------ cards, labels and texts
const KEY = { format: noteName }, PAN = { format: (v) => (v < 64 ? `L${64 - v}` : v > 64 ? `${v - 64}R` : '0') }, SIGNED = around(64), SEMI = { ...SIGNED, help: 'In semitones.' }, CENTS = { ...SIGNED, help: 'In cents.' };
const POLARITY = listed('Standard|Reverse'), VELOCITY = { format: (v) => (v ? String(v) : 'Real'), help: 'Real: by the force of the keys. A number: always this velocity.' }, TUNING = { format: (v) => `${(440 * 2 ** ((v - 1024) / 12000)).toFixed(1)} Hz`, help: 'In steps of 0.1 cent.' };
const RESONANT = { help: 'Of the strings that sound along while the damper pedal is held.' };
/** By block and by the name of the value in the OS: [card, label, more]. only: the kinds of tone that have it. A value that is not here is kept as it is and not shown. */
function looks(U) {
  const { own, zones, big } = U, from = (help) => ({ ...listed(`${U.Own}|System`), help }), many = big ? 9 : 5, switchKnob = big ? 9 : 5;
  const bands = Object.fromEntries(['Low', 'Mid', 'High'].flatMap((b) => ['Attack time', 'Release time', 'Threshold', 'Ratio', 'Level'].map((n) => [`${b} band ${n}`, [`Compressor: ${low(b)} band`, `${b} ${low(n)}`]])));
  const controllers = (card) => Object.fromEntries([['Damper', 'Damper pedal'], ['FC1', 'Pedal FC1'], ['FC2', 'Pedal FC2'], ['EXT Pedal', 'Pedal EXT'], ['Modulation', 'Modulation'], ['Pitch Bend', 'Pitch bend'], ...(big ? [] : [['S1', 'Button S1'], ['S2', 'Button S2']]), ...range(many, (i) => [`Assign ${i + 1}`, i + 1 === switchKnob ? `Button assign ${i + 1}` : `Knob assign ${i + 1}`]), ['Wheel1', 'Wheel 1'], ['Wheel2', 'Wheel 2']].map(([n, s]) => [`${n} Control Switch`, [card, s, OFF_ON]]));
  const pedal = (p) => [`Pedal ${p === 'FC3' ? 'EXT' : p}`, big ? 90 : 12], assign = (n, list, from2 = n) => ({ [`A${n} Func`]: ['Assign knobs', `Assign ${from2}`, jobs(list, ccName)] });
  const reach = (p, card, label) => ({ [`${p} Range Min`]: [card, `${label} lowest`, { help: 'The value at one end of the way.' }], [`${p} Range Max`]: [card, `${label} highest`, { help: 'The value at the other end of the way.' }] });
  const eq = (os, label) => ({ [`EQ ${os} Frequency`]: ['Equalizer', `${label} frequency`], [`EQ ${os} Gain`]: ['Equalizer', `${label} gain`], [`EQ ${os} Q`]: ['Equalizer', `${label} Q`] });
  const PATCH = { only: ['piano'] }, EP = { only: ['epiano'] }, REST = { only: [''] }, V = { only: ['vpiano'] }, WHEEL = { only: ['wheel'] };
  const sent = [['Volume', 'Volume (CC7)', 'Level and pan', 'Level'], ['Pan', 'Pan (CC10)', 'Level and pan', 'Pan', PAN], ['Coarse Tune', 'Coarse Tune', 'Tuning', 'Coarse tune', SEMI], ['Fine Tune', 'Fine Tune', 'Tuning', 'Fine tune', CENTS], ['Mono/Poly', 'Mono (CC126) / Poly (CC127)', 'Portamento', 'Voice', listed('Mono|Poly')], ['Portamento', 'Portamento Switch (CC65)', 'Portamento', 'Portamento', OFF_ON], ['Portamento Time', 'Portamento Time (CC5)', 'Portamento', 'Portamento time'],
    ...[['Cutoff', 74], ['Resonance', 71], ['Attack Time', 73], ['Decay Time', 75], ['Release Time', 72]].map(([s, cc]) => [s, `${s} Offset (CC${cc})`, 'Sound', s.replace(' T', ' t'), SIGNED]), ['Pitch Bend Range', 'Pitch Bend Range', 'Tuning', 'Bend range', { help: 'In semitones.' }], ['Modulation Depth', 'Modulation Depth', 'Tuning', 'Modulation depth'], ['Chorus Send Level', 'Chorus Send Level (CC93)', 'Level and pan', big ? 'Delay' : 'Chorus'], ['Reverb Send Level', 'Reverb Send Level (CC91)', 'Level and pan', 'Reverb']];
  return {
    system: {
      'Master Tune': ['Tuning and level', 'Master tune', TUNING], [`${big ? 'Program' : 'Live Set'} Control Channel`]: ['MIDI', 'Control channel', { help: `A program change on this channel selects a ${own}.` }], 'Audio Volume': ['Tuning and level', 'Audio level', { help: 'The level of songs from USB memory.' }], [`Tone/${big ? 'Program' : 'Live Set'} Remain`]: ['Tuning and level', 'Tone remain', { ...OFF_ON, help: `On: held notes sound on when you select another tone or ${own}.` }],
      'Damper Polarity': ['Pedals', 'Damper polarity', POLARITY], 'FC1 Polarity': ['Pedals', 'FC1 polarity', POLARITY], 'FC2 Polarity': ['Pedals', 'FC2 polarity', POLARITY], 'EXT Pedal Polarity': ['Pedals', 'EXT polarity', POLARITY],
      ...Object.fromEntries([['EQ', 'Equalizer'], ['Pedal', 'Pedals'], ...(big ? [['Wheel', 'Wheels']] : [['S1/S2', 'S1 and S2']]), [`Assign 1-${many}`, `Assign 1-${many}`], ['Delay', 'Delay'], ['Reverb', 'Reverb'], ['Select Button', 'Select buttons'], ['Rhythm', 'Rhythm'], ['Key Touch', 'Key touch']].map(([n, s]) => [`${n} Mode`, ['Settings that stay', `${s} from`, from(`System: they stay when you select another ${own}.`)]])),
      'Control Destination': ['Settings that stay', 'Knobs work on', listed(`The selected zone|As the ${own} says`)],
      'Output Mix/Parallel': ['Outputs and USB audio', 'Outputs', listed('Mix|Parallel')], 'USB Audio Input Switch': ['Outputs and USB audio', 'USB audio input', OFF_ON], 'USB Audio Input Volume': ['Outputs and USB audio', 'USB input level'], 'USB Audio Output Switch': ['Outputs and USB audio', 'USB audio output', OFF_ON], 'USB Audio Output Volume': ['Outputs and USB audio', 'USB output level'], 'USB Audio In/Out Select': ['Outputs and USB audio', 'USB slider changes', listed('Input|Output')], 'USB Audio Output Assign': ['Outputs and USB audio', 'USB audio goes to'], 'USB Memory Player Output Assign': ['Outputs and USB audio', 'Song goes to'],
      'Tone Ext Zone Remain': ['MIDI', 'MIDI zones stay', { ...OFF_ON, help: 'On: the MIDI zones stay when you select a tone.' }], 'Ext Zone Transmit Control': ['MIDI', 'MIDI zones send settings', OFF_ON],
    },
    comp: { 'Compressor Switch': ['Compressor', 'Compressor', OFF_ON], ...bands, 'Split Freq Low': ['Compressor', 'Low / mid split'], 'Split Freq High': ['Compressor', 'Mid / high split'] },
    vlink: { Mode: ['V-LINK', 'Mode'], 'Lowest No.': ['V-LINK', 'Lowest number'], 'Tx Channel': ['V-LINK', 'Channel', CHANNEL], 'OUT Port': ['V-LINK', 'Port'], 'Key Range Lower': ['V-LINK', 'Lowest key', KEY], 'Key Range Upper': ['V-LINK', 'Highest key', KEY], 'Local Switch': ['V-LINK', 'Local control', OFF_ON] },
    common: {
      ...Object.fromEntries(range(16, (i) => [`Voice Reserve ${i + 1}`, ['Voice reserve', `Part ${i + 1}`, { format: (v) => (v === 64 ? 'Full' : String(v)) }]])),
      [`${big ? 'Program' : 'Live Set'} Tempo`]: ['Rhythm', 'Tempo', { help: 'Beats per minute.' }],
      ...Object.assign({}, ...['FC1', 'FC2', 'FC3'].map((p) => { const [s, list] = pedal(p); return { [`${p} Func`]: ['Pedals', s, jobs(list, ccName)], ...reach(p, 'Pedals', s) }; })),
      ...(big ? {} : Object.fromEntries(['S1', 'S2'].flatMap((s) => [[`${s} Func`, ['Buttons', `Button ${s}`, jobs(14, ccName)]], [`${s} Switch Type`, ['Buttons', `${s} works as`]]]))),
      ...Object.assign({}, ...range(many - 1, (i) => ({ ...assign(i + 1, 20), ...reach(`A${i + 1}`, 'Assign knobs', `Assign ${i + 1}`) }))),
      [`A${many} Func`]: ['Buttons', `Assign ${many}`, jobs(big ? 91 : 14, ccName)], [`A${many} Switch Type`]: ['Buttons', `Assign ${many} works as`], 'Asgn Knob Select': ['Assign knobs', 'Knobs change'], 'Asgn Knob Effect Switch': ['Assign knobs', 'Knobs for the effects', { ...OFF_ON }],
      'Slider Func': ['Sliders and wheels', 'Sliders', jobs(94, ccName)], 'Wheel1 Func': ['Sliders and wheels', 'Wheel 1', jobs(95, ccName)], 'Wheel2 Func': ['Sliders and wheels', 'Wheel 2', jobs(95, ccName)],
      ...Object.fromEntries(range(8, (i) => [`Zone${i + 1} Int/Ext`, ['Panel works on', `Zone ${i + 1}`, { ...listed('Its own sound|The MIDI zone'), help: 'What the slider and the knobs of the zone change.' }]])),
      ...Object.fromEntries([['Tone Color', 'Tone color knob'], ['Modulation FX', 'Modulation FX knobs'], ['Tremolo/Amp', 'Tremolo knobs']].map(([n, s]) => [`${n} Control Destination`, ['Knobs of the panel', s, { ...listed(zones.slice(0, 4).join('|')), help: `The ${big ? 'zone' : 'layer'} that the knobs change.` }]])),
      'EQ Switch': ['Equalizer', 'Equalizer', OFF_ON], 'EQ Input Gain': ['Equalizer', 'Input gain'], ...eq('Low', 'Low'), ...eq('Mid Low', 'Mid 1'), ...eq('Mid Mid', 'Mid 2'), ...eq('Mid High', 'Mid 3'), ...eq('High', 'High'),
      'Key Touch Velocity': ['Key touch', 'Velocity', VELOCITY], 'Key Touch Curve Type': ['Key touch', 'Key touch'], 'Key Touch Curve offset': ['Key touch', 'Touch offset'], 'Key Touch Velocity Delay Sens': ['Key touch', 'Velocity delay', { help: 'How the time to the note follows the force of the keys.' }], 'Key Touch Velocity Key Follow': ['Key touch', 'Velocity key follow', { help: 'How the force that a key needs follows its place.' }], 'Key Off Position': ['Key touch', 'Key off position'],
      'Split Switch (Internal)': ['Keyboard', 'Split', OFF_ON], ...(big ? {} : { 'Split Switch (External)': ['Keyboard', 'Split of the MIDI layers', OFF_ON] }),
      Switch: ['Sympathetic resonance', 'Resonance', { ...OFF_ON, ...RESONANT }], Depth: ['Sympathetic resonance', 'Depth'], Damper: ['Sympathetic resonance', 'Damper', { help: 'How far the damper pedal is down.' }], 'Pre LPF': ['Sympathetic resonance', 'Pre LPF'], 'Pre HPF': ['Sympathetic resonance', 'Pre HPF'], 'Peaking Freq': ['Sympathetic resonance', 'Peak frequency'], 'Peaking Gain': ['Sympathetic resonance', 'Peak gain'], 'Peaking Q': ['Sympathetic resonance', 'Peak Q'],
      'HF Damp Freq': ['Sympathetic resonance', 'HF damp frequency'], 'LF Damp Freq': ['Sympathetic resonance', 'LF damp frequency'], 'Duplex Scale': ['Sympathetic resonance', 'Duplex scale', { help: 'The string parts beside the sounding part.' }], Level: ['Sympathetic resonance', 'Level'], 'Damper Offset': ['Sympathetic resonance', 'Damper offset', { help: 'The resonance without the pedal.' }],
      ...Object.fromEntries([['BodyIn Level', 'Body in level'], ['BodyIn LPF', 'Body in LPF'], ['PreDelay', 'Pre delay'], ['Rev to Comb', 'Reverb to comb'], ['Comb Decay Time', 'Comb decay time'], ['Comb HF Damp', 'Comb HF damp'], ['Comb Level', 'Comb level'], ['Rev Level', 'Reverb level'], ['CombA APF', 'Comb A all-pass'], ['CombB APF', 'Comb B all-pass'], ['RevB APF', 'Reverb B all-pass'], ['Damper Min CombBal', 'Comb balance'], ['Damper Min Comb Time', 'Comb time'], ['Damper Min Rev Time', 'Reverb time'], ['Damper Min Pkg', 'Peak gain']].map(([n, s]) => [`VSB ${n}`, [n.startsWith('Damper') ? 'Resonance without the pedal' : 'Resonance body', s]])),
    },
    song: { 'Song or Rhythm Switch': ['Song and rhythm', '[PLAY] button plays'], 'Rhythm Volume': ['Rhythm', 'Level'], 'Rhythm Pattern': ['Rhythm', 'Pattern', { options: split(U.patterns).map((s, i) => [i, `${num3(i)} ${s}`]), control: 'list' }], 'Rhythm Output Assign': ['Rhythm', 'Goes to'] },
    delay: { Switch: ['Delay', 'Delay', OFF_ON], 'Off Mode': ['Delay', 'At switch off', { help: 'Remain: the repeats that sound go on.' }], Level: ['Delay', 'Level'], 'Output Select': ['Delay', 'Goes to'] },
    reverb: { Level: ['Reverb', 'Level'] },
    mfx: { Switch: ['Effect', 'Switch', OFF_ON] },
    internal: {
      'Layer Switch': ['Layer', U.Zone, OFF_ON], Volume: ['Layer', 'Level'], Pan: ['Layer', 'Pan', PAN], 'Delay Send Level': ['Layer', 'Delay'], 'Reverb Send Level': ['Layer', 'Reverb'], 'Resonance Send Level': ['Layer', 'Resonance', { help: 'How much goes to the sympathetic resonance.', fx: true }], Routing: ['Layer', 'Effect order', { ...listed('Modulation FX first|Tremolo / amp first'), fx: true }], 'Output Assign': ['Layer', 'Goes to'], 'Tone Level': ['Layer', 'Tone level'],
      'Keyboard Range Lower': ['Keys', 'Lowest key', KEY], 'Keyboard Range Upper': ['Keys', 'Highest key', KEY], 'Velocity Range Lower': ['Keys', 'Lowest velocity'], 'Velocity Range Upper': ['Keys', 'Highest velocity'], 'Velocity Sensitivity': ['Keys', 'Velocity sensitivity'], 'Velocity Max': ['Keys', 'Velocity limit'], 'Layer Transpose': ['Keys', 'Transpose', SEMI], ...controllers('Controllers'),
      'Coarse Tune': ['Playing', 'Coarse tune', SEMI], 'Fine Tune': ['Playing', 'Fine tune', CENTS], 'Mono/Poly': ['Playing', 'Voice', { ...listed('Mono|Poly|Mono legato'), ...REST }], 'Pitch Bend Range': ['Playing', 'Bend range', { help: 'In semitones.', only: ['', 'clav', 'wheel'] }], 'Portamento Switch': ['Playing', 'Portamento', { ...OFF_ON, ...REST }], 'Portamento Time': ['Playing', 'Portamento time', REST],
      ...Object.fromEntries([['Cutoff', 'Cutoff'], ['Resonance', 'Resonance'], ['Attack Time', 'Attack time'], ['Decay Time', 'Decay time'], ['Release Time', 'Release time'], ['Vibrato Rate', 'Vibrato rate'], ['Vibrato Depth', 'Vibrato depth'], ['Vibrato Delay', 'Vibrato delay']].map(([n, s]) => [`${n} Offset`, ['Sound', s, REST]])),
      'Tone Color': ['Tone designer', 'Tone color', { help: 'What it changes belongs to the tone.' }], Character: ['Tone designer', 'Character', { ...PATCH, help: 'Softer to harder.' }], Nuance: ['Tone designer', 'Nuance', { ...PATCH, help: 'Changes the phase of the left and right sound.' }], 'Hammer Noise': ['Tone designer', 'Hammer noise', PATCH], 'Damper Noise': ['Tone designer', 'Damper noise', { only: ['piano', 'epiano'] }], 'String Resonance': ['Tone designer', 'String resonance', PATCH], 'Key Off Resonance': ['Tone designer', 'Key off resonance', { only: ['piano', 'epiano', 'clav'] }],
      'Sound Lift': ['Tone designer', 'Sound lift', { only: ['piano', 'epiano'], help: 'Soft notes get louder.' }], 'Mechanical Key On Noise': ['Tone designer', 'Key on noise', EP], 'Mechanical Key Off Noise': ['Tone designer', 'Key off noise', EP], 'Hum Noise': ['Tone designer', 'Hum noise', { only: ['epiano', 'clav'] }],
      'Percussion Harmonic': ['Percussion', 'Percussion', WHEEL], 'Percussion Slow': ['Percussion', 'Decay', WHEEL], 'Percussion Soft': ['Percussion', 'Level', WHEEL],
      Lid: ['Tone designer', 'Lid', { ...V, help: 'More: the lid is more open and the sound is brighter.' }], 'String Resonance#2': ['Tone designer', 'String resonance', V], 'Damper Resonance': ['Tone designer', 'Damper resonance', V], 'Hammer Noise#2': ['Tone designer', 'Hammer noise', V], 'Duplex Scale': ['Tone designer', 'Duplex scale', V], 'Key Off Resonance#2': ['Tone designer', 'Key off resonance', V], 'Cabinet Resonance': ['Tone designer', 'Cabinet resonance', V], 'Sound Board Resonator': ['Tone designer', 'Soundboard resonator', { ...V, help: 'Clearer notes in chords.' }], 'Damper Noise#2': ['Tone designer', 'Damper noise', V], 'Key Off Noise': ['Tone designer', 'Key off noise', V],
    },
    external: {
      'Layer Switch': ['Keys', U.MidiZone, OFF_ON], 'Keyboard Range Lower': ['Keys', 'Lowest key', KEY], 'Keyboard Range Upper': ['Keys', 'Highest key', KEY], 'Velocity Range Lower': ['Keys', 'Lowest velocity'], 'Velocity Range Upper': ['Keys', 'Highest velocity'], 'Layer Transpose': ['Keys', 'Transpose', SEMI], ...controllers('Controllers'),
      'MIDI OUT Port': ['Channel and program', 'Port'], 'MIDI Tx Channel': ['Channel and program', 'Channel', CHANNEL], 'Bank Select MSB (CC0)': ['Channel and program', 'Bank MSB', { ...orOff(), sw: 'Bank Select MSB Switch' }], 'Bank Select LSB (CC32)': ['Channel and program', 'Bank LSB', { ...orOff(), sw: 'Bank Select LSB Switch' }], 'Program Change': ['Channel and program', 'Program Change Sent', { ...orOff(1), program: true, sw: 'Program Change Switch' }],
      ...Object.fromEntries(sent.flatMap(([sw, value, card, label, x = {}]) => [[`${sw} Switch`, [card, `Send ${low(label)}`, { ...OFF_ON, keepNext: true }]], [value, [card, label, x]]])),
      ...Object.fromEntries([1, 2].flatMap((n) => [[`User Control Change ${n} Switch`, [`Controller ${n}`, 'Send', OFF_ON]], [`User Control Change ${n} Number`, [`Controller ${n}`, 'Controller', { options: range(128, (i) => [i, ccName(i)]), control: 'list' }]], [`User Control Change ${n} Value`, [`Controller ${n}`, 'Value']]])),
    },
  };
}

// ------------------------------------------------------------------ tones: the bank MSB is always 84, the number is bank LSB * 128 + program
/** 'number~name|name|...' -> [number, name]: a name without a number has the next one. */
const tonesOf = (s) => { let v = 0; return split(s).map((x) => { const m = /^(\d+)~(.*)$/.exec(x); v = m ? +m[1] : v + 1; return [v, m ? m[2] : x]; }); };
const WHEELS_AT = 0x378; // 06 78 of a zone
const MSB = 84, STUDIO_TONES = 2048, EXPANSION = 2176; // the first of the tones S01-S17 of the RD-2000, and of its expansions (bank LSB 17 and up)
const toneNo = (v) => (v >= EXPANSION ? `S${String.fromCharCode(48 + (v >> 7))}${String((v & 127) + 1).padStart(2, '0')}` : v >= STUDIO_TONES ? `S${String(v - STUDIO_TONES + 1).padStart(2, '0')}` : num4(v > 1112 ? v + 888 : v + 1)); // as in the Sound Lists: 1113, then 2001; SA01 is bank LSB 17, SB01 18
/** The tones of the ten TONE buttons of the RD-800, by the number of their first tone. */
const BUTTON_TONES = [0, 27, 68, 137, 168, 254, 339, 384, 521, 691, 1113], BUTTONS = split('Concert|Studio|Vintage|Modern|Clav|Organ|Strings|Pad / choir|Bass|Other');

/** The editor of a unit. unit: see roland-rd800.js. */
export function rdStage800(unit) {
  const big = unit.id !== 'rd800', U = { tables: unit.id, tones: [], kinds: {}, kin: [], big, patterns: fw.PATTERNS, ...unit, Own: unit.own.charAt(0).toUpperCase() + unit.own.slice(1), Zone: big ? 'Zone' : 'Layer', MidiZone: big ? 'MIDI zone' : 'MIDI layer' }, { N, tables: UNIT, own, Own, zones: ZONES } = U, FX_ZONES = 4, PER_BANK = 20;
  const LOOK = looks(U), [MFX, DELAY, REVERB] = fw.FX_OF[UNIT].map((l) => l.flatMap(([a, n]) => fw.TYPES.slice(a, a + n))), FX_NAMES = typeNames(MFX);
  const RESONANCE = MFX.findIndex((t) => t[0] === 'SYM.RESONCE'), AMPS = MFX.flatMap(([s], i) => ((i > 56 && i < 62) || /^(MKS-20|ROTARY Type2)/.test(s) ? [i] : [])), OLD = (i) => i > 56 && i < 77; // the types that the manual does not give for the modulation FX
  const GROUPS = [...fw.TONES[UNIT], ...U.tones].map(([label, s]) => [label, tonesOf(s).map(([v, name]) => [v, `${toneNo(v)} ${name}`])]);
  const TONE_AT = new Map(GROUPS.flatMap(([, l], g) => l.map(([v, text]) => [v, { v, g, text, name: text.replace(/^\S+ /, '') }]))), ALL_TONES = GROUPS.flatMap(([, l]) => l), TONES = [...TONE_AT.values()], KINDS = Object.fromEntries(Object.entries(fw.KINDS[UNIT]).map(([k, l]) => [k, [...l, ...(U.kinds[k] ?? [])]]));
  /** Which settings the unit offers for a tone: '' stands for all tones without a designer of their own. */
  const kindOf = (v) => Object.keys(KINDS).find((k) => KINDS[k].some(([a, n]) => v >= a && v < a + n)) ?? '', WHEELS = KINDS.wheel.flatMap(([a, n]) => range(n, (i) => a + i));

  // ---------------------------------------------------------------- the blocks
  const TEMP = A('10 00 00 00'), at = (hh) => TEMP + (hh << 7), rowsOf = (row) => { let o = 0; return fw.ROWS[UNIT][row].flatMap(([n, min, max, first, name, texts, times = 1]) => range(times, () => { const r = min > max ? [o, n, 0, 127, first, '-', texts] : [o, n, min, max, first, name, texts]; o += n; return r; })); };
  const each = (n, row, key, place, section) => range(n, (i) => ({ row, n: i, key: `${key}${i}`, at: at(place(i)), section: () => section(i) })), four = (first, next, step) => (i) => (i < 4 ? first + step * i : next + step * (i - 4));
  const PLAY = { Rhythm: 'play', Equalizer: 'fx', 'Sympathetic resonance': 'fx', 'Resonance body': 'fx', 'Resonance without the pedal': 'fx', 'Key touch': 'keys', Keyboard: 'keys' };
  const SETUP = [
    { row: 'common', key: 'c', at: at(0), section: (g) => PLAY[g] ?? 'common' }, { row: 'song', key: 'r', at: at(2), section: () => 'play' }, { row: 'delay', key: 'd', at: at(4), section: () => 'fx' }, { row: 'reverb', key: 'v', at: at(6), section: () => 'fx' },
    ...each(2 * FX_ZONES, 'mfx', 'm', (i) => 0x10 + 2 * i, (i) => `f${i >> 1}`), ...each(ZONES.length, 'internal', 'z', four(0x20, 0x50, 8), (i) => `p${i}`), ...each(ZONES.length, 'external', 'x', four(0x40, 0x70, 2), (i) => `x${i}`),
    ...(U.ex ? each(ZONES.length, 'wheels', 'w', four(0x20, 0x50, 8), (i) => `p${i}`).map((b) => ({ ...b, at: b.at + WHEELS_AT })) : []), // only in the document of the RD-2000 EX
  ];
  const SYS = [{ row: 'system', key: 's', at: 0, section: () => 'system' }, { row: 'comp', key: 'q', at: A('00 00 01 00'), section: () => 'comp' }, ...(big ? [] : [{ row: 'vlink', key: 'l', at: A('00 00 02 00'), section: () => 'system' }, { row: 'buttons', key: 'b', at: A('00 00 03 00'), section: () => 'buttons' }])];
  const tables = Object.fromEntries([...new Set([...SETUP, ...SYS].map((b) => b.row))].map((row) => [row, row === 'wheels' ? [[0, 1, 0, 2, 0, 'Tone Wheel Type']] : rowsOf(row)]));
  const nameIn = (row, name) => { const r = tables[row].find((x) => x[5] === name); if (!r) throw new Error(`${N}: ${row} ${name}`); return r[0]; };
  /** Pieces of at most 128 bytes, cut between values: the unit gives no more in an answer. from, to: part of a block. */
  const cut = (table, from = 0, to = Infinity) => { const out = []; for (const [o, n] of table) { if (o < from || o >= to) continue; const last = out.at(-1); if (last && last[1] + n <= PIECE) last[1] += n; else out.push([o, n]); } return out; };
  const cardOf = (b, group) => (b.row === 'mfx' ? (b.n & 1 ? 'Tremolo / amp simulator' : 'Modulation FX') : group);
  const one = (address, bytes, ctx) => dt1(MODEL, ctx.deviceId, intToAddr(address), Array.from(bytes));

  const TONE = nameIn('internal', big ? 'Program Tone Bank Select MSB' : 'Live Set Tone Bank Select MSB'), TONE_FROM = nameIn('internal', 'Tone Bank Select MSB'), TONE_TO = nameIn('internal', 'Mono/Poly'); // the unit fills TONE_FROM to TONE_TO from the tone
  const toneAt = (d, base) => (d[base + TONE] === MSB ? d[base + TONE + 1] * 128 + d[base + TONE + 2] : -1), tonePut = (d, base, v) => { d[base + TONE] = MSB; d[base + TONE + 1] = v >> 7; d[base + TONE + 2] = v & 127; };

  /** An answer with the last byte of a tone's number makes the RD-800 load that tone again, without its edits (seen in its OS). So these bytes are asked for last. */
  const LAST = big ? null : TONE + 2;

  function build(blocks) {
    const params = [], parts = [];
    let size = 0;
    for (const b of blocks) {
      const base = size, table = tables[b.row], length = table.at(-1)[0] + table.at(-1)[1], L = LOOK[b.row] ?? {};
      const add = (p) => {
        const q = { section: b.section(p.group), ...p, group: cardOf(b, p.group), key: `${b.key}_${p.at}`, offset: base + p.at, address: b.at + p.at, block: b.row, n: b.n ?? 0 }, n = q.nibbles || q.size || 1;
        q.send ??= (_v, ctx, d) => one(q.address, d.slice(q.offset, q.offset + n), ctx);
        params.push(q);
      };
      const taken = new Set((CUSTOM[b.row] ?? (() => []))(add, base, b, table));
      for (const [at, n, min, max, first, name, texts] of table) {
        if (taken.has(at)) continue;
        const entry = L[name], [group, label, { only, fx, ...extra } = {}] = entry && !(fx_(entry) && b.n >= FX_ZONES) ? entry : ['Not shown', `Reserved ${at}`, { hidden: true, help: "Reserved in the maker's map. Kept as it is." }];
        add({ at, min, max, default: first, ...(n > 1 ? { nibbles: n } : {}), group, label, ...(entry && !extra.options && !extra.format ? look(texts, min) : {}), ...extra, ...(only ? { dynamic: (d) => ({ hidden: !only.includes(kindOf(toneAt(d, base))) }) } : {}) });
      }
      for (const s of Object.keys(L)) if (!table.some((r) => r[5] === s) && !unused(s)) throw new Error(`${N}: ${b.row} has no ${s}`);
      parts.push({ row: b.row, n: b.n ?? 0, key: b.key, address: b.at, offset: base, size: length, pieces: b.row === 'internal' && LAST ? cut(table).flatMap(([o, n]) => (o <= LAST && LAST < o + n ? [[o, LAST - o], [LAST + 1, o + n - LAST - 1]] : [[o, n]])) : cut(table), last: b.row === 'internal' && LAST ? [[LAST, 1]] : [] });
      size += length;
    }
    params.sort((x, y) => x.offset - y.offset);
    return { size, params, parts };
  }
  const fx_ = (entry) => entry[2]?.fx, unused = (s) => !big || /^(EQ (Low|High) Q)$/.test(s);
  const blockOf = (row, n = 0) => BUILT.setup.parts.find((p) => p.row === row && p.n === n);

  // ---------------------------------------------------------------- effects
  const typesOf = { mfx: MFX, delay: DELAY, reverb: REVERB }, FIRST = { mfx: 7, delay: 5, reverb: 2 }, SLOTS = { mfx: 32, delay: 20, reverb: 20 }, TYPE_AT = { mfx: 1, delay: 2, reverb: 0 }, FX_CARD = { mfx: 'Effect', delay: 'Delay', reverb: 'Reverb' }, ASSIGN = 3, ASSIGNS = big ? 3 : 2;
  const fxTypeAt = (kind, d, base) => (kind === 'mfx' ? d[base + 1] * 16 + d[base + 2] : d[base + TYPE_AT[kind]]), typeOf = (kind, t) => typesOf[kind][t] ?? typesOf[kind][0], paramsOf = (kind, t) => typeOf(kind, t).at(-1), choices = (t) => split(typeOf('mfx', t)[2]);
  /** Puts a type with its first values into the bytes of a block. */
  function setFx(d, kind, base, t) {
    if (kind === 'mfx') { d.set(nib(t, 2), base + 1); d.set(MFX[t][1], base + ASSIGN); } else d[base + TYPE_AT[kind]] = t;
    d.set(range(SLOTS[kind], (k) => nib(ZERO + (paramsOf(kind, t)[k]?.[1] ?? 0))).flat(), base + FIRST[kind]);
  }
  function effect(add, base, b, kind, table) {
    const types = typesOf[kind], card = FX_CARD[kind], first = FIRST[kind], amp = kind === 'mfx' && b.n & 1, from = kind === 'mfx' ? 0 : 1;
    const names = kind === 'mfx' ? FX_NAMES : typeNames(types), text = (i) => (kind === 'mfx' ? `${num3(i)} ${names[i]}${!amp && OLD(i) ? ' *' : ''}` : names[i]), list = range(types.length, (i) => i).slice(from).filter((i) => (amp ? AMPS.includes(i) : kind !== 'mfx' || i !== RESONANCE)).map((i) => [i, text(i)]);
    add({
      at: TYPE_AT[kind], ...(kind === 'mfx' ? { nibbles: 2 } : {}), min: from, max: types.length - 1, default: list[0][0], group: card, label: 'Type', options: list, relayout: true, control: 'list', fxKind: kind, help: `A new type starts with its own first values.${kind === 'mfx' && !amp ? ' The types with * are not in the manual.' : ''}`,
      dynamic: (d) => { const t = fxTypeAt(kind, d, base); return list.some(([v]) => v === t) || t >= types.length ? {} : { options: [...list, [t, text(t)]] }; },
      after: (d, v) => { setFx(d, kind, base, Math.min(v, types.length - 1)); return null; },
      send: (_v, ctx, d) => (kind === 'mfx' ? [[1, 2]] : [[TYPE_AT[kind], 1]]).concat(cut(table, kind === 'mfx' ? ASSIGN : first)).map(([o, n]) => one(b.at + o, d.slice(base + o, base + o + n), ctx)),
    });
    if (kind === 'mfx') for (let i = 0; i < ASSIGNS; i++) add({ at: ASSIGN + i, min: 0, max: 16, default: 0, group: card, label: ['Depth knob', 'Rate knob', 'Third knob'][i], options: range(17, (k) => [k, String(k)]), fxAssign: true, fxBase: base, help: 'What the knob changes.', dynamic: (d) => { const l = choices(fxTypeAt(kind, d, base)); return { hidden: l.length < 2, max: l.length - 1, options: l.map((s, k) => [k, fxLabel(s)]) }; } });
    if (kind === 'mfx') for (let i = ASSIGNS; i < 4; i++) add({ at: ASSIGN + i, min: 0, max: 16, default: 0, group: card, label: `Reserved ${i + 1}`, hidden: true });
    for (let k = 0; k < SLOTS[kind]; k++) {
      add({
        at: first + 4 * k, nibbles: 4, bias: ZERO, min: Math.min(0, ...types.map((t) => t.at(-1)[k]?.[2] ?? 0)), max: Math.max(1, ...types.map((t) => t.at(-1)[k]?.[3] ?? 0)), default: 0, group: card, label: `Parameter ${k + 1}`, fxParam: k, fx: kind, fxBase: base,
        dynamic: (d) => {
          const p = paramsOf(kind, fxTypeAt(kind, d, base))[k];
          if (!p?.[0]) return { hidden: true };
          const [name, , min, max, texts, sync] = p, v = sync ? d[base + first + 4 * sync[0] + 3] : 0;
          return { label: fxLabel(name), min, max, ...look(texts, min), relayout: isNoteSwitch(texts), hidden: !!sync && v !== sync[1] };
        },
      });
    }
    return [...(kind === 'mfx' ? [1, 2, ...range(4, (i) => ASSIGN + i)] : [TYPE_AT[kind]]), ...range(4 * SLOTS[kind], (i) => first + i)];
  }

  const CUSTOM = {
    wheels(add, _base, b) { add({ at: 0, min: 0, max: 2, default: 0, group: 'Tone wheel', label: 'Wheels', options: [[0, 'Original'], [1, 'Vintage 1'], [2, 'Vintage 2']], dynamic: (d) => ({ hidden: kindOf(toneAt(d, blockOf('internal', b.n).offset)) !== 'wheel' }) }); return [0]; },
    mfx: (add, base, b, table) => effect(add, base, b, 'mfx', table), delay: (add, base, b, table) => effect(add, base, b, 'delay', table), reverb: (add, base, b, table) => effect(add, base, b, 'reverb', table),
    /** The tone. The unit loads the effects and the designer of a new tone itself, so the layer is read again after a pick. */
    internal(add, base, b, table) {
      const groups = GROUPS.map(([s], i) => [i, s]), now = (d) => toneAt(d, base), groupOf = (d) => TONE_AT.get(now(d))?.g ?? GROUPS.length;
      const send = (_v, ctx, d) => [one(b.at + TONE, d.slice(base + TONE, base + TONE + 3), ctx), ...BUILT.setup.parts.filter((p) => p === blockOf('internal', b.n) || (p.row === 'mfx' && p.n >> 1 === b.n)).flatMap((p) => p.pieces.map(([o, n]) => rq1(MODEL, ctx.deviceId, intToAddr(p.address + o), n)))];
      add({ at: TONE, group: 'Tone', label: 'Group', min: 0, max: GROUPS.length, default: 0, options: groups, relayout: true, get: groupOf, set: (d, v) => { if (v < GROUPS.length && v !== groupOf(d)) tonePut(d, base, GROUPS[v][1][0][0]); }, send, dynamic: (d) => (groupOf(d) < GROUPS.length ? {} : { options: [...groups, [GROUPS.length, 'Unknown']] }) });
      add({ at: TONE + 1, size: 2, group: 'Tone', label: 'Tone', min: 0, max: 128 * 128 - 1, default: 0, program: true, control: 'list', relayout: true, options: ALL_TONES, get: now, set: (d, v) => { if (v >= 0) tonePut(d, base, v); }, send, help: 'The unit loads the effects of the tone with it.', dynamic: (d) => { const g = groupOf(d), v = now(d); return { options: g < GROUPS.length ? GROUPS[g][1] : [[v, `Unknown tone ${v}`]] }; } });
      FEET.forEach((s, i) => { const o = nameIn('internal', `Harmonic Bar ${s}`); add({ at: o, min: 0, max: 8, default: i < 3 ? 8 : 0, group: 'Tone wheel', label: s, control: 'drawbar', help: `Harmonic bar ${s}: 0 is pushed in, 8 is pulled out.`, get: (d) => clamp(d[base + o] - BAR0, 0, 8), set: (d, v) => { d[base + o] = BAR0 + v; }, dynamic: (d) => ({ hidden: kindOf(now(d)) !== 'wheel' }) }); });
      // the tone color of a tone moves its harmonic bars too, by up to 8 steps: they are read again
      const color = nameIn('internal', 'Tone Color'), bars = nameIn('internal', `Harmonic Bar ${FEET[0]}`), [group, label, x] = LOOK.internal['Tone Color'];
      add({ at: color, min: 0, max: 127, default: 64, group, label, ...x, send: (_v, ctx, d) => [one(b.at + color, [d[base + color]], ctx), rq1(MODEL, ctx.deviceId, intToAddr(b.at + bars), 9)] });
      return [color, TONE, TONE + 1, TONE + 2, ...FEET.map((s) => nameIn('internal', `Harmonic Bar ${s}`)), ...table.filter((r) => /^Micro/.test(r[5])).map((r) => r[0])]; // the notes have a page of their own
    },
    external(add, base, b) {
      const taken = [];
      for (const [name, [group, label, x]] of Object.entries(LOOK.external)) {
        if (!x?.sw) continue;
        const { sw, ...rest } = x, o = nameIn('external', name);
        add({ at: o - 1, size: 2, min: 0, max: 128, default: 128, group, label, ...rest, get: (d) => (d[base + o - 1] ? d[base + o] : 128), set: (d, v) => { d[base + o - 1] = v < 128 ? 1 : 0; if (v < 128) d[base + o] = v; } });
        if (nameIn('external', sw) !== o - 1) throw new Error(`${N}: ${name}`);
        taken.push(o - 1, o);
      }
      return taken;
    },
    common(add, base, _b, table) {
      const taken = [];
      for (const [o, , min, max, first, name] of table) if (name === `${big ? 'Program' : 'Live Set'} Name` || name === 'Memo') { add({ at: o, min, max, default: first, group: name === 'Memo' ? 'Memo' : 'Name', label: `Letter ${o + 1}`, hidden: true }); taken.push(o); }
      return taken;
    },
    buttons(add, base, _b, table) {
      table.forEach(([o, n, min], i) => {
        if (i < 10) { const l = ALL_TONES.length ? range(BUTTON_TONES[i + 1] - BUTTON_TONES[i], (k) => [k, TONE_AT.get(BUTTON_TONES[i] + k).text]) : []; add({ at: o, nibbles: n, min, max: 1023, default: 0, group: 'TONE buttons', label: BUTTONS[i], options: l, control: 'list', program: true, help: 'The tone that the button calls first.', dynamic: (d) => { const v = valueAt(d, base + o, n); return v < l.length ? { max: l.length - 1 } : { options: [...l, [v, `Unknown ${v + 1}`]] }; } }); return; }
        const l = range(PER_BANK, (k) => [k, slotNo(i - 10, k)]);
        add({ at: o, min, max: 63, default: 0, group: 'LIVE SET buttons', label: `Button ${'ABCDEFGHIJ'[i - 10]}`, options: l, control: 'list', program: true, help: 'The live set that the button calls first.', dynamic: (d) => (d[base + o] < PER_BANK ? { max: PER_BANK - 1 } : { options: [...l, [d[base + o], `Unknown ${d[base + o] + 1}`]] }) });
      });
      return table.map((r) => r[0]);
    },
  };
  const NAME_LEN = 16, MEMO = big ? nameIn('common', 'Memo') : 0, MEMO_LEN = 32;
  const textAt = (d, o, n) => String.fromCharCode(...d.slice(o, o + n)).replace(/[\0 ]+$/, ''), putText = (d, o, n, s) => { const t = String(s ?? '').replace(/[^ -~]/g, ' ').slice(0, n).padEnd(n); for (let i = 0; i < n; i++) d[o + i] = t.charCodeAt(i); return d; };
  const slotNo = (bank, i) => `${String.fromCharCode(65 + bank)}-${String(i + 1).padStart(2, '0')}`;

  const BUILT = { setup: build(SETUP), system: build(SYS) }, S = BUILT.setup, SET_SIZE = S.size;
  // the page Note voicing: one layer and one kind of setting at a time. Which ones are two bytes of the editor behind those of the unit
  const WHAT = [
    { label: 'Tuning', type: 'Micro Tune Type', at: nameIn('internal', 'MicroTune'), n: 4, min: 12, max: 1012, first: 512, format: (v) => signed((v - 512) / 10, 1), help: 'In cents.' },
    { label: 'Level', type: 'Micro Amp Type', at: nameIn('internal', 'MicroAmp'), n: 1, min: 14, max: 64, first: 64, format: (v) => String(v - 64), help: 'Lower: the key is softer than the others.' },
    { label: 'Character', type: 'Micro Shift Type', at: nameIn('internal', 'MicroShift'), n: 1, min: 59, max: 69, first: 64, format: (v) => signed(v - 64), help: 'Softer to harder, on top of "Character" of the tone.' },
  ];
  {
    const zone = (d) => blockOf('internal', Math.min(d[SET_SIZE], ZONES.length - 1)), what = (d) => WHAT[Math.min(d[SET_SIZE + 1], 2)], studio = (d) => kindOf(toneAt(d, zone(d).offset)) === 'vpiano';
    /** The switch of the shown values: its place, and the texts of its values. The V-Piano tones have switches of their own. */
    const sw = (d) => { const w = what(d), v = studio(d); return { at: nameIn('internal', w.type + (v ? '#2' : '')), l: v || w === WHAT[0] ? split('Off|Preset|User') : split('Off|User') }; };
    S.params.push({ key: 'note_zone', section: 'voicing', group: 'Keys of', label: U.Zone, offset: SET_SIZE, min: 0, max: ZONES.length - 1, default: 0, options: ZONES.map((s, i) => [i, s]), relayout: true, help: 'Whose keys this page shows.', send: () => [] });
    S.params.push({ key: 'note_what', section: 'voicing', group: 'Keys of', label: 'Setting', offset: SET_SIZE + 1, min: 0, max: 2, default: 0, options: WHAT.map((w, i) => [i, w.label]), relayout: true, help: 'What the keys below set.', send: () => [] });
    S.params.push({ key: 'note_type', section: 'voicing', group: 'Keys of', label: 'Use', offset: SET_SIZE, min: 0, max: 2, default: 0, options: listed('Off|Preset|User').options, help: 'User: the values below. A new value sets it to User.', get: (d) => d[zone(d).offset + sw(d).at], set: (d, v) => { d[zone(d).offset + sw(d).at] = v; }, dynamic: (d) => { const { l } = sw(d); return { max: l.length - 1, options: l.map((s, i) => [i, s]) }; }, send: (_v, ctx, d) => one(zone(d).address + sw(d).at, [d[zone(d).offset + sw(d).at]], ctx) });
    for (let k = 0; k < 128; k++) {
      const o = (d) => what(d).at + what(d).n * k;
      S.params.push({ key: `note_${k}`, section: 'voicing', group: `Octave ${Math.floor(k / 12) - 1}`, label: noteName(k), offset: SET_SIZE, min: 12, max: 1012, default: 512, relayout: false, get: (d) => valueAt(d, zone(d).offset + o(d), what(d).n), dynamic: (d) => { const { min, max, format, help, first } = what(d); return { min, max, format, help, default: first }; },
        set: (d, v) => { put(d, zone(d).offset + o(d), what(d).n, v); d[zone(d).offset + sw(d).at] = sw(d).l.length - 1; }, send: (_v, ctx, d) => { const z = zone(d), s = sw(d).at; return [one(z.address + s, [d[z.offset + s]], ctx), one(z.address + o(d), d.slice(z.offset + o(d), z.offset + o(d) + what(d).n), ctx)]; } });
    }
    S.size += 2;
  }

  // ---------------------------------------------------------------- valid values
  /** A value outside its range goes to its first value; an effect number or a value the type does not have too. */
  function safe(kind, data) {
    const built = BUILT[kind], d = new Uint8Array(built.size);
    d.set(Uint8Array.from(data).slice(0, built.size));
    for (const b of built.parts) if (typesOf[b.row]) { const t = fxTypeAt(b.row, d, b.offset); if (t >= typesOf[b.row].length || (b.row !== 'mfx' && !t)) setFx(d, b.row, b.offset, b.row === 'mfx' ? (b.n & 1 ? AMPS[0] : 0) : 1); }
    for (const b of built.parts) for (const [o, n, min, max, first, name] of tables[b.row]) {
      if (typesOf[b.row] && (o >= FIRST[b.row] || name === 'Type')) continue;
      const v = valueAt(d, b.offset + o, n);
      if (v < min || v > max) put(d, b.offset + o, n, first); else if (n > 1) put(d, b.offset + o, n, v);
    }
    for (const p of built.params) {
      if (p.fxParam === undefined && !p.fxAssign) continue;
      const kind2 = p.fxAssign ? 'mfx' : p.fx, t = fxTypeAt(kind2, d, p.fxBase), q = p.fxAssign ? [0, 0, 0, choices(t).length - 1] : paramsOf(kind2, t)[p.fxParam] ?? [0, 0, 0, 0], n = p.fxAssign ? 1 : 4, zero = p.fxAssign ? 0 : ZERO, v = valueAt(d, p.offset, n) - zero;
      if (v < q[2] || v > q[3]) put(d, p.offset, n, q[1] + zero); else if (n > 1) put(d, p.offset, n, v + zero);
    }
    if (kind === 'setup') { if (d[SET_SIZE] >= ZONES.length) d[SET_SIZE] = 0; if (d[SET_SIZE + 1] > 2) d[SET_SIZE + 1] = 0; }
    return d;
  }
  const at$ = (row, n, name) => blockOf(row, n).offset + nameIn(row, name);
  function defaults(kind) {
    const built = BUILT[kind], d = new Uint8Array(built.size);
    for (const b of built.parts) for (const [o, n, , , first] of tables[b.row]) put(d, b.offset + o, n, first);
    if (kind === 'system') return d;
    for (const b of built.parts) {
      if (typesOf[b.row]) setFx(d, b.row, b.offset, b.row === 'mfx' ? (b.n & 1 ? AMPS[0] : 0) : b.row === 'reverb' ? 3 : 1);
      if (b.row === 'internal') { tonePut(d, b.offset, 0); d[b.offset + nameIn('internal', 'Layer Switch')] = b.n ? 0 : 1; }
      if (b.row === 'external') { d[b.offset + nameIn('external', 'Layer Switch')] = 0; d[b.offset + nameIn('external', 'MIDI Tx Channel')] = b.n; }
    }
    return NAME.set(d, `New ${Own}`);
  }
  const NAME = { length: NAME_LEN, get: (d) => textAt(d, 0, NAME_LEN), set: (d, s) => putText(d, 0, NAME_LEN, s) };

  // ---------------------------------------------------------------- reading and writing
  const read = (api, a, size) => readBlock(api.g.client, MODEL, api.ctx.deviceId, intToAddr(a), size);
  async function fetchBlocks(api, kind) {
    const out = defaults(kind);
    for (const [p, o, n] of asked(kind)) out.set(await read(api, p.address + o, n), p.offset + o);
    return out;
  }
  /** What a read asks for, in order. */
  const asked = (kind) => ['pieces', 'last'].flatMap((k) => BUILT[kind].parts.flatMap((p) => p[k].map(([o, n]) => [p, o, n])));
  /** Reads what plays. The RD-800 has loaded its tones again then, so the edits go back. */
  async function readBack(api, kind) {
    const d = await fetchBlocks(api, kind);
    if (kind === 'setup' && LAST) for (const m of write(kind, d, api.ctx.deviceId)) await api.send(m);
    return d;
  }
  /** A whole write. A new tone brings effects and designer values of its own, so the tones go first; the bytes that the unit fills from the tone are not sent again. The
   * effects follow the layers, because a button assigned to a setting sets it. The harmonic
   * bars come once more at the end: a new tone color moves them a moment after it arrives. */
  function write(kind, data, dev) {
    const d = safe(kind, data), ctx = { deviceId: dev }, send = (p, o, n) => one(p.address + o, d.slice(p.offset + o, p.offset + o + n), ctx), { parts } = BUILT[kind];
    return [...parts.filter((p) => p.row === 'internal').map((p) => send(p, TONE, 3)), ...[...parts.filter((p) => p.row !== 'mfx'), ...parts.filter((p) => p.row === 'mfx')].flatMap((p) => (p.row === 'internal' ? [...cut(tables.internal, 0, TONE_FROM), ...cut(tables.internal, TONE_TO)] : p.pieces).map(([o, n]) => send(p, o, n))), ...parts.filter((p) => p.row === 'internal').map((p) => send(p, nameIn('internal', `Harmonic Bar ${FEET[0]}`), 9))];
  }
  function lay(kind, d, raw) {
    const p = parseDt1(raw, MODEL);
    if (!p?.ok) return false;
    const a = addrToInt(p.addr);
    let hit = false;
    for (const b of BUILT[kind].parts) for (let i = Math.max(0, b.address - a); i < p.data.length && a + i < b.address + b.size; i++) { d[b.offset + a + i - b.address] = p.data[i]; hit = true; }
    return hit;
  }
  const kindAt = (a) => Object.keys(BUILT).find((k) => BUILT[k].parts.some((p) => a >= p.address && a < p.address + p.size)) ?? null, isData = (raw) => !!parseDt1(raw, MODEL);
  const fromSyx = (kind) => (msgs) => {
    const d = defaults(kind), seen = new Set(), long = msgs.map((m) => parseDt1(m, MODEL)).filter((p) => p?.ok && p.data.length > 8).map((p) => addrToInt(p.addr)), several = new Set(long).size < long.length;
    let any = false;
    for (const m of msgs) {
      const p = parseDt1(m, MODEL), a = p?.ok ? addrToInt(p.addr) : -1;
      if (kindAt(a) !== kind || (several && seen.has(a))) continue; // the first one of a file with several
      seen.add(a);
      any = lay(kind, d, m) || any;
    }
    return any ? safe(kind, d) : null;
  };
  const askAll = (kind) => (ctx) => asked(kind).map(([p, o, n]) => rq1(MODEL, ctx.deviceId, intToAddr(p.address + o), n));
  const expect = (kind) => asked(kind).length;

  // ---------------------------------------------------------------- the memory: banks of 20, one after another in the bank numbers from 84/64
  const BANKS = U.count / PER_BANK, CHANNEL_AT = nameIn('system', `${big ? 'Program' : 'Live Set'} Control Channel`);
  /** Selects a stored sound: a program change on the control channel. Is that off, it is set to 16 first. */
  function recall(ctx, bank, i) {
    const now = ctx?.loaded?.has('system') ? ctx.data.system[CHANNEL_AT] : 16, ch = (now || 16) - 1, n = bank * PER_BANK + i;
    return [...(now ? [] : [one(CHANNEL_AT, [16], ctx)]), [0xb0 | ch, 0, MSB], [0xb0 | ch, 32, 64 + (n >> 7)], [0xc0 | ch, n & 127]];
  }
  const select = async (api, bank, i) => { for (const m of recall(api.ctx, bank, i)) await api.send(m); await sleep(api.g?.demo ? 0 : WAIT); }, WAIT = 700;
  const readName = async (api, bank, i) => { await select(api, bank, i); return textAt(Uint8Array.from(await read(api, TEMP, NAME_LEN)), 0, NAME_LEN); };

  // ---------------------------------------------------------------- simulator (demo mode, tests)
  const DEMO = ['Demo Grand', 'Demo EP Chorus', 'Demo Organ', 'Demo Strings', 'Demo Clav', 'Demo Pad', 'Demo Piano+Pad', 'Demo Bass'], DEMO_TONE = [0, KINDS.epiano[0][0], WHEELS[0], 339, 168, 384, 12, 521];
  function demo(i) {
    const d = defaults('setup'), k = i % DEMO.length;
    NAME.set(d, `${DEMO[k]}${i < DEMO.length ? '' : ` ${1 + Math.floor(i / DEMO.length)}`}`);
    tonePut(d, blockOf('internal').offset, DEMO_TONE[k] + (i >> 3) % 4);
    if (k === 6) { d[at$('internal', 1, 'Layer Switch')] = 1; tonePut(d, blockOf('internal', 1).offset, 390); d[at$('internal', 1, 'Volume')] = 70; }
    if (k === 1) { setFx(d, 'mfx', blockOf('mfx').offset, FX_NAMES.indexOf('Chorus')); d[blockOf('mfx').offset] = 1; }
    if (k === 2) { setFx(d, 'mfx', blockOf('mfx', 1).offset, FX_NAMES.indexOf('Rotary')); d[blockOf('mfx', 1).offset] = 1; FEET.forEach((s, n) => { d[at$('internal', 0, `Harmonic Bar ${s}`)] = BAR0 + (n < 3 ? 8 : ((i >> 3) * (n + 1)) % 9); }); }
    return safe('setup', d);
  }
  function simulate() {
    const mem = new Map(), lie = (kind, d) => { for (const p of BUILT[kind].parts) for (let i = 0; i < p.size; i++) mem.set(p.address + i, d[p.offset + i]); };
    lie('system', defaults('system')); lie('setup', demo(0));
    let msb = 0, lsb = 0;
    return {
      mem,
      handle(d) {
        const s = d[0] & 0xf0, control = (d[0] & 15) + 1 === mem.get(CHANNEL_AT);
        if (s === 0xb0) { if (control && d[1] === 0) msb = d[2]; if (control && d[1] === 32) lsb = d[2]; return []; }
        if (s === 0xc0) { const n = (lsb - 64) * 128 + d[1]; if (control && msb === MSB && n >= 0 && n < U.count) lie('setup', demo(n)); return []; }
        if (d[0] !== 0xf0) return null;
        if (d[1] === 0x7e && d[3] === 0x06 && d[4] === 0x01) return [[0xf0, 0x7e, 0x10, 0x06, 0x02, 0x41, ...ID, 0xf7]];
        if (!isOurs(d)) return null;
        const p = parseDt1(d, MODEL);
        if (p) { if (p.ok) { const a = addrToInt(p.addr); p.data.forEach((v, i) => { if (mem.has(a + i)) mem.set(a + i, v); }); } return []; }
        if (d[6] !== 0x11) return [];
        const a = addrToInt(Array.from(d.slice(7, 11))), size = addrToInt(Array.from(d.slice(11, 15))), out = [];
        for (const q of ['setup', 'system'].flatMap((k) => BUILT[k].parts)) { const f = Math.max(a, q.address), t = Math.min(a + size, q.address + q.size); if (t > f) out.push(...dt1Chunks(MODEL, d[2], intToAddr(f), range(t - f, (i) => mem.get(f + i)))); }
        return out;
      },
    };
  }

  // ---------------------------------------------------------------- messages in words, files
  const hex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(' '), isOurs = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && MODEL.every((b, i) => raw[3 + i] === b), WORDS = { setup: `${Own} that plays`, system: 'System' };
  const ID = [0x75, 0x02, 0x00, big ? 1 : 0, U.ex ? 1 : 0, big ? 1 : 0, 0x00, 0x00]; // family, family number, version
  const isEx = (msgs) => msgs.some((m) => { const p = parseDt1(m, MODEL); if (!p?.ok) return false; const from = addrToInt(p.addr); return BUILT.setup.parts.some((b) => { const i = b.row === 'internal' ? b.address + TONE - from : -1; return i >= 0 && i + 2 < p.data.length && p.data[i] === MSB && p.data[i + 1] === 18; }); }); // a tone that only the RD-2000 EX has
  function describe(raw) {
    const p = parseDt1(raw, MODEL);
    if (p) { const k = kindAt(addrToInt(p.addr)); return `${N} DT1 ${hex(p.addr)} (${p.data.length} bytes)${k ? `: ${WORDS[k]}` : ''}${p.ok ? '' : ' checksum error'}`; }
    return isOurs(raw) && raw[6] === 0x11 ? `${N} RQ1 ${hex(raw.slice(7, 11))} size ${addrToInt(Array.from(raw.slice(11, 15)))}` : null;
  }
  /** Both units have one Model ID. Only the RD-2000 has the zones 5 to 8 and the longer blocks. */
  const wide = (msgs) => msgs.some((m) => { const p = parseDt1(m, MODEL); if (!p?.ok) return false; const [a, b, c, e] = p.addr, end = c * 128 + e + p.data.length; return a === 0x10 && b === 0 && ((c >= 0x50 && c < 0x78) || (c < 2 && end > 0x7f) || (c >= 0x20 && c < 0x40 && (c & 7) * 128 + e + p.data.length > 0x352)); });
  /** A SysEx file split into the objects it holds: a place that comes again starts the next sound. */
  function libraryItems(msgs) {
    const items = [], has = new Map();
    for (const m of msgs) {
      const p = parseDt1(m, MODEL), a = p?.ok ? addrToInt(p.addr) : -1, kind = a < 0 ? null : kindAt(a), place = `${a} ${p?.data.length}`;
      let it = items.findLast((x) => x.object === kind);
      if (it && kind === 'setup' && has.get(it).has(place)) it = null;
      if (!it) { const n = items.filter((x) => x.object === kind).length; it = { key: `${kind ?? 'other'}${n || ''}`, label: kind ? `${kind === 'setup' ? Own : 'System'}${n ? ` ${n + 1}` : ''}` : 'Other messages', object: kind, name: '', msgs: [] }; items.push(it); has.set(it, new Set()); }
      if (kind === 'setup' && a === TEMP && p.data.length > NAME_LEN) it.name = textAt(p.data, 0, NAME_LEN);
      has.get(it).add(place); it.msgs.push(m);
    }
    return items;
  }

  // ---------------------------------------------------------------- the definition
  const TR = rdTranslator({
    family: U.family, kin: U.kin, zones: ZONES.length, fxZones: FX_ZONES, size: S.size, init: () => defaults('setup'), safe: (d) => safe('setup', d), nameOf: NAME.get, setName: NAME.set, TONE_AT, TONES, WHEELS, effects: FX_NAMES, amps: AMPS, toneGet: (d, i) => toneAt(d, blockOf('internal', i).offset), tonePut: (d, i, v) => tonePut(d, blockOf('internal', i).offset, v),
    zone: (i) => { const z = (s) => at$('internal', i, s); return { on: z('Layer Switch'), low: z('Keyboard Range Lower'), high: z('Keyboard Range Upper'), transpose: z('Layer Transpose'), level: z('Volume'), delay: z('Delay Send Level'), reverb: z('Reverb Send Level'), coarse: z('Coarse Tune'), fine: z('Fine Tune'), mono: z('Mono/Poly'), bend: z('Pitch Bend Range'), porta: z('Portamento Switch'), time: z('Portamento Time'), bars: z(`Harmonic Bar ${FEET[0]}`) }; },
    fx: (n) => blockOf('mfx', n).offset, delay: blockOf('delay').offset, reverb: blockOf('reverb').offset, fxType: (d, n) => fxTypeAt('mfx', d, blockOf('mfx', n).offset), setFx: (d, kind, n, t) => setFx(d, kind, blockOf(kind, n).offset, t),
  });
  const object = (kind) => ({
    init: () => defaults(kind), params: BUILT[kind].params, size: BUILT[kind].size, cols: 3,
    receive: (raw, data) => { const d = Uint8Array.from(data); return lay(kind, d, raw) ? d : null; },
    toSyx: (d, ctx) => write(kind, d, ctx.deviceId).flat(), fromSyx: fromSyx(kind), fetch: (api) => readBack(api, kind),
  });
  const EQ = (s) => `c_${nameIn('common', `EQ ${s}`)}`, band = (type, b) => ({ type, freq: EQ(`${b} Frequency`), gain: EQ(`${b} Gain`), ...(type === 'peak' ? { q: EQ(`${b} Q`) } : {}) });
  const CATS = [[/drum|percussion|beat|hit$/i, 'drums'], [/fx|pulsating/i, 'fx'], [/piano|clav|harpsi|electric grand/i, 'piano'], [/organ/i, 'organ'], [/mallet|bell|celesta/i, 'mallet'], [/pad/i, 'pad'], [/string|orchestral/i, 'strings'], [/choir|scat/i, 'vocal'], [/bass/i, 'bass'], [/guitar|stroke/i, 'guitar'], [/brass|wood|flute|sax|recorder/i, 'brass'], [/synth/i, 'synth']];
  const pages = (key, word) => ZONES.map((s, i) => ({ key: `${key}${i}`, label: `${word}${s}` })), layers = pages('p', ''), fxPages = pages('f', 'Effects ').slice(0, FX_ZONES), memory = `${Own}s`, seconds = Math.ceil((S.size / 3125) * 1.25 + 1);

  return {
    sysex: { manufacturer: [0x41], model: MODEL, deviceIdDefault: 0x10 },
    minGap: 30, // the RD-800 loses requests that come 7 ms after the one before; at 10 ms it answers them all (emulator)
    gapAfter: (raw) => ((raw[0] & 0xf0) === 0xc0 ? WAIT : 0),
    speedTest: { target: { object: 'setup', label: Own } },
    describe, simulate, libraryItems,
    identity: (raw) => raw?.[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 0x06 && raw[4] === 0x02 && raw[5] === 0x41 && raw[6] === 0x75 && raw[7] === 0x02 && (raw[9] === 1) === big && (raw[10] === 1) === !!U.ex,
    recognise: (raw) => !!parseDt1(raw, MODEL)?.ok, prefer: (msgs) => (wide(msgs) !== big ? 1 : !big || isEx(msgs) === !!U.ex ? 2 : 1.5), isOwn: isOurs, isRequest: (raw) => isOurs(raw) && raw[6] === 0x11,
    fullDump: [
      { request: WORDS.setup, accept: isData, expect: expect('setup') }, { request: 'System', accept: isData, expect: expect('system') },
      ...range(U.count, (k) => { const bank = Math.floor(k / PER_BANK), i = k % PER_BANK; return { label: `${Own} ${slotNo(bank, i)}`, entry: `${memory}, bank ${slotNo(bank, 0)[0]}`, group: memory, bytes: (ctx) => [...recall(ctx, bank, i), ...askAll('setup')(ctx)], accept: isData, expect: expect('setup'), seconds }; }),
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
        key: 'setup', page: Own, icon: '♫', label: Own, autoLoad: true, ...object('setup'), name: NAME.get, category: (d) => { const g = GROUPS[TONE_AT.get(toneAt(d, blockOf('internal').offset))?.g]?.[0] ?? ''; return CATS.find(([re]) => re.test(g))?.[1] ?? 'keys'; },
        nameField: { ...NAME, help: `Up to ${NAME_LEN} letters, digits and signs.`, send: (d, ctx) => [one(TEMP, d.slice(0, NAME_LEN), ctx)] }, setName: (d, s) => { NAME.set(d, s); },
        toCommon: (d) => TR.toCommon(d), fromCommon: (c, base) => TR.fromCommon(c, base),
        ...(big ? {
          actions: [{
            label: 'Memo', title: `The memo of the program: up to ${MEMO_LEN} characters`, sends: true, run: async (api) => {
              const now = Uint8Array.from(api.ctx.data.setup), a = await api.form('Memo', [{ key: 'text', label: 'Text', type: 'text', value: textAt(now, MEMO, MEMO_LEN) }], 'Send', `Up to ${MEMO_LEN} letters, digits and signs.`);
              if (!a) return false;
              putText(now, MEMO, MEMO_LEN, a.text);
              for (const m of [one(TEMP + MEMO, now.slice(MEMO, MEMO + MEMO_LEN), api.ctx)]) await api.send(m);
              api.g?.setObjectData?.('setup', now, { edit: true, key: 'memo', sent: true });
              return true;
            },
          }],
        } : {}),
        sections: [...layers, ...fxPages, { key: 'fx', label: 'Delay, reverb and EQ' }, { key: 'play', label: 'Rhythm and song' }, { key: 'keys', label: 'Keyboard' }, { key: 'common', label: 'Pedals, knobs and voices' }, ...pages('x', 'MIDI '), { key: 'voicing', label: 'Note voicing' }],
        layout: [
          { group: 'Tone' }, { group: 'Layer' }, { group: 'Tone wheel', wide: true, rows: [{ label: 'Drawbars', keys: ZONES.flatMap((_, n) => FEET.map((s) => `z${n}_${nameIn('internal', `Harmonic Bar ${s}`)}`)) }] },
          ...['Percussion', 'Tone designer', 'Playing', 'Sound', 'Keyboard', 'Keys', 'Controllers', 'Key touch', 'Channel and program', 'Level and pan', 'Tuning', 'Portamento', 'Controller 1', 'Controller 2', 'Modulation FX', 'Tremolo / amp simulator', 'Delay', 'Reverb', 'Equalizer', 'Sympathetic resonance', 'Resonance body', 'Resonance without the pedal', 'Rhythm', 'Song and rhythm', 'Pedals', 'Buttons', 'Assign knobs', 'Sliders and wheels', 'Panel works on', 'Knobs of the panel', 'Voice reserve', 'Keys of', ...range(11, (i) => `Octave ${i - 1}`)].map((group) => ({ group })),
        ],
        groupInfo: {
          Sound: { envelope: false }, 'Voice reserve': { note: 'Voices kept free for a part.' }, 'Resonance body': { note: 'The unit does not show these.' }, 'Resonance without the pedal': { note: 'The unit does not show these.' },
          'Keys of': { note: 'Only the piano tones have voiced keys.' },
          Equalizer: { eq: { range: 15, db: (v) => (v - 64) / 5, bands: [band('lowshelf', 'Low'), band('peak', 'Mid Low'), band('peak', 'Mid Mid'), band('peak', 'Mid High'), band('highshelf', 'High')] } },
        },
        sendAll: { label: `Send to the ${N}`, memory: false, build: (d, ctx) => write('setup', d, ctx.deviceId) },
        note: `Edits the ${own} that plays, heard at once. To store it, press [WRITE] on the unit.`,
        generator: { exclude: ['Tone', 'Layer', 'Keyboard', 'Key touch', 'Keys', 'Controllers', 'Controller 1', 'Controller 2', 'Song and rhythm', 'Voice reserve', 'Pedals', 'Buttons', 'Assign knobs', 'Sliders and wheels', 'Panel works on', 'Knobs of the panel', 'Channel and program', 'Level and pan', 'Portamento', 'Tuning', 'Keys of', ...range(11, (i) => `Octave ${i - 1}`)], parts: [{ key: 'parts', label: `${U.Zone}s`, sections: layers.map((p) => p.key) }, { key: 'fx', label: 'Effects', sections: ['fx', ...fxPages.map((p) => p.key)] }, { key: 'play', label: 'Rhythm', sections: ['play'] }] },
        slots: {
          label: memory, banks: range(BANKS, (b) => [b, `Bank ${slotNo(b, 0)[0]}`]), count: () => PER_BANK, scannable: () => true, scanNote: () => `Selects the 20 ${own}s of the bank one after another, for about 20 seconds. The ${own} that plays comes back afterwards, with its edits.`,
          slotLabel: slotNo, name: NAME.get, recall: (b, i, ctx) => recall(ctx, b, i),
          fetch: async (api, b, i) => { await select(api, b, i); return fetchBlocks(api, 'setup'); }, fetchName: readName,
          scanBank: async (api, b, onName, stop) => { const before = await fetchBlocks(api, 'setup'); try { for (let i = 0; i < PER_BANK && !stop?.(); i++) onName(i, await readName(api, b, i)); } finally { for (const m of write('setup', before, api.ctx.deviceId)) await api.send(m); } },
          writable: () => false, note: () => `Edit selects the ${own} on the unit. With its control channel off, the editor sets it to 16.`,
        },
      },
      {
        key: 'system', page: 'System', icon: '⚙', label: 'System', mainlib: false, autoLoad: true, ...object('system'), sections: [{ key: 'system', label: 'System' }, { key: 'comp', label: 'Compressor' }, ...(big ? [] : [{ key: 'buttons', label: 'Buttons' }])],
        layout: ['Tuning and level', 'MIDI', 'Pedals', 'Settings that stay', 'Outputs and USB audio', 'V-LINK', 'Compressor', 'Compressor: low band', 'Compressor: mid band', 'Compressor: high band', 'TONE buttons', 'LIVE SET buttons'].map((group) => ({ group })),
        sendAll: { label: `Send to the ${N}`, memory: false, build: (d, ctx) => write('system', d, ctx.deviceId) },
        note: U.systemNote,
      },
    ],
    _test: { UNIT: U, TONE_FROM, TONE_TO, MODEL, BUILT, GROUPS, TONE_AT, TONES, WHEELS, MFX, DELAY, REVERB, FX_NAMES, AMPS, RESONANCE, ID, KINDS, kindOf, typesOf, FIRST, SLOTS, tables, toneAt, tonePut, blockOf, nameIn, setFx, safe, defaults, write, recall, fromSyx, demo, expect, TR },
  };
}
