// Roland Atelier organs of 2005-2009: the GS sound source behind MIDI IN, 16 parts, two drum maps, reverb, chorus and an insertion effect
// (roland-gs-piano.js over roland-gs.js). roland-at300.js is the AT-300 / AT-100 / AT-75, roland-at900.js the AT-900 / AT-800 / AT-900C. An
// organ takes these settings and never sends them. The page Keyboards (roland-atelier-keys.js) has the organ's own voices, for MIDI IN Mode 2.
// Read from their OS and checked by running it (tools/roland/atelier, tests/roland-at300-emu.test.js, tests/roland-at900-emu.test.js).
// Notes: docs/devices/roland-at300.md.
import { fromBase64 } from '../../core/mainlib/format.js';
import { GS_MODEL, PART_SIZE, MAP_SIZE } from './roland-gs.js';
import { soundCanvas } from './roland-sc-common.js';
import { gsPiano } from './roland-gs-piano.js';
import { atelierKeys } from './roland-atelier-keys.js';

const DEV = 0x10, MODE2 = { 0x17: 4, 0x18: 5 };
/** @param o { id, name, data: one of the data files, model: the organ's number in its identity answer, small: see roland-atelier-keys.js, coverage, unitSetup, midiNotes } */
export function atelier({ id, name: NAME, data, model, small, coverage, unitSetup, midiNotes }) {
  const model2 = MODE2[model];
  const { pools, UNIT, FREE_KIT, MIDI_TONES, EFFECTS, EFX_TEXTS } = data;
  const SC = soundCanvas({
    id, name: NAME, data: UNIT, pools, generation: 2, ident: /^$/, unitSetup: [], coverage: '',
    options: { voices: 128, fallback: true, kitRound: 0x40, bendMin: 0x40, voiceLimit: false, receiveBankLsb: true },
  });
  /** A map that no part plays goes to the first of the drum kits, "V-JazzBrush". */
  const freeMap = fromBase64(FREE_KIT);
  /** Its GS reset leaves tuning, key shift, pan and the insertion effect as they are, and a drum map that no part plays: the button sets them too. */
  const resetMessages = (set, reset) => [set([0x40, 0x10, 0x15], [1]), set([0x40, 0x11, 0x15], [2]), reset, set([0x40, 0, 0], [0, 4, 0, 0]), set([0x40, 0, 5], [0x40]), set([0x40, 0, 6], [0x40]),
    set([0x40, 3, 0], [0, 0]), set([0x40, 3, 3], Array(22).fill(0)), set([0x40, 3, 0x1b], [0, 0, 0, 0])];
  const GSP = gsPiano({ name: NAME, family: `${id}-effect`, SC, MIDI_TONES, EFFECTS, EFX_TEXTS, resetMessages, effectStays: false, freeMap, firstDrums: (d) => { d.set(freeMap, MAP_SIZE); return d; } });
  const { ONE } = GSP, KEYS = atelierKeys({ name: NAME, small });

  function simulate() {
    const gs = ONE.def.simulate(), fx = GSP.demoEffect(), st = { ...gs.state, ...fx.x, keys: KEYS.T.init() }, inUse = () => { const f = Array.from({ length: 16 }, (_, b) => st.gs.parts[b * PART_SIZE + 5] & 0x30); return [f.includes(0x30), f.includes(0x10)]; };
    st.gs.drums.set(freeMap, MAP_SIZE);
    return {
      state: st,
      handle(b) {
        if (b[0] !== 0xf0) return null;
        if (b[1] === 0x7e && b[3] === 6 && b[4] === 1) return b[2] === DEV || b[2] === 0x7f ? [Uint8Array.from([0xf0, 0x7e, DEV, 6, 2, 0x41, 0x42, 0, 0, model, 1, 1, 0, 0, 0xf7])] : null;
        if (KEYS.is(b)) { KEYS.take(st.keys, KEYS.is(b)); return null; }
        if (fx.take(b)) return null;
        const before = inUse(), maps = st.gs.drums.slice(), kept = [0, 1, 5, 6].map((i) => st.gs.system[i]), out = gs.handle(b), now = inUse();
        if (b[4] === 0x12 && b[5] === 0x40 && !b[6] && b[7] === 0x7f && b[8] !== 0x7f) { // what a GS reset leaves; the parts go out of the effect
          [0, 1, 5, 6].forEach((i, k) => { st.gs.system[i] = kept[k]; }); st.gs.drums.set(before[1] ? freeMap : maps.subarray(MAP_SIZE), MAP_SIZE); st.types.fill(0); st.effect.fill(0, 32);
        } else for (const m of [0, 1]) if (before[m] && !now[m]) st.gs.drums.set(freeMap, m * MAP_SIZE);
        return out;
      },
    };
  }

  const def = {
    ...ONE.def,
    simulate,
    coverage,
    sysex: { manufacturer: [0x41], model: GS_MODEL, deviceIdDefault: DEV }, deviceId: false,
    // MODE 1: F0 7E 10 06 02 41 42 00 00 <model> xx 01 00 00 F7. MODE 2: 62 in place of 42, 04 for the AT-900 family and 05 for the AT-300 family
    identity: (raw) => raw[1] === 0x7e && raw[3] === 6 && raw[4] === 2 && raw[5] === 0x41 && !raw[7] && !raw[8] && ((raw[6] === 0x42 && raw[9] === model) || (raw[6] === 0x62 && raw[9] === model2)),
    unitSetup,
    recognise: (raw) => GSP.recognise(raw) || !!KEYS.is(raw), isOwn: (raw) => GSP.recognise(raw) || !!KEYS.is(raw), isRequest: SC.def.isRequest, describe: (raw) => KEYS.describe(raw) ?? GSP.describe(raw),
    libraryItems(msgs) {
      const own = msgs.filter(KEYS.is), data = own.length ? KEYS.fromMessages(own) : null;
      return [...GSP.libraryItems(msgs.filter((m) => !KEYS.is(m))), ...(data ? [{ key: 'keys', label: 'Keyboards', name: '', object: 'keys', data, msgs: own }] : [])];
    },
    objects: [...GSP.objects, KEYS.page],
    midiNotes,
  };
  return { def, _test: { ...GSP, KEYS, ANSWER: { family: [0x42, 0], model: [0, model] }, follow: ONE.follow } };
}
