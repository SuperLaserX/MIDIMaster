// Dreadbox / Polyend Medusa (2018): three analog and three digital oscillators, noise, an analog filter, five envelopes, five
// LFOs, a wavetable memory, a three-operator FM mode (DFM) and a 64-step sequencer whose steps can change any setting.
// 128 programs, each a sound and a sequence. Everything here comes from its own OS 4.0.1 (a plain Cortex-M4 program), run in
// tools/polyend/medusa_emu.py. docs/devices/polyend-medusa.md.
//
// MIDI: 90 controllers change the sound that plays; a program change loads a sound and its sequence (0-63 bank A, 64-127 bank
// B). It has no SysEx. USB HID (polyend-medusa-link.js): reads and stores sounds, sequences and wavetables exactly.
import * as X from './polyend-medusa-protocol.js';
import * as S from './polyend-medusa-sound.js';
import { ready, linkAvailable } from './polyend-medusa-link.js';
import { FILES, readLibraryFile, completeDump, linkPage, putBack, replace, askStore } from './polyend-medusa-library.js';
import { toCommon, fromCommon } from './polyend-medusa-translate.js';

const ch = (ctx) => ctx?.channel ?? 0;
const cc = (ctx, n, v) => [0xb0 | ch(ctx), n, v];
const program = (ctx, bank, i) => [0xc0 | ch(ctx), 64 * bank + i];
const messageOf = (f, d, ctx) => { if (f.cc == null) return null; const v = S.ccValue(f, f.read(d), d); return v == null ? null : cc(ctx, f.cc, v); };
/** Every controller of a sound; the one for the three positions only where they are the same. */
export const allControllers = (d, ctx) => S.FIELDS.filter((f) => !f.alias || (S.FIELD.get('pos1').read(d) === S.FIELD.get('pos2').read(d) && S.FIELD.get('pos1').read(d) === S.FIELD.get('pos3').read(d))).map((f) => messageOf(f, d, ctx)).filter(Boolean);
export const receive = (raw, d) => {
  if ((raw[0] & 0xf0) !== 0xb0) return null;
  const f = S.BY_CC.get(raw[1]); if (!f) return null;
  const o = Uint8Array.from(d); f.write(o, S.fromCc(f, raw[2], d)); return o;
};

const BANKS = [[0, 'Bank A'], [1, 'Bank B']];
/** The slots of one kind of memory; the unit has no names. */
const editors = new WeakMap(), pending = new WeakMap(); // an editor's data -> the editor; an editor -> its store under way
const editorOf = (ctx) => (ctx?.data ? editors.get(ctx.data) ?? null : null);
const start = async (g, area, place, data) => !(await replace(g, await ready(g), [{ area, place, data }])).length;
const slots = (label, what, area, prepare, check) => ({
  label, banks: BANKS, count: X.PLACES, slotLabel: X.placeName, scannable: () => false, needs: 'link', recallNeeds: 'pc', storeNeeds: 'link', writable: () => true,
  recall: (b, i, ctx) => [program(ctx, b, i)],
  fetch: async ({ g }, b, i) => { const L = await ready(g); return prepare(await L.work(({ read }) => read(area + b, i))); },
  storeQuestion: (b, i) => `Store this ${what} in ${X.placeName(b, i)}? It replaces the ${what} there, which is read first and kept in the Branch Library. The Medusa then plays this one: save your changes on the Medusa first.`,
  // the pages have asked; store starts the work over USB, stored waits for its result (or tries once more)
  store: (b, i, ctx, d) => { const g = editorOf(ctx); if (g) { const p = start(g, area + b, i, check(d)); p.catch((err) => { if (err.code !== 'none') g.error(err, 'Store'); }); pending.set(g, p); } return []; },
  stored: ({ g }, b, i, d) => { const p = pending.get(g) ?? start(g, area + b, i, check(d)); pending.delete(g); return p; },
  note: () => 'Edit reads a place over USB and Store writes it; both also make it what the Medusa plays. Play loads the sound and its sequence with a program change.',
});
const sound = {
  key: 'sound', page: 'Sound', icon: '◆', label: 'Sound', size: X.SOUND_BYTES, init: S.initSound, params: S.PARAMS, cols: 3, name: () => '',
  layout: [...new Set(S.FIELDS.map((f) => f.group))].map((group) => ({ group })),
  note: 'Changes play at once by MIDI, in 128 steps. On and Off of the envelopes and LFOs, the wavetable, its single positions and the pad settings go to the Medusa only with Store, over USB.',
  sendParam: (p, _v, d, ctx) => messageOf(p.field, d, ctx), receive,
  sendAll: { memory: false, label: 'Send to the Medusa', title: 'Every setting that MIDI reaches, into the sound playing. Nothing is stored.', build: allControllers },
  slots: slots('Sounds', 'sound', X.AREA.sound, (d) => d, S.soundBytes),
  toCommon, fromCommon, generator: { exclude: ['Pads and controllers'] },
};
const sequence = {
  key: 'sequence', mainlib: false, generator: false, page: 'Sequence', icon: '▦', label: 'Sequence', size: S.SEQUENCE_SIZE, init: S.initSequence, params: S.SEQUENCE_PARAMS, cols: 4, name: () => '', needs: 'link', notLive: true,
  layout: [{ group: 'Sequence' }, { group: 'Steps' }, { group: 'Lanes' }],
  groupInfo: { Steps: S.SEQUENCE_GRID, Lanes: { note: 'Eight of the settings that the steps can change. A read sequence shows the ones it uses most.' } },
  note: 'Works over USB: Edit in the list reads a sequence, Store writes it. The sequence belongs to the sound in the same place.',
  slots: slots('Sequences', 'sequence', X.AREA.sequence, S.withLanes, S.sequenceBytes),
};

// ------------------------------------------------------------------ wavetables: 64 of 30 cycles of 256 samples
const CYCLE = 256, CYCLES = 30;
export function tableBytes(table) { const d = new Uint8Array(X.WAVETABLE_BYTES), v = new DataView(d.buffer); table.frames.slice(0, CYCLES).forEach((f, k) => f.forEach((x, i) => v.setInt16(2 * (k * CYCLE + i), Math.max(-32768, Math.min(32767, Math.round(x * 32768))), true))); return d; }
export function bytesTable(d, name = 'Medusa wavetable') { const v = new DataView(d.buffer, d.byteOffset, d.byteLength); return { name, frameLength: CYCLE, frames: Array.from({ length: CYCLES }, (_, k) => Float32Array.from({ length: CYCLE }, (_x, i) => v.getInt16(2 * (k * CYCLE + i), true) / 32768)) }; }
const wavetables = {
  page: 'Wavetables', frameLength: CYCLE, frames: CYCLES, depth: 16, names: null, needs: 'link',
  note: '64 wavetables of 30 waves, for the digital oscillators. Over USB.', help: 'Send reads the wavetable that is there first and keeps it in the Branch Library. A read or a send also makes that wavetable the one the sound plays.',
  slots: Array.from({ length: X.PLACES }, (_, i) => ({ id: i, label: `Wavetable ${i + 1}` })),
  toDevice: (table) => tableBytes(table), fromDevice: (d) => bytesTable(d),
  read: async (g, slot = 0) => { const L = await ready(g); return bytesTable(await L.work(({ read }) => read(X.AREA.wavetable, slot)), `Wavetable ${slot + 1}`); },
  send: async (g, table, slot = 0) => { if (await askStore(`this table as wavetable ${slot + 1}`)) await putBack(g, [{ area: X.AREA.wavetable, place: slot, data: tableBytes(table) }]); },
  files: [{ ext: '.polyend', label: 'Medusa wavetables', read: (buf) => (X.readFile(new Uint8Array(buf)) ?? []).filter((p) => p.area === X.AREA.wavetable).map((p) => bytesTable(p.data, `Wavetable ${p.place + 1}`)),
    write: (table, { slot = 0 } = {}) => X.writeFile([{ area: X.AREA.wavetable, place: slot, data: tableBytes(table) }]) }],
};

// ------------------------------------------------------------------ demo: a Medusa that listens to MIDI
function simulate() {
  const st = { sound: S.initSound(), program: 0 };
  return { state: st, handle(b) { if ((b[0] & 0xf0) === 0xb0) st.sound = receive(b, st.sound) ?? st.sound; else if ((b[0] & 0xf0) === 0xc0) st.program = b[1]; return null; } };
}

const OTHER = { 1: 'mod wheel', 64: 'sustain', 120: 'sound off', 123: 'notes off' };
const can = () => ['cc', 'pc', 'notes', 'bend', 'aftertouch', ...(linkAvailable() ? ['link'] : [])];
const USB = /medusa/i;

export default {
  simulate,
  unitSetup: [
    { name: 'Channel In', value: 'All, or the channel used here', where: 'CONFIG, MIDI', need: 'everything that goes by MIDI.', required: true, more: 'With Chan. per Voice each voice listens to a channel of its own.' },
    { name: 'CC In', value: 'USB, DIN or USB + DIN', where: 'CONFIG, MIDI', need: 'live changes and program changes.', required: true, more: 'It must include the connection you use.' },
    { name: 'CC Out', value: 'USB, DIN or USB + DIN', where: 'CONFIG, MIDI', need: 'showing the Medusa\'s knobs here.' },
    { name: 'Channel Out', value: 'A channel, not OFF', where: 'CONFIG, MIDI', need: 'showing the Medusa\'s knobs here.' },
  ],
  coverage: 'Edits every setting of a sound: live by MIDI where the Medusa has a controller, the others with Store. Over USB (Chrome, Edge or the desktop app): reads and stores the 128 sounds, the 128 sequences with the changes of their steps, and the 64 wavetables; reads and writes Polyend\'s .polyend files. Checked with its own OS 4.0.1 in an emulator, not on hardware.',
  deviceId: false, minGap: 1, speedTest: { only: true },
  ports: { input: USB, output: USB },
  link: ({ output }) => (USB.test(output) ? { key: 'usb', label: 'USB', can: can(), note: 'MIDI plays changes. Sounds, sequences and wavetables are read and stored over the USB page.' } : { key: 'din', label: 'MIDI', can: can(), note: 'Live changes and program choice. Reading and storing need USB: see the USB page.' }),
  linkNeeds: { link: 'USB, and Chrome, Edge or the desktop app', reply: 'a message the Medusa does not have', sysex: 'a message the Medusa does not have' },
  status: (g) => { if (g.objectData) editors.set(g.objectData, g); return []; },
  recognise: () => false, isOwn: () => false,
  describe: (raw) => {
    if ((raw?.[0] & 0xf0) !== 0xb0) return null;
    const f = S.BY_CC.get(raw[1]); if (!f) return OTHER[raw[1]] ? `Medusa ${OTHER[raw[1]]} ${raw[2]}` : null;
    return `Medusa ${f.group} ${f.label} ${f.text(S.fromCc(f, raw[2]))}`;
  },
  libraryItems: (msgs) => msgs.map((m, i) => ({ key: String(i), label: `Message ${i + 1}`, name: '', msgs: [m] })),
  files: FILES, readFile: readLibraryFile, completeDump, completeDumpTitle: 'Both banks and the wavetables, over USB',
  wavetables,
  pages: [{ key: 'link', label: 'USB', icon: '⇄', view: linkPage }],
  objects: [sound, sequence],
};
