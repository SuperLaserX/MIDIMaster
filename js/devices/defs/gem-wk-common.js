// Generalmusic WK6 / WK8 LE and PS2600 (docs/devices/gem-wk8.md): arranger workstations on the board and system of the Equinox, with the same
// sounds and dump protocol (gem-equinox-protocol.js; byte 4 of a dump is 00 here). Read from their OS and checked by running it in an
// emulator (tools/gem/mios_board.mjs, tests/gem-wk8-emu.test.js), not on hardware. gem-wk8.js and gem-ps2600.js are the two definitions.
//
// The unit takes a dump as it comes in: nothing is pressed. A dump of sounds or performances first clears every bank it holds something for,
// so one object is stored by sending its whole bank. Performance settings and global ones also travel one by one.

import { toast } from '../../core/ui/dom.js';
import { charRange } from '../generic/namefield.js';
import { chan, describeMessage, dumpStep, readKind, takeWave, three } from './gem-dump-io.js';
import * as X from './gem-equinox-protocol.js';
import * as S from './gem-equinox-sound.js';
import { CURVE_GROUPS, ENV_GROUPS, LAYER_CARDS, OSC_CARDS, envelopeSpec, nameAt } from './gem-sound-params.js';
import * as P from './gem-wk-params.js';
import * as T from './gem-wk-translate.js';

const upTo = (n) => Array.from({ length: n }, (_, i) => i);
const opts = (ctx) => ({ ...chan(ctx), version: 0 });
const STYLES = 8, STYLE_COUNT = 224; // the slots after the eight banks: one performance a style
const refuse = (text) => { toast(text, 'warn', 8000); return []; };
const live = (o, ctx) => X.setLive(o.object, o.track, o.field, o.bytes, chan(ctx));

/** The names of a "directory" answer: F0 2F 5n 41 00 10|30 seq, then 16 bytes each: kind, bank, program, name 10, three more. */
export function parseDirectory(m) {
  if (m[0] !== 0xf0 || m[1] !== X.MAKER || (m[2] & 0xf0) !== 0x50 || m[3] !== 0x41) return null;
  const out = [];
  for (let i = 7; i + 16 <= m.length - 2; i += 16) if (m[i]) out.push({ type: m[i], bank: m[i + 1], program: m[i + 2], name: String.fromCharCode(...m.slice(i + 3, i + 13)).replace(/\0.*$/s, '').trim() });
  return out;
}

/** The PS2600 numbers its user sounds 16 too high in what it sends (dumps and names; not in what it takes). The right place is in the sound itself. */
export function placeSounds(files, shift) {
  const at = (bank, i) => bank * 128 + i;
  if (!shift || files.some((f) => at(f.bank, f.program) === at(f.content[4], f.content[5]))) return files;
  return files.map((f) => ({ f, to: at(f.bank, f.program) - shift })).filter(({ f, to }) => to >= 0 && to < 2048 && f.content.length).map(({ f, to }) => ({ type: f.type, bank: to >> 7, program: to & 127, content: f.content }));
}

/** The definition of one unit. word: what it calls a performance; real / style: the two kinds on its Midi Dump page; pads, bassFollow, outs (the separate audio outputs), polarity (of the footswitches): what only one of them has or takes;
 *  soundShift: see placeSounds; also the last places of a bank, which that unit then cannot send. */
export function wkUnit({ model, word, real, style, pads, bassFollow, outs, polarity, soundShift = 0, coverage }) {
  const lower = word.toLowerCase();
  const KINDS = [[0, 'Setup', 'Setup', 3], [1, 'Sound', 'User sounds', 60], [2, real, `User ${lower}s`, 40], [3, style, `User style ${lower}s`, 60], [4, 'User Style', 'User styles', 60], [5, 'Song', 'Songs', 60]].map(([type, name, label, seconds]) => ({ type, name, label, seconds }));
  const kindOf = (type) => KINDS.find((k) => k.type === type)?.name ?? 'Data';

  // ---------------------------------------------------------------- what the unit was read to hold, for this session: files by bank * 128 + program
  const states = new WeakMap();
  const stateOf = (ctx) => { const key = ctx?.data || states; if (!states.has(key)) states.set(key, { sounds: null, performances: null, styles: null }); return states.get(key); };
  const at = (bank, i) => bank * 128 + i, byPlace = (files) => new Map(files.map((f) => [at(f.bank, f.program), f]));
  const load = async (api, key, type) => { const files = await readKind(api, type, model); return (stateOf(api.ctx)[key] = byPlace(type === 1 ? placeSounds(files, soundShift) : files)); };
  const send = (type, files, ctx) => (files.length ? X.buildDump(type, files, kindOf(type), opts(ctx)) : []);
  const readDumps = (msgs) => X.readDumps(msgs).map((d) => (d.type === 1 ? { ...d, files: placeSounds(d.files, soundShift) } : d));
  const inBank = (map, bank) => [...map.values()].filter((f) => f.bank === bank).sort((a, b) => a.program - b.program);

  // ---------------------------------------------------------------- sounds
  const LOST = soundShift ? ` The ${model} cannot send user sounds ${129 - soundShift} to 128 of a bank, and a store deletes them.` : '';
  /** The editor's bytes of a sound file; null for a drum kit or another kind. */
  const readSound = (f) => { try { if (f.content.length > P.SOUND || f.content[0x10] === S.SIGN.kit) return null; S.parseSound(f.content); return P.part.joinSound([], f.content); } catch { return null; } };
  const soundsOf = (map) => new Map([...map].map(([k, f]) => [k, readSound(f)]).filter(([, d]) => d));
  const loadSounds = (api) => load(api, 'sounds', 1);
  const NAME = (length) => ({ length, chars: charRange(32, 126), help: `Letters, digits and signs, up to ${length}` });
  const sound = {
    key: 'sound', page: 'Sound', icon: '◆', label: 'Sound', size: P.SOUND, init: P.initSound, params: P.part.params(), cols: 3, notLive: true,
    name: P.soundName, setName: P.nameSound, sections: P.SOUND_SECTIONS, nameField: { ...NAME(10), get: P.soundName, set: P.nameSound },
    groupInfo: Object.fromEntries(ENV_GROUPS.map((g) => [g, { envelope: envelopeSpec }])),
    layout: [...LAYER_CARDS, ...OSC_CARDS, ...ENV_GROUPS, ...CURVE_GROUPS.filter((g) => !OSC_CARDS.includes(g))].map((group) => ({ group })),
    note: 'You hear changes after Store.',
    actions: [
      { label: 'Init', title: 'A plain sound to start from. Give it a wave before you store it', run: async (api) => api.setData(P.initSound()) },
      { label: 'Take wave…', title: 'Gives an oscillator the wave of a user sound of the unit', run: async (api) => takeWave(api, { model, part: P.part, known: soundsOf(stateOf(api.ctx).sounds ?? await loadSounds(api)), soundName: P.soundName, nameAt }) },
    ],
    toSyx: (d, ctx) => send(1, [P.placeSound(d, d[4], d[5])], ctx), fromSyx: (msgs) => dumpsIn(msgs).filter((d) => d.type === 1).flatMap((d) => d.files).map(readSound).find(Boolean) ?? null,
    slots: {
      label: 'User sounds', banks: P.BANK_LIST, count: 128 - soundShift, slotLabel: (_b, i) => three(i), name: P.soundName, namesOnOpen: false,
      scanBank: async (api, bank, onName) => { const m = await loadSounds(api); for (const i of upTo(128 - soundShift)) { const f = m.get(at(bank, i)); onName(i, f ? P.soundName(Uint8Array.from(f.content)) : ''); } },
      scanNote: () => `The ${model} sends all its user sounds together.`,
      fetch: async (api, b, i) => {
        const f = (stateOf(api.ctx).sounds ?? await loadSounds(api)).get(at(b, i)); if (!f) throw new Error(`Bank ${b + 1} ${three(i)} holds no user sound.`);
        const d = readSound(f); if (!d) throw new Error('This is a drum kit. The editor cannot show it.'); return d;
      },
      store: (b, i, ctx, d) => {
        const m = stateOf(ctx).sounds;
        if (!P.part.hasWaves(d)) return refuse('This sound has no wave. Click Take wave first.');
        if (!m) return refuse('Read the names first. A store replaces the whole bank.');
        const f = P.placeSound(d, b, i); m.set(at(b, i), f); return send(1, inBank(m, b), ctx);
      },
      storeQuestion: (b, i, ctx) => {
        const m = stateOf(ctx).sounds; if (!m) return 'Read the names first. Nothing is sent.';
        const n = inBank(m, b).filter((f) => f.program !== i).length, was = m.get(at(b, i));
        return `Store this sound in bank ${b + 1}, ${three(i)}${was ? ` (${P.soundName(Uint8Array.from(was.content))})` : ''}? The ${model} replaces user bank ${b + 1} with this sound and the ${n} other${n === 1 ? '' : 's'} read before.${LOST}`;
      },
      note: `A user sound takes the place of the ${model}'s own sound with the same bank and number.${LOST}`,
    },
    toCommon: T.soundToCommon, fromCommon: T.soundFromCommon,
  };

  // ---------------------------------------------------------------- performances: eight banks of eight, and one for each style
  const isPerformance = (f) => f.content.length === P.PERFORMANCE;
  const kept = (b) => (b === STYLES ? ['styles', 3] : ['performances', 2]);
  const place = (b, i) => (b === STYLES ? { bank: i, program: 0 } : { bank: b, program: i });
  const slotName = (b, i) => (b === STYLES ? `Style ${three(i)}` : `bank ${b + 1}, ${i + 1}`);
  const readNames = {
    label: 'Read sound names', title: 'Reads the names of all sounds for the Program lists', run: async (api) => {
      const got = [];
      try { await api.g.client.request(Uint8Array.from([0xf0, X.MAKER, 0x50 | chan(api.ctx).channel, X.STEP.directory, 1, 0, 1, 0, 0, 0xf7]), { collect: (_m, raw) => { const l = parseDirectory(Array.from(raw)); if (l) got.push(...l.filter((e) => e.type === 1).map((e) => ({ name: e.name, to: at(e.bank, e.program) - soundShift }))); return !!l; }, complete: () => false, quiet: 1500, timeout: 5000 }); } catch (e) { if (!got.length) throw e; }
      (api.ctx.names ??= {}).unit = new Map(got.filter((e) => e.to >= 0 && e.to < 2048).map((e) => [`${e.to >> 7}:${e.to & 127}`, e.name]));
      toast(`${api.ctx.names.unit.size} sound names read.`, 'info'); api.setData(Uint8Array.from(api.data));
    } };
  const track = (n) => P.TRACK + n * P.TRACK_SIZE;
  const performance = {
    key: 'performance', page: word, icon: '▤', label: word, size: P.PERFORMANCE, init: P.initPerformance, params: P.performanceParams({ pads, outs }), cols: 3, namesFrom: ['sound'],
    name: P.performanceName, setName: P.namePerformance, nameField: { ...NAME(P.NAME_LENGTH), get: P.performanceName, set: P.namePerformance },
    sections: [...upTo(P.TRACKS).map((n) => ({ key: P.trackSection(n), label: `Track ${n + 1}` })), { key: 'effects', label: 'Effects' }, { key: 'pedals', label: pads ? 'Pedals and pads' : 'Pedals' }],
    layout: [...P.TRACK_GROUPS, ...P.FX_GROUPS, 'Play mode', 'Style', 'Pedals', ...(pads ? upTo(4).map((i) => `Pad ${i + 1}`) : [])].map((group) => ({ group })),
    groupInfo: { 'MIDI in filters': { note: 'What the track does not take from MIDI IN.' }, 'MIDI out filters': { note: 'What the track does not send to MIDI OUT.' } },
    sendParam: (p, _v, d, ctx) => { const o = P.liveOf(p, d); return o && !(soundShift && o.object === 0x15) ? live(o, ctx) : []; }, // the shifted numbers hold for a track's sound too: it would play another one
    multi: {
      page: 'MIDI channels', label: 'Tracks', count: P.TRACKS, section: P.trackSection, partLabel: (n, d) => `${n + 1} ${(d && P.nameOnTrack(d, n)) || `Track ${n + 1}`}`, on: (n, d) => (d[track(n) + 0x16] & 2) > 0,
      channels: upTo(16).map((c) => [c + 1, String(c + 1)]),
      columns: [{ label: 'Bank', params: ['Bank'], role: 'bank' }, { label: 'Program', params: ['Program'], role: 'patch' }, { label: 'In port', params: ['In port'] }, { label: 'Channel', params: ['In channel'], role: 'channel' },
        { label: 'Volume', params: ['Volume'] }, { label: 'Pan', params: ['Pan'] }, { label: 'Transpose', params: ['Transpose'] }],
      note: 'Each track has its own port and channel. If Midi lock is On (Global page), the unit uses the channels on that page.',
    },
    note: `Select the same ${lower} on the ${model} to hear changes at once. You hear ${soundShift ? 'Bank, Program, ' : ''}Style, Play mode, velocity range, Touch sens., Modulation and ${pads ? 'the pedals and pads' : 'the pedals'} after Store.`,
    actions: [{ label: 'Init', title: 'Tracks 1 to 16 on channels 1 to 16', run: async (api) => api.setData(P.initPerformance()) }, readNames],
    toSyx: (d, ctx) => send(2, [{ bank: 0, program: 0, content: Array.from(d) }], ctx), fromSyx: (msgs) => { const f = dumpsIn(msgs).filter((d) => d.type === 2 || d.type === 3).flatMap((d) => d.files).find(isPerformance); return f ? Uint8Array.from(f.content) : null; },
    slots: {
      label: `User ${lower}s`, banks: [...upTo(8).map((b) => [b, `Bank ${b + 1}`]), [STYLES, `Style ${lower}s`]], count: (b) => (b === STYLES ? STYLE_COUNT : 8), slotLabel: (b, i) => (b === STYLES ? `Style ${three(i)}` : String(i + 1)), name: P.performanceName, namesOnOpen: false,
      scanBank: async (api, b, onName) => { const m = await load(api, ...kept(b)); for (const i of upTo(b === STYLES ? STYLE_COUNT : 8)) { const p = place(b, i), f = m.get(at(p.bank, p.program)); onName(i, f && isPerformance(f) ? P.performanceName(Uint8Array.from(f.content)) : ''); } },
      fetch: async (api, b, i) => { const m = await load(api, ...kept(b)), p = place(b, i), f = m.get(at(p.bank, p.program)); if (!f || !isPerformance(f)) throw new Error(`${slotName(b, i)[0].toUpperCase()}${slotName(b, i).slice(1)} holds no user ${lower}.`); return Uint8Array.from(f.content); },
      store: (b, i, ctx, d) => {
        const [key, type] = kept(b), m = stateOf(ctx)[key], p = place(b, i), f = { ...p, content: Array.from(d) };
        if (b === STYLES) { m?.set(at(p.bank, p.program), f); return send(type, [f], ctx); } // each style is a bank of its own: no other one is cleared
        if (!m) return refuse('Read the names first. A store replaces the whole bank.');
        m.set(at(p.bank, p.program), f); return send(type, inBank(m, b), ctx);
      },
      storeQuestion: (b, i, ctx) => {
        if (b === STYLES) return `Store this ${lower} for ${slotName(b, i)}? This replaces the one in that slot.`;
        const m = stateOf(ctx).performances; if (!m) return 'Read the names first. Nothing is sent.';
        const n = inBank(m, b).filter((f) => f.program !== i).length; return `Store this ${lower} in ${slotName(b, i)}? The ${model} replaces user bank ${b + 1} with this one and the ${n} other${n === 1 ? '' : 's'} read before.`;
      },
      note: `An empty slot plays the ${model}'s own ${lower}. To edit that one here, store it on the ${model} first.`,
    },
    toCommon: T.performanceToCommon, fromCommon: T.performanceFromCommon,
  };

  // ---------------------------------------------------------------- global settings
  const global = {
    key: 'global', page: 'Global', icon: '⚙', label: 'Global settings', size: P.GLOBAL, init: P.initGlobal, params: P.globalParams({ bassFollow, outs, polarity }), sections: P.GLOBAL_SECTIONS, cols: 3, mainlib: false, autoLoad: true,
    fetch: async (api) => {
      const o = chan(api.ctx), d = P.initGlobal();
      for (const [object, t, field, offset, count, bias] of P.GLOBAL_READS) {
        const m = await api.request(X.askLive(object, t, field, count, o), (raw) => { const a = X.parseLive(raw); return a?.object === object && a.track === t && a.field === field; }, (raw) => X.parseLive(raw, bias)); d.set(m.data.slice(0, count), offset);
      }
      return d;
    },
    sendParam: (p, _v, d, ctx) => { const o = P.globalPlace(p.offset); return o ? live({ ...o, bytes: [d[p.offset]] }, ctx) : []; },
    note: 'The unit takes each change at once.',
  };

  // ---------------------------------------------------------------- dumps
  const dumpsIn = (msgs) => { try { return readDumps(msgs); } catch { return []; } };
  const headers = (msgs) => msgs.filter((m) => X.parseMessage(Array.from(m))?.step === X.STEP.header).length;
  const banksOf = (d) => [...new Set(d.files.map((f) => f.bank + 1))].sort((a, b) => a - b).join(', ');
  const REPLACES = { 0: () => 'the setup: MIDI, inputs, arranger and SysEx number', 1: (d) => `all user sounds in bank ${banksOf(d)}`, 2: (d) => `all user ${lower}s in bank ${banksOf(d)}`, 3: () => `the ${lower}s of the same styles`, 4: () => 'user styles', 5: () => 'songs' };

  return {
    coverage, sysex: { manufacturer: [X.MAKER], deviceIdDefault: 0 }, identity: false, minGap: 20,
    unitSetup: [
      { name: 'System Exclusive', value: 'On', where: 'On the Edit Midi page, select General set.', need: 'everything this editor reads and sends.', required: true, more: `If it is Off, the ${model} ignores all messages.` },
      { name: 'SysExc Device ID', value: 'The device ID set here', where: 'On the same page', need: 'everything this editor reads and sends.', required: true, more: 'The unit has two sets of 1 to 16. The first set is for MIDI port 1.' },
    ],
    isOwn: (raw) => raw[0] === 0xf0 && raw[1] === X.MAKER, isRequest: (raw) => X.parseMessage(Array.from(raw))?.step === X.STEP.request,
    recognise: (raw) => { const m = X.parseMessage(Array.from(raw)); return !!m && raw[4] === 0 && (m.step === X.STEP.header || m.step === X.STEP.packet); },
    speedTest: { only: true, read: { probe: { label: 'a global setting', bytes: (ctx) => X.askLive(10, 0, 0, 1, chan(ctx)), match: (raw) => X.parseLive(raw)?.object === 10 }, dump: 'global' } },
    simulate: () => demoUnit({ kindOf, soundShift }),
    describe: (raw) => describeMessage(raw, model, kindOf),
    libraryItems: (msgs, ctx) => {
      let dumps; try { dumps = readDumps(msgs); } catch { return msgs.map((m, i) => ({ key: String(i), label: `Message ${i + 1}`, name: '', msgs: [m] })); }
      return dumps.flatMap((d, n) => {
        const items = d.type === 1 ? d.files.map((f) => [f, readSound(f), 'sound', `Bank ${f.bank + 1} ${three(f.program)}`, P.soundName]) : d.type === 2 || d.type === 3 ? d.files.map((f) => [f, isPerformance(f) ? Uint8Array.from(f.content) : null, 'performance', d.type === 3 ? `Style ${three(f.bank)}` : `Bank ${f.bank + 1}-${f.program + 1}`, P.performanceName]) : [];
        if (!items.length) return [{ key: String(n), label: `${kindOf(d.type)} (${d.count})`, name: '', msgs: d.msgs }];
        return items.map(([f, data, object, label, name]) => ({ key: `${n}:${f.bank}:${f.program}`, label, name: name(data ?? Uint8Array.from(f.content)), ...(data ? { object, data } : {}), msgs: send(d.type, [f], ctx) }));
      });
    },
    tidySend: (msgs, ctx) => {
      if (headers(msgs) && dumpsIn(msgs).length !== headers(msgs)) return refuse('This dump is damaged or cut short. Nothing was sent.');
      if (headers(msgs) > 1) return refuse(`The ${model} takes one kind of data at a time. Send the parts one by one.`);
      const [d] = dumpsIn(msgs), as = X.readDumps(d ? msgs : [])[0]; // a dump of sounds as the PS2600 sent it goes back with the right numbers
      if (d?.type === 1 && as.files !== d.files && soundShift && d.files.some((f, i) => f.program !== as.files[i].program)) return send(1, d.files, ctx);
      return msgs.map((m) => (X.parseMessage(Array.from(m)) ? X.rechannel(Array.from(m), chan(ctx).channel) : m));
    },
    sendQuestion: (msgs) => {
      const [d, more] = dumpsIn(msgs); if (!d || more) return null;
      return { title: `Send to the ${model}`, text: `This replaces ${REPLACES[d.type]?.(d) ?? 'data'}.${[1, 2].includes(d.type) ? ' The unit also deletes what is in these banks and not in this dump.' : ''}`, ok: 'Send' };
    },
    fullDump: KINDS.map((k) => dumpStep(k, k.label, k.seconds)), requests: KINDS.map((k) => ({ label: k.label, bytes: (ctx) => X.requestDump(k.type, chan(ctx)) })),
    objects: [sound, performance, global],
  };
}

// ------------------------------------------------------------------ demo mode: sounds and performances of our own
function demoUnit({ kindOf, soundShift }) {
  const sent = (f) => { const to = f.bank * 128 + f.program + soundShift; return { ...f, bank: to >> 7, program: to & 127 }; };
  const held = new Map(), g = P.initGlobal();
  const put = (type, files) => { const m = held.get(type) ?? new Map(), banks = new Set(files.map((f) => f.bank)); if (type) for (const [k, f] of [...m]) if (banks.has(f.bank)) m.delete(k); for (const f of files) m.set(f.bank * 128 + f.program, f); held.set(type, m); };
  const make = (name, i, change) => {
    const d = P.initSound();
    P.part.editSound(d, (s) => { const e = s.layers[0].elements[0]; e.zones = [[0x7f, 0]]; e.data = [0, 1, 2, 3, 4, 5, 6, 7]; [...'DEMO WAVE'].forEach((c, k) => { e.settings[2 + k] = c.charCodeAt(0); }); change?.(s, e); });
    return P.placeSound(P.nameSound(d, name), 0, i);
  };
  put(1, [make('Demo Keys', 0, (_s, e) => { e.envelopes.ampOn = { steps: [{ time: 0, level: 100 }, { time: 80, level: 30 }], loop: 0 }; }), make('Demo Pad', 1, (_s, e) => { S.setField(e, 'filter.type', 1); S.setField(e, 'filter.cutoff', 90); e.envelopes.ampOn = { steps: [{ time: 70, level: 100 }], loop: 0 }; }),
    make('Demo Duo', 2, (s, e) => { s.layers[0].head[3] = 5; const two = structuredClone(e); S.setField(two, 'wave.fine', 6); s.layers[0].elements.push(two); })]);
  const perf = (name, bank, program) => { const d = P.initPerformance(); P.namePerformance(d, name); for (const n of upTo(4)) P.setTrackSound(d, P.TRACK + n * P.TRACK_SIZE, 0, 24 + 8 * n); return { bank, program, content: Array.from(d) }; };
  put(2, [perf('Demo One', 0, 0), perf('Demo Two', 0, 1), perf('Demo Split', 2, 4)]); put(3, [perf('Demo Style', 9, 0)]);
  held.set(0, new Map([[0, { bank: 255, program: 255, ext: 'SAV', content: Array.from(g.subarray(0x1fc)) }]]));
  let coming = null;
  return { handle(raw) {
    const m = Array.from(raw), p = X.parseMessage(m), o = { channel: p?.channel ?? (m[2] & 15), version: 0 };
    if (p?.step === X.STEP.request) { const files = [...(held.get(m[6])?.values() ?? [])].map((f) => (m[6] === 1 ? sent(f) : f)); return files.length ? X.buildDump(m[6], files, kindOf(m[6]), o) : []; }
    if (p?.step === X.STEP.directory) {
      const list = [...(held.get(1)?.values() ?? [])].map(sent).flatMap((f) => [1, f.bank, f.program, ...f.content.slice(6, 16), 0, 0, 0]), out = [];
      for (let i = 0; i < list.length; i += 112) { const b = [X.MAKER, m[2], 0x41, 0, 0x10, out.length, ...list.slice(i, i + 112)]; while (b.length < 118) b.push(0); out.push([0xf0, ...b, b.reduce((a, v) => a ^ v, 0), 0xf7]); }
      return out;
    }
    if (p?.step === X.STEP.header) { coming = [m]; return []; }
    if (p?.step === X.STEP.packet && coming) { coming.push(m); try { const [d] = X.readDumps(coming); put(d.type, d.files); coming = null; } catch { /* more to come */ } return []; }
    if (m[1] === X.MAKER && (m[2] & 0xf0) === 0x30) {
      if (m[3] === 1) {
        const v = []; for (let i = 9; i + 1 < m.length - 1; i += 2) v.push((m[i] << 4) | m[i + 1]);
        const q = upTo(P.GLOBAL).find((at) => { const x = P.globalPlace(at); return x && x.object === m[7] && x.track === m[6] && x.field === m[8]; });
        if (q !== undefined) g.set(v, q); return [];
      }
      const r = P.GLOBAL_READS.find((x) => x[0] === m[6] && x[1] === m[5] && x[2] === m[7]); if (!r) return [];
      const data = upTo(m[10]).flatMap((i) => { const v = (g[r[3] + i] + r[5]) & 255; return [v >> 4, v & 15]; }), out = [X.MAKER, m[2], 1, 1, 0x12, m[5], m[6], m[7], ...data];
      return [[0xf0, ...out, out.reduce((a, v) => a ^ v, 0), 0xf7]];
    }
    return m[0] === 0xf0 ? [] : null;
  } };
}
