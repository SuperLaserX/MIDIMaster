// Peavey Spectrum Synth (OS 1.00): bytes, messages and names. Read from its program, which runs in an emulator, and from its manual
// (docs/devices/peavey-spectrum.md). Values go as two nibbles, the high one first; places as two 7-bit numbers; no checksum.
export const plus = (v) => (v > 0 ? `+${v}` : String(v));
const words = (t, by = '|') => t.split(by);
export const SIZE = 330, KEPT = 329, USER = 64, FIRST_ROM = 64, ALL_PRESETS = 192; // (a dump leaves out the last byte, which is spare)

const od = (name, n) => Array.from({ length: n }, (_, i) => (i ? `${name} od${i + 1}` : `${name} overdrive1`));
export const WAVES = [
  ...words('sine|tri|trisaw|sawpul2|ramp|saw|lightsaw|squawpulse|subsaw|square|pwm33|pwm31|pwm26|pwm21|pwm16|pwm11|pwm6|pwm1|pwm41|pwm46|pwm48|pwm49|pwm50|pwm51'), ...od('saw', 17), ...od('pulse', 12),
  ...words('ringmod1|ringmod2|ringmod3|ringmod4|ringmod5|ringmod6|organ1|hollow tri|organ2|sharp organ|phase shift1|phase shift2|phase shift3|phase shift4|phase shift5|sharp buzz|rockman|highpass saw|phase pulsaw|sharp lead|syncpulse|vocalbass|fm2|sawpul1|gravel1|gravel2|gravel3|gravel4'),
  ...words('cowabunga|cowabungb|cowabungc|cowabungd|coldtrain1|coldtrain2|metal gtr1|metal gtr2|cello|nasty|synbas|membs1|membs2|m851|bass5a|bass6b|bass8a|bass7a|bass2a|turbo1|power fifth|white noise|noise8|noise9|strike|synth26|synth29|buzzbomb|spring pluk|strat pluk|fmblock|percustr|pluk|percmp3|arpeg2|mashta|addex2|moddemo|lostboy|bigmark|faux vox1|faux vox2|zap'),
];
/** The presets 64 to 255, by the maker's list. Names only: a program holds no name. */
export const PRESETS = [
  ...words('Polyana|Junoah|Fuzz Lead|Punch Out|Micros|Release Chimes|Acid Bass|Square It|High Rise|Mini Bass|Mini Complead|Dubb Bass|Simple Sync|Rezzun|Low Oct Bass|Voxxy|Formant Vox|Poly Rub|Pulse Clav|Sharp Bass|CS Poly Brass|Paddish|Technoid|Mini Fifth|6th of jupiter|Skinny|Mini Lead Too|Fuzzy Pluck|Tick Lead|Thin Long Pulse|Bellsang|Razor Lead 1'),
  ...words('Generic Micro|The Grinch|Mr. Softy|4th Mini|Synth-o-Comp|Perc Organ|Solo Digibass|High Pass|Rezzy Square|Round Bass|Poly Strings|Touch Syncer|Slow Jupiter|Proff Clavy|Simplan|Slow Cat|Faker Lead|Digigrunge|Grunge Bell|Good Bass|Grunge Brass|Fast Brass|Wazzit|CS Smooth Pad|Maconhigh|Slow Drag|Smooth|S/H Bass|Disco Fever|Mod Youlate|Real Mini|Pluck Organ'),
  ...words('Funkoid|Blade Bass|Sample Sync|5th Bigmark|Raver #1|Band Pass Pad|Waveguide #1|Mel Grunge Bass|Royalist|Razor Lead 2|Perco Pad|Gringe Bass|Heavy Sync|Waterfall|Lucky Charm|Square Pad|Bigg Bass|Sharp Lead|Harpsi|Alchemist|Big-alog|Computerized|Faux Vox|Pitch Sweep Waveseq|7th Step|Choir Bells|Harp On It|Risen|Sewer Noise|Easterna|Thin Pulse|Octi'),
  ...words('Perky Organ|Cheeze Piano|Profetic Lead|Memory Comp|Melotouch Comp|Bellsan|Long Mono Bass|Prof Bass|Ring Sync|Jupiter Brass|Pad w/ Reso Waveseq|General Reso|Generic Lead|A Day At The Opera|Reso Sweep|Reso Stick|Overdrive Lead 3|Buzz bait|Pressure Pad|Notre Dame|Pop Synth Sass|Solus 1|Velo String|Double Tongue Brass|Big Mushy Poly|Sweep \'n Shake|Overdrive Solo 2|Memory Poly 1|Organy|Swept Maze|Perc Bass|Pluck Bell'),
  ...words('Band Pass Sweep|Electric Guitar|Big Movement|Band Pass Strings|Rezo Sitar|Porta Lead|Overdrive Lead 1|Syn Marimba|Flap Bass|Mid Strings|DGX Solo Brass|Ana Godda Da Vida|High Strings|Memory Brass|Big Digibass|Cathedral Strings|OB Bass 2|Prophet Clav|Dark Brass|Reso Waveseq|Chopper Mod|Anthensome|Chime Pad|Crystal Cathedral|OB Brass 1|Ana Pluck|Big Brass|Slow Sweep Pad|Mystic Bells|Use Me Up|Flapper|Simple Strings'),
  ...words('Rubber Bass|Porta Solo|Cars Sync|Poly Bass|Poly Rez|Moog Sweep Bass|Muted Guitar|Sync Guitar|Slow Sweep Brass|Fly By|Profit Poly 1|Profit Poly 2|Poly Cat|Perc Polysynth|Prophet Brass|Clav a Synth|Wood Bass|Choir Sweeps|Reso Pain|Reso Clav|Thin Clav|Synth Clav|Velo Synth Bass|Dark Pad|Slow Lead|Haunted Church|Splat Bass|Elementary|Fader Bass|Lite Srings|Buzzbait 2|Falling Down'),
];
export const SOURCES = words('Off|Velocity|Keyboard|Key Scaler 1|Key Scaler 2|Mod Wheel|Pressure|Aux Env 1|Aux Env 2|LFO 1|LFO 2|Sample and Hold|Random|Pitch Wheel|Breath (#2)|Expression (#11)');
export const SHAPES = words('TRI|SAW|RAMP|SQR|RNDM'), FILTERS = words('2-pole low pass|4-pole low pass|Band pass|High pass'), TYPES = words('Osc 1 and 2|Osc 3 and 4|Layer|Cross switch|Crossfade');

// ------------------------------------------------------------------ places in a program
export const OSC = [0, 17, 179, 196], FILTER = [33, 216], SYNC = [16, 195], SCALER = [44, 227], LFO = [136, 148], PAN = [[68, 69, 70], [212, 213, 214]], VOLUME = [72, 251], TYPE = 169, LEGATO = 273;
export const ENVS = [['Filter 1 envelope', 47], ['Amp 1 envelope', 73], ['Aux envelope 1', 94], ['Aux envelope 2', 115], ['Filter 2 envelope', 230], ['Amp 2 envelope', 252]], ENV_MODS = [['Level', 9], ['Delay', 11], ['Attack', 13], ['Hold', 15], ['Decay', 17], ['Release', 19]];
/** Two sources in one byte. The unit takes them one at a time: the first by the place itself, the second by 330 + its number here. */
export const PAIRS = [9, 26, 13, 30, 35, 69, 145, 157, 188, 205, 192, 209, 218, 213];
const SINGLE = [...OSC.map((o) => o + 5), ...FILTER.flatMap((o) => [o + 5, o + 7]), ...ENVS.flatMap(([, o]) => ENV_MODS.map(([, m]) => o + m)), 160, 161, 164, 167, 171, 175];
/** The highest value of each choice. Above it the program of the unit goes wrong: it starts again, and that can put the factory programs back. */
export const LIMITS = new Map([...SINGLE.map((o) => [o, 15]), ...OSC.map((o) => [o, WAVES.length - 1]), ...FILTER.map((o) => [o + 9, 3]), ...LFO.map((o) => [o, 4]), [TYPE, 4]]);
export const isSafe = (d) => [...LIMITS].every(([o, max]) => d[o] <= max);
/** The same program with every choice the unit does not know set to its first one. */
export function safe(d) { const x = Uint8Array.from(d); for (const [o, max] of LIMITS) if (x[o] > max) x[o] = 0; return x; }

/** One ramp wave each: what the unit's own message for a new program makes. */
export function initProgram() {
  const d = new Uint8Array(SIZE), put = (at, ...v) => d.set(v.map((x) => x & 255), at);
  for (const o of OSC) { put(o, 4); put(o + 8, 7); put(o + 12, 50); }
  for (const o of FILTER) put(o, 99); for (const o of SCALER) put(o, 63, -30, 30); for (const [, o] of ENVS) put(o + 4, 5, 127, 5); for (const o of VOLUME) put(o, 75);
  put(LFO[0] + 1, 66, 50); put(LFO[1] + 1, 11, 25); put(170, 60, 2, 30); put(178, 2);
  return d;
}

// ------------------------------------------------------------------ which preset is it: a check number of each
const mark = (d) => { let h = 0x811c9dc5; for (let i = 0; i < KEPT; i++) h = Math.imul(h ^ d[i], 16777619) >>> 0; return h.toString(36).padStart(7, '0'); };
const MARKS = '00mlm0h0rxyjye1ks5qp70xy4z4h1obkzvg17i17l51qg74kc0mp09i3130ungj1voq9vr0r7ozc21dvqv2h0b3xpjl1gdb9oo1ufa3501x8bjd505s6v1818btpps1oxlmve11gyeyg1jb7zlk0ugg9et0vwd7pc0bufiek11a0fli0j1a4wj0kgw75p157vrbh0ovamj10i1vdi81buz0u80z7ris30xa0yz41ugngf30eomc441uz2ef40c0zge71bcm22c148py4b1knovwo1rg6mgi07i37cv1w2beyr18ft1np04k93ao09okuco1e9vkcl12nc6860nj46um0bkgux21ekesjd1bemo6502q2nch0954deq1edewfm1ddpk3d1sl7x4k1gi5rd50cjfc5i1o6cepf0ula46r0ccgr6f1c89taq1bhkqf504ton4f0qddt7h040a1t50f32svb03uickl03zny351ow34xc10xx8310gvcfhs0rqk4na1wyxgcx01pfgm10yr9pu215y5rap0s2r96c13a0vvz1jh06m40b3metp08ckf2e03edoff17c9lcn013bgoi02zygtq0zrsuz81fwdztb1s001jm1nso4u715zckpi0mp7h9e1kw76hc00uuyir0cufysa131dkki1hwkc8914x6a0q0zubuq811r4e5k0mmuvnl089rhv512jslh61eqbkb51rnsjdx08ui48q161ohvp1vmewyl1rkr5sr1j1xbxw0865o9q0zi1msi1xz3jvn1io3zor1p9acr00sj0vmi1xen4yy0gqp41s1y2m13r0rcytzm1dcrjyl0d1be4v14sfbe10n94w8q10jlk2b1mflvu10xrjky51v6n8u803p3ez90kh03hz1am45xx02hlqt61udi5s2120r0921ehbpr7125crjx0jwzcl80p9r9a31emzf4n1kzmg6k1i9o41r0dux4vl03zny3516624lk0jpqrbl06pizba1jqa19m0st9sj00cbn0j91uc15vy1pirjq30z3kujp0d30a3k1pk0z241o759pd0ofgf600kyeg0n0nt5cne11c3tm41xjcxc61yaid3v07vzsnx0zkvgfh1ubz2400wogxzv0jj07fi1ihclyb0z6f4if0jh5nr40gxcf7v0bm1nep0mjm79l18zbevu0ad4zbo08rtubi0oqhl1q0raiknb0166thn1yuhhxt1vinqeo0nwaoxu0bd21pd1bn7iry0y030yy0y90ywc0rfqfay04ohatf1491kdp0b6wyrc06a3kk91nvidl6'.match(/.{7}/g) ?? [];
export const isPreset = (d, n) => mark(d) === MARKS[n - FIRST_ROM];
export const presetName = (d) => (d?.length === SIZE ? PRESETS[MARKS.indexOf(mark(d))] ?? '' : '');
/** All 192 presets in an image of the unit's program, one after another, or null. */
export function findPresets(image) {
  for (let at = 0; at + SIZE * ALL_PRESETS <= image.length; at++) if (image[at + 8] < 17 && image[at] <= 123 && image[at + KEPT] === 0 && image[at + 17] <= 123 && image[at + 169] < 5 && image[at + 178] < 25 && isPreset(image.subarray(at), FIRST_ROM)) return image.slice(at, at + SIZE * ALL_PRESETS);
  return null;
}

// ------------------------------------------------------------------ messages
const HEAD = [0xf0, 0, 0, 0x1b, 2, 9], nibbles = (d) => Array.from(d).flatMap((v) => [v >> 4, v & 15]);
const message = (c, ...body) => Uint8Array.from([...HEAD, c, ...body, 0xf7]);
export const isOwn = (raw) => raw?.length > 8 && HEAD.every((v, i) => raw[i] === v);
export const program = (c, n, d) => message(c, 0, n, ...nibbles(d));
export const askProgram = (c, n) => message(c, 1, n);
export const ALL = 0x7f;
export const value = (c, at, v) => message(c, 8, at >> 7, at & 127, (v >> 4) & 15, v & 15);
/** The messages that set byte `at` of the program playing to what d holds. */
export function change(c, at, d) { const k = PAIRS.indexOf(at); return k < 0 ? [value(c, at, d[at])] : [value(c, at, d[at] >> 4), value(c, SIZE + k, 16 + (d[at] & 15))]; }
/** The message for one of the two sources of a byte (second: the low half). */
export const source = (c, at, second, d) => change(c, at, d)[second ? 1 : 0];
/** Bank and program change: 0 to 255. */
export const select = (c, n) => [[0xb0 | c, 0, 0], [0xb0 | c, 32, n >> 7], [0xc0 | c, n & 127]];
export function parse(raw) {
  if (!isOwn(raw) || raw[raw.length - 1] !== 0xf7) return null;
  const b = Array.from(raw.slice(7, raw.length - 1)), ch = raw[6]; if (ch > 15) return null;
  if (b[0] === 0 && b.length === 2 + 2 * SIZE && b[1] < USER && b.slice(2).every((x) => x < 16)) return { kind: 'program', ch, n: b[1], data: Uint8Array.from({ length: SIZE }, (_, i) => (b[2 + 2 * i] << 4) | b[3 + 2 * i]) };
  if (b[0] === 1 && b.length === 2 && (b[1] < USER || b[1] === ALL)) return { kind: 'ask', ch, n: b[1] };
  if (b[0] === 8 && b.length === 5 && b[3] < 16 && b[4] < 16 && b[1] * 128 + b[2] < SIZE + PAIRS.length) return { kind: 'value', ch, n: b[1] * 128 + b[2], data: b[3] * 16 + b[4] };
  if ((b[0] === 7 && b.length === 2) || (b[0] === 9 && b.length === 1)) return { kind: b[0] === 7 ? 'save' : 'init', ch };
  return null;
}
/** A value message the unit survives. */
export const safeValue = (m) => (m.n >= SIZE ? m.data >= 16 && m.data < 32 : PAIRS.includes(m.n) ? m.data < 16 : m.data <= (LIMITS.get(m.n) ?? 255));
