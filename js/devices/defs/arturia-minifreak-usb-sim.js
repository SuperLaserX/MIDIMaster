// A MiniFreak on a pretend WebUSB: the demo, and the tests. It answers the messages of arturia-minifreak-protocol.js as the
// unit's OS does (compared in tests/arturia-minifreak-link-emu.test.js); nothing else gets an answer.

import * as X from './arturia-minifreak-protocol.js';
import * as P from './arturia-minifreak-preset.js';

const varint = (v) => { if (v < 0) { const out = []; let x = BigInt.asUintN(64, BigInt(v)); while (x > 127n) { out.push(Number(x & 127n) | 128); x >>= 7n; } return [...out, Number(x)]; } const out = []; while (v > 127) { out.push((v & 127) | 128); v >>>= 7; } return [...out, v]; };
const f = (n, v) => (typeof v === 'number' ? [...varint(n << 3), ...varint(v)] : [...varint((n << 3) | 2), ...varint(v.length), ...v]);
const text = (s) => [...new TextEncoder().encode(s)];

export function demoPresets() {
  const store = new Map();
  const make = (n, name, values) => { const d = P.initPreset(); d.fill(0, P.AT.name, P.AT.name + P.NAME); d.set(text(name), P.AT.name); for (const [id, v] of values) P.putValue(d, id, v); store.set(n, P.sealed(d, n)); };
  make(0, 'Demo Keys', [[0x1003, 1100], [0x1019, 21000], [0x101e, 14000]]);
  make(1, 'Demo Bass', [[0x1001, -8192], [0x1019, 9000], [0x101a, 12000], [0x104f, 0]]);
  make(2, 'Demo Pad', [[0x101d, 18000], [0x1020, 20000], [0x2000, 32767], [0x2004, 16000]]);
  return store;
}

export class FakeMiniFreak {
  constructor({ presets = demoPresets(), version = 'app: 5.0.1.2787' } = {}) {
    Object.assign(this, { presets, version, vendorId: X.VENDOR, productId: X.PRODUCT, opened: false, configuration: null, configurations: [{ configurationValue: 1 }], here: true, staged: null, frames: new X.Frames(), out: [], readers: [], log: [], lose: null });
    this.playing = Uint8Array.from(presets.get(0) ?? P.initPreset());
    this.settings = new Map(X.SETTING_IDS.map((n) => [n, 0]));
    this.faces = [{ interfaceNumber: 0, claimed: false, alternates: [{ interfaceClass: 0xff, endpoints: [{ direction: 'in', type: 'bulk', endpointNumber: 3, packetSize: 64 }, { direction: 'out', type: 'bulk', endpointNumber: 4, packetSize: 64 }] }] },
      { interfaceNumber: 1, claimed: false, alternates: [{ interfaceClass: 0xfe, endpoints: [] }] }];
  }
  // ---- the device as a page sees it
  gone() { if (!this.here) throw Object.assign(new Error('The device was disconnected.'), { name: 'NotFoundError' }); }
  async open() { this.gone(); this.opened = true; }
  async selectConfiguration() { this.gone(); this.configuration = { interfaces: this.faces }; }
  async claimInterface(n) { this.gone(); const x = this.faces.find((i) => i.interfaceNumber === n); x.claimed = true; }
  async releaseInterface(n) { this.gone(); this.faces.find((i) => i.interfaceNumber === n).claimed = false; }
  async clearHalt() { this.gone(); }
  async close() { this.opened = false; this.frames = new X.Frames(); this.out = []; for (const r of this.readers.splice(0)) r.no(Object.assign(new Error('closed'), { name: 'AbortError' })); }
  transferIn() { try { this.gone(); } catch (e) { return Promise.reject(e); } return new Promise((yes, no) => { this.readers.push({ yes, no }); this.flush(); }); }
  async transferOut(_n, data) {
    this.gone();
    const b = Uint8Array.from(data); this.log.push(b);
    for (const x of this.frames.feed(b)) {
      if (x.channel || this.deaf?.(x.content)) continue;
      const r = this.handle(x.content); for (const c of r) this.say(0, c);
      if (!this.here) this.gone();
    }
    return { status: 'ok', bytesWritten: b.length };
  }
  say(channel, content) { const b = X.frame(channel, content); for (let i = 0; i < b.length; i += 64) this.out.push(b.slice(i, i + 64)); this.flush(); }
  flush() { while (this.out.length && this.readers.length) { const b = this.out.shift(); this.readers.shift().yes({ status: 'ok', data: new DataView(b.buffer) }); } }

  // ---- the unit
  handle(c) {
    const id = X.at(c, 1); const answer = (n, v) => [Uint8Array.from([...f(1, id), ...f(n, v)])];
    if (X.at(c, 3, 1)) return answer(3, f(1, f(2, f(10, f(1, [...f(1, text(this.version)), ...f(2, text('proto: 1'))])))));
    const read = X.at(c, 3, 2, 1, 12), write = X.at(c, 3, 2, 1, 11);
    const file = (v) => answer(3, f(2, f(2, v)));
    if (read) {
      const p = X.at(read, 1), n = p[0] | (p[1] << 8), size = X.at(read, 4); const d = this.at(n).subarray(0, size); const out = [];
      for (let o = 0; o < d.length; o += X.CHUNK) out.push(...file([...f(1, 0), ...f(12, [...f(1, d.subarray(o, o + X.CHUNK)), ...f(2, o), ...f(3, d.length)])]));
      return out;
    }
    if (write) {
      const p = X.at(write, 1), n = p[0] | (p[1] << 8), part = X.at(write, 4);
      if (X.at(write, 3) === 1) this.staged = { n, bytes: [] };
      if (this.staged?.n !== n) return file([...f(1, 1), ...f(2, 1)]);
      this.staged.bytes.push(...part);
      if (this.staged.bytes.length >= X.PRESET_BYTES) { const d = Uint8Array.from(this.staged.bytes); this.staged = null; if (!P.checkOk(d)) return file([...f(1, 1), ...f(2, 2)]); if (n === X.PLAYING) this.playing = d; else this.presets.set(n, d); }
      return file(f(1, 0));
    }
    const get = X.at(c, 4, 1, 12), set = X.at(c, 4, 1, 13); const items = (b) => (X.decode(b) ?? []).map((x) => x[1]);
    if (get) return answer(4, f(2, f(12, items(get).flatMap((x) => { const n = X.at(x, 1) ?? 0; return f(1, [...f(1, f(1, n)), ...f(2, 1), ...f(3, f(4, this.value(n)))]); }))));
    if (set) { for (const x of items(set)) this.put(X.at(x, 1, 1) ?? 0, ((X.at(x, 3, 4) ?? 0) << 16) >> 16); return answer(4, f(2, f(13, f(1, 1)))); }
    return [];
  }
  at(n) { if (n === X.PLAYING) return this.playing; const d = this.presets.get(n); if (d) return d; const x = P.sealed(P.initPreset(), n); x[P.AT.state] = 0; return x; }
  value(id) { return id >> 12 === 9 ? this.settings.get(id & 0xfff) ?? 0 : P.placeOf(id) >= 0 ? P.valueOf(this.playing, id) : 0; }
  put(id, v) { if (id >> 12 === 9) this.settings.set(id & 0xfff, v); else P.putValue(this.playing, id, v); }
  /** Something turned on the unit itself. */
  turn(list) {
    for (const [id, v] of list) this.put(id, v);
    this.say(1, Uint8Array.from([0, 0, 5, list.length, ...list.flatMap(([id, v]) => [0, id & 255, id >> 8, v & 255, (v >> 8) & 255])]));
  }
  select(n) { this.playing = Uint8Array.from(this.at(n)); this.say(1, Uint8Array.from([0, 0, 5, 1, 0, 0x12, 0x70, 0, 0])); }
}

/** navigator.usb with one unit on it. allowed: the user chose it before. */
export function fakeUsb({ allowed = false, unit = new FakeMiniFreak() } = {}) {
  const heard = { connect: new Set(), disconnect: new Set() };
  return {
    unit, asked: 0,
    async getDevices() { return allowed && unit.here ? [unit] : []; },
    async requestDevice({ filters }) { this.asked++; if (!unit.here || !filters.some((x) => x.vendorId === unit.vendorId && x.productId === unit.productId)) throw Object.assign(new Error('No device selected.'), { name: 'NotFoundError' }); allowed = true; return unit; },
    addEventListener(e, fn) { heard[e]?.add(fn); }, removeEventListener(e, fn) { heard[e]?.delete(fn); },
    unplug() { unit.here = false; unit.opened = false; unit.configuration = null; unit.staged = null; for (const r of unit.readers.splice(0)) r.no(Object.assign(new Error('The device was disconnected.'), { name: 'NetworkError' })); for (const fn of [...heard.disconnect]) fn({ device: unit }); },
    plug() { unit.here = true; for (const fn of [...heard.connect]) fn({ device: unit }); },
  };
}
