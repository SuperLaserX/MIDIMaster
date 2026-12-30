// Hammond organs of the XK-1c / SK family: the layout of their memory, for one unit (docs/devices/hammond-xk1c.md, hammond-sk.md).
//
// Three dumps hold what counts now: 07 the sound that plays (patch, cabinet, three wheel sets), 09 the global and 0A the system
// settings. Dump 02 holds what is stored: the user patches, 15 wheel sets, 8 cabinets, and behind them a copy of what plays.
import { hammondMessages, hammondLink, upTo } from './hammond-packets.js';

export const KIND = { ALL: 2, NOW: 7, GLOBAL: 9, SYSTEM: 10 };
export const SETS = 5, TYPES = 3, CABINETS = 8, WHEELSET = 0x18a, NAME = 15, SHORT = 10;
export const cut = (d, at, n) => Uint8Array.from(d.subarray(at, at + n));
export const join = (...list) => { const d = new Uint8Array(list.reduce((n, x) => n + x.length, 0)); let at = 0; for (const x of list) { d.set(x, at); at += x.length; } return d; };
const text = (d, at, n) => String.fromCharCode(...d.subarray(at, at + n)).replace(/[^ -~]/g, ' ').trimEnd();
export const putText = (d, at, s, n) => { for (let i = 0; i < n; i++) { const c = i < s.length ? s.charCodeAt(i) : 32; d[at + i] = c >= 32 && c < 127 ? c : 32; } return d; };

/** u: {name, model, magic, setupAt, patches, patch, cabinet, nameAt, now, nowSize, wheelsAt, cabinetAt, allPackets, sendable, global, system, patchLabel, patchTag, receiveOff}. */
export function organMemory(u) {
  const { patches: PATCHES, patch: PATCH, cabinet: CABINET, nameAt: NAME_AT, now: NOW, global: GLOBAL, system: SYSTEM, allPackets: ALL_PACKETS, sendable: SENDABLE } = u;
  const M = hammondMessages({ name: u.name, model: u.model, kinds: {
    [KIND.ALL]: { size: ALL_PACKETS * 64, name: 'whole memory' }, [KIND.NOW]: { size: u.nowSize, name: 'sound that plays' },
    [KIND.GLOBAL]: { size: GLOBAL, name: 'global settings' }, [KIND.SYSTEM]: { size: SYSTEM, name: 'system settings' },
  } });
  const L = hammondLink(M, { unsafeFrom: (kind) => (kind === KIND.ALL ? SENDABLE : Infinity), receiveOff: `The ${u.name} takes no dumps now. Set RECV.DUMP to ON (menu MIDI), then try again.` });
  /** Places in the dump of what is stored. */
  const AT = { patch: (i) => 0x20 + i * PATCH, wheels: (t, s) => u.wheelsAt + (t * SETS + s) * WHEELSET, cabinet: (i) => u.cabinetAt + i * CABINET };
  return {
    upTo, KIND, M, L, NOW, AT, cut, join, putText, PATCHES, SETS, TYPES, CABINETS, PATCH, CABINET, WHEELSET, GLOBAL, SYSTEM, NAME_AT, NAME, SHORT, ALL_PACKETS,
    /** Packets of the whole memory from this number on are never sent. */
    SENDABLE,
    /** Where the dump of the whole memory holds what plays now itself, not a copy (else undefined). */
    LIVE_AT: u.liveAt,
    /** What plays now, cut from there as a dump of its own. */
    playing: (m) => join(cut(m, 0, NOW.patch), cut(m, u.liveAt, u.nowSize - NOW.patch)),
    /** Where the stored sounds end in the dump: behind them lies a copy of what plays, which the unit keeps itself. */
    STORED: AT.cabinet(CABINETS),
    patchName: (d) => text(d, NAME_AT, NAME), cabinetName: (d) => text(d, 0, SHORT),
    /** A wheel set as the editor holds it: its type first, then the unit's bytes. */
    wheelsName: (d) => text(d, 1, SHORT),
    patchOf: (m, i) => cut(m, AT.patch(i), PATCH), cabinetOf: (m, i) => cut(m, AT.cabinet(i), CABINET), wheelsOf: (m, t, s) => join([t], cut(m, AT.wheels(t, s), WHEELSET)),
    nowPatch: (m) => cut(m, NOW.patch, PATCH), nowCabinet: (m) => cut(m, NOW.cabinet, CABINET), nowWheels: (m, t) => join([t], cut(m, NOW.wheels(t), WHEELSET)),
    isMemory: (m) => m?.length >= AT.cabinet(CABINETS) && [...u.magic].every((c, i) => m[i] === c.charCodeAt(0)),
    /** The name the unit gives its memory as a whole. */
    setupName: (m) => text(m, u.setupAt, 16),
    setupAt: u.setupAt, patchLabel: u.patchLabel, patchTag: u.patchTag,
    /** An empty dump with the unit's own head. */
    headed: (size) => { const m = putText(new Uint8Array(size), 0, u.magic, u.magic.length); m.set(u.head ?? [], u.magic.length); return m; },
  };
}
