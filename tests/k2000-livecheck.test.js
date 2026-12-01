// tools/k2000/live_translate_check.mjs (the K2000 live check of a translated program) run against the
// module's software K2000 (--mock: no MIDI): every phase's checks pass, and a slot in use stops it
// before anything is written.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { patchFromObject } from '../js/devices/patches.js';
import { getDevice } from '../js/devices/registry.js';

const TOOL = fileURLToPath(new URL('../tools/k2000/live_translate_check.mjs', import.meta.url));

/** A JP-8080 Head Library patch file: SAW + SQUARE, a low pass with resonance, both envelopes set. */
async function patchFile(dir) {
  const def = (await import('../js/devices/defs/roland-jp8080.js')).default;
  const obj = def.objects.find((o) => o.key === 'patch');
  const raw = obj.init();
  raw.set([...'Live Check      '].map((c) => c.charCodeAt(0)));
  raw[0x1e] = 5; raw[0x21] = 0; raw[0x22] = 1; raw[0x23] = 37;
  raw[0x29] = 70; raw[0x2a] = 90; raw[0x2e] = 100;
  const patch = patchFromObject(getDevice('roland-jp8080'), def, obj, raw);
  const f = path.join(dir, 'patch.json');
  fs.writeFileSync(f, JSON.stringify(patch));
  return f;
}

const run = (...args) => spawnSync(process.execPath, [TOOL, ...args], { encoding: 'utf8' });

test('K2000 live check tool: a dry run on the software K2000 passes every check', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'k2live-'));
  try {
    const patch = await patchFile(dir);
    const r = run('all', path.join(dir, 'out'), '--mock', '--id', '299', '--patch', patch);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /OK {3}read back equal to the program sent, byte for byte/);
    assert.match(r.stdout, /OK {3}read back: Layer 1 \/ Keymap/);
    assert.match(r.stdout, /OK {3}read back: Layer 1 \/ AMPENV/);
    assert.match(r.stdout, /OK {3}all 2 RAM programs equal to the backup, byte for byte/);
    const exp = JSON.parse(fs.readFileSync(path.join(dir, 'out', 'expected.json'), 'utf8'));
    assert.equal(exp.id, 299);
    assert.equal(exp.name, 'Live Check');
    assert.equal(exp.compared['Layer 1 / Keymap'].KeyMap, '151 Sawtooth');
    assert.equal(exp.compared['Layer 2 / Keymap'].KeyMap, '154 Square Wave');
    assert.ok(fs.existsSync(path.join(dir, 'out', 'restore', 'snapshot.json')));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('K2000 live check tool: a slot in use stops it before the WRITE', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'k2live-'));
  try {
    const patch = await patchFile(dir);
    const r = run('all', path.join(dir, 'out'), '--mock', '--id', '200', '--patch', patch);
    assert.equal(r.status, 1);
    assert.match(r.stdout, /STOP: slot 200 holds "User Prog A"/);
    assert.doesNotMatch(r.stdout, /WRITE program/);
    assert.ok(!fs.existsSync(path.join(dir, 'out', 'store')));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
