// The Alesis Wedge / MIDIVerb 4 / Microverb 4 / MIDIVerb III editors against each unit's own firmware run in the 8031
// emulator (emu.mjs): the check that stands in for a hardware check (no unit is connected). Every message the editor
// sends goes into the unit's serial port and through its own receiver; every answer is the one its own transmitter
// makes; read-backs are compared byte for byte (and with the unit's RAM where the layout is known).
//
//   node tools/alesis/emu/check_editor.mjs [--quick] [wedge ...]
//
// Through the editor's own functions (object request / match / decode and fetch, param send and after, sendAll,
// actions, slots fetch / store / recall / scanBank, toSyx, fullDump with libraryItems / fromSyx); a fake MIDI client
// answers from the emulator. --quick: a third of the configurations for the live edits (tests/alesis-emu.test.js).
import { unit, exchange, present, UNITS } from './emu.mjs';
import { readParam, writeParam, paramRange } from '../../../js/core/model/memmap.js';
import { fullDumpSteps } from '../../../js/devices/generic/fulldump.js';
import { cleanName } from '../../../js/devices/generic/namefield.js';
import { quadraverbPlan, gtExtra } from './check_quadraverb.mjs';
import { quadraverb2Plan } from './check_quadraverb2.mjs';
import { intellifexPlan } from '../../rocktron/check_intellifex.mjs';
import { efx10Plan } from '../../viscount/check_efx10.mjs';

export const DEFS = {
  wedge: '../../../js/devices/defs/alesis-wedge.js',
  midiverb4: '../../../js/devices/defs/alesis-midiverb4.js',
  midiverb4v103: '../../../js/devices/defs/alesis-midiverb4.js',
  microverb4: '../../../js/devices/defs/alesis-microverb4.js',
  microverb4c4: '../../../js/devices/defs/alesis-microverb4.js',
  midiverb3: '../../../js/devices/defs/alesis-midiverb3.js',
  midiverb3v100: '../../../js/devices/defs/alesis-midiverb3.js',
  quadraverb: '../../../js/devices/defs/alesis-quadraverb.js',
  quadraverbv103: '../../../js/devices/defs/alesis-quadraverb.js',
  quadraverbPlus: '../../../js/devices/defs/alesis-quadraverb-plus.js',
  quadraverbPlusv202: '../../../js/devices/defs/alesis-quadraverb-plus.js',
  quadraverbPlusv201: '../../../js/devices/defs/alesis-quadraverb-plus.js',
  quadraverbGT: '../../../js/devices/defs/alesis-quadraverb-gt.js',
  quadraverbGTv100: '../../../js/devices/defs/alesis-quadraverb-gt.js',
  quadraverb2: '../../../js/devices/defs/alesis-quadraverb2.js',
  intellifex: '../../../js/devices/defs/rocktron-intellifex.js',
  efx10: '../../../js/devices/defs/viscount-efx10.js',
};

export const hex = (a) => Array.from(a, (x) => x.toString(16).padStart(2, '0')).join(' ');
export const flat = (out) => (!out ? [] : Array.isArray(out) && typeof out[0] === 'number' ? out
  : (out instanceof Uint8Array ? Array.from(out) : out.flatMap((x) => (typeof x === 'number' ? [x] : Array.from(x)))));
export const list = (out) => (!out ? [] : (Array.isArray(out) && typeof out[0] === 'number') || out instanceof Uint8Array ? [Array.from(out)] : out.map((x) => Array.from(x)));
export const diffs = (a, b, skip = new Set()) => {
  const d = [];
  for (let i = 0; i < Math.max(a.length, b.length); i++) if (!skip.has(i) && a[i] !== b[i]) d.push(`${i}:${a[i]}->${b[i]}`);
  return d;
};
export const view = (p, d, ctx) => (p.dynamic ? { ...p, ...p.dynamic(d, ctx) } : p);

/** The editor's side: api / client objects whose MIDI goes to the emulated unit. */
export function harness(b, def, ctx, { gap = def.minGap ?? 20 } = {}) {
  // each message a minGap apart, as DeviceClient sends them
  const send = (out, o = {}) => {
    const got = [];
    for (const m of list(out)) got.push(...exchange(b, m, { quiet: Math.max(gap * 1000, 20000), ...o }));
    return got;
  };
  const request = (bytes, match, { quiet = 400000, max = 30e6 } = {}) => {
    let hit = null;
    const all = exchange(b, flat(bytes), { quiet, max, each: (raw) => { if (!hit && match(raw)) hit = raw; }, done: () => !!hit });
    if (!hit) throw new Error(`no reply to ${hex(flat(bytes)).slice(0, 40)} (got ${all.length} messages)`);
    return hit;
  };
  const client = {
    s: { timeout: 2500 },
    async request(bytes, opts = {}) { const raw = request(bytes, (r) => (opts.match ? opts.match(null, r) : true)); return { raw, messages: [{ raw }] }; },
  };
  const forms = [];
  const api = {
    ctx, g: { client },
    data: null,
    send: (out) => send(out),
    request: async (bytes, match, decode) => decode(request(bytes, match), ctx),
    setData: (d) => { api.data = Uint8Array.from(d); },
    form: async () => forms.shift() ?? null,
    confirm: async () => true,
    toast: () => {},
    refresh: () => {},
  };
  return { api, send, request, forms };
}

/** Change every editable parameter of a copy to another of its values (seed: how far along its list). */
export function edit(obj, data, ctx, seed = 1, skip = () => false) {
  const d = Uint8Array.from(data);
  for (const p0 of obj.params) {
    if (skip(p0)) continue;
    const p = view(p0, d, ctx);
    if (p.readOnly || p.hidden || p.get) continue;
    const opts = p.options;
    const cur = readParam(d, p);
    let v;
    if (opts?.length > 1) v = opts[(opts.findIndex(([x]) => x === cur) + seed) % opts.length][0];
    else if (p.max !== undefined) { const lo = p.min ?? 0; v = lo + ((cur - lo + seed) % (p.max - lo + 1)); } else continue;
    writeParam(d, p, v);
  }
  return d;
}
export function ends(p) {
  if (p.options?.length) { const v = p.options.map(([x]) => x); return [Math.min(...v), Math.max(...v)]; }
  const r = paramRange(p);
  return [r.min, r.max];
}

// ======================================================================== Wedge, MIDIVerb 4
// One software family (docs/devices/alesis-wedge.md, alesis-midiverb4.md): the RAM addresses and routines as each
// image has them.
const WEDGE = {
  storeAction: 'Store via Wedge', EDIT: 0xa2b4, USER: 0xa500, TABLE: 0xa300, SIZE: 38, RAW: 14, NCFG: 28,
  PCHG: 0xa28e, CHAN: 0xa289, OVERFLOW: 0x1692, ERROR: 0x1d00, RESTORE: '2105', GLOBALRX: '1DD0',
  identity: 'f0 7e 00 06 02 00 00 0e 00 00 15 00 01 00 02 00 f7', IDREAD: '19A0',
  lengths: { 0: 19, 1: 264, 2: 70, 3: 7944 }, all: [0, 1, 3, 2],
  // System object bytes in RAM: levels A294-A297, Mod#X A28A, AmpX A28C, Mod#Y A28B, AmpY A28D, flags A280
  globalRam: [0xa294, 0xa295, 0xa296, 0xa297, 0xa28a, 0xa28c, 0xa28b, 0xa28d, 0xa280], levels: 4, modX: 4, ampX: 5, modY: 6,
  refusals: [],
  live: '06 parameter change',
  factory: '610B / 6FE3',
};
const MIDIVERB4 = {
  storeAction: 'Store via MIDIVerb', EDIT: 0x22cc, USER: 0x2500, TABLE: 0x2300, SIZE: 26, RAW: 10, NCFG: 32,
  PCHG: 0x229f, CHAN: 0x2287, OVERFLOW: 0xb5aa, ERROR: 0xbd4b, RESTORE: 'C0F8', GLOBALRX: 'BD87',
  identity: 'f0 7e 00 06 02 00 00 0e 00 00 11 00 01 00 04 00 f7', IDREAD: 'BA37',
  lengths: { 0: 22, 1: 264, 2: 50, 3: 5384 }, all: [0, 1, 2, 3],
  // levels 228B-2290, Mod#X 2289, AmpX 229D, Mod#Y 228A, AmpY 229E, footswitch 2288, flags 2280
  globalRam: [0x228b, 0x228c, 0x228d, 0x228e, 0x228f, 0x2290, 0x2289, 0x229d, 0x228a, 0x229e, 0x2288, 0x2280], levels: 6, modX: 6, ampX: 7, modY: 8,
  refusals: [['Footswitch 2 (CtL)', 10, 2]],
  live: 'the whole program (02) for each change',
  factory: 'EA67',
};
// v1.03: the same RAM layout and messages, the code moved (routines found by their texts and byte patterns)
const MIDIVERB4_103 = {
  ...MIDIVERB4, OVERFLOW: 0xb65f, ERROR: 0xbdfe, RESTORE: 'C1A7', GLOBALRX: 'BE3A', IDREAD: 'BAEA',
  identity: 'f0 7e 00 06 02 00 00 0e 00 00 11 00 01 00 03 00 f7', factory: 'the user bank table',
};

function familyPlan(U, defPath) {
  return async (b, def, ok, { quick }) => {
  const ctx = { channel: 0 };
  const { api, send, request, forms } = harness(b, def, ctx);
  const W = await import(defPath);
  const eff = def.objects.find((o) => o.key === 'effect'), sys = def.objects.find((o) => o.key === 'global');
  const sl = eff.slots;
  const ram = (a, n) => b.xram.slice(a, a + n);
  const { EDIT, USER, TABLE, SIZE, RAW } = U;
  const h4 = (a) => a.toString(16).toUpperCase();
  const fetchEdit = () => eff.decode(request(eff.request(ctx), eff.match), ctx);
  const userRam = (n) => ram(USER + SIZE * n, SIZE);
  const GN = U.globalRam.length;
  // the receive ring (256 bytes) overflowing shows " MIDI RECEIVE OVERFLOW": counted throughout
  let overflows = 0;
  b.hooks.set(U.OVERFLOW, () => { overflows++; return false; });

  // ------------------------------------------------------------------ identity
  {
    const std = send([0xf0, 0x7e, 0x7f, 0x06, 0x01, 0xf7], { quiet: 200000 });
    const longer = send([0xf0, 0x7e, 0x7f, 0x06, 0x01, 0x00, 0xf7], { quiet: 200000 });
    ok(`identity: the standard request F0 7E 7F 06 01 F7 gets ${std.length ? hex(std[0]) : 'no answer'}; with one byte more before F7 (the receiver ${U.IDREAD} reads one) ${longer.length ? hex(longer[0]) : 'no answer'}`,
      [...(std.length ? ['the standard request was answered'] : []), ...(longer.length && hex(longer[0]) === U.identity ? [] : ['no identity reply'])]);
  }

  // ------------------------------------------------------------------ requests
  const L = U.lengths;
  const expect = { 0x42: [[2, L[2]]], 0x43: [[3, L[3]]], 0x40: [[0, L[0]]], 0x41: [[1, L[1]]], 0x7f: U.all.map((k) => [k, L[k]]) };
  for (const r of def.requests) {
    const bytes = r.bytes(ctx);
    const got = send(bytes, { quiet: 400000, max: 30e6 });
    const want = expect[bytes[6]];
    const d = [];
    if (got.length !== want.length) d.push(`${got.length} answers`);
    got.forEach((m, i) => { if (!want[i] || m[6] !== want[i][0] || m.length !== want[i][1]) d.push(`answer ${i}: op ${m[6]} length ${m.length}`); });
    ok(`request ${r.label} (${hex(bytes)}): ${got.map((m) => `op ${m[6].toString(16).padStart(2, '0')} (${m.length} bytes)`).join(', ')}`, d);
  }

  // ------------------------------------------------------------------ the editor's ROM copies
  {
    const bank = await sl.fetch(api, 0, 0).then(() => Array.from({ length: 128 }, (_, n) => userRam(n)));
    const uf = bank.flatMap((d, n) => diffs(W.userFactoryData(n), d).map((x) => `user ${n} ${x}`));
    ok(`the user bank after a reset (firmware ${U.factory} copied by its own reset) equals the USER_FACTORY table of the editor`, uf);
    const PCHG = U.PCHG, pchg = b.xram[PCHG];
    b.xram[PCHG] = 1; // PChg On (Util page), so CC 0 = 0 and a program change recall a preset
    const pd = [];
    for (let n = 0; n < 128; n += quick ? 9 : 1) {
      send(sl.recall(1, n, ctx));
      const e = fetchEdit();
      pd.push(...diffs(W.presetData(n), e, new Set([0])).map((x) => `preset ${n} ${x}`));
      if (e[0] !== 0) pd.push(`preset ${n}: edit position ${e[0]}`);
    }
    b.xram[PCHG] = pchg;
    ok(`${quick ? 'every 9th preset' : 'every preset'} recalled on the unit (PChg On, CC 0 = 0, program change) equals the PRESETS table of the editor (what the Preset slots show and fetch); a recall sets the edit position (byte 0) to 0`, pd);
  }

  // ------------------------------------------------------------------ program (edit buffer)
  {
    const e0 = fetchEdit();
    ok(`program: the edit buffer read (42h, "${eff.name(e0)}", ${W.ALGORITHMS[e0[1]].name}) equals the unit's RAM ${h4(EDIT)}-${h4(EDIT + SIZE - 1)}`, diffs(ram(EDIT, SIZE), e0));
  }
  // every configuration: a program of it, every parameter changed, sent whole (Send to edit buffer), read back;
  // then every parameter of it as a live edit (06) at both ends of its range, read back
  const cfgs = W.ALGORITHMS.map((_, c) => c).filter((c) => !quick || c % 3 === 0);
  const whole = [], liveD = [];
  let nLive = 0;
  for (const c of cfgs) {
    const base = W.presetData(W.PRESETS.findIndex((h) => parseInt(h.slice(2, 4), 16) === c));
    const want = edit(eff, base, ctx, c + 1, (p) => p.key === 'config');
    W.setName(want, `Cfg ${c} test`);
    send(eff.sendAll.build(want, ctx));
    const got = fetchEdit();
    whole.push(...diffs(want, got).map((x) => `${c}:${x}`), ...diffs(want, ram(EDIT, SIZE)).map((x) => `${c} RAM:${x}`));
    for (const end of [0, 1]) {
      const d = Uint8Array.from(got);
      for (const p0 of eff.params.filter((p) => /^p\d+$/.test(p.key))) {
        const p = view(p0, d, ctx);
        if (p.hidden) continue;
        const v = ends(p)[end];
        writeParam(d, p, v);
        send(p.send(readParam(d, p), ctx, d));
        p.after?.(d, v, ctx);
        nLive++;
      }
      liveD.push(...diffs(d, fetchEdit()).map((x) => `${c}/${end ? 'max' : 'min'}:${x}`));
    }
  }
  ok(`program: ${cfgs.length} configurations${quick ? ' (every third)' : ''}: a program of each with every parameter changed and renamed, sent whole (Send to edit buffer, 02), read back (42) and in RAM`, whole);
  ok(`program: ${nLive} live edits (${U.live}; each parameter of each configuration at both ends of its range), read back`, liveD);
  {
    // configuration, edit position: sent whole; a configuration change limits values to its maxima as the editor does
    const d = fetchEdit();
    const pc = eff.params.find((p) => p.key === 'config'), pp = eff.params.find((p) => p.key === 'position');
    const dd = [];
    for (const c of [0, U.NCFG - 1, 20]) {
      writeParam(d, pc, c);
      send(pc.send(c, ctx, d));
      pc.after(d, c, ctx);
      dd.push(...diffs(d, fetchEdit()).map((x) => `cfg ${c}:${x}`));
      const opts = view(pp, d, ctx).options;
      for (const [v] of [opts[0], opts[opts.length - 1]]) {
        writeParam(d, pp, v);
        send(pp.send(v, ctx, d));
        dd.push(...diffs(d, fetchEdit()).map((x) => `pos ${v}:${x}`));
      }
    }
    ok(`program: Configuration changes (0, ${U.NCFG - 1}, 20) and the Edit position at both ends of its list, sent whole, read back`, dd);
  }
  {
    // the name box (nameField) and Store via Wedge (actions)
    const d0 = fetchEdit();
    const nf = eff.nameField;
    const want = cleanName('Renamed ~!', nf);
    api.data = nf.set(Uint8Array.from(d0), want);
    send(nf.send(api.data, ctx, d0));
    const r = fetchEdit();
    const dd = diffs(api.data, r);
    if (nf.get(r) !== nf.get(api.data)) dd.push(`name "${nf.get(r)}"`);
    ok(`program: the name box sends the program whole ("${eff.name(r)}" read back)`, dd);
    const ds = [];
    for (const n of [0, 127]) {
      api.data = edit(eff, r, ctx, n + 2, (p) => p.key === 'config');
      forms.push({ n: String(n) });
      await eff.actions.find((a) => a.label === U.storeAction).run(api);
      const u = (await sl.fetch(api, 0, n));
      W.fitProgram(api.data);
      ds.push(...diffs(api.data, u).map((x) => `${n}:${x}`), ...diffs(u, userRam(n)).map((x) => `${n} RAM:${x}`));
    }
    ok(`program: ${U.storeAction} (02 then 05 n) into user 000 and 127, read back from the user bank (43) and RAM ${h4(USER)} + ${SIZE}n`, ds);
  }
  {
    // slots: store (04 n), read back; names; a program outside the receiver's limits is refused whole
    const ds = [];
    for (const n of [0, 1, 126, 127]) {
      const x = edit(eff, W.presetData(n * 3 % 128), ctx, n, (p) => p.key === 'config');
      W.setName(x, `Slot ${n}`);
      send(sl.store(0, n, ctx, x));
      ds.push(...diffs(x, await sl.fetch(api, 0, n)).map((s) => `${n}:${s}`), ...diffs(x, userRam(n)).map((s) => `${n} RAM:${s}`));
    }
    ok('program: slot Store into user 000, 001, 126, 127 (04 n), read back (43) and in RAM', ds);
    const names = [];
    await sl.scanBank(api, 0, (i, n) => { names[i] = n; });
    const bank = Array.from({ length: 128 }, (_, n) => eff.name(userRam(n)));
    ok(`program: Read names of the user bank (${names.filter((x) => x !== undefined).length}: "${names[0]}" ... "${names[127]}") equal the names in RAM`, diffs(bank, names));
    const pn = [];
    await sl.scanBank(api, 1, (i, n) => { pn[i] = n; }).catch(() => {});
    // the decoder backs each byte up before writing it and puts the backups back when a byte is out of range
    const rf = [];
    let errors = 0;
    b.hooks.set(U.ERROR, () => { errors++; return false; });
    const kept0 = [];
    for (const [label, change] of [
      ['a parameter above its maximum', (x) => { const i = W.ALGORITHMS[x[1]].max.findIndex((m) => m > 0 && m < 255); x[RAW + i] = W.ALGORITHMS[x[1]].max[i] + 1; }],
      [`configuration ${U.NCFG}`, (x) => { x[1] = U.NCFG; }],
      ['a name character below 20h', (x) => { x[6] = 0x1f; }],
    ]) {
      const before = userRam(5);
      const bad = Uint8Array.from(W.presetData(9));
      change(bad);
      send(W.msg.program(ctx, 5, bad));
      const after = userRam(5);
      rf.push(...diffs(before, after, new Set([0])).map((x) => `${label}: ${x}`));
      kept0.push(after[0] === bad[0] ? 'new' : after[0] === before[0] ? 'old' : `${after[0]}`);
      if (errors !== 1) rf.push(`${label}: the error routine ${h4(U.ERROR)} ran ${errors} times`);
      errors = 0;
      send(sl.store(0, 5, ctx, before));
    }
    b.hooks.delete(U.ERROR);
    const want0 = U.RESTORE ? 'new' : 'old';
    if (kept0.some((x) => x !== want0)) rf.push(`byte 0: ${kept0.join(', ')}`);
    ok(`program: a program with a parameter above its maximum, configuration ${U.NCFG} or a name character below 20h (what fitProgram and setName prevent) is refused (${h4(U.ERROR)}: "!!! SYSEX DATA ERROR !!!"): user 005 keeps bytes 1-${SIZE - 1}, byte 0 ${U.RESTORE ? `takes the new edit position (restore loop ${U.RESTORE})` : 'kept too'}`, rf);
  }
  {
    // Play: CC 0 + program change, with PChg as the unit's reset leaves it and set on the panel (On, tbL, OFF)
    const PCHG = U.PCHG;
    const res = [], dd = [];
    for (const [mode, label] of [[b.xram[PCHG], `reset (${['OFF', 'On', 'tbL'][b.xram[PCHG]]})`], [1, 'On'], [2, 'tbL'], [0, 'OFF']]) {
      b.xram[PCHG] = mode;
      for (const [bank, i] of [[0, 9], [1, 17], [0, 126]]) {
        send(eff.params.find((p) => p.key === 'config').send(0, ctx, W.presetData(40))); // something else first
        send(sl.recall(bank, i, ctx));
        const e = fetchEdit();
        const want = bank === 1 ? W.presetData(i) : userRam(i);
        const same = !diffs(want, e, new Set([0])).length && e[0] === 0;
        res.push(`${label} ${bank ? 'Pset' : 'User'} ${i}: ${same ? 'recalled' : 'not recalled'}`);
        const should = mode === 1 || (mode === 2 && bank === 0);
        if (same !== should) dd.push(`${label} ${bank ? 'Pset' : 'User'} ${i}: ${same ? 'recalled' : 'not recalled'}`);
      }
    }
    b.xram[PCHG] = 2;
    ok(`program: Play (CC 0 bank, program change): ${res.join(', ')} (tbL maps n to User n as the reset leaves the table)`, dd);
  }

  // ------------------------------------------------------------------ system: global + program change table
  {
    const s0 = await sys.fetch(api);
    const rs = U.globalRam.map((a) => b.xram[a]);
    ok(`system: read (40h + 41h) equals RAM (${U.globalRam.map(h4).join(' ')}, table ${h4(TABLE)}): flags ${s0[GN - 1].toString(2).padStart(8, '0')}`, [...diffs(rs, s0.slice(0, GN)), ...diffs(ram(TABLE, 128), s0.slice(GN)).map((x) => `table ${x}`)]);
    const s1 = edit(sys, s0, ctx, 3);
    send(sys.toSyx(s1, ctx));
    const s1b = await sys.fetch(api);
    ok(`system: every setting changed (${diffs(s0, s1).length} bytes), sent (00 + 01), read back`, diffs(s1, s1b));
    const dl = [];
    let n = 0;
    for (const end of [0, 1]) {
      const d = Uint8Array.from(s1b);
      for (const p of sys.params.filter((x) => !x.readOnly && (!quick || x.section === 'global' || x.offset % 9 === 0 || x.offset === GN + 127))) {
        const v = ends(p)[end];
        writeParam(d, p, v);
        send(p.send(v, ctx, d));
        n++;
      }
      dl.push(...diffs(d, await sys.fetch(api)).map((x) => `${end ? 'max' : 'min'}:${x}`));
    }
    ok(`system: ${n} settings at both ends of their lists, each sent as the editor sends it (the global message or the whole table), read back`, dl);
    // the receiver's limits: Mod# 123 / Amp 198 (the Util page's last values) are refused; the global receiver
    // stores each value as it comes, so the values before the refused byte are taken and the rest is kept
    const rl = [];
    const lim = [['Mod#X 123', U.modX, 123], ['AmpX 198', U.ampX, 198], ...U.refusals];
    for (const [label, at, v] of lim) {
      const s2 = await sys.fetch(api);
      const g = Uint8Array.from(s2);
      for (let k = 0; k < U.levels; k++) g[k] = (s2[k] + 7) % 100;
      for (let k = U.modX; k < at; k++) g[k] = (s2[k] + 1) % 100;
      g[at] = v;
      for (let k = at + 1; k < GN - 1; k++) g[k] = s2[k] ? s2[k] - 1 : 1;
      send(W.msg.global(ctx, g));
      const got = await sys.fetch(api);
      rl.push(...diffs([...g.slice(0, at), ...s2.slice(at, GN)], got.slice(0, GN)).map((x) => `${label}: ${x}`));
    }
    ok(`system: a global message with ${lim.map((x) => x[0]).join(', ')} (past the editor's lists) is refused at that byte (${U.GLOBALRX}): the values before it are taken, the rest kept`, rl);
    send(sys.toSyx(s0, ctx));
  }
  {
    // channel and Omni: with Omni off the unit takes only its channel (the Util MIDI page; IRAM 1D = channel - 1)
    const s = await sys.fetch(api);
    const omni = sys.params.find((p) => p.key === 'omni');
    const d = Uint8Array.from(s); writeParam(d, omni, 0);
    send(omni.send(0, ctx, d));
    b.xram[U.CHAN] = 5; b.cpu.iram[0x1d] = 4; // the Util MIDI page on channel 5 (stored 1-16; the code sets 1D = channel - 1)
    const c4 = harness(b, def, { channel: 4 });
    const none = send(W.msg.request(ctx, 0x40), { quiet: 300000 });
    const yes = c4.send(W.msg.request({ channel: 4 }, 0x40), { quiet: 300000 });
    c4.send([0xb4, 125, 0]);
    const after = send(W.msg.request(ctx, 0x40), { quiet: 300000 });
    c4.send([0xb4, 124, 0]);
    const off = send(W.msg.request(ctx, 0x40), { quiet: 300000 });
    ok(`channel: Omni off and the unit on channel 5: a request on channel 1 gets ${none.length} answers, on channel 5 ${yes.length}; CC 125 (Omni on) on channel 5, then channel 1 gets ${after.length}; CC 124 (Omni off), then ${off.length}`,
      [...(none.length ? ['answered on another channel'] : []), ...(yes.length === 1 ? [] : ['not answered on its channel']), ...(after.length === 1 ? [] : ['Omni on not taken']), ...(off.length ? ['Omni off not taken'] : [])]);
    b.xram[U.CHAN] = 0; b.cpu.iram[0x1d] = 0;
    send(sys.toSyx(s, ctx));
  }

  // ------------------------------------------------------------------ complete dump (Branch Library)
  {
    const steps = fullDumpSteps(def);
    const dump = () => steps.flatMap((s) => send(s.bytes(ctx), { quiet: (s.quiet ?? 2000) * 1000, max: 60e6 }).filter((x) => x[0] === 0xf0));
    const first = dump();
    const items = def.libraryItems(first, ctx);
    const obj = (k) => def.objects.find((o) => o.key === k);
    const unparsed = items.filter((it) => it.object && !(it.object === 'effect' ? eff : sys).fromSyx(it.msgs));
    ok(`complete dump: ${steps.map((s) => s.label).join(' + ')}: ${first.length} messages (${first.map((m) => m[6]).join(', ')}), ${items.length} library items, each parsed by its object`, [...unparsed.map((it) => it.label), ...(first.length === 4 ? [] : ['not 4 messages'])]);
    void obj;
    // change the unit, send the dump back message by message, dump again
    send(sl.store(0, 3, ctx, edit(eff, userRam(3), ctx, 5, (p) => p.key === 'config')));
    send(eff.sendAll.build(W.presetData(77), ctx));
    const s = await sys.fetch(api);
    send(sys.toSyx(edit(sys, s, ctx, 2), ctx));
    for (const m of first) send(Array.from(m), { quiet: 400000 });
    const second = dump();
    const d = [];
    if (second.length !== first.length) d.push(`${first.length} -> ${second.length} messages`);
    first.forEach((x, i) => { const y = second[i]; if (!y || diffs(x, y).length) d.push(`message ${i} (op ${x[6]}): ${y ? diffs(x, y).slice(0, 4).join(' ') : 'missing'}`); });
    ok('complete dump sent back after changes (user 003, the edit buffer, the global settings): a second dump equals the first byte for byte', d);
  }
  ok(`MIDI receive ring: no overflow in the whole plan (${overflows} times " MIDI RECEIVE OVERFLOW")`, overflows ? ['overflow'] : []);
  };
}

// ======================================================================== Microverb 4
// C4C v1.02 and C4 v1.01 (docs/devices/alesis-microverb4.md): the current program is IRAM 26h (25h in v1.01: number,
// bit 7 = user bank), 13h
// (Edit A), 12h (Edit B) and bit 2F.6 (builds on the user factory program); user program n is EEPROM 2n (Edit A,
// bit 7 = base) and 2n + 1 (Edit B). The unit echoes what it receives (soft thru, bit 2F.0, on after a reset).
const microverb4Plan = (MV) => async (b, def, ok, { quick }) => {
  const ctx = { channel: 0 };
  const { api, send, request } = harness(b, def, ctx);
  const M = await import(DEFS.microverb4);
  const eff = def.objects[0], sl = eff.slots;
  const echo = (sent) => (m) => hex(m) !== hex(sent);
  const req = (code) => { const r = M.msg.request(ctx, code); return send(r, { quiet: 400000 }).filter(echo(r)); };
  const fetchCur = () => eff.decode(request(eff.request(ctx), eff.match), ctx);
  const cur = () => { const i = b.cpu.iram; return Uint8Array.from([i[MV.cur] & 0x7f, (i[0x2f] >> 6) & 1, i[0x13], i[0x12]]); };
  const userEe = (n) => { const a = b.ee.mem[2 * n]; return Uint8Array.from([n, a >> 7, a & 0x7f, b.ee.mem[2 * n + 1]]); };
  const knobs = (d) => { const a = M.ALGORITHMS[M.baseRecord(d[0], d[1])[1]]; return [a.knobs[0].max, a.knobs[1].max]; };
  let overflows = 0, errors = 0;
  b.hooks.set(0x0061, () => { overflows++; return false; }); // the serial interrupt's ring-full path (sets 2E.6)
  b.hooks.set(MV.ERROR, () => { errors++; return false; }); // a refused message (it shows the error)

  {
    const std = send([0xf0, 0x7e, 0x7f, 0x06, 0x01, 0xf7], { quiet: 200000 }).filter((m) => m[4] === 2);
    const longer = send([0xf0, 0x7e, 0x7f, 0x06, 0x01, 0x00, 0xf7], { quiet: 200000 }).filter((m) => m[4] === 2);
    ok(`identity: the standard request F0 7E 7F 06 01 F7 gets ${std.length ? hex(std[0]) : 'no answer'}; with one byte more before F7 ${longer.length ? hex(longer[0]) : 'no answer'}`,
      [...(std.length ? ['the standard request was answered'] : []), ...(longer.length && hex(longer[0]) === MV.identity ? [] : ['no identity reply'])]);
  }
  {
    const want = { 0x40: [[0, 12]], 0x41: [[1, 308]], 0x7f: [[0, 12], [1, 308]] };
    for (const r of def.requests) {
      const bytes = r.bytes(ctx);
      const got = send(bytes, { quiet: 400000 });
      const answers = got.filter(echo(bytes));
      const w = want[bytes[6]];
      const d = [];
      if (answers.length !== w.length) d.push(`${answers.length} answers`);
      answers.forEach((m, i) => { if (!w[i] || m[6] !== w[i][0] || m.length !== w[i][1]) d.push(`answer ${i}: op ${m[6]} length ${m.length}`); });
      ok(`request ${r.label} (${hex(bytes)}): ${answers.map((m) => `op ${m[6].toString(16).padStart(2, '0')} (${m.length} bytes)`).join(', ')}${got.length > answers.length ? ' (and the request echoed: soft thru on)' : ''}`, d);
    }
    const r42 = req(0x42);
    ok(`request 42h (one user program): ${r42.length} answers (the receiver passes 2, not the number, to the transmitter: the editor reads user programs from 41h)`, r42.length ? ['answered'] : []);
  }
  {
    const all = M._test ? null : null; void all;
    const users = await (async () => { const out = []; await sl.scanBank(api, 0, () => {}); for (let n = 0; n < 100; n++) out.push(userEe(n)); return out; })();
    const fetched = [];
    for (const n of [0, 37, 99]) fetched.push([n, await sl.fetch(api, 0, n)]);
    ok('user programs after a reset (the EEPROM written by its own reset) equal the user factory table of the editor (C1A2 in C4C v1.02); the 41h dump as the slots read it equals the EEPROM',
      [...users.flatMap((d, n) => diffs(M.userFactoryProgram(n), d).map((x) => `user ${n} ${x}`)), ...fetched.flatMap(([n, d]) => diffs(userEe(n), d).map((x) => `slot ${n} ${x}`))]);
  }
  {
    const c0 = fetchCur();
    ok(`current program read (40h: number ${c0[0]}, base ${c0[1]}, A ${c0[2]}, B ${c0[3]}) equals IRAM ${MV.cur.toString(16)}h / 2F.6 / 13h / 12h`, diffs(cur(), c0));
    // every program number, both bases, Edit A and Edit B at both ends of their ranges, as the editor sends them
    const dd = [];
    let n0 = 0;
    const pNum = eff.params.find((p) => p.key === 'number'), pBase = eff.params.find((p) => p.key === 'base');
    const pA = eff.params.find((p) => p.key === 'editA'), pB = eff.params.find((p) => p.key === 'editB');
    for (let n = 0; n < 100; n += quick ? 7 : 1) {
      for (const base of [0, 1]) {
        const d = Uint8Array.from([n, base, 0, 0]);
        writeParam(d, pNum, n); send(pNum.send(n, ctx, d));
        writeParam(d, pBase, base); send(pBase.send(base, ctx, d)); pBase.after(d, base, ctx);
        for (const end of [0, 1]) {
          for (const p of [pA, pB]) {
            const v = view(p, d, ctx);
            const x = ends(v)[end];
            writeParam(d, v, x);
            send(p.send(x, ctx, d));
            n0++;
          }
          const got = fetchCur();
          dd.push(...diffs(d, got).map((x) => `${n}/${base}/${end}:${x}`), ...diffs(d, cur()).map((x) => `${n}/${base}/${end} IRAM:${x}`));
        }
      }
    }
    ok(`current program: ${quick ? 'every 7th' : 'every'} program number with both bases, Edit A and Edit B at both ends of their ranges (${n0} changes, each sent as the editor does: 00 n A B base), read back (40h) and in IRAM`, dd);
  }
  {
    // Store (03): into the current program's user number; slot Store (02 n)
    const ds = [];
    for (const n of [0, 99]) {
      const d = Uint8Array.from([n, n & 1, 0, 0]);
      const [ma, mb] = knobs(d);
      d[2] = Math.min(ma, 3 + n % 5); d[3] = Math.min(mb, mb - 1);
      send(eff.sendAll.build(d, ctx));
      await eff.actions.find((a) => a.label === 'Store').run(api);
      ds.push(...diffs(d, await sl.fetch(api, 0, n)).map((x) => `${n}:${x}`), ...diffs(d, userEe(n)).map((x) => `${n} EEPROM:${x}`));
    }
    ok('Send current program then Store (03) into user 00 and 99, read back (41h) and in the EEPROM', ds);
    const ss = [];
    for (const n of [0, 1, 98, 99]) {
      const d = Uint8Array.from([n, (n + 1) & 1, 0, 0]);
      const [ma, mb] = knobs(d);
      d[2] = ma; d[3] = Math.floor(mb / 2);
      send(sl.store(0, n, ctx, d));
      ss.push(...diffs(d, await sl.fetch(api, 0, n)).map((x) => `${n}:${x}`), ...diffs(d, userEe(n)).map((x) => `${n} EEPROM:${x}`));
    }
    ok('slot Store (02 n A B base) into user 00, 01, 98, 99, read back (41h) and in the EEPROM', ss);
    // a value above the knob maximum is refused (BA1A); the editor limits it first (fitProgram)
    const before = userEe(5);
    const bad = Uint8Array.from(before); bad[2] = knobs(bad)[0] + 1;
    errors = 0;
    if (bad[2] < 128) send(M.msg.program(ctx, 5, bad));
    ok(`a user program with Edit A above its maximum (what fitProgram prevents) is refused (${MV.ERROR.toString(16).toUpperCase()} ran ${errors} times): user 05 unchanged`, [...diffs(before, userEe(5)), ...(errors === 1 || bad[2] >= 128 ? [] : ['no error'])]);
  }
  {
    // Play: CC 0 + program change (the unit takes them while 2D.3 is set: as a reset leaves it)
    const res = [], dd = [];
    for (const [bank, i] of [[1, 0], [1, 57], [1, 99], [0, 3], [0, 99]]) {
      send(sl.recall(bank, i, ctx));
      const got = fetchCur();
      const want = bank ? M.presetProgram(i) : userEe(i);
      const bk = (b.cpu.iram[MV.cur] >> 7) ? 'user' : 'preset';
      res.push(`${bank ? 'Pset' : 'User'} ${i}: ${bk} ${got[0]} A ${got[2]} B ${got[3]}`);
      dd.push(...diffs([want[0], want[2], want[3]], [got[0], got[2], got[3]]).map((x) => `${bank}/${i}:${x}`));
      if ((bk === 'user') !== (bank === 0)) dd.push(`${bank}/${i}: bank ${bk}`);
      if (!bank) dd.push(...diffs([want[1]], [got[1]]).map((x) => `${bank}/${i} base:${x}`));
    }
    ok(`Play (CC 0 bank, program change): ${res.join(', ')} (presets with their Edit A / B from table C0A2, as the editor's PRESET_AB)`, dd);
  }
  {
    // every preset as the unit recalls it equals the editor's preset table
    const dd = [];
    for (let i = 0; i < 100; i += quick ? 9 : 1) {
      send(sl.recall(1, i, ctx));
      const got = fetchCur();
      const want = M.presetProgram(i);
      dd.push(...diffs([want[0], want[2], want[3]], [got[0], got[2], got[3]]).map((x) => `preset ${i}:${x}`));
    }
    ok(`${quick ? 'every 9th preset' : 'all 100 presets'} recalled on the unit: number and Edit A / B equal the editor's PRESET_AB (C0A2)`, dd);
  }
  {
    // channel and Omni
    exchange(b, [0xb0, 125, 0], { quiet: 100000 });
    const on = req(0x40).length;
    exchange(b, [0xb0, 124, 0], { quiet: 100000 });
    b.cpu.iram[0x1d] = 4;
    const c4 = harness(b, def, { channel: 4 });
    const other = req(0x40).length;
    const r4 = M.msg.request({ channel: 4 }, 0x40);
    const own = c4.send(r4, { quiet: 300000 }).filter(echo(r4)).length;
    b.cpu.iram[0x1d] = 0;
    ok(`channel: Omni on (CC 125) answers on any channel (${on}); Omni off (CC 124) on channel 5: channel 1 gets ${other}, channel 5 ${own}`, [...(on === 1 ? [] : ['Omni on']), ...(other ? ['answered on another channel'] : []), ...(own === 1 ? [] : ['not answered on its channel'])]);
  }
  {
    // complete dump (Branch Library): 7Fh = current + all user programs; sent back and dumped again
    const steps = fullDumpSteps(def);
    const dump = () => steps.flatMap((s) => { const r = s.bytes(ctx); return send(r, { quiet: (s.quiet ?? 2000) * 1000, max: 60e6 }).filter((x) => x[0] === 0xf0 && echo(r)(x)); });
    const first = dump();
    const items = def.libraryItems(first, ctx);
    const unparsed = items.filter((it) => it.object && !eff.fromSyx(it.msgs));
    ok(`complete dump: ${first.length} messages (${first.map((m) => m[6]).join(', ')}), ${items.length} library items, each parsed`, [...unparsed.map((it) => it.label), ...(first.length === 2 ? [] : ['not 2 messages'])]);
    const change = () => {
      for (const n of [4, 50, 99]) { const d = userEe(n); d[3] = d[3] ? d[3] - 1 : 1; send(sl.store(0, n, ctx, d)); }
      send(eff.sendAll.build(Uint8Array.from([60, 1, 0, 0]), ctx));
    };
    const compare = (second, d) => {
      if (second.length !== first.length) d.push(`${first.length} -> ${second.length} messages`);
      first.forEach((x, i) => { const y = second[i]; if (!y || diffs(x, y).length) d.push(`message ${i} (op ${x[6]}): ${y ? diffs(x, y).slice(0, 4).join(' ') : 'missing'}`); });
      return d;
    };
    // the 01 message as the unit sent it, at MIDI speed: its receive ring (24 bytes) overflows while it writes the EEPROM
    change();
    let ov = overflows;
    send(Array.from(first[1]), { quiet: 200000 });
    const rawOverflows = overflows - ov;
    const lost = compare(dump(), []).length;
    ok(`the 01 message (all user programs) sent as it is, at MIDI speed, with EEPROM writes of 5 ms: ${rawOverflows} receive overflow(s), ${lost ? 'the user programs after the overflow not written' : 'all written'} (why the editor sends a dump back as single programs)`, rawOverflows ? [] : ['no overflow: the rewrite is not needed']);
    // the Branch Library path: def.rewriteOnSend (one 02 per user program), each message minGap (20 ms) after the last
    // byte of the one before, without waiting for the unit; EEPROM write cycles of 5 ms and of 10 ms (the slowest)
    for (const busy of [5000, 10000]) {
      b.ee.busy = busy;
      change();
      const out = first.flatMap((m) => def.rewriteOnSend?.(m, ctx) || [m]);
      ov = overflows;
      // DeviceClient: the next message minGap after max(the message's own time, def.gapAfter) from its start
      for (const m of out) exchange(b, Array.from(m), { quiet: ((def.minGap ?? 20) + Math.max(0, (def.gapAfter?.(m) ?? 0) - m.length * 0.32)) * 1000, paced: true });
      exchange(b, [], { quiet: 200000 });
      const d = [];
      if (overflows !== ov) d.push(`${overflows - ov} receive overflows while it was sent back`);
      compare(dump(), d);
      ok(`complete dump sent back after changes (users 04, 50, 99, the current program) as the Branch Library sends it (${out.length} messages: 00 and 100 x 02 n from def.rewriteOnSend, paced by minGap ${def.minGap} ms and def.gapAfter ${def.gapAfter(out[1])} ms, without waiting for the unit), EEPROM writes of ${busy / 1000} ms: a second dump equals the first byte for byte, no overflow`, d);
    }
    b.ee.busy = 5000;
    overflows = 0;
  }
  ok(`MIDI receive ring (IRAM ${MV.ring}): no other overflow in the plan (${overflows})`, overflows ? ['overflow'] : []);
};

// ======================================================================== MIDIVerb III
// v1.01 (docs/devices/alesis-midiverb3.md): everything lives in the EEPROM (0000-06D5, 2816 type) with a work copy
// of 06xx in RAM 44xx; the unit sends only the all-data dump (00, asked by 02) and echoes what it receives (MIDI
// ECHO on after a reset: the SysEx header and F7 only).
// v1.00 answers no request: its dump sender (3320) runs in the SysEx parser's register bank and writes the dump into
// the receive ring (v1.01 selects bank 0 first). panelRead: every read is the dump the MIDI SEND page sends (the main
// loop calling 3320 in bank 0, as the page does), taken by the objects' receive() as the editor takes it.
const midiverb3Plan = (MV = {}) => async (b, def, ok, { quick }) => {
  const ctx = { channel: 0 };
  const h = harness(b, def, ctx);
  const { api, send, forms } = h;
  const V = await import(DEFS.midiverb3);
  const eff = def.objects.find((o) => o.key === 'effect'), mem = def.objects.find((o) => o.key === 'system');
  const sl = eff.slots, MEM = V.MEM;
  let request = h.request;
  if (MV.panelRead) {
    const panelSend = () => {
      let armed = true;
      b.hooks.set(0x01af, (c) => { if (!armed) return false; armed = false; c.push(0xaf); c.push(0x01); c.pc = 0x3320; return false; });
      const got = exchange(b, [], { quiet: 400000, max: 20e6 });
      b.hooks.delete(0x01af);
      return got.find((m) => V.isMidiverb3(m) && m[5] === 0);
    };
    request = (bytes, match) => {
      if (!(V.isMidiverb3(bytes) && bytes[5] === 2)) return h.request(bytes, match);
      const raw = panelSend();
      if (!raw || !match(raw)) throw new Error('no dump from the MIDI SEND page');
      return raw;
    };
    api.request = async (bytes, match, decode) => decode(request(bytes, match), ctx);
    // the editor takes the dump the MIDI SEND page sends through receive()
    const raw = panelSend();
    const viaReceive = raw && mem.receive(raw, mem.init(), ctx);
    ok(`the MIDI SEND page dump (3320 called from the main loop, register bank 0) taken by the Memory and Program objects' receive(): ${raw ? `${raw.length} bytes` : 'nothing'}`,
      raw && viaReceive && eff.receive(raw, eff.init(), ctx) ? diffs(ee0(), viaReceive) : ['not taken']);
  }
  const ee = (a, n) => b.ee.mem.slice(a, a + n);
  function ee0() { return b.ee.mem.slice(0, MEM.size); }
  const readMem = () => mem.fetch(api);
  const fetchEdit = () => eff.decode(request(eff.request(ctx), eff.match), ctx);
  let overflows = 0;
  b.hooks.set(0x0044, () => { overflows++; return false; }); // the serial interrupt's ring-full path (drops the ring)

  {
    const r = def.requests[0];
    const got = send(r.bytes(ctx), { quiet: 400000 });
    const dumps = got.filter((m) => V.isMidiverb3(m) && m[5] === 0);
    if (MV.panelRead) {
      ok(`request ${r.label} (${hex(r.bytes(ctx))}): ${dumps.length} dumps (v1.00: its sender runs in the wrong register bank); echoed: ${got.map((m) => hex(m)).join(' | ')}`, dumps.length ? ['answered'] : []);
    } else {
      ok(`request ${r.label} (${hex(r.bytes(ctx))}): ${dumps.map((m) => `00 (${m.length} bytes)`).join(', ')}; echoed: ${got.filter((m) => !dumps.includes(m)).map((m) => hex(m)).join(' | ')}`,
        dumps.length === 1 && dumps[0].length === 7 + 2 * MEM.size ? [] : ['no 3507-byte dump']);
    }
    for (const k of [4, 5, 6, 7]) {
      const before = ee(0, MEM.size);
      const r2 = send([0xf0, 0x00, 0x00, 0x0e, 0x03, k, 0x00, 0x00, 0xf7], { quiet: 200000 }).filter((m) => V.isMidiverb3(m));
      if (r2.length || diffs(before, ee(0, MEM.size)).length) ok(`opcode ${k} ignored`, ['it did something']);
    }
    ok('opcodes 04-07: ignored (no answer, the EEPROM unchanged)');
  }
  {
    const m0 = await readMem();
    ok('the memory after a reset (the firmware\'s own first power-on: EEPROM empty, then INT. PROG + STORE contents) read by the Memory object equals the editor\'s Factory contents (initMemory) and the EEPROM',
      [...diffs(V.initMemory(), m0), ...diffs(ee(0, MEM.size), m0).map((x) => `EEPROM ${x}`)]);
    const e = fetchEdit();
    ok('the edit buffer read equals EEPROM 0640 and its work copy in RAM 4440', [...diffs(ee(MEM.edit, 16), e), ...diffs(b.xram.slice(0x4440, 0x4450), e).map((x) => `RAM ${x}`)]);
  }
  {
    // every configuration: a program with every parameter changed, Send to edit buffer (01 7F), read back; then every
    // parameter as the editor sends it (03) at both ends of its range, read back
    const whole = [], live = [];
    let n = 0;
    const cfgOff = 11;
    for (let c = 0; c < 15; c += quick ? 2 : 1) {
      const base = V.factoryProgram(V.FACTORY.findIndex((h) => parseInt(h.slice(22, 24), 16) === c) >= 0 ? V.FACTORY.findIndex((h) => parseInt(h.slice(22, 24), 16) === c) : 0);
      base[cfgOff] = c;
      V.fitProgram(base);
      const want = edit(eff, base, ctx, c + 1, (p) => p.key === 'config');
      V.fitProgram(want);
      send(eff.sendAll.build(want, ctx));
      const got = fetchEdit();
      whole.push(...diffs(want, got).map((x) => `${c}:${x}`), ...diffs(want, ee(MEM.edit, 16)).map((x) => `${c} EEPROM:${x}`));
      for (const end of [0, 1]) {
        const d = Uint8Array.from(got);
        for (const p0 of eff.params) {
          const p = view(p0, d, ctx);
          if (p.hidden || p.readOnly || !p.send || p.key === 'config') continue;
          const v = ends(p)[end];
          writeParam(d, p, v);
          send(p.send(readParam(d, p), ctx, d));
          p.after?.(d, v, ctx);
          n++;
        }
        live.push(...diffs(d, fetchEdit()).map((x) => `${c}/${end ? 'max' : 'min'}:${x}`));
      }
    }
    ok(`program: ${quick ? 'every second configuration' : 'all 15 configurations'}: a program of each with every parameter changed, sent whole (01 7F), read back and in the EEPROM`, whole);
    ok(`program: ${n} live edits (03, every parameter of each configuration at both ends of its range; hidden ones left out), read back`, live);
    // configuration changes: the unit limits the delay time to the configuration (11AF) as the editor's after() does
    const d = fetchEdit();
    const pc = eff.params.find((p) => p.key === 'config');
    const cd = [];
    for (const c of [13, 0, 14, 5]) {
      const pt = eff.params.find((p) => p.key === 'dlTime');
      writeParam(d, view(pt, d, ctx), ends(view(pt, d, ctx))[1]);
      send(pt.send(readParam(d, pt), ctx, d));
      writeParam(d, pc, c);
      send(pc.send(c, ctx, d));
      pc.after(d, c, ctx);
      cd.push(...diffs(d, fetchEdit()).map((x) => `cfg ${c}:${x}`));
    }
    ok('program: CONFIG changes after the longest DELAY TIME (14 -> 1 -> 15 -> 6): the unit limits the delay as the editor does (11AF)', cd);
  }
  {
    // Store as user program (01 n), slot store, names
    const ds = [];
    for (const u of [100, 199]) {
      api.data = edit(eff, V.factoryProgram(u - 100), ctx, 3, (p) => p.key === 'config');
      V.fitProgram(api.data);
      forms.push({ n: String(u) });
      await eff.actions.find((a) => a.label === 'Store as user program').run(api);
      const m = await readMem();
      ds.push(...diffs(api.data, V.userProgram(m, u - 100)).map((x) => `${u}:${x}`), ...diffs(api.data, ee(16 * (u - 100), 16)).map((x) => `${u} EEPROM:${x}`));
      if (m[MEM.current] !== u || m[MEM.edited] !== 0) ds.push(`${u}: current ${m[MEM.current]} edited ${m[MEM.edited]}`);
      ds.push(...diffs(api.data, m.slice(MEM.edit, MEM.edit + 16)).map((x) => `${u} edit:${x}`));
    }
    ok('program: Store as user program 100 and 199 (01 n): stored, read back (the dump and the EEPROM), made current and unedited, in the edit buffer', ds);
    const ss = [];
    for (const i of [0, 1, 98, 99]) {
      const x = edit(eff, V.factoryProgram((i * 7) % 100), ctx, i + 1, (p) => p.key === 'config');
      V.fitProgram(x);
      send(sl.store(0, i, ctx, x));
      ss.push(...diffs(x, await sl.fetch(api, 0, i)).map((s) => `${i}:${s}`), ...diffs(x, ee(16 * i, 16)).map((s) => `${i} EEPROM:${s}`));
    }
    ok('program: slot Store into user 100, 101, 198, 199 (01 n), read back (slot fetch from the dump) and in the EEPROM', ss);
    const names = [];
    await sl.scanBank(api, 0, (i, nm) => { names[i] = nm; });
    const m = await readMem();
    ok(`program: Read names of the user bank (${names.filter(Boolean).length} names) made from the programs in the EEPROM`, diffs(Array.from({ length: 100 }, (_, i) => eff.name(ee(16 * i, 16))), names));
    void m;
  }
  {
    // Play: a program change recalls the mapped program (the reset maps 000-127 to themselves); the recall limits each
    // byte to table 31D0 (29EB) as the editor's fitProgram does
    const res = [], dd = [];
    const m = await readMem();
    for (const [bank, i] of [[1, 0], [1, 57], [1, 99], [0, 0], [0, 27], [0, 50]]) {
      const out = sl.recall(bank, i, ctx);
      if (!out.length) { res.push(`${bank ? '' : 'user '}${bank ? i : 100 + i}: no program change (above 127)`); continue; }
      send(out);
      const want = bank ? V.factoryProgram(i) : V.userProgram(m, i);
      V.fitProgram(want);
      const got = fetchEdit();
      const cur = (await readMem())[MEM.current];
      res.push(`${bank ? i : 100 + i}: current ${cur}`);
      dd.push(...diffs(want, got).map((x) => `${bank ? i : 100 + i}:${x}`));
      if (cur !== (bank ? i : 100 + i)) dd.push(`${i}: current ${cur}`);
    }
    ok(`program: Play (program change through the map): ${res.join(', ')}; the edit buffer equals the slot`, dd);
  }
  {
    // the Memory object: every setting at both ends of its list (and every map entry), sent whole (00), the unit
    // restarts, read back
    const m0 = await readMem();
    const res = [];
    let restarts = 0;
    b.hooks.set(0x0000, () => { restarts++; return false; });
    for (const end of [0, 1]) {
      const d = Uint8Array.from(m0);
      for (const p of mem.params) {
        if (p.readOnly) continue;
        if (p.key === 'echo' && end === 0) continue; // echo off would hide nothing: kept on for the read-backs
        writeParam(d, p, ends(p)[end]);
      }
      api.data = d;
      await mem.actions.find((a) => a.label === 'Send all data').run(api);
      exchange(b, [], { quiet: 2e6, max: 60e6 });
      const got = await readMem();
      // the restart recalls the current program into the edit buffer (and clears the edited flag)
      res.push(...diffs(d, got, new Set([...Array(16).keys()].map((k) => MEM.edit + k).concat([MEM.edited]))).map((x) => `${end ? 'max' : 'min'}:${x}`));
    }
    ok(`memory: every MIDI setting and all 128 map entries at both ends of their lists, sent whole (Send all data, 00), the unit restarted (${restarts} times), read back`, res);
    api.data = m0;
    await mem.actions.find((a) => a.label === 'Send all data').run(api);
    exchange(b, [], { quiet: 2e6, max: 60e6 });
    b.hooks.delete(0x0000);
  }
  {
    // complete dump: 02 -> one 00 message; the unit changed, the dump sent back (it restarts), dumped again
    const steps = fullDumpSteps(def);
    const dump = () => (MV.panelRead ? [request(V.msg.request(), (x) => V.isMidiverb3(x) && x[5] === 0)]
      : steps.flatMap((s) => send(s.bytes(ctx), { quiet: (s.quiet ?? 2000) * 1000, max: 60e6 }).filter((x) => V.isMidiverb3(x) && x[5] === 0)));
    const first = dump();
    const items = def.libraryItems(first, ctx);
    const unparsed = items.filter((it) => it.object && !(it.object === 'effect' ? eff : mem).fromSyx(it.msgs));
    ok(`complete dump${MV.panelRead ? ' (from the MIDI SEND page)' : ''}: ${first.length} message, ${items.length} library items (100 user programs, the edit buffer, the memory), each parsed by its object`, [...unparsed.map((it) => it.label), ...(first.length === 1 ? [] : ['not 1 message'])]);
    send(sl.store(0, 30, ctx, V.factoryProgram(77)));
    send(V.msg.param(0, 5));
    const ov = overflows;
    for (const m of first) exchange(b, Array.from(m), { quiet: def.minGap * 1000, paced: true });
    exchange(b, [], { quiet: 2e6, max: 60e6 });
    const second = dump();
    const d = [];
    if (overflows !== ov) d.push('receive overflow');
    if (second.length !== first.length) d.push(`${first.length} -> ${second.length} messages`);
    first.forEach((x, i) => { const y = second[i]; if (!y || diffs(x, y).length) d.push(`message ${i}: ${y ? diffs(x, y).slice(0, 4).join(' ') : 'missing'}`); });
    ok('complete dump sent back after changes (user 130, a live edit): the unit stores it and restarts, a second dump equals the first byte for byte', d);
  }
  {
    // pacing: program messages minGap (400 ms) apart without waiting for the unit, EEPROM writes of 10 ms (the
    // slowest 2816 type): nothing lost
    b.ee.busy = 10000;
    const progs = Array.from({ length: 6 }, (_, i) => { const x = V.factoryProgram(20 + i); V.fitProgram(x); return x; });
    const lost = b.ee.lost, ov = overflows;
    progs.forEach((x, i) => exchange(b, sl.store(0, 60 + i, ctx, x), { quiet: def.minGap * 1000, paced: true }));
    for (const p of [0, 1, 2, 3, 5, 6]) exchange(b, V.msg.param(p, 4), { quiet: def.minGap * 1000, paced: true });
    exchange(b, [], { quiet: 1e6 });
    const m = await readMem();
    const d = progs.flatMap((x, i) => diffs(x, V.userProgram(m, 60 + i)).map((s) => `${160 + i}:${s}`));
    if (b.ee.lost !== lost) d.push(`${b.ee.lost - lost} EEPROM writes lost`);
    if (overflows !== ov) d.push('receive overflow');
    ok(`pacing: 6 program stores and 6 live edits, each ${def.minGap} ms after the one before (not waiting for the unit), EEPROM writes of 10 ms: all stored, none lost`, d);
    b.ee.busy = 5000;
  }
  ok(`MIDI receive ring (RAM 4200, 256 bytes): no overflow in the plan (${overflows})`, overflows ? ['overflow'] : []);
};

const PLANS = { midiverb3: midiverb3Plan(), midiverb3v100: midiverb3Plan({ panelRead: true }), wedge: familyPlan(WEDGE, DEFS.wedge), midiverb4: familyPlan(MIDIVERB4, DEFS.midiverb4), midiverb4v103: familyPlan(MIDIVERB4_103, DEFS.midiverb4), microverb4: microverb4Plan({ ERROR: 0xb968, ring: '52h-69h', cur: 0x26, identity: 'f0 7e 00 06 02 00 00 0e 00 00 12 00 01 00 02 00 f7' }),
  microverb4c4: microverb4Plan({ ERROR: 0xb9fd, ring: '52h-67h', cur: 0x25, identity: 'f0 7e 00 06 02 00 00 0e 00 00 12 00 01 00 01 00 f7' }),
  quadraverb: quadraverbPlan({ def: DEFS.quadraverb, model: 2 }), quadraverbv103: quadraverbPlan({ def: DEFS.quadraverb, model: 2, older: 'v1.07', prevDelayType: true }),
  quadraverbPlus: quadraverbPlan({ def: DEFS.quadraverbPlus, model: 2 }), quadraverbPlusv202: quadraverbPlan({ def: DEFS.quadraverbPlus, model: 2 }),
  quadraverbPlusv201: quadraverbPlan({ def: DEFS.quadraverbPlus, model: 2 }),
  quadraverbGT: quadraverbPlan({ def: DEFS.quadraverbGT, model: 7, gt: true, extra: gtExtra }), quadraverbGTv100: quadraverbPlan({ def: DEFS.quadraverbGT, model: 7, gt: true, extra: gtExtra, older: 'v1.03' }),
  quadraverb2: quadraverb2Plan, intellifex: intellifexPlan, efx10: efx10Plan };

export async function check(key, { quick = false, log = () => {} } = {}) {
  const def = (await import(DEFS[key])).default;
  const report = [];
  const ok = (label, d = []) => { const line = `${d.length ? 'FAIL' : 'OK  '} ${UNITS[key].name}: ${label}${d.length ? ` (${d.length}: ${d.slice(0, 8).join(', ')})` : ''}`; report.push(line); log(line); };
  const b = unit(key);
  try { await PLANS[key](b, def, ok, { quick }); } catch (e) { ok('stopped', [e.stack || e.message]); }
  const unknown = [...b.unknown.keys()];
  if (unknown.length) log(`(bus accesses outside the board model: ${unknown.slice(0, 12).join(' ')})`);
  return report;
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop())) {
  const args = process.argv.slice(2);
  const quick = args.includes('--quick');
  const keys = args.filter((a) => !a.startsWith('--'));
  for (const k of keys.length ? keys : Object.keys(DEFS)) {
    if (!present(k)) { console.log(`skip ${k}: firmware not present`); continue; }
    const t0 = Date.now();
    const r = await check(k, { quick, log: (l) => console.log(l) });
    console.log(`${k}: ${r.length} checks, ${r.filter((l) => l.startsWith('FAIL')).length} failed, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  }
}
