// Rodgers Insignia 557 and 577 church organs (2001), from their user's guide only (docs/devices/rodgers-insignia-577.md).
// The stops travel as one map of 35 bytes, a bit for each control: after each change on the console, and all at once when MIDI Start comes in.
// The guide lists the bits of the stops; couplers, tremulants and the rest have bits it does not list: those are kept as they came.
import { ROLAND, checksum } from '../../core/midi/roland.js';
import { UNKNOWN, liveObject } from './live-rows.js';

export const SIZE = 35, MASTER = { great: 11, swell: 12, pedal: 13 };
const SW = [[0, 'Off'], [1, 'On']], DIVISIONS = [['great', 'Great'], ['swell', 'Swell'], ['pedal', 'Pedal']], upTo = (n) => Array.from({ length: n }, (_, i) => i), u8 = (d) => Uint8Array.from(d);

// ------------------------------------------------------------------ messages
const HEAD = [0x30, 0x12], message = (dev, body) => [0xf0, ROLAND, dev & 127, ...HEAD, ...body, checksum(body), 0xf7], device = (ctx) => ctx?.deviceId ?? 0x10;
/** A part of the map from byte `at` on. */
export const buildStops = (ctx, map, at = 0, n = map.length - at) => message(device(ctx), [1, at, ...Array.from(map.slice(at, at + n), (v) => v & 127)]);
export const isOwn = (raw) => raw?.[0] === 0xf0 && raw[1] === ROLAND && raw[3] === 0x30 && raw[4] === 0x12 && (raw[5] === 1 || raw[5] === 3);
export function parse(raw) {
  if (!isOwn(raw) || raw.length < 10 || checksum(Array.from(raw.slice(5, -2))) !== raw[raw.length - 2]) return null;
  const data = u8(raw.slice(7, -2)); if (raw[5] === 3) return { what: 'memory', no: raw[6], data };
  return raw[6] + data.length > SIZE ? null : { what: 'stops', at: raw[6], data };
}

// ------------------------------------------------------------------ stops: [key, label, division, choices]; a choice is [byte, bit, name] and a stop has one, or one with its Voice Palette alternative
const one = (key, div, name, byte, bit, help) => ({ key, div, name, choices: [[byte, bit, name]], help }), two = (key, div, ...choices) => ({ key, div, name: choices[0][2], choices });
const EU = 'Its other name is the one of the European model';
export function stopsOf(kind) {
  const big = kind === '577';
  return [
    two('bourdon16', 'great', [0, 2, "Bourdon 16'"], [0, 1, "Violone 16'"]), one('principal8', 'great', "Principal 8'", 0, 3), two('gedackt8', 'great', [1, 0, big ? "Rohrflöte 8'" : "Gedackt 8'"], [1, 1, "Gemshorn 8'"]),
    one('octave4', 'great', "Octave 4'", 1, 5), one('flute4', 'great', big ? "Spitzflöte 4' / Flute 4'" : "Spitzflöte 4'", 1, 6, big ? EU : undefined), one('octave2', 'great', "Super Octave 2'", 2, 1),
    big ? two('quint', 'great', [2, 3, "Quintflöte 1 1/3'"], [2, 2, "Waldflöte 2'"]) : one('quint', 'great', "Quintflöte 1 1/3'", 2, 3), one('mixture', 'great', 'Mixture IV', 2, 6),
    one('trumpet8', 'great', "Trumpet 8'", 3, 2), one('clarion4', 'great', "Clarion 4'", 3, 6), one('krummhorn', 'great', 'Krummhorn', 3, 4, 'A Voice Palette alternative: of the Clarion on American models, of the Trumpet on European ones'), one('chimes', 'great', 'Chimes', 4, 1),
    two('geigen8', 'swell', [9, 1, "Geigen Principal 8'"], [8, 0, "Viola 8'"]), one('swBourdon8', 'swell', "Bourdon 8'", 8, 4), two('celeste', 'swell', [8, 2, "Viole Celeste II 8'"], [9, 0, "Flûte Celeste II 8'"]), one('prestant4', 'swell', "Prestant 4'", 9, 3),
    one('traverso4', 'swell', "Flauto Traverso 4'", 9, 4), one('nazard', 'swell', "Nazard 2 2/3'", 9, 5), one('block2', 'swell', "Blockflöte 2'", 10, 0), two('pleinjeu', 'swell', [10, 4, 'Plein Jeu IV'], [10, 1, "Tierce 1 3/5'"]), one('basson16', 'swell', "Basson 16'", 10, 6),
    { key: 'reed8', div: 'swell', name: "Reed 8'", choices: [[11, 2, "Hautbois 8' (American model)"], [11, 1, "Trompette Harmonique 8' (European model)"]] },
    big ? two('pdPrincipal16', 'pedal', [21, 3, "Principal 16'"], [21, 5, "Violone 16'"]) : one('pdPrincipal16', 'pedal', "Violone 16'", 21, 5), one('subbass16', 'pedal', "Subbass 16'", 21, 4), one('pdOctave8', 'pedal', "Octave 8'", 22, 2),
    two('pdGedackt8', 'pedal', [22, 4, big ? "Gedackt 8' / Bourdon 8'" : "Gedackt 8'"], [24, 3, "Trumpet 8'"]), one('choral4', 'pedal', "Choralbass 4'", 22, 6),
    big ? { key: 'posaune16', div: 'pedal', name: "Posaune 16'", choices: [[24, 0, "Posaune 16' (American model)"], [24, 1, "Posaune 16' (European model)"], [24, 2, "Basson 16'"]] } : one('posaune16', 'pedal', "Basson 16'", 24, 2),
  ];
}
const bit = (d, [byte, n]) => (d[byte] >> n) & 1, put = (d, [byte, n], v) => { d[byte] = (d[byte] & ~(1 << n)) | (v ? 1 << n : 0); };
function stopParam(s) {
  const p = { key: s.key, label: s.name, group: DIVISIONS.find(([k]) => k === s.div)[1], offset: Math.min(...s.choices.map(([b]) => b)), help: s.help, stop: s };
  if (s.choices.length === 1) return { ...p, shift: s.choices[0][1], bits: 1, options: SW, control: 'switch' };
  return { ...p, options: [[0, 'Off'], ...s.choices.map(([, , n], i) => [i + 1, n])], get: (d) => s.choices.findIndex((c) => bit(d, c)) + 1, set: (d, v) => s.choices.forEach((c, i) => put(d, c, i + 1 === v)) };
}

// ------------------------------------------------------------------ orchestral voices: name, program and variation as the guide prints them (1-128, 0-127)
const V = (s) => s.split('|').map((x) => { const [name, pc, vc] = x.split(','); return { name, pc: Number(pc), vc: Number(vc) }; });
const PEDAL = V("Piano,1,16|Harpsichord,7,0|Acoustic Bass,33,64|Fingered Bass,34,64|16' Pizz Strings,46,64|16' Syn Strings,51,11|Pizz Strings,46,0|Strings,49,16|Brass,62,32|Timpani,48,65");
export const VOICES = {
  577: { great: V('Piano,1,0|E Piano,5,0|Detuned EP,6,8|Harpsichord,7,0|Warm Pad,90,0|Fantasia,89,0|Chorus Organ,18,8|Church Bells,15,8|Tubular Bells,15,0|Glockenspiel,10,0|Nylon Guitar,25,0|Harp,47,0|Strings,49,4|Slow Strings,50,10|Rich Choir,53,14|Boy Choir,53,11'),
    swell: V('Piano,1,16|Rotary Organ,19,8|Violin,41,0|Slow Violin,41,8|Cello,43,0|Flute,74,2|Oboe,69,8|Clarinet,72,64|Multi-Reed,69,16|Trumpet,57,2|French Horn,61,0|Brass,62,32|Choir Aahs,53,64|Warm Strings,50,9'), pedal: PEDAL },
  557: { great: V('Piano,1,0|Harpsichord,7,0|Fantasia,89,0|Chorus Organ,18,8|Nylon Guitar,25,0|Harp,47,0|Strings,49,4|Slow Strings,50,10|Rich Choir,53,14|Boy Choir,53,11'),
    swell: V('Piano,1,16|Rotary Organ,19,8|Violin,41,0|Slow Violin,41,8|Flute,74,2|Oboe,69,8|Clarinet,72,64|Multi-Reed,69,16|Trumpet,57,2|French Horn,61,0|Brass,62,32|Choir Aahs,53,64'), pedal: PEDAL },
};
const nrpn = (c, msb, v) => [[c, 99, msb], [c, 98, 0], [c, 6, v], [c, 100, 127], [c, 101, 127]];

export function makeDef(kind) {
  const NAME = `Insignia ${kind}`, memories = kind === '577' ? 4 : 2, STOPS = stopsOf(kind), LISTED = STOPS.flatMap((s) => s.choices), voices = VOICES[kind];

  // ---------------------------------------------------------------- pages
  const receive = (raw, d) => { const m = parse(raw); if (m?.what !== 'stops') return null; const n = d?.length === SIZE ? u8(d) : new Uint8Array(SIZE); n.set(m.data, m.at); return n; };
  /** Start: the organ sends the state of all stops. Stop: it takes the expression from its shoes again. */
  async function read(api) {
    const { g } = api, tr = g.transport; if (!tr?.on) throw new Error('No MIDI input is open.');
    const map = await new Promise((resolve, reject) => {
      let timer; const off = tr.on('sysex', (raw) => { const m = parse(raw); if (m?.what === 'stops' && m.at === 0 && m.data.length === SIZE) { clearTimeout(timer); off?.(); resolve(m.data); } });
      timer = setTimeout(() => { off?.(); reject(new Error('The organ did not send its stops. Set SEQ. UPDATE to On and STOP CHANGE, Send to "Stops & Pistons" on the organ.')); }, 2500);
      api.send([0xfa]);
    });
    api.send([0xfc]); return map;
  }
  const bytesOf = (p) => { const l = p.stop.choices.map(([b]) => b), at = Math.min(...l); return [at, Math.max(...l) - at + 1]; };
  const stops = {
    key: 'stops', page: 'Stops', icon: '♪', label: 'Stops', size: SIZE, init: () => new Uint8Array(SIZE), params: STOPS.map(stopParam), cols: 3, mainlib: false, generator: false, name: () => '', autoLoad: true,
    fetch: read, receive, sendParam: (p, _v, d, ctx) => buildStops(ctx, d, ...bytesOf(p)),
    sendAll: { label: 'Send all stops', memory: false, title: 'Nothing is stored. To keep them on the organ, hold [SET] and press a piston', build: (d, ctx) => buildStops(ctx, d) },
    note: 'Read the organ first: couplers and tremulants are in the same data, and the guide does not say where. They stay as they were read.',
    actions: [{ label: 'All stops off', title: 'Couplers and tremulants stay as they are', run: async (api) => { const d = u8(api.data); for (const c of LISTED) put(d, c, 0); api.setData(d); api.send(buildStops(api.ctx, d)); } }],
    toSyx: (d, ctx) => buildStops(ctx, d), fromSyx: (msgs) => { let d = null; for (const m of msgs) d = receive(m, d) ?? d; return d; },
    slots: {
      label: 'Pistons', banks: upTo(memories).map((m) => [m, `Memory M${m + 1}`]), count: 8, slotLabel: (b, i) => `M${b + 1}-${i + 1}`, scannable: () => false, writable: () => false,
      recall: (b, i) => [0xc0 | MASTER.great, 8 * b + i],
      fetch: async (api, b, i) => { api.send([0xc0 | MASTER.great, 8 * b + i]); await new Promise((r) => setTimeout(r, api.g.transport?.sim ? 1 : 300)); return read(api); },
      note: 'To store on a piston, send the stops, then hold [SET] on the organ and press the piston.',
    },
  };
  const rows = DIVISIONS.flatMap(([div, name]) => [
    { key: `${div}Voice`, label: 'Orchestral voice', group: name, div, options: voices[div].map((v, i) => [i, v.name]) }, { key: `${div}Volume`, label: 'Volume', group: name, div, cc: 7, def: 127 }, { key: `${div}Expression`, label: 'Expression', group: name, div, cc: 11, def: 127 },
  ]);
  const last = {};
  const orch = liveObject({
    key: 'orch', page: 'Voices and levels', icon: '≋', label: 'Voices and levels', rows, unit: `the ${NAME}`,
    messages: (r, v) => { const c = 0xb0 | MASTER[r.div]; if (r.cc) return [[c, r.cc, v]]; const x = voices[r.div][v]; return x ? [...nrpn(c, 80, x.pc - 1), ...nrpn(c, 81, x.vc)] : []; },
    read: (raw) => {
      const div = Object.keys(MASTER).find((k) => (0xb0 | MASTER[k]) === raw[0]); if (!div) return null; const now = (last[div] ??= {}), [, a, v] = raw;
      const row = rows.find((r) => r.div === div && r.cc === a); if (row) return [row, v];
      if (a === 99) now.msb = v; else if (a === 98) now.lsb = v; else if (a === 100 || a === 101) now.msb = null; else if (a === 6 && now.lsb === 0) {
        if (now.msb === 80) now.pc = v; else if (now.msb === 81) { const i = voices[div].findIndex((x) => x.pc - 1 === now.pc && x.vc === v); return i < 0 ? null : [rows.find((r) => r.div === div && r.options), i]; }
      }
      return null;
    },
    note: 'A voice sounds while the ORCH/MIDI tab of its division is on and set to ORCH.',
  });

  // ---------------------------------------------------------------- demo unit
  function simulate() {
    const mem = { stops: new Uint8Array(SIZE), pistons: upTo(8 * memories).map((n) => { const d = new Uint8Array(SIZE); STOPS.forEach((s, i) => { if ((i * 5 + n * 3) % 7 < 2 + (n & 3)) put(d, s.choices[0], 1); }); return d; }) };
    mem.stops = u8(mem.pistons[0]);
    return { mem, handle(raw) {
      if (raw[0] === 0xfa) return [buildStops({}, mem.stops)];
      if (raw[0] === (0xc0 | MASTER.great)) { if (mem.pistons[raw[1]]) mem.stops = u8(mem.pistons[raw[1]]); return [buildStops({}, mem.stops)]; }
      const m = parse(raw); if (m?.what === 'stops') mem.stops.set(m.data, m.at); return raw[0] === 0xf0 && !m ? null : [];
    } };
  }
  const memoryName = (n) => `Memory M${n + 1}`;
  const libraryItems = (msgs) => {
    const out = [], map = stops.fromSyx(msgs.filter((m) => parse(m)?.what === 'stops')); if (map) out.push({ key: 'stops', label: 'Stops', name: '', object: 'stops', data: map, msgs: [buildStops({}, map)] });
    const mem = new Map(); for (const raw of msgs) { const m = parse(raw); if (m?.what === 'memory') mem.set(m.no, [...(mem.get(m.no) ?? []), raw]); }
    return [...out, ...[...mem].map(([n, l]) => ({ key: `m${n}`, label: `${memoryName(n)}, all pistons`, name: '', object: null, msgs: l }))];
  };
  return {
    fromDocs: true,
    coverage: `Sets and follows the stops of the ${NAME} with their Voice Palette alternatives, the orchestral voices and the level of each division, and calls up its pistons. Couplers and tremulants are kept, not shown: the guide does not list them. Made from the user's guide, not checked on an organ.`,
    sysex: { manufacturer: [ROLAND], deviceIdDefault: 0x10 }, identity: false, defaultChannel: MASTER.great, minGap: 20,
    unitSetup: [
      { name: 'SEQ. UPDATE', value: 'On', where: 'Hold [SET], turn SELECT clockwise to it, then the ALPHA dial', need: 'reading the stops.', required: true },
      { name: 'STOP CHANGE', value: 'Send and Receive: Stops & Pistons', where: 'Hold [SET], turn SELECT clockwise to it, then the ALPHA dial', need: 'stops and pistons.', required: true, more: 'It is so from the factory.' },
      { name: 'MIDI DEVICE ID', value: '17', where: 'Hold [SET], turn SELECT clockwise to it, then the ALPHA dial', need: 'stop changes, if another number was set.', more: 'It is 17 from the factory, 16 here: the ID here is one lower than the number on the organ.' },
    ],
    isOwn, isRequest: () => false, recognise: (raw) => !!parse(raw), libraryItems,
    describe: (raw) => { if (!isOwn(raw)) return null; const m = parse(raw); return !m ? 'Damaged message' : m.what === 'memory' ? `Memory dump: M${m.no + 1}` : m.data.length === SIZE ? 'All stops' : 'Stop change'; },
    skipOnSend: (raw) => (isOwn(raw) && !parse(raw) ? 'a damaged message' : null),
    sendQuestion: (msgs) => { const l = [...new Set(msgs.map(parse).filter((m) => m?.what === 'memory').map((m) => memoryName(m.no)))]; return l.length ? `The organ takes ${l.join(', ')} only after you choose a memory piston on it, which it then replaces. [0] cancels.` : null; },
    panelDump: { text: '[SET] held with a memory piston (M1, M2...) for some seconds; the same for each memory', quiet: 6000, expect: 1 },
    midiNotes: ['Channels: 12 Great, 13 Swell, 14 Pedal.', `Program changes 1 to ${8 * memories} press the pistons of the memories M1 to M${memories}.`, 'MIDI Start makes the organ send all its stops. Stop gives the expression back to its shoes.'],
    simulate, objects: [stops, orch], _test: { read, UNKNOWN },
  };
}
