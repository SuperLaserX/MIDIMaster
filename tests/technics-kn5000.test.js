// The Technics SX-KN5000 editor without the unit: its messages, its settings, its demo unit and its translator.
// What the unit's own program does with the messages: technics-kn5000-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T, liveMessages, buttonMessage } from '../js/devices/defs/technics-kn5000.js';
import * as D from '../js/devices/defs/technics-kn5000-data.js';
import * as P from '../js/devices/defs/technics-kn5000-params.js';
import * as I from '../js/devices/defs/technics-kn5000-init.js';
import * as S from '../js/devices/defs/technics-kn5000-sound.js';
import * as K from '../js/devices/defs/technics-kn5000-tracks.js';
import { unit, setBank, stepBank, bankIn, bankMessages } from '../js/devices/defs/technics-kn5000-banks.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { smfNotes } from '../js/core/midi/smf.js';
import { installFakeDom } from './helpers/fakedom.js';

const view = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d, {}) } : p);
const live = (key) => T.LIVE.find((p) => p.key === key);

test('KN5000: messages have the frame and the checksum of the unit', () => {
  const m = D.write(D.A(0, 0, 2), [7]);
  assert.deepEqual([...m.slice(0, 15)], [0xf0, 0x50, 0x2c, 1, 0x28, 0x12, 0, 0, 2, 0, 0, 1, 0, 7, 0]); assert.equal(m.slice(1, -1).reduce((s, v) => s + v, 0) & 127, 0);
  assert.deepEqual([...D.parse(m).data], [7]); const bad = m.slice(); bad[12] ^= 1; assert.equal(D.parse(bad), null); assert.ok(def.isOwn(m));
  assert.ok(!def.isOwn(Uint8Array.of(0xf0, 0x50, 0x2c, 4, 0, 0x11, 0xf7)), 'not the message of another model');
});

test('KN5000: the sections have the places of the unit', () => {
  assert.deepEqual([0x78, 0, 0x19, 0x44, 0x48, 0x61, 0x99, 0x80, 0x17, 0x98, 0x93, 0xd7, 0x9a].map((s) => D.place(s)), [0x22, 0x36, 0x28c, 0x2a6, 0x2da, 0x2f4, 0x3b0, 0x3d0, 0x3e2, 0x416, 0x436, 0x5fe, 0x624]);
  assert.equal(D.STORE, 76976); assert.equal(D.memoryAt(1) - D.memoryAt(0), 960);
  const p = I.initPanel(), m = D.panelToMemory(p); assert.equal(m.length, 960); assert.ok(D.isMemory(m)); assert.deepEqual([...m.slice(-2)], [255, 255]); assert.deepEqual(D.memoryToPanel(m, p), p);
});

test('KN5000: a dump is cut as the unit cuts it, and comes back', () => {
  const a = Uint8Array.from({ length: D.PANEL }, (_, i) => i & 255), b = Uint8Array.from({ length: D.STORE }, (_, i) => (i * 7) & 255), msgs = T.performanceMessages(a, b);
  assert.deepEqual(msgs.slice(0, 4).map((m) => m.length), [7, 255, 256, 256]); const back = T.performanceIn(msgs); assert.deepEqual(back.panel, a); assert.deepEqual(back.store, b);
  assert.equal(T.performanceIn(msgs.slice(0, -4)).store, null, 'a dump cut short is not used');
});

test('KN5000: every setting reads, writes and shows, and touches only its own bytes', () => {
  for (const [name, list, d0] of [['panel', P.PANEL, I.initPanel()], ['memory', P.MEMORY, I.initMemory()]]) {
    assert.equal(new Set(list.map((p) => p.key)).size, list.length, `${name}: a key twice`); const used = new Map();
    for (const p0 of list) {
      const p = view(p0, d0); if (p.hidden) continue; const now = readParam(d0, p), values = p.options ? p.options.map(([v]) => v) : [p.min, p.max];
      assert.ok(p.options ? values.includes(now) : now >= p.min && now <= p.max, `${name} ${p.key}: ${now}`);
      const bits = new Uint8Array(d0.length); for (const v of [...values.slice(0, 40), values.at(-1)]) { const d = d0.slice(); writeParam(d, p, v); assert.equal(readParam(d, { ...p, options: view(p0, d).options ?? p.options }), v, `${name} ${p.key} ${v}`); d.forEach((x, i) => { bits[i] |= x ^ d0[i]; }); }
      bits.forEach((b, i) => { if (!b) return; assert.equal((used.get(i) ?? 0) & b, 0, `${name} ${p.key}: byte ${i} is also in another setting`); used.set(i, (used.get(i) ?? 0) | b); });
    }
  }
});

test('KN5000: every effect type has its settings inside the block', () => {
  for (const [t, { name, settings }] of Object.entries(D.FX)) { assert.ok(name && settings.length, t); assert.equal(new Set(settings.map((s) => s.label)).size, settings.length, `${name}: a name twice`); for (const s of settings) { assert.ok(s.at > 0 && s.at + s.len <= 22, `${name} ${s.label}`); if (s.options) assert.ok(s.options.length > 1); else assert.ok(Number.isFinite(s.min) && s.max > s.min); } }
  assert.equal(D.FX[0x58].settings[2].options[0][1], '-6.0 dB'); assert.equal(D.SOUNDS.length, D.soundText.size); assert.equal(new Set(D.RHYTHMS.map(([v]) => v)).size, D.RHYTHMS.length);
});

test('KN5000: live settings go as their own message, the others do not', () => {
  const d = I.initPanel(), one = (key, v) => { const m = T.panel.sendParam(live(key), v, d, {}).map((x) => D.parse(x)); assert.equal(m.length, 1); return [m[0].addr, ...m[0].data]; };
  assert.deepEqual(one('tune', -12), [0, 244]); assert.deepEqual(one('rhythm', 0x6002), [D.A(10, 0, 0), 0x60, 2]); assert.deepEqual(one('reverbOn', 1), [D.A(1, 0, 0x10), 127]); assert.deepEqual(one('illusionOn', 1), [D.A(1, 0, 0x30), 1]);
  assert.equal(T.panel.sendParam(P.PANEL.find((p) => p.key === 'right1Volume'), 5, d, {}), null);
  const all = liveMessages(d).map((m) => D.parse(m).addr); assert.equal(all.length, T.LIVE.length - 2); assert.ok(!all.includes(D.A(0, 0, 0x10)), 'a panel memory is not recalled'); assert.ok(all.indexOf(D.A(1, 0, 0x21)) < all.indexOf(D.A(0, 0, 0)));
  assert.deepEqual([...D.parse(buttonMessage(0x0e, 2)).data], [2]);
});

test('KN5000: the demo unit answers as the unit does, and the editor reads it', async () => {
  const sim = def.simulate(), g = { objectData: {}, setObjectData(k, d) { this.objectData[k] = d; }, emit() {} }, api = { g, request: async (b, match, dec) => { const r = sim.handle(Uint8Array.from(b)); assert.ok(r === null || Array.isArray(r)); const m = r?.find(match); if (!m) throw new Error('no reply'); return dec(m); } };
  for (const [key, v] of [['tune', 20], ['transpose', 0], ['rhythm', 0x5a03], ['vocalOn', 0], ['mic', 9], ['octave', 0x34], ['reverbOn', 0], ['arranger', 1]]) { for (const m of T.panel.sendParam(live(key), v)) sim.handle(m); assert.equal(readParam(sim.state.panel, live(key)), v, key); }
  const d = await T.panel.fetch(api); for (const p of T.READABLE) assert.equal(readParam(d, p), readParam(sim.state.panel, p), p.key);
  const got = T.performanceIn(sim.handle(D.ask(D.AT.panel, D.PANEL))); assert.deepEqual(got.panel, sim.state.panel); assert.deepEqual(got.store, sim.state.store);
  T.unit.store = got.store; T.unit.g = g; const m = await T.memory.slots.fetch(api, 'pm', 12); assert.equal(T.memory.name(m), D.nameOf(got.store, D.memoryAt(12) + 2)); assert.equal(T.memory.slots.slotLabel('pm', 12), '2-5');
  const again = m.slice(); D.putName(again, 'New', 2); T.memory.actions[0].run({ data: again }); assert.equal(T.memory.slots.names()[12], 'New');
  for (const x of T.performanceMessages(d, T.unit.store)) sim.handle(x); assert.deepEqual(sim.state.store, T.unit.store);
  const r = sim.handle(T.memory.slots.recall('pm', 12)[0]); assert.equal(r[0][2], 0x25); assert.equal(D.nameOf(sim.state.panel, D.NAME_AT), 'New');
});

test('KN5000: files', () => {
  const p = I.initPanel(), s = I.initStore(), all = T.performanceMessages(p, s), items = def.libraryItems(all); assert.equal(items.length, 81); assert.equal(items[9].label, '2-1');
  assert.equal(def.tidySend(all).length, all.length); assert.match(def.sendQuestion(all), /all 80 panel memories/); assert.equal(def.gapAfter(all[0]), 400); assert.deepEqual([...def.answer(all[0])], [...D.GO_ON]);
  assert.equal(def.tidySend(items[3].msgs).length, liveMessages(p).length, 'a panel alone goes as its live settings'); assert.ok(def.skipOnSend(D.bulkMessages([{ addr: D.A(0x30, 0, 0), data: new Uint8Array(16) }])[1])); assert.equal(def.skipOnSend(all[1]), null);
  const m = I.initMemory(); D.putName(m, 'Kept', 2); assert.deepEqual(T.memory.fromSyx(split(T.memory.toSyx(m))), m); assert.deepEqual(T.panel.fromSyx(split(T.panel.toSyx(p))), p);
});
const split = (b) => { const o = []; let s = 0; b.forEach((v, i) => { if (v === 0xf0) s = i; if (v === 0xf7) o.push(b.slice(s, i + 1)); }); return o; };

test('KN5000: panels and panel memories to and from the common format', () => {
  const p = I.initPanel(); D.putName(p, 'Mine', D.NAME_AT); assert.deepEqual(T.panel.fromCommon(T.panel.toCommon(p)).data, p);
  const c = T.memory.toCommon(D.panelToMemory(p)); assert.equal(c.name, 'Mine'); assert.deepEqual(D.nameOf(T.panel.fromCommon(c, p).data, D.NAME_AT), 'Mine'); delete c.extra;
  c.parts[1].level = 0.5; c.parts[1].transpose = -5; const back = T.memory.fromCommon(c).data, get = (k) => readParam(back, P.MEMORY.find((x) => x.key === k)); assert.equal(get('right2Volume'), 64); assert.equal(get('right2Shift'), 59); assert.equal(D.nameOf(back, 2), 'Mine');
});

/** Every setting of a list on data `d0`: reads back what it writes, and leaves the bits of the others alone. */
function checkList(name, list, d0) {
  assert.equal(new Set(list.map((p) => p.key)).size, list.length, `${name}: a key twice`); const used = new Map(); let seen = 0;
  for (const p0 of list) {
    const p = view(p0, d0); if (p.hidden) continue; seen++; const now = readParam(d0, p), values = p.options ? p.options.map(([v]) => v) : [p.min, p.max];
    assert.ok(p.options ? values.includes(now) : now >= p.min && now <= p.max, `${name} ${p.key}: ${now}`);
    const bits = new Uint8Array(d0.length); for (const v of [...values.slice(0, 40), values.at(-1)]) { const d = d0.slice(); writeParam(d, p, v); assert.equal(readParam(d, { ...p, options: view(p0, d).options ?? p.options }), v, `${name} ${p.key} ${v}`); if (!p.set) d.forEach((x, i) => { bits[i] |= x ^ d0[i]; }); }
    bits.forEach((b, i) => { if (!b) return; assert.equal((used.get(i) ?? 0) & b, 0, `${name} ${p.key}: byte ${i} is also in another setting`); used.set(i, (used.get(i) ?? 0) | b); });
  }
  return seen;
}
test('KN5000: every setting of a user sound, the kit and a drum sound, in every filter mode and effect type', () => {
  for (let mode = 0; mode < 6; mode++) { const d = S.initSound(), k = S.initDrum(); for (let t = 0; t < 4; t++) { d[102 + 81 * t + 54] = 0x60 | mode; if (mode === 5) d[102 + 81 * t + 80] = 2; } for (const o of [31, 52]) { k[o] = 0x60 | mode; if (mode === 5) k[o + 5] = 2; } k[13] |= mode & 1 ? 32 : 0; const a = checkList(`sound, filter ${mode}`, S.SOUND, d), b = checkList(`drum, filter ${mode}`, S.DRUM, k); assert.ok(a > 380 && b > 40, `${a} ${b}`); }
  const type = S.SOUND.find((p) => p.key === 'digType'); S.DIGITAL.forEach((name, i) => { const d = S.initSound(); writeParam(d, type, i ? 0 : 1); writeParam(d, type, i); assert.ok(d[93] & 0x40, 'the output stays'); checkList(name, S.SOUND.filter((p) => p.section === 'effect'), d); });
  assert.equal(checkList('kit', S.KIT, S.initKit()), S.KIT.length);
});

test('KN5000: the sound memory has the places and the check word of the unit', () => {
  const b = S.initBank(); assert.equal(b.length, 29354); assert.deepEqual([S.soundAt(1), S.kitAt(), S.drumAt(0), S.drumAt(127) + 80], [486, 0x4980, 0x4aa7, 0x72a7]); let s = 0; for (let i = 16; i < 0x4980; i += 2) s += b[i] | (b[i + 1] << 8); assert.equal(((s & 0xffff) + (b[0x72a8] | (b[0x72a9] << 8))) & 0xffff, 0xffff);
  const m = bankMessages('sounds', b); assert.equal(m.filter((x) => [0x2d, 0x7e].includes(x[2]) && x.length > 5).length, 236); assert.deepEqual([...m[2].slice(6, 12)], [0x38, 0, 0x10, 0, 0x5a, 0x50]); assert.deepEqual(bankIn('sounds', m), b); assert.equal(bankIn('sounds', m.slice(0, -4)), null);
  assert.equal(def.gapAfter(m[2]), 150); assert.equal(def.gapAfter(m[9]), 150); assert.equal(def.gapAfter(m.at(-2)), 0); assert.match(def.sendQuestion(m), /40 user sounds/); assert.equal(def.skipOnSend(m[2]), null);
  assert.equal(D.SOUNDS.filter(([, n]) => /^Memory/.test(n)).length, 40); assert.match(D.soundText.get(148 << 8), /^Memory B 1 /);
});

test('KN5000: user sounds, kit and drum sounds: the copy, files and the library', async () => {
  const sim = def.simulate(), g = { objectData: {}, setObjectData(k, d) { this.objectData[k] = d; }, emit() {} }; setBank(g, 'sounds', bankIn('sounds', sim.handle(K.askBank('sounds')))); const api = { g };
  const d = await T.sound.slots.fetch(api, 'b', 2); assert.equal(T.sound.name(d), 'Demo Sound 23'); assert.equal(T.sound.slots.slotLabel('b', 2), 'B 3'); assert.equal(T.sound.slots.names('a')[4], 'Demo Sound 5');
  const x = d.slice(); D.putName(x, 'Changed', 0); T.sound.actions[0].run({ g, data: x }); assert.equal(T.sound.slots.names('b')[2], 'Changed'); assert.deepEqual(unit.sounds, S.sealBank(unit.sounds.slice())); stepBank(g, 'sounds', true); assert.equal(T.sound.slots.names('b')[2], 'Demo Sound 23'); stepBank(g, 'sounds', false);
  T.drum.target.set(40); const dr = await T.drum.fetch(api); assert.equal(T.drum.name(dr), 'Demo Drum 40'); for (const [o, data] of [[T.sound, x], [T.kit, S.initKit()], [T.drum, dr]]) { const f = split(o.toSyx(data)); assert.deepEqual(o.fromSyx(f), data); assert.ok(def.skipOnSend(f[0])); assert.equal(def.libraryItems(f)[0].object, o.key); }
  const items = def.libraryItems(bankMessages('sounds', unit.sounds)); assert.equal(items.length, 169); assert.equal(items[22].label, 'Memory B 3'); assert.equal(items[22].name, 'Changed'); assert.equal(items.at(-1).label, 'Drum G8');
  for (const m of bankMessages('sounds', unit.sounds)) sim.handle(m); assert.deepEqual(sim.state.banks.sounds, unit.sounds);
});

test('KN5000: user sounds to and from the common format', () => {
  const d = S.initSound(); D.putName(d, 'Mine', 0); const c = T.sound.toCommon(d); assert.deepEqual(T.sound.fromCommon(c).data, d); delete c.extra; c.filter = { type: 'hpf', slope: 24, cutoff: 0.5, resonance: 0.4 }; c.osc = [{ wave: 'saw', level: 1 }, { wave: 'square', level: 0.5, coarse: -12 }];
  const { data, report } = T.sound.fromCommon(c), get = (k) => readParam(data, S.SOUND.find((p) => p.key === k)); assert.deepEqual([get('t1FMode'), get('t1Reso'), get('tone2On'), get('t2Shift'), get('tone3On')], [4, 2, 1, -12, 0]); assert.ok(report.dropped.some((x) => /waveforms/.test(x)));
  for (const o of [T.kit, T.drum]) { const x = o.init(); D.putName(x, 'Kept', 0, 13); assert.deepEqual(o.fromCommon(o.toCommon(x)).data, x); }
});

test('KN5000: tracks: events, beats and blocks', () => {
  const list = [{ tick: 0, note: 60, vel: 100, gate: 90 }, { tick: 95, note: 61, vel: 1, gate: 200 }, { tick: 96, ctl: 0xd2, value: 0x2000 }, { tick: 500, ctl: 0xd1, value: 7 }], b = K.buildTrack(list.map((e) => K.fromItem('sequencer', e)), 8);
  assert.deepEqual([...b], [0x98, 0, 60, 100, 90, 0, 0x98, 95, 61, 1, 8, 2, 0x81, 0xd2, 0, 0, 64, 0x81, 0x81, 0x81, 0x81, 0xd1, 20, 7, 0x81, 0x81, 0x81]); const p = K.parseTrack('sequencer', b); assert.equal(p.beats, 8); assert.deepEqual(p.events.map(K.toItem).map(({ st: _s, ...e }) => e), list);
  assert.deepEqual([...K.fromItem('msp', { tick: 0, note: 64, vel: 90, gate: 96, sev: 0, minor: 17 }).bytes], [0x91, 0, 64, 90, 0, 1, 0, 17]); assert.equal(K.parseTrack('sequencer', Uint8Array.of(0xe0, 0, 0)), null); assert.equal(K.parseTrack('sequencer', Uint8Array.of(0x98, 0, 60)), null);
  const long = K.buildTrack(Array.from({ length: 300 }, (_, i) => K.fromItem('sequencer', { tick: 24 * i, note: 40 + (i % 40), vel: 90, gate: 20 })), 80), s0 = K.initSequencer(), s = K.withTracks(s0, (n, t) => (n === 3 && t === 5 ? { bytes: long, end: 0x82 } : undefined));
  assert.deepEqual(K.songOf(s, 3).tracks[5].stream, { bytes: long, end: 0x82 }); assert.equal(K.songOf(s, 3).tracks[4].used, false); const used = 2 + Math.ceil((long.length + 1) / 251), w = (o) => s[o] | (s[o + 1] << 8); assert.equal(s.length, 0x5800 + 256 * used); for (const o of [0, 0x800, 0x5000]) { assert.equal(w(o + 0xaf), used + 1); assert.equal(w(o + 0xb1), 1240 - used); } assert.equal(w(0x4e), 16 * used);
  assert.deepEqual(bankIn('sequencer', bankMessages('sequencer', s)), s); assert.deepEqual(K.withTracks(s, (n, t) => (n === 3 && t === 5 ? null : undefined)), s0); assert.equal(K.withTracks(s, () => ({ bytes: new Uint8Array(2600).fill(0x81), end: 0x82 })), null, 'too long');
});

test('KN5000: settings in a track have the names of the Panel page', () => {
  const show = (b) => K.settingsIn(Uint8Array.from(b)).map(({ p, value }) => `${p.label} ${p.options ? p.options.find(([v]) => v === value)?.[1] : value}`); assert.deepEqual(show([0xb4, 0, 0x1a, 4, 2, 0x7f]), ['Bend range of track 1 2']); assert.deepEqual(show([0xb1, 0, 0x48, 3, 0x68, 7]), ['Mode Off']);
  for (const p of K.TRACK_SETTINGS) { const v = p.options ? p.options.at(-1)[0] : p.max, b = K.newSetting(p, v), [x] = K.settingsIn(b); assert.equal(x?.p.key, p.key, p.key); assert.equal(x.value, v, p.key); assert.ok(b.subarray(1).every((y) => y < 128), p.key); const v2 = p.options ? p.options[0][0] : p.min; assert.equal(K.settingsIn(K.withSetting(b, x, v2))[0].value, v2, p.key); }
  assert.equal(K.tempoOf(K.newTempo(300)), 300);
});

test('KN5000: patterns and pads', () => {
  let c = K.initComposer(); assert.equal(c.length, 44032); assert.deepEqual(bankIn('composer', bankMessages('composer', c)), c); const one = K.buildTrack(Array.from({ length: 64 }, (_, i) => K.fromItem('composer', { tick: 24 * i, note: 48, vel: 90, gate: 20, minor: 17 })), 16);
  c = K.withPattern(c, 11, 4, { bytes: one, end: 0x83 }); assert.deepEqual(K.patternTrack(c, 11, 4).stream.bytes, one); assert.equal(K.PATTERNS[11], 'C  Variation 4'); assert.equal(K.PATTERNS[12], 'A  Intro 1'); assert.equal(c[0x1400 + 256 * 150] & 128, 128, 'the second block of the track'); assert.equal(K.patternBeats(c, 11), 16);
  const [M, SIG] = K.PATTERN_SETTINGS; let d = K.fitPattern(K.patternSetting(c, 11, M, 2), 11); assert.equal(K.patternTrack(d, 11, 4).parsed.beats, 8); assert.equal(K.patternTrack(d, 11, 4).parsed.events.length, 32); d = K.fitPattern(K.patternSetting(d, 11, SIG, 6), 11); assert.equal(K.patternTrack(d, 11, 0).parsed.beats, 6);
  let m = K.initMsp(); m = K.withPad(m, 7, { bytes: one, end: 0x83 }); assert.deepEqual(K.padTrack(m, 7).stream.bytes, one); assert.deepEqual(K.padTrack(m, 0).parsed.events, []); assert.deepEqual(bankIn('msp', bankMessages('msp', m)), m); assert.deepEqual(K.withPad(m, 7, null), K.initMsp());
});

test('KN5000: the pages Sequencer, Composer and MSP change the copy', () => {
  const undo = installFakeDom(); try {
    const sim = def.simulate(), g = { connected: false, objectData: {}, setObjectData() {}, emit(_n, k) { this.f?.(k); }, on(_n, f) { this.f = f; return () => { this.f = null; }; }, error(e) { throw e; } };
    for (const [key, page] of [['sequencer', T.sequencerPage], ['composer', T.composerPage], ['msp', T.mspPage]]) {
      const root = document.createElement('div'), v = page(root, g); assert.match(root.textContent, /not read yet/); setBank(g, key, bankIn(key, sim.handle(K.askBank(key)))); assert.doesNotMatch(root.textContent, /not read yet/); if (key === 'composer') { unit.part = 1; g.emit('', key); }
      const press = (t) => { const all = []; (function walk(n) { if (n.tagName === 'BUTTON') all.push(n); for (const c of n.childNodes ?? []) walk(c); })(root); const b = all.find((x) => x.textContent.includes(t)); assert.ok(b, t); return b.onclick ? b.onclick() : b.click(); }, count = () => ({ sequencer: () => K.songOf(unit.sequencer, 0).tracks[0].parsed, composer: () => K.patternTrack(unit.composer, 0, 1).parsed, msp: () => K.padTrack(unit.msp, 0).parsed })[key]().events.length, was = count();
      press('Add note'); assert.equal(count(), was + 1, key); press('Add controller'); assert.equal(count(), was + 2); if (key === 'sequencer') { press('Add setting'); assert.equal(count(), was + 3); assert.match(root.textContent, /Tempo/); press('Undo'); } press('Undo'); press('Undo'); assert.equal(count(), was); press('Redo'); assert.equal(count(), was + 1); v.destroy();
    }
    assert.ok(smfNotes(K.songFile(unit.sequencer, 0)).length >= 64);
  } finally { undo?.(); }
});
