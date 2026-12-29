// Moog Minimoog Voyager (all editions): every controller of its manual (Performer Edition, OS 3.x), 14 bits, both ways, and its SysEx dumps kept
// whole. The layout of a preset is not in the manual: a dump is not taken apart. Its program was not opened: fromDocs.
// F0 04 01 <device ID 0-127> <01 a bank, 02 the panel, 03 a preset with its number> ... F7. See docs/devices/moog-minimoog-voyager.md.

import { liveTable, steps, SWITCH, chan } from './cc-live.js';
import { voyagerTranslator } from './moog-minimoog-voyager-translate.js';

const N = 'Voyager', PCT = { format: (v) => `${Math.round((v / 16383) * 1000) / 10}%`, parse: (t) => { const m = /\d+(?:[.,]\d+)?/.exec(String(t)); return m ? Math.round((Number(m[0].replace(',', '.')) / 100) * 16383) : null; } };
const W = (key, section, group, label, hi, def = 0, more = {}) => ({ key, section, group, label, cc2: [hi, hi + 32], def, ...PCT, ...more });
/** Knobs with their zero in the middle. */
const MID = { format: (v) => `${v > 8192 ? '+' : ''}${Math.round(((v - 8192) / 8192) * 1000) / 10}%`, parse: (t) => { const m = /[+-]?\d+(?:[.,]\d+)?/.exec(String(t)); return m ? Math.round(8192 + (Number(m[0].replace(',', '.')) / 100) * 8191) : null; } };
const S = (key, section, group, label, cc, more = {}) => ({ key, section, group, label, cc, ...SWITCH, ...more });
const OCT = (key, group, cc, def) => ({ key, section: 'osc', group, label: 'Octave', cc, ...steps([0, "32'"], [16, "16'"], [32, "8'"], [48, "4'"], [64, "2'"], [80, "1'"]), def });
const SOURCE = steps([0, 'Tri'], [16, 'Square'], [32, 'Osc 3'], [48, 'S&H'], [64, 'ON / Mod 2'], [80, 'Noise / PGM']), DEST = steps([0, 'Pitch'], [16, 'Osc 2'], [32, 'Osc 3'], [48, 'Filter'], [64, 'Wave'], [80, 'LFO rate / PGM']), SHAPE = steps([0, 'Filter envelope'], [32, 'Velocity'], [64, 'Aftertouch'], [96, 'ON / PGM']);
const bus = (key, group, cc, amount, more = {}) => [
  { key: `${key}.source`, section: 'mod', group, label: 'Source', cc, ...SOURCE }, { key: `${key}.dest`, section: 'mod', group, label: 'Destination', cc: cc + 1, ...DEST, ...more }, { key: `${key}.shape`, section: 'mod', group, label: 'Shaping', cc: cc + 2, ...SHAPE, def: 96 }, W(`${key}.amount`, 'mod', group, 'Amount', amount),
];
const FADER = { control: 'fader' };
const env = (key, group, first, def) => ['Attack', 'Decay', 'Sustain', 'Release'].map((label, i) => W(`${key}.${label.toLowerCase()}`, 'env', group, label, first + i, def[i], FADER));
const MIXER = [['osc1', 'Osc 1', 15, 82, 64], ['osc2', 'Osc 2', 16, 83, 0], ['osc3', 'Osc 3', 17, 84, 0], ['noise', 'Noise', 18, 85, 0], ['ext', 'External', 14, 81, 0]];
export const ROWS = [
  OCT('osc1.octave', 'Oscillator 1', 74, 32), W('osc1.wave', 'osc', 'Oscillator 1', 'Wave', 9, 8192),
  OCT('osc2.octave', 'Oscillator 2', 75, 32), W('osc2.freq', 'osc', 'Oscillator 2', 'Frequency', 10, 8192, MID), W('osc2.wave', 'osc', 'Oscillator 2', 'Wave', 11, 8192), S('osc.sync', 'osc', 'Oscillator 2', '1-2 Sync', 77),
  OCT('osc3.octave', 'Oscillator 3', 76, 32), W('osc3.freq', 'osc', 'Oscillator 3', 'Frequency', 12, 8192, MID), W('osc3.wave', 'osc', 'Oscillator 3', 'Wave', 13, 8192), S('osc.fm', 'osc', 'Oscillator 3', '3-1 FM', 78), S('osc3.kb', 'osc', 'Oscillator 3', 'Keyboard control', 79, { def: 64 }), S('osc3.hi', 'osc', 'Oscillator 3', 'Frequency range', 80, { ...steps([0, 'Low'], [64, 'High']), def: 64 }),
  ...MIXER.map(([k, label, level, , on]) => W(`mix.${k}`, 'osc', 'Mixer', label, level, on ? 13000 : 0, FADER)), ...MIXER.map(([k, label, , sw, def]) => S(`mix.${k}on`, 'osc', 'Mixer', label, sw, { def })),
  W('flt.cutoff', 'flt', 'Filter', 'Cutoff', 19, 16383), W('flt.spacing', 'flt', 'Filter', 'Spacing', 20, 8192, MID), W('flt.reso', 'flt', 'Filter', 'Resonance', 21), W('flt.kb', 'flt', 'Filter', 'Keyboard amount', 22, 8192), S('flt.mode', 'flt', 'Filter', 'Mode', 86, steps([0, 'Dual low pass'], [64, 'High pass / low pass'])), W('flt.env', 'flt', 'Filter', 'Amount to filter', 27, 8192, MID),
  W('glide.rate', 'flt', 'Performance', 'Glide rate', 5), S('glide.on', 'flt', 'Performance', 'Glide', 65), S('release', 'flt', 'Performance', 'Release', 88, { def: 64 }), W('volume', 'flt', 'Performance', 'Master volume', 7, 10000), W('mod1', 'flt', 'Performance', 'Mod 1 input', 2), W('mod2', 'flt', 'Performance', 'Mod 2 input', 4),
  ...env('fenv', 'Filter envelope', 23, [0, 6000, 8192, 4000]), ...env('venv', 'Volume envelope', 28, [0, 6000, 13000, 4000]), S('env.gate', 'env', 'Gate', 'Envelope gate', 87, steps([0, 'Keyboard'], [64, 'ON / external'])),
  W('lfo.rate', 'mod', 'LFO', 'Rate', 3, 8192), { key: 'lfo.sync', section: 'mod', group: 'LFO', label: 'Sync', cc: 67, ...steps([0, 'Off'], [32, 'MIDI'], [64, 'Keyboard'], [96, 'Envelope gate']) },
  ...bus('mw', 'Mod wheel bus', 68, 6), ...bus('pd', 'Pedal / ON bus', 71, 8, { help: 'The manual prints the list of the sources here. The names are those of the mod wheel bus' }), W('wheel', 'mod', 'Mod wheel bus', 'Mod wheel', 1),
];
const T = liveTable(ROWS);
export const initPanel = () => T.init();
const TR = voyagerTranslator(T);

// ------------------------------------------------------------------ dumps: whole, as the unit sent them
const KINDS = { 1: 'bank of presets', 2: 'panel sound', 3: 'preset' };
const isOurs = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x04 && raw[2] === 0x01;
export const kindOf = (raw) => (isOurs(raw) && raw.at(-1) === 0xf7 && raw.length > 40 && KINDS[raw[4]] ? raw[4] : null);
/** Bytes of 8 bits from the stream of 7, lowest bit first (found by the owners of the Moog forum). */
function unpack(p) { const o = []; let acc = 0, bits = 0; for (const x of p) { acc |= (x & 127) << bits; bits += 7; if (bits >= 8) { o.push(acc & 255); acc >>= 8; bits -= 8; } } return o; }
/** The name of a preset dump: 24 characters from byte 84 of its data, when there is a readable one. */
export function presetName(raw) {
  if (kindOf(raw) !== 3) return '';
  const t = unpack(raw.slice(5, -1)).slice(84, 108);
  return t.length === 24 && t.every((c) => c >= 32 && c < 127) ? String.fromCharCode(...t).trim() : '';
}
const label = (raw) => { const k = kindOf(raw); return k ? `${N} ${KINDS[k]}` : isOurs(raw) ? `${N} system data` : null; };
const refuse = (raw) => (isOurs(raw) && !kindOf(raw) ? 'only presets are sent: the unit also takes its system in this way' : null);

export default {
  coverage: `Edits every setting of the ${N}'s panel that its manual lists for MIDI, live and both ways, and keeps its preset, bank and panel dumps to send them back. Built from the manual, not checked with the unit's own program or on hardware. MIDI cannot read the panel. The layout of a preset is not in the manual, so stored presets and the menu settings (touch surface, PGM buses) are not edited.`,
  fromDocs: true, identity: false,
  unitSetup: [
    { name: 'MIDI CHANNELS', value: 'IN: the channel selected here', where: 'MASTER, MIDI CHANNELS; cursor and -1/+1', need: 'everything this editor sends.', required: true, more: 'Set OUT to the same channel: the page then follows the knobs.' },
    { name: 'MIDI IN ON/OFF', value: 'YES', where: 'MASTER, MIDI IN ON/OFF', need: 'everything this editor sends.', when: 'keyboard editions', more: 'MIDI OUT ON/OFF is the same for what the knobs send.' },
    { name: 'RECEIVE PRESETS', value: 'SYSEX ENABLED', where: 'MASTER, RECEIVE PRESETS; -1/+1, then ENTER', need: 'sending dumps back.' },
  ],
  minGap: 2, gapAfter: (m) => (m[0] === 0xf0 ? 300 : 0),
  panelDump: { text: 'press MASTER, choose SEND PANEL SOUND or SEND PRESET(S), then press ENTER', quiet: 4000 },
  recognise: (raw) => kindOf(raw) !== null, isOwn: isOurs, isRequest: () => false, describe: label, skipOnSend: refuse, neverSend: refuse,
  sendQuestion: (msgs) => { const k = msgs.map(kindOf); return k.includes(1) || k.includes(3) ? { title: 'Send', ok: 'Send', text: k.includes(1) ? 'A bank replaces all 128 presets of the current bank.' : 'A preset goes back to its own number in the current bank and replaces what is there.', more: 'The editor cannot read what it replaces. Send it from the unit first: MASTER, SEND PRESET(S).' } : null; },
  simulate: () => { const s = T.simulate(), dumps = []; return { state: { get data() { return s.state.data; }, dumps }, handle(m) { if (kindOf(m)) { dumps.push(Uint8Array.from(m)); return []; } return s.handle(m); } }; },
  libraryItems: (msgs) => msgs.map((m, i) => (isOurs(m) ? { key: String(i), label: label(m), name: presetName(m), msgs: kindOf(m) ? [m] : [] } : null)).filter(Boolean),
  requests: [],
  objects: [T.object({
    key: 'panel', page: 'Panel', icon: '◆', label: 'Panel',
    sections: [{ key: 'osc', label: 'Oscillators and mixer' }, { key: 'flt', label: 'Filter and performance' }, { key: 'env', label: 'Envelopes' }, { key: 'mod', label: 'LFO and modulation' }],
    note: 'MIDI cannot read the panel, so the page starts from Init: a change sends that setting alone, and the page follows the knobs. Save presets on the unit, or this panel in the Head Library.',
    sendAll: { label: 'Send to the Voyager', title: 'Send every setting (heard at once, not stored)', memory: false, build: (d, ctx) => T.all(d, ctx, ROWS.filter((r) => r.key !== 'wheel')) },
    actions: [
      { label: 'Init', title: 'Start from one plain oscillator (not sent until you change something or press Send)', run: (api) => api.setData(initPanel()) },
      { label: 'Select a preset...', title: 'Selects a stored preset. The page does not follow', run: async (api) => {
        const f = await api.form('Select a preset', [{ key: 'n', label: 'Preset', type: 'select', value: '0', options: Array.from({ length: 128 }, (_, i) => ({ value: String(i), label: String(i + 1) })) }], 'Select', 'From the current bank. MIDI PRG. CHANGE must be YES in the MASTER menu.');
        if (f) api.send([0xc0 | chan(api.ctx), Math.max(0, Math.min(127, Number(f.n) || 0))]);
      } },
    ],
    generator: true, ...TR,
  })],
  midiNotes: ['One voice, one channel.', 'With EXTERNAL off, its level sends nothing.'],
  _test: { T },
};
