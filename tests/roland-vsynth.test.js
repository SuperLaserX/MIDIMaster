// Roland V-Synth (keyboard, OS 2.00): the definition built on the V-Synth XT's modules. What the unit's own OS does with
// these messages is in tests/roland-vsynth-emu.test.js; here: the map, the pages, the files, and that the XT's editor
// is left as it was.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

import { installFakeDom, settle, change } from './helpers/fakedom.js';
import def, { _test, isVsynth, PARTS, digitalOutAction } from '../js/devices/defs/roland-vsynth.js';
import xt, { A, userPatch, rq1Msg, digitalOutMsg } from '../js/devices/defs/roland-vsynthxt.js';
import { readP00, writeP00, isP00 } from '../js/devices/defs/roland-vsynthxt-p00.js';
import { parseDt1, addrToInt } from '../js/core/midi/roland.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { DEF_IDS, loadDef, getDevice } from '../js/devices/registry.js';
import { deviceFamily } from '../js/devices/families.js';

let restore;
before(() => { restore = installFakeDom(); });
after(() => restore());

const { patchBuilt, sysBuilt, PATCH } = _test;
const [system, patch] = def.objects;
const [xtSystem, xtPatch] = xt.objects;
const ctx = { deviceId: 0x10 };
const MODEL = [0x00, 0x53];
const flat = (msgs) => msgs.map((m) => Array.from(m));
/** A patch with every value somewhere in its range (the same for a seed). */
function mixed(seed = 1) {
  const d = patch.init();
  let s = seed;
  for (const p of patch.params) {
    if (p.get) continue;
    s = (s * 1103515245 + 12345) >>> 0;
    writeParam(d, p, p.min + (s >>> 8) % (p.max - p.min + 1));
  }
  return d;
}

test('V-Synth: registered, a virtual analog synthesizer, loaded on its own', async () => {
  assert.ok(DEF_IDS.includes('roland-vsynth'));
  assert.equal((await loadDef('roland-vsynth')), def);
  assert.equal(getDevice('roland-vsynth').model, 'V-Synth');
  assert.equal(deviceFamily(getDevice('roland-vsynth')), 'va');
  assert.deepEqual(def.sysex, { manufacturer: [0x41], model: MODEL, deviceIdDefault: 0x10 });
  assert.deepEqual(def.objects.map((o) => o.key), ['system', 'patch']);
});

test('V-Synth: the address map', () => {
  assert.equal(patchBuilt.size, 9082);
  assert.equal(patchBuilt.parts.length, 103);
  assert.equal(patch.params.length, xtPatch.params.length, 'the patch is the XT\'s, parameter for parameter');
  for (const [i, p] of patch.params.entries()) {
    const q = xtPatch.params[i];
    assert.deepEqual([p.key, p.fwId, p.offset, p.at, p.min, p.max, p.nibbles], [q.key, q.fwId, q.offset, q.at, q.min, q.max, q.nibbles]);
  }
  // system: setup, system, controllers. The XT's knob block (02 00 50 00) is left out
  assert.deepEqual(sysBuilt.parts.map((p) => [p.at, p.size]), [[A('01 00 00 00'), 0x37], [A('02 00 00 00'), 0x38], [A('02 00 40 00'), 0x1b]]);
  assert.equal(system.size, 0x37 + 0x38 + 0x1b);
  assert.ok(!system.params.some((p) => /User Set|CC Assign/.test(p.name)), 'no E1-E8 knob sets on the keyboard');
  assert.ok(xtSystem.params.some((p) => /^User Set 1 Knob 1/.test(p.name)), 'the XT keeps them');
  // the same messages as the XT's editor for the same data
  const d = mixed(7);
  assert.deepEqual(flat(patch.sendAll.build(d, ctx)), flat(xtPatch.sendAll.build(d, ctx)));
  assert.deepEqual(flat(patch.slots.store(2, 5, ctx, d)), flat(xtPatch.slots.store(2, 5, ctx, d)));
  assert.equal(addrToInt(parseDt1(Uint8Array.from(patch.slots.store(2, 5, ctx, d)[0]), MODEL).addr), userPatch(2 * 128 + 5));
  assert.deepEqual(patch.slots.recall(1, 3, { data: {}, channel: 4 }), [[0xb4, 0, 87], [0xb4, 32, 1], [0xc4, 3]]);
  const s = system.init();
  writeParam(s, system.params.find((p) => p.name === 'Part 1 Receive Channel'), 9);
  assert.deepEqual(patch.slots.recall(0, 0, { data: { system: s } })[2], [0xc9, 0], 'Play uses the Part 1 receive channel');
  assert.deepEqual(def.requests[1].bytes(ctx), rq1Msg(0x10, PATCH, A('00 01 00 00')));
  assert.equal(def.requests[0].bytes(ctx).length, 3);
});

test('V-Synth: single parameters, the name and the whole send', () => {
  const d = patch.init();
  const cut = patch.params.find((p) => p.name === 'Patch Coarse Tune');
  writeParam(d, cut, 70);
  assert.deepEqual(Array.from(cut.send(70, ctx, d)), [0xf0, 0x41, 0x10, 0x00, 0x53, 0x12, 0x10, 0x00, 0x00, 13, 70, 0x80 - ((0x10 + 13 + 70) & 127), 0xf7]);
  const tune = system.params.find((p) => p.name === 'Master Tune');
  const s = system.init();
  writeParam(s, tune, 2024);
  assert.deepEqual(Array.from(tune.send(2024, ctx, s)).slice(6, 14), [0x02, 0x00, 0x00, 0x00, 0x0, 0x7, 0xe, 0x8], 'four nibbles at the block\'s start');
  patch.setName(d, 'Keyboard');
  assert.equal(patch.name(d), 'Keyboard');
  assert.equal(patch.nameField.length, 12);
  assert.ok(patch.nameField.help);
  // the whole send goes to the temporary patch and says so (Audition relies on it)
  assert.equal(patch.sendAll.memory, false);
  const msgs = patch.sendAll.build(d, ctx);
  assert.ok(msgs.every((m) => { const a = addrToInt(parseDt1(Uint8Array.from(m), MODEL).addr); return a >= PATCH && a < PATCH + A('00 01 00 00'); }));
  assert.deepEqual(Array.from(patch.fromSyx(msgs.map((m) => Uint8Array.from(m)))), Array.from(d));
  assert.ok(def.recognise(Uint8Array.from(msgs[0])));
  assert.equal(def.libraryItems(msgs.map((m) => Uint8Array.from(m)))[0].label, 'Temporary patch');
  assert.match(def.describe(Uint8Array.from(msgs[0])), /^V-Synth DT1 /);
  assert.match(patch.slots.note(0, {}), /Save Project/);
});

test('V-Synth: identity, unit settings, digital output', () => {
  const own = [0xf0, 0x7e, 0x10, 0x06, 0x02, 0x41, 0x53, 0x01, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0xf7];
  const other = [0xf0, 0x7e, 0x10, 0x06, 0x02, 0x41, 0x53, 0x01, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0xf7];
  assert.equal(isVsynth(own), true);
  assert.equal(isVsynth(other), false);
  assert.equal(def.describeIdentity(own), 'V-Synth, or a VariOS with VariOS-8 or VariOS 303');
  assert.match(def.describeIdentity(other), /V-Synth XT/);
  assert.equal(def.describeIdentity([0xf0, 0x7e, 0x10, 0x06, 0x02, 0x41, 0x6a, 0x00, 0, 0, 0, 0, 0, 0, 0xf7]), null);
  assert.deepEqual(def.unitSetup.map((x) => [x.name, x.value, !!x.required]), [['Rx Sys-Ex', 'ON', true], ['Tx Edit', 'ON', false], ['USB Mode', 'MIDI', false]]);
  assert.ok(def.unitSetup.every((x) => x.where.startsWith('[MODE], <SYSTEM>')));
  assert.deepEqual(digitalOutMsg(1), [0xf0, 0x41, 0x7e, 0x00, 0x53, 0x12, 0, 0, 0, 0, 1, 0x7f, 0xf7]);
  assert.ok(!/XT/.test(JSON.stringify([def.coverage, system.note, patch.note, patch.sendAll.title, system.actions.map((a) => a.title), patch.actions.map((a) => a.title)]).replace(/V-Synth XT editor/g, '')), 'no text speaks of the XT');
});

test('V-Synth: the keyboard\'s controllers under their screen names; the XT\'s labels untouched', () => {
  const by = (name) => system.params.find((p) => p.name === name);
  assert.deepEqual([by('Beam Sens L').label, by('Beam Sens L').group], ['D Beam Sens L', 'Beam']);
  assert.equal(by('Beam 3 Assign R').label, 'D Beam 3 Assign R');
  assert.deepEqual([by('Pad Assign X').label, by('Time Trip Assign Y').label, by('Knob 2 Assign').group], ['X Assign-XY', 'Y Assign-TT', 'TT Pad/Knob']);
  assert.deepEqual([by('Keyboard Velocity').label, by('Aftertouch Sens').label, by('Hold Pedal Polarity').label], ['KBD Velocity', 'After Sens', 'Hold Polarity']);
  assert.equal(by('Pad Assign X').options[7][1], 'CC07 Volume');
  assert.equal(by('Keyboard Velocity').options[0][1], 'REAL');
  assert.deepEqual([...new Set(system.params.filter((p) => p.section === 'controllers').map((p) => p.group))], ['MIDI transmit', 'KBD', 'Beam', 'TT Pad/Knob', 'Pedal']);
  const x = (name) => xtSystem.params.find((p) => p.name === name);
  assert.deepEqual([x('Beam Sens L').label, x('Pad Assign X').label, x('Keyboard Velocity').label, x('Part 2 Receive Channel').label, x('Part 2 Receive Channel').section, !!x('Part 2 Receive Channel').hidden],
    ['Beam Sens L', 'Pad Assign X', 'Keyboard Velocity', 'Part 2 Receive Channel', 'system', false]);
  assert.deepEqual(xtSystem.sections.map((s) => s.key), ['setup', 'system', 'controllers', 'usersets']);
  assert.equal(xtPatch.sendAll.title, 'Send the whole patch to the XT\'s temporary patch, to hear it');
});

test('V-Synth: the 16 parts on the MIDI channels page', async () => {
  assert.equal(system.multi.count, PARTS);
  for (let i = 0; i < PARTS; i++) {
    const mine = system.params.filter((p) => p.section === `part${i}`);
    assert.deepEqual(mine.map((p) => p.label), ['Patch', 'Receive', 'Channel']);
    assert.ok(mine.every((p) => p.hidden), 'the System page draws no tab for a part');
  }
  assert.ok(!system.params.some((p) => /^Part \d+ /.test(p.label) && !p.hidden));
  const { multiView } = await import('../js/devices/generic/views/multi.js');
  const sent = [];
  const g = {
    entry: { id: 'roland-vsynth', model: 'V-Synth' }, def, objectData: { system: system.init() }, loadedKeys: new Set(['system']), loading: new Set(), ctx: { deviceId: 0x10, names: {} }, connected: false,
    client: { send: async (b) => { sent.push(Array.from(b)); }, sendNow: (b) => sent.push(Array.from(b)) },
    on: () => () => {}, error: (e) => { throw e; }, nav() {},
  };
  const root = document.createElement('div');
  multiView(root, g, {}, system);
  await settle();
  const rows = root.findAll((e) => e.tagName === 'TR' && e.findAll((x) => x.tagName === 'TD').length);
  assert.ok(rows.filter((tr) => /^Part \d+/.test(tr.textContent)).length >= PARTS, '16 part rows');
  const row = rows.find((tr) => tr.textContent.startsWith('Part 3'));
  const selects = row.findAll((e) => e.tagName === 'SELECT');
  assert.ok(selects.length >= 2, 'receive switch and channel as lists');
  const ch = system.params.find((p) => p.name === 'Part 3 Receive Channel');
  const sel = selects.find((s2) => s2.findAll((e) => e.tagName === 'OPTION').length === 16);
  change(sel, '11');
  await settle();
  assert.equal(readParam(g.objectData.system, ch), 11);
  assert.deepEqual(sent.at(-1).slice(5, 11), [0x12, 0x02, 0x00, 0x00, ch.at & 127, 11], 'the DT1 of Part 3 Receive Channel');
});

test('V-Synth: .p00 files and the translator', async () => {
  const d = mixed(3);
  patch.setName(d, 'File test');
  const file = writeP00(d, patchBuilt);
  assert.ok(isP00(file));
  assert.equal(file.length, 5402);
  const [item] = def.readFile('017 File test.p00', file);
  assert.equal(item.object, 'patch');
  assert.equal(item.label, '017 File test');
  assert.deepEqual(Array.from(readP00(file, patchBuilt, patch.init())), Array.from(item.data));
  assert.equal(patch.name(item.data), 'File test');
  // through the shared sound model and back: the XT's translator on the same bytes
  const c = patch.toCommon(patch.init());
  assert.ok(c && typeof c === 'object');
  const back = patch.fromCommon(c, patch.init());
  assert.equal((back.data ?? back).length, patch.size);
});

test('V-Synth: the demo unit answers the editor\'s own requests', () => {
  const sim = def.simulate();
  const ask = (m) => sim.handle(Uint8Array.from(m));
  // identity: recognised as the V-Synth, not as the XT
  const [who] = ask([0xf0, 0x7e, 0x7f, 0x06, 0x01, 0xf7]);
  assert.ok(isVsynth(Uint8Array.from(who)));
  assert.equal(def.describeIdentity(Uint8Array.from(who)), 'V-Synth, or a VariOS with VariOS-8 or VariOS 303');
  // every request of the Dumps page gives whole blocks with a good checksum, as many bytes as the areas hold
  const sizes = { System: sysBuilt.size, 'Temporary patch': patchBuilt.size };
  for (const r of def.requests) {
    const made = r.bytes(ctx), msgs = Array.isArray(made[0]) || made[0] instanceof Uint8Array ? made : [made];
    let n = 0;
    for (const m of msgs) for (const reply of ask(Array.from(m))) {
      const p = parseDt1(Uint8Array.from(reply), MODEL);
      assert.ok(p?.ok, `${r.label}: a DT1 with a good checksum`);
      n += p.data.length;
    }
    const want = sizes[r.label] ?? (/names/.test(r.label) ? 128 * 12 : 128 * patchBuilt.size);
    assert.equal(n, want, r.label);
  }
  // Store, then read the same user patch: the bytes the editor sent
  const d = mixed(5);
  patch.setName(d, 'Stored one');
  for (const m of patch.slots.store(0, 300, ctx, d)) assert.deepEqual(ask(Array.from(m)), []);
  const back = patch.init();
  for (const reply of ask(Array.from(rq1Msg(0x10, userPatch(300), A('00 01 00 00'))))) {
    const p = parseDt1(Uint8Array.from(reply), MODEL), part = patchBuilt.parts.find((x) => userPatch(300) + x.at === addrToInt(p.addr));
    back.set(p.data, part.offset);
  }
  assert.deepEqual(Array.from(back), Array.from(d));
  assert.equal(patch.name(back), 'Stored one');
  // the temporary patch of part 1 is another area; another Device ID gets no answer
  const [name] = ask(Array.from(rq1Msg(0x10, PATCH, 12)));
  assert.equal(String.fromCharCode(...parseDt1(Uint8Array.from(name), MODEL).data), 'INIT PATCH  ');
  assert.deepEqual(ask(Array.from(rq1Msg(0x11, PATCH, 12))), []);
  assert.equal(sim.handle(Uint8Array.from([0x90, 60, 100])), null, 'not a SysEx message: not the simulator\'s');
});

test('V-Synth: what the editor does not send', async () => {
  // Device ID 7E is the OS's factory test remote: 0-2 set Digital Output Frequency, 3 and 4 open a test screen
  const tried = async (f) => { const sent = []; await digitalOutAction.run({ form: async () => ({ f }), send: (m) => sent.push(...m), toast() {} }); return sent; };
  assert.deepEqual(flat(await tried('2')), [digitalOutMsg(2)]);
  for (const f of ['3', '4', '-1', '1.5', 'x']) assert.deepEqual(await tried(f), [], `${f} is not sent`);
  assert.deepEqual(await (async () => { const sent = []; await digitalOutAction.run({ form: async () => null, send: (m) => sent.push(...m), toast() {} }); return sent; })(), [], 'cancelled');
  // no message of the editor reaches the wave records (model 00 24 DT1), the factory remote, or is too long for the OS
  const all = [
    ...system.sendAll.build(system.init(), ctx), ...patch.sendAll.build(mixed(2), ctx), ...patch.slots.store(0, 0, ctx, mixed(4)),
    ...def.requests.flatMap((r) => { const m = r.bytes(ctx); return Array.isArray(m[0]) || m[0] instanceof Uint8Array ? m : [m]; }),
  ].map((m) => Array.from(m));
  assert.ok(all.length > 700);
  for (const m of all) {
    assert.deepEqual(m.slice(0, 5), [0xf0, 0x41, 0x10, 0x00, 0x53], 'Roland, the Device ID, model 00 53');
    assert.ok(m[5] === 0x11 || m[5] === 0x12);
    assert.ok(m.length <= 0x200, 'the OS takes no message over 512 bytes');
    if (m[5] !== 0x12) continue;
    const top = m[6];
    assert.ok(top === 0x01 || top === 0x02 || top === 0x10 || (top >= 0x20 && top <= 0x23), `a DT1 to setup, system, the temporary patch or a user patch (${top.toString(16)})`);
  }
});
