// language: JavaScript (ESM), file: src/whatsapp-apps.js, runtime: Node.js 20+
// اكتشاف نسخ واتساب المثبتة (الرسمية والمعدلة) ونوع الحساب تلقائياً.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const DEFAULT_PACKAGES = ['com.whatsapp.w4b', 'com.whatsapp'];
const CACHE_MS = 60 * 1000;
let cache = { at: 0, packages: [] };
const ownNumberCache = new Map();
let rootCache = { at: 0, checked: false, active: false };

function validPackage(name) {
  return typeof name === 'string'
    && /^[A-Za-z0-9._]+$/.test(name)
    && /(whats|w4b|yowa|business)/i.test(name);
}

function envPackages() {
  const raw = process.env.WA_ROOT_PACKAGES || process.env.WA_WHATSAPP_PACKAGES || '';
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(validPackage);
}

export function isBusinessPackage(pkg) {
  return /(w4b|business|biz|smb|enterprise)/i.test(String(pkg || ''));
}

async function hasRoot() {
  const now = Date.now();
  if (rootCache.checked && now - rootCache.at < 30000) return rootCache.active;
  let active = false;
  try {
    const { stdout } = await execFileAsync('su', ['-c', 'id -u'], { timeout: 4000, maxBuffer: 64 * 1024 });
    active = String(stdout).trim() === '0';
  } catch {
    active = false;
  }
  rootCache = { at: now, checked: true, active };
  return active;
}

async function listInstalledPackages() {
  for (const [bin, args] of [['pm', ['list', 'packages']], ['su', ['-c', 'pm list packages']]]) {
    try {
      const { stdout } = await execFileAsync(bin, args, { timeout: 8000, maxBuffer: 4 * 1024 * 1024 });
      const found = String(stdout || '')
        .split(/\s+/)
        .map((s) => s.replace(/^package:/, '').trim())
        .filter(validPackage);
      if (found.length) return [...new Set(found)];
    } catch {}
  }
  return [];
}

async function discoverPackages() {
  const now = Date.now();
  if (cache.packages.length && now - cache.at < CACHE_MS) return cache.packages;

  const installed = await listInstalledPackages();
  const root = await hasRoot();
  let found = [];

  if (root && installed.length) {
    // Check only the installed WhatsApp variants instead of scanning every app data folder.
    const safeList = installed.filter(validPackage).join(' ');
    const cmd = `for p in ${safeList}; do [ -f "/data/user/0/$p/databases/msgstore.db" ] && echo "$p"; done 2>/dev/null`;
    try {
      const { stdout } = await execFileAsync('su', ['-c', cmd], { timeout: 8000, maxBuffer: 512 * 1024 });
      found = String(stdout || '').split(/\s+/).map((s) => s.trim()).filter(validPackage);
    } catch {}
  }

  if (!found.length && root) {
    // Fallback for unusual package names that do not match the installed-package filter.
    const cmd = `for d in /data/user/0/*; do p=\${d##*/}; case "$p" in *whats*|*w4b*|*yowa*|*gb*) [ -f "$d/databases/msgstore.db" ] && echo "$p";; esac; done 2>/dev/null`;
    try {
      const { stdout } = await execFileAsync('su', ['-c', cmd], { timeout: 8000, maxBuffer: 512 * 1024 });
      found = String(stdout || '').split(/\s+/).map((s) => s.trim()).filter(validPackage);
    } catch {}
  }

  if (!found.length) found = installed;

  found = [...new Set(found)];
  cache = { at: now, packages: found };
  return found;
}

function sortPackages(list) {
  return [...new Set(list)].sort((a, b) => {
    const score = (p) => (isBusinessPackage(p) ? 0 : /whats/i.test(p) ? 1 : 2);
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

async function suReadPrefs(pkg) {
  const base = `/data/user/0/${pkg}/shared_prefs`;
  const cmd = [
    `cd '${base}' 2>/dev/null || exit 0`,
    `for f in lacrima.xml migration_export.xml *_preferences_light.xml *_preferences.xml; do`,
    `  [ -f "$f" ] || continue`,
    `  grep -hoE '(waxl_user_id|prefetched/owner|registration_jid|saved_user_before_logout|registration_pn|pref_phone_number_of_logged_out_user|phone_number)[^<]{0,100}' "$f" 2>/dev/null | head -30`,
    `  grep -hoE 'phone_number&quot;:&quot;[0-9]{8,15}' "$f" 2>/dev/null | head -5`,
    `done`,
  ].join('\n');
  try {
    const { stdout } = await execFileAsync('su', ['-c', cmd], { timeout: 8000, maxBuffer: 512 * 1024 });
    return String(stdout || '');
  } catch {
    return '';
  }
}

function extractPhone(text) {
  if (!text) return null;
  const patterns = [
    /waxl_user_id[^>]*>\s*(\d{8,15})/i,
    /prefetched\/owner[^>]*>\s*(\d{8,15})/i,
    /registration_jid[^>]*>\s*(\d{8,15})/i,
    /saved_user_before_logout[^>]*>\s*(\d{8,15})/i,
    /registration_pn[^>]*>\s*(\d{8,15})/i,
    /phone_number(?:&quot;|")\s*:\s*(?:&quot;|")(\d{8,15})/i,
  ];
  for (const re of patterns) {
    const m = text.match(re);
    if (m) return m[1];
  }
  return null;
}

/** رقم الحساب المسجل داخل نسخة واتساب معينة (من shared_prefs) */
async function packageOwnNumber(pkg) {
  if (ownNumberCache.has(pkg)) return ownNumberCache.get(pkg);
  let number = null;

  // Primary source: lacrima.xml + migration_export.xml
  const lacrima = await suCatText(`/data/user/0/${pkg}/shared_prefs/lacrima.xml`);
  const waxl = lacrima.match(/waxl_user_id[^>]*>\s*([^<]+)</i);
  if (waxl) {
    const digits = String(waxl[1]).split(':')[0].replace(/\D/g, '');
    if (digits.length >= 8 && digits.length <= 15) number = digits;
  }

  if (!number) {
    const migration = await suCatText(`/data/user/0/${pkg}/shared_prefs/migration_export.xml`);
    const owner = migration.match(/prefetched\/owner[^>]*>\s*([^<]+)</i);
    if (owner) {
      const digits = String(owner[1]).split('@')[0].replace(/\D/g, '');
      if (digits.length >= 8 && digits.length <= 15) number = digits;
    }
  }

  // Fallback: registration prefs used by official and modified WhatsApp builds
  if (!number) {
    number = extractPhone(await suReadPrefs(pkg));
  }

  ownNumberCache.set(pkg, number);
  return number;
}

/** نوع الحساب لرقم معين: بندور على الرقم داخل نسخ واتساب المثبتة */
export async function detectAccountModeForPhone(phone) {
  const explicit = String(process.env.WA_ACCOUNT || '').toLowerCase();
  if (explicit === 'smb' || explicit === 'personal') return explicit;
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return detectAccountMode();

  const packages = await discoverPackages();
  if (packages.length && (await hasRoot())) {
    for (const pkg of packages) {
      const own = await packageOwnNumber(pkg);
      if (own && (own === digits || own.endsWith(digits) || digits.endsWith(own))) {
        return isBusinessPackage(pkg) ? 'smb' : 'personal';
      }
    }
  }
  return detectAccountMode(packages);
}

/** باكدجات واتساب المتاحة للاسترجاع بالروت */
export async function getRootPackages() {
  const env = envPackages();
  if (env.length) return sortPackages(env);
  const found = await discoverPackages();
  return found.length ? sortPackages(found) : DEFAULT_PACKAGES;
}

/** نوع الحساب الافتراضي: smb لو النسخة المثبتة بزنس فقط، وإلا personal */
export async function detectAccountMode(preloaded) {
  const explicit = String(process.env.WA_ACCOUNT || '').toLowerCase();
  if (explicit === 'smb' || explicit === 'personal') return explicit;
  const found = preloaded || await discoverPackages();
  if (!found.length) return 'personal';
  const hasBiz = found.some(isBusinessPackage);
  const hasPersonal = found.some((p) => !isBusinessPackage(p));
  if (hasBiz && !hasPersonal) return 'smb';
  if (hasPersonal && !hasBiz) return 'personal';
  // Mixed installs and unknown number: start with personal; the manager auto-retries Business if pairing fails.
  return 'personal';
}

export async function getInstalledWhatsAppApps() {
  return sortPackages(await discoverPackages());
}
