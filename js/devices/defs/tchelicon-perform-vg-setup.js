// TC-Helicon Perform-VG: the controls of the setup, which is the whole sound of the unit, and the translator, for the unit of tchelicon-vl2-common.js.
// A setting is known by its name in tchelicon-perform-vg-table.js. What each does was read in the unit's own program (docs/devices/tchelicon-perform-vg.md).
import { emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { AT, clampTo, range } from './tchelicon-vl2-common.js';
import { FAMILY, INFERRED } from './tchelicon-play-preset.js';
import { numberIn, shape } from './tchelicon-vl2-preset.js';

const ONOFF = [[0, 'Off'], [1, 'On']];
/** The harmony styles as the rest of the family names them; Bass has no style of its own there. */
const VOICES = ['HIGH & LOW', 'HIGH', 'HIGH & HIGHER', 'HIGHER', 'OCTAVE UP', 'OCT DOWN & HIGH', 'OCTAVE DOWN', 'OCT DOWN & UP', 'OCTAVE DOWN', 'HIGHER & LOWER', 'LOWER', 'LOWER & LOW', 'LOW'], STEPS = [[4, -5], [4], [4, 7], [7], [12], [-12, 4], [-12], [-12, 12], [-12], [7, -9], [-9], [-9, -5], [-5]];
const ECHO = ['CLASSIC SLAP', 'EIGHTH', 'QUARTER'], ECHO_MS = [110, 250, 500], ROOM = ['SNAPPY ROOM', 'MUSIC CLUB', 'SOFT HALL'], REV_S = [0.8, 1.2, 2.2], CHO = ['CHORUS', 'FLANGER', 'DETUNE'];
/** BodyRez sets the threshold and the make-up gain of the guitar compressor, for each amount. */
const THRESHOLD = [0, -2, -3, -4, -5, -7, -8, -9, -10, -12, -13, -14, -15], MAKEUP = [0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3];

export function makeVgControls(u) {
  const { PRESET, SETUP, atSetup, setupVal, setSetup, textFor, cleanSetup, initSetup, initPreset } = u, params = [], get = (d, r) => setupVal(d, atSetup(r)), put = (d, r, v) => { const i = atSetup(r); setSetup(d, i, clampTo(v, SETUP[i][1], SETUP[i][2])); };
  /** "on.rev On; rev.style Style" and so on, into one group. */
  const S = (group, section, text, more = {}) => text.split(';').forEach((s) => { const m = /^\s*(\S+)\s+(.*?)\s*$/.exec(s), role = m[1], i = atSetup(role); params.push({ key: `s.${role}`, label: m[2], section, group, index: i, id: SETUP[i][0], ...shape(u, SETUP[i], more[role] || {}), get: (d) => setupVal(d, i), set: (d, v) => { setSetup(d, i, v); if (/^(body|pitch|btn)/.test(role)) fixSetup(d); } }); });
  const on = (r, help) => ({ [r]: { options: ONOFF, ...(help ? { help } : {}) } }), many = (l, m) => Object.fromEntries(l.map((r) => [r, m]));

  S('Harmony', 'lead', 'on.harm On; harm.style Style; harm.level Level', { ...on('on.harm', 'The unit finds the chord in the guitar, in Aux or with its own microphone'), 'harm.style': { control: 'list' } });
  S('Reverb', 'lead', 'on.rev On; rev.style Style; rev.level Level', { ...on('on.rev'), 'rev.style': { help: 'Also for the reverb of the guitar' } });
  S('Echo', 'lead', 'on.delay On; delay.style Style; delay.level Level', { ...on('on.delay'), 'delay.style': { help: '1/8 and 1/4 note follow the button Tap' } });
  S('Tone', 'lead', 'tone.on On; tone.style Style; pitch Pitch correction', { ...on('tone.on', 'Equalizer, compressor, de-esser and gate'), 'tone.style': { control: 'list' }, pitch: { help: 'Moves the voice to the nearest note. 0 %: off' } });
  S('Mix', 'lead', 'mix.harm Harmony mix; mix.dr Echo and reverb mix; lead.mute Lead mute; lead.delay Lead delay', { 'mix.harm': { help: 'On top of the level of the harmony. No button of the unit reaches it' }, 'mix.dr': { help: 'On top of the levels of echo and reverb. No button of the unit reaches it' }, ...on('lead.mute', 'Takes your dry voice out of the mix. No button of the unit reaches it'), 'lead.delay': { help: 'Holds the voice back, in time with the harmony. No button of the unit reaches it' } });
  S('Anti-feedback', 'lead', 'afb On; afb.hold Hold the filters', { ...on('afb', 'Finds notes that whistle and cuts them, for the microphone'), ...on('afb.hold', 'The unit keeps the cuts it has and looks for no new ones. Not heard on a unit yet') });
  S('Guitar chorus', 'guitar', 'on.gmod On; gmod.style Style; gmod.level Level', on('on.gmod'));
  S('Guitar echo', 'guitar', 'on.gdelay On; gdelay.style Style; gdelay.level Level', on('on.gdelay'));
  S('Guitar reverb', 'guitar', 'on.grev On; grev.level Level', on('on.grev', 'Its style is that of the reverb for the voice'));
  S('Guitar', 'guitar', 'gt.level Guitar level; gt.phase Phase invert', on('gt.phase', 'Helps against feedback of the guitar'));
  S('BodyRez', 'guitar', 'body On; body.amount Amount; comp.ratio Compressor ratio; comp.attack Compressor attack; comp.release Compressor release', { ...on('body', 'Makes the sound of a guitar pickup more natural'), 'body.amount': { help: 'Also sets the threshold and gain of the compressor' }, 'comp.attack': { help: 'In steps. No button of the unit reaches it' }, 'comp.release': { help: 'In steps. No button of the unit reaches it' } });
  S('Input', 'inout', 'mic.gain Microphone gain; phantom Phantom power; room.mic Gain of the built-in microphone', { 'mic.gain': { help: 'In steps. The unit can find it by itself' }, ...on('phantom', 'For condenser microphones, and for the buttons of a TC-Helicon microphone'), 'room.mic': { help: 'The small microphone on the front, for chords in the room' } });
  S('Output', 'inout', 'out.level Main output level; phones.level Headphone level', { 'out.level': { help: 'What the control knob changes first' } });
  S('Unit', 'inout', 'tune Tuning; bright Button brightness');
  const HARMONY = u.textsOf(SETUP[atSetup('harm.style')]), keys = { control: 'list', options: [[0, 'Nothing'], ...HARMONY.map((t, i) => [i << 8 | 1, `Harmony: ${t}`]), [5, 'Reverb'], [6, 'Echo'], [4, 'Guitar chorus'], [3, 'Guitar echo'], [2, 'Guitar reverb'], [7, 'Guitar boost, 6 dB'], [10, 'Guitar phase invert'], [8, 'Tap tempo'], [9, 'Talk']] };
  /** In the order in which the unit keeps them. */
  const BUTTONS = ['mp75', 'right', 'bottom', 'left', 'top'].map((k) => `btn.${k}`).concat(range(3).map((i) => `btn3.${i + 1}`), range(6).map((i) => `btn6.${i + 1}`)), switches = (n) => range(n).map((i) => `btn${n}.${i + 1} Switch-${n}: switch ${i + 1}`).join('; ');
  S('Switch-3', 'switches', switches(3), many(BUTTONS, keys)); S('Switch-6', 'switches', switches(6), many(BUTTONS, keys));
  S('Microphone buttons', 'switches', 'mic.mode Mic Control; btn.mp75 MP-75 button; btn.top MP-76 top; btn.left MP-76 left; btn.right MP-76 right; btn.bottom MP-76 bottom', { ...many(BUTTONS, keys), 'mic.mode': { help: 'For TC-Helicon microphones with buttons. It works with phantom power on' } });
  /* No button and no manual for these: the page says it. */
  params.filter((p) => /^s\.(tune|lead\.delay|mix\.|comp\.)/.test(p.key)).forEach((p) => { p.help = `${p.help ? `${p.help}. ` : ''}${INFERRED}`; });
  /** What the unit works out itself when one value changes: the compressor from BodyRez, pitch correction on, and a mark for each button that is Tap tempo. */
  function fixSetup(d) { const n = get(d, 'body') ? get(d, 'body.amount') : 0; put(d, 'comp.threshold', THRESHOLD[n]); put(d, 'comp.makeup', MAKEUP[n]); put(d, 'pitch.on', +(get(d, 'pitch') > 0)); put(d, 'tap.mask', BUTTONS.reduce((m, r, i) => m | (get(d, r) === 8 ? 2 << i : 0), 1)); return d; }
  const SETUP_SECTIONS = Object.entries({ lead: 'Voice', guitar: 'Guitar', inout: 'Input and output', switches: 'Switches' }).map(([key, label]) => ({ key, label })), SETUP_LAYOUT = [...new Set(params.map((p) => p.group))].map((group) => ({ group }));

  // ---------------------------------------------------------------- translator: effects with their style and level; from the Play family by the names of its values
  const linear = (v) => 10 ** (Math.min(0, v) / 20), dB = (x) => 20 * Math.log10(Math.max(0.001, Math.min(1, x))), near = (l, x) => l.reduce((b, v, k) => (Math.abs(v - x) < Math.abs(l[b] - x) ? k : b), 0), NAME = 'Perform-VG', text = (d, r) => textFor(SETUP[atSetup(r)], get(d, r)).trim();
  const HEAD = initPreset(NAME).subarray(0, AT.values), state = (d, r) => (get(d, r) ? 'ON' : 'OFF');
  const shared = (d) => ({ ...Object.fromEntries(['on.harm', 'on.rev', 'on.delay', 'on.gmod', 'on.gdelay', 'on.grev'].map((r) => [r, state(d, r)])), 'harm.style': VOICES[get(d, 'harm.style')], 'rev.style': ROOM[get(d, 'rev.style')], 'delay.style': ECHO[get(d, 'delay.style')], ...Object.fromEntries(['harm.level', 'rev.level', 'delay.level', 'gmod.level', 'gdelay.level', 'grev.level'].map((r) => [r, text(d, r)])) });
  function toCommon(d0) {
    const d = cleanSetup(d0), e = {}, at = (r) => get(d, r), voice = (r, g) => (at(`on.${r}`) || !at(`on.${g}`) ? r : g);
    if (at('on.harm')) e.harmonizer = { type: 'Chord', level: linear(at('harm.level')), voices: STEPS[at('harm.style')].map((semitones) => ({ semitones, level: 1 })) }; if (at('on.rev') || at('on.grev')) e.reverb = { type: ROOM[at('rev.style')], time: REV_S[at('rev.style')], level: linear(at(`${voice('rev', 'grev')}.level`)) };
    if (at('on.delay') || at('on.gdelay')) { const r = voice('delay', 'gdelay'); e.delay = { type: 'DELAY', time: ECHO_MS[at(`${r}.style`)] / 1000, feedback: 0.25, level: linear(at(`${r}.level`)) }; } if (at('on.gmod')) e.chorus = { type: CHO[at('gmod.style')], level: linear(at('gmod.level')) };
    return { model: 1, kind: 'effect', name: NAME, effects: e, extra: { family: FAMILY, model: u.MODEL, data: Array.from(d), head: Array.from(HEAD), values: shared(d), match: hashBytes(d) } };
  }
  /** Phantom power stays as the base has it: a sound from a library does not switch it. */
  const safe = (d, base) => { put(d, 'phantom', base ? get(base, 'phantom') : 0); return fixSetup(d); };
  const reverb = (t) => (/hall|church|cathedral|plate|large|arena|chapel|warehouse/i.test(t) ? 2 : /club|chamber|spring|medium/i.test(t) ? 1 : 0), chorus = (t) => (/flang/i.test(t) ? 1 : /detune|thick|micro/i.test(t) ? 2 : 0), echo = (t) => (/slap/i.test(t) ? 0 : /eighth|1\/8|sixteenth|triplet/i.test(t) ? 1 : 2);
  function fromFamily(x, base) {
    const d = cleanSetup(base || initSetup()), r = emptyReport(), v = x.values, is = (q) => (typeof q === 'number' ? q % 2 === 1 : /^(on$|hit-)/i.test(String(q || '').trim())), level = (role) => { if (v[role] !== undefined) { const n = numberIn(v[role]); put(d, role, n === null ? -30 : n); } };
    for (const k of ['harm', 'rev', 'delay', 'gmod', 'gdelay', 'grev']) { put(d, `on.${k}`, +is(v[`on.${k}`])); level(`${k}.level`); } const h = String(v['harm.style'] ?? ''), k = VOICES.lastIndexOf(h); if (k >= 0) put(d, 'harm.style', k); else if (h) r.dropped.push('Harmony: Style'); if (v['rev.style']) put(d, 'rev.style', reverb(v['rev.style'])); if (v['delay.style']) put(d, 'delay.style', echo(v['delay.style'])); if (v['gmod.style']) put(d, 'gmod.style', chorus(v['gmod.style']));
    r.mapped.push('Voice effects', 'Guitar effects'); r.approximated.push('Styles: the nearest of three'); for (const [q, t] of [['on.mod', 'Mod'], ['on.dbl', 'Double'], ['on.tr', 'Transducer'], ['on.ht', 'HardTune']]) if (is(v[q])) r.dropped.push(t); return { data: safe(d, base), report: tidy(r) };
  }
  function fromCommon(c, base) {
    const r = emptyReport(), x = c?.extra; if (x?.family === FAMILY) { if (x.model === u.MODEL && Array.isArray(x.data) && x.data.length === u.SETUP_SIZE) { r.mapped.push('Setup (exact, phantom power stays)'); return { data: safe(cleanSetup(Uint8Array.from(x.data)), base), report: tidy(r) }; } if (x.values) return fromFamily(x, base); }
    const d = cleanSetup(base || initSetup()), fx = c?.effects || {}, used = new Set(), level = (role, q) => { if (Number.isFinite(q)) put(d, role, dB(q)); }, on = (role, q) => put(d, `on.${role}`, +((q.level ?? 1) > 0)), h = fx.harmonizer, want = Array.isArray(h?.voices) ? h.voices.map((v) => v?.semitones).filter(Number.isFinite).slice(0, 2) : [];
    if (h) { if (want.length) { const far = (s) => 100 * Math.abs(s.length - want.length) + want.reduce((a, w, k) => a + Math.abs(w - (s[k] ?? 0)), 0); put(d, 'harm.style', near(STEPS.map(far), 0)); } on('harm', h); level('harm.level', h.level); used.add('harmonizer'); r.approximated.push('Harmony: the nearest style and the level'); }
    if (fx.reverb) { const q = fx.reverb; on('rev', q); put(d, 'rev.style', q.type ? reverb(String(q.type)) : near(REV_S, q.time ?? 1)); level('rev.level', q.level); used.add('reverb'); r.approximated.push('Reverb: the nearest style and the level'); }
    if (fx.delay) { const q = fx.delay; on('delay', q); if (Number.isFinite(q.time)) put(d, 'delay.style', near(ECHO_MS, 1000 * q.time)); level('delay.level', q.level); used.add('delay'); r.approximated.push('Echo: the nearest style and the level'); }
    if (fx.chorus) { const q = fx.chorus; on('gmod', q); put(d, 'gmod.style', chorus(String(q.type || ''))); level('gmod.level', q.level); used.add('chorus'); r.approximated.push('Chorus: for the guitar only, the nearest style and the level'); }
    for (const k of Object.keys(fx)) if (!used.has(k)) r.dropped.push(`Effect ${k}`); if (!used.size) r.dropped.push('Nothing in the source sound that this unit has: the setup keeps its values'); return { data: safe(d, base), report: tidy(r) };
  }
  const shown = new Set(params.map((p) => p.index)), derived = ['comp.threshold', 'comp.makeup', 'pitch.on', 'tap.mask', 'gt.now'].map(atSetup);
  return { presetParams: [], byRole: new Map(), SECTIONS: [], LAYOUT: [], GROUPS: {}, setupParams: params, SETUP_SECTIONS, SETUP_LAYOUT, SETUP_GROUPS: {}, SETUP_DERIVED: new Set(derived), KEPT: range(PRESET.length), SETUP_KEPT: range(SETUP.length).filter((i) => !shown.has(i)), LOADS: new Set(), SETUP_LOADS: new Set(), SETUP_TOUCHES: new Set(), sync: (d) => d, fixSetup, SETUP_ALSO: (i) => (BUTTONS.some((r) => atSetup(r) === i) ? [atSetup('tap.mask')] : []), toCommon, fromCommon, nameOf: () => NAME };
}
