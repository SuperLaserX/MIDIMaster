// Moog Messenger, system 1.1.0. Read from its own program, which was run as a whole in an interpreter
// (tools/moog/messenger/board.mjs); the words and messages: moog-messenger-data.js; notes: docs/devices/moog-messenger.md.
//
// A whole preset goes to the panel (type 04) or straight into one of the 256 places (type 05). The settings are one message (07).
// Single changes: CC for what has a number; over USB every value by itself (types 10 and 11). Stored presets come on request (06).

import { startTransfer } from '../generic/dumpjob.js';
import { M, TYPE, NAME_LEN, PSIZE, GSIZE, SETTINGS, CARDS, range, peek, kindOf, numberOf, isPreset, isSettings, decodePreset, decodeSettings, decodeAll, oneOf, putOne, presetName, putName, initPreset, initSettings,
  presetParams, settingParams, controlOf, hearControl, closed } from './moog-messenger-data.js';
import { toCommon, fromCommon } from './moog-messenger-translate.js';

const N = 'Messenger', ID = 'moog-messenger', PRESETS = 256, BANK = 16, USB = /messenger/i;
const loaded = (ctx, key) => (ctx?.data?.[key] && ctx.loaded?.has?.(key) ? ctx.data[key] : null);
const setting = (g, kind, i) => peek(g, 0, SETTINGS, kind, i);
/** The channels: from the settings of the unit once read, else the one of this module. */
export const channelOf = (ctx) => { const g = loaded(ctx, 'global'); return g ? setting(g, 'w', 3) & 15 : ctx?.channel ?? 0; };
const outChannel = (ctx) => { const g = loaded(ctx, 'global'); return g ? setting(g, 'w', 2) & 15 : ctx?.channel ?? 0; };
/** Program changes switched off on the unit: a preset that is opened goes to the panel instead. */
const noPrograms = (ctx) => { const g = loaded(ctx, 'global'); return !!g && !setting(g, 'b', 6); };
export const slotName = (n) => `${1 + Math.floor(n / BANK)}.${1 + (n % BANK)}`;
const select = (n, ctx) => { const c = channelOf(ctx); return [[0xb0 | c, 0, 0], [0xb0 | c, 32, n >> 7], [0xc0 | c, n & 127]]; };
const byUsb = (ctx) => ctx?.link?.key === 'usb';

// ------------------------------------------------------------------ single changes
/** What came in and went out by itself: the coarse part of each knob, and when a value was sent (the unit answers each one). */
const memory = new WeakMap(), none = {}, ECHO = 1500;
const stateOf = (ctx) => { const k = ctx?.data ?? none; if (!memory.has(k)) memory.set(k, { fine: {}, sent: new Map() }); return memory.get(k); };
function single(p, d, ctx) { stateOf(ctx).sent.set(p.number, Date.now()); return M.set(p.number, p.raw(d)); }
/** A single value from the unit put into the data; null when it is the answer to one just sent, or belongs elsewhere. */
function hearOne(raw, d, ctx) {
  const one = oneOf(raw);
  return one && Date.now() - (stateOf(ctx).sent.get(one.number) ?? 0) > ECHO ? putOne(d, one) : null;
}
const sendPreset = (p, _v, d, ctx) => (byUsb(ctx) ? single(p, d, ctx) : controlOf(p, d, channelOf(ctx)) ?? M.panel(d));

// ------------------------------------------------------------------ a unit for the demo
function simulator() {
  const NAMES = ['Round Bass', 'Fold Lead', 'Slow Band', 'Sub Pulse', 'Sync Line', 'High Pass', 'Noise Hit', 'Walking'], byKey = new Map(presetParams.map((p) => [p.key, p]));
  const make = (n) => {
    const d = initPreset(), set = (k, v) => byKey.get(k).set(d, Math.round(v)), pick = (a, m) => (n * a) % m;
    set('f1', [3277, 1500, 4096, 4915, 4096, 6500, 4096, 5200][n % 8]); set('f4', 3000 + pick(977, 4000)); set('f3', n % 3 ? 40 : 0); set('w1', n % 2 ? 1 : 2); set('f5', n % 4 ? 3500 : 0); set('f7', n % 8 === 3 ? 6000 : 0); set('f9', n % 8 === 6 ? 7000 : 0);
    set('b0', n % 8 === 4 ? 1 : 0); set('w3', [0, 1, 2, 0, 0, 3, 2, 0][n % 8]); set('f11', 1800 + pick(1201, 5600)); set('f12', pick(887, 6000)); set('f13', pick(701, 5000)); set('f16', 1500 + pick(613, 4500)); set('f20', 2500 + pick(431, 4000)); set('f22', 600 + pick(271, 2500));
    set('w18', n % 13); set('w22', n % 3); set('qw0', n % 8 === 7 ? 16 : 8);
    for (const i of range(16)) { set(`qw${3 + i}`, [48, 48, 60, 51, 55, 48, 58, 60][(i * 3 + n) % 8]); set(`qw${67 + i}`, 50 + ((i * 13 + n) % 78)); set(`qb${i}`, (i + n) % 5 === 4 ? 1 : 0); }
    return closed(putName(d, `${NAMES[n % 8]} ${1 + (n >> 3)}`.slice(0, NAME_LEN)));
  };
  return () => {
    const st = { presets: range(PRESETS).map(make), edit: null, global: initSettings(), bank: [0, 0], fine: {} };
    st.edit = Uint8Array.from(st.presets[0]);
    return {
      state: st,
      handle(m) {
        const s = m[0] & 0xf0;
        if (s !== 0xf0) {
          if (!setting(st.global, 'b', 0) && (m[0] & 15) !== setting(st.global, 'w', 3)) return [];
          if (s === 0xc0) st.edit = Uint8Array.from(st.presets[(st.bank.some(Boolean) ? 128 : 0) + m[1]]);
          else if (s === 0xb0 && (m[1] === 0 || m[1] === 32)) st.bank[m[1] ? 1 : 0] = m[2];
          else if (s === 0xb0) st.edit = hearControl(st.edit, st.fine, m[1], m[2]) ?? st.edit;
          return [];
        }
        if (m[1] === 0x7e) return m[2] === 0x7f && m[3] === 6 && m[4] === 1 ? [[0xf0, 0x7e, 0, 6, 2, 4, 0x31, 0, 0x19, 1, 1, 0, ...new Array(22).fill(0), 0xf7]] : [];
        const k = kindOf(m);
        if (k === TYPE.request) return m[4] === 0 ? [M.panel(st.edit)] : m[4] === 1 ? [reply(numberOf(m), st.presets[numberOf(m)])] : m[4] === 4 ? [M.settings(st.global)] : [];
        if (k === TYPE.panel) st.edit = closed(decodePreset(m)); else if (k === TYPE.preset) st.presets[numberOf(m)] = closed(decodePreset(m)); else if (isSettings(m)) st.global = closed(decodeSettings(m));
        else if (k === TYPE.set) { const one = oneOf(m), a = putOne(st.edit, one), g = putOne(st.global, one); if (a) st.edit = a; if (g) st.global = g; return [[...m.slice(0, 3), TYPE.changed, ...m.slice(4)]]; }
        return k === null ? null : [];
      },
    };
  };
}
/** A stored preset comes back under type 02 (which the editor never sends: it would store over the preset in use). */
const reply = (n, d) => { const m = M.preset(n, d); m[3] = TYPE.current; return m; };

// ------------------------------------------------------------------ messages of a file
const LABEL = { [TYPE.panel]: 'Panel', [TYPE.settings]: 'Settings', [TYPE.all]: 'All presets' };
/** Type 02 holds a number only when it is the answer about a stored preset. */
const stored = (raw) => isPreset(raw) && raw[3] !== TYPE.panel && raw[4] >= 7;
const labelOf = (raw) => (stored(raw) ? `Preset ${slotName(numberOf(raw))}` : isPreset(raw) ? 'Preset' : LABEL[kindOf(raw)]);
const item = (key, label, data, m) => ({ key, label, name: presetName(data), object: 'preset', data, msgs: [m] });
const settingsItem = (key, data) => ({ key, label: 'Settings', name: '', object: 'global', data, msgs: [M.settings(data)] });
/** Saved messages as the ones that are safe to send: each preset for its place, the settings by themselves. */
function items(msgs) {
  return msgs.flatMap((m, i) => {
    const key = String(i);
    if (isPreset(m)) { const d = decodePreset(m); return [item(key, m[3] === TYPE.panel ? 'Panel' : labelOf(m), d, stored(m) ? M.preset(numberOf(m), d) : M.panel(d))]; }
    if (isSettings(m)) return [settingsItem(key, decodeSettings(m))];
    const all = kindOf(m) === TYPE.all ? decodeAll(m) : null;
    return all ? [...(all.settings ? [settingsItem(`${key}.s`, all.settings)] : []), ...all.presets.map((d, n) => item(`${key}.${n}`, `Preset ${slotName(n)}`, d, M.preset(n, d)))] : [];
  });
}

// ------------------------------------------------------------------ storing: a copy first
const isSlot = (n) => (raw) => stored(raw) && raw[3] === TYPE.current && numberOf(raw) === n;
const readPreset = (api, n) => api.request(M.askPreset(n), isSlot(n), decodePreset);
const kept = { saved: new Set(), last: null };
/** The presets that these messages replace go into the Branch Library first. */
async function beforeWrite(api, msgs, { dumpAsked } = {}) {
  const at = [...new Set(msgs.filter((m) => kindOf(m) === TYPE.preset).map(numberOf))];
  if (!at.length) return true;
  const old = [], add = (n, d) => old.push({ n, d, m: M.preset(n, d) });
  try {
    if (at.length < 4) for (const n of at) add(n, await readPreset(api, n));
    else {
      const got = await startTransfer(api.g, { title: `Copying ${at.length} presets first`, direction: 'read', done: () => null, stopped: 'Stopped. Nothing was stored.', run: async (io) => {
        for (const [k, n] of at.entries()) {
          if (io.signal?.aborted) return false;
          io.progress(k, at.length, `Preset ${slotName(n)}`);
          let raw = null;
          for (let t = 0; t < 3 && !raw; t++) { const w = io.waitFor(isSlot(n), 2500); io.send(M.askPreset(n)); raw = await w; }
          if (!raw) throw new Error(`No answer for preset ${slotName(n)}.`);
          add(n, decodePreset(raw));
        }
        return true;
      } });
      if (!got) return false;
    }
  } catch (err) {
    if (err?.cancelled) throw err;
    if (!(await api.confirm('Store without a copy?', `The editor could not read what this replaces: ${err?.message || err} What is there will be lost.`, 'Store without a copy', true))) return false;
  }
  kept.last = old.length ? old.map((x) => x.m) : null;
  const fresh = dumpAsked ? [] : old.filter((x) => !kept.saved.has(x.n));
  if (fresh.length && api.g?.host?.library?.put) {
    try {
      await api.g.host.library.put({ device: api.g.entry.id, name: `Backup of ${fresh.length > 1 ? `${fresh.length} presets` : `preset ${slotName(fresh[0].n)}`} before a store`, bytes: Uint8Array.from(fresh.flatMap((x) => M.preset(x.n, x.d))), kind: 'sysex', notes: `${N}, ${new Date().toLocaleString()}: what the unit held before it was replaced.` });
      for (const x of fresh) kept.saved.add(x.n);
      api.g.emit?.('library');
    } catch (err) { api.g.error?.(err, 'Keeping a copy in the Branch Library'); }
  }
  return true;
}
const putBack = {
  label: 'Put back', title: 'Stores again what the last store replaced', sends: true, available: () => !!kept.last,
  run: async (api) => {
    const back = kept.last;
    if (!back || !(await api.confirm('Put back', `Store again what the last store replaced (${back.length === 1 ? 'one preset' : `${back.length} presets`})?`, 'Put back'))) return false;
    for (const m of back) await api.g.client.send(m);
    kept.last = null;
    api.toast('What was there before the last store is back.', 'good');
    api.g.emit?.('refresh');
    return true;
  },
};

// ------------------------------------------------------------------ the definition
const layoutOf = (params) => [...new Set(params.map((p) => p.group))].map((group) => ({ group }));
const ours = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 6 && raw[4] === 2 && raw[5] === 4 && raw[6] === 0x31;
const lengthAt = presetParams.find((p) => p.key === 'qw0').offset;
const groupInfo = {
  [CARDS.STEP]: { note: 'One column is one step. Velocity 1 to 127. A step marked Chance plays as often as the two probabilities say. Depth: how far the step moves its target.', steps: { lanes: { Moves: 'Target it moves', Movement: 'Movement on' }, end: (d) => d[lengthAt] || 64 } },
  [CARDS.RHYTHM]: { note: 'The 16 steps of the arpeggiator: a step that is off is a rest, or is skipped (Dark steps).', steps: { lanes: { '': 'Plays' }, end: () => 16 } },
};
export const def = {
  coverage: 'Edits every value of a Messenger preset with its 64 sequencer steps, and the settings, for system 1.1.0. Reads and stores the 256 presets. Checked with its own program in an emulator, not on hardware.',
  sysex: { manufacturer: [0x04], model: 0x31 },
  deviceId: false,
  identity: ours,
  describeIdentity: (raw) => (ours(raw) ? `Messenger, system ${raw[9]}.${raw[10]}.${raw[11]}` : null),
  ports: { input: USB, output: USB },
  link: ({ input, output }) => { const usb = USB.test(output ?? '') && USB.test(input ?? ''); return { key: usb ? 'usb' : 'din', label: usb ? 'USB' : 'MIDI IN and OUT', can: ['sysex', 'cc', 'pc', 'notes', 'reply'], note: usb ? 'Every change goes by itself.' : 'Changes without a controller number send the whole preset. Over USB each goes by itself.' }; },
  requestNeeds: ['sysex', 'reply'],
  unitSetup: [
    { name: 'System', value: '1.1.0', where: 'This page names it when the unit answers', need: 'everything here: the editor was made for this one.', more: 'Presets of older systems are read. The unit takes none of a newer system than its own.' },
    { name: 'MIDI in and out', value: 'DIN + USB', where: 'SETTINGS, PGM 16 (CONFIG), page 3, option 4: PGM 4 and PGM 8', need: 'both connections.', more: 'The port in use must be on in both directions.' },
    { name: 'Receive program changes', value: 'On', where: 'SETTINGS, PGM 16 (CONFIG), page 3, option 2: PGM 2', need: 'Play in the list of presets.', more: 'Also on the Settings page here. Presets are read and stored without it.' },
    { name: 'MIDI channel', value: 'As on the Settings page', where: 'SETTINGS, PGM 15', need: 'Play and controllers.', more: 'The editor takes the channel from the settings that it reads.' },
  ],
  minGap: 2,
  gapAfter: (m) => ({ [TYPE.preset]: 250, [TYPE.panel]: 60, [TYPE.settings]: 200 }[kindOf(m)] ?? 0),
  recognise: (raw) => isPreset(raw) || isSettings(raw) || (kindOf(raw) === TYPE.all && raw.length > 1000),
  isRequest: (raw) => kindOf(raw) === TYPE.request,
  skipOnSend: (raw) => { const k = kindOf(raw); return k !== null && ![TYPE.panel, TYPE.preset, TYPE.settings, TYPE.request, TYPE.keep, TYPE.set].includes(k) ? 'it could erase or replace what the unit holds' : null; },
  describe: (raw) => {
    const k = kindOf(raw), one = oneOf(raw);
    if (k === null) return null;
    if (k === TYPE.request) return `${N} request: ${{ 0: 'panel', 1: `preset ${slotName(numberOf(raw))}`, 4: 'settings' }[raw[4]] ?? 'other'}`;
    if (one) { const p = [...presetParams, ...settingParams].find((x) => x.number === one.number); return `${N}: ${p ? `${p.group}, ${p.label}` : `value ${one.number}`}`; }
    if (k === TYPE.keep) return `${N}: single values follow`;
    if (!LABEL[k] && !isPreset(raw)) return `${N}: other message`;
    let name = ''; try { if (isPreset(raw)) name = ` ${presetName(decodePreset(raw))}`; } catch { name = ' (damaged)'; }
    return `${N} ${labelOf(raw)?.toLowerCase()}${name}`;
  },
  simulate: simulator(),
  libraryItems: items,
  sendItems: true, // a dump goes back as its items: each preset for its place
  beforeWrite,
  objects: [
    {
      key: 'preset', page: 'Preset', icon: '◆', label: 'Preset', size: PSIZE, autoLoad: true, needs: 'reply', init: initPreset, params: presetParams, cols: 4, name: presetName,
      nameField: { length: NAME_LEN, get: presetName, set: putName, send: (d) => M.panel(d), help: 'Letters, digits, space and signs. The unit keeps the name but has no display.' },
      sections: [{ key: 'osc', label: 'Oscillators and mixer' }, { key: 'filter', label: 'Filter and envelopes' }, { key: 'lfo', label: 'LFOs and modulation' }, { key: 'key', label: 'Keyboard' }, { key: 'arp', label: 'Arpeggiator' }, { key: 'seq', label: 'Sequencer' }],
      layout: layoutOf(presetParams), groupInfo,
      note: 'Changes are heard at once and are not stored: use Store to keep them.',
      request: () => M.askPanel(), match: (raw) => kindOf(raw) === TYPE.panel, decode: decodePreset,
      sendParam: sendPreset,
      sendAll: { label: 'Send to the unit', title: 'Send the whole preset to the panel (heard at once, not stored)', needs: 'sysex', memory: false, build: (d) => M.panel(d) },
      toSyx: (d) => M.panel(d),
      fromSyx: (msgs) => { const m = msgs.find(isPreset); return m ? decodePreset(m) : null; },
      receive: (raw, d, ctx) => {
        if (kindOf(raw) === TYPE.panel) return decodePreset(raw);
        if (oneOf(raw)) return hearOne(raw, d, ctx);
        return (raw[0] & 0xf0) === 0xb0 && (raw[0] & 15) === outChannel(ctx) ? hearControl(d, stateOf(ctx).fine, raw[1], raw[2]) : null;
      },
      actions: [
        { label: 'Init', title: 'Start from the unit\'s own plain preset (not sent until you change something or press Send)', run: (api) => api.setData(initPreset()) },
        { label: 'All notes off', title: 'Stop a note that hangs (controller 123)', sends: true, run: (api) => { api.send([[0xb0 | channelOf(api.ctx), 123, 0]]); return true; } },
        putBack,
      ],
      slots: {
        label: 'Presets', banks: range(PRESETS / BANK).map((b) => [b, `Bank ${b + 1}`]), count: () => BANK, slotLabel: (bank, i) => slotName(bank * BANK + i), name: presetName, autoNames: [0], note: () => 'Play needs Receive program changes on (Settings page).',
        needs: 'reply', recallNeeds: 'pc', storeNeeds: 'sysex',
        recall: (bank, i, ctx) => select(bank * BANK + i, ctx),
        fetch: async (api, bank, i) => { const n = bank * BANK + i, d = await readPreset(api, n); api.send(noPrograms(api.ctx) ? [M.panel(d)] : select(n, api.ctx)); return d; },
        fetchName: (api, bank, i) => readPreset(api, bank * BANK + i).then(presetName),
        store: (bank, i, _ctx, d) => M.preset(bank * BANK + i, d),
      },
      generator: true, toCommon, fromCommon,
    },
    {
      key: 'global', page: 'Settings', icon: '⚙', label: 'Settings', size: GSIZE, autoLoad: true, needs: 'reply', init: initSettings, params: settingParams, cols: 3, mainlib: false,
      layout: layoutOf(settingParams), note: 'Changes work at once and are stored.',
      request: () => M.askSettings(), match: isSettings, decode: decodeSettings,
      sendParam: (_p, _v, d) => M.settings(d),
      sendAll: { label: 'Send to the unit', title: 'Store all settings', needs: 'sysex', memory: true, build: (d) => M.settings(d) }, toSyx: (d) => M.settings(d),
      fromSyx: (msgs) => { const m = msgs.find(isSettings); return m ? decodeSettings(m) : null; },
      receive: (raw, d, ctx) => (isSettings(raw) ? decodeSettings(raw) : oneOf(raw) ? hearOne(raw, d, ctx) : null),
    },
  ],
  requests: [{ label: 'Panel', bytes: () => M.askPanel(), needs: 'reply' }, { label: 'Settings', bytes: () => M.askSettings(), needs: 'reply' }],
  fullDump: [
    ...range(PRESETS).map((n) => ({ label: `Preset ${slotName(n)}`, entry: `Bank ${1 + Math.floor(n / BANK)}`, group: 'Presets', bytes: () => M.askPreset(n), expect: 1, timeout: 2500, seconds: 0.4, accept: isSlot(n) })),
    { request: 'Settings', expect: 1, accept: isSettings },
  ],
};
export const internals = { ID, simulator, items, select, reply, kept, beforeWrite, sendPreset, stateOf, PRESETS };
export default def;
