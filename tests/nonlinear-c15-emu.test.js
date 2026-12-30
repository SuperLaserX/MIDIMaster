// The C15 editor against the program of the C15 itself (c15-playground, 26.34) in our emulator (tools/c15/playground.py): the editor's own link talks to it. Every
// parameter, the sources, macro controls, conversion, presets, banks, files of older systems, backup, settings, routing, MIDI bank. Made-up sounds only. Skips
// without the unpacked system (re/c15, not in the repository) or the emulator. Some minutes.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { Emitter } from '../js/core/emitter.js';
import * as S from '../js/devices/defs/nonlinear-c15-sound.js';
import * as N from '../js/devices/defs/nonlinear-c15-settings.js';
import { act, linkOf, plan } from '../js/devices/defs/nonlinear-c15-link.js';
import { Unit } from '../js/devices/defs/nonlinear-c15-unit.js';
import { demoSounds } from '../js/devices/defs/nonlinear-c15-sim.js';

const DIR = fileURLToPath(process.env.MM_C15 ? new URL(process.env.MM_C15) : new URL('../re/c15', import.meta.url)), PY = process.env.MM_C15_TOOL ?? fileURLToPath(new URL('../tools/c15/playground.py', import.meta.url));
const there = ['fs/usr/local/bin/c15-playground', 'lib'].every((f) => existsSync(`${DIR}/${f}`)) && existsSync(PY) && spawnSync('python', ['-I', '-c', 'import unicorn']).status === 0, opt = { skip: there ? false : 'no unpacked system or emulator', timeout: 600000 };
/** The program, as a socket and a fetch for the editor's link. */
class Machine {
  constructor() {
    this.p = spawn('python', ['-B', '-I', PY, DIR], { stdio: ['pipe', 'pipe', 'inherit'] }); this.wait = []; this.sockets = new Map(); this.sent = []; this.ready = new Promise((ok) => { this.wait.push(ok); });
    createInterface({ input: this.p.stdout }).on('line', (l) => this.wait.shift()?.(JSON.parse(l))); this.p.on('exit', () => { this.over = true; });
  }
  ask(...q) { return new Promise((ok) => { this.wait.push(ok); this.p.stdin.write(`${JSON.stringify(q)}\n`); }); }
  async pump() { while (this.sockets.size && !this.over) { const l = await this.ask('run', 0.1); this.quiet = l.length ? 0 : (this.quiet ?? 0) + 1; for (const [n, t] of l) this.sockets.get(n)?.onmessage?.({ data: t }); } }
  socket() { const ws = { q: [], send: (t) => { this.sent.push(t); if (ws.n === undefined) ws.q.push(t); else this.ask('send', ws.n, t); }, close: () => this.sockets.delete(ws.n) }; this.ready.then(() => this.ask('open')).then((n) => { ws.n = n; this.sockets.set(n, ws); this.pump(); }); return ws; }
  async fetch(url, { method = 'GET', body = null } = {}) { const [head, b] = await this.ask('http', method, new URL(url).pathname + new URL(url).search, body); return new Response(Buffer.from(b, 'base64'), { status: Number(head.split(' ')[1]) }); }
}
class Editor extends Emitter { constructor() { super(); this.objectData = {}; this.kept = []; this.bad = []; this.entry = { id: 'nonlinear-labs-c15' }; this.host = { library: { put: async (x) => { this.kept.push(x); } } }; } setObjectData(k, d) { this.objectData[k] = d; this.emit('object', k); } error(e, w) { this.bad.push(`${w}: ${e.message}`); } }
const g = new Editor(), m = there ? new Machine() : null, tick = (ms) => new Promise((ok) => { setTimeout(ok, ms); }), rest = async () => { await u.L.pushing; m.quiet = 0; while (m.quiet < 5) await tick(20); await tick(600); }; /* the program has said everything */ let u = null; after(() => { u?.L.close(); m?.p.stdin.end(); });
/** Where two sounds are not the same. */
const differ = (a, b, d = 1e-9) => S.PARAMS.flatMap((p, i) => [['value', S.get], ['source', S.source], ['amount', S.amount]].filter(([w, f]) => (w === 'value' || p.mod) && Math.abs(f(a, i) - f(b, i)) > d).map(([w, f]) => `${p.id} ${w} ${f(a, i)} / ${f(b, i)}`)).concat(Array.from({ length: 19 }, (_, k) => k).filter((k) => Math.abs(S.field(a, k) - S.field(b, k)) > d).map((k) => `field ${k} ${S.field(a, k)} / ${S.field(b, k)}`));
/** A stored sound: pedals and ribbons keep the place that they have on the C15 when a sound is loaded, so their places are not compared. */
const PLACES = /^Global-(254|259|264|269|274|279|284|289) value/, kept = (a, b) => differ(a, b).filter((t) => !PLACES.test(t));
/** What the program holds, as its own file. */
const held = async () => { await u.L.pushing; await rest(); return S.readFile(await u.L.preset(u.L.now.preset)).banks[0].presets[0].read(); }, bankOf = async (uuid) => S.readFile(await u.L.bank(uuid)).banks[0];

test('connect: its first message is read whole; every parameter exists there', opt, async () => {
  await m.ready; const news = []; linkOf(g, { socket: () => m.socket(), fetch: (...a) => m.fetch(...a), secure: false }); u = Unit.of(g); u.L.on('sound', () => news.push(1)); await u.connect('192.168.8.2'); assert.equal(u.live, true); assert.match(u.L.info.version, /^26\.34/); assert.ok(g.objectData.sound); assert.deepEqual(g.bad, []);
  assert.equal([...u.L.settings.keys()].filter((k) => N.SETTING_KEYS.has(k)).length, N.SETTING_KEYS.size, 'every setting');
});
test('every single value, source and amount, and the fields of pedals, ribbons, bender and aftertouch', opt, async () => {
  await u.L.load(S.init('Start')); await rest(); u.readSound(); let n = 0; const ids = S.PARAMS.map((_, i) => i).filter((i) => !(S.PARAMS[i].part === 'II') && ![...S.MACRO_IDS].includes(S.PARAMS[i].part === 'Global' ? S.PARAMS[i].n : 0) && S.PARAMS[i].group[1] !== 'CS');
  for (let at = 0; at < ids.length; at += 8) { const d = Uint8Array.from(u.L.sound); for (const i of ids.slice(at, at + 8)) { const p = S.PARAMS[i], list = S.isList(p); S.turn(d, i, list ? 0.5 : p.lo < 0 ? -0.25 : 0.625); if (p.mod && p.n !== 356) { S.setSource(d, i, 1 + (n % 6)); S.setAmount(d, i, 0.125 * (n % 2 ? 1 : -1)); } n++; } const p = plan(u.L.sound, d); assert.ok(p, 'single actions'); await u.L.push(d); }
  await rest(); /* a ribbon that stays drops its other amounts: the last ones must have come back */ const d = Uint8Array.from(u.L.sound); for (let k = 0; k < 4; k++) { S.setField(d, k, k % 3 / 2); S.setField(d, 7 + k, k % 3); S.setField(d, 11 + k, k % 2); S.setField(d, 15 + k, 1 - k % 2); } S.setField(d, 4, 0.25); S.setField(d, 5, -0.5); S.setField(d, 6, 0.125); await u.L.push(d); await rest();
  const want = Uint8Array.from(u.L.sound); assert.deepEqual(differ(d, want).filter((t) => !/^(I-356|Global-(254|259|264|269|284|289|398|399|400|401|404|405|409|410|411|412)) /.test(t)), [], 'the program tells the same'); await u.append((u.L.send(act.newBank('Test')), await u.L.until(() => u.L.banks.find((b) => b.name === 'Test'))).uuid); assert.deepEqual(differ(want, await held()), [], 'its file has the same');
});
test('macro controls move their targets, sources move macro controls', opt, async () => {
  let d = S.init('Macros'); S.setSource(d, S.at('I-140'), 1); S.setAmount(d, S.at('I-140'), 0.5); S.setSource(d, S.at('I-56'), 1); S.setAmount(d, S.at('I-56'), -0.75); S.setSource(d, S.at('I-60'), 6); S.setAmount(d, S.at('I-60'), 1); S.set(d, S.at('Global-255'), 1); await u.send(d); await rest();
  d = Uint8Array.from(g.objectData.sound); S.moveMacro(d, 0, 0.9); S.moveMacro(d, 5, 0.1); m.sent.length = 0; await u.L.push(d); await rest(); assert.equal(m.sent.filter((t) => /set-/.test(t)).length, 2, 'only the macro controls go out'); assert.deepEqual(differ(d, u.L.sound), []);
  d = S.set(Uint8Array.from(d), S.at('Global-254'), 0.25); await u.L.push(d); await rest(); assert.ok(Math.abs(S.get(u.L.sound, S.at('Global-243')) - 0.25) < 0.75); assert.notEqual(S.get(u.L.sound, S.at('Global-243')), 0.9); assert.deepEqual(differ(g.objectData.sound, u.L.sound), []);
});
test('conversion here is the conversion of the C15', opt, async () => {
  const [one, two] = demoSounds(), bad = []; const part = S.withWords(Uint8Array.from(two), { name: 'Src' }); S.set(part, S.at('I-249'), 5 / 23); S.set(part, S.at('Global-247'), 0.4); S.set(part, S.at('I-364'), 1); S.set(part, S.at('I-360'), 0.1); S.set(part, S.at('Global-248'), 0.05); S.set(part, S.at('I-396'), 0.6); S.set(part, S.at('Global-428'), 0.3); S.set(part, S.at('II-223'), 0.4);
  for (const from of [one, part]) for (const type of [1, 2]) {
    await u.send(from); await rest(); const a = Uint8Array.from(u.L.sound); await u.convert(type); await rest(); const b = Uint8Array.from(u.L.sound); bad.push(...differ(S.convert(a, type), b, 5e-4).map((t) => `to ${S.TYPES[type]}: ${t}`)); assert.equal(S.typeOf(g.objectData.sound), type);
    const c = Uint8Array.from(b); S.set(c, S.at('II-140'), 0.33); S.set(c, S.at('II-358'), 0.45); S.set(c, S.at('I-358'), 0.35); S.set(c, S.at('II-249'), 3 / 11); S.set(c, S.at('I-354'), 0.3); S.set(c, S.at('I-362'), 0.2); S.set(c, S.at('II-360'), -0.2); S.set(c, S.at('I-395'), 1); await u.L.push(c); await rest(); const now = Uint8Array.from(u.L.sound);
    const other = 3 - type; await u.convert(other); await rest(); bad.push(...differ(S.convert(now, other), u.L.sound, 5e-4).map((t) => `${S.TYPES[type]} to ${S.TYPES[other]}: ${t}`)); await u.send(now); await rest();
    for (const keep of ['I', 'II']) { await u.send(one); await u.send(now); await rest(); const x = Uint8Array.from(u.L.sound); await u.convert(0, keep); await rest(); bad.push(...differ(S.convert(x, 0, keep), u.L.sound, 5e-4).map((t) => `${S.TYPES[type]} to Single ${keep}: ${t}`)); }
  }
  assert.deepEqual(bad, []);
});
test('presets: load, append with a name and a comment, overwrite keeps the old one, rename, a macro name, MIDI bank', opt, async () => {
  const [one, two, , four, five] = demoSounds(), bank = (u.L.send(act.newBank('Work & more')), await u.L.until(() => u.L.banks.find((b) => b.name === 'Work & more'))).uuid, now = () => u.L.banks.find((b) => b.uuid === bank), read = async (n) => (await bankOf(bank)).presets[n].read();
  for (const d of [one, two, four, five]) { g.setObjectData('sound', d); u.follow = true; await u.append(bank); } assert.deepEqual(now().presets.map((p) => p.name), [one, two, four, five].map(S.nameOf)); for (const [n, d] of [one, two, four, five].entries()) { const x = await read(n); assert.deepEqual(kept(x, d), [], S.nameOf(d)); assert.equal(S.typeOf(x), S.typeOf(d)); assert.equal(S.commentOf(x), S.commentOf(d)); }
  assert.deepEqual(S.wordsOf(await read(1)).macros[0], S.wordsOf(two).macros[0]); await u.load(now().presets[0].uuid); assert.equal(S.nameOf(g.objectData.sound), S.nameOf(one)); g.setObjectData('sound', S.withName(Uint8Array.from(two), 'New name')); await u.overwrite(now().presets[2].uuid); assert.deepEqual(kept(await read(2), two), []); assert.equal(now().presets[2].name, 'New name'); assert.equal(g.kept.length, 1); assert.deepEqual(kept(S.readFile(new TextDecoder().decode(g.kept[0].bytes)).banks[0].presets[0].read(), four), []);
  u.L.send(act.midiBank(bank)); await u.L.until(() => u.L.midiBank === bank); u.L.send(act.midiBank('')); await u.L.until(() => u.L.midiBank === ''); u.L.send(act.renameBank(bank, 'Again')); await u.L.until(() => now().name === 'Again');
  await u.load(now().presets[0].uuid); const was = S.get(u.L.sound, S.at('I-140')); await u.L.push(S.set(Uint8Array.from(u.L.sound), S.at('I-140'), 0.9)); await rest(); u.L.send(act.undo()); await rest(); assert.equal(S.get(u.L.sound, S.at('I-140')), was); u.L.send(act.redo()); await rest(); assert.equal(S.get(u.L.sound, S.at('I-140')), 0.9);
});
test('presets move inside a bank, copies go into another; names, comments, colours and numbers', opt, async () => {
  u.L.send(act.newBank('Other & one')); const other = (await u.L.until(() => u.L.banks.find((b) => b.name === 'Other & one'))).uuid, bank = u.L.banks.find((b) => b.presets.length > 2).uuid, now = (k) => u.L.banks.find((b) => b.uuid === k), ids = (k) => now(k).presets.map((p) => p.uuid), was = ids(bank);
  await u.move(was[0], 1); assert.deepEqual(ids(bank).slice(0, 3), [was[1], was[0], was[2]]); await u.move(was[2], -1); assert.deepEqual(ids(bank).slice(0, 3), [was[1], was[2], was[0]]); await u.move(was.at(-1), 1); assert.equal(ids(bank).length, was.length);
  const a = await u.copy(was[0], other), b = await u.copy(was[1], other); assert.deepEqual(ids(other), [a, b]); assert.equal(ids(bank).length, was.length); const src = await bankOf(bank), dst = await bankOf(other), one = (f, k, id) => f.presets[ids(k).indexOf(id)].read(); assert.deepEqual(kept(one(dst, other, a), one(src, bank, was[0])), []);
  await u.edit(a, { name: 'Copy <1>', comment: 'x & y', colour: 'orange' }); const p = u.findPreset(a).p; assert.deepEqual([p.name, p.comment, p.colour], ['Copy <1>', 'x & y', 'orange']); await u.edit(a, { name: 'Copy <1>', comment: '', colour: 'none' }); assert.equal(u.findPreset(a).p.colour, 'none');
  await u.editBank(other, { name: 'Edited', comment: 'Two & more', order: 1 }); assert.equal(u.L.banks[0].uuid, other); assert.deepEqual([now(other).name, now(other).comment], ['Edited', 'Two & more']); const f = await bankOf(other); assert.equal(f.comment, 'Two & more'); await u.L.sendBank(S.writeBank({ name: 'With words', comment: f.comment, presets: f.presets.map((x) => x.read()) }), 'x.xml'); assert.equal((await u.L.until(() => u.L.banks.find((x) => x.name === 'With words'), 30000)).comment, 'Two & more'); assert.deepEqual(g.bad, []);
});
test('files: a bank of the editor is taken whole; files of systems 6 to 16 become the same values here and there; the backup opens', opt, async () => {
  const d = Uint8Array.from(demoSounds()[1]), dual = S.convert(d, 1); for (const x of [d, dual]) S.PARAMS.forEach((p, i) => { if (S.isList(p) || p.part === 'Global' && p.group[1] !== 'Scale' || [249, 356].includes(p.n) || !S.used(p, S.typeOf(x))) return; S.set(x, i, p.lo < 0 ? -0.3 : 0.4); if (p.mod) { S.setSource(x, i, 1 + (i % 6)); S.setAmount(x, i, 0.2); } }); S.set(dual, S.at('I-249'), 3 / 11); S.set(dual, S.at('II-249'), 1); S.set(dual, S.at('I-356'), 0.4); S.set(dual, S.at('II-356'), 0.7); S.set(d, S.at('I-249'), 7 / 23);
  const send = async (xml) => { const n = u.L.banks.length; await u.L.sendBank(xml, 'x.xml'); return u.L.until(() => u.L.banks.length > n && u.L.banks.at(-1), 30000); }, xml = S.writeBank({ name: 'Sent', presets: [d, dual, demoSounds()[4]] }), b = await send(xml); assert.equal(b.name, 'Sent'); const back = await bankOf(b.uuid); for (const [i, x] of [d, dual, demoSounds()[4]].entries()) assert.deepEqual(differ(back.presets[i].read(), x), [], `preset ${i}`);
  const bad = []; for (const v of [16, 14, 13, 12, 11, 9, 8, 7, 6]) { const old = xml.replaceAll('version="17"', `version="${v}"`), at = await send(old), theirs = await bankOf(at.uuid), mine = S.readFile(old).banks[0]; theirs.presets.forEach((p, i) => bad.push(...differ(mine.presets[i].read(), p.read(), 1e-6).map((t) => `${v}: ${i}: ${t}`))); } assert.deepEqual(bad.slice(0, 40), []);
  const all = await u.L.backup(); assert.deepEqual([...all.bytes.slice(0, 2)], [0x1f, 0x8b]); assert.equal(S.readFile(all.text).banks.length, u.L.banks.length);
});
test('settings and routing are taken and told back', opt, async () => {
  const d = Uint8Array.from(g.objectData.settings), odd = []; for (const p of N.PARAMS) { if (p.key === 'AudioEngineConfig') continue; const v = p.options ? p.options.find((o) => o[0] !== p.get?.(d) && o[0] !== d[p.offset])[0] : Math.round((p.min + p.max * 3) / 4); if (p.set) p.set(d, v); else d[p.offset] = v; } g.setObjectData('settings', d); await rest();
  for (const k of N.SETTING_KEYS) { const mine = N.wordOf(d, k), t = u.L.settings.get(k); if (t !== mine && !(Math.abs(Number(t) - Number(mine)) < 1e-5)) odd.push(`${k}: ${mine}, the C15 ${t}`); } assert.deepEqual(odd, []); u.L.send(act.route(4, 1, false)); await rest(); assert.equal(N.routesOf(u.L.settings.get('RoutingSettings'))[4][1], false); assert.deepEqual(g.bad, []);
});
