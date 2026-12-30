// E-mu Proteus/3 "World" and 3 XR (1991). The family module does the work (emu-proteus-common.js). No program and no manual of the /3 is here: the
// messages and parameters are those of the Proteus/1 and /2, whose programs were read; the /3 is sound bank 4 with 192 instruments. Their names come
// from the unit when it connects. docs/devices/emu-proteus3.md.
import * as FW from './emu-proteus-fw.js';
import { proteusDevice } from './emu-proteus-common.js';
import { layoutFor } from './emu-proteus-params.js';

const BANK = 4, INSTRUMENTS = { [BANK]: Array.from({ length: 192 }, (_, i) => `Sound ${i + 1}`) };
// the names a new unit shows
const PRESETS = [
  "Troubadour", "Accordion", "Desert Dawn", "Blue Grass", "Spirit Catch", "Ney Flute", "Koto", "East Indian", "Percussion 1", "Waterphone", "Irish Harp", "Shofars",
  "Psaltery", "Fragrant Tar", "Didjeridu 1", "Pan Flute", "Dulcimer", "Bagpipe", "Percussion 2", "Hanoi Drone", "Nylon Guitar", "Mizmars", "Back In Bowl", "Lotus Land",
  "AmbiJewsHrp", "Shenai", "Oud", "Harmonium", "Bata Drums", "DeepSea Life", "Pizzicatos", "ModHarmonica", "Temple Gong", "Mod Sitars", "Mbira", "Shakuhachi",
  "Cimbalom", "Hybrid Winds", "Baya Suwuk", "Peter's Pad", "Harp Tones", "ParisMusette", "Nu Age", "Shamisen", "Syn Kalimba", "Ocarina Solo", "Tamburas", "Dulcet Bow",
  "Udu Tones", "Jade Spring", "Hybrid Pluck", "Fsw--Bagpipe", "Sake Bell", "Celtic Split", "Brite Bonang", "Suling", "Pizz Bass", "Psaltines", "Pitchin'Perc", "Mizmarized",
  "Santur", "Fifths Ney", "Ethnocentric", "Shinto", "Dream I", "Flautissimo", "Er-Hu", "Miya Daiko", "So Dark", "Breathing", "Reso Bass", "Europa I",
  "Dream II", "Whambambu", "Forboding", "Tabla Tarang", "Elec. Piano", "Eurostructur", "Spanish Ney", "Whistling", "Star of Siam", "Basov Chorus", "Analogue I", "Silk & Spice",
  "Disembodied", "Saronkembe", "Yesir Rebab", "Sukiyaki", "Bali Bells", "Stereo Shake", "Arctic Vista", "Heralds", "Bender Bells", "Brook Babble", "Flautaland", "On Land",
  "Air Gamelan", "Clarinet", "Krafter Bass", "Resokeys", "Uduhachi", "Brass Pad", "Requiem", "MetalCutter", "Orgone", "Dream III", "Bass Mbira", "Heavy Tibet",
  "Bali Reeds", "Asiatic Dron", "Deep Synth", "Xanax", "Rubber Band", "Afro Mallets", "Europa II", "Fried Eggs", "New Jerusalm", "AutomanEmpir", "Sandrum", "Ice Bella",
  "Good Breath", "Sundareem", "Balafon", "Groan Droan", "Vodun Drums", "Bass", "Jungle Book", "Balithang", "Stereo Harp", "ChanterPipes", "The Temple", "Herbal Ney",
  "SpiriSprite", "SpiriSprite-", "PunchOcarina", "Vast Sea", "Stereo Steel", "Trombone", "Trumpet", "French Horn", "Stereo Bata", "Chiff Flute", "Akhmirs Tent", "Big Theme",
  "Raga", "ReverseDrums", "Ersatz Ahs", "World Drums", "Stereo Siku", "Likembeleo", "Electro Tine", "Repique", "Lhasa", "FluteTrnsfrm", "Harpluck 5th", "Netherworld",
  "Nylon Pad", "Big Noise", "Tarmon Down", "RhythmFlutes", "Titse Drum", "Didjeridu 2", "Juicy Slap", "Gongs", "GamelanFlute", "Plexi Delay", "Air Guitar", "Ben Hur",
  "Spacethang", "Timpani", "ShakuWhistle", "Ravoozle", "Syndrums", "Camelot", "Chimes", "Banjo", "Gorgon", "Juicy Pizz", "Udu Grande", "Drum Stacks",
  "Dali Drone", "GonggnoG Mod", "Lotus Moon", "Neydashofar", "Catch Rhythm", "Berimbau", "Log Shaker", "PennyWhistle", "Gamelan", "Panned Perc", "Zendo", "default",
];
export default proteusDevice({
  id: 'emu-proteus3', name: 'Proteus/3', product: 0x04, words: 128, chorus: 15, lists: { ...FW, SOLO: ['Off', 'On'] }, names: INSTRUMENTS, layout: layoutFor(192, INSTRUMENTS, [BANK]), fill: () => {},
  presets: PRESETS, fallback: FW.DEFAULT_2.map((v, i) => (i === 41 ? 0 : v)), saw: '', square: '', kits: [], plain: {}, version: '100', fromDocs: true,
  doc: 'Instrument names are read from the unit.', proof: 'Built from the programs of the Proteus/1 and /2; not checked on a Proteus/3.',
});
