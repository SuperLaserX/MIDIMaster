// Twisted Electrons TWISTfm (firmware 3.3): two OPL3 chips, eight analogue filters, presets as files on its card. Its
// sound and messages: -twistfm-data.js; its controls: -twistfm-params.js; docs/devices/twisted-electrons-twistfm.md.
//
// Over MIDI the sound playing is read, changed and sent whole (with its steps and links); the presets of the card are
// listed, loaded, stored, copied and renamed by their names. No message deletes a file.

import { ask, inTurn } from './black-corporation-kx.js';
import { algorithmCard, algorithmGallery } from './yamaha-dx-draw.js';
import { partsDump } from '../generic/partsdump.js';
import * as M from './twisted-electrons-twistfm-data.js';
import * as P from './twisted-electrons-twistfm-params.js';
import { ALGORITHMS, algorithm1, algorithm2, toCommon, fromCommon } from './twisted-electrons-twistfm-translate.js';
import { simulate } from './twisted-electrons-twistfm-sim.js';

const { AT, CMD, FILE } = M;
const u8 = (m) => Uint8Array.from(m);
const NO_ANSWER = 'The TWISTfm did not answer. Check the connection in both directions, and that it has firmware 3.3 and MIDI Engine 3.0.';

// ------------------------------------------------------------------ what the unit sends by itself
// `sent`: what the editor changed last, by name: the unit repeats each change, and an old repeat must not move a control back.
const heard = { g: null, off: null, sent: new Map(), whole: 0, own: 0 };
const now = () => (typeof performance !== 'undefined' ? performance.now() : 0);
const note = (key) => heard.sent.set(key, now());
const ours = (key) => now() - (heard.sent.get(key) ?? -1e9) < 700 || now() < heard.whole;
/** One change from the unit's panel into the editor's data; true when something moved. */
function take(g, m) {
  const d = g.objectData?.sound, s = g.objectData?.global;
  if (m.kind === 'setting') { if (!s || ours(`s${m.n}`) || !(m.n in M.SETTING_LIMITS)) return null; s[m.n] = m.value; return 'global'; }
  if (!d) return null;
  if (m.kind === 'param') { if (ours(`p${m.param}`)) return null; if (m.param === 208) M.setTempo(d, m.value); else if (m.param < M.PARAMS) d[m.param] = m.value; else return null; return 'sound'; }
  if (m.kind === 'step') { if (ours(`n${m.step}`)) return null; M.setStep(d, m.step, m.note, m.gate); return 'sound'; }
  if (m.kind === 'link') { if (ours(`l${m.param}`)) return null; m.depth.forEach((x, i) => M.setLink(d, m.param, i, (m.mask >> i) & 1, x)); return 'sound'; }
  if (m.kind === 'control') { if (ours(`c${m.id}`)) return null; if (m.id === M.CONTROL.gate) d[AT.gate] = m.value; else if (m.id === M.CONTROL.time) d[AT.time] = m.value; else return null; return 'sound'; }
  return null;
}
function follow(g) {
  if (heard.g === g) return;
  heard.off?.(); Object.assign(heard, { g, off: null, own: 0, whole: 0 }); heard.sent.clear();
  if (!g.transport?.on) return;
  let drawn = null; const which = new Set();
  const off = g.transport.on('sysex', (raw) => {
    if (g.client?.hold || heard.own) return;
    const m = M.parse(raw);
    if (!m) return;
    if (m.kind === 'changed') { if (now() >= heard.whole) g.toast?.('The TWISTfm plays another preset. Press Get from device.', 'info', 5000); return; }
    const k = take(g, m);
    if (!k) return;
    which.add(k);
    drawn ??= setTimeout(() => { drawn = null; for (const x of which) g.emit?.('object', x); which.clear(); }, 80);
  });
  heard.off = () => { off?.(); clearTimeout(drawn); };
}
/** Something the editor itself asks for: what comes is not a change on the panel. */
async function own(g, run) { follow(g); heard.own++; try { return await run(); } finally { heard.own--; } }

// ------------------------------------------------------------------ reading
/** Send one request and take messages until `take` says it has all (true). */
function gather(g, msg, take_, timeout = 2500) {
  return new Promise((resolve, reject) => {
    let off = null, timer = null;
    const end = (f, v) => { clearTimeout(timer); off?.(); f(v); };
    const wait = () => { clearTimeout(timer); timer = setTimeout(() => end(reject, new Error(NO_ANSWER)), timeout); };
    off = g.transport.on('sysex', (raw) => {
      const m = M.parse(raw);
      if (!m) return;
      if (m.kind === 'error') { end(reject, new Error('The TWISTfm did not take the request.')); return; }
      const r = take_(m);
      if (r === true) end(resolve); else if (r !== undefined) wait();
    });
    wait();
    Promise.resolve(g.client.send(msg)).catch((err) => end(reject, err));
  });
}
async function askOne(g, msg, pick, timeout = 1500) {
  try { return await ask(g, msg, (raw) => { const m = M.parse(raw); return m && pick(m) ? m : null; }, timeout); } catch (err) {
    if (err?.cancelled) throw err;
    throw new Error(NO_ANSWER);
  }
}
/** The sound playing, whole: the preset, two controls, the links, the steps. */
async function readSound(g) {
  return own(g, async () => {
    const d = M.initSound();
    M.putPreset(d, (await askOne(g, M.PRESET_REQUEST, (m) => m.kind === 'preset')).bytes);
    for (const [id, at] of [[M.CONTROL.gate, AT.gate], [M.CONTROL.time, AT.time]]) d[at] = (await askOne(g, M.cmd(CMD.control, id), (m) => m.kind === 'control' && m.id === id)).value;
    await gather(g, M.cmd(CMD.links, 5), (m) => { if (m.kind !== 'links') return undefined; for (const l of m.links) if (M.TARGETS.includes(l.param)) M.setLink(d, l.param, l.source, 1, l.depth); return m.last || null; });
    let n = 0;
    await gather(g, M.cmd(CMD.steps), (m) => { if (m.kind !== 'step') return undefined; M.setStep(d, m.step, m.note, m.gate); return ++n === M.STEPS || null; });
    return d;
  });
}
/** The whole sound: the preset, then every link, the two controls and every step. */
export function soundMessages(data) {
  const d = M.safe(data);
  return [M.presetMessage(d), ...M.TARGETS.map((p) => M.linkMessage(d, p)), M.setControl(M.CONTROL.gate, d[AT.gate]), M.setControl(M.CONTROL.time, d[AT.time]), ...Array.from({ length: M.STEPS }, (_, i) => M.stepMessage(d, i))];
}
const sendWhole = (d) => { heard.whole = now() + 4000; return soundMessages(d); };

// ------------------------------------------------------------------ the presets on the card
const cards = new WeakMap(); // the editor's data -> { folders: [{ index, name }], files: Map(folder -> [name]) }
const cardOf = (ctx) => cards.get(ctx?.data) ?? null;
const CUT = 20; // the unit sends no more characters of a name
async function readFolders(g) {
  return own(g, async () => {
    const list = [];
    await gather(g, M.cmd(CMD.folders), (m) => { if (m.kind !== 'folders') return undefined; list.push(...m.list); return m.last || null; });
    const was = cards.get(g.objectData), card = { folders: list, files: new Map() };
    if (was) for (const f of list) { const o = was.folders.find((x) => x.name === f.name); if (o && was.files.has(o.index)) card.files.set(f.index, was.files.get(o.index)); }
    cards.set(g.objectData, card);
    return card;
  });
}
async function readFiles(g, folder) {
  return own(g, async () => {
    const list = [];
    await gather(g, M.cmd(CMD.files, folder & 127, folder >> 7), (m) => { if (m.kind !== 'files' || m.folder !== folder) return undefined; for (const f of m.list) list[f.index] = f.name; return m.last || null; });
    const card = cards.get(g.objectData);
    card?.files.set(folder, list);
    return list;
  });
}
const plainName = (f) => String(f).replace(M.TFM, '');
/** A slot's file: its path where both names are whole, else its two numbers. */
function fileOf(ctx, b, i) {
  const card = cardOf(ctx), folder = card?.folders.find((f) => f.index === b)?.name, name = card?.files.get(b)?.[i];
  if (!folder || !name) return null;
  return { folder, name, path: folder.length < CUT && name.length < CUT ? M.path(folder, name) : null };
}
const at4 = (b, i) => [b & 127, b >> 7, i & 127, i >> 7];
const loadMessage = (ctx, b, i) => { const f = fileOf(ctx, b, i); return f?.path ? M.fileMessage(FILE.load, '', f.path) : M.cmd(CMD.load, ...at4(b, i)); };
const isDone = (m) => m.kind === 'file' || m.kind === 'place';
/** Send a file command and wait for the unit's answer; a refusal is an error with its reason. */
let tag = 1;
async function fileCommand(g, msg) {
  const ask_ = u8(msg), file = ask_[5] === CMD.file;
  if (file) { tag = 2 + (tag % 120); ask_[6] = tag; } // the answer carries it: a late answer to something else does not count
  const m = await own(g, () => askOne(g, ask_, (x) => (file ? x.kind === 'file' && x.tag === tag && x.op === ask_[7] : x.kind === 'place' && x.op === (ask_[5] === CMD.save ? 1 : 0)), 6000)), why = refusalOf(m);
  if (why) throw Object.assign(new Error(`${why}.`), { refused: why });
}
const refusalOf = (m) => {
  if (m?.kind === 'place' && m.status) return ['', 'the folder is not there', 'the preset is not there', 'the card did not take it'][m.status] ?? `error ${m.status}`;
  if (m?.kind !== 'file' || !m.status) return null;
  return { 2: 'the file is not on the card', 4: 'a file or folder with this name is there already', 5: 'the name is not one it can use' }[m.status] ?? 'the card did not take it';
};
/** A folder that is there already is as good as made, when a whole card is sent back. */
const hasFolder = (raw) => { const m = M.parse(raw); return m?.kind === 'file' && m.op === FILE.folder && m.status === 4; };
const fileNames = new WeakMap(); // a sound read from or stored in a slot -> the name of its file

const redraw = (g) => { g.emit?.('refresh'); g.emit?.('object', 'sound'); };
/** What a person typed as a name for a file or a folder; null when nothing is left of it. */
export const cleanName = (t, most = 16) => String(t ?? '').replace(M.TFM, '').replace(/[^A-Za-z0-9 _-]/g, '').trim().slice(0, most) || null;
const folderField = (card, value) => ({ key: 'folder', label: 'Folder', type: 'select', value: String(value), options: card.folders.map((f) => ({ value: String(f.index), label: f.name })) });
const theCard = async (g) => { const c = await readFolders(g); if (!c.folders.length) throw new Error('There is no folder on the card. Make one first: New folder.'); return c; };
async function relist(g, ...folders) {
  await readFolders(g);
  for (const f of new Set(folders)) { const list = await readFiles(g, f); list.forEach((n, i) => g.setSlotName?.('sound', f, i, plainName(n))); }
  redraw(g);
}
async function saveAsNew(api) {
  const { g } = api, card = await theCard(g);
  const r = await api.form('Save as a new preset', [{ key: 'name', label: 'Name', type: 'text', value: M.name(api.data) || 'NEW', maxlength: 16 }, folderField(card, card.folders[0].index)], 'Save', 'The display shows the first four characters.');
  if (!r) return;
  const name = cleanName(r.name), folder = card.folders.find((f) => String(f.index) === r.folder);
  if (!name) { api.toast('Type a name: letters, numbers, space, - and _.', 'warn'); return; }
  const d = M.safe(api.data); M.setName(d, name.slice(0, 4));
  await inTurn(g, sendWhole(d));
  await fileCommand(g, M.fileMessage(FILE.create, '', M.path(folder.name, `${name}.tfm`)));
  await relist(g, folder.index);
  api.toast(`Saved as ${folder.name}, ${name}.`, 'good');
}
async function newFolder(api) {
  const r = await api.form('New folder', [{ key: 'name', label: 'Name', type: 'text', value: '', maxlength: 16 }], 'Make');
  if (!r) return;
  const name = cleanName(r.name);
  if (!name) { api.toast('Type a name: letters, numbers, space, - and _.', 'warn'); return; }
  await fileCommand(api.g, M.fileMessage(FILE.folder, '', `/${name}`));
  await relist(api.g);
  api.toast(`Folder ${name} made.`, 'good');
}
async function moveFile(api) {
  const { g } = api, card = await theCard(g);
  const from = await api.form('Copy or rename a preset', [folderField(card, card.folders[0].index)], 'Next', 'The folder it is in.');
  if (!from) return;
  const b = Number(from.folder), files = await readFiles(g, b);
  if (!files.length) { api.toast('This folder is empty.', 'warn'); return; }
  const r = await api.form('Copy or rename a preset', [
    { key: 'file', label: 'Preset', type: 'select', value: '0', options: files.map((n, i) => ({ value: String(i), label: plainName(n) })) }, { key: 'what', label: 'Do', type: 'select', value: 'move', options: [{ value: 'move', label: 'Rename or move' }, { value: 'copy', label: 'Copy' }] },
    { key: 'name', label: 'New name', type: 'text', value: '', maxlength: 16 }, folderField(card, b)], 'OK', 'It replaces no file. A copy has everything, the user waves too.');
  if (!r) return;
  const f = fileOf(g.ctx, b, Number(r.file)), to = card.folders.find((x) => String(x.index) === r.folder), name = cleanName(r.name) ?? cleanName(f?.name);
  if (!f?.path || to.name.length >= CUT) { api.toast('This name is too long for a file command. Use the computer for it.', 'warn', 6000); return; }
  await fileCommand(g, M.fileMessage(r.what === 'copy' ? FILE.copy : FILE.rename, f.path, M.path(to.name, `${name}.tfm`)));
  await relist(g, b, to.index);
  api.toast(`${r.what === 'copy' ? 'Copied to' : 'Now'} ${to.name}, ${name}.`, 'good');
}

// ------------------------------------------------------------------ the sound playing
const level = (d, op) => (d[P.OPS[op - 1].level] >> 2) / 63;
const ALG_NOTE = 'How the four operators of layer 1 connect: those on the output line are heard, the others change the operator below them. Operator 1 has the feedback.';
const STEP_NOTE = 'Each step sets a note and its gate. Key down starts the note, Tie holds it, Key up ends it.';
const LINK_NOTE = 'What each source moves, and how far: -20 to +20.';
const CYCLES = 'Eight cycles that repeat while Loop is on. Skip holds the value for a cycle, Flip turns the cycle upside down.';
const groupInfo = {
  'Layer 1': { wide: true, note: ALG_NOTE, draw: ({ data }) => algorithmCard({ algorithms: ALGORITHMS, current: algorithm1(data), level: (op) => level(data, op) }) },
  'Layer 2': { note: 'Operators 5 and 6. Operator 5 has the feedback.' },
  'Arpeggiator steps': { note: 'Skip leaves the step out. Tie joins it to the step before.' },
  Pressure: { note: 'From aftertouch. The Links section sets what it moves.' },
  'Mod wheel': { note: 'The unit learns the fader too: MODW in its MIDI menu.' },
  Ribbon: { note: 'The destination of Morph is set on the unit only.' },
  ...Object.fromEntries([1, 2, 3].map((n) => [`LFO ${n} cycles`, { note: CYCLES }])),
  ...Object.fromEntries(P.STEP_GROUPS.map(([g]) => [g, { note: STEP_NOTE, steps: { lanes: { note: 'Note', gate: 'Gate' }, end: 'seqLength', zero: { note: 0, gate: 0 }, short: { note: Array.from({ length: 129 }, (_, v) => (v ? P.noteText(v) : '·')), gate: ['▼', '—', '▲'] } } }])),
  ...Object.fromEntries(P.LINK_TITLES.map((g, i) => [g, { note: i ? '' : LINK_NOTE }])),
};
function sendParam(p, _v, d) {
  if (p.linkOf !== undefined) { note(`l${p.linkOf}`); return M.linkMessage(d, p.linkOf); }
  if (p.step !== undefined) { note(`n${p.step}`); return M.stepMessage(d, p.step); }
  if (p.controlId) { note(`c${p.controlId}`); return M.setControl(p.controlId, d[p.offset]); }
  const one = (n, v = d[n]) => { note(`p${n}`); return M.setParam(n, v); };
  if (p.key === 'tempo') return one(208, M.tempo(d));
  if (p.param === 140) return [one(0), one(140)];
  if (p.param === 130 || p.param === 113) return [one(p.param === 130 ? 113 : 130), one(p.param)];
  if (p.param === 79 && d[79] === 1) return [one(79), one(125), one(103)];
  return one(p.param);
}
const soundObj = {
  key: 'sound', page: 'Sound', icon: '◆', label: 'Sound', size: M.SOUND_SIZE, init: M.initSound, params: P.SOUND, sections: P.SECTIONS, layout: P.LAYOUT, groupInfo, cols: 3, needs: 'sysex',
  name: M.name, nameField: { length: 4, get: M.name, set: (d, s) => { M.setName(d, s); return d; }, send: (d) => Array.from({ length: 4 }, (_, i) => M.setParam(209 + i, d[AT.name + i])), help: 'Letters, digits, spaces and the usual punctuation; a stored preset is listed by the name of its file' },
  galleries: [algorithmGallery({ algorithms: ALGORITHMS, param: 'algo1', level, note: `${ALG_NOTE} Shading: the operator levels.` })],
  note: 'Changes play at once and are not stored. The user waves, the Morph destination and the fader moves in the steps stay on the unit: MIDI does not reach them.',
  fetch: async ({ g }) => { const d = await readSound(g); try { if (!cardOf(g.ctx)) { await readFolders(g); redraw(g); } } catch (err) { if (err?.cancelled) throw err; } return d; },
  sendParam,
  sendAll: { label: 'Send to the sound playing', title: 'The whole sound, 3 seconds; nothing is stored', needs: 'sysex', memory: false, build: sendWhole },
  toSyx: (d) => soundMessages(d),
  fromSyx: (msgs) => soundsIn(msgs)[0]?.data ?? null,
  actions: [
    { label: 'Init', title: 'A plain sound: operator 4 alone', needs: 'sysex', run: (api) => { const d = M.initSound(); api.setData(d); api.send(sendWhole(d)); } },
    { label: 'Save as a new preset...', title: 'A new file on the card; no preset is replaced', needs: 'reply', run: saveAsNew },
    { label: 'Copy or rename a preset...', title: 'Files on the card', needs: 'reply', run: moveFile },
    { label: 'New folder...', title: 'A folder for presets on the card', needs: 'reply', run: newFolder },
  ],
  slots: {
    label: 'Presets on the card', needs: 'reply', recallNeeds: 'sysex', storeNeeds: 'sysex',
    banks: (ctx) => { const f = cardOf(ctx)?.folders; return f?.length ? f.map((x) => [x.index, x.name]) : [[0, 'First folder']]; },
    count: (b, ctx) => cardOf(ctx)?.files.get(b)?.length ?? 0, slotLabel: (_b, i) => String(i + 1).padStart(2, '0'),
    name: (d) => fileNames.get(d) ?? M.name(d), writable: () => true,
    note: (b, ctx) => (cardOf(ctx)?.files.get(b) ? 'Play and Edit load the preset: changes that are not stored are lost.' : 'Press Read names to list this folder.'),
    recall: (b, i, ctx) => { heard.whole = now() + 3000; return loadMessage(ctx, b, i); },
    fetch: async ({ g, ctx }, b, i) => {
      const f = fileOf(ctx, b, i);
      heard.whole = now() + 6000;
      await fileCommand(g, loadMessage(ctx, b, i));
      const d = await readSound(g);
      if (f) { M.setName(d, plainName(f.name).slice(0, 4)); fileNames.set(d, plainName(f.name)); } // the unit reads the name inside the file two characters late
      return d;
    },
    scanBank: async ({ g }, b, onName) => { if (!cardOf(g.ctx)) await readFolders(g); const list = await readFiles(g, b); list.forEach((n, i) => onName(i, plainName(n))); redraw(g); },
    namesOnOpen: true,
    store: (b, i, ctx, d) => {
      const f = fileOf(ctx, b, i);
      if (!f) throw new Error('Read the names of this folder first.');
      fileNames.set(d, plainName(f.name));
      return [...sendWhole(d), f.path ? M.fileMessage(FILE.replace, '', f.path) : M.cmd(CMD.save, ...at4(b, i))];
    },
    storeQuestion: (b, i, ctx) => `Replace the preset ${plainName(fileOf(ctx, b, i)?.name ?? i + 1)} on the card with this sound? Its user waves, Morph destination and fader moves become those of the preset that plays now.`,
  },
  generator: { exclude: (p) => p.linkOf !== undefined || p.step !== undefined || ['tempo', 'volume', 'tune', 'octaveSteps', 'transpose2', 'arpOn', 'seqOn', 'wheelAt', 'ribAt', 'inputLevel', 'bendUp', 'bendDown'].includes(p.key) },
  toCommon, fromCommon,
};

// ------------------------------------------------------------------ the settings
const globalObj = {
  key: 'global', page: 'Settings', icon: '⚙', label: 'Settings', size: M.SETTINGS_SIZE, init: M.initSettings, params: P.SETTINGS, layout: P.SETTINGS_LAYOUT, cols: 2, name: () => '', needs: 'sysex',
  note: 'The unit keeps each change at once, on its card.',
  fetch: ({ g }) => own(g, async () => { const d = M.initSettings(), got = new Set(); await gather(g, M.cmd(CMD.settings), (m) => { if (m.kind !== 'setting') return undefined; d[m.n] = m.value; got.add(m.n); return M.SETTINGS.every((n) => got.has(n)) || null; }); return d; }),
  sendParam: (p, _v, d) => { note(`s${p.setting}`); return M.setSetting(p.setting, d[p.setting]); },
  sendAll: { label: 'Send', title: 'Every setting except the MIDI channel', needs: 'sysex', memory: true, build: (d) => M.SETTINGS.filter((n) => n !== 2).map((n) => { note(`s${n}`); return M.setSetting(n, Math.max(M.SETTING_LIMITS[n][0], Math.min(M.SETTING_LIMITS[n][1], d[n]))); }) },
  toSyx: (d) => M.SETTINGS.map((n) => M.setSetting(n, d[n])),
  fromSyx: (msgs) => settingsIn(msgs)?.data ?? null,
  mainlib: false,
};

// ------------------------------------------------------------------ files and dumps
/** The sounds in a list of messages: a preset message starts one; its links, steps and controls follow; a file command names it. */
export function soundsIn(msgs) {
  const out = []; let now_ = null;
  for (const raw of msgs) {
    const m = M.parse(raw);
    if (!m) continue;
    if (m.kind === 'preset') { now_ = { data: M.putPreset(M.initSound(), m.bytes), msgs: [raw], file: null, folder: null }; out.push(now_); continue; }
    if (!now_) continue;
    const d = now_.data;
    if (m.kind === 'link') m.depth.forEach((x, s) => { if (M.TARGETS.includes(m.param)) M.setLink(d, m.param, s, (m.mask >> s) & 1, x); });
    else if (m.kind === 'links') for (const l of m.links) { if (M.TARGETS.includes(l.param) && l.source < M.SOURCES) M.setLink(d, l.param, l.source, 1, l.depth); }
    else if (m.kind === 'step') M.setStep(d, m.step, m.note, m.gate);
    else if (m.kind === 'control' && m.id === M.CONTROL.gate) d[AT.gate] = m.value;
    else if (m.kind === 'control' && m.id === M.CONTROL.time) d[AT.time] = m.value;
    else if (m.kind === 'command' && m.cmd === CMD.file && m.body[1] === FILE.create) {
      const at = 3 + m.body[2], t = String.fromCharCode(...m.body.slice(at + 1, at + 1 + m.body[at])), x = /^\/([^/]+)\/(.+)$/.exec(t);
      if (x) { now_.folder = x[1]; now_.file = plainName(x[2]); }
      now_.msgs.push(raw); now_ = null; continue;
    } else continue;
    now_.msgs.push(raw);
  }
  for (const s of out) s.data = M.safe(s.data);
  return out;
}
const settingsIn = (msgs) => { const l = msgs.map((r) => [M.parse(r), r]).filter(([m]) => m?.kind === 'setting' && m.n in M.SETTING_LIMITS); if (!l.length) return null; const d = M.initSettings(); for (const [m] of l) d[m.n] = Math.max(M.SETTING_LIMITS[m.n][0], Math.min(M.SETTING_LIMITS[m.n][1], m.value)); return { data: d, msgs: l.map(([, r]) => r) }; };
function libraryItems(msgs) {
  const s = settingsIn(msgs);
  return [
    ...soundsIn(msgs).map((x, i) => ({ key: `sound${i}`, label: x.folder ?? 'Sound', name: x.file ?? M.name(x.data), object: 'sound', data: x.data, msgs: x.msgs })),
    ...(s ? [{ key: 'settings', label: 'Settings', name: '', object: 'global', data: s.data, msgs: s.msgs }] : []),
  ];
}
const joined = (list) => u8(list.flatMap((m) => Array.from(m)));
/** The whole card as messages that put it back: each folder, then each preset as a new file. */
const dumpSpec = (g) => ({
  text: 'The settings and every preset on the card, about 3 seconds for each. The unit plays each preset once.', name: 'The card', what: 'the presets', empty: 'There is no preset on the card.',
  notes: 'TWISTfm: its settings and the presets of its card, without user waves, Morph destinations and fader moves. Sent back, each preset becomes a new file; a file with the same name stays as it is.',
  around: async (run) => { const before = await readSound(g); try { await run(); } finally { await inTurn(g, sendWhole(before)); } },
  plan: async () => {
    const card = await readFolders(g), out = [{ label: 'Settings', read: async () => joined(globalObj.toSyx(await globalObj.fetch({ g }))) }];
    for (const f of card.folders) {
      const files = await readFiles(g, f.index);
      out.push({ label: `Folder ${f.name}`, read: async () => M.fileMessage(FILE.folder, '', `/${f.name}`) });
      files.forEach((n, i) => out.push({ label: `${f.name}: ${plainName(n)}`, read: async () => joined([...soundMessages(await soundObj.slots.fetch({ g, ctx: g.ctx }, f.index, i)), M.fileMessage(FILE.create, '', M.path(f.name, n))]) }));
    }
    return out;
  },
});
/** Files that messages would write on the card. */
const writes = (msgs) => msgs.filter((r) => { const m = M.parse(r); return m?.kind === 'command' && (m.cmd === CMD.save || (m.cmd === CMD.file && [FILE.create, FILE.replace, FILE.rename].includes(m.body[1]))); }).length;
export function sendQuestion(msgs) {
  const n = writes(msgs), s = settingsIn(msgs);
  if (!n && !s) return null;
  return { title: 'Send to the TWISTfm', text: [n ? `This writes ${n} preset${n > 1 ? 's' : ''} on the card.` : '', s ? 'This replaces the settings of the unit.' : ''].filter(Boolean).join(' '), more: 'A preset whose name is there already stays as it is, and the unit reports an error for it.' };
}

const TEXT = { preset: 'the sound playing', request: 'request for the sound playing', links: 'the links', link: 'one link', step: 'one step', param: 'one value', setting: 'one setting', control: 'one control', folders: 'the folders', files: 'the presets of a folder', file: 'answer to a file command', place: 'answer to a load or a save', changed: 'another preset plays', error: 'a command it did not take', command: 'a command' };
const isOwn = (raw) => !!M.parse(raw);
const NOT_DATA = new Set(['error', 'changed', 'request', 'file', 'place', 'folders', 'files']);
export default {
  simulate,
  // a preset message builds the whole sound; a file command waits for the card
  gapAfter: (b) => { if (b[0] !== 0xf0) return 0; if (b[1] === 0) return 60; const c = b[5]; return c === CMD.file || c === CMD.load || c === CMD.save ? 400 : c === CMD.setLink || c === CMD.setStep ? 5 : 3; },
  coverage: 'Edits every value of a preset that MIDI reaches: both layers, the filter, the LFOs, all links, the arpeggiator and the 128 steps, and the settings. Lists, loads, stores, copies and renames the presets on the card. Checked with its own firmware in an emulator, not yet on hardware.',
  sysex: { manufacturer: M.HEAD.slice(1, 2), deviceIdDefault: 0 }, deviceId: false, identity: false,
  unitSetup: [
    { name: 'Firmware', value: '3.3 or later', where: 'the display at power-on', need: 'everything in this editor.' },
    { name: 'MIDI Engine', value: '3.0 or later', where: 'the maker\'s update for the MIDI part', need: 'everything in this editor.', more: 'The unit has a second processor for MIDI with its own update. Older versions do not pass these messages.' },
    { name: 'Card', value: 'In the unit, with a folder', where: 'the microSD slot', need: 'presets and settings.', more: 'Presets are files in folders of the card. The editor can make a folder.' },
  ],
  status: (g) => { follow(g); return []; },
  refusal: (raw) => (hasFolder(raw) ? null : refusalOf(M.parse(raw))),
  awaitOnSend: (raw) => { const m = M.parse(raw); return m?.kind === 'command' && [CMD.file, CMD.save].includes(m.cmd) ? { timeout: 6000, answer: (r) => { const x = M.parse(r); return !!x && isDone(x); }, ok: (r) => hasFolder(r) || !refusalOf(M.parse(r)) } : null; },
  describe: (raw) => { const m = M.parse(raw); return m ? `TWISTfm: ${TEXT[m.kind]}` : null; },
  recognise: (raw) => { const m = M.parse(raw); return !!m && !NOT_DATA.has(m.kind); }, isOwn, isRequest: (raw) => { const m = M.parse(raw); return m?.kind === 'request' || (m?.kind === 'command' && ![CMD.file, CMD.save].includes(m.cmd)); },
  sendQuestion,
  prefer: (msgs) => (msgs.some((m) => M.parse(m)) ? 2 : 0.5),
  deviceIds: ['twisted-electrons-twistfm'],
  libraryItems,
  objects: [soundObj, globalObj],
  requests: [{ label: 'The sound playing', bytes: () => M.PRESET_REQUEST, needs: 'reply' }, { label: 'Settings', bytes: () => M.cmd(CMD.settings), needs: 'reply' }],
  completeDump: (g) => partsDump(g, dumpSpec(g)), missingParts: (g, entry) => partsDump(g, dumpSpec(g), entry), completeDumpTitle: 'Read the settings and every preset on the card and save them in the Branch Library',
  midiNotes: [
    'The whole sound: F0 00 21 7F 00 03 <214 bytes, seven in eight> F7. F0 00 21 7F 00 06 F7 asks for it.',
    'One value: F0 7D 54 57 30 06 <parameter low, high> <value low, high> F7. The unit answers with 15 and the value it took.',
    'It does not check the whole-sound message: values past their limits can stop the unit. The editor holds every value inside them.',
    'For 45 seconds after such a message the unit sends its own panel moves in the same form.',
  ],
};
export const _test = { heard, follow, take, readSound, readFolders, readFiles, fileOf, saveAsNew, newFolder, moveFile, dumpSpec, algorithm2 };
