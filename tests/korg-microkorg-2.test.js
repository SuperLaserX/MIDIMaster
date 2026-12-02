// Korg microKORG 2 (korg-microkorg-2.js). Its OS is encrypted, so nothing runs the unit's own receiver: the editor is
// checked against Korg's documents and against the simulator, which does what they document. When the git-ignored
// re/microkorg2 files are present the checks also read Korg's MIDI implementation (the lists T-1 to T-16, Tables 1-7)
// and the 256 factory programs Korg's Sound Librarian carries.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';
import def, * as M from '../js/devices/defs/korg-microkorg-2.js';
import S from '../js/devices/defs/korg-microkorg-s.js';
import XL from '../js/devices/defs/korg-microkorg-xl.js';
import { deviceFamily } from '../js/devices/families.js';
import { getDevice } from '../js/devices/registry.js';

const MIDIIMP = 're/microkorg2/dl/microKORG2_MIDIimp.txt';
const FACTORY = 're/microkorg2/lib/res/z2';
const ctx = { deviceId: 0, channel: 0 };
const prog = def.objects.find((o) => o.key === 'program');
const glob = def.objects.find((o) => o.key === 'global');
const u8 = (m) => Uint8Array.from(m);
const P = (key) => M._test.BY_KEY.get(key);
const view = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d) } : p);

function simApi(sim, data) {
  const client = {
    s: { timeout: 50, bytesPerSecond: 1e9 },
    request: async (bytes, { match }) => {
      const r = (sim.handle(u8(bytes)) || []).map(u8).find((x) => match(null, x));
      if (!r) throw new Error('no answer');
      return { raw: r };
    },
  };
  const api = { g: { client }, ctx, data, setData: (d) => { api.data = d; } };
  return api;
}
const factory = () => (existsSync(`${FACTORY}/Prog_000.prog_bin`)
  ? Array.from({ length: 256 }, (_, i) => u8(readFileSync(`${FACTORY}/Prog_${String(i).padStart(3, '0')}.prog_bin`)))
  : null);

test('microKORG 2: identity 71 01 / 01 00, model ID 00 01 71, the message sizes of OS 1.x and OS 2.x', () => {
  M._test.unitState.v1 = false;
  const id = u8([0xf0, 0x7e, 0x00, 0x06, 0x02, 0x42, 0x71, 0x01, 0x01, 0x00, 0x02, 0x00, 0x02, 0x00, 0xf7]);
  assert.ok(def.identity(id));
  assert.equal(def.describeIdentity(id), 'Korg microKORG 2 (OS 2.0.2)');
  for (const other of [S, XL]) { assert.equal(other.identity(id), false); assert.equal(other.describeIdentity(id), null); }
  assert.deepEqual(M.msg.programRequest(ctx), [0xf0, 0x42, 0x30, 0x00, 0x01, 0x71, 0x10, 0xf7]);
  assert.deepEqual(M.msg.oneProgramRequest({ deviceId: 3 }, 200), [0xf0, 0x42, 0x33, 0x00, 0x01, 0x71, 0x1c, 72, 1, 0xf7]);
  assert.deepEqual(M.msg.globalRequest(ctx).slice(6), [0x0e, 0xf7]);
  assert.deepEqual(M.msg.writeProgram(ctx, 255), [0xf0, 0x42, 0x30, 0x00, 0x01, 0x71, 0x11, 0x7f, 0x01, 0xf7]);
  // OS 2.x: 1412 bytes packed into 1614 (Sound Librarian 1.1.0: 0x656 / 0x658 bytes), the global 96 into 110
  const d = M.initProgram();
  assert.equal(d.length, 1412);
  assert.equal(M.msg.program(ctx, d).length, 1622);
  assert.equal(M.msg.oneProgram(ctx, 7, d).length, 1624);
  assert.equal(M.msg.global(ctx, M.initGlobal()).length, 118);
  // OS 1.x (MIDI implementation NOTE 1: 1324 -> 1514; Sound Librarian 1.0.2: 0x5f2 / 0x5f4)
  M._test.unitState.v1 = true;
  assert.equal(M.msg.program(ctx, d).length, 1522);
  assert.equal(M.msg.oneProgram(ctx, 7, d).length, 1524);
  M._test.unitState.v1 = false;
  const own = u8(M.msg.program(ctx, d));
  assert.ok(def.recognise(own) && !S.recognise(own) && !XL.recognise(own));
  assert.ok(def.isRequest(u8(M.msg.oneProgramRequest(ctx, 1))));
  assert.equal(def.describe(u8(M.msg.oneProgramRequest(ctx, 130))), 'microKORG 2 program request F.A3');
  // registered: catalog entry, definition, front page family (virtual analog)
  const e = getDevice('korg-microkorg-2');
  assert.ok(e?.hasDef);
  assert.equal(e.model, 'microKORG 2');
  assert.equal(deviceFamily({ id: e.id, type: e.type }), 'va');
  assert.deepEqual(e.archives, ['korg/microKORG 2/microkorg2_system_update_v2_0_2.zip']);
});

test('microKORG 2: programs C.A1-U.H8, bank select 00 / bank and program change 0-63', () => {
  assert.equal(M.progLabel(0), 'C.A1');
  assert.equal(M.progLabel(63), 'C.H8');
  assert.equal(M.progLabel(64 + 8 * 4 + 2), 'M.E3');
  assert.equal(M.progLabel(255), 'U.H8');
  assert.deepEqual(M.programChange({ deviceId: 2 }, 200), [[0xb2, 0x00, 0x00], [0xb2, 0x20, 3], [0xc2, 8]]);
  assert.equal(prog.slots.banks.length, 4);
  assert.equal(prog.slots.count, 64);
  assert.equal(prog.slots.slotLabel(2, 63), 'F.H8');
  // Store: one 4C into that memory, as Korg's Sound Librarian writes a program
  const out = prog.slots.store(3, 5, ctx, M.initProgram());
  assert.equal(out.length, 1);
  assert.equal(out[0][6], 0x4c);
  assert.equal(out[0][7] | (out[0][8] << 7), 197);
});

test('microKORG 2: every parameter is one 16-bit word of the 1324 bytes of Table 1, no two the same', () => {
  const seen = new Map();
  for (const p of M.PROGRAM) {
    assert.equal(p.size, 2, p.key);
    assert.ok(p.littleEndian, p.key);
    assert.equal(p.offset % 2, 0, p.key);
    assert.ok(p.offset >= 24 && p.offset < 1324, `${p.key} at ${p.offset}`);
    assert.ok(!seen.has(p.offset), `${p.key} and ${seen.get(p.offset)} at ${p.offset}`);
    seen.set(p.offset, p.key);
  }
  // Table 1 / 2 / 3 positions (NOTE 3), as named in the MIDI implementation
  const at = { timbremode: 24, octave: 26, color: 36, knob1: 42, knob5: 74, arp_tempo: 808, arp_on: 810, arp_laststep: 828, arp_step1: 840, arp_step8: 854,
    t1_level: 104, t1_pbrange: 136, t1_osc1_wave: 144, t1_osc2_wave: 168, t1_osc3_wave: 192, t1_noise_type: 216, t1_flt_type: 232, t1_feg_int: 256,
    t1_aeg_vel: 274, t1_lfo1_wave: 280, t1_lfo2_delay: 316, t1_p1_on: 328, t1_p6_int: 416, t2_level: 456, t2_p6_int: 768,
    voc_scalekbd: 856, voc_vocoder: 872, voc_lvl1: 888, voc_pan16: 950, voc_fmt16: 982, voc_hardtune: 984, voc_harmonizer: 1000, voc_hm_delay: 1012,
    voc_pitch1_natural: 1052, voc_pitch2_chromatic: 1082, mod_on: 1100, mod_type: 1102, delay_type: 1166, reverb_type: 1230,
    route_mic: 1292, route_t1: 1294, route_t2: 1296, eq_on: 1308, eq_lowfreq: 1310, eq_highfreq: 1312, eq_feedback: 1318 };
  for (const [k, o] of Object.entries(at)) assert.equal(P(k)?.offset, o, k);
  // what the factory programs show against Tables 4-6 (docs/devices/korg-microkorg-2.md)
  assert.equal(P('voc_reso').offset, 856 + 24);
  assert.equal(P('voc_efsens').offset, 856 + 26);
  assert.equal(P('delay_time').offset, 1164 + 18);
  assert.equal(P('delay_synctime').offset, 1164 + 32);
  assert.equal(P('mod_syncspeed').offset, 1100 + 32);
  assert.deepEqual(M._test.KNOB_SLOT, [14, 16, 18, 20, 22, 24, 26, 28, 30]);
});

test('microKORG 2: the lists equal the MIDI implementation (T-1 to T-16)', { skip: !existsSync(MIDIIMP) && 'MIDI implementation not in re/' }, () => {
  const t = readFileSync(MIDIIMP, 'latin1').replace(/\r/g, '');
  // the list definitions after Table 7: "\n *T-n :" up to the next one (Table 1 also says "*T-1" in its rows)
  const block = (name) => {
    const at = t.search(new RegExp(`\\n \\*${name} ?:`));
    const end = t.indexOf('\n *T-', at + 5);
    return t.slice(t.indexOf(':', at) + 1, end < 0 ? undefined : end);
  };
  const entries = (s) => {
    const out = new Map();
    for (const m of s.matchAll(/(-?\d+):\s+(.+?)(?=\s{2,}-?\d+:|\n|$)/g)) out.set(+m[1], m[2].trim());
    return out;
  };
  // T-1: 0-145 (the list numbers Timbre2 Filter Type 70 instead of 80; 70 is Timbre2 OSC2 FineTune)
  const t1 = entries(block('T-1'));
  assert.equal(t1.get(70), 'Timbre2 Filter Type');
  t1.set(70, 'Timbre2 OSC2 FineTune');
  t1.set(80, 'Timbre2 Filter Type');
  const norm = (s) => s.replace(/\s+/g, ' ').toLowerCase();
  assert.equal(M.ASSIGN.length, 146);
  for (let i = 0; i < 146; i++) assert.equal(norm(M.ASSIGN[i]), norm(t1.get(i)), `T-1 ${i}`);
  const t2 = entries(block('T-2'));
  M.ARP_TYPES.forEach((n, i) => assert.equal(norm(n).replace(' ', ''), norm(t2.get(i)), `T-2 ${i}`));
  const t4 = entries(block('T-4'));
  M.EQ_LOW.forEach((v, i) => assert.equal(`${v}Hz`, t4.get(i), `T-4 ${i}`));
  const t5 = entries(block('T-5'));
  M.EQ_HIGH.forEach((v, i) => assert.equal(`${(v / 10).toFixed(1)}kHz`, t5.get(i), `T-5 ${i}`));
  const t6 = entries(block('T-6'));
  for (let v = -63; v <= 63; v++) assert.equal(M.keytrackText(v), t6.get(v).replace(/\s/g, ''), `T-6 ${v}`);
  const t7 = entries(block('T-7'));
  assert.equal(M.PATCH_SOURCES.length, t7.size);
  M.PATCH_SOURCES.forEach((n, i) => assert.equal(n.replace(/\s/g, '').replace('LFO', 'LFO'), t7.get(i).replace(/\s/g, ''), `T-7 ${i}`));
  const t8 = entries(block('T-8'));
  assert.equal(M.PATCH_DESTS.length, t8.size);
  const t9 = entries(block('T-9'));
  M.SCALE_TYPES.forEach((n, i) => assert.equal(n, t9.get(i), `T-9 ${i}`));
  // T-10 .. T-16 (fixing the typos 13 '^-1' of T-16 and '}+1 Oct' of T-15)
  const lists = { 'T-10': 'Natural', 'T-11': 'Penta', 'T-12': 'Blues', 'T-13': 'Raga', 'T-14': 'Fourths', 'T-15': 'Fifths', 'T-16': 'Chromatic' };
  for (const [name, key] of Object.entries(lists)) {
    const e = entries(block(name));
    if (name === 'T-16') e.set(13, '^-11');
    const mine = M.HARMONY[key];
    assert.equal(mine.length, e.size, name);
    mine.forEach((s, i) => assert.equal(s, e.get(i).replace('}', ''), `${name} ${i}`));
  }
});

test('microKORG 2: the 256 factory programs decode with every shown value in range', { skip: !factory() && 'factory programs not in re/' }, () => {
  const all = factory();
  const names = all.map((d) => M.nameOf(M.toProgram(d)));
  assert.equal(names[0], 'SynthWaves');
  assert.equal(names[47], 'Techno-Pop Voco KBD'); // 19 characters
  assert.equal(names[255], 'Init Program');
  let shown = 0;
  for (const raw of all) {
    assert.equal(raw.length, M.PROGRAM_SIZE_V1);
    const d = M.toProgram(raw);
    assert.ok(!M.isV2(d), 'factory programs are OS 1.x data');
    for (const p0 of M.PROGRAM) {
      const p = view(p0, d);
      if (p.hidden) continue;
      const v = readParam(d, p);
      const r = paramRange(p);
      assert.ok(v >= r.min && v <= r.max, `${M.nameOf(d)} ${p.key} ${v}`);
      if (p.options) assert.ok(p.options.some(([x]) => x === v), `${M.nameOf(d)} ${p.key} ${v} has a name`);
      shown++;
    }
    // the synced DELAY time (+32) and the MOD knob slots hold panel values
    assert.ok(M._test.word(d, 1196) >= 0 && M._test.word(d, 1196) <= 14);
    // the editor never changes what it does not show: a program read and sent again is the same bytes
    assert.deepEqual(u8(M._test.dumpData(u8(M.msg.program(ctx, d)))), d);
  }
  assert.ok(shown > 256 * 250);
  // the first program as Korg's Voice Name List and Owner's Manual describe it: Dual, Stereo delay (OS 1.x 10 = PingPong)
  const d = M.toProgram(all[0]);
  assert.equal(readParam(d, P('timbremode')), 1);
  assert.equal(view(P('delay_type'), d).options.find(([v]) => v === readParam(d, P('delay_type')))[1], 'PingPong');
  assert.equal(readParam(d, P('arp_tempo')), 120);
  // the Init Program of the editor is the factory one of the USER bank
  assert.deepEqual(M.initProgram().subarray(0, 1324), all[192]);
});

test('microKORG 2: effect types in OS 1.x and OS 2.x numbers (the two Sound Librarians)', () => {
  const v1 = M.initProgram();
  assert.equal(M.isV2(v1), false);
  // shown in OS 2.x numbers, stored in the program's own
  assert.equal(readParam(v1, P('delay_type')), 10); // Stereo (stored 9)
  assert.equal(readParam(v1, P('reverb_type')), 17); // Hall (stored 15)
  assert.equal(M._test.word(v1, 1166), 9);
  writeParam(v1, P('delay_type'), 15); // LoRes
  assert.equal(M._test.word(v1, 1166), 14);
  writeParam(v1, P('reverb_type'), 23); // User: not in OS 1.x, Hall instead
  assert.equal(M._test.word(v1, 1230), 15);
  assert.ok(!view(P('mod_type'), v1).options.some(([, n]) => n === 'User'));
  // an OS 2.x program (its 88 bytes after 1323 not all zero, or its first word 2 or more) keeps OS 2.x numbers
  const v2 = M.initProgram();
  v2[1324 + 30] = 127;
  assert.ok(M.isV2(v2));
  M._test.setWord(v2, 1166, 16);
  assert.equal(view(P('delay_type'), v2).options.find(([v]) => v === readParam(v2, P('delay_type')))[1], 'User');
  writeParam(v2, P('mod_type'), 9);
  assert.equal(M._test.word(v2, 1102), 9);
  // to an OS 1.x unit: 1324 bytes, the types moved back (User to the first type)
  M._test.unitState.v1 = true;
  const back = M._test.dumpData(u8(M.msg.program(ctx, v2)));
  M._test.unitState.v1 = false;
  assert.equal(back.length, 1324);
  assert.equal(M._test.word(back, 1166), 9);
  assert.equal(M._test.word(back, 1102), 0);
  // a MOD type change keeps the knob slots in the new type's ranges
  const d = M.initProgram();
  M._test.setWord(d, 1100 + 20, 100);
  writeParam(d, P('mod_type'), 6); // Comp: Output -24..6 dB
  assert.equal(M._test.word(d, 1120), 6);
  const comp = view(P('mod_s4'), d);
  assert.equal(comp.label, 'Output');
  assert.equal(view(P('mod_s5'), d).hidden, true);
  assert.equal(view(P('mod_syncspeed'), d).hidden, true);
  writeParam(d, P('mod_type'), 4);
  assert.ok(!view(P('mod_syncspeed'), d).hidden);
  assert.equal(view(P('delay_p'), d).hidden, true); // Stereo delay: no knob 2 parameter
});

test('microKORG 2: read, store, play and the favorites through the simulator', async () => {
  M._test.unitState.v1 = false;
  const sim = def.simulate();
  const api = simApi(sim, M.initGlobal());
  const edit = await prog.fetch(api);
  assert.equal(edit.length, 1412);
  assert.equal(M.nameOf(edit), 'Program C.A1');
  const one = await prog.slots.fetch(api, 2, 9);
  assert.equal(M.nameOf(one), 'Program F.B2');
  // Store: the 4C goes into that memory (answer 23)
  const d = M.setName(M.initProgram(), 'Stored Here');
  const [m] = prog.slots.store(1, 3, ctx, d).map(u8);
  assert.equal(M._test.fn(u8(sim.handle(m)[0])), 0x23);
  assert.equal(M.nameOf(sim.programs[67]), 'Stored Here');
  // Play: bank select and program change load the edit buffer
  for (const x of prog.slots.recall(1, 3, ctx)) sim.handle(u8(x));
  assert.equal(M.nameOf(sim.state.edit), 'Stored Here');
  // a live edit sends the whole program to the edit buffer
  const p = P('t1_flt_cutoff');
  writeParam(d, p, 33);
  const live = u8(prog.sendParam(p, 33, d, ctx));
  assert.equal(M._test.fn(u8(sim.handle(live)[0])), 0x23);
  assert.equal(readParam(sim.state.edit, p), 33);
  // the global: favorites written as the Sound Librarian does, the other 88 bytes as the unit has them
  sim.glob[3] = 0x55; sim.glob[95] = 0x2a;
  const g = await glob.fetch(api);
  assert.equal(g.length, 96);
  const mine = Uint8Array.from(g);
  mine[64] = 5; mine[71] = 250; mine[3] = 0; // byte 3 is not the editor's
  api.data = mine;
  await glob.actions[0].run(api);
  assert.equal(sim.glob[64], 5);
  assert.equal(sim.glob[71], 250);
  assert.equal(sim.glob[3], 0x55);
  assert.equal(sim.glob[95], 0x2a);
  assert.equal(api.data[71], 250);
  assert.equal(glob.params.find((q) => q.key === 'fav8').options.find(([v]) => v === 250)[1], 'U.H3');
  // an OS 1.x unit's 1324-byte dump is read and the editor answers in that size
  const v1 = M.initProgram().subarray(0, 1324);
  const dump = u8([0xf0, 0x42, 0x30, 0x00, 0x01, 0x71, 0x40, ...M.pack(v1), 0xf7]);
  const api1 = simApi({ handle: () => [dump] });
  const got = await prog.fetch(api1);
  assert.equal(got.length, 1412);
  assert.equal(M._test.unitState.v1, true);
  assert.equal(M.msg.program(ctx, got).length, 1522);
  M._test.unitState.v1 = false;
});

test('microKORG 2: complete dump, Branch Library items and the send-back hooks', () => {
  M._test.unitState.v1 = false;
  assert.equal(def.fullDump.length, 258);
  const sim = def.simulate();
  const msgs = [];
  for (const step of def.fullDump) {
    const bytes = step.bytes ? step.bytes(ctx) : def.requests.find((r) => r.label === step.request).bytes(ctx);
    const r = sim.handle(u8(bytes)).map(u8);
    assert.ok(r.some((x) => step.accept(x)), step.label || step.request);
    msgs.push(...r);
  }
  const items = def.libraryItems(msgs, ctx);
  assert.equal(items.filter((i) => i.object === 'program' && i.single).length, 256);
  assert.equal(items.filter((i) => i.object === 'global').length, 1);
  assert.equal(items.at(-1).label, 'Program (edit buffer)');
  // sending back: answers and requests skipped, dumps wait for 23, another channel rewritten
  assert.match(def.skipOnSend(u8(M.msg.programRequest(ctx))), /requests/);
  assert.match(def.skipOnSend(u8([0xf0, 0x42, 0x30, 0x00, 0x01, 0x71, 0x23, 0xf7])), /answers/);
  assert.equal(def.skipOnSend(msgs[1]), null);
  const w = def.awaitOnSend(msgs[1]);
  assert.ok(w.ok(u8([0xf0, 0x42, 0x30, 0x00, 0x01, 0x71, 0x23, 0xf7])));
  const other = Uint8Array.from(msgs[1]); other[2] = 0x35;
  assert.equal(def.rewriteOnSend(other, ctx)[0][2], 0x30);
  assert.deepEqual(prog.fromSyx([msgs[0]]), sim.state.edit);
});

test('microKORG 2: translator (shared model) and the MIDI channels page', () => {
  const d = M.setName(M.initProgram(), 'Round Trip');
  writeParam(d, P('t1_flt_cutoff'), 77);
  writeParam(d, P('timbremode'), 1);
  const c = prog.toCommon(d);
  assert.equal(c.name, 'Round Trip');
  assert.equal(c.keyMode, 'dual');
  assert.equal(c.layers.length, 1);
  assert.ok(Math.abs(c.filter.cutoff - 77 / 127) < 1e-9);
  const back = prog.fromCommon(c);
  assert.deepEqual(back.data, d);
  // a patch from another synth: the shared parameters into the Init Program
  const foreign = { model: 1, kind: 'patch', name: 'Elsewhere', osc: [{ wave: 'square', coarse: 12 }], filter: { type: 'hpf', cutoff: 0.5, resonance: 0.25 }, amp: { env: { attack: 0, decay: 0.5, sustain: 1, release: 0.2 } } };
  const r = prog.fromCommon(foreign);
  assert.equal(M.nameOf(r.data), 'Elsewhere');
  assert.equal(readParam(r.data, P('t1_osc1_wave')), 1);
  assert.equal(readParam(r.data, P('t1_osc1_semi')), 12);
  assert.equal(readParam(r.data, P('t1_flt_type')), 96);
  assert.equal(readParam(r.data, P('t1_aeg_s')), 127);
  // MIDI channels page: each column names a parameter of each timbre
  const m = prog.multi;
  for (let i = 0; i < m.count; i++) for (const col of m.columns) for (const label of col.params) assert.ok(prog.params.some((p) => p.section === m.section(i) && p.label === label), `${i} ${label}`);
  assert.equal(m.on(1, M.initProgram()), false);
  assert.equal(m.on(1, d), true);
});

test('microKORG 2: USB and MIDI carry the same messages (Routing USB+MIDI for DIN)', () => {
  const usb = def.link({ input: 'microKORG2', output: 'microKORG2' });
  assert.equal(usb.key, 'usb');
  const din = def.link({ input: 'UM-ONE', output: 'UM-ONE' });
  assert.equal(din.key, 'din');
  assert.deepEqual(usb.can, din.can);
  assert.match(din.note, /USB\+MIDI/);
});
