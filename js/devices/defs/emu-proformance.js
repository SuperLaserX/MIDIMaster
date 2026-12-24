// E-mu Proformance/1 and Proformance/1 + (three program ROMs of the + read and run: tools/emu/proformance, docs/devices/emu-proformance.md).
// Its manual says it takes no SysEx; its OS does:   F0 18 05 02 <setting> <value> ... F7   (no device ID, any channel)
//   00 on   the front panel's knobs are left alone while on; settings 01-06 are taken only then
//   01 volume   02 tuning bit 0, 03 tuning bits 1-7 (signed, 1/128 semitone)   04 transpose (7-bit signed)   05 channel 0-12, 14 omni   06 preset
//   07 split point (note; any time)   08 preset, as a program change   09 stop the notes, controllers back to their start
// It announces a preset with F0 18 05 02 00 01 08 pp 00 00 F7 on MIDI OUT and repeats there what it receives.
import { noteName } from '../../core/music.js';

const B = { model: 0, remote: 1, preset: 2, volume: 3, tune: 4, transpose: 5, channel: 6, split: 7, mod: 8, cc7: 9 };
const SIZE = 10, OMNI = 14, PLUS = 0, PLAIN = 1;
const HEAD = [0xf0, 0x18, 0x05, 0x02];
export const PRESETS = [
  'Dark Grand', 'Classic Grand', 'Mellow Ivory', 'Rock Piano', 'Warm Electric Piano', 'Studio Electric Piano', 'Electric Organ', 'Rock Organ', 'Straight Vibes', 'Bright Vibes',
  'Acoustic Bass/Piano', 'Electric Bass/Organ', 'Synth Tines', 'Piano Bell', 'Acoustic Bass/Electric Piano', 'Acoustic Bass/Vibes', 'Electric Bass/Piano', 'Honky Tonk',
  'Acoustic Bass/Organ', 'Electric Bass/Electric Piano', 'Exceptionally Bright Piano', 'Mellow Chorus', 'Ice Keys', 'Modern Rock', 'Dark Touch', 'Rock Touch', 'Mellow Touch',
  'Classic Touch', 'Mellow Patterns', 'Rock Patterns', 'Dark Patterns', 'Classic Patterns',
];
/** The fifteen presets of the unit without "+": places in the list above (the OS's own table). */
export const PLAIN_MAP = [0, 1, 2, 3, 17, 21, 23, 24, 25, 26, 27, 30, 29, 28, 31];
const num = (i) => String(i + 1).padStart(2, '0');
const LISTS = [PRESETS.map((n, i) => [i, `${num(i)} ${n}`]), PLAIN_MAP.map((p, i) => [p, `${num(i)} ${PRESETS[p]}`])];
const signed = (v) => (v > 0 ? `+${v}` : String(v));
const plain = (d) => d[B.model] === PLAIN;
/** A setting of the front panel: changing it takes the panel over, as the message does. */
const knob = (key, bias = 0) => ({ get: (d) => d[B[key]] - bias, set: (d, v) => { d[B[key]] = v + bias; d[B.remote] = 1; } });

export const PARAMS = [
  { key: 'model', label: 'Model', group: 'Unit', options: [[PLUS, 'Proformance/1 +'], [PLAIN, 'Proformance/1']], noRandom: true, set: (d, v) => { d[B.model] = v; if (v === PLAIN && !PLAIN_MAP.includes(d[B.preset])) d[B.preset] = 0; }, help: 'The + has 32 presets, the other one 15' },
  { key: 'remote', label: 'Controlled by', group: 'Unit', options: [[0, 'Its own knobs'], [1, 'This page']], noRandom: true, help: 'This page: its knobs do nothing until you give control back. Changing a sound or tuning setting here also takes control' },
  { key: 'preset', label: 'Preset', group: 'Sound', options: LISTS[PLUS], ...knob('preset'), dynamic: (d) => ({ options: LISTS[d[B.model]] ?? LISTS[PLUS] }) },
  { key: 'volume', label: 'Volume', group: 'Sound', max: 127, ...knob('volume'), help: 'Its VOLUME knob. Silent from 0 to 2' },
  { key: 'split', label: 'Split point', group: 'Sound', min: 21, max: 108, options: Array.from({ length: 88 }, (_, i) => [i + 21, `${noteName(i + 21)} (${i + 21})`]), dynamic: (d) => ({ hidden: plain(d) }), help: 'The highest key of the lower sound, in the presets with two names. Lost at power off' },
  { key: 'transpose', label: 'Transpose', group: 'Tuning', min: -24, max: 24, ...knob('transpose', 64), format: (v) => `${signed(v)} st`, help: 'In semitones. It stays when you give control back, until its TRANSPOSE knob is turned' },
  { key: 'tune', label: 'Fine tune', group: 'Tuning', min: -128, max: 127, ...knob('tune', 128), format: (v) => `${signed(Math.round((v * 1000) / 128) / 10)} cents`, help: 'In steps of 1/128 semitone' },
  { key: 'channel', label: 'MIDI channel', group: 'Unit', max: OMNI, options: [...Array.from({ length: 13 }, (_, i) => [i, String(i + 1)]), [OMNI, 'Omni']], ...knob('channel'), noRandom: true, help: 'It has channels 1 to 13' },
  { key: 'cc7', label: 'MIDI volume', group: 'Controllers', max: 127, help: 'CC 7, on top of Volume. Silent from 0 to 2' },
  { key: 'mod', label: 'Modulation', group: 'Controllers', max: 127, help: 'CC 1: vibrato, tremolo or chorus, as the preset has it' },
].map((p) => ({ ...p, offset: B[p.key], size: 1, section: 'all', min: p.min ?? 0, max: p.max ?? Math.max(...p.options.map((o) => o[0])) }));

/** As it is after power on; what its knobs say is not known. */
export function init() { const d = new Uint8Array(SIZE); d.set([PLUS, 0, 0, 100, 128, 64, OMNI, 54, 0, 127]); return d; }
export const syx = (...pairs) => [...HEAD, ...pairs, 0xf7];
const pair = {
  preset: (d) => [6, d[B.preset]], volume: (d) => [1, d[B.volume]], transpose: (d) => [4, (d[B.transpose] - 64) & 127], channel: (d) => [5, d[B.channel]],
  tune: (d) => { const v = (d[B.tune] - 128) & 255; return [2, v & 1, 3, v >> 1]; },
};
const KNOBS = ['channel', 'transpose', 'tune', 'volume', 'preset'];
const cc = (d, ctx, n, v) => [0xb0 | (d[B.remote] && d[B.channel] < 13 ? d[B.channel] : (ctx?.channel ?? 0) & 15), n, v];
const takeOver = (d) => syx(0, 1, ...KNOBS.flatMap((k) => pair[k](d)));
/** The messages of one setting. */
export function paramMsgs(key, d, ctx) {
  if (pair[key]) return [syx(0, 1, ...pair[key](d))];
  if (key === 'remote') return [d[B.remote] ? takeOver(d) : syx(0, 0)];
  if (key === 'split') return [syx(7, d[B.split])];
  if (key === 'mod') return [cc(d, ctx, 1, d[B.mod])];
  if (key === 'cc7') return [cc(d, ctx, 7, d[B.cc7])];
  return [];
}
export const allMsgs = (d, ctx) => { const e = Uint8Array.from(d); e[B.remote] = 1; return [takeOver(e), ...(plain(d) ? [] : paramMsgs('split', d)), ...paramMsgs('cc7', e, ctx), ...paramMsgs('mod', e, ctx)]; };

/** The preset it announces (8 pp), also inside the echo of our own message; null: another message. */
export function announced(raw) {
  const b = Array.from(raw);
  return b.length >= 9 && HEAD.every((x, i) => b[i] === x) && b[4] === 0 && b[5] === 1 && b[6] === 8 ? b[7] : null;
}
const panel = {
  key: 'settings', page: 'Settings', icon: '⚙', label: 'Proformance', size: SIZE, cols: 2, init, params: PARAMS, name: () => '', mainlib: false, generator: false,
  note: 'It cannot be read: the page starts from its values at power on and shows what was last sent from here. With its MIDI OUT connected, the page follows its PRESET knob.',
  sendParam: (p, _v, d, ctx) => paramMsgs(p.key, d, ctx),
  sendAll: { label: 'Send all', title: 'Take control and send every setting on the page', build: allMsgs },
  actions: [
    { label: 'Reset controllers', title: 'Stops the notes; pitch bend, pedals and MIDI volume go back to their start', run: async (api) => { await api.g.client.send(Uint8Array.from(syx(9, 0))); api.data[B.cc7] = 127; api.g.emit?.('object', 'settings'); } },
  ],
  receive(raw, d) {
    const p = announced(raw); if (p === null || p >= PRESETS.length || p === d[B.preset]) return null;
    const n = Uint8Array.from(d); n[B.preset] = p; return n;
  },
};

// ------------------------------------------------------------------ demo mode
export function simulate({ model = PLUS } = {}) {
  const st = { data: init() }, d = st.data; d[B.model] = model;
  const preset = (v) => { d[B.preset] = v; return [syx(0, 1, 8, v, 0, 0)]; };
  return {
    state: st,
    handle(m) {
      const b = Array.from(m), out = [];
      if (b[0] >= 0xb0 && b[0] < 0xc0 && (d[B.channel] === OMNI || (b[0] & 15) === d[B.channel])) { if (b[1] === 7) d[B.cc7] = b[2]; else if (b[1] === 1) d[B.mod] = b[2]; return out; }
      if (!HEAD.every((x, i) => b[i] === x)) return out;
      for (let i = 4; i + 1 < b.length - 1; i += 2) {
        const [k, v] = [b[i], b[i + 1]], on = d[B.remote], tune = (d[B.tune] - 128) & 255, setTune = (x) => { d[B.tune] = (x ^ 128) & 255; };
        if (k === 0) d[B.remote] = v ? 1 : 0;
        else if (on && k === 1) d[B.volume] = v;
        else if (on && k === 2) setTune(v ? tune | 1 : tune & 254);
        else if (on && k === 3) setTune((v << 1) | (tune & 1));
        else if (on && k === 4) d[B.transpose] = (v ^ 64);
        else if (on && k === 5) d[B.channel] = v < 13 ? v : OMNI;
        else if (on && k === 6) out.push(...preset(v));
        else if (k === 7) { if (v > 20 && v < 109) d[B.split] = v; } else if (k === 9) d[B.cc7] = 127;
      }
      return out;
    },
  };
}

function describe(b) {
  if (!HEAD.every((x, i) => b[i] === x)) return null;
  const p = announced(b); if (p !== null) return `Preset ${PRESETS[p] ?? p + 1} chosen`;
  const names = ['control', 'volume', 'tuning', 'tuning', 'transpose', 'channel', 'preset', 'split point', 'preset', 'reset'];
  return `Settings: ${[...new Set(b.slice(4, -1).filter((_, i) => i % 2 === 0).map((k) => names[k] ?? k))].join(', ')}`;
}

const def = {
  coverage: 'Everything its OS takes over MIDI: preset, volume, fine tune, transpose, MIDI channel, split point, taking over the front panel, modulation, MIDI volume and reset. It cannot be read, and its sounds cannot be edited. Checked against its own OS (three versions of the +) running in an emulator, not yet on a real Proformance; the unit without + is taken from a table in the OS of the +.',
  deviceId: false, identity: false,
  minGap: 20,
  unitSetup: [
    { name: 'MIDI CHANNEL', value: 'A channel, SPLIT or OMNI, not DEMO', where: 'MIDI CHANNEL knob', need: 'everything: on DEMO it takes no MIDI.', required: true },
    { name: 'PRESET', value: 'MIDI', where: 'PRESET knob', need: 'program changes from a keyboard; this page does without.' },
  ],
  describe, simulate: () => simulate(),
  objects: [panel],
  midiNotes: [
    'Notes with velocity, 21 to 108; pitch bend; pressure is ignored.',
    'CC 1 modulation, CC 7 volume, CC 64 sustain, CC 66 sostenuto, CC 67 soft. On a channel, not on OMNI: CC 79 resets the controllers, CC 123 to 127 stop the notes.',
    'CC 70 from 64 on: each note played becomes the split point, until it is below 64 again.',
    'Program changes 1 to 32 (15 without +), with the PRESET knob on MIDI.',
    'MIDI OUT repeats what it receives; notes above its 16 voices go to a second Proformance there.',
  ],
};
def._test = { simulate, allMsgs, paramMsgs, B, PLAIN, PLUS };
export default def;
