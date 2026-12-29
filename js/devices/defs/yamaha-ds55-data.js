// Yamaha DS55: names of the preset voices (manual p. 6-7), the eight instruments of the Multi-Instrument mode and the settings, from the MIDI
// Data Format of its manual (Add-1 to Add-5). Used by yamaha-ds55.js.
import { MULTI as YS_MULTI, PART_SIZE, PARTS, noteName } from './yamaha-ys200-params.js';

const list = (s) => s.split('|');
export const PRESETS = [
  list('Elegant|SoftBrass|WideString|Cosmic|LargePipes|SynString 1|FolkGuitar|Piano 1|E. Piano 1|DistGuitar|SoftString|SynString 2|RichString|SynBrass 1|SynBrass 2|SynBrass 3|BrethBrass|SoftEns.|WarmEns.|OrchesEns.|Sunbeam|Shimmer 1|SoftCloud|Bamarimba|Sandarimba|FloatChime|Daybreak|5th|SandBell|Suspense|Fog|HuskyVoice|Swirlies|HuskyChoir|PluckBrass|AngelChoir|FluteVoice|SmallPipes|E.Organ 1|E.Organ 2|Piano 2|E.Piano 2|WireBrass|EasyClav|FunkyClav|Harpsichrd|Vibe|Celeste|TubeBell|MusicBox|Guitar 1|Guitar 2|E.Guitar|Harp|Koto|Marimba|Violin 1|Cello 1|CelloEns.|UpriteBass|E.Bass 1|E.Bass 2|SynBass 1|SynBass 2|SynBass 3|SynBass 4|Bass|NasalLead|SolidLead|ClariLead|Trumpet 1|TightBrass|Trombone 1|Horn 1|Horn 2|Sax 1|Sax 2|Oboe|Clarinet|Flute|Recorder|Harmonica|Whistle|Castanet|Triangle|BellTree|Referee|SteelDrum 1|SteelDrum 2|GuiRoach|Zap!|Shwhap!|Poundwood|OilDrum|SynSnare 1|DragonHit|DuneHit|Warp|ModernTele|Encore'),
  list('MultiMoon|BrassEns.|SynBrass 4|SynBrass 5|SynBrass 8|Brass 1|Brass 2|Brass 3|Strings 1|Strings 2|Violin 2|Cello 2|Pizzicato|TremString|SynString 4|SynString 5|SynEns. 1|SynEns. 2|SynVoice|DigitalVox|Aqua|MusicSaw|DolbyDream|DigiEns.|MetalTwang|Shimmer 2|SandTube|SpaceEcho|DigitalPop|Upright|Grand PF|HonkyTonk|ToyPiano|Rose|WirePiano|NasalClav|E.Organ 3|E.Organ 4|E.Organ 5|Accordion|LeadGuitar|FuzzGuitar|MuteGuitar|Banjo|E.Sitar|Shamisen|SoftHarp|E.Bass 3|SynBass 5|SynBass 6|FletlessB.|BrassLead|FatLead|SaxLead|RaspLead|ToughLead|AnasynLead|Wow|ProfetStab|TootyFloot|Trumpet 2|Trombone 2|Flugelhorn|MuteTrumpet|PanFlute|Bassoon|Calliope|WoodEns. 1|WoodEns. 2|Piccolo|Glocken|Xylophone|Gong|CowBell|AgogoBell|WoodBlock|Bongo|HandDrum|Cuica|SteelDrum 3|BassDrum|Snare|Cymbal|Slap|Timpani|Tom|SynTom|Tompany|Kick & HH|SynSnare 2|SynPerc. 1|SynPerc. 2|SpaceBell|Bell|GameSound1|GameSound2|Alarm|Thunder|WhiteNoise|ClashClap'),
];
export const USER_BANK = 2;
export const BANKS = [[0, 'Preset A'], [1, 'Preset B'], [USER_BANK, 'User']];
const two = (n) => String(n).padStart(2, '0'), opts = (l) => l.map((t, i) => [i, t]);
export const voiceOptions = (bank, ctx) => Array.from({ length: 100 }, (_, v) => {
  const name = PRESETS[bank]?.[v] ?? ctx?.names?.voice?.get?.(`${bank}:${v}`);
  return [v, `${'ABU'[bank] ?? '?'}${two(v)}${name ? ` ${String(name).trim()}` : ''}`];
});

// ------------------------------------------------------------------ the eight instruments: the YS200's bytes with the DS55's words and banks
const WORDS = {
  bank: () => ({ options: BANKS, help: 'The manual gives the banks as 0 to 2 only: 0 = A, 1 = B, 2 = U is the order of its panel.' }),
  voice: (b) => ({ options: voiceOptions(-1), dynamic: (d, ctx) => ({ options: voiceOptions(d[b + 1], ctx) }), help: 'User names show once read (Voice page, Read names).' }),
  notes: () => ({ help: 'How many of the 8 notes the instrument gets: no more than the others leave. 0: it is off.' }),
  pan: () => ({ options: opts(['off', 'left', 'right', 'center']) }),
  shift: () => ({ help: 'In semitones.' }),
  lfo: () => ({ label: 'LFO select', options: opts(['off', '1st Inst', '2nd Inst', 'vib']) }),
};
export const MULTI = YS_MULTI.map((p) => {
  const i = Math.floor(p.offset / PART_SIZE), word = WORDS[p.key.replace(/^p\d_/, '')];
  return { ...p, group: `Instrument ${i + 1}`, ...(word ? word(i * PART_SIZE) : {}) };
});
export { PART_SIZE, PARTS, noteName };

// ------------------------------------------------------------------ settings: tune and setup, then what the Auto Performance holds (it can only be read)
export const SETUP_SIZE = 6, AUTO_SIZE = 21, SYSTEM_SIZE = SETUP_SIZE + AUTO_SIZE;
const CH = Array.from({ length: 16 }, (_, c) => [c, String(c + 1)]), KEYS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const auto = (o, key, label, extra = {}) => ({ key, label, offset: SETUP_SIZE + o, min: 0, max: 127, group: 'Auto Performance', readOnly: true, ...extra });
const OFFON = opts(['off', 'on']);
export const SYSTEM = [
  { key: 'tune', label: 'Tune', offset: 0, min: 0, max: 127, group: 'Play', format: (v) => `${v > 64 ? '+' : ''}${v - 64}` },
  { key: 'receive', label: 'Receive channel', offset: 1, min: 0, max: 16, group: 'MIDI', options: [...CH, [16, 'omni']], help: 'Also the channel of this editor\'s messages: set the MIDI channel on the Connect page to the same.' },
  { key: 'transmit', label: 'Transmit channel', offset: 2, min: 0, max: 15, group: 'MIDI', options: CH },
  { key: 'midi', label: 'MIDI switch', offset: 4, min: 0, max: 1, group: 'MIDI', options: OFFON, help: 'Off: the DS55 no longer hears the editor. Only its MIDI CH button brings it back.' },
  { key: 'excl', label: 'Exclusive', offset: 5, min: 0, max: 1, group: 'MIDI', options: OFFON, help: 'Off: the DS55 no longer hears the editor. Only its MIDI CH button brings it back.' },
  { key: 'protect', label: 'Memory protect', offset: 3, min: 0, max: 1, group: 'Memory', options: OFFON, help: 'Store switches it off.' },
  auto(0, 'seqtype', 'Type', { max: 2 }),
  auto(1, 'ptnhi', 'Pattern number, high', { max: 1, hidden: true }),
  auto(2, 'ptn', 'Pattern', { dynamic: (d) => ({ options: Array.from({ length: 128 }, (_, v) => [v, String(d[SETUP_SIZE + 1] * 128 + v)]) }) }),
  auto(3, 'tempohi', 'Tempo, high', { max: 1, hidden: true }),
  auto(4, 'tempo', 'Tempo', { dynamic: (d) => ({ options: Array.from({ length: 128 }, (_, v) => [v, String(d[SETUP_SIZE + 3] * 128 + v)]) }) }),
  ...Array.from({ length: 8 }, (_, i) => auto(5 + i, `ptnname${i + 1}`, `Pattern name ${i + 1}`, { hidden: true })),
  ...Array.from({ length: 7 }, (_, i) => auto(13 + i, `shift${i + 1}`, `Key shift ch ${i + 1}`, { max: 1, options: OFFON })),
  auto(20, 'origkey', 'Original key', { max: 11, options: opts(KEYS) }),
];
