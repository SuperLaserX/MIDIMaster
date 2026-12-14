// The V-Synth XT patch generator on the unit (queue row 62): the Generator page's results (js/devices/generic/generator.js
// with the patch object's settings, roland-vsynthxt.js PATCH_GENERATOR) sent to the temporary patch as the page sends
// them, each read back (RQ1 10 00 00 00, 103 DT1) and compared with the editor's patch byte for byte. Nothing is stored:
// only the temporary patch is written, and it is put back at the end (read back equal).
//
//   node tools/roland/vsynth_gen_live.mjs [--port "2- VSynth"] [--seed N] [--out DIR]
//
// Before anything is sent: the identity must be the V-Synth engine's (41 53 01: the XT in V-Synth mode), and the
// temporary patch is read and saved (DIR/temp_before.syx, a dump the editor's Branch Library or any SysEx tool can send
// back). Steps: Play of two random children, a mix, a mutation, the Patch Maker (alternate parts), then four morph steps
// and a pad move as the page streams them (each changed block's span as one DT1, or the whole patch when quicker).
// Python-rtmidi through tools/virus/live_client.mjs; the port is free only while no browser holds it.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import * as G from '../../js/devices/generic/generator.js';
import { openLive } from '../virus/live_client.mjs';
import def from '../../js/devices/defs/roland-vsynthxt.js';

const argv = process.argv.slice(2);
const opt = (name, dflt) => { const i = argv.indexOf(name); if (i < 0) return dflt; const v = argv[i + 1]; argv.splice(i, 2); return v; };
const PORT = opt('--port', '2- VSynth');
const SEED = Number(opt('--seed', '1'));
const OUT = opt('--out', 're/vsynthxt/live/gen62');
const obj = def.objects.find((o) => o.key === 'patch');
const ctx = { channel: 0, deviceId: 0x10, data: {}, names: {}, loaded: new Set(), settings: {} };
const asList = (out) => (!out ? [] : Array.isArray(out[0]) || out[0] instanceof Uint8Array ? out.map((m) => Array.from(m)) : [Array.from(out)]);
const BPS = 3125;
const GAP = def.minGap;
const ms = (out) => asList(out).reduce((t, m) => t + (m.length * 1000) / BPS + GAP, 0);

const L = await openLive(PORT, { minGap: GAP, timeout: 4000 });
const api = { g: { client: L.client, setBusy() {} }, ctx };
const log = (s) => console.log(s);
let failures = 0;
try {
  const id = await L.client.request([0xf0, 0x7e, 0x7f, 0x06, 0x01, 0xf7], { timeout: 1500, match: (_, m) => m[1] === 0x7e && m[3] === 0x06 && m[4] === 0x02 });
  const idr = Array.from(id.messages[0].raw);
  log(`identity ${Buffer.from(idr).toString('hex')}`);
  if (idr[5] !== 0x41 || idr[6] !== 0x53 || idr[7] !== 0x01) throw new Error('not the V-Synth engine (the XT must be in V-Synth mode): nothing sent');
  ctx.deviceId = idr[2];

  const read = async () => obj.fetch(api);
  const t0 = Date.now();
  const before = await read();
  log(`temporary patch read: "${obj.name(before)}" (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
  mkdirSync(OUT, { recursive: true });
  writeFileSync(path.join(OUT, 'temp_before.syx'), Buffer.from(obj.toSyx(before, ctx)));

  const compare = async (label, d, how) => {
    await L.sleep(400);
    const back = await read();
    const diff = [];
    for (let i = 0; i < d.length; i++) if (back[i] !== d[i]) diff.push(i);
    const names = diff.slice(0, 6).map((i) => { const p = obj.params.find((q) => i >= q.offset && i < q.offset + (q.nibbles || 1)); return `${i} ${p?.name ?? '?'} ${d[i]}->${back[i]}`; });
    if (diff.length) failures++;
    log(`${label}: ${how}; ${diff.length ? `${diff.length} bytes differ: ${names.join(', ')}` : 'read back equal'}`);
    return back;
  };
  const whole = async (label, d) => { const t = Date.now(); await L.send(obj.sendAll.build(d, ctx)); return compare(label, d, `whole patch (${((Date.now() - t) / 1000).toFixed(1)} s)`); };
  let sent = null;
  const stream = async (label, d) => {
    const list = G.changeMessages(obj, sent, d, ctx);
    const all = obj.sendAll.build(d, ctx);
    let how;
    const t = Date.now();
    if (!list || list.reduce((n, c) => n + ms(c.out), 0) > ms(all)) { await L.send(all); how = 'whole patch'; } else {
      for (const c of list) await L.send(c.out);
      how = `${list.length} changes, ${list.reduce((n, c) => n + c.out.length, 0)} DT1, ${list.reduce((n, c) => n + c.out.reduce((x, m) => x + m.length, 0), 0)} bytes`;
    }
    sent = d;
    return compare(label, d, `${how} (${((Date.now() - t) / 1000).toFixed(1)} s)`);
  };

  const rnd = G.rng(SEED);
  const opts = { ctx };
  const r1 = G.child(obj, before, before, 'random', { ...opts, random: G.rng(SEED * 10 + 1) });
  const r2 = G.child(obj, before, before, 'random', { ...opts, random: G.rng(SEED * 10 + 2) });
  await whole('random 1', r1);
  await whole('random 2', r2);
  await whole('mix of the patch and random 2', G.child(obj, before, r2, 'mix', { ...opts, random: rnd }));
  await whole('mutation', G.child(obj, r1, r2, 'mutate', { ...opts, random: rnd, spread: 0.1 }));
  const { parts } = G.genesOf(obj);
  await whole('patch maker (alternate parts)', G.patchMaker(obj, before, { a: before, b: r1 }, Object.fromEntries(parts.map((p, i) => [p.key, i % 2 ? 'b' : 'a'])), opts));
  // the morpher: the first move sends the whole patch, then the changes
  let d = G.child(obj, before, r1, 'morph', { ...opts, t: 0.1, keep: ['name'] });
  await whole('morph 0.1 (first move)', d);
  sent = d;
  for (const t of [0.3, 0.55, 0.8]) await stream(`morph ${t}`, G.child(obj, before, r1, 'morph', { ...opts, t, keep: ['name'] }));
  const pads = G.padParams(obj);
  d = G.withPad(obj, sent, [[pads[0]?.key, 0.8], [pads[3]?.key, 0.2]], opts);
  await stream(`pad (${pads[0]?.name}, ${pads[3]?.name})`, d);

  // put the temporary patch back
  await L.send(obj.sendAll.build(before, ctx));
  await L.sleep(400);
  const back = await read();
  const diff = []; for (let i = 0; i < before.length; i++) if (back[i] !== before[i]) diff.push(i);
  log(`restored "${obj.name(back)}": ${diff.length ? `${diff.length} bytes differ` : 'read back equal to the backup'}`);
  if (diff.length) failures++;
} catch (err) {
  failures++;
  log(`stopped: ${err.message}`);
} finally {
  await L.close();
}
log(failures ? `${failures} problem(s)` : 'all held');
process.exit(failures ? 1 : 0);
