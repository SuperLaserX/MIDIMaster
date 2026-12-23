// Ensoniq DP/4: the unit's own edit page drawing, ported from its OS v1.15 (page draw A7B6, value texts A881-AB95,
// numbers ABC2 / AC0C / AC51, controller texts AD70, string output B390 / B3D4 / B407). renderPage() gives the two
// display lines the unit shows for a parameter and the value text it brackets; valueText() the bracketed text alone.
// The tables come from ensoniq-dp4-fw.js (or the generator's own decode, tools/ensoniq/dp4/dp4_fw.mjs).
// tools/ensoniq/dp4/check_render.mjs compares every page and value with the OS running in the emulator.
//
// The DP/2 (ensoniq-dp2-common.js) uses the same drawing; where its OS differs, its tables bring rom.types (a value type's
// own drawing), rom.ram (the labels its OS builds) and rom.swap (a parameter shown in another's place).
//
// A parameter definition (pdef) as the OS keeps it: f flags (80h more parameters on the page, 40h a continuation of
// the page before, 30h the value's lead-in: 00 '=', 20h ' ', 10h none), t type, a the word at +2 (a range, a word
// maximum or a table's address), o the byte offset in the group's data, tpl the label template (cursor codes kept).

/** The display: 2 x 16 cells as the panel keeps them (tools/ensoniq/dp4/board.mjs Panel, the same rules). */
export class Screen {
  constructor() { this.cells = new Uint8Array(32).fill(0x20); this.marks = new Uint8Array(32); this.pos = 0; this.need = 0; this.cmd = 0; this.args = []; this.mark = false; this.field = new Array(8).fill(0); this.who = null; this.owner = new Array(32).fill(null); this.seq = new Array(32).fill(0); this.n = 0; }
  byte(v) {
    if (this.need) {
      this.args.push(v);
      if (--this.need) return;
      const x = this.args[0];
      if (this.cmd === 0x87) this.pos = x & 0x1f;
      else if (this.cmd === 0x88) this.field[x & 7] = this.pos;
      else if (this.cmd === 0x89) this.pos = this.field[x & 7];
      else if (this.cmd === 0x95) for (let i = 0; i < (x & 0x1f); i++) this.byte(0x20);
      return;
    }
    if (v < 0x80) { this.cells[this.pos] = v; this.marks[this.pos] = this.mark ? 1 : 0; this.owner[this.pos] = this.who; this.seq[this.pos] = ++this.n; this.pos = (this.pos + 1) & 0x1f; return; }
    if (v === 0x87 || v === 0x88 || v === 0x89 || v === 0x8d || v === 0x8e || v === 0x8f || v === 0x95) { this.cmd = v; this.need = 1; this.args = []; return; }
    if (v === 0x93) { this.cmd = v; this.need = 9; this.args = []; return; }
    if (v === 0x90 || v === 0x91) { this.mark = v === 0x90; return; }
    if (v === 0x80 || v === 0x8c) { this.cells.fill(0x20); this.marks.fill(0); this.owner.fill(null); this.pos = 0; }
  }
  line(n) { return Array.from(this.cells.subarray(n * 16, n * 16 + 16), cellChar).join(''); }
  marked() { let s = ''; for (let i = 0; i < 32; i++) if (this.marks[i]) s += cellChar(this.cells[i]); return s; }
}

/** A display cell as text: 7Eh / 7Fh are the panel's arrows, below 20h the characters the OS defines (93h n): 0Dh
 *  the routings' feedback arrows (right over left), 0Eh the meters' bar. */
const OWN = { 0x0c: '⇆', 0x0d: '⇄', 0x0e: '█' };
export const cellChar = (c) => (c === 0x7e ? '→' : c === 0x7f ? '←' : c >= 0x20 ? String.fromCharCode(c) : OWN[c] ?? `{${c}}`);

// B407: codes the panel must not get become 00 (80-84 but 83, 94, above 98)
const filter = (a) => ((a >= 0x80 && a <= 0x84 && a !== 0x83) || a > 0x98 || a === 0x94 ? 0 : a);

/**
 * Draw the page that holds parameter n of a group. rom: the tables (ensoniq-dp4-fw.js); list: the group's pdefs by
 * parameter number; get(offset) -> byte: the group's data; opts.sys(offset) -> byte: the system parameters (a
 * modulation source names its controller's assignment); opts.ram(address) -> template text for the few labels the OS
 * builds in RAM (the unit letter, the routing's dry / feedback name). Returns {lines: [l1, l2], value, screen}.
 */
export function renderPage(rom, list, n, get, opts = {}) {
  const scr = new Screen();
  const out = (a) => scr.byte(filter(a & 0xff));
  const str = (s) => { for (let i = 0; i < s.length; i++) out(s.charCodeAt(i)); };
  const chars = (s, k) => { for (let i = 0; i < k; i++) out(i < s.length ? s.charCodeAt(i) : 0x20); };
  const count = list.length - 1;
  let first = n;
  while (first > 0 && list[first].f & 0x40) first--;
  const sel = n - first;
  out(0x8c);
  const field = (d) => {
    const pd = rom.swap ? rom.swap(list[first + d], get, rom) : list[first + d];
    const selected = d === sel;
    scr.who = `t${d}`;
    str(pd.ram !== undefined ? ramText(rom, pd.ram, get, opts) : pd.tpl);
    out(0x88); out(d); out(0x88); out(7); out(0x89); out(7);
    scr.who = `v${d}`;
    if (selected && pd.f & 0x10 && !(pd.t & 0x40)) out(0x90);
    value(pd, get(pd.o), get, selected, rom, out, str, chars, opts);
  };
  field(0);
  let d = 0;
  if (list[first].f & 0x80) {
    for (d = 1; first + d <= count; d++) {
      if (!(list[first + d].f & 0x40)) break;
      field(d);
    }
  }
  return { lines: [scr.line(0), scr.line(1)], value: scr.marked(), screen: scr, first, sel };
}

// Labels the OS builds in RAM: 4EFCh the unit letter (a unit's first page), 502Dh / 5031h the AB / CD dry path
// label by that pair's routing (bank 9 39BAh: serial 2FBDh, feedback 1 and 2 2FEDh, others 301Dh; CD's 18h further on)
function ramText(rom, at, get, opts) {
  if (rom.ram) return rom.ram(at, get, opts);
  if (at === 0x4efc) return `${opts.unit ?? 'A'}:`;
  if (at === 0x502d || at === 0x5031) {
    const r = get(at === 0x502d ? 0x55 : 0x9b);
    return rom.texts.dry[at === 0x502d ? 0 : 1][r === 0 ? 0 : r === 2 || r === 3 ? 1 : 2];
  }
  return opts.ram?.(at) ?? '';
}

/** The text the unit brackets for value v of parameter pd (its lead-in '=' or ' ' left out). */
export function valueText(rom, pd, v, opts = {}) {
  const scr = new Screen();
  const out = (a) => scr.byte(filter(a & 0xff));
  const str = (s) => { for (let i = 0; i < s.length; i++) out(s.charCodeAt(i)); };
  const chars = (s, k) => { for (let i = 0; i < k; i++) out(i < s.length ? s.charCodeAt(i) : 0x20); };
  if (pd.f & 0x10 && !(pd.t & 0x40)) out(0x90);
  const word = (pd.t & 0xbf) === 0x06 || (pd.t & 0xbf) === 0x12;
  const get = (o) => (o === pd.o ? (word ? (v >> 8) & 0xff : v & 0xff) : o === pd.o + 1 && word ? v & 0xff : 0);
  value(pd, get(pd.o), get, true, rom, out, str, chars, opts);
  return scr.marked();
}

function value(pd, v, get, selected, rom, out, str, chars, opts) {
  const f = pd.f & 0x30;
  const end = () => { if (selected) out(0x91); };
  const lead = (fl) => { if (fl & 0x10) return; out(fl & 0x20 ? 0x20 : 0x3d); if (selected) out(0x90); };
  const two = (b, s) => { s += b >= 10 ? String.fromCharCode(0x30 + Math.floor(b / 10)) : '0'; return s + String.fromCharCode(0x30 + (b % 10)); };
  const unsigned = (fl, b) => {
    lead(fl);
    let s = '';
    if (fl & 8) { if (b >= 200) { s = '2'; b -= 200; } else if (b >= 100) { s = '1'; b -= 100; } else s = '0'; }
    str(two(b, s));
  };
  const signed = (fl, b) => {
    lead(fl);
    let m = b;
    if (b & 0x80) { m = (-b) & 0xff; out(0x2d); } else out(0x2b);
    let s = '';
    if (fl & 8) { if (m >= 100) { s = '1'; m -= 100; } else s = '0'; }
    str(two(m, s));
  };
  const table = (rec, x, viaBank) => {
    const k = Math.min(x, rec.max);
    chars(rec.text.slice(k * rec.size, (k + 1) * rec.size), rec.size);
  };
  const t = pd.t & 0xbf;
  const own = rom.types?.[t];
  if (own && own({ pd, v, get, f, rom, opts, selected, out, str, chars, lead, end, unsigned, signed, table }) !== false) return;
  switch (t) {
    case 0x08: { lead(f); str(rom.ptr2[pd.a][v ? 1 : 0]); end(); return; }
    case 0x04: case 0x15: { lead(f); table(rom.tables[pd.a], v); end(); return; }
    case 0x11: {
      lead(f); table(rom.tables[pd.a], v); end();
      if (v === 0) { str(rom.texts.blank2); return; }
      if (v <= 8) { const cp = rom.system[37 + v - 1]; controller(opts.sys ? opts.sys(cp.o) : 0, cp); }
      return;
    }
    case 0x0d: controller(v, pd); end(); return;
    case 0x10: if (v >= 0x32) str(rom.texts.t27a8); else { str(rom.texts.t27b3); unsigned(f, v); } end(); return;
    case 0x0f:
      if (v >= 0x64) { chars(rom.texts.presetSpecial[v - 0x64] ?? '', 16); end(); return; }
      str(rom.texts.t2748);
      if (selected) { out(0x91); out(0x90); }
      unsigned(f, v); end(); return;
    case 0x13:
      if (v === 0x64) { str(rom.texts.gotoStep1); end(); return; }
      str(rom.texts.preset); unsigned(f | ((pd.a & 0xff) >= 100 ? 8 : 0), v); end(); return;
    case 0x14:
      if (v === 0) { str(rom.texts.off); return; }
      unsigned(0x08, v); end(); return;
    case 0x00: case 0x0a: unsigned(f | ((pd.a & 0xff) >= 100 ? 8 : 0), (v + (t === 0x0a ? 1 : 0)) & 0xff); end(); return;
    case 0x01: { const hi = (pd.a & 0xff) << 24 >> 24; signed(f | (hi >= 100 ? 8 : 0), v); end(); return; }
    case 0x06: case 0x12: lead(f); str(word((get(pd.o) << 8) | get(pd.o + 1))); end(); return;
    case 0x07: lead(f); str('0123456789ABCDEF'[v >> 4] + '0123456789ABCDEF'[v & 15]); end(); return;
    case 0x02: unsigned(f, rom.frac[Math.min(v, 0x7f)]); end(); return;
    case 0x03: { const m = rom.frac[v & 0x80 ? (-v) & 0xff : v]; signed(f, v & 0x80 ? (-m) & 0xff : m); end(); return; }
    case 0x0e: out(v); end(); return;
    default: return; // 09 (a meter or the version page: drawn by code), 0C (nothing)
  }

  // AD70: a controller's assignment (DP4 Controller 1-8, a unit's bypass controller, a modulation source's line 2)
  function controller(a, cp) {
    if (a === 0x89) { str(rom.texts.turnedOff); return; }
    if (a < 9) { table(rom.tables[cp.a], a); return; }
    const k = a - 9;
    const fixed = rom.texts.ccFixed[k];
    if (fixed !== undefined) { chars(fixed, 16); return; }
    str(rom.texts.midiCtrl);
    unsigned((cp.f & 0x30) | 8, k);
  }
}

/** AC51 with flags 1 (the OS's word parameters): four places, leading zeros as spaces. */
export function word(d) {
  let s = '';
  let started = false;
  for (const k of [1000, 100, 10]) {
    if (d < k) { s += started ? '0' : ' '; continue; }
    s += String.fromCharCode(0x30 + Math.floor(d / k));
    d %= k;
    started = true;
    if (d === 0) return s + '0'.repeat(String(k).length - 1);
  }
  return s + String.fromCharCode(0x30 + d);
}
