// Korg TRITON (korg-triton.js, built by korg-triton-def.js from the TRITON model): what is its own beside the TRITON-Rack
// (tests/korg-triton-rack.test.js): banks, labels and texts, songs and cue lists in the sequencer memory, the moved event
// addresses, its PCG with checksums and its .SNG, against the simulator; its parameters against the OS 2.5.3's own setters
// and effect texts, run in an SH-3 interpreter (re/korg/tn), and its files against Korg's own (both skipped where absent).
// No TRITON here: nothing in this file was checked on a unit.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import { installFakeDom } from './helpers/fakedom.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import def, { _test as T } from '../js/devices/defs/korg-triton.js';
import rack, { _test as RT } from '../js/devices/defs/korg-triton-rack.js';
import { midiFor } from '../js/devices/defs/korg-triton-midi.js';
import { objectsFor } from '../js/devices/defs/korg-triton-objects.js';
import { libraryFor } from '../js/devices/defs/korg-triton-library.js';
import * as SEQ from '../js/devices/defs/korg-triton-seq.js';
import { simFor } from '../js/devices/defs/korg-triton-sim.js';
import { banksFor, TRITON, TRITON_RACK } from '../js/devices/defs/korg-triton-model.js';
import { pcgFor, globalToPcg } from '../js/devices/defs/korg-triton-pcg.js';
import { deviceFamily } from '../js/devices/families.js';
import { loadDef } from '../js/devices/registry.js';

const rp = readParam;
let restore;
before(() => { restore = installFakeDom(); });
after(() => restore?.());

const M = midiFor(TRITON);
const O = objectsFor(TRITON);
const L = libraryFor(TRITON);
const S = { ...SEQ, ...SEQ.seqFor(TRITON) };
const SIM = simFor(TRITON);
const K = banksFor(TRITON);
const { readPcg, writePcg } = pcgFor(TRITON);
const { msg, unit } = M;
const DATA = TRITON.data;
const RE = (f) => new URL(`../re/korg/tn/${f}`, import.meta.url);
const file = (f) => fs.readFileSync(RE(f));
const ctx = { deviceId: 0, channel: 0, data: {}, names: {}, entry: { id: 'korg-triton' } };
const obj = (k) => def.objects.find((o) => o.key === k);
const U = (m) => Uint8Array.from(m);
const bytes = (d) => Array.from(d);
const answer = (sim, m) => { const r = (sim.handle(U(m)) || []).filter((x) => x[0] === 0xf0); return r.length ? r[r.length - 1][4] : null; };
const refusal = (sim, m) => { const r = sim.handle(U(m)); return [r[0][4], r[0][5]]; };
const param = (k, group, label) => T.PARAMS[k].find((p) => p.group === group && p.label === label && !p.spare);
const part = (k, t, label) => T.PARAMS[k].find((p) => p.section === `t${t}` && p.label === label);
const setName = (d, name, at = 0) => { d.set([...name.padEnd(16)].map((c) => c.charCodeAt(0)), at); return d; };
/** A page api over the simulator: requests answered at once, sends handed on. */
function fakeApi(sim) {
  const client = {
    async request(b, { match }) {
      const out = (sim.handle(U(b)) || []).filter((x) => x[0] === 0xf0).map(U);
      const hit = out.find((r) => match(null, r));
      if (!hit) throw new Error('no reply');
      return { raw: hit };
    },
    async send(b) { sim.handle(U(b)); },
    s: { replyBps: 200000, timeout: 100 },
  };
  const g = { client, def, setBusy() {}, objectData: {}, setObjectData(o, d) { g.objectData[o] = d; } };
  return { ctx, g, toast() {}, send: (list) => { for (const m of list) sim.handle(U(m)); } };
}
/** What a page does with one change: the data written, the messages sent to the unit. */
function edit(sim, key, d, p, v) {
  writeParam(d, p, v);
  const c = { ...ctx, data: { [key]: d } };
  const out = p.send ? p.send(v, c) : obj(key).sendParam(p, v, d, c);
  for (const m of out || []) assert.ok([0x23, 0x40].includes(answer(sim, m)), `${p.label}: ${def.describe(U(m))}`);
  return (out || []).map((m) => m[4]);
}

test('TRITON: registered, a workstation, identity 50 / 05, 0E, 17', async () => {
  assert.equal(await loadDef('korg-triton'), def);
  assert.equal(deviceFamily({ id: 'korg-triton', type: 'syn' }), 'workstation');
  const reply = (member) => U([0xf0, 0x7e, 0x02, 0x06, 0x02, 0x42, 0x50, 0x00, member, 0x00, 0x05, 0x00, 0x02, 0x00, 0xf7]);
  assert.deepEqual(def.simulate().handle([0xf0, 0x7e, 0x7f, 0x06, 0x01, 0xf7]).map((m) => [...m]), [[0xf0, 0x7e, 0, 6, 2, 0x42, 0x50, 0, def.simulate().handle([0xf0, 0x7e, 0x7f, 0x06, 0x01, 0xf7])[0][8], 0, 5, 0, 2, 0, 0xf7]], 'as the OS builds it (0x0048A95C), 2.5.3');
  for (const m of [0x05, 0x0e, 0x17]) assert.equal(def.identity(reply(m)), true);
  assert.equal(def.identity(reply(0x1c)), false, 'the Rack');
  assert.equal(rack.identity(reply(0x05)), false);
  assert.equal(def.describeIdentity(reply(0x05)), 'Korg TRITON (global channel 3)');
  assert.ok(def.unitSetup.some((x) => x.required && /Exclusive/.test(x.name)));
});

test('TRITON: objects, banks, numbers and names', () => {
  assert.deepEqual(def.objects.map((o) => [o.key, o.size]), [['program', 540], ['mossprogram', 604], ['combination', 448], ['multi', 3992], ['cuelist', 220], ['global', 850], ['drumkit', 4112], ['arppattern', 320], ['master', 18]]);
  const s = obj('program').slots;
  assert.deepEqual(s.banks.map(([, l]) => l.split(' ')[0]), ['A', 'B', 'C', 'D', 'E', 'G', ...Array.from({ length: 9 }, (_, i) => `g(${i + 1})`), 'g(d)']);
  assert.equal(s.slotLabel(0, 0), 'A000');
  assert.equal(obj('mossprogram').slots.slotLabel(5, 7), 'F007');
  assert.deepEqual(obj('combination').slots.banks.map(([, l]) => l), ['A', 'B', 'C', 'D']);
  assert.deepEqual([0, 16, 32, 48, 64].map((i) => K.kitLabel(i)), ['00(A/B)', '16(C)', '32(D)', '48(User)', '64(GM)']);
  assert.deepEqual([4, 5, 205, 221, 236].map((i) => K.arpLabel(i)), ['P004', 'U000(A/B)', 'U200(C)', 'U216(D)', 'U231(D)']);
  assert.equal(obj('multi').slots.slotLabel(0, 3), 'S003');
  assert.equal(obj('multi').page, 'Song');
  for (let k = 0; k < 73; k++) assert.equal(K.kitOfWord(K.wordOfKit(k)), k);
  assert.equal(part('combination', 0, 'Program Select').max, 2175);
  // nothing a page shows speaks of the Rack's multis or EXB program banks
  const said = JSON.stringify(def.objects.map((o) => [o.note, o.label, o.page, o.sendAll?.title, (o.actions || []).map((a) => [a.label, a.title]), o.slots?.note, o.sections])) + JSON.stringify([def.coverage, def.requests.map((r) => r.label), def.templates.map((t) => t.label)]);
  assert.ok(!/multi\b(?!-)|Multi\b|EXB-[A-H]\b|TRITON-Rack/.test(said), /.{40}(multi\b|Multi\b|EXB-[A-H]\b|TRITON-Rack).{20}/.exec(said)?.[0]);
});

test('TRITON: every value has its text; enumerations are lists; no unmapped byte without a note', () => {
  let shown = 0;
  for (const [key, params] of Object.entries(T.PARAMS)) {
    const keys = new Set(params.map((p) => p.key));
    assert.equal(keys.size, params.length, `${key}: keys`);
    const o = obj(key);
    const d = o.init();
    for (const p of params) {
      if (p.hidden || p.spare || p.key.startsWith('kx')) continue;
      const q = { ...p, ...(p.dynamic?.(d, ctx) || {}) };
      if (q.hidden) continue;
      const v = rp(d, q);
      const text = q.options ? q.options.find(([x]) => x === v)?.[1] : q.format ? q.format(v) : String(v);
      assert.ok(text != null && !/\\x|undefined|NaN|\[object/.test(text), `${key} ${p.group} ${q.label} = ${v}: ${text}`);
      const bad = /\\x|undefined|NaN|\[object/;
      if (q.options) assert.ok(!q.options.some(([, l]) => bad.test(l)), `${key} ${p.group} ${q.label}: options`);
      else for (const x of [q.min, q.max]) if (q.format && Number.isFinite(x)) assert.ok(!bad.test(q.format(x)), `${key} ${p.group} ${q.label} = ${x}: ${q.format(x)}`);
      shown++;
    }
  }
  assert.ok(shown > 7500, `${shown} values`);
  // every value of every effect type, in IFX1
  let values = 0;
  for (let t = 0; t < DATA.EFFECTS.length; t++) {
    const d = SIM.initProgram();
    d[O.BLOCKS[0].type] = t;
    for (const p of T.PARAMS.program) {
      const q = p.fx === 'IFX1' && p.dynamic ? p.dynamic(d, ctx) : null;
      if (!q || q.hidden) continue;
      for (let v = q.min; v <= q.max; v++, values++) {
        const text = q.options ? q.options.find(([x]) => x === v)?.[1] : q.format ? q.format(v) : String(v);
        if (text == null || /[^ -~]|\\x|undefined|NaN/.test(text)) assert.fail(`effect ${t} ${q.label} = ${v}: ${text}`);
      }
    }
  }
  assert.ok(values > 250000, `${values} effect values`);
  for (const p of T.PARAMS.program.concat(T.PARAMS.mossprogram)) if (/AMS\d?$|Assign$|Waveform$/.test(p.label) && !p.spare && !p.fx && p.osc === undefined) assert.ok(p.options, `${p.group} ${p.label} is a list`);
});

test('TRITON: the writes are the OS\'s own setters (SH-3 interpreter)', { skip: !fs.existsSync(new URL('../re/korg/tn/triton/work/rack_set41.json', import.meta.url)) }, () => {
  const J = JSON.parse(fs.readFileSync(new URL('../re/korg/tn/triton/work/rack_set41.json', import.meta.url)));
  const INIT = { program: DATA.INIT_PROGRAM, moss: DATA.INIT_MOSS, combination: DATA.INIT_COMBI, multi: DATA.INIT_MULTI };
  const seen = {};
  for (const [k, init] of Object.entries(INIT)) {
    const params = T.PARAMS[k === 'moss' ? 'mossprogram' : k];
    const by = new Map(params.filter((p) => p.sg >= 0 && !p.spare && !p.fx && p.perf === undefined && p.osc === undefined).map((p) => [`${p.sg}:${p.si}`, p]));
    let values = 0;
    for (const [sg, si, , was, sets] of J[k]) {
      const types = [init[O.MOSS_TYPE_AT[0]], init[O.MOSS_TYPE_AT[1]]];
      let p = by.get(`${sg}:${si}`);
      if (!p && k === 'moss') {
        const t = DATA.MOSS_OSC.findIndex((o) => o[1] === sg);
        const d = U(init);
        for (const o of [0, 1]) {
          d[O.MOSS_TYPE_AT[0]] = o ? 0 : t; d[O.MOSS_TYPE_AT[1]] = o ? t : 0;
          const hit = params.find((q) => q.osc === o && String(q.address(d)) === `${sg},${si}`);
          if (hit) { p = hit; types[0] = d[O.MOSS_TYPE_AT[0]]; types[1] = d[O.MOSS_TYPE_AT[1]]; break; }
        }
      }
      assert.ok(p, `${k} ${sg}:${si}: no parameter`);
      // the editor's own part: a new effect or oscillator type loads values, Voice Reserve is held at what is left
      if (p.fmt === 'fx' || O.MOSS_TYPE_AT.includes(p.offset) && k === 'moss') continue;
      for (const [v, change] of sets) {
        if (v === was) continue;
        if (k === 'moss' && p.label === 'Voice Assign Mode' && v > p.max) continue; // the setter stores a 3, which its page has no word for
        const os = U(init);
        for (const [at, b] of change) os[at] = b;
        const mine = U(init);
        if (k === 'moss') { mine[O.MOSS_TYPE_AT[0]] = types[0]; mine[O.MOSS_TYPE_AT[1]] = types[1]; }
        if (p.label === 'Voice Reserve' && v > p.dynamic(mine).max) continue;
        writeParam(mine, p, v);
        if (k === 'moss') { mine[O.MOSS_TYPE_AT[0]] = init[O.MOSS_TYPE_AT[0]]; mine[O.MOSS_TYPE_AT[1]] = init[O.MOSS_TYPE_AT[1]]; }
        assert.deepEqual(bytes(mine), bytes(os), `${k} ${p.group} ${p.label} = ${v}`);
        values++;
      }
    }
    seen[k] = values;
  }
  assert.ok(seen.program > 1300 && seen.moss > 2700 && seen.combination > 1700 && seen.multi > 3100, JSON.stringify(seen));
});

test('TRITON: every effect value is the text the OS draws (SH-3 interpreter)', { skip: !fs.existsSync(RE('triton/work/rack_fxtexts.json')) }, () => {
  const J = JSON.parse(file('triton/work/rack_fxtexts.json'));
  const DMOD = JSON.parse(file('triton/work/dmod_texts.json')).map((x) => x.replace(/: ?CC#(\d+)$/, '(CC#$1)'));
  // the display's column spaces, its bar and note characters, and the unit after a number go
  const NOTE = { 81: '1', 82: '1/2', 84: '1/8', 85: '1/16', 86: '1/32' };
  const plain = (t) => String(t ?? '').replace(/ note triplet$/, 'T').replace(/ note$/, '').replace(/^1\/1(?=T|$)/, '1').replace(/\\x(8[12456])(3?)/g, (_, c, x) => `${NOTE[c]}${x && 'T'}`).replace(/♩(3?)/g, (_, x) => `1/4${x && 'T'}`).replace(/\\x8[89ab]/g, '').replace(/\s+/g, '').replace(/^\+/, '').toLowerCase();
  const bare = (t) => plain(t).replace(/(db|cent|msec|ms|sec|(?<=\d)s|hz|khz|deg|rpm|%|bpm)$/, '');
  let same = 0;
  const other = [];
  for (let t = 1; t < 103; t++) {
    const d = SIM.initProgram();
    d[O.BLOCKS[0].type] = t;
    for (const p of T.PARAMS.program) {
      const q = p.fx === 'IFX1' && p.dynamic ? p.dynamic(d, ctx) : null;
      let os = q && !q.hidden && !q.readOnly ? J[`${t}.${p.si}`] : null;
      if (os?.[0] === 'None' && os[1] === 'Gate1') os = DMOD; // the pages open the popup's list, not the display function's
      if (!os || os.every((x) => !plain(x))) continue;
      for (let v = q.min; v <= q.max; v++) {
        const mine = q.options ? q.options.find(([x]) => x === v)?.[1] : q.format ? q.format(v) : String(v);
        const his = os[v - q.min];
        if (bare(mine) === bare(his)) same++; else other.push(`${t} ${q.label} ${v}: "${mine}" / "${his}"`);
      }
    }
  }
  assert.deepEqual(other.slice(0, 40), [], `${other.length} differ, ${same} the same`);
  assert.ok(same > 100000, `${same} values`);
});

test('TRITON: programs, combinations, kits and patterns live; the simulator refuses what the TRITON has not', async () => {
  const sim = def.simulate();
  const api = fakeApi(sim);
  const o = obj('program');
  const d = Uint8Array.from(await o.fetch(api));
  assert.equal(O.nameOf(d), 'Program A000');
  const cut = param('program', 'Filter1 Basic', 'A Frequency');
  assert.deepEqual(edit(sim, 'program', d, cut, 40), [0x4e, 0x40]);
  assert.deepEqual(edit(sim, 'program', d, cut, 41), [0x41]);
  // the 237 patterns fit one byte: the next byte's bit 5 (the Rack's bit 8) stays
  const arp = T.PARAMS.program.find((p) => p.fmt === 'arp');
  const next = d[arp.offset + 1];
  assert.deepEqual(edit(sim, 'program', d, arp, 236), [0x41]);
  assert.deepEqual([d[arp.offset], d[arp.offset + 1]], [236, next]);
  assert.deepEqual(bytes(sim.state.prog), bytes(d));
  for (const m of o.slots.store(4, 127, ctx, setName(d, 'Stored E127'))) sim.handle(U(m));
  assert.equal(O.nameOf(sim.programs[4][127]), 'Stored E127');
  assert.deepEqual(refusal(sim, msg.programsRequest(ctx, M.KIND.bank, 6)), [0x24, 1]);
  assert.deepEqual(refusal(sim, msg.combisRequest(ctx, M.KIND.bank, 4)), [0x24, 1]);
  assert.deepEqual(bytes(msg.kitsRequest(ctx)).slice(4, 6), [0x0d, 0]);
  assert.deepEqual(bytes(msg.arpsRequest(ctx)).slice(4, 6), [0x34, 0]);
  const c = Uint8Array.from(await obj('combination').fetch(api));
  assert.deepEqual(edit(sim, 'combination', c, part('combination', 7, 'Volume'), 99), [0x4e, 0x49]);
  O.arpState.pattern = 231;
  const a = Uint8Array.from(await obj('arppattern').fetch(api));
  assert.equal(O.nameOf(a), 'Pat U231(D)');
  O.arpState.pattern = 0;
  // the Rack's state is its own
  assert.notEqual(RT.synced, T.synced);
  assert.notEqual(midiFor(TRITON_RACK).unit, unit);
});

test('TRITON: songs and cue lists: 41s, whole writes read the memory first', async () => {
  const sim = def.simulate();
  const api = fakeApi(sim);
  const o = obj('multi');
  const d = Uint8Array.from(await o.fetch(api));
  assert.equal(O.nameOf(d), 'Song 000');
  assert.deepEqual(o.sections.slice(0, 2).map((s) => s.label), ['Tracks', 'Song']);
  assert.deepEqual(edit(sim, 'multi', d, part('multi', 15, 'Volume'), 77), [0x4e, 0x41]);
  // a setting of the song's own has no 41 (Meter, a play loop...): the memory read, then written
  const meter = T.PARAMS.multi.find((p) => p.section === 'Song' && p.label === 'Meter');
  assert.ok(meter.sg < 0 && meter.options.length > 10);
  assert.deepEqual(edit(sim, 'multi', d, meter, meter.options[5][0]), []);
  await T.seqIdle();
  assert.equal(T.seqJob.last.ok, true, T.seqJob.last.text);
  assert.equal(readParam(S.multiRecord(sim.state.seq, 0), meter), meter.options[5][0]);
  // a cue list: its page, one step, the songs kept
  const cue = obj('cuelist');
  O.cueState.list = 2;
  const q = Uint8Array.from(await cue.fetch(api));
  assert.equal(O.nameOf(q), 'NEW CUELIST 02');
  const step = cue.params.find((p) => p.key === 'qs0');
  assert.match(step.dynamic(q, ctx).options[1][1], /^S001: Song 001$/);
  const songs = S.multiNames(sim.state.seq);
  assert.deepEqual(edit(sim, 'cuelist', q, step, 5), []);
  await T.seqIdle();
  assert.equal(T.seqJob.last.ok, true, T.seqJob.last.text);
  assert.deepEqual(bytes(S.cueList(sim.state.seq, 2)), bytes(q));
  assert.deepEqual(S.multiNames(sim.state.seq), songs);
  assert.match(T.seqJob.last.text, /cue list C02 into the TRITON's sequencer memory/);
  O.cueState.list = 0;
});

test('TRITON: a memory from another unit is moved to its own event memory, as the OS does; put-over songs keep their addresses', () => {
  const R = SEQ.seqFor(TRITON_RACK);
  assert.deepEqual([S.EVENT_START, S.EVENT_MAX], [0x011c9494, 0x125f18]);
  const be = (x, at) => ((x[at] << 24) | (x[at + 1] << 16) | (x[at + 2] << 8) | x[at + 3]) >>> 0;
  const rec = SIM.initMulti('Moved');
  const words = [...Array.from({ length: 18 }, (_, i) => 940 + 4 * i), ...Array.from({ length: 100 }, (_, i) => 1032 + 24 * i)];
  for (const at of words) { rec[at] = 0x01; rec[at + 1] = 0x21; rec[at + 2] = 0; rec[at + 3] = 4; }
  const image = R.buildSeq([{ n: 4, record: rec, events: new Uint8Array(64) }]);
  const by = S.EVENT_START - R.EVENT_START;
  const got = S.relocate(image);
  assert.equal(be(got, 0), S.EVENT_START);
  assert.equal(be(got, 8 + 16), S.EVENT_START);
  assert.equal(got[810], 0xff);
  const at = S.multiAt(got, 4);
  for (const w of words) assert.equal(be(got, at + w), 0x01210004 + by, `word ${w}`);
  // the Rack leaves word 1008
  const own = S.buildSeq([{ n: 4, record: rec, events: new Uint8Array(64) }]);
  const onRack = R.relocate(own);
  assert.equal(be(onRack, at + 1008), 0x01210004);
  assert.equal(be(onRack, at + 1004), 0x01210004 - by);
  const put = S.withMulti(got, 4, SIM.initMulti('Other'));
  for (const w of words) assert.equal(be(put, at + w), be(got, at + w));
});

test('TRITON: an all data dump goes to the TRITON whole and to the Rack, which refuses one, in parts', () => {
  const sim = def.simulate();
  sim.programs[2][9] = SIM.initProgram('Carried');
  const all = U(sim.handle(U(msg.allDataRequest(ctx)))[0]);
  const items = def.libraryItems([all], ctx);
  assert.deepEqual(['global', 'drumkit', 'arppattern', 'combination', 'program', 'mossprogram', 'multi'].map((o) => items.filter((x) => x.object === o).length), [1, 64, 232, 512, 640, 128, 3]);
  const mine = def.simulate();
  assert.equal(def.rewriteOnSend(all, ctx), null);
  assert.equal(answer(mine, all), 0x23);
  assert.equal(O.nameOf(mine.programs[2][9]), 'Carried');
  const other = rack.simulate();
  assert.deepEqual(refusal(other, all), [0x24, 0x40], 'the Rack takes no 50');
  const parts = rack.rewriteOnSend(all, ctx);
  assert.equal(parts.length, 1 + 64 + 232 + 4 + 6 + 2);
  for (const m of parts) assert.equal(answer(other, m), 0x23, rack.describe(U(m)));
  assert.equal(O.nameOf(other.programs[2][9]), 'Carried');
  assert.deepEqual(SEQ.multiNames(other.state.seq), S.multiNames(sim.state.seq));
  assert.match(rack.sendQuestion(parts.map(U)).text, /every multi on it now/);
});

test('TRITON: PCG and .SNG files, sent and saved', async () => {
  const sim = def.simulate();
  const api = { ...fakeApi(sim), confirm: async () => true };
  const items = [
    { object: 'program', bank: 4, index: 5, data: SIM.initProgram('PCG Program') }, { object: 'mossprogram', bank: 5, index: 6, data: SIM.initMoss('PCG MOSS') },
    { object: 'combination', bank: 3, index: 127, data: SIM.initCombi('PCG Combi') }, { object: 'drumkit', bank: 0, index: 63, data: SIM.initKit('PCG Kit') },
    { object: 'arppattern', bank: 0, index: 231, data: SIM.initArp('PCG Pattern') }, { object: 'global', bank: 0, index: 0, data: SIM.initGlobal() },
  ];
  const pcg = writePcg(items);
  const read = readPcg(pcg);
  assert.equal(read.rack, false);
  for (const it of items) assert.deepEqual(read.items.find((x) => x.object === it.object && x.bank === it.bank && x.index === it.index).data, it.data, it.object);
  const f = def.files.find((x) => x.kind === 'korg-pcg');
  await f.actions[1].run(api, { bytes: pcg, name: 'X.PCG' });
  assert.equal(O.nameOf(sim.kits[63]), 'PCG Kit');
  assert.equal(O.nameOf(sim.arps[231]), 'PCG Pattern');
  const back = await L.readForPcg(api, 'int');
  assert.equal(back.length, 768 + 512 + 64 + 232 + 1);
  // a Rack's file: its EXB banks have no place here, and a kit or pattern only the Rack has goes to the first
  const RS = simFor(TRITON_RACK);
  const drums = RS.initProgram('Rack Drums');
  drums[0xcc] = (drums[0xcc] & ~3) | 2; drums[0xe6] = 0; drums[0xe7] = 0x60;
  const rackFile = pcgFor(TRITON_RACK).writePcg([{ object: 'program', bank: 0, index: 0, data: drums }, { object: 'program', bank: 7, index: 0, data: RS.initProgram('EXB') }]);
  const r = readPcg(rackFile);
  assert.equal(r.items.length, 128);
  assert.deepEqual([r.items[0].data[0xe6], r.items[0].data[0xe7]], [0, 0]);
  assert.equal(r.dropped.length, 2);
  // .SNG with the cue lists
  const image = S.withCue(S.buildSeq([{ n: 3, record: SIM.initMulti('Three'), events: new Uint8Array(24) }]), 1, (() => { const q = S.initCue(1); q[16] = 99; return q; })());
  const sng = S.readSng(S.writeSng(image));
  assert.deepEqual(sng.image, image);
  assert.equal(SEQ.seqFor(TRITON_RACK).readSng(S.writeSng(image)).multis[0][1], 'Three');
});

test('TRITON: Korg\'s own PCG and SNG files are read whole and written back byte for byte', { skip: !fs.existsSync(RE('files/PRELOAD.PCG')) }, () => {
  for (const f of ['PRELOAD', 'MOSS']) {
    const b = U(file(`files/${f}.PCG`));
    const r = readPcg(b);
    assert.ok(r && !r.dropped.length, `${f}: ${r?.dropped}`);
    const w = writePcg(r.items);
    const diff = [];
    for (let i = 0; i < Math.max(b.length, w.length); i++) if (b[i] !== w[i]) diff.push(i);
    assert.deepEqual([w.length, diff.slice(0, 12)], [b.length, []], f);
    const s = U(file(`files/${f}.SNG`));
    const song = S.readSng(s);
    assert.ok(song.multis.length, f);
    const x = S.writeSng(song.image);
    const d2 = [];
    for (let i = 0; i < Math.max(s.length, x.length); i++) if (s[i] !== x[i]) d2.push(i);
    assert.deepEqual([x.length, d2.slice(0, 12)], [s.length, []], `${f}.SNG`);
  }
  assert.equal(globalToPcg(new Uint8Array(850), TRITON)[0x34a], 0x51);
});

test('TRITON: the complete dump bank by bank, sent back into another unit', () => {
  const sim = def.simulate();
  const target = def.simulate();
  const labels = def.fullDump.map((s) => s.request);
  assert.equal(labels.filter((l) => /programs$/.test(l)).length, 6);
  assert.equal(labels.filter((l) => /combinations$/.test(l)).length, 4);
  for (const s of def.fullDump) {
    const r = def.requests.find((x) => x.label === s.request);
    const got = U(sim.handle(U(r.bytes(ctx)))[0]);
    assert.ok(s.accept(got), s.request);
    if (got[4] === 0x42) continue;
    assert.equal(def.skipOnSend(got), null, s.request);
    for (const m of def.rewriteOnSend(got, ctx) || [got]) assert.equal(answer(target, m), 0x23, s.request);
  }
  assert.deepEqual(target.programs, sim.programs);
  assert.deepEqual(target.state.seq, sim.state.seq);
});

test('TRITON: translator round trips, and the Rack\'s sounds with what the TRITON has not', () => {
  for (const [key, make] of [['program', SIM.initProgram], ['mossprogram', SIM.initMoss], ['combination', SIM.initCombi], ['multi', SIM.initMulti], ['drumkit', SIM.initKit], ['arppattern', SIM.initArp], ['cuelist', (n) => (n ? setName(S.initCue(3), n) : S.initCue(0))]]) {
    const o = obj(key);
    const d = make('Round Trip');
    const c = o.toCommon(d);
    assert.equal(c.extra.model, 'korg-triton', key);
    assert.deepEqual(bytes(o.fromCommon(c, make()).data), bytes(d), key);
  }
  const RS = simFor(TRITON_RACK);
  const combi = RS.initCombi('From Rack');
  const sel = RT.PARAMS.combination.find((p) => p.section === 't0' && p.label === 'Program Select');
  writeParam(combi, sel, (17 << 7) | 3);
  const r = obj('combination').fromCommon(rack.objects.find((o) => o.key === 'combination').toCommon(combi), SIM.initCombi());
  assert.equal(readParam(r.data, part('combination', 0, 'Program Select')), 3);
  assert.match(r.report.approximated.join(), /EXB bank program of timbre 1/);
  assert.equal(O.nameOf(r.data), 'From Rack');
});

test('TRITON: the GenericContext reads, names and read-back against the simulator (self-tests)', async () => {
  const { GenericContext } = await import('../js/devices/generic/module.js');
  const { runSelfTests } = await import('../js/devices/generic/selftest.js');
  const host = {
    demo: true, transport: null, useTransport(tr) { this.transport = tr; },
    settings: { on: () => () => {}, value: { midi: { sysexGap: 0, replyTimeout: 1500, bytesPerSecond: 200000 } } },
    device: { value: {}, update(v) { Object.assign(this.value, v); } },
    setBusy() {}, error: (e) => { throw e; }, setStatus() {}, setOnline() {}, connectPorts: async () => {}, shell: { real: {} },
  };
  const g = new GenericContext(host, { id: 'korg-triton', title: 'Korg Triton', model: 'Triton', sysex: '42', hasDef: true }, def);
  g.renderStatus = () => {};
  g.loadStandard = async () => {};
  await g.connect();
  const r = await runSelfTests(g, { writes: true, confirm: async () => true });
  // a PCM program is current in the simulator, so the MOSS page's read says where the program is
  const bad = r.results.filter((x) => x.status === 'fail' && !/mossprogram/.test(x.key));
  assert.deepEqual(bad.map((x) => `${x.key}: ${x.detail}`), []);
  assert.ok(r.results.filter((x) => x.status === 'pass').length >= 8, `${r.results.length} tests`);
  g.destroy();
});

test('TRITON: row 78 pages (Tracks / Timbres tabs, Category tab, the Tones explained)', async () => {
  const { row78Pages, checkRow78 } = await import('./helpers/korgx-row78.js');
  checkRow78(await row78Pages(def, 'Triton'), 16);
});
