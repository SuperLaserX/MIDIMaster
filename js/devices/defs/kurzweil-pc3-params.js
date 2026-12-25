// The PC3's parameters: kurzweil-vast-params.js with the PC3's data.
import * as D from './kurzweil-pc3-data.js';
import * as N from './kurzweil-pc3-names.js';
import { FX, FX_TEXTS } from './kurzweil-pc3-fx.js';
import * as M from './kurzweil-pc3-model.js';
import { vastParams } from './kurzweil-vast-params.js';

export const {
  view, FACTORY, OWN, nameFor, choicesOf, textOf, uiOf, tempoWord, MAX_FX, unitsOf, fxUi, startEffect, shownBox, shownLayer, algorithmOf, blockAfter, putFunction,
  programParams, shownZone, setupParams, chainParams, modAt, clearMod, presetParams, presetEffect, intonationParams, mapParams, patternParams, qaParams, masterParams,
  channelAt, infoOf, setInfo,
} = vastParams({ D, N, FX, FX_TEXTS, M, drawbars: true }); // drawbars: "Pushing the sliders up is the equivalent of pushing the drawbars in" (the PC3's manual)
