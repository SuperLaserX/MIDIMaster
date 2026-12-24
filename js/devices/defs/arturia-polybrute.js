// Arturia PolyBrute and PolyBrute 12, OS 3.1.1: presets with their two sounds, matrix, sequence and motion, and the settings.
// Messages and memory layout: arturia-polybrute-codec.js; parameters: -params.js; docs/devices/arturia-polybrute.md.
//
// The unit takes and answers everything over its second USB MIDI port. Its first one takes presets and controllers but answers
// nothing there; the MIDI sockets carry controllers, programs and notes only.

import { byteName, ALNUM } from '../generic/namefield.js';
import { toast } from '../../core/ui/dom.js';
import * as X from './arturia-polybrute-codec.js';
import * as P from './arturia-polybrute-params.js';
import * as L from './arturia-polybrute-live.js';
import { presetToCommon, presetFromCommon } from './arturia-polybrute-translate.js';
import { simulate } from './arturia-polybrute-sim.js';

const { M } = X;
const { BANK, PLAYING } = X;
const chars = `${ALNUM}._-`;
const NAME = { ...byteName({ at: X.AT.name, length: X.NAME, pad: 0 }), chars, help: 'Letters, digits, space, dot, underscore and hyphen. The name goes to the unit with Store' };
const DESIGNER = { ...byteName({ at: X.AT.designer, length: X.DESIGNER, pad: 0 }), chars, label: 'Designer', help: 'Who made the sound. It goes to the unit with Store' };
const nameOf = (d) => NAME.get(d).trim();
const EMPTY = '(empty)';
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
const slotOf = (b, i) => BANK * b + i;
const placeOf = (d) => { const n = d[X.AT.slot] | (d[X.AT.slot + 1] << 8); return n < X.PRESETS ? n : 0; };

async function ask(g, bytes, take, timeout = 1500) {
  const r = await g.client.request(Uint8Array.from(bytes), { match: (_m, raw) => !!take(X.parse(raw)), timeout });
  return take(X.parse(Uint8Array.from(r.raw ?? r)));
}

// ------------------------------------------------------------------ what was stored, checked
// The unit answers each message of a write; a block lost on the way it does not notice. Stored presets whose answers did not
// all come are read back once the port is quiet, and written again when they differ.
const link = { g: null, pending: new Map(), acks: 0, wanted: 0, timer: null, off: null };
const CHECK_AFTER = 2500;
const FIXED = X.AT.name; // the header's first bytes are the unit's own
const same = (a, b) => !!a && b.subarray(FIXED).every((v, i) => i + FIXED === X.AT.by || i + FIXED === X.AT.flags || a[FIXED + i] === v);
async function check() {
  const { g } = link;
  const list = [...link.pending]; const all = link.acks >= link.wanted;
  link.pending = new Map(); link.acks = 0; link.wanted = 0;
  if (all || !g || g.destroyed || !g.can?.('reply')) return;
  const bad = [];
  for (const [n, d] of list) {
    try {
      if (same(await X.readPreset(g, n), d)) continue;
      await X.writeAcked(g, M.store(n, d));
      if (!same(await X.readPreset(g, n), d)) bad.push(n);
    } catch (err) { if (err?.cancelled || g.destroyed) return; bad.push(n); }
  }
  if (bad.length) toast(`Not stored correctly: ${bad.slice(0, 6).map(X.slotName).join(', ')}${bad.length > 6 ? '...' : ''}. Store ${bad.length === 1 ? 'it' : 'them'} again.`, 'bad', 10000);
}
function arm() { clearTimeout(link.timer); if (link.pending.size) link.timer = setTimeout(() => { check().catch(() => {}); }, CHECK_AFTER); }

/** A change made on the unit, put into the preset shown: its NRPN messages, or the knobs' controllers. */
function heard(st, d, raw, ctx) {
  const v = X.nrpnIn(st, raw);
  if (v) { const p = X.paramOf(v.number); if (!p) return false; X.putValue(d, p.group, p.i, X.liveValue(p.group, v.value)); return true; }
  return [6, 38, 98, 99].includes(raw[1]) ? false : ctx?.link?.key === 'usb' ? false : L.applyCc(d, raw[1], raw[2]);
}
function follow(g) {
  if (link.g === g) return;
  link.off?.(); clearTimeout(link.timer);
  Object.assign(link, { g, pending: new Map(), acks: 0, wanted: 0 });
  if (!g.transport?.on) { link.off = null; return; }
  let drawn = null; const st = {};
  const a = g.transport.on('sysex', (raw) => { if (link.pending.size && X.parse(raw)?.cmd === 0x18) { link.acks++; arm(); } });
  const b = g.transport.on('midi', (raw) => {
    const d = g.objectData?.preset;
    if ((raw[0] & 0xf0) !== 0xb0 || !d || !heard(st, d, raw, g.ctx)) return;
    drawn ??= setTimeout(() => { drawn = null; g.emit?.('object', 'preset'); }, 80);
  });
  link.off = () => { a?.(); b?.(); clearTimeout(drawn); };
}

// ------------------------------------------------------------------ preset
const channel = (ctx) => { const c = ctx?.loaded?.has?.('global') ? ctx.data?.global?.[0x21] : undefined; return c < 16 ? c : ctx?.channel ?? 0; };
const recall = (b, i, ctx) => [[0xb0 | channel(ctx), 0, b], [0xc0 | channel(ctx), i]];
/** The changed words as the connection carries them: every parameter over USB, the knobs over MIDI. */
function live(ids, d, ctx) {
  const ch = channel(ctx); const din = ctx?.link && ctx.link.key !== 'usb';
  const out = ids.flatMap(([g, i]) => {
    const v = X.valueOf(d, g, i);
    if (!din) return X.nrpn(ch, X.nrpnOf(g, i), v);
    const cc = L.ccFor(ch, g, i, v);
    if (cc && (g === 'A' || g === 'B')) X.putValue(d, 'C', 22, g === 'B' ? 0x7fff : 0); // the morph goes with it
    return cc ?? [];
  });
  return out.length ? out : null;
}
/** Puts a preset into the sound playing, each block answered. */
const audition = (g, d) => X.writeAcked(g, M.store(PLAYING, d));
async function readPlace(g, n) {
  const d = await X.readPreset(g, n);
  if (!d) throw new Error(`Preset ${X.slotName(n)} is empty.`);
  return d;
}
function motionCard({ data }) {
  const [o, n] = X.MOTION;
  const v = Array.from({ length: n }, (_, i) => X.word(data, o + 2 * i));
  if (v.every((x) => x === v[0])) { const p = document.createElement('p'); p.className = 'muted'; p.textContent = 'No movement recorded.'; return p; }
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 1024 120'); svg.setAttribute('preserveAspectRatio', 'none'); svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', 'The recorded movement');
  svg.style.cssText = 'width:100%;height:120px;display:block';
  const line = (points, w, op) => { const e = document.createElementNS(NS, 'polyline'); e.setAttribute('points', points); e.setAttribute('fill', 'none'); e.setAttribute('stroke', 'currentColor'); e.setAttribute('stroke-width', w); e.setAttribute('stroke-opacity', op); e.setAttribute('vector-effect', 'non-scaling-stroke'); svg.append(e); };
  line('0,60 1024,60', 1, 0.3);
  line(v.map((x, i) => `${i},${(60 - (x * 58) / 32768).toFixed(1)}`).join(' '), 1.5, 1);
  return svg;
}
const copySide = (from, to) => ({ label: `Copy ${from} to ${to}`, title: `Sound ${to} becomes Sound ${from}, with its matrix amounts; into the sound playing`, needs: 'sysex', run: ({ setData, data, send }) => {
  const d = Uint8Array.from(data); const a = X.at(from, 0); d.set(data.subarray(a, a + 2 * 235), X.at(to, 0)); setData(d); send(M.store(PLAYING, d));
} });
/** The 64 steps empty, the matrix arp's steps kept. */
function clearSteps({ setData, data }) {
  const d = Uint8Array.from(data); const start = X.initPreset();
  for (let s = 0; s < X.STEPS; s++) { const o = X.SEQ_AT + X.STEP * s; const arp = d[o + 24] & 0xe0; d.set(start.subarray(o, o + X.STEP), o); d[o + 24] = (start[o + 24] & 0x1f) | arp; }
  d[X.SIZE - 1] = 0xaa; setData(d);
}
const STORED = 'Heard and kept with Send to the sound playing or Store.';

const presetObj = {
  key: 'preset', page: 'Preset', icon: '◆', label: 'Preset', size: X.SIZE, init: X.initPreset, params: P.PARAMS, sections: P.SECTIONS, layout: P.LAYOUT, cols: 3,
  groupInfo: {
    Steps: P.stepGrid, 'Matrix arp steps': P.arpGrid, Tracks: { note: STORED }, Preset: { note: 'Kept with Store.' },
    'Motion recorder': { wide: true, draw: motionCard }, 'Between VCOs and filters': { envelope: false }, 'LFO 3': { envelope: false }, Glide: { envelope: false },
  },
  note: 'Changes play at once. Names, the category and the steps take effect with Send to the sound playing or Store.',
  name: nameOf, setName: (d, n) => NAME.set(d, n),
  nameField: [{ ...NAME, keys: Array.from({ length: X.NAME }, (_, i) => `name${i}`) }, { ...DESIGNER, keys: Array.from({ length: X.DESIGNER }, (_, i) => `name${X.NAME + i}`) }],
  fetch: ({ g }) => readPlace(g, PLAYING), needs: 'reply',
  sendParam: (p, _v, d, ctx) => { const ids = p.sent ? p.sent() : p.stored ? [] : p.ids ?? []; return ids.length ? live(ids, d, ctx) : null; },
  sendAll: { label: 'Send to the sound playing', title: 'Replace the sound playing, its sequence too; nothing is stored', needs: 'sysex', build: (d) => M.store(PLAYING, d) },
  toSyx: (d) => M.store(placeOf(d), d),
  fromSyx: (msgs) => X.presetsIn(msgs)[0]?.data ?? null,
  actions: [
    { label: 'Init', title: 'The unit\'s own starting preset, into the sound playing', needs: 'sysex', run: (api) => { const d = X.initPreset(); api.setData(d); api.send(M.store(PLAYING, d)); } },
    copySide('A', 'B'), copySide('B', 'A'),
    { label: 'Clear sequence', title: 'All 64 steps empty; heard with Send to the sound playing or Store', run: clearSteps },
  ],
  slots: {
    label: 'Presets', banks: Array.from({ length: 8 }, (_, b) => [b, `Bank ${b + 1}`]), count: BANK, slotLabel: (b, i) => X.slotName(slotOf(b, i)), name: nameOf, writable: () => true,
    needs: 'reply', storeNeeds: 'sysex', recall,
    note: 'Store writes over the preset, factory presets too, even with the Memory Protection switch on.',
    play: async ({ g, ctx, send }, b, i) => { if (ctx?.link?.key === 'usb') await audition(g, await readPlace(g, slotOf(b, i))); else send(recall(b, i, ctx)); },
    fetchName: async ({ g }, b, i) => { const h = await X.readBlocks(g, M.open(slotOf(b, i), 0)); return h[X.AT.name] === 0xff ? EMPTY : nameOf(h); },
    fetch: async ({ g, ctx, send }, b, i) => { const d = await readPlace(g, slotOf(b, i)); if (ctx?.link?.key === 'usb') await audition(g, d); else send(recall(b, i, ctx)); return d; },
    store: (b, i, _ctx, d) => {
      const n = slotOf(b, i); const msgs = M.store(n, d);
      if (link.g?.connected && link.g.can?.('reply')) { link.pending.set(n, Uint8Array.from(d)); link.wanted += msgs.length; arm(); }
      return msgs;
    },
  },
  toCommon: presetToCommon, fromCommon: presetFromCommon,
  generator: { exclude: ['Preset', 'Zones', 'Hold', 'Controllers', 'Motion recorder', 'Tracks', 'Steps', 'Matrix arp steps'] },
};

// ------------------------------------------------------------------ settings
const settingsMsgs = (d) => P.SETTING_IDS.map((i) => M.setting(i, d[i]));
const readSetting = (m) => (m?.cmd === 0x42 && m.data.length >= 2 && P.SETTING_IDS.includes(m.data[0]) ? { id: m.data[0], value: m.data[1] } : null);
const settingsFrom = (msgs, base = P.initSettings()) => { const d = Uint8Array.from(base); let n = 0; for (const r of msgs) { const s = readSetting(X.parse(r)); if (s) { d[s.id] = s.value; n++; } } return n ? d : null; };
const settingsObj = {
  key: 'global', page: 'Settings', icon: '⚙', label: 'Settings', size: P.SETTINGS, init: P.initSettings, params: P.SETTING_PARAMS, cols: 3, autoLoad: true, needs: 'reply',
  fetch: async ({ g }) => { const d = P.initSettings(); for (const i of P.SETTING_IDS) d[i] = (await ask(g, M.settingReq(i), (m) => { const s = readSetting(m); return s?.id === i ? s : null; })).value; return d; },
  sendParam: (p, _v, d) => M.setting(p.offset, d[p.offset]),
  sendAll: { label: 'Send to unit', title: 'Replace the unit\'s settings', needs: 'sysex', build: settingsMsgs },
  toSyx: settingsMsgs, fromSyx: (msgs) => settingsFrom(msgs),
  receive: (raw, d) => (readSetting(X.parse(raw)) ? settingsFrom([raw], d) : null),
  multi: {
    page: 'MIDI channels', label: 'Zones', count: 2, section: (i) => ['upper', 'lower'][i], partLabel: (i) => ['Upper', 'Lower'][i],
    columns: [{ label: 'Input channel', params: ['Input Channel (upper)', 'Input Channel (lower)'], role: 'channel' }, { label: 'Output channel', params: ['Output Channel (upper)', 'Output Channel (lower)'] }],
    note: 'The lower zone plays when the preset\'s Timbrality is Layer or Split.',
  },
};

// ------------------------------------------------------------------ files and dumps
function libraryItems(msgs) {
  const out = X.presetsIn(msgs).map((p, k) => { const label = p.number === PLAYING ? 'Sound playing' : `Preset ${X.slotName(p.number)}`; return { key: `p${p.number}:${k}`, label, name: nameOf(p.data) || label, object: 'preset', data: p.data, msgs: M.store(p.number, p.data) }; });
  const s = settingsFrom(msgs);
  if (s) out.push({ key: 'settings', label: 'Settings', name: 'Settings', object: 'global', data: s, msgs: msgs.filter((r) => readSetting(X.parse(r))) });
  return out;
}
const isBlock = (raw) => [0x15, 0x16, 0x17].includes(X.parse(raw)?.cmd);
const nexts = (n) => Array.from({ length: n }, (_, i) => M.next(i + 2));
const ANSWERS = X.BLOCKS.reduce((a, n) => a + n + 1, 0);
const fullDump = [
  ...Array.from({ length: X.PRESETS }, (_, n) => ({
    entry: `Bank ${Math.floor(n / BANK) + 1}`, group: 'Presets', label: `Preset ${X.slotName(n)}`, preset: n,
    bytes: () => X.BLOCKS.flatMap((c, kind) => [M.open(n, kind), ...nexts(c)]), accept: isBlock, expect: ANSWERS, timeout: 1500, quiet: 800, seconds: 1.8, retry: 1,
  })),
  { group: 'Settings', label: 'Settings', bytes: () => P.SETTING_IDS.map((i) => M.settingReq(i)), accept: (raw) => !!readSetting(X.parse(raw)), expect: P.SETTING_IDS.length, timeout: 1500, quiet: 800, seconds: 0.5, settings: true },
];
/** The dump in the form the unit takes back, its gaps read again; empty places are left out. */
async function afterFullDump({ g, results, client }) {
  const { hold } = client;
  client.hold = null; // the reads below belong to the dump
  try {
    for (const [k, r] of results.entries()) {
      const s = r.step;
      if (!r.count || !s) continue;
      let out = [];
      try {
        if (s.settings) out = settingsMsgs(settingsFrom(r.messages));
        else if (s.preset !== undefined) {
          const parts = X.readParts(r.messages);
          const d = parts ? X.assemble(...parts) : await X.readPreset(g, s.preset);
          if (d) out = M.store(s.preset, d); else r.step = { ...s, silentOk: true };
        }
      } catch (err) { if (g.destroyed) return; g.error(err, s.label); }
      r.messages = out.map((m) => Uint8Array.from(m)); r.count = out.length;
      if (!(k % 32)) await wait(0);
    }
  } finally { client.hold = hold; }
}

// ------------------------------------------------------------------ messages
const PART = ['name', 'sound', 'sequence'];
const place = (d) => (d[0] === 127 ? 'sound playing' : `preset ${X.slotName(slotOf(d[0], d[1]))}`);
const setting = (i) => P.SETTING_PARAMS.find((p) => p.offset === i)?.label ?? i;
const TEXT = {
  0x15: () => 'start of data', 0x16: () => 'data', 0x17: () => 'last data', 0x18: () => 'ready for the next', 0x19: (d) => `request ${place(d)}, ${PART[d[2]] ?? 'part'}`,
  0x42: (d) => `setting ${setting(d[0])} = ${d[1]}`, 0x43: (d) => `request setting ${setting(d[0])}`, 0x52: (d) => `write ${place(d)}, ${PART[d[2]] ?? 'part'}`,
};
// the MicroFreak speaks the same frame: both claim its messages, and prefer() tells whose they are
const REQUESTS = new Set([0x18, 0x19, 0x41, 0x43, 0x55, 0x57, 0x5b]);
const isDump = (raw) => { const m = X.parse(raw); return !!m && !REQUESTS.has(m.cmd); };
const NAMES = /poly ?brute/i;
const SECOND = /poly ?brute.*vst|MIDI(IN|OUT)2 \(poly ?brute/i;

export default {
  // the unit writes its flash after each part of a preset, loads a preset in under 0.4 s, and its MIDI buffer holds 4096 bytes
  gapAfter: (b) => ((b[0] & 0xf0) === 0xc0 ? 400 : X.parse(b)?.cmd === 0x17 && b[5] === 0x7f ? 400 : 0),
  simulate,
  coverage: 'Edits every value of a preset: both sounds, the 32 by 12 matrix, effects, the 64-step sequence and the matrix arp. Reads and stores the 768 presets. Sets the unit\'s settings. Checked with its own OS in an emulator, not on hardware.',
  sysex: { manufacturer: [0x00, 0x20, 0x6b], deviceIdDefault: 0x7f },
  deviceId: false,
  ports: { input: SECOND, output: SECOND },
  link: ({ input, output }) => {
    const model = /poly ?brute ?12/i.test(output) ? 12 : NAMES.test(output) ? 6 : undefined;
    if (SECOND.test(output) && SECOND.test(input)) return { key: 'usb', label: 'USB, second port', can: ['sysex', 'nrpn', 'cc', 'notes', 'reply'], gap: 8, model, note: 'Everything works here.' };
    if (NAMES.test(output)) return { key: 'usb1', label: 'USB, first port', can: ['sysex', 'cc', 'pc', 'notes', ...(SECOND.test(input) ? ['reply'] : [])], gap: 8, model, note: 'Select the unit\'s second USB port (VST, or MIDIIN2 / MIDIOUT2) for both directions: only there every change plays at once.' };
    return { key: 'din', label: 'MIDI', can: ['cc', 'pc', 'notes'], note: 'The knobs\' controllers and Play work. Reading, storing and every other change need USB. A change to Sound A or B turns the Morph to that sound.' };
  },
  linkNeeds: { reply: 'the unit\'s second USB port', sysex: 'the USB connection', nrpn: 'the unit\'s second USB port', pc: 'the MIDI sockets or the first USB port' },
  unitSetup: [{ name: 'Enable CC on Knobs', value: 'On', where: 'Settings > Global > MIDI', need: 'live changes over MIDI.', when: 'on the MIDI sockets', more: 'Not needed over USB. The Settings page sets it over USB too.' }],
  status: (g) => { follow(g); return []; },
  describe: (raw) => { const m = X.parse(raw); return m ? `PolyBrute ${TEXT[m.cmd]?.(m.data) ?? 'message'}` : null; },
  recognise: isDump, isOwn: isDump, isRequest: (raw) => REQUESTS.has(X.parse(raw)?.cmd),
  prefer: (msgs) => { const w = X.whose(msgs); return w === 'polybrute' ? 2 : w ? 0 : 1; },
  identity: (raw) => raw[5] === 0x00 && raw[6] === 0x20 && raw[7] === 0x6b && raw[8] === 0x04 && raw[10] === 0x04 && raw[11] === 0x06,
  libraryItems,
  objects: [presetObj, settingsObj],
  requests: [{ label: 'Settings', bytes: () => P.SETTING_IDS.map((i) => M.settingReq(i)), needs: 'reply' }, { label: 'Name of preset 1.A1', bytes: () => M.open(0, 0), needs: 'reply' }],
  fullDump, afterFullDump,
  _check: check, _link: link,
};
