// K2500, K2600 and K2661 programs <-> the shared synth model (core/mainlib/common.js), by way of the K2000's translator: these
// units take K2000 programs as they are, and their first layers mean the same. Only the numbers of the keymaps differ: they
// are matched by name. KDFX, KB3 and further settings the K2000 lacks stay in the program itself, which goes along in `extra`.

import { programToCommon, programFromCommon, templateProgram } from '../kurzweil-k2000/model/translate.js';
import { convertProgramForK2000 } from '../kurzweil-k2000/disk/krz.js';
import { ROM_KEYMAPS } from '../kurzweil-k2000/model/romkeymaps.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { HEAD, S, T, readProgram, storedProgram, setupForm, readSetup, layerAt, layersOf, zoneAt, zonesOf, nameOf, setName, s16, put16 } from './kurzweil-k2500-model.js';

const PSEUDO = 600; // keymaps the K2000 has not: numbered here while its translator runs
const KEYMAPS = [0x9c, 0x98];
const flat = (t) => String(t ?? '').trim().toLowerCase();

export function k2500Translator({ NAMES, family, init, initSetup }) {
  const own = NAMES[T.KEYMAP], toOld = new Map(), toNew = new Map();
  const oldByName = new Map(Object.entries(ROM_KEYMAPS).map(([i, n]) => [flat(n), Number(i)]));
  for (const [i, n] of Object.entries(own)) { const o = ROM_KEYMAPS[i] !== undefined && flat(ROM_KEYMAPS[i]) === flat(n) ? Number(i) : oldByName.get(flat(n)); if (o) { toOld.set(Number(i), o); if (!toNew.has(o)) toNew.set(o, Number(i)); } }
  const words = (n) => new Set(flat(n).split(/[^a-z0-9]+/).filter(Boolean));
  /** A K2000 keymap this unit has under no name: the one sharing most words, or the first. */
  const nearest = (o) => { const w = words(ROM_KEYMAPS[o]); let best = [0, 1]; for (const [i, n] of Object.entries(own)) { const k = [...words(n)].filter((x) => w.has(x)).length; if (k > best[0]) best = [k, Number(i)]; } return best[1]; };
  const mapped = (d, f) => { for (let l = 0; l < layersOf(d); l++) for (const o of KEYMAPS) { const a = layerAt(l) + o, id = s16(d, a); if (id > 0) put16(d, a, f(id)); } return d; };
  const fromOld = (b) => mapped(readProgram(b), (id) => toNew.get(id) ?? (ROM_KEYMAPS[id] !== undefined ? nearest(id) : id));

  function toCommon(data) {
    const missing = [], d = mapped(Uint8Array.from(data), (id) => { if (toOld.has(id)) return toOld.get(id); if (!missing.includes(id)) missing.push(id); return PSEUDO + missing.indexOf(id); });
    const c = programToCommon(convertProgramForK2000(storedProgram(d)).data);
    for (const o of c.osc || []) { const m = /^k2000-keymap:(\d+)$/.exec(o.wave || ''); if (m) { const id = missing[Number(m[1]) - PSEUDO] ?? Number(m[1]); o.wave = own[id] ? `rom:${String(own[id]).trim()}` : `${family}-keymap:${id}`; } }
    c.extra = { family, program: toBase64(storedProgram(data)) };
    return c;
  }
  function fromCommon(c, base = null) {
    const x = c?.extra, named = (d, b) => { d.set((b ?? init()).subarray(0, HEAD), 0); return d; };
    if (x?.family === family && x.program) return { data: named(readProgram(fromBase64(x.program)), base), report: { ...emptyReport(), mapped: ['the whole program'] }, choices: [] };
    if (x?.family === 'kurzweil-k2000' && x.program) {
      const d = readProgram(fromBase64(x.program));
      if (d) { const lost = new Set(); mapped(d, (id) => { if (!toNew.has(id)) lost.add(id); return toNew.get(id) ?? (ROM_KEYMAPS[id] !== undefined ? nearest(id) : id); }); return { data: named(d, base), report: { ...emptyReport(), mapped: ['the whole program'], approximated: [...lost].map((id) => `Keymap ${id} ${ROM_KEYMAPS[id] ?? '(a RAM keymap)'}: not among this unit's`) }, choices: [] }; }
    }
    // the K2000's translator looks for its own names; one of ours that it has not becomes a number again below
    const ours = new Map(Object.entries(own).map(([i, n]) => [flat(n), Number(i)])), want = (c?.osc || []).filter((o) => o && o.on !== false && o.level !== 0).slice(0, 3).map((o) => { const m = /^rom:(.*)$/.exec(o.wave || ''); return m ? ours.get(flat(m[1])) ?? null : null; });
    const r = programFromCommon({ ...c, extra: undefined }, null), old = Uint8Array.from(r.data);
    const build = (b) => { const d = fromOld(b); want.forEach((id, l) => { if (id && l < layersOf(d)) put16(d, layerAt(l) + 0x9c, id); }); return d; };
    const report = { ...r.report };
    if (want.some(Boolean)) for (const k of ['approximated']) report[k] = (report[k] || []).filter((t) => !/keymap/i.test(t) || want.some((id) => id === null));
    return {
      data: named(build(old), base), report,
      choices: (r.choices || []).map((ch) => ({ ...ch, apply: (d, value) => { ch.apply(old, value, templateProgram()); d.set(build(old).subarray(HEAD), HEAD); } })),
    };
  }

  // ------------------------------------------------------------------ setups: up to eight zones
  const setupToCommon = (d) => ({
    model: COMMON_MODEL, kind: 'performance', name: nameOf(d), keyMode: zonesOf(d) > 1 ? 'layer' : 'single',
    parts: Array.from({ length: zonesOf(d) }, (_, z) => { const a = zoneAt(z); return { on: (d[a + 7] >> 2 & 3) !== 1 && d[a] < 3, channel: d[a + 1] - 1, program: s16(d, a + 2), name: NAMES[T.PROGRAM][s16(d, a + 2)]?.trim() ?? `Program ${s16(d, a + 2)}`, transpose: d[a + 0x11] << 24 >> 24, low: d[a + 0xf], high: d[a + 0x10] }; }),
    extra: { family: `${family}-setup`, setup: toBase64(setupForm(d)) },
  });
  function setupFromCommon(c, base = null) {
    const r = emptyReport(), d = initSetup(), x = c?.extra;
    if (x?.family === `${family}-setup` && x.setup) { const s = readSetup(fromBase64(x.setup)); s.set((base ?? d).subarray(0, 20), 0); r.mapped.push('the whole setup'); return { data: s, report: r, choices: [] }; }
    const parts = (c?.parts || []).slice(0, S.ZONES), clamp = (v, a, b) => Math.max(a, Math.min(b, Math.round(v)));
    d.set((base ?? d).subarray(0, 20), 0);
    if (c?.name) setName(d, c.name);
    d[HEAD + 5] = Math.max(1, parts.length);
    for (let z = 1; z < S.ZONES; z++) d.set(d.subarray(zoneAt(0), zoneAt(0) + S.ZONE), zoneAt(z));
    parts.forEach((p, z) => {
      const a = zoneAt(z);
      d[a + 1] = clamp(Number.isFinite(p.channel) && p.channel >= 0 ? p.channel : z, 0, 15) + 1;
      if (Number.isFinite(p.transpose)) d[a + 0x11] = clamp(p.transpose, -128, 127) & 255;
      if (Number.isFinite(p.low)) d[a + 0xf] = clamp(p.low, 0, 127);
      if (Number.isFinite(p.high)) d[a + 0x10] = clamp(p.high, 0, 127);
    });
    r.mapped.push(`${parts.length || 1} parts as zones: channels, keys and transpose`);
    if (parts.length) r.approximated.push('The zones\' programs: choose them here');
    if ((c?.parts || []).length > S.ZONES) r.dropped.push('Parts beyond the eighth');
    return { data: d, report: r, choices: [] };
  }
  return { toCommon, fromCommon, setupToCommon, setupFromCommon, fromOld };
}
