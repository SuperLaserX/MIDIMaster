// Native MIDI: the host's hub and queue (server/midi/), who may use it, and the page's MIDIAccess (core/midi/native.js)
// with the transport on it. A driver of the test's own stands for the MIDI module: no port is opened here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request } from 'node:http';
import { createMidiHub, hostNow, portsOf } from '../server/midi/hub.mjs';
import { MidiSchedule } from '../server/midi/schedule.mjs';
import { portName, usable } from '../server/midi/names.mjs';
import { createMidiSocket, socketRefusal } from '../server/midi/socket.mjs';
import { decodeMidi, encodeMidi, splitMessages } from '../js/core/midi/native-wire.js';
import { BridgeLink, NativeAccess, SocketLink, findNativeLink } from '../js/core/midi/native.js';
import { MidiTransport } from '../js/core/midi/transport.js';
import { rescanPorts } from '../js/core/midi/rescan.js';

const wait = (ms = 5) => new Promise((r) => setTimeout(r, ms));
/** Until fn() is true (a loaded machine is slow), 10 s at most. */
const until = async (fn) => { for (let i = 0; i < 2000 && !fn(); i++) await wait(5); };

/** A driver with the given ports; busy: names another program holds. */
function fakeDriver(inputs = ['Synth', 'opsix1'], outputs = ['Synth', 'opsix1', 'Synth']) {
  const d = {
    inputs, outputs, busy: new Set(), open_: new Set(), log: [], sent: [], openMs: 0,
    async list() { return { inputs: [...d.inputs], outputs: [...d.outputs] }; },
    watch(on) { d.watching = on; },
    async open(kind, key, name) {
      await wait(d.openMs);
      if (d.busy.has(name)) throw Object.assign(new Error('in use'), { code: 'busy' });
      d.open_.add(key); d.log.push(`open ${key}`);
    },
    async probe(kind, key, name) { if (d.busy.has(name) || d.open_.has(key)) throw Object.assign(new Error('in use'), { code: 'busy' }); },
    async close(kind, key) { d.open_.delete(key); d.log.push(`close ${key}`); },
    send(key, data, at, tag) { d.sent.push({ key, data: Array.from(data), at, tag }); },
    clear(key, tag) { d.log.push(`clear ${key} ${tag}`); },
    stop() {},
    change(i, o) { d.inputs = i; d.outputs = o; d.onlist({ inputs: i, outputs: o }); },
  };
  return d;
}
const hubOf = (d) => createMidiHub({ createDriver: async () => d });
/** The desktop app's bridge over a hub, without Electron. */
function bridgeOf(hub) {
  let on = () => {};
  const c = hub.connect((m) => on(m));
  const call = async (fn) => { try { return { value: await fn() }; } catch (e) { return { error: e.message, code: e.code }; } };
  return {
    client: c,
    status: () => call(() => hub.status()), clock: () => call(() => hostNow()), list: () => call(() => c.list()),
    open: (id) => call(() => c.open(id)), close: (id) => call(() => c.close(id)), rescan: () => call(() => c.rescan()),
    send: (id, data, at) => c.send(id, data, at), onMessage: (fn) => { on = fn; },
  };
}
const accessOf = (hub) => NativeAccess.open(new BridgeLink(bridgeOf(hub)));

test('wire: a MIDI message goes there and back', () => {
  const m = decodeMidi(encodeMidi('in:0:2- Synth ä', 1234.5678, Uint8Array.of(0xf0, 1, 0xf7)));
  assert.deepEqual({ ...m, data: Array.from(m.data) }, { id: 'in:0:2- Synth ä', time: 1234.5678, data: [0xf0, 1, 0xf7] });
  assert.equal(decodeMidi(Uint8Array.of(1, 0xff, 0xff, 0, 0, 0, 0, 0, 0, 0, 0, 0)), null);
  assert.equal(decodeMidi(new Uint8Array(3)), null);
});

test('messages: split and checked as Web MIDI does', () => {
  const s = (...b) => splitMessages(Uint8Array.from(b)).map((m) => Array.from(m));
  assert.deepEqual(s(0x90, 60, 100, 0xc0, 5, 0xf8, 0xf0, 1, 0xf8, 2, 0xf7), [[0x90, 60, 100], [0xc0, 5], [0xf8], [0xf0, 1, 0xf8, 2, 0xf7]]);
  for (const bad of [[0x90, 60], [60, 1], [0xf0, 1, 2], [0xf0, 1, 0x90, 1, 1], [0x90, 0x90, 1], [0xf4], [0xf7]]) assert.throws(() => s(...bad), TypeError, String(bad));
});

test('names: as Chrome shows them; the same name twice is two ports', () => {
  assert.equal(portName('2- SuperNova', 'win32'), '2- SuperNova');
  assert.equal(portName('nanoKONTROL2:nanoKONTROL2 MIDI 1 20:0', 'linux'), 'nanoKONTROL2 MIDI 1');
  assert.equal(usable('Microsoft GS Wavetable Synth', 'win32'), false);
  assert.equal(usable('RtMidi Input Client:RtMidi Input 129:0', 'linux'), false);
  assert.deepEqual(portsOf({ inputs: ['A'], outputs: ['A', 'B', 'A'] }).map((p) => p.id), ['in:0:A', 'out:0:A', 'out:0:B', 'out:1:A']);
});

test('schedule: by time, equal times in order, a sender\'s messages can be dropped', () => {
  let t = 1000;
  const sent = [];
  let timer = null;
  const q = new MidiSchedule({ now: () => t, send: (m) => sent.push(m.n), setTimer: (fn, ms) => { timer = { fn, ms }; return timer; }, clearTimer: () => { timer = null; }, soon: (fn) => { timer = { fn, ms: 0 }; } });
  q.push({ n: 'later', at: 1100, tag: 1 });
  q.push({ n: 'sooner', at: 1050, tag: 1 });
  q.push({ n: 'same', at: 1050, tag: 2 });
  q.push({ n: 'now', at: 0, tag: 1 });
  assert.deepEqual(sent, ['now']);
  t = 1050; timer.fn();
  assert.deepEqual(sent, ['now', 'sooner', 'same']);
  q.push({ n: 'other', at: 1100, tag: 2 });
  q.clear(1);
  t = 1200; q.run();
  assert.deepEqual(sent, ['now', 'sooner', 'same', 'other']);
});

test('schedule: real timers keep a 5 ms stream near its times', async () => {
  const times = [];
  const q = new MidiSchedule({ now: hostNow, send: () => times.push(hostNow()) });
  let machine = 0; // how late this machine's own timers are meanwhile (other work)
  let last = hostNow();
  const tick = setInterval(() => { const t = hostNow(); machine = Math.max(machine, t - last - 5); last = t; }, 5);
  const t0 = hostNow() + 10;
  for (let i = 0; i < 40; i++) q.push({ at: t0 + i * 5 });
  await until(() => times.length >= 40);
  clearInterval(tick);
  assert.equal(times.length, 40);
  const late = times.map((x, i) => x - (t0 + i * 5)).sort((a, b) => a - b);
  assert.ok(late[0] > -0.1 && late[20] < 10 + machine, `median ${late[20]}, timers ${machine}`);
});

test('hub: a port is opened once for several pages and closed after the last', async () => {
  const d = fakeDriver();
  const hub = hubOf(d);
  const got = [[], []];
  const a = hub.connect((m) => got[0].push(m));
  const b = hub.connect((m) => got[1].push(m));
  await a.open('in:0:opsix1');
  await b.open('in:0:opsix1');
  assert.deepEqual(d.log, ['open in:0:opsix1']);
  d.onmessage('in:0:opsix1', Uint8Array.of(0xf8), 1);
  assert.equal(got[0].length + got[1].length, 2);
  a.end();
  await wait();
  assert.equal(d.open_.size, 1);
  b.close('in:0:opsix1');
  await wait();
  assert.equal(d.open_.size, 0);
});

test('hub: busy, missing and wrong requests are refused', async () => {
  const d = fakeDriver();
  d.busy.add('opsix1');
  const c = hubOf(d).connect(() => {});
  await assert.rejects(c.open('out:0:opsix1'), { code: 'busy' });
  await assert.rejects(c.open('out:0:nothing'), { code: 'missing' });
  await assert.rejects(c.open({ id: 1 }), { code: 'refused' });
  assert.throws(() => c.send('out:0:Synth', Uint8Array.of(0xf8)), { code: 'missing' }, 'not open');
  await c.open('out:0:Synth');
  c.send('out:0:Synth', Uint8Array.of(0x90, 1, 1, 0xf8));
  assert.deepEqual(d.sent.map((x) => x.data), [[0x90, 1, 1], [0xf8]]);
  assert.throws(() => c.send('out:0:Synth', [0xf8]), { code: 'refused' });
  assert.throws(() => c.send('out:0:Synth', Uint8Array.of(1, 2)), TypeError);
  assert.throws(() => c.send('out:0:Synth', Uint8Array.of(0xf8), hostNow() + 1e9), { code: 'refused' });
  assert.throws(() => c.send('out:0:Synth', new Uint8Array(5 << 20)), { code: 'refused' });
  await c.open('in:0:Synth');
  assert.throws(() => c.send('in:0:Synth', Uint8Array.of(0xf8)), { code: 'missing' });
  d.busy.clear();
  await c.open('out:0:opsix1');
});

test('hub: a page that leaves takes its waiting messages with it', async () => {
  const d = fakeDriver();
  const c = hubOf(d).connect(() => {});
  await c.open('out:0:Synth');
  c.end();
  await wait();
  assert.deepEqual(d.log, ['open out:0:Synth', 'clear out:0:Synth 1', 'close out:0:Synth']);
  assert.equal(d.watching, false);
});

test('hub: rescan opens the ports in use afresh', async () => {
  const d = fakeDriver();
  const c = hubOf(d).connect(() => {});
  await c.open('in:0:Synth');
  await c.rescan();
  assert.deepEqual(d.log, ['open in:0:Synth', 'close in:0:Synth', 'open in:0:Synth']);
  d.onmessage('in:0:Synth', Uint8Array.of(0x90, 1, 1), 1); // in use just now: left alone
  await c.rescan();
  assert.equal(d.log.length, 3);
});

test('status: no module, no native MIDI', async () => {
  const hub = createMidiHub({ createDriver: async () => { throw new Error('no such module'); } });
  assert.deepEqual(await hub.status(), { native: false, why: 'no such module' });
});

test('access: only what is used is open; the clock is the page\'s', async () => {
  const d = fakeDriver();
  const a = await accessOf(hubOf(d));
  assert.deepEqual([...a.outputs.values()].map((p) => p.name), ['Synth', 'opsix1', 'Synth']);
  assert.equal(d.open_.size, 0);
  const inp = [...a.inputs.values()][0];
  const got = [];
  inp.addEventListener('midimessage', (e) => got.push(e));
  await inp.open();
  assert.deepEqual([...d.open_], ['in:0:Synth']);
  const t = performance.now();
  d.onmessage('in:0:Synth', Uint8Array.of(0x90, 1, 1), hostNow());
  assert.ok(Math.abs(got[0].timeStamp - t) < 5, `${got[0].timeStamp} ${t}`);
  const out = [...a.outputs.values()][0];
  await out.open();
  out.send([0x90, 1, 1], performance.now() + 500);
  assert.ok(Math.abs(d.sent[0].at - hostNow() - 500) < 20);
  assert.throws(() => out.send([0x90, 1]), TypeError);
});

test('access: messages wait for the ports that are opening, in order', async () => {
  const d = fakeDriver();
  d.openMs = 20;
  const a = await accessOf(hubOf(d));
  const [inp] = a.inputs.values();
  const [out] = a.outputs.values();
  inp.addEventListener('midimessage', () => {});
  out.send([0xf0, 1, 0xf7]);
  out.send([0xf0, 2, 0xf7]);
  assert.equal(d.sent.length, 0);
  await wait(80);
  assert.ok(d.open_.has('in:0:Synth'));
  assert.deepEqual(d.sent.map((x) => x.data[1]), [1, 2]);
});

test('transport on native MIDI: busy, unplugged and back, rescan without a reload', async () => {
  const d = fakeDriver();
  const hub = hubOf(d);
  const t = new MidiTransport();
  t.findNative = async () => new BridgeLink(bridgeOf(hub));
  assert.equal(t.rescan, null);
  await Promise.all([t.init(), t.init()]);
  assert.ok(t.native && t.supported);
  const events = [];
  t.on('port-busy', (name, err) => events.push(`${name} ${err.code}`));
  t.on('ports', (p) => events.push(`ports ${p.outputs.length}`));
  const sysex = [];
  t.on('sysex', (data) => sysex.push(Array.from(data)));
  t.autoSelect({ input: 'Synth', output: 'opsix1' });
  await wait();
  t.send([0xf0, 5, 0xf7]);
  assert.deepEqual(d.sent.map((x) => [x.key, x.data[1]]), [['out:0:opsix1', 5]]);
  d.onmessage('in:0:Synth', Uint8Array.of(0xf0, 9, 0xf7), hostNow());
  assert.deepEqual(sysex, [[0xf0, 9, 0xf7]]);

  d.change(['Synth'], ['Synth', 'Synth']); // switched off
  await wait(20);
  assert.equal(d.open_.has('out:0:opsix1'), false);
  assert.equal(t.output.state, 'disconnected');
  d.busy.add('opsix1');
  d.change(['Synth', 'opsix1'], ['Synth', 'opsix1', 'Synth']); // on again, but another program was quicker
  await wait(20);
  assert.ok(events.includes('opsix1 busy'), String(events));
  d.busy.clear();
  let went = 0;
  const r = await rescanPorts({ transport: t, Channel: null, go: () => { went++; } });
  assert.deepEqual([r.how, went], ['native', 0]);
  await wait(20);
  assert.ok(d.open_.has('out:0:opsix1'), 'open again');
  assert.deepEqual([...openIds(t)], ['in:0:Synth', 'out:0:opsix1']);
});
const openIds = (t) => [t.input, t.output].filter((p) => p.isOpen).map((p) => p.id);

/**
 * A driver as Korg's for the microX (recorded 2026-12-22): the ports stay listed while the unit is off; opening and
 * sending fail then; what was open before stays dead after the unit is back, and an input says nothing about it.
 * once: a port opens once only, as with most drivers. heard(id): a message comes in, when the open input is alive.
 */
function stickyDriver({ once = false } = {}) {
  const d = fakeDriver(['KEYBOARD', 'Other'], ['SOUND', 'Other']);
  const units = { KEYBOARD: { on: true, gen: 0 }, SOUND: null, Other: { on: true, gen: 0 } };
  units.SOUND = units.KEYBOARD;
  const handles = new Map();
  const nameOf = (key) => key.split(':')[2];
  const alive = (key) => { const u = units[nameOf(key)]; return handles.has(key) && u.on && handles.get(key) === u.gen; };
  const can = async (key, name) => {
    await wait(1);
    if (!units[name].on || (once && handles.has(key))) throw Object.assign(new Error('in use'), { code: 'busy' });
  };
  Object.assign(d, {
    unit: units.KEYBOARD,
    off() { units.KEYBOARD.on = false; },
    on() { units.KEYBOARD.on = true; units.KEYBOARD.gen++; },
    async open(kind, key, name) { await can(key, name); handles.set(key, units[name].gen); d.log.push(`open ${key}`); },
    async close(kind, key) { handles.delete(key); d.log.push(`close ${key}`); },
    async probe(kind, key, name) { d.log.push(`probe ${key}`); await can(key, name); },
    send(key, data, at, tag) {
      if (alive(key) && !d.refuse) {
        d.sent.push({ key, data: Array.from(data), at, tag });
        if (data[1] === 0x7e) d.heard('in:0:KEYBOARD', [0xf0, 0x7e, 0, 6, 2, 0xf7]);
        return;
      }
      const cut = data.length > 9216;
      setTimeout(() => d.ondead(key, { why: 'Internal RtMidi error', cut, items: cut ? [] : [{ data, at, tag }] }), 1);
    },
    heard(key, bytes) { if (alive(key)) d.onmessage(key, Uint8Array.from(bytes), hostNow()); },
    alive,
  });
  return d;
}
const IDENTITY = [0xf0, 0x7e, 0x7f, 6, 1, 0xf7];
async function pageOn(hub, input = 'KEYBOARD', output = 'SOUND') {
  const t = new MidiTransport();
  t.findNative = async () => new BridgeLink(bridgeOf(hub));
  await t.init();
  const p = { t, busy: 0, links: [], replies: 0, errors: 0 };
  t.on('port-busy', () => { p.busy++; });
  t.on('send-error', () => { p.errors++; });
  t.on('link', (now) => p.links.push(now));
  t.on('sysex', () => { p.replies++; });
  t.autoSelect({ input, output });
  await until(() => t.input.isOpen && t.output.isOpen);
  return p;
}

test('off and on, ports always listed: the next send opens input and output afresh, and the answer is heard', async () => {
  const d = stickyDriver();
  const p = await pageOn(hubOf(d));
  p.t.send(IDENTITY);
  await until(() => p.replies === 1);
  d.off();
  d.on();
  d.log.length = 0;
  p.t.send(IDENTITY);
  for (let i = 0; i < 5; i++) p.t.send([0xf0, i, 0xf7]); // while it is opened afresh
  await until(() => p.replies === 2 && d.sent.length === 7);
  assert.equal(p.replies, 2);
  assert.deepEqual(d.sent.map((x) => x.data[1]), [0x7e, 0x7e, 0, 1, 2, 3, 4], 'each once, in order');
  assert.deepEqual(d.log, ['close out:0:SOUND', 'probe out:0:SOUND', 'close in:0:KEYBOARD', 'open in:0:KEYBOARD', 'open out:0:SOUND']);
  assert.deepEqual([p.busy, p.errors, p.links], [0, 0, []]);
});

test('sends while the unit is off: said once, no storm of tries; back by itself in both directions', async () => {
  const d = stickyDriver({ once: true });
  const p = await pageOn(hubOf(d), 'KEYBOARD', 'SOUND');
  d.off();
  d.log.length = 0;
  const t0 = performance.now();
  for (let i = 0; i < 100; i++) { p.t.send([0xb0, 1, i]); await wait(2); }
  await until(() => p.t.link === 'lost');
  assert.deepEqual(p.links, ['lost']);
  assert.equal(p.busy, 1);
  assert.ok(d.log.length <= 6 + 2 * ((performance.now() - t0) / 1000), d.log.join()); // one try a second at most
  assert.ok(!d.log.includes('close in:0:KEYBOARD'), 'the input waits until the unit is back');
  d.on();
  await until(() => p.t.link === 'ok'); // nothing is sent: the slow retry
  assert.deepEqual(p.links, ['lost', 'ok']);
  assert.deepEqual(d.sent, [], 'what was played while it was off does not come later');
  p.t.send(IDENTITY);
  await until(() => p.replies === 1);
  assert.equal(p.replies, 1);
  assert.equal(p.busy, 1);
});

test('a send soon after the unit is back does not wait for the slow retry', async () => {
  const d = stickyDriver();
  const p = await pageOn(hubOf(d));
  d.off();
  p.t.send(IDENTITY);
  await until(() => p.t.link === 'lost');
  await wait(1050); // one try a second
  d.on();
  const t0 = performance.now();
  p.t.send(IDENTITY);
  await until(() => p.replies === 1);
  assert.equal(p.replies, 1);
  assert.ok(performance.now() - t0 < 1500);
});

test('two tabs share the ports of a unit switched off and on', async () => {
  const d = stickyDriver();
  const hub = hubOf(d);
  const [a, b] = [await pageOn(hub), await pageOn(hub)];
  const other = await pageOn(hub, 'Other', 'Other');
  d.off();
  a.t.send(IDENTITY);
  await until(() => a.t.link === 'lost' && b.t.link === 'lost');
  assert.deepEqual([a.t.link, b.t.link, other.t.link], ['lost', 'lost', 'ok']);
  d.on();
  await until(() => a.t.link === 'ok' && b.t.link === 'ok');
  b.t.send(IDENTITY);
  await until(() => a.replies && b.replies);
  assert.deepEqual([a.replies, b.replies], [1, 1]);
  assert.equal(d.log.filter((x) => x.endsWith('out:0:Other')).length, 1, 'another device is left alone');
});

test('a long message that was cut is not sent again; the port is well for the next', async () => {
  const d = stickyDriver();
  const p = await pageOn(hubOf(d));
  d.off();
  d.on();
  const long = new Uint8Array(20000);
  long[0] = 0xf0;
  long[19999] = 0xf7;
  p.t.send(long);
  p.t.send(IDENTITY);
  await until(() => p.replies === 1);
  assert.deepEqual(d.sent.map((x) => x.data.length), [6]);
  await until(() => p.errors);
  assert.deepEqual([p.errors, p.busy], [1, 0]);
});

test('a port that opens and still does not send is not tried in a tight loop', async () => {
  const d = stickyDriver();
  const p = await pageOn(hubOf(d));
  d.refuse = true;
  d.log.length = 0;
  p.t.send(IDENTITY);
  await until(() => p.t.link === 'lost');
  await wait(100);
  assert.equal(d.log.filter((x) => x === 'open out:0:SOUND').length, 1);
  assert.equal(p.busy, 1);
});

test('only an input is used: a check finds a unit that went, where its driver allows one', async () => {
  const d = stickyDriver();
  const p = await pageOn(createMidiHub({ createDriver: async () => d, checkMs: 10 }));
  await until(() => d.log.filter((x) => x === 'probe in:0:KEYBOARD').length > 2);
  assert.equal(p.t.link, 'ok');
  d.off();
  await until(() => p.t.link === 'lost');
  d.on();
  await until(() => p.t.link === 'ok');
  d.heard('in:0:KEYBOARD', [0xf0, 1, 0xf7]);
  assert.equal(p.replies, 1);
  assert.deepEqual(d.sent, []);

  const single = stickyDriver({ once: true }); // opens once only: the check can tell nothing, and says nothing
  const q = await pageOn(createMidiHub({ createDriver: async () => single, checkMs: 10 }));
  await wait(150);
  assert.equal(single.log.filter((x) => x === 'probe in:0:KEYBOARD').length, 1);
  assert.equal(q.t.link, 'ok');
});

test('rescan opens a dead input afresh right after sends that nothing answered; not during a dump', async () => {
  const d = stickyDriver({ once: true });
  const p = await pageOn(hubOf(d));
  d.off();
  d.on();
  assert.equal(d.alive('in:0:KEYBOARD'), false);
  p.t.rescanBlock = () => 'a dump or recording is running';
  assert.equal((await rescanPorts({ transport: p.t, Channel: null })).ok, false);
  p.t.rescanBlock = () => null;
  assert.equal((await rescanPorts({ transport: p.t, Channel: null })).ok, true);
  d.heard('in:0:KEYBOARD', [0xf0, 1, 0xf7]);
  assert.equal(p.replies, 1);
});

test('a driver that takes its ports off the list: not connected, then back', async () => {
  const d = fakeDriver();
  const p = await pageOn(hubOf(d), 'Synth', 'opsix1');
  d.change(['Synth'], ['Synth', 'Synth']);
  await until(() => p.t.link === 'missing');
  d.change(['Synth', 'opsix1'], ['Synth', 'opsix1', 'Synth']);
  await until(() => p.t.link === 'ok');
  assert.deepEqual(p.links, ['missing', 'ok']);
  assert.ok(d.open_.has('out:0:opsix1'));
  assert.equal(p.busy, 0);
});

test('findNativeLink: the app\'s bridge, or a page of this computer; else Web MIDI', async () => {
  const no = { status: async () => ({ native: false }) };
  const yes = { status: async () => ({ native: true }) };
  const at = (href) => new URL(href);
  const find = (o) => findNativeLink({ bridge: undefined, makeSocket: () => yes, ...o });
  assert.equal(await find({ location: at('http://localhost:8020/') }), yes);
  assert.equal(await find({ location: at('https://midimaster.example/') }), null);
  assert.equal(await find({ location: at('http://localhost:8020/'), makeSocket: () => no }), null);
  assert.equal(await find({ location: at('http://localhost:8020/'), makeSocket: () => ({ status: async () => { throw new Error('404'); } }) }), null);
  assert.equal(await find({ bridge: { onMessage() {}, status: async () => ({ value: { native: false } }) }, location: at('app://midimaster/index.html') }), null);
});

test('socket: who may connect', () => {
  const own = ['http://localhost:8020', 'http://127.0.0.1:8020'];
  const ask = (h) => socketRefusal({ headers: { host: 'localhost:8020', origin: 'http://localhost:8020', 'sec-fetch-site': 'same-origin', ...h } }, own);
  assert.equal(ask({}), '');
  assert.ok(ask({ origin: 'https://evil.example' }));
  assert.ok(ask({ origin: 'http://localhost:3000' }));
  assert.ok(ask({ origin: undefined }));
  assert.ok(ask({ origin: 'null' }));
  assert.ok(ask({ host: 'evil.example:8020' }));
  assert.ok(ask({ host: undefined }));
  assert.ok(ask({ 'sec-fetch-site': 'cross-site' }));
});

test('socket: without the packages the page is told so, and everything else is served', async () => {
  const m = createMidiSocket({ origins: ['http://localhost:1'], loadWs: async () => { throw new Error('not installed'); } });
  const server = createServer(async (req, res) => { if (!(await m.node(req, res))) res.end('page'); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const get = (path, headers) => new Promise((resolve) => { request({ port: server.address().port, host: '127.0.0.1', path, headers }, (res) => { let s = ''; res.on('data', (c) => { s += c; }); res.on('end', () => resolve([res.statusCode, s])); }).end(); });
  try {
    const [code, body] = await get('/midi/status', { host: 'localhost:1', 'x-midimaster': '1' });
    assert.equal(code, 200);
    assert.equal(JSON.parse(body).native, false);
    assert.equal((await get('/midi/status', { host: 'localhost:1' }))[0], 403);
    assert.equal((await get('/midi/status', { host: 'evil.example', 'x-midimaster': '1' }))[0], 403);
    assert.equal((await get('/index.html', {}))[1], 'page');
  } finally { server.close(); }
});

const ws = await import('ws').catch(() => null); // an optional package
test('socket: a page plays and hears through the server, and comes back after it was away', { skip: !ws && 'ws is not installed' }, async () => {
  const d = fakeDriver();
  let m;
  const origins = [];
  const server = createServer(async (req, res) => { if (!(await m.node(req, res))) res.end(); }).on('upgrade', (...a) => m.upgrade(...a));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  origins.push(`http://127.0.0.1:${port}`);
  m = createMidiSocket({ origins, hub: hubOf(d) });
  class Page extends ws.WebSocket { constructor(u) { super(u, { origin: origins[0] }); } }
  try {
    const link = new SocketLink({ base: `${origins[0]}/`, Socket: Page, retryMs: 20 });
    assert.equal((await link.status()).native, true);
    const a = await NativeAccess.open(link);
    const [inp] = a.inputs.values();
    const [out] = a.outputs.values();
    const got = [];
    inp.addEventListener('midimessage', (e) => got.push(Array.from(e.data)));
    out.hold();
    await out.open();
    const big = Uint8Array.from({ length: 300000 }, (_, i) => (i ? i & 0x7f : 0xf0));
    big[big.length - 1] = 0xf7;
    out.send(big);
    await until(() => d.sent.length);
    assert.deepEqual(d.sent[0].data, Array.from(big));
    d.onmessage('in:0:Synth', Uint8Array.of(0xb0, 1, 2), hostNow());
    await until(() => got.length);
    assert.deepEqual(got, [[0xb0, 1, 2]]);
    d.busy.add('opsix1');
    await assert.rejects([...a.outputs.values()][1].open(), { code: 'busy' });

    let gone = false;
    const seen = a.onstatechange;
    a.onstatechange = (e) => { gone ||= a.outputs.size === 0; seen?.(e); };
    link.ws.terminate();
    await until(() => gone);
    assert.ok(gone, 'the ports went with the server');
    await until(() => a.outputs.size && out.isOpen && inp.isOpen);
    assert.equal([...a.outputs.values()][0], out, 'the same port again');
    assert.ok(out.isOpen && inp.isOpen);

    const refused = await new Promise((resolve) => { const s = new ws.WebSocket(`ws://127.0.0.1:${port}/midi`, { origin: 'https://evil.example' }); s.on('error', (e) => resolve(e.message)); s.on('open', () => resolve('open')); });
    assert.match(refused, /403/);
    link._again = () => {};
  } finally { m.close(); server.close(); server.closeAllConnections?.(); }
});

test('native MIDI: a long message is cut into parts that never start with a real-time byte', async () => {
  const { sysexParts } = await import('../server/midi/parts.mjs');
  const join = (parts) => parts.flatMap((p) => [...p]);
  const plain = Uint8Array.from({ length: 25 }, (_, i) => (i === 0 ? 0xf0 : i === 24 ? 0xf7 : i));
  assert.deepEqual(sysexParts(plain, 10).map((p) => p.length), [10, 10, 5]);
  assert.deepEqual(join(sysexParts(plain, 10)), [...plain]);
  const pauses = Uint8Array.from([0xf0, 1, 2, 3, 0xfe, 0xfe, 0xfe, 4, 5, 6, 0xfe, 0xfe, 7, 0xf7]);
  for (let size = 5; size < 15; size++) {
    const parts = sysexParts(pauses, size);
    assert.deepEqual(join(parts), [...pauses], `size ${size}: nothing lost`);
    assert.ok(parts.every((p) => p.length && p.length <= size && p[0] < 0xf8), `size ${size}`);
  }
});
