// MIDI inputs: up to four controllers (keyboards, control surfaces) connected to MIDIMaster, apart from
// the open device's own ports. What they play goes to the open device (thru, on its channel); a
// controller mapped to a function (CC n -> Filter Cutoff) changes that parameter of the open device
// through its editor, so the editor shows it and the device gets its own message (SysEx or NRPN).
//
// Settings (core/settings.js, kept in the browser and loaded at startup):
//   inputs.slots[0-3]: {port, enabled, thru, channel}
//     channel: the channel what the input plays goes out on: 0-15 (default: input n -> channel n), 'device'
//     (the open device's channel) or 'keep' (the controller's own). Slots saved before 2026-11-30 had
//     toChannel (true: 'device'); they take the new default, false stays 'keep'.
//   inputs.mappings:   global mappings, [{id, input: 'any'|0-3, channel: 'any'|0-15, cc, target}]
// Each device's settings may hold inputMappings of the same shape: they come first, so a device
// mapping overrides a global one for the same controller (target {type: 'none'} blocks it there).
// target: {type: 'function', fn} | {type: 'param', object, param} | {type: 'action', action} |
//         {type: 'cc', cc} | {type: 'none'}  (see functions.js)

import { Emitter } from '../emitter.js';

export const MAX_INPUTS = 4;
/** An unused slot: input i plays channel i (input 1 -> channel 1...). */
export const emptySlot = (i = 0) => ({ port: '', enabled: true, thru: true, channel: i });

/** The four slots of a settings value, filled up to MAX_INPUTS. */
export function slotsOf(inputs) {
  const s = Array.isArray(inputs?.slots) ? inputs.slots : [];
  return Array.from({ length: MAX_INPUTS }, (_, i) => {
    const x = { ...emptySlot(i), ...(s[i] || {}) };
    if (s[i] && s[i].channel === undefined) x.channel = s[i].toChannel === false ? 'keep' : i;
    delete x.toChannel;
    return x;
  });
}

/** The channel a slot's message goes out on: msgCh, the controller's; deviceCh, the open device's. */
export function outChannel(slot, msgCh, deviceCh) {
  const c = slot?.channel;
  if (c === 'keep') return msgCh & 15;
  if (c === 'device') return deviceCh & 15;
  return Number.isInteger(c) ? c & 15 : msgCh & 15;
}

/** A setting's channel value from a select's text ('0'-'15', 'device', 'keep'). */
export const channelValue = (v) => (v === 'device' || v === 'keep' ? v : Math.max(0, Math.min(15, Number(v) || 0)));

/**
 * Input pacing: a fader moved on a controller sends far more messages than a device takes. Each target (a
 * parameter, a controller number on a channel) keeps only its newest pending value; they go out every `gap()` ms
 * (the device's pace: its client's minGap, set from the measured speed) and only while `busy()` is false (the
 * device's queue is empty). The first one after a pause goes out at once.
 *   push(key, fn): fn sends the newest value for key; flush(): send what is pending now; clear(): drop it.
 */
export class InputPacer {
  constructor({ gap = () => 0, busy = () => false, now = () => performance.now(), maxWaits = 40 } = {}) {
    this.gap = gap;
    this.busy = busy;
    this.now = now;
    this.maxWaits = maxWaits;
    this.pending = new Map();
    this.timer = null;
    this.last = -Infinity;
    this.waits = 0;
  }

  get size() { return this.pending.size; }

  push(key, fn) {
    this.pending.delete(key); // the newest value, in the order the targets last moved
    this.pending.set(key, fn);
    this._arm();
  }

  flush() {
    clearTimeout(this.timer);
    this.timer = null;
    this.waits = 0;
    if (!this.pending.size) return;
    const list = [...this.pending.values()];
    this.pending.clear();
    this.last = this.now();
    for (const fn of list) { try { fn(); } catch (err) { console.error(err); } }
  }

  clear() {
    clearTimeout(this.timer);
    this.timer = null;
    this.waits = 0;
    this.pending.clear();
  }

  _arm() {
    if (this.timer) return;
    const gap = Math.max(0, Number(this.gap()) || 0);
    const wait = this.last + gap - this.now();
    if (wait <= 0 && !this.busy()) { this.flush(); return; }
    this.timer = setTimeout(() => {
      this.timer = null;
      // the device's queue is still busy: wait a little more (a long dump: send anyway after a while, its
      // queue replaces an unsent live edit of the same parameter)
      if (this.busy() && ++this.waits < this.maxWaits) { this.last = this.now(); this._arm(); return; }
      this.flush();
    }, Math.max(1, wait > 0 ? wait : gap || 10));
  }
}

/** The mapping in `list` for controller `cc` from input slot `slot` on channel `ch`: the most specific. */
export function matchMapping(list, slot, ch, cc) {
  let best = null;
  let bestScore = -1;
  for (const m of list || []) {
    if (m.cc !== cc) continue;
    if (m.input !== 'any' && m.input !== slot) continue;
    if (m.channel !== 'any' && m.channel !== ch) continue;
    const score = (m.input !== 'any' ? 2 : 0) + (m.channel !== 'any' ? 1 : 0);
    if (score > bestScore) { best = m; bestScore = score; }
  }
  return best;
}

/** The mapping that applies: the device's own first, then the global ones. */
export const effectiveMapping = (deviceList, globalList, slot, ch, cc) => matchMapping(deviceList, slot, ch, cc) || matchMapping(globalList, slot, ch, cc);

export const newMappingId = () => `m${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export class MidiInputs extends Emitter {
  /** settings: core/settings.js Settings; route(slot, data): what to do with a message. */
  constructor(settings, route) {
    super();
    this.settings = settings;
    this.route = route;
    this.access = null;
    this.ports = Array(MAX_INPUTS).fill(null); // open MIDIInput per slot
    this.handlers = Array(MAX_INPUTS).fill(null);
    this.lastSeen = Array(MAX_INPUTS).fill(0);
    this.learn = null; // ({input, channel, cc}) => void: the next controller moved is learned
    this._onState = () => this.reopen();
    this._onLink = () => this.emit('status');
  }

  get slots() { return slotsOf(this.settings.value.inputs); }

  /** Start with a MIDIAccess (the shell's, once MIDI is allowed). */
  attach(access) {
    if (this.access === access) return;
    this.access?.removeEventListener?.('statechange', this._onState);
    this.access?.removeEventListener?.('link', this._onLink);
    this.access = access;
    access.addEventListener?.('link', this._onLink); // native: a port was lost or is back
    access.addEventListener?.('statechange', this._onState);
    this.reopen();
  }

  /** Input port names there are. */
  portNames() { return this.access ? [...this.access.inputs.values()].map((p) => p.name) : []; }

  /** 'off' | 'no-midi' | 'missing' | 'open' for slot i. */
  status(i) {
    const s = this.slots[i];
    if (!s.port || !s.enabled) return 'off';
    if (!this.access) return 'no-midi';
    const p = this.ports[i];
    return p && !(p.failed && !p.isOpen) ? 'open' : 'missing';
  }

  reopen() {
    for (let i = 0; i < MAX_INPUTS; i++) {
      if (this.ports[i] && this.handlers[i]) this.ports[i].removeEventListener('midimessage', this.handlers[i]);
      this.ports[i] = null;
      this.handlers[i] = null;
    }
    if (!this.access) { this.emit('status'); return; }
    this.slots.forEach((s, i) => {
      if (!s.port || !s.enabled) return;
      const port = [...this.access.inputs.values()].find((p) => p.name === s.port && p.state !== 'disconnected');
      if (!port) return;
      const fn = (e) => this.receive(i, e.data, e.timeStamp);
      port.addEventListener('midimessage', fn);
      port.open?.()?.catch?.((err) => this.emit('port-busy', port.name, err)); // native MIDI says when a port is taken
      this.ports[i] = port;
      this.handlers[i] = fn;
    });
    this.emit('status');
  }

  /** A message from slot i; t: when it came (performance.now() clock; the event's timeStamp, else now). */
  receive(i, data, t = null) {
    if (!data?.length || data[0] >= 0xf0) return; // SysEx and system messages are the device ports' business
    this.lastSeen[i] = performance.now();
    // listeners get the time too (recording places notes by it: groove/capture.js)
    this.emit('activity', i, data, t || this.lastSeen[i]);
    if ((data[0] & 0xf0) === 0xb0 && this.learn) {
      const fn = this.learn;
      this.learn = null;
      fn({ input: i, channel: data[0] & 15, cc: data[1] });
      return;
    }
    try { this.route(i, data); } catch (err) { console.error(err); }
  }

  destroy() {
    this.access?.removeEventListener?.('statechange', this._onState);
    this.access?.removeEventListener?.('link', this._onLink);
    this.access = null;
    this.reopen();
  }
}
