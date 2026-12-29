// The editor of the PPG Wave 2.2, Wave 2.3 and EVU (ppg-wave22.js, ppg-wave23.js, ppg-evu.js). What it can do depends on the software in the unit:
//   V8 (a kit)          sends and takes all programs in one dump, and restarts after it. So everything is stored one way: read the memory, put the
//                       change in, send it back, read it again and compare. Nothing smaller goes over MIDI; other SysEx restarts the unit.
//   V6, EVU V3 (PPG)    takes single knobs of the sound that plays, and sends nothing.
//   older               takes controllers and program changes only.
// The unit does not name itself: the software is found by a dump that arrives, or selected on the Unit page. docs/devices/ppg-wave.md.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { hashBytes } from './translate-helpers.js';
import * as P from './ppg-wave-data.js';
import { ppgSim } from './ppg-wave-sim.js';
import { FAMILY, programFromCommon, programToCommon } from './ppg-wave-translate.js';

const { G, CG, two, upTo } = P, OS = { none: 0, v8: 1, ppg: 2, old: 3 }, DUMP_TIME = 9500;
const CC = { wheel: 1, wavesOsc: 2, cutoff: 4, release2: 8 }; // the knobs that also have a controller, in every software with MIDI
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const states = new WeakMap();
/** What is kept of a unit: the memory as read, the one before the last send (before), whether that send is unproven (broken). */
export function stateOf(x) {
  const key = x?.loadedKeys ?? x?.loaded ?? x;
  if (!states.has(key)) states.set(key, { copy: null, before: null, broken: false, slot: { program: 0, combi: 0 }, chain: Promise.resolve(), stores: new Map(), g: null });
  return states.get(key);
}

export function ppgDef(L) {
  const NAME = L.name, evu = L.key === 'evu', KEPT = `midimaster:${L.id}:unit`, chOf = (ctx) => (ctx?.channel ?? 0) & 15;
  // ------------------------------------------------------------------ the unit page: kept in this browser (volume is not)
  // 0 the software, 1 volume, 2 the bank whose sound the knobs change, 3 MIDI mode
  const unitInit = () => Uint8Array.from([OS.none, 127, 0, 0]);
  const kept = () => { try { const v = Number(globalThis.localStorage?.getItem(KEPT)); return v >= 0 && v <= 3 ? v : 0; } catch { return 0; } };
  const keep = (v) => { try { globalThis.localStorage?.setItem(KEPT, String(v)); } catch { /* not kept */ } };
  let os = kept(), shownG = null;
  const setOs = (v, g = shownG) => { os = v; keep(v); const d = g?.objectData?.unit; if (d && d[0] !== v) { const o = Uint8Array.from(d); o[0] = v; g.setObjectData?.('unit', o); } };
  /** The Unit page of the device that is open says which software it has. */
  const sync = (data) => { const v = data?.unit?.[0]; if (v !== undefined && v !== os && v <= 3) { os = v; keep(v); } };
  const bankOf = (ctx, side) => (side === 'b' ? 1 : L.combis ? (ctx?.data?.unit?.[2] ?? 0) & 7 : 0);
  /** One knob, as the software in the unit takes it. */
  function knobMsgs(p, v, ctx) {
    sync(ctx?.data);
    if (p.knob === undefined) return [];
    if (os === OS.ppg) return [P.knobMsg(chOf(ctx), P.BANK_KNOB, bankOf(ctx, p.side) << 4), P.knobMsg(chOf(ctx), p.knob, v * p.factor)];
    if (os === OS.old && CC[p.name] && p.side === 'a') return [[0xb0 | chOf(ctx), CC[p.name], v * p.factor]];
    return [];
  }
  const live = () => os === OS.ppg || os === OS.old;

  // ------------------------------------------------------------------ read, change, send, compare
  const noDumps = `Only software V8 sends programs. With another one, select it on the Unit page: its knobs can then be set from here.`;
  async function request(api) {
    sync(api.g.objectData);
    if (live()) throw new Error(`This software of the ${NAME} sends no programs. ${noDumps}`);
    for (let k = 0; ; k++) {
      try {
        const r = await api.g.client.request(P.REQUEST, { collect: (_m, raw) => ['dump', 'part'].includes(P.kindOf(raw)), complete: (list) => list.length > 0, timeout: 16000, quiet: 6000, resolveOnQuiet: true });
        const last = (r.messages || []).at(-1), m = P.memoryOf(Uint8Array.from(last?.raw ?? last ?? []));
        if (m) { setOs(OS.v8, api.g); return m; }
        if (k > 1) throw new Error(`The programs of the ${NAME} did not arrive whole. Read them again.`);
      } catch (err) {
        if (!/No reply/.test(err?.message ?? '')) throw err;
        if (k > 0 || os !== OS.v8) throw new Error(`The ${NAME} did not answer. ${noDumps} With V8, check both MIDI cables.`);
      }
    }
  }
  function take(g, m) { const st = stateOf(g); st.g = g; st.copy = m; g.setObjectData?.('memory', Uint8Array.from(m)); g.emit?.('names', 'program'); g.emit?.('names', 'combi'); return m; }
  /** One job at a time. */
  const inTurn = (g, job) => { const st = stateOf(g), run = st.chain.then(job); st.chain = run.catch(() => {}); return run; };
  const readMemory = (api) => inTurn(api.g, async () => {
    try { api.g.setBusy?.(1, `Reading the ${NAME}: about 10 seconds`); return take(api.g, await request(api)); } finally { api.g.setBusy?.(0); }
  });
  /** The one way anything is stored. whole: this replaces everything; any other change builds on what the unit holds. */
  const rewrite = (api, { change, after = [], whole = false }) => inTurn(api.g, async () => {
    const g = api.g, st = stateOf(g);
    if (st.broken && !whole) throw new Error(`The last send to the ${NAME} did not read back as sent. First select Put back on the Memory page.`);
    try {
      g.setBusy?.(1, `Reading the ${NAME}: about 10 seconds`);
      const now = await request(api), next = change(now);
      if (!st.broken) st.before = now;
      st.broken = true;
      let back = null;
      for (let k = 0; k < 2 && !(back && same(back, next)); k++) { // once more when it is not there as sent
        g.setBusy?.(1, `Sending to the ${NAME}: do not touch it. It restarts`);
        await g.client.send(P.dump(next));
        g.setBusy?.(1, `Reading the ${NAME} again`);
        back = await request(api);
      }
      take(g, back);
      if (!same(back, next)) return false;
      st.broken = false;
      for (const b of after) await g.client.send(Uint8Array.from(b));
      return true;
    } finally { g.setBusy?.(0); }
  });
  const different = `The ${NAME} read back different from what was sent. Select Put back on the Memory page.`;
  const say = (api, ok, text) => api.toast(ok ? text : different, ok ? 'good' : 'warn', ok ? 3000 : 9000);
  /** What waits to be stored goes together: one read, one send. */
  function storeWaiting(g) {
    const st = stateOf(g);
    return (st.job ??= inTurn(g, () => {}).then(() => {
      const list = [...st.stores.values()]; st.stores.clear(); st.job = null;
      const last = list.filter((x) => x.key === 'program').at(-1);
      return rewrite({ g }, { change: (m) => list.reduce((o, x) => (x.key === 'combi' ? P.withCombi : P.withProgram)(o, x.i, x.d), m), after: last ? P.select(chOf(g.ctx), last.i) : [] });
    }));
  }
  const storing = (key, at, label) => ({
    storeNeeds: ['sysex', 'reply'], needs: ['sysex', 'reply'],
    // (a read takes 10 seconds and stops what plays: what was read is used again; a store reads the unit itself)
    fetch: async (api, _b, i) => { const st = stateOf(api.g), m = st.copy ?? await readMemory(api); st.slot[key] = i; return at(m, i); },
    storeQuestion: (_b, i) => `Store it into ${label} ${two(i)}? The editor reads all programs of the ${NAME}, puts this one in and sends them back. The ${NAME} restarts. Do not touch it for about ${L.combis ? 40 : 30} seconds.`,
    // the messages depend on what the unit holds: the store runs by itself, and `stored` waits for it
    store(_b, i, ctx, d) {
      const st = stateOf(ctx); if (!st.g) throw new Error(`Read the ${NAME} first.`);
      st.stores.set(`${key}${i}`, { key, i, d: Uint8Array.from(d) }); st.slot[key] = i; st.failed = null;
      const g = st.g; st.last = storeWaiting(g).catch((err) => { st.failed = err; g.error?.(err, 'Store'); return false; });
      return [];
    },
    stored: async (api) => { const st = stateOf(api.g); if (await st.last) return true; if (st.failed) throw st.failed; return false; },
  });

  // ------------------------------------------------------------------ program
  const layer = [G.waves, G.filter, G.amp, G.env1, G.env2, G.env3, G.lfo, G.tuning, G.semi, G.bend, G.touch];
  const env = (n) => ({ envelope: (ps) => ({ keys: Object.fromEntries(['attack', 'decay', 'sustain', 'release'].map((k) => [k, `${ps[0]?.side ?? 'a'}_${k}${n}`])), label: `Envelope ${n}` }) });
  const program = {
    key: 'program', page: 'Program', icon: '◆', label: 'Program', size: P.ONE, init: P.initProgram, params: P.programParams, cols: 3, name: () => '',
    get notLive() { return !live(); }, autoLoad: false, fetchOnOpen: false, needs: 'sysex',
    sections: [{ key: 'a', label: 'Group A' }, { key: 'b', label: 'Group B' }],
    layout: [G.main, ...layer].map((group) => ({ group })),
    groupInfo: { [G.env1]: { ...env(1), note: 'Moves the filter and the waves.' }, [G.env2]: { ...env(2), note: 'The loudness.' }, [G.env3]: { note: 'Moves the pitch (Tuning) or the waves of the sub oscillator (SW 2).' }, [G.semi]: { note: 'Different values make chords in the keyboard modes with fewer voices.' } },
    note: (ctx, g) => {
      if (g) { stateOf(g).g = g; shownG = g; sync(g.objectData); }
      if (os === OS.ppg) return `The knobs go to the ${NAME} as you turn them${L.combis ? ': group A to the bank selected on the Unit page, group B to bank 1' : ''}. All other settings stay here: this software takes no message for them. Keep a sound with DTF 9 on the unit.`;
      if (os === OS.old) return `This software takes only Waves Osc, Cutoff, Modulation Wheel and Envelope 2 Release, for the group selected on the ${NAME}. All other settings stay here.`;
      return `Changes stay here: the ${NAME} with software V8 takes no single settings. Select Store to hear them. With another software, first select it on the Unit page.`;
    },
    sendParam: (p, v, _d, ctx) => knobMsgs(p, v, ctx),
    actions: [{ label: 'Send the knobs', title: 'Set all knobs of both groups (software V6, EVU V3)', needs: 'sysex', sends: true, run: async (api) => {
      sync(api.g.objectData);
      if (os !== OS.ppg) { api.toast('Only software V6 (EVU: V3) takes knobs. Select the software on the Unit page.', 'warn', 5000); return; }
      for (const p of P.programParams) for (const b of knobMsgs(p, p.get(api.data), api.ctx)) await api.g.client.send(Uint8Array.from(b));
      api.toast('Sent.', 'good', 2000);
    } }],
    fetch: async (api) => P.programAt(await readMemory(api), stateOf(api.g).slot.program),
    slots: {
      label: 'Programs', banks: [[0, 'Programs']], count: L.count, slotLabel: (_b, i) => two(i), names: () => Array.from({ length: L.count }, () => ''),
      note: () => 'Programs have numbers only. The first Edit reads all of them (software V8); Get from device reads them again. A program change cannot select 00.',
      recall: (_b, i, ctx) => [...(os === OS.ppg && !L.combis ? [P.knobMsg(chOf(ctx), P.BANK_KNOB, 0)] : []), ...P.select(chOf(ctx), i)], recallNeeds: 'pc',
      ...storing('program', P.programAt, 'program'),
    },
    fromSyx: (msgs) => { const m = wholeOf(msgs); return m ? P.programAt(m, 0) : null; },
    generator: { send: 'none', parts: [{ key: 'waves', label: 'Waves', groups: [G.waves, G.tuning] }, { key: 'filter', label: 'Filter', groups: [G.filter, G.env1] }, { key: 'amp', label: 'Loudness', groups: [G.amp, G.env2] }, { key: 'lfo', label: 'LFO and envelope 3', groups: [G.lfo, G.env3] }] },
    toCommon: (d) => programToCommon(L, d), fromCommon: (c, base) => programFromCommon(L, c, base ?? P.initProgram()),
  };

  // ------------------------------------------------------------------ combination
  const combi = !L.combis ? null : {
    key: 'combi', page: 'Combination', icon: '▦', label: 'Combination', size: P.COMBI, init: P.initCombi, params: P.combiParams, cols: 2, name: () => '',
    notLive: true, autoLoad: false, fetchOnOpen: false, needs: ['sysex', 'reply'],
    layout: [{ group: CG.main }, { group: CG.programs }, { group: CG.a }, { group: CG.b }],
    groupInfo: { [CG.programs]: { note: 'The 8 sounds that are loaded together.' }, [CG.a]: { note: 'The right side of a split, or all keys.' }, [CG.b]: { note: 'The left side of a split.' } },
    note: (_ctx, g) => { if (g) { stateOf(g).g = g; shownG = g; } return `Needs software V8. A combination cannot be selected over MIDI: enter it at CP on the unit. The ${NAME} starts with 00, so 00 plays after Store.`; },
    fetch: async (api) => P.combiAt(await readMemory(api), stateOf(api.g).slot.combi),
    slots: { label: 'Combinations', banks: [[0, 'Combinations']], count: P.COMBIS, slotLabel: (_b, i) => two(i), names: (g) => { const m = g && stateOf(g).copy; return upTo(P.COMBIS).map((i) => (m && !P.usedCombi(m, i) ? 'empty' : '')); }, note: () => '00 to 18: the dump of the unit cuts 19 off.', ...storing('combi', P.combiAt, 'combination') },
    fromSyx: (msgs) => { const m = wholeOf(msgs); return m ? P.combiAt(m, 0) : null; },
    toCommon: (d) => ({ model: COMMON_MODEL, kind: 'performance', name: '', extra: { family: `${FAMILY}-combi`, combi: toBase64(d), match: hashBytes(d) } }),
    fromCommon: (c, base) => { const r = emptyReport(), d = c?.extra?.family === `${FAMILY}-combi` && fromBase64(c.extra.combi); if (d?.length === P.COMBI) { r.mapped.push('all of it'); return { data: P.tidyCombi(d), report: r }; } r.dropped.push('a combination holds numbers of programs in the unit: translate its programs one by one'); return { data: Uint8Array.from(base ?? P.initCombi()), report: r }; },
  };

  // ------------------------------------------------------------------ unit
  const OSES = [[OS.none, 'Not selected'], [OS.v8, 'V8 (dump kit)'], [OS.ppg, evu ? 'V3 (PPG)' : 'V6 (PPG)'], [OS.old, evu ? 'V2.2 or older' : 'V5 or older']];
  const unit = {
    key: 'unit', page: 'Unit', icon: '⚙', label: 'Unit', size: 4, cols: 2, mainlib: false, name: () => '', init: () => { const d = unitInit(); d[0] = os; return d; }, autoLoad: false, needs: 'cc',
    params: [
      { key: 'os', group: 'Unit', label: 'Software', offset: 0, size: 1, min: 0, options: OSES, help: `${evu ? '' : 'The last number after PPG-WAVE on the PROGRAM display. '}Reading the programs finds V8 by itself.`, send: (v) => { sync({ unit: [v] }); return []; } },
      { key: 'volume', group: 'Unit', label: 'Volume', offset: 1, size: 1, min: 0, max: 127, help: 'CC 7.', send: (v, ctx) => [[0xb0 | chOf(ctx), 7, v]] },
      ...(L.combis ? [{ key: 'bank', group: 'Unit', label: 'Bank', offset: 2, size: 1, min: 0, options: opts8(), help: `BK on the unit: the sound that the knobs of Group A and program changes go to. Only software ${evu ? 'V3' : 'V6'} takes it.`, send: (v, ctx) => (os === OS.ppg ? [P.knobMsg(chOf(ctx), P.BANK_KNOB, v << 4)] : []) }] : []),
      { key: 'mode', group: 'MIDI', label: 'MIDI Mode', offset: 3, size: 1, min: 0, control: 'list', options: [[0, 'Channel 1 (after power on)'], [1, 'Omni'], ...upTo(16).map((c) => [2 + c, `Channel ${c + 1}`]), [18, 'One voice per channel, 1-8'], [19, 'One voice per channel, 9-16']],
        help: 'CC 125, 127, 126. Sent on the channel selected here; select the new one afterwards. The unit forgets it at power off and after a dump.', send: (v, ctx) => [[0xb0 | chOf(ctx), ...(v === 1 ? [125, 0] : v < 18 ? [127, Math.max(0, v - 2)] : [126, v === 18 ? 0 : 8])]] },
    ],
    note: (_ctx, g) => { if (g) { shownG = g; sync(g.objectData); } return 'The unit does not send these. The software is kept in this browser.'; },
    actions: [{ label: 'All notes off', title: 'CC 123', needs: 'cc', run: (api) => api.send([[0xb0 | chOf(api.ctx), 123, 0]]) }],
  };

  // ------------------------------------------------------------------ the whole memory
  const wholeOf = (msgs) => { for (const raw of msgs) { const m = P.memoryOf(raw); if (m) return m; } return null; };
  const fact = (key, name, of, help) => ({ key, label: name, help, group: 'Memory', readOnly: true, offset: 0, size: 1, get: () => 0, set: () => {}, options: [[0, '']], dynamic: (d) => ({ options: [[0, String(of(d))]] }) });
  const all = L.combis ? 'all programs and combinations' : 'all 100 programs';
  const replace = (back) => async (api) => {
    const m = back ? stateOf(api.g).before : Uint8Array.from(api.data);
    if (!m) { api.toast(`Nothing was sent to the ${NAME} since it was connected.`, 'info', 4000); return; }
    if (!back && !api.g.loadedKeys.has('memory')) { api.toast('First select Get from device or load a file: these are only default values.', 'warn', 5000); return; }
    const title = back ? 'Put back' : `Replace everything on the ${NAME}`;
    if (!(await api.confirm(title, `This replaces ${all} of the ${NAME}${back ? ' with what it held before the last send from here' : ''}. It restarts.`, back ? 'Put back' : 'Replace everything', true))) return;
    const ok = await rewrite(api, { whole: true, change: () => m }); say(api, ok, 'Sent and read back: the same.');
    return ok;
  };
  const memory = {
    key: 'memory', page: 'Memory', icon: '▤', label: 'Whole memory', size: P.SIZE, init: () => P.initMemory(L), cols: 2, name: () => '', notLive: true, autoLoad: false, fetchOnOpen: false, needs: ['sysex', 'reply'],
    params: [
      fact('programs', 'Programs', (m) => `${new Set(upTo(L.count).map((i) => P.programAt(m, i).join())).size} different of ${L.count}`),
      fact('tables', 'Wavetables used', (m) => new Set(upTo(L.count).map((i) => P.programAt(m, i)[0] & 31)).size),
      ...(L.combis ? [fact('combis', 'Combinations', (m) => `${upTo(P.COMBIS).filter((i) => P.usedCombi(m, i)).length} stored of ${P.COMBIS}`, '00 to 18.')] : []),
    ],
    note: `${all[0].toUpperCase()}${all.slice(1)}, as read (software V8). Sequences are not in it. Save it in the Branch Library before big changes.`,
    fetch: readMemory,
    actions: [
      { label: `Replace everything on the ${NAME}`, title: 'Send this whole memory', needs: ['sysex', 'reply'], sends: true, run: replace(false) },
      { label: 'Put back', title: `Send what the ${NAME} held before the last send from here`, needs: ['sysex', 'reply'], sends: false, run: replace(true) },
    ],
    toSyx: (d) => P.dump(d), fromSyx: wholeOf,
    // the Wave 2.3 and the EVU hold the same; the Wave 2.2 has more programs and no combinations
    toCommon: (d) => ({ model: COMMON_MODEL, kind: 'sequence', name: `${NAME} memory`, extra: { family: `${FAMILY}-memory`, model: L.key, memory: toBase64(d), match: hashBytes(d) } }),
    fromCommon: (c, base) => {
      const r = emptyReport(), from = c?.extra?.family === `${FAMILY}-memory` ? P.MODELS[c.extra.model] : null, m = from && fromBase64(c.extra.memory);
      if (m?.length !== P.SIZE) { r.dropped.push('the memory of another model (translate its programs one by one)'); return { data: Uint8Array.from(base?.length === P.SIZE ? base : P.initMemory(L)), report: r }; }
      if (from.combis === L.combis) { r.mapped.push('all of it'); return { data: m, report: r }; }
      const o = P.initMemory(L); o.set(m.subarray(0, 87 * P.ONE)); r.mapped.push('programs 00-86'); r.dropped.push(from.combis ? 'the combinations' : 'programs 87-99');
      return { data: o, report: r };
    },
  };

  // ------------------------------------------------------------------ monitor, files
  const WORD = { request: 'request for all programs', part: 'all programs, damaged', clear: 'clear the memory', ram: 'whole RAM', knob: 'knob' };
  const describe = (raw) => {
    const k = P.kindOf(raw); if (!k) return null;
    if (k === 'knob') { const n = raw[4] === 1 ? 0 : raw[4], p = P.programParams.find((x) => x.side === 'a' && x.knob === n); return raw[4] === P.BANK_KNOB ? `PPG bank ${raw[5] >> 4}` : `PPG ${p ? `${p.group} ${p.label}` : `knob ${raw[4]}`} ${raw[5] >> 1}`; }
    return `PPG ${k === 'dump' ? 'all programs' : WORD[k]}`;
  };
  const libraryItems = (msgs) => msgs.flatMap((raw, k) => {
    const kind = P.kindOf(raw); if (kind !== 'dump' && kind !== 'part') return [];
    const m = P.memoryOf(raw); if (!m) return [{ key: `x${k}`, label: 'All programs, damaged', name: '', object: null, msgs: [Uint8Array.from(raw)] }];
    return [{ key: `m${k}`, label: 'Whole memory', name: '', object: 'memory', data: m, msgs: [Uint8Array.from(raw)] }, ...upTo(L.count).map((i) => ({ key: `m${k}p${i}`, label: `Program ${two(i)}`, name: '', object: 'program', data: P.programAt(m, i), msgs: [] })),
      ...(L.combis ? upTo(P.COMBIS).filter((i) => P.usedCombi(m, i)).map((i) => ({ key: `m${k}c${i}`, label: `Combination ${two(i)}`, name: '', object: 'combi', data: P.combiAt(m, i), msgs: [] })) : [])];
  });
  const isDump = (raw) => ['dump', 'part'].includes(P.kindOf(raw));

  const def = {
    coverage: `Edits every setting of a program${L.combis ? ' and of a combination' : ''}. With software V8 it reads and stores them; with PPG's own V${evu ? 3 : 6} it sets the 22 knobs of each group of the sound that plays; older software takes four of them.${L.combis ? ' Combination 19 is not in the dump.' : ''} Sequences do not go over MIDI.`,
    credits: 'The dump of all programs is made for the software V8 by Hermann Seib. It served to check the messages. No code was copied. Thank you!',
    sysex: { manufacturer: [0x29] }, deviceId: false, identity: false, // it does not name itself, and with V8 any other SysEx restarts it
    minGap: 2,
    gapAfter: (b) => (shownG?.demo ? 0 : { dump: L.restart, part: L.restart, request: DUMP_TIME + L.restart }[P.kindOf(b)] ?? ((b[0] & 0xf0) === 0xc0 ? 150 : 0)),
    unitSetup: [
      { name: 'Software (OS)', value: evu ? 'V8, or V3' : 'V8, or V6', where: evu ? 'The label of the EPROMs' : 'The last number after PPG-WAVE on the PROGRAM display', need: 'reading and storing (V8), or setting the knobs from here.', more: 'V8 is a kit that others make. Select the software on the Unit page. PPG\'s own software takes single knobs and sends no programs.' },
      { name: 'MIDI channel', value: '1', where: evu ? 'It is 1 after power on' : 'PROGRAM display, MIDI', need: 'playing it and program changes.', more: 'It is 1 again after each power on and each dump.' },
      ...(L.key === 'w23' ? [{ name: 'Model', value: '3', where: 'PROGRAM display, PPG-WAVE 2.', need: 'combinations and 8 sounds.', more: 'With 2 it works as a Wave 2.2: 100 programs and no combinations.' }] : []),
      { name: 'Other MIDI senders', value: 'no clock, no SysEx', where: 'What else is connected to its MIDI IN', when: 'With software V8', need: 'reading and storing.', more: 'SysEx for another unit restarts it, and a MIDI clock during a dump spoils the programs.' },
    ],
    midiNotes: [
      'CC 1 modulation wheel, CC 2 Waves Osc, CC 4 Cutoff, CC 7 volume, CC 8 Envelope 2 Release, CC 64, 66 and 67 pedal. Pitch bend and channel pressure work, key pressure does not.',
      'A program change selects the program one number higher: 0 is program 01.',
      'Notes from 28 up. The unit sends notes, program changes, pitch bend and the modulation wheel.',
      `A V8 dump is all programs at once (10 seconds), and the ${NAME} restarts after it (up to ${L.restart / 1000} seconds).`,
    ],
    simulate: () => ppgSim(L),
    recognise: (raw) => P.kindOf(raw) !== null, isOwn: (raw) => P.kindOf(raw) !== null, isRequest: (raw) => P.kindOf(raw) === 'request',
    describe, libraryItems,
    // V8 writes a damaged dump all the same, and restarts at any SysEx it does not know; its "clear" and whole-RAM messages are never sent
    skipOnSend: (raw) => {
      if (raw[0] !== 0xf0) return null;
      const k = P.kindOf(raw);
      return { dump: live() ? 'dump (this software does not take it)' : null, request: null, knob: os === OS.ppg ? null : 'knob message (software V6 only: it restarts V8)', part: 'damaged dump', clear: 'message that clears the memory', ram: 'whole-RAM message' }[k] ?? (k ? null : 'SysEx that is not for a PPG (it restarts V8)');
    },
    sendQuestion: (msgs) => (msgs.some(isDump) ? { title: 'Replace everything', text: `This replaces ${all} of the ${NAME}, and it restarts. Read its memory first to keep it.`, ok: 'Replace everything' } : null),
    objects: [program, combi, unit, memory].filter(Boolean),
    requests: [{ label: 'All programs', bytes: () => P.REQUEST }],
    fullDump: [{ request: 'All programs', entry: 'All programs', expect: 1, accept: (raw) => !!P.memoryOf(raw), timeout: 16000, seconds: 9 }],
    restore: async (g) => { stateOf(g).g = g; shownG = g; },
  };
  def._test = { L, OS, stateOf, readMemory, rewrite, program, combi, unit, memory, setOs, osNow: () => os };
  return def;
}
const opts8 = () => upTo(8).map((i) => [i, String(i)]);
