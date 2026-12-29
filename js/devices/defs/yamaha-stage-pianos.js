// Yamaha stage pianos CP33, P-80 and P-120: 16 parts on 16 channels that MIDI sets and cannot read. From the MIDI Data Format of their manuals
// alone (fromDocs): docs/devices/yamaha-p-120.md. A row of a table knows the event that carries it: { key, label, group, id, def, ... },
// id: 'cc:7', 'voice', 'rpn:0', 'own:61' (their special control), 'xg:8/n/11' (n: the part), 'clock'.
const range = (n, from = 0) => Array.from({ length: n }, (_, i) => i + from), hex = (n) => n.toString(16);
const XG = [0xf0, 0x43, 0x10, 0x4c], PIANO = 0x73, COMMON = 1;
export const at = (msb, lsb) => msb * 128 + lsb;
const signed = (mid, unit = '', per = 1) => ({ format: (v) => { const x = (v - mid) / per; return `${x > 0 ? '+' : ''}${per === 1 ? x : x.toFixed(1)}${unit}`; }, parse: (t) => { const x = Number.parseFloat(t); return Number.isFinite(x) ? Math.round(x * per) + mid : null; } });
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'], note = (n) => `${NOTES[n % 12]}${Math.floor(n / 12) - 2}`, KEYS = { options: range(128).map((n) => [n, note(n)]) };
const PAN = { def: 64, format: (v) => (v === 64 ? 'Center' : v < 64 ? `L${64 - v}` : `R${v - 64}`), parse: (t) => { const m = /^\s*([lr])\s*(\d+)/i.exec(t); return m ? 64 + (m[1].toLowerCase() === 'l' ? -m[2] : Number(m[2])) : /^\s*c/i.test(t) ? 64 : null; } };
const SWITCH = { options: [[0, 'Off'], [127, 'On']], control: 'switch' };

/** The bytes of one row. own: the bytes after F0 43 73 of the special control. */
function bytesOf(id, v, ch, own) {
  const [kind, a] = id.split(':');
  if (kind === 'cc') return [[0xb0 | ch, Number(a), v]];
  if (kind === 'voice') return [[0xb0 | ch, 0, 0], [0xb0 | ch, 32, v >> 7], [0xc0 | ch, v & 127]];
  if (kind === 'rpn') return [[0xb0 | ch, 101, 0], [0xb0 | ch, 100, Number(a)], ...(a === '1' ? [[0xb0 | ch, 6, v >> 7], [0xb0 | ch, 38, v & 127]] : [[0xb0 | ch, 6, v]]), [0xb0 | ch, 101, 127], [0xb0 | ch, 100, 127]];
  if (kind === 'own') return [[0xf0, 0x43, PIANO, ...own, 0x11, ch, Number(a), v, 0xf7]];
  if (kind === 'clock') return [[0xf0, 0x43, PIANO, COMMON, v, 0xf7]];
  const addr = a.split('/').map((x) => (x === 'n' ? ch : parseInt(x, 16))), tune = a === '0/0/0', pair = addr[0] === 2;
  return [[...XG, ...addr, ...(tune ? [v >> 12, (v >> 8) & 15, (v >> 4) & 15, v & 15] : pair ? [v >> 7, v & 127] : [v]), 0xf7]];
}

/** What a message says: [{ id, ch, v }]. Bank and RPN numbers are kept per channel until they are used. */
function reader(own) {
  const st = range(16).map(() => ({ lsb: null, rpn: [127, 127], msb: 0 }));
  return (raw) => {
    const [s, c, v] = raw, ch = s & 15, q = st[ch];
    if ((s & 0xf0) === 0xc0) return q.lsb === null ? [] : [{ id: 'voice', ch, v: at(q.lsb, c) }];
    if ((s & 0xf0) === 0xb0) {
      if (c === 32) { q.lsb = v; return []; }
      if (c === 0) return [];
      if (c === 101 || c === 100) { q.rpn[c === 101 ? 0 : 1] = v; return []; }
      if (c === 6 || c === 38) { const [m, l] = q.rpn; if (m) return []; if (c === 6) { q.msb = v; return l === 1 ? [] : [{ id: `rpn:${l}`, ch, v }]; } return l === 1 ? [{ id: 'rpn:1', ch, v: at(q.msb, v) }] : []; }
      return [{ id: `cc:${c}`, ch, v }];
    }
    if (s !== 0xf0 || raw[1] !== 0x43) return [];
    if (raw[2] === PIANO) {
      if (raw.length === 6 && [2, 3].includes(raw[4])) return [{ id: 'clock', ch: 0, v: raw[4] }];
      const n = 3 + own.length, mine = own.every((x, i) => raw[3 + i] === x); return mine && raw[n] === 0x11 && raw.length === n + 5 ? [{ id: `own:${raw[n + 2]}`, ch: raw[n + 1], v: raw[n + 3] }] : [];
    }
    if ((raw[2] & 0xf0) !== 0x10 || raw[3] !== 0x4c) return [];
    const [a, b, l] = raw.subarray ? raw.subarray(4, 7) : raw.slice(4, 7), d = Array.from(raw).slice(7, -1);
    if (a === 8) return d.length === 1 ? [{ id: `xg:8/n/${hex(l)}`, ch: b & 15, v: d[0] }] : [];
    const v2 = a === 2 ? (d.length === 2 ? at(...d) : null) : !a && !b && !l ? (d.length === 4 ? d.reduce((x, y) => x * 16 + y, 0) : null) : d.length === 1 ? d[0] : null;
    return v2 === null ? [] : [{ id: `xg:${hex(a)}/${hex(b)}/${hex(l)}`, ch: 0, v: v2 }];
  };
}

/** model: { id, name, voices: [[lsb, program, name]], reverbs, effects: [[msb, lsb, name]], own: product bytes, common: rows of a part that only this
 *  model has, metronome: options, transpose, stamp: the last letters of its panel data, songId: its product byte in a song dump, setting: [high, low] of
 *  its Master setting dump, coverage, unitSetup } */
export function stagePiano(m) {
  const VOICES = m.voices.map(([lsb, pc, name]) => [at(lsb, pc), name]), lists = (l) => l.map(([a, b, name]) => [at(a, b), name]);
  const partRows = [
    { key: 'voice', id: 'voice', group: 'Voice', label: 'Voice', options: VOICES, def: VOICES[0][0] },
    { key: 'volume', id: 'cc:7', group: 'Mix', label: 'Volume', def: 100 }, { key: 'expression', id: 'cc:11', group: 'Mix', label: 'Expression', def: 127 },
    ...(m.more ?? []).filter((r) => r.group === 'Mix'),
    { key: 'reverb', id: 'cc:91', group: 'Mix', label: 'Reverb Send', def: 40 }, { key: 'effect', id: 'cc:94', group: 'Mix', label: 'Effect Send', def: 0 }, { key: 'dry', id: 'xg:8/n/11', group: 'Mix', label: 'Dry Level', def: 127 },
    { key: 'detune', id: 'own:67', group: 'Pitch', label: 'Detune', def: 64, special: true, help: 'The manual gives 0 to 127 without a center' }, ...(m.more ?? []).filter((r) => r.group === 'Pitch'),
    { key: 'damper', id: 'cc:64', group: 'Pedals', label: m.sustain ?? 'Damper', def: 0 }, { key: 'sostenuto', id: 'cc:66', group: 'Pedals', label: 'Sostenuto', def: 0, ...SWITCH }, { key: 'soft', id: 'cc:67', group: 'Pedals', label: 'Soft', def: 0, ...SWITCH }, ...(m.more ?? []).filter((r) => r.group === 'Pedals'),
    { key: 'damperLevel', id: 'own:61', group: 'Pedals', label: `${m.sustain ?? 'Damper'} Level`, def: 127, special: true },
    { key: 'reserve', id: 'own:69', group: 'Pedals', label: 'Wait for next key', def: 0, ...SWITCH, special: true, help: 'On: volume and expression change at the next key ("voice reserve")' },
  ];
  const systemRows = [
    { key: 'tune', id: 'xg:0/0/0', group: 'Tuning', label: 'Master Tune', min: 0x20c, max: 0x5f4, def: 0x400, ...signed(0x400, ' cents', 10) },
    ...(m.transpose ? [{ key: 'transpose', id: 'xg:0/0/6', group: 'Tuning', label: 'Transpose', min: 0x34, max: 0x4c, def: 0x40, ...signed(0x40, ' semitones') }] : []),
    { key: 'master', id: 'xg:0/0/4', group: 'Output', label: 'Master Volume', def: 127 },
    { key: 'reverbType', id: 'xg:2/1/0', group: 'Effects', label: 'Reverb Type', options: lists(m.reverbs), def: at(1, 0x10) }, { key: 'effectType', id: 'xg:2/1/40', group: 'Effects', label: 'Effect Type', options: lists(m.effects), def: 0 },
    { key: 'split', id: 'own:20', group: 'Keyboard', label: 'Split Point', def: 54, ...KEYS, special: true }, { key: 'metronome', id: 'own:27', group: 'Keyboard', label: 'Metronome', options: m.metronome, def: m.metronomeOff, special: true },
    { key: 'clock', id: 'clock', group: 'Keyboard', label: 'MIDI Clock', options: [[2, 'Internal'], [3, 'External']], def: 2, special: true },
  ];
  // two bytes a value, high first
  const table = (key, rows) => {
    const byId = new Map(rows.map((r) => [`${r.id}@${r.ch ?? 0}`, r])), place = new Map(rows.map((r, i) => [r.key, 2 * i])), low = (r) => (r.options ? Math.min(...r.options.map(([v]) => v)) : r.min ?? 0), high = (r) => (r.options ? Math.max(...r.options.map(([v]) => v)) : r.max ?? 127);
    const get = (d, r) => (d[place.get(r.key)] << 8) | d[place.get(r.key) + 1], set = (d, r, v) => { d[place.get(r.key)] = v >> 8; d[place.get(r.key) + 1] = v & 255; };
    const init = () => { const d = new Uint8Array(2 * rows.length); for (const r of rows) set(d, r, r.def); return d; }, read = reader(m.own);
    const receive = (raw, d) => { let o = null; for (const e of read(raw)) { const r = byId.get(`${e.id}@${e.ch}`); if (r && e.v >= low(r) && e.v <= high(r)) { o ??= Uint8Array.from(d); set(o, r, e.v); } } return o; };
    const params = rows.map(({ id, def: _d, ch = 0, special: _s, min, max, ...r }) => ({ ...r, offset: place.get(r.key), size: 2, ...(r.options ? {} : { min: min ?? 0, max: max ?? 127 }), ...(id === 'voice' ? { dynamic: (d) => { const v = (d[place.get(r.key)] << 8) | d[place.get(r.key) + 1]; return r.options.some(([x]) => x === v) ? {} : { options: [...r.options, [v, `Bank ${v >> 7}, program ${(v & 127) + 1}`]] }; } } : {}), send: (v) => bytesOf(id, v, ch, m.own) }));
    // the special ones have no printed start value: they go out only when they were changed
    const all = (d) => rows.filter((r) => !r.special || get(d, r) !== r.def).flatMap((r) => bytesOf(r.id, get(d, r), r.ch ?? 0, m.own));
    return { key, rows, size: 2 * rows.length, init, receive, params, all };
  };
  const PARTS = table('parts', range(16).flatMap((ch) => partRows.map((r) => ({ ...r, key: `p${ch}_${r.key}`, section: `p${ch}`, ch })))), SYSTEM = table('system', systemRows);
  const object = (T, o) => ({ key: T.key, size: T.size, init: T.init, params: T.params, receive: T.receive, autoLoad: false, fetchOnOpen: false, mainlib: false, name: () => '', sendAll: { label: `Send to ${m.name}`, title: 'Sends this page. Nothing is stored', memory: false, build: T.all }, ...o });
  const NOTE = 'MIDI cannot read these settings: the page starts from fixed values and follows what the unit sends.';
  const reset = { label: 'Reset the unit', title: 'XG System On: the parts, the effects and the master volume go to their start values', run: async (api) => { if (!(await api.confirm('Reset the unit?', `All 16 parts of the ${m.name} go to their start values. The page follows.`, 'Reset'))) return; api.send([...XG, 0, 0, 0x7e, 0, 0xf7]); api.setData(PARTS.init()); } };

  // whole dumps, started on the unit unless the unit has a request
  const isPanel = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x43 && !(raw[2] & 0xf0) && raw[3] === 0x7c && String.fromCharCode(...Array.from(raw).slice(6, 16)) === `CL  CLP'${m.stamp}`;
  const isSong = (raw) => !!m.songId && raw?.[0] === 0xf0 && raw[1] === 0x43 && raw[2] === PIANO && raw[3] === m.songId && raw[4] === 6;
  const isSetting = (raw) => !!m.setting && raw?.[0] === 0xf0 && raw[1] === 0x43 && !(raw[2] & 0xf0) && raw[3] === m.setting[0] && raw[4] === m.setting[1] && raw[7] === 0x33;
  const DUMPS = [['panel', 'Panel settings', isPanel], ['song', 'User song', isSong], ['setting', 'Master settings', isSetting]], dump = (raw) => DUMPS.find(([, , f]) => f(raw)), isXg = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x43 && raw[3] === 0x4c;
  const parts = object(PARTS, {
    page: 'Parts', icon: '▦', label: 'Parts 1-16', cols: 3, sections: range(16).map((i) => ({ key: `p${i}`, label: `Channel ${i + 1}` })), sectionLabel: 'Part', note: NOTE, actions: [reset],
    multi: { page: 'MIDI channels', label: 'Parts', count: 16, section: (i) => `p${i}`, partLabel: (i) => `Channel ${i + 1}`, note: 'Each MIDI channel has its own part.', columns: [{ label: 'Voice', params: ['Voice'], role: 'patch' }, { label: 'Volume', params: ['Volume'], role: 'level' }, ...(partRows.some((r) => r.key === 'pan') ? [{ label: 'Pan', params: ['Pan'], role: 'pan' }] : []), { label: 'Reverb', params: ['Reverb Send'], role: 'send' }, { label: 'Effect', params: ['Effect Send'], role: 'send' }] },
  });
  return {
    fromDocs: true, sysex: { manufacturer: [0x43] }, deviceId: false, identity: false, minGap: 3,
    coverage: `Sets the 16 parts of the ${m.name} (voice, volume, pedals, sends), its reverb and effect type, tuning, metronome and split point, live. ${m.coverage} MIDI cannot read a single setting. Made from the manual, not checked on a unit.`,
    gapAfter: (raw) => (isXg(raw) && raw[6] === 0x7e ? 80 : raw[0] === 0xf0 && raw.length > 40 ? 100 : 0),
    unitSetup: m.unitSetup,
    recognise: (raw) => !!dump(raw), isOwn: (raw) => !!dump(raw) || isXg(raw) || (raw?.[0] === 0xf0 && raw[1] === 0x43 && raw[2] === PIANO && (raw[3] === COMMON || m.own.every((x, i) => raw[3 + i] === x))),
    describe: (raw) => { const k = dump(raw); return k ? `${m.name} ${k[1].toLowerCase()}, ${raw.length} bytes` : null; },
    libraryItems: (msgs) => DUMPS.flatMap(([key, label, f]) => { const l = msgs.filter(f); return l.length ? [{ key, label, name: '', object: null, msgs: l }] : []; }),
    simulate: () => { const st = { parts: PARTS.init(), system: SYSTEM.init() }; return { state: st, handle(raw) { st.parts = PARTS.receive(raw, st.parts) ?? st.parts; st.system = SYSTEM.receive(raw, st.system) ?? st.system; return m.setting && raw[0] === 0xf0 && raw[2] === 0x20 && raw[3] === m.setting[0] ? [[0xf0, 0x43, 0, ...m.setting, 4, 0x0e, 0x33, 0, 0, ...new Array(526).fill(0), 0x3b, 0xf7]] : raw[0] === 0xf0 && raw[1] !== 0x43 ? null : []; } }; },
    requests: [], objects: [parts, object(SYSTEM, { page: 'System', icon: '⚙', label: 'System and effects', cols: 3, note: NOTE })],
    ...(m.setting ? { fullDump: [{ entry: 'Master settings', group: 'Master settings', label: 'Master settings', bytes: () => [[0xf0, 0x43, 0x20, ...m.setting, 0x33, 0, 0, 0xf7]], timeout: 2000, quiet: 800, seconds: 1, accept: isSetting, expect: (l) => l.length > 0 }] } : {}),
    midiNotes: m.midiNotes, _test: { PARTS, SYSTEM, VOICES },
  };
}

/** Their rows that not every model has. */
export const PAN_ROW = { key: 'pan', id: 'cc:10', group: 'Mix', label: 'Pan', ...PAN };
export const MOD_ROW = { key: 'mod', id: 'cc:1', group: 'Pedals', label: 'Modulation', def: 0 };
export const PITCH_ROWS = [
  { key: 'coarse', id: 'rpn:2', group: 'Pitch', label: 'Coarse Tune', min: 40, max: 88, def: 64, ...signed(64, ' semitones') }, { key: 'fine', id: 'rpn:1', group: 'Pitch', label: 'Fine Tune', min: 0, max: 16383, def: 8192, ...signed(8192, ' cents', 81.92) },
  { key: 'bend', id: 'rpn:0', group: 'Pitch', label: 'Pitch Bend Range', min: 0, max: 24, def: 2, format: (v) => `${v} semitones` },
];
/** The function page of the P-80 and P-120. */
export const FUNCTIONS = (channel) => [
  { name: 'HOST SELECT', value: 'MIDI', where: 'HOST SELECT switch', need: 'the MIDI connectors.', required: true },
  { name: 'F8.2 MIDI Receive Channel', value: channel, where: 'Function F8.2', need: 'the 16 parts on their channels.', required: true },
  { name: 'F8.4 Program Change', value: 'On', where: 'Function F8.4', need: 'the voices.', required: true },
  { name: 'F8.5 Control Change', value: 'On', where: 'Function F8.5', need: 'volume, pedals and sends.', required: true },
];
export const BEATS = (...n) => [[0, 'Off'], [127, 'No accent'], ...n.map((x) => [x, `${x}/4`])];
