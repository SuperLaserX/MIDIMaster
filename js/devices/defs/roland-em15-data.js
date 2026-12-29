// Lists of the Roland EM-15 OR and EM-10, from their manuals: docs/devices/roland-em15.md.
// A program's tones: the main one, then the variations with their bank (CC 0) in front.
const PROGRAMS = [
  'Piano 1|8 Piano1w|16 Piano1d/Piano 2|8 Piano2w/Piano 3|8 Piano 3w/HonkTonk|8 HonkTnkw/E.Piano1|8 DetunEP1|16 EPiano1v|24 60\'Piano/E.Piano2|8 DetunEP2|16 EPiano2v/Harpsi|8 CouplHps|16 Harpsi.w|24 Harpsi.o/Clav.',
  'Celesta/Glocken/MusicBox|116 StrngOct/Vib|8 Vib.w/Marimba|8 MarimbaW/Xylophon/Tub-bell|8 ChurcBel|9 Carillon/Santur',
  'Organ 1|8 DetunOr1|16 60\'sOrg1|32 Organ 4|116 Or Orgn1/Organ 2|8 DetunOr2|32 Organ 5/Organ 3/Church1|8 Church2|16 Church3/Reed Org|116 Or Orgn2/AccordFr|8 AccordIt/Harmonic/Bandneon',
  'NylonGtr|8 Ukulele|16 NylonGto|32 NylonGt2/StStrGt|8 12-strGt|16 Mandolin/Jazz Gtr|8 HawaiGt/CleanGtr|8 ChorusGt/MutedGtr|8 FunkGtr|16 FunkGtr2/OvdrvGt1/DstortG1|8 FeedbGtr/GtrHarmo|8 GtrFeedb',
  'AcouBass/FingBass/PickBass/Fretless/Slap Bs1/Slap Bs2/SynthBs1|1 SyBas101|8 SyBass 3/SynthBs2|8 SyBass 4|16 RubrBass',
  'Violin|8 SlViolin/Viola|116 BrassOct/Cello/Contrabs/TremoStr/Pizzicat/Harp/Timpani',
  'Strings|8 Orchestr/SlowStr/Syn Str1|8 SyStrng3/Syn.Str2/ChoirAah|32 ChoirAh2/VoiceOoh/SynVox/Orch Hit',
  'Trumpet/Trombone|1 Trombne2/Tuba/MutedTp/Fr Horn|1 FrHorn2/Brass 1|8 Brass 2/SyBrass1|8 SyBrass3|16 AnBrass1/SyBrass2|8 SyBrass4|16 AnBrass2',
  'SoprSax/Alto Sax/TenorSax/BaritSax/Oboe/EnglHorn/Bassoon/Clarinet',
  'Piccolo/Flute/Recorder/PanFlute/BotBlow/Shakuhac/Whistle/Ocarina',
  'Square W|1 Square|8 SineWave/Saw Wave|1 Saw|8 DoctSolo/SynCall|116 Accordn1/ChifferL/Charang|116 Accordn2/Solo Vox|116 JVAccord/5th SawW|116 KanounSt/Bas&Lead',
  'Fantasia/Warm Pad/Polysynt/SpVoice/BowGlass/MetalPad/Halo Pad|116 Kanoun/SweepPad',
  'Ice Rain/Soundtrk/Crystal|1 SyMallet|116 KnounOct/Atmosph|116 Kawala/Brightns/Goblin|116 KawlaOct/EchoDrop|1 EchoBell|2 Echo Pan/StarThem',
  'Sitar|1 Sitar 2/Banjo/Shamisen/Koto|8 TKoto/Kalimba/Bag Pipe/Fiddle|116 Rababa/Shanai',
  'TinkBell|116 Oud/Agogo|116 OudTrem/SteelDrm/Woodblck|8 Castanet|116 Oud2TrVm/Taiko|8 ConcrtBD|116 OudOct/MeloTom1|8 MeloTom2|116 Nay/SynthDrm|8 808 Tom|9 ElecPerc|116 NayOct/RevrsCym',
  'GFrtNois|1 GtCNoise|2 StrSlap/BrtNoise|1 FlKClick|116 Mizmar/Seashore|1 Rain|2 Thunder|3 Wind|4 Stream|5 Bubble|116 MizmrOct/Bird|1 Dog|2 HorseGlp|3 Bird 2/Telephn1|1 Telephn2|2 DCreakng|3 Door|4 Scratch|5 Windchim/Helicptr|1 CarEngin|2 Car Stop|3 Car Pass|4 CarCrash|5 Siren|6 Train|7 Jetplane|8 Starship|9 BrstNois|116 MizmarDu/Applause|1 Laughing|2 Screamin|3 Punch|4 Heart|5 Footstep/Gun Shot|1 MachGun|2 Lasergun|3 Explsion',
].join('/').split('/').map((p) => p.split('|').map((t, i) => { const m = i ? /^(\d+) (.*)$/.exec(t) : [0, 0, t]; return [Number(m[1]), m[2]]; }));
export const ORIENTAL = 116;
export const EM15_TONES = PROGRAMS;
/** The EM-10 has the same tones without the oriental bank. */
export const EM10_TONES = PROGRAMS.map((p) => p.filter(([bank]) => bank !== ORIENTAL));
// name, CC 0, CC 32
const styles = (s) => s.split('|').map((x, i) => { const [name, msb, lsb] = x.split(','); return [`${(i >> 3) + 1}${(i & 7) + 1} ${name}`, Number(msb), Number(lsb)]; });
export const EM15_STYLES = styles('Maks-Mlf,50,28|Maksoum,50,27|Wehda-Kb,50,1|Baladi,50,29|SaidiMdn,50,25|SaidiMsh,50,71|Saidi,50,19|Fallahi,50,30|Disco-Or,50,73|Gipsy-Or,50,72|Malfouf1,50,31|Malfouf2,50,39|Masmoudi,50,34|Samba-Eg,50,43|Rhumba-E,50,8|Zar,50,5|Rhumba-G,50,15|Khebeiti,50,48|Adani,50,50|Guartcha,50,53|Conga,50,9|Sharh,50,14|Maghrebi,50,21|Rai,50,10|Katkofti,50,40|Dabka,50,16|Leebi,50,42|Fox,50,44|Greek,50,46|Samai-T,50,37|Samai-D,50,36|Zaffa,50,38|Rock,1,46|Techno,2,95|Dance,2,96|Hip Hop,3,23|8 Beat 1,6,60|8 Beat 2,6,57|16 Beat 1,7,65|16 Beat 2,7,66|Ballad,4,21|Sl Rock 1,5,24|Sl Rock 2,5,20|Rock\'N,10,28|Boogie,9,10|Twist,10,32|Sl Swing,13,19|MedSwing,13,13|Bossa 1,22,23|Bossa 2,22,24|Samba,27,14|ChaCha,24,8|Mambo,38,8|Salsa,25,10|Merengue,59,5|PopRock,39,17|Rhumba,23,7|Beguine,39,15|Pdoble,40,3|Country,16,9|Polka,19,10|Sl Waltz,18,9|Tango,26,8|Reggae,8,9');
export const EM10_STYLES = styles('Rock1,1,31|Rock2,1,32|Rock3,1,33|BalRock,1,34|Hip Hop,3,23|Techno,2,80|House,2,81|Dance,2,82|8B Pop1,6,42|8B Pop2,6,43|8B Pop3,6,44|8B Pop4,6,45|16B Pop1,7,49|16B Pop2,7,50|16B Pop3,7,51|16B Pop4,7,52|Sl Rock1,5,19|Sl Rock2,5,20|Ballad1,4,20|Ballad2,4,21|Rock\'N1,10,27|Rock\'N2,10,28|Boogie,9,8|Twist,10,29|Sl Swing,13,12|MedSwing,13,13|Sw Combo,12,20|BrtSwing,12,21|FstSwing,12,22|AcidJazz,28,10|Big Band,14,12|JazzWltz,17,26|Bossa1,22,23|Bossa2,22,24|Samba,27,11|Latin,22,25|ChaCha,24,8|Mambo,38,8|Salsa,25,8|Merengue,59,5|Blues,44,15|R&B,44,16|Shuffle,15,7|Foxtrot,34,6|Charlest,11,5|PopRock,39,14|Rhumba,23,7|Beguine,39,15|March,20,12|Polka,19,10|Kids,20,13|Country,16,9|Musette,17,25|Sl Waltz,18,9|Tango,26,8|Reggae,8,9|G Slow,6,40|G Bossa,22,21|G Pop,7,40|G FstPop,22,22|P Ballad,5,17|P Shuffl,15,6|P Night,13,11|P Jazz,12,19');
/** The drum set ORIENT (program 117) of the EM-15 OR: [note, name]. */
export const ORIENT_NOTES = '---|Zaghruta Loop|Zaghruta Loop|---|---|---|---|---|Kick Drum 2|Bass Drum (TR-707)|Rim Shot (TR-707)|Snare Drum (TR-707)|Hand Clap 2|Snare Drum (TR-707)|Low Tom 2|Closed Hi-Hat (TR-707)|Low Tom 1|Closed Hi-Hat (TR-707)|Mid Tom 2|Open Hi-Hat (TR-707)|Mid Tom 1|High Tom 2|Crash Cymbal (TR-707)|High Tom 1|Ride Cymbal 1|Doholla Dom|Doholla Sak|Tambourine|Doholla Tak 2|Cowbell|Doholla Tak 1|Cabasa|Doff Dom|Doff Tak 2|Low Bongo|Doff Tak 1|High Bongo|Doff Tak 3|Tabla Dom|Tabla Roll|Tabla Tak|Tabla Flam|Tabla Rim 1|Tabla Rim 3|Tabla Rim 2|Rek Dom 2|Rek Tak 2|Rek Dom 1|Rek Tek 1|Rek Rim|Rek Slap|---|Rek Khan-c|---|Rek Khan-o|Rek Loop|Rek Slap|Sagat L-o|Sagat R|Sagat L-c|Jingle Bell|---'.split('|').map((n, i) => [27 + i, n]).filter(([, n]) => n !== '---');
