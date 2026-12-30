// Roger Linn AdrenaLinn II: 100 user and 100 factory presets (modulation effect, amp, delay, a sequence of 32 steps) and drumbeats, system settings.
// From the maker's MIDI document for OS 2.1 and the manual (docs/devices/linn-adrenalinn.md). Not checked on a unit.
import { makeAdrenalinn, value, list, signed, thenNames, sequence, upTo, clamp, inText, digit, balance, delayTime, delayMs, delayOf, RATES, TIMES, TWO_BANKS, bankSlot, bankList } from './linn-adrenalinn-common.js';

const N = 'AdrenaLinn II', ON = list(['Off', 'On']), WIDE = list(['Off', 'Mono', 'Stereo']), isNum = Number.isFinite, SEQ = (t) => [...upTo(20).map((i) => `${t} ${i + 1}`), 'User sequence'];
export const EFFECTS = [
  ['Tremolo / pan', ['Classic', 'Pulse', 'Sawtooth', 'Random']],
  ['Filter tremolo', ['Lowpass 1/8', 'Wah 1/8', 'Slow lowpass sweep', 'Slow wah sweep', 'Lowpass down, 1/8', 'Wah up, 1/8', 'High / low switch']],
  ['Flanger / chorus', ['Flanger, 4 bars', 'Flanger, 1 bar', 'Flanger, short', 'Chorus', 'Deep chorus', 'Swept notch', 'Phaser']],
  ['Rotary speaker', ['Slow, 1/4', 'Fast, 1/16']],
  ['Vibrato', ['Slow, 1/4', 'Fast, 1/8', 'Pitch bend by note']],
  ['Random filter', ['Wah 1/8', 'Lowpass 1/16', 'Swept down 1/8', 'Soft sweep 1/8']],
  ['Random flanger', ['1/8', '1/16', 'Longer notes']],
  ['Tremolo sequence', SEQ('Tremolo')], ['Filter sequence', SEQ('Filter')], ['Arpeggiator', SEQ('Arpeggio')],
  ['Auto filter', ['Lowpass', 'Wah', 'Wah, down', 'Lowpass, soft', 'Slow lowpass, resonant', 'Slow lowpass, soft', 'Slow wah', 'Sharp lowpass, resonant', 'Sharp wah', 'Peak hold lowpass', 'Peak hold wah', 'Peak hold wah, inverted']],
  ['Talk box', ['Classic', 'Down', 'Slow rise', 'Sharp attack', 'Flanger by note', 'Touch flanger', 'Rising minor thirds']],
  ['Volume envelope', ['Slow rise', 'Sharp attack, slow fall']],
  ['MIDI control', ['Filter, slow attack by note', 'Filter, fast attack by note', 'Filter by velocity', 'Filter by note number', 'Filter by pitch bend', 'Filter by controller', 'Filter by pressure', 'Flanger, slow attack by note', 'Flanger, fast attack by note', 'Flanger by velocity', 'Flanger by note number', 'Flanger by pitch bend', 'Flanger by controller', 'Flanger by pressure']],
];
const SOURCES = ['Sequencer', 'Envelope', 'LFO', 'Audio envelope', 'Hold peak', 'MIDI note', 'MIDI velocity', 'MIDI pitch bend', 'MIDI controller', 'MIDI pressure', 'Envelope x LFO', 'Envelope x hold peak', 'Envelope x velocity', 'LFO x sequencer', 'LFO x controller', 'LFO x pressure', 'Sequencer + MIDI note'], WITH_LFO = [2, 10, 13, 14, 15];
const WAVES = ['Sine', 'Triangle', 'Pulse', 'Sawtooth', 'Random'], FILTERS = ['Lowpass, 2 poles', 'Lowpass, 4 poles', 'Bandpass', 'Notch', 'Highpass', 'Flanger', 'Flanger, inverted', 'Vibrato', 'Volume'];
export const AMPS = ['Fender Bassman', 'Fender Black Deluxe Reverb', 'Early Fender Tweed Deluxe', 'Fender Twin Reverb', 'Marshall JTM-45', 'Marshall JTM-50', 'Marshall JTM 800', 'Hiwatt DR103', 'Vox AC-30 Top Boost', 'Vox AC-15', 'Budda Twinmaster', 'Matchless Chieftain', 'Roland Jazz Chorus JC-120', 'Boogie Mark IV', 'Boogie Dual Rectifier Solo Head', 'Soldano SLO-100', 'RLD Thin', 'RLD Blues', 'RLD Deep', 'RLD Bright', 'RLD Rectified', 'Fuzz', 'Octave fuzz', 'Clean console preamp'];
const isRate = (d) => d[0] < 7, ad = (hi) => ({ ...digit(4, hi), dynamic: (d) => ({ hidden: isRate(d) }) });
/** The filters that an effect can have (the document: only these). */
const KIND = [[9], [1, 2, 3, 4, 5], null, null, [8], [1, 2, 3, 4, 5], [6, 7], [9], [1, 2, 3, 4, 5], [6, 7], [1, 2, 3, 4, 5], null, [9], null];
const filtersOf = (d) => list(FILTERS, 1).filter(([v]) => !KIND[d[0]] || KIND[d[0]].includes(v) || v === d[22]);

export const presetParams = [
  value(0, 'effect', 'Effect', 'Effect', { options: list(EFFECTS.map((e) => e[0])), relayout: true, set: (d, v) => { if (v !== d[0]) { d[0] = v; d[1] = 0; } }, get: (d) => d[0], help: 'The unit loads its own settings for the effect' }),
  value(1, 'variation', 'Variation', 'Effect', { max: 20, control: 'list', relayout: true, options: list(upTo(21).map((i) => String(i + 1))), dynamic: (d) => ({ options: list(EFFECTS[d[0]]?.[1] ?? ['1']), max: (EFFECTS[d[0]]?.[1].length ?? 1) - 1 }), help: 'The unit loads its own settings for the variation' }),
  value(3, 'fx_on', 'Effect on', 'Effect', { options: WIDE, help: 'Tremolo in stereo is an auto pan' }), value(2, 'mix', 'Mix', 'Effect', { help: '0 is the dry signal, 99 the effect' }),
  value(4, 'speed', 'Speed', 'Effect', { ...thenNames(RATES), dynamic: (d) => ({ hidden: !isRate(d) }), help: '0 is one cycle in 30 seconds, 99 is 10 Hz. Then times that follow the tempo, 8 bars to 1/32 triplet' }),
  value(4, 'attack', 'Attack', 'Effect', ad(true)), value(4, 'decay', 'Decay', 'Effect', ad(false)),
  value(5, 'depth', 'Depth', 'Effect', { ...signed, help: 'Below 0 the movement is upside down' }), value(6, 'frequency', 'Frequency', 'Effect', { help: 'Filter frequency. Flangers: a shorter delay. Arpeggiator: the key, in semitones' }), value(7, 'resonance', 'Resonance', 'Effect'),
  value(20, 'source', 'Source', 'Movement', { options: list(SOURCES), relayout: true, help: 'What moves the effect. The controllers are 1, 11, 16, 70 and 74' }), value(21, 'wave', 'LFO wave', 'Movement', { options: list(WAVES), dynamic: (d) => ({ hidden: !WITH_LFO.includes(d[20]) }) }),
  value(22, 'filter', 'Filter type', 'Movement', { min: 1, options: list(FILTERS, 1), dynamic: (d) => ({ options: filtersOf(d) }), help: 'Each effect has its own choice of filters' }), value(23, 'fx_volume', 'Effect volume', 'Movement', { help: 'To match the level with the effect off' }),
  value(8, 'amp', 'Amp', 'Amp', { options: list(AMPS) }), value(11, 'amp_on', 'Amp model', 'Amp', { options: ON }), value(9, 'order', 'Order', 'Amp', { options: list(['Effect, then amp', 'Amp, then effect']), help: 'The delay comes after both' }), value(12, 'drive', 'Drive', 'Amp'), value(13, 'bass', 'Bass', 'Amp'), value(14, 'mid', 'Mid', 'Amp'), value(15, 'treble', 'Treble', 'Amp'), value(10, 'amp_volume', 'Amp volume', 'Amp', { help: '40 to 60 is near the level without the amp' }),
  value(19, 'delay_on', 'Delay', 'Delay', { options: WIDE, help: 'Stereo: dry left, delay right' }), value(16, 'delay_volume', 'Delay volume', 'Delay'), value(17, 'delay_time', 'Delay time', 'Delay', { ...delayTime(TIMES), help: '0 to 2.8 seconds, then times that follow the tempo' }), value(18, 'repeats', 'Repeats', 'Delay'),
  ...sequence(32), bankList(24, 'drumbeat', 'Drumbeat', 'Drumbeat', 'beat', 'Chosen with the preset while Preset sets drumbeat is on (System page)'),
];
const start = () => { const d = new Uint8Array(64); d.set([0, 0, 99, 1, 110, 169, 50, 0, 0, 0, 50, 0, 20, 50, 50, 50, 30, 112, 30, 0, 2, 0, 9, 50, 100]); for (let i = 0; i < 32; i++) d[32 + i] = i % 4 ? 40 : 90; return d; };
const title = (d) => { const e = EFFECTS[d[0]], l = [d[3] && e ? (d[0] >= 7 && d[0] <= 9 ? (d[1] === 20 ? `${e[0]}, user` : `${e[0]} ${d[1] + 1}`) : `${e[0]}, ${inText(e[1][d[1]])}`) : '', d[11] ? AMPS[d[8]] ?? '' : '', d[19] && d[16] ? 'Delay' : ''].filter(Boolean); return l.length ? l.join(' + ') : 'Dry'; };

const systemParams = [
  bankList(0, 'preset', 'Preset', 'In use', 'preset', 'The preset that plays'), bankList(1, 'beat', 'Drumbeat', 'In use', 'beat', 'The drumbeat that plays'),
  value(2, 'tempo', 'Tempo', 'In use', { min: 30, max: 250, unit: 'BPM', help: 'A new drumbeat changes it while Use drumbeat tempo is on' }), value(3, 'volume', 'Volume', 'In use'), value(7, 'balance', 'Balance', 'In use', balance),
  value(5, 'sets_beat', 'Preset sets drumbeat', 'In use', { options: ON }), value(8, 'tempo_source', 'Use drumbeat tempo', 'In use', { options: ON }),
  value(4, 'bypass', 'Bypass mode', 'Audio', { options: list(['Bypass', 'Effect only', 'Amp only', 'Delay only', 'Effect and amp', 'Effect and delay', 'Amp and delay', 'LST', 'Off']), help: 'What you hear while the Bypass foot switch is on. LST and Off are in the MIDI document only' }),
  value(6, 'gate', 'Noise gate', 'Audio', { max: 9, format: (v) => (v ? String(v) : 'Off'), parse: (t) => { const n = Number(/\d+/.exec(t)?.[0] ?? 0); return clamp(n, 0, 9); }, help: '9 closes soonest' }), value(9, 'output', 'Output', 'Audio', { options: list(['Direct', 'Guitar amp']), help: 'Guitar amp: a tone for playing through a guitar amp' }),
  value(10, 'channel', 'MIDI channel', 'MIDI', { options: [[0, 'All'], ...upTo(16).map((i) => [i + 1, String(i + 1)])] }), value(11, 'sync', 'Clock in', 'MIDI', { options: ON, help: 'Follow MIDI clock. The unit always sends its own' }), value(12, 'program_change', 'Program change', 'MIDI', { options: ON }), value(13, 'dump', 'Dump', 'MIDI', { options: list(['Preset', 'Drumbeat', 'All']), help: 'What the Dump function of the unit sends' }),
];
const startSystem = () => { const d = new Uint8Array(14); d.set([100, 100, 120, 50, 0, 1, 2, 50, 1, 0, 0, 0, 1, 0]); return d; };

// ------------------------------------------------------------------ drumbeats: the documents number the sounds and give no names
const nine = (t) => upTo(9).map((i) => `${t} ${i + 1}`), SOUNDS = { bass: nine('Bass'), snare: nine('Snare'), hihat: nine('Hi-hat'), perc: upTo(5).map((i) => `Set ${i + 1}`), perc3: upTo(5).map((i) => upTo(3).map((k) => `Set ${i + 1}, sound ${k + 1}`)) };
const beatMore = [
  value(1, 'send_to', 'Send to', 'Drumbeat', { options: list(['Delay', 'Guitar input']), get: (d) => (d[1] > 99 ? 1 : 0), set: (d, v) => { d[1] = 100 * v + (d[1] % 100); }, help: 'Guitar input: the drums go through the preset too' }), value(1, 'send', 'Send', 'Drumbeat', { get: (d) => d[1] % 100, set: (d, v) => { d[1] = 100 * (d[1] > 99 ? 1 : 0) + v; } }),
];

// ------------------------------------------------------------------ Head Library
const TYPES = ['TREMOLO', 'FILTER', 'FLANGER', 'ROTARY', 'VIBRATO', 'FILTER', 'FLANGER', 'TREMOLO', 'FILTER', 'ARPEGGIATOR', 'AUTO FILTER', 'TALK BOX', 'VOLUME ENVELOPE', 'FILTER'];
/** Settings of our own for a sound of another device: effect, variation, mix (null: the whole effect), stereo, speed, depth, frequency, resonance, LFO wave, filter type. */
const OWN = { chorus: [2, 3, 50, 1, 55, 129, 80, 0, 1, 6], flanger: [2, 0, 60, 1, 35, 149, 50, 60, 1, 6], phaser: [2, 6, 70, 1, 35, 149, 50, 20, 1, 4], tremolo: [0, 0, null, 1, 65, 169, 50, 0, 0, 9], pan: [0, 0, null, 2, 65, 169, 50, 0, 0, 9], rotary: [3, 1, 70, 2, 65, 139, 60, 20, 0, 6], vibrato: [4, 1, null, 1, 65, 119, 60, 0, 0, 8], pitch: [4, 1, null, 1, 65, 119, 60, 0, 0, 8] };
function effectsOf(d) {
  const o = {}; if (d[3]) o.mod = { type: d[0] === 0 && d[3] === 2 ? 'PAN' : d[0] === 2 && [3, 4].includes(d[1]) ? 'CHORUS' : d[0] === 2 && d[1] > 4 ? 'PHASER' : TYPES[d[0]] ?? 'EFFECT', level: clamp(d[2], 0, 99) / 99, depth: Math.abs(clamp(d[5], 0, 198) - 99) / 99 };
  if (d[11]) o.drive = { type: 'OVERDRIVE', level: d[12] / 99 }; if (d[19]) o.delay = { level: d[16] / 99, feedback: d[18] / 99, ...(d[17] < 100 ? { ms: delayMs(d[17]), time: delayMs(d[17]) / 2800 } : {}) }; return o;
}
function setEffects(d, fx, r) {
  const u = (v, dflt) => clamp(99 * (isNum(v) ? v : dflt), 0, 99); d[3] = d[11] = d[19] = 0;
  if (fx.mod) { const x = OWN[fx.mod.kind]; if (x) { d.set([x[0], x[1], x[2] === null ? 99 : clamp(x[2] * 2 * (fx.mod.level ?? 0.5), 0, 99), x[3], x[4], x[5], x[6], x[7]]); d.set([2, x[8], x[9], 50], 20); r.approximated.push(`Modulation as ${EFFECTS[x[0]][0]}`); } else r.dropped.push('This kind of modulation'); }
  if (fx.drive) { d[8] = 6; d[11] = 1; d[12] = u(fx.drive.level, 0.5); d[10] = 50; r.approximated.push(`Drive as ${AMPS[6]}`); }
  if (fx.delay) { d[19] = 1; d[16] = u(fx.delay.level, 0.3); d[17] = delayOf(fx.delay.ms ?? (isNum(fx.delay.time) ? fx.delay.time * 2800 : 300)); d[18] = u(fx.delay.feedback, 0.3); r.approximated.push('Delay'); }
  if (fx.reverb) r.dropped.push('Reverb (this unit has none)'); if (!d[3] && !d[11] && !d[19]) r.dropped.push('No effect in the source that this unit has');
}

export const MODEL = {
  name: N, product: 2, family: 'linn-adrenalinn-ii', fromDocs: true, edit: true, sizes: { preset: 64, beat: 44, system: 14 }, count: 100, user: 100, banks: TWO_BANKS, slotLabel: bankSlot, number: (n) => [n], numberIn: (b) => b[0], startSend: [0, 0], linkAt: 24, sys: { preset: 0, beat: 1, tempo: 2, setsBeat: 5, source: 8 },
  presetParams, startPreset: start(), presetTitle: title, sequenceNote: 'Two bars. A level is the volume (tremolo sequence), the filter frequency (filter sequence) or the pitch in semitones (arpeggiator). Heard with the variation User sequence of these effects.',
  presetSections: [['fx', 'Effect'], ['sequence', 'Sequence'], ['amp', 'Amp'], ['delay', 'Delay and drumbeat']].map(([key, label]) => ({ key, label })),
  presetLayout: [['Effect', 'fx'], ['Movement', 'fx'], ['Sequence', 'sequence'], ['Amp', 'amp'], ['Delay', 'delay'], ['Drumbeat', 'delay']].map(([group, section]) => ({ group, section, ...(group === 'Sequence' ? { wide: true } : {}) })),
  presetAgain: (q, d) => [0, 1, 24].includes(q.at) || (q.at < 24 && !(d[3] && d[11] && d[19])) || (q.step !== undefined && !(d[1] === 20 && d[0] >= 7 && d[0] <= 9)), // (what the III changes with these)
  systemParams, startSystem: startSystem(), systemLayout: ['In use', 'Audio', 'MIDI'].map((group) => ({ group })), systemAgain: (q) => [0, 1, 5, 8].includes(q.at),
  sounds: SOUNDS, beatMore, beatTempoHelp: 'Used while Use drumbeat tempo is on (System page)', effectsOf, setEffects, askNote: ' It needs OS 2.1 or later for this.',
  demoPreset: (v) => { const d = start(); d[0] = v % 14; d[1] = 0; d[3] = v % 4 === 3 ? 0 : 1 + (v % 2); d[4] = d[0] < 7 ? 110 : 35; d[11] = v % 3 ? 1 : 0; d[8] = (v * 7) % 24; d[19] = v % 5 === 0 ? 1 : 0; d[22] = (KIND[d[0]] ?? [6])[0]; d[24] = v; return d; },
  identity: { identity: (r) => r[5] === 0 && r[6] === 1 && r[7] === 0x37 && r[8] === 0x21 && r[10] === 2 },
  coverage: `Edits presets with effect, amp, delay and own sequence, drumbeats and system settings of the ${N} (OS 2.1); load, store, dumps. From the maker's documents, not checked on a unit.`,
  startNote: 'The unit plays the drumbeat shown here as it is stored. Start and the tempo here count while Clock in is on (System page).',
  unitSetup: [{ name: 'OS', value: '2.1 or later', where: 'Send the maker\'s update to the unit', need: 'reading the preset, the drumbeat and the settings in use.' }, { name: 'Clock in', value: 'On', where: 'MIDI row', need: 'Start and the tempo of the editor on the Pattern page.', more: 'You can also set it on the System page.' }],
  midiNotes: ['Program changes 0-99 choose presets while Program change is on. Controller 0 chooses the bank first: 0 factory, 1 user.', 'Song select 0-99 chooses a user drumbeat.', 'Notes, velocity, pitch bend, pressure and controllers 1, 11, 16, 70 and 74 move the effect MIDI control. Notes also shift the arpeggiator: 60 is the key of the preset.'],
};
const made = makeAdrenalinn(MODEL), def = made.def;
Object.defineProperty(def, '_test', { value: made });
export default def;
