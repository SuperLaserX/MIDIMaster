// "Hardware verified": the editors checked on a real unit (queue row 63). The list is js/devices/levels.js
// HARDWARE_VERIFIED (id -> a check, or a list of checks); this module reads it for the front page, the Connect page,
// the README and STATUS, and turns a passed "Run tests" report into a check the author can add to the list
// (intdocs/HARDWARE_VERIFIED.md has the steps).
//
// A check: { by, date, unit, how, who?, report? }
//   by      'author': on the author's own unit; 'user report': a user's passed device tests (Run tests, Connect page)
//   date    the day of the last check, YYYY-MM-DD
//   unit    the model (and OS) it ran on, e.g. 'SYSTEM-8 (OS 1.32)'
//   how     what was checked, one plain line
//   who     user reports only: the name the user agreed to be credited with; left out, the tag says "a user"
//   report  user reports only: the report's file name (the file is kept out of git)
//
// No UI and no network here: the pages draw the tag (VERIFIED_TAG with verifiedLine as its tooltip).

import * as levels from './levels.js'; // a namespace import: while levels.js has no list, nothing is verified
import { identityInfo } from '../core/midi/describe.js';

/** The tag's text on the front page and the Connect page. */
export const VERIFIED_TAG = 'Hardware verified';
/** Who a check is by. */
export const VERIFIED_BY = ['author', 'user report'];

const LIST = () => levels.HARDWARE_VERIFIED || {};

/** Every check of an editor on hardware, as listed: [{by, date, unit, how, who?, report?}]. */
export function hardwareChecks(id, list = LIST()) {
  const v = id && Object.hasOwn(list, id) ? list[id] : null;
  return !v ? [] : Array.isArray(v) ? v : [v];
}

/** The check the tag shows (the first listed), or null. */
export const hardwareVerified = (id, list) => hardwareChecks(id, list)[0] || null;

/** The ids of every editor checked on hardware. */
export const hardwareVerifiedIds = (list = LIST()) => Object.keys(list).filter((id) => hardwareChecks(id, list).length);

/** The tag's tooltip, one plain line: who checked it, on what, when and how ('' when not verified). */
export function verifiedLine(id, list) {
  const [c, ...more] = hardwareChecks(id, list);
  if (!c) return '';
  const on = c.by === 'author' ? `the author's ${c.unit || 'unit'}` : `${c.who || 'a user'}'s ${c.unit || 'unit'} (device tests)`;
  const also = more.length ? ` Also confirmed ${more.length === 1 ? 'once more' : `${more.length} more times`}.` : '';
  return `Checked on ${on}, ${c.date}: ${String(c.how || '').replace(/\.$/, '')}.${also}`;
}

// ------------------------------------------------------------ a self-test report as a hardware confirmation

const hex = (b) => Array.from(b || [], (x) => x.toString(16).padStart(2, '0').toUpperCase()).join(' ');

/** The firmware a report's identity reply names: {version: 'hex bytes' | null, text: the editor's reading | null}, or null. */
export function reportFirmware(report, sysex = '') {
  const reply = report?.identity?.reply;
  if (!reply) return null;
  let version = null;
  try {
    const bytes = reply.split(/\s+/).filter(Boolean).map((x) => parseInt(x, 16));
    const v = identityInfo(bytes, sysex).version;
    version = v?.length ? hex(v) : null;
  } catch { /* an odd reply: the raw bytes stay in the report */ }
  return { version, text: report.identity.text || null };
}

/**
 * Whether a device-test report (js/devices/generic/selftest.js) confirms its editor on hardware:
 * {result: 'pass' | 'check' | 'fail', reasons: [text]}.
 *   fail: a simulated device answered (demo), the tests were stopped, a test failed, nothing was read, or a read
 *         got no reply. Such a report never marks an editor.
 *   check: tests to check (warnings), the write tests were offered and not run, or tests were skipped because they
 *          need a button on the unit (obj.readNeedsButton): the author decides.
 *   pass: every read passed, read back the same, and every write test offered ran and passed.
 */
export function confirmation(report) {
  const res = report?.results || [];
  const t = report?.totals || {};
  const fail = [];
  if (report?.device?.demo) fail.push('a simulated device answered (demo mode)');
  if (report?.stopped) fail.push('the tests were stopped');
  if (t.fail) fail.push(`${t.fail} failed`);
  if (!res.some((x) => /^read:/.test(x.key) && x.status === 'pass')) fail.push('nothing was read from the device');
  const silent = res.filter((x) => x.status === 'none' && x.key !== 'identity').length;
  if (silent) fail.push(`${silent} without a reply`);
  const check = [];
  if (t.warn) check.push(`${t.warn} to check`);
  const declined = res.filter((x) => x.writes && x.status === 'skip' && /^not run/.test(x.detail || '')).length;
  if (report?.options?.writesOffered && !report.options.writes) check.push('the write tests were not run');
  else if (declined) check.push(`${declined} write test${declined > 1 ? 's' : ''} not run`);
  // obj.readNeedsButton (generic/selftest.js): reads the unit sends only from its panel were skipped
  const buttons = res.filter((x) => x.status === 'skip' && x.button).length;
  if (buttons) check.push(`${buttons} test${buttons > 1 ? 's' : ''} skipped: a button on the unit is needed`);
  return { result: fail.length ? 'fail' : check.length ? 'check' : 'pass', reasons: fail.length ? fail : check };
}

/** What the passed tests covered, for the entry's `how`: "3 objects read and read back, a bank of names, ...". */
function covered(report) {
  const res = report.results || [];
  const ok = (re) => res.filter((x) => re.test(x.key) && x.status === 'pass').length;
  const n = (k, one, many) => (k === 1 ? one : `${k} ${many}`);
  const parts = [];
  const reads = ok(/^read:/);
  const back = ok(/^readback:/);
  if (reads) parts.push(`${n(reads, 'one object', 'objects')} read${back ? ' and read back' : ''}`);
  if (ok(/^names:/)) parts.push('a bank of names');
  const edits = ok(/^edit:/);
  if (edits) parts.push(`${n(edits, 'a live edit', 'live edits')} read back and put back`);
  const own = ok(/^def:/);
  if (own) parts.push(`${n(own, 'one check', 'checks')} of its own`);
  if (ok(/^identity$/)) parts.push('identity');
  return parts.join(', ');
}

/** The HARDWARE_VERIFIED check a report would add (for the author to review and paste), or null when it fails. */
export function confirmationEntry(report, { file = '' } = {}) {
  const c = report?.confirmation || confirmation(report);
  if (c.result === 'fail') return null;
  const fw = report.firmware;
  const model = report.device?.model || report.device?.title || report.device?.id;
  const os = fw?.text ? ` (${fw.text})` : fw?.version ? ` (identity version ${fw.version})` : '';
  return {
    by: 'user report',
    date: String(report.created || '').slice(0, 10),
    unit: `${model}${os}`,
    how: `device tests passed: ${covered(report) || 'see the report'}`,
    who: 'a user',
    ...(file ? { report: file } : {}),
  };
}

const q = (v) => `'${String(v).replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
/** A check as the line to paste into levels.js HARDWARE_VERIFIED. */
export const entryLine = (id, e) => `${q(id)}: { ${Object.entries(e).map(([k, v]) => `${k}: ${q(v)}`).join(', ')} },`;

/**
 * Adds what a hardware confirmation needs to a report from runSelfTests (in place; returns it): the device model, the
 * firmware from the identity reply, the editor's commit, whether write tests were offered, the result and, unless it
 * failed, the entry for the author. opts: {model, sysex, commit, writesOffered, file}.
 */
export function withConfirmation(report, { model = '', sysex = '', commit = null, writesOffered = false, file = '' } = {}) {
  report.app = { ...report.app, commit: commit || null };
  report.device = { ...report.device, model: model || report.device?.model || '' };
  report.options = { ...report.options, writesOffered: !!writesOffered };
  report.firmware = reportFirmware(report, sysex);
  report.confirmation = confirmation(report);
  const entry = confirmationEntry(report, { file });
  if (entry) report.confirmation.entry = entry;
  return report;
}

const RESULT = { pass: 'PASS', check: 'CHECK', fail: 'NOT A CONFIRMATION' };

/** The confirmation lines that head the report's text: device, firmware, editor, date, result (and the entry). */
export function confirmationText(report) {
  const c = report.confirmation || confirmation(report);
  const fw = report.firmware;
  const t = report.totals || {};
  const lines = [
    `Hardware confirmation: ${RESULT[c.result]}${c.reasons.length ? ` (${c.reasons.join('; ')})` : ''}`,
    `Device: ${report.device.title} (${report.device.id})${report.device.demo ? ', DEMO: simulated' : ''}`,
    `Firmware: ${fw ? [fw.text, fw.version ? `identity version ${fw.version}` : ''].filter(Boolean).join(', ') || 'identity reply without a version' : 'no identity reply'}`,
    `Editor: ${report.app.name} ${report.app.version}${report.app.commit ? `, commit ${report.app.commit}` : ''} (${report.device.editor})`,
    `Date: ${String(report.created || '').slice(0, 10)}`,
    `Result: ${t.pass} passed, ${t.warn} to check, ${t.fail} failed${t.none ? `, ${t.none} without reply` : ''}${t.skip ? `, ${t.skip} skipped` : ''}; write tests ${report.options?.writes ? 'run' : report.options?.writesOffered ? 'not run' : 'none'}`,
  ];
  if (c.entry) lines.push('For the author (js/devices/levels.js HARDWARE_VERIFIED):', `  ${entryLine(report.device.id, c.entry)}`);
  return lines.join('\n');
}
