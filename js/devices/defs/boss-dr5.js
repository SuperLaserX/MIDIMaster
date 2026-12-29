// Boss DR-5 Dr. Rhythm Section (1993): from its owner's manual, MIDI implementation p. 11-13 to 11-17 (fromDocs, docs/devices/boss-dr5.md).
//   kk 0r nn  user kit kk (0-15): 30 drum pads, three tracks, name   10 00 nn  system   20 00 00, 30 00 00  songs with patterns, chords:
//   one request each, kept whole, since the manual does not say what is in them.
import { rolandLink, blockMap, kitTranslator, range, chan, clamp, toNumber, PANS, plus, signed, options, onOff, textOf, putText } from './boss-dr-kit.js';
import { storeKeeper } from './store-keeper.js';

const UNIT = 'Boss DR-5', PADS = 30, KITS = 16, at = (...a) => toNumber(a), shiftOf = (n) => at(n, 0, 0);
const link = rolandLink({ model: 0x65, width: 3, dev: (ctx) => (ctx?.deviceId ?? 0) & 31, top: 31 }), { ask, set, parse, ours } = link;
const ROWS = [['the instruments', 0, 66], ['the pitch of the pads', 0, 60], ['the octaves', 30, 3], ['the notes', 0, 60], ['the levels', 0, 33], ['the pan', 0, 33], ['the decay', 0, 33], ['the name', 0, 6]];
const KIT = blockMap(link, ROWS.map(([label, from, size], r) => ({ at: at(0, r, from), size, label }))), [INST, PITCH, OCT, NOTES, LEVEL, PAN, DECAY, NAME] = KIT.blocks.map((b) => b.from);
const SYSTEM = blockMap(link, [{ at: at(16, 0, 0), size: 24 }]), WHOLE = [['Songs and patterns', at(32, 0, 0)], ['Chords', at(48, 0, 0)]], ALL = at(1, 0, 0);

export const INSTRUMENTS = `Piano1|Piano2|Honky|EPian1|EPian2|Clav|Vibe|Marimb|Organ1|Organ2|Organ3|Organ4|Accord|Harmo|NylGt1|NylGt2|StlGt1|StlGt2|12 Gt1|12 Gt2|Ukulel|Mandol|JazzGt|HawaGt|Cln Gt|Pop Gt|MutGt1|MutGt2|FnkGt1|FnkGt2|OvrGt1|OvrGt2|HevyGt|DistGt|FdbkGt|HarmGt|Feedbk|AcoBs1|AcoBs2|FngBs1|FngBs2|PickBs|FretBs|SlpBs1|SlpBs2|SlpBs3|SlpBs4|SlpBs5|SynBs1|SynBs2|SynBs3|SynBs4|SynBs5|Violin|Contra|Pizz|Timpan|Strin1|Strin2|Choir|Orches|Trumpt|MuteTp|Brass1|Brass2|Brass3|SopSax|TenSax|Oboe|Clarin|Flute|Square|Sine|Saw|Saw5th|Fantas|Warm|Poly|Sound|Sitar|Banjo|StlDr|Ambo K|BriteK|Cave K|Club K|DanceK|Dark K|Deep K|Dig K|Dry K|ElecK1|ElecK2|Flop K|GateK1|GateK2|Hall K|Hard K|HousK1|HousK2|MapleK|MondoK|MonstK|MufflK|Real K|RevrbK|Room K|RubbrK|SoftK1|SoftK2|SolidK|TR808K|TR909K|TightK|AcouS1|AcouS2|BrRl S|BrSlS1|BrSlS2|BrSwiS|Cool S|DanceS|DopinS|DoublS|Elec S|Fat S|Grab S|HouseS|HsDpnS|KettlS|LA S|LooseS|MapleS|NoiseS|NshvlS|Picc S|RadioS|RckRmS|RealS1|RealS2|RealS3|ReggS1|ReggS2|Ring S|RmGt S|Rock S|Slam S|SpoutS|StickS|TR808S|TR909S|TightS|Tiny S|Wood S|AmbStk|808Stk|AmboT1|AmboT2|AmboT3|AmboT4|BendT1|BendT2|BendT3|BendT4|BrshT1|BrshT2|BrshT3|BrshT4|DublT1|DublT2|DublT3|DublT4|Rim T1|Rim T2|Rim T3|Rim T4|RockT1|RockT2|RockT3|RockT4|808 T1|808 T2|AcoCHH|AcoOHH|AcoPHH|HvyCHH|HvyOHH|PopCHH|PopOHH|PopPHH|808CHH|808OHH|CrshC1|CrshC2|RidBlC|Ride C|RRdBlC|RRideC|SplshC|Cowbel|Tambrn|Casta|SlBell|TriMt|TriOp|WodBlk|BongoH|BongoL|CngHMt|CngSlp|CngHOp|CngLOp|Timbal|Claves|Vibslp|GuiroS|GuiroL|Marcas|Shaker|Cabasa|WhislS|WhislL|Agogo|Cuica|PandOp|PandMt|SurdOp|SurdMt|Tambrm|78Cow|78Beat|78Guir|78Tamb|808Clp|808Cow|808Cng|Flex|Flip|Gong|HiQ|Knock|ScrPl|ScrPs|Snaps|Storm|BSlide|GtScr1|GtScr2|GtScr3|RevKik|RevSnr|RevTom|RevCym|RevClp|RevBt|RevTam`.split('|');
const DRUM = 82, PITCHED = INSTRUMENTS.slice(0, DRUM).map((x, i) => [i, x]), DRUMS = INSTRUMENTS.slice(DRUM).map((x, i) => [i + DRUM, x]);
/** The notes of the pads at the start, and an instrument for each (our choice). */
const NOTE = [82, 60, 61, 80, 81, 58, 75, 54, 76, 77, 55, 49, 57, 53, 51, 37, 50, 48, 45, 41, 35, 40, 42, 26, 46, 36, 38, 44, 56, 39], START = [218, 206, 207, 203, 204, 214, 213, 200, 205, 205, 198, 192, 193, 194, 195, 148, 176, 177, 178, 179, 108, 135, 182, 188, 183, 104, 138, 184, 199, 233];
const LABELS = range(PADS).map((p) => String(p).padStart(2, '0')), nib = (d, o, v) => { d[o] = v >> 4; d[o + 1] = v & 15; }, of2 = (d, o) => 16 * d[o] + d[o + 1];
const init = () => { const d = new Uint8Array(KIT.size); for (let p = 0; p < PADS; p++) { nib(d, INST + 2 * p, START[p]); nib(d, PITCH + 2 * p, 128); nib(d, NOTES + 2 * p, NOTE[p]); d[LEVEL + p] = 12; d[PAN + p] = 7; d[DECAY + p] = 64; } for (let t = 0; t < 3; t++) { nib(d, INST + 60 + 2 * t, [0, 39, 57][t]); d[OCT + t] = t === 1 ? 0 : 1; d[LEVEL + 30 + t] = 12; d[PAN + 30 + t] = 7; d[DECAY + 30 + t] = 64; } return putText(d, NAME, 6, 'Init'); };
const name = (d) => textOf(d, NAME, 6), setName = (d, t) => putText(d, NAME, 6, t);

// ------------------------------------------------------------------ the kit that is open: changes go into it
const opened = new WeakMap(), kitOf = (ctx) => (ctx?.loaded && opened.get(ctx.loaded)) ?? 0, note = (api, n) => { if (api.ctx?.loaded) opened.set(api.ctx.loaded, n); };
const two = (o) => ({ size: 2, get: (d) => of2(d, o), set: (d, v) => nib(d, o, v) });
const kp = (key, o, section, group, label, min, max, x = {}) => ({ key, offset: o, section, group, label, min, max, control: 'number', ...x, send: (_v, ctx, d) => Object.assign([KIT.part(d, ctx, o, x.size ?? 1, shiftOf(kitOf(ctx)))], { sendKey: key }) });
const DEC = plus(64), OFF = { format: (v) => (v === 128 ? 'Off' : String(v)), parse: (t) => (/off/i.test(t) ? 128 : Number.parseInt(t, 10)) };
const HALF = [['a', 'Pads 00 to 14', range(15)], ['b', 'Pads 15 to 29', range(15, 15)]];
const pad = (p, s, g) => [
  kp(`inst${p}`, INST + 2 * p, s, g, 'Instrument', 82, 255, { ...two(INST + 2 * p), options: DRUMS, control: 'list' }), kp(`level${p}`, LEVEL + p, s, g, 'Volume', 0, 15), kp(`pitch${p}`, PITCH + 2 * p, s, g, 'Pitch, cents', -700, 700, { size: 2, ...signed((d) => of2(d, PITCH + 2 * p), (d, v) => nib(d, PITCH + 2 * p, v), 128, 10) }), kp(`decay${p}`, DECAY + p, s, g, 'Decay', -31, 31, signed((d) => d[DECAY + p], (d, v) => { d[DECAY + p] = v; }, 64)),
  kp(`pan${p}`, PAN + p, s, g, 'Pan', 0, 14, options(range(15).map(PANS.format))), kp(`note${p}`, NOTES + 2 * p, s, g, 'MIDI note', 0, 128, { ...two(NOTES + 2 * p), get: (d) => Math.min(128, of2(d, NOTES + 2 * p)), set: (d, v) => nib(d, NOTES + 2 * p, v > 127 ? 255 : v), ...OFF }),
];
const track = (t) => { const g = `Track ${t + 1}`, i = 30 + t; return [kp(`tinst${t}`, INST + 2 * i, 't', g, 'Instrument', 0, 81, { ...two(INST + 2 * i), options: PITCHED, control: 'list' }), kp(`toct${t}`, OCT + t, 't', g, 'Octave shift', 0, 2, options(['-1', '0', '+1'])), kp(`tlev${t}`, LEVEL + i, 't', g, 'Volume', 0, 15, { control: 'knob' }), kp(`tpan${t}`, PAN + i, 't', g, 'Pan', 0, 14, { ...PANS, control: 'knob' }), kp(`tdec${t}`, DECAY + i, 't', g, 'Release', 33, 95, { ...DEC, control: 'knob' })]; };

const PRESETS = "Heavy|Arena|Fx|Hybrid|Ballad|Studio|Dance1|Dance2|Dance3|Count1|Count2|Rock 1|Rock 2|Rocker|Mixtur|Live|House|Club|Funk 1|Funk 2|Funny|Pop 1|Pop 2|Pop 3|Pop 4|Blues1|Blues2|'70s|Dry|Ambo|R&B 1|R&B 2|Acous1|Acous2|Ensemb|Resort|World|Reggae|Perc|Latin|Stndrd|Room|Power|Electr|TR-808|Jazz|Brush|Orches".split('|');
const programOf = (b, i) => (Number(b) === 0 ? 104 + i : i < 40 ? 64 + i : [0, 8, 16, 24, 25, 32, 40, 48][i - 40]), two0 = (n) => String(n).padStart(2, '0');
const place = (p) => { const n = Math.floor(p.at / shiftOf(1)); return n < KITS && KIT.find(p.at - shiftOf(n)) ? { n, b: KIT.find(p.at - shiftOf(n)) } : null; };
const partial = new Map();
const keeper = storeKeeper({
  unit: UNIT, what: 'part', keyOf: (m) => { const p = parse(m), x = p?.cmd === 0x12 && place(p); return x ? 1000 * x.n + x.b.from : null; }, ask: (k, ctx) => KIT.ask(ctx, KIT.blocks.find((b) => b.from === k % 1000), shiftOf(Math.floor(k / 1000))),
  answers: (k) => { const n = Math.floor(k / 1000), b = KIT.blocks.find((x) => x.from === k % 1000), got = []; partial.set(k, got); return (raw) => { const p = parse(raw), x = p?.cmd === 0x12 && place(p); if (!x || x.n !== n || x.b !== b) return false; KIT.take(raw, got, shiftOf(n)); return KIT.whole(got, b); }; },
  toStore: (raw, k) => { const b = KIT.blocks.find((x) => x.from === k % 1000); return set({ deviceId: raw[2] }, b.at + shiftOf(Math.floor(k / 1000)), partial.get(k).slice(b.from, b.from + b.size)); }, label: (k) => `Kit U${two0(Math.floor(k / 1000))}: ${KIT.blocks.find((b) => b.from === k % 1000).label}`,
});
const T = kitTranslator({
  id: 'boss-dr5', size: KIT.size, name, setName, init, insts: INSTRUMENTS, first: DRUM, pads: LABELS,
  get: (d, p) => { const n = of2(d, NOTES + 2 * p); return { note: n > 127 ? null : n, inst: of2(d, INST + 2 * p), level: d[LEVEL + p] / 15, pan: (d[PAN + p] - 7) / 7, cents: 10 * (of2(d, PITCH + 2 * p) - 128) }; },
  put: (d, p, x) => { nib(d, INST + 2 * p, x.inst); if (Number.isFinite(x.level)) d[LEVEL + p] = clamp(15 * x.level, 0, 15); if (Number.isFinite(x.pan)) d[PAN + p] = clamp(7 + 7 * x.pan, 0, 14); nib(d, PITCH + 2 * p, clamp(128 + x.cents / 10, 58, 198)); },
});
const readKit = async (api, n) => { const d = await KIT.read(api, shiftOf(n)); note(api, n); return d; }, same = (a, b) => a.every((x, i) => x === b[i]);
const kit = {
  key: 'kit', page: 'Kit', icon: '◆', label: 'Kit', size: KIT.size, autoLoad: true, init, name, setName, needs: ['sysex', 'reply'], cols: 3, ...T,
  params: [...HALF.flatMap(([s, g, list]) => list.flatMap((p) => pad(p, s, g))), ...range(3).flatMap(track)],
  nameField: { length: 6, get: name, set: setName, label: 'Name', help: 'Six letters, digits and signs', send: (d, ctx) => [KIT.part(d, ctx, NAME, 6, shiftOf(kitOf(ctx)))] },
  sections: [{ key: 'a', label: 'Pads 00-14' }, { key: 'b', label: 'Pads 15-29' }, { key: 't', label: 'Tracks 1-3' }],
  layout: [...HALF.map(([, group, list]) => ({ group, wide: true, rows: list.map((p) => ({ label: LABELS[p], keys: ['inst', 'level', 'pitch', 'decay', 'pan', 'note'].map((k) => k + p) })) })), ...range(3).map((t) => ({ group: `Track ${t + 1}` }))],
  note: 'Changes go at once into the user kit that is open here (at first U00), and the unit keeps them. Preset kits cannot be read.', fetch: (api) => readKit(api, kitOf(api.ctx)),
  receive: (raw, d, ctx) => { const x = Uint8Array.from(d ?? init()); return KIT.take(raw, x, shiftOf(kitOf(ctx))) ? x : null; },
  sendAll: { label: 'Send to the kit', title: 'Replaces the user kit that is open here', memory: true, build: (d, ctx) => KIT.messages(d, ctx, shiftOf(kitOf(ctx))) }, toSyx: (d, ctx) => KIT.messages(d, ctx).flat(), fromSyx: (msgs) => kitsIn(msgs)[0]?.data ?? null,
  actions: [{ label: 'Init', title: 'A plain kit (not sent until you change something or press Send)', run: (api) => api.setData(init()) }, keeper.putBack],
  slots: {
    label: 'Kits', banks: [[0, 'User kits U00 to U15'], [1, 'Preset kits P00 to P47']], count: (b) => (Number(b) ? 48 : KITS), slotLabel: (b, i) => (Number(b) ? 'P' : 'U') + two0(i), name, names: (b) => (Number(b) ? PRESETS : null), writable: (b) => !Number(b), needs: ['sysex', 'reply'], storeNeeds: ['sysex', 'reply'], recallNeeds: 'pc',
    recall: (b, i, ctx) => [[0xc0 | chan(ctx), programOf(b, i)]], note: (b) => (Number(b) ? 'The unit does not send its preset kits: they can only be selected.' : 'Edit opens a kit here and selects it on the unit.'),
    fetch: async (api, b, i) => { if (Number(b)) throw new Error('The DR-5 does not send its preset kits. Select one to hear it.'); const d = await readKit(api, i); await api.g.client.send(Uint8Array.from([0xc0 | chan(api.ctx), programOf(b, i)])); return d; },
    fetchName: async (api, b, i) => { if (Number(b)) return PRESETS[i]; const q = KIT.blocks[7], x = []; await api.request(KIT.ask(api.ctx, q, shiftOf(i)), (raw) => { const p = parse(raw), y = p?.cmd === 0x12 && place(p); if (!y || y.n !== i || y.b !== q) return false; KIT.take(raw, x, shiftOf(i)); return KIT.whole(x, q); }, () => true); return textOf(x, NAME, 6); },
    store: (_b, i, ctx, d) => KIT.messages(d, ctx, shiftOf(i)), stored: async (api, _b, i, d) => same(await KIT.read(api, shiftOf(i)), d),
  },
};
/** Every whole user kit in a list of messages. */
function kitsIn(msgs) { const x = new Map(); for (const m of msgs) { const p = parse(m), y = p?.cmd === 0x12 && place(p); if (!y) continue; if (!x.has(y.n)) x.set(y.n, []); KIT.take(m, x.get(y.n), shiftOf(y.n)); } return [...x].filter(([, d]) => KIT.whole(d)).map(([n, d]) => ({ n, data: Uint8Array.from(d) })); }

const FOOT = [...'START/STOP|DATA +1|DATA -1|PTN +1|PTN -1|KIT +1|KIT -1|FRET +1|FRET -1|ACC3|START|STOP|RESET|FWD|BWD|ENTER|EXIT|CURSOR >|CURSOR <|REC|TIE|TEMPO|REPEAT|CHORD ON/OFF|CHORD TYPE|CHORD VAR|KIT|TRACK SEL|SHIFT|FRET >|FRET <|ACC1|ACC2|TENUTO|STACC|PAD A|PAD B|PAD C|PAD D|PAD E|PAD F'.split('|'), ...LABELS.map((x) => `PAD${x}`)];
const sp = (key, o, group, label, min, max, x = {}, n = 1) => ({ key, offset: o, group, label, min, max, control: 'knob', ...x, send: (_v, ctx, d) => Object.assign([SYSTEM.part(d, ctx, o, n)], { sendKey: key }) }), TRACKS = ['Drum track', 'Track 1', 'Track 2', 'Track 3'], M = 'MIDI', G = 'Guitar and pads', C = 'Metronome';
const system = {
  key: 'system', page: 'System', icon: '⚙', label: 'System', size: 24, mainlib: false, generator: false, name: () => '', needs: ['sysex', 'reply'], cols: 3, init: () => Uint8Array.from([0, 4, 0, 0, 9, 0, 1, 2, 100, 100, 100, 100, 1, 1, 1, 0, 0, 0, 0, 12, 10, 0, 0, 12]),
  params: [
    sp('tune', 0, 'Tune', 'Master tune', 24, 2024, { size: 4, get: (d) => (d[0] << 12) | (d[1] << 8) | (d[2] << 4) | d[3], set: (d, v) => { for (let i = 0; i < 4; i++) d[i] = (v >> (12 - 4 * i)) & 15; }, format: (v) => `${v > 1024 ? '+' : ''}${((v - 1024) / 10).toFixed(1)} ct`, parse: (t) => 1024 + Math.round(10 * Number.parseFloat(t)) }, 4),
    ...TRACKS.flatMap((t, i) => [sp(`ch${i}`, 4 + i, 'Channels and volumes', `${t}: channel`, 0, 15, options(range(16).map((c) => String(c + 1)))), sp(`vol${i}`, 8 + i, 'Channels and volumes', `${t}: volume`, 0, 127)]),
    sp('prog', 12, M, 'Program change', 0, 1, onOff), sp('volsw', 13, M, 'Receive volume', 0, 1, onOff), sp('expr', 14, M, 'Expression', 0, 1, onOff), sp('thru', 15, M, 'Thru', 0, 1, { ...onOff, help: 'On: what comes in goes out again, and the unit sends nothing of its own playing' }), sp('sync', 16, M, 'Sync', 0, 1, options(['INT', 'MIDI'])),
    sp('gin', 17, G, 'Guitar input', 0, 2, options(['AMPSIM', 'BYPASS', 'MIXOFF'])), sp('ext', 18, G, 'External pitch', 0, 2, options(['OFF', 'ON', 'REC'])), sp('fret', 19, G, 'Fret shift', 1, 12, { control: 'number' }), sp('foot1', 22, G, 'Foot switch 1', 0, 70, options(FOOT)), sp('foot2', 23, G, 'Foot switch 2', 0, 70, options(FOOT)),
    sp('mvol', 20, C, 'Volume', 0, 15), sp('mtype', 21, C, 'Type', 0, 3, options(['1/4', '1/6', '1/8', '1/12'])),
  ],
  layout: ['Channels and volumes', M, G, C, 'Tune'].map((group) => ({ group })), note: 'Changes go to the unit at once, and it keeps them.', fetch: (api) => SYSTEM.read(api), receive: (raw, d) => { const x = Uint8Array.from(d ?? system.init()); return SYSTEM.take(raw, x) ? x : null; },
  sendAll: { label: 'Send to the DR-5', title: 'All settings of this page', memory: true, build: (d, ctx) => SYSTEM.messages(d, ctx) }, toSyx: (d, ctx) => SYSTEM.messages(d, ctx).flat(), fromSyx: (msgs) => SYSTEM.gather(msgs),
};

function simulate() {
  const st = { kits: range(KITS).map((i) => { const d = init(); d[LEVEL] = i; return setName(d, `Kit ${i}`); }), system: system.init(), program: 104, whole: [1, 2].map((k) => Uint8Array.from({ length: 900 * k }, (_, i) => (3 * i + k) & 15)) };
  return { state: st, handle(raw) {
    if ((raw[0] & 0xf0) === 0xc0) { if (st.system[12]) st.program = raw[1]; return []; }
    const p = parse(raw); if (!p) return []; const c = { deviceId: raw[2] }, x = place(p), w = WHOLE.findIndex(([, a]) => p.at >= a && p.at < a + ALL);
    if (p.cmd === 0x12) { if (x) KIT.take(raw, st.kits[x.n], shiftOf(x.n)); SYSTEM.take(raw, st.system); if (w >= 0) st.whole[w].set(p.data, p.at - WHOLE[w][1]); return []; }
    if (w >= 0) return p.at === WHOLE[w][1] && p.size === ALL ? range(Math.ceil(st.whole[w].length / 128)).map((i) => Uint8Array.from(set(c, p.at + 128 * i, st.whole[w].slice(128 * i, 128 * i + 128)))) : [];
    const [d, o] = x ? [st.kits[x.n], x.b.from + p.at - shiftOf(x.n) - x.b.at] : SYSTEM.find(p.at) ? [st.system, p.at - SYSTEM.blocks[0].at] : []; return d ? [Uint8Array.from(set(c, p.at, d.slice(o, o + p.size)))] : [];
  } };
}
const area = (p) => { const x = place(p); return x ? `user kit U${two0(x.n)}` : SYSTEM.find(p.at) ? 'system settings' : WHOLE.find(([, a]) => p.at >= a && p.at < a + ALL)?.[0].toLowerCase(); };
const inside = (a, n) => (raw) => { const p = parse(raw); return p?.cmd === 0x12 && p.at >= a && p.at < a + n; };
const step = (label, entry, a, n, x) => ({ label, entry, group: entry, bytes: (ctx) => ask(ctx, a, n), accept: inside(a, n), timeout: 3000, seconds: 0.1, expect: (got) => got.reduce((s, m) => s + parse(m).data.length, 0) >= n, ...x });
export default {
  coverage: 'Edits every setting of the 16 user kits and the system settings, and keeps songs, patterns and chords in a complete dump. Built from the owner\'s manual, not checked on a unit.',
  fromDocs: true, identity: false, minGap: 20, sysex: { manufacturer: [0x41], model: [0x65], deviceIdDefault: 0 },
  unitSetup: [
    { name: 'SysEx', value: '1', where: 'SHIFT + MIDI, then the arrow buttons', need: 'every read and change.', required: true, more: '1 is SysEx device ID 0 on this page. For another number, set one less here. The unit takes these messages only while it is stopped.' },
    { name: 'MIDIch of the drum track', value: 'the channel on this page', where: 'SHIFT + MIDI, then the arrow buttons', need: 'selecting kits.' },
    { name: 'Prog', value: 'ON', where: 'SHIFT + MIDI, then the arrow buttons', need: 'selecting kits.' },
  ],
  recognise: (raw) => { const p = parse(raw); return !!p && !!area(p); }, isOwn: ours, isRequest: (raw) => ours(raw) && raw[4] === 0x11, skipOnSend: (raw) => { if (!ours(raw)) return null; const p = parse(raw); return p && area(p) ? null : 'its address is not one of the unit'; },
  describe: (raw) => { if (!ours(raw)) return null; const p = parse(raw), a = p && area(p); return a ? `${UNIT} ${p.cmd === 0x11 ? 'request: ' : ''}${a}` : `${UNIT} message that is damaged or unknown`; }, beforeWrite: keeper.beforeWrite, simulate,
  libraryItems: (msgs) => { const s = SYSTEM.gather(msgs); return [...kitsIn(msgs).map(({ n, data }) => ({ key: `u${n}`, label: `Kit U${two0(n)}`, msgs: KIT.messages(data, {}, shiftOf(n)), name: name(data), object: 'kit', data })), ...(s ? [{ key: 'system', label: 'System', msgs: SYSTEM.messages(s, {}), name: 'System', object: 'system', data: s }] : [])]; },
  objects: [kit, system], requests: [{ label: 'Name of kit U00', bytes: (ctx) => ask(ctx, at(0, 7, 0), 6) }, { label: 'System', bytes: (ctx) => ask(ctx, at(16, 0, 0), 24) }],
  fullDump: [step('System', 'System', at(16, 0, 0), 24), ...range(KITS).flatMap((n) => KIT.blocks.map((b) => step(`Kit U${two0(n)}: ${b.label}`, 'User kits', b.at + shiftOf(n), b.size))), ...WHOLE.map(([t, a]) => step(t, t, a, ALL, { expect: undefined, quiet: 1500, seconds: 5, silentOk: t === 'Chords' }))],
  _test: { KIT, SYSTEM, parse, ask, set, NOTE, opened },
};
