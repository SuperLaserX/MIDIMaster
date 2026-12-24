// 1010music preset files (js/devices/defs/1010music-xml.js) against the blackbox's own OS 3.1.9: a file goes through the unit's loader and
// writer in the emulator (tools/1010music/blackbox.py) and must come back the same as the editor's own.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { child, childrenOf, node, parse, print } from '../js/devices/defs/1010music-xml.js';

const TOOL = 'tools/1010music/blackbox.py', IMAGE = 're/1010music/fw/blackbox-3.1.9/BLACKBOX.bin', WORK = 're/1010music/w';
const text = (b) => new TextDecoder().decode(b);
const cell = (attrs, params, ...rest) => node('cell', attrs, [node('params', params), ...rest]);
const sample = () => node('document', {}, [node('session', { version: 2 }, [
  cell({ row: 1, column: 2, layer: 0, filename: '.\\Kick & "Rim" <1>.wav', type: 'sample' }, { gaindb: -6000, pitch: 1200, panpos: -250, cellmode: 2, envrel: 777 },
    node('modsource', { dest: 'dualfilcutoff', src: 'midicc', mchan: 3, ccnum: 74, slot: 1, amount: -500 }), node('modsource', { dest: 'pitch', src: 'velocity', slot: 0, amount: 400 }),
    node('slices', {}, [node('slice', { pos: 0 }), node('slice', { pos: 4410 })])),
  cell({ row: 0, column: 1, layer: 1, seqsublayer: 2, type: 'noteseq' }, { notesteplen: 8, notestepcount: 32 },
    node('sequence', {}, [node('seqevent', { step: 3, chan: 256, type: 'note', strtks: 2890, pitch: 36, lencount: 1, lentks: 960, velocity: 99, cond: 50 })])),
  cell({ type: 'song' }, { globtempo: 133, swing: 60 }),
])]);

test('1010music preset files: read and written the same, other files refused', () => {
  const bytes = print(sample()), again = parse(bytes);
  assert.equal(text(print(again)), text(bytes));
  assert.equal(child(again, 'session').children[0].attrs.get('filename'), '.\\Kick & "Rim" <1>.wav');
  for (const bad of ['', 'RIFF', '<html></html>', text(bytes).slice(0, 700), '<document><session></document></session>']) assert.throws(() => parse(bad), /preset file/);
});

test('1010music preset files: the blackbox loads the file, keeps what it says and writes the same form', { skip: !existsSync(IMAGE) || !existsSync(TOOL) }, () => {
  const run = (bytes) => {
    mkdirSync(WORK, { recursive: true }); writeFileSync(`${WORK}/t-in.xml`, bytes);
    const r = spawnSync('python', [TOOL, 'resave', IMAGE, `${WORK}/t-in.xml`, `${WORK}/t-out.xml`], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    return readFileSync(`${WORK}/t-out.xml`);
  };
  const unit = run(print(sample())), doc = parse(unit);
  assert.ok(Buffer.from(print(doc)).equals(unit), 'byte for byte');
  const cells = childrenOf(child(doc, 'session'), 'cell');
  for (const want of child(sample(), 'session').children) {
    const got = cells.find((c) => ['type', 'row', 'column', 'layer', 'seqsublayer'].every((k) => !want.attrs.has(k) || c.attrs.get(k) === String(want.attrs.get(k))));
    assert.ok(got, `${want.attrs.get('type')} kept`);
    const inside = (a, b, where) => { for (const [k, v] of a.attrs) assert.equal(b?.attrs.get(k), String(v), `${where} ${k}`); a.children.forEach((c, i) => inside(c, b.children.filter((x) => x.name === c.name)[a.children.slice(0, i).filter((x) => x.name === c.name).length], `${where}/${c.name}`)); };
    inside(want, got, want.attrs.get('type'));
  }
  assert.ok(run(unit).equals(unit), 'its own file comes back unchanged');
});
