// Yamaha's remixers with disk files (RM1x, RS7000): the Pattern page (which phrases the 16 sections of a style play on the 16 tracks, and the
// settings of the tracks) and the Phrases page (the 256 user phrases of a style in the note editors, the list of the preset phrases).

import { h, confirmDialog, dialog, formDialog } from '../../core/ui/dom.js';
import { openFile } from '../generic/views/groove-common.js';
import { card, button, field, select, number, text, table, lines } from './yamaha-disk-ui.js';
import { METERS } from './yamaha-qy700-ui-tracks.js';
import { PAGE_UNDO } from './yamaha-item-undo.js';
import { readMidi } from './yamaha-qy700-smf.js';
import { TRACK_NAMES } from './yamaha-remix-ui-tracks.js';

const n3 = (v) => String(v).padStart(3, '0');
/**
 * unit: { id, name, F, S, W, X: its modules, PHRASE_CATEGORIES, PHRASE_KINDS, presetPhrases: the preset phrases as far as they are known,
 *   presetPage: show their list, presets: a track can play them, phraseName: length of a phrase's name, word: what the unit calls a style, generalLabel, ui, tracks: as for remixSong(), nameField: from there }
 */
export function remixStyle({ id, name: UNIT, F, S, W, X, PHRASE_CATEGORIES, PHRASE_KINDS, presetPhrases, presetPage = true, presets = true, phraseName = 8, word = 'style', generalLabel = 'Arpeggio, knobs, outputs', nameField,
  ui: { work, mark, current, addNew, filesPage, pageHead, nothingOpen, tabs, setupNumber, saveMidi, voicePick }, tracks: { grooveOf, groovePane, voices, gridGroove, playEffects, midiDelay, general, more = [] } }) {
  const D = S.STYLE_FIELDS;
  const head = (g, style, title, undo) => pageHead(g, 'styles', { title, undo, name: nameField(g, 'styles', style), buttons: [button(`New ${word}`, () => addNew(g, 'styles'))] });
  const CATEGORY = PHRASE_CATEGORIES.map((c) => [c, `${W.kindCode(c)} ${PHRASE_KINDS[c >> 3][1]}`]);
  const measures = (n) => (n ? ` (${n})` : '');
  const presetList = (c) => presetPhrases(c).map((p, i) => [i, `${n3(i + 1)} ${p.name}${measures(p.measures)}`]);
  const userLabel = (style, i) => { const p = W.userPhrase(style, i); return `US ${n3(i + 1)} ${p ? `${p.name || '(no name)'}${measures(p.measures)}` : '(empty)'}`; };
  const userList = (style) => style.phrases.map((_, i) => [i, userLabel(style, i)]);

  /** Choose what a track plays in a section: resolves with { category, no }, { user }, null (nothing) or undefined (cancelled). */
  function choosePhrase(style, now, title) {
    const box = h('div.wide'), st = { kind: now?.user !== undefined || !presets ? 'user' : 'preset', user: now?.user ?? Math.max(0, style.phrases.findIndex((p) => p.length)), category: now?.category ?? 0, no: now?.no ?? 0 };
    const draw = () => box.replaceChildren(h('div.tabs', [...(presets ? [['preset', 'Preset phrase']] : []), ['user', 'User phrase']].map(([k, l]) => h(`button${st.kind === k ? '.active' : ''}`, { onclick: () => { st.kind = k; draw(); } }, l))),
      st.kind === 'user' ? h('div.params', field('User phrase', select(userList(style), st.user, (v) => { st.user = v; })))
        : h('div.params', field('Category', select(CATEGORY, st.category, (v) => { st.category = v; st.no = 0; draw(); })), field(presetPage ? 'Phrase (measures)' : 'Number', select(presetList(st.category), st.no, (v) => { st.no = v; }))));
    draw();
    return dialog(title, box, [{ label: 'Cancel', value: { cancel: true } }, ...(now ? [{ label: 'Clear', value: { cell: null } }] : []), { label: 'Set', primary: true, value: () => ({ cell: st.kind === 'user' ? { user: st.user } : { category: st.category, no: st.no } }) }]).then((r) => (!r || r.cancel ? undefined : r.cell));
  }

  function sections(g, style, redraw) {
    const w = work(g), s = w.section, done = () => { mark(g, style); redraw(); };
    const cell = (t) => {
      const now = W.cellAt(style, s, t), x = W.cellText(style, now);
      return h(`button.btn.small${now ? '' : '.ghost'}`, { style: { minWidth: '150px', textAlign: 'left' }, 'aria-label': `Track ${t + 1}: ${now ? `${x.code} ${x.name}` : 'no phrase'}`, title: now ? 'Choose another phrase' : 'Choose a phrase',
        onclick: async () => { const c = await choosePhrase(style, now, `Section ${W.LETTERS[s]}, track ${t + 1}`); if (c !== undefined) { W.setCell(style, s, t, c); done(); } } }, now ? `${x.code} ${x.name}` : 'No phrase');
    };
    const toPhrase = (t) => { const u = W.cellAt(style, s, t)?.user; return u === undefined ? '' : h('a.btn.small.ghost', { href: `#/d/${id}/files-phrases`, onclick: () => { w.phrase = u; w.tabs.phrases = 'user'; } }, 'Edit'); };
    return [
      h('div.tabs', W.LETTERS.map((l, i) => h(`button${i === s ? '.active' : ''}`, { title: W.sectionUsed(style, i) ? '' : 'No phrases yet', onclick: () => { w.section = i; redraw(); } }, l))),
      card(`Section ${W.LETTERS[s]}`, h('div.params', field('Measures', number(W.sectionLength(style, s), 1, 256, (v) => { S.setField(style.setup, D.measures, s, v - 1); mark(g, style); }, { 'aria-label': 'Measures' })),
        field('Time signature', select(METERS, S.getField(style.setup, D.meter, s), (v) => { S.setField(style.setup, D.meter, s, v); mark(g, style); }, { 'aria-label': 'Time signature' })),
        field(`Tempo of the ${word}`, number(S.getField(style.setup, D.tempo) / 10, 25, 300, (v) => { S.setField(style.setup, D.tempo, 0, Math.round(v * 10)); mark(g, style); }, { step: 0.1, 'aria-label': 'Tempo' })),
        field('Copy to', select([[-1, '...'], ...W.LETTERS.map((l, i) => [i, l]).filter(([i]) => i !== s)], -1, async (to) => {
          if (W.sectionUsed(style, to) && !(await confirmDialog(`Copy to section ${W.LETTERS[to]}`, `It replaces the phrases of section ${W.LETTERS[to]}.`, 'Copy', true))) { redraw(); return; }
          W.copySection(style, s, to); done(); }))),
      table(['Track', 'Phrase', 'Measures', ['Note shift', 'Semitones, -99 to 99'], ''], TRACK_NAMES.map((n, t) => [n, cell(t), W.cellText(style, W.cellAt(style, s, t)).measures || '', setupNumber(g, style, D.noteShift, s * 16 + t, null, `${n} note shift`), toPhrase(t)]))),
    ];
  }

  function patternPage(root, g) {
    return filesPage(root, g, (box, render, undo) => {
      const style = current(g, 'styles');
      if (!style) { box.append(nothingOpen(g, 'styles', 'Pattern')); return null; }
      const top = head(g, style, 'Pattern', undo);
      box.append(top.el, tabs(g, 'style', [['sections', 'Sections'], ['voices', 'Voices'], ['grid', 'Grid groove'], ['effects', 'Play effects'], ['delay', 'MIDI delay'], ...more, ['general', generalLabel]], render));
      const t = work(g).tabs.style;
      if (t === 'sections') box.append(...sections(g, style, render));
      else if (t === 'voices') box.append(...voices(g, style, render));
      else if (t === 'grid') box.append(gridGroove(g, style));
      else if (t === 'effects') box.append(playEffects(g, style));
      else if (t === 'delay') box.append(midiDelay(g, style));
      else box.append(...(more.find(([k]) => k === t)?.[2] ?? general)(g, style, render));
      return top;
    }, 'styles', 'style');
  }

  // ---- Phrases ------------------------------------------------------------------------------------------------------
  function userPhrases(g, style, redraw) {
    const w = work(g), i = w.phrase, ph = W.userPhrase(style, i), uses = W.phraseUses(style, i), track = W.phraseTrack(style, i, w.section), out = [];
    const put = (p) => { W.setPhrase(style, i, p); mark(g, style); redraw(); }, change = (o) => put({ ...W.userPhrase(style, i), ...o });
    const importMidi = async () => {
      try {
        const f = await openFile('.mid,.midi');
        if (!f) return;
        const m = readMidi(f.bytes), list = W.midiTracks(m);
        if (!list.length) throw new Error('The file has no notes.');
        let k = 0;
        if (list.length > 1) { const r = await formDialog(f.name, [{ key: 'k', label: 'Track', type: 'select', value: 0, options: list.map((t, n) => ({ value: n, label: t.label })) }], 'Load'); if (!r) return; k = Number(r.k); }
        if (ph && !(await confirmDialog('Load a MIDI file', `It replaces the notes of ${userLabel(style, i)}.`, 'Replace', true))) return;
        const r = W.phraseFromMidi(m, list[k].t, ph ?? W.newPhrase(style, { name: (list[k].t.name || f.name.replace(/\.[^.]*$/, '')).slice(0, phraseName), track }));
        put(r.phrase);
        await lines(`${f.name}: changed for the ${UNIT}`, r.report);
      } catch (err) { g.error(err, 'Load a MIDI file'); }
    };
    out.push(h('div.row', select(userList(style), i, (v) => { w.phrase = v; redraw(); }, { 'aria-label': 'User phrase' }), button(['chevron-left'], () => { w.phrase = Math.max(0, i - 1); redraw(); }, { title: 'Previous' }), button(['chevron-right'], () => { w.phrase = Math.min(255, i + 1); redraw(); }, { title: 'Next' }),
      ph ? null : button('New phrase', () => put(W.newPhrase(style, { track }))), button(['file-import', 'Open MIDI file'], importMidi, { title: 'A track of a MIDI file as this phrase' }),
      ph ? button(['file-export', 'Save MIDI file'], () => saveMidi(g, ph.name || `US${n3(i + 1)}`, W.phraseToMidi(style, ph, track)), { title: 'Save this phrase as a MIDI file' }) : null,
      ph ? field('Copy to', select([[-1, '...'], ...userList(style).filter(([k]) => k !== i)], -1, async (to) => {
        if (style.phrases[to].length && !(await confirmDialog('Copy phrase', `It replaces ${userLabel(style, to)}.`, 'Copy', true))) { redraw(); return; }
        W.setPhrase(style, to, W.userPhrase(style, i)); w.phrase = to; mark(g, style); redraw(); })) : null,
      ph ? button(['xmark'], async () => { if (await confirmDialog('Delete phrase', `Delete ${userLabel(style, i)}?${uses.length ? ` Section ${uses.join(', ')} plays it.` : ''}`, 'Delete', true)) put(null); }, { title: 'Delete this phrase' }) : null,
      h('span.small.muted', uses.length ? `Played in section ${uses.join(', ')}` : 'No section plays it: choose it on the Pattern page')));
    if (!ph) { out.push(h('div.empty', 'This user phrase is empty.')); return { out }; }
    const v = { msb: ph.bank[0], lsb: ph.bank[1], pgm: ph.program };
    out.push(card('Phrase', h('div.params', field('Name', text(phraseName, ph.name, (x) => change({ name: x }), 'Phrase name')),
      field('Voice', voicePick(v, (m, l, p) => { const list = X.voiceOptions(m, l); change({ bank: [m, l], program: list.some(([x]) => x === p) ? p : list[0][0] }); }, 'Phrase'), 'Heard on tracks that play with the phrase\'s voice (Pattern page, Voices)'),
      field('Time signature', select(METERS, ph.meter, (x) => { const length = ph.measures * F.meterTicks(x); change({ meter: x, length, events: ph.events.filter((e) => e.tick < length) }); }, { 'aria-label': 'Time signature' })))));
    const pane = w.pane = groovePane(g, style, grooveOf(g, { label: ph.name || `US ${n3(i + 1)}`, maxBars: 256, open: () => W.phrasePattern(style, W.userPhrase(style, i), track), keep: (p) => { W.setPhrase(style, i, W.phraseFromPattern(W.userPhrase(style, i), p)); mark(g, style); }, undo: PAGE_UNDO }));
    out.push(card(`Notes, played on channel ${track + 1}`, pane.el));
    return { out, destroy() { w.pane = null; pane.destroy(); } };
  }

  function presetTable(g, redraw) {
    const at = work(g).at, c = (at.presetCategory ??= 0), list = presetPhrases(c), known = list.filter((p) => p.name).length;
    return [h('div.row', field('Category', select(CATEGORY, c, (v) => { at.presetCategory = v; redraw(); })), h('span.small.muted', `${list.length} phrases. Their notes are in the ${UNIT}, not in its files: choose them on the Pattern page, hear them on the unit.${known < list.length ? ` The names of ${list.length - known} are not known here; the ${UNIT} shows them.` : ''}`)),
      table(['Number', 'Name', 'Measures'], list.map((p, i) => [`${W.kindCode(c)} ${n3(i + 1)}`, p.name, p.measures || '']))];
  }

  function phrasesPage(root, g) {
    return filesPage(root, g, (box, render, undo) => {
      const style = current(g, 'styles'), top = style ? head(g, style, 'Phrases', undo) : null;
      box.append(top?.el ?? nothingOpen(g, 'styles', 'Phrases'), tabs(g, 'phrases', [...(style ? [['user', 'User phrases']] : []), ...(presetPage ? [['preset', 'Preset phrases']] : [])], render));
      if (style && work(g).tabs.phrases === 'user') {
        const r = userPhrases(g, style, render);
        box.append(...r.out);
        return { destroy() { r.destroy?.(); top.destroy?.(); } };
      }
      if (presetPage) box.append(...presetTable(g, render));
      return top;
    }, 'styles', 'phrases');
  }
  return { patternPage, phrasesPage };
}
