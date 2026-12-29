// Casio MZ-2000: its messages F0 44 7E 02 00 <device> <type> ... F7, from the MIDI Implementation (chapter 4). The commands have the names of
// casio-codec.js, so casio-image.js reads and writes this unit too.
// The unit finds a parameter by category, type, section, set number, block numbers and parameter number. Here that is two numbers:
//   cat    category + 16 x type (AREA)
//   block  128 x hi + lo; what hi and lo mean for each category: pathOf

import { CMD } from './casio-codec.js';

const HEAD = [0xf0, 0x44, 0x7e, 0x02, 0x00], ALL = 0x7f, RAM = 0x2f00, MODIFY = 0x20;
const ACT = { set: 0x40, ask: 0x41, send: 0x42, request: 0x43, sendHand: 0x44, requestHand: 0x45, ack: 0x46, reject: 0x47, error: 0x48 };
export const AREA = { patch: 1, organ: 0x22, mixer: 4, drum: 0x55, macro: 0xc5 };
/** The effects: a category for each effect type. */
export const fxArea = (type) => 3 + 16 * type;
export const fxTypeOf = (cat) => ((cat & 15) === 3 ? cat >> 4 : null);
const WORDS = 64; // a packet carries 64 words of 16 bits at most
const r14 = (b, i) => b[i] | (b[i + 1] << 7), w14 = (v) => [v & 127, (v >> 7) & 127];
// type and memory numbers are written as two bytes of seven bits: 2F00H goes out as 00 2F (example 1 of 4.4.4.10)
const rId = (b, i) => b[i] | (b[i + 1] << 8), wId = (v) => [v & 127, (v >> 8) & 127];
const frame = (act, body = []) => Uint8Array.from([...HEAD, ALL, act, ...body, 0xf7]);
const sum = (l) => (128 - (l.reduce((a, x) => a + x, 0) & 127)) & 127;

/** Where a block is: section, set number and the block numbers inside the set. */
function pathOf(cat, param, block) {
  const hi = block >> 7, lo = block & 127;
  switch (cat & 15) {
    case 1: return { section: 0, set: 0, blocks: param >= 0x98 ? [0, 0, lo, 0, 0] : [0, 0, lo] }; // lo: the part, or the place of an effect
    case 2: return { section: hi, set: lo, blocks: [0, 0, 0] }; // hi: 0 stored user tones, 1 the tones that sound
    case 3: return { section: lo, set: 0, blocks: [0] }; // lo: the place of the effect
    case 4: return { section: 0, set: 0, blocks: [0, hi, lo] }; // hi: part, DSP or drum map; lo: key
    default: return { section: 0, set: hi, blocks: [0, lo] }; // hi: drum map or DSP; lo: key, segment or controlled setting
  }
}
function blockOf(cat, { section, set, blocks }) {
  const [, b = 0, c = 0] = blocks;
  return { 1: c, 2: 128 * section + set, 3: section, 4: 128 * b + c }[cat & 15] ?? 128 * set + b;
}
const isArray = (cat, param) => (fxTypeOf(cat) !== null || cat === AREA.macro ? param === 0 : cat === AREA.patch ? param === 0x77 || param === 0x9d : cat === AREA.organ && param === 8);
const bytesOf = (bits) => Math.ceil(bits / 7);

function single(act, { cat, blocks: [block = 0] = [], param, index = 0 }, count, bits, data = []) {
  const p = pathOf(cat, param, block), arr = isArray(cat, param);
  return frame(act, [MODIFY, cat & 15, ...wId(cat >> 4), ...wId(RAM), ...w14(p.section), ...w14(p.set), ...w14(param), (arr ? 0x40 : 0) | ((p.blocks.length - 1) << 2), ...p.blocks,
    ...(arr ? [(index >> 7) & 127, index & 127, count] : []), bits - 1, ...data]);
}
const askParam = (place, count = 1, bits = 7) => single(ACT.ask, place, count, bits);
function setParam(place, values, bits) {
  const l = [].concat(values); return single(ACT.set, place, l.length, bits, l.flatMap((v) => Array.from({ length: bytesOf(bits) }, (_, i) => Math.floor(v / 2 ** (7 * i)) & 127)));
}
/** One parameter message, or null: {cmd, cat, mem, number, blocks, param, index, count, values(bits)}. */
function readParam(raw) {
  const m = parse(raw); if (!m || ![CMD.set, CMD.ask].includes(m.cmd) || m.system) return null;
  const b = m.body; if (b.length < 14 || b[0] !== MODIFY || rId(b, 4) !== RAM) return null;
  const cat = (b[1] & 15) + 16 * rId(b, 2), param = r14(b, 10) + ((b[12] & 3) << 14), n = ((b[12] >> 2) & 15) + 1, arr = !!(b[12] & 0x40), blocks = Array.from(b.slice(13, 13 + n)); let at = 13 + n, index = 0, count = 1;
  if (arr) { index = (b[at] << 7) | b[at + 1]; count = b[at + 2]; at += 3; }
  const w = bytesOf((b[at] & 31) + 1), l = b.slice(at + 1);
  const values = () => (l.length === w * count ? Array.from({ length: count }, (_, i) => Array.from(l.slice(w * i, w * (i + 1))).reduce((a, x, k) => a + x * 2 ** (7 * k), 0)) : []);
  return { cmd: m.cmd, cat, mem: 0, number: 0, blocks: [blockOf(cat, { section: r14(b, 6), set: r14(b, 8), blocks })], param, index, count, values };
}

/** A command to the whole sound source (4.2). */
export const SYSTEM = { midiSetup: 0x20, resetSound: 0x21, clearDsp: 0x22 };
export const system = (id, value) => frame(0, [0, id, value]);

const setOf = (cat, block, param = 0) => { const p = pathOf(cat, param, block); return [cat & 15, ...wId(cat >> 4), ...wId(RAM), ...w14(p.section), ...w14(p.set)]; };
const control = (cmd) => frame({ [CMD.ack]: ACT.ack, [CMD.reject]: ACT.reject, [CMD.error]: ACT.error }[cmd]);
const askBulk = (cat, block = 0) => frame(ACT.requestHand, [...setOf(cat, block), 1, 0]);
/** A whole set as packets; the unit answers each one before the next goes (awaitOnSend). data: bytes, two for each word, the high one first. */
function writeSet(cat, block, data) {
  const out = [];
  for (let at = 0; at < data.length; at += 2 * WORDS) {
    const l = data.slice(at, at + 2 * WORDS), body = [...setOf(cat, block), (at / 2) >> 14, ((at / 2) >> 7) & 127, (at / 2) & 127, l.length / 2];
    for (let i = 0; i < l.length; i += 2) { const v = (l[i] << 8) | l[i + 1]; body.push(v & 127, (v >> 7) & 127, v >> 14); }
    out.push(frame(ACT.sendHand, [...body, sum(body)]));
  }
  return out;
}
/** What one message is, or null: {cmd: a CMD of casio-codec.js or null, system, cat, block, offset (words), words, data, crc, hand}. */
export function parse(raw) {
  if (!raw || raw.length < 8 || HEAD.some((b, i) => raw[i] !== b) || raw[raw.length - 1] !== 0xf7) return null;
  const act = raw[6], b = raw.slice(7, -1), m = { dev: raw[5], act, cmd: null, body: b };
  if (act < 2) return b.length > 1 && b[0] === 0 ? { ...m, cmd: act ? CMD.ask : CMD.set, system: b[1], value: b[2] } : null;
  if (act === ACT.set || act === ACT.ask) return { ...m, cmd: act === ACT.set ? CMD.set : CMD.ask };
  const one = { [ACT.ack]: CMD.ack, [ACT.reject]: CMD.reject, [ACT.error]: CMD.error }[act]; if (one !== undefined) return { ...m, cmd: one };
  if (act < ACT.send || act > ACT.requestHand || b.length < 9) return act >= ACT.send && act <= ACT.requestHand ? null : m;
  m.cat = (b[0] & 15) + 16 * rId(b, 1); m.block = blockOf(m.cat, { section: r14(b, 5), set: r14(b, 7), blocks: [] });
  if (act === ACT.request || act === ACT.requestHand) return { ...m, cmd: CMD.askBulk };
  const words = b[12], l = b.slice(13, -1); if (b.length < 14 || l.length !== 3 * words) return null;
  m.cmd = CMD.bulk; m.hand = act === ACT.sendHand; m.offset = (b[9] << 14) | (b[10] << 7) | b[11]; m.words = words; m.crc = sum(b.slice(0, -1)) === b[b.length - 1]; m.data = [];
  for (let i = 0; i < l.length; i += 3) { const v = l[i] | (l[i + 1] << 7) | ((l[i + 2] & 3) << 14); m.data.push(v >> 8, v & 255); }
  return m;
}
/** The answer a packet of a handshake waits for (def.answer), or null. */
function answer(raw) { const m = parse(raw); return m?.cmd === CMD.bulk && m.hand ? control(m.crc ? CMD.ack : CMD.error) : null; }
/** The whole sets in a list of messages: [{cat, block, data, raws, good, open}]. A packet sent again takes the place of the damaged one.
 *  open: the last packet is a full one, so nothing says that the set ends there. */
function sets(raws) {
  const out = []; let cur = null;
  for (const raw of raws) {
    const m = parse(raw); if (m?.cmd !== CMD.bulk) continue;
    if (!cur || cur.cat !== m.cat || cur.block !== m.block || (m.offset === 0 && cur.packets.get(0)?.m.crc)) { cur = { cat: m.cat, block: m.block, packets: new Map() }; out.push(cur); }
    if (!cur.packets.get(m.offset)?.m.crc) cur.packets.set(m.offset, { m, raw });
  }
  return out.map(({ cat, block, packets }) => {
    const l = [...packets].sort((a, b) => a[0] - b[0]).map(([, x]) => x); let at = 0, good = true;
    for (const { m } of l) { good &&= m.crc && m.offset === at; at += m.words; }
    return { cat, block, good, open: l.at(-1).m.words === WORDS, raws: l.map((x) => x.raw), data: Uint8Array.from(l.flatMap((x) => x.m.data)) };
  });
}
export const lastPacket = (raw) => { const m = parse(raw); return m?.cmd === CMD.bulk && m.words < WORDS; };
export const X = { askParam, setParam, readParam, parse, answer, sets, writeSet, askBulk, control };
