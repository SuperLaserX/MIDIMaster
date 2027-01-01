// Yamaha SEQTRAK: patterns, songs, recordings and whole projects, with the simulated unit
// (docs/devices/yamaha-seqtrak.md). With the unit's own operating system: yamaha-seqtrak-patterns-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './helpers/fakedom.js';
import def from '../js/devices/defs/yamaha-seqtrak.js';
import * as C from '../js/devices/defs/yamaha-seqtrak-common.js';
import * as K from '../js/devices/defs/yamaha-seqtrak-contents.js';
import * as G from '../js/devices/defs/yamaha-seqtrak-tracks.js';
import { runFullDump, dumpEntries } from '../js/devices/generic/fulldump.js';
import { view as patternView } from '../js/devices/generic/views/groove-pattern.js';
import { groove, job, stateOf } from '../js/devices/defs/yamaha-seqtrak-groove.js';
import { audioFrom, copiesOf, putBackCopy, recordingsPage } from '../js/devices/defs/yamaha-seqtrak-page.js';
import { writeWav, parseWav } from '../js/core/wav.js';

installFakeDom();
const ctx = { deviceId: 0, channel: 7, data: {} }, bytes = (l) => Array.from(l);
function desk(answer = true) {
  const sim = def.simulate(), subs = new Set(), x = { sim, errors: [], sent: [], kept: [], asked: [] };
  const say = (m) => { x.sent.push([...m]); for (const r of sim.handle(m) ?? []) setImmediate(() => { for (const f of [...subs]) f(Uint8Array.from(r)); }); };
  const request = async (m, o) => { const got = sim.handle(Array.from(m)).map((r) => Uint8Array.from(r)); if (o.collect) { for (const r of got) o.collect(null, r); return got; } return { raw: got.find((r) => o.match(null, r)) }; };
  x.g = { entry: { id: 'yamaha-seqtrak', model: 'SEQTRAK' }, ctx, job: null, client: { hold: null, request }, emit() {}, on: () => () => {}, setBusy() {}, error: (e) => x.errors.push(e.message),
    host: { library: { put: async (e) => { x.kept.push({ created: 1000 + x.kept.length, ...e }); return x.kept.length; }, list: async () => [...x.kept] } }, transport: { send: say, on: (_e, f) => { subs.add(f); return () => subs.delete(f); } } };
  x.tell = (m) => { for (const f of [...subs]) f(Uint8Array.from(m)); };
  x.api = { g: x.g, ctx, confirm: async (...a) => { x.asked.push(a); return answer; }, send: say };
  return x;
}

test('eight-bit data in seven-bit messages', () => {
  for (const n of [0, 1, 6, 7, 8, 13, 14, 300]) {
    const b = Uint8Array.from({ length: n }, (_, i) => (i * 37 + 129) & 255), p = K.pack(b);
    assert.equal(p.length, K.packedSize(n)); assert.ok(p.every((v) => v < 128)); assert.deepEqual(bytes(K.unpack(p)), bytes(b));
  }
});

test('a pattern: hits, notes, locks, lengths, and what does not fit', () => {
  const p = G.newProject('Mine'), m = G.toModel(p, 2);
  assert.equal(m.length, 16 * G.STEP); assert.equal(m.events.length, 0); assert.equal(m.parts.length, 11);
  const events = [
    { part: 't0', tick: 0, note: 60, vel: 100, gate: 60, off: 0, repeats: 1, chance: 4 }, { part: 't0', tick: 250, note: 60, vel: 90, gate: 60, off: 0, repeats: 0, chance: 0 }, { part: 't0', tick: 240, ctl: 't0.2', value: 77 }, { part: 't0', tick: 240, ctl: 't0.21', value: 300 },
    { part: 't1', tick: 0, early: 20, note: 60, vel: 80, gate: 60, off: 0, repeats: 0, chance: 0 },
    { part: 't8', tick: 0, note: 48, vel: 100, off: 0, gate: 900, status: 0x91 }, { part: 't8', tick: 0, note: 52, vel: 100, off: 0, gate: 900, status: 0x91 }, { part: 't8', tick: 1919, note: 55, vel: 1, off: 0, gate: 5, status: 0x91 }, { part: 't10', tick: 33, note: 62, vel: 70, off: 0, gate: 100, status: 0x91 },
  ];
  const r = G.putModel(p, 2, { ...m, events }), back = G.toModel(G.openProject(G.closeProject(r.project)), 2);
  assert.deepEqual(r.report, []);
  const text = (l) => l.map((e) => JSON.stringify(Object.entries(e).sort())).sort();
  assert.deepEqual(text(back.events), text(events));
  assert.equal(r.project.tracks[2 * 0x4000 + 14 + 3], 60); // on the beat
  for (const n of [0, 1, 3]) assert.deepEqual(G.toModel(r.project, n).events, []);
  const twice = G.putModel(p, 0, { ...m, events: [{ part: 't0', tick: 0, note: 60, vel: 1 }, { part: 't0', tick: 20, note: 60, vel: 2 }] });
  assert.match(twice.report[0], /One hit for each step.*Kick/);
  // a longer pattern: every track of full length follows; a shorter one stays, unless a note is after its end
  const long = G.putModel(r.project, 2, { ...back, length: 64 * G.STEP }).project, a = G.toModel(long, 2);
  assert.deepEqual([...new Set(a.lengths)], [64]);
  const mixed = { ...a, lengths: a.lengths.map((n, t) => (t === 3 ? 16 : n)) };
  assert.equal(G.lengthsOf(mixed)[3], 16);
  assert.equal(G.lengthsOf({ ...mixed, events: [...mixed.events, { part: 't3', tick: 20 * G.STEP, note: 60, vel: 9 }] })[3], 21);
  // shorter, then longer again: the notes after the end stay in the unit and in the editor
  const short = G.toModel(G.putModel(r.project, 2, { ...back, length: 4 * G.STEP }).project, 2);
  assert.equal(short.events.some((e) => e.tick === 1919), false); assert.equal(short.tail.length, 1);
});

test('a song: scenes, their own patterns, mute, solo, length, loop', () => {
  const p = G.newProject('Mine'), song = { loop: 1, steps: [{ pattern: 1 }, { pattern: 2, t3: 5, t4: 'm', solo: 2, steps: 48 }] };
  const q = G.putSong(p, song), back = G.songModel(q);
  assert.deepEqual(bytes(q.song.slice(0, 12)), [0x53, 0x6f, 0x6e, 0x67, 0, 0, 0, 54, 1, 2, 0, 24]);
  assert.equal(back.loop, 1); assert.deepEqual([back.steps[0].pattern, back.steps[1].t3, back.steps[1].t4, back.steps[1].solo, back.steps[1].steps, back.steps[1].t5], [1, 5, 'm', 2, 48, '']);
  assert.ok(G.putSong(q, back).song.every((v, i) => v === q.song[i]));
  assert.throws(() => G.putSong(p, { loop: 0, steps: [] }), /1 to 16/);
  const s = G.scenePattern(G.putModel(p, 1, { ...G.toModel(p, 1), events: [{ part: 't0', tick: 0, note: 60, vel: 9 }] }).project, { pattern: 1, steps: 40 });
  assert.equal(s.length, 40 * G.STEP); assert.deepEqual(s.events.map((e) => e.tick / G.STEP), [0, 16, 32]);
});

test('the pages read a stored project, write one pattern and one song, and keep a copy', async () => {
  const x = desk(), p = await groove.patterns.read(x.api, 0, 0);
  assert.deepEqual(x.errors, []); assert.ok(p.events.length > 20); assert.match(p.name, /pattern 1$/);
  assert.equal(groove.patterns.open(x.api, 0, 1).length, 32 * G.STEP);
  assert.equal(groove.patterns.open(x.api, 1, 0), null);
  const lanes = groove.motion.controls(p, p.parts[3]); assert.ok(lanes.length > 10); assert.match(lanes.find((l) => l.key === 't3.2').label, /Reverb send/);
  assert.equal(new Set(lanes.map((l) => l.key)).size, lanes.length); for (const l of lanes) { assert.ok(l.max > l.min, l.label); if (l.format) assert.ok(String(l.format(l.min)).length); }
  const before = G.closeProject(stateOf(x.g).projects.get(0));
  const more = { ...p, events: [...p.events, { part: 't5', tick: 5 * G.STEP, note: 60, vel: 33, gate: 60 }] };
  assert.deepEqual(await groove.patterns.write(x.api, 0, 0, more), []); assert.equal(x.asked.length, 1);
  assert.equal(x.kept.length, 1); assert.deepEqual(bytes(K.projectPart(K.fromFile(x.kept[0].bytes)).slice(0, 5000)), bytes(before.slice(0, 5000)));
  assert.ok(G.toModel(G.openProject(x.sim.contents.projects[0]), 0).events.some((e) => e.part === 't5' && e.vel === 33));
  const song = await groove.songs.read(x.api, 0); assert.equal(song.steps.length, 3);
  await groove.songs.write(x.api, 0, { ...song, steps: song.steps.slice(0, 2) }); assert.equal(G.songModel(G.openProject(x.sim.contents.projects[0])).steps.length, 2);
  assert.equal(groove.songs.stepPattern(song.steps[2], groove.songs.pattern(x.api, 1)).length, 16 * G.STEP);
  // the mode is left each time, and nothing dangerous went out
  const modes = x.sent.map(C.parse).filter((m) => m?.kind === 'change' && m.at.join() === '1,16,1').map((m) => m.data[0]); assert.equal(modes.at(-1), 0); assert.equal(modes.filter((v) => v === 1).length, modes.filter((v) => v === 0).length);
  assert.ok(x.sent.every((m) => !C.blocked(m) || C.parse(m).at.join() === '1,48,0'));
  const no = desk(false); await groove.patterns.read(no.api, 0, 0); const n = no.sent.length;
  await assert.rejects(groove.patterns.write(no.api, 0, 0, more), (e) => e.cancelled); assert.equal(no.sent.length, n); assert.equal(x.g.client.hold, null);
  await assert.rejects(groove.patterns.read(x.api, 5, 0), /cancelled|empty|Stopped/);
});

test('a copy goes back from the Branch Library: by the list and by its own action', async () => {
  const x = desk(), p = await groove.patterns.read(x.api, 0, 0), first = bytes(x.sim.contents.projects[0]);
  await groove.patterns.write(x.api, 0, 0, { ...p, events: [] }); assert.notDeepEqual(bytes(x.sim.contents.projects[0]), first);
  x.kept.push({ name: 'A sound', kind: 'sysex', created: 1, bytes: Uint8Array.from([0xf0, 0x43, 0xf7]) });
  let fields = null; const form = (r) => async (_t, f) => { fields = f; return r; }, asked = [], confirm = async (...a) => { asked.push(a[1]); return true; };
  assert.equal((await copiesOf(x.g)).length, 1); assert.equal(await putBackCopy(x.g, { form: form(null), confirm }), false); assert.equal(asked.length, 0);
  assert.match(fields[0].options[0].label, /^Project 1 before a change, .*[KM]B$/);
  const n = x.sent.length; assert.equal(await putBackCopy(x.g, { form: form({ copy: '0', to: '' }), confirm: async () => false }), false); assert.equal(x.sent.length, n);
  assert.equal(await putBackCopy(x.g, { form: form({ copy: '0', to: '' }), confirm }), true);
  assert.match(asked[0], /over the stored project 1\?/); assert.deepEqual(bytes(x.sim.contents.projects[0]), first);
  assert.equal((await copiesOf(x.g)).length, 2); assert.equal((await copiesOf(x.g))[0].entry.created > 1000, true); // the changed one was kept too
  // the entry's own action, over another project; its kind is a file of the device
  const kind = def.files[0], entry = x.kept[0]; assert.equal(entry.kind, kind.kind); assert.equal(kind.identify(entry.bytes, 'a.syx').name, 'a'); assert.equal(kind.identify(Uint8Array.from([0xf0, 1, 0xf7]), 'b.syx'), null);
  await kind.actions[0].run({ g: x.g, form: form({ to: '1' }), confirm }, entry); assert.deepEqual(bytes(x.sim.contents.projects[1]), first);
  assert.deepEqual(x.errors, []);
});

test('what was read stays, and old data says so', async () => {
  const x = desk(), P = groove.patterns; await P.read(x.api, 0, 0, { auto: true });
  assert.match(P.age(x.api, 0).text, /^Read [^,]*$/); assert.equal(P.age(x.api, 1), null); assert.equal(await P.current(x.api), 0);
  // the device opened again: the copy is still there, but the unit may have changed
  const again = { ...x.g }, api = { ...x.api, g: again }; assert.ok(P.open(api, 0, 1)); assert.match(P.age(api, 0).text, /may be out of date/);
  // an empty project is asked for once; while the unit plays nothing is read by itself
  await assert.rejects(P.read(x.api, 6, 0, { auto: true }), (e) => /empty/.test(e.hint)); const n = x.sent.length;
  await assert.rejects(P.read(x.api, 6, 0, { auto: true }), (e) => /empty/.test(e.hint)); assert.equal(x.sent.length, n);
  x.sim.handle(C.change([1, 0x10, 0x20], [1], ctx)); await assert.rejects(P.read(x.api, 1, 0, { auto: true }), (e) => /plays/.test(e.hint)); assert.equal(x.sent.length, n);
  assert.ok(await P.read(x.api, 1, 0)); // asked for by the user
  // another project opened on the unit, and a state that may be a save
  let told = 0; const off = P.watch(again, () => { told++; }), say = (v) => { x.g.transport.send([0xb0, 0, 0]); for (const m of v) x.tell(C.change([1, 0x10, 0x18], [m], ctx)); };
  await P.read(x.api, 0, 0); assert.doesNotMatch(P.age(x.api, 0).text, /out of date/); say([1, 0]); assert.equal(told, 1); assert.doesNotMatch(P.age(x.api, 0).text, /out of date/);
  say([0x10, 0]); assert.equal(told, 1); assert.match(P.age(x.api, 0).text, /out of date/); off();
  assert.deepEqual(x.errors, []);
});

test('the Pattern page reads its project by itself, follows the unit, and mutes at once', async () => {
  const x = desk(), later = async (f) => { for (let i = 0; i < 4000 && !f(); i++) await new Promise((r) => { setImmediate(r); }); assert.ok(f(), String(f)); };
  const subs = new Map(); x.g.on = (k, f) => { if (!subs.has(k)) subs.set(k, new Set()); subs.get(k).add(f); return () => subs.get(k).delete(f); }; x.g.emit = (k, v) => { for (const f of [...subs.get(k) ?? []]) f(v); };
  Object.assign(x.g, { connected: true, def, objectData: {}, settings: {}, demo: false }); x.g.client.send = async (m) => { x.g.transport.send(Array.from(m)); }; x.g.client.sendNow = x.g.client.send;
  const root = document.createElement('div'), v = patternView(root, x.g, def), st = x.g.grooveState;
  await later(() => st.pattern.pattern?.events.length > 20 && !x.g.job); assert.equal(st.pattern.dirty, false);
  const words = () => root.findAll((e) => e.tagName === 'BUTTON').map((b) => b.textContent.trim()); assert.ok(words().includes('Read again'));
  // the unit opens project 2
  for (const m of [[0xb0, 0, 64], [0xb0, 32, 0], [0xc0, 1]]) for (const r of x.sim.handle(m)) x.tell(r);
  await later(() => st.pattern.bank === 1 && st.pattern.pattern?.events.length > 20 && !x.g.job);
  // Mute and Solo: no edit of the pattern; to the unit only while it plays
  const press = (label) => root.findAll((e) => e.tagName === 'BUTTON' && e.getAttribute('aria-label') === label)[0].dispatchEvent(new Event('click'));
  const mix = () => x.sent.map(C.parse).filter((m) => m?.kind === 'change' && m.at[0] === 0x30).map((m) => [...m.at, ...m.data].join());
  press('Mute Kick'); assert.equal(st.pattern.dirty, false); assert.deepEqual(mix(), []); assert.ok(st.pattern.mutes.has('t0'));
  st.preview.on = false; press('Solo Snare'); await later(() => mix().length === 2); assert.deepEqual(mix().sort(), ['48,64,104,2', '48,80,41,125']);
  press('Solo Snare'); press('Mute Kick'); await later(() => mix().length === 4); assert.deepEqual(mix().slice(2).sort(), ['48,64,104,0', '48,80,41,0']);
  // Solo and Mute of one track: one lamp at a time; without the Solo the mute is back, as on the unit
  const lit = (label) => root.findAll((e) => e.tagName === 'BUTTON' && e.getAttribute('aria-label') === label)[0].getAttribute('aria-pressed') === 'true';
  press('Mute Clap'); press('Solo Clap'); assert.deepEqual([lit('Solo Clap'), lit('Mute Clap')], [true, false]);
  press('Solo Clap'); assert.deepEqual([lit('Solo Clap'), lit('Mute Clap')], [false, true]); press('Mute Clap');
  press('Solo Clap'); press('Mute Clap'); assert.deepEqual([lit('Solo Clap'), lit('Mute Clap')], [false, true]); press('Mute Clap'); assert.equal(lit('Mute Clap'), false);
  x.tell(C.change([0x30, 0x52, 0x29], [0x7d], ctx)); assert.ok(st.pattern.mutes.has('t2')); // pressed on the unit
  // each track shows its own steps, and its length can be set: notes past it stay stored
  const pick = (label) => root.findAll((e) => e.tagName === 'SELECT' && e.getAttribute('aria-label') === label)[0], had = st.pattern.pattern, kicks = (p) => p.events.filter((e) => e.part === 't0').length;
  { const s = pick('Length of Kick'); s.value = String(8 * G.STEP); s.dispatchEvent(new Event('change')); }
  assert.equal(groove.patterns.partLength.get(st.pattern.pattern, 't0'), 8 * G.STEP); assert.equal(st.pattern.pattern.length, had.length); assert.ok(kicks(st.pattern.pattern) < kicks(had));
  { const s = pick('Length of Kick'); s.value = String(groove.patterns.partLength.get(had, 't0')); s.dispatchEvent(new Event('change')); }
  assert.equal(kicks(st.pattern.pattern), kicks(had)); assert.deepEqual(st.pattern.pattern.lengths, G.lengthsOf(had)); st.pattern.pattern = st.pattern.sent; st.pattern.dirty = false;
  // "Unit plays": the pattern chosen on the page goes to the unit, at once and before Start
  const picks = () => x.sent.map(C.parse).filter((m) => m?.kind === 'change' && m.at[0] === 0x30 && (m.at[2] === 15 || m.at[2] === 0x79)).map((m) => [...m.at, ...m.data].join());
  const list = () => root.findAll((e) => e.tagName === 'SELECT' && e.getAttribute('aria-label') === 'Pattern')[0], choose = (n) => { const s = list(); s.value = String(n); s.dispatchEvent(new Event('change')); };
  const play = () => root.findAll((e) => e.tagName === 'BUTTON' && e.textContent.trim() === 'Play')[0].dispatchEvent(new Event('click')), starts = () => x.sent.map(C.parse).filter((m) => m?.kind === 'change' && m.at.join() === '1,16,32').map((m) => m.data[0]);
  const source = root.findAll((e) => e.tagName === 'SELECT' && e.childNodes.some((o) => o.textContent === 'Unit plays'))[0]; source.value = 'unit'; source.dispatchEvent(new Event('change'));
  choose(2); await later(() => picks().length === 11); assert.deepEqual(picks(), C.TRACKS.map((_, t) => `48,${80 + t},15,2`)); assert.deepEqual(starts(), []);
  play(); await later(() => starts().length === 1); assert.equal(picks().length, 22); assert.deepEqual(starts(), [1]);
  choose(4); await later(() => picks().length === 34); assert.equal(picks()[22], '48,64,121,1'); assert.equal(picks()[33], '48,90,15,4'); assert.deepEqual(starts(), [1]); // it goes on
  // another project than the open one: not started, and the page says so
  st.pattern.bank = 0; assert.equal(await groove.patterns.play(x.api, 0, 1, { start: true }), false); assert.equal(picks().length, 34);
  v.destroy(); assert.deepEqual(x.errors, []);
});

test('a complete dump holds the projects with their patterns and songs; they go back only by Put back', async () => {
  const x = desk(), steps = def.fullDump.filter((s) => s.run || /^Project \d$/.test(s.label)); assert.equal(steps.filter((s) => s.run).length, 8);
  const run = await runFullDump({ transport: x.g.transport, client: { send: async (m) => x.g.transport.send(Array.from(m)) }, ctx }, steps);
  await def.afterFullDump({ g: x.g, ctx, client: x.g.client, results: run.results });
  const own = dumpEntries(run.results, () => false).filter((e) => e.kind); assert.deepEqual(own.map((e) => e.label), ['Project 1 with patterns and song', 'Project 2 with patterns and song']);
  assert.equal(run.results.filter((r) => r.step.run && !r.count).every((r) => r.step.silentOk && !r.refused), true);
  assert.deepEqual(bytes(K.projectPart(K.fromFile(own[0].messages[0]))), bytes(x.sim.contents.projects[0])); assert.equal(own[0].kind, def.files[0].kind);
  assert.equal(groove.patterns.open(x.api, 0, 0).events.length > 20, true); assert.match(groove.patterns.open(x.api, 0, 0).name, /^Demo 1/); // the pages have it
  assert.ok(def.skipOnSend(own[0].messages[0].slice(0, own[0].messages[0].indexOf(0xf7) + 1)));
  const modes = x.sent.map(C.parse).filter((m) => m?.kind === 'change' && m.at.join() === '1,16,1').map((m) => m.data[0]); assert.equal(modes.length, 16); assert.equal(modes.at(-1), 0);
  // stopped in the middle: the mode is left
  const y = desk(), stop = new AbortController(); let k = 0; const half = await runFullDump({ transport: y.g.transport, client: {}, ctx }, steps.filter((s) => s.run), { signal: stop.signal, onProgress: () => { if (++k === 5) stop.abort(); } });
  await new Promise((r) => { setTimeout(r, 50); }); assert.equal(half.cancelled, true); assert.equal(y.sent.map(C.parse).filter((m) => m?.at?.join() === '1,16,1').at(-1).data[0], 0);
});

test('a copy with samples: the user says whether they are sent again', async () => {
  const x = desk(), whole = [...K.aloneParts(0, G.closeProject(G.newProject('Whole')))]; whole[0] = { ...whole[0], data: Uint8Array.from([0, 0, 0, 0, 0, 1, 0, 0, 0, 1, ...K.n28(20)]) };
  const sample = K.fromAudio({ name: 'In it', rate: 44100, channels: [new Int16Array(4)] }, new Uint8Array(16)); const parts = [whole[0], ...sample.slice(1), whole[1]];
  const entry = { name: 'Whole', created: 1, bytes: K.toFile(parts, ctx) }, before = x.sim.contents.recordings.size; let text = '';
  const form = (bring) => async (_t, f) => (f[0].key === 'bring' ? { bring } : { to: '' }), confirm = async (_t, q) => { text = q; return true; };
  await putBackCopy(x.g, { entry, form: form(''), confirm }); assert.match(text, /project alone/); assert.equal(x.sim.contents.recordings.size, before);
  await putBackCopy(x.g, { entry, form: form('all'), confirm }); assert.match(text, /1 samples/); assert.deepEqual(x.errors, []); assert.equal(x.sim.contents.recordings.size, before + 1);
});

test('Recordings: drawing the list again keeps the page where it is', () => {
  const x = desk(); Object.assign(x.g, { connected: true, demo: true }); const events = new Map(); x.g.on = (k, f) => { events.set(k, f); return () => {}; };
  const page = document.createElement('main'), root = document.createElement('div'); page.append(root); x.g.job = {}; const v = recordingsPage(root, x.g), body = root.childNodes[1];
  body.closest = (q) => (q === 'main' ? page : null); page.scrollTop = 700;
  const clearing = body.removeChild.bind(body); let cleared = 0; body.removeChild = (c) => { cleared++; page.scrollTop = 0; return clearing(c); };
  events.get('job')(); assert.ok(cleared > 0); assert.equal(page.scrollTop, 700); v.destroy();
});

test('recordings as WAV files, both ways', async () => {
  const x = desk(), list = await job(x.g, 'list', (io) => K.readRecordings(io, ctx));
  assert.deepEqual(list.map((r) => [r.number, r.name]), [[8584, 'Demo tone']]); assert.equal(C.waveNames.get(392), 'Demo tone');
  const a = await job(x.g, 'one', async (io) => K.toAudio(await K.readObject(io, K.RECORDING, 8584, ctx)));
  assert.deepEqual([a.name, a.rate, a.channels.length, a.channels[0].length], ['Demo tone', 44100, 1, 4410]);
  const wav = new Uint8Array(writeWav([a.channels[0], a.channels[0].map((v) => -v)], 44100)), { audio, said } = audioFrom('Two', wav);
  assert.deepEqual(said, []);
  const n = await job(x.g, 'send', (io) => K.sendObject(io, K.fromAudio(audio, new Uint8Array(16)), ctx)), back = await job(x.g, 'back', async (io) => K.toAudio(await K.readObject(io, K.RECORDING, n, ctx)));
  assert.deepEqual(bytes(new Uint8Array(writeWav(back.channels, back.rate))), bytes(wav)); assert.equal(back.name, 'Two');
  const slow = audioFrom('Slow', new Uint8Array(writeWav([new Int16Array(100)], 22050))); assert.match(slow.said[0], /22050 Hz to 44100/); assert.equal(slow.audio.channels[0].length, 200);
  assert.equal(parseWav(wav.buffer).frames, 4410); assert.deepEqual(x.errors, []);
});

test('files of whole projects: damaged and foreign files are refused', () => {
  const parts = K.aloneParts(3, G.closeProject(G.newProject('File'))), file = K.toFile(parts, ctx), back = K.fromFile(file);
  assert.deepEqual(back.map((p) => p.at), parts.map((p) => p.at)); assert.deepEqual(bytes(K.projectPart(back)), bytes(parts[1].data));
  assert.deepEqual(K.toSlot(back, 6).map((p) => p.at[2]), [6, 6]);
  const bad = Uint8Array.from(file); bad[5000] ^= 1; assert.throws(() => K.fromFile(bad), /damaged/);
  assert.throws(() => K.fromFile(file.slice(0, 200000)), /not complete/); assert.throws(() => K.fromFile(Uint8Array.from([0xf0, 1, 0xf7])), /no whole project/);
  // the Branch Library does not send its pieces
  assert.match(def.skipOnSend(C.bulk([6, 0, 0], [0, 1, 0, 0, 1], ctx)), /Recordings page/);
});

test('deletes, clean-up, format and reset are blocked', () => {
  for (const at of [[1, 0x31, 0], [1, 0x40, 0], [1, 0x43, 0], [1, 0x34, 0], [1, 0x30, 0], [0, 0x16, 2], [0x64, 0, 6]]) assert.ok(def.neverSend(C.change(at, [1], ctx)), at.join());
});

test('tracks shorter than the pattern repeat at their own length: the player and the MIDI file', async () => {
  const { patternMessages, createPlayer } = await import('../js/devices/generic/groove/player.js'), { lapped } = await import('../js/devices/generic/groove/model.js');
  const hit = (t, step, gate = 60) => ({ part: `t${t}`, tick: step * G.STEP, note: 60, vel: 100, gate }), e = G.emptyPattern();
  // as a stored pattern: kick 32 steps, synth 64, DX 128; snare 48 does not divide 128
  const p = { ...e, length: 128 * G.STEP, lengths: e.lengths.map((_, t) => ({ 0: 32, 1: 48, 7: 64, 9: 128 })[t] ?? 16), events: [hit(0, 0), hit(0, 4), hit(1, 40, 3000), hit(7, 63, 9999), hit(9, 127)] };
  const { get } = groove.patterns.partLength, lengthOf = (x) => get(p, x.key), pass = (n) => patternMessages(p, { lengthOf, pass: n });
  const ons = (list, ch) => list.filter((m) => m.msg[0] === (0x90 | ch)).map((m) => m.tick / G.STEP), offs = (list, ch) => list.filter((m) => m.msg[0] === (0x80 | ch)).map((m) => m.tick / G.STEP);
  assert.deepEqual(ons(pass(0), 0), [0, 4, 32, 36, 64, 68, 96, 100]); assert.deepEqual(pass(0).filter((m) => (m.msg[0] & 15) === 0), pass(1).filter((m) => (m.msg[0] & 15) === 0));
  assert.deepEqual([ons(pass(0), 1), ons(pass(1), 1), ons(pass(2), 1), ons(pass(3), 1)], [[40, 88], [8, 56, 104], [24, 72, 120], [40, 88]]); // it runs on through the passes
  assert.deepEqual([offs(pass(0), 1), offs(pass(1), 1), offs(pass(2), 1), offs(pass(3), 1)], [[48, 96], [16, 64, 112], [32, 80, 128], [48, 96]]); // a note ends where its track starts again
  assert.deepEqual([ons(pass(0), 7), offs(pass(0), 7), ons(pass(0), 9)], [[63, 127], [64, 128], [127]]);
  assert.deepEqual(lapped(p, lengthOf).events.filter((x) => x.part === 't0').map((x) => x.tick / G.STEP), [0, 4, 32, 36, 64, 68, 96, 100]); assert.equal(lapped(p, lengthOf).events.filter((x) => x.part === 't1').length, 2);
  // through the player: every note on has its off, over four passes
  let t = 0; const out = [], timers = [], pl = createPlayer({ now: () => t, send: (m, at) => out.push([at, ...m]), timer: { set: (f) => { timers.push(f); return 1; }, clear() {} } });
  pl.play(pass, { ppq: G.PPQ, length: p.length, tempo: 300, delay: 0 }); const ms = 60000 / 300 / 4; for (; t < ms * 128 * 4 - 200; t += 20) timers[0]();
  assert.deepEqual(out.filter((m) => m[1] === 0x91).map((m) => Math.round(m[0] / ms)), Array.from({ length: 10 }, (_, k) => 40 + 48 * k)); assert.deepEqual(out.filter((m) => m[1] === 0x90).map((m) => Math.round(m[0] / ms)).slice(0, 10), [0, 4, 32, 36, 64, 68, 96, 100, 128, 132]);
  // the length of a track goes into the project; the longest makes the pattern
  const q = G.setTrackLength(p, 9, 16); assert.equal(q.length, 64 * G.STEP); assert.deepEqual(q.tail, [hit(9, 127)]); assert.deepEqual(G.lengthsOf(q), q.lengths); assert.deepEqual(G.setTrackLength(q, 9, 128).events, p.events);
  assert.deepEqual(G.toModel(G.putModel(G.newProject('x'), 0, q).project, 0).lengths, q.lengths);
});
