// Hammond XK-1c: the layout of its memory, from its own program 1.012 run in an emulator (docs/devices/hammond-xk1c.md).
import { organMemory } from './hammond-organ-memory.js';

const WHEELSET = 0x18a;
/** The all dump has 312 packets. The OS takes 448 bytes from the last one, which holds 64: the rest lands on the settings. */
export const UNSAFE = 311;
/** The OS takes no bytes from the last packet of dump 07 (it makes the patch in memory sound). */
export const NOW_TAKEN = 27 * 64;
/** The bank and number keys of a patch: 0 is 1-1, 63 is 8-8. */
const patchLabel = (i) => `${(i >> 3) + 1}-${(i & 7) + 1}`;
export const patchTag = (v) => `${v < 64 ? 'U' : 'P'}${patchLabel(v & 63)}`;
export const NOW = { patch: 0x20, cabinet: 0x194, wheels: (t) => 0x1cc + t * WHEELSET, pipes: 0x66a };
export const PATCH = 0xba;
export const M = organMemory({
  name: 'XK-1c', model: 0x20, magic: 'XK1CSetup ', head: [0, 2], setupAt: 12, patches: 64, patch: PATCH, cabinet: 0x38, nameAt: 0xaa, now: NOW, nowSize: 0x6e2, wheelsAt: 0x2ea0, cabinetAt: 0x45b6,
  allPackets: UNSAFE + 1, sendable: UNSAFE, global: 0x130, system: 0x1a, patchLabel, patchTag,
});
