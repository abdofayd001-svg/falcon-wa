// language: JavaScript (ESM), file: src/util.js, runtime: Node.js 20+

/** تطبيع بسيط للنص العربي عشان الأوامر تتقبل بكل الاختلافات (تشكيل، همزات، ة/ه) */
export function normalizeArabic(input) {
  return String(input || '')
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/\u200f|\u200e/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** يحوّل رقم مكتوب بأي شكل لرقم دولي من أرقام فقط، أو null لو مش رقم صالح */
export function parsePhone(raw, defaultCountry = '20') {
  const s = String(raw || '').trim();
  if (!s || !/^[+\d][\d\s\-().]*$/.test(s)) return null;
  let digits = s.replace(/\D/g, '');
  if (!digits) return null;

  if (s.startsWith('+')) {
    return digits.length >= 8 && digits.length <= 15 ? digits : null;
  }
  if (digits.startsWith('00')) {
    digits = digits.slice(2);
    return digits.length >= 8 && digits.length <= 15 ? digits : null;
  }
  if (digits.startsWith('0')) {
    const national = digits.replace(/^0+/, '');
    if (!national) return null;
    const full = (defaultCountry + national).replace(/\D/g, '');
    return full.length <= 15 ? full : null;
  }
  if (digits.length >= 10 && digits.length <= 15) return digits;
  return null;
}

export function jidToDigits(jid) {
  const s = String(jid || '');
  // أرقام الـ LID مش أرقام تليفون — نتعامل مع PN فقط
  if (!/@(s\.whatsapp\.net|c\.us)$/.test(s)) return null;
  const user = s.split('@')[0].split(':')[0];
  return /^\d+$/.test(user) ? user : null;
}

export function isGroupJid(jid) {
  return typeof jid === 'string' && jid.endsWith('@g.us');
}

export function isBroadcastJid(jid) {
  return typeof jid === 'string' && (jid.endsWith('@broadcast') || jid.endsWith('@newsletter'));
}

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** يحوّل الأرقام العربية/الفارسية لأرقام إنجليزية */
export function normalizeDigits(input) {
  return String(input || '')
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));
}

const ARABIC_NUMBERS = {
  صفر: 0, واحد: 1, واحده: 1, اثنين: 2, اتنين: 2, اثنان: 2, ثلاثه: 3, تلاته: 3, ثلاث: 3,
  اربعه: 4, اربع: 4, خمسه: 5, خمس: 5, سته: 6, ست: 6, سبعه: 7, سبع: 7, ثمانيه: 8, تمانيه: 8, ثمان: 8,
  تسعه: 9, تسع: 9, عشره: 10, عشر: 10, حداشر: 11, احدعشر: 11, اتناشر: 12, اثناعشر: 12,
  تلتاشر: 13, ثلاثهعشر: 13, اربعتاشر: 14, خمستاشر: 15, ستاشر: 16, سبعتاشر: 17, تمنتاشر: 18, تسعتاشر: 19,
  عشرين: 20, عشرون: 20, ثلاثين: 30, ثلاثون: 30, اربعين: 40, اربعون: 40, خمسين: 50, خمسون: 50,
  ميه: 100, مائه: 100, مية: 100,
};

/** يحوّل رقم مكتوب (أرقام أو كلمات عربية بسيطة) لعدد صحيح موجب، أو null */
export function parsePositiveInt(raw) {
  if (raw == null) return null;
  let s = normalizeDigits(String(raw)).trim();
  if (!s) return null;
  s = s.replace(/^(رقم|الرقم|الرساله|الرسالة|رساله|رسالة)\s+/i, '').trim();
  if (/^\d+$/.test(s)) {
    const n = Number(s);
    return Number.isSafeInteger(n) && n > 0 ? n : null;
  }
  const words = normalizeArabic(s).replace(/\s+/g, '');
  if (Object.prototype.hasOwnProperty.call(ARABIC_NUMBERS, words)) {
    const n = ARABIC_NUMBERS[words];
    return n > 0 ? n : null;
  }
  // أرقام مركبة بسيطة زي "خمسه وعشرين" = 25
  const parts = normalizeArabic(s).split(/\s+و|\s+/).filter(Boolean);
  if (parts.length > 1 && parts.every((p) => Object.prototype.hasOwnProperty.call(ARABIC_NUMBERS, p))) {
    const total = parts.reduce((sum, p) => sum + ARABIC_NUMBERS[p], 0);
    return total > 0 ? total : null;
  }
  return null;
}

/**
 * يفك أول توكن من رسالة ويطابقه مع الأوامر.
 * يرجع { def, rest } لو الرسالة أمر، أو null.
 * القاعدة: الرسالة لازم تكون الأمر نفسه + اختياري رقم — مش جملة طويلة.
 */
export function parseCommand(text, commands) {
  const normalized = normalizeArabic(text).replace(/^[.\/!#،,]+\s*/, '');
  if (!normalized) return null;

  // نطابق الأوامر الأطول الأول (مثلاً "صوره البروفايل" قبل "بروفايل")
  const pairs = [];
  for (const def of commands) {
    for (const alias of def.aliases) pairs.push([normalizeArabic(alias), def]);
  }
  pairs.sort((a, b) => b[0].length - a[0].length);

  for (const [alias, def] of pairs) {
    if (normalized === alias) return { def, rest: null };
    if (normalized.startsWith(alias + ' ')) {
      const rest = normalized.slice(alias.length + 1).trim();
      if (rest) return { def, rest };
    }
    // أوامر بتقبل رقم ملزوق بالأمر مباشرةً (مثلاً «حذف5»)
    if (def.allowRawArg && normalized.startsWith(alias)) {
      const tail = normalized.slice(alias.length);
      if (/^[\d٠-٩۰-۹]/.test(tail)) return { def, rest: tail.trim() };
    }
  }
  return null;
}

/** يستخرج نص الأمر من محتوى رسالة واتساب */
export function extractMessageText(content) {
  if (!content) return null;
  if (typeof content.conversation === 'string') return content.conversation;
  if (typeof content.extendedTextMessage?.text === 'string') return content.extendedTextMessage.text;
  return null;
}

/** معلومات الرسالة اللي عليها رد (لو الأمر نفسه رد على رسالة) */
export function extractReplyInfo(content) {
  const info = content?.extendedTextMessage?.contextInfo;
  if (!info?.stanzaId) return null;
  return {
    stanzaId: info.stanzaId,
    targetJid: info.participant || info.remoteJid || null,
    targetAltJid: info.participantAlt || info.remoteJidAlt || null,
    quotedMessage: info.quotedMessage || null,
  };
}
