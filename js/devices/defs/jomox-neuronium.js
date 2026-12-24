// JoMoX Resonator Neuronium: six neurons, each an analog filter with an envelope and a digital wave (GECO), that feed and modulate
// each other; 101 presets. From its own OS 2.01 (PIC17C7xx), run in an emulator (tools/jomox/neuronium.mjs);
// docs/devices/jomox-neuronium.md.
//
// Over MIDI: notes, a few controllers, program change, and one SysEx message, the whole memory. No request, no identity; but
// controller 88 presses the panel's keys, and so its Bulk Dump and Bulk Load start from here. Presets are kept in the editor's
// copy and go back as one memory.
import { h, clear, toast, confirmDialog } from '../../core/ui/dom.js';
import * as M from './jomox-neuronium-memory.js';
import { PARAMS, SECTIONS, LAYOUT, GROUP_INFO, SETTINGS_PARAMS, liveControllers, dumpKeys, loadKeys, homeKeys, seqKeys } from './jomox-neuronium-params.js';
import { toCommon, fromCommon, memoryNative } from './jomox-neuronium-translate.js';
import { simulate } from './jomox-neuronium-sim.js';

const { stateOf, presetAt, three } = M;
const NAME = 'Neuronium', SECONDS = 41;
export const DUMP_STEPS = 'press Menu, then the soft buttons Mid, Sys, Dmp';
export const LOAD_STEPS = 'press Menu, then the soft buttons Mid, Sys, Lod';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const chOf = (ctx) => (ctx?.channel ?? 0) & 15;
const choose = (i, ctx) => [0xc0 | chOf(ctx), i];
const transmit = async (g, msgs) => { for (const m of msgs) await g.client.send(Uint8Array.from(m)); };

// ------------------------------------------------------------------ the whole memory: read, change, send
function listen(api) {
  const st = stateOf(api.g);
  return (st.waiting ??= hear(api).finally(() => { st.waiting = null; }));
}
async function hear(api, first = 120000) {
  const g = api.g, tr = g.transport;
  if (!tr?.on) throw new Error('No MIDI input is open.');
  let stop;
  const heard = new Promise((resolve, reject) => {
    const timer = setTimeout(() => { off?.(); reject(new Error(`Nothing arrived. On the ${NAME}, ${DUMP_STEPS}.`)); }, first);
    const off = tr.on('sysex', (raw) => {
      if (!M.isOurs(raw)) return;
      stop();
      if (M.isDump(raw)) resolve(M.memoryOf(raw)); else reject(new Error(`The ${NAME}'s memory arrived incomplete. Nothing was changed. Read it again.`));
    });
    stop = () => { clearTimeout(timer); off?.(); };
  });
  heard.catch(() => {});
  try { await transmit(g, dumpKeys(g.ctx)); } catch (err) { stop(); throw err; }
  api.toast(`The ${NAME} sends its memory for ${SECONDS} seconds. If its display does not say "MIDI Bulk Dump", ${DUMP_STEPS}.`, 'info', 15000);
  const d = await heard;
  await transmit(g, homeKeys(g.ctx));
  return d;
}
function take(g, d) {
  const st = stateOf(g);
  st.g = g; st.copy = d; st.at = Date.now();
  M.settle(st);
  g.setObjectData?.('global', d.slice(M.SETTINGS, M.SETTINGS + M.SETTINGS_SIZE));
  g.setObjectData?.('memory', Uint8Array.from(d));
  g.emit?.('names', 'preset');
  return st;
}
const readMemory = async (api) => take(api.g, await listen(api));
const needCopy = async (api) => { const st = stateOf(api.g); st.g = api.g; return st.copy ? st : readMemory(api); };

/**
 * The one way anything is stored: read the memory (nothing is sent when that fails), put in what changed, open Bulk Load, send,
 * read back. change(memory read) -> memory: only its presets are used, the rest goes back as it came.
 * -> { diff }, or null when it was cancelled.
 */
async function rewrite(api, { title, text, button, change }) {
  const g = api.g, st = stateOf(g);
  if (!(await api.confirm(title, `${text} The ${NAME} sends its memory, takes the new one and sends it again to compare: about 2 minutes. Do not touch it.`, button))) return null;
  try {
    g.setBusy?.(1, `Reading the ${NAME}: ${SECONDS} seconds`);
    const now = await listen(api), next = M.withPresets(now, change(now));
    await transmit(g, loadKeys(g.ctx));
    if (!(await api.confirm('Is it ready?', `Its display should say "Ready now for reception". If it does not, ${LOAD_STEPS}. Then choose Send.`, 'Send'))) { await transmit(g, homeKeys(g.ctx)); take(g, now); return null; }
    st.before = now;
    g.setBusy?.(1, `Sending to the ${NAME}: ${SECONDS} seconds, do not touch it`);
    const bytes = M.dumpOf(next, chOf(g.ctx));
    await g.client.send(bytes);
    await sleep(g.transport?.sim ? 50 : bytes.length * 0.32 + 1500);
    g.setBusy?.(1, `Reading it back: ${SECONDS} seconds`);
    let copy;
    try { copy = await listen(api); } catch (err) {
      throw new Error(`Sent, but not read back: ${err.message} If its display still says "Bulk Load", switch it off and on and send again. The changes are kept here.`);
    }
    const diff = M.differences(next, copy);
    if (!diff.length) st.edits.clear();
    take(g, copy);
    await transmit(g, [choose(Math.min(100, copy[M.SETTINGS + 10]), g.ctx)]); // the chosen preset as it is now
    return { diff };
  } finally { g.setBusy?.(0); }
}
const said = (r, good) => (r.diff.length ? `Read back different: ${r.diff.slice(0, 8).join(', ')}${r.diff.length > 8 ? ` and ${r.diff.length - 8} more` : ''}. The changes are kept here.` : good);
const tell = (api, r, good) => { if (r) api.toast(said(r, good), r.diff.length ? 'warn' : 'good', r.diff.length ? 9000 : 4000); return r; };
async function sendChanges(api) {
  const st = stateOf(api.g), items = M.pendingItems(st);
  if (!items.length) { api.toast('No changes to send. Store a preset in the list first.', 'info', 3500); return null; }
  return tell(api, await rewrite(api, { title: `Send to the ${NAME}`, text: `${items.length} change${items.length === 1 ? '' : 's'}: ${items.slice(0, 6).map((x) => x.label).join(', ')}${items.length > 6 ? '...' : ''}. Everything else on it stays.`, button: 'Send', change: (now) => M.merged(st, now) }), 'Sent and read back: the same.');
}
const SEND = { label: 'Send changes', title: `Read the ${NAME}, put in every preset stored here, send its memory back and compare`, run: async (api) => { await sendChanges(api); api.refresh?.(); } };
const SEQ = { label: 'Sequencer on/off', title: 'Presses Seq, Seq on the unit: its steps play and stop', run: (api) => transmit(api.g, seqKeys(api.g.ctx)) };
const upTo = (n) => Array.from({ length: n }, (_, i) => i);

// ------------------------------------------------------------------ a preset
const preset = {
  key: 'preset', page: 'Preset', icon: '♪', label: 'Preset', size: M.PRESET, init: M.initPreset, autoLoad: false,
  params: PARAMS, sections: SECTIONS, layout: LAYOUT, groupInfo: GROUP_INFO, cols: 2,
  name: M.nameOf, nameField: { length: M.NAME_LENGTH, help: 'Letters, digits and signs', get: M.nameOf, set: M.writeName },
  note: 'Cutoff, envelopes and notes are heard at once in the preset chosen on the unit. The rest is heard after Store and Send changes.',
  sendAll: { label: 'Send live part', build: liveControllers },
  actions: [SEND, SEQ],
  slots: {
    label: 'Presets', banks: [[0, 'Presets 000-100']], count: M.PRESETS, slotLabel: (_b, i) => three(i),
    names: (_b, ctx) => { const st = stateOf(ctx); return st.copy || st.edits.size ? upTo(M.PRESETS).map((i) => `${M.nameOf(presetAt(st, i)) || '-'}${st.edits.has(i) ? ' (not sent)' : ''}`) : null; },
    namesOnOpen: false, name: M.nameOf,
    scanBank: async (api, _b, onName) => { const st = await readMemory(api); upTo(M.PRESETS).forEach((i) => onName(i, M.nameOf(presetAt(st, i)))); },
    scanNote: `The ${NAME} sends its whole memory: ${SECONDS} seconds.`,
    note: `A program change chooses a preset. Preset 100 loses the end of its neuron 6 on the unit itself: better not used.`,
    fetch: async (api, _b, i) => {
      const st = await needCopy(api), d = presetAt(st, i), ctx = api.g.ctx;
      api.send([choose(i, ctx), ...(st.edits.has(i) ? liveControllers(d, ctx) : [])]);
      return d;
    },
    recall: (_b, i, ctx) => choose(i, ctx),
    storeQuestion: (_b, i) => `Put this preset into ${three(i)}? It stays in the editor until Send changes.`,
    store: (_b, i, ctx, d) => { const st = stateOf(ctx); M.keep(st, i, d); st.g?.emit?.('names', 'preset'); return null; },
  },
  toCommon, fromCommon,
};

// ------------------------------------------------------------------ settings and the whole memory
const global = {
  key: 'global', page: 'Settings', icon: '⚙', label: 'Settings', size: M.SETTINGS_SIZE, init: () => M.initMemory().slice(M.SETTINGS, M.SETTINGS + M.SETTINGS_SIZE), autoLoad: false, notLive: true, readOnly: true, mainlib: false, namesFrom: ['preset'],
  params: SETTINGS_PARAMS, layout: ['MIDI', 'Sequencer', 'Unit'].map((group) => ({ group })), cols: 3, name: () => '',
  note: `As they were at the last read. They are set on the ${NAME} only.`,
  fetch: async (api) => { await readMemory(api); return api.g.objectData.global; }, fetchOnOpen: false,
};
/** The numbers whose preset is no start preset and none of those before it. */
function different(d) {
  const seen = new Set([String(M.initPreset())]);
  return upTo(M.PRESETS).filter((i) => { const k = String(M.presetFrom(d, i)); if (seen.has(k)) return false; seen.add(k); return true; });
}
const memoryTitle = (d) => `${different(d).length} presets`;
async function replaceAll(api) {
  const d = Uint8Array.from(api.data);
  tell(api, await rewrite(api, { title: 'Replace all presets', text: `Replaces all presets on the ${NAME} with these (${memoryTitle(d)}). Its settings stay.`, button: 'Replace', change: () => d }), 'Sent and read back: the same.');
}
async function putBack(api) {
  const d = stateOf(api.g).before;
  if (!d) { api.toast(`Nothing was sent to the ${NAME} since it was connected.`, 'info', 4000); return; }
  tell(api, await rewrite(api, { title: 'Put back', text: `Replaces all presets on the ${NAME} with those it had before the last send.`, button: 'Put back', change: () => d }), 'Put back.');
}
const memory = {
  key: 'memory', page: 'Memory', icon: '▤', label: 'Whole memory', size: M.MEMORY, init: M.initMemory, autoLoad: false, notLive: true, cols: 3, name: () => '',
  params: [{ key: 'presets', label: 'Presets', help: 'Presets that differ from each other', group: 'Memory', readOnly: true, offset: 0, size: 1, get: () => 0, set: () => {}, options: [[0, '']], dynamic: (d) => ({ options: [[0, `${different(d).length} different of ${M.PRESETS}`]] }) }],
  fetch: async (api) => { await readMemory(api); return api.g.objectData.memory; }, fetchOnOpen: false,
  note: 'All presets, as read. Save it in the Branch Library before big changes.',
  actions: [
    { label: `Replace all presets on the ${NAME}`, title: 'Send these presets: they replace all it has', run: replaceAll },
    { label: 'Put back', title: `Send the presets the ${NAME} had before the last send from here`, run: putBack },
  ],
  toSyx: (d) => M.dumpOf(d),
  fromSyx: (msgs) => { const m = msgs.find(M.isDump); return m ? M.memoryOf(m) : null; },
  ...memoryNative(memoryTitle, M.MEMORY, M.initMemory),
};

// ------------------------------------------------------------------ what is stored here and not sent yet
function changesPage(root, g) {
  const api = { g, toast, confirm: (title, text, button) => confirmDialog(title, text, button) };
  const run = (what, f) => async () => { try { await f(api); } catch (err) { g.error?.(err, what); } render(); };
  function render() {
    clear(root);
    const st = stateOf(g), items = M.pendingItems(st), when = st.copy ? `Read at ${new Date(st.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.` : 'Not read yet.';
    root.append(h('div.card', h('h3', 'Changes'), h('p', `${when} ${items.length ? `${items.length} not sent.` : 'No changes stored.'}`),
      ...items.map((x) => h('div.row', h('span', `${x.label} ${x.detail}`), h('button.btn.small', { title: 'Drop this change', onclick: () => { x.undo(); g.emit?.('names', 'preset'); render(); } }, 'Undo'))),
      h('div.row', h('button.btn', { disabled: !g.connected, onclick: run('Reading', readMemory), title: 'Read the whole memory; the changes here stay' }, 'Read'),
        h('button.btn.primary', { disabled: !g.connected || !items.length, onclick: run('Sending', sendChanges), title: SEND.title }, 'Send changes')),
      h('p.muted', `Sending reads the ${NAME}, puts the changes in, sends its whole memory back and compares: about 2 minutes.`)));
  }
  render();
  return { destroy() {} };
}

// ------------------------------------------------------------------ monitor text, library
const describe = (raw) => (!M.isOurs(raw) ? null : M.isDump(raw) ? `${NAME} memory: ${memoryTitle(M.memoryOf(raw))}` : raw[4] & 0x70 ? `${NAME} operating system` : `${NAME} memory, incomplete`);
const libraryItems = (msgs) => msgs.filter(M.isOurs).flatMap((raw, m) => {
  if (!M.isDump(raw)) return [{ key: `x${m}`, label: describe(raw).slice(NAME.length + 1), name: '', object: null, msgs: [raw] }];
  const d = M.memoryOf(raw);
  return [{ key: `m${m}`, label: 'Whole memory', name: memoryTitle(d), object: 'memory', data: d, msgs: [raw] },
    ...different(d).map((i) => { const data = M.presetFrom(d, i); return { key: `m${m}p${i}`, label: `Preset ${three(i)}`, name: M.nameOf(data), object: 'preset', data, msgs: [raw] }; })];
});
/** Anything but a whole memory: an operating system, or a part, after which the unit waits for the rest for ever. */
const neverSend = (b) => (b[0] === 0xf0 && b[1] === 0x31 && !M.isDump(b) ? 'This message is not a whole memory: it can overwrite the operating system or leave the unit waiting.' : null);

const def = {
  coverage: `Edits the ${NAME}'s 101 presets in the editor's copy of its memory, which it sends and takes when the editor asks; cutoff, envelopes and notes live. For OS 2.01; checked against that OS running in an emulator, not on a real ${NAME}.`,
  sysex: { manufacturer: [0x31] },
  deviceId: false, identity: false, // its message has the receive channel in it, and it answers no request
  gapAfter: (b) => ((b[0] & 0xf0) === 0xc0 ? 100 : (b[0] & 0xf0) === 0xb0 && b[1] === 88 ? 25 : 0),
  unitSetup: [
    { name: 'CC', value: 'on', required: true, where: 'Menu, Mid, Ena', need: 'reading, sending and live editing from here.' },
    { name: 'RxC', value: 'the channel chosen here', required: true, where: 'Menu, Mid, Cha', need: 'everything from here.' },
    { name: 'PrC', value: 'on', where: 'Menu, Mid, Ena', need: 'choosing presets from here.' },
    { name: 'Aft', value: 'off', where: 'Menu, Mid, Ena', need: 'notes that end.', more: 'With Aft on the unit ignores key up: a fault of its OS.' },
  ],
  describe, recognise: M.isDump, isOwn: M.isOurs, isRequest: () => false, neverSend,
  simulate, libraryItems,
  objects: [preset, global, memory],
  pages: [{ key: 'changes', label: 'Changes', icon: '⇄', view: changesPage }],
  panelDump: { text: `${DUMP_STEPS[0].toUpperCase()}${DUMP_STEPS.slice(1)}. It sends for ${SECONDS} seconds`, quiet: 3000, expect: 1 },
  midiNotes: [
    'Program change 0-100 chooses a preset.',
    'Single: notes on the channel RxC, the neurons in turn. Multi: neurons 1-6 on MIDI channels 1-6. The Single/Multi button sets it; it is not stored. Notes C-1 to C#5; velocity, pitch bend and aftertouch do nothing.',
    'Controllers: 7 volume, 14-19 cutoff of neuron 1-6, 110-115 opens and closes each neuron\'s VCA, 116-121 their notes, 123 all notes off, 88 the panel\'s keys. Its knobs send nothing.',
  ],
};
def._test = { stateOf, preset, global, memory, listen, readMemory, rewrite, sendChanges, libraryItems, simulate, different };
export default def;
