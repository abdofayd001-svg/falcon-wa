// language: JavaScript (ESM), file: src/config.js, runtime: Node.js 20+
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const AUTH_DIR = path.join(ROOT_DIR, 'auth_info');
export const DATA_DIR = path.join(ROOT_DIR, 'data');
export const MEDIA_DIR = path.join(DATA_DIR, 'viewonce');

// كود الدولة الافتراضي للأرقام المحلية اللي بتبدأ بـ 0 (مثال: 01012345678 → 201012345678)
export const DEFAULT_COUNTRY_CODE = (process.env.WA_COUNTRY || '20').replace(/\D/g, '');

// أرقام إضافية مسموح لها بالأوامر (غير حسابك) — مفصولة بفواصل: WA_EXTRA_OWNERS=201...,201...
export const EXTRA_OWNERS = (process.env.WA_EXTRA_OWNERS || '')
  .split(',')
  .map((s) => s.replace(/\D/g, ''))
  .filter(Boolean);

const DAY = 24 * 60 * 60 * 1000;
export const VIEWONCE_TTL_MS = 14 * DAY;
export const VIEWONCE_MAX_RECORDS = 500;
export const VIEWONCE_MAX_AUTO_DOWNLOAD = 64 * 1024 * 1024; // 64 MB

// سجل الرسائل (لاسترجاع المحذوف والمعدل)
export const HISTORY_MEDIA_DIR = path.join(DATA_DIR, 'history_media');
export const HISTORY_TTL_MS = 14 * DAY;
export const HISTORY_MAX_RECORDS = 4000;
export const HISTORY_MAX_PER_CHAT = 300;
export const HISTORY_MAX_AUTO_DOWNLOAD = 64 * 1024 * 1024; // 64 MB
