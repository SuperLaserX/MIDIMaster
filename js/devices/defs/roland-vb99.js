// Roland VB-99: V-Bass system. The editor is shared by the VG-99 and the VB-99: roland-vg-common.js.
import { vgDef } from './roland-vg-common.js';
import * as fw from './roland-vb99-fw.js';

export const MODEL = [0x00, 0x00, 0x1d];
const { def, T } = vgDef({
  id: 'vb99', name: 'VB-99', model: MODEL, family: 0x1d, fw, instrument: 'Bass',
  setup: [{ name: 'DEVICE ID', value: '1', need: 'every message of this editor.', required: true, more: 'DEVICE ID 1 is SysEx device ID 0 on this page. For another number, set one less here.' }],
});
export default def;
export const _test = T;
