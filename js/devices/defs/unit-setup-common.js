// def.unitSetup items shared by the editors of one family (the field: js/devices/generic/unit-setup.js).
// Names, values and pages are the units' own (their firmware's texts, else the owner's manual).

// ------------------------------------------------------------ Dave Smith Instruments / Sequential
const LIVE = 'live changes.';
/** SysEx reception (every read, send and store). */
export const dsiSysex = (where, name = 'MIDI SysEx', extra = {}) => ({ name, value: 'On', where, need: 'reading, sending and storing programs.', required: true, ...extra });
/** The one port the unit's SysEx uses. */
export const dsiCable = (name, value, where) => ({ name, value, where, need: 'reading, sending and storing programs.', required: true, more: 'The unit takes and sends SysEx on this port only: select the one connected to this computer.' });
export const dsiParam = (name, value, where) => ({ name, value, where, need: LIVE });
export const dsiControl = (name, where, need = LIVE) => ({ name, value: 'On', where, need });

const GLOBALS = 'GLOBALS, then its program button';
/** Prophet-6, OB-6, Trigon-6: their Globals rows have the same names. */
export const DSI_SIX_SETUP = [
  dsiCable('MIDI SysEx', 'MIDI or USB, the port in use', GLOBALS),
  dsiParam('Param Rcv', 'NRPN', GLOBALS),
];

// ------------------------------------------------------------ Access Virus
/** Virus A, B, C and their racks and keyboards. */
export const VIRUS_ABC_SETUP = [
  { name: 'MIDI DUMP RX', value: 'Enable', where: 'SYSTEM menu', need: 'sending whole sounds and Store.', more: 'Disable refuses every sound sent; the Force settings change where it is stored.' },
];
/** Virus TI, TI2 and Snow. The USB items matter on the MIDI sockets only. */
export const VIRUS_TI_SETUP = [
  { name: 'USB cable', value: 'unplugged', need: 'any answer: with USB connected the Virus answers over USB only.', required: true, when: 'on the MIDI sockets' },
  { name: 'USB MidiPort active', value: 'No', need: 'any answer on the MIDI sockets.', required: true, when: 'on the MIDI sockets', more: 'It is No after the Virus is switched on without USB.' },
  { name: 'Soft Thru', value: 'Off', where: 'CONFIG menu, MIDI pages', need: 'MIDI without echoes: everything sent comes back otherwise.', required: true, when: 'on the MIDI sockets' },
  { name: 'Play mode', value: 'not MIDI REMOTE', need: 'any answer on the MIDI sockets.', required: true, when: 'on the MIDI sockets', more: 'On the TI and TI2, SHIFT + CONFIG is what switches Remote mode on.' },
  { name: 'Receive Dump', value: 'Enable', where: 'CONFIG menu, Receive MIDI Dump page', need: 'sending whole sounds and Store.', more: 'Disable refuses every sound sent; the To Bank settings change where it is stored.' },
];

// ------------------------------------------------------------ Korg
/** microX and X50. */
export const KORG_X_SETUP = [
  { name: 'MIDI Filter "Exclusive"', value: 'checked', where: 'GLOBAL 1: MIDI page', need: 'everything this editor reads and sends.', required: true },
  { name: 'Memory Protect', value: 'unchecked', where: 'GLOBAL 0: System, Preference page', need: 'Store, for each kind of data (Program, Combination, Song...).' },
  { name: 'MIDI Clock', value: 'Ext-MIDI or Ext-USB, the port in use', where: 'GLOBAL 1: MIDI page', need: 'Play of a song from here, in Sequencer mode.' },
];
/** Triton Le. */
export const KORG_TRITON_LE_SETUP = [
  { name: 'MIDI Filter "Exclusive"', value: 'checked', where: 'GLOBAL 2.1: MIDI page', need: 'everything this editor reads and sends.', required: true },
  { name: 'Memory Protect', value: 'unchecked', where: 'GLOBAL 1.1: System, Pref. page', need: 'Store, for each kind of data (Program, Combination, Song...).' },
  { name: 'MIDI Clock', value: 'External', where: 'GLOBAL 2.1: MIDI page', need: 'Play of a song from here, in Sequencer mode.' },
];

/** TR (Parameter Guide: GLOBAL 1.1 and 2.1; Operation Guide: USB). */
export const KORG_TR_SETUP = [
  { name: 'MIDI Filter "Exclusive"', value: 'checked', where: 'GLOBAL 2.1: MIDI page', need: 'everything this editor reads and sends.', required: true },
  { name: 'USB cable', value: 'unplugged', need: 'any answer on the MIDI sockets: MIDI OUT is silent while the TR sends over USB.', required: true, when: 'on the MIDI sockets' },
  { name: 'Memory Protect', value: 'unchecked', where: 'GLOBAL 1.1: System, Pref. page', need: 'Store, for each kind of data (Program, Combination, Song...).' },
  { name: 'Enable Program Change, Bank Change', value: 'checked', where: 'GLOBAL 2.1: MIDI page, MIDI Filter', need: 'Play, and selecting programs and combinations from here.' },
  { name: 'Bank Map', value: 'KORG', where: 'GLOBAL 1.1: System, Pref. page', need: 'Play of the right bank.' },
  { name: 'MIDI Clock', value: 'External, or Ext-USB over USB', where: 'GLOBAL 2.1: MIDI page', need: 'Play of a song from here, in Sequencer mode.' },
];

/** TRITON and TRITON STUDIO (their Parameter Guides: GLOBAL P0 and P1). */
export const KORG_TRITON_SETUP = [
  { name: 'MIDI Filter "Enable Exclusive"', value: 'checked', where: 'GLOBAL P1: MIDI', need: 'everything this editor reads and sends.', required: true, more: 'It is normally unchecked. In Global mode, use Update Global Setting afterwards, or it is lost at power off.' },
  { name: 'Memory Protect', value: 'unchecked', where: 'GLOBAL P0: Basic Setup, System Preference', need: 'Store and sending dumps: one setting for each kind of data.' },
  { name: 'Enable Program Change, Bank Change', value: 'checked', where: 'GLOBAL P1: MIDI, MIDI Filter', need: 'Play, and selecting programs and combinations from here.' },
  { name: 'Bank Map', value: 'KORG', where: 'GLOBAL P0: Basic Setup, System Preference', need: 'Play of the right bank.' },
  { name: 'MIDI Clock', value: 'External MIDI', where: 'GLOBAL P1: MIDI, MIDI Setup', need: 'Play of a song from here, in Sequencer mode.' },
];

/** TRITON Extreme (Parameter Guide: GLOBAL P0 and P1): the TRITON's, with a second clock source. */
export const KORG_TRITON_EXTREME_SETUP = KORG_TRITON_SETUP.map((x) => (x.name === 'MIDI Clock'
  ? { ...x, value: 'External MIDI, or External USB over USB', need: 'Play of a song from here, in Sequencer mode.' } : x));

/** TRITON-Rack (Parameter Guide: GLOBAL 1.1 and 2.1). */
export const KORG_TRITON_RACK_SETUP = [
  { name: 'MIDI Filter "Exclusive"', value: 'checked', where: 'GLOBAL 2.1: MIDI page', need: 'everything this editor reads and sends.', required: true, more: 'It is unchecked from the factory. In Global mode, press WRITE (Update Global Setting) afterwards, or it is lost at power off.' },
  { name: 'Memory Protect', value: 'unchecked', where: 'GLOBAL 1.1: System, Pref. page', need: 'Store and sending dumps: one setting for each kind of data.' },
  { name: 'Enable Program Change, Bank Change', value: 'checked', where: 'GLOBAL 2.1: MIDI page, MIDI Filter', need: 'Play, and selecting programs and combinations from here.' },
  { name: 'Bank Map', value: 'KORG', where: 'GLOBAL 1.1: System, Pref. page', need: 'Play of the right bank.' },
  { name: 'MIDI Clock', value: 'External', where: 'GLOBAL 2.1: MIDI page', need: 'Play of a multi from here, in Multi mode.' },
];

/** KARMA (Parameter Guide: GLOBAL 1.1 and 2.1). */
export const KORG_KARMA_SETUP = [
  { name: 'MIDI Filter "Exclusive"', value: 'checked', where: 'GLOBAL 2.1: MIDI page', need: 'everything this editor reads and sends.', required: true, more: 'It is normally unchecked. In Global mode, press REC/WRITE (Update Global Setting) afterwards, or it is lost at power off.' },
  { name: 'Memory Protect', value: 'unchecked', where: 'GLOBAL 1.1: System, Pref. page', need: 'Store and sending dumps: one setting for each kind of data.' },
  { name: 'Enable Program Change, Bank Change', value: 'checked', where: 'GLOBAL 2.1: MIDI page, MIDI Filter', need: 'Play, and selecting programs and combinations from here.' },
  { name: 'Bank Map', value: 'KORG', where: 'GLOBAL 1.1: System, Pref. page', need: 'Play of the right bank.' },
  { name: 'MIDI Clock', value: 'External', where: 'GLOBAL 2.1: MIDI page', need: 'Play of a song from here, in Sequencer mode.' },
];

// ------------------------------------------------------------ Roland
/** The SYSTEM-8 and its plug-outs. */
export const SYSTEM8_SETUP = [
  { name: 'Rx Prog Chg and Rx Bank Sel', value: 'ON', where: 'SYSTEM settings, MIDI Rx', need: 'Play, and selecting patches from here.' },
];
