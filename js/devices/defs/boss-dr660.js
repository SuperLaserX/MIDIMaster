// Boss DR-660 Dr. Rhythm (1992): from its owner's manual, MIDI implementation 1.00 (fromDocs, docs/devices/boss-dr660.md).
//   00 00 pp ..  pad pp of the kit that is selected   00 01 / 02 / 03 / 04  its notes, effects, curves, name   01 ..  global settings
//   02, 03, 04 00 00 00  all user kits, songs, patterns, as half bytes; the manual does not say what is in them: a dump keeps them whole.
import { rolandLink, blockMap, kitTranslator, range, chan, clamp, toNumber, PANS, signed, options, onOff, textOf, putText } from './boss-dr-kit.js';
import { storeKeeper } from './store-keeper.js';

const UNIT = 'Boss DR-660', PADS = 55, NOTES = 660, FX = 715, BANK = 728, NAME = 731, at = (...a) => toNumber(a);
const link = rolandLink({ model: 0x52, width: 4, dev: chan, top: 15 }), { ask, set, parse, ours } = link;
const KIT = blockMap(link, [...range(PADS).map((p) => ({ at: at(0, 0, p, 0), size: 12, label: 'a pad' })), { at: at(0, 1, 0, 0), size: PADS, label: 'the notes' }, { at: at(0, 2, 0, 0), size: 13, label: 'the effects' }, { at: at(0, 3, 0, 0), size: 3, label: 'the curves' }, { at: at(0, 4, 0, 0), size: 7, label: 'the name' }]);
const GLOBAL = blockMap(link, [{ at: at(1, 0, 0, 0), size: 5 }, { at: at(1, 1, 0, 0), size: 5 }]);
/** The blocks that are only kept whole: label, address, bytes in MIDI. */
const WHOLE = [['User kits', at(2, 0, 0, 0), 25600], ['Songs', at(3, 0, 0, 0), 4000], ['Patterns', at(4, 0, 0, 0), 28020]];

export const INSTRUMENTS = `Ambo K|AttakK|BBallK|BoSldK|BreatK|BriteK|DanceK|Deep K|DelayK|Door K|DpVrbK|Dry K1|Dry K2|Dull K|ElecK1|ElecK2|GateK1|GateK2|Hard K|HouseK|HybrdK|MdVrbK|MondoK|MonDpK|PillwK|PunchK|Rap K|Real K|RevrbK|RoomK1|RoomK2|SharpK|ShellK|SmashK|Soft K|SolidK|StrenK|Syn K|TeknoK|Thud K|TightK|Tom K|TR808K|TR909K|VbSldK|VerbyK|Wood K|808AcK|808ElK|808GtK|909HdK|AttakS|BgShtS|BrethS|BriteS|BrRlS1|BrRlS2|BrSlS1|BrSlS2|BrSlS3|BrSwiS|ChopS1|ChopS2|CrkerS|CrudyS|DanceS|DelayS|Digi S|DiscoS|DopinS|ElecS1|ElecS2|Fat S|FX S|GlassS|Grab S|Hard S|HousS1|HousS2|HousS3|HsDpnS|Huge S|HyperS|LA S|LAFatS|LiteS1|LiteS2|LooseS|NastyS|NoiseS|PiccS1|PiccS2|PiccS3|PowerS|RadioS|RaspyS|RckerS|RckinS|RckLtS|RckPwS|RckRmS|RckSpS|RealS1|RealS2|ReggS1|ReggS2|Ring S|RockS1|RockS2|SplatS|SprLtS|SprWkS|SwingS|Thin S|TightS|Tiny S|TrashS|TR808S|TR909S|Yep S|90's S|909LtS|909RnS|AmbStk|HalStk|MtlStk|Sticks|808Stk|AmboT1|AmboT2|AmboT3|AmboT4|BoosTH|BoosTL|BrshT1|BrshT2|BrshT3|BrshT4|Dry T1|Dry T2|Dry T3|Dry T4|ElecT1|ElecT2|ElecT3|ElecT4|LiteT1|LiteT2|LiteT3|LiteT4|RealT1|RealT2|RealT3|RealT4|Rim T1|Rim T2|Rim T3|Rim T4|RockT1|RockT2|RockT3|RockT4|RoomT1|RoomT2|RoomT3|RoomT4|808Tom|PopCHH|PopOHH|RealCH|RealOH|RealPH|BrsCHH|BrsOHH|808CHH|808OHH|78 CHH|78 OHH|CrshC1|CrshC2|SplshC|ChinaC|Ride C|RidBlC|BrRidC|Cowbel|Tambrn|SlBell|Casta|Triang|Wodblk|BongoH|BongoL|CngHMt|CngSlp|CngHOp|CngLOp|Timbal|Claves|Vibslp|GuiroS|GuiroL|Marcas|Shaker|CabaUp|CabaDn|WhislS|WhislL|Agogo|Cuica|55Clav|78Cow|78Beat|78Guir|78Tamb|78Marc|808Cng|808Clv|808Mrc|808Clp|808Cow|Scrch1|Scrch2|Scrch3|Scrch4|HiQ|Snaps|Hoo!|Uut?|FXnoiz|Chink|DncClp|VrbClp|VrbSht|LtShot|FXShot|GlsSht|RevKik|RevSnr|RevTom|RevCym|RevCas|RevBt|RevHiQ|RevClp|RevSht|RevAmb|RevVrb|KikAmb|SnrAmb|TomAmb|LngVrb|GatVrb|SlapBs|Syn Bs|OFF`.split('|');
/** Pads and the notes that play them at the start; then an instrument for each of these notes 27-81 (our choice). */
const LABELS = range(PADS).map((p) => (p < 16 ? 'A' : p < 32 ? 'B' : '-') + String((p < 32 ? p % 16 : p - 32) + 1).padStart(2, '0'));
const NOTE = [49, 57, 53, 51, 50, 48, 45, 41, 37, 39, 42, 46, 36, 38, 44, 56, 69, 75, 70, 58, 67, 68, 73, 74, 60, 61, 66, 65, 54, 62, 63, 64, 27, 28, 29, 30, 31, 32, 33, 34, 35, 40, 43, 47, 52, 55, 59, 71, 72, 76, 77, 78, 79, 80, 81];
const START = [225, 234, 223, 224, 126, 198, 211, 214, 12, 11, 125, 103, 219, 90, 153, 169, 152, 171, 152, 170, 151, 151, 178, 150, 182, 181, 183, 186, 180, 185, 179, 199, 182, 191, 192, 193, 195, 196, 197, 197, 208, 208, 205, 203, 206, 207, 200, 201, 198, 190, 190, 209, 209, 189, 189];
export const NUANCE = (i) => i < 123 || (i > 127 && i < 171) || [172, 173, 174, 175, 182, 183, 184].includes(i) || (i > 190 && i < 198) || i === 216 || (i > 232 && i < 240) || i === 253 || i === 254;
const NOPAN = (i) => i === 124 || i === 232 || (i > 243 && i < 253);
const DELAYS = [5, 10, 20, 30, ...range(28).map((i) => 45 + 15 * i)], CURVES = options(['EXP1', 'LIN1', 'EXP2', 'LIN2', 'XFDO', 'XFDI', 'FIX1', 'FIX2']);
const init = () => { const d = new Uint8Array(KIT.size); for (let p = 0; p < PADS; p++) { const i = START[NOTE[p] - 27]; d.set([i >> 4, i & 15, 12, 7, 1, 112, 31, 7, 1, 0, 4, 0], 12 * p); d[NOTES + p] = NOTE[p]; } for (const n of [42, 44, 46]) d[12 * NOTE.indexOf(n) + 9] = 1; d.set([1, 12, 2, 4, 5, 0, 0, 8, 8, 4, 0, 5, 0], FX); d.set([1, 1, 0], BANK); return putText(d, NAME, 7, 'Init'); };
const inst = (d, p) => 16 * d[12 * p] + d[12 * p + 1], isDelay = (d) => d[FX] > 2;

// ------------------------------------------------------------------ parameters
const send = (map, from, n, key) => (_v, ctx, d) => Object.assign([map.part(d, ctx, from, n)], { sendKey: key });
const par = (map, key, from, group, label, min, max, x = {}, n = 1) => ({ key, offset: from, ...(n > 1 ? { size: n } : {}), group, label, min, max, control: 'knob', ...x, send: send(map, from, n, key) });
const BANKS = ['Bank A', 'Bank B', 'Pads -01 to -23'], bankOf = (p) => Math.min(2, p >> 4), pair = (o, k) => ({ get: (d) => (d[o] << k) + d[o + 1], set: (d, v) => { d[o] = v >> k; d[o + 1] = v & ((1 << k) - 1); } });
const one = (o, mid) => signed((d) => d[o], (d, v) => { d[o] = v; }, mid), cents = (o) => { const p = pair(o, 7); return signed(p.get, p.set, 240, 10); };
const COLUMNS = ['inst', 'level', 'pitch', 'decay', 'nuance', 'pan', 'atype', 'rev', 'cho', 'note'];
const pad = (p) => {
  const o = 12 * p, g = BANKS[bankOf(p)], S = { section: `b${bankOf(p)}`, control: 'number' }, a = (k, off, l, lo, hi, x, n) => par(KIT, `${k}${p}`, off, g, l, lo, hi, { ...S, ...x }, n);
  return [
    a('inst', o, 'Instrument', 0, 255, { ...options(INSTRUMENTS), ...pair(o, 4) }, 2), a('level', o + 2, 'Level', 0, 15), a('pitch', o + 4, 'Pitch, cents', -2400, 2400, { ...cents(o + 4), help: 'In steps of 10 cents. The range differs from sound to sound' }, 2), a('decay', o + 6, 'Decay', -31, 31, one(o + 6, 31)),
    a('nuance', o + 3, 'Nuance', -7, 7, { ...one(o + 3, 7), dynamic: (d) => ({ help: NUANCE(inst(d, p)) ? 'The tone of the sound' : 'Has no effect on this instrument' }) }), a('pan', o + 7, 'Pan', 0, 15, { ...options([...range(15).map(PANS.format), 'INDIV']), dynamic: (d) => ({ help: NOPAN(inst(d, p)) ? 'Has no effect on this instrument' : 'INDIV: the individual output' }) }),
    a('atype', o + 8, 'Assign type', 0, 15, { ...options(['MONO', ...range(7).map((i) => `M EXC${i + 1}`), 'POLY', ...range(7).map((i) => `P EXC${i + 1}`)]), get: (d) => 8 * d[o + 8] + d[o + 9], set: (d, v) => { d[o + 8] = v >> 3; d[o + 9] = v & 7; }, help: 'Sounds with the same EXC number stop each other' }, 2),
    a('rev', o + 10, 'Reverb', 0, 9), a('cho', o + 11, 'Chorus', 0, 9), a('note', NOTES + p, 'MIDI note', 27, 81),
  ];
};
const fx = (k, i, g, l, hi, x) => par(KIT, k, FX + i, g, l, 0, hi, { section: 'kit', ...x }), out = (n) => options([n === 1 ? 'Reverb' : 'Chorus', `Individual output ${n}`]);
const kitParams = [
  ...range(PADS).flatMap(pad), fx('rtype', 0, 'Reverb', 'Type', 4, { ...options(['HALL', 'ROOM', 'PLATE', 'DELAY', 'PAN-DLY']), relayout: true }), fx('rtime', 1, 'Reverb', 'Time', 31, { dynamic: (d) => (isDelay(d) ? { label: 'Delay time', format: (v) => `${DELAYS[v]} ms`, parse: (t) => DELAYS.reduce((b, x, i) => (Math.abs(x - Number.parseFloat(t)) < Math.abs(DELAYS[b] - Number.parseFloat(t)) ? i : b), 0) } : {}) }),
  fx('rlpf', 2, 'Reverb', 'Low-pass before it', 7, { help: 'Higher: fewer high frequencies' }), fx('dfb', 3, 'Reverb', 'Delay feedback', 15, { dynamic: (d) => ({ hidden: !isDelay(d) }) }), fx('rlev', 4, 'Reverb', 'Level', 9), fx('rout', 5, 'Reverb', 'Used as', 1, out(1)),
  fx('ctype', 6, 'Chorus', 'Type', 1, options(['CHORUS', 'FLANGER'])), fx('cdly', 7, 'Chorus', 'Delay', 31), fx('cdep', 8, 'Chorus', 'Depth', 15), fx('crate', 9, 'Chorus', 'Rate', 15), fx('cfb', 10, 'Chorus', 'Feedback', 15), fx('clev', 11, 'Chorus', 'Level', 9), fx('cout', 12, 'Chorus', 'Used as', 1, out(2)),
  par(KIT, 'curveA', BANK, 'Pad banks', 'Curve, bank A', 0, 7, { section: 'kit', ...CURVES }), par(KIT, 'curveB', BANK + 1, 'Pad banks', 'Curve, bank B', 0, 7, { section: 'kit', ...CURVES }), par(KIT, 'layer', BANK + 2, 'Pad banks', 'Play both banks together', 0, 1, { section: 'kit', ...onOff }),
];
const name = (d) => textOf(d, NAME, 7), setName = (d, t) => putText(d, NAME, 7, t);

// ------------------------------------------------------------------ kits
const PRESETS = ['Standard', 'Room', 'Power', 'Electronic', 'TR-808', 'Jazz', 'Brush'], PROGRAMS = [0, 8, 16, 24, 25, 32, 40], programOf = (bank, i) => (Number(bank) ? 64 + i : PROGRAMS[i]);
const keeper = storeKeeper({ unit: UNIT, what: 'part', keyOf: (m) => { const p = parse(m), b = p?.cmd === 0x12 && KIT.find(p.at); return b ? b.from : null; }, ask: (k, ctx) => KIT.ask(ctx, KIT.blocks.find((b) => b.from === k)), answers: (k) => (raw) => { const p = parse(raw); return p?.cmd === 0x12 && KIT.find(p.at)?.from === k; }, label: (k) => (k < NOTES ? `Pad ${LABELS[k / 12]}` : `Kit: ${KIT.blocks.find((b) => b.from === k).label}`) });
const wait = (api) => new Promise((ok) => { setTimeout(ok, api.g?.demo ? 1 : 300); });
const T = kitTranslator({
  id: 'boss-dr660', size: KIT.size, name, setName, init, insts: INSTRUMENTS, pads: LABELS,
  get: (d, p) => { const o = 12 * p; return { note: d[NOTES + p], inst: inst(d, p), level: d[o + 2] / 15, pan: d[o + 7] > 14 ? 0 : (d[o + 7] - 7) / 7, cents: 10 * ((d[o + 4] << 7) + d[o + 5] - 240), sends: { reverb: d[o + 10] / 9, chorus: d[o + 11] / 9 }, group: d[o + 9] }; },
  put: (d, p, x) => { const o = 12 * p; d[o] = x.inst >> 4; d[o + 1] = x.inst & 15; if (Number.isFinite(x.level)) d[o + 2] = clamp(15 * x.level, 0, 15); if (Number.isFinite(x.pan)) d[o + 7] = clamp(7 + 7 * x.pan, 0, 14); const v = clamp(240 + x.cents / 10, 0, 480); d[o + 4] = v >> 7; d[o + 5] = v & 127; if (x.sends) { d[o + 10] = clamp(9 * (x.sends.reverb ?? 0), 0, 9); d[o + 11] = clamp(9 * (x.sends.chorus ?? 0), 0, 9); } d[o + 9] = clamp(x.group ?? 0, 0, 7); },
});
const kit = {
  key: 'kit', page: 'Kit', icon: '◆', label: 'Kit', size: KIT.size, autoLoad: true, init, name, setName, needs: ['sysex', 'reply'], params: kitParams, cols: 3, ...T,
  nameField: { length: 7, get: name, set: setName, label: 'Name', help: 'Seven letters, digits and signs', send: (d, ctx) => [KIT.part(d, ctx, NAME, 7)] },
  sections: [{ key: 'b0', label: 'Bank A' }, { key: 'b1', label: 'Bank B' }, { key: 'b2', label: 'Other pads' }, { key: 'kit', label: 'Effects' }],
  layout: [...BANKS.map((group, b) => ({ group, wide: true, rows: range(PADS).filter((p) => bankOf(p) === b).map((p) => ({ label: LABELS[p], keys: COLUMNS.map((k) => k + p) })) })), { group: 'Reverb' }, { group: 'Chorus' }, { group: 'Pad banks' }],
  note: 'The kit that is selected on the unit: changes are heard at once. User kits (7 to 38) keep them, preset kits (0 to 6) lose them when another kit is selected.',
  fetch: (api) => KIT.read(api), receive: (raw, d) => { const x = Uint8Array.from(d ?? init()); return KIT.take(raw, x) ? x : null; },
  sendAll: { label: 'Send to the kit', title: 'Replaces the kit that is selected on the unit; a user kit keeps it', memory: true, build: (d, ctx) => KIT.messages(d, ctx) },
  toSyx: (d, ctx) => KIT.messages(d, ctx).flat(), fromSyx: (msgs) => KIT.gather(msgs), actions: [{ label: 'Init', title: 'A plain kit (not sent until you change something or press Send)', run: (api) => api.setData(init()) }, keeper.putBack],
  slots: {
    label: 'Kits', banks: [[0, 'Preset kits 0 to 6'], [1, 'User kits 7 to 38']], count: (b) => (Number(b) ? 32 : 7), slotLabel: (b, i) => String(Number(b) ? i + 7 : i), name, names: (b) => (Number(b) ? null : PRESETS), namesSwitch: true, needs: ['sysex', 'reply'], recallNeeds: 'pc',
    recall: (b, i, ctx) => [[0xc0 | chan(ctx), programOf(b, i)]], note: () => 'Edit selects the kit on the unit and reads it. To copy a kit: open it, select the other user kit on the unit, then press Send to the kit.',
    fetch: async (api, b, i) => { const g = await GLOBAL.read(api); if (!g[1]) throw new Error('PRG is off on the Global page, so the editor cannot select a kit. Set it to On.'); await api.g.client.send(Uint8Array.from([0xc0 | chan(api.ctx), programOf(b, i)])); await wait(api); return KIT.read(api); },
  },
};
const gp = (k, i, g, l, lo, hi, x) => par(GLOBAL, k, i, g, l, lo, hi, x), STEPS = ['1/32', '1/16 triplet', '1/16', '1/8 triplet', '1/8', '1/4 triplet', '1/4', '1/2'];
const global = {
  key: 'global', page: 'Global', icon: '⚙', label: 'Global', size: GLOBAL.size, mainlib: false, generator: false, name: () => '', needs: ['sysex', 'reply'], cols: 2, init: () => Uint8Array.from([0, 1, 1, 1, 0, 3, 8, 4, 4, 7]),
  params: [gp('sync', 0, 'MIDI', 'Sync', 0, 1, options(['INT', 'MIDI'])), gp('prg', 1, 'MIDI', 'Program change', 0, 1, onOff), gp('vol', 2, 'MIDI', 'Receive volume', 0, 1, onOff), gp('expr', 3, 'MIDI', 'Receive expression', 0, 1, onOff), gp('thru', 4, 'MIDI', 'Thru', 0, 1, { ...onOff, help: 'On: what comes in goes out again, and the unit sends nothing of its own playing' }),
    gp('roll', 5, 'Roll, flam and metronome', 'Roll interval', 1, 8, options(STEPS, 1)), gp('flam', 6, 'Roll, flam and metronome', 'Flam interval', 0, 31), gp('ratio', 7, 'Roll, flam and metronome', 'Flam ratio', 0, 7), gp('click', 8, 'Roll, flam and metronome', 'Metronome level', 0, 7), gp('csel', 9, 'Roll, flam and metronome', 'Metronome interval', 3, 7, options(STEPS.slice(2, 7), 3))],
  note: 'Changes go to the unit at once, and it keeps them.', fetch: (api) => GLOBAL.read(api), receive: (raw, d) => { const x = Uint8Array.from(d ?? global.init()); return GLOBAL.take(raw, x) ? x : null; },
  sendAll: { label: 'Send to the DR-660', title: 'All settings of this page', memory: true, build: (d, ctx) => GLOBAL.messages(d, ctx) }, toSyx: (d, ctx) => GLOBAL.messages(d, ctx).flat(), fromSyx: (msgs) => GLOBAL.gather(msgs),
};

function simulate() {
  const st = { kits: range(39).map((i) => { const d = init(); d[2] = i % 16; d[FX] = i % 5; return setName(d, i < 7 ? PRESETS[i] : `Kit ${i}`); }), sel: 7, global: global.init(), whole: WHOLE.map(([, , n], k) => Uint8Array.from({ length: n }, (_, i) => (i * 7 + k) & 15)) };
  return { state: st, handle(raw) {
    if ((raw[0] & 0xf0) === 0xc0) { const k = raw[1] > 63 && raw[1] < 96 ? raw[1] - 57 : PROGRAMS.indexOf(raw[1]); if (st.global[1] && k >= 0) st.sel = k; return []; }
    const p = parse(raw); if (!p) return []; const c = { channel: raw[2] }, d = st.kits[st.sel], w = WHOLE.findIndex(([, a, n]) => p.at >= a && p.at < a + n);
    if (p.cmd === 0x12) { KIT.take(raw, d); GLOBAL.take(raw, st.global); if (w >= 0) st.whole[w].set(p.data, p.at - WHOLE[w][1]); return []; }
    if (w >= 0) return range(Math.ceil(WHOLE[w][2] / 128)).map((i) => Uint8Array.from(set(c, p.at + 128 * i, st.whole[w].slice(128 * i, 128 * i + 128))));
    const [m, x] = KIT.find(p.at) ? [KIT, d] : [GLOBAL, st.global], b = m.find(p.at); return b ? [Uint8Array.from(set(c, p.at, x.slice(b.from + p.at - b.at, b.from + p.at - b.at + p.size)))] : [];
  } };
}
const area = (p) => (KIT.find(p.at) ? 'the kit that is selected' : GLOBAL.find(p.at) ? 'global settings' : WHOLE.find(([, a, n]) => p.at >= a && p.at < a + n)?.[0].toLowerCase());
const step = (label, a, n, seconds) => ({ label, entry: label, group: label, bytes: (ctx) => ask(ctx, a, n), accept: (raw) => { const p = parse(raw); return p?.cmd === 0x12 && p.at >= a && p.at < a + n; }, expect: (got) => got.reduce((s, m) => s + parse(m).data.length, 0) >= n, timeout: 3000, quiet: 1500, seconds });
export default {
  coverage: 'Edits every setting of a drum kit and the global settings, and keeps all kits, songs and patterns in a complete dump. Built from the owner\'s manual, not checked on a unit.',
  fromDocs: true, deviceId: false, identity: false, minGap: 20, sysex: { manufacturer: [0x41], model: [0x52] },
  unitSetup: [
    { name: 'MIDIch', value: 'the channel on this page', where: 'MIDI button, then the arrow buttons', need: 'every message of this editor.', required: true },
    { name: 'RxEXC', value: 'ON', where: 'MIDI button, then the arrow buttons', need: 'reading and changes.', required: true, more: 'The unit takes these messages only while it is stopped.' },
    { name: 'PRG', value: 'ON', where: 'MIDI button, then the arrow buttons', need: 'selecting kits.' },
  ],
  recognise: (raw) => { const p = parse(raw); return !!p && !!area(p); }, isOwn: ours, isRequest: (raw) => ours(raw) && raw[4] === 0x11, skipOnSend: (raw) => { if (!ours(raw)) return null; const p = parse(raw); return p && area(p) ? null : 'its address is not one of the unit'; },
  describe: (raw) => { if (!ours(raw)) return null; const p = parse(raw), a = p && area(p); return a ? `${UNIT} ${p.cmd === 0x11 ? 'request: ' : ''}${a}` : `${UNIT} message that is damaged or unknown`; },
  beforeWrite: (api, msgs, x) => { keeper.kept.saved.clear(); return keeper.beforeWrite(api, msgs, x); }, simulate,
  libraryItems: (msgs) => { const k = KIT.gather(msgs), g = GLOBAL.gather(msgs); return [...(k ? [{ key: 'kit', label: 'Kit', msgs: KIT.messages(k, {}), name: name(k), object: 'kit', data: k }] : []), ...(g ? [{ key: 'global', label: 'Global', msgs: GLOBAL.messages(g, {}), name: 'Global', object: 'global', data: g }] : [])]; },
  objects: [kit, global], requests: [{ label: 'Pad A01', bytes: (ctx) => ask(ctx, 0, 12) }, { label: 'Name of the kit', bytes: (ctx) => ask(ctx, at(0, 4, 0, 0), 7) }],
  fullDump: [step('Global: MIDI', at(1, 0, 0, 0), 5, 0.1), step('Global: roll, flam and metronome', at(1, 1, 0, 0), 5, 0.1), step(WHOLE[0][0], WHOLE[0][1], WHOLE[0][2], 13), step(WHOLE[1][0], WHOLE[1][1], WHOLE[1][2], 2), step(WHOLE[2][0], WHOLE[2][1], WHOLE[2][2], 14)],
  _test: { KIT, GLOBAL, parse, ask, set, NOTE, WHOLE, LABELS },
};
