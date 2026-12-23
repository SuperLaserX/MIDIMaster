// Yamaha TG33 (js/devices/defs/yamaha-tg33.js): the bulk codec against the dumps of the user's unit, and every
// parameter change of the editor run through the TG33 OS 1.05's own SysEx parser (tools/yamaha/tg33_machine.mjs):
// exactly the parameter's bits change, at its byte. The OS image and the backups live in re/ (not in git): those
// checks are skipped where they are absent.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

import def, { VOICE, MULTI, SYSTEM, paramChange, initVoice, initMulti } from '../js/devices/defs/yamaha-tg33.js';
import * as B from '../js/devices/defs/yamaha-tg33-bulk.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const ROOT = new URL('../', import.meta.url);
const file = (p) => new URL(p, ROOT);
const HAVE_FW = existsSync(file('re/tg33/fw/ic2.bin')) && existsSync(file('re/tg33/fw/ic3.bin'));
const HAVE_BACKUP = existsSync(file('re/tg33/backup/tg33_VC_2026-12-07.syx'));
const syx = (name) => Array.from(readFileSync(file(`re/tg33/backup/tg33_${name}_2026-12-07.syx`)));
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

test('TG33 bulks: every dump of the unit decodes to the RAM sizes and packs back byte for byte', { skip: !HAVE_BACKUP && 'no backups in re/tg33' }, () => {
  const ve = syx('VE');
  const voice = B.decode(ve).voice;
  assert.equal(voice.length, 444);
  assert.ok(same(B.bulk('VE', B.pack(voice, B.VOICE_TWO)), ve), 'VE');
  const vc = syx('VC');
  const voices = B.decode(vc).voices;
  assert.equal(voices.length, 64);
  assert.ok(same(B.bankMessage(voices), vc), 'VC: 16 blocks of 4 voices');
  const mu = syx('MU');
  const multis = B.decode(mu).multis;
  assert.equal(multis.length, 16);
  assert.ok(same(B.bulk('MU', multis.flatMap((m) => B.pack(m, B.MULTI_TWO))), mu), 'MU');
  const sy = syx('SY');
  assert.ok(same(B.bulk('SY', B.pack(B.decode(sy).system, B.SYSTEM_TWO)), sy), 'SY');
  assert.equal(def.objects[0].name(voices[0]), 'SP*Pro33');
  // the Branch Library lists the 64 voices of a bank dump by name
  const items = def.libraryItems([vc]);
  assert.equal(items.length, 64);
  assert.deepEqual(items.slice(0, 2).map((it) => [it.label, it.name, it.object]), [['Voice I11', 'SP*Pro33', 'voice'], ['Voice I12', 'SP*Echo ', 'voice']]);
});

test('TG33 init voice and multi are the OS\'s own (INIT VOICE / INIT MULTI)', () => {
  assert.equal(def.objects[0].name(initVoice()), 'Initial ');
  assert.equal(def.objects[1].name(initMulti()), 'Initial ');
  assert.equal(initVoice().length, 444);
});

test('TG33 name box: 8 characters, sent as parameter changes', () => {
  const nf = def.objects[0].nameField;
  const d = initVoice();
  nf.set(d, 'Vector 1');
  assert.equal(nf.get(d), 'Vector 1');
  const msgs = nf.send(d, { deviceId: 0 });
  assert.equal(msgs.length, 8);
  assert.deepEqual(msgs[0].slice(0, 9), [0xf0, 0x43, 0x10, 0x26, 0, 9, 0, 0, 0x0c]);
});

test('TG33 parameter changes: each one sets exactly its bits in the OS (run in the emulator)', { skip: !HAVE_FW && 'no OS image in re/tg33/fw' }, async () => {
  const { machine, feed, VOICE: AT, MULTI: MAT, SYSTEM_AT } = await import('../tools/yamaha/tg33_texts.mjs');
  const check = (params, base, area, size) => {
    const bad = [];
    for (const p of params.filter((x) => x.pc && !x.readOnly)) {
      const values = p.options ? [p.options[0][0], p.options[p.options.length - 1][0]] : [p.min ?? 0, p.max ?? 1];
      for (const v of values) {
        const m = machine();
        const before = Array.from({ length: size }, (_, i) => m.peek(base + i));
        const msg = paramChange(p, v, { deviceId: 0 });
        feed(m, msg.slice(1));
        const after = Array.from({ length: size }, (_, i) => m.peek(base + i));
        const want = Uint8Array.from(before);
        // as the editor does it: the value, then the parameter's after hook (what the TG33 changes with it)
        writeParam(want, p, v);
        p.after?.(want, readParam(want, p), {});
        const diff = after.map((x, i) => (x !== want[i] ? i : -1)).filter((i) => i >= 0);
        if (diff.length) bad.push(`${area} ${p.label} (${p.offset.toString(16)}) = ${v}: bytes ${diff.map((i) => `${i.toString(16)} ${before[i].toString(16)}->${after[i].toString(16)} want ${want[i].toString(16)}`).join(', ')}`);
      }
    }
    return bad;
  };
  // a wave change makes the OS load that wave's defaults into the element: the wave params are checked by their byte only
  const voiceBad = check(VOICE.filter((p) => p.label !== 'Wave'), AT, 'voice', 444);
  const waveBad = [];
  for (const p of VOICE.filter((x) => x.label === 'Wave')) {
    const m = machine();
    feed(m, paramChange(p, 5, {}).slice(1));
    if (m.peek(AT + p.offset) !== 5) waveBad.push(p.offset.toString(16));
  }
  assert.deepEqual(voiceBad, []);
  assert.deepEqual(waveBad, []);
  assert.deepEqual(check(MULTI, MAT, 'multi', 176), []);
  assert.deepEqual(check(SYSTEM, SYSTEM_AT, 'system', 6), []);
});

test('TG33 LFO delay rate: all 100 values read as the TG33\'s own LFO page draws them', { skip: (!HAVE_FW || !existsSync(file('re/tg33/work_ram_ve.bin')) || !HAVE_BACKUP) && 'no OS image or voice in re/tg33' }, async () => {
  const { draw, PAGES, voiceRam } = await import('../tools/yamaha/tg33_texts.mjs');
  const page = PAGES.find((p) => p.group === 'element' && p.el === 0 && p.st === 8);
  const rate = VOICE.find((p) => p.label === 'Rate' && p.offset === 0x1f);
  assert.deepEqual(rate.options.map(([, t]) => Number(t)), Array.from({ length: 100 }, (_, i) => i));
  const wrong = rate.options.flatMap(([v, t]) => {
    const ram = Uint8Array.from(voiceRam());
    writeParam(ram, rate, v);
    const shown = /Rate=\s*(\d+)/.exec(draw(page, { ram }).screen.join(' '))?.[1];
    return shown === t ? [] : [`${v}: ${t}, the TG33 ${shown}`];
  });
  assert.deepEqual(wrong, []);
});

test('TG33 voice params: every byte of the voice is a parameter (no unmapped bits but the reserved / unused ones)', () => {
  const cov = new Uint8Array(444);
  for (const p of VOICE) {
    const mask = p.bits ? ((1 << p.bits) - 1) << (p.shift || 0) : 0xff;
    cov[p.offset] |= mask;
  }
  cov.fill(0xff, 0x0c, 0x14); // the name (the name box)
  const unmapped = [];
  for (let i = 0; i < 444; i++) if (cov[i] === 0) unmapped.push(i.toString(16));
  assert.deepEqual(unmapped, [], 'every byte has a parameter');
});

test('TG33 parameter values read back as the option the TG33 shows', { skip: !HAVE_BACKUP && 'no backups' }, () => {
  const voice = B.decode(syx('VE')).voice;
  const show = (label, offset) => { const p = VOICE.find((x) => x.label === label && (offset === undefined || x.offset === offset)); const v = readParam(voice, p); return p.options ? p.options.find(([k]) => k === v)?.[1] : v; };
  assert.equal(show('Configuration'), 'A-B-C-D');
  assert.equal(show('Effect Type'), 'Rev Metal');
  assert.equal(show('Balance'), 90);
  assert.equal(show('Wave', 0x1a), '067 SFX:Stream');
  assert.equal(show('Wave', 0x30), '148 SFX:SFX 6');
  assert.equal(show('Level', 0x23), '99');
  assert.equal(show('Shift', 0x1b), '-12');
});
