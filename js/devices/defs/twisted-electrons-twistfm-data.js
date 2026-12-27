// Twisted Electrons TWISTfm (firmware 3.3, two OPL3 chips): its sound, its settings and its messages, from the firmware
// run in an emulator (tools/twisted/twistfm.py); docs/devices/twisted-electrons-twistfm.md.
//
// SOUND: the editor's object for the sound playing: the unit's own 200 parameter bytes, then the tempo, the name, the
// sequencer gate and the pressure time, the 128 steps, and the modulation links.

export const HEAD_PRESET = [0xf0, 0x00, 0x21, 0x7f, 0x00];
export const HEAD = [0xf0, 0x7d, 0x54, 0x57, 0x30];
export const CMD = {
  setControl: 0x03, param: 0x05, setParam: 0x06, setting: 0x07, setSetting: 0x08, settings: 0x0a, step: 0x0e, setStep: 0x0f, steps: 0x10, control: 0x02,
  link: 0x1c, setLink: 0x1e, links: 0x1f, folders: 0x21, files: 0x23, load: 0x25, save: 0x26, file: 0x28,
  isControl: 0x12, controlError: 0x14, isParam: 0x15, isSetting: 0x16, changed: 0x17, error: 0x18, isStep: 0x1b, isLink: 0x1d, isLinks: 0x20, isFolders: 0x22, isFiles: 0x24, placeDone: 0x27, fileDone: 0x29,
};
export const FILE = { create: 0, folder: 1, copy: 2, rename: 3, load: 4, replace: 5 };

export const PARAMS = 200;
export const STEPS = 128;
export const SOURCES = 5;
export const AT = { tempo: 200, name: 202, gate: 206, time: 207, steps: 208, links: 464 };
/** The parameters a source can move: the unit's own list. */
export const TARGETS = [40, 31, 1, 41, 32, 2, 42, 33, 3, 43, 34, 4, 44, 36, 5, 45, 37, 6, 46, 38, 7, 47, 39, 8, 48, 30, 9, 49, 29, 10, 50, 27, 11, 51, 26, 12, 52, 25, 13, 53, 19, 14, 54, 20, 15, 55, 21, 16, 56, 22, 17,
  57, 23, 18, 28, 24, 58, 70, 60, 71, 59, 72, 61, 73, 67, 74, 64, 75, 77, 65, 62, 69, 63, 76, 68, 66, 78, 35, 124, 159, 160].sort((a, b) => a - b);
/** What each source (LFO 1, 2, 3, pressure, envelope) cannot move: its own faders. */
export const OWN = [[61, 64, 67], [62, 65, 68], [63, 66, 69], [70, 71, 72], [73, 74, 75, 76, 77]];
const LINK = 1 + SOURCES;
export const SOUND_SIZE = AT.links + TARGETS.length * LINK;
const targetAt = new Map(TARGETS.map((p, i) => [p, AT.links + i * LINK]));

/** The faders in the unit's order: which parameter each moves (the ribbon and the mod wheel learn a fader by this number). */
export const FADERS = [40, 31, 1, 41, 32, 2, 42, 33, 3, 43, 34, 4, 44, 36, 5, 45, 37, 6, 46, 38, 7, 47, 39, 8, 48, 30, 9, 49, 29, 10, 50, 27, 11, 51, 26, 12, 52, 25, 13, 53, 19, 14, 54, 20, 15, 55, 21, 16, 56, 22, 17, 57, 23, 18, 28,
  24, 58, 70, 60, 71, 59, 72, 61, 73, 67, 74, 64, 75, 77, 65, 62, 69, 63, 76, 68, 66, -1, 78, 35, -1, -1, -1, -1, -1, -1, -1, 124, -1, 159, 160, 80, 81, 82];

/** The unit's own limits, where they are not 0 to 255. A value past them can stop the unit: every message is held inside. */
const LIMITS = '0:0-63 79:0-6 83:0-1 84:0-1 85:0-1 86:0-1 87:0-1 88:0-1 89:0-1 90:0-1 91:0-1 80:0-4 81:0-4 82:0-4 93:0-1 94:0-1 95:0-99 96:0-99 97:0-99 98:0-1 99:0-1 100:0-1 101:0-1 102:0-1 103:0-8 104:0-63 105:0-50 106:0-50 107:1-128 108:0-1 109:0-1 110:0-50 111:0-255 112:0-2 113:0-1 114:0-1 115:0-1 116:1-11 117:0-5 118:0-50 119:0-1 120:0-11 121:0-21 122:0-1 123:0-1 125:0-11 126:0-10 127:0-10 128:0-10 129:0-50 130:0-1 131:1-48 132:1-48 135:0-4 136:0-4 137:0-11 138:0-11 139:0-11 140:0-63 141:1-8 143:0-10 144:0-31 145:0-1 146:0-1 147:0-1 148:0-1 149:0-2 151:0-20 152:0-2 153:0-93 154:0-2 156:1-49 157:0-2 158:0-93 161:0-50 162:0-4 163:0-1 164:0-4 166:0-3 167:0-1 168:0-99 169:0-1 170:0-1 171:0-4 172:0-2 174:1-11 175:1-11 176:0-1 177:0-63 178:0-3 179:0-3 180:0-3 181:0-3 182:0-3 183:0-3 185:0-10 186:0-10 187:0-10 188:0-10 189:0-10 190:0-10 197:0-1 198:0-1 199:0-63';
const limitOf = new Map(LIMITS.split(' ').map((t) => { const [, p, a, b] = /^(\d+):(\d+)-(\d+)$/.exec(t).map(Number); return [p, [a, b]]; }));
export const limits = (p) => limitOf.get(p) ?? [0, 255];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// ------------------------------------------------------------------ the sound's own fields
export const tempo = (d) => d[AT.tempo] | (d[AT.tempo + 1] << 8);
export function setTempo(d, v) {
  const t = clamp(Math.round(v), 1, 500);
  d[AT.tempo] = t & 255; d[AT.tempo + 1] = t >> 8;
  d[155] = Math.min(255, t); d[142] = t - d[155]; // the unit keeps it as two bytes it adds
}
export const name = (d) => String.fromCharCode(...d.slice(AT.name, AT.name + 4)).trimEnd();
export function setName(d, s) { for (let i = 0; i < 4; i++) { const c = String(s).charCodeAt(i); d[AT.name + i] = c >= 32 && c < 127 ? c : 32; } }
export const step = (d, i) => [d[AT.steps + 2 * i], d[AT.steps + 2 * i + 1]];
export function setStep(d, i, note, gate) { d[AT.steps + 2 * i] = clamp(note, 0, 128); d[AT.steps + 2 * i + 1] = clamp(gate, 0, 2); }
export const isOwnTarget = (source, p) => OWN[source].includes(p);
/** A link as the unit keeps it: on or off, and its depth (1 to 255; 0: never set, which plays as 255). */
export const link = (d, p, s) => { const a = targetAt.get(p); return { on: (d[a] >> s) & 1, depth: d[a + 1 + s] }; };
export function setLink(d, p, s, on, depth) { const a = targetAt.get(p); if (isOwnTarget(s, p)) return; d[a] = on ? d[a] | (1 << s) : d[a] & ~(1 << s); d[a + 1 + s] = on ? depth & 255 : 0; }

export function initSound() {
  const d = new Uint8Array(SOUND_SIZE);
  for (let p = 0; p < PARAMS; p++) d[p] = limits(p)[0];
  const op = (vol, wave, mult, adsr, v, m) => { d[vol] = v; d[wave] = 0; d[mult] = multByte(m); adsr.forEach((p, i) => { d[p] = [240, 96, 224, 112][i]; }); };
  op(2, 4, 5, [6, 7, 8, 9], 0, 1); op(10, 11, 12, [13, 14, 15, 16], 0, 1); op(17, 18, 19, [20, 21, 22, 23], 0, 1); op(24, 25, 26, [27, 28, 29, 30], 255, 1);
  op(32, 34, 36, [37, 38, 39, 40], 0, 1); op(41, 42, 43, [44, 45, 46, 47], 0, 1);
  d[104] = 63;
  d[48] = 255; d[54] = 255; d[92] = 85; d[150] = 255; d[131] = d[132] = 2; d[105] = d[106] = 3; d[156] = 25; d[107] = 16; d[108] = 1; d[141] = 8; d[110] = d[118] = 28; d[133] = d[134] = 128; d[164] = 1; d[174] = 1; d[175] = 4;
  for (const p of [83, 84, 85]) d[p] = 1;
  setTempo(d, 120); setName(d, 'INIT'); d[AT.gate] = 100;
  return d;
}
/** Every value inside the unit's limits. */
export function safe(data) {
  const d = initSound();
  d.set(Uint8Array.from(data).subarray(0, SOUND_SIZE));
  for (let p = 0; p < PARAMS; p++) { const [a, b] = limits(p); d[p] = clamp(d[p], a, b); }
  if (d[79] === 1) { d[125] = 0; if (d[103] === 7) d[103] = 0; } // Unison has no chords: the unit switches them off
  if (d[113] && d[130]) d[130] = 0; // the sequencer and the arpeggiator do not run together
  setTempo(d, tempo(d)); setName(d, String.fromCharCode(...d.slice(AT.name, AT.name + 4)));
  d[AT.gate] = clamp(d[AT.gate], 1, 100); d[AT.time] = clamp(d[AT.time], 0, 2);
  for (let i = 0; i < STEPS; i++) setStep(d, i, ...step(d, i));
  for (const p of TARGETS) for (let s = 0; s < SOURCES; s++) { const l = link(d, p, s), a = targetAt.get(p); if (isOwnTarget(s, p)) { d[a] &= ~(1 << s); d[a + 1 + s] = 0; } else setLink(d, p, s, l.on, l.depth); d[a] &= 31; }
  return d;
}

// ------------------------------------------------------------------ the multiple
/** The multiples of the OPL3 in fader order. Bit n of parameter 104: operator n+1 counts so; without it the byte is the chip's own number x 16. */
export const MULTIPLES = [0.5, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 15];
const CHIP_MULT = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 10, 11, 11, 12, 12];
export const multByte = (i) => Math.floor(((i + 0.5) * 256) / 13);
export const multiple = (d, at, op) => ((d[104] >> (op - 1)) & 1 ? (d[at] * 13) >> 8 : CHIP_MULT[d[at] >> 4]);
export function setMultiple(d, at, op, i) { d[at] = multByte(clamp(i, 0, 12)); d[104] |= 1 << (op - 1); }

// ------------------------------------------------------------------ the preset message (245 packed bytes)
export const PRESET_BYTES = 214;
export function pack(bytes) {
  const out = [];
  for (let i = 0; i < bytes.length; i += 7) { const c = Array.from(bytes.slice(i, i + 7)); out.push(c.reduce((a, v, j) => a | ((v >> 7) << j), 0), ...c.map((v) => v & 127)); }
  return out;
}
export function unpack(bytes) {
  const out = [];
  for (let i = 0; i < bytes.length; i += 8) for (let j = 1; j < 8 && i + j < bytes.length; j++) out.push(bytes[i + j] | (((bytes[i] >> (j - 1)) & 1) << 7));
  return out;
}
const u8 = (m) => Uint8Array.from(m);
/** The four envelope faders that move a whole layer come after the parameters; the unit does not take them from a preset. */
const layerCopies = (d) => [6, 7, 8, 9, 37, 38, 39, 40].map((p) => d[p]);
export function presetMessage(data) {
  const d = safe(data), t = tempo(d);
  return u8([...HEAD_PRESET, 3, ...pack([...d.slice(0, PARAMS), ...layerCopies(d), t & 127, t >> 7, ...d.slice(AT.name, AT.name + 4)]), 0xf7]);
}
export const PRESET_REQUEST = u8([...HEAD_PRESET, 6, 0xf7]);
/** A preset message into a sound: its steps, links, gate and pressure time stay as they are in `d`. */
export function putPreset(d, b) {
  d.set(b.slice(0, PARAMS), 0);
  setTempo(d, b[208] | (b[209] << 7));
  setName(d, String.fromCharCode(...b.slice(210, 214)));
  return d;
}

// ------------------------------------------------------------------ the editor's messages
const two = (v) => [v & 127, (v >> 7) & 127];
export const cmd = (c, ...b) => u8([...HEAD, c, ...b, 0xf7]);
export const setParam = (p, v) => cmd(CMD.setParam, ...two(p), ...two(v));
export const setControl = (id, v) => cmd(CMD.setControl, id, ...two(v));
export const setSetting = (n, v) => cmd(CMD.setSetting, ...two(n), ...two(v));
/** Two values of the preset that only the unit's controls reach. */
export const CONTROL = { gate: 122, time: 123 };
export function stepMessage(d, i) { const [n, g] = step(d, i); return cmd(CMD.setStep, i, n >> 7, n & 127, g, (i + n + g) & 127); }
export function linkMessage(d, p) {
  const v = Array.from({ length: SOURCES }, (_, s) => link(d, p, s).depth), mask = d[targetAt.get(p)] & 31;
  return cmd(CMD.setLink, ...two(p), mask, v.reduce((a, x, s) => a | ((x >> 7) << s), 0), ...v.map((x) => x & 127), ((p & 127) + (p >> 7) + mask + v.reduce((a, x) => a + x, 0)) & 127);
}
const text = (s) => { const b = Array.from(String(s), (c) => c.charCodeAt(0) & 127); return [b.length, ...b]; };
export const fileMessage = (op, from, to, tag = 1) => cmd(CMD.file, tag, op, ...text(from), ...text(to));
export const path = (folder, file) => `/${folder}/${file}`;
export const TFM = /\.tfm$/i;

/** One message of the unit (or to it), read; null when it is not whole or not a TWISTfm's. */
export function parse(raw) {
  const m = raw, n = m?.length ?? 0;
  if (n < 7 || m[0] !== 0xf0 || m[n - 1] !== 0xf7) return null;
  for (let i = 1; i < n - 1; i++) if (m[i] > 127) return null;
  if (HEAD_PRESET.every((v, i) => m[i] === v)) {
    if (m[5] === 3 && n === 252) return { kind: 'preset', bytes: unpack(m.slice(6, -1)) };
    if (m[5] === 6 && n === 7) return { kind: 'request' };
    if (m[5] === 1 && n === 11) return { kind: 'param', param: (m[6] << 7) | m[7], value: (m[8] << 7) | m[9], write: true };
    return null;
  }
  if (!HEAD.every((v, i) => m[i] === v)) return null;
  const c = m[5], b = m.slice(6, -1), w = (i) => b[i] | (b[i + 1] << 7), sum = (to) => b.slice(0, to).reduce((a, x) => a + x, 0) & 127;
  const linkOf = () => { const v = Array.from({ length: SOURCES }, (_, s) => b[4 + s] | (((b[3] >> s) & 1) << 7)); return { param: w(0), mask: b[2], depth: v, ok: b[9] === ((b[0] + b[1] + b[2] + v.reduce((a, x) => a + x, 0)) & 127) }; };
  if ((c === CMD.isParam || c === CMD.setParam) && b.length === 4) return { kind: 'param', param: w(0), value: w(2), write: c === CMD.setParam };
  if ((c === CMD.isSetting || c === CMD.setSetting) && b.length === 4) return { kind: 'setting', n: w(0), value: w(2), write: c === CMD.setSetting };
  if ((c === CMD.isControl || c === CMD.setControl) && b.length === 3) return { kind: 'control', id: b[0], value: w(1), write: c === CMD.setControl };
  if ((c === CMD.isStep || c === CMD.setStep) && b.length === 5) { const note = (b[1] << 7) | b[2]; return b[4] === ((b[0] + note + b[3]) & 127) ? { kind: 'step', step: b[0], note, gate: b[3], write: c === CMD.setStep } : null; }
  if ((c === CMD.isLink || c === CMD.setLink) && b.length === 10) { const l = linkOf(); return l.ok ? { kind: 'link', ...l, write: c === CMD.setLink } : null; }
  if (c === CMD.isLinks && b.length >= 5) {
    const count = b[2], check = b.length - 2, high = b.reduce((a, x, i) => a + (i >= 3 && i < check && i % 5 === 1 ? x : 0), 0); // the top bits of the depths are not in the checksum
    if (b.length !== 5 + 5 * count || ((sum(check) - high) & 127) !== b[check]) return null;
    return { kind: 'links', page: b[0], last: !!b[1], tag: b[b.length - 1], links: Array.from({ length: count }, (_, i) => { const e = 3 + 5 * i; return { param: w(e), source: b[e + 2], depth: (b[e + 3] << 7) | b[e + 4] }; }) };
  }
  const names = (at) => { const out = []; let i = at + 1; for (let k = 0; k < b[at]; k++) { const l = b[i + 2]; if (l === undefined || i + 3 + l > b.length - 1) return null; out.push({ index: w(i), name: String.fromCharCode(...b.slice(i + 3, i + 3 + l)) }); i += 3 + l; } return i === b.length - 1 ? out : null; };
  if (c === CMD.isFolders && b.length >= 8) { const l = names(6); return l && sum(b.length - 1) === b[b.length - 1] ? { kind: 'folders', current: w(0), count: w(2), page: b[4], last: !!b[5], list: l } : null; }
  if (c === CMD.isFiles && b.length >= 10) { const l = names(8); return l && sum(b.length - 1) === b[b.length - 1] ? { kind: 'files', folder: w(0), current: b[2] === 127 && b[3] === 127 ? null : w(2), count: w(4), page: b[6], last: !!b[7], list: l } : null; }
  if (c === CMD.placeDone && b.length === 6) return { kind: 'place', op: b[0], status: b[1], folder: w(2), file: w(4) };
  if (c === CMD.fileDone && b.length === 3) return { kind: 'file', tag: b[0], op: b[1], status: b[2] };
  if (c === CMD.error && b.length === 3) return { kind: 'error', code: b[0], n: w(1) };
  if (c === CMD.controlError && b.length === 2) return { kind: 'error', code: b[0], n: b[1] };
  if (c === CMD.changed) return { kind: 'changed' };
  return { kind: 'command', cmd: c, body: Array.from(b) };
}
/** The answer to a file command, as a reason; null when it was done. */
export function fileError(m) {
  if (m?.kind !== 'file' || !m.status) return null;
  return { 1: 'The card did not take it.', 2: 'The file is not on the card any more. Read the names again.', 4: 'A file with this name is there already.' }[m.status] ?? `The TWISTfm did not take the file command (${m.status}).`;
}

// ------------------------------------------------------------------ the settings of the unit
export const SETTINGS = [2, 9, 13, 23, 22, 25, 24, 10, 12, 14, 8, 7, 27, 30, 31, 28];
export const SETTING_LIMITS = { 2: [1, 17], 7: [0, 15], 8: [0, 2], 9: [0, 1], 10: [1, 128], 12: [0, 1], 13: [0, 1], 14: [0, 6], 22: [0, 1], 23: [0, 2], 24: [1, 48], 25: [1, 48], 27: [0, 1], 28: [1, 49], 30: [0, 1], 31: [0, 3] };
export const SETTINGS_SIZE = 32;
export function initSettings() { const d = new Uint8Array(SETTINGS_SIZE); for (const n of SETTINGS) d[n] = SETTING_LIMITS[n][0]; d[24] = d[25] = 48; d[28] = 25; d[10] = 49; return d; }
