// The 16 user tunings of the Prophet 12, the Pro 2 and the Prophet Rev2: MIDI Tuning Standard bulk dumps (the message and
// its data: oberheim-ob6-tuning.js), which their manuals do not name. Each OS was run in its emulator with these messages
// (tools/sequential/check_dsi_tunings.mjs): a dump is written into its slot in the flash (only that slot changes) and
// selected as the Alt Tuning global (value = slot, shown on the unit as slot + 1: "1." is equal temperament). A dump cut
// short stores nothing; the checksum is not looked at. The OS does not check the slot: over 16 it writes past its buffer,
// so such a dump is never sent (skip). No unit sends a tuning back.
import { TUNING_SIZE, TUNING_PARAMS, TUNING_LAYOUT, TUNING_PRESETS, tuningInit, tuningFrame, isTuning, decodeTuning, tuningName, setTuningName, tuningItem,
  tuningToCommon, tuningFromCommon } from './oberheim-ob6-tuning.js';

export const TUNING_SLOTS = 16;
const goodSlot = (d) => d[0] >= 1 && d[0] <= TUNING_SLOTS;
/** A tuning for the page: a slot the unit does not have becomes slot 1. */
const inSlot = (d) => { const x = Uint8Array.from(d); if (!goodSlot(x)) x[0] = 1; return x; };

/**
 * unit: the name in texts; family: the translators' own family; select: how equal temperament comes back, in words;
 * restore: where the maker's own tunings are, when there is a file (a sentence, optional).
 */
export function dsiTunings({ unit, family, select, restore = '' }) {
  const own = `The ${unit} cannot send its tunings back, so the editor cannot keep a copy of the old one.${restore ? ` ${restore}` : ''}`;
  const toCommon = (d) => { const c = tuningToCommon(d); return { ...c, extra: { ...c.extra, family, model: family } }; };
  const fromCommon = (c, base) => tuningFromCommon(c?.extra?.family === family ? { ...c, extra: { ...c.extra, family: 'oberheim-ob6' } } : c, base);
  const slotText = (n) => `Tuning ${n} (shown as "${n + 1}.")`;
  const params = TUNING_PARAMS.map((p) => (p.key === 'slot' ? { ...p, options: Array.from({ length: TUNING_SLOTS }, (_, i) => [i + 1, slotText(i + 1)]),
    help: `The user tuning that this one replaces on the ${unit}. Sending it also selects it.` } : p));
  const question = (data) => `This replaces ${slotText(data[0])} on the ${unit} and selects it. ${own}`;
  return {
    isTuning,
    /** Why a message must not go: a slot the unit does not have. */
    skip: (raw) => (isTuning(raw) && !goodSlot(raw.slice(5, 6)) ? `tuning for a slot the ${unit} does not have` : null),
    /** The Branch Library's question before tunings go. */
    sendQuestion(msgs) {
      const n = new Set(msgs.filter((m) => isTuning(m)).map((m) => m[5])).size;
      return n ? { title: 'Write tunings', text: `This replaces ${n === 1 ? 'a user tuning' : `${n} user tunings`} on the ${unit}. ${own}`, ok: 'Write' } : null;
    },
    describe: (raw) => { const { slot, data } = decodeTuning(raw); return `${unit} user tuning ${slot} ${tuningName(data)}`; },
    item: (msgs, i) => { const t = tuningItem(msgs, i); return { ...t, data: inSlot(t.data), label: `User tuning ${msgs[i][5]}` }; },
    /** The demo unit: stores and selects (st.tunings, setGlobal(slot)). */
    take(st, raw, setGlobal) {
      const { slot, data } = decodeTuning(raw);
      if (!goodSlot(data)) return;
      (st.tunings ||= new Map()).set(slot, data);
      setGlobal(slot);
    },
    object: {
      key: 'tuning', page: 'Alt Tunings', icon: '♯', label: 'User tuning', size: TUNING_SIZE, init: tuningInit, params, cols: 4, layout: TUNING_LAYOUT,
      name: tuningName,
      nameField: { length: 16, help: `16 characters, ASCII 32-126. The ${unit} shows them after the tuning's number.`, get: tuningName, set: (d, t) => setTuningName(Uint8Array.from(d), t) },
      notLive: true,
      warning: () => `The ${unit}'s manual does not describe this function: it was found in the OS. ${own} ${select}`,
      groupInfo: { 'Alt Tuning': { note: 'The pitch of each key: a note and cents above it. Middle C is note 60.' } },
      sendAll: { memory: true, label: 'Send to the slot', title: `Writes this tuning into its slot on the ${unit} and selects it`, question, build: (data) => tuningFrame(inSlot(data)) },
      actions: TUNING_PRESETS.map(([label, title, make]) => ({ label, title: `${title} (not sent until you press Send to the slot)`, run: (api) => api.setData(make(api.data)) })),
      toSyx: (data) => tuningFrame(inSlot(data)),
      fromSyx: (msgs) => { for (const m of msgs) if (isTuning(m)) return inSlot(decodeTuning(m).data); return null; },
      patchKinds: ['tuning', 'microtuning', 'microtune-oct', 'microtune-full', 'temperament'],
      toCommon, fromCommon,
    },
  };
}
