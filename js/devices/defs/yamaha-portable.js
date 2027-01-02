// Yamaha portable keyboards with a small part of XG (PSR-230 of 1996, PSR-280, PSR-350): 16 MIDI channels and their effects. The PSR-230 can only be
// told them; the other two answer a memory read (yamaha-portable-read.js). From the manuals and from the units' own programs, run in emulators (docs/devices/yamaha-psr280.md, yamaha-psr230.md).
import { UNKNOWN, liveObject, range, signed } from './live-rows.js';
import { answer, applyChord, asked, describePanel, isAnswer, isPanel, memory, panelObject, panelSetup, SPECS, GATE_ON } from './yamaha-portable-read.js';

const xg = (...b) => [0xf0, 0x43, 0x10, 0x4c, ...b, 0xf7], GM_ON = [0xf0, 0x7e, 0x7f, 9, 1, 0xf7], XG_ON = xg(0, 0, 0x7e, 0), XG_RESET = xg(0, 0, 0x7f, 0);
const isXg = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x43 && (raw[2] & 0xf0) === 0x10 && raw[3] === 0x4c && raw.at(-1) === 0xf7;
const isTune = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x43 && (raw[2] & 0xf0) === 0x10 && raw[3] === 0x27 && raw[4] === 0x30 && raw.length === 11;
const isVolume = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x7f && raw[3] === 4 && raw[4] === 1 && raw.length === 8;
const isReset = (raw) => raw?.[0] === 0xf0 && ((raw[1] === 0x7e && raw[3] === 9 && raw[4] === 1) || (isXg(raw) && raw[4] === 0 && raw[5] === 0 && raw[6] >= 0x7e) || (raw[1] === 0x41 && raw[3] === 0x42 && raw[5] === 0x40 && raw[6] === 0 && raw[7] === 0x7f));

// ------------------------------------------------------------------ effect types: [MSB, LSB, name]; the names are those of the manual, the numbers those of the display
const type = (...l) => l.map(([m, s, t]) => [(m << 7) | s, t]);
const REVERBS = type([0, 0, 'No effect'], [1, 0, '1 Hall 1'], [1, 17, '2 Hall 2'], [2, 17, '3 Room 1'], [2, 19, '4 Room 2'], [3, 16, '5 Stage 1'], [3, 17, '6 Stage 2'], [4, 16, '7 Plate 1'], [4, 17, '8 Plate 2'], [2, 0, 'Room'], [3, 0, 'Stage'], [4, 0, 'Plate']);
const CHORUSES = type([0, 0, 'No effect'], [66, 17, 'Chorus 1'], [65, 2, 'Chorus 2'], [67, 8, 'Flanger 1'], [67, 17, 'Flanger 2'], [65, 0, 'Chorus'], [66, 0, 'Celeste'], [67, 0, 'Flanger']);
const DSPS = type([0, 0, 'No effect'], [1, 0, 'Hall 1'], [1, 17, 'Hall 2'], [2, 17, 'Room 1'], [2, 19, 'Room 2'], [3, 16, 'Stage 1'], [3, 17, 'Stage 2'], [4, 16, 'Plate 1'], [4, 17, 'Plate 2'], [9, 0, 'Early Reflection 1'], [9, 1, 'Early Reflection 2'], [10, 0, 'Gate Reverb'], [11, 0, 'Reverse Gate'],
  [66, 17, 'Chorus 1'], [65, 2, 'Chorus 2'], [67, 8, 'Flanger 1'], [67, 17, 'Flanger 2'], [68, 16, 'Symphonic'], [72, 0, 'Phaser'], [69, 16, 'Rotary Speaker 1'], [71, 18, 'Rotary Speaker 2'], [70, 16, 'Tremolo 1'], [71, 19, 'Tremolo 2'], [71, 20, 'Guitar Tremolo'], [71, 16, 'Auto Pan'], [78, 16, 'Auto Wah'],
  [5, 16, 'Delay L,C,R'], [6, 0, 'Delay L,R'], [7, 0, 'Echo'], [8, 0, 'Cross Delay'], [20, 0, 'Karaoke'], [75, 16, 'Distortion Hard'], [75, 17, 'Distortion Soft'], [74, 0, 'Overdrive'], [75, 0, 'Amp Simulation'], [76, 16, 'EQ Disco'], [76, 17, 'EQ Telephone'], [76, 0, '3-Band EQ'], [77, 0, '2-Band EQ'],
  [2, 0, 'Room'], [3, 0, 'Stage'], [4, 0, 'Plate'], [5, 0, 'Delay L,C,R (basic)'], [65, 0, 'Chorus'], [66, 0, 'Celeste'], [67, 0, 'Flanger'], [68, 0, 'Symphonic (basic)'], [69, 0, 'Rotary Speaker'], [70, 0, 'Tremolo'], [71, 0, 'Auto Pan (basic)'], [73, 0, 'Distortion'], [78, 0, 'Auto Wah (basic)']);
/** PSR-230: its own reverbs. The program takes them by the XG message, which its manual does not say. */
const SMALL_REVERBS = type([0, 0, 'No effect'], [1, 0, '1 Hall 1'], [1, 1, '2 Hall 2'], [2, 0, '3 Room 1'], [2, 1, '4 Room 2'], [4, 0, '5 Plate 1'], [4, 1, '6 Plate 2'], [5, 0, '7 Delay 1'], [5, 1, '8 Delay 2']);
const TYPES = { 0: 'reverb', 0x20: 'chorus', 0x40: 'dsp' };
/** What GM System On leaves, as seen in the emulator. */
const EFFECT_START = { reverb: 1 << 7, chorus: 65 << 7, dsp: 5 << 7, volume: 127 };

const EFFECT_ROWS = [
  { key: 'reverb', group: 'Effect types', label: 'Reverb', at: 0, options: REVERBS }, { key: 'chorus', group: 'Effect types', label: 'Chorus', at: 0x20, options: CHORUSES },
  { key: 'dsp', group: 'Effect types', label: 'DSP', at: 0x40, options: DSPS, help: 'Each channel sends to it with "DSP".' },
  { key: 'volume', group: 'Whole unit', label: 'Master Volume', def: 127, help: 'Over the volume of every channel. GM on sets it to 127.' },
  { key: 'tuning', group: 'Whole unit', label: 'Master Tuning', min: 28, max: 228, def: 128, ...signed(128, ' cent'), help: 'GM on leaves it.' },
];
const effectMessages = (r, v) => [r.at !== undefined ? xg(2, 1, r.at, v >> 7, v & 127) : r.key === 'volume' ? [0xf0, 0x7f, 0x7f, 4, 1, 0, v, 0xf7] : [0xf0, 0x43, 0x10, 0x27, 0x30, 0, 0, v >> 4, v & 15, 0, 0xf7]];
const row = (key) => EFFECT_ROWS.find((r) => r.key === key);
/** The unit takes a type whose LSB it does not know as the first one of that MSB. */
const near = (r, v) => (r.options.some(([x]) => x === v) ? v : r.options.some(([x]) => x === (v & ~127)) ? v & ~127 : 0);
function readEffect(raw, small) {
  if (isTune(raw)) return [row('tuning'), Math.min(228, Math.max(28, ((raw[7] & 15) << 4) | (raw[8] & 15)))];
  if (isVolume(raw)) return [row('volume'), raw[6]];
  if (isXg(raw) && raw[4] === 2 && raw[5] === 1 && TYPES[raw[6]] && raw.length === 10) { const r = small && raw[6] === 0 ? { ...row('reverb'), options: SMALL_REVERBS } : row(TYPES[raw[6]]); return [r, near(r, (raw[7] << 7) | raw[8])]; }
  return null;
}

// ------------------------------------------------------------------ the 16 channels
const CONTROLS = [
  ['volume', 'Volume', 7, 100, 'Level'], ['expression', 'Expression', 11, 127, 'Level'], ['pan', 'Pan', 10, 64, 'Level', signed(64)],
  ['reverb', 'Reverb', 91, 40, 'Effects'], ['chorus', 'Chorus', 93, 0, 'Effects'], ['dsp', 'DSP', 94, 0, 'Effects'],
];
const SOUND = [['brightness', 'Brightness', 74, 64, 'Sound', signed(64)], ['resonance', 'Resonance', 71, 64, 'Sound', signed(64)], ['attack', 'Attack Time', 73, 64, 'Sound', signed(64)], ['release', 'Release Time', 72, 64, 'Sound', signed(64)]];
const RPN = [['bend', 'Bend Range', 0, 2, 'Pitch', { max: 24 }], ['coarse', 'Transpose', 2, 64, 'Pitch', { min: 40, max: 88, ...signed(64) }], ['fine', 'Fine Tuning', 1, 64, 'Pitch', signed(64)]];
/** PSR-230: each channel plays General MIDI voices or panel voices (this bit of the value). */
const PANEL_VOICE = 1 << 21, voiceSet = (c, on) => [0xf0, 0x43, 0x76, 0x1b, c, on ? 1 : 0, 0xf7], isVoiceSet = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x43 && raw[2] === 0x76 && raw[3] === 0x1b && raw.length === 7;
const orchestra = (on) => [0xf0, 0x43, 0x73, 1, on ? 0x14 : 0x13, 0xf7], isOrchestra = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x43 && raw[2] === 0x73 && raw[3] === 1 && (raw[4] === 0x13 || raw[4] === 0x14) && raw.length === 6;
const voiceOptions = (text) => text.split('|').map((t) => { const [n, name] = t.split('~'), p = n.split('.').map(Number); if (p.length < 3) p.unshift(0); return [(p[0] << 14) | (p[1] << 7) | p[2], name]; });
const KIT = 127 << 14;

function channelRows(voices, { sound, small }) {
  const kits = voices.filter(([v]) => v >> 14 >= 126 && v < PANEL_VOICE), controls = small ? CONTROLS.filter(([k]) => k !== 'chorus' && k !== 'dsp') : [...CONTROLS, ...(sound ? SOUND : [])]; // channel 10 plays drum kits only
  return range(16).flatMap((c) => {
    const base = { section: `c${c}`, c }, def = c === 9 ? KIT : 0;
    return [
      { ...base, key: `voice${c}`, label: c === 9 ? 'Drum Kit' : 'Voice', group: 'Voice', what: 'voice', options: c === 9 ? kits : voices, start: def, sets: small },
      ...controls.map(([k, label, cc, d, group, o]) => ({ ...base, key: `${k}${c}`, label, group, what: 'cc', cc, def: d, start: d, ...o })),
      ...(small ? [] : [{ ...base, key: `dry${c}`, label: 'Dry', group: 'Effects', what: 'dry', def: 127, start: 127, help: 'The direct sound, without effects.' }]),
      ...RPN.map(([k, label, n, d, group, o]) => ({ ...base, key: `${k}${c}`, label, group, what: 'rpn', n, def: d, start: d, ...o })),
    ];
  });
}
const channelMessages = (r, v) => {
  const cc = (n, x) => [0xb0 | r.c, n, x];
  if (r.what === 'voice') return r.sets && v >= PANEL_VOICE ? [voiceSet(r.c, true), [0xc0 | r.c, v & 127]] : [...(r.sets ? [voiceSet(r.c, false)] : []), cc(0, v >> 14), cc(32, (v >> 7) & 127), [0xc0 | r.c, v & 127]];
  if (r.what === 'dry') return [xg(8, r.c, 0x11, v)];
  return r.what === 'cc' ? [cc(r.cc, v)] : [cc(101, 0), cc(100, r.n), cc(6, v), cc(38, 0), cc(101, 127), cc(100, 127)];
};

// ------------------------------------------------------------------ demo unit: what the programs do with these messages, as seen in the emulator
function simulate(small, mem, name) {
  const u = { gate: GATE_ON, style: 0, section: 5, accVolume: 100, mute: 0xff, acmp: 0, chord: [0, 0x22, 0] };
  const start = () => { Object.assign(u, { ...EFFECT_START, tuning: u.tuning ?? 128, parts: range(16).map((c) => ({ panel: 0, bank: c === 9 ? 127 : 0, lsb: 0, voice: c === 9 ? KIT : 0, 7: 100, 10: 64, 11: 127, 71: 64, 72: 64, 73: 64, 74: 64, 91: 40, 93: 0, 94: 0, dry: 127, rpn: [2, 64, 64], at: [127, 127] })) }); };
  start();
  /** What a memory read finds: the settings pages, then the few bytes of the page Panel. */
  const image = (rows, effectRows) => {
    const m = new Map([[0x4222fe, u.gate], [0x421046, u.mute], [0x421051, u.section], [0x421055, u.style], [0x421bd2, u.accVolume], ...u.chord.map((v, i) => [0x4211fc + i, v]), [0x421204, u.acmp]]), set = (a, v) => m.set(a, v);
    for (const r of effectRows) mem.effects.put(set, r.key, u[r.key]);
    for (const r of rows) { const p = u.parts[r.c]; mem.channels.put(set, r, r.what === 'voice' ? p.voice : r.what === 'dry' ? p.dry : r.what === 'cc' ? p[r.cc] : p.rpn[r.n]); }
    return (a) => m.get(a) ?? 0;
  };
  return {
    unit: u,
    handle(raw) {
      if (mem) {
        const r = asked(name, raw); if (r) return [Uint8Array.from(answer(name, r, image(mem.rows, mem.effectRows)))];
        if (isPanel(raw)) { if (u.gate !== GATE_ON) return []; if (raw[3] === 0x57) u.style = raw[8]; else if (raw[2] === 0x7e && raw[3] === 2) applyChord(u, raw); else if (raw[2] === 0x7e) u.section = { 0: 8, 8: 0, 9: 5, 0x18: 2, 0x19: 6, 0x20: 9 }[raw[4]]; else if (raw[6] === 0x19) u.accVolume = raw[7]; else u.mute = raw[7] ? u.mute & ~(1 << (raw[5] - 8)) : u.mute | (1 << (raw[5] - 8)); return []; }
      }
      if (isReset(raw)) { start(); return []; }
      if (isOrchestra(raw)) { if (small) for (const p of u.parts) p.panel = 0; return []; } if (isVoiceSet(raw)) { if (small && u.parts[raw[4]]) u.parts[raw[4]].panel = raw[5] ? PANEL_VOICE : 0; return []; }
      const e = readEffect(raw, small); if (e) { u[e[0].key] = e[1]; return []; }
      if (isXg(raw)) { if (raw[4] === 8 && raw[5] < 16 && raw[6] === 0x11) u.parts[raw[5]].dry = raw[7]; return []; }
      const p = u.parts[raw[0] & 15], k = raw[0] & 0xf0; if (k === 0xc0) { p.voice = p.panel ? p.panel | raw[1] : (p.bank << 14) | (p.lsb << 7) | raw[1]; return []; } if (k !== 0xb0) return [];
      const [, n, v] = raw; if (n === 0) p.bank = p === u.parts[9] && v < 126 ? 127 : v; else if (n === 32) p.lsb = v; else if (n === 101 || n === 100) p.at[101 - n] = v; else if (n === 6 && p.at[0] === 0 && p.at[1] < 3) p.rpn[p.at[1]] = p.at[1] === 0 ? Math.min(24, v) : p.at[1] === 2 ? Math.min(88, Math.max(40, v)) : v; else if (p[n] !== undefined) p[n] = v;
      return [];
    },
  };
}

/** The editor of one of these units. voices: the text of its voice list; sound: it takes brightness, resonance, attack and release; identity: its family
 *  and model codes; sounds: the program's number of each voice (its memory can be read); styles: the names of the PSR-350's styles; bulk: the PSR-280's Bulk Dump (yamaha-psr280-bulk.js); panel: the names of the PSR-230's panel voices, which makes it the older, smaller kind (reverb only). */
export function portable({ name, voices, sound, identity, panel, sounds, styles, bulk }) {
  const small = !!panel, list = [...(panel ?? '').split('|').filter(Boolean).map((t, i) => [PANEL_VOICE | i, t]), ...voiceOptions(voices).map(([v, t]) => [v, small ? `GM ${t}` : t])], rows = channelRows(list, { sound, small });
  const effectRows = small ? EFFECT_ROWS.filter((r) => !['chorus', 'dsp'].includes(r.key)).map((r) => (r.key === 'reverb' ? { ...r, options: SMALL_REVERBS } : r)) : EFFECT_ROWS;
  const read = (raw) => { const e = readEffect(raw, small); return e && effectRows.some((r) => r.key === e[0].key) ? e : null; };
  const start = (o, value) => { const d = o.init(); for (const p of o.params) { const v = value(p.key); if (v !== undefined) { d[p.offset] = 1; p.set(d, v); } } return d; };
  const mem = sounds ? { ...memory(name, sounds, list, effectRows), rows, effectRows } : null, asks = mem ? { fetchOnOpen: true } : {};
  const effects = liveObject({ ...asks, ...(mem ? { fetch: mem.fetchEffects } : {}), key: 'effects', page: 'Effects', icon: '✦', label: 'Effects and master', rows: effectRows, messages: effectMessages, read: (raw) => (isReset(raw) ? 'new' : read(raw)), unit: name, note: small ? 'The reverb type and the tuning also change the panel sounds.' : 'The effect types and the tuning also change the panel sounds.' });
  const forgetVoices = (api) => { const d = Uint8Array.from(api.data); for (const p of channels.params) if (p.key.startsWith('voice')) d.set(channels.init().subarray(p.offset, p.offset + 4), p.offset); api.setData(d); };
  const channels = liveObject({
    ...asks, ...(mem ? { fetch: mem.fetchChannels(rows) } : {}), key: 'channels', page: 'MIDI channels', icon: '⇶', label: 'MIDI channels', rows, messages: channelMessages, read: (raw) => (isReset(raw) ? 'new' : null), unit: name,
    note: `For use with a sequencer: the ${name} plays 16 voices, one on each channel. The panel sounds do not change. "GM on" gives every setting a known value.`,
    sections: [{ key: 'parts', label: 'All channels' }, ...range(16).map((c) => ({ key: `c${c}`, label: c === 9 ? 'Channel 10 (drums)' : `Channel ${c + 1}` }))],
    multi: {
      tab: 'parts', label: 'MIDI channels', count: 16, section: (i) => `c${i}`, partLabel: (i) => (i === 9 ? '10 Drums' : String(i + 1)), channelOf: (i) => i,
      columns: [{ label: 'Voice', params: ['Voice', 'Drum Kit'], role: 'patch' }, { label: 'Volume', params: ['Volume'], role: 'level' }, { label: 'Pan', params: ['Pan'], role: 'pan' }, { label: 'Reverb', params: ['Reverb'], role: 'send' }, ...(small ? [] : [{ label: 'Chorus', params: ['Chorus'], role: 'send' }, { label: 'DSP', params: ['DSP'], role: 'send' }])],
    },
    actions: [{ label: 'GM on', title: small ? 'All channels and the master volume go back to their first values, with General MIDI voices' : 'All channels, the effects and the master volume go back to their first values', run: (api) => { api.send(GM_ON); api.setData(start(channels, (k) => rows.find((r) => r.key === k).start)); } }, ...(small ? [{ label: 'Disk Orchestra', title: 'All channels play the voices of Disk Orchestra files. The voice names on this page do not fit then', run: (api) => { api.send(orchestra(true)); forgetVoices(api); } }] : [])],
  });
  if (mem) { effects.note = 'The effect types and the tuning also change the panel sounds.'; channels.note = `For use with a sequencer: the ${name} plays 16 voices, one on each channel. The panel sounds do not change. The unit keeps levels in 64 or 94 steps, so a level read from it can be up to 4 from the one sent.`; }
  /** Why a message must not go out: service messages of these programs that change memory, start a test or read any address. */
  const never = (raw) => {
    if (raw?.[0] !== 0xf0 || raw[1] !== 0x43) return null;
    if ((raw[2] & 0xf0) === 0x10 && raw[3] === 0x47) return 'It writes to the sound chip directly.';
    if (raw[2] === 0x7e && raw[3] === 2 && styles && !isPanel(raw)) return 'Not a chord: it would go to the style player as a raw command.';
    if (raw[2] !== 0x73 || isPanel(raw) && styles || (mem && asked(name, raw)) || (raw[3] === 0x12 && mem)) return null;
    if (small) return raw[3] === 1 && raw[4] === 0x18 ? 'It goes to a second processor. What it does there is not known.' : null;
    return (raw[3] === 1 && raw[4] === 6) || bulk?.isBulk(raw) ? 'user songs and registrations, which replace those in the unit' : 'A service message of the unit: it can start its test program or read any memory.';
  };
  const starts = { effects: () => start(effects, (k) => EFFECT_START[k]), channels: () => start(channels, (k) => rows.find((r) => r.key === k).start) };
  const describe = (raw) => {
    if (bulk?.isBulk(raw)) return bulk.describe(raw);
    if (isReset(raw)) return `${raw[1] === 0x7e ? 'GM' : raw[1] === 0x41 ? 'GS' : 'XG'} reset: all channels to their first values`;
    if (mem) { const r = asked(name, raw); if (r) return `${name}: asks for ${SPECS[name].panel.includes(r) ? 'the page Panel' : 'the MIDI channels and effects'}`; if (raw?.[2] === 0x73 && raw[3] === 0x12) return `${name}: ${isAnswer(name, raw, SPECS[name].settings) ? 'the MIDI channels and effects' : 'memory'}`; const p = styles && describePanel(raw, styles); if (p) return p; }
    const e = read(raw); if (e) return `${name} ${e[0].label}: ${e[0].options ? e[0].options.find(([v]) => v === e[1])[1] : e[0].format ? e[0].format(e[1]) : e[1]}`;
    if (isVoiceSet(raw)) return `${name} channel ${raw[4] + 1}: ${raw[5] ? 'panel' : 'General MIDI'} voices`; if (isOrchestra(raw)) return `Disk Orchestra ${raw[4] === 0x14 ? 'on' : 'off'}`;
    if (isXg(raw)) return raw[4] === 8 && raw[6] === 0x11 ? `${name} channel ${raw[5] + 1}, Dry: ${raw[7]}` : 'XG setting that this unit does not use';
    return raw?.[0] === 0xf0 && raw[1] === 0x43 && raw[2] === 0x73 && raw[3] === 1 && !small ? `${name} user songs and registrations (Bulk Dump)` : null;
  };
  return {
    def: {
      coverage: mem ? `Reads and sets the 16 MIDI channels, the effects, the volume and the tuning of the ${name}, live${styles ? '; its styles, their sections, the accompaniment and its chord after a setting at switch-on' : ''}${bulk ? '. Keeps its Bulk Dump of the user songs and registrations and sends it back' : ''}. Mapped from its own program in an emulator, not checked on hardware. MIDI does not reach the ${styles ? 'songs' : 'styles'} and the other panel settings.`
        : `Sets the 16 MIDI channels, the effects, the volume and the tuning of the ${name}, live. MIDI cannot ask for them. Mapped from its own program in an emulator, not checked on hardware. MIDI does not reach the styles, the songs and the other panel settings.`,
      sysex: { manufacturer: [0x43], deviceIdDefault: 0 }, deviceId: false, identity: !identity ? false : { family: identity.slice(0, 2), model: identity.slice(2) },
      unitSetup: small ? [{ name: 'RemoteCh', value: 'off', where: 'MIDI menu', need: 'one voice on each channel.', more: 'Messages on the remote channel play the keyboard sounds of the unit instead.' }] : [{ name: 'Bank LSB', value: 'taken', where: 'Switch the unit on without the lowest key held', need: 'choosing its panel voices.', more: 'With the lowest key held at switch-on, the unit ignores the bank LSB and plays General MIDI voices.' }, ...(styles ? panelSetup : [])], isOwn: (raw) => isTune(raw) || (small && (isVoiceSet(raw) || isOrchestra(raw))) || (isXg(raw) && raw[4] === 2) || (isXg(raw) && raw[4] === 8 && raw[6] === 0x11) || !!(styles && isPanel(raw)), isRequest: (raw) => !!(mem && asked(name, raw)), recognise: () => false, describe,
      neverSend: never, skipOnSend: (raw) => (bulk?.isBulk(raw) ? bulk.fault(raw) : never(raw)) ?? (mem && raw?.[0] === 0xf0 && raw[2] === 0x73 && (raw[3] === 0x12 || asked(name, raw)) ? 'a question to the unit or its answer' : small && raw?.[0] === 0xf0 && raw[1] === 0x43 && raw[2] === 0x73 && raw[3] === 1 && !isOrchestra(raw) ? 'a message that this editor does not know' : null),
      requests: [], fullDump: [], ...(bulk ? { panelDump: bulk.panelDump, libraryItems: bulk.items, tidySend: bulk.tidySend, sendQuestion: bulk.sendQuestion } : {}), objects: [channels, effects, ...(styles ? [panelObject(styles)] : [])], simulate: () => simulate(small, mem, name),
    },
    rows, effectRows, channels, effects, list, starts,
  };
}
export const _test = { EFFECT_ROWS, REVERBS, CHORUSES, DSPS, GM_ON, XG_ON, XG_RESET, UNKNOWN, readEffect, isReset };
