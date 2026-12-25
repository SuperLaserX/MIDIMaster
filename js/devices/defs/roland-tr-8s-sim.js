// Roland TR-8S simulator (tests, the demo): the sample simulator (roland-tr-8s-samples.js SampleSim) plus the
// parameter map: RQ1 / DT1 on the system, the sequencer state, the kits and the patterns, the block commands 30 / 31,
// 40 / 41, 50 / 51, WRITE kit / pattern (02 / 01) with what a power cycle keeps, and selecting a pattern (it loads its
// kit). Fixture data only: the factory defaults of the maker's script, the unit ID zeroed. The edit buffer of the
// current kit / pattern is not modelled (DT1 and the block commands reach the same data here).

import { SampleSim, dt1, parse, CMD, n7, unpack7 } from './roland-tr-8s-samples.js';
import { KIT, PTN, SYS, STP, areaDefaults, fromBinary, toBinary, applyDt1, locate, structAt, setField, getField, areaBytes } from './roland-tr-8s-mem.js';
import { STRUCTS } from './roland-tr-8s-map.js';
import { TR8S } from './roland-tr-models.js';
import { toneKind, toneGroup, shareDefaults, fxParams } from './roland-tr-8s-params.js';

const named = (area, name, n) => { const d = areaDefaults(area); setField(d, 0, 's16', name.padEnd(16).slice(0, 16)); return d; };

export class Tr8sSim extends SampleSim {
  constructor(opts = {}) {
    super(opts);
    this.model = opts.model ?? TR8S;
    const kitBin = (k) => toBinary(KIT, named(KIT, `Kit ${String(k + 1).padStart(3, '0')}`));
    this.kits = Array.from({ length: 128 }, (_, k) => kitBin(k));
    this.patterns = new Map(); // binary, made when first touched
    const sys = areaDefaults(SYS);
    // a model's own factory settings (its instrument notes)
    if (this.model.system) {
      const midi = structAt(SYS, 'sysMidi').offset;
      const put = (name, v) => { const f = STRUCTS.sysMidi.fields.find(([n]) => n === name); setField(sys, midi + f[1], f[2], v); };
      for (const [k, v] of Object.entries(this.model.system)) if (k === 'notes') v.forEach((x, i) => put(`Inst Note${String(i).padStart(2, '0')}`, x)); else put(k, v);
    }
    this.system = toBinary(SYS, sys);
    this.state = areaDefaults(STP);
    this.saved = { kits: this.kits.map((x) => Uint8Array.from(x)), patterns: new Map() };
  }

  pattern(n) {
    if (!this.patterns.has(n)) this.patterns.set(n, toBinary(PTN, named(PTN, `Pattern ${n + 1}`)));
    return this.patterns.get(n);
  }

  /** The 7-bit data of an area item. */
  area(area, n) {
    if (area === KIT) return fromBinary(KIT, this.kits[n]);
    if (area === PTN) return fromBinary(PTN, this.pattern(n));
    if (area === SYS) return fromBinary(SYS, this.system);
    return this.state;
  }
  store(area, n, d) {
    if (area === KIT) this.kits[n] = toBinary(KIT, d, this.kits[n]);
    else if (area === PTN) this.patterns.set(n, toBinary(PTN, d, this.pattern(n)));
    else if (area === SYS) this.system = toBinary(SYS, d, this.system);
    else this.state = d;
  }

  /** The DT1s an RQ1 of a whole area item answers with (one per segment, long ones in 240-byte pieces). */
  answer(area, n) {
    const d = this.area(area, n);
    const out = [];
    for (const s of area.segments) {
      for (let p = 0; p < s.size; p += 240) {
        const q = Math.min(s.size, p + 240);
        out.push(dt1(area.address(n, s.addr + p), Array.from(d.subarray(s.offset + p, s.offset + q)), this.dev));
      }
    }
    return out;
  }

  handle(bytes) {
    const p = parse(bytes);
    if (p?.cmd === 0x11) {
      const l = locate([...bytes.slice(0, 7), 0x12, ...bytes.slice(8)]);
      if (l && l.offset === 0) return this.answer(l.area, l.n);
      // the start of another block (e.g. the category names, 00 01 00 00): that block
      const seg = l?.area.segments.find((s) => s.offset === l.offset);
      if (seg) return this.answer(l.area, l.n).filter((m) => { const x = locate(m); return x && x.offset >= seg.offset && x.offset < seg.offset + seg.size; });
      // a few bytes inside a block (e.g. a pattern's KIT REFFERENCE): those bytes
      const inside = l && l.offset >= 0 ? l.area.segments.find((s) => l.offset >= s.offset && l.offset < s.offset + s.size) : null;
      if (inside) {
        const size = p.data.slice(0, 4).reduce((v, b) => v * 128 + b, 0);
        const d = this.area(l.area, l.n);
        return [dt1(bytes.slice(8, 12), Array.from(d.subarray(l.offset, Math.min(l.offset + size, inside.offset + inside.size))), this.dev)];
      }
      return [];
    }
    if (p?.cmd === 0x12 && p.addr[0] !== 0x50) {
      const l = locate(bytes);
      if (!l) return [];
      const d = this.area(l.area, l.n);
      const typeAt = l.area === KIT ? [structAt(KIT, 'kitMfxCommon').offset, ...Array.from({ length: 11 }, (_, i) => structAt(KIT, 'instFxCommon', i).offset)] : [];
      const before = l.area === KIT ? Array.from({ length: 11 }, (_, i) => getField(d, structAt(KIT, 'instCommon', i).offset, 'n4')) : null;
      const typesBefore = typeAt.map((o) => d[o]);
      applyDt1(d, l.area, bytes);
      const out = [];
      if (l.area === KIT) {
        // a tone of another group, or another effect type, on any kit: the unit loads that group's / type's values (here
        // their defaults: the unit's after a kit load; it keeps the values each had out of sight), but what the same
        // message carries wins; on the current kit it sends a new tone's parameters back as they are then (the kind's
        // own; a kind without any, an ACB rim shot, sends nothing). A tone of the same group keeps them (checked).
        for (let i = 0; i < 11; i++) {
          const ic = structAt(KIT, 'instCommon', i).offset;
          const t = getField(d, ic, 'n4');
          if (t === before[i]) continue;
          const g = toneGroup(toneKind(t));
          if (g == null || g === toneGroup(toneKind(before[i]))) continue;
          const sh = structAt(KIT, 'instShare', i).offset;
          const defs = shareDefaults(toneKind(t));
          for (const [k, x] of defs) setField(d, sh + 2 * k, 'n2', x);
          applyDt1(d, l.area, bytes);
          if (l.n === this.state[0]) out.push(dt1([0x10, l.n, 0x10 + i, 0x35], Array.from(d.subarray(sh, sh + 2 * defs.length)), this.dev));
        }
        typeAt.forEach((o, k) => {
          if (d[o] === typesBefore[k]) return;
          const sh = k ? structAt(KIT, 'instFxShare', k - 1).offset : structAt(KIT, 'kitMfxShare').offset;
          for (const x of fxParams(k ? 'inst' : 'mfx', d[o])) {
            if (x.def === undefined) continue;
            if (x.index < 0) { if (k) setField(d, sh, 'n2', x.def); else d[sh] = x.def; } else setField(d, sh + (k ? 2 : 1) + 2 * x.index, 'n2', x.def);
          }
          applyDt1(d, l.area, bytes);
        });
      }
      this.store(l.area, l.n, d);
      // selecting a pattern (PTN_NUM) loads it and its kit (checked on the unit)
      if (l.area === STP && l.offset <= 1 && l.offset + l.data.length > 1) {
        const ref = STRUCTS.ptnCmn.fields.find(([x]) => x === 'KIT REFFERENCE');
        this.state[0] = Math.max(0, getField(this.area(PTN, this.state[1]), ref[1], ref[2]) - 1);
      }
      return out;
    }
    if (p?.cmd === 0x12 && p.addr[0] === 0x50 && p.addr[1] === 0 && p.addr[2] === 0) {
      const cmd = p.addr[3];
      const num = (k, w = 4) => p.data.slice(k * w, k * w + w).reduce((v, b) => v * 128 + b, 0);
      if (cmd === CMD.writeKit || cmd === CMD.writePattern) {
        const n = num(0, 2);
        this.log.push(cmd);
        const ref = STRUCTS.ptnCmn.fields.find(([x]) => x === 'KIT REFFERENCE');
        if (cmd === CMD.writeKit) {
          // WRITE kit saves kit n, selects it and makes it the current pattern's kit (its working copy only)
          this.saved.kits[n] = Uint8Array.from(this.kits[n]);
          this.state[0] = n;
          const p = this.area(PTN, this.state[1]);
          setField(p, ref[1], ref[2], n + 1);
          this.patterns.set(this.state[1], toBinary(PTN, p, this.pattern(this.state[1])));
        } else {
          // WRITE pattern saves the pattern with its own kit and selects that kit again (checked on the unit)
          this.saved.patterns.set(n, Uint8Array.from(this.pattern(n)));
          if (n === this.state[1]) this.state[0] = Math.max(0, getField(this.area(PTN, n), ref[1], ref[2]) - 1);
        }
        return [];
      }
      if (cmd === CMD.readSystem) { this.log.push(cmd); return [this.reply(cmd, 0), ...this.sendData(this.system)]; }
      if (cmd === CMD.readPatterns) {
        const [first, count] = [num(0), num(1)];
        this.log.push(cmd);
        if (first + count > 128 || !count) return [this.reply(cmd, 1)];
        const all = new Uint8Array(count * PTN.bin);
        for (let i = 0; i < count; i++) all.set(this.pattern(first + i), i * PTN.bin);
        return [this.reply(cmd, 0), ...this.sendData(all)];
      }
      if (cmd === CMD.writeSystem || cmd === CMD.writePatterns || cmd === CMD.writeKits) {
        this.log.push(cmd);
        const [first, count] = cmd === CMD.writeSystem ? [0, 1] : [num(0), num(1)];
        const size = cmd === CMD.writeSystem ? SYS.bin : cmd === CMD.writeKits ? KIT.bin : PTN.bin;
        if (!count || first + count > (cmd === CMD.writeSystem ? 1 : 128)) return [this.reply(cmd, 1)];
        this.pending = { cmd, first, size: count * size, buf: [] };
        return [this.reply(cmd, 0)];
      }
    }
    if (p?.cmd === 0x12 && p.addr[0] === 0x50 && p.addr[2] === 1 && this.pending && [CMD.writeSystem, CMD.writePatterns, CMD.writeKits].includes(this.pending.cmd)) {
      const w = this.pending;
      for (const b of unpack7(p.data).subarray(0, 1 << p.addr[3])) w.buf.push(b);
      const pct = Math.min(100, Math.floor((w.buf.length * 100) / w.size));
      if (w.buf.length < w.size) return [dt1([0x50, 0, 1, 0x10], [pct], this.dev)];
      const data = Uint8Array.from(w.buf.slice(0, w.size));
      if (w.cmd === CMD.writeSystem) this.system = data;
      else for (let i = 0; i < data.length / (w.cmd === CMD.writeKits ? KIT.bin : PTN.bin); i++) {
        const size = w.cmd === CMD.writeKits ? KIT.bin : PTN.bin;
        const item = data.slice(i * size, (i + 1) * size);
        if (w.cmd === CMD.writeKits) this.kits[w.first + i] = item; else this.patterns.set(w.first + i, item);
      }
      this.pending = null;
      return [dt1([0x50, 0, 1, 0x10], [100], this.dev)];
    }
    return super.handle(bytes);
  }

  powerCycle() {
    super.powerCycle();
    this.kits = this.saved.kits.map((x) => Uint8Array.from(x));
    this.patterns = new Map([...this.saved.patterns].map(([k, v]) => [k, Uint8Array.from(v)]));
  }
}

export { areaBytes };
