// Siel DK-600 / Opera 6 (1983) and Expander: 95 programs, six voices, two oscillators for each voice, one filter, one envelope, three LFOs.
// The unit has no names and no request. Its program, run in an emulator, shows what it takes (docs/devices/siel-dk600.md,
// tests/siel-dk600*.test.js): one message, a program with its number. It goes into the memory and is the sound that plays.
//   So a change can only be heard through a program of the memory: the page asks which one, and nothing goes out before Send.
//   Programs come from the unit when RECORD is pressed on it, and all at once from a recording of its tape output.
import { compatibleIds } from '../../core/mainlib/compatible.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { parseWav, writeWav, floatToInt16 } from '../../core/wav.js';
import { h, clear, toast, confirmDialog, pickFiles, downloadBlob, shortNote, splitSysex } from '../../core/ui/dom.js';
import * as D from './siel-dk600-data.js';
import { encodeTape, decodeTape, programAt } from './siel-dk600-tape.js';
import { simulate as simulateUnit } from './siel-dk600-sim.js';
import { toCommon, fromCommon } from './siel-dk600-translate.js';

const { NAME, PROGRAMS, SIZE, BANK, progName, channel } = D, FAMILY = 'siel-dk600', all = () => Array.from({ length: PROGRAMS }, (_, i) => i);
const TO_READ = 'On the unit: select the program, press RECORD, type its number and press ENTER';
const select = (ctx, n) => [0xc0 | channel(ctx), n];

/** The unit cannot be asked for its programs: these copies stand in for them. n: the program that changes go to; live: they go there. */
const unit = { copies: new Map(), n: 94, live: false, g: null };
const keep = () => { unit.g?.host?.device?.update?.({ dk600Programs: [...unit.copies].map(([n, d]) => [n, toBase64(d)]) }); unit.g?.emit?.('names', 'program'); };
const note = (n, d) => { unit.copies.set(n, D.tidy(d)); keep(); };
const setLive = (v) => { if (unit.live !== v) { unit.live = v; unit.g?.emit?.('badge', 'program'); } };
const WAVE = ['Off', 'Saw', 'Square', 'Saw + square'];
const programWord = (d) => (d ? `${WAVE[D.get(d, 'wavesA')]}${D.get(d, 'wavesB') ? ` / ${WAVE[D.get(d, 'wavesB')].toLowerCase()}` : ''}, cutoff ${D.get(d, 'cutoff')}` : null);
/** A program with its number, as the unit takes it; the copy follows. */
function put(ctx, n, d, twice = false) { const e = D.tidy(d); note(n, e); return D.writeMessages(ctx, n, e, twice); }
const SAFE = 'Programs 90 to 93 are for the service adjustments of the unit.';

// ------------------------------------------------------------------ programs
const program = {
  key: 'program', page: 'Program', icon: '◆', label: 'Program', size: SIZE, cols: 2, init: D.initProgram, name: () => '', params: D.PARAMS,
  layout: D.GROUPS.map((group) => ({ group })),
  groupInfo: { 'Dynamic A.D.S.R.': { envelope: { times: ['attack', 'decay', 'release'], levels: [1, 'sustain', 0], start: 0, sustain: 1 } } },
  target: { label: 'Changes go to', title: 'The unit has no message for one setting: each change is written into this program', options: () => all().map((n) => [n, `Program ${progName(n)}`]), value: () => unit.n, set: (v) => { unit.n = Number(v); setLive(false); } },
  badge: () => (unit.live ? { text: 'Live', kind: 'live', title: `Each change is written into program ${progName(unit.n)}` } : { text: 'Not sent', kind: '', title: 'Press Send to hear the sound. Changes then follow by themselves.' }),
  warning: () => (unit.live ? null : 'Changes are not sent yet: select a program that you do not need, then press Send.'),
  note: `The ${NAME} takes only whole programs: Send writes the program selected above, and later changes follow. The unit does not send a program by itself. ${TO_READ}: the program opens here. If you turned a knob on the unit, press Send again. Not over MIDI: volume, tune, split and touch sensitivity.`,
  sendParam: (_p, _v, d, ctx) => { if (!unit.live) return null; const out = put(ctx, unit.n, d); out.sendKey = 'program:all'; return out; },
  sendAll: {
    label: 'Send', title: 'Writes the sound into the program selected here and plays it',
    build: (d, ctx) => { const out = put(ctx, unit.n, d, true); setLive(true); return out; },
    question: () => (unit.live ? null : `This replaces program ${progName(unit.n)} of the ${NAME}, and your changes then go there too. The unit cannot send it back by itself. Go on?`),
  },
  toSyx: (d) => D.programMessage(unit.n, D.tidy(d)),
  fromSyx: (msgs) => { const m = msgs.find(D.isProgram); return m ? D.tidy(D.programOf(m)) : null; },
  receive: (raw) => { if (!D.isProgram(raw)) return null; const d = D.tidy(D.programOf(raw)); note(raw[3], d); setLive(false); return d; },
  actions: [{ label: 'Init', title: 'A plain sound to start from (not sent until you change something or press Send)', run: (api) => api.setData(D.initProgram()) }],
  generator: { send: 'all', shorter: 'time', discrete: D.PARAMS.filter((p) => p.options).map((p) => p.key) },
  slots: {
    label: 'Programs', banks: [[0, 'Programs 00 to 94']], count: () => PROGRAMS, slotLabel: (_b, i) => progName(i), recallNeeds: 'pc', storeNeeds: 'sysex',
    names: () => all().map((n) => programWord(unit.copies.get(n))),
    note: () => `The ${NAME} has no names. The list shows the copies that this editor has: programs that were sent from here, from the unit or from a tape.`,
    recall: (_b, i, ctx) => select(ctx, i),
    fetch: async (_api, _b, i) => { const d = unit.copies.get(i); if (!d) throw new Error(`The editor has no copy of program ${progName(i)}, and the ${NAME} cannot be asked for it. ${TO_READ}. Or open a tape recording on the All programs page.`); return d.slice(); },
    store: (_b, i, ctx, d) => put(ctx, i, d, true),
    storeQuestion: (_b, i) => `Store in program ${progName(i)}? What it holds is replaced and cannot be read back${unit.copies.has(i) ? ' (the editor has a copy)' : ''}.${i >= 90 && i <= 93 ? ` ${SAFE}` : ''}`,
  },
  toCommon, fromCommon,
};

// ------------------------------------------------------------------ all programs: files, the tape, the channel
const bankOf = () => { const b = new Uint8Array(BANK); for (const n of all()) b.set(unit.copies.get(n) ?? D.initProgram(), n * SIZE); return b; };
const complete = () => unit.copies.size === PROGRAMS;
/** Programs of a recording or a .syx file: [[number, bytes]...] and what to say. */
function programsIn(name, buf) {
  if (/\.wav$/i.test(name)) {
    const w = parseWav(buf), r = w.channels.map((c) => decodeTape(c, w.sampleRate)).filter(Boolean).sort((a, b) => a.bad - b.bad)[0]; // (a stereo file may have the tape on one side)
    if (!r) throw new Error(`There is no complete ${NAME} recording in this file. Record all of it, not compressed and not too loud.`);
    return { list: all().map((n) => [n, programAt(r.data, n)]), bad: r.bad };
  }
  const list = splitSysex(buf).map((m) => Uint8Array.from(m)).filter(D.isProgram).map((m) => [m[3], D.programOf(m)]);
  if (!list.length) throw new Error(`There are no ${NAME} programs in this file.`);
  return { list, bad: 0 };
}
const ask = async (g, msgs) => { for (const m of msgs) await g.client.send(Uint8Array.from(m)); };
function programsPage(root, g) {
  let gone = false, busy = null;
  const run = (what, f) => async () => { try { const said = await f(); if (said) toast(said, 'good'); } catch (err) { if (!err?.cancelled) g.error(err, what); } finally { busy = null; } if (!gone) render(); };
  async function open() {
    const [f] = await pickFiles('.wav,.syx'); if (!f) return null;
    const { list, bad } = programsIn(f.name, await f.arrayBuffer());
    if (bad && !(await confirmDialog('Recording damaged', `${bad} of ${BANK} bytes could not be read. Use the rest?`, 'Use it', true))) return null;
    for (const [n, d] of list) unit.copies.set(n, D.tidy(d)); keep(); setLive(false);
    return `${list.length} program${list.length > 1 ? 's' : ''} opened. The unit still has its own.`;
  }
  async function send() {
    const list = [...unit.copies.keys()].sort((a, b) => a - b);
    if (!(await confirmDialog('Send all programs', `This replaces ${list.length} program${list.length > 1 ? 's' : ''} of the ${NAME}. The unit cannot send them back at once: record its tape output first if you want to keep them.`, 'Send', true))) return null;
    setLive(false);
    for (const [k, n] of list.entries()) { if (gone) return null; busy = `Sending ${k + 1} of ${list.length}...`; line.textContent = busy; await ask(g, D.writeMessages(g.ctx, n, unit.copies.get(n), !k)); }
    return `${list.length} programs sent`;
  }
  const line = h('p.small');
  const mode = (label, title, n) => h('button.btn', { disabled: !g.connected, title, onclick: run(label, () => ask(g, [[0xb0 | channel(g.ctx), n, 0]])) }, label);
  function render() {
    const n = unit.copies.size, syx = () => Uint8Array.from([...unit.copies].sort((a, b) => a[0] - b[0]).flatMap(([i, d]) => [...D.programMessage(i, d)]));
    line.textContent = n ? `The editor has ${n === PROGRAMS ? 'all 95 programs' : `${n} of 95 programs`}.` : 'The editor has no programs yet.';
    clear(root).append(h('div.card', h('h3', 'All programs'), line,
      h('div.row', h('button.btn', { onclick: run('Opening the file', open), title: 'A recording (.wav) of the tape output, or a .syx file' }, 'Open file…'),
        h('button.btn', { disabled: !n || !g.connected, onclick: run('Sending', send), title: 'Replace these programs in the unit (about 16 seconds for all)' }, 'Send all…'),
        h('button.btn', { disabled: !complete(), onclick: run('Saving', () => { downloadBlob(writeWav([floatToInt16(encodeTape(bankOf()))], 44100), 'DK-600-tape.wav', 'audio/wav'); }), title: complete() ? 'A .wav to play into the tape input' : 'A tape holds all 95 programs, and the editor does not have them all' }, 'Save tape recording…'),
        h('button.btn', { disabled: !n, onclick: () => downloadBlob(syx(), 'DK-600-programs.syx') }, 'Save .syx')),
      shortNote(`To read all programs, record the tape output of the unit. On the rear, connect TO TAPE to an audio input and set TAPE to ON. Press MODE until TO TAPE is lit, start an uncompressed .wav recording, and press ENTER. It takes 36 seconds. Then open the file here. To load a recording, press MODE until FROM TAPE is lit, press ENTER and play the file. Set TAPE to OFF at the end.`),
      shortNote('OS 10 sends all programs over MIDI: with MIDI EXT, type 99 and press ENTER. The editor takes them on every page.')));
    if (n) root.append(h('div.card', h('div.grid', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(13rem, 1fr))', gap: '2px 12px' } },
      [...unit.copies].sort((a, b) => a[0] - b[0]).map(([i, d]) => h('button.btn.small', { style: { justifyContent: 'flex-start', minWidth: 0 }, title: `${programWord(d)}. Open on the Program page`, onclick: () => { g.setObjectData('program', d.slice()); unit.n = i; setLive(false); g.nav('program'); } }, h('span', { style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, `${progName(i)}  ${programWord(d)}`))))));
    root.append(h('div.card', h('h3', 'MIDI channel'), h('div.row', mode('All notes off', 'Stops all notes', 123), mode('Omni on', 'The unit takes all channels, as after power on', 125)),
      shortNote('After power on the unit takes all channels. For one channel only, type 96 on the unit, press ENTER, type the channel and press ENTER. There 00 is channel 1. OS 10 is different: 01 is channel 1, 00 is all channels, and the unit keeps it. OS 7 always takes all channels. The unit always sends on channel 1.')));
  }
  render(); const off = g.on?.('names', () => { if (!gone && !busy) render(); });
  return { destroy() { gone = true; off?.(); } };
}

// ------------------------------------------------------------------ files and texts
const libraryItems = (msgs) => msgs.flatMap((raw, k) => { if (!D.isProgram(raw)) return []; const data = D.tidy(D.programOf(raw)); return [{ key: String(k), label: `Program ${progName(raw[3])}`, name: '', object: 'program', data, msgs: [Uint8Array.from(raw)] }]; });
function skipOnSend(raw) {
  if (raw[0] === 0xff) return 'restarts the unit';
  if ((raw[0] & 0xf0) === 0xb0 && (raw[1] === 124 || raw[1] === 126)) return 'stops a unit with OS 8';
  if ((raw[0] & 0xf0) === 0xb0 && raw[1] > 122 && raw[2] > 0) return 'switches on all six voices';
  return raw[0] === 0xf0 && raw[1] === 0x21 && raw[2] === 1 && !D.isProgram(raw) ? `not a complete program with a number from 00 to 94: the ${NAME} would write it over other memory` : null;
}
/** The unit takes a program only right after controller 87: one before each program, and the first program twice (writeMessages). */
function tidySend(msgs, ctx) {
  const first = msgs.findIndex((m) => D.isProgram(m)), again = first >= 0 && !msgs.some((m, i) => i > first && D.isProgram(m) && m[3] === msgs[first][3]);
  return msgs.flatMap((m, i) => { if (!D.isProgram(m)) return [m]; const open = D.openMessage(ctx); return [...(i && D.isOpen(msgs[i - 1]) ? [] : [open]), m, ...(i === first && again ? [open, m] : [])]; });
}
function sendQuestion(msgs) {
  const p = msgs.filter(D.isProgram).map((m) => progName(m[3])); if (!p.length) return null;
  return `This replaces program${p.length > 1 ? 's' : ''} ${p.length > 6 ? `${p[0]} to ${p.at(-1)} (${p.length})` : p.join(', ')} of the ${NAME}, which cannot be read back. Go on?`;
}
const describe = (b) => (D.isProgram(b) ? `${NAME}: program ${progName(b[3])}` : (b[0] & 0xf0) === 0xb0 && b[1] === D.OPEN ? `${NAME}: ${b[2] ? 'a program follows' : 'no program follows'}` : null);
const hear = (raw) => { if (raw && D.isProgram(raw)) note(raw[3], D.programOf(raw)); };

export default {
  simulate: () => { const sim = simulateUnit(); Object.assign(unit, { g: null, live: false, n: 94, copies: new Map(sim.state.programs.map((d, n) => [n, d.slice()])) }); return sim; },
  coverage: `Edits all ${D.PARAMS.length} settings of a program, heard through one program that you select. Selects and stores the 95 programs. Reads and writes the tape recordings of the unit. The unit sends a program only when RECORD is pressed on it. Checked with its own program in an emulator, not yet on hardware.`,
  sysex: { manufacturer: [0x21], model: [] },
  deviceId: false, identity: false, deviceIds: compatibleIds(FAMILY), // the messages carry no channel, and the unit does not answer an identity request
  isOwn: D.isProgram, recognise: D.isProgram,
  unitSetup: [
    { name: 'MODE button', value: 'MIDI EXT lit', where: 'Panel, MODE INTERFACES', required: true, need: 'programs and program changes from here.', more: 'With EXT alone the program buttons work only on MIDI OUT. INT and EXT lit together also works.' },
    { name: 'Programs from MIDI', value: 'on', where: 'Type 95, press ENTER', required: true, need: 'Send and Store.', more: 'Off after each power on, and 95 ENTER again puts it off. OS 10 has it on after power on: do not press it there. The display shows the number of a program that arrives.' },
  ],
  // it stores a program between two rounds of its main loop (up to 92 ms): the next one must wait
  gapAfter: (raw) => (raw[0] === 0xf0 ? 150 : (raw[0] & 0xf0) === 0xc0 ? 120 : 0),
  neverCC: [124, 126],
  skipOnSend, tidySend, sendQuestion, describe, libraryItems,
  restore: async (g) => {
    const s = g.host?.device?.value?.dk600Programs; Object.assign(unit, { g, live: false, copies: new Map() });
    if (Array.isArray(s)) for (const [n, t] of s) { const d = fromBase64(t); if (n < PROGRAMS && d.length === SIZE) unit.copies.set(n, d); }
    const off = g.client?.on?.('unsolicited', (_m, raw) => hear(raw)); if (off) g.offs?.push(off);
  },
  objects: [program],
  pages: [{ key: 'programs', label: 'All programs', icon: '▦', view: programsPage }],
  panelDump: { text: `${TO_READ}. Do this for each program. With OS 10, type 99 and press ENTER: it sends all programs`, quiet: 20000, expect: null },
  midiNotes: [
    'Notes 36 to 96, with velocity. Program changes 0 to 94. Controller 87 and SysEx for programs, 123 all notes off, 125 omni on.',
    'It takes no pitch bend, modulation wheel, or after touch.',
    'Do not send controllers 124 and 126: a unit with OS 8 stops until it is switched off. Controllers 123 to 127 with a value over 0 switch on all six voices.',
    'The Expander takes the same messages.',
  ],
};
export const _test = { program, unit, programsIn, bankOf, programWord, select, hear, tidySend, programsPage };
