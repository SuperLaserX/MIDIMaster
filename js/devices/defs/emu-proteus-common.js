// The E-mu Proteus/1 and Proteus/2 (1989-90), with their XR versions: one OS family (68000). Everything here was read from the
// units' own OS, run in an emulator (tools/emu/proteus/board.mjs), and the editor's own messages were checked through it
// (check_editor.mjs). See docs/devices/emu-proteus1.md. No unit was connected.
//
// SysEx F0 18 04 <device ID 0-15> <command> ... F7; a value is 14 bits (signed), low seven bits first:
//   00 n        asks for preset n (400h + b: the 64 presets of bank b), answered with 01 n + 128 values + the sum of the data bytes
//               & 7F. An 01 sent to a user preset is stored there at once; for other numbers it is ignored.
//   02 p / 03 p v ...   asks for one parameter / sets any number of them. 0-127 are the edit buffer of the current preset.
//   04 / 05     user tuning, 128 values of 1/64 semitone; 06 / 07 program map, 128 preset numbers (05 and 07 have no sum)
//   30 n / 31   Orbit 2.00, Planet Phatt, Carnaval: user beat n (0-99): tempo, transpose, preset; 32 n / 33 user song n (0-27): ten
//               steps of tempo, transpose, action, repeats. A 31 or 33 is ignored while the unit plays beats.
//   08          the master settings, answered with three 03 messages (channel settings, master, channel switches)
//   0A / 0B     version; 0C / 0D presets and sound banks held; 0E / 0F instrument names; 12 / 13 preset names (2.00 and 2.03 end at 0B)
// - There is no identity reply. The preset numbers: 0-63 ROM, 64-127 user, 128-191 ROM; an XR: 0-255 user, 256-383 ROM
//   (2.30, with the Invision sounds: up to 511).
// - Parameters 257-259 belong to the channel that 256 names, so a message for another channel sets 256, the value and 256 back.
// - An instrument of a sound bank the unit has not freezes its display for a long time: only the banks it reports are offered.
import { charRange } from '../generic/namefield.js';
import { writeParam } from '../../core/model/memmap.js';
import { proteusTranslator } from './emu-proteus-translate.js';
import { effectsOf } from './emu-proteusfx-effects.js';
import * as P from './emu-proteus-params.js';

// ------------------------------------------------------------------ messages
const UNITS = { 1: 'Vintage Keys', 2: 'Orbit 9090', 3: 'Planet Phatt', 4: 'Carnaval' };
export const CMD = { askPreset: 0, preset: 1, ask: 2, set: 3, askTuning: 4, tuning: 5, askMap: 6, map: 7, askMaster: 8, askVersion: 0x0a, version: 0x0b, askLayout: 0x0c, layout: 0x0d, askInstruments: 0x0e, instruments: 0x0f, askNames: 0x12, names: 0x13, askBeat: 0x30, beat: 0x31, askSong: 0x32, song: 0x33 };
const w14 = (v) => [v & 127, (v >> 7) & 127];
const n14 = (a, b) => { const v = a | (b << 7); return v > 8191 ? v - 16384 : v; };
export const body = (m) => Uint8Array.from(m.subarray ? m.subarray(5, m.length - 1) : m.slice(5, -1));
const sum = (d) => d.reduce((a, b) => a + b, 0) & 127;
export const presetNumber = (m) => n14(m[5], m[6]);
export const pairsOf = (m) => { const x = body(m), out = []; for (let i = 0; i + 3 < x.length; i += 4) out.push([n14(x[i], x[i + 1]), n14(x[i + 2], x[i + 3])]); return out; };
/** The master settings from their messages (any order; what they do not say stays as in d). */
export function masterFrom(msgs, d = P.initMaster()) {
  let ch = P.word(d, P.masterAt(256));
  for (const m of msgs) for (const [n, v] of pairsOf(m)) {
    if (n === 256) { ch = v; P.setWord(d, P.masterAt(256), v); continue; }
    const at = n > 256 && n < 260 ? P.masterAt(n, ch) : P.masterAt(n);
    if (at !== undefined && 2 * at < d.length) P.setWord(d, at, v);
  }
  return d;
}

/** The messages of one model: its product number (04 the Proteus/1 and /2, 0A the later units) and the length of its presets. */
export function codecOf(M) {
  const product = M.product, size = 2 * M.words;
  const message = (dev, cmd, ...data) => Uint8Array.from([0xf0, 0x18, product, dev & 15, cmd, ...data, 0xf7]);
  const isProteus = (m, cmd) => m?.length > 5 && m[0] === 0xf0 && m[1] === 0x18 && m[2] === product && (cmd === undefined || m[4] === cmd);
  const presetMessage = (dev, n, d) => message(dev, CMD.preset, ...w14(n), ...d.subarray(0, size), sum(d.subarray(0, size)));
  const isPreset = (m) => isProteus(m, CMD.preset) && m.length === size + 9 && sum(m.subarray(7, 7 + size)) === m[m.length - 2];
  const presetData = (m) => Uint8Array.from(m.subarray(7, 7 + size));
  /** Parameters [number, value] as messages. */
  function setMessages(dev, pairs, each = 64) { const out = []; for (let i = 0; i < pairs.length; i += each) out.push(message(dev, CMD.set, ...pairs.slice(i, i + each).flatMap(([n, v]) => [...w14(n), ...w14(v)]))); return out; }
  /** The whole sound for the edit buffer. */
  const editMessages = (dev, d) => setMessages(dev, Array.from({ length: M.words }, (_, n) => [n, P.word(d, n)]));
  const isTable = (m, cmd) => isProteus(m, cmd) && m.length >= P.TABLE_SIZE + 6;
  const tableMessage = (dev, cmd, d) => message(dev, cmd, ...d.subarray(0, P.TABLE_SIZE));
  const isMasterPart = (m) => isProteus(m, CMD.set) && m.length > 12 && pairsOf(m).every(([n]) => n >= 256 && n < 432);

  /** All of them but the device ID, as the unit sends them. */
  function masterMessages(dev, d, first = false) {
    const at = (n, ch) => P.word(d, P.masterAt(n, ch)), basic = [256, at(256)];
    const channels = Array.from({ length: 16 }, (_, c) => [[256, c], ...[257, 258, 259].map((n) => [n, at(n, c)])]).flat();
    const run = (from, n) => Array.from({ length: n }, (_, i) => [from + i, at(from + i)]);
    return [[...channels, basic], run(260, 14), run(384, 48), ...(M.beats ? [run(P.BEAT_NUMBERS[0], first ? 5 : P.BEAT_NUMBERS[1]), run(...P.BANK_NUMBERS)] : [])].flatMap((l) => setMessages(dev, l, l.length));
  }
  /** The user beats and songs: one message each, their values in order. */
  const listMessages = (cmd, words) => ({
    message: (dev, n, d) => message(dev, cmd, ...w14(n), ...d.subarray(2 * words * n, 2 * words * (n + 1))),
    is: (m, n) => isProteus(m, cmd) && m.length === 8 + 2 * words && (n === undefined || n14(m[5], m[6]) === n),
    from: (msgs, d) => { for (const m of msgs) { const at = 2 * words * n14(m[5], m[6]); if (at >= 0 && at < d.length) d.set(m.subarray(7, 7 + 2 * words), at); } return d; },
  });
  const beats = listMessages(CMD.beat, P.BEAT_WORDS), songs = listMessages(CMD.song, P.STEPS * P.STEP_WORDS);
  return { size, message, isProteus, presetMessage, isPreset, presetData, setMessages, editMessages, isTable, tableMessage, isMasterPart, masterMessages, beats, songs };
}

/** The FX manual prints the later product number 0A in this answer. */
const isLaterLayout = (m) => m[0] === 0xf0 && m[1] === 0x18 && m[2] === 0x0a && m[4] === CMD.layout;
const text = (b) => String.fromCharCode(...b).trimEnd();
/** Presets, sound banks and instruments from the unit's own answers (0D and 0F). */
export function readLayout(l, names) {
  const x = body(l), banks = [[x[2], n14(x[3], x[4])], [x[5], n14(x[6], x[7])]].filter(([b, n]) => b < 127 && n > 0), y = body(names), list = [];
  for (let i = 0; i + 13 < y.length; i += 14) list.push([n14(y[i], y[i + 1]), text(y.subarray(i + 2, i + 13))]);
  return { presets: n14(x[0], x[1]), banks, list };
}
export const readNames = (m) => { const x = body(m), out = []; for (let i = 0; i + 12 < x.length; i += 13) out.push(text(x.subarray(i, i + 12))); return out; };

// ------------------------------------------------------------------ demo mode and tests
function simulate(M, params) {
  const { message, isProteus, presetMessage, isPreset, presetData, setMessages, tableMessage, masterMessages, beats, songs } = codecOf(M);
  const L = M.layout, find = new Map(params.map((p) => [p.num, p])), ids = L.list.map(([n]) => n);
  const presetNames = M.second ? [...M.presets.slice(0, 256), ...M.presets] : M.presets; // (the user presets of a new unit are not known: its ROM's here)
  const presets = Array.from({ length: L.presets }, (_, n) => {
    const d = P.initPreset(M, presetNames[n]), put = (num, v) => writeParam(d, find.get(num), v);
    if (n === L.presets - 1) return d;
    const named = L.list.find(([, name]) => name.toLowerCase().split(/[ /]/).some((w) => w.length > 3 && presetNames[n].toLowerCase().includes(w)));
    put(P.P.pri, named?.[0] ?? ids[(n * 7) % ids.length]);
    if (n % 3 === 1) { put(P.P.sec, ids[(n * 11 + 4) % ids.length]); put(P.P.sec + P.I.pan, 4); put(P.P.pri + P.I.pan, -4); }
    if (n % 4 === 2) { put(P.P.pri + P.I.alt, 1); put(P.P.pri + P.I.attack, (n * 5) % 60); put(P.P.pri + P.I.release, 30); }
    return d;
  });
  const st = { layout: L, presets, master: P.initMaster(M), map: P.initMap(), tuning: P.initTuning(), edit: null, ...(M.beats ? { beats: P.fromWords(M.lists.BEATS), songs: P.fromWords(M.lists.SONGS) } : {}) };
  for (let c = 0; c < 16; c++) P.setWord(st.master, P.masterAt(259, c), c);
  const mw = (n, c) => P.word(st.master, P.masterAt(n, c)), current = () => mw(256);
  const load = () => { st.edit = Uint8Array.from(st.presets[mw(259, current())]); };
  load();
  const fx = M.fx ? effectsOf(M, codecOf(M)).simulate() : null;
  const get = (n) => (fx?.has(n) ? fx.get(n) : n < M.words ? P.word(st.edit, n) : n > 256 && n < 260 ? mw(n, current()) : n >= 512 ? P.word(st.map, n - 512) : P.masterAt(n) === undefined || 2 * P.masterAt(n) >= st.master.length ? 0 : mw(n));
  const set = (n, v) => {
    if (fx?.has(n)) { fx.set(n, v); return; }
    if (n < 0 || n > 639 || (n >= M.words && n < 256)) return;
    if (n < M.words) { writeParam(st.edit, { ...find.get(n), options: find.get(n).num === P.P.pri || n === P.P.sec ? undefined : find.get(n).options }, v); return; }
    if (n >= 512) { P.setWord(st.map, n - 512, v); return; }
    const at = n > 256 && n < 260 ? P.masterAt(n, current()) : P.masterAt(n);
    if (at === undefined || 2 * at >= st.master.length) return;
    P.setWord(st.master, at, n === 259 ? Math.max(0, Math.min(L.presets - 1, v)) : v);
    if (n === 259 || n === 256) load();
  };
  const [lo, hi] = P.userRange(L), show = (n) => presetMessage(mw(274), n, st.presets[n]);
  return {
    state: st,
    handle(raw) {
      const m = Uint8Array.from(raw), dev = mw(274);
      if ((m[0] & 0xf0) === 0xc0) { const c = m[0] & 15; const bank = M.beats ? mw(367 + c) : 0; P.setWord(st.master, P.masterAt(259, c), bank ? bank * 128 + m[1] : M.fx && mw(400 + c) >= 0 ? (mw(400 + c) ? (mw(400 + c) - 1) * 128 + m[1] : mw(259, c)) : P.word(st.map, m[1])); if (c === current()) load(); return []; }
      if (!isProteus(m)) return null;
      if (m[3] !== dev) return [];
      const x = body(m), n = x.length > 1 ? n14(x[0], x[1]) : 0;
      switch (m[4]) {
        case CMD.askPreset: if (n >= 0x400) return n - 0x400 < L.presets / 64 ? Array.from({ length: 64 }, (_, i) => show((n - 0x400) * 64 + i)) : []; return n >= 0 && n < L.presets ? [show(n)] : [];
        case CMD.preset: if (isPreset(m) && n >= lo && n <= hi) { st.presets[n] = presetData(m); if (n === mw(259, current())) load(); } return [];
        case CMD.ask: return setMessages(dev, [[n, get(n)]]);
        case CMD.set: for (const [p, v] of pairsOf(m)) set(p, v); return [];
        case CMD.askTuning: return [tableMessage(dev, CMD.tuning, st.tuning)];
        case CMD.tuning: st.tuning = x.slice(0, P.TABLE_SIZE); return [];
        case CMD.askMap: return [tableMessage(dev, CMD.map, st.map)];
        case CMD.map: st.map = x.slice(0, P.TABLE_SIZE); return [];
        case CMD.askMaster: return masterMessages(dev, st.master);
        case CMD.askVersion: return [message(dev, CMD.version, M.number ?? (P.isXR(L) ? 1 : 0), ...[...M.version].map((c) => c.charCodeAt(0)))];
        case CMD.askLayout: { const b = [...L.banks, [0x7f, 0]].slice(0, 2); return [message(dev, CMD.layout, ...w14(L.presets), ...b.flatMap(([id, c]) => [id, ...w14(c)]))]; }
        case CMD.askInstruments: return [message(dev, CMD.instruments, ...L.list.flatMap(([v, name]) => [...w14(v), ...[...name.padEnd(11)].map((c) => c.charCodeAt(0)), 0]))];
        case CMD.askNames: return [message(dev, CMD.names, ...st.presets.flatMap((d) => [...P.presetName(d).padEnd(12)].map((c) => c.charCodeAt(0)).concat(0)))];
        case CMD.askBeat: return st.beats && n < P.BEATS ? [beats.message(dev, n, st.beats)] : [];
        case CMD.beat: if (st.beats && beats.is(m) && n < P.BEATS) beats.from([m], st.beats); return [];
        case CMD.askSong: return st.songs && n < P.SONGS ? [songs.message(dev, n, st.songs)] : [];
        case CMD.song: if (st.songs && songs.is(m) && n < P.SONGS) songs.from([m], st.songs); return [];
        default: return [];
      }
    },
  };
}

// ------------------------------------------------------------------ the definition of one model
const WHAT = ['request: preset', 'preset', 'request: parameter', 'parameters', 'request: user tuning', 'user tuning', 'request: program map', 'program map', 'request: master settings', null, 'request: version', 'version', 'request: what it holds', 'what it holds', 'request: instrument names', 'instrument names', null, null, 'request: preset names', 'preset names'];
const BEAT_WHAT = { 0x30: 'request: user beat', 0x31: 'user beat', 0x32: 'request: user song', 0x33: 'user song' };

export function proteusDevice(M) {
  const codec = codecOf(M), { size, message, isProteus, presetMessage, isPreset, presetData, setMessages, editMessages, isTable, tableMessage, isMasterPart, masterMessages, beats, songs } = codec;
  const dev = (ctx) => (ctx?.deviceId ?? 0) & 15, lay = (ctx) => P.layoutOf(M, ctx);
  const params = P.presetParams(M), master = P.masterParams(M), map = P.mapParams(M), tuning = P.tuningParams();
  const FX = M.fx ? effectsOf(M, codec) : null;
  const TR = proteusTranslator(M, params), groups = (list) => [...new Set(list.filter((p) => !p.hidden).map((p) => p.group))].map((group) => ({ group }));
  const firstOS = (ctx) => P.isFirst(M, lay(ctx)), masterParts = () => (M.beats ? 5 : 3);
  const inRange = ([lo, hi], n) => n >= lo && n <= hi;
  const three = (n, l = known) => P.presetNumberLabel(M, l, n);
  let known = M.layout; // what the unit connected last holds: the steps of a complete dump have no other way to know

  const reply = async (api, cmd, data, match, timeout = 3000) => { const r = await api.g.client.request(message(dev(api.ctx), cmd, ...data), { match: (_m, raw) => match(raw), timeout }); return Uint8Array.from(r.raw ?? r); };
  const readPreset = async (api, n) => presetData(await reply(api, CMD.askPreset, w14(n), (raw) => isPreset(raw) && presetNumber(raw) === n));
  async function readEdit(api) {
    const d = new Uint8Array(size);
    for (let n = 0; n < M.words; n++) { const m = await reply(api, CMD.ask, w14(n), (raw) => isProteus(raw, CMD.set) && raw.length === 10 && n14(raw[5], raw[6]) === n, 1500); P.setWord(d, n, pairsOf(m)[0][1]); }
    return d;
  }
  async function readMaster(api) {
    const r = await api.g.client.request(message(dev(api.ctx), CMD.askMaster), { collect: (_m, raw) => isMasterPart(raw), complete: (l) => l.length >= masterParts(), timeout: 3000 });
    const d = masterFrom(r.messages.map((m) => Uint8Array.from(m.raw ?? m)), P.initMaster(M));
    return P.setWord(d, P.masterAt(274), dev(api.ctx)); // it answered with this one
  }
  const names = async (api) => { const l = readNames(await reply(api, CMD.askNames, [], (raw) => isProteus(raw, CMD.names), 8000)); l.forEach((name, n) => api.g.setSlotName?.('preset', n >> 6, n & 63, name)); return l; };
  /** The names of one bank from its presets, for the software that has no list of names. */
  async function bankNames(api, b) {
    const r = await api.g.client.request(message(dev(api.ctx), CMD.askPreset, ...w14(0x400 + b)), { collect: (_m, raw) => isPreset(raw) && presetNumber(raw) >> 6 === b, complete: (l) => l.length >= 64, timeout: 3000 });
    return r.messages.map((m) => P.presetName(presetData(Uint8Array.from(m.raw ?? m))));
  }
  async function learn(api) {
    const v = body(await reply(api, CMD.askVersion, [], (raw) => isProteus(raw, CMD.version)));
    if (M.number && v[0] !== M.number) throw new Error(`Another unit answered: ${UNITS[v[0]] ?? `number ${v[0]}`}`);
    let l = null;
    try { l = readLayout(await reply(api, CMD.askLayout, [], (raw) => isProteus(raw, CMD.layout) || (M.fx && isLaterLayout(raw)), 1500), await reply(api, CMD.askInstruments, [], (raw) => isProteus(raw, CMD.instruments), 6000)); } catch (err) { if (err?.cancelled) throw err; /* 2.00 and 2.03 do not know the question */ }
    if (!l?.presets || !l.list.length) l = { ...M.layout, presets: M.fx ? M.layout.presets : v[0] ? 384 : 192, plain: true };
    known = l; M.fill?.(l); api.g.host?.device?.update?.({ proteusLayout: l }); api.g.emit?.('names', 'preset');
    if (l.plain) return;
    // (the FX manual does not name the command for the preset names: without an answer they come bank by bank)
    try { await names(api); } catch (err) { if (err?.cancelled || !M.fx) throw err; known = { ...l, plain: true }; api.g.host?.device?.update?.({ proteusLayout: known }); }
  }

  /** The Proteus/3 has a sound bank of its own; its other messages are those of the /1. */
  const mine = (raw) => !isPreset(raw) || [P.P.pri, P.P.sec].every((n) => { const v = P.word(presetData(raw), n); return !(v & 255) || v >> 8 in M.names; });
  /** Units with the same product number: a preset's instruments and a version message tell which one sent it. */
  const ofThis = (raw) => (raw[4] === CMD.version ? raw[5] === M.number : !isPreset(raw) || [P.P.pri, P.P.sec].every((n) => { const v = P.word(presetData(raw), n); return !(v & 255) || v >> 8 in M.names; }));
  const envelope = (keys) => ({ envelope: { times: keys.slice(0, 3).concat(keys[4]).map((n) => `p${n}`), levels: [1, 1, `p${keys[3]}`, 0], start: 0, sustain: 2 } });
  const alt = (b) => [0, 1, 2, 3, 4].map((i) => b + P.I.attack + i);
  const rows = (n, base, cols) => Array.from({ length: n }, (_, i) => ({ label: String(i + 1), keys: base.map((b) => `p${b + i}`), cols }));
  const rows3 = (q) => Array.from({ length: 25 }, (_, i) => ({ label: `B ${String(q * 25 + i).padStart(2, '0')}`, keys: ['t', 'x', 'p'].map((k) => `b${q * 25 + i}${k}`), cols: ['Tempo', 'Transpose', 'Preset'] }));
  const bankLabel = (l, b) => `${three(b * 64, l)}-${three(b * 64 + 63, l)} ${inRange(P.userRange(l), b * 64) ? 'User' : 'ROM'}`;
  const banksOf = (l) => Array.from({ length: l.presets / 64 }, (_, b) => [b, bankLabel(l, b)]);
  const table = (key, page, icon, label, list, init, ask, cmd, more) => ({
    key, page, icon, label, size: P.TABLE_SIZE, init, params: list, mainlib: false, generator: false,
    request: (ctx) => message(dev(ctx), ask), match: (raw) => isTable(raw, cmd), decode: (m) => body(m).slice(0, P.TABLE_SIZE),
    toSyx: (d, ctx) => tableMessage(dev(ctx), cmd, d), fromSyx: (msgs) => { const m = msgs.find((x) => isTable(x, cmd)); return m ? body(m).slice(0, P.TABLE_SIZE) : null; },
    sendAll: { label: 'Send', title: 'Send the whole table; the unit keeps it at once', build: (d, ctx) => tableMessage(dev(ctx), cmd, d) }, ...more,
  });

  /** The user beats or songs: a table of its own, read and sent one beat or song at a time. */
  const NOT_FIRST = 'The first Orbit software (1.x) has no user beats and songs over MIDI.';
  const listObject = (key, page, icon, label, list, count, io, ask, values, more) => {
    const init = () => P.fromWords(values), all = (d, ctx) => Array.from({ length: count }, (_, n) => io.message(dev(ctx), n, d));
    return {
      key, page, icon, label, size: init().length, init, params: list, mainlib: false, generator: false, namesFrom: ['preset'],
      fetch: async (api) => {
        if (firstOS(api.ctx)) throw new Error(NOT_FIRST);
        const got = []; for (let n = 0; n < count; n++) got.push(await reply(api, ask, w14(n), (raw) => io.is(raw, n), 1500));
        return io.from(got, init());
      },
      // (a message carries a whole beat or song: nothing goes out before the unit's own was read)
      sendParam: (p, v, d, ctx) => (firstOS(ctx) || !ctx.loaded?.has(key) ? [] : io.message(dev(ctx), p.n, d)),
      sendAll: { label: 'Send', title: `Send all ${label.toLowerCase()}; the unit keeps them at once`, build: (d, ctx) => (firstOS(ctx) ? [] : all(d, ctx)) },
      toSyx: (d, ctx) => all(d, ctx), fromSyx: (msgs) => { const l = msgs.filter((m) => io.is(m)); return l.length ? io.from(l, init()) : null; },
      warning: (ctx) => { if (firstOS(ctx)) return NOT_FIRST; if (!ctx?.loaded?.has?.(key)) return 'Get from device first: changes are sent only then.'; const m = ctx?.loaded?.has?.('master') ? ctx.data?.master : null; return m && P.word(m, P.masterAt(340)) !== 3 ? 'Heard only with Beats mode at 3:User Settings (Master page).' : null; },
      actions: [{ label: 'Factory', title: `The ${label.toLowerCase()} a new unit starts with`, run: (api) => api.setData(init()) }],
      ...more,
    };
  };
  const beatList = M.beats ? P.beatParams(M) : [], songList = M.beats ? P.songParams() : [];

  return {
    simulate: () => simulate(M, params),
    identity: false,
    ...(M.fromDocs ? { fromDocs: true } : {}),
    restore: (g) => { known = P.layoutOf(M, { settings: g.host?.device?.value }); if (known !== M.layout) M.fill?.(known); },
    coverage: `Edits every parameter of the ${M.name}'s presets, its master and channel settings, the program map and the user tuning. Reads, names and stores the presets${M.second || M.fx ? '' : ' of the standard and XR versions'}. ${M.doc} ${M.proof ?? (M.fromDocs ? 'Written from its owner\'s manual: not checked on a unit or in an emulator.' : 'Checked with its own OS in an emulator, not on hardware.')}`,
    unitSetup: [
      { name: 'ID', value: 'the device ID set here (0 at first)', where: 'MIDI MODE page of the master settings', need: 'everything: the unit answers only its own ID.', required: true },
    ],
    sysex: { manufacturer: [0x18], deviceIdDefault: 0, deviceIdMax: 15 },
    minGap: 5,
    // (the later units load a preset for every channel's 259 before they take the next message)
    gapAfter: (b) => (M.second && isMasterPart(b) && b.length > 200 ? 55 * pairsOf(b).filter(([n]) => n === 259).length : isProteus(b, CMD.preset) ? 60 : isProteus(b, CMD.set) && b.length > 100 ? 40 : isProteus(b, CMD.song) || isProteus(b, CMD.tuning) || isProteus(b, CMD.map) ? 40 : 0),
    deviceIds: [M.id],
    recognise: (raw) => isProteus(raw) && (!M.number || ofThis(raw)) && (!M.fill || mine(raw)),
    describe(raw) {
      if (!isProteus(raw)) return null;
      return `E-mu ${M.name} ${WHAT[raw[4]] ?? BEAT_WHAT[raw[4]] ?? `message ${raw[4]}`}${isPreset(raw) ? ` ${three(presetNumber(raw))} "${P.presetName(presetData(raw))}"` : ''}`;
    },
    connectTasks: [
      { label: 'Reading instruments and preset names', run: learn },
      ...(M.beats ? [{ label: 'Reading user beats and songs', enabled: (ctx) => !firstOS(ctx), run: async (api) => { for (const o of api.g.def.objects.filter((x) => x.key === 'beats' || x.key === 'songs')) if (!api.g.loadedKeys.has(o.key)) api.g.setObjectData(o.key, await o.fetch(api)); } }] : []),
    ],
    objects: [
      {
        key: 'preset', page: 'Preset', icon: '◆', label: 'Preset', size, init: () => P.initPreset(M), autoLoad: true, fetch: readEdit,
        params, cols: 4, sections: P.SECTIONS, namesFrom: ['preset'],
        layout: groups(params).map(({ group }) => (group === 'Key and velocity' ? { group, rows: rows(6, [81, 87, 93]) } : group === 'Realtime' ? { group, rows: rows(8, [99, 107]) } : group === 'Links' ? { group, rows: [0, 1, 2].map((i) => ({ label: String(i + 1), keys: [`p${12 + i}`, `p${16 + i}`, `p${20 + i}`] })) } : { group })),
        groupInfo: { 'Alternate envelope pri': envelope(alt(P.P.pri)), 'Alternate envelope sec': envelope(alt(P.P.sec)), 'Auxiliary envelope': envelope([75, 76, 77, 78, 79]) },
        sendParam: (p, v, d, ctx) => setMessages(dev(ctx), [[p.num, v]]),
        name: P.presetName, setName: P.setPresetName,
        nameField: { length: P.NAME_LENGTH, get: P.presetName, set: P.setPresetName, chars: charRange(32, 122), help: 'Up to 12 letters, digits and signs', send: (d, ctx) => setMessages(dev(ctx), Array.from({ length: P.NAME_LENGTH }, (_, i) => [i, P.word(d, i)])), keys: Array.from({ length: P.NAME_LENGTH }, (_, i) => `p${i}`) },
        warning: (ctx) => {
          const m = ctx?.loaded?.has?.('master') ? ctx.data?.master : null, c = m ? P.word(m, P.masterAt(256)) : null;
          return m && P.word(m, P.masterAt(264)) && c !== ctx.channel ? `The unit edits the preset of its channel ${c + 1}, the editor plays channel ${ctx.channel + 1}. Set Channel on the Master page.` : null;
        },
        note: 'The preset of the channel the unit shows. Changes are heard at once and lost when another preset is selected: use Store.',
        sendAll: { label: 'Send to edit buffer', ...(M.fx || M.fill ? { memory: false } : {}), title: 'Send the whole preset (heard at once, not stored)', build: (d, ctx) => editMessages(dev(ctx), d) },
        toSyx: (d, ctx) => presetMessage(dev(ctx), P.userRange(lay(ctx))[0], d),
        fromSyx: (msgs) => { const m = msgs.find(isPreset); return m ? presetData(m) : null; },
        actions: [
          { label: 'Init', title: 'The unit\'s own default preset', run: (api) => api.setData(P.initPreset(M)) },
          {
            label: 'Swap instruments', title: 'Primary and secondary change places',
            run: (api) => { const d = Uint8Array.from(api.data); for (const [a, b] of P.pairsOfInstruments(M)) { const x = P.word(d, a); P.setWord(P.setWord(d, a, P.word(d, b)), b, x); } api.setData(d); },
          },
        ],
        slots: {
          label: 'Presets', banks: (ctx) => banksOf(lay(ctx)), count: 64, slotLabel: (b, i, ctx) => three(b * 64 + i, ctx ? lay(ctx) : known), name: P.presetName,
          fetch: (api, b, i) => readPreset(api, b * 64 + i),
          scanBank: async (api, b, onName) => { const l = lay(api.ctx).plain ? await bankNames(api, b) : (await names(api)).slice(b * 64, b * 64 + 64); l.forEach((name, i) => onName(i, name)); },
          recall: (b, i, ctx) => setMessages(dev(ctx), [[259, b * 64 + i]]),
          writable: (b, ctx) => inRange(P.userRange(lay(ctx)), b * 64),
          store: (b, i, ctx, d) => [presetMessage(dev(ctx), b * 64 + i, d), ...setMessages(dev(ctx), [[259, b * 64 + i]])],
          stored: async (api, b, i, d) => { const back = await readPreset(api, b * 64 + i); return back.every((x, k) => x === d[k]); },
          note: 'Numbered as on the unit. Play selects the preset for the channel the unit shows.',
        },
        generator: { exclude: ['Links'] },
        toCommon: TR.toCommon, fromCommon: TR.fromCommon,
      },
      {
        key: 'master', page: 'Master', icon: '⚙', label: 'Master settings', size: P.masterSize(M), init: () => P.initMaster(M), autoLoad: true, fetch: readMaster, mainlib: false, generator: false,
        params: master, cols: 4, namesFrom: ['preset'],
        sections: [{ key: 'master', label: 'Master' }, ...Array.from({ length: 16 }, (_, c) => ({ key: `ch${c + 1}`, label: `Ch ${c + 1}` }))], layout: groups(master),
        sendParam: (p, v, d, ctx) => setMessages(dev(ctx), p.ch === undefined ? [[p.num, v]] : [[256, p.ch], [p.num, v], [256, P.word(d, P.masterAt(256))]]),
        sendAll: { label: 'Send', title: 'Send all master and channel settings; the unit keeps them at once', build: (d, ctx) => masterMessages(dev(ctx), d, firstOS(ctx)) },
        toSyx: (d, ctx) => masterMessages(dev(ctx), d, firstOS(ctx)), fromSyx: (msgs) => { const l = msgs.filter(isMasterPart); return l.length ? masterFrom(l, P.initMaster(M)) : null; },
        note: 'The unit keeps each change at once.',
        multi: {
          page: 'MIDI channels', label: 'Channels', count: 16, section: (i) => `ch${i + 1}`, partLabel: (i) => `Channel ${i + 1}`, on: (i, d) => !!P.word(d, P.masterAt(384 + i)),
          columns: [{ label: 'MIDI', params: ['MIDI'], role: 'on' }, { label: 'Preset', params: ['Preset'], role: 'patch' }, { label: 'Volume', params: ['Volume'] }, { label: 'Pan', params: ['Pan'] }, { label: 'Output', params: ['Output'] }, { label: 'Preset change', params: ['Preset change'] }, ...(M.beats ? [{ label: 'MIDI bank', params: ['MIDI bank'] }] : [])],
          mode: { param: 'Mode', value: 2, note: 'The 16 channels play their own presets only in Multi mode.', button: 'Set MIDI mode to Multi' },
        },
      },
      ...(FX ? [FX.object({ dev, reply })] : []),
      table('map', 'Program map', '⇄', 'Program map', map, P.initMap, CMD.askMap, CMD.map, {
        cols: 4, sections: P.QUARTERS, layout: groups(map), namesFrom: ['preset'], sendParam: (p, v, d, ctx) => setMessages(dev(ctx), [[p.num, v]]),
        note: 'Which preset each MIDI program number selects, on channels that take preset changes. The unit keeps each change at once.',
        actions: [{ label: 'One to one', title: 'Program 0 selects preset 0, and so on', run: (api) => api.setData(P.initMap()) }],
      }),
      table('tuning', 'User tuning', '♯', 'User tuning', tuning.map((p) => ({ ...p, sendKey: 'all' })), P.initTuning, CMD.askTuning, CMD.tuning, {
        sendParam: (p, v, d, ctx) => tableMessage(dev(ctx), CMD.tuning, d),
        kit: {
          label: 'Keys', octave: -2, columns: [{ key: 'tk', label: 'Sounds as' }, { key: 'tf', label: 'Fine', help: '1/64 of a semitone' }], keepOrder: true,
          maps: () => [{ key: 'keys', label: 'Keys', kit: { label: '', notes: Array.from({ length: 128 }, (_, n) => ({ note: n, label: P.keyName(n) })) } }],
          param: (_m, col, note) => tuning.find((p) => p.key === `${col}${note}`), channel: (_m, g) => g.ctx.channel,
        },
        note: 'For presets with Tuning at User. The unit keeps it at once.',
        actions: [{ label: 'Equal', title: 'Every key at its own pitch', run: (api) => api.setData(P.initTuning()) }],
      }),
      ...(M.beats ? [
        listObject('beats', 'Beats', '▦', 'User beats', beatList, P.BEATS, beats, CMD.askBeat, M.lists.BEATS, {
          cols: 4, sections: P.beatSections, layout: groups(beatList).map(({ group }, q) => ({ group, wide: true, rows: rows3(q) })),
          note: 'Tempo, transpose and preset of each beat for Beats mode 3:User Settings. The unit keeps each change at once, but ignores it while a beat plays.',
        }),
        listObject('songs', 'Songs', '♫', 'User songs', songList, P.SONGS, songs, CMD.askSong, M.lists.SONGS, {
          cols: 4, sections: P.songSections, layout: groups(songList).map(({ group }, n) => ({ group, wide: true, rows: Array.from({ length: P.STEPS }, (_, i) => ({ label: `E ${i}`, keys: ['a', 'r', 't', 'x'].map((k) => `s${n}.${i}${k}`), cols: ['Action', 'Repeats', 'Tempo', 'Transpose'] })) })),
          note: 'Ten steps each, for Beats mode 3:User Settings. The unit keeps each change at once, but ignores it while a beat plays.',
        }),
      ] : []),
    ],
    libraryItems: (msgs, ctx) => {
      const out = [], parts = msgs.filter(isMasterPart), user = P.userRange(lay(ctx));
      msgs.forEach((m, k) => {
        if (isPreset(m)) { const n = presetNumber(m), d = presetData(m); out.push({ key: `p${k}`, label: `Preset ${three(n)}`, name: P.presetName(d), object: 'preset', data: d, msgs: inRange(user, n) ? [m] : editMessages(m[3], d) }); }
        else if (isTable(m, CMD.map)) out.push({ key: `m${k}`, label: 'Program map', name: '', object: 'map', data: body(m).slice(0, P.TABLE_SIZE), msgs: [m] });
        else if (isTable(m, CMD.tuning)) out.push({ key: `t${k}`, label: 'User tuning', name: '', object: 'tuning', data: body(m).slice(0, P.TABLE_SIZE), msgs: [m] });
      });
      if (parts.length) out.push({ key: 'master', label: 'Master settings', name: '', object: 'master', data: masterFrom(parts, P.initMaster(M)), msgs: parts });
      if (FX) out.push(...FX.items(msgs));
      if (M.beats) for (const [key, label, io, values] of [['beats', 'User beats', beats, M.lists.BEATS], ['songs', 'User songs', songs, M.lists.SONGS]]) { const l = msgs.filter((m) => io.is(m)); if (l.length) out.push({ key, label, name: '', object: key, data: io.from(l, P.fromWords(values)), msgs: l }); }
      return out;
    },
    get fullDump() {
      const l = known, range = P.userRange(l);
      return [
        ...banksOf(l).map(([b, label]) => ({ label: `Presets ${label}`, bytes: (ctx) => message(dev(ctx), CMD.askPreset, ...w14(0x400 + b)), expect: 64, timeout: 3000, quiet: 1500, seconds: M.beats ? 13 : M.second ? 10 : 6, accept: isPreset, ...(inRange(range, b * 64) ? {} : { group: 'ROM presets', optional: true }) })),
        { label: 'Master settings', bytes: (ctx) => message(dev(ctx), CMD.askMaster), expect: masterParts(), timeout: 3000, seconds: 1, accept: isMasterPart },
        { label: 'Program map', bytes: (ctx) => message(dev(ctx), CMD.askMap), expect: 1, timeout: 3000, seconds: 1, accept: (raw) => isTable(raw, CMD.map) },
        { label: 'User tuning', bytes: (ctx) => message(dev(ctx), CMD.askTuning), expect: 1, timeout: 3000, seconds: 1, accept: (raw) => isTable(raw, CMD.tuning) },
        ...(FX ? [FX.step(dev)] : []),
        ...(M.beats && !P.isFirst(M, l) ? [['User beats', P.BEATS, 25, CMD.askBeat, beats], ['User songs', P.SONGS, 4, CMD.askSong, songs]].flatMap(([label, count, each, ask, io]) => Array.from({ length: count / each }, (_, k) => { // (more song requests at once are lost)
          const from = k * each, mine = (n) => n >= from && n < from + each, two = (n) => String(n).padStart(2, '0');
          return { label: `${label} ${two(from)}-${two(from + each - 1)}`, bytes: (ctx) => Array.from({ length: each }, (_, i) => message(dev(ctx), ask, ...w14(from + i))), expect: each, timeout: 3000, seconds: 0.5, accept: (raw) => io.is(raw) && mine(n14(raw[5], raw[6])) };
        })) : []),
      ];
    },
    requests: [
      { label: 'Version', bytes: (ctx) => message(dev(ctx), CMD.askVersion) },
      { label: 'Presets and sound banks held', bytes: (ctx) => message(dev(ctx), CMD.askLayout) },
      { label: 'Instrument names', bytes: (ctx) => message(dev(ctx), CMD.askInstruments) },
      { label: 'Preset names', bytes: (ctx) => message(dev(ctx), CMD.askNames) },
      { label: 'Master settings', bytes: (ctx) => message(dev(ctx), CMD.askMaster) },
      { label: 'Program map', bytes: (ctx) => message(dev(ctx), CMD.askMap) },
      { label: 'User tuning', bytes: (ctx) => message(dev(ctx), CMD.askTuning) },
    ],
    midiNotes: [
      'The SysEx device ID is ID on the unit\'s MIDI MODE page (0-15).',
      'A program change selects a preset through the program map, on channels whose Preset change is on.',
      'Volume is controller 7, pan controller 10.',
      ...(M.fx ? FX.midiNotes : []),
      ...(M.beats ? ['Controller 32 selects the bank of program changes: 1-4 are presets 128, 256, 384, 512 on, 0 goes through the program map.'] : []),
    ],
    _model: M, _codec: codec,
  };
}
