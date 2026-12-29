// Roland Sound Canvas, SC-55 generation (SC-55, SC-155, SCC-1, SC-55mkII, SC-50, SC-33, SCB-55): one definition over the
// GS engine (roland-gs.js), a few lines per unit. What differs between them was read from their ROMs and checked by running
// each unit's own OS (tools/roland/gs/, tests/roland-sc55-emu.test.js). Notes: docs/devices/roland-sc55.md.
//
//   soundCanvas({ id, name, data, generation, lcd, unitSetup, coverage, ... })
//     data         the unit's entry in roland-sc-data.js
//     generation   1: SC-55, SC-155 (24 voices, a missing variation plays the main tone, portamento controller);
//                  2: SC-55mkII, SC-50, SCB-55, SC-33 (28 voices, a missing variation is silent, receive bank select)
//     options      engine options that differ from the generation's
//     ownTune      the panel keeps a master tune of its own beside the one received
//     lcd          the display takes texts (model 45h)
//     sameAs       other units with the same tones, kits and limits (compatible.js)
//     ident        what the reply to the version request must look like
//     pools        lists of its own in place of those of roland-sc-data.js (RA-30); a kit whose values are not known has null for them
//     reverbs, choruses  names in place of the SC-55's

import { dt1, rq1, parseDt1 } from '../../core/midi/roland.js';
import { fromBase64 } from '../../core/mainlib/format.js';
import { gsModule, hexBytes, GS_MODEL } from './roland-gs.js';
import * as SC_DATA from './roland-sc-data.js';
import { pictureAction, PICTURE_AT } from './roland-sc-picture.js';

export const LCD_MODEL = [0x45], TEXT_SIZE = 32;
/** As the display names them (ALL page: Reverb, Chorus). */
export const REVERBS = ['Room1', 'Room2', 'Room3', 'Hall1', 'Hall2', 'Plate', 'Delay', 'PanDelay'];
export const CHORUSES = ['Chorus1', 'Chorus2', 'Chorus3', 'Chorus4', 'FbChorus', 'Flanger', 'SDelay', 'SDelayFb'];
/** Master tune: the frequency of A4 as the display rounds it. */
export const tuneText = (v) => `${(440 * 2 ** ((v - 1024) / 12000)).toFixed(1)} Hz`;

const GENERATION = {
  1: { voices: 24, portamentoCC: true, cutoffMax: 0x50 },
  2: { voices: 28, receiveBank: true, fallback: false, kitRound: 0 },
};
const dev = (ctx) => ctx?.deviceId ?? 0x10;

export function soundCanvas(cfg) {
  const { name, data: D } = cfg, { TONES, NOTES, VALUES, REVERB_PRESETS, CHORUS_PRESETS } = cfg.pools ?? SC_DATA;
  const kits = D.kits.map(([pc, kit, notes, values]) => ({ pc, name: kit, notes: NOTES[notes], values }));
  const GS = gsModule({
    id: cfg.id, name, tones: TONES[D.tones], kits, kitValues: (i) => (kits[i].values === null ? null : fromBase64(VALUES[kits[i].values])),
    reverbs: cfg.reverbs ?? REVERBS, choruses: cfg.choruses ?? CHORUSES, reverbPresets: REVERB_PRESETS, chorusPresets: CHORUS_PRESETS,
    system: hexBytes(D.system), drumPart: hexBytes(D.drumPart), part: hexBytes(D.part), tune: tuneText,
    voiceLimit: true, chain: true, ...GENERATION[cfg.generation], ...cfg.options,
    multiNote: 'Selecting a drum part\'s kit loads the kit\'s own values into its drum map.',
  });

  if (cfg.ownTune) GS.SYSTEM.find((p) => p.key === 'tune').help = `The pitch of A4 in Hz. The M. Tune page of the ${name} keeps showing its own value.`;

  // ------------------------------------------------------------------ the display
  const textMessage = (text, ctx) => dt1(LCD_MODEL, dev(ctx), [0x10, 0, 0], [...String(text ?? '').replace(/[^\x20-\x7e]/g, ' ').slice(0, TEXT_SIZE)].map((c) => c.charCodeAt(0)));
  const SHOW = {
    label: 'Show a text', title: `Show up to ${TEXT_SIZE} characters on the ${name}'s display`,
    run: async (api) => {
      const r = await api.form('Show a text', [{ key: 'text', label: 'Text', type: 'text', value: '' }], 'Send', `Up to ${TEXT_SIZE} characters; more than 16 scroll. It goes away by itself.`);
      if (r?.text) api.send(textMessage(r.text, api.ctx));
    },
  };
  const RESET = {
    label: 'GS reset', title: 'Every part, drum map and effect back to its starting value',
    run: async (api) => { if (await api.confirm('GS reset', `Every part, drum map and effect of the ${name} goes back to its starting value.`, 'Reset')) api.send(GS.reset(api.ctx)); },
  };
  const PICTURE = pictureAction(name, (bytes, ctx) => dt1(LCD_MODEL, dev(ctx), PICTURE_AT, bytes));
  const actions = cfg.lcd ? [RESET, SHOW, PICTURE] : [RESET];

  // ------------------------------------------------------------------ demo mode: the unit in memory
  function simulate() {
    const st = { device: 0x10, gs: GS.memory(), text: '' };
    return {
      state: st,
      handle(b) {
        if (b[0] !== 0xf0 || b[1] !== 0x41 || b[2] !== st.device || (b[4] !== 0x11 && b[4] !== 0x12)) return null;
        const addr = Array.from(b.slice(5, 8)), data = Array.from(b.slice(8, -2));
        if (b[3] === LCD_MODEL[0]) { if (cfg.lcd && b[4] === 0x12 && addr[0] === 0x10 && !addr[1]) st.text = String.fromCharCode(...data); return null; }
        if (b[3] !== GS_MODEL[0]) return null;
        if (b[4] === 0x12) { st.gs.write(addr, data); return null; }
        const size = data[0] * 16384 + data[1] * 128 + data[2];
        if (addr[0] === 0x40 && addr[1] >= 0x30 && addr[1] < 0x40 && !addr[2]) return size === 32 ? [dt1(GS_MODEL, st.device, addr, [...D.ident.padEnd(32)].map((c) => c.charCodeAt(0)))] : null;
        return st.gs.read(addr, size)?.map(([a, x]) => dt1(GS_MODEL, st.device, a, x)) ?? null;
      },
    };
  }

  const isLcd = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && raw[3] === LCD_MODEL[0];
  const def = {
    deviceIds: [cfg.id, ...(cfg.sameAs ?? [])],
    simulate,
    coverage: cfg.coverage,
    sysex: { manufacturer: [0x41], model: GS_MODEL, deviceIdDefault: 0x10 },
    identity: false, // no identity reply
    minGap: 40,
    unitSetup: cfg.unitSetup,
    probe: { bytes: (ctx) => rq1(GS_MODEL, dev(ctx), [0x40, 0x30, 0], 32), match: (raw) => { const p = parseDt1(raw, GS_MODEL, 3); return !!p?.ok && cfg.ident.test(String.fromCharCode(...p.data).trimEnd()); } },
    // only what gives a library item: the rest (a GS reset) stays stored SysEx
    recognise: (raw) => GS.carries(raw),
    isOwn: (raw) => GS.carries(raw),
    isRequest: (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && raw[3] === GS_MODEL[0] && raw[4] === 0x11,
    describe: (raw) => (isLcd(raw) ? 'Sound Canvas display' : GS.describe(raw)),
    libraryItems: GS.libraryItems,
    objects: GS.objects.map((o) => ({ ...o, actions })),
    fullDump: GS.REQUESTS.map((r) => ({ gap: 50, retry: 1, timeout: 2000, ...r })),
    requests: GS.REQUESTS.map(({ label, bytes }) => ({ label, bytes })),
  };
  return { def, GS, kits, simulate, textMessage };
}

/** The unit's settings this editor needs; `at`: where the panel has them. */
export const setupItems = (at, { rxOn = [], backup = true } = {}) => [
  { name: 'Rx SysEx', value: 'On', where: at, need: 'everything.', required: true },
  { name: 'Device ID', value: '17', where: 'ALL, then MIDI CH', need: 'everything.', required: true, more: 'Another number works too: set the same device ID on the Connect page, counted from 0 (17 is 16).' },
  { name: 'Rx GS Reset', value: 'On', where: at, need: 'the GS reset button.' },
  { name: 'Rx Inst Chg', value: 'On', where: at, need: 'selecting tones with program changes.' },
  ...rxOn,
  ...(backup ? [{ name: 'Backup', value: 'On', where: at, need: 'keeping your settings when it is switched off.' }] : []),
];
