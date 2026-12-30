// Layer setups of the Nina: which preset each of the four layers plays, its voices, notes, channel and outputs. The Nina gives them out only in its backup
// (patches_backup_NNNN.zip, presets/layers/NNN_NAME.json) and takes them back with Restore. docs/devices/melbourne-instruments-nina.md.
import { readZip, isZip } from '../../core/disk/zip.js';
import { zipBytes } from '../../core/disk/zipwrite.js';
import { BytesSource } from '../../core/disk/source.js';
import { noteName } from '../../core/ui/stepgrid.js';
import { full } from './melbourne-nina-data.js';

const numbers = (n, from = 0) => Array.from({ length: n }, (_, i) => String(i + from)), NOTES = numbers(128).map((n) => `${n}, ${noteName(Number(n))}`), LAYERS = 4;
/** The settings of a layer; a pattern has them too, for each track. */
export const LAYER_ROWS = [
  { p: '~Layer_Num_Voices', label: 'Voices', list: numbers(13), help: 'The Nina has 12 voices for all layers together' }, { p: '~Patch_Volume', label: 'Volume' }, { p: '~Octave_Offset', label: 'Octave', list: numbers(11, -5) }, { p: '~Output_Routing', label: 'Output', list: ['1', '2', '3', '4', '1-2', '3-4', '1-2-3-4'] },
  { p: '~Midi_Channel_Filter', label: 'MIDI channel', list: ['Omni', ...numbers(16, 1)] }, { p: '~Midi_Low_Note_Filter', label: 'Lowest note', list: NOTES }, { p: '~Midi_High_Note_Filter', label: 'Highest note', list: NOTES }, { p: '~MPE_Mode', label: 'MPE', list: ['Off', 'On: Master Ch1', 'On: Master Ch16'] }, { p: '~CV_A_Select', label: 'CV A', list: numbers(4, 1) }, { p: '~CV_B_Select', label: 'CV B', list: numbers(4, 1) },
];
export const ZONE_ROWS = [{ p: '~MPE_Lower_Zone_Num_Channels', label: 'MPE lower zone channels', list: numbers(16) }, { p: '~MPE_Upper_Zone_Num_Channels', label: 'MPE upper zone channels', list: numbers(16) }];

const text8 = new TextDecoder(), FILE = /(?:^|\/)presets\/layers\/(\d{3})_([^/]+)\.json$/i;
export const layerOf = (j, t) => j.layers.find((l) => l?.layer_num === t + 1);
export const valueIn = (list, path) => { const v = list.find((e) => e?.path === full(path))?.value; return typeof v === 'number' ? v : null; };
export const putIn = (list, path, v) => { const e = list.find((x) => x?.path === full(path)); if (e) e.value = Math.fround(v); else list.push({ path: full(path), value: Math.fround(v) }); };
/** A layer setup file -> its JSON; null when it is none. A pattern has the same layers and a preset in each. */
export function readLayers(bytes) {
  let j; try { j = JSON.parse(typeof bytes === 'string' ? bytes : text8.decode(bytes)); } catch { return null; }
  return Array.isArray(j?.common) && Array.isArray(j.layers) && [0, 1, 2, 3].every((t) => { const l = layerOf(j, t); return Array.isArray(l?.params) && !l.patch && Number.isInteger(l.bank_num) && Number.isInteger(l.patch_num); }) ? j : null;
}
export const print = (v, key = '', pad = '') => {
  const next = `${pad}    `;
  if (Array.isArray(v)) return v.length ? `[\n${v.map((x) => next + print(x, '', next)).join(',\n')}\n${pad}]` : '[]';
  if (v && typeof v === 'object') { const l = Object.entries(v); return l.length ? `{\n${l.map(([k, x]) => `${next}${JSON.stringify(k)}: ${print(x, k, next)}`).join(',\n')}\n${pad}}` : '{}'; }
  return typeof v === 'number' && key === 'value' && Number.isInteger(v) ? `${v}.0` : JSON.stringify(v);
};
export const writeLayers = (j) => new TextEncoder().encode(print(j));
/** One layer with all voices, on every channel, as the Nina starts. */
export function initLayers() {
  const v = (p, x) => ({ path: full(p), value: Math.fround(x) });
  return { version: '0.2.0', common: ZONE_ROWS.map((r) => v(r.p, 0)), layers: Array.from({ length: LAYERS }, (_, t) => ({ layer_num: t + 1, bank_num: 1, patch_num: t + 1, params: [v('~Layer_Num_Voices', t ? 0 : 12 / 13), v('~Midi_Low_Note_Filter', 0), v('~Midi_High_Note_Filter', 1), v('~Midi_Channel_Filter', 0), v('~Output_Routing', 6 / 7), v('~CV_A_Select', 0), v('~CV_B_Select', 1 / 4), v('~MPE_Mode', 0), v('~Patch_Volume', 1), v('~Octave_Offset', 5 / 11)] })), revision: 1 };
}
/** The layer setups in a backup: Map(number -> { name, j }); null when it is no such file. */
export async function readBackup(bytes, file = '') {
  if (!isZip(bytes)) return null; const zip = await readZip(new BytesSource(bytes, file)), out = new Map(), left = []; let backup = false;
  for (const e of zip.entries) { if (/(^|\/)presets\/(patches|patterns|layers)\//.test(e.name)) backup = true; const m = FILE.exec(e.name); if (!m || e.dir || e.size > 1e6) continue; const j = readLayers(await zip.read(e)), n = Number(m[1]); if (j && n <= 127) out.set(n, { name: m[2], j }); else left.push(e.name.replace(/^.*\//, '')); }
  return backup ? { items: out, left } : null;
}
/** A backup with layer setups only. The empty folder is for the restore script, which looks into it. */
export const writeBackup = (items) => zipBytes([{ name: 'presets/patches/', bytes: new Uint8Array(0) }, ...[...items].sort((a, b) => a[0] - b[0]).map(([n, x]) => ({ name: `presets/layers/${String(n).padStart(3, '0')}_${x.name}.json`, bytes: writeLayers(x.j) }))]);
export const BACKUP = 'patches_backup.zip';
