// Roland GAIA SH-01: the patch (three tones, four effects, arpeggio), the system settings, the 64 user patches, the patch files on a USB memory.
// Every byte comes from the unit's own OS 1.04 (roland-gaia-fw.js); the OS was run in an emulator against this editor's messages.
// docs/devices/roland-gaia.md
//
// What the OS showed and this file relies on:
//   - a DT1 into a user patch (20 00 00 00 on) changes the RAM only, whatever its protect switch says; DT1 0F 00 10 01 = 1 writes all 64 into the flash, in
//     place, one sector of 64 KB; a power cut in that time leaves 64 empty patches. Only the store below sends it, after a question about the risk;
//   - DT1 0F 00 06 00 = 1 clears the patch that plays, 06 01 = 1 takes the knobs of the panel, 06 02 = n loads one of its 64 arpeggio patterns (127: an empty one);
//   - the OS does not check the checksum of a DT1: a damaged message of a file would count, so none goes out;
//   - the bytes bank MSB, bank LSB, program at the start of the system block load a patch when they arrive.

import { readText, readParam, writeParam } from '../../core/model/memmap.js';
import { rq1, dt1, readBlock, intToAddr, addrToInt, parseDt1, DAMAGED } from '../../core/midi/roland.js';
import { byteName } from '../generic/namefield.js';
import { downloadBlob, pickFiles } from '../../core/ui/dom.js';
import { snBlocks, withNow, adsr } from './roland-sn-blocks.js';
import { snSynthTranslator } from './roland-sn-translate.js';
import { userStore } from './roland-user-store.js';
import * as FW from './roland-gaia-fw.js';
import * as F from './roland-gaia-file.js';

const N = 'GAIA SH-01';
export const MODEL = [0x00, 0x00, 0x41];
const A = (s) => addrToInt(s.split(' ').map((x) => parseInt(x, 16)));
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const hex4 = (n) => intToAddr(n).map((b) => b.toString(16).padStart(2, '0')).join(' ');

// ------------------------------------------------------------------ addresses and banks
const [SYSTEM, TEMP, USER, STEP, USERS] = [A('01 00 00 00'), A('10 00 00 00'), A('20 00 00 00'), A('00 01 00 00'), 64];
export const DO = { init: A('0f 00 06 00'), panel: A('0f 00 06 01'), arpeggio: A('0f 00 06 02'), store: A('0f 00 10 01') }; // the unit's own functions; none has an answer
const userAt = (i) => USER + i * STEP;
const isUserAddress = (a) => a >= USER && a < USER + USERS * STEP;
const slot8 = (i) => `${'ABCDEFGH'[(i >> 3) & 7]}-${(i & 7) + 1}`;
const [MSB, PCM] = [87, 88]; // the bank numbers of the MIDI Implementation 1.01; the PCM sounds are the panel's [PRESET PATCH] + NUMBER [1]-[8]
const BANKS = [{ label: 'User', msb: MSB, lsb: 0, count: USERS, user: true }, { label: 'Preset', msb: MSB, lsb: 64, count: 64, known: FW.PRESETS }, { label: 'USB memory', msb: MSB, lsb: 32, count: 64 }, { label: 'PCM sounds', msb: PCM, lsb: 64, count: 8, pcm: true }];
const labelOf = (b, i) => (b.pcm ? String(i + 1) : slot8(i));
const numberName = (b, i, ctx) => `${labelOf(b, i)} ${b.known?.[i] ?? ctx?.names?.patch?.get?.(`${BANKS.indexOf(b)}:${i}`) ?? ''}`.trim();
const picker = {
  banks: () => BANKS.map((b) => [b.msb * 128 + b.lsb, b.label]),
  programs: (msb, lsb, now, ctx) => withNow(BANKS.filter((b) => b.msb === msb && b.lsb === lsb).flatMap((b) => range(b.count, (i) => [i, numberName(b, i, ctx)])), now, (v) => String(v + 1)),
};

// ------------------------------------------------------------------ cards: the OS holds no names, these follow the panel
const strip = (re) => (name) => name.replace(re, '');
const first = (rules) => (name) => { for (const [re, card, label] of rules) if (re.test(name)) return [typeof card === 'function' ? card(name) : card, typeof label === 'function' ? label(name) : label ?? name]; return undefined; };
const CARDS = {
  common: first([
    [/^Tone Level$/, 'Patch', 'Level'], [/^Partial\d Switch$/, 'Tones', (n) => `Tone ${n[7]}`], [/^Partial\d Select$/, 'Tones', (n) => `Tone ${n[7]} selected`], [/^RING/, 'Tones', 'Sync/Ring'],
    [/^(Porta|Mono|Pitch Bend|Arpeggio)/, 'Playing', strip(/ Switch$/)], [/^D Beam/, 'D Beam', strip(/^D Beam /)], [/^(Effects|Delay|Distortion|Flanger|Reverb)/, 'Effects', (n) => n.replace(' Select', ' selected')], [/./, 'Patch'],
  ]),
  tone: first([
    [/^OSC Pitch Env/, 'Pitch envelope', (n) => n.replace('OSC Pitch Env ', '')], [/^OSC/, 'Oscillator', strip(/^OSC /)], [/^FILTER/, 'Filter', strip(/^FILTER /)], [/^AMP/, 'Amplifier', strip(/^AMP /)],
    [/^Modulation LFO/, 'Modulation LFO', strip(/^Modulation LFO /)], [/^LFO/, 'LFO', strip(/^LFO /)],
  ]),
  arp: first([[/./, 'Arpeggio', strip(/^Arpeggio /)]]),
  line: first([[/^Note$/, 'Notes of the rows'], [/./, 'Pattern']]),
  system: first([
    [/^Patch (BS|PC)/, 'Patch'], [/^Master|^Patch Remain|^Keyboard/, 'Sound'], [/^Clock|^System Tempo|^Recorder|^Metronome/, 'Tempo and recorder'], [/^Pedal|^D Beam/, 'Controllers'], [/^V-LINK/, 'V-LINK', strip(/^V-LINK /)],
    [/^Protect/, (n) => `Write protect ${n[8]}`, strip(/^Protect /)], [/^Power/, 'Power'], [/./, 'MIDI'],
  ]),
};
const FX_KINDS = [['dist', 'Distortion', '00 00 04 00'], ['flanger', 'Flanger', '00 00 06 00'], ['delay', 'Delay', '00 00 08 00'], ['reverb', 'Reverb', '00 00 0a 00']];
for (const [k, label] of FX_KINDS) CARDS[k] = first([[/ Type$/, label], [/./, label]]);
const { build, defaults: firstValues, soundPicker, writeParts, lay, nameFieldOf, cardOrder } = snBlocks({ sysex: MODEL, fw: FW, cards: CARDS });
const patchBuilt = build([
  { fw: 'common', key: 'c', address: TEMP, section: 'common' },
  ...range(3, (n) => ({ fw: 'tone', key: `t${n}`, address: TEMP + (n + 1) * 128, section: `t${n}` })),
  ...FX_KINDS.map(([fw, , at]) => ({ fw, key: fw, address: TEMP + A(at), section: 'fx', fx: fw })),
  { fw: 'arp', key: 'a', address: TEMP + A('00 00 0c 00'), section: 'arp' },
  ...range(16, (n) => ({ fw: 'line', key: `n${n}`, address: TEMP + A('00 00 0d 00') + n * 128, section: 'arp', label: (l) => `Row ${n + 1}${l === 'Note' ? '' : ` ${l}`}` })),
]);
const systemBuilt = build([{ fw: 'system', key: 's', address: SYSTEM, section: 'system' }]);
const patchPick = soundPicker(systemBuilt, systemBuilt.parts[0], 0, ['Patch Bank', 'Patch Number'], picker);
const WHOLE = patchBuilt.parts.at(-1).address - TEMP + patchBuilt.parts.at(-1).size; // the size of a request for a whole patch
const BUILT = { patch: patchBuilt, system: systemBuilt };

const plainOf = (built, plain, section) => built.params.find((p) => p.plain === plain && (section === undefined || p.section === section));
const P = (plain, section) => plainOf(patchBuilt, plain, section);
const also = (p, more) => { const was = p.dynamic; p.dynamic = (d, ctx) => ({ ...(was?.(d, ctx) ?? {}), ...more(d, ctx) }); };
// controllers that the OS takes on the unit's channel for a value; three numbers: tones 1, 2 and 3
const TONE_CC = {
  'LFO Rate': 16, 'LFO Fade Time': 19, 'LFO Pitch Depth': 22, 'LFO Filter Depth': 25, 'LFO Amp Depth': 28, 'OSC Pitch': 70, 'OSC Detune': 73, 'OSC Pulse Width Mod Depth': 76, 'OSC Pulse Width': 79, 'OSC Pitch Env Depth': 85,
  'FILTER Cutoff': 102, 'FILTER Resonance': 105, 'FILTER Env Depth': 108, 'FILTER Cutoff Keyfollow': 111, 'AMP Level': 114,
};
const FX_CC = { dist: [94, 15], flanger: [93, 14], delay: [92, 13], reverb: [91, 12] };
const HELP = {
  Tempo: 'For the arpeggio, the synced LFOs and the synced delay, unless the system sets another clock.', 'RING Switch': 'The [MOD] button on the panel: oscillator sync or ring modulation of tones 1 and 2.', 'OSC Wave Variation': 'Three forms of each wave.', 'Pedal Assign': 'BEND MODE: the bend lever moves only the last note, after it went through the centre. TAP TEMPO: as the button.', 'FILTER Env Velocity Sens': 'Works when Keyboard Velocity is REAL. The panel sets 0 to +63 only.', 'AMP Level Velocity Sens': 'Works when Keyboard Velocity is REAL. The panel sets 0 to +63 only.',
  'OSC Pulse Width Mod Depth': 'For the wave PW-SQR only.', 'OSC Pulse Width': 'For the wave PW-SQR only.', 'D Beam Assign': 'What the D Beam changes when ASSIGNABLE is on.', 'Low Boost': 'More bass, as the button on the unit.',
  'Patch Remain': 'ON: held notes sound on when you select another patch.', 'Transmit Edit Data': 'The knobs of the panel send their controllers.', 'Remote Keyboard': 'The keys send notes and do not play the unit.', 'GM Parts Switch': 'ON: the other MIDI channels play too, with GM sounds.',
  'V-LINK Value': 'A number from 0 to 16 for the video unit. No manual names it.', 'MIDI Channel': 'It receives and sends on this channel.', 'Arpeggio Motif': 'L: the lowest key on every beat. L&H: the lowest and the highest. _: all keys in turn.', 'Arpeggio End Step': 'The number of steps that play.',
};
for (const built of Object.values(BUILT)) for (const p of built.params) if (HELP[p.plain] && !p.picker && !p.program) p.help = HELP[p.plain];
for (const p of patchBuilt.params) {
  const cc = p.block === 'tone' ? TONE_CC[p.plain] + Number(p.section[1]) : p.plain === 'Portamento Time' ? 5 : FX_CC[p.block]?.[p.fxSlot];
  if (cc) p.help = `${p.help ? `${p.help} ` : ''}CC ${cc}.`;
  if (p.group === 'Effects' && p.section === 'common') p.section = 'fx';
}
const SYNC = P('Delay Tempo Sync', 'fx');
also(patchBuilt.params.find((p) => p.block === 'delay' && p.fxSlot === 1), (d) => (readParam(d, SYNC) ? { hidden: true } : {}));
also(patchBuilt.params.find((p) => p.block === 'delay' && p.fxSlot === 2), (d) => (readParam(d, SYNC) ? { label: 'Time' } : { hidden: true }));
SYNC.relayout = true; SYNC.help = 'The delay time as a note length, 2 s at most.';
for (const n of range(3, (i) => `t${i}`)) for (const pre of ['', 'Modulation ']) {
  const on = P(`${pre}LFO Tempo Sync Switch`, n); on.relayout = true;
  also(P(`${pre}LFO Rate`, n), (d) => (readParam(d, on) ? { hidden: true } : {})); also(P(`${pre}LFO Tempo Sync Note`, n), (d) => (readParam(d, on) ? {} : { hidden: true }));
}
for (const p of systemBuilt.params) {
  if (p.plain === 'V-LINK Value' || / Channel$/.test(p.plain)) Object.assign(p, { format: undefined, options: FW.TEXTS[p.plain === 'V-LINK Value' ? 'code' : 'channel'].map((s, i) => [i, s]) });
  if (/^Protect/.test(p.plain)) p.section = 'protect';
}
for (const p of patchBuilt.params) if (p.block === 'line' && p.plain === 'Note') Object.assign(p, { format: undefined, options: FW.TEXTS.original.map((s, i) => [i, s]) });

/** An empty patch as the unit makes one: tone 1 on, three waves, one note in the pattern. */
function defaults(built) {
  const d = firstValues(built);
  if (built !== patchBuilt) return d;
  byteName({ at: 0, length: 12 }).set(d, 'INIT PATCH');
  for (const [key, v] of [['c_19', 1], ['c_1a', 1], ['t1_0', 1], ['t2_0', 4], ['n0_0', 60], ['n0_2', 127]]) { const p = patchBuilt.params.find((x) => x.key === key); writeParam(d, { nibbles: p.nibbles, offset: p.offset }, v); }
  return d;
}

// ------------------------------------------------------------------ the arpeggio pattern: 16 rows of 32 steps
const rowsOf = range(16, (n) => ({ note: patchBuilt.params.find((p) => p.key === `n${n}_0`), steps: range(32, (s) => patchBuilt.params.find((p) => p.key === `n${n}_${(2 + 2 * s).toString(16)}`)) }));
const END = P('Arpeggio End Step');
const pattern = ({ data }) => ({
  length: 32, end: readParam(data, END),
  lanes: rowsOf.map((r, n) => { const v = readParam(data, r.note); return { label: `${n + 1}: ${v === 128 ? 'Off' : FW.TEXTS.original[v]}`, kind: 'note', steps: r.steps, min: 1, max: 127, rest: 0, tie: 128, on: 100, muted: v === 128 }; }),
});
for (const r of rowsOf) r.note.relayout = true;
END.relayout = true;

// ------------------------------------------------------------------ reading and writing
const read = (api, a, size, opts) => readBlock(api.g.client, MODEL, api.ctx.deviceId, intToAddr(a), size, opts);
async function fetchParts(api, built, base = built.parts[0].address) {
  const out = defaults(built), at = (part) => base + part.address - built.parts[0].address;
  let left = built.parts;
  const take = (raw) => { // the OS answers one request for a whole patch with a message for each block
    const p = parseDt1(raw, MODEL), part = p?.ok && left.find((x) => at(x) === addrToInt(p.addr) && x.size === p.data.length);
    if (part) { out.set(p.data, part.offset); left = left.filter((x) => x !== part); }
    return !!part;
  };
  if (built === patchBuilt) await api.g.client.request(Uint8Array.from(rq1(MODEL, api.ctx.deviceId, intToAddr(base), WHOLE)), { collect: (m, r) => take(r ?? m.raw), complete: () => !left.length, quiet: 800, resolveOnQuiet: true, timeout: 2500 }).catch((err) => { if (err?.cancelled) throw err; });
  for (const part of left) out.set(await read(api, at(part), part.size), part.offset); // what did not arrive
  return out;
}
const nameOf = (d) => readText(d, 0, 12);
/** The object an address belongs to. */
function place(a) {
  if (a >= SYSTEM && a < SYSTEM + 110) return { object: 'system', base: SYSTEM, key: 'sys', label: 'System' };
  if (a >= TEMP && a < TEMP + STEP) return { object: 'patch', base: TEMP, key: 'patch', label: 'Patch' };
  if (isUserAddress(a)) { const i = Math.floor((a - USER) / STEP); return { object: 'patch', base: userAt(i), key: `u${i}`, user: true, label: `User patch ${slot8(i)}` }; }
  return null;
}
const fromSyx = (built, kind) => (msgs) => {
  const d = defaults(built);
  let base = null;
  for (const m of msgs) {
    const p = parseDt1(m, MODEL), w = p?.ok && place(addrToInt(p.addr));
    if (w && w.object === kind && (base === null || w.base === base) && lay(built, d, m, w.base)) base = w.base;
  }
  return base === null ? null : d;
};
/** Why a message of a file must not go to the unit, or null. */
function skipOnSend(m) {
  const raw = Uint8Array.from(m);
  if (raw[0] !== 0xf0 || raw[1] !== 0x41 || raw[6] !== 0x12) return null;
  const p = parseDt1(raw, MODEL);
  if (!p) return null;
  if (!p.ok) return DAMAGED;
  const a = addrToInt(p.addr);
  if (Math.floor(a / 2097152) === 0x0f) return `a command of the ${N}: only the editor's own buttons send one`;
  return !place(a) || (isUserAddress(a) && !STORE.fits(a, p.data.length)) ? 'an address this editor does not know' : null;
}
/** A DT1 of the system without the three bytes that load a patch, unless it is a choice of a patch. */
function withoutSelect(raw) {
  const p = parseDt1(Uint8Array.from(raw), MODEL), a = p?.ok ? addrToInt(p.addr) : -1;
  if (a < SYSTEM || a >= SYSTEM + 3 || (a === SYSTEM && p.data.length === 3)) return [raw];
  const rest = Array.from(p.data).slice(SYSTEM + 3 - a);
  return rest.length ? [dt1(MODEL, raw[2], intToAddr(SYSTEM + 3), rest)] : [];
}

// ------------------------------------------------------------------ selecting a patch
function selectMsgs(ctx, b, i) {
  const bytes = [b.msb, b.lsb, i];
  if (ctx?.loaded?.has('system')) ctx.data.system.set(bytes, patchPick.at);
  return [dt1(MODEL, ctx.deviceId, intToAddr(SYSTEM), bytes)];
}
const readName = (api, a, opts) => read(api, a, 12, opts).then((d) => readText(d, 0, 12));
async function selectPatch(api, b, i) {
  const name = b.known ? b.known[i] : b.user ? (await readName(api, userAt(i))).trimEnd() : null;
  api.send(selectMsgs(api.ctx, b, i));
  if (b.pcm) return ''; // the PCM sound generator: no patch to wait for
  for (let k = 0; k < 15; k++) { // the patch is there when it answers with its name
    await sleep(api.g?.demo ? 0 : 150);
    const n = await readName(api, TEMP, { timeout: 600, retries: 0 }).catch(() => null);
    if (n !== null && (name === null ? k > 1 || api.g?.demo : n.trimEnd() === name)) {
      if (/^<<No media>>/.test(n)) throw new Error('There is no USB memory with patches in the unit.');
      return n;
    }
  }
  throw new Error(`The ${N} did not load ${b.label} ${slot8(i)}.`);
}

// ------------------------------------------------------------------ storing into the 64 user patches
const KEEP = `To keep it, press WRITE on the ${N}, or use Store.`;
/** Where a value starts in a block, so where a message may be cut. */
const startsOf = (part) => new Set(FW.BLOCKS[part.fw].map((r) => r[0]));
const blocks = patchBuilt.parts.map((p) => ({ at: p.address - TEMP, size: p.size, from: p.offset, starts: startsOf(p) }));
// The longest time of such a flash memory: 3.5 s to clear the sector, 32,768 words x 1.024 ms to write it, and a rest. The OS starts at once and answers nothing until it is over
const STORE = userStore({
  N, MODEL, isUser: isUserAddress, place, blocks: () => blocks, nameOf: (_k, d) => nameOf(d), nameLength: () => 12, writeS: 42, calmS: 5, startMs: 300,
  more: `The manual does not name this function. It was read from the unit's own OS 1.04 and checked in an emulator, not on a real ${N}. The time is the longest one from the data sheets of such flash memories: the unit is probably faster. The editor can read only the working memory of the unit, so only a restart proves that the store is kept.`,
  risk: `The ${N} then writes all its 64 user patches again. This takes less than a minute. If the power fails in that time, all 64 user patches are lost.`,
  safe: `The other way: send the patch, then store it with the WRITE button of the ${N}.`,
  backup: '"Back up all" reads all user patches into the Branch Library first: about two minutes over a MIDI cable.',
  isBackup: (s) => s.entry === 'User patches',
  note: () => 'The write protect switches of the patches do not stop this.',
  mode: { save: (ctx) => dt1(MODEL, ctx.deviceId, intToAddr(DO.store), [1]) },
});

// ------------------------------------------------------------------ the page's own functions
async function doThis(api, address, value) {
  api.send(dt1(MODEL, api.ctx.deviceId, intToAddr(address), [value]));
  await sleep(api.g?.demo ? 0 : 400);
  api.setData(await fetchParts(api, patchBuilt));
}
const ACTIONS = [
  { label: 'Load arpeggio pattern', title: 'One of the 64 patterns of the unit into this patch: the unit loads it, the editor reads it', needs: 'reply', run: async (api) => {
    const r = await api.form('Load arpeggio pattern', [{ key: 'n', label: 'Pattern', type: 'select', value: '0', options: [...range(64, (i) => ({ value: String(i), label: slot8(i) })), { value: '127', label: 'Empty' }] }], 'Load', 'It replaces the arpeggio of the patch that plays now.');
    if (r) await doThis(api, DO.arpeggio, Number(r.n));
  } },
  { label: 'Take the knobs of the panel', title: 'The selected tones take the positions of the knobs, as MANUAL on the unit does', needs: 'reply', run: async (api) => { if (await api.confirm('Take the knobs of the panel', 'The selected tones of the patch that plays now take the positions of the knobs and sliders.', 'Take them')) await doThis(api, DO.panel, 1); } },
  { label: 'Start from an empty patch', title: 'The unit clears the patch that plays now', needs: 'reply', run: async (api) => { if (await api.confirm('Start from an empty patch', 'It replaces the patch that plays now. The stored patches stay.', 'Clear')) await doThis(api, DO.init, 1); } },
  { ...STORE.putBack },
  { label: 'Put into a USB file', title: `This patch into ${F.PATCH_FILE} or a backup of the unit`, run: putIntoFile },
  { label: 'User patches as a USB file', title: `Reads the 64 user patches and makes a new ${F.PATCH_FILE}`, needs: 'reply', run: userFile },
];
const WHERE = `Copy it to ${F.FOLDER} on the USB memory.`;
async function putIntoFile(api) {
  const [f] = await (api.pickFiles ?? pickFiles)('.svd,.bin', false) ?? []; if (!f) return;
  const bytes = new Uint8Array(await f.arrayBuffer()), now = F.readPatches(bytes);
  if (!now.length) { api.toast(`This is not a patch file or a backup of the ${N}.`, 'warn', 6000); return; }
  const r = await api.form('Put into a USB file', [{ key: 'n', label: 'Place', type: 'select', value: '0', options: now.map((d, i) => ({ value: String(i), label: `${slot8(i)} ${nameOf(d).trim()}` })) }], 'Save', 'It replaces the patch in this place. Everything else in the file stays.');
  if (!r) return;
  const backup = F.isBackup(bytes);
  (api.download ?? downloadBlob)(F.withPatches(bytes, { [Number(r.n)]: api.data }), backup ? F.BACKUP_FILE : F.PATCH_FILE);
  api.toast(`${WHERE} ${backup ? 'A restore of the backup on the unit replaces everything in it.' : 'The unit then plays it from the bank USB memory.'}`, 'info', 9000);
}
async function userFile(api) {
  const out = [];
  api.g.setBusy?.(1, 'Reading the user patches');
  try { for (let i = 0; i < USERS; i++) out.push(await fetchParts(api, patchBuilt, userAt(i))); } finally { api.g.setBusy?.(0); }
  (api.download ?? downloadBlob)(F.makeFile(out), F.PATCH_FILE);
  api.toast(`${WHERE} The unit then plays the patches from the bank USB memory.`, 'info', 9000);
}

// ------------------------------------------------------------------ simulator (demo mode, tests)
function simulate() {
  const mem = new Map(), D = { patch: defaults(patchBuilt), system: defaults(systemBuilt) };
  let saves = 0, dirty = false;
  const put = (built, to, d) => { for (const p of built.parts) for (let i = 0; i < p.size; i++) mem.set(to + p.address - built.parts[0].address + i, d[p.offset + i]); };
  const named = (name) => { const d = D.patch.slice(); byteName({ at: 0, length: 12 }).set(d, name); return d; };
  const copy = (from, to) => { for (const p of patchBuilt.parts) for (let i = 0; i < p.size; i++) mem.set(to + p.address - TEMP + i, mem.get(from + p.address - TEMP + i)); };
  put(systemBuilt, SYSTEM, D.system);
  for (let i = 0; i < USERS; i++) put(patchBuilt, userAt(i), named('INIT PATCH'));
  function load() {
    const [msb, lsb, pc] = range(3, (i) => mem.get(SYSTEM + i));
    if (msb === MSB && lsb === 0 && pc < 64) copy(userAt(pc), TEMP); else put(patchBuilt, TEMP, named(msb === MSB && lsb === 64 && pc < 64 ? FW.PRESETS[pc] : '<<No media>>'));
  }
  load();
  const bank = [MSB, 0];
  return {
    mem, saves: () => saves,
    handle(d) {
      const s = d[0] & 0xf0;
      if (d[0] !== 0xf0) {
        if ((d[0] & 15) !== mem.get(SYSTEM + 0x11)) return [];
        if (s === 0xb0 && (d[1] === 0 || d[1] === 32)) bank[d[1] ? 1 : 0] = d[2];
        if (s === 0xc0) { [bank[0], bank[1], d[1]].forEach((v, i) => mem.set(SYSTEM + i, v)); load(); }
        return [];
      }
      if (d[1] === 0x7e && d[3] === 0x06 && d[4] === 0x01) return [[0xf0, 0x7e, 0x10, 0x06, 0x02, 0x41, 0x41, 0x02, 0x00, 0x00, 0x00, 0x03, 0x00, 0x01, 0xf7]];
      if (d[1] !== 0x41 || (d[2] !== 0x10 && d[2] !== 0x7f) || MODEL.some((m, i) => d[3 + i] !== m)) return null;
      const a = addrToInt(Array.from(d.slice(7, 11)));
      if (d[6] === 0x12) {
        const data = Array.from(d.slice(11, -2));
        if (a === DO.store) { if (data[0] === 1 && dirty) saves++; dirty = false; return []; }
        if (a === DO.init) { if (data[0] === 1) put(patchBuilt, TEMP, named('INIT PATCH')); return []; }
        if (a === DO.arpeggio && data[0] === 127) { for (const r of rowsOf) for (const p of [r.note, ...r.steps]) { const v = p === r.note ? 128 : 0; mem.set(p.address, v >> 4); mem.set(p.address + 1, v & 15); } return []; }
        data.forEach((v, i) => { if (mem.has(a + i)) { mem.set(a + i, v); if (isUserAddress(a + i)) dirty = true; } });
        if (a < SYSTEM + 3 && a + data.length > SYSTEM) load();
        return [];
      }
      if (d[6] === 0x11) {
        const size = addrToInt(Array.from(d.slice(11, 15))), out = [];
        for (let i = 0; i < size;) { const run = []; while (i < size && mem.has(a + i)) run.push(mem.get(a + i++)); if (run.length) out.push(dt1(MODEL, 0x10, intToAddr(a + i - run.length), run)); else i++; }
        return out;
      }
      return [];
    },
  };
}

function describe(raw) {
  const p = parseDt1(raw, MODEL);
  if (p) {
    const a = addrToInt(p.addr), what = Object.entries({ init: 'empty patch', panel: 'take the knobs', arpeggio: 'arpeggio pattern', store: 'store all user patches' }).find(([k]) => DO[k] === a)?.[1];
    return `${N} DT1 ${hex4(a)} (${p.data.length} bytes)${what ?? place(a)?.label ? `: ${what ?? place(a).label}` : ''}${p.ok ? '' : ' checksum error'}`;
  }
  return raw[1] === 0x41 && MODEL.every((m, i) => raw[3 + i] === m) && raw[6] === 0x11 ? `${N} RQ1 ${hex4(addrToInt(Array.from(raw.slice(7, 11))))} size ${addrToInt(Array.from(raw.slice(11, 15)))}` : null;
}
/** A SysEx file split into the memories it holds (Branch Library). */
function libraryItems(msgs) {
  const items = new Map();
  for (const m of msgs) {
    const p = parseDt1(m, MODEL), a = p?.ok ? addrToInt(p.addr) : null, w = (a !== null && place(a)) || { key: 'other', label: 'Other messages', object: null };
    if (!items.has(w.key)) items.set(w.key, { key: w.key, label: w.label, object: w.object, name: '', msgs: [] });
    const it = items.get(w.key);
    it.msgs.push(m);
    if (w.object === 'patch' && a === w.base && p.data.length >= 12) it.name = readText(p.data, 0, 12);
  }
  return [...items.values()];
}

// The three tones have the values of a SuperNATURAL synth tone: the same translator
const TR = snSynthTranslator(patchBuilt, { dev: 'roland-gaia-sh01', model: N, families: ['roland-gaia-patch'], what: 'patch', tag: 'gaia' });
const fromCommon = (c, base) => { const r = TR.fromCommon(c, base); r.report.dropped = r.report.dropped.map((s) => (/^effects/.test(s) ? 'effects (set them on the Effects tab)' : s)); return r; };
const syx = (built, kind) => ({
  init: () => defaults(built), params: built.params, size: built.size,
  receive: (raw, data) => { const d = Uint8Array.from(data); return lay(built, d, raw) ? d : null; },
  sendAll: { label: `Send to ${N}`, memory: false, build: (d, ctx) => writeParts(built, d, ctx.deviceId).flatMap(withoutSelect) }, // OS proof: a DT1 here writes no patch into the flash
  toSyx: (d, ctx) => writeParts(built, d, ctx.deviceId, built.parts[0].address).flat(),
  fromSyx: fromSyx(built, kind), fetch: (api) => fetchParts(api, built),
});
const ask = (address, size) => (ctx) => rq1(MODEL, ctx.deviceId, intToAddr(address), size);
const patchSlots = {
  label: 'Patches', banks: () => BANKS.map((b, i) => [i, b.label]), count: (bank) => BANKS[bank].count, slotLabel: (bank, i) => labelOf(BANKS[bank], i), name: nameOf, names: (bank) => BANKS[bank].known ?? null,
  recall: (bank, i, ctx) => selectMsgs(ctx, BANKS[bank], i),
  play: async (api, bank, i) => { try { await selectPatch(api, BANKS[bank], i); } catch (e) { api.toast(e.message, 'warn'); } },
  fetch: async (api, bank, i) => { if (BANKS[bank].pcm) throw new Error('A PCM sound has no patch to read. Play selects it.'); await selectPatch(api, BANKS[bank], i); return fetchParts(api, patchBuilt); },
  fetchName: async (api, bank, i) => (BANKS[bank].known ? BANKS[bank].known[i] : BANKS[bank].user ? readName(api, userAt(i)) : ''),
  writable: (bank) => !!BANKS[bank].user,
  store: (_bank, i, ctx, d) => STORE.slotMsgs(writeParts(patchBuilt, d, ctx.deviceId, userAt(i))),
  storeQuestion: (_bank, i) => `Store the patch into ${slot8(i)}? The next question tells the risk.`,
  autoNames: [0],
  note: () => `Play selects it; Edit also reads it. ${KEEP} Store asks first and keeps a copy of the old patch.`,
};
const TONE_CARDS = ['Oscillator', 'Pitch envelope', 'Filter', 'Amplifier', 'LFO', 'Modulation LFO'];

const def = {
  coverage: `Edits what the ${N} plays now: the patch with its three tones, four effects, D Beam and arpeggio pattern, and every system setting. Reads and stores the 64 user patches, and opens and makes the patch files of its USB memory. Checked with its OS 1.04 in an emulator, not on a unit.`,
  unitSetup: [{ name: 'USB driver', value: 'the one from Roland for this computer', where: 'the support page of the GAIA SH-01', need: 'the USB port.', more: 'The unit has no setting for a generic driver. Without the driver use a MIDI cable at MIDI IN and OUT.' }],
  credits: { text: 'The names of the values were checked with GAIA Tool (Apache License 2.0) by Laurens Holst. Thanks to its maker.', link: 'GAIA Tool', href: 'https://hg.sr.ht/~grauw/gaia-tool' },
  sysex: { manufacturer: [0x41], model: MODEL, deviceIdDefault: 0x10 },
  deviceId: false, // the OS answers as device 17 (10h) only and has no setting for it
  minGap: 20,
  gapAfter: (raw) => {
    const p = raw[1] === 0x41 && raw[6] === 0x12 ? parseDt1(raw, MODEL) : null, a = p?.ok ? addrToInt(p.addr) : null;
    return a !== null && ((a < SYSTEM + 3 && a + p.data.length > SYSTEM) || Object.values(DO).includes(a)) ? 300 : 0;
  },
  speedTest: { target: { object: 'patch', label: 'Patch' } },
  describe, simulate, libraryItems, skipOnSend, beforeWrite: STORE.beforeWrite, afterSend: STORE.afterSend,
  tidySend: (msgs) => msgs.filter((m) => !skipOnSend(m)).flatMap(withoutSelect),
  identity: (raw) => raw?.[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 0x06 && raw[4] === 0x02 && raw[5] === 0x41 && raw[6] === 0x41 && raw[7] === 0x02,
  recognise: (raw) => !!parseDt1(raw, MODEL)?.ok,
  isOwn: (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && MODEL.every((m, i) => raw[3 + i] === m),
  isRequest: (raw) => raw?.[1] === 0x41 && MODEL.every((m, i) => raw[3 + i] === m) && raw[6] === 0x11,
  fullDump: ['System', { label: 'Patch', bytes: ask(TEMP, WHOLE), entry: 'What plays now', group: 'What plays now' }, ...range(USERS, (i) => ({ label: `User patch ${slot8(i)}`, bytes: ask(userAt(i), WHOLE), entry: 'User patches', group: 'User patches' }))],
  requests: [{ label: 'System', bytes: ask(SYSTEM, 110) }, { label: 'Patch', bytes: ask(TEMP, WHOLE) }],
  templates: [],
  files: [{
    kind: 'roland-gaia-usb', label: 'GAIA SH-01 patches on a USB memory', accept: '.svd,.bin', ext: '.SVD',
    identify: (bytes) => { const d = Uint8Array.from(bytes); return F.patchesAt(d) < 0 ? null : { name: F.isBackup(d) ? 'GAIA SH-01 backup' : 'GAIA SH-01 USB patches', notes: F.isBackup(d) ? '64 user patches, the system settings and the songs' : '64 patches' }; },
    patches: (bytes) => F.readPatches(Uint8Array.from(bytes)).map((data, i) => ({ object: 'patch', name: nameOf(data).trim() || slot8(i), data })), actions: [],
  }],
  readFile: (_name, bytes) => { const d = Uint8Array.from(bytes); return F.patchesAt(d) < 0 ? null : F.readPatches(d).map((data, i) => ({ object: 'patch', data, label: slot8(i) })); },
  objects: [
    {
      key: 'patch', page: 'Patch', icon: '♪', label: 'Patch', autoLoad: true, ...syx(patchBuilt, 'patch'), name: nameOf, nameField: nameFieldOf(patchBuilt, 12),
      setName: (d, name) => byteName({ at: 0, length: 12 }).set(d, name), toCommon: (d) => TR.toCommon(d), fromCommon,
      sections: [{ key: 'common', label: 'Common' }, ...range(3, (n) => ({ key: `t${n}`, label: `Tone ${n + 1}` })), { key: 'fx', label: 'Effects' }, { key: 'arp', label: 'Arpeggio' }], cols: 3,
      layout: cardOrder(patchBuilt, ['Patch', 'Tones', 'Playing', 'D Beam', ...TONE_CARDS, 'Effects', 'Distortion', 'Flanger', 'Delay', 'Reverb', 'Arpeggio', 'Notes of the rows', 'Pattern']),
      groupInfo: {
        Filter: { envelope: adsr('Env Attack Time', 'Env Decay Time', 'Env Sustain Level', 'Env Release Time') }, Amplifier: { envelope: adsr('Env Attack Time', 'Env Decay Time', 'Env Sustain Level', 'Env Release Time') },
        'Modulation LFO': { note: 'The modulation lever brings it in.' }, 'Notes of the rows': { note: 'The note each row of the pattern stands for. The played keys take their places, from low to high.' },
        Pattern: { wide: true, note: 'Each row is a note, each column a step. The number is the velocity; a tie holds the note of the step before.', pattern },
      },
      note: `The patch that plays now: three tones, effects and arpeggio. ${KEEP}`, slots: patchSlots, actions: ACTIONS,
    },
    {
      key: 'system', page: 'System', icon: '⚙', label: 'System', mainlib: false, ...syx(systemBuilt, 'system'), cols: 3,
      sections: [{ key: 'system', label: 'System' }, { key: 'protect', label: 'Write protect' }], layout: cardOrder(systemBuilt, ['Patch', 'Sound', 'Tempo and recorder', 'Controllers', 'MIDI', 'Power', 'V-LINK']),
      note: `The ${N} keeps these settings by itself. Patch Number selects the patch.`,
    },
  ],
  midiNotes: ['One channel for everything (System, MIDI).', 'Patches: bank select 87 / 0 (user), 87 / 32 (USB memory), 87 / 64 (preset), programs 1 to 64. PCM sounds: 88 / 64, programs 1 to 8.'],
};
export default def;
export const _test = { BUILT, BANKS, defaults, place, userAt, slot8, skipOnSend, withoutSelect, isUserAddress, selectMsgs, STORE, SYSTEM, TEMP, blocks, rowsOf, pattern, putIntoFile, userFile, TONE_CC, FX_CC, WHOLE, P };
