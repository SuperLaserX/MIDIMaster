// Demo mode of the WSA1: what it answers, as its own program does (docs/devices/technics-wsa1.md).
import * as D from './technics-wsa1-data.js';
import { initSound, initKit, initNote, initDump, initCombi } from './technics-wsa1-init.js';

const names = ['Demo Piano', 'Demo Strings', 'Demo Flute', 'Demo Brass', 'Demo Pluck', 'Demo Choir', 'Demo Bass', 'Demo Bell'];
export function demoSound([p, b, v]) { const d = initSound(), n = p + 40 * b + (v >> 4); D.putName(d, `${names[n % 8]} ${n + 1}`); d[217 + 77] = 40 + ((n * 23) % 80); d[217 + 45] = (n * 7) % 60; return d; }
export function simulate() {
  const dump = initDump(), st = { dump, sound: demoSound([0, 0, 0]), kit: Uint8Array.from([...initKit(), ...Array.from({ length: D.NOTES }, () => [...initNote()]).flat()]), users: new Uint8Array(D.USER.size), combis: new Uint8Array(D.COMBI * D.COMBIS), groups: new Uint8Array(768).fill(32) };
  for (let n = 0; n < 256; n++) st.users.set(demoSound([n & 127, 0, n < 128 ? 0x80 : 0x90]), D.userSoundAt(n));
  for (let n = 0; n < D.COMBIS; n++) { const c = initCombi(); D.putName(c, `Demo Combi ${n + 1}`, 2); st.combis.set(c, D.combiAt(n)); }
  const place = (a) => {
    if (a >= D.AT.kit && a < D.AT.kit + st.kit.length) return [st.kit, a - D.AT.kit];
    if (a >= D.AT.sound && a < D.AT.sound + D.SIZE) return [st.sound, a - D.AT.sound];
    return null;
  };
  let read = null;
  const bulk = { [D.AT.system]: () => [{ addr: D.AT.system, data: st.dump.slice(0, 32) }, { addr: D.AT.system + 32, data: st.dump.slice(32, D.DUMP) }], [D.AT.users]: () => [{ addr: D.AT.users, data: st.users }], [D.AT.combis]: () => [{ addr: D.AT.combis, data: st.groups }, { addr: D.AT.combis + 768, data: st.combis }] };
  let came = [];
  return {
    state: st, use(params) { read = new Map(params.filter((p) => p.address !== undefined).map((p) => [p.address, p])); },
    /** A list of messages, or null. */
    handle(b) { const r = this.answer(b); return r && !Array.isArray(r) ? [r] : r; },
    answer(b) {
      if (b[0] !== 0xf0 || b[1] !== 0x50) return null;
      if (b[2] === D.CMD.hello) { came = []; return Uint8Array.of(0xf0, 0x50, D.CMD.ready, 4, 1, 0x11, 0xf7); }
      if (b[2] === D.CMD.bulk || b[2] === D.CMD.more) { came.push(Uint8Array.from(b)); return null; }
      if (D.isEnd(b)) { for (const { addr, data } of D.blocksOf(came)) { if (addr === D.AT.users) st.users.set(data); else if (addr === D.AT.combis) st.groups.set(data.subarray(0, 768)); else if (addr === D.AT.combis + 768) st.combis.set(data); else if (addr === D.AT.system || addr === D.AT.system + 32) st.dump.set(data, addr - D.AT.system); } came = []; return null; }
      const m = D.parse(b); if (!m) return null;
      if (m.cmd === D.CMD.ask) {
        if (bulk[m.addr]) return D.bulkMessages(bulk[m.addr]());
        const at = place(m.addr); if (at) return D.write(m.addr, at[0].subarray(at[1], at[1] + m.size));
        const p = read?.get(m.addr); return p ? D.write(m.addr, p.answer(st.dump)) : Uint8Array.of(0xf0, 0x50, D.CMD.no, 0x7e, 0xf7);
      }
      if (m.cmd !== D.CMD.write) return null;
      const at = place(m.addr); if (at) { at[0].set(m.data, at[1]); const k = at[1] - 152; if (at[0] === st.kit && k >= 0 && k < 256 && k % 2) st.kit[at[1]] |= 0x50; return null; }
      if ((m.addr & 127) === 0 && m.addr >= D.A(0, 0x20, 0) && m.addr < D.A(0, 0x40, 0)) { if (m.addr === D.A(0, 0x20, 0)) st.sound = demoSound(m.data); }
      const p = read?.get(m.addr); if (p) p.take(st.dump, m.data); return null;
    },
  };
}
