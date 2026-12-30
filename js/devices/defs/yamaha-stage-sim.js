// A simulated CP88 / CP73 or CK88 / CK61 (the demo and the tests), as their manuals describe the messages. Its sounds are our own.
import { HEAD, FOOT, EDIT, PAGES, PER_PAGE } from './yamaha-stage.js';

/** demo(n) -> the bytes of sound n; form: how this unit counts and sums a block (null: as the editor does). */
export function stageSimulator({ F, sound, system, identity, demo }) {
  const sounds = Array.from({ length: PAGES * PER_PAGE }, (_, n) => demo(n)), mem = { sounds, sound: Uint8Array.from(sounds[0]), system: system.init() };
  let open = null, bank = [63, 0];
  const at = (place) => (place[0] === EDIT[0] && !place[1] ? { get: () => mem.sound, set: (d) => { mem.sound = d; } } : place[0] < PAGES && place[1] < PER_PAGE ? { get: () => sounds[8 * place[0] + place[1]], set: (d) => { sounds[8 * place[0] + place[1]] = d; } } : null);
  return {
    mem,
    handle(raw) {
      const b = Array.from(raw);
      if (b[0] < 0xf0) { // (a program change may stand behind the two bank bytes)
        for (let i = 0; i < b.length;) { const kind = b[i] & 0xf0; if (kind === 0xb0) { if (b[i + 1] === 0) bank[0] = b[i + 2]; if (b[i + 1] === 32) bank[1] = b[i + 2]; } if (kind === 0xc0 && bank[0] === 63 && bank[1] < PAGES && b[i + 1] < PER_PAGE) mem.sound = Uint8Array.from(sounds[8 * bank[1] + b[i + 1]]); i += kind === 0xc0 || kind === 0xd0 ? 2 : 3; }
        return [];
      }
      if (b[1] === 0x7e && b[3] === 6 && b[4] === 1) return [identity];
      const m = F.parse(b);
      if (!m?.ok) return null;
      const ctx = { deviceId: b[2] & 15 };
      if (m.kind === 'bulkRequest') {
        if (m.at[0] === HEAD) { const s = at(m.at.slice(1)); return s ? F.wrap(m.at.slice(1), sound.L.blocks.map((x) => [x.at, sound.L.dataOf(x, s.get())]), ctx) : []; }
        const x = system.L.blocks.find((y) => y.at.join() === m.at.join());
        return x ? [F.bulk(x.at, system.L.dataOf(x, mem.system), ctx)] : [];
      }
      if (m.kind === 'request') return [];
      if (m.kind === 'bulk' && m.at[0] === HEAD) { const s = at(m.at.slice(1)); open = s && { s, d: Uint8Array.from(s.get()) }; return []; }
      if (m.kind === 'bulk' && m.at[0] === FOOT) { if (open) open.s.set(open.d); open = null; return []; }
      const put = (L, d) => { const o = L.offsetOf(m); if (o === null) return; const x = L.blocks.find((y) => o >= y.start && o < y.start + y.len); if (x.text) d.fill(0, x.start, x.start + x.len); m.data.forEach((v, i) => { if (o + i < x.start + x.len) d[o + i] = v; }); };
      if (system.L.offsetOf(m) !== null) put(system.L, mem.system); else if (m.kind === 'change') put(sound.L, mem.sound); else if (open) put(sound.L, open.d);
      return [];
    },
  };
}
