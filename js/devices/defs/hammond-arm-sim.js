// A simulated Hammond organ of the XK-4 / XK-7 / SK PRO generation for demo mode and the tests: it answers as the programs of these
// units do (docs/devices/hammond-arm.md), with patches of our own.
import { NOW, MANUAL, SYSTEM, unwire } from './hammond-arm-params.js';

/** patches: [name, values][]; build(name, values) -> dump 07; at: places in the settings. */
export function armSim({ M, P, IN, memory, big, setNames = [], patches, build, settings, at, programs }) {
  const st = { now: build(...patches[0]), manual: IN ? null : build('Manual', {}), queue: [], bank: [0, 0], custom: new Map(), log: [] };
  st.settings = IN ? st.now.subarray(IN.from, IN.from + IN.size) : settings(); // the XK-5: a part of what plays
  if (IN) st.memory = memory.initMemory();
  const byAddress = new Map([...P.all.values()].filter((p) => p.address).map((p) => [p.address.join('.'), p])), byNrpn = new Map([...P.all.values()].filter((p) => p.nrpn).map((p) => [p.nrpn, p]));
  const customs = new Map(Object.values(P.custom).flat().map((p) => [p.id, p])), where = (p) => (p.dump === SYSTEM ? st.settings : st.now);
  const put = (p, v) => { const d = where(p); d[p.offset] = v & 255; if (p.size === 2) d[p.offset + 1] = (v >> 8) & 255; };
  const next = () => (st.queue.length ? [M.packet(st.settings[at.device], ...st.queue[0])] : []);
  const queue = (kind, d) => { for (let n = 0; n < M.count(kind); n++) st.queue.push([kind, n, d.slice(n * 64, (n + 1) * 64)]); };
  return {
    state: st,
    panel: () => (IN ? [...M.dump(16, NOW, st.now), ...M.dump(16, 2, st.memory)] : [...M.dump(16, NOW, st.now), ...M.dump(16, MANUAL, st.manual), ...M.dump(16, SYSTEM, st.settings)]),
    handle(bytes) {
      const b = Uint8Array.from(bytes), dev = st.settings[at.device], ch = b[0] & 15, part = at.rx.findIndex((o) => st.settings[o] === ch);
      st.log.push(b);
      if (b[0] < 0xf0) {
        if (part < 0) return [];
        if ((b[0] & 0xf0) === 0xb0) {
          if (b[1] === 0) st.bank[part] = b[2];
          const p = (at.regi === null || st.settings[at.regi]) && [...P.all.values()].find((x) => x.cc === b[1]);
          if (p) put(p, b[2] === 127 ? 8 : b[2] >> 4);
          if (b[1] === 99) st.high = b[2]; else if (b[1] === 98) st.low = b[2];
        }
        if ((b[0] & 0xf0) === 0xc0 && (at.program === null || st.settings[at.program]) && b[1] < 100) {
          const slot = programs.findIndex((x) => x.part === part && x.bank === st.bank[part]);
          if (slot >= 0 && IN && !programs[slot].bank) { st.now.set(memory.patchOf(st.memory, part, b[1]), programs[slot].range[0]); if (part) st.now[0x30f] = b[1]; st.now[part ? 0x310 : 0x30e] = b[1]; } else if (slot >= 0) { const [name, values] = patches[(b[1] + slot) % patches.length] , d = build(b[1] < patches.length ? name : `Patch ${b[1]}`, values), [from, to] = programs[slot].range ?? [0, d.length]; st.now.set(d.subarray(from, to), from); }
        }
        return [];
      }
      if (b[1] === 0x7e) return b[3] === 6 && b[4] === 1 && (b[2] === dev || b[2] === 0x7f) ? [[0xf0, 0x7e, dev, 6, 2, 0x55, 0, 0x10, 0, M.model, 0, 0, 0, 0, 0xf7]] : [];
      if (!M.isOwn(b) || b[2] !== dev) return [];
      if (M.isAsk(b)) { st.queue = []; if (b[6] === NOW) { queue(NOW, st.now); if (!IN) queue(MANUAL, st.manual); } else if (IN && b[6] === 2) queue(2, st.memory); else if (b[6] === SYSTEM) queue(SYSTEM, st.settings); return next(); }
      if (M.isAck(b)) { st.queue.shift(); return next(); }
      if (M.isSet(b)) {
        const n = M.wide ? 5 : 3, a = [...b.slice(6, 6 + n)].join('.'), data = [...b.slice(6 + n, -1)], p = byAddress.get(a), c = customs.get(a), own = !p && !c && big?.find([...b.slice(6, 6 + n)]);
        if (IN && b[6] === 1 && !b[7] && b[8] < 2) st.now.set(b.slice(9, -1), b[8] ? 0x2b0 : 0x214); // a name
        else if (p) put(p, unwire(p, data)); else if (c) st.custom.set(a, unwire(c, data)); else if (own || setNames.some((x) => x.join('.') === a)) st.custom.set(a, data.length > 2 ? String.fromCharCode(...data) : data.reduce((v, x) => (v << 7) | x, 0));
        return [];
      }
      if (M.isPacket(b)) {
        const p = M.parse(b), reply = (s) => [M.ack(dev, p.kind, p.n, s)];
        if (!p.data) return reply(5);
        if (!st.settings[at.receive]) return reply(6);
        const d = { [NOW]: st.now, [MANUAL]: st.manual, ...(IN ? { 2: st.memory } : { [SYSTEM]: st.settings }) }[p.kind], keep = [st.settings[at.device], st.settings[at.receive]];
        d?.set(p.data.subarray(0, Math.max(0, d.length - p.n * 64)), p.n * 64);
        if (IN && p.kind === 2 && p.n === M.count(2) - 1) st.now.set(st.memory.subarray(0x348c2, 0x348c2 + 0x4f2), 0x20); // the last packet: the copy behind the patches plays
        [st.settings[at.device], st.settings[at.receive]] = keep;
        return reply(0);
      }
      return [];
    },
  };
}
