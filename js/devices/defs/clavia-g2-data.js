// Nord Modular G2: patches, performances and the unit's settings as the plain bytes that the library, the generic pages and
// Undo work with.
//   patch     name (16), a front with fixed places (FRONT: what the settings page shows, for the variation in view), then the sections
//   perf      name (16), a head with fixed places (PERF), the global knobs, the four patches; each of these five after its length (3 bytes)
//   settings  name (16), then what follows the name in the unit's message 03 (38 bytes)
import * as F from './clavia-g2-format.js';
import { SETTINGS } from './clavia-g2-modules.js';
import { nameAt, name16 } from './clavia-g2-protocol.js';

export const NAME = 16;
const nameBytes = (t) => { const s = F.cleanName(t); return Array.from({ length: NAME }, (_, i) => s.charCodeAt(i) || 0); };
export const nameOf = (d, at = 0) => { let s = ''; for (let i = 0; i < NAME && d[at + i]; i++) s += String.fromCharCode(d[at + i]); return s.trimEnd(); };
export const withName = (d, t, at = 0) => { const o = Uint8Array.from(d); o.set(nameBytes(t), at); return o; };

const HEADS = ['voices', 'mono', 'category', 'variation', 'cables'];
/** Places in the front: the head, then every patch setting (SETTINGS) of the variation in view. */
export const FRONT = { ...Object.fromEntries(HEADS.map((k, i) => [k, NAME + i])), settings: NAME + HEADS.length }, settingPlace = (group, n) => FRONT.settings + SETTINGS.slice(0, group).reduce((s, g) => s + g.params.length, 0) + n;
export const BODY = settingPlace(SETTINGS.length, 0);
export const packPatch = (p) => { const v = p.head.variation; return Uint8Array.from([...nameBytes(p.name), ...HEADS.map((k) => p.head[k]), ...SETTINGS.flatMap((s, g) => s.params.map((_, i) => p.settings[g][v]?.[i] ?? 0)), ...F.bytesOf(p)]); };
/** The front wins over the sections: the settings page changes only the front. */
export function unpackPatch(d) {
  const p = F.patchOf(F.split(Array.from(d).slice(BODY)), nameOf(d)); if (d[FRONT.variation] !== p.head.variation && d[FRONT.variation] < p.vars) F.focus(p, d[FRONT.variation]); for (const k of HEADS) p.head[k] = d[FRONT[k]];
  const v = p.head.variation; SETTINGS.forEach((s, g) => s.params.forEach((_, i) => { if (p.settings[g][v]) p.settings[g][v][i] = d[settingPlace(g, i)]; })); return p;
}

const HEAD = ['focus', 'global', 'zones', 'tempo', 'trig', 'run', 'pre', 'spare'], SLOT = ['on', 'keyboard', 'hold', 'bank', 'place', 'low', 'high'];
export const SLOT_SIZE = NAME + 10;
export const PERF = { ...Object.fromEntries(HEAD.map((k, i) => [k, NAME + i])), tail: NAME + 8, slots: NAME + 10, end: NAME + 10 + 4 * SLOT_SIZE };
/** Where a value of slot `i` stands. */
export const slotPlace = (i, k) => PERF.slots + i * SLOT_SIZE + (k === 'name' ? 0 : NAME + SLOT.indexOf(k));
const sized = (d) => [d.length >> 16, d.length >> 8 & 255, d.length & 255, ...d];
export function packPerf(q, patches) {
  return Uint8Array.from([...nameBytes(q.name), ...HEAD.map((k) => q[k]), ...q.tail, ...q.slots.flatMap((s, i) => [...nameBytes(patches[i]?.name ?? s.name), ...SLOT.map((k) => s[k]), ...s.rest]), ...sized(F.globalSection(q).slice(3)), ...patches.flatMap((p) => sized(packPatch(p)))]);
}
export function perfHead(d) {
  const q = F.emptyPerf(nameOf(d)); for (const k of HEAD) q[k] = d[PERF[k]]; q.tail = [d[PERF.tail], d[PERF.tail + 1]];
  q.slots.forEach((s, i) => { s.name = nameOf(d, slotPlace(i, 'name')); for (const k of SLOT) s[k] = d[slotPlace(i, k)]; const r = slotPlace(i, 'high') + 1; s.rest = [d[r], d[r + 1], d[r + 2]]; }); return q;
}
export function unpackPerf(d) {
  const perf = perfHead(d), parts = []; for (let at = PERF.end; at < d.length;) { const n = d[at] << 16 | d[at + 1] << 8 | d[at + 2]; parts.push(Array.from(d.slice(at + 3, at + 3 + n))); at += 3 + n; }
  perf.knobs = F.globalFrom(parts[0]); return { perf, patches: parts.slice(1, 5).map(unpackPatch) };
}

export const SETTINGS_SIZE = NAME + 38;
export const settingsIn = (m, at = 3) => { const [name, end] = nameAt(m, at + 1); return Uint8Array.from([...nameBytes(name), ...m.slice(end, end + 38)]); };
export const settingsOut = (d) => [0x03, ...name16(nameOf(d)), ...d.slice(NAME)];
/** Where each setting stands in the plain bytes. Byte 35 is kept by the OS, which never uses it. The OS drops bit 128 of `clock`
 * (Send arpeggiator) from a message and switches it off. */
export const AT = { mode: 16, protect: 20, channel: 21, global: 25, id: 26, local: 27, program: 28, controllers: 29, clock: 30, cents: 31, shiftOn: 32, shift: 33, semis: 34, pedal: 36, gain: 37 };
export const initSettings = () => { const d = new Uint8Array(SETTINGS_SIZE); d.set(nameBytes('G2')); d.set([0, 1, 2, 3, 16, 16], AT.channel); d[AT.local] = 128; d[AT.program] = 3; d[AT.controllers] = 3; return d; };
