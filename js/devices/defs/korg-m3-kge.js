// Korg M3 .KGE files: the user GEs (8 banks of 128) and the GE templates (4). From the unit's own program (writer 08376264, reader 08374470),
// run in an emulator against this file (tests/korg-m3-emu.test.js). "KORG" 75 05 02 00; at 16 the bytes of a GE's data, how many a bank has, the bytes of a
// template; from 32 on chunks: name (4), size (4), a word, then `size` bytes.
// KGE1 { GENM { GENB: the names of a bank ... } TPNM { TPNB ... } GE_1 { GEB1: a bank's data, each with its checksum ... } TMS1 { TMB1: a template ... } }.
// A bank: how many, bytes of one, the bank's number, 18h, the bank's name (24 characters), then the data.

export const GE_DATA = 0x9cc, GE_NAME = 32, GE_SIZE = GE_NAME + GE_DATA + 4, TEMPLATE_DATA = 0x10580, TEMPLATE_SIZE = TEMPLATE_DATA + 4;
const GE_COUNT = 128, HEAD = 12, BANK = 0x28;
const u32 = (b, at) => ((b[at] << 24) | (b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3]) >>> 0;
const put32 = (b, at, v) => { b[at] = v >>> 24; b[at + 1] = (v >>> 16) & 255; b[at + 2] = (v >>> 8) & 255; b[at + 3] = v & 255; };
const ascii = (b, at, n) => String.fromCharCode(...b.subarray(at, at + n));

/** The four checksum bytes of `n` bytes from `at` (08494520, 08494554). */
export function checksum(b, at, n) {
  let s = 0;
  for (let i = 0; i < n; i++) s = (s + b[at + i]) >>> 0;
  for (let i = s & 255; i > 0; i--) s = (Math.imul(s, 0x41c7d8f5) + 0xcc75) >>> 0;
  return [s & 255, (s >>> 8) & 255, s >>> 24, (s >>> 16) & 255];
}
/** A user GE's or template's record with the checksum that its data have now. */
export function sealed(d) { const out = Uint8Array.from(d), n = d.length === GE_SIZE ? GE_DATA : TEMPLATE_DATA; out.set(checksum(out, out.length - 4 - n, n), out.length - 4); return out; }
export const isSealed = (d) => sealed(d).every((v, i) => v === d[i]);

/** A .KGE file -> { ges: Map(bank 0-7 -> 128 records, name first), templates: Map(0-3 -> record) }, or null when it is none. A wrong checksum: an error. */
export function readKge(b) {
  if (!b || b.length < 44 || ascii(b, 0, 4) !== 'KORG' || b[4] !== 0x75 || b[5] !== 5) return null;
  const names = new Map(), data = new Map(), templates = new Map();
  const walk = (at, end) => {
    while (at + HEAD <= end) {
      const id = ascii(b, at, 4), size = u32(b, at + 4), body = at + HEAD, next = body + size;
      if (next > end) throw new Error('The file ends early.');
      if (['KGE1', 'GENM', 'GE_1', 'TMS1'].includes(id)) walk(body, next);
      else if (['GENB', 'GEB1', 'TMB1'].includes(id)) {
        const count = u32(b, body), one = u32(b, body + 4), n = u32(b, body + 8), from = body + BANK;
        if (from + count * one > next) throw new Error('The file ends early.');
        const items = Array.from({ length: count }, (_, i) => b.slice(from + i * one, from + (i + 1) * one));
        if (id === 'GENB' && one === GE_NAME && n < 8) names.set(n, items);
        if (id === 'GEB1' && one === GE_DATA + 4 && count === GE_COUNT && n < 8) data.set(n, items);
        if (id === 'TMB1' && one === TEMPLATE_SIZE && count === 1 && n < 4) templates.set(n, items[0]);
      }
      at = next;
    }
  };
  walk(32, b.length);
  const ges = new Map([...data].map(([n, items]) => [n, items.map((d, i) => { const out = new Uint8Array(GE_SIZE); if (names.get(n)?.[i]) out.set(names.get(n)[i]); out.set(d, GE_NAME); return out; })]));
  for (const d of [...[...ges.values()].flat(), ...templates.values()]) if (!isSealed(d)) throw new Error('The file is damaged: a checksum is wrong.');
  return ges.size || templates.size ? { ges, templates } : null;
}

/** { ges, templates } as readKge gives them -> the file, as the unit writes it. */
export function writeKge({ ges = new Map(), templates = new Map() }) {
  const banks = [...ges.keys()].sort((a, b) => a - b), temps = [...templates.keys()].sort((a, b) => a - b), title = (n) => `Bank U-${'ABCDEFGH'[n]}`;
  const bank = (id, n, one, items) => { const d = new Uint8Array(HEAD + BANK + items.reduce((s, x) => s + x.length, 0)); [...id].forEach((c, i) => { d[i] = c.charCodeAt(0); }); put32(d, 4, d.length - HEAD); put32(d, 8, 0x200); [items.length || 1, one, n, 0x18].forEach((v, i) => put32(d, HEAD + 4 * i, v)); [...title(n)].forEach((c, i) => { d[HEAD + 16 + i] = c.charCodeAt(0); }); let at = HEAD + BANK; for (const x of items) { d.set(x, at); at += x.length; } return d; };
  const group = (id, word, parts) => { if (!parts.length) return new Uint8Array(0); const d = new Uint8Array(HEAD + parts.reduce((s, x) => s + x.length, 0)); [...id].forEach((c, i) => { d[i] = c.charCodeAt(0); }); put32(d, 4, d.length - HEAD); put32(d, 8, word); let at = HEAD; for (const x of parts) { d.set(x, at); at += x.length; } return d; };
  const all = group('KGE1', 0x100400, [
    group('GENM', 0x400, banks.map((n) => bank('GENB', n, GE_NAME, ges.get(n).map((d) => d.slice(0, GE_NAME))))), group('TPNM', 0x400, temps.map((n) => bank('TPNB', n, 0, []))),
    group('GE_1', 0x400, banks.map((n) => bank('GEB1', n, GE_DATA + 4, ges.get(n).map((d) => sealed(d).slice(GE_NAME))))), group('TMS1', 0x400, temps.map((n) => bank('TMB1', n, TEMPLATE_SIZE, [sealed(templates.get(n))]))),
  ]);
  const out = new Uint8Array(32 + all.length);
  out.set([0x4b, 0x4f, 0x52, 0x47, 0x75, 5, 2, 0]); [GE_DATA, GE_COUNT, TEMPLATE_DATA].forEach((v, i) => put32(out, 16 + 4 * i, v)); out.set(all, 32);
  return out;
}
