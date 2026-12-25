// The Zip disk page of the SP-808 and SP-808EX: the samples of a disk image as WAV files and back, pad banks, pad settings and
// the effect patches (roland-sp808-disk.js). It works with files on the computer: nothing here goes over MIDI or to a drive.
import { h, clear, toast, downloadBlob, pickFiles, shortNote, safeFileName } from '../../core/ui/dom.js';
import { zipBytes } from '../../core/disk/zipwrite.js';
import { khz, openFiles, readSound } from '../../core/sample/keep.js';
import { openDisk, EffectFile, BANKS, PADS } from './roland-sp808-disk.js';
import { nameOf, PATCH } from './roland-sp808-patch.js';
import { demoDisk } from './roland-sp808-demo.js';

const count = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`, SOUNDS = '.wav,.wave,.aif,.aiff,.aifc,.zip', PLACE = /(?:^|[\\/])B(\d\d)-P(\d\d)\b/i;
const PLAY = ['GATE', 'TRIGGER', 'DRUM'], LOOP = ['OFF', 'START-END', 'LOOP-END'], MUTE = ['OFF', ...Array.from({ length: 7 }, (_, i) => `GROUP-${i + 1}`)];
const NOTE = ['1/1', '1/2', '1/4', '1/8', '1/16'], PAD = Array.from({ length: PADS }, (_, i) => `Pad ${i + 1}`);
/** What is open for the unit's pages: { d (a Disk or an EffectFile), set, bank, name, own (the demo's) }. */
const open = new WeakMap();
export const openedOf = (g) => open.get(g) ?? null, openFor = (g, x) => open.set(g, x);

/** The numbers of the patches in d: [[n, name of the place]]. Without 0, the master effect: the unit never takes it from a file. */
export function places(d, set, ex) {
  const first = Array.from({ length: 99 }, (_, i) => [i + 1, `${ex ? 'C' : 'User '}${String(i + 1).padStart(2, '0')}`]), second = Array.from({ length: 50 }, (_, i) => [100 + i, `D${String(i + 1).padStart(2, '0')}`]);
  if (d instanceof EffectFile) return d.second ? second.map(([n, t]) => [n - 100, t]) : first;
  return [...first, ...(ex && set?.data.effects1 ? second : [])];
}

const LOCKED = 'This bank is protected. Set Bank Protection to OFF first';

export function diskPage(unit, model) {
  const { ex } = model;
  function view(root, g) {
    const now = () => open.get(g) ?? null, buttons = h('div.row'), content = h('div.col'), status = h('div.small.muted'); let busy = false;
    const run = (what, f) => async (...a) => { if (busy) return; busy = true; draw(); try { await f(...a); } catch (e) { toast(`${what}: ${e.message}`, 'bad', 12000); } finally { busy = false; status.textContent = ''; draw(); } };
    const button = (label, title, f, off = false) => h('button.btn', { type: 'button', title, disabled: off || busy, onclick: f }, label);
    const pick = (label, value, options, title, set, off = false) => h('select', { title: off ? LOCKED : title, 'aria-label': label, disabled: busy || off, onchange: (ev) => set(Number(ev.target.value)) }, options.map((t, i) => h('option', { value: String(i), selected: i === value }, t)));

    const openImage = run('Open disk image', async () => {
      const [f] = await pickFiles('.img,.ima,.dsk,.bin,.vs2', false) ?? []; if (!f) return;
      if (f.size === 100 * PATCH) { open.set(g, { d: new EffectFile(new Uint8Array(await f.arrayBuffer()), f.name), set: 0, name: f.name.replace(/\.[^.]+$/, '') }); return; }
      const d = await openDisk(f, f.name), s = d.sets[0]; open.set(g, { d, set: 0, bank: d.pads(s)[0]?.bank ?? 0, name: f.name.replace(/\.[^.]+$/, '') });
    });
    const saveImage = run('Save', async () => { const x = now(); if (x.d instanceof EffectFile) downloadBlob(x.d.bytes, x.d.name); else downloadBlob(x.d.toBlob(), `${safeFileName(x.name)} changed.img`); });
    const saveAll = run('Save samples as WAV', async () => {
      const x = now(), s = x.d.sets[x.set], l = x.d.pads(s).sort((a, b) => a.wave - b.wave), files = []; let size = 0;
      for (const [i, p] of l.entries()) { status.textContent = `Pad ${i + 1} of ${l.length}`; const bytes = await x.d.wav(s, p); size += bytes.length; if (size > 1.5e9) throw new Error('The samples are too large for one ZIP file. Save each bank.'); files.push({ name: x.d.wavName(s, p), bytes }); await new Promise((r) => setTimeout(r)); }
      downloadBlob(zipBytes(files.sort((a, b) => (a.name < b.name ? -1 : 1))), `${safeFileName(x.name)}-samples.zip`, 'application/zip'); toast(`Saved ${count(files.length, 'sample')} as WAV in one ZIP file.`, 'good', 6000);
    });
    const saveBank = run('Save bank as WAV', async () => { const x = now(), s = x.d.sets[x.set], files = []; for (const p of x.d.pads(s).filter((q) => q.bank === x.bank)) files.push({ name: x.d.wavName(s, p), bytes: await x.d.wav(s, p) }); downloadBlob(zipBytes(files), `${safeFileName(x.name)}-B${String(x.bank + 1).padStart(2, '0')}.zip`, 'application/zip'); });
    const readAll = async () => { const l = []; for (const f of await pickFiles(SOUNDS, true) ?? []) l.push({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }); return l.length ? (await openFiles(l, () => null)).audio : []; };
    const putBack = run('Load WAV files', async () => {
      const x = now(), s = x.d.sets[x.set], audio = await readAll(); if (!audio.length) return; let changed = 0, same = 0; const others = [];
      for (const [i, f] of audio.entries()) {
        const m = PLACE.exec(f.name), b = m && Number(m[1]) - 1, p = m && Number(m[2]) - 1; if (!m || b < 0 || b >= BANKS || p < 0 || p >= PADS) { others.push(f.name); continue; }
        status.textContent = `File ${i + 1} of ${audio.length}`; await new Promise((r) => setTimeout(r)); if (await x.d.putSound(s, b * PADS + p, await readSound(f.bytes))) changed++; else same++;
      }
      toast(`${count(changed, 'pad')} changed, ${same} the same.${others.length ? ` Not used, because the name has no place such as B01-P05: ${others.slice(0, 4).join(', ')}${others.length > 4 ? ' ...' : ''}.` : ''}`, others.length ? 'warn' : 'good', 9000);
    });
    const loadOne = run('Load WAV', async (i) => { const x = now(), [f] = await readAll(); if (f) await x.d.putSound(x.d.sets[x.set], i, await readSound(f.bytes)); });
    const saveOne = run('Save WAV', async (p) => { const x = now(), s = x.d.sets[x.set]; downloadBlob(await x.d.wav(s, p), x.d.wavName(s, p), 'audio/wav'); });
    const changeBank = (more) => run('Bank', async () => { const x = now(); await x.d.setBank(x.d.sets[x.set], x.bank, more); })();
    const change = (i, more) => run('Pad', async () => { const x = now(); await x.d.setPad(x.d.sets[x.set], i, more); })();

    function pads(x) {
      const { d } = x, s = d.sets[x.set], used = new Map(); for (const p of d.pads(s)) used.set(p.bank, (used.get(p.bank) ?? 0) + 1);
      const l = new Map(d.pads(s).filter((p) => p.bank === x.bank).map((p) => [p.no, p]));
      const bank = h('select', { 'aria-label': 'Pad bank', title: 'The 64 pad banks of the disk', disabled: busy, onchange: (ev) => { x.bank = Number(ev.target.value); draw(); } }, Array.from({ length: BANKS }, (_, k) => h('option', { value: String(k), selected: k === x.bank }, `${k + 1}  ${d.bankName(s, k)}${used.has(k) ? ` (${count(used.get(k), 'pad')})` : ''}`)));
      const b = d.bank(s, x.bank), lock = b.protect, field = (text, el) => h('label', `${text} `, el);
      const name = h('input', { type: 'text', maxlength: '10', size: '12', value: d.bankName(s, x.bank), 'aria-label': 'Bank name', title: lock ? LOCKED : 'Name of the bank, 10 characters', disabled: busy || lock, onchange: run('Bank name', async (ev) => d.setBankName(s, x.bank, ev.target.value)) });
      const row = (_, no) => {
        const i = x.bank * PADS + no, p = l.get(no), load = h('button.btn.small', { type: 'button', title: lock ? LOCKED : 'Put a WAV or AIFF file on this pad', disabled: busy || lock, onclick: () => loadOne(i) }, 'Load WAV'); if (!p) return h('tr', h('td', String(no + 1)), h('td.muted', { colspan: '9' }, 'Empty'), h('td', load));
        return h('tr', h('td', String(no + 1)), h('td', { style: { whiteSpace: 'nowrap' } }, `${(((p.end - p.start) * 16) / s.rate).toFixed(2)} s`), h('td', p.mono ? 'mono' : 'stereo'), h('td', String(p.wave)),
          h('td', h('input', { type: 'number', min: '0', max: '100', value: String(p.level), 'aria-label': 'Level', title: lock ? LOCKED : 'Level, 0 to 100', disabled: busy || lock, style: { width: '56px' }, onchange: (ev) => change(i, { level: Number(ev.target.value) || 0 }) })),
          h('td', pick('Pad Play', p.play, PLAY, 'GATE: as long as you hold the pad. TRIGGER: on and off. DRUM: always to the end', (v) => change(i, { play: v }), lock)), h('td', pick('Loop', p.loopMode, LOOP, 'What repeats while the pad plays', (v) => change(i, { loopMode: v }), lock)), h('td', pick('Mute Group', p.mute, MUTE, 'Only one pad of a group plays at a time', (v) => change(i, { mute: v }), lock)),
          h('td', h('div.row', { style: { flexWrap: 'nowrap' } }, pick('BPM BaseNote', p.note, NOTE, 'The kind of note that you count', (v) => change(i, { note: v }), lock), h('span', 'x'), h('input', { type: 'number', min: '0', max: '255', value: String(p.beats), 'aria-label': 'Number of notes', title: lock ? LOCKED : 'How many of these notes the sample lasts, 0 to 255', disabled: busy || lock, style: { width: '56px' }, onchange: (ev) => change(i, { beats: Number(ev.target.value) || 0 }) }))), h('td', { title: 'The tempo from the length and the number of notes, 20 to 500' }, d.tempo(s, p)?.toFixed(2) ?? '***'),
          h('td', h('div.row', { style: { flexWrap: 'nowrap' } }, load, h('button.btn.small', { type: 'button', title: 'Save this sample as a WAV file', disabled: busy, onclick: () => saveOne(p) }, 'Save WAV'))));
      };
      return h('div.card.col', h('div.card-title', h('h2', 'Pads')), h('div.row', h('label', 'Bank ', bank), h('label', 'Name ', name),
          field('Bank Protection', pick('Bank Protection', lock ? 1 : 0, ['OFF', 'ON'], 'ON: the unit and this page change nothing in this bank', (v) => changeBank({ protect: v === 1 }))), button('Save bank as WAV', 'One WAV file for each pad of this bank, in a ZIP file', saveBank, !l.size)),
        h('div.row', field('D BEAM Upper (L)', pick('BeamAsgn Upper(L)', b.upper, PAD, 'The pad that the D BEAM plays with the hand high, or at the left', (v) => changeBank({ upper: v }), lock)),
          field('Lower (R)', pick('BeamAsgn Lower(R)', b.lower, PAD, 'The pad that the D BEAM plays with the hand low, or at the right', (v) => changeBank({ lower: v }), lock)),
          field('Foot switch', pick('FootSwAssign', b.foot, PAD, 'The pad that the foot switch plays while FSWFunc of the unit is SAMPL TRIG', (v) => changeBank({ foot: v }), lock))),
        h('div.table-wrap', h('table.table', h('thead', h('tr', ...['Pad', 'Length', '', 'Take', 'Level', 'Pad Play', 'Loop', 'Mute Group', 'BPM BaseNote', 'BPM', ''].map((t) => h('th', t)))), h('tbody', Array.from({ length: PADS }, row)))),
        shortNote('A new sound becomes a new take. The old take stays on the disk, because other pads can use it. The unit removes takes without a pad with Cleanup Disk.'));
    }
    function patches(x) {
      const { d } = x, s = d.sets?.[x.set];
      const row = ([n, place]) => { const b = d.patch(s, n), ok = b && model.isPatch(b); return h('tr', h('td', place), h('td', b ? nameOf(b) : ''), h('td', ok ? model.layout[(b[0] << 8) | b[1]].name : 'An algorithm of the SP-808EX'), h('td', h('button.btn.small', { type: 'button', title: 'Open this patch on the Effect patch page', disabled: !ok || busy, onclick: () => { g.setObjectData('patch', Uint8Array.from(b)); x.patch = n; g.nav('patch'); } }, 'Edit'))); };
      return h('div.card.col', h('div.card-title', h('h2', 'Effect patches')), h('div', 'Edit opens a patch on the Effect patch page. "Put into the disk" there writes it back.'), h('div.table-wrap', { style: { maxHeight: '420px' } }, h('table.table', h('thead', h('tr', ...['No.', 'Name', 'Algorithm', ''].map((t) => h('th', t)))), h('tbody', places(d, s, ex).filter(([n]) => d.patch(s, n)).map(row)))));
    }
    function draw() {
      const x = now(), disk = x && !(x.d instanceof EffectFile), own = 'Not in the demo: the demo disk is made up';
      clear(buttons).append(
        button('Open disk image', 'The raw image of a Zip disk, or the file EFFECT__.VS2 alone', openImage), button('Save samples as WAV', x?.own ? own : 'One WAV file for each pad, in a ZIP file', saveAll, !disk || x.own),
        button('Load WAV files', 'Files with a place in their name, such as B01-P05, go to that pad', putBack, !disk), button(disk || !x ? 'Save disk image' : 'Save effect file', x?.own ? own : 'Save a new file with your changes', saveImage, !x || x.own || !x.d.changed));
      clear(content); if (!x) { content.append(h('p.muted', 'No disk image is open.')); return; }
      if (!disk) { content.append(h('div', `Effect file "${x.name}"${x.d.changed ? ', changed' : ''}.`), patches(x)); return; }
      const s = x.d.sets[x.set], some = x.d.pads(s);
      content.append(h('div', `Disk "${x.name}" at ${khz(s.rate)}: ${count(some.length, 'pad')} with sound, ${count(s.takes.size, 'take')}, space for ${count(Math.floor(x.d.space(s) / 60), 'minute')} in mono${x.d.changed && !x.own ? '. Changed: save the disk image to keep it' : ''}.`), pads(x)); if (s.data.effects) content.append(patches(x));
    }
    root.append(h('div.card.col', h('div.card-title', h('h2', 'Zip disk')), buttons, status,
      shortNote(`This page works with files on the computer. It sends nothing to the ${unit}. Your file stays as it is: "Save disk image" makes a new one.`),
      shortNote('Make an image of the Zip disk with a program for raw disk images, and write the new image back the same way. The unit has no messages for samples.')), content);
    draw(); if (g.demo && !now()) demoDisk().then((d) => { if (!now()) { open.set(g, { d, set: 0, bank: 0, name: 'Demo disk', own: true }); draw(); } }).catch(() => {});
  }
  return { key: 'zipdisk', label: 'Zip disk', icon: '⇪', view };
}
