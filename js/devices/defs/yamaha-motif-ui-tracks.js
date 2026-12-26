// Yamaha Motif ES line: what a song and a pattern both hold beside their notes: the voices of the 16 parts (their mixing), 16 mixing voices, the
// scenes, the outputs of the tracks; and the chain of a pattern. The grid groove, play effects and MIDI delay: yamaha-remix-ui-tracks.js.

import { h, toast, confirmDialog } from '../../core/ui/dom.js';
import { sendOut } from '../generic/objects.js';
import { card, button, field, select, number, check, table } from './yamaha-disk-ui.js';
import { remixTracks, TRACK_NAMES } from './yamaha-remix-ui-tracks.js';
import { entries, measureInput } from './yamaha-remix-ui-song.js';
import { METERS } from './yamaha-qy700-ui-tracks.js';

const TRACKS = TRACK_NAMES.map((_, t) => t);
export function motifTracks({ F, S, W, unit }, UI) {
  const ALL_SCENES = Array.from({ length: F.SCENES }, (_, i) => i);
  const { mark, work, setupSelect, voicePick } = UI, { X } = W;
  const wordOf = (x) => (W.isStyle(x) ? 'pattern' : 'song');
  const shared = remixTracks({ name: W.NAME, S, W, ui: UI });
  const { grooveOf, groovePane } = shared;
  const PROVED = () => h('p.small.muted', `The ${W.NAME} plays these settings and keeps them in its files, but no screen of it shows them.`);
  const gridGroove = (g, x) => h('div', PROVED(), shared.gridGroove(g, x)), playEffects = (g, x) => h('div', PROVED(), shared.playEffects(g, x)), midiDelay = (g, x) => h('div', PROVED(), shared.midiDelay(g, x));

  // ---- Voices of the parts --------------------------------------------------------------------------------------------
  /** A setting of a part as its page shows it. get, put: its byte. */
  function control(p, value, put, label) {
    const attrs = { 'aria-label': label };
    if (p.options) return select(p.options.map((o) => (Array.isArray(o) ? o : [o.value, o.label])), value, put, attrs);
    if (p.label === 'Pan' || /^Note limit/.test(p.label)) return select(Array.from({ length: p.max - p.min + 1 }, (_, i) => [p.min + i, p.format(p.min + i)]), value, put, attrs);
    const zero = p.format ? 64 : 0;
    return number(value - zero, p.min - zero, p.max - zero, (v) => put(v + zero), attrs);
  }
  /** The names of the voices the open files hold. */
  const voiceName = (ws, x) => (msb, lsb) => (pgm) => {
    const at = (list, no) => ws[list].find((r) => r.no === no)?.name ?? '';
    if (msb !== 63) return '';
    if (lsb >= 8 && lsb <= 10) return at('voices', lsb * 0x10000 + pgm);
    if (lsb === 40) return at('drums', pgm);
    if (lsb === W.OWN_BANK[1]) return x?.own.find((v) => v.no % 16 === pgm)?.name ?? '';
    if (lsb === W.SAMPLE_BANK[1] && x) return W.sample(ws, W.sampleAt(x.table, pgm))?.name ?? '';
    return '';
  };
  const voiceLists = (ws, x) => { const name = voiceName(ws, x); return { banks: X.BANK_OPTIONS, voices: (m, l) => X.voiceOptions(m, l, name(m, l)) }; };

  function voices(g, x, redraw) {
    const word = wordOf(x), mix = W.mixing(x), MIX = S.MIXING, done = () => { W.forget(x); mark(g, x); }, lists = voiceLists(work(g).ws, x);
    const take = async () => { if (!(await confirmDialog('Take from the page', `Replace the mixing of this ${word} with what the Song / pattern mixing page shows?`, 'Replace', true))) return; mix.set(UI.live(g, 'mixing')); done(); redraw(); };
    const send = async () => {
      if (!(await confirmDialog(`Send to the ${W.NAME}`, `It replaces the mixing of the song or pattern the ${W.NAME} shows now.`, 'Send'))) return;
      try { const d = mix.slice(); g.setObjectData('mixing', d); sendOut(g, MIX.sendAll.build(d, g.ctx)); await g.client.drain(); toast('Sent', 'good'); } catch (err) { g.error(err, `Send to the ${W.NAME}`); }
    };
    const tracksOf = (p) => TRACKS.filter((t) => W.partOf(x, t) === p).map((t) => t + 1).join(', ') || '-';
    const cell = (p, label) => { const d = S.partParam(p, label); return control(d, mix[d.offset], (v) => { mix[d.offset] = v; done(); }, `Part ${p + 1} ${label}`); };
    const cols = (all, first = [], labels = all.filter((l) => S.partParam(0, Array.isArray(l) ? l[0] : l))) => table(['Part', ...first.map(([l]) => l), ...labels.map((l) => (Array.isArray(l) ? [l[1], l[0]] : l))], TRACKS.map((p) => [String(p + 1), ...first.map(([, fn]) => fn(p)), ...labels.map((l) => cell(p, Array.isArray(l) ? l[0] : l))]));
    return [
      card('Voices', h('div.row', UI.editLink(g, 'mixing', () => mix.slice(), 'Open the whole mixing on the Song / pattern mixing page. Nothing is sent yet'), button('Take', take, { title: 'Put what the Song / pattern mixing page shows here' }), button(`Send to the ${W.NAME}`, send, { disabled: !g.connected, title: 'To the song or pattern selected on the unit (Song or Pattern mode)' }),
        h('span.small.muted', 'Effects, arpeggio and every other setting of the parts: Edit, change them there, then Take.')),
      cols(['Volume', 'Pan', ['Reverb send', 'Reverb'], ['Chorus send', 'Chorus'], ['Dry level', 'Dry'], 'Output'], [[['Tracks', 'The tracks that play this part: those with its receive channel'], tracksOf],
        ['Bank and voice', (p) => voicePick(W.voiceOfPart(x, p), (m, l, n) => { W.setVoiceOfPart(x, p, m, l, n); mark(g, x); redraw(); }, `Part ${p + 1}`, lists)]])),
      card('Voice edit', cols(['Mono / poly', 'Note shift', 'Cutoff', 'Resonance', ['EG depth', 'FEG depth'], 'Attack', 'Decay', 'Sustain', 'Release', 'Portamento', ['Portamento time', 'Porta time'], ['Note limit low', 'Lowest note'], ['Note limit high', 'Highest note'], ['Velocity limit low', 'Lowest velocity'], ['Velocity limit high', 'Highest velocity']])),
    ];
  }

  // ---- Mixing voices --------------------------------------------------------------------------------------------------
  function mixingVoices(g, x, redraw) {
    const list = W.ownVoices(x), done = () => { mark(g, x); redraw(); };
    const take = (i) => async () => { if (list[i] && !(await confirmDialog('Take from the page', `Replace mixing voice ${i + 1} with what the Voice page shows?`, 'Replace', true))) return; W.setOwnVoice(x, i, Uint8Array.from(UI.live(g, 'voice'))); done(); };
    return [card('Mixing voices', h('p.small.muted', `16 voices that only this ${wordOf(x)} has. Parts play them from the bank "Mixing voices".`),
      table(['Number', 'Name', ''], list.map((v, i) => [String(i + 1), v ? v.name || '(no name)' : 'Empty', h('td.row.slot-btns', v ? UI.editLink(g, 'voice', () => W.ownData(v)) : null, button('Take', take(i), { title: 'Put what the Voice page shows here' }),
        v ? button(['xmark'], async () => { if (await confirmDialog('Clear the mixing voice', `Clear mixing voice ${i + 1} ${v.name}?`, 'Clear', true)) { W.setOwnVoice(x, i, null); done(); } }, { title: 'Clear' }) : null)])))];
  }

  // ---- Scenes ---------------------------------------------------------------------------------------------------------
  /** Which tracks are muted: a box for each. */
  const muteCells = (bits, label, set) => TRACKS.map((t) => check(!!(bits >> t & 1), (on) => set(on ? bits | 1 << t : bits & ~(1 << t)), `${label}, track ${t + 1} muted`));
  const muteRow = (bits, label, set) => h('span.row', muteCells(bits, label, set).map((c, t) => h('label.small', { title: `Track ${t + 1}` }, c, String(t + 1))));
  function scenes(g, x, redraw) {
    const word = wordOf(x), at = work(g).at, done = () => { mark(g, x); redraw(); };
    const store = async (i) => { if (x.scenes[i] && !(await confirmDialog('Store the scene', `It replaces scene ${i + 1}.`, 'Store', true))) return; W.storeScene(x, i); done(); toast(`Scene ${i + 1} holds the ${word} as it is now`, 'good'); };
    const use = async (i) => { if (!(await confirmDialog(`Use scene ${i + 1}`, `It replaces the tempo, play effects and levels of the parts of this ${word}.`, 'Use', true))) return; W.useScene(x, i); done(); };
    const rows = ALL_SCENES.map((i) => {
      const s = x.scenes[i], b = s?.seq, put = (d, v) => { S.setField(b, d, 0, v); mark(g, x); };
      if (!s) return [`Scene ${i + 1}`, 'Empty', '', h('td.row.slot-btns', button('Store', () => store(i), { title: `Keep the ${word} as it is now as this scene` }))];
      return [`Scene ${i + 1}`, b ? number(S.getField(b, S.SCENE.tempo) / 10, 25, 300, (v) => put(S.SCENE.tempo, Math.round(v * 10)), { step: 0.1, 'aria-label': `Scene ${i + 1} tempo` }) : '', b ? select(S.TRANSPOSE, S.getField(b, S.SCENE.transpose), (v) => put(S.SCENE.transpose, v), { 'aria-label': `Scene ${i + 1} transpose` }) : '',
        h('td.row.slot-btns', button('Store', () => store(i), { title: `Replace it with the ${word} as it is now` }), button('Use', () => use(i), { title: `Put it into this ${word}` }), button(['xmark'], () => { x.scenes[i] = null; done(); }, { title: `Clear scene ${i + 1}` }))];
    });
    const seqs = ALL_SCENES.filter((i) => x.scenes[i]?.seq), mixes = ALL_SCENES.filter((i) => x.scenes[i]?.mix);
    const levels = () => {
      if (!mixes.includes(at.scene)) at.scene = mixes[0];
      const b = x.scenes[at.scene].mix;
      return card('Levels of the parts', h('div.row', field('Scene', select(mixes.map((i) => [i, `Scene ${i + 1}`]), at.scene, (v) => { at.scene = v; redraw(); }))),
        table(['Part', ...S.LEVELS], Array.from({ length: S.LEVEL_ROWS }, (_, p) => [p < 16 ? String(p + 1) : `Plug-in ${p - 15}`, ...S.LEVELS.map((l, k) => { const d = S.partParam(p, l); return d ? control(d, b[p * 8 + k], (v) => { b[p * 8 + k] = v; mark(g, x); }, `Part ${p + 1} ${l}`) : ''; })])));
    };
    return [
      card('Scenes', h('p.small.muted', `A scene keeps the tempo, transpose, muted tracks, play effects and the levels of the parts${F.SCENE_LEVELS < F.SCENES ? ` (scene ${F.SCENES}: no levels)` : ''}.${unit.sceneNote ? ` ${unit.sceneNote}` : ''}`), table(['Scene', 'Tempo', 'Transpose', ''], rows)),
      seqs.length ? card('Muted tracks', h('p.small.muted', 'A tick mutes the track.'), table(['Scene', ...TRACKS.map((t) => String(t + 1))], seqs.map((i) => { const b = x.scenes[i].seq; return [String(i + 1), ...muteCells(S.getField(b, S.SCENE.mutes), `Scene ${i + 1}`, (v) => { S.setField(b, S.SCENE.mutes, 0, v); done(); })]; }))) : null,
      mixes.length ? levels() : null,
      ...(W.isStyle(x) ? [] : [events('Scenes and mutes', 'What the song calls up while it plays.', W.readMeterTrack(x).items, W.sceneEvents(x), (l) => { W.setSceneEvents(x, l); done(); }, true)]),
    ].filter(Boolean);
  }
  /** Entries at a measure, beat and clock that call up a scene or mute tracks. */
  function events(title, note, meters, list, put, withScenes) {
    const CALLS = [...(withScenes ? ALL_SCENES.map((i) => [`scene/${i}`, `Scene ${i + 1}`]) : []), ['tracks', 'These tracks muted']], change = (i, o) => put(list.map((e, k) => (k === i ? { ...e, ...o } : e)));
    const call = (key) => { const [kind, v] = key.split('/'); return { kind, value: Number(v ?? 0) }; };
    return entries(title, note, ['Measure', 'Beat', 'Clock', ...(withScenes ? ['Calls up'] : []), withScenes ? '' : 'Muted tracks'], list.map((e, i) => ({
      cells: [...placeCells(meters, e.tick, (tick) => change(i, { tick })), ...(withScenes ? [select(CALLS, e.kind === 'tracks' ? 'tracks' : `${e.kind}/${e.value}`, (k) => change(i, call(k)), { 'aria-label': 'Calls up' })] : []), e.kind === 'tracks' ? muteRow(e.value, 'Event', (v) => change(i, { value: v })) : ''],
      remove: () => put(list.filter((_, k) => k !== i)) })),
    () => { const last = list.at(-1), at = last ? W.placeOf(meters, last.tick).measure + 1 : 0; put([...list, { tick: W.tickOf(meters, { measure: at, beat: 0 }), ...(withScenes ? { kind: 'scene' } : { kind: 'tracks' }), value: 0 }]); });
  }
  function placeCells(meters, tick, move) {
    const at = W.placeOf(meters, tick), m = F.meterOf(W.meterAt(meters, at.measure)), to = (o) => move(W.tickOf(meters, { ...at, ...o }));
    return [measureInput(at.measure, (v) => to({ measure: v })), number(at.beat + 1, 1, m.num, (v) => to({ beat: v - 1 }), { 'aria-label': 'Beat' }), number(at.clock, 0, (F.PPQ * 4) / m.den - 1, (v) => to({ clock: v }), { 'aria-label': 'Clock' })];
  }

  // ---- The chain of a pattern -----------------------------------------------------------------------------------------
  function chain(g, x, redraw) {
    const list = W.readSections(x), meters = W.chainMeters(x), tempos = W.chainTempos(x), tempo = x.chain?.tempo ?? S.getField(x.setup, S.STYLE_FIELDS.tempo) / 10;
    const put = (fn) => (l) => { fn(l); mark(g, x); redraw(); }, sections = put((l) => W.setSections(x, l)), putMeters = put((l) => W.setChainMeters(x, l)), putTempos = put((l) => W.setChainTempos(x, tempo, l));
    const edit = (all, save) => (i, o) => save(all.map((e, k) => (k === i ? { ...e, ...o } : e))), s = edit(list, sections), m = edit(meters, putMeters), t = edit(tempos, putTempos), without = (l, i) => l.filter((_, k) => k !== i), letters = W.LETTERS.map((l, i) => [i, l]);
    const bpm = (v, on) => number(v, 25, 300, on, { step: 0.1, 'aria-label': 'Tempo' });
    return [
      entries('Sections', 'Which section plays from which measure.', ['Measure', 'Section'], list.map((e, i) => ({ cells: [measureInput(e.measure, (v) => s(i, { measure: v })), select(letters, e.section, (v) => s(i, { section: v }), { 'aria-label': 'Section' })], remove: () => sections(without(list, i)) })),
        () => { const last = list.at(-1); sections([...list, { measure: last ? Math.min(998, last.measure + W.sectionLength(x, last.section)) : 0, section: last?.section ?? 0 }]); }),
      entries('Time signatures', 'Without an entry at measure 1 the chain starts in 4/4.', ['Measure', 'Time signature'], meters.map((e, i) => ({ cells: [measureInput(e.measure, (v) => m(i, { measure: v })), select(METERS, e.meter, (v) => m(i, { meter: v }), { 'aria-label': 'Time signature' })], remove: () => putMeters(without(meters, i)) })),
        () => { const last = meters.at(-1); putMeters([...meters, { measure: last ? Math.min(998, last.measure + 1) : 0, meter: last?.meter ?? 0x1c }]); }),
      ...(x.chain ? [card('Tempo', h('div.params', field('Tempo of the chain', bpm(tempo, (v) => { W.setChainTempos(x, v, tempos); mark(g, x); }))))] : []),
      entries('Tempo changes', 'Changes after the start.', ['Measure', 'Beat', 'Clock', 'Tempo'], tempos.map((e, i) => ({ cells: [...placeCells(meters, e.tick, (tick) => t(i, { tick })), bpm(e.tempo, (v) => t(i, { tempo: v }))], remove: () => putTempos(without(tempos, i)) })),
        () => { const last = tempos.at(-1), at = last ? W.placeOf(meters, last.tick).measure + 1 : 1; putTempos([...tempos, { tick: W.tickOf(meters, { measure: at, beat: 0 }), tempo: last?.tempo ?? tempo }]); }),
      events('Muted tracks', 'Which tracks are silent from which place.', meters, W.chainMutes(x), put((l) => W.setChainMutes(x, l)), false),
    ];
  }

  // ---- Outputs and the rest -------------------------------------------------------------------------------------------
  const GENERAL = 'Outputs, playing';
  function general(g, x, redraw) {
    const D = W.fieldsOf(x), isStyle = W.isStyle(x), pick = (d, o, l, i = 0, after = null) => setupSelect(g, x, d, i, o, after, l);
    const channels = TRACKS.map((c) => [c, String(c + 1)]), ports = [[0, 'Off'], [1, '1'], [2, '2'], [3, '3']], put = (d, i, v) => { S.setField(x.setup, d, i, v); W.forget(x); mark(g, x); };
    const out = (i, bit, l) => { const get = () => S.getField(x.setup, D.switches, i); return check(!!(get() & bit), (on) => put(D.switches, i, on ? get() | bit : get() & ~bit), `Track ${i + 1} ${l}`); };
    return [
      D.transpose ? card('Playing', h('div.params', field('Transpose', pick(D.transpose, S.TRANSPOSE, 'Transpose'), 'In semitones'))) : null,
      card('Tracks', table(['Track', ['Channel', 'The part with this receive channel plays the track, and the MIDI output uses it too'], ['Internal', 'The track plays the sounds of the unit'], ['External', 'The track goes to the MIDI output'], ['Port', 'The port of the MIDI output'],
        isStyle ? ['Plays with', 'The voice saved in the user phrase, or the voice of the part'] : ['Loop', 'The track starts again when it ends']],
      TRACK_NAMES.map((n, i) => [n, pick(D.midiOut, channels, `Track ${i + 1} channel`, i, () => { W.forget(x); redraw(); }), out(i, 1, 'internal'), out(i, 2, 'external'), pick(D.port, ports, `Track ${i + 1} port`, i),
        isStyle ? pick(D.ownVoice, [[0, 'The part\'s voice'], [1, 'The phrase\'s voice']], `Track ${i + 1} voice used`, i, () => W.forget(x)) : check(!!S.getField(x.setup, D.loop, i), (on) => put(D.loop, i, Number(on)), `Track ${i + 1} loop`)]))),
    ].filter(Boolean);
  }
  const songMore = [['own', 'Mixing voices', mixingVoices], ['scenes', 'Scenes', scenes]];
  const patternMore = [...songMore.slice(0, unit.patternScenes === false ? 1 : 2), ['chain', 'Chain', chain]];
  return { playEffects, midiDelay, gridGroove, voiceName, voiceLists, voices, GENERAL, general, songMore, patternMore, grooveOf, groovePane };
}
