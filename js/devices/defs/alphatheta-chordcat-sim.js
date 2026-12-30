// A pretend Chordcat on a pretend WebHID, for the demo and the tests: takes and gives the reports as firmware 1.41 does (compared with
// it in tests/alphatheta-chordcat-emu.test.js).
import * as X from './alphatheta-chordcat-protocol.js';
import * as F from './alphatheta-chordcat-format.js';

const C = X.CMD, yes = Uint8Array.of(1), no = Uint8Array.of(0), end = Uint8Array.of(1);
/** The unit's side: hear(report) -> its answers. */
export class PretendChordcat {
  constructor() { this.projects = new Map(); this.chordsets = new Map(); this.project = F.newProject(); this.slot = X.FIRST_OWN; this.log = []; this.pick = [0, 0]; this.half = null; }
  /** Keeps a project in a place, as Save on the unit does. */
  save(slot, d) { this.projects.set(slot, F.projectBlocks(d)); }
  silent() { this.half = null; this.now = null; } // a second without a report: a half import is given up
  hear(r) {
    this.log.push(Uint8Array.from(r)); const [head, cmd] = r;
    if (head === 0xa0) { this.now = { cmd, want: X.announced(r).length, got: [] }; return [X.word(0xa8, cmd)]; }
    const n = this.now; if (!n || n.cmd !== cmd) return head === 0xa1 ? [X.word(0xaf, cmd)] : [];
    if (head === 0xa1) {
      n.got.push(...r.subarray(4, Math.min(r.length, 4 + n.want - n.got.length))); if (n.got.length < n.want) return [X.word(0xa9, cmd)];
      n.out = this.answer(cmd, Uint8Array.from(n.got)); n.reports = X.dataReports(cmd, n.out); const a = X.startReport(cmd, n.out); return [X.word(0xae, cmd), a];
    }
    if (head === 0xa8 || head === 0xa9) return n.reports?.length ? [n.reports.shift()] : [];
    this.now = null; return [];
  }
  list() { const l = [...this.projects].filter(([s]) => s !== this.slot).sort((a, b) => a[0] - b[0]); return [[this.slot, F.projectBlocks(this.project)], ...l]; }
  used() { return [...this.projects.values()].reduce((n, b) => n + b.length - 1, 0); }
  answer(cmd, d) {
    const [a, b] = d;
    switch (cmd) {
      case C.projects: { const l = this.list(), o = new Uint8Array(1 + l.length * 0x24 + 4), left = X.PATTERNS - this.used(); o[0] = l.length; l.forEach(([s, k], i) => { const at = 1 + i * 0x24, n = k.length - 1; o.set([s, n & 255, n >> 8], at); o.set(k[0].subarray(0x7a, 0x87), at + 3); }); o.set([X.PROJECTS - this.projects.size - (this.projects.has(this.slot) ? 0 : 1), left >> 8, left & 255, this.slot], o.length - 4); return o; }
      case C.readProject: { const k = this.projects.get(a); if (b === 2) return end; if (!k) return new Uint8Array(X.BLOCK).fill(255); if (b === 0) { this.next = 1; const h = Uint8Array.from(k[0]); h[2 + 0x85] = a; return h; } return k[this.next++] ?? end; }
      case C.roomForProject: return ((a << 8) | b) <= X.PATTERNS - this.used() ? yes : no;
      case C.writeProject: {
        if (d.length === X.BLOCK) { (this.half ??= []).push(d); return yes; }
        const k = this.half; this.half = null; if (a === 1 || !k) return a === 1 ? yes : no;
        for (let s = 0; s < X.PROJECTS; s++) if (!this.projects.has(s) && s !== this.slot) { this.projects.set(s, k); return yes; } return no;
      }
      case C.renameProject: return this.rename(d, this.projects, (k, t) => { k[0].set(X.ascii(t, 13), 0x7a); k[0].set(X.ascii(t, 13), 0xfb4); }, X.FIRST_OWN);
      case C.selected: return Uint8Array.of(this.pick[0] + 1, this.pick[1] + 1);
      case C.readPattern: { const p = F.patternOf(this.project, ...this.pick); p.set([this.project[F.trackAt(this.pick[0]) + 7], this.project[3], this.project[2]], 0xc05); return p; }
      case C.writePattern: this.project.set(d, F.patternAt(...this.pick)); return yes;
      case C.chordsets: { const l = [...this.chordsets].sort((x, y) => x[0] - y[0]), o = new Uint8Array(1 + l.length * 0x11 + 4); o[0] = l.length; l.forEach(([s, k], i) => { o[1 + i * 0x11] = s; o.set(k.subarray(0x72, 0x82), 2 + i * 0x11); }); o[o.length - 4] = X.CHORDSETS - l.length; return o; }
      case C.readChordset: return b === 1 ? end : this.chordsets.get(a) ?? new Uint8Array(X.BLOCK).fill(255);
      case C.roomForChordset: return this.chordsets.size < X.CHORDSETS ? yes : no;
      case C.writeChordset: { if (d.length === X.BLOCK) { this.set = d; return yes; } const k = this.set; this.set = null; if (a === 1) return yes; if (!k) return no; let s = 0; while (this.chordsets.has(s)) s++; this.chordsets.set(s, k); return yes; }
      case C.renameChordset: return this.rename(d, this.chordsets, (k, t) => { k.set(X.ascii(t, 16), 0x72); k.set(X.ascii(t, 16), 0xfb4); }, 0);
      default: return no;
    }
  }
  rename(d, map, write, first) {
    if (d[0] === 1) return (this.wait = (this.wait ?? 0) - 1) > 0 ? Uint8Array.of(1, 100 - this.wait * 20) : Uint8Array.of(3);
    if (d[1] < first) return no; const k = map.get(d[1]); if (k) write(k, X.textOf(d.subarray(2))); this.wait = 3; return yes; // (a place without a project says yes too)
  }
}
/** A Chordcat with something on it: our own notes, for the demo. */
export function demoUnit() {
  const u = new PretendChordcat(), d = F.newProject(); for (let s = 0; s < X.FIRST_OWN; s++) u.save(s, F.setProjectName(F.newProject(), `PLACE ${s + 1}`));
  F.setProjectName(d, 'DEMO');
  const put = (t, p, s, notes, gate = 3) => F.writeNotes(d, F.patternAt(t, p) + F.stepAt(s), notes.map((note) => ({ note, gate, velocity: 100 })));
  [[0, [48, 55, 60, 64]], [4, [45, 52, 60, 64]], [8, [41, 53, 57, 60]], [12, [43, 50, 55, 59]]].forEach(([s, n]) => put(0, 0, s, n, 13));
  [[0, 36], [3, 36], [4, 33], [8, 29], [11, 29], [12, 31]].forEach(([s, n]) => put(1, 0, s, [n])); [0, 4, 8, 12].forEach((s) => put(7, 0, s, [60])); [4, 12].forEach((s) => put(7, 0, s, [60, 62]));
  u.project = d; u.save(7, d); const e = Uint8Array.from(d); F.setProjectName(e, 'DEMO 2'); e[2] = 0x14; e[3] = 5; u.save(8, e);
  const c = F.newChordset(); F.setChordsetName(c, 'Demo chords'); u.chordsets.set(0, F.chordsetBlock(c)); return u;
}
export function fakeHid({ allowed = false, unit = new PretendChordcat() } = {}) {
  const device = Object.assign(new EventTarget(), {
    vendorId: X.VENDOR, productId: X.PRODUCT, collections: [{ usagePage: X.USAGE_PAGE, usage: X.USAGE }], opened: false, unit, deaf: false,
    async open() { this.opened = true; }, async close() { this.opened = false; },
    async sendReport(id, b) {
      if (this.deaf) return;
      for (const a of await unit.hear(Uint8Array.from(b))) { const r = new Uint8Array(X.REPORT); r.set(a); queueMicrotask(() => this.dispatchEvent(Object.assign(new Event('inputreport'), { reportId: 0, data: new DataView(r.buffer) }))); }
    },
  });
  const hid = Object.assign(new EventTarget(), { device, unit, getDevices: async () => (allowed ? [device] : []), requestDevice: async () => { allowed = true; return [device]; } });
  hid.pull = () => { device.opened = false; hid.dispatchEvent(Object.assign(new Event('disconnect'), { device })); };
  return hid;
}
