// E-mu ESI-32 / ESI-2000 / ESI-4000 (one OS for the three; 1.04, 2.10, 3.00, 3.02 read and run: tools/emu/esi, docs/devices/emu-esi.md).
// No message carries a preset's or a sample's settings: MIDI reaches the sixteen channels of the MIDI Mix, the volume, the
// names of what is in memory and on the disks, and samples by the Sample Dump Standard (the Samples page).
//
//   F0 18 20 id 03 lo hi F7            the volume, 0-255 (id: the ESI's own SCSI ID, 5 as it comes)
//   F0 18 20 id 04 F7                  end of remote: any other command makes the ESI send its display text as well
//   F0 18 20 id 05 00 F7               which drives;    05 01 drive: its banks    05 02 | 03 drive bank: presets | samples, drive 7F: the memory
//   F0 18 20 id 12 kind {09 letter "nnn" 20 name 0D} F7    the answer;    11 00: there is no such drive or bank
//   Bn 20 0|1, Cn p                    a preset, 0-255;    Bn 07, Bn 0A: volume and pan of the channel in multimode
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { h, clear, toast } from '../../core/ui/dom.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { programList } from '../generic/program-list.js';

const FAMILY = 'emu-esi', CHANNELS = 16, REC = 4, SIZE = CHANNELS * REC + 1, VOLUME = CHANNELS * REC;
export const PRESETS = 256, SAMPLES = 1000, MEMORY = 0x7f;
export const sys = (id, ...x) => Uint8Array.from([0xf0, 0x18, 0x20, id & 127, ...x, 0xf7]);
const idOf = (ctx) => ctx?.deviceId ?? 5;
export const isUnit = (b) => b?.[0] === 0xf0 && b[1] === 0x18 && b[2] === 0x20 && b[b.length - 1] === 0xf7;
const lim = (v, a, b) => Math.max(a, Math.min(b, v));
const num3 = (n) => String(n).padStart(3, '0');

// ------------------------------------------------------------------ what the ESI holds: names
export const KIND = { drives: 0, banks: 1, presets: 2, samples: 3 };
const LETTER = ['D', 'B', 'P', 'S'];
/** The names of an answer: [{n, name}], or null when it is none of this kind. */
export function namesOf(b, kind) {
  if (!isUnit(b) || b[4] !== 0x12 || b[5] !== kind) return null;
  const text = String.fromCharCode(...b.subarray(6, b.length - 1)), out = [];
  for (const m of text.matchAll(/\t([DBPS])(\d{3}) ([^\r]*)\r/g)) if (m[1] === LETTER[kind]) out.push({ n: Number(m[2]), name: m[3].trimEnd() });
  return out;
}
export const answer = (id, kind, list) => sys(id, 0x12, kind, ...list.flatMap(({ n, name }) => [9, ...[...`${LETTER[kind]}${num3(n)} ${name.padEnd(16)}`].map((c) => c.charCodeAt(0) & 127), 13]));
const isNo = (b) => isUnit(b) && b[4] === 0x11;
/** Ask for names; the ESI goes back to normal afterwards. */
export async function askNames(g, kind, ...where) {
  const id = idOf(g.ctx);
  try {
    const r = await g.client.request(sys(id, 5, kind, ...where), { match: (_m, b) => isNo(b) || namesOf(b, kind) !== null, timeout: 30000 });
    const b = r.raw ?? r;
    if (isNo(b)) throw new Error(kind > KIND.banks ? 'There is no such bank on this disk.' : 'This drive does not answer. Is a disk in it?');
    return namesOf(b, kind);
  } catch (e) {
    if (/time|reply|answer in/i.test(e?.message || '') && where[0] === MEMORY) throw new Error(`The ESI does not answer. Check both MIDI cables and the device ID: it is the ESI's own SCSI ID (now ${id}).`);
    throw e;
  } finally { await g.client.send(sys(id, 4)); }
}
/** The names of the presets or samples in memory, kept for the lists. */
export async function readMemory(g, kind) {
  const key = kind === KIND.presets ? 'preset' : 'sample', list = await askNames(g, kind, MEMORY, 0), have = new Set(list.map((x) => `0:${x.n}`));
  const old = g.slotNames?.[key]; if (old) for (const k of [...old.keys()]) if (!have.has(k)) old.delete(k);
  for (const { n, name } of list) g.setSlotName(key, 0, n, name);
  return list;
}

// ------------------------------------------------------------------ the MIDI Mix: 16 channels
const at = (i) => i * REC;
export const presetMsgs = (ch, n) => [[0xb0 | ch, 32, n >> 7], [0xc0 | ch, n & 127]];
const signed = (v) => (v > 0 ? `+${v}` : String(v));
const LIST = programList({ object: 'preset', count: PRESETS, label: num3 });
export const PARAMS = [
  { key: 'volume', label: 'Volume', group: 'ESI', section: 'main', offset: VOLUME, size: 1, min: 0, max: 255, help: 'The volume of the whole ESI, as its slider sets it' },
  ...Array.from({ length: CHANNELS }, (_, i) => [
    { key: `preset${i + 1}`, label: 'Preset', offset: at(i), size: 2, min: 0, max: PRESETS - 1, ...LIST, get: (d) => d[at(i)] | (d[at(i) + 1] << 7), set: (d, v) => { d[at(i)] = v & 127; d[at(i) + 1] = v >> 7; }, help: 'A preset the ESI does not hold is not taken: the channel keeps its own' },
    { key: `vol${i + 1}`, label: 'Volume', offset: at(i) + 2, size: 1, min: 0, max: 127, cc: 7, help: 'Volume of the channel in the MIDI Mix (CC 7)' },
    { key: `pan${i + 1}`, label: 'Pan', offset: at(i) + 3, size: 1, min: -64, max: 63, format: signed, get: (d) => d[at(i) + 3] - 64, set: (d, v) => { d[at(i) + 3] = v + 64; }, cc: 10, help: 'Pan of the channel in the MIDI Mix (CC 10)' },
  ].map((p) => ({ ...p, group: 'Channel', section: `ch${i + 1}`, ch: i }))).flat(),
];
export function initMix() { const d = new Uint8Array(SIZE); for (let i = 0; i < CHANNELS; i++) { d[at(i) + 2] = 127; d[at(i) + 3] = 64; } d[VOLUME] = 255; return d; }
const volumeMsgs = (v, ctx) => [sys(idOf(ctx), 3, v & 127, v >> 7), sys(idOf(ctx), 4)];
/** The messages of one setting. */
export function paramMsgs(p, d, ctx) {
  if (p.offset === VOLUME) return volumeMsgs(d[VOLUME], ctx);
  const o = at(p.ch);
  return p.cc ? [[0xb0 | p.ch, p.cc, d[p.offset]]] : presetMsgs(p.ch, d[o] | (d[o + 1] << 7));
}
export const mixMsgs = (d, ctx) => PARAMS.flatMap((p) => paramMsgs(p, d, ctx));

function toCommon(d) {
  return {
    model: COMMON_MODEL, kind: 'performance', name: '', keyMode: 'multi',
    parts: Array.from({ length: CHANNELS }, (_, i) => ({ on: true, name: `Channel ${i + 1}`, channel: i, program: { number: d[at(i)] | (d[at(i) + 1] << 7) }, level: d[at(i) + 2] / 127, pan: (d[at(i) + 3] - 64) / 64 })),
    extra: { family: FAMILY, model: FAMILY, mix: toBase64(d), match: hashBytes(d) },
  };
}
function fromCommon(c, base) {
  const d = Uint8Array.from(base?.length === SIZE ? base : initMix()), r = emptyReport();
  if (c?.extra?.family === FAMILY && c.extra.mix) { r.mapped.push('all settings (same model)'); return { data: fromBase64(c.extra.mix), report: r }; }
  (c?.parts || []).forEach((p, k) => {
    if (!p || p.on === false) return;
    const i = Number.isInteger(p.channel) ? p.channel : k; if (i < 0 || i >= CHANNELS) return;
    if (Number.isFinite(p.level)) d[at(i) + 2] = Math.round(lim(p.level, 0, 1) * 127);
    if (Number.isFinite(p.pan)) d[at(i) + 3] = Math.round(lim(p.pan, -1, 63 / 64) * 64) + 64;
    r.mapped.push(`channel ${i + 1}: volume, pan`);
  });
  r.dropped.push('the sounds: the presets are those in the ESI\'s memory');
  return { data: d, report: tidy(r) };
}

const mix = {
  key: 'mix', page: 'MIDI Mix', icon: '⇶', label: 'MIDI Mix', size: SIZE, cols: 3, init: initMix, params: PARAMS, name: () => '', namesFrom: ['preset'],
  sections: [{ key: 'all', label: 'All channels' }, { key: 'main', label: 'Volume' }, ...Array.from({ length: CHANNELS }, (_, i) => ({ key: `ch${i + 1}`, label: `Channel ${i + 1}` }))],
  multi: {
    tab: 'all', label: 'Channels', count: CHANNELS, section: (i) => `ch${i + 1}`, partLabel: (i) => `Channel ${i + 1}`,
    columns: [{ label: 'Preset', params: ['Preset'], role: 'patch' }, { label: 'Volume', params: ['Volume'] }, { label: 'Pan', params: ['Pan'] }],
  },
  note: 'What each MIDI channel plays in multimode. The ESI cannot send these settings back, so the page starts from its values at switch-on and shows what was last sent from here.',
  sendParam: (p, _v, d, ctx) => paramMsgs(p, d, ctx),
  sendAll: { label: 'Send all', title: 'Send the volume and all 16 channels', build: mixMsgs },
  actions: [{ label: 'Read preset names', title: 'Read the names of the presets in memory for the lists', run: async (api) => { const l = await readMemory(api.g, KIND.presets); api.toast(`${l.length} presets in memory.`, 'good', 3000); } }],
  generator: false,
  toCommon, fromCommon,
};

// ------------------------------------------------------------------ the page of names: memory and disks
const pages = [{
  key: 'bank', label: 'Presets and samples', icon: '☰', first: true,
  view(root, g) {
    let gone = false, busy = false;
    const st = { drives: null, drive: null, banks: null, bank: null, presets: null, samples: null, read: false };
    const mem = (key) => [...(g.slotNames?.[key] || [])].map(([k, name]) => ({ n: Number(k.split(':')[1]), name })).sort((a, b) => a.n - b.n);
    async function run(what, f) {
      if (busy) return; if (!g.connected && !g.demo) { toast('Choose the MIDI ports on the Connect page first.', 'warn'); return; }
      busy = true; g.setBusy?.(1, what);
      try { await f(); } catch (e) { if (!gone) g.error(e, what); } finally { busy = false; g.setBusy?.(0); if (!gone) render(); }
    }
    const readAll = () => run('Reading names', async () => { await readMemory(g, KIND.presets); await readMemory(g, KIND.samples); st.read = true; });
    const readDrives = () => run('Looking for drives', async () => { st.drives = await askNames(g, KIND.drives); st.drive = st.banks = st.bank = null; });
    const openDrive = (n) => run('Reading the banks', async () => { st.drive = n; st.banks = st.bank = null; st.banks = await askNames(g, KIND.banks, n); });
    const openBank = (n) => run('Reading the bank', async () => { st.bank = n; st.presets = st.samples = null; st.presets = await askNames(g, KIND.presets, st.drive, n); st.samples = await askNames(g, KIND.samples, st.drive, n); });
    function choose({ n, name }) {
      if (!g.connected && !g.demo) { toast('Choose the MIDI ports on the Connect page first.', 'warn'); return; }
      for (const m of presetMsgs(g.channel & 15, n)) g.client.send(Uint8Array.from(m)).catch((e) => g.error(e, 'Send'));
      toast(`Preset ${num3(n)} ${name} on channel ${(g.channel & 15) + 1}.`, 'info', 2500);
    }
    const chip = (x, on, title, onclick, no = num3(x.n)) => h(`button.btn.small${on ? '.primary' : ''}`, { title, onclick }, `${no} ${x.name}`);
    const row = (...x) => h('div.row', { style: 'flex-wrap:wrap;gap:6px' }, ...x);
    const list = (l, none) => (l.length ? row(l.map((x) => h('span.badge', `${num3(x.n)} ${x.name}`))) : h('p.muted', none));
    function render() {
      const presets = mem('preset'), samples = mem('sample');
      clear(root).append(
        h('div.card', h('div.row', h('h2', 'In memory'), h('span.grow'), h('button.btn.primary', { onclick: readAll, title: 'Read the names of the presets and samples in memory' }, 'Read names')),
          h('h3', `Presets (${presets.length})`), presets.length ? row(presets.map((x) => chip(x, false, `Select it on MIDI channel ${(g.channel & 15) + 1} (program change)`, () => choose(x)))) : h('p.muted', st.read ? 'None.' : 'Not read yet.'),
          h('h3', `Samples (${samples.length})`), list(samples, st.read ? 'None.' : 'Not read yet.'),
          h('p.small.muted', 'The Samples page sends and receives them by these numbers (001-999): a free number adds a sample, a used one replaces it. The memory is empty after switching off.')),
        h('div.card', h('div.row', h('h2', 'Disks'), h('span.grow'), h('button.btn', { onclick: readDrives, title: 'Ask which drives the ESI has' }, 'Read drives')),
          h('p.small.muted', 'Shows what is on them. Load a bank on the ESI itself: it replaces the memory.'),
          st.drives && (st.drives.length ? row(st.drives.map((x) => chip(x, x.n === st.drive, 'Show its banks', () => openDrive(x.n), x.n))) : h('p.muted', 'No drives.')),
          st.banks && [h('h3', `Banks (${st.banks.length})`), row(st.banks.map((x) => chip(x, x.n === st.bank, 'Show its presets and samples', () => openBank(x.n))))],
          st.bank !== null && st.presets && [h('h3', `Presets (${st.presets.length})`), list(st.presets, 'None.')],
          st.bank !== null && st.samples && [h('h3', `Samples (${st.samples.length})`), list(st.samples, 'None.')]));
    }
    const off = g.on?.('names', (k) => { if (!busy && (k === 'preset' || k === 'sample')) render(); });
    render();
    return { destroy() { gone = true; off?.(); } };
  },
}];

// ------------------------------------------------------------------ demo mode: an ESI in multimode with a small bank
const demoWave = (n) => Int16Array.from({ length: 4000 }, (_, i) => Math.round(20000 * Math.sin((2 * Math.PI * i * n) / 100) * Math.exp(-i / 1500)));
export function simulate() {
  const named = (l) => new Map(l.map((name, i) => [i, name]));
  const st = {
    id: 5, volume: 255, remote: false, mix: initMix(), loaded: [], out: null,
    presets: named(['Demo Strings', 'Demo Bass', 'Demo Kit']), samples: new Map([[1, 'Demo Wave 1'], [2, 'Demo Wave 2'], [3, 'Demo Hit']]),
    waves: new Map([[1, demoWave(1)], [2, demoWave(2)], [3, demoWave(5)]]),
    drives: { 1: { name: 'DEMO DISK', banks: { 0: ['First Bank', ['Demo Strings', 'Demo Bass', 'Demo Kit'], ['Demo Wave 1', 'Demo Wave 2']], 1: ['Second Bank', ['Demo Organ'], ['Demo Pipe']] } } },
  };
  const listOf = (m) => [...m].map(([n, name]) => ({ n: Number(n), name })), l7 = (v, n) => Array.from({ length: n }, (_, i) => (v >> (7 * i)) & 127);
  const lamps = () => sys(0, 0x10, 0x0a, 0, 0x7e, 3, 0), hand = (sub, n) => Uint8Array.from([0xf0, 0x7e, 0, sub, n & 127, 0xf7]);
  const packet = (w, n) => { const d = Array.from({ length: 40 }, (_, i) => { const v = ((w[n * 40 + i] ?? 0) + 32768) & 0xffff; return [(v >> 9) & 127, (v >> 2) & 127, (v << 5) & 0x60]; }).flat(), m = [0x7e, 0, 2, n & 127, ...d]; return Uint8Array.from([0xf0, ...m, m.reduce((a, b) => a ^ b) & 127, 0xf7]); };
  function catalogue(kind, drive, bank) {
    const no = [sys(st.id, 0x11, 0)], ok = (k, l) => answer(st.id, k, l);
    if (kind === 0) return [ok(0, Object.entries(st.drives).map(([n, x]) => ({ n: Number(n), name: x.name })))];
    if (kind >= 2 && drive === MEMORY) return [kind !== 3 && ok(2, listOf(st.presets)), kind !== 2 && ok(3, listOf(st.samples))].filter(Boolean);
    const dr = st.drives[drive], b = dr?.banks[bank]; if (!dr) return no;
    if (kind === 1) return [ok(1, Object.entries(dr.banks).map(([n, x]) => ({ n: Number(n), name: x[0] })))];
    if (!b) return no;
    return [kind !== 3 && ok(2, b[1].map((name, n) => ({ n, name }))), kind !== 2 && ok(3, b[2].map((name, n) => ({ n: n + 1, name })))].filter(Boolean);
  }
  return {
    state: st,
    handle(b) {
      const s = b[0] & 0xf0, c = b[0] & 15;
      if (s === 0xb0) { if (b[1] === 32) st.high = { ...st.high, [c]: b[2] }; else if (b[1] === 7) st.mix[at(c) + 2] = b[2]; else if (b[1] === 10) st.mix[at(c) + 3] = b[2]; return []; }
      if (s === 0xc0) { const hi = st.high?.[c] ?? 0; if (st.presets.has(hi * 128 + b[1])) { st.mix[at(c)] = b[1]; st.mix[at(c) + 1] = hi; } return []; }
      if (b[0] !== 0xf0) return [];
      if (isUnit(b) && b[3] === st.id && b[4] < 6) {
        st.remote = b[4] !== 4;
        if (b[4] === 3) st.volume = b[5] | (b[6] << 7);
        return b[4] === 5 ? [...catalogue(b[5], b[6], b[7]), lamps()] : [];
      }
      if (b[1] !== 0x7e) return [];
      if (b[3] === 3) { // a sample is asked for
        const n = b[4] | (b[5] << 7), w = st.waves.get(n); if (!w) return [hand(0x7d, 0)];
        st.out = { w, next: 0 };
        return [Uint8Array.from([0xf0, 0x7e, 0, 1, ...l7(n, 2), 16, ...l7(22676, 3), ...l7(w.length, 3), ...l7(0, 3), ...l7(w.length - 1, 3), 0x7f, 0xf7])];
      }
      if (b[3] === 0x7f && st.out) { const { w, next } = st.out; if (next * 40 >= w.length) { st.out = null; return []; } st.out.next++; return [packet(w, next)]; }
      if (b[3] === 1) { // a sample comes
        let n = b[4] | (b[5] << 7); if (!n) for (n = 1; st.samples.has(n);) n++;
        st.in = { n, w: new Int16Array(b[10] | (b[11] << 7) | (b[12] << 14)), next: 0 };
        return [hand(0x7f, 0)];
      }
      if (b[3] === 2 && st.in) {
        const { w, n } = st.in, p = st.in.next++;
        for (let i = 0; i < 40 && p * 40 + i < w.length; i++) w[p * 40 + i] = ((b[5 + 3 * i] << 9) | (b[6 + 3 * i] << 2) | (b[7 + 3 * i] >> 5)) - 32768;
        if ((p + 1) * 40 >= w.length) { st.waves.set(n, w); if (!st.samples.has(n)) st.samples.set(n, 'Untitled Sample'); st.in = null; }
        return [hand(0x7f, b[4])]; // (the ESI says WAIT, 7C, before each)
      }
      return [];
    },
  };
}

// ------------------------------------------------------------------ monitor text
const WHAT = ['drives', 'banks', 'presets', 'samples', 'presets and samples'];
function describe(b) {
  if (!isUnit(b)) return null;
  const place = (d) => (d === MEMORY ? 'in memory' : `on drive ${d}`);
  switch (b[4]) {
    case 3: return `ESI: volume ${b[5] | (b[6] << 7)}`;
    case 4: return 'ESI: end of remote';
    case 5: return `ESI: ask for the ${WHAT[b[5]] ?? 'names'}${b[5] ? ` ${place(b[6])}` : ''}`;
    case 0x10: return 'ESI: its display and lamps';
    case 0x11: return 'ESI: no such drive or bank';
    case 0x12: return `ESI: names of ${WHAT[b[5]] ?? '?'} (${namesOf(b, b[5])?.length ?? 0})`;
    default: return null;
  }
}

const def = {
  sdsFirst: 1,
  coverage: 'Sets the preset, volume and pan of the 16 MIDI Mix channels and the volume, reads the names of the presets and samples in memory and on the disks, and sends and receives samples. The ESI\'s OS has no message for the settings inside a preset or a sample: those stay on its panel. Checked against its own OS (1.04 to 3.02) running in an emulator, not yet on a real ESI.',
  sysex: { manufacturer: [0x18], deviceIdDefault: 5 },
  identity: false, // it does not answer the identity request
  minGap: 5,
  unitSetup: [
    { name: 'Multimode', value: 'On', where: 'The panel button whose page starts with "MIDI Channel: 01"', need: 'the MIDI Mix page: a preset for each channel.', required: true, more: 'Master, 9, 6, Boot in Multi: yes makes it start that way.' },
    { name: 'Rcv Prog Change', value: 'on', where: 'Master, 9 MIDI, 2 MIDI Globals', need: 'choosing presets from here.', required: true, more: 'On as it comes. OS 1.04 has no such setting: it always takes them.' },
    { name: 'MIDI volume & pan to MIDI Mix', value: 'yes', where: 'Master, 9 MIDI, 5 MIDI Volume/Pan', need: 'volume and pan of the channels.', more: 'Yes as it comes.' },
    { name: 'Magic Preset', value: 'Off', where: 'Master, 9 MIDI, 3 MIDI Load Bank', need: 'choosing presets safely.', required: true, more: 'Off as it comes. When set, that preset number followed by another loads a bank from disk over the memory.' },
    { name: 'SCSI ID of the ESI', value: 'The device ID on this page (5)', where: 'Master, 7 Disk Utilities, 0 SCSI Setup', need: 'names and volume.', more: 'The ESI answers only to its own SCSI ID. It is 5 as it comes.' },
  ],
  recognise: (b) => isUnit(b) && b[4] === 0x12,
  isOwn: isUnit,
  isRequest: (b) => isUnit(b) && b[4] < 6,
  describe, simulate,
  libraryItems: (msgs) => msgs.filter(isUnit).map((m, i) => ({ key: `n${i}`, label: describe(m) ?? 'ESI message', name: '', object: null, msgs: [m] })),
  objects: [mix], pages,
  midiNotes: [
    'Notes 21-108, velocity, pitch bend, pressure, CC 1, 4, 5, 6 (Mod, Pedal, MIDI A, MIDI B as it comes), CC 64 and 65 (footswitches), CC 120, 121, 123.',
    'CC 32 (0 or 1) and a program change choose presets 000-255.',
  ],
};
def._test = { simulate, mixMsgs, toCommon, fromCommon };
export default def;
