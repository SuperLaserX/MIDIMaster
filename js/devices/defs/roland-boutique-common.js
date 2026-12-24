// The editor of the Roland JP-08, JU-06 and JX-03: one operating system (1.21), one set of messages. Settings and value texts
// in roland-boutique-data.js, the translator in roland-boutique-translate.js; docs/devices/roland-boutique.md.
//
// - RQ1 (11h) and DT1 (12h) with a model number each. The units answer only to device ID 10h and send nothing by themselves,
//   except to the next unit in chain mode.
// - 03 00 is the patch of the part chosen on the panel, 05 00 and 06 00 the JP-08's upper and lower part, 04 pp the 64 patches in
//   the memory: all read and written alike, but a part has no name. Writes to the memory are saved to flash by the unit in its
//   own time.
// - A message has to start at the address of a value; an answer takes 128 bytes at most, longer than any block here.
import { compatibleIds } from '../../core/mainlib/compatible.js';
import { dt1, rq1, parseDt1, intToAddr, addrToInt, readBlock } from '../../core/midi/roland.js';
import { readText } from '../../core/model/memmap.js';
import { byteName, charRange } from '../generic/namefield.js';
import { dt1Blocks, A } from './roland-dt1-blocks.js';
import { paramIO } from './translate-helpers.js';
import { BLOCKS, MODELS, NAME, NAME_LENGTH, G, upTo } from './roland-boutique-data.js';
import { boutiqueTranslator } from './roland-boutique-translate.js';

const DEV = 0x10, AREA = { panel: A('03 00 00 00'), upper: A('05 00 00 00'), lower: A('06 00 00 00') }, MEMORY = A('04 00 00 00'), EACH = 0x4000, PATCHES = 64;
const adr = (n) => intToAddr(n, 4);
/** An address of a patch in the copy at `base`; null: that copy has no such block (the two parts have no name). */
const within = (base) => (a) => ((base === AREA.upper || base === AREA.lower) && a >> 7 === NAME ? null : base + a);

/** The spec and the ranges of one block, for dt1Blocks. */
function blockOf(n, m) {
  const spec = [], fw = [];
  for (const row of BLOCKS[n]) {
    for (let k = typeof row === 'number' ? row : row ? 0 : 1; k > 0; k--) fw.push([0, 0, 255], null); // reserved: kept as the unit has it
    if (!Array.isArray(row)) continue;
    const [key, label, group, what, def, help, more = {}] = row, list = what.options;
    const at = fw.length, moved = m.off.includes(key);
    fw.push([def, 0, list ? list.length - 1 : what], null);
    spec.push([at, moved && key === 'chorus' ? 'CHORUS' : label, moved ? G.more : group, { key, help: key === 'chorus' ? m.chorusHelp : help, ...(list ? { options: list } : { control: m.fader ? 'fader' : 'knob' }), ...more }]);
  }
  return { spec, fw };
}

export function makeBoutique(which) {
  const m = MODELS[which], MODEL = [0, 0, 0, m.model], UNIT = m.name;
  const made = new Map(m.blocks.map((n) => [n, blockOf(n, m)]));
  const FW = { [NAME]: upTo(NAME_LENGTH).map(() => [32, 32, 127]), ...Object.fromEntries([...made].map(([n, b]) => [n, b.fw])) };
  const R = dt1Blocks({ model: MODEL, blocks: FW, nameLength: NAME_LENGTH });
  const target = { key: 'panel' };
  const memory = (i) => MEMORY + i * EACH;
  const patch = R.build([
    { key: 'name', block: NAME, address: NAME * 128, spec: upTo(NAME_LENGTH).map((i) => [i, `Name ${i + 1}`, 'Name', { kind: 'char' }]) },
    ...m.blocks.map((n) => ({ key: `b${n}`, block: n, address: n * 128, spec: made.get(n).spec })),
  ], (a) => within(AREA[target.key])(a));
  /** The units take device ID 10h only. */
  for (const p of patch.params) { const send = p.send; p.send = (v, ctx, d) => send(v, { ...ctx, deviceId: DEV }, d); }
  const own = (api) => ({ g: api.g, ctx: { deviceId: DEV } });
  const read = (api, base) => R.fetchParts(own(api), patch, within(base));
  const write = (d, base) => R.writeParts(patch, d, DEV, within(base));
  const initPatch = () => { const d = R.defaults(patch), { set } = paramIO(patch.params); for (const [k, v] of Object.entries(m.base)) set(d, k, v); return byteName({ length: NAME_LENGTH }).set(d, 'INIT PATCH'); };
  const label = (b, i) => m.label(b * m.per + i);

  // ------------------------------------------------------------------ the settings of the panel that travel over MIDI
  const PANEL_AT = A('01 10 00 00'), VOLUME_AT = A('02 00 00 00');
  const at = (offset) => (offset < 4 ? PANEL_AT + offset : VOLUME_AT + offset - 4);
  const reload = (_d, _v, ctx) => { ctx?.loaded?.delete?.('patch'); return 'The Patch page reads the part again when you open it.'; };
  const one = (offset, key, text, max, help, more) => ({ key, label: text, group: 'Panel', offset, size: 1, min: 0, max, help, ...more });
  const panelParams = [
    ...(m.parts ? [
      one(2, 'keyMode', 'KEYBOARD MODE', 1, 'DUAL: the upper and the lower part sound together, two notes at most.', { options: [[0, 'WHOLE'], [1, 'DUAL']], after: reload }),
      one(3, 'part', 'CURRENT PART', 1, 'The part the panel and the Patch page edit. The lower part sounds only in DUAL.', { options: [[0, 'UPPER'], [1, 'LOWER']], after: reload }),
    ] : []),
    one(0, 'octave', 'OCTAVE', 9, 'The octave of the K-25m keyboard.', { control: 'knob', default: 4, format: (v) => (v > 4 ? `+${v - 4}` : String(v - 4)) }),
    one(1, 'hold', 'KEY HOLD', 1, 'The K-25m keyboard holds its notes after you release the keys.', { options: [[0, 'OFF'], [1, 'ON']] }),
    { key: 'volume', label: 'MASTER VOLUME', group: 'Panel', offset: 4, nibbles: 2, min: 0, max: 255, control: 'knob', help: 'As the VOLUME knob, until you turn that knob.' },
  ];
  const panelInit = () => Uint8Array.from([4, 0, 0, 0, 12, 0]);
  const panelMsg = (d, offset, size) => dt1(MODEL, DEV, adr(at(offset)), Array.from(d.slice(offset, offset + size)));
  const panelAll = (d) => [...upTo(m.parts ? 4 : 2).map((i) => panelMsg(d, i, 1)), panelMsg(d, 4, 2)];
  function panelTake(msgs, d) {
    let hit = false;
    for (const raw of msgs) {
      const x = parseDt1(raw, MODEL), a = x?.ok ? addrToInt(x.addr) : null;
      if (a === null) continue;
      x.data.forEach((v, i) => { for (let o = 0; o < 6; o++) if (at(o) === a + i) { d[o] = v; hit = true; } });
    }
    return hit ? d : null;
  }

  // ------------------------------------------------------------------ what a message is
  const parse = (raw) => (raw?.[0] === 0xf0 && raw.length > 13 && raw.at(-1) === 0xf7 ? parseDt1(raw, MODEL) : null);
  const isOwn = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && MODEL.every((v, i) => raw[3 + i] === v);
  const isRequest = (raw) => isOwn(raw) && raw[7] === 0x11;
  /** Where an address is: {object, base, key, label}. */
  function place(a) {
    for (const [k, base] of Object.entries(AREA)) if (a >= base && a < base + EACH) return { object: 'patch', base, key: k, label: k === 'panel' ? 'Patch being played' : `${k === 'upper' ? 'Upper' : 'Lower'} part` };
    if (a >= MEMORY && a < memory(PATCHES)) { const i = Math.floor((a - MEMORY) / EACH); return { object: 'patch', base: memory(i), key: `m${i}`, label: `Patch ${m.label(i)}` }; }
    if ((a >= PANEL_AT && a < PANEL_AT + 4) || (a >= VOLUME_AT && a < VOLUME_AT + 6)) return { object: 'panel', key: 'set', label: 'Panel settings' };
    return null;
  }
  /** An address the editor uses: the start of a value. The unit ignores any other address
   *  (docs/devices/roland-boutique.md): such a message is left out. */
  const starts = new Set(patch.parts.flatMap((b) => FW[b.block].flatMap((x, i) => (x ? [b.address + i] : []))));
  const known = (a) => { const w = place(a); return w?.object === 'patch' ? starts.has(a - w.base) && within(w.base)(a - w.base) !== null : [0, 1, 2, 3, 4].some((o) => at(o) === a); };
  const skipOnSend = (raw) => (isOwn(raw) && !known(addrToInt(Array.from(raw.slice(8, 12)))) ? `messages to an address the ${UNIT} does not have` : null);
  const describe = (raw) => {
    if (!isOwn(raw)) return null;
    const x = parse(raw), a = addrToInt(Array.from(raw.slice(8, 12))), w = place(a), where = w ? w.label : `address ${Array.from(raw.slice(8, 12), (v) => v.toString(16).padStart(2, '0')).join(' ')}`;
    if (isRequest(raw)) return `${UNIT} request: ${where}`;
    if (!x) return `${UNIT} message`;
    const hit = w?.object === 'patch' && x.data.length === 2 ? patch.params.find((p) => w.base + p.address === a) : null;
    return `${UNIT} ${where}${hit ? `: ${hit.group} ${hit.label} ${x.data[0] << 4 | x.data[1]}` : ''}${x.ok ? '' : ' (checksum error)'}`;
  };
  const fromSyx = (msgs) => { // the first patch in the file
    const first = msgs.map(parse).map((x) => x?.ok && place(addrToInt(x.addr))).find((w) => w?.object === 'patch');
    return first ? R.fromSyx(patch, (a) => (place(a)?.key === first.key ? (r) => first.base + r : null))(msgs) : null;
  };
  function libraryItems(msgs) {
    const items = new Map();
    for (const raw of msgs) {
      const x = parse(raw), w = (x?.ok && place(addrToInt(x.addr))) || { key: 'other', label: 'Other messages', object: null };
      if (!items.has(w.key)) items.set(w.key, { key: w.key, label: w.label, object: w.object, name: '', msgs: [] });
      const item = items.get(w.key); item.msgs.push(raw);
      if (w.object === 'patch' && addrToInt(x.addr) === w.base + NAME * 128) item.name = readText(x.data, 0, NAME_LENGTH);
    }
    return [...items.values()];
  }

  // ------------------------------------------------------------------ complete dump
  const requests = (base) => patch.parts.map((b) => rq1(MODEL, DEV, adr(base + b.address), b.size)); // the memory and the panel's patch: every block
  const step = (text, entry, base) => ({ label: text, entry, group: entry, bytes: () => requests(base), expect: patch.parts.length, accept: (raw) => { const x = parse(raw); return !!x?.ok && place(addrToInt(x.addr))?.base === base; } });
  const fullDump = [
    ...upTo(PATCHES).map((i) => step(`Patch ${m.label(i)}`, m.banks[Math.floor(i / m.per)][1], memory(i))),
    step('Patch being played', 'Patch being played', AREA.panel),
    { label: 'Panel settings', entry: 'Panel settings', bytes: () => [rq1(MODEL, DEV, adr(PANEL_AT), 4), rq1(MODEL, DEV, adr(VOLUME_AT), 2)], expect: 2, accept: (raw) => { const x = parse(raw); return !!x?.ok && place(addrToInt(x.addr))?.object === 'panel'; } },
  ];

  // ------------------------------------------------------------------ the unit's side of the messages, for demo mode
  function simulate() {
    const WORDS = ['Soft', 'Wide', 'Slow', 'Glass', 'Warm', 'Deep', 'Bright', 'Hollow'], NOUNS = ['Pad', 'Bass', 'Brass', 'Lead', 'Keys', 'Reso', 'Strings', 'Organ'];
    const { set, param } = paramIO(patch.params), nm = byteName({ length: NAME_LENGTH });
    const vary = (i) => {
      const d = initPatch(), put = (k, v) => { if (param(k)) set(d, k, v); };
      put('cutoff', 60 + (i * 23) % 190); put('reso', (i * 19) % 160); put('vcfEnv', (i * 37) % 200); put('lfoRate', 60 + (i * 11) % 150); put('delay', i % 3 ? 0 : 4 + i % 8); put('delayTime', 3 + i % 10); put('chorus', i % 3); put('wave1', 1 + i % 4); put('sub', (i * 29) % 200); put('assign', i % 8 === 7 ? 3 : 0);
      for (const k of ['env', 'env2']) { put(`${k}a`, (i % 5) * 28); put(`${k}d`, 60 + i % 120); put(`${k}s`, (i * 43) % 256); put(`${k}r`, 20 + (i * 9) % 140); }
      return nm.set(d, `${WORDS[i & 7]} ${NOUNS[i >> 3 & 7]}`);
    };
    const st = { ch: 0, patches: upTo(PATCHES).map(vary), panel: panelInit(), parts: { upper: vary(0), lower: vary(1) } };
    st.temp = st.parts.upper.slice();
    const part = () => (st.panel[3] ? 'lower' : 'upper');
    /** Bytes from address a on, block by block: [data, offset]. */
    const cell = (a) => {
      for (let o = 0; o < 6; o++) if (at(o) === a) return [st.panel, o];
      const w = place(a);
      if (w?.object !== 'patch') return null;
      const b = patch.parts.find((x) => a - w.base >= x.address && a - w.base < x.address + x.size);
      return b ? [w.key === 'panel' ? st.temp : w.key[0] === 'm' ? st.patches[Number(w.key.slice(1))] : st.parts[w.key], b.offset + a - w.base - b.address] : null;
    };
    return {
      state: st,
      /** The answers to one message: a list, empty when the unit says nothing. */
      handle(b) {
        if (b[0] === (0xc0 | st.ch) && b[1] < PATCHES) { st.temp = st.patches[b[1]].slice(); st.parts[part()] = st.temp.slice(); return []; }
        if (b[0] !== 0xf0) return null;
        // it says who it is to device ID 10h and to all units
        if (b[1] === 0x7e && b[3] === 6 && b[4] === 1) return b[2] === DEV || b[2] === 0x7f ? [Uint8Array.from([0xf0, 0x7e, DEV, 6, 2, 0x41, m.model, 3, 0, 0, 0, 2, 0, 0, 0xf7])] : [];
        const x = isOwn(b) && b[2] === DEV ? parseDt1(b, MODEL, 4, [0x11, 0x12]) : null, a = x?.ok ? addrToInt(x.addr) : null;
        if (a === null || !known(a)) return [];
        if (isRequest(b)) {
          const out = [], size = addrToInt(x.data);
          for (let i = 0; i < size; i++) { const c = cell(a + i); if (!c) break; out.push(c[0][c[1]]); }
          return [Uint8Array.from(dt1(MODEL, DEV, adr(a), out))];
        }
        const was = part();
        x.data.forEach((v, i) => { const c = cell(a + i); if (c) c[0][c[1]] = v; });
        if (place(a).key === 'panel') st.parts[part()] = st.temp.slice();
        else if (part() !== was) st.temp = st.parts[part()].slice();
        return [];
      },
    };
  }

  const nameField = { ...R.nameField(patch), chars: charRange(32, 126), help: `Letters, digits and punctuation. The ${UNIT} keeps the name in its memory and its backup files. Its panel does not show the name.` };
  const patchObject = {
    key: 'patch', page: 'Patch', icon: '◆', label: 'Patch', size: patch.size, init: initPatch, params: patch.params, cols: 3, layout: m.layout, groupInfo: { ...m.info, [G.more]: { note: m.off.includes('chorus') ? 'Heard and kept in the memory, but not in the unit\'s backup files.' : 'Heard and kept in the memory.' } },
    autoLoad: true, generator: true,
    name: R.nameOf, nameField, fetch: (api) => read(api, AREA[target.key]), receive: R.receiver(patch),
    ...(m.parts ? { target: { label: 'Edit', title: 'The part on the panel, or one part directly', options: () => [['panel', 'Part on the panel'], ['upper', 'Upper part'], ['lower', 'Lower part']], value: () => target.key, set: (v) => { target.key = v in AREA ? v : 'panel'; } } } : {}),
    note: () => (target.key === 'panel' ? `Every change is heard at once. Knobs turned on the ${UNIT} show here after Get from device.` : `This changes one part only. A part has no name. The buttons of the ${UNIT} store the patch of the panel, which is a separate copy. To store your changes, edit the part on the panel.`),
    sendAll: { label: `Send to ${UNIT}`, title: 'Plays it without storing it', build: (d) => write(d, AREA[target.key]) },
    toSyx: (d) => write(d, AREA.panel).flat(), fromSyx,
    slots: {
      label: 'Patches', banks: m.banks.map(([v, text]) => [v, text]), count: m.per, slotLabel: label, name: R.nameOf,
      fetch: (api, b, i) => read(api, memory(b * m.per + i)),
      fetchName: async (api, b, i) => readText(await readBlock(api.g.client, MODEL, DEV, adr(memory(b * m.per + i) + NAME * 128), NAME_LENGTH), 0, NAME_LENGTH),
      store: (b, i, _ctx, d) => write(d, memory(b * m.per + i)), writable: () => true,
      recall: (b, i, ctx) => [0xc0 | ((ctx?.channel ?? 0) & 15), b * m.per + i], recallNeeds: 'pc',
      ...(which === 'jx03' ? { storeQuestion: (b, i) => `This replaces ${b < 2 ? 'preset' : 'patch'} ${label(b, i)} in the memory of the JX-03.${b < 2 ? ' The buttons of the JX-03 store in bank C only.' : ''} Go on?` } : {}),
      note: (b) => `Play needs the MIDI channel of the ${UNIT}. ${which === 'jx03' && b === 3 ? 'Play works for bank D only while the JX-03 uses that bank.' : m.parts ? 'It loads the patch into the part on the panel.' : ''}`.trimEnd(),
    },
    ...boutiqueTranslator(which, patch.params, { size: patch.size, init: initPatch, nameOf: R.nameOf, setName: (d, t) => nameField.set(d, t) }),
  };
  const panelObject = {
    key: 'panel', page: 'Panel', icon: '⚙', label: 'Panel settings', size: 6, init: panelInit, params: panelParams, cols: 1, autoLoad: true, generator: false, mainlib: false, name: () => '',
    note: `Patterns${m.parts ? ', patch presets' : ''} and system settings (tuning, MIDI channel, velocity) have no MIDI messages. Set them on the ${UNIT}.`,
    fetch: async (api) => { const d = panelInit(); d.set(await readBlock(api.g.client, MODEL, DEV, adr(PANEL_AT), 4)); d.set(await readBlock(api.g.client, MODEL, DEV, adr(VOLUME_AT), 2), 4); return d; },
    sendParam: (p, _v, d) => panelMsg(d, p.offset, p.nibbles ? 2 : 1), receive: (raw, d) => panelTake([raw], Uint8Array.from(d)),
    sendAll: { label: `Send to ${UNIT}`, build: panelAll }, toSyx: (d) => panelAll(d).flat(), fromSyx: (msgs) => panelTake(msgs, panelInit()),
  };

  return {
    simulate,
    coverage: `Edits every setting of a patch live. Reads and stores the 64 patches with their names. Not covered: patterns${m.parts ? ', patch presets' : ''}, system settings (no MIDI messages). Checked with its own OS 1.21 in an emulator, not on hardware.`,
    sysex: { manufacturer: [0x41], model: MODEL, deviceIdDefault: DEV },
    deviceId: false, identity: { family: [m.model, 3], model: [0, 0] }, // F0 7E 10 06 02 41 mm 03 00 00 ...
    deviceIds: compatibleIds(m.id),
    // nothing in the operating system asks for a pause (a few thousand instructions a message); it saves a stored patch to flash some
    // time after the last message. The pauses are chosen, not measured: flash saving cannot be run in the emulator
    gapAfter: (b) => (b[0] === 0xf0 ? (isOwn(b) && b[7] === 0x12 && b[8] === 4 ? 20 : 5) : (b[0] & 0xf0) === 0xc0 ? 60 : 0),
    speedTest: { target: { object: 'patch', label: 'Patch being played' } },
    unitSetup: [
      { name: 'MIDI Channel', value: 'the channel chosen here', where: 'Hold MANUAL, press 2, press 1 to 16, release MANUAL', need: 'Play in the list of patches, and notes from here.', more: 'Reading, editing and storing work on any channel.' },
    ],
    recognise: (raw) => !!parse(raw)?.ok, isOwn, isRequest, describe, libraryItems, fullDump, skipOnSend,
    objects: [patchObject, panelObject],
    midiNotes: [
      `Program change 1-64 selects the patches ${m.label(0)} to ${m.label(63)}${m.parts ? ', 65-72 the patch presets 1-8' : ''}${which === 'jx03' ? ' (bank D only while it is in use)' : ''}.`,
      'Every setting of a patch also has a controller of its own. A controller has 0-127, so knobs and faders move in steps of 2.',
      ...(m.parts ? ['Controllers on the next channel go to the lower part. Controllers go to the part directly, not to the panel\'s patch.'] : []),
      'Controllers 1 modulation, 11 expression, 64 hold, 120, 121 and 123, and pitch bend. Its knobs can send controllers too, over USB unless that is changed.',
    ],
    _test: { R, patch, MODEL, target, read, write, memory, AREA, place, parse, initPatch, panelInit, panelAll, FW },
  };
}
