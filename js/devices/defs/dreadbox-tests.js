// The device tests of the Dreadbox editors (Typhon, Nymphes) that ask the person what the unit did: play notes,
// a knob on the unit, the cutoff by CC, a preset by program change. Neither unit sends its edit buffer, so these are
// the only facts about its settings (channel, CC In, PC In) that a report can hold.
import { dialog, h } from '../../core/ui/dom.js';

export const TEST_TIMES = { note: 600, gap: 150, knob: 20000, step: 100 };
export const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
const ch = (t) => (t.ctx?.channel ?? 0) & 15;
const askPerson = (title, text) => dialog(title, h('p', text), [{ label: 'No', value: false }, { label: 'Yes', value: true, primary: true }]);
const NOTES = [48, 52, 55];

/** One question of a test: (t.ask in the tests of the tests). */
export const ask = (t, text) => (t.ask ?? askPerson)('Device tests', text);
/** Hold one note while `during` runs. */
export async function withNote(t, n, during) {
  try { await t.api.send([0x90 | ch(t), n, 100]); await during(); } finally { await t.api.send([0x80 | ch(t), n, 0]); }
}

/**
 * unit: 'Typhon'; channel: where the MIDI channel is set; ccIn / ccOut / pcIn: where these are switched on;
 * cutoff: the CC of the cutoff; recall(i, ctx): the messages that select preset i; shows: the question for preset A2.
 */
export function personTests({ unit, channel, ccIn, ccOut, pcIn, cutoff, recall, shows }) {
  const on = (t) => `channel ${ch(t) + 1}`;
  return [
    { key: 'note', label: 'Play three notes and ask if you hear them', writes: false, run: async (t) => {
      for (const n of NOTES) {
        if (t.stop()) return { status: 'skip', detail: 'stopped' };
        await withNote(t, n, () => wait(TEST_TIMES.note));
        await wait(TEST_TIMES.gap);
      }
      return await ask(t, `Did the ${unit} play three notes?`) ? { status: 'pass', detail: `heard on ${on(t)}` }
        : { status: 'fail', detail: `not heard on ${on(t)}. The MIDI channel of the ${unit}: ${channel}` };
    } },
    { key: 'knob', label: `Move the cutoff on the ${unit} within 20 seconds`, writes: false, run: async (t) => {
      const seen = [], other = new Set();
      const off = t.g.transport.on('midi', (raw) => {
        if ((raw[0] & 0xf0) !== 0xb0) return;
        if ((raw[0] & 15) === ch(t)) seen.push([raw[1], raw[2]]); else other.add((raw[0] & 15) + 1);
      });
      try { for (let ms = 0; ms < TEST_TIMES.knob && !seen.length && !t.stop(); ms += TEST_TIMES.step) await wait(TEST_TIMES.step); } finally { off?.(); }
      if (seen.length) return { status: 'pass', detail: `controller ${seen[0][0]} arrived with value ${seen[0][1]}`, data: seen.slice(0, 20) };
      if (other.size) return { status: 'warn', detail: `controllers arrived on channel ${[...other].join(', ')}, not on ${ch(t) + 1}. Select that channel here.` };
      return { status: 'none', detail: `no controller arrived. The ${unit} sends them only with this setting: ${ccOut}` };
    } },
    { key: 'cutoff', label: 'Move the cutoff by MIDI while a note plays, and ask if the sound changes', writes: true,
      effect: 'The cutoff of the sound playing stays changed until you load the preset again. Nothing is stored.', run: async (t) => {
        await withNote(t, NOTES[0], async () => {
          for (const v of [127, 96, 64, 32, 8, 32, 64, 96, 127]) { await t.api.send([0xb0 | ch(t), cutoff, v]); await wait(TEST_TIMES.gap); }
        });
        return await ask(t, 'Did the sound become dull and then bright again?') ? { status: 'pass', detail: 'the cutoff followed: live changes work' }
          : { status: 'fail', detail: `no change heard on ${on(t)}. Live changes need this setting: ${ccIn}` };
      } },
    { key: 'program', label: 'Select preset A1, then A2, and ask if the unit follows', writes: true,
      effect: 'Another preset plays, and changes that you have not saved on the unit are lost. Nothing is stored.', run: async (t) => {
        for (const i of [0, 1]) { for (const m of recall(i, t.ctx)) await t.api.send(m); await wait(TEST_TIMES.note); }
        return await ask(t, shows) ? { status: 'pass', detail: 'program changes work' }
          : { status: 'fail', detail: `the preset did not change on ${on(t)}. Program changes need this setting: ${pcIn}` };
      } },
  ];
}
