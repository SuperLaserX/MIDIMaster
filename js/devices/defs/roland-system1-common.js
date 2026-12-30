// The editor of the Roland SYSTEM-1 and SYSTEM-1m: one operating system (1.30), one set of messages. Values and texts in
// roland-system1-data.js, the translator in roland-system1-translate.js, backup files in roland-system1-files.js;
// docs/devices/roland-system1.md.
//
// - RQ1 (11h) and DT1 (12h), model 00 00 7E, device ID 10h only. The units send nothing by themselves.
// - 03 00 is the patch being played; 20-27 / 0-7 the 64 SYSTEM-1 patches, 40-47 / 0-7 the 64 PLUG-OUT patches of the memory.
// - A message starts at the address of a value and stays inside its block: one that runs on past the last value makes the
//   operating system call other data as code. Address 70 belongs to updates and PLUG-OUTs. Neither is ever sent (skipOnSend),
//   but for the two questions of roland-system1-plugouts.js after connecting, which the operating system only answers.
import { compatibleIds } from '../../core/mainlib/compatible.js';
import { dt1, rq1, parseDt1, intToAddr, addrToInt, readBlock } from '../../core/midi/roland.js';
import { writeParam, byteLength } from '../../core/model/memmap.js';
import { pickFiles, downloadBlob, formDialog } from '../../core/ui/dom.js';
import { charRange } from '../generic/namefield.js';
import { A } from './roland-dt1-blocks.js';
import { paramIO } from './translate-helpers.js';
import { BLOCKS, PATCH_SIZE, PATCH_END, NAME, NAME_LENGTH, placeOf, VALUES, WORDS, BASE, BANKS, SECTIONS, sectionOf, LAYOUT, INFO, G, PANEL, PANEL_LAYOUT, SYSTEM, SYSTEM_LAYOUT, waveName, upTo } from './roland-system1-data.js';
import { readBackup, writeBackup, isBackup, fileText } from './roland-system1-files.js';
import { VIEWS, findPlugout, isQuestion } from './roland-system1-plugouts.js';
import { system1Translator } from './roland-system1-translate.js';

const DEV = 0x10, MODEL = [0, 0, 0x7e], PLAYED = A('03 00 00 00');
const adr = (n) => intToAddr(n, 4), hex = (b) => Array.from(b, (v) => v.toString(16).padStart(2, '0')).join(' ');
/** The memory: banks 0-7 SYSTEM-1, 8-15 PLUG-OUT. */
const memory = (bank, n) => A(`${((bank < 8 ? 0x20 : 0x40) + (bank & 7)).toString(16)} 0${n} 00 00`);
const request = (address, size) => rq1(MODEL, DEV, adr(address), size), data = (address, nibbles) => dt1(MODEL, DEV, adr(address), Array.from(nibbles));

/** A parameter from a line of the data module; at: its place in the object's data. A value of one place is a whole MIDI byte. */
function param([label, group, what, def, help, { min = 0, select, twin, wave, sync, keyboard, raw, ...more }], key, at, nibbles) {
  const p = { key, label, group, offset: at, ...(nibbles > 1 ? { nibbles } : {}), min, max: what.options ? what.options.length - 1 : what, default: def, help, ...(what.options ? { options: what.options } : {}), ...more };
  if (nibbles === 8 && p.max > 0x7fffffff) { // a whole 32-bit word
    p.get = (d) => { let v = 0; for (let i = 0; i < 8; i++) v = v * 16 + (d[at + i] & 15); return v; };
    p.set = (d, v) => { for (let i = 7; i >= 0; i--) { d[at + i] = v % 16; v = Math.floor(v / 16); } };
  }
  return p;
}

// ------------------------------------------------------------------ the patch
const PARAMS = [
  ...VALUES.map(([, key, ...rest], i) => ({ address: 2 * i, nibbles: 2, key, rest })),
  ...WORDS.map(([, key, ...rest], i) => ({ address: 0x100 + 8 * i, nibbles: 8, key, rest })),
].map(({ address, nibbles, key, rest }) => {
  const more = rest[5] || {}, p = param([rest[0], rest[1], rest[2], rest[3], rest[4], more], key, placeOf(address), nibbles);
  p.address = address; p.section = sectionOf(p.group);
  p.send = (_v, _ctx, d) => data(PLAYED + address, d.slice(p.offset, p.offset + nibbles));
  return p;
});
const { get, param: P } = paramIO(PARAMS);
for (const n of [1, 2]) P(`wave${n}`).dynamic = (d) => ({ options: upTo(6).map((v) => [v, waveName(get(d, `extend${n}`), v)]) });
for (const [key, line] of [['lfoRate', VALUES], ['delayTime', VALUES]]) { const text = line.find((x) => x[1] === key)[7].sync; P(key).dynamic = (d) => (get(d, 'tempoSync') ? { format: text } : {}); }

const NAME_AT = placeOf(NAME);
const nameOf = (d) => upTo(NAME_LENGTH).map((i) => (d[NAME_AT + 2 * i] & 15) << 4 | d[NAME_AT + 2 * i + 1] & 15).map((c) => (c >= 32 && c < 127 ? String.fromCharCode(c) : ' ')).join('').trimEnd();
const setName = (d, text) => { const t = String(text ?? '').padEnd(NAME_LENGTH).slice(0, NAME_LENGTH); for (let i = 0; i < NAME_LENGTH; i++) { const c = t.charCodeAt(i) & 127; d[NAME_AT + 2 * i] = c >> 4; d[NAME_AT + 2 * i + 1] = c & 15; } return d; };
/** Every value as the unit has it after a reset, without a name. */
export function firstPatch() { const d = new Uint8Array(PATCH_SIZE); for (const p of PARAMS) writeParam(d, p, p.default); return setName(d, ''); }
export function initPatch() { const d = firstPatch(); for (const [k, v] of Object.entries(BASE)) writeParam(d, P(k), v); return setName(d, 'INIT PATCH'); }

const writeAll = (d, base) => { let at = 0; return BLOCKS.map(([a, n]) => data(base + a, d.slice(at, at += n))); };
async function readAll(api, base) { const d = new Uint8Array(PATCH_SIZE); let at = 0; for (const [a, n] of BLOCKS) { d.set(await readBlock(api.g.client, MODEL, DEV, adr(base + a), n), at); at += n; } return d; }
/** The nibbles of a DT1 that lie in the patch at `base`, into d. */
function put(d, base, x) {
  let hit = false; const a = addrToInt(x.addr) - base;
  if (a < 0 || a >= PATCH_END) return false;
  x.data.forEach((v, i) => { const at = placeOf(a + i); if (at >= 0) { d[at] = v & 15; hit = true; } });
  return hit;
}

// ------------------------------------------------------------------ the settings outside a patch
/** The object of a list of settings: its bytes are those of `areas` ([address, nibbles]), one after the other. */
function settings(list, areas) {
  const places = new Map(); let size = 0;
  const parts = areas.map(([address, n]) => { const part = { address: A(address), size: n, offset: size }; size += n; for (let i = 0; i < n; i++) places.set(part.address + i, part.offset + i); return part; });
  const params = list.map(([address, nibbles, key, ...rest]) => {
    const p = param([rest[0], rest[1], rest[2], rest[3], rest[4], rest[5] || {}], key, places.get(A(address)), nibbles), { twin, select } = rest[5] || {};
    p.address = A(address); if (twin) p.twin = A(twin); if (select) p.select = true;
    return p;
  });
  const init = () => { const d = new Uint8Array(size); for (const p of params) writeParam(d, p, p.default); return d; };
  const send = (p, d) => { const v = d.slice(p.offset, p.offset + byteLength(p)); return p.twin ? [data(p.address, v), data(p.twin, v)] : data(p.address, v); };
  const all = (d) => params.filter((p) => !p.select).flatMap((p) => { const m = send(p, d); return p.twin ? m : [m]; });
  const take = (msgs, d) => {
    let hit = false;
    for (const raw of msgs) {
      const x = parseDt1(raw, MODEL); if (!x?.ok) continue;
      const a = addrToInt(x.addr); x.data.forEach((v, i) => { const at = places.get(a + i); if (at !== undefined) { d[at] = v; hit = true; } });
    }
    return hit ? d : null;
  };
  const fetch = async (api) => { const d = init(); for (const part of parts) d.set(await readBlock(api.g.client, MODEL, DEV, adr(part.address), part.size), part.offset); return d; };
  return { params, size, parts, places, init, send, all, take, fetch };
}
const PANEL_AREAS = [['01 00 00 00', 3], ['01 10 00 00', 6], ['01 20 00 00', 3], ['01 30 00 00', 16], ['02 00 00 00', 3]];
const SYSTEM_AREAS = [['00 00 00 00', 2], ['00 30 00 00', 4], ['00 30 01 00', 6], ['00 30 02 00', 1]];

export function makeSystem1(which) {
  const m1 = which === 'system1m', id = `roland-${which}`, UNIT = m1 ? 'SYSTEM-1m' : 'SYSTEM-1';
  const panel = settings(PANEL, PANEL_AREAS), system = settings(SYSTEM, SYSTEM_AREAS);
  if (m1) system.params = system.params.filter((p) => p.key !== 'local'); // not available in the SYSTEM-1m, says its maker
  const cards = (layout, params) => layout.map((c) => ({ ...c, rows: c.rows.map((r) => ({ ...r, keys: r.keys.filter((k) => params.some((p) => p.key === k)) })) }));

  // ------------------------------------------------------------------ what a message is
  const parse = (raw) => (raw?.[0] === 0xf0 && raw.length > 11 && raw.at(-1) === 0xf7 ? parseDt1(raw, MODEL) : null);
  const isOwn = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && MODEL.every((v, i) => raw[3 + i] === v);
  const isRequest = (raw) => isOwn(raw) && raw[6] === 0x11;
  const addressOf = (raw) => Array.from(raw.slice(7, 11));
  /** Where an address is: {object, base, end, key, label}. */
  function place(addr) {
    const [hi, slot] = addr, a = addrToInt(addr);
    if (hi === 3 && slot === 0) return { object: 'patch', base: PLAYED, end: PLAYED + PATCH_END, key: 'played', label: 'Patch being played' };
    const plug = hi >> 4 === 4, bank = hi & 15;
    if ((hi >> 4 === 2 || plug) && bank < 8 && slot < 8) { const base = memory(bank + (plug ? 8 : 0), slot); return { object: 'patch', base, end: base + PATCH_END, key: `m${(plug ? 64 : 0) + bank * 8 + slot}`, label: `${plug ? 'PLUG-OUT' : 'SYSTEM-1'} patch ${bank + 1}-${slot + 1}` }; }
    if (a >= A('02 00 00 03') && a < A('02 00 00 06')) return { object: 'panel', base: A('02 00 00 00'), end: A('02 00 00 06'), key: 'panel', label: 'Panel settings' };
    for (const [object, s, label] of [['panel', panel, 'Panel settings'], ['system', system, 'System settings']]) { const part = s.parts.find((x) => a >= x.address && a < x.address + x.size); if (part) return { object, base: part.address, end: part.address + part.size, key: object, label }; }
    return null;
  }
  /** May a message start here: at the first nibble of a value. */
  const START = new Set([...[...PANEL, ...SYSTEM].flatMap((x) => [A(x[0]), ...(x[8]?.twin ? [A(x[8].twin)] : [])]), A('01 10 00 05')]);
  function known(addr) {
    const w = place(addr), a = addrToInt(addr);
    if (!w || a >= w.end) return null;
    if (w.object !== 'patch') return START.has(a) ? w : null;
    return (a - w.base) % (a - w.base < NAME ? 2 : 8) ? null : w;
  }
  const skipOnSend = (raw) => {
    if (!isOwn(raw)) return null;
    const addr = addressOf(raw), w = known(addr);
    if (addr[0] === 0x70) return 'messages of PLUG-OUTs and updates';
    if (!w) return `messages to an address the ${UNIT} does not have`;
    return !isRequest(raw) && addrToInt(addr) + raw.length - 13 > w.end ? 'messages longer than their block' : null;
  };
  // the SysEx Console: address 70 only as one of the two questions the editor asks itself (roland-system1-plugouts.js)
  const neverSend = (raw) => (isOwn(raw) && raw[7] === 0x70 && !isQuestion(raw) ? 'address 70 is for updates and PLUG-OUTs' : null);
  const describe = (raw) => {
    if (!isOwn(raw)) return null;
    const x = parse(raw), addr = addressOf(raw), w = place(addr), where = w ? w.label : `address ${hex(addr)}`;
    if (isRequest(raw)) return `${UNIT} request: ${where}`;
    if (!x) return `${UNIT} message`;
    const hit = w?.object === 'patch' ? PARAMS.find((p) => w.base + p.address === addrToInt(addr) && x.data.length === p.nibbles) : null;
    return `${UNIT} ${where}${hit ? `: ${hit.group} ${hit.label} ${x.data.reduce((v, n) => (v << 4) | n, 0) - (hit.bias || 0)}` : ''}${x.ok ? '' : ' (checksum error)'}`;
  };
  function patchFrom(msgs) { // the first patch in the file
    let first = null; const d = firstPatch();
    for (const raw of msgs) { const x = parse(raw), w = x?.ok ? place(x.addr) : null; if (w?.object !== 'patch') continue; first ??= w; if (w.key === first.key) put(d, w.base, x); }
    return first ? d : null;
  }
  function libraryItems(msgs) {
    const items = new Map();
    for (const raw of msgs) {
      const x = parse(raw), w = (x?.ok && place(x.addr)) || { key: 'other', label: 'Other messages', object: null };
      if (!items.has(w.key)) items.set(w.key, { key: w.key, label: w.label, object: w.object, name: '', msgs: [] });
      items.get(w.key).msgs.push(raw);
    }
    for (const item of items.values()) if (item.object === 'patch') item.name = nameOf(patchFrom(item.msgs));
    return [...items.values()];
  }

  // ------------------------------------------------------------------ complete dump
  const step = (label, entry, base) => ({ label, entry, group: entry, bytes: () => BLOCKS.map(([a, n]) => request(base + a, n)), expect: BLOCKS.length, accept: (raw) => { const x = parse(raw); return !!x?.ok && place(x.addr)?.base === base; } });
  const areaStep = (label, object, parts) => ({ label, entry: label, bytes: () => parts.map((x) => request(x.address, x.size)), expect: parts.length, accept: (raw) => { const x = parse(raw); return !!x?.ok && place(x.addr)?.object === object; } });
  const KEPT = panel.parts.slice(1); // not the choice of the patch: sent back, it would select one
  const fullDump = [
    ...BANKS.flatMap(([b, text]) => upTo(8).map((i) => step(`${b < 8 ? 'SYSTEM-1' : 'PLUG-OUT'} patch ${(b & 7) + 1}-${i + 1}`, text, memory(b, i)))),
    step('Patch being played', 'Patch being played', PLAYED), areaStep('Panel settings', 'panel', KEPT), areaStep('System settings', 'system', system.parts),
  ];

  // ------------------------------------------------------------------ the unit's side of the messages, for demo mode
  function simulate() {
    const WORDS1 = ['Soft', 'Wide', 'Slow', 'Glass', 'Warm', 'Deep', 'Bright', 'Hollow'], NOUNS = ['Pad', 'Bass', 'Brass', 'Lead', 'Keys', 'Reso', 'Strings', 'Organ'];
    const vary = (i) => {
      const d = initPatch(), w = (k, v) => writeParam(d, P(k), v);
      w('wave1', i % 6); w('extend1', i % 7 === 6 ? 1 : 0); w('color1', (i * 41) % 256); w('mod1', i % 5); w('range1', 2 + i % 3); w('wave2', (i * 5) % 6); w('mix2', (i * 29) % 220); w('fine2', 128 + i % 9); w('sub', (i * 17) % 160); w('cutoff', 60 + (i * 23) % 190); w('reso', (i * 19) % 170); w('filterEnv', 128 + (i * 37) % 120);
      for (const k of ['f', 'a']) { w(`${k}a`, (i % 5) * 28); w(`${k}d`, 60 + i % 120); w(`${k}s`, (i * 43) % 256); w(`${k}r`, 20 + (i * 9) % 140); }
      w('reverb', (i * 31) % 160); w('delay', i % 3 ? 0 : 90); w('delayTime', (i * 13) % 256); w('mono', i % 8 === 1 ? 1 : 0); w('tempoSync', i % 4 === 3 ? 1 : 0);
      return setName(d, `${WORDS1[i & 7]} ${NOUNS[i >> 3 & 7]}`);
    };
    const st = { ch: 0, patches: [...upTo(64).map(vary), ...upTo(64).map(firstPatch)], temp: vary(0), panel: panel.init(), system: system.init() };
    const val = (k) => panel.params.find((p) => p.key === k), read = (k) => st.panel[val(k).offset];
    const bankNow = () => read('bank') + (read('model') ? 8 : 0);
    const select = (n) => { st.panel[val('memory').offset] = n + 1; st.temp = st.patches[bankNow() * 8 + n].slice(); };
    const cell = (addr, i) => { // [data, place] of the nibble i after an address
      const w = place(addr), a = addrToInt(addr) + i;
      if (!w || a >= w.end) return null;
      if (w.object === 'patch') { const at = placeOf(a - w.base); return at < 0 ? [[0], 0] : [w.key === 'played' ? st.temp : st.patches[Number(w.key.slice(1))], at]; }
      const s = w.object === 'panel' ? panel : system, at = s.places.get(a); return at === undefined ? [[0], 0] : [st[w.object], at];
    };
    return {
      state: st,
      /** The answers to one message: a list, empty when the unit says nothing. */
      handle(b) {
        if (b[0] === (0xc0 | st.ch) && b[1] < 8) { select(b[1]); return []; }
        if (b[0] !== 0xf0) return null;
        if (b[1] === 0x7e && b[3] === 6 && b[4] === 1) return b[2] === DEV || b[2] === 0x7f ? [Uint8Array.from([0xf0, 0x7e, DEV, 6, 2, 0x41, 0x7e, 2, 0, 0, 0, 3, 1, 0, 0xf7])] : [];
        const x = isOwn(b) && b[2] === DEV ? parseDt1(b, MODEL, 4, [0x11, 0x12]) : null;
        if (!x?.ok || !known(x.addr)) return [];
        if (isRequest(b)) {
          const out = []; for (let i = 0; i < addrToInt(x.data); i++) { const c = cell(x.addr, i); if (!c) break; out.push(c[0][c[1]]); }
          return [Uint8Array.from(dt1(MODEL, DEV, x.addr, out))];
        }
        const a = addrToInt(x.addr);
        if (a === A('01 00 00 01') && x.data[0]) return []; // no PLUG-OUT in the demo unit
        x.data.forEach((v, i) => { const c = cell(x.addr, i); if (c) c[0][c[1]] = v; });
        if (a === A('01 00 00 00') && x.data[0]) select(x.data[0] - 1);
        return [];
      },
    };
  }

  // ------------------------------------------------------------------ the pages
  const nameField = {
    length: NAME_LENGTH, chars: charRange(32, 126), get: nameOf, set: setName, help: 'Letters, digits and punctuation. The unit keeps the name and shows it nowhere.',
    send: (d, _ctx, before) => upTo(4).map((i) => 8 * i).filter((o) => !before || upTo(8).some((k) => before[NAME_AT + o + k] !== d[NAME_AT + o + k])).map((o) => data(PLAYED + NAME + o, d.slice(NAME_AT + o, NAME_AT + o + 8))),
  };
  const recall = (b, i) => [[A('01 00 00 01'), b < 8 ? 0 : 1], [A('01 00 00 02'), b & 7], [A('01 00 00 00'), i + 1]].map(([a, v]) => data(a, [v]));
  const kind = { params: PARAMS, nameField, name: nameOf };
  const openFile = async (api) => {
    const [f] = await (api.pickFiles ?? pickFiles)('.prm', false) ?? []; if (!f) return;
    const text = fileText(new Uint8Array(await f.arrayBuffer()));
    if (!isBackup(text)) throw new Error(`"${f.name}" is not a backup file of the SYSTEM-1.`);
    api.setData(readBackup(text, kind, firstPatch)); api.toast(`The patch is on this page. Send it to the ${UNIT} to hear it.`, 'good', 4000);
  };
  const saveFile = async (api) => {
    const r = await (api.formDialog ?? formDialog)('Save a backup file', [
      { key: 'kind', label: 'Memory', type: 'select', value: 'SYSTEM1', options: [{ value: 'SYSTEM1', label: 'SYSTEM-1' }, { value: 'PLUGOUT', label: 'PLUG-OUT' }] },
      { key: 'n', label: 'Patch', type: 'select', value: '1', options: upTo(64).map((i) => ({ value: String(i + 1), label: `${(i >> 3) + 1}-${(i & 7) + 1}` })) },
    ], 'Save', 'The unit takes the file from its RESTORE folder and puts it in the memory with this number. It sets EXTEND PRM01-40 to 0.');
    if (r) (api.download ?? downloadBlob)(writeBackup(api.data, kind), `${r.kind}_PATCH${r.n}.PRM`);
  };
  const patchObject = {
    key: 'patch', page: 'Patch', icon: '◆', label: 'Patch', size: PATCH_SIZE, init: initPatch, params: PARAMS, cols: 3, sections: SECTIONS, layout: LAYOUT, groupInfo: INFO,
    autoLoad: true, generator: { exclude: [G.raw, G.keys, 'level', 'levelOn'], parts: [G.osc1, G.osc2, G.mixer, G.lfo, G.pitch, G.filter, G.amp, G.effects, G.play, G.arp, G.scatter].map((g) => ({ key: g, label: g, groups: [g] })) },
    name: nameOf, nameField, fetch: (api) => readAll(api, PLAYED), receive: (raw, d) => { const x = parse(raw), out = Uint8Array.from(d); return x?.ok && put(out, PLAYED, x) ? out : null; },
    note: `Every change is heard at once. Knobs turned on the ${UNIT} show here after Get from device.`,
    sendAll: { label: `Send to ${UNIT}`, title: 'Plays it without storing it', memory: false, build: (d) => writeAll(d, PLAYED) },
    toSyx: (d) => writeAll(d, PLAYED).flat(), fromSyx: patchFrom,
    actions: [{ label: 'Open .PRM', title: 'A file from the BACKUP folder of the unit', run: openFile }, { label: 'Save .PRM', title: 'A file for the RESTORE folder of the unit', run: saveFile }],
    slots: {
      label: 'Patches', banks: BANKS, count: 8, slotLabel: (b, i) => `${(b & 7) + 1}-${i + 1}`, name: nameOf,
      fetch: (api, b, i) => readAll(api, memory(b, i)),
      fetchName: async (api, b, i) => { const d = firstPatch(); d.set(await readBlock(api.g.client, MODEL, DEV, adr(memory(b, i) + NAME), 2 * NAME_LENGTH), NAME_AT); return nameOf(d); },
      store: (b, i, _ctx, d) => writeAll(d, memory(b, i)), writable: () => true, recall, recallNeeds: 'sysex',
      note: (b) => (b < 8 ? '' : 'Play needs a PLUG-OUT in the unit. The PLUG-OUT uses the values its own way: the words on this page are those of the SYSTEM-1 sound. Select the PLUG-OUT under the name of the unit for its own words.'),
    },
    ...system1Translator(PARAMS, { id, size: PATCH_SIZE, init: initPatch, nameOf, setName }),
  };
  const reload = (_d, _v, ctx) => { ctx?.loaded?.delete?.('patch'); return 'The Patch page reads the patch again when you open it.'; };
  for (const p of panel.params) if (p.select) p.after = reload;
  const settingsObject = (key, page, icon, label, s, layout, more) => ({
    key, page, icon, label, size: s.size, init: s.init, params: s.params, cols: 3, layout: cards(layout, s.params), autoLoad: true, generator: false, mainlib: false, name: () => '',
    fetch: s.fetch, sendParam: (p, _v, d) => s.send(p, d), receive: (raw, d) => s.take([raw], Uint8Array.from(d)),
    sendAll: { label: `Send to ${UNIT}`, build: s.all }, toSyx: (d) => s.all(d).flat(), fromSyx: (msgs) => s.take(msgs, s.init()), ...more,
  });

  const def = {
    simulate, engines: findPlugout(id, UNIT),
    coverage: 'Edits every value of a patch live. Reads and stores the 64 SYSTEM-1 and 64 PLUG-OUT patches with their names. Effects, tuning and panel settings. Five PLUG-OUTs (SH-101, SH-2, SYSTEM-100, PROMARS, SYSTEM-8) with their own names and texts. Not covered: the MIDI settings (no messages). Checked with its own OS 1.30 in an emulator, not on hardware and not with a real PLUG-OUT.',
    sysex: { manufacturer: [0x41], model: MODEL, deviceIdDefault: DEV },
    deviceId: false, identity: { family: [0x7e, 2], model: [0, 0] }, // F0 7E 10 06 02 41 7E 02 00 00 ...
    deviceIds: compatibleIds(id),
    // nothing in the operating system asks for a pause; it saves a stored patch to flash some time after the last message. The
    // pauses are chosen, not measured: flash saving does not run in the emulator
    gapAfter: (b) => (b[0] === 0xf0 ? (isOwn(b) && b[6] === 0x12 ? (b[7] >= 0x20 ? 20 : b[7] === 1 && b[8] === 0 ? 60 : 5) : 5) : (b[0] & 0xf0) === 0xc0 ? 60 : 0),
    unitSetup: [
      m1 ? { name: 'MIDI channel', value: 'the channel chosen here', where: 'Hold [WRITE], press [LFO KEY TRIG]. Turn [SELECT]. Press [LFO KEY TRIG]', need: 'Notes from here.', more: 'The first value is 1; N is every channel, OFF is none. Reading, editing and storing work on any channel.' }
        : { name: 'MIDI channel', value: 'the channel chosen here', where: 'Hold [SYSTEM-1] at power on. Turn the SCATTER [TYPE] dial. Press [ARPEGGIO]', need: 'Notes from here.', more: 'The SCATTER lights show it: 10 and 1 to 6 for 11 to 16, all for every channel. The first value is 1. Reading, editing and storing work on any channel.' },
    ],
    recognise: (raw) => !!parse(raw)?.ok, isOwn, isRequest, describe, libraryItems, fullDump, skipOnSend, neverSend,
    files: [{
      kind: 'system1-prm', label: 'SYSTEM-1 backup file', accept: '.prm', ext: '.PRM',
      identify: (bytes) => { const t = fileText(bytes); return isBackup(t) ? { name: nameOf(readBackup(t, kind, firstPatch)), notes: 'A patch from the BACKUP folder of the unit' } : null; },
      patches: (bytes, name) => { const d = readBackup(fileText(bytes), kind, firstPatch); return [{ object: 'patch', name: nameOf(d) || name || 'Patch', data: d }]; },
      actions: [{ label: 'Open', title: 'On the Patch page', run: async (api, e) => { api.g.setObjectData('patch', readBackup(fileText(e.bytes), kind, firstPatch)); api.toast('The patch is on the Patch page.', 'good', 2500); } }],
    }],
    objects: [
      patchObject,
      settingsObject('panel', 'Panel', '⚙', 'Panel settings', panel, PANEL_LAYOUT, { note: 'ARPEGGIO, SCATTER, OCTAVE and KEY HOLD are kept with each patch: a patch you select brings its own.' }),
      settingsObject('system', 'System', '☰', 'System settings', system, SYSTEM_LAYOUT, { note: `For all patches. The MIDI settings have no messages. Set them on the ${UNIT}.` }),
    ],
    midiNotes: [
      'Program change 1-8 selects a patch of the bank in use. Bank select LSB (controller 32) 0-7 selects the bank.',
      'Most settings of a patch also have a controller of their own. A controller has 0-127, so knobs and sliders move in steps of 2.',
      'Controllers 1 modulation, 11 expression, 64 hold, 120, 121 and 123, and pitch bend.',
    ],
    _test: { MODEL, PLAYED, memory, place, known, parse, panel, system, readAll, writeAll, firstPatch, initPatch, nameOf, setName, kind, get, P },
  };
  // the engine chosen in the sidebar (js/devices/engines.js): the same data and messages, the Patch page in its words
  const views = {};
  def.variant = (s) => (Object.hasOwn(VIEWS, s?.engine ?? '') ? (views[s.engine] ??= import('./roland-system1-views.js').then(({ plugoutView }) => ({ ...def, objects: [plugoutView(patchObject, s.engine, UNIT), ...def.objects.slice(1)] }))) : def);
  return def;
}
