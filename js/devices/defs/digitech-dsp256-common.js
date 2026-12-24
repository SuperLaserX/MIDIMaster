// DigiTech DSP-256 family (DSP-256, DSP-256XL: multi-effects with a hand controller, 2 x 16 LCD; HD6303): the editor,
// made for each model from its generated tables (digitech-dsp256-fw.js, digitech-dsp256xl-fw.js; see
// docs/devices/digitech-dsp256.md and digitech-dsp256xl.md).
//
// Every name and value text is what the unit's LCD shows: the edit display and the utility pages were run in an
// emulator for every value (tools/digitech/dsp256_fw.py, which finds every address by code pattern); the bytes and
// messages are those of its receiver (SCI state machine, main-loop parser) and its senders.
//
// A program is 22 bytes: byte 0 the configuration, bytes 1-21 the parameters of that configuration's pages in page
// order; a 16-character title is kept apart. 128 user programs (1-128) and 128 factory presets in ROM (129-256).
// Every configuration also has a memory of 22 bytes: the values a program takes when the panel switches it to that
// configuration (the unit saves the program there on every value change).
//
// SysEx F0 00 00 10 <n> <model> ... F7 (DOD/DigiTech; model 06 DSP-256, 0B DSP-256XL; n = MIDI channel - 1, any n
// when the unit is on OMNI). Data bytes travel as pairs: bit 7, then bits 6-0.
//   00                       request: the unit sends 41h
//   41 <pairs>               all memory: titles, programs, configuration memories, settings (LAYOUT.dumpSize bytes)
//   42 <39 pairs>            one program: number 0-127, 22 program bytes, 16 title characters (stored, not loaded)
//   01 hb lo                 program request: jumps to RAM 0042h (JSR $42): not used
//   40 a b c d               a DSP register write (raw): not used
// Program change: the program map turns MIDI program 1-128 into program 1-256 (1:1 after the first power-up).
// A whole 41h makes the unit restart (about 4.4 s at its 1 MHz E clock; bytes before its serial port is on again, about
// 2.5 s, are lost): def.gapAfter waits for it. On OMNI or NONE the unit answers no request (its sender leaves them out).
//
// The DSP-256 (v1.04 and v1.05, opt.ringBug) queues the bytes it receives in a ring of 101 slots (0725h-0789h: its wrap
// test lets the index reach 100), and slot 100 is 0789h, the first byte of its 42h buffer: the program number. When the
// ring index passes slot 100 while a 42h message comes in (after the number, before the last pair: 76 of every 101
// positions), the number becomes a byte of that message and the program goes into another user program. The editor
// cannot know where the ring index is, so for the DSP-256 it writes programs as a 41h message cut after that program
// (the titles, then programs 1 to n, written as they come in, no restart), built from the memory read last. The
// DSP-256XL's ring has 100 slots and no overlap: it gets 42h messages. Found by running the firmware in an emulator
// (tools/digitech/emu).

import { blockChain } from './fx-blocks.js';
import { fxGenerator } from './fx-generator.js';
import { emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { findRecords, firmwarePresets, unpackDiffs, withFirmware } from './firmware-presets.js';

/** The editor of one model: opt = { id, name } (name as the messages and notes say it). */
export function makeDsp256(FW, opt) {
  const { FIRMWARE, CONFIGS, TABLES, UTILITY, PRESET_TITLES, PRESET_BASE, PRESETS, FIRST_SETTINGS, LAYOUT } = FW;
  const NAME = opt.name;
  const PROG = 22;                 // program bytes
  const TITLE_LEN = 16;
  const SIZE = PROG + TITLE_LEN;   // the editor's program object: 22 bytes, then the title
  const DUMP_SIZE = LAYOUT.dumpSize;
  const AT = LAYOUT;                 // offsets in the 41h dump
  const hex = (s) => Uint8Array.from(s.match(/../g).map((x) => parseInt(x, 16)));
  // The dump holds the user programs only: the 128 presets (titles, then programs, as in the ROM and at the start of the dump) are here for
  // their list and as the start of a configuration, from the user's own firmware when it was opened.
  const COUNT = 128, titleBytes = PRESET_TITLES.map((t) => Uint8Array.from({ length: TITLE_LEN }, (_, k) => (k < t.length ? t.charCodeAt(k) : 0x20)));
  const firmware = firmwarePresets({
    id: opt.id, unit: NAME, what: 'factory presets', file: 'its program EPROM (64 KB)', size: SIZE * COUNT,
    shipped: () => Uint8Array.from([...titleBytes.flatMap((t) => [...t]), ...unpackDiffs(PRESETS, COUNT, hex(PRESET_BASE))]),
    find: (b) => { const at = findRecords(b, titleBytes.slice(0, 8), TITLE_LEN); return at < 0 || at + SIZE * COUNT > b.length ? null : b.slice(at, at + SIZE * COUNT); },
  });
  const presetProgram = (i) => firmware.tables().subarray(TITLE_LEN * COUNT + PROG * i, TITLE_LEN * COUNT + PROG * (i + 1));
  /** The first preset with configuration c, or -1. */
  const presetWith = (c) => PRESET_TITLES.findIndex((_, i) => presetProgram(i)[0] === c);
  /** A whole memory: titles and programs, each configuration's memory, the settings of the first power-up. */
  function memoryWith(programs, memory) {
    const d = new Uint8Array(DUMP_SIZE); d.set(programs);
    for (let c = 0; c * PROG < AT.current - AT.memory; c++) d.set(memory(c), AT.memory + PROG * c);
    d.set(hex(FIRST_SETTINGS), AT.current);
    return d;
  }
  /** The memory after the first power-up: the presets, and the first one with it as each configuration's memory. */
  const firstPowerUp = () => memoryWith(firmware.tables(), (c) => { const n = presetWith(c); return n < 0 ? [c] : presetProgram(n); });
  /** A program of our own for configuration c: levels up, the EQ flat, the rest in the middle. */
  function plain(c) {
    const d = new Uint8Array(PROG); d[0] = c;
    for (const { p, label, max } of CONFIGS[c]?.params ?? []) d[p] = Math.round(max * (/^Mix|Lvl|Levl| In:|Subsequent Level|Dry Level|Accent Level/.test(label) ? 0.8 : /Feedback|Depth/.test(label) ? 0.3 : /Source/.test(label) ? 0 : 0.5));
    return d;
  }
  const own = (c, title) => { const d = new Uint8Array(SIZE).fill(0x20); d.set(plain(c)); for (let k = 0; k < title.length; k++) d[PROG + k] = title.charCodeAt(k); return d; };
  /** A memory of our own: a program of each configuration in turn. */
  function ownMemory() {
    const all = Array.from({ length: COUNT }, (_, i) => own(1 + (i % (CONFIGS.length - 1)), `Program ${i + 1}`));
    return memoryWith([...all.flatMap((d) => [...d.slice(PROG)]), ...all.flatMap((d) => [...d.slice(0, PROG)])], plain);
  }
  const INIT = CONFIGS.findIndex((c) => /Cho.*Hall/.test(c.name));

  // ------------------------------------------------------------------ messages
  const HDR = [0xf0, 0x00, 0x00, 0x10];
  const isDsp256 = (raw) => raw?.[0] === 0xf0 && raw.length > 7 && raw[1] === 0 && raw[2] === 0 && raw[3] === 0x10 && raw[5] === LAYOUT.model;
  const hdr = (ch = 0) => [...HDR, ch & 15, LAYOUT.model];
  const pairs = (d) => Array.from(d).flatMap((v) => [(v >> 7) & 1, v & 0x7f]);
  const unpairs = (a) => Uint8Array.from({ length: a.length >> 1 }, (_, i) => ((a[2 * i] & 1) << 7) | (a[2 * i + 1] & 0x7f));
  const requestAll = (ch = 0) => [...hdr(ch), 0x00, 0xf7];
  const programMessage = (n, d, ch = 0) => [...hdr(ch), 0x42, ...pairs([n & 0x7f, ...Array.from({ length: SIZE }, (_, i) => d[i] ?? 0)]), 0xf7];
  const allMessage = (dump, ch = 0) => [...hdr(ch), 0x41, ...pairs(Array.from({ length: DUMP_SIZE }, (_, i) => dump[i] ?? 0)), 0xf7];
  /** A 41h message cut after the first upTo bytes of the memory: written as it comes in, without the restart. */
  const cutMessage = (dump, upTo, ch = 0) => [...hdr(ch), 0x41, ...pairs(Array.from({ length: upTo }, (_, i) => dump[i] ?? 0)), 0xf7];
  const programChange = (n, ch = 0) => [0xc0 | (ch & 15), n & 0x7f];

  function parse(raw) {
    if (!isDsp256(raw)) return null;
    // the editor's own write: a cut 41h and a program change in one message (so that queued edits replace each other)
    if (raw.at(-1) !== 0xf7) {
      const end = Array.prototype.indexOf.call(raw, 0xf7);
      const tail = end > 0 ? Array.from(raw).slice(end + 1) : [];
      if (tail.length !== 2 || (tail[0] & 0xf0) !== 0xc0) return null;
      const m = parse(raw.slice(0, end + 1));
      return m ? { ...m, load: tail[1] } : null;
    }
    const a = Array.from(raw);
    const ch = a[4] & 15;
    const body = a.slice(7, -1);
    switch (a[6]) {
      case 0x00: return { kind: 'request', ch };
      case 0x01: return { kind: 'programRequest', ch, n: body.length >= 2 ? ((body[0] & 1) << 7) | body[1] : null };
      case 0x40: return { kind: 'dsp', ch, bytes: body };
      case 0x41: return body.length === 2 * DUMP_SIZE ? { kind: 'all', ch, data: unpairs(body) }
        : body.length && body.length < 2 * DUMP_SIZE && !(body.length & 1) ? { kind: 'cut', ch, data: unpairs(body) } : null;
      case 0x42: {
        if (body.length !== 2 * (1 + SIZE)) return null;
        const d = unpairs(body);
        return { kind: 'program', ch, n: d[0], data: d.slice(1) };
      }
      default: return null;
    }
  }
  const isRequest = (raw) => { const k = parse(raw)?.kind; return k === 'request' || k === 'programRequest'; };

  // ------------------------------------------------------------------ programs
  const configOf = (d) => d[0];
  const configInfo = (d) => CONFIGS[d[0]] || null;
  // The title editor steps through space, A-Z, LCD character 1, a-z, character 2, 0-9, character 3, ! to /, : to @, [,
  // ] to `, { to 7Fh (table 4D76h): the HD44780 shows 7Eh / 7Fh as arrows; 1-3 are its user-defined characters.
  const SHOW = { 0x01: '①', 0x02: '②', 0x03: '③', 0x7e: '→', 0x7f: '←' };
  const TAKE = Object.fromEntries(Object.entries(SHOW).map(([k, v]) => [v, Number(k)]));
  const isTitleChar = (c) => c === 0x20 || (c >= 1 && c <= 3) || (c >= 0x21 && c <= 0x7f && c !== 0x5c);
  const titleOf = (d) => Array.from(d.slice(PROG, SIZE)).map((c) => SHOW[c] ?? (isTitleChar(c) ? String.fromCharCode(c) : ' ')).join('').trimEnd();
  function setTitle(d, s) {
    const chars = Array.from(String(s)).map((ch) => TAKE[ch] ?? ch.charCodeAt(0)).map((c) => (isTitleChar(c) ? c : 0x20)).slice(0, TITLE_LEN);
    for (let i = 0; i < TITLE_LEN; i++) d[PROG + i] = chars[i] ?? 0x20;
  }
  const PRESET_NAMES = PRESET_TITLES.map((t) => Array.from(t).map((ch) => SHOW[ch.charCodeAt(0)] ?? ch).join(''));
  function factory(i) {
    const d = new Uint8Array(SIZE);
    d.set(presetProgram(i), 0);
    d.set(firmware.tables().subarray(TITLE_LEN * i, TITLE_LEN * (i + 1)), PROG);
    return d;
  }
  /** User program i (0-127) from a 41h dump. */
  function programFromDump(dump, i) {
    const d = new Uint8Array(SIZE);
    d.set(dump.slice(AT.programs + PROG * i, AT.programs + PROG * (i + 1)), 0);
    d.set(dump.slice(AT.titles + TITLE_LEN * i, AT.titles + TITLE_LEN * (i + 1)), PROG);
    return d;
  }
  function programIntoDump(dump, i, d) {
    dump.set(d.slice(0, PROG), AT.programs + PROG * i);
    dump.set(d.slice(PROG, SIZE), AT.titles + TITLE_LEN * i);
  }
  /** The configuration memory c (22 bytes) of a dump. */
  const memoryOf = (dump, c) => dump.slice(AT.memory + PROG * c, AT.memory + PROG * (c + 1));
  /** The parameter page of program byte p in configuration c. */
  const pageOf = (c, p) => CONFIGS[c]?.params.find((x) => x.p === p) || null;
  /** The table of a page for program bytes d (some pages' texts follow another byte: pg.by, one table per value). */
  const tableOf = (pg, d) => (pg.by != null && d ? pg.ts[d[pg.by]] ?? pg.t : pg.t);
  const textOf = (c, p, v, d = null) => { const pg = pageOf(c, p); return pg && v <= pg.max ? TABLES[tableOf(pg, d)][v] : null; };

  // what the editor knows of the unit: the user program edits go to, the last memory read (kept up to date with the
  // editor's own writes)
  const unit = { target: 0, dump: null, version: opt.versions?.[0]?.[0] ?? null };
  const memorySource = () => unit.dump || firstPowerUp();
  const RING_BUG = !!opt.ringBug;
  const NEED_READ = `Read the ${NAME}'s memory first (Get, or Read names): the ${NAME} stores a single program message into the wrong program most of the time, so the editor writes programs with the memory before them, as read.`;

  // ------------------------------------------------------------------ program parameters
  const GROUP_WORDS = { Band: 'EQ', Graphic: 'EQ', LPF: 'EQ', Early: 'Reverb', Subsequent: 'Reverb', Subsqnt: 'Reverb', Norm: 'Reverb', Damping: 'Reverb', Envelopment: 'Reverb', 'Pre-Delay': 'Reverb', Accent: 'Gate', Dry: 'Mix' };
  function groupOf(label) {
    if (label.startsWith('Mix:')) return 'Mix';
    const w = label.split(/[ :]/)[0];
    return GROUP_WORDS[w] || w;
  }
  const opts = (t, max) => TABLES[t].slice(0, max + 1).map((s, v) => [v, s]);
  const withValue = (o, v) => (o.some(([x]) => x === v) ? o : [...o, [v, `${v} (outside the page's range: the unit shows it as 0)`]].sort((x, y) => x[0] - y[0]));
  const CONFIG_OPTIONS = CONFIGS.map((c) => [c.v, c.name]);
  function setConfig(d, v) {
    d[0] = v;
    const m = memoryOf(memorySource(), v);
    for (let i = 1; i < PROG; i++) d[i] = m[i];
  }
  const pageParams = CONFIGS.flatMap((c) => c.params.map((pg) => ({
    key: `c${c.v}p${pg.p}`, group: groupOf(pg.label), label: pg.label, offset: pg.p, min: 0, max: 255, options: opts(pg.t, pg.max),
    help: `${pg.label} (${c.name}, page ${pg.p}): 0-${pg.max}${pg.by != null ? `; its texts follow ${pageOf(c.v, pg.by)?.label}` : ''}`,
    dynamic: (d) => ({ hidden: d[0] !== c.v, options: withValue(opts(tableOf(pg, d), pg.max), d[pg.p]) }),
  })));
  const programParams = [
    { key: 'config', group: 'Configuration', label: 'Configuration', offset: 0, options: CONFIG_OPTIONS, relayout: true,
      get: (d) => d[0], set: setConfig,
      help: 'The Configuration: page. As on the panel, switching loads the configuration\'s memory (the values its last program had; from the memory read with Settings, else as after the first power-up).' },
    ...pageParams,
    ...Array.from({ length: PROG - 1 }, (_, i) => ({
      key: `b${i + 1}`, group: 'Bytes (exact)', label: `Byte ${i + 1}`, offset: i + 1, min: 0, max: 255, input: 'number',
      help: `Program byte ${i + 1} as a typed number`,
      dynamic: (d) => { const pg = pageOf(d[0], i + 1); return { label: `Byte ${i + 1} (${pg ? pg.label : 'no page in this configuration'})` }; },
    })),
    ...Array.from({ length: TITLE_LEN }, (_, i) => ({ key: `t${i}`, group: 'Title', label: `Title ${i + 1}`, offset: PROG + i, min: 0x01, max: 0x7f, kind: 'char', hidden: true })),
  ];
  for (const p of programParams) p.sendKey = 'program'; // every change sends the whole program: the last one wins
  const PARAM_BY_KEY = new Map(programParams.map((p) => [p.key, p]));
  const paramOf = (key) => PARAM_BY_KEY.get(key);
  /** The parameter of configuration c whose page label is `label`. */
  const findPage = (c, label) => CONFIGS[c]?.params.find((x) => x.label === label) || null;

  /**
   * The message that stores program d into user program n (0-127): a 42h message; on the DSP-256 (ring bug) a 41h message
   * cut after that program, from the memory read last (null when none was read). The editor's copy of the memory
   * follows.
   */
  function storeMessage(n, d, ch = 0) {
    if (RING_BUG && !unit.dump) return null;
    if (unit.dump) { const m = Uint8Array.from(unit.dump); programIntoDump(m, n, d); unit.dump = m; }
    return RING_BUG ? cutMessage(unit.dump, AT.programs + PROG * (n + 1), ch) : programMessage(n, d, ch);
  }
  /** What each edit sends: the program into the user program edited, then a program change that loads it (on the
   *  DSP-256 one message, the cut 41h and the program change, so that a queued edit is replaced by the next one). */
  const writeAndLoad = (d, n, ch = 0) => {
    const s = storeMessage(n, d, ch);
    if (!s) return null;
    return RING_BUG ? [Uint8Array.from([...s, ...programChange(n, ch)])] : [s, programChange(n, ch)];
  };
  /**
   * The pause the unit needs after a message (def.gapAfter): the time a long message takes at MIDI speed; after a program
   * change the program load (up to 236 ms, measured for every factory program in the emulator; the main loop takes
   * nothing from its 100-byte queue meanwhile, which fills in 32 ms, and a full queue stops the unit with "Midi Data
   * Buffer Overflow" until a key is pressed); after a whole 41h the restart (about 4.4 s, nothing taken for 2.5 s).
   */
  const LOAD_MS = 300;
  const wire = (bytes) => (bytes.length * 10000) / 31250;
  function gapAfter(bytes) {
    if ((bytes[0] & 0xf0) === 0xc0) return LOAD_MS;
    const m = parse(bytes);
    if (m?.kind === 'all') return wire(bytes) + 5000;
    if (m?.kind === 'cut') return wire(bytes) + (m.load !== undefined ? LOAD_MS : 0);
    if (m?.load !== undefined) return wire(bytes) + LOAD_MS;
    return 0;
  }

  // ------------------------------------------------------------------ settings (the 41h dump)
  const U = UTILITY;
  const tx = (m) => Object.entries(m).map(([v, t]) => [Number(v), t]);
  const PROGRAM_OPTIONS = tx(U.map.texts).map(([v, t]) => [v, `${t}${v >= 128 ? ` (factory ${PRESET_NAMES[v - 128]})` : ''}`]);
  const linkByte = new Map(U.links.map(([off, name]) => [off, name]));
  const LINK_OPTIONS = tx(U.linkTexts).map(([v, t]) => [v, `CC ${t}`.replace('CC ChP', 'ChP (channel pressure)')]);
  const FUNCTION_OPTIONS = U.functions.map((t, v) => [v, t]);
  // opt.versions: [[version, function names or null for the tables' own], ...] when a firmware version has another foot
  // switch function list (the DSP-256 v1.04 has no Repeat Hold); the Settings page's Firmware choice picks it
  const VERSIONS = opt.versions || null;
  const functionOptions = () => { const v = VERSIONS?.find(([x]) => x === unit.version)?.[1]; return v ? v.map((t, i) => [i, t]) : FUNCTION_OPTIONS; };
  const settingsParams = [
    { key: 'channel', section: 'midi', group: 'MIDI', label: U.channel.label, offset: AT.channel, options: tx(U.channel.texts), help: 'Utility page MIDI Channel: NONE takes no channel message or SysEx, OMNI takes every channel; on NONE and OMNI the unit answers no request (Get needs a channel)' },
    { key: 'transmit', section: 'midi', group: 'MIDI', label: 'Transmit Program Change', offset: AT.transmit, options: tx(U.transmit.texts), help: 'Utility page Transmit ProgramChange?' },
    { key: 'contrast', section: 'midi', group: 'Unit', label: U.contrast.label, offset: AT.contrast, options: tx(U.contrast.texts), help: 'Utility page LCD Contrast' },
    { key: 'current', section: 'midi', group: 'Unit', label: 'Program loaded', offset: AT.current, options: PROGRAM_OPTIONS, readOnly: true, help: 'The program the unit had loaded when it sent its memory' },
    ...Array.from({ length: 128 }, (_, i) => ({
      key: `map${i}`, section: 'map', group: 'Program map', label: `Midi Program ${i + 1}`, offset: AT.map + i, options: PROGRAM_OPTIONS,
      help: `Utility page "Midi Program ${i + 1} is ... on DSP256": the program a MIDI program change ${i + 1} loads`,
    })),
    ...Array.from({ length: LAYOUT.linkCount }, (_, id) => {
      const off = AT.links + id;
      const name = linkByte.get(off);
      return {
        key: `link${id}`, section: 'links', group: 'Linked to CC', label: name || `Link ${id} (no name on the page)`, offset: off,
        ...(name ? { options: LINK_OPTIONS } : { input: 'number', min: 0, max: 255 }),
        help: name ? `Utility page "${name} Linked to CC": the controller that moves this parameter in every configuration that has it`
          : 'No parameter uses this link, so the utility page never shows it; shown as stored',
      };
    }),
    { key: 'mode', section: 'foot', group: 'Controller', label: 'Controller', offset: AT.mode, options: [[0xff, U.modes['255']], [0x00, U.modes['0']]],
      help: 'Hand Controller (the keys do what their legends say) or Foot Controller (each switch does the function below)' },
    ...Array.from({ length: 15 }, (_, k) => ({
      key: `fn${k + 1}`, section: 'foot', group: 'Foot switch functions', label: `Switch ${k + 1}`, offset: AT.functions + k + 1, options: FUNCTION_OPTIONS,
      ...(VERSIONS ? { dynamic: (d) => ({ options: withValue(functionOptions(), d[AT.functions + k + 1]) }) } : {}),
      help: `The function of foot controller switch code ${k + 1} (the switch you press on the controller page; its number is not shown)`,
    })),
    ...Array.from({ length: 15 }, (_, k) => ({
      key: `pa${k + 1}`, section: 'foot', group: 'Foot switch patches', label: `Switch ${k + 1}`, offset: AT.patches + k + 1, options: PROGRAM_OPTIONS,
      help: `The program Patch Select loads for switch code ${k + 1}`,
    })),
    ...[['fn0', AT.functions, 'Switch 0 function', 'The function entry for switch code 0, which no switch has'], ['pa0', AT.patches, 'Switch 0 patch', 'The patch entry for switch code 0, which no switch has'], ...AT.spare.map((o, n) => [`x${o}`, o, `Spare byte ${n + 1}`, 'A spare value between the tables'])].map(([key, off, label, what]) => ({
      key, section: 'foot', group: 'Bytes (exact)', label, offset: off, ...(key === 'pa0' ? { options: PROGRAM_OPTIONS } : { min: 0, max: 255, input: 'number' }),
      help: `${what}: kept in the unit's memory, but no page shows it`,
    })),
    ...CONFIGS.flatMap((c) => Array.from({ length: PROG }, (_, i) => {
      const pg = i === 0 ? null : pageOf(c.v, i);
      return {
        key: `m${c.v}b${i}`, section: 'memory', group: c.name, label: i === 0 ? 'Configuration' : pg ? pg.label : `Byte ${i}`, offset: AT.memory + PROG * c.v + i,
        ...(pg ? { options: opts(pg.t, pg.max), dynamic: (d) => ({ options: withValue(opts(tableOf(pg, memoryOf(d, c.v)), pg.max), d[AT.memory + PROG * c.v + i]) }) } : { min: 0, max: 255, input: 'number' }),
        hidden: i === 0, help: `${c.name}'s memory: what a program switched to ${c.name} starts from`,
      };
    })),
  ];

  // ------------------------------------------------------------------ simulator
  function simulate() {
    const st = { dump: ownMemory(), stored: 0 };
    const loaded = () => st.dump[AT.current];
    return {
      state: st,
      get current() { return loaded(); },
      handle(d) {
        const ch = st.dump[AT.channel];
        const m0 = d[0] === 0xf0 ? parse(d) : null;
        if (m0?.load !== undefined) { const end = Array.prototype.indexOf.call(d, 0xf7) + 1; this.handle(d.slice(0, end)); return this.handle(d.slice(end)); }
        if ((d[0] & 0xf0) === 0xc0) {
          if (ch === 17 || (d[0] & 15) === ch - 1) st.dump[AT.current] = st.dump[AT.map + (d[1] & 0x7f)];
          return [];
        }
        if (d[0] !== 0xf0) return null;
        const m = parse(d);
        if (!m || !(ch === 17 || m.ch === ch - 1)) return [];
        switch (m.kind) {
          case 'request': return [Uint8Array.from(allMessage(st.dump, m.ch))];
          case 'all': st.dump.set(m.data); return [];
          case 'cut': st.dump.set(m.data); return [];
          case 'program': if (m.n < 128) { programIntoDump(st.dump, m.n, m.data); st.stored++; } return [];
          default: return [];
        }
      },
    };
  }

  // ------------------------------------------------------------------ monitor, library
  const cfgName = (d) => configInfo(d)?.name ?? `configuration ${d[0]}`;
  function describe(raw) {
    const m = parse(raw);
    if (!m) return isDsp256(raw) ? NAME + ' message' : null;
    if (m.load !== undefined) return `${NAME} memory write up to program ${(m.data.length - AT.programs) / PROG}, then program change ${m.load + 1}`;
    switch (m.kind) {
      case 'request': return NAME + ' request: all memory';
      case 'cut': return m.data.length > AT.programs ? `${NAME} memory write: titles and programs 1-${Math.floor((m.data.length - AT.programs) / PROG)} (a 41h message cut short)` : `${NAME} memory write: ${m.data.length} bytes (a 41h message cut short)`;
      case 'programRequest': return `${NAME} program request ${m.n == null ? '' : m.n + 1} (jumps to RAM in v1.05: not used)`;
      case 'dsp': return NAME + ' DSP register write';
      case 'all': return NAME + ' all memory (128 programs, configuration memories, settings)';
      case 'program': return `${NAME} program ${m.n + 1} "${titleOf(m.data)}" (${cfgName(m.data)})`;
      default: return NAME + ' message';
    }
  }
  function libraryItems(msgs) {
    const items = [];
    for (const raw of msgs) {
      const m = parse(raw);
      if (m?.kind === 'program') items.push({ key: `p${m.n}`, label: `Program ${m.n + 1}`, name: titleOf(m.data), object: 'effect', data: m.data, msgs: [Uint8Array.from(raw)] });
      else if (m?.kind === 'all') {
        for (let i = 0; i < 128; i++) {
          const d = programFromDump(m.data, i);
          items.push({ key: `p${i}`, label: `Program ${i + 1}`, name: titleOf(d), object: 'effect', data: d, msgs: [Uint8Array.from(programMessage(i, d, m.ch))] });
        }
        items.push({ key: 'all', label: 'All memory (settings)', name: '', object: 'system', data: m.data, msgs: [Uint8Array.from(raw)] });
      } else if (m?.kind !== 'request') items.push({ key: `x${items.length}`, label: describe(raw) || 'Other message', name: '', object: null, msgs: [raw] });
    }
    return items;
  }

  // ------------------------------------------------------------------ Head Library translator
  // toCommon: the configuration's blocks become effects.reverb (Reverb Decay / Reverse Time / Gate Decay Time,
  // Pre-Delay), effects.delay (Delay Time or Tap1, Delay Feedback), effects.modulation and effects.chorus (Chorus /
  // Flange LFO Speed and Depth), effects.eq (a flag), each value as a fraction of its page's range; the exact bytes
  // and title in extra (family 'digitech-dsp256'). fromCommon: the same family loads the bytes; anything else picks a
  // configuration with the blocks the source uses, starts from the first factory preset with it, sets what maps and
  // keeps the title of the program it replaces.
  const FAMILY = opt.id;
  function frac(d, label) {
    const pg = findPage(d[0], label);
    return pg ? Math.max(0, Math.min(1, d[pg.p] / Math.max(1, pg.max))) : undefined;
  }
  function setFrac(d, label, f, r, what) {
    const pg = findPage(d[0], label);
    if (!pg || f === undefined || f === null || Number.isNaN(f)) return;
    d[pg.p] = Math.round(Math.max(0, Math.min(1, f)) * pg.max);
    r.approximated.push(what || label);
  }
  const blocks = (c) => {
    const n = CONFIGS[c]?.name || '';
    return {
      reverb: /Reverb|Room|Hall|Gated|Reverse/.test(n), delay: /Delay|Dly|Tap/.test(n), chorus: /Chorus|Cho/.test(n),
      flange: /Flange|Fla/.test(n), eq: /EQ|Para/.test(n),
    };
  };
  function toCommon(d) {
    const b = blocks(d[0]);
    const effects = {};
    const first = (...labels) => labels.map((l) => frac(d, l)).find((x) => x !== undefined);
    if (b.reverb) {
      effects.reverb = { type: cfgName(d), time: first('Reverb Decay', 'Reverse Time', 'Gate Decay Time', 'Norm Room Volume') ?? 0.5, level: 1 };
      const pre = first('Reverb Predelay', 'Pre-Delay Time');
      if (pre !== undefined) effects.reverb.preDelay = pre;
    }
    if (b.delay) effects.delay = { type: cfgName(d), time: first('Delay Time', 'Delay Time Tap1', 'Chorus Dly Time', 'Flange Dly Time') ?? 0.5, feedback: first('Delay Feedback', 'Delay Time Feed') ?? 0, level: 1 };
    if (b.chorus || b.flange) {
      const k = b.chorus ? 'Chorus' : 'Flange';
      effects.modulation = { type: b.chorus ? 'CHORUS' : 'FLANGER', rate: frac(d, `${k} LFO Speed`) ?? 0.5, depth: frac(d, `${k} LFO Depth`) ?? 0.5, level: 1 };
      if (b.chorus) effects.chorus = { ...effects.modulation };
    }
    if (b.eq) effects.eq = { type: cfgName(d), level: 1 };
    return { model: 1, kind: 'effect', name: titleOf(d), effects, extra: { family: FAMILY, model: opt.id, configuration: cfgName(d), labels: (configInfo(d)?.params || []).map((x) => x.label), data: Array.from(d.slice(0, SIZE)), match: hashBytes(d.slice(0, SIZE)) } };
  }
  function fromCommon(c, base) {
    const r = emptyReport();
    const x = c?.extra;
    if (x?.family === FAMILY && Array.isArray(x.data) && x.data.length === SIZE) {
      const d = Uint8Array.from(x.data, (v) => v & 0xff);
      r.mapped.push(`Program (exact, ${cfgName(d)})`);
      return { data: d, report: tidy(r) };
    }
    // the other DSP-256 model: the same configuration (by name, with the same pages) keeps every byte
    const same = x && /^digitech-dsp256/.test(String(x.family)) && Array.isArray(x.data) && x.data.length === SIZE
      ? CONFIGS.find((cf) => cf.name === x.configuration && JSON.stringify(cf.params.map((q) => q.label)) === JSON.stringify(x.labels || [])) : null;
    if (same) {
      const d = Uint8Array.from(x.data, (v) => v & 0xff);
      d[0] = same.v;
      r.mapped.push(`Program (exact, ${same.name} from the other model)`);
      return { data: d, report: tidy(r) };
    }
    const fx = c?.effects || {};
    const on = (e) => e && (e.level ?? 1) > 0;
    const want = {
      reverb: on(fx.reverb), delay: on(fx.delay), chorus: on(fx.chorus) || /CHORUS/i.test(String(fx.modulation?.type || '')),
      flange: /FLANG/i.test(String(fx.modulation?.type || '')),
    };
    if (!want.reverb && !want.delay && !want.chorus && !want.flange) {
      r.dropped.push('No effect in the source sound: the program keeps its configuration and values');
      return { data: Uint8Array.from(base || own(INIT, 'Init')), report: tidy(r) };
    }
    // the configuration with every wanted block and the fewest others
    let best = -1;
    let bestScore = -1e9;
    for (const cf of CONFIGS) {
      const b = blocks(cf.v);
      if (presetWith(cf.v) < 0) continue;
      let s = 0;
      for (const k of Object.keys(want)) s += want[k] ? (b[k] ? 10 : -20) : (b[k] ? -1 : 0);
      if (b.eq) s -= 1;
      if (s > bestScore) { bestScore = s; best = cf.v; }
    }
    const n = presetWith(best);
    const d = factory(n);
    r.approximated.push(`Configuration ${CONFIGS[best].name}, starting from factory preset ${129 + n} (${PRESET_NAMES[n]})`);
    if (fx.reverb) { for (const l of ['Reverb Decay', 'Reverse Time', 'Gate Decay Time']) setFrac(d, l, fx.reverb.time, r, 'Reverb time'); setFrac(d, 'Reverb Predelay', fx.reverb.preDelay, r, 'Pre-delay'); setFrac(d, 'Pre-Delay Time', fx.reverb.preDelay, r, 'Pre-delay'); }
    if (fx.delay) { setFrac(d, 'Delay Time', fx.delay.time, r, 'Delay time'); setFrac(d, 'Delay Feedback', fx.delay.feedback, r, 'Delay feedback'); }
    const mod = fx.chorus || fx.modulation;
    if (mod) for (const k of ['Chorus', 'Flange']) { setFrac(d, `${k} LFO Speed`, mod.rate, r, 'Modulation rate'); setFrac(d, `${k} LFO Depth`, mod.depth, r, 'Modulation depth'); }
    for (const k of Object.keys(fx)) if (!['reverb', 'delay', 'chorus', 'modulation', 'eq'].includes(k)) r.dropped.push(`Effect ${k}`);
    if (base) d.set(base.slice(PROG, SIZE), PROG);
    else if (c?.name) setTitle(d, c.name);
    return { data: d, report: tidy(r) };
  }

  // ------------------------------------------------------------------ gallery
  const blocksOf = (v) => { const n = CONFIGS[v]?.name || ''; return n.includes('+') ? n.split('+') : [n]; };
  // the chain of blocks wrapped two to a row (fx-blocks.js blockChain: the text keeps one size in every tile)
  const drawBlocks = ({ value }) => blockChain(blocksOf(value));

  // ------------------------------------------------------------------ definition
  const chOf = (ctx) => (ctx?.channel ?? 0) & 15;
  const isAll = (r) => parse(r)?.kind === 'all';
  /** Read the whole memory (00 request, 41h answer: about 11 KB, almost 4 s at MIDI speed). */
  async function fetchAll(api) {
    const reply = await api.g.client.request(Uint8Array.from(requestAll(chOf(api.ctx))), { match: (_m, r) => isAll(r), timeout: 15000 });
    const d = parse(reply.raw ?? reply).data;
    unit.dump = Uint8Array.from(d);
    return d;
  }
  const sendParam = (_p, _v, d, ctx) => writeAndLoad(d, unit.target, chOf(ctx));
  /** The name of user program n as the editor knows it (the memory read, else the names read), or null. */
  const heldTitle = (n, ctx) => (unit.dump ? titleOf(programFromDump(unit.dump, n)) : ctx?.names?.effect?.get(`0:${n}`)) || null;
  /** The question before a write into user program n (Store, Write and load): the program and what it replaces. */
  const replaceQuestion = (verb, n, d, ctx, more = '') => {
    const now = heldTitle(n, ctx);
    return `${verb} "${titleOf(d)}" into user program ${n + 1}${more}? It replaces ${now ? `"${now}", which it holds now` : 'the program it holds'}.`;
  };
  const ALL_LABEL = 'All memory (programs, configuration memories, settings)';
  const def = {
    unitSetup: [
      { name: 'MIDI Channel', value: '1-16, the editor\'s channel', where: 'Utility page', need: 'Get: on NONE or OMNI the unit does not answer.', required: true },
    ],
    coverage: `Edits the ${NAME}'s programs (all ${CONFIGS.length} configurations with every edit page and the value texts its display shows; the title), its 128 user programs, its configuration memories and its utility settings (MIDI channel, program map, the Linked to CC controller of each named parameter, transmit program change, LCD contrast, the foot controller switch functions and patches), and shows the 128 factory presets. Reads and writes the unit\'s whole memory, writes single programs ${RING_BUG ? '(as the memory up to that program: its single-program message is unsafe) ' : ''}and loads them with a program change. Validated in an emulator of its OS, not on hardware.`,
    sysex: { manufacturer: [0x00, 0x00, 0x10], model: LAYOUT.model },
    minGap: 20,
    gapAfter,
    describe,
    requests: [{ label: ALL_LABEL, bytes: (ctx) => requestAll(chOf(ctx)), timeout: 8000 }],
    fullDump: [{ request: ALL_LABEL, timeout: 8000, quiet: 3000, expect: 1 }],
    // a program message from a file or the library: on the DSP-256 written as the memory up to it (the read copy)
    rewriteOnSend: (bytes, ctx) => {
      const m = parse(bytes);
      if (m?.kind === 'all') { unit.dump = Uint8Array.from(m.data); return null; }
      if (!RING_BUG || m?.kind !== 'program' || m.n > 127 || !unit.dump) return null;
      return [storeMessage(m.n, m.data, chOf(ctx))];
    },
    skipOnSend: (bytes) => (RING_BUG && parse(bytes)?.kind === 'program' && !unit.dump ? `program message(s): read the ${NAME}'s memory first (it stores single program messages into the wrong program most of the time)` : null),
    recognise: (raw) => isDsp256(raw),
    isOwn: isDsp256,
    isRequest,
    simulate,
    libraryItems,
    objects: [
      {
        key: 'effect', page: 'Program', icon: '◆', label: 'Program', size: SIZE,
        init: () => own(INIT, 'Init'),
        fetch: async (api) => (unit.target < 128 ? programFromDump(await fetchAll(api), unit.target) : factory(unit.target - 128)),
        receive: (raw) => {
          const m = parse(raw);
          if (m?.kind !== 'program') return null;
          if (unit.dump && m.n < 128) programIntoDump(unit.dump, m.n, m.data);
          return m.data;
        },
        warning: () => (RING_BUG && !unit.dump ? NEED_READ : ''),
        params: programParams,
        groupInfo: { 'Bytes (exact)': { table: true, note: 'The 21 parameter bytes as typed numbers (the pages above show the same bytes with the unit\'s texts).' } },
        sendParam,
        name: titleOf,
        setName: setTitle,
        // the title as one text box (generic/namefield.js): 16 characters of the title editor's list (table 4D76h: space,
        // A-Z, LCD characters 1-3, a-z, 0-9, ! to @, [, ] to ` and { to 7Fh; no 5Ch), 7Eh / 7Fh shown as the HD44780's
        // arrows; written with the program into the user program, as every change is
        nameField: {
          length: TITLE_LEN, get: titleOf, set: (d, t) => { setTitle(d, t); return d; },
          chars: ' ' + [...Array(0x80 - 0x21).keys()].map((i) => i + 0x21).filter((c) => isTitleChar(c)).map((c) => SHOW[c] ?? String.fromCharCode(c)).join('') + SHOW[1] + SHOW[2] + SHOW[3],
          help: 'Letters, digits, ASCII symbols except \\, the arrows → ← and the LCD symbols ① ② ③; written into the user program',
          send: (d, ctx) => writeAndLoad(d, unit.target, chOf(ctx)),
        },
        category: () => 'none',
        patchKinds: ['effect'],
        toCommon,
        fromCommon,
        cols: 4,
        target: {
          label: 'User program', title: 'The user program edits are written into and then loaded with a program change (program map 1:1, as after the first power-up)',
          options: () => Array.from({ length: 128 }, (_, i) => [i, `${i + 1} ${unit.dump ? titleOf(programFromDump(unit.dump, i)) : ''}`.trim()]),
          value: () => unit.target, set: (v) => { unit.target = Number(v); },
        },
        note: RING_BUG
          ? 'The unit cannot take edits to the program it is playing: each change writes the memory up to the user program chosen above (titles and programs, from the copy read with Get) and loads it with a program change, so it is heard: about 1.3 s for user program 1, up to 3 s for 128. Get reads the whole memory (about 4 s) and takes that program from it.'
          : 'The unit cannot take edits to the program it is playing: each change writes the whole program into the user program chosen above and loads it with a program change, so it is heard. Get reads the whole memory (about 4 s) and takes that program from it.',
        toSyx: (data, ctx) => programMessage(unit.target, data, chOf(ctx)),
        fromSyx: (msgs) => { for (const r of msgs) { const m = parse(r); if (m?.kind === 'program') return m.data; if (m?.kind === 'all') return programFromDump(m.data, unit.target); } return null; },
        sendAll: {
          label: 'Write and load', build: (data, ctx) => writeAndLoad(data, unit.target, chOf(ctx)),
          question: (data, ctx) => replaceQuestion('Write', unit.target, data, ctx, ' and load it'),
        },
        // the Generator page (queue rows 62, 62a): the configuration first and its own part, then the cards (the bytes
        // as typed numbers left alone). The unit has no edit buffer: Play writes the result into the user program
        // chosen on the Program page and loads it (generator.playInto: that program is read first and kept, in the
        // editor and as a Branch Library entry; leaving asks whether to keep the result or put the program back)
        generator: fxGenerator({
          params: programParams, alg: 'config',
          note: `The ${NAME} plays a program only from its memory: Play writes the result into the user program chosen on the Program page. That program is read and kept first (also in the Branch Library); leaving the page asks whether to keep the result or put it back.`,
          playInto: {
            slot: () => (unit.target < 128 ? unit.target : null),
            bank: 0,
            label: (n) => `user program ${n + 1}`,
            held: heldTitle,
            read: async (api, n) => programFromDump(await fetchAll(api), n),
            write: (d, n, ctx) => writeAndLoad(d, n, chOf(ctx)),
            syx: (d, n, ctx) => [programMessage(n, d, chOf(ctx))],
          },
        }),
        galleries: [{
          key: 'configurations', page: 'Configurations', icon: '▦', param: 'config',
          note: 'The blocks of each configuration, in the order of its name. Choosing one switches the program to it as the panel does: the configuration\'s memory gives the other values.',
          label: (v) => `${v} ${CONFIGS[v].name}`,
          draw: drawBlocks,
        }],
        slots: {
          label: 'Programs', banks: [[0, 'User 1-128'], [1, 'Factory 129-256']],
          count: () => 128,
          slotLabel: (bank, i) => String(bank ? 129 + i : 1 + i),
          note: (bank) => (bank ? 'Factory presets, built into the unit: Edit loads one from the editor\'s own copy; Play loads it with a program change when the program map points there.'
            : `Edit and Read names read the whole memory; Store writes the program (without loading it${RING_BUG ? '; as the memory up to it' : ''}); Play sends a program change (program map 1:1).`),
          names: (bank) => (bank === 1 ? PRESET_NAMES : null),
          // the DSP-256 stores with the memory before the program: only once the memory has been read
          writable: (bank) => bank === 0 && (!RING_BUG || !!unit.dump),
          name: titleOf,
          recall: (bank, i, ctx) => { if (!bank) unit.target = i; return bank ? [] : [programChange(i, chOf(ctx))]; },
          fetch: async (api, bank, i) => { if (bank === 1) return factory(i); unit.target = i; return programFromDump(unit.dump || await fetchAll(api), i); },
          scanBank: async (api, bank, onName) => {
            if (bank === 1) { PRESET_NAMES.forEach((s, i) => onName(i, s)); return; }
            const d = await fetchAll(api);
            for (let i = 0; i < 128; i++) onName(i, titleOf(programFromDump(d, i)));
          },
          store: (_bank, i, ctx, data) => {
            const s = storeMessage(i, data, chOf(ctx));
            if (!s) throw new Error(NEED_READ);
            return [s];
          },
          storeQuestion: (_bank, i, ctx, data) => replaceQuestion('Store', i, data, ctx),
        },
      },
      {
        key: 'system', page: 'Settings', icon: '⚙', label: 'Settings', size: DUMP_SIZE, notLive: true,
        ...(VERSIONS ? {
          target: {
            label: 'Firmware', title: `The ${NAME}'s version (its last utility page shows it): the foot switch function lists differ`,
            options: () => VERSIONS.map(([v]) => [v, `v${v}`]), value: () => unit.version, set: (v) => { unit.version = v; },
          },
        } : {}),
        init: ownMemory,
        fetch: async (api) => fetchAll(api),
        receive: (raw) => { const m = parse(raw); if (m?.kind !== 'all') return null; unit.dump = Uint8Array.from(m.data); return m.data; },
        params: settingsParams,
        sections: [{ key: 'midi', label: 'MIDI and unit' }, { key: 'map', label: 'Program map' }, { key: 'links', label: 'Linked to CC' }, { key: 'foot', label: 'Foot controller' }, { key: 'memory', label: 'Configuration memory' }],
        cols: 3,
        note: 'The unit\'s whole memory: the utility settings, the configuration memories and, not shown here, the 128 user programs. The unit has no message for the settings alone: Send writes the whole memory back, programs included, as they were read.',
        actions: [
          { label: `Send to the ${NAME}`, title: 'Send the whole memory: settings, configuration memories and the 128 user programs as read', run: async (api) => {
            const ok = await api.confirm('Send all memory', 'This replaces every user program, the configuration memories and the settings with the copy read last (Get first). The unit restarts (about 5 s).', 'Send');
            if (ok) { api.send([allMessage(api.data, chOf(api.ctx))]); unit.dump = Uint8Array.from(api.data); }
          } },
          { label: 'First power-up contents', title: 'The memory as the unit sets it after a battery failure (factory presets in the user programs, channel 1, map 1:1)', run: (api) => api.setData(firstPowerUp()) },
        ],
        toSyx: (data, ctx) => allMessage(data, chOf(ctx)),
        fromSyx: (msgs) => { for (const r of msgs) { const m = parse(r); if (m?.kind === 'all') return m.data; } return null; },
      },
    ],
    midiNotes: [
      `SysEx F0 00 00 10 <channel - 1> ${LAYOUT.model.toString(16).padStart(2, '0').toUpperCase()} <command> ... F7, taken on the unit MIDI channel (any with OMNI, none with NONE; on OMNI and NONE the unit answers no request). Data bytes travel as pairs: bit 7, then bits 6-0.`,
      ...(RING_BUG ? ['The DSP-256 stores a single program message (42h) into the wrong program whenever its receive ring wraps inside the message (most of the time): the editor writes programs as a whole-memory message cut after the program instead.'] : []),
      'A whole-memory message makes the unit restart: it takes nothing for about 2.5 s, and answers after about 4.4 s.',
      'Commands: 00 request (the unit answers 41h), 41h all memory (5718 bytes: 128 titles, 128 programs, 27 configuration memories, settings), 42h one program (number 0-127, 22 program bytes, 16 title characters: stored, not loaded).',
      '01h (program request) jumps to RAM address 0042h in v1.04 and v1.05, and 40h writes a DSP register directly: the editor sends neither.',
      'Program change: the program map (utility pages) turns MIDI program 1-128 into program 1-256; taken while the unit shows a program (not in the utility or title pages).',
      'Control change: each parameter can be Linked to a CC (0-128) or channel pressure (ChP) on the utility pages.',
    ],
  };

  withFirmware(def, firmware, ['effect']);
  const _test = { simulate, toCommon, fromCommon, describe, libraryItems, unit, setConfig, blocks, storeMessage, gapAfter, replaceQuestion };

  return { def, _test, FIRMWARE, CONFIGS, TABLES, UTILITY, firmware, presetWith, firstPowerUp, LAYOUT, PROG, TITLE_LEN, SIZE, DUMP_SIZE, AT, isDsp256, pairs, unpairs, requestAll, programMessage, allMessage, cutMessage, programChange, parse, isRequest, configOf, configInfo, isTitleChar, titleOf, setTitle, PRESET_NAMES, factory, programFromDump, programIntoDump, memoryOf, pageOf, textOf, tableOf, groupOf, programParams, paramOf, findPage, writeAndLoad, settingsParams, blocksOf };
}
