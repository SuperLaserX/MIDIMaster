// Alesis Strike MultiPad (1.3): its files on the USB drive it shows a computer. Kits: KIT/001.kit to 100.kit, 0x2660 bytes each.
// Read and written as the unit's own reader and writer do (checked in an emulator: tools/alesis/emu/check_multipad.py).
// The editor's kit is the file and one byte more: the pad its Pad tab shows. Numbers of two bytes have the high byte first.
export const KIT_FILE = 0x2660, KIT = KIT_FILE + 1, PAD_AT = KIT_FILE, KITS = 100, PRESETS = 30, NAME = 0xc0, NAME_LENGTH = 15;
/** The pads as the unit names them: [place in the kit, name, the note it starts with]. */
export const PAD_LIST = [
  ...[36, 38, 42, 46, 41, 45, 48, 49, 51].map((n, i) => [i, `PAD ${i + 1}`, n]),
  [15, 'TRIG 1', 35], ...[37, 39, 54, 56].map((n, i) => [11 + i, `TRIG ${i + 2}`, n]),
  [16, 'FOOT HH', 44], ...[60, 61, 62, 63].map((n, i) => [17 + i, `FOOT ${i + 1}`, n]),
];
export const PLACES = 24, padAt = (place) => 0x268 + 0x180 * place, waveAt = (place, w) => padAt(place) + (w ? 0xd8 : 0x78);
export const FX_AT = [0x16, 0x4e, 0x86], MFX_AT = 0x130, COMP_AT = 0x168, EQ_AT = 0x1a0, KNOBS_AT = 0x100, NO_WAVE = 0xffff, MARK = 0xa5a8, MARK_WORD = 23;
export const u16 = (d, at) => (d[at] << 8) | d[at + 1];
export const put16 = (d, at, v) => { d[at] = (v >> 8) & 255; d[at + 1] = v & 255; };

/** The sum the unit checks: a kit with a wrong one is not taken. */
export const sumOf = (f) => { let s = 0; for (let i = 10; i < KIT_FILE; i++) s += f[i]; return s & 255; };
export const isKitFile = (f) => f?.length === KIT_FILE && f.some((b) => b) && f[8] === sumOf(f);
export function readKit(f) {
  if (f?.length !== KIT_FILE) throw new Error('This is not a kit file of the Strike MultiPad.');
  if (!isKitFile(f)) throw new Error('This kit file is damaged: its check sum is wrong. The MultiPad would not take it.');
  const d = new Uint8Array(KIT); d.set(f); return d;
}
export function writeKit(d) { const f = Uint8Array.from(d.subarray(0, KIT_FILE)); f[8] = sumOf(f); return f; }
export const isKitName = (n) => /^(00[1-9]|0[1-9]\d|100)\.kit$/i.test(n);
/** A kit's number on the display: P001 to P030, then U001 to U070. */
export const kitNumber = (k) => (k < PRESETS ? `P${String(k + 1).padStart(3, '0')}` : `U${String(k - PRESETS + 1).padStart(3, '0')}`);
export const fileName = (k) => `${String(k + 1).padStart(3, '0')}.kit`;

export const kitName = (d) => { let s = ''; for (let i = 0; i < NAME_LENGTH && d[NAME + i]; i++) s += d[NAME + i] >= 32 && d[NAME + i] < 127 ? String.fromCharCode(d[NAME + i]) : ' '; return s.trimEnd(); };
export function setKitName(d, name) { const t = [...String(name)].filter((c) => c >= ' ' && c <= '~').join('').slice(0, NAME_LENGTH); for (let i = 0; i <= NAME_LENGTH; i++) d[NAME + i] = i < t.length ? t.charCodeAt(i) : 0; return d; }

/** An empty kit of the editor's own: every pad without waves, effects off. */
export function makeKit(name = 'Init kit') {
  const d = new Uint8Array(KIT); setKitName(d, name);
  d[6] = 255; d[7] = 255; d[10] = 19; d[0xbf] = 5; d[0xc] = 100; put16(d, 0x10, 1200); put16(d, 0xf0, 12); d[0xf4] = 7; d[0xf5] = 1; d[0xf6] = 1; // 6, 7, 10 and BF have no page on the unit
  d[COMP_AT + 2] = 46; d[EQ_AT + 2] = 39;
  for (let fx = 0; fx < 3; fx++) for (let ab = 0; ab < 2; ab++) put16(d, KNOBS_AT + 16 * fx + 8 * ab, fx === 2 ? 6 : 4 + ab); // the knobs: volume of wave A and B, effect level
  const notes = new Map(PAD_LIST.map(([p, , n]) => [p, n]));
  for (let p = 0; p < PLACES; p++) {
    const a = padAt(p);
    d[a + 5] = 1; d.set([7, 1, 1], a + 8); d.set([7, p < 9 ? 1 : 0, 1], a + 12); d[a + 0x21] = 90; d[a + 0x25] = 15; d[a + 0x29] = notes.get(p) ?? 0; d[a + 0x35] = 40; d[a + 0x41] = 16; d[a + 0x45] = 4; d[a + 0x55] = 40; d[a + 0x59] = 40;
    for (let w = 0; w < 2; w++) { const b = waveAt(p, w); put16(d, b, NO_WAVE); d[b + 3] = 127; d[b + 9] = 90; d[b + 13] = 15; d[b + 29] = 1; }
  }
  return d;
}

const tag = (f, t) => f?.length >= 0x20 && [...t].every((c, i) => f[i] === c.charCodeAt(0));
const text = (f, at, n) => { let s = ''; for (let i = 0; i < n && at + i < f.length && f[at + i]; i++) s += f[at + i] >= 32 && f[at + i] < 127 ? String.fromCharCode(f[at + i]) : ' '; return s.trim(); };
/** The waves of the drive from the unit's own lists (WAV/LIST): { waves: [[number, shown number, name]], groups: [[name, [number...]]] }. */
export function readWaves({ all, names, groups }) {
  const waves = [], shown = (n) => (tag(all, 'WLTH') && 0x20 + 8 * n + 8 <= all.length ? u16(all, 0x20 + 8 * n + 6) + 1 : null);
  if (tag(names, 'SLTH')) for (let i = 0, at = 0x20; i < u16(names, 10) && at + 0x90 <= names.length; i++, at += 0x90) { const n = u16(names, at + 2); waves.push([n, shown(n), text(names, at + 0x10, 128)]); }
  const list = [];
  if (tag(groups, 'SLTH')) for (let i = 0, at = 0x20; i < u16(groups, 10) && at + 0x18 <= groups.length; i++) {
    const count = u16(groups, at + 1), name = text(groups, at + 8, 16), items = []; at += 0x18;
    for (let k = 0; k < count && at + 4 <= groups.length; k++, at += 4) items.push(u16(groups, at + 2));
    if (items.length) list.push([name || `Group ${i + 1}`, items]);
  }
  return { waves, groups: list };
}
