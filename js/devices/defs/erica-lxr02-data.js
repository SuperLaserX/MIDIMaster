// Erica Synths LXR-02 (OS 1.6.1): the kit's parameters as the unit's own tables have them. P is the unit's parameter
// number, 0-246 = the 247 bytes of a kit; a kit file on the card is an 8 letter name and those bytes. P 1-126 are
// controllers 2-127, P 128-246 are NRPN 0-118. Where each table is in the OS: docs/devices/erica-lxr02.md.

export const NAME = 8, COUNT = 247, SIZE = NAME + COUNT;
export const at = (P) => NAME + P;
export const VOICES = ['Drum 1', 'Drum 2', 'Drum 3', 'Snare', 'Cymbal/Clap', 'Hi-Hat'];
export const named = (text, first = 0) => text.split(' ').map((l, i) => [i + first, l]);

export const WAVES = ['Sine', 'Triangle', 'Saw', 'Rectangle', 'Noise', 'PWM'].map((l, i) => [i, l]);
export const FILTERS = ['LP', 'HP', 'BP', 'UBP', 'Notch', 'Peak', 'LP2', 'Off'].map((l, i) => [i, l]);
const OUTPUTS = ['Stereo 1', 'Stereo 2', 'L1', 'R1', 'L2', 'R2', 'FX'].map((l, i) => [i, l]);
const TRANSIENTS = named('Snp Ofs Clk Ck2 Tik Kik Rim Drp Hat Clp Kk2 Snr Tom Sp2');
const LFO_WAVES = ['Sine', 'Triangle', 'Saw up', 'Saw down', 'Square', 'Random', 'Exp. saw up', 'Exp. saw down'].map((l, i) => [i, l]);
const SYNC = [[0, 'Off'], ...named('4/1 2/1 1/1 1/2 1/3 1/4 1/6 1/8 12 16 32', 1)];
const RETRIGGER = [[0, 'Off'], ...VOICES.map((v, i) => [i + 1, v])];
const SWITCH = { options: [[0, 'Off'], [1, 'On']], control: 'switch' };
const list = (options) => ({ options, control: 'list' });
const wave = list(WAVES), out = list(OUTPUTS);
const plus = (v) => (v > 0 ? `+${v}` : String(v));
const shown = (mid, unit = '') => ({ format: (v) => `${plus(v - mid)}${unit}`, mid });
const semis = shown(60), around = shown(63);

export const GROUPS = ['Oscillator', 'Envelope', 'Modulation', 'FM', 'Mod oscillators', 'Click', 'Filter', 'LFO', 'Mixer'];
const [OSC, EG, MOD, FM, MODOSC, CLICK, FIL, LFO, MIX] = GROUPS;
const per = (first, step = 1) => [0, 1, 2, 3, 4, 5].map((v) => first + v * step);
const _ = 0;

/** [id, label, group, P of the six voices (0: that voice has none), extras] */
const ROWS = [
  ['coarse', 'Coarse', OSC, per(8, 2), { ...semis, help: 'In half steps from the note played' }],
  ['fine', 'Fine', OSC, per(9, 2), { ...around, help: 'Half a half step either way' }],
  ['nfreq', 'Noise Freq', OSC, [_, _, _, 27, _, _], { help: 'How bright the noise is' }],
  ['nmix', 'Noise/Osc Mix', OSC, [_, _, _, 28, _, _], { help: '0: the oscillator alone, 127: the noise alone. Only the noise goes through the filter' }],
  ['wave', 'Waveform', OSC, [1, 2, 3, 4, 6, 7], wave],
  ['pw', 'Pulse Width', OSC, per(228), { help: 'For the PWM waveform' }],
  ['atk', 'Attack', EG, per(49, 2)], ['dec', 'Decay', EG, [50, 52, 54, 56, 58, _]],
  ['decc', 'Decay Closed', EG, [_, _, _, _, _, 60]], ['deco', 'Decay Open', EG, [_, _, _, _, _, 61]],
  ['rpt', 'Repeat Count', EG, [_, _, _, 68, 69, _], { help: 'Repeats of the attack, for claps' }],
  ['slp', 'Slope', EG, per(62), { help: 'Low: exponential, middle: straight, high: the other way' }],
  ['mdec', 'Decay', MOD, [70, 71, 72, 73, _, _], { help: 'Of the envelope that bends the pitch' }],
  ['mslp', 'Slope', MOD, [78, 79, 80, 81, _, _]], ['pamt', 'Pitch Amount', MOD, [74, 75, 76, 77, _, _]],
  ['vdst', 'Velocity To', MOD, per(149), { target: 'velocity' }], ['vamt', 'Velocity Amount', MOD, per(143)],
  ['vvol', 'Velocity To Volume', MOD, per(137), SWITCH],
  ['fmamt', 'Amount', FM, [82, 84, 86, _, _, _], { help: 'FM depth, or how loud the second oscillator is with Mode at Mix' }],
  ['fmfrq', 'Frequency', FM, [83, 85, 87, _, _, _], semis], ['fmwav', 'Waveform', FM, [20, 21, 22, _, _, _], wave],
  ['fmmod', 'Mode', FM, [134, 135, 136, _, _, _], list([[0, 'FM'], [1, 'Mix']])],
  ['f1', 'Frequency 1', MODOSC, [_, _, _, _, 29, 33], semis], ['f2', 'Frequency 2', MODOSC, [_, _, _, _, 30, 34], semis],
  ['g1', 'Gain 1', MODOSC, [_, _, _, _, 31, 35]], ['g2', 'Gain 2', MODOSC, [_, _, _, _, 32, 36]],
  ['w1', 'Waveform 1', MODOSC, [_, _, _, _, 23, 25], wave], ['w2', 'Waveform 2', MODOSC, [_, _, _, _, 24, 26], wave],
  ['twav', 'Waveform', CLICK, per(203), { ...list(TRANSIENTS), help: 'Snp and Ofs change the start of the sound itself; the others play a short sample' }],
  ['tvol', 'Click Volume', CLICK, per(197)], ['tfrq', 'Frequency', CLICK, per(209)],
  ['ffrq', 'Frequency', FIL, per(37)], ['fres', 'Resonance', FIL, per(43)], ['ftyp', 'Type', FIL, per(191), list(FILTERS)], ['fdrv', 'Drive', FIL, per(128)],
  ['lfrq', 'Frequency', LFO, per(115), { help: 'Used with Clock Sync at Off' }], ['lsnc', 'Clock Sync', LFO, per(179), list(SYNC)],
  ['lamt', 'Amount', LFO, per(121)], ['lwav', 'Waveform', LFO, per(155), list(LFO_WAVES)],
  ['lrtg', 'Retrigger', LFO, per(173), { ...list(RETRIGGER), help: 'The voice that starts the LFO again' }], ['lofs', 'Offset', LFO, per(185), { help: 'Where a retriggered LFO starts' }],
  ['ldst', 'Destination', LFO, per(167), { target: 'lfo' }],
  ['vol', 'Volume', MIX, per(88), { control: 'fader' }], ['pan', 'Pan', MIX, [94, 95, 96, 99, 100, 101], { ...around, format: (v) => (v === 63 ? 'C' : `${v < 63 ? 'L' : 'R'}${Math.abs(v - 63)}`) }],
  ['srt', 'Sample Rate', MIX, per(108), { help: 'Lower values take away more of the sample rate' }], ['drv', 'Overdrive', MIX, per(102)], ['out', 'Output', MIX, per(215), out],
];

// ---- modulation targets: the unit's list, 38 or 37 per voice; a kit holds the place in the list (0: off), MIDI takes the
// target's P, so a target from NRPN 0 on cannot be chosen over MIDI
const FXP = { p1: 238, p2: 239, p3: 240, p4: 241 };
const cut = (v, ids) => ids.split(' ').map((id) => ROWS.find((r) => r[0] === id)?.[3][v] ?? FXP[id]);
const TAIL = 'twav tvol tfrq ffrq fres ftyp fdrv lfrq lsnc lamt lwav lrtg lofs vol pan srt drv p1 p2 p3 p4';
const DRUM = `coarse fine wave pw atk dec slp mdec mslp pamt vdst vamt vvol fmamt fmfrq fmwav fmmod ${TAIL}`;
export const TARGETS = [0, 114, ...[
  DRUM, DRUM, DRUM,
  `coarse fine nfreq nmix wave pw atk dec rpt slp mdec mslp pamt vdst vamt vvol ${TAIL}`,
  `coarse fine wave pw atk dec rpt slp vdst vamt vvol f1 f2 g1 g2 w1 w2 ${TAIL}`,
  `coarse fine wave pw atk decc deco slp vdst vamt vvol f1 f2 g1 g2 w1 w2 ${TAIL}`,
].flatMap((ids, v) => cut(v, ids))];
/** The first and last place of each voice's targets. */
export const SPAN = [[2, 39], [40, 77], [78, 115], [116, 152], [153, 190], [191, 228]];
export const voiceOf = (place) => SPAN.findIndex(([a, b]) => place >= a && place <= b);
export const overMidi = (place) => place === 0 || (place < TARGETS.length && TARGETS[place] < 128);
export const LFO_VOICE = 161; // P of the voice an LFO's destination belongs to, 1-6: only what the unit's page shows
/** The place in the list for a parameter number a message brings, as the unit looks it up. */
export const placeOf = (P) => (P ? Math.max(0, TARGETS.indexOf(P)) : 0);

const LABEL = new Map();
for (const [, label, group, ps] of ROWS) ps.forEach((P, v) => { if (P) LABEL.set(P, { voice: v, text: [OSC, MIX].includes(group) || /^(Velocity|Click) /.test(label) ? label : `${group} ${label}` }); });
Object.values(FXP).forEach((P, i) => LABEL.set(P, { voice: -1, text: `FX parameter ${i + 1}` }));
export const targetLabel = (place) => { if (!place) return 'Off'; const t = LABEL.get(TARGETS[place]); return place === 1 ? 'Sample rate of all voices' : t ? `${VOICES[voiceOf(place)]}: ${t.text}` : `Target ${place}`; };
const targets = (v, all) => {
  const reach = [[0, 'Off'], ...TARGETS.map((_p, i) => i).filter((i) => i > 1 && overMidi(i) && (all || voiceOf(i) === v)).map((i) => [i, targetLabel(i)])];
  return reach;
};

// ---- the parameters
const params = [];
const add = (P, id, label, group, section, more = {}) => {
  const { mid: _m, target: _t, ...rest } = more;
  params.push({ key: id, P, label, group, section, offset: at(P), size: 1, ...(rest.options ? {} : { min: 0, max: 127 }), ...rest });
  return params[params.length - 1];
};
for (let v = 0; v < 6; v++) {
  for (const [id, label, group, ps, more = {}] of ROWS) {
    if (!ps[v]) continue;
    const p = add(ps[v], id + (v + 1), label, group, `v${v + 1}`, more);
    p.part = v;
    if (more.target) {
      const reach = targets(v, more.target === 'lfo');
      p.options = reach; p.control = 'list'; p.target = more.target;
      p.help = more.target === 'lfo' ? 'One setting of any voice' : 'One setting of this voice';
      // a kit from the card may have a target that no message can choose
      p.dynamic = (d) => { const x = d[at(ps[v])]; return overMidi(x) && reach.some(([k]) => k === x) ? {} : { options: [...reach, [x, `${targetLabel(x)} (set on the unit only)`]] }; };
      p.get = (d) => d[at(ps[v])];
      p.set = (d, x) => { d[at(ps[v])] = x; if (more.target === 'lfo' && voiceOf(x) >= 0) d[at(LFO_VOICE + v)] = voiceOf(x) + 1; };
    }
  }
}

// ---- the effect: what the four knobs do goes by its type
const FX = 'FX', type = (d) => d[at(234)];
const KNOBS = { 1: ['Overdrive', 'Colour', 'Tone', 'Volume'], 2: ['Frequency'], 3: ['Attack', 'Decay', 'Threshold', 'Gain'], 4: ['Time', 'Range', 'Tone', 'Feedback'] };
const COLOUR = ['Tube bias', 'Fold offset', 'Clip feedback'];
const only = (t) => ({ dynamic: (d) => (type(d) === t ? {} : { hidden: true }) });
add(234, 'fxtype', 'Type', FX, 'fx', { ...list([[0, 'Off'], [1, 'Drive'], [2, 'Ring modulator'], [3, 'Compressor'], [4, 'Delay']]), relayout: true });
add(235, 'fxout', 'Output', FX, 'fx', { ...out, help: 'Where the effect is heard. A voice goes through it with its own Output at FX' });
add(236, 'fxmix', 'Dry/Wet', FX, 'fx', { max: 100 });
add(237, 'fxdrive', 'Drive Type', FX, 'fx', { ...list([[0, 'Tube'], [1, 'Fold'], [2, 'Clip']]), relayout: true, ...only(1) });
add(243, 'fxwave', 'Waveform', FX, 'fx', { ...wave, ...only(2) });
add(242, 'fxratio', 'Ratio', FX, 'fx', { ...list(named('1:1 2:1 3:1 4:1 6:1 8:1')), ...only(3) });
add(245, 'fxdelay', 'Delay Type', FX, 'fx', { ...list([[0, 'Delay'], [1, 'Ping pong']]), ...only(4) });
for (let i = 0; i < 4; i++) {
  add(238 + i, `fx${i + 1}`, `Knob ${i + 1}`, FX, 'fx', { dynamic: (d) => { const l = KNOBS[type(d)]?.[i]; return l ? { label: l, ...(l === 'Colour' ? { help: COLOUR[d[at(237)]] } : l === 'Range' ? { help: 'Low: 1 to 20 ms, high: 20 ms to 0.7 s' } : {}) } : { hidden: true }; } });
}
export const KITS = Array.from({ length: 64 }, (_x, i) => [i, `Kit ${i}`]);
add(114, 'rate', 'Sample Rate', 'All voices', 'fx', { help: 'Lower values take away more of the sample rate of the whole kit' });
add(246, 'morph', 'Morph Kit', 'All voices', 'fx', { ...list(KITS), help: 'The kit that Morph on the unit goes to. The unit takes it the next time it loads this kit: save the kit there first' });
export const PARAMS = params;
export const BY_KEY = new Map(params.map((p) => [p.key, p]));
export const BY_P = new Map(params.map((p) => [p.P, p]));
export const SECTIONS = [{ key: 'mixer', label: 'Voices' }, ...VOICES.map((label, i) => ({ key: `v${i + 1}`, label })), { key: 'fx', label: 'FX' }];

// ---- names: the letters of the unit's own name page
export const CHARS = ' ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-.[]!?~+$@&#';
export const nameOf = (d) => String.fromCharCode(...Array.from(d.slice(0, NAME)).map((c) => c || 32)).replace(/ +$/, '');
export function putName(d, text) { const o = Uint8Array.from(d), t = [...String(text ?? '')].filter((c) => CHARS.includes(c)).join('').slice(0, NAME).padEnd(NAME, ' '); for (let i = 0; i < NAME; i++) o[i] = t.charCodeAt(i); return o; }

/** A plain kit of our own: kick, two toms, snare, cymbal, hi-hat. */
export function initKit() {
  const d = new Uint8Array(SIZE), w = (id, x) => { const p = BY_KEY.get(id); if (p.set) p.set(d, x); else d[p.offset] = x; };
  const each = { fine: 63, slp: 20, ffrq: 127, ftyp: 7, lfrq: 40, vol: 100, pan: 63, srt: 127, pw: 64, tfrq: 64, vvol: 1, mslp: 20, mdec: 20, fmfrq: 60 };
  for (let v = 1; v <= 6; v++) { d[at(LFO_VOICE + v - 1)] = v; for (const [id, x] of Object.entries(each)) if (BY_KEY.has(id + v)) w(id + v, x); }
  for (const [id, x] of Object.entries({ coarse1: 33, dec1: 30, pamt1: 40, coarse2: 45, dec2: 30, pamt2: 25, coarse3: 52, dec3: 30, pamt3: 25, coarse4: 55, dec4: 22, pamt4: 20, nfreq: 0, nfreq4: 127, nmix4: 80, ftyp4: 1, ffrq4: 70,
    coarse5: 90, wave5: 4, dec5: 60, ftyp5: 2, ffrq5: 100, f15: 80, f25: 87, g15: 40, g25: 40, coarse6: 100, wave6: 4, decc6: 8, deco6: 35, ftyp6: 1, ffrq6: 110, f16: 84, f26: 91, g16: 40, g26: 40, fxmix: 50, fx1: 64, fx2: 64, fx3: 64, fx4: 64, rate: 127 })) if (BY_KEY.has(id)) w(id, x);
  return putName(d, 'Init');
}

// ---- messages, all on the global channel
const ccs = (ch, ...pairs) => pairs.map(([c, v]) => [0xb0 | ch, c, v]);
/** One parameter number set to x. */
export const control = (ch, P, x) => (P < 128 ? ccs(ch, [P + 1, x]) : ccs(ch, [99, 0], [98, P - 128], [6, x]));
/** What sets a parameter to its value in d; nothing for a value no message can bring. */
export function messagesFor(ch, p, d) {
  const x = d[p.offset];
  if (!p.target) return (p.options ? p.options.some(([k]) => k === x) : x <= p.max) ? control(ch, p.P, x) : [];
  if (!overMidi(x)) return [];
  const voice = p.target === 'lfo' && x ? control(ch, LFO_VOICE + p.part, d[at(LFO_VOICE + p.part)]) : [];
  return [...voice, ...control(ch, p.P, TARGETS[x])];
}
export const everything = (ch, d) => PARAMS.flatMap((p) => messagesFor(ch, p, d));

/** A receiver as the unit has it: feed(status, a, b) changes the kit; st keeps the NRPN number. */
export function take(d, st, cc, x) {
  if (cc === 98) { st.lsb = x; return null; }
  if (cc === 99) { st.msb = x; return null; }
  const P = cc === 6 ? 128 + ((((st.msb ?? 0) << 7) | (st.lsb ?? 0)) & 255) : cc - 1;
  if (P < 1 || P >= COUNT) return null;
  d[at(P)] = (P >= 149 && P <= 154) || (P >= 167 && P <= 172) ? placeOf(x) : x;
  return P;
}

// ---- kit files of the card: <project>/NN-NAME.snd
export const isKitFile = (name, bytes) => /\.snd$/i.test(name) && bytes?.length === SIZE && bytes.slice(0, NAME).every((c) => c === 0 || (c >= 32 && c < 127));
export function fromFile(bytes) {
  const d = Uint8Array.from(bytes);
  // as the unit does when it reads one: a target past the end of its list is off
  for (const p of PARAMS) if (p.target && d[p.offset] >= TARGETS.length) d[p.offset] = 0;
  return d;
}
/** The file's name as the unit writes it: up to five letters of the kit's name. */
export const fileName = (n, d) => `${String(n).padStart(2, '0')}-${nameOf(d).slice(0, 5).replace(/[^A-Za-z0-9!#$%&()@^_`{}~-]/g, '_') || 'Kit'}.snd`;
