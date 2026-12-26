// The Yamaha W7 editor against the unit's own program (tools/yamaha/w7_emu.mjs). Skipped without the program ROMs and the started unit in
// re/yamaha/w7 (not in git).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import def from '../js/devices/defs/yamaha-w7.js';
import * as F from '../js/devices/defs/yamaha-w7-format.js';
import * as D from '../js/devices/defs/yamaha-w7-data.js';
import { readParam, writeShown, paramRange } from '../js/core/model/memmap.js';

const skip = !(existsSync(new URL('../re/yamaha/w7/settled.state', import.meta.url)) && existsSync(new URL('../re/yamaha/w7/p.bin', import.meta.url)) && existsSync(new URL('../re/yamaha/qy/img/qy300.bin', import.meta.url))) && 'the W7\'s program ROMs are not here';
const [V, R, T, M, S] = def.objects, list = (o) => (!o ? [] : Array.isArray(o[0]) ? o : [o]), view = (p, d) => ({ ...p, ...(p.dynamic?.(d, {}) ?? {}) }), by = (o, key) => o.params.find((p) => p.key === key);
const RAM = { voice: [[0xd68138, F.COMMON], [0xd685b8, 4 * F.ELEMENT]], multi: [[0xd68018, F.SONG], [0xd68098, 160]], system: [[0x70c624, F.SIZE.system]] };
let START = null, unit = null;
async function open() {
  if (!unit) { const { booted } = await import('../tools/yamaha/w7_emu.mjs'); unit = booted('settled'); START = unit.keep(); }
  unit.back(START);
  const ctx = { deviceId: 0, channel: 0, data: {} };
  const messages = (bytes) => { const out = []; let c = null; for (const x of bytes) { if (x === 0xf0) c = []; if (c && x < 0xf8) { c.push(x); if (x === 0xf7) { out.push(Uint8Array.from(c)); c = null; } } } return out; };
  const say = (b, ms) => messages(unit.say(Array.from(b), ms));
  const send = (out, ms = 7) => { for (const m of list(out)) say(m, Math.max(ms, F.gapAfter(m))); };
  const g = { objectData: ctx.data, client: { request: async (b, { match }) => { let got = Array.from(unit.say(Array.from(b), 60)), r = null; for (let t = 0; !r && t < 3000; t += 60) { r = messages(got).find((x) => match(null, x)); if (!r) got = got.concat(Array.from(unit.say([], 60))); } if (!r) throw new Error('no reply'); return { raw: r }; } } };
  return { ctx, say, send, g, api: { g, ctx, send: async (b) => send(b) } };
}
const ram = (kind) => Uint8Array.from(RAM[kind].flatMap(([a, n]) => Array.from({ length: n }, (_, i) => unit.r(a + i))));

test('W7: its identity; what it sends is what is in its memory', { skip, timeout: 300000 }, async () => {
  const u = await open();
  const [id] = u.say([0xf0, 0x7e, 0x7f, 6, 1, 0xf7], 300); assert.deepEqual(Array.from(id.slice(5, 10)), [0x43, ...def.identity.family, ...def.identity.model]);
  for (const o of [V, M, S]) assert.deepEqual(await o.fetch(u.api), ram(o.key), o.key);
  assert.equal(S.nameField.get(await S.fetch(u.api)), S.nameField.get(S.init()));
});

test('W7: every setting of the editor arrives, at both ends of its range', { skip, timeout: 900000 }, async (t) => {
  let n = 0;
  for (const o of [V, R, M, S]) {
    const u = await open(), d = o.init();
    if (o === V) for (let e = 0; e < 4; e++) d[F.elementAt(e)] |= 128;
    u.ctx.data.system = await S.fetch(u.api); u.send(o.sendAll.build(d, u.ctx), 300);
    assert.deepEqual(await o.fetch(u.api), F.asDumped(o.key, d), `${o.key} as a whole`);
    for (const end of ['max', 'min']) {
      u.say([], 1200); // after a dump it takes in, but does not work through, messages for a second
      for (const p of o.params) {
        const v = view(p, d);
        // left out: the switches that would close the way (device number, protection), the types (their own test), more than three insertions; of the keys every sixth
        if (v.hidden || /type$|^e\don$|_ins$|^protect$|^dev$/.test(p.key) || (o === R && /\d\d$/.test(p.key) && Number(/\d+$/.exec(p.key)[0]) % 6)) continue;
        const value = v.options ? v.options.at(end === 'max' ? -1 : 0)[0] : paramRange(v)[end];
        writeShown(d, p, value, u.ctx); u.send(o.sendParam(p, value, d, u.ctx)); n++;
      }
      const now = await o.fetch(u.api), want = F.asDumped(o.key, d), bad = o.params.filter((p) => !view(p, d).hidden && readParam(now, p) !== readParam(want, p)).map((p) => `${p.key} ${readParam(now, p)} for ${readParam(want, p)}`);
      assert.deepEqual(bad, [], `${o.key} ${end}`);
      if (o !== M) assert.deepEqual(now, want, `${o.key} ${end}`); // a send taken from the voice shows the voice's own amount there
    }
  }
  t.diagnostic(`${n} settings`);
});

test('W7: every effect type with its settings', { skip, timeout: 600000 }, async () => {
  const u = await open();
  for (const [o, fx, types] of [[V, 0, D.INSERTIONS], [R, 0, D.INSERTIONS], ...D.SYSTEM_EFFECTS.map((l, i) => [M, i + 1, l])]) {
    const d = o.init(); u.send(o.sendAll.build(d, u.ctx), 200);
    for (let type = types.length; type; type--) { const p = by(o, `fx${fx}type`); writeShown(d, p, type, u.ctx); u.send(o.sendParam(p, type, d, u.ctx)); assert.deepEqual(await o.fetch(u.api), F.asDumped(o.key, d), `${o.key} ${types[type - 1][0]}`); }
  }
});

test('W7: memories, sounds by number, the list of tones', { skip, timeout: 900000 }, async () => {
  const u = await open(), { api, ctx } = u;
  for (const [o, bank, no] of [[V, 0, 0], [V, 0, 127], [R, 0, 1]]) {
    const d = o.setName(o.init(), `Mine ${no}`);
    u.send(o.slots.store(bank, no, ctx, d), 200); assert.ok(await o.slots.stored(api, bank, no, d));
    u.send(o.slots.recall(bank, no, ctx), 60); assert.deepEqual(await o.fetch(api), d);
  }
  for (let i = 0; i < 128; i += 9) for (const bank of [2, 3]) assert.equal(V.name(await V.slots.fetch(api, bank, i)), F.VOICE_BANKS[bank][1] === 3 ? D.PRESET_VOICES[i] : D.GM_VOICES[i]);
  for (const bank of [2, 3]) for (let i = 0; i < R.slots.count(bank); i++) assert.equal(R.name(await R.slots.fetch(api, bank, i)), (bank === 2 ? D.PRESET_KITS : D.GM_KITS)[i]);
  // a voice changed in the part is gone when its number is chosen again: the part is an edit buffer
  const v = V.setName(V.init(), 'Changed'); u.send(V.slots.recall(0, 127, ctx), 60); u.send(V.sendAll.build(v, ctx), 200); assert.equal(V.name(await V.fetch(api)), 'Changed');
  u.send(V.slots.recall(0, 127, ctx), 60); assert.equal(V.name(await V.fetch(api)), 'Mine 127');
  // the song has no voices of its own, and none is made
  assert.equal(V.slots.name(await V.slots.fetch(api, 1, 3)), ''); u.send(V.slots.store(1, 3, ctx, v), 300); assert.ok(!(await V.slots.stored(api, 1, 3, v)));
  // tones: only those in the list answer; storing one keeps the others
  for (const no of [0, 77, 127]) {
    const d = T.setName(T.init(), `Tone${no}`); for (const p of T.params) { const w = view(p, d); if (!w.hidden) writeShown(d, p, w.options ? w.options.at(-1)[0] : paramRange(w).max, ctx); }
    delete ctx.data.x; const msgs = T.slots.store(0, no, ctx, d); assert.ok(await def.beforeWrite(api, msgs)); u.send(msgs, 200);
    assert.ok(await T.slots.stored(api, 0, no, d), String(no));
  }
  assert.deepEqual([await T.slots.fetchName(api, 0, 0), await T.slots.fetchName(api, 0, 5), await T.slots.fetchName(api, 0, 77), await T.slots.fetchName(api, 0, 127)], ['Tone0', '', 'Tone77', 'Tone127']);
});

test('W7: at most three channels through an insertion effect', { skip, timeout: 300000 }, async () => {
  const u = await open(), d = M.init(); u.send(M.sendAll.build(d, u.ctx), 200);
  for (const n of [8, 9, 10]) { const p = by(M, `p${n}_ins`); writeShown(d, p, 1, u.ctx); u.send(M.sendParam(p, 1, d, u.ctx), 30); }
  assert.deepEqual(await M.fetch(u.api), d);
  u.say(F.change(u.ctx, 4, 0, 0x10, d[0x10] | 1), 60); assert.deepEqual(await M.fetch(u.api), d, 'a fourth is refused');
  const p = by(M, 'p9_kind'); writeShown(d, p, 1, u.ctx); u.send(M.sendParam(p, 1, d, u.ctx), 60); assert.deepEqual(await M.fetch(u.api), d, 'also after a drum voice was put on a channel with one');
});

test('W7: Store in the song keeps the setup; the unit loads the files of the Disk page and saves them again byte for byte', { skip, timeout: 900000 }, async (t) => {
  const K = await import('../js/devices/defs/yamaha-w7-disk.js'), { buildFloppy } = await import('../js/core/disk/fatwrite.js'), { writeSmf } = await import('../js/core/midi/smf.js');
  const u = await open(), shows = () => unit.text().join(' '), song = F.setName(M.init(), 'Kept Song'); song[F.partAt(3) + 2] = 51; song[0x77] = 70;
  for (const c of [1, 2, 9]) song[F.partAt(c)] |= 64; song[0x10] = 6; song[0x0e] = 2; for (const part of F.storeSong(u.ctx, M.sendAll.build(song, u.ctx))) { u.send(part); u.say([], F.AFTER_DUMP); } unit.key(0, 600); unit.key(0x1f, 600);
  unit.key(0x2c, 1500); assert.notEqual(F.nameOf(await M.fetch(u.api)).trim(), 'Kept Song'); u.say([], 1500); unit.key(0x2a, 2500);
  const back = await M.fetch(u.api), want = F.asDumped('multi', song); assert.deepEqual(back.slice(0, 0x70).filter((_x, i) => ![0x0d, 0x0f, 0x11, 0x4e, 0x4f].includes(i)), want.slice(0, 0x70).filter((_x, i) => ![0x0d, 0x0f, 0x11, 0x4e, 0x4f].includes(i))); assert.deepEqual(back.slice(0x80), want.slice(0x80)); u.say([], 1500);
  // the disk
  const go = () => { let asked = false; unit.key(0x31, 100); for (let i = 0; i < 400 && !/ompleted/.test(shows()); i++) { if (/sure/.test(shows()) && !asked) { asked = true; unit.key(0x2c, 100); } unit.ms(200); } assert.match(shows(), /ompleted/); unit.ms(2000); }, KEY = { ALL: 0x1f, SNG: 0x20, SV: 0x21, VCE: 0x23 };
  const save = async (kind) => { unit.fd.disk = buildFloppy([], '720'); unit.key(0, 600); unit.key(5, 2500); unit.key(0x20, 900); unit.key(KEY[kind], 1500); go(); const r = await K.openFiles([{ name: 'x', bytes: Uint8Array.from(unit.fd.disk) }]); assert.equal(r.files.length, 1); return r.files[0].f; };
  const load = (kind, bytes) => { unit.back(START); unit.fd.disk = K.diskImage([{ name: `TEST.${K.KINDS[kind].ext}`, bytes }]); unit.fd.cyl = 0; unit.key(0, 600); unit.key(5, 2500); unit.key(0x21, 900); unit.key(KEY[kind], 4500); go(); };
  const f = await save('ALL'); assert.equal(f.songs.length, 16); assert.equal(F.nameOf(f.songs[0].multi).trim(), 'Kept Song'); assert.equal(f.songs[0].multi[0x77], 70);
  const midi = writeSmf({ tempo: 400000, tracks: [{ name: 'x', events: [{ tick: 288, bytes: [0xff, 0x51, 3, 15, 66, 64] }, { tick: 0, bytes: [0xff, 0x58, 4, 6, 3, 24, 8] }] }, ...[0, 9].map((ch) => ({ name: 'y', events: Array.from({ length: 200 }, (_, i) => [{ tick: i * 37, bytes: [0x90 | ch, 40 + (i % 30), 1 + (i % 127)] }, { tick: i * 37 + 1 + i * 20, bytes: [0x80 | ch, 40 + (i % 30), 0] }]).flat() }))] });
  F.setName(f.voices[5], 'From disk'); F.setName(f.drums[1], 'Kit disk'); f.map[1] |= 2; f.tones = [...f.tones, { no: 9, data: F.setName(T.init(), 'Nine') }].sort((a, b) => a.no - b.no); f.songs[2] = { no: 2, ...K.midiToSong(midi, f.songs[2].multi, 'Notes').song };
  for (const kind of ['ALL', 'VCE', 'SV', 'SNG']) {
    const bytes = K.writeFile({ ...f, kind, songs: kind === 'ALL' ? f.songs : [f.songs[2]] }); load(kind, bytes); assert.deepEqual(K.writeFile(await save(kind)), bytes, kind);
    if (kind === 'ALL') { const v = F.parseDump(u.say(F.askDump(u.ctx, 'voice', 3, 5), 2500).at(-1)); assert.equal(F.nameOf(v.data).trim(), 'From disk'); }
  }
  t.diagnostic('4 kinds of files loaded and saved again');
});
