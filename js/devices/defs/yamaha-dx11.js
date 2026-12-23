// Yamaha DX11: the TX81Z's voice, additional data, performance, memories, system, tables and micro tuning formats
// (its 64 KB firmware: the same bulk headers "LM  8976AE/PE/PM/S0/S1", "LM  MCRTE0/1"), with its own after touch
// ("LM  8023AE", part of each voice), its own setup ("LM  8023S0"), 32 performance memories, four effect sets
// ("LM  8976S2" .. "S5") and its pitch EG. Built on yamaha-tx81z.js. Checked in an emulator of its own OS
// (tools/yamaha/check_dx4.mjs, docs/devices/yamaha-dx11.md "Emulator check"), not on a DX11.
//
// Addresses: CPU addresses of the lower (file 0000-7FFF: screens, packing) or upper (8000-FFFF: MIDI) half.
// RAM: 2001 + 88 x n the 32 voices (VMEM bytes 0-87; sent with 40 zeros by the lower AC96, which converts byte 48:
// PO = not SU, chorus 0; and byte 86, the AT pitch bias), 2BB5 the voice edit buffer (93), 2C12 its ACED (23),
// 2C29 its after touch (4), 2F75 the performance (110), 2FE3 the 32 performance memories (76 each), 3963 + 55 x n the
// four effect sets, 3AE3-3AED + 3AEE (message) the system "S0", 3AFE-3B06 the setup "8023S0", 3B0D the program change
// table, 3BC4 / 3BDC the micro tunings, 3D05 the mode (0 UTILITY, 1 EDIT, 2 PLAY SINGLE, 4 performance UTILITY,
// 5 PERFORMANCE EDIT, 6 performance play), 3D01-3D04 the operator switches.
//
//   F0 43 1n 13 17..1A vv F7   after touch: AT Pitch, AT Amplitude, AT P. Bias, AT EG Bias (the ACED numbers 23-26,
//                              receiver E07B, its FUNCTION page 1Bh)
//   F0 43 1n 10 7B pp vv F7    system: pp 0-9 the S0 bytes (10 ignored), 11-26 the message, 27-35 the "8023S0" bytes
//                              0-8 (receiver E343, pages E40F / E423)
//   F0 43 1n 10 7C/78/79/7A pp vv F7   effect sets 1-4 (E46D; 4 = Direction, 5 = Select as the TX81Z)
//   F0 43 1n 13 pp vv F7       panel switches (E6DE): 4Ch-6Bh the number keys 1-32, 6Ch-6Fh banks A-D, 70h I,
//                              71h cartridge, 72h STORE, 73h UTILITY, 74h the memory protect page, 75h EDIT/COMPARE,
//                              76h PLAY SINGLE, 77h PERFORM, 7Ah -1/NO, 7Bh +1/YES (vv >= 40h); 7Ch restarts it.

import { buildTX81Z, TX81Z_TEXTS, PERF_TEMPLATES, protectOff, longChange, isHdr, panelSwitch } from './yamaha-tx81z.js';
import { parseBulk, dumpRequestHeader, bulkHeader } from './yamaha-dx-sysex.js';
import { textAt } from './yamaha-dx-voice.js';

const AE = 'LM  8023AE';
const S0X = 'LM  8023S0';
const SETUP_SIZE = 16; // 3AFE-3B06, then seven zeros (sender F1D2)
const opts = (l) => l.map((t, i) => [i, t]);
const isDx11 = (raw) => { const b = parseBulk(raw); return !!(b?.ok && b.format === 0x7e && /^LM {2}8023/.test(b.header || '')); };
const isSetup = (raw) => isHdr(raw, S0X, SETUP_SIZE);

export const DX11_TEXTS = {
  ...TX81Z_TEXTS,
  L: {
    ...TX81Z_TEXTS.L,
    su: 'Foot Sw', // "Foot Sw = Sus" / "Por" (lower C551, C316, C311)
    atp: 'AT Pitch', ata: 'AT Amplitude', atpb: 'AT P. Bias', ateb: 'AT EG Bias', // lower 4572-4588
    prN: ['PR1', 'PR2', 'PR3'], plN: ['PL1', 'PL2', 'PL3'], // "PR1 PR2 PR3" / "PEGR", "PL1 PL2 PL3" / "PEGL" (C4CB, C4D0)
  },
};
const G = ['off', 'norm', ...Array.from({ length: 16 }, (_, i) => `G${String(i + 1).padStart(2, ' ')}`)]; // "G 1" .. "G16"
// D.Ent. (the data entry slider's control change number): 0-31 with the controller's name (lower bank)
const DENT = ['undef', 'Mod.W', 'BC', 'undef', 'FC', 'Por.T', 'D.Ent', 'Vol.', 'Bal.', 'undef', 'Pan', 'Exp.', ...Array(20).fill('undef')];
// MICTUN as the DX11 shows it: the user octave and full keyboard tables first, then the preset tunings by number
const MICTUN = ['Oct.', 'Full', ...Array.from({ length: 11 }, (_, i) => String(i + 1))];
const EFFECT = ['off', ...[1, 2, 3, 4].flatMap((n) => [`delay${n}`, `pan  ${n}`, `chord${n}`])];

// SPLIT differs from the TX81Z's: instrument 1 the lower half, instrument 2 the upper (lower 9282 + 2 x 76)
const T8 = (s) => s.split(' ').map((x) => parseInt(x, 16));
const SPLIT = Uint8Array.from([...T8('64 00 20 00 3b 07 18 63 64 00 40 3c 7f 07 18 63'), ...PERF_TEMPLATES.find((t) => t.key === 'split').record.subarray(16)]);
const TEMPLATES = PERF_TEMPLATES.map((t) => (t.key === 'split' ? { ...t, record: SPLIT } : t));

// ------------------------------------------------------------------ setup ("LM  8023S0", 3AFE-3B06)
// Labels and values from the DX11's own screens (UTILITY, MIDI CONTROL, MEMORY PROTECT, CRT CONT.); each byte k is
// changed by F0 43 1n 10 7B (27 + k) vv F7. The initial values: its initialisation A8FF and BF16 (MIDI on).
function setupParams() {
  const ps = [];
  const P = (o, label, max, group, extra = {}) => ps.push({ key: `x${o}`, label, offset: o, min: 0, max, group, ...extra });
  P(0, 'Midi', 1, 'MIDI control', { options: opts(['off', 'on']), help: 'MIDI off: the DX11 then ignores the editor.' });
  P(1, 'Local', 1, 'MIDI control', { options: opts(['off', 'on']), help: 'Local off: the keyboard plays MIDI out only.' });
  P(2, 'A.Touch', 17, 'MIDI control', { options: opts(G), help: 'After touch reception: off, normal, or group 1-16.' });
  P(3, 'D.Ent.', 31, 'MIDI control', { options: DENT.map((n, i) => [i, `${i}(${n})`]), help: 'The control change number the data entry slider sends.' });
  P(5, 'Controller', 1, 'UTILITY', { options: opts(['hold', 'reset']), help: 'What the controllers do when a voice or performance is selected.' });
  P(7, 'Fix Velocity', 127, 'UTILITY', { options: [[0, 'off'], ...Array.from({ length: 127 }, (_, i) => [i + 1, String(i + 1)])], help: 'Every note at this velocity (off: as played).' });
  P(8, 'EG Damp', 3, 'UTILITY', { options: opts(['veryslow', 'slow', 'medium', 'fast']) });
  P(6, 'Memory protect CRT', 1, 'Memory protect', { options: opts(['off', 'on']), help: 'Memory protect of the cartridge.' });
  P(4, 'CRT bank', 31, 'Cartridge', { options: Array.from({ length: 32 }, (_, i) => [i, `${i / 2 + 1 | 0}${'AB'[i & 1]}`]), help: 'The RAM cartridge bank in use (CRT CONT. "BK").' });
  for (let o = 9; o < SETUP_SIZE; o++) P(o, `Byte ${o}`, 127, 'Not used', { hidden: true, readOnly: true });
  return ps;
}
const initSetup = () => Uint8Array.from([1, 1, 1, 7, 0, 1, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0]);

/** The DX11's 32-voice memory form: its sender (lower AC96) sends PO as not SU and chorus as 0. */
const vmemFix = (m) => { m[48] = (m[48] & 0x0d) | ((m[48] & 4) ? 0 : 2); return m; };

/** Play by the panel keys: PLAY SINGLE (or PERFORM), the bank key I, the number key (one message a press). */
const pressAll = (c, codes) => codes.flatMap((k) => [panelSwitch(c, k, true), panelSwitch(c, k, false)]);
export const PANEL = { STORE: 0x72, UTILITY: 0x73, PROTECT: 0x74, EDIT: 0x75, PLAY: 0x76, PERFORM: 0x77, NO: 0x7a, YES: 0x7b, BANK_A: 0x6c, BANK_I: 0x70, CRT: 0x71, NUMBER: 0x4c };
export const playKeys = (c, mode, i) => pressAll(c, [mode, PANEL.BANK_I, PANEL.NUMBER + i]);

const def = buildTX81Z({
  id: 'yamaha-dx11', name: 'DX11', full: true, at: true, peg: true, T: DX11_TEXTS,
  deviceIds: ['yamaha-tx81z'],
  pmems: 32, templates: TEMPLATES, message: '< How are you? >', // lower 810F (BF16)
  vmemFix,
  // the voice: chorus is always sent as 0 (EED0); OP1's EG shift is not kept (its change ignored, E10F; cleared in a voice
  // received and in the 32-voice sender, AC96 byte 79), as on the TX81Z; the PO switch follows SU (Foot Sw) in memory
  // and its change is ignored
  notKept: { 70: 0, 113: 0 }, wholeOnly: [69], finLimit: true,
  voiceExtra: {
    protectOff,
    slotPlay: (api, i) => api.send(playKeys(api.ctx?.channel ?? 0, PANEL.PLAY, i)),
    slotNote: (bank) => `${bank ? 'Names and Edit come from the editor\'s copy of the 32 voices. ' : 'No bank yet: Get 32 voices (or Read names). '}Play presses PLAY SINGLE, I and the voice number on the DX11. Store puts the voice into the copy and sends all 32 (memory protect turned off first).`,
    voiceActions: [{
      label: 'Compare', title: 'EDIT/COMPARE: the DX11 plays the stored voice instead of the edited one; press again to go back',
      run: (api) => api.send(pressAll(api.ctx?.channel ?? 0, [PANEL.EDIT])),
    }],
  },
  perfPlay: (api, i) => api.send(playKeys(api.ctx?.channel ?? 0, PANEL.PERFORM, i)),
  perfSlotNote: (bank) => `${bank ? 'Names and Edit come from the editor\'s copy of the memories. ' : 'No memories yet: Get 32 performances (or Read names). '}Play presses PERFORM, I and the memory number. Store puts the performance into the copy and sends all 32 (memory protect turned off first).`,
  effects: [1, 2, 3, 4].map((n) => ({
    hdr: `LM  8976S${n + 1}`, num: [0x7c, 0x78, 0x79, 0x7a][n - 1], object: n === 1 ? 'effects' : `effects${n}`, label: `Effects ${n}`, page: `Effects ${n}`,
    note: `Effect set ${n} (UTILITY "Edit Delay ${n}", "Edit Pan ${n}", "Edit Chord ${n}"): delay, pan and the chord of each key; a performance picks delay${n}, pan ${n} or chord${n}. Each change is sent as you make it.`,
    initTitle: 'The TX81Z\'s initial effects (the DX11 has none of its own), not sent until you press Send',
  })),
  perfParams(ps) {
    const p = (k) => ps.find((x) => x.key === k);
    Object.assign(p('c96'), { options: opts(MICTUN), help: 'Micro tuning: the user octave (Oct.) or full keyboard (Full) table, or preset tuning 1-11 (the DX11 shows the number).' });
    Object.assign(p('c98'), { max: 12, options: opts(EFFECT), help: 'The effect: delay, pan or chord of effect set 1-4.' });
    for (let i = 0; i < 8; i++) Object.assign(p(`i${i}_3`), { options: Array.from({ length: 17 }, (_, c) => [c, c < 16 ? String(c + 1) : 'omn']) });
  },
  sysParams(ps) {
    const p = (o) => ps.find((x) => x.offset === o);
    p(3).label = 'Pgm Change';
    p(4).options = opts(G); p(5).options = opts(G);
    Object.assign(p(8), { label: 'Memory protect INT', help: 'Memory protect of the internal memories (the DX11 turns it on at every power-on).' });
    Object.assign(p(10), { hidden: true, readOnly: true, help: 'Not used by the DX11 (its change is ignored and it keeps 0).' });
    for (const x of ps) if (x.offset === 1) x.options = Array.from({ length: 17 }, (_, c) => [c, c < 16 ? String(c + 1) : 'omn']);
  },
  recognise: isDx11,
  prefer: (msgs) => (msgs.some(isDx11) ? 3 : 1.1),
  libraryItem: (m, k) => {
    if (isSetup(m)) return [{ key: `x${k}`, label: 'Setup (LM  8023S0)', name: '', object: 'setup', data: Uint8Array.from(parseBulk(m).body), msgs: [m] }];
    return isDx11(m) ? [{ key: `x${k}`, label: `${parseBulk(m).header.trim()} (DX11 data, kept as it is)`, name: '', msgs: [m] }] : null;
  },
  moreRequests: [{ label: 'Setup (LM  8023S0)', bytes: (ctx) => dumpRequestHeader(ctx?.channel ?? 0, S0X) }],
  extend(def2, { ch }) {
    // SU is the DX11's Foot Sw (Por / Sus); PO follows it in memory
    const vp = def2.objects.find((o) => o.key === 'voice').params;
    Object.assign(vp.find((x) => x.key === 'su'), { options: [[0, 'Por'], [1, 'Sus']], help: 'What the foot switch does with this voice: portamento or sustain.' });
    Object.assign(vp.find((x) => x.key === 'po'), { help: 'The portamento foot switch bit of the 4-operator format: the DX11 keeps it as received, ignores a single change of it and stores it as the opposite of Foot Sw.' });
    // Fix Range: the DX11 ignores a change of it while the operator's FIX is off (RATIO; seen in the emulator of its OS,
    // queue row 59; the TX81Z takes it), so a change there sends the whole voice, which carries it
    const voice = def2.objects.find((o) => o.key === 'voice');
    const send0 = voice.sendParam;
    const fixOf = (op) => vp.find((x) => x.key === `op${op}_fix`).offset;
    voice.sendParam = (p, v, d, ctx) => { const m = /^op(\d)_fixrg$/.exec(p.key); return m && !d[fixOf(m[1])] ? voice.sendAll.build(d, ctx) : send0(p, v, d, ctx); };
    for (let op = 1; op <= 4; op++) { const p = vp.find((x) => x.key === `op${op}_fixrg`); p.help = `${p.help} The DX11 takes a change of it only with FIX on: in RATIO each change sends the whole voice.`; }
    def2.objects.push({
      key: 'setup', page: 'Setup', icon: '⚙', label: 'Setup', size: SETUP_SIZE, init: initSetup, params: setupParams(), cols: 3,
      request: (ctx) => dumpRequestHeader(ch(ctx), S0X),
      match: isSetup,
      decode: (raw) => Uint8Array.from(parseBulk(raw).body),
      note: 'MIDI on/off, local, after touch, the data entry slider, controllers, fixed velocity, EG damp, the cartridge. Each change is sent as you make it.',
      sendParam: (p, _v, d, ctx) => longChange(ch(ctx), 0x7b, 27 + p.offset, d[p.offset]),
      sendAll: { label: 'Send', title: 'Send the setup to the DX11', build: (d, ctx) => bulkHeader(ch(ctx), S0X, d) },
      toSyx: (d, ctx) => bulkHeader(ch(ctx), S0X, d),
      fromSyx: (msgs) => { const m = msgs.find(isSetup); return m ? Uint8Array.from(parseBulk(m).body) : null; },
      receive: (raw) => (isSetup(raw) ? Uint8Array.from(parseBulk(raw).body) : null),
      actions: [{ label: 'Init', title: 'The initial setup, not sent until you press Send', run: (api) => api.setData(initSetup()) }],
    });
  },
  unitSetup: [
    { name: 'Midi', value: 'on', where: 'UTILITY, button 18', need: 'everything this editor reads and sends.', required: true },
    { name: 'Exclusive', value: 'on', where: 'UTILITY, button 20', need: 'everything this editor reads and sends.', required: true },
  ],
  coverage: 'Edits the DX11\'s voices, performances, effects, system and micro tunings. Every voice parameter with the additional settings, the pitch EG and the after touch, the 32 internal voices, the performance (eight instruments) with a MIDI channels page and its 32 memories, the four effect sets, the system and setup pages, the program change table and both micro tuning tables; names from the DX11\'s own screens; the operator on/off switches, Compare, and Play of voices and memories by its panel keys. Checked against the DX11\'s own software running in an emulator, not yet on a real DX11.',
});

export const _test = { setupParams, initSetup, vmemFix, TEMPLATES, AE, textAt };
export default def;
