// A pretend Medusa on a pretend WebHID, for the demo and the tests: takes the reports as OS 4.0.1 does (compared with it in
// tests/polyend-medusa-emu.test.js). One working memory a kind: a read or a store replaces what plays.
import * as X from './polyend-medusa-protocol.js';
import { initSound, initSequence, sequenceBytes, checkSound, checkSequence } from './polyend-medusa-sound.js';

/** The unit's side: hear(report) -> its answers. */
export class PretendMedusa {
  constructor() { this.places = new Map(); this.playing = {}; this.pc = false; this.log = []; }
  start(area) { if (area < 2) return initSound(); if (area < 4) return sequenceBytes(initSequence()); const d = new Uint8Array(X.WAVETABLE_BYTES), v = new DataView(d.buffer); for (let i = 0; i < d.length / 2; i++) v.setInt16(2 * i, Math.round(30000 * Math.sin((2 * Math.PI * i) / 256)), true); return d; }
  get(area, place) { return this.places.get(`${area}.${place}`) ?? this.start(area); }
  hear(r) {
    this.log.push(Uint8Array.from(r)); const type = r[0] | (r[1] << 8), answer = (ok) => { const a = new Uint8Array(X.REPORT); a[0] = 8; a[2] = ok ? 1 : 0; return [a]; };
    if (type === 0x21) { this.pc = !!r[2]; return answer(true); }
    if (type === 3) { const [area, place] = [r[2], r[4]], d = this.get(area, place); this.playing[area >> 1] = d; return X.storeReports(area, place, d); }
    if (type === 4) this.gather = new X.Gather();
    if (![1, 2, 4].includes(type) || !this.gather) return [];
    try {
      const got = this.gather.add(r); if (!got) return [];
      const d = got.area < 2 ? checkSound(got.data) : got.area < 4 ? checkSequence(got.data) : got.data;
      this.places.set(`${got.area}.${got.place}`, d); this.playing[got.area >> 1] = d; return answer(true);
    } catch { return answer(false); }
  }
}
export function fakeHid({ allowed = false, unit = new PretendMedusa() } = {}) {
  const device = Object.assign(new EventTarget(), {
    vendorId: X.VENDOR, productId: X.PRODUCT, collections: [{ usagePage: X.USAGE_PAGE, usage: X.USAGE }], opened: false, unit, deaf: false,
    async open() { this.opened = true; }, async close() { this.opened = false; },
    async sendReport(id, b) {
      if (this.deaf) return;
      for (const a of unit.hear(Uint8Array.from(b))) queueMicrotask(() => this.dispatchEvent(Object.assign(new Event('inputreport'), { reportId: 0, data: new DataView(a.buffer, a.byteOffset, a.byteLength) })));
    },
  });
  const hid = Object.assign(new EventTarget(), { device, unit, getDevices: async () => (allowed ? [device] : []), requestDevice: async () => { allowed = true; return [device]; } });
  hid.pull = () => { device.opened = false; hid.dispatchEvent(Object.assign(new Event('disconnect'), { device })); };
  return hid;
}
