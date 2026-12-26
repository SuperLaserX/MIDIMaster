// The sequencer memory of the Siel DK-80 and DK-70: two tracks, one after the other, up to 27FF. Its start and size differ.
// First where track 1 and track 2 start and where the memory ends; then events: what, value, time to the next event in MIDI clocks.
export const PPQ = 24, LOW = 36, HIGH = 99, HEAD = 6;
const END = [[0x3f, 0xc0], [0x3e, 0xc0]];
const NOTE = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
/** A key as MIDI names it. */
export const keyName = (n) => `${NOTE[n % 12]}${Math.floor(n / 12) - 1}`;
const rank = (e) => (e.program !== undefined ? 0 : e.on ? 2 : 1);

/** @param {string} name of the unit; at0: address of the first byte; size0: bytes */
export function sequencer(name, at0, size0) {
  /** [{ program, lead (clocks before the first event), events: [{ tick, note, on, velocity } | { tick, program }], end }] */
  function readSequence(d) {
    const word = (i) => d[i] * 256 + d[i + 1] - at0, starts = [word(0), word(2)];
    return starts.map((p, t) => {
      const events = []; let tick = 0;
      if (p < HEAD || p >= size0) return { events, end: 0 };
      if (d[p] < 128) return { events, end: 0 }; // the unit starts each track with a program: nothing recorded yet
      for (; p + 1 < size0;) {
        const [what, value] = [d[p], d[p + 1]], n = value >> 6;
        if (what === END[t][0] && n === 3) return { events, end: tick };
        if (n === 3) break; // not a sequence
        if (what & 128) events.push({ tick, program: what & 127 }); else events.push({ tick, note: LOW + (what & 63), on: !(what & 64), velocity: (value & 63) << 1 });
        tick += n === 2 ? d[p + 2] * 256 + d[p + 3] : n ? d[p + 2] : 0; p += 2 + n;
      }
      return { events, end: tick, broken: true };
    });
  }
  /** The memory of two tracks; throws when they need more room than the unit has. */
  function writeSequence(tracks) {
    const parts = [0, 1].map((t) => {
      const list = [...(tracks[t]?.events ?? [])].sort((a, b) => a.tick - b.tick || rank(a) - rank(b)), end = Math.max(tracks[t]?.end ?? 0, list.at(-1)?.tick ?? 0), out = [];
      if (list.length && (list[0].program === undefined || list[0].tick)) list.unshift({ tick: 0, program: list.find((e) => e.program !== undefined)?.program ?? 0 });
      list.forEach((e, i) => {
        let wait = (list[i + 1]?.tick ?? end) - e.tick;
        const what = e.program !== undefined ? 128 | e.program : (e.on ? 0 : 64) | ((e.note - LOW) & 63), v = e.program !== undefined ? 0 : (e.velocity >> 1) || (e.on ? 1 : 0);
        if (wait > 65535) throw new Error('A pause in the sequence is too long.');
        wait = Math.max(0, wait); out.push(what, v | (wait > 255 ? 128 : wait ? 64 : 0), ...(wait > 255 ? [wait >> 8, wait & 255] : wait ? [wait] : []));
      });
      return [...out, ...(out.length ? END[t] : [])];
    });
    const size = parts[0].length + parts[1].length;
    if (size > size0 - HEAD) throw new Error(`The sequence is too long for the ${name}: ${size} of ${size0 - HEAD} bytes.`);
    if (!size) return emptySequence();
    if (!parts[0].length) parts[0] = [...END[0]]; if (!parts[1].length) parts[1] = [...END[1]];
    const d = new Uint8Array(size0), at = [HEAD, HEAD + parts[0].length];
    parts.forEach((p, t) => { d.set(p, at[t]); d.set([(at0 + at[t]) >> 8, (at0 + at[t]) & 255], 2 * t); }); d.set([0x27, 0xff], 4);
    return d;
  }
  /** The memory without any note: both tracks end at once, track 2 where the unit has it after it is switched on. */
  function emptySequence() { const d = new Uint8Array(size0); d.set([(at0 + HEAD) >> 8, (at0 + HEAD) & 255, 0x27, 0xf0, 0x27, 0xff, ...END[0]]); d.set(END[1], 0x27f0 - at0); return d; }
  return { readSequence, writeSequence, emptySequence };
}
