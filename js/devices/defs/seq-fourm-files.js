// Sequential Fourm: program files and program tools (docs/devices/seq-fourm.md "Files and tools"). No DOM here.
//
// Files (every one holds whole 4096-byte program records: the program's 727 bytes, byte n = NRPN n, then zeros):
//   .fourm_prog                     one record, nothing else (e.g. a Basic Program.fourm_prog)
//   .fourm / FOURM_*.dat            "FOURM   Data>" + records + "<FOURM   Data" (All FOURM Data; a factory file: 256)
//   .fourm_lib                      "FOURM   Libr>" + records + "<FOURM   Libr" (Program Library)
//   .fourm_seq / _arp / _filter     "FOURMSeqTmpl>" / "FOURMArpTmpl>" / "FOURMFltTmpl>" + records + "<FOURMSeqTmpl"...
//                                   (templates: a record's sequencer / arpeggiator / filter part is applied)
//   .fourm_bank / .syx              raw SysEx: program dumps F0 01 3B 02 bank prog <4688 packed> F7 (or edit buffers 03)
// Tools: copy / paste of the sequencer and the arpeggiator, templates, Initialize Seq / Voice. The genetics, morpher and
// patch maker are the generic generator's (generic/generator.js) over the program's parts (GROUPS in seq-fourm.js).
import { PROGRAM_SIZE, HIGH, wordOf, setWord, nameOf, decodeProgram, isProgram, isEdit, programFrame, initProgram, CATEGORIES,
  noteAt, velocityAt, restAt, tieAt, glideAt, GROUPS, FILE_ACCEPT } from './seq-fourm.js';

export const RECORD = 4096;
const MARK = { data: 'FOURM   Data', lib: 'FOURM   Libr', seq: 'FOURMSeqTmpl', arp: 'FOURMArpTmpl', flt: 'FOURMFltTmpl' };
export const KINDS = {
  prog: { ext: '.fourm_prog', label: 'FOURM Program' },
  data: { ext: '.fourm', label: 'FOURM All Banks Data' },
  lib: { ext: '.fourm_lib', label: 'FOURM Program Library' },
  seq: { ext: '.fourm_seq', label: 'FOURM Sequencer Templates' },
  arp: { ext: '.fourm_arp', label: 'FOURM Arp Templates' },
  flt: { ext: '.fourm_filter', label: 'FOURM Filter Templates' },
  syx: { ext: '.syx', label: 'SysEx' },
};
export const ACCEPT = FILE_ACCEPT;
const ascii = (s) => Array.from(s, (c) => c.charCodeAt(0));
const same = (b, at, s) => s.length <= b.length - at && ascii(s).every((c, i) => b[at + i] === c);

/** A program (727 bytes or more) as a 4096-byte record. */
export function record(d) {
  const r = new Uint8Array(RECORD);
  r.set(d.subarray ? d.subarray(0, PROGRAM_SIZE) : d.slice(0, PROGRAM_SIZE));
  return r;
}
/** A container file: "<mark>>" + records + "<<mark>". */
export function wrap(kind, programs) {
  const m = MARK[kind];
  if (!m) throw new Error(`No container for ${kind}`);
  const out = new Uint8Array(26 + RECORD * programs.length);
  out.set(ascii(`${m}>`), 0);
  programs.forEach((d, i) => out.set(record(d), 13 + RECORD * i));
  out.set(ascii(`<${m}`), out.length - 13);
  return out;
}
export const progFile = (d) => record(d);
/** Program dumps into their slots (a .fourm_bank: raw SysEx). items: [{data, bank, prog}] */
export const bankSyx = (items) => Uint8Array.from(items.flatMap((it) => programFrame(it.data, it.bank, it.prog)));

const messages = (b) => { const out = []; let s = -1; for (let i = 0; i < b.length; i++) { if (b[i] === 0xf0) s = i; else if (b[i] === 0xf7 && s >= 0) { out.push(Array.from(b.subarray(s, i + 1))); s = -1; } } return out; };
const item = (data, extra = {}) => ({ data: Uint8Array.from(data.subarray ? data.subarray(0, PROGRAM_SIZE) : data.slice(0, PROGRAM_SIZE)), name: nameOf(data), category: data[86], ...extra });

/** Any of the Fourm files above or a .syx: {kind, items: [{data (727 bytes), name, category, bank?, prog?}]}. */
export function readFile(bytes, fileName = '') {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (b[0] === 0xf0) {
    const items = [];
    for (const m of messages(b)) if (isProgram(m) || isEdit(m)) { const r = decodeProgram(m); items.push(item(r.data, r.bank != null ? { bank: r.bank, prog: r.prog } : {})); }
    if (!items.length) throw new Error('No Fourm programs in this SysEx file.');
    return { kind: 'syx', items };
  }
  for (const [kind, m] of Object.entries(MARK)) {
    if (!same(b, 0, `${m}>`)) continue;
    if (!same(b, b.length - 13, `<${m}`) || (b.length - 26) % RECORD) throw new Error(`A ${KINDS[kind].label} file with a broken end.`);
    const n = (b.length - 26) / RECORD;
    // All FOURM Data in slot order: 512 = U1, U2, F1, F2; a factory file (256) = F1, F2
    const slot = (i) => (kind !== 'data' ? {} : n === 512 ? { bank: i >> 7, prog: i & 127 } : n === 256 && /factory/i.test(fileName) ? { bank: 2 + (i >> 7), prog: i & 127 } : n <= 512 ? { bank: i >> 7, prog: i & 127 } : {});
    return { kind, items: Array.from({ length: n }, (_, i) => item(b.subarray(13 + RECORD * i, 13 + RECORD * (i + 1)), slot(i))) };
  }
  if (b.length === RECORD || (/\.fourm_prog$/i.test(fileName) && b.length >= PROGRAM_SIZE)) return { kind: 'prog', items: [item(b)] };
  throw new Error('Not a Fourm file (.fourm_prog, .fourm, .fourm_lib, templates or SysEx).');
}

// ------------------------------------------------------------------ parts of a program (GROUPS in seq-fourm.js)
export { GROUPS };
export const GROUP = Object.fromEntries(GROUPS.map(([k, , bytes]) => [k, bytes]));
/** Templates: which part of the template program goes in. */
export const TEMPLATE_GROUPS = { flt: ['filter', 'filterEnv'], arp: ['arp'], seq: ['seq'] };
export function applyGroups(target, source, keys) {
  const d = Uint8Array.from(target);
  for (const k of keys) for (const b of GROUP[k]) d[b] = source[b];
  return d;
}

/** Initialize Seq: an empty sequence (every step a rest in each voice, as the Basic Program's unused steps), 16 steps. */
export function initSequence(src) {
  const d = Uint8Array.from(src);
  for (let b = 119; b < PROGRAM_SIZE; b++) d[b] = 0;
  for (let b = 119; b < 151; b++) d[b] = 0xff;
  d[116] = 16; d[117] = 0; d[118] = 0;
  return d;
}
/** Initialize Voice: the sound back to the Basic Program; the name, category and sequence stay. */
export function initVoice(src) {
  const base = initProgram();
  const d = Uint8Array.from(base);
  for (const b of [...GROUP.seq, ...GROUP.name, 86]) d[b] = src[b];
  return d;
}

export const categoryName = (v) => CATEGORIES[v] ?? String(v);
export { HIGH, wordOf, setWord, noteAt, velocityAt, restAt, tieAt, glideAt };
