// Roland MC-303: the pattern event format, as the OS plays it (prog103.bin FA965B: an event to its MIDI message) and as
// the data ROM keeps its 344 preset patterns and phrases (data10.bin PTBD / RPBD). 96 ticks a quarter note. Each event
// is 8 bytes:
//
//   0  ticks from this event to the next one
//   1  note 00-7F, or a code: 80 a step with no event (for gaps over 255 ticks), 8F the end of the pattern, 9A poly
//      pressure, 9B control change, 9C program change, 9D channel pressure, 9E pitch bend, FA a realtime modify knob
//   2  part: 0-6 parts 1-7, 9 part R (the channel each part plays on as the unit starts: 1-7 and 10); bits 0-4 used
//   3  0
//   4  note: velocity 01-7F (the OS sends a note off for a value over 7F); 9x: the status byte; FA: the knob, numbered
//      as the OS numbers the pattern setup's bytes 0-9 (F966A7): 0 LFO rate, 3 cutoff, 4 resonance, 5 attack, 6 decay,
//      7 release, 13 LFO pitch, 14 LFO filter, 15 LFO amp, 16 LFO wave (the presets use 3 and 4)
//   5  note: the note-off velocity (OS 1.03: recording from MIDI IN, FA7C96 makes a note off 8n kk vv an event with
//      byte 4 FFh and byte 5 vv, a 9n kk 00 one with 40h, a note on one with byte 5 FFh until its note off; FB5968 then
//      writes the note off's byte 5 and the gate into the note; FA965B sends an event whose byte 4 is over 7Fh as
//      8n kk (byte 5)). The sound module ignores note-off velocity (manual p.101); in the data ROM's 54 660 notes it is
//      40h or the note-on velocity in most and differs from byte 4 in 31 032. A new note gets 40h. 9x: the first data
//      byte; FA: 0
//   6  note: gate, low byte; 9x: the second data byte
//   7  note: gate, high byte; FA: the knob's value
//
// A user pattern as the unit records and sends it (U-50 made at the unit, 2026-12-10; roland-mc303-seq.js
// userPatternBytes): the same 8-byte events, with what the ROM leaves 0: byte 2 has bit 6 set on knob events (49h on
// part R), byte 3 holds the part's track (1 R, 2-8 parts 1-7) on notes, and a knob event's byte 5 varies (8Bh, 41h...);
// no 8Fh end marker (the events' ticks add up to the pattern's length; 80h steps follow, byte 7 FFh or 00h), and two
// 80h events open it. The codec keeps those bytes (pb: byte 2 bits 5-7, b3, b5, b6) so a pattern goes back as it came.
// These functions turn the events into the groove model (js/devices/generic/groove/model.js) and back.

export const PPQ = 96;
/** The note-off velocity of a note made in the editor: 40h, as the OS records a note-on of velocity 0 (FA7DCC). */
export const NOTE_OFF_VEL = 0x40;
const PART_KEYS = { 0: '1', 1: '2', 2: '3', 3: '4', 4: '5', 5: '6', 6: '7', 9: 'R' };
const PART_CODES = Object.fromEntries(Object.entries(PART_KEYS).map(([c, k]) => [k, Number(c)]));
export const PATTERN_PARTS = [
  { key: 'R', label: 'R', kind: 'drum', channel: 9, kit: null },
  ...[1, 2, 3, 4, 5, 6, 7].map((n) => ({ key: String(n), label: String(n), kind: 'melodic', channel: n - 1 })),
];
const CODES = { 0x9a: 'polyPressure', 0x9b: 'cc', 0x9c: 'program', 0x9d: 'pressure', 0x9e: 'bend' };

/** The groove model's events from event bytes (8 a time): { events, length (ticks, at the end marker), ended }. */
export function decodeEvents(bytes) {
  const events = [];
  let tick = 0, ended = false;
  for (let o = 0; o + 8 <= bytes.length; o += 8) {
    const e = bytes.subarray ? bytes.subarray(o, o + 8) : bytes.slice(o, o + 8);
    const [dt, code, partByte] = e;
    const part = PART_KEYS[partByte & 0x1f] ?? `p${partByte & 0x1f}`;
    if (code === 0x8f) { ended = true; break; }
    const extra = { ...(partByte & 0xe0 ? { pb: partByte & 0xe0 } : {}), ...(e[3] ? { b3: e[3] } : {}) };
    if (code < 0x80) events.push({ part, tick, note: code, vel: e[4], offVel: e[5], gate: e[6] | (e[7] << 8), ...extra });
    else if (code === 0xfa) events.push({ part, tick, ctl: `knob${e[4]}`, value: e[7], ...extra, ...(e[5] ? { b5: e[5] } : {}), ...(e[6] ? { b6: e[6] } : {}) });
    else if (code === 0x9b) events.push({ part, tick, ctl: e[5], value: e[6], status: e[4] });
    else if (CODES[code]) events.push({ part, tick, ctl: CODES[code], value: code === 0x9e ? (e[6] << 7) | e[5] : e[5], raw: Array.from(e) });
    else if (code !== 0x80) events.push({ part, tick, ctl: `code${code.toString(16)}`, value: 0, raw: Array.from(e) });
    tick += dt;
  }
  return { events, length: tick, ended };
}

/** Event bytes from the model's events (time order) and the pattern's length; the end marker last. */
export function encodeEvents(events, length) {
  const list = [...events].sort((a, b) => a.tick - b.tick);
  const out = [];
  const rec = (e) => out.push(e);
  for (let i = 0; i < list.length; i++) {
    const e = list[i];
    const code = PART_CODES[e.part] ?? (Number(String(e.part).replace(/^p/, '')) || 0);
    let b;
    if (e.raw) b = [0, ...e.raw.slice(1)];
    else if (e.note !== undefined && e.ctl === undefined) b = [0, e.note & 0x7f, code | (e.pb ?? 0), e.b3 ?? 0, e.vel & 0x7f, (e.offVel ?? NOTE_OFF_VEL) & 0x7f, e.gate & 0xff, (e.gate >> 8) & 0xff];
    else if (typeof e.ctl === 'string' && e.ctl.startsWith('knob')) b = [0, 0xfa, code | (e.pb ?? 0), e.b3 ?? 0, Number(e.ctl.slice(4)), e.b5 ?? 0, e.b6 ?? 0, e.value & 0x7f];
    else if (typeof e.ctl === 'number') b = [0, 0x9b, code, 0, e.status ?? (0xb0 | (code & 15)), e.ctl & 0x7f, e.value & 0x7f, 0];
    else continue;
    rec(b);
    // ticks to the next event (or the end), with 80h steps for gaps over 255
    let gap = (i + 1 < list.length ? list[i + 1].tick : length) - e.tick;
    b[0] = Math.min(255, gap);
    gap -= b[0];
    while (gap > 0) { const n = Math.min(255, gap); rec([n, 0x80, 0, 0, 0, 0, 0, 0]); gap -= n; }
  }
  if (!list.length) {
    let gap = length;
    while (gap > 0) { const n = Math.min(255, gap); rec([n, 0x80, 0, 0, 0, 0, 0, 0]); gap -= n; }
  }
  rec([0, 0x8f, 0, 0, 0, 0, 0, 0]);
  return Uint8Array.from(out.flat());
}
