// Yamaha RM1x: the settings of the 16 tracks, which a song and a style both hold: voices, arpeggio, knobs, low boost and outputs here;
// the grid groove, play effects and MIDI delay are shared with the RS7000 (yamaha-remix-ui-tracks.js).

import { h, toast, confirmDialog } from '../../core/ui/dom.js';
import { sendOut } from '../generic/objects.js';
import { card, button, field, select, number, table, lines } from './yamaha-disk-ui.js';
import { remixTracks, TRACK_NAMES } from './yamaha-remix-ui-tracks.js';
import * as S from './yamaha-rm1x-setup.js';
import * as W from './yamaha-rm1x-work.js';
import * as X from './yamaha-rm1x-xg.js';
import * as UI from './yamaha-rm1x-ui.js';

const { mark, setupNumber, setupSelect, putByte, voicePick } = UI;
const PAN = Array.from({ length: 128 }, (_, v) => [v, X.panText(v)]);
const get = (item, d, i) => S.getField(item.setup, d, i);
export const { grooveOf, groovePane, gridGroove, playEffects, midiDelay } = remixTracks({ name: 'RM1x', S, W, ui: UI });

// ---- Voices -------------------------------------------------------------------------------------------------------
/** The voices of a song or style, and copying them and the effects to and from the live pages. */
export function voices(g, item, redraw) {
  const isStyle = W.isStyle(item), D = W.fieldsOf(item), word = isStyle ? 'style' : 'song', off = !g.connected;
  const done = () => { W.forget(item); mark(g, item); };
  const num = (a, p, l, zero = 0, min = 0, max = 127) => number(W.partValue(item, a, p) - zero, min - zero, max - zero, (v) => { W.setPartValue(item, a, p, v + zero); done(); }, { 'aria-label': `Track ${p + 1} ${l}` });
  const live = (key) => g.objectData[key] ?? X.INIT[key]();
  const fromLive = async () => { const lost = [...X.putParts(item.setup, live('parts'), isStyle), ...X.putEffects(item.setup, live('effects'), isStyle)]; done(); redraw(); toast(`The values of the live pages are in the ${word}`, 'good'); await lines(`Not in the ${word}`, lost); };
  const toLive = async () => {
    if (!(await confirmDialog('Send to the RM1x', 'It replaces the voices and effects of the song or pattern the RM1x shows now.', 'Send'))) return;
    try {
      const s = { parts: X.partsOf(item.setup, isStyle, live('parts')), effects: X.effectsOf(item.setup, isStyle) };
      for (const key of ['parts', 'effects']) { g.setObjectData(key, s[key]); sendOut(g, X.objectMessages(key, s[key], g.ctx)); }
      await g.client.drain(); toast('Sent', 'good');
    } catch (err) { g.error(err, 'Send to the RM1x'); }
  };
  const row = (list) => TRACK_NAMES.map((t, p) => [t, ...list.map((fn) => fn(p))]);
  const bend = (p) => number(get(item, D.pitchBend, p) - 8192, -8192, 8191, (v) => { S.setField(item.setup, D.pitchBend, p, v + 8192); mark(g, item); }, { 'aria-label': `Track ${p + 1} pitch bend` });
  const own = (p) => select([[0, 'The phrase\'s'], [1, 'This one']], (get(item, D.ownVoice) >> p) & 1, (v) => { S.setField(item.setup, D.ownVoice, 0, (get(item, D.ownVoice) & ~(1 << p)) | (v << p)); mark(g, item); }, { 'aria-label': `Track ${p + 1} voice used` });
  return [
    card('Voices', h('div.row', button('Copy from the live pages', fromLive, { title: 'The values the Parts and Effects pages show' }), button('Send to the RM1x', toLive, { disabled: off, title: 'Then change every value on the live pages, and copy back' }),
      h('span.small.muted', `Parts and Effects are the live pages; the buttons copy between them and this ${word}.`)),
    table(['Track', ...(isStyle ? [['Plays with', 'The voice saved in the user phrase, or the voice of this track']] : []), 'Bank and voice', 'Volume', 'Pan', ['Dry', 'Dry level'], 'Reverb', 'Chorus', 'Variation'], row([...(isStyle ? [own] : []),
      (p) => { const v = W.partVoice(item, p); return voicePick(v, (m, l, n) => { W.setPartVoice(item, p, m, l, n); mark(g, item); redraw(); }, `Track ${p + 1}`); },
      (p) => num(0x0b, p, 'volume'), (p) => select(PAN, W.partValue(item, 0x0e, p), (v) => { W.setPartValue(item, 0x0e, p, v); done(); }, { 'aria-label': `Track ${p + 1} pan` }), (p) => num(0x11, p, 'dry level'), (p) => num(0x13, p, 'reverb send'), (p) => num(0x12, p, 'chorus send'), (p) => num(0x14, p, 'variation send')]))),
    card('Voice edit', table(['Track', 'Attack', 'Decay', 'Release', 'Cutoff', 'Resonance', 'LFO rate', ['Pitch', 'LFO pitch depth'], ['Filter', 'LFO filter depth'], ['Amp', 'LFO amp depth'], ['Bend range', 'Semitones'], 'Pitch bend', 'Portamento', 'Porta time'], row([
      ...[[0x1a, 'attack'], [0x1b, 'decay'], [0x1c, 'release'], [0x18, 'cutoff'], [0x19, 'resonance'], [0x15, 'LFO rate']].map(([a, l]) => (p) => num(a, p, l, 64)), ...[[0x50, 'LFO pitch depth'], [0x51, 'LFO filter depth'], [0x52, 'LFO amp depth']].map(([a, l]) => (p) => num(a, p, l)),
      (p) => num(0x23, p, 'bend range', 64, 0x28, 0x58), bend, (p) => setupSelect(g, item, D.portamento, p, S.LISTS.offOn, null, `Track ${p + 1} portamento`), (p) => num(0x68, p, 'portamento time')]))),
  ];
}

// ---- Arpeggio, the rest -------------------------------------------------------------------------------------------
export function general(g, item) {
  const D = W.fieldsOf(item), pick = (d, o, l, i = 0) => setupSelect(g, item, d, i, o, null, l);
  const OUT = [[255, 'OFF'], ...Array.from({ length: 16 }, (_, c) => [c, String(c + 1)])];
  const TRACK = [[128, 'Selected track'], ...TRACK_NAMES.map((n, i) => [i, n])];
  const out = (d, i, l) => select(OUT, get(item, d, i), (v) => { putByte(item, d, i, v); mark(g, item); }, { 'aria-label': `Track ${i + 1} ${l}` });
  const knobs = (d, tr, k) => table(['Knob', 'Function', 'Track'], S.KNOBS[k].map((own, i) => { const name = `${'AB'[k]}${i + 1}`; return [name, pick(d, [[255, `${own} (its own)`], ...S.KNOB_PARAMS], `Knob ${name} function`, i), pick(tr, TRACK, `Knob ${name} track`, i)]; }));
  return [
    card('Arpeggio', h('div.params', field('Type', pick(D.arpType, S.LISTS.arpType, 'Arpeggio type')), field('Sort', pick(D.arpSort, S.LISTS.offOn, 'Arpeggio sort'), 'On: the notes play in order of pitch. Off: as they were pressed'), field('Hold', pick(D.arpHold, S.LISTS.offOn, 'Arpeggio hold')), field('Octave range', setupNumber(g, item, D.arpOctave, 0, null, 'Arpeggio octave range')))),
    card('Low boost', h('div.params', field('Gain', setupNumber(g, item, D.lowBoostGain, 0, null, 'Low boost gain'), 'dB'), field('Frequency', pick(D.lowBoostFreq, S.LISTS.lowBoostFreq, 'Low boost frequency')))),
    card('Outputs', table(['Track', ['To TG', 'The part of the tone generator the track plays'], ['MIDI out', 'The MIDI channel the track sends on']], TRACK_NAMES.map((n, i) => [n, out(D.toTg, i, 'to TG'), out(D.midiOut, i, 'MIDI out channel')]))),
    card('Knobs', field('Template', pick(D.knobTemplate, S.LISTS.knobTemplate, 'Knob template'), 'The set the unit\'s Knob Assign page starts from'), knobs(D.knobAParam, D.knobATrack, 0), knobs(D.knobBParam, D.knobBTrack, 1)),
  ];
}
