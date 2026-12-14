// The editor's own messages against the device's own receiver: each Novation definition's objects
// (program, performance, arpeggio pattern, global) are read from, sent to, stored into and recalled from the
// OS image running in the H8/300H emulator, through the same fetch / sendAll / sendParam / slots / actions /
// complete-dump functions the editor uses (a fake MIDI client answers from the emulator). Every round trip is
// compared byte for byte. This is the check that stands in for a hardware check where no unit is available.
//
//   node tools/novation/h8/check_editor.mjs [--quick] [--basic] [--only=objects,pattern,actions,dump,global] [sn2rack|sn2kbd|nova2|sn1|nova ...]
//
// The plan (all of it for each model unless --basic, which keeps the first 2026-11-27 plan: whole program and
// performance sent, stored into bank A 7, recalled):
//   program / performance: the whole edit buffer edited and sent; every editable parameter as a live edit (the
//     editor's sendParam message) at both ends of its range, read back from the edit buffer; stored with a name
//     into every bank the slot list offers, read back by a single request, recalled by bank select + program change
//   pattern: the edit buffer edited, sent, read back; every step value as a live edit at both ends; stored into every
//     user bank (a mono and a poly slot) and read back; the Mono / Poly presets the editor shows compared with the
//     OS image's own tables
//   actions: Memory protect on (a store is refused) and off (it is kept); the Nova's Copy banks (message 1D)
//   complete dump (Branch Library): every step requested, its messages split into library items and parsed;
//     the unit changed, the dump sent back, a second dump equal to the first byte for byte
//   global: edited, written with the Write global settings action, read back; the original written back
// --quick samples every 9th parameter for the live edits (used by tests/novation-emu.test.js).
// Needs the OS images (not in git: re/sn2/work, re/novfw) and the factory files; the first run of a
// model boots it and loads Novation's factory sounds (about a minute), later runs restore that state.

import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { factory, exchange, globalChannel, MODELS } from './novation.mjs';
import { writeParam, readParam, paramRange } from '../../../js/core/model/memmap.js';
import { fullDumpSteps } from '../../../js/devices/generic/fulldump.js';
import { MONO_RECORDS, POLY_RECORDS } from '../../../js/devices/defs/novation-supernova2-arp.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const DEFS = {
  sn2rack: ['novation-supernova2', '../../../js/devices/defs/novation-supernova2.js'],
  sn2kbd: ['novation-supernova2', '../../../js/devices/defs/novation-supernova2.js'],
  nova2: ['novation-nova2', '../../../js/devices/defs/novation-nova2.js'],
  sn1: ['novation-supernova', '../../../js/devices/defs/novation-supernova.js'],
  nova: ['novation-nova', '../../../js/devices/defs/novation-nova.js'],
};
const OS4 = new Set(['sn1', 'nova']);

/** A MIDI client that sends to the emulated OS and collects its replies (DeviceClient.request's shape). */
function emulatedClient(m, opt) {
  return {
    s: { timeout: 2500, bytesPerSecond: 3000 },
    async request(bytes, opts = {}) {
      const replies = exchange(m, Array.from(bytes), opt());
      const messages = replies.filter((raw) => (opts.collect ? opts.collect(null, raw) : true)).map((raw) => ({ raw }));
      return { messages };
    },
  };
}
const flat = (out) => (!out ? [] : Array.isArray(out) && typeof out[0] === 'number' ? out : out.flatMap((x) => (typeof x === 'number' ? [x] : Array.from(x))));
/** Byte differences, ignoring the bits of `mask` (offset -> bits the OS sets itself). */
const diffs = (a, b, mask = new Map()) => {
  const d = [];
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const ign = mask.get(i) ?? 0;
    if (ign === 0xff) continue;
    if (((a[i] ?? -1) & ~ign) !== ((b[i] ?? -1) & ~ign)) d.push(`${i}:${a[i]}->${b[i]}`);
  }
  return d;
};
const editable = (p) => !p.readOnly && !p.hidden && (!p.get || p.set);

/** Change every editable parameter of a copy to another of its values (what an editor user does). */
function edit(obj, data, ctx, seed = 1) {
  const d = Uint8Array.from(data);
  let n = 0;
  for (const p of obj.params) {
    if (p.readOnly || p.hidden || p.get) continue;
    const dyn = p.dynamic?.(d, ctx);
    if (dyn?.hidden) continue;
    const opts = dyn?.options ?? p.options;
    const cur = readParam(d, p);
    let v;
    if (opts?.length > 1) v = opts[(opts.findIndex(([x]) => x === cur) + seed) % opts.length][0];
    else if (p.max !== undefined) { const lo = p.min ?? 0; v = lo + ((cur - lo + seed) % (p.max - lo + 1)); }
    else continue;
    if (writeParam(d, p, v)) n++;
  }
  return { data: d, n };
}

/** Both ends of a parameter's range (its current option list, or min / max). */
function ends(p, d, ctx) {
  const dyn = p.dynamic?.(d, ctx);
  if (dyn?.hidden) return [];
  const opts = dyn?.options ?? p.options;
  if (opts?.length) { const v = opts.map(([x]) => x); return [...new Set([Math.min(...v), Math.max(...v)])]; }
  const r = paramRange(p);
  return [...new Set([r.min, r.max])];
}

/**
 * Bits each model's OS sets itself on every dump (or never keeps), per object: compared without them.
 * Every entry is a read-only parameter in the editor.
 */
export function masks(name, def) {
  const prog = new Map(), perf = new Map(), glob = new Map(), pat = new Map();
  if (OS4.has(name)) {
    prog.set(238, 0x40).set(249, 0x04); // format markers (238 bit 6, 249 bit 2): set by the transmitter
  } else {
    // SuperNova II formats: 209 the filter width step derived from 1E 42 ... (receiver), format markers,
    // 1E 42 / 75 reserved bytes the transmitter clears
    prog.set(209, 0xff).set(238, 0x40).set(249, 0x04).set(286 + 42, 0xff).set(286 + 75, 0xff);
  }
  perf.set(16, 0xff); // performance byte 16: format bits the transmitter sets (bit 6 the part 8 mute, moved by it)
  const pobj = def.objects.find((o) => o.key === 'performance');
  const parts = pobj.multi?.count ?? 8;
  if (parts < 8) {
    // 6-part models (Nova, Nova II): their transmitters fill part slots 7-8 with copies of parts 5-6 (Nova OS 4.1
    // 16F3A-16F74), so those slots (read only in the editor) are not compared
    for (let o = 20 + 44 * parts; o < 372; o++) perf.set(o, 0xff);
    if (pobj.size > 388) {
      for (let o = 372 + 16 + 40 * parts; o < 372 + 16 + 320; o++) perf.set(o, 0xff);
      for (let o = 372 + 16 + 320 + 16 * parts; o < 372 + 16 + 320 + 128; o++) perf.set(o, 0xff); // External Parts 7-8 (Nova II)
    }
  }
  if (name === 'nova') for (let k = 9; k < 16; k++) perf.set(372 + k, 0xff); // vocoder bytes 9-15: cleared by the transmitter (16F18)
  return { program: prog, performance: perf, global: glob, pattern: pat };
}

/** The pattern edit buffer's number after a 0A with number n: the OS takes it only when it moves between mono (0-63)
 *  and poly (64-127); otherwise the edit buffer keeps its number (Nova OS 4.1 receiver 16180). */
const patternNumber = (prev, n) => ((n < 64) !== (prev < 64) ? n : prev);
/**
 * The header byte of a mono edit buffer as the OS makes it after every 0A (Nova OS 4.1 136F4, Nova II 1CD1E, SuperNova
 * II Rack 18FE0): the highest note of the first 16 steps that sound, at least 1, no limit. Its step count is read from
 * the first Mono preset record (16), not from No of steps. Memory (0C / 22) keeps the byte as sent.
 */
function osHighest(x) {
  let hi = 1;
  for (let s = 0; s < 16; s++) if ((((x[4 + 3 * s] & 15) << 4) | (x[5 + 3 * s] & 15)) & 0x7f) hi = Math.max(hi, x[3 + 3 * s]);
  return hi;
}
export const SECTIONS = ['objects', 'pattern', 'actions', 'dump', 'global'];

export async function check(name, { quick = false, basic = false, sections = SECTIONS, log = () => {} } = {}) {
  const [id, path] = DEFS[name];
  const mod = await import(new URL(path, import.meta.url));
  const def = mod.default;
  const m = factory(name);
  const ctx = { deviceId: 0x7f, channel: globalChannel(m), names: {}, entry: { id } };
  let xopt = {};
  const api = { ctx, g: { client: emulatedClient(m, () => xopt) } };
  const send = (out, opt = { quiet: 8e6 }) => exchange(m, flat(out), opt);
  const report = [];
  const ok = (label, d) => { const l = `${d.length ? 'FAIL' : 'ok  '} ${label}${d.length ? ': ' + d.slice(0, 12).join(' ') : ''}`; report.push(l); log(l); };
  const MASK = masks(name, def);
  const obj = (k) => def.objects.find((o) => o.key === k);
  const fast = (fn) => async (...a) => { xopt = { quiet: 12e6 }; try { return await fn(...a); } finally { xopt = {}; } };

  const want = (s) => sections.includes(s);
  // ---------------------------------------------------------------- programs and performances
  for (const key of want('objects') ? ['program', 'performance'] : []) {
    const o = obj(key);
    const mask = MASK[key];
    const cur = await o.fetch(api);
    const { data, n } = edit(o, cur, ctx);
    send(o.sendAll.build(data, ctx), {});
    const back = await o.fetch(api);
    ok(`${key}: edit buffer, ${n} parameters changed, sent and read back`, diffs(data, back, mask));

    if (!basic) {
      // live edits: each editable parameter at both ends of its range, sent as the editor sends a change
      const fetchFast = fast(() => o.fetch(api));
      const bad = [];
      let edits = 0, k = 0;
      for (const p of o.params) {
        if (!editable(p)) continue;
        if (quick && (k++ % 9)) continue;
        for (const v of ends(p, cur, ctx)) {
          const d = Uint8Array.from(cur);
          if (!writeParam(d, p, v)) continue;
          send(o.sendParam(p, v, d, ctx));
          const got = await fetchFast();
          const dd = diffs(d, got, mask);
          edits++;
          if (dd.length) bad.push(`${p.label}${p.section ? ` (${p.section})` : ''} = ${v}: ${dd.slice(0, 4).join(' ')}`);
        }
      }
      send(o.sendAll.build(cur, ctx), {});
      ok(`${key}: ${edits} live edits (each parameter at both ends of its range${quick ? ', every 9th parameter' : ''}) taken into the edit buffer`, bad);
    }

    // memories: every bank of the slot list (store with a name, single request, recall); --basic: bank A 7 only
    const banks = basic ? [o.slots.banks[0]] : o.slots.banks.filter(([b]) => o.slots.writable?.(b) ?? true);
    for (const [bank, label] of banks) {
      const slot = 7;
      const d = Uint8Array.from(data);
      if (!basic) o.setName?.(d, `MM ${label.slice(-6)}`.slice(0, 16));
      send(o.slots.store(bank, slot, ctx, d), { quiet: 30e6 });
      const stored = await o.slots.fetch(api, bank, slot);
      const nm = o.slots.name?.(stored);
      ok(`${key}: stored into ${label} ${slot}${basic ? '' : ` as "${nm?.trim()}"`} and read back`, diffs(d, stored, mask));
      if (o.slots.recall) {
        send(o.sendAll.build(cur, ctx), {}); // the edit buffer back to what it held, so the recall has to change it
        send(o.slots.recall(bank, slot, ctx), { quiet: 30e6 });
        const recalled = await o.fetch(api);
        ok(`${key}: ${label} ${slot} recalled into the edit buffer`, diffs(d, recalled, mask));
      }
    }
  }
  if (basic) return report;

  // ---------------------------------------------------------------- arpeggio patterns
  if (want('pattern')) {
    const o = obj('pattern');
    const { patternFixup } = await import('../../../js/devices/defs/novation-supernova2.js');
    // a user pattern from memory into the edit buffer first (as Edit and Send do): after the factory load the emulated
    // unit's edit buffer still holds what its erased flash gave it
    const [ub] = o.slots.banks.find(([b]) => o.slots.writable(b));
    send(o.sendAll.build(await o.slots.fetch(api, ub, 5), ctx));
    const cur = await o.fetch(api);
    let num = cur[0]; // the edit buffer's number as the unit keeps it
    // what the unit holds after a 0A of d: the steps as sent (fixed up as the editor sends them), its own number rule
    const expect = (d) => { const x = patternFixup(d); num = patternNumber(num, d[0]); x[0] = num; if (num < 64) x[1] = osHighest(x); return x; };
    const { data, n } = edit(o, cur, ctx);
    send(o.sendAll.build(data, ctx));
    ok(`pattern: edit buffer, ${n} values changed (number ${cur[0]} -> ${data[0]}), sent and read back`, diffs(expect(data), await o.fetch(api), MASK.pattern));
    const bad = [];
    let edits = 0, k = 0;
    const fetchFast = fast(() => o.fetch(api));
    for (const p of o.params) {
      if (!editable(p)) continue;
      if (quick && (k++ % 9)) continue;
      for (const v of ends(p, cur, ctx)) {
        const d = Uint8Array.from(cur);
        if (!writeParam(d, p, v)) continue;
        send(o.sendParam(p, v, d, ctx));
        const dd = diffs(expect(d), await fetchFast(), MASK.pattern);
        edits++;
        if (dd.length) bad.push(`${p.label} = ${v}: ${dd.slice(0, 4).join(' ')}`);
      }
    }
    ok(`pattern: ${edits} live edits (both ends${quick ? ', every 9th value' : ''}) taken into the edit buffer (the number only between mono and poly)`, bad);
    for (const [bank, label] of o.slots.banks.filter(([b]) => o.slots.writable(b))) {
      for (const slot of [5, 70]) {
        const d = Uint8Array.from(data);
        d[0] = slot;
        if (slot >= 64 && d[0] >= 64) d[1] = 0;
        send(o.slots.store(bank, slot, ctx, d), { quiet: 20e6 });
        const got = await o.slots.fetch(api, bank, slot);
        ok(`pattern: stored into ${label} ${slot} (${slot < 64 ? 'mono' : 'poly'}) and read back`, diffs(patternFixup(d), got, MASK.pattern));
        if (slot < 64) {
          // memory keeps the header byte as the editor sends it (here 1 step: the editor's value differs from the OS's own)
          const one = Uint8Array.from(d);
          one[2] = 1;
          send(o.slots.store(bank, slot, ctx, one), { quiet: 20e6 });
          const back = await o.slots.fetch(api, bank, slot);
          ok(`pattern: stored into ${label} ${slot} with 1 step: the header byte kept as sent (${patternFixup(one)[1]}; the edit buffer would make it ${osHighest(patternFixup(one))})`, diffs(patternFixup(one), back, MASK.pattern));
        }
      }
    }
    // the preset banks the editor shows (from its own tables) against the OS image's records
    const img = readFileSync(join(ROOT, MODELS[name].image));
    const hex = (s) => Buffer.from(s, 'hex');
    const find = (rec) => img.indexOf(rec);
    for (const [kind, recs] of [['mono', MONO_RECORDS], ['poly', POLY_RECORDS]]) {
      const at = find(hex(recs[0]));
      const d = [];
      if (at < 0) d.push('first record not found in the image');
      else recs.forEach((r, i) => { const want = Buffer.alloc(130); hex(r).copy(want); if (!img.subarray(at + 130 * i, at + 130 * (i + 1)).equals(want)) d.push(`record ${i}`); });
      ok(`pattern: the ${recs.length} ${kind} preset records the editor shows equal the image's table at ${at.toString(16)}`, d);
    }
  }

  // ---------------------------------------------------------------- actions: Memory protect, Copy banks
  const g = obj('global');
  const action = (label) => g.actions?.find((a) => a.label === label);
  const runAction = async (label, data) => {
    const out = [];
    await action(label).run({ ...api, data, confirm: async () => true, send: (x) => out.push(...(Array.isArray(x[0]) || x[0] instanceof Uint8Array ? x : [x])) });
    return out;
  };
  // global NRPNs (Memory protect, the breath settings Write global settings sends after the global) are taken in
  // performance mode only when a part listens on the global channel: the factory performance A 000 (all parts on Global)
  const factoryPerformance = () => send(obj('performance').slots.recall(obj('performance').slots.banks[0][0], 0, ctx), { quiet: 30e6 });
  if (want('actions') && action('Memory protect on')) { // the SuperNova OS 4.1 editor has no Memory protect buttons
    factoryPerformance();
    const o = obj('program');
    const [bank, label] = o.slots.banks[0];
    const before = await o.slots.fetch(api, bank, 3);
    const other = edit(o, before, ctx, 2).data;
    send(await runAction('Memory protect on', null));
    send(o.slots.store(bank, 3, ctx, other), { quiet: 30e6 });
    const kept = await o.slots.fetch(api, bank, 3);
    ok(`Memory protect on: a store into ${label} 3 is refused`, diffs(before, kept));
    send(await runAction('Memory protect off', null));
    send(o.slots.store(bank, 3, ctx, other), { quiet: 30e6 });
    ok(`Memory protect off: the store into ${label} 3 is kept`, diffs(other, await o.slots.fetch(api, bank, 3), MASK.program));
  }
  if (want('actions') && action('Copy banks')) {
    // Nova: banks C-D and performance bank B exist while RAM 27487 = FFh (kept with the global settings in the flash,
    // loaded at power-on, 80A6); message 1D (Copy banks) sets it once. The emulated unit starts from an erased flash
    // (FFh): the flag is cleared here to stand for a Nova that has not had the copy
    const po = obj('program'), fo = obj('performance');
    const slots = [0, 7, 127];
    const flag = 0x27487;
    m.mem[flag] = 0;
    const none = await po.slots.fetch(api, 7, 7).then(() => 'answered', () => 'no answer');
    const noneB = await fo.slots.fetch(api, 2, 7).then(() => 'answered', () => 'no answer');
    ok(`Copy banks: before it (RAM 27487 not FFh) program bank C and performance bank B are not there (requests: ${none}, ${noneB})`, [none, noneB].filter((x) => x !== 'no answer'));
    send(await runAction('Copy banks', null), { quiet: 60e6, max: 2e10 });
    if (m.mem[flag] !== 0xff) ok('Copy banks: RAM 27487 set to FFh', ['not set']);
    const d = [];
    for (const [src, dst] of [[5, 7], [6, 8]]) for (const s of slots) { const a = await po.slots.fetch(api, src, s), b = await po.slots.fetch(api, dst, s); d.push(...diffs(a, b, MASK.program).map((x) => `prog ${dst}:${s} ${x}`)); }
    for (const s of slots) { const a = await fo.slots.fetch(api, 1, s), b = await fo.slots.fetch(api, 2, s); d.push(...diffs(a, b, MASK.performance).map((x) => `perf 2:${s} ${x}`)); }
    ok('Copy banks: program banks C-D equal A-B, performance bank B equals A (slots 0, 7, 127)', d);
    const c7 = edit(po, await po.slots.fetch(api, 7, 7), ctx, 3).data;
    send(po.slots.store(7, 7, ctx, c7), { quiet: 30e6 });
    send(await runAction('Copy banks', null), { quiet: 60e6, max: 2e10 });
    ok('Copy banks a second time: ignored (bank C 7 keeps what was stored after the first copy)', diffs(c7, await po.slots.fetch(api, 7, 7), MASK.program));
  }

  // ---------------------------------------------------------------- complete dump (Branch Library)
  if (want('dump')) {
    const steps = fullDumpSteps(def);
    const dump = async () => {
      const all = [];
      for (const s of steps) all.push(...exchange(m, flat(s.bytes(ctx)), { quiet: 60e6, max: 1e11 }));
      return all;
    };
    const first = await dump();
    const types = new Map();
    for (const x of first) types.set(x[7], (types.get(x[7]) || 0) + 1);
    const items = def.libraryItems(first);
    const unparsed = items.filter((it) => !it.object || !obj(it.object).fromSyx(it.msgs));
    ok(`complete dump: ${steps.map((s) => s.label).join(' + ')}: ${first.length} messages (${[...types.entries()].map(([t, k]) => `${t.toString(16).padStart(2, '0')} x${k}`).join(', ')}), ${items.length} library items, each parsed by its object`, unparsed.map((it) => it.label));
    // change the unit (a program, a performance, a pattern, the global), send the dump back, dump again
    const po = obj('program'), fo = obj('performance'), ao = obj('pattern');
    send(po.slots.store(po.slots.banks[0][0], 0, ctx, edit(po, await po.slots.fetch(api, po.slots.banks[0][0], 0), ctx, 4).data), { quiet: 30e6 });
    send(fo.slots.store(fo.slots.banks[0][0], 0, ctx, edit(fo, await fo.slots.fetch(api, fo.slots.banks[0][0], 0), ctx, 4).data), { quiet: 30e6 });
    const ub = ao.slots.banks.find(([b]) => ao.slots.writable(b))[0];
    send(ao.slots.store(ub, 1, ctx, edit(ao, await ao.slots.fetch(api, ub, 1), ctx, 4).data), { quiet: 30e6 });
    // sent back as the Branch Library sends a dump: message by message, minGap (40 ms) apart
    for (const x of first) exchange(m, Array.from(x), { quiet: (def.minGap ?? 40) * 16000, step: 1e6 });
    m.run(60e6);
    const second = await dump();
    const d = [];
    if (second.length !== first.length) d.push(`${first.length} -> ${second.length} messages`);
    first.forEach((x, i) => { if (!second[i] || Buffer.compare(Buffer.from(x), Buffer.from(second[i]))) d.push(`message ${i} (type ${x[7].toString(16)}${x.length > 10 ? ` ${x[8]}:${x[9]}` : ''})`); });
    ok(`complete dump sent back after changes (memory slots 0 of the first banks): a second dump equals the first byte for byte`, d);
  }

  // ---------------------------------------------------------------- global (last: it may move the global channel)
  if (want('global')) {
    factoryPerformance();
    const cur = await g.fetch(api);
    const { data, n } = edit(g, cur, ctx);
    // Incoming control change stays Enabled: Write global settings sends breath sensing and mode again by NRPN after
    // the global (the receiver puts byte 2 into byte 1), which a unit with control changes Disabled ignores
    const icc = g.params.find((p) => p.label === 'Incoming control change');
    if (icc) writeParam(data, icc, 0);
    const out = await runAction('Write global settings', data);
    send(out, { quiet: 30e6 });
    ctx.channel = data[0] & 15;
    const back = await g.fetch(api);
    // message 0F's program change map is made from message 15's copy by the editor (Write global settings): expect it
    const x = Uint8Array.from(data);
    const f = out.find((q) => q[7] === 0x0f);
    if (f) x.set(f.slice(8 + 16, 8 + 272), 16);
    ok(`global: ${n} settings changed (Incoming control change kept Enabled), written with Write global settings and read back`, diffs(x, back, MASK.global));
    send(await runAction('Write global settings', cur), { quiet: 30e6 });
    ctx.channel = cur[0] & 15;
    ok('global: the original settings written back and read back', diffs(cur, await g.fetch(api), MASK.global));
  }
  return report;
}

if (process.argv[1]?.endsWith('check_editor.mjs')) {
  const args = process.argv.slice(2);
  const only = args.find((a) => a.startsWith('--only='));
  const opts = { quick: args.includes('--quick'), basic: args.includes('--basic'), log: (l) => console.log(l), ...(only ? { sections: only.slice(7).split(',') } : {}) };
  const names = args.filter((a) => !a.startsWith('--'));
  for (const name of names.length ? names : Object.keys(DEFS)) {
    const t = Date.now();
    try { console.log(`== ${name}`); await check(name, opts); } catch (e) { console.log(`ERROR ${name}: ${e.stack}`); }
    console.log(`   (${((Date.now() - t) / 1000).toFixed(0)} s)`);
  }
}
