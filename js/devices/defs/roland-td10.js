// Roland TD-10 (1997): V-Drums module, 12 inputs. 50 kits, 4 percussion groups, 4 trigger banks, 16 kit chains and the setup, over its own messages.
// Built from its owner's manual alone (roland-td10-model.js, docs/devices/roland-td-10.md); nothing ran in an emulator or on hardware.
// Shared with the TD-6 and TD-5: roland-td-early.js.
import * as P from './roland-td10-model.js';
import { tdEditor, soundTable, column, upTo } from './roland-td-early.js';
import { kit as kitT, perc as percT } from './roland-td10-translate.js';

const { M, I, PADS, SOUNDS, AT, OFF } = P, dev = (ctx) => (ctx?.deviceId ?? 0x10) & 31, NO_CURVE = { envelope: false };
const U = tdEditor({ M, dev, named: { kit: P.name.get, chain: P.name.get }, WHERE: { kit: (n) => `Kit ${n + 1}`, perc: (n) => `Group ${n + 1}`, trig: (n) => `Bank ${n + 1}`, chain: (n) => `Chain ${n + 1}` } });
const { stateOf } = U;
/** The channel of the drums: from the setup once it was read; null when it is OFF. */
const drums = (ctx) => { const s = stateOf(ctx).setup, c = s ? s[AT[3]] : 9; return c < 16 ? c : null; };
/** The program change of a kit; none when another kit before it has the same number. */
function recall(ctx, i) {
  const s = stateOf(ctx).setup, map = s?.subarray(AT[4], AT[4] + P.KITS), ch = drums(ctx), pc = map ? map[i] : i;
  return ch === null || (map && map.indexOf(pc) !== i) ? [] : [0xc0 | ch, pc];
}
const eqOf = (p) => (_ps, d) => {
  const at = P.padAt(p), type = (v) => ['peak', 'lowshelf', 'highshelf'][v] ?? 'peak';
  return { range: 15, bands: [['Low', 0x2b], ['High', 0x27]].map(([label, o]) => ({ type: type(d[at + o]), freq: `p${p}.${o + 1}`, gain: `p${p}.${o + 2}`, q: `p${p}.${o + 3}`, on: `p${p}.38`, label })) };
};
const kit = U.memoryObject('kit', {
  label: 'Drum kits', slotLabel: (_b, i) => String(i + 1), ...U.nameSlots('kit', P.NAME), recall: (_b, i, ctx) => recall(ctx, i),
  note: () => 'Edit reads a kit. The TD-10 has no edit buffer: changes go into that kit at once. Play uses the program changes of the setup.',
}, {
  page: 'Drum kit', icon: '▦', label: 'Drum kit', cols: 3, init: P.firstKit, params: P.KIT_PARAMS, name: (d) => P.name.get(d) || '(no name)', nameField: U.nameField('kit', P.NAME),
  sections: [{ key: 'pads', label: 'Instruments' }, { key: 'kit', label: 'Kit' }, ...PADS.map((label, i) => ({ key: `p${i}`, label }))],
  kit: soundTable(SOUNDS, (d, s) => I.name(P.wide(d, s.at)), [['group', 'Group'], ['0', 'Instrument'], ['9', 'Level'], ['30', 'Pan'], ['4', 'Pitch'], ['8', 'Decay'], ['11', 'Ambience'], ['12', 'Effect'], ['10', 'Note']], P.soundParam),
  groupInfo: {
    Ambience: { note: 'The room around the kit.' }, Effect: { note: 'One effect for the whole kit.', envelope: false },
    ...Object.fromEntries(PADS.flatMap((n, p) => [[`${n} head`, NO_CURVE], [`${n} rim`, NO_CURVE], [`${n} output`, { note: 'For head and rim.' }], [`${n} compressor`, NO_CURVE], [`${n} equalizer`, { eq: eqOf(p) }], ...(p < 6 ? [[`${n} drum`, { note: 'What it offers depends on the instrument.', envelope: false }]] : [])])),
  },
  category: () => 'none', patchKinds: ['rhythm'], toCommon: kitT.toCommon, fromCommon: kitT.fromCommon,
});
const perc = U.memoryObject('perc', { label: 'Percussion groups', slotLabel: (_b, i) => `Group ${i + 1}`, note: () => 'Edit reads a group. Changes go into it at once. Each kit names the group it uses.' }, {
  page: 'Percussion group', icon: '▤', label: 'Percussion group', cols: 3, init: P.firstPerc, params: P.PERC_PARAMS, name: () => '', sections: [{ key: 'notes', label: 'Notes' }],
  kit: {
    label: 'Notes', section: 'notes',
    maps: (d) => [{ key: 'set', label: '72 notes', kit: { label: '', notes: upTo(P.HIGH - P.LOW + 1).flatMap((i) => { const note = P.LOW + i, n = P.wide(d, P.percAt(note)); return n >= OFF ? [] : [{ note, label: I.name(n), title: P.PERC_PARAMS[i * 9].group }]; }) } }],
    columns: [['group', 'Group'], ['0', 'Instrument'], ['8', 'Level'], ['9', 'Pan'], ['4', 'Pitch'], ['10', 'Decay'], ['11', 'Ambience'], ['12', 'Effect'], ['13', 'Output']].map(([at, label]) => column(at, label, P.percParam(60, at))),
    param: (_k, col, note) => P.percParam(note, col), channel: (_k, g) => drums(g.ctx), playTitle: 'Play the note: a pad with the same note goes first',
  },
  note: 'Sounds that only notes over MIDI play, from 22 to 93, on the channel of the drums. A pad with the same note goes first.',
  category: () => 'none', patchKinds: ['rhythm'], toCommon: percT.toCommon, fromCommon: percT.fromCommon,
});
const trig = U.memoryObject('trig', { label: 'Trigger banks', slotLabel: (_b, i) => `Bank ${i + 1}`, note: () => 'Edit reads a bank. Changes go into it at once. The bank in use is chosen on the TD-10.' }, {
  page: 'Triggers', icon: '◎', label: 'Trigger bank', cols: 3, init: P.firstTrig, params: P.TRIG_PARAMS, name: () => '', sections: PADS.map((label, i) => ({ key: `t${i}`, label })),
  note: 'How the pads are read. Choose the trigger type of each input first. A kit says if it is played with sticks or brushes.', mainlib: false,
});
const kitOptions = (ctx) => { const names = ctx ? stateOf(ctx).names.kit : null; return [...upTo(P.KITS).map((i) => [i, `${i + 1} ${names?.get(i) ?? ''}`.trim()]), [P.CHAIN_END, 'END']]; };
const chain = U.memoryObject('chain', { label: 'Kit chains', slotLabel: (_b, i) => String(i + 1), ...U.nameSlots('chain', P.NAME), note: () => 'Edit reads a chain. Changes go into it at once.' }, {
  page: 'Kit chains', icon: '⛓', label: 'Kit chain', cols: 1, init: P.firstChain, name: (d) => P.name.get(d) || '(no name)', nameField: U.nameField('chain', P.NAME), namesFrom: ['kit'], sections: [{ key: 'steps', label: 'Steps' }],
  params: P.CHAIN_PARAMS.map((p) => ({ ...p, dynamic: (_d, ctx) => ({ options: kitOptions(ctx) }) })),
  groupInfo: { Steps: { note: 'The kits in the order they are played, up to END.', steps: false } }, mainlib: false,
});
const E = (i) => `s${AT[6] + i}`;
const setup = U.setupObject({
  page: 'Setup', icon: '⚙', label: 'Setup', init: P.firstSetup, params: P.SETUP_PARAMS, sections: [['play', 'Playing'], ['eq', 'Master equalizer'], ['midi', 'MIDI'], ['pc', 'Program changes']].map(([key, label]) => ({ key, label })),
  groupInfo: { 'Program change of each kit': { note: 'With the same number twice, the first kit is chosen.' }, 'Master equalizer': { eq: { range: 15, bands: [{ type: 'lowshelf', freq: E(0), gain: E(1), on: E(7), label: 'Low' }, { type: 'peak', freq: E(2), gain: E(3), q: E(4), on: E(7), label: 'Mid' }, { type: 'highshelf', freq: E(5), gain: E(6), on: E(7), label: 'High' }] } } },
  note: 'One for the whole TD-10. Changes go into it at once.',
});

// ---------------------------------------------------------------- the user patterns, dumps
const PTN = 0x10, isEnd = (b) => b[0] === PTN && b[1] === 0x7f && b[2] === 0x7f && b[3] === 0x7f, body = (m) => M.bodyOf(Uint8Array.from(m?.raw ?? m ?? []));
const lib = U.library({ label: 'user patterns', test: (b) => b[0] === PTN, end: isEnd });
const setupAll = {
  label: 'Setup, trigger banks, chains', bytes: (ctx) => M.bulkRequest(dev(ctx), 'setupAll', 0), accept: (raw) => ['setup', 'trig', 'chain'].includes(M.parse(Uint8Array.from(raw))?.key),
  expect: (l) => { const all = M.gather(l); return ['setup', 'trig', 'chain'].every((key) => upTo(M.objects[key].count).every((n) => all.get(`${key} ${n}`)?.whole)); }, timeout: 4000, quiet: 1500, gap: 100, seconds: 6,
};
const patterns = {
  label: 'User patterns 51-100', bytes: (ctx) => M.message(dev(ctx), 0x11, [PTN, 0, 0, 0, 0, 0, 0, 0]), accept: (raw) => body(raw)?.[0] === PTN, expect: (l) => { const b = body(l.at(-1)); return !!b && isEnd(b); }, timeout: 5000, quiet: 3000, gap: 100, seconds: 60,
};

// ---------------------------------------------------------------- demo mode
export function simulate() {
  const own = { kit: [], perc: upTo(P.GROUPS).map(P.firstPerc), trig: upTo(P.BANKS).map(P.firstTrig), chain: upTo(P.CHAINS).map((i) => P.name.put(P.firstChain(), `Chain${i + 1}`)), setup: [P.firstSetup()] };
  own.chain[0].set([0, 1, 2, 3, 4], P.NAME);
  for (let i = 0; i < P.KITS; i++) {
    const d = P.name.put(P.firstKit(), `Demo ${i + 1}`), put = (sound, first, n) => P.soundParam(sound, '0').set(d, first + ((i * 7) % n));
    put(0, 0, 80); put(2, 83, 26); [4, 6, 8, 10].forEach((s, t) => P.soundParam(s, '0').set(d, 183 + 4 * ((i * 3) % 30) + t)); put(12, 315, 24); put(14, 339, 34); put(18, 373, 32); d[0x1f] = (i * 5) % 30; own.kit.push(d);
  }
  return U.simulator({
    own, device: 0x10, identity: [0x41, 0x0a, 0x01, 0, 0, 0, 2, 0, 0],
    answer: ([a, n, x, y], st) => {
      const all = (key) => upTo(own[key].length).flatMap((i) => M.messages(key, i, own[key][i], 0x10).map((m) => { const b = m.slice(M.HEAD + 1, -2); b[0] += 0x40; return M.message(0x10, 0x12, b); }));
      void st; if (n || x || y) return [];
      return a === 0x40 ? ['trig', 'chain', 'setup'].flatMap(all) : a === PTN ? [M.message(0x10, 0x12, [PTN, 1, 0, 0, 0]), M.message(0x10, 0x12, [PTN, 0x7f, 0x7f, 0x7f, 0])] : [];
    },
    short: (b, st) => { const s = own.setup[0]; if (b[0] >> 4 === 12 && s[AT[3] + 7] && (b[0] & 15) === s[AT[3]]) { const i = s.subarray(AT[4], AT[4] + P.KITS).indexOf(b[1]); if (i >= 0) st.kit = i; } },
  });
}

export const def = {
  simulate, fromDocs: true,
  coverage: 'Edits the TD-10\'s kits, percussion groups, trigger banks, kit chains and setup as you change them. Built from its manual, not checked on a unit. User patterns are only saved and sent back.',
  sysex: { manufacturer: [0x41], model: M.model, deviceIdDefault: 0x10 }, defaultChannel: 9, identity: { family: [0x0a, 0x01] },
  gapAfter: (raw) => (!M.isOwn(raw) || M.isRequest(raw) ? 0 : 45),
  unitSetup: [
    { name: 'DEVICE ID', value: '17', where: 'SETUP, F2 (MIDI), F1 (GLOBAL)', need: 'reading and storing.', required: true, more: 'Another number works too: set it on the Connect page, counted from 0 (17 is 16).' },
    { name: 'Program change', value: 'RX ON', where: 'SETUP, F2 (MIDI), F3 (PROG)', need: 'Play: choosing a kit from the editor.', more: 'F1 there switches it. The drums need a channel. It is read with the setup; until then the editor uses 10.' },
  ],
  ...lib,
  requests: [setupAll, ...upTo(P.GROUPS).map((i) => U.step('perc', i, { seconds: 4 })), patterns],
  fullDump: [setupAll, ...upTo(P.KITS).map((i) => U.step('kit', i, { entry: 'Kits', seconds: 1 })), ...upTo(P.GROUPS).map((i) => U.step('perc', i, { entry: 'Percussion groups', seconds: 4 })), patterns],
  objects: [kit, perc, trig, chain, setup],
  midiNotes: [
    'Each pad sends and is played by its own note, set in the kit, on the channel of all drums.',
    'Program changes on that channel select a kit, with the numbers of the setup.',
    'Part 1, Part 2 and Bass play the backing instruments of the pattern chosen; program changes 1-54 choose others.',
    'The TD-10 has no edit buffer: what is changed here is changed in its memory.',
  ],
};
export default def;
export const _test = { U, recall, drums };
