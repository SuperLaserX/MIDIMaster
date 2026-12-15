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

const OBJECTS_TOOL = fileURLToPath(new URL('../tools/k2000/live_objects_check.mjs', import.meta.url));

test('K2000 object editors live check tool: a dry run on the software K2000 passes every check and leaves it as it was', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'k2objs-'));
  try {
    const r = spawnSync(process.execPath, [OBJECTS_TOOL, 'all', path.join(dir, 'out'), '--mock'], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    // the demo K2000 holds a RAM velocity map and Quick Access bank at 200: the test objects go to the next free IDs
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'out', 'backup', 'ids.json'), 'utf8')), { 103: 200, 104: 201, 105: 200, 111: 201 });
    assert.match(r.stdout, /OK {3}Quick Access Bank 201: WRITE acknowledged/);
    assert.match(r.stdout, /OK {3}READ after LOAD: the change, nothing else/);
    assert.match(r.stdout, /OK {3}Master table equal to the backup, byte for byte/);
    assert.match(r.stdout, /all: all checks passed/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
