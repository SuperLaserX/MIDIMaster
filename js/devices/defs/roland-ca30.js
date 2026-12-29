// Roland CA-30, an arranger without sounds of its own: it plays a sound module after it. From its manual (docs/devices/roland-ca30.md); its MIDI setup and
// program change maps are those of the RA-50, whose arranger runs the same program (roland-ra50.js).
import ra50, { GROUPS, RA_MODEL } from './roland-ra50.js';
import { dt1 } from '../../core/midi/roland.js';

const NAME = 'CA-30', DEV = 0x1f, TEXT_AT = [0x20, 0, 0], END = 0x1a;
export const STYLES = 'Rock 1|Rock 2|Disco 1|Disco 2|Funk 1|Funk 2|Ballad|Slow Rock|8 Beat 1|8 Beat 2|16 Beat 1|16 Beat 2|Reggae|Boogie|Rock\'n\'Roll|Dixieland|Swing|Big Band|Shuffle|Country|Waltz 1|Waltz 2|Polka|March|Baroque|Bossanova|Rhumba|Cha Cha|Salsa|Tango|Samba|Fusion'.split('|');
const TONES = 'Elec Piano 1|Elec Piano 2|Elec Piano 3|Honkytonk|Harpsi 1|Clavi 1|Celesta 1|Harp 1|Elec Organ 1|Elec Organ 2|Elec Organ 3|Pipe Organ 1|Pipe Organ 2|Breathpipe|Shakuhachi|Accordion|Syn Brass 1|Syn Brass 2|Syn Brass 3|Trumpet 1|Trombone 1|French Horn 1|Brass Sect 1|Sax 1|String Sect 1|String Sect 2|Pizzicato|Violin 1|Orch Hit|Chorale|Soundtrack|Whistle 1|Fantasy|Atmosphere|Warm Bell|Echo Bell|Water Bell|Echo Pan|Doctor Solo|Square Wave|Guitar 1|Guitar 2|Elec Guitar 1|Elec Guitar 2|Flute 1|Pan Pipes|Clarinet 1|Harmonica|Acou Bass 1|Acou Bass 2|Elec Bass 1|Slap Bass 1|Slap Bass 2|Fretless 1|Fretless 2|Contrabass|Vibe 1|Vibe 2|Glocken|Xylophone|Marimba|Jungle Tune|Ice Rain|Telephone|Acou Piano 1|Acou Piano 2|Acou Piano 3|Elec Piano 4|Elec Organ 4|Pipe Organ 3|Harpsi 2|Harpsi 3|Clavi 2|Clavi 3|Celesta 2|Syn Brass 4|Syn Bass 1|Syn Bass 2|Syn Bass 3|Syn Bass 4|Harmo Pan|Glasses|Funny Vox|Oboe 2001|Schooldaze|Bellsinger|String Sect 3|Violin 2|Cello 1|Cello 2|Harp 2|Sitar|Elec Bass 2|Flute 2|Piccolo 1|Piccolo 2|Recorder|Sax 2|Sax 3|Sax 4|Clarinet 2|Oboe|English Horn|Bassoon|Trumpet 2|Trombone 2|French Horn 2|Tuba|Brass Sect 2|Syn Mallet|Windbell|Tube Bell|Koto|Sho|Whistle 2|Bottleblow|Timpani|Melodic Tom|Deep Snare|Elec Perc 1|Elec Perc 2|Taiko|Taiko Rim|Cymbal|Castanets|Triangle|Bird Tweet|One Note Jam'.split('|');
const CARD = 64;

// ------------------------------------------------------------------ texts: "STYLE?" and an end mark; the answer in several messages and an end mark
const text = (raw) => (raw?.[0] === 0xf0 && raw[1] === 0x41 && raw[3] === RA_MODEL[0] && raw[4] === 0x12 && raw[5] === 0x20 ? Array.from(raw).slice(8, -2) : null);
const isEnd = (raw) => { const t = text(raw); return t?.length === 1 && t[0] === END; };
export const question = (what) => [dt1(RA_MODEL, DEV, TEXT_AT, [...`${what}?`].map((c) => c.charCodeAt(0))), dt1(RA_MODEL, DEV, TEXT_AT, [END])];
/** "0:ROCK 1   : 1:ROCK 2 :" as [[0, 'ROCK 1'], ...]. */
export const table = (s) => [...s.matchAll(/(\d+)\s*:([^:]*):/g)].map(([, n, name]) => [Number(n), name.trim()]);
async function ask(api, what) {
  const [q, end] = question(what), got = []; await api.g.client.send(Uint8Array.from(q));
  await api.g.client.request(Uint8Array.from(end), { collect: (m, raw) => { const x = raw ?? m.raw; if (!text(x)) return false; got.push(x); return true; }, complete: () => got.some(isEnd), timeout: 3000, quiet: 1500 });
  const all = got.filter((x) => !isEnd(x)).map((x) => String.fromCharCode(...text(x))).join(''), at = all.indexOf('=='); return at < 0 ? '' : all.slice(at + 2);
}

// ------------------------------------------------------------------ the arranger: program changes on the channel of the Control part
const cards = new WeakMap(), cardOf = (ctx) => (ctx?.data ? cards.get(ctx.data) : null) ?? [];
const channel = (ctx, group, start) => { const d = ctx?.data?.midi; return d ? d[group * 3] & 15 : start; }; // the receive byte of the part
const control = (ctx) => channel(ctx, 2, 0), program = (ch, n) => [0xc0 | ch, n];
const SWITCHES = [['rhythm', 'Rhythm', 116, 'Original', 'Variation'], ['arrangement', 'Accompaniment', 118, 'Basic', 'Advanced'], ['melody', 'Melody Intelligence', 120], ['chord', 'Chord Intelligence', 122], ['hold', 'Chord Hold', 124], ['arranger', 'Arranger', 126]];
const TONE_PARTS = [['upper', 'Upper', 3, 3, 72], ['lower', 'Lower', 4, 2, 64], ['bass', 'Bass', 6, 1, 50]]; // group of the MIDI setup, channel from the factory
const toneList = { options: TONES.map((n, i) => [i, `${i + 1} ${n}`]) };
const cardSlots = Array.from({ length: 8 }, (_, i) => [CARD + i, `${CARD + i + 1} Card ${i + 1}`]);
const styleList = STYLES.map((n, i) => [i, `${i + 1} ${n}`]);
const params = [
  { key: 'style', group: 'Music style', label: 'Style', offset: 0, options: [...styleList, ...cardSlots], dynamic: (d, ctx) => { const l = cardOf(ctx).filter(([n]) => n >= STYLES.length); return { options: [...styleList, ...(l.length ? l.map(([n, t]) => [n, `${n + 1} Card: ${t}`]) : cardSlots)] }; }, send: (v, ctx) => program(control(ctx), v) },
  ...SWITCHES.map(([key, label, first, a, b], i) => ({ key, group: 'Performance', label, offset: 1 + i, options: [[0, a ?? 'Off'], [1, b ?? 'On']], ...(a ? {} : { control: 'switch' }), send: (v, ctx) => program(control(ctx), first + v) })),
  ...TONE_PARTS.map(([key, label, group, start], i) => ({ key, group: 'Tones', label, offset: 7 + i, ...toneList, help: 'Passes through the unit to the sound module', send: (v, ctx) => program(channel(ctx, group, start), v) })),
];
const init = () => Uint8Array.from([0, 0, 0, 0, 0, 0, 1, ...TONE_PARTS.map((t) => t[4])]);
const momentary = (label, n, title) => ({ label, title, run: (api) => api.send(program(control(api.ctx), n)) });
const arranger = {
  key: 'arranger', page: 'Arranger', icon: '♫', label: 'Arranger', mainlib: false, generator: false, size: 10, init, params, cols: 3, name: () => '', fetchOnOpen: true, autoLoad: false,
  note: 'The unit tells its style and the styles of its card. It does not tell the other settings: the page shows what was set here.',
  actions: [
    { label: 'Start', title: 'MIDI Start. The style runs by the MIDI clock that follows', run: (api) => api.send([0xfa]) }, { label: 'Stop', title: 'MIDI Stop', run: (api) => api.send([0xfc]) },
    momentary('Fill to original', 114, 'A fill-in, then the original rhythm'), momentary('Fill to variation', 115, 'A fill-in, then the variation'), momentary('Break', 104, 'The accompaniment pauses'), momentary('Ending', 113, 'Plays the ending'),
  ],
  fetch: async (api) => {
    const [now] = table(await ask(api, 'STYLE')), all = table(await ask(api, 'STYLE TABLE')); if (api.ctx?.data) cards.set(api.ctx.data, all);
    if (!now && !all.length) throw new Error('No answer from the unit.');
    const d = Uint8Array.from(api.ctx?.data?.arranger ?? init()); if (now) d[0] = now[0]; return d;
  },
  sendAll: { label: `Send to ${NAME}`, title: 'Sends the style, the switches and the tones. Nothing is stored', memory: false, build: (d, ctx) => params.map((p) => p.send(d[p.offset], ctx, d)) },
};

// ------------------------------------------------------------------ the shared pages, with one output instead of two
const find = (key) => ra50.objects.find((o) => o.key === key), shared = find('midi'), RX = [0x73, 0x72, 0x70, 0x73, 0x72, 0x79, 0x71, 0x74, 0x75, 0x76, 0x77, 0x78];
export const initSetup = () => Uint8Array.from(RX.flatMap((v) => [v, v, 0]));
const own = (l) => l.filter((p) => !/\.2\./.test(p.key));
const midi = {
  ...shared, init: initSetup, params: own(shared.params).map((p) => ({ ...p, help: /Channel$/.test(p.label) ? 'The panel changes only the receive channel of the first three parts' : p.help?.replace(/ and to the sounds of the unit| \(SEQ\)/g, '') })),
  note: 'Channels and switches of each part. Use Get from device before you change them. The manual names only the channels; the switches are those of the RA-50, whose arranger has the same program.',
  fetch: async (api) => shared.fetch({ ...api, ctx: { ...api.ctx, data: { ...api.ctx?.data, midi: api.ctx?.data?.midi ?? initSetup() } } }),
  fromSyx: (msgs) => { const d = initSetup(); let any = false, out = d; for (const m of msgs) { const r = shared.receive(m, out); if (r) { out = r; any = true; } } return any ? out : null; },
  sendAll: { ...shared.sendAll, label: `Send to ${NAME}` },
};
const map = { ...find('map'), page: 'Program maps', note: 'For each tone of the CA-30, the program that goes to the sound module: for a module with another order of sounds.', params: find('map').params.map((p) => ({ ...p, help: 'The program change that the unit sends for this tone' })) };

const isCa = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && raw[3] === RA_MODEL[0], isRequest = (raw) => isCa(raw) && raw[4] === 0x11;
const describe = (raw) => (isCa(raw) ? (text(raw) ? `${NAME} text: ${isEnd(raw) ? 'end' : String.fromCharCode(...text(raw)).trim()}` : ra50.describe(raw)?.replaceAll('RA-50', NAME) ?? null) : null);
const libraryItems = (msgs) => ra50.libraryItems(msgs.filter((m) => isCa(m) && !text(m))).map((it) => (it.key === 'midi' ? { ...it, data: midi.fromSyx(it.msgs) } : it));
export default {
  fromDocs: true, sysex: { manufacturer: [0x41] }, deviceId: false, identity: false, minGap: 20, // the manual asks for 20 ms between messages
  coverage: 'Chooses the styles, tones and performance switches of the CA-30 live, reads its style and the styles of its card, and edits its MIDI channels and its six program change maps. Made from the manual, not checked on a unit.',
  unitSetup: [{ name: 'MIDI Proc. Mode', value: 'AUTO SLAVE', where: '[MIDI] button', need: 'the arranger; TRANSPARENT passes everything through.', required: true }],
  isOwn: isCa, isRequest, recognise: (raw) => isCa(raw) && !isRequest(raw) && !text(raw) && ra50.recognise(raw), describe, libraryItems, prefer: () => 1, // the RA-50 sends the same messages
  requests: ra50.requests, fullDump: ra50.fullDump, objects: [arranger, midi, map],
  simulate: () => {
    const base = ra50.simulate(); base.arranger.setup.set(initSetup()); let style = 0, asked = '';
    const say = (s) => [...(s.match(/[\s\S]{1,120}/g) ?? []).map((x) => dt1(RA_MODEL, DEV, TEXT_AT, [...x].map((c) => c.charCodeAt(0)))), dt1(RA_MODEL, DEV, TEXT_AT, [END])];
    const entry = (n) => `${n}:${(n < CARD ? STYLES[n] : `CARD STYLE ${n - CARD + 1}`).toUpperCase().padEnd(12)}:`;
    return { state: base.arranger, get style() { return style; }, handle(raw) {
      if (raw[0] === 0xc0 && (raw[1] < STYLES.length || (raw[1] >= CARD && raw[1] < CARD + 8))) style = raw[1];
      if (raw[0] !== 0xf0) return []; if (!isCa(raw)) return null;
      const t = text(raw); if (!t) return base.handle(Uint8Array.from(raw));
      if (!isEnd(raw)) { asked += String.fromCharCode(...t); return []; }
      const q = asked; asked = ''; return q === 'STYLE?' ? say(`STYLE==${entry(style)}`) : q === 'STYLE TABLE?' ? say(`STYLE TABLE==${[...STYLES.keys(), CARD, CARD + 1].map(entry).join('')}`) : [];
    } };
  },
  midiNotes: ['Program changes on the Control channel choose styles (1 to 32, card 65 to 72) and functions (105, 114 to 128).', 'The unit has no sounds: connect a sound module to its MIDI OUT.', 'Writing to a RAM card (address 40 00 00) is not in this editor: the layout of the card is not printed.'],
  _test: { GROUPS, TONES, text, isEnd },
};
