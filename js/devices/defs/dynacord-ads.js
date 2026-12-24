// Dynacord ADS and ADS-K (software 2.00 of 1990): a digital sampler, 8 channels a mix, 20 sample groups of three samples a sound; the ADS-K
// has a keyboard. Read from their own software (68000), run in an emulator (tools/dynacord/check_ads.mjs); no unit was connected.
// The editor itself is dynacord-mixes.js, its bytes and messages dynacord-ads-data.js; docs/devices/dynacord-ads.md.
import * as D from './dynacord-ads-data.js';
import { dynacord } from './dynacord-mixes.js';

const { upTo } = D;
/** Insert or delete a sample group, as the unit's own two pages do. */
const groupAction = (M, insert) => ({
  label: insert ? 'Insert sample group…' : 'Delete sample group…', title: insert ? 'A copy of a group before it: set the High keys next' : 'The groups after it move down',
  run: async (api) => {
    const last = (c) => upTo(M.ZONES).map((i) => i + 1).filter((z) => M.zoneShown(api.data, c, z)).at(-1) ?? 1;
    const f = await api.form(insert ? 'Insert sample group' : 'Delete sample group', [
      { key: 'channel', label: 'Channel', type: 'select', value: 0, options: upTo(M.CHANNELS).map((c) => ({ value: c, label: `${c + 1}: ${M.drumName(api.data, c) || 'no sound'} (${last(c)} group${last(c) > 1 ? 's' : ''})` })) },
      { key: 'zone', label: insert ? 'Before group' : 'Group', type: 'select', value: 1, options: upTo(M.ZONES - 1).map((i) => ({ value: i + 1, label: String(i + 1) })) },
    ], insert ? 'Insert' : 'Delete', insert ? 'Group 20 is lost if it is used.' : 'Its samples leave the sound; they stay in memory.');
    if (!f) return;
    const c = Number(f.channel), d = (insert ? M.insertZone : M.deleteZone)(api.data, c, Number(f.zone));
    api.setData(d); api.send([M.writeMsg(c + 1, 0, M.channelBytes(d, c)), M.applyMsg(c + 1)]);
  },
});
const demo = (M) => () => ['DEMO KEYS', 'DEMO LOW', 'DEMO SPLIT'].map((n, i) => {
  const d = M.initMix(); M.mixName.set(d, n);
  upTo(2).forEach((c) => { M.setDrumName(d, c, `${n.slice(5)} ${c + 1}`); M.write(d, c, 'pan', 10 * c - 5); M.write(d, c, 'octave', i === 1 ? -1 : 0); M.write(d, c, 'z1softSample', 1 + i + c); });
  if (i === 2) upTo(3).forEach((z) => { M.write(d, 0, `z${z + 1}high`, [47, 71, 127][z]); M.write(d, 0, `z${z + 1}softSample`, z + 2); for (const w of ['soft', 'medium', 'loud']) { M.write(d, 0, `z${z + 1}${w}Volume`, 50); M.write(d, 0, `z${z + 1}${w}Ref`, 36 + 24 * z); } for (const w of ['medium', 'loud']) M.write(d, 0, `z${z + 1}${w}From`, 15); });
  return d;
});
export function build(k) {
  const M = { ...D, ...D.make(k) }, NAME = k ? 'ADS-K' : 'ADS';
  return dynacord(M, {
    ids: [D.IDS[k ? 1 : 0], D.IDS[k ? 0 : 1]], NAME, unit: `Dynacord ${NAME}`, thing: 'sound', long: 1.6, scan: 20, demo: demo(M),
    coverage: `Edits every setting of the 8 channels of a mix and its sounds, live, with their 20 sample groups; tuning, MIDI and controller settings, the chain, and the name, tuning and loops of samples. Reads, stores with a check and dumps the 50 mixes. Needs software 2.00. Sample contents and disks are left alone. From its own operating system; checked against that running in an emulator, never on a unit.`,
    // (with 100 sounds its list has no end mark, and the answer runs on through the memory after it)
    noNames: 'No list of names. The unit must show its MIX page; with all 100 sounds used it sends no valid list.',
    initTitle: 'Two sounds on the built-in sine wave', copyToo: 'MIDI channel and keys too', leave: /\.(midi|low|high|mute|keyboard|midiIn|midiOut|ctrlOut|z\d+(low|high))$/,
    columns: { before: [], after: ['Low key', 'High key', ...(k ? ['Keyboard', 'MIDI in', 'MIDI out', 'MIDI controls out'] : []), 'Volume', 'Pan', 'Mute'] },
    actions: () => [groupAction(M, true), groupAction(M, false)],
    times: { choose: 210, mix: 210, one: 25, all: 115, sound: 15 }, // measured 126-190, 129-190, 20, 106, 12
    versions: `Its page DYNACORD ${NAME}, VERSION shows it.${k ? '' : ' 1.18 and 1.25 know no editor messages.'}`,
    midiNotes: [
      `Notes play the channels on their MIDI channel between Low key and High key; the controllers are chosen on the Settings page.`,
      'Program change 0-50 chooses mixes 00-50 (00 is a blank one); with Chain mode on it chooses a step of the chain.',
      'Samples go in and out as MIDI sample dumps while the unit shows REQUEST SAMPLE or SEND SAMPLE.',
      k ? 'No message carries its SysEx channel or its KEYBOARD SCALING page: set them on the unit.' : 'No message carries its SysEx channel or its TEST SWITCH page: set them on the unit.',
    ],
  });
}
export default build(false);
