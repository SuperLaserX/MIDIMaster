// Yamaha PSR-280: its Bulk Dump of the user songs and the registrations. It starts on the unit (no request); the unit takes it back whole, block by
// block. Traced and run in both directions in the unit's own program (docs/devices/yamaha-psr280.md). The PSR-350's program has no working dump.
import { toast } from '../../core/ui/dom.js';

const START = [0xf0, 0x43, 0x73, 0x6e, 6], BLOCK = 1792; // the unit's bytes in a full block; they go as 2048
/** What there is: the kind, its name, its size in the unit. */
export const KINDS = { 0x0a: { key: 'songs', label: 'User songs', size: 0x42c596 - 0x41c017 }, 9: { key: 'registrations', label: 'Registrations', size: 0x42c69e - 0x42c596 } };
const ORDER = [0x0a, 9]; // as the unit sends them
export const isBulk = (raw) => raw?.length > 8 && START.every((x, i) => raw[i] === x);
const w = (raw, i) => (raw[i] << 7) | raw[i + 1], used = (n) => n + Math.ceil(n / 7), packed = (n) => 8 * Math.ceil(n / 7);
/** {kind, end: true} or {kind, count, offset} in the unit's bytes; null: damaged or not known. Seven bytes go as eight, the last one with their high
 * bits. The head has the packed size, the part of it in use and the packed offset; all bytes from there add up to 0. */
export function parse(raw) {
  const kind = raw[5], what = KINDS[kind]; if (!what || raw.at(-1) !== 0xf7) return null;
  if (raw.length === 14) return [0, 1, 0, 1, 127, 127, 127].every((x, i) => raw[6 + i] === x) ? { kind, end: true } : null;
  const place = (raw[10] << 14) | w(raw, 11), offset = place / 8 * 7, size = w(raw, 6), count = Math.min(BLOCK, what.size - offset);
  if (place % 2048 || count <= 0 || size !== packed(count) || raw.length !== size + 15 || w(raw, 8) !== used(count)) return null;
  return raw.slice(6, -1).reduce((a, b) => (b > 127 ? NaN : a + b), 0) % 128 === 0 ? { kind, count, offset } : null;
}
export const fault = (raw) => (parse(raw) ? null : 'a damaged block of a Bulk Dump');
/** The whole sets in a list: for each kind the last run of blocks from the first one to the end message, in their order. */
export function sets(msgs) {
  const out = {}; let run = [], next = 0, kind = 0;
  for (const m of msgs) {
    if (!isBulk(m)) continue; const p = parse(m); if (!p) { run = []; continue; }
    if (!p.end && p.offset === 0) { run = [m]; kind = p.kind; next = p.count; } else if (run.length && p.kind === kind && !p.end && p.offset === next) { run.push(m); next += p.count; } else if (run.length && p.kind === kind && p.end && next === KINDS[kind].size) { out[KINDS[kind].key] = [...run, m]; run = []; } else run = [];
  }
  return out;
}
export const complete = (msgs) => { const s = sets(msgs); return !!(s.songs && s.registrations); };
const CUT = 'The Bulk Dump is not complete, so it was not sent: the unit would lose songs.';
/** Only whole sets go to the unit: a cut one leaves its songs half replaced. */
export function tidySend(msgs) {
  if (!msgs.some(isBulk)) return msgs;
  const s = sets(msgs), whole = ORDER.map((k) => KINDS[k]).flatMap((k) => s[k.key] ?? []), lost = msgs.filter(isBulk).some((m) => { const p = parse(m); return !p || !s[KINDS[p.kind].key]; });
  if (lost && typeof document !== 'undefined') toast(CUT, 'warn');
  return [...msgs.filter((m) => !isBulk(m)), ...whole];
}
export function sendQuestion(msgs) {
  const s = sets(msgs), names = ORDER.map((k) => KINDS[k]).filter((k) => s[k.key]).map((k) => k.label.toLowerCase()); if (!names.length) return null;
  return { title: 'Bulk Dump', ok: 'Send', text: `This replaces all ${names.join(' and all ')} in the PSR-280.`, more: 'First stop the accompaniment and the song on the unit: otherwise it takes nothing. Its buttons do not work while it receives. Save its own songs and registrations first with Bulk Dump on the unit.' };
}
export const items = (msgs) => { const s = sets(msgs); return ORDER.map((k) => KINDS[k]).filter((k) => s[k.key]).map((k) => ({ key: k.key, label: k.label, name: '', object: null, msgs: s[k.key] })); };
export const describe = (raw) => { const p = parse(raw); return !p ? 'PSR-280 Bulk Dump: a damaged block' : `PSR-280 ${KINDS[p.kind].label}: ${p.end ? 'end of the dump' : `block ${p.offset / BLOCK + 1} of ${Math.ceil(KINDS[p.kind].size / BLOCK)}`}`; };
export const panelDump = { text: 'stop the accompaniment and the song, press the right Overall button until MIDI shows, press 1 (BULKDUMP) and then START/STOP', quiet: 4000, expect: complete };
/** The messages of both kinds for the bytes that at(kind, offset) gives. */
export const build = (at) => ORDER.flatMap((kind) => {
  const out = [], { size } = KINDS[kind];
  for (let offset = 0; offset < size; offset += BLOCK) {
    const count = Math.min(BLOCK, size - offset), n = packed(count), k7 = used(count), place = offset / 7 * 8, d = [n >> 7, n & 127, k7 >> 7, k7 & 127, place >> 14, (place >> 7) & 127, place & 127];
    for (let i = 0; i < n; i += 8) { let high = 0; for (let k = 0; k < 7; k++) { const x = i / 8 * 7 + k < count ? at(kind, offset + i / 8 * 7 + k) : 0; d.push(x & 127); high |= (x >> 7) << (6 - k); } d.push(high); }
    out.push(Uint8Array.from([...START, kind, ...d, (128 - (d.reduce((a, b) => a + b, 0) & 127)) & 127, 0xf7]));
  }
  return [...out, Uint8Array.from([...START, kind, 0, 1, 0, 1, 127, 127, 127, 0xf7])];
});
