// The device of the TC Electronic floor units (Nova System, G-Natural): pages, reads, stores, backup and complete dump; see docs/devices/tcelectronic-novasystem.md.
import { partsDump } from '../generic/partsdump.js';
import { FACTORY, NAME, equal, idOf, isRefusal, nameOf, range, setName, setWordAt, wordAt } from './tcelectronic-floor-common.js';

const flat = (msgs) => Uint8Array.from(msgs.flatMap((m) => Array.from(m)));
/**
 * X: floorModel(), P: floorPreset(). UNIT: the name, OS: its version, LAYOUT: the cards of the preset page, INFO: groupInfo, SETUP and NOTES: more lines for the Connect page and the MIDI notes.
 * SETTINGS: {params, sections, layout, info, own: words that belong to the unit itself (calibration, state), settle(d, now): what else follows from the unit, late(old, new): names of changed settings that work after the unit is off and on, saved: when the unit has saved them}. ID_WHERE: the menu with the SysEx ID.
 */
export function floorDevice(X, P, { UNIT, OS, LAYOUT, INFO, SETUP, NOTES, SETTINGS, ID_WHERE = 'MENU, MIDI setup' }) {
  const hex = X.MODEL.toString(16), { USERS, PLACES, placeName, parse, presetMessage, systemMessage, request, systemRequest } = X, EMPTY = '(empty)', unit = { target: 0, undo: [], system: null }; let session;
  const same = (ctx) => { if (ctx && ctx.loaded !== session) { session = ctx.loaded; unit.undo = []; unit.system = null; } };
  const NO_ANSWER = `No answer. Connect both MIDI cables. On the ${UNIT}, compare the SysEx ID with the device ID here.`, placeText = (n) => (n ? `${n > FACTORY ? 'User' : 'Factory'} ${placeName(n)}` : 'Edit buffer');

  // ------------------------------------------------------------------ reading
  /** The message that ok() takes, asked for twice. */
  async function asked(api, msg, ok) { for (let k = 0; k < 2; k++) { try { const r = await api.g.client.request(msg, { match: (_m, raw) => !!ok(raw), timeout: 1500 }); return ok(r.raw ?? r); } catch (err) { if (err?.cancelled) throw err; } } throw new Error(NO_ANSWER); }
  /** Preset n: 1-30 factory, then the user places, 0 the edit buffer. null: this user place is empty. */
  async function readPreset(api, n) { same(api.ctx); const id = idOf(api.ctx), m = await asked(api, request(id, n), (raw) => { if (isRefusal(raw, id)) return { empty: true }; const r = parse(raw); return r?.what === 'preset' && r.id === id && r.n === n ? r : null; }); return m.empty ? null : m.data; }
  async function readSystem(api) { same(api.ctx); const id = idOf(api.ctx), m = await asked(api, systemRequest(id), (raw) => { const r = parse(raw); return r?.what === 'system' && r.id === id ? r : null; }); unit.system = m.data; return Uint8Array.from(m.data); }
  /** Settings for this unit: what belongs to the unit itself (calibration, the preset in use) stays as it is there. */
  const forUnit = (d, now) => { const out = Uint8Array.from(d); for (const i of SETTINGS.own) setWordAt(out, 3 * i, wordAt(now, 3 * i)); return SETTINGS.settle(out, now); };
  /** The tempo that the unit uses for all presets, 0: each has its own, or the settings are not read. */
  const oneTempo = () => (unit.system ? X.SETTINGS.tap(unit.system) : 0);
  const whole = (ctx, d) => Object.assign([presetMessage(idOf(ctx), 0, d)], { sendKey: 'preset:edit' });
  /** Opens a preset here and in the edit buffer; the unit changes linked values itself, so the editor does too. */
  async function open(api, n) { const d = await readPreset(api, n); if (!d) throw new Error(`${placeText(n)} is empty.`); for (const m of whole(api.ctx, d)) await api.g.client.send(m); return X.fit(Uint8Array.from(d), oneTempo()); }

  // ------------------------------------------------------------------ storing, the backup, Put back
  /** What messages write into the memory: [{n, data}], n null: the settings. */
  const writes = (msgs) => [...new Map(msgs.map(parse).filter((m) => (m?.what === 'preset' && m.n > FACTORY) || m?.what === 'system').map((m) => [m.n ?? null, { n: m.n ?? null, data: m.data }])).values()];
  const textFor = (w) => { const p = w.filter((x) => x.n !== null); return [p.length === 1 ? `user preset ${placeName(p[0].n)}` : p.length ? `${p.length} user presets` : '', p.length < w.length ? 'the settings and the program maps' : ''].filter(Boolean).join(' and '); };
  /** Before a write: read what it replaces, into the Branch Library and for "Put back". Settings get what belongs to this unit (in msgs, before they go). */
  async function beforeWrite(api, msgs) {
    const w = writes(msgs), undo = [], id = idOf(api.ctx); let empty = 0; if (!w.length) return true;
    for (const { n } of w) { if (n === null) { const now = await readSystem(api); undo.push(systemMessage(id, now)); msgs.forEach((raw, i) => { const m = parse(raw); if (m?.what === 'system') msgs[i] = systemMessage(id, forUnit(m.data, now)); }); } else { const d = await readPreset(api, n); if (d) undo.push(presetMessage(id, n, d)); else empty++; } }
    if (!undo.length) return true; if (api.g.host?.library?.put) { await api.g.host.library.put({ device: api.g.entry.id, name: `Before a store: ${textFor(w)}`, bytes: flat(undo), kind: 'sysex', notes: `${UNIT}, ${new Date().toLocaleString()}: what a store replaced. Send it to put it back.` }); api.g.emit?.('library'); }
    unit.undo.push({ msgs: undo, empty }); if (unit.undo.length > 20) unit.undo.shift(); return true;
  }
  const readBack = async (api, n) => (n === null ? readSystem(api) : readPreset(api, n)), nameFor = (n) => (n === null ? 'Settings' : placeText(n)), again = (id, q) => (q.n === null ? systemMessage(id, q.data) : presetMessage(id, q.n, q.data));
  const kept = (a, q) => (q.n === null ? !!a && equal(forUnit(a, q.data), forUnit(q.data, q.data)) : equal(a, q.data));
  /** Read back what was stored; what is different is stored once more. */
  async function afterSend(api, msgs) {
    const lost = [], unread = []; for (const q of writes(msgs)) { try { if (kept(await readBack(api, q.n), q)) continue; await api.g.client.send(again(idOf(api.ctx), q)); if (!kept(await readBack(api, q.n), q)) lost.push(nameFor(q.n)); } catch (err) { if (err?.cancelled) throw err; unread.push(nameFor(q.n)); break; } } return { lost, unread };
  }
  const putBack = {
    label: 'Put back', title: 'Undo the last store: write what it replaced', available: () => unit.undo.length > 0,
    run: async (api) => {
      const last = unit.undo.at(-1); if (!last || !(await api.confirm('Put back', `Write back what the last store replaced: ${textFor(writes(last.msgs))}?`, 'Put back'))) return false;
      for (const m of last.msgs) await api.g.client.send(m); unit.undo.splice(unit.undo.indexOf(last), 1); const r = await afterSend(api, last.msgs), bad = [...r.lost, ...r.unread];
      if (bad.length) api.toast(`Not put back: ${bad.join(', ')}.`, 'warn', 10000); else api.toast(`The last store is undone.${last.empty ? ' Places that were empty stay full.' : ''}`, 'good'); api.g.emit?.('refresh'); return true;
    },
  };
  const nameIn = (ctx, bank, i) => String(ctx?.names?.preset?.get?.(`${bank}:${i}`) || '').trim(), store = (i, ctx, d) => [presetMessage(idOf(ctx), FACTORY + i + 1, d)], place = (b, i) => b * FACTORY + i + 1, count = (b) => (b ? USERS : FACTORY);

  // ------------------------------------------------------------------ the pages
  const presetObject = {
    key: 'preset', page: 'Preset', icon: '◆', label: 'Preset', size: X.SIZE, init: () => X.initPreset(), params: P.presetParams, cols: 4, sections: P.SECTIONS, category: () => 'none', patchKinds: ['effect'], toCommon: P.toCommon, fromCommon: P.fromCommon, layout: LAYOUT, groupInfo: INFO,
    sendParam: (_p, _v, d, ctx) => whole(ctx, d), name: nameOf, setName, nameField: { length: NAME, get: (d) => nameOf(d), set: setName, help: 'Up to 20 characters', send: (d, ctx) => whole(ctx, d) },
    warning: (ctx) => { same(ctx); return oneTempo() ? 'The unit uses its own tempo for all presets: Tempo from on the Settings page is Tap. It sets the times and speeds that have a note length.' : null; },
    note: 'Changes play at once and are not stored. Store keeps them. After a change on the unit, press Get from device.', target: { label: 'Preset', title: 'The user preset for Send as a file', options: (ctx) => range(USERS).map((i) => { const t = nameIn(ctx, 1, i); return [i, `${placeName(FACTORY + i + 1)}${t && t !== EMPTY ? ` ${t}` : ''}`]; }), value: () => unit.target, set: (v) => { unit.target = Number(v); } },
    fetch: async (api) => { const d = await readPreset(api, 0); if (!d) throw new Error(NO_ANSWER); return d; }, receive: (raw) => { const m = parse(raw); return m?.what === 'preset' && !m.n ? m.data : null; },
    toSyx: (d, ctx) => presetMessage(idOf(ctx), FACTORY + 1 + unit.target, d), fromSyx: (msgs) => msgs.map(parse).find((m) => m?.what === 'preset')?.data ?? null,
    sendAll: { label: 'Send', title: 'Send the whole preset: heard, not stored', memory: false, build: (d, ctx) => [presetMessage(idOf(ctx), 0, d)] }, actions: [putBack],
    slots: {
      label: 'Presets', banks: [[0, 'Factory'], [1, 'User']], count, slotLabel: (b, i) => placeName(place(b, i)), name: nameOf, writable: (b) => b === 1, scanNote: () => 'It takes about 20 seconds. The sound does not change.',
      note: (b) => (b ? 'Edit opens a preset here and plays it.' : 'Edit opens a preset here and plays it. The unit cannot store factory presets.'),
      fetch: (api, b, i) => { if (b) unit.target = i; return open(api, place(b, i)); }, play: async (api, b, i) => { await open(api, place(b, i)); }, fetchName: async (api, b, i) => { const d = await readPreset(api, place(b, i)); return d ? nameOf(d) : EMPTY; },
      scanBank: async (api, b, onName, stop) => { for (const i of range(count(b))) { if (stop?.()) return; const d = await readPreset(api, place(b, i)); onName(i, d ? nameOf(d) : EMPTY); } },
      store: (_b, i, ctx, d) => store(i, ctx, d), stored: async (api, _b, i, d) => { const r = await afterSend(api, store(i, api.ctx, d)); if (r.unread.length) throw new Error('No answer.'); return !r.lost.length; },
      storeQuestion: (b, i, ctx, d) => { const was = nameIn(ctx, b, i); return `Store "${nameOf(d)}" as user preset ${placeName(place(1, i))}?${was === EMPTY ? ' The place is empty.' : ` It replaces ${was ? `"${was}"` : 'what is there'}.`}`; },
    },
  };
  async function sendSettings(api) {
    same(api.ctx); if (!unit.system) { api.toast('Read the settings first (Get from device), so that you change only what you want.', 'warn', 8000); return false; }
    const old = unit.system, d = forUnit(api.data, old); if (equal(d, old)) { api.toast('Nothing is different from the unit.', 'info'); return true; } const late = SETTINGS.late(old, d), after = [late.length ? `Switch the ${UNIT} off and on: ${late.join(', ')} change${late.length === 1 ? 's' : ''} only then.` : '', SETTINGS.saved].filter(Boolean).join(' ');
    if (!(await api.confirm('Send the settings', `Write the settings and the program maps into the ${UNIT}? The presets stay as they are.${after ? ` ${after}` : ''}`, 'Send'))) return false;
    const msgs = [systemMessage(idOf(api.ctx), d)], sound = await readPreset(api, 0); if (!(await beforeWrite(api, msgs))) return false; await api.g.client.send(msgs[0]); /* the unit uses new levels, the mute, the tuner and the speaker simulation from the next preset that arrives */ if (sound) for (const m of whole(api.ctx, sound)) await api.g.client.send(m); const r = await afterSend(api, msgs); if (r.lost.length || r.unread.length) { api.toast('The unit did not take the settings.', 'warn', 8000); return false; } api.toast(`Settings sent. ${after}`.trim(), 'good', after ? 12000 : 4000); api.g.emit?.('refresh'); return true;
  }
  const settingsObject = {
    key: 'settings', page: 'Settings', icon: '⚙', label: 'Settings', size: X.SETTINGS.init().length, notLive: true, mainlib: false, generator: false, fetchOnOpen: false, autoLoad: false, namesFrom: ['preset'], init: () => X.SETTINGS.init(), params: SETTINGS.params, cols: 4, sections: SETTINGS.sections, layout: SETTINGS.layout, groupInfo: SETTINGS.info,
    note: 'Changes stay here until you send them.', warning: (ctx) => { same(ctx); return unit.system ? null : 'These are not the settings of your unit yet. Press Get from device.'; }, fetch: readSystem,
    toSyx: (d, ctx) => systemMessage(idOf(ctx), Uint8Array.from(d)), fromSyx: (msgs) => msgs.map(parse).find((m) => m?.what === 'system')?.data ?? null, actions: [{ label: `Send to the ${UNIT}`, sends: true, title: 'Write the settings and the program maps', run: sendSettings }, putBack],
  };

  // ------------------------------------------------------------------ files and the definition
  function describe(raw) { const m = parse(raw); if (!m) return null; return { ask: `${UNIT} request: ${placeText(m.n ?? 0).toLowerCase()}`, askSystem: `${UNIT} request: settings`, preset: `${UNIT} ${placeText(m.n ?? 0).toLowerCase()} "${m.what === 'preset' ? nameOf(m.data) : ''}"`, system: `${UNIT} settings and program maps`, test: `${UNIT} factory test`, update: `${UNIT} update`, broken: `${UNIT}: damaged message` }[m.what] || `${UNIT} message ${m.op?.toString(16)}h`; }
  const libraryItems = (msgs) => msgs.map((raw, i) => { const m = parse(raw), bytes = [Uint8Array.from(raw)]; if (m?.what === 'preset') return { key: `p${m.n}-${i}`, label: placeText(m.n), name: nameOf(m.data), object: 'preset', data: m.data, msgs: bytes }; if (m?.what === 'system') return { key: `s${i}`, label: 'Settings', name: '', object: 'settings', data: m.data, msgs: bytes }; return { key: `x${i}`, label: describe(raw) || 'Other message', name: '', object: null, msgs: bytes }; });
  const sendQuestion = (msgs) => { const w = writes(msgs); return w.length ? { title: 'Store', ok: 'Send', text: `This replaces ${textFor(w)}.`, more: `The editor reads what is replaced first and keeps it in the Branch Library.${w.some((x) => x.n === null) ? ` Some settings, as the MIDI channel, the SysEx ID, the controllers and the gains, work after you switch the ${UNIT} off and on.${SETTINGS.saved ? ` ${SETTINGS.saved}` : ''}` : ''}` } : null; };
  /** The parts of a complete dump, each one a message of its own: the editor can read a part that did not come later (partsdump.js). */
  const dumpSpec = (g) => ({
    text: `${FACTORY} factory presets, all user presets and the settings. It takes about 30 seconds. The sound does not change.`, name: 'Everything', what: 'all presets and the settings', notes: `${UNIT}: all presets and the settings. Send it to put the user presets and the settings back; the unit does not store factory presets.`,
    plan: () => [...range(PLACES).map((k) => ({ label: placeText(k + 1), read: async () => { const d = await readPreset({ g, ctx: g.ctx }, k + 1), bank = +(k >= FACTORY); g.setSlotName?.('preset', bank, k - bank * FACTORY, d ? nameOf(d) : EMPTY); return d && presetMessage(idOf(g.ctx), k + 1, d); } })), { label: 'Settings', read: async () => systemMessage(idOf(g.ctx), await readSystem({ g, ctx: g.ctx })) }],
  });
  const completeDump = (g) => partsDump(g, dumpSpec(g)), missingParts = (g, entry) => partsDump(g, dumpSpec(g), entry);
  const refused = (raw) => { const m = parse(raw); if (!m || ['ask', 'askSystem', 'system'].includes(m.what)) return null; if (m.what === 'preset') return m.n && m.n <= FACTORY ? 'factory preset(s), which the unit does not store' : null; return { broken: 'message(s) that are damaged', test: 'message(s) of the factory test', update: 'message(s) of an update' }[m.what] ?? 'message(s) of an unknown kind'; };
  /** The ID of the unit goes into messages of files. */
  function rewriteOnSend(raw, ctx) { const m = parse(raw); return m?.data && ctx && m.id !== idOf(ctx) ? [m.what === 'system' ? systemMessage(idOf(ctx), m.data) : presetMessage(idOf(ctx), m.n, m.data)] : null; }
  const gapAfter = (b) => { const m = b[0] === 0xf0 ? parse(b) : null; return m?.what === 'preset' ? (m.n ? 250 : 40) : m?.what === 'system' ? 300 : 0; };

  const M = { UNIT, EMPTY, unit, dumpSpec, readPreset, readSystem, forUnit, writes, beforeWrite, afterSend, putBack, sendSettings, whole, rewriteOnSend, refused, describe, libraryItems, sendQuestion, gapAfter, presetObject, settingsObject };
  const def = {
    unitSetup: [
      { name: 'MIDI cables', value: 'Both, IN and OUT', where: 'On the back', need: 'reading.', required: true },
      { name: 'SysEx ID', value: 'The device ID of this page', where: ID_WHERE, need: 'everything.', required: true, more: 'It is 0 when the unit is new. The unit ignores messages with another ID.' }, ...SETUP,
    ],
    coverage: `Edits every value of a preset and the settings with the program maps. A change of a preset plays at once. Reads all ${PLACES} presets, stores the ${USERS} user presets and loads files. OS ${OS}. Checked with the unit's own OS in an emulator, not on hardware.`,
    sysex: { manufacturer: [0x00, 0x20, 0x1f], model: X.MODEL, deviceIdDefault: 0 }, keyboard: false, controllers: false, panic: false, minGap: 2, gapAfter, describe, recognise: X.isOurs, isOwn: X.isOurs, isRequest: (raw) => ['ask', 'askSystem'].includes(parse(raw)?.what),
    missingParts, completeDump, completeDumpTitle: 'Read all presets and the settings and save them in the Branch Library', skipOnSend: refused, rewriteOnSend, simulate: X.simulate, libraryItems, sendQuestion, beforeWrite, afterSend, objects: [presetObject, settingsObject],
    midiNotes: [
      `SysEx F0 00 20 1F <SysEx ID> ${hex} <type> <data> F7. Request 45 01 <number low> <number high>: 0 = edit buffer, 1-30 factory, 31-${PLACES} user. The answer is type 20 01. For an empty place it is F0 7E <ID> 7E 00 F7. Request 45 02 00 00 gives the settings, type 20 02.`,
      `Type 20 01: number, 20 characters, ${X.WORDS} words of 24 bits as four bytes of seven bits (the low ones first), sum of the words. Number 0 is heard at once, 31-${PLACES} store at once. The unit does not answer.`,
      'Type 20 02 writes the settings and the program maps. It has no message for one value.', ...NOTES,
    ],
  };
  return { M, def };
}
