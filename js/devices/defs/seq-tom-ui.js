// What the TOM's Patterns and Songs pages share: the program memory they edit (g.objectData.memory, the 'memory'
// object of seq-tom.js), its Get / Send (the program dump: the unit restarts after a load), the RAM installed (a
// device setting: the dump does not say it) and the memory left. The pages change the memory here and send it when
// asked; nothing goes to the unit before that.
import { h, toast, confirmDialog } from '../../core/ui/dom.js';
import { sendOut, loadObject, objectApi } from '../generic/objects.js';
import { bankUndo } from './seq-memory-undo.js';
import * as D from './seq-tom-data.js';
import { sendProblem, ramOf, mixOf, initMix } from './seq-tom.js';

export const memObject = (g) => g.def.objects.find((o) => o.key === 'memory');
export const memoryOf = (g) => g.objectData.memory || (g.objectData.memory = D.emptyMemory());
/** Store a changed memory (the 'object' event redraws the pages). */
export const setMemory = (g, mem) => g.setObjectData('memory', mem);
/** Undo and Redo of a page (kind: 'patterns' or 'songs'; st.n: the one shown). */
export const memoryUndo = (g, kind, st) => bankUndo(g, kind, st, { get: () => memoryOf(g), set: (m) => setMemory(g, m), parse: D.parseMemory });
export const pp2 = D.pp2;
export const ramKB = (g) => ramOf(g.ctx ?? { settings: g.host?.device?.value });
/** The settings a new note takes: the sound's instrument settings as the Instruments page holds them (a TOM records
 *  a pad or key with its sound's tuning, volume and pan). */
export const noteDefaults = (g, s) => mixOf(g.objectData.mix || initMix(), Math.min(s, 14));

export async function getMemory(g) {
  const obj = memObject(g);
  try {
    g.setBusy?.(1, 'Reading the TOM\'s patterns and songs');
    await loadObject(g, obj, objectApi(g, obj));
    toast('Patterns and songs received', 'good', 1500);
  } catch (err) { g.error(err, 'Patterns and songs'); } finally { g.setBusy?.(0); }
}

export async function sendMemory(g) {
  const mem = memoryOf(g), why = sendProblem(mem, ramKB(g));
  if (why) { toast(`${why} Not sent.`, 'warn', 6000); return; }
  if (!(await confirmDialog('Send all patterns and songs', 'Send every pattern and song to the TOM? They replace all of its patterns and songs; it restarts when the load ends. Stop it first.', 'Send'))) return;
  sendOut(g, [D.dumpFrame(mem)]);
  toast('Sent: the TOM restarts with these patterns and songs.', 'good', 4000);
}

/** The RAM installed: a list in the page head, kept in the device settings. */
export function ramPicker(g, onChange) {
  const kb = ramKB(g);
  return h('label.row', { title: 'RAM installed in the TOM: 8 KB from the factory, up to 32 KB with Model 871 chips. The TOM does not report it; it sets how much the editor lets you send.' },
    h('span.muted', 'RAM'),
    h('select', {
      onchange: (ev) => { g.host?.device?.update?.({ tomRamKB: Number(ev.target.value) }); onChange?.(); },
    }, D.RAM_KB.map((k) => h('option', { value: String(k), selected: k === kb }, `${k} KB`))));
}

/** The Get / Send buttons and the memory left, for a page head. */
export function memoryButtons(g, onChange) {
  const mem = memoryOf(g), kb = ramKB(g);
  const free = D.freeBytes(mem, kb);
  return [
    ramPicker(g, onChange),
    h(`span.small${free < D.RECORD_ROOM ? '.warn' : '.muted'}`, { title: `${mem.length} bytes in use, ${free} free with ${kb} KB of RAM (a note takes 3 bytes, 4 after a gap of 256 ticks or more). The TOM shows ${D.percentFree(mem, kb)} % (Control 5, Memory Status).` }, free < 0 ? 'too big for the RAM' : `${D.percentFree(mem, kb)} % free`),
    h('button.btn.primary', { onclick: () => getMemory(g), title: 'Ask the TOM for its program dump (all patterns and songs)' }, 'Get from TOM'),
    h('button.btn', { onclick: () => sendMemory(g), title: 'Send all patterns and songs (the TOM replaces its own and restarts)' }, 'Send to TOM'),
  ];
}
