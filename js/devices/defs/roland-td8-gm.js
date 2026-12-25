// Roland TD-8: the one message its OS takes that no manual names: what channel pressure does to the notes of a MIDI channel (GM2 "controller
// destination", F0 7F dev 09 01 0n [number value]... F7; routine 505804h of OS 1.10). Only in GM mode; not stored, and it can't be read back.
// Each message puts all six settings of the channel back to their first values before it sets its own, so every change sends all six. No DOM.
/** The bytes of the page: the channel, then settings 0 to 5 in the order of the message. */
export const PRESSURE_SIZE = 7;
export const firstPressure = () => Uint8Array.of(0, 64, 64, 64, 0, 0, 0);
export const pressureMessage = (d, dev) => Uint8Array.of(0xf0, 0x7f, dev, 9, 1, d[0], ...[0, 1, 2, 3, 4, 5].flatMap((k) => [k, d[1 + k]]), 0xf7);
const signed = (v) => (v > 64 ? `+${v - 64}` : String(v - 64));
const send = (_v, ctx, d) => [pressureMessage(d, ctx?.deviceId ?? 0x10)];
const from = { size: 1, format: signed, parse: (t) => Number(t) + 64 };
export const PRESSURE_PARAMS = [
  { key: 'channel', label: 'MIDI Channel', group: 'Channel', offset: 0, size: 1, options: Array.from({ length: 16 }, (_, i) => [i, `CH ${i + 1}`]) },
  { key: 'pitch', label: 'Pitch', group: 'At full pressure', offset: 1, min: 40, max: 88, ...from, help: 'In semitones' },
  { key: 'cutoff', label: 'Filter Cutoff', group: 'At full pressure', offset: 2, min: 0, max: 127, ...from },
  { key: 'level', label: 'Level', group: 'At full pressure', offset: 3, min: 0, max: 127, ...from },
  { key: 'vibrato', label: 'LFO to Pitch', group: 'At full pressure', offset: 4, size: 1, min: 0, max: 127, help: 'Vibrato' },
  { key: 'wah', label: 'LFO to Filter', group: 'At full pressure', offset: 5, size: 1, min: 0, max: 127 },
  { key: 'tremolo', label: 'LFO to Level', group: 'At full pressure', offset: 6, size: 1, min: 0, max: 127, help: 'Tremolo' },
].map((p) => ({ ...p, section: 'pressure', send }));
export const pressure = {
  key: 'pressure', page: 'Channel pressure', icon: '\u25bd', label: 'Channel pressure', size: PRESSURE_SIZE, cols: 3, init: firstPressure, params: PRESSURE_PARAMS,
  name: () => '', mainlib: false, generator: false, sections: [{ key: 'pressure', label: 'Channel pressure' }],
  note: 'Not in the manual. What channel pressure does to the notes of a channel. Only when GM mode is ON in the setup. The TD-8 forgets it when you switch it off, and can\'t send it back.',
  sendAll: { label: 'Send', memory: false, build: (d, ctx) => [pressureMessage(d, ctx?.deviceId ?? 0x10)] },
};
