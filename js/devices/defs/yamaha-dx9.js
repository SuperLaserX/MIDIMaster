// Yamaha DX9: a 4-operator instrument that speaks the DX7's voice formats. Its firmware (YA3128,
// z:/firmwares/Yamaha/Yamaha-DX9-IG11470-YA3128.zip, Intel HEX, 16 KB at C000h) sends a voice as the DX7's
// single-voice bulk (F262: F0 43 00 00 01 1B + 155 bytes built at 0DCA) and its memory as the DX7's
// 32-voice bulk (F27A: F0 43 00 09 20 00 + 4096 bytes, 20 voices used), always on channel 1, and maps
// each of its parameters to a DX7 parameter number (table F0B9). Those are the DX7's operators 6 to 3
// (EG, R SCALE DEPTH, RATE SCALING, A MOD SENS., OUTPUT LEVEL, F COARSE, F FINE, OSC DETUNE) and
// ALGORITHM, FEEDBACK, OSC KEY SYNC, the LFO (no LFO KEY SYNC), P MOD SENS. and MIDDLE C. Everything
// else in the DX7 voice is kept but not used by the DX9. Built on the DX7 definition (yamaha-dx.js).
// Checked in an emulator of its OS (tools/yamaha/check_editor.mjs), not on a DX9 (docs/devices/yamaha-dx9.md).

import { buildDX } from './yamaha-dx.js';
import { DX7_FW, DX7_LABELS, DX7_HELP } from './yamaha-dx7.js';

// DX7 parameter numbers the DX9 uses (firmware table F0B9)
export const DX9_PARAMS = new Set([
  0, 1, 2, 3, 4, 5, 6, 7, 10, 13, 14, 16, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 31, 34, 35, 37, 39, 40, 41,
  42, 43, 44, 45, 46, 47, 48, 49, 52, 55, 56, 58, 60, 61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 73, 76, 77, 79, 81, 82, 83,
  134, 135, 136, 137, 138, 139, 140, 142, 143, 144,
]);

// The function settings: parameter changes group 3 (F0 43 1n 0C pp vv F7), numbers 41h-4Dh into RAM
// 15CAh-15D6h (receiver F59C, with SYS INFO AVAIL; the DX9 sends its own panel changes the same way, F088).
// Labels and value texts are the FUNCTION CONTROL screens of the DX9 itself (read from its LCD in the
// emulated OS: number buttons 1-5 and 11-18; ranges by stepping each to its ends).
const OFFON = [[0, 'OFF'], [1, 'ON']];
export const DX9_FUNCTIONS = [
  { num: 0x41, label: 'MASTER TUNE ADJ', max: 127, help: 'Number button 1. Set with the data entry slider on the DX9, which shows no number: 64 is the middle.' },
  { num: 0x42, label: 'POLY/MONO', max: 1, options: [[0, 'POLY MODE'], [1, 'MONO MODE']], help: 'Number button 2.' },
  { num: 0x43, label: 'P BEND RANGE', max: 12, help: 'Number button 3: pitch bend range in semitones.' },
  { num: 0x44, label: 'PORTA mode', max: 1, options: [[0, 'FULL TIME PORTA'], [1, 'FINGERED PORTA']], help: 'Number button 4. FINGERED PORTA only in MONO MODE (in POLY MODE the DX9 shows FULL TIME PORTA).' },
  { num: 0x45, label: 'PORTA TIME', max: 99, help: 'Number button 5.' },
  { num: 0x46, label: 'WHEEL RANGE', max: 99, group: 'Modulation wheel', help: 'Number button 11.' },
  { num: 0x47, label: 'WHEEL PITCH', max: 1, options: OFFON, group: 'Modulation wheel', help: 'Number button 12.' },
  { num: 0x48, label: 'WHEEL AMP', max: 1, options: OFFON, group: 'Modulation wheel', help: 'Number button 13.' },
  { num: 0x49, label: 'WHEEL EG B.', max: 1, options: OFFON, group: 'Modulation wheel', help: 'Number button 14: EG bias.' },
  { num: 0x4a, label: 'BREATH RANGE', max: 99, group: 'Breath controller', help: 'Number button 15.' },
  { num: 0x4b, label: 'BREATH PITCH', max: 1, options: OFFON, group: 'Breath controller', help: 'Number button 16.' },
  { num: 0x4c, label: 'BREATH AMP', max: 1, options: OFFON, group: 'Breath controller', help: 'Number button 17.' },
  { num: 0x4d, label: 'BREATH EG B.', max: 1, options: OFFON, group: 'Breath controller', help: 'Number button 18: EG bias.' },
];
const FN_INIT = new Uint8Array(16); FN_INIT[0x41 - 64] = 64;

const def = buildDX({
  id: 'yamaha-dx9',
  name: 'DX9',
  fw: DX7_FW,
  labels: DX7_LABELS,
  help: DX7_HELP,
  requests: false,
  functionParams: DX9_FUNCTIONS,
  functionGroup: 3,
  functionInit: FN_INIT,
  deviceIds: ['yamaha-dx7', 'yamaha-tx7'],
  prefer: () => 0.7,
  bankNote: 'The DX9 uses voices 1-20 of the 32.',
  unitSetup: [
    { name: 'SYS INFO', value: 'AVAIL', where: 'FUNCTION, button 6 (again for the next page)', need: 'everything this editor reads and sends.', required: true },
    { name: 'MEM. PROTECT', value: 'off', where: 'FUNCTION, button 20', need: 'sending the 32-voice bank.' },
  ],
  coverage: 'Edits the DX9\'s voices and its 32-voice bank. The voices are in the DX7 voice format it uses over MIDI (single voices and the 32-voice bank, on MIDI channel 1), with the settings the DX9 has marked (DX7 operators 6-3, algorithm, feedback, LFO, sensitivities, transpose); the other DX7 settings are kept. Names and displays are the DX7\'s (the DX9 uses the same words); its ALGORITHM 1-8 are shown as the DX7 algorithms they are. The function settings (master tune, poly/mono, pitch bend, portamento, wheel and breath) are on the Function page. The DX9 takes voices, banks and single changes on its MIDI CH with SYS INFO AVAIL on; it cannot be asked for its data. Checked against the DX9\'s own software running in an emulator, not yet on a real DX9.',
  notes: {
    voice: 'The DX9 keeps its four operators in the DX7 voice\'s OP6-OP3 and leaves the rest unused; parameters it does not use are marked in their help. It sends and receives voices on MIDI channel 1.',
    function: 'The DX9 cannot report its function settings, so these are the editor\'s own values, sent one by one as you change them. Changes made on the DX9\'s panel show up here while SYS INFO AVAIL is on.',
  },
  // the DX9 keeps no voice names: it sends each voice named "DX9." with its number and spaces (F36B); the name
  // stays with the editor's copy and its files
  voiceName: { send: false, help: 'The DX9 keeps no names (it sends "DX9." and the voice number): the name stays with the editor and its files' },
  // the Generator page: the DX7 settings the DX9 does not use are left alone, algorithms only its eight
  generator: {
    exclude: (p) => p.vced !== undefined && p.vced < 145 && !DX9_PARAMS.has(p.vced),
    range: (p) => (p.key === 'als' ? { values: DX9_ALGS } : null),
  },
});

// Program changes select a voice only in MEMORY SELECT mode (C4E2: as number buttons 1-20, 20 and up = 20),
// so Play first presses MEMORY SELECT over MIDI (group 3 number 7, value 7Fh: the panel buttons 0-1Bh, F5C7).
{
  const v = def.objects[0];
  v.slots.recall = (_b, i, ctx) => { const c = (ctx?.channel ?? 0) & 15; return [[0xf0, 0x43, 0x10 | c, 0x0c, 0x07, 0x7f, 0xf7], [0xc0 | c, Math.min(i, 19)]]; };
  // The DX9 sends no F7 at all: its voice and 32-voice dumps end with the checksum (F231 / F299), its
  // parameter changes with the value (F040); if such a message arrives, the editor completes it.
  for (const o of def.objects) {
    const recv = o.receive;
    o.receive = (raw, d, ctx) => recv(unterminated(raw) ? Uint8Array.from([...raw, 0xf7]) : raw, d, ctx);
  }
  // MIDDLE C: the DX9's range is C2-C4 (its receiver F727 takes value - 12, meant to clamp it to 0-24).
  // Its clamp (F72C-F730) loads the wrong register: a whole voice with MIDDLE C C4 or higher arrives with
  // LFO WAVE TRIANGLE and P MOD SENS. 3. After such a voice the editor sends those two again.
  const mc = v.params.find((p) => p.offset === 144);
  Object.assign(mc, {
    min: 12, max: 36, options: mc.options.filter(([x]) => x >= 12 && x <= 36),
    help: `${mc.help || ''} The DX9's range is C2-C4. A voice with MIDDLE C at C4 loses its LFO WAVE and P MOD SENS. when the DX9 receives it whole (a DX9 fault): the editor sends those two again after it; in a 32-voice bank the DX9 changes them.`.trim(),
  });
  const build = v.sendAll.build;
  v.sendAll = { ...v.sendAll, build: (d, ctx) => [...build(d, ctx), ...(d[144] >= 36 ? [142, 143].map((n) => [0xf0, 0x43, 0x10 | ((ctx?.channel ?? 0) & 15), 0x01, n - 128, d[n], 0xf7]) : [])] };
}
function unterminated(raw) {
  if (!raw || raw[0] !== 0xf0 || raw[1] !== 0x43 || raw.at(-1) === 0xf7) return false;
  if ((raw[2] & 0xf0) === 0x10) return raw.length === 6;
  return (raw[3] === 0 && raw.length === 6 + 155 + 1) || (raw[3] === 9 && raw.length === 6 + 4096 + 1);
}

for (const p of def.objects[0].params) {
  if (p.vced !== undefined && p.vced < 145 && !DX9_PARAMS.has(p.vced)) p.help = `Not used by the DX9 (kept as it is). ${p.help || ''}`.trim();
}

// The DX9's ALGORITHM 1-8 are these DX7 algorithms (table D0D4: the sender F34A converts, the receivers
// F576 / F6B2 look the received number up in it; a DX7 voice on another algorithm has no DX9 algorithm).
export const DX9_ALGS = [0, 13, 7, 6, 4, 21, 30, 31];
{
  const v = def.objects[0];
  const als = v.params.find((p) => p.key === 'als');
  als.options = [...DX9_ALGS.map((a, i) => [a, `${i + 1} (DX7 ${a + 1})`]),
    ...Array.from({ length: 32 }, (_, a) => a).filter((a) => !DX9_ALGS.includes(a)).map((a) => [a, `DX7 ${a + 1} (no DX9 algorithm)`])];
  als.help = 'ALGORITHM 1-8: the DX9 keeps its algorithm as one of eight DX7 algorithms; the others are DX7-only.';
  const card = v.groupInfo.Algorithm;
  card.note = `${card.note} The DX9 has eight of them: DX7 ${DX9_ALGS.map((a) => a + 1).join(', ')} are its ALGORITHM 1-8.`;
  // the Algorithm tab offers its eight, by the DX9's numbers
  v.galleries = v.galleries.map((gal) => ({
    ...gal, choosable: (a) => DX9_ALGS.includes(a), label: (a) => `Algorithm ${DX9_ALGS.indexOf(a) + 1} (DX7 ${a + 1})`,
    note: `${gal.note} The DX9's ALGORITHM 1-8 are these eight DX7 algorithms.`,
  }));
}

export default def;
