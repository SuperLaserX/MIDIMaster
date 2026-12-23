// Ensoniq DP/2: where its OS v1.02 draws a page differently from the DP/4's (ensoniq-dp4-render.js, whose drawing it
// otherwise shares). dp2Rom() adds the DP/2's drawing to its tables (ensoniq-dp2-fw.js, or the generator's own decode).
// tools/ensoniq/dp2/check_render.mjs compares every page and value with the OS running in the emulator.

import { word } from './ensoniq-dp4-render.js';

/** The routing's byte in the configuration (the dry amount's label and page follow it). */
const ROUTING_AT = 0x55;

// AA95 (data bank 17h, 2AF9h): a controller's assignment: 0-12 the table, then controllers 0-127 by name and number
// (32-63 named as 0-31), 141 "Unassigned"
function controller({ rom, str, chars, table, unsigned }, a, cp) {
  if (a < 13) { table(rom.tables[cp.a], a); return; }
  const k = a - 13;
  const s = rom.texts.controllers[Math.min(k >= 32 ? k - 32 : k, 96)];
  for (let i = 0; i < 12; i++) str(s[i]);
  if (k >= 128) return;
  chars('#', 1);
  unsigned((cp.f & 0x30) | 8, k);
}

const TYPES = {
  // a modulation source: its controller's assignment on the second line (system parameters 23-30)
  0x11(x) {
    const { pd, v, f, rom, lead, table, end, str, opts } = x;
    lead(f); table(rom.tables[pd.a], v); end();
    if (v === 0) { str(rom.texts.blank2); return; }
    if (v <= 8) { const cp = rom.system[22 + v]; controller(x, opts.sys ? opts.sys(cp.o) : 0, cp); }
  },
  0x0d(x) { controller(x, x.v, x.pd); x.end(); },
  // a program change map's preset: RAM 0-99 "00 ", ROM 100-199 "00.", then the four other things it can do
  0x0f({ v, f, rom, str, chars, selected, out, unsigned, end }) {
    if (v >= 200) { chars(rom.texts.presetSpecial[v - 200] ?? '', 16); end(); return; }
    str(rom.texts.loads);
    if (selected) { out(0x91); out(0x90); }
    unsigned(f, v % 100); out(v >= 100 ? 0x2e : 0x20); end();
  },
  // a song step
  0x13({ v, f, rom, str, out, unsigned, end }) {
    if (v === 200) { str(rom.texts.gotoStep1); end(); return; }
    str(rom.texts.preset); unsigned(f, v % 100); out(v >= 100 ? 0x2e : 0x20); end();
  },
  // a frequency with its own range (a record: four or five places, minimum, maximum)
  0x12({ pd, get, f, rom, str, lead, end }) {
    const v = (get(pd.o) << 8) | get(pd.o + 1);
    lead(f); str(rom.words[pd.a].five ? word5(v) : word(v)); end();
  },
  // two gains (Guitar Amps) are shown 6 dB above their value
  0x01({ pd, v, f, signed, end }) {
    if (!pd.plus) return false;
    const hi = (pd.a & 0xff) << 24 >> 24;
    signed(f | (hi >= 100 ? 8 : 0), (v + pd.plus) & 0xff); end();
  },
};

/** A976: five places, leading zeros as spaces. */
export const word5 = (v) => (v < 10000 ? ` ${word(v)}` : String(v));

/** Whether the routing has a feedback path or dry amount to set (A4EF: 1 and above 3 show "AB Feedback not available"). */
export const hasDry = (routing) => routing !== 1 && routing <= 3;
export const dryText = (rom, routing) => rom.texts.dry[routing === 0 ? 0 : 1];

export function dp2Rom(rom) {
  return {
    ...rom,
    types: TYPES,
    ram: (at, get, opts) => (at === 0x5d79 ? `${opts.unit ?? 'A'}:` : at === 0x5e8c ? dryText(rom, get(ROUTING_AT)) : opts.ram?.(at) ?? ''),
    swap: (pd, get) => (pd.ram === 0x5e8c && !hasDry(get(ROUTING_AT)) ? rom.noFeedback : pd),
  };
}
