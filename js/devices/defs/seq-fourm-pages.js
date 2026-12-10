// Sequential Fourm: the program page's file and program actions (open / save the Fourm files, copy / paste of the
// sequencer and the arpeggiator, templates, Initialize Seq / Voice, snapshots) and the Banks page (the Bank Loader with
// search and categories). Logic in seq-fourm-files.js; docs/devices/seq-fourm.md "Files and tools". The Generator page
// is the generic one (generic/views/generator.js).
import { h, clear, toast, formDialog, confirmDialog, downloadBlob, pickFiles, safeFileName } from '../../core/ui/dom.js';
import { objectApi, sendOut } from '../generic/objects.js';
import { nameOf, editFrame, programFrame, requestProgram, decodeProgram, isProgram, progLabel, CATEGORIES } from './seq-fourm.js';
import { ACCEPT, KINDS, readFile, wrap, progFile, bankSyx, TEMPLATE_GROUPS, applyGroups, initSequence, initVoice, categoryName } from './seq-fourm-files.js';

const BANKS = [[0, 'User 1'], [1, 'User 2'], [2, 'Factory 1'], [3, 'Factory 2']];
const progObj = (g) => g.def.objects.find((o) => o.key === 'program');
const base = (d) => safeFileName(nameOf(d) || 'Fourm program');
async function openBytes(accept = ACCEPT) {
  const [file] = await pickFiles(accept);
  return file ? { name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) } : null;
}
/** One program out of a file: the first, or the one chosen when it holds several. */
async function chooseProgram(file, title) {
  const f = readFile(file.bytes, file.name);
  if (f.items.length === 1) return f.items[0];
  const r = await formDialog(title, [{ key: 'i', label: 'Program', type: 'select', value: '0',
    options: f.items.map((it, i) => ({ value: String(i), label: `${it.bank != null ? progLabel(it.bank, it.prog) : i + 1} ${it.name}` })) }], 'Load');
  return r ? f.items[Number(r.i)] : null;
}
/** Into the editor and the Fourm's edit buffer. */
function useProgram(api, d, what) {
  api.setData(d);
  api.send(editFrame(d));
  toast(`${what}: in the editor and the Fourm's edit buffer`, 'good', 2200);
}

// ------------------------------------------------------------------ program page actions
const clip = { seq: null, arp: null };
const snapshots = [];
export const programActions = {
  async open(api) {
    try {
      const f = await openBytes();
      if (!f) return;
      const it = await chooseProgram(f, `Load a program from ${f.name}`);
      if (it) useProgram(api, it.data, `${it.name || 'Program'} loaded`);
    } catch (err) { toast(err.message, 'warn'); }
  },
  save(api) { downloadBlob(progFile(api.data), `${base(api.data)}${KINDS.prog.ext}`); },
  copy(api, part) { clip[part] = Uint8Array.from(api.data); toast(part === 'seq' ? 'Sequence copied' : 'Arpeggiator copied', 'good', 1500); },
  paste(api, part) {
    if (!clip[part]) { toast(`Copy a${part === 'seq' ? ' sequence' : 'n arpeggiator'} first.`, 'warn'); return; }
    useProgram(api, applyGroups(api.data, clip[part], [part]), part === 'seq' ? 'Sequence pasted' : 'Arpeggiator pasted');
  },
  async saveTemplate(api) {
    const r = await formDialog('Save as a template', [{ key: 'kind', label: 'Template', type: 'select', value: 'flt',
      options: [{ value: 'flt', label: 'Filter (filter and filter envelope)' }, { value: 'arp', label: 'Arpeggiator (with BPM and clock divide)' }, { value: 'seq', label: 'Sequencer' }] }], 'Save',
    'Fourm template files (.fourm_filter, .fourm_arp, .fourm_seq): the whole program goes in; a template applies only its part.');
    if (r) downloadBlob(wrap(r.kind, [api.data]), `${base(api.data)}${KINDS[r.kind].ext}`);
  },
  async applyTemplate(api) {
    try {
      const f = await openBytes('.fourm_filter,.fourm_arp,.fourm_seq,.fourm_prog,.fourm,.fourm_lib,.syx');
      if (!f) return;
      const kind = readFile(f.bytes, f.name).kind;
      let parts = TEMPLATE_GROUPS[kind];
      if (!parts) {
        const r = await formDialog('Apply which part?', [{ key: 'kind', label: 'Part', type: 'select', value: 'flt',
          options: [{ value: 'flt', label: 'Filter' }, { value: 'arp', label: 'Arpeggiator' }, { value: 'seq', label: 'Sequencer' }] }], 'Next');
        if (!r) return;
        parts = TEMPLATE_GROUPS[r.kind];
      }
      const it = await chooseProgram(f, `Template from ${f.name}`);
      if (it) useProgram(api, applyGroups(api.data, it.data, parts), `${it.name || 'Template'} applied`);
    } catch (err) { toast(err.message, 'warn'); }
  },
  initSeq(api) { useProgram(api, initSequence(api.data), 'Sequence initialized'); },
  initVoice(api) { useProgram(api, initVoice(api.data), 'Sound initialized (name, category and sequence kept)'); },
  snapshot(api) {
    snapshots.unshift({ at: new Date(), data: Uint8Array.from(api.data) });
    if (snapshots.length > 32) snapshots.pop();
    toast(`Snapshot ${snapshots.length} taken`, 'good', 1500);
  },
  async copyPaste(api) {
    const r = await formDialog('Copy / paste', [{ key: 'do', label: 'Do', type: 'select', value: 'copy-seq', options: [
      { value: 'copy-seq', label: 'Copy the sequence (64 steps, Seq Reset, Play Mode, Mod Dest)' },
      { value: 'paste-seq', label: `Paste the sequence${clip.seq ? ` (from ${nameOf(clip.seq)})` : ''}` },
      { value: 'copy-arp', label: 'Copy the arpeggiator (with BPM and clock divide)' },
      { value: 'paste-arp', label: `Paste the arpeggiator${clip.arp ? ` (from ${nameOf(clip.arp)})` : ''}` }] }], 'OK', 'A paste goes into this program and the Fourm\'s edit buffer.');
    if (!r) return;
    const [verb, part] = r.do.split('-');
    if (verb === 'copy') programActions.copy(api, part); else programActions.paste(api, part);
  },
  async templates(api) {
    const r = await formDialog('Templates', [{ key: 'do', label: 'Do', type: 'select', value: 'apply', options: [
      { value: 'apply', label: 'Apply a template (or the part of any program file)' }, { value: 'save', label: 'Save this program as a template' }] }], 'Next');
    if (r) await (r.do === 'save' ? programActions.saveTemplate(api) : programActions.applyTemplate(api));
  },
  async initialize(api) {
    const r = await formDialog('Initialize', [{ key: 'do', label: 'Do', type: 'select', value: 'seq', options: [
      { value: 'seq', label: 'An empty sequence (every step a rest, 16 steps); the sound stays' },
      { value: 'voice', label: 'The sound back to the Basic Program; the name, category and sequence stay' }] }], 'Initialize');
    if (r) (r.do === 'seq' ? programActions.initSeq : programActions.initVoice)(api);
  },
  async snapshotMenu(api) {
    const r = await formDialog('Snapshots', [{ key: 'do', label: 'Do', type: 'select', value: 'take', options: [
      { value: 'take', label: 'Keep the program as it is now' },
      ...snapshots.map((s, i) => ({ value: String(i), label: `Go back to ${s.at.toLocaleTimeString()}  ${nameOf(s.data)}` }))] }], 'OK', 'Snapshots are kept until the page is reloaded.');
    if (!r) return;
    if (r.do === 'take') programActions.snapshot(api); else useProgram(api, snapshots[Number(r.do)].data, 'Snapshot restored');
  },
  async snapshots(api) {
    if (!snapshots.length) { toast('No snapshots yet: Snapshot keeps the program as it is now.', 'info'); return; }
    const r = await formDialog('Snapshots', [{ key: 'i', label: 'Go back to', type: 'select', value: '0',
      options: snapshots.map((s, i) => ({ value: String(i), label: `${s.at.toLocaleTimeString()}  ${nameOf(s.data)}` })) }], 'Restore', 'Kept until the page is reloaded.');
    if (r) useProgram(api, snapshots[Number(r.i)].data, 'Snapshot restored');
  },
};

// ------------------------------------------------------------------ a program read from a slot; per program: play, edit, store, save
async function fetchSlot(g, bank, prog) {
  const api = objectApi(g, progObj(g));
  const d = await api.request(requestProgram(bank, prog), (raw) => isProgram(raw) && raw[4] === bank && raw[5] === prog, (raw) => decodeProgram(raw).data);
  g.setSlotName('program', bank, prog, nameOf(d));
  return d;
}
const audition = (g, d) => sendOut(g, editFrame(d), 'program:edit');
const toEditor = (g, d) => { g.setObjectData('program', d); toast(`${nameOf(d)}: on the Program page`, 'good', 1800); };
async function storeTo(g, d) {
  const r = await formDialog(`Store ${nameOf(d)}`, [
    { key: 'bank', label: 'Bank', type: 'select', value: '0', options: BANKS.map(([v, t]) => ({ value: String(v), label: t })) },
    { key: 'prog', label: 'Program (1-128)', type: 'number', value: 1, min: 1, max: 128 }], 'Store', 'Writes over the program in that slot on the Fourm.');
  if (!r) return;
  const bank = Number(r.bank), prog = Math.max(1, Math.min(128, r.prog)) - 1;
  sendOut(g, programFrame(d, bank, prog), 'program:store');
  g.setSlotName('program', bank, prog, nameOf(d));
  toast(`Stored in ${progLabel(bank, prog)}`, 'good');
}
const rowButtons = (g, d) => [
  h('button.btn.small', { title: 'Send to the Fourm\'s edit buffer (nothing is stored)', onclick: () => audition(g, d) }, 'Play'),
  h('button.btn.small', { title: 'Open it on the Program page', onclick: () => toEditor(g, d) }, 'Edit'),
  h('button.btn.small', { title: 'Write it into a slot on the Fourm', onclick: () => storeTo(g, d) }, 'Store…'),
  h('button.btn.small', { title: 'Save as a .fourm_prog program file', onclick: () => downloadBlob(progFile(d), `${base(d)}${KINDS.prog.ext}`) }, 'Save'),
];

// ------------------------------------------------------------------ the Banks page: the Bank Loader, search, categories
export function banksPage(root, g) {
  const st = { items: [], from: '', text: '', cat: -1 };
  const body = h('div.col');
  root.append(body);
  const shown = () => st.items.map((it, i) => [it, i]).filter(([it]) => (st.cat < 0 || it.category === st.cat) && (!st.text || it.name.toLowerCase().includes(st.text.toLowerCase())));
  async function open() {
    try {
      const f = await openBytes();
      if (!f) return;
      const r = readFile(f.bytes, f.name);
      st.items = r.items; st.from = `${f.name} (${KINDS[r.kind].label}, ${r.items.length} program${r.items.length === 1 ? '' : 's'})`;
      render();
    } catch (err) { toast(err.message, 'warn'); }
  }
  async function readBanks(banks) {
    const all = [];
    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    st.reading = true; st.stop = false; render();
    try {
      for (const bank of banks) {
        for (let p = 0; p < 128 && !st.stop && !g.stoppedSince?.(t0); p++) {
          g.setBusy?.(1, `Reading ${progLabel(bank, p)}`);
          const d = await fetchSlot(g, bank, p);
          all.push({ data: d, name: nameOf(d), category: d[86], bank, prog: p });
        }
      }
    } catch (err) { g.error(err, 'Read the banks'); } finally { g.setBusy?.(0); st.reading = false; }
    if (all.length) { st.items = all; st.from = `the Fourm (${all.length} programs read)`; }
    render();
  }
  async function sendAll(toBank) {
    const list = shown().map(([it]) => it);
    if (!list.length) return;
    const where = toBank == null ? 'their own slots' : `bank ${BANKS[toBank][1]} from slot 1`;
    if (toBank == null && list.some((it) => it.bank == null)) { toast('These programs carry no slots: send them to a bank instead.', 'warn'); return; }
    if (!(await confirmDialog('Send to the Fourm', `Write ${list.length} program(s) into ${where}? The programs there are replaced.`, 'Send', true))) return;
    const out = list.slice(0, toBank == null ? list.length : 128).map((it, i) => (toBank == null ? programFrame(it.data, it.bank, it.prog) : programFrame(it.data, toBank, i)));
    sendOut(g, out, 'program:bank');
    list.slice(0, out.length).forEach((it, i) => g.setSlotName('program', toBank ?? it.bank, toBank == null ? it.prog : i, it.name));
    toast(`${out.length} program(s) sent`, 'good');
  }
  async function save() {
    const list = shown().map(([it]) => it);
    if (!list.length) return;
    const r = await formDialog('Save the programs listed', [{ key: 'kind', label: 'As', type: 'select', value: 'syx', options: [
      { value: 'syx', label: 'SysEx bank (.syx / .fourm_bank: each program with its slot)' },
      { value: 'data', label: 'All FOURM Data (.fourm)' },
      { value: 'lib', label: 'Program Library (.fourm_lib)' }] }], 'Save', 'Fourm program files.');
    if (!r) return;
    const name = safeFileName(st.from.replace(/ \(.*$/, '').replace(/\.[^.]+$/, '') || 'Fourm');
    if (r.kind === 'syx') downloadBlob(bankSyx(list.map((it, i) => ({ data: it.data, bank: it.bank ?? 0, prog: it.prog ?? (i & 127) }))), `${name}.syx`);
    else downloadBlob(wrap(r.kind, list.map((it) => it.data)), `${name}${KINDS[r.kind].ext}`);
  }
  function render() {
    clear(body);
    const search = h('input', { type: 'search', placeholder: 'Search names', value: st.text, oninput: () => { st.text = search.value; list(); } });
    const cat = h('select', { onchange: () => { st.cat = Number(cat.value); list(); } }, [h('option', { value: '-1' }, 'All categories'), ...CATEGORIES.map((c, i) => h('option', { value: String(i), selected: i === st.cat }, c))]);
    const toBank = h('select', BANKS.map(([v, t]) => h('option', { value: String(v) }, t)));
    const tableBox = h('div');
    const list = () => {
      clear(tableBox);
      const rows = shown();
      tableBox.append(rows.length ? h('table.table.small', h('tbody', rows.map(([it, i]) => h('tr',
        h('td', it.bank != null ? progLabel(it.bank, it.prog) : String(i + 1)), h('td', it.name || '(no name)'), h('td', categoryName(it.category)),
        h('td.row', { style: 'gap:4px' }, ...rowButtons(g, it.data)))))) : h('p.muted', st.items.length ? 'Nothing matches.' : 'Open a file or read banks from the Fourm.'));
    };
    body.append(h('div.card', h('h3', 'Bank Loader'),
      h('p.muted.small', { title: 'Opens Fourm program files (.fourm, .fourm_bank, .fourm_lib, .fourm_prog, templates, a factory .dat) and .syx. Send to their slots writes each program where it came from; Send to bank writes them into one bank from slot 1.' },
        `Programs from ${st.from || 'nowhere yet'}.`),
      h('div.row.wrap', { style: 'gap:6px' },
        h('button.btn', { onclick: open }, 'Open file…'),
        st.reading ? h('button.btn', { title: 'Stop reading: the programs read so far are listed', onclick: () => { st.stop = true; } }, 'Stop')
          : [h('button.btn', { title: 'Read the two User banks (256 programs: about 7 minutes over MIDI DIN, less over USB)', onclick: () => readBanks([0, 1]) }, 'Read User banks'),
            h('button.btn', { title: 'Read all four banks (512 programs: about 13 minutes over MIDI DIN, less over USB)', onclick: () => readBanks([0, 1, 2, 3]) }, 'Read all banks')],
        h('button.btn', { disabled: !st.items.length, onclick: save }, 'Save…')),
      h('div.row.wrap', { style: 'gap:6px;margin-top:6px' }, search, cat,
        h('button.btn.small', { disabled: !st.items.length, title: 'Write the programs listed into the slots they came from', onclick: () => sendAll(null) }, 'Send to their slots'),
        h('span.small', ' or '), toBank,
        h('button.btn.small', { disabled: !st.items.length, title: 'Write the programs listed into this bank, from slot 1 on', onclick: () => sendAll(Number(toBank.value)) }, 'Send to bank')),
      tableBox));
    list();
  }
  render();
  return { destroy: () => {} };
}
