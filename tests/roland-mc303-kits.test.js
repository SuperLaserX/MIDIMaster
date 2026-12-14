// Roland MC-303, queue row 56e: named drum kits. The rhythm sets' own maps from the OS (roland-mc303-kits-data.js),
// a kit's SysEx (name, rhythm set, the values that differ), Save kit / Apply kit (generic groove/kits.js through the
// Drum kit view), kits attached to patterns and songs (sent with them by the editor's preview), the put-backs sending the
// editor's drum maps after the parts, kits in MIDI files, .syx files, the Branch Library and the Head Library.
// Synthetic data, the simulator, and the unit's firmware from re/ when it is there.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import def, { _test as T } from '../js/devices/defs/roland-mc303.js';
import * as SM from '../js/devices/defs/roland-mc303-sm.js';
import * as SQ from '../js/devices/defs/roland-mc303-seq.js';
import * as KIT from '../js/devices/defs/roland-mc303-kits.js';
import * as PV from '../js/devices/defs/roland-mc303-preview.js';
import { SET_ARRAYS, SET_NAMES, SET_TABLE } from '../js/devices/defs/roland-mc303-kits-data.js';
import { mc303Simulator, rhythmSetMap } from '../js/devices/defs/roland-mc303-sim.js';
import { RHYTHM_MAPS, RHYTHM_SETS } from '../js/devices/defs/roland-mc303-lists.js';
import { encodeEvents } from '../js/devices/defs/roland-mc303-pattern.js';
import { dt1, parseDt1 } from '../js/core/midi/roland.js';
import { splitSysex } from '../js/core/midi/describe.js';
import { smfSysex } from '../js/core/midi/smf.js';
import * as M from '../js/devices/generic/groove/model.js';
import * as GK from '../js/devices/generic/groove/kits.js';
import { songMessages } from '../js/devices/generic/groove/player.js';
import { importSysex } from '../js/core/mainlib/importers.js';
import { MainLibrary } from '../js/core/mainlib/store.js';
import { KvStore, MemoryFolder } from '../js/core/mainlib/store.js';
import { getDevice } from '../js/devices/registry.js';
import { installFakeDom, settle, change, answer, openDialog } from './helpers/fakedom.js';
import { Emitter } from '../js/core/emitter.js';

let restore;
before(() => { restore = installFakeDom(); });
after(() => restore?.());

const JUNGLE = RHYTHM_SETS.find((s) => s.text === 'JGL');
const HOUSE = RHYTHM_SETS.find((s) => s.text === 'HU5');
const addr = (m) => Array.from(m.slice(6, 10));
const isTone = (m) => m[7] === 0x40 && (m[8] & 0xf0) === 0x10 && m[9] === 0;
const isValue = (m) => m[7] === 0x41 && (m[8] & 15) >= 1;

function fakeLibrary() {
  const rows = new Map();
  let id = 0;
  return {
    rows,
    async list(device) { return [...rows.values()].filter((e) => e.device === device).map((e) => ({ ...e })); },
    async put(e) { const row = { created: Date.now() + id, kind: 'sysex', notes: '', ...e, bytes: Uint8Array.from(e.bytes), id: ++id }; rows.set(row.id, row); return row.id; },
    async update(i, patch) { Object.assign(rows.get(i), patch); },
    async remove(i) { rows.delete(i); },
  };
}
/** A device state on the simulator: sent = every message to the unit. */
function device({ sim = mc303Simulator(), library = fakeLibrary(), head = null } = {}) {
  const sent = [];
  const handle = (b) => { sent.push(Array.from(b)); return sim.handle(Uint8Array.from(b)) || []; };
  const g = new Emitter();
  Object.assign(g, {
    def, entry: { ...getDevice('roland-mc303') }, ctx: { deviceId: 0x10 }, objectData: {}, loadedKeys: new Set(), slotNames: {}, loading: new Set(),
    connected: true, demo: false, job: null, grooveState: {},
    host: { library, shell: head ? { mainLibrary: async () => head } : undefined },
    client: {
      sendNow: (b) => handle(b), send: async (b) => { handle(b); }, sendAt: (b) => { handle(b); },
      async request(bytes, opts) { const replies = handle(bytes); for (const r of replies) opts.collect?.(null, Uint8Array.from(r)); if (!replies.length) throw new Error('timeout'); return {}; },
    },
    setBusy() {}, error: (e) => { throw e; },
    setObjectData(key, data) { this.objectData[key] = Uint8Array.from(data); this.loadedKeys.add(key); },
  });
  const api = { g, get ctx() { return g.ctx; }, send: (m) => handle(m), toast: () => {}, confirm: async () => true, setBusy: () => {}, refresh: () => {} };
  return { g, api, sent, sim, library };
}
/** The unit and the editor on part R = rhythm set `set`, its maps as loaded (the editor read them). */
function onSet(d, set = JUNGLE) {
  d.sim.handle(Uint8Array.from(dt1([0, 3], 0x10, [0, 0x40, 0x19, 0], [0x40, set.pc - 1])));
  const parts = SM.partsDefaults();
  parts[9 * 256 + 1] = set.pc - 1;
  d.g.setObjectData('parts', parts);
  const drums = SM.drumsDefaults();
  drums.set(KIT.setMap(set.n), 0);
  d.g.setObjectData('drums', drums);
}
/** MAP m of the simulator as 1024 values. */
const simMap = (sim, m = 0) => Uint8Array.from({ length: 1024 }, (_, i) => sim.mem.get(0x41 * 128 * 128 + (((m << 4) | ((i >> 7) + 1)) * 128) + (i & 127)) ?? 0);

test('the rhythm sets\' own maps: the OS\'s tables, each set playing the Rhythm Set List\'s notes and the metronome\'s 126 / 127', () => {
  assert.equal(SET_ARRAYS.length, 12);
  assert.deepEqual(SET_NAMES, ['909', '808_ELCT', 'CR78_606', 'ACIDJAZZ', 'BRASHJAZZ', 'JUNGLE', 'HOUSE', 'TRANCE_GOA', 'GABA_HRDCR', 'DETROIT', 'AMBNT_ABST', 'HIPHOP']);
  for (const set of RHYTHM_SETS) {
    const m = KIT.setMap(set.n);
    const playing = [];
    for (let n = 0; n < 128; n++) if (m[7 * 128 + n]) playing.push(n);
    assert.deepEqual(playing, [...RHYTHM_MAPS[set.n - 1].map((x) => x.note), 126, 127], set.name);
    // every value fits a DT1 but the Real Clap's assign group (Jazz 39, Brush 27, House 27): E2h, as the 49 bulk sends it
    const big = [...m.keys()].filter((i) => m[i] > 127).map((i) => [i >> 7, i & 127, m[i]]);
    assert.deepEqual(big, { 4: [[2, 39, 0xe2]], 5: [[2, 27, 0xe2]], 7: [[2, 27, 0xe2]] }[set.n] ?? [], set.name);
    assert.equal(m[1 * 128 + 126], 99, 'the metronome click\'s level, as read on the unit');
  }
  // the Jungle Set as the unit loaded it (2026-12-14, kit_live.py maps): level, play note and pan of a few notes
  const j = KIT.setMap(JUNGLE.n);
  assert.deepEqual([24, 25, 26, 27].map((n) => j[128 + n]), [127, 102, 127, 102]);
  assert.deepEqual([24, 25, 26, 27].map((n) => j[n]), [84, 48, 48, 36]);
  assert.deepEqual([29, 33].map((n) => j[3 * 128 + n]), [34, 94]);
  // the simulator loads the same values
  assert.deepEqual(rhythmSetMap(HOUSE.pc - 1)[1], Array.from(KIT.setMap(HOUSE.n).subarray(128, 256)));
});

test('the tables equal the OS when its copy is in re/ (prog103.bin 068180h), and the unit\'s map read at the start of row 56e', { skip: !existsSync('re/roland/mc303/fw/prog103.bin') }, () => {
  const rom = readFileSync('re/roland/mc303/fw/prog103.bin');
  for (let k = 0; k < 12; k++) {
    const rec = rom.subarray(SET_TABLE.at + k * SET_TABLE.size, SET_TABLE.at + (k + 1) * SET_TABLE.size);
    assert.equal(Buffer.from(rec.subarray(0, 896)).toString('base64'), SET_ARRAYS[k]);
  }
  const ref = 're/roland/mc303/s9/maps_start.json';
  if (!existsSync(ref)) return;
  // MAP1 on the Jungle Set, as the unit sent it (arrays LEVEL, PLAY NOTE, GROUP, PAN, REVERB, CHORUS, Rx bits)
  const maps = JSON.parse(readFileSync(ref, 'utf8')).maps[0];
  const j = KIT.setMap(JUNGLE.n);
  [1, 0, 2, 3, 4, 5].forEach((k, a) => assert.deepEqual(maps[a], Array.from(j.subarray(k * 128, (k + 1) * 128)), `array ${a}`));
  assert.deepEqual(maps[6], Array.from({ length: 128 }, (_, n) => j[6 * 128 + n] | (j[7 * 128 + n] << 1)));
});

test('a kit\'s SysEx: the name, part R\'s tone (the rhythm set), then only the values that differ; read back exactly', () => {
  const v = KIT.setMap(JUNGLE.n);
  v[1 * 128 + 36] = 90; v[3 * 128 + 38] = 20; v[7 * 128 + 40] = 0; v[0 * 128 + 42] = 61;
  const kit = KIT.makeKit({ name: 'My Jungle Kit!', set: JUNGLE.n, values: v });
  assert.equal(kit.name, 'My Jungle Ki', '12 characters, the MC-303\'s drum map name');
  const msgs = KIT.kitMessages(kit);
  assert.deepEqual(msgs.map(addr), [[0, 0x41, 0, 0], [0, 0x40, 0x19, 0], [0, 0x41, 0x01, 42], [0, 0x41, 0x02, 36], [0, 0x41, 0x04, 38], [0, 0x41, 0x08, 40]]);
  assert.deepEqual(msgs[1].slice(10, 12), [0x40, JUNGLE.pc - 1]);
  assert.deepEqual(KIT.kitChanges(kit), [[0, 42, 61], [1, 36, 90], [3, 38, 20], [7, 40, 0]]);
  const back = KIT.kitFromMessages(splitSysex(KIT.kitBytes(kit)));
  assert.deepEqual([back.name, back.set, back.map, back.block], ['My Jungle Ki', JUNGLE.n, 0, 9]);
  assert.deepEqual(back.values, kit.values);
  // made on MAP2 (a part on block A): its addresses
  const k2 = KIT.makeKit({ name: 'Two', set: HOUSE.n, map: 1, block: 0xa, values: KIT.setMap(HOUSE.n) });
  k2.values[128 + 36] = 1;
  const m2 = KIT.kitMessages(k2);
  assert.deepEqual(m2.map(addr), [[0, 0x41, 0x10, 0], [0, 0x40, 0x1a, 0], [0, 0x41, 0x12, 36]]);
  assert.deepEqual(KIT.kitFromMessages(m2).map, 1);
  // not a kit: another message among them, or no rhythm set
  assert.equal(KIT.kitFromMessages([...msgs, dt1([0, 3], 0x10, [0, 0x40, 0x19, 0x19], [100])]), null);
  assert.equal(KIT.kitFromMessages(msgs.filter((m) => !isTone(m))), null);
  assert.equal(KIT.kitFromMessages([dt1([0, 3], 0x10, [0, 0x40, 0x19, 0], [0x40, 2])]), null, 'PC 3 is no rhythm set');
  // the words
  assert.match(KIT.kitInfo(kit).title, /^Jungle Set, MAP1: 4 values on 4 notes differ/);
  assert.deepEqual(KIT.kitSettings(kit)['Note 36'], { Level: '127 -> 90' });
});

test('Apply: part R\'s tone, then the values, back to back; the unit holds the kit; the editor\'s copies follow', async () => {
  const d = device();
  onSet(d, HOUSE); // the unit and the editor on another set
  const v = KIT.setMap(JUNGLE.n);
  v[128 + 36] = 5; v[3 * 128 + 36] = 10;
  const bytes = KIT.kitBytes(KIT.makeKit({ name: 'Jungle 5', set: JUNGLE.n, values: v }));
  d.sent.length = 0;
  const text = await T.applyKit(d.api, bytes, { why: 'apply' });
  assert.match(text, /Jungle 5.*MAP1: Jungle Set, 2 values/);
  assert.ok(isTone(d.sent[0]) && d.sent[0][8] === 0x19, 'the tone first: the rhythm set (and the map cleared)');
  assert.ok(d.sent.slice(1).every(isValue) && d.sent.length === 3, 'then the two values, no name message');
  assert.deepEqual(simMap(d.sim), v, 'the MC-303 holds the kit');
  assert.equal(d.g.objectData.parts[9 * 256 + 1], JUNGLE.pc - 1, 'the parts copy: part R on the Jungle Set');
  assert.deepEqual(KIT.mapValues(d.g.objectData.drums, 0), v);
  assert.deepEqual(T.kitStatus(0, d.g), { text: 'Kit: Jungle 5', title: 'This map holds the named kit as it was sent or saved' });
  d.g.objectData.drums[SM.drumOffset(0, 1, 38)] = 1;
  assert.equal(T.kitStatus(0, d.g).text, 'Kit: Jungle 5 (changed)');
  // MAP2 only when a part uses it
  await assert.rejects(T.applyKit(d.api, bytes, { map: 1 }), /No part uses MAP2/);
  await assert.rejects(T.applyKit(d.api, Uint8Array.from([0xf0, 0x41, 0x10, 0, 3, 0x12, 0, 0x40, 0x19, 0x19, 1, 0x2d, 0xf7])), /not an MC-303 drum kit/);
});

test('the Drum kit view: Save kit keeps the map by name (Branch Library and Head Library), Apply kit sends one back', async () => {
  const lib = await new MainLibrary(new KvStore(null), { pickFolder: async () => new MemoryFolder() }).load();
  const d = device({ head: lib });
  onSet(d, JUNGLE);
  d.g.objectData.drums[SM.drumOffset(0, 1, 36)] = 77; // an edit on the page
  const obj = def.objects.find((o) => o.key === 'drums');
  const { editorView } = await import('../js/devices/generic/views/editor.js');
  const root = document.createElement('div');
  const view = editorView(root, d.g, { autoFetch: false }, obj);
  await settle(2);
  const button = (label) => root.findAll((e) => e.tagName === 'BUTTON' && e.textContent === label)[0];
  assert.ok(button('Reset to the rhythm set') && button('Save kit…') && button('Send a saved kit…'), 'the toolbar: Reset to the rhythm set, Save kit, Send a saved kit (row 56g: what it does)');
  assert.match(button('Send a saved kit…').getAttribute('title'), /drum map now.*Temporary.*Nothing is stored on the MC-303 and its rhythm set is not changed/);
  button('Save kit…').click();
  await settle(4);
  const name = openDialog().findAll((e) => e.getAttribute('aria-label') === 'Kit name')[0];
  assert.equal(name.value, 'JUNGLE', 'the set\'s own name (the OS\'s) to start from');
  assert.equal(name.getAttribute('maxlength'), '12');
  name.value = 'Big Kick';
  await answer('Save');
  await settle(6);
  const kits = await GK.listKits(d.g);
  assert.deepEqual(kits.map((k) => [k.name, k.kind]), [['Big Kick', 'drum-kit']]);
  assert.equal(KIT.kitFromMessages(splitSysex(kits[0].bytes)).name, 'Big Kick', 'the name inside its SysEx');
  assert.match(kits[0].notes, /Jungle Set, MAP1: 1 value on 1 note/);
  const rows = (await lib.allRows()).filter((r) => r.kind === 'drum-kit');
  assert.deepEqual(rows.map((r) => [r.name, r.subName, r.device]), [['Big Kick', 'MC-303 drum kits', 'roland-mc303']]);
  assert.match(root.textContent, /Kit: Big Kick/);
  // saved again under its name: replaced (one entry, one Head Library patch)
  button('Save kit…').click();
  await settle(4);
  openDialog().findAll((e) => e.getAttribute('aria-label') === 'Kit name')[0].value = 'Big Kick';
  await answer('Save');
  await settle(6);
  assert.equal((await GK.listKits(d.g)).length, 1);
  assert.equal((await lib.allRows()).filter((r) => r.kind === 'drum-kit').length, 1);
  // the unit loads its set again (a pattern chosen at its panel): Apply kit
  d.sim.handle(Uint8Array.from(dt1([0, 3], 0x10, [0, 0x40, 0x19, 0], [0x40, JUNGLE.pc - 1])));
  assert.equal(simMap(d.sim)[128 + 36], KIT.setMap(JUNGLE.n)[128 + 36]);
  button('Send a saved kit…').click();
  await settle(4);
  assert.match(openDialog().textContent, /Big Kick · Jungle Set \(JGL\)/);
  assert.match(openDialog().textContent, /Temporary/);
  await answer('Send');
  await settle(6);
  assert.equal(simMap(d.sim)[128 + 36], 77, 'the kit is on the MC-303 again');
  view.destroy();
});

test('attached kits: one kit a pattern or song, kept on the kit\'s entry; a user pattern brings its kit to the song', async () => {
  const d = device();
  onSet(d, JUNGLE);
  const a = await GK.saveKit(d.g, { name: 'A', bytes: KIT.kitBytes(KIT.makeKit({ name: 'x', set: JUNGLE.n })) });
  const b = await GK.saveKit(d.g, { name: 'B', bytes: KIT.kitBytes(KIT.makeKit({ name: 'x', set: HOUSE.n })) });
  assert.equal(KIT.kitFromMessages(splitSysex(d.library.rows.get(a).bytes)).name, 'A', 'the name given goes into its SysEx');
  await GK.attachKit(d.g, 'pat:4', a);
  await GK.attachKit(d.g, 'song:1', a);
  assert.equal((await GK.kitFor(d.g, 'pat:4')).id, a);
  assert.match(d.library.rows.get(a).notes, /Attached to U-05, Song 2\.$/);
  await GK.attachKit(d.g, 'pat:4', b);
  assert.deepEqual([d.library.rows.get(a).attached, d.library.rows.get(b).attached], [['song:1'], ['pat:4']], 'moved, not doubled');
  await GK.attachKit(d.g, 'song:1', null);
  assert.equal(await GK.kitFor(d.g, 'song:1'), null);
  // a song step with U-05 plays it with its kit (refPattern)
  const mem = { tables: { [SQ.PSU.aa]: SQ.patternSetupsInit() }, songs: [], patterns: [] };
  d.g.grooveState.mc303 = { base: { ...mem, tables: { ...Object.fromEntries([[SQ.VAR.aa, SQ.variationsInit()], [SQ.RPS.aa, SQ.rpsInit()], [SQ.PSET.aa, SQ.patternSetsInit()], [SQ.SSET.aa, SQ.songSetupsInit()]]), ...mem.tables }, songs: Array.from({ length: 10 }, () => []), patterns: Array.from({ length: 50 }, () => new Uint8Array(0)) }, whole: true, songs: {}, patterns: {} };
  const p = await T.refPattern(d.api, SQ.refValue(SQ.KIND.USER, 4));
  assert.equal(p.drumKit.name, 'B');
  assert.equal((await T.refPattern(d.api, SQ.refValue(SQ.KIND.USER, 3))).drumKit, undefined);
});

test('the editor plays a pattern with its kit: right after the setup; a song where the step\'s kit changes', async () => {
  const d = device();
  const v = KIT.setMap(JUNGLE.n);
  v[128 + 36] = 9;
  const kit = { id: 1, name: 'K', bytes: KIT.kitBytes(KIT.makeKit({ name: 'K', set: JUNGLE.n, values: v })) };
  const setups = SQ.patternSetupsInit();
  const at = SQ.PSU.header + SQ.SETUP_PARTS.indexOf('R') * SQ.PSU.part;
  setups[at + 19] = JUNGLE.pc - 1;
  const p = T.userPattern(setups, encodeEvents([{ part: 'R', tick: 0, note: 36, vel: 100, gate: 12 }], 384), 0);
  const pv = PV.mc303Preview({ wait: async () => {}, now: () => 0 });
  await pv.prepare(d.api, { ...p, drumKit: kit });
  const pc = d.sent.findIndex((m) => m[0] === 0xc9);
  const tone = d.sent.findIndex((m, i) => i > pc && m[0] === 0xf0 && isTone(m));
  assert.ok(pc >= 0 && tone > pc, 'part R\'s program change, then the kit (its tone to block 9, MAP1)');
  assert.equal(d.sent[tone][8], 0x19);
  assert.deepEqual(d.sent.slice(tone + 1).map(addr), [[0, 0x41, 0x02, 36]], 'its one value, nothing after');
  d.sent.length = 0;
  await pv.prepare(d.api, p);
  assert.ok(!d.sent.some((m) => m[0] === 0xf0 && m[7] === 0x41), 'without a kit: no drum message');
  // a song: U-01 with the kit, U-02 (same setup) without, U-01 again
  const q = { ...p, name: 'U-02' };
  const steps = [{ pattern: { ...p, drumKit: kit }, key: 1 }, { pattern: q, key: 2 }, { pattern: { ...p, drumKit: kit }, key: 1 }];
  const pvSong = def.groove.preview;
  const s = songMessages(steps, { channel: (part) => part.channel, setup: (part, pat, ch, prev) => pvSong.setup(part, pat, ch, prev) });
  const drumAt = s.events.filter((e) => e.msg[0] === 0xf0 && (isTone(e.msg) || isValue(e.msg))).map((e) => [e.tick, addr(e.msg)]);
  assert.deepEqual(drumAt, [
    [384, [0, 0x40, 0x19, 0]], // U-02: no kit, the same setup: the set's own values again
    [768, [0, 0x40, 0x19, 0]], [768, [0, 0x41, 0x02, 36]], // U-01: its kit again
  ]);
});

test('putting the unit back: after the parts, the editor\'s drum maps where they differ from their sets', async () => {
  const d = device();
  onSet(d, JUNGLE);
  assert.deepEqual(T.drumMapsBack(d.g, 0x10), [], 'the set\'s own values: nothing');
  d.g.objectData.drums[SM.drumOffset(0, 1, 36)] = 33;
  d.g.objectData.drums[SM.drumOffset(0, 3, 38)] = 3;
  const back = T.soundModuleBack(d.g, 0x10, { after: 'mode' });
  assert.deepEqual(back.drums.map(addr), [[0, 0x41, 0x02, 36], [0, 0x41, 0x04, 38]]);
  const sent = [];
  await PV.sendBack({ send: (m, t) => sent.push({ m: Array.from(m), t }), until: async () => {}, progress: () => {} }, back, { from: 0, now: () => 0 });
  const kinds = sent.map((x) => (x.m[7] === 0x48 ? 'part' : x.m[7] === 0x41 ? 'drum' : 'system'));
  assert.ok(kinds.indexOf('drum') > kinds.lastIndexOf('part'), 'the drum values after every part (part R\'s image reloads MAP1)');
  // a read's put-back (afterRead) sends them too
  T.seqState(d.g).unitRead = true;
  const run = def.groove.afterRead(d.api);
  const out = [];
  await run({ send: (m) => out.push(Array.from(m)), until: async () => {}, wait: async () => {}, progress: () => {} });
  assert.deepEqual(out.filter((m) => m[7] === 0x41).map(addr), [[0, 0x41, 0x02, 36], [0, 0x41, 0x04, 38]]);
  // not read: nothing
  d.g.loadedKeys.delete('drums');
  assert.deepEqual(T.drumMapsBack(d.g, 0x10), []);
});

test('MIDI files start with the kit\'s SysEx; a kit .syx is one Branch Library item and a Head Library patch of kind drum-kit', async () => {
  const kit = KIT.makeKit({ name: 'Filed', set: HOUSE.n });
  kit.values[128 + 36] = 50;
  const bytes = KIT.kitBytes(kit);
  const msgs = splitSysex(bytes);
  const p = { ...M.emptyPattern({ ppq: 96, bars: 1, parts: [{ key: 'R', label: 'R', kind: 'drum', channel: 9 }] }), events: [{ part: 'R', tick: 0, note: 36, vel: 100, gate: 10 }] };
  const smf = M.patternToSmf(p, { sysex: GK.kitFileMessages(def.groove.drumKits, { bytes }), sysexName: 'Kit Filed' });
  assert.deepEqual(smfSysex(smf.bytes).map((m) => Array.from(m)), msgs.map((m) => Array.from(m)), 'the kit\'s messages, in order');
  assert.ok(KIT.kitFromMessages(smfSysex(smf.bytes)), 'a DAW playing it (or the editor opening it) gets the kit');
  const song = M.songToSmf({ steps: [{ pattern: 1, repeats: 2 }] }, () => p, { sysex: msgs });
  assert.equal(smfSysex(song.bytes).length, msgs.length);
  // the Branch Library splits a kit's SysEx as one item of its own kind; the Head Library import makes a drum-kit patch
  const items = def.libraryItems(msgs);
  assert.deepEqual(items.map((it) => [it.kind, it.name, it.label]), [['drum-kit', 'Filed', 'Drum kit (House Set (HU5))']]);
  const { patches } = await importSysex(msgs, { file: 'Filed.syx', hint: 'roland-mc303', device: 'roland-mc303' });
  assert.deepEqual(patches.map((x) => [x.kind, x.name, x.settings['Drum kit']['Rhythm set']]), [['drum-kit', 'Filed', 'House Set (HU5)']]);
  assert.match(patches[0].notes, /House Set, MAP1: 1 value/);
  // the Branch Library's file kind: import, rename (the name inside follows)
  const fk = def.files.find((f) => f.kind === 'drum-kit');
  assert.deepEqual(fk.identify(bytes, 'x.syx').name, 'Filed');
  assert.equal(fk.identify(Uint8Array.from([0xf0, 0x7e, 0x10, 6, 1, 0xf7]), 'x.syx'), null);
  const r = fk.rename(bytes, 'A much longer name');
  assert.equal(r.name, 'A much longe', 'the 12 characters of the MC-303 drum map name');
  assert.equal(KIT.kitFromMessages(splitSysex(r.bytes)).name, 'A much longe');
  // other dumps are split as before
  assert.ok(def.libraryItems([dt1([0, 3], 0x10, [0, 0x40, 0x19, 0x19], [100])])[0].object === 'parts');
});

test('the Pattern page: a user pattern\'s Kit list attaches a kit and sends it; choosing a pattern with a kit sends it', async () => {
  const d = device();
  onSet(d, JUNGLE);
  d.g.on = d.g.on.bind(d.g);
  const v = KIT.setMap(JUNGLE.n);
  v[128 + 40] = 3;
  const id = await GK.saveKit(d.g, { name: 'Forty', bytes: KIT.kitBytes(KIT.makeKit({ name: 'Forty', set: JUNGLE.n, values: v })) });
  const { view } = await import('../js/devices/generic/views/groove-pattern.js');
  const root = document.createElement('div');
  const page = view(root, d.g, def);
  await settle(6);
  const kitSel = () => root.findAll((e) => e.tagName === 'LABEL' && e.classList.contains('groove-kit'))[0]?.findAll((e) => e.tagName === 'SELECT')[0];
  assert.ok(kitSel(), 'the Kit list beside the pattern picker (U-01)');
  assert.deepEqual(kitSel().childNodes.map((o) => o.textContent), ['No kit', 'Forty · Jungle Set (JGL)']);
  d.sent.length = 0;
  change(kitSel(), String(id));
  await settle(8);
  assert.deepEqual((await GK.kitFor(d.g, 'pat:0'))?.name, 'Forty');
  assert.ok(d.sent.some((m) => isTone(m)) && simMap(d.sim)[128 + 40] === 3, 'attached: sent');
  // the unit reloads its set; another slot, then U-01 again: its kit is sent
  d.sim.handle(Uint8Array.from(dt1([0, 3], 0x10, [0, 0x40, 0x19, 0], [0x40, JUNGLE.pc - 1])));
  const slot = root.findAll((e) => e.tagName === 'SELECT' && e.childNodes.some((o) => o.textContent === 'U-02'))[0];
  change(slot, '1');
  await settle(6);
  assert.equal(simMap(d.sim)[128 + 40], KIT.setMap(JUNGLE.n)[128 + 40], 'U-02 has no kit: nothing sent');
  change(slot, '0');
  await settle(8);
  assert.equal(simMap(d.sim)[128 + 40], 3, 'U-01 chosen: its kit sent');
  page.destroy();
});
