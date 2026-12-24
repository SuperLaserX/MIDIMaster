// The Perkons HD-01 editor against the unit's own program 1.3.0, run in an emulator (tools/erica/perkons_unit.py): every
// value of every controller in both modes, what its knobs and switches send, notes and patterns, its kit files and its
// settings files both ways. It stands in for a hardware check. Skipped when the update, the tool or Unicorn is absent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import def from '../js/devices/defs/erica-perkons-hd01.js';
import * as D from '../js/devices/defs/erica-perkons-hd01-data.js';

const IMAGE = 'Z:/firmwares/Erica Synths/Perkons HD-01/perkons_v1.3.0-0-force.img', TOOL = 'tools/erica/perkons_steps.py';
const python = () => existsSync(IMAGE) && existsSync(TOOL) && spawnSync('python', ['-c', 'import unicorn']).status === 0;
const skip = python() ? false : 'firmware or tools not present';
function unit(steps, files = {}) {
  const r = spawnSync('python', [TOOL], { input: JSON.stringify({ image: IMAGE, steps, files }), encoding: 'utf8', maxBuffer: 1 << 28 });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
}
const [kit, patterns] = def.objects, text = new TextEncoder();
const path = (f) => `system/${f}`, filesOf = (s, channel) => Object.fromEntries(D.FILES.map((f) => [path(f), [...text.encode(D.settingsFile(f, s, channel))]]));
let seed = 7; const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
const words = (d) => [0, 1, 2, 3].map((v) => Array.from({ length: 11 }, (_, i) => D.word(d, v, i)));
/** Settings with numbers of their own, no two alike in a table. */
function custom(multi) {
  const s = D.initSetup(), pick = () => { const a = Array.from({ length: 120 }, (_, i) => i); for (let i = 119; i > 0; i--) { const j = rnd(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  s.set(pick().slice(0, 44), D.DEVICE); for (let v = 0; v < 4; v++) s.set(pick().slice(0, 11), D.DEVICE + D.TABLE + 11 * v);
  s[0x1d] = multi; [4, 9, 15, 0].forEach((c, v) => { s[0x1e + v] = c; }); [60, 35, 127, 1].forEach((n, v) => { s[0x23 + v] = n; }); s[0x1b] = 1;
  return s;
}

test('Perkons: every value of every controller, SINGLE and MULTI, factory and own numbers', { skip }, () => {
  let checked = 0;
  const multi = D.initSetup(); multi[0x1d] = 1;
  for (const [s, channel] of [[D.initSetup(), 0], [multi, 0], [custom(0), 6], [custom(1), 6]]) {
    const ctx = { channel, data: { setup: s } }, d = new Uint8Array(D.SIZE), msgs = [], want = [];
    for (const p of D.PARAMS.filter((x) => x.voice != null)) for (const v of p.options ? [0, 1, 2] : Array.from({ length: 128 }, (_, i) => i)) {
      p.set(d, v); if (p.key === 'p23') D.putWord(d, 2, D.ID.P2, v * 516);
      const m = kit.sendParam(p, v, d, ctx); assert.equal(m.length, 1); msgs.push(m[0]); want.push(words(d));
    }
    const [got] = unit([['each', msgs]], filesOf(s, channel));
    got.forEach((g, i) => { assert.deepEqual(g, want[i], `message ${msgs[i]}`); checked++; });
  }
  assert.equal(checked, 4 * (32 * 128 + 12 * 3));
});

test('Perkons: what the raw controller values 0-127 of a switch pick, and what is ignored', { skip }, () => {
  const msgs = Array.from({ length: 128 }, (_, v) => [0xb0, 80, v]);
  const [got, , before, , after] = unit([['each', msgs], ['midi', [0xb0, 70, 9]], ['values'], ['midi', [0xb1, 70, 99, 0xf0, 0x7e, 0x7f, 6, 1, 0xf7, 0xe0, 1, 2, 0xd0, 9, 0xb0, 114, 5]], ['values']]);
  got.forEach((g, v) => assert.equal(g[0][D.ID.FILTER], D.stored(D.ID.FILTER, v)));
  assert.deepEqual(after, before);
  const s = D.initSetup(); s[0x1c] = 0;
  assert.deepEqual(unit([['values'], ['midi', [0xb0, 70, 99]], ['values']], filesOf(s, 0)).filter(Boolean).map((x) => x[0][0]), [0, 0], 'CC in off');
});

test('Perkons: the editor reads what the unit\'s knobs and switches send', { skip }, () => {
  for (const [s, channel] of [[D.initSetup(), 0], [custom(1), 0]]) {
    const steps = [], want = [];
    for (let n = 0; n < 60; n++) {
      if (n % 5 < 3) { const v = rnd(4), i = rnd(8), x = rnd(65536); steps.push(['knob', 8 * v + i, x], ['sent']); want.push([v, i, x]); }
      else { const e = rnd(12), x = rnd(3); steps.push(['switch', e, x], ['sent']); want.push([Math.floor(e / 3), [D.ID.FILTER, D.ID.MODE, D.ID.ALGO][e % 3], x]); }
    }
    const out = unit(steps, filesOf(s, channel)).filter((_, i) => i % 2), last = new Map(); let heard = 0;
    out.forEach((sent, n) => {
      const [v, i, x] = want[n], d = new Uint8Array(D.SIZE), cc = i >= 8 ? x * 63 : x >> 9, key = `${v}.${i}`;
      for (const m of sent) { assert.ok(D.take(s, d, m, { channel })); assert.equal(D.read(d, v, i), i >= 8 ? x : cc, `voice ${v + 1} setting ${i}`); heard++; }
      if (last.get(key) !== cc && last.has(key)) assert.equal(sent.length, 1, `${key} says so`);
      last.set(key, cc);
    });
    assert.ok(heard > 40, `${heard} messages`);
  }
});

test('Perkons: notes and patterns', { skip }, () => {
  const s = custom(1), one = custom(0), ctx = { channel: 6, data: { setup: s } };
  const a = unit([['midi', [0x99, 50, 77]], ['triggers'], ['midi', patterns.params[0].send(41, ctx)], ['cued'], ['midi', [0xc4, 64]], ['cued']], filesOf(s, 6));
  assert.deepEqual(a[1][1], [1, 50, 77]); assert.equal(a[1].filter((t) => t[0]).length, 1); assert.equal(a[3], 41); assert.equal(a[5], 41);
  const b = unit([['midi', [0x96, 127, 30]], ['triggers'], ['midi', [0x96, 50, 30]], ['triggers'], ['midi', patterns.params[0].send(7, { channel: 6, data: { setup: one } })], ['cued']], filesOf(one, 6));
  assert.deepEqual(b[1].map((t) => t[0]), [0, 0, 1, 0]); assert.deepEqual(b[3].map((t) => t[0]), [0, 0, 0, 0]); assert.equal(b[5], 7);
});

test('Perkons: kit files, written as the unit writes them and read as it reads them', { skip }, () => {
  const kits = [D.initKit(), new Uint8Array(D.SIZE)];
  for (let n = 0; n < 12; n++) { const d = D.initKit(); for (const p of D.PARAMS) { const v = p.options ? p.options[rnd(p.options.length)][0] : rnd(128); if (p.set) p.set(d, v); else d[p.offset] = v; } D.putWord(d, 1, 2, rnd(65536)); kits.push(d); }
  const out = unit(kits.flatMap((d, n) => [['save', 3, n, [...d]], ['load', 4, n, [...D.toFile(d)]]]));
  kits.forEach((d, n) => {
    const [name, bytes] = out[2 * n], [ok, ram] = out[2 * n + 1];
    assert.equal(name, `BANKS/03/KITS/${D.two(n)}.KIT`); assert.deepEqual(bytes, [...D.toFile(d)], `kit ${n} written`); assert.deepEqual(D.fromFile(Uint8Array.from(bytes)), d);
    assert.equal(ok, 1); assert.deepEqual(ram, [...d], `kit ${n} read`);
  });
});

test('Perkons: settings files, both ways', { skip }, () => {
  const first = unit([['settings'], ...D.FILES.map((f) => ['file', path(f)])]);
  const flat = (r, channel) => { const d = Uint8Array.from(r.flat()); assert.equal(d[0x22], channel); d[0x22] = 0; return d; };
  assert.deepEqual(flat(first[0], 0), D.initSetup(), 'factory settings');
  D.FILES.forEach((f, i) => assert.equal(D.settingsFile(f, D.initSetup(), 0), new TextDecoder().decode(Uint8Array.from(first[i + 1])), `${f} as the unit writes it`));
  for (let n = 0; n < 6; n++) {
    const s = custom(n % 2); for (const p of D.SETUP_PARAMS) if (p.options) s[p.offset] = p.options[rnd(p.options.length)][0];
    assert.deepEqual(flat(unit([['settings']], filesOf(s, n))[0], n), s, `settings ${n}`);
  }
});
