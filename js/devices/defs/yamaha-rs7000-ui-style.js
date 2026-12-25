// Yamaha RS7000: the Pattern page and the Phrases page, both shared with the RM1x (yamaha-remix-ui-style.js). The names of its preset phrases
// are in a memory chip of the unit: here they are chosen by category and number.

import { remixStyle } from './yamaha-remix-ui-style.js';
import * as F from './yamaha-rs7000-files.js';
import * as S from './yamaha-rs7000-setup.js';
import * as W from './yamaha-rs7000-work.js';
import * as X from './yamaha-rs7000-tg.js';
import * as UI from './yamaha-rs7000-ui.js';
import * as TRACKS from './yamaha-rs7000-ui-tracks.js';
import { nameField } from './yamaha-rs7000-ui-song.js';

export const { patternPage, phrasesPage } = remixStyle({ id: 'yamaha-rs7000', name: 'RS7000', F, S, W, X, PHRASE_CATEGORIES: W.PHRASE_CATEGORIES, PHRASE_KINDS: W.PHRASE_KINDS, presetPhrases: W.presetPhrases, presetPage: false, nameField, ui: UI, tracks: TRACKS });
