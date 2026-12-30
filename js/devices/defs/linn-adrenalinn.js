// Roger Linn AdrenaLinn (the first one): 100 user and 100 factory presets (filter with modulation, amp, delay, a sequence of 32 steps) and drumbeats, system settings.
// From the maker's MIDI document and manual (docs/devices/linn-adrenalinn.md). Not checked on a unit. It does not send the preset in use: the page reads the stored one.
import { makeAdrenalinn, value, list, signed, thenNames, sequence, upTo, clamp, balance, delayTime, delayOf, bankSlot, bankList } from './linn-adrenalinn-common.js';

const N = 'AdrenaLinn', ON = list(['Off', 'On']), isNum = Number.isFinite;
const FILTERS = ['Lowpass, 2 poles', 'Lowpass, 4 poles', 'Flanger', 'Flanger, inverted', 'Pitch', 'Volume', 'Off'], TIMEBASES = ['1/8 notes', '1/8 triplets', '1/16 notes', '1/16 half swing', '1/16 swing', 'As the drumbeat'];
const SOURCES = ['Sequencer', 'Envelope', 'LFO', 'Audio envelope', 'Hold peak', 'MIDI note', 'MIDI velocity', 'MIDI pitch bend', 'MIDI controller', 'MIDI pressure', 'Envelope x LFO', 'Envelope x hold peak', 'Envelope x MIDI note', 'Envelope x velocity', 'Envelope x pitch bend', 'Envelope x controller', 'Envelope x pressure', 'LFO x sequencer', 'LFO x audio envelope', 'LFO x controller', 'LFO x pressure', 'Sequencer + MIDI note'];
const PANS = ['Delay', 'Sequencer', 'Envelope', 'LFO', 'Audio envelope', 'Hold peak', 'MIDI note', 'MIDI velocity', 'MIDI controller', 'MIDI pitch bend', 'MIDI pressure'];
const RATES = ['8 bars', '4 bars', '2 bars', '1 bar', '1/2', '1/4', '1/8', '1/8 triplet', '1/16', '1/16 triplet', '1/32', '1/32 triplet'], TIMES = ['1/2', '1/4', '1/8', '1/8 triplet', '1/16', '1/16 triplet', '1/32', '1/32 triplet'];
export const AMPS = ['Off', 'Fender Bassman', 'Fender Deluxe Reverb', 'Old small Fender', 'Early Marshall', 'Classic Marshall', 'Modern Marshall', 'Vox AC-30 Top Boost', 'Matchless Chieftain', 'Boogie Dual Rectifier', 'Soldano', 'Fuzz box', 'Clean console preamp'];
/** 50 left - centre - 50 right, then names. */
const pan = (names) => ({ max: 100 + names.length, format: (v) => (v > 100 ? names[v - 101] : v === 50 ? 'Centre' : v < 50 ? `Left ${50 - v}` : `Right ${v - 50}`), parse: (t) => { const s = String(t).trim().toLowerCase(), i = names.findIndex((n) => n.toLowerCase() === s), n = clamp(Number(/\d+/.exec(s)?.[0] ?? 0), 0, 50); return i >= 0 ? 101 + i : /^c/.test(s) ? 50 : /^l/.test(s) ? 50 - n : /^r/.test(s) ? 50 + n : null; } });
/** Two ranges of 100 in one byte: a value and a switch. */
const low = (at) => ({ get: (d) => d[at] % 100, set: (d, v) => { d[at] = 100 * Math.floor(d[at] / 100) + v; } }), high = (at) => ({ get: (d) => (d[at] > 99 ? 1 : 0), set: (d, v) => { d[at] = 100 * v + (d[at] % 100); } });
/** The delay time in ms, by the document: 0 to 1 second in 100 values. */
const msOf = (v) => 10 * v + (v > 50 ? 10 : 0), filterOff = (d) => ({ hidden: d[2] === 6 });

export const presetParams = [
  value(0, 'volume', 'Volume', 'Preset'), value(1, 'pan', 'Pan', 'Preset', { ...pan(PANS), help: 'Left 50 to right 50, then what moves it. Delay: dry left, delay right' }),
  value(2, 'filter', 'Filter mode', 'Filter', { options: list(FILTERS), relayout: true }), value(4, 'frequency', 'Frequency', 'Filter', { dynamic: filterOff, help: 'Lowpass: the frequency. Flanger and pitch: the delay. Volume: the volume at first' }), value(7, 'resonance', 'Resonance', 'Filter', { dynamic: (d) => ({ hidden: d[2] > 3 }), help: 'Flanger: the feedback' }),
  value(5, 'source', 'Source', 'Movement', { options: list(SOURCES), help: 'What moves the filter. The controllers are 1, 11, 16, 70 and 74' }), value(6, 'amount', 'Amount', 'Movement', { ...signed, get: (d) => Math.min(198, d[6]), help: 'Below 0 the movement is upside down' }),
  value(8, 'attack', 'Attack', 'Movement', { help: '99 is about 5 seconds' }), value(9, 'decay', 'Decay', 'Movement', { ...low(9), help: '99 is about 5 seconds' }), value(9, 'decay_from', 'Decay starts', 'Movement', { options: list(['After the attack', 'At the end of the note']), ...high(9) }),
  value(10, 'wave', 'LFO wave', 'Movement', { options: list(['Sine', 'Triangle', 'Pulse', 'Sawtooth', 'Random']), help: 'Random also starts the envelope when the source has the LFO' }), value(11, 'rate', 'LFO rate', 'Movement', { ...thenNames(RATES), help: '0 is one cycle in 10 seconds, 99 is 10 Hz. Then times that follow the tempo, 8 bars to 1/32 triplet' }),
  value(3, 'timebase', 'Sequence timebase', 'Sequence settings', { options: list(TIMEBASES), help: '1/8 notes play every second step, 1/8 triplets leave out each fourth' }),
  value(19, 'amp', 'Amp', 'Amp', { options: list(AMPS) }), value(12, 'drive', 'Drive', 'Amp', low(12)), value(12, 'order', 'Order', 'Amp', { options: list(['Filter, then amp', 'Amp, then filter']), ...high(12), help: 'The delay comes after both' }), value(13, 'bass', 'Bass', 'Amp'), value(14, 'mid', 'Mid', 'Amp'), value(15, 'treble', 'Treble', 'Amp'),
  value(16, 'delay_volume', 'Delay volume', 'Delay', { help: '0 is no delay' }), value(17, 'delay_time', 'Delay time', 'Delay', { ...delayTime(TIMES, msOf), format: (v) => (v < 100 ? `About ${msOf(v)} ms` : TIMES[v - 100]), parse: (t) => delayTime(TIMES, msOf).parse(String(t).replace(/^about\s*/i, '')), help: '0 to 1 second, then times that follow the tempo' }), value(18, 'repeats', 'Repeats', 'Delay'),
  ...sequence(24),
];
const start = () => { const d = new Uint8Array(56); d.set([50, 50, 5, 5, 75, 2, 149, 0, 0, 40, 0, 106, 20, 50, 50, 50, 0, 102, 30, 0]); for (let i = 0; i < 32; i++) d[24 + i] = i % 4 ? 40 : 90; return d; };
const title = (d) => { const l = [d[2] < 6 ? `${FILTERS[d[2]]}, ${(SOURCES[d[5]] ?? '').replace(/^(?!LFO|MIDI)./, (c) => c.toLowerCase())}` : '', d[19] ? AMPS[d[19]] ?? '' : '', d[16] ? 'Delay' : ''].filter(Boolean); return l.length ? l.join(' + ') : 'Dry'; };

const systemParams = [
  bankList(0, 'preset', 'Preset', 'In use', 'preset', 'The preset that plays'), bankList(1, 'beat', 'Drumbeat', 'In use', 'beat', 'The drumbeat that plays'),
  value(2, 'tempo', 'Tempo', 'In use', { min: 30, max: 250, unit: 'BPM', help: 'A new drumbeat changes it while Use drumbeat tempo is on' }), value(3, 'volume', 'Volume', 'In use', { help: '40 is near the level of a guitar' }), value(7, 'balance', 'Balance', 'In use', balance), value(6, 'tempo_source', 'Use drumbeat tempo', 'In use', { options: ON }),
  value(4, 'bypass', 'Bypass foot switch', 'Audio', { max: 201, options: list(['Bypass', 'Restart the drumbeat', ...upTo(200).map((v) => `Preset ${bankSlot(v < 100, v % 100)}`)]), help: 'A preset: the switch goes between it and the one in use' }), value(5, 'output', 'Output and gate', 'Audio', { options: list(['Direct, gate on', 'Guitar amp, gate on', 'Direct, no gate', 'Guitar amp, no gate']), help: 'Guitar amp: a tone for playing through a guitar amp' }),
  value(8, 'channel', 'MIDI channel', 'MIDI', { options: [...upTo(16).map((i) => [i, String(i + 1)]), [16, 'All']] }), value(9, 'sync', 'Clock', 'MIDI', { options: list(['Off', 'In', 'Out', 'In and out']), help: 'MIDI clock, start and stop' }), value(10, 'trigger', 'Envelope trigger', 'MIDI', { options: list(['Audio', 'MIDI notes', 'Audio, no program changes', 'MIDI notes, no program changes']) }), value(11, 'dump', 'Dump', 'MIDI', { options: list(['Preset', 'Drumbeat', 'All']), help: 'What the Dump function of the unit sends' }),
];
const startSystem = () => { const d = new Uint8Array(12); d.set([100, 100, 120, 40, 0, 0, 1, 50, 16, 0, 0, 0]); return d; };

const SETS = ['Drum machine', 'Congas', 'Toms / tambourine', 'Small instruments', 'DJ sounds'];
const SOUNDS = { bass: ['Rock 1', 'Rock 2', 'Live 1', 'Live 2', 'Open', 'TR 808', 'TR 909', 'Sine wave', 'Linn 9000'], snare: ['Rim', 'Ambient', 'Tight', 'Ringy', 'Brush', 'TR 808', 'TR 909', 'Cross-stick', 'Linn 9000'], hihat: ['Tick', 'Loose 1', 'Loose 2', 'Loose 3', 'Ride', 'TR 808', 'TR 909', 'Shaker', 'Tambourine'], perc: SETS, perc3: SETS.map((t) => upTo(3).map((i) => `${t} ${i + 1}`)) };
const beatMore = [
  value(1, 'pan', 'Pan', 'Drumbeat', { ...pan(['Stereo 1', 'Stereo 2', 'Stereo 3', 'Stereo 4']), help: 'Left 50 to right 50, then four stereo placings of the drums' }),
  value(2, 'send_to', 'Send to', 'Drumbeat', { options: list(['Delay', 'Filter']), ...high(2), help: 'Filter: the drums go through the preset too' }), value(2, 'send', 'Send', 'Drumbeat', low(2)),
];

// ------------------------------------------------------------------ Head Library
/** Settings of our own for a sound of another device: filter mode, frequency, amount, resonance, wave, rate; pan. */
const OWN = { chorus: [2, 80, 119, 0, 1, 55, 50], flanger: [2, 50, 129, 50, 1, 35, 50], phaser: [3, 50, 129, 30, 1, 35, 50], tremolo: [5, 75, 149, 0, 0, 65, 50], vibrato: [4, 60, 109, 0, 0, 65, 50], pitch: [4, 60, 109, 0, 0, 65, 50], pan: [6, 50, 99, 0, 0, 65, 104] };
const kindOf = (d) => (d[2] < 2 ? (d[5] === 3 || d[5] === 4 ? 'AUTO FILTER' : 'FILTER') : ['FLANGER', 'FLANGER', d[5] === 2 ? 'VIBRATO' : 'PITCH', 'TREMOLO'][d[2] - 2]);
function effectsOf(d) {
  const o = {}; if (d[2] < 6) o.mod = { type: kindOf(d), level: 1, depth: Math.abs(Math.min(198, d[6]) - 99) / 99 }; else if (d[1] === 104) o.mod = { type: 'PAN', level: 1 };
  if (d[19]) o.drive = { type: d[19] === 11 ? 'FUZZ' : 'OVERDRIVE', level: (d[12] % 100) / 99 }; if (d[16]) o.delay = { level: d[16] / 99, feedback: d[18] / 99, ...(d[17] < 100 ? { ms: msOf(d[17]), time: msOf(d[17]) / 1000 } : {}) }; return o;
}
function setEffects(d, fx, r) {
  const u = (v, dflt) => clamp(99 * (isNum(v) ? v : dflt), 0, 99); d[2] = 6; d[1] = 50; d[16] = 0; d[19] = 0; let on = false;
  if (fx.mod) { const x = OWN[fx.mod.kind]; if (x) { [d[2], d[4], d[6], d[7], d[10], d[11], d[1]] = x; d[5] = 2; on = true; r.approximated.push(`Modulation as ${x[0] === 6 ? 'a moving pan' : FILTERS[x[0]]}`); } else r.dropped.push('This kind of modulation'); }
  if (fx.drive) { d[19] = 5; d[12] = u(fx.drive.level, 0.5); on = true; r.approximated.push(`Drive as ${AMPS[5]}`); }
  if (fx.delay) { const ms = fx.delay.ms ?? (isNum(fx.delay.time) ? fx.delay.time * 1000 : 300); d[16] = Math.max(1, u(fx.delay.level, 0.3)); d[17] = delayOf(ms, msOf); d[18] = u(fx.delay.feedback, 0.3); on = true; r.approximated.push(ms > 1000 ? 'Delay: at most 1 second' : 'Delay'); }
  if (fx.reverb) r.dropped.push('Reverb (this unit has none)'); if (!on) r.dropped.push('No effect in the source that this unit has');
}

export const MODEL = {
  name: N, product: 1, family: 'linn-adrenalinn', fromDocs: true, all: true, sizes: { preset: 56, beat: 44, system: 12 }, count: 100, user: 100, banks: [[0, 'User']], slotLabel: bankSlot, number: (n) => [n], numberIn: (b) => b[0], startSend: [50, 0], unused: [20, 21, 22, 23], sys: { preset: 0, beat: 1, tempo: 2, source: 6 },
  presetParams, startPreset: start(), presetTitle: title, pageNote: ` The ${N} does not send changes made on its panel: Get reads the stored one. After you choose another number on the unit, use Get on the System page first.`, sequenceNote: 'Two bars. A level is the frequency, delay or volume that the filter mode has. Heard while the source has the sequencer.',
  presetSections: [['filter', 'Filter'], ['sequence', 'Sequence'], ['amp', 'Amp and delay']].map(([key, label]) => ({ key, label })),
  presetLayout: [['Preset', 'filter'], ['Filter', 'filter'], ['Movement', 'filter'], ['Sequence settings', 'sequence'], ['Sequence', 'sequence'], ['Amp', 'amp'], ['Delay', 'amp']].map(([group, section]) => ({ group, section, ...(group === 'Sequence' ? { wide: true } : {}) })),
  presetAgain: () => false, systemParams, startSystem: startSystem(), systemLayout: ['In use', 'Audio', 'MIDI'].map((group) => ({ group })), systemAgain: () => false,
  sounds: SOUNDS, beatMore, beatTempoHelp: 'Used while Use drumbeat tempo is on (System page)', effectsOf, setEffects,
  demoPreset: (v) => { const d = start(); d[2] = v % 7; d[5] = (v * 5) % 22; d[4] = 30 + ((v * 11) % 60); d[7] = v % 3 ? 40 : 0; d[19] = v % 2 ? 1 + ((v * 5) % 12) : 0; d[16] = v % 3 === 0 ? 35 : 0; return d; },
  identity: { identity: false },
  coverage: `Edits presets with filter, modulation, amp, delay and sequence, drumbeats and system settings of the ${N}; load, store, dumps. From the maker's documents, not checked on a unit.`,
  startNote: 'The unit plays the drumbeat shown here as it is stored. Start and the tempo here count while Clock is In or In and out (System page).',
  unitSetup: [{ name: 'Clock', value: 'In or In and out', where: 'MIDI row', need: 'Start and the tempo of the editor on the Pattern page.', more: 'You can also set it on the System page.' }],
  midiNotes: ['Program changes 0-99 choose user presets, unless Envelope trigger is one without program changes.', 'Song select 0-99 chooses a user drumbeat.', 'Notes, velocity, pitch bend, pressure and controllers 1, 11, 16, 70 and 74 move the filter when they are the source.'],
};
const made = makeAdrenalinn(MODEL), def = made.def;
Object.defineProperty(def, '_test', { value: made });
export default def;
