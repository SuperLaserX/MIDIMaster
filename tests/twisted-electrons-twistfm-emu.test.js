// TWISTfm: the editor's messages, presets and texts against the unit's own firmware 3.3, run by tools/twisted/twistfm.py.
// Skips without the emulator and the firmware (both stay on this computer).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import def, { soundMessages, soundsIn } from '../js/devices/defs/twisted-electrons-twistfm.js';
import * as M from '../js/devices/defs/twisted-electrons-twistfm-data.js';
import * as P from '../js/devices/defs/twisted-electrons-twistfm-params.js';
import { formatParam, writeParam } from '../js/core/model/memmap.js';
import { rng } from '../js/devices/generic/generator.js';

const ROOT = decodeURIComponent(new URL('../', import.meta.url).pathname).replace(/^\/(\w:)/, '$1');
const TOOL = `${ROOT}tools/twisted/twistfm.py`, IMAGE = `${ROOT}re/twisted/twistfm/fw/firmware33.tfm`, WORK = `${ROOT}re/twisted/twistfm/test`;
const opt = { skip: !existsSync(TOOL) || !existsSync(IMAGE) };
const [sound, global] = def.objects, { AT, CMD, FILE } = M;
const random = rng(33), R = (n) => Math.floor(random() * n), ctx = { channel: 0, data: {} };
const hex = (m) => Buffer.from(m).toString('hex'), list = (o) => (typeof o[0] === 'number' ? [o] : o);
/** One run of the firmware: `steps` in, one answer each out (messages as bytes). */
function run(name, steps) {
  mkdirSync(WORK, { recursive: true });
  const at = `${WORK}/${name}`; writeFileSync(`${at}.json`, JSON.stringify(steps));
  const r = spawnSync('python', ['-I', TOOL, IMAGE, `${at}.json`, `${at}-out.json`], { encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr.slice(-800));
  return JSON.parse(readFileSync(`${at}-out.json`, 'utf8')).map((a, i) => (steps[i].send ? a.map((h) => Uint8Array.from(Buffer.from(h, 'hex'))) : a));
}
const send = (o) => ({ send: list(o).map(hex) });
const READ = send([M.PRESET_REQUEST, M.cmd(CMD.control, M.CONTROL.gate), M.cmd(CMD.control, M.CONTROL.time), M.cmd(CMD.links, 5), M.cmd(CMD.steps)]);
const asSound = (msgs) => { const s = soundsIn(msgs); assert.equal(s.length, 1); return s[0].data; };
/** Without what the unit works out by itself: the ribbon's second byte and its own copy of the tempo. */
const apart = (unit, want, but = () => false) => Array.from(want, (v, i) => [i, unit[i], v]).filter(([i, a, b]) => a !== b && ![134, 142, 155].includes(i) && !but(i)).map(([i, a, b]) => `${i}: the unit ${a}, sent ${b}`);
/** Without the ribbon modes that move values by themselves (a fader, Morph): the emulated ribbon is pressed at its end. */
const still = (d) => { if (d[103] === 2 || d[103] === 3) d[103] = 0; };
const anySound = () => {
  const d = M.initSound(); for (const p of P.SOUND) if (random() < 0.8) writeParam(d, p, p.min + R(p.max - p.min + 1));
  still(d); M.setName(d, `T${100 + R(900)}`); return M.safe(d);
};

test('a sound sent whole, then every control moved: read back as sent', opt, () => {
  const steps = [], want = [];
  for (let k = 0; k < 4; k++) { const d = anySound(); steps.push(send(soundMessages(d)), READ); want.push(d); }
  const d = Uint8Array.from(want.at(-1));
  for (let round = 0; round < 2; round++) {
    const msgs = []; for (const p of P.SOUND) { writeParam(d, p, p.min + R(p.max - p.min + 1)); still(d); msgs.push(...list(sound.sendParam(p, 0, d, ctx))); }
    M.setName(d, `R${round}ok`); msgs.push(...list(sound.nameField.send(d)));
    steps.push(send(msgs), READ); want.push(Uint8Array.from(d));
  }
  const got = run('sound', steps);
  assert.deepEqual(want.map((w, i) => apart(asSound(got[2 * i + 1]), w)), want.map(() => []));
});

test('values past the limits are held by the unit where it holds them, broken messages change nothing', opt, () => {
  const d = anySound(), good = M.linkMessage(anySound(), 48), step = M.stepMessage(anySound(), 5), spoilt = (m, i, x = 1) => m.map((v, j) => (j === i ? v ^ x : v));
  const bad = [spoilt(good, good.length - 2), spoilt(step, step.length - 2), spoilt(M.setParam(48, 3), 2), spoilt(M.presetMessage(anySound()), 3), M.presetMessage(anySound()).slice(0, 200), M.cmd(0x60, 1, 2, 3)];
  const limits = P.SOUND.filter((p) => p.param < M.PARAMS && ![0, 80, 81, 82, 104, 111, 140].includes(p.param));
  const got = run('limits', [send(soundMessages(d)), send(bad.map((m) => (m.at(-1) === 0xf7 ? m : Uint8Array.from([...m, 0xf7])))), READ, send(limits.map((p) => M.setParam(p.param, 300)))]);
  assert.deepEqual(apart(asSound(got[2]), d), []);
  const now = new Map(got[3].map((m) => M.parse(m)).filter((m) => m?.kind === 'param').map((m) => [m.param, m.value]));
  for (const p of limits) assert.equal(now.get(p.param), p.param === 112 ? 3 : M.limits(p.param)[1], p.key); // (112: a value more than the menu has)
});

test('the settings: every one written and read back', opt, () => {
  const steps = [], want = [];
  for (let k = 0; k < 3; k++) {
    const d = M.initSettings(); for (const p of P.SETTINGS) d[p.offset] = k === 0 ? p.min : k === 1 ? p.max : p.min + R(p.max - p.min + 1);
    steps.push(send(k === 2 ? P.SETTINGS.map((p) => global.sendParam(p, 0, d, ctx)) : [...global.sendAll.build(d), M.setSetting(2, d[2])]), send(M.cmd(CMD.settings))); want.push(d);
  }
  const got = run('settings', steps); want.forEach((w, i) => assert.deepEqual(Array.from(global.fromSyx(got[2 * i + 1])), Array.from(w)));
});

test('the card: folders and presets made, replaced, copied, renamed, listed and loaded', opt, () => {
  const a = anySound(), b = anySound(), other = anySound(); b[116] = 9; const back = Uint8Array.from(b); back[116] = 5; // the unit loads the arpeggiator modes 6 to 11 as 5
  const file = (op, from, to) => send(M.fileMessage(op, from, to));
  const steps = [
    file(FILE.folder, '', '/ONE'), file(FILE.folder, '', '/TWO'), file(FILE.folder, '', '/ONE'), send(soundMessages(a)), file(FILE.create, '', '/ONE/Bass 1.tfm'), file(FILE.create, '', '/ONE/Bass 1.tfm'), // 0 to 5
    send(soundMessages(b)), file(FILE.replace, '', '/ONE/Bass 1.tfm'), file(FILE.replace, '', '/ONE/None.tfm'), file(FILE.create, '', '/TWO/Second.tfm'), // 6 to 9
    send(soundMessages(other)), file(FILE.load, '', '/ONE/Bass 1.tfm'), READ, // 10 to 12
    file(FILE.copy, '/ONE/Bass 1.tfm', '/TWO/Copy.tfm'), file(FILE.rename, '/TWO/Second.tfm', '/ONE/Moved.tfm'), send(M.cmd(CMD.folders)), send(M.cmd(CMD.files, 0, 0)), send(M.cmd(CMD.files, 1, 0)), { files: true }, // 13 to 18
    send(soundMessages(other)), send(M.cmd(CMD.load, 1, 0, 0, 0)), READ, file(FILE.load, '', '/TWO/Gone.tfm'), READ, // 19 to 23
  ];
  const got = run('card', steps), status = (i) => got[i].map((m) => M.parse(m)).find((m) => m?.kind === 'file')?.status, why = (i) => got[i].map((m) => def.refusal(m)).find(Boolean) ?? null;
  assert.deepEqual([0, 1, 2, 4, 5, 7, 8, 9, 11, 13, 14, 22].map(status), [0, 0, 4, 0, 4, 0, 2, 0, 0, 0, 0, 2]);
  assert.match(why(5), /there already/); assert.match(why(8), /not on the card/); assert.equal(why(2), null); assert.equal(why(7), null);
  const names = (i) => got[i].map((m) => M.parse(m)).flatMap((m) => m?.list?.map((x) => x.name) ?? []);
  assert.deepEqual(names(15), ['ONE', 'TWO']); assert.deepEqual(names(16).sort(), ['Bass 1.tfm', 'Moved.tfm']); assert.deepEqual(names(17), ['Copy.tfm']);
  assert.ok(['/ONE/Bass 1.tfm', '/ONE/Moved.tfm', '/TWO/Copy.tfm'].every((f) => got[18].includes(f)) && !got[18].includes('/TWO/Second.tfm') && got[18].includes('/ONE/Bass 1.tfm.bak'));
  for (const i of [12, 21, 23]) assert.deepEqual(apart(asSound(got[i]), back, (at) => at >= AT.name && at < AT.gate), [], `read ${i}`); // a loaded file's name comes two characters late
});

test('the display shows the editor\'s texts', opt, () => {
  const menu = readFileSync(new URL('../re/twisted/twistfm/menu2.txt', import.meta.url), 'utf8').split(/\r?\n/).map((l) => /^(\d+) (\d+) \['(.*?)'\] \['([ps])(\d+)'\] \d+ (.*)$/.exec(l)).filter(Boolean);
  const squash = (t) => t.replace(/[^A-Za-z0-9+]/g, '').toUpperCase(); let n = 0;
  for (const [, , , , kind, id, values] of menu) {
    const p = kind === 'p' ? P.SOUND.find((x) => x.param === Number(id) && x.options) : P.SETTINGS.find((x) => x.setting === Number(id) && x.options);
    if (!p || p.offset !== Number(id) || p.get) continue;
    for (const [, v, t] of values.matchAll(/(\d+)=\s*(.*?)(?=\s\d+=|$)/g)) {
      const mine = formatParam(p, Number(v)), a = squash(t); if (!a) continue; n++;
      const own = /\((.+)\)/.exec(mine)?.[1], ok = squash(own ?? '').includes(a) || squash(mine).startsWith(a) || squash(mine).includes(a.replace(/^CH0?/, '')) || a.startsWith(squash(own ?? mine));
      assert.ok(ok, `${p.key} ${v}: the unit "${t}", the editor "${mine}"`);
    }
  }
  assert.ok(n > 150, String(n));
});
