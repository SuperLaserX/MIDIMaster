// Demo mode of the SV-1: its side of the messages, as its system program has it. The names are made up.
import * as P from './korg-sv1-params.js';

const { M, FN, G, SLOTS, upTo } = P;
const WORDS = [['Suitcase', 'Phase Tine', 'Panning EP', 'Bright Tine', 'Digital EP', 'Glass Tine'], ['Soft Reed', 'Hard Reed', 'Stage Grand', 'Digital Piano', 'Synth Piano', 'Layer Grand'], ['Clav 1', 'Clav 2', 'Clav 3', 'Clav 4', 'Thin Piano', 'Pluck Piano'], ['Bright Grand', 'Warm Grand', 'Mono Piano', 'Old Upright', 'Piano+Strings', 'Piano+Pad'], ['Drawbars 1', 'Drawbars 2', 'Drawbars 3', 'Tube Organ', 'Combo 1', 'Combo 2'], ['Strings', 'Tape Choir', 'Ensemble', 'Voices', 'Brass 1', 'Brass 2']];
function made(n) {
  const [b, i] = n < P.SOUNDS ? [Math.floor(n / 6), n % 6] : [n % 6, (n * 5) % 6]; let d = P.initSound(n < P.SOUNDS ? WORDS[b][i] : `My ${WORDS[b][i]}`.slice(0, P.NAME));
  const put = (k, v) => P.SOUND_PARAMS.find((p) => p.key === k).set(d, v);
  SLOTS.forEach((s, k) => put(`${s.key}Type`, (n * (k + 1) + i) % s.names.length)); put('eqOn', i & 1); put('eqBass', 2 * i - 4); put('eqTreble', 6 - 2 * b); put('preOn', i % 3 ? 1 : 0); put('ampOn', b < 3 ? 1 : 0); put('cabOn', b < 3 ? 1 : 0); put('modOn', b === 4 || i === 2 ? 1 : 0); put('revOn', 1); put('curve', b === 3 ? 1 + (i % 2) : 0); d = P.withPlace(d, n); return d;
}
export function sv1Sim() {
  const st = { sounds: upTo(P.PLACES).map(made), global: P.initGlobal(), curves: [P.initCurve(), P.initCurve()], curve: P.initCurve(), at: 0, key: 60, dest: null, curveTo: null, curveNew: '', changed: 0 }; st.edit = st.sounds[0].slice(); st.curve.fill(0, 1, 89); st.curve[0] = 0;
  st.curves.forEach((c, i) => { c[0] = 6 + i; if (!i) for (let k = 0; k < P.KEYS; k++) c[1 + k] = ((k * 7) % 11) - 5 & 255; }); st.curves[0] = P.withCurveName(st.curves[0], 'Detuned'); st.curves[1] = P.withCurveName(st.curves[1], 'Free');
  const event = (g, v) => [...P.HEAD, FN.event, g, v, 0, 0, 0, 0xf7], flag = () => M.value(G.sound, 19, st.changed);
  const put = (n) => { st.at = n; st.edit = st.sounds[n].slice(); st.changed = 0; useCurve(); return [M.value(G.unit, 2, 0), flag(), event(3, 0)]; };
  const useCurve = () => { const c = curveNo(); st.curve = c > 5 ? st.curves[c - 6].slice() : P.withCurveName(new Uint8Array(P.CURVE), P.CURVES[c]); st.curve[0] = c; };
  const curveNo = () => P.SOUND_PARAMS.find((p) => p.key === 'curve').get(st.edit), store = () => { if (st.dest !== null && st.dest !== -1) return [event(5, 0), event(3, 4), event(5, 1)]; st.sounds[st.at] = P.withPlace(st.edit, st.at); st.changed = 0; return [event(5, 0), flag(), event(3, 3), event(5, 1)]; };
  function read(g, i) {
    if (g === G.edit && i < P.PLACES) return M.text(g, i, P.nameOf(st.sounds[i]), FN.value);
    if (g === G.edit && i === 52) return M.value(g, i, st.at < P.SOUNDS ? st.at : -1); if (g === G.edit && i === 53) return M.value(g, i, st.at < P.SOUNDS ? -1 : st.at - P.SOUNDS);
    if (g === G.edit && i > 61 && i < 65) return M.value(g, i, st.global[i - 58]); const u = P.GLOBAL_PARAMS.find((p) => p.msg[0] === g && p.msg[1] === i); if (u) return M.value(g, i, u.get ? u.get(st.global) : st.global[u.offset]);
    if (g === G.sound && i === 19) return flag(); if (g === G.unit && i === 1) return M.value(g, i, st.key); if (g === G.unit && i === 2) return M.value(g, i, P.CURVE_PARAMS[st.key - P.LOWEST].get(st.curve)); if (g === G.unit && i > 11 && i < 14) return M.text(g, i, P.curveName(st.curves[i - 12]), FN.value);
    const p = P.byMessage(g, i, st.edit); return M.value(g, i, p ? p.get(st.edit) : -1);
  }
  function set(b) {
    const g = b[6], i = b[7] | (b[8] << 7), v = P.valueOf(b, true);
    if (g === G.edit && i === 52) return v >= 0 && v < P.SOUNDS ? put(v) : []; if (g === G.edit && i === 53) return v >= 0 && v < P.FAVORITES ? put(P.SOUNDS + v) : [];
    if (g === G.sound && i === 0) { st.dest = v; return []; } if (g === G.sound && i === 16) { st.edit = P.withName(st.edit, P.textOf(b)); return store(); }
    if (g === G.unit && i === 1) { if (v < P.LOWEST || v >= P.LOWEST + P.KEYS) return []; st.key = v; return [read(g, 2), read(g, 1)]; } if (g === G.unit && i === 2) { if (Math.abs(v) > 99) return []; P.CURVE_PARAMS[st.key - P.LOWEST].set(st.curve, v); return [read(g, 2)]; }
    if (g === G.unit && i === 4) { st.curveTo = v; return []; } if (g === G.unit && i === 5) { st.curveNew = P.textOf(b); return []; }
    const u = P.GLOBAL_PARAMS.find((p) => p.msg[0] === g && p.msg[1] === i); if (u) { if (v < u.min || v > u.max) return []; st.global[u.offset] = v & 255; return [read(g, i)]; }
    const p = P.byMessage(g, i, st.edit); if (!p || v < p.min || v > p.max) return []; p.set(st.edit, v); const first = !st.changed; st.changed = 1; if (p.key === 'curve') useCurve();
    return [...(first ? [flag()] : []), ...(p.fx || /^(eq|rx)(Bass|Mid|Treble)$/.test(p.key) ? [] : [read(g, i)])];
  }
  function run(g, i) {
    if (g === G.sound && i === 1) return store(); if (g === G.sound && i === 2) return put(st.at); if (g === G.unit && i === 30) return [event(5, 0), event(5, 1)];
    if (g === G.unit && i === 3) { if (![6, 7].includes(st.curveTo)) throw new Error('This stops a real SV-1: no number of a curve was given.'); st.curves[st.curveTo - 6] = P.withCurveName(st.curve, st.curveNew); st.curves[st.curveTo - 6][0] = st.curveTo; return [event(4, 0), read(g, st.curveTo + 6)]; }
    return [];
  }
  return { state: st, handle(b) {
    const fn = P.fnOf(b); if (fn === null) return null;
    const out = fn === FN.ask ? [read(b[6], b[7] | (b[8] << 7))] : fn === FN.set ? set(b) : fn === FN.run ? run(b[6], b[7]) : [];
    return out.length ? out.map((x) => Uint8Array.from(x)) : null;
  } };
}
