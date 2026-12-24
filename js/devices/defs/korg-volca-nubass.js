// Korg volca nubass (firmware 1.07): Nutube bass synthesizer with a 16-step sequencer. MIDI IN only: no MIDI OUT, no
// USB. Everything here comes from the 1.07 update (z:/firmwares/korg/volca nubass/volca_nubass_updater_0107.zip: an
// audio file, FSK, decoded to an STM32F4 image; re/korg/nubass) and Korg's MIDI implementation (2026.07.06) and
// owner's manual; docs/devices/korg-volca-nubass.md. Korg made no editor or librarian for it.
//
// What the receiver takes (parser 0x0800CB7C, channel messages 0x0800CA98, SysEx 0x0800C614):
// - with "MIDI RX Short Message" On (global setting 7) and on the channel set at power-on (MEMORY + step 1-16):
//   notes 0-127 (four held, the last plays), CC 40-50 (the eleven knobs below; the value x 32 inside), CC 120 and
//   123-127 (notes off), pitch bend (+-2 semitones, not in Korg's chart), F2 song position (with Clock Src Auto);
// - with "MIDI Clock Src" Auto (global setting 6): F8 clock, FA start, FB continue, FC stop; FE always;
// - SysEx (none in Korg's documents; Korg ID 42, model 00 01 4F, channel 3g as set at power-on): 4C writes a
//   pattern into memory 1-16 and saves it (korg-volca-nubass-pattern.js); 40 (the current pattern) is taken and
//   acknowledged but 1.07 never uses it; the dump requests 10 / 1C, the identity request and Korg's search device
//   would answer on a MIDI OUT the unit does not have. Program change, aftertouch and the global settings: none.
// Checked against the 1.07 image run in an emulator (Unicorn; re/korg/nubass/tools/emu.py): every message the
// editor sends, tests/korg-volca-nubass.vectors.json.

import * as P from './korg-volca-nubass-pattern.js';
import { withFirmware } from './firmware-presets.js';
import { soundTranslator, patternTranslator, pitchCents, ccForCents } from './korg-volca-nubass-translate.js';

const ch = (ctx) => (ctx?.channel ?? 0) & 15;
const SOUND_SIZE = 11;
const HELP = [
  'VTO PITCH: the oscillator\'s pitch, an octave either way (the cents each value sets come from the firmware).',
  'SATURATION: how hard the Nutube sub-oscillator is driven.',
  'LEVEL: the sub-oscillator\'s level.',
  'CUTOFF: the filter\'s cutoff frequency.',
  'PEAK: the resonance around the cutoff.',
  'ATTACK: how fast the EG rises (the panel knob; FUNC + this knob is LFO RATE).',
  'DECAY: how fast the EG falls after its peak or at note off.',
  'EG INT: how far the EG moves the cutoff (FUNC + this knob is LFO INT).',
  'ACCENT: how much an accented step adds to the level and EG INT.',
  'LFO RATE: the LFO\'s speed (FUNC + ATTACK on the panel).',
  'LFO INT: the LFO\'s depth on its target (FUNC + EG INT on the panel; the target is FUNC + steps 3-5).',
];
const GROUP = ['VTO', 'VTO', 'VTO', 'VCF', 'VCF', 'VCF', 'VCF', 'VCF', 'VCF', 'LFO', 'LFO'];
const signed = (c) => `${c > 0 ? '+' : ''}${c} cents`;
export const SOUND_PARAMS = P.KNOBS.map(([label], i) => ({
  key: `cc${P.CC_FIRST + i}`, label, group: GROUP[i], offset: i, size: 1, min: 0, max: 127, cc: P.CC_FIRST + i, control: 'knob', help: `${HELP[i]} CC ${P.CC_FIRST + i}.`,
  ...(i === 0 ? { format: (v) => signed(pitchCents(v)), parse: (t) => { const c = parseFloat(String(t).replace(/[^0-9.+-]/g, '')); return Number.isFinite(c) ? ccForCents(c) : null; } } : {}),
}));
// knobs left at the panel's middle (PITCH at 0 cents), the LFO off
export const initSound = () => Uint8Array.from([64, 0, 64, 64, 0, 0, 64, 64, 64, 64, 0]);
const ccMsgs = (d, ctx) => SOUND_PARAMS.map((p) => [0xb0 | ch(ctx), p.cc, d[p.offset] & 0x7f]);

// the pattern memory the Pattern page sends to and exports for (1-16)
const unit = { memory: 0 };

// ------------------------------------------------------------------ demo mode: a nubass in memory, as 1.07 acts
export function simulate(o = {}) {
  const st = {
    channel: o.channel ?? 0, rxShort: o.rxShort ?? true, clockAuto: o.clockAuto ?? true,
    knobs: initSound(), held: [], bend: 0, position: 0, playing: false, clocks: 0,
    patterns: Array.from({ length: 16 }, (_, n) => P.demoPattern(n)), current: P.demoPattern(0), buffer40: null,
    panel: Uint8Array.from(P.PANEL_DEFAULT), saved: 0,
  };
  // after FUNC + MEMORY at power-on memory 1 holds the panel's defaults too (0x080125F8)
  st.patterns[0].set(st.panel.slice(0, 4), P.O.panel); st.patterns[0].set(st.panel.slice(4, 8), P.O.panel + 6);
  return {
    state: st,
    handle(b) {
      const s = b[0];
      if (s === 0xf8) { if (st.clockAuto) st.clocks++; return null; }
      if (s === 0xfa || s === 0xfb) { if (st.clockAuto) { st.playing = true; if (s === 0xfa) st.position = 0; } return null; }
      if (s === 0xfc) { if (st.clockAuto) st.playing = false; return null; }
      if (s === 0xf0) {
        const m = P.parse(b);
        if (!m || m.ch !== st.channel) return null;
        if (m.fn === 0x4c && m.data && m.n < 16) {
          const d = Uint8Array.from(m.data);
          // memory 1 keeps the panel's own LFO RATE, LFO INT, SWING and switches (0x08013C78)
          if (m.n === 0) { d.set(st.panel.slice(0, 4), P.O.panel); d.set(st.panel.slice(4, 8), P.O.panel + 6); }
          st.patterns[m.n] = d;
          st.saved++;
        } else if (m.fn === 0x40 && m.data) st.buffer40 = m.data; // taken, never used (1.07)
        return null; // the answers (ACK 23, dumps) would go out of a MIDI OUT the unit does not have
      }
      if (s === 0xf2) { if (st.rxShort && st.clockAuto) st.position = b[2] & 15; return null; }
      if (s >= 0xf0 || !st.rxShort || (s & 15) !== st.channel) return null;
      const kind = s & 0xf0;
      if (kind === 0x90 && b[2]) { if (!st.held.includes(b[1]) && st.held.length < 4) st.held.push(b[1]); }
      else if (kind === 0x80 || kind === 0x90) st.held = st.held.filter((n) => n !== b[1]);
      else if (kind === 0xe0) { const v = b[1] | (b[2] << 7); st.bend = v === 0x3fff ? 512 : (v - 0x2000) >> 4; }
      else if (kind === 0xb0) {
        if (b[1] >= P.CC_FIRST && b[1] < P.CC_FIRST + SOUND_SIZE) st.knobs[b[1] - P.CC_FIRST] = b[2];
        else if (b[1] === 120 || b[1] >= 123) st.held = [];
      }
      return null;
    },
  };
}

// ------------------------------------------------------------------ connection: MIDI IN only
const CAN = ['sysex', 'cc', 'notes', 'bend'];
function link({ output = '' } = {}) {
  return { key: 'din', label: `MIDI IN ("${output}")`, short: 'MIDI IN', can: CAN, note: 'The volca nubass has a MIDI IN only: the editor sends, nothing comes back.' };
}

// ------------------------------------------------------------------ messages shown by name
const isOwn = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x42 && (raw[2] & 0xf0) === 0x30 && raw[3] === 0 && raw[4] === 1 && raw[5] === 0x4f;
function describe(raw) {
  if (!raw?.length) return null;
  if ((raw[0] & 0xf0) === 0xb0 && raw[1] >= P.CC_FIRST && raw[1] < P.CC_FIRST + SOUND_SIZE) {
    const i = raw[1] - P.CC_FIRST;
    return `volca nubass ${P.KNOBS[i][1]} ${i === 0 ? signed(pitchCents(raw[2])) : raw[2]}`;
  }
  if (raw[0] === 0xf0 && raw[1] === 0x42 && raw[2] === 0x50 && raw[3] === 0) return 'Korg search device (the nubass cannot answer)';
  if (!isOwn(raw)) return null;
  const m = P.parse(raw);
  if (m.fn === 0x4c && m.data) return `volca nubass pattern dump to memory ${m.n + 1}${m.n > 15 ? ' (no such memory: ignored)' : ' (written and saved)'}`;
  if (m.fn === 0x40 && m.data) return 'volca nubass current pattern dump (1.07 takes it but does not use it)';
  if (m.fn === 0x10) return 'volca nubass current pattern request (no MIDI OUT to answer)';
  if (m.fn === 0x1c) return `volca nubass pattern ${m.n + 1} request (no MIDI OUT to answer)`;
  return `volca nubass SysEx ${m.fn.toString(16).toUpperCase()}h (not taken: wrong length or function)`;
}
function libraryItems(msgs) {
  return msgs.map((m, i) => {
    const x = isOwn(m) ? P.parse(m) : null;
    if (x?.data && P.isPattern(x.data)) {
      const label = x.fn === 0x4c ? `Pattern ${x.n + 1}` : 'Current pattern';
      return { key: String(i), label, name: '', object: 'pattern', data: x.data, msgs: [m] };
    }
    return { key: String(i), label: `Message ${i + 1}`, name: '', msgs: [m] };
  });
}

// ------------------------------------------------------------------ objects
const SOUND_TR = soundTranslator();
const PATTERN_TR = patternTranslator(P.initPattern);
const memoryOptions = () => Array.from({ length: 16 }, (_, n) => [n, `Memory ${n + 1}`]);
const writeQuestion = (n) => `Write this pattern into memory ${n + 1} of the volca nubass? It is saved at once and replaces the pattern there, which cannot be read back first (the nubass has no MIDI OUT). Memory 1 keeps the panel's own LFO, SWING and switch settings.`;

const soundObject = {
  key: 'sound', page: 'Knobs', icon: '◉', label: 'Knobs', size: SOUND_SIZE, cols: 3,
  init: initSound, params: SOUND_PARAMS,
  layout: [{ group: 'VTO' }, { group: 'VCF' }, { group: 'LFO' }],
  name: () => '',
  note: 'The eleven knobs MIDI reaches, sent as CCs. The nubass cannot send its knobs back, so this shows what the editor last sent. It takes them with MIDI RX Short Message on (FUNC + step 7 at power-on) and on the channel chosen at power-on (MEMORY + step 1-16).',
  sendParam: (p, v, d, ctx) => [0xb0 | ch(ctx), p.cc, v & 0x7f],
  sendAll: { label: 'Send the knobs', build: ccMsgs },
  actions: [
    { label: 'Play', title: 'Start the nubass\'s sequencer from step 1 (MIDI Start; with MIDI Clock Src at Auto, as shipped)', run: (api) => api.send([0xfa]) },
    { label: 'Continue', title: 'Carry on from where the sequencer stopped (MIDI Continue)', run: (api) => api.send([0xfb]) },
    { label: 'Stop', title: 'Stop the sequencer (MIDI Stop)', run: (api) => api.send([0xfc]) },
  ],
  toCommon: (d) => SOUND_TR.toCommon(d),
  fromCommon: (c, base) => SOUND_TR.fromCommon(c, base),
};

const patternParams = P.patternParams();
const patternObject = {
  key: 'pattern', page: 'Pattern', icon: '▤', label: 'Pattern', size: P.SIZE, needs: 'sysex', notLive: true, cols: 4,
  init: P.initPattern, params: patternParams,
  name: () => '',
  layout: [{ group: 'Steps', wide: true }, { group: 'Motion', wide: true }, { group: 'Panel memory' }, { group: 'Raw bytes', wide: true }],
  groupInfo: {
    Steps: { wide: true, pattern: P.stepsGrid },
    Motion: { wide: true, pattern: P.motionGrid, note: 'Four values a step for each knob that has motion (— for none). The order is the firmware\'s.' },
    'Panel memory': { note: 'Memory 1 also keeps the panel\'s LFO RATE, LFO INT, SWING and FUNC switches. The nubass puts its own back when a pattern arrives, so these only show what a file holds.' },
    'Raw bytes': { table: true, note: 'Bytes set with another value, and bytes no 1.07 code reads: kept as they are.' },
  },
  target: { label: 'Memory', title: 'The pattern memory (1-16) Send writes', options: memoryOptions, value: () => unit.memory, set: (v) => { unit.memory = Number(v); } },
  note: 'A pattern goes to the nubass as a whole into one of its 16 memories, and is saved there at once. The nubass cannot send its patterns, so the editor starts from an empty pattern or a factory one. Not checked on a unit: checked against the 1.07 firmware in an emulator.',
  sendAll: { label: 'Send to the memory', needs: 'sysex', title: 'Write the pattern into the memory chosen above (saved at once)', question: () => writeQuestion(unit.memory), build: (d, ctx) => P.msg.pattern(ch(ctx), unit.memory, d) },
  actions: [
    {
      label: 'Factory pattern…', title: 'Load one of the 16 patterns the nubass ships with (what FUNC + MEMORY at power-on restores)',
      run: async (api) => {
        const empty = P.factoryEmpty();
        const pick = await api.form('Factory pattern', [{ key: 'n', label: 'Pattern', type: 'select', value: '0', options: Array.from({ length: 16 }, (_, n) => ({ value: String(n), label: `${n + 1}${empty.includes(n) ? ' (empty)' : ''}` })) }], 'Load');
        if (pick) api.setData(P.factoryPattern(Number(pick.n)));
      },
    },
    { label: 'Clear', title: 'An empty pattern, as CLEAR ALL leaves it (FUNC + step 16)', run: (api) => api.setData(P.initPattern()) },
  ],
  toSyx: (d, ctx) => P.msg.pattern(ch(ctx), unit.memory, d),
  fromSyx: (msgs) => { for (const m of msgs) { const x = isOwn(m) ? P.parse(m) : null; if (x?.data && P.isPattern(x.data)) return x.data; } return null; },
  toCommon: (d) => PATTERN_TR.toCommon(d),
  fromCommon: (c, base) => PATTERN_TR.fromCommon(c, base),
};

const def = {
  simulate,
  unitSetup: [
    { name: 'MIDI RX ShortMessage', value: 'On', where: 'Switch on holding FUNC, step 7, then REC to save', need: 'everything this editor plays.', required: true, more: 'On from the factory.' },
    { name: 'MIDI Clock Src', value: 'Auto', where: 'Switch on holding FUNC, step 6, then REC to save', need: 'Start, Stop and tempo from here.', more: 'Auto from the factory.' },
  ],
  coverage: 'Plays the volca nubass\'s eleven MIDI knobs (CC 40-50) and its sequencer\'s start and stop, and edits its patterns (steps, notes, transpose, accents, slides, motion of every knob) and writes them into its 16 memories. The nubass has no MIDI OUT: nothing is read back, and its global settings and channel are set on the unit at power-on.',
  // no def.sysex: the SysEx channel (3g) is the MIDI channel, so there is no device ID to show
  minGap: 20,
  link,
  linkNeeds: { reply: 'a MIDI OUT, which the volca nubass does not have', pc: 'program changes, which the volca nubass does not take' },
  ports: { output: /nubass/i },
  isOwn,
  recognise: (raw) => isOwn(raw) && !!P.parse(raw)?.data,
  sendQuestion: (msgs) => {
    const n = msgs.map((m) => (isOwn(m) ? P.parse(m) : null)).filter((x) => x?.fn === 0x4c && x.data).map((x) => x.n + 1);
    return n.length ? `This writes pattern memory ${n.join(', ')} of the volca nubass, saved at once; what is there now cannot be read back first.` : null;
  },
  deviceIds: ['korg-volca-nubass'],
  describe,
  libraryItems,
  objects: [soundObject, patternObject],
};

export default withFirmware(def, P.firmware, ['pattern']);

export const _test = { link, unit, isOwn, CAN, ccMsgs };
