// Yamaha's MU80, MU90, MU100R and MU128 as editors: live over MIDI: system and settings, effects with the insertion effects and the EQ, the
// parts with their MIDI channels page and mixer, the A/D parts, the four drum setups, in the sound module modes XG, TG300 and C/M; the
// performances of the mode PFM with their 128 internal memories. docs/devices/yamaha-mu80.md.

import { muTables } from './yamaha-xg-mu.js';
import { muPerformance } from './yamaha-xg-mu-perf.js';
import { muTranslator } from './yamaha-xg-mu-translate.js';
import { muPresets } from './yamaha-mu-presets.js';
import { muSimulator } from './yamaha-xg-mu-sim.js';
import { xgEditor } from './yamaha-xg-editor.js';

const pause = (ms) => new Promise((r) => { setTimeout(r, ms); });
const eq = (a, b) => a.every((x, i) => x === b[i]);

/**
 * unit: muTables' fields and { family, relatives, fxRelatives, identity (its reply from the model bytes on, null: none),
 *   keysAfterDump: how long the unit takes no panel key after a bulk dump, in ms (0 where left out),
 *   waitsInterval: true where the unit takes nothing after an answer until its DumpIntrval is over,
 *   drumTime: how long the drum setups take to read (left out: from their number of blocks), drumsOnOpen: false where that is too long to start with the page, unitSetup: more settings to make on the unit }
 */
export function muEditor(unit) {
  const N = unit.name;
  const X = muTables(unit);
  const P = muPerformance({ X, data: unit.data });
  const TR = muTranslator({ X, P, family: unit.family, name: N, relatives: unit.relatives, fxRelatives: unit.fxRelatives });
  const { MODE } = X;
  // A pause after each answer. 5 ms are enough for the MU80 and MU100R; the MU90 takes nothing before its DumpIntrval is over (at
  // 50 ms, 60 were too short and 100 enough).
  const REST = 40;
  const interval = (data) => [50, 100, 150, 200, 300][data?.system?.[X.SETTINGS_AT + 5]] ?? 150;
  const restOf = (g) => (unit.waitsInterval ? interval(g?.objectData) + 100 : REST);
  const DUMP_REST = unit.waitsInterval ? 250 : REST;
  const LABELS = { system: 'System', effects: 'Effects', parts: 'Parts', drums: 'Drum setups 1-4' };
  const PERF_LABEL = 'Internal performances';
  const SECONDS = unit.waitsInterval ? 0.45 : unit.partEq ? 0.08 : 0.21; // the units with small blocks (partEq): 60 ms each on their OS, and the host's own time
  const { readObject, follow, apart, KIT, files, libraryItems: xgItems, fullDump: xgDump, request } = xgEditor({
    X, name: N, labels: LABELS, rest: unit.waitsInterval ? restOf : REST, step: { gap: DUMP_REST, seconds: SECONDS }, kitOf: X.kitOf,
    kitTexts: { playTitle: `Play an instrument on the ${N} when its name is clicked.` },
  });

  // ------------------------------------------------------------------ reading
  const answerTo = (addr) => (raw) => { const m = X.parseXg(raw); return !!m?.bulk && eq(m.addr, addr); };
  const ownAnswer = (addr, bulk, model = X.OWN) => (raw) => { const m = raw[3] === model ? X.parseOwn(raw) : null; return !!m && m.bulk === bulk && eq(m.addr, addr); };
  const bytes = (raw) => Array.from(raw);
  const rest = (api) => (api.g.demo ? null : pause(restOf(api.g)));
  const { modeName } = X;
  const WORK = X.MODES.filter(([m]) => m !== MODE.PERFORM).map(([, l]) => l).join(', ').replace(/, ([^,]*)$/, ' and $1');

  /** The sound module mode, from the parts' answers (three parts are enough: the first two and the drum part). */
  async function readModule(api, last) {
    const d = X.partsInit();
    const ask = async (p, timeout) => {
      const r = await api.g.client.request(Uint8Array.from(X.xgRequest(api.ctx, [8, p, 0])), { match: (_m, raw) => answerTo([8, p, 0])(raw), timeout });
      d.set(X.parseXg(r.raw ?? r).data, p * X.PART_SIZE);
      await rest(api);
    };
    try { await ask(0, 800); } catch { return MODE.PERFORM; } // in PFM the parts do not answer
    for (const p of [1, 9]) await ask(p, 1500);
    return X.moduleOfParts(d, last, [0, 1, 9]);
  }
  // the system's requests after the settings block, which every mode answers: key (of a parameter in it), request, what answers it
  const MORE = [
    ...X.MORE_ADDR.map((a, i) => ({ key: `set${unit.settingsMore[i][0]}`, ask: (ctx) => X.ownAsk(ctx, [0, 0, a]), answer: ownAnswer([0, 0, a], false) })),
    ...(X.adStereo ? [{ key: 'adStereo', ask: (ctx) => X.ownAsk(ctx, [0x11, 0, 0], X.XG), answer: (raw) => { const m = X.parseXg(raw); return !!m && !m.bulk && eq(m.addr, [0x11, 0, 0]); } }] : []),
  ];
  const XG_BLOCK = { key: 'volume', ask: (ctx) => X.xgRequest(ctx, [0, 0, 0]), answer: answerTo([0, 0, 0]) };
  /** The mode first: in PFM only what the unit answers there is asked for. What is left out keeps its value from before (Map: for the
   *  voice names) or a start value; the page does not show it. */
  async function readSystem(api, last = api.g.objectData.system?.[7]) {
    const msgs = [await api.request(X.ownRequest(api.ctx, [0, 0, 0]), ownAnswer([0, 0, 0], true), bytes)];
    await rest(api);
    const mode = await readModule(api, last);
    for (const m of [XG_BLOCK, ...MORE]) {
      if (mode === MODE.PERFORM && X.PFM_SILENT.has(m.key)) continue;
      msgs.push(await api.request(m.ask(api.ctx), m.answer, bytes));
      await rest(api);
    }
    const before = mode === MODE.PERFORM ? api.g.objectData.system : null;
    const { data } = X.applySystem(msgs, before ? Uint8Array.from(before) : X.systemInit());
    data[7] = mode;
    return data;
  }
  /** What reading a preset needs of the system: performance channel, dump interval, mode. */
  async function readSettings(api) {
    const msg = await api.request(X.ownRequest(api.ctx, [0, 0, 0]), ownAnswer([0, 0, 0], true), bytes);
    await rest(api);
    const { data } = X.applySystem([msg], Uint8Array.from(api.g.objectData.system ?? X.systemInit()));
    data[7] = await readModule(api, api.g.objectData.system?.[7]);
    return data;
  }
  /** In PFM some units do not tell their Map: what the names on the Performance page go by. */
  const mapNote = (ctx) => {
    const p = X.PFM_SILENT.has('set12') && X.PARAMS.system.find((x) => x.key === 'set12');
    return p ? ` The voice names of bank 000 are those of the Map ${p.options.find(([v]) => v === (ctx.data?.system?.[p.offset] ?? 1))?.[1]}: the ${N} does not send its Map in PFM.` : '';
  };
  /** The settings the page leaves out in PFM, in words. */
  const SILENT = X.PARAMS.system.filter((p) => X.PFM_SILENT.has(p.key)).map((p) => p.label).join(', ').replace(/, ([^,]*)$/, ' and $1');
  /** Parts, effects, drum setups: not there in the mode PFM. */
  async function readXg(api, key) {
    let data;
    try { data = await readObject(api, key); } catch (err) {
      const mode = await readModule(api).catch(() => null);
      if (mode === MODE.PERFORM) { await setMode(api, mode); throw new Error(`The ${N} is in the sound module mode PFM: use the Performance page, or change the mode on the System page.`); }
      throw err;
    }
    if (key === 'parts') await setMode(api, X.moduleOfParts(data, api.g.objectData.system?.[7]));
    return data;
  }
  async function setMode(api, mode) {
    const { g } = api, s = g.objectData.system;
    if (!s || s[7] === mode) return;
    // out of PFM: the settings that were silent there are read now
    const d = s[7] === MODE.PERFORM && X.PFM_SILENT.size ? await readSystem(api, mode) : Uint8Array.from(s);
    d[7] = mode;
    g.objectData.system = d;
    g.emit('object', 'system');
  }

  /** The edit buffer of the mode PFM: one request an address (MU80: about 50 s). */
  async function readPerformance(api) {
    const d = P.perfInit();
    let i = 0;
    for (const [addr, at, n] of P.EDIT_ORDER) {
      api.g.setBusy?.(1, `Reading the performance (${++i}/${P.EDIT_ORDER.length})`);
      let m;
      try { m = X.parseOwn(await api.request(X.ownAsk(api.ctx, addr, P.MODEL), ownAnswer(addr, false, P.MODEL), bytes)); } catch (err) {
        if (i === 1) throw new Error(`The ${N} does not answer for the performance: it does so only in the sound module mode PFM (System page).`);
        throw err;
      }
      d.set(m.data.slice(0, n), at);
      await rest(api);
    }
    return d;
  }
  async function readStored(api, slot, blocks = P.STORED_BLOCKS) {
    const msgs = [];
    for (const [h, l] of blocks) {
      const ask = () => api.request(X.ownRequest(api.ctx, [h, slot, l], P.MODEL), ownAnswer([h, slot, l], true, P.MODEL), bytes);
      msgs.push(await ask().catch(ask)); // now and then a block comes with a byte too many (seen in the MU90's OS): once more
      await rest(api);
    }
    return P.applyStored(msgs, P.perfInit()).data;
  }

  // ------------------------------------------------------------------ the sound module
  async function changeModule(api) {
    const { g } = api;
    const now = api.data[7];
    if (!X.takesModes(api.data)) { api.toast(`The ${N} takes no change of its sound module while ${X.RCV_ON} is off: switch it on first (on this page).`, 'warn', 8000); return; }
    const r = await api.form('Sound module', [{ key: 'mode', label: 'Mode', type: 'select', value: String(now), options: X.MODES.map(([v, l]) => ({ value: String(v), label: l })) }], 'Change',
      `The ${N} sets its effects, parts and drum setups back to the start values of the mode: save what you want to keep first.`);
    if (!r) return;
    const mode = Number(r.mode);
    if (unit.keysAfterDump && mode > MODE.TG300 && !g.demo) await pause(unit.keysAfterDump);
    for (const m of X.moduleMessages(mode, api.ctx)) await g.client.send(Uint8Array.from(m));
    await (g.demo ? null : pause(500));
    for (const k of ['effects', 'parts', 'drums', 'performance']) { g.loadedKeys?.delete(k); delete g.objectData[k]; }
    const d = await readSystem(api, mode); // the change itself sets some of it back
    api.setData(d);
    for (const k of ['effects', 'parts', 'drums', 'performance']) g.emit('object', k);
    if ((d[7] === MODE.PERFORM) !== (mode === MODE.PERFORM)) api.toast(`The ${N} did not change to ${modeName(mode)}.`, 'warn', 6000);
  }

  // ------------------------------------------------------------------ libraries and the complete dump
  const n3 = (i) => String(i + 1).padStart(3, '0');
  const isMemory = (raw) => { const o = raw[3] === P.MODEL ? X.parseOwn(raw) : null; return !!o?.bulk && P.isMemory(o.addr); };
  function libraryItems(msgs) {
    const items = [], slots = new Map(), others = [];
    const system = { key: 'system', label: LABELS.system, name: '', object: 'system', msgs: [] };
    for (const m of msgs) {
      const o = X.parseOwn(m);
      if (isMemory(m)) { if (!slots.has(o.addr[1])) slots.set(o.addr[1], []); slots.get(o.addr[1]).push(m); } else if ((o && !o.addr[0]) || X.placeOf(X.parseXg(m)?.addr ?? [])?.key === 'system') system.msgs.push(m); else others.push(m);
    }
    if (system.msgs.length) items.push(system);
    items.push(...xgItems(others));
    for (const [slot, list] of [...slots].sort((a, b) => a[0] - b[0])) items.push({ key: `perf-${slot}`, label: `Int ${n3(slot)}`, name: P.perfName(P.applyStored(list, P.perfInit()).data), object: 'performance', bank: 'int', slot, msgs: list });
    return items;
  }
  const dumpStep = (group, label, req, accept) => ({ label, group, entry: group, seconds: SECONDS, expect: 1, retry: 1, timeout: 1500, gap: DUMP_REST, bytes: req, accept });
  const fullDump = [
    ...xgDump.slice(0, 1),
    dumpStep(LABELS.system, `${N} settings`, (ctx) => X.ownRequest(ctx, [0, 0, 0]), ownAnswer([0, 0, 0], true)),
    ...MORE.map((m) => dumpStep(LABELS.system, `${N} settings`, m.ask, m.answer)),
    ...xgDump.slice(1).map((s) => ({ ...s, silentOk: true })), // no answer in the mode PFM
    ...Array.from({ length: P.memories }, (_, slot) => P.STORED_BLOCKS.map(([h, l], i) => dumpStep(PERF_LABEL, `Performance ${n3(slot)}, block ${i + 1}`, (ctx) => X.ownRequest(ctx, [h, slot, l], P.MODEL), ownAnswer([h, slot, l], true, P.MODEL)))).flat(),
  ];

  const isAllReset = (raw) => X.isXg(raw) && (raw[2] & 0xf0) === 0x10 && !raw[4] && !raw[5] && raw[6] === 0x7f;
  /** Messages the editor never sends to the unit: a text why, or null. */
  const neverSend = (raw) => {
    if (isAllReset(raw)) return `the message All Parameter Reset, which also clears the ${N}'s internal performances and settings`;
    return X.isTestStart(raw) ? `the message that starts the ${N}'s test program` : null;
  };

  // ------------------------------------------------------------------ pages
  const LIVE = 'Live over MIDI.';
  const xgNote = (text, part = '') => (ctx) => {
    const mode = X.modeOf(ctx);
    if (mode === MODE.PERFORM) return `Not in use: the ${N} is in the sound module mode PFM. Change it on the System page.`;
    const lock = X.locks(ctx?.data?.system), names = [part === 'ad' && lock.ad && 'AD PartLock', part === 'eq' && lock.eq && (unit.eqLock ?? 'EQ Lock')].filter(Boolean);
    return `${LIVE} ${text}${names.map((n) => ` ${n} is on (System page): the ${N} takes no change of the ${part === 'eq' ? 'EQ' : 'A/D parts'}.`).join('')}`;
  };
  const live = (p, v, d, ctx) => apart(X.sendParam(p, v, d, ctx), ctx);
  const perfChannel = (ctx) => { const c = ctx.data?.system?.[X.SETTINGS_AT + 6] ?? 0; return c > 15 ? 0 : c; };
  const recall = (bank, slot, ctx) => { const c = perfChannel(ctx); return [[0xb0 | c, 0, bank === 'pre' ? 1 : 2], [0xb0 | c, 32, 0], [0xc0 | c, slot]]; };
  const PRE = muPresets({
    id: unit.family, unit: N, names: unit.data.PRESETS, P, perform: MODE.PERFORM, pfm: 'PFM', seconds: Math.round(P.EDIT_ORDER.length * SECONDS / 10) * 10, readSystem: readSettings, recall: (n, ctx) => recall('pre', n, ctx),
    ask: (ctx, addr) => X.ownAsk(ctx, addr, P.MODEL), answer: (addr) => ownAnswer(addr, false, P.MODEL), values: (raw) => X.parseOwn(raw).data, restOf,
    rom: unit.romFile ? { record: unit.data.PRESET_SIZE, file: unit.romFile } : null,
  });
  const NAME = {
    length: 12,
    help: '12 characters: letters, digits, signs and spaces.',
    get: P.perfName, set: (d, name) => TR.setPerfName(d, name),
    send: (d, ctx) => P.nameMessages(d, ctx),
  };

  const INSERTS = Array.from({ length: X.INSERTIONS }, (_, i) => ({ key: `insert${i + 1}`, label: X.INSERTIONS > 1 ? `${unit.insertName} ${i + 1}` : unit.insertName }));
  const sectionOf = (p) => (p < X.PARTS ? `p${p}` : `ad${p - X.PARTS + 1}`);
  const def = {
    coverage: `Edits the ${N} live: system and its own settings, the effects with every type's parameters (reverb, chorus, variation, ${unit.insertName.toLowerCase()}, EQ), the ${X.PARTS} parts (MIDI channels page and mixer), the two A/D parts and the four drum setups, with every voice and kit by name in the sound module modes ${WORK}; the performances of the mode PFM with their ${P.memories} internal memories.`,
    sysex: { manufacturer: [X.YAMAHA], deviceIdDefault: 0 },
    minGap: REST,
    // besides minGap: after a bulk dump; after a change of the sound module, until it plays again; after a panel key;
    // after a new DumpIntrval: a shorter one makes the OS's running counter miss its end and go round once, 3.7 s without an answer
    gapAfter: (b, ctx) => {
      if (X.isModuleChange(b)) return 500;
      if (b[0] !== 0xf0 || b[1] !== X.YAMAHA) return 0;
      const kind = b[2] & 0xf0;
      // the client waits for the answer; counted from the request: the answer comes after DumpIntrval, and then the pause as long
      if (kind === 0x20 || kind === 0x30) return unit.waitsInterval ? 2 * interval(ctx?.data) + 150 : 0;
      if (b[3] === X.OWN && !b[kind ? 4 : 6] && !b[kind ? 5 : 7] && (kind ? b[6] === 5 : kind === 0)) return 3800;
      if (kind === 0x00) return 100;
      return b[3] === X.OWN && b[4] === 0x0a ? 100 : 0;
    },
    unitSetup: [
      { name: 'RcvSysExcl', value: 'on', where: 'UTIL, SYSTEM, ENTER, then SELECT + to RcvSysExcl', need: 'everything this editor does.', required: true, more: `On as delivered. Off: the ${N} neither answers nor takes a change.` },
      { name: `AD PartLock and ${unit.eqLock ?? 'EQ Lock'}`, value: 'off', where: 'UTIL, SYSTEM, ENTER, then SELECT +; or the System page here', need: 'the A/D parts and the EQ on the Effects page.', more: `Off as delivered. On: the ${N} takes no change of them over MIDI.` },
      { name: X.RCV_ON, value: 'on', where: 'UTIL, SYSTEM, ENTER, then SELECT +; or the System page here', need: 'the button Sound module on the System page.', more: `On as delivered. Off: the ${N} ignores XG System On and GM System On.` },
      ...(unit.unitSetup ?? []),
      { name: 'Host select switch', value: 'MIDI', when: 'on the MIDI sockets', need: 'everything this editor does.', required: true, more: 'Its other positions are for the computer connection (TO HOST).' },
    ],
    recognise: (raw) => { const x = X.parseXg(raw), o = X.parseOwn(raw); return x ? !!X.placeOf(x.addr) : !!o && ((raw[3] === X.OWN && !o.addr[0]) || (raw[3] === P.MODEL && (P.isMemory(o.addr) || P.BLOCKS.some((b) => b.edit?.[0] === o.addr[0])))); },
    isOwn: (raw) => X.isXg(raw) || X.isOwn(raw),
    isRequest: (raw) => raw?.length === 8 && raw[0] === 0xf0 && raw[1] === X.YAMAHA && [0x20, 0x30].includes(raw[2] & 0xf0) && (raw[3] === X.XG || raw[3] === X.OWN || raw[3] === P.MODEL),
    simulate: () => muSimulator({ X, P, identity: unit.identity }),
    neverSend,
    skipOnSend: (raw) => neverSend(raw) ?? (X.isXg(raw) && X.parseXg(raw)?.addr[0] === 1 ? 'the unit\'s XG name (read only)' : null),
    requests: [
      request('System', [0, 0, 0]), { label: `${N} settings`, bytes: (ctx) => X.ownRequest(ctx, [0, 0, 0]) }, request('XG name', [1, 0, 0]), request('Reverb', [2, 1, 0]), request('Chorus', [2, 1, 0x20]),
      request('Variation', [2, 1, 0x40]), request('Part 1', [8, 0, 0]), { label: 'Performance 001, name', bytes: (ctx) => X.ownRequest(ctx, [...P.STORED_BLOCKS[0].slice(0, 1), 0, 0], P.MODEL) },
    ],
    fullDump,
    libraryItems,
    connectTasks: [{ label: `Following the ${N}`, run: follow }],
    groove: { pages: ['mixer'], mixer: { object: 'parts', label: (i) => X.partLabel(i) } },
    objects: [
      {
        key: 'system', page: 'System', icon: '⚙', label: 'System', size: X.SYSTEM_SIZE, autoLoad: true,
        init: X.systemInit, fetch: readSystem, params: X.PARAMS.system, sendParam: X.sendParam,
        note: (ctx) => `${X.modeOf(ctx) === MODE.PERFORM && SILENT ? `In PFM the ${N} does not send ${SILENT}: change the sound module to read ${X.PFM_SILENT.size > 1 ? 'and set them' : 'it'}. ` : ''}${LIVE} The sound module mode decides which pages work: Effects, Parts and Drum setup in ${WORK}, Performance in PFM.`,
        sendAll: { label: `Send to ${N}`, build: X.systemMessages },
        toSyx: (d, ctx) => X.systemMessages(d, ctx).flat(),
        fromSyx: (msgs) => { const r = X.applySystem(msgs, X.systemInit()); return r.count ? r.data : null; },
        actions: [{ label: 'Sound module…', title: `Change the sound module mode: ${WORK.replace(' and ', ', ')} or PFM`, run: changeModule }],
      },
      {
        key: 'effects', page: 'Effects', icon: '≋', label: 'Effects', size: X.EFFECTS_ALL, autoLoad: true,
        init: X.effectsInit, fetch: (api) => readXg(api, 'effects'), params: X.PARAMS.effects, sendParam: live, cols: 3,
        sections: [{ key: 'reverb', label: 'Reverb' }, { key: 'chorus', label: 'Chorus' }, { key: 'variation', label: 'Variation' }, ...INSERTS, { key: 'eq', label: 'EQ' }], sectionLabel: 'Effect',
        toCommon: TR.effectsToCommon, fromCommon: TR.effectsFromCommon,
        note: xgNote('Not kept at power off.', 'eq'),
        groupInfo: { 'Not on the unit\'s screens': { note: `Kept and used by the ${N}, without a screen.` } },
        ...files('effects'),
      },
      {
        key: 'parts', page: 'Parts', icon: '▦', label: 'Parts', size: X.ALL_PARTS * X.PART_SIZE, autoLoad: true,
        init: X.partsInit, fetch: (api) => readXg(api, 'parts'), params: X.PARAMS.parts, sendParam: live, cols: 3,
        sections: Array.from({ length: X.ALL_PARTS }, (_, p) => ({ key: sectionOf(p), label: X.partLabel(p) })), sectionLabel: 'Part',
        groupInfo: { 'Not on the unit\'s screens': { note: `Kept and sent by the ${N}, without a screen.` } },
        toCommon: TR.partsToCommon, fromCommon: TR.partsFromCommon,
        multi: {
          page: 'MIDI channels', label: 'Parts', count: X.ALL_PARTS, section: sectionOf, partLabel: X.partLabel,
          columns: [
            { label: 'Channel', params: ['Channel'], role: 'channel' },
            { label: 'Bank', params: ['Bank'] },
            { label: 'Voice', params: ['Voice', 'Program'], role: 'patch' },
            { label: 'Volume', params: ['Volume'], role: 'level' },
            { label: 'Pan', params: ['Pan'], role: 'pan' },
            { label: 'Reverb', params: ['Reverb Send'], role: 'send' },
            { label: 'Chorus', params: ['Chorus Send'], role: 'send' },
            { label: 'Variation', params: ['Variation Send'], role: 'send' },
            { label: 'Note shift', params: ['Note Shift'], role: 'keyShift' },
          ],
          on: (i, d) => d[i * X.PART_SIZE + 4] < X.CHANNEL_COUNT,
          note: 'Not in use in the sound module mode PFM: its channel is on the System page.',
        },
        note: xgNote('Not kept at power off.', 'ad'),
        ...files('parts'),
        // the parts make the unit load the kits' own settings into the drum setups: that page reads them again
        sendAll: { label: `Send to ${N}`, build: (d, ctx) => { ctx.loaded?.delete('drums'); return X.objectMessages('parts', d, ctx); } },
      },
      {
        key: 'drums', page: 'Drum setup', icon: '▤', label: 'Drum setups', size: X.SETUPS * X.DRUM_SIZE, ...(unit.drumsOnOpen === false ? { fetchOnOpen: false } : {}),
        init: X.drumsInit, fetch: (api) => readXg(api, 'drums'), params: X.PARAMS.drums, sendParam: live, cols: 4,
        kit: KIT,
        toCommon: (d) => TR.drumsToCommon(d), fromCommon: (c, base) => TR.drumsFromCommon(c, base),
        note: xgNote(`The kits of the parts set to drumS1 to drumS4, one row per instrument. Reading them takes about ${unit.drumTime ?? `${Math.round(X.BLOCKS.drums.length * SECONDS / 60)} minutes`}.`),
        ...files('drums'),
      },
      {
        key: 'performance', fetchOnOpen: false, /* only answered in the mode PFM */ page: 'Performance', icon: '◆', label: 'Performance', size: P.PERF_SIZE, init: P.perfInit, params: P.PERF, cols: 3,
        sections: [{ key: 'common', label: 'Common' }, ...Array.from({ length: P.PERF_PARTS }, (_, p) => ({ key: `p${p}`, label: X.partLabel(p) })), { key: 'effects', label: 'Effects' }], sectionLabel: 'Section',
        name: P.perfName, nameField: NAME, setName: (d, name) => NAME.set(d, name),
        fetch: readPerformance, sendParam: P.sendPerf,
        note: (ctx) => (X.modeOf(ctx) === MODE.PERFORM
          ? `${LIVE} Changes are lost when another performance is chosen: Store keeps them. Reading what is played now takes about ${Math.round(P.EDIT_ORDER.length * SECONDS / 10) * 10} s; a memory is read in ${Math.ceil(P.BLOCKS.length * SECONDS)} s.${P.plugins ? ' A memory\'s settings for plug-in boards come only with the memory: read it, not what is played, to keep them.' : ''}${mapNote(ctx)}`
          : 'Live edits and Play need the sound module mode PFM (System page). The memories can be read and stored in every mode.'),
        sendAll: { label: `Send to ${N}`, title: `Send the whole performance to what plays now (about ${Math.ceil(P.EDIT_ORDER.length * 0.04)} s); no memory is changed`, build: P.editMessages },
        toSyx: (d, ctx) => P.storedMessages(d, 0, ctx).flat(),
        fromSyx: (msgs) => { const r = P.applyStored(msgs, P.perfInit()); return r.count ? r.data : null; },
        slots: {
          label: 'Memory', banks: [['int', 'Internal'], ['pre', 'Preset']], count: P.memories, slotLabel: (_b, i) => n3(i), name: P.perfName,
          note: (bank) => (bank === 'pre' ? PRE.note : ''),
          names: (bank) => (bank === 'pre' ? Array.from({ length: P.memories }, (_, i) => P.PRESET_NAMES[i % P.PRESET_NAMES.length]) : null),
          writable: (bank) => bank === 'int',
          fetch: (api, bank, slot) => (bank === 'pre' ? PRE.fetch(api, slot) : readStored(api, slot)),
          fetchName: async (api, _bank, slot) => P.perfName(await readStored(api, slot, [P.STORED_BLOCKS[0]])),
          recall,
          store: (_bank, slot, ctx, data) => P.storedMessages(data, slot, ctx),
        },
        toCommon: TR.perfToCommon, fromCommon: TR.perfFromCommon,
      },
    ],
  };

  PRE.onto(def);
  return { def, _test: { X, P, PRE, TR, readSystem, readXg, readPerformance, readStored, readModule, changeModule, libraryItems, neverSend, live } };
}
