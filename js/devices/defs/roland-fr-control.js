// Roland V-Accordions FR-1x, FR-3x, FR-7x and FR-4x, from Roland's manuals only. The licence on Roland's download pages forbids work on their
// programs, so nothing here comes from a program. docs/devices/roland-fr-x.md
//
// The manuals give no System Exclusive for these units ("System Exclusive X X"). Over MIDI a unit takes, on the channel of each part:
//   Cn pp            a register of the part; Bn 00 00, Bn 20 01 before it: a free bass register (FR-4x: also an organ register)
//   Cn pp            on the basic channel: a set. FR-4x: with Bn 00 01, Bn 20 bank a user program
//   Bn 0B            expression; FR-7x and FR-4x: Bn 40 hold; FR-4x: Bn 01 modulation of the orchestra parts
// The units send the same when a register is pressed; the page follows. They cannot say what they have now, and take no store message.
import { readParam } from '../../core/model/memmap.js';

const range = (n, f) => Array.from({ length: n }, (_, i) => f(i)), numbered = (n, word) => range(n, (i) => [i, `${word} ${i + 1}`]);
/** [program number as the manual counts it, text] ... from "1 text|2 text" */
const table = (text) => text.split('|').map((s) => { const m = /^(\d+) (.+)$/.exec(s); return [Number(m[1]) - 1, m[2]]; });
const listed = (rows) => rows.map(([p, t]) => [p, `${p + 1} ${t}`]);

const BASS = table("1 2'|2 4'|3 8'-4'|4 16'/8'/8'-4'/4'/2'|5 8'/4'/2'|6 16'/8'/8'-4'|7 16'/2'"), FREE = table('1 Low|2 High|3 Low + High|4 Low + High Low|5 Low Low + High|6 High Low + High|7 Low High');
const TREBLE = table('1 Bassoon|2 Bandon|3 Cello|4 Harmon|5 Organ|6 Accord|7 Violin|8 Master|9 Musette|10 Celeste|11 Tremolo|12 Clarinet|13 Oboe|14 Piccolo');
const rotary = (first, names, word) => names.map((n, i) => [first - 1 + i, `${n}${word}`]);
const ORGAN3 = ['Perc Jazz', 'Jazz Ballad', 'Distort Organ', 'Full Organ', 'Overdr Organ', 'Popular Organ', 'Ligh Jazz', 'Bossa', 'Latin', 'Light Latin'], ORGAN1 = ['Full', 'Jazz', 'R&B', 'Perc.'];

/** The parts: [key, name, channel of the unit as it comes, the lists of registers it takes]. A list: [key, name, second bank byte]. */
const PARTS = [
  ['treble', 'Treble', 1, [['treble', 'Treble register', 0]]], ['orch', 'Orchestra', 4, [['orch', 'Orchestra register', 0], ['organ', 'Organ register', 1]]], ['bass', 'Bass', 2, [['bass', 'Bass register', 0], ['free', 'Free bass register', 1]]],
  ['chord', 'Chord', 3, []], ['obass', 'Orchestra bass', 5, [['obass', 'Orchestra bass register', 0]]], ['ochord', 'Orchestra chord', 6, [['ochord', 'Orchestra chord register', 0]]], ['ofree', 'Orchestra free bass', 7, [['ofree', 'Orchestra free bass register', 0]]],
];
const BASIC = 13, OFF = 16, ORCHESTRAS = ['orch', 'obass', 'ochord', 'ofree'];
const CHANNELS = [...range(16, (i) => [i, String(i + 1)]), [OFF, 'Off']];

const MODELS = {
  'roland-fr1x': {
    name: 'FR-1x', year: 2011, sockets: 'usb', hold: false, mod: false,
    sets: table('1 11 Concerto|2 12 Classic|3 13 Bajan|4 14 "I" Scala|5 21 Jazz|6 22 FJazz|7 23 Bandoneon|8 24 Studio|9 31 "I" Folk|10 32 "F" Folk|11 33 "D" Folk|12 34 "SP" Folk|13 U1 Alpine|14 U2 Cajun|15 U3 Tex Mex|16 U4 Scottish'), plainSets: true,
    lists: {
      treble: TREBLE, bass: BASS, free: FREE,
      orch: [...table('1 Strings|2 JazzScat1|3 JazzDoos|4 Str&Choir|5 Twin Trump|6 Trombone|7 French Horn|8 Brass|9 Flute1|10 Tenor Sax2|11 Clarinet|12 Oboe|13 Ac. Piano|14 Ac. Guitar|15 Mandolin|16 HarpsStr'), ...rotary(27, ORGAN1, ' (organ, slow rotary)'), ...rotary(37, ORGAN1, ' (organ, fast rotary)')],
      obass: table('1 Acoustic|2 Fingered|3 Bowed|4 JazzPedalVTW|5 Tuba Mix|6 Tuba|7 Fretless'), ochord: table('1 St. Strings|2 Jazz Doos|3 Jazz VTW|4 R&B VTW|5 Steel Gtr|6 Ac. Guitar|7 Ac. Piano'), ofree: table('1 Strings|2 Jazz Doos|3 Jazz VTW|4 Clarinet|5 Ac. Guitar|6 Ac. Piano|7 Oboe'),
    },
    setup: [
      { name: 'ESq (External Sequencer)', value: 'Yes', where: 'Hold [SET], choose ESq with treble registers [3] and [4], press register [2]', need: 'everything here.', required: true, more: 'Its own keys are silent while this is Yes. The unit goes back to No at power off.' },
      { name: 'USB cable', value: 'USB COMPUTER', where: 'From this computer to the USB COMPUTER port', need: 'everything here. Its MIDI socket only sends.', required: true },
    ],
  },
  'roland-fr3x': {
    name: 'FR-3x', year: 2010, sockets: 'din', hold: false, mod: false,
    sets: table('1 Classic: Concerto|2 Classic: Classic|16 Classic: Studio|34 Classic: Classic 3|3 Jazz: Jazz|33 Jazz: Folk Jazz|4 I Folk: "I" Folk|14 I Folk: Ciao Roma|8 I Folk: Ballroom|5 D Folk: "D" Folk|6 F Folk: "F" Folk|13 F Folk: Old Paris|7 SP Folk: "SP" Folk|9 Bandoneon: Bandoneon|10 Alpine: Alpine|15 Ethnic: Diatonic Folk|21 Ethnic: Scottish|22 Ethnic: Irish|23 Ethnic: Celtic|11 Ethnic: Cajun|12 Ethnic: Tex Mex|77 User 1|78 User 2|79 User 3|80 User 4'), plainSets: true,
    lists: {
      treble: TREBLE, bass: BASS, free: FREE,
      orch: [...table('1 Trombone|2 Trumpet|3 T Sax|4 A Sax|5 Clarinet|7 Harmonica|9 Violin|11 Flute|20 Strings|26 El. Piano'), ...rotary(27, ORGAN3, ' (organ)'), ...rotary(37, ORGAN3, ' (organ, rotary)')],
      obass: table('1 Acoustic|2 Bowed|3 Fingered|4 Fretless|5 Picked|6 Tuba|7 Tuba Mix'), ochord: table('1 Trombone|2 Alto Sax|3 Clarinet|4 Jazz Organ|5 Jazz Doos|6 Ac. Guitar|7 Ac. Piano'), ofree: table('1 Trombone|2 Clarinet|3 Oboe|4 Flute|5 Perc Organ|6 Ac. Guitar|7 Ac. Piano'),
    },
    setup: [{ name: 'MId (MIDI Out/In)', value: 'In', where: 'Hold [SET], choose MId with treble registers [5] and [6], press register [2]', need: 'everything here. Its one MIDI socket is an output until then.', required: true, more: 'Its own keys are silent while this is In. The unit goes back to Out at power off.' }],
  },
  'roland-fr7x': {
    name: 'FR-7x', year: 2009, sockets: 'din', hold: true, mod: false,
    sets: [...table('1 CONCERTO|2 CLASSIC|3 JAZZ|4 "I" FOLK|5 "D" FOLK|6 "F" FOLK|7 "SP" FOLK|8 BallROOM|9 BANDNEON|10 ALPINE|11 CAJUN|12 TEX MEX|13 OldPARIS|14 CiaoROME|15 DiatFOLK|16 STUDIO|17 TRDITION|18 BAROQUE|19 ROMANTIC|20 CONCERTN|21 SCOTTISH|22 IRISH|23 CELTIC|24 XLowReed|25 HalfVALV|26 FUTURE|27 MUSETTE|28 BASSOON|29 MASTER|30 EXAMPLES|31 FRANCE vX|32 FRANCE Ac|33 FJAZZ|34 "I" SCALA|35 BAJAN|36 RHYTHM|37 ORGAN|38 OrPARADE|39 ALL ORCH|40 V-Set|41 WOA1-Ac|42 WOA1-Bs|43 WOA2-Exp|44 BsToTreb'), ...range(36, (i) => [44 + i, 'Set'])],
    lists: { treble: TREBLE, bass: BASS, free: FREE, orch: numbered(26, 'Register'), obass: numbered(7, 'Register'), ochord: numbered(7, 'Register'), ofree: numbered(7, 'Register') },
    setup: [
      { name: 'Ext. Seq. Playback', value: 'PART ALL, VALUE On', where: 'Hold [EXIT/JUMP], press treble register [12], then [2]', need: 'everything here.', required: true, more: 'Its own keys are silent while this is On. If you do not save it, the unit goes back to Off at power off.' },
      { name: 'MIDI cable', value: 'MIDI IN of the FBC-7', where: 'On the FBC-7 pedal unit, not on the accordion', need: 'everything here.', required: true },
    ],
  },
  'roland-fr4x': {
    name: 'FR-4x', year: 2016, sockets: 'both', hold: true, mod: true, programs: true,
    sets: [...table("1 Hello 4X|2 NewCLASC|3 NewMUSET|4 NewTANGO|5 NewDANCE|6 NOR CASS|7 NOR WAY|8 FIN TRAD|9 FIN 2000|10 A Favor|11 A Jazz|12 A Paris|13 A Techno|14 A Polka|15 Brazil 1|16 Brazil 2|17 Brazil 3|18 Brazil 4|19 Brazil 5|20 CONCERTO|21 CLASSIC|22 JAZZ|23 FJAZZ|24 'I'SCALA|25 BAJAN|26 'I' FOLK|27 'D' FOLK|28 'F' FOLK|29 'SP'FOLK|30 BallROOM|31 BANDNEON|32 ALPINE|33 CAJUN|34 TEX MEX|35 OldPARIS|36 CiaoROME|37 DiatFOLK|38 STUDIO|39 TRDITION|40 BAROQUE|41 ROMANTIC|42 CONCERTN|43 SCOTTISH|44 IRISH|45 CELTIC|46 XLowReed|47 HalfVALV|48 FUTURE|49 MUSETTE|50 BASSOON|51 MASTER|52 V-Set|53 FIN CASS|54 Kravatti|55 Balkan|56 WOA1-Ac|57 Balkan 1|58 Balkan 2|59 Balkan 3|60 Balkan 4|61 1871|62 LITURGI1|63 LITURGI2|64 ORGANTON|65 CENTENAR|66 SM_1965|67 SM_2010"), ...range(33, (i) => [67 + i, 'Set'])],
    lists: { treble: numbered(14, 'Register'), bass: numbered(7, 'Register'), free: numbered(7, 'Register'), orch: numbered(14, 'Register'), organ: numbered(14, 'Register'), obass: numbered(7, 'Register'), ochord: numbered(7, 'Register'), ofree: numbered(7, 'Register') },
    setup: [
      { name: 'Ext Seq (External Seq. Playback)', value: 'All Part On', where: 'Press [MENU], open MIDI, then Ext Seq', need: 'everything here.', required: true, more: 'Its own keys are silent while this is On.' },
      { name: 'Out/In (MIDI Out/In)', value: 'In', where: 'Press [MENU], open MIDI, then Out/In', need: 'its MIDI socket. USB does not need it.' },
    ],
  },
};

/** The definition of one unit. */
function make(id) {
  const m = MODELS[id], unit = m.name, params = []; let size = 0;
  const add = (p) => { params.push({ offset: size++, size: 1, min: 0, max: p.options ? Math.max(...p.options.map((o) => o[0])) : 127, control: p.options ? 'select' : 'knob', section: 'play', ...p }); return params.at(-1); };
  /** A choice of a program. 0 in the data: not known. */
  const choice = (key, label, group, rows, more) => { const p = add({ key, label, group, noRandom: true, generator: false, control: 'select', kind: 'choice', ...more, options: [[0, '-'], ...rows.map(([v, t]) => [v + 1, t])] }); p.known = new Set(rows.map(([v]) => v)); return p; };
  const parts = PARTS.map(([key, name, channel, lists]) => ({ key, name, channel, lists: lists.filter(([l]) => m.lists[l]) }));

  const sets = choice('set', 'Set', 'Set', m.plainSets ? m.sets : listed(m.sets), { part: 'basic', bank: [0, 0], help: 'The names are those of a new unit. A set brings its own registers' });
  const program = m.programs ? choice('program', 'User program', 'Set', range(98, (i) => [i, `${Math.floor(i / 14) + 1}-${String((i % 14) + 1).padStart(2, '0')}`]), { part: 'basic', help: 'Bank and number' }) : null;
  for (const p of parts) for (const [list, label, low] of p.lists) choice(list, label, /^o/.test(list) ? 'Orchestra registers' : 'Accordion registers', m.lists[list][0][1].startsWith('Register') ? m.lists[list].map(([v]) => [v, String(v + 1)]) : listed(m.lists[list]), { part: p.key, bank: [0, low] });
  const cc = (n, word, keys, more) => { for (const p of parts) if (!keys || keys.includes(p.key)) add({ key: `${word.toLowerCase()}-${p.key}`, label: p.name, group: word, part: p.key, cc: n, kind: 'cc', ...more }); };
  cc(11, 'Expression', null, { default: 127, help: 'CC 11: the volume of the part, as the bellows give it' });
  if (m.mod) cc(1, 'Modulation', ORCHESTRAS, { default: 0, help: 'CC 1' });
  if (m.hold) cc(64, 'Hold', null, { default: 0, options: [[0, 'Off'], [1, 'On']], control: 'switch', help: 'CC 64: the notes stay, as with a pedal' });
  const channel = (key, label, first) => add({ key: `channel-${key}`, label, group: 'MIDI channels', section: 'channels', kind: 'channel', part: key, options: CHANNELS, default: first - 1, noRandom: true, generator: false, send: () => [], help: `The channel that the ${unit} has for it. Not sent` });
  for (const p of parts) channel(p.key, p.key === 'bass' ? 'Bass / Free bass' : p.name, p.channel); channel('basic', 'Basic channel (sets)', BASIC);

  const by = new Map(params.map((p) => [p.key, p])), choices = params.filter((p) => p.kind === 'choice'), ccs = params.filter((p) => p.kind === 'cc');
  const channelOf = (d, part) => d[by.get(`channel-${part}`).offset];
  const init = () => { const d = new Uint8Array(size); for (const p of params) d[p.offset] = p.default ?? 0; return d; };
  /** What a new choice does to the others: a set brings registers that nobody tells us; bass and free bass, orchestra and organ share a part. */
  const settle = (d, p) => { for (const q of choices) if (q !== p && (p.part === 'basic' || q.part === p.part)) d[q.offset] = 0; };
  for (const p of choices) { p.get = (d) => d[p.offset]; p.set = (d, v) => { d[p.offset] = v; if (v) settle(d, p); }; p.relayout = true; }

  const select = (p, d) => { const v = d[p.offset], c = channelOf(d, p.part); if (!v || c === OFF) return []; const [hi, lo, n] = p === program ? [1, Math.floor((v - 1) / 14), (v - 1) % 14] : [...p.bank, v - 1]; return [[0xb0 | c, 0, hi], [0xb0 | c, 32, lo], [0xc0 | c, n]]; };
  const control = (p, d) => { const c = channelOf(d, p.part), v = readParam(d, p); return c === OFF ? [] : [[0xb0 | c, p.cc, p.options ? v * 127 : v]]; };
  const messages = (p, d) => (p.kind === 'choice' ? select(p, d) : p.kind === 'cc' ? control(p, d) : []);

  /** What a message says about the page: [[parameter, value]]. bank: the last bank bytes of each channel. */
  function meaning(raw, d, bank) {
    const s = raw[0] & 0xf0, c = raw[0] & 15, here = (p) => channelOf(d, p.part) === c;
    if (s === 0xb0) { if (raw[1] === 0 || raw[1] === 32) { (bank[c] ??= [0, 0])[raw[1] ? 1 : 0] = raw[2]; return []; } return ccs.filter((p) => p.cc === raw[1] && here(p)).map((p) => [p, p.options ? (raw[2] > 99 ? 1 : 0) : raw[2]]); }
    if (s !== 0xc0) return []; const [hi, lo] = bank[c] ?? [0, 0], n = raw[1];
    if (program && hi === 1 && here(program) && lo < 7 && n < 14) return [[program, lo * 14 + n + 1]];
    const p = choices.find((q) => q.bank && here(q) && q.bank[0] === hi && q.bank[1] === lo && q.known.has(n)); return p ? [[p, n + 1]] : [];
  }
  const apply = (d, list) => { for (const [p, v] of list) { if (p.set) p.set(d, v); else d[p.offset] = v; } return d; };
  const heard = [];
  const again = (key, label) => ({ label, title: `Sends the ${label.replace(/^Select /, '')} that the page shows once more`, run: async (api) => { const out = select(by.get(key), api.data); if (!out.length) { api.toast(`Choose a ${label.replace(/^Select /, '')} first.`, 'info'); return; } for (const b of out) await api.send(b); } });
  const play = {
    key: 'play', page: 'Play', icon: '♬', label: 'Play', size, cols: 4, params, init, name: () => '', mainlib: false, generator: false,
    sections: [{ key: 'play', label: 'Play' }, { key: 'channels', label: 'MIDI channels' }],
    note: `Selects sets and registers and moves the expression. The ${unit} has no MIDI messages for its sounds. It does not tell what it has now: "-" means not known.`,
    groupInfo: { 'MIDI channels': { note: `Set them as on the ${unit}. These are the channels of a new unit.` }, Hold: { envelope: false } },
    sendParam: (p, _v, d) => messages(p, d),
    sendAll: { label: 'Send controls', title: 'Sends expression, hold and the like of every part. Sets and registers are not sent', memory: false, build: (d) => ccs.flatMap((p) => control(p, d)) },
    receive: (raw, d) => { const l = meaning(raw, d, heard).filter(([p, v]) => d[p.offset] !== v); return l.length ? apply(Uint8Array.from(d), l) : null; },
    actions: [again('set', 'Select set'), { label: 'Notes off', title: 'Ends the notes of every part: hold off and a note off for every key', run: async (api) => { const seen = new Set(); for (const p of parts) { const c = channelOf(api.data, p.key); if (c === OFF || seen.has(c)) continue; seen.add(c); if (m.hold) await api.send([0xb0 | c, 64, 0]); for (let k = 0; k < 128; k++) await api.send([0x80 | c, k, 64]); } } }],
  };

  const PRESSED = init();
  function describe(raw) {
    if (!raw || raw[0] === 0xf0) return null; const s = raw[0] & 0xf0; if (s !== 0xb0 && s !== 0xc0) return null; if (s === 0xb0 && (raw[1] === 0 || raw[1] === 32)) return null;
    const [x] = meaning(raw, PRESSED, []); if (!x || x[0].kind === 'choice') return null; return `${unit} ${x[0].group} ${x[0].label}: ${x[0].options ? x[0].options[x[1]][1] : x[1]}`;
  }
  /** The demo unit: it takes what the manual says and answers nothing. */
  function simulate() { const st = { data: init(), bank: [], held: new Set() }; return { state: st, handle(b) { const s = b[0] & 0xf0; if (s === 0x90 && b[2]) st.held.add(b[1]); else if (s === 0x90 || s === 0x80) st.held.delete(b[1]); else if (s === 0xb0 || s === 0xc0) apply(st.data, meaning(b, st.data, st.bank)); return []; } }; }

  const can = ['cc', 'notes', 'pc', 'bend', 'touch'], usbOnly = m.sockets === 'usb';
  return {
    id, name: unit, year: m.year, noSysex: true, fromDocs: true, deviceId: false, identity: false, sds: false, controllers: false, minGap: 2, unitSetup: m.setup, objects: [play], simulate, describe, isOwn: () => false, recognise: () => false,
    link: () => ({ key: usbOnly ? 'usb' : 'midi', label: usbOnly ? 'USB' : m.sockets === 'both' ? 'USB or MIDI IN' : 'MIDI IN', short: usbOnly ? 'USB' : 'MIDI', can, note: `The ${unit} takes notes, registers, sets and expression. Its sounds are edited on the unit.` }),
    linkNeeds: { sysex: `System Exclusive, which the ${unit} does not have`, reply: `messages to read its memories, which the ${unit} does not have` },
    coverage: `Selects sets${m.programs ? ', user programs' : ''} and registers of all parts and moves the expression${m.mod ? ', modulation' : ''}${m.hold ? ' and hold' : ''}. The unit has no MIDI messages for its sounds, so they cannot be edited here. From Roland's manuals, not checked on hardware.`,
    midiNotes: ['Each part has its own MIDI channel: see the tab MIDI channels.', `Sets are selected on the basic channel (${BASIC} on a new unit).`, 'After a set was selected the registers show "-": the unit does not tell which registers the set has.'],
    _test: { model: m, by, select, control, meaning, init },
  };
}
export const DEFS = Object.fromEntries(Object.keys(MODELS).map((id) => [id, make(id)]));
