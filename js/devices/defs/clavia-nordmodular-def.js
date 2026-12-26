// Clavia Nord Modular (1998, OS 3.03): what the keyboard / Rack and the Micro Modular share. The two definitions
// (clavia-nordmodular.js, clavia-micromodular.js) say how many slots, banks and sound engines there are.
// Bytes: clavia-nordmodular-data.js; the open unit: clavia-nordmodular-unit.js; pages: clavia-nordmodular-page.js;
// evidence and hand-over: docs/devices/clavia-nordmodular.md.
import * as D from './clavia-nordmodular-data.js';
import { Unit, unitFor } from './clavia-nordmodular-unit.js';
import { patchPage, controlsPage, patchFromFile, saveFile, openBank } from './clavia-nordmodular-page.js';
import { toCommon, fromCommon } from './clavia-nordmodular-translate.js';
import { simulator } from './clavia-nordmodular-sim.js';
import { noteName } from '../../core/music.js';
import { pickFiles } from '../../core/ui/dom.js';

const range = (n) => Array.from({ length: n }, (_, i) => i), P = D.PLACES, S = D.SETTINGS.length;
const NAME_HELP = 'Up to 16 characters: letters, digits and signs, no accents.', SLOTS = ['A', 'B', 'C', 'D'];
const clean = (t) => String(t).replace(/[^\x20-\x7e]/g, '').slice(0, 16);
const nameAt = (d, at) => { let s = ''; for (let i = 0; i < 16 && d[at + i]; i++) s += String.fromCharCode(d[at + i]); return s.trimEnd(); };
const withName = (d, at, t) => { const o = Uint8Array.from(d); clean(t).split('').concat(Array(16).fill('')).slice(0, 16).forEach((c, i) => { o[at + i] = c ? c.charCodeAt(0) : 0; }); return o; };
const onOff = [[0, 'Off'], [1, 'On']];

const patchParams = (micro) => {
  const p = (key, label, group, more) => ({ key, label, group, offset: P[key], ...more });
  return [
    p('voices', 'Number of voices', 'Voices', { min: 1, max: 32, help: 'The unit gives as many as the size of the patch allows.' }),
    p('retrigPoly', 'Voice retrigger, voices', 'Voices', { options: onOff, help: 'Restarts the envelopes of a voice that is taken over.' }), p('retrigCommon', 'Voice retrigger, common', 'Voices', { options: onOff, help: 'Restarts the envelopes of the common area with every note.' }),
    p('pedal', 'Pedal', 'Voices', { options: [[1, 'Sustain'], [0, 'On/Off switch']] }),
    p('bend', 'Bend range', 'Pitch', { min: 0, max: 24, unit: ' semitones' }), p('portaAuto', 'Portamento', 'Pitch', { options: [[0, 'Normal'], [1, 'Auto']], help: 'Auto: only between notes played legato.' }), p('portamento', 'Portamento time', 'Pitch', { min: 0, max: 127 }),
    ...(micro ? [] : [p('octave', 'Octave shift', 'Pitch', { options: [[0, '-2'], [1, '-1'], [2, '0'], [3, '+1'], [4, '+2']], help: 'Only for the unit\'s own keyboard.' })]),
    p('keyLow', 'Lowest note', 'Range', { min: 0, max: 127, format: noteName }), p('keyHigh', 'Highest note', 'Range', { min: 0, max: 127, format: noteName }), p('velLow', 'Lowest velocity', 'Range', { min: 0, max: 127 }), p('velHigh', 'Highest velocity', 'Range', { min: 0, max: 127 }),
  ];
};
const settingsParams = (m) => {
  const at = (k) => D.SETTINGS.findIndex(([x]) => x === k), p = (key, label, group, more) => ({ key, label, group, offset: at(key), section: 'unit', ...more });
  const signed = (o) => ({ get: (d) => (d[o] << 24) >> 24, set: (d, v) => { d[o] = v & 255; } });
  const list = [
    p('clock', 'Clock', 'Clock', { options: [[1, 'Internal'], [0, 'External']] }), p('bpm', 'Tempo', 'Clock', { min: 31, max: 240, unit: ' BPM' }), p('sync', 'Global sync', 'Clock', { min: 0, max: 31, format: (v) => `${v + 1} quarter note${v ? 's' : ''}` }),
    p('tune', 'Master tune', 'Sound', { ...signed(at('tune')), min: -100, max: 100, format: (v) => `${v > 0 ? '+' : ''}${v} cents` }),
    p('velLow', 'Lowest velocity', 'Keyboard', { min: 0, max: 127, help: 'What your keyboard sends for the softest touch.' }), p('velHigh', 'Highest velocity', 'Keyboard', { min: 0, max: 127, help: 'What your keyboard sends for the hardest touch.' }),
    m.micro ? null : p('keyboard', 'Notes play', 'Keyboard', { options: [[0, 'Active slot'], [1, 'Selected slots']] }), m.micro ? null : p('local', 'Local', 'Keyboard', { options: onOff }), m.micro ? null : p('pedal', 'Pedal polarity', 'Keyboard', { options: [[0, 'Normal'], [1, 'Inverted']] }),
    p('knobs', 'Knobs', 'Panel', { options: [[0, 'Immediate'], [1, 'Hook']], help: 'Hook: a knob acts once it passes the stored value.' }), p('leds', 'MIDI lights', 'Panel', { options: onOff, help: 'The lights show MIDI that arrives.' }),
    p('pcReceive', 'Receive program change', 'Program change', { options: onOff }), p('pcSend', 'Send program change', 'Program change', { options: onOff }),
    ...range(m.slots).map((i) => ({ key: `channel${i}`, label: 'Channel', group: m.slots > 1 ? `Slot ${SLOTS[i]}` : 'MIDI', section: m.slots > 1 ? `slot${i}` : 'unit', offset: S + 16 + i, options: [...range(16).map((c) => [c, String(c + 1)]), [16, 'Off']] })),
  ].filter(Boolean);
  return list;
};

/** model: { id, name, slots, banks, engines, micro } */
export function makeDef(model) {
  const { name: NAME } = model, place = (b, i) => (model.banks > 1 ? `${b + 1}:${i + 1}` : String(i + 1)), state = { at: 0 }, spare = model.slots - 1;
  const mine = (ctx) => unitFor(ctx), later = (fn) => { setTimeout(fn, 0); return null; };
  // the open unit sends by itself (null: nothing more to send); without one the whole patch or all settings go out
  const editPatch = (d, ctx) => { const u = mine(ctx); if (!u) return D.upload(0, D.unpack(d)); u.fromEditor(d); return null; };
  const editSettings = (d, ctx) => { const u = mine(ctx); if (!u) return D.writeSettings(d, model.slots); u.saveSettings(d); return null; };
  let dump = null; // the memory a complete dump reads now: { unit, id, part }

  const patch = {
    key: 'patch', page: 'Patch settings', icon: '◆', label: 'Patch', init: () => D.pack(D.emptyPatch()), params: patchParams(model.micro), cols: 3,
    name: (d) => nameAt(d, 0), nameField: { length: 16, get: (d) => nameAt(d, 0), set: (d, t) => withName(d, 0, t), help: NAME_HELP, send: editPatch },
    ...(model.slots > 1 ? { target: { label: 'Slot', title: 'The slot the pages show', options: () => SLOTS.slice(0, model.slots).map((l, i) => [i, l]), value: () => state.unit?.at ?? 0, set: (v) => { state.unit?.choose(Number(v)).catch((e) => state.unit.g.error(e, 'Reading the slot')); } } } : {}),
    needs: 'reply', fetch: async (api) => { const u = Unit.of(api.g, model); state.unit = u; u.slot.live = true; return D.pack(await u.read()); }, decode: (d) => d, autoLoad: true,
    sendParam: (_p, _v, d, ctx) => editPatch(d, ctx),
    sendAll: { label: 'Send to the slot', build: (d, ctx) => { const u = mine(ctx); return u ? later(() => u.load(D.unpack(d)).catch((e) => u.g.error(e, 'Sending the patch'))) : D.upload(0, D.unpack(d)); } },
    toSyx: (d) => D.upload(0, D.unpack(d)), fromSyx: (msgs) => { const p = D.patchesIn(msgs)[0]?.patch; return p ? D.pack(p) : null; },
    note: 'Changes are heard at once in the selected slot. The modules and cables are on the Patch page.',
    actions: [
      { label: 'Open .pch…', title: 'Open a patch file', run: async (api) => { const [f] = await pickFiles('.pch,.syx') || []; if (f) await Unit.of(api.g, model).load(await patchFromFile(f)); } },
      { label: 'Save .pch…', title: 'Save as a patch file', run: async (api) => saveFile(D.unpack(api.data)) },
      { label: 'Open bank…', title: 'Store a saved bank in the unit: a .pchList with its .pch files', needs: 'reply', run: async (api) => openBank(Unit.of(api.g, model)) },
    ],
    slots: {
      label: 'Patches', banks: range(model.banks).map((b) => [b, model.banks > 1 ? `Bank ${b + 1}` : 'Memory']), count: 99, slotLabel: place, needs: 'reply', name: (d) => nameAt(d, 0), namesOnOpen: true, autoNames: [0],
      scanBank: (api, b, onName, stop) => Unit.of(api.g, model).names(b, onName, stop),
      fetch: async (api, b, i) => { const p = await Unit.of(api.g, model).stored(b, i); if (!p) throw new Error(`${place(b, i)} is empty.`); return D.pack(p); },
      store: (b, i, ctx, d) => { const u = mine(ctx); return u ? later(() => u.keep(D.unpack(d), b, i).catch((e) => u.g.error(e, 'Store'))) : [...D.upload(0, D.unpack(d)), D.ask.store(0, b, i)]; },
      play: async (api, b, i) => { if (!await Unit.of(api.g, model).recall(b, i)) api.toast(`${place(b, i)} is empty.`, 'warn'); },
      note: () => 'Play loads a patch into the selected slot.',
    },
    toCommon, fromCommon,
  };
  const settings = {
    key: 'settings', page: 'Settings', icon: '⚙', label: 'Settings', size: D.SETTINGS_SIZE, cols: 3, params: settingsParams(model), mainlib: false, needs: 'reply',
    init: () => { const d = new Uint8Array(D.SETTINGS_SIZE); d.set([1, 0, 1, 127, 120, 1, 0, 0, 3, 0, 1, 1]); d.set([0, 1, 2, 3].map((i) => (i < model.slots ? i : 16)), S + 16); return d; },
    ...(model.slots > 1 ? { sections: [{ key: 'unit', label: 'Unit' }, ...range(model.slots).map((i) => ({ key: `slot${i}`, label: `Slot ${SLOTS[i]}` }))], multi: { page: 'MIDI channels', label: 'Slots', count: model.slots, section: (i) => `slot${i}`, partLabel: (i) => `Slot ${SLOTS[i]}`, on: (i, d) => d[S + 16 + i] < 16, columns: [{ label: 'Channel', params: ['Channel'], role: 'channel' }] } } : {}),
    name: (d) => nameAt(d, S), nameField: { length: 16, label: 'Name of the unit', get: (d) => nameAt(d, S), set: (d, t) => withName(d, S, t), help: NAME_HELP, send: editSettings },
    fetch: (api) => Unit.of(api.g, model).settings(), sendParam: (_p, _v, d, ctx) => editSettings(d, ctx),
    sendAll: { label: 'Send all', build: editSettings },
    toSyx: (d) => D.writeSettings(d, model.slots), fromSyx: (msgs) => { const m = msgs.find(D.isSettings); return m ? D.readSettings(m) : null; },
    note: model.micro ? 'The unit keeps these by itself.' : 'Changes work at once. To keep them after power off, press SHIFT and STORE on the unit.',
  };

  // ---- complete dump. A stored patch is read through the last slot: ask whether it is there (its
  // name), load it, then ask for its parts one by one. An empty memory ends its step. The recorded parts become an upload and a store, which can go back to the unit
  const dumpStep = (b, i) => ({
    label: `Patch ${place(b, i)}`, entry: model.banks > 1 ? `Patches bank ${b + 1}` : 'Patches', timeout: 4000, silentOk: true, seconds: 0.6, place: [b, i],
    bytes: (ctx) => { const u = mine(ctx); u?.hush(); dump = { u, id: null, part: 0, b, i, there: false }; return D.ask.names(b, i); },
    end: (raw) => D.isAck(raw) && (raw[5] === 0x0d || (raw[5] === 0x13 && !!dump && !dump.there && !D.firstName(raw, b, i))),
    accept: (raw) => {
      if (!dump) return false; const send = (m) => { dump.u?.slots[spare].io.send(m); };
      if (!dump.there) { if (D.isAck(raw) && raw[5] === 0x13) { dump.there = true; send(D.ask.load(spare, b, i)); } return false; }
      if (D.slotOf(raw) !== spare) return false; const next = () => send(D.askPart(spare, dump.id, D.PARTS[dump.part]));
      if (dump.id == null) { if (D.isAck(raw) && raw[5] === 0x38) { dump.id = raw[4]; dump.u?.hush(); next(); } return false; }
      if (!D.isPacket(raw)) return false; if (D.commandOf(raw) & 2 && ++dump.part < D.PARTS.length) next(); return true;
    },
    expect: () => dump?.part >= D.PARTS.length,
  });
  const fullDump = [{ label: 'Settings', expect: 1, timeout: 3000, seconds: 0.3, bytes: () => D.ask.settings(), accept: D.isSettings }, ...range(model.banks).flatMap((b) => range(99).map((i) => dumpStep(b, i)))];

  return {
    simulate: () => simulator({ slots: model.slots, banks: model.banks, engines: model.engines }), deviceId: false, identity: false, sysex: { manufacturer: [0x33], model: 6 }, minGap: 0,
    unitSetup: model.setup,
    recognise: (raw) => D.isPacket(raw), isOwn: D.isOurs, isRequest: (raw) => D.isOurs(raw) && D.commandOf(raw) === 0x17 && ![0x0b, 0x0c].includes(raw[5]),
    describe: (raw) => {
      if (!D.isOurs(raw)) return null; const c = D.commandOf(raw), slot = model.slots > 1 ? ` slot ${SLOTS[D.slotOf(raw)]}` : '';
      if (D.isPacket(raw)) return D.isSettings(raw) ? `${NAME} settings` : `${NAME} patch data${slot}`; if (c === 0x17) return raw[4] === 0x41 && raw[5] === 0x0b ? `${NAME} store ${place(raw[7], raw[8])}` : `${NAME} edit or request${slot}`;
      return { 0x13: `${NAME} value${slot}`, 0x16: `${NAME} answer${slot}`, 0x14: `${NAME} news${slot}` }[c] || NAME;
    },
    libraryItems: (msgs) => {
      const out = [], at = msgs.find(D.isSettings); if (at) out.push({ key: 'settings', label: 'Settings', name: nameAt(D.readSettings(at), S), object: 'settings', data: D.readSettings(at), msgs: [D.writeSettings(D.readSettings(at), model.slots)] });
      const rest = msgs.filter((m) => !D.isSettings(m)); D.patchesIn(rest).forEach(({ patch: p, msgs: own }, n) => {
        const st = rest[rest.indexOf(own.at(-1)) + 1], kept = st && D.commandOf(st) === 0x17 && st[4] === 0x41 && st[5] === 0x0b ? st : null, slot = Math.min(spare, D.slotOf(own[0]));
        out.push({ key: String(n), label: kept ? `Patch ${place(kept[7], kept[8])}` : 'Patch', name: p.name, object: 'patch', data: D.pack(p), msgs: [...D.upload(slot, p), ...(kept ? [D.ask.store(slot, kept[7], kept[8])] : [])] });
      }); return out;
    },
    sendItems: true, // the parts of a patch as the unit sends them cannot go back; its items hold a whole upload
    skipOnSend: (raw) => (D.isReply(raw) ? 'loose parts of a patch' : D.isAck(raw) || (D.isOurs(raw) && [0x13, 0x14].includes(D.commandOf(raw))) ? 'answers' : D.isOurs(raw) && D.commandOf(raw) === 0x17 && !(raw[4] === 0x41 && raw[5] === 0x0b) ? 'requests' : null),
    awaitOnSend: (raw, ctx) => { if (!D.isOurs(raw)) return null; mine(ctx)?.touched(D.slotOf(raw)); return { answer: (r) => D.isAck(r) || D.isError(r), ok: D.isAck, timeout: 8000 }; },
    sendQuestion: (msgs) => { const n = msgs.filter((m) => D.isOurs(m) && D.commandOf(m) === 0x17 && m[4] === 0x41 && m[5] === 0x0b).length; return n ? { title: 'Store', text: `This replaces ${n} patch${n > 1 ? 'es' : ''} in the unit's memory.${model.slots > 1 ? ' Memory Protect must be off.' : ''}`, ok: 'Store' } : null; },
    fullDump,
    afterFullDump: async ({ results, ctx }) => {
      for (const r of results) {
        if (!r.messages?.length) continue; if (!r.step?.place) { r.messages = r.messages.filter(D.isSettings).map((m) => Uint8Array.from(D.writeSettings(D.readSettings(m), model.slots))); r.count = r.messages.length; continue; }
        const p = D.patchesIn(r.messages)[0]?.patch; if (!p) { r.messages = []; r.count = 0; continue; }
        D.sweep(p); r.messages = [...D.upload(spare, p), D.ask.store(spare, ...r.step.place)].map((m) => Uint8Array.from(m)); r.count = r.messages.length;
      }
      dump = null; const u = mine(ctx); if (u) await u.putBack();
    },
    // the last slot is known from the start: stored patches are read through it, and it gets its own back
    connectTasks: [{ label: 'Getting ready', run: async (api) => { const u = state.unit = Unit.of(api.g, model), s = u.slots[spare]; if (!s.known) await s.read(); } }],
    pages: [
      { key: 'modules', first: true, label: 'Patch', icon: '⌗', quietTitle: true, view: (root, g) => { state.unit = Unit.of(g, model); return patchPage(root, g, model); } },
      { key: 'knobs', first: true, label: 'Knobs and morphs', icon: '◉', view: (root, g) => { state.unit = Unit.of(g, model); return controlsPage(root, g, model); } },
    ],
    objects: [patch, settings], requests: [{ label: 'Settings', bytes: () => D.ask.settings(), needs: 'reply' }],
    coverage: model.coverage,
    _test: { model, state },
  };
}
