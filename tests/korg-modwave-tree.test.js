// Korg modwave: the editor against the unit's own object trees (tools/korg/modwave_textcheck.mjs). Every editable
// leaf the unit showed (the Cassini tree read with its edit buffer, and the 197 probe trees each read right after a
// selector was set) is paired with the editor's parameter of the same unit path; the unit's integer and text are
// compared with p.get and the editor's text, its path with the object the editor sets live. Needs re/ (the unit's
// trees, git-ignored) and tools/: skipped without.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LIVE = path.join(ROOT, 're/korg/modwave/live71');
const TOOL = path.join(ROOT, 'tools/korg/modwave_textcheck.mjs');
const here = fs.existsSync(path.join(LIVE, 'tree/tree.json')) && fs.existsSync(path.join(LIVE, 'probe/run/probes.jsonl')) && fs.existsSync(TOOL);

test('modwave trees: every editable value the unit showed is the editor\'s, with the unit\'s integer and text', { skip: !here && 'the unit\'s trees (re/) or tools/ are not here' }, async () => {
  const { checkAll, summary } = await import(pathToFileURL(TOOL).href);
  const all = checkAll(LIVE);
  const tree = summary(all.slice(0, 1));
  const probes = summary(all.slice(1));
  // the Cassini tree: all but the Modulation Matrix page's rows (aliases of the routings), the lanes' solo steps (the
  // unit's state) and the multisample's layers, plus a handful the editor does not hold (the scale list's scale,
  // Overb's Reverb Time Seconds worked out from Size and Reverb Time, the unused Performance arpeggiator)
  assert.ok(tree.paired >= 6955, `Cassini: ${tree.paired} paired`);
  assert.equal(tree.uOk, tree.paired, 'Cassini: the unit\'s integers');
  assert.ok(tree.textOk >= tree.paired - 2, `Cassini: ${tree.paired - tree.textOk} texts differ (the portamento route's x1.4340)`);
  assert.equal(tree.notOnUnit, 0, 'Cassini: nothing shown the unit does not have');
  assert.ok(tree.by.other <= 4, `Cassini: ${tree.by.other} values not shown`);
  // the probe trees: a selector just set (defaults the buffer read at that moment may not hold yet: a new patch's)
  assert.ok(probes.trees >= 190, `${probes.trees} probe trees`);
  assert.ok(probes.paired >= 19400, `probe trees: ${probes.paired} paired`);
  assert.ok(probes.uOk >= probes.paired - 20, `probe trees: ${probes.paired - probes.uOk} integers differ`);
  assert.ok(probes.textOk >= probes.paired - 30, `probe trees: ${probes.paired - probes.textOk} texts differ`);
  assert.equal(probes.notOnUnit, 0, 'probe trees: nothing shown the unit does not have');
  // live editing: every paired value's object is the one the editor would set (p.unitPath; a routing's p.unitPathOf)
  assert.equal(tree.unitOk, tree.paired, 'Cassini: the unit paths');
  assert.equal(probes.unitOk, probes.paired, 'probe trees: the unit paths');
});
