// Blast Beats: the editor against the unit's own firmware 7.1 in an emulator (tools/twisted/blastbeats.py), with a card in memory. No
// port is opened. Skipped without the firmware or Unicorn.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import def, { _test as T } from '../js/devices/defs/twisted-electrons-blast-beats.js';
import * as D from '../js/devices/defs/twisted-electrons-blast-beats-data.js';
import * as M from '../js/devices/defs/twisted-electrons-blast-beats-params.js';
import * as S from '../js/devices/defs/twisted-electrons-blast-beats-sim.js';
import { writeParam } from '../js/core/model/memmap.js';

const { upTo, P } = D, path = (x) => fileURLToPath(new URL(x, import.meta.url)), TOOL = path('../tools/twisted/blastbeats.py'), FW = path('../re/other/blastbeats/r2.bin');
const able = existsSync(TOOL) && existsSync(FW) && spawnSync('python', ['-I', '-c', 'import unicorn']).status === 0, opt = { skip: able ? false : 'needs the firmware and Unicorn', timeout: 110000 };
const hex = (b) => Buffer.from(b).toString('hex'), un = (h) => Uint8Array.from(Buffer.from(h, 'hex')), same = (a, b, m) => assert.deepEqual([...a], [...b], m);
const KIT = 0x20004da9, STEPS = 0x20003db0, NOTES = 0x20002db0;
async function unit(steps) {
  const dir = mkdtempSync(join(tmpdir(), 'bb-')); try {
    writeFileSync(join(dir, 's.json'), JSON.stringify(steps)); const code = await new Promise((r) => { spawn('python', ['-I', TOOL, FW, join(dir, 's.json'), join(dir, 'a.json')], { stdio: 'inherit' }).on('close', r); }); assert.equal(code, 0); return JSON.parse(readFileSync(join(dir, 'a.json'), 'utf8'));
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
const usb = (...m) => ({ usb: m.map(hex) }), ctx = { channel: 9, data: {}, loaded: new Set() }, turned = (o, key, v, d = o.init()) => { const p = o.params.find((x) => x.key === key); writeParam(d, p, v); return { p, d, out: o.sendParam(p, v, d, ctx) }; };

test('USB: a MIDI device and nothing else; it answers there only; the settings after a factory reset', opt, async () => {
  const [ids, a, b, c] = await unit([{ ids: true }, usb(D.ASK_PATTERN), { din: hex(D.ASK_PATTERN) }, usb(D.ASK_SETTINGS)]), dev = un(ids[0]); same([dev[8] | dev[9] << 8, dev[10] | dev[11] << 8], [0x0483, 0x5760]);
  const classes = []; for (const x of ids.filter(Boolean).map(un).filter((x) => x[1] === 2)) for (let i = 0; i < x.length; i += x[i]) if (x[i + 1] === 4) classes.push(`${x[i + 5]}.${x[i + 6]}`); assert.deepEqual([...new Set(classes)].sort(), ['1.1', '1.3']); // audio control and MIDI: no serial port, no drive
  for (const x of [a, b]) { assert.equal(D.parse(un(x.usb[0])).kind, 'pattern'); assert.equal(x.din, ''); } assert.equal(c.usb[0], hex(S.settingsMessage(D.initSetup())));
});
test('steps, notes and patterns: the unit and the pretend one say the same', opt, async () => {
  const sim = S.simulate(); sim.state.patterns.forEach((_, i) => { sim.state.patterns[i] = D.initPattern(i); }); const want = S.demoPattern(1);
  const talk = [[D.ASK_PATTERN], ...upTo(6).map((t) => [D.drumStep(t, 9 * t + 1, 1)]), [D.drumStep(0, 1, 0)], [D.drumStep(6, 5, 1)], [D.synthStep(0, 1, 1, 24)], [D.synthStep(3, 63, 1, 0)], [D.synthStep(2, 5, 1, 63)], [D.synthStep(2, 5, 0, 7)], [[0xcf, 3]], [[0xcf, 0]]], got = await unit([...talk.map((m) => usb(...m)), usb(...D.changes(D.initPattern(), want)), usb(D.ASK_PATTERN), { mem: [STEPS, 128] }]);
  const blank = T.patternOf(D.parse(un(got[0].usb[0]))); assert.equal(D.changes(blank, D.initPattern()).length, 0);
  talk.forEach((ms, k) => { const mine = ms.flatMap((m) => sim.handle(Uint8Array.from(m))).map((b) => T.patternOf(D.parse(b))), its = got[k].usb.map((x) => T.patternOf(D.parse(un(x)))); assert.equal(its.length, mine.length, `message ${k}`); mine.forEach((x, i) => { assert.equal(x[P.place], its[i][P.place]); for (const s of upTo(64)) for (const t of upTo(10)) assert.equal(D.hit(x, t, s), D.hit(its[i], t, s), `message ${k}`); }); });
  const last = T.patternOf(D.parse(un(got.at(-2).usb.at(-1)))); assert.deepEqual(D.changes(last, want).filter((m) => m[7] === 1), []);
});
test('every control of the Drums and Synths pages lands in its own byte of the kit', opt, async () => {
  const [, drums, synth] = def.objects, list = [...M.drumParams.filter((p) => D.DRUM_CC.has(p.offset) && p.offset < 36).map((p) => ({ o: drums, p })), ...upTo(4).flatMap((s) => M.synthParams.map((p) => ({ o: synth, p, s })))];
  const said = list.map(({ o, p, s }) => { const d = new Uint8Array(o.size); if (s !== undefined) d[D.PART] = s; const v = p.options ? p.options.at(-1)[0] : p.max; return { ...turned(o, p.key, v, d), s }; }), got = await unit(said.flatMap(({ out }) => [{ poke: [KIT, '00'.repeat(152)] }, usb(out), { mem: [KIT, 152] }]));
  said.forEach(({ p, d, s }, k) => { const m = un(got[3 * k + 2]), at = s === undefined ? D.kitPlace(p.offset) : D.SYNTH_AT + 28 * s + p.offset; if (s === undefined && p.offset === 0x13) m[0x97] = 0; assert.equal(m[at], d[p.offset], p.key); m[at] = 0; assert.ok(m.every((v) => !v), p.key); });
  const p = drums.slots.recall(0, 4, ctx), [, kit] = await unit([usb(p), { mem: [0x20006596, 1] }]); assert.equal(kit, '04');
});
test('all settings at once and one by one; kept without power; a note off is an order until then', opt, async () => {
  const setup = def.objects.find((o) => o.key === 'setup'), all = D.initSetup(); for (const p of M.setupParams) if (!p.readOnly) writeParam(all, p, p.options.at(-1)[0] === 127 ? 100 - p.offset : Math.max(0, p.options.at(-1)[0] - (p.options.length > 2 ? p.offset % 9 : 0)));
  const ones = M.setupParams.filter((p) => !p.readOnly).map((p) => { const d = D.initSetup(); writeParam(d, p, p.options[0][0]); return setup.sendParam(p, 0, d, ctx); });
  const got = await unit([usb(...setup.sendAll.build(all)), usb(D.ASK_SETTINGS), { loop: 1300 }, usb([0x80, 9, 2]), usb(D.ASK_SETTINGS), { loop: 1300 }, { reboot: true }, usb([0x80, 9, 3]), usb(D.ASK_SETTINGS), usb(...ones), usb(D.ASK_SETTINGS)]), read = (k) => setup.fromSyx([un(got[k].usb[0])]);
  same(read(1), all); assert.equal(read(4)[0], 2); all[0] = 2; same(read(8), all); same(read(10), M.setupParams.filter((p) => !p.readOnly).reduce((d, p) => { writeParam(d, p, p.options[0][0]); return d; }, D.initSetup()));
});
const cardOf = (files) => ({ files: Object.fromEntries([...files].map(([k, v]) => [`/${k}`, hex(v)])) });
test('a card of the editor: the unit loads it, plays it and saves the same bytes', opt, async () => {
  const files = S.demoFiles(), at = 'SONGS/BANK1/SONG1/', d = S.demoPattern(2); [7, 3, 9, 4, 5, 6, 8, 6, 3].forEach((v, l) => { d[P.lanes + 64 * l + 4] = v; }); d[P.keys + 40] = 5; D.setOctave(d, 7, -1); const e = S.demoPattern(1); e[P.vibratoWave] = 4; e[P.tremoloWave] = 7; const w = D.writePattern(d, 0, D.writePattern(e, 1, files.get(`${at}AUTO.BB`)).auto); ['PATD1', 'PATS1', 'NUDG1'].forEach((n, i) => files.set(`${at}${n}.BB`, [w.patd, w.pats, w.nudg][i])); files.set(`${at}AUTO.BB`, w.auto);
  const names = [...files.keys()].filter((k) => k.startsWith(at)).map((k) => `/${k}`), got = await unit([cardOf(files), usb(D.ASK_PATTERN), { mem: [KIT + 0x98 * 2, 152] }, { mem: [0x200000e8, 2] }, { mem: [0x200065b5, 6] }, { poke: [0x20009fe4, '01'] }, { call: [0x31b78] }, { card: names }, { poke: [0x200065b6, '00'] }, { mem: [0x2000758d, 1] }, { mem: [0x2000759d, 1] }, usb([0xfa]), usb(...new Array(40).fill([0xf8])), { mem: [0x20001cad, 2] }, { mem: [0x20001c68, 1] }, { mem: [0x20001c8c, 1] }, { mem: [0x20006596, 1] }]);
  const m = D.parse(un(got[1].usb[0])); assert.equal(D.changes(T.patternOf(m), d).length, 0); assert.deepEqual(m.octaves, [0, -1, 0, 0]); same(un(got[2]), [...files.get('KITS/BANK1/DRUM3.BB').subarray(0, 36), ...files.get('KITS/BANK1/SYNT3.BB'), ...files.get('KITS/BANK1/DRUM3.BB').subarray(36)]); const tempo = un(got[3]); assert.equal(tempo[0], 118); same(un(got[4]), [0, 3, 0, 1, 0, 2]);
  for (const [k, v] of Object.entries(got[7])) { if (/AUTO/.test(k)) for (const n of upTo(4)) { const f = Object.fromEntries(['patd', 'pats', 'nudg'].map((x, i) => [x, un(got[7][`/${at}${D.PATTERN_FILES(n)[i]}`])])); assert.ok(T.samePattern(D.readPattern({ ...f, auto: un(v) }, n), [d, e][n] ?? S.demoPattern(n), n), `pattern ${n + 1}`); } else if (!/PATD/.test(k)) assert.equal(v, hex(files.get(k.slice(1))), k); }
assert.deepEqual([9, 10, 13, 14, 15, 16].map((k) => got[k]), ['04', '07', '0502', '06', '02', '04']); // waveforms (vibrato, tremolo), rates and kit at step 5: one less than in the file
  assert.ok(got[12].usb.includes('b91848'), 'the recorded fader goes out as its control');
});
