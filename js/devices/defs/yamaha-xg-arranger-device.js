// The editors of Yamaha's Clavinova CVP and PSR arranger keyboards, one factory: arrangerDevice(model) builds the definition from the model's tables
// (yamaha-xg-arranger.js) and its own messages (yamaha-xg-arranger-own.js). From Yamaha's Data Lists only (docs/devices/yamaha-cvp-209.md).
import { arrangerTables, insAt } from './yamaha-xg-arranger.js';
import { isOwnMessage, panelPage, SECTIONS, stopsUnit, voicePage } from './yamaha-xg-arranger-own.js';
import { arrangerSimulator } from './yamaha-xg-arranger-sim.js';
import { xgEditor } from './yamaha-xg-editor.js';
import { xgTranslator } from './yamaha-xg-translate.js';

const LIVE = 'Live over MIDI.', range = (n) => Array.from({ length: n }, (_, i) => i);
const LED_209 = ['Off', 'On, no sound', 'On, with sound'], LED_309 = ['Off, with sound', 'On, no sound', 'On, with sound', 'Off, no sound'];
const DEPTHS_209 = [[0, 'Variation Send Level', 127, 0], [1, 'Dry Level', 127, 127]], STRING = [2, 'String Resonance Depth', 0x48, 0], SAMPLES = [[3, 'Sustain Sample Depth', 0x48, 0], [4, 'Key Off Sampling Depth', 0x50, 0]], SOFT = [5, 'Soft Pedal Depth', 0x7f, 64];
/** The CP300's four, by its manual: 64 is the voice's own value. */
const DEPTHS_CP = [[2, 'String Resonance Depth', 0x48, 64], [3, 'Sustain Sampling Depth', 0x48, 64], [4, 'Key-off Sampling Depth', 0x50, 64], [5, 'Soft Pedal Depth', 0x7f, 64]];
/** The CVP-609 and the CVP-709 take no Intro D and no Ending D. */
const SECTIONS_LATE = SECTIONS.filter(([v]) => v !== 3 && v !== 35);
/** What the generations have. */
export const GENERATION = {
  209: { offsets: false, led: LED_209, natural: true, depths: DEPTHS_209, wave: 'Tone Wheel', harmonyParts: ['Main', 'Layer', 'Left', 'Upper'], chordNote: true },
  /** PSR-8000 (1997): 16 parts without AC1, AC2, velocity limits and pitch EG; its DSP 3 is the variation block, DSP 4-7 the insertion blocks. */
  8000: {
    offsets: false, omit: [0x30, 0x31, 0x32, 0x33, 0x34, ...range(11).map((i) => 0x36 + i), ...range(20).map((i) => 0x53 + i), ...range(6).map((i) => 0x69 + i)], controllers: 3, dsp: 3, starts: { reverb: [1, 0], chorus: [65, 0], variation: [5, 0] },
    wave: 'Tone Wheel', drawbars: 7, volume: 8, volumeMax: true, noFoot: "1 3/5'", depths: [], switches: true, sectionsAB: true, docPlay: true, harmonyDepths: true, harmonyParts: [[0, 'Right 1'], [1, 'Right 2'], [2, 'Left'], [3, 'Lead'], [4, 'Upper']],
  },
  psr: { offsets: false, wave: 'Tone Wheel', harmonyParts: ['Main', 'Layer', 'Left', 'Upper'], depths: [] },
  709: { gm2: true, late: true, stops: true, led: LED_309, wave: 'Vintage', wave3: 'Euro', drawbars: 8, volume: 9, harmonyParts: ['Right 1', 'Right 2', 'Left', 'Upper'], depths: [STRING, ...SAMPLES, SOFT], sections: SECTIONS_LATE, drumStart: [64, 64, 127, 0, 64, 127, 0, 127, 1, 0, 1, 64, 64, 64, 64, 64] },
  /** Stage piano CP300: no style, chord or microphone; its own bulk dumps carry performances and voice settings. */
  cp300: { offsets: false, ownNames: true, drumEq: true, mic: false, harmony: false, panel: false, depths: DEPTHS_CP, depthNames: { page: 'Piano', label: 'Piano voices', group: 'Piano voices', note: 'For a channel that plays a piano voice of the panel. 64 is the voice\'s own value.' } },
  309: { gm2: true, led: LED_309, wave: 'Vintage', drawbars: 8, volume: 9, harmonyParts: ['Right 1', 'Right 2', 'Left', 'Upper'], depths: [STRING, ...SAMPLES, SOFT] },
};
/** The keyboard parts in the message 50 08, as the programs of the CVP-309 and the PSR-3000 number them. */
export const PANEL_PARTS = [[0, 'Right 1'], [1, 'Right 2'], [3, 'Left']];
export const DEPTHS = { all: [STRING, ...SAMPLES, SOFT], samples: [...SAMPLES, SOFT], soft: [SOFT] };

/** The translators see the types by the names and labels they look for. */
function translators(X, id, name, same, sameFx) {
  const nick = { reverb: [['HALL 1', /^HALL/i], ['ROOM 1', /^ROOM/i], ['STAGE 1', /^STAGE/i], ['PLATE', /^PLATE/i, /PLATE/]], chorus: [['CHORUS 1', /^CHORUS/i], ['CELESTE 1', /^CELESTE/i], ['FLANGER 1', /^FLANGER/i]], variation: [['DELAY L,R', /^DELAY ?L,?R/i]] };
  const EFFECT_TYPES = Object.fromEntries(Object.entries(X.EFFECT_TYPES).map(([k, list]) => [k, [...(nick[k] ?? []).map(([n, re, or = re]) => { const t = list.find((x) => re.test(x[2])) ?? list.find((x) => or.test(x[2])) ?? list.find((x) => x[0]) ?? list[0]; return [t[0], t[1], n, ...t.slice(3)]; }), ...list]]));
  const fxParam = (...a) => { const p = X.fxParam(...a); return p && /^(Lch )?Feedback Level/.test(p.label) ? { ...p, label: 'FB Level' } : p; };
  // a reverb without a Reverb Time (the CVP-709's piano reverbs) has no common form
  const typeOf = (kind, d) => { const t = X.typeOf(kind, d); return kind === 'reverb' && t && !t[5].some((p) => p[1] === 'Reverb Time') ? null : t; };
  const T = { ...X, EFFECT_TYPES, fxParam, typeOf }, sounds = xgTranslator({ X: T, family: id, name, relatives: same }), fx = xgTranslator({ X: T, family: id, name, relatives: sameFx });
  return { ...sounds, effectsToCommon: fx.effectsToCommon, effectsFromCommon: fx.effectsFromCommon };
}

/** model: { id, name, gen (GENERATION), data, mask, fx, insertions, fullInsertions, eq, partEq, mic, harmony, drawbars, volume, noFoot, depths, same: ids with the same voices,
 *  sameFx: ids with the same effect lists, coverage: more of the text, source: what it was made from, stays: what no message reaches, unitSetup: its own list, panel: false without style and
 *  chord messages, openBanks: number fields for the bank, for a unit whose panel voices no document lists, isDump(raw): its own bulk dumps, which can be kept and sent back, dumpLabel: their name, eqHeld: true for one that keeps its master EQ against MIDI, kitStays: true for one whose drum setups do not follow a new kit, panelParts: PANEL_PARTS, harmonyEcho: true for the late units' Harmony/Echo settings, panelMore: facts for the late units' other settings (yamaha-xg-arranger-late.js), styles: STYLES of the unit, stops: true for one with messages that stop or restart it } */
export function arrangerDevice(m) {
  const model = { eq: true, partEq: true, mic: true, harmony: true, ...GENERATION[m.gen], ...m }, { id, name } = model, X = arrangerTables(model), T = translators(X, id, name, model.same ?? [], model.sameFx ?? []);
  const labels = { system: 'System', effects: 'Effects', parts: 'Parts 1-16', drums: 'Drum setups 1-2', ...(model.mic ? { mic: 'Microphone' } : {}) };
  const XG = xgEditor({ X, name, labels }), { readObject, request } = XG;
  const files = (key) => { const f = XG.files(key); return { ...f, sendAll: { ...f.sendAll, memory: false, title: `Send this page to the ${name}; nothing is stored` } }; };
  const page = (key, o) => ({ key, label: labels[key], autoLoad: true, init: X.INIT[key], fetch: (api) => readObject(api, key), params: X.PARAMS[key], sendParam: X.sendParam, ...files(key), note: LIVE, ...o });
  const OWN = [...(model.drawbars || model.depths.length ? [voicePage(model, name)] : []), ...(model.panel === false ? [] : [panelPage(model, name)])], isDump = model.isDump ?? (() => false);

  const never = (raw) => (X.isTestStart(raw) ? 'a message for a test program' : model.stops ? stopsUnit(raw) : null);
  const skipOnSend = (raw) => never(raw) ?? (X.isXg(raw) && X.parseXg(raw)?.addr[0] === 1 ? 'the model name (read only)' : null);
  function libraryItems(msgs) {
    msgs = msgs.filter((x) => !never(x)); const mine = msgs.filter(isOwnMessage), dumps = msgs.filter(isDump), rest = msgs.filter((x) => !isOwnMessage(x) && !isDump(x)), items = rest.length ? XG.libraryItems(rest) : [];
    if (dumps.length) items.push({ key: 'dumps', label: model.dumpLabel, name: '', object: null, msgs: dumps });
    return mine.length ? [...items, { key: 'own', label: model.panel === false ? 'Piano voice depths' : model.drawbars ? 'Organ Flutes and panel messages' : 'Panel messages', name: '', object: null, msgs: mine }] : items;
  }
  const sections = [{ key: 'reverb', label: 'Reverb' }, { key: 'chorus', label: 'Chorus' }, { key: 'variation', label: X.dspName(-1) }, ...range(X.INSERTIONS).map((i) => ({ key: `insert${i + 1}`, label: X.dspName(i) })), ...(model.eq ? [{ key: 'eq', label: 'Master EQ' }] : [])];
  const pieces = ['system', model.ownNames ? `reverb, chorus, variation and ${X.INSERTIONS} insertion effects` : `reverb, chorus${X.INSERTIONS ? ` and DSP ${X.DSP}-${X.DSP + X.INSERTIONS}` : ' and DSP'}`, ...(model.eq ? ['master EQ'] : []), 'the 16 parts', ...(model.mic ? [model.harmony ? 'the microphone with the vocal harmony' : 'the microphone'] : []), 'the two drum setups', ...(model.drawbars ? ['Organ Flutes'] : []), ...(model.panel === false ? ['the depths of the piano voices'] : [model.styles ? `styles, their sections, tempo and chords${model.harmonyEcho ? ', Harmony/Echo' : ''}${model.panelMore ? ', split points' : ''}${model.panelMore?.pads ? ', Multi Pad banks' : ''}${model.panelMore?.cvp ? ', Master Compressor' : ''}` : model.chords === false ? 'style sections and tempo' : 'style sections, tempo and chords'])];
  return {
    fromDocs: true,
    coverage: `Edits the ${name}'s sound engine live: ${pieces.slice(0, -1).join(', ')} and ${pieces.at(-1)}. ${model.coverage ?? ''}${model.stays ?? 'Registrations, styles, songs and user voices stay on the unit: Yamaha publishes no messages for them.'} ${model.source ?? 'Made from Yamaha\'s Data List'}, not checked on a unit.`,
    sysex: { manufacturer: [X.YAMAHA], deviceIdDefault: 0 },
    minGap: 10,
    gapAfter: (raw) => (X.isXg(raw) && ((raw[2] & 0xf0) === 0 || raw[6] === 0x7e) ? 60 : 0),
    unitSetup: model.unitSetup ?? [
      { name: 'SysEx Receive', value: 'On', need: 'everything this editor does.', required: true },
      { name: 'SysEx Transmit', value: 'On', need: 'the editor to follow changes on the panel.' },
      { name: 'Chord SysEx Receive', value: 'On', when: 'for the page Panel', need: 'the chords of the page Panel.' },
    ],
    recognise: (raw) => { const x = X.parseXg(raw); return !!x && !!X.placeOf(x.addr); },
    isOwn: (raw) => X.isXg(raw) || isOwnMessage(raw) || isDump(raw),
    isRequest: (raw) => raw?.length === 8 && raw[0] === 0xf0 && raw[1] === X.YAMAHA && [0x20, 0x30].includes(raw[2] & 0xf0) && raw[3] === X.XG,
    simulate: () => arrangerSimulator(X, name.split(' /')[0]),
    neverSend: never, skipOnSend, libraryItems,
    requests: [request('Model name', [1, 0, 0]), request('System', [0, 0, 0]), request('Reverb', [2, 1, 0]), request('Chorus', [2, 1, 0x20]), request(X.dspName(-1), [2, 1, 0x40]), request('Part 1', [8, 0, 0])],
    fullDump: XG.fullDump,
    connectTasks: [{ label: `Following the ${name}`, run: XG.follow }],
    groove: { pages: ['mixer'], mixer: { object: 'parts', label: (i) => X.partLabel(i) } },
    objects: [
      page('parts', {
        page: 'Parts', icon: '▦', size: X.PARTS * X.PART_SIZE, cols: 3, sections: range(16).map((p) => ({ key: `p${p}`, label: X.partLabel(p) })), sectionLabel: 'Part', toCommon: T.partsToCommon, fromCommon: T.partsFromCommon,
        multi: {
          page: 'MIDI channels', label: 'Parts', count: 16, section: (i) => `p${i}`, partLabel: X.partLabel, channels: X.CHANNELS.slice(0, 16),
          columns: [
            { label: 'Channel', params: ['Channel'], role: 'channel' }, { label: 'Bank', params: ['Bank'] }, { label: 'Voice', params: ['Voice'], role: 'patch' }, { label: 'Volume', params: ['Volume'], role: 'level' }, { label: 'Pan', params: ['Pan'], role: 'pan' },
            { label: 'Reverb', params: ['Reverb Send'], role: 'send' }, { label: 'Chorus', params: ['Chorus Send'], role: 'send' }, { label: 'Variation', params: ['Variation Send'], role: 'send' }, { label: 'Note shift', params: ['Note Shift'], role: 'keyShift' },
          ],
          on: (i, d) => d[i * X.PART_SIZE + 4] < 16, note: 'The 16 parts that songs and MIDI channels play.',
        },
      }),
      page('effects', {
        page: 'Effects', icon: '≋', size: X.EFFECTS_ALL, cols: 3, sections, sectionLabel: 'Effect', toCommon: T.effectsToCommon, fromCommon: T.effectsFromCommon,
        note: `${LIVE} After a new type the page asks the ${name} for its values. A voice ${model.panel === false ? '' : 'or a style '}brings effects of its own.${model.eqHeld ? ` The ${name} answers for its master EQ, but keeps the setting of its own Master EQ page.` : ''}`,
      }),
      ...(model.mic ? [page('mic', { page: 'Microphone', icon: '◉', size: X.MIC_SIZE, cols: 3, mainlib: false })] : []),
      page('drums', {
        page: 'Drum setup', icon: '▤', size: 2 * X.DRUM_SIZE, cols: 4, autoLoad: false, kit: model.kitStays ? { ...XG.KIT, note: 'These settings stay when a part takes another kit.' } : XG.KIT, toCommon: (d) => T.drumsToCommon(d), fromCommon: (c, base) => T.drumsFromCommon(c, base),
        note: `${LIVE} The kits of the parts set to DRUMS1 and DRUMS2, one row per instrument.`,
      }),
      ...OWN,
      page('system', { page: 'System', icon: '⚙', size: X.SYSTEM_SIZE, mainlib: false }),
    ],
    _test: { X, insAt },
  };
}
