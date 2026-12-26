// The backup files of the Roland VT-4 (folders BACKUP and RESTORE): VT4_PATCH1.PRM to 8, VT4_ROBOT1.PRM to 8 and so on, one
// stored entry as text, one value a line, "PRM_OCTAVE(2);". The names are two numbers of four characters each.
import { writeParam } from '../../core/model/memmap.js';

const fx = (list = ['type', 'p1', 'p2', 'p3', 'p4']) => list.map((k, i) => [i ? `PRM_${i}` : 'PRM_TYPE', k]);
/** The lines of a file in the order of the unit, without the two of the name: [name in the file, key of the value]. */
export const LINES = {
  patch: [['CHARA_ROBOT', 'robot'], ['CHARA_HARMONY', 'harmony'], ['CHARA_VOCODER', 'vocoder'], ['CHARA_MEGAPHONE', 'megaphone'], ['CHARA_RBT_TYPE', 'robotType'], ['CHARA_HRM_TYPE', 'harmonyType'], ['CHARA_VOC_TYPE', 'vocoderType'], ['CHARA_MGP_TYPE', 'megaphoneType'], ['CHARA_RVB_TYPE', 'reverbType'], null,
    ['SLDR_PITCH', 'pitch'], ['SLDR_FORMANT', 'formant'], ['SLDR_BALANCE', 'balance'], ['SLDR_REVERB', 'reverbLevel'], ['SLDR_AUTO_PITCH', 'autoPitch'], ['SLDR_KEY', 'key'], ['SLDR_GLOBAL_LVE', 'level']],
  robot: [['PRM_OCTAVE', 'octave'], ['PRM_FDB_SW', 'fdbSwitch'], ['PRM_FDB_RES', 'fdbResonance'], ['PRM_FDB_LEVEL', 'fdbLevel'], null],
  harmony: [...['LEVEL', 'KEY', 'GENDER'].flatMap((x) => [1, 2, 3].map((n) => [`PRM_${x}${n}`, `${x.toLowerCase()}${n}`])), null],
  megaphone: [...fx(), null], reverb: [...fx(), null], vocoder: [...fx(), null],
  equalizer: [['PRM_EQUALIZER', 'on'], ['PRM_LO_SLF_FREQ', 'lowF'], ['PRM_LO_SLF_GAIN', 'lowG'], ['PRM_LO_MID_FREQ', 'lowMidF'], ['PRM_LO_MID_Q', 'lowMidQ'], ['PRM_LO_MID_GAIN', 'lowMidG'], ['PRM_HI_MID_FREQ', 'highMidF'], ['PRM_HI_MID_Q', 'highMidQ'], ['PRM_HI_MID_GAIN', 'highMidG'], ['PRM_HI_SLF_FREQ', 'highF'], ['PRM_HI_SLF_GAIN', 'highG'], null],
};
const NAMES = (kind) => (kind === 'patch' ? ['CHARA_NAME_00', 'CHARA_NAME_04'] : ['PRM_NAME_00', 'PRM_NAME_04']);
export const fileName = (kind, n) => `VT4_${kind.toUpperCase()}${n}.PRM`;
export const fileText = (bytes) => Array.from(bytes, (b) => String.fromCharCode(b)).join('');
/** Which memory a file is from. The megaphone, the vocoder and the reverb have the same lines, so the file name tells them apart. */
export function fileKind(text, name = '') {
  const has = (k) => new RegExp(`^\\s*${k}\\s*\\(`, 'm').test(text);
  const own = has('CHARA_ROBOT') ? 'patch' : has('PRM_OCTAVE') ? 'robot' : has('PRM_LEVEL1') ? 'harmony' : has('PRM_EQUALIZER') ? 'equalizer' : null;
  if (own) return own;
  return has('PRM_TYPE') && has('PRM_4') ? /VT4_(MEGAPHONE|VOCODER|REVERB)/i.exec(name)?.[1].toLowerCase() ?? null : null;
}
/** The effect numbers in a file count from 0 (none); on the page the byte of the message is one less. */
const toPage = (key, v) => (key === 'type' ? (v - 1) & 0x7f : v), toFile = (key, v) => (key === 'type' ? (v + 1) & 0x7f : v);

/** The text of a file as the data of its object: obj has params, init() and nameField. A value that is missing or out of range is the first one, as in the unit. */
export function readBackup(text, kind, obj, first) {
  const d = first(), values = new Map();
  for (const line of text.split(';')) { const m = /^\s*([A-Z0-9_]+)\s*\((-?\d+)\)\s*$/.exec(line); if (m) values.set(m[1], Number(m[2])); }
  for (const row of LINES[kind]) {
    const p = row && values.has(row[0]) ? obj.params.find((x) => x.key === row[1]) : null; if (!p) continue;
    const v = toPage(row[1], values.get(row[0])); if (p.options ? p.options.some(([x]) => x === v) : v >= p.min && v <= p.max) writeParam(d, p, v);
  }
  if (!obj.nameField) return d;
  const chars = NAMES(kind).flatMap((k) => { const v = values.get(k) ?? 0; return [24, 16, 8, 0].map((s) => v >>> s & 127); });
  return obj.nameField.set(d, chars.map((c) => (c > 31 ? String.fromCharCode(c) : ' ')).join('').trimEnd());
}
export function writeBackup(d, kind, obj, read) {
  const out = [], codes = obj.nameField?.codes(d) ?? [0, 0, 0, 0, 0, 0, 0, 0];
  for (const row of LINES[kind]) {
    if (row) out.push(`${row[0]}(${toFile(row[1], read(d, obj.params.find((x) => x.key === row[1])))})`);
    else NAMES(kind).forEach((k, i) => out.push(`${k}(${codes.slice(4 * i, 4 * i + 4).reduce((v, c) => v * 256 + c, 0)})`));
  }
  return out.map((l) => `${l};\r\n`).join('');
}
