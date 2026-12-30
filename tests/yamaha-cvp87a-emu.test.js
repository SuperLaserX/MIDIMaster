// The CVP-87A's own program in the emulator (tools/yamaha/cvp87a_emu.mjs) with the editor's messages. Skipped without its ROM image.
import test from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T, isPanel, isTuning, panelDump, tuningDump } from '../js/devices/defs/yamaha-cvp87a.js';
import { Cvp87a, haveRom } from '../tools/yamaha/cvp87a_emu.mjs';

const ctx = { channel: 0 }, [panel, tuning, channels, drums] = def.objects, skip = haveRom() ? false : 'no ROM image', param = (o, key) => o.params.find((p) => p.key === key);
let unit; const start = () => { if (!unit) { unit = new Cvp87a(); unit.ms(9500); } return unit; };
const list = (m) => (!m.length ? [] : Array.isArray(m[0]) ? m : [m]);
/** Sends messages; what the unit answers as whole messages (without clock and active sensing), and what goes to its tone generator. */
function talk(msgs, ms = 150) {
  const m = start(), tone = []; m.out = []; m.chipWrite = (o, v) => { if (o === 0x8018) tone.push(v); };
  for (const x of msgs) m.rx.push(...x); m.ms(ms + msgs.flat().length * 0.4); m.chipWrite = null;
  const out = []; let now = null; for (const b of m.out) { if (b >= 0xf8) continue; if (b === 0xf0) now = [b]; else if (now) { now.push(b); if (b === 0xf7) { out.push(Uint8Array.from(now)); now = null; } } }
  return { out, tone, lost: m.lost };
}
const both = () => { const { out } = talk([T.ask(ctx)], 900); return [out.find(isPanel), out.find(isTuning)]; }, read = () => panel.receive(both()[0], panel.init(), ctx);
const now = (p, d) => (p.get ? p.get(d) : d[p.offset]);

test('CVP-87A program: panel settings and tuning are read', { skip }, () => {
  const [a, b] = both(); assert.ok(a && b); assert.deepEqual(panelDump(panel.receive(a, panel.init(), ctx)), Array.from(a)); assert.deepEqual(tuningDump(tuning.receive(b)), Array.from(b)); assert.ok(def.recognise(talk([T.ask(ctx, 0x7d)], 400).out[0]));
});

test('CVP-87A program: every value of every list, and the ends of every range, are taken as the page means them', { skip }, () => {
  for (const x of list(param(panel, 'solo').send(127, ctx)).concat([param(panel, 'mode').send(1, ctx)[0]])) talk([x]);
  for (const p of panel.params.filter((x) => x.offset < 22 && !['solo'].includes(x.key))) {
    const values = p.options ? p.options.map(([v]) => v).filter((v) => !(p.key === 'pedal' && v === 1)) : [p.min, p.max]; if (p.key === 'mode') values.push(1); if (p.options?.length > 30) values.splice(3, values.length - 6);
    for (const v of values) { const d = read(); if (p.set) p.set(d, v); else d[p.offset] = v; const { lost } = talk(list(p.send(v, ctx, d)).filter((x) => x.length !== 5), 60); assert.equal(lost, 0); assert.equal(now(p, read()), v, `${p.label} ${v}`); }
  }
});

test('CVP-87A program: a whole panel and a whole tuning are taken', { skip }, () => {
  const d = read(); for (const [k, v] of [['voice', 7], ['volume', 96], ['style', 7], ['variation', 1], ['rhythm', 80], ['chord1', 81], ['chord2', 82], ['bass', 83], ['split', 60], ['mode', 2], ['voice2', 21], ['balance', 48], ['reverb', 3], ['depth', 37], ['pedal', 2]]) d[param(panel, k).offset] = v; param(panel, 'tempo').set(d, 200);
  const t = Uint8Array.from({ length: 88 }, (_, i) => (i - 44) & 255); talk([panelDump(d), tuningDump(t)], 700); const [a, b] = both(), e = panel.receive(a, panel.init(), ctx);
  for (const p of panel.params.filter((x) => x.offset < 22 && !['solo', 'soloStyle'].includes(x.key))) assert.equal(now(p, e), now(p, d), p.label); assert.deepEqual(Array.from(tuning.receive(b)), Array.from(t));
  const c = Uint8Array.from(t), k = tuning.params; for (const [i, v] of [[0, 44], [39, -2], [87, -44]]) { k[i].set(c, v); talk(k[i].send(v), 60); } assert.deepEqual(Array.from(tuning.receive(both()[1])), Array.from(c)); talk([tuningDump(tuning.init())], 300);
});

test('CVP-87A program: channels, chords and drum sounds reach its tone generator', { skip }, () => {
  talk([[0xf0, 0x43, 0x73, 0x34, 0x15, 0xf7]], 300); const has = (tone, ...b) => assert.ok(tone.some((_, i) => b.every((x, j) => tone[i + j] === x)), `${b.map((x) => x.toString(16))} in ${tone.map((x) => x.toString(16)).join(' ')}`);
  for (const [k, v, ...b] of [['voice2', 59, 0xd2, 59], ['pan2', 0x49, 0xb2, 10, 0x49], ['reverb2', 9, 0xb2, 91, 9], ['modulation2', 0x70, 0xb2, 1, 0x70], ['bend2', 12, 0xb2, 0x3e, 12], ['coarse2', 76, 0xb2, 13, 12], ['coarse2', 52, 0xb2, 13, 0x4c], ['fine2', 96, 0xb2, 12, 0x2b], ['fine2', 32, 0xb2, 12, 0x6b], ['fine2', 64, 0xb2, 12, 0]]) has(talk(param(channels, k).send(v, ctx), 60).tone, ...b);
  for (const [k, v, ...b] of [['rev54', 16, 0xbe, 0x68, 54, 0xbe, 0x69, 16], ['pan54', 0x20, 0x68, 54, 0xb2, 0x6b, 0x20]]) has(talk(param(drums, k).send(v, ctx), 60).tone, ...b);
  talk([[0xf0, 0x43, 0x73, 0x34, 0x13, 0xf7]], 300); const n = param(panel, 'abc'); for (const [v] of n.options.slice(1)) { talk([n.send(v, ctx)]); assert.equal(unit.ram[0x1922] & 127, v); }
});
