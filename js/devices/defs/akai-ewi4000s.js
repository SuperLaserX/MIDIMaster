// Akai EWI4000s (OS 2.4 and 2.3): the electronic wind instrument with its own virtual analog synthesizer. Its bytes and messages:
// -data.js; its controls: -params.js; docs/devices/akai-ewi4000s.md. It has MIDI sockets only.

import { ask, inTurn, same } from './black-corporation-kx.js';
import * as D from './akai-ewi4000s-data.js';
import * as P from './akai-ewi4000s-params.js';
import { toCommon, fromCommon } from './akai-ewi4000s-translate.js';
import { simulate } from './akai-ewi4000s-sim.js';

const { S } = D, ch = (ctx) => ctx?.channel ?? 0, NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const NO_ANSWER = 'The EWI4000s did not answer. Check the cables in both directions, and that it is switched on.';
const get = async (g, msg, kinds, more = () => true) => {
  try { return await ask(g, msg, (raw) => { const m = D.parse(raw); return m && kinds.includes(m.kind) && more(m) ? m : null; }, 2000); } catch (err) { if (err?.cancelled) throw err; throw new Error(NO_ANSWER); }
};
const whole = (d) => { if (!D.isSound(d)) throw new Error('This sound has another format than OS 2.3 and 2.4 use. The editor cannot show it.'); return d; };
const program = (n, ctx) => [0xc0 | ch(ctx), n];

// ------------------------------------------------------------------ another program chosen on the unit
const heard = { g: null, off: null };
function follow(g) {
  if (heard.g === g) return;
  heard.off?.(); Object.assign(heard, { g, off: null });
  if (!g.transport?.on) return;
  heard.off = g.transport.on('midi', (raw) => { if ((raw[0] & 0xf0) === 0xc0 && !g.client?.hold && raw[1] < D.SOUNDS) g.toast?.(`The EWI4000s plays program ${D.shown(raw[1])}. Press Get from device.`, 'info', 4000); });
}

// ------------------------------------------------------------------ sound
const readPlaying = async (g) => { const m = await get(g, D.askBuffer(), ['buffer', 'no sound']); if (m.kind === 'no sound') throw new Error('The EWI4000s has no sound loaded. Select a program first.'); return whole(m.data); };
const readStored = async (g, n) => { const m = await get(g, D.askStored(n), ['stored', 'empty'], (x) => x.n === n); return m.kind === 'empty' ? null : m.data; };

// what a store replaces: all sounds once into the Branch Library, and the last 20 stores for "Put back"
const kept = new WeakMap(), keptOf = (ctx) => { const k = ctx.data; if (!kept.has(k)) kept.set(k, { saved: false, undo: [] }); return kept.get(k); };
const storesOf = (msgs) => new Map(msgs.map((raw) => D.parse(raw)).filter((m) => m?.kind === 'stored').map((m) => [m.n, m.data]));
async function saveAll(g) {
  const out = [];
  for (let n = 0; n < D.SOUNDS; n++) { const d = await readStored(g, n); if (d) out.push(...D.message(D.CMD.stored, n, ...d)); g.setSlotName?.('sound', 0, n, d ? D.name(d) || '(no name)' : '(empty)'); }
  if (out.length && g.host?.library?.put) { await g.host.library.put({ device: g.entry.id, name: 'Backup of all programs before a store', bytes: Uint8Array.from(out), kind: 'sysex', notes: `EWI4000s, ${new Date().toLocaleString()}. Send it to put everything back.` }); g.emit?.('library'); }
}
async function beforeWrite(api, msgs) {
  const w = storesOf(msgs), { g } = api, k = keptOf(api.ctx); if (!w.size) return true;
  if (!k.saved) { api.toast?.('Saving the 100 programs first. It takes about 10 seconds.', 'info', 10000); await saveAll(g); k.saved = true; }
  const was = []; for (const n of w.keys()) was.push([n, await readStored(g, n)]);
  k.undo.push(was); if (k.undo.length > 20) k.undo.shift(); return true;
}
/** Reads back what was stored. */
async function afterSend(api, msgs) {
  const lost = [], unread = [];
  for (const [n, d] of storesOf(msgs)) { try { if (!same(await readStored(api.g, n), d)) lost.push(`program ${D.shown(n)}`); } catch (err) { if (err?.cancelled) throw err; unread.push(`program ${D.shown(n)}`); } }
  return { lost, unread };
}
const putBack = {
  label: 'Put back', title: 'Undo the last store: write what it replaced', needs: 'reply', available: (g) => !!g.ctx?.data && keptOf(g.ctx).undo.length > 0,
  run: async (api) => {
    const { undo } = keptOf(api.ctx), last = undo.at(-1); if (!last || !(await api.confirm('Put back', 'Write what the last store replaced back into the unit?', 'Put back'))) return false;
    const out = last.filter(([, d]) => d).map(([n, d]) => D.storeMessage(n, d)), empty = last.length - out.length;
    for (const m of out) await api.g.client.send(m);
    const back = await afterSend(api, out), bad = [...back.lost, ...back.unread]; if (bad.length) { api.toast(`Not put back: ${bad.join(', ')}. Try again.`, 'bad', 10000); return true; }
    undo.splice(undo.indexOf(last), 1);
    api.toast(empty ? `The last store is undone, except ${empty} program${empty > 1 ? 's' : ''} that had no sound: the unit cannot delete.` : 'The last store is undone. Select the program again to hear it.', 'good', 6000); api.g.emit?.('refresh'); return true;
  },
};
const sound = {
  key: 'sound', page: 'Sound', icon: '◆', label: 'Sound', size: D.SOUND_SIZE, init: () => D.initSound(), params: P.SOUND, sections: P.SECTIONS, layout: P.LAYOUT, cols: 3, needs: 'cc',
  name: D.name, nameField: { length: D.NAME_LENGTH, get: D.name, set: (d, t) => D.setName(d, t), send: (d) => D.bufferMessage(d), help: 'The unit shows only the program number; the name goes with the sound.' },
  note: 'Changes play at once and are not stored. Selecting another program loses them.',
  fetch: ({ g }) => readPlaying(g),
  sendParam: (p, _v, d, ctx) => D.nrpn(ch(ctx), ...p.nrpn, d[p.offset]),
  sendAll: { label: 'Send to the sound playing', title: 'The whole sound; nothing is stored', needs: 'sysex', memory: false, build: (d) => D.bufferMessage(d) },
  toSyx: (d) => D.bufferMessage(d),
  fromSyx: (msgs) => soundsIn(msgs)[0]?.data ?? null,
  actions: [{ label: 'Init', title: 'One sawtooth, no effects, into the sound playing', needs: 'sysex', run: (api) => { const d = D.initSound(); api.setData(d); api.send(D.bufferMessage(d)); } }, putBack],
  slots: {
    label: 'Programs', banks: [[0, 'Programs']], count: D.SOUNDS, slotLabel: (_b, i) => D.shown(i), needs: 'reply', recallNeeds: 'pc', storeNeeds: 'reply', writable: () => true,
    note: () => 'Numbered as on the display: 01 to 99, then 00.',
    recall: (_b, i, ctx) => program(i, ctx),
    fetch: async ({ g, ctx }, _b, i) => { const d = await readStored(g, i); if (!d) throw new Error(`Program ${D.shown(i)} is empty.`); whole(d); await inTurn(g, [program(i, ctx)]); return d; },
    fetchName: async ({ g }, _b, i) => { const d = await readStored(g, i); return d ? D.name(d) || '(no name)' : '(empty)'; },
    store: (_b, i, _ctx, d) => D.storeMessage(i, d),
    stored: async ({ g }, _b, i, d) => same(await readStored(g, i), D.safe(d)),
  },
  generator: { exclude: (p) => p.group === 'Levels' || p.group === 'Pitch bend and keys' || p.group === 'Bite' },
  toCommon, fromCommon,
};

// ------------------------------------------------------------------ settings
const OWN = P.SETTINGS_PARAMS.map((p) => p.offset).filter((n, i, all) => all.indexOf(n) === i);
/** One setting as NRPN; the transposition is taken over when it is switched on. */
function settingMessages(d, n, channel) {
  const out = (k) => { const o = D.settingOut(d, k); return o ? D.nrpn(channel, 120, ...o) : []; };
  return n === S.transpose ? [...out(n), ...out(S.transposeOn)] : out(n);
}
const allSettings = (d, ctx) => OWN.filter((n) => n !== S.channel).flatMap((n) => settingMessages(d, n, ch(ctx)));
const readSettings = async (g) => {
  const d = D.settingsIn((await get(g, D.askSettings(), ['settings'])).page);
  if (!d) throw new Error('These settings are not from OS 2.3 or 2.4. The editor cannot read them.');
  return d;
};
/** The unit writes its settings when the program changes: to the next one and back, then the sound that played. */
async function keep(api) {
  const { g, ctx } = api, want = Uint8Array.from(api.data), before = await readSettings(g);
  if (before[D.VERSION_AT] !== want[D.VERSION_AT]) throw new Error('Read the settings first: they are of another OS version.');
  const sound_ = await get(g, D.askBuffer(), ['buffer', 'no sound']), at = before[S.program] < D.SOUNDS ? before[S.program] : 0;
  const now = { ...ctx, channel: want[S.channel] - 1 };
  const on = new Set([before[S.channel] - 1, ch(ctx)]); // the channel it kept, and the one the editor plays on (when it was changed since)
  await inTurn(g, [...[...on].flatMap((channel) => [...allSettings(want, { channel }), ...settingMessages(want, S.channel, channel)]), ...settingMessages(want, S.channel, ch(now)), program((at + 1) % D.SOUNDS, now), program(at, now)]);
  if (sound_.kind === 'buffer') await inTurn(g, [D.message(D.CMD.buffer, 0, ...sound_.data)]);
  const after = await readSettings(g), wrong = OWN.filter((n) => D.settingOut(want, n)?.[1] !== D.settingOut(after, n)?.[1]); // as this OS keeps them
  if (wrong.length) throw new Error(`${wrong.length} settings were not kept. Select the MIDI channel of the unit in the editor and try again.`);
  api.setData(after);
  api.toast(now.channel === ch(ctx) ? 'The settings are kept.' : `The settings are kept. Select MIDI channel ${now.channel + 1} in the editor now.`, 'good', 6000);
}
const settings = {
  key: 'settings', page: 'Settings', icon: '⚙', label: 'Settings', size: D.SETTINGS_SIZE, init: D.initSettings, params: P.SETTINGS_PARAMS, layout: P.SETTINGS_LAYOUT, cols: 3, name: () => '', needs: 'cc', mainlib: false,
  groupInfo: {
    'Programs (PC)': { note: 'Finger a note, press PROGRAM and blow: the unit selects the program of that note.' },
    'Breath sends (bS)': { note: 'With Velocity on, the first breath of a note sets it.' },
  },
  note: 'Changes act at once. Press Keep on the unit to hold them without power. In brackets: the names on the display.',
  fetch: ({ g }) => readSettings(g),
  sendParam: (p, _v, d, ctx) => settingMessages(d, p.setting, ch(ctx)),
  sendAll: { label: 'Send', title: 'Every setting except the MIDI channel; press Keep afterwards', needs: 'cc', memory: false, build: allSettings },
  toSyx: (d) => D.settingsMessage(d), fromSyx: (msgs) => { for (const r of msgs) { const m = D.parse(r), d = m?.kind === 'settings' && D.settingsIn(m.page); if (d) return d; } return null; },
  actions: [{ label: 'Keep on the unit', title: 'Sends the settings, selects the next program and comes back: the unit stores them then. The sound that plays is put back', needs: 'reply', run: keep }],
};

// ------------------------------------------------------------------ the program of each key
const keyName = (i) => `${NOTES[i % 12]}${Math.floor((i + D.FIRST_KEY) / 12) - 1}`;
const octave = (n) => `${keyName(12 * n)} to ${keyName(12 * n + 11)}`;
const keyParams = Array.from({ length: D.KEYS }, (_, i) => ({ key: `key${i}`, label: keyName(i), offset: i, min: 0, max: 127, group: octave(Math.floor(i / 12)), control: 'number', readOnly: true, format: (v) => (v < D.SOUNDS ? D.shown(v) : 'none') }));
const keys = {
  key: 'keys', page: 'Key programs', icon: '♪', label: 'Key programs', size: D.KEYS, init: () => new Uint8Array(D.KEYS).fill(127), params: keyParams, layout: Array.from({ length: 7 }, (_, i) => ({ group: octave(i) })), cols: 2, name: () => '', needs: 'reply', mainlib: false, notLive: true,
  note: 'The program that each note selects. Read only: this OS stores wrong programs and stops answering when it gets this table. Set it on the unit: PROGRAM button, finger the note, select the number.',
  groupInfo: Object.fromEntries(Array.from({ length: 7 }, (_, i) => [octave(i), { keyTable: false, ...(i ? {} : { note: 'With "Each octave its own" off, these 12 count for every octave.' }) }])), // (a key table asks to type)
  fetch: async ({ g }) => (await get(g, D.askKeys(), ['keys'])).data,
};

// ------------------------------------------------------------------ files and dumps
function soundsIn(msgs) {
  return msgs.flatMap((raw) => { const m = D.parse(raw); return (m?.kind === 'stored' || m?.kind === 'buffer') && D.isSound(m.data) ? [{ n: m.n, data: m.data, raw }] : []; });
}
const libraryItems = (msgs) => msgs.flatMap((raw, k) => {
  const m = D.parse(raw), [s] = soundsIn([raw]);
  if (s) return [{ key: `s${k}`, label: s.n === undefined ? 'Sound playing' : `Program ${D.shown(s.n)}`, name: D.name(s.data), object: 'sound', data: s.data, msgs: [raw] }];
  const d = m?.kind === 'settings' ? D.settingsIn(m.page) : null;
  if (d) return [{ key: `g${k}`, label: 'Settings', name: '', object: 'settings', data: d, msgs: [raw] }];
  return m?.kind === 'keys' ? [{ key: `k${k}`, label: 'Key programs', name: '', object: 'keys', data: m.data, msgs: [raw] }] : [];
});
const fullDump = [
  ...Array.from({ length: D.SOUNDS }, (_, i) => ({ entry: 'Programs', group: 'Programs', label: `Program ${D.shown(i)}`, bytes: () => D.askStored(i), expect: 1, timeout: 1500, quiet: 100, seconds: 0.09, retry: 1, accept: (raw) => { const m = D.parse(raw); return !!m && m.n === i && (m.kind === 'stored' || m.kind === 'empty'); } })),
  { entry: 'Settings', group: 'Settings', label: 'Settings', bytes: () => D.askSettings(), expect: 1, timeout: 1500, quiet: 100, seconds: 0.1, accept: (raw) => D.parse(raw)?.kind === 'settings' },
  { entry: 'Settings', group: 'Settings', label: 'Key programs', bytes: () => D.askKeys(), expect: 1, timeout: 1500, quiet: 100, seconds: 0.04, accept: (raw) => D.parse(raw)?.kind === 'keys' },
];

const TEXT = { stored: (m) => `program ${D.shown(m.n)}`, empty: (m) => `program ${D.shown(m.n)}, empty`, buffer: () => 'the sound playing', 'no sound': () => 'no sound is loaded', keys: () => 'key programs', settings: () => 'settings', play: (m) => `play program ${D.shown(m.n)}`,
  ask: (m) => `request for ${{ stored: `program ${m.n < D.SOUNDS ? D.shown(m.n) : m.n}`, buffer: 'the sound playing', keys: 'the key programs', settings: 'the settings' }[m.what]}` };
const isOwn = (raw) => !!raw && D.HEAD.every((x, i) => raw[i] === x);
const DATA = new Set(['stored', 'buffer', 'keys', 'settings']);
export default {
  simulate,
  credits: { text: 'The names of many values follow EWItool, a free editor by S. Merrony. We used it for reference and checking only; no code was copied. Thanks to its author.' },
  coverage: 'Edits every value of a sound, live, and the settings of the SETUP and LEVEL menus. Reads and stores its 100 programs, and reads the programs of the keys. Checked with its own OS 2.4 and 2.3 in an emulator, not yet on hardware.',
  sysex: { manufacturer: [0x47], deviceIdDefault: 0 }, deviceId: false, identity: { family: [0x64, 0x00], model: [0x00, 0x00] },
  // a stored sound is written to the flash; a program change writes the settings and reads a sound
  gapAfter: (b) => { if ((b[0] & 0xf0) === 0xc0) return 250; const m = D.parse(b); return m?.kind === 'stored' ? 150 : m?.kind === 'buffer' || m?.kind === 'play' ? 60 : 0; },
  link: () => ({ key: 'din', label: 'MIDI', can: ['sysex', 'cc', 'pc', 'notes', 'reply'], gap: 2, note: 'Everything works here. Reading needs a cable from its MIDI OUT.' }),
  unitSetup: [
    { name: 'MIDI channel (CH)', value: 'the one you choose above', where: 'Hold SETUP, HOLD or OCT to CH, release SETUP', need: 'live changes and Play.', more: 'Channel 1 from the factory. Whole sounds go over every channel.' },
    { name: 'OS', value: '2.3 or 2.4', where: 'Version, in the Requests of the MIDI console', need: 'everything in this editor.' },
  ],
  status: (g) => { follow(g); return []; },
  isOwn, describe: (raw) => { const m = D.parse(raw); return m ? `EWI4000s ${TEXT[m.kind](m)}` : isOwn(raw) ? 'EWI4000s message' : null; },
  recognise: (raw) => { const m = D.parse(raw); return !!m && DATA.has(m.kind) && (!['stored', 'buffer'].includes(m.kind) || D.isSound(m.data)); },
  isRequest: (raw) => D.parse(raw)?.kind === 'ask',
  skipOnSend: (raw) => (D.maySend(raw) ? null : D.parse(raw)?.kind === 'settings' ? 'the settings go from their own page' : D.parse(raw)?.kind === 'keys' ? 'the unit cannot take this table' : 'not a sound of the EWI4000s'),
  prefer: (msgs) => (msgs.some((m) => D.parse(m)) ? 2 : 0.5),
  deviceIds: ['akai-ewi4000s'],
  libraryItems, sendItems: true, beforeWrite, afterSend, objects: [sound, settings, keys], fullDump,
  requests: [{ label: 'Version', bytes: () => [0xf0, 0x7e, 0x7f, 6, 1, 0xf7], needs: 'reply' }, { label: 'The sound playing', bytes: () => D.askBuffer(), needs: 'reply' }, { label: 'Settings', bytes: () => D.askSettings(), needs: 'reply' }],
  midiNotes: [
    'A program: F0 47 64 7F 40 nn F7 asks, F0 47 64 7F 00 nn <199 bytes> F7 answers and stores.',
    'One value of the sound playing: NRPN, group in CC 99, number in CC 98, value in CC 6. Group 120 holds the settings.',
  ],
};
export const _test = { keep, allSettings, settingMessages, OWN, heard, beforeWrite, afterSend, putBack, keptOf };
