// Presets of the Fractal Audio AX8 <-> the shared model's effects (core/mainlib/common.js). The whole preset travels in `extra`, so another AX8
// gets every word. What the scene being played uses is what counts.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, nearestName, tidy } from './translate-helpers.js';
import * as F from './fractal-ax8-format.js';

const FAMILY = 'fractal-ax8', { range, byId } = F, clamp01 = (v) => Math.max(0, Math.min(1, v)), num = (v) => typeof v === 'number' && Number.isFinite(v), live = (e) => (e && (e.level ?? 1) > 0 ? e : null);
// Modulation blocks: [block, its name in the shared model, rate, depth, mix]
const MODS = [[116, 'Chorus', 2, 4, 10], [118, 'Flanger', 1, 3, 11], [122, 'Phaser', 2, 5, 11], [128, 'Tremolo', 2, 3, 6], [120, 'Rotary', 0, 2, 5], [124, 'Wah', null, null, null]];
const PEQ = [104, 105], KINDS = ['lowshelf', 'peak', 'peak', 'peak', 'highshelf'], EQ_TOP = 12;
const order = (d) => range(F.CELLS).map((i) => F.cell(d, i)).filter((id) => byId.has(id) && !F.bypassed(d, id));
const code = (id) => byId.get(id).code, shown = (d, id, k) => F.textOf(code(id), k, F.raw(d, id, k)), amount = (d, id, k) => Number.parseFloat(shown(d, id, k)), part = (d, id, k) => clamp01(F.raw(d, id, k) / F.TOP);

export function ax8Translator() {
  function toCommon(d) {
    const on = order(d), first = (...l) => l.find((id) => on.includes(id)), effects = {}, stages = [];
    if (first(100)) stages.push({ type: 'compressor' }); if (first(150)) stages.push({ type: 'gate' }); if (stages.length) effects.dynamics = { type: stages[0].type, level: 1, stages };
    const drive = first(133, 134), amp = first(106);
    if (drive) effects.distortion = { type: shown(d, drive, 0), drive: part(d, drive, 1), level: 1 }; else if (amp) effects.distortion = { type: shown(d, amp, 0), drive: part(d, amp, 1), level: 1 };
    const eq = first(...PEQ); if (eq) effects.eq = { type: 'EQ', bands: KINDS.map((kind, i) => ({ name: `Band ${i + 1}`, kind: kind !== 'peak' && F.raw(d, eq, i ? 16 : 15) === 1 ? 'peak' : kind, hz: amount(d, eq, i), q: amount(d, eq, 5 + i), gain: amount(d, eq, 10 + i) })) };
    const mod = MODS.find(([id]) => on.includes(id)); if (mod) { const [id, type, rate, depth, mix] = mod; effects.modulation = { type: id === 128 && F.raw(d, id, 0) === 1 ? 'Auto pan' : type, rate: rate === null ? 0.5 : part(d, id, rate), depth: depth === null ? 1 : part(d, id, depth), level: mix === null ? 1 : part(d, id, mix) }; }
    const pitch = first(130); if (pitch && F.gateOf('PIT', 11)?.[1].has(F.raw(d, pitch, 0))) effects.pitch = { type: 'Pitch shifter', cents: 100 * amount(d, pitch, 11), level: part(d, pitch, 23) };
    const delay = first(112, 113); if (delay) effects.delay = { type: shown(d, delay, 0), ms: amount(d, delay, 2), feedback: clamp01(Math.abs(amount(d, delay, 4)) / 100), level: part(d, delay, 17) };
    const reverb = first(110); if (reverb) { const seconds = amount(d, reverb, 1), pre = amount(d, reverb, 9); effects.reverb = { type: shown(d, reverb, 0), seconds, time: clamp01(seconds / 10), preDelayMs: pre, preDelay: clamp01(pre / 500), level: part(d, reverb, 13) }; }
    const data = Array.from(d.slice(0, 2 * F.end(d)));
    return { model: COMMON_MODEL, kind: 'effect', name: F.getName(d), effects, extra: { family: FAMILY, model: 'AX8', type: on.map((id) => byId.get(id).name).join(' > ') || 'No effect on', data, scene: F.sceneNow(d), match: hashBytes(data) } };
  }

  function fromCommon(c) {
    const r = emptyReport(), x = c?.extra;
    if (x?.family === FAMILY && Array.isArray(x.data) && x.data.length > 2 * F.AT.body && x.data.length <= 2 * F.WORDS) { const d = new Uint8Array(F.SIZE); d.set(x.data.map((b) => b & 255)); F.put(d, F.AT.now, x.scene & 7); if (c.name && c.name !== F.getName(d)) F.setName(d, c.name); r.mapped.push('Preset (exact)'); return { data: d, report: tidy(r) }; }
    const d = F.blank(), fx = c?.effects ?? {}, done = new Set(), chain = []; if (c?.name) F.setName(d, c.name);
    const use = (id, key, what) => { done.add(key); if (F.addBlock(d, id)) { chain.push(id); r.mapped.push(`${what} as ${byId.get(id).name}`); return true; } r.dropped.push(what); return false; };
    const set = (id, k, n, what) => { if (!num(n)) return; F.setRaw(d, id, k, F.byText(code(id), k, n)); if (what) r.approximated.push(what); }, put = (id, k, v, what) => { if (!num(v)) return; F.setRaw(d, id, k, Math.round(F.TOP * clamp01(v))); if (what) r.approximated.push(what); };
    const choose = (id, want, words) => { const list = F.span(code(id), 0).list; let i = list.indexOf(want); if (i < 0) { const w = words.find(([re]) => re.test(want)); i = w ? list.indexOf(w[1]) : -1; } if (i < 0) i = nearestName(want, list); if (i >= 0) F.setRaw(d, id, 0, i); };
    const dyn = live(fx.dynamics), stages = dyn ? (Array.isArray(dyn.stages) ? dyn.stages : [dyn]) : [];
    if (stages.some((s) => /gate|suppress/i.test(s?.type ?? ''))) { if (use(150, 'dynamics', 'Gate')) set(150, 0, -70); } if (stages.some((s) => /comp|limit/i.test(s?.type ?? ''))) use(100, 'dynamics', 'Dynamics');
    const wah = /wah/i.test(live(fx.modulation)?.type ?? ''); if (wah) use(124, 'modulation', 'Wah');
    const dist = live(fx.distortion);
    if (dist) { const t = String(dist.type ?? ''), amp = F.span('AMP', 0).list.includes(t), id = amp ? 106 : 133; if (use(id, 'distortion', 'Distortion')) { choose(id, t, [[/metal/i, 'M-ZONE DIST'], [/fuzz/i, 'PI FUZZ'], [/over|\bod\b|tube|warm/i, 'T808 OD'], [/./, 'RAT DIST']]); put(id, 1, dist.drive, 'Drive'); } if (amp) use(108, 'distortion', 'Speaker'); }
    const bands = (Array.isArray(fx.eq?.bands) ? fx.eq.bands : []).filter((b) => num(b?.gain) && b.gain);
    if (bands.length && use(104, 'eq', 'EQ')) {
      const low = bands.find((b) => /low/.test(b.kind ?? '')), high = bands.find((b) => /high/.test(b.kind ?? '')), mids = bands.filter((b) => b !== low && b !== high), rows = [[0, low], [4, high], ...mids.slice(0, 3).map((b, i) => [i + 1, b])];
      for (const [i, b] of rows) { if (!b) continue; if (Math.abs(b.gain) > EQ_TOP) r.approximated.push(`EQ limited to ${EQ_TOP} dB`); set(104, 10 + i, b.gain, 'EQ'); set(104, i, b.hz); if (b.q > 0) set(104, 5 + i, b.q); } if (mids.length > 3) r.dropped.push(`${mids.length - 3} EQ band${mids.length > 4 ? 's' : ''}`);
    }
    const mod = live(fx.modulation) ?? (live(fx.chorus) ? { type: 'chorus', ...fx.chorus } : null);
    if (mod && !wah) { done.add('chorus'); const t = String(mod.type ?? ''), row = MODS[/flang/i.test(t) ? 1 : /phas|uni-?v|vibe/i.test(t) ? 2 : /trem|pan/i.test(t) ? 3 : /rotar|leslie/i.test(t) ? 4 : 0], [id, , rate, depth, mix] = row; if (use(id, 'modulation', 'Modulation')) { if (id === 128 && /pan/i.test(t)) F.setRaw(d, id, 0, 1); put(id, rate, mod.rate, 'Modulation rate'); put(id, depth, mod.depth, 'Modulation depth'); put(id, mix, mod.level, 'Modulation level'); } }
    const pitch = live(fx.pitch);
    if (pitch && use(130, 'pitch', 'Pitch')) { const semis = Math.round((num(pitch.cents) ? pitch.cents : num(pitch.semitones) ? 100 * pitch.semitones : 0) / 100); F.setRaw(d, 130, 0, 1); set(130, 11, Math.max(-24, Math.min(24, semis)), 'Pitch in semitones'); set(130, 12, Math.max(-24, Math.min(24, semis))); put(130, 23, pitch.level); }
    const delay = live(fx.delay);
    if (delay && use(112, 'delay', 'Delay')) { const t = String(delay.type ?? ''), ms = delay.ms ?? (num(delay.time) && delay.time <= 1 ? 1000 * delay.time : NaN), i = F.span('DLY', 0).list.indexOf(t); if (i >= 0) F.setRaw(d, 112, 0, i); if (ms > 8000) r.approximated.push('Delay limited to 8 s'); set(112, 2, ms, 'Delay time'); set(112, 4, 100 * clamp01(delay.feedback ?? 0), 'Feedback'); put(112, 17, delay.level, 'Delay level'); }
    const reverb = live(fx.reverb);
    if (reverb && use(110, 'reverb', 'Reverb')) { choose(110, String(reverb.type ?? ''), [[/plate/i, 'MEDIUM PLATE'], [/spring/i, 'MEDIUM SPRING'], [/room/i, 'MEDIUM ROOM'], [/chamber/i, 'MEDIUM CHAMBER'], [/ambien/i, 'AMBIENCE'], [/cathedral|church/i, 'LARGE CATHEDRAL'], [/./, 'MEDIUM HALL']]); set(110, 1, reverb.seconds ?? (num(reverb.time) && reverb.time <= 1 ? 10 * reverb.time : NaN), 'Reverb time'); set(110, 9, reverb.preDelayMs); put(110, 13, reverb.level, 'Reverb level'); }
    chain.slice(0, F.COLUMNS).forEach((id, i) => F.setCell(d, F.inRow(i), id));
    for (const k of Object.keys(fx)) if (!done.has(k) && fx[k]) r.dropped.push(`Effect ${k}`);
    if (!chain.length) r.dropped.push('Nothing the unit has: the signal goes straight through');
    return { data: d, report: tidy(r) };
  }
  return { toCommon, fromCommon };
}
