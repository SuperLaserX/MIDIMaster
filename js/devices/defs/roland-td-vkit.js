// The kits, triggers and setup of the Roland V-Drums modules whose address map has no edit buffer (TD-17, TD-07, TD-02), made from a model's data module (roland-td17-data.js and so on):
//
//   const P = vkit({ name, data, insts, page(v), user, heads, pads, kit: {...}, trigger: {...}, setup: [...] })
//     data      TEXTS, BLOCKS, MFX, VEDIT of the data module. Rows: [offset, bytes of 4 bits (1: one byte), name, lowest, highest, text]
//     insts     the names of the instruments, 0 = OFF; groups: [[name, first, count]] or null; user: how many user samples (0: none), stored with a flag byte at 8
//     page      number of an instrument -> key of VEDIT, or null. guess: the page is only read off the name, so the pad has a list to choose another
//   P.KIT, P.TRIGGER, P.SETUP, P.CURRENT are layouts for zencore-areas.js with params and init; P.view is what the pad tabs show (kept here, not in the kit).
// The TD-50 has modules of its own (roland-td50-params.js); its settings are described the same way.
import { readParam, writeParam } from '../../core/model/memmap.js';
import { noteName } from '../../core/music.js';
import { display } from './zencore-layout.js';

export const upTo = (n) => Array.from({ length: n }, (_, i) => i);
export const at = (hi, lo = 0) => hi * 128 + lo;
export const num = (n, w = 3) => String(n).padStart(w, '0');
export const ascii = (c) => c >= 32 && c < 127;
export const USER = 10000, OFF = 0;
/** The card and section of what no tab shows now: a section that no page has, so never drawn. */
export const OTHERS = 'Others';
export const list = (names, first = 0) => names.map((n, i) => [i + first, n]);
export const sentence = (s) => s.split(' ').map((w, i) => (i && /^[A-Z][a-z]+$/.test(w) ? w.toLowerCase() : w)).join(' ');
const key = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

// ------------------------------------------------------------------ values as the units show them
const plus = (v) => (v > 0 ? `+${v}` : String(v));
const PRE_DELAY = [...upTo(50).map((i) => (i / 10).toFixed(1)), ...upTo(10).map((i) => (5 + i / 2).toFixed(1)), ...upTo(40).map((i) => String(10 + i)), ...upTo(26).map((i) => String(50 + 2 * i))];
const NOTES = [...upTo(128).map((n) => [n, `${n} ${noteName(n)}`]), [128, 'OFF']], PRE = list(PRE_DELAY.map((t) => `${t} ms`));
const WORDS = {
  VOL: { format: (v) => (v < -600 ? '-INF' : `${v > 0 ? '+' : ''}${(v / 10).toFixed(1)} dB`) }, PAN: { format: (v) => (v ? `${v < 0 ? 'L' : 'R'}${Math.abs(v)}` : 'CTR') }, NOTE: { options: NOTES, control: 'list' },
  ATTACK: { format: (v) => (v ? `${v}.0 ms` : '0.1 ms') }, SPLIT: { format: (v) => (v ? `${v * 10} Hz` : 'SINGLE') }, PRE: { options: PRE, control: 'list' }, MIXBAL: { format: (v) => `D${100 - v}:${v}W` }, '+': { format: plus }, '': {},
};
/** A first value of the editor's own for a setting: 0 or the middle where the text has one. No value of a unit. */
function first([, , name, lo, hi], t) {
  const m = /^(-[\d.]+)~\+?([\d.]+)/.exec(t);
  if (t === 'VOL') return /Send/i.test(name) ? -601 : 0;
  if (t === 'MIXBAL') return hi;
  if (m) return Math.round(lo + (0 - m[1]) / (m[2] - m[1]) * (hi - lo));
  if (/BYP(AS)?S(?: \[Hz\])?$/.test(t)) return hi;
  if (t === 'L64~63R') return 64;
  if (t === 'MUSICAL-NOTES') return 12;
  if (t.startsWith('D100')) return 50;
  if (/\(msec\)$/.test(name)) return 300;
  if (/\(Hz\)$/.test(name)) return 20;
  if (name === 'Level') return hi;
  if (/^(Decay|Transient Time|Time|Sens|Sensitivity)$/.test(name)) return Math.round((lo + hi) / 2);
  if (/Freq$/.test(name) && /Hz\|/.test(t)) { const l = t.split('|'); return Math.max(0, l.indexOf(/Low/.test(name) ? '100 Hz' : /High/.test(name) ? '8 kHz' : '1 kHz')); }
  if (/ Q$/.test(name)) return 1;
  if (t === '' && lo === 0 && hi === 127) return 64;
  return lo <= 0 && hi >= 0 ? 0 : lo;
}
const put = (d, o, n, v) => { writeParam(d, { offset: o, ...(n > 1 ? { nibbles: n } : { size: 1 }), signed: v < 0, min: -65536, max: 65535 }, v); };
const get = (d, o, n, signed = false) => readParam(d, { offset: o, ...(n > 1 ? { nibbles: n } : { size: 1 }), signed, min: -65536, max: 65535 });
const plainName = (o, n) => [(d) => String.fromCharCode(...d.subarray(o, o + n)).replace(/[^\x20-\x7e]/g, ' ').trimEnd(), (d, s) => { for (let i = 0; i < n; i++) { const c = s.charCodeAt(i); d[o + i] = ascii(c) ? c : 32; } return d; }];

export function vkit(M) {
  const { TEXTS, BLOCKS, VEDIT = {} } = M.data, MFX = (M.data.MFX ?? []).map(([n, rows]) => [n, rows.map(([o, ...r]) => [o, 4, ...r])]);
  const { heads = [], pads = [], insts = ['OFF'], groups = null, user = 0, name: N } = M, KNOWN = insts.length, S = heads.length;
  const PAD_OF = heads.map((h) => pads.findIndex((p) => h === p || h.startsWith(`${p} `)));
  /** What the pad tabs and the trigger inputs show now. page: the V-Edit settings the user chose for the pad (guess), null: by the name. */
  const view = { head: 0, input: 0, page: null };
  const textOf = (t) => (typeof t === 'number' ? TEXTS[t] : t);

  // ---------------------------------------------------------------- layouts and fields
  /** Blocks one after the other. rows: [[struct, address, key, part]] */
  function layout(kind, rows) {
    let off = 0;
    const blocks = rows.map(([struct, addr, k, part = null]) => { const b = { struct, key: k, part, addr, off, size: BLOCKS[struct][0] }; off += b.size; return b; });
    const index = new Map(blocks.map((b) => [`${b.key}/${b.part}`, b.off])), last = blocks.at(-1);
    return { kind, size: off, blocks, params: [], span: last.addr + last.size, request: last.addr + last.size, requests: blocks.map((b) => [b.addr, b.size]), at: (k, part = null) => index.get(`${k}/${part}`) };
  }
  function shape(text, lo, hi) {
    const t = textOf(text), x = WORDS[t] ?? display(t, lo, hi);
    return { min: lo, max: hi, ...x, ...(t === 'OFF|ON' ? { control: 'switch' } : x.options ? { control: 'list' } : {}) };
  }
  /** One row as a parameter. base: where its block starts in the object, a number or (data) -> number. where(d): [flat offset, bytes] for the message. */
  function field(row, base, more) {
    const [o, n, , lo, hi, text] = row, own = n > 1 ? { nibbles: n } : { size: 1 };
    const p = { ...shape(text, lo, hi), ...own, ...(lo < 0 ? { signed: true } : {}), offset: typeof base === 'number' ? base + o : 0, ...more };
    if (typeof base === 'number') return { ...p, where: () => [base + o, n] };
    const bytes = { ...own, signed: lo < 0, min: lo, max: hi };
    return { ...p, get: (d) => readParam(d, { ...bytes, offset: base(d) + o }), set: (d, v) => { writeParam(d, { ...bytes, offset: base(d) + o }, v); }, where: (d) => [base(d) + o, n] };
  }
  const rowOf = (struct, n) => { const r = BLOCKS[struct][1].find((x) => x[2] === n); if (!r) throw new Error(`${N}: no field ${struct} ${n}`); return r; };
  const start = (d, base, rows) => { for (const r of rows) put(d, base + r[0], r[1], first(r, textOf(r[5]))); };
  const startAll = (L) => { const d = new Uint8Array(L.size); for (const b of L.blocks) start(d, b.off, BLOCKS[b.struct][1]); return d; };
  /** The settings of a list { name in the document: [key, label, card, section, help, more] } */
  const fields = (struct, base, table) => Object.entries(table).map(([n, [k, label, group, section, help, more]]) => field(rowOf(struct, n), base, { key: k, label, group, section, ...(help ? { help } : {}), ...more }));
  /** Every setting of a block. names: { document name: label } */
  const block = (L, b, section, group, prefix, names = {}, more = {}) => BLOCKS[L.blocks.find((x) => x.key === b).struct][1].map((r) => field(r, L.at(b), { key: prefix + key(r[2]), label: names[r[2]] ?? sentence(r[2]), group, section, ...more[r[2]] }));

  /** The fields of the blocks that no tab shows now, for undo and redo only (never drawn; no label, so the search leaves it out). skip: { block key: [from, to, ...] } offsets that other parameters carry. */
  function rest(k, blocks, skip = {}) {
    let to = null;
    const words = (b) => (b.vedit ? upTo(16).map((i) => [1 + b.vedit * i, b.vedit]) : BLOCKS[b.struct][1].map((r) => [r[0], r[1]])).filter(([o]) => { const x = skip[b.key] ?? []; for (let i = 0; i < x.length; i += 2) if (o >= x[i] && o < x[i + 1]) return false; return true; });
    const all = () => blocks().flatMap((b) => words(b).map(([o, n]) => [b.off + o, n]));
    const differs = (a, d, o, n) => { for (let i = 0; i < n; i++) if (a[o + i] !== d[o + i]) return true; return false; };
    return {
      key: `other.${k}`, label: '', group: OTHERS, section: OTHERS, offset: 0, min: 0, max: 0x7fffffff, local: true, others: true,
      get: (d) => { let h = 7; for (const [o, n] of all()) for (let i = 0; i < n; i++) h = (h * 31 + d[o + i]) % 0x7fffffff; return h; },
      set: (d) => { if (to?.length === d.length) for (const [o, n] of all()) for (let i = 0; i < n; i++) d[o + i] = to[o + i]; },
      changed(d, from) { to = d; return from ? all().filter(([o, n]) => differs(d, from, o, n)) : []; },
    };
  }

  // ---------------------------------------------------------------- instruments
  let KIT = null;
  const GROUP_AT = new Int16Array(KNOWN).fill(-1);
  groups?.forEach(([, a, n], g) => GROUP_AT.fill(g, a, a + n));
  const instOf = (d, layer, s) => { const o = KIT.at(layer, s); return get(d, o, 4) + (user && d[o + 8] ? USER : 0); };
  const groupOf = (v) => (groups && v > 0 && v < KNOWN ? groups[GROUP_AT[v]][0] : null);
  const pageOf = (v) => M.page(v, { USER, KNOWN });
  const layers = M.kit?.layers ?? {}, vOf = (layer) => layers[layer].vedit;
  /** Own first values for V-Edit until the unit's are read. sizes: { page: value of Size } */
  function startVEdit(d, layer, s) {
    const o = KIT.at(vOf(layer), s), page = pageOf(instOf(d, layer, s)), size = VEDIT[page]?.find((r) => r[2] === 'Size');
    d.fill(0, o, o + BLOCKS.KitUnitVEdit[0]);
    if (!page) return;
    start(d, o, VEDIT[page]);
    if (size) put(d, o + size[0], size[1], /RIDE/.test(page) ? 32 : 26); // 17" and 14"
  }
  function setInst(d, layer, s, v) {
    const was = pageOf(instOf(d, layer, s)), o = KIT.at(layer, s);
    put(d, o, 4, v % USER); if (user) d[o + 8] = v >= USER ? 1 : 0;
    if (pageOf(v) !== was) startVEdit(d, layer, s);
  }
  const instText = (v) => (v >= USER ? `User sample ${v - USER}` : insts[v] ?? `Instrument ${v}`);
  const PRESETS = list(insts).map(([v, n]) => [v, `${v} ${n}`]), SAMPLES = user ? upTo(user + 1).map((i) => [USER + i, instText(USER + i)]) : [], ALL = [...PRESETS, ...SAMPLES];
  const instOptions = (v) => (v >= USER + user + 1 || (v >= KNOWN && v < USER) ? [...ALL, [v, `${v % USER} (not in this list)`]] : v >= USER ? SAMPLES : user && groups ? PRESETS : ALL);
  const G_OFF = groups?.length, G_USER = G_OFF + 1, G_NEW = G_OFF + 2;
  const groupNo = (v) => (v >= USER ? G_USER : v === OFF ? G_OFF : v < KNOWN ? GROUP_AT[v] : G_NEW);
  const GROUP_LIST = groups ? [[G_OFF, 'OFF'], ...groups.map(([n], i) => [i, n]), ...(user ? [[G_USER, 'USER SAMPLE']] : [])] : [];
  /** Group and instrument of a sound. The unit may set other values with a new instrument: they are asked for after it (ask). */
  function instParams(prefix, layer, s, group, section) {
    const ask = (d) => [KIT.at(layer, s(d)), KIT.at(vOf(layer), s(d))], same = { section, group, offset: 0, control: 'list', relayout: true, where: (d) => [KIT.at(layer, s(d)), user ? 9 : 4], ask }, now = (d) => instOf(d, layer, s(d));
    return [
      ...(groups ? [{ ...same, key: `${prefix}group`, label: 'Group', options: GROUP_LIST, help: 'Another group takes its first instrument', get: (d) => groupNo(now(d)), dynamic: (d) => (now(d) >= KNOWN && now(d) < USER ? { options: [...GROUP_LIST, [G_NEW, 'Not known here']] } : {}),
        set: (d, g) => { if (g !== groupNo(now(d)) && g !== G_NEW) setInst(d, layer, s(d), g === G_OFF ? OFF : g === G_USER ? USER + 1 : groups[g][1]); } }] : []),
      { ...same, key: `${prefix}inst`, label: 'Instrument', options: ALL, ...(user ? { help: `A user sample is shown by its stored number. Roland does not say whether the ${N} counts them from 0 or 1` } : {}), get: now, dynamic: (d) => ({ options: instOptions(now(d)) }), set: (d, x) => { if (x !== now(d)) setInst(d, layer, s(d), x); } },
    ];
  }

  // ---------------------------------------------------------------- the kit
  const head = () => view.head;
  const headParam = (k, section) => ({ key: k, label: 'Pad', group: 'Pad', section, offset: 0, size: 1, options: list(heads), control: 'list', relayout: true, local: true, help: M.kit.sub ? 'The sound that the Pad and Sub instrument tabs show' : 'The sound that this tab shows', get: head, set: (_d, v) => { view.head = v; } });
  /** The V-Edit settings shown for a sound: the user's choice (guess), else by its instrument. */
  const shownPage = (d, layer) => { const v = instOf(d, layer, head()); return v === OFF ? null : view.page ?? pageOf(v); };
  function layerParams(layer) {
    const { prefix, section, card, extra = {} } = layers[layer], struct = KIT.blocks.find((b) => b.key === layer).struct, base = () => KIT.at(layer, head()), out = instParams(prefix, layer, head, card('Instrument'), section);
    out.push(field(rowOf(struct, 'Volume'), base, { key: `${prefix}level`, label: 'Volume', group: card('Instrument'), section }));
    for (const [n, [k, label, c, help]] of Object.entries(extra)) out.push(field(rowOf(struct, n), base, { key: prefix + k, label, group: card(c), section, ...(help ? { help } : {}) }));
    if (M.guess) out.push({ key: `${prefix}as`, label: 'Settings of', group: card('V-Edit'), section, offset: 0, size: 1, options: [[0, 'by its name'], ...list(Object.keys(VEDIT), 1)], control: 'list', relayout: true, local: true, help: M.guess, get: () => (view.page === null ? 0 : 1 + Object.keys(VEDIT).indexOf(view.page)), set: (_d, v) => { view.page = v ? Object.keys(VEDIT)[v - 1] : null; }, dynamic: (d) => ({ hidden: instOf(d, layer, head()) === OFF }) });
    for (const [page, rows] of Object.entries(VEDIT)) for (const r of rows) out.push(field(r, () => KIT.at(vOf(layer), head()), { key: `${prefix}v.${key(page)}.${key(r[2])}`, label: r[2] === 'Size' ? 'Size (inch)' : sentence(r[2]).replace(/ adj$/i, ' adjust'), group: card('V-Edit'), section, dynamic: (d) => ({ hidden: shownPage(d, layer) !== page }) }));
    return out;
  }
  function startFx(d, i = null) { const b = KIT.blocks.find((x) => x.key === 'mfx' && x.part === i), rows = MFX[d[b.off]]?.[1] ?? []; d.fill(0, b.off + 6, b.off + b.size); start(d, b.off, rows); }
  function fxParams(i = null, group = 'Multi-effect', pre = 'fx.') {
    const base = KIT.at('mfx', i), section = 'fx', typeNow = (d) => d[base], struct = 'KitMfx';
    const out = [
      { ...field(rowOf(struct, 'Type'), base, { key: `${pre}type`, label: 'Type', group, section }), relayout: true, ask: () => [base], help: `The ${N} may set other values with it: they are read again`, get: typeNow, set: (d, v) => { if (d[base] !== v) { d[base] = v; startFx(d, i); } } },
      field(rowOf(struct, 'Switch'), base, { key: `${pre}sw`, label: 'Switch', group, section }), field(rowOf(struct, 'Level'), base, { key: `${pre}level`, label: 'MFX level', group, section }),
    ];
    MFX.forEach(([, params], t) => {
      let sync = null;
      for (const r of params) {
        const unit = /^(.*) \((msec|Hz|note)\)$/.exec(r[2]), isSync = /Tempo Sync|^Delay \d Sync/.test(r[2]), step = /^Step (\d\d)$/.exec(r[2]);
        if (isSync) sync = r[0];
        const s = unit ? sync : null, label = step ? `Step ${Number(step[1])}` : sentence(unit ? `${unit[1]}${unit[2] === 'msec' ? ' (ms)' : unit[2] === 'note' ? ' note' : ''}` : r[2]).replace(/^Tempo sync ?\(?(.*?)\)?$/i, (_, w) => (w ? `Tempo sync ${w.length > 1 ? w.toLowerCase() : w}` : 'Tempo sync'));
        out.push(field(r, base, { key: `${pre}${t}.${r[0]}`, label, group: step ? `${group} steps` : group, section, ...(isSync ? { relayout: true } : {}), dynamic: (d) => ({ hidden: typeNow(d) !== t || (s !== null && !!(d[base + s + 3] & 15) !== (unit[2] === 'note')) }) }));
      }
    });
    return out;
  }
  /** "Note SNARE (RIM)" -> [pad, 'Rim'] */
  const noteRow = (r) => { const m = /^Note (.*?)(?: \((\w+)\))?$/.exec(r[2]), pad = pads.find((p) => m[1] === p || m[1].startsWith(`${p} `)), more = m[1].slice(pad.length).trim(); return [pad, [m[2] === 'XSTICK' ? 'CROSS STICK' : m[2], more === 'CLOSE' ? 'CLOSED' : more].filter(Boolean).join(', ').toLowerCase()]; };
  const NOTE_ROWS = BLOCKS.KitMidi?.[1] ?? [];
  /** Where the note of each sound lies in the block KitMidi (the hi-hat: open). */
  const NOTE_AT = heads.map((h, s) => { const p = pads[PAD_OF[s]], side = h.slice(p.length + 1); return NOTE_ROWS.find((r) => r[2] === `Note ${p}` || r[2] === `Note ${p} (${side})` || r[2] === `Note ${p} OPEN (${side})`)[0]; });

  function kitParams() {
    const K = M.kit, out = [], sound = (n) => rowOf('KitUnitCommon', n);
    upTo(S).forEach((s) => {
      const pre = `p${s}.`, same = { section: 'pads', group: heads[s] }, struct = KIT.blocks.find((b) => b.key === 'main').struct;
      out.push(...instParams(pre, 'main', () => s, heads[s], 'pads'), field(rowOf(struct, 'Volume'), KIT.at('main', s), { key: `${pre}level`, label: 'Volume', ...same }), ...K.cells.map((n) => field(sound(n), KIT.at('sound', s), { key: pre + K.sound[n][0], label: K.sound[n][1], ...same })));
    });
    out.push(headParam('pad', 'pad'));
    if (K.sub) out.push(headParam('subpad', 'sub'));
    for (const l of Object.keys(layers)) out.push(...layerParams(l));
    out.push(...fields('KitUnitCommon', () => KIT.at('sound', head()), Object.fromEntries(Object.entries(K.sound).map(([n, [k, ...r]]) => [n, [`pad.${k}`, ...r]]))));
    out.push(rest('pads', () => KIT.blocks.filter((b) => b.part !== null && b.key !== 'mfx' && b.part !== head()), { main: [0, user ? 9 : 8], sound: K.cells.flatMap((n) => { const r = sound(n); return [r[0], r[0] + r[1]]; }) }));
    out.push(...fields('KitCommon', KIT.at('common'), K.common));
    for (const [b, section, group, prefix, names, more] of K.blocks) out.push(...block(KIT, b, section, group, prefix, names, more?.(KIT)));
    out.push(...fxParams());
    for (const r of NOTE_ROWS) { const [pad, side] = noteRow(r); out.push(field(r, KIT.at('midi'), { key: `midi.${key(r[2].slice(5))}`, label: side ? `${side[0].toUpperCase()}${side.slice(1)} note` : 'Note', group: `MIDI ${pad}`, section: 'midi' })); }
    return out;
  }
  if (M.kit) {
    KIT = layout('kit', M.kit.layout);
    for (const b of KIT.blocks) if (b.struct === 'KitUnitVEdit') b.vedit = (b.size - 1) / 16;
    KIT.params = kitParams();
    KIT.init = () => {
      const d = startAll(KIT);
      d.fill(32, 0, M.kit.name + (M.kit.subName ?? 0));
      startFx(d);
      heads.forEach((_, s) => { for (const l of Object.keys(layers)) setInst(d, l, s, l === 'main' ? M.kit.first[s] : OFF); put(d, KIT.at('midi') + NOTE_AT[s], 4, M.kit.notes[s]); });
      for (const [n, v] of Object.entries(M.kit.moreNotes)) put(d, KIT.at('midi') + rowOf('KitMidi', n)[0], 4, v);
      return d;
    };
  }
  const [kitName, setKitName] = plainName(0, M.kit?.name ?? 0), [subName, setSubName] = plainName(M.kit?.name ?? 0, M.kit?.subName ?? 0);

  // ---------------------------------------------------------------- triggers and setup
  const T = M.trigger, TRIGGER = layout('trigger', [['TrigMisc', 0, 'misc'], ...T.inputs.map((_, i) => ['Trig', at(1 + i), 'input', i])]);
  const crosstalk = (n) => { const m = /^XTalk ?Cancel ?Rate(?: \d+)? ?\(?(.*?)\)?$/.exec(n); return m && m[1]; };
  TRIGGER.params = [
    { key: 'input', label: 'Input', group: 'Input', section: 'inputs', offset: 0, size: 1, options: list(T.inputs), control: 'list', relayout: true, local: true, help: 'The trigger input that this tab shows', get: () => view.input, set: (_d, v) => { view.input = v; } },
    ...fields('Trig', () => TRIGGER.at('input', view.input), Object.fromEntries(Object.entries(T.rows).map(([n, [k, label, group, help]]) => [n, [`i.${k}`, label, group, 'inputs', help, k === 'type' ? { ask: () => [TRIGGER.at('input', view.input)] } : {}]]))),
    rest('inputs', () => TRIGGER.blocks.filter((b) => b.part !== null && b.part !== view.input)),
    ...BLOCKS.TrigMisc[1].map((r) => { const x = crosstalk(r[2]), [label, group, help] = x ? [x, 'Crosstalk cancel', `How much a hit elsewhere is kept out of ${x}`] : T.misc[r[2]]; return field(r, TRIGGER.at('misc'), { key: `b.${key(r[2])}`, label, group, section: 'all', ...(help ? { help } : {}) }); }),
  ];
  TRIGGER.init = () => { const d = startAll(TRIGGER), types = shape(rowOf('Trig', T.type)[5], 0, rowOf('Trig', T.type)[4]).options; T.inputs.forEach((i, n) => { d[TRIGGER.at('input', n)] = types.find((o) => o[1] === T.usual[i])[0]; }); return d; };
  const SETUP = layout('setup', M.setup.layout);
  SETUP.params = M.setup.blocks.flatMap(([b, group, prefix, names, more]) => block(SETUP, b, 'setup', group, prefix, names, more?.(SETUP)));
  SETUP.init = () => startAll(SETUP);
  const CURRENT = layout('current', [['Current', 0, 'current']]);
  CURRENT.init = () => new Uint8Array(1);
  for (const L of [KIT, TRIGGER, SETUP]) if (L) L.byKey = new Map(L.params.map((p) => [p.key, p]));

  return { M, N, KIT, TRIGGER, SETUP, CURRENT, view, heads, pads, PAD_OF, NOTE_AT, S, KNOWN, insts, groups, MFX, BLOCKS, VEDIT, get, put, instOf, setInst, instText, groupOf, pageOf, startFx, startVEdit, kitName, setKitName, subName, setSubName };
}
