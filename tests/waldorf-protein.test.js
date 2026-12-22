// Waldorf Protein (js/devices/defs/waldorf-protein*.js): the SysEx frame and checksum, the sound's 561 tagged values
// in six messages, the requests and their answers, the values shown as the 1.03b3 firmware shows them (the parameter
// table's formatter FUN_42019024 and the pages' own: envelopes, Swing / Gate, step velocity), the pages that follow
// other values, the simulator as the unit, the slots, the complete dump, the Branch Library, the MIDI channels page,
// the connection and the translator. The editor's codec against the unit's own messages (a backup of all 360
// presets, byte for byte) runs in re/waldorf/protein/check/codec_check.mjs.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import def, * as P from '../js/devices/defs/waldorf-protein.js';
import { readParam, writeParam, formatParam, parseParam } from '../js/core/model/memmap.js';
import { objectApi } from '../js/devices/generic/objects.js';
import { fullDumpSteps } from '../js/devices/generic/fulldump.js';
import { Emitter } from '../js/core/emitter.js';

const obj = def.objects[0];
const byKey = (key) => obj.params.find((p) => p.key === key);
const shown = (d, key) => { const p0 = byKey(key); const p = p0.dynamic ? { ...p0, ...p0.dynamic(d) } : p0; return formatParam(p, readParam(d, p)); };
const withF = (pairs) => { const d = P.initSound(); for (const [tag, v] of pairs) P.setF(d, P.indexOf(tag), Math.fround(v)); return d; };

test('Protein frame: F0 3E 2F dev msg ref ... sum of the bytes after F0, 7 bits; 32-bit values as five bytes, high first', () => {
  assert.deepEqual(P.frame([0x3e, 0x2f, 0x7f, 0x40, 0x01]), [0xf0, 0x3e, 0x2f, 0x7f, 0x40, 0x01, (0x3e + 0x2f + 0x7f + 0x40 + 0x01) & 0x7f, 0xf7]);
  assert.deepEqual(P.pack32(0x6f317331), [0x06, 0x79, 0x45, 0x66, 0x31]);
  assert.equal(P.unpack32(P.pack32(0xdeadbeef), 0), 0xdeadbeef);
  const v = P.versionRequest({ deviceId: 0x7f }, 5);
  assert.deepEqual(v, [0xf0, 0x3e, 0x2f, 0x7f, 0x40, 0x05, (0x3e + 0x2f + 0x7f + 0x40 + 5) & 0x7f, 0xf7]);
  assert.ok(P.checksumOk(v));
  assert.equal(P.presetRequest(300, { deviceId: 3 }, 9).slice(3, 8).join(), [3, 0x12, 9, 2, 300 & 0x7f].join());
  assert.equal(P.namesRequest(0, 360, null, 1).slice(6, 10).join(), [0, 0, 2, 360 & 0x7f].join());
  assert.equal(def.sysex.deviceIdDefault, 0x7f, 'every Protein takes device 7F');
});

test('Protein sound: 561 values, 98 to a message in six messages (1016, 990 x 4, 720 bytes); a store carries the slot', () => {
  assert.equal(P.COUNT, 561);
  assert.equal(P.TABLE.length, 561);
  assert.equal(P.SIZE, 26 + 561 * 4);
  assert.equal(P.indexOf('o1s1'), 0);
  assert.equal(P.indexOf('act1'), 83);
  assert.equal(P.indexOf('o1s2'), 84);
  assert.equal(P.indexOf('fxt1'), 336);
  assert.equal(P.indexOf('Sp00'), 425);
  assert.equal(P.indexOf('Sb31'), 552);
  assert.equal(P.indexOf('mdwl'), 560);
  const d = P.initSound();
  assert.equal(P.nameOf(d), 'Init');
  assert.equal(d[0], 8, 'format version 8');
  assert.equal(P.getF(d, P.indexOf('act1')), 1, 'Init: layer A active');
  assert.equal(P.getF(d, P.indexOf('act2')), 0);
  const m = P.encodeSound(d, { ref: 7 });
  assert.deepEqual(m.map((x) => x.length), [1016, 990, 990, 990, 990, 720]);
  assert.ok(m.every((x) => x[4] === 0x10 && x[5] === 7 && x[6] === 6 && P.checksumOk(x)));
  assert.deepEqual(m.map((x) => x[7]), [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(Array.from(m[0].slice(8, 8 + 26)), Array.from(d.slice(0, 26)), 'the header: version, category, name');
  assert.deepEqual(Array.from(m[0].slice(34, 39)), P.pack32(0x6f317331), 'the first tag: o1s1');
  const st = P.encodeSound(d, { slot: 359, ref: 2 });
  assert.deepEqual(st.map((x) => x.length), [1018, 992, 992, 992, 992, 722]);
  assert.deepEqual([st[0][4], st[0][6], st[0][7]], [0x13, 2, 359 & 0x7f]);
});

test('Protein sound: decode(encode) is exact for any values; unknown tags are passed over, missing ones keep the defaults', () => {
  const d = P.initSound();
  for (let i = 0; i < P.COUNT; i++) P.setF(d, i, Math.fround((i * 0.37) % 1));
  d[1] = 7;
  const named = P.setName(d, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ');
  assert.equal(P.nameOf(named), 'ABCDEFGHIJKLMNOPQRSTUVW', '23 characters');
  const back = P.decodeSound(P.encodeSound(named, { ref: 3 }));
  assert.ok(back.complete && back.checksums);
  assert.deepEqual(Array.from(back.data), Array.from(named));
  // a message with an unknown tag and without the rest: the unit's way (defaults first)
  const one = P.encodeSound(named, { ref: 3 })[0];
  const body = Array.from(one.slice(1, -2));
  body[5] = 1; // one message in all
  body.splice(7 + 26, 10, ...P.pack32(0x7a7a7a7a), ...P.pack32(0)); // the first value (o1s1): a tag the unit has not
  const s = P.decodeSound([P.frame(body)]);
  assert.deepEqual(s.unknown, ['zzzz']);
  assert.equal(P.getF(s.data, 0), P.TABLE[0].def, 'o1s1 not sent: its default');
  assert.equal(P.getF(s.data, 1), P.getF(named, 1));
  assert.equal(P.getF(s.data, 200), P.TABLE[200].def);
});

test('Protein answers: response, names (32 bytes an entry, an empty slot all zeros), version, screen (column after column)', () => {
  const r = P.decodeResponse(P.frame([0x3e, 0x2f, 0, 0x0f, 9, 0, 1, ...P.pack32(0)]));
  assert.deepEqual([r.ref, r.code, r.text], [9, 1, 'empty slot']);
  const entry = (name, cat) => { const e = new Array(32).fill(0); [...name].forEach((c, i) => { e[i] = c.charCodeAt(0); }); e[24] = cat; return e; };
  const n = P.decodeNames(P.frame([0x3e, 0x2f, 0, 0x21, 1, 12, 2, 0, 31, ...entry('Rave Lead', 4), ...new Array(32).fill(0)]));
  assert.deepEqual(n.entries, [{ slot: 31, name: 'Rave Lead', category: 4, empty: false }, { slot: 32, name: '', category: 0, empty: true }]);
  assert.equal(P.decodeVersion(P.frame([0x3e, 0x2f, 0, 0x41, 1, ...[...'1.03 b3'].map((c) => c.charCodeAt(0)), 0, 0, 0, 0, 0])), '1.03 b3');
  const words = new Array(256).fill(0);
  words[2 * 5 + 1] = 1 << 3; // x 5, y 32 + 3
  const msgs = [0, 1].map((k) => P.frame([0x3e, 0x2f, 0, 0x31, 1, 2, k + 1, ...words.slice(k * 128, k * 128 + 128).flatMap(P.pack32)]));
  assert.deepEqual(msgs.map((m) => m.length), [650, 650]);
  const px = P.decodeScreen(msgs);
  assert.equal(px(5, 35), 1);
  assert.equal(px(5, 3), 0);
  assert.equal(px(4, 35), 0);
});

test('Protein values as the unit shows them (FUN_42019024 and the pages\' own formats)', () => {
  // the envelope page: (int)(v * 100 + 0.05); the unit's screen showed Att 0 Dec 26 Sus 25 Rel 55 for these values
  const env = withF([['fea1', 0], ['fed1', 0.26692700386047363], ['fes1', 0.2504889965057373], ['fer1', 0.5506839752197266]]);
  assert.deepEqual(['fea1', 'fed1', 'fes1', 'fer1'].map((k) => shown(env, k)), ['0', '26', '25', '55']);
  assert.equal(shown(withF([['aes1', 0.849]]), 'aes1'), '84', 'truncated, not rounded');
  assert.equal(shown(withF([['aes1', 0.9996]]), 'aes1'), '100', '+0.05 before truncation');
  // "%.2f" / "%+.2f" with printf's rounding: a tie to the even digit
  assert.equal(shown(withF([['fcu1', 0.302606999874115]]), 'fcu1'), '0.30');
  assert.equal(shown(withF([['fcu1', 0.125]]), 'fcu1'), '0.12');
  assert.equal(shown(withF([['fcu1', 0.375]]), 'fcu1'), '0.38');
  assert.equal(shown(withF([['fkt1', 0.5]]), 'fkt1'), '+0.00');
  assert.equal(shown(withF([['fkt1', 0.0625]]), 'fkt1'), '-0.88');
  assert.equal(shown(withF([['fkt1', 1]]), 'fkt1'), '+1.00');
  // stepped values: the option of (int)(v + e)
  assert.equal(shown(withF([['o1s1', 24]]), 'o1s1'), '0');
  assert.equal(shown(withF([['o1s1', 36.9999]]), 'o1s1'), '+12');
  assert.equal(shown(withF([['w1t1', 0]]), 'w1t1'), '1 Resonant');
  assert.equal(shown(withF([['w1t1', 32]]), 'w1t1'), '33 SawSync1', 'tables 33-64 skip the 24 user names');
  assert.equal(shown(withF([['w1t1', 63]]), 'w1t1'), '64 Chorus 2');
  assert.equal(shown(withF([['w1p1', 60.99995]]), 'w1p1'), '61', 'wave position: (int)(v + 1e-4)');
  assert.equal(shown(withF([['aroc', 1.96]]), 'aroc'), '3 Oct', 'octaves: (int)(v + 0.05) + 1');
  assert.equal(shown(withF([['sqln', 15]]), 'sqln'), '16');
  assert.equal(shown(withF([['rhpt', 0]]), 'rhpt'), '1');
  assert.equal(shown(withF([['Sp00', 48]]), 'Sp00'), '+0', '"%+d" of the step minus 48');
  assert.equal(shown(withF([['Sp05', 60]]), 'Sp05'), '+12');
  assert.equal(shown(withF([['Sp05', 0]]), 'Sp05'), '-48');
  assert.equal(shown(withF([['Sv00', 0.8]]), 'Sv00'), '80%', 'the step page: velocity in percent');
  assert.equal(shown(withF([['ave1', 0.7]]), 'ave1'), '70%');
  // Arp / Seq page: Sw and Gt as (int)(v * 100)
  assert.equal(shown(withF([['rhsw', 0.5]]), 'rhsw'), '50');
  assert.equal(shown(withF([['rhrg', 0.799]]), 'rhrg'), '79');
  assert.equal(shown(withF([['tbpm', 0.2631579]]), 'tbpm'), '120');
  assert.equal(shown(withF([['drga', 0.35]]), 'drga'), '-6.0 dB');
  assert.equal(shown(withF([['cpra', 0.2]]), 'cpra'), '1 : 1.8');
  assert.equal(shown(withF([['cpra', 1]]), 'cpra'), '1 : 100.0');
  assert.equal(shown(withF([['cpth', 1]]), 'cpth'), '-0.0 dB', 'the unit shows the top as -0.0');
  assert.equal(shown(withF([['cpth', 0.5]]), 'cpth'), '-25.0 dB');
  assert.equal(shown(withF([['cpig', 0.5]]), 'cpig'), '+0.0 dB');
  assert.equal(shown(withF([['cpat', 0.1]]), 'cpat'), '20 ms');
  assert.equal(shown(withF([['cprl', 0.2]]), 'cprl'), '400 ms');
  assert.equal(shown(withF([['cpla', 0.5]]), 'cpla'), '1.0 ms');
  assert.equal(shown(withF([['cpla', 1]]), 'cpla'), '2.0 ms');
  assert.equal(shown(withF([['dldl', 0.3]]), 'dldl'), '0.180 s');
  assert.equal(shown(withF([['dldl', 0]]), 'dldl'), '0.023 ms');
  assert.equal(shown(withF([['dldl', 0.1234567]]), 'dldl'), '30.506 ms', 'the value held, not the knob step');
  assert.equal(P.delayText(1), '2.000 s');
  assert.equal(shown(withF([['bydm', 0]]), 'bydm'), '0.00');
});

test('Protein values: every shown number of every value reads back as itself; reading never changes the sound', () => {
  const d = P.initSound();
  for (const p of obj.params) {
    if (p.readOnly) continue;
    const before = Array.from(d);
    writeParam(d, p, readParam(d, p));
    assert.deepEqual(Array.from(d), before, `${p.key}: writing its own value changes nothing`);
    for (const v of p.options ? p.options.map(([x]) => x) : Array.from({ length: p.max - p.min + 1 }, (_, k) => p.min + k)) {
      writeParam(d, p, v);
      assert.equal(readParam(d, p), v, `${p.key} ${v}`);
    }
    writeParam(d, p, readParam(P.initSound(), p));
  }
  // typed values as shown
  assert.equal(parseParam(byKey('cpra'), '1 : 4.0'), 40);
  assert.equal(parseParam(byKey('dldl'), '0.18 s'), 300);
  assert.equal(parseParam(byKey('dldl'), '180 ms'), 300);
});

test('Protein pages follow other values: Drive filter, FX cards, the second FX list, chords', () => {
  const view = (d, key) => { const p = byKey(key); return p.dynamic ? { ...p, ...p.dynamic(d) } : p; };
  const lp = P.initSound();
  assert.equal(view(lp, 'fcu1').label, 'Cutoff');
  assert.ok(!view(lp, 'fre1').hidden);
  assert.ok(view(lp, 'drt1').hidden);
  const drive = withF([['fty1', 4]]);
  assert.equal(view(drive, 'fcu1').label, 'Amount');
  assert.ok(view(drive, 'fre1').hidden);
  assert.ok(!view(drive, 'drt1').hidden);
  const fx = withF([['fxt1', 8], ['fxt2', 9]]);
  assert.ok(!view(fx, 'dldl').hidden && !view(fx, 'rvti').hidden);
  assert.ok(view(fx, 'chdw').hidden && view(fx, 'bydm').hidden);
  assert.equal(shown(fx, 'dldl'), '0.180 s', 'a hidden-or-not card keeps its own text');
  assert.ok(!view(P.initSound(), 'bydm').hidden, 'Bypass in use: its one value');
  assert.ok(!view(fx, 'fxt2').options.some(([k]) => k === 8), 'FX 2 cannot take FX 1\'s Delay');
  assert.ok(view(fx, 'fxt2').options.some(([k]) => k === 9), 'its own Reverb stays');
  assert.ok(view(fx, 'fxt2').options.some(([k]) => k === 0), 'Bypass is always there');
  assert.ok(view(P.initSound(), 'chty').hidden && view(P.initSound(), 'chsc').hidden);
  assert.ok(!view(withF([['chmd', 1]]), 'chty').hidden);
  assert.ok(!view(withF([['chmd', 5]]), 'chsc').hidden && view(withF([['chmd', 5]]), 'chty').hidden);
  const odd = P.initSound(); odd[1] = 19;
  assert.ok(view(odd, 'category').options.some(([k]) => k === 19), 'a category past the list is still shown');
});

test('Protein layout: every group is laid out, the steps are a pattern of 32 steps that ends at Length', () => {
  const groups = new Set(obj.params.map((p) => p.group));
  const laid = new Set(obj.layout.map((l) => l.group));
  for (const g of groups) assert.ok(laid.has(g), g);
  for (const l of obj.layout) for (const r of l.rows || []) for (const k of r.keys) assert.ok(byKey(k), k);
  const pat = obj.groupInfo.Steps.pattern({ data: withF([['sqln', 11]]) });
  assert.equal(pat.length, 32);
  assert.equal(pat.end, 12);
  assert.deepEqual(pat.lanes.map((l) => l.steps.length), [32, 32, 32, 32]);
  assert.equal(pat.lanes[0].steps[3].key, 'Sp03');
  assert.equal(obj.nameField.length, 23);
  assert.ok(obj.params.every((p) => p.sendKey === 'live' || !p.tag), 'every change: one live send of the whole sound');
});

/** The editor's context with the simulator as the unit; `stray` are messages that arrive before each answer. */
function simEditor(stray = []) {
  const sim = def.simulate();
  const g = new Emitter();
  const toSim = (b) => (sim.handle(Uint8Array.from(b)) || []).map((x) => Uint8Array.from(x));
  Object.assign(g, {
    def, sim, objectData: {}, slotNames: {}, loadedKeys: new Set(), connected: true, host: { shell: null },
    get ctx() { return { deviceId: 0x7f, channel: 0 }; },
    setSlotName(key, bank, i, name) { (this.slotNames[key] ??= new Map()).set(`${bank}:${i}`, name); },
    setObjectData(key, d) { this.objectData[key] = d; },
    client: {
      pending: 0, s: { timeout: 1000, minGap: 0 }, sent: [],
      send: async (b) => { g.client.sent.push(Uint8Array.from(b)); toSim(b); },
      sendNow: (b) => { toSim(b); },
      request: async (b, opts) => {
        const replies = [...stray.map((x) => Uint8Array.from(x)), ...toSim(b)];
        if (opts.collect) {
          const got = [];
          for (const raw of replies) {
            if (!opts.collect(null, raw)) continue;
            got.push({ raw });
            if (opts.complete?.(got)) return { messages: got, complete: true };
          }
          if (!got.length) throw new Error('No reply');
          return { messages: got, partial: true };
        }
        const hit = replies.find((x) => opts.match(null, x));
        if (!hit) throw new Error('No reply');
        return { raw: hit };
      },
    },
    setBusy() {}, error: (err) => { throw err; }, renderStatus() {},
  });
  return g;
}

test('Protein memory: names in one request, Edit reads a preset (and plays it), Store writes it, empty slots and Delete', async () => {
  const ack = P.frame([0x3e, 0x2f, 0, 0x0f, 99, 0, 0, ...P.pack32(0)]); // an acknowledgement of a sound sent before
  const g = simEditor([ack]);
  const api = objectApi(g, obj);
  const names = [];
  await obj.slots.scanBank(api, 0, (i, n) => { names[i] = n; });
  assert.equal(names.length, 360);
  assert.equal(names[0], 'Demo 001');
  assert.equal(names[359], '[empty]');
  assert.equal(g.proteinVersion, '1.03 b3');
  const d = await obj.slots.fetch(api, 0, 4);
  assert.equal(P.nameOf(d), 'Demo 005');
  assert.deepEqual(Array.from(g.sim.state.edit), Array.from(d), 'Edit: the preset is in the edit buffer, heard at once');
  await assert.rejects(obj.slots.fetch(api, 0, 359), /empty/);
  const mine = P.setName(P.initSound(), 'Mine');
  for (const m of obj.slots.store(0, 359, g.ctx, mine)) g.sim.handle(Uint8Array.from(m));
  assert.equal(P.nameOf(g.sim.state.slots[359]), 'Mine');
  assert.deepEqual(Array.from(await obj.slots.fetch(api, 0, 359)), Array.from(mine));
  assert.deepEqual(obj.slots.recall(0, 300, { channel: 2 }), [[0xb2, 0x20, 2], [0xc2, 300 & 0x7f]]);
  // the edit buffer
  g.sim.state.edit = P.setName(P.initSound(), 'Edit Me');
  assert.equal(P.nameOf(await obj.fetch(api)), 'Edit Me');
  // a change: the whole sound to the edit buffer
  const out = obj.sendParam(byKey('fcu1'), 50, mine, g.ctx);
  assert.equal(out.length, 6);
  assert.ok(out.every((m) => m[4] === 0x10));
});

test('Protein firmware before 1.03: no reply, a clear error', async () => {
  const g = simEditor();
  g.sim.handle = () => null;
  const api = objectApi(g, obj);
  await assert.rejects(obj.fetch(api), /firmware before 1\.03/);
  assert.equal(def.status(g)[0].value, 'no reply');
});

test('Protein panel Send: the six messages make the sound; acknowledgements are passed over', () => {
  const d = P.setName(P.initSound(), 'From Panel');
  const msgs = P.encodeSound(d, { ref: 40 });
  let got = null;
  for (const m of msgs) got = obj.receive(m) || got;
  assert.deepEqual(Array.from(got), Array.from(d));
  assert.equal(obj.receive(P.frame([0x3e, 0x2f, 0, 0x0f, 40, 0, 0, ...P.pack32(0)])), null);
});

test('Protein complete dump: 360 presets one at a time (an empty one ends at its answer), kept as stores into their slots', () => {
  const steps = fullDumpSteps(def);
  assert.equal(steps.length, 361);
  const s = steps[7];
  const req = s.bytes({ deviceId: 0x7f });
  assert.equal(req[4], 0x12);
  assert.ok(s.end(P.frame([0x3e, 0x2f, 0, 0x0f, req[5], 0, 1, ...P.pack32(0)])), 'its own answer ends it');
  assert.ok(!s.end(P.frame([0x3e, 0x2f, 0, 0x0f, (req[5] + 1) & 0x7f, 0, 0, ...P.pack32(0)])), 'another ref does not');
  const d = P.setName(P.initSound(), 'Slot Eight');
  const msgs = P.encodeSound(d, { ref: 3 });
  assert.ok(s.expect(msgs) && !s.expect(msgs.slice(0, 5)));
  const results = [{ step: s, messages: msgs, count: 6, bytes: 0 }, { step: steps[360], messages: P.encodeSound(d, { ref: 4 }), count: 6 }];
  def.afterFullDump({ results });
  assert.ok(results[0].messages.every((m) => m[4] === 0x13 && ((m[6] << 7) | m[7]) === 7));
  assert.ok(results[1].messages.every((m) => m[4] === 0x10), 'the edit buffer stays a 10h sound');
  const items = def.libraryItems([...results[0].messages, ...results[1].messages]);
  assert.deepEqual(items.map((x) => [x.label, x.name, x.object]), [['Preset 008', 'Slot Eight', 'sound'], ['Edit buffer', 'Slot Eight', 'sound']]);
  assert.equal(def.describe(results[0].messages[0]), 'Protein store preset 008 1/6 "Slot Eight"');
  assert.ok(def.recognise(results[0].messages[0]) && !def.recognise(P.editRequest(null)) && def.isRequest(P.editRequest(null)));
});

test('Protein MIDI channels page: the four layers; Solo plays one, Multi the active ones', () => {
  const m = obj.multi;
  const solo = withF([['lymd', 2]]);
  assert.deepEqual([0, 1, 2, 3].map((i) => m.on(i, solo)), [false, false, true, false]);
  const multi = withF([['lymd', 4], ['act1', 1], ['act2', 0], ['act3', 1], ['act4', 0]]);
  assert.deepEqual([0, 1, 2, 3].map((i) => m.on(i, multi)), [true, false, true, false]);
  const mode = obj.params.find((p) => p.section === 'common' && p.label === m.mode.param);
  assert.equal(mode.key, 'lymd');
  for (let i = 0; i < 4; i++) for (const c of m.columns) for (const l of c.params) assert.equal(obj.params.filter((p) => p.section === m.section(i) && p.label === l).length, 1, `${i} ${l}`);
  assert.match(m.note({ channel: 2, data: { sound: withF([['lyal', 3]]) } }), /A plays on the Receive Chan \(here 3\), B on 4/);
});

test('Protein connection: USB and TRS both carry everything; the panel Send follows SysEx Out', () => {
  const usb = def.link({ output: 'Protein', input: 'Protein' });
  const trs = def.link({ output: 'OCTA-CAPTURE MIDI', input: 'OCTA-CAPTURE MIDI' });
  assert.equal(usb.key, 'usb');
  assert.equal(trs.key, 'trs');
  assert.deepEqual(usb.can, trs.can);
  for (const c of ['sysex', 'reply', 'cc', 'pc', 'notes', 'clock']) assert.ok(usb.can.includes(c));
  assert.match(trs.note, /SysEx Out/);
  // a request is answered only on the connection it came in on: output and input on different ones cannot read
  const mixed = def.link({ output: 'MIDI (OCTA-CAPTURE)', input: 'Protein' });
  assert.equal(mixed.key, 'trs', 'the output decides');
  assert.ok(!mixed.can.includes('reply') && mixed.can.includes('sysex'));
  assert.match(mixed.note, /both/);
});

test('Protein over TRS: each SysEx message gets its time on the wire plus a pause; USB none', () => {
  const ctxTrs = { link: def.link({ output: 'MIDI (OCTA-CAPTURE)', input: 'MIDI (OCTA-CAPTURE)' }) };
  const ctxUsb = { link: def.link({ output: 'Protein', input: 'Protein' }) };
  const msg = new Uint8Array(1016); msg[0] = 0xf0; msg[1015] = 0xf7;
  const wire = (1016 * 10 * 1000) / 31250; // 325 ms at 31 250 baud
  assert.ok(def.gapAfter(msg, ctxTrs) >= wire + 20, 'a 20 ms pause after the wire time was the least that worked');
  assert.equal(def.gapAfter(msg, ctxUsb), 0);
  assert.equal(def.gapAfter(Uint8Array.of(0xb0, 1, 64), ctxTrs), 0, 'channel messages are not held back');
  assert.equal(def.gapAfter(msg, {}), 0, 'demo / not connected');
});

test('Protein translator: exact within the family; the layer that plays; another synth into layer A', async () => {
  const d = withF([['lymd', 1], ['w1t2', 32], ['w1p2', 63], ['w1e2', 0.5], ['fty2', 3], ['fcu2', 0.4], ['plm2', 2], ['fxt1', 8], ['fxt2', 9]]);
  const c = obj.toCommon(d);
  assert.equal(c.extra.layer, 'B');
  assert.equal(c.osc[0].wave, 'saw', 'wave 63 without the wave envelope: the sawtooth');
  assert.deepEqual([c.filter.type, c.filter.slope, c.filter.cutoff], ['hpf', 12, 0.4]);
  assert.equal(c.voice.mode, 'legato');
  assert.ok(c.effects.delay && c.effects.reverb);
  const same = obj.fromCommon(c, P.initSound());
  assert.deepEqual(Array.from(same.data), Array.from(d));
  const other = {
    model: 1, kind: 'patch', voice: { mode: 'mono', bendUp: 2, portamento: { on: true, time: 0.3 } },
    osc: [{ wave: 'square', coarse: -12, fine: 10 }, { wave: 'rom:Resonant', coarse: 0 }, { wave: 'noise', level: 0.2 }],
    filter: { type: 'lpf', slope: 12, cutoff: 0.6, resonance: 0.3, envDepth: 0.5, env: { attack: 0.1, decay: 0.2, sustain: 0.3, release: 0.4 } },
    amp: { level: 0.9, env: { attack: 0, decay: 0.5, sustain: 1, release: 0.2 } },
    lfo: [{ wave: 'triangle', rate: 0.4 }], pitch: { lfo1: 0.2 },
    effects: { modulation: { type: 'chorus', level: 0.5 }, delay: { time: 0.3, feedback: 0.4, level: 0.3 }, reverb: { level: 0.2 } },
  };
  const r = obj.fromCommon(other, P.initSound());
  const x = r.data;
  const n = (tag) => readParam(x, byKey(tag));
  assert.equal(n('lymd'), 0, 'layer A solo');
  assert.equal(shown(x, 'w1p1'), '62', 'square: wave 62');
  assert.equal(shown(x, 'o1s1'), '-12');
  assert.equal(shown(x, 'w2t2') ?? '', shown(P.initSound(), 'w2t2'), 'layer B untouched');
  assert.equal(shown(x, 'w2t1'), '1 Resonant');
  assert.equal(shown(x, 'fty1'), 'Low-Pass 12dB');
  assert.equal(shown(x, 'plm1'), 'Mono');
  assert.equal(shown(x, 'pbr1'), '2');
  assert.deepEqual([n('fxt1'), n('fxt2')], [1, 8], 'chorus and delay: two effects');
  assert.ok(r.report.dropped.some((s) => /reverb/.test(s)));
  assert.equal(shown(x, 'ms11'), 'LFO1');
  assert.equal(shown(x, 'md11'), 'Pitch');
  for (const p of obj.params) { const v = readParam(x, p); assert.ok(v >= p.min && v <= p.max, p.key); }
});
