// The pages of Korg's pad units (Kaossilator Pro, Pro+, Kaoss Pad KP3+): Play (pad, sliders and bank buttons, from the screen) and the page of
// the four sound banks as WAV files. What differs comes from the unit:
//   U.play: { about, sliders: [[key, label, title, start]], toggles: [[key, label, title]], bank: 'Loop', bankTitle(letter), hold: the bank's note lasts as long as the
//             button is held, cc(global, key), note(global, bank): null when it is Off }
//   U.bank: { page: 'Loops', name: 'Loop', noun: 'loop', plural, about, readTitle, saveTitle, columns: [[title, (head) => text]], ask(sound, title, name) -> { head, data } or null,
//             toWav, fromWav, readBankHead, readBank, writeBank (korg-kaoss-banks.js), facts(head) -> { play: the frames that play, loop, title, category, settings } }
import { h, clear, toast, formDialog, confirmDialog, downloadBlob, pickFiles, safeFileName, shortNote } from '../../core/ui/dom.js';
import { icon } from '../../core/ui/icons.js';
import { chooseSub } from '../../core/ui/mainlib.js';
import { makePatch, newId } from '../../core/mainlib/format.js';
import { deviceTypes } from '../../core/mainlib/devicetypes.js';
import { readSound } from '../../core/sample/keep.js';
import { play, stop, playing } from '../../core/sample/player.js';
import { startTransfer } from '../generic/dumpjob.js';
import { objectApi } from '../generic/objects.js';
import { upTo, BANKS } from './korg-kaossilator-data.js';
import * as L from './korg-kaoss-banks.js';

const settings = (g) => (g.loadedKeys?.has('global') ? g.objectData?.global : null);

export function playPage(root, g, U) {
  const P = U.play, st = { x: 0.5, y: 0.5, touch: false }, val = {}, api = objectApi(g, U.memory), ch = () => (g.channel ?? 0) & 15, off = () => !g.connected;
  const send = (list, key) => { if (g.connected) api.send(list.map((m) => Uint8Array.from(m)), key && `play:${key}`); }, cc = (what, v) => { const n = P.cc(settings(g), what); if (n !== null) send([[0xb0 | ch(), n, v]], what); }, seven = (t) => Math.round(t * 127), clip = (v) => Math.max(0, Math.min(1, v));
  const dot = h('div', { style: 'position:absolute;width:16px;height:16px;margin:-8px;border-radius:50%;background:var(--accent);pointer-events:none' });
  const pad = h('div', { tabindex: 0, role: 'application', 'aria-label': 'Touch pad: drag, or use the arrow keys; Space touches it', style: 'position:relative;width:min(100%,420px);aspect-ratio:1;border:1px solid var(--line-strong);border-radius:var(--radius-m);background:var(--raised);touch-action:none;cursor:crosshair' }, dot);
  const show = () => { dot.style.left = `${st.x * 100}%`; dot.style.top = `${(1 - st.y) * 100}%`; dot.style.opacity = st.touch ? '1' : '0.45'; }, place = () => { cc('x', seven(st.x)); cc('y', seven(st.y)); show(); };
  const touch = (on) => { if (st.touch === on) return; st.touch = on; cc('touch', on ? 127 : 0); show(); };
  const at = (e) => { const r = pad.getBoundingClientRect(); st.x = clip((e.clientX - r.left) / r.width); st.y = clip(1 - (e.clientY - r.top) / r.height); place(); };
  pad.addEventListener('pointerdown', (e) => { pad.setPointerCapture?.(e.pointerId); at(e); touch(true); }); pad.addEventListener('pointermove', (e) => { if (st.touch && e.buttons) at(e); }); for (const n of ['pointerup', 'pointercancel']) pad.addEventListener(n, () => touch(false));
  pad.addEventListener('keydown', (e) => {
    const m = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key], s = e.shiftKey ? 0.1 : 0.02;
    if (m && !e.altKey) { e.preventDefault(); st.x = clip(st.x + m[0] * s); st.y = clip(st.y + m[1] * s); place(); } else if (e.key === ' ') { e.preventDefault(); touch(true); }
  });
  pad.addEventListener('keyup', (e) => { if (e.key === ' ') touch(false); }); pad.addEventListener('blur', () => touch(false));
  const programs = h('select', { disabled: off(), onchange: (e) => send(U.select(Number(e.target.value), ch())) }, h('option', { value: '', disabled: true, selected: true }, 'Select a program'), U.programs.map((p, i) => h('option', { value: i }, p.text)));
  const slide = (label, key, title, start = 64) => h('label.row', { title }, h('span', { style: 'min-width:9em' }, label), h('input', { type: 'range', min: 0, max: 127, value: (val[key] ??= start), disabled: off(), oninput: (e) => { val[key] = Number(e.target.value); cc(key, val[key]); } }));
  const toggles = P.toggles.map(([key, label, title]) => { const b = h('button.btn.small', { type: 'button', disabled: off(), 'aria-pressed': 'false', title, onclick: () => { const on = (val[key] = !val[key]); b.setAttribute('aria-pressed', String(on)); b.classList.toggle('primary', on); cc(key, on ? 127 : 0); } }, label); return b; });
  const held = new Set(), note = (i, status, v) => { const n = P.note(settings(g), i); if (n !== null) send([[status | ch(), n, v]]); }, down = (i) => { if (held.has(i)) return; held.add(i); note(i, 0x90, 100); }, up = (i) => { if (held.delete(i)) note(i, 0x80, 64); };
  const silent = [['x', 'Pad X'], ['y', 'Pad Y'], ['touch', 'Pad Touch'], ...P.sliders, ...P.toggles].filter(([key]) => P.cc(settings(g), key) === null).map(([, label]) => label).concat(upTo(BANKS).filter((i) => P.note(settings(g), i) === null).map((i) => `${P.bank} ${L.LETTERS[i]}`));
  const loops = upTo(BANKS).map((i) => {
    const tap = P.hold ? { onpointerdown: () => down(i), onpointerup: () => up(i), onpointerleave: () => up(i), onpointercancel: () => up(i), onblur: () => up(i), onkeydown: (e) => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) down(i); }, onkeyup: () => up(i) } : { onclick: () => { down(i); setTimeout(() => up(i), 60); } };
    return h('button.btn.small', { type: 'button', disabled: off(), title: P.bankTitle(L.LETTERS[i]), ...tap }, `${P.bank} ${L.LETTERS[i]}`);
  });
  root.append(h('div.obj-top', h('h1', 'Play')), h('div.col', shortNote(P.about), silent.length ? h('p.muted', `Off in the global settings, so not sent: ${silent.join(', ')}.`) : null, h('label.row', h('span', 'Program'), programs), pad,
    ...P.sliders.map(([key, label, title, start]) => slide(label, key, title, start)), h('div.row', ...toggles, ...loops)));
  show(); return { destroy() { touch(false); held.forEach(up); } };
}

/** What the page knows of the banks stays while the device is open. */
const known = new WeakMap();
const stateOf = (g) => { const k = g.host ?? g; if (!known.has(k)) known.set(k, { heads: Array(BANKS).fill(undefined), loops: Array(BANKS).fill(null) }); return known.get(k); };

export function banksPage(root, g, U) {
  const B = U.bank, st = stateOf(g), table = h('div'), off = () => !g.connected || !!g.job, name = (i) => `${B.name} ${L.LETTERS[i]}`, m = () => U.talk((g.channel ?? 0) & 15), key = (i) => `kaoss${i}`;
  const slow = (n) => { const s = n * 0.00037; return s < 3 ? '' : ` Over a MIDI cable this takes about ${s < 90 ? `${Math.round(s)} seconds` : `${Math.round(s / 60)} minutes`}. USB is faster.`; };
  const job = async (title, run, opts = {}) => {
    if (!g.connected) { toast('First select the MIDI ports on the Connect page.', 'warn'); return null; } if (g.job) { toast(`Wait until ${g.job.title} is done.`, 'warn'); return null; }
    stop(); await g.client.drain?.(); const p = startTransfer(g, { title, run, done: null, ...opts }); render(); const r = await p; if (!g.destroyed) render(); return r;
  };
  const readHeads = () => job(`Reading the ${B.noun} banks`, async (io) => { for (const i of upTo(BANKS)) { const { head } = await B.readBankHead(io, m(), i); st.heads[i] = head; st.loops[i] = null; io.progress(i + 1, BANKS, name(i)); } return true; }, { direction: 'read' });
  /** The loop as it is on the unit; read once. */
  async function get(i) {
    if (st.loops[i]) return st.loops[i]; const h0 = st.heads[i], n = h0 ? L.dataLength(h0) : 0;
    const r = await job(`Reading ${name(i)}`, async (io) => { io.progress(0, 1, name(i)); return (await B.readBank(io, m(), i)) ?? 'empty'; }, { direction: 'read', text: `The unit sends the whole ${B.noun} at once.${slow(n)}` });
    if (!r) return null; if (r === 'empty') { st.heads[i] = null; render(); toast(`${name(i)} is empty.`, 'info'); return null; } st.heads[i] = r.head; st.loops[i] = { head: r.head, data: r.data }; render(); return st.loops[i];
  }
  const nameOf = (i) => `${U.name} ${name(i)}`;
  async function save(i) { const l = await get(i); if (l) downloadBlob(B.toWav(l), `${safeFileName(nameOf(i))}.wav`, 'audio/wav'); }
  async function hear(i) {
    if (playing(key(i))) { stop(); return; } const l = await get(i); if (!l) return; const ch = L.toChannels(l.data).map((x) => Float32Array.from(x, (v) => v / 32768)), x = B.facts(l.head);
    await play({ channels: ch, rate: L.RATE }, { to: Math.max(1, x.play), loop: x.loop, key: key(i), onEnd: () => { if (!g.destroyed) render(); } }); render();
  }
  async function library() { try { return await g.host.shell.mainLibrary(); } catch (err) { toast(`The Head Library could not be opened: ${err.message}`, 'bad'); return null; } }
  async function keep(i) {
    const l = await get(i), lib = l && await library(); if (!lib) return; const sub = await chooseSub(lib, 'Add to the Head Library', { name: `${U.name} ${B.plural}`, okLabel: 'Add', device: g.entry }); if (!sub) return;
    const id = newId(), x = B.facts(l.head), title = `${name(i)} ${x.title}`;
    const patch = makePatch({ name: title, kind: 'sample', device: { id: g.entry.id, maker: g.entry.maker, model: g.entry.model, types: deviceTypes(g.entry) }, category: x.category, source: { file: g.entry.model, slot: name(i) }, settings: x.settings, samples: [{ id, file: `samples/${id}.wav`, name: title, rate: L.RATE }] });
    await lib.addPatches(sub, [patch], [{ id, bytes: B.toWav(l), info: { name: title, rate: L.RATE, ...(x.loop ? { loop: { start: 0, end: x.play - 1 } } : {}), device: g.entry.id } }]); toast(`${name(i)} added to the Head Library.`, 'good');
  }
  async function write(i, bytes, title) {
    const loop = B.fromWav(bytes) ?? await B.ask(await readSound(bytes), title, name(i)); if (!loop) return;
    const size = Math.ceil((loop.data.length * 8) / 7) + 12, browser = !g.demo && !g.transport?.native && /win/i.test(globalThis.navigator?.platform ?? '');
    if (browser && size > L.BROWSER_MOST) { toast(`Browsers on Windows send ${B.plural} of up to 1.2 seconds only. Use the desktop app for longer ones.`, 'bad', 9000); return; }
    if (!(await confirmDialog(`Send to ${name(i)}`, `${title} replaces the ${B.noun} in bank ${L.LETTERS[i]}.${slow(size)} Stop all ${B.plural} on the unit first.`, 'Send'))) return;
    const ok = await job(`Sending ${title} to ${name(i)}`, async (io) => { io.progress(0, 1, name(i)); await B.writeBank(io, m(), i, loop); return true; }, { text: 'Do not touch the unit.' }); if (!ok) return;
    st.loops[i] = { head: L.forUnit(loop.head), data: loop.data }; st.heads[i] = st.loops[i].head; render(); toast(`${name(i)}: sent.`, 'good');
  }
  const guard = (fn) => async () => { try { await fn(); } catch (err) { g.error(err, B.page); } };
  const sendFile = async (i) => { const [f] = await pickFiles('.wav,.wave,.aif,.aiff,.aifc'); if (f) await write(i, new Uint8Array(await f.arrayBuffer()), f.name.replace(/\.[^.]*$/, '')); };
  async function fromLibrary(i) {
    const lib = await library(); if (!lib) return; if (!lib.subs().length) { toast('The Head Library has no sub-libraries yet.', 'warn'); return; } const sub = await chooseSub(lib, 'Send a Head Library sample', { allowNew: false, okLabel: 'Next', device: g.entry }); if (!sub) return;
    const rows = (await lib.getSub(sub)).patches.filter((p) => p.samples); if (!rows.length) { toast('No patch of that sub-library holds a sample.', 'warn'); return; }
    const r = await formDialog('Send a Head Library sample', [{ key: 'id', label: 'Patch', type: 'select', value: rows[0].id, options: rows.map((p) => ({ value: p.id, label: `${p.name} (${p.model})` })) }], 'Next'); if (!r) return;
    const patch = await lib.getPatch(sub, r.id), s = patch?.samples?.[0], got = s && await lib.getSample(sub, s.id), bytes = got?.bytes ?? got; if (!bytes) { toast('The sample file was not found.', 'warn'); return; } await write(i, new Uint8Array(bytes), patch.name);
  }
  function render() {
    const button = (glyph, text, title, run, disabled) => h('button.btn.small', { type: 'button', disabled, title, onclick: guard(run) }, icon(glyph), text);
    clear(table).append(h('table.table', h('tr', ['Bank', ...B.columns.map(([t]) => t), ''].map((t) => h('th', t))), st.heads.map((d, i) => {
      const none = off() || d === null, here = !!st.loops[i];
      return h('tr', h('td', L.LETTERS[i]), ...B.columns.map(([, text], k) => h(d ? 'td' : 'td.muted', d ? text(d) : k ? '' : d === undefined ? 'Not read' : 'Empty')), h('td', h('div.row',
        button(playing(key(i)) ? 'stop' : 'play', playing(key(i)) ? 'Stop' : 'Hear', `Play the ${B.noun} in this computer`, () => hear(i), none && !here), button('floppy-disk', 'Save WAV', B.saveTitle, () => save(i), none && !here), button('plus', 'To Head Library', `Add the ${B.noun} to the Head Library`, () => keep(i), none && !here),
        button('upload', 'Send file', 'Send a WAV or AIFF file into this bank', () => sendFile(i), off()), button('database', 'From Head Library', 'Send a sample of the Head Library into this bank', () => fromLibrary(i), off()))));
    })));
  }
  root.append(h('div.obj-top', h('div.row', h('h1', B.page), h('span.grow'), h('button.btn.primary', { type: 'button', disabled: !g.connected, title: B.readTitle, onclick: guard(readHeads) }, icon('download'), 'Read the banks'))),
    h('div.col', shortNote(B.about), table));
  render(); return { destroy() { if (upTo(BANKS).some((i) => playing(key(i)))) stop(); } };
}
