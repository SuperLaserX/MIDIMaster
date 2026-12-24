// Makers' firmware files for tests that compare with them: read where they are kept (MIDIMASTER_FIRMWARES, or Z:/firmwares), never copied.
import { existsSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { BytesSource } from '../../js/core/disk/source.js';
import { readZip } from '../../js/core/disk/zip.js';

const ROOT = process.env.MIDIMASTER_FIRMWARES ?? 'Z:/firmwares';
/** The files as firmware-presets.js takes them, or null when one is not here (skip the test then). */
export function firmware(...paths) {
  const all = paths.map((p) => join(ROOT, p));
  return all.every((p) => existsSync(p)) ? all.map((p) => ({ name: basename(p), bytes: new Uint8Array(readFileSync(p)) })) : null;
}
/** One file of an archive, for an archive that holds several versions. */
export async function member(files, name) {
  const z = await readZip(new BytesSource(files[0].bytes, files[0].name)), e = z.entries.find((x) => basename(x.name) === name);
  return [{ name, bytes: await z.read(e) }];
}
export const NO_FIRMWARE = 'no firmware file here';
