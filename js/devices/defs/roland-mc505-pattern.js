// Roland MC-505 and JX-305: the pattern in use, as their BULK pages send it and take it (docs/devices/roland-mc505.md). Data here:
// head (name, measure, tempo, mutes, outputs; the JX-305 also its keyboard mode), 36 effect bytes, 9 bytes for each of parts 1-7
// and R, then the events of 8 bytes each. On the wire the events are one stream of 7-bit pieces, high bit first.
import { dt1Chunks, parseDt1, rq1, addrToInt, intToAddr } from '../../core/midi/roland.js';
import { NOTE_GROUPS } from './roland-mc505-fw.js';

export const MODEL = [0x00, 0x0b];
export const PPQ = 96, FX = 36, PART = 9, PARTS = 8, NAME = 16;
export const MUTE_PART = 14; // the part code of mute and tempo events
export const GROUPS = ['BD', 'SD', 'HH', 'CLP', 'CYM', 'TOM/PERC', 'HIT', 'OTHERS'];
/** The unit's ninth group: notes of part R outside the rhythm set's keys. It has no mute button. */
export const OTHER_KEYS = 'Outside the keys';
/** The parts in the order their 9 bytes have: 1-7, then R. */
export const PART_KEYS = ['1', '2', '3', '4', '5', '6', '7', 'R'];
const CODE = { ...Object.fromEntries(PART_KEYS.map((k, i) => [k, i === 7 ? 9 : i])), M: MUTE_PART };
const KEY = Object.fromEntries(Object.entries(CODE).map(([k, c]) => [c, k]));
export const PATTERN_PARTS = [
  { key: 'R', label: 'R', kind: 'drum', channel: 9, kit: 'rhythm' },
  ...[1, 2, 3, 4, 5, 6, 7].map((n) => ({ key: String(n), label: String(n), kind: 'melodic', channel: n - 1 })),
  { key: 'M', label: 'Mute and tempo', kind: 'melodic', channel: null },
];
export const KIT = { key: 'rhythm', label: 'Rhythm set', note: 'Which sound a key has depends on the rhythm set of part R. The groups are those of its mute buttons.', map: NOTE_GROUPS.flatMap((g, note) => (g < 8 ? [{ note, sound: GROUPS[g], label: `${note} ${GROUPS[g]}` }] : [])) };

/** Marks a pattern whose keyboard settings are its own; without it the JX-305 keeps its own. */
const MARK = Array.from('RolandJX-305    ', (c) => c.charCodeAt(0)), MARK_AT = 127;
export const hasKeyboard = (d) => MARK.every((b, i) => d[MARK_AT + i] === b);
export const setKeyboard = (d, on) => { MARK.forEach((b, i) => { d[MARK_AT + i] = on ? b : 32; }); };

const A = (...b) => addrToInt(b);
const HEAD_AT = A(0x30, 0, 0, 0), FX_AT = A(0x30, 0, 0x20, 0), PART_AT = A(0x30, 0, 0x40, 0), EVENTS_AT = A(0x40, 0, 0, 0);
/** Offsets in the data; `head` is 119 bytes on the MC-505, 143 on the JX-305. */
export const layout = (head) => ({ head, fx: head, parts: head + FX, events: head + FX + PARTS * PART });
/** Where head value `code` (20 and up, two nibbles) is. */
export const codeAt = (code) => 23 + 2 * (code - 20);

// ------------------------------------------------------------------ 7-bit pieces
export function toSeptets(bytes) {
  const out = [];
  let acc = 0, n = 0;
  for (const b of bytes) { acc = (acc << 8) | b; n += 8; while (n >= 7) { n -= 7; out.push((acc >> n) & 127); } acc &= (1 << n) - 1; }
  if (n) out.push((acc << (7 - n)) & 127);
  return out;
}
/** Whole 8-byte events only: what fills up the last message is left out. */
export function fromSeptets(list) {
  const out = [];
  let acc = 0, n = 0;
  for (const b of list) { acc = (acc << 7) | b; n += 7; if (n >= 8) { n -= 8; out.push((acc >> n) & 255); acc &= (1 << n) - 1; } }
  return Uint8Array.from(out.slice(0, out.length - (out.length % 8)));
}

// ------------------------------------------------------------------ messages
export const patternRequest = (dev) => rq1(MODEL, dev, [0x30, 0, 0, 0], 0x0fffffff);
export function patternMessages(data, head, dev) {
  const d = fitted(data, head), L = layout(head), put = (at, bytes) => dt1Chunks(MODEL, dev, intToAddr(at), Array.from(bytes));
  const events = d.subarray(L.events);
  return [
    ...put(HEAD_AT, d.subarray(0, head)), ...put(FX_AT, d.subarray(L.fx, L.parts)),
    ...PART_KEYS.flatMap((_k, i) => put(PART_AT + i * 128, d.subarray(L.parts + i * PART, L.parts + (i + 1) * PART))),
    ...(events.length ? put(EVENTS_AT, toSeptets(events)) : []),
  ];
}
export const isPatternMessage = (raw) => { const p = parseDt1(raw, MODEL); return !!p?.ok && (p.addr[0] === 0x30 || p.addr[0] === 0x40); };
/** Puts messages together: take(raw) -> was it one; ready() -> every fixed byte is there and the events fill the pattern. */
export function collector(head) {
  const L = layout(head), fixed = new Uint8Array(L.events), have = new Uint8Array(L.events), stream = [];
  const complete = () => have.every(Boolean);
  const data = () => {
    let n = 0;
    while (stream[n] !== undefined) n++;
    const events = fromSeptets(stream.slice(0, n)), d = new Uint8Array(L.events + events.length);
    d.set(fixed); d.set(events, L.events);
    return d;
  };
  return {
    take(raw) {
      const p = parseDt1(raw, MODEL);
      if (!p?.ok || (p.addr[0] !== 0x30 && p.addr[0] !== 0x40)) return false;
      const a = addrToInt(p.addr);
      p.data.forEach((b, i) => {
        const at = a + i;
        if (at >= EVENTS_AT) { stream[at - EVENTS_AT] = b; return; }
        const part = (at - PART_AT) >> 7;
        const o = at >= PART_AT ? (part < PARTS && ((at - PART_AT) & 127) < PART ? L.parts + part * PART + ((at - PART_AT) & 127) : -1)
          : at >= FX_AT ? (at - FX_AT < FX ? L.fx + at - FX_AT : -1) : at - HEAD_AT < head ? at - HEAD_AT : -1;
        if (o >= 0) { fixed[o] = b; have[o] = 1; }
      });
      return true;
    },
    complete, data,
    ready() { if (!complete() || !stream.length) return false; const d = data(); return eventTicks(d.subarray(L.events)) >= ticksOf(d); },
  };
}

// ------------------------------------------------------------------ the pattern as the groove pages show it
const pair = (d, at) => (d[at] << 4) | d[at + 1];
export const tempoOf = (d) => (d[19] << 12) | (d[20] << 8) | (d[21] << 4) | d[22];
export const ticksOf = (d) => Math.round(((d[18] + 1) * PPQ * 4 * d[16]) / (d[17] || 4));
const eventTicks = (ev) => { let t = 0; for (let o = 0; o < ev.length; o += 8) t += ev[o]; return t; };
export const nameOf = (d) => String.fromCharCode(...d.subarray(0, NAME)).trimEnd();
const word = (e) => (e[6] << 8) | e[7];

/** Controller of an event: a controller number, or a word for the other kinds. */
function ctlOf(e) {
  const [, code, , , kind, a, b] = e;
  if (code === 0x8e) return { ctl: a, value: b };
  if (code === 0x8d) return { ctl: `poly${a}`, value: b };
  if (code === 0x8f) return { ctl: 'program', value: a };
  if (code === 0x90) return { ctl: 'pressure', value: a };
  if (code === 0x91) return { ctl: 'bend', value: (b << 7) | a };
  if (code === 0x93 && kind === 1) return { ctl: `mute${KEY[a] ?? a}`, value: word(e) ? 1 : 0 };
  if (code === 0x93 && kind === 2) return { ctl: `rhythm${a}`, value: word(e) ? 1 : 0 };
  if (code === 0x93 && kind === 3) return { ctl: 'tempo', value: word(e) };
  return { ctl: `code${code.toString(16)}`, value: 0 };
}
function ctlBytes({ ctl, value, raw }) {
  if (typeof ctl === 'number') return [0x8e, 0, 0, ctl, value, 0xff];
  const n = /^(poly|rhythm)(\d+)$/.exec(ctl), mute = /^mute(.+)$/.exec(ctl);
  if (n?.[1] === 'poly') return [0x8d, 0, 0, Number(n[2]), value, 0];
  if (ctl === 'program') return [0x8f, 0, 0, value, 0, 0];
  if (ctl === 'pressure') return [0x90, 0, 0, value, 0, 0];
  if (ctl === 'bend') return [0x91, 0, 0, value & 127, value >> 7, 0];
  if (n || mute) return [0x93, 0, n ? 2 : 1, n ? Number(n[2]) : CODE[mute[1]] ?? Number(mute[1]), 0, value ? 1 : 0];
  if (ctl === 'tempo') return [0x93, 0, 3, 0, value >> 8, value & 255];
  return raw ? raw.slice(1, 2).concat(raw.slice(3)) : null;
}

export function patternModel(d, head) {
  const ev = d.subarray(layout(head).events), events = [];
  let tick = 0;
  for (let o = 0; o + 8 <= ev.length; o += 8) {
    const e = Array.from(ev.subarray(o, o + 8)), part = KEY[e[2] & 63] ?? `p${e[2] & 63}`;
    if (e[1] < 0x80) events.push({ part, tick, note: e[1], vel: e[4], offVel: e[5], gate: word(e), raw: e });
    else if (e[1] !== 0x80) events.push({ part, tick, ...ctlOf(e), raw: e });
    tick += e[0];
  }
  const parts = PATTERN_PARTS.map((p) => ({ ...p }));
  for (const key of new Set(events.map((e) => e.part))) if (!parts.some((p) => p.key === key)) parts.push({ key, label: `Part code ${key.slice(1)}`, kind: 'melodic', channel: null });
  return { name: nameOf(d), ppq: PPQ, timeSig: [d[16] || 4, d[17] || 4], tempo: tempoOf(d) / 100, swing: 0.5, length: ticksOf(d), parts, events };
}

/** [parts, rhythm groups] with events, as bits: what the units themselves note about a pattern. */
export function contents(d, head) {
  const ev = d.subarray(layout(head).events);
  let parts = 0, groups = 0;
  for (let o = 0; o + 8 <= ev.length; o += 8) {
    if (ev[o + 1] === 0x80) continue;
    const part = ev[o + 2] & 63;
    if (part < 32) parts |= 1 << part;
    if (part === 9 && ev[o + 1] < 0x80) groups |= 1 << NOTE_GROUPS[ev[o + 1]];
  }
  return [parts >>> 0, groups];
}
/** The data as the unit has it after taking it: codes 20-23 and 28-31 from the events, lowest eight bits first. */
export function noted(d, head) {
  const out = Uint8Array.from(d);
  contents(d, head).forEach((v, n) => { for (let i = 0; i < 4; i++) { const b = (v >>> (8 * i)) & 255, at = codeAt(20 + 8 * n + i); out[at] = b >> 4; out[at + 1] = b & 15; } });
  return out;
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(v)));
/** The event bytes: every gap filled up with empty events, so that their ticks add up to the pattern's length. */
export function eventBytes(events, length) {
  const list = events.filter((e) => e.tick < length).sort((a, b) => a.tick - b.tick), out = [];
  const gap = (n) => { for (; n > 0; n -= 255) out.push(Math.min(255, n), 0x80, 0, 0, 0, 0, 0, 0); };
  gap(list.length ? list[0].tick : length);
  list.forEach((e, i) => {
    const code = CODE[e.part] ?? Number(String(e.part).slice(1)), was = e.raw, next = (list[i + 1]?.tick ?? length) - e.tick;
    let b;
    if (e.ctl === undefined) {
      const gate = clamp(e.gate, 1, 0xffff);
      b = [e.note & 127, was?.[3] ?? 0, clamp(e.vel, 1, 127), (e.offVel ?? 64) & 127, gate >> 8, gate & 255];
    } else b = ctlBytes(e);
    if (!b) { gap(next); return; }
    // what the pages do not show stays as it came
    if (was && e.ctl !== undefined && was[1] === b[0]) { b[1] = was[3]; if (b[0] !== 0x93) b[2] = was[4]; if ([0x8d, 0x8e, 0x91].includes(b[0])) b[5] = was[7]; if ([0x8f, 0x90].includes(b[0])) { b[4] = was[6]; b[5] = was[7]; } if (b[0] === 0x93 && b[2] < 3 && !!word(was) === !!e.value) { b[4] = was[6]; b[5] = was[7]; } }
    out.push(Math.min(255, next), b[0], (was ? was[2] & 0xc0 : 0) | (code & 63), ...b.slice(1));
    gap(next - 255);
  });
  return Uint8Array.from(out);
}
/** A pattern of the pages put into the data `base`. */
export function patternBytes(p, base, head) {
  const L = layout(head), [num, den] = p.timeSig ?? [4, 4], bar = (PPQ * 4 * num) / den, bars = clamp(Math.ceil(p.length / bar - 1e-6), 1, 128);
  const events = eventBytes(p.events, Math.round(bars * bar)), d = new Uint8Array(L.events + events.length);
  d.set(base.subarray(0, L.events)); d.set(events, L.events);
  setName(d, p.name ?? '');
  d[16] = num; d[17] = den; d[18] = bars - 1;
  const t = clamp((p.tempo || 120) * 100, 2000, 24000);
  for (let i = 0; i < 4; i++) d[19 + i] = (t >> (12 - 4 * i)) & 15;
  return d;
}
/** The same bytes, or after a change of the measure with the events filled up or cut to the new length. */
export function fitted(d, head) {
  return eventTicks(d.subarray(layout(head).events)) === ticksOf(d) ? d : patternBytes(patternModel(d, head), d, head);
}
export function setName(d, name) { for (let i = 0; i < NAME; i++) d[i] = clamp(String(name).charCodeAt(i) || 32, 32, 125); }

/** An empty pattern: the bytes of the unit's own empty one, with one measure of nothing. */
export function initPattern(head) {
  const L = layout(head), fixed = new Uint8Array(L.events);
  setName(fixed, 'EMPTY PATTERN');
  fixed.set([4, 4, 0, 2, 14, 14, 0], 16);
  for (let c = 36; c < 68; c++) fixed[codeAt(c) + 1] = 2;
  if (head > 119) { fixed[codeAt(69)] = 3; fixed[codeAt(69) + 1] = 12; fixed[codeAt(70) + 1] = 1; setKeyboard(fixed, true); }
  fixed.set([12, 0, 0, 0, 15, 0, 15, 7, 1, 15, 7, 1, 15, 127, 0, 0, 127, 20, 20, 0, 63, 0, 63, 1, 2, 127, 90, 13, 1, 127, 1, 114, 17, 50, 2, 1], L.fx);
  for (let i = 0; i < PARTS; i++) fixed.set([0x51, 0, 0, 115, 64, 64, 0, 0, 0], L.parts + i * PART);
  const events = eventBytes([], ticksOf(fixed)), d = new Uint8Array(L.events + events.length);
  d.set(fixed); d.set(events, L.events);
  return d;
}
export const pairAt = pair;
