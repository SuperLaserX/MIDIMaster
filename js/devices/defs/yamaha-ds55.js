// Yamaha DS55 (1988): a 4-operator FM keyboard, 200 preset and 100 user voices, a delay on or off, eight instruments. Made from the MIDI Data
// Format of its manual. The voice is the family's (yamaha-dx4.js: VCED, "LM  8976AE") with two delay bytes ("LM  8054DL"; bytes 117 and 118
// here); the eight instruments are the YS200's MULTI bytes. Notes: docs/devices/yamaha-ds55.md.
//
//   F0 43 1n 12 / 13 pp vv F7   voice        F0 43 1n 10 pp vv F7   instruments (part x 12 + byte), 7B: tune
//   F0 43 1n 25 pp vv F7        1-5 settings, 6-7 delay, 5E-7F panel buttons (vv 7F: pressed, 00: not); 7F (power on reset) is never sent
//   F0 43 1n 24 07 vv F7        the voices that format 4 carries (0: 00-31, 1-4: 25 from 00 / 25 / 50 / 75)
//   F0 43 2n 7E "LM  8054DL" F7 -> DL, ACED, VCED        "LM  8054S " -> DL, S (settings 6, instruments 96, Auto Performance)
import { toast } from '../../core/ui/dom.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { emptyReport } from '../../core/mainlib/common.js';
import { bulk, bulkHeader, parseBulk, parseParamChange, dumpRequest, dumpRequestHeader } from './yamaha-dx-sysex.js';
import { buildDX4, unpackVoice4, voiceName4, VCED4, VMEM4, ACED4, ACED_AT, OPON4 } from './yamaha-dx4.js';
import { DX11_TEXTS } from './yamaha-dx11.js';
import { textAt } from './yamaha-dx-voice.js';
import { tidy, hashBytes } from './translate-helpers.js';
import { change, groupRange, multiToCommon, multiFromCommon, INIT as YS_INIT } from './yamaha-ys200-base.js';
import { shareNotes, initMulti, MULTI_SIZE } from './yamaha-ys200-params.js';
import * as P from './yamaha-ds55-data.js';

const NAME = 'DS55', ID = 'yamaha-ds55', DL = 'LM  8054DL', S = 'LM  8054S ', AE = 'LM  8976AE';
export const DELAY_AT = ACED_AT + ACED4, SIZE = DELAY_AT + 2;
const MEM_DELAY = 90, USER = 'user-voices', S_SIZES = [122, 123]; // the manual counts 122 bytes and lists 123
export const KEY = { SINGLE: 96, MULTI: 108 };
const chOf = (ctx) => ctx?.channel ?? 0, clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(v))), upTo = (n) => Array.from({ length: n }, (_, i) => i);
const SETUP = 0x25, BLOCK = 0x24, PFM = 0x10, TUNE = 123;
const setup = (c, p, v) => change(c, SETUP, p, v), block = (c, g) => change(c, BLOCK, 7, g), press = (c, k) => [setup(c, k, 127), setup(c, k, 0)];
/** A bank by instrument 1's parameter, as the manual says, then the number. */
const selectVoice = (c, bank, i) => [change(c, PFM, 1, bank), [0xc0 | c, i]];

const body = (raw, header, sizes) => { const b = parseBulk(raw); return b?.ok && b.header === header && sizes.includes(b.body.length) ? Uint8Array.from(b.body) : null; };
const delayOf = (raw) => body(raw, DL, [2]), stateOf = (raw) => body(raw, S, S_SIZES), own = (raw) => !!(delayOf(raw) || stateOf(raw));
const isBank = (raw) => { const b = parseBulk(raw); return !!(b?.ok && b.format === 4 && b.data.length === 32 * VMEM4); };
const changeOf = (raw, group, ctx) => (raw?.length === 7 && raw[0] === 0xf0 && raw[1] === 0x43 && raw[2] === (0x10 | chOf(ctx)) && raw[3] === group ? [raw[4], raw[5]] : null);
const blockOf = (raw) => (raw?.length === 7 && raw[1] === 0x43 && (raw[2] & 0xf0) === 0x10 && raw[3] === BLOCK && raw[4] === 7 ? raw[5] : null);
const systemOf = (s) => { const d = new Uint8Array(P.SYSTEM_SIZE); d.set(s.subarray(0, P.SETUP_SIZE)); d.set(s.subarray(P.SETUP_SIZE + MULTI_SIZE), P.SETUP_SIZE); return d; };
const instrumentsOf = (s) => s.slice(P.SETUP_SIZE, P.SETUP_SIZE + MULTI_SIZE);

export const INIT = Uint8Array.from(YS_INIT, (x, i) => (i < 84 ? x : 0)); // a plain sine; the DS55's own INIT voice is not in the manual
const NO_ANSWER = 'No answer from the DS55. Check its MIDI switch, Exclusive and channel (MIDI CH button). It hears nothing while an Auto Performance or the demonstration plays.';
let base = null; // the family's own functions
const wide = (d, delay) => { const o = new Uint8Array(SIZE); o.set(d.subarray(0, DELAY_AT)); o.set(delay ?? d.subarray(DELAY_AT, SIZE), DELAY_AT); return o; };
const init = () => wide(base.init(), Uint8Array.of(0, 0));
const delayMsg = (c, d) => bulkHeader(c, DL, d.subarray(DELAY_AT, SIZE));
const voiceMsgs = (c, d) => [delayMsg(c, d), ...base.voiceMsgs(c, d)];
const wholeVoice = (c, d) => [...voiceMsgs(c, d), ...((d[OPON4] & 15) !== 15 ? [change(c, 0x12, OPON4, d[OPON4] & 15)] : [])];
const fromMem = (m) => { const u = unpackVoice4(m); return wide(base.full(u.vced, u.aced), Uint8Array.of((m[MEM_DELAY] >> 1) & 1, m[MEM_DELAY] & 1)); };
export const toMem = (d) => { const m = base.toMem(d); m[MEM_DELAY] = ((d[DELAY_AT] & 1) << 1) | (d[DELAY_AT + 1] & 1); return m; };
const voiceOf = (msgs) => { const v = msgs.findLast((m) => base.isV(m)); if (!v) return null; const a = msgs.find((m) => base.isA(m)); return wide(base.full(parseBulk(v).data, a ? parseBulk(a).body : null), msgs.map(delayOf).find(Boolean) ?? Uint8Array.of(0, 0)); };

async function ask(api, bytes, match, timeout) {
  try { const r = await api.g.client.request(Uint8Array.from(bytes), { match: (_m, raw) => match(raw), timeout: timeout ?? api.g.client.s.timeout + 1500 }); return r.raw ?? r; } catch (e) { if (/^No reply from/.test(e?.message ?? '')) throw new Error(NO_ANSWER); throw e; }
}
async function readVoice(api) { const got = []; await ask(api, dumpRequestHeader(chOf(api.ctx), DL), (r) => { got.push(r); return base.isV(r); }); return voiceOf(got); }
async function readState(api) { let s = null; await ask(api, dumpRequestHeader(chOf(api.ctx), S), (r) => { s = stateOf(r) ?? s; return !!s; }); return s; }
async function readBlock(api, g) {
  const c = chOf(api.ctx); api.send(block(c, g));
  try { return parseBulk(await ask(api, dumpRequest(c, 4), isBank, 7000)).data; } finally { api.send(block(c, 0)); }
}

// ------------------------------------------------------------------ the user voices: 25 at a time
const tails = new Map(); // what a block of 32 carried after its 25 voices
const cache = (ctx) => (ctx?.data?.[USER] && ctx.loaded?.has?.(USER) ? ctx.data[USER] : null);
async function readUser(api, onName) {
  const all = new Uint8Array(100 * VMEM4);
  for (const g of [1, 2, 3, 4]) { const [first, n] = groupRange(g), data = await readBlock(api, g); all.set(data.subarray(0, n * VMEM4), first * VMEM4); tails.set(g, data.slice(n * VMEM4)); for (let i = 0; i < n; i++) onName?.(first + i, textAt(data, i * VMEM4 + 57)); }
  api.g.objectData[USER] = all; api.g.loadedKeys?.add(USER); return all;
}
const blockMsgs = (c, all, g) => { const [first, n] = groupRange(g), data = new Uint8Array(32 * VMEM4); data.set(all.subarray(first * VMEM4, (first + n) * VMEM4)); if (tails.has(g)) data.set(tails.get(g), n * VMEM4); else for (let i = n; i < 32; i++) data.set(INIT, i * VMEM4); return [setup(c, 3, 0), block(c, g), bulk(c, 4, data), block(c, 0)]; };
/** The unit takes 25 voices at once: read them again first, so that nothing stored on its panel since is lost. */
async function beforeWrite(api, msgs) {
  const list = (typeof msgs[0] === 'number' ? [msgs] : msgs).map((m) => Uint8Array.from(m)), at = list.findIndex(isBank); if (at < 1) return true;
  const g = blockOf(list[at - 1]); if (!g) return true;
  const [first, n] = groupRange(g), now = await readBlock(api, g), next = parseBulk(list[at]).data, all = cache(api.ctx), stale = upTo(n).filter((i) => all && upTo(VMEM4).some((k) => now[i * VMEM4 + k] !== all[(first + i) * VMEM4 + k]));
  const other = stale.filter((i) => upTo(VMEM4).every((k) => next[i * VMEM4 + k] === all[(first + i) * VMEM4 + k])); // not the place that is being stored
  if (!other.length) return true;
  all.set(now.subarray(0, n * VMEM4), first * VMEM4); tails.set(g, now.slice(n * VMEM4));
  toast('The user voices were changed on the DS55 since they were read. They are read again now: store once more.', 'info', 9000); return false;
}

// ------------------------------------------------------------------ voice
const UNUSED = { port: 1, su: 1, po: 1, bcp: 1, bcpb: 1, fcp: 1, fca: 1 };
function voicePage(def, tools) {
  const o = def.objects.find((x) => x.key === 'voice'), F = { ...o }; base = tools;
  for (const p of o.params) if (p.key === 'su') p.label = 'Foot Sw sustain'; else if (p.key === 'po') p.label = 'Foot Sw portamento';
  for (const p of o.params) if (UNUSED[p.key]) p.help = `${p.help ? `${p.help} ` : ''}Kept, not used by the DS55.`;
  const delay = (i, key, label, words) => ({ key, label, offset: DELAY_AT + i, min: 0, max: 1, group: 'Delay', section: 'voice', options: words.map((t, v) => [v, t]), delay: i });
  o.params = [...o.params, delay(0, 'delay_sw', 'Delay', ['off', 'on']), delay(1, 'delay_len', 'Length', ['short', 'long'])];
  o.layout = [o.layout[0], { group: 'Delay' }, ...o.layout.slice(1)];
  Object.assign(o, {
    size: SIZE, init, autoLoad: true, fetch: readVoice, note: 'Changes play at once in SINGLE mode. Store keeps the voice in a user place.',
    sendParam: (p, v, d, ctx) => (p.delay === undefined ? F.sendParam(p, v, d, ctx) : setup(chOf(ctx), 6 + p.delay, d[p.offset])),
    sendAll: { memory: false, label: 'Send to edit buffer', title: 'Send the whole voice with its delay', build: (d, ctx) => wholeVoice(chOf(ctx), d) },
    toSyx: (d, ctx) => voiceMsgs(chOf(ctx), d),
    fromSyx: (msgs) => { const v = voiceOf(msgs); if (v) return v; const b = msgs.find(isBank); return b ? fromMem(parseBulk(b).data.subarray(0, VMEM4)) : null; },
    receive: (raw, d, ctx) => {
      const e = delayOf(raw); if (e) return wide(d, e);
      const s = changeOf(raw, SETUP, ctx); if (s && (s[0] === 6 || s[0] === 7)) { const n = Uint8Array.from(d); n[DELAY_AT + s[0] - 6] = s[1] & 1; return n; }
      if (isBank(raw)) return null;
      const n = F.receive(raw, d.subarray(0, DELAY_AT), ctx); return n ? wide(n, d.slice(DELAY_AT)) : null;
    },
    actions: [
      { label: 'Init', title: 'A plain voice, not sent until you press Send', run: (api) => api.setData(init()) },
      { label: 'Get 100 voices', title: 'Read the user voices from the unit', run: async (api) => { await readUser(api, (i, name) => api.g.setSlotName('voice', P.USER_BANK, i, name)); api.toast('100 user voices received', 'good', 2000); api.setData(Uint8Array.from(api.data)); } },
      { label: 'Single', title: 'Press SINGLE on the DS55', run: (api) => api.send(press(chOf(api.ctx), KEY.SINGLE)) },
    ],
    slots: {
      label: 'Voices', banks: P.BANKS, count: 100, slotLabel: (_b, i) => String(i).padStart(2, '0'),
      names: (b, ctx) => { if (P.PRESETS[b]) return P.PRESETS[b]; const all = cache(ctx); return all ? upTo(100).map((i) => textAt(all, i * VMEM4 + 57)) : null; },
      scannable: (b) => b === P.USER_BANK, scanBank: (api, _b, onName) => readUser(api, onName), name: voiceName4,
      note: (b) => (b === P.USER_BANK ? 'Edit and Play select the voice on the unit. Store works after Read names: the DS55 takes 25 voices at once, and the other 24 go back unchanged.' : 'Edit and Play select the voice on the unit.'),
      recall: (b, i, ctx) => selectVoice(chOf(ctx), b, i),
      fetch: async (api, b, i) => { api.send(selectVoice(chOf(api.ctx), b, i)); return readVoice(api); },
      writable: (b, ctx) => b === P.USER_BANK && !!cache(ctx),
      store: (_b, i, ctx, d) => { const all = Uint8Array.from(cache(ctx)); all.set(toMem(d), i * VMEM4); return blockMsgs(chOf(ctx), all, 1 + Math.floor(i / 25)); },
      stored: async (api, _b, i, d) => { const g = 1 + Math.floor(i / 25), [first, n] = groupRange(g), data = await readBlock(api, g), all = cache(api.ctx); all?.set(data.subarray(0, n * VMEM4), first * VMEM4); const at = (i - first) * VMEM4; return toMem(fromMem(data.subarray(at, at + VMEM4))).every((x, k) => x === toMem(fromMem(toMem(d)))[k]); },
    },
    toCommon: (d) => { const c = F.toCommon(d.subarray(0, DELAY_AT)); if (d[DELAY_AT]) c.effects = { delay: { type: d[DELAY_AT + 1] ? 'Long delay' : 'Short delay', time: d[DELAY_AT + 1] ? 0.5 : 0.2, level: 0.3 } }; c.extra.ds55delay = toBase64(Uint8Array.from(d.subarray(DELAY_AT, SIZE))); return c; },
    fromCommon: (c, b0) => {
      const { data, report } = F.fromCommon(c, b0 ? b0.subarray(0, DELAY_AT) : null), e = c?.effects?.delay, x = new Uint8Array(2);
      if (c?.extra?.ds55delay) { x.set(fromBase64(c.extra.ds55delay).subarray(0, 2)); report.mapped.push('the delay'); } else if (e?.level > 0) {
        x[0] = 1; x[1] = (e.time ?? 0) > 0.35 ? 1 : 0; report.approximated.push('Delay as short or long'); report.dropped = report.dropped.filter((t) => t !== 'effects'); if (Object.keys(c.effects).length > 1) report.dropped.push('the other effects');
      }
      return { data: wide(data, x), report: tidy(report) };
    },
  });
}

// ------------------------------------------------------------------ the eight instruments
const BANK_WORDS = ['preset A', 'preset B', 'internal'];
/** Each change is one message. The notes go to 0 first: the unit refuses more than 8 in all. */
export function instrumentMsgs(c, d0) {
  const d = shareNotes(Uint8Array.from(d0)), notes = upTo(P.PARTS).map((i) => i * P.PART_SIZE);
  return [...notes.map((at) => change(c, PFM, at, 0)), ...upTo(MULTI_SIZE).filter((at) => at % P.PART_SIZE && at % P.PART_SIZE !== P.PART_SIZE - 1).map((at) => change(c, PFM, at, d[at])), ...notes.filter((at) => d[at]).map((at) => change(c, PFM, at, d[at]))];
}
const fromChanges = (msgs) => { const d = initMulti(); let n = 0; for (const m of msgs) if (m.length === 7 && m[1] === 0x43 && (m[2] & 0xf0) === 0x10 && m[3] === PFM && m[4] < MULTI_SIZE) { d[m[4]] = m[5]; n++; } return n >= P.PARTS * 10 ? shareNotes(d) : null; };
const multi = {
  key: 'multi', page: 'Instruments', icon: '▤', label: 'Instruments', size: MULTI_SIZE, init: initMulti, params: P.MULTI, cols: 2,
  sections: [{ key: 'parts', label: 'MIDI channels' }, ...upTo(P.PARTS).map((i) => ({ key: `part${i}`, label: `Instrument ${i + 1}` }))], namesFrom: ['voice'],
  multi: {
    tab: 'parts', label: 'Instruments', count: P.PARTS, section: (i) => `part${i}`, partLabel: (i) => `Instrument ${i + 1}`, on: (i, d) => d[i * P.PART_SIZE] > 0,
    columns: [{ label: 'Receive Ch', params: ['Receive Ch'], role: 'channel' }, { label: 'Max Notes', params: ['Max Notes'] }, { label: 'Voice', params: ['Voice bank', 'Voice No.'], role: 'patch' }, { label: 'Volume', params: ['Volume'], role: 'level' }, { label: 'Pan', params: ['Pan'], role: 'pan' }, { label: 'Limit low', params: ['Limit low'] }, { label: 'Limit high', params: ['Limit high'] }],
    note: 'The unit plays 8 notes in all: Max Notes shares them out, and 0 turns an instrument off. Lower one before raising another.',
  },
  note: 'The Multi-Instrument mode. Press MULTI INST on the DS55, or Multi here, to play it.',
  fetch: async (api) => instrumentsOf(await readState(api)),
  sendParam: (p, _v, d, ctx) => change(chOf(ctx), PFM, p.offset, d[p.offset]),
  receive: (raw, d, ctx) => { const s = stateOf(raw); if (s) return instrumentsOf(s); const c = changeOf(raw, PFM, ctx); if (!c || c[0] >= MULTI_SIZE) return null; const n = Uint8Array.from(d); n[c[0]] = c[1]; return n; },
  sendAll: { memory: true, label: 'Send', title: 'Send all eight instruments', build: (d, ctx) => instrumentMsgs(chOf(ctx), d) },
  toSyx: (d, ctx) => instrumentMsgs(chOf(ctx), d), fromSyx: (msgs) => { const s = msgs.map(stateOf).find(Boolean); return s ? shareNotes(instrumentsOf(s)) : fromChanges(msgs); },
  actions: [{ label: 'Init', title: 'One instrument with all 8 notes, not sent until you press Send', run: (api) => api.setData(initMulti()) }, { label: 'Multi', title: 'Press MULTI INST on the DS55: it enters the mode, or goes to the next instrument', run: (api) => api.send(press(chOf(api.ctx), KEY.MULTI)) }],
  toCommon: (d) => { const c = multiToCommon(d, NAME); c.parts.forEach((p, i) => { p.bank = BANK_WORDS[d[i * P.PART_SIZE + 1]]; }); c.extra = { family: ID, model: NAME, multi: toBase64(Uint8Array.from(d)), match: hashBytes(Uint8Array.from(d)) }; return c; },
  fromCommon: (c, b) => {
    if (c?.extra?.family === ID && c.extra.multi) { const report = emptyReport(); report.mapped.push('all eight instruments'); return { data: fromBase64(c.extra.multi).slice(0, MULTI_SIZE), report }; }
    return multiFromCommon({ ...c, extra: {} }, b ?? initMulti(), NAME); // the YS200's banks and voices are others
  },
};
const settingMsg = (c, p, d) => (p.offset ? setup(c, p.offset, d[p.offset]) : change(c, PFM, TUNE, d[0]));
const system = {
  key: 'system', page: 'Settings', icon: '⚙', label: 'Settings', size: P.SYSTEM_SIZE, init: () => { const d = new Uint8Array(P.SYSTEM_SIZE); d.set([64, 0, 0, 0, 1, 1]); return d; }, params: P.SYSTEM, cols: 3, mainlib: false,
  note: 'Each change is sent as you make it. The Auto Performance settings can only be read.',
  fetch: async (api) => systemOf(await readState(api)),
  receive: (raw, d, ctx) => {
    const s = stateOf(raw); if (s) return systemOf(s); const n = Uint8Array.from(d), t = changeOf(raw, PFM, ctx), c = changeOf(raw, SETUP, ctx);
    if (t?.[0] === TUNE) { n[0] = t[1]; return n; } if (c && c[0] >= 1 && c[0] < P.SETUP_SIZE) { n[c[0]] = c[1]; return n; } return null;
  },
  sendParam: (p, _v, d, ctx) => settingMsg(chOf(ctx), p, d),
  toSyx: (d, ctx) => P.SYSTEM.filter((p) => !p.readOnly && !['midi', 'excl'].includes(p.key)).map((p) => settingMsg(chOf(ctx), p, d)),
  fromSyx: (msgs) => { const s = msgs.map(stateOf).find(Boolean); return s ? systemOf(s) : null; },
};

// ------------------------------------------------------------------ libraries, whole dumps
function libraryItems(msgs) {
  const items = [], u8 = (l) => l.map((x) => Uint8Array.from(x)), changes = fromChanges(msgs); let g = 0, parts = [];
  msgs.forEach((m, k) => {
    const chosen = blockOf(m); if (chosen !== null) { g = chosen; return; }
    if (delayOf(m) || base.isA(m)) { parts.push(m); return; }
    if (base.isV(m)) { const d = voiceOf([...parts, m]); items.push({ key: `v${k}`, label: `Voice "${voiceName4(d)}"`, name: voiceName4(d), object: 'voice', data: d, msgs: [...parts, m] }); } else if (isBank(m)) {
      const [first, n] = groupRange(g), { data, channel } = parseBulk(m);
      for (let i = 0; i < n; i++) { const d = fromMem(data.subarray(i * VMEM4, (i + 1) * VMEM4)); items.push({ key: `b${k}-${i}`, label: `${String(first + i).padStart(2, '0')} ${voiceName4(d)}`, name: voiceName4(d), object: 'voice', data: d, msgs: u8(voiceMsgs(channel, d)) }); }
    } else if (stateOf(m)) { const d = shareNotes(instrumentsOf(stateOf(m))); items.push({ key: `s${k}`, label: 'Instruments', name: 'Instruments', object: 'multi', data: d, msgs: u8(instrumentMsgs(parseBulk(m).channel, d)) }); } else if (parseParamChange(m) === null) items.push({ key: `m${k}`, label: `Message ${k + 1}`, name: '', msgs: [m] });
    parts = [];
  });
  if (changes && !items.some((x) => x.object === 'multi')) items.push({ key: 'multi', label: 'Instruments', name: 'Instruments', object: 'multi', data: changes, msgs: msgs.filter((m) => m.length === 7 && m[3] === PFM) });
  return items;
}
const groups = [1, 2, 3, 4].map((g) => { const [first, n] = groupRange(g); return { g, label: `User voices ${String(first).padStart(2, '0')}-${first + n - 1}` }; }), STATE = 'Instruments and settings';
/** The dump as it can be sent back: memory protect off and the choice of the 25 before each group. */
function afterFullDump({ results }) {
  for (const r of results) { const m = r.messages?.find(isBank); if (!m) continue; const c = m[2] & 15, g = groups.find((x) => x.label === r.step?.label)?.g; if (!g) continue; r.messages = [setup(c, 3, 0), block(c, g), ...r.messages, block(c, 0)].map((x) => Uint8Array.from(x)); r.count = r.messages.length; }
}

// ------------------------------------------------------------------ demo unit
export function simulate(size = S_SIZES[1]) {
  const make = (name, i) => { const d = init(); d[52] = i & 7; d[23] = 40 + ((i * 7) % 40); d[DELAY_AT] = i & 1; for (let k = 0; k < 10; k++) d[77 + k] = name.charCodeAt(k) || 32; return toMem(d); };
  const u = { banks: [...P.PRESETS.map((l) => l.map(make)), P.PRESETS[0].map((n, i) => make(i < 40 ? n : 'INIT VOICE', i))], bank: 0, no: 0, block: 0, voice: null, multi: initMulti(), auto: new Uint8Array(size - P.SETUP_SIZE - MULTI_SIZE), setup: Uint8Array.from([64, 0, 0, 1, 1, 1]), keys: [] };
  u.auto.set([0, 0, 12, 0, 120, ...[...'Cruise  '].map((c) => c.charCodeAt(0))]);
  const load = () => { u.voice = fromMem(u.banks[u.bank][u.no]); }, c = () => u.setup[2], state = () => bulkHeader(c(), S, [...u.setup, ...u.multi, ...u.auto]); load();
  return {
    unit: u,
    handle(d) {
      if ((d[0] & 0xf0) === 0xc0) { u.no = d[1] % 100; u.multi[2] = u.no; load(); return []; }
      if (d[0] !== 0xf0 || d[1] !== 0x43) return null; if (!u.setup[4] || !u.setup[5] || (u.setup[1] !== 16 && u.setup[1] !== (d[2] & 15))) return [];
      const kind = d[2] & 0xf0, [g, p, v] = [d[3], d[4], d[5]];
      if (kind === 0x10) {
        if (g === 0x12 && p <= OPON4) u.voice[p] = v; else if (g === 0x13 && p < ACED4) u.voice[ACED_AT + p] = v; else if (g === BLOCK && p === 7) u.block = v; else if (g === PFM && p === TUNE) u.setup[0] = v;
        else if (g === PFM && p < MULTI_SIZE) { u.multi[p] = p % 12 ? v : Math.min(v, 8 - u.multi.reduce((a, x, i) => a + (i % 12 || i === p ? 0 : x), 0)); if (p === 1) { u.bank = Math.min(v, 2); load(); } } else if (g === SETUP) { if (p >= 1 && p < 6) u.setup[p] = v; else if (p === 6 || p === 7) u.voice[DELAY_AT + p - 6] = v; else if (v >= 64) u.keys.push(p); }
        return [];
      }
      if (kind === 0x20) {
        if (g === 3) return [bulk(c(), 3, u.voice.subarray(0, VCED4))]; if (g === 4) { const [first] = groupRange(u.block); return [bulk(c(), 4, upTo(32).flatMap((i) => [...(u.banks[2][first + i] ?? INIT)]))]; }
        const h = String.fromCharCode(...d.slice(4, 14)); if (h === DL) return voiceMsgs(c(), u.voice); if (h === AE) return base.voiceMsgs(c(), u.voice); if (h === S) return [delayMsg(c(), u.voice), state()]; return [];
      }
      const b = parseBulk(d), e = delayOf(d), s = stateOf(d);
      if (e) u.voice.set(e, DELAY_AT); else if (s) { u.setup.set(s.subarray(0, 6)); u.multi = shareNotes(instrumentsOf(s)); } else if (base.isV(d)) { u.voice.set(b.data); u.voice[OPON4] = 15; } else if (base.isA(d)) u.voice.set(b.body, ACED_AT);
      else if (isBank(d) && !u.setup[3]) { const [first, n] = groupRange(u.block); for (let i = 0; i < n; i++) u.banks[2][first + i] = Uint8Array.from(b.data.subarray(i * VMEM4, (i + 1) * VMEM4)); }
      return [];
    },
  };
}

const def = buildDX4({
  id: ID, name: NAME, init: INIT, aced: true, requests: true, notKept: { 70: 0, 113: 0 }, finLimit: true, noAnswer: NO_ANSWER,
  T: { ...DX11_TEXTS, POLYMONO: ['poly', 'mono'], OSW: [...'01234567'] },
  recognise: own, formats: [0x7e], prefer: (msgs) => (msgs.some(own) ? 3 : 0.5),
  unitSetup: [
    { name: 'MIDI Switch', value: 'on', where: 'MIDI CH button, "S"', need: 'everything this editor reads and sends.', required: true },
    { name: 'Exclusive', value: 'on', where: 'MIDI CH button, "E"', need: 'everything this editor reads and sends.', required: true },
    { name: 'MIDI Channel', value: 'same as MIDI channel here', where: 'MIDI CH button, "C"', need: 'everything this editor reads and sends.', required: true },
    { name: 'Auto Performance', value: 'stopped', where: 'START/STOP button', need: 'receiving.', more: 'The DS55 receives no MIDI while an Auto Performance or the demonstration plays.' },
  ],
  coverage: 'Edits every setting of the DS55\'s voices with their delay, the eight instruments of the Multi-Instrument mode and its settings. Reads the 100 user voices and stores into them. Not covered: Auto Performance patterns, split and dual play. Made from its documents. Not checked on hardware.',
  extend(d, tools) { voicePage(d, tools); d.objects.push(multi, system); },
});
const describe0 = def.describe;
Object.assign(def, {
  fromDocs: true, libraryItems, simulate: () => simulate(), beforeWrite, afterFullDump,
  describe: (raw) => {
    if (raw?.length === 7 && raw[0] === 0xf0 && raw[1] === 0x43 && (raw[2] & 0xf0) === 0x10) { const [, , , g, p, v] = raw; if (g === PFM) return p === TUNE ? `DS55 tune = ${v}` : `DS55 instrument ${Math.floor(p / 12) + 1} byte ${p % 12} = ${v}`; if (g === BLOCK) return `DS55 group of voices = ${v}`; if (g === SETUP) return `DS55 ${p < 6 ? P.SYSTEM.find((x) => x.offset === p)?.label ?? `setting ${p}` : p < 8 ? ['delay', 'delay length'][p - 6] : `button ${p - 94}`} = ${v}`; }
    return describe0(raw);
  },
  requests: [
    { label: 'Voice', bytes: (ctx) => dumpRequestHeader(chOf(ctx), DL) },
    ...groups.map(({ g, label }) => ({ label, bytes: (ctx) => [block(chOf(ctx), g), dumpRequest(chOf(ctx), 4)], timeout: 7000 })),
    { label: STATE, bytes: (ctx) => [block(chOf(ctx), 0), dumpRequestHeader(chOf(ctx), S)], timeout: 4000 },
  ],
  fullDump: [
    { request: 'Voice', expect: 3, accept: (r) => !!delayOf(r) || base.isA(r) || base.isV(r), entry: 'Voice' },
    ...groups.map(({ label }) => ({ request: label, expect: 1, accept: isBank, seconds: 2, entry: label })),
    { request: STATE, expect: 1, accept: (r) => !!stateOf(r), entry: STATE },
  ],
});
export default def;
export const _test = { P, selectVoice, blockMsgs, stateOf, voiceMsgs, fromMem };
