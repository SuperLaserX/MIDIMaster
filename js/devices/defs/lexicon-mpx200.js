// Lexicon MPX 200 (2002), from its user guide and Lexicon's MIDI supplement: no program of the unit was read.
//   sound   the settings of the program that plays, read and sent value by value: the supplement gives no layout of a dump
//   system  the settings of the unit
// Its effects are those of the MPX 500, so the settings, their texts and the translator are that editor's (lexicon-mpx500-common.js).
// A value for an algorithm that does not play can stop the unit: each edit is let out only for the program last read (canEdit).
// Dumps are kept and sent back as they came. Notes: docs/devices/lexicon-mpx200.md.
import { emptyReport } from '../../core/mainlib/common.js';
import { makeMpx } from './lexicon-mpx500-common.js';
import { fxGenerator } from './fx-generator.js';
import { blockChain } from './fx-blocks.js';
import { OUTPUT, TEXTS } from './lexicon-mpx500-data.js';
import * as M from './lexicon-mpx500-format.js';
import { PRESETS, USERS, SYSTEM, FRONT, RATIO, RATIO500, told } from './lexicon-mpx200-data.js';

const { S, SOUND, CLS, PLACE, PAIRS, rd, wr, range, clamp } = M;
const NAME = 'MPX 200', PROD = 0x15, ALG = [0, 18], PRESET = [0, 20], TEMPO = [0, 17], STORE = [1, 5], NONE = 255;
const inner = makeMpx({ id: 'lexicon-mpx500', model: NAME, h100: false, product: PROD })._test; // (its id: the translator then takes and gives sounds of the MPX 500 as they are)
const chOf = (ctx) => (ctx?.channel ?? 0) & 15, parse = (raw) => M.parse(PROD, raw), at = (p) => p.join(), wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
const valueIn = (raw) => { const m = parse(raw); return m?.cls === CLS.value ? M.valueOf(m.bytes) : null; };
const isDump = (raw) => { const m = parse(raw); return !!m && m.cls !== CLS.value && m.cls !== CLS.request; };
/** What the unit told: the program that plays (algorithm, choice of the other effect), the sizes of its values, whether it counts presets from 0 or 1, what the last stores replaced. */
const unit = { alg: null, kind: 0, sizes: new Map(), base: null, loads: false, undo: [], told: false };
const ask = (ctx, path) => M.askValue(PROD, chOf(ctx), path);
const set = (ctx, path, v) => M.setValue(PROD, chOf(ctx), path, v, unit.sizes.get(at(path)) ?? (path[0] === 4 || at(path) === at(TEMPO) ? 2 : 1));

// ------------------------------------------------------------------ the sound
const kindOf = (d) => M.fxOf(d) >> 1, pairOf = (d) => PAIRS[M.algOf(d)];
const isPart = (id) => PLACE[id].alg > 3 && PLACE[id].part === 0 && PLACE[id].at < 2;
/** The settings of the algorithm that this unit names, by number. */
const idsOf = (d) => M.idsIn(d).filter((id) => told(id) && !isPart(id));
function tidy(d) {
  const o = Uint8Array.from(d), eq = Math.min(o[S.cfg], 60); o[S.cfg] = o[S.map] = 0; const t = M.tidySound(o, false);
  t.fill(0, S.adj, S.bpm); t[S.map] = 0; t[S.cfg] = eq; t[S.comp] = Math.min(t[S.comp], 4); if (t[S.preset] >= PRESETS.length) t[S.preset] = NONE; return t;
}
/** A sound with the structure of preset i and start values of the editor. */
function startOf(i) {
  const p = PRESETS[i], d = M.startSound(p.alg, p.name.slice(0, M.NAME)); M.startAlgorithm(d, p.alg, p.fx); if (p.alg > 3) wr(d, S.val, p.route);
  d[S.preset] = i; d[S.cfg] = 60; return tidy(d);
}
/** The preset whose structure is that of a sound: the unit takes algorithm, effects and routing only from a preset. */
function presetFor(d) {
  const a = M.algOf(d), f = M.fxOf(d), r = a > 3 ? rd(d, S.val) : 0, fits = (p) => (p.alg !== a ? 0 : 8 + (p.fx >> 1 === f >> 1 ? 4 : 0) + (p.route === r ? 2 : 0) + ((p.fx & 1) === (f & 1) ? 1 : 0));
  if (PRESETS[d[S.preset]] && fits(PRESETS[d[S.preset]]) === 15) return d[S.preset];
  let best = 0; PRESETS.forEach((p, i) => { if (fits(p) > fits(PRESETS[best])) best = i; }); return best;
}
const nameOf = (d) => PRESETS[d[S.preset]]?.name ?? `${M.ALG_NAMES[M.algOf(d)]}`;

/** May an edit of this sound go? Only when its algorithm and effects are what the unit plays. */
const canEdit = (d) => unit.alg === M.algOf(d) && unit.kind === kindOf(d);
const live = (path, get) => (v, ctx, d) => (canEdit(d) ? [set(ctx, path, get ? get(d) : v), ask(ctx, ALG)] : []);
const stale = (d) => { if (canEdit(d)) { unit.told = false; return ''; } if (unit.told) return ''; unit.told = true; return `Not sent: the ${NAME} may play another program. Press Get from device, or Send.`; };
const allKinds = [...new Set(Object.values(PAIRS).flatMap(([, l]) => l))];
const shown = (key, label, offset, options, rest) => ({ key, label, group: 'Program', section: 'sound', offset, options, control: 'list', readOnly: true, ...rest });
const params = [
  shown('preset', 'Preset', S.preset, [...PRESETS.map((p, i) => [i, `${i + 1} ${p.name}`]), [NONE, 'Not a preset']], { help: 'It gives the algorithm, the effects and the routing. To change these, open another preset in the list' }),
  shown('alg', 'Algorithm', S.alg, M.ALG_NAMES.map((t, i) => [i, t]), { get: M.algOf, set: () => {}, help: 'The unit takes it from the preset' }),
  { ...shown('kind', 'Other effect', S.val + 2, allKinds.map((t, i) => [i, t])), readOnly: false, relayout: true, get: (d) => Math.max(0, allKinds.indexOf(pairOf(d)?.[1][kindOf(d)])),
    set: (d, v) => { const k = pairOf(d)?.[1].indexOf(allKinds[v]) ?? -1; if (k >= 0 && k !== kindOf(d)) { const a = M.algOf(d), keep = idsOf(d).filter((id) => PLACE[id].part < 2).map((id) => [id, rd(d, M.valAt(id))]), route = rd(d, S.val), f = M.fxOf(d) & 1; M.startAlgorithm(d, a, 2 * k + f); d[S.cfg] = 60; d[S.map] = 0; for (const [id, x] of keep) wr(d, M.valAt(id), x); wr(d, S.val, route); } },
    send: () => [], after: (d) => { if (d[S.preset] < PRESETS.length) return ''; unit.kind = kindOf(d); return 'Press Get from device: the editor then reads this effect.'; },
    dynamic: (d) => (pairOf(d)?.[1].length > 1 ? { options: pairOf(d)[1].map((t) => [allKinds.indexOf(t), t]), readOnly: d[S.preset] < PRESETS.length } : { hidden: true }), help: 'The unit does not tell the second effect of a user program. If it is another one, set it here, then press Get from device' },
  shown('route', 'Routing', S.val, M.ROUTES.map((t, i) => [i, t]), { get: (d) => (pairOf(d) ? rd(d, S.val) & 3 : 0), set: () => {}, dynamic: (d) => (pairOf(d) && d[S.preset] < PRESETS.length ? {} : { hidden: true }), help: 'How the two effects are connected. The unit takes it from the preset' }),
  ...inner.params.filter((p) => /^p\d+$/.test(p.key) && told(+p.key.slice(1))).map((p) => { const id = +p.key.slice(1); return { ...p, send: live(PLACE[id].path, (d) => rd(d, M.valAt(id))), after: stale }; }),
];
const FACE = {
  adjust: ['Adjust', 'It moves other settings: press Get from device to see them'], level: ['Level / balance', 'Level of the effect. With two effects, the balance between them'], mix: ['Mix', 'Dry against effect'], eq: ['EQ', 'High cut on the output'],
  ratio: ['Ratio', 'The compressor before the effects'], thresh: ['Threshold', 'The input level where the compressor starts'], catk: ['Attack', 'How fast the compressor starts'], crel: ['Release', 'How fast the compressor lets go'],
};
const FACE_TEXT = { adjust: String, level: (v) => M.show(331, v), mix: (v) => M.show(332, v), eq: (v) => TEXTS['38'][v], ratio: (v) => RATIO[v], thresh: (v) => M.show(480, v), catk: (v) => M.CTIME[v], crel: (v) => M.CTIME[v] };
for (const [key, n, max, offset] of FRONT) params.push({
  key, label: FACE[key][0], group: n > 3 ? 'Compressor' : 'Front panel', section: 'sound', offset, help: FACE[key][1], send: live([2, n]), after: stale,
  ...(['ratio', 'catk', 'crel'].includes(key) ? { options: range(max + 1).map((v) => [v, FACE_TEXT[key](v)]), control: 'list' } : { min: 0, max, control: 'knob', knobScale: 'raw', format: FACE_TEXT[key] }),
});
params.push({ key: 'bpm', label: 'Tempo', group: 'Front panel', section: 'sound', offset: S.bpm, size: 2, min: 40, max: 400, unit: 'BPM', input: 'number', get: (d) => M.bpmOf(rd(d, S.bpm)), set: (d, v) => { if (v !== M.bpmOf(rd(d, S.bpm))) wr(d, S.bpm, M.periodOf(v)); }, send: live(TEMPO, (d) => M.bpmOf(rd(d, S.bpm))), after: stale, help: 'Delay times and rates can follow it: press Get from device to see them' });

// ------------------------------------------------------------------ reading
async function readValue(api, path) {
  const got = (raw) => { const v = valueIn(raw); return v && at(v.path) === at(path) ? v : null; };
  for (let i = 0; ; i++) try { const v = await api.request(ask(api.ctx, path), (raw) => !!got(raw), got); unit.sizes.set(at(path), v.size); return v.value; } catch (err) { if (err?.cancelled || i) throw err; }
}
const readAlg = async (api) => { const a = await readValue(api, ALG); if (a > 8) { unit.alg = null; throw new Error(`The ${NAME} plays an algorithm that this editor does not know (${a}).`); } return a; };
/** The preset with the unit's number n, when it has the algorithm that plays; else NONE. The supplement does not say if the unit counts from 0: known after the editor loaded a preset. */
const presetOf = (n, alg) => { const i = n - (unit.base ?? 0); return PRESETS[i]?.alg === alg ? i : NONE; };
async function readSound(api) {
  const alg = await readAlg(api), n = await readValue(api, PRESET), i = presetOf(n, alg), d = i === NONE ? M.startSound(alg) : startOf(i);
  if (i === NONE) { if (alg > 3) M.startAlgorithm(d, alg, 2 * (unit.alg === alg ? unit.kind : 0) + (alg > 5 && alg < 8 ? 0 : 1)); d[S.preset] = NONE; }
  for (const id of idsOf(d)) wr(d, M.valAt(id), Math.min(await readValue(api, PLACE[id].path), M.infoOf(id, false).max));
  for (const [, k, max, o] of FRONT) d[o] = Math.min(await readValue(api, [2, k]), max);
  wr(d, S.bpm, M.periodOf(await readValue(api, TEMPO)));
  if (await readAlg(api) !== alg || await readValue(api, PRESET) !== n) { unit.alg = null; throw new Error(`The ${NAME} changed its program during the read. Press Get from device again.`); }
  unit.alg = alg; unit.kind = kindOf(d); unit.told = false; return tidy(d);
}
/** Controller 32 and a program change load a program: b 1 = the presets, 0 = the user programs. */
const loadMessages = (b, i, ctx) => { const n = b ? i + 1 : 0; return [[0xb0 | chOf(ctx), 32, b ? Math.floor(n / 100) : 3], [0xc0 | chOf(ctx), b ? n % 100 : i + 1]]; };
/** {b, i} of the program that such messages load, or null. */
function loadIn(msgs) {
  const cc = msgs.find((m) => (m[0] & 0xf0) === 0xb0 && m[1] === 32), pc = msgs.find((m) => (m[0] & 0xf0) === 0xc0); if (!cc || !pc) return null;
  return cc[2] === 3 ? { b: 0, i: pc[1] - 1 } : { b: 1, i: 100 * cc[2] + pc[1] - 1 };
}
async function loadProgram(api, b, i) {
  unit.alg = null; unit.kind = 0; api.send(loadMessages(b, i, api.ctx)); if (!api.g?.demo) await wait(1200);
  const alg = await readAlg(api); if (!b) return;
  const n = await readValue(api, PRESET), right = PRESETS[i].alg === alg && (unit.base === null ? n === i || n === i + 1 : n === i + unit.base);
  if (!right) { unit.loads = false; throw new Error(`The ${NAME} did not load preset ${i + 1}. Look at MIDI Program Change and MIDI Channel under "Set on the unit first" on the Connect page.`); }
  unit.base = n - i; unit.loads = true; unit.alg = alg; unit.kind = PRESETS[i].fx >> 1; unit.told = false;
}

// ------------------------------------------------------------------ the whole sound
/** Every value of a sound; its algorithm must play. */
const valuesOf = (d, ctx) => [...idsOf(d).map((id) => set(ctx, PLACE[id].path, rd(d, M.valAt(id)))), ...FRONT.map(([, n, , o]) => set(ctx, [2, n], d[o]))];
/** Adjust and tempo move other settings, so they go first. */
function whole(d0, ctx) {
  const d = tidy(d0), i = presetFor(d), load = loadMessages(1, i, ctx); if (!unit.loads) return load; // (beforeWrite loads the preset, looks if it plays, and then all of this goes)
  if (kindOf(d) !== PRESETS[i].fx >> 1) return load; const [adjust, ...rest] = FRONT.map(([, n, , o]) => set(ctx, [2, n], d[o]));
  return [...load, set(ctx, TEMPO, M.bpmOf(rd(d, S.bpm))), adjust, ...valuesOf(d, ctx).slice(0, -FRONT.length), ...rest];
}
async function beforeWrite(api, msgs) { const l = loadIn(msgs); if (l?.b === 1 && PRESETS[l.i]) await loadProgram(api, 1, l.i); return true; }

// ------------------------------------------------------------------ dumps: kept as they come
const DUMPS = [...range(4).map((g) => ({ label: `User programs ${16 * g + 1}-${16 * g + 16}`, entry: 'User programs', path: [1, 0], v: g })), { label: 'Current program', path: [1, 1], v: 1 }, { label: 'Settings', path: [1, 2], v: 1 }];
const askDump = (k, ctx) => set(ctx, DUMPS[k].path, DUMPS[k].v);
const readDump = (api, k) => api.request(askDump(k, api.ctx), isDump, (raw) => Uint8Array.from(raw));
const storeAs = {
  label: 'Store...', title: `Store the program that plays as a user program of the ${NAME}`,
  run: async (api) => {
    if (!api.needsConnection({ both: true, what: 'Store' })) return;
    const r = await api.form('Store', [{ key: 'to', label: 'User program', type: 'select', value: '0', options: range(USERS).map((i) => [String(i), String(i + 1)]) }], 'Next'); if (!r) return; const i = Number(r.to);
    if (!(await api.confirm('Store', `Replace user program ${i + 1} with the program that plays? The ${NAME} keeps its preset, front panel knobs, compressor and tempo. All other settings go back to those of the preset. The editor reads the old programs first.`, 'Store', true))) return;
    const old = await readDump(api, i >> 4);
    if (api.g?.host?.library?.put) await api.g.host.library.put({ device: api.g.entry.id, name: `Backup: ${DUMPS[i >> 4].label.toLowerCase()}`, bytes: old, kind: 'sysex', notes: `${NAME}, ${new Date().toLocaleString()}, before a store. Send it to put these programs back.` });
    unit.undo.push(old); if (unit.undo.length > 20) unit.undo.shift(); api.send([set(api.ctx, STORE, i)]);
    api.toast(`Sent the store of user program ${i + 1}. The ${NAME} does not confirm it.`, 'info'); api.g?.emit?.('refresh');
  },
};
const putBack = {
  label: 'Put back', title: 'Undo the last store: send the 16 user programs that the editor read before it', available: () => unit.undo.length > 0,
  run: async (api) => {
    if (!unit.undo.length || !(await api.confirm('Put back', 'Send the user programs from before the last store back to the unit? They replace a group of 16.', 'Put back'))) return false;
    api.send([unit.undo.pop()]); api.toast('The old user programs are sent.', 'good'); api.g?.emit?.('refresh'); return true;
  },
};

// ------------------------------------------------------------------ Head Library: through a sound of the MPX 500
const LIST500 = M.presetsOf(false);
function to500(d0) {
  const d = tidy(d0), p = PRESETS[d[S.preset]], o = Uint8Array.from(d), f = M.fxOf(d), r = M.algOf(d) > 3 ? rd(d, S.val) : 0; M.setName(o, nameOf(d).slice(0, M.NAME)); o[S.comp] = RATIO500[d[S.comp]];
  const same = (q) => q[1] === M.algOf(d) && (q[2] >> 1 === f >> 1 || q[1] < 4), tests = [(q) => same(q) && q[0] === p?.name, (q) => same(q) && q[2] === f && q[3] === r, same, (q) => q[1] === M.algOf(d)];
  const i = tests.map((t) => LIST500.findIndex(t)).find((n) => n >= 0) ?? 0; o[S.preset] = i; M.fitMap(o); return M.tidySound(o, false);
}
const toCommon = (d) => { const c = inner.sound.toCommon(to500(d)); return { ...c, name: nameOf(d), extra: { ...c.extra, mpx200: Array.from(tidy(d)) } }; };
function fromCommon(c) {
  const mine = c?.extra?.mpx200; if (Array.isArray(mine) && mine.length === SOUND) { const r = emptyReport(); r.mapped.push('Sound (exact)'); return { data: tidy(mine), report: r }; }
  const { data: x, report } = inner.sound.fromCommon(c), r = { ...report, mapped: [...report.mapped], approximated: [...report.approximated], dropped: [...report.dropped] };
  if (range(M.ADJ).some((i) => x[S.adj + 12 * i]) || range(M.TPO).some((i) => x[S.tempo + 3 * i])) r.dropped.push('Adjust and tempo patches: those of the preset stay');
  if (M.idsIn(x).some((id) => !told(id) && !isPart(id) && !/not used|^Spare/.test(M.PARAMS[id][0]) && rd(x, M.valAt(id)) !== M.startValue(id, false))) r.dropped.push(`Settings that the ${NAME} does not offer (mono delay, ducking, optimize)`);
  const i = presetFor(Object.assign(Uint8Array.from(x), { [S.preset]: NONE })), p = PRESETS[i], a = M.algOf(x), d = startOf(i), exact = p.route === rd(x, S.val) && p.fx === M.fxOf(x);
  if (a > 3 && !exact) r.approximated.push(p.fx >> 1 === kindOf(x) ? `Routing: that of preset ${i + 1}` : `Second effect: ${PAIRS[a][1][p.fx >> 1]}`);
  for (const id of idsOf(d)) if (M.uses(x, id)) wr(d, M.valAt(id), rd(x, M.valAt(id)));
  for (const o of [S.adjust, S.level, S.mix, S.comp + 1, S.comp + 2, S.comp + 3, S.bpm, S.bpm + 1]) d[o] = x[o];
  const ratio = x[S.comp]; d[S.comp] = RATIO500.indexOf(ratio === 3 ? 4 : ratio); if (ratio === 3) r.approximated.push('Compressor ratio 4:1 as 5:1');
  return { data: tidy(d), report: r };
}

// ------------------------------------------------------------------ files: a sound as the values that the unit would answer
const toFile = (d0, ctx) => { const d = tidy(d0); return [set(ctx, ALG, M.algOf(d)), M.setValue(PROD, chOf(ctx), PRESET, d[S.preset], 2), M.setValue(PROD, chOf(ctx), TEMPO, M.bpmOf(rd(d, S.bpm)), 2), ...valuesOf(d, ctx)]; };
function fromFile(msgs) {
  const l = msgs.map(valueIn).filter(Boolean), one = (p) => l.find((v) => at(v.path) === at(p))?.value, alg = one(ALG); if (!(alg < 9)) return null;
  const i = PRESETS[one(PRESET)]?.alg === alg ? one(PRESET) : NONE, k = l.find((v) => v.path[0] === 4 && v.path[1] === alg && v.path[2] === 2 && v.path.length > 4)?.path[3] ?? 0, d = i === NONE ? M.startSound(alg) : startOf(i);
  if (i === NONE) { if (alg > 3) M.startAlgorithm(d, alg, 2 * k + (alg > 5 && alg < 8 ? 0 : 1)); d[S.preset] = NONE; }
  for (const v of l) { const id = PLACE.findIndex((p) => p && at(p.path) === at(v.path)); if (id > 0 && M.uses(d, id) && told(id)) wr(d, M.valAt(id), v.value); const f = v.path[0] === 2 && FRONT.find((x) => x[1] === v.path[1]); if (f) d[f[3]] = Math.min(v.value, f[2]); }
  if (one(TEMPO)) wr(d, S.bpm, M.periodOf(one(TEMPO))); return tidy(d);
}
/** A value that the unit sent by itself, or an answer that comes after an edit. */
function receive(raw, d) {
  const v = valueIn(raw); if (!v) return null;
  if (at(v.path) === at(ALG)) { if (v.value !== unit.alg) unit.alg = null; return null; } // (another program was loaded on the panel)
  if (!canEdit(d)) return null; const o = Uint8Array.from(d);
  if (at(v.path) === at(TEMPO)) { wr(o, S.bpm, M.periodOf(v.value)); return o; }
  if (v.path[0] === 2) { const f = FRONT.find((x) => x[1] === v.path[1]); if (!f) return null; o[f[3]] = Math.min(v.value, f[2]); return o; }
  const id = PLACE.findIndex((p) => p && at(p.path) === at(v.path)); if (id < 1 || !told(id) || !M.uses(d, id) || v.value > M.infoOf(id, false).max) return null; wr(o, M.valAt(id), v.value); return o;
}
function draw({ data: d }) {
  const p = pairOf(d), box = document.createElement('div'), chain = (l) => box.append(blockChain(l, { perRow: 4, w: 72 })); if (!p) { chain(['IN', M.ALG_NAMES[M.algOf(d)], 'OUT']); return box; }
  const two = [p[0], p[1][kindOf(d)]], r = rd(d, S.val); if (M.fxOf(d) & 1) two.reverse(); if (d[S.preset] >= PRESETS.length) { chain([two.join(' + ')]); return box; }
  if (!r) chain(['IN', ...two, 'OUT']); else two.forEach((x, i) => chain([r > 1 ? (i ? 'IN R' : 'IN L') : 'IN', x, r === 2 ? (i ? 'OUT R' : 'OUT L') : 'OUT'])); return box;
}
const sound = {
  key: 'sound', page: 'Program', icon: '◆', label: 'Program', size: SOUND, cols: 5, needs: 'sysex', init: () => startOf(0), params, sections: [{ key: 'sound', label: 'Effect' }],
  fetch: readSound, receive, name: nameOf, category: () => 'none', patchKinds: ['effect'],
  groupInfo: { Program: { draw, note: 'The preset gives these.' } },
  note: `The program that plays. Load programs from the list here. If you load one on the ${NAME}, press Get from device before you change anything.`,
  sendAll: { label: 'Send', title: 'Load the preset on the unit, then send all settings. Nothing is stored', question: (d) => { const i = presetFor(tidy(d)); return `Load preset ${i + 1} ${PRESETS[i].name} on the ${NAME} and set all its settings? Nothing is stored, but the program that plays now is lost.`; }, build: whole },
  generator: fxGenerator({ params, alg: 'alg', label: 'Algorithm', algPart: false, exclude: ['preset', 'alg', 'kind', 'route'], send: 'params' }), actions: [storeAs, putBack],
  slots: {
    label: 'Programs', banks: [[1, 'Presets'], [0, 'User programs']], count: (b) => (b ? PRESETS.length : USERS), slotLabel: (b, i) => (b ? '' : 'U') + (i + 1), names: (b) => (b ? PRESETS.map((p) => p.name) : range(USERS).map((i) => `User program ${i + 1}`)),
    writable: () => false, note: (b) => (b ? 'Edit loads the preset on the unit and reads its settings.' : 'Edit loads the program on the unit and reads its settings. At an empty place the unit keeps the program that plays. Its names cannot be read.'),
    fetch: async (api, b, i) => { await loadProgram(api, b, i); return readSound(api); }, recall: (b, i, ctx) => { unit.alg = null; return loadMessages(b, i, ctx); },
  },
  toSyx: toFile, fromSyx: fromFile, toCommon, fromCommon,
};

// ------------------------------------------------------------------ settings
const system = {
  key: 'system', mainlib: false, page: 'System', icon: '⚙', label: 'Settings', size: SYSTEM.length, cols: 4, needs: 'sysex',
  init: () => Uint8Array.from(SYSTEM, ([k]) => ({ out: 21, tempo: 1, comp: 1, channel: 1, thru: 1 }[k] ?? 0)),
  params: SYSTEM.map(([key, n, label, group, options, help], i) => ({ key: `s_${key}`, label, group, section: 'main', offset: i, options: options ?? OUTPUT.map((t, v) => [v, t]), control: 'list', help, send: (v, ctx) => set(ctx, [0, n], v) })), sections: [{ key: 'main', label: 'Settings' }],
  fetch: async (api) => { const d = system.init(); for (const [i, [, n]] of SYSTEM.entries()) d[i] = await readValue(api, [0, n]); return d; },
  receive: (raw, d) => { const v = valueIn(raw), i = v?.path[0] === 0 ? SYSTEM.findIndex((s) => s[1] === v.path[1]) : -1; if (i < 0) return null; const o = Uint8Array.from(d); o[i] = v.value; return o; },
  note: 'Each change goes to the unit at once. Then change one setting on the panel too, or the unit forgets it at power off.',
  sendAll: { label: 'Send', title: 'Write all settings', memory: true, question: () => `Replace these settings of the ${NAME}? Its MIDI channel and Out/Thru stay.`, build: (d, ctx) => SYSTEM.flatMap(([key, n], i) => (key === 'channel' || key === 'thru' ? [] : [set(ctx, [0, n], d[i])])) }, toSyx: null,
};

// ------------------------------------------------------------------ demo mode
function simulate(o = {}) {
  const st = { ch: o.channel ?? 0, base: o.base ?? 0, pc: o.pc ?? true, bank: 0, user: range(USERS).map((i) => (i < 6 ? { preset: i * 40, v: {} } : null)), v: new Map(), stored: [], got: [] };
  const load = (i, own = {}) => {
    st.preset = i; const d = startOf(i); idsOf(d).forEach((id, k) => { if (['4d', '39', '4c', '01', '13'].includes(M.infoOf(id, false).type) && (i + k) % 3 === 0) wr(d, M.valAt(id), Math.min(M.infoOf(id, false).max, rd(d, M.valAt(id)) + ((i * 7 + k * 5) % 20))); });
    for (const k of [...st.v.keys()]) if (!k.startsWith('0,') || k === at(TEMPO)) st.v.delete(k); for (const id of idsOf(d)) st.v.set(at(PLACE[id].path), [rd(d, M.valAt(id)), 2]); for (const [, n, , q] of FRONT) st.v.set(`2,${n}`, [d[q], 1]);
    st.v.set(at(TEMPO), [120, 2]); st.v.set(at(ALG), [PRESETS[i].alg, 1]); st.v.set(at(PRESET), [i + st.base, 2]); for (const [k, x] of Object.entries(own)) st.v.set(k, x);
  };
  const first = system.init(); SYSTEM.forEach(([, n], i) => st.v.set(`0,${n}`, [first[i], 1])); load(o.preset ?? 0);
  const dump = (cls, b) => [M.message(PROD, st.ch, cls, b)];
  return {
    state: st, load,
    handle(b) {
      if (b[0] < 0xf0) {
        if ((b[0] & 15) !== st.ch) return []; if ((b[0] & 0xf0) === 0xb0 && b[1] === 32) st.bank = b[2];
        if ((b[0] & 0xf0) === 0xc0 && st.pc) { const i = 100 * st.bank + b[1] - 1; if (st.bank === 3) { const u = st.user[b[1] - 1]; if (u) load(u.preset, u.v); } else if (PRESETS[i]) load(i); } return [];
      }
      if (b[1] === 0x7e) return b[3] === 6 && b[4] === 1 ? [[0xf0, 0x7e, st.ch, 6, 2, 6, 0, 0, PROD, 0, 1, 0, 0, 0, 0xf7]] : [];
      const m = parse(b); if (!m || m.dev !== st.ch) return [];
      if (m.cls === CLS.request) { const n = m.bytes[1], path = range(n).map((i) => m.bytes[3 + 2 * i] | (m.bytes[4 + 2 * i] << 8)), x = st.v.get(at(path)) ?? [0x5a, 1]; return [M.setValue(PROD, st.ch, path, x[0], x[1])]; } // (a value that is not there: garbage, as Lexicon says)
      if (m.cls !== CLS.value) { st.got.push([...b]); return []; }
      const v = M.valueOf(m.bytes); if (!v) return []; if (v.path[0] === 1) { if (v.path[1] === 0) return dump(CLS.bank, [v.value, ...Array(60).fill(7)]); if (v.path[1] < 3) return dump(v.path[1] === 1 ? CLS.current : CLS.system, Array(40).fill(9)); if (v.path[1] === 5) { st.stored.push(v.value); st.user[v.value] = { preset: st.preset, v: {} }; } return []; }
      const x = st.v.get(at(v.path)); if (!x || x[1] !== v.size) { st.crashed = at(v.path); return []; } x[0] = v.value; return [];
    },
  };
}

// ------------------------------------------------------------------ messages
const isIdentity = (raw) => raw?.[1] === 0x7e && raw[3] === 6 && raw[4] === 2 && raw[5] === 6 && raw[8] === PROD;
function pathName(path) {
  const [a, n] = path; if (a === 4) { const p = PLACE.findIndex((x) => x && at(x.path) === at(path)); return p > 0 ? M.PARAMS[p][0] : null; }
  if (a === 1) return n === 5 ? 'store' : DUMPS.find((x) => x.path[1] === n) ? 'dump' : null; if (a === 2) return FACE[FRONT.find((f) => f[1] === n)?.[0]]?.[0]; return at(path) === at(ALG) ? 'algorithm' : at(path) === at(PRESET) ? 'preset' : at(path) === at(TEMPO) ? 'tempo' : SYSTEM.find((s) => s[1] === n)?.[2];
}
function describe(raw) {
  if (isIdentity(raw)) return `${NAME} identity`; const m = parse(raw); if (!m) return null; if (isDump(raw)) return `${NAME} dump, ${raw.length} bytes`;
  const v = m.cls === CLS.value ? M.valueOf(m.bytes) : null, path = v?.path ?? range(m.bytes[1] ?? 0).map((i) => m.bytes[3 + 2 * i] | (m.bytes[4 + 2 * i] << 8)), what = pathName(path) ?? `value ${path.join('.')}`; return v ? `${NAME} ${what}: ${v.value}` : `${NAME} request: ${what}`;
}
/** The highest value that the supplement gives for a path, or -1: not a value to send. */
function topOf(path) {
  const [a, n] = path; if (a === 4) { const id = PLACE.findIndex((p) => p && at(p.path) === at(path)); return id > 0 && told(id) ? M.infoOf(id, false).max : -1; }
  if (path.length !== 2) return -1; if (a === 2) return FRONT.find((f) => f[1] === n)?.[2] ?? -1; if (a === 1) return { 0: 3, 1: 1, 2: 1, 5: USERS - 1 }[n] ?? -1; if (at(path) === at(TEMPO)) return 400; const s = SYSTEM.find((x) => x[1] === n); return s ? (s[4]?.length ?? OUTPUT.length) - 1 : -1;
}
function neverSend(raw) {
  if (raw?.[0] !== 0xf0 || raw[1] !== 6 || raw[2] !== PROD) return null; const m = parse(raw); if (!m) return `A damaged message can stop the ${NAME}.`; if (m.cls !== CLS.value) return null;
  const v = M.valueOf(m.bytes); if (!v) return `A damaged value can stop the ${NAME}.`; if (v.path[0] === 1 && v.path[1] === 3) return 'It erases all user programs.'; if (v.path[0] === 1 && v.path[1] === 4) return 'It resets the unit to the factory settings.';
  if (v.path[0] === 4 && v.path[1] !== unit.alg) return `A value for an algorithm that does not play can stop the ${NAME}. Press Get from device on the Program page first.`;
  return topOf(v.path) < 0 ? 'Lexicon does not name such a value.' : v.value > topOf(v.path) || (at(v.path) === at(TEMPO) && v.value < 40) ? `The value is out of its range: that can stop the ${NAME}.` : null;
}
function libraryItems(msgs) {
  const items = msgs.flatMap((raw, i) => (isDump(raw) ? [{ key: `d${i}`, label: 'Dump', name: '', msgs: [raw] }] : [])), d = fromFile(msgs);
  if (d) items.push({ key: 'sound', label: 'Program', name: nameOf(d), object: 'sound', data: d, msgs: [] }); return items;
}
const SLOW = new Set(PLACE.flatMap((p, id) => (p && /^(Size|Duration)$/.test(M.PARAMS[id][1]) ? [at(p.path)] : [])));
function gapAfter(b) { // (measured on the OS of the MPX 500)
  if ((b[0] & 0xf0) === 0xc0) return 1200; const m = parse(b); if (!m) return 0; if (isDump(b)) return m.bytes.length > 600 ? 9000 : 1000;
  const v = valueIn(b); return !v ? 0 : v.path[0] === 1 ? 600 : SLOW.has(at(v.path)) || at(v.path) === '2,0' || at(v.path) === at(TEMPO) ? 140 : 60;
}
const def = {
  simulate, fromDocs: true,
  coverage: `Loads the 240 presets and the 64 user programs, reads and edits what plays: every effect setting that Lexicon documents, the front panel, the compressor and the tempo. Stores user programs with their backup, keeps dumps, edits the settings of the unit. Made from Lexicon's documents, not checked on an ${NAME}.`,
  unitSetup: [
    { name: 'MIDI Channel', value: '1, or the one you choose above', where: 'System Mode (hold Bypass 2 seconds), MIDI Channel', need: 'everything this editor reads and sends.', required: true, more: 'Press Bypass to go to the next setting. 1 from the factory. "All" is possible too.' },
    { name: 'MIDI OUT/THRU', value: 'Out', where: 'System Mode, MIDI OUT/THRU', need: 'reading the unit. With Thru it never answers.', required: true, more: 'Out from the factory.' },
    { name: 'MIDI Program Change', value: 'On', where: 'System Mode, MIDI Program', need: 'loading programs, and Send.', required: true },
  ],
  midiNotes: [
    'F0 06 15 <channel 0-15> <class> ... F7, each data byte as two nibbles, the low one first. Class 06 asks for a value, class 01 gives or sets one.',
    'Controller 32 = 0, 1 or 2, then a program change: presets 1-99, 100-199, 200-240. Controller 32 = 3: user programs 1-64.',
    'Send only values of the algorithm that plays, within their range: others can stop the unit until it is switched off and on.',
    'A changed setting of the unit is kept only if one setting is also changed on its panel.',
  ],
  sysex: { manufacturer: [0x06], model: PROD }, keyboard: false, minGap: 4, gapAfter, beforeWrite,
  requests: DUMPS.map((x, k) => ({ label: x.label, ...(x.entry ? { entry: x.entry } : {}), bytes: (ctx) => askDump(k, ctx), timeout: 5000 })),
  identity: isIdentity, isOwn: (raw) => !!parse(raw), isRequest: (raw) => parse(raw)?.cls === CLS.request || (valueIn(raw)?.path[0] === 1 && valueIn(raw).path[1] < 3), recognise: isDump, describe, libraryItems, neverSend,
  skipOnSend: (raw) => { const m = parse(raw); return !m || isDump(raw) ? null : m.cls === CLS.request ? 'request(s)' : 'single value(s): open the program in the editor and press Send'; },
  rewriteOnSend: (raw, ctx) => { const m = parse(raw); if (!m || m.dev === chOf(ctx)) return null; const o = Uint8Array.from(raw); o[3] = chOf(ctx); return [o]; },
  sendQuestion: (msgs) => { const n = msgs.filter(isDump).length; return n ? { title: 'Send dumps back', text: `Send ${n} dump${n > 1 ? 's' : ''} to the ${NAME}? A dump of user programs replaces a group of 16, one of the settings replaces them all.`, ok: 'Send', dumpFirst: true } : null; },
  objects: [sound, system],
};
export default def;
export const _test = { unit, sound, system, whole, presetFor, startOf, tidy, idsOf, to500, loadMessages, topOf, storeAs, putBack, loadProgram };
