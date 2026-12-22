// Rescan ports (js/core/midi/rescan.js): every MIDIMaster tab leaves MIDI for a moment so the browser scans its
// ports again; a tab that cannot leave stops it; a transport with its own re-scan is used instead.
import test from 'node:test';
import assert from 'node:assert/strict';
import { rescanPorts, listenRescan, backUrl, rescanUrl, _reset } from '../js/core/midi/rescan.js';

/** A BroadcastChannel stand-in: every channel of the same name gets the others' messages (not its own). */
function fakeBus() {
  const all = new Set();
  return class FakeChannel {
    constructor(name) { this.name = name; this.onmessage = null; all.add(this); }
    postMessage(data) { for (const c of all) if (c !== this && c.name === this.name) queueMicrotask(() => c.onmessage?.({ data })); }
    close() { all.delete(this); }
  };
}

test('rescan: every tab goes when none is busy', async () => {
  _reset();
  const Channel = fakeBus();
  // another tab: its own listener (a second module instance is simulated by a plain channel that answers)
  const other = new Channel('midimaster-midi');
  let otherWent = false;
  other.onmessage = (e) => {
    if (e.data.type === 'ask') other.postMessage({ type: 'state', to: e.data.from, from: 'other', busy: null });
    if (e.data.type === 'go') otherWent = true;
  };
  let went = 0;
  listenRescan(() => null, { Channel, go: () => { went++; } });
  const r = await rescanPorts({ Channel, go: () => { went++; }, askMs: 20 });
  await new Promise((res) => setTimeout(res, 5));
  assert.deepEqual(r, { ok: true, how: 'browser' });
  assert.equal(went, 1, 'this tab goes once');
  assert.ok(otherWent, 'the other tab is told to go');
  other.close();
  _reset();
});

test('rescan: a busy tab (here or in another tab) stops it, saying why', async () => {
  _reset();
  const Channel = fakeBus();
  let went = 0;
  listenRescan(() => 'a dump or recording is running', { Channel, go: () => { went++; } });
  let r = await rescanPorts({ Channel, go: () => { went++; }, askMs: 20 });
  assert.equal(r.ok, false);
  assert.match(r.reason, /a dump or recording is running/);
  _reset();
  const other = new Channel('midimaster-midi');
  let otherWent = false;
  other.onmessage = (e) => {
    if (e.data.type === 'ask') other.postMessage({ type: 'state', to: e.data.from, from: 'other', busy: 'the Korg microX page has changes not sent or saved yet' });
    if (e.data.type === 'go') otherWent = true;
  };
  listenRescan(() => null, { Channel, go: () => { went++; } });
  r = await rescanPorts({ Channel, go: () => { went++; }, askMs: 20 });
  assert.equal(r.ok, false);
  assert.match(r.reason, /another tab the Korg microX page has changes/);
  assert.equal(went, 0, 'nobody leaves');
  assert.equal(otherWent, false);
  other.close();
  _reset();
});

test('rescan: a listening tab answers another tab\'s ask and goes on its go', async () => {
  _reset();
  const Channel = fakeBus();
  let went = 0;
  listenRescan(() => null, { Channel, go: () => { went++; } });
  const asker = new Channel('midimaster-midi');
  const answers = [];
  asker.onmessage = (e) => answers.push(e.data);
  asker.postMessage({ type: 'ask', from: 'asker' });
  await new Promise((res) => setTimeout(res, 5));
  assert.equal(answers.length, 1);
  assert.equal(answers[0].to, 'asker');
  assert.equal(answers[0].busy, null);
  asker.postMessage({ type: 'go', from: 'asker' });
  await new Promise((res) => setTimeout(res, 5));
  assert.equal(went, 1);
  asker.close();
  _reset();
});

test('rescan: a transport with its own re-scan (native MIDI) is used, nothing reloads', async () => {
  _reset();
  let scanned = 0;
  let went = 0;
  const r = await rescanPorts({ transport: { rescan: async () => { scanned++; } }, Channel: fakeBus(), go: () => { went++; } });
  assert.deepEqual(r, { ok: true, how: 'native' });
  assert.equal(scanned, 1);
  assert.equal(went, 0);
});

test('rescan page: goes back only to a page of this app', () => {
  const page = 'http://127.0.0.1:8020/rescan.html';
  const q = (b) => `?back=${encodeURIComponent(b)}`;
  assert.equal(backUrl(q('http://127.0.0.1:8020/#/d/korg-microx'), page), 'http://127.0.0.1:8020/#/d/korg-microx');
  assert.equal(backUrl(q('https://evil.example/'), page), 'http://127.0.0.1:8020/');
  assert.equal(backUrl(q('//evil.example/x'), page), 'http://127.0.0.1:8020/');
  assert.equal(backUrl(q('javascript:alert(1)'), page), 'http://127.0.0.1:8020/');
  assert.equal(backUrl(q('http://127.0.0.1:8020/rescan.html?back=x'), page), 'http://127.0.0.1:8020/', 'not itself');
  assert.equal(backUrl('', page), 'http://127.0.0.1:8020/');
  // the desktop app's scheme
  assert.equal(backUrl(q('app://midimaster/index.html#/d/korg-microx'), 'app://midimaster/rescan.html'), 'app://midimaster/index.html#/d/korg-microx');
  assert.equal(backUrl(q('app://other/x'), 'app://midimaster/rescan.html'), 'app://midimaster/');
  // and the way there
  const u = new URL(rescanUrl('http://127.0.0.1:8020/#/d/korg-microx', 'http://127.0.0.1:8020/#/d/korg-microx'));
  assert.equal(u.pathname, '/rescan.html');
  assert.equal(u.searchParams.get('back'), 'http://127.0.0.1:8020/#/d/korg-microx');
});
