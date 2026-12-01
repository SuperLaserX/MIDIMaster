// Live checks of the SYSTEM-8 PLUG-OUT engine editors and of the PLUG-OUT install, run with the editor's own code
// (roland-system8-engines.js objects, roland-system8-install.js installAction = the Branch Library path,
// generic/dumpjob.js startTransfer, core/midi/device-client.js) over SYSTEM-8 CTRL through
// tools/system8/midi_bridge.py (python-rtmidi). Windows MIDI ports are exclusive: close the browser's SYSTEM-8 page.
//
//   node tools/system8/live_engines.mjs <command> [args] [--ch 1]
//     state OUT.json                      read only: device type, the four slot records, the setup block (01 50)
//     slot N OUTDIR [--compare BACKUPDIR] read the 64 patches of PLUG-OUT N (the editor's readSlotPatches) into
//                                         OUTDIR/slotN.syx; compare them with BACKUPDIR's slotN*.syx byte for byte
//     install FILE --slot N [--bank BACKUPDIR]
//                                         the Branch Library install (installAction) of the container FILE into PLUG-OUT N;
//                                         with --bank the 64 patches of BACKUPDIR/slotN*.syx are the patch bank (a slot
//                                         backup entry, written between the patch-bank markers as Roland's plugin does)
//     check ENGINE OUTDIR [--slot 3] [--scratch 63]
//                                         the engine check (the engine must be in the slot):
//                                         1 the scratch patch read (kept in OUTDIR/scratch-orig.syx); Play on it (the
//                                           editor's playSlot: recall, wait for the setup block, write the loaded sound back)
//                                         2 the temporary patch read (T0); every value in its range; T0 vs the scratch patch
//                                         3 every parameter of the editor as live edits (sendParam DT1 into the temporary
//                                           patch), each leaf read back (RQ1) and compared byte for byte; values: every list
//                                           entry (up to 16), else min / max / middle; a difference is tried again alone;
//                                           each leaf put back to T0 and verified (the step grid lanes: steps 1 and 64)
//                                         4 whole patches sent (Send to temporary patch): a random patch in every range, the
//                                           engine's init patch, T0; each read back
//                                         5 store the random patch into the scratch patch, read back, recall, the temporary
//                                           patch read; the original stored back and read back; recall; T0 sent back
//                                         results in OUTDIR/check.json
//     select SLOT PATCH                   bank select 85 / SLOT and program change PATCH (0-63) on --ch
//     temp BACKUPDIR                      write the temporary patch (patch mode) from BACKUPDIR/edit.syx and read it back
//     setup FILE.json                     read the setup block (01 50) into FILE.json and print the current patch / mode
//
// Nothing else is sent: no PLUG-OUT is installed except by "install", no slot is written except the scratch patch
// (put back by "check") and the patch bank of "install --bank".

import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const js = (p) => import(new URL(`../../js/${p}`, import.meta.url));
const M = await js('devices/defs/roland-system8-mem.js');
const I = await js('devices/defs/roland-system8-install.js');
const { ENGINE_IDS } = await js('devices/defs/roland-system8-engines.js');
const { ENGINES } = await js('devices/defs/roland-system8-plugouts.js');
const S8 = (await js('devices/defs/roland-system8.js')).default;
const { SHARED } = await js('devices/defs/roland-system8.js');
const { DeviceClient } = await js('core/midi/device-client.js');
const { Emitter } = await js('core/emitter.js');
const { objectApi } = await js('devices/generic/objects.js');
const { readParam, writeParam } = await js('core/model/memmap.js');

// ------------------------------------------------------------------ arguments
const argv = process.argv.slice(2);
const opt = (name, dflt) => { const i = argv.indexOf(name); if (i < 0) return dflt; const v = argv[i + 1]; argv.splice(i, 2); return v; };
const CH = Number(opt('--ch', '1')) - 1;
const SLOT = Number(opt('--slot', '3'));
const SCRATCH = Number(opt('--scratch', '63'));
const BANK = opt('--bank', null);
const COMPARE = opt('--compare', null);
// parameters left out of the live edits and the random patch (they keep the unit's value): the 48 extra name
// characters (32-bit words PATCH NAME 016-063, 0 in every patch; the unit hung 2026-11-30 after a batch that set them
// all to FFFFFFFFh with the 16 name characters non-zero)
const SKIP = new RegExp(opt('--skip', '^name_x\\d+$'));
// one write then its read back: the patch struct (default), every struct (all) or none (batches everywhere)
const SINGLE = opt('--single', 'patch');
// --leaf "03 00 01 00": live edits of that leaf of the temporary patch only (then T0 back; no whole patch or store)
const LEAF = opt('--leaf', null);
// --steps live,whole,store: the parts of "check" to run (default all three; Play and the reads always run)
const STEPS = new Set(opt('--steps', 'live,whole,store').split(','));
// --structs patch,patch2: the structs whose values the live edits go through (default all three)
const STRUCTS = new Set(opt('--structs', 'patch,patch2,patch3').split(','));
const SIM = (() => { const i = argv.indexOf('--sim'); if (i < 0) return false; argv.splice(i, 1); return true; })();
const [CMD, ...ARGS] = argv;
const DEV = 0x10;
const hex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, '0').toUpperCase()).join(' ');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

// ------------------------------------------------------------------ the port (midi_bridge.py) and the device
/** --sim: the editor's SYSTEM-8 simulator (roland-system8.js simulate) instead of the unit (a dry run of a command). */
function simPort() {
  const t = new Emitter();
  t.sim = S8.simulate();
  t.sent = 0;
  t.send = (bytes) => { t.sent++; for (const m of t.sim.handle(Uint8Array.from(bytes)) || []) setTimeout(() => t.emit('sysex', Uint8Array.from(m)), 1); };
  t.close = async () => {};
  log('READY simulator');
  return t;
}
function openPort(name = 'SYSTEM-8 CTRL') {
  if (SIM) return Promise.resolve(simPort());
  const t = new Emitter();
  return new Promise((resolve, reject) => {
    const proc = spawn('python', ['-I', path.join(ROOT, 'tools/system8/midi_bridge.py'), name], { stdio: ['pipe', 'pipe', 'inherit'] });
    t.proc = proc;
    let buf = '';
    let ready = false;
    proc.stdout.on('data', (chunk) => {
      buf += chunk.toString();
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (!ready) {
          if (line.startsWith('READY')) { ready = true; log(line); resolve(t); } else if (line.startsWith('ERROR')) reject(new Error(line));
          continue;
        }
        if (line) t.emit('sysex', Uint8Array.from(line.split(' ').map((x) => parseInt(x, 16))));
      }
    });
    proc.on('exit', (code) => { if (!ready) reject(new Error(`midi_bridge.py ended (${code})`)); t.emit('closed'); });
    t.sent = 0;
    const write = (bytes) => { proc.stdin.write(`${hex(bytes)}\n`); t.sent++; };
    t.send = (bytes, at) => { const d = at ? at - performance.now() : 0; if (d > 1) setTimeout(() => write(bytes), d); else write(bytes); };
    t.close = () => new Promise((r) => { proc.on('exit', r); proc.stdin.end(); });
  });
}

function device(transport, { minGap = 5 } = {}) {
  const client = new DeviceClient(transport, { deviceId: DEV, minGap, timeout: 3000 }, { deviceName: 'SYSTEM-8' });
  const entries = [];
  const library = {
    list: async (dev) => entries.filter((e) => e.device === dev),
    put: async (e) => { const x = { id: entries.length + 1, created: Date.now(), kind: 'sysex', notes: '', ...e, bytes: Uint8Array.from(e.bytes) }; entries.push(x); return x.id; },
  };
  const errors = [];
  const g = new Emitter();
  Object.assign(g, {
    entry: { id: 'roland-system8', model: 'SYSTEM-8' }, def: S8, job: null, destroyed: false, transport, client,
    host: { library }, ctx: { deviceId: DEV, channel: CH }, objectData: {}, setObjectData(k, d) { g.objectData[k] = d; },
    setBusy() {}, can: () => true, error: (e, title) => { errors.push(e); log(`ERROR ${title || ''}: ${e?.message || e}`); },
  });
  return { g, client, entries, errors };
}
const choices = { form: null, confirm: true };
const toasts = [];
const apiFor = (g, obj) => objectApi(g, obj, {
  form: async (title, fields) => { log(`form "${title}":`, JSON.stringify(choices.form)); void fields; return choices.form; },
  confirm: async (title, text) => { log(`confirm "${title}": ${text}`); return choices.confirm; },
  toast: (t, kind) => { toasts.push(t); log(`toast (${kind || 'info'}): ${t}`); },
});

// ------------------------------------------------------------------ reads
/** RQ1 of [addr, addr + size): the bytes the unit answers (null where nothing came), in packed address order. */
async function readRange(client, addr, size, timeout = 3000) {
  const got = new Map();
  await client.request(Uint8Array.from(M.rq1(addr, size, DEV)), {
    collect: (_m, raw) => { const p = M.parse(raw); if (!p?.ok || p.cmd !== 0x12) return false; const rel = p.addr - addr; if (rel < 0 || rel >= size) return false; p.data.forEach((b, i) => got.set(rel + i, b)); return true; },
    complete: () => got.size >= size, quiet: 400, resolveOnQuiet: true, timeout,
  }).catch((e) => { throw new Error(`no answer to RQ1 ${M.hexAddr(addr)} size ${size}: ${e.message}`); });
  return Array.from({ length: size }, (_, i) => (got.has(i) ? got.get(i) : null));
}
async function query(client, addr, data, n) {
  const r = await client.request(Uint8Array.from(M.dt1(addr, data, DEV)), {
    collect: (_m, raw) => { const p = M.parse(raw); return !!(p?.ok && p.cmd === 0x12 && p.addr === addr + (1 << 21) && p.data.length === n); },
    complete: (got) => got.length > 0, timeout: 3000,
  });
  return M.parse(r.messages[0].raw).data;
}
async function slotRecords(client) {
  const type = (await query(client, I.ADDR.deviceType, [0], 1))[0];
  const n = (await query(client, I.ADDR.slotCount, [0], 1))[0];
  const slots = [];
  for (let s = 0; s < Math.min(n, 4); s++) slots.push(I.parseSlotInfo(s, await query(client, I.ADDR.slotInfo, [s], 48)));
  return { type, count: n, slots };
}
async function readSetup(client) {
  const d = await readRange(client, M.SYSTEM_BASE, 0xf0 + 96);
  // the two leaves: 01 50 00 00 (240) and 01 50 01 70 (96): packed 0x00-0xEF and 0xF0-0x14F
  return d;
}
const setupText = (d) => {
  const n2 = (o) => (d[o] << 4) | d[o + 1];
  const pn = (v) => `slot ${v >> 6} ${'ABCDEFGH'[(v >> 3) & 7]}-${(v & 7) + 1}`;
  return `model ${d[0]}, manual ${d.slice(1, 4)}, edited ${d.slice(4, 7)}, byte07 ${d[7]}, patch ${pn(n2(8))}, upper ${pn(n2(10))}, lower ${pn(n2(12))}, perf ${'ABCDEFGH'[d[14] >> 3]}-${(d[14] & 7) + 1}, banks ${d.slice(15, 19)}, model slots ${d.slice(19, 22)}, panel ${d[22]}, system mode ${d[23]}`;
};
const readMsgs = (file) => { const b = fs.readFileSync(file); const out = []; let s = -1; for (let i = 0; i < b.length; i++) { if (b[i] === 0xf0) s = i; else if (b[i] === 0xf7 && s >= 0) { out.push(Uint8Array.from(b.subarray(s, i + 1))); s = -1; } } return out; };
const slotFiles = (dir, slot) => fs.readdirSync(dir).filter((f) => new RegExp(`^slot${slot}(-retry)?\\.syx$`).test(f)).sort().map((f) => path.join(dir, f));
/** {packed address: byte} of DT1 messages */
function memOf(msgs) { const m = new Map(); for (const raw of msgs) { const p = M.parse(raw); if (p?.ok && p.cmd === 0x12) p.data.forEach((b, i) => m.set(p.addr + i, b)); } return m; }
function compareMem(a, b) { let diff = 0; const first = []; for (const k of new Set([...a.keys(), ...b.keys()])) if (a.get(k) !== b.get(k)) { diff++; if (first.length < 12) first.push(`${M.hexAddr(k)}: ${a.get(k)} / ${b.get(k)}`); } return { a: a.size, b: b.size, diff, first }; }

// ------------------------------------------------------------------ live-edit check of every parameter
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
function testValues(p) {
  if (p.options?.length) {
    const vs = [...new Set(p.options.map((o) => o[0]))].filter((v) => v >= p.min && v <= p.max);
    if (vs.length <= 16) return vs;
    return [...new Set([vs[vs.length - 1], vs[0], vs[vs.length >> 1]])];
  }
  return [...new Set([p.max, p.min, Math.round((p.min + p.max) / 2)])];
}
const lenOf = (p) => p.nibbles || p.size || 1;
const LANE = /^seq_s(\d+)_v\d$/;

async function liveEdits(api, obj, T0, trace = null) {
  const { g } = api;
  const ctx = g.ctx;
  const bases = M.tempBases(0);
  const params = obj.params.filter((p) => typeof p.offset === 'number' && p.min !== p.max && !p.readOnly && !p.send && !SKIP.test(p.key) && (!LANE.test(p.key) || ['1', '64'].includes(LANE.exec(p.key)[1])));
  const cur = Uint8Array.from(T0);
  const res = { params: params.length, skipped: obj.params.filter((p) => SKIP.test(p.key) || p.readOnly).map((p) => p.key), notSent: obj.params.filter((p) => p.send).map((p) => p.key), values: 0, rounds: 0, failed: [], side: [], single: [], leaves: 0, restoreDiff: 0 };
  const send = (msgs) => api.send(msgs);
  for (const [k, st] of M.FULL.entries()) {
    if (!STRUCTS.has(st.key)) continue;
    const one = SINGLE === 'all' || (SINGLE === 'patch' && st === M.S_PATCH); // one write, then the read back
    for (const [li, [packed, n]] of st.leaves.entries()) {
      const lo = st.starts[li]; const hi = lo + n;
      const addr = bases[k] + packed;
      if (LEAF && M.hexAddr(addr) !== LEAF) continue;
      const plans = params.filter((p) => p.offset >= lo && p.offset + lenOf(p) <= hi).map((p) => ({ p, vals: testValues(p), i: 0 }));
      if (!plans.length) continue;
      res.leaves++;
      const readLeaf = () => readRange(g.client, addr, n);
      const check = async (written, label) => {
        await g.client.drain();
        const got = await readLeaf();
        const bad = [];
        for (let j = 0; j < n; j++) if (got[j] !== cur[lo + j]) bad.push(j);
        for (const j of bad) {
          const who = written.find(({ p }) => lo + j >= p.offset && lo + j < p.offset + lenOf(p));
          if (!who) res.side.push({ label, leaf: M.hexAddr(addr), byte: lo + j, expected: cur[lo + j], got: got[j] });
          else if (!who.bad) { who.bad = true; }
          if (got[j] !== null) cur[lo + j] = got[j]; // resync with the unit
        }
        return { bad, got };
      };
      // rounds: one value per parameter, parameters on bytes of their own
      for (;;) {
        const used = new Set();
        const written = [];
        for (const pl of plans) {
          if (pl.i >= pl.vals.length) continue;
          const bytes = range(pl.p.offset, pl.p.offset + lenOf(pl.p) - 1);
          if (bytes.some((b) => used.has(b))) continue;
          bytes.forEach((b) => used.add(b));
          const v = pl.vals[pl.i++];
          writeParam(cur, pl.p, v);
          send(obj.sendParam(pl.p, v, cur, ctx));
          written.push({ p: pl.p, v, before: null });
          res.values++;
          if (one) break;
        }
        if (!written.length) break;
        res.rounds++;
        trace?.(`${M.hexAddr(addr)} ${written.map((w) => `${w.p.key}=${w.v}`).join(' ')}`);
        await check(written, 'round');
        for (const w of written) if (w.bad) res.failed.push({ key: w.p.key, label: w.p.label, offset: w.p.offset, value: w.v });
      }
      // put the leaf back to T0
      const putBack = async () => {
        cur.set(T0.subarray(lo, hi), lo);
        send([M.dt1(addr, Array.from(T0.subarray(lo, hi)), DEV)]);
        await g.client.drain();
        const got = await readLeaf();
        let d = 0; for (let j = 0; j < n; j++) if (got[j] !== T0[lo + j]) d++;
        return d;
      };
      res.restoreDiff += await putBack();
      // differences tried again alone (from T0)
      const failedHere = res.failed.filter((f) => f.offset >= lo && f.offset < hi && !f.retried);
      for (const f of failedHere) {
        f.retried = true;
        const p = params.find((q) => q.key === f.key);
        trace?.(`${M.hexAddr(addr)} alone ${p.key}=${f.value}`);
        writeParam(cur, p, f.value);
        const expect = Array.from(cur.subarray(p.offset, p.offset + lenOf(p)));
        send(obj.sendParam(p, f.value, cur, ctx));
        await g.client.drain();
        const got = await readLeaf();
        const unit = got.slice(p.offset - lo, p.offset - lo + lenOf(p));
        const others = []; for (let j = 0; j < n; j++) if ((j < p.offset - lo || j >= p.offset - lo + lenOf(p)) && got[j] !== cur[lo + j]) others.push(lo + j);
        const unitVal = unit.includes(null) ? null : readParam(Uint8Array.from([...cur.subarray(0, p.offset), ...unit, ...cur.subarray(p.offset + lenOf(p))]), p);
        res.single.push({ key: p.key, label: p.label, offset: p.offset, sent: f.value, expect, unit, unitValue: unitVal, ok: unit.every((b, j) => b === expect[j]), others });
        res.restoreDiff += await putBack();
      }
    }
    log(`  ${st.key}: ${res.values} values so far, ${res.failed.length} differed in a round, ${res.side.length} side effects`);
  }
  return res;
}

// ------------------------------------------------------------------ a random patch in every range
function randomPatch(obj, base, seed = 1) {
  let s = seed >>> 0;
  const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 2 ** 32; };
  const d = Uint8Array.from(base);
  for (const p of obj.params) {
    // the engine's own values (patch struct) and the effects / chord memory (patch2); the step sequencer (patch3: raw
    // assign targets, flag words) keeps the unit's values: a random patch with random step words stored into user
    // memory came just before the 4th hang (2026-11-30); patch3 is checked value by value in the live edits
    if (typeof p.offset !== 'number' || p.offset >= M.S_PATCH3.at || p.min === p.max || p.get || p.send || p.readOnly || SKIP.test(p.key) || (p.hidden && /^name\d+$/.test(p.key))) continue;
    const vals = p.options?.length ? p.options.map((o) => o[0]).filter((v) => v >= p.min && v <= p.max) : null;
    const v = vals ? vals[Math.floor(rnd() * vals.length)] : p.min + Math.floor(rnd() * (p.max - p.min + 1));
    writeParam(d, p, v);
  }
  obj.setName(d, 'MM ROW11 RANDOM');
  return d;
}
const diffBytes = (a, b) => { const out = []; for (let i = 0; i < Math.max(a.length, b.length); i++) if (a[i] !== b[i]) out.push(i); return out; };
const where = (c) => { const st = M.structOf(c); return `${st.key}+${st.packed(c - st.at).toString(16)}h (compact ${c})`; };

// ------------------------------------------------------------------ commands
async function main() {
  if (!CMD) { console.error('usage: live_engines.mjs state|slot|install|check|select|temp|setup ... (see the header)'); process.exit(2); }
  const t = await openPort();
  const { g, client, entries, errors } = device(t);
  try {
    if (CMD === 'state') {
      const recs = await slotRecords(client);
      const setup = await readSetup(client);
      const out = { when: new Date().toISOString(), ...recs, slotText: recs.slots.map(I.slotText), setup, setupText: setupText(setup) };
      if (ARGS[0]) fs.writeFileSync(ARGS[0], JSON.stringify(out, null, 1));
      log(`type ${recs.type}, ${recs.count} slots, OS ${I.versionText(recs.slots[0].os)}, iface ${recs.slots[0].iface.toString(16)}`);
      recs.slots.forEach((s) => log(`  slot ${s.slot}: ${I.slotText(s)} (model ${s.model})`));
      log(`  setup: ${setupText(setup)}`);
    } else if (CMD === 'setup') {
      const setup = await readSetup(client);
      if (ARGS[0]) fs.writeFileSync(ARGS[0], JSON.stringify({ when: new Date().toISOString(), setup, setupText: setupText(setup) }, null, 1));
      log(setupText(setup));
    } else if (CMD === 'slot') {
      const [n, out] = ARGS;
      const slot = Number(n);
      fs.mkdirSync(out, { recursive: true });
      const { startTransfer } = await js('devices/generic/dumpjob.js');
      const msgs = await startTransfer(g, { title: `Read PLUG-OUT ${slot}`, run: (io) => I.readSlotPatches(io, slot, { dev: DEV, listen: (fn) => t.on('sysex', fn) }) });
      if (!msgs) throw new Error(`reading PLUG-OUT ${slot} failed`);
      fs.writeFileSync(path.join(out, `slot${slot}.syx`), Buffer.concat(msgs.map((m) => Buffer.from(m))));
      log(`slot ${slot}: ${msgs.length} messages -> ${path.join(out, `slot${slot}.syx`)}`);
      if (COMPARE) {
        const r = compareMem(memOf(msgs), memOf(slotFiles(COMPARE, slot).flatMap(readMsgs)));
        log(`compared with ${COMPARE}: ${r.a} / ${r.b} bytes, ${r.diff} differ`, r.first.join('; '));
        // which patches differ
        const per = new Map();
        const a = memOf(msgs); const b = memOf(slotFiles(COMPARE, slot).flatMap(readMsgs));
        for (const k of new Set([...a.keys(), ...b.keys()])) if (a.get(k) !== b.get(k)) { const l = M.locate(k); const key = l ? l.patch : 'other'; per.set(key, (per.get(key) || 0) + 1); }
        if (per.size) log('patches that differ:', [...per.entries()].map(([p, c]) => `${typeof p === 'number' ? `${'ABCDEFGH'[p >> 3]}-${(p & 7) + 1}` : p} (${c})`).join(', '));
        fs.writeFileSync(path.join(out, `slot${slot}-compare.json`), JSON.stringify({ with: COMPARE, ...r, patches: Object.fromEntries(per) }, null, 1));
      }
    } else if (CMD === 'install') {
      const file = ARGS[0];
      const slot = SLOT;
      const bytes = new Uint8Array(fs.readFileSync(file));
      const id = I.identify(bytes, path.basename(file));
      log(`container: ${id.name}; ${id.notes}`);
      await g.host.library.put({ device: 'roland-system8', name: id.name, bytes, kind: 'plugout', notes: id.notes });
      if (BANK) {
        const info = JSON.parse(fs.readFileSync(path.join(BANK, 'info.json'), 'utf8'));
        const rec = info.slot[slot];
        const raw = Buffer.concat(slotFiles(BANK, slot).map((f) => fs.readFileSync(f)));
        const tag = I.backupTag(slot, { model: rec.model, version: parseInt(rec.version.replace('.', ''), 16) });
        await g.host.library.put({ device: 'roland-system8', name: `PLUG-OUT ${slot} backup (${path.basename(BANK)}): ${rec.name} ${rec.version} (64 patches)`, bytes: new Uint8Array(raw), kind: 'sysex', notes: `backup.py ${BANK}; ${tag}` });
        log(`patch bank entry from ${BANK} (${tag})`);
      }
      choices.form = { slot: String(slot), bank: BANK ? '0' : '' };
      const t0 = Date.now();
      const r = await I.installAction(apiFor(g, S8.objects[0]), entries.find((e) => e.kind === 'plugout'));
      if (!r) throw new Error(`the install did not finish: ${errors.map((e) => e.message).join(' / ') || 'cancelled'}`);
      log(`installed in ${((Date.now() - t0) / 1000).toFixed(1)} s: PLUG-OUT ${r.slot} = ${I.slotText(r.info)}; ${r.flows.length} flow replies, all equal to the records sent: ${r.flows.every((n, k) => n === 32 * k + 31)}; patch bank messages ${r.bank}`);
    } else if (CMD === 'select') {
      const [slot, patch] = ARGS.map(Number);
      for (const m of SHARED.recall(slot)(slot, patch, g.ctx)) t.send(Uint8Array.from(m));
      await wait(800);
      log(setupText(await readSetup(client)));
    } else if (CMD === 'temp') {
      const dir = ARGS[0];
      const msgs = readMsgs(path.join(dir, 'edit.syx')).filter((m) => { const l = M.locate(M.parse(m)?.addr ?? -1); return l?.kind === 'temp' && l.temp === 0; });
      for (const m of msgs) client.send(m);
      await client.drain();
      const want = memOf(msgs);
      const got = new Map();
      const d = await M.readFull(client, M.tempBases(0), DEV);
      M.FULL.forEach((st, k) => st.leaves.forEach(([p, n], li) => { for (let j = 0; j < n; j++) got.set(M.tempBases(0)[k] + p + j, d[st.starts[li] + j]); }));
      const r = compareMem(want, got);
      log(`temporary patch written from ${dir}: ${msgs.length} messages; read back: ${r.diff} of ${r.a} bytes differ`, r.first.join('; '));
    } else if (CMD === 'slotvals' || CMD === 'tempvals') {
      // slotvals / tempvals ENGINE KEY v1,v2,...: write each value of one parameter alone into user memory (PLUG-OUT
      // --slot --scratch) or into the temporary patch (after Play on that patch), read its leaf back; the leaf put back
      const [engine, key, list] = ARGS;
      const def = (await js(`devices/defs/${ENGINE_IDS[engine]}.js`)).default;
      const obj = def.objects[0];
      const api = apiFor(g, obj);
      const p = obj.params.find((q) => q.key === key);
      if (!p) throw new Error(`no parameter ${key}`);
      const st = M.structOf(p.offset);
      const k = M.FULL.indexOf(st);
      const li = st.leaves.findIndex(([, n], j) => p.offset >= st.starts[j] && p.offset < st.starts[j] + n);
      const [packed, n] = st.leaves[li];
      const lo = st.starts[li];
      let base;
      if (CMD === 'tempvals') { await obj.slots.play(api, SLOT, SCRATCH); await client.drain(); base = M.tempBases(0)[k]; } else base = M.slotBases(SLOT, SCRATCH)[k];
      const orig = Uint8Array.from(await readRange(client, base + packed, n));
      const cur = new Uint8Array(M.FULL_SIZE); cur.set(orig, lo);
      for (const v of list.split(',').map(Number)) {
        const d = Uint8Array.from(cur);
        writeParam(d, p, v);
        const m = M.parse(obj.sendParam(p, v, d, g.ctx));
        client.send(Uint8Array.from(M.dt1(base + (m.addr - M.tempBases(0)[k]), m.data, DEV)));
        await client.drain();
        const got = Uint8Array.from(await readRange(client, base + packed, n));
        const back = Uint8Array.from(d); back.set(got, lo);
        const others = []; for (let j = 0; j < n; j++) if (got[j] !== d[lo + j] && !(lo + j >= p.offset && lo + j < p.offset + (p.nibbles || p.size || 1))) others.push(lo + j);
        log(`${CMD} ${engine} ${key} = ${v}: unit ${readParam(back, p)}${others.length ? `, other bytes changed: ${others}` : ''}`);
        client.send(Uint8Array.from(M.dt1(base + packed, Array.from(orig), DEV)));
        await client.drain();
      }
      const fin = await readRange(client, base + packed, n);
      log(`leaf put back: ${fin.filter((b, j) => b !== orig[j]).length} bytes differ`);
    } else if (CMD === 'names') {
      // the name characters the editor writes (32-125), each held 250 ms in name character 2 of the temporary patch
      // (long enough to be drawn) and read back; the patch PLUG-OUT --slot --scratch is selected first; T0 sent back
      const def = (await js(`devices/defs/${ENGINE_IDS[ARGS[0] || 'JUNO-106']}.js`)).default;
      const obj = def.objects[0];
      const api = apiFor(g, obj);
      await obj.slots.play(api, SLOT, SCRATCH);
      await client.drain();
      const setup = await readSetup(client);
      if (((setup[8] << 4) | setup[9]) !== SLOT * 64 + SCRATCH) throw new Error(`not selected: ${setupText(setup)}`);
      const T0 = await obj.fetch(api);
      const p = obj.params.find((q) => q.key === 'name1');
      const cur = Uint8Array.from(T0);
      const bad = [];
      for (let c = p.min; c <= p.max; c++) {
        writeParam(cur, p, c);
        api.send(obj.sendParam(p, c, cur, g.ctx));
        await client.drain();
        await wait(250);
        const got = await readRange(client, M.tempBases(0)[0] + 0x80, 8); // the whole word PATCH NAME 000-003 (never from inside it)
        if (((got[2] << 4) | got[3]) !== c) bad.push(`${c}: ${got}`);
        if (c % 16 === 0) log(`  name character 2 = ${c} (${String.fromCharCode(c)}) taken`);
      }
      api.send(obj.sendAll.build(T0, g.ctx));
      await client.drain();
      const back = diffBytes(T0, await obj.fetch(api));
      log(`name characters ${p.min}-${p.max}: ${bad.length} not taken ${bad.join(', ')}; T0 sent back: ${back.length} bytes differ`);
    } else if (CMD === 'check') {
      await check(ARGS[0], ARGS[1], { g, client, t });
    } else throw new Error(`unknown command ${CMD}`);
  } finally {
    await client.drain().catch(() => {});
    client.dispose();
    await t.close();
  }
}

async function check(engine, out, { g, client }) {
  const E = ENGINES[engine];
  if (!E) throw new Error(`unknown engine ${engine} (${Object.keys(ENGINES).join(', ')})`);
  fs.mkdirSync(out, { recursive: true });
  if (g.transport.sim) g.transport.sim.state.slots[SLOT] = { model: E.model, version: E.version, name: engine };
  const def = (await js(`devices/defs/${ENGINE_IDS[engine]}.js`)).default;
  const obj = def.objects[0];
  const api = apiFor(g, obj);
  const ctx = g.ctx;
  const R = { engine, model: E.model, version: E.version, when: new Date().toISOString(), slot: SLOT, scratch: SCRATCH };
  const save = () => fs.writeFileSync(path.join(out, 'check.json'), JSON.stringify(R, null, 1));
  // the slot holds the engine?
  const recs = await slotRecords(client);
  const rec = recs.slots[SLOT];
  R.slotRecord = I.slotText(rec);
  if (rec.model !== E.model) throw new Error(`PLUG-OUT ${SLOT} holds ${I.slotText(rec)}, not ${engine}`);
  R.versionMatches = rec.version === E.version;
  log(`PLUG-OUT ${SLOT}: ${R.slotRecord}; the editor's tables are from ${engine} ${I.versionText(E.version)}`);
  // 1 the scratch patch, Play
  const scratchOrig = await obj.slots.fetch(api, SLOT, SCRATCH);
  fs.writeFileSync(path.join(out, 'scratch-orig.syx'), Buffer.concat(obj.slots.store(SLOT, SCRATCH, ctx, scratchOrig).map((m) => Buffer.from(m))));
  R.scratchName = obj.name(scratchOrig);
  log(`scratch ${SHARED.slotLabel(0, SCRATCH)} "${R.scratchName}" read`);
  const sentBefore = g.transport.sent;
  await obj.slots.play(api, SLOT, SCRATCH);
  await client.drain();
  R.play = { messages: g.transport.sent - sentBefore, toasts: toasts.slice() };
  const setup = await readSetup(client);
  R.setupAfterPlay = setupText(setup);
  R.play.selected = ((setup[8] << 4) | setup[9]) === SLOT * 64 + SCRATCH;
  log(`Play: ${R.play.messages} messages sent; setup: ${R.setupAfterPlay}`);
  if (!R.play.selected) { save(); throw new Error(`the SYSTEM-8 did not select PLUG-OUT ${SLOT} ${SHARED.slotLabel(0, SCRATCH)} (patch mode, Patch Ch ${CH + 1}?): the temporary patch would not be this engine's; stopped before any edit`); }
  // 2 the temporary patch
  const T0 = await obj.fetch(api);
  fs.writeFileSync(path.join(out, 'temp-T0.bin'), T0);
  R.tempName = obj.name(T0);
  const tvs = diffBytes(T0, scratchOrig);
  R.tempVsScratch = { differ: tvs.length, where: tvs.slice(0, 20).map(where) };
  const outOfRange = [];
  for (const p of obj.params) { if (typeof p.offset !== 'number') continue; const v = readParam(T0, p); if (typeof v === 'number' && (v < p.min || v > p.max)) outOfRange.push(`${p.key}=${v} (${p.min}-${p.max})`); }
  R.tempOutOfRange = outOfRange;
  log(`temporary patch "${R.tempName}": ${tvs.length} bytes differ from the scratch patch; ${outOfRange.length} values out of range ${outOfRange.slice(0, 8).join(', ')}`);
  save();
  // 3 every parameter as a live edit
  if (STEPS.has('live')) {
  const t0 = Date.now();
  const traceFile = path.join(out, 'trace.log');
  fs.writeFileSync(traceFile, '');
  R.live = await liveEdits(api, obj, T0, (line) => fs.appendFileSync(traceFile, `${new Date().toISOString().slice(11, 23)} ${line}
`));
  R.live.seconds = Math.round((Date.now() - t0) / 1000);
  log(`live edits: ${R.live.params} parameters, ${R.live.values} values in ${R.live.rounds} rounds (${R.live.seconds} s): ${R.live.failed.length} differed in a round, ${R.live.single.filter((s) => !s.ok).length} differ alone, ${R.live.side.length} side effects; leaves put back: ${R.live.restoreDiff} bytes differ`);
  for (const s of R.live.single.filter((x) => !x.ok)) log(`  ${s.key} (${s.label}) @${s.offset}: sent ${s.sent} [${s.expect}] -> unit [${s.unit}] = ${s.unitValue}${s.others.length ? `, other bytes changed: ${s.others}` : ''}`);
  save();
  }
  if (LEAF) { const back = await (async () => { api.send(obj.sendAll.build(T0, ctx)); await client.drain(); return diffBytes(T0, await obj.fetch(api)); })(); R.tempRestored = back.length; save(); log(`--leaf ${LEAF} only: T0 sent back, ${back.length} bytes differ`); return; }
  // 4 whole patches
  const sendWhole = async (d) => { api.send(obj.sendAll.build(d, ctx)); await client.drain(); const back = await obj.fetch(api); return diffBytes(d, back); };
  const RND = randomPatch(obj, T0, 11 + E.model);
  R.whole = {};
  for (const [label, d] of STEPS.has('whole') ? [['random', RND], ['init', obj.init()], ['T0', T0]] : []) {
    const dd = await sendWhole(d);
    R.whole[label] = { differ: dd.length, where: dd.slice(0, 20).map(where) };
    log(`whole patch ${label}: ${dd.length} bytes differ after the read back${dd.length ? `: ${dd.slice(0, 6).map(where).join(', ')}` : ''}`);
  }
  save();
  // 5 store, read back, recall
  const st = async (d) => { api.send(obj.slots.store(SLOT, SCRATCH, ctx, d)); await client.drain(); return diffBytes(d, await obj.slots.fetch(api, SLOT, SCRATCH)); };
  const recallTemp = async () => { api.send(obj.slots.recall(SLOT, SCRATCH, ctx)); await client.drain(); await wait(1500); return obj.fetch(api); };
  R.store = {};
  if (STEPS.has('store')) {
  let dd = await st(RND);
  R.store.random = { differ: dd.length, where: dd.slice(0, 20).map(where) };
  const tr = await recallTemp();
  const rd = diffBytes(RND, tr);
  R.store.recallRandom = { differ: rd.length, where: rd.slice(0, 20).map(where), setup: setupText(await readSetup(client)) };
  dd = await st(scratchOrig);
  R.store.original = { differ: dd.length, where: dd.slice(0, 20).map(where) };
  const to = await recallTemp();
  const od = diffBytes(scratchOrig, to);
  R.store.recallOriginal = { differ: od.length, where: od.slice(0, 20).map(where) };
  log(`store random: ${R.store.random.differ} differ; recalled into the temporary patch: ${rd.length} differ; original stored back: ${R.store.original.differ} differ; recalled: ${od.length} differ`);
  }
  // T0 back
  const back = await sendWhole(T0);
  R.tempRestored = back.length;
  log(`temporary patch T0 sent back: ${back.length} bytes differ`);
  R.ok = R.play.selected && (!R.live || (R.live.single.every((s) => s.ok) && !R.live.side.length && !R.live.restoreDiff)) && Object.values(R.whole).every((w) => !w.differ) && !R.store.random?.differ && !R.store.original?.differ && !R.tempRestored;
  R.steps = [...STEPS];
  save();
  log(`${engine}: ${R.ok ? 'every check passed' : 'DIFFERENCES (see check.json)'}`);
}

main().catch((e) => { log(`FAILED: ${e.message}`); process.exitCode = 1; });
