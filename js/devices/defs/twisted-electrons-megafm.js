// Twisted Electrons MEGAfm (firmware 5.0 to 5.3): two YM2612 chips, 600 presets without names. Its presets and
// messages: -megafm-data.js; its controls: -megafm-params.js; docs/devices/twisted-electrons-megafm.md.
//
// Over MIDI the sound playing is read, changed and sent whole; a stored preset is read by playing it. No message stores
// a preset: the unit takes half a bank (50 presets) from its receive mode (switched on with PRESET UP held).

import { ask, inTurn } from './black-corporation-kx.js';
import { eg4Graph } from './yamaha-dx4.js';
import { algorithmCard, algorithmGallery } from './yamaha-dx-draw.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import * as M from './twisted-electrons-megafm-data.js';
import * as P from './twisted-electrons-megafm-params.js';
import { ALGORITHMS, toCommon, fromCommon } from './twisted-electrons-megafm-translate.js';
import { simulate } from './twisted-electrons-megafm-sim.js';

const { AT, OPS } = M;
const pp = (n) => String(n).padStart(2, '0');
const ch = (ctx) => (ctx?.channel ?? 0) & 15;
const u8 = (m) => Uint8Array.from(m);

// ------------------------------------------------------------------ what the unit sends by itself
// `cc`: the last controller it sent. It passes over a controller equal to that one, so a change whose last byte is the
// same goes as a sysex message.
const heard = { g: null, off: null, cc: null, part: [], quiet: false };
function follow(g) {
  if (heard.g === g) return;
  heard.off?.(); Object.assign(heard, { g, off: null, cc: null, part: [] });
  if (!g.transport?.on) return;
  let drawn = null;
  const show = () => { drawn ??= setTimeout(() => { drawn = null; g.emit?.('object', 'sound'); g.emit?.('object', 'global'); }, 80); };
  const offs = [
    g.transport.on('midi', (raw) => {
      if ((raw[0] & 0xf0) !== 0xb0 || (raw[0] & 15) !== ch(g.ctx)) return;
      if (g.objectData?.global?.[M.SETTING.get('thru').at]) return; // it passes on what it gets
      heard.cc = [raw[1], raw[2]];
      const p = heard.part;
      if (raw[1] === 99) { heard.part = [raw[2]]; return; }
      if (p.length !== [98, 6, 38].indexOf(raw[1]) + 1 || !p.length) return;
      p.push(raw[2]);
      if (p.length < 4) return;
      heard.part = [];
      take(g, (p[0] << 7) | p[1], (p[2] << 7) | p[3]);
      show();
    }),
    g.transport.on('sysex', (raw) => {
      if (g.client?.hold || heard.quiet) return; // the presets are being read one after the other
      const m = M.parse(raw), d = g.objectData?.sound;
      if (!m || !d || (m.cmd !== M.CMD.dump && m.cmd !== M.CMD.seqDump)) return;
      if (m.kind === 'seq') M.putSeq(d, m.seq); else { d.set(M.soundOf(m, d)); if (g.objectData.global) M.applySettings(g.objectData.global, m.entries); }
      show();
    }),
  ];
  heard.off = () => { offs.forEach((f) => f?.()); clearTimeout(drawn); };
}
/** One value from the unit's panel. */
function take(g, n, v) {
  const s = M.SETTINGS.find((x) => x.n === n), global = g.objectData?.global;
  if (s) { if (global) M.applySettings(global, [[n, n === 207 ? (v ? 0 : 1) : v]]); return; } // the panel sends the fat range turned round
  if (g.objectData?.sound) M.applyEntry(g.objectData.sound, n, v);
}

// ------------------------------------------------------------------ messages
/** One value: as controllers, or as sysex where the unit would pass over the controllers. */
function change(n, v, ctx, d) {
  const last = heard.cc;
  if (last && last[0] === 38 && last[1] === (v & 0x7f) && d && ctx?.loaded?.has?.('sound')) return [u8([...M.HEAD, M.CMD.load, ...seqPart(d), n >> 7, n & 127, v >> 7, v & 127, 0xf7])];
  return M.nrpn(n, v, ch(ctx));
}
const seqPart = (d) => Array.from(M.seqMessage(d).slice(5, -1));
const PER = 12;
/** The whole sound in short messages: the unit's MIDI buffer holds 64 bytes, and it can be busy for 20 ms at a time. */
export function soundMessages(d) {
  const e = M.soundEntries(d), out = [];
  for (let i = 0; i < e.length; i += PER) out.push(u8([...M.HEAD, M.CMD.load, 1, d[AT.seq] >> 7, d[AT.seq] & 127, ...e.slice(i, i + PER).flatMap(([n, v]) => [n >> 7, n & 127, v >> 7, v & 127]), 0xf7]));
  return [...out, M.seqMessage(d)];
}
const request = (ctx) => M.nrpn(10, 1, ch(ctx));
/** Play a preset, 0 to 599: as sysex, which the unit never passes over. Its own sequence replaces the one step sent here. */
const recall = (n) => u8([...M.HEAD, M.CMD.load, 1, 0, 127, 0, 20, n >> 7, n & 127, 0xf7]);
const dumpOf = (raw) => { const m = M.parse(raw); return m?.kind === 'dump' ? m : null; };
/** Ask with controllers and take the dump that comes. */
async function askDump(g, msgs, timeout = 1500) {
  follow(g);
  // the unit would pass over a request that ends as its last message did
  const last = heard.cc, end = msgs.at(-1);
  if (msgs.length > 1 && last?.[0] === 38 && last[1] === end[2]) end[2] ^= 2;
  await inTurn(g, msgs.slice(0, -1));
  try { return await ask(g, end, dumpOf, timeout); } catch (err) {
    if (err?.cancelled) throw err;
    throw new Error('The MEGAfm did not answer. Check its MIDI channel and that the firmware is 5.0 or later.');
  }
}

// ------------------------------------------------------------------ the sound playing
const opLevel = (d, op) => (d[OPS[op - 1].at + 2] >> 1) / 127;
const ALG_NOTE = 'How the operators connect: those on the output line are heard, the others change the operator below them. Operator 1 has the feedback.';
const groupInfo = {
  Algorithm: { wide: true, note: ALG_NOTE, draw: ({ data }) => algorithmCard({ algorithms: ALGORITHMS, current: data[42] >> 5, level: (op) => opLevel(data, op) }) },
  Sequence: { note: 'Each step plays its distance in semitones from the key, or a rest. Used in the Sequence 1 and 2 arpeggiator modes.', steps: { end: 'Steps' } },
  Arpeggiator: { note: 'While a MIDI clock runs, the rate is a note length (Settings, MIDI clock).' },
};
for (const [i, { at }] of OPS.entries()) {
  groupInfo[`OP${i + 1} Envelope`] = { envelope: false, draw: ({ data: d }) => eg4Graph({ ar: 31 - (d[at + 4] >> 3), d1r: 31 - (d[at + 5] >> 3), d1l: d[at + 7] >> 4, d2r: 31 - (d[at + 6] >> 3), rr: 15 - (d[at + 8] >> 4) },
    `Attack ${d[at + 4] >> 3}  Decay ${d[at + 5] >> 3}  Sustain ${d[at + 7] >> 4}  Rate ${d[at + 6] >> 3}  Release ${d[at + 8] >> 4}`) };
}
const bankName = new Map(M.BANKS.map((b, i) => [i, b]));
const placeName = (b, i) => `${bankName.get(b)} ${pp(i)}`;
const played = (m, base) => M.soundOf(m, base);

const RECEIVE = 'Switch the MEGAfm off, hold PRESET UP and switch it on: the display shows rA. Press the button of the bank (press it again for the second half, rb), then PRESET UP once more: rE.';
const DANGER = 'Stop every MIDI clock and other sender first: anything else that arrives now empties the half bank. Keep the power on until the unit restarts, up to a minute.';

const soundObj = {
  key: 'sound', page: 'Sound', icon: '◆', label: 'Sound', size: M.SOUND_SIZE, init: M.initSound, params: P.SOUND, sections: P.SECTIONS, layout: P.LAYOUT, groupInfo, cols: 3,
  name: () => '', needs: 'cc',
  galleries: [algorithmGallery({ algorithms: ALGORITHMS, param: 'algorithm', level: opLevel, note: `${ALG_NOTE} Shading: the operator levels.` })],
  note: 'Changes play at once. To keep the sound: press both PRESET buttons on the unit, select the number and wait, or use Store.',
  fetch: async ({ g, ctx, data }) => { const m = await askDump(g, request(ctx)); if (g.objectData?.global) M.applySettings(g.objectData.global, m.entries); return played(m, data); },
  sendParam: (p, v, d, ctx) => (p.seq ? M.seqMessage(d) : change(p.nrpn, p.value ? p.value(d) : p.offset === undefined ? v : d[p.offset], ctx, d)),
  sendAll: { label: 'Send to the sound playing', title: 'The whole sound; nothing is stored', needs: 'sysex', memory: false, build: soundMessages },
  toSyx: (d) => M.loadMessage(d),
  fromSyx: (msgs) => { for (const r of msgs) { const m = M.parse(r); if (m?.kind === 'load' || m?.kind === 'dump') return M.soundOf(m); if (m?.kind === 'half') return M.fromRaw(M.rawAt(M.decodeHalf(r), 0)); } return null; },
  actions: [{ label: 'Init', title: 'A plain sound: operator 4 alone', needs: 'sysex', run: (api) => { const d = M.initSound(); api.setData(d); api.send(soundMessages(d)); } }],
  slots: {
    label: 'Presets', banks: M.BANKS.map((b, i) => [i, b]), count: M.PER_BANK, slotLabel: (_b, i) => pp(i), writable: () => true, scannable: () => false, needs: 'reply', recallNeeds: 'sysex', storeNeeds: 'sysex',
    note: () => 'The presets have no names. Edit plays the preset and reads it. Store sends half a bank: read it first on the Half bank page.',
    recall: (b, i) => recall(b * M.PER_BANK + i),
    fetch: async ({ g, ctx }, b, i) => M.asStored(played(await askDump(g, [recall(b * M.PER_BANK + i)]))),
    store: (b, i, ctx, d) => {
      const mem = halfFor(ctx, b, i);
      if (!mem) throw new Error(`First read ${halfName(halfOf(b, i))} on the Half bank page: Store sends it whole, with this sound in it.`);
      const next = Uint8Array.from(mem), raw = M.rawAt(next, i % M.HALF);
      raw.set(M.toRaw(d, raw));
      const out = M.encodeHalf(next);
      mem.set(next);
      return out;
    },
    storeQuestion: (b, i) => `Store in ${placeName(b, i)}: the editor sends ${halfName(halfOf(b, i))} with this sound in it. ${RECEIVE} ${DANGER} Then confirm here.`,
  },
  generator: { exclude: (p) => p.key === 'volume' || p.key === 'fine' || p.key.endsWith('ratio') },
  toCommon, fromCommon,
};

// ------------------------------------------------------------------ half a bank
const halfOf = (b, i) => b * 2 + (i >= M.HALF ? 1 : 0);
const halfName = (h) => `${bankName.get(h >> 1)} ${h & 1 ? '50 to 99' : '00 to 49'}`;
const chosen = { half: 0 };
const readHalf = new WeakMap(); // the bytes of a half bank -> which one it is
const halfFor = (ctx, b, i) => { const mem = ctx?.data?.half; return mem?.length === M.HALF_BYTES && ctx.loaded?.has('half') && readHalf.get(ctx.data) === halfOf(b, i) ? mem : null; };

async function fetchHalf({ g, ctx, toast }) {
  const h = chosen.half, mem = M.initHalf();
  const before = played(await askDump(g, request(ctx)));
  toast?.(`Reading ${halfName(h)}: the MEGAfm plays each preset once (20 s).`, 'info', 6000);
  heard.quiet = true;
  try {
    for (let i = 0; i < M.HALF; i++) {
      if (g.destroyed) throw new Error('The connection closed.');
      mem.set(M.toRaw(played(await askDump(g, [recall(h * M.HALF + i)]))), i * M.PRESET_BYTES);
    }
  } finally { heard.quiet = false; }
  await inTurn(g, soundMessages(before));
  if (g.objectData) readHalf.set(g.objectData, h);
  return mem;
}
const HALF_PARAMS = Array.from({ length: M.HALF }, (_, i) => {
  const at = i * M.PRESET_BYTES;
  return [
    { key: `alg${i}`, label: 'Algorithm', group: 'Presets', offset: at + 30, bits: 3, min: 0, max: 7, readOnly: true, format: (v) => String(v + 1) },
    { key: `mode${i}`, label: 'Voice mode', group: 'Presets', offset: at + 39, min: 0, max: 5, readOnly: true, options: P.VOICE_MODES.map((n, v) => [v, n]), get: (d) => Math.min(5, d[at + 39] & 7), set: () => {} },
    { key: `vol${i}`, label: 'Volume', group: 'Presets', offset: at + 77, min: 0, max: 255, readOnly: true, format: (v) => (v > 0 && v <= 128 ? String((128 - v) >> 1) : 'not valid') },
  ];
}).flat();
const HALF_FAMILY = 'twisted-electrons-megafm-half';
const halfObj = {
  key: 'half', page: 'Half bank', icon: '▤', label: 'Half bank', size: M.HALF_BYTES, init: M.initHalf, params: HALF_PARAMS, cols: 1, notLive: true, fetchOnOpen: false, name: () => '', needs: 'sysex',
  layout: [{ group: 'Presets', wide: true, rows: Array.from({ length: M.HALF }, (_, i) => ({ label: pp(i), keys: [`alg${i}`, `mode${i}`, `vol${i}`] })) }],
  groupInfo: { Presets: { note: 'The numbers count from the start of the half.' } },
  target: { label: 'Presets', title: 'The half bank that Get reads', options: () => Array.from({ length: 12 }, (_, h) => [h, halfName(h)]), value: () => chosen.half, set: (v) => { chosen.half = Number(v); } },
  note: (ctx) => { const h = ctx?.loaded?.has('half') ? readHalf.get(ctx.data) : undefined; return `${h === undefined ? '' : `Held: ${halfName(h)}. `}Fifty presets, the most the unit takes at a time. Get plays each one and reads it. Edit and store the presets on the Sound page.`; },
  fetch: fetchHalf,
  receive: (raw, _d, ctx) => { if (!M.isHalf(raw)) return null; readHalf.delete(ctx?.data); return M.decodeHalf(raw); },
  sendAll: { label: 'Send to the MEGAfm...', title: 'Fifty presets, into the half bank selected on the unit', needs: 'sysex', build: (d) => M.encodeHalf(d),
    question: () => `This replaces fifty presets. ${RECEIVE} ${DANGER} Then confirm here.` },
  toSyx: (d) => M.encodeHalf(d),
  fromSyx: (msgs) => { for (const m of msgs) if (M.isHalf(m)) return M.decodeHalf(m); return null; },
  generator: false,
  toCommon: (d) => ({ model: COMMON_MODEL, kind: 'bank', name: 'MEGAfm half bank (50 presets)', extra: { family: HALF_FAMILY, model: HALF_FAMILY, half: toBase64(d), match: hashBytes(d) } }),
  fromCommon: (c, base) => {
    const r = emptyReport();
    if (c?.extra?.family === HALF_FAMILY && c.extra.half) { r.mapped.push('all fifty presets (a MEGAfm half bank)'); return { data: fromBase64(c.extra.half).slice(0, M.HALF_BYTES), report: r }; }
    const d = base?.length === M.HALF_BYTES ? Uint8Array.from(base) : M.initHalf();
    if (c?.kind !== 'patch') { r.dropped.push('a bank of another model'); return { data: d, report: r }; }
    const p = fromCommon(c);
    d.set(M.toRaw(p.data), 0);
    return { data: d, report: tidy({ ...p.report, mapped: ['the first preset', ...p.report.mapped] }) };
  },
};

// ------------------------------------------------------------------ the settings
const fatAt = M.SETTING.get('fatMode').at;
/** The tool mode's answer: note-offs on channel 16, the last one for item 20. */
function readTool(g, timeout = 1500) {
  return new Promise((resolve, reject) => {
    const got = new Map();
    let off = null;
    const timer = setTimeout(() => { off?.(); reject(new Error('The MEGAfm did not answer. Check the connection from its MIDI OUT.')); }, timeout);
    off = g.transport.on('midi', (raw) => {
      if (raw[0] !== 0x8f || raw.length < 3) return;
      got.set(raw[1], raw[2]);
      if (raw[1] !== M.TOOL_ITEMS - 1) return;
      clearTimeout(timer); off?.();
      if (got.get(0) === 3 && got.has(15)) resolve(got); else reject(new Error('The answer is not a MEGAfm\'s.'));
    });
    inTurn(g, M.HANDSHAKE).catch((err) => { clearTimeout(timer); off?.(); reject(err); });
  });
}
async function readToolSettings(api) {
  const { g } = api;
  if (ch(g.ctx) === 15 && !(await api.confirm('Read the channel and bend range', 'If the MEGAfm listens on channel 16, this moves its operator 2 multiple. Read all the same?'))) return;
  let fat = null;
  try { fat = M.applySettings(M.initSettings(), (await askDump(g, request(g.ctx))).entries)[fatAt]; } catch (err) { if (err?.cancelled) throw err; } // another channel: the answer below names it
  const got = await readTool(g);
  const d = Uint8Array.from(api.data);
  for (const s of M.SETTINGS) if (s.cc) d[s.at] = got.get(s.cc) ?? s.def;
  d[M.VERSION_AT] = got.get(82) || 0; d[M.VERSION_AT + 1] = got.get(83) || 0;
  if (fat !== null) { d[fatAt] = fat; if (got.get(19) !== fat) await inTurn(g, M.nrpn(207, fat, ch(g.ctx))); } // a second handshake switches it on
  api.setData(d);
  const channel = d[M.SETTING.get('channel').at];
  if (channel - 1 !== ch(g.ctx)) api.toast(`The MEGAfm listens on MIDI channel ${channel}. Select it in the editor.`, 'warn', 10000);
  else if (d[M.VERSION_AT] < 5) api.toast(`This MEGAfm has firmware ${d[M.VERSION_AT]}.${d[M.VERSION_AT + 1]}. The editor needs 5.0 or later.`, 'warn', 12000);
}
function sendSetting(p, _v, d, ctx) {
  const s = M.SETTING.get(p.setting);
  if (s.n) return M.nrpn(s.n, d[s.at], ch(ctx));
  const channel = s.key === 'channel' ? d[s.at] - 1 : ch(ctx);
  return [...M.HANDSHAKE, [0xbf, s.cc, d[s.at]], ...M.nrpn(207, d[fatAt], channel)]; // the handshake can switch the fat range on
}
const globalObj = {
  key: 'global', page: 'Settings', icon: '⚙', label: 'Settings', size: M.SETTINGS_SIZE, init: M.initSettings, params: P.SETTINGS, layout: P.SETTINGS_LAYOUT, cols: 3, name: () => '', needs: 'cc',
  fetch: async ({ g, ctx, data }) => M.applySettings(Uint8Array.from(data), (await askDump(g, request(ctx))).entries),
  note: (ctx) => { const d = ctx?.data?.global; return `${d?.[M.VERSION_AT] ? `Firmware ${d[M.VERSION_AT]}.${d[M.VERSION_AT + 1]}. ` : ''}The unit keeps each change at once.`; },
  groupInfo: {
    MIDI: { note: 'Read channel and bend range shows three more settings here. It opens the unit\'s tool mode: until the unit is switched off, controllers 1 to 20 on channel 16 change its settings.' },
    'MIDI clock': { note: 'On: the rate is a note length while a clock runs.' },
    Playing: { note: 'Also on the unit: switch it on with VOICE MODE held. Read channel and bend range shows two more settings here.' },
  },
  sendParam: sendSetting,
  sendAll: { label: 'Send', title: 'Every setting read from the unit, except its MIDI channel', needs: 'cc', build: (d, ctx) => [
    ...M.SETTINGS.filter((s) => s.n && s.key !== 'fatMode').flatMap((s) => M.nrpn(s.n, d[s.at], ch(ctx))),
    ...(d[M.VERSION_AT] && ch(ctx) !== 15 ? [...M.HANDSHAKE, ...M.SETTINGS.filter((s) => s.cc && s.key !== 'channel').map((s) => [0xbf, s.cc, d[s.at]])] : []),
    ...M.nrpn(207, d[fatAt], ch(ctx))] },
  actions: [{ label: 'Read channel and bend range', title: 'The five settings and the firmware version that only the tool mode tells', needs: 'reply', run: readToolSettings }],
};

// ------------------------------------------------------------------ files and dumps
function libraryItems(msgs) {
  const halves = msgs.filter((m) => M.isHalf(m));
  const both = halves.length === 2;
  return msgs.flatMap((raw, k) => {
    const m = M.parse(raw);
    if (m?.kind === 'load' || m?.kind === 'dump') {
      const d = M.soundOf(m), out = [{ key: `${k}:sound`, label: 'Sound', name: '', object: 'sound', data: d, msgs: soundMessages(d) }];
      if (m.entries.some(([n]) => n === 200)) out.push({ key: `${k}:settings`, label: 'Settings', name: '', object: 'global', data: M.applySettings(M.initSettings(), m.entries), msgs: [] });
      return out;
    }
    if (m?.kind !== 'half') return [];
    const mem = M.decodeHalf(raw), second = both && halves.indexOf(raw) === 1;
    return [{ key: `${k}:half`, label: both ? `Half bank ${second ? '50 to 99' : '00 to 49'}` : 'Half bank', name: '', object: 'half', data: mem, msgs: [raw] },
      ...Array.from({ length: M.HALF }, (_, i) => ({ key: `${k}:${i}`, label: `Preset ${pp(i + (second ? 50 : 0))}`, name: '', object: 'sound', data: M.fromRaw(M.rawAt(mem, i)), msgs: [] }))];
  });
}
/** Half a bank goes only to a unit in its receive mode. */
export function sendQuestion(msgs) {
  const n = msgs.filter((m) => M.isHalf(m)).length;
  if (!n) return null;
  return { title: 'Send to the MEGAfm', text: `This replaces fifty presets. ${RECEIVE}${n > 1 ? ` Select one half bank: the unit restarts after each (${n} are selected).` : ''}`, more: DANGER };
}
const fullDump = [
  { entry: 'Settings and the sound playing', group: 'Settings and the sound playing', label: 'Settings and the sound playing', bytes: (ctx) => request(ctx), expect: 1, timeout: 1500, quiet: 150, seconds: 0.5, retry: 1, accept: (raw) => !!dumpOf(raw), first: true },
  ...M.BANKS.flatMap((name, b) => Array.from({ length: M.PER_BANK }, (_, i) => ({
    entry: `Bank ${name}`, group: `Bank ${name}`, label: placeName(b, i), bytes: () => recall(b * M.PER_BANK + i), expect: 1, timeout: 1500, quiet: 60, seconds: 0.45, retry: 1, accept: (raw) => !!dumpOf(raw), place: b * M.PER_BANK + i,
  }))),
];
/** The presets come as the sound playing: every fifty become the half bank the unit takes back. */
async function afterFullDump({ g, results, client }) {
  const halves = new Map();
  for (const r of results) {
    const n = r.step?.place, m = r.messages?.length ? dumpOf(u8(r.messages.at(-1))) : null;
    if (n === undefined || !m) continue;
    const h = Math.floor(n / M.HALF);
    if (!halves.has(h)) halves.set(h, []);
    halves.get(h).push([r, n % M.HALF, M.soundOf(m)]);
  }
  for (const list of halves.values()) {
    if (list.length < M.HALF) continue; // not all came: they stay as they are
    const mem = M.initHalf();
    for (const [, i, d] of list) mem.set(M.toRaw(d), i * M.PRESET_BYTES);
    list.forEach(([r], k) => { r.messages = k ? [] : [M.encodeHalf(mem)]; r.count = r.messages.length; if (k) r.step = { ...r.step, silentOk: true }; });
  }
  const own = results.find((r) => r.step?.first), m = own?.messages?.length ? dumpOf(u8(own.messages.at(-1))) : null;
  if (!m || !halves.size || !g || g.destroyed) return;
  const c = client || g.client, hold = c?.hold;
  if (c) c.hold = null;
  try { await inTurn(g, soundMessages(M.soundOf(m))); } finally { if (c) c.hold = hold; } // the sound that played before
}

const TEXT = { load: 'a sound', dump: 'the sound playing', half: 'half a bank (50 presets)', seq: 'a sequence' };
const isOwn = (raw) => !!M.parse(raw);
export default {
  simulate,
  // the unit's MIDI buffer holds 64 bytes and it can be busy for 20 ms; a preset takes 0.1 s to load, its answer 0.3 s
  gapAfter: (b) => (b[0] === 0xf0 && b[1] === 0 ? 30 : (b[0] & 0xf0) === 0xc0 ? 400 : b[0] === 0xbf && b[1] <= 20 ? 10 : (b[0] & 0xf0) === 0xb0 && b[1] === 38 ? 8 : 0),
  coverage: 'Edits every value of a preset, with its sequence and LFO targets, and the settings of the unit. Reads all 600 presets and stores them half a bank at a time from the unit\'s receive mode. Checked with its own firmware in an emulator, not yet on hardware.',
  sysex: { manufacturer: M.MAKER, deviceIdDefault: 0 },
  deviceId: false, identity: false,
  unitSetup: [
    { name: 'Firmware', value: '5.0 or later', where: 'the display at power-on', need: 'everything in this editor.', more: '5.0 mixes up the envelope loops of operators 2 and 3; 5.1 and later do not.' },
    { name: 'Receive mode', value: 'rA', where: '{power} Switch on holding PRESET {up} UP', need: 'storing presets.', more: 'Stop every MIDI clock first: what else arrives empties the half bank.' },
    { name: 'Send mode', value: 'SA', where: '{power} Switch on holding PRESET {down} DOWN', need: 'sending half a bank by hand.', more: 'Press the button of the bank (again for the second half), then PRESET DOWN. The editor reads the presets without it.' },
  ],
  panelDump: { text: 'switch the MEGAfm off, hold PRESET DOWN and switch it on, press the button of the bank (again for its second half), then PRESET DOWN', quiet: 3000, expect: 1 },
  sendQuestion,
  status: (g) => { follow(g); return []; },
  describe: (raw) => { const m = M.parse(raw); return m ? `MEGAfm: ${TEXT[m.kind]}` : null; },
  recognise: isOwn, isOwn, isRequest: () => false,
  prefer: (msgs) => (msgs.some((m) => M.parse(m)) ? 2 : 0.5),
  deviceIds: ['twisted-electrons-megafm'],
  libraryItems,
  objects: [soundObj, halfObj, globalObj],
  requests: [{ label: 'The sound playing', bytes: (ctx) => request(ctx), needs: 'reply' }],
  fullDump, afterFullDump,
};
export const _test = { heard, follow, take, change, askDump, fetchHalf, readTool, readToolSettings, sendSetting, halfFor, chosen, readHalf, afterFullDump };
