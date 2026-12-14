// "Hardware verified" (queue row 63): the list in js/devices/levels.js (HARDWARE_VERIFIED, read by
// js/devices/verified.js) names registry editors with a well-formed check each; the tag's tooltip; a device-test
// report (Run tests) as a hardware confirmation: device, firmware, editor version, date and result, and the entry the
// author pastes. The pages' badges are in hardware-verified-pages.test.js.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import * as levels from '../js/devices/levels.js';
import { DEVICES } from '../js/devices/registry.js';
import {
  hardwareChecks, hardwareVerified, hardwareVerifiedIds, verifiedLine, VERIFIED_BY, VERIFIED_TAG,
  reportFirmware, confirmation, confirmationEntry, confirmationText, withConfirmation, entryLine,
} from '../js/devices/verified.js';

const byId = new Map(DEVICES.map((d) => [d.id, d]));

test('HARDWARE_VERIFIED: registry editors, each check well formed; emulator-only editors are not on it', (t) => {
  const list = levels.HARDWARE_VERIFIED;
  if (!list) {
    t.diagnostic('js/devices/levels.js has no HARDWARE_VERIFIED yet: nothing is verified');
    assert.deepEqual(hardwareVerifiedIds(), []);
    assert.equal(hardwareVerified('roland-system8'), null);
    return;
  }
  assert.ok(Object.keys(list).length > 0);
  for (const id of Object.keys(list)) {
    const d = byId.get(id);
    assert.ok(d, `${id}: not in the registry`);
    assert.ok(d.hasDef || d.hasModule, `${id}: no editor`);
    const checks = hardwareChecks(id);
    assert.ok(checks.length, `${id}: no check`);
    for (const c of checks) {
      assert.ok(VERIFIED_BY.includes(c.by), `${id}: by '${c.by}'`);
      assert.match(c.date, /^20\d\d-[01]\d-[0-3]\d$/, `${id}: date`);
      assert.ok(typeof c.unit === 'string' && c.unit.trim(), `${id}: unit`);
      assert.ok(typeof c.how === 'string' && c.how.trim().length > 10, `${id}: how`);
      assert.ok(!/emulat/i.test(c.how), `${id}: a check in an emulator is not a hardware check`);
      if (c.by === 'author') {
        assert.ok(!/not on hardware/i.test(levels.FULL[id] || ''), `${id}: levels.js FULL says "not on hardware"`);
        assert.equal(c.who, undefined, `${id}: who is for user reports`);
      } else {
        assert.ok(c.report, `${id}: a user report names its report file`);
      }
    }
    assert.match(verifiedLine(id), /^Checked on .+, 20\d\d-\d\d-\d\d: .+\.$/);
  }
  // the evidence-based list (row 63): the SYSTEM-8 and its PLUG-OUTs among them; the M1 keyboard only through the M1R
  assert.ok(list['roland-system8'] && list['roland-system8-juno106']);
  assert.equal(list['access-virus-ti2-keyboard'], undefined, 'validated on the TI2 Desktop, not on a TI2 Keyboard');
});

test('verifiedLine: who, on what, when and how in one line; several checks', () => {
  const list = {
    a: { by: 'author', date: '2026-11-30', unit: 'SYSTEM-8 (OS 1.32)', how: 'live edits and stores read back.' },
    b: [
      { by: 'user report', date: '2027-01-05', unit: 'DX7 (v1.8)', how: 'device tests passed: 2 objects read', who: 'Sam', report: 'b.json' },
      { by: 'user report', date: '2027-02-01', unit: 'DX7', how: 'device tests passed', report: 'b2.json' },
    ],
    c: { by: 'user report', date: '2027-01-06', unit: 'TX7', how: 'device tests passed', report: 'c.json' },
  };
  assert.equal(verifiedLine('a', list), "Checked on the author's SYSTEM-8 (OS 1.32), 2026-11-30: live edits and stores read back.");
  assert.equal(verifiedLine('b', list), "Checked on Sam's DX7 (v1.8) (device tests), 2027-01-05: device tests passed: 2 objects read. Also confirmed once more.");
  assert.match(verifiedLine('c', list), /^Checked on a user's TX7 \(device tests\)/, 'no name unless the user gave one');
  assert.equal(verifiedLine('x', list), '');
  assert.equal(hardwareVerified('b', list).who, 'Sam');
  assert.deepEqual(hardwareVerifiedIds(list), ['a', 'b', 'c']);
  assert.equal(hardwareVerified('toString', list), null, 'only the list\'s own ids');
  assert.equal(VERIFIED_TAG, 'Hardware verified');
});

// a report as runSelfTests makes it (js/devices/generic/selftest.js)
function report({ demo = false, writes = true, results } = {}) {
  results ??= [
    { key: 'identity', label: 'Identity request', writes: false, status: 'pass', detail: '' },
    { key: 'read:patch', label: 'Read the patch', writes: false, status: 'pass', detail: '' },
    { key: 'read:system', label: 'Read the system', writes: false, status: 'pass', detail: '' },
    { key: 'names:patch', label: 'Names', writes: false, status: 'pass', detail: '' },
    { key: 'readback:patch', label: 'Again', writes: false, status: 'pass', detail: '' },
    { key: 'readback:system', label: 'Again', writes: false, status: 'pass', detail: '' },
    ...(writes ? [{ key: 'edit:patch', label: 'Change one patch setting', writes: true, status: 'pass', detail: '' }] : []),
  ];
  const count = (s) => results.filter((x) => x.status === s).length;
  return {
    format: 'midimaster-device-tests', formatVersion: 1, created: '2027-01-05T10:11:12.000Z',
    app: { name: 'MIDIMaster', version: '1.0.0', userAgent: 'node' },
    device: { id: 'roland-jv2080', title: 'Roland JV-2080', editor: 'Full editor', demo },
    connection: {}, identity: { reply: 'F0 7E 10 06 02 41 6A 00 03 00 00 01 02 03 F7', text: null },
    options: { writes }, stopped: false,
    totals: { tests: results.length, pass: count('pass'), warn: count('warn'), fail: count('fail'), none: count('none'), skip: count('skip'), ms: 1000, bytesIn: 10, bytesOut: 5 },
    results,
  };
}

test('reportFirmware: the version bytes of the identity reply (1- and 3-byte maker IDs), the editor\'s reading', () => {
  assert.deepEqual(reportFirmware(report(), '41'), { version: '00 01 02 03', text: null });
  const virus = { identity: { reply: 'F0 7E 10 06 02 00 20 33 01 00 0D 00 05 01 07 00 F7', text: 'Virus TI2, OS 5.1.7' } };
  assert.deepEqual(reportFirmware(virus, '00 20 33'), { version: '05 01 07 00', text: 'Virus TI2, OS 5.1.7' });
  assert.equal(reportFirmware({ identity: null }), null);
});

test('confirmation: pass, check (warnings, write tests not run) and fail (demo, stopped, failures, nothing read)', () => {
  assert.deepEqual(confirmation({ ...report(), options: { writes: true, writesOffered: true } }), { result: 'pass', reasons: [] });
  assert.deepEqual(confirmation({ ...report({ writes: false }), options: { writes: false, writesOffered: true } }), { result: 'check', reasons: ['the write tests were not run'] });
  assert.equal(confirmation({ ...report({ writes: false }), options: { writes: false, writesOffered: false } }).result, 'pass', 'no write test to offer');
  const warn = report();
  warn.results[4] = { ...warn.results[4], status: 'warn' };
  warn.totals.warn = 1;
  assert.deepEqual(confirmation(warn), { result: 'check', reasons: ['1 to check'] });
  const declined = report();
  declined.results[6] = { ...declined.results[6], status: 'skip', detail: 'not run: the user said no' };
  assert.deepEqual(confirmation(declined), { result: 'check', reasons: ['1 write test not run'] });
  assert.deepEqual(confirmation(report({ demo: true })).reasons, ['a simulated device answered (demo mode)']);
  assert.match(confirmation({ ...report(), stopped: true }).reasons.join(), /stopped/);
  const failed = report();
  failed.results[1] = { ...failed.results[1], status: 'fail' };
  failed.totals.fail = 1;
  assert.equal(confirmation(failed).result, 'fail');
  const silent = report({ results: [{ key: 'identity', status: 'none' }, { key: 'read:patch', status: 'none' }] });
  assert.deepEqual(confirmation(silent).reasons, ['nothing was read from the device', '1 without a reply']);
  assert.equal(confirmation(report({ results: [{ key: 'identity', status: 'none' }, { key: 'read:patch', status: 'pass' }] })).result, 'pass', 'no identity reply is normal');
});

test('withConfirmation / confirmationText: device, firmware, editor version and commit, date, result, the entry to paste', () => {
  const r = withConfirmation(report(), { model: 'JV-2080', sysex: '41', commit: '0123456789ab', writesOffered: true, file: 'roland-jv2080-tests-2027-01-05-10-11-12.json' });
  assert.equal(r.app.commit, '0123456789ab');
  assert.equal(r.device.model, 'JV-2080');
  assert.deepEqual(r.firmware, { version: '00 01 02 03', text: null });
  assert.equal(r.confirmation.result, 'pass');
  assert.deepEqual(r.confirmation.entry, {
    by: 'user report', date: '2027-01-05', unit: 'JV-2080 (identity version 00 01 02 03)',
    how: 'device tests passed: 2 objects read and read back, a bank of names, a live edit read back and put back, identity',
    who: 'a user', report: 'roland-jv2080-tests-2027-01-05-10-11-12.json',
  });
  const text = confirmationText(r);
  const lines = text.split('\n');
  assert.equal(lines[0], 'Hardware confirmation: PASS');
  assert.equal(lines[1], 'Device: Roland JV-2080 (roland-jv2080)');
  assert.equal(lines[2], 'Firmware: identity version 00 01 02 03');
  assert.equal(lines[3], 'Editor: MIDIMaster 1.0.0, commit 0123456789ab (Full editor)');
  assert.equal(lines[4], 'Date: 2027-01-05');
  assert.equal(lines[5], 'Result: 7 passed, 0 to check, 0 failed; write tests run');
  // the entry line is the levels.js syntax: it reads back as the same object
  const parsed = new Function(`return { ${lines[7].trim()} };`)();
  assert.deepEqual(parsed['roland-jv2080'], r.confirmation.entry);
  assert.equal(entryLine("it's", { how: "a\\b's" }), "'it\\'s': { how: 'a\\\\b\\'s' },");
  assert.doesNotThrow(() => JSON.stringify(r));
  // a failed report has no entry
  const demo = withConfirmation(report({ demo: true }), { model: 'JV-2080', sysex: '41' });
  assert.equal(demo.confirmation.entry, undefined);
  assert.equal(confirmationEntry(demo), null);
  assert.match(confirmationText(demo), /^Hardware confirmation: NOT A CONFIRMATION \(a simulated device answered \(demo mode\)\)\nDevice: Roland JV-2080 \(roland-jv2080\), DEMO: simulated/);
  assert.doesNotMatch(confirmationText(demo), /For the author/);
});

test('a real run (simulated Virus TI Desktop): the report carries the confirmation fields; demo is never a confirmation', async () => {
  const { GenericContext } = await import('../js/devices/generic/module.js');
  const { runSelfTests, reportText } = await import('../js/devices/generic/selftest.js');
  const def = (await import('../js/devices/defs/access-virus-ti-desktop.js')).default;
  const host = {
    demo: true, transport: null, useTransport(tr) { this.transport = tr; },
    settings: { on: () => () => {}, value: { midi: { sysexGap: 150, replyTimeout: 1500, bytesPerSecond: 2900 } } },
    device: { value: {}, update(v) { Object.assign(this.value, v); } },
    setBusy() {}, error: (e) => { throw e; }, setStatus() {}, setOnline() {}, connectPorts: async () => {}, shell: { real: {} },
  };
  const entry = byId.get('access-virus-ti-desktop');
  const g = new GenericContext(host, entry, def);
  g.renderStatus = () => {};
  g.loadStandard = async () => {};
  await g.connect();
  const r = withConfirmation(await runSelfTests(g, { app: { version: 'test' } }), { model: entry.model, sysex: entry.sysex, writesOffered: true, file: 'x.json' });
  g.destroy();
  assert.equal(r.device.model, entry.model);
  assert.ok(r.firmware, 'the simulated TI answers the identity request');
  assert.equal(r.confirmation.result, 'fail');
  assert.ok(r.confirmation.reasons.includes('a simulated device answered (demo mode)'));
  const text = `${confirmationText(r)}\n\n${reportText(r)}`;
  for (const k of ['Hardware confirmation:', 'Device: Access Virus TI Desktop', 'Firmware:', 'Editor: MIDIMaster test', 'Date: ', 'Result: ']) assert.ok(text.includes(k), k);
  // the same run as if a unit had answered: a confirmation with its entry
  const real = withConfirmation({ ...r, device: { ...r.device, demo: false }, confirmation: undefined }, { model: entry.model, sysex: entry.sysex, writesOffered: false });
  assert.notEqual(real.confirmation.result, 'fail', real.confirmation.reasons.join('; '));
  assert.equal(real.confirmation.entry.by, 'user report');
  assert.match(real.confirmation.entry.unit, /^Virus TI Desktop/);
});
