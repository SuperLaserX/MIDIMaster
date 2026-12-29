// Line 6 DT25 and DT50 amplifiers (flash memory 2.0 and later) from their three MIDI documents only; no program of Line 6 was read or run.
// The amp takes controllers on channel 1 and answers nothing. It keeps every change for the channel and the voicing that plays.
// See docs/devices/line6-dt.md.

import { openTable, fx, sw, simulateAll } from './cc-unknown.js';
import { ampTranslator } from './cc-amp-translate.js';
import { names, steps } from './cc-live.js';

export const AMPS = names('None', 'Blackface Double Normal', 'Blackface Double Vib', 'Hiway 100', 'Super O', 'Gibtone 185', 'Tweed B-Man Normal', 'Tweed B-Man Bright', 'Blackface \'Lux Normal', 'Blackface \'Lux Vib', 'Divide 9/15', 'Phd Motorway', 'Class A-15', 'Class A-30', 'Brit J-45 Normal', 'Brit J-45 Bright', 'Brit Plexi 100 Normal', 'Brit Plexi 100 Bright', 'Brit P-75 Normal', 'Brit P-75 Bright', 'Brit J-800', 'Bomber Uber', 'Treadplate', 'Angel F-Ball', 'Line 6 Elektrik', 'Flip Top', 'Solo 100 Clean', 'Solo 100 Crunch', 'Solo 100 Overdrive', 'Line 6 Doom', 'Line 6 Epic');
export const CABS = names('None', '2x12 Blackface Double', '4x12 Hiway', '1x(6x9) Super O', '1x12 Gibtone F-Coil', '4x10 Tweed B-Man', '1x12 Blackface \'Lux', '1x12 Brit 12-H', '2x12 PhD Ported', '1x12 Blue Bell', '2x12 Silver Bell', '4x12 Greenback 25', '4x12 Blackback 30', '4x12 Brit T-75', '4x12 Uber', '4x12 Tread V-30', '4x12 XXL V-30', '1x15 Flip Top (Bass)');
export const REVERBS = names('None', 'Spring', '\'63 Spring', 'Plate', 'Room', 'Chamber', 'Hall', 'Cave', 'Ducking', 'Octo', 'Tile', 'Echo', 'Particle Verb');
export const MICS = names('None', '57 Dynamic', '57 Dynamic, Off Axis', '409 Dynamic', '421 Dynamic', '4038 Ribbon', '121 Ribbon', '67 Condenser', '87 Condenser');
const VOICINGS = ['A', 'B'].flatMap((c) => ['I', 'II', 'III', 'IV'].map((v) => `Channel ${c}, voicing ${v}`));
/** The controllers of the two channels: [key, channel A, channel B]. */
const AT = { amp: [11, 91], defaults: [12, 89], cab: [71, 110], cls: [73, 115], tube: [75, 116], nfl: [77, 114], boost: [74, 117], volt: [78, 86], cap: [79, 87], drive: [13, 92], bass: [14, 93], mid: [15, 94], treble: [16, 95], presence: [21, 102], volume: [17, 103], revOn: [36, 105], revType: [37, 107], decay: [52, 56], pre: [53, 57], tone: [54, 58], mix: [55, 59] };
const two = (a, b) => ({ ...steps([0, a], [64, b]) });

export function channelRows(side, big) {
  const cc = (k) => AT[k][side], P = 'Preamp', W = 'Power amp', R = 'Reverb';
  return [
    fx('amp', 'all', P, 'Amp', cc('amp'), { options: AMPS, def: 1 }), fx('cab', 'all', P, 'Cabinet', cc('cab'), { options: CABS, def: 1 }),
    fx('drive', 'all', P, 'Drive', cc('drive'), { def: 50 }), fx('bass', 'all', P, 'Bass', cc('bass'), { def: 64 }), fx('mid', 'all', P, 'Mid', cc('mid'), { def: 64 }), fx('treble', 'all', P, 'Treble', cc('treble'), { def: 64 }), fx('presence', 'all', P, 'Presence', cc('presence'), { def: 64 }), fx('volume', 'all', P, 'Volume', cc('volume'), { def: 64, generator: false }),
    fx('cls', 'all', W, 'Class', cc('cls'), { ...two('Class A', 'Class A/B'), def: 64 }), fx('tube', 'all', W, 'Tubes', cc('tube'), { ...two('Triode', 'Pentode'), def: 64 }),
    fx('nfl', 'all', W, 'Topology', cc('nfl'), { options: names('I: tight', 'II: loose', 'III: no feedback', 'IV: resonant'), def: 0, help: 'The negative feedback loop of the power amp' }),
    ...(big ? [sw('boost', 'all', W, '12AX7 boost', cc('boost'), { def: 0, help: 'Works only while Low volume mode is off' }), fx('volt', 'all', W, 'Phase inverter B+', cc('volt'), { ...two('Low', 'High'), def: 64 }), fx('cap', 'all', W, 'Feedback capacitor', cc('cap'), { ...two('X (tight)', 'Y (smooth)'), def: 0 })] : []),
    sw('revOn', 'all', R, 'Reverb on', cc('revOn'), { def: 0 }), fx('revType', 'all', R, 'Type', cc('revType'), { options: REVERBS, def: 1 }), fx('decay', 'all', R, 'Decay', cc('decay'), { def: 64 }), fx('pre', 'all', R, 'Pre-delay', cc('pre'), { def: 0 }), fx('tone', 'all', R, 'Tone', cc('tone'), { def: 64 }), fx('mix', 'all', R, 'Mix', cc('mix'), { def: 40, help: 'The REVERB knob of the channel' }),
  ];
}
export const GLOBAL = [
  fx('voicing', 'all', 'What plays', 'Voicing', 122, { options: VOICINGS.map((t, i) => [i, t]), def: null, help: 'Selects the channel and the voicing that plays' }), fx('channel', 'all', 'What plays', 'Channel', 19, { ...two('Channel A', 'Channel B'), def: null }),
  fx('low', 'all', 'Output', 'Volume mode', 85, { ...two('Normal', 'Low volume'), def: null }), fx('mic', 'all', 'Output', 'Microphone on the XLR output', 82, { options: MICS, def: null }),
];
const WORDS = [[2, /63/], [3, /plate/i], [1, /spring/i], [4, /room|studio|ambien/i], [5, /chamber/i], [6, /hall/i], [7, /cave|cath|large/i], [11, /echo|delay/i], [6, /./]];
const MAP = { drive: 'drive', level: 'volume', amp: { key: 'amp' }, tone: { bass: 'bass', treble: 'treble' }, effects: { reverb: { on: 'revOn', level: 'mix', decay: 'decay', type: { key: 'revType', words: WORDS } } } };
const KEEPS = 'The amp has no store button: it keeps each change at once for the channel and the voicing that plays. Write down what you want to have back.';

export function dtAmp({ id, label, big }) {
  const one = { channel: () => 0, programs: false }, A = openTable(channelRows(0, big), one), B = openTable(channelRows(1, big), one), G = openTable(GLOBAL, one);
  const defaults = (t, side) => ({ label: 'Amp with its own settings...', title: 'Selects an amp and lets the unit set the cabinet, the power amp and the rest for it', run: async (api) => {
    const f = await api.form('Amp with its own settings', [{ key: 'n', label: 'Amp', type: 'select', value: '1', options: AMPS.map(([v, l]) => ({ value: String(v), label: l })) }], 'Set', 'This replaces the settings of the voicing that plays. The page cannot read them, so they show "?".');
    if (!f) return; const n = Math.max(0, Math.min(30, Number(f.n) || 0)); api.send([0xb0, AT.defaults[side], n]); api.setData(t.set(t.init(), 'amp', n)); } });
  const channel = (t, side) => { const c = 'AB'[side]; return t.page({ key: c.toLowerCase(), page: `Channel ${c}`, icon: '◆', label: `Channel ${c}`, unit: label, follows: false, note: `The page sets the voicing of channel ${c} that plays: choose it on the page Amp. ${KEEPS}`,
    send: { memory: undefined, question: () => `The ${label} keeps these settings for channel ${c} in the voicing that plays. The old ones cannot be read, so they are lost. Go on?` }, actions: [defaults(t, side)], ...ampTranslator({ id, label, table: t, map: MAP }) }); };
  return {
    coverage: `Every controller of the ${label}: both channels with amp, cabinet, tone, power amp and reverb, and what the whole amp shares. Built from the maker's three MIDI documents, which print all names and ranges; no program of Line 6 was read. The amp answers nothing: a setting is unknown ("?") until it is set here. Not checked on hardware.`,
    fromDocs: true, deviceId: false, identity: false,
    unitSetup: [{ name: 'Flash memory', value: 'version 2.0 or later', need: 'all controllers.', required: true, more: 'The amp takes MIDI on channel 1 only. There is nothing else to set.' }],
    recognise: () => false, isOwn: () => false, requests: [], simulate: () => simulateAll({ a: A, b: B, amp: G }),
    objects: [channel(A, 0), channel(B, 1), G.page({ key: 'global', page: 'Amp', icon: '▤', label: 'Amp', unit: label, follows: false, plainAction: false, generator: false, mainlib: false, note: 'These settings are for the whole amp. It keeps them at once.' })],
    midiNotes: ['The amp takes controllers on MIDI channel 1 and sends nothing back.', 'Only the panel of the amp can bring the factory settings back: see its MIDI guide.'],
    _test: { A, B, G, AT },
  };
}
