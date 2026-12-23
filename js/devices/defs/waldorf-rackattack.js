// Waldorf RackAttack, OS 1.03 (68331), from its update, checked against the OS run in an emulator (tools/waldorf/ra_emu.py).
// See docs/devices/waldorf-rackattack.md; messages and data: waldorf-rackattack-codec.js.
//
// The program playing holds everything heard: 24 sounds, each with its pattern, and four effects. The Sound page edits one
// of the 24, the Program page all of them; both work on the same memory of the unit, so a change on one is made in the
// other's data too. Stored places are reached through the unit's second program in memory, which is not heard.
//
// No def.groove: a pattern belongs to one sound and has its own length and step time, so there is no common bar of steps
// to edit; the patterns are a tab of the program instead, and go out as a MIDI file.

import { byteName, changedAt } from '../generic/namefield.js';
import { writeSmf } from '../../core/midi/smf.js';
import { downloadBlob, safeFileName } from '../../core/ui/dom.js';
import * as C from './waldorf-rackattack-codec.js';
import * as P from './waldorf-rackattack-params.js';
import { CLOCKS } from './waldorf-rackattack-data.js';
import { toCommon, fromCommon, programToCommon, programFromCommon, programName } from './waldorf-rackattack-translate.js';
import { simulate } from './waldorf-rackattack-sim.js';

const { M, parse, EDIT, BUFFER, PADS, PROGRAMS, PROGRAM_MESSAGES, soundAt } = C;
const NAME = 'RackAttack';
/** Every unit's ID: a file is sent with it, as the unit's own may have changed since. */
const ALL = { deviceId: 0x7f };
const unit = { pad: 0, reading: 0 };
const loaded = (ctx, key) => (ctx?.loaded?.has?.(key) ? ctx.data?.[key] : null);
const globals = (ctx) => loaded(ctx, 'global');
/** The channel the program plays on: the unit's own once read (Omni: the module's), else the module's. */
export const rxChannel = (ctx) => { const g = globals(ctx); return g?.[7] ? g[7] - 1 : ctx?.channel ?? 0; };
export const baseKey = (ctx) => globals(ctx)?.[13] ?? 36;

// ------------------------------------------------------------------ one memory, two pages
/** A byte of sound n changed on one page: in the other page's data too. */
function mirror(ctx, from, n, at, v) {
  const d = ctx?.data ?? {};
  if (from !== 'program' && d.program) d.program[soundAt(n) + at] = v;
  if (from !== 'sound' && d.sound && n === unit.pad) d.sound[at] = v;
}
/** The program's data after sound n was replaced. */
function mirrorSound(ctx, n, d) { if (ctx?.data?.program) ctx.data.program.set(d, soundAt(n)); }
function mirrorProgram(ctx, d) { if (ctx?.data?.sound) ctx.data.sound = C.padOf(d, unit.pad); }

/** Takes what the unit sends by itself (Ctl. Send = SysEx, or a dump from its panel) into every page's data; what `key` holds then. */
function follow(key, raw, own, ctx) {
  if (unit.reading) return null;
  const m = parse(raw);
  if (!m) return null;
  const data = { ...(ctx?.data ?? {}), [key]: Uint8Array.from(own) };
  const changed = new Set();
  if (m.type === 0x14 || m.type === 0x24) {
    if (!data.global) return null;
    if (m.type === 0x14) data.global.set(m.data); else { const at = m.data[0] << 7 | m.data[1]; if (at >= 25) return null; data.global[at] = m.data[2]; }
    data.global.set(C.cleanSettings(data.global));
    changed.add('global');
  } else {
    if (data.program && C.applyTo(data.program, m)) { data.program.set(C.cleanProgram(data.program)); changed.add('program'); }
    if (data.sound && m.loc === EDIT && m.n === unit.pad && [0, 3].includes(m.type & 15) && m.type >= 0x10) {
      const start = (m.type & 15) === 3 ? C.PATTERN_AT : 0;
      if (m.type >= 0x20) data.sound[start + (m.data[0] << 7 | m.data[1])] = m.data[2]; else data.sound.set(m.data, start);
      data.sound.set(C.cleanSound(data.sound));
      changed.add('sound');
    }
  }
  return changed.has(key) ? data[key] : null;
}

// ------------------------------------------------------------------ reading
async function ask(api, bytes, ok, timeout = 3000) {
  const r = await api.g.client.request(Uint8Array.from(bytes), { match: (_m, raw) => { const m = parse(raw); return !!m && ok(m); }, timeout });
  return parse(Uint8Array.from(r.raw ?? r));
}
/** Work done while what the unit sends is an answer, not a change of its own. */
async function quietly(work) { unit.reading++; try { return await work(); } finally { unit.reading--; } }

/** A whole program from the edit buffer, or stored program n through the second one: 53 messages. */
export function readProgram(api, loc, { n = 0, first = [] } = {}) {
  const tr = api.g?.transport;
  if (!tr?.on) return Promise.reject(new Error('No MIDI input is open to receive from the RackAttack.'));
  return quietly(() => new Promise((resolve, reject) => {
    const d = new Uint8Array(C.PROGRAM); const got = new Set();
    let timer = null, off = null;
    const end = (f, v) => { clearTimeout(timer); off?.(); f(v); };
    const arm = () => { clearTimeout(timer); timer = setTimeout(() => end(reject, new Error(got.size ? 'The program did not arrive whole. Read it again.' : 'No reply from the RackAttack.')), 3000); };
    off = tr.on('sysex', (raw) => {
      const m = parse(raw);
      if (!C.isDump(m) || m.loc !== loc) return;
      d.set(m.data, C.placeOf(m)); got.add(`${m.type}:${m.type === 0x11 ? 0 : m.n}`);
      if (got.size === PROGRAM_MESSAGES) end(resolve, C.cleanProgram(d)); else arm();
    });
    arm();
    try { for (const b of first) api.send(b); api.send(M.askProgram(api.ctx, loc, n)); } catch (e) { end(reject, e); }
  }));
}
const openPlace = (ctx, n) => M.command(ctx, C.OPEN, BUFFER, n);
const storePlace = (ctx, n) => M.command(ctx, C.STORE, BUFFER, n);
/** Only the edit buffer takes step 128: a program with a pattern that long is stored from there, and then plays. */
const storeProgram = (ctx, n, d) => (C.usesLast(d) ? [...M.program(ctx, EDIT, 0, d), M.command(ctx, C.STORE, EDIT, n)] : [...M.program(ctx, BUFFER, n, d), storePlace(ctx, n)]);
// Now and then a store makes the unit tidy its flash memory ("reorganizing", 15 s): the store is kept, but the unit hears next to
// nothing meanwhile. One question is asked first, and its answer waited for.
const TIDYING = 20000;
const awake = (api, n) => quietly(() => ask(api, M.askHeader(api.ctx, BUFFER, n), (m) => m.type === 0x11 && m.loc === BUFFER && m.n === n, TIDYING));
const readStored = (api, n) => readProgram(api, BUFFER, { n, first: [openPlace(api.ctx, n)] });
/** Sound n of the program in `loc`. */
const readSound = (api, loc, n, first = []) => quietly(async () => {
  for (const b of first) api.send(b);
  const d = new Uint8Array(C.SOUND);
  d.set((await ask(api, M.askSound(api.ctx, loc, n), (m) => m.type === 0x10 && m.loc === loc && m.n === n)).data);
  d.set((await ask(api, M.askPattern(api.ctx, loc, n), (m) => m.type === 0x13 && m.loc === loc && m.n === n)).data, C.PATTERN_AT);
  return C.cleanSound(d);
});
const readHeader = (api, n) => quietly(async () => { api.send(openPlace(api.ctx, n)); return (await ask(api, M.askHeader(api.ctx, BUFFER, n), (m) => m.type === 0x11 && m.loc === BUFFER && m.n === n)).data; });

// ------------------------------------------------------------------ files: programs, sounds and settings among messages
const toAll = (raw) => { const o = Array.from(raw); o[3] = 0x7f; return Uint8Array.from(o); }; // the ID is not in the sum
/** The messages as [{ program, n, stored, msgs } | { sound, n, msgs } | { settings, msgs } | { msgs }]. */
export function sortOut(msgs) {
  const out = []; let open = null, last = null;
  const close = () => {
    if (!open) return;
    const { parts, msgs: all } = open;
    if (parts.size === PROGRAM_MESSAGES) out.push({ program: C.cleanProgram(open.d), n: open.n, loc: open.loc, msgs: all });
    else sounds(all);
    open = null;
  };
  const lastStep = (m) => m?.type === 0x23 && (m.data[0] << 7 | m.data[1]) === C.LAST - C.PATTERN_AT;
  const sounds = (all) => {
    const by = new Map();
    for (const r of all) {
      const m = parse(r); const key = `${m.loc}:${m.n}`;
      if (m.type === 0x10) { const s = { sound: new Uint8Array(C.SOUND), n: m.n, msgs: [r] }; s.sound.set(C.initSound()); s.sound.set(m.data); by.set(key, s); out.push(s); } else if (m.type === 0x13 && by.get(key)) { by.get(key).sound.set(m.data, C.PATTERN_AT); by.get(key).msgs.push(r); } else if (lastStep(m) && by.get(key)) { by.get(key).sound[C.LAST] = m.data[2]; by.get(key).msgs.push(r); } else out.push({ msgs: [r] });
    }
    for (const s of by.values()) s.sound = C.cleanSound(s.sound);
  };
  for (const raw of msgs) {
    const m = parse(raw);
    if (m?.type === 0x07 && m.what === C.STORE && last && m.loc === last.loc) { last.msgs.push(raw); last.stored = m.n; last = null; continue; }
    if (lastStep(m) && last?.loc === m.loc) { last.program[soundAt(m.n) + C.LAST] = Math.min(3, m.data[2]); last.msgs.push(raw); continue; }
    if (lastStep(m) && open?.loc === m.loc) { open.d[soundAt(m.n) + C.LAST] = m.data[2]; open.msgs.push(raw); continue; }
    if (C.isDump(m) && m.type !== 0x14) {
      const id = `${m.type}:${m.type === 0x11 ? 0 : m.n}`;
      if (open && (open.loc !== m.loc || open.parts.has(id))) close();
      open ??= { d: new Uint8Array(C.PROGRAM), parts: new Set(), msgs: [], loc: m.loc, n: 0 };
      if (m.type === 0x11) open.n = m.n;
      open.d.set(m.data, C.placeOf(m)); open.parts.add(id); open.msgs.push(raw);
      if (open.parts.size === PROGRAM_MESSAGES) { close(); last = out.at(-1); }
      continue;
    }
    close(); last = null;
    out.push(m?.type === 0x14 ? { settings: C.cleanSettings(m.data), msgs: [raw] } : { msgs: [raw] });
  }
  close();
  return out;
}

// ------------------------------------------------------------------ names
const NAME_FIELD = { ...byteName({ at: 1, length: 16 }), help: 'Up to 16 characters: letters, digits and signs' };
const nameField = { ...NAME_FIELD, send: (d, ctx, before) => changedAt(d, before, 1, 16).map((i) => M.headerByte(ctx, 1 + i, d[1 + i])) };
const labels = (b) => (n) => C.padName(n, b[soundAt(n)]);

// ------------------------------------------------------------------ patterns as a MIDI file
const PPQ = 192;
/** Ticks of a step or note length of the unit's list: "1/16", "1/8.", "1/4T", "2 bars" (a bar: `beats` quarters). */
export function clockTicks(text, beats = 4) {
  const bars = /^(\d) bars?$/.exec(text);
  if (bars) return Number(bars[1]) * beats * PPQ;
  const [, n, kind] = /^1\/(\d+)([T.]?)$/.exec(text);
  return Math.round(4 * PPQ / n * (kind === 'T' ? 2 / 3 : kind === '.' ? 1.5 : 1));
}
const SWING = [0.5, 0.583, 0.666, 0.75];
/** The patterns of a program that are not Off, repeated for `bars` bars: a track for each sound, on the keys the unit plays them by. */
export function patternsToSmf(d, { bars = 4, base = 36, channel = 0, bpm = 120 } = {}) {
  const beats = [4, 3, 5][d[29]] ?? 4; const end = bars * beats * PPQ;
  const own = d[18] << 7 | d[19];
  const tracks = [];
  for (let n = 0; n < PADS; n++) {
    const s = C.padOf(d, n);
    if (!s[108]) continue;
    const step = clockTicks(CLOCKS[s[110]], beats); const len = clockTicks(CLOCKS[s[111]], beats); const events = [];
    const late = Math.round((SWING[s[112]] * 2 - 1) * step);
    for (let i = 0, tick = 0; tick < end; i++, tick += step) {
      const level = s[C.STEPS_AT + i % (s[109] + 1)]; const at = tick + (i % 2 ? late : 0);
      if (level && at < end) events.push({ tick: at, bytes: [0x90 | channel, base + n, s[114 + level]] }, { tick: Math.min(end, at + len), bytes: [0x80 | channel, base + n, 0] });
    }
    // a note still sounding when the next one of the same key begins ends there
    events.sort((a, b) => a.tick - b.tick || a.bytes[0] - b.bytes[0]);
    const out = []; let on = false;
    for (const e of events) { const start = e.bytes[0] >= 0x90; if (start && on) out.push({ tick: e.tick, bytes: [0x80 | channel, base + n, 0] }); if (start || on) out.push(e); on = start; }
    if (events.length) tracks.push({ name: C.padName(n, s[0]), events: out, end });
  }
  return tracks.length ? writeSmf({ ppq: PPQ, tempo: Math.round(60e6 / (own > 1 ? Math.max(20, own / 10) : bpm)), tracks }) : null;
}

// ------------------------------------------------------------------ the pages
const KEYS = new Map(P.PROGRAM_PARAMS.map((p) => [p.key, p]));
const BANKS = Array.from({ length: PROGRAMS }, (_, i) => [i, C.slot(i)]);
const GAP_NOTE = 'Read names and Store leave what plays as it is; only a program with a pattern of 128 steps plays once it is stored.';

const program = {
  key: 'program', page: 'Program', icon: '▦', label: 'Program', size: C.PROGRAM, autoLoad: true, cols: 2,
  init: C.initProgram, params: P.PROGRAM_PARAMS, sections: P.PROGRAM_SECTIONS, layout: P.PROGRAM_LAYOUT, groupInfo: P.PROGRAM_INFO,
  name: programName, nameField,
  note: 'The program playing now. Changes are heard at once; Store keeps them.',
  fetch: async (api) => { const d = await readProgram(api, EDIT); mirrorProgram(api.ctx, d); return d; },
  sendParam: (p, _v, d, ctx) => {
    if (p.key === 'tempo') return [18, 19].map((at) => M.headerByte(ctx, at, d[at]));
    // the unit loads a type's own values only when it is chosen on its panel
    if (p.fx !== undefined) return [p.offset, ...P.fxStart(d, p.fx)].map((at) => M.programByte(ctx, at, d[at]));
    const n = Math.floor((p.offset - C.HEAD) / C.SOUND);
    if (n >= 0 && n < PADS) mirror(ctx, 'program', n, p.offset - soundAt(n), d[p.offset]);
    return M.programByte(ctx, p.offset, d[p.offset]);
  },
  sendAll: { label: 'Send to edit buffer', title: 'Send the whole program (3 s, heard at once); nothing is stored', build: (d, ctx) => { const c = C.cleanProgram(d); mirrorProgram(ctx, c); return M.program(ctx, EDIT, 0, c); } },
  toSyx: (d) => M.program(ALL, EDIT, 0, C.cleanProgram(d)),
  fromSyx: (msgs) => sortOut(msgs).find((x) => x.program)?.program ?? null,
  receive: (raw, d, ctx) => follow('program', raw, d, ctx),
  actions: [
    { label: 'Init', title: 'The unit\'s own starting program', run: (api) => { const d = C.initProgram(); api.setData(d); api.send(program.sendAll.build(d, api.ctx)); } },
    {
      label: 'Patterns to MIDI file', title: 'Four bars of every pattern that is not Off, a track for each sound',
      run: (api) => {
        const d = api.data; const g = globals(api.ctx); const global = g ? g[14] << 7 | g[15] : 0;
        const smf = patternsToSmf(d, { base: Math.min(104, baseKey(api.ctx)), channel: rxChannel(api.ctx), bpm: global > 1 ? Math.max(20, global / 10) : 120 });
        if (smf) downloadBlob(smf, `${safeFileName(`${NAME} ${programName(d)}`)}.mid`); else api.toast('Every pattern of this program is off or empty.', 'warn');
      },
    },
  ],
  kit: {
    label: 'Sounds', section: 'sounds', keepOrder: true, octave: -2, columns: P.KIT_COLUMNS.map(([key, label]) => ({ key, label, help: KEYS.get(`s0.${key}`).help })),
    maps: (d, ctx) => { const base = baseKey(ctx); return [{ key: 'kit', label: 'Global channel', title: 'The keys these sounds play by with Plug-in compatible off', kit: { label: programName(d), notes: Array.from({ length: PADS }, (_, n) => ({ note: base + n, label: labels(d)(n) })).filter((x) => x.note < 128) } }]; },
    param: (_m, col, note) => { const n = note - baseKey(unit.ctx ?? null); return n >= 0 && n < PADS ? KEYS.get(`s${n}.${col}`) : null; },
    channel: (_m, g) => { unit.ctx = g.ctx; return rxChannel(g.ctx); },
    playTitle: 'Plays on the unit\'s global channel, from the Map base key up',
  },
  multi: {
    page: 'MIDI channels', label: 'Sounds', count: PADS, section: (i) => `s${i}`, partLabel: (i) => `Sound ${C.two(i + 1)}`,
    columns: [{ label: 'Label', params: ['Label'], role: 'patch' }, { label: 'Tuned channel', params: ['Tuned channel'], role: 'channel' }, { label: 'Low key', params: ['Low key'] }, { label: 'High key', params: ['High key'] }, { label: 'Transpose', params: ['Transpose'] }],
    on: (i, d) => d[soundAt(i) + 88] > 0,
    channels: Array.from({ length: 16 }, (_, i) => [i + 1, String(i + 1)]),
    note: 'All 24 sounds play on the global channel, a key each from the Map base key up. A sound with a tuned channel is also played by pitch there.',
  },
  slots: {
    label: 'Programs', banks: [[0, 'P01-P50']], count: PROGRAMS, slotLabel: (_b, i) => C.slot(i), name: programName, writable: () => true, autoNames: [0],
    note: GAP_NOTE,
    recall: (_b, i, ctx) => M.command(ctx, C.OPEN, EDIT, i),
    fetch: async (api, _b, i) => { const d = await readProgram(api, EDIT, { first: [M.command(api.ctx, C.OPEN, EDIT, i)] }); mirrorProgram(api.ctx, d); return d; },
    fetchName: async (api, _b, i) => { const h = await readHeader(api, i); return programName(h); },
    store: (_b, i, ctx, d) => storeProgram(ctx, i, C.cleanProgram(d)),
    stored: async (api, _b, i, d) => { await awake(api, i); return C.kept(await readStored(api, i), C.cleanProgram(d)); },
  },
  toCommon: programToCommon, fromCommon: programFromCommon,
};

const sound = {
  key: 'sound', page: 'Sound', icon: '◆', label: 'Sound', size: C.SOUND, autoLoad: true, cols: 3,
  init: C.initSound, params: P.SOUND_PARAMS, sections: P.SOUND_SECTIONS, layout: P.SOUND_LAYOUT, groupInfo: P.SOUND_INFO,
  name: (d) => P.SOUND_PARAMS[0].options[d[0]][1].slice(4),
  target: {
    label: 'Sound', title: 'Which of the program\'s 24 sounds to edit',
    options: (ctx) => { const d = loaded(ctx ?? unit.ctx, 'program'); return Array.from({ length: PADS }, (_, n) => [n, d ? labels(d)(n) : C.two(n + 1)]); },
    value: () => unit.pad, set: (v) => { unit.pad = Number(v); },
  },
  note: 'One sound of the program playing now, with its pattern. Changes are heard at once; Store on the Program page keeps the whole program.',
  fetch: async (api) => { const n = unit.pad; const d = await readSound(api, EDIT, n); mirrorSound(api.ctx, n, d); return d; },
  sendParam: (p, _v, d, ctx) => { mirror(ctx, 'sound', unit.pad, p.offset, d[p.offset]); return M.soundByte(ctx, unit.pad, p.offset, d[p.offset]); },
  sendAll: { label: 'Send to edit buffer', title: 'Send the whole sound with its pattern; nothing is stored', build: (d, ctx) => { const c = C.cleanSound(d); mirrorSound(ctx, unit.pad, c); return M.wholeSound(ctx, EDIT, unit.pad, c); } },
  toSyx: (d) => M.wholeSound(ALL, EDIT, unit.pad, C.cleanSound(d)),
  fromSyx: (msgs) => { const x = sortOut(msgs); const s = x.find((y) => y.sound); if (s) return s.sound; const p = x.find((y) => y.program); return p ? C.padOf(p.program, unit.pad) : null; },
  receive: (raw, d, ctx) => follow('sound', raw, d, ctx),
  actions: [{ label: 'Init', title: 'The unit\'s own starting sound, without a pattern', run: (api) => { const d = C.initSound(); d.set(api.data.slice(88, 92), 88); api.setData(d); api.send(sound.sendAll.build(d, api.ctx)); } }],
  slots: {
    label: 'Stored sounds', banks: BANKS, count: PADS, slotLabel: (_b, i) => C.two(i + 1), name: (d) => sound.name(d), writable: () => true, namesOnOpen: false,
    note: `The 24 sounds of each stored program. Edit takes one into the sound chosen above; Store replaces one in its stored program. ${GAP_NOTE}`,
    recall: () => null,
    fetchName: async (api, b, i) => sound.name(await readSound(api, BUFFER, i, [openPlace(api.ctx, b)])),
    scanBank: (api, b, onName, stop) => quietly(async () => {
      api.send(openPlace(api.ctx, b));
      for (let i = 0; i < PADS && !stop?.(); i++) onName(i, sound.name((await ask(api, M.askSound(api.ctx, BUFFER, i), (m) => m.type === 0x10 && m.loc === BUFFER && m.n === i)).data));
    }),
    fetch: async (api, b, i) => { const d = await readSound(api, BUFFER, i, [openPlace(api.ctx, b)]); api.send(sound.sendAll.build(d, api.ctx)); return d; },
    play: async (api, b, i) => { api.setData(await sound.slots.fetch(api, b, i)); },
    store: (b, i, ctx, d) => {
      const c = C.cleanSound(d); const playing = loaded(ctx, 'program');
      if (!C.usesLast(c)) return [openPlace(ctx, b), ...M.wholeSound(ctx, BUFFER, i, c), storePlace(ctx, b)];
      return [M.command(ctx, C.OPEN, EDIT, b), ...M.wholeSound(ctx, EDIT, i, c), M.command(ctx, C.STORE, EDIT, b), ...(playing ? M.program(ctx, EDIT, 0, C.cleanProgram(playing)) : [])];
    },
    stored: async (api, b, i, d) => { await awake(api, b); return C.kept(await readSound(api, BUFFER, i, [openPlace(api.ctx, b)]), C.cleanSound(d)); },
  },
  generator: { exclude: ['b0', 'Not used', P.G.PAT, P.G.STEPS, P.G.OUT, P.G.TUNED, P.G.GLIDE, P.G.UNI] },
  toCommon, fromCommon,
};

const global = {
  key: 'global', page: 'Global', icon: '⚙', label: 'Settings', size: C.SETTINGS, autoLoad: true, cols: 2,
  init: C.initSettings, params: P.SETTING_PARAMS,
  layout: ['MIDI', 'Sending', 'Tempo and patterns', 'Sound', 'Display', 'More'].map((group) => ({ group })),
  request: (ctx) => M.askSettings(ctx), match: (raw) => parse(raw)?.type === 0x14, decode: (raw) => C.cleanSettings(parse(raw).data),
  note: 'Changes work at once and the unit keeps them.',
  sendParam: (p, _v, d, ctx) => (p.key === 'tempo' ? [14, 15] : [p.offset]).map((at) => M.setting(ctx, at, d[at])),
  sendAll: { label: `Send to the ${NAME}`, title: 'Send all settings', build: (d, ctx) => M.settings(ctx, C.cleanSettings(d)) },
  toSyx: (d) => M.settings(ALL, C.cleanSettings(d)),
  fromSyx: (msgs) => sortOut(msgs).find((x) => x.settings)?.settings ?? null,
  receive: (raw, d, ctx) => follow('global', raw, d, ctx),
};

// ------------------------------------------------------------------ the definition
const neverSend = (raw) => (C.isOurs(raw) && raw[4] >= 0x70 ? `an OS update message for the ${NAME}` : null);
const where = (m) => (m.loc === EDIT ? 'edit buffer' : m.type === 0x11 ? C.slot(m.n) : 'stored program');
function describe(raw) {
  if (!C.isOurs(raw)) return null;
  if (raw[4] >= 0x70) return `${NAME} OS update`;
  const m = parse(raw);
  if (!m) return `${NAME} message (damaged)`;
  if (m.type === 0x07) return `${NAME} ${{ 1: `store ${C.slot(m.n)}`, 2: `open ${C.slot(m.n)}`, 3: 'request whole program', 4: 'starting program' }[m.what] ?? 'command'}`;
  const what = { 0: `sound ${(m.n ?? 0) + 1}`, 1: 'program name and settings', 3: `pattern ${(m.n ?? 0) + 1}`, 4: 'settings', 5: `effect ${(m.n ?? 0) + 1}` }[m.type & 15];
  const kind = ['request ', '', 'change of '][m.type >> 4];
  return `${NAME} ${kind}${what}${m.loc !== undefined ? ` (${where(m)})` : ''}${m.type === 0x11 ? ` "${programName(m.data)}"` : ''}`;
}
// A store sent from the library: a question after it, so that the next program waits until the unit hears again (TIDYING).
const rewriteOnSend = (raw) => { const m = parse(raw); return m?.type === 0x07 && m.what === C.STORE ? [Uint8Array.from(raw), Uint8Array.from(M.askHeader(ALL, BUFFER, m.n))] : null; };
const awaitOnSend = (raw) => { const m = parse(raw); return m?.type === 0x01 && m.loc === BUFFER ? { timeout: TIDYING, answer: (r) => { const a = parse(r); return a?.type === 0x11 && a.loc === BUFFER && a.n === m.n; } } : null; };
const fromPlace = (n) => (raw) => { const m = parse(raw); return C.isDump(m) && m.loc === BUFFER && (m.type !== 0x11 || m.n === n); };

export default {
  coverage: 'Edits every value of the 24 sounds of a program (oscillators, FM, crack, filter, modulations, envelopes, LFOs, output, keys), their patterns of up to 128 steps, the four effects, the program and the settings; reads and stores the 50 programs and single sounds in them, for OS 1.03.',
  sysex: { manufacturer: [0x3e], model: 0x11, deviceIdDefault: 0x7f },
  identity: (raw) => raw[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 6 && raw[4] === 2 && raw[5] === 0x3e && raw[6] === 0x11,
  minGap: 2,
  // measured in the unit's own system: it is deaf for 415 ms while it writes a program into its flash memory
  gapAfter: (b) => { const m = parse(b); return m?.type !== 0x07 ? 0 : m.what === C.STORE ? 600 : m.what === C.DUMP ? 0 : 350; },
  unitSetup: [
    { name: 'GlobalChn', value: 'the channel chosen here, or omni', where: 'Global page', need: 'Play and program changes.' },
    { name: 'Ctl. Send', value: 'SysEx', where: 'Global page', need: 'the editor to follow the unit\'s knobs.' },
  ],
  recognise: (raw) => C.isDump(parse(raw)),
  isOwn: C.isOurs,
  isRequest: (raw) => { const m = parse(raw); return !!m && (m.type < 0x07 || (m.type === 0x07 && m.what === C.DUMP)); },
  neverSend, skipOnSend: neverSend,
  describe, simulate, rewriteOnSend, awaitOnSend,
  libraryItems: (msgs) => sortOut(msgs.filter(C.isOurs)).map((x, i) => {
    const item = { key: String(i), name: '', msgs: x.msgs.map(toAll) };
    if (x.program) return { ...item, label: x.loc === EDIT && x.stored === undefined ? 'Edit buffer' : `Program ${C.slot(x.stored ?? x.n)}`, name: programName(x.program), object: 'program', data: x.program };
    if (x.sound) return { ...item, label: `Sound ${C.two(x.n + 1)}`, name: sound.name(x.sound), object: 'sound', data: x.sound };
    if (x.settings) return { ...item, label: 'Settings', object: 'global', data: x.settings };
    return { ...item, label: describe(x.msgs[0]).slice(NAME.length + 1) };
  }),
  sendQuestion: (msgs) => {
    const n = new Set(msgs.map(parse).filter((m) => m?.type === 0x07 && m.what === C.STORE).map((m) => m.n));
    return n.size ? { title: 'Store', ok: 'Send', text: `This replaces ${n.size === 1 ? `program ${C.slot([...n][0])}` : `${n.size} programs`} in the unit's memory.`, more: 'Save the unit\'s own programs first: Complete dump.' } : null;
  },
  objects: [program, sound, global],
  requests: [
    { label: 'Current program', bytes: (ctx) => M.askProgram(ctx, EDIT) },
    { label: 'Settings', bytes: (ctx) => M.askSettings(ctx) },
  ],
  fullDump: [
    { request: 'Settings', entry: 'Settings', expect: 1, accept: (raw) => parse(raw)?.type === 0x14 },
    ...Array.from({ length: PROGRAMS }, (_, n) => ({
      label: `Program ${C.slot(n)}`, entry: 'Programs', group: 'Programs', expect: PROGRAM_MESSAGES, timeout: 3000, seconds: 3,
      bytes: (ctx) => [openPlace(ctx, n), ...M.askProgram(ctx, BUFFER, n)], accept: fromPlace(n),
    })),
  ],
  // each program with the message that stores it, so that the saved dump can be sent back
  afterFullDump: async ({ results }) => {
    for (const r of results) {
      const list = (r.messages || []).map(toAll); const x = sortOut(list);
      const p = x.length === 1 ? x[0].program : null;
      r.messages = p ? (C.usesLast(p) ? storeProgram(ALL, x[0].n, p).map((m) => Uint8Array.from(m)) : [...list, Uint8Array.from(storePlace(ALL, x[0].n))]) : list;
    }
  },
};

export const _test = { unit, follow, program, sound, global, nameField };
