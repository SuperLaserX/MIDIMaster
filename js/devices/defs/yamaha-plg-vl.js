// The PLG100-VL plug-in board (OS V1.12) as a page of the units that can carry it (MU100R, MU128, MU1000, SW1000XG), and the PLG150-VL, whose
// manual has the same tables but for one value (in those units and the CS6x, CS6R and S80). Its tone generator
// is the VL70-m's: the same voice data, memories and names (yamaha-vl70m-format.js). Send only: the units pass none of the board's
// answers to MIDI OUT. docs/devices/yamaha-plg100vl.md.
//
// Object data: 000-6FB the voice, laid out as the VL70-m's (yamaha-vl70m-format.js); 6FC-713 the board's system 57 00 00 00-17; 714 the
// part the board plays (0-15, 7F off).
// The part's common values (08 pp) go out with model 4C: the unit and the board both take them, as from the Parts page, and
// both pages hold the same.

import * as F from './yamaha-vl70m-format.js';
import { PRESETS } from './yamaha-vl70m-data.js';
import { voiceToCommon, voiceFromCommon } from './yamaha-vl70m-translate.js';
import { XG_HOST, NOT_CHECKED } from './yamaha-plg-board.js';

const { PART, PART9, NAME, ELEMENT, PARTIAL, VOICE_SIZE, VL_SIZE, VOICE, VLXG, MODE_AT, PART_AT } = F;
export const KEY = 'plgvl', SETTING = 'plgVl';
export const SYS = VOICE_SIZE, ASSIGN = SYS + F.SYSTEM_BYTES, SIZE = ASSIGN + 1;
const PARTS = 16, OFF = 127, HOST_PART = 128;
const OWN_BANKS = [33, 81];
const n3 = (i) => String(i + 1).padStart(3, '0');
const partText = (p) => `Part ${p + 1} (A${String(p + 1).padStart(2, '0')})`;

// ------------------------------------------------------------------ messages
const dev = (ctx) => (ctx?.deviceId ?? 0) & 15;
const xg = (ctx, addr, bytes) => [0xf0, F.YAMAHA, 0x10 | dev(ctx), F.XG_MODEL, ...addr, ...bytes, 0xf7];
const wire = (b) => Math.ceil(b.length * 0.32); // ms on the cable: the client counts a pause from the start of a message
/** 09 pp: 00-16 with model 4C (the note filter is taken in no other way), 17-1C with 57. A CS6x hears no 4C itself, so there all but the first go with 57, which the board takes too. */
const part9 = (ctx, addr, bytes, host) => (addr[2] < (host?.fixed ? 3 : 0x17) ? xg : F.setMsg)(ctx, addr, bytes);
/** The context the VL70-m's functions expect. */
const vl = (ctx, d, mode = VLXG) => {
  const system = F.systemInit();
  system[MODE_AT] = mode; system[PART_AT] = d?.[ASSIGN] < PARTS ? d[ASSIGN] : 0;
  return { ...ctx, names: null, data: { system } };
};
export const assignMsg = (ctx, part) => xg(ctx, [0x70, 0, 0], [part]);
/** A model 57 message of the board, or null. */
export const parseBoard = (raw) => { const m = F.parse(raw); return m?.model === F.MODEL && (!m.addr[0] || [0x30, 0x31, 0x40].includes(m.addr[0]) || F.placeOf(m.addr) >= 0) ? m : null; };

// ------------------------------------------------------------------ what the board holds: its element, as far as this page sent it
const HELD = new WeakMap(); // objectData (ctx.data) -> { g, element }
const held = (ctx) => { const k = ctx?.data; if (!k) return {}; if (!HELD.has(k)) HELD.set(k, {}); return HELD.get(k); };
const elementOf = (d) => Array.from(d.subarray(ELEMENT, ELEMENT + VL_SIZE));
const elementMsg = (d, ctx) => { held(ctx).element = elementOf(d); return F.bulkMsg(ctx, [0x20, 0, 0], elementOf(d)); };
/** A changed stretch of the element: alone when the board has the rest of the page's element, else all of it. */
function sendElement(d, ctx, at, size, whole) {
  const has = held(ctx).element, now = elementOf(d);
  if (whole || !has || now.some((v, i) => v !== has[i] && (i < at || i >= at + size))) return elementMsg(d, ctx);
  held(ctx).element = now;
  return F.setMsg(ctx, [0x20, at >> 7, at & 127], now.slice(at, at + size));
}
/** Sees every message on its way: one that loads a voice, or starts the unit anew, replaces the board's element. */
function watch(b, ctx, host) {
  if (host.loads?.(b)) held(ctx).element = null;
  if (b[1] === F.YAMAHA && b[3] === F.MODEL && !(b[2] & 0xf0) && b[6] === 0x20) { held(ctx).element = Array.from(b.slice(9, -2)); return; }
  const xgMsg = b[0] === 0xf0 && b[1] === F.YAMAHA && b[3] === F.XG_MODEL, bulk = xgMsg && !(b[2] & 0xf0), a = bulk ? b.slice(6, 9) : b.slice(4, 7);
  const voice = xgMsg && a[0] === 8 && a[2] < 4 && (b[2] & 0xf0) !== 0x20 && (b[2] & 0xf0) !== 0x30, reset = (xgMsg && (a[0] === 0x70 || (!a[0] && a[2] >= 0x7e))) || (b[0] === 0xf0 && b[1] !== F.YAMAHA), program = (b[0] & 0xf0) === 0xc0;
  if (voice || reset || program) held(ctx).element = null;
}

// ------------------------------------------------------------------ the same values on the Parts page
const SHARED = Array.from({ length: 0x74 }, (_, l) => l).filter((l) => ![0, 4, 6, 7].includes(l));
function fromParts(d, ctx) {
  const parts = ctx?.data?.parts;
  if (parts && d[ASSIGN] < PARTS) for (const l of SHARED) d[PART + l] = parts[d[ASSIGN] * HOST_PART + l];
  return d;
}
/** The places just sent, into the Parts page. */
function toParts(d, ctx, places) {
  const parts = ctx?.data?.parts;
  if (parts && d[ASSIGN] < PARTS) for (const l of places) parts[d[ASSIGN] * HOST_PART + l] = d[PART + l];
}

// ------------------------------------------------------------------ parameters
// what the board refuses (measured), or the unit does itself: on the Parts page
const ELSEWHERE = new Set(['v08_1f', 'v08_25', 'v08_5c', 'v08_0b', 'v08_0e', 'v08_11', 'v08_12', 'v08_13', 'v08_14']);
const voiceParams = F.VOICE_PARAMS.filter((p) => ['voice', 'control', 'tone'].includes(p.section) || p.kind === 'vl' || p.key === 'v09_02').filter((p) => p.kind !== 'poly' && !ELSEWHERE.has(p.key)).map((p) => {
  const q = { ...p, help: (p.help ?? '').replace(/On the unit: /, 'Its name: ').replace('Loads it: the page reads the voice again.', 'The board loads its values; the page cannot show them.') };
  if (p.key === 'v09_02') return { ...q, section: 'voice', group: 'Pitch and range' };
  if (p.key === 'elementBank') return { ...q, dynamic: undefined };
  if (p.dynamic && (p.kind === 'voice' || p.key === 'element')) q.dynamic = (d, ctx) => p.dynamic(d, vl(ctx, d, p.mode ?? VLXG));
  else if (p.mode !== undefined) q.dynamic = undefined;
  else if (p.dynamic) q.dynamic = (d, ctx) => p.dynamic(d, vl(ctx, d));
  return q;
});
// the one value the PLG150-VL has more (its manual, table 5)
voiceParams.push({ key: 'v09_01', label: 'Breath Mode', addr: [9, 0, 1], offset: PART9 + 1, size: 1, min: 0, max: 3, section: 'voice', group: 'PLG150-VL only', kind: 'part150', options: [[0, 'as the board'], [1, 'BC/WX'], [2, 'Velocity'], [3, 'Touch EG']], help: 'What blows the sound in this part. The PLG100-VL does not have it.' });
const BOARD_SYSTEM = F.SYSTEM.filter((p) => p.addr && p.addr[2] >= 0x0b);
const LOCKS = { 0x0d: 'Kept by the board; what it locks was not found out.', 0x0e: 'Kept by the board; what it locks was not found out.' };
export const PARAMS = [
  { key: 'assign', label: 'Part Assign', offset: ASSIGN, min: 0, max: 127, section: 'board', group: 'Board', control: 'list', relayout: true, options: [...Array.from({ length: PARTS }, (_, p) => [p, partText(p)]), [OFF, 'off']], kind: 'assign',
    after: (d, _v, ctx) => { fromParts(d, ctx); }, help: 'The part the board plays, one note at a time. On the unit: UTIL, PLUGIN, PartAssign.' },
  ...BOARD_SYSTEM.map((p) => ({ ...p, offset: SYS + p.offset, section: 'board', kind: 'system', dynamic: undefined, help: LOCKS[p.addr[2]] ?? p.help.replace(/ ?On the unit: .*$/, '').replace(' No screen on the unit; read from its operating system.', '') })),
  ...voiceParams,
];
/** In a CS6x, CS6R or S80 the common values belong to the unit's plug-in voice or part: they are on its pages. */
const forFixed = (host) => PARAMS.filter((p) => p.kind === 'voice' || p.addr?.[0] !== 8).map((p) => (p.kind === 'assign' ? { ...p, options: host.parts, help: host.partHelp, after: undefined } : p));
export const SECTIONS = [['board', 'Board and breath'], ['voice', 'Voice'], ['control', 'Controllers'], ['tone', 'Filter and EG'], ...F.SECTIONS.slice(-F.VL_SECTIONS.length)];

export function init() {
  const d = new Uint8Array(SIZE);
  d.set(F.voiceInit()); d.set(F.systemInit().subarray(0, F.SYSTEM_BYTES), SYS);
  d.set([33, 0, 0], PART + 1);
  return d;
}
const bytesOf = (d, p) => Array.from(d.subarray(p.offset, p.offset + (p.nibbles || p.size || 1)));
const choice = (d, ctx, host) => (host?.fixed ? host.choose(ctx, d[ASSIGN], [...d.subarray(PART + 1, PART + 4)]) : [1, 2, 3].map((l) => xg(ctx, [8, d[ASSIGN], l], [d[PART + l]])));
export function sendParam(p, _v, d, ctx, host) {
  if (p.kind === 'assign') return host?.fixed ? null : assignMsg(ctx, d[ASSIGN]);
  if (p.kind === 'system') return F.setMsg(ctx, p.addr, bytesOf(d, p));
  if (p.kind === 'vl') return sendElement(d, ctx, p.vl.offset, p.nibbles || p.size || 1, p.whole);
  const [h, , l] = p.addr ?? [];
  if (h === 0x10) return F.setMsg(ctx, p.addr, bytesOf(d, p));
  if (d[ASSIGN] >= PARTS) return null; // off: there is no part to set
  if (p.kind === 'voice') { held(ctx).element = null; toParts(d, ctx, [1, 2, 3]); return choice(d, ctx, host); }
  if (p.kind === 'element') { held(ctx).element = null; return [0x1b, 0x1c].map((x) => F.setMsg(ctx, [9, d[ASSIGN], x], [d[PART9 + x]])); }
  if (h === 9) return part9(ctx, [9, d[ASSIGN], l], bytesOf(d, p), host);
  // a limit or bend that takes another value with it on the board: that one goes too, the unit would leave it
  const was = d.slice(PART, PART + 0x74);
  p.after?.(d, _v);
  const more = SHARED.filter((x) => d[PART + x] !== was[x]), size = p.nibbles || 1;
  toParts(d, ctx, [...Array.from({ length: size }, (_, i) => l + i), ...more]);
  const out = [xg(ctx, [8, d[ASSIGN], l], bytesOf(d, p)), ...more.map((x) => xg(ctx, [8, d[ASSIGN], x], [d[PART + x]]))];
  return more.length ? out : out[0];
}

/** The whole page to the board: a voice of its own first (only then it takes an element), its values, the element, the system. */
export function boardMessages(d, ctx, host) {
  if (d[ASSIGN] >= PARTS) throw new Error('Select the part the board plays first (Part Assign).');
  if (!OWN_BANKS.includes(d[PART + 1])) throw new Error('Select a voice of the board first (Bank 033 or 081): with another one it takes no VL element.');
  const own = new Set(), part = [];
  toParts(d, ctx, [1, 2, 3]);
  for (const p of voiceParams) {
    if (p.kind === 'voice' || p.kind === 'element' || p.kind === 'vl' || !p.addr || own.has(p.key) || (p.kind === 'part150' && !d[p.offset]) || (host?.fixed && p.addr[0] === 8)) continue;
    own.add(p.key);
    const data = bytesOf(d, p), [h, , l] = p.addr;
    if (h === 8) toParts(d, ctx, data.map((_, i) => l + i));
    part.push(h === 8 ? xg(ctx, [8, d[ASSIGN], l], data) : h === 9 ? part9(ctx, [9, d[ASSIGN], l], data, host) : F.setMsg(ctx, p.addr, data));
  }
  const name = Array.from({ length: F.NAME_LEN }, (_, i) => F.setMsg(ctx, [0x10, 0, i], [d[NAME + i]]));
  const from = [0x1b, 0x1c].map((l) => F.setMsg(ctx, [9, d[ASSIGN], l], [d[PART9 + l]]));
  // an Internal memory from a file has its element's number and the element's controllers only: the board loads the rest itself
  const element = d[PARTIAL] ? [...from, ...F.singles(Array.from({ length: 0x33 }, (_, i) => ELEMENT + 0x0a + i), d, vl(ctx, d))] : [...from, elementMsg(d, ctx)];
  return [...(host?.fixed ? [] : [assignMsg(ctx, d[ASSIGN])]), ...choice(d, ctx, host), ...element, ...part, ...name, ...systemMessages(d, ctx)];
}
export const systemMessages = (d, ctx) => BOARD_SYSTEM.map((p) => F.setMsg(ctx, p.addr, [d[SYS + p.offset]]));
/** Only on a voice of its own banks the board takes an element; which one does not matter, all of it is replaced. */
function onBoard(voice) { if (!OWN_BANKS.includes(voice[PART + 1])) voice.set([33, 0, 0], PART + 1); return voice; }
/** Files hold the voice as the VL70-m's do, and the board's system. */
export const toSyx = (d, ctx) => [...F.voiceFile(d.slice(0, VOICE_SIZE), { ...ctx, data: null }), ...systemMessages(d, ctx)].flat();
export function apply(msgs, base = init()) {
  const own = msgs.filter(parseBoard), { data, count } = F.applyVoice(own, base.slice(0, VOICE_SIZE)), sys = F.applySystem(own, base.slice(SYS, SYS + F.SYSTEM_BYTES)), d = Uint8Array.from(base);
  d.set(onBoard(data)); d.set(sys.data, SYS);
  return { data: d, count: count + sys.count };
}

// ------------------------------------------------------------------ the page
const textField = (at, n, addr) => ({ length: n, changed: (d, before) => Array.from({ length: n }, (_, i) => i).filter((i) => d[at + i] !== before?.[at + i]).map((i) => [addr[0], addr[1], i, d[at + i]]) });
const NAME_FIELD = {
  length: F.NAME_LEN, label: 'Voice name', section: 'voice', help: '8 characters: what Store keeps, and what the unit\'s display shows.', get: F.voiceName, set: (d, n) => F.setName(d, n),
  send: (d, ctx, before) => textField(NAME, F.NAME_LEN, [0x10, 0]).changed(d, before).map(([h, m, l, v]) => F.setMsg(ctx, [h, m, l], [v])),
};
const ELEMENT_NAME = {
  length: 10, label: 'Element name', section: 'vlCtrl', card: 'Name', group: 'Name', help: '10 characters: letters, digits, signs and spaces.',
  get: (d) => F.vlName(d, ELEMENT), set: (d, n) => F.setVlName(d, n, ELEMENT), send: (d, ctx) => sendElement(d, ctx, 0, 10),
};
const pageObject = (name, host, board) => ({
  key: KEY, page: board, icon: '♪', label: `${board} voice`, size: SIZE, cols: 3, init, params: host.fixed ? forFixed(host) : PARAMS, sendParam: (p, v, d, ctx) => sendParam(p, v, d, ctx, host),
  sections: SECTIONS.map(([key, label]) => ({ key, label })), sectionLabel: 'Page',
  name: F.voiceName, setName: (d, n) => F.setName(d, n), nameField: [NAME_FIELD, ELEMENT_NAME],
  groupInfo: { 'Not on the unit\'s screens': { note: 'Kept by the board, without a screen.' } },
  note: (ctx) => {
    const d = ctx?.data?.[KEY], off = d && d[ASSIGN] >= PARTS;
    return `${off ? host.noPart : ''}${host.fixed ? `${host.setup}${NOT_CHECKED} ` : ''}Send only: the ${name} passes no answers of the board. After selecting a voice the page does not show its values; the first change of a VL element setting sends the page's whole element. Volume, pan and effect sends are ${host.where}.${host.fixed ? '' : ' With a PLG150-VL not checked: its manual has the same tables.'}`;
  },
  sendAll: { label: 'Send to the board', title: 'Send the part, the whole voice and the breath settings to what plays now (about 5 s); no memory is changed', memory: false, build: (d, ctx) => boardMessages(d, ctx, host) },
  toSyx, fromSyx: (msgs) => { const r = apply(msgs); return r.count ? r.data : null; },
  slots: {
    label: 'Voice', banks: F.BANK_NAMES.map((n, i) => [i, n]), count: (bank) => [128, 128, 6, 64][bank], slotLabel: (_b, i) => n3(i), name: F.voiceName,
    names: (bank) => (bank < 2 ? PRESETS[bank] : null), writable: (bank) => bank >= F.CUS,
    recall: (bank, slot, ctx) => {
      const d = (ctx.data ?? {})[KEY] ?? init();
      if (d[ASSIGN] >= PARTS) throw new Error('Select the part the board plays first (Part Assign).');
      d.set([33, bank, slot], PART + 1); if (ctx.data) ctx.data[KEY] = d;
      const h = held(ctx); h.element = null; toParts(d, ctx, [1, 2, 3]); h.g?.emit('object', KEY);
      return choice(d, ctx, host);
    },
    store: (bank, slot, ctx, d) => F.storeMessages(bank, slot, d.slice(0, VOICE_SIZE), { ...ctx, data: null }),
    note: () => 'Store keeps the page\'s voice in the board. A Custom memory keeps the whole VL element, an Internal one its number and controllers.',
  },
  toCommon: (d) => voiceToCommon(d.slice(0, VOICE_SIZE)),
  fromCommon: (c, base) => {
    const old = base?.length === SIZE ? base : init(), { data, report } = voiceFromCommon(c, old.slice(0, VOICE_SIZE)), d = Uint8Array.from(old);
    d.set(onBoard(data));
    return { data: d, report };
  },
});

/** One library item for the current voice and one for each memory of the board; `others` sorts the rest. */
function items(msgs) {
  const map = new Map(), add = (key, label, m, more = {}) => { if (!map.has(key)) map.set(key, { key, label, name: '', object: KEY, msgs: [], ...more }); map.get(key).msgs.push(m); };
  for (const m of msgs) {
    const [h, , l] = parseBoard(m).addr;
    if (h === 0x40) add(`plgvl-int-${l}`, `PLG100-VL Internal ${n3(l)}`, m, { bank: F.INT, slot: l });
    else if (h === 0x30 || h === 0x31) add(`plgvl-cus-${l}`, `PLG100-VL Custom ${n3(l)}`, m, { bank: F.CUS, slot: l });
    else add('plgvl', 'PLG100-VL voice', m);
  }
  return [...map.values()].map((i) => ({ ...i, name: F.voiceName(apply(i.msgs).data) }));
}

/** The definition of a unit with the board's page. The page shows while the box on the Connect page is ticked (def.wrapModule, registry.js). */
export function withPlgVl(def, name, host = XG_HOST(name)) {
  const board = host.fixed ? 'PLG150-VL' : 'PLG100-VL', parts = def.objects.find((o) => o.key === 'parts'), { recognise, libraryItems, gapAfter, isOwn } = def;
  const send = parts?.sendParam;
  if (parts) parts.sendParam = (p, v, d, ctx) => {
    const out = send(p, v, d, ctx), own = ctx?.data?.[KEY];
    if (own && own[ASSIGN] < PARTS && Math.floor(p.offset / HOST_PART) === own[ASSIGN]) fromParts(own, { data: { parts: d } });
    return out;
  };
  return Object.assign(def, {
    coverage: `${def.coverage} Also edits a ${host.fixed ? 'PLG150-VL plug-in board, from its manual' : 'PLG100-VL or PLG150-VL plug-in board'}: part, voices, VL element, memories.`,
    connectOptions: [...(def.connectOptions ?? []), { key: SETTING, label: `A ${host.fixed ? '' : 'PLG100-VL or '}PLG150-VL board is fitted`, default: false, help: `Adds the page ${board}. The ${name} does not tell over MIDI which boards it has.` }],
    recognise: (raw) => recognise(raw) || !!parseBoard(raw),
    isOwn: (raw) => isOwn(raw) || !!parseBoard(raw),
    gapAfter: (b, ctx) => {
      watch(b, ctx, host);
      const rest = gapAfter?.(b, ctx) ?? 0;
      if (b[0] !== 0xf0 || b[1] !== F.YAMAHA) return rest;
      if (b[3] === F.MODEL && (b[2] & 0xf0) === 0) return Math.max(rest, wire(b) + 150); // an element or a memory
      return (b[2] & 0xf0) === 0x10 && host.chooses(b, ctx?.data?.[KEY]?.[ASSIGN]) ? Math.max(rest, wire(b) + 100) : rest; // it loads the voice
    },
    libraryItems: (msgs) => { const own = msgs.filter(parseBoard); return [...libraryItems(msgs.filter((m) => !own.includes(m))), ...items(own)]; },
    objects: [...def.objects, pageObject(name, host, board)],
    wrapModule: (module) => ({
      ...module,
      async create(host) {
        const inst = await module.create(host), all = inst.pages, on = () => !!host.device.value[SETTING];
        const g = inst.context; held({ data: g.objectData }).g = g;
        let was = on();
        const off = [
          host.settings.on('device', () => { if (on() !== was) { was = on(); host.shell?.renderNav?.(); } }),
          g.on('object', (key) => { if (key === 'parts' && g.objectData[KEY]) fromParts(g.objectData[KEY], g.ctx); }),
        ];
        Object.defineProperty(inst, 'pages', { get: () => (on() ? all : all.filter((p) => p.key !== KEY)), enumerable: true, configurable: true });
        const destroy = inst.destroy;
        inst.destroy = () => { for (const f of off) f?.(); destroy(); };
        return inst;
      },
    }),
  });
}
