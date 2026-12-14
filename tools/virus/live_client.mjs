// A unit on a MIDI port for Node checks that run the editor's own code against the hardware (queue row 60a): the port
// through python-rtmidi (tools/korg/midi_bridge.py, one line per message), a client whose request() answers as the
// app's device client does (js/core/midi/device-client.js: collect / complete / quiet / timeout / resolveOnQuiet), and
// send() paced as the app paces SysEx (minGap ms between SysEx messages, after the one before has gone out).
//
//   const L = await openLive('Virus TI Synth', { minGap: 20 });
//   await L.send(msgs); const r = await L.client.request(bytes, opts); L.close();
//
// Only what the caller gives it is sent. Python and Chrome cannot hold the same port at once.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const BRIDGE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../korg/midi_bridge.py');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const asList = (out) => (!out ? [] : Array.isArray(out[0]) || out[0] instanceof Uint8Array ? out.map((m) => Array.from(m)) : typeof out[0] === 'number' ? [Array.from(out)] : out.map((m) => Array.from(m)));

export async function openLive(port, { minGap = 20, timeout = 2500, python = 'python' } = {}) {
  const py = spawn(python, ['-I', BRIDGE, port], { stdio: ['pipe', 'pipe', 'inherit'] });
  const listeners = new Set();
  const acks = [];
  let buf = '';
  let onReady;
  const ready = new Promise((res, rej) => { onReady = { res, rej }; });
  py.on('exit', (code) => onReady.rej(new Error(`the MIDI bridge ended (${code})`)));
  py.stdout.setEncoding('utf8');
  py.stdout.on('data', (chunk) => {
    buf += chunk;
    for (let i = buf.indexOf('\n'); i >= 0; i = buf.indexOf('\n')) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (line === 'ready') onReady.res();
      else if (line.startsWith('error')) onReady.rej(new Error(line));
      else if (line.startsWith('recv ')) { const raw = Uint8Array.from(Buffer.from(line.slice(5), 'hex')); for (const f of [...listeners]) f(raw); }
      else if (line.startsWith('sent') || line === 'waited') acks.shift()?.();
    }
  });
  await ready;

  let last = -Infinity;
  const write = (line) => new Promise((res) => { acks.push(res); py.stdin.write(`${line}\n`); });
  async function sendOne(m) {
    if (m[0] === 0xf0) { const wait = last + minGap - Date.now(); if (wait > 0) await sleep(wait); }
    await write(`send ${Buffer.from(m).toString('hex')}`);
    last = Date.now();
  }
  /** Every message of out (one message, a list, or a list of lists), in order, paced. */
  async function send(out) { for (const m of asList(out)) await sendOne(m); }

  const client = {
    s: { timeout, minGap },
    /** As DeviceClient.request: send bytes, collect the replies opts.collect(null, raw) takes. */
    async request(bytes, opts = {}) {
      const got = [];
      let timer, done;
      const finished = new Promise((res) => { done = res; });
      const arm = (ms) => { clearTimeout(timer); timer = setTimeout(() => done(got.length && opts.resolveOnQuiet ? 'quiet' : 'timeout'), ms); };
      const on = (raw) => {
        if (opts.collect && opts.collect(null, raw)) {
          got.push({ raw });
          if (opts.complete && opts.complete(got)) { clearTimeout(timer); done('complete'); return; }
          arm(opts.quiet ?? opts.timeout ?? timeout);
        } else if (opts.match && opts.match(null, raw)) { clearTimeout(timer); got.push({ raw }); done('match'); }
      };
      listeners.add(on);
      await sendOne(Array.from(bytes));
      arm(opts.timeout ?? timeout);
      const how = await finished;
      listeners.delete(on);
      last = Math.max(last, Date.now());
      if (how === 'timeout') throw new Error(`no reply within ${opts.timeout ?? timeout} ms`);
      return { messages: got };
    },
  };
  /** Every message the port receives, to f(raw), until the returned function is called. */
  const listen = (f) => { listeners.add(f); return () => listeners.delete(f); };
  const close = async () => { py.stdin.write('quit\n'); py.stdin.end(); await new Promise((r) => { if (py.exitCode !== null) r(); else py.on('exit', r); }); };
  return { client, send, listen, close, sleep };
}
