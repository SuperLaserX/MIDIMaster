// The M50 family's editors against the units' own programs: the SysEx receiver and dispatcher, run in an emulator (tools/korg/m50/midi.py),
// take what the pages send and answer. Each unit's test needs its program unpacked from the user's own download; skipped without it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as P from '../../js/devices/defs/korg-m50-params.js';
import { FN, MODE } from '../../js/devices/defs/korg-m50-midi.js';
import { writePcg, readPcg, pcgKinds, pcgOrder } from '../../js/devices/defs/korg-m50-files.js';
import { writeSng, readSng, emptyCue } from '../../js/devices/defs/korg-m50-sng.js';
import { songSmf } from '../../js/devices/defs/korg-m50-song.js';
import { drumData, emptyDrum } from '../../js/devices/defs/korg-m50-drums.js';
import { readParam, writeShown, paramRange } from '../../js/core/model/memmap.js';
import { ordered } from '../../js/devices/defs/korg-m50-words.js';
import { layoutOf, banksOf } from '../../js/devices/defs/korg-m50-layout.js';
import { step as nextSeed } from './random.js';

/** CHANGES_EVERY=1 tries every setting (slow) in place of a sample of them, CHANGES_SEED=n other values. */
export const SEED = Number(process.env.CHANGES_SEED) || 0;
export const at = (p) => fileURLToPath(new URL(`../../${p}`, import.meta.url));
/** program: the unit's program file; facFile(kind, bank) -> { path, skip } | null: its factory data; tools: where its midi.py and files.py are,
 *  from tools/korg/m50; slot(kind, bank): the place of a bank of the pages in its memory. */
export function emulatorTests(def, _test, { program: ELF, facFile, tools = '', slot = (_kind, bank) => bank, badBank = null }) {
  const skip = existsSync(ELF) && existsSync(at('tools/korg/m50/wire.mjs')) ? false : `the ${def.unitName} program is not here`;
  const { M, T, unit, init } = _test, PART = T.size.combi, EXCLUSIVE = T.at.channel + 3, TA = layoutOf(T).adjustAt, patterns = !!T.size.pattern, noBank = badBank ?? T.programBanks;
  const obj = (k) => def.objects.find((o) => o.key === k);
  const list = (o) => (!o ? [] : typeof o[0] === 'number' ? [o] : o);
  const diff = (a, b) => Array.from(b).flatMap((v, i) => (a[i] === v ? [] : [`${i.toString(16)}: ${a[i]} not ${v}`]));
  const same = (a, b, what = '') => { const off = diff(a, b); assert.ok(a.length === b.length && !off.length, `${what} ${a.length}/${b.length} ${off.slice(0, 8).join(', ')}`); };
  /** Item n of the factory data of a kind: bank 'A', .... */
  const factory = (kind, bank, n) => { const f = facFile(kind, bank); if (!f) return null; const b = readFileSync(f.path), size = T.size[kind], o = f.skip + n * size; return ordered(T, kind, new Uint8Array(b.subarray(o, o + size))); };
  const KIND = (k) => (k === 'song' ? 'whole' : k.replace('edit:', ''));

  async function real(script = 'midi.py') {
    const { startUnit } = await import(new URL('../../tools/korg/m50/wire.mjs', import.meta.url));
    const raw = await startUnit(ELF, `${tools}${script}`), os = { ...raw, put: (k, n, d) => raw.put(k, n, ordered(T, KIND(k), d)), get: async (k, n) => ordered(T, KIND(k), await raw.get(k, n)) }; // (its memory in its own byte order)
    Object.assign(unit, { mode: null, kit: 0, pattern: 0, song: 0, ge: 0, formant: 0, details: null }); for (const k of Object.keys(_test.have)) _test.have[k] = null;
    const ctx = { deviceId: 0, names: {}, data: {}, link: { key: 'usb' } }, back = [];
    let queue = Promise.resolve();
    const send = async (o) => { const out = back.raw = []; for (const m of list(o)) { const r = await os.send(m); assert.equal(r.error, undefined, def.describe(m)); for (const x of r.replies) { back.push(M.parse(x)); _test.talk.note(M.parse(x)); out.push(x); } } return out; };
    const run = (f) => { const r = queue.then(f); queue = r.catch(() => {}); return r; };
    const request = (bytes, { match = () => false, collect, complete }) => run(async () => { const got = (await send(bytes)).filter((x) => collect?.(null, x)), all = back.raw; if (got.length && complete?.(got)) return { messages: got, complete: true }; const r = all.find((x) => match(null, x)); if (!r) { if (got.length) return { messages: got, partial: true }; throw new Error('timeout'); } return { raw: r }; });
    const api = { ctx, g: { ctx, set deviceId(c) { ctx.deviceId = c; }, client: { request } }, send: (o) => { run(() => send(o)); }, toast() {} };
    return { os, ctx, back, api, send: (o) => run(() => send(o)) };
  }

  test('reads: identity, mode, items, banks, the edit buffers', { skip }, async () => {
    const u = await real();
    try {
      assert.ok(M.identity((await u.send([[0xf0, 0x7e, 0x7f, 6, 1, 0xf7]]))[0]));
      for (const m of [6, 0, 4, 2]) { await u.send(M.setMode(u.ctx, m)); assert.equal(await _test.talk.readMode(u.api), m); }
      const p = factory('program', 'A', 9), c = factory('combi', 'A', 4), a = patterns ? factory('pattern', 'A', 6) ?? init.pattern() : null, k = init.kit(); P.putText(k, 0, 'Kit forty');
      await u.os.put('program', 3 * 128 + 9, p); await u.os.put('combi', 2 * 128 + 4, c); if (a) await u.os.put('pattern', 1027, a); await u.os.put('kit', 40, k);
      same(await _test.talk.readItem(u.api, 'program', 3, 9), p); same(await _test.talk.readItem(u.api, 'combi', 2, 4), c); if (a) same(await _test.talk.readItem(u.api, 'pattern', 0, 1027), a); same(await _test.talk.readItem(u.api, 'kit', 0, 40), k);
      const names = {}; for (const [kind, bank] of [['program', 3]]) { names[kind] = []; await obj(kind).slots.scanBank(u.api, bank, (i, t) => { names[kind][i] = t; }); assert.equal(names[kind].length, obj(kind).slots.count, kind); }
      assert.deepEqual([names.program[9], await obj('kit').slots.fetchName(u.api, 0, 40)], [P.text(p), 'Kit forty']);
      await assert.rejects(_test.talk.readItem(u.api, 'program', noBank, 0), /no such memory/);
    } finally { u.os.end(); }
  });

  // The start points of a drum kit's samples are not in the program (the page says it); DKit as a bus needs a drum program (the page says it)
  const OWN = /^(.*Start Offset|Bus Bus Select)$/;
  test('changes: the unit has what the page shows', { skip, timeout: 3000000 }, async (t) => {
    const u = await real(), bad = [];
    try {
      for (const [kind, step] of [['program', 3], ['combi', 7], ['song', 9], ['kit', 41], ['pattern', 2], ['global', 1]].filter(([k]) => T.size[k])) {
        const o = obj(kind), place = { kit: ['kit', 7], pattern: ['pattern', 20], global: ['global', 0] }[kind] ?? [`edit:${kind}`, 0];
        if (kind === 'program') { const d = init.program(); d[T.at.mode] = 1; await u.os.put('edit:program', 0, d); }
        if (kind === 'kit') { unit.kit = 7; await u.os.put('kit', 7, init.kit()); } if (kind === 'pattern') { unit.pattern = 20; await u.os.put('pattern', 20, init.pattern()); }
        if (kind === 'combi') await u.os.put('edit:combi', 0, init.combi());
        let d = kind === 'global' ? await o.fetch(u.api) : kind === 'song' ? init.song() : kind === 'kit' || kind === 'pattern' ? await o.fetch(u.api) : await o.fetch(u.api);
        if (['program', 'combi', 'song'].includes(kind)) P.BLOCKS.forEach((b, i) => P.loadEffect(T, d, b, 21 + 9 * i));
        if (kind === 'global') d[EXCLUSIVE] |= 0x20;
        u.ctx.data[kind] = d;
        if (kind !== 'global') await u.send(o.sendAll.build(d, u.ctx).filter((m) => M.parse(m)?.kind !== 'control'));
        const now = async () => { const x = await u.os.get(...place); return kind === 'song' ? x.slice(0, PART) : x; }, page = () => (kind === 'song' ? d.slice(0, PART) : d);
        same(await now(), page(), `${kind} whole`);
        let n = 0, limited = 0; const other = [];
        const params = o.params.filter((p) => p.g !== undefined && !p.readOnly && !p.whole && (kind !== 'song' || p.offset < PART) && p.offset !== EXCLUSIVE);
        for (let i = 0; i < params.length; i += Number(process.env.CHANGES_EVERY) || step) {
          const p = params[i], v = { ...p, ...p.dynamic?.(d, u.ctx) };
          if (v.hidden || v.readOnly || v.whole) continue;
          const { min, max } = paramRange(v), was = readParam(d, p), x = v.options ? v.options[(i * 7 + SEED) % v.options.length][0] : min + ((i * 13 + 29 * SEED) % (max - min + 1));
          if (x === was || !writeShown(d, p, x, u.ctx)) continue;
          await u.send(o.sendParam(p, x, d, u.ctx)); n++; if (kind === 'global') await new Promise((ok) => setTimeout(ok, 1));
          const has = await now(), off = diff(has, page());
          if (off.length) { limited++; if (!OWN.test(`${p.group} ${p.label}`)) other.push(`${kind} ${p.key} ${p.group} ${p.label} = ${x}: ${off.slice(0, 4)}`); if (kind === 'song') { const y = Uint8Array.from(d); y.set(has); d = y; } else d = Uint8Array.from(has); u.ctx.data[kind] = d; _test.have[kind] = Uint8Array.from(d); }
        }
        if (kind === 'global') { // the OS takes no change message for the other settings; Send brings them
          for (const p of o.params.filter((x) => x.g !== undefined && x.whole && !x.readOnly).slice(0, 6)) { const was = await now(); for (const v of [0, 1, 2]) await u.send(M.param(u.ctx, 'global', p.g, p.i, v)); same(await now(), was, `${p.group} ${p.label}`); }
          const p = o.params.find((x) => x.whole && x.label === 'Key Transpose'); writeShown(d, p, readParam(d, p) === 3 ? 4 : 3, u.ctx); await u.send(o.sendAll.build(d, u.ctx)); same(await now(), d, 'Send');
        } else assert.ok(n > 60, `${kind} ${n}`); assert.ok(limited <= n / 6, `${kind}: ${limited} of ${n} limited`); t.diagnostic(`${kind}: ${n} changes, ${limited} limited by the unit`); bad.push(...other);
      }
      assert.deepEqual(bad, []);
    } finally { u.os.end(); }
  });

  test('stores: into the memory and kept, refused when protected', { skip, timeout: 120000 }, async () => {
    const u = await real();
    try {
      for (const [kind, bank, i] of [['program', 1, 5], ['combi', 3, 127], ['kit', 0, 33], ['pattern', 0, 1000]].filter(([k]) => T.size[k])) {
        const d = init[kind](); P.putText(d, 0, `Stored ${kind}`);
        const r = []; for (const m of obj(kind).slots.store(bank, i, u.ctx, d)) { const x = await u.os.send(m); assert.equal(M.parse(x.replies.at(-1)).code, 0, `${kind} ${m[6]}`); r.push(x.saved); }
        assert.ok(r[1].length, `${kind}: its store routine ran`);
        assert.equal(await obj(kind).slots.stored(u.api, bank, i, d), true); same(await u.os.get(kind, kind === 'program' || kind === 'combi' ? slot(kind, bank) * 128 + i : i), d);
      }
      const g = await obj('global').fetch(u.api), p = _test.params.global.find((x) => x.group === 'Memory Protect' && x.label === 'Program');
      const locked = Uint8Array.from(g); writeShown(locked, p, 1, u.ctx); await u.send(obj('global').sendAll.build(locked, u.ctx)); await _test.talk.readMode(u.api);
      assert.equal(unit.protect & 1, 1); { const x = await u.os.send(M.data(u.ctx, 'program', 1, 6, init.program())); assert.equal(M.parse(x.replies.at(-1)).code, 2); }
    } finally { u.os.end(); }
  });

  test('songs: read, changed and written back; the notes keep their places', { skip, timeout: 120000 }, async () => {
    const u = await real(), o = obj('song');
    try {
      const mine = init.song(); P.putText(mine, 0, 'My song'); await u.os.put('song', 0, mine);
      const d = await o.slots.fetch(u.api, 0, 0); assert.equal(o.name(d), 'My song'); u.ctx.data.song = d;
      const before = await u.os.get('song'); same(d.slice(0, PART), before.slice(0, PART)); // the unit sets up its own note lists on the way
      const [track] = o.nameField.filter((x) => x.label === 'Track 3'), named = track.set(d, 'Lead'); u.ctx.data.song = named;
      await u.send(track.send(named, u.ctx).filter((m) => M.parse(m)?.kind === 'control'));
      const after = await u.os.get('song'), at3 = P.songAt(T).tracks + 2 * P.songAt(T).trackStep; assert.equal(P.text(after, at3), 'Lead');
      const off = diff(after, before).map((x) => parseInt(x, 16)); assert.ok(off.length && off.every((x) => x >= at3 && x < at3 + 24), off.slice(0, 5).join());
    } finally { u.os.end(); }
  });

  test('the demo unit answers as the OS does', { skip }, async () => {
    const u = await real(), sim = def.simulate();
    try {
      const c = u.ctx, bad = [M.setMode(c, 9), M.request(c, 'program', noBank, 0), M.request(c, 'program', banksOf(T, 'program').at(-1).id, 0), M.request(c, 'combi', T.banks ? 99 : 4, 0), ...(patterns ? [M.request(c, 'pattern', 0, 1028)] : [...['ge', 'geTemplate', 'formant'].flatMap((k) => [M.request(c, k, 0, 3), M.request(c, k, 8, 0), M.request(c, k, 0, 127), M.data(c, k, 0, 2, new Uint8Array(T.size[k])), M.data(c, k, 8, 0, new Uint8Array(T.size[k]))])]), M.param(c, 'program', 93, 1, 5), M.param(c, 'combi', 13, 5, 3), M.modeRequest(c), M.setMode(c, MODE.global), M.data(c, 'program', noBank, 0, init.program()), M.edit(c, 'program', init.program()), M.edit(c, 'combi', init.combi()), M.data(c, 'kit', 0, 5, init.kit()), M.keep(c, 'kit', 0, 5), M.keep(c, 'program', 2, 0)];
      for (const m of bad) { const a = (await u.os.send(m)).replies.map((x) => M.parse(x)).filter((x) => x.fn !== FN.setMode).map((x) => `${x.fn} ${x.code ?? x.mode}`), b = (sim.handle(Uint8Array.from(m)) || []).map((x) => M.parse(x)).filter((x) => x.fn !== FN.setMode).map((x) => `${x.fn} ${x.code ?? x.mode}`); assert.deepEqual(b, a, def.describe(m)); }
    } finally { u.os.end(); }
  });

  test('another maker, model, channel or a broken message is ignored: a write and a request', { skip }, async () => {
    const u = await real();
    try {
      const d = init.kit(); P.putText(d, 0, 'Right one'); await u.os.put('kit', 5, init.kit());
      const write = M.data(u.ctx, 'kit', 0, 5, d), ask = M.request(u.ctx, 'kit', 0, 5), was = await u.os.get('kit', 5), put = (m, i, v) => { const x = Uint8Array.from(m); x[i] = v; return x; };
      for (const [i, v] of [[1, 0x41], [2, 0x35], ...(T.head ? [[3, T.product ^ 1], [3, T.product ^ 0x10], [3, 0]] : [[3, 1], [4, 0], [5, T.product ^ 1], [5, T.product ^ 0x10]])]) for (const m of [write, ask]) {
        const r = await u.os.send(put(m, i, v)); assert.equal(r.error, undefined); assert.equal(r.replies.length, 0, `byte ${i} = ${v}: ${m === write ? 'write' : 'request'}`);
      }
      same(await u.os.get('kit', 5), was);
      assert.equal(M.parse((await u.os.send(write)).replies.at(-1)).code, 0); same(await u.os.get('kit', 5), d); assert.equal(M.parse((await u.os.send(ask)).replies[0]).kind, 'kit');
    } finally { u.os.end(); }
  });

  test('Tone Adjust of the program being edited: read as 0 and Off, as the page says', { skip }, async () => {
    const u = await real();
    try {
      const d = factory('program', 'A', 0); for (let k = 0; k < 8; k++) { d[TA + 2 + 4 * k] = 0; d[TA + 3 + 4 * k] = 20 + k; d[TA + 0x21 + 4 * k] |= 1; }
      await u.os.put('edit:program', 0, d); const got = await obj('program').fetch(u.api), off = diff(got, d).map((x) => parseInt(x, 16));
      for (let k = 0; k < 8; k++) assert.deepEqual([got[TA + 3 + 4 * k], got[TA + 0x21 + 4 * k] & 1], [0, 0], `slider ${k + 1}`);
      assert.ok(off.every((x) => x >= TA - 0x48 && x < TA + 0x41), off.map((x) => x.toString(16)).join());
    } finally { u.os.end(); }
  });

  const midi = (b) => { const tr = [], u32 = (o) => b.readUInt32BE(o); for (let o = 14; o + 8 <= b.length;) { const e = o + 8 + u32(o + 4), L = []; let q = o + 8, t = 0, st = 0; const vlq = () => { let v = 0, x; do { x = b[q++]; v = v * 128 + (x & 127); } while (x > 127); return v; };
    while (q < e) { t += vlq(); if (b[q] > 127) st = b[q++]; if (st === 255) { const k = b[q++], n = vlq(); if (k !== 3 && k !== 0x20) L.push(`${t} ff${k} ${b.subarray(q, q + n).toString('hex')}`); q += n; } else { const n = st >> 5 === 6 ? 1 : 2; L.push(`${t} ${st} ${b.subarray(q, q + n).toString('hex')}`); q += n; } } tr.push(L.sort()); o = e; } return tr; };
  test('songs with their notes: through the pages, .SNG and MIDI files as the OS writes them, and its loader', { skip, timeout: 600000 }, async () => {
    const u = await real('files.py'), { make } = await import(new URL('../../tools/korg/m50/songmake.mjs', import.meta.url)), dir = mkdtempSync(at('re/korg/m50/t-')), { songs } = _test;
    const bytes = (f) => readFileSync(`${dir}/${f}`), whole = async (n, s) => { const g = await songs.readWhole(u.api, n); same(g.data, s.data, `song ${n}`); same(g.events, s.events, `notes of ${n}`); };
    const said = []; u.api.toast = (t) => said.push(t); u.api.g.host = { library: { put: async (e) => said.push(e) } }; u.api.g.entry = { id: T.id }; u.api.g.setObjectData = () => {}; unit.song = 127;
    try {
      await u.os.ask({ songs: true }); assert.equal(await songs.readWhole(u.api, 3), null);
      const set = [[0, 1, {}], [5, 6, { tracks: 2, patterns: 0 }], [6, 3, { tracks: 16, bars: 120, patterns: 9 }], [9, 10, { tracks: 0, patterns: 2 }]].map(([n, seed, o]) => ({ n, ...make(seed, { ...o, T }) }));
      assert.ok(set[2].events.length > 48000); assert.equal(await songs.sendSongs(u.api, set), true, said.join()); for (const s of set) await whole(s.n, s);
      // a smaller and a larger song over song 5: the others stay
      for (const [seed, o] of [[11, { tracks: 1, bars: 2, patterns: 0 }], [12, { tracks: 9, bars: 40, patterns: 4 }]]) { set[1] = { n: 5, ...make(seed, { ...o, T }) }; const was = await songs.readWhole(u.api, 5); assert.equal(await songs.sendSongs(u.api, [set[1]]), true); for (const s of set) await whole(s.n, s); same(readSng(said.at(-1).bytes, T).songs[0].events, was.events); }
      assert.ok((await u.os.ask({ saveSong: `${dir}/a.sng`, from: 0, to: 127 })).ok[0]);
      const mine = Buffer.from(writeSng(T, set)), theirs = bytes('a.sng'); assert.equal(mine.length, theirs.length); assert.ok(diff(theirs, mine).length <= 2 * set.length, diff(theirs, mine).slice(0, 5).join()); // (padding the OS does not clear)
      const back = readSng(theirs, T).songs; assert.equal(back.length, set.length); back.forEach((s, i) => { assert.equal(s.n, set[i].n); same(s.data, set[i].data); same(s.events, set[i].events); });
      writeFileSync(`${dir}/b.sng`, mine); assert.ok((await u.os.ask({ loadSong: `${dir}/b.sng` })).ok[0]); for (const s of set) await whole(s.n, s); assert.equal(await songs.readWhole(u.api, 3), null);
      for (const s of [...set, ...[21, 22, 23, 24].map((n) => ({ n: 20, ...make(n, { tracks: 3 + n % 9, bars: 9, patterns: 3, T }) }))]) { if (s.n === 20) await songs.sendSongs(u.api, [s]); assert.equal((await u.os.ask({ smf: `${dir}/a.mid`, song: s.n, format: 1 })).ok, 0); const a = midi(bytes('a.mid')), b = midi(Buffer.from(songSmf(s).bytes)); assert.deepEqual(b, a, `MIDI file of song ${s.n}`); }
      const c = emptyCue(4); c.set([...'My cue'].map((x) => x.charCodeAt(0))); c[28] = 5; c[29] = 0x83; const r = await u.os.send(M.data(u.ctx, 'cue', 0, 4, c)); assert.equal(M.parse(r.replies.at(-1)).code, 0);
      same(ordered(T, 'cue', Uint8Array.from(Buffer.from((await u.os.ask({ cues: 1 })).hex, 'hex').subarray(4 * c.length, 5 * c.length))), c); assert.equal(M.parse((await u.os.send(M.request(u.ctx, 'cue', 0, 4))).replies.at(-1)).code, 3);
    } finally { u.os.end(); rmSync(dir, { recursive: true }); }
  });

  const WHOLE = pcgKinds(T).filter((k) => k !== 'drum');
  test('.PCG files: byte for byte as the OS saves them, and its loader takes ours', { skip, timeout: 600000 }, async () => {
    const dir = mkdtempSync(at('re/korg/m50/t-')); let u = await real('files.py');
    const many = (kind, bank, n) => Array.from({ length: n }, (_, i) => factory(kind, bank, i) ?? noise(T.size[kind], i + n)), noise = (n, seed) => Uint8Array.from({ length: n }, () => ((seed = nextSeed(seed)) >> 16) & 255);
    const letter = (kind, b) => { const k = 'ABCDEF'[b] ?? 'A'; return facFile(kind, k) ? k : 'A'; }, order = (kind) => pcgOrder(T, kind), where = (kind) => order(kind).map(([bank, i]) => (kind === 'program' || kind === 'combi' ? slot(kind, bank) * 128 + i : i));
    const from = { kit: () => Array.from({ length: order('kit').length }, (_, i) => noise(T.size.kit, i + 1)), global: () => [init.global()], formant: () => Array.from({ length: 16 }, (_, i) => { const d = noise(T.size.formant, i + 77), n = 16 * (1 + 47 * i); P.putText(d, 0, `Motion ${i}`); d.set([0, 0, n >> 8, n & 255], 24); return d.fill(0, 28 + n); }) };
    const banked = (kind) => [...new Set(order(kind).map(([b]) => b))].flatMap((b) => many(kind, letter(kind, b), order(kind).filter((x) => x[0] === b).length));
    const sets = Object.fromEntries(WHOLE.map((k) => [k, (from[k] ?? (() => banked(k)))()])), spot = Object.fromEntries(WHOLE.map((k) => [k, where(k)]));
    try {
      for (const k of WHOLE) for (const [n, d] of sets[k].entries()) await u.os.put(k, spot[k][n], d);
      for (const parts of [WHOLE, ['program'], ['kit'], ['combi', 'global'], ...(T.size.formant ? [['formant']] : [])]) { assert.ok((await u.os.ask({ save: `${dir}/a.pcg`, parts })).ok); same(Buffer.from(writePcg(T, Object.fromEntries(parts.map((k) => [k, sets[k]])))), readFileSync(`${dir}/a.pcg`), parts.join()); }
      u.os.end(); u = await real('files.py'); writeFileSync(`${dir}/b.pcg`, writePcg(T, sets)); assert.ok((await u.os.ask({ load: `${dir}/b.pcg` })).ok);
      for (const k of WHOLE) for (const [n, d] of sets[k].entries()) { const got = await u.os.get(k, spot[k][n]); if (!Buffer.from(got).equals(Buffer.from(d))) same(got, d, `${k} ${n}`); }
    } finally { u.os.end(); rmSync(dir, { recursive: true }); }
  });

  test('user drum patterns: stored, read back, kept; in a .PCG as the OS writes and loads it', { skip, timeout: 300000 }, async () => {
    const dir = mkdtempSync(at('re/korg/m50/t-')); let u = await real('files.py'); const { drums } = _test, saved = [];
    u.api.confirm = async () => true; u.api.g.host = { library: { put: async (e) => saved.push(e) } }; u.api.g.entry = { id: T.id };
    const make = (name, bars, k) => drumData({ ...emptyDrum(name, bars), events: Array.from({ length: k }, (_, i) => ({ part: 'drum', tick: Math.floor(i * bars * 1920 / k), note: 36 + i % 40, vel: 1 + i % 127, gate: i % 9 ? 60 : 2500 })) }).data;
    const set = [[0, make('First', 1, 8)], [3, make('Three', 2, 30)], [200, make('Two hundred', 4, 400)], [255, make('Big', 20, 7000)], [999, make('Last', 1, 3)]].map(([n, data]) => ({ n, data })), mask = (d) => { const x = Uint8Array.from(d); x.set([0, 0], 26); return x; };
    try {
      assert.equal(drums.has(await drums.read(u.api, 3)), false);
      await drums.store(u.api, set); assert.equal(saved.length, 0); for (const x of set.slice(0, 4)) same(mask(await drums.read(u.api, x.n)), mask(x.data), `U${x.n}`);
      set[1].data = make('Other', 3, 50); await drums.store(u.api, [set[1]]); assert.equal(saved.length, 1); for (const x of set.slice(0, 4)) same(mask(await drums.read(u.api, x.n)), mask(x.data), `U${x.n} later`);
      assert.ok((await u.os.ask({ save: `${dir}/a.pcg`, parts: ['drumpattern'] })).ok); const theirs = readFileSync(`${dir}/a.pcg`), got = readPcg(new Uint8Array(theirs), T);
      assert.deepEqual(got.map((x) => x.n), set.map((x) => x.n)); got.forEach((x, i) => same(mask(x.data), mask(set[i].data), `file U${x.n}`));
      const mine = writePcg(T, { drum: set }), records = 12 + 4 * set.length + 288 - (T.pcgKinds ? 8 : 0), off = diff(theirs, mine).map((x) => parseInt(x, 16)); assert.equal(mine.length, theirs.length); // (the records hold addresses of the OS, and the KROME adds them up)
      assert.ok(off.every((x) => (x >= records - 16 && x < records + 32 * set.length)), off.slice(0, 9).map((x) => x.toString(16)).join());
      u.os.end(); u = await real('files.py'); writeFileSync(`${dir}/b.pcg`, mine); const r = await u.os.ask({ load: `${dir}/b.pcg` }); assert.ok(r.ok, JSON.stringify(r)); for (const x of set.slice(0, 4)) same(mask(await drums.read(u.api, x.n)), mask(x.data), `loaded U${x.n}`);
    } finally { u.os.end(); rmSync(dir, { recursive: true }); }
  });
  return { skip, real, obj, same, factory };
}
