// Roland MC-303: named drum kits (queue row 56e). The MC-303 keeps no drum map edit: it loads a map again from its
// rhythm set whenever a rhythm set or pattern is chosen, at a mode switch, and when a rhythm part's tone is written
// (also by the part's 48 bulk image: on the unit 2026-12-14, tools/roland/mc303/kit_apply.py bulk). So a kit is the
// editor's own: a name, the rhythm set, and the values that differ from that set's own values.
//
// The rhythm sets' own maps are the OS's (roland-mc303-kits-data.js, generated from prog103.bin 068180h by
// tools/roland/mc303/kit_tables.mjs): on the unit MAP1 with the Jungle Set and MAP2 with the TR808&Elec. Set read
// back equal to them in every array, the Rx switches being the table's bit 4 (note on) and bit 0 (note off); every
// set's playing notes are the Rhythm Set List's plus 126 / 127 (the metronome click). So the editor knows each set's
// values without asking the unit.
//
// A kit's SysEx (the Branch Library entry, a .syx file, the start of a MIDI file), in this order:
//   DT1 41 m0 00 (12 characters)  the DRUM MAP NAME: the kit's name (the MC-303 takes it and drops it)
//   DT1 40 1b 00 (CC#0, PC)       the tone of the part playing map m (part R, block 9, for MAP1): the rhythm set; the
//                                 MC-303 loads the set's own values into the map at once
//   DT1 41 mk rr (one byte)       each value that differs from the set's own (k = 1-8: PLAY NOTE, LEVEL, ASSIGN
//                                 GROUP, PANPOT, REVERB SEND, CHORUS SEND, Rx NOTE OFF, Rx NOTE ON)
// Sent as they are, they make the kit on the MC-303 again: on the unit the tone and then 48 values back to back all
// landed, nothing else changed (kit_apply.py apply). docs/devices/roland-mc303.md, "Row 56e".

import { dt1, parseDt1 } from '../../core/midi/roland.js';
import { DRUMS_SIZE, drumOffset, drumAddr, MODEL, DRUM_PARAMS } from './roland-mc303-sm.js';
import { RHYTHM_SETS, rhythmSetOf } from './roland-mc303-lists.js';
import { SET_NAMES, SET_ARRAYS } from './roland-mc303-kits-data.js';

/** The kit name's length: the MC-303's DRUM MAP NAME (41 m0 00), 12 characters 20h-7Eh. */
export const KIT_NAME_LENGTH = 12;
/** The CC#0 the editor writes with a rhythm set's program number (as the parts and pattern setups hold it). */
const RHYTHM_CC0 = 0x40;
// the OS table's arrays (LEVEL, PLAY NOTE, GROUP, PANPOT, REVERB, CHORUS) -> the drum parameter k (41 m(k+1) rr)
const ARRAY_PARAM = [1, 0, 2, 3, 4, 5];

const fromB64 = (s) => {
  if (typeof atob === 'function') return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  return Uint8Array.from(Buffer.from(s, 'base64'));
};
const maps = new Map();
/**
 * Rhythm set n's (1-12) own drum map as the editor holds a map: 8 parameters x 128 notes (k = 0-7: PLAY NOTE, LEVEL,
 * ASSIGN GROUP, PANPOT, REVERB SEND, CHORUS SEND, Rx NOTE OFF, Rx NOTE ON; drumOffset(0, k, note)).
 */
export function setMap(n) {
  if (!maps.has(n)) {
    const t = fromB64(SET_ARRAYS[n - 1]);
    const d = new Uint8Array(8 * 128);
    for (let note = 0; note < 128; note++) {
      ARRAY_PARAM.forEach((k, a) => { d[k * 128 + note] = t[a * 128 + note]; });
      const rx = t[6 * 128 + note];
      d[6 * 128 + note] = rx & 1;
      d[7 * 128 + note] = (rx >> 4) & 1;
    }
    maps.set(n, d);
  }
  return Uint8Array.from(maps.get(n));
}
/** The OS's own name of rhythm set n ("JUNGLE"). */
export const setOsName = (n) => SET_NAMES[n - 1] ?? '';

const MAP_SIZE = 8 * 128;
/** Map m of the editor's drum data (2 maps x 8 x 128) as one map's 1024 values. */
export const mapValues = (drums, m) => Uint8Array.from(drums.subarray(drumOffset(m, 0, 0), drumOffset(m, 0, 0) + MAP_SIZE));
/** The drum data with map m set to `values` (a copy). */
export function withMap(drums, m, values) {
  const d = Uint8Array.from(drums ?? new Uint8Array(DRUMS_SIZE));
  d.set(values, drumOffset(m, 0, 0));
  return d;
}

/** A kit: { name, set (1-12), map (0 MAP1 / 1 MAP2: the map it was made from or is sent to), block (the part playing
 *  that map), values (1024: the map's values) }. */
export function makeKit({ name = '', set, map = 0, block = 9, values = null }) {
  return { name: cleanName(name), set, map, block, values: values ? Uint8Array.from(values) : setMap(set) };
}
/** A name as the MC-303's DRUM MAP NAME takes it: 12 characters 20h-7Eh (others become spaces), trailing spaces off. */
export function cleanName(s) {
  return [...String(s ?? '')].map((c) => (c.charCodeAt(0) >= 32 && c.charCodeAt(0) <= 126 ? c : ' ')).join('').slice(0, KIT_NAME_LENGTH).trimEnd();
}
/**
 * The values of a kit that differ from its rhythm set's own: [[k, note, value]] in parameter, then note order. A value
 * over 127 is never one: only the set's own tables hold such values (the Real Clap's ASSIGN GROUP E2h in the Jazz,
 * Brush and House sets, which the 49 bulk sends as it is; a single RQ1 gets no reply there), and no DT1 carries it.
 */
export function kitChanges(kit) {
  const own = setMap(kit.set);
  const out = [];
  for (let k = 0; k < 8; k++) for (let n = 0; n < 128; n++) { const v = kit.values[k * 128 + n]; if (v !== own[k * 128 + n] && v <= 127) out.push([k, n, v]); }
  return out;
}

const toneMsg = (dev, block, set) => dt1(MODEL, dev, [0x00, 0x40, 0x10 | block, 0x00], [RHYTHM_CC0, set.pc - 1]);
/**
 * The kit as SysEx (see the header). opts: map / block (where it goes: default the kit's own), dev, name (the name
 * message first; default true), tone (the rhythm set; default true: it also clears whatever the map held), changes
 * (default true).
 */
export function kitMessages(kit, { dev = 0x10, map = kit.map, block = kit.block, name = true, tone = true, changes = true } = {}) {
  const set = RHYTHM_SETS[kit.set - 1];
  const out = [];
  if (name) out.push(dt1(MODEL, dev, [0x00, 0x41, map << 4, 0x00], [...kit.name.padEnd(KIT_NAME_LENGTH, ' ')].map((c) => c.charCodeAt(0))));
  if (tone && set) out.push(toneMsg(dev, block, set));
  if (changes) for (const [k, n, v] of kitChanges(kit)) out.push(dt1(MODEL, dev, drumAddr(map, k, n), [v]));
  return out;
}
/** The kit's SysEx as one byte array (a .syx file). */
export function kitBytes(kit, dev = 0x10) {
  const msgs = kitMessages(kit, { dev });
  const out = new Uint8Array(msgs.reduce((a, m) => a + m.length, 0));
  let o = 0;
  for (const m of msgs) { out.set(m, o); o += m.length; }
  return out;
}

/** What a message is in a kit's SysEx: 'name' | 'tone' | 'value', or null (not a kit message). */
function kitPart(p) {
  if (!p?.ok || p.addr[0] !== 0x00) return null;
  const [, aa, bb, cc] = p.addr;
  if (aa === 0x41 && (bb >> 4) <= 1 && (bb & 15) === 0 && cc === 0) return 'name';
  if (aa === 0x41 && (bb >> 4) <= 1 && (bb & 15) >= 1 && (bb & 15) <= 8) return 'value';
  if (aa === 0x40 && (bb & 0xf0) === 0x10 && cc === 0 && p.data.length === 2 && rhythmSetOf(p.data[1])) return 'tone';
  return null;
}
/**
 * A kit from SysEx messages (a .syx file, a Branch Library entry, a MIDI file's start), or null when they are not one:
 * every message must be a kit message (the name, a rhythm part's tone with a rhythm set, single drum values), with the
 * tone (the set the values count from). Values for notes and parameters the messages do not name are the set's own.
 */
export function kitFromMessages(msgs) {
  const ps = (msgs ?? []).map((m) => parseDt1(m, MODEL));
  if (!ps.length || ps.some((p) => !kitPart(p))) return null;
  const tone = ps.find((p) => kitPart(p) === 'tone');
  if (!tone) return null;
  const set = rhythmSetOf(tone.data[1]);
  const named = ps.find((p) => kitPart(p) === 'name');
  const first = ps.find((p) => kitPart(p) === 'value');
  const map = first ? first.addr[2] >> 4 : named ? named.addr[2] >> 4 : 0;
  const values = setMap(set.n);
  for (const p of ps) {
    if (kitPart(p) !== 'value' || (p.addr[2] >> 4) !== map) continue;
    const k = (p.addr[2] & 15) - 1;
    p.data.forEach((v, i) => { if (p.addr[3] + i < 128) values[k * 128 + p.addr[3] + i] = v & 127; });
  }
  const name = named ? String.fromCharCode(...named.data.slice(0, KIT_NAME_LENGTH)) : '';
  return makeKit({ name, set: set.n, map, block: tone.addr[2] & 15, values });
}
/** True when every message is a kit message and the rhythm set is named (kitFromMessages reads them). */
export const isKit = (msgs) => !!kitFromMessages(msgs);

/** A kit with another name (its SysEx's name message follows). */
export const renamed = (kit, name) => ({ ...kit, name: cleanName(name), values: Uint8Array.from(kit.values) });

/** In words: { set (its name), changes (how many values), notes (the notes changed), title }. */
export function kitInfo(kit) {
  const set = RHYTHM_SETS[kit.set - 1];
  const ch = kitChanges(kit);
  const notes = [...new Set(ch.map(([, n]) => n))];
  const what = [...new Set(ch.map(([k]) => DRUM_PARAMS[k][0]))];
  return {
    name: kit.name, set: set ? `${set.name} (${set.text})` : '?', changes: ch.length, notes,
    title: `${set?.name ?? 'Rhythm set'}, MAP${kit.map + 1}: ${ch.length ? `${ch.length} value${ch.length === 1 ? '' : 's'} on ${notes.length} note${notes.length === 1 ? '' : 's'} differ from the set (${what.join(', ')})` : 'the set\'s own values'}.`,
  };
}

/** Head Library settings of a kit (for people; the kit itself is its SysEx). */
export function kitSettings(kit) {
  const info = kitInfo(kit);
  const out = { 'Drum kit': { Name: kit.name, 'Rhythm set': info.set, 'Made on': `MAP${kit.map + 1}`, 'Values changed': String(info.changes) } };
  const own = setMap(kit.set);
  for (const [k, n, v] of kitChanges(kit)) (out[`Note ${n}`] ??= {})[DRUM_PARAMS[k][0]] = `${own[k * 128 + n]} -> ${v}`;
  return out;
}
