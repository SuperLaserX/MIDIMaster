// Yamaha Motif ES: the editor against the unit's own operating system (1.08) in the project's emulator (tools/yamaha/motifes_emu.mjs with
// the images in re/; skipped without them). The wave ROM is not there: messages, memories and screens only. Not a check on hardware.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import def from '../js/devices/defs/yamaha-motif-es.js';
import { readParam, writeShown, paramRange, formatParam } from '../js/core/model/memmap.js';

const TOOL = new URL('../tools/yamaha/motifes_emu.mjs', import.meta.url), emu = existsSync(TOOL) ? await import(TOOL.href) : null;
const skip = emu?.available() ? false : 'no Motif ES image or emulator here', home = process.cwd();
const F = def.format, ctx = { deviceId: 0, channel: 0, data: {}, names: {}, loaded: new Set() }, object = (key) => def.objects.find((o) => o.key === key);
const list = (out) => (Array.isArray(out[0]) || out[0] instanceof Uint8Array ? out : [out]), byte = (key, i) => { const b = F.KIND[key].blocks.find((q) => i >= q.at && i < q.at + q.len); return `${b.base}.${b.i}+${(i - b.at).toString(16)}`; };
/** Bytes that differ, without those the chosen effect or equalizer type leaves unused, which the unit fills in its own way. */
const LOOSE = /^(4[06]0[1-4]00\.0\+1[57]|3[06]0[12]00\.0\+15|3[06]0000\.0\+10|4a0000\.\d+\+3) /;
const differ = (key, a, b) => Array.from(a).flatMap((v, i) => (v === b[i] ? [] : [`${byte(key, i)} ${v} ${b[i]}`])).filter((t) => !LOOSE.test(t));
async function boot(mode) {
  const E = await emu.motif(mode);
  process.chdir(home);
  const request = async (b, { match, collect, complete }) => {
    const r = E.ask(Array.from(b)).map((x) => Uint8Array.from(x)).filter((x) => (collect ?? match)(null, x)), messages = r.map((raw) => ({ raw }));
    if (!r.length || (complete && !complete(messages))) throw new Error('no reply');
    return complete ? { messages } : { raw: r[0] };
  };
  return { ...E, api: { ctx, g: { client: { request } }, send: (out) => E.send(list(out)) } };
}
let seed = 11;
const random = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };

for (const [key, every, most] of [['voice', 5, 40], ['performance', 5, 40], ['mixing', 11, 40], ['master', 3, 20], ['drum', 60, 20]]) {
  test(`Motif ES OS: ${key}: the whole object, single changes and a memory come back as they were sent`, { skip }, async () => {
    const o = object(key), E = await boot(key), d = o.init();
    E.send(o.sendAll.build(d, ctx), 400);
    assert.deepEqual(differ(key, d, await o.fetch(E.api)), []); // the unit keeps every start value
    const all = o.params.filter((p) => !p.loads && !p.label.startsWith('Program') && !/^b\d_/.test(p.key)), some = [...all.filter((p) => p.effectType), ...all.filter((p, i) => !p.effectType && i % every === 0)];
    let n = 0;
    for (const p of some) {
      const v = { ...p, ...(p.dynamic?.(d, ctx) ?? {}) };
      if (v.hidden) continue;
      const { min, max } = paramRange(v), x = v.options ? v.options[random(v.options.length)][0] : min + random(max - min + 1);
      if (readParam(d, p) === x) continue;
      writeShown(d, p, x, ctx);
      E.send(list(o.sendParam(p, x, d, {})), p.effectType ? 80 : 3);
      n++;
    }
    assert.ok(n >= most, String(n));
    E.m.ms(300);
    const now = await o.fetch(E.api);
    assert.deepEqual(differ(key, d, now), []);
    if (!o.slots) return;
    const bank = o.slots.banks.find(([b]) => o.slots.writable(b))[0], named = o.setName(Uint8Array.from(now), 'Slot test');
    E.send(o.slots.store(bank, 21, ctx, named), 400);
    if (key === 'performance') { const a = F.blockAt(key, '344000').at; named.set(o.init().subarray(a, a + 40), a); } // the unit sends a memory without them
    assert.deepEqual(differ(key, named, await o.slots.fetch(E.api, bank, 21)), []);
    if (o.slots.recall) { E.send(list(o.slots.recall(bank, 21, ctx)), 500); if (key === 'voice') assert.equal(o.name(await o.fetch(E.api)), 'Slot test'); } else { E.send(o.sendAll.build(d, ctx), 300); await o.slots.play(E.api, bank, 21); E.m.ms(300); assert.equal(o.name(await o.fetch(E.api)), 'Slot test'); }
  });
}

test('Motif ES OS: the system settings', { skip }, async () => {
  const S = object('system'), E = await boot('system'), d = await S.fetch(E.api), set = (key, v) => { const p = S.params.find((q) => q.key === key); writeShown(d, p, v, ctx); E.send(list(S.sendParam(p, v, d, ctx)), 5); };
  set('000000_00', 90); set('000000_12', 2); set('002000_01', 20);
  assert.deepEqual(differ('system', d, await S.fetch(E.api)), []);
  E.send(S.sendAll.build(d, ctx), 300);
  assert.deepEqual(differ('system', d, await S.fetch(E.api)), []);
});

test('Motif ES OS: values read as on the unit\'s screen', { skip }, async () => {
  const V = object('voice'), E = await boot('v1'), d = V.init(), p = (off) => V.params.find((q) => q.key === off);
  for (const [key, v] of [['e1_410000_03', 1316], ['e1_420000_00', 71], ['e1_430000_00', 7], ['e1_430000_01', 77]]) writeShown(d, p(key), v, ctx);
  E.send(V.sendAll.build(d, ctx), 400);
  E.tap(91); // [EDIT]: a whole voice sets the mode first, which leaves the unit on its Play page
  E.m.ms(300);
  E.tap(35, 92, 82);
  assert.match(E.screen().join(' '), /SdTgt4R/);
  assert.match(formatParam(p('e1_410000_03'), 1316), /SdTgt4R/);
  const M = object('mixing'), U = await boot('mixing'), x = M.init(), offs = [['23', 11], ['25', 12], ['22', 10], ['26', 13], ['28', 14], ['2a', 15], ['27', 16], ['2b', 17]];
  for (const [off, v] of offs) writeShown(x, M.params.find((q) => q.key === `p1_370000_${off}`), 64 + v, ctx);
  U.send(M.sendAll.build(x, ctx), 400);
  U.tap(35, 53, 23);
  const eg = (t) => ['Attack', 'Decay', 'Sustain', 'Release'].map((w) => Number(new RegExp(`${w} \\+ ?(\\d+)`).exec(t)?.[1]));
  const one = eg(U.screen().join(' '));
  U.tap(43);
  assert.deepEqual([one, eg(U.screen().join(' '))].sort((a, b) => a[0] - b[0]), [[11, 12, 10, 13], [14, 15, 16, 17]]);
});
