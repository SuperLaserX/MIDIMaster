// AlphaTheta Chordcat, firmware 1.41: what goes over its USB HID interface (1024-byte reports, no report number), from the unit's
// own program (tools/alphatheta/chordcat_emu.py). docs/devices/alphatheta-chordcat.md.
//
//   computer  A0 cmd n 0 <length, 4 bytes> <CRC, 2 bytes>    a request starts;        unit  A8 cmd
//   computer  A1 cmd n 0 <up to 1020 bytes>                  its data;                unit  A9 cmd: more, AE cmd: all here
//   unit      A0 cmd 0 0 <length> <CRC>                      the answer starts;   computer  A8 cmd
//   unit      A1 cmd n 0 <up to 1020 bytes>                                       computer  A9 cmd: more, AE cmd: all here
//   AF cmd                                                   given up
//
// ALLOW is the whole list of what may leave. Not on it, on purpose: 01 and 51 (delete), 32 (all patterns at once), 80, 81 and 90
// (service, update). Projects 1-7 are the places of the factory projects: they can be read, not renamed.

export const VENDOR = 0x2b73, PRODUCT = 0x0049, USAGE_PAGE = 0xffa0, USAGE = 1, REPORT = 1024, PIECE = REPORT - 4;
export const BLOCK = 4096, PATTERN_BYTES = 0xc1c, PROJECTS = 64, FIRST_OWN = 7, CHORDSETS = 100, PATTERNS = 1600;
export const CMD = {
  projects: 0x00, renameProject: 0x02, readProject: 0x03, roomForProject: 0x04, writeProject: 0x05,
  selected: 0x30, readPattern: 0x31, writePattern: 0x33,
  chordsets: 0x50, renameChordset: 0x52, readChordset: 0x53, roomForChordset: 0x54, writeChordset: 0x55,
};
const lo = (n) => n & 255, hi = (n) => (n >> 8) & 255, any = [0, 255];

// what a request holds: its length, then the bytes that its first report must start with; rest: more data of any value
const C = CMD, FORMS = [
  ...[C.projects, C.selected, C.readPattern, C.chordsets, C.roomForChordset].map((c) => [c, 4, [0, 0, 0, 0]]),
  [C.renameProject, 15, [0, [FIRST_OWN, PROJECTS - 1]], true], [C.renameProject, 4, [1, 0, 0, 0]],
  [C.readProject, 4, [[0, PROJECTS - 1], [0, 2], 0, 0]], [C.roomForProject, 4, [[0, 6], any, 0, 0]],
  [C.writeProject, BLOCK, [[0x73, 0x83]], true], [C.writeProject, 4, [[0, 1], 0, 0, 0]],
  [C.writePattern, PATTERN_BYTES, [0, 0xa0], true],
  [C.renameChordset, 18, [0, [0, CHORDSETS - 1]], true], [C.renameChordset, 4, [1, 0, 0, 0]],
  [C.readChordset, 4, [[0, CHORDSETS - 1], [0, 1], 0, 0]],
  [C.writeChordset, BLOCK, [0x83, 0x49], true], [C.writeChordset, 4, [[0, 1], 0, 0, 0]],
];
const long = [C.writeProject, C.writePattern, C.writeChordset];
/** The fixed list for the link (core/link/webhid.js). */
export const ALLOW = [
  ...FORMS.map(([c, n]) => ({ name: 'Start', head: [0xa0, c, 0, 0, lo(n), hi(n), 0, 0, any, any] })),
  ...FORMS.map(([c, , head, rest = false]) => ({ name: 'Data', head: [0xa1, c, 1, 0, ...head], rest })),
  ...long.map((c) => ({ name: 'More data', head: [0xa1, c, [2, 5], 0], rest: true })),
  ...Object.values(C).flatMap((c) => [0xa8, 0xa9, 0xae, 0xaf].map((h) => ({ name: 'Answer', head: [h, c] }))),
];

export function crc16(d) { let c = 0; for (const x of d) { c ^= x << 8; for (let k = 0; k < 8; k++) c = c & 0x8000 ? ((c << 1) ^ 0x1021) & 0xffff : (c << 1) & 0xffff; } return c; }
/** The report that starts a request, and the reports with its data. */
export const startReport = (cmd, d) => { const c = crc16(d); return Uint8Array.of(0xa0, cmd, 0, 0, lo(d.length), hi(d.length), 0, 0, lo(c), hi(c)); };
export function dataReports(cmd, d) { const out = []; for (let i = 0, n = 1; i < d.length; i += PIECE, n++) out.push(Uint8Array.of(0xa1, cmd, n, 0, ...d.subarray(i, i + PIECE))); return out; }
export const word = (head, cmd) => Uint8Array.of(head, cmd);
/** The length and the CRC of the unit's A0. */
export const announced = (r) => ({ length: (r[4] | (r[5] << 8) | (r[6] << 16) | (r[7] << 24)) >>> 0, crc: r[8] | (r[9] << 8) });

export const four = (a = 0, b = 0) => Uint8Array.of(a, b, 0, 0);
export const ascii = (t, size) => { const o = new Uint8Array(size); [...String(t)].slice(0, size - 1).forEach((c, i) => { o[i] = c.charCodeAt(0) & 127; }); return o; };
export const textOf = (b) => { let s = ''; for (const c of b) { if (!c) break; s += c >= 32 && c < 127 ? String.fromCharCode(c) : '?'; } return s; };
/** The two lists: null while the unit is busy. The project that is loaded comes first, also when it was never saved. */
export function projectList(d) {
  const n = d[0]; if (d.length !== 1 + n * 0x24 + 4) return null;
  const list = Array.from({ length: n }, (_, i) => { const at = 1 + i * 0x24; return { slot: d[at], patterns: d[at + 1] | (d[at + 2] << 8), name: textOf(d.subarray(at + 3, at + 16)) }; }), end = d.length - 4;
  return { list, free: d[end], freePatterns: (d[end + 1] << 8) | d[end + 2], current: d[end + 3] };
}
export function chordsetList(d) {
  const n = d[0]; if (d.length !== 1 + n * 0x11 + 4) return null;
  return { list: Array.from({ length: n }, (_, i) => { const at = 1 + i * 0x11; return { slot: d[at], name: textOf(d.subarray(at + 1, at + 0x11)) }; }), free: d[d.length - 4] };
}
