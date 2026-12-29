// Yamaha DSR-1000: names from its manual and the tables its program calculates a voice's sound with (made by
// re/yamaha/dsr1000/gen_data.mjs). The panel's settings of a voice are steps from the preset it was made from: BASE holds what is
// needed for that of presets 40-99 (which the unit never sends over MIDI), not the presets. docs/devices/yamaha-dsr1000.md.
import { fromBase64 } from '../../core/mainlib/format.js';

export const PRESETS = [
  'Elec. Piano 1', 'Elec. Piano 2', 'Elec. Piano 3', 'Piano 1', 'Piano 2', 'Harpsichord', 'Vibes', 'Marimba', 'Glocken.', 'Clavi.',
  'Music Box', 'Horn', 'Trumpet', 'Flute', 'Sax', 'Oboe', 'Tuba', 'Violin', 'Low Strings', 'Strings',
  'Male Voice', 'Acou. Guitar 1', 'Acou. Guitar 2', 'Elec. Guitar', 'Rock Guitar', 'Koto', 'Harp', 'Harmonica', 'Accordion', 'Jazz Organ',
  'Blues Organ', 'Pipe Organ', 'Upright Bass', 'Mono Bass', 'Fretless Bass', 'Elec. Bass 1', 'Elec. Bass 2', 'Synth Bass 1', 'Synth Bass 2', 'Tubular Bells',
  'Mono Synth', 'Synth Clavi.', 'Synth Brass 1', 'Synth Brass 2', 'Otherworld', 'Solar Synth', 'Lunar Synth', 'Piano Bell', 'Ice Block', 'Mars',
  'Alien', 'Hand Drums', 'Synth Drums', 'Crash', 'Hand Bells', 'Triangle', 'Whistle', 'Star Drop', 'Guaah!', 'Take Off',
];
/** The voices 00-39 a new unit has, and a hash of each: a voice read from a unit is named when it is still one of them. */
export const FACTORY = [
  'Bright E. Piano', 'Classical Brass', 'Soft Guitar', 'Slow Wow', 'Elec. Bass', 'Old Organ', 'Synth Bells', 'Bassoon', 'Oriental Lute', 'Easy Synth',
  'Synth Choir', 'Vibraphone', 'Gongs', 'Reed Organ', 'Cosmic', 'Slow Attack', 'Clarinet', 'Space Trip', 'Space Chipmunk', 'Classical Ens.',
  'Glass Organ', 'Bright Koto', 'Storm Wind', 'Upright Piano', 'Synth Vox', 'Brass Ensemble', 'Bright Trumpet', 'Sitar', 'Formant', 'Water Drop',
  'Elec. Bell', 'Clay Bell', 'Fuzz Bass', 'Steel Drums', 'Heavy Metal', 'Female Chorus', 'Synth Flute', 'Echo Drums', 'Space Trip II', 'Inharmony',
];
export const FACTORY_HASH = ["9ect10cure88","fp3hd1ooz0mt","nz67atfkwvjx","5m9x8ekcmluc","1sulm1cz35fg8","db5cv6rlqy20","1q5lpwpuoclo","481q8tnzqqgd","gsq7273zic6b","1rnsns7118inqf","18l54q51g3j35n","1vd2nobomug8h","yo4ec3m201wz","17jzbt1lqw4qr","lelrxx1k7aoev","ckr0852crtsl","k3ro6ycnir6a","se601aly5r5u","108ulia1she8os","oeazorw0sih3","1e85gbzjyw7m7","1et7dx51ykxwed","1dgqa0x1a4l5tr","11ttrvvdxeu2b","uzv7pv9b3gwj","10e1egv30lkwz","1w2ozin1snpper","3p8qom1kbrg44","1u7yzdnwl3ac1","1w7evkh1c2la7h","11fkgl712r2gvn","pny6cdxcddix","ruzhiv84qu6j","1vvokhdzsp9xr","tygls71porakj","1rccqvagjn4x","1yxdmcy79e4e6","wi10na12upjmy","1nwm1yfv0c2fz","xelkyf1hin579"];
export const RHYTHMS = ['8 Beat 1', '8 Beat 2', '8 Beat 3', '8 Beat 4', '16 Beat 1', '16 Beat 2', '16 Beat 3', '16 Beat 4', 'Bossanova', 'Samba', 'Salsa', 'Reggae', 'Shuffle', 'Swing', 'Jazz Waltz', 'Waltz'];
/** SPECTRUM: 45 tables of 8 steps: per operator the Multiple (high 4 bits) and the Fine (low 4). */
export const SPECTRUM = fromBase64(
  'EBAQECAgEBAwECAQYBAQEJAQEBDAEBAQwBAwENAQQBAQEBAQIBAwEDAQMBBQEFAQgBAwEKAQMBDAEDAQ8BAwEAAQABAAEDAQABBgEAAQgBAAEMAQUBDAEIAQzBDAEMwQEBAQECAgIBAgUBAQQGAQEE'
  + 'CAIBBwQCAgcHAgIPBwICAAABAQMAAAECAAMBAgAEAQIABwEHAAUBBwAHAQcACwEAAAEAAgABAQMAAgEEAAMBBgAAAQcABgEJAAgBDAAKAQAAAAAAAgAAAAACAAABAwAAAAUAAQUAAAEHAAADCQAABg'
  + 'EBAQYCAQEGAwEBBgMCAQYEAgEGBAcBBgIHAgYCBwYBAQEBAgEBAQMBAQEEAQEBBIIHAQaCCQELIgkBDyIJAQQEAfQGBAH0CAQB9AkEAfQLBAH0DgQB9A8EAfQPBAH4AwEBAAMBgQAEgYGABIKHAAYE'
  + 'DAAGBgwABgkGAAwMCgABAQMxAQEFMQECCDECAggxAgUIMQMICDEDOAgxBoooMQExAgEBMQQBAzEFAQMyBQEFMwgBBTQIAQU1CAENNgwBBgAAAgYAAQIDAQICAwICAgMCBAIDAgYCCAMIAggEBQICAQ'
  + 'ECAgEBAwoBAQMCAQQDCgEFAwoCAwMKAgcDCgEPBAAQAQAAEAIAARACgAERAoAC0QQAAtGEAALShAAH0oYAAQIJcQEICXEBDAlxAgIGAQIHBgEDDAYBCAIGAwsEDwEBAQEKgQECCoEBAwqBAQQKgQEF'
  + 'CoIAAgACAgIGAgECDKAAAQEAAAMBAQAFAQIACAEAAQgBAwEAAQgBAAEDhABBAAMBAwAEAQQDBAEABAQBAAUEAQAFAgIABgIDAAgEAwABAQEBAQMBAQEEAQACBAEAAwQBAAQEAQAGBAEADAQCAASPD/'
  + 'SFDw/0hs8P9IkPD/SPDw/0jw8P8k8PD/EvDw//kADwAAAA8QAAAfAAAgHwAAYB8AAMAfAAAAIBMAIADw8AEDIREBEzERATMxEREzMREhMzERUTMxEVFDMRFhYzERABAwAAAQNAAAMDQAEDBAACBAQA'
  + 'AgUEAAUGBAAFKQQAAAEFAAADBQAABAAAAQMFAAIBBAADBAUAAwAFAgQFBQACAQEBAgECAQMBAwEDAQUBCQEDAQoBBQEKAwUBDAQIAQEEAQEBBQEBAgUBAQMHAQEECgEBBgoBAQYKAgEMCgIBAAIAAA'
  + 'ADAAAABAAAAQUAAAEIAAACCgAABAsAAAcPCgAMAgEBDAECAQ8BAwEPAgMBDwIFAQ8EBQEPBgcBDwoJAQAAAcACAAHAAwABwAQAAcACAQHABAIHAAUDBwAPAwcAAQEBAQEBAwECAQIBAgICAQIFAwEE'
  + 'BAEBAQAGAgYABAIBAQEBAQMBAQIDAQEDBAEBBAQBAQQIAQEICAIBCA8CAgERIAABBQD19QYPDwwBAQAKBQgDgTIzQwAP/QSCAyECDAEDAQwCAwEMAggBDAMDAQwECAEMBQwBDAYMAQwKDAEAAQIBAQ'
  + 'EBAQEBAwEBAgMCAgEEAQIBAQECAQMDBAMDAwEBAQEBAgEBAQEGAQwBAQIFBAEDCAEMwQgKDMEHAQzIBQECAQUBBAEFAQYBBQIEAQUDBgEFBQgBBQYMAQUIDwEAAQIBAAEMAQACAQEAAg0BAAMBAQAE'
  + 'AQEAAAgEAASMBQEBIQEBAyEBAgMhAQIFIQEDAyEBBAUhAQUFIQEPBSEBAAAAAAABAAAAAwAAAQIAAAEFAAACBwAABAcAAgQFAAUAAQGAAAIBgAAEAYABAgGAAgEBgAADCIEAAQyBAYCOwQIBggAEAY'
  + 'IABAKCAAcAggAKAYIACgOCAAoDhAAOA4cAAwMBAAMFAQADBwQABgQGAAYEDAAGBgwABgwDAA8PDwABAQEBAgIBAQEBBAQBAQYGAgEBBgMBAQgDAwIFBAQCBQ');
/** ATTACK 1: 15 tables of 8 steps: per operator the attack rate, FFh: not touched. */
export const ATTACK1 = fromBase64(
  'Hxsf/x8fFf8PFRH/DxUP/w8NDf8PCg7/CBEI/wURBf8fGx//FR8V/xEfFf8PHxX/DR8P/woVCv8KCAr/CgUK/x8bH/8VGxX/ERUR/w8VD/8NDw3/CgoK/wgICP8FBQX/Hx8f/x8RH/8RFRX/EREP/x'
  + 'EPD/8PDwr/Cg8I/wgFBf8fG///FRX//w8P//8NDf//Cgr//wgI//8GBv//BAT//x////8V////Ef///w////8N////Cv///wj///8F////H////xX///8R////D////w3///8K////CP///wX///8f'
  + '/x//Ef8f/x//Ef8P/xH/Df8N/wr/Cv8I/wj/Bf8F/x8fH/8fHxH/DxUP/w8RDf8PDRX/DwoR/wgRCv8FEQj/Hx8d/x8VFf8RHxX/Dx8V/w0fD/8KFQ//CggK/woFCv8fGx//FRsf/xEVEf8PFRH/DQ'
  + '8R/woKD/8IFQj/BRUF/x8fH/8fER//ERUV/xERD/8RDw//Dw8K/woPCP8IBQX/Hxv//xUV//8PD///Dw3//w0R//8NDf//Cgr//wUI//8fHx//EhER/xIPD/8SCw3/EggN/wsGDf8IBQb/BQQF/x8b'
  + 'H/8fER//ERUV/xERD/8RDw//Dw8K/woPCP8IBQX/');
/** DECAY: 16 rows of 15; a voice names a row and a place in it for each decay value, DECAY moves along the row. */
export const DECAY = fromBase64(
  'f39/f39/f39+fXx7enl4f39/f39/f399e3l3dXNxf39/f39/f398eXZzcG1qf39/f39/f397d3Nva2djf39/f39/f39wYVJDNCUWf359fHt6eXh2dHJwbmxqf359fHt6eXh1cm9saWZjf359fHt6eX'
  + 'h0cGxoZGBcf317eXd1c3FxcXFxcXFxf317eXd1c3Fwb25tbGtqf317eXd1c3Fua2hlYl9cf317eXd1c3FsZ2JdWFNOf3x5dnNwbWpoZmRiYF5cf3NnW09DNysoJSIfHBkWf3JlWEs+MSQjIiEgHx4d'
  + 'f3BhUkM0JRYWFhYWFhYW');
/** Of presets 40-99, 21 bytes each: DECAY and BRILLIANCE, then per operator Total Level, attack, decay 1, decay 2, sustain and release. */
export const BASE_SIZE = 21;
export const BASE = fromBase64(
  'UiQjBwTfG19fCQmGhgYAAARC8vcnVBsjGwO/W19fDwYGhgAAAAD18iL4QiAfJAHfGx8fCQaJiQYAAAaC8veXVCwiNQHfW5+VBAQGhAAAAADx8vL1QSUhLwK/m9+VEwQDhgAAAAD48vL3MxoTKACfG1'
  + '9VHRkPmgEACgkyISInMh8GDgNfl1cVDhsMiAALAADzhvf2Eyw0HQCfW5+fDxARiwQGBACzcqX1IyQ8Fw1fGz9fDB8RjADAwADyAfL1MiQtKABfWx9fDAkJiQAAAADyIfL4IiI1CgUfGx9fFxeYiQAA'
  + 'AADy8vb1QiIkOAMNDxERCQwMiQAAAAASIvInYyQdJwBREU9RDAQQhAIABABiMlI3czUyLQcRlVFRDwMDhAAAAABCAQEIcw0dMAdPEQ0RAgoAjAAAAAABAgIJcjweLAAVG1VRCgAJiAAAAAAhAvIZUi'
  + 'kiJgBRD09RDwYMhgAACQBlIiL4ch0pJwUVHxVMBgYRgAAAAAAS8v0Hch8fKwhfER8MAAYJgAAAAAACEhgHciEfCAofGwwMAACAgAAAAAABAgUGcSIhBiIfGw0sAACAgAAAAAABAgYHUhgrJgSfG1+f'
  + 'DwkJiQkABAZP8jIVUiUtDQMfW59fDg6FlgoDAAcRgvkZQhodCgAfW58fDxSHlgAAABFBQvlJYwUaNAUfGx8VEQ8EgwAGAABCEhL4Qy8bGAxfG19fDwkMicAGCQBvEiL2UiUvJwQfWx+fDAYPhgAAAA'
  + 'X1IvI0cx8gLwrPEY0PAAAAgAAAAAACAQIIcyERDQ0PDxARAAAAgAAAAAABCAkIcx4NBRUfn18fAImAgAAAAAAC+QgJciwdEA8VDxURAICAgAAAAAACCAgHcxENDwmPjYyMgICAgAAAAAAHBwUFUS0d'
  + 'AAhf25+fCQ2EiAQAAgBS8oj4cicROASfW5/fBgkPhAAAAAASEfgWUh0mMQCSiI2VBQIFhAAAAAMSEhIWMjMaIwCflZUfDAAMiAAADQD1ARH5MyMfIwSflZUfEQIMiAAADQb18REZMiceFwAfGx8fDw'
  + 'kMiAAAAAD48VH5MyMfKwAfGx8fDw0GiAAAAAD18fH4QxsjGAjfGx8fAwOKigAAAADy8vX0ch0iCwsfGx8fAACHhwAAAAACAh8fUyUxKgKfm1+fCQIChAQAAAAy8fH5cxsVBA9NDVARCQkCggAAAAAi'
  + 'IQgHcxokHQVRH1UfAAAAiQAAAAACAgIfcxAQEBIPDQwMgICAgAAAAAAFBQUFcw0rCgWfGx9fBgCAgAAAAAAiAgkJdBsACwRfW19fBhOCggAAAAAhQgUFQy0fCwhfW19fBwOJhgAAAADy8vb2Mxs5Gw'
  + 'hfGx8fDAQAiQDAAADz8QH2QykkIgAfGx8VDAkGiQBAAED18vL1dB0dFggfG18fDAcAgACAAAAh8gIGQxoiGQQfmx9fDwYXjAAABgBi8cP2JwAOEAQ/ex/fABcUg8AADwAB96H0JAgnKQMfGx8fEw0A'
  + 'j8aAwMCTQgP3JBsUFQU1PzU/ABEAlQAQAA4BEQEXMiIaDR8/Oz8/CguPiwQACwBB8Sj5dAklEwM/Oz/1AAAAgQAAAIABAQEIZBETGhQfGx8fhIaEhgAAAADz8/PzNBErBwUKVQ9VAAAAiAAAABIBAQ'
  + 'EfQxE2NQU/Gx8fHx8fiQAAAAABAQH2');
