// The backup files of the Roland SYSTEM-1 and SYSTEM-1m (SYSTEM1_PATCH1.PRM to SYSTEM1_PATCH64.PRM, PLUGOUT_PATCH1.PRM to 64):
// one patch as text, one value a line, "LFO_WAVE(0);", the name last. docs/devices/roland-system1.md, "Backup files".
import { readParam, writeParam } from '../../core/model/memmap.js';
import { VALUES, WORDS } from './roland-system1-data.js';

const ROWS = [...VALUES, ...WORDS].map(([file, key]) => [file, key]);

export const fileText = (bytes) => Array.from(bytes, (b) => String.fromCharCode(b)).join('');
export const isBackup = (text) => /^\s*LFO_WAVE\s*\(-?\d+\);/.test(text) && /FLT_LPF\s*\(-?\d+\);/.test(text);

/** The text of a file as a patch: `patch` has params, init() and nameField. A value the file leaves out or has out of range is the first one, as in the unit. */
export function readBackup(text, patch, first) {
  const by = new Map(patch.params.map((p) => [p.key, p])), keys = new Map(ROWS);
  let d = first();
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*\((.*)\);\s*$/.exec(line);
    if (!m) continue;
    if (m[1] === 'PATCH_NAME') { d = patch.nameField.set(d, m[2]); continue; }
    const p = by.get(keys.get(m[1])); let v = Number(m[2]);
    if (p && p.max > 0x7fffffff && v < 0) v += 2 ** 32; // the unit writes these signed
    if (p && /^-?\d+$/.test(m[2]) && v >= p.min && v <= p.max) writeParam(d, p, v);
  }
  return d;
}

/** The unit ends a name at the first ")" and a line at the first ";" when it reads a file: other brackets and a comma stand for them. */
const safeName = (s) => s.replace(/\)/g, ']').replace(/\(/g, '[').replace(/;/g, ',');
export function writeBackup(d, patch) {
  const by = new Map(patch.params.map((p) => [p.key, p]));
  return `${ROWS.map(([file, key]) => `${file}(${readParam(d, by.get(key)) | 0});\r\n`).join('')}PATCH_NAME(${safeName(patch.name(d))});\r\n`;
}
