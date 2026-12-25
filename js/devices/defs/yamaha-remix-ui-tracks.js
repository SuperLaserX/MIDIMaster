// Yamaha's remixers with disk files (RM1x, RS7000): the settings of the 16 tracks that a song and a style both hold and that both units have:
// the grid groove (a step grid), play effects, MIDI delay. And what the Song and Phrases pages need for the note editors.

import { h, confirmDialog } from '../../core/ui/dom.js';
import { patternEditor } from '../../core/ui/stepgrid.js';
import { eventMessages } from './yamaha-qy700-smf.js';
import { fromGroove } from './yamaha-remix-work.js';
import { grooveOf as sharedGroove, groovePane as sharedPane } from './yamaha-qy700-ui-tracks.js';
import { card, button, field, select, number, table } from './yamaha-disk-ui.js';

export const TRACK_NAMES = Array.from({ length: 16 }, (_, i) => `Track ${i + 1}`);
const plus = (v) => (v > 0 ? `+${v}` : String(v));
export const STEP_NOTE = 'A step is a sixteenth of the measure. Its values are added to every note of the track that starts there: semitones, clocks (120 are one sixteenth note) and velocity. 0 changes nothing.';

/** unit: { name, S: its setup module, W: its work module, ui: what diskUi() gave it }. */
export function remixTracks({ name: UNIT, S, W, ui: { work, mark, setupNumber, setupSelect } }) {
  const get = (item, d, i) => S.getField(item.setup, d, i);

  // ---- The note editors ---------------------------------------------------------------------------------------------
  const PLAYS = `The notes go to parts 1-16 of the ${UNIT} with the voices they have now. To hear the voices of the file, use "Send to the ${UNIT}" on the Voices tab first.`;
  const PREVIEW = { label: 'Editor plays', note: PLAYS, channel: (part) => part.channel ?? null, knob: (_part, _ctl, _value, ch, e) => (e.ctl === 'sysex' || e.ctl === 'code' ? [] : eventMessages(fromGroove(e), ch)) };
  const grooveOf = (g, o) => sharedGroove(g, { ...o, unit: { kitMap: W.kitMap, preview: PREVIEW, note: `${PLAYS} The grid groove, play effects, MIDI delay and arpeggio work only when the ${UNIT} plays.` } });
  const groovePane = (g, key, gr) => sharedPane(g, key, gr, work(g).grooves);

  // ---- Grid groove --------------------------------------------------------------------------------------------------
  function gridGroove(g, item) {
    const w = work(g), D = W.fieldsOf(item), box = h('div');
    w.at.grooveTrack ??= 0;
    const lane = (label, d, hint) => ({ label, hint, kind: 'bar', min: d.min, max: d.max, zero: 0, height: 56, width: 6, steps: Array.from({ length: 16 }, (_, i) => ({ d, i })), shortNames: Array.from({ length: d.max - d.min + 1 }, (_, k) => (k + d.min ? plus(k + d.min) : '0')), show: plus, parse: (x) => { const v = Number(String(x).replace('+', '')); return x.trim() !== '' && Number.isInteger(v) && v >= d.min && v <= d.max ? v : null; } });
    const draw = () => {
      const at = w.at.grooveTrack, i = (s) => at * 16 + s.i;
      box.replaceChildren(h('div.row', field('Track', select(TRACK_NAMES.map((n, k) => [k, n]), at, (v) => { w.at.grooveTrack = v; draw(); })),
        button('Clear this track', async () => { if (!(await confirmDialog('Clear the grid groove', `Set all steps of track ${at + 1} to 0?`, 'Clear', true))) return; for (const d of [D.grooveNote, D.grooveClock, D.grooveGate, D.grooveVelocity]) for (let k = 0; k < 16; k++) S.setField(item.setup, d, at * 16 + k, 0); mark(g, item); draw(); })),
      h('p.small.muted', STEP_NOTE),
      patternEditor({ view: w.at.grooveView, onView: (v) => { w.at.grooveView = v; }, state: (w.at.grooveFold ??= {}),
        model: { length: 16, lanes: [lane('Note offset', D.grooveNote, 'Semitones, -99 to 99'), lane('Clock shift', D.grooveClock, 'Clocks, -120 to 120: later or earlier'), lane('Gate offset', D.grooveGate, 'Clocks, -120 to 120: longer or shorter'), lane('Velo offset', D.grooveVelocity, '-127 to 127')] },
        read: (s) => get(item, s.d, i(s)), write: (s, v) => { S.setField(item.setup, s.d, i(s), v); mark(g, item); }, format: (_s, v) => plus(v) }));
    };
    draw();
    return card('Grid groove', box);
  }

  // ---- Play effects, MIDI delay, arpeggio, the rest -----------------------------------------------------------------
  function playEffects(g, item) {
    const D = W.fieldsOf(item), num = (d, l) => (i) => setupNumber(g, item, d, i, null, `Track ${i + 1} ${l}`), pick = (d, o, l) => (i) => setupSelect(g, item, d, i, o, null, `Track ${i + 1} ${l}`);
    // stored in fifths
    const clock = (i) => number(get(item, D.clockShift, i) * 5, -480, 480, (v) => { S.setField(item.setup, D.clockShift, i, Math.round(v / 5)); mark(g, item); }, { 'aria-label': `Track ${i + 1} clock shift`, title: '-480 to 480 clocks, in steps of 5' });
    const cols = [...(D.noteOffset ? [['Note offset', num(D.noteOffset, 'note offset'), 'Semitones, -99 to 99']] : []), ['Beat stretch', pick(D.beatStretch, S.LISTS.beatStretch, 'beat stretch'), 'How long the notes and their distances get'], ['Clock shift', clock, '-480 to 480 clocks, in steps of 5 (480 a quarter note)'], ...(D.swing ? [['Swing', num(D.swing, 'swing'), '-120 to 120 clocks: every second sixteenth note later or earlier']] : []), ['Gate time %', num(D.gateTime, 'gate time'), '0-200'], ['Velo offset', num(D.velocity, 'velocity offset'), '-127 to 127'],
      ['Unison', pick(D.unison, S.LISTS.unison, 'unison'), 'How many times each note sounds'], ['Octaver', num(D.octaver, 'octaver'), 'A second note, octaves away. 0: off'], ['Harmonize 1', num(D.harmonize1, 'harmonize 1'), 'A second note, semitones away. 0: off'], ['Harmonize 2', num(D.harmonize2, 'harmonize 2'), 'A third note, semitones away. 0: off']];
    return card('Play effects', h('p.small.muted', `The ${UNIT} applies these as it plays; the notes stay as recorded.`), table(['Track', ...cols.map(([l, , t]) => [l, t])], TRACK_NAMES.map((n, i) => [n, ...cols.map(([, fn]) => fn(i))])));
  }
  function midiDelay(g, item) {
    const D = W.fieldsOf(item), num = (d, l) => (i) => setupNumber(g, item, d, i, null, `Track ${i + 1} ${l}`);
    const time = (i) => select(S.LISTS.delayTime.map(([v, t]) => [v, `${t} (${v})`]), get(item, D.delayTime, i), (v) => { S.setField(item.setup, D.delayTime, i, v); mark(g, item); }, { 'aria-label': `Track ${i + 1} delay time` });
    const cols = [['Delay time', time, 'Between the repeats, in clocks (480 a quarter note)'], ['Delay level', num(D.delayLevel, 'delay level'), '0: no repeats'], ['Repeat times', num(D.delayRepeats, 'repeat times'), '0-64'],
      ['Velocity', num(D.delayVelocity, 'feedback velocity'), 'Change with every repeat, -127 to 127'], ['Note', (i) => setupSelect(g, item, D.delayNote, i, S.LISTS.delayNote, null, `Track ${i + 1} feedback note`), 'Change with every repeat in semitones, or at random (RND)'], ['Gate time', num(D.delayGate, 'feedback gate time'), 'Change with every repeat, -100 to 100'], ['Clock', num(D.delayClock, 'feedback clock'), 'Change with every repeat, -100 to 100']];
    return card('MIDI delay', h('p.small.muted', 'The last four columns are the unit\'s Feedback page: what changes with every repeat.'), table(['Track', ...cols.map(([l, , t]) => [l, t])], TRACK_NAMES.map((n, i) => [n, ...cols.map(([, fn]) => fn(i))])));
  }
  return { grooveOf, groovePane, gridGroove, playEffects, midiDelay };
}
