// Hammond GM-1000 (also sold as the Suzuki BH-1000): 16 parts, two drum maps, reverb and chorus. One setup, kept while it is
// off; no memories and no names. It answers no request: what it holds comes only with the bulk dump of its panel.
// docs/devices/hammond-gm1000.md; checked against its system ROM 2.10 in an emulator (tests/hammond-gm1000-emu.test.js).
import * as M from './hammond-gm1000-memory.js';
import * as T from './hammond-gm1000-translate.js';
import { TONES, KITS } from './hammond-gm1000-data.js';
import { GM_DRUMS } from '../generic/groove/model.js';

const { F, S, at, upTo } = M;
const NAME = 'GM-1000', wireMs = (n) => n * 0.32;
const DUMP_STEPS = 'hold ALL MUTE and press DISPLAY, press DISPLAY again, PARAMETER < until ALL PARAMETER shows, then DATA >';

// ------------------------------------------------------------------ values as the display writes them
const signed = (v) => (v > 64 ? `+${Math.min(63, v - 64)}` : v < 64 ? `-${Math.min(63, 64 - v)}` : '0');
const panText = (v) => (v === 64 ? '<C>' : v < 64 ? `L${Math.min(63, 64 - v)}` : `R${v - 64}`);
const shift = { min: 0x28, max: 0x58, format: (v) => `${v > 64 ? '+' : ''}${v - 64}` };
const list = (names) => names.map((n, i) => [i, n]);
const onOff = { options: [[0, 'OFF'], [1, 'ON']], control: 'switch' };
const three = (n) => String(n).padStart(3, '0');
export const TONE_OPTIONS = TONES.flatMap((l, pc) => l.map(([bank, n]) => [bank * 256 + pc, `${three(pc + 1)}${bank ? `-${bank}` : ''} ${n}`]));
export const KIT_OPTIONS = KITS.map(([pc, n]) => [pc, `${three(pc + 1)} ${n}`]);

// ------------------------------------------------------------------ parts
const SOUND = [['VIBRATO RATE'], ['VIBRATO DEPTH'], ['TVF FREQUENCY', 'The filter\'s cutoff'], ['RESONANCE'], ['ATTACK TIME'], ['DECAY TIME'], ['RELEASE TIME'], ['VIBRATO DELAY']];
let dropped = false; // the kit just chosen makes the unit drop the changes of its map
const partParams = (i) => {
  const p = (key, label, f, group, extra = {}) => ({ key: `p${i}_${key}`, label, offset: at(i, f), size: 1, section: `p${i}`, part: i, f, group, ...(extra.options ? {} : { min: 0, max: 127 }), ...extra });
  const drum = (d) => d[at(i, F.type)] > 0;
  return [
    p('tone', 'INSTRUMENT', F.bank, 'Part', {
      size: 2, f: F.tone, options: TONE_OPTIONS, help: 'Program, bank and name. A new kit goes to all parts on the same drum map',
      dynamic: (d) => { const v = d[at(i, F.bank)] * 256 + d[at(i, F.tone)], l = drum(d) ? KIT_OPTIONS : TONE_OPTIONS; return { options: l.some(([x]) => x === v) ? l : [...l, [v, `${three((v & 127) + 1)}-${v >> 8} ${drum(d) ? M.kitName(v & 127) : M.toneName(v >> 8, v & 127)}`]] }; },
      get: (d) => d[at(i, F.bank)] * 256 + d[at(i, F.tone)],
      set: (d, v) => {
        const newKit = drum(d) && M.settingsOf(v & 127) !== M.settingsOf(d[at(i, F.tone)]);
        d[at(i, F.bank)] = v >> 8; d[at(i, F.tone)] = v & 127;
        if (newKit) { upTo(16).forEach((x) => { if (d[at(x, F.type)] === d[at(i, F.type)]) d[at(x, F.tone)] = v & 127; }); dropped = true; }
      },
    }),
    p('channel', 'MIDI channel', F.channel, 'Part', { options: upTo(16).map((v) => [v, String(v + 1)]), help: 'The channel the part listens to' }),
    p('type', 'PART TYPE', F.type, 'Part', {
      options: [[0, 'Nor'], [1, 'DM1'], [2, 'DM2']], relayout: true, help: 'Nor: sounds. DM1, DM2: drums by drum map 1 or 2. A new type also changes the instrument',
      set: (d, v) => { // (its message carries the instrument, so that is set with it)
        if (d[at(i, F.type)] === v) return;
        d[at(i, F.type)] = v; d[at(i, F.bank)] = 0;
        const other = upTo(16).find((x) => x !== i && d[at(x, F.type)] === v); d[at(i, F.tone)] = v && other !== undefined ? d[at(other, F.tone)] : 0;
      },
    }),
    p('volume', 'VOLUME', F.volume, 'Level'), p('expression', 'EXPRESSION', F.expression, 'Level'), p('pan', 'PANPOT', F.pan, 'Level', { min: 1, format: panText }),
    p('reverb', 'REVERB', F.reverb, 'Level', { help: 'How much goes to the reverb' }), p('chorus', 'CHORUS', F.chorus, 'Level', { help: 'How much goes to the chorus' }),
    p('keyShift', 'KEY SHIFT', F.keyShift, 'Pitch', { ...shift, help: 'Semitones' }),
    p('fine', 'FINETUNE', F.fine, 'Pitch', { options: upTo(25).map((n) => [n - 12, `${n > 12 ? '+' : ''}${n - 12}`]), get: (d) => Math.max(-12, Math.min(12, Math.trunc((d[at(i, F.fine)] - 8) / 10) - 12)), set: (d, v) => { d[at(i, F.fine)] = 8 + 10 * (v + 12); }, control: 'knob' }),
    p('bend', 'BEND RANGE', F.bend, 'Pitch', { max: 24, help: 'Semitones' }), p('mod', 'MODULATION', F.modulation, 'Pitch', { help: 'Where the modulation wheel stands' }),
    p('coarse', 'RPN coarse tune', F.coarse, 'Pitch', { ...shift, help: 'The coarse tuning of MIDI, in semitones. The display does not show it' }),
    p('rpnTune', 'RPN fine tune', F.tuneHi, 'Pitch', { size: 2, max: 16383, get: (d) => d[at(i, F.tuneHi)] * 128 + d[at(i, F.tuneLo)], set: (d, v) => { d[at(i, F.tuneHi)] = v >> 7; d[at(i, F.tuneLo)] = v & 127; }, input: 'number', control: 'number', format: (v) => (v === 8192 ? '0' : `${v > 8192 ? '+' : ''}${v - 8192}`), help: 'The fine tuning of MIDI, 8192 is the middle. The display does not show it' }),
    ...SOUND.map(([label, help], k) => p(`s${k}`, label, F.sound + k, 'Sound edit', { min: 1, format: signed, help: help ?? 'Added to the sound\'s own value' })),
    p('nrpn', 'RX.NRPN', F.nrpn, 'Receive', { ...onOff, help: 'ON: a sequencer can change sound and drum settings by NRPN' }), p('bankSelect', 'RX.BANKSEL', F.bankSelect, 'Receive', { ...onOff, help: 'ON: controller 0 selects a bank' }),
  ];
};
const PARTS = upTo(16).flatMap(partParams);

// ------------------------------------------------------------------ effects, drums
const sys = (key, label, f, group, extra = {}) => ({ key, label, offset: f, size: 1, f, group, ...(extra.options ? {} : { min: 0, max: 127 }), ...extra });
const SYSTEM = [
  sys('volume', 'MASTER VOLUME', S.volume, 'Master'), sys('keyShift', 'MASTER KEYSHIFT', S.keyShift, 'Master', { ...shift, help: 'Semitones' }), sys('pan', 'MASTER PANPOT', S.pan, 'Master', { min: 1, format: panText }),
  sys('reverb', 'REVERB TYPE', S.reverb, 'Reverb', { options: list(T.REVERBS), help: 'Also sets character, pre-LPF and time', after: (d, v) => { d[S.character] = v; [d[S.lpf], d[S.reverbTime]] = M.REVERB_SETS[v]; } }),
  sys('character', 'REVERB CHARACTER', S.character, 'Reverb', { options: upTo(8).map((v) => [v, String(v)]), help: 'Also sets pre-LPF and time', after: (d, v) => { [d[S.lpf], d[S.reverbTime]] = M.REVERB_SETS[v]; } }),
  sys('lpf', 'REVERB PRE-LPF', S.lpf, 'Reverb', { max: 7, help: 'Cuts the highs that go into the reverb' }), sys('reverbTime', 'REVERB TIME', S.reverbTime, 'Reverb'), sys('reverbLevel', 'REVERB LEVEL', S.reverbLevel, 'Reverb'),
  sys('chorus', 'CHORUS TYPE', S.chorus, 'Chorus', { options: list(T.CHORUSES), relayout: true, help: 'Also sets the rate. ECHO, FLANGER and the DELAYs are not taken while seven or more notes sound. Controller 92 switches between LESLIE S and LESLIE F', after: (d, v) => { if (v < 4) d[S.chorusRate] = M.CHORUS_RATES[v]; } }),
  sys('chorusRate', 'CHORUS RATE', S.chorusRate, 'Chorus', { max: 37, help: 'For CHORUS1, CHORUS2 and the two LESLIE types', dynamic: (d) => (d[S.chorus] > 3 ? { readOnly: true, format: () => '***' } : {}) }),
  sys('chorusLevel', 'CHORUS LEVEL', S.chorusLevel, 'Chorus'),
];
const KIT_CHOICE = [M.KIT, 'kit'];
const COLUMNS = [['PITCH', (v) => `${v > 60 ? '+' : ''}${v - 60}`, 'Semitones up or down'], ['LEVEL', String, 'Loudness'], ['PANPOT', panText, 'Left to right'], ['REVERB LEVEL', String, 'How much goes to the reverb'], ['CHORUS LEVEL', String, 'How much goes to the chorus']];
const DRUMS = [0, 1].flatMap((map) => COLUMNS.flatMap(([label, text, help], t) => {
  const options = [KIT_CHOICE, ...upTo(128).filter((v) => t !== 2 || v).map((v) => [v, text(v)])];
  return upTo(M.KEYS[1] - M.KEYS[0] + 1).map((n) => { const k = M.KEYS[0] + n; return { key: `d${map}_${t}_${k}`, label: `${label}, KEY ${k}`, offset: M.drumAt(map, t, k), size: 1, options, control: 'list', group: `MAP${map + 1}`, help, map, t, note: k }; });
}));
const DRUM_PARAM = new Map(DRUMS.map((p) => [p.key, p]));
/** The unit shows key numbers only: General MIDI's names, but not for ORCHEST. and SFX, which have other sounds. */
const kitNotes = (kit) => upTo(M.KEYS[1] - M.KEYS[0] + 1).map((n) => M.KEYS[0] + n).map((k) => ({ note: k, label: (kit < 48 && GM_DRUMS[k]) || `KEY ${k}` }));

// ------------------------------------------------------------------ reading: the bulk dump of the panel
const partsNow = (ctx) => ctx?.data?.parts ?? M.initParts();
/** Wait for the dump and put it in all three pages. */
function listen(api, first = 180000, quiet = 1200) {
  const g = api.g, tr = g.transport;
  if (!tr?.on) return Promise.reject(new Error('No MIDI input is open.'));
  api.toast(`Now on the ${NAME}: ${DUMP_STEPS}. It sends for about 2 seconds.`, 'info', 20000);
  return new Promise((resolve, reject) => {
    const got = [];
    let timer = setTimeout(() => done(), first);
    const take = (raw) => {
      if (raw[0] === 0xf0 ? !M.isOwn(raw) : ![0xb0, 0xc0].includes(raw[0] & 0xf0) || !got.length) return;
      got.push(Uint8Array.from(raw)); clearTimeout(timer); timer = setTimeout(done, quiet);
    };
    const offs = [tr.on('sysex', take), tr.on('midi', take)];
    function done() {
      clearTimeout(timer); offs.forEach((off) => off?.());
      if (!got.length) { reject(new Error(`Nothing arrived. On the ${NAME}: ${DUMP_STEPS}.`)); return; }
      const m = M.read(got);
      if (!isWhole(got)) { reject(new Error(`Only a part of the setup arrived. Select ALL PARAMETER on the ${NAME}: ${DUMP_STEPS}.`)); return; }
      for (const k of ['parts', 'drums', 'system']) g.setObjectData(k, m[k]);
      resolve(m);
    }
    if (tr.sim?.panel && typeof tr._reply === 'function') tr.sim.panel().forEach((x) => tr._reply(x, 300)); // demo: DATA > pressed
  });
}
/** All 16 parts with their channels, the last thing in the dump, and the effects. */
const isWhole = (msgs) => upTo(16).every((i) => msgs.some((m) => M.isOwn(m) && m[5] === 0x40 && m[6] === (0x10 | M.BLOCK[i]) && m[7] === 2)) && msgs.some((m) => M.isOwn(m) && m[5] === 0x40 && m[6] === 1) && msgs.some((m) => M.isWrap(m) || m[0] !== 0xf0);
const reading = (key) => ({ fetch: async (api) => (await listen(api))[key], autoLoad: false, fetchOnOpen: false });
const readNote = `Get from device: ${DUMP_STEPS}. All three pages are read at once.`;

// ------------------------------------------------------------------ pages
const parts = {
  key: 'parts', page: 'Parts', icon: '▦', label: 'Parts', size: 16 * M.PART, init: M.initParts, params: PARTS, cols: 3, name: () => '', ...reading('parts'),
  sections: upTo(16).map((i) => ({ key: `p${i}`, label: `Part ${i + 1}` })), sectionLabel: 'Part', groupInfo: { 'Sound edit': { envelope: false } },
  note: readNote,
  sendParam: (p, _v, d, ctx) => {
    const map = d[at(p.part, F.type)] - 1, now = ctx?.data?.drums;
    if (p.f === F.tone && map >= 0 && dropped && now) now.fill(M.KIT, map * M.MAP, (map + 1) * M.MAP); // another kit: the unit drops the map's changes
    dropped = false;
    return p.f === F.type ? M.typeMessages(d, p.part, now) : M.alone(d, p.part, p.f);
  },
  multi: {
    page: 'MIDI channels', label: 'Parts', count: 16, section: (i) => `p${i}`, partLabel: (i) => `Part ${i + 1}`,
    columns: [
      { label: 'Channel', params: ['MIDI channel'], role: 'channel' }, { label: 'Instrument', params: ['INSTRUMENT'], role: 'patch' }, { label: 'Volume', params: ['VOLUME'], role: 'level' }, { label: 'Panpot', params: ['PANPOT'], role: 'pan' },
      { label: 'Reverb', params: ['REVERB'], role: 'send' }, { label: 'Chorus', params: ['CHORUS'], role: 'send' }, { label: 'Key shift', params: ['KEY SHIFT'], role: 'keyShift' }, { label: 'Part type', params: ['PART TYPE'] },
    ],
    drumPart: (i, d) => d[at(i, F.type)] > 0,
    note: 'Parts can share a channel. A part cannot be switched off: turn its volume down.',
  },
  sendAll: { label: 'Send all', title: 'Send all 16 parts', build: (d) => M.partsMessages(d) },
  toSyx: (d) => M.packed(M.partsMessages(d)).flat(), fromSyx: (msgs) => { const m = M.read(msgs); return m.touched.has('parts') ? m.parts : null; },
  toCommon: T.partsToCommon, fromCommon: T.partsFromCommon,
};
const mapUser = (ps, map) => upTo(16).find((i) => ps[at(i, F.type)] === map + 1);
const drums = {
  key: 'drums', page: 'Drum maps', icon: '▤', label: 'Drum maps', size: 2 * M.MAP, init: M.initDrums, params: DRUMS, cols: 4, name: () => '', ...reading('drums'), namesFrom: ['parts'],
  note: `"kit" is the kit's own value; the ${NAME} never tells it. A new kit removes all changes of its map (not between STANDARD and JAZZ); those of MAP2 also go when the unit is switched off. Send all brings them back.`,
  kit: {
    label: 'Drum map',
    maps: (_d, ctx, g) => [0, 1].map((map) => {
      const ps = g?.objectData?.parts ?? partsNow(ctx), i = mapUser(ps, map), pc = i === undefined ? 0 : ps[at(i, F.tone)], kit = i === undefined ? null : M.kitName(pc);
      return { key: map, label: `MAP${map + 1}${kit ? ` · ${kit}` : ''}`, title: i === undefined ? 'No part plays this map' : `Played by part ${i + 1}`, kit: { label: kit ?? '', notes: kitNotes(pc) }, warning: i === undefined ? `No part plays this map: set a PART TYPE to DM${map + 1} (Parts page).` : null };
    }),
    columns: COLUMNS.map(([label, , help], t) => ({ key: t, label, help })),
    param: (map, t, note) => DRUM_PARAM.get(`d${map}_${t}_${note}`),
    channel: (map, g) => { const ps = g?.objectData?.parts ?? M.initParts(), i = mapUser(ps, map); return i === undefined ? null : ps[at(i, F.channel)]; },
    playTitle: 'A click on a name plays it',
    actions: [{
      label: 'Kit\'s own values', title: 'Remove all changes on this map: the unit selects another kit and comes back',
      run: async (api, map) => {
        const out = M.reloadKit(partsNow(api.ctx), map);
        if (!out) throw new Error('No part plays this map.');
        const d = Uint8Array.from(api.data); d.fill(M.KIT, map * M.MAP, (map + 1) * M.MAP);
        api.setData(d); api.send(out);
      },
    }],
  },
  // back to the kit's own value: only by loading the kit again, then the other changes of the map
  sendParam: (p, v, d, ctx) => (v !== M.KIT ? M.drumMessage(p.map, p.t, p.note, v) : M.reloadKit(partsNow(ctx), p.map) ? M.drumsMessages(d, partsNow(ctx), [p.map]) : null),
  sendAll: { label: 'Send all', title: 'Load the kits again, then send the changes of both maps', build: (d, ctx) => M.drumsMessages(d, partsNow(ctx)) },
  toSyx: (d) => [0, 1].flatMap((m) => M.drumEdits(d, m)).flat(), fromSyx: (msgs) => { const m = M.read(msgs); return m.touched.has('drums') ? m.drums : null; },
  toCommon: T.drumsToCommon, fromCommon: T.drumsFromCommon,
};
const system = {
  key: 'system', page: 'Effects and master', icon: '≋', label: 'Effects and master', size: M.SYSTEM, init: M.initSystem, params: SYSTEM, cols: 3, name: () => '', ...reading('system'),
  note: `${readNote} MASTER TUNE and MIDI THRU can be set on the unit only.`,
  sendParam: (p, v) => M.systemMessage(p.f, v),
  sendAll: { label: 'Send all', build: (d) => M.systemMessages(d) },
  toSyx: (d) => M.systemMessages(d).flat(), fromSyx: (msgs) => { const m = M.read(msgs); return m.touched.has('system') ? m.system : null; },
  toCommon: T.effectsToCommon, fromCommon: T.effectsFromCommon,
};

// ------------------------------------------------------------------ files, library
function libraryItems(msgs) {
  const own = msgs.filter((m) => M.isOwn(m) || M.isWrap(m)), m = M.read(own);
  return [['parts', 'Parts'], ['drums', 'Drum maps'], ['system', 'Effects and master']].filter(([k]) => m.touched.has(k)).map(([k, label]) => ({
    key: k, label, name: k === 'parts' ? M.toneName(m.parts[F.bank], m.parts[F.tone]) : '', object: k, data: m[k],
    msgs: k === 'parts' ? M.packed(M.partsMessages(m.parts)) : k === 'system' ? M.systemMessages(m.system) : [0, 1].flatMap((x) => M.drumEdits(m.drums, x)),
  }));
}
/** A file or recorded dump on its way out: the controllers out of their wrapping, the parts on channels of their own first. */
function tidySend(msgs) {
  const own = msgs.filter((m) => M.isOwn(m) || M.isWrap(m));
  if (!own.some(M.isWrap)) return msgs;
  const m = M.read(own), rest = msgs.filter((x) => !own.includes(x)), has = (k) => m.touched.has(k);
  return [...rest, ...(has('system') ? M.systemMessages(m.system) : []), ...(has('parts') ? M.partsMessages(m.parts) : []), ...(has('drums') || own.some((x) => x[7] === 0x7f && x[6] === 0) ? M.drumsMessages(m.drums, m.parts) : [])].map((x) => Uint8Array.from(x));
}
const isReset = (m) => (M.isOwn(m) || (m[0] === 0xf0 && m[1] === 0x41 && m[3] === 0x42)) && m[5] === 0x40 && m[6] === 0 && m[7] === 0x7f;
const skipOnSend = (m) => ((m[1] === 0x7e && m[3] === 0x09) || (isReset(m) && !M.isOwn(m)) ? 'it resets the unit' : null);

function simulate() {
  const m = M.memory(), out = (raw) => {
    if (raw[0] === 0xf0) { if (raw[1] === 0x7e && raw[3] === 0x09 && raw[4] === 1) { m.reset(); upTo(16).forEach((i) => { m.parts[at(i, F.nrpn)] = m.parts[at(i, F.bankSelect)] = 0; }); } else m.sysex(raw); return []; }
    const ch = raw[0] & 15;
    upTo(16).filter((i) => m.parts[at(i, F.channel)] === ch).forEach((i) => m.channel(i, raw[0] & 0xf0, raw[1], raw[2]));
    return [];
  };
  // a small setup of our own, so the demo has something to read
  [[0xc0, 4], [0xc1, 33], [0xc2, 48], [0xc3, 16], [0xb1, 10, 50], [0xb2, 7, 80], [0xb3, 10, 80], M.drumMessage(0, 1, 42, 90), M.drumMessage(0, 2, 42, 84), M.systemMessage(S.chorus, 2)].forEach(out);
  return { handle: out, panel: () => M.bulkDump(m), memory: m };
}

const def = {
  coverage: 'Edits everything MIDI reaches in a GM-1000 (also sold as the Suzuki BH-1000), live: 16 parts, two drum maps, reverb, chorus, master settings. Reads it by the bulk dump of its panel. Checked with its own system ROM 2.10 in an emulator, not on hardware.',
  sysex: { manufacturer: [0x55] }, deviceId: false, identity: false, // it answers no message
  minGap: 1, link: () => ({ key: 'din', label: 'DIN MIDI', gap: 1 }), gapAfter: (b) => wireMs(b.length), // it works a message off faster than DIN brings the next
  unitSetup: [
    { name: 'HOST switch', value: 'MIDI', required: true, where: 'the switch on the back', need: 'everything: in the other positions it listens to its computer socket.' },
    { name: 'Bulk dump', value: 'ALL PARAMETER, when the editor asks', required: true, where: 'ALL MUTE + DISPLAY, DISPLAY, PARAMETER <, then DATA >', need: 'reading.', more: 'Nothing on MIDI can ask for it. Press ALL MUTE to leave the page.' },
    { name: 'MIDI THRU', value: 'OFF', where: 'ALL MUTE + DISPLAY, then DISPLAY twice', need: 'keeping what the editor sends from coming back.' },
  ],
  panelDump: { text: DUMP_STEPS, quiet: 2500 },
  rebuildDump: (shorts) => { const msgs = M.wrapShorts(shorts); return msgs.length ? { msgs } : null; },
  tidySend, skipOnSend, describe: M.describe, recognise: (m) => (M.isOwn(m) && !isReset(m)) || M.isWrap(m), isOwn: (m) => M.isOwn(m) || M.isWrap(m), isRequest: () => false,
  simulate, libraryItems,
  objects: [parts, drums, system],
  midiNotes: [
    'Bank (controller 0) and program change select a sound; a bank the program does not have plays the next lower one. RX.BANKSEL must be ON.',
    'Controllers per channel: 1, 7, 10, 11, 64, 91 (reverb), 93 (chorus). Controller 92 sets the chorus to LESLIE F, or LESLIE S at 0.',
    'With RX.NRPN ON: vibrato, filter, envelope and drum settings by NRPN. A General MIDI reset switches RX.NRPN and RX.BANKSEL off.',
    'What it is set to stays when it is switched off. ALL MUTE held at power-on sets everything back.',
  ],
};
def._test = { listen, isWhole, tidySend, libraryItems, parts, drums, system, partsNow };
export default def;
