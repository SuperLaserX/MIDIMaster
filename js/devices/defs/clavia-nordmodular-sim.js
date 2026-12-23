// A Nord Modular for demo mode and the tests: slots, banks, settings and every message the editor sends, by the rules its OS
// follows (tests/clavia-nordmodular-emu.test.js runs the same edits against the OS).
import * as D from './clavia-nordmodular-data.js';
import { fromCommon } from './clavia-nordmodular-translate.js';

const copy = (p) => structuredClone(p);
const same = (a, b) => a.from === b.from && a.fromPin === b.fromPin && a.fromOut === b.fromOut && a.to === b.to && a.toPin === b.toPin;
const swap = (c) => ({ ...c, from: c.to, fromPin: c.toPin, to: c.from, toPin: c.fromPin });
function demo(n) {
  const w = ['saw', 'square', 'triangle', 'sine'][n % 4], c = { name: ['Warm Bass', 'Slow Pad', 'Bright Lead', 'Pluck', 'Hollow Keys', 'Sweep'][n % 6] + (n > 5 ? ` ${n + 1}` : ''), voice: { mode: n % 3 ? 'poly' : 'mono', bendUp: 2 }, osc: [{ wave: w, on: true }, { wave: 'saw', on: true, fine: 7, coarse: n % 2 ? 0 : -12 }],
    filter: { type: 'lpf', slope: 24, cutoff: 0.3 + (n % 5) * 0.1, resonance: (n % 4) * 0.2, keyTrack: 1, envDepth: 0.4, env: { attack: 0.02, decay: 0.4, sustain: 0.3, release: 0.3 }, lfo1: n % 2 ? 0.2 : 0 }, amp: { level: 0.8, env: { attack: n % 2 ? 0.5 : 0, decay: 0.5, sustain: 0.8, release: 0.4 } }, lfo: [{ wave: 'triangle', rate: 0.5 }] };
  const p = D.unpack(fromCommon(c, D.pack(D.emptyPatch())).data);
  p.knobs[0] = { area: 1, module: p.areas[1].modules.find((m) => m.type === 51).index, param: 3 }; p.controls = [{ cc: 74, ...p.knobs[0] }]; p.morphMap = [{ ...p.knobs[0], group: 0, range: 40 }]; return p;
}

export function simulator({ slots = 4, banks = 9, model = 1 } = {}) {
  const store = new Map(); for (let i = 0; i < 12; i++) store.set(i, demo(i));
  const settings = new Uint8Array(D.SETTINGS_SIZE); settings.set([1, 0, 1, 127, 120, 1, 0, 0, 3, 0, 1, 1, 0, 0]); [...'Modular'].forEach((c, i) => { settings[14 + i] = c.charCodeAt(0); }); settings.set([0, 1, 2, 3], 30);
  const st = { slots: Array.from({ length: slots }, (_, i) => ({ id: i + 1, patch: copy(store.get(i)) })), store, settings, active: 0, on: 1, next: slots, partial: null };
  const say = (s, body) => D.message(0x14, s, [st.slots[s]?.id ?? 0, ...body]), voices = () => say(0, [5, ...[0, 1, 2, 3].map((i) => (st.slots[i] ? D.voicesFor(st.slots[i].patch, slots > 1 ? 4 : 1) : 0))]);
  const packets = (s, bytes) => { const o = []; for (let i = 0; i < bytes.length || !i; i += 166) o.push(D.message(0x1c | (i + 166 >= bytes.length ? 2 : 0), s, [st.slots[s].id, ...D.pack7(bytes.slice(i, i + 166))])); return o; };
  const ack = (s, body = [0x7f]) => D.message(0x16, s, [st.slots[s].id, ...body]), error = (s, n) => [say(s, [0x7e, n])];
  const put = (s, p) => { st.next = (st.next % 60) + 1; st.slots[s] = { id: st.next, patch: copy(p) }; };
  const text = (b) => { let s = ''; for (const c of b) { if (!c || s.length === 16) break; s += String.fromCharCode(c); } return s; };

  function command(s, b) {
    const S = st.slots[s];
    if (b[0] === 0x41) {
      const place = (x, y) => x * 99 + y;
      if (b[1] === 0x35) return [ack(s, [0x36, S.id])];
      if (b[1] === 0x0b && b[3] < banks && b[4] < 99) { st.stuck = false; st.store.set(place(b[3], b[4]), copy(st.slots[b[2]].patch)); return [ack(s, [0x13, 0, 0, 0x16, 0, 3, b[3], b[4]])]; }
      if (b[1] === 0x0a) { const p = st.store.get(place(b[3], b[4])); if (!p || st.stuck) { st.stuck = true; return [ack(b[2], [0x0d, b[3], b[4], 0, 1])]; } put(b[2], p); return [ack(b[2], [0x38, b[2], st.slots[b[2]].id, 0x0d, b[3], b[4], 0]), voices()]; } // stuck: as the OS, after an empty place no other loads until a store
      if (b[1] === 0x0c) { st.store.delete(place(b[2], b[3])); return [ack(s, [0x15])]; }
      if (b[1] === 0x14) {
        const out = []; let last = null, size = 0, more = false;
        for (let n = place(b[2], b[3]); n < banks * 99; n++) { const p = st.store.get(n); if (!p) continue; if (size > 150) { more = true; break; } const bank = Math.floor(n / 99), at = n % 99, name = p.name.slice(0, 16), one = [...(last == null || Math.floor(last / 99) !== bank ? [3, bank, at] : last + 1 !== n ? [1, at] : []), ...[...name].map((c) => c.charCodeAt(0)), ...(name.length < 16 ? [0] : [])]; out.push(...one); size += one.length; last = n; }
        return [ack(s, [0x13, 0, 0, 0x16, 1, ...out, more ? 5 : 4])];
      }
      if (b[1] === 7) { st.on = b[2]; return [ack(s), say(s, [7, b[2]])]; }
      if (b[1] === 9) { st.active = Math.min(slots - 1, b[2]); return [ack(s), say(s, [9, st.active])]; }
      return error(s, 5);
    }
    if (b[0] === 0x44) { const m = D.writeSettings(st.settings, slots); return packets(s, [...D.packetData(m), 7, 8, 9, 0, 5, 1, 0, 0, 0]); }
    if (b[0] !== S.id) return error(s, 2);
    const p = S.patch, A = p.areas, [, c, x, y, z] = b, end = (m, k) => ({ module: m, pin: k & 63, out: k >> 6 });
    const part = { 0x20: [33], 0x4b: [82], 0x53: [77], 0x4c: [74], 0x66: [101], 0x63: [98], 0x61: [96], 0x4e: [90], 0x68: [105] }[c];
    if (part) {
      if (c === 0x20) return packets(s, [...D.section(D.SECTION.HEADER, p), D.SECTION.TITLE, ...D.section(D.SECTION.NAME, p).slice(4)]);
      const type = { 0x4b: 'MODULES', 0x53: 'CABLES', 0x4c: 'PARAMS', 0x66: 'MORPHS', 0x63: 'KNOBS', 0x61: 'CONTROLS', 0x4e: 'NAMES', 0x68: 'NOTES' }[c]; return packets(s, D.section(D.SECTION[type], p, x));
    }
    if (c === 0x50 || c === 0x51) {
      const area = c === 0x50 ? (x >> 3) & 1 : x & 1, t = end(y, z), f = end(b[5], b[6]), w = { from: f.module, fromPin: f.pin, fromOut: f.out, to: t.module, toPin: t.pin, color: x & 7 };
      if (c === 0x50) A[area].cables.push(w); else A[area].cables = A[area].cables.filter((o) => !same(o, w) && !(!w.fromOut && same(o, swap(w)))); return [ack(s)];
    }
    if (c === 0x32) { A[x].modules = A[x].modules.filter((m) => m.index !== y); return [ack(s), voices()]; }
    if (c === 0x34) { Object.assign(A[x].modules.find((m) => m.index === y) || {}, { x: z, y: b[5] }); return [ack(s)]; }
    if (c === 0x33) { const m = A[x].modules.find((o) => o.index === y); if (m) m.name = text(b.slice(4)); return [ack(s)]; }
    if (c === 0x27) { p.name = text(b.slice(2)); return [ack(s)]; }
    if (c === 0x25) { p.knobs[z & 31] = { area: z >> 5, module: x, param: y }; return [ack(s)]; }
    if (c === 0x26) { p.knobs[x] = null; return [ack(s)]; }
    if (c === 0x22) { p.controls = p.controls.filter((o) => o.cc !== b[5]); p.controls.push({ cc: b[5], area: x, module: y, param: z }); return [ack(s)]; }
    if (c === 0x23) { p.controls = p.controls.filter((o) => o.cc !== x); return [ack(s)]; }
    if (c === 0x64) { p.morphMap = p.morphMap.filter((o) => !(o.area === (x & 1) && o.module === y && o.param === z)); p.morphMap.push({ area: x & 1, module: y, param: z, group: b[5], range: 0 }); return [ack(s)]; }
    if (c === 0x67) { p.morphKeys[x] = y; return [ack(s)]; }
    if (c === 0x56) return [ack(s)];
    return error(s, 5);
  }
  function packet(s, m) {
    const c = D.commandOf(m), bytes = D.packetData(m); if (bytes.length > 166) return error(s, 4); if (c & 1) st.partial = []; if (!st.partial) return error(s, 4); st.partial.push(...bytes);
    const S = st.slots[s], first = st.partial[0];
    if ((c & 3) === 3 && first === 3) { st.settings.set(D.readSettings(m)); return [ack(s), say(s, [7, st.on]), voices()]; }
    if ((c & 3) === 3 && first === 48) {
      const [, type, area, index, x, y, ...rest] = bytes, name = text(rest); let i = 6; while (i < bytes.length && bytes[i] && i < 22) i++; if (bytes[i] === 0) i++;
const one = D.emptyPatch(), mod = { type, index, x, y, name, values: [] }; one.areas[area].modules.push(mod); D.readSections([...bytes.slice(i), 0], one); S.patch.areas[area].modules.push(mod); return [ack(s), voices()];
    }
    if ((c & 3) === 3 && first === D.SECTION.HEADER) { D.readSections(bytes, S.patch); return [ack(s), voices()]; }
    if (c & 1) put(s, D.emptyPatch('')); if (c & 2) { const p = D.emptyPatch(''); try { D.readSections(st.partial, p); } catch { return error(s, 5); } st.slots[s].patch = p; st.partial = null; return [ack(s), voices()]; }
    return [ack(s)];
  }
  return {
    state: st,
    handle(raw) {
      const b = [...raw]; if (b[0] !== 0xf0) return []; if (b[1] !== 0x33 || b[3] !== 6) return null;
      if (D.commandOf(b) === 0) return [[0xf0, 0x33, 0, 6, 1, 3, 3, 0x12, 0x34, 0x56, model, 0xf7]];
      const s = Math.min(slots - 1, D.slotOf(b)), body = b.slice(4, -2), c = D.commandOf(b);
      if (c === 0x17) return command(s, body); if (D.isPacket(b)) return packet(s, b);
      if (c === 0x13 && body[0] === st.slots[s].id) { const [, k, area, module, param, value, down] = body, p = st.slots[s].patch, m = p.areas[area]?.modules.find((o) => o.index === module); if (k === 0x40) { if (area === 2) p.morphs[param] = value; else if (m) m.values[param] = value; } if (k === 0x43) { const o = p.morphMap.find((t) => t.area === area && t.module === module && t.param === param); if (o) o.range = down ? -value : value; } }
      return [];
    },
  };
}
