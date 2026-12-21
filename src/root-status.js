// language: JavaScript (ESM), file: src/root-status.js, runtime: Node.js 20+
// فحص سريع لحالة الروت من تيرمكس (su -c id -u) مع كاش قصير للوحة التحكم.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
let cache = { at: 0, active: false, error: null };

export async function checkRoot({ fresh = false } = {}) {
  const ttl = cache.active ? 1500 : 4000;
  if (!fresh && cache.at && Date.now() - cache.at < ttl) return { ...cache };

  let active = false;
  let error = null;
  try {
    const { stdout } = await execFileAsync('su', ['-c', 'id -u'], { timeout: 5000, maxBuffer: 64 * 1024 });
    active = String(stdout).trim() === '0';
    if (!active) error = 'su returned a non-root uid';
  } catch (err) {
    error = err?.killed ? 'root check timed out' : err?.message || String(err);
  }
  cache = { at: Date.now(), active, error };
  return { ...cache };
}
