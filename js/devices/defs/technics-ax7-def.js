// The editor for the Technics SX-AX7, SX-AX5 and SX-AX3 (docs/devices/technics-ax7.md): the sounds of the Solo, Poly and Bass parts, the panel
// with its memories and MIDI settings, the rhythms of the composer and the sequencer. Checked with the units' own program in an emulator
// (tests/technics-ax7-emu.test.js), not on hardware.
//
// The unit answers no request: its panel starts each dump. It takes messages only while its MIDI data page is open and keeps them at once, so
// every send writes its memory. A sound or rhythm written to the place that plays is heard at once: Send and Live use the last place of the
// user for that and select it. A message that is cut short damages what it names, so only whole parts go out.

import { toast } from '../../core/ui/dom.js';
import * as F from './technics-ax7-format.js';
import * as S from './technics-ax7-sequence.js';
import * as T from './technics-ax7-translate.js';

const PAGE = 'its MIDI data page', states = new WeakMap(), none = {};
const chain = (g, key) => { g.emit?.('object', key); g.emit?.('names', key); };

export function makeAx(key) {
  const md = F.MODELS[key], { upTo } = F, DRUMS = 4, KEYS = Object.keys(F.GROUPS), last = (g) => md.users[g] - 1, asksPage = `The ${md.name} must show ${PAGE}.`;
  /** What is known for this session: the places read or stored, and whether each change is sent. */
  const stateOf = (ctx) => { const k = ctx?.data ?? none; if (!states.has(k)) states.set(k, { sounds: { solo: new Map(), poly: new Map(), bass: new Map() }, rhythms: new Map(), panel: null, live: new Set(), read: new Set(), was: new Map() }); return states.get(k); };
  /** The MIDI channel of a part: from the settings once they were read, else the factory's. */
  const channel = (part, ctx) => F.channelOf(stateOf(ctx).panel ?? F.initPanel(md), part), select = (part, n, ctx) => [0xc0 | channel(part, ctx), n];
  /** Notes what the unit holds after a store, and what it held (a store that is given up puts that back). */
  const note = (ctx, k, map, n, d) => { const { was } = stateOf(ctx); was.set(`${k}${n}`, { map, n, d: map.get(n) }); map.set(n, d); };
  const storeSound = (g, n, ctx, d) => { note(ctx, g, stateOf(ctx).sounds[g], n, F.legalSound(d, md)); return F.soundMessages(md, g, n, d); };
  const storeRhythm = (n, ctx, d) => { note(ctx, 'rhythm', stateOf(ctx).rhythms, n, F.legalRhythm(d)); return F.rhythmMessages(md, n, d); };
  /** The channels that each part had in this session, from dumps and sends; before any, the factory's. */
  const saw = (ctx, d) => { const s = stateOf(ctx); s.seen ??= upTo(5).map(() => new Set()); upTo(5).forEach((i) => s.seen[i].add(F.channelOf(d, i))); };
  const steady = (ctx, d) => F.steadyPart(d, stateOf(ctx).seen ?? upTo(5).map((i) => new Set([F.channelOf(F.initPanel(md), i)])));
  const storePanel = (ctx, d) => { const c = F.legalPanel(d), out = F.panelMessages(md, c, steady(ctx, c)); if (!stateOf(ctx).seen) saw(ctx, F.initPanel(md)); saw(ctx, c); stateOf(ctx).panel = c; return out; };
  /** What a collector holds goes to the session's state. Returns the keys of the objects that changed. */
  function keep(ctx, c) {
    const s = stateOf(ctx), out = []; for (const g of KEYS) if (c.sounds[g].size) { for (const [n, d] of c.sounds[g]) { s.sounds[g].set(n, d); s.read.add(`${g}${n}`); } out.push(g); }
    if (c.rhythms.size) { for (const [n, d] of c.rhythms) { s.rhythms.set(n, d); s.read.add(`rhythm${n}`); } out.push('rhythm'); } if (c.panel) { s.panel = c.panel; saw(ctx, c.panel); s.read.add('panel'); out.push('panel'); }
    if (c.allMemories) s.read.add('memories'); if (c.sequencer) s.read.add('sequencer'); return out;
  }

  // ---------------------------------------------------------------- the dumps that the panel starts
  const heard = { g: null, off: null };
  /** Keeps a dump when one comes. Called from def.status, as that runs when a connection opens. */
  function follow(g) {
    if (heard.g === g) return; heard.off?.(); Object.assign(heard, { g, off: null }); if (!g?.transport?.on) return; let timer = null, c = new F.Collector(md);
    const off = g.transport.on('sysex', (raw) => { const r = c.add(raw); if (!r || r === 'part') return; clearTimeout(timer); timer = setTimeout(() => { for (const k of keep(g.ctx, c)) chain(g, k); c = new F.Collector(md); }, r === 'end' ? 50 : 1500); });
    heard.off = () => { off?.(); clearTimeout(timer); };
  }
  /** Waits for a dump: what came, once it ended or nothing came for a while. */
  function listen(g, { first, start, has }) {
    return new Promise((resolve, reject) => {
      const c = new F.Collector(md); let timer, off;
      const end = () => { clearTimeout(timer); off?.(); if (has(c)) resolve(c); else reject(new Error(c.count ? 'The dump did not hold this part, or it was not complete.' : 'No data came. Start the dump on the unit.')); };
      const wait = (ms) => { clearTimeout(timer); timer = setTimeout(end, ms); };
      off = g.transport.on('sysex', (raw) => { if (!c.add(raw)) return; if (c.ended) end(); else wait(3000); }); wait(first); start?.();
    });
  }
  async function dumped(api, has) {
    const { g } = api, sim = g.transport.sim; if (!sim) api.toast?.(`On the unit: open ${PAGE} and start the dump of all data.`, '', 20000);
    const c = await listen(g, { first: sim ? 3000 : 90000, has, start: sim ? () => { for (const m of sim.dump()) setTimeout(() => g.transport.emit('sysex', Uint8Array.from(m)), 1); } : null });
    for (const k of keep(api.ctx, c)) if (g.emit) g.emit('names', k); return c;
  }

  // ---------------------------------------------------------------- what the pages share
  const page = (o) => ({ cols: 3, fetchOnOpen: false, readNeedsButton: 'start the dump on the unit', ...o });
  /** The Live button of a page: what it writes (build) and where. */
  const live = (k, where, build) => ({
    label: 'Live', title: `On or off: write each change to ${where}`, sends: true, run: async (api) => {
      const { live: on } = stateOf(api.ctx);
      if (!on.has(k) && !(await api.confirm('Live', `Each change then replaces ${where} on the unit. ${asksPage}`, 'Turn on'))) return false;
      if (on.has(k)) on.delete(k); else on.add(k); api.g.emit?.('badge', k); if (!on.has(k)) return false; await api.send(build(api.data, api.ctx)); return true;
    },
  });
  const badge = (k, where) => (g) => (stateOf(g.ctx).live.has(k) ? { text: 'Live', kind: 'live', title: `Each change is written to ${where}` } : null);
  const label = (i, users) => (i < users ? `User ${i + 1}` : `Preset ${i - users + 1}`);

  // ---------------------------------------------------------------- the sounds of a part
  const soundPage = (g) => {
    const { label: name, part } = F.GROUPS[g], users = md.users[g], place = `${name} sound ${label(last(g), users)}`, build = (d, ctx) => [...storeSound(g, last(g), ctx, d), select(part, last(g), ctx)];
    return page({
      key: g, page: `${name} sounds`, icon: { solo: '♪', poly: '♫', bass: '♩' }[g], label: `${name} sound`, size: F.SOUND, init: F.initSound, params: F.soundParams(md, g), layout: F.SOUND_LAYOUT.filter((x) => g === 'poly' || x !== F.G.tremolo).map((group) => ({ group })),
      warning: () => `The unit takes data only while it shows ${PAGE}. Changes go out after Send, or with Live on.`,
      note: `Send and Live write ${place} and select it. Factory MIDI channel of the part: ${F.channelOf(F.initPanel(md), part) + 1}.`,
      fetch: async (api) => { const m = (await dumped(api, (c) => c.sounds[g].size > 0)).sounds[g]; return Uint8Array.from(m.get(0) ?? [...m.values()][0]); },
      sendParam: (_p, _v, d, ctx) => (stateOf(ctx).live.has(g) ? storeSound(g, last(g), ctx, d) : []), sendAll: { label: `Send (writes ${label(last(g), users)})`, memory: true, build }, badge: badge(g, place),
      actions: [live(g, place, build), { label: 'Init', title: 'A plain sound of the first sources', run: async (api) => api.setData(F.initSound()) }],
      toSyx: (d) => F.soundMessages(md, g, last(g), d), fromSyx: (msgs) => [...F.collect(md, msgs).sounds[g].values()][0] ?? null,
      slots: {
        label: `${name} sounds`, banks: [[0, 'User'], [1, 'Preset']], count: (b) => (b ? md.codes[g].length - users : users), slotLabel: (b, i) => label(b ? users + i : i, users), writable: (b) => b === 0, scannable: () => false,
        names: () => null, recall: (b, i, ctx) => select(part, (b ? users : 0) + i, ctx),
        fetch: async (api, b, i) => { if (b) throw new Error('The unit does not send its preset sounds.'); const d = stateOf(api.ctx).sounds[g].get(i); if (!d) throw new Error('Click Get from device and start the dump on the unit first.'); return Uint8Array.from(d); },
        store: (_b, i, ctx, d) => storeSound(g, i, ctx, d), storeQuestion: (_b, i) => `Replace ${name} sound ${label(i, users)} on the unit? ${asksPage}`,
        note: (b) => (b ? 'Preset sounds can only be selected.' : 'Get from device reads all user sounds once you start the dump on the unit.'),
      },
      toCommon: T.toCommon(g), fromCommon: T.fromCommon(g),
    });
  };

  // ---------------------------------------------------------------- the panel and its memories
  const panel = page({
    key: 'panel', page: 'Panel and MIDI', icon: '⚙', label: 'Panel and MIDI', mainlib: false, size: F.PANEL, init: () => F.initPanel(md), params: F.panelParams(md), layout: F.PANEL_LAYOUT.filter((x) => x !== 'Memory' || md.memories).map((group) => ({ group })),
    note: 'What plays now, and the MIDI settings. Read the unit before you change them.', fetch: async (api) => (await dumped(api, (c) => !!c.panel)).panel, sendParam: () => [],
    sendAll: { label: 'Send (writes the settings)', memory: true, question: (d, ctx) => `Replace the panel and MIDI settings on the unit? ${asksPage}${steady(ctx, d) < 0 ? ' Every part had another channel in this session: the unit may keep the old channel of the part that it shows. Leave its function mode and open it again first.' : ''}`, build: (d, ctx) => storePanel(ctx, d) },
    toSyx: (d) => F.panelMessages(md, d), fromSyx: (msgs) => F.collect(md, msgs).panel,
  });
  const memories = page({
    key: 'memories', page: 'Panel memories', icon: '▦', label: 'Panel memories', mainlib: false, size: F.MEMORY * F.MEMORIES, init: F.initMemories, params: F.memoryParams(md), layout: F.MEMORY_LAYOUT.map((group) => ({ group })),
    note: 'The four panel memories. Split point and chord settings come back only with Panel memories recall at All settings.', fetch: async (api) => (await dumped(api, (c) => !!c.allMemories)).allMemories, sendParam: () => [],
    sendAll: { label: 'Send (writes all four)', memory: true, question: () => `Replace the four panel memories on the unit? ${asksPage}`, build: (d) => F.memoryMessages(md, d) },
    toSyx: (d) => F.memoryMessages(md, d), fromSyx: (msgs) => F.collect(md, msgs).allMemories,
  });

  // ---------------------------------------------------------------- the rhythms and the sequencer
  const end = md.rhythms - 1, rhythmBuild = (d, ctx) => [...storeRhythm(end, ctx, d), select(DRUMS, 20 + end, ctx)];
  const rhythm = page({
    key: 'rhythm', page: 'Rhythms', icon: '▤', label: 'Rhythm', mainlib: false, size: F.RHYTHM, init: F.initRhythm, params: F.rhythmParams(md), layout: F.RHYTHM_LAYOUT.map((group) => ({ group, ...(F.RHYTHM_INFO[group] ? { cols: 1 } : {}) })), groupInfo: F.RHYTHM_INFO,
    note: `Send writes rhythm User ${end + 1} and selects it. The tempo is a control of the unit, not a part of the rhythm.`,
    fetch: async (api) => { const m = (await dumped(api, (c) => c.rhythms.size > 0)).rhythms; return Uint8Array.from(m.get(0) ?? [...m.values()][0]); }, sendParam: () => [],
    sendAll: { label: `Send (writes User ${end + 1})`, memory: true, build: rhythmBuild }, toSyx: (d) => F.rhythmMessages(md, end, d), fromSyx: (msgs) => [...F.collect(md, msgs).rhythms.values()][0] ?? null,
    actions: [{ label: 'Init', title: 'An empty rhythm', run: async (api) => api.setData(F.initRhythm()) }],
    slots: {
      label: 'Rhythms', banks: [[0, 'User'], [1, 'Preset']], count: (b) => (b ? 20 : md.rhythms), slotLabel: (b, i) => `${b ? 'Preset' : 'User'} ${i + 1}`, writable: (b) => b === 0, scannable: () => false, names: () => null,
      recall: (b, i, ctx) => select(DRUMS, (b ? 0 : 20) + i, ctx),
      fetch: async (api, b, i) => { if (b) throw new Error('The unit does not send its preset rhythms.'); const d = stateOf(api.ctx).rhythms.get(i); if (!d) throw new Error('Click Get from device and start the dump on the unit first.'); return Uint8Array.from(d); },
      store: (_b, i, ctx, d) => storeRhythm(i, ctx, d), storeQuestion: (_b, i) => `Replace rhythm User ${i + 1} on the unit? ${asksPage}`,
      note: (b) => (b ? 'Preset rhythms can only be selected.' : 'Get from device reads all user rhythms once you start the dump on the unit.'),
    },
  });
  const seconds = Math.ceil((F.sequencerSize(md) / 112) * 0.18);
  const sequencer = page({
    key: 'sequencer', page: 'Sequencer', icon: '●', label: 'Sequencer', mainlib: false, size: F.sequencerSize(md), init: () => F.initSequencer(md), params: F.sequencerParams(md), layout: [{ group: 'Recorded' }, { group: 'Start' }],
    note: 'What the sequencer holds, to keep and to put back. The Tracks page shows and edits its events.', fetch: async (api) => (await dumped(api, (c) => F.isSequencer(md, c.sequencer))).sequencer, sendParam: () => [],
    sendAll: { label: 'Send (writes the sequencer)', memory: true, question: () => `Replace everything the sequencer holds on the unit? This takes about ${seconds} s. ${asksPage}`, build: (d) => F.sequencerMessages(md, F.isSequencer(md, d) ? d : F.initSequencer(md)) },
    toSyx: (d) => F.sequencerMessages(md, d), fromSyx: (msgs) => { const d = F.collect(md, msgs).sequencer; return F.isSequencer(md, d) ? d : null; },
  });
  const objects = [...KEYS.map(soundPage), ...(md.rhythms ? [rhythm] : []), ...(md.memories ? [memories] : []), panel, sequencer];

  // ---------------------------------------------------------------- demo unit
  function simulate() {
    const make = (g, i) => { const d = F.initSound(), put = (k, v) => F.SOUND_PARAMS.find((p) => p.key === k).set(d, v); put('attackSource', 1 + (i % 16)); put('lowSource', 1 + ((3 * i + F.GROUPS[g].id) % 16)); put('highSource', 1 + ((5 * i + 2) % 16)); put('highLevel', i % 3 ? 5 : 0); put('interval', i % 10); d[31] = i; return F.legalSound(d, md); };
    const beat = (i) => { const d = F.initRhythm(), put = (k, v) => rhythm.params.find((p) => p.key === k).set(d, v); for (const s of upTo(8)) { put(`d1.Note${4 * s + 1}`, s & 1 ? 38 : 36); put(`d2.Note${4 * s + 3}`, 48); put(`b.Note${4 * s + 1}`, 36 + (i % 5)); } for (const [k, n] of [['c1', 64], ['c2', 67], ['c3', 72]]) for (const s of [0, 16]) put(`${k}.Note${s + 1}`, n); return d; };
    const demoTracks = () => S.tracksOf(md).reduce((d, { key: t }) => { const e = [...S.headOf(t), ...upTo(16).flatMap((i) => { const tick = S.PPQ * i, note = t === 4 ? (i & 1 ? 38 : 36) : t === 3 ? 36 + 5 * ((i >> 2) & 1) : 60 + [0, 4, 7, 12][i & 3] + 5 * ((i >> 2) & 1); return [{ tick, bytes: [0x80 | note, (t === 2 ? 0 : 0x80) | (i & 3 ? 80 : 104)] }, { tick: tick + 72, bytes: [note] }]; })]; return S.withTrack(md, d, t, e); }, F.initSequencer(md));
    const unit = { sounds: Object.fromEntries(KEYS.map((g) => [g, upTo(md.users[g]).map((i) => make(g, i))])), rhythms: upTo(md.rhythms).map(beat), panel: F.initPanel(md), memories: F.initMemories(), sequencer: demoTracks(), program: {} };
    unit.dump = () => [F.dumpStart(md), ...['solo', 'poly', 'bass'].flatMap((g) => unit.sounds[g].flatMap((d, n) => F.soundMessages(md, g, n, d))), ...unit.rhythms.flatMap((d, n) => F.rhythmMessages(md, n, d)), ...F.panelMessages(md, unit.panel), ...(md.memories ? F.memoryMessages(md, unit.memories) : []), ...F.sequencerMessages(md, unit.sequencer), F.dumpEnd(md)];
    let c = new F.Collector(md);
    unit.handle = (raw) => {
      const m = Array.from(raw); if ((m[0] & 0xf0) === 0xc0) { const part = upTo(5).find((p) => F.channelOf(unit.panel, p) === (m[0] & 15)); if (part !== undefined) unit.program[part] = m[1]; return []; }
      const r = c.add(m); if (!r) return null; if (r === 'part' || r === 'start' || r === 'end') return [];
      for (const g of KEYS) for (const [n, d] of c.sounds[g]) unit.sounds[g][n] = d; for (const [n, d] of c.rhythms) unit.rhythms[n] = d; if (c.panel) unit.panel = c.panel; for (const [n, d] of c.memories) unit.memories.set(d, F.MEMORY * n);
      if (c.sequencer) unit.sequencer = c.sequencer; for (const x of [...Object.values(c.sounds), c.rhythms]) x.clear(); c.panel = null; return [];
    };
    return unit;
  }

  // ---------------------------------------------------------------- the definition
  const several = (n, one, many) => (n ? (n === 1 ? one : `${n} ${many}`) : null);
  const inWords = (c) => [...KEYS.map((g) => several(c.sounds[g].size, `${F.GROUPS[g].label} sound ${label([...c.sounds[g].keys()][0], md.users[g])}`, `${F.GROUPS[g].label} sounds`)), several(c.rhythms.size, `rhythm User ${[...c.rhythms.keys()][0] + 1}`, 'rhythms'),
    c.panel ? 'the panel and MIDI settings' : null, c.allMemories ? 'the panel memories' : null, F.isSequencer(md, c.sequencer) ? 'the sequencer' : null].filter(Boolean);
  let goesOn = false; // the last first message was ours and not whole yet: what follows with 7E belongs to it
  return {
    coverage: `Edits, stores and selects the user sounds${md.rhythms ? ', the rhythms of the composer, the panel memories' : ''} and the panel and MIDI settings, and the tracks of the sequencer. The unit sends data only when you start a dump on its panel, and takes data only while it shows ${PAGE}. Checked with its own program in an emulator, not on hardware.`,
    sysex: { manufacturer: [0x50] }, deviceId: false, identity: false, controllers: false, minGap: 20,
    gapAfter: (b) => (b[0] === 0xf0 ? 100 : (b[0] & 0xf0) === 0xc0 ? 150 : 0),
    unitSetup: [
      { name: 'MIDI data page', value: 'Open', where: 'Function mode, the page that sends and receives data.', need: 'each send, store and dump.', required: true, more: 'The unit ignores data on every other page. The manual gives the button.' },
      { name: 'Memory protect', value: 'Off', where: 'Function mode.', need: 'each send and store.', required: true, more: 'With protection on the unit refuses the data and shows an error.' },
      { name: 'Part channels', value: 'Solo 4, Poly 1, Bass 3, Drums 15', where: 'Function mode, MIDI settings.', need: 'the selection of sounds and rhythms.', more: 'The factory settings. After a dump the editor uses the channels of the unit. Program Change on the Poly channel must select Poly sounds.' },
    ],
    status: (g) => { follow(g); return []; }, isOwn: (raw) => F.isOwn(raw) && (raw[2] === 0x7e || raw[4] === md.byte), isRequest: () => false, prefer: () => 2,
    recognise: (raw) => { const m = F.parse(md, raw); if (!m) { goesOn = false; return false; } if (m.mark || m.kind !== undefined) { goesOn = !!m.more; return true; } const mine = goesOn; goesOn = mine && m.more; return mine; },
    panelDump: { text: `Open ${PAGE} and start the dump of all data`, quiet: 4000 },
    describe: (raw) => {
      const m = F.parse(md, raw); if (!m) return F.isOwn(raw) ? (raw[2] !== 0x7e && raw[4] !== md.byte ? 'Data of another model' : 'Damaged message') : null; if (m.mark) return m.mark === 'start' ? 'Start of a dump' : 'End of a dump'; if (m.kind === undefined) return 'More of the block before';
      if (m.kind === F.KIND.sound) { const g = KEYS.find((k) => F.GROUPS[k].id === m.n); return `${F.GROUPS[g].label} sound ${label(m.place, md.users[g])}`; }
      return { [F.KIND.panel]: 'Panel and MIDI settings', [F.KIND.memories]: `Panel memory ${m.n + 1}`, [F.KIND.rhythm]: `Rhythm User ${m.n + 1}`, [F.KIND.sequencer]: `Sequencer part ${m.n}` }[m.kind];
    },
    libraryItems: (msgs) => {
      const c = F.collect(md, msgs), one = (object, title, data, out) => ({ key: title, label: title, name: title, object, data, msgs: out });
      return [...KEYS.flatMap((g) => [...c.sounds[g]].map(([n, d]) => one(g, `${F.GROUPS[g].label} sound ${label(n, md.users[g])}`, d, F.soundMessages(md, g, n, d)))), ...[...c.rhythms].map(([n, d]) => one('rhythm', `Rhythm User ${n + 1}`, d, F.rhythmMessages(md, n, d))),
        ...(c.panel ? [one('panel', 'Panel and MIDI', c.panel, F.panelMessages(md, c.panel))] : []), ...(c.allMemories ? [one('memories', 'Panel memories', c.allMemories, F.memoryMessages(md, c.allMemories))] : []),
        ...(F.isSequencer(md, c.sequencer) ? [one('sequencer', 'Sequencer', c.sequencer, F.sequencerMessages(md, c.sequencer))] : [])];
    },
    sendQuestion: (msgs) => { const l = inWords(F.collect(md, msgs)); return l.length ? `This replaces ${l.join(', ')} on the unit. ${asksPage}` : null; },
    /** Only whole parts of this model go, each value in its range: the program does not check what it gets. */
    tidySend: (msgs, ctx) => {
      const own = msgs.filter((m) => F.isOwn(m)); if (!own.length) return msgs; const c = F.collect(md, own), marks = own.filter((m) => m[2] === 0x7a || m[2] === 0x7c).length;
      const out = [...KEYS.flatMap((g) => [...c.sounds[g]].flatMap(([n, d]) => storeSound(g, n, ctx, d))), ...[...c.rhythms].flatMap(([n, d]) => storeRhythm(n, ctx, d)), ...(c.panel ? storePanel(ctx, c.panel) : []), ...(c.allMemories ? F.memoryMessages(md, c.allMemories) : []),
        ...(F.isSequencer(md, c.sequencer) ? F.sequencerMessages(md, c.sequencer) : [])];
      if (out.length < own.length - marks) toast(`${own.length - marks - out.length} message(s) left out: not a whole part of the ${md.name}.`, 'warn', 8000); return [...msgs.filter((m) => !F.isOwn(m)), ...out];
    },
    /** The unit cannot be asked for a copy: a store over a place that no dump has shown yet needs a word. */
    beforeWrite: async (api, msgs) => {
      const c = F.collect(md, msgs), s = stateOf(api.ctx), places = [...KEYS.flatMap((g) => [...c.sounds[g].keys()].map((n) => `${g}${n}`)), ...[...c.rhythms.keys()].map((n) => `rhythm${n}`), ...(c.panel ? ['panel'] : []), ...(c.allMemories ? ['memories'] : []), ...(c.sequencer ? ['sequencer'] : [])];
      if (places.every((k) => s.read.has(k)) || (await api.confirm('No copy yet', 'The editor has not read what this replaces. To keep a copy, cancel and use Get from device first.', 'Replace'))) return true;
      for (const k of places) { const w = s.was.get(k); if (!w) continue; if (w.d) w.map.set(w.n, w.d); else w.map.delete(w.n); } return false;
    },
    simulate, objects,
    pages: [{
      key: 'tracks', label: 'Tracks', icon: '♬',
      view: (root, g) => { let v = null, gone = false; import('./technics-ax7-tracks-view.js').then((m) => { if (!gone) v = m.tracksView(root, g, { md, obj: sequencer, channels: (ctx) => upTo(5).map((p) => channel(p, ctx)) }); }).catch((err) => g.error(err, 'Tracks page')); return { destroy: () => { gone = true; v?.destroy?.(); } }; },
    }],
    _test: { stateOf, follow, md, F },
  };
}
