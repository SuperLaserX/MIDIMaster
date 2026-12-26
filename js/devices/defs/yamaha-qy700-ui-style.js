// Yamaha QY700: the Pattern page (a style's eight sections of phrases, voices, play effects) and the Phrases page (its 99 user
// phrases in the note editors, and the list of the 3,876 preset phrases), on styles from disk files (yamaha-qy700-ui.js).

import { h, toast, confirmDialog, dialog, formDialog } from '../../core/ui/dom.js';
import { sendOut, loadObject } from '../generic/objects.js';
import { openFile } from '../generic/views/groove-common.js';
import * as F from './yamaha-qy700-files.js';
import * as S from './yamaha-qy700-setup.js';
import * as W from './yamaha-qy700-work.js';
import * as X from './yamaha-qy700-xg.js';
import { readMidi } from './yamaha-qy700-smf.js';
import { CATEGORIES, BEATS, STARTS, PHRASES, phraseInfo } from './yamaha-qy700-phrases.js';
import { work, mark, refresh, current, addNew, filesPage, pageHead, nothingOpen, tabs, card, button, field, select, number, text, table, setupNumber, setupSelect, setupBit, voicePick, saveMidi, lines } from './yamaha-qy700-ui.js';
import { PAGE_UNDO } from './yamaha-item-undo.js';
import { grooveOf, groovePane, playEffects, drumTables, userTemplate, thru, ROOTS, TYPES, METERS } from './yamaha-qy700-ui-tracks.js';

const D = S.STYLE_FIELDS, WINDOW = 16;
const n3 = (v) => String(v).padStart(3, '0');
const PAN = Array.from({ length: 128 }, (_, v) => [v, X.panText(v)]);
const tracks = Array.from({ length: 16 }, (_, i) => `Track ${i + 1}`);
const styleHead = (g, style, title, undo, buttons = []) => pageHead(g, 'styles', { title, undo, buttons: [button('New style', () => addNew(g, 'styles')), ...buttons],
  name: text(8, W.nameOf('styles', style), (v) => { S.setField(style.setup, D.name, 0, v); mark(g, style); refresh(g); }, 'Style name') });

// ---- Phrase choice ------------------------------------------------------------------------------------------------
const presetList = (cat, beat) => { const k = cat * 3 + beat, end = STARTS[k + 1] ?? PHRASES; return Array.from({ length: end - STARTS[k] }, (_, i) => { const p = phraseInfo(STARTS[k] + i); return [p.index, `${n3(p.no)} ${p.name} (${p.measures})`]; }); };
const BEAT_NAMES = [['16', '4/4, 16 beat'], ['08', '4/4, 8 beat'], ['34', '3/4']].map(([k, t]) => [BEATS.indexOf(k), t]);
/** Choose what a track plays from a measure: resolves with a phrase, 'rest', null (nothing) or undefined (cancelled). */
function choosePhrase(style, now, title) {
  const box = h('div.wide'), st = { kind: now?.user !== undefined ? 'user' : now === 'rest' ? 'rest' : 'preset', user: now?.user ?? Math.max(0, style.phrases.findIndex((p) => p.length)), preset: typeof now === 'number' ? now : 0 };
  const draw = () => {
    box.replaceChildren(h('div.tabs', [['preset', 'Preset phrase'], ['user', 'User phrase'], ['rest', 'Rest']].map(([k, l]) => h(`button${st.kind === k ? '.active' : ''}`, { onclick: () => { st.kind = k; draw(); } }, l))));
    if (st.kind === 'preset') {
      const i = phraseInfo(st.preset);
      const go = (cat, beat) => { st.preset = presetList(cat, beat)[0]?.[0] ?? st.preset; draw(); };
      box.append(h('div.params', field('Category', select(CATEGORIES.map(([c, n], k) => [k, `${c} ${n}`]), i.category, (v) => go(v, i.beat))), field('Beat', select(BEAT_NAMES, i.beat, (v) => go(i.category, v))), field('Phrase (measures)', select(presetList(i.category, i.beat), st.preset, (v) => { st.preset = v; }))));
    } else if (st.kind === 'user') box.append(h('div.params', field('User phrase', select(style.phrases.map((_, i) => [i, userLabel(style, i)]), st.user, (v) => { st.user = v; }))));
    else box.append(h('p.small.muted', 'The track is silent from here.'));
  };
  draw();
  const value = () => (st.kind === 'preset' ? st.preset : st.kind === 'user' ? { user: st.user } : 'rest');
  return dialog(title, box, [{ label: 'Cancel', value: { cancel: true } }, ...(now !== undefined ? [{ label: 'Clear', value: { phrase: null } }] : []), { label: 'Set', primary: true, value: () => ({ phrase: value() }) }]).then((r) => (!r || r.cancel ? undefined : r.phrase));
}
const userLabel = (style, i) => { const p = W.userPhrase(style, i); return `US ${n3(i + 1)} ${p ? `${p.name || '(no name)'} (${p.measures})` : '(empty)'}`; };

// ---- Sections -----------------------------------------------------------------------------------------------------
function sections(g, style, redraw) {
  const w = work(g), s = w.section, n = W.sectionLength(style, s), sec = W.readSection(style, s);
  const pages = Math.ceil(n / WINDOW), page = Math.min(w.at.sectionPage ?? 0, pages - 1), from = page * WINDOW, shown = Math.min(WINDOW, n - from);
  const done = () => { mark(g, style); redraw(); };
  const cell = (t, m) => {
    const items = sec.tracks[t].items, own = items.find((e) => e.measure === m), last = items.filter((e) => e.measure < m).at(-1), x = own ? W.phraseText(own.phrase, style) : null;
    return h('td', { style: { padding: '2px' } }, h(`button.btn.small${own ? '' : '.ghost'}`, { style: { width: '100%', minWidth: '84px', textAlign: 'left' }, 'aria-label': `Track ${t + 1}, measure ${m + 1}: ${x ? `${x.code} ${x.name}` : 'nothing set'}`,
      title: x ? `${x.code} ${x.name}${x.measures ? `, ${x.measures} measure${x.measures > 1 ? 's' : ''}` : ''}` : last ? `${W.phraseText(last.phrase, style).code} goes on` : 'Set a phrase',
      onclick: async () => { const p = await choosePhrase(style, own?.phrase, `Section ${W.LETTERS[s]}, track ${t + 1}, measure ${m + 1}`); if (p !== undefined) { W.setCell(style, s, t, m, p); done(); } } },
    x ? [h('div', x.code), x.name ? h('div.small.muted', x.name) : null] : last && last.phrase !== 'rest' ? '→' : ' '));
  };
  const shorter = (v) => sec.tracks.some((t) => t.items.some((e) => e.measure >= v));
  return [
    h('div.tabs', W.LETTERS.map((l, i) => h(`button${i === s ? '.active' : ''}`, { onclick: () => { w.section = i; w.at.sectionPage = 0; redraw(); } }, `${l} ${S.getField(style.setup, D.sectionNames, i)}`.trim()))),
    card(`Section ${W.LETTERS[s]}`, h('div.params', field('Name', text(8, S.getField(style.setup, D.sectionNames, s), (v) => { S.setField(style.setup, D.sectionNames, s, v); done(); }, 'Section name')),
      field('Measures', number(n, 1, 256, async (v) => { if (shorter(v) && !(await confirmDialog('Shorter section', `Phrases after measure ${v} are removed.`, 'Shorten', true))) { redraw(); return; } W.setSectionLength(style, s, v); done(); }, { 'aria-label': 'Measures' })),
      field('Next section', select([...W.LETTERS.map((l, i) => [i, l]), [8, 'End']], S.getField(style.setup, D.next, s), (v) => { S.setField(style.setup, D.next, s, v); mark(g, style); }), 'What the QY700 plays after it'),
      pages > 1 ? field('Shown', select(Array.from({ length: pages }, (_, i) => [i, `${i * WINDOW + 1}-${Math.min(n, (i + 1) * WINDOW)}`]), page, (v) => { w.at.sectionPage = v; redraw(); })) : null,
      field('Copy to', select([[-1, '...'], ...W.LETTERS.map((l, i) => [i, l]).filter(([i]) => i !== s)], -1, async (to) => {
        if (style.sections[to].length && !(await confirmDialog(`Copy to section ${W.LETTERS[to]}`, `It replaces the phrases of section ${W.LETTERS[to]}.`, 'Copy', true))) { redraw(); return; }
        W.copySection(style, s, to); done(); }))),
    table(['Track', ...Array.from({ length: shown }, (_, i) => String(from + i + 1))], tracks.map((t, i) => [t, ...Array.from({ length: shown }, (_, m) => cell(i, from + m))]))),
  ];
}

// ---- Voices -------------------------------------------------------------------------------------------------------
const MODES = [[0, 'NORMAL'], [1, 'DRUM'], [2, 'DRUMS1 (song)'], [3, 'DRUMS2 (song)'], [4, 'Style\'s drum setup']];
function setVoice(style, i, msb, lsb, pgm) {
  const list = X.voiceOptions(msb, lsb), v = list.some(([p]) => p === pgm) ? pgm : list[0][0], kit = X.isKitBank(msb), mode = S.getField(style.setup, D.partMode, i);
  for (const [d, x] of [[D.bankMsb, msb], [D.bankLsb, lsb], [D.program, v]]) S.setField(style.setup, d, i, x);
  if (kit !== mode > 0) S.setField(style.setup, D.partMode, i, kit ? 1 : 0);
  if (kit && mode === 4) { S.setField(style.setup, D.drumKitBank, 0, msb); S.setField(style.setup, D.drumKit, 0, v); }
}
const live = async (g, key) => (g.loadedKeys.has(key) && g.objectData[key] ? g.objectData[key] : loadObject(g, g.def.objects.find((o) => o.key === key)));
function voices(g, style, redraw) {
  const num = (d, i, l) => setupNumber(g, style, d, i, null, `Track ${i + 1} ${l}`), get = (d, i) => S.getField(style.setup, d, i), off = !g.connected;
  const run = (what, fn) => async () => { try { await fn(); } catch (err) { g.error(err, what); } };
  const send = async (key, data) => { if (!(await confirmDialog('Send to the QY700', `It replaces the ${key === 'effects' ? 'effects' : 'drum setup 1'} the QY700 plays with now. Nothing is stored.`, 'Send'))) return; g.setObjectData(key, data); sendOut(g, X.objectMessages(key, data, g.ctx).slice(0, key === 'drums' ? X.NOTES : undefined)); await g.client.drain(); toast('Sent', 'good'); };
  return [
    card('Voices', table(['Track', ['Own voice', 'On: the voice set here. Off: the voice saved in the phrase'], 'Mode', 'Bank and voice', 'Volume', 'Pan', 'Reverb', 'Chorus', 'Variation', 'Cutoff', 'Resonance', 'Attack', 'Decay', 'Release'], tracks.map((t, i) => [t,
      setupBit(g, style, D.ownVoice, i, `Track ${i + 1}: own voice`),
      select(MODES, get(D.partMode, i), (v) => { S.setField(style.setup, D.partMode, i, v); mark(g, style); }, { 'aria-label': `Track ${i + 1} mode` }),
      voicePick({ msb: get(D.bankMsb, i), lsb: get(D.bankLsb, i), pgm: get(D.program, i) }, (m, l, p) => { setVoice(style, i, m, l, p); mark(g, style); redraw(); }, `Track ${i + 1}`),
      num(D.volume, i, 'volume'), setupSelect(g, style, D.pan, i, PAN, null, `Track ${i + 1} pan`), num(D.reverb, i, 'reverb'), num(D.chorus, i, 'chorus'), num(D.variation, i, 'variation'), num(D.cutoff, i, 'cutoff'), num(D.resonance, i, 'resonance'), num(D.attack, i, 'attack'), num(D.decay, i, 'decay'), num(D.release, i, 'release')]))),
    card('The style\'s effects and drum setup', h('p.small.muted', 'Edited on the live pages: send them there, change them, copy them back.'), h('div.row',
      button('Effects: copy from the QY700', run('Copy effects', async () => { const { lost } = W.setStyleEffects(style, await live(g, 'effects')); mark(g, style); toast('The effects are in the style', 'good'); await lines('Not in the style', lost); }), { disabled: off }),
      button('Effects: send', run('Send effects', () => send('effects', W.styleEffects(style))), { disabled: off }),
      button('Drum setup: copy setup 1 from the QY700', run('Copy drum setup', async () => { W.setStyleDrums(style, await live(g, 'drums')); mark(g, style); toast('Drum setup 1 is the style\'s', 'good'); }), { disabled: off }),
      button('Drum setup: send to setup 1', run('Send drum setup', async () => send('drums', W.styleDrums(style, await live(g, 'drums')))), { disabled: off }))),
  ];
}
const styleSettings = (g, style, redraw) => {
  const d = style.setup;
  return card('Style', h('div.params', field('Tempo', number(S.getField(d, D.tempo) / 10, 25, 300, (v) => { S.setField(d, D.tempo, 0, Math.round(v * 10)); mark(g, style); }, { step: 0.1, 'aria-label': 'Tempo' })),
    field('Time signature', select(METERS, S.getField(d, D.meter), (v) => { S.setField(d, D.meter, 0, v); mark(g, style); })), field('Icon', select(Array.from({ length: 160 }, (_, i) => [i, `Icon ${i + 1}`]), d[D.icon.at], (v) => { d[D.icon.at] = v; mark(g, style); }), 'The picture the QY700 shows for the style')),
  table(['Track', 'Mute', ['Thru', 'Play effects bypassed']], tracks.map((t, i) => [t, setupBit(g, style, D.mutes, i, `Mute track ${i + 1}`), thru(g, style, D, i, t)])));
};

export function patternPage(root, g) {
  return filesPage(root, g, (box, render, undo) => {
    const style = current(g, 'styles');
    if (!style) { box.append(nothingOpen(g, 'styles', 'Pattern')); return null; }
    const head = styleHead(g, style, 'Pattern', undo);
    box.append(head.el, tabs(g, 'style', [['sections', 'Sections'], ['settings', 'Style'], ['voices', 'Voices'], ['effects', 'Play effects'], ['drums', 'Drum tables']], render));
    const t = work(g).tabs.style;
    if (t === 'sections') box.append(...sections(g, style, render));
    else if (t === 'settings') box.append(styleSettings(g, style, render));
    else if (t === 'voices') box.append(...voices(g, style, render));
    else if (t === 'effects') box.append(...playEffects(g, style, D, tracks, true));
    else box.append(drumTables(g, style, D, render), userTemplate(g, style, D, render));
    return head;
  }, 'styles', 'style');
}

// ---- Phrases ------------------------------------------------------------------------------------------------------
/** A phrase plays on part 1 with its own voice. */
export const phraseSounds = (phrase) => (before) => {
  const ph = phrase(), parts = Uint8Array.from(before);
  if (!ph) return { parts, used: [] };
  parts.set([ph.bank[0], ph.bank[1], ph.program], 1); parts[7] = X.isKitBank(ph.bank[0]) ? 1 : 0; parts[5] = 1;
  return { parts, used: [0] };
};
const NOTES = Array.from({ length: 128 }, (_, n) => [n, `${n} ${X.noteText(n)}`]);

function userPhrases(g, style, redraw) {
  const w = work(g), i = w.phrase, ph = W.userPhrase(style, i), out = [];
  const put = (p) => { W.setPhrase(style, i, p); mark(g, style); redraw(); }, change = (o) => put({ ...W.userPhrase(style, i), ...o });
  const uses = W.phraseUses(style, i), pick = select(style.phrases.map((_, k) => [k, userLabel(style, k)]), i, (v) => { w.phrase = v; redraw(); }, { 'aria-label': 'User phrase' });
  const importMidi = async () => {
    try {
      const f = await openFile('.mid,.midi');
      if (!f) return;
      const m = readMidi(f.bytes), list = W.midiTracks(m);
      if (!list.length) throw new Error('The file has no notes.');
      let k = 0;
      if (list.length > 1) { const r = await formDialog(f.name, [{ key: 'k', label: 'Track', type: 'select', value: 0, options: list.map((t, n) => ({ value: n, label: t.label })) }], 'Load'); if (!r) return; k = Number(r.k); }
      if (ph && !(await confirmDialog('Load a MIDI file', `It replaces the notes of ${userLabel(style, i)}.`, 'Replace', true))) return;
      const r = W.phraseFromMidi(m, list[k].t, ph ?? W.newPhrase(style, { name: (list[k].t.name || f.name.replace(/\.[^.]*$/, '')).slice(0, 12) }));
      put(r.phrase);
      await lines(`${f.name}: changed for the QY700`, r.report);
    } catch (err) { g.error(err, 'Load a MIDI file'); }
  };
  out.push(h('div.row', pick, button(['chevron-left'], () => { w.phrase = Math.max(0, i - 1); redraw(); }, { title: 'Previous' }), button(['chevron-right'], () => { w.phrase = Math.min(98, i + 1); redraw(); }, { title: 'Next' }),
    ph ? null : button('New phrase', () => put(W.newPhrase(style))), button(['file-import', 'Open MIDI file'], importMidi, { title: 'A track of a MIDI file as this phrase' }),
    ph ? button(['file-export', 'Save MIDI file'], () => saveMidi(g, ph.name, W.phraseToMidi(ph))) : null,
    ph ? field('Copy to', select([[-1, '...'], ...style.phrases.map((_, k) => [k, userLabel(style, k)]).filter(([k]) => k !== i)], -1, async (to) => {
      if (style.phrases[to].length && !(await confirmDialog('Copy phrase', `It replaces ${userLabel(style, to)}.`, 'Copy', true))) { redraw(); return; }
      style.phrases[to] = Uint8Array.from(style.phrases[i]); w.phrase = to; mark(g, style); redraw(); })) : null,
    ph ? button(['xmark'], async () => { if (await confirmDialog('Delete phrase', `Delete ${userLabel(style, i)}?${uses.length ? ` Section ${uses.join(', ')} uses it.` : ''}`, 'Delete', true)) put(null); }, { title: 'Delete this phrase' }) : null,
    uses.length ? h('span.small.muted', `Used in section ${uses.join(', ')}`) : null));
  if (!ph) { out.push(h('div.empty', 'This user phrase is empty.')); return { out }; }
  const kit = X.isKitBank(ph.bank[0]);
  out.push(card('Phrase', h('div.params', field('Name', text(12, ph.name, (v) => change({ name: v }), 'Phrase name')),
    field('Voice', voicePick({ msb: ph.bank[0], lsb: ph.bank[1], pgm: ph.program }, (m, l, p) => { const list = X.voiceOptions(m, l); change({ bank: [m, l], program: list.some(([v]) => v === p) ? p : list[0][0] }); }, 'Phrase')),
    field('Time signature', select(METERS, ph.meter, (v) => change({ meter: v, length: ph.measures * F.meterTicks(v), events: ph.events.filter((e) => e.tick < ph.measures * F.meterTicks(v)) }))),
    field('Phrase type', select(F.PHRASE_TYPES, ph.type, (v) => change({ type: v })), 'How the notes follow the chord'), field('Retrigger', select([[0, 'Off'], [1, 'On']], ph.retrigger, (v) => change({ retrigger: v })), 'How a playing note follows a chord change'),
    field('Low limit', select(NOTES, ph.low, (v) => change({ low: v }))), field('High limit', select(NOTES, ph.high, (v) => change({ high: v }))),
    field('High key', select(ROOTS, ph.highKey, (v) => change({ highKey: v })), 'Highest root the phrase is moved up to'),
    field('Source chord', h('span.row', select(ROOTS, ph.root, (v) => change({ root: v }), { 'aria-label': 'Source chord root' }), select(TYPES, ph.chord, (v) => change({ chord: v }), { 'aria-label': 'Source chord type' })), 'The chord the phrase was played on'))));
  const pane = w.pane = groovePane(g, style, grooveOf(g, { label: ph.name || 'Phrase', maxBars: 256, undo: PAGE_UNDO, open: () => W.phrasePattern(W.userPhrase(style, i)), sounds: phraseSounds(() => W.userPhrase(style, i)),
    keep: (p) => { W.setPhrase(style, i, W.phraseFromPattern(W.userPhrase(style, i), p)); mark(g, style); } }));
  out.push(card(kit ? 'Notes (kit)' : 'Notes', pane.el));
  return { out, destroy() { const p = w.pane; w.pane = null; p?.destroy(); } };
}

function presetPhrases(g, redraw) {
  const at = (work(g).at.preset ??= { cat: 0, beat: 0 }), k = at.cat * 3 + at.beat, first = STARTS[k], end = STARTS[k + 1] ?? PHRASES;
  return [h('div.row', field('Category', select(CATEGORIES.map(([c, n], i) => [i, `${c} ${n}`]), at.cat, (v) => { at.cat = v; redraw(); })), field('Beat', select(BEAT_NAMES, at.beat, (v) => { at.beat = v; redraw(); })),
    h('span.small.muted', `${end - first} phrases. Their notes are in the QY700, not in its files: use them on the Pattern page, hear them on the unit.`)),
  table(['Number', 'Name', 'Measures', 'Time signature'], Array.from({ length: end - first }, (_, i) => { const p = phraseInfo(first + i), m = F.meterOf(p.meter); return [p.code, p.name, p.measures, `${m.num}/${m.den}`]; }))];
}

export function phrasesPage(root, g) {
  return filesPage(root, g, (box, render, undo) => {
    const style = current(g, 'styles'), head = style ? styleHead(g, style, 'Phrases', undo) : null;
    box.append(head?.el ?? nothingOpen(g, 'styles', 'Phrases'), tabs(g, 'phrases', [...(style ? [['user', 'User phrases']] : []), ['preset', 'Preset phrases']], render));
    if (style && work(g).tabs.phrases === 'user') {
      const r = userPhrases(g, style, render);
      box.append(...r.out);
      return { destroy() { r.destroy?.(); head.destroy?.(); } };
    }
    box.append(...presetPhrases(g, render));
    return head;
  }, 'styles', 'phrases');
}
