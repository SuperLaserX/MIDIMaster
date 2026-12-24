// Hammond XK-3c: its SysEx messages and the layout of its setup memory, from its own OS 1.024 (SH-2A), checked against
// that OS running in an emulator (docs/devices/hammond-xk3c.md).
//
// The whole setup is one image of B33Ch bytes: 132 presets with their lower and pedal parts, 8 Leslie cabinets, 25 sets
// of custom tone wheels, then the state that plays now. It travels in 717 blocks of 64 bytes, each one acknowledged.

export const upTo = (n) => Array.from({ length: n }, (_, i) => i);
export const SIZE = 0xb33c, BLOCK = 64, BLOCKS = 0x2cd, LAST = BLOCKS - 1;
export const BANKS = 12, PER_BANK = 11, CABINETS = 8, TYPES = 5, SETS = 5, WHEELS = 96;
export const PRESET = 0xa9, PARTS = 0x50, SOUND = PRESET + PARTS, CABINET = 0x1c, WHEELSET = 0x18a, CONTROL = 0x8a, SYSTEM = 0x1a;
export const NAME_AT = 0x9f, NAME = 10;

// ------------------------------------------------------------------ places in the image
export const AT = {
  setupName: 0x0c,
  preset: (b, i) => 0x20 + b * 0x743 + i * PRESET,
  parts: (b, i) => 0x5744 + b * 0x370 + i * PARTS,
  cabinet: (i) => 0x8084 + i * CABINET,
  wheels: (type, set) => 0x8164 + (type * SETS + set) * WHEELSET,
  // what plays now
  current: 0xa7de, currentParts: 0xa887, currentCabinet: 0xaac9, currentWheels: (type) => 0xaae5 + type * WHEELSET,
  control: 0xb298, system: 0xb322,
};
/** The first block of "what plays now". */
export const CURRENT = AT.current >> 6;
const MAGIC = 'XK3CSetup ';

const text = (d, at, n = NAME) => String.fromCharCode(...d.subarray(at, at + n)).replace(/[\0 ]+$/, '');
export const putText = (d, at, s, n = NAME) => { for (let i = 0; i < n; i++) { const c = i < s.length ? s.charCodeAt(i) : 32; d[at + i] = c >= 32 && c < 127 ? c : 32; } return d; };
export const same = (a, b) => a?.length === b?.length && a.every((x, i) => x === b[i]);
export const cut = (d, at, n) => Uint8Array.from(d.subarray(at, at + n));
export const join = (...list) => { const d = new Uint8Array(list.reduce((n, x) => n + x.length, 0)); let at = 0; for (const x of list) { d.set(x, at); at += x.length; } return d; };

/** A preset as the editor holds it: its own bytes, then its lower and pedal part. */
export const soundOf = (m, b, i) => join(cut(m, AT.preset(b, i), PRESET), cut(m, AT.parts(b, i), PARTS));
export const putSound = (b, i, d) => [{ at: AT.preset(b, i), bytes: d.slice(0, PRESET) }, { at: AT.parts(b, i), bytes: d.slice(PRESET, SOUND) }];
export const soundName = (d) => text(d, NAME_AT);
export const currentSound = (m) => join(cut(m, AT.current, PRESET), cut(m, AT.currentParts, PARTS));
export const cabinetOf = (m, i) => cut(m, AT.cabinet(i), CABINET);
export const cabinetName = (d) => text(d, 0);
export const currentCabinet = (m) => cut(m, AT.currentCabinet, CABINET);
/** A set of custom wheels: its type first, then the unit's bytes. */
export const wheelsOf = (m, type, set) => join([type], cut(m, AT.wheels(type, set), WHEELSET));
export const currentWheels = (m, type) => join([type], cut(m, AT.currentWheels(type), WHEELSET));
export const wheelsName = (d) => text(d, 1);
export const settingsOf = (m) => join(cut(m, AT.control, CONTROL), cut(m, AT.system, SYSTEM));
export const setupName = (m) => text(m, AT.setupName, 16);
/** All eleven presets of a bank: their own bytes, then the lower and pedal parts. */
export const BANK = SOUND * PER_BANK;
export const bankOf = (m, b) => join(cut(m, AT.preset(b, 0), PRESET * PER_BANK), cut(m, AT.parts(b, 0), PARTS * PER_BANK));
export const soundIn = (d, i) => join(d.slice(i * PRESET, (i + 1) * PRESET), d.slice(PER_BANK * PRESET + i * PARTS, PER_BANK * PRESET + (i + 1) * PARTS));
export const isMemory = (m) => m?.length === SIZE && MAGIC.split('').every((c, i) => m[i] === c.charCodeAt(0));

// ------------------------------------------------------------------ messages: F0 55 device 10 19 operation ... F7
const msg = (dev, ...x) => Uint8Array.from([0xf0, 0x55, dev & 127, 0x10, 0x19, ...x, 0xf7]);
export const isOwn = (b) => b?.[0] === 0xf0 && b[1] === 0x55 && b[3] === 0x10 && b[4] === 0x19;
/** What a dump holds. Requests exist for the setup only: the OS crashes when 07 to 0A are asked for. */
export const KIND = { SETUP: 2, PRESET: 7, PARTS: 8, CONTROL: 9, SYSTEM: 10 };
export const KIND_SIZE = { 2: SIZE, 7: PRESET, 8: PARTS, 9: CONTROL, 10: SYSTEM };
const KIND_NAME = { 2: 'setup', 7: 'preset playing now', 8: 'lower and pedal part playing now', 9: 'control settings', 10: 'system settings' };
export const askSetup = (dev) => msg(dev, 0x12, KIND.SETUP);
/** One word per block: 0 taken (send the next), 6 stop. */
export const ack = (dev, kind, n, status = 0) => msg(dev, 0x14, kind, status, n >> 7, n & 127);
export const cancel = (dev, n) => ack(dev, KIND.SETUP, n, 6);
/** "Send again": the OS then sends block 280h + the high byte, whichever was asked for. So the state playing now can be read alone. */
export const JUMP_BASE = 0x280;
export const jump = (dev, block) => msg(dev, 0x14, KIND.SETUP, 5, block - JUMP_BASE, 0);
const hexOf = (v) => (v < 10 ? 48 + v : 55 + v), valOf = (c) => (c >= 48 && c <= 57 ? c - 48 : c >= 65 && c <= 70 ? c - 55 : -1);
export function block(dev, kind, n, data) {
  const out = [];
  let sum = 0;
  for (let i = 0; i < BLOCK; i++) for (const v of [(data[i] ?? 0) >> 4, (data[i] ?? 0) & 15]) { const c = hexOf(v); out.push(c); sum ^= c; }
  return msg(dev, 0x11, kind, n >> 7, n & 127, ...out, sum);
}
export const BLOCK_LENGTH = 139;
export const isBlock = (b) => isOwn(b) && b[5] === 0x11 && b.length === BLOCK_LENGTH;
/** {kind, n, data}; data is null when the block is damaged. */
export function parseBlock(b) {
  const data = new Uint8Array(BLOCK);
  let sum = 0, ok = true;
  for (let i = 0; i < 128; i++) { const c = b[9 + i], v = valOf(c); sum ^= c; if (v < 0) ok = false; data[i >> 1] |= (i & 1 ? v : v << 4) & 255; }
  return { kind: b[6], n: (b[7] << 7) | b[8], data: ok && sum === b[137] ? data : null };
}
export const isAck = (b) => isOwn(b) && b[5] === 0x14 && b.length === 11;
export const parseAck = (b) => ({ kind: b[6], status: b[7], n: (b[8] << 7) | b[9] });
const blocksIn = (size) => Math.ceil(size / BLOCK);
/** A whole piece as its blocks. */
export const dump = (dev, kind, d) => upTo(blocksIn(KIND_SIZE[kind])).map((n) => block(dev, kind, n, d.subarray(n * BLOCK, (n + 1) * BLOCK)));
export const soundDump = (dev, d) => [...dump(dev, KIND.PRESET, d.slice(0, PRESET)), ...dump(dev, KIND.PARTS, d.slice(PRESET, SOUND))];
export const settingsDump = (dev, d) => [...dump(dev, KIND.CONTROL, d.slice(0, CONTROL)), ...dump(dev, KIND.SYSTEM, d.slice(CONTROL))];
/** The pieces found in a list of messages: {2: memory, 7: ..., 8: ...}; a piece with a block missing or damaged is left out. */
export function piecesOf(msgs) {
  const got = {};
  for (const m of msgs) {
    if (!isBlock(m)) continue;
    const p = parseBlock(m);
    if (p.data && KIND_SIZE[p.kind]) (got[p.kind] ??= new Map()).set(p.n, p.data);
  }
  const out = {};
  for (const [k, map] of Object.entries(got)) {
    const size = KIND_SIZE[k], need = blocksIn(size);
    if (upTo(need).some((n) => !map.has(n))) continue;
    out[k] = cut(join(...upTo(need).map((n) => map.get(n))), 0, size);
  }
  return out;
}
/** One value of the state playing now: operation 13h, by area, group and index. */
export const change = (dev, area, group, index, hi, lo) => msg(dev, 0x13, area, group, index, hi & 127, lo & 127);
export const nameChange = (dev, name) => msg(dev, 0x13, 1, 0, 0, ...putText(new Uint8Array(NAME), 0, name));

export const KEYS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export function describe(b) {
  if (!isOwn(b)) return null;
  const op = b[5];
  if (isBlock(b)) { const p = parseBlock(b); return `XK-3c ${KIND_NAME[p.kind] ?? 'data'}, block ${p.n + 1}${KIND_SIZE[p.kind] ? ` of ${blocksIn(KIND_SIZE[p.kind])}` : ''}${p.data ? '' : ' (damaged)'}`; }
  if (isAck(b)) { const a = parseAck(b); return `XK-3c ${{ 0: 'block taken', 5: 'send again', 6: 'stopped or refused' }[a.status] ?? 'answer'}`; }
  if (op === 0x12) return `XK-3c request: ${KIND_NAME[b[6]] ?? b[6]}`;
  if (op === 0x13) return 'XK-3c value change';
  return 'XK-3c SysEx';
}
