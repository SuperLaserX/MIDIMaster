// MIDI transport: port management, SysEx reassembly, traffic log.
// Native MIDI (native.js: the desktop app, or a page of the local server) when there is one, else Web MIDI, which
// requires a Chromium-based browser (Chrome, Edge, Opera) and a secure context (http://localhost or https), with SysEx
// permission requested explicitly. `access` is a MIDIAccess either way.

import { Emitter } from '../emitter.js';
import { NativeAccess, findNativeLink } from './native.js';

/** `data` without the controllers in `never` (a Set): def.neverCC, controllers that harm the open unit. null = nothing is left to send. */
export function withoutCC(data, never) {
  if (!never?.size || (data[0] & 0xf0) !== 0xb0) return data;
  const keep = [];
  for (let i = 0; i < data.length; i += 3) if ((data[i] & 0xf0) !== 0xb0 || !never.has(data[i + 1])) keep.push(...data.slice(i, i + 3));
  return !keep.length ? null : keep.length === data.length ? data : Uint8Array.from(keep);
}

export class MidiTransport extends Emitter {
  constructor() {
    super();
    this.access = null;
    this.input = null;
    this.output = null;
    this.sysexBuffer = null;
    this.log = [];
    this.logLimit = 400;
    this._onMessage = (e) => this._receive(e.data, e.timeStamp);
    this.findNative = findNativeLink;
    this.nativeLink = null; // the way to native MIDI, once detect() has found one
    this._detecting = null;
    this.link = 'ok'; // the chosen ports: 'ok' | 'lost' (tried again until they open) | 'missing' (not listed)
    this.rescan = null; // native MIDI: () => reads the system's port list again (rescan.js uses it)
  }

  get webSupported() { return typeof navigator !== 'undefined' && !!navigator.requestMIDIAccess; }
  get supported() { return !!this.nativeLink || this.webSupported; }
  /** True while the ports are MIDIMaster's own (not the browser's). */
  get native() { return !!this.access?.native; }
  get connected() { return !!(this.input && this.output); }

  /** Look for native MIDI (once). web: true leaves it out. Resolves with true when there is one. */
  detect({ web = false } = {}) {
    this._detecting ||= (web ? Promise.resolve(null) : this.findNative()).then((link) => {
      this.nativeLink = link;
      if (link) this.emit('native');
      return !!link;
    });
    return this._detecting;
  }

  /** Start MIDI (once: callers that come together share it). */
  init() {
    this._starting ||= this._init().finally(() => { this._starting = null; });
    return this._starting;
  }

  async _init() {
    if (this.access) return this.ports();
    if (await this.detect()) {
      try {
        const access = await NativeAccess.open(this.nativeLink);
        access.onlost = (port, err) => this.emit('port-busy', port.name, err);
        access.addEventListener('link', () => this._link());
        access.onsenderror = (port, err) => this.emit('send-error', port.name, err);
        this.rescan = () => access.rescan();
        return this._started(access);
      } catch (err) {
        console.warn('Native MIDI did not start, using Web MIDI:', err?.message || err);
        this.nativeLink = null;
      }
    }
    if (!this.supported) throw new Error('This browser does not support Web MIDI. Use Chrome or Edge.');
    return this._started(await navigator.requestMIDIAccess({ sysex: true }));
  }

  _started(access) {
    this.access = access;
    this.access.onstatechange = () => { this.emit('ports', this.ports()); this._link(); };
    this.emit('ready', this.access);
    return this.ports();
  }

  /** The state of the chosen ports, anew; 'link' (state, state before) is emitted when it changed. */
  _link() {
    const chosen = [this.input, this.output].filter(Boolean);
    const now = chosen.some((p) => p.state === 'disconnected') ? 'missing' : chosen.some((p) => p.failed && !p.isOpen) ? 'lost' : 'ok';
    // a device that is back in the list is opened first
    if (now === this.link || (now === 'ok' && this.native && chosen.some((p) => p.held && !p.isOpen))) return;
    const before = this.link;
    this.link = now;
    this.emit('link', now, before);
  }

  ports() {
    if (!this.access) return { inputs: [], outputs: [] };
    const map = (m) => Array.from(m.values()).map((p) => ({ id: p.id, name: p.name, state: p.state }));
    return { inputs: map(this.access.inputs), outputs: map(this.access.outputs) };
  }

  /**
   * Open ports by name. Falls back to ports a definition prefers (`prefer`: {input, output} regexes, e.g.
   * the SYSTEM-8's "CTRL" port, the one that answers SysEx), then to the given defaults, then to ports
   * whose names match `hint` (a regex for the device), then to the first ports.
   */
  autoSelect({ input = '', output = '', defaultInput = '', defaultOutput = '', hint = null, prefer = null, outputOnly = false } = {}) {
    const { inputs, outputs } = this.ports();
    const pick = (list, ...names) => names.map((n) => n && list.find((p) => p.name === n)).find(Boolean) || null;
    const like = (list, re) => (re ? list.find((p) => re.test(p.name)) || null : null);
    let inp = pick(inputs, input) || like(inputs, prefer?.input) || pick(inputs, defaultInput);
    let out = pick(outputs, output) || like(outputs, prefer?.output) || pick(outputs, defaultOutput);
    if (outputOnly) { // a unit that sends nothing back (def.sendOnly): no input is opened
      inp = null;
      const model = !out && hint && outputs.find((p) => hint.test(p.name));
      out = out || model || outputs.find((p) => /midi/i.test(p.name)) || outputs[0] || null;
    } else if (!inp || !out) {
      const score = (n) => (hint && hint.test(n) ? 2 : 0) + (/midi/i.test(n) ? 1 : 0);
      inp = inp || [...inputs].sort((a, b) => score(b.name) - score(a.name))[0] || null;
      // Prefer an output with the same name as the chosen input.
      out = out || (inp && outputs.find((o) => o.name.replace(/\s*\d+$/, '') === inp.name.replace(/\s*\d+$/, ''))) || outputs[0] || null;
    }
    if (inp || out) this.open(inp?.id, out?.id);
    return { input: inp, output: out };
  }

  open(inputId, outputId) {
    this.close();
    this.input = (inputId && this.access.inputs.get(inputId)) || null;
    this.output = (outputId && this.access.outputs.get(outputId)) || null;
    this.link = 'ok';
    if (this.input) this.input.addEventListener('midimessage', this._onMessage);
    // open the ports now, so a port another program holds is reported (Windows lets one program at a
    // time use a MIDI port: another MIDIMaster window or a browser tab with MIDIMaster)
    for (const p of [this.input, this.output].filter(Boolean)) {
      p.hold?.(); // native: stays open while it is chosen
      p.open?.().catch((err) => this.emit('port-busy', p.name, err));
    }
    this.emit('connection', { input: this.input?.name, output: this.output?.name });
    this._link();
  }

  close() {
    if (this.input) this.input.removeEventListener('midimessage', this._onMessage);
    this.input?.release?.();
    this.output?.release?.();
    this.input = null;
    this.output = null;
    this.link = 'ok';
    this.sysexBuffer = null;
  }

  /** Send now, or at `at` (a performance.now() timestamp) for sample-accurate scheduling. */
  send(bytes, at) {
    if (!this.output) throw new Error('No MIDI output selected');
    const data = withoutCC(bytes instanceof Uint8Array ? bytes : Uint8Array.from(bytes), this.neverCC);
    if (!data) return;
    if (at !== undefined) this.output.send(data, at); else this.output.send(data);
    this._record('out', data);
  }

  _receive(data, t) {
    // Chrome normally delivers whole SysEx messages, but some drivers fragment them.
    if (this.sysexBuffer) {
      const merged = new Uint8Array(this.sysexBuffer.length + data.length);
      merged.set(this.sysexBuffer);
      merged.set(data, this.sysexBuffer.length);
      if (data[data.length - 1] === 0xf7) { this.sysexBuffer = null; this._dispatch(merged, t); } else this.sysexBuffer = merged;
      return;
    }
    if (data[0] === 0xf0 && data[data.length - 1] !== 0xf7) { this.sysexBuffer = data.slice(); return; }
    this._dispatch(data, t);
  }

  _dispatch(data, t) {
    if (data[0] === 0xf8 || data[0] === 0xfe) return; // clock / active sensing
    this._record('in', data);
    if (data[0] === 0xf0) this.emit('sysex', data, t);
    else this.emit('midi', data, t);
  }

  _record(dir, data) {
    const entry = { dir, time: performance.now(), data };
    this.log.push(entry);
    if (this.log.length > this.logLimit) this.log.splice(0, this.log.length - this.logLimit);
    this.emit('traffic', entry);
  }
}
