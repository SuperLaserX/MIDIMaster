// Roland TD-10: the names of its instruments and preset patterns, from the lists of its owner's manual (pages 144-149 and 153).

/** Instruments 1-599; 600 is OFF. */
export const INSTS = (
  "VintageK|26\"DeepK|ThickHdK|Round K|Medium K|BigRoomK|Big K|BigLow K|Studio1K|Studio2K|Studio3K|Studio4K|Studio5K|Studio6K|Studio7K|Studio8K|Room 1 K|Room 2 K|" +
  "Room 3 K|Room 4 K|Room 5 K|Room 6 K|Solid1 K|Solid2 K|Jazz 1 K|Jazz 2 K|18\"JazzK|BrshHitK|Wood 1 K|Wood 2 K|Wood 3 K|Maple1 K|Maple2 K|Oak K|Birch K|RoseWodK|" +
  "OnePly K|WdBeatrK|TakaokaK|Oyster K|Open K|26\"HardK|Dry K|DryMed K|DryHardK|DeepDryK|Fusion K|Meat K|SandBagK|BsktBalK|MondVrbK|Sizzle K|NailHitK|Box K|Dance K|" +
  "House K|Pillow K|Rap K|Hard808K|Boom808K|Noiz808K|Real909K|Wood909K|909HdAtK|ElephntK|Cattle K|Giant K|Door K|Punch K|MachineK|Broken K|BendUp K|HrdNoizK|Trip K|" +
  "Splat K|Scrach1K|Scrach2K|Hi-Q K|Space K|SynBassK|Elec K|TR808 K|TR909 K|Picolo1S|Pco1RimS|Picolo2S|Pco2RimS|Picolo3S|Pco3RimS|Medium1S|Med1RimS|Medium2S|Med2RimS|" +
  "Medium3S|Med3RimS|Medium4S|Med4RimS|Fat1 S|Fat1RimS|Fat2 S|Fat2RimS|AcusticS|AcusRimS|VintageS|VntgRimS|Maple1 S|Mpl1RimS|Jazz S|JazzRimS|Elec S|TR808 S|TR909 S|" +
  "Brush1 S|Brush2 S|BrshTmbS|MIDIBr1S|MIDIBr2S|Ballad S|Ring S|RingRimS|13\" S|13\" RimS|Rock S|RockRimS|TD7MpleS|TDMplRmS|R8MapleS|R8MplRmS|Funk S|FunkRimS|Bop S|" +
  "Bop RimS|Bronze S|BrnzRimS|Picolo4S|Pco4RimS|Picolo5S|Pco5RimS|Picolo6S|Pco6RimS|Medium5S|Med5RimS|Medium6S|Med6RimS|Medium7S|Med7RimS|Medium8S|Med8RimS|Fat3 S|" +
  "Fat3RimS|Fat4 S|Fat4RimS|Fat5 S|Fat5RimS|DynamicS|DynmcRmS|Roll S|Buzz S|NoSnareS|Dopin1 S|Dopin2 S|Reggae S|HrdNoizS|Cruddy S|Dance1 S|Dance2 S|Anvil S|House S|" +
  "HousDpnS|HipHop S|Real808S|Real909S|Chu-Hi S|Clap! S|R70Pwr S|Whack S|CrsStk 1|CrsStk 2|CrsStk 3|CrsStk 4|CrsStk 5|CrsStk 6|808Crstk|Fibre T1|Fibre T2|Fibre T3|" +
  "Fibre T4|Dry T1|Dry T2|Dry T3|Dry T4|NaturlT1|NaturlT2|NaturlT3|NaturlT4|StudioT1|StudioT2|StudioT3|StudioT4|Maple T1|Maple T2|Maple T3|Maple T4|Jazz T1|Jazz T2|" +
  "Jazz T3|Jazz T4|Buzz T1|Buzz T2|Buzz T3|Buzz T4|Slap T1|Slap T2|Slap T3|Slap T4|Rock T1|Rock T2|Rock T3|Rock T4|Room T1|Room T2|Room T3|Room T4|Big T1|Big T2|Big T3|" +
  "Big T4|Punch T1|Punch T2|Punch T3|Punch T4|Brsh1 T1|Brsh1 T2|Brsh1 T3|Brsh1 T4|Brsh2 T1|Brsh2 T2|Brsh2 T3|Brsh2 T4|Oak T1|Oak T2|Oak T3|Oak T4|VintgeT1|VintgeT2|" +
  "VintgeT3|VintgeT4|Dark T1|Dark T2|Dark T3|Dark T4|FusionT1|FusionT2|FusionT3|FusionT4|AttackT1|AttackT2|AttackT3|AttackT4|Hall T1|Hall T2|Hall T3|Hall T4|Birch T1|" +
  "Birch T2|Birch T3|Birch T4|Beech T1|Beech T2|Beech T3|Beech T4|Micro T1|Micro T2|Micro T3|Micro T4|Hand T1|Hand T2|Hand T3|Hand T4|Bend T1|Bend T2|Bend T3|Bend T4|" +
  "Bowl T1|Bowl T2|Bowl T3|Bowl T4|Dirty T1|Dirty T2|Dirty T3|Dirty T4|Space T1|Space T2|Space T3|Space T4|AnalogT1|AnalogT2|AnalogT3|AnalogT4|Noise T1|Noise T2|" +
  "Noise T3|Noise T4|Elec T1|Elec T2|Elec T3|Elec T4|TR808 T1|TR808 T2|TR808 T3|TR808 T4|TR909 T1|TR909 T2|TR909 T3|TR909 T4|Pure HH|BrightHH|Jazz HH|Thin HH|Pop HH|" +
  "Heavy HH|Dark HH|Light HH|12\" HH|13\" HH|14\" HH|15\" HH|HandC HH|Brush1HH|Brush2HH|SizzleHH|TambrnHH|MaracsHH|TR808 HH|TR909 HH|CR78 HH|Mtl808HH|Mtl909HH|Mtl78 HH|" +
  "Med16 Cr|Med18 Cr|Quik16Cr|Quik18Cr|Dark16Cr|Dark18Cr|Rock16Cr|Rock18Cr|Brsh1 Cr|Brsh2 Cr|SzlBr Cr|Swell Cr|Splsh 8\"|Splsh10\"|Splsh12\"|HdSpl 8\"|HdSpl10\"|DkSpl10\"|" +
  "China10\"|China12\"|China18\"|China20\"|SzlChina|SwlChina|PgyzBack|PgyCrsh1|PgyCrsh2|PgyCrsh3|PgyCrsh4|PgyCrsh5|PgyCrsh6|PgSplsh1|PgSplsh2|PhaseCym|Jazz Rd|Jazz RdB|" +
  "Jazz RdX|Pop Rd|Pop RdB|Pop RdX|Rock Rd|Rock RdB|Rock RdX|Lite Rd|Lite RdB|Lite RdX|Quick Rd|Brsh1 Rd|Brsh2 Rd|SzlBr Rd|Szl1 Rd|Szl1 RdB|Szl1 RdX|Szl2 Rd|Szl2 RdB|" +
  "Szl2 RdX|Szl3 Rd|Szl3 RdB|Szl3 RdX|Szl4 Rd|Pgy Rd1|Pgy Rd1B|Pgy Rd1X|Pgy Rd2|Pgy Rd2B|Pgy Rd2X|Cowbell1|Cowbell2|CowblDuo|Tambrn 1|Tambrn 2|Tambrn 3|CongaHMt|" +
  "CongaHOp|CongaHSl|CongaMMt|CongaMOp|CongaMSl|CongaLMt|CongaLOp|CongaLSl|BongoHMt|BongoHOp|BongoHSl|BongoLMt|BongoLOp|BongoLSl|Timbal1H|Timbal1L|Timbal2H|Timbal2L|" +
  "VibraSlp|Maracas|Shaker|Claves|CabasUp|CabasDwn|PandroMt|PandroOp|PandroSl|SurdoHMt|SurdoHOp|SurdoLMt|SurdoLOp|WhislLng|WhislSht|Agogo H|Agogo L|GiroLng1|GuiroSht|" +
  "GiroLng2|CuicaMt1|CuicaOpn|CuicaLow|CuicaMt2|ConcrtBD|Timpani|TmpHndMt|MuteTimp|Hand Cym|Castanet|TringlOp|TringlMt|WdBlockH|WdBlockL|Sleibell|TablaNa|TablaTin|" +
  "TablaTun|TablaTe|TablaTi|BayaGe|BayaKa|BayaGin|BayaSl|TlkinDrm|BellTree|BendGong|TinyGong|Gong|TemplBel|Taiko|Caxixi|Kalimba|SteelDrm|Glcknspl|Vibraphn|Marimba|" +
  "Xylophon|Tublrbel|Celesta|808Clap|808Cwbl1|808Cwbl2|808Marcs|808Clavs|808CongH|808CongM|808CongL|78 Cowbl|78 Guiro|78 Marcs|78 MBeat|78 Tmbrn|AirDrive|Burt|Biwa|" +
  "Boing1|RvsBoin1|Boing2|RvsBoin2|Bounce|CarDoor|CarHorn|Glass|Hammer|Hi-Q|MtlNoise|MtlPhase|Orch Hit|OnKey|Punch|TapeStop|RvsTStop|TechTamb|TechNoiz|AfStmp|Barrel|" +
  "ChinaDuo|Ou!|Ou! Up|Nope!|Snaps|Scrach 1|Scrach 2|Scrach 3|Scrach 4|Scrach 5|Gt Slide|RvsGtSld|GtScrach|RvsGtScr|BsSlide|RvsBSlid|WahGtDw1|WahGtUp1|WahGtDw2|WahGtUp2|" +
  "CutGtDwn|CutGtUp|Chord 1|Chord 2|Chord 3|BrsFall1|BrsFall2|BrsFall3|BrsFall4|TB Bass|SlapBass|SawWave|Click|Bucket|TrashCan|Hoo!|ElecBird|Gun Shot|Mystery|Monster|" +
  "KnockDwn|TimeTrip|RvsKick1|RvsKick2|RvsSnr 1|RvsSnr 2|RvsAnvil|RvsTom|RvsCrash|RvsChina|RvsBelTr|Rvs Hi-Q|RvsMFaze|RvsAirDr|Count 1|Count 2|Count 3|Count 4|Count 5|" +
  "Count 6|Count 7|Count 8|Count 9|Count 10|Count 11|Count 12|Count 13|CountAnd|Count E|Count A|Count Ti|Count Ta"
).split('|');
/** [label, its first instrument, from 0] */
export const GROUPS = [['V-KICK', 0], ['ELEC KICK', 80], ['TR808 KICK', 81], ['TR909 KICK', 82], ['V-SNARE', 83], ['ELEC SNARE', 109], ['TR808 SNARE', 110], ['TR909 SNARE', 111], ['SNARE', 112], ['V-TOM', 183], ['ELEC TOM', 303], ['TR808 TOM', 307], ['TR909 TOM', 311], ['HI-HAT', 315], ['CRASH', 339], ['RIDE', 373], ['PERCUSSION', 405], ['OTHER', 503]];
export const PATTERNS = (
  "Drums|SlowR|Sfl'R|FunkyHR|SpeedHR|8bt'R|16bt'R|16bt'Bld|C'Rock|Blues|Swing|BigBand|JzWaltz|UKacid|GngRap|T Groove|Funky|JazzFunk|S.Soul|PopShfl|Fusion|TechFsn|" +
  "Fsn in 5|N.J.S.|House|HipHop|Techno|Jungle|Latin|Bossa|Songo|Samba|Salsa|Reggae|Ska|PercLoop|JzIntro|JzFnkBrk|RockBrk|FunkyBrk|PercFill|DrumFill|Kickin16|BrsSect|" +
  "FunkHit|PianoRun|Chord|BassLine|PercTap|SfxTap"
).split('|');
