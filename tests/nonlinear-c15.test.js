// Nonlinear Labs C15: texts, sounds, files, the link and the session against a made-up instrument, and the shared model. The program of the C15 itself:
// nonlinear-c15-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { Emitter } from '../js/core/emitter.js';
import { formatParam, parseParam, readParam, writeShown } from '../js/core/model/memmap.js';
import def from '../js/devices/defs/nonlinear-labs-c15.js';
import * as S from '../js/devices/defs/nonlinear-c15-sound.js';
import * as P from '../js/devices/defs/nonlinear-c15-params.js';
import * as N from '../js/devices/defs/nonlinear-c15-settings.js';
import * as F from '../js/devices/defs/nonlinear-c15-files.js';
import { textOf, valueOf } from '../js/devices/defs/nonlinear-c15-texts.js';
import { act, linkOf, plan, readNews, cleanHost, unpackText, C15Link } from '../js/devices/defs/nonlinear-c15-link.js';
import { Unit } from '../js/devices/defs/nonlinear-c15-unit.js';
import { C15Sim, demoSounds, demoSound } from '../js/devices/defs/nonlinear-c15-sim.js';
import { toCommon, fromCommon } from '../js/devices/defs/nonlinear-c15-translate.js';

const par = (k) => { const p = P.PARAMS.find((x) => x.key === k); assert.ok(p, k); return p; }, view = (d, p) => ({ ...p, ...(p.dynamic?.(d, {}) ?? {}) }), shows = (d, k) => formatParam(view(d, par(k)), readParam(d, par(k))), set = (d, k, v) => writeShown(d, par(k), v, {}), at = (id) => S.at(id), same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const equal = (a, b) => assert.deepEqual(S.PARAMS.flatMap((p, i) => (S.get(a, i) === S.get(b, i) && S.source(a, i) === S.source(b, i) && S.amount(a, i) === S.amount(b, i) ? [] : [p.id])).concat(Array.from({ length: 19 }, (_, k) => k).filter((k) => S.field(a, k) !== S.field(b, k))), []), rest = (ms = 80) => new Promise((ok) => { setTimeout(ok, ms); });
class Editor extends Emitter {
  constructor() { super(); this.objectData = {}; this.kept = []; this.bad = []; this.entry = { id: 'nonlinear-labs-c15' }; this.host = { library: { put: async (x) => { this.kept.push(x); } } }; this.sim = new C15Sim(); linkOf(this, this.sim.options); this.u = Unit.of(this); }
  setObjectData(k, d) { this.objectData[k] = d; this.emit('object', k); } error(e, w) { this.bad.push(`${w}: ${e.message}`); }
}
const opened = async () => { const g = new Editor(); await g.u.connect(); return g; };

test('texts follow the rules that the program gives its clients', () => {
  const bad = []; for (const [scale, v, bip, want] of [ // worked out by hand from the rules
    [['line', -100, 100, '%', 1], -0.25, true, '-25.0 %'], [['line', -20, 130, 'st', 2], 0.5333, false, '60.00 st'], [['time'], 0, false, '0 ms'], [['time'], 0.005, false, '0.0565 ms'], [['time'], 0.4, false, '12.1 ms'], [['time'], 1, false, '16000 ms'], [['release'], 1, false, 'inf'], [['release'], 100 / 101, false, '16000 ms'],
    [['level'], 0, false, '-inf dB'], [['level'], 0.5, false, '0.00 dB'], [['level'], 1, false, '12.04 dB'], [['level'], 0.05, false, '-40.00 dB'], [['level'], 0.0005, false, '-120.0 dB'], [['offset'], 10 / 21, true, '100.0 ct'], [['offset'], -1, true, '-1200.0 ct'], [['decay'], 0, true, '0 ms'], [['decay'], -0.5, true, '-316 ms'], [['curve'], -0.5, true, '-25 %'], [['square', 10, 'Hz'], 0.5, false, '2.5 Hz'],
    [['note'], 0, false, 'C1'], [['note'], 1, false, 'C6'], [['legato'], 1, false, 'Env & Glide'], [['switch'], 1, false, 'On'],
  ]) { const t = textOf(scale, v, bip); if (t !== want) bad.push(`${scale} ${v}: ${t}, not ${want}`); }
  assert.deepEqual(bad, []); assert.equal(valueOf(['time'], '20000'), null); assert.equal(valueOf(['release'], 'inf'), 1); assert.ok(Math.abs(valueOf(['time'], '1.2 s') - valueOf(['time'], '1200 ms')) < 1e-12);
});
test('every control: reads, writes the same back without a change, takes its own text, and has a card', () => {
  assert.equal(new Set(P.PARAMS.map((p) => p.key)).size, P.PARAMS.length); assert.equal(P.PARAMS.length, 1 + S.PARAMS.length + 19);
  for (const d of demoSounds()) for (const p of P.PARAMS) {
    assert.ok(P.LAYOUT.some((l) => l.group === p.group)); const q = view(d, p), v = readParam(d, p), y = Uint8Array.from(d), t = formatParam(q, v); writeShown(y, p, v, {}); assert.ok(same(y, d), p.key); assert.doesNotMatch(String(t), /undefined|NaN|unlisted/, p.key);
    if (q.options) assert.ok(q.options.some((o) => o[0] === v), p.key); else { const back = parseParam(q, t); assert.equal(formatParam(q, back), t, `${p.key} ${t}`); } if (p.readOnly) continue;
    const to = q.options ? q.options.find((o) => o[0] !== v)[0] : q.min + Math.round((q.max - q.min) * (v > (q.min + q.max) / 2 ? 0.25 : 0.75)); writeShown(y, p, to, {}); assert.equal(readParam(y, p), to, p.key);
  }
});
test('macro controls move their targets, bipolar ones twice as far; split points are neighbours; a ribbon that stays moves one macro control', () => {
  const d = S.init(); for (const [id, a] of [['I-140', 0.5], ['I-56', 0.5]]) { S.setSource(d, at(id), 1); S.setAmount(d, at(id), a); } set(d, 'g243', 800); assert.ok(Math.abs(S.get(d, at('I-140')) - 0.65) < 1e-9); assert.ok(Math.abs(S.get(d, at('I-56')) - 0.3) < 1e-9); assert.match(view(d, par('a140')).help, /Macro A \+?60.0 st/);
  const s = S.convert(d, 1); set(s, 'a356', 20); assert.equal(shows(s, 'b356'), 'A2'); assert.equal(shows(s, 'a356'), 'G#2'); S.set(s, at('II-356'), 0.9); set(s, 'a356', 30); assert.equal(S.get(s, at('II-356')), 0.9, 'a sound with a gap keeps it'); set(d, 'g285', 500); set(d, 'g286', 250); assert.equal(readParam(d, par('g285')), 0); set(d, 'x11', 1); set(d, 'g285', 500); assert.equal(readParam(d, par('g286')), 250);
  assert.equal(shows(d, 'g284'), '50.0 %'); assert.equal(view(d, par('g284')).min, -1000); assert.equal(view(d, par('g289')).min, 0);
});
test('Single, Split and Layer: volumes, voices, the two chains of effects, and what is hidden', () => {
  const d = demoSound('X', { 'I-249': 5 / 23, 'Global-247': 0.4, 'Global-428': 0.3, 'II-223': 0.25, 'I-223': 0.75 }), s = S.convert(d, 1); assert.equal(shows(d, 'a249'), '6 voices'); assert.equal(shows(s, 'a249'), '6 voices'); assert.equal(view(s, par('a249')).options.length, 12); assert.equal(S.get(s, at('II-223')), 0.25); assert.equal(S.get(s, at('II-27')), 0.8);
  const back = S.convert(s, 0); for (const id of ['Global-247', 'Global-428', 'I-249', 'II-223', 'I-27']) assert.ok(Math.abs(S.get(back, at(id)) - S.get(d, at(id))) < 1e-9, id); assert.equal(S.nameOf(back), 'X'); assert.equal(view(d, par('b140')).hidden, true); assert.equal(view(d, par('b223')).hidden, undefined); assert.equal(view(s, par('b140')).hidden, undefined); assert.equal(view(S.convert(d, 2), par('b364')).hidden, true); assert.equal(view(s, par('g406')).label, 'Part Pan'); assert.equal(view(s, par('b362')).label, 'To FX II-I');
});
test('files: preset, bank and backup come back value for value, texts too; strange files are refused', async () => {
  const list = demoSounds().map((d, i) => S.withComment(S.withName(d, `A & <b> "${i}" \u00e9`), 'c < d')), b = S.readFile(S.writeBank({ name: 'My & bank', presets: list })); assert.equal(b.banks[0].name, 'My & bank'); assert.equal(b.banks[0].presets.length, 5);
  b.banks[0].presets.forEach((p, i) => { const d = p.read(); equal(d, list[i]); assert.equal(S.nameOf(d), S.nameOf(list[i])); assert.equal(S.commentOf(d), 'c < d'); assert.equal(S.typeOf(d), S.typeOf(list[i])); assert.equal(p.type, S.TYPES[S.typeOf(d)]); });
  const one = S.readFile(S.writePreset(list[1], 'u')); assert.equal(one.single, true); const old = S.writePreset(list[1], 'u').replace('version="17"', 'version="4"'); assert.match(S.readFile(old).why, /old system/); assert.match(S.readFile(old.replace('"4"', '"18"')).why, /newer/); for (const t of ['', '<a/>', '{}', '<bank>', '<?xml version="1.0"?><html>']) assert.equal(S.readFile(t), null, t);
  const x = await new C15Sim().fetch('http://x/presets/download-banks'), text = await x.text(), z = await unpackText(new Uint8Array(gzipSync(text))); assert.equal(z, text); assert.deepEqual(S.readFile(z).banks.map((q) => q.presets.length), [3, 2]);
  const bytes = new TextEncoder().encode(S.writeBank({ name: 'B', presets: list })); assert.deepEqual(F.identify(bytes, 'b.xml'), { name: 'B', notes: '5 presets' }); assert.equal(def.readFile('b.xml', bytes).length, 5); assert.equal(def.readFile('b.xml', Uint8Array.of(1, 2)), null);
});
test('files of older systems: values as the C15 changes them', () => {
  const d = S.init('Old'); S.set(d, at('I-303'), 0.5); S.setSource(d, at('I-303'), 2); S.setAmount(d, at('I-303'), 0.5); S.set(d, at('I-55'), 1); S.set(d, at('I-15'), 0.25); const xml = S.writePreset(d, 'u'), get = (v, id) => { const o = S.readFile(xml.replace('version="17"', `version="${v}"`)).banks[0].presets[0].read(); return [S.get(o, at(id)), S.amount(o, at(id))]; };
  assert.deepEqual(get(17, 'I-303'), [0.5, 0.5]); assert.deepEqual(get(16, 'I-303'), [0.75, 0.25]); assert.equal(get(12, 'I-55')[0], 1); assert.equal(get(11, 'I-55')[0], 0.525); assert.equal(get(13, 'I-15')[0], 0.25); assert.equal(get(12, 'I-15')[0], -0.25);
});
test('only known actions, inside their ranges; nothing that deletes, resets or updates', () => {
  assert.match(act.value(at('I-140'), 7), /value=1&/); assert.match(act.value(at('I-140'), -3), /value=0&/); assert.throws(() => act.source(at('I-364'), 1)); assert.throws(() => act.setting('Passphrase', 'x')); assert.throws(() => act.setting('WifiSetting', 'Disabled')); assert.throws(() => act.route(13, 0, 1)); assert.throws(() => act.load('../x')); assert.match(act.rename('a'.repeat(36), 'a&b=c'), /name=a%26b%3Dc&isOracle=0$/);
  assert.doesNotMatch(Object.values(act).join(' '), /delete|[^p]reset|factory|update|clear|wifi|passphrase/i); assert.equal(cleanHost(' http://192.168.8.2:8080/x '), '192.168.8.2'); for (const t of ['a b', 'c15.local', 'example.com', '8.8.8.8', '172.32.0.1', '127.0.0.1', '192.168.8', '192.168.8.256', '192.168.8.2.example.com', '0300.0250.8.2', '']) assert.equal(cleanHost(t), '', t); for (const t of ['10.0.0.2', '172.16.0.9', '192.168.1.20']) assert.equal(cleanHost(t), t); assert.throws(() => act.tag('a'.repeat(36), 'pink')); assert.throws(() => act.bankNumber('a'.repeat(36), 0)); assert.equal(readNews('<x>').sound, null);
});
test('the link: one change is one action, a whole sound goes as one, both ways, and a late echo does not turn a knob back', async () => {
  const g = await opened(), { sim, u } = g; assert.deepEqual(g.bad, []); equal(g.objectData.sound, sim.d); assert.equal(S.nameOf(g.objectData.sound), 'Bright Pair'); assert.equal(u.L.info.version, '26.34 (demo)'); assert.deepEqual(u.L.banks.map((b) => [b.name, b.presets.length]), [['Demo bank', 3], ['Two parts', 2]]);
  let d = Uint8Array.from(g.objectData.sound); set(d, 'a140', 300); sim.log = []; g.setObjectData('sound', d); await rest(); assert.deepEqual(sim.log, ['/param-editor/set-param?id=I-140&value=0.25&isOracle=0']); d = Uint8Array.from(d); set(d, 'g243', 900); sim.log = []; g.setObjectData('sound', d); await rest(); assert.equal(sim.log.length, 1, 'the target follows by itself'); equal(sim.d, d);
  sim.edit([at('I-144')], (o) => S.set(o, at('I-144'), 0.77)); assert.equal(S.get(g.objectData.sound, at('I-144')), 0.77); d = Uint8Array.from(g.objectData.sound); set(d, 'a144', 100); g.setObjectData('sound', d); await rest(20); sim.say({ params: [at('I-144')] }); sim.d = S.set(sim.d, at('I-144'), 0.2); sim.say({ params: [at('I-144')] }); assert.equal(S.get(g.objectData.sound, at('I-144')), 0.1, 'while the knob moves'); await rest(700); assert.equal(S.get(g.objectData.sound, at('I-144')), 0.2, 'when it rests');
  sim.log = []; g.setObjectData('sound', demoSounds()[4]); await rest(); equal(sim.d, demoSounds()[4]); assert.deepEqual(sim.log, []); await u.convert(1); assert.equal(S.typeOf(g.objectData.sound), 1); assert.match(sim.log.at(-1), /convert-to-split\?voice-group=I&/); g.setObjectData('sound', S.withWords(g.objectData.sound, { macros: [['Air', 'x'], ['', ''], ['', ''], ['', ''], ['', ''], ['', '']] })); await rest(); assert.deepEqual(S.wordsOf(sim.d).macros[0], ['Air', 'x']); u.L.close(); assert.equal(u.live, false);
});
test('sources go out before macro controls, a mode before its value', () => {
  const a = S.init(), b = Uint8Array.from(a); S.setField(b, 7, 2); S.set(b, at('Global-254'), -0.5); S.moveMacro(b, 0, 0.7); const p = plan(a, b); assert.deepEqual(p.out.map((t) => t.replace(/&isOracle=0/, '').replace(/^.*\//, '')), ['set-pedal-mode?id=254&mode=return-to-center', 'set-param?id=Global-254&value=-0.5', 'set-param?id=Global-243&value=0.7']); assert.equal(plan(a, S.convert(a, 1)), null);
});
test('the memory: the old preset is kept before it is replaced, names go along', async () => {
  const g = await opened(), { u, sim } = g, b = u.L.banks[0]; g.setObjectData('sound', S.withName(Uint8Array.from(g.objectData.sound), 'My One')); await rest(); await u.overwrite(b.presets[2].uuid); assert.equal(sim.banks[0].presets.length, 3); assert.equal(S.nameOf(sim.banks[0].presets[2].d), 'My One'); assert.equal(g.kept.length, 1); assert.equal(S.nameOf(S.readFile(new TextDecoder().decode(g.kept[0].bytes)).banks[0].presets[0].read()), 'Soft Comb');
  await u.append(b.uuid); assert.equal(sim.banks[0].presets.length, 4); equal(sim.banks[0].presets[3].d, g.objectData.sound); await u.load(b.presets[0].uuid); assert.equal(S.nameOf(g.objectData.sound), 'Plain Sine'); await assert.rejects(u.overwrite('b'.repeat(36))); u.L.close();
});
test('presets move inside their bank only, a copy goes into another bank; colours, comments and numbers', async () => {
  const g = await opened(), { u, sim } = g, [one, two] = u.L.banks.map((b) => b.uuid), names = (k) => u.L.banks.find((b) => b.uuid === k).presets.map((p) => p.name), first = u.L.banks[0].presets[0].uuid;
  await u.move(first, 1); assert.deepEqual(names(one), ['Bright Pair', 'Plain Sine', 'Soft Comb']); await u.move(first, 1); await u.move(first, 1); assert.deepEqual(names(one), ['Bright Pair', 'Soft Comb', 'Plain Sine'], 'it stops at the end'); await u.move(first, -1); assert.deepEqual(names(one), ['Bright Pair', 'Plain Sine', 'Soft Comb']); assert.ok(sim.log.filter((t) => /move-preset/.test(t)).every((t) => { const q = new URLSearchParams(t.split('?')[1]); return u.findPreset(q.get('presetToMove')).b === u.findPreset(q.get('anchor')).b; }));
  await u.copy(first, two); assert.deepEqual(names(two), ['Two Rooms', 'Stack', 'Plain Sine']); assert.equal(names(one).length, 3); await assert.rejects(u.copy(first, 'c'.repeat(36))); sim.log = []; await u.edit(first, { name: 'Pure', comment: 'a & b', colour: 'blue' }); const p = u.findPreset(first).p; assert.deepEqual([p.name, p.comment, p.colour], ['Pure', 'a & b', 'blue']); assert.equal(sim.log.length, 3); sim.log = []; await u.edit(first, { name: 'Pure', comment: 'a & b', colour: 'blue' }); assert.deepEqual(sim.log, []);
  await u.editBank(two, { name: 'Pairs', comment: 'Both <parts>', order: 1 }); assert.deepEqual(u.L.banks.map((b) => [b.uuid, b.name, b.comment, b.order]), [[two, 'Pairs', 'Both <parts>', 1], [one, 'Demo bank', '', 2]]); const [b] = S.readFile(await u.L.bank(two)).banks; assert.equal(b.comment, 'Both <parts>'); u.L.close();
});
test('the network: nothing opens before Connect, then one address only; https says why', async () => {
  const urls = [], was = [globalThis.WebSocket, globalThis.fetch]; globalThis.WebSocket = class { constructor(u) { urls.push(u); setTimeout(() => this.onclose?.({}), 5); } close() {} send() {} }; globalThis.fetch = async (u) => { urls.push(u); throw new Error('no'); };
  try {
    const g = Object.assign(new Emitter(), { objectData: {}, bad: [], setObjectData(k, d) { this.objectData[k] = d; }, error(e) { this.bad.push(e.message); } }), u = Unit.of(g); def.status(g); await def.objects[0].fetch({ g }).catch(() => {}); await def.objects[1].fetch({ g }).catch(() => {}); def.objects[0].sendAll.build(S.init(), { data: g.objectData }); await rest(30); await assert.rejects(u.L.bank('a'.repeat(36))); await assert.rejects(u.L.load(S.init())); assert.deepEqual(urls, [], 'before Connect');
    await assert.rejects(u.connect('example.com')); await assert.rejects(u.connect('8.8.8.8')); assert.deepEqual(urls, []); await assert.rejects(u.connect('192.168.8.2')); await rest(60); assert.deepEqual(urls, ['ws://192.168.8.2:8080/ws/'], 'one try, one address');
    const l = new C15Link(null, { secure: true }); await assert.rejects(l.connect(), /desktop app/); assert.equal(l.state, 'unsupported'); assert.equal(urls.length, 1);
  } finally { [globalThis.WebSocket, globalThis.fetch] = was; }
});
test('a sound that was changed before the connection stays until Send or Read', async () => {
  const g = new Editor(), d = S.init('Mine'); g.setObjectData('sound', d); assert.equal(await g.u.connect(), true); assert.ok(same(g.objectData.sound, d)); g.sim.edit([at('I-140')], (o) => S.set(o, at('I-140'), 0.9)); assert.ok(same(g.objectData.sound, d)); await g.u.send(d); await rest(); equal(g.sim.d, d); assert.equal(S.nameOf(g.objectData.sound), 'Mine'); g.u.L.close();
});
test('settings: the words of the C15, one action each; as a file; the routing', async () => {
  const g = await opened(), set1 = (k, v) => { const d = Uint8Array.from(g.objectData.settings), p = N.PARAMS.find((x) => x.key === k); writeShown(d, p, v, {}); g.sim.log = []; g.setObjectData('settings', d); }; for (const p of N.PARAMS) { const v = readParam(g.objectData.settings, p); assert.doesNotMatch(String(formatParam(p, v)), /undefined|NaN/, p.key); }
  set1('NoteShift', -7); await rest(); assert.deepEqual(g.sim.log, ['/settings/set-setting?key=NoteShift&value=-7&isOracle=0']); set1('ReceiveChannel', 0); await rest(); assert.equal(g.sim.settings.get('ReceiveChannel'), 'None'); g.u.L.send(act.route(4, 1, false)); await rest(); assert.equal(N.routesOf(g.u.L.settings.get('RoutingSettings'))[4][1], false);
  const x = F.unpackSettings(F.packSettings(g.objectData.settings, N.routesOf(g.u.L.settings.get('RoutingSettings')))); assert.ok(same(x.d, g.objectData.settings)); assert.equal(x.routes[4][1], false); g.u.L.close();
});
test('the link says why it is not there', async () => {
  const l = new C15Link(null, { socket: () => { const ws = { close() {} }; setTimeout(() => ws.onclose?.({}), 5); return ws; }, secure: false }); await assert.rejects(l.connect('192.168.8.2'), /Wi-Fi network/); assert.equal(l.state, 'failed'); await assert.rejects(l.connect('a b'), /private network/); await assert.rejects(new C15Link(null, { secure: true }).connect(), /https/);
  const g = await opened(), sim = g.sim; sim.socket(); await rest(30); assert.equal(g.u.live, false); assert.match(g.u.L.why, /one page at a time/, 'another page took the connection');
});
test('the shared model: a sound comes back whole; another sound becomes two oscillators, filter and envelopes', () => {
  for (const d of demoSounds()) { const c = toCommon(d); assert.doesNotMatch(JSON.stringify(c), /null|NaN/); assert.ok(same(fromCommon(c).data, d)); }
  const { data: d, report } = fromCommon({ model: 1, kind: 'patch', name: 'Big Bass', voice: { mode: 'mono', portamento: { on: true, time: 0.3 } }, osc: [{ wave: 'saw', coarse: -12, level: 1 }, { wave: 'sine', coarse: 7, fine: 5, level: 0.5 }, { wave: 'noise', level: 0.2 }], filter: { type: 'lpf', cutoff: 0.4, resonance: 0.3, envDepth: 0.5, env: { attack: 0, decay: 0.4, sustain: 0.2, release: 0.1 } }, amp: { env: { attack: 0.1, decay: 0.5, sustain: 1, release: 0.2 } }, lfo: [{ wave: 'sine' }], effects: { reverb: { level: 0.3 } } });
  const c = toCommon(d); assert.equal(c.name, 'Big Bass'); assert.equal(c.voice.mode, 'mono'); assert.deepEqual(c.osc.map((o) => [o.wave, o.coarse, o.fine]), [['saw', -12, 0], ['sine', 7, 5]]); assert.equal(c.filter.type, 'lpf'); assert.ok(Math.abs(c.filter.envDepth - 0.5) < 1e-9); assert.ok(Math.abs(c.amp.env.attack - 0.1) < 1e-9); assert.ok(report.dropped.length >= 2);
});
test('the definition: pages, objects and what needs the connection', () => { assert.deepEqual(def.pages.map((p) => p.key), ['link', 'banks', 'macros', 'routes']); assert.deepEqual(def.objects.map((o) => o.key), ['sound', 'settings']); assert.ok(def.objects.every((o) => o.params.length && o.init().length)); });
