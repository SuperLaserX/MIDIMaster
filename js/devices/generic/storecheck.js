// A store the unit may lose is read back (opt-in, the definition's own check):
//   obj.slots.stored(api, bank, slot, data) -> Promise<boolean>   the slot is read again: does it hold `data`? The definition
//                                  allows for bytes the unit changes itself, and waits as long as the unit may be deaf
//                                  (the Micro Q: 14 s when it tidies its flash memory, and that store is not kept).
// Not there: the store counts as done, as for every unit that keeps what it is sent.
import { objectApi } from './objects.js';

/** Checks a store already sent; a lost one is sent once more. True when the slot holds the data, null when it can't be read. */
export async function checkStored(g, obj, bank, slot, data, resend) {
  const check = obj.slots?.stored;
  if (!check) return true;
  const api = objectApi(g, obj);
  try {
    if (await check(api, bank, slot, data)) return true;
    await resend();
    return !!(await check(api, bank, slot, data));
  } catch { return null; }
}

/** What to say when the check did not find the data. */
export const notStored = (model, label, held) => (held === null
  ? `${label} could not be read back: check it on the ${model}.`
  : `The ${model} did not keep ${label}. Store it again.`);
