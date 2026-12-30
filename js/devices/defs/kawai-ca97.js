// Kawai CA97 digital piano, and with make('ca67') the CA67 (docs/devices/kawai-ca97.md). Read from their programs (1.10) and checked by running them
// (tools/kawai/ca97_machine.py, tests/kawai-ca97-*-emu.test.js), not on hardware.
//
// The Virtual Technician settings go live and are reported on request. Mode, sounds, balance, split point, tuning and MIDI settings go live too,
// but the unit reports them only when they change on its panel. Everything else of a registration goes with a file of its USB memory.
import { downloadBlob, pickFiles } from '../../core/ui/dom.js';
import * as F from './kawai-ca97-data.js';
import * as P from './kawai-ca97-params.js';
import { translator } from './kawai-ca97-translate.js';

const FILES = '.km1,.km3,.km6', u8 = (d) => Uint8Array.from(d), nowhere = {}, S = F.S;

export function make(key) {
  const M = F.MODELS[key], NAME = M.name, PARAMS = P.params(M), states = new WeakMap(), stateOf = (ctx) => { const k = ctx?.data ?? nowhere; if (!states.has(k)) states.set(k, { list: null, banked: false, asked: -1e9 }); return states.get(k); };
  const starts = (b, ...head) => head.every((v, i) => b[i] === v), own = (b) => starts(b, 0xf0, 0x40) && b[4] === 4, report = (b) => own(b) && b[5] === 0x0e, end = (b) => report(b) && b[3] === 3;

  // ---------------------------------------------------------------- files
  const save = (api, bytes, name) => (api.download ?? downloadBlob)(bytes, name), fileName = (s) => String(s).replace(/[^A-Za-z0-9 _+-]/g, '_').trim();
  async function open(api) {
    const [f] = await (api.pickFiles ?? pickFiles)(FILES, false) ?? []; if (!f) return; const got = F.readFile(u8(new Uint8Array(await f.arrayBuffer())), M);
    if (!got) throw new Error(`${f.name} is no registration file of the CA97 or CA67.`); if (got.kind !== 3) { api.g.setObjectData('sound', got.list[0]); return; }
    stateOf(api.ctx).list = got.list; for (const e of ['names', 'object']) api.g.emit?.(e, 'sound'); api.toast?.(`${F.COUNT} registrations opened. Choose one in the list.`, 'good', 4000);
  }
  const none = 'Open a file with all registrations first (.KM3)', at = (b, i) => Number(b) * 8 + i;
  const slots = {
    label: 'Registrations', banks: [[0, 'Bank A'], [1, 'Bank B']], count: 8, slotLabel: (b, i) => F.PLACES[at(b, i)], name: F.nameOf, scannable: () => false, writable: (_b, ctx) => !!stateOf(ctx).list,
    names: (b, ctx) => stateOf(ctx).list?.slice(at(b, 0), at(b, 8)).map(F.nameOf) ?? null, cannotRead: (_b, _i, ctx) => (stateOf(ctx).list ? null : none),
    fetch: async (api, b, i) => { const l = stateOf(api.ctx).list; if (!l) throw new Error(`${none}.`); return u8(l[at(b, i)]); },
    store: (b, i, ctx, d) => { const l = stateOf(ctx).list; if (!l) throw new Error(`${none}.`); l[at(b, i)] = P.filled(d, M); return []; },
    storeQuestion: (b, i, ctx) => { const was = stateOf(ctx).list?.[at(b, i)]; return `Replace registration ${F.PLACES[at(b, i)]}${was ? ` (${F.nameOf(was)})` : ''} in the opened file?`; },
    note: 'No message stores a registration. Open the file of all registrations here, change it, save it and load it from the USB menu of the unit.',
  };

  // ---------------------------------------------------------------- the page
  const ONLY_FILE = 'No message sets these: they go with a registration file.', QUIET = `The ${NAME} does not report these: "?" until you set them here or on its panel. A "?" is not sent.`;
  const sound = {
    key: 'sound', page: 'Registration', icon: '♪', label: 'Registration', size: F.SIZE, init: () => P.forget(F.init(M)), fetchOnOpen: false, params: PARAMS, sections: P.SECTIONS, cols: 3, name: F.nameOf, category: () => 'keyboards',
    nameField: { length: 16, help: 'Up to 16 characters: letters, digits and signs', set: F.setName, get: F.nameOf },
    fetch: async (api) => {
      const d = u8(api.data ?? P.forget(F.init(M))); let n = 0; stateOf(api.ctx).asked = Date.now();
      await api.g.client.request(u8(P.READ), { collect: (_m, raw) => { const b = [...raw]; if (report(b) && b[3] === 0x10 && P.apply(b, d, M)) n++; return report(b) && !end(b); }, match: (_m, raw) => end([...raw]), timeout: 4000 });
      if (!n) throw new Error(`The ${NAME} did not send its settings.`); return d;
    },
    receive: (raw, d, ctx) => {
      const b = [...raw], o = u8(d), s = stateOf(ctx); if ((b[0] & 0xf0) === 0xb0 && !b[1]) { s.banked = true; return null; } if ((b[0] & 0xf0) === 0xc0) { const was = s.banked; s.banked = false; return !was && P.program(o, b[1], M) ? o : null; }
      if (!own(b) || b[3] !== 0x10 || !P.apply(b, o, M)) return null;
      // a report that nobody asked for begins with the smart mode: a new sound or registration on the panel, without its number
      return report(b) && b[7] === 0x1b && Date.now() - s.asked > 4000 ? P.forgetSounds(o) : o;
    },
    sendParam: (p, _v, d, ctx) => { if (p.reads) stateOf(ctx).asked = Date.now(); const l = P.messagesFor(PARAMS, p, d, ctx?.channel); return l.length ? Object.assign(l, { sendKey: `sound:${p.block ?? p.key}` }) : []; },
    sendAll: { label: 'Send', memory: false, title: 'All settings that go over MIDI, without those shown as "?". Nothing is stored in the unit', build: (d, ctx) => P.all(PARAMS, d, ctx?.channel) },
    groupInfo: { Sounds: { note: QUIET }, Pitch: { note: 'Transpose goes only with a registration file.' }, Reverb: { note: ONLY_FILE }, Effect: { note: ONLY_FILE }, 'Tone control': { note: ONLY_FILE }, MIDI: { note: 'The channel goes only with a registration file. Choose the channel that this editor uses in the MIDI settings.' } },
    note: 'Virtual Technician, mode, sounds and tuning sound at once. After Read the unit reports its settings, but no longer which sound is chosen on its panel. Reverb, effect and tone control go with a file: save it here and load it from the USB menu of the unit. The unit forgets changes when it is switched off.',
    actions: [
      { label: 'Open file', sends: false, title: 'One registration (.KM6), all 16 (.KM3) or the startup setting (.KM1) of a CA97 or CA67', run: open },
      { label: 'Save file', sends: false, title: `This registration as a .KM6 file, for the USB menu of the ${NAME}. A setting shown as "?" gets its plain value`, run: async (api) => save(api, F.writeFile(6, [P.filled(api.data, M)], M), `${fileName(F.nameOf(api.data)).slice(0, 12) || NAME}.KM6`) },
      { label: 'Save all', sends: false, title: 'All 16 registrations of the opened file as a .KM3 file', run: async (api) => { const l = stateOf(api.ctx).list; if (!l) throw new Error(`${none}.`); save(api, F.writeFile(3, l, M), 'All_Regist.KM3'); } },
    ],
    toSyx: null, slots, ...translator({ id: M.id, key, name: NAME, sounds: M.sounds, filled: (d) => P.filled(d, M) }),
  };

  // ---------------------------------------------------------------- demo unit
  function simulate() {
    const mem = { d: F.init(M) };
    return { mem, handle(raw) {
      const b = [...raw]; if ((b[0] & 0xf0) === 0xc0) { if (mem.d[S] !== 3 && !mem.d[S + 0x22]) P.program(mem.d, b[1], M); return []; } if ((b[0] & 0xf0) === 0xb0) { if (b[1] === 122) mem.d[S + 0x20] = b[2] >= 64 ? 1 : 0; return []; }
      if (!starts(b, 0xf0, 0x40) || b[5] !== 2 || (b[2] !== 0x7f && b[2] !== mem.d[S + 0x1e])) return null; if (b[4] === 4 && b[3] === 0x30) { if (b[6] === 0 && b[7] < 3) mem.d[S + 0x22] = b[7]; return []; }
      if (b[3] === 2 && b[4] === 8 && b[6] === 0x50 && b[7] === 0x7f) return [...P.reported(PARAMS, mem.d), [0xf0, 0x40, 0, 3, 4, 0x0e, 0x50, 0x7f, 0x7f, 0xf7]]; P.apply(b, mem.d, M); return [];
    } };
  }
  const itemsOf = (got, name) => (got?.list ?? []).map((data, i, l) => ({ object: 'sound', name: l.length > 1 ? `${F.PLACES[i]} ${F.nameOf(data)}` : F.nameOf(data) || name, data }));
  return {
    coverage: 'Edits all settings of a registration: Virtual Technician with its user tables, mode, sounds, balance, split point, tuning and MIDI live; reverb, effect, tone control and the 16 registrations as files of its USB memory. Built from the unit\'s own program.',
    sysex: 0x40, deviceId: false, identity: false, sds: false, minGap: 10, gapAfter: P.pause, speedTest: { only: true }, // too fast, and the unit loses settings isOwn: (b) => own([...b]) && (b[5] === 0x0e || b[5] === 2), isRequest: () => false, recognise: () => false,
    unitSetup: [{ name: 'Program changes', value: 'end with the first Read', where: 'Read makes the unit report its settings instead, until it is switched off.', need: 'reading the settings.', required: true }, { name: 'MIDI cables', value: 'USB to Host, or MIDI IN and OUT', where: 'Both directions, for reading the Virtual Technician settings.', need: 'reading the settings.', required: true }, { name: 'Transmit PGM #', value: 'On', where: 'Function menu, 4. MIDI Settings', need: 'the editor to follow sounds chosen on the panel, before the first Read.' }],
    readFile: (name, bytes) => { const l = itemsOf(F.readFile(u8(bytes), M), name); return l.length ? l : null; },
    files: [{ kind: M.id, label: `${NAME} file`, accept: FILES, ext: '.km6', identify: (bytes, name) => { const got = F.readFile(u8(bytes), M); return got && got.model === M ? { name: String(name).replace(/\.[^.]*$/, '') || NAME, notes: [`${got.list.length} registration${got.list.length > 1 ? 's' : ''}`] } : null; }, patches: (bytes) => itemsOf(F.readFile(u8(bytes), M), '') }],
    midiNotes: ['Program changes 1 to ' + M.sounds.length + ' choose the sounds, without bank select, while multi-timbral mode is off or On 1.', 'In four hands mode the unit ignores program changes; the editor leaves that mode first.', 'A file of the other model is converted as the unit does it: a sound it does not have becomes a similar one.'],
    simulate, objects: [sound], _test: { simulate, PARAMS, model: M },
  };
}
export default make('ca97');
