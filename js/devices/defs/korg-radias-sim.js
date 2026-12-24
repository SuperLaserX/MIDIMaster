// The simulated RADIAS (demo mode, tests): what OS 2.00 does with what it receives (docs/devices/korg-radias.md).

import * as C from './korg-radias-codec.js';
import * as P from './korg-radias-params.js';

const { FN, COUNT, M } = C;
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const VERSION = [0x00, 0x02, 0x01, 0x00];
/** What the unit keeps of its own when it is sent global settings: Memory Protect, MIDI channel, Routing, SysEx filter. */
export const KEPT = [[2, 0x80], [6, 0x0f], [7, 0x30], [14, 0x20]];
const byNumber = (params) => new Map(params.filter((p) => p.id !== undefined).map((p) => [`${p.id}/${p.sub}`, p]));

export function applyChange(map, d, id, sub, v) {
  const p = map.get(`${id}/${sub}`);
  if (p) P.writeValue(d, p, v);
  return p;
}
export const PROGRAM_IDS = byNumber(P.PROGRAM), KIT_IDS = byNumber(P.KIT);
/** Where a change of a name character goes, or -1: the program's and its timbres', the kit's and its instruments'. */
export function nameByte(kit, id, sub) {
  if (sub > 11) return -1;
  if (id === 0) return sub;
  if (kit) return id >= 0x10 && id < 0x30 && !(id & 1) ? P.instAt((id - 0x10) >> 1) + sub : -1;
  return id >= 0x15 && id <= 0x45 && (id & 15) === 5 ? P.AT.timbre[(id >> 4) - 1] + 16 + sub : -1;
}

export function simulate() {
  const fx = (d, params, key, type) => { for (const [k, v] of [['on', 1], ['type', type]]) P.writeValue(d, params.find((p) => p.key === `${key}_${k}`), v); return d; };
  const wave = (d, i) => { P.AT.timbre.forEach((b) => P.setWave(d, b, i % 4)); if (!i) return d; fx(d, P.PROGRAM, 't1_fx1', 1 + (i % 28)); return fx(d, P.PROGRAM, 'mfx', 1 + (i % 30)); };
  const NO = (i) => `Demo ${String(i + 1).padStart(3, '0')}`;
  const set = (make) => { const list = range(COUNT.templates, make), all = new Uint8Array(list[0].length * COUNT.templates); list.forEach((d, i) => all.set(d, i * d.length)); return all; };
  const s = {
    mode: 0, current: 0,
    programs: range(COUNT.programs, (i) => wave(P.initProgram(`Demo ${P.progLabel(i)}`), i)), kits: range(COUNT.kits, (i) => P.initKit(`Demo ${P.kitLabel(i)}`)),
    motions: range(COUNT.motions, (n) => C.motionImage(Uint8Array.from({ length: 64 * 16 }, (_, i) => { const t = i >> 4, b = i & 15; return Math.max(0, Math.round(200 - 40 * Math.abs(b - (8 + 6 * Math.sin((t + 4 * n) / 9))))); }))),
    templates: [set((i) => P.initTimbreTemplate(NO(i))), set((i) => fx(P.initInsertTemplate(NO(i)), P.INSERT_TEMPLATE, 'fx', 1 + (i % 30))), set((i) => fx(P.initMasterTemplate(NO(i)), P.MASTER_TEMPLATE, 'fx', 1 + (i % 30)))],
    global: P.initGlobal(),
  };
  s.edit = Uint8Array.from(s.programs[0]); s.kitEdit = Uint8Array.from(s.kits[0]);
  const ch = () => s.global[6] & 15, locked = () => !!(s.global[2] & 0x80);
  const say = (fn, ...x) => [Uint8Array.from([0xf0, 0x42, 0x30 | ch(), C.ID, fn, ...x, 0xf7])];
  const change = (map, d, kit, m) => {
    const at = nameByte(kit, m.id, m.sub);
    if (at >= 0) d[at] = Math.max(32, Math.min(127, m.value)); else applyChange(map, d, m.id, m.sub, m.value);
    return [];
  };
  let msb = 0, lsb = 0;
  return {
    state: s,
    handle(b) {
      if (b[0] < 0xf0) {
        if ((b[0] & 15) !== ch()) return null;
        if ((b[0] & 0xf0) === 0xb0 && b[1] === 0) msb = b[2]; if ((b[0] & 0xf0) === 0xb0 && b[1] === 32) lsb = b[2];
        if ((b[0] & 0xf0) !== 0xc0) return null;
        if (msb === 0 && lsb < 2 && s.global[14] & 1) { s.current = lsb * 128 + b[1]; s.edit = Uint8Array.from(s.programs[s.current]); }
        return [];
      }
      if (b[1] === 0x7e && b[3] === 6 && b[4] === 1) return [Uint8Array.from([0xf0, 0x7e, ch(), 6, 2, 0x42, C.ID, 0, 0, 0, ...VERSION, 0xf7])];
      const m = C.parse(b), c = ch();
      if (!m || m.ch !== c || !(s.global[14] & 0x20)) return m ? [] : null;
      const put = (run) => { if (!m.good || locked()) return say(FN.error); run(); return say(FN.ok); };
      const edit = (run) => { if (!m.good) return say(FN.error); run(); return say(FN.ok); };
      switch (m.fn) {
        case FN.editReq: return [M.edit(c, s.edit)];
        case FN.programReq: return m.n < COUNT.programs ? [M.program(c, m.n, s.programs[m.n])] : say(FN.error);
        case FN.kitEditReq: return [M.kitEdit(c, s.kitEdit)];
        case FN.kitReq: return m.n < COUNT.kits ? [M.kit(c, m.n, s.kits[m.n])] : say(FN.error);
        case FN.motionReq: return m.n < COUNT.motions ? [M.motion(c, m.n, s.motions[m.n])] : say(FN.error);
        case FN.motionEditReq: return [M.motionEdit(c, s.motions[0])];
        case FN.globalReq: return [M.global(c, s.global)];
        case FN.templateReq: return m.k < 3 ? [M.template(c, m.k, s.templates[m.k])] : say(FN.error);
        case FN.modeReq: return say(FN.mode, s.mode, 0, 0, 4);
        case FN.setMode: s.mode = m.n; return say(FN.ok);
        case FN.edit: return edit(() => { s.edit = m.data; });
        case FN.kitEdit: return edit(() => { s.kitEdit = m.data; });
        case FN.motionEdit: return edit(() => {});
        case FN.program: return put(() => { s.programs[m.n] = m.data; });
        case FN.kit: return put(() => { s.kits[m.n] = m.data; });
        case FN.motion: return edit(() => { s.motions[m.n] = m.data; });
        case FN.template: return edit(() => { s.templates[m.k] = m.data; });
        case FN.global: return put(() => { for (const [at, mask] of KEPT) m.data[at] = (m.data[at] & ~mask) | (s.global[at] & mask); s.global = m.data; });
        case FN.change: return change(PROGRAM_IDS, s.edit, false, m);
        case FN.kitChange: return change(KIT_IDS, s.kitEdit, true, m);
        case FN.write: if (locked() || s.mode > 1) return say(FN.writeError); s.programs[m.n] = Uint8Array.from(s.edit); return say(FN.written);
        case FN.kitWrite: if (locked() || s.mode < 2) return say(FN.writeError); s.kits[m.n] = Uint8Array.from(s.kitEdit); return say(FN.written);
        default: return say(FN.format);
      }
    },
  };
}
