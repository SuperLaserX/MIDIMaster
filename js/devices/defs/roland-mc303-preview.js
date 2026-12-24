// Roland MC-303: the editor plays a pattern itself through the MC-303's sound module (queue row 56a; the generic
// player is js/devices/generic/groove/player.js, the page side groove-common.js groovePreview).
//
// In Normal mode the MC-303 turns every channel at MIDI IN into the part PART SELECT shows (owner's manual p.74), so
// the editor plays in Sound Module mode (MODE SET, DT1 00 40 00 7F = 00): its sequencer is off there (it cannot play its
// own pattern meanwhile) and its 16 parts take their own channels, every Rx switch on (NRPN too). On the unit
// (2026-12-10, mc303preview.py smmode and map): MODE SET 00 sets the 16 parts to their defaults; a channel reaches the
// block of the same pattern part as in Normal mode, not the GS order the manual gives for Sound Module mode: channel 10
// block 9 (part R), channel 1 block 8 (part 1), channels 2-7 blocks A-F (parts 2-7), channels 8, 9 blocks 0, 1 and
// 11-16 blocks 2-7 (a DT1 of a part's level to each block and a CC 7 on each channel, read back from the 48 bulk). MODE
// SET 7F returns to Normal mode and loads the current pattern's part settings (as selecting a pattern does), not what
// the parts held before: the editor then sends its own copy of the parts back (as after every sequencer read). Reading
// the 48 bulk first would be exact but takes the unit about 8 s (its 34 packets come about 220 ms apart).
//
// A pattern's setup (its 8 parts' 20 bytes, roland-mc303-seq.js) is sent as the OS's own opening events are (F966A7:
// program change with bank select, then the knob values, RPN 0 / CC 6, CC 7, 10, 5, 65, 91, 93, 16), the knob values
// as the sound module takes them: TONE MODIFY by NRPN (01 08 LFO rate, 01 20 cutoff, 01 21 resonance, 01 63 / 64 / 66
// attack / decay / release; 0E-72, a value outside clamped as the unit clamps it: L-12's decay 7Dh loaded as 72h), the
// LFO depths by DT1 to the CC1 controller's LFO1 depths (40 2x 44-46). Knob events (FAh) go the same way. The LFO wave
// (part byte 03, knob 16: the LFO WAVE menu's position from 1, row 56j) by DT1 to the part's LFO WAVE FORM (40 1x 39 =
// byte 03 - 1), when it is not SINE (Sound Module mode's default).
//
// Putting the unit back (row 56c, measured on the unit 2026-12-14: mc303preview.py modeback / modesys / timing /
// systiming / replay, and the editor in the browser): after MODE SET 00 then 7F the pattern parts hold the current
// pattern's settings, an RPS part at the editor's defaults is as before (one set otherwise is left at Sound Module
// defaults), and every system parameter is set to fixed values (SYSTEM_AFTER_MODE in roland-mc303.js; the chorus level
// to 0), not to what it held. So the editor sends the pattern parts, the RPS parts off their defaults and the system
// parameters that differ from those values: usually 16 part messages and the chorus level. Times: the part messages
// back to back (the unit takes the 48 bulk at the cable's speed), the system messages after them, 20 ms apart (4 ms:
// some lost; a system message right before part messages lost two of them), everything from 1.2 s after MODE SET 7F:
// until about 1 s after it the unit sets things again (the master volume and key shift at 600 ms, part settings in
// the browser at 300 and 800 ms after the editor played; 1000 ms and more: kept). It runs as a background job of the
// device (groove-common.js grooveJob): about 2 s from Stop, where it took about 10 s through the request queue (64
// messages at the queue's 150 ms pace after a 1.2 s wait).

//
// Named kits (row 56e, roland-mc303-kits.js): a pattern carrying a kit (pattern.drumKit, groove/kits.js) gets it right
// after its setup (part R's program change on channel 10 loads its rhythm set into MAP1, which part R plays in Sound
// Module mode too: on the unit the program change and then 48 kit values back to back all landed); in a song where the
// step's part R setup or kit changes (a step without a kit after one with: the set's own values again, by part R's
// tone). Putting the unit back sends the editor's drum maps after the parts (the part R image reloads MAP1).
//
// The mode is read, not waited for (row 56f, on the unit in Sync Mode REMOTE, 2026-12-14, tools/roland/mc303/
// sync_probe.py): the system name (40 01 00, 16 characters) reads "MC Sound Source " in Normal mode and "GS Sound
// Source " in Sound Module mode. After MODE SET 00 the unit answers the very next RQ1 (sent at once) about 70 ms later
// with "GS", and a part DT1 sent 0-700 ms after it stays; so Play sends the setup as soon as the read says GS (the fixed
// 1.2 s wait is gone). After MODE SET 7F it answers nothing for about 1.65 s (RQ1s sent in its first 0.6 s are lost, those
// from about 1 s on answered at about 1.65 s): the put-back reads the mode from 1 s after it and sends the parts once it answers
// (not before 1.2 s, row 56c's time in Sync Mode INT). The unit also drops any message that comes within about 10 ms
// after one of its replies (20 ms and more: all taken); the client's queue keeps 45 ms. Before either switch the editor's
// queued reads go first: a read queued behind MODE SET 00 would read Sound Module mode's values, and one sent in the
// 1.65 s after MODE SET 7F gets no reply ("No reply from the MC-303").

import { dt1, rq1, parseDt1 } from '../../core/midi/roland.js';
import { splitSysex } from '../../core/midi/describe.js';
import { SETUP_PARTS, PSU } from './roland-mc303-seq.js';
import { kitFromMessages, kitMessages } from './roland-mc303-kits.js';

const MODEL = [0x00, 0x03];
export const MODE_SET = [0x00, 0x40, 0x00, 0x7f];

// ------------------------------------------------------------------ what Sound Module mode resets (row 56i)
// OS 1.03 (re/roland/mc303/s13/prog103_sw.lst, switch tables followed): MODE SET 00 (F88EE9) posts mode 4 to the panel
// task (FAB4DF, FFE6CC case 4), which shows the Sound Module screen (state 16h, entry FFBF2F through the table at
// FA6697: the same screen as with PLAY MODE held at power-on). Its entry stops the sequencer, sets the system parameter
// Sync Mode (29h, 5y1, D:DF21) to INT when it is not, then Sync Out (2Eh, 5y2, D:DF27) to OFF, through the handlers the
// System Setting menu uses (FB72D0): both are stored, battery-backed settings. The old Sync Mode goes only to work RAM
// (D:D55C) that nothing reads back, and MODE SET 7F restarts the OS (row 56g), which clears it. So after Editor plays
// the MC-303 keeps Sync Mode INT and Sync Out OFF, also over power-off, until they are set at the unit; no MIDI message
// reads or sets a system setting (the parameter handlers are called from the panel code only). Nothing else stored is
// touched. On the unit (2026-12-14, tools/roland/mc303/smreset_probe.py run): before a visit Start was taken and the
// MC-303 sent Start and its clock back (REMOTE, Sync Out ON); after it Start was ignored and nothing came back; the 48
// bulk and both drum maps changed only as MODE SET 7F always leaves them (row 56c: the current pattern's parts, the
// chorus level 0, MAP1 its rhythm set's own).
/** The keys that set Sync Mode REMOTE at the MC-303 (System Setting menu, owner's manual p.72). */
export const SYNC_KEYS = 'hold SHIFT, press pad 16, press SELECT ▶ until 5y1 shows, turn VALUE to rEt, press EXIT';
/** The keys for both settings Sound Module mode resets (5y2, Sync Out, comes right after 5y1: manual p.72-73). */
export const SYNC_BOTH_KEYS = 'hold SHIFT, press pad 16, SELECT ▶ to 5y1, VALUE to rEt (Sync Out: SELECT ▶ to 5y2, VALUE to on), EXIT';
/** What Sound Module mode does to the MC-303's own settings, in a phrase. */
export const SM_RESETS = 'Sound Module mode sets the MC-303\'s Sync Mode to INT and Sync Out to OFF and keeps them so';
/** The transport's warning while "Editor plays" is chosen (def.groove.preview.warning); played: after Stop. */
export function smWarning({ played = false } = {}) {
  return played
    ? `The MC-303's Sync Mode is now INT and Sync Out OFF (its Sound Module mode set them). For MC-303 plays, at the unit: ${SYNC_BOTH_KEYS}.`
    : `Editor plays switches the MC-303 to Sound Module mode, which sets its Sync Mode to INT and Sync Out to OFF and keeps them so. For MC-303 plays afterwards, at the unit: ${SYNC_BOTH_KEYS}.`;
}
/** The put-back's toast after the editor played (def.groove.preview.putBackWords). */
export const PUT_BACK_WORDS = { done: (_t, ms) => `MC-303 put back (${(ms / 1000).toFixed(1)} s). Its Sync Mode is now INT and Sync Out OFF: set 5y1 to rEt at the unit for MC-303 plays.` };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clampTm = (v) => Math.max(0x0e, Math.min(0x72, v & 127));
/** Measured on the unit (see above): ms after MODE SET 7F before the parts; before the master volume / key shift. */
export const BACK_TIMES = { mode: 1200, master: 1200, small: 20, part: 2, afterParts: 40 };
/** The time a message takes on a MIDI cable (31250 baud, 10 bits a byte), in ms. */
export const wireMs = (m) => (m.length * 10) / 31.25;
/** The mode reads (row 56f): first read after MODE SET 7F, the time a read waits, the last try (ms after the switch). */
export const MODE_TIMES = { firstRead: 1000, read: 900, every: 400, give: 5000, enter: 4000 };

// ------------------------------------------------------------------ which mode the unit is in (row 56f)
// The system name, 40 01 00 (the unit answers its 16 characters): "MC..." in Normal mode, "GS..." in Sound Module mode.
const NAME = [0x00, 0x40, 0x01, 0x00];
/** The RQ1 of the system name. */
export const modeRequest = (dev = 0x10) => rq1(MODEL, dev, NAME, 0x10);
/** 'GS' (Sound Module mode), 'MC' (Normal mode) from a reply, or null when it is not the system name. */
export function modeOf(raw) {
  const p = raw ? parseDt1(raw, MODEL) : null;
  if (!p?.ok || p.addr.length !== 4 || p.addr.some((x, i) => x !== NAME[i]) || p.data.length < 2) return null;
  return String.fromCharCode(p.data[0], p.data[1]);
}
/** One read of the mode through the client's queue: 'GS', 'MC' or null (no answer within `timeout` ms). */
export async function readMode(client, dev = 0x10, timeout = MODE_TIMES.read) {
  let mode = null;
  try {
    await client.request(Uint8Array.from(modeRequest(dev)), {
      collect: (m, r) => { const x = modeOf(r ?? m?.raw); if (x) { mode = x; return true; } return false; },
      complete: (list) => list.length >= 1, quiet: 50, resolveOnQuiet: true, timeout,
    });
  } catch { /* no answer */ }
  return mode;
}
/** Wait (through the client) until the unit reads `want`; ms it took, or null when it did not within `within` ms. */
export async function waitMode(client, dev, want, { within = MODE_TIMES.enter, wait = sleep, now = () => performance.now() } = {}) {
  const t0 = now();
  for (let i = 0; i < 40 && now() - t0 < within; i++) {
    if ((await readMode(client, dev)) === want) return Math.round(now() - t0);
    await wait(100);
  }
  return null;
}
/**
 * Wait until the client has sent and heard everything queued (a read in flight goes first) and the reads the editor
 * makes as it opens (g.loadingStandard: System, Parts, Drum setup) are done; at most `ms`. onWait(): once, when it has
 * to wait.
 */
async function idle(client, wait, { g = null, ms = 30000, onWait = null } = {}) {
  const busy = () => (client.pending ?? 0) > 0 || !!g?.loadingStandard;
  if (busy()) onWait?.();
  for (let t = 0; busy() && t < ms; t += 50) await wait(50);
}
// the pattern parts' channels (R on 10, parts 1-7 on 1-7)
const PATTERN_CHANNELS = [9, 0, 1, 2, 3, 4, 5, 6];

/**
 * Send `back` ({ system, parts, master }: messages, roland-mc303.js soundModuleBack) through a job's io from `from` (a
 * performance.now() time): the part messages back to back, then the system messages BACK_TIMES.small ms apart (a
 * system message right before the part messages made the unit drop two of them: 2026-12-14 in the browser, the chorus
 * level then part R and part 1), the master messages not before `masterAt`. Each goes with a Web MIDI timestamp (not
 * slowed in a background tab); progress as they are due. Resolves when the last has gone.
 */
export async function sendBack(io, back, { from, masterAt = from, now = () => performance.now(), label = 'the sound module' } = {}) {
  const plan = [];
  let at = from;
  for (const m of back.parts ?? []) { plan.push([m, at]); at += wireMs(m) + BACK_TIMES.part; }
  // the drum maps after the parts (part R's image reloads MAP1 from its rhythm set), back to back
  for (const m of back.drums ?? []) { plan.push([m, at]); at += wireMs(m) + BACK_TIMES.part; }
  if (back.parts?.length && back.system?.length) at += BACK_TIMES.afterParts;
  for (const m of back.system ?? []) { plan.push([m, at]); at += wireMs(m) + BACK_TIMES.small; }
  if (back.master?.length) at = Math.max(at, masterAt);
  for (const m of back.master ?? []) { plan.push([m, at]); at += wireMs(m) + BACK_TIMES.small; }
  for (const [m, t] of plan) io.send(m, t);
  io.progress?.(0, plan.length, label);
  for (let i = 0; i < plan.length; i++) {
    const t = plan[i][1];
    if (t > now()) await io.until(t);
    io.progress?.(i + 1, plan.length, label);
  }
  if (at > now()) await io.until(at);
  return plan.length;
}

/** The block a MIDI channel (0-15) reaches in Sound Module mode (found on the unit, see above). */
export const smBlock = (ch) => (ch === 9 ? 9 : ch === 0 ? 8 : ch <= 6 ? ch + 9 : ch <= 8 ? ch - 7 : ch - 8);
// knob numbers (the OS's, F966A7) to TONE MODIFY NRPNs (LSB of NRPN 01 xx)
const NRPN = { 0: 0x08, 3: 0x20, 4: 0x21, 5: 0x63, 6: 0x64, 7: 0x66 };
// knobs 13-15: the CC1 controller's LFO1 pitch / TVF / TVA depth (40 2x 44-46)
const LFO_DEPTH = { 13: 0x44, 14: 0x45, 15: 0x46 };
// knob 16: the LFO wave (part byte 03, 1 SINE .. 6 TRIANGLE) to the part's LFO WAVE FORM (40 1x 39, 0-5)
const LFO_WAVE = 16;
// the setup byte of each knob number
export const KNOB_BYTE = { 13: 0, 14: 1, 15: 2, 16: 3, 3: 4, 4: 5, 5: 6, 6: 7, 7: 8, 0: 9 };

/** The messages that set knob `k` of the part on channel ch to `value` (knob 16, the LFO wave: 1-6, none outside). */
export function knobMessages(k, value, ch, dev = 0x10) {
  if (NRPN[k] != null) return [[0xb0 | ch, 99, 0x01], [0xb0 | ch, 98, NRPN[k]], [0xb0 | ch, 6, clampTm(value)]];
  if (LFO_DEPTH[k] != null) return [dt1(MODEL, dev, [0x00, 0x40, 0x20 | smBlock(ch), LFO_DEPTH[k]], [value & 127])];
  if (k === LFO_WAVE && value >= 1 && value <= 6) return [dt1(MODEL, dev, [0x00, 0x40, 0x10 | smBlock(ch), 0x39], [value - 1])];
  return [];
}

// the CC1 controller's LFO1 depths after MODE SET 00 (40 2x 44-46: 40h, 0, 0; the 48 bulk)
const LFO_DEFAULT = { 13: 0x40, 14: 0, 15: 0 };

/**
 * A part's setup (20 bytes) as the messages that set it on channel ch: the channel messages in the order of the OS's
 * opening events, then the DT1s (LFO depths that differ from Sound Module mode's, the LFO wave when not SINE, PANPOT RND). On the unit a CC
 * right after a DT1 was not always taken (a reverb level was lost): the DT1s come last.
 */
export function setupMessages(s, ch, dev = 0x10) {
  const c = 0xb0 | ch;
  const out = [[c, 121, 0], [c, 0, s[18] & 127], [c, 32, 0], [0xc0 | ch, s[19] & 127]];
  for (const k of [3, 4, 5, 6, 7, 0]) out.push(...knobMessages(k, s[KNOB_BYTE[k]], ch, dev));
  out.push([c, 101, 0], [c, 100, 0], [c, 6, Math.min(24, s[10] & 127)], [c, 38, 0], [c, 101, 127], [c, 100, 127]);
  out.push([c, 7, s[11] & 127]);
  // PANPOT 00 is RND (random): only the part's own parameter takes it (40 1x 1C), CC 10 would pan hard left
  if (s[12] !== 0) out.push([c, 10, s[12] & 127]);
  // CC 16, LFO MOD: the part's CC1 controller (on the unit it also sets 40 1x 31, TONE MODIFY 2, as the OS's own
  // opening events do)
  out.push([c, 5, s[13] & 127], [c, 65, s[14] & 127], [c, 91, s[15] & 127], [c, 93, s[16] & 127], [c, 16, s[17] & 127]);
  for (const k of [13, 14, 15]) if ((s[KNOB_BYTE[k]] & 127) !== LFO_DEFAULT[k]) out.push(...knobMessages(k, s[KNOB_BYTE[k]], ch, dev));
  if (s[KNOB_BYTE[LFO_WAVE]] !== 1) out.push(...knobMessages(LFO_WAVE, s[KNOB_BYTE[LFO_WAVE]], ch, dev));
  if (s[12] === 0) out.push(dt1(MODEL, dev, [0x00, 0x40, 0x10 | smBlock(ch), 0x1c], [0]));
  return out;
}

/**
 * The messages that make a pattern's named kit (pattern.drumKit.bytes) in MAP1 in Sound Module mode: part R's tone
 * (block 9: the kit's rhythm set, which clears the map) and the kit's own values; [] without a kit.
 */
export function kitPlayMessages(pattern, dev = 0x10, block = 9) {
  const bytes = pattern?.drumKit?.bytes;
  const kit = bytes ? kitFromMessages(splitSysex(bytes instanceof Uint8Array ? bytes : Uint8Array.from(bytes))) : null;
  return kit ? kitMessages({ ...kit, map: 0, block }, { dev, name: false }) : [];
}
const sameKit = (a, b) => (!a && !b) || (!!a && !!b && a.length === b.length && a.every((x, i) => x === b[i]));

/** The 20 setup bytes of a pattern part (pattern.setup: parts 1-7 then R, 20 bytes each), or null. */
export function partSetup(pattern, part) {
  const i = SETUP_PARTS.indexOf(part.key);
  if (!pattern?.setup || i < 0) return null;
  return pattern.setup.subarray ? pattern.setup.subarray(i * PSU.part, (i + 1) * PSU.part) : pattern.setup.slice(i * PSU.part, (i + 1) * PSU.part);
}

/**
 * After MODE SET 7F (sent so that it has arrived at modeAt): read the mode through a job's io until the unit answers in
 * Normal mode; the time of that answer, or null (no answer by MODE_TIMES.give, or the io cannot listen).
 */
async function untilNormal(io, dev, modeAt, now) {
  if (!io.waitFor) return null;
  await io.until(modeAt + MODE_TIMES.firstRead);
  for (let i = 0; i < 10 && now() < modeAt + MODE_TIMES.give; i++) {
    io.send(modeRequest(dev));
    const r = await io.waitFor((d) => modeOf(d) === 'MC', MODE_TIMES.read);
    if (r) return now();
    await io.wait(MODE_TIMES.every - MODE_TIMES.read > 0 ? MODE_TIMES.every - MODE_TIMES.read : 0);
  }
  return null;
}

/**
 * def.groove.preview for the MC-303. back(g, dev) -> { system, parts, master }: what puts the sound module back after
 * MODE SET 7F (roland-mc303.js soundModuleBack: the editor's copy where it differs from what the unit then holds);
 * done(g): after it (e.g. a read's put-back no longer due). Play: the editor's queued reads first, MODE SET 00 through
 * the client's queue, then the mode read until it says Sound Module mode (about 0.1 s; without an input port the old
 * 1.2 s wait), then the setup's messages with timestamps (channel messages 2 ms apart, a DT1 25 ms). Stop: putBack (a
 * background job of the device, groove-common.js): queued reads first, All Notes Off, MODE SET 7F, the mode read until
 * the unit answers in Normal mode (about 1.65 s), then `back`. stats: the last measured times ({ enter, back } ms).
 */
export function mc303Preview({ back = null, done = null, wait = sleep, modeWait = 1200, now = () => performance.now() } = {}) {
  const stats = { enter: null, back: null };
  const ofKnob = (ctl) => (typeof ctl === 'string' && ctl.startsWith('knob') ? Number(ctl.slice(4)) : null);
  const sendQueued = (api, m) => api.g.client.send(Uint8Array.from(m));
  // gap(m): ms after a message (the setup: DT1s 25 ms, channel messages 2 ms; a kit: back to back)
  const sendTimed = (api, msgs, gap = (m) => (m[0] === 0xf0 ? 25 : 2)) => {
    const c = api.g.client;
    let at = now() + 10;
    for (const m of msgs) {
      if (c.sendAt) c.sendAt(Uint8Array.from(m), at); else c.sendNow(Uint8Array.from(m));
      at += gap(m);
    }
    return Math.max(0, at - now());
  };
  return {
    // the transport's two choices in the MC-303's words (row 56g: say what each plays); song: on the Song page
    label: ({ song }) => (song ? 'Editor plays (your song, through the MC-303\'s sounds)' : 'Editor plays (your edits, through the MC-303\'s sounds)'),
    unitLabel: ({ song }) => (song ? 'MC-303 plays (the song or pattern selected on it)' : 'MC-303 plays (the pattern selected on it)'),
    labelTitle: 'The editor plays what you see, edits not sent included, through the MC-303\'s sound module (Sound Module mode: its own sequencer is off meanwhile). Stop puts its sounds back (2-3 s); its Sync Mode stays INT and Sync Out OFF (Sound Module mode sets them; no MIDI message can set them back).',
    unitTitle: 'Start and Stop go to the MC-303\'s own sequencer: it plays the pattern or song selected on its panel, as stored in it (the editor cannot select it). Needs Sync Mode REMOTE.',
    note: 'Editor plays: the MC-303 plays the pattern as it is edited, in its Sound Module mode (its own sequencer is off meanwhile; its parts take the pattern\'s tones, levels and knobs). Stop puts it back in its pattern mode with the sound settings the editor holds (2-3 s, also when you go to another page); should it stay in Sound Module mode, switch it off and on. Sound Module mode also sets the MC-303\'s Sync Mode to INT and Sync Out to OFF (its own stored settings, which no MIDI message reads or sets): set them again at the unit before MC-303 plays. MC-303 plays: Start and Stop go to its own sequencer, which plays the pattern or song selected on its panel, as stored in it.',
    // row 56i: what Sound Module mode changes for good, shown while Editor plays is chosen and said again after Stop
    warning: smWarning,
    putBackWords: PUT_BACK_WORDS,
    preparing: 'Setting up the MC-303 to play the pattern',
    stats,
    // current(): false once the user stopped (or played again) meanwhile: nothing more is sent (returns false when
    // the mode was not switched, so nothing needs putting back)
    async prepare(api, pattern, { current = () => true } = {}) {
      const c = api.g.client, dev = api.ctx.deviceId;
      // the editor's queued reads go first: one answered in Sound Module mode would read that mode's values
      await idle(c, wait, { g: api.g, onWait: () => api.g.setBusy?.(1, 'Setting up the MC-303 to play: waiting for the editor\'s reads to end') });
      if (!current()) return false;
      await sendQueued(api, dt1(MODEL, dev, MODE_SET, [0x00]));
      if (c.canHear === false || !c.request) await wait(modeWait);
      else {
        const t = await waitMode(c, dev, 'GS', { wait, now });
        if (t == null) throw new Error('The MC-303 did not answer in its Sound Module mode. Check that its MIDI OUT reaches the input selected on the Connect page, then press Stop (it puts the MC-303 back) and Play again.');
        stats.enter = t;
      }
      if (!current()) return true;
      const msgs = pattern.parts.flatMap((part) => { const s = partSetup(pattern, part); return s && part.channel != null ? setupMessages(s, part.channel, dev) : []; });
      await wait(sendTimed(api, msgs) + 50);
      // the pattern's named kit, now that part R's rhythm set is loaded
      const kit = kitPlayMessages(pattern, dev);
      if (kit.length) await wait(sendTimed(api, kit, (m) => wireMs(m) + 1) + 20);
      return true;
    },
    // Stop: a background job (groove-common.js): the editor's queued reads first (none is answered in the 1.65 s after
    // MODE SET 7F), what was sent ahead has played, All Notes Off on the pattern channels, MODE SET 7F, the mode read
    // until the unit answers again, then what differs from the editor's copy (see the header)
    putBack(api) {
      const g = api.g, dev = api.ctx.deviceId, c = g.client;
      return async (io) => {
        if (c) await idle(c, io.wait, { g });
        await io.wait(150);
        let at = now() + 5;
        for (const ch of PATTERN_CHANNELS) { io.send([0xb0 | ch, 123, 0], at); at += 2; }
        io.send(dt1(MODEL, dev, MODE_SET, [0x7f]), at);
        const modeAt = at + wireMs(dt1(MODEL, dev, MODE_SET, [0x7f]));
        // not before 1.2 s (row 56c, Sync Mode INT), nor before the unit answers again (about 1.65 s in REMOTE)
        let from = modeAt + BACK_TIMES.mode;
        const ready = c?.canHear === false ? null : await untilNormal(io, dev, modeAt, now);
        if (ready != null) { from = Math.max(from, ready + 20); stats.back = Math.round(ready - modeAt); }
        await sendBack(io, back ? back(g, dev) : {}, { from, masterAt: Math.max(from, modeAt + BACK_TIMES.master), now, label: 'MC-303 sound module' });
        done?.(g);
      };
    },
    // a song step with another pattern: a part's sound set as its setup (the OS's opening events), only where it differs
    // from the pattern before (a whole setup is about 90 bytes on the MIDI cable: about 30 ms a part)
    // (row 56e) part R: then the step's named kit where its setup or kit changes; a step without a kit after one with
    // a kit and the same setup: part R's tone again (the set's own values)
    setup: (part, pattern, ch, prev) => {
      const s = partSetup(pattern, part);
      if (!s) return [];
      const before = prev ? partSetup(prev, part) : null;
      const same = !!before && before.length === s.length && before.every((x, i) => x === s[i]);
      const out = same ? [] : setupMessages(s, ch);
      if (part.key === 'R') {
        const kit = pattern.drumKit?.bytes ?? null, was = prev?.drumKit?.bytes ?? null;
        if (kit && !(same && sameKit(kit, was))) out.push(...kitPlayMessages(pattern, 0x10, smBlock(ch)));
        else if (!kit && was && same) out.push(dt1(MODEL, 0x10, [0x00, 0x40, 0x10 | smBlock(ch), 0x00], [s[18] & 127, s[19] & 127]));
      }
      return out;
    },
    knob: (part, ctl, value, ch) => { const k = ofKnob(ctl); return k == null ? null : knobMessages(k, value, ch); },
    // the top of each pass: knobs the part moves go back to the pattern's setup (the OS's opening knob events)
    start: (part, pattern, ch) => {
      const s = partSetup(pattern, part);
      if (!s || ch == null) return [];
      const moved = new Set(pattern.events.filter((e) => e.part === part.key && ofKnob(e.ctl) != null).map((e) => ofKnob(e.ctl)));
      return [...moved].flatMap((k) => (KNOB_BYTE[k] != null ? knobMessages(k, s[KNOB_BYTE[k]], ch) : []));
    },
  };
}
