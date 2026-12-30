// Hammond organs with drawbars by controller and settings by NRPN (XK-3, XB-2), from their manuals alone (fromDocs): docs/devices/hammond-xk3.md.
// A setting cannot be asked for: live-rows.js keeps what the page knows. Drawbars: controllers 80 to 82, value = 9 x bar + level (0-8).
import { liveObject } from './live-rows.js';

export const FEET = ["16'", "5 1/3'", "8'", "4'", "2 2/3'", "2'", "1 3/5'", "1 1/3'", "1'"];
/** A setting by NRPN: at = [LSB, MSB]. wide: a value of 14 bits. */
export const nrpn = (key, section, group, label, at, o = {}) => ({ key, section, group, label, at, ...o });
/** A row of drawbars. cc: its controller; part: how far its channel is above the upper one. */
export const drawbars = (key, section, group, cc, part, feet = FEET, colour) => feet.map((f, i) => ({ key: `${key}${i}`, section, group, label: f, bar: colour, control: 'drawbar', cc, part, step: i, min: 0, max: 8 }));
export const values = (a, b, f = String) => ({ options: Array.from({ length: b - a + 1 }, (_, i) => [a + i, f(a + i)]) });
/** A key as on the display of the unit: 36 is 1C. */
export const keyName = (v) => `${Math.floor(v / 12) - 2}${['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][v % 12]}`;

const channel = (ctx, part = 0) => ((ctx?.channel ?? 0) + part) & 15;
/** on: what a switch sends for On. A row with program: { out(value) -> [bank or null, number], in(bank or null, number) -> value or null } goes by program change. */
export function hammondObject({ rows, on = 1, ...o }) {
  const byNrpn = new Map(rows.filter((r) => r.at).map((r) => [r.at.join(':'), r])), bars = rows.filter((r) => r.cc), choosers = rows.filter((r) => r.program);
  const out = (r, v) => (r.control === 'switch' ? (v ? on : 0) : v);
  const messages = (r, v, ctx) => {
    const c = 0xb0 | channel(ctx, r.part);
    if (r.cc) return [[c, r.cc, 9 * r.step + v]];
    if (r.program) { const [bank, n] = r.program.out(v); return [...(bank === null ? [] : [[c, 0, bank], [c, 0x20, 0]]), [0xc0 | (c & 15), n]]; }
    return [[c, 0x62, r.at[0]], [c, 0x63, r.at[1]], ...(r.wide ? [[c, 6, v >> 7], [c, 0x26, v & 127]] : [[c, 6, out(r, v)]])];
  };
  const last = {}; // the NRPN and bank number that came last on a channel
  const read = (raw, ctx) => {
    const ch = raw[0] & 15, kind = raw[0] & 0xf0, [, a, b] = raw, now = (last[ch] ??= {});
    if (kind === 0xc0) { const r = choosers.find((x) => channel(ctx, x.part) === ch); if (!r) return null; const v = r.program.in(now.bank ?? null, a); return v === null ? 'new' : [r, v]; }
    if (kind !== 0xb0) return null;
    const bar = bars.find((r) => r.cc === a && channel(ctx, r.part) === ch && r.step === Math.floor(b / 9)); if (bar) return [bar, b % 9];
    if (a === 0) now.bank = b;
    if (ch !== channel(ctx)) return null;
    if (a === 0x62) now.lsb = b; else if (a === 0x63) now.msb = b; else if (a === 0x64 || a === 0x65) now.lsb = null;
    const r = a === 6 || a === 0x26 ? byNrpn.get(`${now.lsb}:${now.msb}`) : null; if (!r) return null;
    if (r.wide) { if (a === 6) { now.high = b; return null; } return now.high === undefined ? null : [r, (now.high << 7) | b]; }
    return a === 6 ? [r, b] : null;
  };
  return liveObject({ rows, messages, read, ...o });
}

/** The dumps that the unit starts from its panel: packets of 128 bytes (or `bytes`) as hexadecimal digits. model: [high, low]; types: [[code, name]]. */
export function hammondDumps({ name, model, types, bytes = 128 }) {
  const own = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x55 && raw[3] === model[0] && raw[4] === model[1];
  const isPacket = (raw) => own(raw) && raw[5] === 0x11 && raw.length === 2 * bytes + 11 && types.some(([t]) => t === raw[6]);
  const good = (raw) => isPacket(raw) && (raw.slice(9, 9 + 2 * bytes).reduce((x, b) => x ^ b, 0) & 127) === raw[9 + 2 * bytes];
  const packet = (dev, type, n, data) => { const digits = Array.from(data, (x) => [...x.toString(16).toUpperCase().padStart(2, '0')].map((c) => c.charCodeAt(0))).flat(); return [0xf0, 0x55, dev, ...model, 0x11, type, n >> 7, n & 127, ...digits, digits.reduce((x, b) => x ^ b, 0) & 127, 0xf7]; };
  return {
    good, packet,
    isOwn: own, recognise: isPacket,
    gapAfter: (raw) => (isPacket(raw) ? 100 : 0), // the unit writes 128 bytes; it answers each packet, and takes the next one also without a wait for the answer
    describe: (raw) => { if (!own(raw)) return null; if (isPacket(raw)) return `${name}: ${types.find(([t]) => t === raw[6])[1]}, packet ${(raw[7] << 7) | raw[8]}${good(raw) ? '' : ' (check sum wrong)'}`; return raw[5] === 0x14 ? `${name}: answer to a packet${raw[6] ? (raw[6] === 6 ? ', memory protected' : ', check sum wrong') : ''}` : `${name}: a message`; },
    libraryItems: (msgs) => types.flatMap(([t, label]) => { const l = msgs.filter((m) => isPacket(m) && m[6] === t); return l.length ? [{ key: `dump${t}`, label, name: '', object: null, msgs: l }] : []; }),
  };
}
/** A unit for the demo: it follows what comes in. */
export const follow = (objects) => () => { const state = Object.fromEntries(objects.map((o) => [o.key, o.init()])); return { state, handle(raw, ctx) { for (const o of objects) state[o.key] = o.receive(raw, state[o.key], ctx) ?? state[o.key]; return []; } }; };
