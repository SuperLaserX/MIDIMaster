// The editor of the Dynacord ADD-two, ADS and ADS-K (software 2.00): the mix being played, the 50 stored ones, settings, chain,
// sample settings, the complete dump and the demo unit. M: the bytes of the model (dynacord-addtwo-data.js, dynacord-ads-data.js);
// o: its words, pages and times. Read from the units' own software (68000), run in an emulator; no unit was connected.
//
// - Any byte of the mix being played can be written and read back, so edits are heard live. It listens only while its display
//   shows the MIX page, and says nothing otherwise.
// - There is no message to read a stored mix: it is chosen by program change (which drops unsaved changes) and read as played.
//   The program change needs its MIDI PROGRAM CHANGE on and its CHAIN MODE off; both are looked up and put back here.
// - Memory lasts until the unit is switched off; only its own disk pages keep it.
import { two, upTo } from './dynacord-common.js';
import { sampleWav, simulateDumps } from './dynacord-wav.js';

export function dynacord(M, o) {
  const { CMD } = M, { NAME, thing } = o, Thing = thing[0].toUpperCase() + thing.slice(1);
  const get = (api, bytes, of) => api.request(bytes, (m) => of(m) !== null, of);
  const nameOf = (m) => M.mixPart(m)?.name ?? null, allOf = (m) => M.mixPart(m)?.all ?? null;
  async function readMix(api) {
    const name = await get(api, M.message(CMD.askName), nameOf), all = await get(api, M.askMixMsg(), allOf);
    return Uint8Array.from([...name, ...all]);
  }

  // ------------------------------------------------------------------ choosing stored mixes
  /** What must be sent before mixes can be chosen, and what puts it back, from the unit's MIDI settings and its chain. */
  function ways(setup, chain) {
    const before = [], after = [];
    if (setup && !setup[M.SET.programChange]) { before.push(M.setupMsg(setup.with(M.SET.programChange, 1))); after.push(M.setupMsg(setup)); }
    if (chain?.[0]) { before.push(M.chainMsg(chain.with(0, 0))); after.push(M.chainMsg(chain)); }
    return { before, after };
  }
  const choose = (channel, n) => [0xc0 | (channel & 15), n];
  async function withMixes(api, run) {
    const setup = await get(api, M.message(CMD.askSetup), M.setupOf), chain = await get(api, M.message(CMD.askChain), M.chainOf), w = ways(setup, chain);
    if (w.before.length) api.send(w.before);
    try { return await run((i) => api.send([choose(setup[M.SET.basic], i + 1)])); } finally { if (w.after.length) api.send(w.after); }
  }
  const fetchMix = (api, _b, i) => withMixes(api, async (go) => { go(i); return readMix(api); });
  async function scanNames(api, _b, onName, shouldStop) {
    const now = await readMix(api);
    await withMixes(api, async (go) => {
      for (let i = 0; i < M.MIXES && !shouldStop?.(); i++) { go(i); onName(i, M.mixName.get(await get(api, M.message(CMD.askName), nameOf))); }
    });
    api.send(M.mixMsgs(now));
  }

  // ------------------------------------------------------------------ the mix
  async function copyChannel(api) {
    const options = upTo(M.CHANNELS).map((c) => ({ value: c, label: `${c + 1}: ${M.drumName(api.data, c) || `no ${thing}`}` })), yes = [{ value: 1, label: 'Yes' }, { value: 0, label: 'No' }];
    const f = await api.form('Copy channel', [{ key: 'from', label: 'From', type: 'select', value: 0, options }, { key: 'to', label: 'To', type: 'select', value: 1, options }, { key: 'midi', label: o.copyToo, type: 'select', value: 0, options: yes }], 'Copy', 'This replaces the second channel of the mix being played.');
    if (!f || Number(f.from) === Number(f.to)) return;
    const c = Number(f.to), d = M.copyChannel(api.data, Number(f.from), c, { midi: !!Number(f.midi) });
    api.setData(d);
    api.send([M.writeMsg(c + 1, 0, M.channelBytes(d, c)), M.applyMsg(c + 1)]);
  }
  async function showSounds(api) {
    let l;
    try { l = await get(api, M.message(CMD.askDrums), M.drumsOf); } catch (e) { throw o.noNames ? new Error(o.noNames) : e; }
    await api.confirm(`${Thing}s on the unit`, `${l.length} of 100: ${l.join(', ') || 'none'}`, 'OK');
  }
  const shared = (d) => { const l = M.clashes(d); return l.length ? ` ${l.map((n) => `"${n}"`).join(' and ')} ${l.length > 1 ? 'are' : 'is'} on several channels with different settings: only those of the last channel are kept. Give them different names to keep both.` : ''; };
  const gates = (d) => { const l = [...new Set(M.cutGates(d))]; return l.length ? ` A gate time of envelope 1 or 3 above 63 is stored 64 lower, a fault of the unit: ${l.map((n) => `"${n}"`).join(', ')}.` : ''; };
  const mix = {
    key: 'mix', page: 'Mix', icon: '◆', label: 'Mix', size: M.MIX, init: M.initMix, name: (d) => M.mixName.get(d), category: () => 'drums', patchKinds: ['rhythm'], fetch: readMix,
    params: M.PARAMS, cols: 3, sections: M.SECTIONS, sectionLabel: 'Channel', layout: M.LAYOUT, groupInfo: M.GROUP_INFO, namesFrom: ['sample'],
    nameField: [
      { label: 'Mix name', ...M.mixName, chars: M.CHARS, help: 'As the display shows them', send: (d) => M.nameMsg(d) },
      ...upTo(M.CHANNELS).map((c) => ({
        label: `${Thing} name`, card: `${c + 1} ${Thing}`, section: `ch${c + 1}`, part: c, length: M.NAME, chars: M.CHARS, help: `Empty: no ${thing} on this channel. A new name makes a new ${thing} when stored`,
        get: (d) => M.drumName(d, c), set: (d, t) => M.setDrumName(d, c, t), send: (d) => [M.writeMsg(c + 1, 0, M.channelBytes(d, c)), M.applyMsg(c + 1)],
      })),
    ],
    note: `Edits are heard at once. Store keeps them until the ${NAME} is switched off: save to disk on the unit.`,
    // the byte (two for a sample's number), then the word to use it
    sendParam: (p, _v, d) => [M.writeMsg(p.part + 1, p.at, d.subarray(p.offset, p.offset + (p.size || 1))), M.applyMsg(p.part + 1)],
    sendAll: { label: 'Send', title: 'Replace the mix being played', build: (d) => M.mixMsgs(d) },
    actions: [
      { label: 'Init', title: o.initTitle, run: (api) => { const d = M.initMix(); api.setData(d); api.send(M.mixMsgs(d)); } },
      { label: 'Copy channel…', title: 'One channel onto another', run: copyChannel },
      ...(o.actions?.({ get }) ?? []),
      { label: `${Thing}s on the unit…`, title: `The names of the stored ${thing}s`, needs: 'reply', run: showSounds },
    ],
    toSyx: (d) => M.mixMsgs(d), fromSyx: (msgs) => M.mixesIn(msgs)[0]?.data ?? null, toCommon: M.toCommon, fromCommon: M.fromCommon,
    generator: { exclude: (p) => p.part !== undefined && o.leave.test(p.key) },
    slots: {
      label: 'Mixes', banks: [[0, 'Mixes 1-50']], count: M.MIXES, slotLabel: (_b, i) => two(i + 1), name: (d) => M.mixName.get(d), namesOnOpen: false, needs: 'reply', storeNeeds: 'sysex',
      fetch: fetchMix, scanBank: scanNames, scanNote: () => `The ${NAME} is taken through all its mixes, about ${o.scan} seconds. The mix being played, with its unsaved changes, is put back at the end.`,
      recall: (_b, i, ctx) => choose(ctx?.loaded?.has?.('global') ? ctx.data.global[M.SET.basic] : ctx?.channel ?? 0, i + 1),
      play: (api, _b, i) => withMixes(api, async (go) => { go(i); await get(api, M.message(CMD.askName), nameOf); }),
      store: (_b, i, _ctx, d) => M.storeMsgs(d, i + 1), stored: async (api, _b, i, d) => M.heldAs(d, await fetchMix(api, 0, i)),
      storeQuestion: (_b, i, _ctx, d) => `Store as mix ${two(i + 1)}? This replaces what is there. ${Thing}s are stored by name: a ${thing} with the same name changes in every mix that uses it.${shared(d)}${gates(d)}`,
      note: 'Opening or playing a mix makes it the one being played; unsaved changes on the unit are lost.',
    },
    multi: {
      page: 'MIDI channels', label: 'Channels', count: M.CHANNELS, section: (i) => `ch${i + 1}`, partLabel: (i) => `Channel ${i + 1}`, channels: [[0, 'OMNI'], ...upTo(16).map((n) => [n + 1, String(n + 1)])], on: (i, d) => M.inUse(d, i),
      columns: [{ label: Thing, role: 'name' }, ...o.columns.before, { label: 'MIDI channel', params: ['MIDI channel'], role: 'channel' }, ...o.columns.after.map((p) => ({ label: p, params: [p] }))],
      note: 'Channels on one MIDI channel and key sound together.',
    },
  };

  // ------------------------------------------------------------------ settings, chain, samples: sent whole, so only once read
  const kept = 'Kept until the unit is switched off, or saved to disk there.';
  const once = (key, more) => ({ key, mainlib: false, generator: false, warning: (ctx) => (ctx?.loaded?.has?.(key) ? null : 'Get from device first: changes are sent only then.'), note: kept, ...more });
  const ifRead = (key, build) => (p, _v, d, ctx) => (ctx?.loaded?.has?.(key) ? build(d, p) : null);
  const settingsMsgs = (d) => M.PARTS.map((p) => p.msg(d)), isSettings = (m) => M.PARTS.some((p) => p.of(m));
  const global = once('global', {
    page: 'Settings', icon: '⚙', label: 'Settings', size: M.GLOBAL, init: M.initGlobal, params: M.GLOBAL_PARAMS, cols: 3, ...(M.GLOBAL_SECTIONS ? { sections: M.GLOBAL_SECTIONS } : {}), layout: M.GLOBAL_LAYOUT, groupInfo: M.GLOBAL_INFO ?? {}, autoLoad: true,
    fetch: async (api) => { const l = []; for (const p of M.PARTS) l.push(...await get(api, M.message(p.ask), p.of)); return Uint8Array.from(l); },
    nameField: { label: 'Mix set name', ...M.setName, chars: M.CHARS, help: 'The name of the whole memory, as saved to disk', send: (d, ctx) => ifRead('global', M.PARTS[0].msg)(null, 0, d, ctx) },
    sendParam: ifRead('global', (d, p) => M.PARTS.findLast((x) => p.offset >= x.from).msg(d)), toSyx: settingsMsgs, fromSyx: M.globalOf,
    sendAll: { label: 'Send', title: 'Send all the settings', build: settingsMsgs, question: () => `This replaces the settings of the ${NAME}. Go on?` },
  });
  const chain = once('chain', {
    page: 'Chain', icon: '⇄', label: 'Chain', size: M.CHAIN, init: M.initChain, params: M.CHAIN_PARAMS, cols: 4, sections: M.CHAIN_SECTIONS, layout: [...new Set(M.CHAIN_PARAMS.map((p) => p.group))].map((group, i) => ({ group, ...(i ? { wide: true } : {}) })), namesFrom: ['mix'],
    groupInfo: Object.fromEntries(M.CHAIN_PARAMS.map((p) => [p.group, { steps: false }])), // (mixes are chosen from lists, not drawn)
    autoLoad: true,
    request: () => M.message(CMD.askChain), match: (m) => !!M.chainOf(m), decode: M.chainOf, sendParam: ifRead('chain', M.chainMsg), toSyx: (d) => M.chainMsg(d), fromSyx: (msgs) => msgs.map(M.chainOf).find(Boolean) ?? null,
    sendAll: { label: 'Send', title: 'Send the mode and all 128 steps', build: (d) => M.chainMsg(d), question: () => `This replaces the chain of the ${NAME}. Go on?` },
  });
  /** (a number without a sample stays unanswered) */
  const askSample = (api, i) => api.request(M.askSampleMsg(i), (m) => { const d = M.sampleOf(m); return !!d && M.sampleNumber(d) === i; }, M.sampleOf);
  async function sampleNames(api, _b, onName, shouldStop) {
    const count = await get(api, M.message(CMD.askCount), M.countOf);
    for (let i = 0; i < count && !shouldStop?.(); i++) { let d = null; try { d = await askSample(api, i); } catch { /* erased */ } if (d) onName(i, M.sampleName.get(d)); }
  }
  const freeWords = (m) => (M.isOwn(m) && m[4] === CMD.free && m.length === 10 ? Array.from(m.slice(5, -1)).reduce((n, v) => n * 128 + v, 0) : null);
  const samplesThere = async (api) => { if (!await get(api, M.message(CMD.askCount), M.countOf)) throw new Error(`The ${NAME} has no samples in memory.`); return askSample(api, 0); };
  const sample = once('sample', {
    page: 'Samples', icon: '∿', label: 'Sample settings', size: M.SAMPLE, init: () => M.initSample(), params: M.SAMPLE_PARAMS, cols: 3, layout: ['Sample', 'Loop 1', 'Loop 2'].map((group) => ({ group })), autoLoad: false, fetchOnOpen: false,
    fetch: samplesThere, warning: (ctx) => (ctx?.loaded?.has?.('sample') ? null : 'Open a sample from the list first: changes are sent only then.'), note: `Name, tuning and loops. Save as WAV and Import WAV carry the sound itself. ${kept}`,
    actions: sampleWav({ NAME, ask: askSample, count: (api) => get(api, M.message(CMD.askCount), M.countOf), free: (api) => get(api, M.message(CMD.askFree), freeWords), put: M.sampleMsg }),
    nameField: { label: 'Sample name', ...M.sampleName, chars: M.CHARS, help: 'As the display shows them', send: (d, ctx) => ifRead('sample', M.sampleMsg)(null, 0, d, ctx) },
    sendParam: ifRead('sample', M.sampleMsg),
    slots: {
      label: 'Samples', banks: [[0, 'Samples in memory']], count: M.SAMPLES, slotLabel: (_b, i) => String(i + 2), name: (d) => M.sampleName.get(d), needs: 'reply', namesOnOpen: true, scanBank: sampleNames, writable: () => false,
      fetch: (api, _b, i) => askSample(api, i), note: `Numbers as the ${thing}s use them; 1 is the built-in sine wave.`,
    },
  });

  // ------------------------------------------------------------------ the complete dump
  let seen = {}; // what the first steps of a dump brought: the unit's settings and chain
  const both = (got) => got.some((m) => nameOf(m)) && got.some((m) => allOf(m));
  const mixStep = (label, entry, before, more) => ({ label, entry, expect: both, timeout: 4000 * o.long, seconds: 1.8 * o.long, retry: 1, accept: (m) => !!(nameOf(m) || allOf(m)), bytes: (ctx) => [...before(ctx), M.message(CMD.askName), M.askMixMsg()], ...more });
  const fullDump = [
    { label: 'Settings', entry: 'Settings', bytes: () => { seen = {}; return M.PARTS.map((p) => M.message(p.ask)); }, expect: M.PARTS.length, timeout: 3000, seconds: 0.3, retry: 1, accept: (m) => { const s = M.setupOf(m); if (s) seen.setup = s; return isSettings(m); } },
    { label: 'Chain', entry: 'Chain', bytes: () => M.message(CMD.askChain), expect: 1, timeout: 3000, seconds: 0.2, retry: 1, accept: (m) => { const c = M.chainOf(m); if (c) seen.chain = c; return !!c; } },
    mixStep('Mix being played', 'Mix being played', () => [], { index: 0 }),
    ...upTo(M.MIXES).map((i) => mixStep(`Mix ${two(i + 1)}`, 'Mixes', (ctx) => [...(i ? [] : ways(seen.setup, seen.chain).before), choose(seen.setup?.[M.SET.basic] ?? ctx?.channel ?? 0, i + 1)], { index: i + 1 })),
  ];
  /** The unit's answers do not say which mix they are, and could not be sent back: each mix is kept as the messages that store it. */
  function afterFullDump({ results, send }) {
    let now = null;
    for (const r of results) {
      if (r.step?.index === undefined) continue;
      const d = M.mixesIn([...r.messages].sort((a, b) => b[4] - a[4]))[0]?.data; // (the name first)
      if (d && !r.step.index) now = d;
      r.messages = d ? (r.step.index ? M.storeMsgs(d, r.step.index) : M.mixMsgs(d)).map((m) => Uint8Array.from(m)) : [];
      r.count = r.messages.length;
    }
    if (!results.some((r) => r.step?.index)) return;
    for (const m of [...ways(seen.setup, seen.chain).after, ...(now ? M.mixMsgs(now) : [])]) send(m);
  }

  // ------------------------------------------------------------------ the unit's side of the messages, for demo mode
  function simulate() {
    const N = M.CHANNELS, SIZE = M.CHANNEL;
    const st = { page: true, edit: M.initMix(), mixes: new Map(), drums: new Map(), setup: M.initGlobal(), chain: M.initChain(), samples: ['BASSDRUM', 'SNARE 1', 'HIHAT CL', 'TOM LOW'].map((n, i) => M.initSample(i, n, 9000 + 4000 * i)) };
    const ch = (d, c) => d.subarray(M.NAME + SIZE * c, M.NAME + SIZE * (c + 1));
    const keepDrum = (c) => { const n = M.drumName(st.edit, c); if (M.inUse(st.edit, c) && (st.drums.has(n) || st.drums.size < 100)) { const own = M.storedDrum(st.edit, c); st.drums.set(n, own); ch(st.edit, c).set(own, M.FROM); } };
    const keepMix = (n) => st.mixes.set(n, st.edit.slice());
    const load = (n) => {
      st.edit = (st.mixes.get(n) ?? M.emptyMix(n ? 'BLANK MIX' : 'DEFAULT')).slice();
      for (let c = 0; c < N; c++) { const own = st.drums.get(M.drumName(st.edit, c)); if (M.inUse(st.edit, c) && own) ch(st.edit, c).set(own, M.FROM); }
    };
    o.demo(st).forEach((d, i) => { st.edit = d; for (let c = 0; c < N; c++) keepDrum(c); keepMix(i + 1); });
    load(1);
    const dumps = simulateDumps(st.samples), out = (...l) => l.map((m) => { const b = Uint8Array.from(m); b[3] = 0; return b; });
    return {
      state: st,
      handle(bytes) {
        const b = Array.from(bytes), s = st.setup;
        if (b[1] === 0x7e) return dumps.handle(b);
        if ((b[0] & 0xf0) === 0xc0) { if ((b[0] & 15) === s[M.SET.basic] && s[M.SET.programChange]) load((st.chain[0] ? st.chain[1 + b[1]] : b[1]) % 51); return null; }
        if (!M.isOwn(b) || !st.page) return null;
        const part = M.PARTS.find((p) => p.ask === b[4]), given = M.PARTS.find((p) => p.of(b));
        if (part) return out(part.msg(s));
        if (given) { s.set(given.of(b), given.from); return null; }
        const d = b.slice(5, -1), w = M.WIDE ? 1 : 0, at = w ? (d[1] << 7) | d[2] : d[1], n = (d[2 + w] << 7) | d[3 + w];
        switch (b[4]) {
          case CMD.write: if (d[0] <= N && at + n <= SIZE) for (const c of d[0] ? [d[0] - 1] : upTo(N)) for (let i = 0; i < n; i++) ch(st.edit, c)[at + i] = (d[4 + w + 2 * i] << 7) | d[5 + w + 2 * i]; return null;
          case CMD.askMix: { const l = upTo(d[0] ? 1 : N).flatMap((c) => [...ch(st.edit, d[0] ? d[0] - 1 : c).subarray(at, at + n)]); return out(M.message(CMD.write, [...d, ...l.flatMap((v) => [v >> 7, v & 127])])); }
          case CMD.askCount: return out(M.message(CMD.count, [st.samples.length >> 7, st.samples.length & 127]));
          case CMD.askFree: return out(M.message(CMD.free, [0, 61, 62, 16]));
          case CMD.askSample: { const x = st.samples[(d[0] << 7) | d[1]]; return x ? out(M.sampleMsg(x)) : null; }
          case CMD.sample: { const x = M.sampleOf(b), i = x && M.sampleNumber(x); if (x && st.samples[i]) { x.set(st.samples[i].subarray(18, 22), 18); st.samples[i] = x; } return null; }
          case CMD.askName: return out(M.nameMsg(st.edit));
          case CMD.name: st.edit.set(d.slice(0, 10), 0); return null;
          case CMD.askDrums: return out(M.message(CMD.drums, [...st.drums.keys()].flatMap((t) => [...t.padEnd(10)].map((x) => x.charCodeAt(0) & 127))));
          case CMD.storeDrum: keepDrum(d[0]); return null;
          case CMD.storeMix: keepMix(d[0]); return null;
          case CMD.askChain: return out(M.chainMsg(st.chain));
          case CMD.chain: { const x = M.chainOf(b); if (x) st.chain = x; return null; }
          default: return null;
        }
      },
    };
  }

  const WHAT = { [CMD.write]: 'mix data', [CMD.apply]: 'use the mix data', [CMD.askMix]: 'request: mix data', [CMD.askCount]: 'request: number of samples', [CMD.count]: 'number of samples', [CMD.askFree]: 'request: free memory', [CMD.free]: 'free memory', 7: 'erase a sample', 8: 'trim a sample', [CMD.askSample]: 'request: sample settings', [CMD.sample]: 'sample settings', [CMD.askSetup]: 'request: MIDI settings', [CMD.setup]: 'MIDI settings', [CMD.askName]: 'request: mix name', [CMD.name]: 'mix name', [CMD.askDrums]: `request: ${thing} names`, [CMD.drums]: `${thing} names`, 17: `delete a ${thing}`, [CMD.storeDrum]: `store a ${thing}`, [CMD.storeMix]: 'store the mix', 20: 'request: disk contents', 21: 'disk contents', 22: 'load from disk', 23: 'delete on disk', 24: 'save to disk', [CMD.askChain]: 'request: chain', [CMD.chain]: 'chain', ...o.what };
  const ASKS = [CMD.askMix, CMD.askCount, CMD.askFree, CMD.askSample, CMD.askName, CMD.askDrums, CMD.askChain, 20, ...M.PARTS.map((p) => p.ask)];
  const holds = (m) => !!(M.mixPart(m) || isSettings(m) || M.chainOf(m) || M.sampleOf(m));
  const goes = (m) => (holds(m) && !M.mixPart(m)?.all) || (m.length === 7 && ((m[4] === CMD.apply && m[5] <= M.CHANNELS) || (m[4] === CMD.storeDrum && m[5] < M.CHANNELS)));
  return {
    simulate,
    coverage: o.coverage,
    sds: false, // (the Samples page does it: the unit needs its own page open and loop points from 1)
    sysex: { manufacturer: [0x30] },
    deviceId: false, identity: false, // it takes any message sent to channel 7F; no answer to an identity request
    deviceIds: o.ids,
    // o.times (ms, worked off at 8 MHz): a mix stored or chosen, one channel used, all, a drum or sound stored; it takes 4096 bytes ahead
    gapAfter: (b) => ((b[0] & 0xf0) === 0xc0 ? o.times.choose : !M.isOwn(b) ? 0 : b[4] === CMD.storeMix ? o.times.mix : b[4] === CMD.apply ? (b[5] ? o.times.one : o.times.all) : b[4] === CMD.storeDrum ? o.times.sound : 0),
    unitSetup: [
      { name: 'Display', value: 'the MIX page', where: 'the page with the number and name of the mix, as after switching on', required: true, need: 'everything.', more: 'On any other page messages are ignored without a word.' },
      { name: 'Software', value: '2.00', required: true, need: 'everything.', more: o.versions },
    ],
    recognise: (raw) => holds(raw), isOwn: M.isOwn, isRequest: (raw) => M.isOwn(raw) && ASKS.includes(raw[4]),
    describe: (raw) => { if (!M.isOwn(raw)) return null; const x = M.mixPart(raw); return `${o.unit} ${WHAT[raw[4]] ?? 'message'}${x?.name ? `: ${M.mixName.get(x.name)}` : x?.stored ? ` as ${two(x.stored)}` : x?.data ? `, channel ${x.part + 1}` : ''}`; },
    libraryItems: (msgs) => {
      const list = [...msgs], items = M.mixesIn(list).map((x) => ({ label: x.stored ? `Mix ${two(x.stored)}` : 'Mix', name: M.mixName.get(x.data), object: 'mix', data: x.data, msgs: x.msgs }));
      const settings = list.filter(isSettings), g = M.globalOf(settings);
      if (g) items.push({ label: 'Settings', name: M.setName.get(g), object: 'global', data: g, msgs: settings });
      for (const m of list) { const c = M.chainOf(m), s = M.sampleOf(m); if (c) items.push({ label: 'Chain', name: '', object: 'chain', data: c, msgs: [m] }); if (s) items.push({ label: `Sample ${M.sampleNumber(s) + 2}`, name: M.sampleName.get(s), object: 'sample', data: s, msgs: [m] }); }
      return items.map((x, i) => ({ key: String(i), ...x }));
    },
    // (the unit's own answer with all channels, sent back as it is, would put the first one on all of them; safeWrite: see the ADS)
    rewriteOnSend: (raw) => { const all = M.mixPart(raw)?.all; return all ? [...upTo(M.CHANNELS).map((c) => M.writeMsg(c + 1, 0, all.subarray(M.CHANNEL * c, M.CHANNEL * (c + 1)))), M.applyMsg()] : M.safeWrite && M.safeWrite(raw) !== raw ? [M.safeWrite(raw)] : null; },
    skipOnSend: (raw) => (M.isOwn(raw) && !goes(raw) && !M.mixPart(raw)?.all ? 'a request, or a message that erases, loads or saves' : null),
    sendQuestion: (msgs) => {
      const n = [...new Set(msgs.map((m) => M.mixPart(m)?.stored).filter(Boolean))].sort((a, b) => a - b), s = msgs.filter((m) => M.sampleOf(m)).length;
      const what = [n.length ? `${n.length > 1 ? `${n.length} mixes` : 'mix'} (${n.slice(0, 8).map(two).join(', ')}${n.length > 8 ? ' ...' : ''}) and their ${thing}s` : '', msgs.some((m) => M.mixPart(m)) ? 'the mix being played' : '', msgs.some(isSettings) ? 'the settings' : '', msgs.some(M.chainOf) ? 'the chain' : '', s ? `the settings of ${s} sample${s > 1 ? 's' : ''}` : ''].filter(Boolean);
      return what.length ? `This replaces ${what.join(', ')} of the ${NAME}. Go on?` : null;
    },
    fullDump, afterFullDump,
    objects: [mix, global, chain, sample],
    midiNotes: o.midiNotes,
    _test: { ways, readMix, withMixes, M, freeWords },
  };
}
