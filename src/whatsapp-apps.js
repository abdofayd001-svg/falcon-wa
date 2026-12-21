// language: JavaScript (ESM), file: src/whatsapp-apps.js, runtime: Node.js 20+
// اكتشاف نسخ واتساب المثبتة (الرسمية والمعدلة) ونوع الحساب تلقائياً.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const DEFAULT_PACKAGES = ['com.whatsapp.w4b', 'com.whatsapp'];
let cache = { at: 0, packages: [] };
const CACHE_MS = 60 * 1000;
const ownNumberCache = new Map();

function validPackage(name) {
  return typeof name === 'string' && /^[A-Za-z0-9._]+$/.test(name) && /whatsapp/i.test(name);
}

function envPackages() {
  const raw = process.env.WA_ROOT_PACKAGES || process.env.WA_WHATSAPP_PACKAGES || '';
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(validPackage);
}

async function discoverPackages() {
  const now = Date.now();
  if (cache.packages.length && now - cache.at < CACHE_MS) return cache.packages;

  // كل نسخ واتساب (الرسمية/GB/VS/Yo/FM...) بتحتفظ بقاعدة msgstore.db في نفس المكان
  const cmd = `for d in /data/user/0/*; do [ -f "$d/databases/msgstore.db" ] && basename "$d"; done 2>/dev/null`;
  let found = [];
  try {
    const { stdout } = await execFileAsync('su', ['-c', cmd], { timeout: 8000, maxBuffer: 1024 * 1024 });
    found = String(stdout)
      .split(/\s+/)
      .map((s) => s.trim())
      .filter(validPackage);
  } catch {}

  // لو مفيش روت، نحاول pm list packages (بيفيد في اكتشاف النسخ المثبتة)
  if (!found.length) {
    for (const cmd of [['su', ['-c', 'pm list packages']], ['pm', ['list', 'packages']]]) {
      try {
        const { stdout } = await execFileAsync(cmd[0], cmd[1], { timeout: 8000, maxBuffer: 1024 * 1024 });
        found = String(stdout)
          .split(/\s+/)
          .map((s) => s.replace(/^package:/, '').trim())
          .filter(validPackage);
        if (found.length) break;
      } catch {}
    }
  }

  found = [...new Set(found)];
  cache = { at: now, packages: found };
  return found;
}

function sortPackages(list) {
  return [...new Set(list)].sort((a, b) => {
    const score = (p) => (/w4b|business|biz/i.test(p) ? 0 : /whatsapp/i.test(p) ? 1 : 2);
    return score(a) - score(b);
  });
}


async function suCatText(file, timeout = 5000) {
  try {
    const { stdout } = await execFileAsync('su', ['-c', `cat '${String(file).replace(/'/g, `'\\''`)}'`], {
      timeout,
      maxBuffer: 512 * 1024,
    });
    return String(stdout || '');
  } catch {
    return '';
  }
}

/** رقم الحساب المسجل داخل نسخة واتساب معينة (من shared_prefs) */
async function packageOwnNumber(pkg) {
  if (ownNumberCache.has(pkg)) return ownNumberCache.get(pkg);
  const base = `/data/user/0/${pkg}/shared_prefs`;
  let number = null;

  const lacrima = await suCatText(`${base}/lacrima.xml`);
  const waxl = lacrima.match(/waxl_user_id\">([^<]+)</i);
  if (waxl) {
    const digits = String(waxl[1]).split(':')[0].replace(/\D/g, '');
    if (digits.length >= 8 && digits.length <= 15) number = digits;
  }

  if (!number) {
    const migration = await suCatText(`${base}/migration_export.xml`);
    const owner = migration.match(/prefetched\/owner\">([^<]+)</i);
    if (owner) {
      const digits = String(owner[1]).split('@')[0].replace(/\D/g, '');
      if (digits.length >= 8 && digits.length <= 15) number = digits;
    }
  }

  ownNumberCache.set(pkg, number);
  return number;
}

function isBusinessPackage(pkg) {
  return /w4b|business|biz/i.test(pkg);
}

/** نوع الحساب لرقم معين: بندور على الرقم داخل نسخ واتساب المثبتة */
export async function detectAccountModeForPhone(phone) {
  const explicit = String(process.env.WA_ACCOUNT || '').toLowerCase();
  if (explicit === 'smb' || explicit === 'personal') return explicit;
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return detectAccountMode();

  const packages = await discoverPackages();
  for (const pkg of packages) {
    const own = await packageOwnNumber(pkg);
    if (own && (own === digits || own.endsWith(digits) || digits.endsWith(own))) {
      return isBusinessPackage(pkg) ? 'smb' : 'personal';
    }
  }
  return detectAccountMode();
}

/** باكدجات واتساب المتاحة للاسترجاع بالروت */
export async function getRootPackages() {
  const env = envPackages();
  if (env.length) return sortPackages(env);
  const found = await discoverPackages();
  return found.length ? sortPackages(found) : DEFAULT_PACKAGES;
}

/** نوع الحساب الافتراضي: smb لو فيه نسخة Business، وإلا personal */
export async function detectAccountMode() {
  const explicit = String(process.env.WA_ACCOUNT || '').toLowerCase();
  if (explicit === 'smb' || explicit === 'personal') return explicit;
  const found = await discoverPackages();
  if (!found.length) return 'personal';
  if (found.some((p) => /w4b|business|biz/i.test(p))) return 'smb';
  return 'personal';
}

export async function getInstalledWhatsAppApps() {
  return sortPackages(await discoverPackages());
}
