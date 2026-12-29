// Yamaha W7 (Main V1.20): voices of four elements, drum voices, the internal tones, the current song's multi with its effects, and the
// system settings, live over MIDI. Made from its own program run in tools/yamaha/w7_emu.mjs (docs/devices/yamaha-w7.md).
// w7Editor(N, more) makes the definition under the name of the unit: the W5 (yamaha-w5.js) is the same with 76 keys.
import * as F from './yamaha-w7-format.js';
import * as D from './yamaha-w7-data.js';
import * as TR from './yamaha-w7-translate.js';
import { w7Simulator } from './yamaha-w7-sim.js';
import { diskOf } from './yamaha-w7-disk-page.js';
import { confirmDialog } from '../../core/ui/dom.js';
import { loadObject } from '../generic/objects.js';

export function w7Editor(N, more = {}) {
  const { diskPage, diskFile } = diskOf(N);
  const TIMEOUT = 3000;
  const seq = (n, f = (i) => i) => Array.from({ length: n }, (_, i) => f(i)), same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
  const LABEL = { voice: 'Voice', drum: 'Drum voice', tone: 'Tone', multi: 'Song', system: 'System', map: 'List of tones' };
  const PRESETS = { voice: { 3: D.PRESET_VOICES, 4: D.GM_VOICES }, drum: { 3: D.PRESET_KITS, 4: D.GM_KITS } };
  const isSound = (kind) => kind === 'voice' || kind === 'drum';

  // ------------------------------------------------------------------ reading
  /** The bank and number of what a page edits: a part's sound, the song that is selected, the system. */
  const placeNow = (kind, ctx) => (isSound(kind) ? [F.EDIT, F.partOf(kind, ctx)] : kind === 'multi' ? [F.EDIT, 0] : [0, 0]);
  const answers = (x, kind, bank, no) => !!x && x.kind === kind && x.bank === bank && x.no === no;
  async function read(api, kind, [bank, no] = placeNow(kind, api.ctx)) {
    const r = await api.g.client.request(Uint8Array.from(F.askDump(api.ctx, kind, bank, no)), { match: (_m, raw) => answers(F.parseDump(raw), kind, bank, no), timeout: TIMEOUT });
    return F.parseDump(r.raw ?? r).data;
  }
  const OPEN = new WeakMap(); // objectData (ctx.data) -> { g, timer }
  const opened = (api) => { if (api.g.objectData && !OPEN.has(api.g.objectData)) OPEN.set(api.g.objectData, { g: api.g, timer: 0 }); };
  /** After a sound was chosen: the page reads what the unit loaded. */
  function readAgain(ctx, obj) {
    const o = OPEN.get(ctx?.data);
    if (!o) return;
    clearTimeout(o.timer);
    o.timer = setTimeout(() => {
      o.g.setBusy?.(1, `Reading the ${obj.label.toLowerCase()}`);
      loadObject(o.g, obj).catch((err) => o.g.error?.(err, `Read the ${obj.label.toLowerCase()}`)).finally(() => o.g.setBusy?.(0));
    }, 900);
  }

  // ------------------------------------------------------------------ the internal tones: a list says which of the 128 exist
  const MAPS = new WeakMap(), SHOWN = new WeakMap(); // ctx.data -> the list; the number of the tone on the page
  const has = (map, no) => !!(map[no >> 3] & (1 << (no & 7)));
  const readMap = async (api) => { const map = await read(api, 'map'); if (api.ctx.data) MAPS.set(api.ctx.data, map); return map; };
  const listed = (ctx, nos) => { const map = Uint8Array.from(MAPS.get(ctx?.data) ?? new Uint8Array(16)); for (const no of nos) map[no >> 3] |= 1 << (no & 7); return map; };
  async function readTone(api, no) {
    const map = await readMap(api);
    if (api.ctx.data) SHOWN.set(api.ctx.data, no);
    return has(map, no) ? read(api, 'tone', [F.TONE_BANK, no]) : F.setName(F.INIT.tone(), '');
  }
  /** Before tones are stored: the unit's own list, so that no tone in it is lost. */
  async function beforeWrite(api, msgs) {
    const all = msgs.map(F.parseDump), nos = all.filter((x) => x?.kind === 'tone').map((x) => x.no), lists = msgs.filter((_m, i) => all[i]?.kind === 'map');
    if (!nos.length) return true;
    await readMap(api);
    for (const m of lists) F.dumpMsg(api.ctx, 'map', 0, 0, listed(api.ctx, nos)).forEach((b, i) => { m[i] = b; });
    return true;
  }

  // ------------------------------------------------------------------ sending and receiving
  const whole = (kind) => (d, ctx) => { const [bank, no] = placeNow(kind, ctx); return [F.protectOff(ctx), F.dumpMsg(ctx, kind, bank, no, d), ...F.afterDump(ctx, kind, d)]; };
  const live = (kind) => (p, _v, d, ctx) => F.sendParam(kind, p, d, ctx);
  const receive = (kind) => (raw, d, ctx) => {
    const x = F.parseDump(raw), [bank, no] = placeNow(kind, ctx);
    if (x) return answers(x, kind, bank, no) ? Uint8Array.from(x.data) : null;
    const m = F.parseChange(raw), to = m && F.placeOf(m);
    if (!to || to.kind !== kind || (to.part !== undefined && to.part !== no)) return null;
    const out = Uint8Array.from(d);
    F.writeChange(out, kind, to.at, m.value);
    return out;
  };
  const fileOf = (kind) => ({
    toSyx: (d, ctx) => (kind === 'tone' ? F.dumpMsg(ctx, kind, F.TONE_BANK, SHOWN.get(ctx?.data) ?? 0, d) : F.dumpMsg(ctx, kind, ...placeNow(kind, ctx), d)),
    fromSyx: (msgs) => { const x = msgs.map(F.parseDump).find((m) => m?.kind === kind); return x ? Uint8Array.from(x.data) : null; },
  });
  const CHARS = seq(94, (i) => String.fromCharCode(32 + i)).join('');
  const nameField = (kind, more = {}) => ({
    length: kind === 'tone' ? F.TONE_NAME_LEN : F.NAME_LEN, label: `${LABEL[kind]} name`, chars: CHARS, get: F.nameOf, set: F.setName, help: `${kind === 'tone' ? 8 : 10} characters: letters, digits, signs and spaces.`,
    ...(kind === 'tone' ? {} : { send: (d, ctx, before) => F.nameChanges(ctx, kind, d, before) }), ...more,
  });
  const soundLabel = (kind, i) => (kind === 'drum' ? `D${String(i + 1).padStart(2, '0')}` : String(i + 1).padStart(3, '0'));
  /** The memories of voices and drum voices. The unit gives a preset away only after it was chosen. */
  const slots = (kind, page) => ({
    label: LABEL[kind], banks: F.VOICE_BANKS.map(([name], i) => [i, name]), count: (bank) => F.soundCount(kind === 'drum', F.VOICE_BANKS[bank][1]), slotLabel: (_b, i) => soundLabel(kind, i),
    name: (d) => (F.isEmpty(d) ? '' : F.nameOf(d)), writable: (bank) => F.VOICE_BANKS[bank][2] !== null, names: (bank) => PRESETS[kind][F.VOICE_BANKS[bank][1]] ?? null,
    fetch: async (api, bank, i) => {
      const [, at, dump] = F.VOICE_BANKS[bank], part = F.partOf(kind, api.ctx);
      if (dump !== null) return read(api, kind, [dump, i]);
      await api.send(F.choose(api.ctx, part, at, i, kind === 'drum'));
      return read(api, kind);
    },
    recall: (bank, i, ctx) => { readAgain(ctx, page()); return F.choose(ctx, F.partOf(kind, ctx), F.VOICE_BANKS[bank][1], i, kind === 'drum'); },
    store: (bank, i, ctx, d) => [F.protectOff(ctx), F.dumpMsg(ctx, kind, F.VOICE_BANKS[bank][2], i, d)],
    stored: async (api, bank, i, d) => same(await read(api, kind, [F.VOICE_BANKS[bank][2], i]), F.asDumped(kind, d)),
    note: () => `Edit reads a memory into this page; a preset is selected on the unit first. Play selects it on the unit and reads it from there. Song: the ${kind === 'drum' ? 'drum voices' : 'voices'} that belong to the current song. The unit replaces only those that a song has; it makes no new ones. Store switches the unit's Bulk Protect off.`,
  });

  // ------------------------------------------------------------------ pictures of a tone's envelopes
  const envelope = (rates, levels, more) => (ps) => { const k = (n) => ps.find((p) => p.label === n)?.key; return [...rates, ...levels].every(k) ? { rates: rates.map(k), levels: levels.map(k), ...more(k) } : false; };
  const filterEg = envelope(['Rate 1', 'Rate 2', 'Rate 3', 'Rate 4', 'Release Rate 1', 'Release Rate 2'], ['Level 1', 'Level 2', 'Level 3', 'Level 4', 'Release Level 1', 'Release Level 2'], (k) => ({ start: k('Level 0'), sustain: 3, bipolar: true }));
  const pitchEg = envelope(['Rate 1', 'Rate 2', 'Rate 3', 'Release Rate'], ['Level 1', 'Level 2', 'Level 3', 'Release Level'], (k) => ({ start: k('Level 0'), sustain: 2, bipolar: true }));
  const ampEg = (_ps, d) => ({ rates: ['ar1', 'ar2', 'ar3', 'ar4', 'arr'], levels: [1, 'al2', 'al3', 0, 0], start: d[0x41] & 64 ? 1 : 0, sustain: 3 });
  const SHAPE = 'Added to the tone\'s own envelope; 0 leaves it as it is.', plain = { envelope: () => false };
  const elementInfo = Object.fromEntries(seq(4, (n) => n + 1).flatMap((n) => [[`Element ${n} volume`, { ...plain, note: SHAPE }], [`Element ${n} filter`, { ...plain, note: SHAPE }], [`Element ${n} pitch`, { ...plain, note: SHAPE }], [`Element ${n} LFO`, { note: 'Added to the tone\'s own LFO.' }], [`Element ${n} takes`, { note: 'Which controllers move this element.' }]]));
  const FX_INFO = {
    'Insertion effect': { note: 'A new type starts with its own settings. It is heard on a channel whose Insertion Effect is on, on the Song page.' },
    'Effect control': { note: 'A free controller with the target Insertion Effect moves one setting of it.' }, 'Sends': { note: 'Used where the song takes a channel\'s sends from its voice.' }, 'Free controllers': { note: 'Two controllers of your choice, each for one setting of the voice.' },
  };
  const sendAll = (kind, more = {}) => ({ label: `Send to ${N}`, title: `Send this page to what plays now on the ${N}; no memory is changed`, memory: false, build: whole(kind), ...more });

  const VOICE = {
    key: 'voice', page: 'Voice', icon: '♪', label: 'Voice', size: F.SIZE.voice, autoLoad: true, cols: 3, init: F.INIT.voice, fetch: (api) => { opened(api); return read(api, 'voice'); },
    params: F.VOICE_PARAMS, sendParam: live('voice'), sections: F.VOICE_SECTIONS, sectionLabel: 'Page', groupInfo: { ...FX_INFO, ...elementInfo }, namesFrom: ['tone'],
    name: F.nameOf, setName: F.setName, nameField: nameField('voice'), note: 'Live over MIDI: the voice on the channel this editor uses. On channel 10, which plays drums, it edits channel 1. A new voice on that channel replaces it; Store keeps it.',
    sendAll: sendAll('voice'), ...fileOf('voice'), receive: receive('voice'), slots: slots('voice', () => VOICE), toCommon: TR.voiceToCommon, fromCommon: TR.voiceFromCommon,
  };
  const DRUM = {
    key: 'drum', page: 'Drum voice', icon: '◎', label: 'Drum voice', size: F.SIZE.drum, init: F.INIT.drum, fetch: (api) => { opened(api); return read(api, 'drum'); }, namesFrom: ['tone'],
    params: F.DRUM_PARAMS, sendParam: live('drum'), sections: F.DRUM_SECTIONS, sectionLabel: 'Page', groupInfo: FX_INFO, kit: F.DRUM_KIT,
    name: F.nameOf, setName: F.setName, nameField: nameField('drum'), note: 'Live over MIDI: the drum voice on channel 10. A key is named by its tone, as on the unit.', sendAll: sendAll('drum'), ...fileOf('drum'), receive: receive('drum'),
    slots: slots('drum', () => DRUM), toCommon: TR.drumToCommon, fromCommon: TR.drumFromCommon,
  };
  /** A tone's setting is heard at once on the elements of the shown voice that play this tone. */
  function sendTone(p, _v, d, ctx) {
    const no = SHOWN.get(ctx?.data), v = ctx?.data?.voice, part = F.partOf('voice', ctx);
    if (no === undefined || !v || !F.toneLive(p.offset)) return [];
    return seq(4).filter((n) => { const a = F.elementAt(n); return v[a] & 128 && (v[a] & 15) === 1 && v[a + 1] === no; }).map((n) => F.toneChange(ctx, part, n, p.offset, d[p.offset]));
  }
  const TONE = {
    key: 'tone', page: 'Tone', icon: '∿', label: 'Tone', size: F.SIZE.tone, cols: 3, init: F.INIT.tone, fetch: (api) => { opened(api); return readTone(api, SHOWN.get(api.ctx.data) ?? 0); },
    params: F.TONE_PARAMS, sendParam: sendTone, sections: F.TONE_SECTIONS, sectionLabel: 'Page', layout: ['Tone', 'Wave', 'LFO', 'Amplitude EG', 'Level scaling', 'Pitch EG', 'Filter', 'Filter EG', 'Filter scaling'].map((group) => ({ group })),
    groupInfo: { 'Amplitude EG': { envelope: ampEg }, 'Pitch EG': { envelope: pitchEg }, 'Filter EG': { envelope: filterEg }, 'Level scaling': { note: 'Volume over the keyboard: an offset at each of four notes, a line between them.' }, 'Filter scaling': { note: 'Cutoff over the keyboard.' } },
    name: F.nameOf, setName: F.setName, nameField: nameField('tone'), note: 'The sound of one element: a wave with its filter and envelopes. Voices play it from Tone Bank Internal. While the voice on the Voice page plays the tone shown here, most changes are heard at once; Store keeps them.', ...fileOf('tone'),
    slots: {
      label: 'Tone', banks: [[0, 'Internal']], count: 128, slotLabel: (_b, i) => soundLabel('voice', i), name: F.nameOf, writable: () => true, fetch: (api, _b, i) => readTone(api, i),
      fetchName: async (api, _b, i) => { const map = MAPS.get(api.ctx.data) && i ? MAPS.get(api.ctx.data) : await readMap(api); return has(map, i) ? F.nameOf(await read(api, 'tone', [F.TONE_BANK, i])) : ''; },
      store: (_b, i, ctx, d) => { if (ctx?.data) SHOWN.set(ctx.data, i); return [F.protectOff(ctx), F.dumpMsg(ctx, 'map', 0, 0, listed(ctx, [i])), F.dumpMsg(ctx, 'tone', F.TONE_BANK, i, d)]; },
      stored: async (api, _b, i, d) => { const map = await readMap(api); return has(map, i) && same(await read(api, 'tone', [F.TONE_BANK, i]), F.asDumped('tone', d)); },
      note: () => `The ${N}'s 128 own tones. A place without a name is free; Edit starts a new tone there. The preset tones cannot be read over MIDI.`,
    },
    toCommon: TR.toneToCommon, fromCommon: TR.toneFromCommon,
  };
  const columns = [['Plays', 'on'], ['Kind'], ['Bank'], ['Sound', 'patch'], ['Volume'], ['Pan'], ['Note Shift'], ['Tune'], ['Insertion Effect']].map(([label, role]) => ({ label, params: [label], ...(role ? { role } : {}) }));
  const MULTI = {
    key: 'multi', page: 'Song', icon: '≡', label: 'Song', size: F.SIZE.multi, init: F.INIT.multi, fetch: (api) => { opened(api); return read(api, 'multi'); }, namesFrom: ['voice', 'drum'],
    params: F.MULTI_PARAMS, sendParam: live('multi'), sections: F.MULTI_SECTIONS, sectionLabel: 'Page', groupInfo: { 'Effect 1': { note: 'A new type starts with its own settings.' }, Song: { note: `The ${N} does not send its notes over MIDI. The Disk page reads them from its disks.` } },
    name: F.nameOf, setName: F.setName, nameField: nameField('multi'), note: `Live over MIDI: the sounds, mixer, three effects and setup of the song that is selected on the ${N}. The unit loses them when another song is selected: Store in the song keeps them.`, receive: receive('multi'), ...fileOf('multi'),
    sendAll: sendAll('multi', { title: `Send this page to the song that is selected on the ${N}` }),
    actions: [{ label: 'Store in the song', sends: true, title: `Send this page, then press Store on the ${N} over MIDI: the song that is selected keeps these settings. Its notes stay as they are`, run: async (api) => {
      if (!(await (api.confirm ?? confirmDialog)('Store in the song', `The song that is selected on the ${N} gets the settings of this page. Its notes stay as they are. The ${N} must not play or record.`, 'Store'))) return false;
      const [settings, store] = F.storeSong(api.ctx, whole('multi')(api.data, api.ctx)); await api.send(settings); await new Promise((r) => { setTimeout(r, F.AFTER_DUMP); }); await api.send(store); return true;
    } }],
    multi: { label: 'Channels', count: 16, section: (i) => `p${i + 1}`, partLabel: (i) => `Channel ${i + 1}`, columns, note: 'Each channel plays one sound; channel 10 always plays a drum voice. At most three channels go through their insertion effect.' }, toCommon: TR.multiToCommon, fromCommon: TR.multiFromCommon,
  };
  const SYSTEM = {
    key: 'system', page: 'System', icon: '⚙', label: 'System', size: F.SIZE.system, autoLoad: true, mainlib: false, init: F.INIT.system, fetch: (api) => read(api, 'system'),
    params: F.SYSTEM_PARAMS, sendParam: live('system'), sections: F.SYSTEM_SECTIONS, sectionLabel: 'Page', note: 'Live over MIDI. The unit keeps these settings.', ...fileOf('system'), receive: receive('system'),
    nameField: nameField('system', { length: 40, label: 'Greeting', get: F.greetingOf, set: F.setGreeting, help: 'The text at power on: two lines of 20 characters.' }),
    sendAll: sendAll('system', { title: 'Send all system settings; the device number stays as it is', memory: true, build: (d, ctx) => { const x = F.systemToSend(d, ctx); return [F.protectOff(ctx), F.dumpMsg(ctx, 'system', 0, 0, x), ...F.afterDump(ctx, 'system', x)]; } }),
  };

  // ------------------------------------------------------------------ dumps and files
  const step = (label, group, kind, [bank, no], seconds, more = {}) => ({ label, group, entry: group, seconds, expect: 1, retry: 1, timeout: TIMEOUT, bytes: (ctx) => F.askDump(ctx, kind, bank, no), accept: (raw) => answers(F.parseDump(raw), kind, bank, no), ...more });
  /** The tones: the list first, then the tones in it. For a free place the list is asked again: its answer ends the step at once. */
  function toneSteps() {
    let map = new Uint8Array(16);
    const list = (raw) => { const x = F.parseDump(raw); if (x?.kind !== 'map') return false; map = x.data; return true; };
    return [
      step('List of tones', 'Tones', 'map', [0, 0], 0.2, { accept: list }),
      ...seq(128, (i) => step(`Tone ${soundLabel('voice', i)}`, 'Tones', 'tone', [F.TONE_BANK, i], 0.15, { silentOk: true, bytes: (ctx) => (has(map, i) ? F.askDump(ctx, 'tone', F.TONE_BANK, i) : F.askDump(ctx, 'map')), end: (raw) => !has(map, i) && list(raw) })),
    ];
  }
  /** The song's own sounds: a place that has none answers with a name of stars, which is not kept. */
  const songStep = (kind, i) => {
    const mine = (raw) => { const x = F.parseDump(raw); return answers(x, kind, 0, i) ? x : null; };
    return step(`${LABEL[kind]} ${soundLabel(kind, i)} of the song`, 'Sounds of the current song', kind, [0, i], 0.2, { optional: 'Sounds of the current song', silentOk: true, accept: (raw) => { const x = mine(raw); return !!x && !F.isEmpty(x.data); }, end: (raw) => { const x = mine(raw); return !!x && F.isEmpty(x.data); } });
  };
  function libraryItems(msgs) {
    return msgs.map((m, i) => {
      const x = F.parseDump(m), object = x?.kind;
      if (object === 'system') return { key: 'system', label: LABEL.system, name: '', object, msgs: [m] };
      if (object === 'multi') return { key: `multi-${i}`, label: 'Song: sounds, mixer and effects', name: F.nameOf(x.data), object, msgs: [m] };
      if (object === 'tone') return { key: `tone-${x.no}`, label: `Tone ${soundLabel('voice', x.no)}`, name: F.nameOf(x.data), object, msgs: [m], bank: 0, slot: x.no };
      if (isSound(object)) {
        const bank = F.VOICE_BANKS.findIndex((b) => b[2] === x.bank);
        return { key: `${object}-${bank < 0 ? `edit${i}` : `${bank}-${x.no}`}`, label: bank < 0 ? `Current ${LABEL[object].toLowerCase()}` : `${LABEL[object]} ${F.VOICE_BANKS[bank][0]} ${soundLabel(object, x.no)}`, name: F.nameOf(x.data), object, msgs: [m], ...(bank < 0 ? {} : { bank, slot: x.no }) };
      }
      return { key: `other-${i}`, label: object === 'map' ? 'List of the tones that exist' : object === 'song' ? 'Song' : object === 'pattern' ? 'Pattern' : 'Other message', name: '', object: null, msgs: [m] };
    });
  }
  const isOwn = (raw) => raw?.[0] === 0xf0 && raw[1] === F.YAMAHA && (!!F.parseDump(raw) || !!F.parseChange(raw));
  return {
    coverage: `Edits the ${N} live: voices with four elements, drum voices, the internal tones, the current song's sounds, mixer, 75 effect types and setup, and the system settings; all internal memories, and the presets by selecting them. The Disk page reads and writes its disks: songs as MIDI files, voices, setups. Not covered: the notes of songs over MIDI, which it does not send. Checked with its own program (Main V1.20) in an emulator, not on hardware.`,
    sysex: { manufacturer: [F.YAMAHA], deviceIdDefault: 0 }, identity: { family: [0x00, 0x41], model: [0x13, 0x01] }, minGap: 4, gapAfter: F.gapAfter, beforeWrite,
    unitSetup: [{ name: 'Device Number', value: 'this editor\'s device number, or all', where: 'UTILITY, MIDI Setup', need: 'everything this editor does.', required: true, more: `off: the ${N} neither answers nor takes a change. It leaves the factory with all.` }],
    recognise: isOwn, isOwn, isRequest: F.isAsk, simulate: () => w7Simulator(),
    requests: [
      { label: 'System', bytes: (ctx) => F.askDump(ctx, 'system') }, { label: 'Voice of channel 1', bytes: (ctx) => F.askDump(ctx, 'voice', F.EDIT, 0) }, { label: 'Drum voice of channel 10', bytes: (ctx) => F.askDump(ctx, 'drum', F.EDIT, F.DRUM_PART) },
      { label: 'Song: sounds, mixer and effects', bytes: (ctx) => F.askDump(ctx, 'multi', F.EDIT, 0) }, { label: 'Voice Internal 001', bytes: (ctx) => F.askDump(ctx, 'voice', 3, 0) }, { label: 'Drum voice Internal D01', bytes: (ctx) => F.askDump(ctx, 'drum', 3, 0) }, { label: 'List of tones', bytes: (ctx) => F.askDump(ctx, 'map') },
    ],
    fullDump: [
      step('System', 'System', 'system', [0, 0], 0.2), step('Current song: sounds, mixer and effects', 'Current song', 'multi', [F.EDIT, 0], 0.3), ...toneSteps(),
      ...seq(128, (i) => step(`Voice Internal ${soundLabel('voice', i)}`, 'Voices Internal', 'voice', [3, i], 0.25)), ...seq(2, (i) => step(`Drum voice Internal ${soundLabel('drum', i)}`, 'Drum voices', 'drum', [3, i], 0.5)),
      ...seq(128, (i) => songStep('voice', i)), ...seq(2, (i) => songStep('drum', i)),
    ],
    libraryItems, objects: [VOICE, DRUM, TONE, MULTI, SYSTEM], pages: [diskPage], files: [diskFile], ...more,
  };
}
export default w7Editor('W7');
