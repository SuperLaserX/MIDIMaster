// The Alesis Micron and the Akai Miniak: one definition for both, as their OS is the same but for some words (checked by
// running both, docs/devices/alesis-micron.md, akai-miniak.md). alesis-ion-params.js holds a program's settings,
// alesis-micron-objects.js the other objects.
//
// SysEx F0 00 00 0E 26 ... F7, no device ID:
//   4t h 00 l                      asks for object h * 128 + l of type t: 1 program, 2 setup, 3 pattern, 4 rhythm; no answer when
//                                  there is none. An object changed on the unit comes with its changes
//   0t 00 00 00 [content]          a setup, pattern or rhythm; a program is F0 00 00 0E 22 01 04 00 00 [content] F7
// There is no edit buffer: what is sent is stored at once and chosen. An object of the same name is replaced, any other name
// becomes a new object after the last one. Nothing can be deleted or renamed over MIDI. A program's settings change live by
// NRPN on the unit's channel; the unit sends the same for its knobs.
import { charRange } from '../generic/namefield.js';
import { programModel } from './alesis-ion-program.js';
import { ION, MICRON, isUnit, request, dump, content, nameAt, putName, word, put, nrpn, nrpnReader, followPanel, NAME_LENGTH } from './alesis-ion-common.js';
import { PROGRAM_SIZE, CATEGORY_AT, NAME2_AT, FX1, FX2_LIST, FXK, BEATS, NOTES } from './alesis-ion-params.js';
import { PROGRAM, SETUP, PATTERN, RHYTHM, MAX_PARTS, MAX_DRUMS, SETUP_SIZE, refOf, numberOf, setupAt, patternAt, rhythmAt, toImage, fromImage, field } from './alesis-micron-objects.js';
import { MICRON_LIST, MINIAK_LIST, MICRON_FX1 } from './alesis-ion-data.js';
import { ionTranslator, categoryNumber } from './alesis-ion-translate.js';
import { micronGroove } from './alesis-micron-groove.js';

const MAX_BEATS = 5; // rhythms in a setup: more can crash the unit (setups page), and no factory setup has more
const BANK = 128, NEW = 99, NAME_CHARS = charRange(32, 126), NAME_HELP = '14 characters: letters, digits, spaces and signs';
const pp3 = (v) => String(v).padStart(3, '0'), wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
const getName = (d) => nameAt(d, 0), letter = (i) => String.fromCharCode(65 + i);
const KEYS = { [PROGRAM]: 'program', [SETUP]: 'setup', [PATTERN]: 'pattern', [RHYTHM]: 'rhythm' };
const keyName = (v) => `${NOTES[v % 12]}${Math.floor(v / 12)}`, sign = (v) => `${v > 0 ? '+' : ''}${v}`;
const steps = (v) => (!v ? 'not transposed' : Math.abs(v) < 12 ? `${sign(v)} semitone${Math.abs(v) > 1 ? 's' : ''}` : `${v < 0 ? '-' : '+'}${Math.floor(Math.abs(v) / 12)} oct, ${Math.abs(v) % 12} semi`);
const wet = (v) => `${50 - v}% dry, ${50 + v}% wet`, pan = (v) => (v ? `${Math.abs(v)}% ${v < 0 ? 'L' : 'R'}` : 'center');
const inOrder = (l) => l.map((t, i) => [i, t]);

/**
 * The definition of a unit. cfg: { unit: 'micron' | 'miniak', id, title, setup: [one, many], pattern: [one, many] (the unit's
 * words), last: { type: number } (the last factory object of each type), coverage, unitSetup, notes }.
 */
export function micronDef(cfg) {
  const { unit, title } = cfg, L = unit === 'miniak' ? { ...MICRON_LIST, ...MINIAK_LIST } : MICRON_LIST;
  const WORDS = { [PROGRAM]: ['Program', 'Programs'], [SETUP]: cfg.setup, [PATTERN]: cfg.pattern, [RHYTHM]: ['Rhythm', 'Rhythms'] };
  const BANKS = { [PROGRAM]: 8, [SETUP]: 4, [PATTERN]: 4, [RHYTHM]: 4 };
  const lower = (t) => WORDS[t][0].toLowerCase();

  // ---------------------------------------------------------------- messages
  const msg = {
    ask: (t, n) => request(MICRON, 0x40 | t, [n >> 7, 0, n & 127]),
    /** An image as the unit's own dump. */
    dump: (t, d) => (t === PROGRAM ? dump(ION, 0x01, [4, 0, 0], d) : dump(MICRON, t, [0, 0, 0], fromImage(t, d))),
    choose: (channel, n) => [[0xb0 | channel, 0, 0], [0xb0 | channel, 32, n >> 7], [0xc0 | channel, n & 127]],
  };
  /** What a message holds: { type, data (an image) }, or null. */
  function sound(raw) {
    if (!isUnit(raw) || raw.length < 80) return null;
    const type = raw[4] === ION ? (raw[5] === 0x01 && raw[6] === 4 ? PROGRAM : 0) : raw[5];
    if (!(type >= PROGRAM && type <= RHYTHM)) return null;
    const d = content(raw), data = d && toImage(type, d);
    return data ? { type, data } : null;
  }
  const isRequest = (raw) => isUnit(raw, MICRON) && raw.length === 10 && raw[5] > 0x40 && raw[5] <= 0x44;
  const typeOf = (raw) => (isUnit(raw) && raw.length > 80 ? (raw[4] === ION ? PROGRAM : raw[5]) : 0);
  const DELAY = { [PROGRAM]: 700, [SETUP]: 900, [PATTERN]: 2600, [RHYTHM]: 2600 }; // the longest object, on its way at MIDI speed
  /** Object n as an image; null when the unit has none. */
  async function read(api, t, n) {
    const bytes = Uint8Array.from(msg.ask(t, n)), client = api.g?.client;
    let raw;
    try { raw = await client.request(bytes, { match: (_m, r) => typeOf(r) === t, timeout: DELAY[t] }); } catch (e) { if (e?.cancelled || !/time|answer|reply|respon/i.test(e?.message ?? '')) throw e; return null; }
    const s = sound(raw.raw ?? raw);
    if (!s) throw new Error('The dump arrived damaged: read again');
    learn(t, n, s.data);
    return s.data;
  }
  const must = async (api, t, n) => { const d = await read(api, t, n); if (!d) throw new Error(`The unit has no ${lower(t)} ${pp3(n)}`); return d; };

  // ---------------------------------------------------------------- numbers and names
  // Slot i of bank b is number 128 b + i + 1. Bank NEW holds one slot: "stored as a new object".
  const numberAt = (b, i) => b * BANK + i + 1, slotOf = (n) => [Math.floor((n - 1) / BANK), (n - 1) % BANK];
  const known = { [PROGRAM]: new Map(), [SETUP]: new Map(), [PATTERN]: new Map(), [RHYTHM]: new Map() }; // number -> { name, category }
  const learn = (t, n, d) => known[t].set(n, { name: getName(d), category: t === PROGRAM ? d[CATEGORY_AT] : 0 });
  function nameOf(ctx, t, n) { const [b, i] = slotOf(n); return known[t].get(n)?.name ?? ctx?.names?.[KEYS[t]]?.get?.(`${b}:${i}`) ?? ''; }
  /** Every known object of a type as a list, with the one the data names. */
  function choices(ctx, t, n, name) {
    const all = new Map([...known[t]].map(([k, x]) => [k, x.name]));
    for (const [slot, text] of ctx?.names?.[KEYS[t]] ?? []) { const [b, i] = slot.split(':').map(Number); if (text && b !== NEW && !all.has(numberAt(b, i))) all.set(numberAt(b, i), text); }
    if (n) all.set(n, name || all.get(n) || '');
    return [[0, 'none'], ...[...all].filter(([k, x]) => x || k === n).sort((a, b) => a[0] - b[0]).map(([k, x]) => [k, `${pp3(k)} ${x}`.trimEnd()])];
  }
  /** Points a reference (its number at `at`, its name at `nameAtByte`) to object n. */
  function refer(d, at, name, t, n) { put(d, at, n ? ((t === PROGRAM ? (known[t].get(n)?.category ?? 0) << 24 : 0) | refOf(t, n)) >>> 0 : 0); putName(d, name, n ? known[t].get(n)?.name ?? '' : '', 16); }
  const reference = (t, at, name) => ({
    get: (d) => numberOf(word(d, at)), set: (d, v) => refer(d, at, name, t, v),
    options: [[0, 'none']], dynamic: (d, ctx) => { for (const [n] of choices(ctx, t)) if (n && !known[t].has(n)) known[t].set(n, { name: nameOf(ctx, t, n), category: 0 }); return { options: choices(ctx, t, numberOf(word(d, at)), nameAt(d, name, 16)) }; },
  });

  // ---------------------------------------------------------------- programs: live by NRPN
  const live = { number: 0 }; // the program chosen on the unit by the editor
  const change = (list, ctx) => (live.number && list ? list.flatMap(([n, v]) => nrpn(ctx?.channel ?? 0, n, v)) : null);
  const M = programModel(unit, change);
  async function openProgram(api, n) {
    api.send(msg.choose(api.ctx.channel, n)); await wait(250);
    const d = await must(api, PROGRAM, n);
    live.number = n; return M.onUnit(d);
  }
  const reader = nrpnReader();
  const follow = followPanel((g, raw) => { const d = g.objectData?.program, r = d && live.number ? reader(raw) : null; return r && r.channel === (g.ctx.channel ?? 0) && M.take(d, r.number, r.value) ? 'program' : null; });

  // ---------------------------------------------------------------- setups
  const count = { parts: field(16, 16), beats: field(0, 16) }; // of the word at 20
  const partsOf = (d) => count.parts.get(d, 20), beatsOf = (d) => count.beats.get(d, 20);
  const PART = [
    ['use', 'Used as', 'Part', field(133, 7), { options: inOrder(L.use), help: 'An instrument, or a drum: the rhythms play their drums A-J with these parts' }],
    ['level', 'Level', 'Output', field(80, 8), { min: 0, max: 100, format: (v) => `${v}%` }], ['pan', 'Pan', 'Output', field(88, 8, true), { min: -100, max: 100, format: pan }], ['fx', 'Effect mix', 'Output', field(140, 8, true), { min: -50, max: 50, format: wet }],
    ['low', 'Lowest key', 'Keyboard', field(96, 8), { min: 0, max: 127, format: keyName }], ['high', 'Highest key', 'Keyboard', field(104, 8), { min: 0, max: 127, format: keyName }], ['transpose', 'Transpose', 'Keyboard', field(112, 8, true), { min: -48, max: 48, format: steps }],
    ['latch', 'Latch', 'Keyboard', field(120, 2), { options: inOrder(L.latch) }], ['ctl', 'Wheels', 'Controllers', field(122, 3), { options: inOrder(L.controllers) }], ['knobs', 'Knobs', 'Controllers', field(125, 3), { options: inOrder(L.knobSet) }], ['pedals', 'Pedals', 'Controllers', field(130, 3), { options: inOrder(L.pedals) }],
  ];
  const BEAT = [
    ['level', 'Level', 'Output', field(48, 8), { min: 0, max: 100, format: (v) => `${v}%` }], ['fx', 'Effect mix', 'Output', field(74, 8, true), { min: -50, max: 50, format: wet }],
    ['low', 'Lowest key', 'Keyboard', field(56, 8), { min: 0, max: 127, format: keyName }], ['high', 'Highest key', 'Keyboard', field(64, 8), { min: 0, max: 127, format: keyName }], ['latch', 'Latch', 'Keyboard', field(72, 2), { options: inOrder(L.latch) }],
  ];
  const DRUM = [['level', 'Level', 'Output', field(48, 8), { min: 0, max: 100, format: (v) => `${v}%` }], ['pan', 'Pan', 'Output', field(56, 8, true), { min: -100, max: 100, format: pan }]];
  const start = (rows, d, at, values) => { for (const [k, , , f] of rows) f.set(d, values[k] ?? 0, at); };
  const NEW_PART = { level: 100, fx: -50, high: 127, ctl: 7, pedals: 3 };
  const MARK = { part: 0x94, beat: 0x52, fx1: 0x60, fx2: 0x68 }; // the unit starts a record anew when its size in bits is not in it
  const newPart = (d, i) => { const at = setupAt.part(i); d.fill(0, at, at + 52); put(d, at + 8, MARK.part); start(PART, d, at, NEW_PART); refer(d, at, at + 20, PROGRAM, 1); };
  const newBeat = (d, i) => { const at = setupAt.beat(i); d.fill(0, at, at + 28); put(d, at + 4, MARK.beat); start(BEAT, d, at, NEW_PART); refer(d, at, at + 12, RHYTHM, 1); };
  const amount = (get, set, fresh) => ({ get, set: (d, v) => { for (let i = get(d); i < v; i++) fresh(d, i); set(d, v); } });
  /** The settings of one part, rhythm or drum: hidden while the object has fewer. */
  const block = (section, at, rows, there) => rows.map(([key, label, group, f, spec]) => { const { dynamic, ...x } = spec; return { key: `${section}.${key}`, label, group, section, offset: at + (f.at ?? 0), ...x, get: (d) => f.get(d, at), set: (d, v) => f.set(d, v, at), dynamic: (d, ctx) => (there(d) ? { hidden: false, ...dynamic?.(d, ctx) } : { hidden: true }) }; });
  const ref = (key, label, group, t, at, name) => { const r = reference(t, at, name); return [key, label, group, { at: 0, get: r.get, set: (d, v) => r.set(d, v) }, { options: r.options, dynamic: r.dynamic }]; };
  // the effects of a setup: the numbers are places in the unit's lists
  const place = (k) => { const x = k?.mic ?? k; return x?.options ? { options: x.options.map(([, t], i) => [i, t]) } : { min: x.min, max: x.max, format: x.format }; };
  const F1 = setupAt.fx, F2 = F1 + 12, KIND1 = L.fx1.map(([n]) => FX1[n]), KIND2 = FX2_LIST;
  const one = { type: field(16, 8), args: Array.from({ length: 7 }, (_, i) => field(24 + 8 * i, 8, true)), beat: field(80, 8), balance: field(88, 8, true) }, two = { type: field(16, 8), args: [32, 48, 64, 80].map((b) => field(b, 16, true)), beat: field(96, 8) };
  const synced = (d) => { const i = KIND1[one.type.get(d, F1)]?.findIndex(([, k]) => k === 'sync') ?? -1; return i >= 0 && one.args[i].get(d, F1) === 1; };
  /**
   * Parameter i of effect 1 in a setup. The OS takes the type as a place in its list, but limits what it receives by the
   * parameters of the type of that number (its routine 30018318): the values between both limits arrive.
   */
  const given = (t, i) => {
    const [label, k] = KIND1[t]?.[i] ?? [];
    if (!k) return null;
    const x = place(FXK[k]), [, lo, hi] = MICRON_FX1[t]?.[i + 2] ?? [null, -Infinity, Infinity];
    return { label, kind: k, ...(x.options ? { options: x.options.filter(([v]) => v >= lo && v <= hi) } : { ...x, min: Math.max(x.min, lo), max: Math.min(x.max, hi) }) };
  };
  const keep = (f, d, at, x) => { const v = f.get(d, at); f.set(d, !x ? 0 : x.options ? Math.max(0, Math.min(x.options.length - 1, v)) : Math.max(x.min, Math.min(x.max, v)), at); };
  const fxParam = (key, label, group, f, at, spec, view) => ({ key: `fx.${key}`, label, group, section: 'setup', offset: at + f.at, ...spec, get: (d) => f.get(d, at), set: (d, v) => f.set(d, v, at), ...(view ? { dynamic: view } : {}) });
  const shown = (label, x) => ({ hidden: false, label, options: undefined, min: undefined, max: undefined, format: undefined, ...x });
  const FX_PARAMS = [
    { ...fxParam('type', 'Type', 'Effect 1', one.type, F1, { options: L.fx1.map(([, t], i) => [i, t]), relayout: true }), set: (d, v) => { if (v === one.type.get(d, F1)) return; one.type.set(d, v, F1); one.args.forEach((f, i) => keep(f, d, F1, given(v, i))); } },
    ...one.args.map((f, i) => fxParam(`a${i + 1}`, `Parameter ${i + 1}`, 'Effect 1', f, F1, { min: -100, max: 127, relayout: true }, (d) => { const x = given(one.type.get(d, F1), i); return !x || (x.kind === 'rate' && synced(d)) ? { hidden: true } : shown(x.label, { options: x.options, min: x.min, max: x.max, format: x.format, ...(i === 5 && x.kind === 'stages' ? { help: 'Over MIDI a setup takes 4 or 8 stages; more only on the unit' } : {}) }); })),
    fxParam('beat', 'LFO rate', 'Effect 1', one.beat, F1, { options: BEATS }, (d) => ({ hidden: !synced(d) })),
    fxParam('balance', 'Balance', 'Both effects', one.balance, F1, { min: -50, max: 50, format: (v) => `${50 - v}% fx1, ${50 + v}% fx2` }),
    { ...fxParam('type2', 'Type', 'Effect 2', two.type, F2, { options: inOrder(L.fx2), relayout: true }), set: (d, v) => { if (v === two.type.get(d, F2)) return; two.type.set(d, v, F2); two.args.forEach((f, i) => keep(f, d, F2, KIND2[v]?.[i] && place(KIND2[v][i][1]))); if (two.beat.get(d, F2) < 12) two.beat.set(d, 12, F2); } },
    ...two.args.map((f, i) => fxParam(`b${i + 1}`, `Parameter ${i + 1}`, 'Effect 2', f, F2, { min: 0, max: 1000, relayout: true }, (d) => { const t = two.type.get(d, F2), [label, k] = KIND2[t]?.[i] ?? []; return !k || (!i && t < 3 && two.args[3].get(d, F2) === 1) ? { hidden: true } : shown(label, place(k)); })),
    fxParam('beat2', 'Delay time', 'Effect 2', two.beat, F2, { options: L.fx2Time.map((t, i) => [12 + i, t]) }, (d) => { const t = two.type.get(d, F2); return { hidden: !(t === 1 || t === 2) || two.args[3].get(d, F2) !== 1 }; }),
  ];
  const partCount = amount(partsOf, (d, v) => count.parts.set(d, v, 20), newPart), beatCount = amount(beatsOf, (d, v) => count.beats.set(d, v, 20), newBeat);
  const amounts = (n, one_) => Array.from({ length: n + 1 }, (_, i) => [i, i ? `${i} (${one_}${i > 1 ? `-${letter(i - 1)}` : ''})` : 'none']);
  const SETUP_PARAMS = [
    { key: 's.parts', label: 'Parts', group: 'Contents', section: 'setup', offset: 20, ...partCount, options: amounts(MAX_PARTS, 'A'), relayout: true, help: 'More adds parts at the end, fewer takes the last ones away' },
    { key: 's.beats', label: 'Rhythms', group: 'Contents', section: 'setup', offset: 22, ...beatCount, options: amounts(MAX_BEATS, 'A'), dynamic: (d) => ({ options: amounts(Math.max(MAX_BEATS, beatsOf(d)), 'A') }), relayout: true, help: 'The unit stops with an error when parts and drums need more than about 80 programs together: five rhythms always fit' },
    ...FX_PARAMS,
    ...Array.from({ length: MAX_PARTS }, (_, i) => { const at = setupAt.part(i); return block(`p${i}`, at, [ref('program', 'Program', 'Part', PROGRAM, at, at + 20), ref('pattern', WORDS[PATTERN][0], 'Part', PATTERN, at + 4, at + 36), ...PART], (d) => partsOf(d) > i); }).flat(),
    ...Array.from({ length: MAX_PARTS }, (_, i) => { const at = setupAt.beat(i); return block(`b${i}`, at, [ref('rhythm', 'Rhythm', 'Part', RHYTHM, at, at + 12), ...BEAT], (d) => beatsOf(d) > i); }).flat(),
  ];
  function initSetup() {
    const d = new Uint8Array(SETUP_SIZE); putName(d, 0, 'Init', 16); d[19] = 0x18; put(d, F1, MARK.fx1); put(d, F2, MARK.fx2);
    partCount.set(d, 1); one.type.set(d, 0, F1); two.beat.set(d, 12, F2); one.beat.set(d, 12, F1); put(d, SETUP_SIZE - 4, refOf(SETUP, 1));
    return d;
  }

  // ---------------------------------------------------------------- patterns and rhythms: their settings (the notes: the Pattern page)
  const P = { length: field(48, 3), grid: field(51, 4), type: field(55, 2), span: field(57, 4), order: field(61, 3) }, R = { length: field(16, 3), grid: field(19, 4) };
  const alone = (key, label, group, f, at, spec) => ({ key, label, group, section: 'main', offset: at + f.at, ...spec, get: (d) => f.get(d, at), set: (d, v) => f.set(d, v, at) });
  const program = reference(PROGRAM, 16, patternAt.programName), arpeggio = (d) => P.type.get(d, 16) === 0;
  const PATTERN_PARAMS = [
    { key: 'program', label: 'Program', group: 'Pattern', section: 'main', offset: 16, ...program, help: 'The program it is made for and plays with by itself' },
    alone('type', 'Type', 'Pattern', P.type, 16, { options: inOrder(L.kind), relayout: true }), alone('length', 'Length', 'Pattern', P.length, 16, { options: inOrder(L.length) }), alone('grid', 'Grid', 'Pattern', P.grid, 16, { options: inOrder(L.grid) }),
    { ...alone('order', 'Order', 'Arpeggio', P.order, 16, { options: inOrder(L.order) }), dynamic: (d) => ({ hidden: !arpeggio(d) }) }, { ...alone('span', 'Span', 'Arpeggio', P.span, 16, { options: inOrder(L.span) }), dynamic: (d) => ({ hidden: !arpeggio(d) }) },
  ];
  function initPattern() { const d = new Uint8Array(patternAt.events); putName(d, 0, 'Init', 16); d[23] = 0x40; P.length.set(d, 2, 16); P.grid.set(d, 3, 16); P.type.set(d, 1, 16); refer(d, 16, patternAt.programName, PROGRAM, 1); put(d, patternAt.id, refOf(PATTERN, 1)); return d; }
  const drumsOf = (d) => word(d, rhythmAt.count);
  /** The drums keep the length and the grid of the rhythm too. */
  const shared = (f) => ({ at: f.at, get: (d) => f.get(d, 16), set: (d, v) => { f.set(d, v, 16); for (let i = 0; i < drumsOf(d); i++) f.set(d, v, rhythmAt.drum(i) + 44); } });
  const newDrum = (d, i) => { const at = rhythmAt.drum(i); d.fill(0, at, at + 56); d[at + 7] = 0x40; start(DRUM, d, at, { level: 100 }); refer(d, at, at + 8, PROGRAM, 1); putName(d, at + 24, 'Default', 16); d[at + 47] = 0x40; field(23, 2).set(d, 1, at + 44); R.length.set(d, R.length.get(d, 16), at + 44); R.grid.set(d, R.grid.get(d, 16), at + 44); };
  const RHYTHM_PARAMS = [
    alone('length', 'Length', 'Rhythm', shared(R.length), 0, { options: inOrder(L.length) }), alone('grid', 'Grid', 'Rhythm', shared(R.grid), 0, { options: inOrder(L.rhythmGrid) }),
    { key: 'drums', label: 'Drums', group: 'Rhythm', section: 'main', offset: 20, ...amount(drumsOf, (d, v) => put(d, 20, v), newDrum), options: amounts(MAX_DRUMS, 'A'), relayout: true, help: 'More adds drums at the end, fewer takes the last ones away' },
    ...Array.from({ length: MAX_DRUMS }, (_, i) => { const at = rhythmAt.drum(i); return block(`d${i}`, at, [ref('program', 'Program', `Drum ${letter(i)}`, PROGRAM, at, at + 8), ...DRUM.map(([k, l, , f, x]) => [k, l, `Drum ${letter(i)}`, f, x])], (d) => drumsOf(d) > i).map((p) => ({ ...p, section: 'main' })); }).flat(),
  ];
  function initRhythm() { const d = new Uint8Array(rhythmAt.events); putName(d, 0, 'Init', 16); d[19] = 0x17; R.length.set(d, 2, 16); R.grid.set(d, 3, 16); put(d, rhythmAt.id, refOf(RHYTHM, 1)); newDrum(d, 0); put(d, rhythmAt.count, 1); return d; }

  // ---------------------------------------------------------------- storing: the unit files by name
  const setName = (d, text) => putName(d, 0, String(text).slice(0, NAME_LENGTH), 15);
  /** The name an object gets when it goes to slot i of bank b: the one stored there, or its own when the slot is free. */
  const filedAs = (ctx, t, b, i) => (b === NEW ? '' : nameOf(ctx, t, numberAt(b, i)));
  function store(t, b, i, ctx, d) {
    const name = filedAs(ctx, t, b, i);
    if (name) setName(d, name);
    if (t === PROGRAM) putName(d, NAME2_AT, getName(d), 16);
    return msg.dump(t, d);
  }
  /** Bytes of an object that mean something: the unit leaves others as they were in its memory. */
  const image = (t, d) => Array.from(d.subarray(0, 14)).join() + (t === PROGRAM ? Array.from(d.subarray(0x0f, 0x123)).join() : PARAMS[t].map((p) => p.get(d)).join() + (t === PATTERN ? Array.from(d.subarray(patternAt.events)).join() : t === RHYTHM ? Array.from(d.subarray(rhythmAt.events)).join() : ''));
  const same = (t, a, b) => image(t, a) === image(t, b);
  const lastKnown = (ctx, t) => { let n = cfg.last[t]; for (const k of known[t].keys()) n = Math.max(n, k); for (const [slot, text] of ctx?.names?.[KEYS[t]] ?? []) { const [b, i] = slot.split(':').map(Number); if (text && b !== NEW) n = Math.max(n, numberAt(b, i)); } return n; };
  async function stored(t, api, b, i, d) {
    await wait(1500); // the unit writes its memory
    if (b !== NEW && filedAs(api.ctx, t, b, i)) { const x = await read(api, t, numberAt(b, i)); return !!x && same(t, x, d); }
    for (let n = lastKnown(api.ctx, t) + 1, k = 0; k < 4; n++, k++) { const x = await read(api, t, n); if (x && getName(x) === getName(d)) { const [bank, slot] = slotOf(n); api.g?.setSlotName?.(KEYS[t], bank, slot, getName(x)); return same(t, x, d); } }
    return null;
  }
  const slots = (t, play) => ({
    label: WORDS[t][1], banks: [...Array.from({ length: BANKS[t] }, (_, b) => [b, `${b * BANK + 1}-${(b + 1) * BANK}`]), [NEW, 'As a new one']],
    count: (b) => (b === NEW ? 1 : BANK), slotLabel: (b, i) => (b === NEW ? 'New' : pp3(numberAt(b, i))),
    note: (b) => (b === NEW ? `Stored under its own name after the last ${lower(t)}.` : `The unit files by name: Store puts the sound into a number under the name it has there. ${t === PROGRAM ? 'Edit and Play select the program on the unit (in program mode).' : `Play sends the ${lower(t)} back to the unit, which selects it; changes made to it on the unit are stored by that.`}`),
    writable: (b, ctx) => b === NEW || (ctx?.names?.[KEYS[t]]?.size ?? 0) > 0,
    storeQuestion: (b, i, ctx, d) => { const name = filedAs(ctx, t, b, i); return name ? `Replace ${lower(t)} ${pp3(numberAt(b, i))} "${name}"? It keeps this name: the unit cannot rename over MIDI.` : `Store "${getName(d)}"? It becomes a new ${lower(t)}, or replaces the one of this name.`; },
    scannable: (b) => b !== NEW, bySlot: () => true, name: getName,
    names: (b) => (b === NEW ? [''] : null),
    scanBank: async (api, b, onName, stop) => { let silent = 0; for (let i = 0; i < BANK; i++) { if (stop?.()) return; const d = await read(api, t, numberAt(b, i)); onName(i, d ? getName(d) : ''); silent = d ? 0 : silent + 1; if (silent > 15) { for (let k = i + 1; k < BANK; k++) onName(k, ''); return; } } },
    fetch: (api, b, i) => (t === PROGRAM ? openProgram(api, numberAt(b, i)) : must(api, t, numberAt(b, i))),
    store: (b, i, ctx, d) => store(t, b, i, ctx, d),
    stored: (api, b, i, d) => stored(t, api, b, i, d),
    play,
  });
  const playObject = (t) => async (api, b, i) => { const d = await must(api, t, numberAt(b, i)); api.send(msg.dump(t, d)); live.number = 0; api.setData(d); };

  // ---------------------------------------------------------------- demo mode: a unit answering as its OS does
  function simulate() {
    const d = initSetup(); setName(d, 'Two Parts'); partCount.set(d, 2); beatCount.set(d, 1);
    const some = (n) => { const x = M.init(); setName(x, `Program ${pp3(n)}`); putName(x, NAME2_AT, `Program ${pp3(n)}`, 16); x[CATEGORY_AT] = 2 + (n % 9); M.rowOf.get('f1.freq').set(x, 300 + ((n * 97) % 600)); M.rowOf.get('o1.wave').set(x, n % 3); return x; };
    const all = { [PROGRAM]: new Map(Array.from({ length: 40 }, (_, i) => [i + 1, some(i + 1)])), [SETUP]: new Map([[1, d]]), [PATTERN]: new Map(), [RHYTHM]: new Map() };
    for (let n = 1; n < 6; n++) { const p = initPattern(); setName(p, `Pattern ${pp3(n)}`); all[PATTERN].set(n, groove.demo(PATTERN, p, n)); const r = initRhythm(); setName(r, `Rhythm ${pp3(n)}`); PARAMS[RHYTHM][2].set(r, 3); all[RHYTHM].set(n, groove.demo(RHYTHM, r, n)); if (n > 1) { const s = initSetup(); setName(s, `Setup ${pp3(n)}`); all[SETUP].set(n, s); } }
    const st = { all, number: 1, bank: 0, protect: false }, take = nrpnReader(), name = (t, n) => all[t].get(n);
    /** Names in a table are looked up as the unit does it. */
    const resolve = (t, x) => { for (const p of PARAMS[t]) if (p.refersTo) { const n = p.get(x); if (n && !name(p.refersTo.type, n)) p.set(x, 0); } return x; };
    return {
      state: st,
      handle(b) {
        if (b[0] === 0xf0) {
          if (isRequest(b)) { const t = b[5] & 7, o = name(t, b[6] * BANK + b[8]); return o ? [msg.dump(t, o)] : []; }
          const s = sound(b);
          if (!s || st.protect) return [];
          const mine = [...all[s.type]].find(([, x]) => getName(x) === getName(s.data))?.[0] ?? Math.max(0, ...all[s.type].keys()) + 1;
          all[s.type].set(mine, resolve(s.type, s.data)); if (s.type === PROGRAM) { st.number = mine; model.onUnit(s.data); }
          return [];
        }
        const s = b[0] & 0xf0;
        if (s === 0xb0 && b[1] === 32) st.bank = b[2];
        else if (s === 0xb0) { const r = take(b); if (r) model.take(all[PROGRAM].get(st.number), r.number, r.value); }
        else if (s === 0xc0 && all[PROGRAM].has(st.bank * BANK + b[1])) { st.number = st.bank * BANK + b[1]; model.onUnit(all[PROGRAM].get(st.number)); }
        return [];
      },
    };
  }
  const model = programModel(unit, () => []); // the demo unit's own count of the modulation slots

  // ---------------------------------------------------------------- monitor text, library
  function describe(raw) {
    if (isRequest(raw)) return `${title} request: ${lower(raw[5] & 7)} ${pp3(raw[6] * BANK + raw[8])}`;
    const s = sound(raw);
    return s ? `${title} ${lower(s.type)} "${getName(s.data)}"` : isUnit(raw, MICRON) ? `${title} message` : null;
  }
  const libraryItems = (msgs) => msgs.map((raw, i) => { const s = sound(raw); return s ? { key: `${KEYS[s.type]}:${getName(s.data) || i}`, label: WORDS[s.type][0], name: getName(s.data), object: KEYS[s.type], data: s.data, msgs: [raw] } : { key: `o${i}`, label: describe(raw) || 'Other message', name: '', object: null, msgs: [raw] }; });
  const neverSend = (raw) => (isUnit(raw) && !isRequest(raw) && !sound(raw) ? `a message for the ${title} that is no program, ${lower(SETUP)}, ${lower(PATTERN)} or rhythm (it may hold an OS)` : null);
  const first = (msgs, t) => { for (const m of msgs) { const s = sound(m); if (s?.type === t) return s.data; } return null; };
  const T = ionTranslator({ unit, model: M, id: cfg.id, title, getName, setName: (d, x) => { setName(d, x); if (d.length === PROGRAM_SIZE) putName(d, NAME2_AT, getName(d), 16); }, setup: {
    max: MAX_PARTS, valid: (d) => d.length === SETUP_SIZE,
    read: (d) => Array.from({ length: partsOf(d) }, (_, i) => { const at = setupAt.part(i), v = (k) => PART.find(([x]) => x === k)[3].get(d, at); return { on: true, program: numberOf(word(d, at)), name: nameAt(d, at + 20, 16), level: v('level') / 100, pan: v('pan') / 100, transpose: v('transpose'), fine: 0, low: v('low'), high: v('high') }; }),
    build(parts, base, r) {
      const d = initSetup();
      if (base?.length === SETUP_SIZE) d.set(base.subarray(setupAt.fx, setupAt.fx + 28), setupAt.fx);
      partCount.set(d, 0); partCount.set(d, parts.length);
      parts.forEach((p, i) => { const at = setupAt.part(i), s = (k, v) => PART.find(([x]) => x === k)[3].set(d, v, at), t = Math.max(-48, Math.min(48, Math.round(p.transpose || 0))); if (t !== (p.transpose || 0)) r.approximated.push('Transpose limited to 48 semitones'); if (typeof p.level === 'number') s('level', p.on === false ? 0 : Math.round(Math.max(0, Math.min(1, p.level)) * 100)); if (typeof p.pan === 'number') s('pan', Math.round(Math.max(-1, Math.min(1, p.pan)) * 100)); s('transpose', t); s('low', p.low ?? 0); s('high', p.high ?? 127); });
      if (parts.some((p) => Number.isInteger(p.channel))) r.dropped.push('MIDI channels of the parts: the unit counts them from its own channel');
      return d;
    },
  } });

  // ---------------------------------------------------------------- the objects
  const PARAMS = { [PROGRAM]: M.params, [SETUP]: SETUP_PARAMS, [PATTERN]: PATTERN_PARAMS, [RHYTHM]: RHYTHM_PARAMS };
  const mark = (p, type) => { p.refersTo = { type }; };
  for (const list of [SETUP_PARAMS, PATTERN_PARAMS, RHYTHM_PARAMS]) for (const p of list) if (/(^|\.)program$/.test(p.key)) mark(p, PROGRAM); else if (/\.pattern$/.test(p.key)) mark(p, PATTERN); else if (/\.rhythm$/.test(p.key)) mark(p, RHYTHM);
  const groove = micronGroove({ PROGRAM, PATTERN, RHYTHM, NEW, BANK, words: WORDS, wheels: cfg.wheels, banks: BANKS, must, numberAt, filedAs, store, stored, nameOf, init: { [PATTERN]: initPattern, [RHYTHM]: initRhythm }, getName, setName, pp3, lower, drumLetter: letter });
  const object = (t, x) => ({
    key: KEYS[t], page: t > SETUP ? `${WORDS[t][0]} settings` : WORDS[t][0], label: WORDS[t][0], size: 0, autoLoad: false, fetchOnOpen: false, params: PARAMS[t], cols: 3, name: getName, setName,
    nameField: { length: NAME_LENGTH, chars: NAME_CHARS, help: `${NAME_HELP}. A new name makes a new ${lower(t)}`, get: getName, set: setName },
    toSyx: (d) => msg.dump(t, d), fromSyx: (msgs) => first(msgs, t),
    sendAll: { memory: true, label: 'Store by name', title: `Sends the ${lower(t)}: the unit stores it at once, over the one of the same name or as a new one`, build: (d) => store(t, NEW, 0, null, d) },
    ...x,
  });
  const objects = [
    object(PROGRAM, {
      icon: '◆', size: PROGRAM_SIZE, init: M.init, fetch: (api) => openProgram(api, live.number || 1), layout: M.layout, groupInfo: M.groupInfo, sections: M.sections,
      category: T.category, setCategory: (d, c) => { d[CATEGORY_AT] = categoryNumber(c); }, patchKinds: ['program'], toCommon: T.toCommon, fromCommon: T.fromCommon,
      note: 'Select a program in the list (Edit): from then on every change plays at once. The unit keeps changes until it is switched off; Store writes them.',
      sendAll: { memory: true, label: 'Store by name', title: 'Sends the program: the unit stores it at once, over the one of the same name or as a new one, and selects it', build: (d) => { live.number ||= 1; M.onUnit(d); return store(PROGRAM, NEW, 0, null, d); } },
      slots: slots(PROGRAM, async (api, b, i) => { api.setData(await openProgram(api, numberAt(b, i))); }),
    }),
    object(SETUP, {
      icon: '▤', init: initSetup, notLive: true, namesFrom: ['program', 'pattern', 'rhythm'], fetch: (api) => must(api, SETUP, 1),
      sections: [{ key: 'parts', label: 'Parts' }, { key: 'setup', label: 'Contents, effects' }, ...Array.from({ length: MAX_PARTS }, (_, i) => ({ key: `p${i}`, label: `Part ${letter(i)}` })), ...Array.from({ length: MAX_PARTS }, (_, i) => ({ key: `b${i}`, label: `Rhythm ${letter(i)}` }))],
      layout: ['Contents', 'Effect 1', 'Effect 2', 'Both effects', 'Part', 'Output', 'Keyboard', 'Controllers'].map((group) => ({ group })),
      multi: {
        page: 'MIDI channels', label: 'Parts', tab: 'parts', count: (d) => partsOf(d), section: (i) => `p${i}`, partLabel: (i) => `Part ${letter(i)}`, on: () => true,
        note: `"Setup mode" on the unit: all parts on its channel, or each on the next one from it. This is no part of a ${lower(SETUP)}.`,
        columns: [{ label: 'Program', params: ['Program'], role: 'patch' }, { label: WORDS[PATTERN][0], params: [WORDS[PATTERN][0]] }, { label: 'Used as', params: ['Used as'] }, { label: 'Level', params: ['Level'] }, { label: 'Pan', params: ['Pan'] }, { label: 'Lowest key', params: ['Lowest key'] }, { label: 'Highest key', params: ['Highest key'] }],
      },
      category: () => 'none', patchKinds: ['performance'], toCommon: T.setupToCommon, fromCommon: T.setupFromCommon,
      note: 'Changes stay in the editor until they are stored: the unit has no edit buffer for them. It looks its programs up by name.',
      slots: slots(SETUP, playObject(SETUP)),
    }),
    object(PATTERN, { icon: '♪', init: initPattern, notLive: true, namesFrom: ['program'], fetch: (api) => must(api, PATTERN, 1), layout: [{ group: 'Pattern' }, { group: 'Arpeggio' }], sections: [{ key: 'main', label: WORDS[PATTERN][0] }], category: () => 'none', patchKinds: [], mainlib: false, note: 'The settings of a pattern; its notes are on the Pattern page. Changes stay in the editor until they are stored.', slots: slots(PATTERN, playObject(PATTERN)) }),
    object(RHYTHM, { icon: '▦', init: initRhythm, notLive: true, namesFrom: ['program'], fetch: (api) => must(api, RHYTHM, 1), layout: ['Rhythm', ...Array.from({ length: MAX_DRUMS }, (_, i) => `Drum ${letter(i)}`)].map((group) => ({ group })), sections: [{ key: 'main', label: 'Rhythm' }], category: () => 'none', patchKinds: [], mainlib: false, note: 'The drums of a rhythm; their beats are on the Pattern page. Changes stay in the editor until they are stored.', slots: slots(RHYTHM, playObject(RHYTHM)) }),
  ];
  const STEP = 32;
  const def = {
    coverage: cfg.coverage,
    sysex: { manufacturer: [0x00, 0x00, 0x0e], model: MICRON },
    deviceId: false, identity: false,
    minGap: 0, gapAfter: (b) => (isUnit(b) && !isRequest(b) ? 1500 : 0), // the unit writes its memory after each object
    describe, recognise: (raw) => !!sound(raw), isOwn: (raw) => isUnit(raw, MICRON) || sound(raw)?.type === PROGRAM, isRequest,
    neverSend, skipOnSend: neverSend, simulate, status: (g) => { follow(g); return []; }, libraryItems, unitSetup: cfg.unitSetup,
    objects, groove: groove.def,
    requests: [PROGRAM, SETUP, PATTERN, RHYTHM].map((t) => ({ label: `${WORDS[t][0]} 001`, bytes: () => msg.ask(t, 1) })),
    // the unit answers 32 requests in a row; numbers it has no object for stay silent
    fullDump: [PROGRAM, SETUP, PATTERN, RHYTHM].flatMap((t) => Array.from({ length: (BANKS[t] * BANK) / STEP }, (_, k) => {
      const from = k * STEP + 1;
      return { label: `${WORDS[t][1]} ${from}-${from + STEP - 1}`, bytes: () => Array.from({ length: STEP }, (_x, i) => msg.ask(t, from + i)), accept: (raw) => sound(raw)?.type === t, expect: STEP, quiet: t < PATTERN ? 1500 : 2600, timeout: 3000, silentOk: true, entry: WORDS[t][1], group: WORDS[t][1], seconds: from > cfg.last[t] ? 3 : STEP * { 1: 0.14, 2: 0.1, 3: 0.2, 4: 0.22 }[t] };
    })),
    midiNotes: cfg.notes,
  };
  return { def, _test: { def, msg, sound, M, PARAMS, initSetup, initPattern, initRhythm, simulate, live, known, same, numberAt, slotOf, NEW, groove, translator: T, store, image } };
}
