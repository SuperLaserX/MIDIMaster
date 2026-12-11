// The messages the editor's "Editor plays" sends for a user pattern (roland-mc303-preview.js setupMessages): read from
// a backup folder's pattern setups, printed as JSON lines of hex for mc303preview.py `setup` (queue row 56a).
//   node tools/roland/mc303/preview_msgs.mjs re/roland/mc303/backup/<name> 50 > re/roland/mc303/probe/s6/u50_setup.json
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '../../..');
const imp = (p) => import(pathToFileURL(path.join(root, p)).href);
const SQ = await imp('js/devices/defs/roland-mc303-seq.js');
const PV = await imp('js/devices/defs/roland-mc303-preview.js');
const { PATTERN_PARTS } = await imp('js/devices/defs/roland-mc303-pattern.js');

const [dir, num] = process.argv.slice(2);
const n = Number(num) - 1;
const split = (b) => { const out = []; let s = -1; for (let i = 0; i < b.length; i++) { if (b[i] === 0xf0) s = i; else if (b[i] === 0xf7 && s >= 0) { out.push(Uint8Array.from(b.subarray(s, i + 1))); s = -1; } } return out; };
const t = SQ.tableFromMsgs(SQ.PSU.aa, split(fs.readFileSync(path.join(dir, 'seq_pattern_setup.syx'))), SQ.patternSetupsInit());
const out = { pattern: n + 1, parts: [] };
for (const part of PATTERN_PARTS) {
  const i = SQ.SETUP_PARTS.indexOf(part.key);
  const s = t.subarray(n * SQ.PSU.size + SQ.PSU.header + i * SQ.PSU.part, n * SQ.PSU.size + SQ.PSU.header + (i + 1) * SQ.PSU.part);
  out.parts.push({ part: part.key, channel: part.channel, block: PV.smBlock(part.channel), setup: Array.from(s), msgs: PV.setupMessages(s, part.channel).map((m) => Array.from(m)) });
}
console.log(JSON.stringify(out));
