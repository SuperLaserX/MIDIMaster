// Wrong headers at the MIDI input of the effects units: the unit's own OS in an emulator must ignore every wrong copy of a message (maker, ID length, product,
// device number, checksum), take the right one, and still pass its own check (tools/effects_headers.mjs). Skipped without the images in re/ (not in git).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const file = new URL('../tools/effects_headers.mjs', import.meta.url), tool = fs.existsSync(file) ? await import(file) : null;
/** One unit of each OS family by default; ALL_HEADERS=1 runs every version. */
const FEW = ['tsr12 1.52', 'studio400', 'rp20', 'studiovocalist', 'vhm5', 'ips33', 'vocalist-ws 2.02', 'ceq28', 'mp2', '100mpl', 'pod23', 'voicelive', 'voiceprism', 'lxp1', 'lxp5', 'lxp15', 'mpx1', 'mpx500', 'mpx500v104', 'mpx100', 'pcm70', '480l', 'pcm80', 'pcm81', 'lex300', 'lex300l', 'mach2', 'zoom9150', 'dsp1224p', 'dsp2024p', 'vamp2', 'bassvamp', 'zoom9010', 'zoom9050', 'dsp256', 'dsp128p', 'meq7', 'h3000', 'ksp8'];
for (const key of tool ? (process.env.ALL_HEADERS ? Object.keys(tool.UNITS) : FEW) : ['the effects units']) test(`${key}: a wrong header is ignored, the right one is taken`, { skip: !tool || !(await tool.present(key)) }, async () => {
  const lines = await tool.headers(key); assert.deepEqual(lines.filter((t) => /^FAIL/.test(t)), []); assert.ok(lines.filter((t) => /^ok/.test(t)).length >= 2, lines.join('\n'));
});
