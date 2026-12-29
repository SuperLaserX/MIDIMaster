// Roland R-70 Human Rhythm Composer (1991): from its owner's manual, MIDI implementation 1.00 (fromDocs, docs/devices/roland-r70.md).
//   00 00  instruments, 242 x 18 bytes   00 01  what the 32 user instruments copy   00 02  effects   01 00 / 01 / 02  pads, Multi pads, position pads of
//   the three groups   02 00  MIDI setup and the four user drum sets   03 00  system   10, 20  all songs, all patterns (kept whole: no format in the manual)
// Every address is the unit's memory: a change is kept at once. The unit takes and answers SysEx only while it is stopped.
import { rolandLink, blockMap, range, toNumber, signed, options, onOff } from './boss-dr-kit.js';
import { nearestName, hashBytes, tidy } from './translate-helpers.js';
import { emptyReport } from '../../core/mainlib/common.js';
import { storeKeeper } from './store-keeper.js';

const UNIT = 'Roland R-70', at = (...a) => toNumber(a), SOUND = 18, INSTS = 242, OWN = 210, NONE = 255;
const link = rolandLink({ model: 0x50, width: 4, dev: (ctx) => (ctx?.deviceId ?? 16) & 31, top: 31 }), { ask, set, parse, ours } = link;
const AT = { sound: 0, user: at(0, 1, 0, 0), fx: at(0, 2, 0, 0), pads: at(1, 0, 0, 0), multi: at(1, 1, 0, 0), position: at(1, 2, 0, 0), midi: at(2, 0, 0, 0), sets: at(2, 0, 3, 0), system: at(3, 0, 0, 0) };
/** Songs and patterns: the manual gives one address and one size for all, and says that no other request is answered. */
const WHOLE = [['Songs', at(0x10, 0, 0, 0)], ['Patterns', at(0x20, 0, 0, 0)]], WHOLE_SIZE = at(1, 0, 0, 0);

const TOMS = ['Dry ', 'Rock', 'Boos', 'Real', 'Room', 'Rim ', '808 ', '606 ', 'Brsh'].flatMap((x) => range(4, 1).map((n) => `${x}T${n}`));
/** Instruments 0-209 as the display shows them (manual p. 9-18, 9-19). */
export const INSTRUMENTS = [...`Deep K|SolidK|RevrbK|BriteK|Room K|PillwK|Gate K|Dry  K|Ez   K|ComrcK|HybrdK|SmashK|Soft K|Hard K|DpRomK|RvSldK|BrtMdK|DryAcK|EzPlwK|MondoK|CmBrtK|BoSldK|808GtK|909CmK|LtRvbK|909AcK|TR808K|TR909K|PowerS|Hard S|LA   S|DopinS|LooseS|Real S|Lite S|Rock S|Fat  S|SplatS|90's S|VideoS|HouseS|BgShtS|RckerS|SuperS|Ring S|RckRmS|RegaeS|60's S|LatinS|ComboS|DanceS|Chop S|SwingS|SmlHsS|TightS|RckPwS|RckSpS|HosDpS|RckLtS|SprCbS|LAFatS|DblRnS|Talk S|RckinS|NoiseS|TR808S|TR909S|BrSwiS|BrSlS1|BrSlS2|BrSlS3|BrRlS1|BrRlS2|AmbStk|DryStk|808Stk|Sticks|Click`.split('|'),
  ...TOMS, ...`PopCHH|PopOHH|PopPHH|RealCH|RealOH|RealPH|808CHH|808OHH|78 CHH|78 OHH|BrsCHH|BrsOHH|CrshC1|CrshC2|SplshC|ChinaC|Ride C|RidBlC|BrRidC|CngHMt|CngSlp|CngHOp|CngLMt|CngLOp|CowHMt|CowHOp|CowblL|Tambrn|WoodBH|WoodBL|BngHMt|BngHOp|BngLMt|BngLOp|Marcas|Shaker|Claves|TimblH|TimblL|Chekre|TriMte|TriOpn|Casta|Vibslp|SlBell|CabaUp|CabaDn|PndMte|PndSlp|PndOpn|SurdRm|SurdMt|SurdOp|Tambrm|WhislS|WhislL|AgogoH|AgogoL|GuiroS|GuiroL|CuicMt|CuicOp|55Clav|78Cow|78Beat|78Guir|78Tamb|78Marc|78Bngo|808CgH|808CgL|808Clv|808Mrc|808Clp|808Cow|ScrPsh|ScrPul|HiQ|Snaps|DncClp|VrbClp|RevrsK|RevrsS|RevrsT|RevsC1|RevsC2|RevsC3|RvsClp|KckAmb|SnrAmb|TomAmb|LngAmb|FingBs|SlapBs|AcouBs|Syn Bs`.split('|')];
const two = (n, k = 2) => String(n).padStart(k, '0'), NAMES = [...INSTRUMENTS, ...range(32).map((i) => `User${two(i)}`)];
/** Instruments that show Nuance, those with an asterisk in the list. */
export const NUANCE = (i) => i < 50 || (i > 51 && i < 67) || (i > 67 && i < 71) || i === 72 || (i > 77 && i < 116) || [117, 118, 120, 121, 124, 125, 130, 131, 132, 134, 135, 137, 145, 151, 152, 153, 163, 164, 166, 167, 183, 184, 195, 196, 197, 206, 207, 208, 209].includes(i);
const INST = range(INSTS).map((i) => [i, `${two(i, 3)} ${NAMES[i]}`]), INST_OFF = [...INST, [NONE, '***-******']];

// ------------------------------------------------------------------ parameters
const nibble = (o) => ({ size: 2, get: (d) => d[o] | (d[o + 1] << 4), set: (d, v) => { d[o] = v & 15; d[o + 1] = v >> 4; } });
/** A signed number in two's complement over n values (128: one byte, 256 or 65536: half bytes, the low one first). */
const two7 = (o) => ({ get: (d) => (d[o] > 63 ? d[o] - 128 : d[o]), set: (d, v) => { d[o] = v & 127; } });
const half = (o, n) => { const top = 16 ** n; return { size: n, get: (d) => { const v = range(n).reduce((s, i) => s + d[o + i] * 16 ** i, 0); return v >= top / 2 ? v - top : v; }, set: (d, v) => { let x = v < 0 ? v + top : v; for (let i = 0; i < n; i++) { d[o + i] = x & 15; x >>= 4; } } }; };
const sign = { format: (v) => (v > 0 ? `+${v}` : String(v)), parse: (t) => Number.parseInt(t, 10) };
const offsetBy = (o, mid) => signed((d) => d[o], (d, v) => { d[o] = v; }, mid);
const PAN = [...range(7).map((i) => `L${7 - i}`), 'CENTER', ...range(7, 1).map((i) => `R${i}`)];
/** map: the block map; shift(d): where this copy of it is; x: more of the setting. */
const maker = (map, shift = () => 0) => (key, offset, group, label, min, max, x = {}) => ({ key, offset, group, label, min, max, control: 'knob', ...x, send: (_v, ctx, d) => Object.assign([map.part(d, ctx, offset, x.size ?? 1, shift(d))], { sendKey: `${key}@${shift(d)}` }) });
const plain = (map, d) => d.slice(0, map.size);

/** An object with several copies in the unit (instruments, pad groups, drum sets): the bytes, then which copy they are. */
function many({ map, step, count, first, wide = 1 }) {
  const size = map.size + wide, which = (d) => (wide > 1 ? d[map.size] * 128 + d[map.size + 1] : d[map.size]) || 0, shift = (d) => step * which(d);
  const mark = (d, i) => { const x = new Uint8Array(size); x.set(d.slice(0, map.size)); if (wide > 1) x.set([i >> 7, i & 127], map.size); else x[map.size] = i; return x; };
  const has = (a) => { const i = Math.floor((a - first) / step); return i >= 0 && i < count && map.find(a - step * i) ? i : null; };
  return {
    size, which, shift, mark, has, read: async (api, i) => mark(await map.read(api, step * i), i), messages: (d, ctx, i = which(d)) => map.messages(plain(map, d), ctx, step * i),
    receive: (raw, d) => { const x = Uint8Array.from(d); return map.take(raw, x, shift(d)) ? x : null; },
    all: (msgs) => range(count).map((i) => [i, map.gather(msgs, step * i)]).filter(([, d]) => d).map(([i, d]) => [i, mark(d, i)]),
  };
}
const now = (api, key, M) => (api.ctx?.loaded?.has?.(key) ? M.which(api.ctx.data[key]) : 0);

// instruments
const SOUNDS = blockMap(link, [{ at: AT.sound, size: SOUND }]), I = many({ map: SOUNDS, step: SOUND, count: INSTS, first: AT.sound, wide: 2 });
const s = maker(SOUNDS, I.shift);
const instParams = [
  s('pitch', 1, 'Sound', 'Pitch', -480, 480, { ...half(1, 4), ...sign, control: 'number', help: 'In steps of 10 cents. The range differs from sound to sound.' }), s('decay', 5, 'Sound', 'Decay', -31, 31, { ...two7(5), ...sign }),
  s('damp', 0, 'Sound', 'Attack Damp', 0, 31, { help: 'Higher: a softer attack' }), s('nuance', 6, 'Sound', 'Nuance', -7, 7, { ...offsetBy(6, 7), dynamic: (d) => ({ hidden: I.which(d) < OWN && !NUANCE(I.which(d)) }) }), s('brill', 7, 'Sound', 'Brilliance', 0, 15),
  s('velpitch', 8, 'Sound', 'Velocity Pitch', 0, 15, { help: 'How much a hard stroke raises the pitch' }), s('group', 9, 'Voices', 'Assign Group', 0, 8, { ...options(['OFF', ...range(8, 1).map((i) => `EXC${i}`)]), help: 'Two instruments with the same EXC number do not sound together' }),
  s('poly', 10, 'Voices', 'Polyphony', 0, 1, options(['MONO', 'POLY'])), s('noteoff', 11, 'Voices', 'Note Off Receive', 0, 1, onOff), s('layer', 12, 'Voices', 'Layer', 0, NONE, { ...nibble(12), options: INST_OFF, control: 'list', help: 'A second instrument that sounds with this one' }),
  s('volume', 14, 'Mixer', 'Volume', 0, 15), s('output', 15, 'Mixer', 'Output', 0, 16, { ...options([...PAN, 'Individual 1', 'Individual 2']) }), s('fx1', 16, 'Mixer', 'FX1 Send', 0, 15), s('fx2', 17, 'Mixer', 'FX2 Send', 0, 15),
];
const instInit = (i = 0) => I.mark(Uint8Array.from([0, 0, 0, 0, 0, 0, 7, 8, 0, 0, 1, 0, 15, 15, 12, 7, 4, 0]), i);
const bankAt = (b, i) => (Number(b) ? OWN + i : i);

// pads: a group's 96 pads, its Multi pads, its position pads
const GROUP_STEP = 256, MULTI = 192, POS = MULTI + 82;
// the three tables have different steps from group to group, so a group has its own map; no message holds more than 128 bytes
const GROUPS = range(3).map((g) => blockMap(link, [{ at: AT.pads + GROUP_STEP * g, size: 128 }, { at: AT.pads + GROUP_STEP * g + 128, size: 64 }, { at: AT.multi + 128 * g, size: 82 }, { at: AT.position + 128 * g, size: 49 }]));
const padSize = GROUPS[0].size + 1, groupOf = (d) => Math.min(2, d[padSize - 1] || 0), markGroup = (d, g) => { const x = new Uint8Array(padSize); x.set(d.slice(0, padSize - 1)); x[padSize - 1] = g; return x; };
const pad = (key, offset, group, label, min, max, x = {}) => ({ key, offset, group, label, min, max, control: 'number', ...x, send: (_v, ctx, d) => Object.assign([GROUPS[groupOf(d)].part(d, ctx, offset, x.size ?? 1)], { sendKey: `${key}@${groupOf(d)}` }) });
const LETTERS = 'ABCDEF'.split(''), MOVES = options(['OFF', 'NARROW+', 'MIDIUM+', 'WIDE+', 'NARROW-', 'MIDIUM-', 'WIDE-']), MPAN = options(['OFF', 'L6', 'L4', 'L2', 'C', 'R2', 'R4', 'R6']);
const padParams = [
  ...LETTERS.flatMap((l, b) => range(16).map((p) => pad(`a${b}_${p}`, 32 * b + 2 * p, `Bank ${l}`, `Pad ${two(p + 1)}`, 0, 241, { ...nibble(32 * b + 2 * p), options: INST, control: 'list', section: `b${b}` }))),
  pad('minst', MULTI + 80, 'Multi', 'Instrument', 0, 241, { ...nibble(MULTI + 80), options: INST, control: 'list', section: 'multi', help: 'With MULTI on, all sixteen pads play it' }),
  ...range(16).flatMap((p) => { const o = MULTI + 5 * p, S = { section: 'multi' }, n = nibble(o); return [
    pad(`mpitch${p}`, o, 'Multi pads', 'Pitch', -128, 127, { ...S, size: 2, ...signed(n.get, n.set, 128) }), pad(`mdecay${p}`, o + 2, 'Multi pads', 'Decay', -16, 15, { ...S, ...offsetBy(o + 2, 16) }),
    pad(`mnuance${p}`, o + 3, 'Multi pads', 'Nuance', -7, 7, { ...S, ...offsetBy(o + 3, 7) }), pad(`mpan${p}`, o + 4, 'Multi pads', 'Pan', 0, 7, { ...S, ...MPAN })]; }),
  ...[...LETTERS.map((l) => `Bank ${l}`), 'Multi'].flatMap((l, b) => { const o = POS + 7 * b, S = { section: 'pos' }; return [
    pad(`pinst${b}`, o, 'Position pads', 'Instrument', 0, 241, { ...S, ...nibble(o), options: INST, control: 'list' }), pad(`pflat${b}`, o + 2, 'Position pads', 'Flat position', 0, 2, { ...S, ...options(['LEFT', 'CENTER', 'RIGHT']) }),
    ...['Pitch', 'Decay', 'Nuance', 'Pan'].map((x, k) => pad(`p${x.toLowerCase()}${b}`, o + 3 + k, 'Position pads', x, 0, 6, { ...S, ...MOVES }))]; }),
];
const padInit = (g = 0) => { const d = new Uint8Array(padSize - 1); range(96).forEach((p) => nibble(2 * p).set(d, p * 2)); range(16).forEach((p) => d.set([0, 8, 16, 7, 0], MULTI + 5 * p)); range(7).forEach((b) => d.set([12, 7, 1, 0, 0, 0, 0], POS + 7 * b)); d.set([12, 2], MULTI + 80); return markGroup(d, g); };

// drum sets
const SET = blockMap(link, [{ at: AT.sets, size: 128 }, { at: AT.sets + 128, size: 128 }]), S4 = many({ map: SET, step: 256, count: 4, first: AT.sets }), dset = maker(SET, S4.shift);
const NOTE = (n) => `${['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][n % 12]}${Math.floor(n / 12) - 1}`;
const setParams = range(128).map((n) => dset(`n${n}`, 2 * n, `Octave of ${NOTE(12 * Math.floor(n / 12))}`, `${NOTE(n)} (${n})`, 0, NONE, { ...nibble(2 * n), options: INST_OFF, control: 'list', section: `o${Math.floor(n / 24)}` }));
const GM = { 35: 0, 36: 1, 37: 74, 38: 33, 39: 194, 40: 28, 41: 93, 42: 117, 43: 93, 44: 119, 45: 92, 46: 118, 47: 92, 48: 91, 49: 126, 50: 90, 51: 130, 52: 129, 53: 131, 54: 141, 55: 128, 56: 139, 57: 127, 58: 157, 59: 130 };
const setInit = (i = 0) => { const d = new Uint8Array(256); range(128).forEach((n) => nibble(2 * n).set(d, GM[n] ?? NONE)); return S4.mark(d, i); };
const drum = (d, n) => nibble(2 * n).get(d);
const setTranslator = {
  toCommon: (d) => ({ model: 1, kind: 'rhythm', name: `User drum set ${S4.which(d) + 1}`, notes: range(128).filter((n) => drum(d, n) < INSTS).map((n) => ({ note: n, label: NOTE(n), name: NAMES[drum(d, n)] })), extra: { family: 'roland-r70-set', model: 'roland-r70', data: Array.from(d.slice(0, 256)), match: hashBytes(d.slice(0, 256)) } }),
  fromCommon(c, base) {
    const r = emptyReport(), i = base ? S4.which(base) : 0, x = c?.extra;
    if (x?.family === 'roland-r70-set' && x.data?.length === 256) { r.mapped.push('Drum set (exact)'); return { data: S4.mark(Uint8Array.from(x.data), i), report: tidy(r) }; }
    const d = setInit(i), notes = (c?.notes ?? []).filter((n) => Number.isInteger(n?.note) && n.note >= 0 && n.note < 128); let near = 0;
    for (const n of notes) { const text = String(n.name || n.sound || n.wave || n.label || '').replace(/^rom:/, ''); let k = INSTRUMENTS.findIndex((v) => v.toLowerCase() === text.toLowerCase()); if (k < 0) { k = nearestName(text, INSTRUMENTS); near++; } if (k >= 0) nibble(2 * n.note).set(d, k); }
    if (notes.length) { if (near) r.approximated.push(`${near} instruments by the nearest name or by their note: listen and choose`); else r.mapped.push('Instruments'); r.dropped.push('Level, pitch and pan: they belong to the instruments here'); } else r.dropped.push('No drum notes in this sound');
    return { data: d, report: tidy(r) };
  },
};

// single blocks
const FX = blockMap(link, [{ at: AT.fx, size: 33 }]), f = maker(FX), FX1 = ['HALL', 'ROOM', 'PLATE', 'DELAY1', 'DELAY2'], FX2 = ['CHORUS', 'FLANGER'];
const seven = (o) => ({ size: 2, get: (d) => d[o] + 128 * d[o + 1], set: (d, v) => { d[o] = v & 127; d[o + 1] = v >> 7; } });
const fxParams = [
  f('type1', 0, 'Effect 1', 'Type', 0, 4, options(FX1)), f('type2', 1, 'Effect 2', 'Type', 0, 1, options(FX2)),
  ...range(3).flatMap((k) => { const o = 2 + 3 * k, g = FX1[k]; return [f(`time${k}`, o, g, 'Reverb Time', 0, 127), f(`lpf${k}`, o + 1, g, 'Pre-LPF', 0, 15, { help: 'Higher: fewer high frequencies' }), f(`level${k}`, o + 2, g, 'Output Level', 0, 127)]; }),
  ...range(2).flatMap((k) => { const o = 11 + 6 * k, g = FX1[3 + k], ms = (x) => ({ ...seven(x), control: 'number', format: (v) => `${v} ms`, parse: (t) => Number.parseInt(t, 10) }); return [f(`left${k}`, o, g, 'Delay Time L', 1, 450, ms(o)), f(`right${k}`, o + 2, g, 'Delay Time R', 1, 450, ms(o + 2)), f(`fb${k}`, o + 4, g, 'Feedback', 0, 127), f(`dlevel${k}`, o + 5, g, 'Output Level', 0, 127)]; }),
  ...range(2).flatMap((k) => { const o = 23 + 5 * k, g = FX2[k]; return [f(`mdelay${k}`, o, g, 'Delay Time', 1, 30, { format: (v) => `${v} ms`, parse: (t) => Number.parseInt(t, 10) }), f(`mdepth${k}`, o + 1, g, 'Mod Depth', 0, 127), f(`mrate${k}`, o + 2, g, 'Mod Rate', 0, 127), f(`mfb${k}`, o + 3, g, 'Feedback', 0, 127), f(`mlevel${k}`, o + 4, g, 'Output Level', 0, 127)]; }),
];
const fxInit = () => Uint8Array.from([0, 0, 64, 4, 100, 32, 4, 100, 48, 4, 100, 72, 1, 16, 2, 40, 100, 100, 0, 72, 1, 40, 100, 10, 40, 30, 20, 100, 3, 60, 20, 70, 100]);
const USER = blockMap(link, [{ at: AT.user, size: 64 }]), u = maker(USER), userParams = range(32).map((i) => u(`u${i}`, 2 * i, 'User instruments', `${OWN + i} User${two(i)}`, 0, OWN - 1, { ...nibble(2 * i), options: INST.slice(0, OWN), control: 'list' }));
const MIDI = blockMap(link, [{ at: AT.midi, size: 37 }, { at: AT.midi + 128, size: 56 }, { at: AT.midi + 256, size: 3 }]), m = maker(MIDI);
const CH = ['OFF', ...range(16, 1).map(String)], SETS = ['STD', 'ROOM', 'POWER', 'ELCTR', 'TR808', 'JAZZ', 'BRUSH', 'ALL1', 'ALL2', 'USER1', 'USER2', 'USER3', 'USER4'], SCALE = ['-2', '-1', '-1/2', '-1/4', '-1/8', 'OFF', '+1/8', '+1/4', '+1/2', '+1', '+2'];
const instOf = (o) => ({ ...nibble(o), options: INST, control: 'list' }), note = (l) => ({ options: range(128).map((n) => [n, `${NOTE(n)} (${n})`]), control: 'list', help: l });
const midiParams = [
  ...range(2).flatMap((k) => { const o = 5 * k, g = `Instrument section ${k + 1}`; return [m(`irx${k}`, o, g, 'Rx Channel', 0, 16, options(CH)), m(`itx${k}`, o + 1, g, 'Tx Channel', 0, 17, options([...CH, 'RX'])), m(`ivol${k}`, o + 2, g, 'Section Volume', 0, 127), m(`ibend${k}`, o + 3, g, 'Bend Range', 0, 12), m(`iset${k}`, o + 4, g, 'Drum Set', 0, 12, options(SETS))]; }),
  ...['Modulation', ...range(8, 1).map((i) => `Controller ${i}`)].flatMap((l, k) => { const o = 10 + 3 * k; return [m(`cinst${k}`, o, 'Controllers', `${l}, instrument`, 0, 241, instOf(o)), m(`cpar${k}`, o + 2, 'Controllers', `${l}, setting`, 0, k > 4 ? 3 : 4, options(k > 4 ? ['OFF', 'DECAY', 'NUANCE', 'PAN'] : ['OFF', 'PITCH', 'DECAY', 'NUANCE', 'PAN']))]; }),
  ...range(4).flatMap((k) => { const o = 37 + 14 * k, g = `Performance section ${k + 1}`; return [m(`prx${k}`, o, g, 'Rx Channel', 0, 16, options(CH)), m(`pinst${k}`, o + 1, g, 'Instrument', 0, 241, instOf(o + 1)), m(`pvol${k}`, o + 3, g, 'Section Volume', 0, 127), m(`phi${k}`, o + 4, g, 'Hi Note', 0, 127, note('The highest note that it plays')), m(`plo${k}`, o + 5, g, 'Lo Note', 0, 127, note('The lowest note that it plays')),
    m(`pmod${k}`, o + 6, g, 'Modulation to', 0, 2, options(['OFF', 'DECAY', 'NUANCE'])), m(`pbend${k}`, o + 7, g, 'Bend Range', 0, 12), m(`pref${k}`, o + 8, g, 'Reference Note', 0, 127, note('The note with the instrument\'s own pitch')), m(`pkp${k}`, o + 9, g, 'Key Follow, Pitch', -99, 99, { ...half(o + 9, 2), ...sign, control: 'number' }), m(`pkd${k}`, o + 11, g, 'Key Follow, Decay', -9, 9, { ...two7(o + 11), ...sign }),
    m(`pkn${k}`, o + 12, g, 'Key Follow, Nuance', 0, 10, options(SCALE)), m(`pkq${k}`, o + 13, g, 'Key Follow, Pan', 0, 10, options(SCALE))]; }),
  ...['Drum Set Change', 'Off Velocity', 'Volume', 'Pan', 'Expression', 'Pitch Bend'].map((l, b) => m(`sw${b}`, 93, 'MIDI function', l, 0, 1, { ...onOff, shift: b, bits: 1 })), m('release', 94, 'MIDI function', 'Release Time', 1, 8), m('remote', 95, 'MIDI function', 'Remote', 0, 1, onOff),
];
const midiInit = () => { const d = new Uint8Array(MIDI.size); d.set([10, 17, 127, 2, 0, 0, 0, 127, 2, 0]); range(4).forEach((k) => d.set([0, 14, 12, 127, 127, 0, 0, 2, 60, 1, 0, 0, 5, 5], 37 + 14 * k)); d.set([63, 4, 0], 93); return d; };
const SYS = blockMap(link, [{ at: AT.system, size: 12 }]), y = maker(SYS);
const sysParams = [
  y('dyn', 0, 'Pads', 'Pad Dynamics', 0, 6, options(['OFF', ...range(6, 1).map(String)])), y('bank', 1, 'Pads', 'Pad Bank', 0, 5, { ...options(LETTERS), get: (d) => Math.min(5, d[1] & 15), set: (d, v) => { d[1] = (d[1] & 0x70) | v; } }), y('temp', 1, 'Pads', 'Temporary Assign', 0, 1, { ...onOff, shift: 6, bits: 1 }),
  y('multi', 2, 'Pads', 'Multi', 0, 1, onOff), y('group', 3, 'Pads', 'Pad Group', 0, 2, options(['1', '2', '3'])), y('foot', 11, 'Pads', 'Foot Switch', 0, 8, options(['START/STOP', 'SHIFT KEY', 'MULTI KEY', 'FLAM KEY', 'ROLL KEY', 'ERASE KEY', 'BANK >', 'GROUP >', 'TEMPO&ST/SP'])),
  y('roll', 4, 'Sequencer', 'Roll Resolution', 0, 9, options(['1/4', '1/6', '1/8', '1/12', '1/16', '1/24', '1/32', '1/48', '1/64', '1/96'])), y('sync', 5, 'Sequencer', 'Sync Mode', 0, 3, options(['INTERNAL', 'MIDI SYNC', 'MIDI AUTO', 'TAPE SYNC'])),
  y('click', 6, 'Metronome', 'Interval', 0, 4, options(['1/4', '1/6', '1/8', '1/12', '1/16'])), y('cinst', 7, 'Metronome', 'Instrument', 0, 241, instOf(7)), y('cmode', 9, 'Metronome', 'Mode', 0, 2, options(['OFF', 'REC EMPTY', 'REC ON'])), y('out', 10, 'Outputs', 'Output Mode', 0, 3, options(['IND1:IND2', 'IND1:FX2', 'IND2:FX1', 'FX1:FX2'])),
];
const sysInit = () => Uint8Array.from([3, 0, 0, 0, 4, 0, 0, 13, 4, 2, 3, 0]);

// ------------------------------------------------------------------ objects
const KEPT = 'Changes go to the unit at once, and it keeps them.', needs = ['sysex', 'reply'];
const single = (key, page, icon, map, init, params, title, extra = {}) => {
  const obj = {
    key, page, icon, label: page, size: map.size, mainlib: false, name: () => '', needs, cols: 2, init, params, note: KEPT, fetch: (api) => map.read(api), receive: (raw, d) => { const x = Uint8Array.from(d ?? init()); return map.take(raw, x) ? x : null; },
    sendAll: { label: 'Send to the R-70', title, memory: true, build: (d, ctx) => map.messages(d, ctx) }, actions: [keeper.putBack], toSyx: (d, ctx) => map.messages(d, ctx).flat(), fromSyx: (msgs) => map.gather(msgs), ...extra,
  };
  return obj;
};
/** Every block that a whole send writes: address -> size. A change of one setting is shorter and is not one of them. */
const PLACES = new Map([...range(INSTS).map((i) => [SOUND * i, SOUND]), ...[...GROUPS, FX, USER, MIDI, SYS].flatMap((x) => x.blocks.map((b) => [b.at, b.size])), ...range(4).flatMap((i) => SET.blocks.map((b) => [b.at + 256 * i, b.size]))]);
const keeper = storeKeeper({
  unit: UNIT, what: 'part', keyOf: (x) => { const p = parse(x); return p?.cmd === 0x12 && PLACES.get(p.at) === p.data.length && p.data.length > 4 ? p.at : null; }, ask: (k, ctx) => ask(ctx, k, PLACES.get(k)),
  answers: (k) => (raw) => { const p = parse(raw); return p?.cmd === 0x12 && p.at === k && p.data.length === PLACES.get(k); }, label: (k) => area(k),
});
const instName = (d) => `${two(I.which(d), 3)} ${NAMES[I.which(d)]}`;
const instrument = {
  key: 'instrument', page: 'Instruments', icon: '◆', label: 'Instrument', size: I.size, autoLoad: true, mainlib: false, needs, params: instParams, cols: 3, init: () => instInit(), name: instName,
  note: (ctx) => `You edit instrument ${instName(ctx?.data?.instrument ?? instInit())}, in every pattern that plays it. ${KEPT}`,
  fetch: (api) => I.read(api, now(api, 'instrument', I)), receive: I.receive, toSyx: (d, ctx) => I.messages(d, ctx).flat(), fromSyx: (msgs) => I.all(msgs)[0]?.[1] ?? null,
  sendAll: { label: 'Send to the instrument', title: 'Replaces the settings of this instrument', memory: true, build: (d, ctx) => I.messages(d, ctx) },
  actions: [{ label: 'Init', title: 'Plain settings (not sent until you change something or press Send)', run: (api) => api.setData(instInit(now(api, 'instrument', I))) }, keeper.putBack],
  slots: {
    label: 'Instruments', banks: [[0, 'Instruments 000 to 209'], [1, 'User instruments 210 to 241']], count: (b) => (Number(b) ? 32 : OWN), slotLabel: (b, i) => two(bankAt(b, i), 3), name: instName, names: (b) => (Number(b) ? NAMES.slice(OWN) : INSTRUMENTS), needs, recall: () => null,
    fetch: (api, b, i) => I.read(api, bankAt(b, i)), store: (b, i, ctx, d) => I.messages(d, ctx, bankAt(b, i)), writable: () => true, note: () => 'Edit reads the settings of an instrument. Store puts these settings on another instrument; its sound stays its own.',
  },
};
const pads = {
  key: 'pads', page: 'Pads', icon: '▦', label: 'Pad group', size: padSize, mainlib: false, needs, params: padParams, cols: 4, init: () => padInit(), name: (d) => `Group ${groupOf(d) + 1}`,
  sections: [...LETTERS.map((l, b) => ({ key: `b${b}`, label: `Bank ${l}` })), { key: 'multi', label: 'Multi' }, { key: 'pos', label: 'Position' }],
  layout: [...LETTERS.map((l) => ({ group: `Bank ${l}` })), { group: 'Multi' }, { group: 'Multi pads', wide: true, rows: range(16).map((p) => ({ label: `Pad ${two(p + 1)}`, keys: ['mpitch', 'mdecay', 'mnuance', 'mpan'].map((k) => k + p) })) },
    { group: 'Position pads', wide: true, rows: [...LETTERS.map((l) => `Bank ${l}`), 'Multi'].map((l, b) => ({ label: l, keys: ['pinst', 'pflat', 'ppitch', 'pdecay', 'pnuance', 'ppan'].map((k) => k + b) })) }],
  note: (ctx) => `Pad group ${ctx?.data?.pads ? groupOf(ctx.data.pads) + 1 : 1}. ${KEPT}`,
  fetch: async (api) => { const g = api.ctx?.loaded?.has?.('pads') ? groupOf(api.ctx.data.pads) : 0; return markGroup(await GROUPS[g].read(api), g); },
  receive: (raw, d) => { const x = Uint8Array.from(d); return GROUPS[groupOf(d)].take(raw, x) ? x : null; }, toSyx: (d, ctx) => GROUPS[groupOf(d)].messages(d, ctx).flat(),
  fromSyx: (msgs) => { for (const g of range(3)) { const d = GROUPS[g].gather(msgs); if (d) return markGroup(d, g); } return null; },
  sendAll: { label: 'Send to the pad group', title: 'Replaces all pads of this group', memory: true, build: (d, ctx) => GROUPS[groupOf(d)].messages(d, ctx) }, actions: [keeper.putBack],
  slots: { label: 'Pad groups', banks: [[0, 'Groups 1 to 3']], count: 3, slotLabel: (_b, i) => String(i + 1), name: (d) => `Group ${groupOf(d) + 1}`, names: () => ['Group 1', 'Group 2', 'Group 3'], needs, recall: () => null,
    fetch: async (api, _b, i) => markGroup(await GROUPS[i].read(api), i), store: (_b, i, ctx, d) => GROUPS[i].messages(d, ctx), writable: () => true, note: () => 'The pads of the six banks A to F, with the Multi and the position pads.' },
};
const drumset = {
  key: 'drumset', page: 'Drum sets', icon: '▤', label: 'User drum set', size: S4.size, needs, params: setParams, cols: 4, init: () => setInit(), name: (d) => `User drum set ${S4.which(d) + 1}`, ...setTranslator,
  sections: range(6).map((o) => ({ key: `o${o}`, label: `${NOTE(24 * o)} to ${NOTE(Math.min(127, 24 * o + 23))}` })), sectionLabel: 'Notes',
  note: (ctx) => `The instrument that each MIDI note plays in user drum set ${ctx?.data?.drumset ? S4.which(ctx.data.drumset) + 1 : 1}. ${KEPT}`,
  fetch: (api) => S4.read(api, now(api, 'drumset', S4)), receive: S4.receive, toSyx: (d, ctx) => S4.messages(d, ctx).flat(), fromSyx: (msgs) => S4.all(msgs)[0]?.[1] ?? null,
  sendAll: { label: 'Send to the drum set', title: 'Replaces this user drum set', memory: true, build: (d, ctx) => S4.messages(d, ctx) }, actions: [keeper.putBack],
  slots: { label: 'User drum sets', banks: [[0, 'User 1 to 4']], count: 4, slotLabel: (_b, i) => String(i + 1), name: (d) => `User drum set ${S4.which(d) + 1}`, names: () => SETS.slice(9), needs, recall: () => null, fetch: (api, _b, i) => S4.read(api, i), store: (_b, i, ctx, d) => S4.messages(d, ctx, i), writable: () => true,
    note: () => 'A drum set plays when it is selected for an instrument section (MIDI page).' },
};
const objects = [
  instrument, pads, drumset, single('effects', 'Effects', '≋', FX, fxInit, fxParams, 'Both effects and the settings of all their types'), single('user', 'User instruments', '◇', USER, () => { const d = new Uint8Array(64); range(32).forEach((i) => nibble(2 * i).set(d, i)); return d; }, userParams, 'The instruments that the 32 user instruments copy', { cols: 4 }),
  single('midi', 'MIDI', '⇶', MIDI, midiInit, midiParams, 'All sections, controllers and MIDI switches'), single('system', 'System', '⚙', SYS, sysInit, sysParams, 'All settings of this page'),
];

// ------------------------------------------------------------------ demo unit, files
function simulate() {
  const mem = new Map(), put = (a, d) => d.forEach((v, i) => mem.set(a + i, v));
  range(INSTS).forEach((i) => { const d = instInit(i).slice(0, SOUND); d[14] = 8 + (i % 8); d[15] = i % 15; put(SOUND * i, d); });
  range(3).forEach((g) => GROUPS[g].blocks.forEach((b) => put(b.at, padInit().slice(b.from, b.from + b.size)))); range(4).forEach((i) => put(AT.sets + 256 * i, setInit().slice(0, 256)));
  put(AT.fx, fxInit()); put(AT.user, objects[4].init()); MIDI.blocks.forEach((b) => put(b.at, midiInit().slice(b.from, b.from + b.size))); put(AT.system, sysInit()); WHOLE.forEach(([, a], k) => put(a, range(600 + 300 * k).map((i) => (i * 7 + k) & 127)));
  return { mem, handle(raw) {
    const p = parse(raw); if (!p) return [];
    if (p.cmd === 0x12) { p.data.forEach((v, i) => { if (mem.has(p.at + i)) mem.set(p.at + i, v); }); return []; }
    const c = { deviceId: raw[2] }, out = []; if (p.at >= WHOLE[0][1] && p.size !== WHOLE_SIZE) return [];
    for (let i = 0; i < p.size && mem.has(p.at + i); i += 128) { const d = []; for (let k = i; k < Math.min(p.size, i + 128) && mem.has(p.at + k); k++) d.push(mem.get(p.at + k)); out.push(Uint8Array.from(set(c, p.at + i, d))); }
    return out;
  } };
}
const singles = [['effects', FX, 'effects'], ['user', USER, 'user instruments'], ['midi', MIDI, 'MIDI settings'], ['system', SYS, 'system settings']];
const area = (a) => (a < SOUND * INSTS ? `instrument ${two(Math.floor(a / SOUND), 3)}` : S4.has(a) !== null ? `user drum set ${S4.has(a) + 1}` : GROUPS.some((g) => g.find(a)) ? `pad group ${GROUPS.findIndex((g) => g.find(a)) + 1}` : singles.find(([, b]) => b.find(a))?.[2] ?? WHOLE.find(([, w]) => a >= w && a < w + 2 * WHOLE_SIZE)?.[0].toLowerCase() ?? null);
const step = (label, a, n, seconds, open) => ({ label, entry: label, group: label, bytes: (ctx) => ask(ctx, a, n), accept: (raw) => { const p = parse(raw); return p?.cmd === 0x12 && p.at >= a && p.at < a + n; }, ...(open ? {} : { expect: (got) => got.reduce((x, r) => x + parse(r).data.length, 0) >= n }), timeout: 3000, quiet: 1500, seconds });
const blocksOf = (label, map) => map.blocks.map((b) => ({ ...step(`${label}${map.blocks.length > 1 ? `: ${two(b.at.toString(16))}` : ''}`, b.at, b.size, 0.1), entry: label, group: label }));
export default {
  coverage: 'Edits every setting of the instruments, pads, user drum sets, effects, MIDI and system. A complete dump keeps songs and patterns too; the editor does not show what is in them. Built from the owner\'s manual, not checked on a unit.',
  fromDocs: true, identity: false, minGap: 25, sysex: { manufacturer: [0x41], model: [0x50], deviceIdDefault: 0x10 },
  unitSetup: [
    { name: 'SysEx dev ID', value: '17', where: 'MIDI button, 5 Function, first page', need: 'everything this editor reads and sends.', required: true, more: '17 is device ID 10 (hex). For another number set the device ID on this page to it.' },
    { name: 'The sequencer', value: 'stopped', where: 'START/STOP button', need: 'any answer: it takes no SysEx while it plays.', required: true },
  ],
  recognise: (raw) => { const p = parse(raw); return !!p && !!area(p.at); }, isOwn: ours, isRequest: (raw) => ours(raw) && raw[4] === 0x11, skipOnSend: (raw) => { if (!ours(raw)) return null; const p = parse(raw); return p && area(p.at) ? null : 'its address is not in the manual'; },
  describe: (raw) => { if (!ours(raw)) return null; const p = parse(raw), a = p && area(p.at); return a ? `${UNIT} ${p.cmd === 0x11 ? 'request: ' : ''}${a}` : `${UNIT} message that is damaged or unknown`; },
  beforeWrite: (api, msgs, x) => { keeper.kept.saved.clear(); return keeper.beforeWrite(api, msgs, x); }, simulate,
  libraryItems: (msgs) => [
    ...S4.all(msgs).map(([i, d]) => ({ key: `set${i}`, label: `User drum set ${i + 1}`, msgs: S4.messages(d, {}), name: '', object: 'drumset', data: d })), ...range(3).flatMap((g) => { const d = GROUPS[g].gather(msgs); return d ? [{ key: `pads${g}`, label: `Pad group ${g + 1}`, msgs: GROUPS[g].messages(d, {}), name: '', object: 'pads', data: markGroup(d, g) }] : []; }),
    ...singles.flatMap(([k, map, label]) => { const d = map.gather(msgs); return d ? [{ key: k, label: label[0].toUpperCase() + label.slice(1), msgs: map.messages(d, {}), name: '', object: k, data: d }] : []; }),
    ...(I.all(msgs).length ? [{ key: 'sounds', label: 'Instrument settings', msgs: I.all(msgs).flatMap(([, d]) => I.messages(d, {})), name: '', object: null }] : []),
    ...WHOLE.flatMap(([label, a]) => { const own = msgs.filter((r) => { const p = parse(r); return p?.cmd === 0x12 && p.at >= a && p.at < a + WHOLE_SIZE; }); return own.length ? [{ key: label, label, msgs: own, name: '', object: null }] : []; }),
  ],
  objects, requests: [{ label: 'Instrument 000', bytes: (ctx) => ask(ctx, 0, SOUND) }, { label: 'System', bytes: (ctx) => ask(ctx, AT.system, 12) }],
  fullDump: [step('Instrument settings', 0, SOUND * INSTS, 3), ...blocksOf('User instruments', USER), ...blocksOf('Effects', FX), ...range(3).flatMap((g) => blocksOf(`Pad group ${g + 1}`, GROUPS[g])), ...blocksOf('MIDI', MIDI), ...range(4).map((i) => step(`User drum set ${i + 1}`, AT.sets + 256 * i, 256, 0.2)), ...blocksOf('System', SYS), step(WHOLE[0][0], WHOLE[0][1], WHOLE_SIZE, 5, true), step(WHOLE[1][0], WHOLE[1][1], WHOLE_SIZE, 20, true)],
  _test: { I, S4, GROUPS, SOUNDS, FX, USER, MIDI, SYS, AT, parse, ask, set, padSize },
};
