// language: JavaScript (ESM), file: index.js, runtime: Node.js 22+ (Termux/Android)
// 🦅 فالكون — لوحة تحكم واتساب متعددة الأرقام + أوامر من أي شات:
//   بروفايل | معلومات | عرض | حذف | معدل | ارسال | ايقاف | بلوك | بنج | اوامر
import { manager } from './src/accounts.js';
import { startWebServer } from './web/server.js';
import { BOT_TITLE } from './src/branding.js';
import { runtime } from './src/runtime.js';

process.on('unhandledRejection', (err) => {
  console.error('[unhandledRejection]', err?.message || err);
});

console.log('Falcon — WhatsApp command tool + control panel');
runtime.phone = null;

await manager.init();
const web = await startWebServer({ manager });
console.log('Open the dashboard URL above in your browser. It manages all linked accounts.');
console.log('To open it from another device on the same network: WA_WEB_HOST=0.0.0.0 node index.js');

export { manager, web };
