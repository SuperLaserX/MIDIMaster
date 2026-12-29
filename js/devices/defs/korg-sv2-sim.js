// Demo mode of the SV-2: its side of the messages, as its MIDI Implementation describes them. The names are made up.
import * as P from './korg-sv2-params.js';
import * as F from './korg-sv2-file.js';

const { M, FN, G, N, upTo } = P;
const WORDS = [['Suitcase', 'Stage Tine', 'Glass Tine', 'Soft Tine', 'Bell EP', 'Tine and Pad'], ['Reed One', 'Reed Two', 'Reed Amp', 'Digital EP', 'Hybrid', 'Dark Reed'], ['Concert', 'Warm Grand', 'Jazz Grand', 'Mono Grand', 'Studio', 'Grand Room'], ['Upright', 'Old Upright', 'Honky', 'Grand Strings', 'Electric Grand', 'Bright Rock'], ['Clav One', 'Clav Two', 'Clav Wah', 'Harpsi', 'Harpsi Two', 'Clav Phase'], ['Strings', 'Choir', 'Brass', 'Pipes', 'Synth Pad', 'Bass Split']];
const list = (name) => P.GROUPS.find(([n]) => n === name)[1], PICK = ['Electric Piano: Tine', 'Electric Piano: Reed', 'Acoustic Piano: Grand', 'Acoustic Piano: Upright', 'Clavier: Clav', 'Orchestra: Strings Ensemble'].map(list), PADS = list('Synth: Pad');
function made(n) {
  const b = n < P.SOUNDS ? Math.floor(n / 12) : n % 6, i = n % 6, d = P.initSound(n < P.SOUNDS ? WORDS[b][i] : `My ${WORDS[b][i]}`.slice(0, P.NAMED)), put = (k, v) => P.by(k).set(d, v);
  const g = PICK[b]; put('mainProgram', g[n % g.length][0]); if (i > 3) { put('lay1Program', PADS[i][0]); put('lay1Mute', 0); put('lay1Volume', 70); } if (b === 5 && i === 5) { put('mode', 1); put('split', 52); }
  P.SLOTS.forEach((s, k) => put(`${s.key}Type`, (n * (k + 1) + i) % s.types.length)); put('eqOn', i & 1); put('eqBass', 2 * i - 4); put('eqTreble', 6 - 2 * b); put('preOn', i % 3 ? 1 : 0); put('ampOn', b < 2 ? 1 : 0); put('cabOn', b < 2 ? 1 : 0); put('modOn', i === 2 ? 1 : 0); put('ambOn', 1);
  return P.withPlace(d, n);
}
export function sv2Sim() {
  const st = { sounds: upTo(P.PLACES).map(made), global: P.initGlobal(), curves: [P.initCurve(), P.initCurve()], at: 0, key: 60, dest: null, curveTo: null, curveNew: '', changed: 0, files: [], file: null };
  st.global.set([1, 0, 3, 0], 5); st.curves.forEach((c, i) => { c[0] = 6 + i; if (!i) for (let k = 0; k < P.KEYS; k++) c[1 + k] = ((k * 7) % 11) - 5 & 255; }); st.curves[0] = P.withCurveName(st.curves[0], 'Detuned'); st.curves[1] = P.withCurveName(st.curves[1], 'Free');
  const event = (g, i) => [...P.HEAD, FN.event, g, i, 0, 0, 0, 0xf7], tuning = () => { const c = P.by('curve').get(st.edit); st.curve = c > 5 ? st.curves[c - 6].slice() : P.withCurveName(new Uint8Array(P.CURVE), P.CURVES[c]); st.curve[0] = c; };
  const put = (n) => { st.at = n; st.edit = st.sounds[n].slice(); st.changed = 0; tuning(); return [M.set(G.edit, n < P.SOUNDS ? N.sound : N.favorite, n < P.SOUNDS ? n : n - P.SOUNDS), event(3, 0)]; }; put(0);
  function read(g, i) {
    if (g === G.edit && i < P.PLACES) return M.text(g, i, P.nameOf(st.sounds[i])); if (g === G.edit && i === N.dest) return M.set(g, i, st.at < P.SOUNDS ? -1 : st.at - P.SOUNDS); if (g === G.edit && i === N.sound) return M.set(g, i, st.at < P.SOUNDS ? st.at : 0); if (g === G.edit && i === N.favorite) return M.set(g, i, Math.max(0, st.at - P.SOUNDS));
    const v = g === G.edit ? P.VERSION.indexOf(i) : -1; if (v >= 0) return M.set(g, i, st.global[5 + v]);
    const u = P.GLOBAL_PARAMS.find((p) => p.msg[0] === g && p.msg[1] === i); if (u) return P.globalMessage(u, st.global);
    if (g === G.sound && i === 19) return M.set(g, i, st.changed); if (g === G.unit && i === 1) return M.set(g, i, st.key); if (g === G.unit && i === 2) return M.set(g, i, P.CURVE_PARAMS[st.key - P.LOWEST].get(st.curve)); if (g === G.unit && (i === 12 || i === 13)) return M.text(g, i, P.curveName(st.curves[i - 12]));
    const p = P.byMessage(g, i, st.edit); return p ? P.setting(p, st.edit) : null;
  }
  function set(b) {
    const g = b[6], i = P.numberOf(b), text = P.isText(b), v = text ? 0 : P.valueOf(b);
    if (g === G.edit && i === N.sound) return v >= 0 && v < P.SOUNDS ? put(v) : [event(3, 1)]; if (g === G.edit && i === N.favorite) return v >= 0 && v < P.FAVORITES ? put(P.SOUNDS + v) : [event(3, 1)]; if (g === G.edit && i === N.dest) { st.dest = v; return []; }
    if (text && g === G.sound && i === 1) { if (!(st.dest >= 0)) return [event(3, 4)]; const n = P.SOUNDS + st.dest; st.dest = null; st.sounds[n] = P.withPlace(P.withName(st.edit, P.textOf(b)), n); st.changed = 0; return [event(3, 3)]; }
    if (g === G.unit && i === 1) { if (v >= P.LOWEST && v < P.LOWEST + P.KEYS) st.key = v; return []; } if (g === G.unit && i === 2) { if (Math.abs(v) < 100) P.CURVE_PARAMS[st.key - P.LOWEST].set(st.curve, v); return []; }
    if (g === G.unit && i === 4) { st.curveTo = v; return []; } if (g === G.unit && i === 5) { st.curveNew = P.textOf(b); return []; }
    const u = P.GLOBAL_PARAMS.find((p) => p.msg[0] === g && p.msg[1] === i); if (u) { if (v >= u.min && v <= u.max) st.global[u.offset] = v & 255; return []; }
    const p = P.byMessage(g, i, st.edit); if (!p) return []; st.edit = P.soundFrom([b], st.edit); st.changed = 1; if (p.key === 'curve') tuning(); return [];
  }
  function run(g, i) {
    if (g !== G.unit || i !== 3) return []; if (!P.USER.includes(st.curveTo) || !st.curveNew) return [event(4, 1)];
    st.curves[st.curveTo - 6] = P.withCurveName(st.curve, st.curveNew); st.curves[st.curveTo - 6][0] = st.curveTo; st.curveTo = null; st.curveNew = ''; return [event(4, 0)];
  }
  /** A backup file: the bytes here are of the demo only. */
  function file(b) {
    if (F.isRequest(b)) { const name = String.fromCharCode(...b.slice(10, -1)); return F.pack(new TextEncoder().encode(`demo ${name} `.repeat(20)), name); }
    if (F.restores(b)) st.file = [b]; else if (st.file) st.file.push(b); else return null; if (F.isEnd(b)) { st.files.push(st.file); st.file = null; return null; } return [[0xf0, 0x7e, 0, 0x7f, b[4] === 2 ? b[5] : 0, 0xf7]];
  }
  return { state: st, handle(b) {
    const fn = P.fnOf(b), out = fn === null ? (b[1] === 0x7e && (F.isPart(b) || F.isRequest(b)) ? file(b) : null) : fn === FN.ask ? [read(b[6], P.numberOf(b))].filter(Boolean) : fn === FN.set ? set(b) : fn === FN.run ? run(b[6], P.numberOf(b)) : [];
    return out?.length ? out.map((x) => Uint8Array.from(x)) : null;
  } };
}
