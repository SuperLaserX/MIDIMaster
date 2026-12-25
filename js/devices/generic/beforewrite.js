// Back up before a write (opt-in, the definition's own read):
//   def.beforeWrite(api, msgs, {dumpAsked}) -> Promise<boolean>   after the question of a store and before its first message:
//                                  the definition reads what msgs will replace and keeps it on this computer (roland-mc808-pcmode.js);
//                                  false: nothing is sent. dumpAsked: the question had "Complete dump first" (sendQuestion's dumpFirst).
// Not there: the store goes at once, as for every other unit.
import { objectApi } from './objects.js';

/** May these messages go? The Store of the editor and of the Generator, stores from the Head Library, sends of the Branch Library. */
export async function beforeWrite(g, obj, msgs, opts = {}) {
  if (!g.def?.beforeWrite) return true;
  try { return (await g.def.beforeWrite(objectApi(g, obj), msgs, opts)) !== false; } catch (err) { g.error(err, 'Backup'); return false; }
}
