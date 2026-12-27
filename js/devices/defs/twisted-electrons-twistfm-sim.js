// The demo TWISTfm: made-up presets in two folders, the answers of firmware 3.3.
import * as M from './twisted-electrons-twistfm-data.js';
import { OPS } from './twisted-electrons-twistfm-params.js';

const { CMD, FILE } = M;
/** A made-up preset for a place, different everywhere. */
export function demoSound(n) {
  const d = M.initSound(), r = (k, lo, hi) => lo + ((n * (13 + 2 * k) + k * 71) % (hi - lo + 1));
  d[1] = r(1, 0, 255); d[31] = r(2, 0, 255); d[3] = r(3, 0, 180); d[33] = r(4, 0, 180);
  OPS.forEach((o, i) => {
    d[o.level] = r(5 + i, 120, 255); d[o.wave] = n % 3 ? 0 : r(11 + i, 0, 255); M.setMultiple(d, o.mult, i + 1, r(17 + i, 0, 6));
    o.env.forEach((p, j) => { d[p] = [r(20 + i, 0, 60), r(26 + i, 60, 180), r(32 + i, 60, 250), r(38 + i, 40, 140)][j]; });
    d[185 + i] = r(44 + i, 0, 8);
  });
  if (n % 2) { d[32] = 0; d[41] = 0; }
  d[50] = r(50, 0, 80); d[48] = r(51, 90, 255); d[49] = r(52, 0, 120); d[51] = r(53, 0, 150); d[78] = r(54, 0, 60); d[59] = r(55, 0, 30); d[60] = 150;
  for (let i = 0; i < 3; i++) { d[61 + i] = r(56 + i, 40, 200); d[67 + i] = r(59 + i, 30, 160); d[64 + i] = r(62 + i, 0, 129); }
  M.setLink(d, 48, 0, 1, 160 + (n % 60)); M.setLink(d, OPS[n % 4].level, 1, 1, 90); M.setLink(d, 3, 3, 1, 200); M.setLink(d, 1, 4, n % 2, 0);
  M.setTempo(d, 80 + ((n * 17) % 90));
  [0, 3, 7, 12, 10, 7, 3, -2].forEach((x, i) => M.setStep(d, i, 61 + x, i === 3 ? 1 : i === 6 ? 2 : 0)); d[107] = 8; d[109] = 1;
  M.setName(d, `DM${String(n + 1).padStart(2, '0')}`);
  return d;
}

export function simulate() {
  const st = { sound: demoSound(0), settings: M.initSettings(), folder: 0, file: 0, folders: ['BANKA', 'BANKB'].map((name, b) => ({ name, files: Array.from({ length: b ? 5 : 12 }, (_, i) => ({ name: `DM${String(b * 12 + i + 1).padStart(2, '0')}.tfm`, data: demoSound(b * 12 + i) })) })) };
  const two = (v) => [v & 127, v >> 7], summed = (c, b) => M.cmd(c, ...b, b.reduce((a, x) => a + x, 0) & 127);
  const names = (list, first) => list.flatMap((name, i) => { const t = Array.from(name.slice(0, 20), (x) => x.charCodeAt(0)); return [...two(first + i), t.length, ...t]; });
  const pages = (list, make) => Array.from({ length: Math.max(1, Math.ceil(list.length / 2)) }, (_, p) => { const part = list.slice(2 * p, 2 * p + 2); return make(p, 2 * p + 2 >= list.length ? 1 : 0, part.length, names(part, 2 * p)); });
  const values = (c, ...b) => M.cmd(c, ...b);
  const isParam = (p) => (p === 208 ? values(CMD.isParam, ...two(p), ...two(M.tempo(st.sound))) : values(CMD.isParam, ...two(p), ...two(st.sound[p])));
  const isSetting = (n) => values(CMD.isSetting, ...two(n), ...two(st.settings[n]));
  const as = (m, c) => { const x = Uint8Array.from(m); x[5] = c; return x; };
  function setParam(p, v) {
    if (p === 208) { M.setTempo(st.sound, v); return [isParam(p)]; }
    if (p >= M.PARAMS) return [];
    const [a, b] = p === 111 ? [0, 1] : p === 112 ? [0, 3] : M.limits(p);
    st.sound[p] = Math.max(a, Math.min(b, v));
    const op = OPS.findIndex((o) => o.mult === p); if (op >= 0) st.sound[104] |= 1 << op;
    return [isParam(p)];
  }
  const findPath = (t) => { const x = /^\/([^/]+)\/([^/]+)$/.exec(t), f = x && st.folders.find((y) => y.name === x[1]); return { folder: f, name: x?.[2], at: f ? f.files.findIndex((y) => y.name === x[2]) : -1 }; };
  const load = (f, i) => { st.folder = f; st.file = i; st.sound = M.safe(st.folders[f].files[i].data); return M.cmd(CMD.changed, 0x6c); };
  function file(b) {
    const t = (at) => String.fromCharCode(...b.slice(at + 1, at + 1 + b[at])), from = t(2), to = t(3 + b[2]), done = (s) => [M.cmd(CMD.fileDone, b[0], b[1], s)];
    if (b[1] === FILE.folder) { const n = to.slice(1); if (st.folders.some((f) => f.name === n)) return done(4); st.folders.push({ name: n, files: [] }); return done(0); }
    const x = findPath(to), y = findPath(from);
    if (!x.folder || !M.TFM.test(x.name)) return done(5);
    if (b[1] === FILE.load) return x.at < 0 ? done(2) : [...done(0), load(st.folders.indexOf(x.folder), x.at)];
    if (b[1] === FILE.replace) { if (x.at < 0) return done(2); x.folder.files[x.at].data = Uint8Array.from(st.sound); return done(0); }
    if (x.at >= 0) return done(4);
    if (b[1] === FILE.create) x.folder.files.push({ name: x.name, data: Uint8Array.from(st.sound) });
    else { if (y.at < 0) return done(2); x.folder.files.push({ name: x.name, data: Uint8Array.from(y.folder.files[y.at].data) }); if (b[1] === FILE.rename) y.folder.files.splice(y.at, 1); }
    x.folder.files.sort((p, q) => (p.name < q.name ? -1 : 1));
    return done(0);
  }
  return {
    state: st,
    handle(raw) {
      const m = M.parse(raw);
      if (!m) return null;
      if (m.kind === 'request') return [M.presetMessage(st.sound)];
      if (m.kind === 'preset') { M.putPreset(st.sound, m.bytes); return null; }
      if (m.kind === 'param' && m.write) return setParam(m.param, m.value);
      if (m.kind === 'setting' && m.write) { const l = M.SETTING_LIMITS[m.n]; if (!l) return [M.cmd(CMD.error, 2, ...two(m.n))]; st.settings[m.n] = Math.max(l[0], Math.min(l[1], m.value)); return [isSetting(m.n)]; }
      if (m.kind === 'control' && m.write) { const at = { [M.CONTROL.gate]: [M.AT.gate, 1, 100], [M.CONTROL.time]: [M.AT.time, 0, 2], 83: [111, 0, 255] }[m.id]; if (!at) return null; st.sound[at[0]] = Math.max(at[1], Math.min(at[2], m.value)); return [M.cmd(CMD.isControl, m.id, ...two(st.sound[at[0]]))]; }
      if (m.kind === 'step' && m.write) { M.setStep(st.sound, m.step, m.note, m.gate); return [as(M.stepMessage(st.sound, m.step), CMD.isStep)]; }
      if (m.kind === 'link' && m.write) { m.depth.forEach((x, s) => M.setLink(st.sound, m.param, s, (m.mask >> s) & 1, x)); return [as(M.linkMessage(st.sound, m.param), CMD.isLink)]; }
      if (m.kind !== 'command') return null;
      const b = m.body;
      if (m.cmd === CMD.control) { const at = { [M.CONTROL.gate]: M.AT.gate, [M.CONTROL.time]: M.AT.time }[b[0]]; return at === undefined ? null : [M.cmd(CMD.isControl, b[0], ...two(st.sound[at]))]; }
      if (m.cmd === CMD.settings) return M.SETTINGS.map(isSetting);
      if (m.cmd === CMD.steps) return Array.from({ length: M.STEPS }, (_, i) => as(M.stepMessage(st.sound, i), CMD.isStep));
      if (m.cmd === CMD.links) {
        const all = M.TARGETS.flatMap((p) => Array.from({ length: M.SOURCES }, (_, s) => [p, s, M.link(st.sound, p, s)])).filter(([, , l]) => l.on), out = [];
        for (let i = 0; i === 0 || i < all.length; i += 16) { const part = all.slice(i, i + 16), body = [i / 16, i + 16 >= all.length ? 1 : 0, part.length, ...part.flatMap(([p, s, l]) => [...two(p), s, l.depth >> 7, l.depth & 127])]; out.push(M.cmd(CMD.isLinks, ...body, body.reduce((a, x, k) => a + (k >= 3 && k % 5 === 1 ? 0 : x), 0) & 127, b[0] ?? 0)); }
        return out;
      }
      if (m.cmd === CMD.folders) return pages(st.folders.map((f) => f.name), (p, last, n, t) => summed(CMD.isFolders, [...two(st.folder), ...two(st.folders.length), p, last, n, ...t]));
      if (m.cmd === CMD.files) { const f = st.folders[b[0] | (b[1] << 7)]; if (!f) return [M.cmd(CMD.error, 2, b[0], b[1])]; const at = st.folders.indexOf(f); return pages(f.files.map((x) => x.name), (p, last, n, t) => summed(CMD.isFiles, [...two(at), ...(at === st.folder ? two(st.file) : [127, 127]), ...two(f.files.length), p, last, n, ...t])); }
      if (m.cmd === CMD.load || m.cmd === CMD.save) {
        const f = b[0] | (b[1] << 7), i = b[2] | (b[3] << 7), op = m.cmd === CMD.save ? 1 : 0, status = !st.folders[f] ? 1 : !st.folders[f].files[i] ? 2 : 0, done = M.cmd(CMD.placeDone, op, status, ...two(f), ...two(i));
        if (status) return [done];
        if (op) { st.folders[f].files[i].data = Uint8Array.from(st.sound); return [done]; }
        return [done, load(f, i)];
      }
      if (m.cmd === CMD.file) return file(b);
      return null;
    },
  };
}
