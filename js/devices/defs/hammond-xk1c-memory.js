// Hammond XK-1c: the layout of its memory, from its own program 1.012 run in an emulator (docs/devices/hammond-xk1c.md).
//
// Three dumps hold what counts now: 07 the sound that plays (patch, cabinet, three wheel sets, pipes), 09 the global and 0A the
// system settings. Dump 02 holds what is stored: 64 user patches, 15 wheel sets, 8 cabinets, and a copy of what plays.
import { hammondMessages, hammondLink, upTo } from './hammond-packets.js';

export { upTo };
export const KIND = { ALL: 2, NOW: 7, GLOBAL: 9, SYSTEM: 10 };
/** The all dump has 312 packets. The OS takes 448 bytes from the last one, which holds 64: the rest lands on the settings. */
export const ALL_PACKETS = 312, UNSAFE = ALL_PACKETS - 1, STORED = UNSAFE * 64;
/** The OS takes no bytes from the last packet of dump 07 (it makes the patch in memory sound). */
export const NOW_TAKEN = 27 * 64;
export const M = hammondMessages({ name: 'XK-1c', model: 0x20, kinds: {
  [KIND.ALL]: { size: ALL_PACKETS * 64, name: 'whole memory' }, [KIND.NOW]: { size: 0x6e2, name: 'sound that plays' },
  [KIND.GLOBAL]: { size: 0x130, name: 'global settings' }, [KIND.SYSTEM]: { size: 0x1a, name: 'system settings' },
} });
export const L = hammondLink(M, {
  unsafeFrom: (kind) => (kind === KIND.ALL ? UNSAFE : Infinity),
  receiveOff: 'The XK-1c takes no dumps now. Set RECV.DUMP to ON (menu MIDI, page MAST), then try again.',
});

export const PATCHES = 64, SETS = 5, TYPES = 3, CABINETS = 8, WHEELS = 96, PIPES = 20;
export const PATCH = 0xba, CABINET = 0x38, WHEELSET = 0x18a, PIPE = 6 * PIPES, GLOBAL = 0x130, SYSTEM = 0x1a;
export const NAME_AT = 0xaa, NAME = 15, SHORT = 10;
/** Places in the dump of what plays. */
export const NOW = { patch: 0x20, cabinet: 0x194, wheels: (t) => 0x1cc + t * WHEELSET, pipes: 0x66a };
/** Places in the dump of what is stored. */
export const AT = { patch: (i) => 0x20 + i * PATCH, wheels: (t, s) => 0x2ea0 + (t * SETS + s) * WHEELSET, cabinet: (i) => 0x45b6 + i * CABINET };

export const cut = (d, at, n) => Uint8Array.from(d.subarray(at, at + n));
export const join = (...list) => { const d = new Uint8Array(list.reduce((n, x) => n + x.length, 0)); let at = 0; for (const x of list) { d.set(x, at); at += x.length; } return d; };
const text = (d, at, n) => String.fromCharCode(...d.subarray(at, at + n)).replace(/[^ -~]/g, ' ').trimEnd();
export const putText = (d, at, s, n) => { for (let i = 0; i < n; i++) { const c = i < s.length ? s.charCodeAt(i) : 32; d[at + i] = c >= 32 && c < 127 ? c : 32; } return d; };
export const patchName = (d) => text(d, NAME_AT, NAME);
export const cabinetName = (d) => text(d, 0, SHORT);
/** A wheel set as the editor holds it: its type first, then the unit's bytes. */
export const wheelsName = (d) => text(d, 1, SHORT);
export const patchOf = (m, i) => cut(m, AT.patch(i), PATCH);
export const cabinetOf = (m, i) => cut(m, AT.cabinet(i), CABINET);
export const wheelsOf = (m, t, s) => join([t], cut(m, AT.wheels(t, s), WHEELSET));
export const nowPatch = (m) => cut(m, NOW.patch, PATCH);
export const nowCabinet = (m) => cut(m, NOW.cabinet, CABINET);
export const nowWheels = (m, t) => join([t], cut(m, NOW.wheels(t), WHEELSET));
export const nowPipes = (m) => cut(m, NOW.pipes, PIPE);
const MAGIC = 'XK1CSetup ';
export const isMemory = (m) => m?.length >= STORED && [...MAGIC].every((c, i) => m[i] === c.charCodeAt(0));
/** The name the unit gives its memory as a whole. */
export const setupName = (m) => text(m, 12, 16);
/** The bank and number keys of a patch: 0 is 1-1, 63 is 8-8. */
export const patchLabel = (i) => `${(i >> 3) + 1}-${(i & 7) + 1}`;
