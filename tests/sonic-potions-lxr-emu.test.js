// The LXR editor against the unit's own programs 0.37, both from its FIRMWARE.BIN and run in emulators: the main board
// (tools/sonic-potions/lxr_board.py) and the panel with its display and card (lxr_panel.mjs). They stand in for a hardware check.
// Skipped when the firmware, the tools or Python with Unicorn is absent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import def from '../js/devices/defs/sonic-potions-lxr.js';
import * as D from '../js/devices/defs/sonic-potions-lxr-data.js';
import * as F from '../js/devices/defs/sonic-potions-lxr-files.js';

const IMAGE = 'Z:/firmwares/Sonic Potions/LXR/FIRMWARE.BIN', PANEL = '../tools/sonic-potions/lxr_panel.mjs', BOARD = 'tools/sonic-potions/lxr_board.py';
const there = () => existsSync(IMAGE) && existsSync(BOARD) && existsSync('tools/sonic-potions/lxr_panel.mjs') && spawnSync('python', ['-c', 'import unicorn']).status === 0;
const skip = there() ? false : 'firmware or tools not present';
const { Panel, BUTTON, parts } = skip ? {} : await import(PANEL);
const [kit, , patterns, globals] = def.objects;
function board(steps) {
  const r = spawnSync('python', [BOARD], { input: JSON.stringify({ image: IMAGE, steps }), encoding: 'utf8', maxBuffer: 1 << 28 });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
}
const rom = () => parts(readFileSync(IMAGE)).avr;
const at = (list, seq) => { for (let i = 0; i <= list.length - seq.length; i++) if (seq.every((x, k) => list[i + k] === x)) return i; return -1; };
const start = (files, line = (b) => (b === 0xf0 ? [0xf0] : [])) => new Panel({ files, board: line }).run(4000);
let seed = 7; const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
function randomKit(name) { const d = D.putName(D.initKit(), name); for (const p of D.PARAMS) { const v = p.options ? p.options[rnd(p.options.length)][0] : rnd(p.max + 1); if (p.set) p.set(d, v); else d[p.offset] = v; } return d; }
function randomSet(name) {
  let d = F.initSet(name);
  for (let p = 0; p < F.PATTERNS; p++) {
    const hits = new Map();
    for (let i = 0; i < 60; i++) { const track = rnd(7), step = rnd(128); hits.set(track * 128 + step, { track, step, vel: rnd(128), prob: rnd(128), pitch: rnd(128), nr1: rnd(2) ? 255 : F.numberOf(D.TARGETS[1 + rnd(204)]), val1: rnd(128), nr2: rnd(2) ? 255 : F.numberOf(D.TARGETS[1 + rnd(204)]), val2: rnd(128) }); }
    d = F.withHits(d, p, [...hits.values()]);
    d[F.nextAt(p)] = rnd(15); d[F.repeatAt(p)] = rnd(128);
    for (let t = 0; t < 7; t++) d[F.lengthAt(p, t)] = rnd(16);
  }
  d[F.SHUFFLE] = 41;
  return d;
}
/** The unit's words for those the editor writes out. */
const SHORT = { Sine: 'sin', Triangle: 'tri', Saw: 'saw', Rectangle: 'rec', Noise: 'noi', Cymbal: 'cym', 'Saw up': 'sup', 'Saw down': 'sdn', Square: 'sqr', Random: 'rnd', 'Exp. saw up': 'xup', 'Exp. saw down': 'xdn', Notch: 'nch', Peak: 'pek', 'Stereo 1': 'st1', 'Stereo 2': 'st2', Any: 'any', ...Object.fromEntries(D.VOICES.map((v, i) => [v, `v${i + 1}`])) };
const shownAs = (text) => (SHORT[text] ?? text.replace(/^Sample /, '').replace(/^\d+ ([A-G]#?)(\d+)$/, '$1$2').replace(/^([A-G]#?)10$/, '$1:')).toLowerCase(); // (the unit's octave 10 is a colon)

test('LXR: the settings of a kit are on the unit\'s pages; every kind of value goes through the main board to the display', { skip }, () => {
  const r = rom(), first = at(r, [88, 0, 94, 0, 108, 0]) - 8 - 7 * 24, where = new Map();
  for (let v = 0; v < 7; v++) for (let page = 0; page < 8; page++) for (let col = 0; col < 8; col++) { const o = first + (v * 8 + page) * 24 + 8 + col * 2, P = r[o] | (r[o + 1] << 8); if (P && P < D.COUNT && !where.has(P)) where.set(P, [v, page, col]); }
  assert.deepEqual(D.PARAMS.filter((p) => !where.has(p.P)).map((p) => p.key), ['rate'], 'only the sample rate of all voices is on another page (the performance page)');
  const plan = D.PARAMS.filter((p) => where.has(p.P)).map((p) => {
    const all = p.options ? p.options.map(([v]) => v) : [0, 1, 40, 62, 63, 64, 100, 127], values = process.env.LXR_ALL && !p.options ? Array.from({ length: 128 }, (_x, i) => i) : all, d = D.initKit();
    return { p, values, msgs: values.map((v) => { if (p.set) p.set(d, v); else d[p.offset] = v; return kit.sendParam(p, v, d, { channel: 0 }).flat(); }) };
  });
  const out = board([['panel', [0xb2, 0, 0]], ...plan.flatMap((x) => x.msgs.map((m) => ['midi', m]))]).slice(1);
  const unit = start({ 'p000.snd': D.initKit(), 'glo.cfg': F.initGlobals() }).feed([0xc0, 2, D.SAMPLES]).run(20);
  let i = 0, shown = 0;
  for (const { p, values } of plan) {
    const [voice, page, col] = where.get(p.P);
    unit.press(BUTTON.voice(voice)); unit.press(BUTTON.select(page)); unit.run(40); if (unit.text[0].endsWith('<') !== col > 3) { unit.press(BUTTON.select(page)); unit.run(40); } // a page has two halves
    for (const v of values) {
      unit.feed(out[i++][1]).run(14);
      const text = unit.text[1].slice(4 * (col & 3), 4 * (col & 3) + 4).replace(/\s/g, '').toLowerCase(), ours = p.options?.find(([k]) => k === v)?.[1];
      if (p.target) { assert.ok(v ? text.length > 1 : /off|^$/.test(text), `${p.key} ${v}: ${text}`); continue; }
      const want = ours != null ? shownAs(ours) : p.key.startsWith('pan') || p.key.startsWith('fine') ? String(v - 63) : String(v);
      assert.equal(text, want, `${p.key} ${v}: ${unit.text.join('|')}`); shown++;
    }
  }
  assert.ok(shown > 3000, String(shown));
});

test('LXR: the list of targets and its places for each voice', { skip }, () => {
  const r = rom(), T = D.TARGETS, spans = at(r, D.SPAN.flat());
  let i = 0; while (i < r.length && !T.every((P, k) => r[i + 3 * k] === P)) i++;
  assert.ok(i < r.length - 3 * T.length, 'the list, 3 bytes an entry'); assert.ok(spans > 0, 'first and last place of each voice');
});

/** The main board's half of a save: what it answers to the panel's questions. First with made-up answers, to hear the questions. */
function saveThrough(files, memory, run) {
  const sizes = { 1: [2, 8], 3: [2, 4], 5: [1, 2] }, asked = [];
  const line = (answers) => { let mode = null, n = 0; return (b) => {
    if (b === 0xf0) { mode = 0; n = 0; return [0xf0]; }
    if (b > 127) { mode = null; return []; }
    if (mode === 0) { mode = b; return []; }
    if (mode == null || !sizes[mode]) return [];
    n = (n + 1) % sizes[mode][0];
    return n ? [] : answers ? answers.shift() ?? [] : Array(sizes[mode][1]).fill(0);
  }; };
  const first = start(files); let n = first.sent.length; first.board = line(null); run(first); asked.push(...first.sent.slice(n));
  // the same questions to the real main board; its answers in the pieces the panel waits for
  const heard = board([...memory, ['panel', asked]]).at(-1)[1].filter((b) => b < 128), answers = [];
  { let mode = null, k = 0, i = 0; for (const b of asked) { if (b === 0xf0) { mode = 0; k = 0; } else if (b > 127) mode = null; else if (mode === 0) mode = b; else if (sizes[mode] && !(k = (k + 1) % sizes[mode][0])) { answers.push(heard.slice(i, i + sizes[mode][1])); i += sizes[mode][1]; } } assert.equal(i, heard.length, 'every question answered'); }
  const second = start(files); second.board = line(answers); run(second); assert.equal(answers.length, 0);
  return second;
}

test('LXR: files we write load on the unit and reach its memory; files it saves are the same bytes', { skip }, () => {
  const a = randomKit('Kit A'), set = randomSet('Set B'), g = F.initGlobals(); g.set([99, 1, 2, 3, 4, 5, 6, 1, 0, 2, 1, 0, 7, 3, 15, 15, 2, 3, 4, 1, 1, 10]);
  const files = { 'p000.snd': D.initKit(), 'p003.snd': a, 'p002.pat': set, 'p001.prf': F.writeWhole('prf', { name: 'Perf C', kit: a, set, globals: g }), 'p004.all': F.writeWhole('all', { name: 'All D', kit: a, set, globals: g }), 'glo.cfg': F.initGlobals() };
  const want = new Uint8Array(8 * 7 * 128 * 7);
  for (let p = 0; p < 8; p++) for (let t = 0; t < 7; t++) want.set(set.subarray(F.stepAt(p, t, 0), F.stepAt(p, t, 0) + 896), (p * 7 + t) * 896);
  for (const [what, nr, ext, name] of [[1, 2, 'pat', 'Set B'], [3, 1, 'prf', 'Perf C'], [4, 4, 'all', 'All D']]) {
    const unit = start(files), n = unit.sent.length;
    unit.file(false, what, nr); assert.match(unit.shown.join(' '), new RegExp(name));
    const sent = unit.sent.slice(n), out = board([['panel', sent], ['find', [...want.subarray(0, 40)]]]), where = out[1][0];
    assert.ok(where, `${ext}: the first steps are in the main board's memory`);
    const [, mem] = board([['panel', sent], ['mem', where, want.length + 112 + 16 + 224]]); // (a length takes four bytes there)
    assert.deepEqual(mem.slice(0, want.length), [...want], `${ext}: every step`);
    assert.deepEqual(mem.slice(want.length, want.length + 112), [...set.subarray(F.mainAt(0, 0), F.mainAt(0, 0) + 112)], `${ext}: main steps`);
    for (let p = 0; p < 8; p++) assert.deepEqual(mem.slice(want.length + 112 + p * 2, want.length + 114 + p * 2), [set[F.repeatAt(p)], set[F.nextAt(p)]], `${ext}: order ${p}`);
    assert.deepEqual(mem.slice(-224).filter((_x, k) => k % 4 === 0).map((x) => x & 15), [...set.subarray(F.lengthAt(0, 0))], `${ext}: lengths`);
    if (ext !== 'prf' && !process.env.LXR_ALL) continue; // (each takes half a minute)
    // and back: the unit saves what it loaded over an empty number. In between, one message of the main board (the count of
    // samples): a late answer to the load's last question can else be taken for the answer to the save's first one, and the panel waits for ever
    const saved = saveThrough(files, [['panel', sent]], (u) => { u.file(false, what, nr); u.feed([0xc0, 2, D.SAMPLES]).run(20); u.file(true, what, 60); }).card.read(F.cardName(60, ext));
    assert.deepEqual([...saved.slice(8)], [...files[F.cardName(nr, ext)].slice(8)], `${ext}: saved by the unit`);
    const x = F.readFile(F.cardName(60, ext), saved); assert.deepEqual(x.set.slice(8), set.slice(8)); if (x.kit) assert.deepEqual(x.kit.slice(8), a.slice(8));
  }
  const unit = start(files); unit.file(false, 0, 3); unit.file(true, 0, 9); assert.deepEqual([...unit.card.read('p009.snd').slice(8)], [...a.slice(8)], 'a kit');
  const other = start({ ...files, 'glo.cfg': g }); other.file(true, 5); assert.deepEqual([...other.card.read('glo.cfg')], [...g], 'the settings');
});

const PACE = Number(process.env.LXR_PACE ?? 2); // ms a message (def.minGap is more): at 1 ms, the pace of a full cable, the panel loses some
test('LXR: a whole kit sent over MIDI is what the unit then saves; kits and patterns are chosen; other channels are ignored', { skip }, () => {
  const a = randomKit('Sent'), b = randomKit('Seven');
  const out = board([['panel', [0xb2, 0, 0]], ['midi', kit.sendAll.build(a, { channel: 0 }).flat()], ['midi', kit.slots.recall(0, 7, { channel: 0 })], ['midi', kit.sendAll.build(b, { channel: 4 }).flat()], ['midi', [0xf0, 0x7e, 0x7f, 6, 1, 0xf7]]]);
  const unit = start({ 'p000.snd': D.initKit(), 'p007.snd': b, 'glo.cfg': F.initGlobals() });
  for (let i = 0; i < out[1][1].length; i += 3) unit.feed(out[1][1].slice(i, i + 3)).run(PACE);
  unit.file(true, 0, 20);
  const got = D.fromFile(unit.card.read('p020.snd'));
  for (const p of D.PARAMS) assert.equal(got[p.offset], a[p.offset], p.key);
  unit.feed(out[2][1]).run(1000); unit.file(true, 0, 21); assert.deepEqual([...unit.card.read('p021.snd').slice(8)], [...b.slice(8)], 'the kit chosen');
  assert.deepEqual([out[3][1], out[4][1]], [[], []], 'nothing for the panel');
});

test('LXR: the unit plays the pattern as the Pattern page shows it, and tells the pattern it plays', { skip }, () => {
  const line = [[0, 0, 100, 60], [0, 32, 90, 62], [2, 33, 80, 50], [3, 64, 70, 40], [5, 98, 60, 41], [6, 127, 50, 99]];
  const set = F.withHits(F.initSet('Play'), 3, line.map(([track, step, vel, pitch]) => ({ track, step, vel, pitch }))); set[F.nextAt(0)] = 3;
  const g = F.initGlobals(); for (let t = 0; t < 7; t++) g[F.globalAt(`ch${t + 1}`)] = t + 2; g[0] = 0; // an outside clock
  const plain = D.initKit(); for (let t = 0; t < 7; t++) plain[D.at(221 + t)] = 0; // each step's own pitch
  const unit = start({ 'p000.snd': plain, 'p000.all': F.writeWhole('all', { name: 'x', kit: plain, set, globals: g }) }), n = unit.sent.length; unit.file(false, 4, 0);
  const pc = patterns.params[0].send(3, { channel: 0 }), play = [['midi', [0xfa]], ...Array.from({ length: 97 * 2 }, () => [['midi', [0xf8]], ['time', 20]]).flat()];
  const out = board([['panel', unit.sent.slice(n)], ['time', 50], ['midi', pc], ...play]).slice(2).map((x) => x[0]);
  const all = []; let clocks = 0; out.forEach((bytes, i) => { if (i > 1 && i % 2 === 0) clocks++; for (let k = 0; k < bytes.length; k++) if (bytes[k] >> 4 === 9 && bytes[k + 2]) all.push([(bytes[k] & 15) - 1, bytes[k + 2], bytes[k + 1], clocks]); });
  const told = out.flat(); assert.ok(told.some((x, i) => x === 0xc0 && told[i + 1] === 3), 'program change 4 from the unit');
  const bar = all.slice(0, line.length); assert.deepEqual(bar.map((x) => x.slice(0, 3)), line.map(([t, , v, p]) => [t, v, p]));
  bar.forEach((x, i) => assert.ok(Math.abs((x[3] - bar[0][3]) * (128 / 96) - line[i][1]) <= 3, `step ${line[i][1]}: clock ${x[3]}`));
  assert.ok(globals.params.length === F.GLOBAL_SIZE - 1);
});
