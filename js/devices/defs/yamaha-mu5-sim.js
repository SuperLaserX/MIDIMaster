// A simulated MU5 (the demo and the tests): requests, changes and controllers, as its operating system answered them
// (docs/devices/yamaha-mu5.md).

import * as M from './yamaha-mu5-common.js';

const RANGE = new Map([...M.SYSTEM.map((p) => [`system:${p.offset}`, p]), ...M.PARAMS.filter((p) => p.part === 0).map((p) => [`parts:${p.offset}`, p])]
  .filter(([, p]) => p.size !== 2).map(([k, p]) => (p.options && !p.dynamic ? [k, [p.options[0][0], p.options.at(-1)[0]]] : [k, [p.min ?? 0, p.max ?? 127]])));
const limit = (v, [lo, hi]) => Math.max(lo, Math.min(hi, v));

export function mu5Simulator() {
  const mem = { system: M.systemInit(), parts: M.partsInit() };
  const rpn = Array.from({ length: 16 }, () => [127, 127]);
  const mine = (n) => mem.system[2] === M.OFF || mem.system[2] === n;

  /** Part 10 always is a drum part; a drum part has no program without a kit. */
  function drums(p) { const o = p * M.PART_SIZE, d = mem.parts; if (p === 9) d[o] = M.DRUM_BANK; if (d[o] === M.DRUM_BANK) d[o + 1] = M.kitOf(d[o + 1]); }

  function take(m) {
    if (m.addr[0] === 0 && m.addr[1] === 0 && m.addr[2] === 0x7f) { mem.system = Uint8Array.from([...M.systemInit()].map((v, i) => (i === 2 ? mem.system[2] : v))); mem.parts = M.partsInit(); return; }
    const place = M.placeOf(m.addr);
    if (!place) return;
    const size = place.key === 'parts' ? M.PART_SIZE : M.SYSTEM_SIZE, start = Math.floor(place.at / size) * size, d = mem[place.key], tune = place.key === 'parts' ? 10 : 0, at0 = place.at - start;
    m.data.forEach((v, i) => {
      if ((i === m.data.length - 1 && at0 + i === tune) || (!i && at0 === tune + 1)) return; // the tune only in one piece
      const at = at0 + i;
      if (at < size) d[start + at] = at === tune || at === tune + 1 ? v & 15 : limit(v, RANGE.get(`${place.key}:${at}`));
    });
    if (place.key === 'parts') drums(Math.floor(start / size));
    const t = start + tune, value = limit(d[t] * 16 + d[t + 1], [0x1c, 0xe4]);
    d[t] = value >> 4; d[t + 1] = value & 15;
  }
  function answer(ctx, [a, b], count) {
    if (a === 0) return M.systemDump(mem.system, ctx).map((x) => cut(x, count));
    if (a === 2 && b < M.PARTS) return M.partMessages(mem.parts, ctx).slice(b, b + Math.max(1, Math.ceil(count / M.PART_SIZE))).map((x) => cut(x, count));
    if (a === 3) return [M.message(ctx, [3, 0, 0], [...'#0185  VER=1.00 '].map((c) => c.charCodeAt(0)))];
    return [];
  }
  // a request for less than a block gets that many bytes
  const cut = (raw, count) => { const m = M.parse(raw); return m.data.length <= count ? raw : M.message({ deviceId: m.device }, m.addr, m.data.slice(0, count)); };

  function channel(raw) {
    const ch = raw[0] & 15, kind = raw[0] & 0xf0;
    if (kind === 0xb0 && raw[1] === 101) rpn[ch][0] = raw[2];
    if (kind === 0xb0 && raw[1] === 100) rpn[ch][1] = raw[2];
    for (let p = 0; p < M.PARTS; p++) {
      const o = p * M.PART_SIZE, d = mem.parts;
      if (d[o + 2] !== ch) continue;
      if (kind === 0xc0) { d[o + 1] = raw[1]; drums(p); }
      if (kind !== 0xb0) continue;
      if (raw[1] === 0) { d[o] = raw[2]; drums(p); }
      if (raw[1] === 7) d[o + 5] = raw[2];
      if (raw[1] === 10) d[o + 6] = raw[2];
      if (raw[1] === 126 || raw[1] === 127) d[o + 4] = raw[1] - 126;
      if (raw[1] === 6 && rpn[ch][0] === 0 && rpn[ch][1] === 0) d[o + 12] = 64 + Math.min(24, raw[2]);
      if (raw[1] === 6 && rpn[ch][0] === 0 && rpn[ch][1] === 2) d[o + 7] = limit(raw[2], [0x28, 0x58]);
    }
  }
  function handle(raw) {
    const d = Array.from(raw);
    if (d[0] < 0xf0) { channel(d); return []; }
    if (d[1] === 0x7e && d[3] === 0x09 && d[4] === 0x01) { mem.parts = M.partsInit(); return []; }
    if (d[1] === 0x7f && d[3] === 0x04 && d[4] === 0x01) { mem.system[3] = d[6]; return []; }
    const m = M.parse(d);
    if (!m?.ok || !mine(m.device)) return [];
    if (!m.request) { take(m); return []; }
    const [, h, l] = m.data;
    return answer({ deviceId: m.device }, m.addr, h * 128 + l);
  }
  return { mem, handle };
}
