// Yamaha DB50XG, DB60XG (daughter boards) and MU10: the MU50's XG tone generator without a display, and without an answer: their
// operating systems take the XG messages and never send one. One editor for the three, each with its own small definition
// (yamaha-db50xg.js, yamaha-db60xg.js, yamaha-mu10.js). Voices, kits, effect types, ranges: yamaha-mu50-xg.js, compared one by one
// with the three systems in the project's H8/300H interpreter (docs/devices/yamaha-db50xg.md).
//
// Nothing can be read, so the editor keeps what the unit does along with a change: the part mode and the kit of a voice, the kit of
// a drum setup and its settings. Where the unit would go back to something it kept, the editor sends the whole of it.
//
// The SW1000XG (yamaha-sw1000xg.js) uses the same editor with its own tables (unit.tables): 32 parts, four drum setups.
//
// "System" data: 0-6 XG system (00 00 00-06), 7 the sound module mode the editor works in.

import * as MU from './yamaha-mu50-xg.js';
import * as D from './yamaha-xg-boards-data.js';
import { KIT_ROWS } from './yamaha-mu50-data.js';
import { xgEditor } from './yamaha-xg-editor.js';
import { xgTranslator } from './yamaha-xg-translate.js';
import { boardSimulator } from './yamaha-xg-boards-sim.js';

const { MODE, PART_SIZE, PARTS } = MU;
const MODE_AT = 7;
const FAMILY = ['yamaha-mu50', 'yamaha-db50xg', 'yamaha-db60xg', 'yamaha-mu10', 'yamaha-qy700'];

// ------------------------------------------------------------------ what each mode starts with
const patch = (d, text, at = 0) => { for (const x of text.split(' ')) { const [k, v] = x.split(':').map(Number); d[at + k] = v; } return d; };
const systemInit = () => Uint8Array.from([...MU.systemInit().subarray(0, MODE_AT), MODE.XG]);
const DOC_PART = D.DOC_PART.split(' ').map(Number);
const ROWS = [...KIT_ROWS, ...D.TG_ROWS.split(' ')].map((r) => Uint8Array.from({ length: 16 }, (_, k) => parseInt(r.slice(k * 2, k * 2 + 2), 16)));

/** Put the kit's own settings into drum setup s, as the unit does when the kit is chosen. */
export function loadKit(mode, d, s, msb, pgm) {
  if (mode !== MODE.TG300B) { MU.loadKit(d, s, msb, pgm); return; }
  (D.TG_KIT_SETUPS[pgm] ?? D.TG_KIT_SETUPS[0]).split(' ').forEach((r, i) => d.set(ROWS[Number(r)], MU.drumAt(s, MU.NOTE_LOW + i)));
}
/** The data of an object right after the message for a mode. */
export function startOf(key, mode) {
  if (key === 'effects') return patch(MU.effectsInit(), mode === MODE.TG300B ? D.TG_EFFECTS : D.XG_EFFECTS);
  const d = key === 'parts' ? MU.partsInit() : MU.drumsInit();
  if (key === 'parts' && mode === MODE.TG300B) patch(d, D.TG_PARTS);
  if (key === 'parts' && mode === MODE.DOC) DOC_PART.forEach((k, p) => patch(d, D.DOC_PARTS[k], p * PART_SIZE));
  if (key === 'drums' && mode === MODE.TG300B) { loadKit(mode, d, 0, 0, 0); loadKit(mode, d, 1, 0, 0); }
  return d;
}

// ------------------------------------------------------------------ a voice, a kit, a part mode
/**
 * What goes with a change on a unit that answers nothing. T: {
 *   MU: the unit's tables, startOf(key, mode), loadKit(mode, d, setup, msb, pgm, ctx), TG: the number of its mode TG300B, DOC: of DOC (or none),
 *   tgKits: its TG300B kits by program, reserve: the most element reserves in all,
 *   send(p, v, d, ctx): optional, the message(s) for a parameter without anything that goes with it,
 *   freed: true where MU.objectMessages sets the element reserves free itself,
 *   joinLoads: true where a part that joins a drum setup in TG300B does not get its kit,
 *   afterParts(d, ctx): optional, messages for what the parts as a whole change elsewhere.
 * And what the pages of a larger unit have besides: SYSTEM: { size, init(), params, messages(d, ctx), apply(msgs, base), open(d): the data to
 *   send before the other pages, last(d, ctx): messages after them }, moduleMessages(mode, ctx), labels: { object: label }, sections:
 *   { effects, parts } }
 */
function boardTables(T) {
  const { MU, startOf, loadKit, tgKits } = T;
  const { PART_SIZE, PARTS, modeOf, xgSet } = MU, SETUP_MODES = Array.from({ length: MU.SETUPS ?? 2 }, (_, s) => s + 2);
  const isKit = (d, o, mode) => (mode === T.TG ? d[o + 7] > 0 : MU.isKitBank(d[o + 1]));
  /**
   * A changed voice or part mode of part p (already in d) with all that goes with it. Changes d; returns { msgs, setup }:
   * setup: the drum setup that gets its kit's settings, or -1.
   */
  function settle(what, d, p, ctx) {
    const o = p * PART_SIZE, mode = modeOf(ctx), tg = mode === T.TG;
    const set = (a) => xgSet(ctx, [8, p, a], [d[o + a]]);
    const voice = () => [set(1), set(2), set(3)];
    const keyAssign = () => set(6); // a change between a voice and a kit sets it: sent again as shown
    if (what === 'mode') {
      const now = d[o + 7];
      const other = now > 1 ? Array.from({ length: PARTS }, (_, q) => q).find((q) => q !== p && d[q * PART_SIZE + 7] === now) : undefined;
      if (other !== undefined) { // it joins a drum setup: that has its kit already
        d.set(d.slice(other * PART_SIZE + 1, other * PART_SIZE + 4), o + 1);
        // where the unit brings the mode's first kit instead, the kit is chosen again, which loads its settings
        return tg && T.joinLoads ? { msgs: [set(7), ...voice(), keyAssign()], setup: now - 2 } : { msgs: [set(7), keyAssign()], setup: -1 };
      }
      if (!now) { if (tg || isKit(d, o, mode)) d.set([0, 0, 0], o + 1); } else if (tg ? d[o + 1] || tgKits[d[o + 3]] === undefined : !isKit(d, o, mode)) d.set([tg ? 0 : 127, 0, 0], o + 1);
      return { msgs: [set(7), ...voice(), keyAssign()], setup: now - 2 };
    }
    if (tg) { MU.shareKit(d, p); return { msgs: voice(), setup: d[o + 7] - 2 }; }
    if (!isKit(d, o, mode)) { d[o + 7] = 0; return { msgs: [...voice(), keyAssign()], setup: -1 }; }
    if (!d[o + 7]) { d[o + 7] = 1; return { msgs: [set(7), ...voice(), keyAssign()], setup: -1 }; }
    MU.shareKit(d, p);
    return { msgs: voice(), setup: d[o + 7] - 2 };
  }
  const whatOf = (p) => (p.kind === 'voice' ? 'voice' : p.label === 'Part Mode' ? 'mode' : null);

  function sendParam(p, v, d, ctx) {
    const mode = modeOf(ctx), what = p.part === undefined ? null : whatOf(p);
    // DOC: no change over SysEx; the voice by a program change on the part's channel
    if (mode === T.DOC) { const c = what === 'voice' ? d[p.part * PART_SIZE + 4] : 127; return c < 16 ? [0xc0 | c, d[p.part * PART_SIZE + 3]] : null; }
    if (what) return settle(what, d, p.part, ctx).msgs;
    if (T.send) return T.send(p, v, d, ctx);
    return xgSet(ctx, p.addr, Array.from(d.subarray(p.offset, p.offset + (p.nibbles || p.size || 1))));
  }

  /** A drum setup that is one of the kits as they come (nothing in it was edited). */
  function isPlain(drums, s, mode, ctx) {
    const probe = new Uint8Array(drums.length), at = s * MU.DRUM_SIZE;
    const kits = mode === T.TG ? Object.keys(tgKits).map((k) => [0, Number(k)]) : MU.KITS.map((k) => [k.msb, k.pgm]);
    return kits.some(([msb, pgm]) => { probe.set(drums); loadKit(mode, probe, s, msb, pgm, ctx); for (let i = at; i < at + MU.DRUM_SIZE; i++) if (probe[i] !== drums[i]) return false; return true; });
  }
  /** The kit each drum setup plays, from the parts: [msb, program] or null. */
  const kitsOf = (parts) => SETUP_MODES.map((m) => { const p = Array.from({ length: PARTS }, (_, q) => q).findLast((q) => parts[q * PART_SIZE + 7] === m); return p === undefined ? null : [parts[p * PART_SIZE + 1], parts[p * PART_SIZE + 3]]; });

  /**
   * An object as bulk dumps. The parts make the unit load the kit of each drum setup: a setup without edits becomes its kit here
   * too, and the rows of an edited one are sent again after the parts.
   */
  function objectMessages(key, d, ctx) {
    if (modeOf(ctx) === T.DOC && key !== 'parts') return [];
    const msgs = MU.objectMessages(key, key === 'system' ? d.subarray(0, MODE_AT) : d, ctx);
    if (key === 'parts' && !T.freed) msgs.unshift(...MU.freeReserves(ctx));
    if (key === 'parts' && T.afterParts) msgs.push(...T.afterParts(d, ctx));
    const drums = key === 'parts' ? ctx?.data?.drums : null;
    if (!drums) return msgs;
    kitsOf(d).forEach((kit, s) => {
      if (!kit) return;
      const mode = modeOf(ctx);
      if (isPlain(drums, s, mode, ctx)) { loadKit(mode, drums, s, ...kit, ctx); return; }
      const own = new Uint8Array(drums.length);
      loadKit(mode, own, s, ...kit, ctx);
      MU.BLOCKS.drums.filter((b) => b.addr[0] === 0x30 + s).forEach((b) => { const row = drums.subarray(b.at, b.at + b.size); if (row.some((v, i) => v !== own[b.at + i])) msgs.push(MU.xgBulk(ctx, b.addr, Array.from(row))); });
    });
    return msgs;
  }

  // ------------------------------------------------------------------ parameters
  const loadsKit = (p) => ({
    after: (d, _v, ctx) => {
      const { setup } = settle(whatOf(p), d, p.part, ctx), o = p.part * PART_SIZE;
      if (setup < 0 || !ctx?.data) return;
      ctx.data.drums ??= startOf('drums', modeOf(ctx));
      loadKit(modeOf(ctx), ctx.data.drums, setup, d[o + 1], d[o + 3], ctx);
    },
  });
  // DOC does not take the program numbers it has no voice for (the MU50's display showed the voice before again)
  const DOC_VOICES = T.DOC === undefined ? [] : MU.voicesOf(T.DOC).filter(([v]) => !((v > 31 && v < 40) || v === 21 || v === 58 || v === 59 || (v > 82 && v < 88) || v > 92));
  const TG_PART_MODES = MU.PART_MODES.filter(([v]) => v !== 1);
  const parts = MU.PARAMS.parts.map((p) => {
    if (p.kind === 'voice') {
      return {
        ...p, ...loadsKit(p), help: 'The unit takes a bank together with a voice, so the editor sends both.',
        dynamic: (d, ctx) => (modeOf(ctx) === T.DOC && p.label === 'Voice' ? { options: DOC_VOICES } : p.dynamic(d, ctx)),
      };
    }
    if (p.label === 'Part Mode') return { ...p, kind: undefined, ...loadsKit(p), dynamic: (_d, ctx) => (modeOf(ctx) === T.TG ? { options: TG_PART_MODES } : {}) };
    if (p.label !== 'Element Reserve') return p;
    // the unit does not take a value that brings the sum over the most there are
    return { ...p, kind: undefined, relayout: true, help: `Notes kept for this part. All parts together: at most ${T.reserve}.`, dynamic: (d) => ({ max: T.reserve - Array.from({ length: PARTS }, (_, q) => (q === p.part ? 0 : d[q * PART_SIZE])).reduce((a, b) => a + b, 0) }) };
  });
  return { settle, sendParam, objectMessages, parts };
}
const MU50_TABLES = { MU, startOf, loadKit, TG: MODE.TG300B, DOC: MODE.DOC, tgKits: D.TG_KIT_SETUPS, reserve: 32, freed: false };

// ------------------------------------------------------------------ the definition
/**
 * unit: { id, name, modes: sound module modes besides XG, coverage, unitSetup: optional, connection: what the MIDI output leads to (a
 *   tooltip), note: optional, more about the connection, tables: a larger unit's own (T above; left out: the MU50's), translator: its Head
 *   Library translator, simulate: its simulator, noteOf(key, ctx): more for a page's note }
 */
export function xgBoard(unit) {
  const { name } = unit, T = unit.tables ?? MU50_TABLES, { MU: M, startOf: start, SYSTEM } = T;
  const { sendParam, objectMessages, parts } = boardTables(T);
  const PARTS_SHOWN = M.ALL_PARTS ?? M.PARTS, SETUPS = M.SETUPS ?? 2, SETUP_SIZE = M.DRUM_SIZE;
  const partKey = T.partKey ?? ((p) => `p${p}`), moduleMessages = T.moduleMessages ?? M.moduleMessages;
  const system0 = SYSTEM?.init ?? systemInit;
  const modes = M.MODES.filter(([v]) => v === MODE.XG || unit.modes.includes(v));
  const modeOptions = modes.map(([v, l]) => [v, l]);
  const system = [
    { key: 'module', label: 'Sound module', offset: MODE_AT, min: 0, max: 4, options: modeOptions, group: 'Sound module', readOnly: true, relayout: true, help: modes.length > 1 ? 'The mode this editor works in. Change it with the button Sound module.' : 'The only mode of the board.' },
    ...(SYSTEM?.params ?? M.PARAMS.system.filter((p) => ['tune', 'volume', 'transpose'].includes(p.key))),
  ];
  const X = {
    ...M, systemInit: system0, sendParam, SYSTEM_SIZE: SYSTEM?.size ?? MODE_AT + 1,
    objectMessages: (key, d, ctx) => (key === 'system' && SYSTEM ? SYSTEM.messages(d, ctx) : objectMessages(key, d, ctx)),
    effectsInit: () => start('effects', MODE.XG),
    PARAMS: { ...M.PARAMS, system, parts },
    INIT: { system: system0, effects: () => start('effects', MODE.XG), parts: () => start('parts', MODE.XG), drums: () => start('drums', MODE.XG) },
  };
  const LABELS = T.labels ?? { system: 'System', effects: 'Effects', parts: 'Parts 1-16', drums: 'Drum setups 1-2' };
  const { KIT, files, libraryItems } = xgEditor({ X, name, labels: LABELS, kitOf: M.kitOf, kitTexts: { playTitle: `Play an instrument on the ${name} when its name is clicked.` } });
  const TR = unit.translator ?? xgTranslator({ X, family: unit.id, name, relatives: FAMILY.filter((f) => f !== unit.id) });

  const KEYS = ['system', 'effects', 'parts', 'drums'];
  const dataOf = (g, key) => g.objectData[key] ?? X.INIT[key]();
  function setPages(g, mode) {
    const sys = Uint8Array.from(system0());
    sys[MODE_AT] = mode;
    const next = { system: sys, effects: start('effects', mode), parts: start('parts', mode), drums: start('drums', mode) };
    for (const k of KEYS) { g.objectData[k] = next[k]; }
    for (const k of KEYS) g.emit('object', k);
  }
  /** Everything the pages show, from the mode's message on. */
  function everything(g) {
    const sys = dataOf(g, 'system'), mode = sys[MODE_AT];
    const data = Object.fromEntries(KEYS.map((k) => [k, dataOf(g, k)]));
    const ctx = { ...g.ctx, data: { ...g.objectData, system: sys, drums: null } }; // the drum setups follow whole
    return [...moduleMessages(mode, ctx), ...KEYS.flatMap((k) => X.objectMessages(k, k === 'system' && SYSTEM ? SYSTEM.open(sys) : data[k], ctx)), ...(SYSTEM?.last(sys, ctx) ?? [])];
  }
  async function changeModule(api) {
    const r = await api.form('Sound module', [{ key: 'mode', label: 'Mode', type: 'select', value: String(api.data[MODE_AT]), options: modes.map(([v, l]) => ({ value: String(v), label: l })) }], 'Change',
      `The ${name} goes to the start values of the mode, and so do the pages here: save what you want to keep first.`);
    if (!r) return;
    const mode = Number(r.mode);
    api.send(moduleMessages(mode, api.ctx));
    setPages(api.g, mode);
  }
  const reset = async (api) => {
    const mode = api.data[MODE_AT];
    if (!(await api.confirm('Start values', `Set the ${name} and every page here to the start values of the mode ${M.MODES.find(([v]) => v === mode)[1]}? Save what you want to keep first.`, 'Set'))) return;
    api.send(moduleMessages(mode, api.ctx));
    setPages(api.g, mode);
  };
  const ALWAYS = `The ${name} never answers: the pages show what was set here. Start values (System page) brings both to the same state.`;
  const note = (key) => (ctx) => (T.DOC !== undefined && M.modeOf(ctx) === T.DOC
    ? `In the sound module mode DOC the ${name} takes no changes over SysEx${key === 'parts' ? ': only the voice works, as a program change on the part\'s channel' : ''}. Select XG on the System page to edit.`
    : `Live over MIDI, lost at power off. ${ALWAYS}${unit.noteOf?.(key, ctx) ?? ''}`);

  const isAllReset = (raw) => M.isXg(raw) && (raw[2] & 0xf0) === 0x10 && !raw[4] && !raw[5] && raw[6] === 0x7f;
  const neverSend = (raw) => {
    if (isAllReset(raw)) return 'the message All Parameter Reset (use Start values on the System page)';
    return M.isTestStart(raw) ? `the message that stops the ${name} for its test program` : null;
  };

  const def = {
    coverage: unit.coverage,
    // no def.sysex: it takes every device number, so there is none to show. No pause between messages was needed at the wire's
    // speed; the default one stays
    // a mode's message: the OS sets up everything again before it takes the next one
    gapAfter: (b) => (M.isModuleChange(b) ? 500 : 0),
    link: ({ output = '' } = {}) => ({ key: 'din', label: `${unit.connection} ("${output}")`, short: 'MIDI IN', can: ['sysex', 'cc', 'nrpn', 'pc', 'notes', 'bend'], note: `The ${name} never answers: the editor sends, nothing comes back.${unit.note ? ` ${unit.note}` : ''}` }),
    linkNeeds: { reply: `answers, which the ${name} does not give` },
    ...(unit.unitSetup ? { unitSetup: unit.unitSetup } : {}),
    recognise: unit.recognise ?? ((raw) => { const x = M.parseXg(raw); return !!x && !!M.placeOf(x.addr); }),
    isOwn: unit.isOwn ?? M.isXg,
    simulate: unit.simulate ? () => unit.simulate(X) : () => boardSimulator({ X, name, startOf, loadKit, docMode: unit.modes.includes(MODE.DOC) }),
    neverSend,
    libraryItems: unit.libraryItems ? (msgs) => unit.libraryItems(msgs, libraryItems, LABELS) : libraryItems,
    groove: { pages: ['mixer'], mixer: { object: 'parts', label: (i) => M.partLabel(i) } },
    objects: [
      {
        key: 'system', page: 'System', icon: '⚙', label: 'System', size: X.SYSTEM_SIZE,
        init: system0, params: system, sendParam: X.sendParam, note: note('system'),
        sendAll: { label: `Send to ${name}`, build: (d, ctx) => X.objectMessages('system', d, ctx) },
        toSyx: (d, ctx) => X.objectMessages('system', d, { ...ctx, data: null }).flat(),
        fromSyx: (msgs) => { const r = (SYSTEM?.apply ?? ((m, base) => MU.applyMessages('system', m, base)))(msgs, system0()); return r.count ? r.data : null; },
        actions: [
          ...(modes.length > 1 ? [{ label: 'Sound module…', title: `Change the sound module mode: ${modes.map(([, l]) => l).join(', ')}`, run: changeModule }] : []),
          { label: 'Start values', title: `Set the ${name} and every page to the start values of the present mode`, run: reset },
          { label: 'Send everything', title: `Send the mode, the system, effects, parts and drum setups: afterwards the ${name} holds what the pages show`, run: (api) => api.send(everything(api.g)) },
        ],
      },
      {
        key: 'effects', page: 'Effects', icon: '≋', label: 'Effects', size: X.INIT.effects().length,
        init: X.INIT.effects, params: X.PARAMS.effects, sendParam: X.sendParam, cols: 3,
        sections: [{ key: 'reverb', label: 'Reverb' }, { key: 'chorus', label: 'Chorus' }, { key: 'variation', label: 'Variation' }, ...(T.effects ?? [])], sectionLabel: 'Effect',
        toCommon: TR.effectsToCommon, fromCommon: TR.effectsFromCommon, note: note('effects'),
        groupInfo: { 'Not on the unit\'s screens': { note: `Without a screen on the units that have one; the ${name} takes them as well.` } },
        ...files('effects'),
      },
      {
        key: 'parts', page: 'Parts', icon: '▦', label: 'Parts', size: PARTS_SHOWN * PART_SIZE,
        init: X.INIT.parts, params: parts, sendParam: X.sendParam, cols: 3,
        sections: Array.from({ length: PARTS_SHOWN }, (_, p) => ({ key: partKey(p), label: M.partLabel(p) })), sectionLabel: 'Part',
        toCommon: TR.partsToCommon, fromCommon: TR.partsFromCommon,
        multi: {
          page: 'MIDI channels', label: 'Parts', count: PARTS_SHOWN, section: partKey, partLabel: M.partLabel,
          columns: [
            { label: 'Channel', params: ['Channel'], role: 'channel' }, { label: 'Bank', params: ['Bank'] }, { label: 'Voice', params: ['Voice', ...(T.programs ?? [])], role: 'patch' },
            { label: 'Volume', params: ['Volume'], role: 'level' }, { label: 'Pan', params: ['Pan'], role: 'pan' },
            { label: 'Reverb', params: ['Reverb Send'], role: 'send' }, { label: 'Chorus', params: ['Chorus Send'], role: 'send' }, { label: 'Variation', params: ['Variation Send'], role: 'send' },
            { label: 'Note shift', params: ['Note Shift'], role: 'keyShift' },
          ],
          on: (i, d) => d[i * PART_SIZE + 4] < M.PARTS,
        },
        note: note('parts'),
        ...files('parts'),
        toSyx: (d, ctx) => X.objectMessages('parts', d, { ...ctx, data: null }).flat(),
      },
      {
        key: 'drums', page: 'Drum setup', icon: '▤', label: 'Drum setups', size: SETUPS * SETUP_SIZE,
        init: X.INIT.drums, params: M.PARAMS.drums, sendParam: X.sendParam, cols: 4, kit: KIT,
        toCommon: (d) => TR.drumsToCommon(d), fromCommon: (c, base) => TR.drumsFromCommon(c, base),
        note: note('drums'),
        ...files('drums'),
      },
    ],
  };
  return { def, X, test: { everything, changeModule, neverSend, reset } };
}
