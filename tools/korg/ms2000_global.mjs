// The MS2000 OS 1.05 GLOBAL pages rendered by the OS itself (tools/korg/ms2000_machine.mjs): each page record
// of the global page list (35D20) is drawn by the OS page routine (00B584) for every value of the global byte
// it shows, poked into the global data in RAM (403206, the 200 bytes of the 51 dump). Global settings have no
// parameter change message, so this is how their screen texts are read.
//
//   node tools/korg/ms2000_global.mjs OUT.json
import { writeFileSync } from 'node:fs';
import { Ms2000Machine } from './ms2000_machine.mjs';

const GLOBAL = 0x403206;
const LIST = [0x35d20, 0x35e40]; // page list: 8-byte entries (record pointer, flags, group, page)
const TEXT = 0x402d92;
const BS = String.fromCharCode(92);
const ch = (c) => (c >= 32 && c < 127 ? String.fromCharCode(c) : c < 16 ? BS + (c & 7) : `{${c.toString(16)}}`);
// the index bytes of the list pages: CC map (area 8), user scale (9), program change map (10)
const INDEX = { 8: [0xfff6fd, 42], 9: [0xfff6fb, 12], 10: [0xfff6fc, 128] };

const be32 = (m, a) => ((m.mem[a] << 24) | (m.mem[a + 1] << 16) | (m.mem[a + 2] << 8) | m.mem[a + 3]) >>> 0;

/** The commands of a page record (sizes as 00AEEA computes them). */
function commands(m, p) {
  const out = [];
  for (let n = 0; n < 40; n++) {
    const b0 = m.mem[p], b1 = m.mem[p + 1];
    if (!b0 && !b1) break;
    let size;
    if ((b0 & 0xc0) === 0) size = 2 + 2 * (b0 & 7);
    else if ((b0 & 0xc0) === 0x40) size = 14;
    else {
      size = 8 + (b0 & 0x20 ? 4 : 0) + (b0 & 0x02 ? 2 : 0) + (b0 & 0x40 ? 2 : 0) + (b0 & 0x08 ? 4 : 0) + ((b1 & 0xe0) === 0xe0 ? 4 : 0) + (b1 & 0x02 ? 4 : 0);
      out.push({ at: p, flags: (b0 << 8) | b1, pos: m.mem[p + 2], area: m.mem[p + 3] & 15, id: (m.mem[p + 4] << 8) | m.mem[p + 5] });
    }
    p += size;
  }
  return out;
}

export function globalPages() {
  const m = new Machine();
  return m.pages();
}

class Machine extends Ms2000Machine {
  constructor() { super(); this.boot(); }
  render(rec) {
    this.mem.fill(0x20, TEXT, TEXT + 32);
    this.call(0xb584, { 4: rec });
    const t = Array.from(this.mem.subarray(TEXT, TEXT + 32), ch);
    return [t.slice(0, 16).join(''), t.slice(16).join('')];
  }
  address() { return be32(this, 0x402de0); }
  pages() {
    const out = [];
    const seen = new Set();
    for (let e = LIST[0]; e < LIST[1]; e += 8) {
      const rec = be32(this, e);
      const group = this.mem[e + 6], page = this.mem[e + 7];
      if (seen.has(rec)) continue;
      seen.add(rec);
      const cmds = commands(this, rec);
      const entry = { rec: rec.toString(16), group, page, values: cmds.map((c) => ({ ...c, at: c.at.toString(16) })), shown: [] };
      const idx = cmds.map((c) => INDEX[c.area]).find(Boolean);
      const n = idx ? idx[1] : 1;
      for (let i = 0; i < n; i++) {
        if (idx) this.mem[idx[0]] = i;
        const first = this.render(rec);
        let a = this.address();
        // a list page shows its index first (area 0): the value is the last command drawn
        if (idx && a === idx[0]) a = this.address();
        const off = a - GLOBAL;
        const row = { index: idx ? i : undefined, address: a.toString(16), offset: off >= 0 && off < 200 ? off : null, screen: first, texts: {} };
        if (row.offset !== null) {
          const keep = this.mem[a];
          for (let v = 0; v < 256; v++) { this.mem[a] = v; row.texts[v] = this.render(rec); }
          this.mem[a] = keep;
        }
        entry.shown.push(row);
      }
      out.push(entry);
    }
    return out;
  }
}

if (import.meta.url.endsWith(process.argv[1]?.split(/[\\/]/).pop())) {
  const out = globalPages();
  writeFileSync(process.argv[2], JSON.stringify(out, null, 1));
  for (const e of out) console.log(e.rec, e.group, e.page, e.shown.length, e.shown[0].offset, e.shown[0].address, JSON.stringify(e.shown[0].screen), e.shown.length > 1 ? JSON.stringify(e.shown.at(-1).screen) : '');
}
