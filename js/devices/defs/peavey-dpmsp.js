// Peavey DPM-SP (OS 1.4 and 1.47) and SP+ (OS 2.10): sample players. Bytes and messages: peavey-dpmsp-data.js; controls: -params.js;
// waves as WAV: -samples.js; docs/devices/peavey-dpmsp.md. What the units do was seen in their own programs, run in an emulator.
// The SP with OS 1.20 (SPM SP) knows none of these messages: it answers the MIDI Sample Dump Standard only.
import { ask, inTurn } from './black-corporation-kx.js';
import * as D from './peavey-dpmsp-data.js';
import * as C from './peavey-dpmsp-params.js';
import { toCommon, fromCommon } from './peavey-dpmsp-translate.js';
import { samplesPage } from './peavey-dpmsp-samples.js';
import { simulate } from './peavey-dpmsp-sim.js';
import { h, shortNote, confirmDialog } from '../../core/ui/dom.js';

const NAME = 'DPM-SP', { M, parse } = D, LABEL = { wave: 'Wave', tone: 'Tone', map: 'Map', preset: 'Preset', multi: 'Multi' }, STORED = ['tone', 'map', 'preset', 'multi'], SET = ['setting', 'word', 'bank'];
const NO_ANSWER = `The ${NAME} did not answer. Check the cables in both directions. An SP with OS 1.20 does not know these messages.`;
const low = (kind) => LABEL[kind].toLowerCase(), where = (kind, n) => (kind === 'multi' && n === D.EDIT ? 'the multi in use' : `${low(kind)} ${n}`);
const get = async (g, msg, take, timeout = 2500) => { try { return await ask(g, msg, (raw) => { const m = parse(raw); return m && ((m.kind === 'answer' && m.code) || take(m)) ? m : null; /* (code 0 answers a store) */ }, timeout); } catch (err) { if (err?.cancelled) throw err; throw new Error(NO_ANSWER); } };

// ------------------------------------------------------------------ reading
/** -> the data, or null: nothing has this number. */
async function readItem(g, kind, n) {
  const m = await get(g, M.ask(kind, n), (x) => x.kind === kind && x.n === n, 4000); if (m.kind !== 'answer') return m.data;
  if (m.code === 4 || m.code === 5) return null; throw new Error(`The ${NAME} refused ${where(kind, n)}: ${D.ERRORS[m.code] ?? m.code}.`);
}
const readList = async (g, kind) => { const m = await get(g, M.list(kind), (x) => x.kind === 'list' && x.of === kind, 5000); return m.items ?? []; };
async function readSettings(g) { const d = new Uint8Array(D.SETTINGS_SIZE); for (const b of D.settingsAsk()) { const q = parse(b); D.settingInto(d, await get(g, b, (m) => m.kind === (q.what) && (q.n === undefined || m.n === q.n))); } return d; }

// ------------------------------------------------------------------ writing
/** What these messages replace: key -> { kind, n, label, data }. The multi in use and the settings are no stores. */
function storesOf(msgs) { const out = new Map(); for (const raw of msgs) { const m = parse(raw); if (m && D.KINDS.includes(m.kind) && !(m.kind === 'multi' && m.n === D.EDIT)) out.set(`${m.kind}${m.n}`, { kind: m.kind, n: m.n, label: where(m.kind, m.n), data: m.data }); } return out; }
const kept = new WeakMap(), keptOf = (ctx) => { const k = ctx.data; if (!kept.has(k)) kept.set(k, { saved: false, undo: [] }); return kept.get(k); };
const joined = (list) => { const o = new Uint8Array(list.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of list) { o.set(x, i); i += x.length; } return o; };
async function saveAll(g) {
  const out = []; for (const kind of STORED) for (const { n, name } of await readList(g, kind)) { const d = await readItem(g, kind, n); if (d) out.push(M.dump(kind, n, d)); g.setSlotName?.(kind, 0, n, name || '(no name)'); }
  out.push(...D.settingsOut(await readSettings(g)));
  if (g.host?.library?.put) { await g.host.library.put({ device: g.entry.id, name: 'Backup of everything before a store', bytes: joined(out), kind: 'sysex', notes: `${NAME}, ${new Date().toLocaleString()}. Tones, maps, presets, multis and settings; not the samples. Send it to put everything back.` }); g.emit?.('library'); }
}
async function beforeWrite(api, msgs) {
  const w = storesOf(msgs), { g } = api, k = keptOf(api.ctx); if (!w.size) return true;
  if (!k.saved) { api.toast?.('Saving the tones, maps, presets, multis and settings first. A full unit takes about a minute.', 'info', 15000); await saveAll(g); k.saved = true; }
  const was = []; for (const x of w.values()) was.push({ ...x, data: await readItem(g, x.kind, x.n) });
  k.undo.push(was); if (k.undo.length > 20) k.undo.shift(); return true;
}
async function afterSend(api, msgs) {
  const lost = [], unread = [];
  for (const x of storesOf(msgs).values()) { try { if (!D.same(x.kind, await readItem(api.g, x.kind, x.n), x.data)) lost.push(x.label); } catch (err) { if (err?.cancelled) throw err; unread.push(x.label); } }
  return { lost, unread };
}
const putBack = {
  label: 'Put back', title: 'Undo the last store: write what it replaced', needs: 'reply', sends: false, available: (g) => !!g.ctx?.data && keptOf(g.ctx).undo.length > 0,
  run: async (api) => {
    const { undo } = keptOf(api.ctx), last = undo.at(-1), old = last?.filter((x) => x.data) ?? [], fresh = last?.filter((x) => !x.data).map((x) => x.label) ?? [], stays = fresh.length ? ` New and kept: ${fresh.slice(0, 5).join(', ')}${fresh.length > 5 ? ` and ${fresh.length - 5} more` : ''}. Delete them on the unit.` : '';
    if (!last) return false; if (!old.length) { api.toast(`The last store replaced nothing.${stays}`, 'info', 8000); undo.pop(); return true; }
    if (!(await api.confirm('Put back', `Write what the last store replaced back into the unit?${stays}`, 'Put back'))) return false;
    const out = old.map((x) => M.dump(x.kind, x.n, x.data)); await inTurn(api.g, out); const back = await afterSend(api, out), bad = [...back.lost, ...back.unread];
    if (bad.length) { api.toast(`Not put back: ${bad.join(', ')}. Try again.`, 'bad', 10000); return true; }
    undo.splice(undo.indexOf(last), 1); api.toast('The last store is undone.', 'good', 6000); api.g.emit?.('refresh'); return true;
  },
};

// ------------------------------------------------------------------ the objects
const LEAVE = 'The memory of the unit is empty after power off: save the bank to its disk.';
function object(kind, params, more) {
  const { prepare = (d) => d, note, ...rest } = more, label = LABEL[kind];
  return {
    key: kind, page: label, label, size: D.SIZE[kind], init: () => D.init[kind](), params, layout: C.layoutOf(params), cols: 3, needs: 'sysex', notLive: true, fetchOnOpen: false,
    name: D.nameOf, nameField: { length: D.NAME, help: `Up to ${D.NAME} letters, digits, spaces and signs. It goes to the unit when you store.`, get: D.nameOf, set: D.setName },
    note: `${note} ${LEAVE}`, toSyx: (d) => M.dump(kind, 0, prepare(d)), fromSyx: (msgs) => msgs.map((r) => parse(r)).find((m) => m?.kind === kind)?.data ?? null, actions: [putBack],
    slots: {
      label: `${label}s`, banks: [[0, `${label}s`]], count: D.COUNT[kind], slotLabel: (_b, i) => String(i), needs: 'reply', storeNeeds: 'reply', writable: () => true,
      fetch: async ({ g }, _b, i) => { const d = await readItem(g, kind, i); if (!d) throw new Error(`${label} ${i} is empty.`); return d; },
      scanBank: async ({ g }, _b, onName) => { const l = new Map((await readList(g, kind)).map((x) => [x.n, x.name || '(no name)'])); for (let i = 0; i < D.COUNT[kind]; i++) onName(i, l.get(i) ?? '(empty)'); },
      fetchName: async ({ g }, _b, i) => { const d = await readItem(g, kind, i); return d ? D.nameOf(d) || '(no name)' : '(empty)'; },
      store: (_b, i, _ctx, d) => M.dump(kind, i, prepare(d)), stored: async ({ g }, _b, i, d) => D.same(kind, await readItem(g, kind, i), prepare(d)),
    },
    ...rest,
  };
}
const tone = object('tone', C.tone, { icon: '◆', sections: C.toneSections, namesFrom: ['wave'], note: 'A tone is one wave with its filter, level and modulation. Store it to hear it.', groupInfo: { 'Envelope 1': C.envelopeOf('env1'), 'Envelope 2': C.envelopeOf('env2') }, generator: { send: 'none', exclude: ['wave', 'res', 'oneSide'] }, toCommon, fromCommon });
const map = object('map', C.map, { icon: '▤', sections: C.mapSections, namesFrom: ['tone'], note: 'A map puts tones on the keyboard. A key plays one zone.', mainlib: false, prepare: C.sortedZones, zones: false });
const preset = object('preset', C.preset, { icon: '▦', sections: C.presetSections, namesFrom: ['map'], note: 'A preset plays one or two layers of maps.', mainlib: false, prepare: C.steady,
  groupInfo: { Effects: { note: 'MIDI cannot change the effects. The unit keeps the effects of the number that you store to. Change them on the unit: Preset menu, Edit FX setup.' } } });
Object.assign(preset.slots, { recall: (_b, i, ctx) => [0xc0 | ((ctx?.channel ?? 0) & 15), i], recallNeeds: 'pc' });
const multi = object('multi', C.multi, {
  icon: '⇶', sections: C.multiSections, namesFrom: ['preset'], mainlib: false, notLive: false, fetchOnOpen: true, note: 'This is the multi in use. Changes play at once when the MIDI receive mode is multi. Store keeps it as one of the 16.',
  fetch: async ({ g }) => { const d = await readItem(g, 'multi', D.EDIT); if (!d) throw new Error(NO_ANSWER); return d; }, sendParam: (_p, _v, d) => M.dump('multi', D.EDIT, d),
  nameField: { length: D.NAME, help: `Up to ${D.NAME} letters, digits, spaces and signs.`, get: D.nameOf, set: D.setName, send: (d) => M.dump('multi', D.EDIT, d) }, sendAll: { label: 'Send to the multi in use', title: 'Nothing is stored', memory: false, build: (d) => M.dump('multi', D.EDIT, d) },
});
const wave = object('wave', C.wave, { icon: '∿', page: 'Wave', note: 'The name, the loop, the start and end, and the pitch of a wave. The sound itself is on the Samples page. Store to the number that the wave has.', mainlib: false, fetchOnOpen: false });
wave.slots.storeQuestion = (_b, i) => `Write these values to wave ${i}? Its sound stays as it is.`;
const settings = {
  key: 'settings', page: 'Settings', icon: '⚙', label: 'Settings', size: D.SETTINGS_SIZE, init: D.init.settings, params: C.settings, layout: C.layoutOf(C.settings), cols: 3, needs: 'sysex', mainlib: false,
  name: (d) => D.nameOf(d.slice(D.BANK_AT)), nameField: { label: 'Bank name', length: D.NAME, help: 'The name of the bank in memory, for the disk.', get: (d) => D.nameOf(d.slice(D.BANK_AT)), set: (d, t) => { D.setName(d.subarray(D.BANK_AT), t); return d; }, send: (d) => M.bank(d.slice(D.BANK_AT)) },
  note: 'Changes work at once.', fetch: ({ g }) => readSettings(g), sendParam: (p, _v, d) => (p.offset < 8 ? M.setting(p.offset + 1, d[p.offset]) : M.word((p.offset - 6) / 2, D.wordOf(d, (p.offset - 6) / 2))),
  sendAll: { label: 'Send the settings', title: 'All of them', memory: false, build: (d) => D.settingsOut(d) }, toSyx: (d) => D.settingsOut(d),
  fromSyx: (msgs) => { const l = msgs.map((r) => parse(r)).filter((m) => SET.includes(m?.kind)); return l.length ? l.reduce((d, m) => D.settingInto(d, m), D.init.settings()) : null; },
};

// ------------------------------------------------------------------ the buttons of the unit
const EXEC = 7, KEY = { left: '◀', right: '▶' };
const panel = { key: 'buttons', label: 'Unit buttons', icon: '▣', view(root, g) {
  const press = (n) => async () => { if (n === EXEC && !(await confirmDialog('EXEC', 'EXEC does what the display of the unit shows, also delete or format. Look at the display first.', 'Press EXEC'))) return; g.client.send(M.button(n)); };
  const button = (n) => h('button.btn', { type: 'button', title: `Press ${D.REMOTE[n]} on the unit`, 'aria-label': D.REMOTE[n], onclick: press(n) }, KEY[D.REMOTE[n]] ?? D.REMOTE[n]);
  root.append(h('div.card.col', h('div.card-title', h('h2', 'Buttons of the unit')), h('div.row', ...[0, 1, 2, 3, 4, 5, 6].map(button)), h('div.row', ...[10, 11, 9, 8, EXEC].map(button)), shortNote('Use them for what has no message: the disk, the effects of the SP+, the wave tools. The display cannot be read over MIDI: look at the unit.')));
} };

// ------------------------------------------------------------------ files and dumps
const itemsOf = (msgs) => { const l = msgs.map((r) => parse(r)), set = msgs.filter((_r, i) => SET.includes(l[i]?.kind)); return [...l.flatMap((m, k) => (m && D.KINDS.includes(m.kind) ? [{ key: `${m.kind}${m.n}-${k}`, label: m.kind === 'multi' && m.n === D.EDIT ? 'Multi in use' : `${LABEL[m.kind]} ${m.n}`, name: D.nameOf(m.data), object: m.kind, data: m.data, msgs: [M.dump(m.kind, m.n, m.data)] }] : [])), ...(set.length ? [{ key: 'settings', label: 'Settings', name: '', object: 'settings', data: settings.fromSyx(set), msgs: set }] : [])]; };
const empty = (raw) => { const m = parse(raw); return m?.kind === 'answer' && (m.code === 4 || m.code === 5); };
const step = (label, group, bytes, take) => ({ entry: group, group, label, bytes: () => bytes, expect: 1, timeout: 2500, quiet: 100, retry: 1, seconds: 0.12, silentOk: false, end: empty, refusal: (raw) => { const m = parse(raw); return m?.kind === 'answer' && m.code && !empty(raw) ? D.ERRORS[m.code] ?? `answer ${m.code}` : null; }, accept: (raw) => { const m = parse(raw); return !!m && take(m); } });
const fullDump = [...STORED.flatMap((kind) => Array.from({ length: D.COUNT[kind] }, (_, n) => step(`${LABEL[kind]} ${n}`, `${LABEL[kind]}s`, M.ask(kind, n), (m) => m.kind === kind && m.n === n))),
  ...D.settingsAsk().map((b, i) => { const q = parse(b); return step(`Setting ${i + 1}`, 'Settings', b, (m) => m.kind === q.what && (q.n === undefined || m.n === q.n)); })];

const describe = (raw) => {
  const m = parse(raw); if (!m) return D.isOwn(raw) ? `${NAME} message` : null;
  const T = { ask: () => `request for ${m.what === 'item' ? where(m.of, m.n) : { space: 'the memory in use', list: `the list of ${low(m.of ?? 'wave')}s`, bank: 'the bank name', setting: `setting ${m.n}`, word: `setting ${m.n + 8}` }[m.what]}`, answer: () => (m.code ? `answer: ${D.ERRORS[m.code] ?? m.code}` : 'answer: done'), space: () => 'memory in use', list: () => `list of ${low(m.of)}s`, setting: () => `setting ${m.n} = ${m.value}`, word: () => `setting ${m.n + 8} = ${m.value}`, bank: () => 'bank name', button: () => `button ${D.REMOTE[m.n]}`, merge: () => `merge waves ${m.left} and ${m.right}` };
  return `${NAME} ${T[m.kind]?.() ?? where(m.kind, m.n)}`;
};
const sds = (raw) => raw[0] === 0xf0 && raw[1] === 0x7e && [1, 2, 3, 0x7c, 0x7d, 0x7e, 0x7f].includes(raw[3]), writes = (raw) => { const m = parse(raw); return !!m && (D.KINDS.includes(m.kind) || m.kind === 'word' || m.kind === 'bank' || m.kind === 'button' || m.kind === 'merge'); };
const def = {
  simulate, identity: false, deviceId: false, sds: false, /* the Samples page has the sample dump */ sysex: { manufacturer: [0, 0, 0x1b], deviceIdDefault: 0x7f },
  coverage: 'Edits every value of the tones, maps, presets, multis and waves, and the settings. Moves waves as WAV files both ways. For the DPM-SP with OS 1.4 or 1.47 and the SP+ with OS 2.10; the effects of the SP+ are shown, not changed. An SP with OS 1.20 has none of these messages. Checked with the units\' own programs in an emulator, not yet on hardware.',
  unitSetup: [
    { name: 'OS version', value: '1.4, 1.47 or 2.10 (SP+)', where: 'The display at power on', need: 'everything in this editor.', more: 'OS 1.20 knows sample dumps only.' },
    { name: 'pgm change response', value: 'is enabled', where: 'MIDI menu, on the unit', need: 'selecting presets from here.', more: 'Page Settings has it too.' },
    { name: 'midi rcv mode', value: 'omni, or poly with the channel chosen above', where: 'MIDI menu, on the unit', need: 'selecting presets from here.', more: 'In multi mode a program change selects the preset of its channel.' },
  ],
  midiNotes: [
    'F0 00 00 1B 02 05 7F 01 kind 0 0 0 2 n n n n F7 asks for a wave header, tone, map, preset or multi (kind 0 to 4); 02 with the data answers. Sent back, it is stored at once.',
    'The answer to a store: F0 00 00 1B 02 05 00 10 ee 00 F7, ee = 0: done. Settings: 11 03 02 p 00 asks, 11 03 03 p 01 v sets.',
    'Samples: the MIDI Sample Dump Standard. The sample number is the wave number.',
  ],
  gapAfter: (b) => { const m = parse(b); return !m ? ((b[0] & 0xf0) === 0xc0 ? 30 : 0) : D.KINDS.includes(m.kind) ? (m.kind === 'map' ? 150 : 60) : m.kind === 'button' ? 120 : m.kind === 'merge' ? 1000 : 20; },
  link: () => ({ key: 'din', label: 'MIDI', can: ['sysex', 'cc', 'pc', 'notes', 'reply'], note: 'Everything works here. Reading needs a cable from its MIDI OUT.' }),
  isOwn: D.isOwn, describe, recognise: (raw) => { const m = parse(raw); return !!m && (D.KINDS.includes(m.kind) || SET.includes(m.kind)); }, isRequest: (raw) => parse(raw)?.kind === 'ask' || (sds(raw) && raw[3] === 3),
  awaitOnSend: (raw) => (writes(raw) ? { answer: (r) => parse(r)?.kind === 'answer', ok: (r) => parse(r).code === 0, timeout: parse(raw).kind === 'merge' ? 30000 : 4000 } : null),
  refusal: (raw) => { const m = parse(raw); return m?.kind === 'answer' && m.code ? `the ${NAME} says no: ${D.ERRORS[m.code] ?? `answer ${m.code}`}` : null; },
  rewriteOnSend: (raw) => { const m = parse(raw); return m?.kind === 'preset' && D.hasFx(m.data) ? [M.dump('preset', m.n, m.data)] : null; },
  skipOnSend: (raw) => { const m = parse(raw); if (m) return m.kind === 'answer' || m.kind === 'list' || m.kind === 'space' ? 'an answer of the unit' : m.kind === 'button' || m.kind === 'merge' ? 'it changes what is in the unit without its data' : null; return D.isOwn(raw) ? (raw[7] === 3 ? 'it deletes what is in the unit' : `not a message that the ${NAME} knows`) : raw[0] === 0xf0 && !sds(raw) ? `not a message of the ${NAME}` : null; },
  prefer: (msgs) => (msgs.some((m) => D.isOwn(m)) ? 2 : 0.5), deviceIds: ['peavey-dpmsp'], libraryItems: itemsOf, sendItems: true, beforeWrite, afterSend, objects: [preset, map, tone, wave, multi, settings], pages: [samplesPage(), panel], fullDump,
  requests: [{ label: 'The multi in use', bytes: () => M.ask('multi', D.EDIT), needs: 'reply' }, ...D.KINDS.map((k) => ({ label: `List of ${low(k)}s`, bytes: () => M.list(k), needs: 'reply' })), { label: 'Settings', bytes: () => D.settingsAsk(), needs: 'reply' }],
};
export default def;
export const _test = { readItem, readList, readSettings, storesOf, beforeWrite, afterSend, putBack, saveAll, itemsOf };
