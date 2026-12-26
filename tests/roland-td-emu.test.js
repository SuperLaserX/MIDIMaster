// Roland TD-20 and TD-12: the editors against the units' own programs, OS 1.10 and 1.11 (tools/roland/td/td20.mjs). Skipped without tools/ and the firmware.
// Addresses are those of the TD-20's program; u.fn and X give the TD-12's place of them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';
import { wrongHeaders } from './helpers/roland-header.js';

for (const id of ['td20', 'td12']) {
  const [{ def }, { default: M }, D, P] = await Promise.all(['', '-model', '-data', '-pattern'].map((x) => import(`../js/devices/defs/roland-${id}${x}.js`)));
  let lib = null, u = null, why = '';
  try { lib = await import('../tools/roland/td/td20.mjs'); u = lib.td20(id); } catch (err) { why = `no ${id} program here (${err.code ?? err.message})`; }
  const it = (name, f) => test(name, { skip: why || false, timeout: 240000 }, f);
  const { B, upTo, NAME, USER } = M, SOUNDS = M.SOUNDS.length, TYPES = D.MFX.length, PADS = M.PADS.length, X = u ? u.x : (a) => a, HAT = M.SOUNDS.indexOf('HIHAT HEAD');
  const same = (a, b, what) => { for (let i = 0; i < Math.max(a.length, b.length); i++) if (a[i] !== b[i]) assert.fail(`${what}: byte ${i.toString(16)} is ${a[i]}, not ${b[i]}`); };

  it(`${NAME} dump ALL: the editor reads what the unit sends, and would send the same messages`, () => {
    const s = lib.sysex(u), all = s.dump(0), got = B.collect(all);
    assert.equal(all.length, B.total); assert.equal(got.length, 65);
    same(got.flatMap((o) => B.messages(o.key, o.n, o.data)).flatMap((m) => [...m]), all.flatMap((m) => [...m]), 'messages');
    assert.equal(def.libraryItems(all).length, 165);
    // the parts of the setup and the patterns lie where the editor has them
    for (const [key, n] of [['kits', 50], ['percs', 8], ['trigs', 4], ['headers', 1], ['setup', 1]]) for (let i = 0; i < n; i++) same(got.find((o) => o.key === key && o.n === i).data, u.read(u.at(key) + i * B.objects[key].size, B.objects[key].size), `${key} ${i}`);
  });

  it(`${NAME} store: a kit, a set, a bank, the setup and the pattern list of the editor arrive in the unit's memory`, () => {
    for (const [key, n, make] of [['kits', 7, M.firstKit], ['percs', 3, M.firstPerc], ['trigs', 2, M.firstTrig], ['setup', 0, M.firstSetup]]) {
      const s = lib.sysex(u), d = make(), size = B.objects[key].size, was = u.read(u.at(key), 1);
      const states = B.messages(key, n, d).map((m) => s.receive(m));
      assert.ok(states.slice(0, -1).every((x) => x === 4), `${key}: ${states}`); assert.equal(states.at(-1), 5, key);
      assert.equal(s.silence(), 6, key);
      const kept = u.read(u.at(key) + n * size, size);
      if (key === 'setup') { d[9] = kept[9]; d[0x323] = kept[0x323]; }
      same(kept, d, key); assert.ok(was);
    }
    assert.equal(M.nameOf(u.read(u.at('kits') + 7 * B.objects.kits.size, 12)), 'New Kit');
  });

  it(`${NAME} header: whole messages with a wrong maker, Device ID, model ID or sum store nothing; it knows no request`, () => {
    const s = lib.sysex(u), size = B.objects.kits.size, at = u.at('kits') + 9 * size, was = u.read(at, size), msgs = B.messages('kits', 9, M.firstKit()), model = def.sysex.model, COMMAND = 3 + model.length;
    for (let k = 0; k < 6; k++) { let what; for (const m of msgs) { const [name, bad] = wrongHeaders(m, model)[k]; what = name; const state = s.receive(bad); assert.ok(state === 0 || state === 8, `${name}: ${state}`); } s.silence(); same(u.read(at, size), was, what); }
    for (const m of msgs) { const q = Uint8Array.from(m); q[COMMAND] = 0x11; s.receive(q); } s.silence(); same(u.read(at, size), was, 'requests'); assert.equal(s.out.length, 0);
    for (const m of msgs) s.receive(m); assert.equal(s.silence(), 6); same(u.read(at, size), M.firstKit(), 'the right ones');
  });

  it(`${NAME} instruments: what a choice sets, for all 561, from the same group and from another`, () => {
    const KIT = u.at('kits'), PAD0 = KIT + M.PAD, m = u.m, size = B.objects.kits.size;
    for (let n = 0; n < 561; n++) for (const was of [n ? n - 1 : 1, (n + 280) % 561]) {
      const d = M.firstKit();
      M.setInst(d, 0, was); for (let k = 0; k < 8; k++) d[M.PAD + 0x38 + k] = 0x15 + k;
      u.write(KIT, d); u.fn(0x27ff3c, 5, 0, 0);
      m.w16(PAD0 + 12, n); u.fn(0x22c6b4, 0, 0, 0, n);
      M.setInst(d, 0, n);
      same(d, u.read(KIT, size), `instrument ${n} after ${was}`);
    }
  });

  it(`${NAME} effect types and trigger types: what a choice sets`, () => {
    const TRIG = u.at('trigs');
    // a fresh unit: it keeps what each type had, so only the first choice of a type shows its own values (another one for the type it starts with)
    const one = lib.td20(id), two = lib.td20(id), at = one.at('kits'); one.set(198, 0, 0, 0, TYPES - 1); two.set(198, 0, 0, 0, 1);
    for (let t = 0; t < TYPES; t++) {
      const f = t === TYPES - 1 ? two : one;
      const d = M.firstKit(); M.setMfx(d, (t + 1) % TYPES);
      f.write(at, d); f.set(198, 0, 0, 0, t); M.setMfx(d, t);
      const got = f.read(at, d.length);
      assert.deepEqual([...d.subarray(0x31, 0x33)], [...got.subarray(0x31, 0x33)], `effect ${t}`);
      for (const [i, , off] of D.MFX[t]) if (D.MFX_SET[t][1 + off / 2] !== null) assert.equal(M.s16(d, 0x34 + off), M.s16(got, 0x34 + off), `effect ${t}: ${i}`);
    }
    for (let t = 0; t < 26; t++) for (const pad of upTo(PADS)) {
      const d = M.firstTrig(); M.setTrig(d, pad, (t + 5) % 26);
      u.write(TRIG, d); u.m.w32(X(0x810004), 0xbf8000); u.m.w8(0xbf8000, pad); u.set(514, 0, pad, 0, t); M.setTrig(d, pad, t);
      same(d, u.read(TRIG, d.length), `trigger type ${t} on pad ${pad}`);
    }
  });

  it(`${NAME} settings: each lies where the unit has it`, () => {
    const at = (key) => u.at(key), off = (p) => p.offset, K = at('kits'), T = at('trigs'), P = at('percs'), S = at('setup'), H = at('headers');
    for (let s = 0; s < SOUNDS; s++) for (const [i] of D.PAD) { const p = M.padParam(s, i); if (p) assert.equal(off(p), u.addr(i, 0, s >> 1, s & 1) - K, p.key); }
    for (const p of M.KIT_PARAMS) if (/^[km]/.test(p.key)) assert.equal(off(p), u.addr(p.id, 0) - K, p.key);
    for (const note of [0, 60, 127]) for (const [i] of D.PERC) { const p = M.percParam(note, i); assert.equal(off(p), 0x2c + 16 * note + (u.addr(i, 0, 0) - P - 0x2c), p.key); }
    for (const p of M.TRIG_PARAMS) assert.equal(off(p), u.addr(p.id, 0, /^t/.test(p.key) ? parseInt(p.key.slice(1), 10) : 0) - T, p.key);
    for (const p of M.SETUP_PARAMS) { const [, i, a] = /^s(\d+)(?:\.(\d+))?$/.exec(p.key) ?? []; if (i) assert.equal(off(p), (['411', '412', '1399'].includes(i) ? u.addr(+i, a >> 1, a & 1) : u.addr(+i, +(a ?? 0))) - S, p.key); else { const [, n, k] = /^e(\d)\.(\d+)$/.exec(p.key); assert.equal(off(p), u.addr(+k, +n) - S, p.key); } }
    for (const p of M.PATTERN_PARAMS) { const [, n, i] = /^h(\d)\.(\d+)$/.exec(p.key) ?? []; assert.equal(off(p), u.addr(p.id, USER, n === undefined ? 0 : +n, 0) - H, `${p.key} ${i}`); }
  });

  it(`${NAME} settings: every value shows as on the unit`, () => {
    u.fn(0x233eb2);
    const norm = (t) => String(t).replace(/\s+|Hz$/g, '').toLowerCase(), seen = new Set(), own = /^(OFF|END)$/;
    let texts = 0; const bad = [];
    for (const p of [...M.KIT_PARAMS, ...M.PERC_PARAMS, ...M.TRIG_PARAMS, ...M.SETUP_PARAMS, ...M.PATTERN_PARAMS]) {
      if (!p.id || seen.has(p.id) || !u.by.get(p.id).fText || [91, 95, 147, 152, 321, 362, 363, 370, 371, 372, 102, 173, 373, 98, 179, 180, 181, 182, 183].includes(p.id)) continue; // instruments, patterns, tones, notes: read in the next test
      seen.add(p.id);
      const step = Math.abs(u.by.get(p.id).step), scaled = !!p.set && step > 1, { min, max } = paramRange(p);
      for (const v of p.options ? p.options.map(([x]) => x) : upTo(Math.min(200, max - min + 1)).map((k) => min + k)) {
        const mine = p.options ? p.options.find(([x]) => x === v)[1] : formatParam(p, v), theirs = u.text(p.id, scaled ? v * step : v);
        if (own.test(mine) || !theirs || theirs === '---') continue;
        texts++;
        if (norm(mine) !== norm(theirs) && !(p.id === 177 && theirs === 'XSTICK')) bad.push(`${p.key} ${p.label} ${v}: "${mine}", the unit "${theirs}"`);
      }
    }
    assert.deepEqual(bad, []); assert.ok(texts > (id === 'td20' ? 1500 : 1300), `${texts} texts`);
  });

  it(`${NAME} texts of notes, patterns, backing tones and instruments`, () => {
    const norm = (t) => String(t).replace(/\s+/g, '').toLowerCase(), all = [...M.KIT_PARAMS, ...M.PERC_PARAMS, ...M.SETUP_PARAMS, ...M.PATTERN_PARAMS], bad = [], count = {};
    u.fn(0x233eb2);
    for (const id of [98, 179, 180, 181, 182, 183, 372, 102, 91]) {
      const p = all.find((x) => x.id === id);
      if (!p) continue;
      const { min, max } = paramRange(p), list = p.dynamic?.(M.firstKit(), { loadedKeys: new Set() })?.options ?? p.options;
      for (let v = min; v <= max; v++) { const user = (id === 372 && v >= USER) || (id === 102 && v > USER), mine = list ? list.find(([x]) => x === v)?.[1] : formatParam(p, v), theirs = user ? u.text(id, v).slice(0, 4) : u.text(id, v); count[id] = (count[id] ?? 0) + 1; if (norm(mine) !== norm(theirs) && norm(mine) !== norm(theirs).replace('-)', '-1)')) bad.push(`${id} ${v}: "${mine}", the unit "${theirs}"`); } // its field cuts "C#-1)" to "C#-)"
    }
    // backing tones: a pattern of the user memory chosen, the page on its first part
    const S = u.at('setup'), H = u.at('headers'), at = M.SETUP_PARAMS.find((x) => x.id === 372).offset, JOB = 0xbf8000;
    u.m.w16(S + at, USER); u.m.w32(X(0x810004), JOB); u.m.w8(JOB + 6, 0);
    const [prog, variation] = [362, 363].map((id) => M.PATTERN_PARAMS.find((x) => x.key === `h0.${id}`)), d = M.firstPattern();
    for (const [v, mine] of prog.options) {
      writeParam(d, prog, v); u.write(H, d);
      const theirs = u.text(362, v); count[362] = (count[362] ?? 0) + 1;
      if (mine.split(' ')[0] !== theirs) bad.push(`362 ${v}: "${mine}", the unit "${theirs}"`);
      for (const [x, t] of variation.dynamic(d).options) { writeParam(d, variation, x); u.write(H, d); const its = u.text(363, x); count[363] = (count[363] ?? 0) + 1; if (t !== `${x} ${its}`) bad.push(`363 ${v}/${x}: "${t}", the unit "${its}"`); }
    }
    assert.deepEqual(bad.slice(0, 12), []); assert.ok(Object.values(count).reduce((a, n) => a + n, 0) > 1500, JSON.stringify(count));
  });

  it(`${NAME} names and choices: instruments, patterns, notes, sizes`, () => {
    for (let v = 0; v <= paramRange(M.padParam(3, 95)).max; v++) { const d = M.firstKit(), p = M.padParam(3, 95); writeParam(d, p, v); assert.equal(u.text(95, d[p.offset]), String(v)); }
    for (const n of [0, 41, 150, 292, 559, 560]) assert.equal(D.INSTS[n], u.inst(n).name.replace(/\s+/g, ' ').trim());
    const KIT = u.at('kits'), p = M.padParam(HAT, 147), d = M.firstKit();
    for (const n of [292, 300, 309]) { M.setInst(d, HAT, n); assert.equal(readParam(d, p), u.inst(n).inches, 'the first size is the instrument\'s own'); for (const v of [8, 14, 22]) { writeParam(d, p, v); assert.equal(readParam(d, p), v); assert.equal(Math.abs(M.s16(d, M.padAt(HAT) + 0x38) % 5), 0); } }
    assert.ok(KIT);
  });

  it(`${NAME} program changes: the kit and the set the editor means`, () => {
    const S = u.at('setup'), ctx = { loadedKeys: new Set() }, setup = u.read(S, B.objects.setup.size);
    setup[0x319] = 1; setup[0x310] = setup[0x311] = 1; setup[0x316] = 10; setup[0x317] = 9;
    for (let i = 0; i < 50; i++) setup[M.AT.kits + i] = (i * 3 + 5) % 128;
    setup[M.AT.kits + 9] = setup[M.AT.kits + 4];
    u.write(S, setup); B.keep(ctx, 'setup', 0, setup);
    const chosen = [], old = u.cpu.onCall;
    u.cpu.onCall = (to) => { if (to === X(0x22220a) || to === X(0x21dfaa)) { chosen.push([to === X(0x22220a) ? 0 : 1, u.cpu.r[6]]); return true; } return old?.(to); };
    try {
      for (const [obj, n] of [[0, 50], [1, 8]]) for (let i = 0; i < n; i++) {
        const m = def.objects[obj].slots.recall(0, i, ctx);
        if (obj === 0 && i === 9) { assert.deepEqual(m, []); continue; } // the same number as kit 5, which is chosen first
        chosen.length = 0; u.fn(0x21f682, m[0] & 15, m[1]);
        assert.deepEqual(chosen, [[obj, i]], `${obj ? 'set' : 'kit'} ${i + 1}`);
      }
    } finally { u.cpu.onCall = old; }
  });

  // ---------------------------------------------------------------- the notes of the patterns
  /** The preset patterns in the unit's program: settings and events one after the other. */
  const presets = () => upTo(USER).map((n) => { const h = u.fn(0x26416a, n) >>> 0, head = u.read(h, M.HEADER_SIZE); return { head, file: u.read(u.m.r32(X(0x5defc0) + 4 * n) >>> 0, u.m.r32(h + 0x24)) }; });
  /** When each event but the rests is, and its bytes. */
  const timeline = (b) => { const l = []; let t = 0; for (let o = 0; o < b.length; o += 6) { if (b[o + 1] !== 0x80) l.push(`${t} ${b.subarray(o + 1, o + 6).join(' ')}`); t += b[o]; } return l; };
  const MEM = 0x650000, KEPT = 0x22200;

  it(`${NAME} pattern memory: empty as the unit makes it`, () => {
    const f = lib.td20(id);
    f.fn(0x23f3e0);
    const mine = P.emptyMemory(), its = f.read(MEM, P.SIZE);
    same(mine.subarray(0x20000, 0x21808), its.subarray(0x20000, 0x21808), 'blocks');
    assert.equal(P.freeBlocks(mine), P.BLOCKS);
  });

  it(`${NAME} preset patterns: read as notes and written again, event for event`, () => {
    let notes = 0;
    for (const [n, { head, file }] of presets().entries()) {
      const p = P.toModel(head, file), out = P.toFile(p);
      assert.equal(P.ticksOf(file), p.length, `length of ${n + 1}`); assert.equal(P.ticksOf(out), p.length);
      assert.deepEqual(timeline(out), timeline(file), `preset ${n + 1}`); same(P.toHead(head, p, file), head, `settings of preset ${n + 1}`);
      assert.ok(!p.events.some((e) => e.ctl === 'other')); notes += p.events.filter((e) => e.note !== undefined).length;
    }
    assert.ok(notes > 20000, `${notes} notes`);
  });

  it(`${NAME} sounds of the part DRUM: note numbers as the unit gives them`, () => {
    assert.deepEqual(P.DRUM_NOTES.slice(0, SOUNDS), upTo(SOUNDS).map((s) => M.firstKit()[M.padAt(s) + 0x18]));
    const f = lib.td20(id), K = f.at('kits');
    f.write(K, M.firstKit());
    assert.equal(new Set(P.DRUM_NOTES).size, SOUNDS + 5);
    for (const [i, note] of P.DRUM_NOTES.entries()) assert.equal(f.fn(0x21e060, i) & 255, note, P.DRUMS[i]);
  });

  it(`${NAME} pattern memory: the unit's own check of a dump leaves what the editor writes as it is`, () => {
    const all = presets(), mem = P.writeFiles(P.emptyMemory(), Object.fromEntries(upTo(40).map((i) => [i, all[i].file])));
    const again = P.writeFiles(mem, { 3: all[60].file, 7: new Uint8Array(0), 39: all[3].file });
    for (const [d, what] of [[mem, 'written'], [again, 'three patterns changed']]) {
      const f = lib.td20(id);
      f.write(MEM, d); f.fn(0x23f54c);
      same(f.read(MEM, KEPT), d.subarray(0, KEPT), what);
    }
    for (let i = 0; i < 40; i++) same(P.readFile(again, i + 1), i === 3 ? all[60].file : i === 7 ? [] : i === 39 ? all[3].file : all[i].file, `pattern ${i + 1}`);
    const used = upTo(40).reduce((a, i) => a + Math.ceil(P.readFile(again, i + 1).length / 252), 0);
    assert.equal(P.freeBlocks(again), P.BLOCKS - used);
  });

  let td8 = null;
  try { td8 = await import('../tools/roland/td/td8lib.mjs'); if (!td8.haveTd8()) td8 = null; } catch { td8 = null; }
  const OFFSET = P.BLOCKS - 400;
  /** The pattern files of a TD-20 memory in the memory of the TD-8's library: it has 400 blocks, ours are its highest ones. */
  function transplant(L, mem) {
    const c = L.c, B8 = c.r32(td8.AT.blocks), D8 = c.r32(td8.AT.data), r16 = (o) => mem[o] | (mem[o + 1] << 8), r32 = (o) => r16(o) + r16(o + 2) * 65536;
    const there = (p) => (p ? B8 + ((p - MEM - 0x20000) / 12 - OFFSET) * 12 : 0);
    for (let f = 1; f <= 100; f++) assert.ok(L.call('create', f, 6, 2) >= 0);
    for (let k = OFFSET; k < P.BLOCKS; k++) { const o = 0x20000 + 12 * k, a = B8 + 12 * (k - OFFSET); if (!r16(o + 8)) continue; c.w32(a, there(r32(o))); c.w32(a + 4, there(r32(o + 4))); c.w16(a + 8, r16(o + 8)); c.w16(a + 10, r16(o + 10)); L.put([...mem.subarray(k * 256, k * 256 + 256)], D8 + 256 * (k - OFFSET)); }
    for (let f = 1; f <= 100; f++) c.w32(td8.AT.files + 16 * f + 4, there(r32(0x21800 + 16 * f + 4)));
  }
  test(`${NAME} pattern memory: the sequence library of the V-Drums reads what the editor writes, and the editor what it writes`, { skip: why || (td8 ? false : 'no TD-8 program here'), timeout: 240000 }, () => {
    const all = presets(), mem = P.writeFiles(P.emptyMemory(), { 0: all[0].file, 5: all[5].file }), L = new td8.Td8Lib(), c = L.c;
    transplant(L, mem);
    for (const f of [1, 6]) {
      const h = L.call('open', f), out = []; assert.ok(h >= 0); L.call('ctl', h, 1);
      for (let i = 0; i < 4000; i++) { if (L.call('read', h, 0x1000000, 1) < 0) break; out.push(...L.take(6)); }
      same(out, all[f - 1].file, `file ${f}`); L.call('total', h, 0x1000000); assert.equal(c.r32(0x1000000), P.ticksOf(all[f - 1].file)); L.call('close', h);
    }
    // the other way: events written by the library, its memory put in the place of ours
    const W = new td8.Td8Lib(), w = W.c, file = all[2].file.slice(0, 600), WB = w.r32(td8.AT.blocks), WD = w.r32(td8.AT.data);
    W.call('create', 3, 6, 2); const h = W.call('open', 3);
    for (let o = 0; o < file.length; o += 6) W.call('write', h, W.put([...file.subarray(o, o + 6)]), 7);
    const back = P.emptyMemory(), le = (o, v, n) => { for (let i = 0; i < n; i++) back[o + i] = (v >>> (8 * i)) & 255; }, here = (p) => (p ? MEM + 0x20000 + ((p - WB) / 12 + OFFSET) * 12 : 0);
    for (let k = 0; k < 400; k++) { const a = WB + 12 * k, o = 0x20000 + 12 * (k + OFFSET); le(o, here(w.r32(a)), 4); le(o + 4, here(w.r32(a + 4)), 4); le(o + 8, w.r16(a + 8), 2); le(o + 10, w.r16(a + 10), 2); if (w.r16(a + 8)) back.set(W.take(256, WD + 256 * k), 256 * (k + OFFSET)); }
    le(0x21800 + 48 + 4, here(w.r32(td8.AT.files + 48 + 4)), 4);
    same(P.readFile(back, 3), file, 'written by the library');
    // and the block records are what the editor would make
    const mine = P.writeFiles(P.emptyMemory(), { 2: file });
    for (let k = P.BLOCKS - 3; k < P.BLOCKS; k++) same(back.subarray(0x20008 + 12 * k, 0x2000c + 12 * k), mine.subarray(0x20008 + 12 * k, 0x2000c + 12 * k), `record of block ${k}`);
  });

  test(`${NAME} after a dump: it goes through the patterns and finds nothing to cut or to correct`, { skip: why || (td8 ? false : 'no TD-8 program here'), timeout: 240000 }, () => {
    const all = presets(), heads = new Uint8Array(100 * M.HEADER_SIZE), files = {};
    for (let i = 0; i < 100; i++) heads.set(M.firstPattern(), i * M.HEADER_SIZE);
    const put = (i, p) => { files[i] = P.toFile(p); heads.set(P.toHead(P.headOf(heads, i), p, files[i]), i * M.HEADER_SIZE); };
    for (const i of [0, 4, 9]) put(i, P.toModel(all[i].head, all[i].file));
    put(20, { ...P.toModel(M.firstPattern(), new Uint8Array(0)), timeSig: [7, 8], length: 3 * 672, tempo: 97, events: [{ part: 'drum', tick: 700, note: 36, vel: 90, gate: 30 }] });
    const f = lib.td20(id), L = new td8.Td8Lib(), mem = P.writeFiles(P.emptyMemory(), files);
    transplant(L, mem); f.write(MEM, mem); f.write(f.at('headers'), heads); L.bridge(f);
    const HANDLES = X(0x672bd8);
    for (let i = 0; i < 100; i++) f.m.w16(HANDLES + 2 * (USER + i), L.call('open', i + 1));
    f.fn(0x260592);
    same(f.read(f.at('headers'), heads.length), heads, 'settings');
    // a pattern of which the settings say one measure: the unit cuts it to that, as the editor does
    const cut = Uint8Array.from(heads); M.put16(cut, 12, 1); f.write(f.at('headers'), cut); f.fn(0x260592);
    const mine = P.fit(P.headOf(cut, 0), files[0]);
    assert.equal(f.m.r32(f.at('headers') + 0x20), P.ticksOf(mine.file)); assert.equal(P.ticksOf(mine.file), 768);
  });
}

{ // what only the TD-20 has and no page of it shows
  const { default: M } = await import('../js/devices/defs/roland-td20-model.js');
  let lib = null, u = null, why = '';
  try { lib = await import('../tools/roland/td/td20.mjs'); u = lib.td20('td20'); } catch (err) { why = `no td20 program here (${err.code ?? err.message})`; }
  const P = (k) => M.KIT_PARAMS.find((p) => p.key === k), LOAD = 0x21a602, REGS = [0x256000, 0x25604e, 0x256084], CHIP = [LOAD, 0x256496, 0x25e4a8, 0x25e3f0, ...REGS];
  /** Runs f; the programs it loads into the effects chip and the registers it writes. */
  const watch = (f) => { const load = [], regs = new Map(), was = u.cpu.onCall; u.cpu.onCall = (to) => { if (!CHIP.includes(to)) return was?.(to); const r = u.cpu.r; if (to === LOAD) load.push([r[6] >>> 0, r[8] >>> 0]); if (REGS.includes(to)) regs.set(r[6] & 0xffff, r[7] >>> 0); return true; }; try { f(); } finally { u.cpu.onCall = was; } return { load, regs }; };
  const it = (name, f) => test(name, { skip: why || false, timeout: 240000 }, f);

  it('TD-20 second multi-effect: a stored kit keeps it, and the unit loads a program of its own for each type', () => {
    const s = lib.sysex(u), size = M.B.objects.kits.size, kit = u.at('kits') + 7 * size, seen = new Set();
    const store = (d) => { M.B.messages('kits', 7, d).forEach((m) => s.receive(m)); assert.equal(s.silence(), 6); const k = u.read(kit, size); assert.deepEqual(M.upTo(size).filter((i) => k[i] !== d[i]), []); };
    /** What the effects task does with kit 8 when this part of it is marked as changed. */
    const play = (d) => { u.write(kit, d); u.m.w8(u.at('setup'), 7); u.m.w32(0xc636e0, 4); u.m.w8(0xc636d1, 9); return watch(() => u.cpu.call(0x254f32, [], { max: 3e7 })); };
    for (const t of [1, 2, 3, 4]) {
      const d = M.firstKit(); d[0x92] = 1; writeParam(d, P('f6d'), t); assert.equal(readParam(d, P('f6d')), t);
      store(d); const base = play(d); assert.equal(base.load.length, 1); assert.equal(base.load[0][0], 0x172); seen.add(base.load[0][1]);
      for (const p of M.KIT_PARAMS.filter((q) => /^f7/.test(q.key) && !q.dynamic(d).hidden)) {
        const x = d.slice(), { min, max } = paramRange(p); writeParam(x, p, readParam(d, p) === max ? min : p.options ? p.options.at(-1)[0] : max);
        const now = play(x); assert.ok([...now.regs].some(([k, v]) => base.regs.get(k) !== v), `type ${t}: ${p.label}`);
      }
    }
    assert.equal(seen.size, 3, 'the two LO-FI types are one program');
  });

  it('TD-20 PREVIEW button: its velocity is fixed when Strike Dynamics is OFF', () => {
    const at = (i) => M.SETUP_PARAMS.find((p) => p.key === `s${i}`).offset, S = u.at('setup');
    assert.equal(S + at(431), u.addr(431)); assert.equal(S + at(432), u.addr(432));
    u.set(431, 0, 0, 0, 0); u.set(432, 0, 0, 0, 77); u.fn(0x27f6ac);
    assert.equal(u.m.r8(0xc50830), 0); assert.equal(u.m.r8(0xc5082c), 77);
  });
}
