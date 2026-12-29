// Peavey DPM V3 (1.40) and DPM 4 (1.02): bytes, messages and the unit's own words. Read from their programs, which run in an emulator
// (docs/devices/peavey-dpm.md). Both send 8-bit values as two nibbles, the high one first; there is no checksum.
export const plus = (v) => (v > 0 ? `+${v}` : String(v));
const words = (t, by = '/') => t.split(by);
export const OFF_ON = [[0, 'Off'], [1, 'On']];

const V3_WAVES = words('SINE,TRI,SAW,SQUARE,25%PUL,20%PUL,15%PUL,10%PUL,5%PULS,DGW1,DGW2,DGW3,DGW4,DGW5,SPEC1,SPEC2,SPEC3,SPEC4,SPEC5,B LOOP,C LOOP,ABCHR,KOTO,PIPES,FULLB3,JAZZB3,ORGAN1,ORGAN2,PERCUS,BELL1,BELL2,FINGBS,PICKBS,FRETLS,SLAPBS,A.BASS,SYNBAS,SYNBS2,SYNBS3,SYNBS4,PIANO,EPNOLP,E.PNO1,E.PNO2,E.PNO3,EPNO4,HARPSI,AC.GTR,E.GTR1,E.GTR2,E.GTR3,GTRLP3,STRING,ORKHIT,ABBEY,MALE,SQUEEZ,LTNING,BREATH,STEAM,BOTTLE,FLUTE,FLUTE2,CLARNT,OBOE,SAX,TRMPET,TROMBO,SYNBRS,WOODY,METAL,VIBES,TOM1,TOM2,CONGA,TIMBAL,TAIKO,GAMBNG,GAMLAN,KALIMB,AGOGO,COWBEL,CLAVE,TMBRNE,CABASA,CLAPS,TRIANG,POLE,SCRTCH,HHCLSD,HHOPEN,RIDE,CRASH,REVCYM,E.TOM,KICK1,KICK2,KICK3,KICK4,KICK5,SNARE1,SNARE2,SNARE3,SNARE4,SSTICK,KIT0,KIT1,KIT2,KIT3,KIT4,KIT5,KIT6,KIT7,KIT8,KIT9', ',');
const V4_WAVES = words('SINE,TRI,SAW,SQUARE,25%PUL,20%PUL,15%PUL,10%PUL,5%PULS,DGW1,DGW2,DGW3,DGW4,DGW5,SPEC1,CYCLE1,SPEC3,SPEC4,SPEC5,CHIMES,C LOOP,ABCHR,KOTO,PIPES,FULLB3,JAZZB3,ORGAN1,ORGAN2,PERCUS,BELL1,BELL2,FINGBS,PICKBS,FRETLS,SLAPBS,A.BASS,SYNBAS,SYNBS2,SYNBS3,SYNBS4,PIANO,EPNOLP,E.PNO1,E.PNO2,E.PNO3,EPNO4,HARPSI,STEEL,E.GTR1,E.GTR2,E.GTR3,HARMON,STRING,ORKHIT,ABBEY,MALE,SQUEEZ,LTNING,BREATH,STEAM,BOTTLE,FLUTE,FLUTE2,CLARNT,OBOE,SAX,TRUMP1,TROMBO,SYNBRS,WOODY,METAL,VIBES,TOM1,TOM2,CONGA,TIMBAL,TAIKO,GAMBNG,GAMLAN,KALIMB,AGOGO,COWBEL,CLAVE,TMBRNE,CABASA,CLAPS,TRIANG,POLE,SCRTCH,HHCLSD,HHOPEN,RIDE,CRASH,REVCYM,E.TOM,KICK1,KICK2,KICK3,KICK4,KICK5,SNARE1,SNARE2,SNARE3,SNARE4,SSTICK,KIT0,KIT1,KIT2,KIT3,KIT4,KIT5,KIT6,KIT7,KIT8,KIT9,ROADH,ROADS,NEWB3,2FTB3,PIPE1,PIPE2,PIPE3,EPNO5,EPTINE,CLAV,VIBES2,CELLO,PIZCEL,VIOLIN,PIZVIO,TRUMP2,MUTED,FRHORN,RRHORN,TUBA,FLUTE3,BASSCL,BASSON,NYLON,CHUNKY,FMBASS,ACCORD,MONICA,ORKIT2,BELL3,BELL4,BRUSH,BRSNR1,BRSNR2,BRSNR3,BRSNR4,BRHAT1,BRHAT2,BRHAT3,BRTOM1,BRTOM2,BROPEN,JAZKIK,ORCRSH,TIMPNI,MLROLL,88BASS,88COW,88KICK,88CLAV,66SNRE,88CLAP,88CLHH,88OPHH,88SNRE,SCRAT2,BONGOL,BONGOS,VIBRA,SLAPST,CLAVE2,WHISTL,VAULT,GUUH,GAAH,HUH!,CYCLE2,CYCLE3,CYCLE4,CYCLE5,CYCLE6', ',');
export const FX3 = words('BYPASS|REVERB|DELAY|CHORUS|EQ|GATE|DISTORTION|EXCITER|REVERB/EQ|REVERB/DISTRTION|DISTRTION/REVERB|REVERB/CHORUS|CHORUS/REVERB|DELAY/EQ|DELAY/DISTRTION|DISTRTION/DELAY|DELAY/CHORUS|CHORUS/DELAY|CHORUS/EQ|CHORUS/GATE|GATE/CHORUS|CHORUS/DISTRTION|DISTRTION/CHORUS|CHORUS/EXCITER|EQ/GATE|EQ/DISTORTION|DISTORTION/EQ|REVERB/DELAY|DELAY/REVERB|EQ/REVERB|EQ/CHORUS|EXCITER/CHORUS|REVERB/EXCITER|EXCITER/REVERB|DELAY/EXCITER|EXCITER/DELAY|DISTRTN/EXCITER|EXCITER/DISTRTN|GATE/EXCITER|EXCITER/GATE', '|');
export const FX4 = words('BYPASS|REVERB|DELAY|CHORUS|EQ|GATE|DISTORTION|EXCITER|REVERB/EQ|REVERB/DIST|DIST/REVERB|REVERB/CHOR|CHOR/REVERB|DELAY/EQ|DELAY/DIST|DIST/DELAY|DELAY/CHOR|CHOR/DELAY|CHORUS/EQ|CHORUS/GATE|GATE/CHORUS|CHORUS/DIST|DIST/CHORUS|CHOR/EXCITR|EQ/GATE|EQ/DIST|DIST/EQ|RVRB/DELAY|DELAY/RVRB|EQ/REVERB|EQ/CHORUS|EXCITR/CHOR|RVRB/EXCITR|EXCITR/RVRB|DLAY/EXCITR|EXCITR/DLAY|DIST/EXCITR|EXCITR/DIST|GATE/EXCITR|EXCITR/GATE', '|');
export const KINDS = ['reverb', 'delay', 'chorus', 'eq', 'gate', 'distortion', 'exciter'];
const START = { R: 0, D: 1, C: 2, G: 4 };
const kindOf = (w) => (/^DI/.test(w) ? 5 : /^EQ/.test(w) ? 3 : /^EX/.test(w) ? 6 : START[w[0]]);
/** The one or two effects of type 0-39, as numbers of KINDS. */
export const kindsOf = FX3.map((n) => (n === 'BYPASS' ? [] : n.split('/').map(kindOf)));
const WEIGHT = [42, 9, 19, 13, 16, 16, 25];
export const weight = (a, b) => [a, b].flatMap((t) => kindsOf[t] ?? []).reduce((s, k) => s + WEIGHT[k], 0); // over 100 the unit bypasses both
export const KITS = 10, PIECES = 32, KIT_FROM = 105, RAM_WAVES = 32; // (KIT0 is the 106th wave of both)

/**
 * The two units. key: the third number of the header; program / kits / global: sizes in bytes; taken: how many bytes of each its receiver
 * keeps (DPM 4: its loop ends one early, V3: only spare bytes are concerned); at: where values stand.
 */
const V3 = {
  id: 'peavey-dpm3', name: 'DPM V3', v3: true, key: 0x02, programs: 200, banks: 2, nameLength: 13, waves: V3_WAVES, waveBase: 0, fx: FX3,
  size: { program: 238, kits: 2560, global: 427 }, taken: { program: 237, kits: 2559, global: 427 }, spare: { program: [117, ...Array.from({ length: 6 }, (_, i) => 232 + i)], kits: [], global: Array.from({ length: 64 }, (_, i) => 206 + i) }, piece: 8, // (spare: values that the unit works out itself)
  sources: words('OFF/VELO/KEYBD/PRESS/ENV1/ENV2/ENV3/ENV4/LFO1/LFO2/MDWHL/FTPED/XCTRL'), fxAt: { type: 182, config: 184, mix: 185 },
};
const V4 = {
  id: 'peavey-dpm4', name: 'DPM 4', v3: false, key: 0x0b, programs: 100, banks: 1, nameLength: 6, waves: V4_WAVES, waveBase: 1, fx: FX4,
  size: { program: 228, kits: 3200, global: 712 }, taken: { program: 227, kits: 3199, global: 711 }, spare: { program: [], kits: [], global: [4, 5, 6, 7, 8, 9, 10, 11, ...Array.from({ length: 68 }, (_, i) => 348 + i)] }, piece: 10, // (4 to 11: the filters, which a dump sets itself)
  sources: words('OFF/VELO/KEYBD/PRESS/ENV1/ENV2/ENV3/ENV4/LFO1/LFO2/MWHL/PEDAL/PWHL'), fxAt: { type: 0xca, config: 0xcc, mix: 0xcd },
};
export const MODELS = { v3: V3, dpm4: V4 };

/** The nibbles from byte `from` to the end mark as bytes, or null when a byte is no nibble. */
export function bytesIn(raw, from) {
  const n = raw.length - 1 - from; if (n < 0 || n % 2) return null;
  const out = new Uint8Array(n / 2);
  for (let i = 0; i < out.length; i++) { const a = raw[from + 2 * i], b = raw[from + 2 * i + 1]; if ((a | b) & 0xf0) return null; out[i] = (a << 4) | b; }
  return out;
}
export const ALL = 0x7f, PLAYING = 0x7e;
/** The messages of one unit. */
export function protocol(M) {
  const head = [0xf0, 0, 0, 0x1b, 2, M.key], message = (ch, ...rest) => Uint8Array.from([...head, ch & 15, ...rest, 0xf7]);
  const pack = (ch, lead, d) => { const out = new Uint8Array(head.length + 2 + lead.length + 2 * d.length); out.set([...head, ch & 15, ...lead]); d.forEach((x, i) => { out[head.length + 1 + lead.length + 2 * i] = x >> 4; out[head.length + 2 + lead.length + 2 * i] = x & 15; }); out[out.length - 1] = 0xf7; return out; };
  const sizes = new Map([['program', M.size.program], ['kits', M.size.kits], ['global', M.size.global]]);
  function parse(raw) {
    if (!raw || raw.length < 9 || !head.every((x, i) => raw[i] === x) || raw[6] > 15 || raw[raw.length - 1] !== 0xf7) return null;
    const ch = raw[6], cmd = raw[7], n = raw[8], L = raw.length, made = (kind, from) => { const data = bytesIn(raw, from); return data?.length === sizes.get(kind) ? { ch, kind, n: kind === 'program' ? n : undefined, data } : null; };
    if (cmd === 0) {
      if (n !== ALL || !M.v3) return made('program', 9);
      const data = bytesIn(raw, 9); return data?.length === M.programs * M.size.program ? { ch, kind: 'programs', data } : null;
    }
    if (cmd === 1 && L === 10) return { ch, kind: 'ask', what: n === ALL ? 'programs' : n === PLAYING && M.v3 ? 'playing' : 'program', n };
    if (cmd === 2) return made('global', 8);
    if (cmd === 4) return made('kits', 8);
    if ((cmd === 3 || cmd === 5) && L === 9) return { ch, kind: 'ask', what: cmd === 3 ? 'global' : 'kits' };
    if (!M.v3) return null;
    if (cmd === 6 && L === 10) return { ch, kind: 'save', n };
    if (cmd === 7) { const data = bytesIn(raw, 8); return data ? { ch, kind: 'samples', data } : null; }
    if (cmd === 8 && L === 9) return { ch, kind: 'ask', what: 'samples' };
    if (cmd === 9) { const data = n < M.banks ? bytesIn(raw, 9) : null; return data?.length === 100 * M.size.program ? { ch, kind: 'bank', n, data } : null; } // (100 programs, stored at once)
    if (cmd === 0x0a && L === 9) return { ch, kind: 'ask', what: 'names' };
    if (cmd === 0x0b && L === 13) return { ch, kind: 'value', n: (n << 7) | raw[9], data: (raw[10] << 4) | raw[11] };
    if (cmd === 0x7f) { const data = bytesIn(raw, 8); return data?.length === M.programs * M.nameLength ? { ch, kind: 'names', data } : null; }
    return null;
  }
  return {
    M, head, message, pack, parse,
    isOwn: (raw) => !!raw && head.every((x, i) => raw[i] === x),
    program: (ch, n, d) => pack(ch, [0, n], d), askProgram: (ch, n) => message(ch, 1, n), kits: (ch, d) => pack(ch, [4], d), askKits: (ch) => message(ch, 5),
    global: (ch, d) => pack(ch, [2], d), askGlobal: (ch) => message(ch, 3), save: (ch, n) => message(ch, 6, n), programs: (ch, d) => pack(ch, [0, ALL], d), askNames: (ch) => message(ch, 0x0a),
    value: (ch, at, v) => message(ch, 0x0b, at >> 7, at & 127, v >> 4, v & 15),
  };
}

// ------------------------------------------------------------------ names and sounds to begin with
const text = (d, at, n) => { let s = ''; for (let i = 0; i < n; i++) { const c = d[at + i]; s += c >= 32 && c < 127 ? String.fromCharCode(c) : ' '; } return s.trimEnd(); };
export const nameOf = (M, d, at = 0) => text(d, at, M.nameLength);
export function setName(M, d, t) { const s = String(t).replace(/[^ -~]/g, '').padEnd(M.nameLength).slice(0, M.nameLength); for (let i = 0; i < M.nameLength; i++) d[i] = s.charCodeAt(i); return d; }
/** One sawtooth with an open filter and an organ envelope. */
export function initProgram(M, name = 'Init') {
  const d = setName(M, new Uint8Array(M.size.program), name), put = (at, ...v) => v.forEach((x, i) => { d[at + i] = x & 255; });
  if (M.v3) {
    put(13, 2); put(20, 80); put(21, 4, 99); put(25, 0); put(33, 4, 99); put(37, 0, 99);
    for (const at of [43, 56, 69]) put(at + 4, 0, 99, 99, 99, 0, 0, 0, 0, 10);
    put(86, 0, 99, 99, 99, 0, 0, 0, 10); put(116, 90); put(117, 0); put(176, 0); put(189, 99, 99, 99);
    for (const at of [126, 138, 150, 162]) put(at, 0, 127, 0, 127, 99);
  } else {
    put(6, 0, 3); put(0x26, 80, 0x40, 99); for (const f of [0x16, 0x1e]) put(f, 99, 0, 60);
    for (let n = 0; n < 4; n++) put(0x36 + 16 * n, 0, 99, 99, 99, 0, 0, 0, 0, 10);
    for (let n = 0; n < 4; n++) put(0x8c + 14 * n, n ? 0xff : 0, 99, 0, 127, 0, 127);
    put(0xc4, 90); put(0xd1, 99, 99, 0);
  }
  return d;
}
export function joined(parts) { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out; }
