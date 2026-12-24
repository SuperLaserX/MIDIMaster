// The Prophet-5's Tape page: programs to and from its cassette interface as WAV files (sequential-prophet-5-tape.js),
// and .syx files of the MIDI kit's dumps (with or without F7). Programs held here go to the Program page, the Branch
// Library, a WAV file to play into CASSETTE IN, or a .syx file. Nothing is sent to the unit from this page.
import { h, clear, toast, downloadBlob, pickFiles, safeFileName, formDialog } from '../../core/ui/dom.js';
import { parseWav, mixToMono } from '../../core/wav.js';
import { joinMsgs } from '../generic/dumpjob.js';
import * as T from './sequential-prophet-5-tape.js';
import { PROGRAM_SIZE, FILE_SIZE, FILES, programLabel, panelLabel, programFrame, splitDumps, get } from './sequential-prophet-5.js';

const waves = (d) => {
  const w = [];
  if (get(d, 'sawA')) w.push('Saw');
  if (get(d, 'pulseA')) w.push('Pulse');
  const a = w.length ? `A ${w.join('+')}` : 'A off';
  const v = [];
  if (get(d, 'sawB')) v.push('Saw');
  if (get(d, 'triB')) v.push('Tri');
  if (get(d, 'pulseB')) v.push('Pulse');
  return `${a}, ${v.length ? `B ${v.join('+')}` : 'B off'}${get(d, 'loFreqB') ? ' (Lo)' : ''}${get(d, 'unison') ? ', Unison' : ''}`;
};

export function tapePage(root, g) {
  const st = { slots: new Array(FILE_SIZE * FILES.length).fill(null), file: 0, source: '' };
  const body = h('div.col');
  root.append(body);

  const inFile = (f) => st.slots.slice(f * FILE_SIZE, (f + 1) * FILE_SIZE);
  const fileBytes = (f) => { const out = new Uint8Array(T.BYTES_ALL); inFile(f).forEach((d, i) => { if (d) out.set(d, i * PROGRAM_SIZE); }); return out; };
  const count = (f) => inFile(f).filter(Boolean).length;
  const model = g.entry?.model || 'Prophet-5';

  function take(list, source, at = null) {
    // list: [{ pp, data }]; at: the file (0-2) a tape's 40 programs go to, or [file, bank] for a tape of one bank
    for (const { pp, data } of list) st.slots[pp] = data;
    st.source = source;
    if (at != null) st.file = Array.isArray(at) ? at[0] : at;
    else if (list.length) st.file = Math.floor(list[0].pp / FILE_SIZE);
    render();
  }

  async function loadWav() {
    const [f] = await pickFiles('.wav,audio/wav', false);
    if (!f) return;
    try {
      g.setBusy?.(1, 'Reading the tape');
      const w = parseWav(await f.arrayBuffer());
      const r = T.decodeTape(mixToMono(w.channels), w.sampleRate);
      if (!r) throw new Error('No Prophet-5 tape found in it (no leader and start bit).');
      if (r.length !== T.BYTES_ALL && r.length !== T.BYTES_BANK) throw new Error(`It holds ${r.length} bytes, not the 960 of 40 programs or the 192 of a bank.`);
      if (!r.ok) toast(`${f.name}: the checksum does not match (the Prophet would refuse it). Programs shown as read.`, 'warn', 8000);
      const progs = Array.from({ length: r.length / PROGRAM_SIZE }, (_, i) => r.bytes.slice(i * PROGRAM_SIZE, (i + 1) * PROGRAM_SIZE));
      const choice = await formDialog('Tape read', [
        { key: 'file', label: 'Number them as file', type: 'select', value: String(st.file), options: FILES.map((x, i) => ({ value: String(i), label: `File ${x}${i ? ' (Rev 3.3)' : ''}` })) },
        ...(progs.length === 8 ? [{ key: 'bank', label: 'Bank', type: 'select', value: '0', options: [0, 1, 2, 3, 4].map((b) => ({ value: String(b), label: `Bank ${b + 1}` })) }] : []),
      ], 'Use', `${progs.length === 8 ? 'One bank (8 programs)' : '40 programs'}${r.ok ? ', checksum OK' : ', checksum wrong'}. A tape does not say which file or bank it came from.`);
      if (!choice) return;
      const file = Number(choice.file), bank = Number(choice.bank || 0);
      const base = file * FILE_SIZE + (progs.length === 8 ? bank * 8 : 0);
      take(progs.map((data, i) => ({ pp: base + i, data })), `Tape ${f.name}`, file);
      toast(`${progs.length} programs read from ${f.name}`, 'good');
    } catch (err) { g.error(err, 'Read tape'); } finally { g.setBusy?.(0); }
  }

  async function loadSyx() {
    const files = await pickFiles('.syx,.mid,.bin', true);
    for (const f of files || []) {
      const list = splitDumps(new Uint8Array(await f.arrayBuffer()));
      if (!list.length) { toast(`${f.name}: no Prophet-5 program dumps in it`, 'warn'); continue; }
      take(list, f.name);
      toast(`${list.length} programs from ${f.name}`, 'good');
    }
  }

  async function fromLibrary() {
    const lib = g.host?.library;
    if (!lib) return;
    const items = (await lib.list(g.entry.id)).filter((e) => (e.kind || 'sysex') === 'sysex');
    if (!items.length) { toast('The Branch Library has no entries for this device yet.', 'info'); return; }
    const r = await formDialog('From the Branch Library', [{ key: 'id', label: 'Entry', type: 'select', value: String(items[0].id), options: items.map((e) => ({ value: String(e.id), label: e.name })) }], 'Use');
    if (!r) return;
    const e = items.find((x) => String(x.id) === r.id);
    const list = splitDumps(e.bytes);
    if (!list.length) { toast(`"${e.name}" holds no Prophet-5 programs.`, 'warn'); return; }
    take(list, `Branch Library: ${e.name}`);
  }

  async function toLibrary() {
    const msgs = st.slots.map((d, pp) => (d ? programFrame(d, pp) : null)).filter(Boolean);
    if (!msgs.length) return;
    const r = await formDialog('Save to the Branch Library', [{ key: 'name', label: 'Name', value: st.source || 'Prophet-5 programs' }], 'Save');
    if (!r) return;
    await g.host.library.put({ device: g.entry.id, name: r.name || 'Prophet-5 programs', bytes: joinMsgs(msgs), kind: 'sysex', notes: `${msgs.length} programs from the Tape page (${st.source || 'edited'})` });
    toast('Saved in the Branch Library', 'good');
  }

  function saveWav(f, bank = null) {
    const all = fileBytes(f);
    const bytes = bank == null ? all : all.slice(bank * T.BYTES_BANK, (bank + 1) * T.BYTES_BANK);
    const start = 0x0c00 + (bank == null ? 0 : bank * T.BYTES_BANK);
    const name = `${model} file ${FILES[f]}${bank == null ? '' : ` bank ${bank + 1}`}.wav`;
    downloadBlob(T.tapeWav(bytes, { start }), safeFileName(name), 'audio/wav');
  }

  function saveSyx(f) {
    const msgs = inFile(f).map((d, i) => (d ? programFrame(d, f * FILE_SIZE + i) : null)).filter(Boolean);
    downloadBlob(joinMsgs(msgs), safeFileName(`${model} file ${FILES[f]}.syx`), 'application/octet-stream');
  }

  function edit(pp) {
    g.setObjectData('program', Uint8Array.from(st.slots[pp]));
    toast(`Program ${programLabel(pp)} is in the Program page. Nothing was sent.`, 'info', 5000);
    g.nav?.('program');
  }
  function putHere(pp) {
    const d = g.objectData?.program;
    if (!d) { toast('The Program page has no program yet.', 'warn'); return; }
    st.slots[pp] = Uint8Array.from(d);
    render();
  }

  function render() {
    const f = st.file, n = count(f);
    const tabs = h('div.row', FILES.map((x, i) => h(`button.btn.small${i === f ? '.primary' : ''}`, { onclick: () => { st.file = i; render(); }, title: i ? 'Rev 3.3 only (120 programs)' : 'Programs 1-1 to 5-8 (every Rev 3)' }, `File ${x} (${count(i)})`)));
    const rows = inFile(f).map((d, i) => {
      const pp = f * FILE_SIZE + i;
      return h('tr',
        h('td.mono', programLabel(pp)), h('td.mono.muted', panelLabel(pp)),
        h('td', d ? waves(d) : h('span.muted', 'empty')),
        h('td', d ? h('button.btn.small', { onclick: () => edit(pp), title: 'Open it in the Program page' }, 'Edit') : null,
          h('button.btn.small', { onclick: () => putHere(pp), title: 'Put the Program page\'s program in this place' }, 'Put here')));
    });
    clear(body).append(
      h('div.card.col',
        h('div.row',
          h('b.grow', 'Tape and files'),
          h('button.btn.primary', { onclick: loadWav, title: 'A recording of SAVE TO TAPE (any rate, mono or stereo): the 40 programs, or one bank if BANK SELECT was held' }, 'Load recording (WAV)'),
          h('button.btn', { onclick: loadSyx, title: 'Program dumps of the MIDI kit (OS 10.5 files without F7 are read too)' }, 'Load .syx'),
          h('button.btn', { onclick: fromLibrary, title: 'The programs of a Branch Library entry (for example a complete dump)' }, 'From Branch Library')),
        h('div.small.muted', { title: 'Saving: back-panel RECORD on Disable, hold RECORD (front), press SAVE TO TAPE; with BANK SELECT also held, only a bank (select the bank before the one you want). Loading: back-panel RECORD on Enable, hold RECORD (and BANK SELECT for a bank), press LOAD FROM TAPE, then play the WAV; the unit restarts when all arrived with the right checksum. Pressing LOAD FROM TAPE right after a save verifies the tape instead.' },
          'Record SAVE TO TAPE from CASSETTE OUT, or play a WAV into CASSETTE IN after pressing LOAD FROM TAPE (hold RECORD with either). A tape holds one file (40 programs) or one bank; it loads into the file shown.'),
        st.source ? h('div.small', `Programs from: ${st.source}`) : null),
      h('div.card.col',
        h('div.row', tabs, h('span.grow'),
          h('button.btn', { disabled: !n, onclick: () => saveWav(f), title: 'A WAV of these 40 programs for LOAD FROM TAPE (empty places are blank programs)' }, 'Save WAV'),
          h('select', { disabled: !n, title: 'A WAV of one bank (8 programs) for LOAD FROM TAPE with BANK SELECT held', onchange: (ev) => { if (ev.target.value !== '') saveWav(f, Number(ev.target.value)); ev.target.value = ''; } },
            h('option', { value: '' }, 'Save bank WAV…'), [0, 1, 2, 3, 4].map((b) => h('option', { value: String(b) }, `Bank ${b + 1}`))),
          h('button.btn', { disabled: !n, onclick: () => saveSyx(f), title: 'These programs as MIDI kit dumps (with F7)' }, 'Save .syx'),
          h('button.btn', { disabled: !st.slots.some(Boolean), onclick: toLibrary, title: 'Every program held here as one Branch Library entry' }, 'Save to Branch Library')),
        h('div.table-wrap', h('table.list', h('thead', h('tr', h('th', 'Program'), h('th', 'Panel'), h('th', 'Oscillators'), h('th', ''))), h('tbody', rows)))));
  }
  render();
  return { destroy: () => clear(root) };
}
