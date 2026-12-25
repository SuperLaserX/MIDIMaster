// Roland MS-1 (1995), OS 1.12: a phrase sampler with 16 pads in its memory and 24 on a memory card. Read from its own OS (H8/300H; its
// update file, without the 16 KB of the boot block) and run in an emulator (tools/roland/ms1); no unit was connected.
// docs/devices/roland-ms1.md. The manual names only the bulk dump; the rest was found in the OS.
//
//   F0 41 10 75 cmd aa aa aa aa data sum F7      sum: 0 with the address and data, 7 bits
//   bulk dump     addresses 6000-7FFF and 20000-7FFFF (4 x 7 bits), 7 bytes in 8; only while the unit shows its page for it
//   remote mode   any message to 7F 7F 7F 7F starts it; it lasts until the unit is switched off, and its panel, MIDI notes and bulk dump
//                 do not work in it. Then 7F gg hh ll with command 11 asks and 12 sets
//     00 00 00 version   00 03 00 pitch, 01 grade, 02 hold   00 04 00 all of it, with the card   00 01 0D save (0) or load (1) a BUF
//     01-28 pad: 00 01 play (velocity, 0 stops), 02 stereo, 03 volume, 04 trigger, 05 loop, 0A start, 0E loop point, 12 end, 10 00 all of it
//     30: 00 pp record (0) or stop (1), 02 pp truncate   31: 00 00 gain, 01 MIC, 02 stereo, 03 Man/Auto, 04 monitor, 10 all   32 00 01 keep the settings
//
// Never sent (they erase, or stop the unit): 00 00 01 initialize all, 00 01 0C format the card, 30 01 delete (a pad number above 41 hangs
// the OS), the self test, and start, loop point and end of a card pad (the OS counts them with a left-over value and may not come back).
import { waveCard } from './akai-sampler-common.js';
import * as D from './roland-ms1-data.js';
import { samplesPage, memoryOfPage, stateOf } from './roland-ms1-page.js';

const { range, PADS } = D, N = 'MS-1', PAD = 171, UNIT = 51, cur = { pad: 0 };
const v28 = (d, o) => (d[o] << 21) | (d[o + 1] << 14) | (d[o + 2] << 7) | d[o + 3], put28 = (d, o, v) => { for (let i = 0; i < 4; i++) d[o + i] = (v >> (21 - 7 * i)) & 127; }, seven = (v) => [(v >> 21) & 127, (v >> 14) & 127, (v >> 7) & 127, v & 127];
const list = (l) => l.map((t, i) => [i, t]), onCard = () => cur.pad >= 16, AT = { length: 5, start: 9, loopAt: 13, end: 17 }, LEAST = 64; // (the unit keeps 1,024 samples between start and end)

// ------------------------------------------------------------------ what the pages hold
const fact = (group, key, label, get, help) => ({ group, key, label, offset: 0, size: 1, readOnly: true, get: () => 0, set: () => {}, options: [[0, '']], dynamic: (d) => ({ options: [[0, get(d)]] }), ...(help ? { help } : {}) });
const samples = (v) => (16 * v).toLocaleString('en');
const place = (key, label, help) => ({ group: 'Points', key, label, offset: AT[key], size: 1, min: 0, max: 0x7ffffff, input: 'number', get: (d) => 16 * v28(d, AT[key]), set: (d, v) => {
  const x = Math.round(Math.max(0, v) / 16), n = v28(d, AT.length), start = v28(d, AT.start), end = v28(d, AT.end); put28(d, AT[key], key === 'end' ? Math.min(n, Math.max(start + LEAST, x)) : Math.max(0, Math.min(end - LEAST, x)));
}, bytes: [AT[key], 4], help, dynamic: (d) => ({ hidden: onCard() || !d[0] || v28(d, AT.length) <= LEAST }) });
const placeShown = (key, label) => ({ ...fact('Points', `${key}Shown`, label, (d) => samples(v28(d, AT[key]))), dynamic: (d) => ({ hidden: !!d[0] && !onCard() && v28(d, AT.length) > LEAST, options: [[0, d[0] ? samples(v28(d, AT[key])) : '-']] }) });
const PAD_PARAMS = [
  fact('Sample', 'there', 'Sample', (d) => (d[0] ? 'Yes' : 'Empty')), fact('Sample', 'stereo', 'Channels', (d) => (d[0] ? (d[1] ? 'STEREO' : 'MONO') : '-')), fact('Sample', 'size', 'Length in samples', (d) => (d[0] ? samples(v28(d, AT.length)) : '-')),
  { group: 'Pad', key: 'volume', label: 'SampVolume', offset: 2, min: 0, max: 127, at: 3 },
  { group: 'Pad', key: 'trigger', label: 'Gate/Trig', offset: 3, options: list(D.TRIGGERS), at: 4, help: 'GATE plays while the pad is held. TRIG starts and stops with each hit. DRUM plays to the end' },
  { group: 'Pad', key: 'loop', label: 'Loop', offset: 4, options: list(D.LOOPS), at: 5, help: 'S-E repeats from the start point, L-E from the loop point' },
  place('start', 'StartP', 'In steps of 16 samples'), place('loopAt', 'Loop P', 'Used with Loop L-E'), place('end', 'End P', 'At least 1,024 samples after the start point'), placeShown('start', 'StartP'), placeShown('loopAt', 'Loop P'), placeShown('end', 'End P'),
];
const LINE = { start: 0x0a, loopAt: 0x0e, end: 0x12 };
// the page Unit: 0-3 pitch, grade, 2 hold; 4-8 gain, MIC, stereo, Man/Auto, monitor; 10-13 memory left; 14 card, 15 formatted, 16 BUFs, 17-36 used; 40-43 size, 44-47 free
const LEFT = 10, CARD = 14, SIZE = 40, FREE = 44, seconds = (d, o) => { const n = 16 * v28(d, o); return `${samples(v28(d, o))} samples, ${(n / D.rateOf(d[1], d[0])).toFixed(1)} s`; };
const UNIT_PARAMS = [
  { group: 'Sound', key: 'grade', label: 'Grade', offset: 1, options: list(D.GRADES), set1: [0, 3, 1], help: 'The sampling rate, for recording and for every pad. Another grade plays the samples there at another speed' },
  { group: 'Sound', key: 'pitch', label: 'Pitch', offset: 0, min: D.PITCH[0], max: D.PITCH[1], format: D.pitchText, set1: [0, 3, 0], help: 'For every pad' },
  { group: 'Sound', key: 'hold', label: 'HOLD', offset: 2, options: [[0, 'OFF'], [1, 'ON']], set1: [0, 3, 2], help: 'The unit does not tell its state: this shows what was sent last' },
  { group: 'Sampling', key: 'gain', label: 'Gain', offset: 4, min: 0, max: 15, format: (v) => String(v + 1), set1: [0x31, 0, 0] }, { group: 'Sampling', key: 'mic', label: 'In', offset: 5, options: [[0, 'LINE'], [1, 'MIC']], set1: [0x31, 0, 1] }, { group: 'Sampling', key: 'stereo', label: 'Channels', offset: 6, options: [[0, 'MONO'], [1, 'STEREO']], set1: [0x31, 0, 2] },
  { group: 'Sampling', key: 'auto', label: 'Man/Auto', offset: 7, options: list(D.AUTO), set1: [0x31, 0, 3], help: 'MANU starts at once. AT_L1 to AT_L8 wait for a sound of that level' }, { group: 'Sampling', key: 'monitor', label: 'Monitor', offset: 8, options: [[0, 'OFF'], [1, 'ON']], set1: [0x31, 0, 4], help: 'The input can be heard. Not in the manual' },
  fact('Memory', 'left', 'Free', (d) => seconds(d, LEFT), 'With the channels and the grade set here'),
  fact('Memory card', 'card', 'Card', (d) => (!d[CARD] ? 'No card' : d[CARD + 1] ? 'Ready' : 'Not formatted')), fact('Memory card', 'cardFree', 'Free', (d) => (d[CARD + 1] ? seconds(d, FREE) : '-')), fact('Memory card', 'cardSize', 'Room for samples', (d) => (d[CARD + 1] ? seconds(d, SIZE) : '-')),
  fact('Memory card', 'bufs', 'BUFs in use', (d) => { const n = d[CARD + 2], u = range(n, (i) => i + 1).filter((i) => d[CARD + 2 + i]); return d[CARD + 1] ? `${u.length ? u.join(', ') : 'none'} of ${n}` : '-'; }),
];
// the page Settings: the first 350h bytes of a memory file
const at = (group, offset, key, label, more) => ({ group, key, label, offset, ...more }), bits = (offset, mask, shift = 0) => ({ get: (d) => (d[offset] & mask) >> shift, set: (d, v) => { d[offset] = (d[offset] & ~mask) | ((v << shift) & mask); }, bytes: [offset, 1] });
const NOTES = [[128, 'None'], ...range(128, (n) => [n, `${['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][n % 12]}${Math.floor(n / 12) - 1}`])], OFFON = [[0, 'OFF'], [1, 'ON']];
const SETTING_PARAMS = [
  at('System', 0x10, 'contrast', 'LCD Contrast', { min: 0, max: 7, format: (v) => String(v + 1) }), at('System', 0x19, 'fsw', 'F-Sw', { options: [[0, 'SAMPLING'], [1, 'SEQUENCE'], ...PADS.map((p, i) => [i + 2, `SOUND ${p}`])], help: 'What a foot switch does' }), at('System', 0x1a, 'fswType', 'F-Sw Sel.', { options: [[0, 'DP-2'], [1, 'GPI']] }),
  at('System', 0x16, 'channel', 'MIDI Ch', { options: [...range(16, (i) => [i, String(i + 1)]), [16, 'OFF']] }), at('System', 0x1b, 'local', 'MIDI Local', { options: [[0, 'ON'], [1, 'OFF']], ...bits(0x1b, 1) }),
  at('Sound', 0x13, 'grade', 'Grade', { options: list(D.GRADES), help: 'The rate of every sample. Set it before you add WAV files' }), at('Sound', 0x14, 'pitch', 'Pitch', { min: D.PITCH[0], max: D.PITCH[1], format: D.pitchText }),
  at('Sampling', 0x11, 'gain', 'Gain', { min: 0, max: 15, format: (v) => String(v + 1) }), at('Sampling', 0x12, 'mic', 'In', { options: [[0, 'LINE'], [1, 'MIC']], ...bits(0x12, 0x80, 7) }), at('Sampling', 0x12, 'stereo', 'Channels', { options: [[0, 'MONO'], [1, 'STEREO']], ...bits(0x12, 4, 2) }), at('Sampling', 0x15, 'auto', 'Man/Auto', { options: list(D.AUTO) }), at('Sampling', 0x12, 'loop', 'Default loop', { options: list(D.LOOPS), ...bits(0x12, 3), help: 'The loop of new samples' }),
  ...['Bank A', 'Bank B', 'Sequence 1', 'Sequence 2', 'Sequence 3', 'Sequence 4'].map((t, i) => at('Protect', 0x17, `protect${i}`, t, { options: OFFON, ...bits(0x17, i < 2 ? 1 << i : 4 << i, i < 2 ? i : i + 2) })),
  ...PADS.map((p, i) => at('MIDI notes', 0x2d0, `note${i}`, p, { options: NOTES, control: 'list', get: (d) => { const n = d.subarray(0x2d0, 0x350).indexOf(i); return n < 0 ? 128 : n; }, set: (d, v) => { for (let n = 0; n < 128; n++) if (d[0x2d0 + n] === i) d[0x2d0 + n] = 255; if (v < 128) d[0x2d0 + v] = i; }, bytes: [0x2d0, 128] })),
];

// ------------------------------------------------------------------ reading
async function askUnit(api, m, address) {
  const { client } = api.g; let got = null; const mine = (_x, raw) => { const r = D.parse(raw); if (!r || r.cmd !== 0x12 || r.address.join() !== [0x7f, ...address].join()) return false; got = r.data; return true; };
  try { await client.request(m, { collect: mine, complete: () => !!got, quiet: 1500, timeout: 2000 }); } catch (e) { if (e?.cancelled) throw e; }
  const st = stateOf(api.g); if (got) { if (!st.remote) { st.remote = true; api.g.emit?.('badge', 'pad'); } return got; }
  st.remote = false; throw new Error(`The ${N} does not answer. It answers only in its remote mode: start it on the Unit page.`);
}
async function readPad(api, i = cur.pad) { const d = await askUnit(api, D.ask(i + 1, 0x10, 0), [i + 1, 0x10, 0]); if (d.length !== PAD) throw new Error(`The answer of the ${N} was not complete.`); stateOf(api.g).pad = { i, there: !!d[0] }; return d; }
async function readUnit(api) {
  const a = await askUnit(api, D.ask(0, 4, 0), [0, 4, 0]), s = await askUnit(api, D.ask(0x31, 0, 0x10), [0x31, 0, 0x10]); if (a.length < 39 || s.length < 5) throw new Error(`The answer of the ${N} was not complete.`); const d = new Uint8Array(UNIT);
  d[0] = a[37]; d[1] = a[38]; d[2] = stateOf(api.g).hold ? 1 : 0; d.set(s.subarray(0, 5), 4); d.set(a.subarray(33, 37), LEFT); d.set(a.subarray(2, 25), CARD); d.set(a.subarray(25, 33), SIZE); return d;
}
const send = async (api, ...msgs) => { for (const m of msgs) await api.send([m]); return true; };
const fresh = async (api) => { const d = await readPad(api); api.setData?.(d); return d; };
const remoteText = `Remote mode lets this editor play and edit the pads. In it, the panel of the ${N}, MIDI notes and the bulk dump do not work. Only switching the unit off ends it. Settings changed with Keep settings stay.`;
const start = { label: 'Start remote mode', title: 'The unit answers this editor only in its remote mode', sends: true, run: async (api) => {
  if (!(await api.confirm('Start remote mode', remoteText, 'Start'))) return false; await api.send([D.enterRemote()]); const d = await readUnit(api); api.setData?.(d); api.toast?.('Remote mode is on. Switch the unit off and on to end it.', 'good', 8000); return true;
} };
const keepSettings = { label: 'Keep settings', title: 'Writes the pad settings and the settings of the unit to its memory. Without it they are lost when the unit is switched off', sends: true, run: async (api) => { await askUnit(api, D.ask(0, 0, 0), [0, 0, 0]); await send(api, D.set(0x32, 0, 1, 0)); await again(api, 500); api.toast?.(`The ${N} keeps the settings now.`, 'good'); return true; } };

const pad = {
  key: 'pad', page: 'Pad', icon: '▦', label: 'Pad', size: PAD, init: () => { const d = new Uint8Array(PAD); d[2] = 100; return d; }, params: PAD_PARAMS, cols: 3, name: () => PADS[cur.pad], mainlib: false, generator: false, fetchOnOpen: false,
  target: { label: 'Pad', title: 'The pad edited here. Banks A and B are in the unit, C to E on the card', options: () => list(PADS), value: () => cur.pad, set: (v) => { cur.pad = Number(v); } },
  fetch: (api) => readPad(api),
  warning: (ctx) => { const st = ctx ? stateOf(ctx) : null; return st && !st.remote ? 'Remote mode is not on, or this pad was not read yet. Start it on the Unit page. The Samples page works without it.' : st?.pad?.i !== undefined && st.pad.i !== cur.pad ? `Pad ${PADS[cur.pad]} was not read yet, so changes stay in the editor.` : null; },
  note: 'Changes are heard at once. Keep settings writes them to the unit. The points of a card pad are shown only: set them on the unit, or in a card image on the Samples page.',
  sendParam: (p, _v, d, ctx) => {
    const st = ctx ? stateOf(ctx) : null; if (!d[0] || (st?.pad && (st.pad.i !== cur.pad || !st.pad.there))) return []; const g = cur.pad + 1;
    if (LINE[p.key]) return onCard() ? [] : [D.set(g, 0, LINE[p.key], ...d.slice(AT[p.key], AT[p.key] + 4))]; return p.at ? [D.set(g, 0, p.at, d[p.offset])] : [];
  },
  groupInfo: { Points: { wide: true, envelope: false, draw: ({ data: d }) => {
    if (!d[0]) { const e = document.createElement('p'); e.className = 'muted'; e.textContent = 'No sample on this pad.'; return e; }
    return outline(d, v28(d, AT.length) || 1);
  } } },
  actions: [
    { label: 'Play', title: 'Plays the pad', sends: true, run: async (api) => send(api, D.set(cur.pad + 1, 0, 1, 100)) }, { label: 'Stop', title: 'Stops the pad', sends: true, run: async (api) => send(api, D.set(cur.pad + 1, 0, 1, 0)) },
    { label: 'Record', title: 'Samples the input to this pad, which must be empty', sends: true, run: async (api) => {
      const d = await fresh(api), name = PADS[cur.pad]; if (d[0]) { api.toast(`Pad ${name} is not empty.`, 'warn'); return false; } if (!(await api.confirm(`Record to pad ${name}`, 'Sampling starts now, or with the first sound when Man/Auto is set to AT_L1 to AT_L8. Then select Stop recording.', 'Record'))) return false; stateOf(api.g).recording = cur.pad; return send(api, D.set(0x30, 0, cur.pad, 0));
    } },
    { label: 'Stop recording', title: 'Ends the sampling', sends: true, run: async (api) => { const i = stateOf(api.g).recording ?? cur.pad; await send(api, D.set(0x30, 0, i, 1)); stateOf(api.g).recording = null; await again(api, 1000); await fresh(api); return true; } },
    { label: 'Truncate', title: 'Removes the sound before the start point and after the end point', sends: true, run: async (api) => { const d = await fresh(api), name = PADS[cur.pad]; if (!d[0]) { api.toast(`Pad ${name} is empty.`, 'warn'); return false; } if (!(await api.confirm(`Truncate pad ${name}`, 'The unit removes the sound before the start point (or the loop point, when it is first) and after the end point, also when the bank is protected. This cannot be undone.', 'Truncate'))) return false; await send(api, D.set(0x30, 2, cur.pad, 0)); await again(api, 8000); await fresh(api); return true; } }, keepSettings,
  ],
};
/** While the unit writes to its flash or the card it hears nothing: asks until it answers again. */
async function again(api, first, most = 60000) {
  if (api.g.demo) return; const end = performance.now() + most; await new Promise((r) => setTimeout(r, first));
  for (;;) { try { await askUnit(api, D.ask(0, 0, 0), [0, 0, 0]); return; } catch (e) { if (e?.cancelled || performance.now() > end) throw new Error(`The ${N} does not answer any more. Look at its display.`); } }
}
/** The 150 levels the unit draws its own picture from, with the points. */
function outline(d, n) {
  const words = 1500, w = new Uint8Array(2 * words); for (let i = 0; i < words; i++) { const a = d[21 + Math.floor(i / 10)], v = 2048 + Math.round((i % 2 ? 1 : -1) * Math.min(127, a) * 16); w[2 * i] = v & 255; w[2 * i + 1] = v >> 8; }
  return waveCard(w, words, [['start', 'Start'], ...(d[4] === 2 ? [['loopAt', 'Loop']] : []), ['end', 'End']].map(([k, t]) => [Math.round((v28(d, AT[k]) / n) * (words - 1)), t]));
}

const bufList = (d, used) => range(d[CARD + 2], (i) => i).filter((i) => used === null || !!d[CARD + 3 + i] === used);
const unit = {
  key: 'unit', page: 'Unit', icon: '⚙', label: 'Unit', size: UNIT, init: () => Uint8Array.from({ length: UNIT }, (_, i) => ({ 0: 0x40, 1: 2, 4: 5 }[i] ?? 0)), params: UNIT_PARAMS, cols: 3, name: () => '', mainlib: false, generator: false, fetchOnOpen: false, fetch: (api) => readUnit(api),
  warning: (ctx) => (ctx && !stateOf(ctx).remote ? 'Remote mode is not on, or this page was not read yet, so changes stay in the editor.' : null), note: 'Changes are heard at once. Keep settings writes them to the unit.',
  sendParam: (p, v, _d, ctx) => { if (!p.set1 || (ctx && !stateOf(ctx).remote)) return []; if (p.key === 'hold' && ctx) stateOf(ctx).hold = !!v; return [D.set(...p.set1, v)]; },
  actions: [start, keepSettings,
    { label: 'Save to BUF', title: 'Copies the internal memory to a BUF of the card', sends: true, run: async (api) => {
      const d = await readUnit(api); api.setData?.(d); if (!d[CARD + 1]) { api.toast('There is no formatted card in the unit.', 'warn'); return false; } const l = bufList(d, null); if (!l.length) { api.toast('This card has no BUF.', 'warn'); return false; }
      const f = await api.form('Save to BUF', [{ key: 'n', label: 'BUF', type: 'select', value: String(l.find((i) => !d[CARD + 3 + i]) ?? l[0]), options: l.map((i) => ({ value: String(i), label: `${i + 1}${d[CARD + 3 + i] ? ' (in use)' : ''}` })) }], 'Next'); if (!f) return false; const n = Number(f.n);
      if (!(await api.confirm(`Save to BUF ${n + 1}`, d[CARD + 3 + n] ? `This replaces what is in BUF ${n + 1}.` : `BUF ${n + 1} is empty.`, 'Save'))) return false; await send(api, D.set(0, 1, 0x0d, 0, n + 1)); await again(api, 8000); api.setData?.(await readUnit(api)); return true;
    } },
    { label: 'Load BUF', title: 'Replaces the internal memory with a BUF of the card', sends: true, run: async (api) => {
      const d = await readUnit(api); api.setData?.(d); const l = d[CARD + 1] ? bufList(d, true) : []; if (!l.length) { api.toast('The card has no BUF in use.', 'warn'); return false; } const f = await api.form('Load BUF', [{ key: 'n', label: 'BUF', type: 'select', value: String(l[0]), options: l.map((i) => ({ value: String(i), label: String(i + 1) })) }], 'Next'); if (!f) return false; const n = Number(f.n);
      if (!(await api.confirm(`Load BUF ${n + 1}`, 'This replaces all samples, settings and sequences in the internal memory. The editor has no copy of them. To keep them, save them to an empty BUF first.', 'Replace the memory'))) return false; await send(api, D.set(0, 1, 0x0d, 1, n + 1)); await again(api, 25000); api.setData?.(await readUnit(api)); return true;
    } }],
};
const nameBox = (i, label) => ({ length: 8, label, chars: [...range(95, (c) => String.fromCharCode(32 + c))].join(''), help: 'Letters, digits and signs', get: (d) => String.fromCharCode(...d.subarray(0xa0 + 8 * i, 0xa8 + 8 * i)).trimEnd(), set: (d, t) => { const o = Uint8Array.from(d); o.set([...String(t).slice(0, 8).padEnd(8)].map((c) => c.charCodeAt(0)), 0xa0 + 8 * i); return o; }, send: () => null });
const settings = {
  key: 'settings', page: 'Memory settings', icon: '☰', label: 'Memory settings', size: 0x350, init: () => D.emptyMemory().slice(0, 0x350), params: SETTING_PARAMS, cols: 4, name: () => '', nameField: ['Bank A', 'Bank B', 'Seq. 1', 'Seq. 2', 'Seq. 3', 'Seq. 4'].map((t, i) => nameBox(i, t)), mainlib: false, generator: false, notLive: true, fetchOnOpen: false,
  fetch: async (api) => { const m = memoryOfPage(api.g); if (!m) throw new Error('No memory is open on the Samples page.'); return m.slice(0, 0x350); },
  warning: (ctx) => (ctx && !memoryOfPage(ctx) ? 'No memory is open. Get a bulk dump or open a file on the Samples page.' : null), sendParam: () => [], note: 'These are the settings of the memory open on the Samples page. They go to the unit with that memory, by Send to unit.',
};

// ------------------------------------------------------------------ the definition
const describe = (b) => { const m = D.parse(b); if (!m) return null; if (m.address[0] !== 0x7f) return D.bulkOf(b) ? `${N}: bulk dump` : `${N}: unknown address`; const [, g, h, l] = m.address, k = `${h}.${l}`; if (g === 0x7f) return `${N}: start remote mode`; const what = g === 0 ? ({ '0.0': 'version', '0.1': 'erase everything', '1.12': 'format the card', '1.13': 'save or load a BUF', '3.0': 'pitch', '3.1': 'grade', '3.2': 'hold', '4.0': 'state of the unit' }[k] ?? 'unit') : g < 0x29 ? `pad ${PADS[g - 1]}${k === '0.1' ? ', play' : ''}` : ({ 0x30: ['record', 'delete', 'truncate'][h] ?? 'pad', 0x31: 'sampling settings', 0x32: 'keep settings' }[g] ?? 'unknown address'); return `${N}: ${m.cmd === 0x11 ? 'ask for ' : ''}${what}`; };
/** Messages that erase the memory, format a card, delete, start the self test or make the OS hang, and parts of a dump outside the memory. They never leave the editor. */
export function harmful(b) {
  if (b[0] === 0xf0 && b[1] === 0x41 && b[3] === 0x42 && b[5] === 1) return true; const m = D.parse(b); if (!m) return false; if (m.address[0] !== 0x7f) return !D.bulkOf(b) && !m.address.every((v) => v === 0x7f); const [, g, h, l] = m.address;
  return (g === 0 && ((h === 0 && l === 1) || (h === 1 && l === 0x0c))) || (g === 0x30 && (h === 1 || l > 39)) || (m.cmd === 0x12 && g > 16 && g < 0x29 && h === 0 && l >= 0x0a && l < 0x16);
}
const neverSend = (b) => (harmful(b) ? 'message(s) that erase samples or can stop the unit' : null);
export default {
  id: 'roland-ms1', name: 'MS-1', coverage: 'Edits every pad and sampling setting it takes over MIDI, in its remote mode. Its samples, sequences and settings with bulk dumps and images of its memory cards: samples as WAV files both ways. Checked with its own OS 1.12 in an emulator, not on hardware.',
  sysex: { manufacturer: [0x41], model: [D.MODEL], deviceIdDefault: D.DEV }, identity: false, sds: false, minGap: 30,
  unitSetup: [
    { name: 'Bulk Dump', value: 'shown, then REC', need: 'Get from unit on the Samples page.', where: 'UTILITY, then the right arrow until Bulk Dump? shows', more: 'Press REC again each time it shows "Pause. next=YES".' }, { name: 'Bulk Receive', value: 'shown', need: 'Send to unit on the Samples page.', where: 'UTILITY, then the right arrow until Bulk Receive shows', more: 'Protect must be off for banks A and B (SYSTEM, then the right arrow).' },
    { name: 'MIDI Ch', value: '1', need: 'notes that play the pads.', where: 'SYSTEM, then the right arrow until MIDI Ch shows' },
  ],
  objects: [pad, unit, settings], pages: [samplesPage], describe, recognise: (b) => { const m = D.parse(b); return !!m && (m.address[0] === 0x7f || !!D.bulkOf(b)); }, isOwn: (b) => !!D.parse(b), isRequest: (b) => { const m = D.parse(b); return !!m && m.cmd === 0x11 && m.address[0] === 0x7f; },
  gapAfter: (b) => { const m = D.parse(b); if (!m || m.address[0] !== 0x7f || m.cmd !== 0x12) return 0; const [, g, h, l] = m.address; return g === 0x32 ? 3000 : g === 0x7f ? 500 : g === 0 && h === 1 && l === 0x0d ? 4000 : g === 0x30 && h === 2 ? 4000 : 0; },
  neverSend, skipOnSend: neverSend,
  sendQuestion: (msgs) => (msgs.some((m) => D.bulkOf(m)) ? 'This is a bulk dump. It replaces all samples, settings and sequences in the internal memory. Send it from the Samples page, which waits while the unit writes. Do you want to send it from here?' : null),
  simulate: () => simulator(), _test: { M: { model: N }, cur, PAD_PARAMS, UNIT_PARAMS, SETTING_PARAMS },
  midiNotes: ['Notes on MIDI Ch play the pads, with velocity. As delivered, pad A1 is C2 and the next pads are on the next notes C, D, E, F, G, A, A#, B.', 'Controller 7 and Master Volume set the volume of the unit.', 'In remote mode it takes no notes.'],
};

// ------------------------------------------------------------------ demo mode: the answers of its OS
export function simulator() {
  const pads = range(40, (i) => { const d = new Uint8Array(PAD), n = [900, 1400, 0, 2600, 500][i] ?? 0; if (n) { d.set([1, i === 1 ? 1 : 0, 100, i % 3, i === 3 ? 2 : 0]); put28(d, AT.length, n); put28(d, AT.end, n); for (let k = 0; k < 150; k++) d[21 + k] = Math.round(120 * Math.exp(-k / 60) * (0.75 + 0.25 * Math.sin(k))); } return d; }), empty = new Uint8Array(PAD);
  const s = { remote: false, pitch: 0x40, grade: 2, five: [5, 0, 0, 0, 0], kept: 0, used: range(20, () => 0), left: 0x5fff0 / 8 };
  const answer = (a, data) => [D.message(0x12, a, Array.from(data))];
  return { pads, state: s, handle(b) {
    const m = D.parse(b); if (!m || b[2] !== D.DEV || m.address[0] !== 0x7f) return []; const [, g, h, l] = m.address, set = m.cmd === 0x12, [v, w] = m.data; if (g === 0x7f) { s.remote = true; return []; } if (!s.remote) return [];
    if (g === 0) {
      if (h === 0 && l === 0) return answer(m.address, [1, 12]); if (h === 4) return answer(m.address, [1, 12, 1, 1, 2, ...s.used, ...seven(153600), ...seven(153600), ...seven(s.left), s.pitch, s.grade]); if (h === 3 && l < 2) { const k = l ? 'grade' : 'pitch'; if (!set) return answer(m.address, [s[k]]); s[k] = v; } if (h === 1 && l === 0x0d && !v) s.used[w - 1] = 1; return [];
    }
    if (g <= 40) { const p = pads[g - 1]; if (h === 0x10) return answer(m.address, p[0] ? p : empty); if (h || !p[0]) return []; const o = { 2: 1, 3: 2, 4: 3, 5: 4 }[l]; if (o) { if (!set || l === 2) return answer(m.address, [p[o]]); p[o] = v; } else if ([6, 10, 14, 18].includes(l)) { if (!set) return answer(m.address, p.slice(l - 1, l + 3)); if (l !== 6) p.set(m.data.subarray(0, 4), l - 1); } return []; }
    if (g === 0x31) { if (l === 0x10) return answer(m.address, s.five); if (!set) return answer(m.address, [s.five[l]]); s.five[l] = v; } if (g === 0x32 && l === 1) s.kept++;
    if (g === 0x30 && l < 40) { const p = pads[l]; if (h === 0 && v === 1 && !p[0]) { p.set([1, s.five[2], 100, 0, 0]); put28(p, AT.length, 1000); put28(p, AT.end, 1000); p.fill(60, 21); } if (h === 2 && p[0]) { const a = v28(p, AT.start), n = v28(p, AT.end) - a; put28(p, AT.length, n); put28(p, AT.start, 0); put28(p, AT.end, n); put28(p, AT.loopAt, Math.max(0, v28(p, AT.loopAt) - a)); } } return [];
  } };
}
