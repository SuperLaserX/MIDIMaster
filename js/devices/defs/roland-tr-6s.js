// Roland TR-6S: the editor. The TR-6S takes the TR-8S's messages (one model ID, one parameter map, one set of block
// commands), so its pages are the TR-8S's, made for its six instruments (roland-tr-models.js TR6S, roland-tr-8s.js
// makeEditor). What is known and from where: docs/devices/roland-tr-6s.md. Its program is encrypted and was not
// decrypted: the editor stands on Roland's TR Editor (read, not run) and the factory memory in the update. No TR-6S
// was at hand.

import { makeEditor } from './roland-tr-8s.js';
import { TR6S } from './roland-tr-models.js';

const editor = makeEditor(TR6S);
export const { _test } = editor;
export default editor.def;
