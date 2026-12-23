// Native MIDI, a worker thread: the only code that calls the MIDI module (@julusian/midi: RtMidi, WinMM on Windows,
// CoreMIDI on macOS, ALSA on Linux). driver.mjs starts one worker for the port list and one for each open port: sending
// a SysEx message blocks until the port has taken it (a long dump on a DIN cable: seconds), and that must hold up
// neither what comes in nor another port; nor must closing the port of a device that is switched off.
//
// Times are process.hrtime in ms: one clock for every thread of the process.
import { createRequire } from 'node:module';
import { parentPort } from 'node:worker_threads';
import { MidiSchedule } from './schedule.mjs';
import { portName, usable } from './names.mjs';
import { sysexParts } from './parts.mjs';

const now = () => Number(process.hrtime.bigint()) / 1e6;
const post = (m, transfer) => parentPort.postMessage(m, transfer);
const why = (e) => String(e?.message || e);

let midi = null;
try {
  midi = createRequire(import.meta.url)('@julusian/midi');
  post({ ev: 'ready' });
} catch (e) { post({ ev: 'failed', why: why(e) }); parentPort.close(); }

// ------------------------------------------------------------------ the port list
// The MIDI system numbers ports by their place in the list, which moves when a device comes or goes. MIDIMaster names
// a port by its name and its place among the ports of the same name, and looks the number up when it opens it.
const listers = {};
const lister = (kind) => (listers[kind] ||= kind === 'in' ? new midi.Input() : new midi.Output());
function scan(kind) {
  const l = lister(kind);
  const out = [];
  for (let i = 0, n = l.getPortCount(); i < n; i++) {
    const raw = l.getPortName(i);
    if (usable(raw)) out.push({ index: i, name: portName(raw) });
  }
  return out;
}
const names = () => ({ inputs: scan('in').map((p) => p.name), outputs: scan('out').map((p) => p.name) });

let last = '';
let counts = '';
let tick = 0;
let watch = null;
function look() {
  try {
    // the number of ports is quick to read; the names (several ms here) are read when it changed, and now and then
    const c = `${lister('in').getPortCount()}/${lister('out').getPortCount()}`;
    if (c === counts && ++tick % 5) return;
    counts = c;
    const list = names();
    const key = JSON.stringify(list);
    if (key !== last) { last = key; post({ ev: 'ports', list }); }
  } catch { /* the next look */ }
}

// ------------------------------------------------------------------ ports
const open = new Map(); // key -> {port, close()}

function fail(code, text) { return Object.assign(new Error(text), { code }); }

function openPort(kind, key, name, n, port) {
  const same = scan(kind).filter((p) => p.name === name)[n];
  if (!same) { port.destroy(); throw fail('missing', `"${name}" is not connected`); }
  try { port.openPort(same.index); } catch { /* checked below */ }
  if (!port.isPortOpen()) { try { port.destroy(); } catch { /* nothing open */ } throw fail('busy', `"${name}" is in use by another program`); }
}

function openInput({ key, name, n }) {
  const port = new midi.Input();
  port.setBufferSize(16384, 8);
  port.ignoreTypes(false, false, false);
  // The driver's own time of each message (ms since the one before), which a busy thread does not blur. Its clock is
  // tied to ours by the shortest time a message has taken to get here; a pause ties it anew.
  let driver = 0;
  let offset = Infinity;
  let heard = 0;
  port.on('messageBuffer', (delta, data) => {
    const t = now();
    driver += delta * 1000;
    if (t - heard > 10000) offset = Infinity;
    heard = t;
    offset = Math.min(offset, t - driver);
    const bytes = Uint8Array.from(data);
    post({ ev: 'message', key, data: bytes, time: driver + offset }, [bytes.buffer]);
  });
  openPort('in', key, name, n, port);
  open.set(key, { close: () => port.destroy() });
}

// WinMM hands a SysEx to the driver in one piece, and RtMidi waits at most 5 s for the driver to be done with it. On a
// DIN cable 5 s are 15 KB: longer messages go in parts, which RtMidi keeps together as one SysEx.
const PART = 9216;

function openOutput({ key, name, n }) {
  const port = new midi.Output();
  let dead = false;
  openPort('out', key, name, n, port);
  const write = (data) => {
    const b = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
    // Windows and Linux refuse one very long message (Linux from about 14 KB); macOS takes it whole
    if (process.platform === 'darwin' || b.length <= PART) { port.sendMessage(b); return; }
    for (const part of sysexParts(b, PART)) port.sendMessage(part);
  };
  const giveBack = (list, cut = false, text = '') => post({ ev: 'dead', key, why: text, cut, items: list.map(({ data, at, tag }) => ({ data, at, tag })) });
  const send = (item) => {
    const t = now();
    try { write(item.data); } catch (e) {
      // after a wait the driver took the message and did not finish it: the port may be well
      if (now() - t >= 1000) { post({ ev: 'senderror', key, why: why(e) }); return; }
      // A device switched off (and on again) leaves a dead port. The hub opens it afresh and sends again what did not
      // go; a long message may have gone in part, and is not sent again (cut).
      dead = true;
      const rest = queue.items;
      queue.clear();
      const cut = item.data.length > PART;
      giveBack(cut ? rest : [item, ...rest], cut, why(e));
    }
  };
  const queue = new MidiSchedule({ now, send });
  open.set(key, { push: (m) => { if (dead) giveBack([m]); else queue.push(m); }, queue, close: () => { queue.clear(); port.destroy(); } });
}

/** Whether a port can be opened now: opens it and closes it again. Nothing is sent. */
function probe({ kind, key, name, n }) {
  const port = kind === 'in' ? new midi.Input() : new midi.Output();
  openPort(kind, key, name, n, port);
  port.destroy();
}

parentPort.on('message', (m) => {
  try {
    let value;
    switch (m.op) {
      case 'send': open.get(m.key)?.push?.(m); return;
      case 'clear': open.get(m.key)?.queue?.clear(m.tag); return;
      case 'watch':
        clearInterval(watch);
        watch = m.on ? setInterval(look, 1000) : null;
        return;
      case 'list': value = names(); last = JSON.stringify(value); break;
      case 'open': if (m.kind === 'in') openInput(m); else openOutput(m); break;
      case 'probe': probe(m); break;
      case 'close': { const p = open.get(m.key); open.delete(m.key); p?.close(); break; }
      case 'end': for (const p of open.values()) p.close(); for (const l of Object.values(listers)) l.destroy(); clearInterval(watch); parentPort.close(); return;
      default: throw new Error(`unknown request ${m.op}`);
    }
    post({ re: m.re, value });
  } catch (e) { if (m.re) post({ re: m.re, error: why(e), code: e?.code || 'failed' }); else post({ ev: 'senderror', key: m.key, why: why(e) }); }
});
