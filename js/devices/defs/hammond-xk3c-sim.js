// A simulated XK-3c for demo mode and the tests: it answers as its OS 1.024 does, "send again" included, with presets of
// our own.
import * as M from './hammond-xk3c-memory.js';
import * as P from './hammond-xk3c-params.js';
import { initSound } from './hammond-xk3c-translate.js';

const DEMO = [
  ['Three Bars', {}],
  ['Full Organ', { '00.18': 8, '00.19': 8, '00.20': 8, '00.21': 8, '00.22': 8, '00.23': 8, '00.24': 8, '00.25': 8, '00.26': 8, '07.0': 1, '07.1': 1 }],
  ['Soft Perc.', { '00.21': 0, '01.1': 1, '01.2': 1, '01.3': 1, '07.2': 1, '07.0': 1 }],
  ['Dirty', { '00.21': 6, '07.9': 1, '07.5': 40, '07.0': 1, '07.1': 1 }],
  ['Flutes', { '00.18': 0, '00.19': 0, '00.20': 8, '00.21': 6, '07.2': 1, '07.3': 2, '08.4': 1 }],
  ['Chorus', { '00.21': 8, '00.26': 4, '07.2': 1, '07.3': 5 }],
];
export function simulate(makeMemory) {
  const mem = makeMemory();
  DEMO.forEach(([name, values], i) => { for (const p of M.putSound(0, i + 1, initSound(name, values))) mem.set(p.bytes, p.at); });
  const st = { flash: mem, live: null, sending: false, image: null, parts: {}, bank: 0, log: [] };
  const load = (m) => { st.live = { sound: M.currentSound(m), cabinet: M.currentCabinet(m), wheels: M.upTo(M.TYPES).map((t) => M.currentWheels(m, t).slice(1)), settings: M.settingsOf(m) }; };
  /** What plays now goes into the setup, as before each dump. */
  const keep = () => {
    const { flash: f, live: l } = st;
    f.set(l.sound.slice(0, M.PRESET), M.AT.current); f.set(l.sound.slice(M.PRESET), M.AT.currentParts); f.set(l.cabinet, M.AT.currentCabinet);
    l.wheels.forEach((w, t) => f.set(w, M.AT.currentWheels(t))); f.set(l.settings.slice(0, M.CONTROL), M.AT.control); f.set(l.settings.slice(M.CONTROL), M.AT.system);
  };
  const choose = (b, i) => { st.live.sound = M.soundOf(st.flash, b, i); follow(); };
  const follow = () => { const { sound } = st.live; st.live.cabinet = M.cabinetOf(st.flash, sound[P.offsetOf('07.7')]); for (let t = 0; t < M.TYPES; t++) st.live.wheels[t] = M.wheelsOf(st.flash, t, sound[P.offsetOf('00.13') + t]).slice(1); };
  const sizes = { 7: ['sound', 0], 8: ['sound', M.PRESET], 9: ['settings', 0], 10: ['settings', M.CONTROL] };
  const blockAt = (dev, n) => { st.at = n; return [M.block(dev, 2, n, st.flash.subarray(n * M.BLOCK, (n + 1) * M.BLOCK))]; };
  const own = [P.offsetOf('2A.1'), P.offsetOf('2A.4'), P.offsetOf('2B.3')]; // what a dump does not change
  load(mem); choose(0, 1); keep();

  function change(b) {
    const [area, group, index] = b.slice(6, 9), hi = b[9], lo = b[10], { live: l } = st;
    if (area === 1 && group === 0) { l.sound.set(b.slice(9, 9 + M.NAME), M.NAME_AT); return; }
    if (area === 2) {
      const w = l.wheels[group >> 4];
      if (!w) return;
      if (!(group & 15)) { w.set(b.slice(9, 9 + M.NAME), 0); return; }
      const v = P.WHEEL_VALUES[(group & 15) - 1];
      if (v && index < M.WHEELS) w[v.at - 1 + index] = (v.form === 19 ? hi - 20 : v.form === 26 ? ((hi << 4) | lo) - 100 : hi) & 255;
      return;
    }
    const id = [...P.LIVE].find(([, x]) => x[0] === area && x[1] === group && x[2] === index)?.[0];
    if (!id) return;
    const form = P.LIVE.get(id)[3], v = form === 0 ? hi - 64 : form === 3 ? (hi << 7) | lo : hi;
    if (area === 3) { l.cabinet[P.offsetOf(id)] = v; return; }
    if (area === 0) { const p = P.SETTINGS_PARAMS.find((x) => x.id === id); if (p.size === 2) { l.settings[p.offset] = v >> 8; l.settings[p.offset + 1] = v & 255; } else l.settings[p.offset] = v; return; }
    l.sound[P.offsetOf(id)] = v & 255;
    if (id === '08.5') { l.sound[P.offsetOf('08.7')] = 1; l.sound[P.offsetOf('08.8')] = 1; l.sound[P.offsetOf('08.9')] = 1; P.reverbTimes(l.sound); } // times of its own
    if (id === '07.7' || /^00\.1[3-7]$/.test(id)) follow();
  }
  function takeBlock(b) {
    const p = M.parseBlock(b), dev = b[2], reply = (s) => [M.ack(dev, p.kind, p.n, s)];
    if (!p.data) return reply(5);
    if (!st.live.settings[own[1]]) return reply(6);
    if (p.kind === M.KIND.SETUP) {
      if (p.n === 0) st.image = Uint8Array.from(st.flash);
      if (!st.image) return reply(5);
      st.image.set(p.data.subarray(0, Math.min(M.BLOCK, M.SIZE - p.n * M.BLOCK)), p.n * M.BLOCK);
      if (p.n === M.LAST) { const s = own.map((o) => st.live.settings[o]); st.flash = st.image; st.image = null; load(st.flash); own.forEach((o, i) => { st.live.settings[o] = s[i]; }); keep(); st.stores = (st.stores || 0) + 1; }
      return reply(0);
    }
    const to = sizes[p.kind], size = M.KIND_SIZE[p.kind];
    if (!to) return reply(0);
    const keepOwn = own.map((o) => st.live.settings[o]);
    st.live[to[0]].set(p.data.subarray(0, Math.min(M.BLOCK, size - p.n * M.BLOCK)), to[1] + p.n * M.BLOCK);
    own.forEach((o, i) => { st.live.settings[o] = keepOwn[i]; });
    return reply(0);
  }
  return {
    state: st,
    /** TEMPORARY DUMP on the panel. */
    panel: () => [...M.settingsDump(16, st.live.settings).reverse(), ...M.soundDump(16, st.live.sound)],
    handle(bytes) {
      const b = Uint8Array.from(bytes), dev = st.live.settings[own[2]], upper = st.live.settings[P.offsetOf('2B.0')];
      st.log.push(b);
      if (b[0] === (0xb0 | upper) && b[1] === 0) { st.bank = b[2]; return []; }
      if (b[0] === (0xc0 | upper)) { if (st.bank < M.BANKS && b[1] < M.PER_BANK) choose(st.bank, b[1]); return []; }
      if (b[0] !== 0xf0) return [];
      if (b[1] === 0x7e) return b[3] === 6 && b[4] === 1 && (b[2] === dev || b[2] === 0x7f) ? [[0xf0, 0x7e, dev, 6, 2, 0x55, 0, 0x10, 0, 0x19, 0, 0, 0, 0, 0xf7]] : [];
      if (!M.isOwn(b) || b[2] !== dev) return [];
      if (b[5] === 0x12 && b[6] === M.KIND.SETUP) { keep(); st.sending = true; return blockAt(dev, 0); }
      if (M.isAck(b) && st.sending) {
        const a = M.parseAck(b);
        if (a.status === 6) { st.sending = false; return []; }
        const next = a.status === 5 ? M.JUMP_BASE + b[8] : st.at + 1;
        if (next > M.LAST) { st.sending = false; return []; }
        return blockAt(dev, next);
      }
      if (b[5] === 0x13) { change(b); return []; }
      if (M.isBlock(b)) return takeBlock(b);
      return [];
    },
  };
}
