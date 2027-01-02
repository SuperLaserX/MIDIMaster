// What an instrument fundamentally is, for grouping the device picker and the README lists.
//
// A synthesizer goes by its primary synthesis method: FM, analog, virtual analog, ROMpler (plays factory
// samples from ROM: JV-2080), sampler (records or loads its own sounds: S1000, Prophet 2000), wavetable
// (scans or steps through wavetables: PPG, Microwave, Quantum), physical modelling, and other synthesizers
// (LA, vector and wave sequencing, phase distortion, additive, and non-sampling hybrids of digital waves and
// analog filters: D-50, Wavestation, CZ, K5, DW-8000, Prophet VS). The user, 2026-12-01: wavetable and other
// are separate groups. A multi-purpose synthesizer goes by its main method: an opsix can do subtractive
// synthesis but is FM, a V-Synth plays samples too but is virtual analog. Digital models of analog
// oscillators are virtual analog (Peak).
//
// Two kinds of instrument go by what they are built for instead, whatever their synthesis:
//   - a groovebox: a pattern-based box with its own sounds, played from pads or step buttons (DX200, MC-303,
//     MPC, Electribe; the Studio 440 and Remix 16 pad samplers with their sequencers);
//   - a workstation: a sound engine with a built-in multitrack song sequencer (tracks recorded, edited and
//     chained into songs), normally in a keyboard: M1, EX5, K2000, SY77, VFX-SD, and samplers with one
//     (W-30, ASR-10, Emulator II, Emax; the user, 2026-12-01). A rack that keeps the sequencer is a
//     workstation too (M1R, EX5R, TQ5, Emax rack); a rack
//     without it goes by its synthesis (TG77 beside the SY77, JV-2080 beside the XP-80, TR-Rack).
//     A plain note recorder (Six-Trak, Mirage) is not a song sequencer.
// Grooveboxes and workstations are matched by id whatever the catalog's type; the synthesis rules apply to
// the catalog's synthesizers (type syn) only, so a maker's pattern (oberheim-) does not take its drum
// machines or interfaces, and the catalog's other types (sampler, drum machine, effects...) stand.
// When an editor is added for a synthesizer not matched here, add its id (the "Other synthesizers" group
// shows what is missing; tests/families.test.js fails for it).

export const FAMILIES = [
  { key: 'fm', label: 'FM synthesizers' },
  { key: 'analog', label: 'Analog synthesizers' },
  { key: 'va', label: 'Virtual analog synthesizers' },
  { key: 'rompler', label: 'ROMplers (sample playback synthesizers)' },
  { key: 'sampler', label: 'Samplers' },
  { key: 'wave', label: 'Wavetable synthesizers' },
  { key: 'model', label: 'Physical modelling synthesizers' },
  { key: 'digital', label: 'Other synthesizers' }, // LA, vector, phase distortion, additive, hybrids
  { key: 'synth', label: 'Unsorted synthesizers' }, // matched by no rule (an editor must never land here)
  { key: 'workstation', label: 'Workstations' },
  { key: 'groovebox', label: 'Grooveboxes' },
  { key: 'drum', label: 'Drum machines' },
  { key: 'fx', label: 'Effects processors' },
  { key: 'piano', label: 'Pianos and organs' },
  { key: 'seq', label: 'Sequencers' },
  { key: 'ctl', label: 'Controllers and MIDI interfaces' },
  { key: 'other', label: 'Other devices' },
];
export const FAMILY_LABEL = Object.fromEntries(FAMILIES.map((f) => [f.key, f.label]));

/** Grooveboxes, then workstations, whatever the catalog's type: [id pattern, family], the first match wins. */
const BY_ROLE = [
  // grooveboxes
  [/^alphatheta-chordcat$/, 'groovebox'],
  [/^yamaha-(seqtrak|dx200|an200|su200|su700|rm1x|rs-?7000|qy-?(20|70|100|300|700))$/, 'groovebox'],
  [/^roland-(p-?6(?!\d)|mc-?(303|307|505|909|808|707|101|09)(?!\d)|jx-?305|d-?2(?!\d)|dj-?70|sp-?(404|505|606|808)|mv-?8[08]00|mv-?1(?!\d)|verselab)/, 'groovebox'], // the D2, not the D-20
  [/^korg-(electribe|er-?1|ea-?1|es-?1|emx|esx|kaossilator|volca-sample)/, 'groovebox'],
  [/^akai-(mpc|force)/, 'groovebox'],
  [/^1010music-blackbox$/, 'groovebox'],
  [/^1010music-razzmatazz$/, 'groovebox'],
  [/^synthstrom-deluge$/, 'groovebox'],
  [/^novation-circuit/, 'groovebox'],
  [/^elektron-(machinedrum|monomachine|octatrack|digitakt|digitone|model-?(samples|cycles)|syntakt|analog-?rytm)/, 'groovebox'],
  [/^(teenage-engineering-op|polyend-(tracker|play))/, 'groovebox'],
  [/^(sequential-studio-?440|akai-remix-?16)/, 'groovebox'], // pad samplers with a pattern sequencer
  [/^(ensoniq-asr-?x|quasimidi-(sirius|raveolution)|(emu|e-?mu)-(xl-?7|mp-?7|px-?7))/, 'groovebox'],
  [/^roland-scc-?1/, 'rompler'], // a Sound Canvas on a PC card, a computer card in the catalog
  [/^korg-mex-?8000/, 'digital'], // makes no sound: it keeps the programs of the DW-8000 and its relatives, so it goes with them
  // workstations (racks that keep the sequencer too: M1R, EX5R, TQ5, MV-30)
  [/^korg-(m1(?!\d)|m3(?!r)|m50|t[123](?!\d)|01-?w|x3|n[23]64|trinity(?!-?rack)|triton|karma|tr$|oasys|kronos|nautilus|krome)/, 'workstation'],
  [/^yamaha-(ex-?[57]|v-?50|qs-?300|ys-?200|tq-?5|sy-?(55|77|85|99)|w-?[57](?!\d)|motif(?!(-es)?-?rack)|mox|mo-?[68](?!\d)|montage|modx)/, 'workstation'],
  [/^roland-(d-?20(?!\d)|w-?[35]0(?!\d)|mv-?30(?!\d)|jv-?1000|xp-?(50|60|80)|fantom(?!-?xr)|juno-?g(?![a-z]))/, 'workstation'],
  [/^kurzweil-(k2(000|vx|500|600|661|700|088)|pc[34])/, 'workstation'],
  [/^gem-(equinox|wk8|ps2600|s2r|wk2|wk2000|wk1)$/, 'workstation'],
  [/^kawai-k5000w$/, 'workstation'],
  [/^peavey-(dpm-3|dpm-?4)$/, 'workstation'], // the keyboards; the DPM V3 rack (peavey-dpm3) has no sequencer
  [/^ensoniq-(esq-?1|sq-?80(?!-?m)|sq-?[12]|vfx-?sd|sd-?[12]|ks-?32|ts-?1[02]|kt-?(76|88)|zr-?76|mr-?(61|76)|eps(?!-?m)|asr-?(10|88))/, 'workstation'],
  [/^((emu|e-?mu)-(emulator-?(2|3|ii|iii)(?![\d])|e-?iii?(?![\d])|emax|e4$)|fairlight-cmi)/, 'workstation'], // 8-track (EII), 16-track (Emax), 48-track (EOS)
];

/** Synthesizers (catalog type syn) by their primary synthesis method: [id pattern, family], the first match wins. */
const BY_SYNTHESIS = [
  // FM
  [/^yamaha-(dx|dsr-?1000|pss-?[46]80|tx(?!16w)|tg-?77|fb-?01|fs1r|ys-?100|ds-?55|reface-?dx)/, 'fm'],
  [/^korg-(opsix|volca-fm|ds-?8|707|z3)/, 'fm'],
  [/^evolution-evs-?1/, 'fm'], // FM and PM algorithms, some with ring modulation or wave shaping
  [/^haken-continuum/, 'digital'], // a matrix of oscillators, filters, modes and sines
  // physical modelling
  [/^(yamaha-vl|technics-wsa|roland-v[bg]-?99|boss-vg-?800)/, 'model'],
  // wavetable, then the other digital methods, before the analog makers' patterns (the Prophet VS is not analog)
  [/^(ppg-|groove-synthesis-3rd-wave|waldorf-(microwave|wave|xt|quantum|iridium|protein|m$))/, 'wave'], // the Protein: Microwave 1 wavetables
  [/^korg-modwave/, 'wave'],
  [/^modal-electronics-(argon|craftsynth|001)/, 'wave'],
  [/^modal-electronics-008/, 'analog'],
  [/^modal-electronics-(cobalt|skulpt)/, 'va'],
  [/^asm-hydrasynth/, 'wave'], // wave morphing
  [/^asm-leviasynth/, 'fm'], // eight operators, 144 algorithms
  [/^ensoniq-fizmo/, 'wave'], // transwaves
  [/^korg-(wavestation|wavestate|dw-?[68]000|ex-?8000)/, 'digital'], // wave sequencing and vector; DW: digital waves, analog filters
  [/^sequential-prophet-?vs/, 'digital'], // vector synthesis, analog filters
  [/^(erica-(syntrx2|db01)|kawai-sx240)$/, 'analog'],
  [/^behringer-(deepmind|neutron|model-d|poly-d|wasp)/, 'analog'],
  [/^buchla-/, 'analog'],
  [/^behringer-wave$/, 'wave'],
  [/^mfb-dominion-club$/, 'analog'],
  [/^pioneer-dj-toraiz-as-1$/, 'analog'], // the voice of the Prophet-6 family
  [/^creamware-asb-minimax$/, 'va'],
  [/^redsound-elevata$/, 'va'],
  [/^red-sound-darkstar-xp2$/, 'va'],
  [/^red-sound-darkstar$/, 'va'],
  [/^studio-electronics-code$/, 'analog'],
  [/^studio-electronics-atc-1$/, 'analog'],
  [/^studio-electronics-se-1x$/, 'analog'],
  [/^studio-electronics-omega-8$/, 'analog'],
  [/^roland-d2$/, 'groovebox'],
  [/^roland-pma5$/, 'groovebox'],
  [/^schmidt-eightvoice$/, 'analog'],
  [/^elektron-sidstation$/, 'digital'],
  [/^behringer-ub-xa$/, 'analog'],
  [/^behringer-pro-800$/, 'analog'],
  [/^arturia-(polybrute|minibrute|matrixbrute)/, 'analog'],
  [/^polyend-synth$/, 'digital'], // ten engines of different kinds
  [/^melbourne-instruments-nina$/, 'analog'], // two analog oscillators and a digital one, analog filter
  [/^nonlinear-labs-c15$/, 'digital'], // two sine oscillators with phase modulation, shapers, comb and state variable filter
  [/^manikin-memotron$/, 'sampler'], // plays tape sounds that it loads from CD or card
  [/^polyend-medusa$/, 'analog'], // three analog and three digital oscillators, analog filter
  [/^jomox-sunsyn/, 'analog'], // analog VCOs and filter; two of its four oscillators play wave sets
  [/^jomox-neuronium/, 'analog'], // a net of six analog filters, excited by simple digital waves
  [/^kiwi-technics-/, 'analog'], // new processors for the Polysix, JX-3P, JX-8P and Matrix-1000: analog filters
  [/^black-corporation-/, 'analog'],
  // the user, 2026-12-09: "Please move the Prophet X to sampler": its main sound sources are its two sample
  // instruments (a 150 GB library, user samples from its own tools), the oscillators digital, the filters analog
  [/^sequential-prophet-?xl?$/, 'sampler'],
  [/^1010music-tangerine$/, 'sampler'],
  [/^1010music-fireball$/, 'wave'],
  [/^1010music-lemondrop$/, 'sampler'],
  [/^casio-(cz|vz)/, 'digital'], // phase distortion
  [/^casio-xw-p1$/, 'rompler'], // PCM tones and layers; one solo synth voice of synth and PCM waves
  [/^roland-(d-?(0?5|10|50|110|550)(?!\d)|mt-?(32|100)|cm-?(32|64)|gr-?50(?!\d))/, 'digital'], // LA synthesis; the GR-50: a guitar synthesizer
  [/^yamaha-(sy-?(22|35)|tg-?33)/, 'digital'], // vector synthesis
  [/^ensoniq-(esq-?m|sq-?80-?m)/, 'digital'], // digital waves, analog filters
  [/^(kawai-k[35]|dki-synergy)/, 'digital'], // K3 digital waves; K5, K5000 and the Synergy additive
  [/^arturia-(micro|mini)freak/, 'digital'], // digital oscillators of many methods, analog filter
  [/^mutable-instruments-(shruthi|ambika)/, 'digital'], // digital oscillators of many methods, analog filter
  [/^orla-dse12$/, 'fm'], // eight YM2203 chips
  [/^twisted-electrons-megafm/, 'fm'], // two YM2612 chips
  [/^twisted-electrons-twistfm/, 'fm'], // two OPL3 chips
  [/^twisted-electrons-ay3/, 'digital'], // two AY-3-8912 sound chips
  [/^twisted-electrons-hapines/, 'digital'], // the NES sound chip
  [/^twisted-electrons-acid8/, 'wave'], // 200-sample waves, an analogue filter
  [/^sonicware-liven-xfm/, 'fm'],
  [/^sonicware-elz-?1/, 'digital'], // many digital methods: 8-bit waves, FM, granular, noise
  [/^udo-/, 'digital'], // digital oscillators, analog filters
  [/^twisted-electrons-therapsid/, 'digital'], // SID chips: digital oscillators, analog filter
  // analog
  [/^oberheim-ob12$/, 'va'],
  [/^(oberheim|sequential|dave-smith|moog|arp|rhodes-chroma|tom-oberheim)-/, 'analog'],
  [/^roland-(jupiter-?[468](?!\d)|juno-?(6|60|106|1|2)(?!\d)|mks-?(7|30|50|70|80)(?!\d)|hs-?80|jx-?([38]p|10)|sh-?(09|101|2)(?!\d)|system-?100(?!\d)|alpha-?juno|promars|se-?02(?!\d))/, 'analog'],
  [/^korg-(minilogue|monologue|prologue|ms-?20(?!\d)|polysix|mono-?poly|poly-?(61|800)|ex-?800(?!\d)|trident|volca-?(nubass|modular|keys|bass))/, 'analog'], // the MS-20, not the MS2000; the volca nubass: a Nutube oscillator
  [/^(akai-(ax|vx)|alesis-andromeda|kawai-sx|crumar-bit|siel-|elka-(synthex|em-?22)|octave-|oxford-oscar|paia-|doepfer-|controlsynthesis-|future-retro-777|willsystems-|x0xb0x|marion-|cheetah-ms-?6|waldorf-(pulse|rocket)|novation-(super-?)?bass-?station|dreadbox-)/, 'analog'], // Dreadbox: analog voices (the Typhon's effects are digital)
  // virtual analog
  [/^access-virus/, 'va'],
  [/^novation-(supernova|nova|k-?station|a-?station|ks-?(\d|rack)|xiosynth|x-?station|ultranova|mininova|peak|summit)/, 'va'],
  [/^roland-vp-?550$/, 'va'],
  [/^roland-varios$/, 'sampler'], // its own program plays samples; the VariOS-8 and the VariOS 303 are synthesizers
  [/^roland-(v-?synth|varios|jp-?80[08]0|jp-?08(?!\d)|ju-?06(?!\d)|jx-?0[38](?!\d)|s-?1(?!\d)|sh-?(4d|32|201|01)(?!\d)|tb-?03(?!\d)|vp-?03(?!\d)|gaia|ax-?edge|system-?[18](?!\d)|jd-?x[ia]|jupiter-?xm?(?![a-z\d])|juno-?x(?![a-z\d]))/, 'va'],
  [/^(clavia-)?(nord-?(lead|modular|wave)|micro-?modular)/, 'va'],
  [/^korg-(ms-?2000|microkorg|radias|r3|z1|prophecy|kingkorg|rk-?100s|nts-?1|multi-?poly)/, 'va'],
  [/^korg-phase-?8/, 'digital'], // struck metal bars, driven by magnets
  [/^boss-sy-?(200|300|1000)/, 'va'], // guitar synthesizers
  [/^radikal-accelerator/, 'va'],
  [/^soundart-chameleon/, 'va'],
  [/^m-audio-venom/, 'va'],
  [/^waldorf-(q(?![a-z])|q-?rack|q-?plus|micro-?q|blofeld|kyra|streichfett|stvc)/, 'va'], // the Q, not the Quantum
  [/^(yamaha-(an-?1x|reface-?cs)|alesis-(micron|ion)|akai-(miniak|ewi-?4000)|studiologic-sledge|redsound-)/, 'va'],
  // ROMplers
  [/^roland-(jv|xv|(lucina-?)?ax-?09(?!\d)|ax-?synth|jd-?(08(?!\d)|800|990)|u-?(20|110|220)|d-?70|xp-?(10|30)|gr-?(1|20|30|33|55)(?!\d)|ae-?[123]0(?!\d)|jupiter-?(50|80)|cm-?32p|fantom-?xr|juno-?(d[678]?|di|ds|gi|stage)(?![a-z0-9])|integra|sound-?canvas|scb?-?d?\d|sd-?[89]0(?!\d)|sk-?88|em-?\d)/, 'rompler'],
  [/^korg-(0[135]r-?w|x5|n[15](?!\d)|ns5r|m3r|tr-?rack|trinity-?rack|p3|micro-?x|x50)/, 'rompler'], // micro-?x / x50: the microX and the X50 (one OS 1.05; no song sequencer)
  [/^yamaha-(mu|sw1000xg|plg100xg|db-?[56]0xg|tg-?(55|100|300|500)(?!\d)|motif-?(es-?)?rack|s-?(03|80|90(-?es)?)$|mx-?(49|61|88)|cs-?([126]x|6r))/, 'rompler'],
  [/^kurzweil-(k1000|k1200|1000[pshg]x|pc|sp[456]|sp76|artis|forte)/, 'rompler'],
  [/^(emu|e-?mu)-(proteus|morpheus|ultra-?proteus|vintage|planet|orbit|mo-?phatt|b-?3|virtuoso|xtreme|audity|carnaval|proformance|[pmx]k-?6)/, 'rompler'],
  [/^ensoniq-(sq|vfx|mr|halo)/, 'rompler'], // the SQ-R, VFX and MR Rack (the keyboards with a sequencer are workstations)
  [/^(alesis-(qs|quadrasynth|s4)|kawai-(k1|k4|gmega|gb-?1|spectra|xs1))/, 'rompler'], // k1: also the K11
  [/^(360-midi-bass|ketron-audya$|ketron-sd(2|7|9|40|60|90)$|boss-ds-?330|hammond-gm-?1000|creative-mb|casio-csm|quasimidi-(quasar|technox)|peavey-(spectrum|dpm3$|dpm-v3))/, 'rompler'],
  // a percussion sound module goes with the drum machines
  [/^(emu|e-?mu)-procussion/, 'drum'],
];

const BY_TYPE = {
  syn: 'synth', smp: 'sampler', drm: 'drum', fx: 'fx', gtr: 'fx', voc: 'fx', pno: 'piano', arr: 'piano',
  seq: 'seq', ctl: 'ctl', if: 'ctl', mix: 'other', rec: 'other', cpu: 'other', data: 'other', oth: 'other',
};

/** The family key of a catalog entry ({id, type}). */
export function deviceFamily(entry) {
  const id = String(entry?.id || '');
  const role = BY_ROLE.find(([re]) => re.test(id))?.[1];
  if (role) return role;
  const type = entry?.type || 'syn';
  if (type === 'syn' || type === 'gtr') { const by = BY_SYNTHESIS.find(([re]) => re.test(id))?.[1]; if (by || type === 'syn') return by || 'synth'; } // a guitar unit with a synthesizer in it goes by its synthesis
  return BY_TYPE[type] || 'other';
}
