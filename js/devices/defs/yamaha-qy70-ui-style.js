// Yamaha QY70: the Pattern page (a user style's six sections of phrases, its voices, effects and play effects) and the Phrases
// page (its 48 user phrases in the note editors, and the list of the 4,167 preset phrases), on a copy of a style
// (yamaha-qy70-ui.js).

import { h, toast, confirmDialog, dialog, formDialog } from '../../core/ui/dom.js';
import { openFile } from '../generic/views/groove-common.js';
import { button, card, field, lines, number, select, table, text, voicePick } from './yamaha-qy700-ui.js';
import { grooveOf, groovePane, METERS, ROOTS, TYPES } from './yamaha-qy700-ui-tracks.js';
import { phraseSounds } from './yamaha-qy700-ui-style.js';
import { readMidi } from './yamaha-qy700-smf.js';
import * as F from './yamaha-qy700-files.js';
import * as Q from './yamaha-qy70-format.js';
import * as W from './yamaha-qy70-work.js';
import * as X from './yamaha-qy70-xg.js';
import { addNew, current, itemsPage, mark, nothingOpen, pageHead, refresh, saveMidi, setupBit, setupNumber, setupSelect, tabs, work, PAGE_UNDO } from './yamaha-qy70-ui.js';
import { LISTS, PAN, UNIT, live, playEffects, run, toLive } from './yamaha-qy70-ui-song.js';

const D = Q.STYLE_FIELDS;
const n3 = (v) => String(v).padStart(3, '0');
const styleHead = (g, style, title, undo) => pageHead(g, 'styles', { title, undo, buttons: [button('New style', () => addNew(g, 'styles'))],
  name: text(8, Q.nameOf(style), (v) => { Q.setField(style.setup, D.name, 0, v); mark(g, style); refresh(g); }, 'Style name') });
const userLabel = (style, i) => { const p = W.userPhrase(style, i); return `US ${n3(i + 1)} ${p ? `(${p.measures} measure${p.measures > 1 ? 's' : ''})` : '(empty)'}`; };
const presetOption = (p) => [p.no, `${n3(p.no + 1)} ${p.name} (${p.measures})`];

// ---- Sections -----------------------------------------------------------------------------------------------------
/** Choose a track's phrase: resolves with a phrase, null (none) or undefined (cancelled). */
function choosePhrase(style, t, now, title) {
  const cats = W.categoriesOf(t), box = h('div.wide');
  const st = { kind: now?.user !== undefined ? 'user' : 'preset', user: now?.user ?? Math.max(0, style.phrases.findIndex((p) => p.length)), code: now?.code ?? cats[0][0] | 1, no: now?.no ?? 0 };
  const draw = () => {
    box.replaceChildren(h('div.tabs', [['preset', 'Preset phrase'], ['user', 'User phrase']].map(([k, l]) => h(`button${st.kind === k ? '.active' : ''}`, { onclick: () => { st.kind = k; draw(); } }, l))));
    if (st.kind === 'user') { box.append(h('div.params', field('User phrase', select(style.phrases.map((_, i) => [i, userLabel(style, i)]), st.user, (v) => { st.user = v; })))); return; }
    const go = (code) => { st.code = code; st.no = 0; draw(); };
    box.append(h('div.params', field('Category', select(cats, st.code & 0xf8, (v) => go(v | (st.code & 7)))), field('Beat', select(W.BEATS, st.code & 7, (v) => go((st.code & 0xf8) | v))),
      field('Phrase (measures)', select(W.presetList(st.code).map(presetOption), st.no, (v) => { st.no = v; }))));
  };
  draw();
  return dialog(title, box, [{ label: 'Cancel', value: { cancel: true } }, ...(now ? [{ label: 'Clear', value: { phrase: null } }] : []), { label: 'Set', primary: true, value: () => ({ phrase: st.kind === 'user' ? { user: st.user } : { code: st.code, no: st.no } }) }])
    .then((r) => (!r || r.cancel ? undefined : r.phrase));
}
function sections(g, style, redraw) {
  const done = () => { mark(g, style); redraw(); }, get = (d, s) => Q.getField(style.setup, d, s);
  const pick = (d, s, options, label) => setupSelect(g, style, d, s, options, `${Q.SECTION_NAMES[s]} ${label}`);
  const cell = (s, t) => {
    const p = W.readCell(style, s, t), x = p && W.phraseText(p, style), what = `${Q.SECTION_NAMES[s]}, track ${Q.STYLE_TRACK_NAMES[t]}`;
    return h('td', { style: { padding: '2px' } }, h(`button.btn.small${p ? '' : '.ghost'}`, { style: { width: '100%', minWidth: '84px', textAlign: 'left' }, 'aria-label': `${what}: ${x ? `${x.code} ${x.name}` : 'no phrase'}`,
      title: x ? `${x.code} ${x.name}${x.measures ? `, ${x.measures} measure${x.measures > 1 ? 's' : ''}` : ''}` : 'Set a phrase',
      onclick: async () => { const r = await choosePhrase(style, t, p, what); if (r !== undefined) { W.setCell(style, s, t, r); done(); } } }, x ? [h('div', x.code), h('div.small.muted', x.name)] : ' '));
  };
  return card('Sections', table(['Section', 'Measures', ...Q.STYLE_TRACK_NAMES.map((n, t) => [n, t < 2 ? 'Drums' : t === 2 ? 'Percussion' : t === 3 ? 'Bass' : 'Chords and melody'])], Q.SECTION_NAMES.map((n, s) => [n,
    number(get(D.measures, s) + 1, 1, Q.MAX_MEASURES, (v) => { Q.setField(style.setup, D.measures, s, v - 1); mark(g, style); }, { 'aria-label': `${n} measures` }), ...Q.STYLE_TRACK_NAMES.map((_, t) => cell(s, t))])),
  h('h3', { style: { marginTop: '12px' } }, 'Chords'), h('p.small.muted', 'What a section plays on the Pattern page.'),
  table(['Section', 'Root', 'Type', 'On bass', 'Copy the section to'], Q.SECTION_NAMES.map((n, s) => [n, pick(D.root, s, ROOTS, 'root'), pick(D.type, s, TYPES, 'chord type'), pick(D.bass, s, [...ROOTS, [12, '--']], 'on bass'),
    select([[-1, '...'], ...Q.SECTION_NAMES.map((l, i) => [i, l]).filter(([i]) => i !== s)], -1, async (to) => {
      const used = Array.from({ length: Q.STYLE_TRACKS }, (_, t) => W.readCell(style, to, t)).some(Boolean);
      if (used && !(await confirmDialog(`Copy to ${Q.SECTION_NAMES[to]}`, `It replaces the phrases and the chord of ${Q.SECTION_NAMES[to]}.`, 'Copy', true))) { redraw(); return; }
      W.copySection(style, s, to); done();
    }, { 'aria-label': `Copy ${n} to` })])));
}

// ---- Voices -------------------------------------------------------------------------------------------------------
const MODES = [[0, 'Normal'], [1, 'Drum'], [2, 'DrumSet1 (song)'], [3, 'DrumSet2 (song)'], [4, 'Style\'s drum setup']];
function voices(g, style, redraw) {
  const off = !g.connected, get = (d, i) => Q.getField(style.setup, d, i), done = () => { mark(g, style); redraw(); };
  const n = (d, i, l) => setupNumber(g, style, d, i, `Track ${Q.STYLE_TRACK_NAMES[i]} ${l}`);
  const ask = (what) => confirmDialog('Send to the QY70', `It replaces the ${what} the QY70 plays with now, also in the song it shows.`, 'Send');
  return [
    card('Voices', table(['Track', ['Own voice', 'On: the voice set here. Off (--- on the QY70): the voice saved in the phrase'], 'Mode', 'Bank and voice', 'Volume', 'Pan', 'Reverb', 'Chorus', 'Variation', ['Dry', 'Dry level'], 'Cutoff', 'Resonance', 'Attack', 'Decay', 'Release', ['Bend', 'Pitch bend range in semitones']], Q.STYLE_TRACK_NAMES.map((t, i) => [t,
      setupBit(g, style, D.ownVoice, i, `Track ${t}: own voice`),
      select(MODES, get(D.partMode, i), (v) => { W.setTrackMode(style, i, v); done(); }, { 'aria-label': `Track ${t} mode` }),
      voicePick({ msb: get(D.bankMsb, i), lsb: get(D.bankLsb, i), pgm: get(D.program, i) }, (m, l, p) => { W.setTrackVoice(style, i, m, l, p); done(); }, `Track ${t}`, LISTS),
      n(D.volume, i, 'volume'), setupSelect(g, style, D.pan, i, PAN, `Track ${t} pan`), n(D.reverb, i, 'reverb'), n(D.chorus, i, 'chorus'), n(D.variation, i, 'variation'), n(D.dry, i, 'dry level'),
      n(D.cutoff, i, 'cutoff'), n(D.resonance, i, 'resonance'), n(D.attack, i, 'attack'), n(D.decay, i, 'decay'), n(D.release, i, 'release'), n(D.bendRange, i, 'bend range')]))),
    card('The style\'s variation effect and drum setup', h('p.small.muted', 'Edited on the live pages: send them there, change them, copy them back. Reverb and chorus belong to the song.'), h('div.row',
      button('Variation: copy from the QY70', run(g, 'Copy the variation', async () => { const { lost } = W.setStyleVariation(style, await live(g, 'effects')); mark(g, style); toast('The variation effect is in the style', 'good'); await lines('Not in the style', lost); }), { disabled: off }),
      button('Variation: send', run(g, 'Send the variation', async () => { if (await ask('variation effect')) await toLive(g, [['effects', W.styleVariation(style, await live(g, 'effects'))]]); }), { disabled: off }),
      button('Drum setup: copy setup 1 from the QY70', run(g, 'Copy the drum setup', async () => { const { lost } = W.setStyleDrums(style, await live(g, 'drums')); mark(g, style); toast('Drum setup 1 is the style\'s', 'good'); await lines('Not in the style', lost); }), { disabled: off }),
      button('Drum setup: send to setup 1', run(g, 'Send the drum setup', async () => { if (await ask('drum setup 1')) await toLive(g, [['drums', W.styleDrums(style, await live(g, 'drums')), (l) => l.slice(0, X.NOTES)]]); }), { disabled: off }))),
  ];
}
const styleSettings = (g, style) => card('Style', h('div.params', field('Tempo', number(Q.getField(style.setup, D.tempo) / 10, 25, 300, (v) => { Q.setField(style.setup, D.tempo, 0, Math.round(v * 10)); mark(g, style); }, { step: 0.1, 'aria-label': 'Tempo' })),
  field('Time signature', setupSelect(g, style, D.meter, 0, METERS, 'Time signature'))),
table(['Track', 'Mute'], Q.STYLE_TRACK_NAMES.map((t, i) => [t, setupBit(g, style, D.mutes, i, `Mute track ${t}`)])));

export function patternPage(root, g) {
  return itemsPage(root, g, (box, render, undo) => {
    const style = current(g, 'styles');
    if (!style) { box.append(nothingOpen(g, 'styles', 'Pattern')); return null; }
    const head = styleHead(g, style, 'Pattern', undo);
    box.append(head.el, tabs(g, 'style', [['sections', 'Sections'], ['settings', 'Style'], ['voices', 'Voices'], ['effects', 'Play effects']], render));
    const t = work(g).tabs.style;
    if (t === 'sections') box.append(sections(g, style, render));
    else if (t === 'settings') box.append(styleSettings(g, style));
    else if (t === 'voices') box.append(...voices(g, style, render));
    else box.append(playEffects(g, style, D, Q.STYLE_TRACK_NAMES));
    return head;
  }, 'styles', 'style');
}

// ---- Phrases ------------------------------------------------------------------------------------------------------
function userPhrases(g, style, redraw) {
  const w = work(g), i = w.phrase, ph = W.userPhrase(style, i), out = [], last = Q.USER_PHRASES - 1;
  const put = (p) => { W.setPhrase(style, i, p); mark(g, style); redraw(); }, change = (o) => put({ ...W.userPhrase(style, i), ...o });
  const uses = W.phraseUses(style, i), at = W.trackOfPhrase(style, i), fresh = () => W.newPhrase(style, at < 0 ? w.at.newTrack ?? 4 : at);
  const importMidi = async () => {
    try {
      const f = await openFile('.mid,.midi');
      if (!f) return;
      const m = readMidi(f.bytes), list = W.midiTracks(m);
      if (!list.length) throw new Error('The file has no notes.');
      let k = 0;
      if (list.length > 1) { const r = await formDialog(f.name, [{ key: 'k', label: 'Track', type: 'select', value: 0, options: list.map((t, n) => ({ value: n, label: t.label })) }], 'Load'); if (!r) return; k = Number(r.k); }
      if (ph && !(await confirmDialog('Load a MIDI file', `It replaces the notes of ${userLabel(style, i)}.`, 'Replace', true))) return;
      const r = W.phraseFromMidi(m, list[k].t, ph ?? fresh());
      put(r.phrase);
      await lines(`${f.name}: changed for the QY70`, r.report);
    } catch (err) { g.error(err, 'Load a MIDI file'); }
  };
  out.push(h('div.row', select(style.phrases.map((_, k) => [k, userLabel(style, k)]), i, (v) => { w.phrase = v; redraw(); }, { 'aria-label': 'User phrase' }),
    button(['chevron-left'], () => { w.phrase = Math.max(0, i - 1); redraw(); }, { title: 'Previous' }), button(['chevron-right'], () => { w.phrase = Math.min(last, i + 1); redraw(); }, { title: 'Next' }),
    ph ? null : [at < 0 ? field('For track', select(Q.STYLE_TRACK_NAMES.map((n, t) => [t, n]), w.at.newTrack ?? 4, (v) => { w.at.newTrack = v; }, { 'aria-label': 'For track' })) : null, button('New phrase', () => put(fresh()))],
    button(['file-import', 'Open MIDI file'], importMidi, { title: 'A track of a MIDI file as this phrase' }),
    ph ? button(['file-export', 'Save MIDI file'], () => saveMidi(`${Q.nameOf(style)}_US${n3(i + 1)}`, W.phraseToMidi(ph))) : null,
    ph ? field('Copy to', select([[-1, '...'], ...style.phrases.map((_, k) => [k, userLabel(style, k)]).filter(([k]) => k !== i)], -1, async (to) => {
      if (style.phrases[to].length && !(await confirmDialog('Copy phrase', `It replaces ${userLabel(style, to)}.`, 'Copy', true))) { redraw(); return; }
      style.phrases[to] = Uint8Array.from(style.phrases[i]); w.phrase = to; mark(g, style); redraw(); })) : null,
    ph ? button(['xmark'], async () => { if (await confirmDialog('Delete phrase', `Delete ${userLabel(style, i)}?${uses.length ? ` ${uses.join(', ')} use${uses.length > 1 ? '' : 's'} it.` : ''}`, 'Delete', true)) put(null); }, { title: 'Delete this phrase' }) : null,
    uses.length ? h('span.small.muted', `Used in ${uses.join(', ')}`) : null));
  if (!ph) { out.push(h('div.empty', 'This user phrase is empty.')); return { out }; }
  const ownKit = X.isKitBank(ph.bank[0]);
  out.push(card('Phrase', h('div.params',
    field('Voice', voicePick({ msb: ph.bank[0], lsb: ph.bank[1], pgm: ph.program }, (m, l, p) => { const list = W.voiceOptions(m, l); change({ bank: [m, l], program: list.some(([v]) => v === p) ? p : list[0][0] }); }, 'Phrase', LISTS), 'For a track without a voice of its own'),
    field('Time signature', select(METERS, ph.meter, (v) => change({ meter: v, length: ph.measures * F.meterTicks(v), events: ph.events.filter((e) => e.tick < ph.measures * F.meterTicks(v)) }))),
    field('Phrase type', select(W.PHRASE_TYPES, ph.type, (v) => change({ type: v })), 'How the notes follow the chord'),
    field('Source chord', h('span.row', select(ROOTS, ph.root, (v) => change({ root: v }), { 'aria-label': 'Source chord root' }), select(TYPES, ph.chord, (v) => change({ chord: v }), { 'aria-label': 'Source chord type' })), 'The chord the phrase was played on')),
  h('p.small.muted', 'The QY70 has no screen for phrase type and source chord; it keeps them with the phrase.')));
  const pane = groovePane(g, style, grooveOf(g, { label: `US ${n3(i + 1)}`, maxBars: Q.MAX_MEASURES, open: () => W.phrasePattern(W.userPhrase(style, i)), sounds: phraseSounds(() => W.userPhrase(style, i)), unit: UNIT, undo: PAGE_UNDO,
    keep: (p) => { W.setPhrase(style, i, W.phraseFromPattern(W.userPhrase(style, i), p)); mark(g, style); } }), w.grooves);
  w.pane = pane;
  out.push(card(ownKit ? 'Notes (kit)' : 'Notes', pane.el));
  return { out, destroy() { const p = w.pane; w.pane = null; p?.destroy(); } };
}
function presetPhrases(g, redraw) {
  const at = (work(g).at.preset ??= { cat: W.categoriesOf(0)[0][0], beat: 1 }), list = W.presetList(at.cat | at.beat);
  return [h('div.row', field('Category', select([0, 2, 3, 4].flatMap(W.categoriesOf), at.cat, (v) => { at.cat = v; redraw(); })), field('Beat', select(W.BEATS, at.beat, (v) => { at.beat = v; redraw(); })),
    h('span.small.muted', `${list.length} phrases. Their notes are in the QY70 only: use them on the Pattern page, hear them on the unit.`)),
  table(['Number', 'Name', 'Measures', 'Time signature'], list.map((p) => { const m = F.meterOf(p.meter); return [n3(p.no + 1), p.name, p.measures, `${m.num}/${m.den}`]; }))];
}
export function phrasesPage(root, g) {
  return itemsPage(root, g, (box, render, undo) => {
    const style = current(g, 'styles'), head = style ? styleHead(g, style, 'Phrases', undo) : null;
    box.append(head?.el ?? nothingOpen(g, 'styles', 'Phrases'), tabs(g, 'phrases', [...(style ? [['user', 'User phrases']] : []), ['preset', 'Preset phrases']], render));
    if (style && work(g).tabs.phrases === 'user') {
      const r = userPhrases(g, style, render);
      box.append(...r.out);
      return { destroy() { r.destroy?.(); head.destroy(); } };
    }
    box.append(...presetPhrases(g, render));
    return head;
  }, 'styles', 'phrases');
}
