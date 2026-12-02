// The ART Multiverb Alpha 2 / Alpha 2 SE editors against each unit's own firmware run in the Z80 emulator (emu.mjs):
// the check that stands in for a hardware check (no unit is connected). Every message the editor makes goes into the
// unit's ACIA and through its own receiver and tasks; every answer is the one its own transmitter makes; read-backs are
// compared byte for byte with the unit's RAM (edit buffer, settings, program table) and with its own answers.
//
//   node tools/art/emu/check_alpha.mjs [--quick] [--mhz=6] [alpha2 alpha2se alphase]
//
// Through the editor's own functions (object request / match / decode and fetch, param send, sendAll, actions, slots
// fetch / store / recall / scanBank, toSyx, fullDump with libraryItems / fromSyx); messages paced as the app's client
// paces them (live edits def.minGap after the last one started, a dump sent back minGap after each message's end).
// --quick: every third configuration for the live edits and fewer slots (tests/art-multiverb-alpha2-emu.test.js).
import { unit, exchange, present, UNITS, busy } from './emu.mjs';
import { readParam, writeParam } from '../../../js/core/model/memmap.js';
import { fullDumpSteps } from '../../../js/devices/generic/fulldump.js';

export const hex = (a) => Array.from(a, (x) => x.toString(16).padStart(2, '0')).join(' ');
const list = (out) => (!out ? [] : (Array.isArray(out) && typeof out[0] === 'number') || out instanceof Uint8Array ? [Array.from(out)] : out.map((x) => Array.from(x)));
const diffs = (a, b, skip = new Set()) => {
  const d = [];
  for (let i = 0; i < Math.max(a.length, b.length); i++) if (!skip.has(i) && a[i] !== b[i]) d.push(`${i}:${a[i]}->${b[i]}`);
  return d;
};
const view = (p, d, ctx) => (p.dynamic ? { ...p, ...p.dynamic(d, ctx) } : p);
const ends = (p) => {
  if (p.options?.length) { const v = p.options.map(([x]) => x); return [Math.min(...v), Math.max(...v)]; }
  return [p.min ?? 0, p.max ?? 127];
};

export async function alphaPlan(b, key, ok, { quick = false } = {}) {
  const U = UNITS[key], SE = !!U.se, L = b.model;
  const A = await import(`../../../js/devices/defs/${U.def}.js`);
  const def = A.default;
  const eff = def.objects.find((o) => o.key === 'effect'), sys = def.objects.find((o) => o.key === 'system');
  const sl = eff.slots;
  const ctx = { channel: 0 };
  const T = b.mhz; // T-states a microsecond
  const r = (a) => b.ram[a - 0xc000];
  const editRam = () => b.ram.slice(L.edit - 0xc000, L.edit - 0xc000 + 98);
  const N_MAP = A.N_MAP ?? 128;

  // ---------------------------------------------------------------- the editor's MIDI side
  const wire = (m) => m.length * 320; // microseconds on the wire
  /** Messages as the client sends them: live (minGap after the last one started, not waiting for the unit) or as
   *  the librarian sends a dump back (minGap after each message's end). */
  const send = (out, { lib = false } = {}) => {
    const got = [];
    for (const m of list(out)) {
      const gap = (def.minGap + (def.gapAfter?.(m) || 0)) * 1000;
      got.push(...exchange(b, m, { quiet: Math.max(1, lib ? gap : gap - wire(m)), paced: true }));
    }
    return got;
  };
  /** Run until the unit has read and acted on everything: rings empty, then 0.5 s (it settles a new edit buffer from
   *  its main loop: the chain within 30 ms, the A.E.S. byte 0.2-0.3 s later). */
  const settle = () => { exchange(b, [], { quiet: 500000, max: 30e6 }); };
  const request = (bytes, match, { quiet = 400000, max = 30e6 } = {}) => {
    let hit = null;
    const all = exchange(b, Array.from(bytes), { quiet, max, each: (raw) => { if (!hit && match(raw)) hit = raw; }, done: () => !!hit });
    if (!hit) throw new Error(`no reply to ${hex(bytes).slice(0, 40)} (got ${all.length} messages)`);
    exchange(b, [], { quiet: def.minGap * 1000, paced: true }); // the client's next message comes minGap after the reply
    return hit;
  };
  const forms = [];
  const api = {
    ctx, data: null,
    send: (out) => send(out),
    request: async (bytes, match, decode) => decode(request(bytes, match), ctx),
    setData: (d) => { api.data = Uint8Array.from(d); },
    form: async () => forms.shift() ?? null,
    confirm: async () => true, toast: () => {}, refresh: () => {},
  };
  const errors0 = () => ({ lost: b.rxLost, err: b.midiErrors });
  const errorsSince = (e) => [...(b.rxLost !== e.lost ? [`${b.rxLost - e.lost} bytes lost (overrun)`] : []), ...(b.midiErrors !== e.err ? [`MIDI INPUT ERROR ${b.midiErrors - e.err} times`] : [])];
  const startErr = errors0();

  // ---------------------------------------------------------------- edit buffers
  /** The bytes a recall sets (the unit leaves the rest as the edit buffer had them). */
  const meaningful = (d) => {
    const keep = new Set([0, 1, 2, 3, 4, 5, 6]);
    for (const { t, offset } of A.paramList(A.cfgOf(d))) if (offset >= 7 && A.inUse(d, t)) keep.add(offset);
    for (let i = 33; i < 50; i++) keep.add(i);
    for (let k = 0; k < 8; k++) if ((d[49] >> k) & 1) for (let j = 0; j < 6; j++) keep.add(50 + 6 * k + j);
    return keep;
  };
  const cmpMeaning = (got, want) => { const m = meaningful(want); return diffs(got, want, new Set([...Array(98).keys()].filter((i) => !m.has(i)))); };
  const presetParams = A._test.presetParams;
  const editable = (p, d) => { const v = view(p, d, ctx); return !(v.readOnly || v.hidden || p.kind === 'char' || p.hidden) && v; };
  /** Configuration cfg with everything in use (EQ, A.E.S., every effect, eight assignments), values moved by seed. */
  function full(cfg, seed = 1, title = `CFG ${cfg} SEED ${seed}`) {
    const d = A.initEdit(cfg);
    for (const k of ['useEq', 'useAes', 'use0', 'use1', 'use2', 'use3', 'use4']) { const p = presetParams.find((x) => x.key === k); const v = view(p, d, ctx); if (!v.hidden) writeParam(d, p, 1); }
    for (let k = 0; k < 8; k++) writeParam(d, presetParams.find((x) => x.key === `pm${k}`), 1);
    for (const p of presetParams) {
      if (p.key === 'config' || /^use|^pm\d$/.test(p.key)) continue;
      const v = editable(p, d);
      if (!v) continue;
      const opts = v.options;
      const cur = readParam(d, v);
      if (opts?.length > 1) writeParam(d, v, opts[(opts.findIndex(([x]) => x === cur) + seed * (1 + (p.key.length % 3))) % opts.length][0]);
      else if (v.max !== undefined) { const lo = v.min ?? 0; writeParam(d, v, lo + ((cur - lo + seed * 7) % (v.max - lo + 1))); }
    }
    // assignment k controls parameter k + 2 of those in use
    const used = A.paramList(cfg).filter((p) => A.inUse(d, p.t));
    for (let k = 0; k < 8; k++) writeParam(d, presetParams.find((x) => x.key === `pm${k}p`), used[(k + 2 + seed) % used.length].n);
    A.setName(d, title);
    return A.prepare(d);
  }
  const skipped = U.skipConfigs || [];
  const configs = [...Array(A.CONFIGS.length).keys()].filter((c) => !A.BROKEN?.includes(c) && !skipped.includes(c));
  const someConfigs = quick ? configs.filter((c) => c % 3 === 0) : configs;

  // ======================================================================== factory reset, settings, requests
  {
    const d = [];
    const want = A.initSystem();
    for (const k of A.SETTINGS) if (k !== A.S.same && r(A.ADDR[k]) !== want[k]) d.push(`setting ${k.toString(16)} RAM ${r(A.ADDR[k])} editor ${want[k]}`);
    for (let c = 0; c < N_MAP; c++) if (r(L.map + c) !== c) d.push(`map ${c}: ${r(L.map + c)}`);
    // v1.04 resets BANK to B (documented; the editor's tables and factory values are v1.03's)
    const known = key === 'alphase' ? d.filter((x) => /^setting 9 RAM 1 editor 0/.test(x)) : [];
    ok(`factory reset on the emulated panel (PRESET + 0/ENTER + 4/MIDI held): every setting in RAM equals the editor's initSystem()${known.length ? ' except BANK = B, as documented for v1.04' : ''}, program c -> preset c + 1`, d.filter((x) => !known.includes(x)));
  }
  {
    const d = [];
    const got = await sys.fetch(api);
    const want = A.initSystem();
    if (key === 'alphase') { want[A.S.bank] = 1; want[A.SYS.version] = 4; }
    d.push(...diffs(got, want, new Set([A.S.same])));
    for (const k of A.SETTINGS) if (k !== A.S.same && got[k] !== r(A.ADDR[k])) d.push(`setting ${k.toString(16)} read ${got[k]} RAM ${r(A.ADDR[k])}`);
    ok(`Settings read (sys.fetch: 43 for each of ${A.SETTINGS.length} settings, 40, 41, 4D, the program table ${SE ? '53' : '4C'}): the answers equal the unit's RAM and the factory values (version ${got[A.SYS.version + 1]}.${String(got[A.SYS.version]).padStart(2, '0')})`, d);
  }
  {
    const d = [];
    const hello = request(A.msg.hello(ctx), (x) => x[4] === 0x01);
    if (hex(hello) !== 'f0 1a 00 11 01 f7') d.push(`41: ${hex(hello)}`);
    for (const rq of def.requests) {
      const replies = [...send(rq.bytes(ctx)), ...exchange(b, [], { quiet: 400000 })].filter((m) => m[0] === 0xf0);
      const want = rq.label === 'Settings' ? A.SETTINGS.length + 2 : 1;
      if (replies.length !== want) d.push(`${rq.label}: ${replies.length} replies`);
    }
    const raw = request(eff.request(ctx), (x) => eff.match(x));
    if (diffs(eff.decode(raw, ctx), editRam()).length) d.push('45 answer != RAM edit buffer');
    if (!eff.receive(raw, null)) d.push('receive() ignores 05');
    ok(`requests: 41 answered 01, each of def.requests (${def.requests.map((x) => x.label).join(', ')}) answered with the expected messages, 45 decoded equals the RAM edit buffer (${L.edit.toString(16)})`, d);
  }

  // ======================================================================== ROM / factory presets, the unit's own recall
  {
    const d = [];
    let n = 0;
    if (!SE) {
      for (let k = 0; k < A.N_FACTORY; k += quick ? 4 : 1) {
        send(A.msg.recallFactory(k, ctx)); settle();
        d.push(...cmpMeaning(editRam(), A.factoryEdit(k)).map((x) => `F${k + 1}:${x}`)); n++;
      }
    } else {
      for (let bank = 0; bank < 4; bank++) {
        send(A.msg.setting(A.S.bank, bank, ctx)); settle();
        for (let k = 0; k < A.BANKS[bank].presets.length; k += quick ? 4 : 1) {
          if (skipped.includes(A.bankEdit(bank, k)[2])) continue;
          send(A.msg.recallFactory(k, ctx)); settle();
          d.push(...cmpMeaning(editRam(), A.bankEdit(bank, k)).map((x) => `${'ABCD'[bank]}${k + 1}:${x}`)); n++;
        }
      }
      send(A.msg.setting(A.S.bank, key === 'alphase' ? 1 : 0, ctx)); settle();
    }
    ok(`${SE ? 'ROM banks A-D' : 'factory presets'}: ${n} recalled into the edit buffer by the unit's own 09 n 4x (HIT RECALL FOR A.R.T. PRESET${SE ? ', BANK set with 03 09' : ''}) equal the editor's ${SE ? 'bankEdit()' : 'factoryEdit()'} (every byte the recall sets)`, d.slice(0, 20));
  }
  {
    // the slot list as the editor reads it, against the unit's own recall of each slot
    const d = [];
    const names = [];
    await sl.scanBank(api, 0, (i, name) => { names[i] = name; });
    const bank = SE ? r(0xc0da) : 0;
    for (let k = 0; k < 200; k++) {
      const want = SE ? (k < A.BANKS[bank].titles.length ? A.BANKS[bank].titles[k].trim() : '') : (k < A.N_FACTORY ? A.FACTORY_TITLES[k].trim() : '');
      if ((names[k] ?? '?') !== want) d.push(`${k + 1}: "${names[k]}" want "${want}"`);
    }
    const step = quick ? 9 : 1;
    let n = 0;
    const whole = [];
    for (let k = 0; k < 200; k += step) {
      const got = await sl.fetch(api, 0, k);
      send(sl.recall(0, k, ctx)); settle();
      if (r(0xc0b1) !== k) d.push(`${k + 1}: preset shown ${r(0xc0b1)}`);
      d.push(...cmpMeaning(editRam(), got).map((x) => `${k + 1}:${x}`)); n++;
      whole.push(...diffs(editRam(), A.prepare(got)).map((x) => `${k + 1}:${x}`));
    }
    if (whole.length) ok('(note) recall: bytes outside those the preset sets that differ from prepare(fetch)', whole);
    ok(`slots: Read names (${SE ? '52 and the BANK' : '4B'}) gives the ${SE ? 'selected bank\'s' : 'factory'} titles for 1-${SE ? A.BANKS[bank].presets.length : A.N_FACTORY} and blank above; ${n} slots fetched by the editor (${SE ? '52' : '46'}) equal the unit's own recall of them (Play, 09: preset shown and edit buffer)`, d.slice(0, 20));
  }

  // ======================================================================== the edit buffer sent whole
  const rewrites = new Map();
  {
    const d = [];
    for (const cfg of configs) {
      const x = full(cfg, 1 + (cfg % 5));
      send(eff.sendAll.build(x, ctx)); settle();
      const got = editRam();
      for (const s of diffs(x, got)) rewrites.set(s.split(':')[0], (rewrites.get(s.split(':')[0]) || 0) + 1);
      d.push(...diffs(got, x).map((s) => `cfg ${cfg} ${s}`));
      if (cfg % 9 === 0) {
        const back = eff.decode(request(eff.request(ctx), (m) => eff.match(m)), ctx);
        d.push(...diffs(back, got).map((s) => `cfg ${cfg} 45 ${s}`));
      }
    }
    ok(`edit buffer sent whole (Send to edit buffer, 05) for all ${configs.length} configurations with EQ, A.E.S., every effect and eight assignments in use: the unit's edit buffer equals what was sent${rewrites.size ? '' : ', byte for byte'} (read back with 45 too)`, d.slice(0, 20));
  }

  // ======================================================================== live edits at both ends
  {
    const d = [];
    let n = 0;
    for (const cfg of someConfigs) {
      let cur = full(cfg, 2);
      send(eff.sendAll.build(cur, ctx)); settle();
      for (const p of presetParams) {
        if (p.key === 'config') continue;
        const v0 = editable(p, cur);
        if (!v0) continue;
        for (const v of ends(v0)) {
          const x = Uint8Array.from(cur);
          const pv = editable(p, x);
          if (!pv) continue;
          if (!writeParam(x, pv, v)) continue;
          const out = p.send(readParam(x, pv), ctx, x);
          send(out); settle();
          const want = A.prepare(x);
          const got = editRam();
          const dd = diffs(got, want);
          if (dd.length) d.push(`cfg ${cfg} ${p.key}=${v}: ${dd.slice(0, 3).join(' ')}`);
          n++;
          cur = want;
        }
      }
    }
    ok(`live edits: ${n} parameter changes (every editable parameter of ${someConfigs.length} configurations at both ends of its range, as the editor sends them: the whole edit buffer 05) taken by the unit: its edit buffer equals the editor's`, d.slice(0, 20));
  }
  {
    // the configuration choice: each step keeps the effects' values (setConfig), the unit takes it
    const d = [];
    let cur = full(0, 3);
    send(eff.sendAll.build(cur, ctx)); settle();
    const p = presetParams.find((x) => x.key === 'config');
    const order = [...configs.slice(1), 0, ...configs.slice().reverse()];
    for (const c of quick ? order.filter((x) => x % 4 === 0) : order) {
      const x = Uint8Array.from(cur);
      writeParam(x, p, c);
      send(p.send(c, ctx, x)); settle();
      const want = A.prepare(x);
      d.push(...diffs(editRam(), want).map((s) => `-> ${c} ${s}`));
      cur = want;
    }
    ok('configuration changes through the Configuration parameter (up through all and back down): the unit takes each edit buffer as the editor builds it', d.slice(0, 20));
  }

  // ======================================================================== stores, recalls, program changes
  {
    const d = [];
    const slots = quick ? [0, 115, 199] : [0, 1, A.N_FACTORY - 1, A.N_FACTORY, 198, 199];
    const stored = new Map();
    for (const [i, n] of slots.entries()) {
      const x = full(configs[(7 * i + 3) % configs.length], 3 + i, `SLOT ${n + 1} STORE`);
      send(sl.store(0, n, ctx, x)); settle();
      stored.set(n, x);
    }
    for (const [n, x] of stored) {
      const back = await sl.fetch(api, 0, n);
      d.push(...cmpMeaning(back, x).map((s) => `fetch ${n + 1}:${s}`));
      send(sl.recall(0, n, ctx)); settle();
      d.push(...cmpMeaning(editRam(), x).map((s) => `recall ${n + 1}:${s}`));
      if (r(0xc0b1) !== n) d.push(`recall ${n + 1}: shown ${r(0xc0b1)}`);
    }
    if (r(0xc0c0) !== 1 && !(r(0xc0c0) & 1)) d.push(`store status ${r(0xc0c0)}`);
    ok(`slot stores (${SE ? '05 + 0A: the unit STOREs' : '06 packed'}) into presets ${slots.map((n) => n + 1).join(', ')}: fetched back by the editor (${SE ? '52' : '46'}) and recalled by the unit (09), equal to what was stored`, d.slice(0, 20));
  }
  {
    // the Store as preset action, an empty preset, and (SE) a ROM preset stored as a reference
    const d = [];
    const x = full(configs[11], 4, 'STORE ACTION');
    api.data = x;
    forms.push({ n: '150' });
    await eff.actions.find((a) => a.label === 'Store as preset').run(api);
    settle();
    d.push(...cmpMeaning(await sl.fetch(api, 0, 149), x).map((s) => `150:${s}`));
    send(sl.store(0, 160, ctx, A.emptyEdit())); settle();
    if (SE) {
      const all = A.presetsFrom(request(A.msg.getAll(ctx), (m) => m[4] === 0x12));
      if (all[160].rom?.h !== 0 || all[160].rom?.l !== 0xff) d.push(`161 empty: ${JSON.stringify(all[160])}`);
      const romX = A.bankEdit(2, 9);
      send(sl.store(0, 170, ctx, romX)); settle();
      const all2 = A.presetsFrom(request(A.msg.getAll(ctx), (m) => m[4] === 0x12));
      const want = A._test.storeEntrySE(romX);
      const ref = (e) => JSON.stringify(e.rom ? { rom: { h: e.rom.h, l: e.rom.l } } : { packed: Array.from(e.packed) });
      if (ref(all2[170]) !== ref(want)) d.push(`171 ROM: ${JSON.stringify(all2[170])} editor ${JSON.stringify(want)}`);
      if (ref(all2[149]) !== ref(A._test.storeEntrySE(x))) d.push('150 entry differs from storeEntrySE');
    } else {
      const e = A.presetFrom(request(A.msg.getPreset(160, ctx), (m) => m[4] === 0x06));
      if (!e.rom) d.push('161 not empty');
      const p = A.presetFrom(request(A.msg.getPreset(149, ctx), (m) => m[4] === 0x06));
      if (hex(p.packed || []) !== hex(A.pack(A.prepare(x)))) d.push('150 packed bytes differ from pack()');
      // a factory preset written back as "in ROM" (06 n n 02 n n)
      send(sl.store(0, 3, ctx, full(5, 1))); settle();
      send(A.msg.presetRom(3, ctx)); settle();
      if (!A.presetFrom(request(A.msg.getPreset(3, ctx), (m) => m[4] === 0x06)).rom) d.push('4 not back in ROM');
    }
    ok(`Store as preset (05 + 0A into 150), an empty preset into 161${SE ? ' (left empty: OPEN FFh) and a ROM preset into 171 (a reference to it), each as the editor\'s storeEntrySE() predicts' : ' (emptied through STORE), the packed bytes equal pack(), factory preset 4 restored with 06 n n 02 n n'}`, d);
  }
  {
    // program changes through the program table, the channel, OMNI and MIDI ENABLE PROG
    const d = [];
    const pc = (ch, p) => { send([[0xc0 | ch, p]]); settle(); return r(0xc0b1); };
    send(A.msg.setting(A.S.omni, 0, ctx)); settle();
    send(sys.params.find((p) => p.key === 'map5').send(198, ctx)); settle();
    if (pc(0, 5) !== 198) d.push('program 5 -> 199 not recalled');
    if (pc(0, 6) !== 6) d.push('program 6 -> 7');
    if (pc(3, 7) !== 6) d.push('OMNI OFF: channel 4 recalled');
    send(A.msg.setting(A.S.omni, 1, ctx)); settle();
    if (pc(3, 7) !== 7) d.push('OMNI ON: channel 4 ignored');
    send(A.msg.setting(A.S.prog, 0, ctx)); settle();
    if (pc(0, 9) !== 7) d.push('MIDI ENABLE PROG OFF: recalled');
    send(A.msg.setting(A.S.prog, 1, ctx)); settle();
    if (SE) {
      send(sys.params.find((p) => p.key === 'map150').send(42, ctx)); settle();
      send([[0xb0, 0x20, 0x01]]); settle();
      if (pc(0, 22) !== 42) d.push('CC 32 = 1, program 22 -> entry 150 not recalled');
      send([[0xb0, 0x20, 0x00]]); settle();
      if (pc(0, 22) !== 22) d.push('CC 32 = 0, program 22');
    }
    if (exchange(b, A.msg.hello({ channel: 3 }), { quiet: 300000 }).length) d.push('SysEx on another channel answered (OMNI on)');
    ok(`program changes: the table entry set by the editor (${SE ? '11' : '08'}) recalled, channel and OMNI ON / OFF, MIDI ENABLE PROG OFF ignores them${SE ? ', CC 32 = 1 reaches entries 128-199' : ''}; SysEx on another channel is not answered even with OMNI on`, d);
  }
  {
    // the expanded presets (4F -> 0F: the unit recalls each preset through its edit buffer) against the editor's fetch
    const d = [];
    const ex = A.presetsFrom(request(A.msg.getAllExpanded(ctx), (m) => m[4] === 0x0f, { quiet: 2e6, max: 120e6 }));
    const all = A.presetsFrom(request(A.msg.getAll(ctx), (m) => m[4] === (SE ? 0x12 : 0x0b)));
    let n = 0;
    for (let k = 0; k < 200; k++) {
      const e = ex[k];
      if (!e) { d.push(`${k + 1}: missing`); continue; }
      if (e.rom) { if (!all[k].rom) d.push(`${k + 1}: 02 for a RAM preset`); continue; }
      if (all[k].rom) d.push(`${k + 1}: expanded, but in ROM`);
      const want = await sl.fetch(api, 0, k);
      d.push(...cmpMeaning(e.data, want).map((x) => `${k + 1}:${x}`));
      n++;
      if (quick && n > 6) break;
    }
    ok(`all presets expanded (4F: the unit's own recall of each, 0F): ${n} ${SE ? 'user RAM presets (02 + the slot number for the others, as documented)' : 'stored presets'} equal the editor's fetch of the same slot`, d.slice(0, 20));
  }
  {
    // the preset page actions through the editor's own code
    const d = [];
    api.data = full(configs[4], 2, 'BEFORE RENAME');
    send(eff.sendAll.build(api.data, ctx)); settle();
    // the title box (nameField: the LCD's arrow at 7Eh), sent with the whole preset
    const before = api.data;
    api.data = eff.nameField.set(Uint8Array.from(before), 'Renamed → title!');
    send(eff.nameField.send(api.data, ctx, before));
    settle();
    if (eff.nameField.get(editRam()) !== 'Renamed → title!') d.push(`title "${A.titleOf(editRam())}"`);
    const bank = SE ? r(0xc0da) : 0;
    forms.push({ n: '9' });
    await eff.actions.find((a) => a.label === 'Recall factory preset').run(api);
    settle();
    d.push(...cmpMeaning(editRam(), api.data).map((x) => `factory 9:${x}`));
    d.push(...diffs(editRam(), A.prepare(SE ? A.bankEdit(bank, 8) : A.factoryEdit(8))).map((x) => `factory 9 whole:${x}`));
    ok(`actions: the title box (05 with the new title) and Recall factory preset 9 (${SE ? 'reads the BANK, ' : ''}09 n 40h; the editor's data then equals the unit's edit buffer)`, d);
  }
  if (SE) {
    // all presets in the Alpha 2's form (0B, as an Alpha 2 dump holds them): the SE converts each (6CEE)
    const d = [];
    const A2 = await import('../../../js/devices/defs/art-multiverb-alpha2.js');
    const hexb = (s) => Uint8Array.from(s.match(/../g).map((x) => parseInt(x, 16)));
    const list0 = Array.from({ length: 200 }, (_, n) => (n < 30 ? hexb(A2.FACTORY[n * 3]) : n < 40 ? A2.pack(A2.prepare(full(configs[n % configs.length], 2, `A2 FORM ${n}`))) : null));
    const e0 = errors0();
    send(A.msg.allA2(list0, ctx), { lib: true }); settle();
    d.push(...errorsSince(e0));
    const got = A.presetsFrom(request(A.msg.getAll(ctx), (m) => m[4] === 0x12));
    const want = A.presetsFrom(A.msg.allA2(list0, ctx));
    for (let n = 0; n < 200; n++) {
      if (want[n].rom) { if (got[n].rom?.h !== 0 || got[n].rom?.l !== n) d.push(`${n + 1}: ${JSON.stringify(got[n])}`); continue; }
      if (!got[n].packed) { d.push(`${n + 1}: not in RAM`); continue; }
      d.push(...cmpMeaning(A.unpack(got[n].packed), A.prepare(want[n].data)).map((x) => `${n + 1}:${x}`));
    }
    ok('Alpha 2 form (0B: 30 Alpha 2 factory presets and 10 of every effect, 160 in ROM) taken by the SE: its conversion (6CEE) of each equals the editor\'s (unpack as Alpha 2, stored in the SE form), "in ROM" entries OPEN with their own number', d.slice(0, 20));
  }
  {
    // memory full: large presets until a store does not fit; the store status (4D) says so
    const d = [];
    const big = (n) => full(configs[(n * 5) % configs.length], 1 + (n % 4), `MEMORY FULL ${n}`);
    let failedAt = -1;
    for (let n = 100; n < 200 && failedAt < 0; n++) {
      send(sl.store(0, n, ctx, big(n))); settle();
      const st = request(A.msg.getStatus(ctx), (m) => m[4] === 0x0d);
      if (!(st[5] & 1)) failedAt = n;
    }
    if (failedAt < 0) d.push('every store fitted');
    else {
      const s = await sys.fetch(api);
      if (s[A.SYS.status] & 1) d.push('sys.fetch: store status still 1');
      const e = SE ? A.presetsFrom(request(A.msg.getAll(ctx), (m) => m[4] === 0x12))[failedAt] : A.presetFrom(request(A.msg.getPreset(failedAt, ctx), (m) => m[4] === 0x06));
      if (!e.rom) d.push(`preset ${failedAt + 1} that did not fit is not empty`);
      // a smaller one still fits after clearing a slot
      send(sl.store(0, failedAt - 1, ctx, A.emptyEdit())); settle();
      send(sl.store(0, failedAt, ctx, big(failedAt))); settle();
      if (!(request(A.msg.getStatus(ctx), (m) => m[4] === 0x0d)[5] & 1)) d.push('no room after emptying a slot');
      d.push(...cmpMeaning(await sl.fetch(api, 0, failedAt), big(failedAt)).map((x) => `${failedAt + 1}:${x}`));
    }
    if (!SE) {
      // why the editor empties a slot through STORE: 06 n n 02 n n does not give the memory back (free bytes C625)
      const free = () => r(0xc625) | (r(0xc626) << 8);
      send(sl.store(0, 100, ctx, big(100))); settle();
      const f0 = free();
      send(A.msg.presetRom(100, ctx)); settle();
      if (free() !== f0) d.push(`06 n n 02 n n gave ${free() - f0} bytes back`);
      send(sl.store(0, 101, ctx, big(101))); settle();
      const f1 = free();
      send(sl.store(0, 101, ctx, A.emptyEdit())); settle();
      if (free() <= f1) d.push('STORE of an empty preset gave nothing back');
    }
    ok(`memory full: large presets stored from 101 on until preset ${failedAt + 1} did not fit: the store status (4D, the editor's "Last store fitted") turns No, the slot is left empty; emptying one slot with the editor's Store makes room again${SE ? '' : ' (06 n n 02 n n would not: the free count C625 stays)'}`, d);
    // the slots back to empty for the steps after
    for (let n = 100; n < 200; n++) if (n !== 149 && n !== 199) send(sl.store(0, n, ctx, A.emptyEdit()));
    settle();
  }


  // ======================================================================== settings and the program table at both ends
  {
    const d = [];
    let n = 0;
    for (const p of sys.params) {
      if (p.readOnly || p.section !== 'settings' || p.key === 'channel') continue;
      for (const v of ends(p)) {
        send(p.send(v, ctx)); settle();
        if (r(A.ADDR[p.offset]) !== v) d.push(`${p.key}=${v}: RAM ${r(A.ADDR[p.offset])}`);
        const got = request(A.msg.getSetting(p.offset, ctx), (m) => m[4] === 0x03 && m[5] === p.offset);
        if (got[6] !== v) d.push(`${p.key}=${v}: 43 answered ${got[6]}`);
        n++;
      }
    }
    // the channel: the unit then answers only on the new one
    const ch = sys.params.find((p) => p.key === 'channel');
    send(ch.send(16, ctx)); settle();
    if (r(0xc0b4) !== 16) d.push(`channel 16: RAM ${r(0xc0b4)}`);
    const on16 = exchange(b, A.msg.hello({ channel: 15 }), { quiet: 300000 });
    const on1 = exchange(b, A.msg.hello({ channel: 0 }), { quiet: 300000 });
    if (!on16.length || on16[0][2] !== 15) d.push('no answer on channel 16');
    if (on1.length) d.push('answered on channel 1');
    send(ch.send(1, { channel: 15 })); settle();
    if (r(0xc0b4) !== 1) d.push('channel back to 1');
    n += 2;
    // the program table: every entry at both ends, then the whole table (Send all settings) read back
    for (let c = 0; c < N_MAP; c += quick ? 7 : 1) {
      const p = sys.params.find((x) => x.key === `map${c}`);
      for (const v of [199, 0]) { send(p.send(v, ctx)); n++; }
      settle();
      if (r(L.map + c) !== 0) d.push(`map ${c}: ${r(L.map + c)}`);
    }
    const s = A.initSystem();
    for (let c = 0; c < N_MAP; c++) s[A.SYS.map + c] = (c * 7 + 3) % 200;
    s[A.S.lcdAngle] = 3;
    api.data = s;
    await sys.actions.find((a) => a.label === 'Send all settings').run(api);
    settle();
    for (let c = 0; c < N_MAP; c++) if (r(L.map + c) !== s[A.SYS.map + c]) d.push(`map ${c} after Send all: ${r(L.map + c)}`);
    const back = await sys.fetch(api);
    d.push(...diffs(back.slice(A.SYS.map, A.SYS.map + N_MAP), s.slice(A.SYS.map, A.SYS.map + N_MAP)).map((x) => `read map ${x}`));
    for (const k of A.SETTINGS) if (k !== A.S.same && back[k] !== s[k] && k !== A.S.channel) d.push(`setting ${k.toString(16)} ${back[k]} sent ${s[k]}`);
    ok(`settings: ${n} changes (every UTILITY / MIDI setting and FX ON/OFF controller at both ends, MIDI CHANNEL 16 and back, every program table entry at 200 and 1) in RAM and answered by 43; Send all settings (${A.SETTINGS.length - 1} x 03 + ${SE ? '13' : '0C'}) read back by sys.fetch equal`, d.slice(0, 20));
    api.data = A.initSystem();
    await sys.actions.find((a) => a.label === 'Send all settings').run(api);
    settle();
  }

  // ======================================================================== complete dump, sent back
  {
    const steps = fullDumpSteps(def);
    // each step's requests as the client sends them (minGap apart), its replies until the unit is quiet
    const dump = () => steps.flatMap((s) => [...send(s.bytes(ctx)), ...exchange(b, [], { quiet: 500000, max: 60e6 })].filter((m) => m[0] === 0xf0));
    const first = dump();
    const items = def.libraryItems(first, ctx);
    const unparsed = items.filter((it) => it.object && !def.objects.find((o) => o.key === it.object).fromSyx(it.msgs));
    const d = unparsed.map((it) => it.label);
    const expected = 1 + 1 + A.SETTINGS.length + 2 + 1;
    if (first.length !== expected) d.push(`${first.length} messages, expected ${expected}`);
    ok(`complete dump: ${first.length} messages, ${items.length} library items (200 presets, the edit buffer, settings and program table), each parsed by its object`, d);
    // change the unit, send the dump back as the librarian does, dump again
    send(sl.store(0, 20, ctx, full(30, 2, 'CHANGED'))); settle();
    send(A.msg.setting(A.S.bypassLevel, 5, ctx));
    send(eff.sendAll.build(full(12, 4), ctx)); settle();
    const e = errors0();
    send(first, { lib: true }); settle();
    const second = dump();
    const d2 = errorsSince(e);
    if (second.length !== first.length) d2.push(`${first.length} -> ${second.length} messages`);
    // setting 04 (read only: the edit buffer as recalled) is not data: the SE clears it for an edit buffer that came
    // over MIDI, the Alpha 2 works it out again; the unit ignores 03 04
    const status = (m) => (m[4] === 0x03 && m[5] === A.S.same ? new Set([6]) : new Set());
    first.forEach((x, i) => { const y = second[i]; if (!y || diffs(x, y, status(x)).length) d2.push(`message ${i} (${hex(x.slice(4, 6))}): ${y ? diffs(x, y).slice(0, 4).join(' ') : 'missing'}`); });
    ok('complete dump sent back after changes (a stored preset, a setting, the edit buffer), paced as the librarian sends it: a second dump equals the first byte for byte (but the read-only status 04, which the unit ignores), no MIDI INPUT ERROR', d2.slice(0, 20));
  }

  // ======================================================================== pacing
  {
    const d = [];
    const e = errors0();
    let x = full(20, 1);
    send(eff.sendAll.build(x, ctx)); settle();
    const mix = presetParams.find((p) => p.key === 't25p0');
    for (let k = 0; k < 30; k++) {
      x = Uint8Array.from(x);
      writeParam(x, mix, k);
      send(mix.send(k, ctx, x)); // no settle: the next one 120 ms after this one started
    }
    settle();
    d.push(...errorsSince(e), ...diffs(editRam(), A.prepare(x)));
    ok(`pacing: 30 live edits (202 bytes each) ${def.minGap} ms apart from start to start, as the client sends knob moves: no byte lost, no MIDI INPUT ERROR, the last one in the edit buffer`, d);
  }
  if (skipped.length) {
    // what the misread configuration bytes would do (docs: the v1.04 dump)
    const x = full(16, 1);
    send(eff.sendAll.build(x, ctx)); settle();
    const got = editRam();
    const dd = diffs(got, x);
    ok(`(note) configuration 16 on this image: the edit buffer the editor builds (v1.03 tables) is changed by the unit in ${dd.length} bytes (${dd.slice(0, 6).join(' ')}): its configuration table 1810-1811 is not v1.03's, as the doc's v1.04 section reads the dump`);
  }
  ok(`MIDI receive: no overrun and no MIDI INPUT ERROR in the whole plan (${b.rxLost} bytes lost, ${b.midiErrors} errors)`, errorsSince(startErr));
  if (rewrites.size) ok(`(note) bytes the unit rewrote when it took whole edit buffers: ${[...rewrites].map(([k, v]) => `${k} x${v}`).join(', ')}`);
}

export async function check(key, { quick = false, log = () => {}, mhz = 6 } = {}) {
  const report = [];
  const ok = (label, d = []) => { const line = `${d.length ? 'FAIL' : 'OK  '} ${UNITS[key].name}: ${label}${d.length ? ` (${d.length}: ${d.slice(0, 8).join(', ')})` : ''}`; report.push(line); log(line); };
  const b = unit(key, { mhz });
  try { await alphaPlan(b, key, ok, { quick }); } catch (e) { ok('stopped', [e.stack || e.message]); }
  const unknown = [...b.unknown.keys()];
  if (unknown.length) log(`(bus accesses outside the board model: ${unknown.slice(0, 12).join(' ')})`);
  return report;
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop())) {
  const args = process.argv.slice(2);
  const quick = args.includes('--quick');
  const mhz = Number(args.find((a) => a.startsWith('--mhz='))?.slice(6) ?? 6); // the CPU clock (the timing margin)
  const keys = args.filter((a) => !a.startsWith('--'));
  for (const k of keys.length ? keys : Object.keys(UNITS)) {
    if (!present(k)) { console.log(`skip ${k}: firmware not present`); continue; }
    const t0 = Date.now();
    const rep = await check(k, { quick, mhz, log: (l) => console.log(l) });
    console.log(`${k}: ${rep.length} checks, ${rep.filter((l) => l.startsWith('FAIL')).length} failed, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  }
}
