// The E-mu ProCussion (1991), OS 1.01. Everything here was read from its own OS, run in an emulator (tools/emu/procussion), and the
// editor's own messages were checked through it (check_editor.mjs). See docs/devices/emu-procussion.md. No unit was connected.
//
// SysEx F0 18 06 <device ID 0-15> <command> ... F7; a value is 14 bits (signed), low seven bits first:
//   00 n        asks for kit n (400h + b: the 64 kits of bank b), answered with 01 n + the kit, its zones and custom stacks + a sum.
//               The unit chooses the kit to send it and then the old one again: changes not stored are lost.
//               An 01 sent to a user kit (64-127) is stored there at once, then the kit in use is loaded again.
//   02 p / 03 p v ...   asks for one parameter / sets any number of them. Those of the kit are the edit buffer.
//   04 m / 05 m user zone map m (0-1): 24 times low key, high key; 06 / 07 program map, 128 kit numbers
//   08 / 09     master and channel settings; 0A / 0B version and what the unit holds; 0C n / 0D n names (0 kits, 1 stacks, 2 instruments)
// - There is no identity reply. It takes about 4 ms for each parameter set: a whole kit for the edit buffer is sent in 5 seconds.
import { charRange } from '../generic/namefield.js';
import * as P from './emu-procussion-params.js';
import { withFirmware } from './firmware-presets.js';
import { toCommon, fromCommon } from './emu-procussion-translate.js';

// ------------------------------------------------------------------ messages
export const CMD = { askKit: 0, kit: 1, ask: 2, set: 3, askZoneMap: 4, zoneMap: 5, askMap: 6, map: 7, askMaster: 8, master: 9, askVersion: 10, version: 11, askNames: 12, names: 13 };
const HEAD = 5, w14 = (v) => [v & 127, (v >> 7) & 127], n14 = (a, b) => { const v = a | (b << 7); return v > 8191 ? v - 16384 : v; };
const message = (dev, cmd, ...data) => Uint8Array.from([0xf0, 0x18, 6, dev & 15, cmd, ...data, 0xf7]);
const isOurs = (m, cmd) => m?.length > HEAD && m[0] === 0xf0 && m[1] === 0x18 && m[2] === 6 && (cmd === undefined || m[4] === cmd);
const body = (m) => Uint8Array.from(m.slice(HEAD, -1)), numberOf = (m) => n14(m[5], m[6]);
const kitMessage = (dev, n, d) => { const x = P.packKit(d); return message(dev, CMD.kit, ...w14(n), ...x, x.reduce((a, b) => a + b, 0) & 127); };
const isKit = (m) => isOurs(m, CMD.kit) && m.length === P.KIT_PACKED + HEAD + 4, kitData = (m) => P.unpackKit(m.slice(HEAD + 2, HEAD + 2 + P.KIT_PACKED));
const pairsOf = (m) => { const x = body(m), out = []; for (let i = 0; i + 3 < x.length; i += 4) out.push([x[i] | (x[i + 1] << 7), n14(x[i + 2], x[i + 3])]); return out; };
const setMessages = (dev, pairs, each = 32) => { const out = []; for (let i = 0; i < pairs.length; i += each) out.push(message(dev, CMD.set, ...pairs.slice(i, i + each).flatMap(([n, v]) => [...w14(n), ...w14(v)]))); return out; };
const wordsOf = (nums, d, from = 0, count = nums.length) => Array.from({ length: count }, (_, i) => [nums[from + i], P.word(d, from + i)]);
const editMessages = (dev, d) => setMessages(dev, wordsOf(P.KIT_NUMS, d));
const masterMessage = (dev, d) => message(dev, CMD.master, ...P.packMaster(P.setWord(Uint8Array.from(d), P.masterAt(0x3004), dev)));
const isMaster = (m) => isOurs(m, CMD.master) && m.length === P.MASTER_PACKED + HEAD + 1, masterData = (m) => P.unpackMaster(body(m));
const isMap = (m) => isOurs(m, CMD.map) && m.length === P.MAP_SIZE + HEAD + 1, mapMessage = (dev, d) => message(dev, CMD.map, ...d.subarray(0, P.MAP_SIZE));
const isZoneMap = (m, n) => isOurs(m, CMD.zoneMap) && m.length === P.ZONE_MAP + HEAD + 2 && (n === undefined ? m[5] < 2 : m[5] === n);
const zoneMapMessage = (dev, n, d) => message(dev, CMD.zoneMap, n, ...d.subarray(P.ZONE_MAP * n, P.ZONE_MAP * (n + 1)));
const zoneMaps = (msgs, d) => { for (const m of msgs) d.set(m.slice(HEAD + 1, -1), P.ZONE_MAP * m[5]); return d; };
const text = (b) => String.fromCharCode(...b).replace(/[\0 ]+$/, '');
const namesFrom = (m) => { const x = body(m), out = []; for (let i = 1; i + 13 <= x.length; i += 13) out.push(text(x.subarray(i, i + 13))); return out; };
const namesMessage = (dev, n, list) => message(dev, CMD.names, n, ...list.flatMap((t) => [...t.padEnd(12).slice(0, 12)].map((c) => c.charCodeAt(0) & 127).concat(0)));

const USER = 64, isUser = (n) => n >= USER && n < P.KITS;
const dev = (ctx) => (ctx?.deviceId ?? 0) & 15;
/** The channel whose kit the unit shows and edits. */
const shown = (ctx) => (ctx?.loaded?.has?.('master') && ctx.data?.master ? P.word(ctx.data.master, P.masterAt(0x3000)) : ctx?.channel ?? 0) & 15;
const chooseKit = (ctx, n) => setMessages(dev(ctx), [[P.channelNum(shown(ctx), 0), n]]);

// ------------------------------------------------------------------ demo mode and tests
/** A kit of our own under a ROM kit's name: stacks of the usual kinds, another set of them for each number. */
function demoKit(n) {
  const d = P.setKitName(P.initKit(), P.ROM_KIT_NAMES[n]), names = P.LAYOUT.stacks;
  DEMO_KINDS.forEach((kind, z) => { const fit = names.flatMap((t, i) => (kind.test(t) ? [i] : [])); if (fit.length) P.setWord(d, P.zoneAt(z, 0), P.FIRST_ROM_STACK + fit[(n * 5 + z) % fit.length]); });
  return d;
}
const DEMO_KINDS = [/kick/i, /snare/i, /snare|rim/i, /tom/i, /hat/i, /tom/i, /hat/i, /tom/i, /crash|cym/i, /ride/i, /tom/i, /clap/i, /cow/i, /conga/i, /bongo/i, /tamb/i, /shak|cabasa/i, /clave|block/i, /agogo|tri/i, /timb/i, /bass/i, /kick/i, /snare/i, /crash/i];
function simulate() {
  const st = { kits: Array.from({ length: P.KITS }, (_, n) => (n < USER ? demoKit(n) : P.initKit())), master: P.initMaster(), map: P.initProgramMap(), zones: P.initZoneMaps(), edit: null };
  for (let n = 0; n < 4; n++) { // a few kits of the user's own, whose first zones play custom stacks
    const d = st.kits[USER + n] = demoKit(n * 9);
    P.setKitName(d, `My ${P.kitName(d)}`.slice(0, 12));
    for (let s = 0; s < P.STACKS; s++) { P.setStackName(d, s, `Mine ${s + 1}`); P.setWord(d, P.layerAt(s, 0, 0), 1 + ((n * 8 + s * 27) % P.LAYOUT.instruments.length)); P.setWord(d, P.zoneAt(s, 0), s + 1); }
  }
  const mw = (n) => P.word(st.master, P.masterAt(n)), kitNow = () => P.channelNum(mw(0x3000), 0), load = () => { st.edit = Uint8Array.from(st.kits[mw(kitNow())]); };
  load();
  const get = (n) => (P.KIT_INDEX.has(n) ? P.word(st.edit, P.KIT_INDEX.get(n)) : P.MASTER_INDEX.has(n) ? mw(n) : 0);
  const set = (n, v) => {
    if (P.KIT_INDEX.has(n)) P.setWord(st.edit, P.KIT_INDEX.get(n), v);
    else if (P.MASTER_INDEX.has(n)) { P.setWord(st.master, P.masterAt(n), v); if (n === 0x3000 || n === kitNow()) load(); }
  };
  return {
    state: st,
    handle(raw) {
      const m = Uint8Array.from(raw), id = mw(0x3004);
      if ((m[0] & 0xf0) === 0xc0) { const multi = mw(0x3003) === 2, c = multi ? m[0] & 15 : mw(0x3000); if (mw(P.channelNum(c, 6))) set(P.channelNum(c, 0), P.word(st.map, m[1])); return []; }
      if (!isOurs(m)) return null;
      if (m[3] !== id) return [];
      const x = body(m), n = x.length > 1 ? n14(x[0], x[1]) : 0, show = (k) => kitMessage(id, k, st.kits[k]);
      switch (m[4]) {
        case CMD.askKit: load(); if (n >= 0x400) return n - 0x400 < 2 ? Array.from({ length: 64 }, (_, i) => show((n - 0x400) * 64 + i)) : []; return n >= 0 && n < P.KITS ? [show(n)] : [];
        case CMD.kit: if (isKit(m) && isUser(n)) { st.kits[n] = kitData(m); load(); } return [];
        case CMD.ask: { const p = x[0] | (x[1] << 7); return setMessages(id, [[p, get(p)]]); }
        case CMD.set: for (const [p, v] of pairsOf(m)) set(p, v); return [];
        case CMD.askZoneMap: return x[0] < 2 ? [zoneMapMessage(id, x[0], st.zones)] : [];
        case CMD.zoneMap: if (isZoneMap(m)) zoneMaps([m], st.zones); return [];
        case CMD.askMap: return [mapMessage(id, st.map)];
        case CMD.map: if (isMap(m)) st.map = x; return [];
        case CMD.askMaster: return [masterMessage(id, st.master)];
        case CMD.master: if (isMaster(m)) { const a = mw(P.AUDITION); st.master = P.setWord(masterData(m), P.masterAt(P.AUDITION), a); load(); } return [];
        case CMD.askVersion: return [message(id, CMD.version, 0, 0x31, 0x30, 0x31, ...w14(P.KITS), ...w14(P.LAYOUT.stacks.length), 0, ...w14(P.LAYOUT.instruments.length), 0x7f, 0, 0)];
        case CMD.askNames: return [namesMessage(id, x[0], x[0] === 0 ? st.kits.map(P.kitName) : x[0] === 1 ? P.LAYOUT.stacks : P.LAYOUT.instruments)];
        default: return [];
      }
    },
  };
}

// ------------------------------------------------------------------ the definition
const WHAT = ['request: kit', 'kit', 'request: parameter', 'parameters', 'request: user zone map', 'user zone map', 'request: program map', 'program map', 'request: master settings', 'master settings', 'request: version', 'version', 'request: names', 'names'];
const kits = P.kitParams(), master = P.masterParams(), programs = P.programParams(), zoneKeys = P.zoneMapParams();
const bankLabels = [[0, '000-063 ROM'], [1, '064-127 User']];

const reply = async (api, cmd, data, match, timeout = 3000) => { const r = await api.g.client.request(message(dev(api.ctx), cmd, ...data), { match: (_m, raw) => match(raw), timeout }); return Uint8Array.from(r.raw ?? r); };
const readKit = async (api, n) => kitData(await reply(api, CMD.askKit, w14(n), (raw) => isKit(raw) && numberOf(raw) === n));
const isValue = (raw) => isOurs(raw, CMD.set) && raw.length === 10;
/** The edit buffer, value by value (a kit request would lose it): the questions of a group follow the first one's answer at once. */
async function readEdit(api) {
  const d = new Uint8Array(P.KIT_SIZE), each = 32, ask = (n) => message(dev(api.ctx), CMD.ask, ...w14(n));
  for (let from = 0; from < P.KIT_NUMS.length; from += each) {
    const nums = P.KIT_NUMS.slice(from, from + each), got = new Map();
    const take = (raw) => { if (!isValue(raw)) return false; const [[n, v]] = pairsOf(raw); if (!nums.includes(n)) return false; if (!got.size) nums.slice(1).forEach((x) => api.g.client.sendNow(ask(x))); got.set(n, v); return true; };
    await api.g.client.request(ask(nums[0]), { collect: (_m, raw) => take(raw), complete: () => got.size === nums.length, timeout: 1500 });
    for (const [n, v] of got) P.setWord(d, P.KIT_INDEX.get(n), v);
  }
  return d;
}
async function readMaster(api) {
  const d = masterData(await reply(api, CMD.askMaster, [], isMaster));
  const [[, v]] = pairsOf(await reply(api, CMD.ask, w14(P.AUDITION), (raw) => isValue(raw) && pairsOf(raw)[0][0] === P.AUDITION));
  return P.setWord(d, P.masterAt(P.AUDITION), v);
}
const readNames = async (api, n) => namesFrom(await reply(api, CMD.askNames, [n], (raw) => isOurs(raw, CMD.names) && raw[5] === n, 9000));
const kitNames = async (api) => { const l = await readNames(api, 0); l.forEach((name, n) => api.g.setSlotName?.('kit', n >> 6, n & 63, name)); return l; };
async function learn(api) {
  const x = body(await reply(api, CMD.askVersion, [], (raw) => isOurs(raw, CMD.version))), stacks = n14(x[6], x[7]), instruments = n14(x[9], x[10]) + (x[11] === 0x7f ? 0 : n14(x[12], x[13]));
  // (a unit with more sounds names them itself; the built-in lists save five seconds)
  const plain = stacks === P.LAYOUT.stacks.length && instruments === P.LAYOUT.instruments.length;
  api.g.host?.device?.update?.({ procussionLayout: plain ? null : { stacks: await readNames(api, 1), instruments: await readNames(api, 2) } });
  await kitNames(api);
}
const readZoneMaps = async (api) => zoneMaps([await reply(api, CMD.askZoneMap, [0], (raw) => isZoneMap(raw, 0)), await reply(api, CMD.askZoneMap, [1], (raw) => isZoneMap(raw, 1))], P.initZoneMaps());
const readFirst = (key) => (ctx) => (ctx?.loaded?.has?.(key) ? null : 'Get from device first: changes are sent only then.');
const nameBox = { chars: charRange(32, 122) };

const stackMessages = (ctx, d, s) => setMessages(dev(ctx), wordsOf(P.KIT_NUMS, d, P.stackAt(s, 0), P.stackAt(1, 0) - P.stackAt(0, 0)));
async function copyStack(api) {
  const pick = (list) => list.map(([value, label]) => ({ value, label })), all = P.copySources(api.data, api.ctx);
  const f = await api.form('Copy stack', [{ key: 'from', label: 'From', type: 'select', value: P.STACKS + 1, options: pick(all) }, { key: 'to', label: 'To', type: 'select', value: 1, options: pick(all.slice(0, P.STACKS)) }],
    'Copy', "This replaces the second stack, in the kit being edited only.");
  if (!f || Number(f.from) === Number(f.to)) return;
  const s = Number(f.to) - 1, d = P.copyStack(api.data, Number(f.from), s);
  api.setData(d);
  api.send(stackMessages(api.ctx, d, s), `kit:copy${s}`);
}

const def = {
  simulate,
  identity: false,
  coverage: 'Edits every parameter of a kit (24 zones, eight custom stacks, modulation, footswitches), the master, channel, controller and submix settings, the program map and both user zone maps. Reads, names and stores the kits. Not covered: viewing angle, demo sequence (panel only). Checked with its own OS in an emulator, not on hardware.',
  unitSetup: [{ name: 'ID', value: 'the device ID set here (0 at first)', where: 'MIDI MODE page of the master settings', need: 'everything: the unit answers only its own ID.', required: true }],
  sysex: { manufacturer: [0x18], deviceIdDefault: 0, deviceIdMax: 15 },
  minGap: 5,
  // (4 ms for each parameter, 1.3 of them on the wire; a kit is stored and the one in use loaded again)
  gapAfter: (b) => (!isOurs(b) ? 0 : b[4] === CMD.kit ? 120 : b[4] === CMD.set ? (b.length > 10 ? Math.ceil(((b.length - 6) / 4) * 3.4) : pairsOf(b)[0]?.[0] >= 0x3000 ? 60 : 0) : [CMD.master, CMD.map, CMD.zoneMap].includes(b[4]) ? 120 : 0),
  deviceIds: ['emu-procussion'],
  recognise: (raw) => isOurs(raw),
  describe(raw) { return isOurs(raw) ? `E-mu ProCussion ${WHAT[raw[4]] ?? `message ${raw[4]}`}${isKit(raw) ? ` ${P.three(numberOf(raw))} "${P.kitName(kitData(raw))}"` : ''}` : null; },
  connectTasks: [{ label: 'Reading kit names', run: learn }],
  objects: [
    {
      key: 'kit', page: 'Kit', icon: '◆', label: 'Kit', size: P.KIT_SIZE, init: P.initKit, autoLoad: true, fetch: readEdit,
      params: kits, cols: 4, sections: P.KIT_SECTIONS, layout: P.KIT_LAYOUT, category: () => 'drums', patchKinds: ['rhythm'],
      sendParam: (p, v, d, ctx) => setMessages(dev(ctx), [[p.num, v]]),
      name: P.kitName, setName: P.setKitName,
      nameField: [
        { ...nameBox, length: P.NAME_LENGTH, get: P.kitName, set: P.setKitName, help: 'Up to 12 letters, digits and signs', send: (d, ctx) => setMessages(dev(ctx), wordsOf(P.KIT_NUMS, d, 0, P.NAME_LENGTH)), keys: Array.from({ length: P.NAME_LENGTH }, (_, i) => `n${i}`) },
        ...Array.from({ length: P.STACKS }, (_, s) => ({ ...nameBox, label: P.stackLabel(s + 1), card: 'Stack name', section: `s${s + 1}`, length: P.STACK_NAME_LENGTH, get: (d) => P.stackName(d, s), set: (d, t) => P.setStackName(d, s, t), help: 'Up to 10 letters, digits and signs', send: (d, ctx) => setMessages(dev(ctx), wordsOf(P.KIT_NUMS, d, P.stackAt(s, 0), P.STACK_NAME_LENGTH)), keys: Array.from({ length: P.STACK_NAME_LENGTH }, (_, i) => `s${s + 1}.${i}`) })),
      ],
      warning: (ctx) => {
        const m = ctx?.loaded?.has?.('master') ? ctx.data?.master : null;
        return m && P.word(m, P.masterAt(0x3003)) === 2 && shown(ctx) !== ctx.channel ? `The unit edits the kit of its channel ${shown(ctx) + 1}, the editor plays channel ${ctx.channel + 1}. Set Channel shown on the Master page.` : null;
      },
      note: 'The kit of the channel the unit shows. Changes are heard at once and lost when another kit is selected or read: use Store.',
      sendAll: { label: 'Send to edit buffer', title: 'Send the whole kit (heard at once, not stored). Takes about 5 seconds', build: (d, ctx) => editMessages(dev(ctx), d) },
      toSyx: (d, ctx) => kitMessage(dev(ctx), USER, d),
      fromSyx: (msgs) => { const m = msgs.find(isKit); return m ? kitData(m) : null; },
      actions: [
        { label: 'Init', title: 'The empty kit of a new unit', run: (api) => api.setData(P.initKit()) },
        { label: 'Copy stack…', title: "Copy any stack into one of this kit's own eight", run: copyStack },
      ],
      slots: {
        label: 'Kits', banks: bankLabels, count: 64, slotLabel: (b, i) => P.three(b * 64 + i), name: P.kitName,
        fetch: async (api, b, i) => (b === 0 && P.romKit(i)) || readKit(api, b * 64 + i), // a ROM kit out of the user's own firmware at once
        scanBank: async (api, b, onName) => { (await kitNames(api)).slice(b * 64, b * 64 + 64).forEach((name, i) => onName(i, name)); },
        recall: (b, i, ctx) => chooseKit(ctx, b * 64 + i),
        writable: (b) => b === 1,
        store: (b, i, ctx, d) => [kitMessage(dev(ctx), b * 64 + i, d), ...chooseKit(ctx, b * 64 + i)],
        stored: async (api, b, i, d) => { const back = await readKit(api, b * 64 + i); return back.every((x, k) => x === d[k]); },
        note: 'Reading a kit makes the unit load its own kit again: store your changes first.',
      },
      generator: { exclude: (p) => p.num < 12 },
      toCommon, fromCommon,
    },
    {
      key: 'master', page: 'Master', icon: '⚙', label: 'Master settings', size: P.MASTER_SIZE, init: P.initMaster, autoLoad: true, fetch: readMaster, mainlib: false, generator: false,
      params: master, cols: 4, namesFrom: ['kit'], layout: P.MASTER_LAYOUT,
      sections: [{ key: 'master', label: 'Master' }, ...Array.from({ length: 16 }, (_, c) => ({ key: `ch${c + 1}`, label: `Ch ${c + 1}` }))],
      sendParam: (p, v, d, ctx) => setMessages(dev(ctx), [[p.num, v]]),
      sendAll: { label: 'Send', title: 'Send all master and channel settings; the unit keeps them at once and loads its kit again', build: (d, ctx) => [masterMessage(dev(ctx), d), ...setMessages(dev(ctx), [[P.AUDITION, P.word(d, P.masterAt(P.AUDITION))]])] },
      toSyx: (d, ctx) => masterMessage(dev(ctx), d), fromSyx: (msgs) => { const m = msgs.find(isMaster); return m ? masterData(m) : null; },
      note: 'The unit keeps each change at once.',
      multi: {
        page: 'MIDI channels', label: 'Channels', count: 16, section: (i) => `ch${i + 1}`, partLabel: (i) => `Channel ${i + 1}`, on: (i, d) => !!P.word(d, P.masterAt(P.channelNum(i, 5))),
        columns: [{ label: 'MIDI', params: ['MIDI'], role: 'on' }, { label: 'Kit', params: ['Kit'], role: 'patch' }, { label: 'Volume', params: ['Volume'] }, { label: 'Pan', params: ['Pan'] }, { label: 'Zone map', params: ['Zone map'] }, { label: 'Velocity curve', params: ['Velocity curve'] }, { label: 'Program change', params: ['Program change'] }],
        mode: { param: 'MIDI mode', value: 2, note: 'The 16 channels play their own kits only in Multi mode.', button: 'Set MIDI mode to Multi' },
      },
    },
    {
      key: 'zonemaps', page: 'Zone maps', icon: '▦', label: 'User zone maps', size: 2 * P.ZONE_MAP, init: P.initZoneMaps, params: zoneKeys, cols: 4, mainlib: false, generator: false, fetch: readZoneMaps,
      sections: [{ key: 'u1', label: 'User 1' }, { key: 'u2', label: 'User 2' }], layout: P.ZONE_MAP_LAYOUT, warning: readFirst('zonemaps'),
      sendParam: (p, v, d, ctx) => (ctx.loaded?.has('zonemaps') ? zoneMapMessage(dev(ctx), p.map, d) : []),
      sendAll: { label: 'Send', title: 'Send both zone maps; the unit keeps them at once', build: (d, ctx) => [0, 1].map((m) => zoneMapMessage(dev(ctx), m, d)) },
      toSyx: (d, ctx) => [0, 1].map((m) => zoneMapMessage(dev(ctx), m, d)), fromSyx: (msgs) => { const l = msgs.filter((m) => isZoneMap(m)); return l.length ? zoneMaps(l, P.initZoneMaps()) : null; },
      note: "The keys of the 24 zones for channels whose Zone map (Master page) is User 1 or User 2, in place of each kit's own.",
      actions: [{ label: 'Default', title: "Both maps as the unit's own map Default", run: (api) => api.setData(P.initZoneMaps()) }],
    },
    {
      key: 'map', page: 'Program map', icon: '⇄', label: 'Program map', size: P.MAP_SIZE, init: P.initProgramMap, params: programs, cols: 4, mainlib: false, generator: false, sections: P.QUARTERS, layout: [...new Set(programs.map((p) => p.group))].map((group) => ({ group })), namesFrom: ['kit'],
      request: (ctx) => message(dev(ctx), CMD.askMap), match: isMap, decode: (m) => body(m), warning: readFirst('map'),
      sendParam: (p, v, d, ctx) => (ctx.loaded?.has('map') ? mapMessage(dev(ctx), d) : []),
      sendAll: { label: 'Send', title: 'Send the whole map; the unit keeps it at once', build: (d, ctx) => mapMessage(dev(ctx), d) },
      toSyx: (d, ctx) => mapMessage(dev(ctx), d), fromSyx: (msgs) => { const m = msgs.find(isMap); return m ? body(m) : null; },
      note: 'The kit each MIDI program number selects.',
      actions: [{ label: 'In order', title: 'Program 000 selects kit 000, and so on', run: (api) => api.setData(P.initProgramMap()) }],
    },
  ],
  libraryItems: (msgs) => {
    const out = [], maps = msgs.filter((m) => isZoneMap(m));
    msgs.forEach((m, k) => {
      if (isKit(m)) { const n = numberOf(m), d = kitData(m); out.push({ key: `k${k}`, label: `Kit ${P.three(n)}`, name: P.kitName(d), object: 'kit', data: d, msgs: isUser(n) ? [m] : editMessages(m[3], d) }); }
      else if (isMap(m)) out.push({ key: `m${k}`, label: 'Program map', name: '', object: 'map', data: body(m), msgs: [m] });
      else if (isMaster(m)) out.push({ key: `s${k}`, label: 'Master settings', name: '', object: 'master', data: masterData(m), msgs: [m] });
    });
    if (maps.length) out.push({ key: 'zonemaps', label: 'User zone maps', name: '', object: 'zonemaps', data: zoneMaps(maps, P.initZoneMaps()), msgs: maps });
    return out;
  },
  fullDump: [
    ...[1, 0].map((b) => ({ label: `Kits ${bankLabels[b][1]}`, bytes: (ctx) => message(dev(ctx), CMD.askKit, ...w14(0x400 + b)), expect: 64, timeout: 4000, quiet: 3000, seconds: 54, accept: isKit, ...(b ? {} : { group: 'ROM kits', optional: true }) })),
    { label: 'Master settings', bytes: (ctx) => message(dev(ctx), CMD.askMaster), expect: 1, timeout: 4000, seconds: 1, accept: isMaster },
    { label: 'Program map', bytes: (ctx) => message(dev(ctx), CMD.askMap), expect: 1, timeout: 3000, seconds: 1, accept: isMap },
    { label: 'User zone maps', bytes: (ctx) => [0, 1].map((m) => message(dev(ctx), CMD.askZoneMap, m)), expect: 2, timeout: 3000, seconds: 1, accept: (raw) => isZoneMap(raw) },
  ],
  requests: [
    { label: 'Version', bytes: (ctx) => message(dev(ctx), CMD.askVersion) },
    ...['Kit names', 'Stack names', 'Instrument names'].map((label, n) => ({ label, bytes: (ctx) => message(dev(ctx), CMD.askNames, n) })),
    { label: 'Master settings', bytes: (ctx) => message(dev(ctx), CMD.askMaster) },
    { label: 'Program map', bytes: (ctx) => message(dev(ctx), CMD.askMap) },
  ],
  midiNotes: [
    "The SysEx device ID is ID on the unit's MIDI MODE page (0-15).",
    'A program change selects a kit through the program map, on channels whose Program change is on.',
    'The numbers of the volume, pan and other controllers are on the Master page.',
  ],
  _codec: { message, isOurs, kitMessage, isKit, kitData, numberOf, pairsOf, setMessages, editMessages, masterMessage, masterData, CMD },
};
export default withFirmware(def, P.firmware, ['kit']);
