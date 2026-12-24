// The MR-Rack, MR-61/76 and ZR-76 editors' own messages through the units' own software in an emulator (tools/ensoniq/mr/): needs the
// firmware images under re/ (git-ignored); skipped without them. The full run: node tools/ensoniq/mr/check_editor.mjs rack
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const path = (x) => fileURLToPath(new URL(`../${x}`, import.meta.url));
const image = (n) => path(`re/ensoniq/mr/fw/${n}.bin`), tool = (n) => path(`tools/ensoniq/mr/${n}.mjs`);
const have = ['rack153', 'mr211', 'zr303', 'romc', 'rom2sub'].every((n) => existsSync(image(n))) && existsSync(tool('check_editor'));
const skip = !have && 'no firmware here';

for (const [name, file, args] of [
  ['MR-Rack 1.53: messages, stored sounds and kits', 'check_messages', ['rack']],
  ['MR-61/76 2.11: messages, stored sounds and kits', 'check_messages', ['mr']],
  ['ZR-76 3.03: messages, stored sounds and kits', 'check_messages', ['zr']],
  ['MR-Rack 1.53: the display shows what the editor says', 'check_editor', ['rack', 'system', 'kit', 'dest']],
]) test(name, { skip }, () => {
  const { stdout, stderr } = spawnSync(process.execPath, [tool(file), ...args], { encoding: 'utf8' });
  const m = /(\d+) checks, (\d+) differences/.exec(stdout);
  assert.ok(m, stderr);
  assert.ok(+m[1] >= 14 && +m[2] === 0, stdout);
});

test('the system settings lie where each unit\'s own table says', { skip }, async () => {
  for (const [bin, id, at] of [['rack153', 'mrrack', 0x1a13c], ['mr211', 'mr61', 0x711cc], ['zr303', 'zr76', 0x707c4]]) {
    const b = readFileSync(image(bin)), u = (a) => b.readUInt32BE(a), text = (a) => b.toString('latin1', a, b.indexOf(0, a)), flat = (s) => s.replace(/ /g, '');
    const names = u(at + 4), n = u(names), ptr = u(at + 8), offs = Array.from({ length: n }, (_, i) => u(ptr + 4 * (i + 1))), base = Math.min(...offs);
    const params = (await import(`../js/devices/defs/ensoniq-${id}.js`)).default.objects.at(-1).params;
    const unit = Object.fromEntries(offs.map((o, i) => [flat(text(u(names + 4 + 4 * i))), o - base + 8]));
    assert.deepEqual(params.map((p) => flat(p.label)).sort(), Object.keys(unit).sort(), id);
    for (const p of params) if (p.offset != null) assert.equal(p.offset, unit[flat(p.label)], `${id} ${p.label}`);
  }
});
