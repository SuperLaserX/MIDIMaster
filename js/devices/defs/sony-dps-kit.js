// The parts of the Sony DPS-R7 / DPS-D7 / DPS-M7 / DPS-F7 editors that are the same in all of them (docs/devices/sony-dps7.md):
// messages, value texts, the user memories, the program change table with the MIDI channel, the SYSTEM settings, demo mode,
// files and pacing. A unit gives what is its own (makeKit's argument): its program format, its tables, its sizes.

import { programChoices } from '../generic/program-list.js';
import * as M from './sony-dps-common.js';

const { word, setWord, unhex } = M;
export const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
export const list = (texts, first = 0) => texts.map((t, i) => [i + first, t]);
export const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
export const USERS = 256;
const CMD = { all: 0x10, users: 0x11, system: 0x12, midi: 0x13, program: 0x14, dumpAll: 0x18, dumpUsers: 0x19, dumpSystem: 0x1a, dumpMidi: 0x1b, dumpProgram: 0x1c };
const SYS = 0x30, MIDI = 0x102, START = 0x200; // the user memories: an index of 256 words, programs from 0200h
const Y = { unitTime: 4, unitLevel: 5, unitQ: 6, clock: 10, name: 16, birth: 32, compare: 35, dial: 36 };
export const OWN = 127; // the program change the editor sets for the memory it sends to
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const dateText = (y, m, day) => (MONTHS[m - 1] ? `'${String(y).padStart(2, '0')} ${MONTHS[m - 1]} ${day}` : '--');
export const dateWord = (v) => dateText(v >> 9, (v >> 5) & 15, v & 31);
export const numeric = (t) => { const x = parseFloat(String(t).replace(',', '.').replace(/[^\d.+-]*/, '')); return Number.isFinite(x) ? x : NaN; };
export const clampTo = (v, lo, hi) => (Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.round(v))) : null);
export const knob = { control: 'knob', knobScale: 'raw' };
export const PHASE = list(['normal', 'inverse']), ON = list(['off', 'on']);
export const bit = (at, mask) => ({ get: (d) => (d[at] & mask ? 1 : 0), set: (d, v) => { d[at] = (d[at] & ~mask) | (v ? mask : 0); } });
/** A value of the unit's that is only shown: its text alone. */
export const shown = (get, text) => ({ readOnly: true, get, set: () => {}, options: [[0, '--']], control: 'list', dynamic: (d) => ({ options: [[get(d), text(get(d))]] }) });
/** The names a block's rows have in the menu of the MIDI controls. */
export const spread = (rows) => rows.flatMap(([name, , , , , two]) => (two === undefined ? [name] : [`${name} sync`, `${name} ch1`, `${name} ch2`]));
export const controlOptions = (names) => [[125, 'off'], ...names.slice(0, 122).map((t, v) => [v, /^\d+$/.test(t) ? `Control ${t}` : `Control ${v} ${t}`]), ...[122, 123, 124].map((v) => [v, names[v]])];
/** The number of a frequency text in Hz. */
export const hzText = (text) => { const x = parseFloat(text); return /kHz/.test(text) ? x * 1000 : x; };
export const nearestOf = (lo, hi, f, want) => range(lo, hi).reduce((p, v) => (Math.abs(f(v) - want) < Math.abs(f(p) - want) ? v : p), lo);
/** Keep a parameter's value inside what the unit's page can set; `hi`: a top of its own. */
export function keepInRange(d, p, top) {
  const view = p.dynamic ? { ...p, ...p.dynamic(d) } : p;
  if (view.hidden || p.readOnly) return;
  const get = p.get ?? ((x) => (p.size === 2 ? word(x, p.offset) : x[p.offset])), set = p.set ?? ((x, v) => { if (p.size === 2) setWord(x, p.offset, v); else x[p.offset] = v; });
  const v = get(d), vals = view.options?.map(([x]) => x), lo = vals ? Math.min(...vals) : p.min, hi = vals ? Math.max(...vals) : top ?? p.max;
  if (v < lo || v > hi) set(d, Math.max(lo, Math.min(hi, v)));
}

/**
 * The common part of one unit. u: {
 *   model ('d7'), label ('DPS-D7'), full (the value of 100 %), fs (samples in a millisecond), fw (its generated tables),
 *   area (bytes of the user memories), div (what the addresses in them are divided by), expand, compress, stored (as the unit
 *   keeps it, compress by default), recordLength, nameOf, kindOf (text for a program's kind), guarded (record -> protected),
 *   genuine (record -> its sum is right: what a unit answers for an empty memory is rubbish that may look like a program),
 *   single (one memory may be asked for only while the memories end below this address: over it the OS writes into them),
 *   seconds (of the dump of all memories), scanNote, timeUnits, settle (pause after a program), demo (presets) }
 */
export function makeKit(u) {
  const { model: MODEL, label: LABEL, full: FULL, fs: FS, area: AREA, div: DIV = 1, expand, compress, stored = compress, recordLength, nameOf } = u, { LISTS, DB, DB_FINE, CHARS, FACTORY, PRESETS } = u.fw;
  const chOf = (ctx) => (ctx?.channel ?? 0) & 15;
  /** What the editor knows of the unit. */
  const fresh = () => ({ target: 1, midiRead: false, sysRead: false, time: 1, level: 0, q: 0, used: null, records: null, guarded: new Set(), replaced: null });
  const unit = fresh();
  const ROMS = PRESETS.map((h) => expand(unhex(h))), ROM = ROMS.length, BYPASS = USERS + ROM, PRESET_NAMES = ROMS.map(nameOf);
  const preset = (n) => Uint8Array.from(ROMS[n]);

  // ---------------------------------------------------------------- messages
  /** The number a memory has in requests, dumps and the program change table: 0-255 user U1-U256, 256-355 presets, 356 BYPASS. */
  const cmdOf = (base, n) => [base | (n >> 7), n & 0x7f];
  const programRequest = (ch, n) => { const [c, l] = cmdOf(CMD.program, n); return M.message(MODEL, ch, c, [l]); };
  const recordDump = (ch, n, r) => { const [c, l] = cmdOf(CMD.dumpProgram, n); return M.message(MODEL, ch, c, [l, ...M.pack(r)]); };
  const programDump = (ch, n, d) => recordDump(ch, n, compress(d));
  const request = (ch, what) => M.message(MODEL, ch, CMD[what]);
  const systemDump = (ch, d) => M.message(MODEL, ch, CMD.dumpSystem, M.pack(d));
  const midiDump = (ch, d) => M.message(MODEL, ch, CMD.dumpMidi, M.pack(d));
  /** All user memories in one message, as the unit lays them out: records[n] is a stored program or null. */
  function usersDump(ch, records) {
    const b = new Uint8Array(2 + AREA); let at = START;
    records.forEach((r, i) => { if (r?.length && at + r.length <= AREA) { setWord(b, 2 + 2 * i, at / DIV); b.set(r, 2 + at); at += r.length; } });
    setWord(b, 0, at / DIV);
    return M.message(MODEL, ch, CMD.dumpUsers, M.pack(b));
  }
  /** What a message of this unit says, or null. */
  function parse(raw) {
    const f = M.frame(raw, MODEL);
    if (!f) return null;
    const { ch, cmd, chars } = f;
    if (cmd >= CMD.program && cmd <= 0x16) return chars.length === 1 ? { kind: 'request', what: 'program', n: ((cmd & 3) << 7) | chars[0], ch } : null;
    if (cmd >= CMD.all && cmd <= CMD.midi) return chars.length ? null : { kind: 'request', what: ['all', 'users', 'system', 'midi'][cmd - CMD.all], ch };
    if (cmd >= CMD.dumpProgram && cmd <= 0x1f) {
      const n = ((cmd & 3) << 7) | chars[0], r = M.unpack(chars.slice(1));
      if (n < USERS && r.length > 16 && !u.genuine(r)) return { kind: 'empty', n, ch };
      const d = expand(r);
      return d && n < BYPASS ? { kind: n < USERS ? 'program' : 'preset', n, data: d, ch } : null;
    }
    const b = cmd >= CMD.dumpUsers && cmd < CMD.dumpProgram ? M.unpack(chars) : null;
    if (cmd === CMD.dumpSystem) return b.length === SYS ? { kind: 'system', data: b, ch } : null;
    if (cmd === CMD.dumpMidi) return b.length === MIDI ? { kind: 'midi', data: b, ch } : null;
    if (cmd !== CMD.dumpUsers || b.length < 2 + START) return null;
    const mem = b.subarray(2), records = range(0, USERS - 1).map((i) => { const at = word(mem, 2 * i) * DIV, n = at >= START && at < mem.length ? recordLength(mem, at) : 0; return n ? mem.slice(at, at + n) : null; });
    return { kind: 'users', end: word(b, 0) * DIV, records, ch };
  }

  // ---------------------------------------------------------------- values as the display shows them
  const decimals = (v) => (v >= DB_FINE ? 3 : 2);
  /** How far under full level v is, in the unit's own rounding. */
  const decibels = (v) => { const p = 10 ** decimals(v); return (Math.trunc(20 * Math.log10(FULL / v) * p) + parseInt(DB[v - 1], 36) - 8) / p; };
  function levelText(v) {
    if (!unit.level) return `${M.percent(v, FULL)} %`;
    if (!v) return '-- dB';
    const n = decibels(v);
    return `${n ? '-' : ''}${n.toFixed(decimals(v))} dB`;
  }
  const parsePercents = (t) => { const x = numeric(t); return Number.isFinite(x) ? M.parsePercent(Math.max(0, Math.min(100, x)), FULL) : null; };
  function parseLevel(t) {
    const x = numeric(t);
    if (!Number.isFinite(x)) return /--|off/i.test(t) ? 0 : null;
    if (!/db/i.test(t) && (!unit.level || /%/.test(t))) return parsePercents(t);
    const y = clampTo(FULL * 10 ** (-Math.abs(x) / 20), 1, FULL), off = (v) => Math.abs(decibels(v) - Math.abs(x));
    return range(Math.max(1, y - 6), Math.min(FULL, y + 6)).reduce((p, v) => (off(v) < off(p) ? v : p), y);
  }
  /** The parameter fields of the values more than one unit has, by meaning. */
  const values = {
    percents: (lo, hi) => ({ min: lo, max: hi, size: 2, ...knob, format: (v) => `${M.percent(v, FULL)} %`, parse: parsePercents }),
    time: (lo, hi, step = 1) => ({ min: lo, max: hi, size: 2, ...knob, format: (v) => M.timeText(v * step, unit.time, FS), parse: (t) => clampTo(M.parseTime(t, unit.time, FS) / step, lo, hi) }),
    level: (lo, hi, at) => ({ min: lo, max: hi, size: 2, ...knob, format: levelText, parse: (t) => clampTo(parseLevel(t) ?? NaN, lo, hi), get: (d) => word(d, at) & 0x7fff, set: (d, v) => setWord(d, at, (word(d, at) & 0x8000) | v) }), // its top bit is the phase
    phase: (at) => ({ size: 1, options: PHASE, control: 'switch', ...bit(at, 0x80) }),
    degrees: (lo, hi) => ({ min: lo, max: hi, size: 2, ...knob, format: (v) => `${v}°`, parse: (t) => clampTo(numeric(t), lo, hi) }),
    gain: (lo, hi) => ({ min: lo, max: hi, ...knob, format: (v) => `${((v - 120) / 10).toFixed(1)} dB`, parse: (t) => clampTo(numeric(t) * 10 + 120, lo, hi) }),
    freq: (lo, hi) => ({ options: list(LISTS.freq).slice(lo, hi + 1), control: 'list' }),
    q: (lo = 0, hi = 7) => ({ options: list(LISTS.q).slice(lo, hi + 1), control: 'list', dynamic: () => ({ options: list(unit.q ? LISTS.oct : LISTS.q).slice(lo, hi + 1) }) }),
    /** Speed of an LFO; over 355 the display's number starts again (390 reads 4.40 Hz). */
    speed: (lo, hi) => ({ min: lo, max: hi, size: 2, ...knob, format: (v) => `${(v < 100 ? v / 100 : (v > 355 ? v - 346 : v - 90) / 10).toFixed(2)} Hz`, parse: (t) => { const x = numeric(t); return clampTo(x < 1 ? x * 100 : x * 10 + 90, lo, hi); } }),
    /** A number with a text of its own for every value. */
    table: (texts, first, hi) => ({ min: first, max: hi, size: 2, ...knob, format: (v) => texts[v - first] ?? String(v), parse: (t) => { const x = numeric(t); return Number.isFinite(x) ? nearestOf(first, hi, (v) => parseFloat(texts[v - first]), x) : null; } }),
  };

  // ---------------------------------------------------------------- playing a memory
  const initMidi = () => unhex(FACTORY.midi), initSystem = () => unhex(FACTORY.system);
  const midiOf = (ctx) => (ctx?.data?.midi?.length === MIDI ? ctx.data.midi : initMidi());
  const entry = (d, p) => word(d, 2 + 2 * p);
  /** The program change that plays memory n (cmdOf's numbers); none when the table does not hold it. */
  function playMessages(n, ctx) {
    const p = range(0, 127).find((x) => entry(midiOf(ctx), x) === n);
    return p === undefined ? [] : [[0xc0 | chOf(ctx), p]];
  }
  /** What program change 128 played before Send took it; null when Send did not, or it was changed since. */
  const replacedEntry = (d) => (unit.replaced && d?.length === MIDI && entry(d, OWN) === unit.replaced.now ? unit.replaced.old : null);
  /** The same for a user memory just written: when no program change plays it, number 128 is set to it. */
  function hearMessages(n, ctx) {
    const out = playMessages(n, ctx), d = ctx?.data?.midi;
    if (out.length || !unit.midiRead || d?.length !== MIDI) return out;
    unit.replaced = { old: replacedEntry(d) ?? entry(d, OWN), now: n };
    setWord(d, 2 + 2 * OWN, n);
    return [midiDump(chOf(ctx), d), [0xc0 | chOf(ctx), OWN]];
  }
  const note = (m, d) => { const r = stored(d); if (unit.used) { unit.used[m - 1] = r.length; unit.records[m - 1] = r; } unit.guarded[u.guarded(r) ? 'add' : 'delete'](m); };
  const programSend = (m, d, ctx) => { const out = [programDump(chOf(ctx), m - 1, d), ...hearMessages(m - 1, ctx)]; note(m, d); return out; };
  const userName = (m, ctx) => ctx?.names?.program?.get?.(`1:${m - 1}`);
  /** Bytes left for user programs once memory m holds d; null when the memories have not been read. */
  const room = (m, d) => (unit.used ? AREA - START - unit.used.reduce((p, x, i) => p + (i === m - 1 ? 0 : x), 0) - compress(d).length : null);
  const numberText = (n) => (n === BYPASS ? 'BYPASS' : n >= USERS ? `P${n - USERS + 1}` : `U${n + 1}`);
  const entryText = (n, ctx) => { const name = n === BYPASS ? '' : n >= USERS ? PRESET_NAMES[n - USERS] : userName(n + 1, ctx); return `${numberText(n)}${name ? ` "${name}"` : ''}`; };
  function storeQuestion(m, d, ctx) {
    const now = userName(m, ctx), left = room(m, d), plays = playMessages(m - 1, ctx).length;
    return [
      `Write "${nameOf(d)}" into memory U${m} of the ${LABEL}${now ? `, which holds "${now}"${unit.guarded.has(m) ? ' and is protected' : ''}` : ', replacing what it holds'}?`,
      left !== null && left <= 0 ? `The unit's memory is too full: ${1 - left} bytes are missing.` : '',
      plays ? '' : unit.midiRead ? `Program change ${OWN + 1}, now ${entryText(entry(midiOf(ctx), OWN), ctx)}, will be set to play it; the MIDI page can put it back.` : 'It will not be played: read the program changes first (MIDI page).',
      'Bulk dump receive must be on.',
    ].filter(Boolean).join(' ');
  }
  const ask = async (api, msg, ok, timeout) => { const r = await api.g.client.request(Uint8Array.from(msg), { match: (_x, raw) => { const y = parse(raw); return !!y && ok(y); }, timeout }); return parse(r.raw ?? r); };
  /** What all memories read tell: their contents, the room taken, which are protected. */
  function learn(records) { unit.records = records; unit.used = records.map((r) => r?.length ?? 0); unit.guarded = new Set(records.flatMap((r, i) => (r && u.guarded(r) ? [i + 1] : []))); }
  const askUsers = async (api) => { const x = await ask(api, request(chOf(api.ctx), 'users'), (y) => y.kind === 'users', Math.round(u.seconds * 2700)); learn(x.records); return x.records; };
  const askMemory = (api, m) => ask(api, programRequest(chOf(api.ctx), m - 1), (y) => (y.kind === 'program' || y.kind === 'empty') && y.n === m - 1, 1500);
  async function readMemory(api, m) {
    if (u.single && !unit.used) await askUsers(api);
    if (unit.used && !unit.used[m - 1]) throw new Error(`Memory U${m} is empty`);
    if (u.single && START + unit.used.reduce((p, n) => p + n, 0) > u.single) return expand(unit.records[m - 1]);
    let x;
    try { x = await askMemory(api, m); } catch (err) { if (err?.cancelled) throw err; throw new Error(`No program from memory U${m}: it is empty, or the unit does not answer`, { cause: err }); }
    if (!x.data) throw new Error(`Memory U${m} is empty`);
    note(m, x.data); return x.data;
  }
  /** The parts every unit's program object has. */
  const programPart = {
    notLive: true, namesFrom: ['program', 'midi', 'system'],
    note: () => `Edited here: the ${LABEL} takes no single parameter changes. Send writes this into memory U${unit.target} and plays it.`,
    target: {
      label: 'Memory', title: `The user memory Send writes (U1-U${USERS})`,
      options: (ctx) => range(1, USERS).map((m) => { const n = userName(m, ctx); return [m, n ? `U${m} ${n}` : `U${m}`]; }),
      value: () => unit.target,
      set: (v) => { unit.target = Number(v); },
    },
    name: nameOf,
    category: () => 'none',
    patchKinds: ['effect'],
    sendAll: { label: 'Send', title: `Write this into the memory chosen above (U1-U${USERS}) and play it`, question: (d, ctx) => storeQuestion(unit.target, d, ctx), build: (d, ctx) => programSend(unit.target, d, ctx) },
    slots: {
      label: 'Memories', banks: [[0, `Presets P1-P${ROM}`], [1, `User U1-U${USERS}`]],
      count: (bank) => (bank ? USERS : ROM),
      slotLabel: (bank, i) => `${bank ? 'U' : 'P'}${i + 1}`,
      names: (bank) => (bank ? null : PRESET_NAMES),
      note: (bank) => (bank ? `Edit reads a memory; Store writes the one edited here. ${u.scanNote}` : 'Edit opens a preset here; the unit plays it too if a program change holds it (MIDI page).'),
      writable: (bank) => bank === 1,
      name: nameOf,
      fetch: async (api, bank, i) => {
        const d = bank ? await readMemory(api, i + 1) : preset(i);
        if (bank) unit.target = i + 1;
        const out = playMessages(bank ? i : USERS + i, api.ctx);
        if (out.length) api.send(out);
        return d;
      },
      scanBank: async (api, _bank, onName) => {
        (await askUsers(api)).forEach((r, i) => onName(i, r ? nameOf(expand(r)) : ''));
      },
      recall: (bank, i, ctx) => playMessages(bank ? i : USERS + i, ctx),
      store: (_bank, i, ctx, d) => { unit.target = i + 1; return programSend(i + 1, d, ctx); },
      storeQuestion: (_bank, i, ctx, d) => storeQuestion(i + 1, d, ctx),
    },
    toSyx: (d, ctx) => programDump(chOf(ctx), unit.target - 1, d),
    fromSyx: (msgs) => { for (const raw of msgs) { const x = parse(raw); if (x?.kind === 'program' || x?.kind === 'preset') return x.data; const r = x?.kind === 'users' && x.records.find(Boolean); if (r) return expand(r); } return null; },
  };
  /** The name's lines as the display breaks it. */
  const nameLines = (at, width) => [0, 1].map((i) => {
    const line = (d) => d.subarray(at + width * i, at + width * i + width);
    return { length: width, get: (d) => M.nameText(line(d)).trimEnd(), set: (d, t) => { M.setNameText(line(d), t); return d; }, chars: CHARS + M.SIGN, label: `Name, line ${i + 1}`, help: `The display shows the name in two lines of ${width} characters. ${M.SIGN} stands for a katakana or graphic character of the unit, kept as it is` };
  });

  // ---------------------------------------------------------------- program changes and the MIDI channel
  const ROM_NAMES = new Map(PRESET_NAMES.map((n, i) => [`0:${i}`, n]));
  const memNames = (ctx) => { const m = new Map(ROM_NAMES); ctx?.names?.program?.forEach?.((n, k) => { if (String(k).startsWith('1:') && n) m.set(k, n); }); return m; };
  const ENTRIES = { object: 'program', values: [...range(USERS, BYPASS), ...range(0, USERS - 1)], label: numberText, slot: (n) => (n === BYPASS ? null : n >= USERS ? [0, n - USERS] : [1, n]) };
  const entryList = { control: 'list', options: programChoices(null, { ...ENTRIES, names: ROM_NAMES }), dynamic: (_d, ctx) => ({ options: programChoices(ctx, { ...ENTRIES, names: memNames(ctx) }) }) };
  const midi = {
    key: 'midi', mainlib: false, page: 'MIDI', icon: '♪', label: 'MIDI settings', size: MIDI, cols: 4, autoLoad: true, namesFrom: ['program'],
    init: initMidi,
    params: [
      { key: 'omni', label: 'Omni', group: 'MIDI', section: 'set', offset: 0, options: ON, control: 'switch', help: 'On: program changes, controls and notes are taken on every channel. SysEx always needs the unit\'s own channel' },
      { key: 'channel', label: 'Channel', group: 'MIDI', section: 'set', offset: 1, options: range(0, 15).map((v) => [v, String(v + 1)]), control: 'list', help: 'The unit\'s MIDI channel, for SysEx too. After a change set the same channel on the Connect page' },
      ...range(0, 127).map((p) => ({ key: `p${p}`, label: `Program change ${p + 1}`, group: `Program changes ${p - (p % 16) + 1}-${p - (p % 16) + 16}`, section: `p${p >> 5}`, offset: 2 + 2 * p, size: 2, ...entryList, help: `What program change ${p + 1} plays: a preset P, a user memory U, or BYPASS` })),
    ],
    sections: [{ key: 'set', label: 'Channel' }, ...range(0, 3).map((i) => ({ key: `p${i}`, label: `Program changes ${32 * i + 1}-${32 * i + 32}` }))],
    warning: () => (unit.midiRead ? null : 'These settings have not been read from the unit: changes stay here until Get from device or Send.'),
    note: (ctx) => { const was = replacedEntry(ctx?.data?.midi); return `A change is stored on the unit at once; bulk dump receive must be on.${was === null ? '' : ` Send set program change ${OWN + 1}: it was ${numberText(was)}.`}`; },
    actions: [{
      label: `Put program change ${OWN + 1} back`, title: 'Send set it to play the memory it wrote; this puts the old entry back on the unit',
      available: (g) => replacedEntry(g?.ctx?.data?.midi) !== null,
      run: (api) => { const d = Uint8Array.from(api.data), was = replacedEntry(d); if (was === null) return; setWord(d, 2 + 2 * OWN, was); unit.replaced = null; api.setData(d); api.send([midiDump(chOf(api.ctx), d)]); },
    }],
    fetch: async (api) => { const x = await ask(api, request(chOf(api.ctx), 'midi'), (y) => y.kind === 'midi', 2500); unit.midiRead = true; return x.data; },
    receive: (raw) => { const x = parse(raw); if (x?.kind !== 'midi') return null; unit.midiRead = true; return x.data; },
    sendParam: (_p, _v, d, ctx) => (unit.midiRead ? [midiDump(chOf(ctx), d)] : []),
    sendAll: {
      label: 'Send', title: 'Send the channel and the 128 program changes',
      question: () => (unit.midiRead ? `Replace the MIDI channel and the program changes of the ${LABEL}?` : 'The unit\'s settings have not been read. Replace its channel and program changes by the ones shown here? Cancel and use Get from device to keep them.'),
      build: (d, ctx) => { unit.midiRead = true; return [midiDump(chOf(ctx), d)]; },
    },
    toSyx: (d, ctx) => midiDump(chOf(ctx), d),
    fromSyx: (msgs) => { for (const raw of msgs) { const x = parse(raw); if (x?.kind === 'midi') return x.data; } return null; },
  };

  // ---------------------------------------------------------------- SYSTEM settings
  const follow = (d) => { unit.time = Math.min(d[Y.unitTime], u.timeUnits.length - 1); unit.level = d[Y.unitLevel] & 1; unit.q = d[Y.unitQ] & 1; return d; };
  const withClock = (d, now = new Date()) => { const o = Uint8Array.from(d); o.set([now.getFullYear() % 100, now.getMonth() + 1, now.getDate(), now.getHours(), now.getMinutes(), now.getSeconds()], Y.clock); return o; };
  const sysList = (key, label, group, offset, texts, help, more = {}) => ({ key, label, group, offset, options: list(texts), control: 'list', help, ...more });
  const system = {
    key: 'system', mainlib: false, page: 'System', icon: '⚙', label: 'System', size: SYS, cols: 4, autoLoad: true,
    init: initSystem,
    params: [
      sysList('timeUnit', 'Time', 'Units', Y.unitTime, u.timeUnits, `How times are shown, on the unit and here: samples at ${FS} kHz, milliseconds, metres of sound, quarter notes a minute${u.timeUnits.length > 4 ? ', feet and inches of sound' : ''}`),
      sysList('levelUnit', 'Level', 'Units', Y.unitLevel, LISTS.levelUnit, 'How levels are shown, on the unit and here'),
      sysList('qUnit', 'Q', 'Units', Y.unitQ, LISTS.qUnit, 'The width of the parametric band as q or in octaves'),
      sysList('input', 'Input mode', 'Audio', 0, ['stereo', 'mono'], 'stereo or mono input'),
      sysList('help', 'Auto help', 'Display and dial', 1, ['off', 'on'], 'On: help texts come up by themselves', { control: 'switch' }),
      sysList('load', 'Load form', 'Display and dial', 2, LISTS.load, 'auto load: the dial loads a memory at once; enter load: ENTER does'),
      sysList('loadTime', 'Load time', 'Display and dial', 3, LISTS.loadTime, 'How long the dial must rest before a memory loads'),
      sysList('dial', 'Dial sensitivity', 'Display and dial', Y.dial, range(1, 12).map(String), 'How far one turn of the dial goes'),
      sysList('compare', 'Memory compare', 'Display and dial', Y.compare, LISTS.compare, 'What the EDIT key compares'),
      sysList('remoteCh', 'Remote channel', 'Wired remote controller', 7, range(1, 15).map(String), 'The unit\'s number on the remote controller\'s cable'),
      sysList('remoteBaud', 'Remote baud rate', 'Wired remote controller', 8, LISTS.baud, 'The speed on that cable'),
      { key: 'clock', label: 'Clock', group: 'Owner and clock', offset: Y.clock, ...shown((d) => d[Y.clock] * 2 ** 24 + d[Y.clock + 1] * 2 ** 16 + d[Y.clock + 2] * 256 + d[Y.clock + 3], (v) => (v ? `${dateText(Math.floor(v / 2 ** 24), (v >> 16) & 255, (v >> 8) & 255)}, ${v & 255} h` : '--')), help: 'The unit\'s clock when it was read. Every change on this page sets it to this computer\'s time' },
      { key: 'birthMonth', label: 'Birthday, month', group: 'Owner and clock', offset: Y.birth, options: list(MONTHS, 1), control: 'list', help: 'Date of birth: the unit greets its owner that day' },
      { key: 'birthDay', label: 'Birthday, day', group: 'Owner and clock', offset: Y.birth + 1, options: range(1, 31).map((v) => [v, String(v)]), control: 'list', help: 'Date of birth, the day' },
    ],
    nameField: { length: 15, get: (d) => M.nameText(d.subarray(Y.name, Y.name + 15)).trimEnd(), set: (d, t) => { M.setNameText(d.subarray(Y.name, Y.name + 15), t); return d; }, chars: CHARS + M.SIGN, label: 'User\'s name', help: 'The owner\'s name kept in the unit' },
    warning: () => (unit.sysRead ? null : 'These settings have not been read from the unit: changes stay here until Get from device or Send.'),
    note: 'A change is stored on the unit at once and sets its clock to this computer\'s time; bulk dump receive must be on.',
    fetch: async (api) => { const x = await ask(api, request(chOf(api.ctx), 'system'), (y) => y.kind === 'system', 2500); unit.sysRead = true; return follow(x.data); },
    receive: (raw) => { const x = parse(raw); if (x?.kind !== 'system') return null; unit.sysRead = true; return follow(x.data); },
    sendParam: (_p, _v, d, ctx) => { follow(d); return unit.sysRead ? [systemDump(chOf(ctx), withClock(d))] : []; },
    sendAll: {
      label: 'Send', title: 'Send the system settings and set the clock',
      question: () => (unit.sysRead ? `Replace the system settings of the ${LABEL}?` : 'The unit\'s settings have not been read. Replace them by the ones shown here? Cancel and use Get from device to keep them.'),
      build: (d, ctx) => { unit.sysRead = true; return [systemDump(chOf(ctx), withClock(follow(d)))]; },
    },
    toSyx: (d, ctx) => systemDump(chOf(ctx), d),
    fromSyx: (msgs) => { for (const raw of msgs) { const x = parse(raw); if (x?.kind === 'system') return x.data; } return null; },
  };

  // ---------------------------------------------------------------- demo mode: the unit as its OS acts
  function simulate() {
    const st = { records: Array(USERS).fill(null), midi: initMidi(), system: initSystem(), playing: USERS, buffer: preset(0), receive: true };
    u.demo.forEach((n, i) => { st.records[i] = stored(preset(n)); }); // a new unit has no user programs: a few presets, to show something
    const free = (n) => AREA - START - st.records.reduce((p, r, i) => p + (r && i !== n ? r.length : 0), 0);
    return {
      state: st,
      handle(b) {
        if ((b[0] & 0xf0) === 0xc0) {
          if (!st.midi[0] && (b[0] & 15) !== st.midi[1]) return [];
          const n = entry(st.midi, b[1] & 0x7f), d = n < USERS ? st.records[n] && expand(st.records[n]) : n < BYPASS ? preset(n - USERS) : null;
          if (d) { st.playing = n; st.buffer = d; }
          return [];
        }
        const x = parse(b), ch = st.midi[1];
        if (!x || x.ch !== ch) return [];
        if (x.kind === 'request') {
          if (x.what === 'program') return x.n < USERS ? (st.records[x.n] ? [recordDump(ch, x.n, st.records[x.n])] : []) : x.n < BYPASS ? [M.message(MODEL, ch, 0x1e | ((x.n >> 7) & 1), [x.n & 0x7f, ...M.pack(unhex(PRESETS[x.n - USERS]))])] : [];
          const one = { users: () => usersDump(ch, st.records), system: () => systemDump(ch, st.system), midi: () => midiDump(ch, st.midi) };
          return x.what === 'all' ? [one.system(), one.midi(), one.users()] : [one[x.what]()];
        }
        if (!st.receive) return [];
        if (x.kind === 'program') { const r = stored(x.data); if (r.length <= free(x.n)) st.records[x.n] = r; } else if (x.kind === 'users') st.records = x.records; else if (x.kind === 'midi') st.midi = Uint8Array.from(x.data); else if (x.kind === 'system') st.system = Uint8Array.from(x.data);
        return [];
      },
    };
  }

  // ---------------------------------------------------------------- messages by name, files, pacing
  function describe(raw) {
    const x = raw?.length ? parse(raw) : null;
    if (!x) return null;
    if (x.kind === 'request') return `${LABEL} request ${{ program: numberText(x.n), all: 'everything', users: 'all user memories', system: 'system settings', midi: 'MIDI settings' }[x.what]}`;
    if (x.kind === 'empty') return `${LABEL} memory ${numberText(x.n)} is empty`;
    if (x.kind === 'program' || x.kind === 'preset') return `${LABEL} program ${numberText(x.n)}: ${nameOf(x.data)} (${u.kindOf(x.data)})`;
    return `${LABEL} ${{ users: `all user memories (${x.records?.filter(Boolean).length} programs)`, system: 'system settings', midi: 'MIDI settings' }[x.kind]}`;
  }
  function libraryItems(msgs) {
    const items = [], put = (label, name, object, data, raw) => items.push({ key: String(items.length), label, name, object, data, msgs: [Uint8Array.from(raw)] });
    for (const raw of msgs) {
      const x = parse(raw);
      if (!x) continue;
      if (x.kind === 'program') put(`Memory ${numberText(x.n)}`, nameOf(x.data), 'program', x.data, raw);
      else if (x.kind === 'preset') put(`Preset ${numberText(x.n)}`, nameOf(x.data), 'program', x.data, raw);
      else if (x.kind === 'users') x.records.forEach((r, i) => { const d = r && expand(r); if (d) put(`Memory U${i + 1}`, nameOf(d), 'program', d, programDump(x.ch, i, d)); });
      else if (x.kind === 'midi') put('MIDI settings', '', 'midi', x.data, raw);
      else if (x.kind === 'system') put('System', '', 'system', x.data, raw);
    }
    return items;
  }
  /** The pause after a message before the next one (def.gapAfter): its time on the wire and what the OS then needs (measured in
   *  the emulator, twice that is left). */
  function gapAfter(bytes) {
    const wire = bytes.length * 0.32;
    if ((bytes[0] & 0xf0) === 0xc0) return wire + 40;
    const x = parse(bytes);
    return x ? wire + (x.kind === 'request' ? 5 : u.settle ?? 25) : 0;
  }
  const step = (what, label, entryLabel, timeout, seconds) => ({ label, group: label.toLowerCase(), entry: entryLabel, bytes: (ctx) => request(chOf(ctx), what), expect: 1, timeout, seconds, accept: (raw) => parse(raw)?.kind === what });
  const def = {
    deviceId: false, // its messages carry the MIDI channel only
    unitSetup: [
      { name: 'Bulk dump receive', value: 'on', where: 'EDIT, SYS.MIDI, bulk dump receive on/off', need: 'Send, Store and every change on the MIDI and System pages.', required: true, more: 'It is off each time the unit is switched on.' },
      { name: 'MIDI on/off', value: 'on', where: 'EDIT, SYS.MIDI, MIDI on/off', need: 'program changes: hearing what was sent.', required: true, more: 'It is on each time the unit is switched on.' },
      { name: 'MIDI ch', value: 'the channel here', where: 'EDIT, SYS.MIDI, MIDI ch', need: 'everything this editor reads and sends, also with omni on.', required: true },
    ],
    minGap: 20,
    gapAfter,
    // a preset read from the unit has no place in it to go back to
    skipOnSend: (bytes) => (parse(bytes)?.kind === 'preset' ? 'a preset: the unit takes programs for user memories only' : null),
    requests: [
      ...(u.single ? [] : [{ label: 'Program (the memory chosen on the Program page)', bytes: (ctx) => programRequest(chOf(ctx), unit.target - 1), timeout: 1500 }]),
      { label: `All user memories (${Math.round(u.seconds)} seconds)`, bytes: (ctx) => request(chOf(ctx), 'users'), timeout: Math.round(u.seconds * 2700) },
      { label: 'MIDI settings', bytes: (ctx) => request(chOf(ctx), 'midi'), timeout: 2500 },
      { label: 'System settings', bytes: (ctx) => request(chOf(ctx), 'system'), timeout: 2500 },
    ],
    fullDump: [
      step('users', 'The user memories', `User memories U1-U${USERS}`, Math.round(u.seconds * 2700), u.seconds),
      step('midi', 'The MIDI settings', 'MIDI settings', 2500, 0.2),
      step('system', 'The system settings', 'System settings', 2500, 0.1),
    ],
    isOwn: (raw) => !!parse(raw),
    recognise: (raw) => { const x = parse(raw); return !!x && x.kind !== 'request' && x.kind !== 'empty'; },
    describe,
    libraryItems,
    simulate,
  };
  return { model: MODEL, single: u.single, unit, fresh, chOf, ROM, ROMS, BYPASS, PRESET_NAMES, preset, programRequest, programDump, usersDump, parse, levelText, values, initMidi, initSystem, playMessages, storeQuestion, withClock, numberText, programPart, nameLines, midi, system, simulate, describe, libraryItems, gapAfter, def };
}
