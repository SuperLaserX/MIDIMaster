// Yamaha SY85 voices, drum sets, performances and multis <-> the shared model: the TG500's translator (yamaha-tg500-translate.js) with the
// SY85's one preset wave bank and its memories. Voices and drum sets go over exactly between the two; a performance or multi of the
// other unit names sounds of other memories, so those are translated.
import * as TR from './yamaha-tg500-translate.js';
import * as F from './yamaha-sy85-format.js';

const WAVES = TR.waveSet(1), UNIT = { family: 'yamaha-sy85', voices: F.BANKS, performances: F.PERFORMANCE_BANKS, presetName: () => undefined, named: () => null, drums: { bank: 0, no: F.DRUM_NO }, switches: 0x3f };
export const voiceToCommon = TR.voiceToCommon, voiceFromCommon = TR.voiceFrom(WAVES), drumToCommon = TR.drumToCommon, drumFromCommon = TR.drumFrom(WAVES);
export const performanceToCommon = TR.performanceTo(UNIT), performanceFromCommon = TR.performanceFrom(UNIT), multiToCommon = TR.multiTo(UNIT), multiFromCommon = TR.multiFrom(UNIT);
