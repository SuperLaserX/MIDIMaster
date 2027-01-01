// Roland Atelier AT-20R and AT-30R (roland-at20r.js): voices and tones from their MIDI Implementation (1 February 1999), taken by script from its text.
// Kinds of the voices as in roland-at90sl-data.js. docs/devices/roland-at20r.md.
import { DRUMS_13, gs, listed, SHARED } from './roland-kr375-data.js';

/** Keyboard voices of the AT-30R: name, voice number, bank select MSB, 1: not in the AT-20R. */
export const VOICES = {
  "Organ": [["Full Organ1",0,0],["Full Organ2",2,0],["Full Organ3",4,0],["Full Organ4",1,0],["Full Organ5",3,0],["Full Organ6",5,0],["Full Organ7",32,0,1],["Jazz Organ1",6,0],["Jazz Organ2",8,0],["Jazz Organ3",10,0],["Jazz Organ4",7,0],["Jazz Organ5",9,0],["Jazz Organ6",11,0],["Rock Organ1",12,0],["Rock Organ2",13,0],["Lower Organ1",14,0],["Lower Organ2",16,0],["Lower Organ3",18,0],["Lower Organ4",15,0],["Lower Organ5",17,0],["Lower Organ6",19,0],["Pipe Organ1",20,0],["Pipe Organ2",22,0],["Pipe Organ3",24,0],["Pipe Organ4",21,0],["Pipe Organ5",23,0],["Pipe Organ6",25,0],["Pipe Organ7",33,0],["Diapason8'",20,2],["FluteCeleste",20,1,1],["Theater Or.1",26,0],["Theater Or.2",28,0],["Theater Or.3",30,0],["Theater Or.4",27,0],["Theater Or.5",29,0],["Theater Or.6",31,0],["Theater Or.7",34,0,1],["Synth. Org.1",35,0],["Synth. Org.2",36,0],["Pop. Organ1",37,0,1],["Pop. Organ2",38,0,1],["Pop. Organ3",39,0,1],["Org. Attack1",74,0,1],["Org. Attack2",75,0,1],["Org. Attack3",76,0,1],["Org. Attack4",77,0,1],["Org. Click",78,0,1]],
  "Strings": [["Strings1",40,0],["Strings2",41,0],["Slow Str.1",42,0],["Slow Str.2",43,0,1],["Synth. Str.1",44,0],["Synth. Str.2",45,0],["Synth. Str.3",53,0,1],["Violin",92,0],["Viola",102,0],["Cello",93,0],["Pizzicato",55,0]],
  "Lead/Pad": [["Synth. Pad1",46,0],["Synth. Pad2",47,0],["Accordion",72,0],["Bandoneon",85,0,1],["Harmonica",73,0],["Synth. Lead1",109,0],["Synth. Lead2",110,0],["Synth. Lead3",111,0,1],["Synth. Lead4",112,0,1],["Synth. Lead5",113,0,1]],
  "Human Voice": [["Jazz Scat",49,1],["Pop Voice",49,0],["Jazz Doo",49,2],["Jazz Doot",49,3],["Jazz Dat",49,4],["Jazz Bap",49,5],["JazzDowfall",49,6],["Choir",48,0],["Gregorian",48,1,1],["Synth. Choir",50,0,1],["Synth. Voice",51,0,1],["Space Voice",52,0,1]],
  "Piano": [["Grand Piano",56,2],["Piano1",56,0,1],["Piano2",79,0,1],["Piano3",56,1,1],["Honky-tonk",57,0],["Honky-tonk2",57,1,1],["E.Piano1",58,0],["E.Piano2",59,0],["E.Piano3",58,1,1],["E.Piano4",59,1,1],["Harpsichord",66,0],["Clavi.",80,0]],
  "Guitar": [["Nylon-str.Gt",60,0],["Nylon Gt 2",60,1,1],["Steel-str.Gt",61,0],["Jazz Guitar",62,0],["Clean Guitar",62,1,1],["JC E.Guitar",62,2,1],["Overdrive Gt",63,0],["Hawaiian Gt.",86,0],["Banjo",71,0],["Mandolin",70,0,1],["Koto",67,1,1],["Taisho Koto",67,2,1],["Shamisen",67,3,1],["Harp",67,0],["Sitar",90,0]],
  "Percussion": [["Organ Harp",87,0,1],["Vibraphone",68,0],["Glockenspiel",82,0],["Celesta",81,0],["Marimba",69,0],["Xylophone",83,0],["Tubular-bell",84,0],["Steel Drums",91,0],["Timpani",126,1,1],["Perc. Set1",126,0,1],["Perc. Set2",127,0,1]],
  "Brass/Sax": [["Tp. Section",64,0],["Fr.Horn Sect",88,0],["Sax.Section",65,0],["Synth. Brass",89,0],["Trumpet",94,0],["Mute Trumpet",95,0],["Trombone",104,0],["Flugel Horn",103,0],["Soprano Sax",105,0],["Alto Sax",96,0],["Tenor Sax",97,0]],
  "Woodwinds": [["Flute",98,0],["Synth. Flute",54,0,1],["Pan Flute",99,0],["Oboe",100,0],["Bassoon",106,0],["Clarinet",101,0],["Shakuhachi",107,0],["HumanWhistle",108,0,1]],
  "Bass": [["Organ Bass1",114,0],["Organ Bass2",115,0],["Pipe Org. Bs",116,0],["String Bass",117,0],["Bass+Cymbal",125,0],["Contrabass1",120,0],["Contrabass2",121,0,1],["E.Bass1",118,0],["E.Bass2",119,0],["Tuba",122,0],["Synth. Bass1",123,0],["Synth. Bass2",124,0,1],["Voice Thum",124,1]],
};
/** Drum sets of the Lower keyboard: name, set number, bank select LSB. */
export const DRUM_SETS = [['STANDARD', 0, 0], ['STANDARD 2', 0, 64], ['ROOM', 8, 0], ['ROOM 2', 8, 64], ['POWER', 16, 0], ['ELECTRONIC', 24, 0], ['TR-808', 25, 0], ['DANCE', 25, 64], ['JAZZ', 32, 0], ['BRUSH', 40, 0], ['BRUSH 2', 40, 64], ['ORCHESTRA', 48, 0], ['SOUND EFFECT', 56, 0]];

/** The GS sound source: the lists of the KR-375 without LACKS and without its list 72, and with OWN. */
export const TONES = gs({ '5/0': 'GS E.Piano1', '11/0': 'GS Music Box' });
const LACKS = new Set(['0/8/64', '0/16/64', '6/0/64', '6/8/64', '11/0/64', '12/8/64', '48/0/64', '49/0/64', '19/8/65']);
const OWN = [[64, "1 Grand Piano 1/2 Piano 2/11 Music Box/25 |8:Gut Guitar/26 |16:Mandolin/35 Picked Bs./41 Violin/43 Cello/54 Jazz Scat"], [65, "17 |8:Full Organ 2|16:Full Organ 3|32:Full Organ 4/25 Gut Guitar/26 |8:Nylon+Steel/54 Doos Voice/81 CC Solo 2"], [66, "6 |16:Hard E.Piano/54 Thum Voice"], [67, "54 Doot Accent"], [68, "54 Dat Accent"], [69, "54 Bop Accent"], [70, "54 Doos & Doot"], [71, "54 Dat & Bop"]];
export const AT_ALL = [...listed(TONES, [...SHARED.filter(([lsb]) => lsb !== 72), ...OWN]).filter(([pc, msb, lsb]) => !LACKS.has(`${pc}/${msb}/${lsb}`)), ...DRUMS_13()];
