// An editor whose facts come from someone's published work thanks them on the Connect page (the user, 2026-12-29).
import { test } from 'node:test';
import assert from 'node:assert/strict';

const FILES = ['akai-ewi4000s', 'digitech-gnx3', 'digitech-gnx3000', 'digitech-gnx4', 'digitech-rp500', 'mutable-instruments-ambika', 'mutable-instruments-shruthi-1', 'roland-fp30', 'roland-jd08', 'roland-jx08', 'roland-p6', 'roland-s1', 'roland-system8', 'schmidt-eightvoice', 'sequential-prophet-600-gligli', 'sonic-potions-lxr', 'synthstrom-deluge', 'teenage-op1', 'twisted-electrons-therapsid'];

test('editors that rely on published projects thank them', async () => {
  for (const f of FILES) {
    const d = (await import(`../js/devices/defs/${f}.js`)).default;
    const list = [].concat(d.credits ?? []);
    assert.ok(list.length, f);
    assert.ok(list.some((c) => /thank/i.test(c.text ?? c)), f);
    for (const c of list) if (c.href) assert.match(c.href, /^https:\/\//, f);
  }
});
