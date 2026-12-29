// Lexicon MPX 500 (1999, OS 1.04 and 2.02) and MPX 100 (1998, OS 1.12): one editor for both, the units share their effects and protocol.
//   program  what a user program keeps: the preset it comes from, the knobs, the tempo (and a name on the MPX 500)
//   sound    every setting of the sound that plays, also those that no knob of the unit reaches; the unit cannot store it whole
//   system   the settings of the unit
// A user bank is written whole: a store reads the bank, puts the program in and writes it back (beforeWrite).
// Messages and layouts: lexicon-mpx500-format.js, checked against the OS in an emulator (tools/lexicon/mpx500/check_editor.mjs).
import { emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { programList } from '../generic/program-list.js';
import { partsDump } from '../generic/partsdump.js';
import { blockChain } from './fx-blocks.js';
import { fxGenerator } from './fx-generator.js';
import { OUTPUT } from './lexicon-mpx500-data.js';
import * as M from './lexicon-mpx500-format.js';

const { S, R, CLS, SOUND, RECORD, rd, wr, range, clamp, PLACE, EXTRA } = M;
const FAMILY = 'lexicon-mpx500';
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
const equal = (a, b) => !!a && !!b && a.length === b.length && a.every((v, i) => v === b[i]);
const cap = (t) => t[0].toUpperCase() + t.slice(1);
const HELP = {
  'Bass multiply': 'Decay of the low end against Decay', Decay: 'Reverb time. It grows with Size', 'Bass crossover': 'Below it, Bass multiply counts', 'Decay high cut': 'High cut on the reverb tail', 'Pre-delay': 'Time before the effect starts', Size: 'Size of the room. It also scales Decay',
  Diffusion: 'How dense the start is', Spin: 'How fast the tail moves', Wander: 'How far the tail moves', Attack: 'How fast it starts', Shape: 'How the reverb builds up', Spread: 'How long it builds up', 'Output high cut': 'High cut on the effect', Duration: 'Length of the sound', 'Low slope': 'Slope of the low end. Below 0 it falls, above it rises', 'High slope': 'Slope of the high end. Below 0 it falls, above it rises',
  Routing: 'How the two effects are connected', Balance: 'Between the two effects', 'Cascade feedback': 'From the second effect back into the first', 'First effect high cut': 'High cut on the first effect', 'Second effect high cut': 'High cut on the second effect', 'Master level': 'Level of all delay taps', 'Master time': 'Scales all tap times', 'Master feedback': 'Scales the feedback', 'Master cross feedback': 'Scales the feedback from side to side',
  Mono: 'On: the delays share one mono path, for longer times', Threshold: 'The input level that ducks the delays', Release: 'How fast the delays come back', 'Sustain level': 'Level of the delays while you play', Optimize: 'Longer is smoother, shorter is quicker', Phase: 'Between the sweeps of the left and right side', Waveform: 'The shape of the sweep', 'Dry level': 'Level of the signal without the effect', Width: 'Stereo width',
};
const DUCK = /^(Attack|Release|Threshold|Sustain level)$/;
/** The card of a parameter. */
function cardOf(id) {
  const { alg, part, kind } = PLACE[id], t = M.PARAMS[id][0];
  if (alg < 4) return /^(Reflection|Echo)/.test(t) ? 'Reflections and echoes' : /^(Output|Reverb level|Decay level)/.test(t) ? 'Output' : M.ALG_NAMES[alg];
  if (part === 0) return 'Both effects';
  const name = part === 1 ? M.PAIRS[alg][0] : M.PAIRS[alg][1][kind];
  if (name === 'Delay') return /^Tap/.test(t) ? 'Delay taps' : DUCK.test(t) ? 'Delay ducking' : /^(Feedback|Input) /.test(t) ? 'Delay paths' : 'Delay';
  return name;
}

/** The definition of one of the two units. */
export function makeMpx({ id: ID, model: MODEL, h100, product: PROD, coverage, unitSetup, midiNotes }) {
  const msg = (dev, cls, b) => M.message(PROD, dev, cls, b), parse = (raw) => M.parse(PROD, raw), top = h100 ? 127 : 100;
  const fit = h100 ? () => {} : M.fitMap; // (the MPX 100 has no knob maps)
  const chOf = (ctx) => (ctx?.channel ?? 0) & 15;
  const set = (ctx, path, v, size = 1) => M.setValue(PROD, chOf(ctx), path, v, size);
  /** What the unit told of itself: its OS (2: 2.02, 1: 1.04 and the MPX 100), the last stores, the knobs of the program that move its Size, the presets with a mono delay, and until when
   *  the MPX 500 works on what it was sent: up to 2 s after a program with its knobs it loses a bank that comes in. */
  const unit = { os: h100 ? 1 : 2, asked: false, undo: [], ready: null, saved: false, slow: new Set(), mono: new Map(), calm: 0 };
  const osNow = () => unit.os, userCount = () => M.USER[h100 ? 'h' : unit.os], groupsOf = () => (!h100 && unit.os === 2 ? 4 : 1), perGroup = () => (h100 || unit.os === 2 ? 16 : 30);
  const presets = () => M.presetsOf(h100, unit.os);
  /** The unit's own number of preset i of the list: the MPX 100 keeps 128-143 for its user programs. */
  const numberOf = (i) => (h100 && i > 127 ? i + 16 : i), indexOf = (n) => (h100 && n > 143 ? n - 16 : n);
  const LOAD = h100 ? [0, 10] : [0, 19], TEMPO = h100 ? [0, 8] : [0, 16];
  const loadPreset = (n, ctx) => set(ctx, LOAD, n, 2);
  const sendTempo = (w, ctx) => set(ctx, TEMPO, h100 ? clamp(w, ...M.PERIOD) : M.bpmOf(w), 2);
  // the front of the unit: Adjust, Level, Mix and the MPX 500's compressor
  const FRONT = h100 ? { adjust: [2, 2], level: [2, 3] } : { adjust: () => [2, unit.os === 2 ? 23 : 21], level: () => [2, unit.os === 2 ? 24 : 22], mix: () => [2, unit.os === 2 ? 25 : 23] };
  const frontPath = (k) => (typeof FRONT[k] === 'function' ? FRONT[k]() : FRONT[k]);
  const whole = (d, ctx) => msg(chOf(ctx), CLS.current, M.soundBytes(M.tidySound(d, h100), h100, unit.os));

  // ------------------------------------------------------------------ reading
  const current = (raw) => { const m = parse(raw); if (m?.cls !== CLS.current) return null; const s = M.soundFrom(m.bytes, h100); if (s && !h100) unit.os = s.os; if (s) unit.mono.set(s.data[S.preset], M.monoOf(s.data)); return s; };
  const bankOf = (raw) => { const m = parse(raw); return m?.cls === CLS.bank ? M.bankFrom(m.bytes, h100) : null; };
  const isIdentity = (raw) => raw?.[1] === 0x7e && raw[3] === 6 && raw[4] === 2 && raw[5] === 6 && raw[8] === PROD;
  async function ask(api, bytes, ok, { timeout = 4000, tries = 3 } = {}) {
    for (let i = 1; ; i++) {
      try { const r = await api.g.client.request(Uint8Array.from(bytes), { match: (_m, raw) => !!ok(raw), timeout }); return ok(r.raw ?? r); } catch (err) { if (err?.cancelled || i >= tries) throw err; } // (it does not answer while it writes its memory)
    }
  }
  async function needOs(api) {
    if (h100) return;
    const v = await ask(api, [0xf0, 0x7e, 0x7f, 6, 1, 0xf7], (raw) => (isIdentity(raw) ? raw[10] || 1 : 0), { timeout: 1500 }); unit.os = v >= 2 ? 2 : 1;
  }
  const readCurrent = (api) => ask(api, M.askDump(PROD, chOf(api.ctx), CLS.current), current).then((s) => s.data);
  /** One bank of user programs: OS 2.02 sends the bank that is chosen by a value, the others all programs at once. */
  const bankRequest = (ctx, group) => (groupsOf() > 1 ? set(ctx, [1, 0], group) : M.askDump(PROD, chOf(ctx), CLS.bank));
  const readBank = (api, group) => ask(api, bankRequest(api.ctx, group), (raw) => { const b = bankOf(raw); return b && b.group === group ? b : null; }, { timeout: 7000 });
  const readUser = async (api) => { await needOs(api); const out = []; for (const g of range(groupsOf())) out.push(...(await readBank(api, g)).list); return out; };

  // ------------------------------------------------------------------ sound: every setting
  const live = (id) => (_v, ctx, d) => set(ctx, PLACE[id].path, rd(d, M.valAt(id)), 2);
  const redo = (_v, ctx, d) => whole(d, ctx);
  const kindOf = (d) => M.fxOf(d) >> 1, pairOf = (d) => M.PAIRS[M.algOf(d)];
  const allKinds = [...new Set(Object.values(M.PAIRS).flatMap(([, l]) => l))];
  const effect = { group: 'Effect', section: 'sound', send: redo, relayout: true };
  const params = [
    { ...effect, key: 'alg', label: 'Algorithm', offset: S.alg, options: M.ALG_NAMES.map((t, i) => [i, t]), control: 'list', get: M.algOf, set: (d, v) => { if (v !== M.algOf(d)) M.startAlgorithm(d, v, undefined, h100); }, help: 'A new algorithm starts with values of the editor. The patches on the old one are cleared.' },
    { ...effect, key: 'kind', label: 'Other effect', offset: S.val + 2, options: allKinds.map((t, i) => [i, t]), control: 'list', get: (d) => Math.max(0, allKinds.indexOf(pairOf(d)?.[1][kindOf(d)])),
      set: (d, v) => { const k = pairOf(d)?.[1].indexOf(allKinds[v]) ?? -1; if (k < 0 || k === kindOf(d)) return; const keep = d.slice(S.val, S.val + 2 * M.PARAMS.length), route = rd(d, S.val), order = M.fxOf(d) & 1, a = M.algOf(d), first = [...M.idsOf(a, 0)].filter((id) => PLACE[id].part < 2); M.startAlgorithm(d, a, 2 * k + order, h100); for (const id of first) if (PLACE[id].at !== 1) wr(d, M.valAt(id), keep[2 * PLACE[id].at] | (keep[2 * PLACE[id].at + 1] << 8)); wr(d, S.val, route); fit(d); },
      dynamic: (d) => (pairOf(d)?.[1].length > 1 ? { options: pairOf(d)[1].map((t) => [allKinds.indexOf(t), t]) } : { hidden: true }), help: 'The second of the two effects. A new one starts with values of the editor.' },
    { ...effect, key: 'order', label: 'First in the path', offset: S.val + 2, options: [[0, 'First'], [1, 'Second']], control: 'list', get: (d) => M.fxOf(d) & 1, set: (d, v) => { if (pairOf(d)) { wr(d, S.val + 2, (M.fxOf(d) & ~1) | v); fit(d); } }, dynamic: (d) => { const p = pairOf(d); return p ? { options: [[0, p[0]], [1, p[1][clamp(kindOf(d), 0, p[1].length - 1)]]] } : { hidden: true }; }, help: 'It comes first, or takes the left input' },
    { ...effect, key: 'route', label: 'Routing', offset: S.val, options: M.ROUTES.map((t, i) => [i, t]), control: 'list', get: (d) => (pairOf(d) ? rd(d, S.val) & 3 : 0), set: (d, v) => { if (pairOf(d)) { wr(d, S.val, v); fit(d); } }, dynamic: (d) => (pairOf(d) ? {} : { hidden: true }), help: 'How the two effects are connected' },
  ];
  PLACE.forEach((p, id) => {
    if (!p || (p.alg > 3 && p.part === 0 && p.at < 2)) return;
    const i = M.infoOf(id, h100), base = { key: `p${id}`, label: i.label, group: cardOf(id), section: 'sound', offset: M.valAt(id), size: 2, send: live(id), help: HELP[i.label] ?? `${i.label} (${cardOf(id)})` };
    if (/not used/.test(i.label)) return;
    const off = (d) => !M.uses(d, id);
    if (['02', '47', '41', '04'].includes(i.type)) params.push({ ...base, options: range(i.max + 1).map((v) => [v, M.show(id, v, h100)]), control: i.type === '04' ? 'switch' : 'list', get: (d) => (off(d) ? 0 : rd(d, base.offset)), set: (d, v) => { if (!off(d)) wr(d, base.offset, v); }, dynamic: (d) => (off(d) ? { hidden: true } : {}) });
    else params.push({ ...base, min: 0, max: i.max, control: 'knob', knobScale: 'raw', get: (d) => (off(d) ? 0 : rd(d, base.offset)), set: (d, v) => { if (!off(d)) wr(d, base.offset, v); }, format: (v) => M.show(id, v, h100), dynamic: (d) => { if (off(d)) return { hidden: true }; const size = M.sizeOf(d); return { format: (v) => M.show(id, v, h100, size), parse: (t) => M.read(id, t, h100, size) }; } });
  });
  const front = (key, label, o, max, idx, help) => ({ key, label, group: 'Front panel', section: 'sound', offset: o, min: 0, max, control: 'knob', knobScale: 'raw', format: (v) => M.show(idx, v, h100), help, send: (v, ctx) => set(ctx, frontPath(key), v) });
  const bpm = (o, help) => ({ key: 'bpm', label: 'Tempo', group: h100 ? 'Program' : 'Front panel', section: 'sound', offset: o, size: 2, min: 40, max: 400, unit: 'BPM', input: 'number', get: (d) => M.bpmOf(rd(d, o)), set: (d, v) => { if (v !== M.bpmOf(rd(d, o))) wr(d, o, M.periodOf(v)); }, send: (_v, ctx, d) => sendTempo(rd(d, o), ctx), help });
  params.push(
    { ...front('adjust', 'Adjust', S.adjust, 127, 330, 'The Adjust knob. It moves the settings on the Patches page'), relayout: true, set: (d, v) => { d[S.adjust] = v; M.applyAdjust(d, h100); } }, { ...front('level', h100 ? 'Effects level / balance' : 'Level / balance', S.level, top, 331, 'Level of the effect. With two effects it moves their Balance'), relayout: true, set: (d, v) => { d[S.level] = v; if (pairOf(d)) wr(d, S.val + 4, Math.trunc(v * 100 / top)); } },
    ...(h100 ? [] : [front('mix', 'Mix', S.mix, 100, 332, 'Dry against effect. In the settings, Mix: Global keeps the mix of the unit')]),
    { ...bpm(S.bpm, 'The tempo for the settings that follow it. In the settings, Tempo: Global keeps the tempo of the unit'), group: 'Front panel', relayout: true, set: (d, v) => { if (v !== M.bpmOf(rd(d, S.bpm))) { wr(d, S.bpm, M.periodOf(v)); M.applyTempo(d, h100); } } },
  );
  if (!h100) [['ratio', 479, M.RATIO], ['thresh', 480], ['catk', 481, M.CTIME.slice(0, 6)], ['crel', 482, M.CTIME]].forEach(([key, id, list], i) => params.push({
    key, label: EXTRA[id][0].replace('Compressor ', '').replace(/^./, (c) => c.toUpperCase()), group: 'Compressor', section: 'sound', offset: S.comp + i, ...(list ? { options: list.map((t, v) => [v, t]), control: 'list' } : { min: 0, max: 32, control: 'knob', format: (v) => M.show(id, v) }),
    send: (v, ctx) => set(ctx, [0, 24 + i], v), dynamic: () => (unit.os === 1 ? { hidden: true } : {}), help: `${EXTRA[id][0]}. The compressor is before the effects (OS 2)`,
  }));

  // Adjust: up to four destinations; tempo: up to six (MPX 100: two)
  const dest = (d, o) => { const n = d[o]; return n ? M.idsIn(d)[n - 1] : 0; };
  const many = range(M.SLOTS + 1).map((v) => [v, v ? `Setting ${v}` : 'None']);
  const targets = (d, beat) => [[0, 'None'], ...M.idsIn(d).map((id, i) => [i + 1, id]).filter(([, id]) => !/not used/.test(M.PARAMS[id][0]) && !(PLACE[id].alg > 3 && !PLACE[id].part && PLACE[id].at < 2) && (!beat || M.infoOf(id, h100).beat)).map(([n, id]) => [n, `${cardOf(id)}: ${M.PARAMS[id][0]}`])];
  /** One value of Adjust patch i: 0 the destination, 1-2 the middle positions, 3 the top, 4-7 the values there. The MPX 100 has no top. */
  const patchValue = (d, ctx, i, k) => { const o = S.adj + 12 * i, v = k < 4 ? d[o + k] : rd(d, o + 2 * k - 4); return h100 ? set(ctx, [3, i, k > 3 ? k - 1 : k], v, k ? 1 : 2) : set(ctx, [3, i, k], v, k > 3 ? 2 : 1); };
  const patchSend = (i, ks) => (v0, ctx, d) => (d[S.adj + 12 * i] && (v0 || ks[0]) ? ks.filter((k) => !h100 || k !== 3) : [0]).map((k) => (v0 || ks[0] ? patchValue(d, ctx, i, k) : set(ctx, [3, i, 0], 0, h100 ? 2 : 1))); // (None: the unit moves the next ones up)
  const topAt = (d, o) => { const id = dest(d, o); return h100 ? 255 : id ? M.infoOf(id, h100).max : 5500; };
  const showAt = (d, o, v) => { const id = dest(d, o); return id ? M.show(id, h100 ? Math.round(v * M.infoOf(id, h100).max / 255) : v, h100, M.sizeOf(d)) : String(v); };
  for (const i of range(M.ADJ)) {
    const o = S.adj + 12 * i, base = { group: `Adjust ${i + 1}`, section: 'patches', send: patchSend(i, [0, 3, 1, 2, 4, 5, 6, 7]) }, off = (d) => !d[o];
    params.push({ ...base, key: `a${i}`, label: 'Destination', offset: o, options: many, control: 'list', relayout: true, get: (d) => Math.min(d[o], M.SLOTS), set: (d, v) => { if (v === d[o]) return; d[o] = v; const t = topAt(d, o), id = dest(d, o), now = id ? (h100 ? Math.round(rd(d, M.valAt(id)) * 255 / Math.max(1, M.infoOf(id, h100).max)) : rd(d, M.valAt(id))) : 0; d[o + 1] = d[o + 2] = 64; d[o + 3] = 127; if (!v) { d.fill(0, o, o + 12); M.packPatches(d); } else range(4).forEach((k) => wr(d, o + 4 + 2 * k, k === 3 ? t : k ? now : 0)); }, dynamic: (d) => (i && !d[o - 12] ? { hidden: true } : { options: targets(d).filter(([n]) => !n || n === d[o] || !range(M.ADJ).some((q) => d[S.adj + 12 * q] === n)) }), help: 'The setting that the Adjust knob moves. A new one goes from its lowest value over the present one to its highest' });
    ['Middle 1', 'Middle 2'].forEach((t, k) => params.push({ ...base, send: patchSend(i, [1, 2]), key: `m${i}${k}`, label: t, offset: o + 1 + k, min: 0, max: h100 ? 126 : 127, relayout: true, set: (d, v) => { if (off(d)) return; d[o + 1 + k] = clamp(v, 0, h100 ? 126 : d[o + 3]); if (d[o + 2] < d[o + 1]) d[o + 2 - k] = d[o + 1 + k]; }, dynamic: (d) => (off(d) ? { hidden: true } : {}), help: 'Position of the Adjust knob where the movement can change its slope' }));
    if (!h100) params.push({ ...base, send: patchSend(i, [3, 1, 2]), key: `m${i}2`, label: 'Steps', offset: o + 3, min: 0, max: 127, relayout: true, set: (d, v) => { if (!off(d)) { d[o + 3] = v; d[o + 1] = Math.min(d[o + 1], v); d[o + 2] = Math.min(d[o + 2], v); } }, dynamic: (d) => (off(d) ? { hidden: true } : {}), help: 'The travel of the Adjust knob is divided into this many steps. Middle 1 and Middle 2 count in them' });
    ['Value at 0', 'Value at Middle 1', 'Value at Middle 2', h100 ? 'Value at the end' : 'Value at the end'].forEach((t, k) => params.push({ ...base, send: patchSend(i, [4 + k]), key: `v${i}${k}`, label: t, offset: o + 4 + 2 * k, size: 2, min: 0, max: h100 ? 255 : 5500, control: 'knob', knobScale: 'raw', get: (d) => (off(d) ? 0 : rd(d, o + 4 + 2 * k)), set: (d, v) => { if (!off(d)) wr(d, o + 4 + 2 * k, v); }, format: String, dynamic: (d) => (off(d) ? { hidden: true } : { max: topAt(d, o), format: (v) => showAt(d, o, v) }), help: `The destination there. The value between two points is in a line` }));
  }
  /** One value of a tempo patch. A new destination: all of them, as they are kept in the order of the settings. */
  const tempoValue = (d, ctx, i, k) => set(ctx, h100 ? [3, 4 + i, k] : [3, 4, 3 * i + k], d[S.tempo + 3 * i + k], h100 && !k ? 2 : 1);
  const tempoAll = (i) => (v, ctx, d) => (v ? range(h100 ? 2 : M.TPO).filter((n) => d[S.tempo + 3 * n]).flatMap((n) => range(3).map((k) => tempoValue(d, ctx, n, k))) : [set(ctx, h100 ? [3, 4 + i, 0] : [3, 4, 3 * i], 0, h100 ? 2 : 1)]);
  for (const i of range(h100 ? 2 : M.TPO)) {
    const o = S.tempo + 3 * i, base = { group: `Tempo ${i + 1}`, section: 'patches', send: tempoAll(i) };
    params.push({ ...base, key: `t${i}`, label: 'Destination', offset: o, options: many, control: 'list', relayout: true, get: (d) => Math.min(d[o], M.SLOTS), set: (d, v) => { d[o] = v; d[o + 1] = v ? d[o + 1] || 1 : 0; d[o + 2] = v ? d[o + 2] || 1 : 0; M.packPatches(d); M.applyTempo(d, h100); }, dynamic: (d) => (i && !d[o - 3] ? { hidden: true } : { options: targets(d, true).filter(([n]) => !n || n === d[o] || !range(M.TPO).some((q) => d[S.tempo + 3 * q] === n)) }), help: 'The time or rate that follows the tempo. Tap sets the tempo' });
    ['Echoes', 'In beats'].forEach((t, k) => params.push({ ...base, send: (_v, ctx, d) => (d[o] ? tempoValue(d, ctx, i, 1 + k) : []), key: `n${i}${k}`, label: t, offset: o + 1 + k, min: 1, max: 24, input: 'number', get: (d) => clamp(d[o + 1 + k], 1, 24), relayout: true, set: (d, v) => { if (d[o]) { d[o + 1 + k] = v; M.applyTempo(d, h100); } }, dynamic: (d) => (d[o] ? {} : { hidden: true }), help: 'One echo in one beat is a quarter note, 2 in 1 an eighth, 3 in 1 an eighth triplet, 4 in 3 a dotted eighth. A time that is too long is halved' }));
  }
  /** The two effects as they are connected. */
  function routing(d) {
    const p = pairOf(d); if (!p) return [[M.ALG_NAMES[M.algOf(d)]]];
    const two = [p[0], p[1][clamp(kindOf(d), 0, p[1].length - 1)]]; if (M.fxOf(d) & 1) two.reverse();
    return rd(d, S.val) === 0 ? [two] : [[two[0]], [two[1]]];
  }
  function drawRouting({ data: d }) {
    const box = document.createElement('div'), rows = routing(d), r = pairOf(d) ? rd(d, S.val) : 0;
    rows.forEach((x, i) => box.append(blockChain([r > 1 ? (i ? 'IN R' : 'IN L') : 'IN', ...x, r === 2 ? (i ? 'OUT R' : 'OUT L') : 'OUT'], { perRow: 4, w: 72 })));
    return box;
  }

  // ------------------------------------------------------------------ program: what the unit stores
  const presetName = (n) => M.presetNo(n, h100, unit.os)?.[0] ?? `Program ${n + 1}`;
  const src = { key: 'src', label: 'Made from', group: 'Program', section: 'main', offset: R.src, readOnly: true, control: 'list', ...programList({ object: 'program', values: range(presets().length).map(numberOf), label: (n) => String(indexOf(n) + 1), slot: (n) => [1, indexOf(n)], names: { get: (k) => { const [b, i] = k.split(':').map(Number); return b ? presets()[i]?.[0] : undefined; } } }), help: 'The preset that gives all other settings. To start from another one, open it in the list of presets' };
  const recSize = (d) => { const p = M.presetNo(d[R.src], h100, unit.os), k = M.knobIds(d, unit.os).findIndex((id) => id && PLACE[id] && M.PARAMS[id][1] === 'Size' && PLACE[id].alg === p?.[1]); return k < 0 ? null : rd(d, R.knob + 2 * k); };
  /** A knob's text. Two of them need more than the program holds: the reverb time (Size, when it is no knob here) and the delay times (mono or not: known once the preset was read). */
  const showKnob = (d, id, v) => { const size = recSize(d), type = EXTRA[id] ? '' : M.infoOf(id, false).type, mono = unit.mono.get(d[R.src]); return type === '39' && size === null ? String(v) : type === '48' && mono === undefined ? `${M.show(id, v, false)} (mono ${M.show(id, v, false, M.MONO)})` : M.show(id, v, false, (size ?? 0) | (mono ? M.MONO : 0)); };
  function knob(d, k, ctx) { unit.calm = Math.max(unit.calm, Date.now() + 2500); const id = M.knobIds(d, unit.os)[k]; if (PLACE[id] && SLOW.has(PLACE[id].path.join())) unit.slow.add(k); else unit.slow.delete(k); return set(ctx, [2, k], rd(d, R.knob + 2 * k), 2); }
  const recParams = [src, ...(h100
    ? [['adjust', 'Adjust', 0, 'The Adjust knob'], ['level', 'Effects level / balance', 1, 'Level of the effect, or the balance of the two effects']].map(([key, label, k, help]) => ({ key, label, group: 'Program', section: 'main', offset: R.knob + 2 * k, size: 2, min: 0, max: 127, control: 'knob', get: (d) => rd(d, R.knob + 2 * k), set: (d, v) => wr(d, R.knob + 2 * k, v), help, send: (v, ctx) => set(ctx, frontPath(key), v) }))
    : range(M.KNOBS).map((k) => {
      const o = R.knob + 2 * k, at = (d) => M.knobIds(d, unit.os)[k] || 0;
      return {
        key: `k${k}`, label: `Knob ${k + 1}`, group: `Edit page ${(k >> 2) + 1}`, section: 'main', offset: o, size: 2, min: 0, max: 5500, control: 'knob', knobScale: 'raw', get: (d) => (at(d) ? rd(d, o) : 0), set: (d, v) => { if (at(d)) wr(d, o, v); }, format: String, send: (_v, ctx, d) => knob(d, k, ctx), help: `Knob ${(k & 3) + 1} on Edit page ${(k >> 2) + 1} of the unit`,
        dynamic: (d) => { const id = at(d); return id ? { label: EXTRA[id]?.[0] ?? M.PARAMS[id][0], max: M.knobTop(id), format: (v) => showKnob(d, id, v), ...(EXTRA[id] ? {} : { parse: (t) => M.read(id, t, false, (recSize(d) ?? 0) | (unit.mono.get(d[R.src]) ? M.MONO : 0)) }) } : { hidden: true }; },
      };
    })), { ...bpm(R.bpm, 'The tempo of the program. In the settings, Tempo: Global keeps the tempo of the unit'), group: 'Program', section: 'main' }];
  /** The messages that make the unit play a user program: its preset, then what differs. */
  const loadRecord = (r0, ctx) => { unit.calm = Date.now() + 5000; const r = M.tidyRecord(r0, h100, unit.os); return [loadPreset(r[R.src], ctx), ...(h100 ? [set(ctx, frontPath('adjust'), rd(r, R.knob)), set(ctx, frontPath('level'), rd(r, R.knob + 2))] : M.knobIds(r, unit.os).flatMap((id, k) => (id ? [knob(r, k, ctx)] : []))), sendTempo(rd(r, R.bpm), ctx)]; };
  const recName = (d) => (h100 ? presetName(d[R.src]) : M.getName(d));
  function startRecord() { const r = new Uint8Array(RECORD), s = M.startSound(0, 'Init', h100); s[S.preset] = 0; r.set(M.recordOf(s, h100, 2)); return r; }

  // a user program on its way into the bank: class 7D is ours, the OS ignores it; beforeWrite puts it into the bank just read
  const draft = (slot, r, ctx) => msg(chOf(ctx), CLS.draft, [slot, ...r]);
  const bankMessage = (b, ctx) => msg(chOf(ctx), CLS.bank, M.bankBytes(b, h100));
  /** [slot, program] of every program that the messages store. */
  const storesOf = (msgs) => msgs.flatMap((raw) => {
    if (unit.ready && unit.ready.msgs.some((m) => equal(m, raw))) return unit.ready.stores;
    const m = parse(raw); if (m?.cls === CLS.draft) return [[m.bytes[0], Uint8Array.from(m.bytes.slice(1))]];
    const b = m?.cls === CLS.bank ? M.bankFrom(m.bytes, h100) : null; return b ? b.list.flatMap((r, i) => (r ? [[b.group * 16 + i, r]] : [])) : [];
  });
  async function beforeWrite(api, msgs) {
    const stores = storesOf(msgs); if (!stores.length) return true;
    await needOs(api);
    const lost = stores.filter(([n]) => n >= userCount()); if (lost.length === stores.length) throw new Error(`This ${MODEL} has ${userCount()} user programs.`);
    const n = perGroup(), out = [], undo = [];
    if (!unit.saved && api.g.host?.library?.put) {
      const all = []; for (const g of range(groupsOf())) all.push(...bankMessage(await readBank(api, g), api.ctx));
      await api.g.host.library.put({ device: api.g.entry.id, name: 'Backup of the user programs before a store', bytes: Uint8Array.from(all), kind: 'sysex', notes: `${MODEL}, ${new Date().toLocaleString()}: all user programs. Send it to put them back.` }); unit.saved = true;
    }
    for (const g of [...new Set(stores.filter(([s]) => s < userCount()).map(([s]) => Math.floor(s / n)))]) {
      const b = await readBank(api, g); undo.push(bankMessage(b, api.ctx)); const list = [...b.list];
      for (const [s, r] of stores) if (Math.floor(s / n) === g) list[s % n] = M.tidyRecord(r, h100, unit.os);
      out.push(bankMessage({ ...b, list }, api.ctx));
    }
    if (!h100 && !api.g.demo && unit.calm > Date.now()) await wait(Math.min(5000, unit.calm - Date.now()));
    unit.undo.push(undo); if (unit.undo.length > 20) unit.undo.shift();
    unit.ready = { stores, msgs: out }; msgs.splice(0, msgs.length, ...msgs.filter((raw) => !storesOf([raw]).length), ...out.map((m) => Uint8Array.from(m)));
    if (lost.length) api.toast(`${lost.length} programs did not fit: this ${MODEL} has ${userCount()}.`, 'warn', 8000);
    return true;
  }
  /** After a store: the bank read back. */
  async function afterSend(api, msgs) {
    const lost = [], unread = [];
    for (const raw of msgs) { const b = bankOf(raw); if (!b) continue; try { const now = await readBank(api, b.group); b.list.forEach((r, i) => { if (r && !equal(r, now.list[i])) lost.push(`Program ${b.group * 16 + i + 1}`); }); } catch { unread.push(`User programs from ${b.group * 16 + 1}`); } }
    return { lost, unread };
  }
  const putBack = {
    label: 'Put back', title: 'Undo the last store: write what it replaced', available: () => unit.undo.length > 0,
    run: async (api) => {
      const last = unit.undo.at(-1); if (!last || !(await api.confirm('Put back', 'Write what the last store replaced back into the unit?', 'Put back'))) return false;
      for (const m of last) await api.g.client.send(Uint8Array.from(m), { gapAfter: gapAfter(m) }); unit.undo.pop(); unit.ready = null;
      const { lost, unread } = await afterSend(api, last); if (lost.length || unread.length) api.toast(`Not put back: ${[...lost, ...unread].join(', ')}.`, 'warn', 10000); else api.toast('The last store is undone.', 'good'); api.g.emit?.('refresh'); return true;
    },
  };
  const findChannel = {
    label: 'Find the MIDI channel', title: `Ask the ${MODEL} for its channel and use it`,
    run: async (api) => { try { const dev = await ask(api, M.askValue(PROD, 0x7f, LOAD), (raw) => { const m = parse(raw); return m?.cls === CLS.value ? m.dev + 1 : 0; }, { timeout: 1500, tries: 2 }); if (dev > 16) { api.toast(`The ${MODEL} takes all channels.`, 'good'); return; } api.g.channel = dev - 1; api.toast(`The ${MODEL} is on MIDI channel ${dev}.`, 'good'); } catch (err) { if (err?.cancelled) throw err; api.toast(`The ${MODEL} did not answer. Look at "Set on the unit first" on the Connect page.`, 'warn', 8000); } },
  };

  // the lists: the user programs and the presets. "Edit" also loads the program on the unit, so that each change is heard
  const SETTLE = 950;
  async function loadAndRead(api, msgs) { api.send(msgs); if (!api.g?.demo) await wait(SETTLE); return readCurrent(api); }
  const playUser = (i, ctx) => (h100 ? [loadPreset(128 + i, ctx)] : [[0xb0 | chOf(ctx), 32, unit.os === 2 ? 26 : 24], [0xc0 | chOf(ctx), i]]);
  const banks = [[0, 'User programs'], [1, 'Presets']];
  const userRecord = async (api, i) => { await needOs(api); if (i >= userCount()) throw new Error(`This ${MODEL} has ${userCount()} user programs.`); const n = perGroup(), r = (await readBank(api, Math.floor(i / n))).list[i % n]; if (!r) throw new Error(`User program ${i + 1} is empty.`); return r; };
  const lists = {
    label: 'Programs', banks, count: (b) => (b ? presets().length : userCount()), slotLabel: (b, i) => (b || h100 ? '' : 'U') + (i + 1), names: (b) => (b ? presets().map(([n]) => n) : null),
    recall: (b, i, ctx) => (b ? [loadPreset(numberOf(i), ctx)] : playUser(i, ctx)),
  };
  const scan = async (api, onName) => { (await readUser(api)).forEach((r, i) => onName(i, r ? recName(r) : '(empty)')); };

  // ------------------------------------------------------------------ settings
  const rows = M.sysRows(h100), ON = [[0, 'Enabled'], [1, 'Disabled']], KEEP = [[0, 'Global'], [1, 'Program']];
  const cc = (max) => [[0, 'None'], ...range(max).map((v) => v + 1).filter((v) => v !== 32).map((v) => [v, v === 120 ? 'Pitch bend' : v === 121 ? 'Aftertouch' : `CC ${v}`])];
  const pcs = (from) => [[0, 'None'], ...range(128 - from, from).map((v) => [v, `Program change ${v + 1}`])];
  const channels = h100 ? [...range(16).map((v) => [v, String(v + 1)]), [16, 'Omni']] : [[0, 'Off'], ...range(16, 1).map((v) => [v, String(v)]), [17, 'Omni']];
  const FIELD = {
    out: ['Output level', 'Audio', OUTPUT.map((t, i) => [i, t]), 'Level of both outputs'], input: ['Input source', 'Audio', [[0, 'Analog stereo'], [1, 'Analog mono L'], [2, 'Analog mono R'], [3, 'S/PDIF digital']], 'What comes in'], clock: ['Clock source', 'Audio', [[0, 'Internal 44.1 kHz'], [1, 'Internal 48 kHz'], [2, 'External (S/PDIF)']], 'The digital clock. External needs a signal at the S/PDIF input'],
    digital: ['Digital output', 'Audio', [[0, h100 ? 'Wet' : 'Processed'], [1, 'Dry']], 'Dry: the unit works as an A/D converter'], mix: ['Mix', 'Modes', KEEP, 'Program: each program brings its own mix. Global: one mix for all'], comp: ['Compressor', 'Modes', KEEP, 'Program: each program brings its own compressor. Global: one for all (OS 2)'], tempo: ['Tempo', 'Modes', KEEP, 'Program: each program brings its own tempo. Global: one tempo for all'],
    bypass: ['Bypass', 'Modes', h100 ? [[0, 'Dry'], [1, 'Mute']] : [[0, 'Dry'], [1, 'Full mute'], [2, 'Input mute']], 'What the Bypass button does'], load: ['Program load', 'Modes', [[0, 'Bypass (dry)'], [1, h100 ? 'Mute' : 'Full mute']], 'What is heard while a program loads'], mode: ['Operating mode', 'Modes', [[0, 'Normal'], [1, 'Locked'], [2, 'Demo']], 'It counts from the next power-on. Locked: only user programs, no edits on the panel. Demo: the unit loads one program after the other'],
    protect: ['Memory protect', 'Modes', ON, 'Enabled: the panel stores nothing and changes no settings. This editor can still do both'], auto: ['Auto load', 'Modes', ON, 'Enabled: a program loads soon after you select it on the panel'],
    patches: ['Learned controllers', 'MIDI', ON, 'Disabled: the controllers below do nothing'], channel: ['MIDI channel', 'MIDI', channels, 'For program changes, controllers and SysEx. After a change, set the same channel in the editor'], pc: ['Program change', 'MIDI', h100 ? ON : [...ON, [2, 'R1 with MPX 1']], 'Enabled: program changes load programs'], sync: ['MIDI Clock', 'MIDI', ON, 'Enabled: the tempo follows MIDI Clock'], thru: ['MIDI Out/Thru', 'MIDI', [[1, 'Out'], [0, 'Thru']], 'With Thru the unit does not answer: the editor can no longer read it. Out brings the answers back'],
    bypc: ['Bypass', 'Program changes', pcs(h100 ? 16 : 100), 'The program change that works as the Bypass button, on any channel. The next number does the same'], tapc: ['Tap', 'Program changes', pcs(h100 ? 16 : 100), 'The program change that works as the Tap button, on any channel. The next number does the same'],
  };
  const rowOf = (k) => rows.findIndex((r) => r[0] === k);
  const LEARN = { adj: 'Adjust', mixk: 'Mix', lvl: 'Effects level / balance', tap: 'Tap', byp: 'Bypass' };
  const sysParams = rows.map((row, i) => {
    const key = row[0], base = { key: `s_${key}`, offset: i, section: 'main', send: (v, ctx) => (M.sysThere(row, unit.os) ? set(ctx, M.sysPath(row, unit.os), v) : []), dynamic: () => (M.sysThere(row, unit.os) ? {} : { hidden: true }) };
    if (FIELD[key]) {
      const [label, group, options, help] = FIELD[key], clock = rowOf('clock');
      if (key === 'input') return { ...base, label, group, options, control: 'list', help, relayout: true, set: (d, v) => { d[i] = v; if (v === 3) d[clock] = 2; } };
      if (key === 'clock') return { ...base, label, group, options, control: 'list', help: `${help}. With the S/PDIF input it is always External`, dynamic: (d) => (d[rowOf('input')] === 3 ? { options: options.slice(2) } : {}) };
      return { ...base, label, group, options, control: 'list', help };
    }
    const m = /^(k\d+|kl\d+|kh\d+|[a-z]+?)(n|l|h)?$/.exec(key), knob = /^k(l|h)?(\d+)$/.exec(key), stem = knob ? null : LEARN[key] ? key : m[1], what = knob ? knob[1] ?? '' : LEARN[key] ? '' : m[2];
    const group = knob ? `Knob ${+knob[2] + 1}` : LEARN[stem], own = { ...base, section: 'learn', group };
    return what === 'n' ? { ...own, label: 'MIDI channel', options: channels, control: 'list', help: 'The channel of its controller' } : what === 'l' ? { ...own, label: 'Low', min: 0, max: 127, help: 'The controller value for the lowest setting' } : what === 'h' ? { ...own, label: 'High', min: 0, max: 127, help: 'The controller value for the highest setting' }
      : { ...own, label: 'Controller', options: cc(row[4]), control: 'list', help: `The controller that moves ${knob ? 'this knob of the Edit pages, whatever it does in the program' : group}` };
  });
  /** All settings in one message. keep: the unit stays on the channel it was found on, and answers. */
  function systemMessage(d, ctx, keep = false) {
    const o = Uint8Array.from(d); if (keep) { o[rowOf('thru')] = 1; if (o[rowOf('channel')] !== (h100 ? 16 : 17)) o[rowOf('channel')] = chOf(ctx) + (h100 ? 0 : 1); }
    return msg(chOf(ctx), CLS.system, M.systemBytes(o, h100, unit.os));
  }

  // ------------------------------------------------------------------ messages the unit sends by itself: a knob was moved
  const valueIn = (raw) => { const m = parse(raw); return m?.cls === CLS.value ? M.valueOf(m.bytes) : null; };
  function soundReceive(raw, d) {
    const s = current(raw); if (s) return s.data;
    const v = valueIn(raw); if (!v) return null; const o = Uint8Array.from(d);
    if (v.path[0] === 4) { const id = PLACE.findIndex((p) => p?.path.join() === v.path.join()); if (id < 1 || !M.uses(d, id)) return null; wr(o, M.valAt(id), v.value); return o; }
    const k = ['adjust', 'level', ...(h100 ? [] : ['mix'])].find((n) => equal(frontPath(n), v.path)); if (k) { o[S[k]] = v.value; return o; }
    if (equal(v.path, TEMPO) && v.value) { wr(o, S.bpm, h100 ? v.value : M.periodOf(v.value)); return o; }
    return null;
  }
  function recReceive(raw, d) {
    const s = current(raw); if (s) return M.recordOf(s.data, h100, unit.os);
    const v = valueIn(raw); if (!v) return null; const o = Uint8Array.from(d);
    if (h100) { const k = ['adjust', 'level'].findIndex((n) => equal(frontPath(n), v.path)); if (k >= 0) { wr(o, R.knob + 2 * k, v.value); return o; } } else if (v.path[0] === 2 && v.path.length === 2 && v.path[1] < (unit.os === 2 ? 20 : 16)) { wr(o, R.knob + 2 * v.path[1], v.value); return o; }
    if (equal(v.path, TEMPO) && v.value) { wr(o, R.bpm, h100 ? v.value : M.periodOf(v.value)); return o; }
    return null;
  }

  // ------------------------------------------------------------------ Head Library
  const find = (d, card, re) => M.idsIn(d).find((id) => (!card || cardOf(id).startsWith(card)) && re.test(M.PARAMS[id][0]));
  const val = (d, id) => rd(d, M.valAt(id));
  const effectsOf = (d) => { const a = M.algOf(d); if (a < 4) return [[M.ALG_NAMES[a], 'reverb']]; const p = pairOf(d), names = [p[0], p[1][clamp(kindOf(d), 0, p[1].length - 1)]]; return names.map((n) => [n, n === 'Reverb' ? 'reverb' : n === 'Delay' ? 'delay' : n === 'Chorus' ? 'chorus' : 'modulation']); };
  function common(d, name, data, what) {
    const effects = {}, list = effectsOf(d), bal = list.length > 1 ? clamp(rd(d, S.val + 4) / 100, 0, 1) : 1;
    list.forEach(([type, k], i) => {
      const level = list.length < 2 ? 1 : i ? Math.min(1, 2 * bal) : Math.min(1, 2 * (1 - bal)); if (level < 0.02) return;
      const e = { type, level }, card = M.algOf(d) < 4 ? '' : type;
      if (k === 'reverb') { const dec = find(d, card, /^Decay$/), pre = find(d, card, /^Pre-delay$/); if (dec) { e.seconds = parseSeconds(M.show(dec, val(d, dec), h100, M.sizeOf(d))); e.time = clamp(e.seconds / 20, 0, 1); } if (pre) { e.preDelayMs = 2 * val(d, pre); e.preDelay = clamp(e.preDelayMs / 250, 0, 1); } }
      if (k === 'delay') { const t = find(d, 'Delay', /^Tap time Left 1$/), f = find(d, 'Delay', /^Feedback L to L$/); e.ms = Math.round(1000 * parseSeconds(M.show(t, val(d, t), h100, M.sizeOf(d))) * val(d, find(d, 'Delay', /^Master time$/)) / 100); e.time = clamp(e.ms / 2000, 0, 1); e.feedback = clamp(Math.abs(val(d, f) - 100) / 100, 0, 1); }
      if (k === 'chorus' || k === 'modulation') { const r = find(d, card, /^(Speed 1|Speed|Rate|Drum rate)$/), dep = find(d, card, /^(Depth|Drum depth)$/); if (r) { e.hz = val(d, r) / 100; e.rate = clamp(e.hz / 10, 0, 1); } if (dep && type !== 'Flange') e.depth = clamp(val(d, dep) / 100, 0, 1); }
      effects[k] = e; if (k === 'chorus') effects.modulation = { ...e };
    });
    return { model: 1, kind: 'effect', name, effects, extra: { family: FAMILY, model: MODEL, unit: ID, what, algorithm: M.ALG_NAMES[M.algOf(d)], data: Array.from(data), match: hashBytes(data) } };
  }
  const parseSeconds = (t) => { const n = parseFloat(t); return / ms$/.test(t) ? n / 1000 : n; };
  const soundCommon = (d0) => { const d = M.tidySound(d0, h100); return common(d, h100 ? presetName(d[S.preset]) : M.getName(d), d, 'sound'); };
  /** The sound a user program gives, as far as it is known here: the structure of its preset, its knobs, the rest as the editor starts it. */
  function soundOf(rec) {
    const p = M.presetNo(rec[R.src], h100, unit.os) ?? presets()[0], d = M.startSound(p[1], h100 ? p[0] : M.getName(rec), h100); M.startAlgorithm(d, p[1], p[2], h100); if (p[1] > 3) wr(d, S.val, p[3]);
    wr(d, S.bpm, rd(rec, R.bpm)); d[S.preset] = rec[R.src]; if (h100) { d[S.adjust] = rd(rec, R.knob); d[S.level] = rd(rec, R.knob + 2); return d; }
    d[S.cfg] = p[4]; d[S.map] = p[5]; M.knobIds(rec, unit.os).forEach((id, k) => { const v = rd(rec, R.knob + 2 * k); if (id === 330) d[S.adjust] = v; else if (id === 331) d[S.level] = v; else if (id === 332) d[S.mix] = v; else if (EXTRA[id]) d[S.comp + id - 479] = v; else if (id && M.uses(d, id)) wr(d, M.valAt(id), v); });
    return d;
  }
  const recCommon = (d) => { const r = M.tidyRecord(d, h100, unit.os), c = common(soundOf(r), recName(r), r, 'program'); return c; };
  /** A sound of the other of the two units: the same settings, other scales. */
  function across(d) { const o = Uint8Array.from(d); for (const i of range(M.ADJ)) { const p = S.adj + 12 * i, id = dest(o, p); if (!id) { o.fill(0, p, p + 12); continue; } const t = M.PARAMS[id][3]; if (h100) o[p + 3] = 127; range(4).forEach((k) => wr(o, p + 4 + 2 * k, Math.round(rd(o, p + 4 + 2 * k) * (h100 ? 255 / Math.max(1, t) : t / 255)))); } o[S.level] = Math.round(o[S.level] * (h100 ? 1.27 : 1 / 1.27)); o[S.preset] = 0; if (!h100) { if (!o[0]) M.setName(o, 'MPX 100'); o[S.mix] = 100; o.set([0, 20, 2, 3], S.comp); fit(o); } return o; }
  const KINDS = [[/flang/, 'Flange'], [/detun/, 'Detune'], [/pitch|shift|octav|harmon/, 'Pitch'], [/rot|lesl/, 'Rotary'], [/trem|pan/, 'Tremolo'], [/./, 'Chorus']];
  const REV = [[/plate/, 0], [/inver|gate|reverse/, 2], [/ambi|room/, 3], [/./, 1]];
  /** [algorithm, effects] for what another device's sound uses, and what was used of it. */
  function choose(c) {
    const fx = c?.effects ?? {}, on = (k) => fx[k] && (fx[k].level ?? 1) > 0, rev = on('reverb'), dly = on('delay'), mk = on('modulation') ? 'modulation' : on('chorus') ? 'chorus' : on('flanger') ? 'flanger' : on('phaser') ? 'phaser' : null;
    const type = mk ? KINDS.find(([re]) => re.test(`${String(fx[mk].type ?? '')} ${mk === 'modulation' ? '' : mk}`.toLowerCase()))[1] : null, wanted = String(fx.reverb?.type ?? c?.name ?? '').toLowerCase();
    if (rev && dly) return { alg: 8, fx: 1, used: ['reverb', 'delay'] };
    if (rev && mk) return type === 'Chorus' || type === 'Rotary' || type === 'Tremolo' ? { alg: 6, fx: 0, used: ['reverb', mk] } : type === 'Pitch' ? { alg: 7, fx: 0, used: ['reverb', mk] } : { alg: 8, fx: type === 'Flange' ? 3 : 5, used: ['reverb', mk] };
    if (rev) return { alg: REV.find(([re]) => re.test(wanted))[1], fx: 0, used: ['reverb'] };
    if (mk) { const a = M.PAIRS[4][1].includes(type) ? 4 : 5; return { alg: a, fx: 2 * M.PAIRS[a][1].indexOf(type) + 1, used: dly ? ['delay', mk] : [mk] }; }
    return { alg: 4, fx: 1, used: dly ? ['delay'] : [] };
  }
  function fill(d, c, used, r) {
    const put = (id, v, t) => { if (!id || !Number.isFinite(v)) return; wr(d, M.valAt(id), clamp(Math.round(v), 0, M.infoOf(id, h100).max)); r.approximated.push(t); }, fx = c.effects ?? {};
    if (M.algOf(d) > 3) { const l = effectsOf(d).map(([, k]) => used.find((u) => u === k || (k === 'chorus' && u !== 'reverb' && u !== 'delay') || (k === 'modulation' && u !== 'reverb' && u !== 'delay'))); const [a, b] = l.map((k) => (k ? clamp(fx[k].level ?? 1, 0, 1) : 0)); wr(d, S.val + 4, a + b ? Math.round(100 * (l[0] && l[1] ? b / (a + b) : l[0] ? 0 : 1)) : 50); }
    if (used.includes('reverb')) { const card = M.algOf(d) < 4 ? '' : 'Reverb', dec = find(d, card, /^Decay$/), s = fx.reverb.seconds ?? (Number.isFinite(fx.reverb.time) ? fx.reverb.time * 20 : NaN), p = fx.reverb.preDelayMs ?? (Number.isFinite(fx.reverb.preDelay) ? fx.reverb.preDelay * 250 : NaN); if (dec && Number.isFinite(s)) put(dec, M.read(dec, `${s} s`, h100, M.sizeOf(d)), 'Reverb decay'); put(find(d, card, /^Pre-delay$/), p / 2, 'Reverb pre-delay'); r.mapped.push(`Reverb as ${M.ALG_NAMES[M.algOf(d)]}`); }
    if (used.includes('delay')) { const ms = fx.delay.ms ?? (Number.isFinite(fx.delay.time) ? fx.delay.time * 2000 : NaN); for (const side of ['Left', 'Right']) { const id = find(d, 'Delay', new RegExp(`^Tap time ${side} 1$`)); if (Number.isFinite(ms)) put(id, M.read(id, `${ms} ms`, h100, M.sizeOf(d)), 'Delay time'); } for (const s of ['L to L', 'R to R']) put(find(d, 'Delay', new RegExp(`^Feedback ${s}$`)), 100 + 100 * clamp(fx.delay.feedback, 0, 0.95), 'Delay feedback'); r.mapped.push('Delay'); }
    const mk = used.find((k) => k !== 'reverb' && k !== 'delay'); if (mk) { const card = effectsOf(d).find(([, k]) => k === 'chorus' || k === 'modulation')[0], hz = fx[mk].hz ?? (Number.isFinite(fx[mk].rate) ? fx[mk].rate * 10 : NaN); for (const n of ['Speed 1', 'Speed 2', 'Speed', 'Rate']) put(find(d, card, new RegExp(`^${n}$`)), hz * 100, 'Modulation rate'); if (card === 'Tremolo') put(find(d, card, /^Depth$/), clamp(fx[mk].depth, 0, 1) * 100, 'Modulation depth'); r.mapped.push(`${cap(mk)} as ${card}`); }
    for (const k of Object.keys(fx)) if (!used.includes(k) && !(k === 'chorus' && mk === 'modulation')) r.dropped.push(`Effect ${k}`);
    if (!used.length) r.dropped.push('No reverb, delay or modulation in the source');
  }
  const done = (data, r) => ({ data, report: tidy({ ...r, approximated: [...new Set(r.approximated)] }) });
  const ours = (c, what) => { const x = c?.extra; return x?.family === FAMILY && x.what === what && Array.isArray(x.data) ? { same: x.unit === ID, data: Uint8Array.from(x.data, (v) => v & 255) } : null; };
  function soundFromCommon(c) {
    const r = emptyReport(), s = ours(c, 'sound'), p = ours(c, 'program');
    if (s && s.data.length === SOUND) { r.mapped.push(s.same ? 'Sound (exact)' : 'Sound'); return done(M.tidySound(s.same ? s.data : across(s.data), h100), r); }
    if (p?.same && p.data.length === RECORD) { r.mapped.push('Preset and knobs'); r.approximated.push('Settings that no knob reaches'); return done(M.tidySound(soundOf(p.data), h100), r); }
    const { alg, fx, used } = choose(c), d = M.startSound(alg, String(c?.name ?? 'Init').slice(0, M.NAME), h100); M.startAlgorithm(d, alg, fx, h100); fill(d, c ?? {}, used, r);
    return done(M.tidySound(d, h100), r);
  }
  /** A user program: the preset whose structure fits best, then its knobs. */
  function recFromCommon(c) {
    const r = emptyReport(), p = ours(c, 'program'), s = ours(c, 'sound');
    if (p?.same && p.data.length === RECORD) { r.mapped.push('Program (exact)'); return done(M.tidyRecord(p.data, h100, unit.os), r); }
    if (s?.same && s.data.length === SOUND) { r.mapped.push('Preset and knobs'); r.dropped.push('Settings that no knob reaches: a user program does not keep them'); return done(M.tidyRecord(M.recordOf(s.data, h100, unit.os), h100, unit.os), r); }
    const made = soundFromCommon(c).data, alg = M.algOf(made), kind = M.fxOf(made) >> 1, words = String(c?.name ?? '').toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2), single = choose(c).used.length < 2;
    let best = null;
    presets().forEach(([name, a, f, route], i) => { const n = name.toLowerCase(), k = (a === alg ? 10 : 0) + (a === alg && f >> 1 === kind ? 8 : 0) + (single === (route === 1 && i < (h100 ? 112 : 104)) ? 3 : 0) + words.filter((w) => n.includes(w)).length; if (!best || k > best.k) best = { k, i }; });
    const rec = new Uint8Array(RECORD); made[S.preset] = numberOf(best.i); if (!h100) { made[S.cfg] = presets()[best.i][4]; made[S.map] = presets()[best.i][5]; }
    rec.set(M.recordOf(made, h100, unit.os)); const names = M.knobIds(rec, unit.os).filter(Boolean).map((id) => M.PARAMS[id]?.[0]);
    r.mapped.push(`Preset ${presets()[best.i][0]}`); const f = soundFromCommon(c).report; r.dropped.push(...f.dropped);
    if (h100) r.dropped.push('Times and rates: a user program of the MPX 100 keeps only Adjust, Level and tempo'); else if (names.includes('Decay') && choose(c).used.includes('reverb')) r.approximated.push('Reverb decay');
    return done(M.tidyRecord(rec, h100, unit.os), r);
  }

  // ------------------------------------------------------------------ demo mode: the unit as its OS acts
  function demoSound(n) {
    const p = M.presetNo(n, h100, unit.os) ?? presets()[0], d = M.startSound(p[1], p[0].slice(0, 12), h100); M.startAlgorithm(d, p[1], p[2], h100); if (p[1] > 3) wr(d, S.val, p[3]); d[S.preset] = n;
    const own = M.idsIn(d).filter((id) => ['4d', '39', '4c', '01', '13'].includes(M.infoOf(id, h100).type) && !/not used/.test(M.PARAMS[id][0])); own.forEach((id, i) => { if ((n + i) % 3 === 0) wr(d, M.valAt(id), Math.min(M.infoOf(id, h100).max, rd(d, M.valAt(id)) + ((n * 7 + i * 5) % 20))); });
    if (own[0]) { const o = S.adj; d[o] = M.idsIn(d).indexOf(own[0]) + 1; d[o + 1] = d[o + 2] = 64; d[o + 3] = 127; const t = h100 ? 255 : M.infoOf(own[0], h100).max; [0, t >> 1, t >> 1, t].forEach((v, k) => wr(d, o + 4 + 2 * k, v)); }
    if (!h100) { d[S.cfg] = p[4]; d[S.map] = p[5]; } return M.tidySound(d, h100);
  }
  function simulate(o = {}) {
    const os = o.os ?? (h100 ? 1 : 2), st = { ch: o.channel ?? 0, os, system: M.startSystem(h100), bank: 0, sound: demoSound(0), user: range(M.USER[h100 ? 'h' : os]).map((i) => { if (i > 5 && !h100) return null; const r = M.recordOf(demoSound(numberOf(i * 17)), h100, os); if (!h100) M.setName(r, `My ${presetName(i * 17)}`.slice(0, 12)); return r; }) };
    const per = !h100 && os === 1 ? 30 : 16, reply = (cls, b) => msg(st.ch, cls, b), bankOut = (g) => reply(CLS.bank, M.bankBytes({ os, group: g, list: st.user.slice(g * per, (g + 1) * per) }, h100));
    const sysAt = (path) => rows.findIndex((r) => M.sysThere(r, os) && equal(M.sysPath(r, os), path));
    /** [read, write] of a value. */
    const at = (path) => {
      const d = st.sound, i = sysAt(path); if (i >= 0) return [() => st.system[i], (v) => { st.system[i] = v; }, 1];
      if (path[0] === 4) { const id = PLACE.findIndex((p) => p && equal(p.path, path)); return id > 0 && M.uses(d, id) ? [() => rd(d, M.valAt(id)), (v) => wr(d, M.valAt(id), v), 2] : null; }
      if (equal(path, LOAD)) return [() => d[S.preset], (v) => { const u = h100 && v > 127 && v < 144 ? st.user[v - 128] : null; st.sound = u ? soundOf(u) : demoSound(v); }, 2];
      if (equal(path, TEMPO)) return [() => (h100 ? rd(d, S.bpm) : M.bpmOf(rd(d, S.bpm))), (v) => wr(d, S.bpm, h100 ? v : M.periodOf(v)), 2];
      const two = path[0] === 2 && { adjust: S.adjust, level: S.level, mix: S.mix }, key = two && Object.keys(two).find((k) => FRONT[k] && equal(frontPath(k), path)); if (key) return [() => d[two[key]], (v) => { d[two[key]] = v; }, 1];
      if (h100 && path[0] === 3) { const [, b, c] = path; if (b < 4) { const o1 = S.adj + 12 * b, p = c < 3 ? o1 + c : o1 + 4 + 2 * (c - 3); return [() => d[p], (v) => { d[p] = v; d[o1 + 3] = d[o1] ? 127 : 0; }, c ? 1 : 2]; } if (b < 6) return [() => d[S.tempo + 3 * (b - 4) + c], (v) => { d[S.tempo + 3 * (b - 4) + c] = v; }, c ? 1 : 2]; return null; }
      if (h100) return null;
      if (path[0] === 3 && path[1] < 4) { const o1 = S.adj + 12 * path[1], c = path[2]; return c < 4 ? [() => d[o1 + c], (v) => { d[o1 + c] = v; }, 1] : [() => rd(d, o1 + 2 * c - 4), (v) => wr(d, o1 + 2 * c - 4, v), 2]; }
      if (path[0] === 3 && path[1] === 4) return [() => d[S.tempo + path[2]], (v) => { d[S.tempo + path[2]] = v; }, 1];
      if (path[0] === 0 && path[1] > 23 && path[1] < 28) return [() => d[S.comp + path[1] - 24], (v) => { d[S.comp + path[1] - 24] = v; }, 1];
      if (path[0] === 2 && path[1] < 20) { const id = M.MAPS[d[S.map]]?.[path[1]], k = path[1], r = () => rd(M.recordOf(d, false, 2), R.knob + 2 * k); return [r, (v) => { if (id === 330) d[S.adjust] = v; else if (id === 331) d[S.level] = v; else if (id === 332) d[S.mix] = v; else if (EXTRA[id]) d[S.comp + id - 479] = v; else if (id && M.uses(d, id)) wr(d, M.valAt(id), v); }, 2]; }
      return null;
    };
    return {
      state: st,
      handle(b) {
        if (b[0] < 0xf0) {
          if ((b[0] & 15) !== st.ch) return []; if ((b[0] & 0xf0) === 0xb0 && b[1] === 32) st.bank = b[2];
          if ((b[0] & 0xf0) === 0xc0) { const u = h100 ? (st.bank ? null : st.user[b[1] & 15]) : st.bank >= (os === 2 ? 26 : 24) ? st.user[b[1]] : null; if (u) st.sound = soundOf(u); }
          return [];
        }
        if (b[1] === 0x7e) return b[3] === 6 && b[4] === 1 ? [[0xf0, 0x7e, st.ch, 6, 2, 6, 0, 0, PROD, 0, ...(h100 ? [1, 0x0c, 4, 0] : os === 2 ? [2, 2, 0, 0] : [1, 4, 0, 0]), 0xf7]] : [];
        const m = parse(b); if (!m || (m.dev !== 0x7f && m.dev !== st.ch)) return [];
        if (m.cls === CLS.current) { const s = M.soundFrom(m.bytes, h100); if (s) st.sound = s.data; return []; }
        if (m.cls === CLS.bank) { const x = M.bankFrom(m.bytes, h100); if (x) x.list.forEach((r, i) => { st.user[x.group * 16 + i] = r; }); return []; }
        if (m.cls === CLS.system) { const x = M.systemFrom(m.bytes, h100); if (x) st.system = x.data; return []; }
        if (m.cls === CLS.value) { const v = M.valueOf(m.bytes); if (!v) return []; if (!h100 && os === 2 && equal(v.path, [1, 0])) return [bankOut(v.value & 3)]; const x = at(v.path); if (x && x[2] === v.size) x[1](v.value); return []; }
        if (m.cls !== CLS.request) return [];
        const [want, n] = m.bytes;
        if (want === CLS.current) return [reply(CLS.current, M.soundBytes(st.sound, h100, os))];
        if (want === CLS.bank) return [bankOut(0)];
        if (want === CLS.system) return [reply(CLS.system, M.systemBytes(st.system, h100, os))];
        if (want === CLS.value) { const path = range(n).map((i) => m.bytes[3 + 2 * i] | (m.bytes[4 + 2 * i] << 8)), x = at(path); return x ? [M.setValue(PROD, st.ch, path, x[0](), x[2])] : []; }
        return [];
      },
    };
  }

  // ------------------------------------------------------------------ pacing, monitor, files
  /** The unit works on a value for up to 60 ms, on Size and Duration for 135 ms, and keeps only 256 bytes in that time (measured on its OS). */
  const SLOW = new Set(PLACE.flatMap((p, id) => (p && /^(Size|Duration)$/.test(M.PARAMS[id][1]) ? [p.path.join()] : [])));
  const LEARNED = rows.filter((r) => !FIELD[r[0]]);
  function gapAfter(b) {
    if ((b[0] & 0xf0) === 0xc0) return SETTLE; const m = parse(b); if (!m) return 0;
    if (m.cls === CLS.current || m.cls === CLS.system) return 900; if (m.cls === CLS.bank) return h100 ? 600 : m.bytes.length > 1000 ? 8600 : 5300;
    const v = m.cls === CLS.value ? M.valueOf(m.bytes) : null; if (!v) return 0;
    if (equal(v.path, LOAD)) return 900; if (SLOW.has(v.path.join()) || (v.path[0] === 2 && unit.slow.has(v.path[1]))) return 140;
    if (LEARNED.some((r) => sysHas(r, v.path))) return h100 ? 100 : 340; // (a learned controller goes to its memory first)
    if (v.path[0] === 3) return h100 ? 45 : v.value || v.size === 2 || v.path[2] % 3 || (v.path[1] < 4 && v.path[2]) ? 130 : 700; if (equal(v.path, TEMPO)) return h100 ? 55 : 130; if (equal(v.path, frontPath('adjust'))) return 140;
    if (v.path[0] === 4 || v.path[0] === 2) return 60; return 12;
  }
  const pathName = (path) => {
    const i = rows.findIndex((r) => sysHas(r, path)); if (i >= 0) return `${sysParams[i].group}, ${sysParams[i].label}`;
    if (path[0] === 4) { const id = PLACE.findIndex((p) => p?.path.join() === path.join()); return id > 0 ? `${cardOf(id)}, ${M.PARAMS[id][0]}` : null; }
    if (equal(path, LOAD)) return 'program'; if (equal(path, TEMPO)) return 'tempo'; const k = ['adjust', 'level', 'mix'].find((n) => FRONT[n] && equal(frontPath(n), path)); if (k) return k;
    return path[0] === 2 && !h100 && path[1] < 20 ? `knob ${path[1] + 1}` : path[0] === 3 && path[1] < 4 ? `Adjust destination ${path[1] + 1}` : path[0] === 1 && !path[1] ? 'user bank' : null;
  };
  const sysHas = (r, path) => { const p = M.sysPath(r, unit.os); return !!p && equal(p, path); };
  function describe(raw) {
    if (isIdentity(raw)) return `${MODEL} identity, OS ${raw[10]}.${String(raw[11]).padStart(2, '0')}`; const m = parse(raw); if (!m) return null;
    switch (m.cls) {
      case CLS.value: { const v = M.valueOf(m.bytes); return v ? `${MODEL} ${pathName(v.path) ?? `value ${v.path.join('.')}`}: ${v.value}` : `${MODEL} value, damaged`; }
      case CLS.request: return `${MODEL} request: ${{ [CLS.current]: 'current program', [CLS.bank]: 'user programs', [CLS.system]: 'settings' }[m.bytes[0]] ?? (m.bytes[0] === CLS.value ? pathName(range(m.bytes[1]).map((i) => m.bytes[3 + 2 * i] | (m.bytes[4 + 2 * i] << 8))) ?? 'value' : `class ${m.bytes[0]}`)}`;
      case CLS.current: { const s = M.soundFrom(m.bytes, h100); return s ? `${MODEL} current program${h100 ? `, from ${presetName(s.data[S.preset])}` : ` "${M.getName(s.data)}"`}` : `${MODEL} current program, damaged`; }
      case CLS.bank: { const b = M.bankFrom(m.bytes, h100); return b ? `${MODEL} user programs ${b.group * 16 + 1}-${b.group * 16 + b.list.length}` : `${MODEL} user programs, damaged`; }
      case CLS.system: return `${MODEL} settings`; case CLS.draft: return `${MODEL} program ${m.bytes[0] + 1}, not yet in the bank`; default: return `${MODEL} message, class ${m.cls}`;
    }
  }
  function libraryItems(msgs) {
    const items = [];
    for (const raw of msgs) {
      const m = parse(raw); if (!m) continue; const x = m.cls === CLS.current ? M.soundFrom(m.bytes, h100) : m.cls === CLS.system ? M.systemFrom(m.bytes, h100) : m.cls === CLS.bank ? M.bankFrom(m.bytes, h100) : null; if (!x) continue;
      if (m.cls === CLS.current) items.push({ key: String(items.length), label: 'Current program', name: h100 ? presetName(x.data[S.preset]) : M.getName(x.data), object: 'sound', data: x.data, msgs: [raw] });
      else if (m.cls === CLS.system) items.push({ key: 'system', label: 'Settings', name: '', object: 'system', data: x.data, msgs: [raw] });
      else x.list.forEach((r, i) => { if (r) { const n = x.group * 16 + i; items.push({ key: `u${n}`, label: `User program ${n + 1}`, name: recName(r), object: 'program', data: r, msgs: [draft(n, r, { channel: m.dev & 15 })] }); } });
    }
    return items;
  }
  const isOwn = (raw) => !!parse(raw);
  const neverSend = (raw) => M.harmful(PROD, raw, h100, unit.os);
  /** Settings from a file leave the MIDI channel and Out/Thru as they are; dumps go in the layout of this unit's OS. */
  function rewriteOnSend(raw, ctx) {
    const m = parse(raw); if (m?.cls === CLS.system) { const s = M.systemFrom(m.bytes, h100); return s ? [systemMessage(s.data, ctx, true)] : null; }
    if (m?.cls === CLS.current) { const s = M.soundFrom(m.bytes, h100); return s ? [whole(s.data, ctx)] : null; }
    if (m && m.dev !== chOf(ctx) && raw.length > 5) { const o = Uint8Array.from(raw); o[3] = chOf(ctx); return [o]; }
    return null;
  }
  const skipOnSend = (raw) => { const m = parse(raw); if (m?.cls === CLS.draft) return null; const why = neverSend(raw); return why ? `message(s) that can harm the ${MODEL}` : m?.cls === CLS.request ? 'request(s)' : null; };
  function sendQuestion(msgs) {
    const n = storesOf(msgs).length; if (!n) return null;
    return { title: 'Replace user programs', text: `Replace ${n} user program${n > 1 ? 's' : ''} on the ${MODEL}? The others stay. The editor keeps a backup first.`, ok: 'Replace' };
  }
  const dumpSpec = (g) => ({
    text: 'The user programs, the settings and the current program.', name: 'User programs and settings', what: 'the user programs and the settings', notes: 'The user programs, the settings and the program that played.',
    plan: async () => {
      const api = { g, ctx: g.ctx }; await needOs(api); const n = perGroup();
      return [...range(groupsOf()).map((k) => ({ label: `User programs ${k * n + 1}-${(k + 1) * n}`, read: async () => { const b = await readBank(api, k); b.list.forEach((r, i) => g.setSlotName?.('program', 0, k * n + i, r ? recName(r) : '(empty)')); return bankMessage(b, g.ctx); } })),
        { label: 'Settings', read: async () => ask(api, M.askDump(PROD, chOf(g.ctx), CLS.system), (raw) => (parse(raw)?.cls === CLS.system ? [...raw] : null)) }, { label: 'Current program', read: async () => ask(api, M.askDump(PROD, chOf(g.ctx), CLS.current), (raw) => (current(raw) ? [...raw] : null)) }];
    },
  });

  // ------------------------------------------------------------------ definition
  const CHARS = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join('');
  const isCurrent = (raw) => parse(raw)?.cls === CLS.current;
  const program = {
    key: 'program', page: 'Program', icon: '◆', label: 'Program', size: RECORD, cols: 4,
    init: startRecord, request: (ctx) => M.askDump(PROD, chOf(ctx), CLS.current), match: isCurrent, decode: (raw) => { const s = current(raw); if (!s) throw new Error('The answer is damaged.'); return M.recordOf(s.data, h100, unit.os); }, receive: recReceive,
    params: recParams, sections: [{ key: 'main', label: 'Program' }],
    note: h100 ? 'A user program keeps only these: the preset, the two knobs and the tempo. Each change is heard at once.' : 'A user program keeps only these: the preset, the knobs of the Edit pages and the tempo. Each change is heard at once.',
    ...(h100 ? {} : { nameField: { length: M.NAME, get: M.getName, set: (d, t) => M.setName(d, t), chars: CHARS, group: 'Program', help: 'It goes to the unit with Store' } }),
    name: recName, category: () => 'none', patchKinds: ['effect'],
    sendAll: { label: 'Send', title: 'Load the preset and set the knobs and the tempo. Nothing is stored', memory: false, build: (d, ctx) => loadRecord(d, ctx) },
    generator: fxGenerator({ params: recParams, alg: 'src', label: 'Preset', exclude: ['src'], send: 'all' }), actions: [putBack, findChannel],
    slots: {
      ...lists, writable: (b) => !b, name: recName, note: (b) => (b ? 'Edit loads the preset on the unit and reads it. Store your changes first.' : 'Edit reads the program and loads it on the unit. Store writes the one edited here.'),
      fetch: async (api, b, i) => { if (b) return M.recordOf(await loadAndRead(api, [loadPreset(numberOf(i), api.ctx)]), h100, unit.os); const r = await userRecord(api, i); api.send(loadRecord(r, api.ctx)); return r; },
      scanBank: async (api, b, onName) => { if (b) presets().forEach(([n], i) => onName(i, n)); else await scan(api, onName); },
      store: (_b, i, ctx, d) => { const r = M.tidyRecord(d, h100, unit.os), made = unit.ready; return made?.stores.length === 1 && made.stores[0][0] === i && equal(made.stores[0][1], r) ? made.msgs : [draft(i, r, ctx)]; },
      storeQuestion: (_b, i, _ctx, d) => `Store "${recName(d)}" as user program ${i + 1}? It replaces that program. The unit writes for ${h100 ? 'a moment' : '5 to 9 seconds'}: do not switch it off.`,
      stored: async (api, _b, i, d) => equal(await userRecord(api, i).catch(() => null), M.tidyRecord(d, h100, unit.os)),
    },
    toSyx: (d, ctx) => draft(0, M.tidyRecord(d, h100, unit.os), ctx), fromSyx: (msgs) => { for (const raw of msgs) { const s = storesOf([raw])[0]; if (s) return s[1]; const c = isCurrent(raw) && M.soundFrom(parse(raw).bytes, h100); if (c) return M.recordOf(c.data, h100, unit.os); } return null; },
    toCommon: recCommon, fromCommon: recFromCommon,
  };
  const sound = {
    key: 'sound', page: 'All settings', icon: '▦', label: 'All settings', size: SOUND, cols: 5,
    init: () => M.startSound(0, 'Init', h100), request: (ctx) => M.askDump(PROD, chOf(ctx), CLS.current), match: isCurrent, decode: (raw) => { const s = current(raw); if (!s) throw new Error('The answer is damaged.'); return s.data; }, receive: soundReceive,
    params, sections: [{ key: 'sound', label: 'Effect' }, { key: 'patches', label: 'Patches' }],
    groupInfo: { Effect: { draw: drawRouting, note: 'Many settings here are not on the panel of the unit.' }, 'Adjust 1': { note: 'The settings that the Adjust knob moves, and how far.' }, 'Tempo 1': { note: 'The settings that follow Tap and MIDI Clock.' } },
    note: 'The sound that plays, with all its settings. The unit cannot store it whole: keep it in the Head Library.',
    ...(h100 ? {} : { nameField: { length: M.NAME, get: M.getName, set: (d, t) => M.setName(d, t), chars: CHARS, group: 'Front panel', help: 'The unit shows it', send: (d, ctx) => whole(d, ctx) } }),
    name: (d) => (h100 ? presetName(d[S.preset]) : M.getName(d)), category: () => 'none', patchKinds: ['effect'],
    sendAll: { label: 'Send', title: 'Send the whole sound to the unit. Nothing is stored', memory: false, build: (d, ctx) => [whole(d, ctx)] },
    generator: fxGenerator({ params, alg: ['alg', 'kind', 'order', 'route'], label: 'Effect', fix: (d) => M.tidySound(d, h100), send: 'all' }), actions: [findChannel],
    galleries: [{ key: 'algorithms', page: 'Algorithms', icon: '▦', param: 'alg', note: 'The effects in each algorithm.', label: (v) => M.ALG_NAMES[v], draw: ({ value }) => blockChain(value < 4 ? ['IN', M.ALG_NAMES[value], 'OUT'] : ['IN', M.PAIRS[value][0], { label: M.PAIRS[value][1][0], sub: M.PAIRS[value][1].slice(1).map((t) => `or ${t}`).join(' ') }, 'OUT']) }],
    slots: { ...lists, writable: () => false, note: () => 'Edit loads the program on the unit and reads all its settings.', fetch: async (api, b, i) => { if (b) return loadAndRead(api, [loadPreset(numberOf(i), api.ctx)]); return loadAndRead(api, loadRecord(await userRecord(api, i), api.ctx)); }, scanBank: async (api, b, onName) => { if (b) presets().forEach(([n], i) => onName(i, n)); else await scan(api, onName); } },
    toSyx: (d, ctx) => whole(d, ctx), fromSyx: (msgs) => { for (const raw of msgs) { const s = isCurrent(raw) && M.soundFrom(parse(raw).bytes, h100); if (s) return s.data; } return null; },
    toCommon: soundCommon, fromCommon: soundFromCommon,
  };
  const system = {
    key: 'system', mainlib: false, page: 'System', icon: '⚙', label: 'Settings', size: rows.length, cols: 4, autoLoad: true,
    init: () => M.startSystem(h100), request: (ctx) => M.askDump(PROD, chOf(ctx), CLS.system), match: (raw) => parse(raw)?.cls === CLS.system, decode: (raw) => { const s = M.systemFrom(parse(raw).bytes, h100); if (!s) throw new Error('The answer is damaged.'); if (!h100) unit.os = s.os; return s.data; },
    receive: (raw, d) => { const m = parse(raw); if (m?.cls === CLS.system) return M.systemFrom(m.bytes, h100)?.data ?? null; const v = valueIn(raw), i = v ? rows.findIndex((r) => sysHas(r, v.path)) : -1; if (i < 0) return null; const o = Uint8Array.from(d); o[i] = v.value; return o; },
    params: sysParams, sections: [{ key: 'main', label: 'Settings' }, { key: 'learn', label: 'Controllers' }],
    note: 'Each change goes to the unit at once. Lexicon says: change one setting on the panel too, or the unit forgets it at power off.',
    sendAll: { label: 'Send', title: 'Write all settings', memory: true, question: () => `Replace the settings of the ${MODEL}, its MIDI channel and learned controllers too?`, build: (d, ctx) => [systemMessage(d, ctx)] },
    toSyx: (d, ctx) => systemMessage(d, ctx), fromSyx: (msgs) => { for (const raw of msgs) { const m = parse(raw), s = m?.cls === CLS.system && M.systemFrom(m.bytes, h100); if (s) return s.data; } return null; },
  };
  const def = {
    coverage, unitSetup, midiNotes, sysex: { manufacturer: [0x06], model: PROD }, keyboard: false, minGap: 4, gapAfter,
    get requests() { // (OS 2.02 has its user programs in four banks)
      return [{ label: 'Current program', bytes: (ctx) => M.askDump(PROD, chOf(ctx), CLS.current), timeout: 4000 }, ...range(groupsOf()).map((g) => ({ label: `User programs ${g * perGroup() + 1}-${(g + 1) * perGroup()}`, bytes: (ctx) => bankRequest(ctx, g), timeout: 7000 })), { label: 'Settings', bytes: (ctx) => M.askDump(PROD, chOf(ctx), CLS.system), timeout: 4000 }];
    },
    completeDump: (g) => partsDump(g, dumpSpec(g)), missingParts: (g, entry) => partsDump(g, dumpSpec(g), entry),
    identity: isIdentity, isOwn, isRequest: (raw) => parse(raw)?.cls === CLS.request, recognise: (raw) => [CLS.current, CLS.bank, CLS.system].includes(parse(raw)?.cls),
    describe, libraryItems, simulate, neverSend, skipOnSend, rewriteOnSend, sendQuestion, beforeWrite, afterSend, objects: [program, sound, system],
  };
  return { def, _test: { unit, params, recParams, sysParams, rows, simulate, loadRecord, whole, draft, storesOf, beforeWrite, afterSend, systemMessage, demoSound, soundOf, across, program, sound, system, describe, libraryItems, gapAfter, startRecord, osNow, dumpSpec, routing } };
}
