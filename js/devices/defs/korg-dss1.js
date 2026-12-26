// Korg DSS-1 (1986): a sampling synthesizer. Two oscillators play multisounds (samples spread over the keys) through an analog
// filter, two six-stage envelopes and two digital delays; 32 programs and 16 multisounds in a memory that is loaded from disk.
// This editor reaches the programs, the settings of the multisounds and their samples (as WAV files: korg-dss1-wav.js).
//
// What shapes it (its own system program 3.6 in an emulator, docs/devices/korg-dss1.md):
//   it works on messages in Play mode only; in every other mode they wait in a queue of 256 bytes that is never checked
//   for room. So every send starts with "go to Play mode" (13), and a multisound, which is longer than the queue, goes
//   only after the unit has said that it is in Play mode;
//   it cannot send the sound it plays, only stored programs: a program is opened from the list, and the editor sends it
//   to the unit so that both hold the same;
//   it does not say which program it is on, except with a program change when one is chosen on its panel;
//   a program change can load another system from disk (PGMCHG MODE1 / MODE2), so the editor never sends one;
//   single changes of DDL-2 Mod Invert and Unison Detune are stored but not heard: the whole program goes instead;
//   a multisound's settings are written into its memory at once (no edit buffer), and its name is also in the unit's list.
import * as P from './korg-dss1-params.js';
import { toCommon, fromCommon } from './korg-dss1-translate.js';
import { dss1Sim } from './korg-dss1-sim.js';
import { sampleWav } from './korg-dss1-wav.js';

const { G, PARAMS, MS_PARAMS, MS_SECTIONS, PROGRAMS, MULTISOUNDS, SIZE, MS_SIZE, M, isOurs, fnOf, isDump, isNames, isList, isMs, soundOf, namesOf, listOf, msOf, nameOf, msName, tidy, sameSound, progName, msLabel, DEAF } = P;
const name = 'DSS-1', upTo = (n) => Array.from({ length: n }, (_, i) => i);
const eg = (e) => ({ envelope: { times: ['a', 'd', 's', 'r'].map((k) => e + k), levels: [1, `${e}b`, `${e}u`, 0], start: 0, sustain: 2 } });
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
const keep = (list) => Object.assign(list, { sendKey: null }); // a later change must not replace the change of mode
const is = (...fns) => (raw) => fns.includes(fnOf(raw));

// what is known of the unit, by the device's data: the app makes ctx anew each time
const states = new WeakMap(), nowhere = {};
/** at: the program the editor's sound came from; tx: the channel the unit sends on; ms: the multisound being edited; count: how many it has;
 *  want: { n, d } settings on their way to the unit; good: { n, d } the settings the unit is known to hold. */
const stateOf = (ctx) => { const k = ctx?.data ?? nowhere; if (!states.has(k)) states.set(k, { at: undefined, tx: undefined, ms: undefined, count: undefined, api: null, writing: null, want: null, good: null }); return states.get(k); };
let before = Promise.resolve();
/** One exchange after the other. */
const inTurn = (run) => { const mine = before.then(run); before = mine.catch(() => {}); return mine; };

// ---------------------------------------------------------------- Play mode
const modeOf = (api) => api.request(M.mode(api.ctx), is(0x42), (raw) => raw[5]);
/** A read the user did not ask for (names when the device connects or a page opens): it must not change the unit's mode. */
const unasked = (api) => !!(api.g?.namesJob?.auto || api.g?.loadingStandard);
/** Play mode, seen in the unit's own answer. quiet: only look; false when it is in another mode. */
async function enter(api, quiet = false) {
  if ((await modeOf(api)) === 0) return true;
  if (quiet) return false;
  api.send([M.play(api.ctx)]);
  for (let i = 0; i < 12; i++) { await wait(50); if ((await modeOf(api)) === 0) return true; }
  throw new Error(`The ${name} did not go to Play mode. Put it in Play mode on its panel.`);
}

// ---------------------------------------------------------------- program
/** A stored program with its name: the unit sends the 80 values and, apart, the 32 names. */
async function stored(api, i) {
  const d = await api.request(M.request(api.ctx, i), isDump, (raw) => soundOf(raw));
  const names = await api.request(M.names(api.ctx), isNames, namesOf);
  return P.withName(d, names[i]);
}
/** Open a stored program: read it, and send it to the unit so that it plays what the editor shows. */
async function open(api, i) {
  await enter(api);
  const d = await stored(api, i);
  stateOf(api.ctx).at = i;
  api.send(keep([M.dump(api.ctx, d)]));
  return d;
}
const whole = (ctx, d) => keep([M.play(ctx), M.dump(ctx, d)]);
const program = {
  key: 'program', page: 'Program', icon: '◆', label: 'Program', size: SIZE, init: P.initProgram, fetchOnOpen: false, params: PARAMS, cols: 3, name: nameOf, namesFrom: ['multisound'],
  nameField: { length: P.NAME_LEN, get: nameOf, set: P.withName, chars: P.CHARS, help: P.NAME_HELP, send: (d, ctx) => whole(ctx, d) },
  layout: ['osc1', 'osc2', 'osc', 'oscMg', 'bend', 'noise', 'vcf', 'vcfMg', 'vcfEg', 'vca', 'vcaEg', 'vel', 'touch', 'joy', 'kbd', 'eq', 'ddlMg', 'ddl1', 'ddl2'].map((k) => ({ group: G[k] })),
  groupInfo: { [G.vcfEg]: eg('f'), [G.vcaEg]: eg('a') },
  note: `The ${name} cannot send the sound it plays. Click Edit on a program in the list. The unit then plays each change. Store keeps the program.`,
  needs: ['sysex', 'reply'],
  // "Get from device": the stored program opened last, or chosen last on the unit's panel
  fetch: (api) => inTurn(() => {
    const { at } = stateOf(api.ctx);
    if (at === undefined) throw new Error(`The ${name} cannot send the sound it plays. Click Edit on a program in the list.`);
    return open(api, at);
  }),
  sendParam: (p, _v, d, ctx) => {
    if (DEAF.has(p.offset)) return Object.assign([M.play(ctx), M.dump(ctx, d)], { sendKey: 'program:all' });
    const at = p.key === 'mix' ? [0, 1] : p.offset === 37 || p.offset === 38 ? P.touchOrder(d) : [p.offset];
    return [M.play(ctx), ...at.map((o) => M.value(ctx, o, d))];
  },
  sendAll: { label: `Send to the ${name}`, title: 'Send the whole program (heard at once, not stored)', build: (d, ctx) => whole(ctx, d) },
  toSyx: (d, ctx) => M.dump(ctx, d),
  fromSyx: (msgs) => { const m = msgs.find(isDump); return m ? soundOf(m) : null; },
  // the unit says nothing of edits on its panel; a program chosen there comes as a program change on its transmit channel
  receive: (raw, _d, ctx) => {
    const s = stateOf(ctx);
    if (isOurs(raw)) s.tx = raw[2] & 15;
    else if (raw.length === 2 && raw[0] === (0xc0 | ((s.tx ?? ctx?.channel ?? 0) & 15))) s.at = raw[1] & 31; // the system (A-D) is in the upper bits
    return null;
  },
  actions: [{ label: 'Init', title: 'A plain sound to start from. It is not sent until you change a setting or click Send.', run: (api) => api.setData(P.initProgram()) }],
  generator: { shorter: 'time', discrete: ['interval'] },
  slots: {
    label: 'Programs', banks: [[0, 'Memory']], count: PROGRAMS, slotLabel: (_b, i) => progName(i), name: nameOf, autoNames: [0], needs: ['sysex', 'reply'], storeNeeds: 'sysex',
    note: () => `The ${name} loses its memory at power-off. Keep programs on disk with DISK UTILITY on the unit. Play and Edit send the program and do not select it on the unit.`,
    play: (api, _b, i) => inTurn(() => open(api, i)),
    fetch: (api, _b, i) => inTurn(() => open(api, i)),
    scanBank: (api, _b, onName) => inTurn(async () => {
      if (!(await enter(api, unasked(api)))) return;
      (await api.request(M.names(api.ctx), isNames, namesOf)).forEach((n, i) => onName(i, n));
    }),
    store: (_b, i, ctx, d) => { stateOf(ctx).at = i; return keep([M.play(ctx), M.dump(ctx, d), M.write(ctx, i)]); },
    // read back: a store sent while the unit was busy in another mode can be lost
    stored: (api, _b, i, d) => inTurn(async () => { const back = await stored(api, i), want = tidy(d); return sameSound(back, want) && nameOf(back) === nameOf(want); }),
  },
  toCommon: (d) => toCommon(d), fromCommon,
};

// ---------------------------------------------------------------- multisound
/** The unit's list of multisounds, kept for the lists that show their names. */
async function listed(api) {
  const list = await api.request(M.list(api.ctx), isList, listOf), s = stateOf(api.ctx);
  s.count = list.length;
  list.forEach((e, i) => api.g?.setSlotName?.('multisound', 0, i, e.name)); // the Program page's lists show them
  return list;
}
async function openMs(api, i) {
  const s = stateOf(api.ctx); s.api = api;
  if (s.want) { const w = s.want; s.want = null; await putMs(api, w.n, w.d); } // a change that still waits belongs to the multisound open until now
  await enter(api);
  const list = await listed(api);
  if (i >= list.length) throw new Error(list.length ? `The ${name} has ${list.length} multisound${list.length > 1 ? 's' : ''}.` : `The ${name} has no multisound in its memory.`);
  const { data } = await api.request(M.multisound(api.ctx, i), (raw) => isMs(raw) && raw[5] === i, msOf);
  s.ms = i; s.good = { n: i, d: Uint8Array.from(data) };
  return data;
}
// The unit's queue has 256 bytes and no guard. Settings of up to 6 sounds fit in it. A longer message arrives whole only when the unit
// takes the bytes as fast as they come (from 3.25 MHz up; its clock is not known for sure). At 3 MHz it answers 24 and keeps damaged settings.
const SAFE_SOUNDS = 6, REST = 400, isLong = (d) => P.soundsOf(d) > SAFE_SOUNDS;
const readMs = (api, n) => api.request(M.multisound(api.ctx, n), (raw) => isMs(raw) && raw[5] === n, (raw) => msOf(raw).data);
const sendMs = async (api, n, d) => fnOf(await api.request(M.msDump(api.ctx, n, d), is(0x23, 0x24), (raw) => raw)) === 0x23;
/** After 24 or no answer to settings of many sounds: what does the unit hold now? Damaged settings are put right with the kept copy. */
async function afterRefusal(api, n, d) {
  const s = stateOf(api.ctx), good = s.good?.n === n ? s.good.d : null, label = `multisound ${msLabel(n)}`; let back = null;
  const show = (x) => { s.want = null; s.good = { n, d: Uint8Array.from(x) }; if (s.ms === n) { api.setData?.(Uint8Array.from(x)); api.refresh?.(); } };
  const look = async () => { try { await enter(api); back = await readMs(api, n); } catch (err) { if (err?.cancelled) throw err; back = null; } return back; };
  await wait(300); await look(); // (it can still be busy with the rest of the message)
  if (back && P.sameMultisound(back, d)) return; // it arrived; only the answer was lost
  if (back && good && P.sameMultisound(back, good)) { show(good); throw new Error(`The ${name} did not take the change. Its settings are as before.`); }
  if (!good) throw new Error(`The settings of ${label} are damaged in the ${name}. Load the multisound from disk again.`);
  if (!await api.confirm?.('Settings damaged', `The ${name} did not take all settings of ${label}. ${back ? 'It now holds others than before.' : 'They cannot be read back.'} Send the settings from before the change again?`, 'Send again')) {
    s.want = null; s.ms = undefined; // nothing more goes there until it is read again
    throw new Error(`${label[0].toUpperCase()}${label.slice(1)} may be damaged in the ${name}. Load it from disk again, then click Edit.`);
  }
  for (let i = 0; i < 2; i++) {
    try { await enter(api); await sendMs(api, n, good); } catch (err) { if (err?.cancelled) throw err; /* what it holds is looked at next */ }
    await wait(300); if (await look() && P.sameMultisound(back, good)) { show(good); throw new Error(`The settings of ${label} are as before the change. The change was not taken.`); }
  }
  s.want = null; s.ms = undefined;
  throw new Error(`The ${name} did not take the settings from before either. Load ${label} from disk again, then click Edit.`);
}
/** Write a multisound: only once the unit is seen in Play mode (the message is longer than its queue), then its name in the unit's list. */
async function putMs(api, n, d) {
  await enter(api);
  if (isLong(d)) {
    let ok = false; try { ok = await sendMs(api, n, d); } catch (err) { if (err?.cancelled) throw err; /* no answer */ }
    if (!ok) await afterRefusal(api, n, d);
  } else if (!await sendMs(api, n, d)) throw new Error(`The ${name} refused the multisound.`);
  stateOf(api.ctx).good = { n, d: Uint8Array.from(d) };
  const list = await listed(api);
  if (n >= list.length || list[n].name === msName(d)) return;
  list[n] = { ...list[n], name: msName(d) }; // read a moment ago: a list that is not the unit's would take multisounds off it
  if (fnOf(await api.request(M.setList(api.ctx, list), is(0x23, 0x24), (raw) => raw)) !== 0x23) throw new Error(`The ${name} refused the name.`);
  api.g?.setSlotName?.('multisound', 0, n, msName(d));
}
/** Changes go out by this path of their own, one write at a time with the latest settings. Nothing goes before a multisound was read.
 *  Settings of many sounds go when the control has rested for a moment. */
function writeMs(ctx) {
  const s = stateOf(ctx);
  if (s.ms === undefined || !s.api) return null;
  s.want = { n: s.ms, d: Uint8Array.from(s.api.data) }; s.touched = Date.now();
  s.writing ??= (async () => {
    try {
      while (s.want) {
        for (let left; s.want && isLong(s.want.d) && (left = s.touched + REST - Date.now()) > 0;) await wait(left);
        await inTurn(async () => { const w = s.want; s.want = null; if (w) await putMs(s.api, w.n, w.d); });
      }
    } catch (err) { s.want = null; s.api.g?.error?.(err, 'Multisound'); } finally { s.writing = null; }
  })();
  return null;
}
const multisound = {
  key: 'multisound', page: 'Multisound', icon: '▤', label: 'Multisound', size: MS_SIZE, init: P.initMultisound, fetchOnOpen: false, params: MS_PARAMS, sections: MS_SECTIONS, cols: 3, name: msName, mainlib: false,
  nameField: { length: P.NAME_LEN, get: msName, set: P.withMsName, chars: P.CHARS, help: P.NAME_HELP, send: (_d, ctx) => writeMs(ctx) },
  layout: [{ group: 'Multisound' }, { group: 'Sound' }],
  // nothing is written into the unit before one of its multisounds was read: the page's start values are not a multisound of the unit
  warning: (ctx) => (stateOf(ctx).ms === undefined ? 'Click Edit on a multisound in the list first. Until then, changes are not sent.' : null),
  note: (ctx) => { const { ms } = stateOf(ctx); return ms === undefined ? `This page edits the settings of a multisound. Save as WAV and Import WAV transfer its samples.` : `Each change goes into multisound ${msLabel(ms)} of the ${name} at once. The unit loses it at power-off. Keep it on disk with DISK UTILITY.`; },
  needs: ['sysex', 'reply'],
  actions: sampleWav({ stateOf, inTurn }),
  fetch: (api) => inTurn(() => openMs(api, stateOf(api.ctx).ms ?? 0)),
  sendParam: (_p, _v, _d, ctx) => writeMs(ctx),
  toSyx: (d, ctx) => M.msDump(ctx, stateOf(ctx).ms ?? 0, d),
  fromSyx: (msgs) => { const m = msgs.find(isMs); return m ? msOf(m).data : null; },
  slots: {
    label: 'Multisounds', banks: [[0, 'Memory']], count: (_b, ctx) => stateOf(ctx).count ?? MULTISOUNDS, slotLabel: (_b, i) => msLabel(i), name: msName, autoNames: [0], needs: ['sysex', 'reply'],
    note: () => `Edit reads a multisound. Its changes then go to the ${name} at once.`,
    fetch: (api, _b, i) => inTurn(() => openMs(api, i)),
    scanBank: (api, _b, onName) => inTurn(async () => {
      stateOf(api.ctx).api = api;
      if (!(await enter(api, unasked(api)))) return;
      (await listed(api)).forEach((e, i) => onName(i, e.name));
    }),
  },
};

// ---------------------------------------------------------------- monitor texts, files, complete dump
const describe = (raw) => {
  if (!isOurs(raw)) return null;
  const fn = fnOf(raw), n = raw[5];
  const t = { 0: `${name} is there`, 0x10: `request program ${progName(n)}`, 0x11: `write into program ${progName(n)}`, 0x12: 'request the mode', 0x13: 'go to Play mode', 0x14: 'request wave data',
    0x15: `request multisound ${msLabel(n)}`, 0x16: 'request the list of multisounds', 0x17: 'request the program names', 0x21: 'write done', 0x22: 'write refused', 0x23: 'done', 0x24: 'refused',
    0x40: () => (raw.length === 6 + SIZE ? `program ${nameOf(soundOf(raw))}` : 'program without its name'), 0x41: () => P.valueWord(raw), 0x42: `mode ${P.MODES[n] ?? n}`, 0x43: 'wave data',
    0x44: () => `multisound ${msLabel(n)} ${msName(msOf(raw).data)}`, 0x45: 'list of multisounds', 0x46: 'program names' }[fn] ?? `${name} message`;
  return typeof t === 'function' ? t() : t;
};
/** A program is followed by the message that writes it; alone it is a sound to play. */
const libraryItems = (msgs) => msgs.flatMap((raw, m) => {
  const ctx = { channel: raw[2] & 15 };
  if (isMs(raw)) { const { number, data } = msOf(raw); return [{ key: `m${m}`, label: `Multisound ${msLabel(number)}`, name: msName(data), object: 'multisound', data, msgs: [M.msDump(ctx, number, data)] }]; }
  if (!isDump(raw)) return [];
  const next = msgs[m + 1], n = next && fnOf(next) === 0x11 && next[5] < PROGRAMS ? next[5] : null, data = soundOf(raw);
  return [{ key: `m${m}`, label: n === null ? 'Program' : `Program ${progName(n)}`, name: nameOf(data), object: 'program', data, msgs: [M.dump(ctx, data), ...(n === null ? [] : [M.write(ctx, n)])] }];
});
const few = (l) => (l.length > 6 ? `${l[0]} to ${l[l.length - 1]} (${l.length})` : l.join(', '));
const NAMES = 'Program names', LIST = 'List of multisounds';

export default {
  simulate: () => dss1Sim(),
  deviceIds: ['korg-dss1'],
  coverage: `Edits all ${PARAMS.length - 1} settings and the name of a program live, reads and stores the 32 programs, and edits the settings of the 16 multisounds (keys, tuning, levels, loops). Saves their samples as WAV files and imports them. For system 3.6. Checked against the unit's own system in an emulator, not on hardware.`,
  sysex: { manufacturer: [0x42], model: P.MODEL },
  deviceId: false, identity: false, // the messages carry the MIDI channel; it answers only Korg's own request
  sds: false, // its wave data travel in Korg's own message, not as a MIDI sample dump
  recognise: (raw) => fnOf(raw) !== null,
  isOwn: isOurs, isRequest: (raw) => [0x10, 0x12, 0x14, 0x15, 0x16, 0x17].includes(fnOf(raw)),
  unitSetup: [
    { name: 'RECEIVE channel', value: 'the channel selected here', where: 'MIDI MODE, page F1 CHANNEL SELECT', required: true, need: 'every message.' },
    { name: 'Mode', value: 'Play', where: 'Mode keys on the panel', need: 'the names read when the DSS-1 connects.', more: 'The DSS-1 takes messages in Play mode only. The editor sets Play mode itself when you read, send or store.' },
  ],
  // a program takes the unit a quarter of a second (it loses bytes that come in the first 120 ms), and its queue holds 256 bytes;
  // after "which mode" the unit has the time to change mode; a single change: as long as the unit is busy with it
  gapAfter: (raw) => { const fn = fnOf(raw); return fn === 0x41 ? (P.BUSY[raw[5]] ?? 5) : ({ 0x40: 300, 0x11: 30, 0x12: 40, 0x44: 60, 0x45: 60 }[fn] ?? 0); },
  awaitOnSend: (raw) => {
    const fn = fnOf(raw), w = fn === 0x11;
    return w || [0x40, 0x44].includes(fn) ? { answer: is(...(w ? [0x21, 0x22] : [0x23, 0x24])), ok: is(w ? 0x21 : 0x23), timeout: 3000 } : null;
  },
  skipOnSend: (raw) => {
    if ((raw[0] & 0xf0) === 0xc0) return 'program change (it can load another system from disk)';
    if (!isOurs(raw)) return null;
    const fn = fnOf(raw);
    // the unit checks no length and no number: a damaged message can write outside its tables or stop it
    if (fn === null) return 'damaged message';
    return { 0x41: 'single change', 0x43: 'wave data', 0x45: 'list of multisounds', 0x46: 'program names', 0x42: 'answer', 0x21: 'answer', 0x22: 'answer', 0x23: 'answer', 0x24: 'answer' }[fn] ?? null;
  },
  // a file's messages are on the channel they were read on, may hold values the unit does not check, and need Play mode
  rewriteOnSend: (raw, ctx) => {
    switch (fnOf(raw)) {
      case 0x40: return [M.play(ctx), M.dump(ctx, soundOf(raw))];
      case 0x11: return [M.write(ctx, raw[5])];
      case 0x44: { const { number, data } = msOf(raw); return [M.play(ctx), M.mode(ctx), M.msDump(ctx, number, data)]; }
      default: return null;
    }
  },
  sendQuestion: (msgs) => {
    const p = msgs.filter(is(0x11)).map((b) => progName(b[5])), m = msgs.filter(isMs).map((b) => msLabel(b[5]));
    const what = [p.length ? `program${p.length > 1 ? 's' : ''} ${few(p)}` : '', m.length ? `the settings of multisound${m.length > 1 ? 's' : ''} ${few(m)}` : ''].filter(Boolean);
    return what.length ? `This replaces ${what.join(' and ')} of the ${name}.${m.length ? ' The samples they play must be in its memory.' : ''} Go on?` : null;
  },
  describe, libraryItems,
  objects: [program, multisound],
  requests: [{ label: NAMES, bytes: (ctx) => M.names(ctx) }, { label: LIST, bytes: (ctx) => M.list(ctx) }],
  fullDump: [
    { label: 'Play mode', bytes: (ctx) => [M.play(ctx), M.mode(ctx)], end: is(0x42), silentOk: true, timeout: 1500, seconds: 0.1 },
    { request: NAMES, names: true, expect: 1, accept: isNames, timeout: 2000, seconds: 0.2 },
    ...upTo(PROGRAMS).map((i) => ({ label: `Program ${progName(i)}`, entry: 'Programs', group: 'Programs', prog: i, expect: 1, accept: isDump, timeout: 2000, seconds: 0.1, bytes: (ctx) => M.request(ctx, i) })),
    { request: LIST, list: true, entry: 'Multisounds', group: 'Multisounds', separate: true, expect: 1, accept: isList, timeout: 2000, seconds: 0.2 },
    ...upTo(MULTISOUNDS).map((i) => ({ label: `Multisound ${msLabel(i)}`, entry: 'Multisounds', group: 'Multisounds', separate: true, ms: i, expect: 1, accept: (raw) => isMs(raw) && raw[5] === i, timeout: 2000, seconds: 0.3, bytes: (ctx) => M.multisound(ctx, i) })),
  ],
  // each program gets its name and the message that writes it, so the dump can be sent back; multisounds the unit does not count are left out
  afterFullDump: ({ results, ctx }) => {
    const found = (test) => results.map((r) => r.messages?.find(test)).find(Boolean);
    const n = found(isNames), l = found(isList), names = n ? namesOf(n) : null, count = l ? listOf(l).length : MULTISOUNDS;
    for (const r of results) {
      const { prog, ms, names: isNamesStep } = r.step || {}, m = r.messages?.find(isDump);
      if (prog !== undefined && m) { r.messages = [Uint8Array.from(M.dump(ctx, P.withName(soundOf(m), names?.[prog] ?? ''))), Uint8Array.from(M.write(ctx, prog))]; r.count = 2; }
      if (isNamesStep || (ms !== undefined && ms >= count)) { r.messages = []; r.count = 0; }
    }
  },
  midiNotes: [
    'Notes with velocity, pitch bend, after touch (channel pressure); controllers 1 (OSC MG), 2 (VCF MG), 7 volume, 64 damper, 122 local, 123 all notes off, 124 and 125 omni.',
    `The ${name} takes this editor's messages in Play mode only. The editor sets Play mode itself when you read, send, store or change a setting.`,
    `The ${name} sends no parameter changes. After a change on its panel, write the program there (page F01). Then click Edit on it here.`,
    `DDL-2 Time, DDL-2 Mod Invert and Unison Detune go as a whole program. The ${name} does not apply their single changes.`,
    `After Unison Voices, Assign Mode or a whole program the ${name} loses messages for a moment. The editor waits.`,
    'With PGMCHG on MODE1 or MODE2 (MIDI MODE, page F2), a program change loads another system from disk. This editor sends none.',
    `The ${name} loses its programs and multisounds at power-off. Keep them on disk with DISK UTILITY on the unit.`,
    'Channels, omni, local control and the program change mode are set on the unit only (MIDI MODE).',
  ],
  _test: { program, multisound, stateOf },
};
