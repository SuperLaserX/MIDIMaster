// Yamaha SY99: the editor against the unit's own operating system (1.57) in the project's emulator (tools/yamaha/sy99_emu.mjs with the ROMs
// in re/; skipped without them), with the editor's own pauses. Not a check on hardware.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import def from '../js/devices/defs/yamaha-sy99.js';
import * as F from '../js/devices/defs/yamaha-sy99-format.js';
import * as D from '../js/devices/defs/yamaha-sy99-data.js';
import { paramRange, readParam, writeShown, formatParam } from '../js/core/model/memmap.js';
import { step } from './helpers/random.js';

const TOOL = new URL('../tools/yamaha/sy99_emu.mjs', import.meta.url);
const T = existsSync(TOOL) ? await import(TOOL.href) : null, skip = T?.haveRoms() ? false : 'no SY99 ROMs or emulator here';
const [V, R, M, P, TU, S] = def.objects;
const list = (out) => (!out ? [] : Array.isArray(out[0]) ? out : out.length ? [out] : []);
const view = (p, d, ctx) => ({ ...p, ...(p.dynamic?.(d, ctx) ?? {}) });
const by = (o, k) => o.params.find((p) => p.key === k);
const VOICE = 0x40132, MULTI = 0x40040, SYSTEM = 0x40000; // the edit memories, as places in the emulator's RAM
const used = (kind, d) => (kind === 'voice' || kind === 'drum' ? F.dumpMsgs({}, kind, 0, 0, d) : d);
/** The unit holds these data; says which bytes differ. */
function holds(kind, now, d, what = '') {
  const a = used(kind, now), b = used(kind, d);
  if (JSON.stringify(a) === JSON.stringify(b)) return;
  const place = (at) => { const o = { voice: V, drum: R, multi: M, system: S }[kind], p = o.params.find((x) => x.offset === at); return `${at} ${p?.key ?? ''}: ${now[at]} not ${d[at]}`; };
  assert.fail(`${what} (mode ${d[0]}): ${Array.from(d.keys()).filter((i) => { if (now[i] === d[i]) return false; const x = Uint8Array.from(d); x[i] = now[i]; return kind === 'multi' || kind === 'system' || JSON.stringify(used(kind, x)) !== JSON.stringify(b); }).slice(0, 8).map(place).join(', ')}`);
}

let start = null;
/** The unit after its start with its factory memories, device number 1, the Bulk Protect off. */
function boot() {
  const m = new T.Sy99({ fill: true });
  if (!start) { m.run(6e6); m.ram[SYSTEM + F.DEVICE_AT] = 1; m.ram[SYSTEM + F.PROTECT_AT] = 0; m.ram[SYSTEM + 0x28] = m.ram[SYSTEM + 0x29] = 64; m.ms(1500); start = m.save(); }
  m.load(start);
  const ctx = { deviceId: 0, channel: 0, data: {} }, slow = [];
  const wait = (b) => Math.max(def.minGap, def.gapAfter(b) - Math.ceil(b.length * 0.32), 1);
  const send = (out) => list(out).forEach((b) => m.talk(Array.from(b), wait(b)));
  const syx = () => { const out = m.out.filter((x) => x < 0xf8), r = []; for (let i = out.indexOf(0xf0); i >= 0; i = out.indexOf(0xf0, i + 1)) { const e = out.indexOf(0xf7, i); if (e > 0) r.push({ raw: Uint8Array.from(out.slice(i, e + 1)) }); } return r; };
  const request = async (b, { collect, complete }) => {
    m.out = []; m.talk(Array.from(b), 0); let t = 0, got = [];
    while (!complete(got = syx().filter((x) => collect(null, x.raw))) && t < 2500) { m.ms(5); t += 5; }
    if (!complete(got)) throw new Error(`no reply to ${b.slice(10, 14)} ${b.slice(28)}: ${got.length} ${syx().length} ${m.screen().slice(0, 3).join('|')}`);
    slow.push(t); m.ms(def.gapAfter(b)); m.out = [];
    return { messages: got };
  };
  const g = { objectData: ctx.data, setObjectData: (k, d) => { ctx.data[k] = d; }, client: { request } };
  const api = { ctx, g, send, data: V.init(), toast: (s) => { api.said = s; } };
  const words = (b, base) => { for (const s of [2, 0x19]) for (let i = 0; i < 10; i++) { const a = base + s + 2 * i, v = (b[a] << 8) | b[a + 1]; b[a] = v >> 7; b[a + 1] = v & 127; } return b; };
  const mem = (kind) => {
    if (kind === 'system') return m.ram.slice(SYSTEM, SYSTEM + F.SYSTEM_SIZE);
    if (kind === 'multi') return words(m.ram.slice(MULTI, MULTI + F.MULTI_SIZE), F.MULTI_FX);
    const b = new Uint8Array(kind === 'drum' ? F.DRUM_SIZE : F.VOICE_SIZE), keys = F.KEYS * F.KEY_SIZE;
    b.set(m.ram.subarray(VOICE, VOICE + (kind === 'drum' ? F.KEY_AT : 153)));
    if (kind === 'drum') b.set(m.ram.subarray(VOICE + 153, VOICE + 153 + keys), F.KEY_AT); else { // the AWM elements lie together there, whatever their numbers
      b.set(m.ram.subarray(VOICE + 153 + keys, VOICE + keys + F.VOICE_SIZE), 153);
      const at = VOICE + keys + F.AWM; let n = 0;
      [...F.kinds(b)].forEach((k, e) => { if (k === 'W') { b.set(m.ram.subarray(at + F.AWM_SIZE * n, at + F.AWM_SIZE * (n + 1)), F.awmAt(e)); n++; } });
    }
    return words(b, F.EFFECT);
  };
  return { m, ctx, send, syx, api, mem, slow };
}
const alive = async (u) => (await S.fetch(u.api)).length === F.SYSTEM_SIZE;
const inRange = (o, d, ctx, what) => { for (const p of o.params) { const v = view(p, d, ctx); if (v.hidden) continue; const x = readParam(d, p), { min, max } = paramRange(v); assert.ok(v.options ? v.options.some(([y]) => y === x) : x >= min && x <= max, `${what} ${p.key} ${x}`); } };

test('SY99 OS: every object is read, sent, stored and chosen', { skip, timeout: 600000 }, async () => {
  const u = boot(), { ctx, send, api, mem, slow } = u;
  const sys = await S.fetch(api);
  assert.equal(sys[F.DEVICE_AT], 1);
  sys[0x30] = 16; sys[0x29] = 70; S.nameField[0].set(sys, 'Hello');
  send(S.sendAll.build(sys, { ...ctx, data: { system: sys } }));
  assert.deepEqual(await S.fetch(api), sys);
  for (const [o, kind, slot] of [[V, 'voice', 63], [V, 'voice', 48], [R, 'drum', 15], [M, 'multi', 15], [V, 'voice', 20]]) {
    const d = o.init();
    if (kind === 'voice') d[F.MODE] = { 48: 9, 20: 4, 63: 7 }[slot];
    o.setName(d, `T ${kind[0]} ${slot}`);
    send(o.sendAll.build(d, ctx));
    holds(kind, mem(kind), d, `${kind}: the start contents are values the unit keeps`);
    send(o.slots.store(0, slot, ctx, d));
    assert.equal(await o.slots.stored(api, 0, slot, d), true, `${kind} ${slot} stored`);
    send(o.sendAll.build(o.init(), ctx));
    send(o.slots.recall(0, slot, ctx)); u.m.ms(300);
    holds(kind, await o.fetch(api), d, `${kind} chosen`);
    // a change right after the choice reaches it
    const p = by(o, kind === 'multi' ? 'p1_vol' : 'volume');
    writeShown(d, p, 77, ctx); const out = list(o.sendParam(p, 77, d, ctx)); assert.equal(out.length, 1); send(out); u.m.ms(400);
    holds(kind, mem(kind), d, `${kind} ${slot} plays`);
  }
  for (const [o, kind] of [[P, 'pan'], [TU, 'tuning']]) {
    const d = o.setName(o.init(), `T ${kind}`);
    send(o.slots.store(0, 1, ctx, d)); assert.equal(await o.slots.stored(api, 0, 1, d), true, kind);
  }
  assert.ok(Math.max(...slow) < 2500, String(slow));
});

test('SY99 OS: its own 211 presets: every value has its text, every name its place', { skip, timeout: 900000 }, async () => {
  const { ctx, api } = boot();
  for (const [o, bank, n, first] of [[V, 1, 61, D.PRESET_VOICES[0]], [R, 1, 3, D.PRESET_VOICES[0].slice(61)], [V, 2, 64, D.PRESET_VOICES[1]], [M, 1, 16, D.PRESET_MULTIS], [P, 1, 64, D.PANS]]) {
    for (let i = 0; i < n; i++) { const d = await o.slots.fetch(api, bank, i); assert.equal(o.name(d).trim(), first[i].trim(), `${o.key} ${bank} ${i}`); inRange(o, d, ctx, `${o.key} ${bank} ${i}`); }
  }
  for (let i = 0; i < 2; i++) inRange(TU, await TU.slots.fetch(api, 0, i), ctx, 'tuning');
});

test('SY99 OS: both ends of every setting are kept, and nothing else moves', { skip, timeout: 1800000 }, async () => {
  const u = boot(), { ctx, send, mem } = u;
  let n = 0;
  const sweep = (o, kind, d, only = () => true) => {
    send(o.sendAll.build(d, kind === 'system' ? { ...ctx, data: { system: d } } : ctx));
    for (const end of ['max', 'min']) for (const p of o.params) {
      const v = view(p, d, ctx);
      if (v.hidden || v.readOnly || !only(p) || /^(mode|fxmode|fx[12]type)$|bank\d*$|_alg$|_fb\d$|f\d(type|mode)$/.test(p.key) || (p.offset === F.PROTECT_AT && kind === 'system')) continue;
      const value = v.options ? v.options.at(end === 'max' ? -1 : 0)[0] : paramRange(v)[end], before = Uint8Array.from(d);
      writeShown(d, p, value, ctx);
      const out = list(o.sendParam(p, value, d, ctx)); assert.ok(out.every((b) => b.length <= 11), p.key); send(out);
      const now = mem(kind);
      assert.equal(readParam(now, p), readParam(d, p), `mode ${d[0]} ${p.key} ${v.label} ${value}`);
      assert.ok(String(formatParam(v, value)).length, p.key);
      if (n++ % 9 === 0) holds(kind, now, d, `${p.key} moved something else`);
      if (/_(nlo|nhi|vlo|vhi)$|^p\d+_on$/.test(p.key)) { d.set(before); send(list(o.sendParam(p, 0, d, ctx))); }
    }
    holds(kind, mem(kind), d);
  };
  for (const mode of [9, 2, 7]) {
    const v = V.init(); v[F.MODE] = mode;
    for (let e = 0; e < 4; e++) for (const at of [F.afmAt(e) + F.FILTER, F.awmAt(e) + F.AWM_FILTER]) v[at] = v[at + 25] = 1;
    sweep(V, 'voice', v, mode === 9 ? undefined : (p) => /^[ae][34]_|^[we][12]_/.test(p.key) && !/^[ae]3_[2-5]/.test(p.key));
  }
  sweep(R, 'drum', R.init(), (p) => p.section !== 'keys' || [28, 35, 36, 60, 96, 97, 103].some((k) => p.group === F.noteName(k)));
  const multi = M.init(); for (let i = 0; i < 16; i++) { multi[F.PART_AT + 10 * i] |= F.PART_ON; multi[F.PART_AT + 10 * i + 7] = 1; }
  sweep(M, 'multi', multi);
  sweep(S, 'system', Uint8Array.from([...await S.fetch(u.api)]));
  assert.ok(n > 1800, String(n));
  assert.ok(await alive(u));
});

test('SY99 OS: effects, algorithms, feedback paths, modes, filters, names, tables', { skip, timeout: 1800000 }, async () => {
  const u = boot(), { ctx, send, mem, m, api } = u;
  for (const [o, kind] of [[V, 'voice'], [M, 'multi']]) {
    const d = o.init(); send(o.sendAll.build(d, ctx));
    for (const n of [1, 2]) for (let t = kind === 'voice' ? 62 : 6; t >= 0; t--) {
      const p = by(o, `fx${n}type`); writeShown(d, p, t, ctx); send(o.sendParam(p, t, d, ctx));
      holds(kind, mem(kind), d, `type ${t}`);
      for (const end of ['max', 'min']) for (let i = 1; i <= 10; i++) {
        const q = by(o, `fx${n}p${i}`), v = view(q, d, ctx); if (v.hidden) continue;
        const r = paramRange(v); writeShown(d, q, r[end], ctx); send(o.sendParam(q, r[end], d, ctx));
        assert.equal(readParam(mem(kind), q), r[end], `type ${t} ${v.label} ${end}`);
        if (end === 'max' && r.max < 16383) { const a = F.ADDRESS[kind](q.offset); send(F.change(ctx, ...a, r.max + 1)); assert.ok(readParam(mem(kind), q) <= r.max, `type ${t} ${v.label} ends at ${r.max}`); send(o.sendParam(q, r[end], d, ctx)); }
      }
    }
    for (const mode of [0, 1, 2]) { writeShown(d, by(o, 'fxmode'), mode, ctx); send(o.sendParam(by(o, 'fxmode'), mode, d, ctx)); holds(kind, mem(kind), d); }
    const before = Uint8Array.from(d); o.nameField.set(d, 'Az09 {}~!'); send(o.nameField.send(d, ctx, before)); holds(kind, mem(kind), d);
  }
  const d = V.init(); d[F.MODE] = 4;
  send(V.sendAll.build(d, ctx));
  for (let a = 44; a >= 0; a--) {
    for (const [key, value] of [['a2_alg', a], ...[1, 2, 3].map((k) => [`a2_fb${k}`, null])]) {
      const p = by(V, key), v = value ?? view(p, d, ctx).options.at(-1)[0];
      writeShown(d, p, v, ctx); send(V.sendParam(p, v, d, ctx)); m.ms(30);
      holds('voice', mem('voice'), d, `algorithm ${a + 1} ${key}`);
    }
    for (const op of [1, 3, 6]) for (const n of [1, 2]) { const p = by(V, `a2_${op}in${n}`), v = view(p, d, ctx); if (v.readOnly) continue; for (const [x] of v.options) { writeShown(d, p, x, ctx); send(V.sendParam(p, x, d, ctx)); holds('voice', mem('voice'), d, `algorithm ${a + 1} ${p.key} ${x}`); } }
  }
  for (const mode of [9, 0, 7, 5, 8, 2, 3]) { writeShown(d, by(V, 'mode'), mode, ctx); send(V.sendParam(by(V, 'mode'), mode, d, ctx)); holds('voice', mem('voice'), d, `mode ${mode}`); }
  for (const f of [1, 2]) for (const t of [1, 0, ...(f === 1 ? [2] : [])]) for (const c of [2, 1, 0]) for (const [k, v] of [[`a1_f${f}type`, t], [`a1_f${f}mode`, c], [`a1_f${f}cut`, 100]]) { writeShown(d, by(V, k), v, ctx); send(V.sendParam(by(V, k), v, d, ctx)); holds('voice', mem('voice'), d, `${k} ${v}`); }
  // the tables, live
  for (const [o, keys] of [[P, ['source', 'depth', 'ht', 'r1', 'l0', 'rl2', 'slp']], [TU, ['n0', 'n60', 'n127', 'f64']]]) {
    const x = await o.slots.fetch(api, 0, 1);
    for (const end of ['max', 'min']) for (const k of keys) { const p = by(o, k), v = view(p, x, ctx), value = v.options ? v.options.at(end === 'max' ? -1 : 0)[0] : k === 'f64' ? (end === 'max' ? 42 : -42) : paramRange(v)[end]; writeShown(x, p, value, ctx); const out = o.sendParam(p, value, x, ctx); assert.equal(out.length, 1); send(out); }
    const before = Uint8Array.from(x); o.nameField.set(x, 'Mine 1'); send(o.nameField.send(x, ctx, before)); m.ms(50);
    assert.equal(await o.slots.stored(api, 0, 1, x), true, o.key);
  }
});

test('SY99 OS: from any page an edit brings the whole sound, and no memory changes', { skip, timeout: 900000 }, async () => {
  const u = boot(), { m } = u, KEYS = { play: [], utility: [4], song: [2], multi: [1], 'voice edit': [5], 'multi edit': [1, 5], 'store page': [6] };
  const memories = () => Buffer.from(m.ram.subarray(0x30000, 0x40000)).toString('latin1');
  for (const [name, keys] of Object.entries(KEYS)) for (const edited of [null, V, M]) for (const [o, kind] of [[V, 'voice'], [R, 'drum'], [M, 'multi']]) {
    const v = boot();
    if (edited) v.send(edited.sendAll.build(edited.setName(edited.init(), 'Was here'), v.ctx));
    for (const k of keys) { v.send(F.key(v.ctx, k)); v.m.ms(200); }
    const before = Buffer.from(v.m.ram.subarray(0x30000, 0x40000)).toString('latin1'), ctx = { ...v.ctx, data: {} }, d = o.init(), p = by(o, kind === 'multi' ? 'p1_vol' : 'volume');
    writeShown(d, p, 55, ctx); v.send(o.sendParam(p, 55, d, ctx));
    holds(kind, v.mem(kind), d, `${name} ${edited?.key ?? ''} ${kind}`);
    assert.equal(Buffer.from(v.m.ram.subarray(0x30000, 0x40000)).toString('latin1') === before, true, `${name} ${kind}: a memory changed`);
  }
  assert.ok(memories().length);
});

test('SY99 OS: sounds of any contents leave the unit running', { skip, timeout: 900000 }, async () => {
  const u = boot(), { ctx, send, mem, m } = u;
  let seed = 5; const rnd = (k) => { seed = step(seed); return (seed >> 8) % k; };
  for (let i = 0; i < 48; i++) {
    const o = [V, V, R, M][i % 4], kind = o.key, d = o.init();
    if (o === V) d[F.MODE] = rnd(10);
    for (const p of o.params) { const q = view(p, d, ctx); if (q.hidden || q.readOnly || /bank\d*$/.test(p.key) && kind !== 'multi' || rnd(3)) continue; const { min, max } = paramRange(q); writeShown(d, p, q.options ? q.options[rnd(q.options.length)][0] : min + rnd(max - min + 1), ctx); }
    send(o.sendAll.build(d, ctx));
    for (const [n, vel] of [[60, 100], [36, 127], [96, 1]]) m.talk([0x90, n, vel], 15);
    m.ms(60);
    for (const n of [60, 36, 96]) m.talk([0x80, n, 0], 5);
    holds(kind, mem(kind), d, `round ${i} ${kind}`);
  }
  assert.ok(await alive(u));
});

test('SY99 OS: a setting moved on its panel comes to the page', { skip }, () => {
  const { ctx, send, m, syx, mem } = boot(), d = V.init();
  d[F.MODE] = 5; send(V.sendAll.build(d, ctx)); m.out = [];
  for (const k of [0x47, 0x47]) { m.press(k, 80); m.ms(100); } // the cursor, then +1 twice
  const got = syx().map((x) => x.raw).filter((b) => F.parseChange(b)?.group !== undefined);
  let next = d;
  for (const b of got) next = V.receive(b, next, ctx) ?? next;
  assert.ok(got.length);
  assert.equal(next[F.MODE], mem('voice')[F.MODE]);
});

test('SY99 OS: its display shows the page\'s texts', { skip, timeout: 900000 }, () => {
  const { ctx, send, m } = boot(), d = V.init(), plain = (s) => s.toLowerCase().replace(/[ =]/g, ''), KEYS = [0x22, 0x25, 0x26, 0x27, 0x28, 0x29, 0x2a, 0x2b, 0x2c, 0x2d];
  const page = (no) => { m.press(0x1b, 60); for (const c of String(no)) m.press(KEYS[c], 30); m.press(0x24, 120); assert.ok(m.screen()[0].trimEnd().endsWith(String(no)), `page ${no}: ${m.screen()[0]}`); return plain(m.screen().slice(1).join('|')); };
  d[F.MODE] = 8; for (const at of [F.afmAt(0) + F.FILTER, F.awmAt(1) + F.AWM_FILTER]) d[at] = d[at + 25] = 1;
  send(V.sendAll.build(d, ctx)); m.ms(300); m.press(5, 300);
  // [page, keys, what stands before the value there]
  const PAGES = [[202, 'volume', 'totalvoicevolume'], [203, 'e1_det', 'element1afm'], [204, 'e2_shift', 'element2awm'], [208, 'e1_out'], [209, 'random', 'randompitchdepth'], [235, 'a1_1wave', 'waveform'], [235, 'a1_1det', 'detune'], [235, 'a1_1ph', 'initphase'], [241, 'a1_1lev', 'op1outputlevel'],
    [244, 'a1_lwave', 'wave'], [244, 'a1_lspd', 'speed'], [244, 'a1_lpm', 'pmoddepth'], [245, 'a1_swave', 'wave'], [245, 'a1_smode', 'mode'], [245, 'a1_stime', 'time'], [246, 'a1_prng', 'pegrange'], [246, 'a1_prs', 'ratescaling'], [247, 'a1_pl0', 'l0'],
    [249, 'a1_f1cut', 'filter1lpf'], [249, 'a1_res', 'resonance'], [250, 'a1_f1bp1', 'bp1'], [252, 'a1_f1r1', 'r1'], [253, 'a1_f1l0', 'l0'], [257, 'w2_wave', 'prset1'], [257, 'w2_tune', 'frequencyfine'], [258, 'w2_arr', 'rr']];
  const SHORT = { 'group 1': 'grp1', 'group 2': 'grp2', '1 + 2': 'both', '1/2 octave': '1/2oct', '1 octave': '1oct', '2 octaves': '2oct', '8 octaves': '8oct' };
  let n = 0;
  for (const [no, key, before = ''] of PAGES) {
    const p = by(V, key), keep = readParam(d, p);
    assert.ok(p, key);
    for (const x of [0, 0.35, 0.7, 1]) {
      const v = view(p, d, ctx), { min, max } = paramRange(v), value = v.options ? v.options[Math.round(x * (v.options.length - 1))][0] : Math.round(min + x * (max - min));
      const t = String(v.options ? v.options.find(([y]) => y === value)[1] : formatParam(v, value));
      writeShown(d, p, value, ctx); send(V.sendParam(p, value, d, ctx)); m.ms(60);
      const seen = page(no), want = before + plain(SHORT[t] ?? (v.min < 0 && /^\d/.test(t) ? `+${t}` : t));
      assert.ok(seen.includes(want), `${key} ${v.label}: "${t}" on the page, ${seen}`); n++;
    }
    writeShown(d, p, keep, ctx); send(V.sendParam(p, keep, d, ctx));
  }
  // both effects: every type, every parameter, three values
  const names = [214, 215], bad = [];
  for (let t = 0; t < 63; t++) {
    const slot = 1 + (t & 1), type = by(V, `fx${slot}type`);
    writeShown(d, type, t, ctx); send(V.sendParam(type, t, d, ctx)); m.ms(300);
    for (const x of [0, 0.4, 1]) {
      const want = [];
      for (let i = 1; i <= 10; i++) {
        const p = by(V, `fx${slot}p${i}`), v = view(p, d, ctx); if (v.hidden) continue;
        const { min, max } = paramRange(v), value = v.options ? v.options[Math.round(x * (v.options.length - 1))][0] : Math.round(min + x * (max - min));
        writeShown(d, p, value, ctx); send(V.sendParam(p, value, d, ctx));
        want.push([i, v.label, String(v.options ? v.options.find(([y]) => y === value)[1] : formatParam(v, value))]);
      }
      m.ms(400);
      const seen = names.map((no) => page(no + 2 * (slot - 1))).join('|').split('|');
      for (const [i, label, text] of want) { const row = seen.find((r) => r.startsWith(`${String(i).padStart(2, '0')}:`))?.replace(/-0(\d+db)$/, '-$1'); if (/^\d{4}\.\d ms$/.test(text) && row?.endsWith('timems')) continue; // too wide for the unit's display, which leaves it empty
        if (!row?.endsWith(plain(text)) && !row?.endsWith(`${plain(text)}ec`)) bad.push(`type ${t + 1} ${label}: "${text}" on the page, ${row}`); n++; }
    }
  }
  assert.deepEqual(bad, []);
  assert.ok(n > 1400, String(n));
});
