// Yamaha RS7000: the settings of the 16 tracks, which a song and a style both hold: voices, arpeggio, A/D input, knobs and outputs here; the
// grid groove, play effects and MIDI delay are shared with the RM1x (yamaha-remix-ui-tracks.js).

import { h, toast, confirmDialog } from '../../core/ui/dom.js';
import { sendOut } from '../generic/objects.js';
import { card, button, field, select, number, table } from './yamaha-disk-ui.js';
import { remixTracks, TRACK_NAMES } from './yamaha-remix-ui-tracks.js';
import * as S from './yamaha-rs7000-setup.js';
import * as W from './yamaha-rs7000-work.js';
import * as X from './yamaha-rs7000-tg.js';
import * as UI from './yamaha-rs7000-ui.js';
import { scenes } from './yamaha-rs7000-ui-scenes.js';

const { mark, work, setupNumber, setupSelect, putByte, voicePick } = UI;
const get = (item, d, i) => S.getField(item.setup, d, i);
export const { grooveOf, groovePane, gridGroove, playEffects, midiDelay } = remixTracks({ name: 'RS7000', S, W, ui: UI });

// ---- Voices -------------------------------------------------------------------------------------------------------
const P0 = new Map(X.PARAMS.parts.filter((p) => p.part === 0).map((p) => [p.label, p]));
/** One setting of part p of a song or style, with the control its range asks for. */
function partControl(item, p, label, done) {
  const m = P0.get(label), b = W.parts(item).subarray(p * X.PART_SIZE), attrs = { 'aria-label': `Track ${p + 1} ${label}` };
  const v = m.get ? m.get(b) : b[m.offset], put = (x) => { if (m.set) m.set(b, x); else b[m.offset] = x; done(); };
  const list = m.dynamic?.(b)?.options ?? m.options;
  if (list) return select(list, v, put, attrs);
  if (label.endsWith('Pan')) return select(Array.from({ length: m.max - m.min + 1 }, (_, i) => [m.min + i, m.format ? m.format(m.min + i) : String(m.min + i)]), v, put, attrs);
  const zero = m.format ? 64 : 0;
  return number(v - zero, m.min - zero, m.max - zero, (x) => put(x + zero), attrs);
}
/** The voices of a song or style, and copying them and the effects to and from the live pages. */
export function voices(g, item, redraw) {
  const isStyle = W.isStyle(item), D = W.fieldsOf(item), word = isStyle ? 'style' : 'song', done = () => { W.forget(item); mark(g, item); };
  const live = (key) => g.objectData[key] ?? X.INIT[key]();
  const fromLive = () => { W.parts(item).set(live('parts')); W.effects(item).set(live('effects')); W.setVolume(item, live('system')[2]); done(); redraw(); toast(`The values of the live pages are in the ${word}`, 'good'); };
  const toLive = async () => {
    if (!(await confirmDialog('Send to the RS7000', 'It replaces the voices and effects of the song or style the RS7000 shows now.', 'Send'))) return;
    try {
      const s = { parts: W.parts(item).slice(), effects: W.effects(item).slice() };
      for (const key of ['parts', 'effects']) { g.setObjectData(key, s[key]); sendOut(g, X.objectMessages(key, s[key])); }
      await g.client.drain(); toast('Sent', 'good');
    } catch (err) { g.error(err, 'Send to the RS7000'); }
  };
  const lists = { banks: X.BANK_OPTIONS, voices: (m, l) => X.voiceOptions(m, l, (lsb, p) => W.sampleVoiceName(work(g).ws, item, lsb, p)) };
  const own = (p) => select([[0, 'The phrase\'s'], [1, 'This one']], get(item, D.ownVoice, p), (v) => { S.setField(item.setup, D.ownVoice, p, v); done(); }, { 'aria-label': `Track ${p + 1} voice used` });
  const cols = (labels, first = []) => table(['Track', ...first.map(([l]) => l), ...labels.map((l) => (Array.isArray(l) ? l[1] : l))], TRACK_NAMES.map((t, p) => [t, ...first.map(([, fn]) => fn(p)), ...labels.map((l) => partControl(item, p, Array.isArray(l) ? l[0] : l, done))]));
  return [
    card('Voices', h('div.row', button('Copy from the live pages', fromLive, { title: 'The values the Parts and Effects pages show, and the master volume' }), button('Send to the RS7000', toLive, { disabled: !g.connected, title: 'Then change every value on the live pages, and copy back' }),
      h('span.small.muted', `Parts and Effects are the live pages; the buttons copy between them and this ${word}.`)),
    cols(['Volume', 'Pan', ['Dry Level', 'Dry'], ['Reverb Send', 'Reverb'], ['Delay Send', 'Delay'], ['Variation Send', 'Variation'], 'Output'], [...(isStyle ? [[['Plays with', 'The voice saved in the user phrase, or the voice of this track (HOLD)'], own]] : []),
      ['Bank and voice', (p) => voicePick(W.partVoice(item, p), (m, l, n) => { W.setPartVoice(item, p, m, l, n); mark(g, item); redraw(); }, `Track ${p + 1}`, lists)]])),
    card('Voice edit', cols([['Filter Type', 'Filter'], 'Cutoff', 'Resonance', ['FEG Depth', 'FEG depth'], ['AEG Attack', 'Attack'], ['AEG Decay', 'Decay'], ['AEG Sustain', 'Sustain'], ['AEG Release', 'Release'], 'Coarse', ['LFO Wave', 'LFO wave'], ['Pitch Depth', 'LFO pitch'], ['Filter Depth', 'LFO filter'], ['Amp Depth', 'LFO amp'], 'Portamento', ['Portamento Time', 'Porta time']]),
      h('p.small.muted', 'All other settings of a voice: send it to the live pages, change it there, and copy it back.')),
  ];
}

export const more = [['scenes', 'Scenes', scenes]];

// ---- Arpeggio, the rest -------------------------------------------------------------------------------------------
const PAN = X.PARAMS.system.find((p) => p.key === 'ad1_pan').format;
export function general(g, item) {
  const D = W.fieldsOf(item), pick = (d, o, l, i = 0) => setupSelect(g, item, d, i, o, null, l), num = (d, l, i = 0) => setupNumber(g, item, d, i, null, l);
  const CH = (label) => Array.from({ length: 16 }, (_, c) => [c, `${label}${c + 1}`]), OUT = [[255, 'OFF'], ...CH('')];
  const out = (d, i, l) => select(OUT, get(item, d, i) & 255, (v) => { putByte(item, d, i, v); mark(g, item); }, { 'aria-label': `Track ${i + 1} ${l}` });
  const pan = Array.from({ length: 127 }, (_, i) => [i + 1, PAN(i + 1)]);
  const setVolume = number(W.volume(item), 0, 127, (v) => { W.setVolume(item, v); mark(g, item); }, { 'aria-label': 'Master volume' });
  return [
    card(D.transpose ? 'Transpose and arpeggio' : 'Arpeggio', h('div.params', D.transpose ? field('Transpose', select(S.TRANSPOSE, get(item, D.transpose), (v) => { S.setField(item.setup, D.transpose, 0, v); mark(g, item); }, { 'aria-label': 'Transpose' }), 'In semitones; drum kits stay as they are') : null, field('Type', pick(D.arpType, S.LISTS.arpType, 'Arpeggio type')), field('Sort', pick(D.arpSort, S.LISTS.offOn, 'Arpeggio sort'), 'On: the notes play in order of pitch. Off: as they were pressed'), field('Hold', pick(D.arpHold, S.LISTS.offOn, 'Arpeggio hold')), field('Octave range', num(D.arpOctave, 'Arpeggio octave range')), field('Master volume', setVolume))),
    card('A/D input', h('div.params', field('Gain', pick(D.adSource, S.LISTS.adSource, 'A/D gain')), field('Input', pick(D.adStereo, S.LISTS.adStereo, 'A/D input'))),
      table(['Input', 'Volume', 'Pan', 'Reverb', 'Delay', 'Variation', 'Dry'], [0, 1].map((i) => [String(i + 1), num(D.adVolume, `Input ${i + 1} volume`, i), pick(D.adPan, pan, `Input ${i + 1} pan`, i), ...[[D.adReverb, 'reverb'], [D.adDelay, 'delay'], [D.adVariation, 'variation'], [D.adDry, 'dry']].map(([d, l]) => num(d, `Input ${i + 1} ${l}`, i))])),
      h('p.small.muted', 'Input 2 counts only with MONOx2.')),
    card('Outputs', table(['Track', ['To TG', 'The part of the tone generator the track plays'], ['MIDI A', 'The channel at MIDI OUT A'], ['MIDI B', 'The channel at MIDI OUT B']], TRACK_NAMES.map((n, i) => [n, out(D.toTg, i, 'to TG'), out(D.midiOut, i, 'MIDI A channel'), out(D.midiOutB, i, 'MIDI B channel')]))),
    card('Knobs', h('p.small.muted', 'What each knob of the panel changes, and on which track.'), table(['Knob', 'Changes', 'Track'], S.KNOBS.map((n, i) => [n, pick(D.knobParam, S.KNOB_PARAMS, `Knob ${n} function`, i), pick(D.knobTrack, S.KNOB_TRACKS, `Knob ${n} track`, i)]))),
  ];
}
