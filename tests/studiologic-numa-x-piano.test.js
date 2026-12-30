// Numa X Piano: the editor's messages in the simulated unit and, where the update file is here, in the unit's own panel program 3.0.3
// (tools/studiologic/numax_emu.py): what it keeps, what it tells its sound processor, what it sends and shows itself.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import def, { request, toMessage, fromMessage, MODELS } from '../js/devices/defs/studiologic-numa-x-piano.js';
import { CCS, STICK1, STICK2, TOUCH, PEDALS, KNOB, TIMES, DELAYS, REVERBS } from '../js/devices/defs/studiologic-numa-x-lists.js';

const T = def._test, { R, P, F, FX_A, FX_B } = T, [program, favorite, unit] = def.objects, C = 15, ctx = { channel: C };
let seed = 7; const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 65536) % n; };
const pick = (p) => (p.options ? p.options[rnd(p.options.length)][0] : p.min + rnd(p.max - p.min + 1)), put = (d, p, v) => { if (p.set) p.set(d, v); else d[p.offset] = v; };
const random = (keep = () => false) => { const d = T.init(); for (const p of P) if (!keep(p)) put(d, p, pick(p)); return d; };
const shown = (p, d) => !p.dynamic?.(d, ctx)?.hidden;

test('programs and Favorites: message, file, list, damaged and foreign messages', () => {
  const d = random(), m = toMessage('program', 131, d); assert.equal(m.length, 314); assert.deepEqual([m[10], m[11]], [1, 3]); assert.deepEqual([...fromMessage(m).data], [...d]); assert.ok(def.recognise(m)); assert.match(def.describe(m), /program P132/);
  assert.deepEqual([...program.fromSyx(program.toSyx(d, ctx))], [...d]); const bad = [...m]; bad[50] ^= 1; assert.equal(fromMessage(bad), null); assert.ok(def.neverSend(bad));
  for (const p of P) { const v = pick(p); put(d, p, v); assert.equal(p.get ? p.get(d) : d[p.offset], v, p.key); } assert.ok(d.every((b) => b < 128));
  const f = T.initFavorite(); F[2].set(f, 249); assert.equal(F[2].get(f), 249); assert.equal(F[3].get(f), 255); const g = toMessage('favorite', 15, f); assert.equal(g.length, 86); assert.equal(def.neverSend(g), null);
  const over = [...g]; over[11] = 16; over[84] ^= 15 ^ 16; assert.equal(fromMessage(over), null); assert.ok(def.neverSend(over), 'a Favorite above 16 goes over other memory of the unit');
  for (const x of [[0xf0, 0, 0x20, 0x1a, 0, 13, 1, 3, 2, 0, 0, 15, 0xf7], [0xf0, 0x7e, 0, 7, 1, 0, 0xf7], [0xf0, 0x7e, 0, 0x7b, 0, 0xf7], [0xf0, 0, 1, 2, 0x1a, 0x78, 0xf7]]) assert.ok(def.neverSend(x)); assert.equal(def.neverSend(request('program', 249)), null); assert.ok(def.neverSend(request('program', 250)));
  const raw = d.map(() => 127); const c = T.check(raw); for (const p of P) { const v = p.get ? p.get(c) : c[p.offset]; assert.ok(p.options ? p.options.some(([x]) => x === v) : v >= p.min && v <= p.max, p.key); }
  assert.equal(def.rewriteOnSend(toMessage('program', 3, d, MODELS[1]), ctx)[0][5], MODELS[0]);
});
test('demo unit: read, store, live controls', async () => {
  const sim = def.simulate(), ask = async (bytes) => sim.handle(bytes)[0], api = { ctx: { channel: C, data: {} }, g: { client: { request: async (b, o) => { const r = await ask(b); if (!r || !o.match(null, r)) throw new Error('no answer'); return { raw: r }; } } } };
  const a = await program.slots.fetch(api, 0, 200); assert.match(T.nameOf(a), /^DEMO/); const d = random(); program.slots.store(0, 200, api.ctx, d).forEach((m) => sim.handle(m)); assert.ok(await program.slots.stored(api, 0, 200, d));
  assert.equal(T.nameOf(await favorite.slots.fetch(api, 0, 1)), 'DEMO LIST 2'); program.slots.recall(0, 200, ctx).forEach((m) => sim.handle(m)); assert.deepEqual([...sim.state.sound], [...d]);
});
test('library form: there and back, splits, four zones', () => {
  const d = random(), c = program.toCommon(d); assert.deepEqual([...program.fromCommon(c, null).data], [...T.check(Uint8Array.from(d))]);
  const e = T.init(); for (const z of [0, 1]) { e[R.status + z] = 1; e[R.bank + z] = 3 * z; e[R.sound + z] = 2; } e[R.split] = 1; e[R.point] = 60; e[R.side + 1] = 0; const x = program.toCommon(e); delete x.extra; const r = program.fromCommon(x, null).data;
  assert.deepEqual([r[R.bank + 1], r[R.sound + 1], r[R.high + 1], r[R.low]], [3, 2, 59, 60]);
});

const TOOL = fileURLToPath(new URL('../tools/studiologic/numax_emu.py', import.meta.url)), FILE = [new URL('../re/docs_found/Studiologic/Numa X Piano/X-PIANO_FW_UPDATE_3.0.3.bin', import.meta.url), 'file:///Z:/MIDIMaster/re/docs_found/Studiologic/Numa%20X%20Piano/X-PIANO_FW_UPDATE_3.0.3.bin'].map((u) => fileURLToPath(u)).find((f) => existsSync(f));
const skip = !(FILE && existsSync(TOOL) && spawnSync('python', ['-I', '-c', 'import unicorn']).status === 0) && 'the update file, the tool or Python with unicorn is not here';
const run = (jobs) => { const r = spawnSync('python', ['-I', TOOL, FILE], { input: JSON.stringify(jobs), encoding: 'utf8', maxBuffer: 1 << 28, env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } }); assert.equal(r.status, 0, r.stderr.slice(-1500)); return JSON.parse(r.stdout); };
const START = { op: 'load', fresh: true, record: [...T.init()] }; // the memory of the emulator is empty: a program of our own first
const LIVE = P.filter((p) => p.live), NOT_KEPT = /\.(pan|mono|legato|zoom([5-9]|1\d))$/; // (these go through to the sound processor)

test('program 3.0.3: stores a program and a Favorite byte for byte and sends them back', { skip, timeout: 280000 }, () => {
  const jobs = [], want = [];
  for (let i = 0; i < 12; i++) { const n = [0, 1, 127, 128, 249][i] ?? rnd(250), d = random(); jobs.push({ op: 'midi', data: [toMessage('program', n, d)] }, { op: 'nv', at: 384 * n, n: 300 }, { op: 'midi', data: [request('program', n)] }); want.push(['program', n, d]); }
  for (const n of [0, 7, 15]) { const f = T.initFavorite(); F.forEach((p) => p.set(f, pick(p))); jobs.push({ op: 'midi', data: [toMessage('favorite', n, f)] }, { op: 'nv', at: 0x1d100 + 128 * n, n: 16 }, { op: 'midi', data: [request('favorite', n)] }); want.push(['favorite', n, f]); }
  jobs.push({ op: 'midi', data: [request('program', 0, MODELS[1])] });
  const r = run(jobs); want.forEach(([kind, n, d], i) => {
    assert.deepEqual(r[3 * i + 1].nv, [...d].slice(0, r[3 * i + 1].nv.length), `${kind} ${n}`); assert.deepEqual(r[3 * i + 2].sent, [[1, toMessage(kind, n, d)]]); assert.deepEqual([...fromMessage(r[3 * i + 2].sent[0][1]).data], [...d]);
    if (kind === 'program' && !n) assert.deepEqual(r[3 * i].record.map((b) => b & 127), [...d], 'the program that plays is loaded again');
  });
  assert.deepEqual(r.at(-1).sent, [], 'another model number: no answer');
});
test('program 3.0.3: Send all and each live control give the unit the values of the page', { skip, timeout: 280000 }, () => {
  const jobs = [], want = [], all = [];
  for (let i = 0; i < 40; i++) { const d = random(); for (let z = 0; z < 4; z++) if (i % 4 < 3) { d[R.midi + z] = 0; if (i % 2) d[R.status + z] = 1; } jobs.push(START, { op: 'midi', data: T.live(d, C) }); all.push(d); }
  for (let i = 0; i < 14; i++) {
    const d = random((p) => /\.midi$/.test(p.key)); for (let z = 0; z < 4; z++) d[R.status + z] = 1; jobs.push({ op: 'load', record: [...d] });
    for (const p of LIVE) { if (/\.status$/.test(p.key) || !shown(p, d)) continue; put(d, p, pick(p)); jobs.push({ op: 'midi', data: program.sendParam(p, 0, d, ctx) }); want.push([jobs.length - 1, p, Uint8Array.from(d)]); }
  }
  const r = run(jobs), kept = (p, d) => (p.key.startsWith('delay.') || p.key.startsWith('reverb.') ? true : p.section === 'common' || d[R.status + +p.section[1] - 1] > 0);
  const like = (p, d, rec, why) => {
    if (NOT_KEPT.test(p.key)) return; const z = +p.section[1] - 1, v = p.offset === undefined ? p.get(d) : d[p.offset], got = p.offset === undefined ? p.get(rec) : rec[p.offset];
    const off = p.key.startsWith('delay.type') ? !d[R.delayOn] || !v : p.key === 'reverb.type' ? !d[R.reverbOn] || !v : /\.a\.(type|p\d)$/.test(p.key) ? !d[R.aOn + z] || !d[R.aType + z] : /\.b\.(type|p\d)$/.test(p.key) ? !d[R.bOn + z] || !d[R.bType + z] : /delaySend$/.test(p.key) ? !d[R.delayTo + z] : /reverbSend$/.test(p.key) ? !d[R.reverbTo + z] : /\.(delay|reverb)To$/.test(p.key) && !d[(p.key.includes('delay') ? R.delaySend : R.reverbSend) + z];
    const on = p.key === 'delay.on' ? d[R.delayType] && v : p.key === 'reverb.on' ? d[R.reverbType] && v : /\.a\.on$/.test(p.key) ? d[R.aType + z] && v : /\.b\.on$/.test(p.key) ? d[R.bType + z] && v : v;
    if (!off && !(p.key === 'delay.on' && !on)) assert.equal(got, /\.on$/.test(p.key) ? +!!on : v, `${why}: ${p.key}`);
  };
  all.forEach((d, i) => { for (const p of LIVE) if (shown(p, d) && kept(p, d) && !/\.level$/.test(p.key)) like(p, d, r[2 * i + 1].record, 'Send all'); });
  for (const [at, p, d] of want) like(p, d, r[at].record, 'control');
});
test('program 3.0.3: the sound processor hears the same from the live controls as from the stored program', { skip, timeout: 280000 }, () => {
  const jobs = [], ds = []; for (let i = 0; i < 24; i++) { const d = random((p) => /\.(midi)$/.test(p.key)); for (let z = 0; z < 4; z++) { d[R.status + z] = 1; d[R.sound + z] = rnd(20); } d[R.bank + (i % 4)] = 5; ds.push(d); jobs.push({ op: 'load', fresh: true, record: [...d] }, START, { op: 'midi', data: T.live(d, C) }); }
  const r = run(jobs), last = (sent) => { const s = {}; for (const [port, b] of sent) if (port === 16 && (b[0] >> 4) !== 15) s[b[0] >> 4 === 12 ? `${b[0]}` : `${b[0]}:${b[1]}`] = b.at(-1); return s; };
  ds.forEach((d, i) => { const a = last(r[3 * i].sent), b = last([...r[3 * i + 1].sent, ...r[3 * i + 2].sent]); for (let z = 0; z < 4; z++) for (const k of [`${0xc0 + z}`, `${0xb0 + z}:32`, ...T.zoomOf(d[R.bank + z]).flatMap(([, , c]) => (c === 111 ? [111, 110] : c === 5 ? [5, 65] : [c])).map((c) => `${0xb0 + z}:${c}`), ...(d[R.bank + z] === 5 ? [`${0xb0 + z}:126`] : [])]) assert.equal(b[k], a[k], `zone ${z + 1} ${k} bank ${d[R.bank + z]}`); });
  // Legato: when it loads a program, 3.0.3 looks at Mono instead of Legato (0801AAE4h). The page sends what the panel sends (0801A942h).
  for (const f of [0, 1, 2, 3]) { const d = T.init(); d[R.bank] = 5; d[R.mono] = f; const q = T.live(d, C).filter((m) => m[0] === 0xb0 && m[1] === 68).at(-1); assert.equal(q[2], f === 1 ? 65 : 1); }
});
test('program 3.0.3: the names of the lists are the texts of its display', { skip, timeout: 280000 }, () => {
  const seq = (n) => Array.from({ length: n }, (_, i) => i), jobs = [], check = [], show = (routine, args, at, values, fn, set = []) => { jobs.push({ op: 'show', routine, args, at, values, set }); check.push(fn); };
  const text = (s) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const list = (l) => (t, v) => { const want = l[v], got = t[0]; const m = /^CC (\d+)/.exec(want); if (m) { assert.match(got, new RegExp(`^CC ${m[1]} `)); return; } assert.equal(text(got), text(want.replace('As global', 'GLOBAL').replace(/control (\d)/, 'P$1')), want); };
  [[5, R.touch, TOUCH], [6, R.stick1x, STICK1], [7, R.stick1y, STICK1], [8, R.stick2, STICK2], [9, R.pedal, PEDALS], [10, R.pedal + 4, PEDALS], [11, R.pedal + 8, PEDALS], ...seq(4).map((i) => [12 + i, R.knob + 4 * i, KNOB])].forEach(([i, at, l]) => show('08023bcc', [i], at, seq(l.length), list(l)));
  show('08023bcc', [0], R.status, [0, 1, 2], (t, v) => assert.equal(t[0], ['OFF', 'ON', 'MUTE'][v])); show('08023bcc', [3], R.octave, [61, 64, 67], (t, v) => assert.equal(+t[0], v - 64)); show('08023bcc', [4], R.transpose, [53, 64, 75], (t, v) => assert.equal(+t[0], v - 64));
  const near = { RESONANCE: 'RES', THRESHOLD: 'THD', ENVELOPE: 'ENV', LOWPASS: 'LPF', HIGHPASS: 'HPF', FEEDBACK: 'FBK', WIDTH: 'WIDE', AMFEEDBACK: 'AMFBK' }, CATH = (s) => text(s).replace('CATHEDRAL', 'CATH');
  [[0, R.aType, FX_A], [1, R.bType, FX_B]].forEach(([k, at, l]) => show('08021cb4', [k], at, seq(l.length), (t, v) => { assert.equal(text(t[0]), text(l[v][0])); if (v) assert.equal(text(t[1]), near[text(l[v][2][0])] ?? text(l[v][2][0]), l[v][0]); }));
  show('0801f71c', [0], R.delayType, [0, 1, 2], (t, v) => assert.equal(text(t[0]), text(DELAYS[v]))); show('0801f71c', [1], R.reverbType, seq(11), (t, v) => assert.equal(text(t[0]), CATH(REVERBS[v])));
  show('0802691c', [0, 0], R.delayP, seq(128), (t, v) => assert.equal(`${t[0]} ${t[1].trim()}`, TIMES[v].replace(/^(\d+) BPM (.*)$/, '$1 BPM $2')));
  show('0801eda0', [0], R.point, [36, 60, 96], (t, v) => assert.equal(t[0], P.find((p) => p.key === 'point').format(v)), [[R.split, 1], [R.side, 1]]);
  [[0, 0, ['Tone', 'Strings resonance', 'Duplex', 'Staccato']], [1, 0, ['Gain', 'Offset', 'Tines', 'Preamp']], [2, 0, ['Cutoff', 'Resonance', 'A.Attack', 'A.Release']], [5, 3, ['F.Attack', 'F.Decay', 'F.Sustain', 'F.Release']], [5, 5, ['Mono', 'Glide', 'Legato', 'Velocity']]].forEach(([bank, page, l]) => show('080164cc', [page], R.bank, [bank], (t) => l.forEach((n) => assert.ok(t.some((x) => text(x) === text(n).replace('STRINGSRESONANCE', 'STRINGSRES')), n))));
  const r = run(jobs); r.forEach((x, i) => x.text.forEach((t, k) => check[i](t, jobs[i].values[k]))); assert.equal(CCS.length, 108);
});
test('program 3.0.3: a control turned on the panel moves the page', { skip, timeout: 280000 }, () => {
  const jobs = [], d0 = T.init(); for (let z = 0; z < 4; z++) d0[R.status + z] = 1; jobs.push({ op: 'load', record: [...d0] });
  for (let z = 0; z < 4; z++) { for (let i = 0; i < 4; i++) jobs.push({ op: 'turn', what: 'zoom', zone: z, item: i, step: 1 + i }); jobs.push({ op: 'turn', what: 'zone', zone: z, item: 1, step: -3 }); }
  const r = run(jobs); let d = Uint8Array.from(d0), seen = 0;
  r.slice(1).forEach((x) => { for (const [port, b] of x.sent) if (port === 1 && b[0] === (0xb0 | C)) { const n = program.receive(b, d, ctx); if (n) { d = n; seen++; } } for (let a = R.level; a < R.level + 4; a++) assert.equal(d[a], x.record[a]); for (let z = 0; z < 4; z++) for (let i = 0; i < 4; i++) assert.equal(d[R.zoom + 12 * z + i], x.record[R.zoom + 12 * z + i]); });
  assert.equal(seen, 20); const u = unit.receive([0xb0 | C, 122, 0], unit.init(), ctx); assert.equal(u[2], 0);
});
