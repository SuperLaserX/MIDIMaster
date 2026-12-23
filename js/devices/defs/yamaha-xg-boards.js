// Yamaha DB50XG, DB60XG (daughter boards) and MU10: the MU50's XG tone generator without a display, and without an answer: their
// operating systems take the XG messages and never send one. One editor for the three, each with its own small definition
// (yamaha-db50xg.js, yamaha-db60xg.js, yamaha-mu10.js). Voices, kits, effect types, ranges: yamaha-mu50-xg.js, compared one by one
// with the three systems in the project's H8/300H interpreter (docs/devices/yamaha-db50xg.md).
//
// Nothing can be read, so the editor keeps what the unit does along with a change: the part mode and the kit of a voice, the kit of
// a drum setup and its settings. Where the unit would go back to something it kept, the editor sends the whole of it.
//
// "System" data: 0-6 XG system (00 00 00-06), 7 the sound module mode the editor works in.

import * as MU from './yamaha-mu50-xg.js';
import * as D from './yamaha-xg-boards-data.js';
import { KIT_ROWS } from './yamaha-mu50-data.js';
import { xgEditor } from './yamaha-xg-editor.js';
import { xgTranslator } from './yamaha-xg-translate.js';
import { boardSimulator } from './yamaha-xg-boards-sim.js';

const { MODE, PART_SIZE, PARTS, modeOf, xgSet } = MU;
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
const isKit = (d, o, mode) => (mode === MODE.TG300B ? d[o + 7] > 0 : MU.isKitBank(d[o + 1]));
/**
 * A changed voice or part mode of part p (already in d) with all that goes with it. Changes d; returns { msgs, setup }:
 * setup: the drum setup that gets its kit's settings, or -1.
 */
export function settle(what, d, p, ctx) {
  const o = p * PART_SIZE, mode = modeOf(ctx), tg = mode === MODE.TG300B;
  const set = (a) => xgSet(ctx, [8, p, a], [d[o + a]]);
  const voice = () => [set(1), set(2), set(3)];
  const keyAssign = () => set(6); // a change between a voice and a kit sets it: sent again as shown
  if (what === 'mode') {
    const now = d[o + 7];
    const other = now > 1 ? Array.from({ length: PARTS }, (_, q) => q).find((q) => q !== p && d[q * PART_SIZE + 7] === now) : undefined;
    if (other !== undefined) { // it joins a drum setup: that has its kit already
      d.set(d.slice(other * PART_SIZE + 1, other * PART_SIZE + 4), o + 1);
      return { msgs: [set(7), keyAssign()], setup: -1 };
    }
    if (!now) { if (tg || isKit(d, o, mode)) d.set([0, 0, 0], o + 1); } else if (tg ? d[o + 1] || D.TG_KIT_SETUPS[d[o + 3]] === undefined : !isKit(d, o, mode)) d.set([tg ? 0 : 127, 0, 0], o + 1);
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
  if (mode === MODE.DOC) { const c = what === 'voice' ? d[p.part * PART_SIZE + 4] : 127; return c < 16 ? [0xc0 | c, d[p.part * PART_SIZE + 3]] : null; }
  if (what) return settle(what, d, p.part, ctx).msgs;
  return xgSet(ctx, p.addr, Array.from(d.subarray(p.offset, p.offset + (p.nibbles || p.size || 1))));
}

/** A drum setup that is one of the kits as they come (nothing in it was edited). */
function isPlain(drums, s, mode) {
  const probe = new Uint8Array(drums.length), at = s * MU.DRUM_SIZE;
  const kits = mode === MODE.TG300B ? Object.keys(D.TG_KIT_SETUPS).map((k) => [0, Number(k)]) : MU.KITS.map((k) => [k.msb, k.pgm]);
  return kits.some(([msb, pgm]) => { probe.set(drums); loadKit(mode, probe, s, msb, pgm); for (let i = at; i < at + MU.DRUM_SIZE; i++) if (probe[i] !== drums[i]) return false; return true; });
}
/** The kit each drum setup plays, from the parts: [msb, program] or null. */
const kitsOf = (parts) => [2, 3].map((m) => { const p = Array.from({ length: PARTS }, (_, q) => q).findLast((q) => parts[q * PART_SIZE + 7] === m); return p === undefined ? null : [parts[p * PART_SIZE + 1], parts[p * PART_SIZE + 3]]; });

/**
 * An object as bulk dumps. The parts make the unit load the kit of each drum setup: a setup without edits becomes its kit here
 * too, and the rows of an edited one are sent again after the parts.
 */
function objectMessages(key, d, ctx) {
  if (modeOf(ctx) === MODE.DOC && key !== 'parts') return [];
  const msgs = MU.objectMessages(key, key === 'system' ? d.subarray(0, MODE_AT) : d, ctx);
  if (key === 'parts') msgs.unshift(...MU.freeReserves(ctx));
  const drums = key === 'parts' ? ctx?.data?.drums : null;
  if (!drums) return msgs;
  kitsOf(d).forEach((kit, s) => {
    if (!kit) return;
    const mode = modeOf(ctx);
    if (isPlain(drums, s, mode)) { loadKit(mode, drums, s, ...kit); return; }
    const own = new Uint8Array(drums.length);
    loadKit(mode, own, s, ...kit);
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
    loadKit(modeOf(ctx), ctx.data.drums, setup, d[o + 1], d[o + 3]);
  },
});
// DOC does not take the program numbers it has no voice for (the MU50's display showed the voice before again)
const DOC_VOICES = MU.voicesOf(MODE.DOC).filter(([v]) => !((v > 31 && v < 40) || v === 21 || v === 58 || v === 59 || (v > 82 && v < 88) || v > 92));
const TG_PART_MODES = MU.PART_MODES.filter(([v]) => v !== 1);
const parts = MU.PARAMS.parts.map((p) => {
  if (p.kind === 'voice') {
    return {
      ...p, ...loadsKit(p), help: 'The unit takes a bank together with a voice, so the editor sends both.',
      dynamic: (d, ctx) => (modeOf(ctx) === MODE.DOC && p.label === 'Voice' ? { options: DOC_VOICES } : p.dynamic(d, ctx)),
    };
  }
  if (p.label === 'Part Mode') return { ...p, kind: undefined, ...loadsKit(p), dynamic: (_d, ctx) => (modeOf(ctx) === MODE.TG300B ? { options: TG_PART_MODES } : {}) };
  if (p.label !== 'Element Reserve') return p;
  // the unit does not take a value that brings the sum over 32
  return { ...p, kind: undefined, relayout: true, help: 'Notes kept for this part. All parts together: at most 32.', dynamic: (d) => ({ max: 32 - Array.from({ length: PARTS }, (_, q) => (q === p.part ? 0 : d[q * PART_SIZE])).reduce((a, b) => a + b, 0) }) };
});

// ------------------------------------------------------------------ the definition
/**
 * unit: { id, name, modes: sound module modes besides XG, coverage, unitSetup: optional, connection: what the MIDI output leads to (a
 *   tooltip), note: optional, more about the connection }
 */
export function xgBoard(unit) {
  const { name } = unit;
  const modes = MU.MODES.filter(([v]) => v === MODE.XG || unit.modes.includes(v));
  const modeOptions = modes.map(([v, l]) => [v, l]);
  const system = [
    { key: 'module', label: 'Sound module', offset: MODE_AT, min: 0, max: 4, options: modeOptions, group: 'Sound module', readOnly: true, relayout: true, help: 'The mode this editor works in. Change it with the button Sound module.' },
    ...MU.PARAMS.system.filter((p) => ['tune', 'volume', 'transpose'].includes(p.key)),
  ];
  const X = {
    ...MU, systemInit, objectMessages, sendParam, SYSTEM_SIZE: MODE_AT + 1,
    effectsInit: () => startOf('effects', MODE.XG),
    PARAMS: { ...MU.PARAMS, system, parts },
    INIT: { system: systemInit, effects: () => startOf('effects', MODE.XG), parts: () => startOf('parts', MODE.XG), drums: () => startOf('drums', MODE.XG) },
  };
  const LABELS = { system: 'System', effects: 'Effects', parts: 'Parts 1-16', drums: 'Drum setups 1-2' };
  const { KIT, files, libraryItems } = xgEditor({ X, name, labels: LABELS, kitOf: MU.kitOf, kitTexts: { playTitle: `Play an instrument on the ${name} when its name is clicked.` } });
  const TR = xgTranslator({ X, family: unit.id, name, relatives: FAMILY.filter((f) => f !== unit.id) });

  const KEYS = ['system', 'effects', 'parts', 'drums'];
  const dataOf = (g, key) => g.objectData[key] ?? X.INIT[key]();
  function setPages(g, mode, system0) {
    const sys = system0 ? Uint8Array.from(system0) : systemInit();
    sys[MODE_AT] = mode;
    const next = { system: sys, effects: startOf('effects', mode), parts: startOf('parts', mode), drums: startOf('drums', mode) };
    for (const k of KEYS) { g.objectData[k] = next[k]; }
    for (const k of KEYS) g.emit('object', k);
  }
  /** Everything the pages show, from the mode's message on. */
  function everything(g) {
    const sys = dataOf(g, 'system'), mode = sys[MODE_AT];
    const data = Object.fromEntries(KEYS.map((k) => [k, dataOf(g, k)]));
    const ctx = { ...g.ctx, data: { ...g.objectData, system: sys, drums: null } }; // the drum setups follow whole
    return [...MU.moduleMessages(mode, ctx), ...KEYS.flatMap((k) => X.objectMessages(k, data[k], ctx))];
  }
  async function changeModule(api) {
    const r = await api.form('Sound module', [{ key: 'mode', label: 'Mode', type: 'select', value: String(api.data[MODE_AT]), options: modes.map(([v, l]) => ({ value: String(v), label: l })) }], 'Change',
      `The ${name} goes to the start values of the mode, and so do the pages here: save what you want to keep first.`);
    if (!r) return;
    const mode = Number(r.mode);
    api.send(MU.moduleMessages(mode, api.ctx));
    setPages(api.g, mode);
  }
  const reset = async (api) => {
    const mode = api.data[MODE_AT];
    if (!(await api.confirm('Start values', `Set the ${name} and every page here to the start values of the mode ${MU.MODES[mode][1]}? Save what you want to keep first.`, 'Set'))) return;
    api.send(MU.moduleMessages(mode, api.ctx));
    setPages(api.g, mode);
  };
  const ALWAYS = `The ${name} never answers: the pages show what was set here. Start values (System page) brings both to the same state.`;
  const note = (key) => (ctx) => (modeOf(ctx) === MODE.DOC
    ? `In the sound module mode DOC the ${name} takes no changes over SysEx${key === 'parts' ? ': only the voice works, as a program change on the part\'s channel' : ''}. Choose XG on the System page to edit.`
    : `Live over MIDI, lost at power off. ${ALWAYS}`);

  const isAllReset = (raw) => MU.isXg(raw) && (raw[2] & 0xf0) === 0x10 && !raw[4] && !raw[5] && raw[6] === 0x7f;
  const neverSend = (raw) => {
    if (isAllReset(raw)) return 'the message All Parameter Reset (use Start values on the System page)';
    return MU.isTestStart(raw) ? `the message that stops the ${name} for its test program` : null;
  };

  const def = {
    coverage: unit.coverage,
    // no def.sysex: it takes every device number, so there is none to show. No pause between messages was needed at the wire's
    // speed; the default one stays
    // a mode's message: the OS sets up everything again before it takes the next one
    gapAfter: (b) => (MU.isModuleChange(b) ? 500 : 0),
    link: ({ output = '' } = {}) => ({ key: 'din', label: `${unit.connection} ("${output}")`, short: 'MIDI IN', can: ['sysex', 'cc', 'nrpn', 'pc', 'notes', 'bend'], note: `The ${name} never answers: the editor sends, nothing comes back.${unit.note ? ` ${unit.note}` : ''}` }),
    linkNeeds: { reply: `answers, which the ${name} does not give` },
    ...(unit.unitSetup ? { unitSetup: unit.unitSetup } : {}),
    recognise: (raw) => { const x = MU.parseXg(raw); return !!x && !!MU.placeOf(x.addr); },
    isOwn: MU.isXg,
    simulate: () => boardSimulator({ X, name, startOf, loadKit, docMode: unit.modes.includes(MODE.DOC) }),
    neverSend,
    libraryItems,
    groove: { pages: ['mixer'], mixer: { object: 'parts', label: (i) => MU.partLabel(i) } },
    objects: [
      {
        key: 'system', page: 'System', icon: '⚙', label: 'System', size: X.SYSTEM_SIZE,
        init: systemInit, params: system, sendParam: X.sendParam, note: note('system'),
        sendAll: { label: `Send to ${name}`, build: (d, ctx) => X.objectMessages('system', d, ctx) },
        toSyx: (d, ctx) => X.objectMessages('system', d, { ...ctx, data: null }).flat(),
        fromSyx: (msgs) => { const r = MU.applyMessages('system', msgs, systemInit()); return r.count ? r.data : null; },
        actions: [
          { label: 'Sound module…', title: `Change the sound module mode: ${modes.map(([, l]) => l).join(', ')}`, run: changeModule },
          { label: 'Start values', title: `Set the ${name} and every page to the start values of the present mode`, run: reset },
          { label: 'Send everything', title: `Send the mode, the system, effects, parts and drum setups: afterwards the ${name} holds what the pages show`, run: (api) => api.send(everything(api.g)) },
        ],
      },
      {
        key: 'effects', page: 'Effects', icon: '≋', label: 'Effects', size: MU.EFFECTS_SIZE,
        init: X.INIT.effects, params: X.PARAMS.effects, sendParam: X.sendParam, cols: 3,
        sections: [{ key: 'reverb', label: 'Reverb' }, { key: 'chorus', label: 'Chorus' }, { key: 'variation', label: 'Variation' }], sectionLabel: 'Effect',
        toCommon: TR.effectsToCommon, fromCommon: TR.effectsFromCommon, note: note('effects'),
        groupInfo: { 'Not on the unit\'s screens': { note: `Without a screen on the units that have one; the ${name} takes them as well.` } },
        ...files('effects'),
      },
      {
        key: 'parts', page: 'Parts', icon: '▦', label: 'Parts', size: PARTS * PART_SIZE,
        init: X.INIT.parts, params: parts, sendParam: X.sendParam, cols: 3,
        sections: Array.from({ length: PARTS }, (_, p) => ({ key: `p${p}`, label: MU.partLabel(p) })), sectionLabel: 'Part',
        toCommon: TR.partsToCommon, fromCommon: TR.partsFromCommon,
        multi: {
          page: 'MIDI channels', label: 'Parts', count: PARTS, section: (i) => `p${i}`, partLabel: MU.partLabel,
          columns: [
            { label: 'Channel', params: ['Channel'], role: 'channel' }, { label: 'Bank', params: ['Bank'] }, { label: 'Voice', params: ['Voice'], role: 'patch' },
            { label: 'Volume', params: ['Volume'], role: 'level' }, { label: 'Pan', params: ['Pan'], role: 'pan' },
            { label: 'Reverb', params: ['Reverb Send'], role: 'send' }, { label: 'Chorus', params: ['Chorus Send'], role: 'send' }, { label: 'Variation', params: ['Variation Send'], role: 'send' },
            { label: 'Note shift', params: ['Note Shift'], role: 'keyShift' },
          ],
          on: (i, d) => d[i * PART_SIZE + 4] < 16,
        },
        note: note('parts'),
        ...files('parts'),
        toSyx: (d, ctx) => X.objectMessages('parts', d, { ...ctx, data: null }).flat(),
      },
      {
        key: 'drums', page: 'Drum setup', icon: '▤', label: 'Drum setups', size: 2 * MU.DRUM_SIZE,
        init: X.INIT.drums, params: MU.PARAMS.drums, sendParam: X.sendParam, cols: 4, kit: KIT,
        toCommon: (d) => TR.drumsToCommon(d), fromCommon: (c, base) => TR.drumsFromCommon(c, base),
        note: note('drums'),
        ...files('drums'),
      },
    ],
  };
  return { def, X, test: { everything, changeModule, neverSend, reset } };
}
