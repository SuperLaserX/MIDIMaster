// MiniFreak: one session per editor over the unit's own USB interface (WebUSB: core/link/webusb.js; messages:
// arturia-minifreak-protocol.js). The presets, the sound playing, live changes both ways and the settings go through here.
//
//   linkOf(g)                 the session of an editor; emits 'change' (state, why, unit)
//     .auto()                 opens by itself when the unit was allowed before; never asks, never throws
//     .connect({ask})         opens (ask: Chrome's chooser, needs a click); throws with the reason
//     .preset(n) / .name(n)   reads a stored preset (0-511) or PLAYING; its first 128 bytes
//     .play(d)                makes d the sound playing; nothing is stored
//     .store(n, d)            true once the place was read back and holds d. The unit keeps the parts in its memory and
//                             writes the place when the last one has come, so a lost link leaves the old preset there
//     .edit(p) / .set(list)   a change of the page's preset / settings values, live, newest value first
//     .settings()             the settings of the Utility menu
//
// Every frame passes `refused` (protocol.js) on its way out: nothing that erases, formats, updates or calibrates can go.
// Tried with the unit's own OS in an emulator only (tests/arturia-minifreak-link-emu.test.js).

import { Emitter } from '../../core/emitter.js';
import { toast } from '../../core/ui/dom.js';
import { UsbPort, UsbError, usbAvailable } from '../../core/link/webusb.js';
import * as X from './arturia-minifreak-protocol.js';
import * as P from './arturia-minifreak-preset.js';
import { fakeUsb } from './arturia-minifreak-usb-sim.js';

const { M } = X;
export const PRESETS = 512;
export const slotName = (n) => String(n + 1).padStart(3, '0');
const HERE = 400; // ms; the unit ends the session after 1000 without a word from us
const AWAY = 1000;
const JUST = 300; // ms: a value of ours may still be on its way
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
const VERSION = /^app: 5\./;
export const STATE_TEXT = {
  unsupported: 'Not available here: use Chrome, Edge or the desktop app.', idle: 'Not connected.', opening: 'Connecting...', open: 'Connected.',
  lost: 'The connection was lost. It comes back by itself when the MiniFreak is there again.', failed: 'Not connected.',
};
/** True where this app can open the link at all. */
export const linkAvailable = () => usbAvailable();

export class MiniFreakLink extends Emitter {
  constructor(g, { usb = g?.demo ? fakeUsb({ allowed: true }) : globalThis.navigator?.usb, timeout = 1500 } = {}) {
    super();
    Object.assign(this, { g, usb, timeout, state: usbAvailable(usb) ? 'idle' : 'unsupported', why: '', unit: null, id: 0, line: Promise.resolve(), wanted: null, frames: new X.Frames(), said: 0, closed: false });
    // playing: the sound playing as we know it; seen: the page's preset as last looked at; todo: changes not sent yet
    Object.assign(this, { playing: null, seen: null, todo: new Map(), stores: new Map(), sent: new Map(), doubt: new Set(), follows: false });
    if (this.state === 'unsupported') return;
    this.port = new UsbPort({ vendorId: X.VENDOR, productId: X.PRODUCT, usb });
    this.port.on('data', (b) => this.heard(b));
    this.port.on('state', (s) => { if (s === 'lost') this.drop(); });
    this.port.on('back', () => { this.auto(); });
    this.offs = [
      g?.on?.('object', (key) => { if (key === 'preset') this.look(); }),
      g?.on?.('destroyed', () => this.dispose()),
    ];
  }

  say(state, why = '') { this.state = state; this.why = why; this.emit('change', this); }
  get open() { return this.state === 'open'; }

  // ---------------------------------------------------------------- open and close
  auto() {
    if (this.state === 'unsupported' || this.open || this.closed || this.left) return Promise.resolve(false);
    return this.connect({ ask: false }).then(() => true, () => false);
  }

  connect({ ask = false } = {}) {
    if (this.open) return Promise.resolve(this);
    if (this.state === 'unsupported') return Promise.reject(new UsbError('unsupported', STATE_TEXT.unsupported));
    if (this.connecting) return this.connecting;
    const was = this.state;
    this.left = false;
    this.connecting = (async () => {
      this.say('opening');
      try {
        await this.port.open({ ask });
        this.frames = new X.Frames(); this.line = Promise.resolve();
        await this.raw(M.here());
        clearInterval(this.beat);
        this.beat = setInterval(() => { this.tick(); }, HERE);
        this.beat?.unref?.();
        const texts = (await this.ask((id) => M.versions(id), 'versions')).texts;
        this.unit = texts.map((t) => t.trim());
        if (!this.unit.some((t) => VERSION.test(t))) throw new UsbError('other', `This editor is for MiniFreak OS 5. The unit says ${this.unit.join(', ') || 'nothing'}.`);
        this.say('open');
      } catch (err) {
        clearInterval(this.beat);
        await this.port.close();
        const quiet = !ask && err.code === 'not-allowed';
        this.say(quiet ? (was === 'lost' ? 'lost' : 'idle') : 'failed', quiet ? '' : err.message);
        throw err;
      }
      this.first().catch(() => {});
      return this;
    })().finally(() => { this.connecting = null; });
    return this.connecting;
  }

  /** What the pages show first: the settings, and the sound playing unless the page holds one already. */
  async first() {
    const { g } = this;
    if (!g?.setObjectData) return;
    g.setObjectData('global', await this.settings());
    const d = await this.preset(X.PLAYING);
    this.playing = d;
    if (!g.loadedKeys?.has('preset')) this.show(d); else this.look();
  }

  async disconnect() { this.left = true; this.drop('closed'); await this.port?.close(); this.say('idle'); }
  drop(state = 'lost') {
    clearInterval(this.beat); clearTimeout(this.again); clearTimeout(this.asking); this.asking = null;
    this.todo.clear(); this.sent.clear(); this.doubt.clear(); this.playing = null; this.follows = false;
    this.wanted?.no(new UsbError('lost', 'The connection to the MiniFreak was lost.'));
    this.wanted = null;
    if (state === 'lost' && this.state !== 'opening') this.say('lost');
  }
  dispose() { this.closed = true; this.offs?.forEach((f) => f?.()); clearTimeout(this.drawn); this.drop('closed'); return this.port?.dispose(); }

  // ---------------------------------------------------------------- messages
  raw(b) {
    const why = X.refused(b);
    if (why) return Promise.reject(new Error(`Not sent: ${why}.`));
    this.said = Date.now();
    return this.port.send(b);
  }
  tick() {
    const away = Date.now() - this.said > AWAY + HERE;
    this.raw(M.here()).catch(() => {});
    if (away && this.open && this.follows) this.refresh(); // the browser held our timer (a hidden tab): changes may be missing
  }

  /** One question at a time: build(id) -> the frame; the answers of `kind` until take(answer) gives something. */
  ask(build, kind, take = (a) => a, timeout = this.timeout) {
    const run = this.line.then(async () => {
      if (this.port.state !== 'open') throw new UsbError('lost', 'The MiniFreak is not connected.');
      if (Date.now() - this.said > HERE) await this.raw(M.here());
      const id = (this.id = (this.id % 0x3fff) + 1);
      let timer; let arm;
      const done = new Promise((yes, no) => {
        arm = () => { clearTimeout(timer); timer = setTimeout(() => no(new UsbError('timeout', 'The MiniFreak does not answer.')), timeout); };
        this.wanted = { no, hear: (a) => {
          if (a.id !== id) return;
          if (a.kind !== kind) { if (a.kind === 'done') no(new UsbError('refused', `The MiniFreak refused this (${a.error ?? a.status}).`)); return; }
          arm();
          try { const r = take(a); if (r !== undefined) yes(r); } catch (err) { no(err); }
        } };
        arm();
      });
      done.catch(() => {});
      try { await this.raw(build(id)); return await done; } finally { clearTimeout(timer); this.wanted = null; }
    });
    this.line = run.catch(() => {});
    return run;
  }
  heard(packet) {
    for (const f of this.frames.feed(packet)) {
      if (f.channel === 0) { const a = X.answer(f.content); if (a) this.wanted?.hear(a); } else if (f.channel === 1) this.turned(X.changes(f.content));
    }
  }

  // ---------------------------------------------------------------- presets
  async file(n, type, length) {
    for (let left = 2; ; left--) {
      try {
        const out = new Uint8Array(length); let have = 0;
        return await this.ask((id) => M.read(id, n, type, length), 'data', (a) => {
          if (a.status) throw new UsbError('refused', `The MiniFreak refused this (${a.status}).`);
          if (a.offset !== have || a.offset + a.data.length > length || !a.data.length) throw new UsbError('timeout', 'A part of the answer is missing.');
          out.set(a.data, a.offset); have += a.data.length;
          return have === length ? out : undefined;
        });
      } catch (err) { if (!left || err.code !== 'timeout') throw err; }
    }
  }
  async preset(n) {
    const d = await this.file(n, X.FILE.preset, X.PRESET_BYTES);
    if (!P.isPreset(d)) throw new Error('The MiniFreak sent something else than a preset.');
    return d;
  }
  /** The start of a preset: its name and type. */
  name(n) { return this.file(n, X.FILE.header, X.HEADER_BYTES); }

  /** The parts of a preset, each answered; a part that went missing: all of it again. */
  async write(n, d) {
    if (!P.isPreset(d) || !P.checkOk(d)) throw new Error('This is not a whole preset: nothing was sent.');
    for (let left = 2; ; left--) {
      try {
        for (let at = 0; at < d.length; at += X.CHUNK) {
          const part = d.subarray(at, at + X.CHUNK); const last = at + X.CHUNK >= d.length;
          await this.ask((id) => M.write(id, n, at === 0, part), 'done', (a) => { if (a.status) throw new UsbError('refused', `The MiniFreak refused the preset (${a.error ?? a.status}).`); return true; }, last ? 5000 : this.timeout);
        }
        return;
      } catch (err) { if (!left || err.code !== 'timeout') throw err; await wait(100); }
    }
  }
  async play(d) {
    const x = P.sealed(d);
    this.todo.clear();
    await this.write(X.PLAYING, x);
    this.playing = x;
    this.look();
  }
  store(n, d) {
    if (!(n >= 0 && n < PRESETS)) return Promise.reject(new Error('No such place.'));
    const job = (async () => {
      const x = P.sealed(d, n);
      await this.write(n, x);
      return P.sameSound(await this.preset(n), x);
    })();
    const entry = { job, taken: false };
    this.stores.set(n, entry);
    const tell = (text) => { if (!entry.taken) toast(text, 'warn', 8000); };
    job.then((ok) => { if (!ok) tell(`The MiniFreak did not keep preset ${slotName(n)}. Store it again.`); }, (err) => tell(`Preset ${slotName(n)} was not stored: ${err.message}`)).finally(() => { if (this.stores.get(n) === entry) this.stores.delete(n); });
    return job;
  }
  /** The result of the store just made into place n (the editor asks: slots.stored). */
  async stored(n, d) {
    const e = this.stores.get(n);
    if (e) { e.taken = true; return e.job; }
    return P.sameSound(await this.preset(n), P.sealed(d, n));
  }

  // ---------------------------------------------------------------- live changes from here
  data() { return this.g?.objectData?.preset ?? null; }
  /** The page holds a new preset: what follows is counted from it. */
  look() {
    const d = this.data();
    this.seen = d ? Uint8Array.from(d) : null;
    this.follows = !!(d && this.playing && !P.differences(d, this.playing).length);
  }
  show(d) { this.g.setObjectData('preset', d); }

  /** After a control moved: what changed on the page goes out, and nothing else. */
  edit(p) {
    if (!this.open) return;
    this.also = p?.id;
    if (!this.noted) { this.noted = true; queueMicrotask(() => { this.noted = false; this.note(); }); }
  }
  note() {
    const d = this.data();
    if (!d || !this.open) return;
    const list = this.seen ? P.differences(this.seen, d) : this.also === undefined ? [] : [[this.also, P.valueOf(d, this.also)]];
    this.seen = Uint8Array.from(d);
    if (list.length) this.set(list);
  }
  set(list) {
    if (!this.open) return Promise.resolve();
    for (const [id, v] of list) { this.todo.set(id, v); if (this.playing) P.putValue(this.playing, id, v); }
    return (this.pumping ??= this.pump().finally(() => { this.pumping = null; }));
  }
  async pump() {
    try {
      while (this.todo.size && this.open) {
        const part = [...this.todo].slice(0, X.PER_MESSAGE);
        const t = Date.now(); for (const [id] of part) { this.todo.delete(id); this.sent.set(id, t); }
        await this.ask((id) => M.set(id, part), 'done', () => true);
      }
    } catch (err) {
      this.todo.clear();
      if (err.code !== 'lost') toast(`The MiniFreak did not take a change: ${err.message}`, 'warn', 5000);
    }
  }

  // ---------------------------------------------------------------- changes on the unit
  turned(list) {
    const g = this.g; if (!g?.objectData) return;
    if (this.noted) this.note();
    let sound = false, settings = false;
    for (const { id, value } of list) {
      if (id === 0x7012) { clearTimeout(this.again); this.again = setTimeout(() => this.reload(), 250); continue; }
      if (typeof value !== 'number' || this.todo.has(id)) continue;
      // told while our own value for it was on its way (a new oscillator or effect type brings its values): ask which one stands
      if (Date.now() - (this.sent.get(id) ?? 0) < JUST) { this.doubt.add(id); this.asking ??= setTimeout(() => this.settle(), JUST); continue; }
      if (id >> 12 === 9) { if (g.objectData.global && P.putSetting(g.objectData.global, id & 0xfff, value)) settings = true; continue; }
      if (P.placeOf(id) < 0) continue;
      if (this.playing) P.putValue(this.playing, id, value);
      if (g.objectData.preset) { P.putValue(g.objectData.preset, id, value); if (this.seen) P.putValue(this.seen, id, value); sound = true; }
    }
    if (sound) this.redraw('preset');
    if (settings) this.redraw('global');
  }
  async settle() {
    const ids = [...this.doubt]; this.doubt.clear(); this.asking = null;
    try {
      for (let i = 0; i < ids.length; i += X.PER_MESSAGE) {
        const part = ids.slice(i, i + X.PER_MESSAGE); const { values } = await this.ask((id) => M.get(id, part), 'values');
        for (const v of values) this.sent.delete(v.id);
        this.turned(values.filter((v) => v.ok));
      }
    } catch { /* lost: read again with the next connection */ }
  }
  redraw(key) {
    (this.drawing ??= new Set()).add(key);
    this.drawn ??= setTimeout(() => { this.drawn = null; const keys = [...this.drawing]; this.drawing.clear(); for (const k of keys) this.g.emit?.('object', k); }, 80);
  }
  /** Another preset was chosen on the unit: shown here too, unless the page holds a sound of its own. */
  async reload() {
    try {
      const mine = this.follows || !this.g.loadedKeys?.has('preset');
      const d = await this.preset(X.PLAYING);
      this.playing = d;
      if (mine) this.show(d); else this.look();
    } catch { /* the next one shows it */ }
  }
  /** The values alone (a name typed on the page stays). */
  async refresh() {
    if (this.refreshing) return;
    this.refreshing = true;
    try {
      const d = await this.preset(X.PLAYING); const now = this.data();
      if (now && this.follows && !this.todo.size && !this.noted) {
        const list = P.differences(now, d); for (const [id, v] of list) P.putValue(now, id, v);
        this.playing = d;
        if (list.length) this.redraw('preset');
      }
    } catch { /* the next tick */ } finally { this.refreshing = false; }
  }

  // ---------------------------------------------------------------- settings
  async settings() {
    const d = new Uint8Array(P.SETTINGS_BYTES);
    for (let i = 0; i < X.SETTING_IDS.length; i += X.PER_MESSAGE) {
      const ids = X.SETTING_IDS.slice(i, i + X.PER_MESSAGE).map((n) => 0x9000 | n);
      const { values } = await this.ask((id) => M.get(id, ids), 'values');
      for (const n of ids) { const v = values.find((x) => x.id === n && x.ok); if (!v) throw new Error('A setting was not answered.'); P.putSetting(d, n & 0xfff, v.value); }
    }
    return d;
  }
}

const links = new WeakMap();
export function linkOf(g) { let l = links.get(g); if (!l) { l = new MiniFreakLink(g, g.usbForTest ? { usb: g.usbForTest } : {}); links.set(g, l); } return l; }
/** The open session; a click may open Chrome's chooser. */
export async function ready(g) { const l = linkOf(g); if (!l.open) await l.connect({ ask: true }); return l; }
