// The backup files of the Roland SE-02 (SE02_PATCH1.PRM to 128, SE02_PTN1.PRM to 128, SE02_SONG1.PRM to 16): one entry as text,
// one value a line, "OSC_RANGE1(3);". docs/devices/roland-se02.md, "Backup files".
import { readParam, writeParam } from '../../core/model/memmap.js';
import { FILE_ORDER, PATTERN, STEP, STEPS, SONG, PARTS, upTo } from './roland-se02-data.js';

export const fileText = (bytes) => Array.from(bytes, (b) => String.fromCharCode(b)).join('');
/** Which memory a file is from: 'patch', 'pattern', 'song' or null. */
export const fileKind = (text) => (/^\s*NAME1\s*\(/.test(text) && /^OSC_RANGE1\s*\(/m.test(text) ? 'patch' : /^\s*SCALE\s*\(/.test(text) && /^STEP1\s*\(/m.test(text) ? 'pattern' : /^\s*COM_DESTINATION\s*\(/.test(text) && /^BAR1\s*\(/m.test(text) ? 'song' : null);
/** The unit's own backup writes a space for a bracket in a name; at ";" its Restore ends the line. */
const safeName = (s) => s.replace(/[()]/g, ' ').replace(/;/g, ',');
const PTN_ORDER = ['SCALE', 'LENGTH', 'FIRST', 'LAST', 'DIRECTION', 'SHUFFLE', 'CHORD', 'DESTINATION', 'SYNC', 'TEMPO', 'KEY_TRIG', 'BANK', 'PATCH'], SONG_ORDER = ['COM_DESTINATION', 'COM_SYNC', 'COM_TEMPO', 'COM_KEY_TRIG', 'COM_LOOP'];
const keyOf = (list, file) => list.find((x) => x[2] === file)?.[3];
/** The patch of a part in a file: -1 no change, else the bank (A B C USER MANUAL D) times 128 plus the number. */
const FILE_BANKS = [1, 2, 3, 4, 0, 5];

/** The text of a file as the data of its object: `obj` has params, init() and names. A value the file leaves out or has out of range is the first one, as in the unit. */
export function readBackup(text, obj) {
  const by = new Map(obj.params.map((p) => [p.key, p])), kind = fileKind(text), d = obj.first();
  const put = (key, v) => { const p = by.get(key); if (p && v >= (p.min ?? 0) && v <= p.max) writeParam(d, p, v); };
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*\((.*)\);\s*$/.exec(line); if (!m) continue;
    const [, file, value] = m, list = value.split(',').map(Number);
    if (kind === 'patch' && /^NAME[12]$/.test(file)) { obj.names[Number(file[4]) - 1].set(d, value); continue; }
    if (!/^-?\d+(,-?\d+)*$/.test(value)) continue;
    if (kind === 'patch') put(FILE_ORDER.find((x) => x[1] === file)?.[2], list[0]);
    else if (kind === 'pattern') { const n = /^STEP(\d+)$/.exec(file)?.[1]; if (n) STEP.forEach(([, , k], i) => put(`${k}${n}`, k === 'prm' ? Math.max(0, list[i]) : list[i])); else put(keyOf(PATTERN, file), list[0]); }
    else if (kind === 'song') {
      const n = /^BAR(\d+)$/.exec(file)?.[1]; if (!n) { put(keyOf(SONG, file), list[0]); continue; }
      const [patch, pattern, repeat] = list; put(`pattern${n}`, pattern + 1); put(`repeat${n}`, repeat); put(`bank${n}`, patch < 0 ? 6 : FILE_BANKS[patch >> 7] ?? 6); put(`patch${n}`, patch < 0 ? 0 : patch & 127);
    }
  }
  return d;
}

export function writeBackup(d, obj, kind) {
  const by = new Map(obj.params.map((p) => [p.key, p])), get = (k) => readParam(d, by.get(k)), out = [];
  if (kind === 'patch') { obj.names.forEach((n, i) => out.push(`NAME${i + 1}(${safeName(n.get(d))})`)); for (const [, file, key] of FILE_ORDER) out.push(`${file}(${get(key)})`); }
  if (kind === 'pattern') { for (const f of PTN_ORDER) out.push(`${f}(${f === 'CHORD' ? 0 : get(keyOf(PATTERN, f))})`); for (const i of upTo(STEPS)) out.push(`STEP${i + 1}(${STEP.map(([, , k]) => (k === 'prm' ? get(`${k}${i + 1}`) || -1 : get(`${k}${i + 1}`))).join(',')})`); }
  if (kind === 'song') { for (const f of SONG_ORDER) out.push(`${f}(${get(keyOf(SONG, f))})`); for (const i of upTo(PARTS)) { const n = i + 1, b = get(`bank${n}`); out.push(`BAR${n}(${b === 6 ? -1 : FILE_BANKS.indexOf(b) * 128 + get(`patch${n}`)},${get(`pattern${n}`) - 1},${get(`repeat${n}`)})`); } }
  return out.map((l) => `${l};\r\n`).join('');
}
