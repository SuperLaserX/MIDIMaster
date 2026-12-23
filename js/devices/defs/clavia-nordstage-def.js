// The Nord Stage Classic (2005, OS 5.08) and Stage EX (2008, OS 6.08): programs and synth sounds. One module, because
// the two OSes hold the same tables, texts and dumps; the EX takes three controllers more. Bytes:
// clavia-nordstage-data.js; controls: clavia-nordstage-params.js; evidence and hand-over: docs/devices/clavia-nordstage.md.
import * as D from './clavia-nordstage-data.js';
import { PROGRAM, SOUND, SECTIONS, LAYOUT, SOUND_LAYOUT, GROUP_INFO, PANELS, PARTS, BANKS } from './clavia-nordstage-params.js';
import { programToCommon, programFromCommon, soundToCommon, soundFromCommon, programCategory } from './clavia-nordstage-translate.js';
import { simulator } from './clavia-nordstage-sim.js';

const { range } = D;
const idOf = (ctx) => ctx?.deviceId ?? 0x7f;
const channelOf = (ctx, panel) => ((ctx?.channel ?? 0) + (panel === 'B' ? 1 : 0)) & 15;
const NAME_HELP = 'Up to 16 characters: letters, digits and -.';
const nameField = (send) => ({ length: 16, chars: D.CHARS, get: D.nameOf, set: D.withName, help: NAME_HELP, send });
const noReply = (err) => /no (reply|answer|response)|timed? ?out/i.test(err?.message || '');
const soundPlace = (b, i) => `${BANKS[b]} ${i + 1}`;
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });

/** The definition of one model. */
export function stage({ model, ex, os }) {
  const unit = { panel: 0 };
  const panelOf = () => PANELS[unit.panel];
  const isEdit = (m) => D.isProgram(m) && m[4] === D.EDIT, isStored = (m, n) => D.isProgram(m) && m[4] === D.STORED && (n == null || m[6] === n);
  const editProgram = (ctx, d) => D.encodeProgram(idOf(ctx), d);

  // an empty place gives no answer: the edit buffer is asked for then, to tell it from a unit that is not there
  const alive = (api) => api.request(D.askProgram(idOf(api.ctx)), isEdit, () => true);
  const askFor = async (api, bytes, match, what) => {
    try { return await api.request(bytes, match, (r) => D.decode(r)); } catch (err) {
      if (!noReply(err)) throw err;
      await alive(api);
      if (!what) return null;
      throw new Error(`${what} is empty.`);
    }
  };
  const progAsk = (api, n, what) => askFor(api, D.askStored(idOf(api.ctx), n), (r) => isStored(r, n), what);
  const soundAsk = (api, b, i, what) => askFor(api, D.askSound(idOf(api.ctx), b, i), (r) => D.isSound(r) && r[4] === D.SOUND && r[6] === b && r[7] === i, what);
  const nameOr = async (d) => { const x = await d; return x ? D.nameOf(x) || '(no name)' : '(empty)'; };

  /** One changed value: its controller, or the whole program when it has none. */
  function change(ctx, p, d) {
    const panel = p.scope === 'P' ? PANELS[D.read(d, 'P', '1:2')] : p.scope;
    const cc = (id) => { const n = p.morph == null ? D.ccFor(d, panel, p.scope, id, ex) : null, v = D.read(d, p.scope, id); return n != null && D.reachable(id, v) ? [0xb0 | channelOf(ctx, panel), n, D.toCc(D.field(p.scope, id), v)] : null; };
    if (p.id === '5:9' && p.morph == null) return [cc('5:9'), cc('5:10')]; // the wave number stays in range
    const one = p.id === '1:1' ? null : cc(p.id);
    return one ? [one] : editProgram(ctx, d);
  }
  const loaded = (ctx, key) => (ctx?.loaded?.has?.(key) && ctx.data?.[key]) || null;
  const mirror = (ctx, d) => { const s = loaded(ctx, 'sound'); if (s) s.set(D.withName(D.soundOf(d, panelOf()), D.nameOf(s))); };
  const mirrorSound = (ctx, d) => { const p = loaded(ctx, 'program'); if (p) p.set(D.withSound(p, panelOf(), d)); };
  const controller = (raw, ctx) => { const n = PANELS.findIndex((p) => raw[0] === (0xb0 | channelOf(ctx, p))); return PANELS[n] ?? null; };

  const program = {
    key: 'program', namesFrom: ['sound'], page: 'Program', icon: '♫', label: 'Program', size: D.SIZE, init: D.initProgram, params: PROGRAM, cols: 3, autoLoad: true, sections: SECTIONS, layout: LAYOUT, groupInfo: GROUP_INFO,
    name: D.nameOf, nameField: nameField((d, ctx) => editProgram(ctx, d)),
    note: 'Changes are heard at once; use Store to keep them.',
    request: (ctx) => D.askProgram(idOf(ctx)), match: isEdit, decode: D.decode,
    sendParam: (p, _v, d, ctx) => { mirror(ctx, d); return change(ctx, p, d); },
    sendAll: { label: 'Send to the edit buffer', title: 'Send the whole program (heard at once, not stored)', build: (d, ctx) => { mirror(ctx, d); return editProgram(ctx, d); } },
    receive: (raw, data, ctx) => {
      if (isEdit(raw) && D.known(raw)) return D.decode(raw);
      const panel = controller(raw, ctx);
      if (!panel) return null;
      const d = Uint8Array.from(data);
      return D.applyController(d, panel, raw[1], raw[2], ex) ? d : null;
    },
    toSyx: (d, ctx) => editProgram(ctx, d),
    fromSyx: (msgs) => { const m = msgs.find((x) => D.isProgram(x) && D.known(x)); return m ? D.decode(m) : null; },
    actions: [{ label: 'Init', title: 'Start from a plain organ (not sent until you change something or press Send)', run: (api) => api.setData(D.initProgram()) }],
    multi: {
      tab: 'zones', label: 'Sections and zones', count: PARTS.length, section: (i) => PARTS[i].key, partLabel: (i) => PARTS[i].label,
      columns: [{ label: 'On', params: ['On'], role: 'on' }, { label: 'KB Zone', params: ['KB Zone'] }, { label: 'Octave', params: ['Octave'] }, { label: 'Level', params: ['Level'] }, { label: 'MIDI out channel', params: ['MIDI Channel'] }],
      on: (i, d) => { const k = PARTS[i], p = k.key.slice(-1); return (D.read(d, 'P', '1:1') === 1 || PANELS[D.read(d, 'P', '1:2')] === p) && D.read(d, p, { organ: '9:4', piano: '9:10', synth: '9:16', extern: '9:22' }[k.key.slice(0, -1)]) === 1; },
      note: 'Each panel has its own MIDI channel, set on the unit. Extern plays other instruments on the channel shown here.',
    },
    slots: {
      label: 'Programs', banks: [[0, 'Programs'], [1, 'Live']], count: (b) => (b ? D.LIVE : D.COUNT), slotLabel: (b, i) => D.placeOf(b ? D.COUNT + i : i), name: D.nameOf, needs: 'reply',
      // the unit has no request for a Live program: it is selected, then the edit buffer read
      fetch: async (api, b, i) => {
        if (!b) return progAsk(api, i, `Program ${D.placeOf(i)}`);
        api.send([[0xc0 | channelOf(api.ctx, 'A'), D.COUNT + i]]);
        await wait(600);
        return api.request(D.askProgram(idOf(api.ctx)), isEdit, (r) => D.decode(r));
      },
      fetchName: (api, b, i) => (b ? Promise.resolve(`Live ${i + 1}`) : nameOr(progAsk(api, i))),
      recall: (b, i, ctx) => [[0xc0 | channelOf(ctx, 'A'), (b ? D.COUNT : 0) + i]],
      store: (b, i, ctx, d) => D.encodeStored(idOf(ctx), (b ? D.COUNT : 0) + i, d),
      note: (b) => (b ? 'Reading a Live program selects it on the unit.' : 'Six programs on each of 21 pages, as on the unit.'),
    },
    generator: true, category: programCategory, toCommon: programToCommon, fromCommon: programFromCommon,
  };

  const isPanel = (m) => D.isSound(m) && m[4] === D.SYNTH && m[6] === unit.panel;
  // the unit puts a synth dump into the panel selected on it, whatever panel the dump names: so the sound goes inside the
  // program, which also selects a panel, and alone only while no program was read
  const editSound = (ctx, d) => { const p = loaded(ctx, 'program'); return p ? editProgram(ctx, D.withSound(p, panelOf(), d)) : D.encodeSynth(idOf(ctx), unit.panel, d); };
  const sound = {
    key: 'sound', page: 'Synth sound', icon: '◆', label: 'Synth sound', size: D.SOUND_SIZE, init: D.initSound, params: SOUND, cols: 3, layout: SOUND_LAYOUT, groupInfo: GROUP_INFO,
    name: D.nameOf, nameField: nameField(null),
    note: 'The synth section of the chosen panel of the program. Its name counts when it is stored.',
    target: { label: 'Panel', title: 'The panel whose synth this page reads and edits', options: () => PANELS.map((l, i) => [i, l]), value: () => unit.panel, set: (v) => { unit.panel = Number(v); } },
    request: (ctx) => D.askSynth(idOf(ctx), unit.panel), match: isPanel, decode: D.decode,
    sendParam: (p, v, d, ctx) => {
      mirrorSound(ctx, d);
      const blank = D.withSound(loaded(ctx, 'program') ?? D.initProgram(), panelOf(), d);
      return p.morph == null ? change(ctx, { ...p, scope: panelOf() }, blank) : editSound(ctx, d);
    },
    sendAll: { label: 'Send to the panel', title: 'Send the sound to the chosen panel (heard at once, not stored)', build: (d, ctx) => { mirrorSound(ctx, d); return editSound(ctx, d); } },
    receive: (raw, data, ctx) => {
      if (isPanel(raw) && D.known(raw)) return D.decode(raw);
      if (controller(raw, ctx) !== panelOf()) return null;
      const d = D.withSound(D.initProgram(), 'A', data);
      return D.targetOf(d, 'A', raw[1], ex)?.id.startsWith('5:') && D.applyController(d, 'A', raw[1], raw[2], ex) ? D.withName(D.soundOf(d, 'A'), D.nameOf(data)) : null;
    },
    toSyx: (d, ctx) => D.encodeSynth(idOf(ctx), unit.panel, d),
    fromSyx: (msgs) => { const m = msgs.find((x) => D.isSound(x) && D.known(x)); return m ? D.decode(m) : null; },
    slots: {
      label: 'Synth sounds', banks: BANKS.map((l, i) => [i, l]), count: 99, slotLabel: soundPlace, name: D.nameOf, needs: 'reply',
      fetch: (api, b, i) => soundAsk(api, b, i, `Synth sound ${soundPlace(b, i)}`), fetchName: (api, b, i) => nameOr(soundAsk(api, b, i)),
      play: async (api, b, i) => {
        const { ctx } = api, d = await soundAsk(api, b, i, `Synth sound ${soundPlace(b, i)}`);
        const now = loaded(ctx, 'program') ?? await api.request(D.askProgram(idOf(ctx)), isEdit, (m) => D.decode(m));
        mirrorSound(ctx, d);
        api.send(editProgram(ctx, D.withSound(now, panelOf(), d)));
      },
      store: (b, i, ctx, d) => D.encodeSound(idOf(ctx), b, i, d),
      note: 'Play puts the sound into the chosen panel of the program.',
    },
    generator: true, category: () => 'other-synth', toCommon: soundToCommon, fromCommon: soundFromCommon,
  };

  const step = (label, entry, bytes, accept) => ({ label, entry, expect: 1, timeout: 800, silentOk: true, seconds: 0.25, bytes, accept });
  const isKeep = (m) => isStored(m) || (D.isSound(m) && m[4] === D.SOUND);
  return {
    simulate: simulator(ex),
    sysex: { manufacturer: [0x33], model: D.MODEL, deviceIdDefault: 0x7f },
    identity: false, // the OS answers no identity request
    minGap: 5,
    // measured in the emulator: a program change that follows another within 0.4 s is held back until then, and would undo
    // what was sent in between; dumps are lost at no speed (70 to 100 ms each), with some room for a slower unit
    gapAfter: (b) => ((b[0] & 0xf0) === 0xc0 ? 450 : b[0] !== 0xf0 ? 0 : D.isProgram(b) ? 150 : D.isSound(b) ? 60 : 0),
    unitSetup: [
      { name: 'MIDI Panel A, Channel', value: 'as on this page', where: 'SHIFT + PROGRAM 3 (MIDI), then PAGE', need: 'live edits and Play.' },
      { name: 'MIDI Panel B, Channel', value: 'the next channel', where: 'the same page, with PANEL B', need: 'live edits of panel B.', more: 'The unit comes with panel A on channel 1 and panel B on channel 2.' },
      { name: 'MIDI Ctrl Change and Prog Change', value: 'Snd&Rcv', where: 'SHIFT + PROGRAM 3 (MIDI), then PAGE', need: 'live edits and Play.' },
    ],
    recognise: (raw) => D.isProgram(raw) || D.isSound(raw),
    isOwn: D.isOurs, isRequest: D.isAsk,
    describe: (raw) => {
      if (!D.isOurs(raw)) return null;
      if (D.isAsk(raw)) return `${model} request`;
      if (D.isProgram(raw)) return `${model} program ${raw[4] === D.STORED ? D.placeOf(raw[6]) : '(edit buffer)'}`;
      if (D.isSound(raw)) return raw[4] === D.SOUND ? `${model} synth sound ${soundPlace(raw[6], raw[7])}` : `${model} synth of panel ${PANELS[raw[6]] ?? ''}`;
      return null;
    },
    libraryItems: (msgs) => msgs.flatMap((m, i) => {
      const prog = D.isProgram(m);
      if (!(prog || D.isSound(m)) || !D.known(m)) return [];
      const data = D.decode(m);
      const label = prog ? (m[4] === D.STORED ? `Program ${D.placeOf(m[6])}` : 'Program') : m[4] === D.SOUND ? `Synth sound ${soundPlace(m[6], m[7])}` : `Synth of panel ${PANELS[m[6]] ?? ''}`;
      return [{ key: String(i), label, name: D.nameOf(data), object: prog ? 'program' : 'sound', data, msgs: [m] }];
    }),
    skipOnSend: (raw) => (D.isAsk(raw) ? 'requests' : null),
    sendQuestion: (msgs) => {
      const p = msgs.filter((m) => isStored(m)).length, s = msgs.filter((m) => isKeep(m)).length - p;
      const count = (n, what) => (n ? `${n} ${what}${n === 1 ? '' : 's'}` : '');
      return p + s ? { title: 'Store', ok: 'Send', text: `This replaces ${[count(p, 'program'), count(s, 'synth sound')].filter(Boolean).join(' and ')} in the unit's memory.`, more: 'Save the unit\'s own first: Complete dump.' } : null;
    },
    fullDump: [
      { label: 'Edit buffer', expect: 1, timeout: 3000, seconds: 0.5, bytes: (ctx) => D.askProgram(idOf(ctx)), accept: isEdit },
      ...range(D.COUNT).map((n) => step(`Program ${D.placeOf(n)}`, 'Programs', (ctx) => D.askStored(idOf(ctx), n), (r) => isStored(r, n))),
      ...BANKS.flatMap((l, b) => range(99).map((i) => step(`Synth sound ${soundPlace(b, i)}`, `Synth sounds: ${l}`, (ctx) => D.askSound(idOf(ctx), b, i), (r) => D.isSound(r) && r[4] === D.SOUND && r[6] === b && r[7] === i))),
    ],
    objects: [program, sound],
    requests: [{ label: 'The program being edited', bytes: (ctx) => D.askProgram(idOf(ctx)), needs: 'reply' }],
    usage: 'Use the MIDI sockets: the USB port loads pianos, backups and OS updates.',
    coverage: `Edits every value of a ${model} program (both panels, morphs, zones, outputs) and of its synth sounds live, reads and stores all 126 programs, the two Live programs and 297 synth sounds, for OS ${os}. The System, Sound and MIDI menu settings are not reachable over MIDI. Checked against the unit's own OS in an emulator.`,
  };
}
