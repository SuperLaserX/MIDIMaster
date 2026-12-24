// The Monomachine MKII's 64 user waveforms D01-D64 (DigiPRO, machines DPRO-DDRW and DPRO-DENS) <-> the shared wavetable
// tools (def.wavetables). A waveform is one cycle of 1024 samples of 24 bits, with band-limited copies at 512, 256 ...
// 4 samples for higher notes: 2044 words, high byte first, in the dump 5Dh with a name of four characters; 5Eh asks for
// one. The unit takes them only while GLOBAL > FILE > DIGIPRO MGR > RECEIVE waits, and writes them when that page is
// left (OS 1.32B, checked in an emulator: tools/elektron/check_mnm.mjs waves).
import { resampleCycle, toWords } from '../../core/wavetable/table.js';
import { splitSysex } from '../../core/ui/dom.js';
import { HEAD, isUnit, msg, pack7, unpack7 } from './elektron-mnm-format.js';
import { NAME_CHARS } from './elektron-mnm-params.js';

export const WAVES = 64, LENGTH = 1024, NAME = 4, SIZE = 7027;
const WORDS = 2 * LENGTH - 4, BYTES = 3 * WORDS, PACKED = BYTES + Math.ceil(BYTES / 7), LEVELS = [512, 256, 128, 64, 32, 16, 8, 4];
export const slotText = (i) => `D${String(i + 1).padStart(2, '0')}`;
export const request = (slot) => msg(0x5e, slot);
export const isWave = (m) => isUnit(m) && m[6] === 0x5d;

/** A cycle of 1024 samples as the unit's 24-bit words, its copies behind it. */
export const waveWords = (frame) => [LENGTH, ...LEVELS].flatMap((n) => Array.from(toWords(n === LENGTH ? frame : resampleCycle(frame, n), 24)));
export function waveDump(slot, name, words) {
  const bytes = words.flatMap((w) => [(w >> 16) & 255, (w >> 8) & 255, w & 255]);
  const body = [...String(name).toUpperCase().padEnd(NAME).slice(0, NAME)].map((c) => (NAME_CHARS.includes(c) && c < '\x7f' ? c.charCodeAt(0) : 32)).concat(pack7(bytes));
  const sum = body.reduce((a, v) => a + v, 0) & 0x3fff, n = body.length + 5;
  return Uint8Array.from([...HEAD, 0x5d, 1, 1, slot & 63, ...body, sum >> 7, sum & 127, n >> 7, n & 127, 0xf7]);
}
/** { slot, name, words } of a waveform dump whose sum and length are right, else null. */
export function parseWave(m) {
  if (!isWave(m) || m.length !== SIZE || m[SIZE - 3] * 128 + m[SIZE - 2] !== NAME + PACKED + 5) return null;
  let sum = 0;
  for (let i = 10; i < SIZE - 5; i++) sum += m[i];
  if ((sum & 0x3fff) !== m[SIZE - 5] * 128 + m[SIZE - 4]) return null;
  const b = unpack7(m, 14, SIZE - 5), words = Array.from({ length: WORDS }, (_, i) => ((b[3 * i] << 24) | (b[3 * i + 1] << 16) | (b[3 * i + 2] << 8)) >> 8);
  return { slot: m[9] & 63, name: String.fromCharCode(...m.slice(10, 14)).trimEnd(), words };
}
const toTable = (waves) => ({ name: waves[0].name, frameLength: LENGTH, frames: waves.map((w) => Float32Array.from(w.words.slice(0, LENGTH), (v) => v / 0x800000)), device: { kind: 'mnm', waves } });
/** Names of a table's waveforms: its own, or its first characters and a number. */
const nameFor = (table, k) => (table.frames.length === 1 ? String(table.name ?? '') : `${String(table.name ?? '').trim().slice(0, 2).padEnd(2, 'W')}${String(k + 1).padStart(2, '0')}`);
/** A table as dumps for the slots from `slot` on; a waveform that was not changed keeps the copies it came with. */
export function tableDumps(table, slot = 0) {
  const old = table.device?.kind === 'mnm' ? table.device.waves : [];
  if (slot + table.frames.length > WAVES) throw new Error(`${table.frames.length} waveforms from ${slotText(slot)} on do not fit: the unit has 64.`);
  return table.frames.map((f, k) => {
    const words = Array.from(toWords(f, 24)), kept = old.find((w) => words.every((v, i) => v === w.words[i]));
    return waveDump(slot + k, nameFor(table, k), kept ? kept.words : waveWords(f));
  });
}
export const WHERE = 'GLOBAL > FILE > DIGIPRO MGR > RECEIVE, POS ORG, ENTER';

export const wavetables = {
  page: 'Waveforms', frameLength: LENGTH, frames: { min: 1, max: WAVES }, depth: 24, float: false, rate: null,
  names: { length: NAME, chars: NAME_CHARS.replace(/[ÅÄÖ]/g, ''), upper: true },
  note: `MKII only. First open ${WHERE}: the unit shows WAITING. Leave the page with EXIT afterwards, and it writes the waveforms.`,
  help: 'A slot holds one cycle of 1024 samples. More frames go into the slots after the selected one. The machines DPRO-DDRW and DPRO-DENS play them. A slot without a waveform of yours does not answer.',
  slots: Array.from({ length: WAVES }, (_, i) => ({ id: i, label: slotText(i) })),
  needs: 'sysex',
  toDevice: (table, { slot = 0 } = {}) => tableDumps(table, slot),
  fromDevice: (data) => { const list = (data[0]?.length ? data : [data]).map(parseWave).filter(Boolean); if (!list.length) throw new Error('This is no Monomachine waveform.'); return toTable(list); },
  async read(g, slot = 0) {
    let m;
    try { m = await g.client.request(request(slot), { match: (_m, r) => isWave(r) && r[9] === slot, timeout: 6000 }); } catch { throw new Error(`No answer for ${slotText(slot)}: the unit sends only waveforms that were put there, and only a MKII has them.`); }
    const w = parseWave(m.raw ?? m);
    if (!w) throw new Error('The waveform came over damaged. Try again.');
    return toTable([w]);
  },
  async send(g, table, slot = 0) { for (const m of tableDumps(table, slot)) await g.client.send(m); },
  files: [{
    ext: '.syx', label: 'Monomachine waveforms (SysEx)',
    read(buf) { const list = splitSysex(buf).map((m) => parseWave(Array.from(m))).filter(Boolean); if (!list.length) throw new Error('No Monomachine waveform in this file.'); return [toTable(list)]; },
    write: (table, { slot = 0 } = {}) => { const list = tableDumps(table, Math.min(slot, WAVES - table.frames.length)), out = new Uint8Array(list.length * SIZE); list.forEach((m, i) => out.set(m, i * SIZE)); return out; },
  }],
};
