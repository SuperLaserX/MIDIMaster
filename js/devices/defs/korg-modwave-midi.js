// Korg modwave (original, mkII, module: one family, 65 01): what the editor does over MIDI. The definition
// (korg-modwave.js) imports this; the Performance, the library and the settings travel over the USB link
// (korg-modwave-link.js), never over MIDI.
//
// Sources: the static study of the OS 2.2.1 receivers (re/korg/modwave/midi/receivers.md; Ghidra project
// re/korg/modwave/ghidra, function names below), the owner's manual (re/korg/modwave/manual/om.txt, its MIDI
// implementation chart) and the unit's own object tree and texts read over the USB link (re/korg/modwave/live71/tree:
// "Kaoss Physics CC Assignment", "Midi CC Assign", "Macro Modifiers", Master Tune / Transpose texts). Every label is
// the unit's or the manual's. Each was settled by the study or the live checks on a modwave (OS 2.2.1, USB;
// re/korg/modwave/midi/live, tools/korg/modwave_live.mjs; the owner's button steps of 2026-12-21, midi/live/buttons).
//
// What MIDI carries (USB MIDI and DIN alike: every input port feeds one receiver, FUN_00684340), all of it on the
// modwave's Global Channel:
//   CC 24-27 (UTILITY > MIDI CC Assign)  Performance Mod Knobs 1-4, moved as their panel knobs (edits the Performance)
//   CC 9 (MIDI CC Assign)                Scale Select: 0-63 scale 1, 64-127 scale 2 (FUN_004ecb90): the Performance's
//                                        Scale (Use Global Scale Off; On: the global Scale, System Preferences, live)
//   Kaoss Physics CCs                    per UTILITY "Kaoss Physics CC Assignment" (KAOSS): X / Y / touch, their LSBs,
//                                        the throw's velocity (FUN_0072f8d0); "18-19 + SysEx": CC 18 / 19 and, for a
//                                        throw, F0 42 3g 64 00 xL xM yL yM vxL vxM vyL vyM F7 (manual p.47)
//   Program change 0-63                  slot A1-D16 of the current Set List (FUN_00d2e3a0; bank select is swallowed;
//                                        the slot in use: nothing)
//   universal SysEx                      identity; master volume (not stored); master fine / coarse tuning (the stored
//                                        Master Tune and Transpose, FUN_0068a5f0)
//   MIDI-CI (device 7F)                  Discovery, Property Exchange Get and Subscription (FUN_006accb0): DeviceInfo,
//                                        ChannelList (Global Channel, current Performance), ProgramList (the set list's
//                                        names), X-ParameterList (the 4 Mod Knobs: name, CC), X-ProgramEdit (their
//                                        values and texts). PE Set is refused: nothing is written over MIDI-CI.
// Never sent: F0 42 22 ... (the factory test page's SysEx, FactoryTestScreenPage).
//
// Exports the definition wires:
//   modwaveMidi({key = 'midi'})          {object, connectTask, follow, fetchPanel, scanBank, rescanNames, params, state}
//     .object                            the MIDI page: Mod Knobs, Kaoss Physics pad, Set List slot, Scale Select, MIDI
//                                        CC Assign; read through MIDI-CI (autoLoad), set-list slots with names (slots)
//     .connectTask                       def.connectTasks entry: follows the unit (MIDI-CI subscriptions and the CCs /
//                                        program changes the modwave sends) while the editor is open
//   globalObject() / GLOBAL_PARAMS       Master Volume, Master Tune, Transpose (universal SysEx; the unit is not read)
//   IDENTITY, MODELS, parseIdentity, describeIdentity, identityRequest, isOwn, isRequest   def.identity and friends
//   link, LINK_NEEDS, PORTS, describe, simulate   def.link / linkNeeds / ports / describe / simulate
//   programChange, slotLabel, SET_LIST_BANKS, KAOSS and the kaoss* message builders, ciSession / peGet / endSession
//   PROBES, NOT_PROBED, PROBES_FOUND     the unused-command candidates for the row 71 probe script, what the unit did

import { CI_VERSION, muidBytes, peCapabilities, peGetMessage, subscribeMessage, discovery } from './korg-opsix-ci.js';
import { createMidi } from './korg-cp-midi.js';

const MIDI = createMidi({
  name: 'modwave',
  port: /modwave/i,
  familyCode: Object.freeze([0x65, 0x01]),
  models: Object.freeze([
    { key: 'original', code: [0x01, 0x00], label: 'modwave' },
    { key: 'mk2', code: [0x1d, 0x00], label: 'modwave mkII' },
    { key: 'module', code: [0x14, 0x00], label: 'modwave module' },
  ]),
  knobCc: Object.freeze([24, 25, 26, 27]),
  demoKnobs: [['Balance', -2, true], ['Envelope', 0, true], ['Animator', 0, false], ['Process', 638, false]],
  demoVersion: [2, 2, 1, 0, 21, 0, 2, 0],
});
export const {
  FAMILY, MODELS, IDENTITY, identityRequest, parseIdentity, describeIdentity, DEFAULT_CC, programChange, slotLabel,
  SET_LIST_BANKS, posOf7, cc7Of, posOf14, u14Of, KAOSS, KAOSS_DEFAULT, kaossSysex, parseKaossSysex, kaossDown,
  kaossMove, kaossRelease, THROW_SCALE, throwValue, AT, PANEL_SIZE, NO_SLOT, initPanel, channelOf, knobTenths,
  tenthsText, knobText, ccOfTenths, knobCcFromShown, patchEntries, slotOfBankPC, SUBSCRIBE_IDS, ciSession, endSession,
  sessionOf, peGet, peSetMessage, applyChannel, midiPage: modwaveMidi, kaossPadDraw, tuneValue, tuneText, GLOBAL_SIZE,
  GLOBAL_PARAMS, initGlobal, globalObject, link, LINK_NEEDS, PORTS, isOwn, isRequest, describe, simulate,
} = MIDI;

// ------------------------------------------------------------------ unused MIDI commands to probe on the unit
// For the row 71 probe script (receivers.md "Candidates to probe"). Each: {id, bytes(o) -> [messages], what, expect,
// risk, needs? ('ci': a MIDI-CI session first; a text: a setting to make first), restore?(o) -> [messages], repeat?
// {bytes, count, intervalMs}: one message sent count times, before bytes()}. o = {gch: Global Channel 0-15, other: another channel, me / dev:
// the editor's and the modwave's MUIDs of a MIDI-CI session, rid}. risk: 'none' (no change expected), 'sound' (notes,
// voices or the Kaoss ball; no setting), 'state' (a running value that is not stored: restore given), 'edit' (the
// current Performance's edit buffer: not saved; reload it after), 'select' (loads another Performance: unsaved edits
// of the current one are lost; select it again after). Left out (NOT_PROBED): memory writes, the factory test SysEx,
// the updater.
const { cc, FOLLOWED } = MIDI;
const ciHead = (sub, o, ver = CI_VERSION) => [0xf0, 0x7e, 0x7f, 0x0d, sub, ver, ...muidBytes(o.me), ...muidBytes(o.dev)];
const getProbe = (id, header, what) => ({ id, needs: 'ci', risk: 'none', what, expect: '0D 35 reply, status 200', bytes: (o) => [peGetMessage(o.me, o.dev, o.rid ?? 1, header)] });
export const PROBES = Object.freeze([
  // --- no change expected
  { id: 'identity-7f', risk: 'none', what: 'Identity request to all (7F)', expect: 'F0 7E <gch> 06 02 42 65 01 <model> 00 02 02 01 00 F7', bytes: () => [identityRequest(0x7f)] },
  { id: 'identity-gch', risk: 'none', what: 'Identity request to the Global Channel', expect: 'the same reply', bytes: (o) => [identityRequest(o.gch)] },
  { id: 'identity-other', risk: 'none', what: 'Identity request to another channel', expect: 'no reply', bytes: (o) => [identityRequest(o.other)] },
  { id: 'identity-7-bytes', risk: 'none', what: 'Identity request one byte longer', expect: 'no reply (only exactly 6 bytes are answered)', bytes: () => [[0xf0, 0x7e, 0x7f, 0x06, 0x01, 0x00, 0xf7]] },
  { id: 'gm-on', risk: 'none', what: 'GM System On', expect: 'nothing (no handler)', bytes: () => [[0xf0, 0x7e, 0x7f, 0x09, 0x01, 0xf7]] },
  { id: 'mts-dump-request', risk: 'none', what: 'MIDI Tuning bulk dump request, program 0', expect: 'nothing (no handler)', bytes: () => [[0xf0, 0x7e, 0x7f, 0x08, 0x00, 0x00, 0xf7]] },
  { id: 'mts-note-same', risk: 'none', what: 'MIDI Tuning single note change: A4 (69) to its own equal-tempered pitch', expect: 'nothing (no handler); if handled, no audible change', bytes: () => [[0xf0, 0x7f, 0x7f, 0x08, 0x02, 0x00, 0x01, 69, 69, 0x00, 0x00, 0xf7]] },
  { id: 'master-balance', risk: 'none', what: 'Universal master balance, centre', expect: 'nothing (only 04 01 / 03 / 04 are matched)', bytes: () => [[0xf0, 0x7f, 0x7f, 0x04, 0x02, 0x00, 0x40, 0xf7]] },
  { id: 'system-common', risk: 'none', what: 'Song Position 0, Song Select 0, Tune Request', expect: 'nothing (chart: X)', bytes: () => [[0xf2, 0, 0], [0xf3, 0], [0xf6]] },
  { id: 'kaoss-sysex-default', risk: 'none', what: 'Kaoss SysEx (centre, no velocity) with the default "18-20, 105-110"', expect: 'the ball does not move (SysEx taken only with "18-19 + SysEx")', bytes: (o) => [kaossSysex(o.gch, 0x2000, 0x2000)] },
  { id: 'rpn-bend-range', risk: 'sound', what: 'RPN 0 (bend range 2), then RPN null; CC 121 after', expect: 'no RPN handler: the bend range stays (CC 6 / 38 / 100 / 101 are modulation sources until CC 121)', bytes: (o) => [cc(o.gch, 101, 0), cc(o.gch, 100, 0), cc(o.gch, 6, 2), cc(o.gch, 38, 0), cc(o.gch, 101, 127), cc(o.gch, 100, 127), cc(o.gch, 121, 0)] },
  { id: 'nrpn', risk: 'sound', what: 'NRPN 0 / 0 data 0, then null; CC 121 after', expect: 'no NRPN handler', bytes: (o) => [cc(o.gch, 99, 0), cc(o.gch, 98, 0), cc(o.gch, 6, 0), cc(o.gch, 38, 0), cc(o.gch, 99, 127), cc(o.gch, 98, 127), cc(o.gch, 121, 0)] },
  { id: 'active-sensing', risk: 'sound', what: 'One FE while a note holds, then silence', expect: 'after 330 ms the watchdog acts (what it does: unknown, notes off?)', bytes: (o) => [[0x90 | o.gch, 60, 100], [0xfe]], restore: (o) => [[0x80 | o.gch, 60, 0]] },
  { id: 'all-sound-off', risk: 'sound', what: 'CC 120, 123-127 and 121 while notes hold', expect: 'CC 120 stops the voices, 123-127 release the notes, 121 resets controllers', bytes: (o) => [[0x90 | o.gch, 60, 100], cc(o.gch, 120, 0), [0x90 | o.gch, 64, 100], cc(o.gch, 123, 0), [0x90 | o.gch, 67, 100], cc(o.gch, 124, 0), cc(o.gch, 121, 0)] },
  { id: 'clock', risk: 'state', what: 'MIDI clock at 120 BPM for 4 s (Clock Auto or External)', expect: 'tempo 120 while the clock runs, back to the Performance\'s tempo 500 ms after it stops (Auto)', bytes: () => [], repeat: { bytes: [0xf8], count: 192, intervalMs: 20.833 } },
  { id: 'transport', risk: 'none', what: 'Start, Continue, Stop', expect: 'nothing starts (chart: Commands X; they only re-phase the clock)', bytes: () => [[0xfa], [0xfb], [0xfc]] },
  { id: 'ci-pe-capabilities', needs: 'ci', risk: 'none', what: 'PE capabilities inquiry (0D 30)', expect: '0D 31 reply', bytes: (o) => [peCapabilities(o.me, o.dev)] },
  getProbe('ci-get-resourcelist', { resource: 'ResourceList' }, 'PE Get ResourceList'),
  getProbe('ci-get-deviceinfo', { resource: 'DeviceInfo' }, 'PE Get DeviceInfo (family / model strings: "modwave", and "modwave" / "modwave mkII" / "modwave module"?)'),
  getProbe('ci-get-channellist', { resource: 'ChannelList' }, 'PE Get ChannelList (channel 1-based? bankPC when the Performance is in no slot?)'),
  getProbe('ci-get-programlist', { resource: 'ProgramList', offset: 0, limit: 64 }, 'PE Get ProgramList (the current Set List\'s 64 slots? totalCount; empty slots)'),
  getProbe('ci-get-schema-parameters', { resource: 'JSONSchema', resId: 'parameterListSchema' }, 'PE Get JSONSchema parameterListSchema'),
  getProbe('ci-get-schema-programedit', { resource: 'JSONSchema', resId: 'programEditSchema' }, 'PE Get JSONSchema programEditSchema'),
  getProbe('ci-get-parameterlist', { resource: 'X-ParameterList' }, 'PE Get X-ParameterList (names, controlcc, default 64 for a bipolar knob)'),
  getProbe('ci-get-programedit', { resource: 'X-ProgramEdit' }, 'PE Get X-ProgramEdit (value, displayValue, displayUnit)'),
  { id: 'ci-get-unknown', needs: 'ci', risk: 'none', what: 'PE Get of a resource the modwave has not', expect: '0D 35 status 404', bytes: (o) => [peGetMessage(o.me, o.dev, o.rid ?? 1, { resource: 'X-Unknown' })] },
  { id: 'ci-set-programedit', needs: 'ci', risk: 'none', what: 'PE Set X-ProgramEdit (Mod Knob 1 to the middle)', expect: 'no reply, the knob does not move (Set is refused)', bytes: (o) => [peSetMessage(o.me, o.dev, o.rid ?? 1, { resource: 'X-ProgramEdit', setPartial: true }, { '/currentValues/0/value': 64 })] },
  { id: 'ci-set-channellist', needs: 'ci', risk: 'none', what: 'PE Set ChannelList (the same channel)', expect: 'no reply', bytes: (o) => [peSetMessage(o.me, o.dev, o.rid ?? 1, { resource: 'ChannelList', setPartial: true }, { '/0/channel': o.gch + 1 })] },
  { id: 'ci-subscribe', needs: 'ci', risk: 'none', what: 'Subscription start for the four resources (then turn the Mod Knobs, rename one, pick a slot, change the set list)', expect: '0D 39 subscribeId chlst / pglst / modcc / param; partials {"/currentValues/N/displayValue"} and the X-ParameterList partial form', bytes: (o) => FOLLOWED.map((resource, k) => subscribeMessage(o.me, o.dev, (o.rid ?? 1) + k, { command: 'start', resource })) },
  { id: 'ci-profile-inquiry', needs: 'ci', risk: 'none', what: 'MIDI-CI Profile inquiry (0D 20)', expect: 'no reply (no profiles)', bytes: (o) => [[...ciHead(0x20, o), 0xf7]] },
  { id: 'ci-process-inquiry', needs: 'ci', risk: 'none', what: 'MIDI-CI Process inquiry capabilities (0D 40, CI 1.2)', expect: 'no reply', bytes: (o) => [[...ciHead(0x40, o, 0x02), 0xf7]] },
  { id: 'ci-discovery-128', risk: 'none', what: 'Discovery declaring 128-byte SysEx (the DIN size), then a Get of X-ProgramEdit', expect: 'replies in chunks of at most 128 bytes (as the opsix)', bytes: (o) => [discovery(o.me, 128)] },
  { id: 'ci-invalidate', needs: 'ci', risk: 'none', what: 'Invalidate MUID naming the modwave\'s MUID', expect: 'it takes a new MUID: nothing more to the old one; Discovery gives the new one', bytes: (o) => [[0xf0, 0x7e, 0x7f, 0x0d, 0x7e, CI_VERSION, ...muidBytes(o.me), 0x7f, 0x7f, 0x7f, 0x7f, ...muidBytes(o.dev), 0xf7]] },
  // --- changes something that is not stored (restore given or the Performance reloaded)
  { id: 'master-volume', risk: 'state', what: 'Master volume to half (to 7F, the Global Channel, another channel; 9 bytes)', expect: 'quieter for 7F and the Global Channel, not for another channel or 9 bytes; not stored', bytes: (o) => [[0xf0, 0x7f, 0x7f, 0x04, 0x01, 0x00, 0x40, 0xf7], [0xf0, 0x7f, o.gch, 0x04, 0x01, 0x00, 0x20, 0xf7], [0xf0, 0x7f, o.other, 0x04, 0x01, 0x7f, 0x7f, 0xf7], [0xf0, 0x7f, 0x7f, 0x04, 0x01, 0x7f, 0x7f, 0x00, 0xf7]], restore: () => [[0xf0, 0x7f, 0x7f, 0x04, 0x01, 0x7f, 0x7f, 0xf7]] },
  { id: 'program-change', risk: 'select', what: 'CC 0 = 1, CC 32 = 2, PC 5 on the Global Channel; PC 64; PC 6 on another channel', expect: 'slot A6 (bank ignored); PC 64 and the other channel ignored', bytes: (o) => [cc(o.gch, 0, 1), cc(o.gch, 32, 2), [0xc0 | o.gch, 5], [0xc0 | o.gch, 64], [0xc0 | o.other, 6]] },
  { id: 'scale-select', risk: 'edit', needs: 'Use Global Scale Off (On: it changes the stored global Active Scale)', what: 'CC 9 = 127, then 0', expect: 'the Performance\'s scale 2, then 1', bytes: (o) => [cc(o.gch, 9, 127), cc(o.gch, 9, 0)] },
  { id: 'mod-knobs', risk: 'edit', what: 'CC 24-27 = 0, 64, 127 (with X-ProgramEdit subscribed)', expect: 'the Mod Knobs move (64 = middle); partials with their texts', bytes: (o) => [24, 25, 26, 27].flatMap((n) => [cc(o.gch, n, 0), cc(o.gch, n, 64), cc(o.gch, n, 127)]) },
  { id: 'kaoss-cc', risk: 'sound', what: 'Kaoss CCs ("18-20, 105-110"): touch at the centre, move right, throw up', expect: 'the ball follows, then flies up', bytes: (o) => [...kaossDown(1, o.gch, 0x2000, 0x2000), ...kaossMove(1, o.gch, 0x3000, 0x2000), ...kaossRelease(1, o.gch, 0x3000, 0x2000, 0, 4000)] },
  { id: 'kaoss-sysex', risk: 'sound', needs: 'Kaoss Physics CC Assignment = "18-19 + SysEx" (a stored global setting: set it back to "18-20, 105-110" after)', what: 'CC 18 / 19 to the centre, then a Kaoss SysEx throw', expect: 'the ball held at the centre, then thrown', bytes: (o) => [...kaossDown(5, o.gch, 0x2000, 0x2000), kaossSysex(o.gch, 0x2000, 0x2000, 3000, -3000)] },
  { id: 'channel-filters', risk: 'sound', needs: 'a layer with Use Global MIDI Channel Off on another channel, Rx Damper / Rx Other CCs Off (Performance edits, not saved)', what: 'Notes, CC 1 and CC 64 on that channel and on the Global Channel', expect: 'only the layer on that channel plays; Rx Damper Off drops CC 64; Rx Other CCs Off drops CC 1', bytes: (o) => [cc(o.other, 64, 127), [0x90 | o.other, 60, 100], cc(o.other, 1, 100), [0x80 | o.other, 60, 0], cc(o.other, 64, 0), cc(o.other, 1, 0)] },
]);
/** What the probes leave out, and why. */
export const NOT_PROBED = Object.freeze([
  { bytes: 'F0 7F 7F 04 03 / 04 04', why: 'master fine / coarse tuning write the stored Master Tune and Transpose (the Global page sends them on request)' },
  { bytes: 'F0 42 22 ...', why: 'the factory test page\'s SysEx (loopback test): never sent' },
  { bytes: 'F0 43 ... (DX7 bank)', why: 'no handler on the modwave; on the opsix the same message rewrites 32 programs' },
  { bytes: 'updater', why: 'Trigger Software Update / Source Path are set only over the network API: nothing near it is sent' },
]);
/** What the unit did with each probe (a modwave, OS 2.2.1, over USB, Global Channel 1; 2026-12-16; the link read what
 *  changed: re/korg/modwave/midi/live/probes; the owner's button steps, 2026-12-21: midi/live/buttons, the ball and
 *  the settings read over the link, the level heard). "Nothing": no reply and no change the link shows. */
export const PROBES_FOUND = Object.freeze({
  'identity-7f': 'F0 7E 00 06 02 42 65 01 01 00 02 02 01 00 F7',
  'identity-gch': 'the same reply',
  'identity-other': 'no reply',
  'identity-7-bytes': 'no reply',
  'gm-on': 'nothing',
  'mts-dump-request': 'nothing',
  'mts-note-same': 'nothing',
  'master-balance': 'nothing',
  'system-common': 'nothing',
  'kaoss-sysex-default': 'no reply; the ball not moved (taken only with "18-19 + SysEx")',
  'rpn-bend-range': 'nothing',
  nrpn: 'nothing',
  'active-sensing': 'the notes stop 330 ms after the last FE (4 voices at 100 ms, none at 600 ms); then the mode is off (a note holds without FE)',
  'all-sound-off': 'CC 120 stops the voices at once; CC 123 and 124 release the held notes; CC 121 changes no voice',
  clock: 'Using Ext Clock On and the tempo follows the clock (Clock Source Auto); 2 s after the last F8 Off and the Performance\'s tempo again',
  transport: 'nothing',
  'ci-pe-capabilities': '0D 31: one request at a time',
  'ci-get-resourcelist': 'the six resources (ResourceList above)',
  'ci-get-deviceinfo': 'model "original", modelId [1, 0], versionId [21, 0, 2, 0], version "2.2.1"',
  'ci-get-channellist': 'channel 1-16; bankPC [0, 0, slot] of the Set List slot holding the Performance (left out when none does); links: ProgramList titled with the Set List\'s name',
  'ci-get-programlist': '64 entries {title, bankPC [0, 0, n]}, header totalCount 64; offset / limit taken; past the end: status 200, no data',
  'ci-get-schema-parameters': 'status 200',
  'ci-get-schema-programedit': 'status 200 ("value": "Current Value (Control Change value)", 0-127)',
  'ci-get-parameterlist': '{name, controlcc, default}: default 64 for a bipolar knob, 0 for a unipolar one',
  'ci-get-programedit': '{name, value, displayValue, displayUnit "%"}',
  'ci-get-unknown': 'status 404',
  'ci-set-programedit': 'no reply; the knob did not move',
  'ci-set-channellist': 'no reply',
  'ci-subscribe': 'subscribeId chlst / modcc / param / pglst; a knob change: two partials (displayValue, then value); another Performance: notify chlst, modcc, param; a renamed knob: notify modcc, param; a knob\'s Type: param partials only; a MIDI CC Assign change: modcc partial {"/0/controlcc": 25}, one per CC passed; end: status 200',
  'ci-profile-inquiry': 'no reply',
  'ci-process-inquiry': 'no reply',
  'ci-discovery-128': 'Discovery again from a MUID it knows: Invalidate MUID naming that MUID, no reply. Replies in messages of at most 125 bytes, whatever size is declared',
  'ci-invalidate': 'it takes a new MUID: a Get to the old one goes unanswered; Discovery gives the new one',
  'master-volume': 'heard: half with 7F, a quarter with the Global Channel; another channel and the 9-byte form ignored (still a quarter); full again; the Main Output Volume setting unchanged (10.00): a level of its own, not stored',
  'program-change': 'slot A6 (CC 0 / 32 ignored); PC 64 and another channel ignored; a program change to the slot in use: nothing',
  'scale-select': 'the Performance\'s Scale 2, then 1, with Use Performance Scale On or Off (Use Global Scale Off); the global Scale unchanged. Use Global Scale On: the global Scale (System Preferences) 1, then 0; the Performance\'s unchanged',
  'mod-knobs': 'CC 0 / 64 / 127: -100.0 / 0.0 / +100.0 (bipolar), 0.0 / 50.0 / 100.0 (unipolar); an edit of the Performance',
  'kaoss-cc': 'the ball to X 0.75 with the touch On, then thrown (Y velocity 4000): bouncing; no reply',
  'kaoss-sysex': 'with "18-19 + SysEx" (set on the unit, then back to "18-20, 105-110"): CC 18 / 19 held the ball at the centre, the SysEx threw it (3000 / -3000): bouncing; no reply',
  'channel-filters': 'Layer B on channel 2 (Use Global MIDI Channel Off, MIDI Input Channel 2): a note on the Global Channel plays layer A only, on channel 2 layer B only, on channel 3 neither (the layers\' Gate Leds, the voices); CC 64 held: B\'s voice stays after the note-off with Enable Damper On, ends with it Off. Enable Other Controllers: nothing the link shows (2026-12-21, modwave_live.mjs filters)',
});
