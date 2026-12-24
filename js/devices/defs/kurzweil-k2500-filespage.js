// The Object files page of the K2500, K2600 and K2661: .KRZ, .K25 and .K26 files, from this computer, from disk and CD images or from
// the Head Library, and what is chosen of them sent to the unit with the samples it uses. What was opened stays while the
// editor is open, and a transfer goes on when another page is shown.

import { h, clear, toast, confirmDialog, dialog, downloadBlob, pickFiles, safeFileName } from '../../core/ui/dom.js';
import { chooseSub } from '../../core/ui/mainlib.js';
import { BlobSource } from '../../core/disk/source.js';
import { openImage, IMAGE_FILE, CUE_FILE } from '../../core/disk/image.js';
import { parseCue, firstDataTrack } from '../../core/disk/cue.js';
import { writeWav } from '../../core/wav.js';
import { readKrz, readAudio, findKurzweilFiles, KURZWEIL_FILE } from '../kurzweil-k2000/disk/krz.js';
import { closure } from '../kurzweil-k2000/disk/importer.js';
import { Soundblock } from '../kurzweil-k2000/model/soundblock.js';
import { fileObjects, describe, plan, sendPlan, fileFromPatches, hasAudio, typeText } from './kurzweil-k2500-files.js';
import { T } from './kurzweil-k2500-model.js';

const MODES = [['free', 'The next free IDs from 200'], ['keep', 'The IDs of the file'], ['bank', 'The same places in bank']];
const GROUPS = [['all', 'All', () => true], ['program', 'Programs', (t) => t === T.PROGRAM], ['setup', 'Setups', (t) => t === T.SETUP], ['keymap', 'Keymaps', (t) => t === T.KEYMAP], ['sample', 'Samples', (t) => t === T.SAMPLE], ['song', 'Songs', (t) => t === T.SONG], ['other', 'Other', (t) => ![T.PROGRAM, T.SETUP, T.KEYMAP, T.SAMPLE, T.SONG].includes(t)]];
const size = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const time = (s) => (s >= 5400 ? `${(s / 3600).toFixed(1)} hours` : s >= 90 ? `${Math.round(s / 60)} min` : `${Math.max(1, Math.round(s))} s`);
const states = new Map();

export function filesPage(root, K, _params, { def }) {
  if (!states.has(K.id)) states.set(K.id, { files: [], cur: null, mode: 'free', bank: 2, group: 'all', job: null, existing: null, memory: null });
  const st = states.get(K.id), { g, name: UNIT } = K;
  let gone = false;
  const left = h('div', { style: { width: '320px', flex: '0 0 320px' } }), right = h('div.col.grow', { style: { minWidth: '0' } }), jobBox = h('div', { style: { margin: '12px 0' } });
  root.append(h('h1', 'Object files'), h('div.sub', '.KRZ, .K25 and .K26 files, also from disk and CD images. A second of audio at 44.1 kHz takes about 45 seconds.'),
    h('div.row', h('button.btn.primary', { onclick: () => pick() }, 'Open files...'), h('button.btn', { onclick: () => fromLibrary() }, 'From Head Library...')), jobBox,
    h('div.row', { style: { alignItems: 'flex-start', flexWrap: 'nowrap', gap: '16px' } }, left, right));

  // ------------------------------------------------------------------ files
  async function pick() {
    const list = [...(await pickFiles('.krz,.k25,.k26,.iso,.bin,.cue,.img,.ima', true) ?? [])], cue = list.find((f) => CUE_FILE.test(f.name)), cueText = cue ? await cue.text() : null;
    const track = cueText ? firstDataTrack(parseCue(cueText)) : null;
    for (const f of list) {
      try {
        if (KURZWEIL_FILE.test(f.name)) st.files.push({ name: f.name, open: () => readKrz(new BlobSource(f, f.name)) });
        else if (IMAGE_FILE.test(f.name)) {
          const own = track && track.fileName.toLowerCase() === f.name.toLowerCase(), img = await openImage(f, { name: f.name, ...(own ? { cueText } : {}) }), found = await findKurzweilFiles(img.volume);
          for (const x of found) st.files.push({ name: x.path, from: f.name, open: () => readKrz(img.volume.fileSource(x.entry)) });
          if (!found.length) toast(`${f.name}: no Kurzweil files in it.`, 'warn');
        } else if (!CUE_FILE.test(f.name)) toast(`${f.name} is no Kurzweil file or disk image.`, 'warn');
      } catch (err) { K.error(err, f.name); }
    }
    if (gone) return;
    drawFiles();
    if (!st.cur && st.files.length === 1) await choose(st.files[0]);
  }
  async function fromLibrary() {
    try {
      const lib = await g.host.shell.mainLibrary();
      if (!lib.subs().length) { toast('The Head Library is empty.', 'warn'); return; }
      const sub = await chooseSub(lib, 'Send from the Head Library', { allowNew: false, okLabel: 'Next', device: g.entry });
      if (!sub) return;
      const rows = (await lib.getSub(sub)).patches.filter((r) => /^kurzweil-k2(000|500|600|661)$/.test(r.device) && r.kind !== 'song'), by = new Map();
      for (const r of rows) { const p = await lib.getPatch(sub, r.id); if (p.native?.objects || p.native?.bytes) { const k = p.source?.file || 'No file'; by.set(k, [...(by.get(k) ?? []), p]); } } // one file at a time: another file's IDs mean other objects
      if (!by.size) { toast('There is no Kurzweil material in it.', 'warn'); return; }
      const names = [...by.keys()], sel = h('select', names.map((n, i) => h('option', { value: i }, `${n} (${by.get(n).length})`)));
      if (names.length > 1 && !(await dialog('Send from the Head Library', h('label.field', 'From the file', sel), [{ label: 'Cancel', value: false }, { label: 'Open', value: true, primary: true }]))) return;
      const name = names[Number(sel.value) || 0], f = { name, from: 'Head Library', ids: 'shown', open: () => fileFromPatches(def, by.get(name), (id) => lib.getSample(sub, id), name) };
      st.files.push(f); drawFiles(); await choose(f);
    } catch (err) { K.error(err, 'From Head Library'); }
  }
  function drawFiles() {
    clear(left).append(st.files.length ? h('div.table-wrap', { style: { maxHeight: 'calc(100vh - 290px)' } }, h('table.list', h('tbody', st.files.map((f) => h(`tr${st.cur?.file === f ? '.sel' : ''}`, { style: { cursor: 'pointer' }, onclick: () => choose(f) }, h('td', f.name, f.from ? h('div.small.muted', f.from) : null),
      h('td', h('button.btn.small', { title: 'Take it off this list', onclick: (e) => { e.stopPropagation(); st.files = st.files.filter((x) => x !== f); if (st.cur?.file === f) st.cur = null; drawFiles(); draw(); } }, 'Close'))))))) : h('div.empty', 'No file open.'));
  }
  async function choose(f) {
    if (st.job) { toast('Wait until the transfer is done.', 'warn'); return; }
    try {
      const file = await f.open(), krz = f.ids === 'shown' ? file : fileObjects(file), items = describe(def, krz);
      st.cur = { file: f, krz, items, picked: new Set(items.filter((i) => i.status === 'ok').map((i) => i.key)) };
    } catch (err) { st.cur = null; K.error(err, f.name); }
    if (gone) return;
    drawFiles(); draw();
    if (K.online() && !K.busy) await look();
  }
  /** What is in the unit's RAM already, and how much is free. False when it could not be read. */
  async function look() {
    let known = false;
    try {
      const all = new Map();
      for (const type of new Set((st.cur?.items ?? []).map((i) => i.type))) all.set(type, new Set((await K.list(type, true)).map((i) => i.id)));
      st.existing = all; known = true; st.memory = await K.memory();
    } catch (err) { K.error(err, `Reading the ${UNIT}'s lists`); }
    if (!gone) draw();
    return known;
  }

  // ------------------------------------------------------------------ what a file holds
  async function saveWav(it) {
    try {
      const b = new Soundblock(it.data), parts = b.headers.filter(hasAudio).slice(0, b.stereo ? 2 : 1), n = Math.min(...parts.map((x) => x.frames)), x = parts[0], pcm = [];
      for (const p of parts) pcm.push(await readAudio(st.cur.krz, p.start, n));
      downloadBlob(writeWav(pcm, x.rate, x.looped ? { start: Math.max(0, x.loopStart - x.start), end: n - 1 } : null), `${safeFileName(it.name)}.wav`, 'audio/wav');
    } catch (err) { K.error(err, it.name); }
  }
  const about = (it) => (it.issue ? h('span.small.muted', `Not sent: ${it.issue}`) : it.audio ? h('span.small.muted', it.audio.romOnly ? 'plays ROM' : `${it.audio.seconds.toFixed(2)} s, ${it.audio.rate} Hz${it.audio.stereo ? ', stereo' : ''}${it.audio.parts > (it.audio.stereo ? 2 : 1) ? `, ${it.audio.parts} parts` : ''}`) : null);
  function draw() {
    const top = right.querySelector?.('.table-wrap')?.scrollTop ?? 0;
    clear(right); drawJob();
    const c = st.cur;
    if (!c) { right.append(h('div.empty', 'Open a file to see what it holds.')); return; }
    const need = closure(c.items, c.picked), pick1 = GROUPS.find(([k]) => k === st.group)[2], shown = c.items.filter((i) => pick1(i.type)), can = shown.filter((i) => i.status === 'ok');
    const all = h('input', { type: 'checkbox', title: 'All shown', checked: can.length > 0 && can.every((i) => c.picked.has(i.key)), onchange: () => { for (const i of can) if (all.checked) c.picked.add(i.key); else c.picked.delete(i.key); draw(); } });
    const table = h('div.table-wrap', { style: { maxHeight: 'calc(100vh - 470px)', minHeight: '180px' } }, h('table.list', h('thead', h('tr', h('th', all), h('th', 'Type'), h('th', 'ID'), h('th', 'Name'), h('th', ''), h('th', ''))), h('tbody', shown.map((i) => {
      const used = !c.picked.has(i.key) && need.has(i.key), box = h('input', { type: 'checkbox', checked: c.picked.has(i.key), disabled: i.status !== 'ok', onchange: () => { if (box.checked) c.picked.add(i.key); else c.picked.delete(i.key); draw(); } });
      return h('tr', h('td', box), h('td', typeText(i.type)), h('td.mono.muted', String(i.id)), h('td', i.name), h('td', used ? h('span.badge', 'Used, goes too') : about(i)), h('td', i.audio && !i.audio.romOnly && i.status === 'ok' ? h('button.btn.small', { onclick: () => saveWav(i) }, 'WAV') : null));
    }))));
    const warnings = c.krz.warnings ?? [];
    right.append(h('div.card', h('div.card-head', h('h2', c.file.name), h('span.tag', `${c.items.length} objects`)), warnings.length ? h('div.notice.warn', K.say(warnings.join(' '))) : null,
      h('div.tabs', GROUPS.filter(([k, , f]) => k === 'all' || c.items.some((i) => f(i.type))).map(([k, label, f]) => h(`button${k === st.group ? '.active' : ''}`, { onclick: () => { st.group = k; draw(); } }, `${label} (${c.items.filter((i) => f(i.type)).length})`))), table), sendCard(c));
    table.scrollTop = top;
  }
  const thePlan = (c) => plan(def, c.items, c.picked, { mode: st.mode, bank: st.bank, existing: st.existing ?? new Map(), rom: K.names });
  function sendCard(c) {
    const p = thePlan(c), replaced = p.steps.filter((s) => s.replaces), short = st.memory && (p.words * 2 > st.memory.sampleFreeK * 1024 || p.bytes > st.memory.programFreeK * 1024);
    const mode = h('select', { onchange: () => { st.mode = mode.value; draw(); } }, MODES.map(([value, label]) => h('option', { value, selected: value === st.mode }, label)));
    const bank = h('select', { onchange: () => { st.bank = Number(bank.value); draw(); } }, [2, 3, 4, 5, 6, 7, 8, 9].map((b) => h('option', { value: String(b), selected: b === st.bank }, `${b}00-${b}99`)));
    return h('div.card', h('div.row', h('label.field', 'IDs in the unit', mode), st.mode === 'bank' ? h('label.field', 'Bank', bank) : null, h('span.grow', { style: { alignSelf: 'center' } }, `${p.steps.length} objects, ${size(p.words * 2 + p.bytes)}, about ${time(p.seconds)}.`),
      h('button.btn.primary', { disabled: !p.steps.length || !!st.job || !K.online(), onclick: () => send() }, `Send to ${UNIT}`)),
    short ? h('div.notice.warn', `More than the unit has free: ${size(st.memory.sampleFreeK * 1024)} for samples, ${size(st.memory.programFreeK * 1024)} for the rest.`) : null,
    replaced.length ? h('div.notice.warn', `Replaces ${replaced.length} in the unit: ${replaced.slice(0, 6).map((s) => `${typeText(s.type)} ${s.newId}`).join(', ')}${replaced.length > 6 ? '...' : ''}`) : null,
    p.skipped.length ? h('div.small.muted', `Not sent: ${p.skipped.slice(0, 4).map((s) => `${typeText(s.item.type)} ${s.item.id} (${s.reason})`).join('; ')}${p.skipped.length > 4 ? `; ${p.skipped.length - 4} more` : ''}`) : null,
    K.online() ? null : h('div.notice.warn', `Connect the ${UNIT} to send.`));
  }

  // ------------------------------------------------------------------ sending
  async function send() {
    const c = st.cur;
    if (st.job || !K.online()) return;
    if (K.busy) { toast('A transfer is already running.', 'warn'); return; }
    if (!(await look())) return; // what would be replaced is not known
    const p = thePlan(c), replaced = p.steps.filter((s) => s.replaces).length;
    if (replaced && !(await confirmDialog('Replace objects?', `${replaced} object${replaced === 1 ? '' : 's'} in the ${UNIT} ${replaced === 1 ? 'is' : 'are'} replaced.`, 'Replace', true))) return;
    const job = st.job = { log: [], result: null, redraw: null };
    draw();
    try {
      job.result = await K.sds(null, (sds, show) => { job.card = K.card; job.redraw?.(); return sendPlan(K, sds, p, c.krz, { existing: st.existing, log: (text, kind) => { job.log.push({ text, kind }); }, progress: (i, f, text) => show((i + f) / p.steps.length, `${i + 1} of ${p.steps.length}: ${text}`) }); });
      const r = job.result, bad = r.failed.length;
      job.text = `${r.done.length} of ${p.steps.length} sent.${bad ? ` ${r.failed[0].step.name}: ${r.failed[0].error}` : ''}${r.cancelled ? ' Cancelled.' : ''}`;
      toast(job.text, bad || r.cancelled ? 'warn' : 'good', 7000);
    } catch (err) { job.text = K.say(err.message); K.error(err, 'Sending'); }
    st.last = { text: job.text, bad: !job.result || job.result.failed.length || job.result.cancelled, log: job.log }; st.job = null;
    if (K.online()) await job.after?.();
  }
  function drawJob() {
    clear(jobBox);
    if (st.job) { st.job.redraw = drawJob; st.job.after = async () => { if (!gone) await look(); }; if (st.job.card) jobBox.append(st.job.card); } else if (st.last) {
      jobBox.append(h(`div.notice${st.last.bad ? '.warn' : ''}`, h('div.row', h('span.grow', st.last.text), h('button.btn.small', { onclick: () => { st.last = null; drawJob(); } }, 'Close')), st.last.log.length ? h('details', h('summary.small', 'Details'), st.last.log.map((x) => h('div.small', x.text))) : null));
    }
  }

  drawFiles(); draw();
  if (st.cur && K.online() && !K.busy) look();
  return { destroy() { gone = true; } };
}
