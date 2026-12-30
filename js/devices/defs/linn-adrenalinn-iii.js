// Roger Linn AdrenaLinn III: 200 presets (modulation effect, amp, compressor, delay, reverb, a sequence of 32 steps), 200 drumbeats, system settings.
// From the maker's MIDI document, checked by running its own OS 3.0.3 (tools/linn/adrenalinn, docs/devices/linn-adrenalinn.md).
import { programChoices } from '../generic/program-list.js';
import { makeAdrenalinn, value, list, inTens, signed, thenNames, sequence, upTo, clamp, inText, nibbles, digit, balance, delayTime, delayMs, delayOf, RATES, TIMES } from './linn-adrenalinn-common.js';

const N = 'AdrenaLinn III', ON = list(['Off', 'On']), isNum = Number.isFinite, NUMBERS = upTo(200);
const place = (object) => ({ object, values: NUMBERS, label: String, slot: (v) => [0, v] });
const program = (at, key, label, group, object, help) => value(at, key, label, group, { max: 199, options: programChoices(null, place(object)), control: 'list', dynamic: (_d, ctx) => ({ options: programChoices(ctx, place(object)) }), help });

// ------------------------------------------------------------------ modulation effects
const SEQ = (t) => [...upTo(20).map((i) => `${t} ${i + 1}`), 'User sequence'];
export const EFFECTS = [
  ['Tremolo', ['Classic', 'Pulse', 'Sawtooth', 'Random 1/8', 'Random 1/8 triplets', 'Random 1/16']],
  ['Filter tremolo', ['Lowpass 1/8', 'Wah 1/8', 'Lowpass sweep, 4 bars', 'Wah sweep, 2 bars', 'Lowpass down, 1/8', 'Wah up, 1/4', 'High / low switch']],
  ['Flanger / chorus', ['Flanger, 4 bars', 'Flanger, 1 bar', 'Flanger, short', 'Chorus', 'Deep chorus', 'Swept notch', 'Swept notch, subtle']],
  ['Rotary speaker', ['Slow', 'Fast']],
  ['Vibrato', ['Slow, 1/4', 'Medium, 1/8', 'Pitch bend by note']],
  ['Random filter', ['1/8', '1/8 triplets', '1/16', 'Swept 1/8', 'Swept 1/8 triplets', 'Swept 1/16']],
  ['Random flanger', ['1/8', '1/16', '1/4']],
  ['Tremolo sequence', SEQ('Tremolo')], ['Filter sequence', SEQ('Filter')], ['Arpeggiator', SEQ('Arpeggio')],
  ['Auto filter', ['Lowpass', 'Wah', 'Wah, down', 'Lowpass, soft', 'Slow lowpass, resonant', 'Slow lowpass, soft', 'Slow wah', 'Sharp lowpass, resonant', 'Sharp wah', 'Peak hold lowpass', 'Peak hold wah', 'Peak hold wah, inverted']],
  ['Talk box', ['Classic', 'Down', 'Slow rise', 'Sharp attack', 'Flanger by note', 'Peak hold flanger', 'Rising minor thirds']],
  ['Volume envelope', ['Slow rise', 'Sharp attack, slow fall']],
  ['Auto pan', ['Soft 1/8', 'Hard switch 1/8', 'Random 1/8', 'Random 1/16', '1 bar, right to left', 'Trading fours']],
  ['Wah pedal', ['Classic wah', 'Soft wah', 'Intense wah', 'Talk box', 'Note resonator']],
  ['Fixed filter', ['Lowpass, bass', 'Bandpass, low mid', 'Bandpass, mid', 'Bandpass, high mid', 'Bandpass, treble', 'Highpass, high treble']],
  ['Fixed flanger', ['Low E string', 'A string', 'G string', 'High D', 'Inverted, high E']],
  ['Sci-fi', ['Transporter', 'Eternal rise', 'Eternal fall', 'Bends up to the note', 'Dissonant']],
];
/** What an effect does not use (the unit shows ---), read from its own display. Speed goes by effect and variation. */
const NO = { mix: [0, 4, 7, 12, 13], depth: [9, 13, 14, 15, 16], tone: [0, 7, 12, 13], stereo: [0, 15, 16] }, NO_SPEED = { 4: [2], 10: [0, 1, 2, 3, 9, 10, 11], 11: [0, 1, 4, 5], 14: true, 15: true, 16: true, 17: [3] };
const no = (k) => (d) => ({ hidden: NO[k].includes(d[0]) }), noSpeed = (d) => { const x = NO_SPEED[d[0]]; return x === true || !!x?.includes(d[1]); }, isRate = (d) => [3, 8].includes(d[8] & 15);
const SOURCES = ['None', 'Sequencer', 'Envelope', 'LFO', 'Audio envelope', 'Hold peak', 'Envelope x LFO', 'Envelope x hold peak', 'LFO x sequencer', 'MIDI note', 'Sequencer + MIDI note'];
const WAVES = ['Triangle', 'Sine', 'Sawtooth', 'Pulse', 'Random'], FILTERS = ['None', 'Lowpass, 2 poles', 'Lowpass, 4 poles', 'Bandpass', 'Notch', 'Highpass', 'Flanger', 'Flanger, inverted', 'Vibrato', 'Volume'];
export const AMPS = ['Fender Bassman', 'Fender Black Deluxe Reverb', 'Fender Twin Reverb', 'Fender Tweed Deluxe', 'Fender Champ', 'Marshall JTM-45', 'Marshall Plexi Super Lead 100', 'Marshall JCM800', 'Marshall JCM2000', 'Vox AC30', 'Vox AC15', 'Roland Jazz Chorus', 'Hiwatt DR103', 'Mesa Boogie Mark II', 'Mesa Boogie Dual Rectifier', 'Soldano SLO-100', 'Bogner Uberschall', 'Diezel VH4', 'ENGL Powerball', 'Peavey 5150 MkII', 'Bogner Ecstasy', 'Budda Twinmaster', 'Matchless Chieftain',
  'RLD Intense', 'RLD Mid', 'RLD Sizzle', 'RLD Plexi', 'RLD Scoop', 'RLD Crisp', 'RLD Hollow', 'RLD Bite', 'RLD Neck', 'RLD Solid', 'Acoustic 360 (bass)', 'Ampeg SVT (bass)', 'Gallien-Krueger 800RB (bass)', 'SWR SM-500 (bass)', 'Fuzz tone', 'Octave fuzz', 'Clean mic preamp'];
const ORDERS = ['Mod FX, compressor, amp', 'Compressor, amp, mod FX', 'Mod FX, amp, compressor', 'Amp, mod FX, compressor'];
const DESTINATIONS = ['None', 'Mod FX mix', 'Mod FX stereo', 'Mod FX speed', 'Mod FX depth', 'Mod FX frequency', 'Mod FX resonance', 'Amp volume', 'Amp drive', 'Amp bass', 'Amp mid', 'Amp treble', 'Compressor drive', 'Delay volume', 'Delay time', 'Delay repeats', 'Delay stereo', 'Reverb volume', 'Drumbeat volume', 'Drumbeat FX send', 'Drumbeat timebase', 'Tempo'], NO_SCALE = [0, 1, 3, 5, 14, 20, 21];
const U = ['Boost', 'Amp', 'Mod FX', 'Compressor', 'Delay', 'Reverb'], sets = (n, from = 0) => (n ? upTo(6).filter((i) => i >= from).flatMap((i) => (n === 1 ? [U[i]] : sets(n - 1, i + 1).map((t) => `${U[i]} + ${t[0].toLowerCase()}${t.slice(1)}`))) : []);
/** The unit's own order: one unit, pairs without boost + amp, then groups of three without both. */
const both = (t) => !/^Boost \+ amp/.test(t);
export const SWITCH = [...sets(1), ...sets(2).filter(both), ...sets(3).filter(both), 'Bypass', 'Mute all drums', 'Mute bass', 'Mute snare', 'Mute hi-hat', 'Mute percussion', 'Start / stop drumbeat', 'Intro / end', 'Start drumbeat', 'Stop drumbeat', 'Tap tempo', 'Tap delay time', 'Tuner / mute', 'Last drumbeat', 'Last preset', 'Next drumbeat', 'Previous drumbeat', 'Next preset', 'Previous preset'];

const pedal = (n, at, dest) => [
  value(dest, `pedal${n}_to`, `Pedal ${n} moves`, `Pedal ${n}`, { options: list(DESTINATIONS), relayout: true }),
  value(at, `pedal${n}_amount`, `Pedal ${n} amount`, `Pedal ${n}`, { max: 199, format: (v) => (v === 199 ? 'Scale' : signed.format(v)), parse: (t) => (/^\s*s/i.test(t) ? 199 : signed.parse(t)), dynamic: (d) => ({ hidden: !d[dest], ...(NO_SCALE.includes(d[dest]) ? { format: (v) => (v === 199 ? 'Scale (off here)' : signed.format(v)) } : {}) }), help: 'What the pedal adds when it is down. Scale: the pedal goes from 0 to the value of the setting' }),
];
const ad = (hi) => ({ ...digit(4, hi), dynamic: (d) => ({ hidden: noSpeed(d) || isRate(d) }) });
export const presetParams = [
  value(0, 'effect', 'Effect', 'Mod FX', { options: list(EFFECTS.map((e) => e[0])), relayout: true, set: (d, v) => { if (v !== d[0]) { d[0] = v; d[1] = 0; } }, get: (d) => d[0], help: 'The unit loads its own settings for the effect' }),
  value(1, 'variation', 'Variation', 'Mod FX', { max: 20, control: 'list', relayout: true, dynamic: (d) => ({ options: list(EFFECTS[d[0]]?.[1] ?? ['1']), max: (EFFECTS[d[0]]?.[1].length ?? 1) - 1 }), options: list(upTo(21).map((i) => String(i + 1))), help: 'The unit loads its own settings for the variation' }),
  value(9, 'fx_on', 'Mod FX', 'Mod FX', { bits: 1, options: ON }),
  value(2, 'mix', 'Mix', 'Mod FX', { dynamic: no('mix'), help: '0 is the dry signal, 99 the effect' }),
  value(4, 'speed', 'Speed', 'Mod FX', { ...thenNames(RATES), dynamic: (d) => ({ hidden: noSpeed(d) || !isRate(d) }), help: '0 is one cycle in 30 seconds, 99 is 10 Hz. Then times that follow the tempo, 8 bars to 1/32 triplet' }),
  value(4, 'attack', 'Attack', 'Mod FX', ad(true)), value(4, 'decay', 'Decay', 'Mod FX', ad(false)),
  value(5, 'depth', 'Depth', 'Mod FX', { ...signed, dynamic: no('depth') }), value(6, 'frequency', 'Frequency', 'Mod FX', { dynamic: no('tone'), help: 'Filter frequency. Flangers: a shorter delay. Arpeggiator: the key, in semitones' }), value(7, 'resonance', 'Resonance', 'Mod FX', { dynamic: no('tone') }),
  value(3, 'stereo', 'Stereo', 'Mod FX', { bits: 4, ...inTens({ dynamic: no('stereo') }), help: 'Width of the pan movement' }), value(10, 'fx_volume', 'Effect volume', 'Mod FX', { help: '50 is normal' }),
  value(8, 'source', 'Source', 'Movement', { bits: 4, options: list(SOURCES), relayout: true, help: 'What moves the effect' }), value(8, 'wave', 'LFO wave', 'Movement', { shift: 4, bits: 4, options: list(WAVES), dynamic: (d) => ({ hidden: ![3, 6, 8].includes(d[8] & 15) }) }),
  value(3, 'filter', 'Filter type', 'Movement', { shift: 4, bits: 4, options: list(FILTERS) }), value(9, 'order', 'Order', 'Movement', { shift: 6, bits: 2, options: list(ORDERS), help: 'Delay and reverb come after these' }),
  value(11, 'amp', 'Amp', 'Amp', { options: list(AMPS) }), value(9, 'amp_on', 'Amp model', 'Amp', { shift: 1, bits: 1, options: ON }), value(12, 'drive', 'Drive', 'Amp'), value(13, 'bass', 'Bass', 'Amp'), value(14, 'mid', 'Mid', 'Amp'), value(15, 'treble', 'Treble', 'Amp'),
  value(16, 'post_treble', 'Post treble', 'Amp', { shift: 4, bits: 4, ...inTens(), help: '90: no filter after the distortion' }), value(17, 'amp_volume', 'Amp volume', 'Amp', { help: '50 is normal' }), value(18, 'boost', 'Boost', 'Amp', { shift: 4, bits: 4, max: 8, format: (v) => String(10 * v + 10), parse: (t) => { const n = Number(/\d+/.exec(t)?.[0]); return isNum(n) ? clamp(n / 10 - 1, 0, 8) : null; }, help: 'Added to Drive while Boost is on (a foot switch)' }),
  value(9, 'comp_on', 'Compressor', 'Compressor', { shift: 2, bits: 1, options: ON }), value(18, 'comp_drive', 'Compressor drive', 'Compressor', { bits: 4, ...inTens() }), value(16, 'comp_volume', 'Compressor volume', 'Compressor', { bits: 4, ...inTens() }),
  value(9, 'delay_on', 'Delay', 'Delay', { shift: 3, bits: 1, options: ON, help: 'A delay of 700 ms or more and the reverb do not go together: the unit switches one off' }), value(19, 'delay_volume', 'Delay volume', 'Delay'),
  value(20, 'delay_time', 'Delay time', 'Delay', { ...delayTime(TIMES), help: '0 to 2.8 seconds, then times that follow the tempo' }),
  value(21, 'repeats', 'Repeats', 'Delay'), value(22, 'delay_treble', 'Delay treble', 'Delay', { shift: 4, bits: 4, ...inTens() }), value(22, 'delay_stereo', 'Delay stereo', 'Delay', { bits: 4, ...inTens() }),
  value(9, 'reverb_on', 'Reverb', 'Reverb', { shift: 4, bits: 1, options: ON }), value(23, 'reverb_volume', 'Reverb volume', 'Reverb'), value(24, 'reverb_time', 'Room', 'Reverb', { bits: 4, options: list(['Very small', 'Small', 'Medium', 'Large', 'Very large']) }), value(24, 'reverb_treble', 'Reverb treble', 'Reverb', { shift: 4, bits: 4, ...inTens() }),
  ...sequence(32), ...pedal(1, 25, 27), ...pedal(2, 26, 28),
  value(29, 'effect_switch', 'Effect switch', 'Tempo and switch', { options: list(SWITCH), help: 'What the Effect foot switch does in this preset' }), value(30, 'tempo', 'Tempo', 'Tempo and switch', { min: 30, max: 250, unit: 'BPM', help: 'Used while Tempo source is Preset (System page)' }),
  program(31, 'drumbeat', 'Drumbeat', 'Tempo and switch', 'beat', 'Chosen with the preset while Preset sets drumbeat is on (System page)'),
];
const start = () => { const d = new Uint8Array(64); d.set([0, 0, 99, 0x90, 108, 149, 50, 20, 0x03, 0x00, 50, 39, 10, 50, 50, 50, 0x95, 50, 0x23, 30, 112, 30, 0x74, 25, 0x72, 99, 99, 0, 0, 2, 120, 0]); for (let i = 0; i < 32; i++) d[32 + i] = i % 4 ? 40 : 90; return d; };
const title = (d) => { const on = d[9], e = EFFECTS[d[0]], l = [on & 1 && e ? (d[0] >= 7 && d[0] <= 9 ? (d[1] === 20 ? `${e[0]}, user` : `${e[0]} ${d[1] + 1}`) : `${e[0]}, ${inText(e[1][d[1]])}`) : '', on & 2 ? AMPS[d[11]] ?? '' : '', on & 8 && d[19] ? 'Delay' : '', on & 16 && d[23] ? 'Reverb' : ''].filter(Boolean); return l.length ? l.join(' + ') : 'Dry'; };

// ------------------------------------------------------------------ system
const FOOT = ['Left', 'Left, held', 'Right', 'Right, held', ...[64, 65, 66, 67, 68, 69, 80, 81, 82, 83].map((n) => `Controller ${n}`)], sources = [[0, 'Off'], ...upTo(99).map((i) => [i + 1, `Controller ${i + 1}`])];
const systemParams = [
  program(0, 'preset', 'Preset', 'In use', 'preset', 'The preset that plays'), program(1, 'beat', 'Drumbeat', 'In use', 'beat', 'The drumbeat that plays'),
  value(2, 'tempo', 'Tempo', 'In use', { min: 30, max: 250, unit: 'BPM', help: 'A new preset or drumbeat changes it, unless Tempo source is System' }), value(3, 'volume', 'Volume', 'In use'),
  value(7, 'balance', 'Balance', 'In use', balance),
  value(5, 'sets_beat', 'Preset sets drumbeat', 'In use', { options: ON }), value(8, 'tempo_source', 'Tempo source', 'In use', { options: list(['System', 'Drumbeat', 'Preset']) }),
  value(6, 'gate', 'Noise gate', 'Audio', { max: 9, format: (v) => (v ? String(v) : 'Off'), help: '9 closes soonest' }), value(9, 'output', 'Output', 'Audio', { options: list(['Direct', 'Guitar amp']), help: 'Guitar amp: a tone for playing through a guitar amp' }),
  value(10, 'channel', 'MIDI channel', 'MIDI', { options: [[0, 'All'], ...upTo(16).map((i) => [i + 1, String(i + 1)])] }), value(11, 'sync', 'Sync', 'MIDI', { options: list(['Off', 'In', 'Out', 'In and out']), help: 'MIDI clock' }),
  value(12, 'program_change', 'Program change', 'MIDI', { options: list(['Presets 0-99', 'Presets 100-199', 'Drumbeats 0-99', 'Drumbeats 100-199', 'Off']), help: 'What program changes 0-99 choose' }), value(13, 'dump', 'Dump', 'MIDI', { options: list(['Preset', 'Drumbeat']), help: 'What the Dump function of the unit sends' }), value(16, 'midi_drums', 'MIDI drums', 'MIDI', { options: ON, help: 'Notes 36, 38, 40, 41, 43 and 45 play the drums' }),
  value(14, 'pedal1', 'Pedal 1', 'MIDI', { options: sources }), value(15, 'pedal2', 'Pedal 2', 'MIDI', { options: sources }),
  ...FOOT.map((t, i) => value(32 + i, `foot${i}`, t, 'Foot switches', { options: list(['None', 'Effect switch', ...SWITCH]) })),
];
const startSystem = () => { const d = new Uint8Array(46); d.set([0, 0, 120, 60, 0, 1, 2, 50, 1, 0, 0, 1, 0, 0, 4, 11, 1]); d.set([44, 56, 1, 55, 2, 3, 4, 5, 6, 7, 44, 45, 48, 51], 32); return d; };

// ------------------------------------------------------------------ drum sounds, in the maker's words
const SOUNDS = {
  bass: ['Deep, medium hit, room', 'Hard hit, gated reverb', '70s kick, room', 'Tight 80s kick', 'Loose, soft hit', 'Hard, punchy', 'TR909 kick', 'TR808 long kick', 'Deep with click, room'],
  snare: ['Rimshot, room', 'Gated reverb', 'Deep, full, medium hit', 'Metal', 'Brushes', '80s snare', 'TR909 loose', 'Soft cross-stick', 'Old, ringy'],
  hihat: ['Closed, metallic', 'Slightly loose, breathy', 'Closed, metallic, shank', 'Loose, open', 'TR808 closed', 'Tight tick, tip', 'Shaker', 'Ride cymbal', 'Tambourine'],
  perc3: [['Soft shaker', 'Loud shaker', 'Breathy open hi-hat'], ['TR808 claps', 'Ambient synth effect', 'TR808 open hi-hat'], ['Low tom', 'Mid tom', 'Tambourine'], ['Triangle, muted', 'Triangle, open', 'Cowbell'], ['Conga high', 'Conga high slap', 'Conga low']],
};
SOUNDS.perc = SOUNDS.perc3.map((l) => l.join(' / '));
const SEND_TO = ['Delay', 'Guitar input', 'Reverb'], sendTo = (d) => Math.min(2, Math.floor(d[1] / 100));
const beatMore = [
  value(1, 'send_to', 'Send to', 'Drumbeat', { options: list(SEND_TO), get: sendTo, set: (d, v) => { d[1] = 100 * v + Math.min(d[1] % 100, v === 2 ? 49 : 99); }, relayout: true, help: 'Guitar input: the drums go through the preset too' }), value(1, 'send', 'Send', 'Drumbeat', { get: (d) => d[1] % 100, set: (d, v) => { d[1] = 100 * sendTo(d) + v; }, dynamic: (d) => ({ max: sendTo(d) === 2 ? 49 : 99 }) }),
  value(2, 'tone', 'Treble / distortion', 'Drumbeat', { options: list(['None', ...upTo(10).map((i) => `Treble ${10 * i}`), ...upTo(10).map((i) => `Distortion ${10 * i}`)]) }),
];

// ------------------------------------------------------------------ Head Library
const TYPES = ['TREMOLO', 'FILTER', 'FLANGER', 'ROTARY', 'VIBRATO', 'FILTER', 'FLANGER', 'TREMOLO', 'FILTER', 'ARPEGGIATOR', 'AUTO FILTER', 'TALK BOX', 'VOLUME ENVELOPE', 'PAN', 'WAH', 'FILTER', 'FLANGER', 'EFFECT'];
/** Settings of our own for a sound of another device: effect, variation, mix, speed, depth, frequency, resonance, wave, filter type. */
const OWN = { chorus: [2, 3, 50, 55, 129, 80, 0, 0, 6], flanger: [2, 0, 60, 35, 149, 50, 60, 0, 6], phaser: [2, 5, 70, 35, 149, 50, 20, 0, 4], tremolo: [0, 0, 99, 65, 169, 50, 0, 1, 9], pan: [13, 0, 99, 65, 169, 50, 0, 1, 9], rotary: [3, 1, 70, 65, 139, 60, 20, 1, 6], vibrato: [4, 1, 99, 65, 119, 60, 0, 1, 8], pitch: [4, 1, 99, 65, 119, 60, 0, 1, 8] };
function effectsOf(d) {
  const on = d[9], o = {}; if (on & 1) o.mod = { type: d[0] === 2 && [3, 4].includes(d[1]) ? 'CHORUS' : d[0] === 2 && d[1] > 4 ? 'PHASER' : TYPES[d[0]] ?? 'EFFECT', level: NO.mix.includes(d[0]) ? 1 : clamp(d[2], 0, 99) / 99, ...(NO.depth.includes(d[0]) ? {} : { depth: Math.abs(d[5] - 99) / 99 }) };
  if (on & 2) o.drive = { type: 'OVERDRIVE', level: d[12] / 99 }; if (on & 8) o.delay = { level: d[19] / 99, feedback: d[21] / 99, ...(d[20] < 100 ? { ms: delayMs(d[20]), time: delayMs(d[20]) / 2800 } : {}) }; if (on & 16) o.reverb = { level: d[23] / 99, time: (d[24] & 15) / 4 }; return o;
}
function setEffects(d, fx, r) {
  let on = 0; const u = (v, dflt) => clamp(99 * (isNum(v) ? v : dflt), 0, 99);
  if (fx.mod) { const x = OWN[fx.mod.kind]; if (x) { d.set([x[0], x[1], x[0] === 0 || x[0] === 4 || x[0] === 13 ? 99 : clamp(x[2] * 2 * (fx.mod.level ?? 0.5), 0, 99), x[8] << 4, x[3], x[4], x[5], x[6], (x[7] << 4) | 3]); d[10] = 50; on |= 1; r.approximated.push(`Modulation as ${EFFECTS[x[0]][0]}`); } else r.dropped.push('This kind of modulation'); }
  if (fx.drive) { d[11] = 7; d[12] = u(fx.drive.level, 0.5); d[17] = 50; on |= 2; r.approximated.push(`Drive as ${AMPS[7]}`); }
  if (fx.delay) { const ms = fx.delay.ms ?? (isNum(fx.delay.time) ? fx.delay.time * 2800 : 300); d[19] = u(fx.delay.level, 0.3); d[20] = delayOf(fx.reverb ? Math.min(ms, 690) : ms); d[21] = u(fx.delay.feedback, 0.3); on |= 8; r.approximated.push('Delay'); if (fx.reverb && ms > 690) r.approximated.push('Delay time: at most 0.7 s with the reverb'); }
  if (fx.reverb) { d[23] = u(fx.reverb.level, 0.3); d[24] = (d[24] & 0xf0) | clamp(4 * (isNum(fx.reverb.time) ? fx.reverb.time : isNum(fx.reverb.seconds) ? fx.reverb.seconds / 5 : 0.5), 0, 4); on |= 16; r.approximated.push('Reverb'); }
  if (!on) r.dropped.push('No effect in the source that this unit has'); d[9] = (d[9] & 0xc0) | on;
}

export const MODEL = {
  name: N, product: 3, family: 'linn-adrenalinn-iii', sizes: { preset: 64, beat: 44, system: 46 }, edit: true, midiDrums: true, count: 200, user: 0, banks: [[0, '0-199']], slotLabel: (_b, i) => String(i), number: nibbles, numberIn: (b) => b[0] | (b[1] << 4), startSend: [0, 0], presetTempo: 30, linkAt: 31, sys: { preset: 0, beat: 1, tempo: 2, setsBeat: 5, source: 8 },
  presetParams, startPreset: start(), presetTitle: title, sequenceNote: 'Two bars. A level is the volume (tremolo sequence), the filter frequency (filter sequence) or the pitch in semitones (arpeggiator). Heard with the variation User sequence of these effects. If another variation is chosen, the first change copies its sequence here.',
  presetSections: [['fx', 'Mod FX'], ['sequence', 'Sequence'], ['amp', 'Amp'], ['space', 'Delay and reverb'], ['play', 'Pedals and tempo']].map(([key, label]) => ({ key, label })),
  presetLayout: [['Mod FX', 'fx'], ['Movement', 'fx'], ['Sequence', 'sequence'], ['Amp', 'amp'], ['Compressor', 'amp'], ['Delay', 'space'], ['Reverb', 'space'], ['Tempo and switch', 'play'], ['Pedal 1', 'play'], ['Pedal 2', 'play']].map(([group, section]) => ({ group, section, ...(group === 'Sequence' ? { wide: true } : {}) })),
  presetAgain: (q, d) => [0, 1, 8, 9, 20, 31].includes(q.at) || (q.at < 25 && (d[9] & 31) !== 31) // (a changed setting switches its effect on)
    || (q.step !== undefined && !(d[1] === 20 && d[0] >= 7 && d[0] <= 9)),
  /** Two bytes hold a setting of the amp and one of the compressor: the unit takes both as a change of the compressor, and switches it on. */
  presetExtra: (q, d) => (q.group === 'Amp' && (q.at === 16 || q.at === 18) && !(d[9] & 4) ? [[9, d[9]]] : []),
  systemParams, startSystem: startSystem(), systemLayout: ['In use', 'Audio', 'MIDI', 'Foot switches'].map((group) => ({ group })), systemAgain: (q) => [0, 1, 5, 8].includes(q.at),
  sounds: SOUNDS, beatMore, beatTempoHelp: 'Used while Tempo source is Drumbeat (System page)', effectsOf, setEffects,
  demoPreset: (n) => { const d = start(); d[0] = n % 18; d[1] = 0; d[9] = 1 | (n % 2 << 1) | (n % 3 === 0 ? 8 : 0) | (n % 5 === 0 ? 16 : 0); d[11] = (n * 7) % 40; d[31] = n; return d; },
  identity: { identity: (r) => r[5] === 0 && r[6] === 1 && r[7] === 0x37 && r[8] === 1 && r[10] === 3 },
  coverage: `Edits every preset with its effect, amp, compressor, delay, reverb and own sequence, every drumbeat, pedals, foot switches and system settings of the ${N}; load, store, dumps. Checked with its own software 3.0.3 in an emulator, not on hardware.`,
  startNote: 'The unit plays the drumbeat shown here as it is stored. The tempo here counts while Sync is In (System page).',
  unitSetup: [{ name: 'Sync', value: 'In', where: 'SYSTEM row, MIDI SYNC', need: 'the tempo of the editor on the Pattern page.', more: 'You can also set it on the System page.' }, { name: 'MIDI drums', value: 'On', where: 'SYSTEM row', need: 'hearing a drum when you click it.', more: 'You can also set it on the System page.' }],
  midiNotes: ['Program changes 0-99 choose presets or drumbeats. Controller 32 chooses which: 0 presets 0-99, 1 presets 100-199, 2 drumbeats 0-99, 3 drumbeats 100-199.', 'Notes 36, 38, 40, 41, 43 and 45 play the drums while MIDI drums is on. Notes also move effects with a MIDI note source.', 'Controllers 1-99 can be pedals 1 and 2. Controllers 64-69 and 80-83 are foot switches (System page).'],
};
const made = makeAdrenalinn(MODEL), def = made.def;
Object.defineProperty(def, '_test', { value: made });
export default def;
