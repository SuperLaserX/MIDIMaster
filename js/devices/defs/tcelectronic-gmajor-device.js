// The device of the TC Electronic G-Major and G-Major 2: page, reads, stores, backup and complete dump; see docs/devices/tcelectronic-gmajor.md.
import { partsDump } from '../generic/partsdump.js';
import { FACTORY, NAME, SIZE, USERS, equal, idOf, isRefusal, nameOf, range, setName } from './tcelectronic-gmajor-common.js';
import { MOD_GROUPS, SECTIONS } from './tcelectronic-gmajor-preset.js';

const flat = (msgs) => Uint8Array.from(msgs.flatMap((m) => Array.from(m)));
/** X: gmajorModel(), P: gmajorPreset(); UNIT: the name, OS: its version, MODEL: the model byte, BROADCAST: it listens to ID 127 too, NOTES: more lines for the MIDI notes. */
export function gmajorDevice(X, P, { UNIT, OS, MODEL, BROADCAST = false, NOTES = [] }) {
  const hex = MODEL.toString(16);
  const { parse, presetMessage, request } = X, EMPTY = '(empty)';
  const unit = { target: 0, undo: [] }; let session; const same = (ctx) => { if (ctx && ctx.loaded !== session) { session = ctx.loaded; unit.undo = []; } };
  const NO_ANSWER = `No answer. Connect both MIDI cables. On the ${UNIT}, compare the SysEx ID with the device ID here.`, placeText = (n) => (n > FACTORY ? `User ${n - FACTORY}` : n ? `Factory ${n}` : 'Edit buffer');

  // ------------------------------------------------------------------ reading
  /** Preset n: 1-100 factory, 101-200 user, 0 the edit buffer. null: this user place is empty. */
  async function readPreset(api, n) {
    same(api.ctx); const id = idOf(api.ctx), ok = (raw) => { if (isRefusal(raw, id)) return { empty: true }; const m = parse(raw); return m?.what === 'preset' && m.id === id && m.n === n ? m : null; };
    for (let k = 0; k < 2; k++) { let r; try { r = await api.g.client.request(request(id, n), { match: (_m, raw) => !!ok(raw), timeout: 1500 }); } catch (err) { if (err?.cancelled) throw err; continue; } const m = ok(r.raw ?? r); return m.empty ? null : m.data; } throw new Error(NO_ANSWER);
  }
  const whole = (ctx, d) => Object.assign([presetMessage(idOf(ctx), 0, d)], { sendKey: 'preset:edit' });
  async function open(api, n) { const d = await readPreset(api, n); if (!d) throw new Error(`${placeText(n)} is empty.`); for (const m of whole(api.ctx, d)) await api.g.client.send(m); return d; }

  // ------------------------------------------------------------------ storing, the backup, Put back
  /** What messages write into the memory: [{n, data}]. */
  const writes = (msgs) => [...new Map(msgs.map(parse).filter((m) => m?.what === 'preset' && m.n > FACTORY).map((m) => [m.n, { n: m.n, data: m.data }])).values()], textFor = (w) => (w.length === 1 ? placeText(w[0].n).toLowerCase() : `${w.length} user presets`);
  /** Before a write: read what it replaces, into the Branch Library and for "Put back". */
  async function beforeWrite(api, msgs) {
    const w = writes(msgs), undo = []; let empty = 0; if (!w.length) return true; for (const { n } of w) { const d = await readPreset(api, n); if (d) undo.push(presetMessage(idOf(api.ctx), n, d)); else empty++; } if (!undo.length) return true;
    if (api.g.host?.library?.put) { await api.g.host.library.put({ device: api.g.entry.id, name: `Before a store: ${textFor(w)}`, bytes: flat(undo), kind: 'sysex', notes: `${UNIT}, ${new Date().toLocaleString()}: what a store replaced. Send it to put it back.` }); api.g.emit?.('library'); }
    unit.undo.push({ msgs: undo, empty }); if (unit.undo.length > 20) unit.undo.shift(); return true;
  }
  /** Read back what was stored; what is different is stored once more. */
  async function afterSend(api, msgs) {
    const lost = [], unread = []; for (const q of writes(msgs)) { try { if (equal(await readPreset(api, q.n), q.data)) continue; await api.g.client.send(presetMessage(idOf(api.ctx), q.n, q.data)); if (!equal(await readPreset(api, q.n), q.data)) lost.push(placeText(q.n)); } catch (err) { if (err?.cancelled) throw err; unread.push(placeText(q.n)); break; } } return { lost, unread };
  }
  const putBack = {
    label: 'Put back', title: 'Undo the last store: write what it replaced', available: () => unit.undo.length > 0,
    run: async (api) => {
      const last = unit.undo.at(-1); if (!last || !(await api.confirm('Put back', `Write back what the last store replaced: ${textFor(writes(last.msgs))}?`, 'Put back'))) return false;
      for (const m of last.msgs) await api.g.client.send(m); unit.undo.splice(unit.undo.indexOf(last), 1); const r = await afterSend(api, last.msgs), bad = [...r.lost, ...r.unread];
      if (bad.length) api.toast(`Not put back: ${bad.join(', ')}.`, 'warn', 10000); else api.toast(`The last store is undone.${last.empty ? ' Places that were empty stay full.' : ''}`, 'good'); api.g.emit?.('refresh'); return true;
    },
  };
  const nameIn = (ctx, bank, i) => String(ctx?.names?.preset?.get?.(`${bank}:${i}`) || '').trim(), store = (i, ctx, d) => [presetMessage(idOf(ctx), FACTORY + i + 1, d)];

  // ------------------------------------------------------------------ the page
  const card = (group) => ({ group }), wide = (group) => ({ group, wide: true });
  const presetObject = {
    key: 'preset', page: 'Preset', icon: '◆', label: 'Preset', size: SIZE, init: () => X.initPreset(), params: P.presetParams, cols: 4, sections: SECTIONS, category: () => 'none', patchKinds: ['effect'], toCommon: P.toCommon, fromCommon: P.fromCommon,
    layout: [wide('Preset'), card('Compressor'), card('Noise gate'), wide('Equalizer'), wide('Filter and modulation'), wide('Pitch'), wide('Chorus and flanger'), wide('Delay'), wide('Reverb'), ...MOD_GROUPS.map(wide)],
    groupInfo: {
      Equalizer: { eq: { range: 12, qv: (_v, _k, t) => 1 / (2 * Math.sinh((Math.LN2 / 2) * Number.parseFloat(t))), bands: [1, 2, 3].map((n) => ({ type: 'peak', freq: `ng.band${n}frequency`, gain: `ng.band${n}gain`, q: `ng.band${n}width`, on: 'eq.on', label: `Band ${n}` })) } },
      [MOD_GROUPS[0]]: { note: 'A pedal or a MIDI controller moves these values. MOD 1 to MOD 4 on the unit choose which one.' },
    },
    sendParam: (_p, _v, d, ctx) => whole(ctx, d), name: nameOf, setName: setName, nameField: { length: NAME, get: (d) => nameOf(d), set: setName, help: 'Up to 20 characters', send: (d, ctx) => whole(ctx, d) },
    note: 'Changes play at once and are not stored. Store keeps them. After a change on the unit, press Get from device.', target: { label: 'Preset', title: 'The user preset for Send as a file', options: (ctx) => range(USERS).map((i) => { const t = nameIn(ctx, 1, i); return [i, `${i + 1}${t && t !== EMPTY ? ` ${t}` : ''}`]; }), value: () => unit.target, set: (v) => { unit.target = Number(v); } },
    fetch: async (api) => { const d = await readPreset(api, 0); if (!d) throw new Error(NO_ANSWER); return d; }, receive: (raw) => { const m = parse(raw); return m?.what === 'preset' && !m.n ? m.data : null; },
    toSyx: (d, ctx) => presetMessage(idOf(ctx), FACTORY + 1 + unit.target, d), fromSyx: (msgs) => msgs.map(parse).find((m) => m?.what === 'preset')?.data ?? null,
    sendAll: { label: 'Send', title: 'Send the whole preset: heard, not stored', memory: false, build: (d, ctx) => [presetMessage(idOf(ctx), 0, d)] }, actions: [putBack],
    slots: {
      label: 'Presets', banks: [[0, 'Factory 1-100'], [1, 'User 1-100']], count: () => USERS, slotLabel: (_b, i) => String(i + 1), name: nameOf, writable: (b) => b === 1, scanNote: () => 'It takes about 30 seconds. The sound does not change.',
      note: (b) => (b ? 'Edit opens a preset here and plays it.' : 'Edit opens a preset here and plays it. The unit cannot store factory presets.'),
      fetch: (api, b, i) => { if (b) unit.target = i; return open(api, b * FACTORY + i + 1); }, play: async (api, b, i) => { await open(api, b * FACTORY + i + 1); }, fetchName: async (api, b, i) => { const d = await readPreset(api, b * FACTORY + i + 1); return d ? nameOf(d) : EMPTY; },
      scanBank: async (api, b, onName, stop) => { for (const i of range(USERS)) { if (stop?.()) return; const d = await readPreset(api, b * FACTORY + i + 1); onName(i, d ? nameOf(d) : EMPTY); } },
      store: (_b, i, ctx, d) => store(i, ctx, d), stored: async (api, _b, i, d) => { const r = await afterSend(api, store(i, api.ctx, d)); if (r.unread.length) throw new Error('No answer.'); return !r.lost.length; },
      storeQuestion: (b, i, ctx, d) => { const was = nameIn(ctx, b, i); return `Store "${nameOf(d)}" as user preset ${i + 1}?${was === EMPTY ? ' The place is empty.' : ` It replaces ${was ? `"${was}"` : 'what is there'}.`}`; },
    },
  };

  // ------------------------------------------------------------------ files and the definition
  function describe(raw) { const m = parse(raw); if (!m) return null; return { ask: `${UNIT} request: ${placeText(m.n ?? 0).toLowerCase()}`, preset: `${UNIT} ${placeText(m.n ?? 0).toLowerCase()} "${m.data ? nameOf(m.data) : ''}"`, test: `${UNIT} factory test`, update: `${UNIT} update`, broken: `${UNIT}: damaged message` }[m.what] || `${UNIT} message ${m.op?.toString(16)}h`; }
  const libraryItems = (msgs) => msgs.map((raw, i) => { const m = parse(raw), bytes = [Uint8Array.from(raw)]; return m?.what === 'preset' ? { key: `p${m.n}-${i}`, label: placeText(m.n), name: nameOf(m.data), object: 'preset', data: m.data, msgs: bytes } : { key: `x${i}`, label: describe(raw) || 'Other message', name: '', object: null, msgs: bytes }; });
  const sendQuestion = (msgs) => { const w = writes(msgs); return w.length ? { title: 'Store', ok: 'Send', text: `This replaces ${textFor(w)}.`, more: 'The editor reads what is replaced first and keeps it in the Branch Library.' } : null; };
  /** The parts of a complete dump, each one a message of its own: the editor can read a part that did not come later (partsdump.js). */
  const dumpSpec = (g) => ({
    text: `${FACTORY} factory presets and all user presets. It takes about a minute. The sound does not change.`, name: 'Everything', what: 'all presets', notes: `${UNIT}: all presets. Send it to put the user presets back; the unit does not store factory presets.`,
    plan: () => range(FACTORY + USERS).map((k) => ({ label: placeText(k + 1), read: async () => { const d = await readPreset({ g, ctx: g.ctx }, k + 1), bank = +(k >= FACTORY); g.setSlotName?.('preset', bank, k % FACTORY, d ? nameOf(d) : EMPTY); return d && presetMessage(idOf(g.ctx), k + 1, d); } })),
  });
  const completeDump = (g) => partsDump(g, dumpSpec(g)), missingParts = (g, entry) => partsDump(g, dumpSpec(g), entry);
  const refused = (raw) => { const m = parse(raw); if (!m || m.what === 'ask') return null; if (m.what === 'preset') return m.n && m.n <= FACTORY ? 'factory preset(s), which the unit does not store' : null; return { broken: 'message(s) that are damaged', test: 'message(s) of the factory test', update: 'message(s) of an update' }[m.what] ?? 'message(s) of an unknown kind'; };
  /** The ID of the unit goes into messages of files. */
  function rewriteOnSend(raw, ctx) { const m = parse(raw); return m?.what === 'preset' && ctx && m.id !== idOf(ctx) ? [presetMessage(idOf(ctx), m.n, m.data)] : null; }
  const gapAfter = (b) => { const m = b[0] === 0xf0 ? parse(b) : null; return m?.what === 'preset' ? (m.n ? 250 : 40) : 0; };

  const M = { UNIT, EMPTY, unit, dumpSpec, readPreset, writes, beforeWrite, afterSend, putBack, whole, rewriteOnSend, refused, describe, libraryItems, sendQuestion, gapAfter, presetObject };
  const def = {
    unitSetup: [
      { name: 'MIDI cables', value: 'Both, IN and OUT', where: 'On the back', need: 'reading.', required: true },
      { name: 'SysEx ID', value: 'The device ID of this page', where: 'MIDI/Util menu, SysEx ID', need: 'everything.', required: true, more: `It is 0 when the unit is new. The unit ignores messages with another ID${BROADCAST ? '' : ', also 127'}.` },
    ],
    coverage: `Edits every value of a preset: compressor, noise gate, equalizer, filter and modulation, pitch, chorus and flanger, delay, reverb, routing, relays and the modifiers. A change plays at once. Reads all 200 presets, stores the user presets and loads files. The system settings have no MIDI messages: set them on the unit. OS ${OS}. Checked with the unit's own OS in an emulator, not on hardware.`,
    sysex: { manufacturer: [0x00, 0x20, 0x1f], model: MODEL, deviceIdDefault: 0 }, keyboard: false, controllers: false, panic: false, minGap: 2, gapAfter, describe, recognise: X.isOurs, isOwn: X.isOurs, isRequest: (raw) => parse(raw)?.what === 'ask',
    missingParts, completeDump, completeDumpTitle: 'Read all presets and save them in the Branch Library', skipOnSend: refused, rewriteOnSend, simulate: X.simulate, libraryItems, sendQuestion, beforeWrite, afterSend, objects: [presetObject],
    midiNotes: [
      `SysEx F0 00 20 1F <SysEx ID> ${hex} <type> <data> F7. Request 45 <number low> <number high>: 0 = edit buffer, 1-100 factory, 101-200 user. The answer is type 20. For an empty place it is F0 7E <ID> 7E 00 F7.`,
      'Type 20: number, 20 characters, 146 words of 24 bits as four bytes of seven bits (the low ones first), sum. Number 0 is heard at once, 101-200 store at once. The unit does not answer.',
      'The bulk dump of the unit sends all user presets in the same form.',
      'There is no message for one value and none for the system settings. The unit ignores notes.',
      'Program changes load presets by the program bank and map of the unit. Controllers work as set there; from the factory CC 80 is tap tempo, 81 the tuner, 82 the delay and 83 the reverb on or off.',
      ...NOTES,
    ],
  };
  return { M, def };
}
