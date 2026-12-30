// Roland's arrangers as GS sound modules, from their owner's manuals alone (docs/devices/roland-gs-arrangers.md):
//   gsArranger   E-15, E-35, E-70, RA-90 (1991): the Sound Canvas of the first generation (roland-sc-common.js)
//   withStyles   the arranger page (roland-e96-arranger.js) before the pages of a GS definition: RA-800, G-1000, EM-2000
import { dt1 } from '../../core/midi/roland.js';
import * as SC_DATA from './roland-sc-data.js';
import { soundCanvas } from './roland-sc-common.js';
import { arrangerPage } from './roland-e96-arranger.js';

const KITS = ['STANDARD', 'ROOM', 'POWER', 'ELECTRONIC', 'TR-808', 'JAZZ', 'BRUSH', 'ORCHESTRA'];
const PART_LIST = '1 chords and Basic channel, 2 Manual Bass, 3 Lower, 4 Upper 1, 5 to 7 Accompaniment 1 to 3, 8 Accompaniment Bass, 9 received only, 10 drums and styles, 11 sound effects';

/** banks: the tone banks of the SC-55 that the manual lists; panel: the manual prints the GS mode switch. */
export function gsArranger({ id, name, banks, panel = true, upper2 = true, extra = [] }) {
  const base = SC_DATA.UNITS.sc55, TONES = [SC_DATA.TONES[0].map((list) => list.filter(([b]) => banks.includes(b)))];
  // the name that the unit gives in its settings is not known
  const system = `${base.system.slice(0, 16)}${'20'.repeat(16)}${base.system.slice(48)}`;
  const SC = soundCanvas({
    id, name, generation: 1, data: { ...base, tones: 0, ident: '', system, kits: base.kits.filter(([, n]) => KITS.includes(n)) }, pools: { ...SC_DATA, TONES },
    coverage: `Edits the GS sound module of the ${name}: 16 parts, both drum maps, reverb, chorus and master settings. Made from the owner's manual, not checked on a unit: reading may not work. Styles, user programs and songs are not included.`,
    ...(panel && { unitSetup: [{ name: 'GS mode', value: 'On', where: 'Hold [MIDI SELECT] while you switch on', need: 'all pages.', required: true, more: 'The GS reset button on these pages switches it on too. In GS mode the arranger does not play.' }] }),
  });
  const { probe, ...def } = SC.def;
  const LEAVE = {
    label: 'Leave GS mode', title: 'Back to the arranger', sends: true,
    run: async (api) => { if (!(await api.confirm('Leave GS mode', `The ${name} goes back to its arranger with the settings of its panel.`, 'Leave'))) return false; api.send(dt1([0x42], api.ctx?.deviceId ?? 0x10, [0x40, 0, 0x7f], [0x7f])); return true; },
  };
  return {
    ...def, fromDocs: true,
    midiNotes: [`Channels of the arranger from the factory: ${PART_LIST}${upper2 ? ', 13 Upper 2' : ''}.`, ...extra],
    objects: def.objects.map((o) => ({ ...o, ...(o.sendAll && { sendAll: { ...o.sendAll, memory: false } }), autoLoad: false, fetchOnOpen: false, actions: [...o.actions, LEAVE], note: `${o.note ? `${o.note} ` : ''}GS reset switches the ${name} to GS mode.` })),
    _GS: SC.GS,
  };
}

/** A GS definition with the arranger page in front. */
export function withStyles(def, { name, styles, midiNotes = [] }) {
  const arranger = arrangerPage({ name, styles }), unit = def.simulate;
  return {
    ...def, midiNotes: [...(def.midiNotes ?? []), ...midiNotes], objects: [arranger, ...def.objects],
    simulate: () => { const u = unit(); u.state.arranger = arranger.init(); return { ...u, handle: (raw, ...x) => { if (raw[0] !== 0xf0) { u.state.arranger = arranger.receive(raw, u.state.arranger) ?? u.state.arranger; return null; } return u.handle(raw, ...x); } }; },
  };
}
