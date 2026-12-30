// Technics SX-WSA1 / SX-WSA1R (1995): 64 voices, sampled drivers through modelled resonators, up to four tones in a sound,
// 32 parts, 256 user sounds, 4 user drum kits, 128 combinations. How it was found, and what the unit's own program does with
// each message: docs/devices/technics-wsa1.md; tests/technics-wsa1*.test.js.
//   One setting: a write to its address. A sound or kit is taken only while the unit shows an EDIT SOUND page; the unit
//   answers a read at any time. The user memory goes as one bulk dump: sent from the play page, taken on SYSEX BULK DUMP.
import { compatibleIds } from '../../core/mainlib/compatible.js';
import { h, clear, toast, confirmDialog, pickFiles, downloadBlob, shortNote, splitSysex } from '../../core/ui/dom.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { requestAndRecord, syxBytes } from '../generic/fulldump.js';
import * as D from './technics-wsa1-data.js';
import * as P from './technics-wsa1-params.js';
import * as I from './technics-wsa1-init.js';
import { simulate as simulateUnit } from './technics-wsa1-sim.js';
import { toCommon, fromCommon, kitToCommon, kitFromCommon, combiToCommon, combiFromCommon } from './technics-wsa1-translate.js';

const FAMILY = 'technics-wsa1', NAME = 'WSA1', { AT, CMD } = D;
const PART1 = D.A(0, 0x20, 0), wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
/** What this page set holds beside the edited data: the drum key shown, and the copies of the user memory. */
const unit = { g: null, note: 36, users: null, groups: null, combis: null, combi: 0, timers: new Map() };
const EDIT_PAGE = 'On the unit: select the sound and press EDIT SOUND. On other pages it does not take changes.';
const BULK_PAGE = 'On the unit: press MIDI, then select SYSEX BULK DUMP. Leave that page open until the end.';

// ------------------------------------------------------------------ reading
const isReply = (addr) => (raw) => { const m = D.parse(raw); return m?.cmd === CMD.write && m.addr === addr; };
const read = (api, addr, size) => api.request(D.ask(addr, size), isReply(addr), (raw) => D.parse(raw).data);
// A request must stay inside one section of the sound: past the end of a section the unit answers with old or missing bytes.
const SOUND_BLOCKS = [[0, 100], [100, 35], [135, 2], [137, 1], [138, 1], [139, 1], [140, 61], [201, 7], [208, 9], [217, 1], [218, 80], ...[1, 2, 3].map((t) => [217 + 81 * t, 81]), ...[0, 1, 2, 3].map((t) => [541 + 43 * t, 43])];
const NOTE_BLOCKS = [[0, 1], [1, 63], [64, 43], [107, 43]];
async function readBlocks(api, base, blocks, size) { const d = new Uint8Array(size); for (const [o, n] of blocks) { const part = await read(api, base + o, n); if (part.length !== n) throw new Error('The answer of the unit is not complete. Read again.'); d.set(part, o); } return d; }
const readSound = (api) => readBlocks(api, AT.sound, SOUND_BLOCKS, D.SIZE);
/** A factory kit keeps the number of a drum sound without its group (0 for 80 to 95); here it always has it. */
const grouped = (d) => { for (let i = P.KIT_KEYS + 1; i < D.KIT; i += 2) if (d[i] < 16) d[i] |= 0x50; return d; };
const readKit = async (api) => grouped(await readBlocks(api, AT.kit, [[0, 79], [79, 2], [81, 1], [82, 1], [83, 1], [84, 61], [145, 7], ...Array.from({ length: 128 }, (_, n) => [P.KIT_KEYS + 2 * n, 2])], D.KIT));
const noteAt = (n) => AT.kit + D.KIT + n * D.NOTE;
const readNote = (api, n) => readBlocks(api, noteAt(n), NOTE_BLOCKS, D.NOTE);
/** The unit loads values of its own with some settings (an effect type, a resonator): they are read back a moment later. */
function readBack(key, base, o, n) {
  const g = unit.g; if (!g?.client || !g.connected) return;
  clearTimeout(unit.timers.get(key + o));
  unit.timers.set(key + o, setTimeout(async () => {
    try {
      const reply = await g.client.request(D.ask(base + o, n), { match: (_m, r) => isReply(base + o)(r), timeout: 1500 }), m = D.parse(reply.raw ?? reply), d = g.objectData?.[key];
      if (d && m) { const next = d.slice(); next.set(m.data, o); g.setObjectData(key, next); }
    } catch (err) { if (err?.cancelled) return; /* the unit shows another page or is off: the values stay as they are */ }
  }, 300));
}

// ------------------------------------------------------------------ writing a sound, a kit, a drum sound
/** The drum sound of a key: the unit takes the number first, then the group (0 to 15), and loads the sound. In another order it loads nothing. */
const keyWrites = (d, o) => [D.write(AT.kit + o, [d[o]]), D.write(AT.kit + o + 1, [d[o + 1] & 15])];
/** The bytes of a setting go one by one. A value of two bytes: the high one first and last, since the unit checks each step. */
function byteWrites(base, d, p) {
  const n = p.size || 1, o = p.offset;
  if (/^key\d+$/.test(p.key)) return keyWrites(d, o);
  return (n === 2 ? (p.littleEndian ? [o + 1, o, o + 1] : [o, o + 1, o]) : [o]).map((i) => D.write(base + i, [d[i]]));
}
function change(key, base) {
  // the settings of an effect are where its type has them: the parameter itself knows only the first layout
  return (p, _v, d) => { const b = typeof base === 'function' ? base() : base, out = byteWrites(b, d, p.dynamic ? { ...p, ...p.dynamic(d) } : p); if (p.reads) readBack(key, b, ...p.reads); return out; };
}
/** The whole of it: first what makes the unit load values of its own, then the rest; the words of the equalizers once more. */
function whole(base, d, first, words) {
  const used = new Set(first), out = first.map((o) => D.write(base + o, [d[o]]));
  for (let o = 0; o < d.length; o++) if (!used.has(o)) out.push(D.write(base + o, [d[o]]));
  for (const o of words) for (const i of [o + 1, o, o + 1]) out.push(D.write(base + i, [d[i]]));
  return out;
}
const fxWords = (d, blocks) => blocks.flatMap((at, i) => [...(i === 1 ? [] : [at + 17, at + 19]), ...(P.LAYOUTS[d[at]] ?? []).filter((s, k, a) => s.len === 2 && a.findIndex((x) => x.at === s.at) === k).map((s) => at + s.at)]);
const SOUND_FIRST = [...[0, 1, 2, 3].flatMap((t) => [219 + 81 * t, 220 + 81 * t]), ...[0, 1, 2, 3].map((t) => 552 + 43 * t), 140, 163, 186, 208];
export const soundMessages = (d) => whole(AT.sound, d, SOUND_FIRST, fxWords(d, [140, 163, 186]));
export const noteMessages = (n, d) => whole(noteAt(n), d, [20, 21, 43, 44, 75, 118], []);
const kitCommon = (d) => whole(AT.kit, d.slice(0, P.KIT_KEYS), [84, 107, 130], fxWords(d, [84, 107, 130]));
const kitKeys = (d) => Array.from({ length: 128 }, (_, n) => keyWrites(d, P.KIT_KEYS + 2 * n)).flat();
const ascii = (c) => c >= 32 && c < 128;
const nameField = (length, base) => ({ length, get: (d) => D.nameOf(d, 0, length), set: (d, t) => D.putName(d, t, 0, length), allow: ascii, help: `Up to ${length} characters.`,
  send: (d, _ctx, before) => { const b = typeof base === 'function' ? base() : base, out = []; for (let i = 0; i < length; i++) if (!before || before[i] !== d[i]) out.push(D.write(b + i, [d[i]])); return out; } });
const select = (place) => [D.write(PART1, place)];
/** Select a sound on part 1, wait for it, then read. */
async function selected(api, place, then) { api.send(select(place)); await wait(300); return then(); }
const envelope = (k, levels) => ({ envelope: { times: [`${k}A`, `${k}D1`, `${k}D2`, `${k}R`], levels, start: 0, sustain: 2 } });
const toneInfo = Object.fromEntries(['Amplitude envelope'].map((g) => [g, { note: 'Level and time values are 0 to 100.' }]));

const sound = {
  key: 'sound', page: 'Sound', icon: '◆', label: 'Sound', size: D.SIZE, init: I.initSound, params: P.SOUND, sections: P.SOUND_SECTIONS, cols: 3, groupInfo: toneInfo,
  name: (d) => D.nameOf(d), nameField: nameField(16, AT.sound),
  warning: EDIT_PAGE,
  note: 'Changes play at once. To keep the sound, press EDIT SOUND on the unit and select WRITE, or put it in the copy on the Memories page and send that.',
  fetch: readSound, sendParam: change('sound', AT.sound),
  sendAll: { label: 'Send', title: 'The whole sound to the edit memory (about 5 seconds)', memory: false, build: (d) => soundMessages(d) },
  toSyx: (d) => D.write(AT.sound, d), fromSyx: (msgs) => soundsIn(msgs)[0]?.data ?? null,
  actions: [{ label: 'Init', title: 'A plain sound of one tone', run: (api) => { const d = I.initSound(); api.setData(d); api.send(soundMessages(d)); } }],
  slots: {
    label: 'Sounds', banks: D.BANKS.map(([b, l]) => [b, l]), count: 128, slotLabel: (b, i) => D.placeText(b, i), recallNeeds: 'sysex', needs: 'reply',
    names: (b) => (unit.users && b[0] === 'U' ? Array.from({ length: 128 }, (_, i) => D.nameOf(unit.users, D.userSoundAt(i + (b === 'U2' ? 128 : 0)))) : null),
    scanNote: () => 'The unit selects each sound for a moment to read its name. This takes about a minute.',
    note: () => 'Part 1 plays the sound that you select. The unit writes single sounds from its own panel only: use WRITE on the unit, or the Memories page.',
    recall: (b, i) => select(D.BANKS.find((x) => x[0] === b)[2][i]),
    fetch: (api, b, i) => selected(api, D.BANKS.find((x) => x[0] === b)[2][i], () => readSound(api)),
    fetchName: (api, b, i) => selected(api, D.BANKS.find((x) => x[0] === b)[2][i], async () => D.nameOf(await read(api, AT.sound, 16))),
  },
  toCommon, fromCommon,
};

const KIT_PAGE = 'On the unit: select a drum kit and press EDIT SOUND. On other pages it does not take changes.';
const kit = {
  key: 'kit', page: 'Drum kit', icon: '●', label: 'Drum kit', size: D.KIT, init: I.initKit, params: P.KIT, sections: P.KIT_SECTIONS, cols: 3, name: (d) => D.nameOf(d), nameField: nameField(16, AT.kit),
  warning: KIT_PAGE, note: 'Choose the drum sound of each key here. A new choice replaces the drum sound of that key; edit it on the Drum sound page.', fetch: readKit, sendParam: change('kit', AT.kit),
  sendAll: { label: 'Send', title: 'The controllers, effects and the drum sound of each key', memory: false, build: (d) => [...kitCommon(d), ...kitKeys(d)] },
  toSyx: (d) => D.write(AT.kit, d), fromSyx: (msgs) => { const m = msgs.map((r) => D.parse(r)).find((x) => x?.cmd === CMD.write && x.addr === AT.kit && x.data.length === D.KIT); return m ? m.data : null; },
  slots: { label: 'Drum kits', banks: [['kits', 'ROM, user and expansion kits']], count: () => D.KITS.length, slotLabel: (_b, i) => D.KITS[i][0], needs: 'reply', recallNeeds: 'sysex', recall: (_b, i) => select(D.KITS[i][1]),
    scanNote: () => 'The unit selects each kit for a moment to read its name.', fetch: (api, _b, i) => selected(api, D.KITS[i][1], () => readKit(api)), fetchName: (api, _b, i) => selected(api, D.KITS[i][1], async () => D.nameOf(await read(api, AT.kit, 16))) },
  toCommon: kitToCommon, fromCommon: kitFromCommon,
};
const drum = {
  key: 'drum', page: 'Drum sound', icon: '◉', label: 'Drum sound', size: D.NOTE, init: I.initNote, params: P.DRUM, sections: P.DRUM_SECTIONS, cols: 3, name: (d) => D.nameOf(d, 0, 13), nameField: nameField(13, () => noteAt(unit.note)),
  target: { label: 'Key', title: 'The key of the drum kit that this page edits', options: () => Array.from({ length: 128 }, (_, n) => [n, `${P.noteName(n)} (${n})`]), value: () => unit.note,
    set: (v) => { unit.note = Number(v); const g = unit.g; if (g?.connected && g.client) readNote({ request: async (b, match, dec) => { const r = await g.client.request(b, { match: (_m, x) => match(x), timeout: 1500 }); return dec(r.raw ?? r); } }, unit.note).then((d) => g.setObjectData('drum', d, { fromUnit: true }), (err) => { if (!err?.cancelled) g.error?.(err, 'Drum sound'); }); } },
  warning: KIT_PAGE, note: 'One key of the selected drum kit. The changes go to the edit memory of the unit.', fetch: (api) => readNote(api, unit.note), sendParam: change('drum', () => noteAt(unit.note)),
  sendAll: { label: 'Send', title: 'The whole drum sound to the key selected here', memory: false, build: (d) => noteMessages(unit.note, d) },
  toSyx: (d) => D.write(noteAt(unit.note), d), fromSyx: (msgs) => { const m = msgs.map((r) => D.parse(r)).find((x) => x?.cmd === CMD.write && x.data.length === D.NOTE); return m ? m.data : null; },
  toCommon: (d) => kitToCommon(d, null, true), fromCommon: (c, base) => kitFromCommon(c, base, null, true),
};

// ------------------------------------------------------------------ parts and system
const codeBytes = (p, v) => (p.bytes ? p.bytes(v) : [v & 255]);
const valueOf = (p, b) => (/sound$/.test(p.key) && b.length === 3 ? D.codeOf(b) : b.length === 2 ? (b[0] & 64 ? 0x2000 : (b[0] << 7) | b[1]) : p.signed && b[0] > 127 ? b[0] - 256 : b[0]);
const sizeOf = (p) => (/^p\d+sound$/.test(p.key) ? 3 : /outBank$/.test(p.key) ? 2 : 1);
const isStep = (raw) => D.isOwn(raw), whole_ = (got) => got.some(D.isEnd);
/** A bulk dump: { blocks, msgs }, or null when the unit says no (it sends one only from its play page or the bulk page). */
async function bulk(g, addr, size, how = {}) {
  const r = await requestAndRecord({ transport: g.transport, client: g.client, ctx: g.ctx, refusal: def.refusal }, { label: '', bytes: () => D.ask(addr, size), accept: isStep, expect: whole_, timeout: 4000, quiet: 5000 }, how);
  if (r.refused || !whole_(r)) return null;
  return { blocks: D.blocksOf(r), msgs: r };
}
async function readDump(api) {
  const { g } = api, d = I.initDump(), b = await bulk(g, AT.system, D.DUMP), block = D.systemOf(b?.blocks);
  if (block) d.set(block);
  // in COMBINATION mode the unit sends no dump: the system and the parts of the combination are read one by one
  for (const p of P.DUMP_PARAMS) {
    if (block ? p.offset < D.DUMP : /^part(\d+)$/.test(p.section) && Number(p.section.slice(4)) > 8) continue;
    writeParam(d, p, valueOf(p, await read(api, p.address, sizeOf(p))));
  }
  if (!block) toast('The unit is not on its SOUND MODE play page: only parts 1 to 8 were read.', 'warn', 7000);
  return d;
}
const multi = {
  key: 'multi', mainlib: false, page: 'Parts and system', icon: '▤', label: 'Parts', size: P.DUMP_SIZE, init: I.initDump, params: P.DUMP_PARAMS, sections: P.DUMP_SECTIONS, sectionLabel: 'Part', cols: 3, name: () => '',
  note: 'In COMBINATION mode, parts 1 to 8 are those of the combination that plays. To keep them, write the combination on the unit.',
  fetch: readDump, sendParam: (p, v) => (p.address === undefined ? null : [D.write(p.address, codeBytes(p, v))]),
  multi: {
    page: 'MIDI channels', label: 'Parts', count: 32, section: (i) => `part${i + 1}`, partLabel: (i) => `Part ${i + 1}`,
    columns: [{ label: 'Sound', params: ['Sound'], role: 'patch' }, { label: 'Channel', params: ['MIDI channel'], role: 'channel' }, { label: 'MIDI in', params: ['MIDI in'], role: 'on' }, { label: 'Volume', params: ['Volume'] }, { label: 'Pan', params: ['Panning'] }],
    channels: Array.from({ length: 32 }, (_, i) => [i, `${i < 16 ? 'Port 1' : 'Port 2'}, channel ${(i & 15) + 1}`]),
    note: 'The channels work with MIDI > TOTAL MODE, INPUT MODE set to MULTI.',
  },
};

// ------------------------------------------------------------------ combinations and the user memory
const combi = {
  key: 'combi', toCommon: (d) => combiToCommon(d), fromCommon: (c, base) => combiFromCommon(c, base), page: 'Combination', icon: '▦', label: 'Combination', size: D.COMBI, init: I.initCombi, params: P.COMBI_PARAMS, sections: P.COMBI_SECTIONS, cols: 3, notLive: true, name: (d) => D.nameOf(d, 2),
  nameField: { length: 16, get: (d) => D.nameOf(d, 2), set: (d, t) => D.putName(d, t, 2), allow: ascii, help: 'Up to 16 characters.' },
  note: 'A stored combination. The unit takes them only all together: open one from the Memories page, put it back there, and send the copy. The Parts page edits the combination that plays.',
  actions: [{ label: 'Put in the copy', title: 'Puts it in the copy of the Memories page. Nothing goes to the unit yet.', run: (api) => { if (!unit.combis) { toast('Read the combinations on the Memories page first.', 'warn'); return; } unit.combis.set(api.data, D.combiAt(unit.combi)); toast(`Combination ${unit.combi + 1} is in the copy. Send it on the Memories page.`, 'good'); } }],
};
const AREAS = [
  { key: 'users', label: 'User sounds and kits', addr: AT.users, size: D.USER.size, seconds: 320, file: 'WSA1-user-sounds.syx', what: 'all 256 user sounds and 4 user drum kits' },
  { key: 'combis', label: 'Combinations', addr: AT.combis, size: 768 + D.COMBI * D.COMBIS, seconds: 105, file: 'WSA1-combinations.syx', what: 'all 128 combinations' },
];
const blocksFor = (a) => (!unit[a.key] ? null : a.key === 'users' ? [{ addr: a.addr, data: unit.users }] : [{ addr: a.addr, data: unit.groups }, { addr: a.addr + 768, data: unit.combis }]);
function keepBlocks(blocks) {
  const u = blocks.find((b) => b.addr === AT.users && b.size === D.USER.size), grp = blocks.find((b) => b.addr === AT.combis && b.size === 768), c = blocks.find((b) => b.addr === AT.combis + 768 && b.size === D.COMBI * D.COMBIS);
  if (u) unit.users = u.data; if (grp && c) { unit.groups = grp.data; unit.combis = c.data; }
  if (u || (grp && c)) unit.g?.emit?.('names', 'sound');
  return [u && 'user sounds', grp && c && 'combinations'].filter(Boolean);
}
function memoriesPage(root, g) {
  let gone = false, busy = false; const status = h('p.small');
  const say = (t) => { status.textContent = t; };
  const run = (what, f) => async () => { if (busy) return; busy = true; render(); try { const t = await f(); if (t) toast(t, 'good'); } catch (err) { if (!err?.cancelled) g.error(err, what); } finally { busy = false; } if (!gone) { say(''); render(); } };
  const get = async (a) => {
    say(`Reading: about ${Math.round(a.seconds / 60) || 1} minute${a.seconds > 90 ? 's' : ''}. Do not press keys on the unit.`);
    const r = await bulk(g, a.addr, a.size, { cancelled: () => gone });
    if (!r) throw new Error('The unit did not send its memory. Show the SOUND MODE play page or MIDI > SYSEX BULK DUMP on it.');
    if (!keepBlocks(r.blocks).length) throw new Error('The dump was not complete. Try again.');
    return `${a.label}: read`;
  };
  const put = async (a) => {
    if (!(await confirmDialog(`Send: ${a.label}`, `This replaces ${a.what} of the unit. ${BULK_PAGE} Memory protect must be off. Do not switch the unit off while it writes.`, 'Send', true))) return null;
    say('Asking the unit...');
    const list = D.bulkMessages(blocksFor(a)), isReady = (_m, r) => r[1] === 0x50 && r[2] === CMD.ready;
    try { await g.client.request(list[0], { match: isReady, timeout: 2500 }); } catch (err) { if (err?.cancelled) throw err; throw new Error(`The unit is not ready. ${BULK_PAGE}`); }
    for (let i = 1; i < list.length; i++) { if (gone && i === 1) return null; await g.client.send(list[i]); if (i % 20 === 0) say(`Sending: ${Math.round((100 * i) / list.length)} %`); }
    return `${a.label}: sent`;
  };
  const load = async () => { const [f] = await pickFiles('.syx'); if (!f) return null; const got = keepBlocks(D.blocksOf(splitSysex(await f.arrayBuffer()))); if (!got.length) throw new Error('There is no bulk dump of a WSA1 in this file.'); return `Opened: ${got.join(' and ')}. The unit still has its own.`; };
  const cell = (label, title, onclick) => h('button.btn.small', { style: { justifyContent: 'flex-start', minWidth: 0 }, title, disabled: busy, onclick }, h('span', { style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, label));
  const grid = (...x) => h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(12rem, 1fr))', gap: '2px 12px' } }, ...x);
  const sel = h('select', { 'aria-label': 'User sound to replace' }, Array.from({ length: 256 }, (_, n) => h('option', { value: n }, userText(n))));
  function render() {
    clear(root).append(h('div.card', h('h3', 'User memory'),
      ...AREAS.map((a) => h('div.row', h('span', { style: { minWidth: '11rem' } }, `${a.label}: ${unit[a.key] ? 'copy in the editor' : 'not read'}`),
        h('button.btn', { disabled: busy || !g.connected, title: `Reads ${a.what}`, onclick: run('Reading', () => get(a)) }, 'Read'), h('button.btn', { disabled: busy || !g.connected || !unit[a.key], title: `Replaces ${a.what} in the unit`, onclick: run('Sending', () => put(a)) }, 'Send…'),
        h('button.btn', { disabled: busy || !unit[a.key], onclick: () => downloadBlob(syxBytes(D.bulkMessages(blocksFor(a))), a.file) }, 'Save .syx'))),
      h('div.row', h('button.btn', { disabled: busy, onclick: run('Opening the file', load) }, 'Open .syx…')), status,
      shortNote('To read: show the SOUND MODE play page on the unit. To send: press MIDI and select SYSEX BULK DUMP on it. The unit sends and takes the whole memory only. Read it before you change something, and save the file.')));
    if (unit.users) root.append(h('div.card', h('h3', 'User sounds'), h('div.row', h('span', 'Put the sound of the Sound page in'), sel, h('button.btn', { disabled: busy, title: 'Changes the copy only', onclick: () => { const d = g.objectData?.sound; if (!d) { toast('The Sound page has no sound yet.', 'warn'); return; } unit.users.set(d, D.userSoundAt(Number(sel.value))); g.emit?.('names', 'sound'); toast(`${userText(Number(sel.value))} is in the copy. Send it to the unit when you are ready.`, 'good'); render(); } }, 'Put')),
      grid(...Array.from({ length: 256 }, (_, n) => cell(`${userText(n)}  ${D.nameOf(unit.users, D.userSoundAt(n))}`, 'Open on the Sound page (press Send there to hear it)', () => { const at = D.userSoundAt(n); if (unit.users[at] === 255) { toast('This place is empty.', 'warn'); return; } g.setObjectData('sound', unit.users.slice(at, at + D.SIZE)); g.nav('sound'); })))));
    if (unit.combis) root.append(h('div.card', h('h3', 'Combinations'), grid(...Array.from({ length: D.COMBIS }, (_, n) => cell(`${String(n + 1).padStart(3, '0')}  ${D.nameOf(unit.combis, D.combiAt(n) + 2)}`, 'Open on the Combination page', () => { unit.combi = n; g.setObjectData('combi', unit.combis.slice(D.combiAt(n), D.combiAt(n + 1))); g.nav('combi'); })))));
  }
  render(); return { destroy() { gone = true; } };
}
const userText = (n) => D.placeText(n < 128 ? 'U1' : 'U2', n & 127);

// ------------------------------------------------------------------ files
/** Sounds in messages: from a dump of the user memory, or a whole sound (also as the blocks that the unit answers with). */
function soundsIn(msgs) {
  const out = [], own = new Uint8Array(D.SIZE); let have = 0;
  for (const raw of msgs) { const m = D.parse(raw); if (m?.cmd !== CMD.write || m.addr < AT.sound || m.addr + m.data.length > AT.sound + D.SIZE) continue; own.set(m.data, m.addr - AT.sound); have += m.data.length; }
  if (have >= D.SIZE) out.push({ key: 'edit', label: 'Edit memory', data: own });
  for (const b of D.blocksOf(msgs)) if (b.addr === AT.users && b.size === D.USER.size) for (let n = 0; n < 256; n++) { const at = D.userSoundAt(n), d = b.data.slice(at, at + D.SIZE); if (d[0] !== 255) out.push({ key: `u${n}`, label: userText(n), data: d }); }
  return out;
}
const libraryItems = (msgs) => soundsIn(msgs).map((s) => ({ key: s.key, label: s.label, name: D.nameOf(s.data), object: 'sound', data: s.data, msgs: [D.write(AT.sound, s.data)] }));
/** A whole sound in one message is for files: the unit takes one byte in each message. */
function tidySend(msgs) {
  return msgs.flatMap((raw) => { const m = D.parse(raw); if (m?.cmd !== CMD.write || m.data.length < 4) return [raw]; if (m.addr === AT.sound && m.data.length === D.SIZE) return soundMessages(m.data); return Array.from(m.data, (v, i) => D.write(m.addr + i, [v])); });
}
const areasIn = (msgs) => [...new Set(msgs.map((r) => D.parse(r)).filter((m) => m?.cmd === CMD.bulk).map((m) => (m.addr === AT.users ? 'all user sounds and user drum kits' : m.addr >= AT.combis && m.addr < AT.sequencer ? 'all combinations' : m.addr === AT.system ? 'the system settings' : 'other memory')))];
const describe = (b) => {
  if (!D.isOwn(b)) return null; const m = D.parse(b);
  if (!m) return `${NAME}: ${{ [CMD.hello]: 'start of a dump', [CMD.ready]: 'ready for a dump', [CMD.faster]: 'dump received', [CMD.no]: 'request refused', [CMD.end]: 'end of a dump', [CMD.done]: 'end of a dump' }[b[2]] ?? 'message'}`;
  if (m.cmd === CMD.more) return `${NAME}: dump, next ${m.data.length} bytes`;
  const where = m.addr >= AT.kit && m.addr < AT.users ? 'drum kit' : m.addr >= AT.sound && m.addr < AT.kit ? 'sound' : m.addr === AT.users ? 'user sounds' : m.addr >= AT.combis && m.addr < AT.sequencer ? 'combinations' : m.addr >= AT.sequencer ? 'sequencer' : m.addr >= D.A(0, 0x20, 0) && m.addr < D.A(0, 0x40, 0) ? `part ${((m.addr >> 7) & 127) - 31}` : 'system';
  return `${NAME}: ${{ [CMD.ask]: 'request', [CMD.write]: 'data', [CMD.bulk]: 'dump' }[m.cmd]}, ${where}, ${m.size} byte${m.size > 1 ? 's' : ''}`;
};
for (const p of P.DUMP_PARAMS) { p.answer = (d) => { const v = readParam(d, p); return sizeOf(p) === 3 ? D.placeOf(v) : sizeOf(p) === 2 ? P.bankBytes(v) : [v & 255]; }; p.take = (d, b) => { const v = valueOf(p, b); writeParam(d, p, p.bytes && sizeOf(p) === 1 ? (v ? 0 : 1) : v); }; }

const def = {
  simulate: () => { const s = simulateUnit(); s.use(P.DUMP_PARAMS); Object.assign(unit, { g: null, note: 36, users: null, groups: null, combis: null, combi: 0 }); return s; },
  coverage: 'Edits all settings of a sound, a drum kit and each drum sound, the 32 parts, the system, the effects and the stored combinations. Selects sounds and kits, reads and sends the user memory. Checked with the program of the WSA1R (OS 2) in an emulator, not yet on hardware.',
  sysex: { manufacturer: [0x50], model: [] }, deviceId: false, identity: false, deviceIds: compatibleIds(FAMILY),
  isOwn: D.isOwn, recognise: D.follows,
  unitSetup: [
    { name: 'EXCLUSIVE', value: 'ON', where: 'MIDI > INPUT&OUTPUT FILTER', required: true, need: 'everything that this editor does.' },
    { name: 'MIDI 1 sockets', value: 'connected to this computer', where: 'Rear panel', required: true, need: 'dumps of the memories.', more: 'MIDI 2 takes no bulk dumps.' },
    { name: 'EDIT SOUND page', value: 'open', where: 'Panel, EDIT SOUND', required: true, need: 'changes to a sound or a drum kit.', more: 'With another page open the unit answers, but it does not take the changes. Parts and system work on every page.' },
    { name: 'SYSEX BULK DUMP page', value: 'open', where: 'MIDI > SYSEX BULK DUMP', when: 'you send user sounds', need: 'Send on the Memories page.' },
    { name: 'MEMORY PROTECT', value: 'OFF', where: 'SYSTEM > MANAGER > MEMORY PROTECT', when: 'you send user sounds', need: 'Send on the Memories page.' },
  ],
  refusal: (raw) => (D.isNo(raw) ? 'the unit refused the request. Show its SOUND MODE play page' : null),
  answer: (raw) => (raw[1] === 0x50 && raw[2] === CMD.hello ? Uint8Array.of(0xf0, 0x50, CMD.faster, 0x7e, 0xf7) : null),
  gapAfter: (raw) => (raw[0] === 0xf0 && raw[1] === 0x50 && raw[2] === CMD.hello ? 400 : 0), // it answers when it is ready, within 300 ms
  skipOnSend: (raw) => { const m = raw[1] === 0x50 ? D.parse(raw) : null; return m?.cmd === CMD.bulk && m.addr >= AT.sequencer ? 'sequencer data (not checked)' : null; },
  tidySend, describe, libraryItems,
  sendQuestion: (msgs) => { const a = areasIn(msgs); return a.length ? `This replaces ${a.join(' and ')} of the unit. ${BULK_PAGE} Go on?` : null; },
  restore: async (g) => { Object.assign(unit, { g, users: null, groups: null, combis: null }); },
  objects: [sound, kit, drum, multi, combi],
  pages: [{ key: 'memories', label: 'Memories', icon: '▦', view: memoriesPage }],
  fullDump: [
    { label: 'System and parts', bytes: () => D.ask(AT.system, D.DUMP), accept: isStep, expect: whole_, timeout: 4000, quiet: 5000, seconds: 9, entry: 'System' },
    ...AREAS.slice().reverse().map((a) => ({ label: a.label, bytes: () => D.ask(a.addr, a.size), accept: isStep, expect: whole_, timeout: 6000, quiet: 5000, seconds: a.seconds, entry: a.label })),
  ],
  midiNotes: [
    'Program change with bank select 0 and 32 selects sounds; MIDI > TOTAL MODE sets how. This editor selects them by their own address.',
    'Over MIDI the unit does not take: master tune, key scaling "Kirnberg", random panning, chord delay, and muting from -76 to 0 with the scale off and from -127 to -50 with the scale on.',
    'Not in this editor: the sequencer, disk functions, and the names of combination groups.',
  ],
};
export default def;
export const _test = { sound, kit, drum, multi, combi, unit, readDump, soundsIn, tidySend, kitCommon, kitKeys, keepBlocks, memoriesPage, bulk };
