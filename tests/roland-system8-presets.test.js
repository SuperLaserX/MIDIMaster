// Roland SYSTEM-8: patches for a PLUG-OUT slot (queue row 103, part 2). A plug-in patch bank is read from the user's
// own file: the banks here are built by the test from the editor's init sounds and its own names. No file or value
// of the maker is in this test.
import test from 'node:test';
import assert from 'node:assert/strict';

import S8, { SHARED, _test as S8T } from '../js/devices/defs/roland-system8.js';
import * as M from '../js/devices/defs/roland-system8-mem.js';
import * as I from '../js/devices/defs/roland-system8-install.js';
import * as P from '../js/devices/defs/roland-system8-presets.js';
import { ENGINES } from '../js/devices/defs/roland-system8-plugouts.js';
import { engineInit } from '../js/devices/defs/roland-system8-engines.js';
import { device, buildContainer, FAST } from './roland-system8-fixtures.js';

const enc = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0));
const engine = (name) => Object.values(ENGINES).find((E) => E.name === name);
const nameN = (i) => `Test patch ${String(i + 1).padStart(2, '0')}`;
/** A bank file as the plug-ins write them, with the editor's init sound in every record (tweak changes one). */
function buildBank({ tag = 'PG-SYS100', whole = false, init, tweak = () => {} }) {
  const L = P.LAYOUTS[whole ? 1 : 0];
  const head = enc(`KoaBankFile0000${whole ? 3 : 2}${tag}`);
  const b = new Uint8Array(head.length + 64 * L.record);
  b.set(head);
  for (let i = 0; i < 64; i++) {
    const o = head.length + i * L.record;
    b.set(enc(nameN(i).padEnd(16)), o);
    const d = Uint8Array.from(init.subarray(0, L.size));
    tweak(d, i);
    b.set(d, o + 16 + L.head);
  }
  return b;
}
const fileOf = (name, bytes) => ({ name, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) });
const SYS100 = { model: 3, version: 0x103, name: 'SYSTEM-100' };
const QUICK = { rate: 1e9, gap: 0 };
const plug = S8.objects.find((o) => o.key === 'plugoutpatch');
const slotWrites = (sent) => sent.map((m) => M.parse(m)).filter((p) => p?.ok && p.cmd === 0x12 && M.locate(p.addr)?.kind === 'slot');
const tempWrites = (sent) => sent.map((m) => M.parse(m)).filter((p) => p?.ok && p.cmd === 0x12 && M.locate(p.addr)?.kind === 'temp');
const nib2 = (d, o) => ((d[o] & 15) << 4) | (d[o + 1] & 15);
const floatAt = (d, o) => { let w = 0; for (let i = 0; i < 8; i++) w = w * 16 + (d[o + i] & 15); const v = new DataView(new ArrayBuffer(4)); v.setUint32(0, w >>> 0); return v.getFloat32(0); };

test('a plug-in patch bank is read: the model tag, 64 names, the patch struct or the whole sound', () => {
  const init = engineInit(engine('SYSTEM-100'));
  const short = P.readPresetBank(buildBank({ init }));
  assert.deepEqual([short.tag, short.model, short.whole, short.records.length], ['PG-SYS100', 3, false, 64]);
  assert.equal(short.records[5].name, 'Test patch 06   ');
  assert.deepEqual(short.records[5].data, init.slice(0, 640));
  const jinit = engineInit(engine('JUNO-106'));
  const whole = P.readPresetBank(buildBank({ tag: 'PG-JU106', whole: true, init: jinit }));
  assert.deepEqual([whole.tag, whole.model, whole.whole, whole.records[63].data.length], ['PG-JU106', 7, true, M.FULL_SIZE]);
  // every PLUG-OUT of the editor has its tag (and the SYSTEM-8 engine, model 5)
  assert.deepEqual([...new Set(Object.values(P.BANK_TAGS))].sort((a, b) => a - b), [...Object.values(ENGINES).map((E) => E.model), 5].sort((a, b) => a - b));
});

test('a file that is no plain patch bank is refused with the reason, and nothing of it is used', () => {
  const init = engineInit(engine('SYSTEM-100'));
  assert.throws(() => P.readPresetBank(enc('F0 41 10 not a bank at all, just some text of a file')), (e) => e instanceof P.NotBank && /not a patch bank of a plugin/.test(e.message));
  const packed = buildBank({ init }); packed[packed.length - 700] = 0x93;
  assert.throws(() => P.readPresetBank(packed), /not plain data \(it can be packed or locked\): it is not read/);
  assert.throws(() => P.readPresetBank(buildBank({ tag: 'PG-OTHER1', init })), /is for "OTHER1", which is no SYSTEM-8 PLUG-OUT/);
  assert.throws(() => P.readPresetBank(buildBank({ init }).slice(0, 30000)), /another layout than the PLUG-OUT plugins use \(30000 bytes\)/);
});

test('a bank with the patch struct only: effects and step sequencer from the init sound, the fine values from the panel values, the name from the record', async () => {
  const E = await P.engineOf(3);
  assert.equal(E.name, 'SYSTEM-100');
  const bank = P.readPresetBank(buildBank({ init: E.init, tweak: (d, i) => { d[58] = 4; d[59] = i & 15; d[4] = 9; d[5] = 3; } }));
  const sounds = P.bankSounds(bank, E.init);
  assert.equal(sounds.length, 64);
  const d = sounds[10];
  assert.equal(d.length, M.FULL_SIZE);
  assert.equal(P.nameOf(d), 'Test patch 11');
  assert.equal(nib2(d, 58), 0x4a);
  const [lfo, cut] = [M.S_PATCH2.compact(0), M.S_PATCH2.compact(5 * 0x800 + 2)];
  assert.ok(Math.abs(floatAt(d, cut) - 0x4a / 255) < 1e-6 && Math.abs(floatAt(d, lfo) - 0x93 / 255) < 1e-6, 'fine cutoff and LFO rate = panel value / 255');
  const rest = [...d.keys()].filter((i) => i >= 640 && !(i >= lfo && i < lfo + 8) && !(i >= cut && i < cut + 8));
  assert.ok(rest.every((i) => d[i] === E.init[i]), 'patch2 and patch3 are the init sound\'s');
  // a whole-sound bank is taken as it is (its own effects and steps)
  const J = await P.engineOf(7);
  const wb = P.readPresetBank(buildBank({ tag: 'PG-JU106', whole: true, init: J.init, tweak: (x) => { x[5000] = 7; } }));
  const ws = P.bankSounds(wb, J.init);
  assert.equal(ws[0][5000], 7);
  assert.equal(P.nameOf(ws[63]), 'Test patch 64');
});

test('values out of the engine\'s range take the init sound\'s value (old banks keep text where the unit keeps values)', async () => {
  const E = await P.engineOf(4);
  assert.equal(E.name, 'PROMARS');
  const p = E.params.find((x) => !x.hidden && x.offset >= 0x100 && x.nibbles === 8 && x.max <= 13);
  assert.ok(p, 'an 8-nibble value with a small range');
  const bank = P.readPresetBank(buildBank({ tag: 'PG-PRMRS', init: E.init, tweak: (d, i) => { if (i < 3) for (let k = 0; k < 8; k++) d[p.offset + k] = k & 1 ? 0x0d : 0x02; } }));
  const sounds = P.bankSounds(bank, E.init);
  assert.equal(await P.fitSounds(sounds, E), 3);
  assert.deepEqual(sounds[0].slice(p.offset, p.offset + 8), E.init.slice(p.offset, p.offset + 8));
  assert.equal(await P.fitSounds(sounds, E), 0, 'nothing left out of range');
});

test('64 basic sounds: the engine\'s init sound, named as that', async () => {
  const E = await P.engineOf(3);
  const s = P.basicSounds(E.init);
  assert.deepEqual([s.length, P.nameOf(s[0]), P.nameOf(s[63])], [64, 'Basic sound 01', 'Basic sound 64']);
  const same = [...s[7].keys()].filter((i) => i < 0x80 || i >= 0x100);
  assert.ok(same.every((i) => s[7][i] === E.init[i]));
  assert.equal((await P.engineOf(5)).name, 'SYSTEM-8');
  assert.equal(await P.engineOf(99), null);
});

test('Import default patches: the question names what is replaced, the old patches are saved first, 64 patches are stored, the result says what power-off does', async () => {
  S8T.setPlaySettle(0, { tries: 5, ms: 1 });
  const { g, sim, sent, entries, api, choices, toasts, said } = device();
  sim.state.slots[2] = { ...SYS100 };
  const E = await P.engineOf(3);
  const old = await plug.slots.fetch(api, 2, 9);
  const bytes = buildBank({ init: E.init, tweak: (d, i) => { d[58] = 5; d[59] = i & 15; } });
  let entriesAtFirstWrite = null;
  const send = g.transport.send;
  g.transport.send = (b) => { if (entriesAtFirstWrite === null && slotWrites([Uint8Array.from(b)]).length) entriesAtFirstWrite = entries.length; send(b); };
  choices.form = { slot: '2' };
  const res = await P.patchesAction(api, { source: 'file', pick: async () => [fileOf('1 Preset.bin', bytes)], ...QUICK });
  assert.equal(res.slot, 2);
  assert.equal(res.sent, 64 * 96);
  // the dialogs
  assert.equal(said.forms[0].title, 'Import default patches');
  assert.deepEqual(said.confirms.map((c) => [c.title, c.ok]), [['Select the patch bank file', 'Select the file'], ['Replace the patches of PLUG-OUT 2', 'Replace']]);
  assert.match(said.confirms[0].text, /^Select a patch bank file of the SYSTEM-100 plugin: "1 Preset\.bin" or another number in its Patch folder\..*Roland\\SYSTEM-100\\Patch\. Each file holds 64 patches\.$/);
  assert.equal(said.confirms[1].text, `The 64 patches of PLUG-OUT 2 (SYSTEM-100) are replaced by the 64 patches of "1 Preset.bin". The editor first saves the patches of the slot in the Branch Library. ${P.LOST_AT_POWER_OFF}`);
  assert.match(P.LOST_AT_POWER_OFF, /^The SYSTEM-8 loses these patches when it is switched off\. To keep a patch, select it on the unit and press WRITE\. To keep all of them, use "Save to SD card\.\.\." with "Everything, for RESTORE"\.$/);
  // the backup: before the first write, the 64 patches as they were, usable as a patch bank of an install
  assert.equal(entriesAtFirstWrite, 1, 'the backup entry exists before anything is written into the slot');
  const b = I.bankSources(entries, I._test.splitter);
  assert.equal(b.length, 1);
  assert.deepEqual([b[0].slot, b[0].backup.model, b[0].entry.name === res.backup], [2, 3, true]);
  assert.deepEqual(b[0].patches[9], old);
  // the slot: every patch written whole (one DT1 per leaf), no bank marker, nothing in another slot
  const w = slotWrites(sent);
  assert.equal(w.length, 64 * 96);
  assert.ok(w.every((p) => M.locate(p.addr).slot === 2));
  assert.equal(sent.filter((m) => m.length > 11 && (m[7] === 0x70) && m[8] === 0x20).length, 0, 'no bank marker');
  const now = await plug.slots.fetch(api, 2, 9);
  assert.equal(P.nameOf(now), 'Test patch 10');
  assert.equal(nib2(now, 58), 0x59);
  assert.equal(P.nameOf(await plug.slots.fetch(api, 2, 63)), 'Test patch 64');
  // the unit plays the first new patch, and the result says plainly what is lost at power-off
  const cur = await SHARED.currentPatch(api);
  assert.deepEqual([cur.number, cur.perform], [2 * 64, 0]);
  assert.equal(toasts.at(-1), `PLUG-OUT 2 now has the 64 patches of "1 Preset.bin". ${P.LOST_AT_POWER_OFF} The old patches are in the Branch Library: "${res.backup}".`);
  S8T.setPlaySettle(400, { tries: 20, ms: 200 });
});

test('Import default patches: a bank of another PLUG-OUT, a file that is no bank, and Cancel write nothing', async () => {
  const { sim, sent, entries, api, choices, said } = device();
  sim.state.slots[2] = { ...SYS100 };
  const J = await P.engineOf(7);
  const other = buildBank({ tag: 'PG-JU106', whole: true, init: J.init });
  await assert.rejects(P.patchesAction(api, { slot: 2, pick: async () => [fileOf('2 Preset.bin', other)], ...QUICK }), /^Error: "2 Preset\.bin" holds JUNO-106 patches\. PLUG-OUT 2 holds SYSTEM-100: select the patch bank file of SYSTEM-100\.$/);
  await assert.rejects(P.patchesAction(api, { slot: 2, pick: async () => [fileOf('x.bin', enc('this is not a bank file, it is some other text here'))], ...QUICK }), /not a patch bank of a plugin/);
  const E = await P.engineOf(3);
  choices.confirm = false;
  assert.equal(await P.patchesAction(api, { slot: 2, pick: async () => [fileOf('1 Preset.bin', buildBank({ init: E.init }))], ...QUICK }), null);
  choices.confirm = true;
  assert.equal(await P.patchesAction(api, { slot: 2, pick: async () => [], ...QUICK }), null, 'no file selected');
  assert.equal(slotWrites(sent).length, 0);
  assert.equal(entries.length, 0);
  assert.equal(said.forms.length, 0, 'the slot was given: no slot question');
  // an empty slot
  sim.state.slots[1] = { model: 0xffff, version: 0, name: '' };
  await assert.rejects(P.patchesAction(api, { slot: 1, source: 'basic', ...QUICK }), /PLUG-OUT 1 is empty\. Install a PLUG-OUT first\./);
});

test('Fill with basic sounds: named as basic sounds, not as default patches; a backup in the Branch Library can be put back', async () => {
  S8T.setPlaySettle(0, { tries: 5, ms: 1 });
  const { sim, entries, api, choices, toasts, said } = device();
  sim.state.slots[2] = { ...SYS100 };
  const old = await plug.slots.fetch(api, 2, 0);
  choices.form = { slot: '2' };
  const res = await P.patchesAction(api, { source: 'basic', ...QUICK });
  assert.equal(said.forms[0].title, 'Fill with basic sounds');
  assert.match(said.forms[0].note, /These are not the default patches of the PLUG-OUT\./);
  assert.match(said.confirms[0].text, /^The 64 patches of PLUG-OUT 2 \(SYSTEM-100\) are replaced by 64 basic sounds\. The editor first saves/);
  assert.deepEqual([P.nameOf(await plug.slots.fetch(api, 2, 0)), P.nameOf(await plug.slots.fetch(api, 2, 63))], ['Basic sound 01', 'Basic sound 64']);
  assert.match(toasts.at(-1), /^PLUG-OUT 2 now has 64 basic sounds\. The SYSTEM-8 loses these patches when it is switched off\./);
  // the backup is offered as a source next time, and brings the old patches back
  assert.equal(entries.length, 1);
  choices.forms = [{ from: '0' }];
  const back = await P.patchesAction(api, { slot: 2, source: 'file', pick: async () => { throw new Error('no file question'); }, ...QUICK });
  assert.equal(said.forms.at(-1).fields[0].options[1].label, res.backup);
  assert.equal(back.what, `the 64 patches of "${res.backup}"`);
  assert.deepEqual(await plug.slots.fetch(api, 2, 0), old);
  S8T.setPlaySettle(400, { tries: 20, ms: 200 });
});

test('an install of another PLUG-OUT: the warning before, a basic sound in the temporary patch after, then the offer of patches', async () => {
  S8T.setPlaySettle(0, { tries: 5, ms: 1 });
  const { sent, entries, api, choices, toasts, said } = device();
  const entry = { name: 'a', notes: '', bytes: buildContainer({ slot: 3, name: 'JX-3P', model: 8, version: 0x101 }) };
  const WARN = 'PLUG-OUT 3 has no new patches for JX-3P. The slot keeps its 64 patches, last used with JUNO-106. These can be silent with JX-3P until the slot gets new patches.';
  // "None now": nothing stored, the warning stays as a message
  choices.forms = [{ slot: '3', bank: '' }, { source: '' }];
  assert.ok(await I.installAction(api, entry, FAST));
  assert.ok(said.confirms[0].text.startsWith(`${WARN} After the install the editor sends a basic sound to the temporary patch and offers patches for JX-3P. PLUG-OUT 3 (now JUNO-106 1.07) is replaced by JX-3P 1.01. Do not switch`), said.confirms[0].text);
  const init = (await P.engineOf(8)).init;
  const tw = tempWrites(sent);
  assert.deepEqual(tw.slice(-96).map((p) => Array.from(p.data)), M.fullMessages(M.tempBases(0), init).map((m) => Array.from(M.parse(m).data)), 'the JX-3P init sound, into the temporary patch of patch mode');
  assert.equal(slotWrites(sent).length, 0, 'nothing stored');
  const cur = await SHARED.currentPatch(api);
  assert.deepEqual([cur.number, cur.perform], [3 * 64, 0], 'the unit is on the slot and plays notes');
  const offer = said.forms.at(-1);
  assert.equal(offer.title, 'PLUG-OUT 3 has no new patches for JX-3P');
  assert.equal(offer.note, `PLUG-OUT 3 now holds JX-3P 1.01. ${P.noPatchesText('JX-3P', 'JUNO-106')} ${P.BASIC_SENT}`);
  assert.equal(P.noPatchesText('JX-3P', null), 'The slot keeps its 64 patches. These can be silent with JX-3P until the slot gets new patches.', 'an empty slot before');
  assert.deepEqual(offer.fields[0].options.map((o) => o.label), ['Import default patches (a file of the plugin)', 'Fill with 64 basic sounds', 'None now']);
  assert.equal(toasts.at(-1), `PLUG-OUT 3 now holds JX-3P 1.01. ${P.noPatchesText('JX-3P', 'JUNO-106')} ${P.BASIC_SENT} To give it patches later, use "Import default patches..." on the PLUG-OUT patches page.`);
  assert.match(P.BASIC_SENT, /^A basic sound is now in the temporary patch\. The stored patches did not change\.$/);
  // the same PLUG-OUT again: no warning, no offer
  const nForms = said.forms.length;
  choices.forms = [{ slot: '3', bank: '' }];
  assert.ok(await I.installAction(api, entry, FAST));
  assert.ok(said.confirms.at(-1).text.startsWith('PLUG-OUT 3 (now JX-3P 1.01) is replaced by JX-3P 1.01; its 64 stored patches stay. Do not switch'));
  assert.equal(said.forms.length, nForms + 1);
  assert.equal(toasts.at(-1), 'PLUG-OUT 3 now holds JX-3P 1.01.');
  // another PLUG-OUT, and "Fill with 64 basic sounds" in the offer: backup, 64 patches, the power-off text
  const juno = { name: 'b', notes: '', bytes: buildContainer({ slot: 3, name: 'JUNO-106', model: 7, version: 0x107 }) };
  choices.forms = [{ slot: '3', bank: '' }, { source: 'basic' }];
  const res = await I.installAction(api, juno, { ...FAST, fill: QUICK });
  assert.equal(res.patches.what, '64 basic sounds');
  assert.equal(slotWrites(sent).length, 64 * 96);
  assert.equal(entries.filter((e) => /^PLUG-OUT 3 backup .*: JUNO-106 1\.07 \(64 patches\)$/.test(e.name)).length, 1);
  assert.equal(P.nameOf(await plug.slots.fetch(api, 3, 5)), 'Basic sound 06');
  assert.match(toasts.at(-1), /^PLUG-OUT 3 now has 64 basic sounds\. The SYSTEM-8 loses these patches when it is switched off\. To keep a patch, select it on the unit and press WRITE\./);
  S8T.setPlaySettle(400, { tries: 20, ms: 200 });
});

test('an install that restores a patch bank says that the patches are lost at power-off', async () => {
  const { entries, api, choices, toasts, said, library } = device();
  const msgs = Array.from({ length: 64 }, (_, i) => M.fullMessages(M.slotBases(3, i), SHARED.initPatch())).flat();
  const bytes = Uint8Array.from(msgs.flatMap((m) => Array.from(m)));
  await library.put({ device: 'roland-system8', name: 'Bank of slot 3', bytes, kind: 'sysex', notes: I.backupTag(3, { model: 8, version: 0x101 }) });
  const entry = { name: 'a', notes: '', bytes: buildContainer({ slot: 3, name: 'JX-3P', model: 8, version: 0x101 }) };
  choices.forms = [{ slot: '3', bank: '0' }];
  const res = await I.installAction(api, entry, FAST);
  assert.equal(res.bank, 64 * 96 + 2);
  assert.match(said.confirms[0].text, /then its 64 patches are written from "Bank of slot 3"\. The SYSTEM-8 loses these patches when it is switched off\./);
  assert.equal(toasts.at(-1), `PLUG-OUT 3 now holds JX-3P 1.01. The 64 patches of "Bank of slot 3" are in the slot. ${P.LOST_AT_POWER_OFF}`);
  assert.equal(said.forms.length, 1, 'no offer of patches');
  assert.equal(entries.length, 1);
});

test('the PLUG-OUT patches page offers both actions', () => {
  const labels = plug.actions.map((a) => a.label);
  assert.ok(labels.includes('Import default patches...') && labels.includes('Fill with basic sounds...'), labels.join(', '));
  for (const a of plug.actions.filter((x) => /default patches|basic sounds/.test(x.label))) assert.equal(a.needs, 'sysex');
});

test('an engine editor page offers Import default patches, and the slot question shows the slot of its PLUG-OUT first', async () => {
  const { engineDef } = await import('../js/devices/defs/roland-system8-engines.js');
  const a = engineDef('JUNO-106').objects[0].actions.find((x) => x.label === 'Import default patches...');
  assert.equal(a.needs, 'sysex');
  const { api, choices, said, sent } = device();
  choices.form = null; // Cancel at the slot question
  assert.equal(await a.run(api), null);
  assert.equal(said.forms[0].title, 'Import default patches');
  assert.equal(said.forms[0].fields[0].value, '3', 'the simulated unit holds JUNO-106 in PLUG-OUT 3');
  assert.deepEqual(said.forms[0].fields[0].options.map((o) => o.label), ['PLUG-OUT 1: JUPITER-8 1.06', 'PLUG-OUT 2: SH-101 1.07', 'PLUG-OUT 3: JUNO-106 1.07']);
  assert.equal(slotWrites(sent).length, 0);
});
