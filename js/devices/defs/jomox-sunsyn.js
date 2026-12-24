// JoMoX SunSyn 2.0: eight analog voices with two VCOs, two RCOs that play wave sets, a filter of four poles and four routing
// elements; 256 singles, 128 multis. From its own OS 2.02 (PIC17C7xx), run in an emulator (tools/jomox/sunsyn.mjs);
// docs/devices/jomox-sunsyn.md.
//
// Over MIDI: notes, controllers (every knob and most panel buttons, into the sound that is chosen), program change, and one
// SysEx message, the whole memory: sent from the panel only (BDump) and taken only after BLoad. No request, no identity.
// So singles and multis are kept in the editor's copy and go back as one memory.
import { h, clear, toast, confirmDialog } from '../../core/ui/dom.js';
import * as M from './jomox-sunsyn-memory.js';
import { PARAMS, SECTIONS, LAYOUT, singleControllers, fromKnob, slideTime, MULTI_PARAMS, SETTINGS_PARAMS } from './jomox-sunsyn-params.js';
import { toCommon, fromCommon, multiToCommon, multiFromCommon, memoryNative } from './jomox-sunsyn-translate.js';
import { simulate } from './jomox-sunsyn-sim.js';

const { stateOf, itemAt } = M;
const NAME = 'SunSyn', SECONDS = 41;
export const DUMP_STEPS = 'press Menu, then the soft buttons Midi, SysEx, BDump';
export const LOAD_STEPS = 'press the soft button BLoad (Menu, Midi, SysEx, BLoad)';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const chOf = (ctx) => (ctx?.channel ?? 0) & 15;
/** Controller 119 does nothing. After a program change the unit reads a SysEx message as more program changes; this ends that. */
const settleStatus = (ctx) => [0xb0 | chOf(ctx), 119, 0];
const choose = (i, ctx) => [[0xc0 | chOf(ctx), i], settleStatus(ctx)];

// ------------------------------------------------------------------ the whole memory: read, change, send
function listen(api) {
  const st = stateOf(api.g);
  return (st.waiting ??= hear(api).finally(() => { st.waiting = null; }));
}
function hear(api, first = 180000) {
  const tr = api.g.transport;
  if (!tr?.on) return Promise.reject(new Error('No MIDI input is open.'));
  api.toast(`Now on the ${NAME}: ${DUMP_STEPS}. It sends for ${SECONDS} seconds.`, 'info', 20000);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { off?.(); reject(new Error(`Nothing arrived. On the ${NAME}: ${DUMP_STEPS}.`)); }, first);
    const off = tr.on('sysex', (raw) => {
      if (!M.isOurs(raw)) return;
      clearTimeout(timer); off?.();
      if (M.isDump(raw)) resolve(M.memoryOf(raw)); else reject(new Error(`The ${NAME}'s memory arrived incomplete. Nothing was changed. Send it again.`));
    });
    if (tr.sim?.panel && typeof tr._reply === 'function') tr.sim.panel().forEach((m) => tr._reply(m, 300)); // demo mode: BDump pressed
  });
}
function take(g, d) {
  const st = stateOf(g);
  st.g = g; st.copy = d; st.at = Date.now();
  M.settle(st);
  g.setObjectData?.('global', d.slice(M.SETTINGS, M.SETTINGS + M.SETTINGS_SIZE));
  g.setObjectData?.('memory', Uint8Array.from(d));
  ['single', 'multi'].forEach((k) => g.emit?.('names', k));
  return st;
}
const readMemory = async (api) => take(api.g, await listen(api));
const needCopy = async (api) => { const st = stateOf(api.g); st.g = api.g; return st.copy ? st : readMemory(api); };

/**
 * The one way anything is stored: read the memory (nothing is sent when that fails), put in what changed, send it once the
 * unit waits for it. change(memory read) -> memory: only its singles and multis are used, the rest goes back as it came.
 * -> { diff, checked }, or null when it was cancelled.
 */
async function rewrite(api, { title, text, button, change }) {
  const g = api.g, st = stateOf(g);
  if (!(await api.confirm(title, `${text} First the ${NAME} sends its memory: after this, on the unit, ${DUMP_STEPS} (${SECONDS} seconds). Then it takes the new one.`, button))) return null;
  try {
    g.setBusy?.(1, `Waiting for the ${NAME}: Menu, Midi, SysEx, BDump`);
    const now = await listen(api), next = M.withSounds(now, change(now));
    if (!(await api.confirm('Now the way back', `On the ${NAME} ${LOAD_STEPS}. When it shows "Ready now for reception", choose Send. Leave it alone for ${SECONDS} seconds.`, 'Send'))) { take(g, now); return null; }
    st.before = now;
    g.setBusy?.(1, `Sending to the ${NAME}: do not touch it`);
    const bytes = M.dumpOf(next, chOf(g.ctx));
    await g.client.send(Uint8Array.from(settleStatus(g.ctx)));
    await g.client.send(bytes);
    await sleep(g.transport?.sim ? 50 : bytes.length * 0.32 + 1500);
    let copy = next, diff = [], checked = false;
    if (await api.confirm('Check it?', `Sent. If its display still says "Ready now for reception" and its figures counted nothing, it did not arrive: send again. To compare what arrived, choose Check, then ${DUMP_STEPS}.`, 'Check')) {
      copy = await listen(api); checked = true; diff = M.differences(next, copy);
    }
    if (!diff.length) M.clearEdits(st);
    take(g, copy);
    return { diff, checked };
  } finally { g.setBusy?.(0); }
}
const outcome = (r) => (r.diff.length ? [`Read back different: ${r.diff.slice(0, 8).join(', ')}${r.diff.length > 8 ? ` and ${r.diff.length - 8} more` : ''}. The changes are kept here.`] : []);
const said = (r, good) => (r.diff.length ? outcome(r)[0] : r.checked ? good : 'Sent, not read back.');
async function sendChanges(api) {
  const st = stateOf(api.g), list = M.pendingItems(st);
  if (!list.length) { api.toast('No changes to send. Store a sound in the list first.', 'info', 3500); return null; }
  const r = await rewrite(api, { title: `Send to the ${NAME}`, text: `${list.length} change${list.length === 1 ? '' : 's'}: ${list.slice(0, 6).map((x) => x.label).join(', ')}${list.length > 6 ? '...' : ''}. Everything else on it stays.`, button: 'Continue', change: (now) => M.merged(st, now) });
  if (r) api.toast(said(r, 'Sent and read back: the same.'), r.diff.length ? 'warn' : 'good', r.diff.length ? 9000 : 3000);
  return r;
}
const SEND = { label: 'Send changes', title: `Read the ${NAME}, put in every change stored here, send its memory back`, run: async (api) => { await sendChanges(api); api.refresh?.(); } };
function keep(st, what, i, d) { M.keep(st, what, i, d); st.g?.emit?.('names', what === 'singles' ? 'single' : 'multi'); }
const upTo = (n, from = 0) => Array.from({ length: n }, (_, i) => from + i);
const names = (st, what, list) => (st.copy || st[what].size ? list.map((i) => `${M.nameOf(what, itemAt(st, what, i)) || '-'}${st[what].has(i) ? ' (not sent)' : ''}`) : null);
const HERE = 'It stays in the editor until Send changes.';
const SCAN = `After this, on the ${NAME}, ${DUMP_STEPS}. It sends its whole memory in ${SECONDS} seconds.`;
const nameField = (what) => ({ length: M.NAME_LENGTH, help: 'Letters, digits and signs; ▲ and ▼ are the display\'s own', allow: M.nameChar, get: (d) => M.nameOf(what, d), set: (d, text) => M.writeName(d, M.NAME_AT[what], text) });

// ------------------------------------------------------------------ a single
const single = {
  key: 'single', page: 'Single', icon: '♪', label: 'Single', size: M.SINGLE, init: M.initSingle, autoLoad: false,
  params: PARAMS, sections: SECTIONS, layout: LAYOUT, cols: 2,
  name: (d) => M.nameOf('singles', d), nameField: nameField('singles'),
  note: `Heard live in the single chosen on the ${NAME}. Settings without a controller are heard after Store and Send changes.`,
  receive: (raw, d, ctx) => ((raw[0] & 0xf0) === 0xb0 && (raw[0] & 15) === chOf(ctx) ? fromKnob(d, raw[1], raw[2]) : null),
  sendAll: { label: 'Send single', build: singleControllers },
  actions: [SEND],
  slots: {
    label: 'Singles', banks: [[0, 'Singles 000-127'], [1, 'Singles 128-255']], count: 128, slotLabel: (b, i) => M.AREAS.singles.name(b * 128 + i),
    names: (b, ctx) => names(stateOf(ctx), 'singles', upTo(128, b * 128)), namesOnOpen: false, name: (d) => M.nameOf('singles', d),
    scanBank: async (api, b, onName) => { const st = await readMemory(api); upTo(128).forEach((i) => onName(i, M.nameOf('singles', itemAt(st, 'singles', b * 128 + i)))); },
    scanNote: SCAN,
    note: `Program changes choose 000-127. No message chooses 128-255: choose it on the ${NAME} first, then Edit.`,
    fetch: async (api, b, i) => {
      const st = await needCopy(api), n = b * 128 + i, d = itemAt(st, 'singles', n), ctx = api.g.ctx;
      if (n < 128) api.send(choose(n, ctx));
      if (n > 127 || st.singles.has(n)) api.send(singleControllers(d, ctx));
      return d;
    },
    recall: (b, i, ctx) => (b ? null : choose(i, ctx)),
    storeQuestion: (b, i) => `Put this single into ${M.AREAS.singles.name(b * 128 + i)}? ${HERE}`,
    store: (b, i, ctx, d) => { keep(stateOf(ctx), 'singles', b * 128 + i, d); return null; },
  },
  toCommon, fromCommon,
};

// ------------------------------------------------------------------ a multi
const multi = {
  key: 'multi', page: 'Multi', icon: '▥', label: 'Multi', size: M.MULTI, init: M.initMulti, autoLoad: false, notLive: true, namesFrom: ['single'],
  params: MULTI_PARAMS, sections: upTo(M.VOICES).map((v) => ({ key: `voice${v}`, label: `Voice ${v + 1}` })), layout: upTo(M.VOICES).map((v) => ({ group: `Voice ${v + 1}` })), cols: 2,
  name: (d) => M.nameOf('multis', d), nameField: nameField('multis'),
  note: 'Each voice has its own single, channel, volume and output. Voices with the same single and channel play together. Store it, then Send changes.',
  actions: [SEND],
  multi: {
    page: 'MIDI channels', label: 'Voices', count: M.VOICES, section: (i) => `voice${i}`, partLabel: (i) => `Voice ${i + 1}`,
    columns: [{ label: 'Single', params: ['Single'], role: 'patch' }, { label: 'MIDI channel', params: ['Channel'], role: 'channel' }, { label: 'Volume', params: ['Volume'] }, { label: 'Output', params: ['Output'] }],
    note: `In Multi mode (the Type button on the ${NAME}). Kept in the editor until Store and Send changes.`,
  },
  slots: {
    label: 'Multis', banks: [[0, 'Multis 000-127']], count: M.MULTIS, slotLabel: (_b, i) => M.AREAS.multis.name(i),
    names: (_b, ctx) => names(stateOf(ctx), 'multis', upTo(M.MULTIS)), namesOnOpen: false, name: (d) => M.nameOf('multis', d),
    scanBank: async (api, _b, onName) => { const st = await readMemory(api); upTo(M.MULTIS).forEach((i) => onName(i, M.nameOf('multis', itemAt(st, 'multis', i)))); },
    scanNote: SCAN,
    note: `With the ${NAME} in Multi mode a program change chooses a multi.`,
    fetch: async (api, _b, i) => itemAt(await needCopy(api), 'multis', i),
    recall: (_b, i, ctx) => choose(i, ctx),
    storeQuestion: (_b, i) => `Put this multi into ${M.AREAS.multis.name(i)}? ${HERE}`,
    store: (_b, i, ctx, d) => { keep(stateOf(ctx), 'multis', i, d); return null; },
  },
  toCommon: multiToCommon, fromCommon: multiFromCommon,
};

// ------------------------------------------------------------------ settings and the whole memory
const global = {
  key: 'global', page: 'Settings', icon: '⚙', label: 'Settings', size: M.SETTINGS_SIZE, init: () => M.initMemory().slice(M.SETTINGS, M.SETTINGS + M.SETTINGS_SIZE), autoLoad: false, notLive: true, readOnly: true, mainlib: false,
  params: SETTINGS_PARAMS, layout: ['MIDI', 'Receives', 'Playing', 'Arpeggiator'].map((group) => ({ group })), cols: 3, name: () => '',
  note: `As they were at the last read. They are set on the ${NAME} only: it writes them from its panel.`,
  fetch: async (api) => { await readMemory(api); return api.g.objectData.global; }, fetchOnOpen: false,
};
const START = { singles: M.initSingle(), multis: M.initMulti() };
/** The numbers whose sound is no start sound and none of those before it. */
function different(d, what) {
  const seen = new Set([String(START[what])]);
  return upTo(M.AREAS[what].count).filter((i) => { const k = String(M.partFrom(d, what, i)); if (seen.has(k)) return false; seen.add(k); return true; });
}
const memoryTitle = (d) => `${different(d, 'singles').length} singles, ${different(d, 'multis').length} multis`;
const fact = (key, label, what, help) => ({ key, label, help, group: 'Memory', readOnly: true, offset: 0, size: 1, get: () => 0, set: () => {}, options: [[0, '']], dynamic: (d) => ({ options: [[0, `${different(d, what).length} different of ${M.AREAS[what].count}`]] }) });
async function replaceAll(api) {
  const d = Uint8Array.from(api.data);
  const r = await rewrite(api, { title: 'Replace all sounds', text: `Replaces all singles and multis on the ${NAME} with these (${memoryTitle(d)}). Its settings stay.`, button: 'Continue', change: () => d });
  if (r) api.toast(said(r, 'Sent and read back: the same.'), r.diff.length ? 'warn' : 'good', 6000);
}
async function putBack(api) {
  const d = stateOf(api.g).before;
  if (!d) { api.toast(`Nothing was sent to the ${NAME} since it was connected.`, 'info', 4000); return; }
  const r = await rewrite(api, { title: 'Put back', text: `Replaces all singles and multis on the ${NAME} with those it had before the last send.`, button: 'Continue', change: () => d });
  if (r) api.toast(said(r, 'Put back.'), r.diff.length ? 'warn' : 'good', 6000);
}
const memory = {
  key: 'memory', page: 'Memory', icon: '▤', label: 'Whole memory', size: M.MEMORY, init: M.initMemory, autoLoad: false, notLive: true, cols: 3, name: () => '',
  params: [fact('singles', 'Singles', 'singles', 'Singles that differ from each other'), fact('multis', 'Multis', 'multis', 'Multis that differ from each other')],
  fetch: async (api) => { await readMemory(api); return api.g.objectData.memory; }, fetchOnOpen: false,
  note: 'All singles and multis, as read. Save it in the Branch Library before big changes.',
  actions: [
    { label: `Replace all sounds on the ${NAME}`, title: 'Send these singles and multis: they replace all it has', run: replaceAll },
    { label: 'Put back', title: `Send the sounds the ${NAME} had before the last send from here`, run: putBack },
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
    const st = stateOf(g), list = M.pendingItems(st), when = st.copy ? `Read at ${new Date(st.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.` : `Not read yet: press Read, then on the ${NAME} ${DUMP_STEPS}.`;
    root.append(h('div.card', h('h3', 'Changes'), h('p', `${when} ${list.length ? `${list.length} not sent.` : 'No changes stored.'}`),
      ...list.map((x) => h('div.row', h('span', `${x.label} ${x.detail}`), h('button.btn.small', { title: 'Drop this change', onclick: () => { x.undo(); g.emit?.('names', x.what === 'singles' ? 'single' : 'multi'); render(); } }, 'Undo'))),
      h('div.row', h('button.btn', { disabled: !g.connected, onclick: run('Reading', readMemory), title: 'Read the whole memory; the changes here stay' }, 'Read'),
        h('button.btn.primary', { disabled: !g.connected || !list.length, onclick: run('Sending', sendChanges), title: SEND.title }, 'Send changes')),
      h('p.muted', `Sending reads the ${NAME} first, puts the changes in and sends its whole memory back: twice ${SECONDS} seconds.`)));
  }
  render();
  return { destroy() {} };
}

// ------------------------------------------------------------------ monitor text, library
const describe = (raw) => (!M.isOurs(raw) ? null : M.isDump(raw) ? `${NAME} memory: ${memoryTitle(M.memoryOf(raw))}` : raw[4] & 0x30 ? `${NAME} operating system or waves` : `${NAME} memory, incomplete`);
const libraryItems = (msgs) => msgs.filter(M.isOurs).flatMap((raw, m) => {
  if (!M.isDump(raw)) return [{ key: `x${m}`, label: describe(raw).slice(NAME.length + 1), name: '', object: null, msgs: [raw] }];
  const d = M.memoryOf(raw);
  const items = (what, object) => different(d, what).map((i) => { const data = M.partFrom(d, what, i); return { key: `m${m}${object[0]}${i}`, label: `${M.AREAS[what].word} ${M.AREAS[what].name(i)}`, name: M.nameOf(what, data), object, data, msgs: [raw] }; });
  return [{ key: `m${m}`, label: 'Whole memory', name: memoryTitle(d), object: 'memory', data: d, msgs: [raw] }, ...items('singles', 'single'), ...items('multis', 'multi')];
});
/** Its other messages write the operating system, waves or bare memory. */
const neverSend = (b) => (b[0] === 0xf0 && b[1] === 0x31 && (b[2] !== 0x7f || b[4] & 0x70) ? 'This message can overwrite the operating system or its waves.' : null);

const def = {
  coverage: `Edits the ${NAME}'s singles live by its controllers, and its 256 singles and 128 multis in the editor's copy of its memory. It sends and takes that memory only from its panel: the editor says when, and what to press. For OS 2.02; checked against that OS running in an emulator, not on a real ${NAME}.`,
  sysex: { manufacturer: [0x31] },
  deviceId: false, identity: false, // its message has the receive channel in it, and it answers no request
  gapAfter: (b) => ((b[0] & 0xf0) === 0xc0 ? 100 : slideTime(b)),
  unitSetup: [
    { name: 'BDump / BLoad', value: 'chosen when the editor asks', required: true, where: 'Menu, Midi, SysEx', need: 'reading and sending singles and multis.', more: 'BDump sends the memory; BLoad waits for one. OSUpt, beside them, is not needed.' },
    { name: 'SysEx', value: 'on', required: true, where: 'Menu, Midi, Enabl, Page, SysEx', need: 'taking the memory back.' },
    { name: 'RxCh', value: 'the channel chosen here', where: 'Menu, Midi, Chann', need: 'playing and editing live, and taking the memory back.' },
    { name: 'FixCC', value: 'on', where: 'Menu, Midi, Enabl', need: 'editing live.' },
    { name: 'PrgCh', value: 'on', where: 'Menu, Midi, Enabl', need: 'choosing singles and multis from here.' },
  ],
  describe, recognise: M.isDump, isOwn: M.isOurs, isRequest: () => false, neverSend,
  simulate, libraryItems,
  objects: [single, multi, global, memory],
  pages: [{ key: 'changes', label: 'Changes', icon: '⇄', view: changesPage }],
  panelDump: { text: `${DUMP_STEPS[0].toUpperCase()}${DUMP_STEPS.slice(1)}. It sends for ${SECONDS} seconds`, quiet: 3000, expect: 1 },
  midiNotes: [
    'Program change 0-127 chooses a single, or a multi in Multi mode. Bank select does nothing in OS 2.02.',
    'Controllers: 14 Cutoff, 15 Resonance, 44-47 Envelope 1, 48-51 Envelope 2, 40-43 the routing amounts, 88 the panel\'s switches; each setting\'s tooltip says when it has none.',
    'After a program change the unit takes the bytes of any SysEx message for more program changes, until another channel message arrives. The editor sends controller 119 for that.',
  ],
};
def._test = { stateOf, single, multi, global, memory, listen, readMemory, rewrite, sendChanges, libraryItems, simulate, different };
export default def;
