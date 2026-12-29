// A Nord Modular G2 for demo mode and the tests: slots, memory, performance, settings and every message the editor sends, on a
// pretend WebUSB and as SysEx. By the rules its OS follows (tests/clavia-g2-emu.test.js runs the same edits against the OS).
import * as F from './clavia-g2-format.js';
import * as X from './clavia-g2-protocol.js';
import * as S from './clavia-g2-sysex.js';
import * as D from './clavia-g2-data.js';
import { MODULES } from './clavia-g2-modules.js';
import { fromCommon } from './clavia-g2-translate.js';

const copy = (p) => structuredClone(p), OK = 0x7f;
const text = (b, at) => X.nameAt(b, at);
export function demoPatch(n) {
  const c = { name: ['Warm Bass', 'Slow Pad', 'Bright Lead', 'Pluck', 'Hollow Keys', 'Sweep'][n % 6] + (n > 5 ? ` ${n + 1}` : ''), voice: { mode: n % 3 ? 'poly' : 'mono', bendUp: 2 }, osc: [{ wave: ['saw', 'square', 'triangle', 'sine'][n % 4], level: 0.8 }, { wave: 'saw', level: 0.6, fine: 6 + n, coarse: n % 2 ? 12 : 0 }],
    filter: { type: 'lpf', slope: 24, cutoff: 0.3 + (n % 5) * 0.1, resonance: (n % 4) * 0.2, keyTrack: 1, envDepth: 0.4, env: { attack: 0.02, decay: 0.4, sustain: 0.3, release: 0.3 } }, amp: { level: 0.8, env: { attack: n % 6 === 1 ? 0.6 : 0.02, decay: 0.5, sustain: 0.7, release: 0.4 } }, pitch: n % 2 ? { lfo1: 0.05 } : {}, lfo: [{ wave: 'triangle', rate: 0.5 }], effects: n % 3 === 1 ? { reverb: { level: 0.4, time: 0.6 } } : {} };
  const p = D.unpackPatch(fromCommon(c, D.packPatch(F.emptyPatch())).data), filter = p.areas[F.VOICE].modules.find((m) => m.type === 51), t = { area: F.VOICE, module: filter.index, param: 0 };
  p.head.category = [3, 10, 8, 12, 9, 12][n % 6]; p.knobs[0] = { ...t, led: 0 }; p.knobs[1] = { ...t, param: 4, led: 0 }; p.controls.push({ cc: 74, ...t }); p.morphs = p.morphs.map((l) => [...l, { ...t, morph: 0, range: 30 }]); return p;
}

export class FakeG2 {
  constructor({ count = 9 } = {}) {
    this.store = [new Map(), new Map()]; for (let i = 0; i < count; i++) { const p = demoPatch(i); this.store[0].set(i, { name: p.name, category: p.head.category, body: S.patchBody(p) }); }
    this.slots = Array.from({ length: 4 }, (_, i) => ({ version: i + 1, patch: demoPatch(i) })); this.perf = F.emptyPerf('Demo'); this.perf.slots[0].on = 1; this.settings = D.initSettings(); this.news = []; this.log = []; this.next = 5;
    const patches = this.slots.map((s) => s.patch); this.store[1].set(0, { name: 'Demo', category: 0, body: S.perfBody(this.perf, patches) });
    Object.assign(this, { vendorId: X.VENDOR, productId: X.PRODUCT, opened: false, configuration: null, configurations: [{ configurationValue: 1 }], here: true, out: { 1: [], 2: [] }, readers: { 1: [], 2: [] }, bytes: [] });
    this.faces = [{ interfaceNumber: 0, alternates: [{ interfaceClass: 0xff, endpoints: [{ direction: 'in', type: 'interrupt', endpointNumber: 1, packetSize: 16 }, { direction: 'in', type: 'bulk', endpointNumber: 2, packetSize: 64 }, { direction: 'out', type: 'bulk', endpointNumber: 3, packetSize: 64 }] }] }];
  }
  // ---- the device as a page sees it
  gone() { if (!this.here) throw Object.assign(new Error('The device was disconnected.'), { name: 'NotFoundError' }); }
  async open() { this.gone(); this.opened = true; }
  async selectConfiguration() { this.gone(); this.configuration = { interfaces: this.faces }; }
  async claimInterface() { this.gone(); }
  async releaseInterface() { this.gone(); }
  async clearHalt() { this.gone(); }
  async close() { this.opened = false; this.bytes = []; this.out = { 1: [], 2: [] }; for (const k of [1, 2]) for (const r of this.readers[k].splice(0)) r.no(Object.assign(new Error('closed'), { name: 'AbortError' })); }
  transferIn(n) { try { this.gone(); } catch (e) { return Promise.reject(e); } return new Promise((yes, no) => { this.readers[n].push({ yes, no }); this.flush(n); }); }
  async transferOut(_n, data) {
    this.gone(); this.bytes.push(...data);
    while (this.bytes.length > 2) { const n = this.bytes[0] << 8 | this.bytes[1]; if (this.bytes.length < n) break; const f = this.bytes.splice(0, n), m = f.slice(2, -2); if (F.crc16(m) !== (f.at(-2) << 8 | f.at(-1))) continue; this.log.push(m); if (this.deaf?.(m)) continue; for (const a of this.handle(m)) this.say(a); for (const a of this.news.splice(0)) this.say(a); }
    return { status: 'ok', bytesWritten: data.length };
  }
  say(m) {
    const c = F.crc16(m), b = [...m, c >> 8, c & 255]; if (b.length <= 15) this.out[1].push(Uint8Array.from([b.length << 4 | 2, ...b])); else { this.out[1].push(Uint8Array.from([1, b.length >> 8, b.length & 255])); for (let i = 0; i < b.length; i += 64) this.out[2].push(Uint8Array.from(b.slice(i, i + 64))); }
    this.flush(1); this.flush(2);
  }
  flush(k) { while (this.out[k].length && this.readers[k].length) { const b = this.out[k].shift(); this.readers[k].shift().yes({ status: 'ok', data: new DataView(b.buffer) }); } }

  // ---- the unit
  put(i, p) { this.next = this.next % 60 + 1; this.slots[i] = { version: this.next, patch: copy(p) }; Object.assign(this.perf.slots[i], { name: p.name }); }
  handle(m) {
    const slot = m[1] & 7, c = m[3], b = m.slice(3), P = 4, sys = (...x) => [[1, 12, 0, ...x]], done = () => [[1, 8 | slot, this.slots[slot]?.version ?? 0, OK]];
    if (slot < P) {
      const s = this.slots[slot], p = s.patch, say = (...x) => [[1, 8 | slot, s.version, ...x]];
      if (c === 0x3c) return say(...F.sectionsOf(p).filter(([t]) => t !== 0x6f).flatMap((x) => x[2])); if (c === 0x28) return say(0x27, ...X.name16(p.name)); if (c === 0x6e) return say(...F.sectionsOf(p).find(([t]) => t === 0x6f)[2]);
      if (c === 0x37) { const [name, at] = text(b, 4), q = F.patchOf(F.split(b.slice(at)), name); this.put(slot, q); return [[1, 8 | slot, 0, 0x36, slot, this.slots[slot].version]]; }
      if (m[2] !== X.ANY && m[2] !== s.version) return m[1] & 0x10 ? [] : done(); this.edits(p, b); F.settle(p); return m[1] & 0x10 ? [] : done();
    }
    const [, x, y, z] = b, store = this.store[x], at = (bk, pl) => bk * 128 + pl, result = (t, bk, pl, code) => sys(0x0d, t, bk, pl, 0, code), locked = this.settings[D.AT.protect] & 128;
    if (c === 0x35) return sys(0x36, x, this.slots[x].version); if (c === 0x02) return sys(...D.settingsOut(this.settings)); if (c === 0x04) return sys(0x04, 0x05, ...this.slots.map((s) => (s.patch.head.mono ? 1 : s.patch.head.voices)));
    if (c === 0x10) { this.slots.forEach((s, i) => { this.perf.slots[i].name = s.patch.name; }); return sys(0x29, ...X.name16(this.perf.name), ...F.perfSection(this.perf)); } if (c === 0x5e) return sys(...F.globalSection(this.perf));
    if (c === 0x03) { const d = D.settingsIn(b, 0); d.set(this.settings.slice(D.AT.mode, D.AT.mode + 2), D.AT.mode); d[D.AT.clock] &= 0x60; d[D.AT.gain] = Math.min(32, d[D.AT.gain]); this.settings = d; return done(); }
    if (c === 0x3e) { this.settings[D.AT.mode] = x ? 128 : 0; return done(); }
    if (c === 0x29) { this.perf.name = text(b, 1)[0]; return done(); } if (c === 0x11) { const k = this.perf.knobs, name = this.perf.name; F.perfFrom(b.slice(3), this.perf); this.perf.name = name; this.perf.knobs = k; return done(); }
    if (c === 0x1c) { this.perf.knobs[b[4] << 8 | b[5]] = { area: x >> 2 & 3, slot: x >> 4 & 3, led: x >> 6, module: y, param: z }; return done(); } if (c === 0x1d) { this.perf.knobs[x << 8 | y] = null; return done(); }
    if (c === 0x09) { this.perf.focus = x; return done(); } if (c === 0x3f) { this.perf[['run', 'tempo', 'global'][y]] = z; return done(); }
    if (c === 0x1a) { const [name, e] = text(b, 2), list = F.split(b.slice(e)), g = S.perfOf(list, name); if ([0x69, 0x6f].some((t) => list.filter((x) => x[0] === t).length !== 4)) return [[1, 0, 1, 0x7e, 3]]; this.perf = g.perf; g.patches.forEach((p, i) => this.put(i, p)); return done(); }
    if (c === 0x14) {
      const out = []; let prev = -2; for (let n = at(y, z), k = 0; n < (x ? 8 : 32) * 128; n++) { const it = store.get(n); if (!it) continue; if (k++ === 40) { out.push(5); return sys(0x13, 0, 0, 0x16, x, y, ...out); } out.push(...(n === prev + 1 && n % 128 ? [] : [3, n >> 7, n & 127]), ...X.name16(it.name), it.category || 0); prev = n; }
      return sys(0x13, 0, 0, 0x16, x, y, ...out, 4);
    }
    if (c === 0x17) { const it = store.get(at(y, z)); if (!it) return sys(0x18, x, y, z); const n = it.body.length + 1; return sys(0x19, x, y, z, ...X.name16(it.name), n >> 8, n & 255, 0x17, 0, ...it.body); }
    if (c === 0x19) { if (locked) return sys(0x18, 1, x, y, z); const [name, e] = text(b, 4), body = b.slice(e + 4), g = S.fromBody(body, name); store.set(at(y, z), { name, category: g.patch?.head.category || 0, body }); return sys(0x18, 0, x, y, z, 0x13, 0, 0, 0x16, 0, 0, 3, y, z, ...X.name16(name), g.patch?.head.category || 0); }
    if (c === 0x0a) { const t = x === P ? 1 : 0, it = this.store[t].get(at(y, z)); if (!it) return result(t, y, z, 1); const g = S.fromBody(it.body, it.name); if (t) { this.perf = g.perf; g.patches.forEach((p, i) => this.put(i, p)); } else { this.put(x, g.patch); Object.assign(this.perf.slots[x], { bank: y, place: z }); } return result(t, y, z, 0); }
    if (c === 0x0b) { const t = x === P ? 1 : 0; if (locked) return result(t, y, z, 4); const p = this.slots[x]?.patch; this.store[t].set(at(y, z), t ? { name: this.perf.name, category: 0, body: S.perfBody(this.perf, this.slots.map((s) => s.patch)) } : { name: p.name, category: p.head.category, body: S.patchBody(p) }); return result(t, y, z, 2); }
    if (c === 0x0c) { if (locked) return result(x, y, z, 4); store.delete(at(y, z)); return result(x, y, z, 5); }
    return done();
  }
  /** The edit commands of one message, one after the other. */
  edits(p, b) {
    for (let i = 0; i < b.length;) {
      const c = b[i], [x, y, z, w, v, u] = b.slice(i + 1, i + 7), A = p.areas[x], M = (a, n) => p.areas[a]?.modules.find((m) => m.index === n), mod = M(x, y);
      const cur = p.head.variation, put = (a, n, k, val, vr) => { if (a === F.SET) { p.settings[n - 1][vr][k] = val; return; } const m = M(a, n); if (!m) return; m.vars[vr][k] = val; if (vr === cur) m.values[k] = val; };
      if (c === 0x40) { put(x, y, z, w, v); i += 6; } else if (c === 0x6a) { F.focus(p, x); i += 2; } else if (c === 0x27) { const [t, e] = text(b, i + 1); p.name = t; i = e; }
      else if (c === 0x21 || c === 0x6f) { const n = b[i + 1] << 8 | b[i + 2], q = F.patchOf([[c, b.slice(i + 3, i + 3 + n)]]); if (c === 0x21) { const vr = p.head.variation; p.head = q.head; p.head.variation = vr; } else p.text = q.text; i += 3 + n; }
      else if (c === 0x30) { const k = MODULES[x].modes.length, [name, e] = text(b, i + 9 + k), m = F.newModule(x, z, w, v, name); m.color = u; m.uprate = b[i + 7]; m.leds = b[i + 8]; m.labels = []; b.slice(i + 9, i + 9 + k).forEach((t, n) => { m.values[m.vars[0].length + n] = t; }); p.areas[y].modules.push(m); i = e; }
      else if (c === 0x32) { A.modules = A.modules.filter((m) => m.index !== y); i += 3; } else if (c === 0x33) { const [t, e] = text(b, i + 3); mod.name = t; i = e; } else if (c === 0x34) { mod.x = z; mod.y = w; i += 5; } else if (c === 0x31) { mod.color = z; i += 4; } else if (c === 0x2a) { mod.uprate = z; i += 4; }
      else if (c === 0x2b) { mod.values[mod.vars[0].length + z] = w; i += 5; } else if (c === 0x42) { const d = b.slice(i + 4, i + 4 + z), list = readLabels(d); if (x === F.SET) p.labels = list; else mod.labels = list; i += 4 + z; }
      else if (c === 0x50 || c === 0x51 || c === 0x54) { const a = c === 0x51 ? x : x >> 3 & 1, cable = { color: x & 7, from: y, fromPin: z & 63, fromOut: z >> 6 & 1, to: w, toPin: v & 63 }, hit = (o) => o.from === cable.from && o.fromPin === cable.fromPin && o.fromOut === cable.fromOut && o.to === cable.to && o.toPin === cable.toPin, L = p.areas[a]; if (c === 0x50) L.cables.push(cable); else if (c === 0x51) L.cables = L.cables.filter((o) => !hit(o)); else L.cables.forEach((o) => { if (hit(o)) o.color = cable.color; }); i += 6; }
      else if (c === 0x22) { p.controls = p.controls.filter((o) => o.cc !== w && !(o.area === x && o.module === y && o.param === z)); p.controls.push({ cc: w, area: x, module: y, param: z }); i += 5; } else if (c === 0x23) { p.controls = p.controls.filter((o) => o.cc !== x); i += 2; }
      else if (c === 0x25) { p.knobs[w << 8 | v] = { area: z >> 6, module: x, param: y, led: z >> 4 & 3 }; i += 6; } else if (c === 0x26) { p.knobs[x << 8 | y] = null; i += 3; }
      else if (c === 0x43) { const [vr] = b.slice(i + 7, i + 8), l = p.morphs[vr].filter((o) => !(o.area === x && o.module === y && o.param === z && o.morph === w)); if (v) l.push({ area: x, module: y, param: z, morph: w, range: u ? -v : v }); p.morphs[vr] = l; i += 8; }
      else if (c === 0x4d) { const n = b[i + 1] << 8 | b[i + 2], r = new F.Bits(b.slice(i + 3, i + 3 + n)), a = r.get(2), k = r.get(8), vars = r.get(8); for (let j = 0; j < k; j++) { const index = r.get(8), q = r.get(7); for (let e = 0; e < vars; e++) { const vr = r.get(8); for (let t = 0; t < q; t++) put(a, index, t, r.get(7), vr); } } i += 3 + n; } else throw new Error(`The demo G2 does not know command ${c?.toString(16)}.`);
    }
  }
  // ---- something done on the unit itself
  turn(slot, t, value) { const s = this.slots[slot], v = s.patch.head.variation, m = [0x40, t.area, t.module, t.param, value, v]; this.edits(s.patch, m); this.say([1, slot, s.version, ...m]); }
  choose(slot, bank, place) { this.handle([1, 0x2c, X.ANY, 0x0a, slot, bank, place]); this.say([1, 4, 0, 0x38, slot, this.slots[slot].version]); }

  // ---- MIDI
  midi(m) {
    if (S.isRequest(m)) {
      const [, , , , c, a, i] = m, id = 0, stored = (t) => { const it = this.store[t].get(a * 128 + i); return it ? S.dump({ type: t ? S.TYPE.perf : S.TYPE.patch, slot: S.STORED, name: it.name, body: it.body, id }) : null; };
      if (c === 0x30) return a <= 4 && !i ? S.patchDump(this.slots[a === 4 ? this.perf.focus : a].patch, a === 4 ? this.perf.focus : a, id) : null; if (c === 0x38) return a || i ? null : S.perfDump(this.perf, this.slots.map((s) => s.patch), id); if (c === 0x31) return stored(0); if (c === 0x39) return stored(1); return null;
    }
    if (S.isDump(m)) { (this.parts ||= []).push(Array.from(m)); if (S.isLast(m)) { for (const x of S.undump(this.parts)) { if (x.patch) { if (x.slot < 4) this.put(x.slot, x.patch); } else { this.perf = x.perf; x.patches.forEach((p, k) => this.put(k, p)); } } this.parts = []; } }
    return null;
  }
}
const readLabels = (d) => { const p = F.patchOf([[0x5b, sectionWith(d)]]); return p.labels; };
function sectionWith(d) { const b = new F.Bits().put(2, F.SET).put(8, 1).put(8, 1).put(8, d.length); for (const x of d) b.put(8, x); b.align(); return b.d; }

/** navigator.usb with one unit on it. allowed: the user chose it before. */
export function fakeUsb({ allowed = false, unit = new FakeG2() } = {}) {
  const heard = { connect: new Set(), disconnect: new Set() };
  return {
    unit, asked: 0, async getDevices() { return allowed && unit.here ? [unit] : []; }, async requestDevice() { this.asked++; if (!unit.here) throw Object.assign(new Error('No device selected.'), { name: 'NotFoundError' }); allowed = true; return unit; },
    addEventListener(k, f) { heard[k]?.add(f); }, removeEventListener(k, f) { heard[k]?.delete(f); },
    pull() { unit.here = false; for (const f of [...heard.disconnect]) f({ device: unit }); for (const k of [1, 2]) for (const r of unit.readers[k].splice(0)) r.no(Object.assign(new Error('gone'), { name: 'NetworkError' })); },
    plug() { unit.here = true; unit.opened = false; for (const f of [...heard.connect]) f({ device: unit }); },
  };
}
/** The unit on the pretend MIDI ports of demo mode. */
export function simulator(unit = new FakeG2()) { return { state: unit, handle(b) { if (b[0] !== 0xf0) return null; const out = unit.midi(b); return out && out.map((x) => Array.from(x)); } }; }
