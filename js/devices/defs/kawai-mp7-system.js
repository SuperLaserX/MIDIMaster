// Kawai MP7SE and MP11SE: what the SYSTEM menu sets (docs/devices/kawai-mp7.md). The unit takes each setting at any time and keeps it by itself;
// it can be asked for each (kawai-mp7-protocol.js askFor). The MP7 and MP11 have no messages for these.
import { MAKER } from './kawai-mp7-protocol.js';
import { KINDS, CCS } from './kawai-mp7-params.js';

const upTo = (n) => Array.from({ length: n }, (_, i) => i), list = (...l) => l.map((n, i) => [i, n]), signed = (v) => (v > 0 ? `+${v}` : String(v)), SW = { options: list('Off', 'On'), control: 'switch' };
const dB = (r) => ({ min: 64 - r, max: 64 + r, format: (v) => `${signed(v - 64)} dB` }), CHANNEL = { options: upTo(16).map((i) => [i, String(i + 1)]) }, CC = { min: 0, max: 119, control: 'cc' };
const PEDAL = { options: list('As set in the setup', 'Next setup', 'Previous setup', 'Song play / stop', 'Metronome') }, CURVE = { options: list('Normal', 'Slow', 'Fast') }, SWITCH = { options: list('As set in the setup', 'Next setup', 'Previous setup') }, POLARITY = { options: list('Normal', 'Reverse') }, CATCH = { options: list('At once', 'When it meets the value') };
const BARS = ["16'", "5 1/3'", "8'", "4'", "2 2/3'", "2'", "1 3/5'", "1 1/3'", "1'"], MMC = ['No message', 'Stop', 'Play', 'Deferred play', 'Fast forward', 'Rewind', 'Record strobe', 'Record exit', 'Record pause', 'Pause', 'Eject', 'Chase', 'Error reset', 'MMC reset', 'Start (clock)', 'Continue (clock)', 'Stop (clock)'];

/** [card, label, cc ss, what it is, the bytes before the value]. The order is that of the bytes of the page's data. */
function rows(kind) {
  const { seven, parts } = KINDS[kind], names = ['Off', ...parts.map((n) => n[0] + n.slice(1).toLowerCase()), 'On'];
  return [
    ['Unit', 'Tuning', 0x5103, { min: 38, max: 90, format: (v) => `${(440 + (v - 64) / 2).toFixed(1)} Hz` }], ['Unit', 'Input level', 0x510d, dB(18)], ['Unit', 'Audio out', 0x510e, { options: list('Stereo', 'Mono on both jacks') }], ['Unit', 'Auto power off', 0x5100, { options: list('Off', '15 minutes', '60 minutes', '120 minutes') }],
    ['Unit', 'Effects and sound choice', 0x5123, { options: list('The sound switches effects', 'Effects stay on or off', 'Effects stay as they are') }], ['Unit', 'Knobs', 0x5121, CATCH, [1]], ['Unit', 'Volume faders', 0x5121, CATCH, [0]], ['Unit', 'LOCK button holds', 0x5122, { options: list('Panel', 'Pitch bend', 'Modulation wheel', 'Center pedal', 'Left pedal', 'Expression pedal') }], ['Unit', 'Display contrast', 0x5120, { min: 1, max: 10 }, [0]], ['Unit', 'Display reversed', 0x5120, SW, [2]],
    ['Equalizer offset', 'Equalizer offset', 0x5124, SW], ['Equalizer offset', 'Low', 0x5125, dB(10)], ['Equalizer offset', 'Mid 1', 0x5127, dB(10)], ['Equalizer offset', 'Mid 2', 0x5128, dB(10)], ['Equalizer offset', 'High', 0x5126, dB(10)], ['Equalizer offset', 'Reverb of all sections', 0x5503, { min: 0, max: 100, format: (v) => `${v}%` }],
    ['Pedals and switches', seven ? 'Damper pedal' : null, 0x5406, PEDAL, [0]], ['Pedals and switches', 'Right pedal', 0x5406, PEDAL, [seven ? 1 : 0]], ['Pedals and switches', 'Center pedal', 0x5406, PEDAL, [3]], ['Pedals and switches', 'Left pedal', 0x5406, PEDAL, [4]], ['Pedals and switches', 'Foot switch', 0x5406, PEDAL, [5]], ['Pedals and switches', 'Foot switch polarity', 0x5407, POLARITY, [5]], ['Pedals and switches', 'Half pedal adjust', 0x5011, { min: 1, max: 10 }],
    ['Pedals and switches', 'Modulation wheel curve', 0x5408, CURVE, [10]], ['Pedals and switches', 'Expression pedal curve', 0x5408, CURVE, [7]], ['Pedals and switches', seven ? 'SW1' : null, 0x5406, SWITCH, [11]], ['Pedals and switches', seven ? 'SW2' : null, 0x5406, SWITCH, [12]],
    ['MIDI', 'System channel', 0x5800, { ...CHANNEL, help: 'The channel this page talks on' }], ['MIDI', 'Receive', 0x5805, { options: list('System channel', seven ? 'Multi: a channel for each part' : 'A channel for each section', 'All channels') }], ['MIDI', 'Local control', 0x5801, SW], ['MIDI', 'Program numbers', 0x5806, { options: list('As on the panel', 'General MIDI') }], ['MIDI', 'Send settings', 0x5809, { ...SW, help: 'The unit sends what is changed on its panel (Transmit System Exclusive)' }, [4]], ['MIDI', 'Send the recorder', 0x5809, SW, [2]],
    ...[['Keyboard to MIDI OUT', 0, 1], ['Keyboard to USB', 0, 2], ['From MIDI IN to MIDI OUT', 1, 1], ['From MIDI IN to USB', 1, 2], ['From USB to MIDI OUT', 2, 1]].map(([n, from, to]) => ['MIDI', n, 0x5808, { ...SW, route: [to - 1, 1 << from] }]),
    ...['program', 'bank', 'volume', 'knobs'].map((n, i) => ['MIDI', `Setups send ${n}`, 0x580a, SW, [i]]),
    ...(seven ? upTo(16).map((i) => ['Receive channels', `Channel ${i + 1}`, 0x5804, { options: list(...names) }, [i]]) : parts.map((n, i) => ['Receive channels', n, 0x5803, { ...CHANNEL, pp: i }])),
    ...upTo(seven ? 4 : 0).map((i) => ['Volume faders of the MIDI OUT zones', `Fader ${i + 1} sends`, 0x5401, { options: CCS }, [i, 0]]),
    ['MMC', 'Send MMC', 0x5809, SW, [3]], ['MMC', 'Device ID', 0x580c, { min: 0, max: 127, control: 'number' }, [0]], ...[['Reset button', 1], ['Play button', 2], ['Record button', 3], ['A-B button', 4], ['Rewind button', 5], ['Forward button', 6]].map(([n, i]) => ['MMC', n, 0x580c, { options: MMC.map((x, v) => [v, x]) }, [i]]),
    ...(seven ? [['Drawbars over MIDI', 'Received by', 0x5914, { options: list('Off', 'Controller', 'Channel') }], ['Drawbars over MIDI', 'Controller for all', 0x5927, CC], ...BARS.map((n, i) => ['Drawbars over MIDI', `${n} controller`, 0x5915 + i, CC]), ...BARS.map((n, i) => ['Drawbars over MIDI', `${n} channel`, 0x591e + i, CHANNEL])] : []),
  ].filter((r) => r[1]);
}
const cache = {};
export const systemOf = (kind) => (cache[kind] ??= rows(kind).map(([group, label, num, { pp = 0x7f, route, ...o }, pre = []], i) => ({ key: `s${i}`, label, group, offset: i, ...o, cc: num >> 8, ss: num & 255, pp, pre, route })));
/** Two bytes say where notes go: to MIDI OUT and to USB, a bit for each source. */
const routes = (kind) => systemOf(kind).filter((p) => p.route), masks = (kind, d) => [0, 1].map((to) => routes(kind).reduce((n, p) => n | (p.route[0] === to && d[p.offset] ? p.route[1] : 0), 0));
export const systemMessage = (kind, p, d, ch) => [0xf0, MAKER, (ch ?? 0) & 15, 0x10, 0, KINDS[kind].id, p.cc, p.ss, p.pp, ...(p.route ? masks(kind, d) : [...p.pre, d[p.offset]]), 0xf7];
/** [[byte of the page, value]...] of a message, or null. */
export function systemChanges(kind, m) {
  if (m[3] !== 0x10) return null; const same = systemOf(kind).filter((x) => x.cc === m[6] && x.ss === m[7] && x.pp === m[8]); if (!same.length) return null;
  if (same[0].route) return m.length === 12 ? same.map((p) => [p.offset, m[9 + p.route[0]] & p.route[1] ? 1 : 0]) : null; const p = same.find((x) => m.length === 11 + x.pre.length && x.pre.every((b, i) => m[9 + i] === b)); return p ? [[p.offset, m[9 + p.pre.length]]] : null;
}
export const initSystem = (kind) => Uint8Array.from(systemOf(kind).map((p) => (p.options ? p.options[0][0] : p.min + ((p.max - p.min) >> 1))));
