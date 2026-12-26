// What the Drumtraks's Patterns and Songs pages share: the program memory they edit (g.objectData.memory, the
// 'memory' object of seq-drumtraks.js), its Get / Send (the program dump: the unit restarts after a load), and the
// memory left. The pages change the memory here and send it when asked; nothing goes to the unit before that.
import { h, toast, confirmDialog } from '../../core/ui/dom.js';
import { sendOut, loadObject, objectApi } from '../generic/objects.js';
import { bankUndo } from './seq-memory-undo.js';
import * as D from './seq-drumtraks-data.js';

export const memObject = (g) => g.def.objects.find((o) => o.key === 'memory');
export const memoryOf = (g) => g.objectData.memory || (g.objectData.memory = D.emptyMemory());
/** Store a changed memory (the 'object' event redraws the pages). */
export const setMemory = (g, mem) => g.setObjectData('memory', mem);
/** Undo and Redo of a page (kind: 'patterns' or 'songs'; st.n: the one shown). */
export const memoryUndo = (g, kind, st) => bankUndo(g, kind, st, { get: () => memoryOf(g), set: (m) => setMemory(g, m), parse: D.parseMemory });
export const pp2 = (n) => String(n).padStart(2, '0');

export async function getMemory(g) {
  const obj = memObject(g);
  try {
    g.setBusy?.(1, 'Reading the Drumtraks\'s patterns and songs');
    await loadObject(g, obj, objectApi(g, obj));
    toast('Patterns and songs received', 'good', 1500);
  } catch (err) { g.error(err, 'Patterns and songs'); } finally { g.setBusy?.(0); }
}

export async function sendMemory(g) {
  const mem = memoryOf(g);
  if (!D.parseMemory(mem).valid) { toast('This memory would not pass the Drumtraks\'s own check (it would clear itself): not sent.', 'warn', 6000); return; }
  if (!(await confirmDialog('Send all patterns and songs', 'Send every pattern and song to the Drumtraks? They replace all of its patterns and songs; it restarts when the load ends (about 5 seconds). Stop it first.', 'Send'))) return;
  sendOut(g, [D.dumpFrame(mem)]);
  toast('Sent: the Drumtraks restarts with these patterns and songs.', 'good', 4000);
}

/** The Get / Send buttons and the memory left, for a page head. */
export function memoryButtons(g) {
  const mem = memoryOf(g);
  const pct = D.percentFree(mem), notes = D.notesFree(mem);
  return [
    h('span.small.muted', { title: `${D.parseMemory(mem).free} bytes free: room for ${notes} more notes (a note takes 2 bytes, 3 with its own volume and tuning). The Drumtraks shows ${pct} % (hold INC and DEC).` }, `${pct} % free`),
    h('button.btn.primary', { onclick: () => getMemory(g), title: 'Ask the Drumtraks for its program dump (all patterns and songs, about 5 seconds)' }, 'Get from Drumtraks'),
    h('button.btn', { onclick: () => sendMemory(g), title: 'Send all patterns and songs (the Drumtraks replaces its own and restarts)' }, 'Send to Drumtraks'),
  ];
}
