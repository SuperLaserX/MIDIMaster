// Yamaha HS-4 to HS-8: a registration's 67 bytes as settings. Every bit was found by pressing the unit's own buttons and reading
// its registration (tests/yamaha-hs8-emu.test.js). A section's button counts from the last one (the one with a dot: 0) to the
// first. docs/devices/yamaha-hs8.md.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { hashBytes } from './translate-helpers.js';
import { HS8, KEEP, REG, TEMPO, clamp, seq } from './yamaha-hs8-format.js';
import { RHYTHMS, RHYTHM_BUTTONS, VOICES } from './yamaha-hs8-data.js';

const opts = (l) => l.map((t, i) => [i, t]), OFF_ON = opts(['Off', 'On']);
/** Button names, first to last, as [value, text]: the last has the dot. */
const buttons = (l, dot = true) => l.map((t, i) => [l.length - 1 - i, dot && i === l.length - 1 ? `${t} / dotted` : t]);
const VOICE_LIST = VOICES.map((t, i) => [i, i ? `${i} ${t}` : t]);
const [HS4, HS5, HS6, HS7] = [0, 1, 2, 3];
// what each model has: HS-4 HS-5 HS-6 HS-7 HS-8
const HAS = { upperCombi: [HS6, HS7, HS8], lowerCombi: [HS7, HS8], percussive: [HS5, HS6, HS7], awm: [HS8], flanger: [HS5, HS6, HS7, HS8], orchFlanger: [HS6, HS7, HS8], rhythmBalance: [HS5, HS6, HS7, HS8], orchOn: [HS5, HS6, HS7, HS8], combiEffect: [HS6, HS7, HS8], wheels: [HS8] };
export const has = (what, model) => HAS[what].includes(model);
const UPPER4 = buttons(['Strings', 'Brass', 'Wood', 'Vocal']), UPPER6 = buttons(['Strings', 'Brass 1', 'Brass 2', 'Wood', 'Vocal', 'Combi.']);
const LOWER4 = buttons(['Strings', 'Brass 1', 'Brass 2', 'Vocal']), LOWER6 = buttons(['Strings', 'Brass 1', 'Brass 2', 'Vocal', 'Combi. 1', 'Combi. 2']);
const COMBI = buttons(['1', '2', '3', '4']), LEAD = buttons(['Flute', 'Oboe', 'Trumpet', 'Trombone']), PERC = buttons(['Piano', 'Vibraphone', 'Jazz Guitar', 'Guitar']), BASS = buttons(['Contra Bass 1', 'Contra Bass 2', 'Elec. Bass', 'Tuba']);
const AWM = buttons(['Piano', 'Strings', 'Pipe Organ', 'Brass'], false), AWM_BASS = buttons(['Wood Bass', 'String Bass'], false), ARP = buttons(['1', '2', '3', '4'], false);
export const upperButtons = (model) => (model <= HS5 ? UPPER6 : UPPER4), lowerButtons = (model) => (model <= HS6 ? LOWER6 : LOWER4);

const DOT = 'What the dotted button plays: its own voice, one of the voice menu, or a user voice.';
function params(modelOf) {
  const ps = [], P = (key, label, group, section, offset, more = {}) => {
    const { on, by, ...rest } = more; // (on: which models have it; by: a list that depends on the model)
    if (rest.options === undefined && rest.min === undefined) { rest.bits ??= 1; rest.options = OFF_ON; }
    ps.push({ key, label, group, section, offset, ...rest, ...(on || by ? { dynamic: (_d, ctx) => { const m = modelOf(ctx); return { ...(on ? { hidden: !HAS[on].includes(m) } : {}), ...(by ? { options: by(m) } : {}) }; } } : {}) });
  };
  const bit = (key, label, group, section, offset, shift, more) => P(key, label, group, section, offset, { shift, bits: 1, ...more });
  const vol = (key, label, offset, more) => P(key, label, 'Volumes', 'levels', offset, { min: 0, max: 127, ...more });
  const step = (key, label, group, section, offset, shift, more) => P(key, label, group, section, offset, { shift, bits: 3, min: 0, max: 4, ...more });
  const dotted = (key, group, offset, more) => P(key, 'Dotted button', group, 'voices', offset, { options: VOICE_LIST, help: DOT, ...more });

  const UO = 'Upper Orchestra', LO = 'Lower Orchestra', UC = 'Upper Combination', LC = 'Lower Combination';
  bit('uoOn', 'On', UO, 'voices', 0x00, 4, { on: 'orchOn' }); P('uo', 'Voice', UO, 'voices', 0x01, { shift: 3, bits: 3, options: UPPER4, by: upperButtons }); dotted('uoDot', UO, 0x10);
  bit('loOn', 'On', LO, 'voices', 0x00, 5, { on: 'orchOn' }); P('lo', 'Voice', LO, 'voices', 0x01, { bits: 3, options: LOWER4, by: lowerButtons }); dotted('loDot', LO, 0x11);
  bit('ucOn', 'On', UC, 'voices', 0x00, 6, { on: 'upperCombi' }); P('uc', 'Voice', UC, 'voices', 0x02, { shift: 2, bits: 2, options: COMBI, on: 'upperCombi' }); dotted('ucDot', UC, 0x12, { on: 'upperCombi' });
  bit('lcOn', 'On', LC, 'voices', 0x00, 7, { on: 'lowerCombi' }); P('lc', 'Voice', LC, 'voices', 0x02, { bits: 2, options: COMBI, on: 'lowerCombi' }); dotted('lcDot', LC, 0x13, { on: 'lowerCombi' });
  bit('leadU', 'On upper keys', 'Lead', 'voices', 0x00, 2); bit('leadL', 'On lower keys', 'Lead', 'voices', 0x00, 3); P('lead', 'Voice', 'Lead', 'voices', 0x03, { shift: 6, bits: 2, options: LEAD }); dotted('leadDot', 'Lead', 0x14);
  bit('percU', 'On upper keys', 'Percussive', 'voices', 0x00, 0, { on: 'percussive' }); bit('percL', 'On lower keys', 'Percussive', 'voices', 0x00, 1, { on: 'percussive' });
  P('perc', 'Voice', 'Percussive', 'voices', 0x03, { shift: 4, bits: 2, options: PERC, on: 'percussive' }); dotted('percDot', 'Percussive', 0x15, { on: 'percussive' });
  bit('awmU', 'On upper keys', 'AWM Preset', 'voices', 0x01, 6, { on: 'awm' }); bit('awmL', 'On lower keys', 'AWM Preset', 'voices', 0x01, 7, { on: 'awm' }); P('awm', 'Voice', 'AWM Preset', 'voices', 0x02, { shift: 6, bits: 2, options: AWM, on: 'awm' });
  P('bass', 'Voice', 'Bass', 'voices', 0x03, { shift: 2, bits: 2, options: BASS }); dotted('bassDot', 'Bass', 0x16); P('awmBass', 'AWM Bass', 'Bass', 'voices', 0x02, { shift: 4, bits: 1, options: AWM_BASS, on: 'awm' });
  P('arp', 'Pattern', 'Arpeggio Chord', 'voices', 0x03, { bits: 2, options: ARP }); P('arpUser', 'User', 'Arpeggio Chord', 'voices', 0x04, { bits: 2, options: opts(['Off', 'User 1', 'User 2']) });
  for (const i of seq(4)) P(`arpDot${i + 1}`, `Voice of ${i + 1}`, 'Arpeggio Chord', 'voices', 0x1a - i, { options: VOICE_LIST, help: 'The voice this button plays: its own, or another.' });
  for (const i of seq(2)) P(`arpUserVoice${i + 1}`, `Voice of User ${i + 1}`, 'Arpeggio Chord', 'voices', 0x1b + i, { options: VOICE_LIST });

  vol('vUo', UO, 0x2d); vol('vLo', LO, 0x2f); vol('vUc', UC, 0x2c, { on: 'upperCombi' }); vol('vLc', LC, 0x2e, { on: 'lowerCombi' }); vol('vLead', 'Lead', 0x30); vol('vPerc', 'Percussive', 0x32, { on: 'percussive' }); vol('vAwm', 'AWM Preset', 0x31, { on: 'awm' });
  vol('vBass', 'Bass', 0x33); vol('vAwmBass', 'AWM Bass', 0x34, { on: 'awm' }); vol('vArp', 'Arpeggio Chord', 0x36); vol('vRhythm', 'Rhythm', 0x35); vol('vReverb', 'Reverb', 0x37);
  P('balance', 'Upper / Lower', 'Balance', 'levels', 0x2b, { bits: 4, min: 0, max: 12, help: 'The Manual Balance buttons.' }); P('rBalance', 'Rhythm', 'Balance', 'levels', 0x2b, { shift: 4, bits: 4, min: 0, max: 12, on: 'rhythmBalance', help: 'The Rhythm Balance buttons.' });

  const TC = 'Tremolo, Chorus, Symphonic', FD = 'Flanger, Delay';
  P('trem', 'Tremolo / Chorus', TC, 'effects', 0x09, { bits: 2, options: opts(['Off', 'Tremolo', 'Chorus']) }); step('tremSpeed', 'Tremolo Speed', TC, 'effects', 0x07, 4); P('symph', 'Symphonic / Celeste', TC, 'effects', 0x09, { shift: 2, bits: 1, options: opts(['Symphonic', 'Celeste']) });
  bit('syUo', UO, TC, 'effects', 0x09, 5); bit('syLo', LO, TC, 'effects', 0x09, 4); bit('syUc', UC, TC, 'effects', 0x09, 7, { on: 'combiEffect' }); bit('syLc', LC, TC, 'effects', 0x09, 6, { on: 'combiEffect' });
  P('fd', 'Flanger / Delay', FD, 'effects', 0x0a, { shift: 7, bits: 1, options: opts(['Delay', 'Flanger']), on: 'flanger' });
  bit('fdUo', UO, FD, 'effects', 0x0a, 1, { on: 'orchFlanger' }); bit('fdLo', LO, FD, 'effects', 0x0a, 0, { on: 'orchFlanger' }); bit('fdLead', 'Lead', FD, 'effects', 0x0a, 5, { on: 'flanger' }); bit('fdArp', 'Arpeggio Chord', FD, 'effects', 0x0a, 4, { on: 'flanger' });
  bit('fdAwm', 'AWM Preset', FD, 'effects', 0x0a, 3, { on: 'awm' }); bit('fdAwmBass', 'AWM Bass', FD, 'effects', 0x0a, 2, { on: 'awm' });
  const pct = (key, label, offset) => P(key, label, FD, 'effects', offset, { min: 0, max: 100, on: 'flanger' });
  pct('flDepth', 'Flanger Depth', 0x3f); pct('flSpeed', 'Flanger Speed', 0x40); pct('flFb', 'Flanger Feedback', 0x41); pct('dlSpeed', 'Delay Speed', 0x39); pct('dlFb', 'Delay Feedback', 0x3c); pct('dlBal', 'Delay Balance', 0x3d);

  const V = 'User Vibrato', T = 'Touch', SU = 'Sustain', GL = 'Glide and Slide';
  bit('vibLead', 'Lead', V, 'play', 0x0d, 3); step('vibDelay', 'Lead Delay', V, 'play', 0x0d, 0); step('vibDepth', 'Lead Depth', V, 'play', 0x0c, 0); step('vibSpeed', 'Lead Speed', V, 'play', 0x08, 4);
  bit('vibUo', UO, V, 'play', 0x0e, 3); step('vibUoDepth', 'Upper Orchestra Depth', V, 'play', 0x0e, 0); bit('vibLo', LO, V, 'play', 0x0f, 3); step('vibLoDepth', 'Lower Orchestra Depth', V, 'play', 0x0f, 0);
  bit('tvLead', 'Vibrato: Lead', T, 'play', 0x0c, 5); bit('tvUo', 'Vibrato: Upper Orchestra', T, 'play', 0x0c, 4); bit('tvLo', 'Vibrato: Lower Orchestra', T, 'play', 0x0c, 3); bit('ttKeys', 'Tone: Upper and Lower', T, 'play', 0x0c, 7); bit('ttPedal', 'Tone: Pedals', T, 'play', 0x0c, 6);
  for (const [k, t, at] of [['Upper', 'Upper', 0x0d], ['Lower', 'Lower', 0x0e], ['Pedal', 'Pedals', 0x0f]]) { bit(`sus${k}`, t, SU, 'play', at, 7); step(`sus${k}Len`, `${t} Length`, SU, 'play', at, 4); }
  bit('slide', 'Lead Slide', GL, 'play', 0x06, 5); bit('glLead', 'Glide: Lead', GL, 'play', 0x0b, 5); bit('glUo', 'Glide: Upper Orchestra', GL, 'play', 0x0b, 4); bit('glLo', 'Glide: Lower Orchestra', GL, 'play', 0x0b, 3);

  const FC = 'Foot switch and Knee lever', MW = 'Modulation wheel', PW = 'Pitch wheel', KP = 'Keyboard Percussion';
  P('foot', 'Foot Switch', FC, 'control', 0x0b, { bits: 3, options: opts(['Nothing', 'Rhythm Stop', 'Ending', 'Fill In 1', 'Fill In 2', 'User Fill In']) }); bit('knee', 'Knee Control', FC, 'control', 0x06, 6);
  bit('mw', 'On', MW, 'control', 0x07, 7, { on: 'wheels' }); bit('mwBrUo', 'Brilliance: Upper Orchestra', MW, 'control', 0x07, 0, { on: 'wheels' }); bit('mwBrLead', 'Brilliance: Lead', MW, 'control', 0x07, 1, { on: 'wheels' }); bit('mwViUo', 'Vibrato: Upper Orchestra', MW, 'control', 0x07, 2, { on: 'wheels' }); bit('mwViLead', 'Vibrato: Lead', MW, 'control', 0x07, 3, { on: 'wheels' });
  bit('pwUo', UO, PW, 'control', 0x08, 1, { on: 'wheels' }); bit('pwLead', 'Lead', PW, 'control', 0x08, 2, { on: 'wheels' }); bit('pwTempo', 'Tempo', PW, 'control', 0x08, 0, { on: 'wheels' }); bit('pwNarrow', 'Narrow', PW, 'control', 0x08, 7, { on: 'wheels' });
  bit('kpPedal', 'Pedals', KP, 'control', 0x0b, 6); bit('kpLower', 'Lower keys', KP, 'control', 0x0b, 7);

  const R = 'Rhythm', D = 'Dotted rhythm buttons', ABC = 'Auto Bass Chord', MOC = 'Melody On Chord';
  P('rhythm', 'Rhythm', R, 'rhythm', 0x04, { shift: 4, bits: 4, options: RHYTHM_BUTTONS.map((t, i) => [i, i < 7 ? t : `${t} / dotted`]) }); P('rhythmUser', 'User Pattern', R, 'rhythm', 0x04, { shift: 2, bits: 2, options: opts(['Off', 'User 1', 'User 2']) });
  P('tempo', 'Tempo', R, 'rhythm', TEMPO, { min: 0, max: 200, format: (v) => `${v + 40} BPM`, get: (d) => (d[TEMPO] === KEEP ? 80 : Math.min(200, d[TEMPO])), set: (d, v) => { d[TEMPO] = v; }, bytes: [TEMPO], relayout: true });
  P('tempoKeep', 'Tempo in a memory', R, 'rhythm', TEMPO, { options: opts(['Is set', 'Stays as it is']), get: (d) => (d[TEMPO] === KEEP ? 1 : 0), set: (d, v) => { d[TEMPO] = v ? KEEP : d[TEMPO] === KEEP ? 80 : d[TEMPO]; }, bytes: [TEMPO], relayout: true, help: 'Whether selecting this memory changes the tempo.' });
  for (const i of seq(7)) P(`rDot${i + 1}`, RHYTHM_BUTTONS[7 + i], D, 'rhythm', 0x24 + i, { options: RHYTHMS });
  bit('abc', 'On', ABC, 'rhythm', 0x05, 3); P('abcMode', 'Mode', ABC, 'rhythm', 0x05, { bits: 2, options: opts(['Single Finger', 'Fingered Chord', 'Custom A.B.C.']) }); bit('abcMemory', 'A.B.C. Memory', ABC, 'rhythm', 0x05, 7); bit('memLower', 'Memory: Lower', ABC, 'rhythm', 0x05, 5); bit('memPedal', 'Memory: Pedals', ABC, 'rhythm', 0x05, 4);
  bit('moc', 'On', MOC, 'rhythm', 0x06, 7); P('mocType', 'Type', MOC, 'rhythm', 0x06, { bits: 2, options: opts(['1', '2', '3']) });
  // no button sets these; they are kept
  for (const at of [...seq(7, (i) => 0x1d + i), 0x3a, 0x3b, 0x3e, 0x42]) P(`rest${at}`, `Byte ${at}`, 'Not used', 'rhythm', at, { min: 0, max: 255, hidden: true, readOnly: true });
  return ps;
}
export const makeParams = params;
export const SECTIONS_TABS = [['voices', 'Voices'], ['levels', 'Volumes'], ['effects', 'Effects'], ['play', 'Vibrato, Sustain'], ['control', 'Controls'], ['rhythm', 'Rhythm']].map(([key, label]) => ({ key, label }));

/** Strings above, strings below, a contra bass, the rhythm stopped at March. */
export function initRegistration() {
  const d = new Uint8Array(REG);
  d.set([0x30, 3 << 3 | 3, 0xc0 | 1 << 4 | 3 << 2 | 3, 0xff], 0);
  d[0x07] = 0x20; d[0x08] = 0x20; d[0x0c] = 2; d[0x0d] = 0x22; d[0x0e] = 0x22; d[0x0f] = 0x22; d[0x2b] = 0x66;
  for (const at of [0x2c, 0x2d, 0x2e, 0x2f, 0x30, 0x31, 0x32, 0x33, 0x35]) d[at] = 100;
  d[0x37] = 40; d[TEMPO] = 80; d.set([50, 0, 0, 30, 50, 0, 50, 50, 50, 0x32], 0x39);
  return d;
}
/** The voice a section plays, in words. */
export function sectionVoice(d, key, model = HS8) {
  const [list, v, dot] = { upper: [upperButtons(model), d[1] >> 3 & 7, 0x10], lower: [lowerButtons(model), d[1] & 7, 0x11], lead: [LEAD, d[3] >> 6, 0x14], bass: [BASS, d[3] >> 2 & 3, 0x16] }[key];
  return v === 0 && d[dot] ? VOICES[d[dot]] ?? `Voice ${d[dot]}` : (list.find(([x]) => x === v)?.[1] ?? '').replace(' / dotted', '');
}
export const registrationWord = (d, model) => `${sectionVoice(d, 'upper', model)} / ${sectionVoice(d, 'lower', model)}, ${sectionVoice(d, 'bass', model)}`;

// ------------------------------------------------------------------ translator
const FAMILY = 'yamaha-hs8';
export function toCommon(d, model) {
  const part = (key, on, low, high) => ({ on: !!on, patchName: sectionVoice(d, key, model), low, high });
  return {
    model: COMMON_MODEL, kind: 'performance', name: registrationWord(d, model), keyMode: 'split', ...(d[TEMPO] === KEEP ? {} : { tempo: d[TEMPO] + 40 }),
    parts: [part('upper', d[0] & 0x10, 36, 96), part('lower', d[0] & 0x20, 36, 96), part('bass', true, 36, 60), part('lead', d[0] & 0x0c, 36, 96)],
    extra: { family: `${FAMILY}-registration`, model: 'HS-8', registration: toBase64(Uint8Array.from(d)), match: hashBytes(Uint8Array.from(d)) },
  };
}
export function fromCommon(c, _base) {
  const r = emptyReport(), own = c?.extra?.family === `${FAMILY}-registration` ? fromBase64(c.extra.registration ?? '') : null;
  if (own?.length === REG) { r.mapped.push('all of it (user voices are numbers: they play what the unit has there)'); return { data: Uint8Array.from(own), report: r }; }
  const d = initRegistration();
  if (typeof c?.tempo === 'number') { d[TEMPO] = clamp(c.tempo, 40, 240) - 40; r.mapped.push('the tempo'); }
  for (const [i, [at, shift, mask, dot]] of [[1, 3, 7, 0x10], [1, 0, 7, 0x11], [3, 2, 3, 0x16]].entries()) { // a voice of the same name
    const name = String(c?.parts?.[i]?.patchName ?? '').trim().toLowerCase(), n = name ? VOICES.findIndex((t, k) => k && k < 60 && t.toLowerCase() === name) : -1;
    if (n > 0) { d[at] &= ~(mask << shift); d[dot] = n; r.approximated.push(`${VOICES[n]}: the unit's voice of that name`); }
  }
  r.approximated.push('the other voices are left to choose (another instrument\'s program numbers do not apply)');
  return { data: d, report: r };
}
