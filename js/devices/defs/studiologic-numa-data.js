// Studiologic Numa Compact 2x / 2: the sounds of OS 2.0.1 and the controller names as the units show them (from their own programs:
// docs/devices/studiologic-numa-compact-2.md). The SE keeps its sound list in its memory only, so it is read from the unit.

/** The sound groups of the unit, by number. */
export const FAMILIES = ['', 'Acoustic pianos', 'Electric pianos', 'Keyboards', 'Bass and guitar', 'Organs', 'Synths', 'Orchestra', 'Other'];

/** Runs of sounds: [group and kind, 'name@bank.program|...'] (no bank: 0). Kind 0: cutoff and resonance; 1: organ drawbars; 2: synth sliders. */
const X2 = [
  ['10', 'Concert@0|Stage@1.0|Vintage@2.0|Studio@3.0|Rock@1|Upright@3|E-Grand1@2|E-Grand2@1.2'],
  ['20', 'EP-Mark I@4|Wurlix@1.4|E-Pno1@5|E.Pno2@1.5|DxFm1@2.5|DxFm2@3.5|DxFm3@4.5|DxFm4@5.5'],
  ['30', 'Clavi@7|Harpsi@6|Vibes@11|Marimba@12|FunKlav@1.7|Cembalo@1.6|ReedOrg@20|GloKeys@9'],
  ['40', 'Ac-Bass@32|El-Bass@33|Slap@36|Plucked@34|Ny-Guitar@24|El-Guitar@27|Ac-Guitar@25|Jz-Guitar@26|2 Guitars@1.24|12 Strings@1.25|BassRide1@1.32|BassRide2@2.33'],
  ['51', 'JazzOrg1@17|JazzOrg2@1.17|DrawbVib@16|AllDrawb@1.16|888-Pure@18|888-Scan@1.18|MildSet@2.16|PopSet@6.16|AllEven@2.18|VintSet@3.18|FullSwell@3.17|FullGreat@7.16'],
  ['50', 'VintOrg1@4.16|VintOrg2@5.16|PipeOrg1@1.19|PipeOrg2@19'],
  ['62', 'SynthPad@89|SynHouse@8.7|SweetSaw@2.7|WowPad@95|Soloist@4.7|Funky@5.7|SynBass1@6.7|SynBass2@7.7|JumpSaw@81|SynBrass@63|SquareMix@80|Cluster@11.86|BigDance@96|Monster@97|FmVibe@98|SledgeMix@99|Sawtooth@1.81|Square@1.80|Triangle@1.89|Pulse@3.7'],
  ['70', 'Strings1@49|Strings2@50|Horns@60|Brass@61|Baroque@2.49|BigBand@1.61|BrassFall@2.61|SaxBand@1.66|TenorSax@66|JazzFlute@73|Trumpet@56|Oboe@68'],
  ['80', 'Cassotto@23|Accordion@21|Musette@1.21|Harmonica@22|ChoirAh@52|ChoirOh@53|ChoirUh@1.53|ChoirSint@54|Bouzouki@1.104|Kanoun@1.107|Oud@1.105|Cawala@1.75|Mizmar@1.111|Nai@1.72|StndKit@14.5|WorldKit@15.5'],
];
const N2 = [
  ['10', 'Concert@0|Stage@1.0|Vintage@2.0|Studio@3.0|Rock@1|Upright@3|E-Grand1@2|E-Grand2@1.2'],
  ['20', 'EP-Mark I@4|Wurlix@1.4|E-Pno1@5|E.Pno2@1.5|DxFm1@2.5|DxFm2@3.5|DxFm3@4.5|DxFm4@5.5'],
  ['30', 'Clavi@7|Harpsi@6|Vibes@11|Marimba@12|FunKlav@1.7|Cembalo@1.6|ReedOrg@20|GloKeys@9'],
  ['40', 'Ac-Bass@32|El-Bass@33|Slap@36|Plucked@34|Ny-Guitar@24|El-Guitar@27|Ac-Guitar@25|Jz-Guitar@26|2 Guitars@1.24|12 Strings@1.25|BassRide1@1.32|BassRide2@2.33'],
  ['50', 'JazzOrg1@17|JazzOrg2@1.17|DrawbVib@16|AllDrawb@1.16|888-Pure@18|888-Scan@1.18|MildSet@2.16|AllEven@3.16|V-Org@4.16|F-Org@5.16|Pipe1@1.19|Pipe2@19'],
  ['60', 'SynthPad@89|SynHouse@8.7|SweetSaw@2.7|WowPad@95|Soloist@4.7|Funky@5.7|SynBass1@6.7|SynBass2@7.7|Jump@81|SynBrass@63|Square@80|Cluster@11.86'],
  ['70', 'Strings1@49|Strings2@50|Horns@60|Brass@61|Baroque@2.49|BigBand@1.61|BrassFall@2.61|SaxBand@1.66|TenorSax@66|JazzFlute@73|Trumpet@56|Oboe@68'],
  ['80', 'Cassotto@23|Accordion@21|Musette@1.21|Harmonica@22|ChoirAh@52|ChoirOh@53|ChoirUh@1.53|ChoirSint@54|Bouzouki@1.104|Kanoun@1.107|Oud@1.105|Cawala@1.75|Mizmar@1.111|Nai@1.72|StndKit@14.5|WorldKit@15.5'],
];
const list = (runs) => runs.flatMap(([k, names]) => names.split('|').map((t) => { const [name, at] = t.split('@'), [program, bank = 0] = at.split('.').reverse().map(Number); return { name, family: Number(k[0]), engine: Number(k[1]), bank, program }; })).map((s, number) => ({ ...s, number }));
export const SOUNDS = { '2x': list(X2), 2: list(N2) };

/** The controllers 0 to 119 as the unit shows them. */
const RUN = 'BankSel ModWhl Breath Undef FootCtrl PortTime DataEnt Volume Balance Undef Pan Express Effect1 Effect2 Undef Undef GenPrp1 GenPrp2 GenPrp3 GenPrp4'.split(' '), none = (n) => Array(n).fill('Undef');
export const CC = [...RUN, ...none(12), ...RUN, ...none(12), ...'Damper PortOn Sosten SoftPed Legato Hold2'.split(' '), ...Array.from({ length: 10 }, (_, i) => `SndCtrl${i + 1}`),
  ...'GenPrp5 GenPrp6 GenPrp7 GenPrp8 PortCtrl'.split(' '), ...none(6), ...Array.from({ length: 5 }, (_, i) => `Effect${i + 1}`), ...'DataInc DataDec NRPN_L NRPN_M RPN_L RPN_M'.split(' '), ...none(18)];
