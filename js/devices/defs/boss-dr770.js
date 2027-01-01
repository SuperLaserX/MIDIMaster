// Boss DR-770 Dr. Rhythm (1999): from its owner's manual, MIDI implementation 1.00 (fromDocs, docs/devices/boss-dr770.md).
//   F0 41 <dev> 00 1C 11 <address, 4> <size, 4> cs F7   request     F0 41 <dev> 00 1C 12 <address, 4> <data> cs F7   data, both ways
//   00 00 pp ..  pad pp of the kit that is selected   00 01 pp 00  its note   00 02 / 03 / 04  effects, curves, name   01 ..  global settings
//   02, 03, 04 00 00 00  all user kits, songs, patterns; the manual does not say what is in them: a dump keeps them whole.
import { blockMap, kitTranslator, range, chan, clamp, toBytes, toNumber, PANS, plus, signed, options, onOff } from './boss-dr-kit.js';
import { storeKeeper } from './store-keeper.js';

const UNIT = 'Boss DR-770', PADS = 55, NOTES = 660, FX = 715, BANK = 729, NAME = 732, at = (...a) => toNumber(a);
const wrap = (ctx, cmd, body) => [0xf0, 0x41, chan(ctx), 0, 0x1c, cmd, ...body, (128 - (body.reduce((s, x) => s + x, 0) & 127)) & 127, 0xf7];
const ours = (m) => m?.[0] === 0xf0 && m[1] === 0x41 && m[2] < 16 && m[3] === 0 && m[4] === 0x1c && (m[5] === 0x11 || m[5] === 0x12) && m.length > 12 && m[m.length - 1] === 0xf7;
const ask = (ctx, a, size) => wrap(ctx, 0x11, [...toBytes(a, 4), ...toBytes(size, 4)]), set = (ctx, a, data) => wrap(ctx, 0x12, [...toBytes(a, 4), ...Array.from(data, (x) => x & 127)]);
/** {cmd, at, data, size (of a request)} or null when the message is damaged or of another unit. */
function parse(m) {
  if (!ours(m)) return null; const body = Array.from(m.slice(6, -1)); if (body.some((x) => x > 127) || body.reduce((s, x) => s + x, 0) & 127) return null;
  const a = toNumber(body.slice(0, 4)), data = body.slice(4, -1); return m[5] === 0x11 ? (data.length === 4 ? { cmd: 0x11, at: a, size: toNumber(data), data: [] } : null) : { cmd: 0x12, at: a, data };
}
const link = { ours, ask, set, parse };
const KIT = blockMap(link, [...range(PADS).map((p) => ({ at: at(0, 0, p, 0), size: 12, label: 'a pad' })), ...range(PADS).map((p) => ({ at: at(0, 1, p, 0), size: 1, label: 'the note of a pad' })), { at: at(0, 2, 0, 0), size: 14, label: 'the effects' }, { at: at(0, 3, 0, 0), size: 3, label: 'the curves' }, { at: at(0, 4, 0, 0), size: 7, label: 'the name' }]);
const GLOBAL = blockMap(link, [{ at: at(1, 0, 0, 0), size: 5 }, { at: at(1, 1, 0, 0), size: 5 }, ...range(16).map((p) => ({ at: at(1, 2, p, 0), size: 4 }))]), DPP = 10;
/** The blocks that are only kept whole: label, address, bytes in MIDI. The unit ignores the size of a request here. */
const WHOLE = [['User kits', at(2, 0, 0, 0), at(0, 3, 0x12, 0)], ['Songs', at(3, 0, 0, 0), at(0, 2, 0x4e, 0x30)], ['User patterns', at(4, 0, 0, 0), at(0, 5, 0x37, 0x28)]];

export const INSTRUMENTS = `AttckK|RlDryK|Dry K|DryMdK|DryHdK|HeavyK|PillwK|VntgK1|VntgK2|JazzK1|JazzK2|MapleK|MpPlwK|MpRvbK|Real K|26DepK|Mid K1|Mid K2|BigLoK|WdBtrK|HbrdK1|HbrdK2|AmbntK|BoomrK|CompK1|CompK2|Deep K|RvrbK1|RvrbK2|Room K|DpRomK|MdVrbK|MonDpK|Easy K|Soft K|SolidK|ElecK1|ElecK2|HouseK|DanceK|Rap K1|Rap K2|PlstcK|GubbaK|JngleK|808 K1|808 K2|808ElK|808BmK|909 K1|909 K2|909HdK|Mid SS|Mid SR|Stl SH|Stl SR|BechSS|BechSR|PiccSS|PiccSH|HiPicS|OpnRmS|SlDrSS|SlDrSH|SlRmSS|SlRmSH|DryHdS|RngHdS|RckOnS|Funk S|SharpS|WrmHdS|DrFatS|SnapyS|Dry SS|Dry SH|Wet S|LAFatS|AcRimS|AmbntS|AttckS|BgShtS|Hall S|Hard S|LtMplS|LooseS|NatrlS|PowerS|RocknS|RckRmS|Real S|RockS1|RockS2|RngMpS|BrRlS1|BrRlS2|BrSlS1|BrSlS2|BrSlS3|BrSwiS|RegaeS|SwingS|90's S|DanceS|DopinS|HouseS|HsDpnS|JgTnyS|ElecS1|ElecS2|808 S1|808 S2|TR909S|AmbStk|HalStk|NatStk|MtlStk|808Stk|909Stk|StdT1S|StdT1H|StdT2S|StdT2H|VintT1|VintT2|JazzT1|JazzT2|FuseT1|FuseT2|BowlT1|BowlT2|AmboT1|AmboT2|BrshT1|BrshT2|DbHdT1|DbHdT2|LiteT1|LiteT2|RealT1|RealT2|RingT1|RingT2|RoomT1|RoomT2|RockT1|RockT2|ElecT1|ElecT2|808Tom|909Tom|PureCH|PureOH|PedlHH|16 CHH|16HfOH|16 OHH|16PdHH|PopCHH|PopOHH|RealCH|RealOH|BrsCHH|BrsOHH|808CHH|808OHH|909CHH|909OHH|78 CHH|78 OHH|CrshC1|CrshC2|CrshC3|SftCrC|PgyCrC|SplshC|ChinaC|RideC1|RideC2|SzlRdC|RdBlC1|RdBlC2|BrCrsS|BrRidC|LrgGng|TR808C|TR606C|Cowbel|Tambrn|SlBell|Casta|Triang|Wodblk|BongoH|BongoL|CngHMt|CngSlp|CngHOp|CngLOp|TmblHi|TmblLo|TmblSd|Claves|Vibslp|GuiroS|GuiroL|Marcas|Shaker|Cabasa|WhislS|WhislL|Agogo|CuicHi|CuicLo|SurdMt|SurdOp|Tabla1|Tabla2|Tabla3|RlClap|55Clav|78Cow|78Beat|78Guir|78Tamb|78Marc|808Cng|808Clv|808Mrc|808Clp|808Cow|Scrch1|Scrch2|ScrtSn|JnglHH|HiQ|TapRwd|PhilHt|DncShk|BeamHQ|MtlSwp|AngBrd|RevKik|RevSnr|RevTom|RevCym|KikAmb|SnrAmb|TomAmb|LngVrb|GatVrb|AcouBs|FingBs|SlapBs|303 Bs|Off`.split('|');
/** Instruments (from 0) that Nuance changes: one or two stars in the list; that ignore Pan: three stars. */
const inRanges = (list) => (i) => list.some((r) => (Array.isArray(r) ? i + 1 >= r[0] && i + 1 <= r[1] : i + 1 === r));
export const NUANCE = inRanges([1, [3, 16], [18, 21], 23, 27, [29, 42], 44, [46, 50], [52, 63], [78, 86], [89, 91], 93, 94, [96, 107], [109, 111], 113, [120, 156], [159, 162], 165, 166, 175, [178, 182], 188, [194, 201], 203, 212, [215, 217], 219, 227, [232, 234], 236, 240, [242, 245], 252]);
export const NOPAN = inRanges([[64, 70], 72, 77, 92, 115, [247, 251]]);
/** Pads and the notes that play them at the start; then an instrument (from 1) for each of these notes 27-81 (our choice). */
const LABELS = range(PADS).map((p) => (p < 16 ? 'A' : p < 32 ? 'B' : '-') + String((p < 32 ? p % 16 : p - 32) + 1).padStart(2, '0'));
const NOTE = [49, 57, 53, 51, 50, 48, 45, 41, 37, 39, 56, 44, 36, 38, 42, 46, 69, 75, 70, 58, 67, 68, 73, 74, 60, 61, 66, 65, 54, 62, 63, 64, 27, 28, 29, 30, 31, 32, 33, 34, 35, 40, 43, 47, 52, 55, 59, 71, 72, 76, 77, 78, 79, 80, 81];
const START = [240, 230, 233, 233, 117, 228, 222, 222, 18, 15, 118, 91, 230, 81, 141, 161, 141, 154, 140, 162, 140, 140, 171, 140, 178, 177, 181, 189, 176, 188, 172, 204, 179, 194, 195, 196, 198, 199, 200, 201, 212, 212, 209, 207, 210, 211, 205, 206, 203, 193, 193, 213, 214, 192, 192];
const CURVES = options(['EXP1', 'LIN1', 'EXP2', 'LIN2', 'XFDO', 'XFDI', 'FIX1', 'FIX2']);
/** The two last signs of the unit are arrows. */
const name = (d) => Array.from(d.slice(NAME, NAME + 7), (x) => (x === 126 ? '→' : x === 127 ? '←' : x > 31 && x < 126 ? String.fromCharCode(x) : ' ')).join('').trimEnd();
const setName = (d, t) => { const s = [...String(t ?? '')]; for (let i = 0; i < 7; i++) { const c = s[i] ?? ' '; d[NAME + i] = c === '→' ? 126 : c === '←' ? 127 : /[ -}]/.test(c) ? c.charCodeAt(0) : 32; } return d; };
const init = () => { const d = new Uint8Array(KIT.size); for (let p = 0; p < PADS; p++) { const i = START[NOTE[p] - 27] - 1; d.set([i >> 4, i & 15, 12, 7, 1, 112, 31, 7, 1, 0, 4, 0], 12 * p); d[NOTES + p] = NOTE[p]; } for (const n of [42, 44, 46]) d[12 * NOTE.indexOf(n) + 9] = 1; d.set([1, 12, 2, 4, 5, 0, 0, 8, 8, 4, 0, 5, 6, 6], FX); d.set([1, 1, 0], BANK); return setName(d, 'Init'); };
const inst = (d, p) => 16 * d[12 * p] + d[12 * p + 1], isDelay = (d) => d[FX] > 2, single = (d) => d[FX + 5] === 1;

// ------------------------------------------------------------------ parameters
const send = (map, from, n, key) => (_v, ctx, d) => Object.assign([map.part(d, ctx, from, n)], { sendKey: key });
const par = (map, key, from, group, label, min, max, x = {}, n = 1) => ({ key, offset: from, ...(n > 1 ? { size: n } : {}), group, label, min, max, control: 'knob', ...x, send: send(map, from, n, key) });
const BANKS = ['Bank A', 'Bank B', 'Pads -01 to -23'], bankOf = (p) => Math.min(2, p >> 4), pair = (o, k) => ({ get: (d) => (d[o] << k) + d[o + 1], set: (d, v) => { d[o] = v >> k; d[o + 1] = v & ((1 << k) - 1); } });
const one = (o, mid) => signed((d) => d[o], (d, v) => { d[o] = v; }, mid), cents = (o) => { const p = pair(o, 7); return signed(p.get, p.set, 240, 10); };
const COLUMNS = ['inst', 'level', 'pitch', 'decay', 'nuance', 'pan', 'atype', 'rev', 'fla', 'note'];
const pad = (p) => {
  const o = 12 * p, g = BANKS[bankOf(p)], S = { section: `b${bankOf(p)}`, control: 'number' }, a = (k, off, l, lo, hi, x, n) => par(KIT, `${k}${p}`, off, g, l, lo, hi, { ...S, ...x }, n);
  return [
    a('inst', o, 'Instrument', 0, 255, { ...options(INSTRUMENTS), ...pair(o, 4) }, 2), a('level', o + 2, 'Level', 0, 15), a('pitch', o + 4, 'Pitch, cents', -2400, 2400, { ...cents(o + 4), help: 'In steps of 10 cents. Some instruments stop at a smaller change' }, 2), a('decay', o + 6, 'Decay', -31, 31, one(o + 6, 31)),
    a('nuance', o + 3, 'Nuance', -7, 7, { ...one(o + 3, 7), dynamic: (d) => ({ help: NUANCE(inst(d, p)) ? 'Where the stick hits. Higher: nearer to the center' : 'Has no effect on this instrument' }) }), a('pan', o + 7, 'Pan', 0, 15, { ...options([...range(15).map(PANS.format), 'INDIV']), dynamic: (d) => ({ help: NOPAN(inst(d, p)) ? 'Only INDIV has an effect on this instrument' : 'INDIV: the individual output' }) }),
    a('atype', o + 8, 'Assign type', 0, 15, { ...options(['MONO', ...range(7).map((i) => `M EXC${i + 1}`), 'POLY', ...range(7).map((i) => `P EXC${i + 1}`)]), get: (d) => 8 * d[o + 8] + d[o + 9], set: (d, v) => { d[o + 8] = v >> 3; d[o + 9] = v & 7; }, help: 'Sounds with the same EXC number stop each other' }, 2),
    a('rev', o + 10, 'Reverb', 0, 9, { dynamic: (d) => ({ help: single(d) ? 'The level at the individual output, for pads with Pan INDIV' : 'How much goes to the reverb' }) }), a('fla', o + 11, 'Flanger', 0, 9), a('note', NOTES + p, 'MIDI note', 27, 81, { help: 'If two pads have the same note, only the first one sounds' }),
  ];
};
const fx = (k, i, g, l, hi, x) => par(KIT, k, FX + i, g, l, 0, hi, { section: 'kit', ...x });
const kitParams = [
  ...range(PADS).flatMap(pad), fx('rtype', 0, 'Reverb', 'Type', 4, { ...options(['HALL', 'ROOM', 'PLATE', 'DELAY', 'PAN-DLY']), relayout: true }), fx('rtime', 1, 'Reverb', 'Time', 31),
  fx('rlpf', 2, 'Reverb', 'Low-pass', 7, { help: 'Higher: fewer high frequencies' }), fx('dfb', 3, 'Reverb', 'Delay feedback', 15, { dynamic: (d) => ({ hidden: !isDelay(d) }) }), fx('rlev', 4, 'Reverb', 'Level', 9), fx('rout', 5, 'Reverb', 'Used as', 1, { ...options(['Reverb', 'Individual output']), help: 'With the individual output there is no reverb' }),
  fx('ftype', 6, 'Flanger', 'Type', 1, options(['CHORUS', 'FLANGER'])), fx('fdly', 7, 'Flanger', 'Delay', 31), fx('fdep', 8, 'Flanger', 'Depth', 15), fx('frate', 9, 'Flanger', 'Rate', 15), fx('ffb', 10, 'Flanger', 'Feedback', 15), fx('flev', 11, 'Flanger', 'Level', 9),
  fx('eqh', 12, 'Equalizer', 'High', 12, plus(6, 2, ' dB')), fx('eql', 13, 'Equalizer', 'Low', 12, plus(6, 2, ' dB')),
  par(KIT, 'curveA', BANK, 'Pad banks', 'Curve, bank A', 0, 7, { section: 'kit', ...CURVES }), par(KIT, 'curveB', BANK + 1, 'Pad banks', 'Curve, bank B', 0, 7, { section: 'kit', ...CURVES }), par(KIT, 'layer', BANK + 2, 'Pad banks', 'Play both banks together', 0, 1, { section: 'kit', ...onOff }),
];

// ------------------------------------------------------------------ kits
export const PRESETS = 'Standrd|Room 1|Power 1|Elctro1|TR808 1|Jazz 1|Brushes|Ambient|Big|Exprsn|Power 2|Loud|Studio|Power 3|TR808 2|TR909|Dance 1|Rock|Funk 1|Funk 2|HipHop|House|DrumnBs|Techno|Brazil|India|Room 2|Room 3|Fusion|Natural|Ballad|Groove|Boom|Jazz 2|Afro 1|HvyFunk|Folk|StdLyr|Blues|Gospel|Jazz 3|BigFunk|Samba|Reggae|Salsa|Tabla|Elctro2|Vintage|Ring|Light|Afro 2|Dance 2|Delay|FlngDly|Drm&Prc|SFX|CtryBas|SmbaBas|BluzBas|RockBas|FunkBas|BrshBas|SynBass|AcoBass'.split('|');
const programOf = (bank, i) => 64 * Number(bank) + i;
const keeper = storeKeeper({ unit: UNIT, what: 'part', keyOf: (m) => { const p = parse(m), b = p?.cmd === 0x12 && KIT.find(p.at); return b ? b.from : null; }, ask: (k, ctx) => KIT.ask(ctx, KIT.blocks.find((b) => b.from === k)), answers: (k) => (raw) => { const p = parse(raw); return p?.cmd === 0x12 && KIT.find(p.at)?.from === k; }, label: (k) => (k < NOTES ? `Pad ${LABELS[k / 12]}` : k < FX ? `Note of pad ${LABELS[k - NOTES]}` : `Kit: ${KIT.blocks.find((b) => b.from === k).label}`) });
const wait = (api) => new Promise((ok) => { setTimeout(ok, api.g?.demo ? 1 : 300); });
const T = kitTranslator({
  id: 'boss-dr770', size: KIT.size, name, setName, init, insts: INSTRUMENTS, pads: LABELS,
  get: (d, p) => { const o = 12 * p; return { note: d[NOTES + p], inst: inst(d, p), level: d[o + 2] / 15, pan: d[o + 7] > 14 ? 0 : (d[o + 7] - 7) / 7, cents: 10 * ((d[o + 4] << 7) + d[o + 5] - 240), sends: { reverb: d[o + 10] / 9, chorus: d[o + 11] / 9 }, group: d[o + 9] }; },
  put: (d, p, x) => { const o = 12 * p; d[o] = x.inst >> 4; d[o + 1] = x.inst & 15; if (Number.isFinite(x.level)) d[o + 2] = clamp(15 * x.level, 0, 15); if (Number.isFinite(x.pan)) d[o + 7] = clamp(7 + 7 * x.pan, 0, 14); const v = clamp(240 + x.cents / 10, 0, 480); d[o + 4] = v >> 7; d[o + 5] = v & 127; if (x.sends) { d[o + 10] = clamp(9 * (x.sends.reverb ?? 0), 0, 9); d[o + 11] = clamp(9 * (x.sends.chorus ?? 0), 0, 9); } d[o + 9] = clamp(x.group ?? 0, 0, 7); },
});
const kit = {
  key: 'kit', page: 'Kit', icon: '◆', label: 'Kit', size: KIT.size, autoLoad: true, init, name, setName, needs: ['sysex', 'reply'], params: kitParams, cols: 4, ...T,
  nameField: { length: 7, get: name, set: setName, label: 'Name', help: 'Seven letters, digits and signs. Preset kits keep their names', send: (d, ctx) => [KIT.part(d, ctx, NAME, 7)] },
  sections: [{ key: 'b0', label: 'Bank A' }, { key: 'b1', label: 'Bank B' }, { key: 'b2', label: 'Other pads' }, { key: 'kit', label: 'Effects' }],
  layout: [...BANKS.map((group, b) => ({ group, wide: true, rows: range(PADS).filter((p) => bankOf(p) === b).map((p) => ({ label: LABELS[p], keys: COLUMNS.map((k) => k + p) })) })), { group: 'Reverb' }, { group: 'Flanger' }, { group: 'Equalizer' }, { group: 'Pad banks' }],
  note: 'The kit that is selected on the unit: changes are heard at once. User kits (65 to 128) keep them, preset kits (1 to 64) lose them when another kit is selected.',
  fetch: (api) => KIT.read(api), receive: (raw, d) => { const x = Uint8Array.from(d ?? init()); return KIT.take(raw, x) ? x : null; },
  sendAll: { label: 'Send to the kit', title: 'Replaces the kit that is selected on the unit; a user kit keeps it', memory: true, build: (d, ctx) => KIT.messages(d, ctx) },
  toSyx: (d, ctx) => KIT.messages(d, ctx).flat(), fromSyx: (msgs) => KIT.gather(msgs), actions: [{ label: 'Init', title: 'A plain kit (not sent until you change something or press Send)', run: (api) => api.setData(init()) }, keeper.putBack],
  slots: {
    label: 'Kits', banks: [[0, 'Preset kits 1 to 64'], [1, 'User kits 65 to 128']], count: () => 64, slotLabel: (b, i) => String(programOf(b, i) + 1), name, names: (b) => (Number(b) ? null : PRESETS), namesSwitch: true, needs: ['sysex', 'reply'], recallNeeds: 'pc',
    recall: (b, i, ctx) => [[0xc0 | chan(ctx), programOf(b, i)]], note: () => 'Edit selects the kit on the unit and reads it. To copy a kit: open it, select the other user kit on the unit, then press Send to the kit.',
    fetch: async (api, b, i) => { const g = await GLOBAL.read(api); if (!g[1]) throw new Error('PRG is off on the Global page, so the editor cannot select a kit. Set it to On.'); await api.g.client.send(Uint8Array.from([0xc0 | chan(api.ctx), programOf(b, i)])); await wait(api); return KIT.read(api); },
  },
};
const gp = (k, i, g, l, lo, hi, x) => par(GLOBAL, k, i, g, l, lo, hi, x), STEPS = ['1/32', '1/16 triplet', '1/16', '1/8 triplet', '1/8', '1/4 triplet', '1/4', '1/2'], PLAY = 'Direct Pattern Play', RFM = 'Roll, flam and metronome';
const pattern = (p) => { const o = DPP + 4 * p, get = (d) => ((d[o] << 12) | (d[o + 1] << 8) | (d[o + 2] << 4) | d[o + 3]) + 1; return par(GLOBAL, `dpp${p}`, o, PLAY, `Pad ${p + 1}`, 1, 800, { control: 'number', get, set: (d, v) => { const n = v - 1; for (let k = 0; k < 4; k++) d[o + k] = (n >> (12 - 4 * k)) & 15; } }, 4); };
const global = {
  key: 'global', page: 'Global', icon: '⚙', label: 'Global', size: GLOBAL.size, mainlib: false, generator: false, name: () => '', needs: ['sysex', 'reply'], cols: 2, init: () => { const d = new Uint8Array(GLOBAL.size); d.set([0, 1, 1, 1, 0, 3, 8, 4, 4, 7]); for (let p = 0; p < 16; p++) d[DPP + 4 * p + 3] = p; return d; },
  params: [gp('sync', 0, 'MIDI', 'Sync', 0, 1, { ...options(['INT', 'MIDI']), help: 'The unit starts with INT each time it is switched on' }), gp('prg', 1, 'MIDI', 'Program change', 0, 1, onOff), gp('vol', 2, 'MIDI', 'Receive volume', 0, 1, onOff), gp('expr', 3, 'MIDI', 'Receive expression', 0, 1, onOff), gp('thru', 4, 'MIDI', 'Thru', 0, 1, { ...onOff, help: 'On: what comes in goes out again, and the unit sends nothing of its own playing' }),
    gp('roll', 5, RFM, 'Roll type', 1, 9, options([...STEPS, 'Flam'], 1)), gp('flam', 6, RFM, 'Flam interval', 0, 31), gp('ratio', 7, RFM, 'Flam ratio', 0, 7), gp('click', 8, RFM, 'Metronome level', 0, 7), gp('csel', 9, RFM, 'Metronome interval', 3, 7, options(STEPS.slice(2, 7), 3)), ...range(16).map(pattern)],
  groupInfo: { [PLAY]: { note: 'The pattern that each pad starts. 1 to 400 are presets, 401 to 800 are yours.' } }, layout: [{ group: 'MIDI' }, { group: RFM }, { group: PLAY, wide: true }],
  note: 'Changes go to the unit at once.', fetch: (api) => GLOBAL.read(api), receive: (raw, d) => { const x = Uint8Array.from(d ?? global.init()); return GLOBAL.take(raw, x) ? x : null; },
  sendAll: { label: 'Send to the DR-770', title: 'All settings of this page', memory: true, build: (d, ctx) => GLOBAL.messages(d, ctx) }, toSyx: (d, ctx) => GLOBAL.messages(d, ctx).flat(), fromSyx: (msgs) => GLOBAL.gather(msgs),
};

function simulate() {
  const st = { kits: range(128).map((i) => { const d = init(); d[2] = i % 16; d[FX] = i % 5; return setName(d, i < 64 ? PRESETS[i] : `Kit ${i + 1}`); }), sel: 64, global: global.init(), whole: WHOLE.map(([, , n], k) => Uint8Array.from({ length: n }, (_, i) => (i * 7 + k) & 15)) };
  return { state: st, handle(raw) {
    if ((raw[0] & 0xf0) === 0xc0) { if (st.global[1]) st.sel = raw[1]; return []; }
    if (raw[1] === 0x7e && raw[3] === 6 && raw[4] === 1) return [Uint8Array.from([0xf0, 0x7e, raw[2] & 15, 6, 2, 0x41, 0x1c, 1, 0, 0, 0, 2, 0, 0, 0xf7])];
    const p = parse(raw); if (!p) return []; const c = { channel: raw[2] }, d = st.kits[st.sel], w = WHOLE.findIndex(([, a, n]) => p.at >= a && p.at < a + n);
    if (p.cmd === 0x12) { KIT.take(raw, d); GLOBAL.take(raw, st.global); if (w >= 0) st.whole[w].set(p.data, p.at - WHOLE[w][1]); return []; }
    if (w >= 0) return p.at === WHOLE[w][1] ? range(Math.ceil(WHOLE[w][2] / 128)).map((i) => Uint8Array.from(set(c, p.at + 128 * i, st.whole[w].slice(128 * i, 128 * i + 128)))) : [];
    const [m, x] = KIT.find(p.at) ? [KIT, d] : [GLOBAL, st.global], b = m.find(p.at); return b ? [Uint8Array.from(set(c, p.at, x.slice(b.from + p.at - b.at, Math.min(b.from + b.size, b.from + p.at - b.at + p.size))))] : [];
  } };
}
const area = (p) => (KIT.find(p.at) ? 'the kit that is selected' : GLOBAL.find(p.at) ? 'global settings' : WHOLE.find(([, a, n]) => p.at >= a && p.at < a + n)?.[0].toLowerCase());
const step = (label, a, n, seconds) => ({ label, entry: label, group: label, bytes: (ctx) => ask(ctx, a, n), accept: (raw) => { const p = parse(raw); return p?.cmd === 0x12 && p.at >= a && p.at < a + n; }, expect: (got) => got.reduce((s, m) => s + parse(m).data.length, 0) >= n, timeout: 3000, quiet: 1500, seconds });
const small = (label, b) => ({ ...step(label, b.at, b.size, 0.1), entry: 'Global', group: 'Global' });
export default {
  coverage: 'Edits every setting of a drum kit and the global settings, and keeps all user kits, songs and patterns in a complete dump. Built from the owner\'s manual, not checked on a unit.',
  fromDocs: true, deviceId: false, identity: { family: [0x1c, 1], model: [0, 0] }, minGap: 20, sysex: { manufacturer: [0x41], model: [0, 0x1c] },
  unitSetup: [
    { name: 'MIDIch', value: 'the channel on this page', where: 'MIDI button, then the arrow buttons', need: 'every message of this editor.', required: true },
    { name: 'RxEXC', value: 'ON', where: 'MIDI button, then the arrow buttons', need: 'reading and changes.', required: true, more: 'The unit takes these messages only while it is stopped.' },
    { name: 'PRG', value: 'ON', where: 'MIDI button, then the arrow buttons', need: 'selecting kits.' },
  ],
  recognise: (raw) => { const p = parse(raw); return !!p && !!area(p); }, isOwn: ours, isRequest: (raw) => ours(raw) && raw[5] === 0x11, skipOnSend: (raw) => { if (!ours(raw)) return null; const p = parse(raw); return p && area(p) ? null : 'its address is not one of the unit'; },
  describe: (raw) => { if (!ours(raw)) return null; const p = parse(raw), a = p && area(p); return a ? `${UNIT} ${p.cmd === 0x11 ? 'request: ' : ''}${a}` : `${UNIT} message that is damaged or unknown`; },
  beforeWrite: (api, msgs, x) => { keeper.kept.saved.clear(); return keeper.beforeWrite(api, msgs, x); }, simulate,
  libraryItems: (msgs) => { const k = KIT.gather(msgs), g = GLOBAL.gather(msgs); return [...(k ? [{ key: 'kit', label: 'Kit', msgs: KIT.messages(k, {}), name: name(k), object: 'kit', data: k }] : []), ...(g ? [{ key: 'global', label: 'Global', msgs: GLOBAL.messages(g, {}), name: 'Global', object: 'global', data: g }] : [])]; },
  objects: [kit, global], requests: [{ label: 'Pad A01', bytes: (ctx) => ask(ctx, 0, 12) }, { label: 'Name of the kit', bytes: (ctx) => ask(ctx, at(0, 4, 0, 0), 7) }],
  fullDump: [...GLOBAL.blocks.map((b, i) => small(['Global: MIDI', 'Global: roll, flam and metronome'][i] ?? `Global: pattern of pad ${i - 1}`, b)), step(...WHOLE[0], 18), step(...WHOLE[1], 15), step(...WHOLE[2], 32)],
  _test: { KIT, GLOBAL, parse, ask, set, NOTE, WHOLE, LABELS },
};
