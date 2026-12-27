// Boss GT-10: parameters, the chain with channel B, FX by type, assigns, messages, memories, quick settings, system settings, translator,
// demo unit. Against the unit's own OS in an emulator: tests/boss-gt10-emu.test.js.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { identityTakes } from '../js/devices/identify.js';
import { installFakeDom } from './helpers/fakedom.js';
import { tools, hex } from './helpers/gt100-checks.js';
import { readParam, writeParam, formatParam, paramRange } from '../js/core/model/memmap.js';
import def, { P, T as TR, patchName, _test as T } from '../js/devices/defs/boss-gt10.js';
import * as D from '../js/devices/defs/boss-gt10-data.js';

let restore; before(() => { restore = installFakeDom(); }); after(() => restore?.());
const { patch, system, quick } = T, { K, S, view, get, set, show, shown, rig, ctx, U8, range } = tools(def, P);
const el = (l) => D.CHAIN.indexOf(l), sum = (a) => a.reduce((x, y) => x + y, 0);

test('GT-10: every parameter writes, reads and shows a text; none lies on another', () => {
  assert.equal(P.SIZE, 0x623); assert.equal(P.SYSTEM_SIZE, 0x74b); assert.equal(P.QUICK_SIZE, 0x623 + 600);
  for (const p of [...P.PARAMS, ...P.SYSTEM_PARAMS]) {
    if (/_(group|target_min|target_max)$|^chain_/.test(p.key) || (/^map/.test(p.key) && p.offset % 64)) continue;
    const { min, max } = paramRange(p); assert.ok(p.default >= min && p.default <= max, `${p.key} default ${p.default}`);
    for (const v of p.options ? p.options.map(([x]) => x) : [min, max, (min + max) >> 1]) { const d = P.SYSTEM_PARAMS.includes(p) ? P.initSystem() : P.blank(); writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} ${v}`); const t = formatParam(p, v); assert.ok(t && !/undefined|NaN|[\x00-\x1f]/.test(t), `${p.key} ${v} ${t}`); if (p.parse) assert.equal(p.parse(t), v, `${p.key} ${t}`); }
  }
  for (const l of [P.PARAMS, P.SYSTEM_PARAMS]) { const seen = new Set(); for (const p of l) { if (/^chain_|_group$/.test(p.key)) continue; for (let i = 0; i < (p.size ?? 1); i++) { assert.ok(!seen.has(p.offset + i), p.key); seen.add(p.offset + i); } } }
  assert.equal(hex(P.fit(P.blank())), hex(P.blank())); assert.equal(hex(P.fitSystem(P.initSystem())), hex(P.initSystem())); assert.equal(hex(P.fitQuick(P.blankQuick())), hex(P.blankQuick()));
  for (const [l, secs] of [[P.PARAMS, P.SECTIONS], [P.SYSTEM_PARAMS, P.SYSTEM_SECTIONS], [P.QUICK_PARAMS, P.QUICK_SECTIONS]]) assert.ok(l.every((p) => secs.some((s) => s.key === p.section)));
});

test('GT-10: only the settings of the chosen type show, no two with one name', () => {
  for (const f of P.FX) f.kinds.forEach((kind, k) => { const d = set(P.blank(), `${f.key}_type`, k), l = P.PARAMS.filter((p) => new RegExp(`^${f.key}_(?!on$|type$)`).test(p.key) && !view(p, d).hidden).map((p) => `${p.group}/${p.label}`); assert.equal(new Set(l).size, l.length, kind); assert.ok(l.length > 1, kind); });
  const d = P.blank(); assert.deepEqual(shown(d, /^comp_/), ['On', 'Type', 'Sustain', 'Attack', 'Tone', 'Level']); set(d, 'comp_type', 1); assert.deepEqual(shown(d, /^comp_/), ['On', 'Type', 'Threshold', 'Release', 'Tone', 'Level']);
  assert.equal(shown(d, /^od_custom/).length, 0); set(d, 'od_type', 25); assert.equal(show(d, 'od_type'), 'CUSTOM'); assert.equal(shown(d, /^od_custom/).length, 5);
  set(d, 'pre_a_type', 39); assert.equal(show(d, 'pre_a_type'), 'CUSTOM'); assert.equal(shown(d, /^pre_a_custom/).length, 7); assert.equal(shown(d, /^pre_b_custom/).length, 0); set(d, 'pre_b_speaker_type', 9); assert.equal(shown(d, /^pre_b_(speaker_(size|colour)|speakers|cabinet)/).length, 5);
  set(d, 'fx1_type', 20); set(d, 'fx1_feedbacker_mode', 1); assert.deepEqual(shown(d, /^fx1_feedbacker/), ['Mode', 'Feedback level']);
  set(d, 'fx1_type', 17); assert.equal(shown(d, /^fx1_auto_riff_phrase_/).length, 0); set(d, 'fx1_auto_riff_phrase', 30); assert.equal(shown(d, /^fx1_auto_riff_phrase_/).length, 192); assert.deepEqual([24, 31, 49, 50].map((v) => formatParam(K('fx1_auto_riff_phrase_c_step_1'), v)), ['0 (C)', '+7 (G)', 'Pause', 'End']);
  set(d, 'fx2_type', 16); set(d, 'fx2_harmonist_hr1_harmony', 29); assert.equal(shown(d, /^fx2_harmonist_hr1_[a-g]s?b?$/).length, 12);
  assert.deepEqual([0, 1, 3, 9, 10].map((t) => shown(set(d, 'dly_type', t), /^dly_/).length), [7, 8, 12, 11, 9]); assert.equal(K('dly_delay_time').parse('BPM 1/4'), 3407);
  assert.deepEqual([0, 1, 3].map((t) => shown(set(d, 'div_mode', t), /^div_/).join()), ['Mode,CH select', 'Mode,Channel delay', 'Mode,Dynamic sens']);
});

test('GT-10: the chain: the 18 bytes of the unit as 19 places with the start of channel B', () => {
  const d = P.blank(); assert.deepEqual(P.chainOf(d), D.CHAIN_ORDER); assert.ok(P.validChain(D.CHAIN_ORDER));
  const names = () => P.chainShown(d).map((e) => D.CHAIN[e]).join(' '); assert.match(names(), /DIVIDER PREAMP A NS1 CHANNEL B PREAMP B NS2 MIXER/);
  const m = names().split(' ').indexOf('MIXER'); set(d, 'chain_delay', P.chainShown(d).indexOf(el('PREAMP B'))); assert.match(names(), /CHANNEL B DELAY PREAMP B/); assert.ok(P.chainOf(d).includes(7 + 64)); assert.equal(m > 0, true);
  set(d, 'chain_delay', 0); assert.equal(P.chainOf(d)[0], 7); const keep = hex(d); set(d, 'chain_preamp_a', 0); assert.equal(hex(d), keep, 'the preamp stays in its channel'); set(d, 'chain_channel_b', 18); assert.equal(hex(d), keep);
  for (const e of range(19)) for (const i of P.placesFor(P.chainOf(d), e)) { const c = P.moved(P.chainOf(d), e, i); assert.ok(P.validChain(c)); assert.equal(P.chainShown(U8([...d.slice(0, P.CHAIN), ...c, ...d.slice(P.CHAIN + 18)]))[i], e); }
  assert.ok(!P.validChain([...D.CHAIN_ORDER].reverse())); d.fill(3, P.CHAIN, P.CHAIN + 18); assert.deepEqual(P.chainOf(P.fit(d)), D.CHAIN_ORDER);
  const msg = K('chain_delay').send(0, ctx(), P.blank()); assert.equal(msg.length, 18 + 13); assert.deepEqual(msg.slice(7, 11), [0x60, 0, 11, 0]); assert.ok(patch.groupInfo.Place.draw({ data: P.blank() }));
});

test('GT-10: assigns: 619 targets, a new one takes its whole range', () => {
  assert.equal(P.TARGETS.length, 619); const d = P.blank(); assert.equal(new Set(P.TARGETS.map((t) => `${t.category}: ${t.label}`)).size, 619, 'every target has its own name');
  for (const t of range(619)) { set(d, 'as1_target', t ? 0 : 1); set(d, 'as1_target', t); const [, , lo, hi] = P.TARGETS[t].row; assert.deepEqual([get(d, 'as1_target_min'), get(d, 'as1_target_max')], [lo, hi]); assert.ok(!/undefined/.test(show(d, 'as1_target_max') + show(d, 'as1_target')), t); }
  assert.deepEqual([0, 8, 601, 618].map((t) => `${P.TARGETS[t].category}: ${P.TARGETS[t].label}`), ['COMP: On', 'OD/DS: On', 'TUNER: Tuner', 'PATCH: Bank down']);
  d[P.assignAt(0) + 9] = 90; d[P.assignAt(0) + 10] = 20; const f = P.fit(d); assert.deepEqual([get(f, 'as1_active_from'), get(f, 'as1_active_to')], [19, 20]);
});

test('GT-10: messages of at most 242 bytes; files come back; what a file may not send', () => {
  const d = T.demoPatch(5), m = T.patchMessages(d, ctx()), s = P.initSystem(), sm = T.systemMessages(s, ctx()), q = T.demoQuick(3), qm = T.quickMessages(q, ctx(), 4); assert.ok([...m, ...sm, ...qm].every((x) => x.length <= 242 + 13));
  assert.equal(hex(patch.fromSyx(m.map(U8))), hex(d)); assert.equal(patch.fromSyx(m.slice(1).map(U8)), null, 'incomplete'); assert.equal(hex(system.fromSyx(sm.map(U8))), hex(s)); assert.equal(hex(quick.fromSyx(qm.map(U8))), hex(q)); assert.equal(quick.fromSyx(qm.slice(1).map(U8)), null);
  for (const x of [...m, ...sm, ...qm]) { assert.ok(def.recognise(U8(x))); assert.equal(def.skipOnSend(U8(x)), null); assert.match(def.describe(U8(x)), /^GT-10 (?!.*undefined)/); }
  assert.ok(P.PARAMS.filter((p) => p.send).every((p) => def.recognise(U8(p.send(0, ctx(), d))))); assert.ok(quick.params.every((p) => !p.send));
  assert.deepEqual([...patch.slots.store(0, 3, ctx(), d), ...qm].map((x) => def.gapAfter(U8(x))).filter((x) => x), [500, 1500]);
  const { sim } = rig(), clear = U8([0xf0, 0x41, 0, 0, 0, 0x2f, 0x12, 0x71, 0, 3, 0, 0, 5, 7, 0xf7]); assert.match(def.skipOnSend(clear), /empty/); const preset = sim.handle(U8(def.fullDump.at(-21).bytes(ctx())))[0]; assert.match(def.skipOnSend(preset), /read only/);
  assert.match(def.describe(U8(patch.slots.recall(1, 0, ctx())[0])), /Choose a patch/); assert.equal(def.skipOnSend(U8(patch.slots.recall(1, 0, ctx())[0])), null); assert.deepEqual(patch.slots.recall(1, 0, ctx())[0].slice(7, 13), [0x71, 0, 0, 0, 1, 0x52]);
});

test('GT-10: memories: names in blocks, Edit selects, Store is read back', async () => {
  const { sim, api, sent, put } = rig(), names = []; await patch.slots.scanBank(api, 0, (i, n) => { names[i] = n; }); assert.equal(names.length, 200); assert.deepEqual([names[1], names[199]], ['CLEAN CHORUS', 'TWO DELAYS 200']); await patch.slots.scanBank(api, 1, (i, n) => { names[i] = n; }); assert.equal(names[199], 'PRESET 200'); assert.equal(sent.length, 0, 'requests only');
  assert.equal(patch.name(await patch.slots.fetch(api, 0, 2)), 'BIG LEAD'); assert.equal(sim.state.number, 2); assert.equal(patch.name(await patch.slots.fetch(api, 1, 5)), 'PRESET 6'); assert.equal(sim.state.number, 215, 'the presets start at 210');
  assert.deepEqual([[0, 0], [0, 199], [1, 0], [1, 199]].map((x) => patch.slots.slotLabel(...x)), ['U01-1', 'U50-4', 'P01-1', 'P50-4']); assert.equal(patchName(4), 'U02-1');
  const d = T.demoPatch(5); set(d, 'fx1_sound_hold_hold', 1); put(patch.slots.store(0, 135, api.ctx, d)); assert.equal(hex(sim.state.user[135]), hex(P.stored(d))); assert.equal(sim.state.user[135][668], 0, 'a hold is not stored'); assert.equal(await patch.slots.stored(api, 0, 135, d), true); assert.equal(await patch.slots.stored(api, 0, 134, d), false);
  assert.ok(sent.every((m) => m[7] === 0x71 && m[8] === 0 && m[9] === 0), 'no other command is sent'); assert.ok(!patch.actions); assert.ok(identityTakes({ sysex: '41' }, def, sim.handle(U8([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]))[0]));
});

test('GT-10: quick settings: ten user memories with names; presets are read only', async () => {
  const { sim, api, put } = rig(), d = await quick.slots.fetch(api, 0, 3); assert.equal(hex(d), hex(sim.state.quick[3])); const f = quick.nameField.find((x) => x.label === 'FX PHASER'); f.set(d, 'MY PHASER'); writeParam(d, K('fx1_phaser_rate'), 12);
  put(quick.slots.store(0, 8, api.ctx, d)); assert.equal(hex(sim.state.quick[8]), hex(d)); assert.equal(await quick.slots.stored(api, 0, 8, d), true); assert.equal(await quick.slots.stored(api, 0, 7, d), false); assert.equal(f.get(await quick.slots.fetch(api, 0, 8)), 'MY PHASER');
  assert.equal(f.get(await quick.slots.fetch(api, 1, 19)), 'PRESET 20'); assert.equal(quick.slots.writable(1), false); assert.equal(quick.nameField.length, 45); assert.equal(new Set(D.QUICK_NAMES.map(([, n]) => n)).size, 45);
  assert.ok(quick.params.every((p) => !/^(fx2|pre_b|chain|name|mst)_/.test(p.key))); assert.equal(quick.slots.slotLabel(0, 9), 'U10');
});

test('GT-10: system settings, category names and program map', async () => {
  const { sim, api, put } = rig(), d = await system.fetch(api); assert.equal(hex(d), hex(P.initSystem())); assert.equal(system.nameField[9].get(d), 'USER 10'); system.nameField[9].set(d, 'MY OWN'); assert.deepEqual(system.nameField[9].send(d, ctx()).slice(7, 11), [0, 0, 2, 0x48]);
  writeParam(d, S('map_300'), 399); writeParam(d, S('sys3b_type'), 39); writeParam(d, S('play_bank_range_to'), 80); writeParam(d, S('play_bank_range_from'), 60); writeParam(d, S('knob_knob_1'), 31); put(system.sendAll.build(d, api.ctx)); assert.equal(hex(sim.state.system), hex(d));
  assert.equal(view(S('play_bank_range_from'), d).options.length, 81); assert.equal(formatParam(S('knob_knob_1'), 31), 'DELAY: Time'); assert.deepEqual(S('map_300').send(0, ctx(), d).slice(7, 11), [0, 2, 5, 88]); assert.deepEqual(S('sys3b_type').send(0, ctx(), d).slice(7, 11), [0, 1, 2, 0x30]);
  const bad = U8(d); writeParam(bad, { ...S('play_bank_range_from'), min: 0 }, 99); assert.ok(readParam(P.fitSystem(bad), S('play_bank_range_from')) <= 80); assert.equal(P.SYSTEM_PARAMS.filter((p) => /^sys/.test(p.key)).length, 6 * 29); assert.equal(sum(P.SYSTEM_KNOWN), 1448);
});

test('GT-10: translator: exact within the unit, the nearest effects from others', () => {
  for (const i of range(8)) { const x = patch.fromCommon(patch.toCommon(T.demoPatch(i))); assert.equal(hex(x.data), hex(T.demoPatch(i))); }
  const from = (effects) => { const { data, report } = patch.fromCommon({ kind: 'effect', name: 'X', effects }); assert.equal(hex(P.fit(data)), hex(data)); return { d: data, c: patch.toCommon(data).effects, report }; };
  for (const type of ['Uni-V', 'Auto pan', 'Tremolo', 'Rotary', 'Flanger', 'Phaser', 'Vibrato', 'Wah', 'Chorus']) assert.equal(from({ modulation: { type, rate: 0.5, depth: 0.5, level: 1 } }).c.modulation?.type, type, type);
  const a = from({ distortion: { type: 'Fuzz', drive: 0.75, level: 1 }, delay: { ms: 3100, feedback: 0.4, level: 0.5 }, reverb: { type: 'Plate', seconds: 2.5, preDelayMs: 30, level: 0.3 }, eq: { bands: [{ kind: 'lowshelf', hz: 100, gain: 5 }, { kind: 'peak', hz: 3000, q: 2, gain: -4 }] } }).c;
  assert.deepEqual([a.distortion.drive, a.delay.ms, a.delay.feedback, a.reverb.seconds, a.reverb.type, a.eq.bands[2].gain, a.eq.bands[2].q], [0.75, 3100, 0.4, 2.5, 'PLATE', -4, 2]); assert.match(a.distortion.type, /FUZZ/);
  const b = from({ pitch: { cents: -730, level: 0.5 }, dynamics: { stages: [{ type: 'compressor' }, { type: 'gate' }] } }); assert.equal(b.c.pitch.cents, -730); assert.deepEqual(b.c.dynamics.stages.map((s) => s.type), ['compressor', 'gate']); assert.match(from({ exciter: { level: 1 } }).report.dropped.join(), /exciter/);
  const amp = from({ distortion: { type: 'STACK CRUNCH', drive: 0.5, level: 1 } }); assert.equal(amp.c.distortion.type, 'STACK CRUNCH'); assert.equal(get(amp.d, 'pre_a_on'), 1); set(amp.d, 'div_ch_select', 1); set(amp.d, 'pre_b_type', 25); assert.equal(patch.toCommon(amp.d).effects.distortion.type, 'R-FIER VINTAGE', 'channel B alone');
});

test('GT-10: demo unit and complete dump', () => {
  const sim = def.simulate(), got = def.fullDump.flatMap((s) => { const b = s.bytes(ctx()), r = (Array.isArray(b[0]) ? b : [b]).flatMap((m) => sim.handle(U8(m))); assert.ok(s.entry && r.length && r.every(s.accept) && s.expect(r), s.label); return r; });
  const items = def.libraryItems(got); assert.equal(items.length, 1 + 400 + 30); assert.deepEqual(items.slice(-1).map((x) => [x.label, x.object]), [['Preset quick settings P20', 'quick']]); assert.equal(items.find((x) => x.label === 'Preset P50-4').name, 'PRESET 200');
});
