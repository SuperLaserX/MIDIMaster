// Roland's arrangers E-96, E-86, RA-95, EM-15 and EM-10: the GS sound module of the Sound Canvas (roland-sc-common.js over roland-gs.js) and the
// arranger page. From their manuals alone (fromDocs): docs/devices/roland-e96.md, roland-em15.md.
import { dt1 } from '../../core/midi/roland.js';
import * as SC_DATA from './roland-sc-data.js';
import { soundCanvas } from './roland-sc-common.js';
import { arrangerPage } from './roland-e96-arranger.js';

export function intelligentSynth({ id, name, sameAs, tones, kitNames = null, extraKits = [], kits = null, actions = [], options, styles, switches, basic, programs, coverage, unitSetup, midiNotes }) {
  // kits: a list of its own, [program, name, notes]. Only the values of the first one are known (the standard set of the SC-50).
  if (kits) { kitNames = []; extraKits = kits; }
  const { NOTES } = SC_DATA, base = SC_DATA.UNITS.sc50, hex = (t) => Array.from(t.padEnd(16), (c) => c.charCodeAt(0).toString(16).padStart(2, '0')).join('');
  const data = { ...base, tones: 0, ident: '', kits: [...base.kits.filter(([, n]) => !kitNames || kitNames.includes(n)), ...extraKits.map(([pc, kit], i) => [pc, kit, NOTES.length + i, kits && i ? null : base.kits[0][3]])], system: base.system.slice(0, 16) + hex('') + base.system.slice(48) };
  const SC = soundCanvas({ id, name, data, pools: { ...SC_DATA, TONES: [tones], NOTES: [...NOTES, ...extraKits.map(([, , notes]) => notes)] }, generation: 2, sameAs, unitSetup, coverage, options: { receiveBank: false, voiceLimit: false, bendMin: 0x40, ...options } });
  const LEAVE = {
    label: 'Leave GS mode', title: 'Back to the arranger (the message "System Mode Set")', sends: true,
    run: async (api) => { if (!(await api.confirm('Leave GS mode', `The ${name} goes back to its arranger with the settings of its panel.`, 'Leave'))) return false; api.send(dt1([0x42], api.ctx?.deviceId ?? 0x10, [0x40, 0, 0x7f], [0x7f])); return true; },
  };
  const arranger = arrangerPage({ name, styles, switches, programs, basic }), { probe, ...def } = SC.def, unit = def.simulate;
  return {
    ...def, fromDocs: true, midiNotes,
    objects: [arranger, ...def.objects.map((o) => ({ ...o, ...(o.sendAll ? { sendAll: { ...o.sendAll, memory: false } } : {}), actions: [...o.actions, ...(o.key === 'gsParts' ? actions : []), LEAVE], note: `${o.note ? `${o.note} ` : ''}GS reset switches the ${name} to GM/GS mode.` }))],
    simulate: () => { const u = unit(); u.state.arranger = arranger.init(); return { ...u, handle: (raw, ...x) => { if (raw[0] !== 0xf0) { u.state.arranger = arranger.receive(raw, u.state.arranger) ?? u.state.arranger; return null; } return u.handle(raw, ...x); } }; },
    _test: { GS: SC.GS, arranger },
  };
}
