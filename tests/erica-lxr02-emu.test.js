// The LXR-02 editor against the unit's own program 1.6.1, run in an emulator (tools/erica/lxr02_unit.py): every value of
// every setting, what its display then says, its list of targets, whole kits and its kit files. It stands in for a hardware
// check. Skipped when the update, the tool or Python with Unicorn is absent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import def from '../js/devices/defs/erica-lxr02.js';
import * as D from '../js/devices/defs/erica-lxr02-data.js';

const IMAGE = 'Z:/firmwares/Erica Synths/LXR-02/LXR_V2_V1.6.1_16_11_2022.img', TOOL = 'tools/erica/lxr02_steps.py';
const python = () => existsSync(IMAGE) && existsSync(TOOL) && spawnSync('python', ['-c', 'import unicorn']).status === 0;
const skip = python() ? false : 'firmware or tools not present';
function unit(steps) {
  const r = spawnSync('python', [TOOL], { input: JSON.stringify({ image: IMAGE, steps }), encoding: 'utf8', maxBuffer: 1 << 28 });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
}
const kit = def.objects[0], PAGES = 0x0803bdf0, VOICE_ROWS = 8;
const u16 = (b, i) => b[i] | (b[i + 1] << 8);
/** The unit's short words for the ones the editor writes out. */
const SHORT = {
  Sine: 'sin', Triangle: 'tri', Saw: 'saw', Rectangle: 'rec', Noise: 'noi', 'Saw up': 'sup', 'Saw down': 'sdn', Square: 'sqr', Random: 'rnd', 'Exp. saw up': 'xup', 'Exp. saw down': 'xdn', Notch: 'nch', Peak: 'pek',
  'Stereo 1': 'st1', 'Stereo 2': 'st2', Drive: 'drv', 'Ring modulator': 'rng', Compressor: 'cmp', Delay: 'del', Tube: 'tub', Fold: 'fld', Clip: 'clp', 'Ping pong': 'pp', ...Object.fromEntries(D.VOICES.map((v, i) => [v, `v${i + 1}`])),
};

test('LXR-02: every value of every setting arrives, and the display says what the editor says', { skip }, () => {
  const rom = unit([['rom', PAGES, 16 * 0xc0]])[0], where = new Map();
  for (const page of [0, 1, 2, 3, 4, 5, 6, 10, 15]) for (let row = 0; row < VOICE_ROWS; row++) for (let col = 0; col < 8; col++) {
    const P = u16(rom, page * 0xc0 + row * 24 + 8 + 2 * col);
    if (P && !where.has(P)) where.set(P, [page, row, col]);
  }
  const plan = [];
  for (const p of D.PARAMS) {
    const values = p.options ? p.options.map(([v]) => v) : Array.from({ length: p.max - p.min + 1 }, (_, v) => v), d = D.initKit();
    const msgs = values.map((v) => { if (p.set) p.set(d, v); else d[p.offset] = v; return kit.sendParam(p, v, d, { channel: 0 }).flat(); });
    plan.push({ p, values, msgs, at: where.get(p.P) });
  }
  assert.deepEqual(plan.filter((x) => !x.at).map((x) => x.p.key), ['morph'], 'every setting but the morph kit is on a page of the unit');
  const out = unit(plan.flatMap(({ msgs, at, p }) => [['texts', ...(at ?? [0, 0, 0]), msgs], ['values'], ['midi', msgs[0]], ['values'], ...(p.P === 234 ? [['midi', msgs[1]]] : [])]));
  let i = 0, shown = 0;
  for (const { p, values, msgs, at } of plan) {
    const texts = out[i], last = out[i + 1], first = out[i + 3]; i += p.P === 234 ? 5 : 4;
    assert.equal(last[p.P], values.at(-1), `${p.key}: last value`); assert.equal(first[p.P], values[0], `${p.key}: first value`);
    assert.ok(msgs.length === values.length);
    if (!at) continue;
    values.forEach((v, k) => {
      const text = texts[k].toLowerCase().replace(/^- /, '-'), ours = p.options ? p.options[k][1] : null;
      if (p.target) { assert.ok(v ? text.length > 2 : /off|^$/.test(text), `${p.key} ${v}: ${text}`); return; }
      const want = ours == null ? (p.key.startsWith('pan') ? String(v - 63) : (p.format?.(v) ?? String(v)).replace('+', '')) : (SHORT[ours] ?? ours).toLowerCase();
      assert.equal(text, want, `${p.key} ${v}`); shown++;
    });
  }
  assert.equal(shown, 19762, 'values compared with the display');
});

test('LXR-02: the unit\'s list of targets, and the words for them', { skip }, () => {
  const [list, spans] = unit([['rom', 0x0803b114, 229 * 4], ['rom', 0x0803b108, 12]]);
  assert.deepEqual(D.TARGETS, Array.from({ length: 229 }, (_, i) => u16(list, i * 4 + 2)));
  assert.deepEqual(D.SPAN.flat(), spans);
  const places = D.TARGETS.map((_, i) => i).filter((i) => i > 1 && D.overMidi(i));
  const [texts] = unit([['texts', 0, 6, 7, places.map((i) => D.control(0, 167, D.TARGETS[i]).flat())]]);
  const words = { frequncy: 'freq', resnance: 'reso', panning: 'pan', repeatct: 'repeat', samplert: 'sample rate', overdriv: 'overdrive', freqcy: 'frequency', clsd: 'closed', open: 'open', amount: 'amount', coarse: 'coarse', fine: 'fine', attack: 'attack', decay: 'decay', slope: 'slope', gain: 'gain', waveform: 'waveform', volume: 'volume', mix: 'mix' };
  places.forEach((i, k) => {
    const t = texts[k].toLowerCase(), w = Object.keys(words).find((x) => t.includes(x));
    assert.ok(w && D.targetLabel(i).toLowerCase().includes(words[w]), `${i}: ${texts[k]} / ${D.targetLabel(i)}`);
  });
});

test('LXR-02: whole kits, kit files, choosing kits and patterns, and what is ignored', { skip }, () => {
  let s = 7; const rnd = (n) => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s % n; };
  const random = () => { const d = D.putName(D.initKit(), 'Ab cd 9'); for (const p of D.PARAMS) { const v = p.options ? p.options[rnd(p.options.length)][0] : rnd(p.max + 1); if (p.set) p.set(d, v); else d[p.offset] = v; } return d; };
  const a = random(), b = random(), all = kit.sendAll.build(a, { channel: 3 }).flat();
  const out = unit([
    ['poke', 0x200216c7, [3]], ['midi', all], ['values'], ['save', 5],
    ['load', 12, [...b]], ['midi', kit.slots.recall(0, 12, { channel: 3 })], ['values'],
    ['midi', def.objects[1].params[0].send(41, { channel: 3 })], ['ram', 0x2005bec0, 1],
    ['midi', [0xb9, 9, 1]], ['midi', [0xf0, 0x7e, 0x7f, 6, 1, 0xf7]], ['values'],
  ]);
  const same = (got, d, what) => { for (const p of D.PARAMS) assert.equal(got[p.P], d[p.offset], `${what} ${p.key}`); for (let v = 0; v < 6; v++) if (d[D.at(167 + v)]) assert.equal(got[161 + v], d[D.at(161 + v)], `${what}: voice of LFO ${v + 1}`); };
  same(out[2], a, 'sent');
  assert.equal(out[3][0].slice(0, 3), '05-'); assert.match(out[3][0], /\.snd$/); assert.equal(out[3][1].length, D.SIZE, 'the size of a kit file');
  same(out[3][1].slice(8), a, 'saved by the unit');
  same(out[6], b, 'loaded'); assert.deepEqual(out[6], [...b.slice(8)], 'the file as we wrote it');
  assert.deepEqual(out[8], [41]);
  assert.deepEqual(out[11], out[6], 'another channel and system exclusive change nothing');
});
