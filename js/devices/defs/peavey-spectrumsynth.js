// Peavey Spectrum Synth (OS 1.00): 64 user programs and 192 presets of a rack synthesizer without pages for its sound. Bytes and messages:
// peavey-spectrum-data.js; controls: -params.js; docs/devices/peavey-spectrum.md. What it does was seen in its own program, in an emulator:
//   - No message reads the sound playing, or says which program is selected. A program is read by its number and selected at the same time.
//   - After a program of 128 to 255 was selected, stores are lost and requests bring presets: a user program is selected before each.
//   - Some values, and Control Change 27, make it start again; that can put the 64 factory programs back. They are never sent.
import { ask, inTurn } from './black-corporation-kx.js';
import * as D from './peavey-spectrum-data.js';
import { PARAMS, SECTIONS, GROUPS, LAYOUT } from './peavey-spectrum-params.js';
import { toCommon, fromCommon } from './peavey-spectrum-translate.js';
import { firmwarePresets, withFirmware } from './firmware-presets.js';
import { simulate } from './peavey-spectrum-sim.js';

const NAME = 'Spectrum Synth', ch = (ctx) => ctx?.channel ?? 0, shown = (n) => String(n).padStart(2, '0'), OWN = '(own program)';
const BANKS = [[0, 'User 0 to 63'], [1, 'Presets 64 to 127'], [2, 'Presets 128 to 255']], FIRST = [0, 64, 128], number = (b, i) => FIRST[b] + i;
const NO_ANSWER = `The ${NAME} did not answer. Check the cables in both directions and its MIDI channel.`;
const fw = firmwarePresets({
  id: 'peavey-spectrumsynth', unit: NAME, what: 'presets 64 to 255', why: `The ${NAME} sends its presets 128 to 191 only.`, file: 'its program EPROM (128 KB)', accept: '.bin,.rom,.zip',
  size: D.SIZE * D.ALL_PRESETS, find: D.findPresets,
});
const loaded = (n) => { const t = fw.tables(), at = (n - D.FIRST_ROM) * D.SIZE; return t ? t.slice(at, at + D.SIZE) : null; };

// ------------------------------------------------------------------ reading
const getProgram = async (g, n, c = ch(g.ctx)) => { try { return (await ask(g, D.askProgram(c, n), (raw) => { const m = D.parse(raw); return m?.kind === 'program' && m.n === n ? m : null; }, 2500)).data; } catch (err) { if (err?.cancelled) throw err; throw new Error(NO_ANSWER); } };
/** A user program. It is selected, so what the unit plays is what the editor shows. */
const readUser = async (g, n) => { await inTurn(g, D.select(ch(g.ctx), n)); return getProgram(g, n); };
async function readAny(g, n) {
  if (n < D.USER) return readUser(g, n);
  const own = loaded(n); if (!own && n >= 128 && n < 192) { // (the program of bank 1 just selected makes the unit send presets)
    await inTurn(g, D.select(ch(g.ctx), n)); const d = await getProgram(g, n - 128); if (D.isPreset(d, n)) return d;
  } else if (own) { await inTurn(g, D.select(ch(g.ctx), n)); return own; }
  throw new Error(`The ${NAME} does not send this preset. "Load from firmware…" can show it.`);
}
const same = (a, b) => a?.length === b?.length && a.every((v, i) => v === b[i] || i >= D.KEPT);

// ------------------------------------------------------------------ writing
const storeOf = (c, n, d) => [...D.select(c, n), D.program(c, n, D.safe(d)), ...D.select(c, n)]; // (selected again: else the old sound goes on)
/** What these messages replace: number -> bytes. */
function storesOf(msgs) { const out = new Map(); for (const raw of msgs) { const m = D.parse(raw); if (m?.kind === 'program') out.set(m.n, m.data); } return out; }
const kept = new WeakMap(), keptOf = (ctx) => { const k = ctx.data; if (!kept.has(k)) kept.set(k, { saved: false, undo: [] }); return kept.get(k); };
async function readBank(g, onProgram) { await inTurn(g, D.select(ch(g.ctx), 0)); for (let n = 0; n < D.USER; n++) onProgram(n, await getProgram(g, n)); }
async function saveAll(g) {
  const out = []; await readBank(g, (n, d) => { out.push(...D.program(ch(g.ctx), n, d)); g.setSlotName?.('program', 0, n, D.presetName(d) || OWN); });
  if (g.host?.library?.put) { await g.host.library.put({ device: g.entry.id, name: 'Backup of everything before a store', bytes: Uint8Array.from(out), kind: 'sysex', notes: `${NAME}, ${new Date().toLocaleString()}. Send it to put the 64 user programs back.` }); g.emit?.('library'); }
}
async function beforeWrite(api, msgs) {
  const w = storesOf(msgs), { g } = api, k = keptOf(api.ctx); if (!w.size) return true;
  if (!k.saved) { api.toast?.('Saving the 64 user programs first. It takes about 16 seconds.', 'info', 16000); await saveAll(g); k.saved = true; }
  const was = []; for (const n of w.keys()) was.push([n, await readUser(g, n)]);
  k.undo.push(was); if (k.undo.length > 20) k.undo.shift(); return true;
}
async function afterSend(api, msgs) {
  const lost = [], unread = [];
  for (const [n, d] of storesOf(msgs)) try { if (!same(await readUser(api.g, n), d)) lost.push(`program ${shown(n)}`); } catch (err) { if (err?.cancelled) throw err; unread.push(`program ${shown(n)}`); }
  return { lost, unread };
}
const putBack = {
  label: 'Put back', title: 'Undo the last store: write what it replaced', needs: 'reply', sends: false, available: (g) => !!g.ctx?.data && keptOf(g.ctx).undo.length > 0,
  run: async (api) => {
    const { undo } = keptOf(api.ctx), last = undo.at(-1); if (!last || !(await api.confirm('Put back', 'Write what the last store replaced back into the unit?', 'Put back'))) return false;
    const out = last.flatMap(([n, d]) => storeOf(ch(api.ctx), n, d)); await inTurn(api.g, out);
    const back = await afterSend(api, out), bad = [...back.lost, ...back.unread]; if (bad.length) { api.toast(`Not put back: ${bad.join(', ')}. Try again.`, 'bad', 10000); return true; }
    undo.splice(undo.indexOf(last), 1); api.toast('The last store is undone.', 'good', 6000); api.g.emit?.('refresh'); return true;
  },
};

// ------------------------------------------------------------------ program
/** Every byte, one at a time: the only way into the sound playing. 343 messages: about 5 seconds with the usual pause of 10 ms. */
const whole = (d, ctx) => { const x = D.safe(d), out = []; for (let i = 0; i < D.KEPT; i++) out.push(...D.change(ch(ctx), i, x)); return out; };
const program = {
  key: 'program', page: 'Program', icon: '◆', label: 'Program', size: D.SIZE, init: () => D.initProgram(), params: PARAMS, sections: SECTIONS, groupInfo: GROUPS, layout: LAYOUT, cols: 3, needs: 'sysex', fetchOnOpen: false, name: D.presetName,
  note: 'Select a program in the list with Edit: the unit cannot say which one it plays. Changes play at once and are not stored; selecting another program loses them.',
  sendParam: (p, _v, d, ctx) => (p.bits === 4 ? [D.source(ch(ctx), p.offset, !p.shift, d)] : D.change(ch(ctx), p.offset, d)),
  sendAll: { label: 'Send to the edit buffer', title: 'Every value of the program, one by one (about 5 seconds); nothing is stored', memory: false, build: whole },
  toSyx: (d, ctx) => D.program(ch(ctx), 0, D.safe(d)), fromSyx: (msgs) => itemsOf(msgs)[0]?.data ?? null,
  actions: [{ label: 'Init', title: 'Ramp waves without modulation, into the edit buffer', run: (api) => { const d = D.initProgram(); api.setData(d); api.send(whole(d, api.ctx)); } }, putBack],
  slots: {
    label: 'Programs', banks: BANKS, count: (b) => (b === 2 ? 128 : 64), slotLabel: (b, i) => shown(number(b, i)), names: (b) => (b ? D.PRESETS.slice(number(b, 0) - D.FIRST_ROM) : null), needs: 'reply', recallNeeds: 'pc', storeNeeds: 'reply', namesOnOpen: false,
    note: (b) => (b ? (fw.tables() ? 'Read from your firmware.' : b === 1 ? `The ${NAME} does not send these presets. "Load from firmware…" can show them.` : `The ${NAME} sends 128 to 191. "Load from firmware…" can show the others.`) : 'The unit keeps no names. Read names shows which programs are presets.'),
    writable: (b) => b === 0, cannotRead: (b, i) => { const n = number(b, i); return n < D.USER || fw.tables() || (n >= 128 && n < 192) ? null : `The ${NAME} does not send this preset. Use "Load from firmware…".`; },
    recall: (b, i, ctx) => D.select(ch(ctx), number(b, i)), fetch: ({ g }, b, i) => readAny(g, number(b, i)), name: (d) => D.presetName(d) || OWN,
    namesSwitch: true, // (it sends a program of the bank that is selected)
    scanBank: ({ g }, _b, onName) => readBank(g, (n, d) => onName(n, D.presetName(d) || OWN)),
    store: (b, i, ctx, d) => (b ? [] : storeOf(ch(ctx), i, d)), stored: async ({ g }, _b, i, d) => same(await readUser(g, i), D.safe(d)),
  },
  generator: {}, toCommon, fromCommon,
};

// ------------------------------------------------------------------ files and dumps
function itemsOf(msgs) { return msgs.flatMap((raw, k) => { const m = D.parse(raw); return m?.kind === 'program' ? [{ key: `p${k}`, label: `Program ${shown(m.n)}`, name: D.presetName(m.data), object: 'program', data: m.data, msgs: [raw] }] : []; }); }
const fullDump = Array.from({ length: D.USER }, (_, n) => ({ entry: 'Programs', group: 'Programs', label: `Program ${shown(n)}`, bytes: (ctx) => [...D.select(ch(ctx), 0), D.askProgram(ch(ctx), n)], expect: 1, timeout: 2500, quiet: 200, retry: 1, seconds: 0.25, accept: (raw) => { const m = D.parse(raw); return m?.kind === 'program' && m.n === n; } }));
const TEXT = { program: (m) => `user program ${shown(m.n)}`, ask: (m) => (m.n === D.ALL ? 'request for all user programs' : `request for user program ${shown(m.n)}`), value: (m) => `value ${m.n} = ${m.data}`, save: () => 'store the edit buffer in the program selected', init: () => 'a new sound in the edit buffer' };
const DANGER = `the ${NAME} starts again on it and can lose its user programs`;
const def = {
  simulate, coverage: `Edits every value of a program, live. Reads and stores the 64 user programs, plays all 256, and shows the presets: 128 to 191 from the unit, all 192 from a copy of its EPROM. The settings of its panel cannot be reached over MIDI. Checked with its own OS 1.00 in an emulator, not yet on hardware.`,
  sysex: { manufacturer: [0, 0, 0x1b], deviceIdDefault: 0 }, deviceId: false,
  gapAfter: (b) => { const k = D.parse(b)?.kind; return k === 'program' ? 30 : (b[0] & 0xf0) === 0xc0 ? 20 : 0; },
  link: () => ({ key: 'din', label: 'MIDI', can: ['sysex', 'cc', 'pc', 'notes', 'reply'], note: 'Everything works here. Reading needs a cable from its MIDI OUT.' }),
  unitSetup: [
    { name: 'MIDI channel', value: 'the one you choose above', where: 'CHANNEL button, on the unit', need: 'everything in this editor.' },
    { name: 'Mode', value: 'POLY', where: 'MODE SELECT button, on the unit', need: 'hearing your changes.', more: 'In the MULTI modes a change is taken, but not heard.' },
    { name: 'Control Change 27', value: 'never send it', where: 'Your keyboard, controller or sequencer', need: 'keeping your user programs.', more: 'OS 1.00 starts again when it gets Control Change 27 on its channel, and puts the 64 factory programs back.' },
  ],
  midiNotes: [
    'A program: F0 00 00 1B 02 09 ch 01 nn F7 asks for user program nn (0 to 63, 7F: all), 00 nn with 660 nibbles answers. Sent back, it is stored at once.',
    'One value: F0 00 00 1B 02 09 ch 08 pp pp vv vv F7, the place in the program as two 7-bit numbers, the value as two nibbles.',
    'CC 32 (0 or 1) and a program change select one of the 256 programs. Store and ask only after a program of bank 0: in bank 1 a store is lost.',
    'Never send Control Change 27 to it: OS 1.00 starts again and puts the 64 factory programs back.',
  ],
  isOwn: D.isOwn, describe: (raw) => { const m = D.parse(raw); return m ? `${NAME} ${TEXT[m.kind](m)}` : D.isOwn(raw) ? `${NAME} message` : null; },
  recognise: (raw) => D.parse(raw)?.kind === 'program', isRequest: (raw) => D.parse(raw)?.kind === 'ask',
  neverCC: [27],
  skipOnSend: (raw) => {
    if ((raw[0] & 0xf0) === 0xb0 && raw[1] === 27) return DANGER; if (raw[0] !== 0xf0) return null;
    const m = D.parse(raw); if (!m) return D.isOwn(raw) ? `not a message that the ${NAME} knows` : `not a message of the ${NAME}`;
    if (m.kind === 'save') return 'it stores whatever the unit plays'; return (m.kind === 'program' && !D.isSafe(m.data)) || (m.kind === 'value' && !D.safeValue(m)) ? DANGER : null;
  },
  prefer: (msgs) => (msgs.some((m) => D.isOwn(m)) ? 2 : 0.5), deviceIds: ['peavey-spectrumsynth'], libraryItems: itemsOf, sendItems: true, beforeWrite, afterSend, objects: [program], fullDump,
  requests: [{ label: 'All 64 user programs', bytes: (ctx) => [...D.select(ch(ctx), 0), D.askProgram(ch(ctx), D.ALL)], needs: 'reply' }],
};
withFirmware(def, fw, ['program']);
export default def;
export const _test = { D, fw, same, storeOf, storesOf, beforeWrite, afterSend, putBack, saveAll, readUser, readAny, whole, itemsOf };
