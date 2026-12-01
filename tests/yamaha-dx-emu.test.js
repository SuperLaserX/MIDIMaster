// The DX family editors against each model's own operating system run in the HD6303 (DX5: 6809) emulator
// (tools/yamaha/check_editor.mjs): the check that stands in for a hardware check. Each model is skipped
// when its firmware (re/dx/fw, not in git) is absent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { check } from '../tools/yamaha/check_editor.mjs';

const MODELS = [
  ['dx7', 'v1.8', 're/dx/fw/dx7/DX7-V1-8.OBJ', 17],
  ['tx7', 'v1.4', 're/dx/fw/tx7/Yamaha TX7 (v1.4).bin', 25],
  ['dx9', 'YA3128', 're/dx/fw/dx9/dx9.bin', 13],
  ['dx5', 'v6 (6809)', 're/dx/fw/dx5/Yamaha DX5 IC12 V6 27256.bin', 33],
  ['tf1', 'iN0104-2 (TX816 module)', 're/dx/fw/tf1/Yamaha_TF1_iN0104-2.bin', 25],
  ['dx7ii', 'v1.9 (HD6303Y, two ROM halves)', 're/dx/fw/dx7ii/lower.bin', 40],
  ['dx7s', 'v1.3 (HD6303Y, two RAM banks)', 're/dx/fw/dx7s/DX7S-V1-3-27C256.bin', 39],
  ['tx802', 'v1.5 (HD6303Y, data ROM XB536)', 're/dx/fw/tx802/XB536.bin', 48],
  ['tx81z', 'v1.6 (HD6303X, two ROM halves)', 're/dx/fw/tx81z/lower.bin', 47],
  ['dx11', '(HD6303Y, two ROM halves)', 're/dx/fw/dx11/lower.bin', 65],
  ['dx21', 'v1.5 (HD6303X)', 're/dx/fw/dx21/DX21romv15.BIN', 23],
  ['dx100', 'v1.1 (HD6303X)', 're/dx/fw/dx100/DX100 v1.1.bin', 30],
];

for (const [model, version, rom, steps] of MODELS) {
  test(`${model.toUpperCase()}: the editor against its own ${version} OS run in an emulator (skipped without the firmware)`, async (t) => {
    if (!existsSync(rom)) { t.skip(`${rom} not present`); return; }
    const report = await check(model);
    assert.ok(report.length >= steps, `every step ran (${report.length})`);
    assert.deepEqual(report.filter((l) => l.startsWith('FAIL')), []);
  });
}
