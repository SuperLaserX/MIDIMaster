// Yamaha Motif ES line: the pages for what the card files hold. This file: the file pages' common part (yamaha-disk-ui.js), the Files page and the
// Sounds page (the voices, performances, masters, mixing templates and system settings of an open file, to and from the live pages). Songs and
// patterns: yamaha-remix-ui-*.js; the settings of their tracks: yamaha-motif-ui-tracks.js; waveforms: -ui-samples.js; arpeggios: -ui-arps.js; the chain: -ui-play.js.

import { h, toast, confirmDialog, downloadBlob, shortNote } from '../../core/ui/dom.js';
import { sendOut } from '../generic/objects.js';
import { diskUi, card, button, table, lines, n2 } from './yamaha-disk-ui.js';

/** card: what yamaha-motif-card.js makes of a unit. */
export function motifUi({ unit, F, S, W }) {
  const { def } = unit, two = unit.second !== false; // each save makes two files
  const ID = def.format.id, NAME = W.NAME, [ALL, ALL2] = F.extensions('all'), has = (kind) => F.KINDS.includes(kind), ext = (kind) => F.extensions(kind)[0], EVERY = F.KINDS.flatMap(F.extensions), files = `.${ALL}${has('voices') ? ` or .${ext('voices')}` : ''}`;
  const OFFLINE = `Works on files, not live: the ${NAME} has no MIDI message for ${unit.offline}.`;
  const sound = (name) => /\.[a-z]8[a-z]$/i.test(name), stemOf = (name) => name.replace(/\.[^.]*$/, '');
  const count = (n, what) => `${n} ${what}${n === 1 ? '' : 's'}`;

  /** Every file but one with everything and a MIDI file: what it holds joins what is open. */
  async function openPart(g, name, bytes) {
    if (!bytes.length && sound(name)) return true; // the unit's second file: no waveforms
    const kind = W.kindOf(bytes), w = work(g);
    if (kind === 'sound') {
      const r = W.takeWaves(w.ws, bytes, stemOf(name));
      if (!r.count && !r.known) toast(`${name}: no waveforms`, 'good');
      else if (r.known) toast(`${name}: the sound of ${count(r.count, 'waveform')}`, 'good');
      else { w.unsaved.add('samples'); toast(`${name}: ${count(r.count, 'new waveform')}. No .${F.letter}7 file of the same name was open.`, 'good', 6000); }
      refresh(g);
      return true;
    }
    if (kind === 'all' || !has(kind)) return false;
    const file = W.readFile(bytes), ws = w.ws, report = [];
    if (kind === 'voices' && ws.voices.length && !(await confirmDialog(`Open ${name}`, `It replaces every voice${unit.plugins === false ? ' and drum voice' : ', drum voice and plug-in voice'} open in the editor.${w.unsaved.has('sounds') ? ' Some are not saved to a file.' : ''}`, 'Replace', w.unsaved.has('sounds')))) return true;
    if (kind === 'chain' && w.unsaved.has('play') && !(await confirmDialog(`Open ${name}`, 'It replaces the chain open in the editor, which is not saved to a file.', 'Replace', true))) return true;
    if (kind === 'arpeggios' && ws.arpeggios.length && !(await confirmDialog(`Open ${name}`, `It replaces the ${count(ws.arpeggios.length, 'user arpeggio')} open in the editor.${w.unsaved.has('arpeggios') ? ' They are not saved to a file.' : ''}`, 'Replace', w.unsaved.has('arpeggios')))) return true;
    const free = (k) => W.MAX[k] - ws[k].length;
    if (file.songs.length > free('songs') || file.styles.length > free('styles')) throw new Error(`The file has ${count(file.songs.length, 'song')} and ${count(file.styles.length, 'pattern')}; ${free('songs')} and ${free('styles')} places are free.`);
    const { items, taken } = W.takeFile(ws, file, stemOf(name));
    for (const [k, x] of items) {
      if (W.find(ws, k, x.no)) { const was = x.no; x.no = W.freeNo(ws, k); report.push(`${KINDS[k].title.slice(0, -1)} ${n2(was + 1)} ${W.nameOf(k, x)} has number ${n2(x.no + 1)} here: its own is taken.`); }
      W.put(ws, k, x); w.no[k] = x.no;
    }
    refresh(g);
    toast(`${name}: ${[...taken, ...(items.length ? [count(items.length, kind === 'songs' ? 'song' : 'pattern')] : [])].join(', ') || 'nothing in it'}`, 'good');
    await lines(`${name}: changed`, report);
    return true;
  }
  const KINDS = {
    ...(has('songs') ? { songs: { word: 'song', title: 'Songs', ext: ext('songs'), page: 'song', holds: (x) => `${count(W.usedTracks(x), 'track')}, ${count(W.songMeasures(x), 'measure')}` } } : {}),
    ...(has('patterns') ? { styles: { word: 'pattern', title: 'Patterns', ext: ext('patterns'), page: 'pattern', holds: (x) => `${count(W.LETTERS.filter((_, s) => W.sectionUsed(x, s)).length, 'section')}, ${count(x.phrases.filter((t) => t.length).length, 'phrase')}${x.chain ? ', chain' : ''}` } } : {}),
  };
  const {
    work, unsavedNames, refresh, mark, current, REAL_DISK, filesPage, savedBadge, setupNumber, setupSelect, putByte, setupBit, tabs, pageHead, nothingOpen,
    openFiles, openBytes, addNew, saveMidi, diskPage, voicePick,
  } = diskUi({
    id: ID, name: NAME, key: 'motifWork', W, S, X: W.X, kinds: KINDS,
    pages: { song: 'Song', style: 'Pattern', phrases: 'Phrases' },
    all: ALL, accept: [...EVERY.map((e) => `.${e.toLowerCase()}`), ...(has('songs') ? ['.mid', '.midi'] : [])].join(','), addAccept: '',
    fileTypes: `${NAME} files (${F.FILE_NAMES}${unit.waveforms ? `, and the .${F.letter}8 of the same name with the sound of their waveforms` : ''})${has('songs') ? ', MIDI files' : ''}`,
    notOurs: `Not a ${NAME} file (${F.FILE_NAMES}${unit.waveforms ? ` or their .${F.letter}8` : ''})${has('songs') ? ' or MIDI file' : ''}.`,
    types: {}, offline: OFFLINE, floppy: false,
    more: { sounds: 'the voices and performances', arpeggios: 'the arpeggios', ...(unit.waveforms ? { samples: 'the waveforms' } : {}), ...(has('songs') ? { chain: 'the song chain' } : {}), ...(has('chain') ? { play: 'the sequence play chain' } : {}) },
    texts: { page: 'Files', rest: unit.rest, move: `and move them on a ${unit.media}.`, badge: 'not checked with a real unit yet', real: `Files were checked against the operating system of the ${NAME} in an emulator, not yet with a real unit. Keep a copy of your files.`,
      disk: `Works on files on this computer. ${unit.waveforms ? `The ${NAME} saves two files each time, .${ALL.slice(0, 2)} and .${ALL2.slice(0, 2)} (the sound of its waveforms): open both, and copy both back to its ${unit.media}.` : two ? `Beside each file the ${NAME} saves a second one with an 8 in its ending. It is empty and not needed.` : `Copy a saved file to a ${unit.media} and load it on the ${NAME}.`}` },
    filesOf: W.filesOf, openOther: openPart, adopt: W.adopt, inOrder: (a, b) => sound(a) - sound(b),
  });

  // ---- Files page -----------------------------------------------------------------------------------------------------
  const PART_FILES = [['voices', 'Voices', 'sounds', `Every voice${unit.plugins === false ? ' and drum voice' : ', drum voice and plug-in voice'}`], ['songs', 'All songs', null, 'Every song, with the song chain'], ['patterns', 'All patterns', null, 'Every pattern'], ['arpeggios', 'Arpeggios', 'arpeggios', 'The user arpeggios'], ['waves', 'Waveforms', 'samples', 'The user waveforms'], ['chain', 'Chain', 'play', 'The chain of Sequence Play']].filter(([kind]) => has(kind));
  function savePart(g, kind, key) {
    const w = work(g);
    for (const [ext, bytes] of W.save(kind, w.ws)) downloadBlob(bytes, W.diskName(w.ws.name || unit.file, ext));
    if (key) w.unsaved.delete(key);
    for (const x of kind === 'songs' ? w.ws.songs : kind === 'patterns' ? w.ws.styles : []) w.unsaved.delete(x);
    if (kind === 'songs') w.unsaved.delete('chain');
  }
  function filesHome(root, g) {
    const main = diskPage(root, g);
    const more = filesPage(root, g, (box) => {
      const ws = work(g).ws, holds = { voices: ws.voices.length, songs: ws.songs.length, patterns: ws.styles.length, arpeggios: ws.arpeggios.length, waves: ws.samples.length, chain: !!ws.playChain };
      if (PART_FILES.length) box.append(card('Save one kind', h('div.row', PART_FILES.map(([kind, name, key, title]) => button(`${name} (.${ext(kind)})`, () => { try { savePart(g, kind, key); refresh(g); } catch (err) { g.error(err, 'Save'); } }, { title: `${title}${unit.waveforms ? `, and the .${F.extensions(kind)[1]} with the sound they use` : ''}`, disabled: !holds[kind] }))),
        h('p.small.muted', `On the ${NAME} load them with the type of the same name: ${unit.types}.`)),
      ...(has('songs') ? [songChain(g)] : []));
    });
    return { destroy() { main?.destroy?.(); more?.destroy?.(); } };
  }
  /** The song chain: up to 100 songs one after the other. */
  function songChain(g) {
    const w = work(g), list = w.ws.songChain, options = [...W.CHAIN_STEPS, ...Array.from({ length: W.MAX.songs }, (_, no) => { const x = W.find(w.ws, 'songs', no); return [no, x ? W.itemLabel('songs', x) : `${n2(no + 1)} (not open)`]; })];
    const put = (l) => { w.ws.songChain = l; mark(g, 'chain'); refresh(g); };
    return card('Song chain', h('p.small.muted', 'Songs that play one after the other. Saved in the file with everything and in the file with all songs.'),
      list.length ? table(['Step', 'Song', ''], list.map((no, i) => [String(i + 1), h('select', { 'aria-label': `Step ${i + 1}`, onchange: (e) => put(list.map((x, k) => (k === i ? options[e.target.selectedIndex][0] : x))) }, options.map(([v, t]) => h('option', { selected: v === no }, t))),
        h('td.row.slot-btns', button(['xmark'], () => put(list.filter((_, k) => k !== i)), { title: 'Remove' }))])) : null,
      h('div.row', button('Add', () => put([...list, w.ws.songs[0]?.no ?? 0]), { disabled: list.length > 99 })));
  }

  // ---- Sounds page ----------------------------------------------------------------------------------------------------
  const objectOf = (key) => def.objects.find((o) => o.key === key), pageOf = (key) => objectOf(key).page;
  const href = (key) => `#/d/${ID}/${key}`;
  const n3 = (v) => String(v).padStart(3, '0');
  /** The page's data of an object, or its start values. */
  const live = (g, key) => g.objectData[key] ?? objectOf(key).init();
  /** Put data on a live page. Nothing is sent. */
  function toPage(g, key, data) { g.setObjectData(key, Uint8Array.from(data)); toast(`It is on the ${pageOf(key)} page. Nothing is sent yet.`, 'good'); }
  /** A link that puts data on a live page and opens it. */
  const editLink = (g, key, data, title = `Open it on the ${pageOf(key)} page. Nothing is sent yet`) => h('a.btn.small.ghost', { href: href(key), title, onclick: () => g.setObjectData(key, Uint8Array.from(data())) }, 'Edit');

  function soundsPage(root, g) {
    return filesPage(root, g, (box, render) => {
      const w = work(g), ws = w.ws, saved = savedBadge(g, 'sounds'), done = () => { ws.changed = true; mark(g, 'sounds'); render(); };
      const banks = W.SOUNDS.filter((b) => ws[b.list].some((r) => r.no >= b.first && r.no < b.first + b.count));
      box.append(h('div.obj-top', h('div.row', h('h2', 'Sounds in the file'), saved.el, button('Open files', () => openFiles(g)), REAL_DISK()),
        shortNote(`The user ${['voices', 'performances', ...[['mixing', 'Multis'], ['remote', 'remote templates'], ['master', 'masters']].filter(([k]) => def.format.memories[k]).map(([, t]) => t)].join(', ').replace(/, ([^,]*)$/, ' and $1')} of an open ${files}. "Edit" shows one on its live page; "Take" puts what that page shows back into the file. The Head Library also opens these files.`)));
      if (!banks.length) { box.append(h('div.empty', `No ${files} is open. `, button('Open files', () => openFiles(g)))); return saved; }
      box.append(tabs(g, 'sounds', [...banks.map((b) => [b.key, b.label]), ...(ws.system && F.templates ? [['templates', 'Mixing templates']] : []), ...(ws.system ? [['system', 'System']] : [])], render));
      const key = w.tabs.sounds, bank = banks.find((b) => b.key === key);
      const take = (object, label, put) => async () => { if (!(await confirmDialog('Take from the page', `Replace ${label} in the file with what the ${pageOf(object)} page shows?`, 'Replace', true))) return; put(Uint8Array.from(live(g, object))); done(); };
      if (key === 'templates') {
        box.append(card(null, table(['Number', 'Name', ''], Array.from({ length: W.TEMPLATE_COUNT }, (_, i) => [n2(i + 1), W.templateName(ws, i), h('td.row.slot-btns', editLink(g, 'mixing', () => W.template(ws, i)), button('Take', take('mixing', `template ${i + 1}`, (d) => W.setTemplate(ws, i, d)), { title: 'Put what the Mixing page shows here' }))]))));
      } else if (key === 'system') {
        box.append(card(null, h('div.row', editLink(g, 'system', () => W.systemData(ws)), button('Take', take('system', 'the system settings', (d) => W.setSystem(ws, d)), { title: 'Put what the System page shows into the file' }), h('span.small.muted', 'On the unit, "without System" at LOAD leaves its own settings.'))));
      } else {
        const list = ws[bank.list].filter((r) => r.no >= bank.first && r.no < bank.first + bank.count), o = bank.object && objectOf(bank.object), index = (r) => r.no - bank.first;
        const store = (r) => async () => {
          if (!(await confirmDialog(`Store in the ${NAME}`, `Store ${r.name || '(no name)'} in ${bank.label} ${n3(index(r) + 1)} of the ${NAME}? This replaces what is there.`, 'Store', true))) return;
          try { sendOut(g, o.slots.store(bank.memory, index(r), g.ctx, W.pageData(bank, r))); await g.client.drain(); toast('Stored', 'good'); } catch (err) { g.error(err, 'Store'); }
        };
        box.append(card(null, bank.object === 'remote' ? h('p.small.muted', 'What the knobs do in DAW Remote mode: one template for each plug-in.') : null, !o ? h('p.small.muted', 'Sounds of a plug-in board: their names. The editor keeps them as they are.') : null,
          table(['Number', 'Name', ...(o ? [''] : [])], list.map((r) => [n3(index(r) + 1), r.name || '(no name)', ...(!o ? [] : [h('td.row.slot-btns', editLink(g, bank.object, () => W.pageData(bank, r)),
            button('Take', take(bank.object, `${bank.label} ${n3(index(r) + 1)}`, (d) => W.putRecord(ws, bank.list, W.withData(bank, r, d))), { title: `Put what the ${pageOf(bank.object)} page shows here` }),
            button('Store', store(r), { disabled: !g.connected || !r.data.some(Boolean), title: `Store it in the ${NAME} at the same number` }))])]))));
      }
      return saved;
    });
  }
  return { savePart, filesHome, live, toPage, editLink, soundsPage, work, unsavedNames, refresh, mark, current, REAL_DISK, filesPage, savedBadge,
    setupNumber, setupSelect, putByte, setupBit, tabs, pageHead, nothingOpen, openFiles, openBytes, addNew, saveMidi, diskPage, voicePick };
}
