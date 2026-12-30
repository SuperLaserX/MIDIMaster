// UDO DMNO, Super 6, Super Gemini and Super 8: the patch and performance files on their drives. Evidence: the owner's manuals (folders,
// file names) and the lengths, versions and names in the files of UDO's open sound packs. docs/devices/udo-dmno.md, udo-super-6.md
//
// Every file starts with 64 bytes: a name (32), the version, the lengths. Only what is listed here is accepted.
const u32 = (b, at) => (b[at] | (b[at + 1] << 8) | (b[at + 2] << 16) | (b[at + 3] << 24)) >>> 0;
const has = (b, at, want) => want.every((v, i) => u32(b, at + 4 * i) === v);
const PATCH_G = (b, at) => has(b, at + 0x20, [0, 9, 0, 26048]);
export const DMNO_PATCH = 864, DMNO_PERF = 1888;
const PATCH_D = (b, at) => has(b, at + 0x20, [0, 2, 0, DMNO_PATCH, 0xfecd4567]);
/** One kind of file: folder on the drive, letter before the place, ending, size, and what must stand at its start. inner: the name is in the file too. */
export const KINDS = {
  s6: { key: 's6', label: 'Patch', many: 'Patches', folder: 'patch_banks', prefix: 'p', ext: '.s6', size: 36224, inner: true, ok: (b) => [4, 5].some((v) => has(b, 0x20, [0, v, 36224, 3200]) && has(b, 0x80, [0, v, 36224, 3200])), version: '4 or 5' },
  usg: { key: 'usg', label: 'Patch', many: 'Patches', folder: 'patch_banks_a', second: 'patch_banks_b', prefix: 'p', ext: '.usg', size: 26048, ok: (b) => PATCH_G(b, 0), version: '9' },
  xsg: { key: 'xsg', label: 'Performance', many: 'Performances', folder: 'performances_a', second: 'performances_b', prefix: 'x', ext: '.xsg', size: 52224, ok: (b) => (has(b, 0x20, [0, 8, 52224]) || has(b, 0x20, [0, 9, 52224])) && PATCH_G(b, 0x40) && PATCH_G(b, 0x6600), version: '8 or 9' },
  ud4: { key: 'ud4', label: 'Patch', many: 'Patches', folder: 'patch_banks_a', prefix: 'p', ext: '.ud4', size: DMNO_PATCH, inner: true, ok: (b) => PATCH_D(b, 0), version: '2' },
  xd4: { key: 'xd4', label: 'Performance', many: 'Performances', folder: 'performances_a', prefix: 'x', ext: '.xd4', size: DMNO_PERF, inner: true, ok: (b) => has(b, 0x20, [0, 2, DMNO_PERF, DMNO_PATCH, 0xabcd1234]) && PATCH_D(b, 0x40) && PATCH_D(b, 0x3a0), version: '2' },
};
/** Why a file is not accepted, or ''. */
export function problem(kind, b) {
  const k = KINDS[kind]; if (b.length !== k.size) return `${b.length} bytes, not ${k.size}`;
  return k.ok(b) ? '' : `not version ${k.version} of this file, the only one the editor knows`;
}
export const kindOf = (b, kinds = Object.keys(KINDS)) => kinds.find((k) => !problem(k, b)) ?? null;

const NAME = 32, CHAR = /[A-Za-z0-9_!&'-]/;
export const LONGEST = 29; // the longest that UDO itself uses
/** A name as UDO asks for it: no spaces. */
export const cleanName = (s) => [...String(s ?? '').trim().replace(/\s+/g, '_')].filter((c) => CHAR.test(c)).join('').slice(0, LONGEST);
export const allowed = (code) => CHAR.test(String.fromCharCode(code));
export function readName(b, at = 0) { let s = ''; for (let i = 0; i < NAME && b[at + i]; i++) s += b[at + i] >= 32 && b[at + i] < 127 ? String.fromCharCode(b[at + i]) : '?'; return s; }
export function writeName(b, name, at = 0) { const s = cleanName(name); for (let i = 0; i < NAME; i++) b[at + i] = i < s.length ? s.charCodeAt(i) : 0; }

/** 'p3_Name.ud4' -> {slot: 3, name}, or null. */
export function parseFile(kind, file) {
  const k = KINDS[kind], m = new RegExp(`^${k.prefix}([1-8])[_ ]+(.*)\\${k.ext}$`, 'i').exec(file); return m ? { slot: Number(m[1]), name: m[2] } : null;
}
export const fileName = (kind, slot, name) => `${KINDS[kind].prefix}${slot}_${name}${KINDS[kind].ext}`;
export const BANK = /^[a-h][1-4]$/i;
/** A bank is 'a1', or 'b/a1' in the second memory group (Super Gemini and Super 8). */
export const bankText = (bank) => (bank.includes('/') ? `group B, ${bank.split('/')[1].toUpperCase()}` : bank.toUpperCase());
export const placeText = (bank, slot) => `${bankText(bank)}-${slot}`;
export const folderOf = (kind, bank) => `${bank.includes('/') ? KINDS[kind].second : KINDS[kind].folder}/${bank.split('/').pop()}`;

// ------------------------------------------------------------------ several files as one entry of the Branch Library (.mmudo)
const MAGIC = 'MMUDO1', enc = new TextEncoder(), dec = new TextDecoder();
/** [{kind, bank, slot, name, bytes}] -> bytes: the magic, the length of a list, the list, the files. */
export function pack(items) {
  const head = enc.encode(JSON.stringify(items.map(({ kind, bank, slot, name, bytes }) => ({ kind, bank, slot, name, size: bytes.length })))), out = new Uint8Array(10 + head.length + items.reduce((n, x) => n + x.bytes.length, 0));
  out.set(enc.encode(MAGIC)); new DataView(out.buffer).setUint32(6, head.length, true); out.set(head, 10); let at = 10 + head.length; for (const x of items) { out.set(x.bytes, at); at += x.bytes.length; } return out;
}
/** The files again; null for something else or a damaged entry. */
export function unpack(b) {
  if (b.length < 10 || dec.decode(b.subarray(0, 6)) !== MAGIC) return null; const n = u32(b, 6); let list; try { list = JSON.parse(dec.decode(b.subarray(10, 10 + n))); } catch { return null; }
  let at = 10 + n; const out = []; if (!Array.isArray(list)) return null;
  for (const x of list) { const bytes = b.slice(at, at + x.size); at += x.size; if (!KINDS[x.kind] || problem(x.kind, bytes)) return null; out.push({ kind: x.kind, bank: String(x.bank ?? ''), slot: Number(x.slot) || 0, name: String(x.name ?? ''), bytes }); }
  return at === b.length ? out : null;
}
