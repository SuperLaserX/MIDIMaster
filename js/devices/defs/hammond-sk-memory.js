// Hammond SK1 / SK2 and SKX: the layout of their memory, from their own programs 1.625 and 1.037 run in an emulator
// (docs/devices/hammond-sk.md). The twenty pipes lie in the global settings here.
import { organMemory, SETS, TYPES, WHEELSET } from './hammond-organ-memory.js';

const digits = (i) => String(i + 1).padStart(3, '0');
const patchTag = (v) => `${v < 100 ? 'U' : 'P'}${digits(v % 100)}`;
const CABINET = 0x1c, HEAD = 0x20;
/** What follows from the size of a patch. */
function layout(patch, u) {
  const cabinet = HEAD + 2 * patch, wheels = cabinet + CABINET, stored = HEAD + 100 * patch;
  return organMemory({
    patches: 100, patch, cabinet: CABINET, nameAt: patch - 16, nowSize: wheels + TYPES * WHEELSET, wheelsAt: stored, cabinetAt: stored + TYPES * SETS * WHEELSET, sendable: u.allPackets, patchLabel: digits, patchTag,
    now: { patch: HEAD, cabinet, wheels: (t) => wheels + t * WHEELSET }, ...u,
  });
}
export const SK = layout(0xd8, { name: 'SK1 / SK2', model: 0x1f, magic: 'SK-1Setup ', head: [0, 3], setupAt: 12, allPackets: 468, global: 0x1e4, system: 0x18 });
export const SKX = layout(0xee, { name: 'SKX', model: 0x23, magic: 'SKX Setup   1002', setupAt: 16, allPackets: 505, liveAt: 0x750e, sendable: 469, global: 0x27e, system: 0x1c });
