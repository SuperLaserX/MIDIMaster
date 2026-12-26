// The phase8's program and global settings, byte for byte as its program 1.3 loads and builds them (docs/devices/korg-phase8.md,
// tests/korg-phase8*.test.js). A program: 21 lanes (a value, motion on, 768 values: 8 steps of 96 ticks), the steps of two
// patterns, the active steps, Quantize, Mute. All bytes are 7 bits wide and go through MIDI as they are.
export const NAME = 'phase8', PRODUCT = 0x7b, SIZE = 0x4b92, VOICES = 8, STEPS = 8, TICKS = 96, LENGTH = STEPS * TICKS, PROGRAMS = 8, GLOBAL = 0x1e, EVENTS = 8;
export const upTo = (n) => Array.from({ length: n }, (_, i) => i), OFF_ON = [[0, 'Off'], [1, 'On']], ON_OFF = [[0, 'On'], [1, 'Off']];
const LANE = 0x302, SHIFTS = 0x3f2e, NOTES = 0x3f3a, ACTIVE = 0x4b3a, QUANTIZE = 0x4b7a, MUTE = 0x4b8a, SHIFT_LANE = 0x3c2c;
export const AT = { LANE, SHIFTS, NOTES, ACTIVE, QUANTIZE, MUTE, SHIFT_LANE };
/** Lanes: key, label, place, control change, voice (null: all). */
export const LANES = [
  ...upTo(VOICES).map((v) => ({ key: `v${v}env`, label: 'Envelope', at: 4 + LANE * v, cc: 20 + v, voice: v })),
  ...upTo(VOICES).map((v) => ({ key: `v${v}vel`, label: 'Velocity', at: 0x1814 + LANE * v, cc: 12 + v, voice: v })),
  { key: 'depth', label: 'Depth', at: 0x3024, cc: 28 }, { key: 'rate', label: 'Rate', at: 0x3326, cc: 29 }, { key: 'mod', label: 'Mod Type', at: 0x3628, cc: 92 },
  { key: 'hold', label: 'Hold', at: 0x392a, cc: 30 }, { key: 'shift', label: 'Shift', at: SHIFT_LANE, cc: 90 },
];
export const BY_CC = new Map(LANES.map((l) => [l.cc, l]));
const word = (d, o, t) => { for (let i = 0; i < 4; i++) d[o + i] = t.charCodeAt(i); }, hasWord = (d, o, t) => upTo(4).every((i) => d[o + i] === t.charCodeAt(i));
export const isProgram = (d) => d?.length === SIZE && hasWord(d, 0, 'PROG') && hasWord(d, 0x3f36, 'SEQD') && d.every((x) => x < 128);
/** The unit's own values after "reset all controllers", all steps active, no notes. */
export function initProgram() {
  const d = new Uint8Array(SIZE); word(d, 0, 'PROG'); word(d, 0x3f36, 'SEQD');
  for (const l of LANES) if (l.voice !== undefined) d.fill(l.label === 'Envelope' ? 50 : 63, l.at, l.at + 1);
  d.fill(1, ACTIVE, ACTIVE + VOICES * STEPS); return d;
}
/** As the unit keeps a value: it takes the two ends a little wider. */
export const kept = (v) => (v === 1 ? 0 : v === 126 ? 127 : v), modKept = (v) => (v < 32 ? 0 : v < 96 ? 63 : 127);
const MODS = [[0, 'Tremolo'], [1, 'Audio rate, low'], [2, 'Audio rate, high']], modOf = (v) => (v < 32 ? 0 : v < 96 ? 1 : 2), modValue = (i) => [0, 63, 127][i];

const HELP = {
  Envelope: 'How long the voice rings.', Velocity: 'How hard the voice is hit.', depth: 'How strong the modulation is.', rate: 'The speed of the modulation.', mod: 'Slow tremolo, or modulation at the speed of a tone.',
  hold: 'A level the sound does not fall below.', shift: 'The delay of the hits. The unit uses it for all voices while Shift Motion is On.',
};
const PER_STEP = 4, CELL = TICKS / PER_STEP, CELLS = STEPS * PER_STEP, percent = (v) => String(v);
export function programParams() {
  const ps = [], add = (key, label, group, section, offset, o) => ps.push({ key, label, group, section, offset, size: 1, ...o });
  for (const l of LANES) {
    const own = l.voice !== undefined, section = own ? `v${l.voice}` : 'main', group = own ? `Voice ${l.voice + 1}` : l.key === 'shift' ? 'Timing' : l.key === 'hold' ? 'Level' : 'Modulation', help = HELP[own ? l.label : l.key];
    add(l.key, l.key === 'shift' ? 'Shift of All Voices' : l.label, group, section, l.at, l.key === 'mod' ? { options: MODS, cc: l.cc, help, get: (d) => modOf(d[l.at]), set: (d, v) => { d[l.at] = modValue(v); } } : { min: 0, max: 127, cc: l.cc, help });
    const mg = own ? `${l.label} Motion ${l.voice + 1}` : `${l.label} Motion`, ms = own ? section : 'motion';
    add(`${l.key}on`, `${l.label} Motion`, mg, ms, l.at + 1, { options: OFF_ON, control: 'switch', relayout: true, help: 'On: the setting follows the values below as the steps play.' });
    for (const c of upTo(CELLS)) {
      const o = l.at + 2 + CELL * c, label = `${l.label} ${Math.floor(c / PER_STEP) + 1}.${c % PER_STEP + 1}`;
      add(`${l.key}m${c}`, label, mg, ms, o, { min: 0, max: 127, size: CELL, get: (d) => d[o], set: (d, v) => { d.fill(v, o, o + CELL); }, format: l.key === 'mod' ? (v) => MODS[modOf(v)][1] : percent });
    }
  }
  for (const v of upTo(VOICES)) {
    add(`v${v}shift`, 'Shift', `Voice ${v + 1}`, `v${v}`, SHIFTS + v, { min: 0, max: 127, help: 'The delay of the hits of this voice. Used while Shift Motion is Off.', set: (d, x) => { d[SHIFTS + v] = x; if (!v && !d[SHIFT_LANE + 1]) d[SHIFT_LANE] = x; } });
    add(`v${v}mute`, `Mute ${v + 1}`, 'Mute', 'main', MUTE + v, { options: OFF_ON, control: 'switch', help: 'The steps of the voice are silent.' });
    for (const b of [0, 1]) add(`q${b}v${v}`, `Quantize ${v + 1}`, `Quantize Pattern ${b + 1}`, 'main', QUANTIZE + 8 * b + v, { options: OFF_ON, control: 'switch', help: 'The hits of the voice play on the steps and half steps.' });
    for (const s of upTo(STEPS)) add(`a${v}s${s}`, `Voice ${v + 1} Step ${s + 1}`, 'Active Steps', 'main', ACTIVE + 8 * v + s, { options: OFF_ON, control: 'switch', help: 'Off: the voice jumps over this step.' });
  }
  return ps;
}
const byKey = (params) => new Map(params.map((p) => [p.key, p]));
export const activeGrid = ({ params }) => { const by = byKey(params); return { length: STEPS, lanes: upTo(VOICES).map((v) => ({ label: `Voice ${v + 1}`, kind: 'bar', zero: 0, min: 0, max: 1, height: 20, names: ['Skip', 'Play'], steps: upTo(STEPS).map((s) => by.get(`a${v}s${s}`)) })) }; };
export const motionGrid = (key, label) => ({ params }) => { const by = byKey(params); return { length: CELLS, lanes: [{ label, kind: 'bar', zero: 0, min: 0, max: 127, height: 60, steps: upTo(CELLS).map((c) => by.get(`${key}m${c}`)) }] }; };

// ------------------------------------------------------------------ steps: an "on" and an "off" with the same number 1-127 are one hit
const cell = (b, v, s, e = 0) => NOTES + (((b * 8 + v) * 8 + s) * 8 + e) * 3;
/** The hits of a voice: [{ tick, gate }]. */
export function hitsOf(d, bank, v) {
  const on = [], off = [];
  for (const s of upTo(STEPS)) for (const e of upTo(EVENTS)) { const o = cell(bank, v, s, e); if (d[o] && d[o + 2] < TICKS) (d[o + 1] ? on : off).push([d[o], s * TICKS + d[o + 2]]); }
  return on.map(([id, tick]) => {
    const far = off.filter((x) => x[0] === id).map((x) => (x[1] - tick + LENGTH) % LENGTH || LENGTH - 1);
    return { tick, gate: far.length ? Math.min(...far) : TICKS / 2 };
  }).sort((a, b) => a.tick - b.tick || a.gate - b.gate);
}
/** The hits of a voice written anew. -> how many had no room (a step holds eight entries, a voice 127 numbers). */
export function putHits(d, bank, v, hits) {
  d.fill(0, cell(bank, v, 0), cell(bank, v, 0) + STEPS * EVENTS * 3);
  const room = Array(STEPS).fill(0); let id = 0, more = 0;
  for (const h of [...hits].sort((a, b) => a.tick - b.tick)) {
    const tick = Math.max(0, Math.min(LENGTH - 1, Math.round(h.tick))), end = (tick + Math.max(1, Math.min(LENGTH - 1, Math.round(h.gate ?? TICKS / 2)))) % LENGTH, a = Math.floor(tick / TICKS), z = Math.floor(end / TICKS);
    if (id >= 127 || room[a] + (a === z ? 2 : 1) > EVENTS || room[z] >= EVENTS) { more++; continue; }
    id++; d.set([id, 127, tick % TICKS], cell(bank, v, a, room[a]++)); d.set([id, 0, end % TICKS], cell(bank, v, z, room[z]++));
  }
  return more;
}
export const NOTE = 36, KIT = { key: 'voices', label: 'Voices', map: upTo(VOICES).map((v) => ({ note: NOTE + v, sound: `Voice ${v + 1}`, pad: '', label: `Voice ${v + 1}` })) };
const PART = { key: 'voices', label: 'Voices', kind: 'drum', channel: 0, kit: 'voices', vel: 127, mute: false };
export const toModel = (d, bank) => ({
  name: '', ppq: 2 * TICKS, timeSig: [4, 4], tempo: 120, swing: 0.5, length: LENGTH, parts: [{ ...PART }],
  events: upTo(VOICES).flatMap((v) => hitsOf(d, bank, v).map((h) => ({ part: 'voices', tick: h.tick, note: NOTE + v, vel: 127, gate: h.gate }))),
});
/** The page's pattern into the bytes; a voice that did not change keeps its own. */
export function fromModel(p, d0, bank) {
  const d = Uint8Array.from(d0), sig = (l) => JSON.stringify(l.map((h) => [h.tick, h.gate])); let more = 0, other = 0; const by = upTo(VOICES).map(() => []);
  for (const e of p.events) { if (e.note === undefined || e.ctl !== undefined) continue; const v = e.note - NOTE; if (v < 0 || v >= VOICES || e.tick >= LENGTH) { other++; continue; } by[v].push({ tick: Math.round(e.tick), gate: Math.max(1, Math.min(LENGTH - 1, Math.round(e.gate ?? TICKS / 2))) }); }
  by.forEach((l, v) => { l.sort((a, b) => a.tick - b.tick || a.gate - b.gate); if (sig(l) !== sig(hitsOf(d, bank, v))) more += putHits(d, bank, v, l); });
  return { data: d, more, other };
}
export const programWord = (d) => { const n = [0, 1].map((b) => upTo(VOICES).reduce((t, v) => t + hitsOf(d, b, v).length, 0)); return n[0] + n[1] ? `${n[0]} + ${n[1]} hits` : 'no hits'; };

// ------------------------------------------------------------------ global settings: "GLOB" and switches; sending stores them
export const initGlobal = () => { const d = new Uint8Array(GLOBAL); word(d, 0, 'GLOB'); return d; };
export const isGlobal = (d) => d?.length === GLOBAL && d.every((x) => x < 128);
const G = (key, label, group, offset, options, help) => ({ key, label, group, section: 'main', offset, size: 1, options, ...(options.length === 2 && options[0][1].length < 4 ? { control: 'switch' } : {}), help });
export const GLOBAL_PARAMS = [
  G('channel', 'MIDI Channel', 'MIDI', 0x1c, upTo(16).map((i) => [i, String(i + 1)]), 'Select the same channel in this editor after you send it.'),
  G('notes', 'Notes', 'MIDI', 0x0c, [[0, 'Eight in a row'], [1, 'From the tuning']], 'The notes that play voices 1 to 8.'),
  G('base', 'First Note', 'MIDI', 0x18, [[0, 'C2 (36)'], [1, 'C4 (60)']], 'The note of voice 1 with eight notes in a row.'),
  G('local', 'Local Control', 'MIDI', 0x16, ON_OFF, 'Off: its own knobs only send MIDI.'),
  G('din', 'MIDI Sockets', 'MIDI', 0x0d, ON_OFF, 'Off: MIDI over USB only.'),
  G('ccin', 'Receive Knobs', 'MIDI', 0x10, ON_OFF, 'This editor needs On.'), G('ccout', 'Send Knobs', 'MIDI', 0x11, ON_OFF, 'On: this editor follows its knobs.'),
  G('pcin', 'Receive Program Change', 'MIDI', 0x12, ON_OFF, 'This editor needs On to select a program.'), G('pcout', 'Send Program Change', 'MIDI', 0x13, ON_OFF, 'On: a program selected there is sent.'),
  G('runin', 'Receive Start and Stop', 'Clock', 0x0e, ON_OFF, 'It follows Start and Stop of MIDI.'), G('runout', 'Send Start and Stop', 'Clock', 0x0f, ON_OFF, 'It sends Start and Stop.'), G('clockout', 'Send Clock', 'Clock', 0x14, ON_OFF, 'It sends its clock.'),
  G('clockusb', 'Clock from USB', 'Clock', 0x1b, ON_OFF, 'It follows a clock at USB.'), G('clocksync', 'Clock from SYNC IN', 'Clock', 0x1a, ON_OFF, 'It follows a clock at SYNC IN.'),
  G('syncin', 'SYNC IN', 'Clock', 0x08, [[0, '2 a quarter note'], [1, '4 a quarter note']], 'Pulses a quarter note.'), G('syncout', 'SYNC OUT', 'Clock', 0x09, [[0, '2 a quarter note'], [1, '4 a quarter note']], 'Pulses a quarter note.'),
  G('syncpol', 'SYNC OUT Polarity', 'Clock', 0x0b, [[0, 'Normal'], [1, 'Inverted']], 'The direction of the pulses.'), G('tempo', 'Tempo Knob', 'Clock', 0x15, [[0, 'Fast (48 to 480)'], [1, 'Slow (16 to 144)']], 'The range of the knob.'),
  { ...G('cv', 'CV IN Moves', 'Unit', 0x1d, [[0, 'Off'], [1, 'All: voice knobs, row 1'], [2, 'All: voice knobs, row 2'], [3, 'Hold'], [4, 'Shift'], [5, 'Air'], [6, 'Depth'], [7, 'Rate'], ...upTo(16).map((i) => [8 + i, `Voice ${i % 8 + 1}, row ${i < 8 ? 1 : 2}`])], 'The knob that a voltage at CV IN moves.') },
  G('skip', 'Skip', 'Unit', 0x04, [[0, 'Single steps'], [1, 'Length']], 'What a step button does in Skip: that step alone, or all steps after it.'),
  G('power', 'Auto Power Off', 'Unit', 0x17, ON_OFF, 'It switches itself off when nothing plays.'),
  G('tune', 'Tuning at Power On', 'Unit', 0x06, [[0, 'Measured'], [1, 'As before']], 'It measures its bars at each power on, or uses the last result.'),
  G('drive', 'Long Envelopes', 'Unit', 0x07, [[0, 'Driven'], [1, 'Free']], 'Driven: the unit keeps the bar in motion while the envelope is long.'),
  G('modwave', 'Audio Rate, Low', 'Unit', 0x05, [[0, 'By speed'], [1, 'By a sine']], 'How this Mod Type moves the pitch of the drive.'),
  G('unknown', 'Switch 22', 'Unit', 0x19, OFF_ON, 'Its use is not known. Leave it as it is.'),
];

// ------------------------------------------------------------------ messages: F0 42 3n 00 01 7B fn [n 0] data F7
export const chOf = (ctx) => (ctx?.channel ?? 0) & 15;
const head = (ctx, fn) => [0xf0, 0x42, 0x30 | chOf(ctx), 0, 1, PRODUCT, fn];
export const isOwn = (r) => r?.[0] === 0xf0 && r[1] === 0x42 && (r[2] & 0xf0) === 0x30 && !r[3] && r[4] === 1 && r[5] === PRODUCT, fnOf = (r) => (isOwn(r) ? r[6] : null);
export const is = (...l) => (r) => l.includes(fnOf(r));
const u8 = (l) => Uint8Array.from(l);
export const M = {
  askEdit: (ctx) => u8([...head(ctx, 0x10), 0xf7]), askProgram: (ctx, n) => u8([...head(ctx, 0x1c), n, 0, 0xf7]), askGlobal: (ctx) => u8([...head(ctx, 0x0e), 0xf7]),
  edit: (ctx, d) => u8([...head(ctx, 0x40), ...d, 0xf7]), store: (ctx, n, d) => u8([...head(ctx, 0x4c), n, 0, ...d, 0xf7]), global: (ctx, d) => u8([...head(ctx, 0x51), ...d, 0xf7]),
  cc: (ctx, cc, v) => [0xb0 | chOf(ctx), cc, v], select: (ctx, n) => [0xc0 | chOf(ctx), n], say: (ctx, fn) => u8([...head(ctx, fn), 0xf7]),
};
export const numberOf = (r) => r[7] | r[8] << 7;
/** The data of 40, 4C or 51; null when it is damaged. */
export function dump(r) {
  const fn = fnOf(r), n = fn === 0x40 || fn === 0x51 ? 7 : fn === 0x4c ? 9 : 0; if (!n || r.at(-1) !== 0xf7) return null;
  const d = u8(r.slice(n, -1)); return (fn === 0x51 ? isGlobal(d) : isProgram(d)) ? d : null;
}
/** A knob of the unit into a program. */
export function takeCC(d, cc, v) {
  const l = BY_CC.get(cc); if (!l) return null; const e = u8(d);
  if (l.key === 'shift') { if (!e[l.at + 1]) return null; e.fill(kept(v), SHIFTS, SHIFTS + VOICES); }
  e[l.at] = l.key === 'mod' ? modKept(v) : kept(v); return e;
}
