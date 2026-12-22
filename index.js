// language: JavaScript (ESM), file: index.js, runtime: Node.js 22+ (Termux/Android)
// Falcon — multi-account WhatsApp control panel + chat commands.
// Commands: profile | info | viewonce | delete | edit | send | stop | block | ping | help
import fs from 'node:fs';
import path from 'node:path';
import { manager } from './src/accounts.js';
import { startWebServer } from './web/server.js';
import { runtime } from './src/runtime.js';
import { DATA_DIR } from './src/config.js';
import { toEnglish } from './src/i18n.js';

// Keep all terminal output in English, even when the bot language is Arabic.
for (const level of ['log', 'info', 'warn', 'error']) {
  const original = console[level].bind(console);
  console[level] = (...args) => original(...args.map((arg) => (typeof arg === 'string' ? toEnglish(arg) : arg)));
}

const PID_FILE = path.join(DATA_DIR, 'falcon.pid');
let web = null;
let shuttingDown = false;

function acquireLock() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    if (fs.existsSync(PID_FILE)) {
      const oldPid = Number(String(fs.readFileSync(PID_FILE, 'utf8')).trim());
      if (oldPid && oldPid !== process.pid) {
        let alive = false;
        try {
          process.kill(oldPid, 0);
          alive = true;
        } catch (err) {
          if (err?.code === 'EPERM') alive = true;
        }
        if (alive) {
          try {
            const cmd = fs.readFileSync(`/proc/${oldPid}/cmdline`, 'utf8');
            if (cmd && !/index\.js/.test(cmd)) alive = false;
          } catch {}
        }
        if (alive) {
          console.error(`[START] Falcon is already running (PID ${oldPid}).`);
          console.error(`[START] Stop the running instance first: kill ${oldPid}`);
          return false;
        }
      }
    }
    fs.writeFileSync(PID_FILE, String(process.pid));
  } catch (err) {
    console.warn(`[START] Could not write PID lock: ${err?.message || err}`);
  }
  return true;
}

function releaseLock() {
  try {
    if (!fs.existsSync(PID_FILE)) return;
    const cur = Number(String(fs.readFileSync(PID_FILE, 'utf8')).trim());
    if (cur === process.pid) fs.unlinkSync(PID_FILE);
  } catch {}
}

async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[STOP] Received ${signal} — shutting down Falcon...`);
  try { web?.server?.close?.(); } catch {}
  try { await manager.shutdown(); } catch {}
  releaseLock();
  process.exit(0);
}

process.on('unhandledRejection', (err) => {
  console.error('[unhandledRejection]', err?.message || err);
});
process.on('uncaughtException', (err) => {
  console.error('[uncaughtException]', err?.stack || err?.message || err);
});
process.on('warning', (warn) => {
  if (warn?.name === 'DeprecationWarning') return;
  console.warn(`[warning] ${warn?.message || warn}`);
});
process.on('SIGINT', () => { void shutdown('SIGINT'); });
process.on('SIGTERM', () => { void shutdown('SIGTERM'); });
process.on('exit', releaseLock);

if (!acquireLock()) {
  process.exit(3);
}

console.log('Falcon — WhatsApp command tool + control panel');
runtime.phone = null;

await manager.init();
web = await startWebServer({ manager });
console.log('Open the dashboard URL above in your browser. It manages all linked accounts.');
console.log('To open it from another device on the same network: WA_WEB_HOST=0.0.0.0 node index.js');

export { manager, web };
