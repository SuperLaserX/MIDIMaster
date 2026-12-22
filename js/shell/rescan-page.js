// rescan.html: a page without MIDI. While every MIDIMaster tab is here, the browser stops its MIDI; after a moment
// each goes back to where it was, and the first to ask starts the browser's MIDI again with a fresh scan of the
// ports (js/core/midi/rescan.js). Only a page of this app is a way back.

import { PAUSE_MS, backUrl } from '../core/midi/rescan.js';

setTimeout(() => location.replace(backUrl(location.search, location.href)), PAUSE_MS);
