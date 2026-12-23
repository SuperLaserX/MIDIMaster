// Yamaha DX100 and DX27: the 4-operator voice (VCED, 93 bytes), 24 internal voices, the function settings and the
// four voice banks A-D. From the DX100 v1.1 firmware (32 KB at 8000h; docs/devices/yamaha-dx100.md): SysEx parser B0D5
// (dump requests for formats 3 and 4, parameter changes 12h, panel switches 08h), maximum table 986B, INIT VOICE A205.
// Labels: the DX100's own short screen texts (label table AB9A pointing into AC5E-AE51), with its display tokens
// expanded: bytes 80h and up print the text at AD7E + token (print routine A5AA): 80h "LF", 83h "PM", 86h "AM",
// 89h "Midi", 8Eh " Ch", AAh "MW ", AEh "BC ", B2h " Bias ", B9h "Ampli ", C0h "Pitch ", A4h "Range", 9Eh "Porta".
// Shared code: yamaha-dx4.js. Checked in an emulator of its v1.1 OS (tools/yamaha/check_dx4.mjs), not on a DX100/DX27.
//
// What the v1.1 OS keeps and does (read in its code, seen in the emulator):
// - the internal voices: 24 of 67 bytes (RAM 0800h + 67 x n: the 32-voice bulk's bytes 0-66). A 32-voice bulk stores
//   voices 1-24 (B6A0) and is refused while M.Protect is on (0F35h, B648; on at every power-on, A38B); the answer to a
//   32-voice request (BB8D) holds the 24 voices and the INIT VOICE in 25-32;
// - the voice edit buffer: VCED 0-86 at 0ED7h. The voice it sends (BBC9) has FC Volume 99, chorus 0 and the pitch EG
//   99 99 99 50 50 50 whatever it holds; a voice received or selected has PO = not SU (9827), as its Foot Sw page sets
//   both (A16F) and its own changes send them (B9BD). Changes 43h (FC Volume), 45h (PO), 46h (chorus) and 57h-5Ch (the
//   pitch EG) are ignored (B168);
// - program changes only in PLAY (0FADh = 2): 0-23 the internal voices, 24-119 the bank slots A1-D24;
// - after any parameter change (12h) or panel switch (08h) it answers no dump request (RAM 00CAh, BBC9 / BB8D) until a
//   button is pressed on it (S8683 clears 00CAh);
// - panel switches F0 43 1n 08 ss vv F7 (vv 7Fh pressed; releases ignored): 00h-17h the voice keys 1-24, 19h FUNCTION,
//   1Ah EDIT (in EDIT with an edited voice: COMPARE), 1Bh PLAY, 1Ch-1Fh the banks A-D, 20h Bend Mode, 21h Key Shift,
//   22h -1, 23h +1, 18h the key whose press and release are reported apart (B7EC).

import { buildDX4 } from './yamaha-dx4.js';
import { TX81Z_TEXTS } from './yamaha-tx81z.js';
import { paramChange, parseParamChange } from './yamaha-dx-sysex.js';

const INIT = [
  31, 31, 0, 15, 15, 0, 0, 0, 4, 3, 31, 31, 0, 15, 15, 0, 0, 0, 4, 3, 31, 31, 0, 15, 15, 0, 0, 0, 4, 3, 31, 31, 0, 15, 15, 0, 0, 90, 4, 3,
  0, 35, 0, 0, 0, 98, 24, 4, 4, 0, 99, 50, 0, 0, 0, 50, 0, 73, 78, 73, 84, 32, 86, 79, 73, 67, 69, ...new Array(61).fill(0),
];

export const DX100_TEXTS = {
  ...TX81Z_TEXTS,
  WAVES: ['saw up', 'square', 'triangl', 'S/Hold'], // ADD2-ADE8 (table AB9A)
  POLYMONO: ['Poly', 'Mono'], // AD55, AD5C
  PORTA: ['Full T.', 'Fingered'], // AD6C, AD76
  L: {
    ...TX81Z_TEXTS.L,
    alg: 'ALG', fbl: 'FBL', lfw: 'LW', sy: 'L SYNC', ebs: 'EBS', kvs: 'KVS', crs: 'F', det: 'DET', ar: 'AR', d1r: 'D1R', d1l: 'D1L', d2r: 'D2R',
    rr: 'RR', out: 'OUT', rs: 'RS', ls: 'LS', trps: 'MID.C', mo: 'Poly/Mono', pbr: 'PBend Range', pm: 'Porta Mode', port: 'Porta Time',
    su: 'Foot Sw', po: 'Foot Sw Por', // "Foot Sw = Sus" / "Foot Sw = Por": AD89 "Foot Sw", AE51 " Sus", AE4C " Por"
    lfs: 'LFS', lfd: 'LFD', pmd: 'PMD', amd: 'AMD', pms: 'PMS', ams: 'AMS', // AC69-AC7F: {LF}S, {LF}D, {PM}D, {AM}D, {PM}S, {AM}S
    mwp: 'MW Pitch', mwa: 'MW Ampli', bcp: 'BC Pitch', bca: 'BC Ampli', bcpb: 'BC P Bias', bceb: 'BC E Bias', // AD92-ADA2
    // FC Volume (byte 67) has no DX100 screen: it keeps the TX81Z's word (the DX100 always reports 99 there)
  },
};

/**
 * The ROM voices: two sets of 96 (CDA0h and E6C0h + 67 x n, names at +57), FUNCTION mode banks 1-4 ("F101".."F424") of
 * the set in use (0FDAh): the first after every power-on (A2E0), the second while PLAY is held and +1 pressed on the DX100
 * (94FE; -1 goes back). No MIDI message switches the set.
 */
export const PRESET_NAMES = [
  'IvoryEbony', 'Uprt piano', 'HonkeyTonk', 'Elec Grand', 'Pianobells', 'Acous Elec', 'OldElectro', 'NewElectro', 'High Tines', 'Wood Piano', 'Vibrabelle', 'Pianobrass',
  'Jazz Organ', 'Ham<n>Eggs', 'Club Organ', '<6 Tease>', 'GentlePipe', 'Full Ranks', 'Plukguitar', 'Soft Harp', 'Jazz Guit', 'Old Banjo', 'Kotokoto', 'Folk Guit',
  'Solid Bass', 'SyntheBass', 'Mono Bass', 'Elec Bass', 'Fretless', 'Horns', 'Flugelhorn', 'Hard Brass', 'PowerBrass', 'BC1Trumpet', 'Strings', 'Silk Cello',
  'Orchestra', 'SoloViolin', 'Box Cello', 'Richstring', '5th String', 'Harpsi low', 'Harpsi Hi', 'Fuzz Clav', 'Clear Clav', 'Squeezebox', 'Celeste', 'Circustime',
  'Easy Synth', 'Easy Clav', '>>WOW<<', 'Metal Keys', 'PickPluck', 'S/H Synth', 'Heavysynth', 'Harmosolo', 'Feed Lead', 'Mono Lead', 'Lyrisyn', 'Schmooh',
  'Claranette', 'Pan Floot', 'Lead Reed', 'Mono Sax', 'Flutewood', '<BC1> Sax', 'BC1 Hrmnca', 'Timpani', 'Xylosnare', 'Synballs', 'Clockwerks', 'HeiferBell',
  'Glocken', 'Hamarimba', 'SteelDrums', 'Tube Bells', 'Templegong', 'Good Vibes', 'Racing Car', 'Helicopter', 'Alarm Call', 'Dopplar FX', 'Storm Wind', 'Birds',
  'Hole in 1', '<<Smash>>', 'FM SQUARE', 'FM PULSE', 'FMSAWTOOTH', 'LFO NOISE', 'PINK NOISE', 'Windbells', 'Synvox', 'Whistling', 'Voices', 'Mars to ??',
];
export const PRESET_NAMES_2 = [
  'Piano    1', 'Piano    2', 'Piano    3', 'Piano Vel', 'Honkeyton2', 'Deep Grand', 'PhaseGrand', 'Left Hand', 'Elec Grnd2', 'E Grnd Vel', 'E Piano  1', 'E Piano  2',
  'E Piano  3', 'E P String', 'Hard Tines', 'PercoPiano', 'Organ    1', 'Organ    2', 'Elec organ', '16 8 4 2 F', 'Theater', 'Small Pipe', 'Mid Pipe', 'Big Pipe',
  'Clickorgan', 'Drawbars', 'Guitar   2', 'Fuzz Guit', 'Brt Guitar', 'Zither', 'Harp 1', 'Lute', 'Sitar', 'SynthBass1', 'SynthBass2', 'Pluck Bass',
  'Flap Bass', 'Uprt Bass', 'Brass    1', 'Brass    2', 'Brass    3', 'Brass    4', 'Brass    5', 'Brass    6', 'Brass    7', 'Strings  1', 'Strings  2', 'Strings  3',
  'Rich Strg1', 'Rich Strg2', 'Rich Strg3', 'Pizzicato', 'Harpsicrd1', 'Harpsicrd2', 'Clav 1', 'Clav 2', 'Mute Clav1', 'Mute Clav2', 'LeadSynth1', 'Cheeky',
  'RubberBand', 'Hollowlead', 'Huff Talk', 'Harmonica1', 'Harmonica2', 'Horn', 'Flute 1', 'Flute 2', 'Oboe', 'Trombone', 'BC1 Horns', 'Bassoon',
  'Snare Bass', 'SnareDrum1', 'SnareDrum2', 'Tom Toms', 'SteelDrum2', 'Synth Perc', 'Xylophone1', 'Xylophone2', 'Marimba', 'Mamarimba', 'Glocken  2', 'Vibe',
  'TublarBell', 'BellsBells', 'Wild War!!', 'YS 11', 'Wave', 'Winds', 'Shogakko', 'Fantasy', 'SpaceChime', 'Ghosties', 'Space Talk', 'Zing Plop',
];
/** A ROM voice with its name in both sets: "101 IvoryEbony / Piano 1". */
export const presetLabel = (n) => `${presetNumber(n)} ${PRESET_NAMES[n]} / ${PRESET_NAMES_2[n]}`;
const SET_HELP = 'The first name is the voice after a power-on, the second the one of the DX100\'s second ROM set (hold PLAY and press +1 on the DX100; -1 goes back).';
/** A ROM voice as the DX100 numbers it in FUNCTION mode: bank 1-4 and voice 01-24 ("F101"). */
export const presetNumber = (n) => `${1 + Math.floor(n / 24)}${String((n % 24) + 1).padStart(2, '0')}`;

// ------------------------------------------------------------------ function settings
// The FUNCTION pages the DX100 v1.1 takes as parameter changes F0 43 1n 12 pp vv F7 (receiver B3E6; it presses FUNCTION
// itself, B407, and the page's key from table B61A; the value goes through the page's RAM address and maximum, table
// 9D09). The page texts: M. Tune ACB6, {Midi} AE07 + 02 (":on" / ":off", AE45 / AE48), Ch.Info, Omni, {Midi} R{ Ch},
// {Midi} T{ Ch}, Sys.Info, M.Protect, Key Shift ADA6, Bend Mode ADB0 ("low", "high", "kon": ADEF-ADF9). Its own sender
// (B9CA, table BA5F) reports them only after a power-on with a key held (RAM 63h, A313). No message reads them.
//   67h M. Tune    0F2Eh 0-127, shown -64..+63 ("M. Tune=+ 1")      68h Midi      0F2Fh off / on (off: deaf to MIDI)
//   69h Ch.Info    0F30h off / on                                    6Ah Omni      0F31h off / on
//   6Ch Midi R Ch  0F32h 0-15 = 1-16 (used while Omni is off)        6Bh Midi T Ch 0F33h 0-15 = 1-16
//   6Dh Sys.Info   0F34h off / on (off: every SysEx ignored)          77h M.Protect 0F35h off / on (on at power-on, A38B)
//   78h Key Shift  0F37h 0-48 = -24..+24                              7Ch Bend Mode 0F38h 0-2 = low, high, kon
//   7Ah the Key Shift switch (RAM 59h: "K" first on the play screen), 79h the Bend Mode switch (RAM 55h; S83E2 applies
//       Bend Mode): the panel keys Key Shift / Bend Mode in PLAY; both put the DX100 in PLAY (B591)
//   6Fh "Recall Edit?" and 70h "Init Voice?": with a value other than 0 it answers YES twice (B49D); 7Bh compare on (1) /
//   off (0) (B5C0); 7Dh plays ROM voice 0-95 (B573: FUNCTION, bank key, voice key); 7Eh slot / 7Fh voice: the banks
//   A-D (below). 6Eh only shows "Midi Transmit?" (its YES sends nothing after a MIDI message, 00CAh); 71h-74h are the
//   tape pages (Save, Verify, Load, Load Single: not offered); 75h-76h unused.
const ONOFF = ['off', 'on']; // AE48, AE45
export const BEND_MODES = ['low', 'high', 'kon']; // ADEF, ADF4, ADF9
export const FN_SIZE = 12;
// Defaults: the factory initialisation (C41F: M. Tune 40h; C533: Midi, Ch.Info, Omni, Sys.Info on, channels 1), Key Shift
// 24 (A3B3) and Bend Mode low (A3D7) as the power-on keeps them, the switches off; M.Protect off (the user's setting).
export const FN_INIT = [64, 1, 1, 1, 0, 0, 1, 0, 24, 0, 0, 0];
const PC = (pp) => 0x100 + pp; // group 4 + 2 = 12h
const signed = (v) => (v > 0 ? `+${v}` : String(v));
const chOpts = Array.from({ length: 16 }, (_, c) => [c, String(c + 1)]);
/** The function settings: data offset -> parameter number (pp), label as the DX100 shows it, maximum, group. */
export const FN_PARAMS = [
  { offset: 0, pp: 0x67, key: 'mtune', label: 'M. Tune', max: 127, group: 'Function', format: (v) => signed(v - 64), help: 'Master tune, shown -64..+63.' },
  { offset: 7, pp: 0x77, key: 'protect', label: 'M.Protect', max: 1, group: 'Function', options: ONOFF.map((t, i) => [i, t]), help: 'Memory protect. The DX100 turns it on at every power-on; while on it refuses a bank sent to it.' },
  { offset: 8, pp: 0x78, key: 'kshift', label: 'Key Shift', max: 48, group: 'Key Shift and Bend Mode', format: (v) => signed(v - 24), help: '-24..+24 semitones; used while the Key Shift switch is on.' },
  { offset: 10, pp: 0x7a, key: 'kson', label: 'Key Shift on/off', max: 1, group: 'Key Shift and Bend Mode', options: ONOFF.map((t, i) => [i, t]), help: 'The Key Shift switch of PLAY (the screen starts with K while it is on). The DX100 goes to PLAY for it.' },
  { offset: 9, pp: 0x7c, key: 'bmode', label: 'Bend Mode', max: 2, group: 'Key Shift and Bend Mode', options: BEND_MODES.map((t, i) => [i, t]), help: 'Which note the pitch bend wheel bends while the Bend Mode switch is on: the lowest, the highest or the last key on.' },
  { offset: 11, pp: 0x79, key: 'bmon', label: 'Bend Mode on/off', max: 1, group: 'Key Shift and Bend Mode', options: ONOFF.map((t, i) => [i, t]), help: 'The Bend Mode switch of PLAY. The DX100 goes to PLAY for it.' },
  { offset: 2, pp: 0x69, key: 'chinfo', label: 'Ch.Info', max: 1, group: 'MIDI', options: ONOFF.map((t, i) => [i, t]), help: 'Channel messages (program changes, controllers) received and sent.' },
  { offset: 3, pp: 0x6a, key: 'omni', label: 'Omni', max: 1, group: 'MIDI', options: ONOFF.map((t, i) => [i, t]), help: 'on: every channel. off: only Midi R Ch, SysEx too: set the editor\'s MIDI channel to match.' },
  { offset: 4, pp: 0x6c, key: 'rch', label: 'Midi R Ch', max: 15, group: 'MIDI', options: chOpts, help: 'Receive channel, used while Omni is off.' },
  { offset: 5, pp: 0x6b, key: 'tch', label: 'Midi T Ch', max: 15, group: 'MIDI', options: chOpts, help: 'Transmit channel, also of the DX100\'s own dumps and changes.' },
  { offset: 6, pp: 0x6d, key: 'sysinfo', label: 'Sys.Info', max: 1, group: 'MIDI', options: ONOFF.map((t, i) => [i, t]), help: 'System exclusive. off: the DX100 ignores every SysEx, so it cannot be set back on over MIDI.' },
  { offset: 1, pp: 0x68, key: 'midi', label: 'Midi', max: 1, group: 'MIDI', options: ONOFF.map((t, i) => [i, t]), help: 'off: the DX100 ignores every MIDI message, so it cannot be set back on over MIDI.' },
];
// the settings that can make the DX100 stop listening go last in Send all
const LAST = ['omni', 'rch', 'sysinfo', 'midi'];
const fnMsg = (ch, p, d) => paramChange(ch, 4, PC(p.pp), d[p.offset]);

// ------------------------------------------------------------------ the banks A-D
// 96 slots (A1-D24) at RAM 0F39h-0F98h, each the number of a voice: 0-23 the internal voices, 24-119 the ROM voices
// 1-96 (98B1). Program changes 24-119 in PLAY play them ("PA 1"). Set by 7Eh slot (0-95; 1100h, B3F7) then 7Fh voice
// (0-119; B53F: the FUNCTION page "Edit BANK ?", the slot's keys, the value); the DX100 shows the slot and the voice's name
// ("FA 1 OldElectro"). Factory (CA81): slot n = ROM voice n (of the set in use).
export const BANKS_SIZE = 96;
export const BANKS_INIT = () => Uint8Array.from({ length: BANKS_SIZE }, (_, i) => 24 + i);
export const slotName = (i) => `${'ABCD'[Math.floor(i / 24)]}${(i % 24) + 1}`;

// ------------------------------------------------------------------ panel switches
export const SW = { FUNCTION: 0x19, EDIT: 0x1a, PLAY: 0x1b, BANK_A: 0x1c, BEND_MODE: 0x20, KEY_SHIFT: 0x21, MINUS: 0x22, PLUS: 0x23 };
/** A panel switch (group 08h) pressed and released. */
export const press = (ch, ...codes) => codes.flatMap((c) => [[0xf0, 0x43, 0x10 | (ch & 15), 0x08, c & 0x7f, 0x7f, 0xf7], [0xf0, 0x43, 0x10 | (ch & 15), 0x08, c & 0x7f, 0, 0xf7]]);
/** M.Protect off (77h: the DX100 goes to FUNCTION for it). */
export const protectOff100 = (ch) => paramChange(ch, 4, PC(0x77), 0);
const chOf = (ctx) => ctx?.channel ?? 0;
const PLAY_NOTE = 'press PLAY on the DX100';

const def = buildDX4({
  id: 'yamaha-dx100', name: 'DX100', T: DX100_TEXTS, init: INIT, aced: false, peg: false, chorus: false, requests: true,
  bcpbMax: 99, // maximum table 986B (the TX81Z allows 100)
  deviceIds: ['yamaha-dx21', 'yamaha-tx81z', 'yamaha-dx11'],
  voices: 24, slotLabel: (i) => String(i + 1),
  // the voice it sends: FC Volume 99, chorus 0, the pitch EG 99 99 99 50 50 50 (BBC9); PO = not SU (9827)
  notKept: { 67: 99, 70: 0, 87: 99, 88: 99, 89: 99, 90: 50, 91: 50, 92: 50 },
  derive: (d) => { d[69] = d[68] ? 0 : 1; },
  protectOff: protectOff100,
  noAnswer: `No answer from the DX100: after the editor has sent it anything, it answers only once a button was pressed on it. Please ${PLAY_NOTE} and try again.`,
  slotPlay: (api, i) => api.send([...press(chOf(api.ctx), SW.PLAY), [0xc0 | chOf(api.ctx), i]]),
  slotNote: (bank) => `${bank ? 'Names and Edit come from the editor\'s copy of the 24 voices. ' : 'No bank yet: Get 24 voices (or Read names). '}Play presses PLAY and sends a program change. Store puts the voice into the copy and sends the bank (M.Protect turned off first).`,
  voiceActions: [{
    label: 'ROM voice', title: `Play one of the DX100's ROM voices (FUNCTION mode banks 1-4): it goes into the edit buffer. ${SET_HELP}`, run: async (api) => {
      const r = await api.form('ROM voice', [{ key: 'n', label: 'Voice (first / second ROM set)', type: 'select', value: '0', options: PRESET_NAMES.map((_n, i) => ({ value: String(i), label: presetLabel(i) })) }]);
      if (!r) return;
      api.send(paramChange(chOf(api.ctx), 4, PC(0x7d), Number(r.n) & 0x7f));
      api.toast(`ROM voice ${presetNumber(Number(r.n))} is in the DX100's edit buffer. To edit it here, ${PLAY_NOTE} and Get the voice.`, 'good', 5000);
    },
  }],
  unitSetup: [
    { name: 'Midi', value: 'on', where: 'FUNCTION, button 2', need: 'everything this editor reads and sends.', required: true },
    { name: 'Sys.Info', value: 'on', where: 'FUNCTION, button 5', need: 'everything this editor reads and sends.', required: true },
  ],
  coverage: 'Edits the voices of the DX100 and DX27, their 24 internal voices, the function settings and the banks A-D. Every voice parameter of the 4-operator voice (the bytes these models do not keep shown read only), the 24 internal voices read from the unit, stored and played, the algorithm diagram and envelope graphs, the ROM voices by name; the function settings (M. Tune, MIDI, M.Protect, Key Shift, Bend Mode) and the 96 bank slots, which can be sent but not read back (the DX100 has no message for them). Names and ranges are the DX100\'s own. Checked against the DX100\'s own software running in an emulator, not yet on a real DX100 or DX27.',
  notes: { voice: `Each change is sent as you make it. After that the DX100 answers a Get only once a button was pressed on it: ${PLAY_NOTE} first.` },
  prefer: () => 0.9,
  extend(def2, { ch, bankOf }) {
    const voice = def2.objects.find((o) => o.key === 'voice');
    const vp = (k) => voice.params.find((x) => x.key === k);
    // Foot Sw: Sus (SU 1) or Por (SU 0, PO 1); the DX100 keeps PO as the opposite of SU
    Object.assign(vp('su'), { options: [[0, 'Por'], [1, 'Sus']], set: (d, v) => { d[68] = v ? 1 : 0; d[69] = v ? 0 : 1; }, help: 'What the foot switch does with this voice: portamento or sustain.' });
    Object.assign(vp('po'), { readOnly: true, help: 'The portamento foot switch bit of the 4-operator format: the DX100 keeps it as the opposite of Foot Sw.' });

    // the function settings: sent only
    const params = FN_PARAMS.map((p) => ({ ...p, min: 0 }));
    const order = [...params.filter((p) => !LAST.includes(p.key)), ...LAST.map((k) => params.find((p) => p.key === k))];
    const action = (label, title, pp, v = 1) => ({ label, title, run: (api) => api.send(paramChange(ch(api.ctx), 4, PC(pp), v)) });
    def2.objects.push({
      key: 'system', page: 'Function', icon: '⚙', label: 'Function', size: FN_SIZE, cols: 3,
      init: () => Uint8Array.from(FN_INIT), params,
      layout: [{ group: 'Function' }, { group: 'Key Shift and Bend Mode' }, { group: 'MIDI' }],
      note: 'The DX100 cannot send these settings, so the page shows its defaults until you change them here; each change is sent at once. M.Protect is shown off, your usual setting (the DX100 turns it on at power-on).',
      sendParam: (p, _v, d, ctx) => fnMsg(ch(ctx), p, d),
      receive: (raw, d, ctx) => {
        const pc = parseParamChange(raw);
        if (!pc || pc.group !== 4 || pc.channel !== ch(ctx)) return null;
        const p = params.find((x) => PC(x.pp) === pc.num);
        if (!p) return null;
        const n = Uint8Array.from(d);
        n[p.offset] = Math.min(p.max, pc.value);
        return n;
      },
      actions: [
        { label: 'Send all', title: 'Send every value shown (the MIDI settings last)', run: (api) => api.send(order.map((p) => fnMsg(ch(api.ctx), p, api.data))) },
        { label: 'Defaults', title: 'The DX100\'s defaults (with M.Protect off), not sent until you press Send all', run: (api) => api.setData(Uint8Array.from(FN_INIT)) },
        action('Recall Edit', '"Recall Edit?": the DX100 brings back the voice edited before the last voice change', 0x6f),
        action('Init Voice', '"Init Voice?": the DX100 loads its INIT VOICE for editing', 0x70),
        action('Compare on', 'COMPARE: the DX100 plays the stored voice instead of the edited one (while a voice is edited)', 0x7b, 1),
        action('Compare off', 'Back to the edited voice', 0x7b, 0),
      ],
    });

    // the banks A-D: sent only (key 'setup': device settings, not a sound)
    const voiceOpts = (ctx) => {
      const b = bankOf(ctx);
      const name = (i) => (b ? ` ${String.fromCharCode(...b.subarray(i * 128 + 57, i * 128 + 67)).trim()}` : '');
      return [...Array.from({ length: 24 }, (_, i) => [i, `Internal ${i + 1}${name(i)}`]), ...PRESET_NAMES.map((_n, i) => [24 + i, `ROM ${presetLabel(i)}`])];
    };
    const slotMsgs = (c, i, v) => [paramChange(c, 4, PC(0x7e), i), paramChange(c, 4, PC(0x7f), v)];
    def2.objects.push({
      key: 'setup', page: 'Banks', icon: '▦', label: 'Banks A-D', size: BANKS_SIZE, cols: 4, init: BANKS_INIT,
      params: Array.from({ length: BANKS_SIZE }, (_, i) => ({
        key: `slot${i}`, label: slotName(i), offset: i, min: 0, max: 119, group: `Bank ${'ABCD'[Math.floor(i / 24)]}`,
        options: voiceOpts(null), dynamic: (_d, ctx) => ({ options: voiceOpts(ctx) }), help: `An internal voice or a ROM voice. ${SET_HELP}`,
      })),
      layout: ['A', 'B', 'C', 'D'].map((b) => ({ group: `Bank ${b}` })),
      note: 'Which voice each bank key plays in PLAY: an internal voice or a ROM voice. The DX100 cannot send these, so the page shows the factory banks until you change them here; each change is sent at once.',
      sendParam: (p, _v, d, ctx) => slotMsgs(ch(ctx), p.offset, d[p.offset]),
      actions: [
        { label: 'Send all', title: 'Send all 96 slots', run: (api) => api.send(Array.from({ length: BANKS_SIZE }, (_, i) => slotMsgs(ch(api.ctx), i, api.data[i])).flat()) },
        { label: 'Factory', title: 'The factory banks (A1-D24 = ROM voices 101-424), not sent until you press Send all', run: (api) => api.setData(BANKS_INIT()) },
      ],
    });
  },
  simulateParam: (unit, pc) => {
    if (pc.group !== 4) return [];
    unit.fn = unit.fn || Uint8Array.from(FN_INIT);
    unit.banks = unit.banks || BANKS_INIT();
    const p = FN_PARAMS.find((x) => PC(x.pp) === pc.num);
    if (p) unit.fn[p.offset] = pc.value;
    if (pc.num === PC(0x7e)) unit.slot = pc.value;
    if (pc.num === PC(0x7f) && unit.slot !== undefined && pc.value < 120) unit.banks[unit.slot] = pc.value;
    return [];
  },
});

export default def;
