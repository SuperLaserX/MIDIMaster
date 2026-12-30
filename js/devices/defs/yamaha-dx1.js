// Yamaha DX1 (1983): two DX7 tone generators with weighted keys that sense pressure one by one. From its owner's manual and what the DX5's own program
// says of the format they share: the 94-byte performance, its packed memories, and bytes 17 to 25 of each channel, which only the DX1 uses.
// No program of the DX1 was read. docs/devices/yamaha-dx1.md
import { buildDX, waitForMessage, isBankBulk, isVoiceBulk, BANK_KEY } from './yamaha-dx.js';
import { bulk, parseBulk } from './yamaha-dx-sysex.js';
import { DX7_FW, DX7_LABELS, DX7_HELP } from './yamaha-dx7.js';
import { _test as DX5 } from './yamaha-dx5.js';
import { fn94Params, FN_SIZE, FMEM_KEY, isFmemBulk, fmemItems, fmemSlots, packFn94 } from './yamaha-dx-fn94.js';
import { LCD_A00, byteName, charRange } from '../generic/namefield.js';

const isPerf = (raw) => { const b = parseBulk(raw); return !!(b?.ok && b.format === 1 && b.data.length === FN_SIZE); };
const perfName = (d) => String.fromCharCode(...d.subarray(64, 94)).replace(/[^\x20-\x7e]/g, ' ').trim();
const ASSIGN = { P: 'pitch', A: 'amplitude', E: 'EG bias' };
// label, group, help (the manual's own words for the functions F1 to F11)
const NAMES = {
  Voice: ['Voice', 'Voice'], Source: ['Source select', 'Voice', '0: the keyboard. 1 to 16: the MIDI channel that plays this channel'], 'Ply/Mon': ['Poly / mono', 'Voice'], 'Key sft': ['Key shift', 'Voice', 'In semitones'],
  'PB rng': ['Bend range', 'Pitch bend'], 'PB stp': ['Bend step', 'Pitch bend', '0: smooth'], 'P time': ['Time', 'Portamento'], 'PG sw': ['Portamento / glissando', 'Portamento'], 'P mode': ['Mode', 'Portamento', 'The choices follow poly or mono'], 'Por P&K': ['Pedal', 'Portamento', 'The portamento pedal acts on this channel'],
  Att: ['Output level', 'Output', '7 is the loudest'], 'P out': ['Program output', 'Output', 'This channel goes to the program output'], 'Sus pdl': ['Sustain pedal', 'Output', 'The pedal acts on this channel'],
  'Key assign': ['Key assign', 'Channels A and B'], 'Single channel': ['Single channel', 'Channels A and B', 'The channel that plays in single mode'], Detune: ['Detune', 'Channels A and B', 'Between A and B in dual mode'], Split: ['Split point', 'Channels A and B'],
};
const CONTROLS = { Mod: 'Modulation wheel', 'Ft.': 'Foot controller', Aft: 'After touch', 'Br.': 'Breath controller' };
const KEYS = [['Total sensitivity', 15, '0: off. The operator depths must be above 0 too'], ...[1, 2, 3, 4, 5, 6].map((n) => [`Operator ${n} depth`, 15, '0: off']), ['Decay rate', 99, 'After the pressure ends, the key still held. 99: at once'], ['Release rate', 99, 'After the key is released. 99: at once']];
export function perfParams() {
  return fn94Params().map((p) => {
    const half = p.offset < 60 ? (p.offset < 30 ? 'A' : 'B') : 'common', o = p.offset % 30;
    if (p.offset >= 64) return { ...p, section: half };
    if (p.offset < 60 && o >= 17 && o <= 25) { const [label, max, help] = KEYS[o - 17]; const { readOnly, ...q } = p; return { ...q, label, max, help, group: 'Key individual after touch', section: half }; }
    const c = /^(Mod|Ft\.|Aft|Br\.)(?: EAP ([EAP]))?$/.exec(p.label);
    if (c) return { ...p, label: c[2] ? `To ${ASSIGN[c[2]]}` : 'Sensitivity', help: undefined, group: CONTROLS[c[1]], section: half };
    const [label, group, help] = NAMES[p.label];
    return { ...p, label, group, help, section: half };
  });
}
export const initPerf = () => { const d = DX5.initPerf(); for (const s of [0, 30]) { d[s + 24] = 99; d[s + 25] = 99; } return d; };
const toCommon = (d) => { const c = DX5.perfToCommon(d); return { ...c, extra: { ...c.extra, model: 'DX1' } }; };
const fromCommon = (c) => { const r = DX5.perfFromCommon(c); return { ...r, report: { ...r.report, dropped: (r.report.dropped || []).map((t) => t.replace(/DX5/g, 'DX1')) } }; };

const DUMP = 'On the DX1: FUNCTION 15, TRANSMIT DATA,';
/** An action that waits for a dump the DX1 starts. */
const wait = (label, what, job, match, key) => ({ label, title: `Waits for the DX1 to send ${what}. Start it there`, run: async (api) => {
  const { g } = api;
  g.setBusy?.(1, `Waiting for the DX1: ${job}, YES`); api.toast(`${DUMP} ${job}, then YES.`, 'info', 12000);
  try { const raw = await waitForMessage(g, match, 90000); g.objectData[key] = Uint8Array.from(parseBulk(raw).data); g.loadedKeys?.add(key); } finally { g.setBusy?.(0); }
  api.toast(`Received ${what} from the DX1`, 'good', 2000); api.setData(Uint8Array.from(api.data));
} });

const def = buildDX({
  id: 'yamaha-dx1', name: 'DX1', fw: DX7_FW, labels: DX7_LABELS, help: DX7_HELP, requests: false, deviceIds: ['yamaha-dx7', 'yamaha-tx7', 'yamaha-dx5', 'yamaha-tx816'], functionParams: null, formats: [1, 2],
  bankNote: 'PROTECT MEMORY WRITE must be off. The DX1 puts them into the memory of channel A or B.',
  unitSetup: [
    { name: 'MIDI SWITCH', value: 'ON', where: 'FUNCTION 15, job 1', need: 'everything.', required: true },
    { name: 'System exclu. communication', value: 'ON', where: 'FUNCTION 15, SET STATUS, sub-job 3', need: 'everything.', required: true },
    { name: 'OMNI mode', value: 'ON for A and B', where: 'FUNCTION 15, SET STATUS, sub-job 4', need: 'sending.', more: 'Without it, the DX1 listens only on the channel of SOURCE SELECT, and each performance has its own. The DX1 always sends on channel 1.' },
    { name: 'PROTECT MEMORY WRITE', value: 'OFF', where: 'FUNCTION 14', need: 'sending the 32 voices or the 64 performances.' },
  ],
  coverage: 'Edits the DX1\'s voices and performances, with the after touch of single keys. The DX1 cannot be asked for its data: it sends what you call up or transmit on it. Built from its owner\'s manual and the format it shares with the DX5, not checked on a DX1.',
  notes: { voice: 'To get a voice, hold YES on the DX1 and press its memory button. Each change here goes to the DX1 as you make it.' },
  midiNotes: ['The DX1 sends on channel 1. It receives on the channel of SOURCE SELECT, or on every channel in OMNI mode.', 'Program change selects a voice or a performance: FUNCTION 15, sub-job 5.', 'In STORE mode the DX1 takes no data.'],
  recognise: () => false, prefer: (msgs) => (msgs.some(isPerf) ? 0.7 : 0.6),
  libraryItem: (m, k) => {
    if (isPerf(m)) { const d = Uint8Array.from(parseBulk(m).data); return [{ key: `p${k}`, label: `Performance "${perfName(d)}"`, name: perfName(d), object: 'performance', data: d, msgs: [m] }]; }
    return isFmemBulk(m) ? fmemItems(parseBulk(m), k, { name: perfName, build: (c, d) => bulk(c, 1, d) }) : null;
  },
  simulateRequest: () => [], simulateBulk: (unit, b) => { if (b?.ok && b.format === 1) unit.perf = Uint8Array.from(b.data); if (b?.ok && b.format === 2) unit.fmem = Uint8Array.from(b.data); return []; },
  extend(d1, { ch }) {
    const v = d1.objects.find((o) => o.key === 'voice');
    v.actions = v.actions.map((a) => (/^Get 32/.test(a.label) ? wait('Get 32 voices', '32 voices', 'DUMP ALL VOICE IN BANK A or B', isBankBulk, BANK_KEY) : a));
    v.sendAll = { ...v.sendAll, memory: false }; // the voice edit buffer, as the manual says
    const note0 = v.slots.note;
    v.slots.note = (b, c) => note0(b, c).replace('MIDI TRANSMIT', 'TRANSMIT DATA');
    const send = (d, c) => bulk(ch(c), 1, d);
    const slots = fmemSlots({ label: 'Performance memories', count: 64, name: (d) => perfName(d) });
    d1.objects.push({
      key: 'performance', page: 'Performance', icon: '▦', label: 'Performance', size: FN_SIZE, init: initPerf, params: perfParams(), cols: 3, name: perfName,
      sections: [{ key: 'common', label: 'Performance' }, { key: 'A', label: 'Channel A' }, { key: 'B', label: 'Channel B' }],
      nameField: { ...byteName({ at: 64, length: 30, map: LCD_A00 }), section: 'common', chars: charRange(32, 127, LCD_A00), keys: Array.from({ length: 30 }, (_, i) => `p${64 + i}`), help: 'ASCII as the LCD shows it', send: (d, c) => send(d, c) },
      setName: (d, n) => { for (let i = 0; i < 30; i++) d[64 + i] = Math.max(32, Math.min(126, String(n ?? '').charCodeAt(i) || 32)); return d; },
      note: 'To get a performance, hold YES on the DX1 and press its memory button. A change here sends the whole performance.',
      receive: (raw, d, ctx) => {
        if (isPerf(raw)) return Uint8Array.from(parseBulk(raw).data);
        if (!isFmemBulk(raw) || !ctx?.data) return null;
        ctx.data[FMEM_KEY] = Uint8Array.from(parseBulk(raw).data); ctx.loaded?.add?.(FMEM_KEY); return Uint8Array.from(d);
      },
      sendParam: (_p, _v, d, c) => send(d, c), sendAll: { label: 'Send', title: 'Send the performance to the DX1. It plays, and is not stored', memory: false, build: send },
      toSyx: send, fromSyx: (msgs) => { const m = msgs.find(isPerf); return m ? Uint8Array.from(parseBulk(m).data) : null; },
      actions: [{ label: 'Init', title: 'A plain performance (not sent until you change something or press Send)', run: (api) => api.setData(initPerf()) }, wait('Get 64 performances', '64 performances', 'DUMP ALL PERFORMANCE', isFmemBulk, FMEM_KEY)],
      multi: {
        page: 'MIDI channels', label: 'Channels', count: 2, section: (i) => (i ? 'B' : 'A'), partLabel: (i) => (i ? 'Channel B' : 'Channel A'),
        columns: [{ label: 'Voice', params: ['Voice'], role: 'patch' }, { label: 'Source', params: ['Source select'], role: 'channel' }, { label: 'Key shift', params: ['Key shift'] }, { label: 'Output level', params: ['Output level'] }],
        on: (i, d) => d[60] > 0 || (d[61] ? 1 : 0) === i, channels: Array.from({ length: 16 }, (_, c) => [c + 1, `${c + 1} (MIDI)`]), note: 'Source 0 plays a channel from the DX1\'s keyboard. In single mode only the single channel plays.',
      },
      slots: { ...slots, scannable: () => false, note: (_b, ctx) => (ctx?.data?.[FMEM_KEY] ? 'Names and Edit come from the editor\'s copy of the 64 memories. Store puts the performance into its memory and sends all 64.' : 'No memories yet: use Get 64 performances.'),
        fetch: async (api, b, i) => { if (!api.ctx?.data?.[FMEM_KEY]) throw new Error('No memories yet: use Get 64 performances.'); return slots.fetch(api, b, i); } },
      toCommon, fromCommon,
    });
  },
});
def.panelDump = { text: `${DUMP} send bank A, bank B and all performances`, quiet: 4000, expect: 3 };
export const _test = { isPerf, isVoiceBulk, packFn94, perfName };
export default { ...def, fromDocs: true, deviceId: false, identity: false };
