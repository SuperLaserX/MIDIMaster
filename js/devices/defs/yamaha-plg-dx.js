// The PLG150-DX and PLG100-DX plug-in boards as a page of the units that can carry them (MU100R, MU128, MU1000, SW1000XG), written from
// their manuals, whose tables are the same (docs/devices/yamaha-plg150dx.md). The voice is the DX7II's (yamaha-dx7ii.js) without its
// controller, bend mode and fractional scaling settings. Send only: the manuals give the boards no answers.
//
// Object data: 000-0CC the voice as the DX7II editor has it (VCED, operator switches, ACED); 0CD-0ED the board's values of the part
// (60 pp 00-20); 0EE velocity curve; 0EF the block a 32-voice dump goes to; 0F0 the part it plays (0-15, 7F off).

import dx7ii from './yamaha-dx7ii.js';
import * as D2 from './yamaha-dx7ii-data.js';
import { bulk, parseBulk, paramChange, parseParamChange } from './yamaha-dx-sysex.js';
import { vcedToVmem, vmemToVced, vmemName, VMEM_SIZE, VCED_SIZE, VOICE_SIZE, OPON } from './yamaha-dx-voice.js';
import { pickFiles } from '../../core/ui/dom.js';
import { sysexMessages } from '../../core/midi/smf.js';
import { YAMAHA, PARTS, OFF, NOT_CHECKED, wire, dev, partOptions, needPart, XG_HOST, withBoard } from './yamaha-plg-board.js';

export const KEY = 'plgdx', SETTING = 'plgDx', MODEL = 0x62, BANK = 35;
const DX = dx7ii.objects.find((o) => o.key === 'voice'), ACED = VOICE_SIZE;
export const PART = DX.size, PART_SIZE = 0x21, CURVE = PART + PART_SIZE, BLOCK = CURVE + 1, ASSIGN = BLOCK + 1, SIZE = ASSIGN + 1;
const two = (i) => String(i + 1).padStart(2, '0'), voice = (d) => d.slice(0, PART);
const dx = (ctx) => ({ ...ctx, channel: dev(ctx) }); // the DX7II's functions number their messages with ctx.channel

// ------------------------------------------------------------------ messages
const own = (ctx, addr, bytes) => [0xf0, YAMAHA, 0x10 | dev(ctx), MODEL, ...addr, ...bytes, 0xf7];
const XG = XG_HOST('unit');
export const assignMsg = XG.assign(2);
/** A changed value of the board itself: { at (its place in the page's data), value }, or null. */
export function parseOwn(raw) {
  if (raw?.length !== 9 || raw[0] !== 0xf0 || raw[1] !== YAMAHA || (raw[2] & 0xf0) !== 0x10 || raw[3] !== MODEL || raw[8] !== 0xf7) return null;
  const [h, m, l] = [raw[4], raw[5], raw[6]];
  const at = h === 0x60 && m < PARTS && l < PART_SIZE ? PART + l : h === 0 && m === 0 && l === 8 ? CURVE : h === 0 && m === 0 && l === 0x0e ? BLOCK : -1;
  return at < 0 ? null : { at, value: raw[7] };
}
const SIZES = { 0: VCED_SIZE, 5: 49, 6: 32 * D2.AMEM_SIZE, 9: 32 * VMEM_SIZE };
const dump = (raw, format) => { const b = parseBulk(raw); return !!b?.ok && SIZES[b.format] === b.data.length && (format === undefined || b.format === format); };
const dxChange = (raw) => { const c = parseParamChange(raw); return !!c && ((c.group === 0 && c.num < VOICE_SIZE) || (c.group === 6 && c.num < 0x4a)); };
export const isBoard = (raw) => dump(raw) || !!parseOwn(raw) || dxChange(raw);
/** What the board does not use stays at its start value. */
function settle(d) {
  for (let i = 0; i < 6; i++) d[ACED + i] = 0;
  return d;
}

// ------------------------------------------------------------------ parameters: the DX7II's that the board has, and its own
const list = (names, from = 0) => names.map((n, i) => [from + i, n]);
const plus = (v) => (v > 0 ? `+${v}` : String(v)), SIGNED = { bias: 64, min: -64, max: 63, format: plus };
const NOT_HERE = (p) => p.group === 'Controllers' || p.key === 'pbm' || /^op\d_scm$/.test(p.key);
const amsOp = (p) => Number(/^op(\d)_ams7$/.exec(p.key)?.[1] || 0), amsAt = (op) => (6 - op) * 21 + 14;
export const VOICE_PARAMS = DX.params.filter((p) => !NOT_HERE(p)).map((p) => {
  if (/^op\d_ams$/.test(p.key)) return { ...p, hidden: true, after: undefined }; // the DX7's 0-3: set with the DX7II's 0-7 below
  if (amsOp(p)) return { ...p, help: 'Amplitude modulation sensitivity.' };
  if (p.key === 'pbr') return { ...p, dynamic: undefined };
  return /^op\d_(bp|ld|rd|lc|rc|tl)$/.test(p.key) ? { ...p, dynamic: undefined } : p;
}).map((p) => Object.fromEntries(Object.entries(p).filter(([, v]) => v !== undefined)));
const q = (key, label, group, offset, more) => ({ key, label, section: 'board', group, offset, size: 1, min: 0, max: 127, ...more });
const at = (o) => PART + o, STEP = { max: 12 };
const PORTA = [['retain', 'follow'], ['fingered', 'full time']];
export const BOARD_PARAMS = [
  q('assign', 'Part Assign', 'Board', ASSIGN, { control: 'list', relayout: true, options: partOptions, help: 'The part the board plays. On the unit: UTIL, PLUGIN, the board, PartAssign.' }),
  q('curve', 'Velocity Curve', 'Board', CURVE, { max: 6, options: list(['DX7', 'normal', 'soft 1', 'soft 2', 'easy', 'wide', 'hard']) }),
  q('block', 'Bulk Block', 'Board', BLOCK, { max: 1, options: list(['1-32', '33-64']), help: 'The User voices a 32-voice dump from another program replaces. Store sets it by itself.' }),
  q('rcv', 'Receive DX SysEx', 'Board', at(0x20), { max: 1, options: list(['off', 'on']), control: 'switch', help: 'Off: the board takes no voice from this page.' }),
  q('fb', 'Feedback', 'More or less than the voice', at(0x1b), { bias: 64, min: -7, max: 7, format: plus }),
  ...['Carrier', 'Modulator'].flatMap((n, k) => [1, 2, 3, 4, 5, 6].map((op) => q(`${k ? 'mod' : 'car'}${op}`, `${n} ${op} Level`, 'More or less than the voice', at((k ? 0x12 : 0x0a) + op), { ...SIGNED, help: `Works when operator ${op} is a ${n.toLowerCase()} in the voice's algorithm.` }))),
  q('ac4', 'AC4 Controller', 'Controller AC4', at(0), { max: 6, options: list(['off', 'Modulation Wheel', 'Breath', 'Foot Controller', 'Expression', 'Aftertouch', 'Pitch Bend']) }),
  q('ac4p', 'AC4 moves', 'Controller AC4', at(1), { max: 1, options: list(['nothing', 'EG Bias']), help: 'EG Bias moves the operators that have an Ams.' }),
  q('ac4d', 'AC4 Depth', 'Controller AC4', at(5), SIGNED),
  q('ppm', 'Portamento Mode', 'Part', at(0x1c), { max: 1, dynamic: (d) => ({ options: list(PORTA[d[ACED + 15] & 1]) }), help: 'A User voice brings its own; this replaces it until the next voice.' }),
  q('pps', 'Portamento Step', 'Part', at(0x1d), STEP), q('pbstep', 'Pitch Bend Step', 'Part', at(0x1e), STEP),
];
export const PARAMS = [...BOARD_PARAMS, ...VOICE_PARAMS];

export function init() {
  const d = new Uint8Array(SIZE);
  d.set(DX.init());
  d.fill(64, at(5), at(9)); d.fill(64, at(0x0b), at(0x1c)); d[at(0x1c)] = 1; d[at(0x20)] = 1; d[CURVE] = 1;
  return settle(d);
}
export function sendParam(p, v, d, ctx) {
  if (p.offset === ASSIGN) return assignMsg(ctx, d[ASSIGN]);
  if (p.offset >= CURVE) return own(ctx, [0, 0, p.offset === CURVE ? 8 : 0x0e], [d[p.offset]]);
  if (p.offset >= PART) return d[ASSIGN] < PARTS ? own(ctx, [0x60, d[ASSIGN], p.offset - PART], [d[p.offset]]) : null;
  const out = DX.sendParam(p, v, d, dx(ctx)), op = amsOp(p);
  if (!op) return out;
  d[amsAt(op)] = Math.min(3, d[p.offset]); // both sensitivities, the DX7II's last
  return [paramChange(dev(ctx), 0, amsAt(op), d[amsAt(op)]), out];
}
export const systemMessages = (d, ctx) => [own(ctx, [0, 0, 8], [d[CURVE]]), own(ctx, [0, 0, 0x0e], [d[BLOCK]])];
const partMessages = (d, ctx) => BOARD_PARAMS.filter((p) => p.offset >= PART && p.offset < CURVE).map((p) => own(ctx, [0x60, d[ASSIGN] < PARTS ? d[ASSIGN] : 0, p.offset - PART], [d[p.offset]]));
/** The whole page to the board. It takes a voice only while the part plays one of its User voices: the part gets one first. */
export function boardMessages(d, ctx, host = XG) {
  needPart(d[ASSIGN]);
  return [...(host.fixed ? [] : [assignMsg(ctx, d[ASSIGN])]), ...(host.bankOf(ctx, d[ASSIGN]) === BANK ? [] : host.choose(ctx, d[ASSIGN], [BANK, 0, 0])), ...systemMessages(d, ctx), ...DX.sendAll.build(voice(d), dx(ctx)), ...partMessages(d, ctx)];
}
export const toSyx = (d, ctx) => [...DX.toSyx(voice(d), dx(ctx)), ...partMessages(d, ctx), ...systemMessages(d, ctx)].flat();
export function apply(msgs, base = init()) {
  const d = Uint8Array.from(base), v = DX.fromSyx(msgs);
  let count = 0;
  if (v) { d.set(v); count++; if (!msgs.some((m) => dump(m, 5))) d.set(D2.acedFromVoice(v), ACED); }
  for (const x of msgs.map(parseOwn).filter(Boolean)) { d[x.at] = x.value; count++; }
  return { data: settle(d), count };
}

// ------------------------------------------------------------------ the 64 User voices: the board takes 32 at once and gives none back
const vmemKey = (b) => `plgdxVoices${b}`, amemKey = (b) => `plgdxMore${b}`;
const held = (ctx, b) => ctx?.data?.[vmemKey(b)] ?? null;
const cut = (bytes, i, n) => bytes.subarray(i * n, (i + 1) * n);
/** 32 voices of a file into the page's copy of block b, with their additional data or what the voices give of it. */
export function openBank(data, b, msgs) {
  const k = msgs.findIndex((m) => dump(m, 9));
  if (k < 0) return false;
  const vmem = Uint8Array.from(parseBulk(msgs[k]).data), am = [msgs[k - 1], msgs[k + 1]].find((m) => dump(m, 6));
  data[vmemKey(b)] = vmem;
  data[amemKey(b)] = am ? Uint8Array.from(parseBulk(am).data) : Uint8Array.from(Array.from({ length: 32 }, (_, i) => Array.from(D2.packAced(D2.acedFromVoice(vmemToVced(cut(vmem, i, VMEM_SIZE)))))).flat());
  return true;
}
export const bankMessages = (ctx, b, d) => [own(ctx, [0, 0, 0x0e], [b]), bulk(dev(ctx), 6, ctx.data[amemKey(b)]), bulk(dev(ctx), 9, ctx.data[vmemKey(b)]), ...(d && d[BLOCK] !== b ? [own(ctx, [0, 0, 0x0e], [d[BLOCK]])] : [])];
const BLOCKS = [[0, 'User 1-32'], [1, 'User 33-64']];
const askBlock = async (api, title) => { const r = await api.form(title, [{ key: 'b', label: 'Voices', type: 'select', value: '0', options: BLOCKS.map(([b, n]) => [String(b), n]) }]); return r ? Number(r.b) : null; };
const again = (api) => api.setData(Uint8Array.from(api.data));
const ACTIONS = [
  { label: 'Init', title: 'A start voice (not sent until you change something or press Send)', run: (api) => { const d = Uint8Array.from(api.data); d.set(DX.init()); api.setData(settle(d)); } },
  {
    label: 'Open 32 voices...', title: 'Open a 32-voice .syx file of a DX7 or DX7II as the page\'s copy of 32 User voices; nothing is sent',
    run: async (api) => {
      const files = await pickFiles('.syx,.mid', false);
      if (!files?.length) return;
      const msgs = sysexMessages(new Uint8Array(await files[0].arrayBuffer()));
      if (!msgs.some((m) => dump(m, 9))) { api.toast('No 32-voice dump in that file.', 'warn'); return; }
      const b = await askBlock(api, 'Open 32 voices');
      if (b === null) return;
      openBank(api.g.objectData, b, msgs);
      again(api);
    },
  },
  {
    label: 'Send 32 voices', title: 'Send the page\'s copy: replaces 32 User voices of the board',
    run: async (api) => {
      const b = await askBlock(api, 'Send 32 voices');
      if (b === null) return;
      if (!held(api.ctx, b)) { api.toast('Open a 32-voice file first.', 'warn'); return; }
      if (!(await api.confirm('Send 32 voices', `Replace the voices ${BLOCKS[b][1]} of the board?`, 'Send', true))) return;
      for (const m of bankMessages(api.ctx, b, api.data)) api.send(m);
    },
  },
];

// ------------------------------------------------------------------ the page
const GROUPS = new Set(PARAMS.map((p) => p.group));
const pageObject = (host) => ({
  key: KEY, page: 'PLG-DX', icon: '◆', label: 'PLG150-DX voice', size: SIZE, cols: 2, init, params: host.fixed ? PARAMS.map((p) => (p.key === 'assign' ? { ...p, options: host.parts, help: host.partHelp } : p)) : PARAMS,
  sendParam: (p, v, d, ctx) => (p.key === 'assign' && host.fixed ? null : sendParam(p, v, d, ctx)),
  sections: [{ key: 'board', label: 'Board and part' }, ...DX.sections], sectionLabel: 'Page',
  layout: [...['Board', 'Part', 'More or less than the voice', 'Controller AC4'].map((group) => ({ group })), ...DX.layout.filter((l) => GROUPS.has(l.group))],
  groupInfo: { ...Object.fromEntries(Object.entries(DX.groupInfo).filter(([g]) => GROUPS.has(g))), 'More or less than the voice': { note: 'Added to the settings of each voice this part plays.' } },
  galleries: DX.galleries, name: DX.name, setName: DX.setName,
  nameField: { ...DX.nameField, section: 'voice', send: (d, ctx, before) => DX.nameField.send(d, dx(ctx), before) },
  note: (ctx) => `${ctx?.data?.[KEY]?.[ASSIGN] >= PARTS ? host.noPart : ''}${host.setup ?? ''}${NOT_CHECKED} Send only: the board's settings cannot be read over MIDI. Only its User voices can be edited; its preset voices are ${host.where} (banks 67, 83 and 99).`,
  sendAll: { label: 'Send to the board', title: 'Send the part, the whole voice and the board\'s settings to what plays now; no memory is changed', memory: false, build: (d, ctx) => boardMessages(d, ctx, host) },
  toSyx, fromSyx: (msgs) => { const r = apply(msgs); return r.count ? r.data : null; },
  actions: ACTIONS,
  slots: {
    label: 'User voices', banks: BLOCKS, count: 32, slotLabel: (b, i) => two(32 * b + i), name: DX.name,
    names: (b, ctx) => { const v = held(ctx, b); return v ? Array.from({ length: 32 }, (_, i) => vmemName(cut(v, i, VMEM_SIZE))) : null; },
    scannable: () => false, writable: (b, ctx) => !!held(ctx, b),
    recall: (b, i, ctx) => { const part = ctx.data?.[KEY]?.[ASSIGN] ?? 0; needPart(part); return host.choose(ctx, part, [BANK, 0, 32 * b + i]); },
    fetch: async (api, b, i) => {
      const v = held(api.ctx, b);
      if (!v) throw new Error('Open a 32-voice file first: the board\'s own voices cannot be read.');
      const d = Uint8Array.from(api.data ?? init());
      d.set(vmemToVced(cut(v, i, VMEM_SIZE))); d.set(D2.unpackAmem(cut(api.ctx.data[amemKey(b)], i, D2.AMEM_SIZE)), ACED);
      return settle(d);
    },
    store: (b, i, ctx, d) => {
      held(ctx, b).set(vcedToVmem(d), i * VMEM_SIZE);
      ctx.data[amemKey(b)].set(D2.packAced(d.subarray(ACED, PART)), i * D2.AMEM_SIZE);
      return bankMessages(ctx, b, d);
    },
    note: (b, ctx) => (held(ctx, b) ? 'Names and Edit come from the page\'s copy. Store puts the voice into the copy and sends all 32 voices: the board takes them only together.'
      : 'The board takes User voices 32 at once and cannot be read. To store, open a 32-voice file first (Open 32 voices).'),
  },
  toCommon: (d) => DX.toCommon(voice(d)),
  fromCommon: (c, base) => {
    const old = base?.length === SIZE ? base : init(), r = DX.fromCommon(c, voice(old)), d = Uint8Array.from(old);
    d.set(r.data);
    return { ...r, data: settle(d) };
  },
});

/** The board's messages sorted: voices as the DX7II editor takes them apart, the board's settings with a single voice. */
function items(msgs) {
  const dumps = msgs.filter((m) => dump(m)), rest = msgs.filter((m) => !dump(m));
  const out = dx7ii.libraryItems(dumps).map((x) => ({ key: `plgdx-${x.key}`, label: x.label.replace(/^Voice /, 'PLG-DX voice '), name: x.name, object: x.object === 'voice' ? KEY : null, msgs: x.msgs }));
  if (rest.length) { if (out.length === 1) out[0].msgs = [...out[0].msgs, ...rest]; else out.push({ key: 'plgdx', label: 'PLG-DX settings', name: '', object: rest.some(parseOwn) ? KEY : null, msgs: rest }); }
  return out;
}
/** The definition of a unit with the board's page. */
export const withPlgDx = (def, name, host = XG_HOST(name)) => withBoard(def, {
  setting: SETTING, label: 'A PLG150-DX or PLG100-DX board is fitted', help: `Adds the page PLG-DX. The ${name} does not tell over MIDI which boards it has.`,
  coverage: 'Also edits a PLG150-DX or PLG100-DX plug-in board, from their manuals: part, voices, 64 User voices.',
  isBoard, items, objects: [pageObject(host)],
  gap: (b, ctx) => {
    if (b[0] !== 0xf0 || b[1] !== YAMAHA) return 0;
    if (dump(b)) return wire(b) + 150;
    if (b[3] === MODEL || dxChange(b)) return wire(b) + 10;
    return host.chooses(b, ctx?.data?.[KEY]?.[ASSIGN]) ? wire(b) + 100 : 0; // it loads a voice
  },
});
