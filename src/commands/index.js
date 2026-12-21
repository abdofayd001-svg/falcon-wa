// language: JavaScript (ESM), file: src/commands/index.js, runtime: Node.js 20+
import profile from './profile.js';
import info from './info.js';
import viewonce from './viewonce.js';
import del from './delete.js';
import edit from './edit.js';
import send from './send.js';
import stop from './stop.js';
import block from './block.js';
import ping from './ping.js';
import help from './help.js';

// كل أمر جديد بيتضاف هنا: ملف في نفس الفولدر + سطر في المصفوفة
export const commands = [profile, info, viewonce, del, edit, send, stop, block, ping, help];
