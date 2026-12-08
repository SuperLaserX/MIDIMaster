// Holds the Mopho, Tetra and Prophet '08 editors (js/devices/defs/dsi-*.js) to the tables of the Tetra's own Main OS
// 1.5 (Tetra_Main_1.5.syx: a PIC32 image at 0x9D000000, in 1024-byte blocks each packed on its own; the Mopho and
// Prophet '08 OS images are encrypted). The OS's tables (file offsets = address - 0x9D000000):
//   0x196DC  program byte -> NRPN (bytes)              0x19934  NRPN -> program byte (words)
//   0x19AC4  program byte -> maximum                   0x197A4  Mopho program byte -> Tetra byte (words)
//   0x19560  global NRPN - 384 -> global index (words) 0x195E8  global index -> maximum (words)
// and the Prophet '08 import (0x9D00DE90), which reads each P08 byte b as NRPN b through 0x19934.
//
//   node tools/sequential/check_dsi_tables.mjs [Tetra_Main_1.5.syx]     writes re/sequential/tetra/check.json

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const DEFAULT_OS = path.join(ROOT, 're/sequential/tetra/fw/Tetra_OS_M1.5_V1.2/Tetra_Main_1.5.syx');

/** A DSI OS update (F0 01 <id> 6D/6E ...): a 4-byte header, then 1024-byte blocks each packed on its own (1171 bytes). */
export function unpackOs(syx) {
  const body = syx.subarray(4, syx.length - 1);
  const out = [];
  for (let i = 0; i + 1171 <= body.length; i += 1171) {
    const blk = body.subarray(i, i + 1171);
    for (let g = 0; g < 1171; g += 8) for (let k = 0; k < 7 && g + 1 + k < 1171; k++) out.push(blk[g + 1 + k] | (((blk[g] >> k) & 1) << 7));
  }
  return Buffer.from(out);
}

const maxOf = (p) => (p.options ? Math.max(...p.options.map(([v]) => v)) : p.max);

export async function checkDsiTables(osSyx) {
  const os = unpackOs(osSyx);
  const tetra = await import('../../js/devices/defs/dsi-tetra.js');
  const mopho = await import('../../js/devices/defs/dsi-mopho.js');
  const p08 = await import('../../js/devices/defs/dsi-prophet08.js');
  const b2n = (b) => os[0x196dc + b];
  const n2b = (n) => os.readUInt16LE(0x19934 + 2 * n);
  const maxAt = (b) => os[0x19ac4 + b];
  const fails = [];
  const res = { os: { bytes: os.length, banner: os.toString('latin1', 0x1bc30, 0x1bc50).replace(/\s+/g, ' ').trim() } };
  const fail = (what) => fails.push(what);

  // 1. Tetra program: the byte -> NRPN map, both ways, and every layer-A parameter's range
  const A = tetra.PARAMS.filter((p) => p.offset < 200);
  const byByte = new Map(A.map((p) => [p.offset, p]));
  for (let b = 0; b < 200; b++) {
    const p = byByte.get(b);
    const osN = b2n(b);
    if (b >= 184) { if (p) fail(`Tetra byte ${b}: the name, not a parameter`); continue; }
    if (!p) { if (osN !== 255 || maxAt(b) !== 0) fail(`Tetra byte ${b}: the OS has NRPN ${osN} / max ${maxAt(b)}, the editor nothing`); continue; }
    if (b === 117) { if (n2b(117) !== 117 || p.nrpn !== 117) fail('Tetra byte 117: NRPN 117 -> 117'); }
    else if (osN !== p.nrpn) fail(`Tetra byte ${b} ${p.key}: OS NRPN ${osN}, editor ${p.nrpn}`);
    if (p.nrpn != null && n2b(p.nrpn) !== b) fail(`Tetra NRPN ${p.nrpn}: the OS's reverse map gives byte ${n2b(p.nrpn)}, not ${b}`);
    if (maxOf(p) !== maxAt(b)) fail(`Tetra byte ${b} ${p.key}: OS maximum ${maxAt(b)}, editor ${maxOf(p)}`);
  }
  res.tetraProgram = { params: tetra.PARAMS.length, layerA: A.length, checkedBytes: 184 };
  // layer B: NRPN 200 + n, byte 200 + the layer-A byte (the OS's NRPN path 0x9D012354)
  for (const p of tetra.PARAMS.filter((q) => q.offset >= 200)) {
    const a = byByte.get(p.offset - 200);
    if (!a || p.nrpn !== a.nrpn + 200 || p.key !== `${a.key}B`) fail(`Tetra layer B ${p.key}: not layer A's ${a?.key} at +200`);
  }
  // combo parts: byte 256 p + b, NRPN 512 + 256 p + n (0x9D011C78)
  for (const p of tetra.default.objects.find((o) => o.key === 'combo').params) {
    const part = Math.floor(p.offset / 256), a = byByte.get(p.offset % 256);
    if (!a || (p.nrpn != null && p.nrpn !== 512 + 256 * part + a.nrpn)) fail(`Tetra combo ${p.key}: not part ${part + 1}'s ${a?.key}`);
  }

  // 2. Tetra globals: index, NRPN, maximum (0x19560, 0x195E8)
  const gIndex = (n) => os.readUInt16LE(0x19560 + 2 * (n - 384));
  const gMax = (i) => os.readUInt16LE(0x195e8 + 2 * i);
  for (const p of tetra.GLOBALS) {
    if (p.nrpn != null && gIndex(p.nrpn) !== p.offset) fail(`Tetra global ${p.key}: NRPN ${p.nrpn} is index ${gIndex(p.nrpn)} in the OS, not ${p.offset}`);
    if (maxOf(p) !== gMax(p.offset)) fail(`Tetra global ${p.key}: OS maximum ${gMax(p.offset)}, editor ${maxOf(p)}`);
  }
  const noNrpn = tetra.GLOBALS.filter((p) => p.nrpn == null).map((p) => p.offset);
  for (const i of noNrpn) for (let n = 384; n < 412; n++) if (gIndex(n) === i) fail(`Tetra global ${i}: the OS takes NRPN ${n}`);
  res.tetraGlobals = { count: tetra.GLOBALS.length, nrpns: Object.fromEntries(tetra.GLOBALS.map((p) => [p.key, p.nrpn])) };

  // 3. Mopho: each Mopho byte through the Tetra's import table (0x197A4) lands on the Tetra parameter of the same NRPN
  const m2t = (b) => os.readUInt16LE(0x197a4 + 2 * b);
  const mByByte = new Map(mopho.PARAMS.map((p) => [p.offset, p]));
  let mChecked = 0;
  for (let b = 0; b < 184; b++) {
    const p = mByByte.get(b), t = m2t(b);
    if (t === 0xffff) { if (p) fail(`Mopho byte ${b} ${p.key}: the Tetra imports nothing from it`); continue; }
    const tp = byByte.get(t);
    if (!p || !tp) { fail(`Mopho byte ${b}: Tetra byte ${t} (${tp?.key}), editor ${p?.key}`); continue; }
    if (p.nrpn !== tp.nrpn && !(p.key === 'extIn' && tp.key === 'fbVol')) fail(`Mopho byte ${b} ${p.key} (NRPN ${p.nrpn}) -> Tetra byte ${t} ${tp.key} (NRPN ${tp.nrpn})`);
    mChecked++;
  }
  res.mopho = { params: mopho.PARAMS.length, checkedBytes: mChecked, note: 'byte 19 (Audio In Level, NRPN 116) imports as the Tetra\'s Feedback Volume (NRPN 116)' };

  // 4. Prophet '08: each P08 byte b is read as NRPN b (0x9D00DE90): the Tetra parameter there has the P08 editor's key
  const pByByte = new Map(p08.PARAMS.map((p) => [p.offset, p]));
  let pChecked = 0;
  for (let b = 0; b < 384; b++) {
    if (b >= 184 && b < 200) continue;
    const p = pByByte.get(b);
    const n = b < 200 ? b : b - 200;
    const t = n2b(n);
    if (t === 0xffff) { if (p) fail(`P08 byte ${b} ${p.key}: the Tetra imports nothing from it`); continue; }
    const tp = tetra.PARAMS.find((q) => q.offset === (b < 200 ? t : t + 200));
    if (!p) { if (tp && ![105, 106, 107, 108, 110, 111, 112, 113, 114, 115, 116, 117].includes(n)) fail(`P08 byte ${b}: the Tetra reads ${tp.key}, the editor nothing`); continue; }
    if (!tp || tp.key !== p.key) fail(`P08 byte ${b} ${p.key}: the Tetra reads it as ${tp?.key}`);
    pChecked++;
  }
  res.prophet08 = { params: p08.PARAMS.length, checkedBytes: pChecked };

  res.fails = fails;
  return { ok: !fails.length, res };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const file = process.argv[2] || DEFAULT_OS;
  const { ok, res } = await checkDsiTables(fs.readFileSync(file));
  const out = path.join(ROOT, 're/sequential/tetra/check.json');
  fs.writeFileSync(out, JSON.stringify(res, null, 1));
  console.log(JSON.stringify({ ...res, tetraGlobals: undefined }, null, 1).slice(0, 3000));
  console.log(ok ? 'all checks pass' : `${res.fails.length} failures`, '->', out);
  process.exitCode = ok ? 0 : 1;
}
