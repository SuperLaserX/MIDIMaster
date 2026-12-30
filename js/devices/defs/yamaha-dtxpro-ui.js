// Yamaha DTX-PRO / DTX-PROX: the Files page. User waves (WAV) into the unit and out of it, and the unit's own files: everything, all kits, one kit with
// its waves, the trigger setup (yamaha-dtxpro-files.js). Nothing here deletes a user voice.
import { h, toast, confirmDialog, formDialog, downloadBlob, pickFiles, safeFileName, shortNote, badge } from '../../core/ui/dom.js';
import { card, button, table, lines } from './yamaha-disk-ui.js';
import { startTransfer } from '../generic/dumpjob.js';
import * as player from '../../core/sample/player.js';
import { readAudio } from '../../core/sample/file.js';
import { nameOf, userNames } from './yamaha-dtxpro-params.js';
import { n2, n3, upTo, USER_KITS, USER_VOICES } from './yamaha-dtxpro-labels.js';
import * as X from './yamaha-dtxpro-files.js';

const OPEN = new WeakMap(); // the open device -> { file, name, saved, list }
const stateOf = (g) => { if (!OPEN.has(g)) OPEN.set(g, { file: null, name: '', saved: true, list: null }); return OPEN.get(g); };
export const ACCEPT = '.bin', stem = (t) => t.replace(/\.[^.]*$/, ''), sizeText = (n) => (n < 1000 ? `${n} bytes` : n < 1e6 ? `${(n / 1000).toFixed(0)} KB` : `${(n / 1e6).toFixed(1)} MB`);
export function openFile(g, bytes, name = '', saved = true) { Object.assign(stateOf(g), { file: X.readFile(bytes), name: stem(name) || 'DTX-PRO', saved }); g.emit?.('dtxpro-files'); }
export const job = (g, title, run, direction = 'read') => startTransfer(g, { title, direction, run: (io) => X.session(io, () => run(io)), text: 'The DTX-PRO shows its own page meanwhile.' });
/** What the unit holds. The names go to the voice lists of the Kit page. */
export async function readList(io, g) { const list = await X.listWaves(io); userNames(g.ctx).voices = list.voices.map((t) => t || X.EMPTY); return list; }
/** What is said before a file goes to the unit. */
export const QUESTIONS = {
  [X.ALL]: 'This replaces all user kits, click sets, settings, the trigger setup, the user song and all user waves of the unit with those of this file. Read and save everything first, so that you can go back. Do not switch the unit off meanwhile.',
  [X.ALL_KITS]: 'This replaces all 200 user kits and all user waves of the unit with those of this file. Read and save all kits first, so that you can go back. Do not switch the unit off meanwhile.',
  [X.TRIGGER]: 'This replaces the user trigger setup of the unit with that of this file.',
};

export function filesPage(root, g) {
  const box = h('div.obj-page'); root.append(box);
  const st = stateOf(g); let gone = false, working = false;
  const guard = (what, run) => async () => { if (working) return; working = true; try { await run(); } catch (err) { if (!err?.cancelled) g.error(err, what); } finally { working = false; if (!gone) render(); } };
  const on = (label, title, what, run) => button(label, guard(what, run), { title, disabled: !(g.connected || g.demo) });
  const bytesOf = async (f) => new Uint8Array(await f.arrayBuffer());
  const list = async () => { st.list = await job(g, 'Read the list of the unit', (io) => readList(io, g)); }, need = async () => { if (!st.list) await list(); return st.list; };
  const waveAt = (v, l) => st.list?.waves.find((w) => w.voice === v && w.layer === l), place = (w) => `${n3(w.voice + 1)}, layer ${w.layer + 1}`;
  async function put(f, voice, layer) {
    const w = await X.fitWave(await bytesOf(f)), name = X.waveName(f.name), old = waveAt(voice, layer), where = place({ voice, layer });
    if (!(await confirmDialog(old ? 'Replace a wave' : 'Send a wave', `${old ? `Replace "${old.name}" of user voice ${where} by "${name}"?` : `Put "${name}" into user voice ${where}?`} It goes straight into the memory of the unit.`, old ? 'Replace' : 'Send', !!old))) return;
    try { await job(g, `Send ${name}`, (io) => X.writeWave(io, voice, layer, w.bytes, name), 'send'); } catch (err) { st.list = null; throw err; }
    st.list = await job(g, 'Read the list of the unit', (io) => readList(io, g)); toast(`${name} is in user voice ${n3(voice + 1)}.`, 'good', 4000); lines('Changed to fit', w.text ? [`${f.name}: ${w.text}`] : []);
  }
  const add = async () => {
    const have = await need(), free = have.voices.findIndex((t) => !t);
    const r = await formDialog('Send a wave', [
      { key: 'voice', label: 'User voice', type: 'select', value: String(Math.max(0, free)), options: upTo(USER_VOICES, (i) => ({ value: String(i), label: `${n3(i + 1)} ${have.voices[i] || '(empty)'}` })) },
      { key: 'layer', label: 'Layer', type: 'select', value: '0', options: upTo(X.VOICE_LAYERS, (i) => ({ value: String(i), label: `${i + 1}` })) }], 'Choose the file'); if (!r) return;
    const [f] = await pickFiles('.wav,.aif,.aiff', false) ?? []; if (f) await put(f, Number(r.voice), Number(r.layer));
  };
  const take = (w) => job(g, `Read ${w.name}`, (io) => X.readWave(io, w.voice, w.layer));
  const KIT = () => [{ key: 'no', label: 'User kit', type: 'select', value: '0', options: upTo(USER_KITS, (i) => ({ value: String(i), label: `U${n3(i + 1)}` })) }];
  const read = (kind) => async () => {
    if (!st.saved && !(await confirmDialog('Read a file', 'The open file is not saved. Go on?', 'Go on', true))) return;
    let no = 0; if (kind === X.ONE_KIT) { const r = await formDialog('Read a user kit', KIT(), 'Read'); if (!r) return; no = Number(r.no); }
    const b = await job(g, `Read: ${X.KINDS[kind][1]}`, (io) => X.readBin(io, kind, no)); openFile(g, b, kind === X.ONE_KIT ? nameOf('kit')(X.readFile(b).kits[0].data) : `DTX-PRO ${X.KINDS[kind][1]}`, false);
  };
  const write = async () => {
    const { kind, bytes, kits } = st.file; let no = 0;
    if (kind === X.ONE_KIT) { const r = await formDialog('Write to a user kit', KIT(), 'Next'); if (!r) return; no = Number(r.no); }
    const text = QUESTIONS[kind] ?? `Write "${nameOf('kit')(kits[0].data)}" over user kit U${n3(no + 1)}? Its waves go to free user voices.`;
    if (!(await confirmDialog('Write to the unit', text, 'Write', true))) return;
    st.list = null; await job(g, `Write: ${X.KINDS[kind][1]}`, (io) => X.writeBin(io, kind, no, bytes, st.name), 'send'); toast('Written. Read the pages again.', 'good', 5000);
  };
  const storeTrigger = async () => {
    const d = g.objectData?.trigger; if (!d) throw new Error('Read the Trigger page first.');
    if (!(await confirmDialog('Store the trigger setup', `Store "${nameOf('trigger')(d)}" as the user setup of the unit? It replaces the one there.`, 'Store', true))) return;
    await job(g, 'Store the trigger setup', (io) => X.storeTrigger(io, d), 'send'); toast('Stored as the user setup.', 'good');
  };
  const waves = () => {
    const l = st.list, d = g.objectData?.kit, used = d ? X.voicesOf(d) : [];
    return card('User waves', h('div.row', on(['rotate', l ? 'Read again' : 'Read the list'], 'User voices and their waves', 'Read the list', list), on(['file-import', 'Send a wave'], 'A WAV or AIFF file, to a layer of a user voice', 'Send a wave', add)),
      h('p.small.muted', '100 user voices, each with up to ten layers. In a kit, choose the category User.'),
      used.length ? h('p.small', `The kit on the Kit page uses user voice ${used.map((v) => `${n3(v)}${l?.voices[v - 1] ? ` ${l.voices[v - 1]}` : ''}`).join(', ')}.`) : null,
      l && !l.waves.length ? h('div.empty', 'No user waves.') : null,
      l?.waves.length ? table(['Voice', 'Layer', 'Name', 'Velocity', 'Size', ''], l.waves.map((w) => [`${n3(w.voice + 1)} ${l.voices[w.voice]}`, String(w.layer + 1), w.name, `${w.low} to ${w.high}`, sizeText(w.size), h('span.row.slot-btns',
        on(['play'], 'Hear it on this computer', 'Play', async () => { const a = readAudio(await take(w)); await player.play({ channels: a.channels, rate: a.rate }); }),
        on(['file-export', 'Save WAV'], 'Read it from the unit', 'Save WAV', async () => downloadBlob(await take(w), `${safeFileName(w.name || 'Wave')}.wav`)),
        on(['file-import', 'Replace'], 'Another file in its place', 'Replace', async () => { const [f] = await pickFiles('.wav,.aif,.aiff', false) ?? []; if (f) await put(f, w.voice, w.layer); }))])) : null,
      shortNote('A complete dump does not hold the waves. To save them too, read "Everything" or "All kits" here. Waves are sent as 16-bit WAV files at 44.1 kHz; others are changed to that. A new layer has the velocity range 1 to 127: set it on the unit. Voices are deleted on the unit.'));
  };
  const unitFiles = () => card('Files of the unit', h('div.row', ...[[X.ALL, 'Everything', 'Kits, click sets, settings, trigger setup, user song and user waves'], [X.ALL_KITS, 'All kits', 'The 200 user kits and all user waves'], [X.ONE_KIT, 'One kit', 'With the waves that it uses'], [X.TRIGGER, 'Trigger setup', 'The user setup of the unit']].map(([kind, label, title]) => on(['download', `Read: ${label}`], title, 'Read', read(kind))), on(['upload', 'Store the trigger setup'], 'What is on the Trigger page, as the user setup of the unit', 'Store the trigger setup', storeTrigger)),
    h('p.small.muted', 'The same .bin files that the unit saves to a USB drive.'));
  const fileCards = (f) => [
    f.kits.length ? card('Kits', table(['Kit', 'Name', ''], f.kits.map((k) => [`U${n3(k.no + 1)}`, nameOf('kit')(k.data) || '(no name)', edit('kit', k.data, 'Kit')]))) : null,
    f.triggers.length ? card('Trigger setup', table(['Name', ''], f.triggers.map((k) => [nameOf('trigger')(k.data) || '(no name)', edit('trigger', k.data, 'Trigger')]))) : null,
    f.clicks.length ? card('Click sets', table(['Click set', 'Name', ''], f.clicks.map((k) => [n2(k.no + 1), nameOf('click')(k.data) || '(no name)', edit('click', k.data, 'Click')]))) : null,
    f.waves.length ? card('Waves in the file', table(['Name', 'Length', 'Rate', 'Sound'], f.waves.map((w) => [w.name, `${(w.frames / (w.rate || 1)).toFixed(2)} s`, `${w.rate / 1000} kHz`, w.channels === 2 ? 'stereo' : 'mono'])), h('p.small.muted', 'To get one as a WAV file, read it from the unit.')) : null];
  const edit = (key, d, page) => button('Edit', () => { g.setObjectData(key, Uint8Array.from(d)); toast(`${nameOf(key)(d)} is on the ${page} page. Send it there.`, 'good', 4000); }, { title: `Open it on the ${page} page` });
  function render() {
    const f = st.file, open = guard('Open', async () => { if (!st.saved && !(await confirmDialog('Open another file', 'The open file is not saved. Go on?', 'Go on', true))) return; const [x] = await pickFiles(ACCEPT, false) ?? []; if (x) openFile(g, await bytesOf(x), x.name); });
    box.replaceChildren(h('div.obj-top', h('div.row', button(['folder-open', 'Open a file'], open, { title: 'A .bin file of the DTX-PRO or DTX-PROX' }), f ? button(['floppy-disk', 'Save file'], () => { downloadBlob(f.bytes, `${safeFileName(st.name)}${ACCEPT}`); st.saved = true; render(); }) : null,
      f ? on(['upload', 'Write to the unit'], 'The editor asks first', 'Write', write) : null, f && !st.saved ? badge('not saved', 'warn') : null)), waves(), unitFiles());
    if (f) box.append(h('h2', `File: ${st.name}`), ...fileCards(f).filter(Boolean));
  }
  const offs = [g.on('dtxpro-files', () => { if (!gone) render(); })]; render();
  return { destroy() { gone = true; for (const off of offs) off?.(); player.stop?.(); } };
}
export const _test = { stateOf };
