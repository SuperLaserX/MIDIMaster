// Arturia MicroFreak, OS 5.0.0: presets with their two patterns, user wavetables and settings. Messages and memory layout:
// arturia-microfreak-codec.js; parameters: -params.js; docs/devices/arturia-microfreak.md.
//
// The unit takes everything over USB and MIDI, but answers over USB only. There is no edit buffer that can be read or written
// whole: the sound playing takes one parameter at a time, a preset goes into the memory.

import { byteName, ALNUM } from '../generic/namefield.js';
import { toast } from '../../core/ui/dom.js';
import * as X from './arturia-microfreak-codec.js';
import * as P from './arturia-microfreak-params.js';
import { presetToCommon, presetFromCommon } from './arturia-microfreak-translate.js';
import { microfreakWavetables, readTableName } from './arturia-microfreak-wavetable.js';
import { simulate } from './arturia-microfreak-sim.js';

const { M } = X;
const BANK = 128;
const NAME = { ...byteName({ at: X.AT.name, length: X.NAME, pad: 0 }), chars: `${ALNUM}._-`, help: 'Letters, digits, space, dot, underscore and hyphen. The name goes to the unit with Store' };
const nameOf = (d) => NAME.get(d).trim();
const slotName = (n) => String(n + 1).padStart(3, '0');
const EMPTY = '(empty)';
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });

// ------------------------------------------------------------------ reading
async function ask(g, bytes, take, timeout = 1500) {
  const r = await g.client.request(Uint8Array.from(bytes), { match: (_m, raw) => !!take(X.parse(raw)), timeout });
  return take(X.parse(Uint8Array.from(r.raw ?? r)));
}
const readHeaderOf = async (g, n) => (await ask(g, M.header(n), (m) => { const h = X.readHeader(m); return h?.number === n ? h : null; })).header;
/** Preset n as the unit holds it; an empty place: the unit's starting preset. */
async function readPreset(g, n) {
  const header = await readHeaderOf(g, n);
  const d = X.isEmpty(header) ? null : X.normalise(header, await X.readBlocks(g, M.open(n)));
  if (d) return d;
  const x = X.initPreset(); x.set(header.slice(0, X.HEADER)); return x;
}

// ------------------------------------------------------------------ what was stored, checked
// The unit answers each message of a write; a block lost on the way it does not notice. Stored presets whose answers did not
// all come are read back once the port is quiet, and written again when they differ.
const link = { g: null, pending: new Map(), acks: 0, wanted: 0, timer: null, off: null };
const CHECK_AFTER = 2500;
async function check() {
  const { g } = link;
  const list = [...link.pending]; const all = link.acks >= link.wanted;
  link.pending = new Map(); link.acks = 0; link.wanted = 0;
  if (all || !g || g.destroyed || !g.can?.('reply')) return;
  const bad = [];
  for (const [n, d] of list) {
    try {
      const same = async () => { const x = await X.readBlocks(g, M.open(n)); return d.subarray(X.HEADER).every((v, i) => x[i] === v); };
      if (await same()) continue;
      await X.writeAcked(g, M.store(n, d));
      if (!(await same())) bad.push(n);
    } catch (err) { if (err?.cancelled || g.destroyed) return; bad.push(n); }
  }
  if (bad.length) toast(`Not stored correctly: ${bad.slice(0, 6).map(slotName).join(', ')}${bad.length > 6 ? '...' : ''}. Store ${bad.length === 1 ? 'it' : 'them'} again.`, 'bad', 10000);
}
function arm() { clearTimeout(link.timer); if (link.pending.size) link.timer = setTimeout(() => { check().catch(() => {}); }, CHECK_AFTER); }

/** The knobs of the unit (its "Knob Send CCs"), followed on the Preset page. */
const CC = { 2: 0x406, 5: 0x300, 9: 0x000, 10: 0x001, 12: 0x003, 13: 0x005, 23: 0x101, 24: 0x206, 26: 0x605, 28: 0x204, 29: 0x603, 83: 0x102, 91: 0x403, 92: 0x402, 93: 0x502, 94: 0x501, 102: 0x201, 103: 0x203, 105: 0x601, 106: 0x602 };
export function applyCc(d, cc, v) { const id = CC[cc]; if (id === undefined || !X.PARAM.has(id)) return false; X.putValue(d, id, (v << 1) | (v << 8) | (v >> 6)); return true; }

function follow(g) {
  if (link.g === g) return;
  link.off?.(); clearTimeout(link.timer);
  Object.assign(link, { g, pending: new Map(), acks: 0, wanted: 0 });
  P.sampleMarks.clear();
  if (!g.transport?.on) { link.off = null; return; }
  let drawn = null;
  const a = g.transport.on('sysex', (raw) => { if (link.pending.size && X.parse(raw)?.cmd === 0x18) { link.acks++; arm(); } });
  const b = g.transport.on('midi', (raw) => {
    const d = g.objectData?.preset;
    if ((raw[0] & 0xf0) !== 0xb0 || !d || !applyCc(d, raw[1], raw[2])) return;
    drawn ??= setTimeout(() => { drawn = null; g.emit?.('object', 'preset'); }, 80);
  });
  link.off = () => { a?.(); b?.(); clearTimeout(drawn); };
}

// ------------------------------------------------------------------ preset
const channel = (ctx) => { const c = ctx?.loaded?.has?.('global') ? ctx.data?.global?.[0x20] : undefined; return c < 16 ? c : ctx?.channel ?? 0; };
const recall = (b, i, ctx) => [[0xb0 | channel(ctx), 0, b], [0xc0 | channel(ctx), i]];
const live = (d, ids = P.LIVE) => ids.flatMap((id) => { const v = P.liveOf(d, id); return v === null ? [] : [M.set(id, v)]; });

async function readSamples({ g }) {
  let n = 0;
  try {
    for (let i = 0; i < 128; i++) {
      g.setBusy?.(1, `Reading sample names ${i + 1}/128`);
      const s = X.sampleOf(await X.readBlocks(g, M.sample(i), 1));
      if (s) { P.sampleMarks.set(i, s.mark); n++; } else P.sampleMarks.delete(i);
      g.setSlotName?.('sample', 0, i, s ? s.name : EMPTY);
    }
    toast(`${n} samples in the unit.`, 'good', 3000);
  } catch (err) { g.error(err, 'Read sample names'); } finally { g.setBusy?.(0); }
}
async function readWaveNames({ g }) {
  try {
    for (let t = 0; t < 16; t++) { g.setBusy?.(1, `Reading wavetable names ${t + 1}/16`); g.setSlotName?.('waveuser', 0, t, await readTableName(g, t)); }
  } catch (err) { g.error(err, 'Read wavetable names'); } finally { g.setBusy?.(0); }
}
const clearPattern = (p) => ({ setData, data }) => { const d = Uint8Array.from(data); const o = X.patternAt(p); d.set(X.initPreset().subarray(o, o + X.PATTERN), o); setData(d); };

const presetObj = {
  key: 'preset', page: 'Preset', icon: '◆', label: 'Preset', size: X.SIZE, init: X.initPreset, params: P.PRESET, sections: P.SECTIONS, layout: P.LAYOUT, cols: 3, namesFrom: ['sample', 'waveuser'],
  groupInfo: {
    'Steps A': P.stepGrid(0), 'Steps B': P.stepGrid(1),
    'Pattern A': { note: 'Patterns are heard once the preset is stored.' }, 'Pattern B': { note: 'Patterns are heard once the preset is stored.' },
    Matrix: { note: 'Amounts below zero are heard once the preset is stored.' },
    Envelope: { envelope: false }, 'Cycling Env': { envelope: false }, LFO: { envelope: false },
  },
  note: 'Edit reads a stored preset and the unit plays it. Changes play at once; names, patterns and amounts below zero take effect with Store.',
  name: nameOf, setName: (d, n) => NAME.set(d, n),
  nameField: { ...NAME, keys: Array.from({ length: X.NAME }, (_, i) => `name${i}`) },
  // the sound playing, one value after the other: its name and patterns cannot be read, so the page keeps its own
  fetch: async ({ g, data }) => {
    const d = Uint8Array.from(data);
    for (const id of P.LIVE) { const r = await ask(g, M.get(id), (m) => { const x = X.readValue(m); return x?.id === id ? x : null; }); X.putValue(d, id, r.value); }
    return d;
  },
  fetchOnOpen: false, needs: 'reply',
  sendParam: (p, _v, d) => (P.LIVE.includes(p.id) ? live(d, [p.id]) : null),
  sendAll: { label: 'Send to the sound playing', title: 'Send every value; nothing is stored. Names, patterns and amounts below zero need Store', build: (d) => live(d) },
  toSyx: (d) => M.store((d[X.AT.number] | (d[X.AT.number + 1] << 8)) & 511, d),
  fromSyx: (msgs) => X.presetsIn(msgs)[0]?.data ?? null,
  actions: [
    { label: 'Init', title: 'The unit\'s own starting preset', run: (api) => { const d = X.initPreset(); api.setData(d); api.send(live(d)); } },
    { label: 'Clear pattern A', run: clearPattern(0) }, { label: 'Clear pattern B', run: clearPattern(1) },
    { label: 'Read sample names', title: 'The names of the 128 sample places', needs: 'reply', run: readSamples },
    { label: 'Read wavetable names', title: 'The names of the 16 user wavetables', needs: 'reply', run: readWaveNames },
  ],
  slots: {
    label: 'Presets', banks: [0, 1, 2, 3].map((b) => [b, `Presets ${BANK * b + 1}-${BANK * (b + 1)}`]), count: BANK, slotLabel: (b, i) => slotName(BANK * b + i), name: nameOf, writable: () => true,
    needs: 'reply', recall, recallNeeds: 'pc', storeNeeds: 'sysex',
    note: 'Store writes over the preset, factory presets too.',
    fetchName: async ({ g }, b, i) => { const h = await readHeaderOf(g, BANK * b + i); return X.isEmpty(h) ? EMPTY : nameOf(h); },
    fetch: async ({ g, ctx, send }, b, i) => { const d = await readPreset(g, BANK * b + i); send(recall(b, i, ctx)); return d; },
    store: (b, i, _ctx, d) => {
      const n = BANK * b + i; const msgs = M.store(n, d);
      if (link.g?.connected && link.g.can?.('reply')) { link.pending.set(n, Uint8Array.from(d)); link.wanted += msgs.length; arm(); }
      return msgs;
    },
  },
  toCommon: presetToCommon, fromCommon: presetFromCommon,
  generator: { exclude: ['Sequencer', 'Clock', 'Arpeggiator', 'Keyboard', 'Pattern A', 'Pattern B', 'Steps A', 'Steps B', 'Assign'] },
};

// ------------------------------------------------------------------ settings
const settingsMsgs = (d) => P.SETTING_IDS.map((i) => M.setting(i, d[i]));
const readSetting = (m) => (m?.cmd === 0x42 && m.data.length >= 2 && P.SETTING_IDS.includes(m.data[0]) ? { id: m.data[0], value: m.data[1] } : null);
const settingsFrom = (msgs, base = P.initSettings()) => { const d = Uint8Array.from(base); let n = 0; for (const r of msgs) { const s = readSetting(X.parse(r)); if (s) { d[s.id] = s.value; n++; } } return n ? d : null; };
const settingsObj = {
  key: 'global', page: 'Settings', icon: '⚙', label: 'Settings', size: P.SETTINGS, init: P.initSettings, params: P.SETTING_PARAMS, cols: 3, autoLoad: true, needs: 'reply',
  fetch: async ({ g }) => { const d = P.initSettings(); for (const i of P.SETTING_IDS) d[i] = (await ask(g, M.settingReq(i), (m) => { const s = readSetting(m); return s?.id === i ? s : null; })).value; return d; },
  sendParam: (p, _v, d) => M.setting(p.offset, d[p.offset]),
  sendAll: { label: 'Send to unit', title: 'Replace the unit\'s settings', build: settingsMsgs },
  toSyx: settingsMsgs, fromSyx: (msgs) => settingsFrom(msgs),
  receive: (raw, d) => (readSetting(X.parse(raw)) ? settingsFrom([raw], d) : null),
};

// ------------------------------------------------------------------ files and dumps
const waveMsgs = (w) => M.waveStore(w.table, w.bytes, w.name);
function libraryItems(msgs) {
  const out = [];
  for (const p of X.presetsIn(msgs)) out.push({ key: `p${p.number}:${out.length}`, label: `Preset ${slotName(p.number)}`, name: nameOf(p.data), object: 'preset', data: p.data, msgs: M.store(p.number, p.data) });
  for (const w of X.wavesIn(msgs)) out.push({ key: `w${w.table}:${out.length}`, label: `User wavetable ${w.table + 1}`, name: w.name, msgs: waveMsgs(w) });
  const s = settingsFrom(msgs);
  if (s) out.push({ key: 'settings', label: 'Settings', name: 'Settings', object: 'global', data: s, msgs: msgs.filter((r) => readSetting(X.parse(r))) });
  return out;
}
const isBlock = (raw) => [0x15, 0x16, 0x17].includes(X.parse(raw)?.cmd);
const isHeader = (raw) => X.parse(raw)?.cmd === 0x52;
const BLOCKS = 146;
const nexts = (n = BLOCKS) => Array.from({ length: n }, (_, i) => M.next(i + 2));
const times = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const fullDump = [
  ...times(X.PRESETS, (n) => {
    const from = BANK * (n >> 7) + 1;
    return { entry: `Presets ${from}-${from + BANK - 1}`, group: 'Presets', label: `Preset ${slotName(n)}`, bytes: () => [M.header(n), M.open(n), ...nexts()], accept: (raw) => isBlock(raw) || isHeader(raw), expect: BLOCKS + 2, timeout: 1500, quiet: 800, seconds: 1.3, retry: 1, preset: n };
  }),
  ...times(16, (t) => ({ entry: 'User wavetables', group: 'User wavetables', optional: true, label: `User wavetable ${t + 1}`, separate: true, bytes: () => [...times(4, (p) => [M.waveOpen(t, p), ...nexts(147)]).flat(), M.waveName(t), ...nexts(147)], accept: isBlock, expect: 5 * 148, timeout: 1500, quiet: 800, seconds: 6.2, wave: t })),
  { group: 'Settings', label: 'Settings', bytes: () => P.SETTING_IDS.map((i) => M.settingReq(i)), accept: (raw) => !!readSetting(X.parse(raw)), expect: P.SETTING_IDS.length, timeout: 1500, quiet: 800, seconds: 0.5, settings: true },
];

/** The dump in the form the unit takes back, its gaps read again; empty places are left out. */
async function afterFullDump({ g, results, client }) {
  const hold = client.hold;
  client.hold = null; // the reads below belong to the dump
  try {
    for (const r of results) {
      const s = r.step;
      if (!r.count || !s) continue;
      let out = [];
      try {
        if (s.settings) out = settingsMsgs(settingsFrom(r.messages));
        else if (s.preset !== undefined) {
          const h = r.messages.map((m) => X.readHeader(X.parse(m))).find((x) => x?.number === s.preset);
          const parts = r.messages.map((m) => X.parse(m)).filter((m) => m.cmd === 0x16 || m.cmd === 0x17);
          const header = h?.header ?? (await readHeaderOf(g, s.preset));
          if (X.isEmpty(header)) { r.step = { ...s, silentOk: true }; } else {
            const d = parts.length === BLOCKS && parts.at(-1).cmd === 0x17 ? X.normalise(header, X.joined(parts.map((m) => X.unpack(m.data)))) : await readPreset(g, s.preset);
            if (d) out = M.store(s.preset, d); else r.step = { ...s, silentOk: true };
          }
        } else if (s.wave !== undefined) {
          const runs = []; // the four parts, then the header: each starts with 15
          for (const m of r.messages.map((x) => X.parse(x))) { if (m.cmd === 0x15) runs.push([]); else runs.at(-1)?.push(X.unpack(m.data)); }
          const bytes = new Uint8Array(X.WAVE_BYTES); let name = null;
          const need = X.PART_BYTES;
          for (let p = 0; p < 5; p++) {
            let d = runs.length === 5 ? X.joined(runs[p]) : new Uint8Array(0);
            if (d.length < need) d = p < 4 ? await X.readBlocks(g, M.waveOpen(s.wave, p)) : null;
            if (p < 4) bytes.set(d.subarray(0, need), p * need); else name = d ? X.waveNameOf(d) : await readTableName(g, s.wave);
          }
          out = M.waveStore(s.wave, bytes, name);
        }
      } catch (err) { if (g.destroyed) return; g.error(err, s.label); }
      r.messages = out.map((m) => Uint8Array.from(m)); r.count = out.length;
      if (!(results.indexOf(r) % 32)) await wait(0);
    }
  } finally { client.hold = hold; }
}

const TEXT = {
  0x15: () => 'start of data', 0x16: () => 'data', 0x17: () => 'last data', 0x18: () => 'ready for the next', 0x19: (d) => `request preset ${slotName((d[0] << 7) | d[1])}${d[2] ? '' : ' (name)'}`,
  0x40: (_d, m) => { const x = X.readValue(m); return x ? `${P.targetName(x.id)} = ${x.value}` : 'value'; }, 0x41: (d) => `request ${P.targetName((d[1] << 8) | d[2])}`,
  0x42: (d) => `setting ${P.SETTING_PARAMS.find((p) => p.offset === d[0])?.label ?? d[0]} = ${d[1]}`, 0x43: (d) => `request setting ${P.SETTING_PARAMS.find((p) => p.offset === d[0])?.label ?? d[0]}`,
  0x52: (_d, m) => { const h = X.readHeader(m); return h ? `preset ${slotName(h.number)} "${nameOf(h.header)}"` : 'preset'; },
  0x54: (d) => `write user wavetable ${d[0] + 1}, part ${d[1] + 1}`, 0x55: (d) => `request user wavetable ${d[0] + 1}, part ${d[1] + 1}`, 0x56: (d) => `write name of user wavetable ${d[0] + 1}`, 0x57: (d) => `request name of user wavetable ${d[0] + 1}`, 0x5b: (d) => `request sample ${d[0] + 1}`,
};
const REQUESTS = new Set([0x18, 0x19, 0x41, 0x43, 0x55, 0x57, 0x5b]);
// a file is the MicroFreak's when it holds a whole write: single blocks carry nothing that tells what they are
const isDump = (raw) => { const m = X.parse(raw); return !!m && !REQUESTS.has(m.cmd); };
const USB = /micro ?freak/i;

export default {
  // the unit's flash is written on the last block and with the name; a preset takes 0.37 s to load, switching the
  // arpeggiator or sequencer 45 ms (OS 5.0.0), and its MIDI buffer holds 256 bytes
  gapAfter: (b) => {
    if ((b[0] & 0xf0) === 0xc0) return 500;
    const m = X.parse(b);
    if (m?.cmd === 0x40) return m.data[1] === 4 && (m.data[2] === 1 || m.data[2] === 9 || m.data[2] === 0) ? 50 : 0;
    return m?.cmd === 0x17 || (m?.cmd === 0x52 && !m.data[2]) ? 600 : 0;
  },
  simulate,
  coverage: 'Edits every value of a preset, with its matrix and two 64-step patterns. Reads and stores the 512 presets. Draws, reads and sends the 16 user wavetables. Sets the unit\'s settings. Checked with its own OS in an emulator, not on hardware.',
  sysex: { manufacturer: [0x00, 0x20, 0x6b], deviceIdDefault: 0x7f },
  deviceId: false,
  ports: { input: USB, output: USB },
  link: ({ input, output }) => {
    const usb = USB.test(output);
    if (usb && USB.test(input)) return { key: 'usb', label: 'USB', can: ['sysex', 'cc', 'pc', 'notes', 'reply'], gap: 8, note: 'Everything works over USB.' };
    return { key: 'din', label: 'MIDI', can: ['sysex', 'cc', 'pc', 'notes'], note: 'Changes, Play and Store work; the unit answers over USB only, so nothing can be read.' };
  },
  linkNeeds: { reply: 'the USB connection' },
  status: (g) => { follow(g); return []; },
  describe: (raw) => { const m = X.parse(raw); return m ? `MicroFreak ${TEXT[m.cmd]?.(m.data, m) ?? 'message'}` : null; },
  prefer: (msgs) => { const w = X.whose(msgs); return w === 'microfreak' ? 2 : w ? 0 : 1; }, // the PolyBrute has the same frame
  recognise: isDump, isOwn: isDump, isRequest: (raw) => REQUESTS.has(X.parse(raw)?.cmd),
  identity: (raw) => raw[5] === 0x00 && raw[6] === 0x20 && raw[7] === 0x6b && raw[8] === 0x06 && raw[10] === 0x06 && raw[11] === 0x01,
  libraryItems,
  objects: [presetObj, settingsObj],
  wavetables: microfreakWavetables(),
  requests: [{ label: 'Settings', bytes: () => P.SETTING_IDS.map((i) => M.settingReq(i)), needs: 'reply' }, { label: 'Name of preset 001', bytes: () => M.header(0), needs: 'reply' }],
  fullDump, afterFullDump,
  _check: check, _link: link,
};
