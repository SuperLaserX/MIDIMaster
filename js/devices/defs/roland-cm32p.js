// Roland CM-32P, also the PCM half of the CM-64 (model 16h, 3-byte addresses, always device 17). Everything comes from its OS 1.00 run
// in an emulator (tools/roland/la/cm32p.mjs, tests/roland-cm32p-emu.test.js) and Roland's owner's manual; docs/devices/roland-cm32p.md.
//
//   50 00 00  the six parts, 21 bytes each      51 00 00  patch memory, 128 x 19      52 00 00  system, 17 bytes      7F 00 00  reset
//
// The OS takes DT1 only and never sends a byte: nothing can be read. The editor holds what the unit has at power on plus what was sent
// from here, and always sends whole blocks (a part, the system), so that unit and editor cannot drift apart.
//
// Three faults of OS 1.00 matter:
// - the first write to the patch memory fills all of it, patches 66-128 with shifted garbage (5809h): the editor sends 65-128 with it;
// - every write to the system area sets the partial reserves of parts 2-6 to 0 (5941h);
// - a part silent for want of its PCM card stays silent after a reset (flag 397Eh): Reset sends the parts again.

import { dt1, parseDt1, intToAddr, addrToInt } from '../../core/midi/roland.js';
import { writeParam } from '../../core/model/memmap.js';
import { TONES, CARDS, TYPES } from './roland-cm32p-tones.js';
import { cm32pTranslator } from './roland-cm32p-translate.js';

export const MODEL = [0x16];
export const AT = { parts: 0x50 << 14, patches: 0x51 << 14, system: 0x52 << 14, reset: 0x7f << 14 };
export const PART = 21, PATCH = 19, COUNT = 128, SETUP = 6 * PART + 15; // the parts, then system bytes 1-15
const PARTS = [0, 1, 2, 3, 4, 5];
const SYS = 6 * PART - 1; // system byte n (1-15) is at SYS + n of the setup
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const noteName = (n) => `${NOTES[n % 12]}${Math.floor(n / 12) - 1}`;
const list = (texts) => texts.map((t, i) => [i, t]);
const signed = (n) => (n > 0 ? `+${n}` : String(n));
const DEV = 0x10;

// ------------------------------------------------------------------ the unit at power on
const TOP = [1, 127, 24, 100, 12, 127, 127, 3, 1, 15, 127, 127, 127, 15, 15, 15, 15, 15, 50, 127, 100]; // the OS's own limits (57BCh)
const TOP_SYS = [127, 3, 7, 7, 31, 31, 31, 31, 31, 31, 16, 16, 16, 16, 16, 16, 100];
/** The tones of programs 1-64; 65-128 play the card's tones 1-64. */
export const PROGRAMS = [1, 2, 3, 4, 5, 7, 9, 11, 13, 15, 16, 18, 19, 21, 22, 27, 28, 29, 30, 33, 34, 35, 36, 37, 38, 39, 40, 41, 43, 44, 45, 46, 47, 48, 49, 50, 51, 53, 55, 57, 59, 60, 61, 62, 63, 64, 65, 67, 68, 69, 70, 71, 72, 73, 74, 75, 76, 78, 79, 80, 81, 82, 83, 84].map((n) => n - 1);
const PLAIN = [12, 50, 12, 0, 127, 0, 1, 15, 64, 64, 50, 0, 0, 0, 2, 4, 12];
export const factoryPatch = (i) => Uint8Array.from([i >> 6, i < 64 ? PROGRAMS[i] : i - 64, ...PLAIN]);
export const factoryMemory = () => { const d = new Uint8Array(COUNT * PATCH); for (let i = 0; i < COUNT; i++) d.set(factoryPatch(i), i * PATCH); return d; };
export const factorySetup = () => {
  const d = new Uint8Array(SETUP);
  [[40, 64], [43, 81], [0, 64], [52, 99], [20, 27], [64, 45]].forEach(([tone, pan], p) => d.set([0, tone, ...PLAIN, pan, 80], p * PART));
  d[12] = 0; // part 1 starts with LFO rate 0
  d.set([0, 5, 3, 2, 8, 21, 0, 0, 0, 10, 11, 12, 13, 14, 15], 6 * PART);
  return d;
};
export const factorySystem = () => Uint8Array.from([64, 100]);

// ------------------------------------------------------------------ messages
const CHUNK = 240;
export const write = (at, data) => { const out = []; for (let i = 0; i < data.length; i += CHUNK) out.push(dt1(MODEL, DEV, intToAddr(at + i, 3), Array.from(data.slice(i, i + CHUNK)))); return out; };
const isOwn = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && raw[3] === MODEL[0] && ((raw[5] >= 0x50 && raw[5] < 0x53) || raw[5] === 0x7f);
const parse = (raw) => { const p = isOwn(raw) ? parseDt1(raw, MODEL, 3) : null; return p?.ok ? p : null; };
/** Only what the unit could hold: a GR-50 patch has the same address as the parts. */
const TOP_AT = (a) => (a >= AT.system ? TOP_SYS[a - AT.system] : a >= AT.patches ? (a < AT.patches + COUNT * PATCH ? TOP[(a - AT.patches) % PATCH] : -1) : a < AT.parts + 6 * PART ? TOP[(a - AT.parts) % PART] : -1);
const recognise = (raw) => { const p = parse(raw); if (!p) return false; const a = addrToInt(p.addr); return a >= AT.reset ? a === AT.reset && p.data.length < 2 : p.data.every((v, i) => v <= (TOP_AT(a + i) ?? -1)); };
const lastTone = (d, at) => { if (!d[at] && d[at + 1] >= TONES.length) d[at + 1] = TONES.length - 1; return d; };
const cleanPatch = (d) => lastTone(Uint8Array.from(d.slice(0, PATCH), (v, i) => Math.min(v, TOP[i])), 0);
const cleanMemory = (d) => { const o = new Uint8Array(COUNT * PATCH); for (let i = 0; i < COUNT; i++) o.set(cleanPatch(d.subarray(i * PATCH, (i + 1) * PATCH)), i * PATCH); return o; };
const cleanSetup = (d) => {
  const o = Uint8Array.from(d.slice(0, SETUP), (v, i) => Math.min(v, i < 6 * PART ? TOP[i % PART] : TOP_SYS[i - SYS]));
  for (const p of PARTS) lastTone(o, p * PART);
  return o;
};
const cleanSystem = (d) => Uint8Array.from([d[0] & 127, Math.min(100, d[1])]);

// ------------------------------------------------------------------ what the editor knows of the unit, per connection (ctx.data)
const known = (ctx, key, init) => {
  if (!ctx?.data) return init();
  if (!ctx.data[key] || !ctx.loaded?.has(key)) { ctx.data[key] = init(); ctx.loaded?.add(key); }
  return ctx.data[key];
};
const setupOf = (ctx) => known(ctx, 'performance', factorySetup);
const memoryOf = (ctx) => known(ctx, 'memory', factoryMemory);
/** For showing only: changes nothing. */
const peek = (ctx, key, init) => (ctx?.data?.[key] && ctx.loaded?.has(key) ? ctx.data[key] : init());
const filled = new WeakSet(); // the connections (their ctx.data) that have sent patches 65-128
const target = { part: 0, ctx: null };
const live = { g: null }; // the connected unit, for the names in the lists

const writePart = (p, setup) => write(AT.parts + p * PART, setup.slice(p * PART, (p + 1) * PART));
const systemBytes = (setup, sys) => Uint8Array.from([sys[0], ...setup.slice(6 * PART), sys[1]]);
const writeSystem = (ctx, setup = peek(ctx, 'performance', factorySetup), sys = peek(ctx, 'system', factorySystem)) => write(AT.system, systemBytes(setup, sys));
const writeSetup = (setup, ctx) => [...writeSystem(ctx, setup), ...write(AT.parts, setup.slice(0, 6 * PART))];
/** Patch n of the memory; the first time with the card's 64, which the OS would fill wrongly. */
function writePatch(ctx, n, memory) {
  const out = [];
  if (!ctx?.data || !filled.has(ctx.data)) { out.push(...write(AT.patches + 64 * PATCH, memory.slice(64 * PATCH))); if (ctx?.data) filled.add(ctx.data); }
  return [...out, ...write(AT.patches + n * PATCH, memory.slice(n * PATCH, (n + 1) * PATCH))];
}
/** The patch page's bytes into the part it edits, and back. */
const toPart = (ctx, d, p = target.part) => { const s = setupOf(ctx); s.set(d.subarray(0, PATCH), p * PART); return writePart(p, s); };
const fromPart = (ctx, p, s) => { if (p === target.part && ctx?.data?.patch) ctx.data.patch.set(s.subarray(p * PART, p * PART + PATCH)); };

// ------------------------------------------------------------------ tones
const cardOf = (ctx) => CARDS.find(([id]) => id === ctx?.settings?.card) || null;
const toneOf = (d, at, ctx) => (d[at] ? cardOf(ctx)?.[2][d[at + 1]] : TONES[d[at + 1]]) || null;
const toneLabel = (media, n, ctx) => (media ? `Card ${n + 1} ${cardOf(ctx)?.[2][n]?.[0] ?? ''}` : `${n + 1} ${TONES[n]?.[0] ?? ''}`).trimEnd();
const patchName = (d, ctx) => toneLabel(d[0], d[1], ctx);
const INTERNAL = TONES.map((_, n) => [n, toneLabel(0, n)]);
const toneOptions = (ctx) => [...INTERNAL, ...Array.from({ length: 128 }, (_, n) => [128 + n, toneLabel(1, n, ctx)])];
const ALL_TONES = toneOptions(null);
const kind = (d, at, ctx) => { const t = toneOf(d, at, ctx); return t ? TYPES[t[1]] : ''; };

// ------------------------------------------------------------------ parameters: [offset, label, card on the page, display]
const OWN = '64: as the tone has it. Higher is faster.';
const KEYS = Array.from({ length: 128 }, (_, n) => [n, noteName(n)]);
const FIELDS = [
  [0, 'Tone', 'Tone', 'tone'], [2, 'Key Shift', 'Tone', { max: 24, format: (v) => signed(v - 12), parse: (t) => Number(t) + 12, default: 12 }],
  [3, 'Fine Tune', 'Tone', { max: 100, format: (v) => signed(v - 50), parse: (t) => Number(t) + 50, default: 50, help: 'Cents' }],
  [18, 'Detune Depth', 'Tone', { max: 50, default: 12, help: 'How far the two partials of a Detune tone lie apart. Other tones do not use it.' }],
  [4, 'Bender Range', 'Tone', { max: 12, default: 12, help: 'Semitones' }], [9, 'Velocity Sens', 'Tone', { max: 15, default: 15 }],
  [5, 'Key Range Lower', 'Keys', { options: KEYS }], [6, 'Key Range Upper', 'Keys', { options: KEYS, default: 127 }],
  [7, 'Assign Mode', 'Keys', { options: list(['POLY 1', 'POLY 2', 'POLY 3', 'POLY 4']), help: '1 and 2: a repeated key replaces its own note. 3 and 4: it sounds again beside it.' }],
  [8, 'Reverb Switch', 'Keys', { options: list(['OFF', 'ON']), default: 1 }],
  [10, 'ENV Attack Rate', 'Envelope', { max: 127, default: 64, help: OWN }], [11, 'ENV Release Rate', 'Envelope', { max: 127, default: 64, help: OWN }],
  [12, 'LFO Rate', 'LFO', { max: 127, default: 50 }], [13, 'LFO Auto Delay Time', 'LFO', { max: 15 }], [14, 'LFO Auto Rise Time', 'LFO', { max: 15 }],
  [15, 'LFO Auto Depth', 'LFO', { max: 15, help: 'Vibrato that comes by itself' }], [16, 'LFO Man Rise Time', 'LFO', { max: 15, default: 2 }],
  [17, 'LFO Man Depth', 'LFO', { max: 15, default: 4, help: 'Vibrato added by the modulation lever' }],
];
const panText = (v) => (v === 64 ? 'C' : v < 64 ? `R${64 - v}` : `L${v - 64}`);
const panValue = (t) => { const m = /^\s*([lrc])\s*(\d*)/i.exec(t); return !m ? Number(t) : /c/i.test(m[1]) ? 64 : /r/i.test(m[1]) ? 64 - Number(m[2]) : 64 + Number(m[2]); };
const PART_FIELDS = [
  [20, 'Output Level', 'Part', { max: 100, default: 80 }], [19, 'Panpot', 'Part', { max: 127, default: 64, format: panText, parse: panValue, help: 'R64 to L63' }],
];
/** No drawn envelope: the two rates only make the tone's own faster or slower. */
const groupInfo = { Envelope: { envelope: false } };
const make = (o) => ({ min: 0, default: 0, ...o, ...(o.options ? { min: o.options[0][0], max: o.options.at(-1)[0] } : {}) });
function field([off, label, group, more], base, extra) {
  const at = base + off;
  if (more === 'tone') {
    return make({
      ...extra, offset: at, size: 2, label, group, options: ALL_TONES, relayout: true, get: (d) => d[at] * 128 + d[at + 1], set: (d, v) => { d[at] = v >> 7; d[at + 1] = v & 127; },
      dynamic: (d, ctx) => ({ options: toneOptions(ctx), help: kind(d, at, ctx) ? `Type: ${kind(d, at, ctx)}` : 'Internal tones, then those of the PCM card' }),
    });
  }
  const p = make({ ...extra, offset: at, label, group, ...more });
  if (off === 18) p.dynamic = (d, ctx) => ({ hidden: !['', 'Detune'].includes(kind(d, base, ctx)) });
  return p;
}
const patchParams = FIELDS.map((f) => field(f, 0, { key: `t${f[0]}`, section: 'common', sendKey: 'patch', send: (_v, ctx, d) => toPart(ctx, d) }));

const setupParams = [];
const REVERB = ['Room', 'Hall', 'Plate', 'Tap delay'];
const sysParam = (o) => setupParams.push(make({ section: 'common', sendKey: 'system', send: (_v, ctx, d) => writeSystem(ctx, d), ...o }));
sysParam({ key: 'rmode', offset: SYS + 1, label: 'Reverb Mode', group: 'Reverb', options: list(REVERB) });
sysParam({ key: 'rtime', offset: SYS + 2, label: 'Reverb Time', group: 'Reverb', max: 7, format: (v) => String(v + 1), parse: (t) => Number(t) - 1, default: 5 });
sysParam({ key: 'rlevel', offset: SYS + 3, label: 'Reverb Level', group: 'Reverb', max: 7, default: 3 });
const CHANNELS = [...Array.from({ length: 16 }, (_, i) => [i, String(i + 1)]), [16, 'OFF']];
const LOST = 'The CM-32P (OS 1.00) sets the partial reserves of parts 2 to 6 to 0 whenever a system setting arrives.';
for (const p of PARTS) {
  const section = `part${p}`;
  for (const f of [FIELDS[0], ...PART_FIELDS, ...FIELDS.slice(1)]) setupParams.push(field(f, p * PART, { key: `${section}_${f[0]}`, section, sendKey: section, send: (_v, ctx, d) => { fromPart(ctx, p, d); return writePart(p, d); } }));
  sysParam({ key: `chan${p}`, offset: SYS + 10 + p, label: 'MIDI Channel', group: 'Part', section, options: CHANNELS, default: 10 + p });
  sysParam({
    key: `reserve${p}`, offset: SYS + 4 + p, label: 'Partial Reserve', group: 'Part', section, max: 31, default: [2, 8, 21, 0, 0, 0][p],
    help: `Partials (voices) kept free for this part, 31 in all.${p ? ` ${LOST}` : ''}`,
    dynamic: (d) => ({ max: 31 - d.subarray(SYS + 4, SYS + 10).reduce((a, b) => a + b, 0) + d[SYS + 4 + p] }), ...(p ? { after: () => LOST } : {}),
  });
}

const memoryParams = [];
for (let i = 0; i < COUNT; i++) for (const f of FIELDS) memoryParams.push(field(f, i * PATCH, { key: `m${i}_${f[0]}`, section: `m${i}`, sendKey: `m${i}`, send: (_v, ctx, d) => writePatch(ctx, i, d) }));

/** A step is a cent; 64 is taken as 440 Hz. */
export const tuneHz = (v) => 440 * 2 ** ((v - 64) / 1200);
const systemParams = [
  make({ key: 'tune', offset: 0, label: 'Master Tune', group: 'System', section: 'common', options: Array.from({ length: 128 }, (_, v) => [v, `${tuneHz(v).toFixed(1)} Hz`]), default: 64, control: 'list', sendKey: 'system', send: (_v, ctx, d) => writeSystem(ctx, undefined, d) }),
  make({ key: 'volume', offset: 1, label: 'Master Volume', group: 'System', section: 'common', max: 100, default: 100, sendKey: 'system', send: (_v, ctx, d) => writeSystem(ctx, undefined, d) }),
];
export const initPatch = () => { const d = new Uint8Array(PATCH); for (const p of patchParams) writeParam(d, p, p.default ?? p.min ?? 0); return d; };

// ------------------------------------------------------------------ SysEx files
const imageOf = (msgs) => { const m = new Map(); for (const raw of msgs) { const p = parse(raw); if (!p) continue; const a = addrToInt(p.addr); p.data.forEach((v, i) => m.set(a + i, v)); } return m; };
const block = (img, at, n) => { const d = new Uint8Array(n); for (let i = 0; i < n; i++) { const v = img.get(at + i); if (v === undefined) return null; d[i] = v; } return d; };
const sources = {
  patch: (img) => {
    for (const p of PARTS) { const d = block(img, AT.parts + p * PART, PATCH); if (d) return cleanPatch(d); }
    for (let i = 0; i < COUNT; i++) { const d = block(img, AT.patches + i * PATCH, PATCH); if (d) return cleanPatch(d); }
    return null;
  },
  performance: (img) => { const a = block(img, AT.parts, 6 * PART), b = block(img, AT.system + 1, 15); return a && b ? cleanSetup(Uint8Array.from([...a, ...b])) : null; },
  memory: (img) => { const d = block(img, AT.patches, COUNT * PATCH); return d && cleanMemory(d); },
  system: (img) => { const a = block(img, AT.system, 1), b = block(img, AT.system + 16, 1); return a && b ? cleanSystem([a[0], b[0]]) : null; },
};
const fromSyx = (key) => (msgs) => sources[key](imageOf(msgs));
const systemMessages = (d) => [...write(AT.system, [d[0]]), ...write(AT.system + 16, [d[1]])];

/** A file as its objects: the parts, the system, and the patches that are not the factory ones. */
function libraryItems(msgs) {
  const img = imageOf(msgs), items = [], used = new Set();
  const add = (key, label, object, name, out) => items.push({ key, label, object, name, msgs: out });
  const take = (at, n) => { for (let i = 0; i < n; i++) used.add(at + i); };
  const sys = sources.system(img), setup = sources.performance(img), all = sources.memory(img);
  if (setup) { add('setup', 'Parts', 'performance', '', [...write(AT.system + 1, setup.slice(6 * PART)), ...write(AT.parts, setup.slice(0, 6 * PART))]); take(AT.parts, 6 * PART); take(AT.system + 1, 15); }
  else for (const p of PARTS) { const d = block(img, AT.parts + p * PART, PART); if (d) { add(`p${p}`, `Part ${p + 1}`, 'patch', patchName(d), write(AT.parts + p * PART, d)); take(AT.parts + p * PART, PART); } }
  if (sys) { add('sys', 'System', 'system', '', systemMessages(sys)); take(AT.system, 1); take(AT.system + 16, 1); }
  if (all) add('memory', 'Patch memory', 'memory', '', write(AT.patches, all));
  for (let i = 0; i < COUNT; i++) {
    const at = AT.patches + i * PATCH, d = block(img, at, PATCH);
    if (!d) continue;
    take(at, PATCH);
    const plain = factoryPatch(i);
    if (!all || d.some((v, k) => v !== plain[k])) add(`m${i}`, `Patch ${i + 1}`, 'patch', patchName(d), write(at, d));
  }
  const rest = msgs.filter((m) => { const p = parse(m); return !p || p.data.some((_, i) => !used.has(addrToInt(p.addr) + i)); });
  if (rest.length) add('other', 'Other CM-32P messages', null, '', rest);
  return items;
}

function describe(raw) {
  if (!isOwn(raw)) return null;
  if (raw[4] === 0x11) return 'CM-32P RQ1 (the unit never answers)';
  const p = parseDt1(raw, MODEL, 3);
  if (!p) return null;
  const a = addrToInt(p.addr);
  const where = a >= AT.reset ? 'reset' : a >= AT.system ? 'system' : a >= AT.patches ? `patch ${Math.floor((a - AT.patches) / PATCH) + 1}` : `part ${Math.floor((a - AT.parts) / PART) + 1}`;
  return `CM-32P DT1 ${Array.from(p.addr, (b) => b.toString(16).padStart(2, '0')).join(' ')} ${where} (${p.data.length} bytes)${p.ok ? '' : ' checksum error'}`;
}

// ------------------------------------------------------------------ pages
const cardAction = {
  label: 'PCM card…', title: 'Say which SN-U110 card is in the slot, for the names of its tones',
  run: async (api) => {
    const pick = await api.form('PCM card', [{ key: 'card', label: 'Card in the slot', type: 'select', value: api.ctx.settings?.card ?? '', options: [{ value: '', label: 'None, or another card' }, ...CARDS.map(([id, title]) => ({ value: id, label: `${id} ${title}`.trim() }))] }], 'Use', 'Only the names here change. The CM-32P finds the card itself.');
    if (!pick) return;
    api.g.host.device.update({ card: pick.card || null });
    api.g.emit('refresh');
  },
};
/** All the editor knows, as messages. */
const everything = (ctx) => { if (ctx?.data) filled.add(ctx.data); return [...write(AT.patches, peek(ctx, 'memory', factoryMemory)), ...writeSetup(peek(ctx, 'performance', factorySetup), ctx)]; };
const BLIND = 'The CM-32P cannot send its settings. You see what it holds after switching on, and what you sent since. In doubt, press Send.';
/** The pages as the unit is after switching on. */
function powerOn(g) {
  const s = factorySetup();
  filled.delete(g.objectData);
  for (const [k, d] of [['performance', s], ['memory', factoryMemory()], ['system', factorySystem()], ['patch', s.slice(target.part * PART, target.part * PART + PATCH)]]) g.setObjectData(k, d);
}
const resetAction = {
  label: 'Reset the CM-32P…', title: 'All parameters back to the state after switching on',
  run: async (api) => {
    if (!(await api.confirm('Reset the CM-32P', 'Set all parts, patches and system settings back to the state after switching on? The pages here follow.', 'Reset', true))) return;
    // the parts again: one that was set to a card tone without a card stays silent after the OS's own reset (flag 397Eh)
    api.send([dt1(MODEL, DEV, [0x7f, 0, 0], [0]), ...write(AT.parts, factorySetup().slice(0, 6 * PART))]);
    powerOn(api.g);
  },
};
const TR = cm32pTranslator({ TONES, CARDS, PART, PARTS, SYS, REVERB, patchParams, cleanPatch, cleanSetup, toneLabel });

const slotPatch = (api, b, i) => { const n = (b * 64 + i) * PATCH; return memoryOf(api.ctx).slice(n, n + PATCH); };
const patchSlots = {
  label: 'Patch memory', banks: [[0, 'Internal tones'], [1, 'Card tones']], count: 64, slotLabel: (b, i) => String(b * 64 + i + 1),
  names: (b, ctx) => { const m = peek(ctx, 'memory', factoryMemory); return Array.from({ length: 64 }, (_, i) => patchName(m.subarray((b * 64 + i) * PATCH), ctx)); },
  play: async (api, b, i) => { const d = slotPatch(api, b, i); api.send(toPart(api.ctx, d)); api.g.setObjectData('patch', d); },
  fetch: async (api, b, i) => { const d = slotPatch(api, b, i); api.send(toPart(api.ctx, d)); return d; },
  store: (b, i, ctx, d) => { const m = memoryOf(ctx), n = b * 64 + i; m.set(cleanPatch(d), n * PATCH); return writePatch(ctx, n, m); },
  writable: () => true,
  note: 'Program changes 1-128 on a part\'s channel select these. The list is the editor\'s own copy. Stored patches are lost when the CM-32P is switched off.',
};

const def = {
  coverage: 'Edits the six parts, the 128 patches and the system settings of the CM-32P (OS 1.00), with the tone names of its ROM and of the SN-U110 PCM cards. Also the PCM part of the CM-64. The unit cannot send its settings and forgets them at power off: keep your sounds as files or in the Head Library.',
  link: ({ output = '' } = {}) => ({ key: 'din', label: `MIDI IN ("${output}")`, short: 'MIDI IN', can: ['sysex', 'cc', 'pc', 'notes', 'bend'], note: 'The CM-32P only receives: its other MIDI socket is a THRU.' }),
  linkNeeds: { reply: 'a MIDI OUT, which the CM-32P does not have' },
  sysex: { manufacturer: [0x41], model: MODEL, deviceIdDefault: DEV },
  identity: false, deviceId: false, // no reply of any kind; the OS compares the device number with 10h
  minGap: 20,
  deviceIds: [],
  describe, isOwn, recognise, prefer: (msgs) => (msgs.some((m) => recognise(m) && m[5] !== 0x7f) ? 2 : 0),
  isRequest: (raw) => isOwn(raw) && raw[4] === 0x11,
  libraryItems,
  connectTasks: [{ label: 'Preparing the pages', run: async (api) => {
    live.g = api.g;
    if (!api.ctx.loaded.has('performance')) powerOn(api.g);
    if (api.g.host.device.value.channel === undefined) api.g.host.setChannel?.(peek(api.ctx, 'performance', factorySetup)[SYS + 10] & 15); // part 1 is on channel 11, not 1
  } }],
  objects: [
    {
      key: 'patch', page: 'Patch', icon: '◆', label: 'Patch', size: PATCH, init: initPatch, params: patchParams, cols: 3, groupInfo,
      name: (d, ctx = live.g?.ctx) => patchName(d, ctx),
      target: {
        label: 'Edit', title: 'The part whose patch you edit', value: () => String(target.part),
        options: (ctx) => { target.ctx = ctx; return PARTS.map((p) => [String(p), `Part ${p + 1}`]); },
        set: (v) => { target.part = Number(v); const c = target.ctx; if (c?.data && c.loaded?.has('performance')) c.data.patch = c.data.performance.slice(target.part * PART, target.part * PART + PATCH); },
      },
      note: (ctx) => `Changes go to part ${target.part + 1}, MIDI channel ${CHANNELS[peek(ctx, 'performance', factorySetup)[SYS + 10 + target.part]][1]}. A patch is a tone with its pitch, envelope and vibrato settings. ${BLIND}`,
      toCommon: TR.patchToCommon, fromCommon: TR.patchFromCommon,
      sendAll: { label: 'Send to the CM-32P', title: 'Send the patch to the part (not stored)', build: (d, ctx) => toPart(ctx, cleanPatch(d)) },
      actions: [cardAction],
      toSyx: (d) => write(AT.patches, cleanPatch(d)).flat(), fromSyx: fromSyx('patch'), slots: patchSlots,
    },
    {
      key: 'performance', page: 'Parts', icon: '▦', label: 'Parts', size: SETUP, init: factorySetup, params: setupParams, cols: 3, groupInfo,
      sections: [{ key: 'common', label: 'Reverb' }, ...PARTS.map((p) => ({ key: `part${p}`, label: `Part ${p + 1}` }))], sectionLabel: 'Part',
      multi: {
        page: 'MIDI channels', label: 'Parts', count: 6, section: (i) => `part${i}`, partLabel: (i) => `Part ${i + 1}`,
        columns: [{ label: 'Channel', params: ['MIDI Channel'], role: 'channel' }, { label: 'Tone', params: ['Tone'], role: 'patch' }, { label: 'Level', params: ['Output Level'] }, { label: 'Pan', params: ['Panpot'] }, { label: 'Reserve', params: ['Partial Reserve'] }],
        on: (i, d) => d[SYS + 10 + i] < 16, channels: CHANNELS.slice(0, 16), note: 'A program change on a part\'s channel selects one of the 128 patches.',
      },
      note: `The six parts as they play now. ${BLIND}`,
      toCommon: TR.setupToCommon, fromCommon: TR.setupFromCommon,
      sendAll: { label: 'Send to the CM-32P', title: 'Send reverb, channels and all parts (not stored)', build: (d, ctx) => { const s = cleanSetup(d); fromPart(ctx, target.part, s); return writeSetup(s, ctx); } },
      actions: [cardAction],
      toSyx: (d) => [...write(AT.system + 1, cleanSetup(d).slice(6 * PART)), ...write(AT.parts, cleanSetup(d).slice(0, 6 * PART))].flat(), fromSyx: fromSyx('performance'),
    },
    {
      key: 'memory', page: 'Patch memory', icon: '▤', label: 'Patch memory', size: COUNT * PATCH, mainlib: false, init: factoryMemory, params: memoryParams, cols: 3, groupInfo,
      sections: Array.from({ length: COUNT }, (_, i) => ({ key: `m${i}`, get label() { return `${i + 1}: ${patchName(peek(live.g?.ctx, 'memory', factoryMemory).subarray(i * PATCH), live.g?.ctx)}`; } })), sectionLabel: 'Patch',
      note: `The 128 patches that program changes select. A part takes a changed patch at its next program change. ${BLIND}`,
      sendAll: { label: 'Send to the CM-32P', title: 'Send all 128 patches', build: (d, ctx) => { if (ctx?.data) filled.add(ctx.data); return write(AT.patches, cleanMemory(d)); } },
      actions: [cardAction, { label: 'Factory patches', title: 'The 128 patches the CM-32P starts with (press Send to send them)', run: (api) => api.setData(factoryMemory()) }],
      toSyx: (d) => write(AT.patches, cleanMemory(d)).flat(), fromSyx: fromSyx('memory'),
    },
    {
      key: 'system', page: 'System', icon: '⚙', label: 'System', size: 2, init: factorySystem, params: systemParams, cols: 3,
      note: `The VOLUME knob on the front works after Master Volume. ${LOST} ${BLIND}`,
      sendAll: { label: 'Send to the CM-32P', title: 'Send the system settings', build: (d, ctx) => writeSystem(ctx, undefined, cleanSystem(d)) },
      actions: [{ label: 'Send everything', title: 'Parts, patches and system settings as the editor has them, for example after switching the CM-32P on', run: (api) => api.send(everything(api.ctx)) }, cardAction, resetAction],
      toSyx: (d) => systemMessages(cleanSystem(d)).flat(), fromSyx: fromSyx('system'),
    },
  ],
  simulate: () => simulator(),
};

// ------------------------------------------------------------------ demo unit: does what OS 1.00 does, faults included
function simulator() {
  const st = {};
  const start = () => { const s = factorySetup(); st.parts = s.slice(0, 6 * PART); st.system = systemBytes(s, factorySystem()); st.fresh = true; };
  start(); st.patches = factoryMemory();
  const rpn = PARTS.map(() => [127, 127]);
  const put = (mem, at, data, top) => data.forEach((v, i) => { if (at + i < mem.length) mem[at + i] = Math.min(v, top[(at + i) % top.length]); });
  const fill = () => { // 5809h: after patch 65 every entry gets its number twice
    st.fresh = false; st.patches = factoryMemory();
    const d = [...factoryPatch(64)]; for (let n = 1; d.length < 64 * PATCH; n++) d.push(1, n, ...factoryPatch(64));
    st.patches.set(d.slice(0, 64 * PATCH), 64 * PATCH);
  };
  return {
    state: st,
    handle(b) {
      const s = b[0] & 0xf0;
      const mine = s < 0xf0 ? PARTS.filter((p) => st.system[10 + p] === (b[0] & 15)) : [];
      if (s === 0xc0) for (const p of mine) st.parts.set(st.fresh ? factoryPatch(b[1]) : st.patches.slice(b[1] * PATCH, (b[1] + 1) * PATCH), p * PART);
      if (s === 0xb0) {
        for (const p of mine) {
          if (b[1] === 7) st.parts[p * PART + 20] = Math.round((b[2] * 100) / 127);
          else if (b[1] === 10) st.parts[p * PART + 19] = b[2];
          else if (b[1] === 100 || b[1] === 101) rpn[p][101 - b[1]] = b[2];
          else if (b[1] === 6 && !rpn[p][0] && !rpn[p][1]) st.parts[p * PART + 4] = Math.min(12, b[2]);
        }
      }
      const m = b[0] === 0xf0 && b[2] === DEV ? parse(b) : null;
      if (!m) return null;
      const a = addrToInt(m.addr);
      if (a >= AT.reset) start();
      else if (a >= AT.system) { put(st.system, a - AT.system, m.data, TOP_SYS); st.system.fill(0, 5, 10); }
      else if (a >= AT.patches) { if (st.fresh) fill(); put(st.patches, a - AT.patches, m.data, TOP.slice(0, PATCH)); }
      else put(st.parts, a - AT.parts, m.data, TOP);
      return null;
    },
  };
}

def._test = { target, filled, patchParams, setupParams, memoryParams, systemParams, setupOf, memoryOf, writeSetup, writePatch, everything, cleanSetup, cleanPatch, powerOn, patchName };
export default def;
