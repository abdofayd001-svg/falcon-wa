// language: JavaScript (ESM), file: src/i18n.js, runtime: Node.js 20+
// لغة واجهة البوت (عربي/إنجليزي) + ترجمة رسائل الأوامر الخارجة.
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './config.js';

const FILE = path.join(DATA_DIR, 'preferences.json');
let state = { language: 'ar' };
try {
  if (fs.existsSync(FILE)) {
    const data = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    if (data?.language === 'ar' || data?.language === 'en') state.language = data.language;
  }
} catch {}

function save() {
  try {
    const tmp = FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2));
    fs.renameSync(tmp, FILE);
  } catch {}
}

export function getLanguage() {
  return state.language === 'en' ? 'en' : 'ar';
}

export function setLanguage(language) {
  if (language !== 'ar' && language !== 'en') return getLanguage();
  if (state.language !== language) {
    state.language = language;
    save();
  }
  return state.language;
}

export function tr(ar, en) {
  return getLanguage() === 'en' ? en : ar;
}

const EXACT = {
  // common
  '❕ مفيش أوامر متسجلة.': '❕ No commands registered.',
  '⚠️ حصل خطأ:': '⚠️ Error:',
  'ℹ️ تقدر تكتب الأمر في أي شات من رقمك، والنقطة قبل الأمر اختيارية (مثلاً .معلومات).': 'ℹ️ You can use commands in any chat from your number; the dot prefix is optional (e.g. .info).',
  '❕ مفيش رسائل محذوفة متسجلة في الشات ده لحد دلوقتي.': '❕ No deleted messages recorded in this chat yet.',
  '❕ مفيش رسائل متعدلة متسجلة في الشات ده لحد دلوقتي — اعمل رد بـ *معدل* على الرسالة المعدلة.': '❕ No edited messages recorded in this chat yet — reply to the edited message with *edit*.',
  '❕ الرسالة دي مش متسجلة عند الأداة عشان أقدر أطلع المعدل.': '❕ This message is not in the bot history, so I cannot show the edit.',
  '❕ الرسالة دي مش متعدلة.': '❕ This message was not edited.',
  '❕ الرسالة اللي ردّيت عليها مش «عرض مرة واحدة» أو مش موجودة في السجل.': '❕ The message you replied to is not view-once or is not in the history.',
  '❕ مفيش صور/فيديوهات/فويسات «عرض مرة واحدة» متسجلة في الشات ده — اعمل رد على الرسالة نفسها أو اكتب: عرض <رقم>.': '❕ No view-once media recorded in this chat — reply to the message or use: viewonce <number>.',
  '❕ مش هينفع تحظر رقمك أنت 😅': "❕ You can't block your own number 😅",
  '❕ مفيش إرسال شغال دلوقتي.': '❕ No send job is running now.',
  '🛑 تم إيقاف الإرسال.': '🛑 Sending stopped.',
  '✅ تم إلغاء الإرسال.': '✅ Sending cancelled.',
  '✅ تم حظر': '✅ Blocked',
  '⚠️ فيه عملية إرسال شغالة بالفعل في الشات ده — استنى تخلص أو اكتب .ايقاف.': '⚠️ A send job is already running in this chat — wait for it or type .stop.',
  '✍️ ابعت الرسالة اللي عايز تبعتها (نص / صورة / فيديو / فويس / ستيكر / ملف).\nللإلغاء اكتب: الغاء': '✍️ Send the message you want to forward (text / image / video / voice / sticker / file).\nTo cancel, type: cancel',
  '❕ النوع ده مش مدعوم. ابعت نص أو صورة/فيديو/فويس/ستيكر/ملف، أو اكتب الغاء.': '❕ This type is not supported. Send text/image/video/voice/sticker/file, or type cancel.',
  '🔢 ادخل العدد (كام مرة تبعتها؟) — اكتب رقم صحيح أكبر من 0، أو الغاء للإلغاء.': '🔢 Enter the count (how many times?) — a positive integer, or cancel.',
  '❔ اكتب العدد كرقم صحيح أكبر من 0، أو اكتب الغاء للإلغاء.': '❔ Enter a positive integer count, or type cancel.',
  '⚠️ مقدرتش أجهز الرسالة:': '⚠️ Could not prepare the message:',
  '⚠️ خلص الإرسال: نجح': '⚠️ Send finished: sent',
  '⚠️ فشل الحظر:': '⚠️ Block failed:',
  '⚠️ مقدرتش أنزّل الميديا:': '⚠️ Could not download media:',
  '⚠️ مقدرتش أنزّل الميديا الأصلية:': '⚠️ Could not download the original media:',
  '❕ الرسالة دي مش موجودة في سجل الأداة ولا في ذاكرة واتساب على الموبايل.': '❕ This message is not in the bot history or in WhatsApp memory on the phone.',
  'استرجاع المحذوف بيشتغل للرسائل اللي لسه واتساب محتفظ بمحتواها على الموبايل.': 'Deleted-message recovery works only while WhatsApp still keeps the content on the phone.',
  '⚠️ محتوى الرسالة دي مش متسجل عند الأداة (غالباً كانت قبل تشغيل الأداة أو واتساب مسحها قبل ما نوصلها).': '⚠️ This message content was not recorded (likely before the bot started, or WhatsApp removed it).',
  '⚠️ الميديا اتمسحت من ذاكرة واتساب على الموبايل، فمقدرتش أرجّعها.': '⚠️ The media was removed from WhatsApp memory on the phone, so it cannot be recovered.',
  '🖼️ صورة': '🖼️ Image',
  '🎥 فيديو': '🎥 Video',
  '🎤 فويس': '🎤 Voice',
  '🧩 ستيكر': '🧩 Sticker',
  '📎 ملف': '📎 File',
  '📄 رسالة': '📄 Message',
  '❔ محتوى غير متسجل': '❔ Not recorded',
  'أنت': 'You',
  'مجهول': 'Unknown',
  '🗑️ *رسالة محذوفة*': '🗑️ *Deleted message*',
  '🗑️ *الرسالة الأصلية*': '🗑️ *Original message*',
  '🗑️ *الرسائل المحذوفة* (الترقيم من الأحدث — 1 = أحدث واحدة):': '🗑️ *Deleted messages* (newest first — 1 = newest):',
  '✏️ *رسالة معدلة*': '✏️ *Edited message*',
  '📝 *قبل:*': '📝 *Before:*',
  '✅ *بعد:*': '✅ *After:*',
  '📝 *قبل:* (النسخة الأصلية مش متسجلة)': '📝 *Before:* (original not recorded)',
  'ℹ️ النسخة الأصلية قبل التعديل مش متسجلة عند الأداة ولا في ذاكرة واتساب.': 'ℹ️ The original before editing is not recorded in the bot or WhatsApp memory.',
  '✏️ *النسخة الحالية من الرسالة:*': '✏️ *Current message version:*',
  '📱 *الرقم:*': '📱 *Number:*',
  '👤 *الاسم:*': '👤 *Name:*',
  '💬 *الحول:*': '💬 *About:*',
  '🆔 *اليوزر:*': '🆔 *Username:*',
  '🆔 *اليوزر:* — (مش حاطط يوزر)': '🆔 *Username:* — (not set)',
  '🆔 *اليوزر:* مش متاح دلوقتي': '🆔 *Username:* unavailable right now',
  '💬 *الحول:* — (مخفي أو فاضي)': '💬 *About:* — (hidden or empty)',
  '👤 *النوع:* حساب شخصي': '👤 *Type:* Personal account',
  '🏢 *حساب أعمال*': '🏢 *Business account*',
  '🏷️ *النوع:*': '🏷️ *Category:*',
  '📝 *الوصف:*': '📝 *Description:*',
  '📍 *العنوان:*': '📍 *Address:*',
  '🌐 *الموقع:*': '🌐 *Website:*',
  '✉️ *الإيميل:*': '✉️ *Email:*',
  '🕒 ساعات العمل:': '🕒 Business hours:',
  '🖼️ *الصورة:* موجودة': '🖼️ *Photo:* Available',
  '🖼️ *الصورة:* مخفية أو مش متاحة': '🖼️ *Photo:* Hidden or unavailable',
  'ℹ️ *ملاحظة:* آخر ظهور/جهاز الطرف التاني مش متاحين من واتساب للأجهزة المرتبطة.': 'ℹ️ *Note:* Last seen/device of the other party is not available to linked devices.',
  '👤 *معلومات الحساب*': '👤 *Account info*',
  '👤 *معلومات الحساب (أنت)*': '👤 *Account info (you)*',
  'الجهاز اتشال من واتساب — اعمل ربط جديد.': 'The device was removed from WhatsApp — link it again.',
  'الحساب مش موجود': 'Account not found',
  'رقم غير صالح. اكتبه بصيغة دولية أو محلي يبدأ بـ 0.': 'Invalid number. Use an international format or a local number starting with 0.',
  'الحساب لسه بيبدأ — استنى ثانية وجرب تاني.': 'Account is still starting — wait a second and try again.',
  'واتساب رفض طلب الكود مؤقتاً (rate limit). استنى دقيقة وجرب تاني.': 'WhatsApp temporarily rejected the code request (rate limit). Wait a minute and try again.',
  'الجلسة اتشالت من واتساب — افك الربط وأضف الرقم من جديد.': 'Session was removed from WhatsApp — unlink and add the number again.',
  'فشل الربط — جاري إعادة المحاولة تلقائياً بهوية الحساب التانية (شخصي/أعمال).': 'Pairing failed — retrying automatically with the other account identity (Personal/Business).',
  'فشل الربط — غالباً نوع الحساب (شخصي/أعمال) مش متطابق. جرّب الكود تاني أو اختار النوع الصح من القائمة.': 'Pairing failed — the account type (Personal/Business) probably does not match. Try again or select the correct type from the list.',
  'الاتصال اتقطع أثناء طلب الكود — جاري إعادة الاتصال وطلب كود جديد تلقائياً.': 'Connection dropped while requesting the code — reconnecting and requesting a new code automatically.',
  'الحساب متصل — افك الربط الأول قبل تغيير النوع.': 'Account is connected — unlink it before changing the type.',
  'البيانات كبيرة': 'Payload too large',
  'JSON غير صالح': 'Invalid JSON',
  'المسار غير موجود': 'Not found',
  'الميديا اتمسحت من ذاكرة واتساب على الموبايل، فمقدرتش أرجّعها.': 'The media was removed from WhatsApp memory on the phone, so it cannot be recovered.',
  '❕ الميديا اتمسحت من ذاكرة واتساب على الموبايل، فمقدرتش أرجّعها.': '❕ The media was removed from WhatsApp memory on the phone, so it cannot be recovered.',
  'الرسالة دي قديمة وواتساب مسح محتواها من على الموبايل، فمقدرتش أرجّع النص. جرّب رسالة اتحذفت قريب.': 'This message is old and WhatsApp removed its content from the phone, so the text cannot be recovered. Try a recently deleted message.',
  '❕ الرسالة دي قديمة وواتساب مسح محتواها من على الموبايل، فمقدرتش أرجّع النص. جرّب رسالة اتحذفت قريب.': '❕ This message is old and WhatsApp removed its content from the phone, so the text cannot be recovered. Try a recently deleted message.',
  '❕ الرسالة دي مش متسجلة عند الأداة عشان أقدر أطلع المعدل.': '❕ This message is not recorded by the tool, so the edit cannot be shown.',
  '❕ الرسالة دي مش متعدلة.': '❕ This message was not edited.',
  '❕ مش هينفع تحظر رقمك أنت 😅': "❕ You can't block your own number 😅",
  'الحساب الأساسي': 'Main account',
  'الرسالة دي مش فيها ميديا': 'This message has no media',
  'ميديا الرسالة مش متاحة للتنزيل': 'Message media is not available for download',
  // ping
  '🦅 *فالكون — حالة البوت*': '🦅 *Falcon — Bot status*',
  '🟢 *الاتصال:* متصل': '🟢 *Connection:* Online',
  '🔴 *الاتصال:* غير متصل': '🔴 *Connection:* Offline',
  '🏷️ *الحسابات:*': '🏷️ *Accounts:*',
  '👤 *الاسم:* —': '👤 *Name:* —',
  '🧩 *هوية الجهاز:*': '🧩 *Device identity:*',
  '⏱️ *شغال من:*': '⏱️ *Running since:*',
  '⌛ *مدة التشغيل:*': '⌛ *Uptime:*',
  '🔗 *متصل من:*': '🔗 *Connected since:*',
  '🔁 *مرات إعادة الاتصال:*': '🔁 *Reconnects:*',
  '💬 *رسائل اتشافت:*': '💬 *Messages seen:*',
  '⚡ *أوامر اتنفذت:*': '⚡ *Commands run:*',
  '🕒 *آخر رسالة:*': '🕒 *Last message:*',
  '🕒 *آخر أمر:*': '🕒 *Last command:*',
  '👁️ *كاش عرض مرة واحدة:*': '👁️ *View-once cache:*',
  '🗑️ *سجل الرسائل:*': '🗑️ *Message history:*',
  '💾 *الذاكرة:*': '💾 *Memory:*',
  '🆔 *PID:*': '🆔 *PID:*',
  '🟩 *Node:*': '🟩 *Node:*',
  '🔐 *الروت:* متاح لترمكس': '🔐 *Root:* Available to Termux',
  '🔐 *الروت:* مش متاح لترمكس': '🔐 *Root:* Not available to Termux',
  '🗂️ *الجلسة:* محفوظة': '🗂️ *Session:* Saved',
  '🗂️ *الجلسة:* مش موجودة': '🗂️ *Session:* Missing',
  '👤 الحساب': '👤 Account',
  '📥 الميديا': '📥 Media',
  '💬 الرسائل': '💬 Messages',
  '⚡ الإرسال': '⚡ Sending',
  '🛡️ الإدارة': '🛡️ Admin',
  '⚙️ الأداة': '⚙️ Tool',
  'ℹ️ تقدر تكتب الأمر في أي شات من رقمك، والنقطة قبل الأمر اختيارية (مثلاً .معلومات).': 'ℹ️ Use commands in any chat from your number; the dot is optional (e.g. .info).',
  '❔ استخدم: *معلومات* ردّ على رسالة الشخص، أو *معلومات <رقم>*، أو اكتبها في الشات الخاص بيه.': '❔ Usage: *info* as a reply, *info <number>*, or in the private chat.',
  '❔ استخدم: *بروفايل* ردّ على رسالة الشخص، أو *بروفايل <رقم>*، أو اكتبها في الشات الخاص بيه.': '❔ Usage: *profile* as a reply, *profile <number>*, or in the private chat.',
  '❔ استخدم: *بلوك <رقم>*، أو ردّ على رسالة الشخص واكتب *بلوك*، أو اكتبها في الشات الخاص بيه.': '❔ Usage: *block <number>*, reply to a person with *block*, or use it in the private chat.',
  '❔ استخدم: *معدل* ردّ على الرسالة المعدلة، أو اكتب *معدل* في الشات عشان يجيب أحدث رسالة اتعدلت. لو البوت كان مقفول وقت التعديل، الأداة بتحاول ترجّع النسخة الأصلية بالروت من ذاكرة واتساب.': '❔ Usage: *edit* as a reply, or *edit* in the chat for the latest edit. If the bot was offline, it tries root recovery.',
  '❔ استخدم: *حذف* لعرض قائمة الرسائل المحذوفة، أو *حذف <رقم>* (مثلاً حذف 5) عشان يجيب الرسالة رقم 5 والرسائل الأحدث منها بالترتيب، أو ردّ على رسالة محذوفة واكتب *حذف*. لو البوت كان مقفول وقت الحذف، الأداة بتحاول ترجّعها بالروت من ذاكرة واتساب.': '❔ Usage: *delete* for the list, *delete <n>* for the latest N deleted messages, or reply with *delete*. Root recovery is used if the bot was offline.',

  '🦅 *فالكون — أوامر الأداة*': '🦅 *Falcon — Tool commands*',
  '*👤 الحساب*': '*👤 Account*',
  '*📥 الميديا*': '*📥 Media*',
  '*💬 الرسائل*': '*💬 Messages*',
  '*⚡ الإرسال*': '*⚡ Sending*',
  '*🛡️ الإدارة*': '*🛡️ Admin*',
  '*⚙️ الأداة*': '*⚙️ Tool*',
  'ابعت الرسالة تاني أو اكتب الغاء.': 'Send it again or type cancel.',
  'استرجاع المحذوف بيشتغل للرسائل اللي لسه واتساب محتفظ بمحتواها على الموبايل.': 'Deleted-message recovery works only while WhatsApp still keeps the content on the phone.',
  'الرسالة المحذوفة قديمة وواتساب مسح محتواها من على الموبايل.': 'The deleted message is old and WhatsApp already removed its content from the phone.',
  'الرسالة دي قديمة وواتساب مسح محتواها من على الموبايل، فمقدرتش أرجّع النص. جرّب رسالة اتحذفت قريب.': 'This message is old and WhatsApp removed its content from the phone, so the text cannot be recovered. Try a recently deleted message.',
  'الملف فاضي': 'The file is empty',
  'الميديا اتمسحت من على الموبايل ومش موجودة في السجل.': 'The media was removed from the phone and is not in the history.',
  'الواتساب بعت الرسالة ناقصة من غير ميديا — الجهاز لازم يكون مربوط بهوية أندرويد': 'WhatsApp sent the message without media — the device must be linked as an Android identity',
  'لو الرسالة اتحذفت قبل تشغيل الأداة، جربنا نسترجعها من ذاكرة واتساب بالروت — بس واتساب ممكن يكون مسح محتواها من على الموبايل.': 'If the message was deleted before the bot started, root recovery was attempted from WhatsApp memory — but WhatsApp may have already removed its content.',
  'متاح لترمكس': 'Available to Termux',
  'مش متاح لترمكس': 'Not available to Termux',
  'محفوظة': 'Saved',
  'مش موجودة': 'Missing',
  'مجهول': 'Unknown',
  'أنت': 'You',
  '💬 الحول: —': '💬 About: —',
  '🖼️ الصورة: مش متاحة (مخفية أو محذوفة)': '🖼️ Photo: unavailable (hidden or deleted)',
  '❕ مفيش رسائل محذوفة متسجلة في الشات ده لحد دلوقتي.': '❕ No deleted messages recorded in this chat yet.',
  '✏️ *النسخة الحالية من الرسالة:*': '✏️ *Current message version:*',
  '🗑️ *الرسائل المحذوفة* (الترقيم من الأحدث — 1 = أحدث واحدة):': '🗑️ *Deleted messages* (newest first — 1 = newest):',
  '❔ استخدم: *عرض* ردّ على صورة/فيديو/فويس «عرض مرة واحدة»، أو *عرض <رقم>*، أو اكتبها في الشات اللي فيها الرسالة.': '❔ Usage: *viewonce* as a reply, *viewonce <number>*, or in the chat containing the message.',
};

const PATTERNS = [
  [/^❕ الرقم \+(\d+) مش مسجل على واتساب\.$/, '❕ Number +$1 is not registered on WhatsApp.'],
  [/^❕ مفيش صور\/فيديوهات\/فويسات «عرض مرة واحدة» متسجلة من الرقم \+(\d+)\.$/, '❕ No view-once media recorded from +$1.'],
  [/^❕ مفيش صور\/فيديوهات\/فويسات «عرض مرة واحدة» متسجلة في الشات ده — اعمل رد على الرسالة نفسها أو اكتب: عرض <رقم>\.$/, '❕ No view-once media recorded in this chat — reply to the message or use: viewonce <number>.'],
  [/^⚠️ مقدرتش أنزّل الميديا: (.*)$/, '⚠️ Could not download media: $1'],
  [/^⚠️ مقدرتش أنزّل الميديا الأصلية: (.*)$/, '⚠️ Could not download original media: $1'],
  [/^⚠️ فشل الحظر: (.*)$/, '⚠️ Block failed: $1'],
  [/^🚫 تم حظر (.*)\.$/, '🚫 Blocked $1.'],
  [/^⚠️ حصل خطأ: (.*)$/, '⚠️ Error: $1'],
  [/^⚠️ مقدرتش أجهز الرسالة: (.*)\nابعت الرسالة تاني أو اكتب الغاء\.$/, '⚠️ Could not prepare the message: $1\nSend it again or type cancel.'],
  [/^⚠️ مقدرتش أجهز الرسالة: (.*)$/, '⚠️ Could not prepare the message: $1'],
  [/^⚠️ خلص الإرسال: نجح (\d+) وفشل (\d+)( \(اتوقف\))?\.$/, '⚠️ Send finished: sent $1, failed $2$3.'],
  [/^🗑️ \*رسالة محذوفة\* \((\d+)\/(\d+)\) — من (.*):$/, '🗑️ *Deleted message* ($1/$2) — from $3:'],
  [/^🗑️ \*رسالة محذوفة\* — من (.*):$/, '🗑️ *Deleted message* — from $1:'],
  [/^🗑️ \*الرسالة الأصلية\* — من (.*):$/, '🗑️ *Original message* — from $1:'],
  [/^✏️ \*رسالة معدلة\* — من (.*)$/, '✏️ *Edited message* — from $1'],
  [/^🕒 \*آخر ظهور:\* (.*)$/, '🕒 *Last seen:* $1'],
  [/^🖼️ صورة بروفايل\s*(.*)$/, '🖼️ Profile photo $1'],
  [/^🏷️ \*الحسابات:\* (\d+) متصل من (\d+)$/, '🏷️ *Accounts:* $1 connected of $2'],
  [/^👁️ \*كاش عرض مرة واحدة:\* (\d+) سجل — (\d+) ملف \((.*)\)$/, '👁️ *View-once cache:* $1 records — $2 files ($3)'],
  [/^🗑️ \*سجل الرسائل:\* (\d+) سجل — (\d+) ملف ميديا \((.*)\)$/, '🗑️ *Message history:* $1 records — $2 media file(s) ($3)'],
  [/^🔐 \*الروت:\* متاح لترمكس$/, '🔐 *Root:* Available to Termux'],
  [/^🔐 \*الروت:\* مش متاح لترمكس$/, '🔐 *Root:* Not available to Termux'],
  [/^🗂️ \*الجلسة:\* محفوظة$/, '🗂️ *Session:* Saved'],
  [/^🗂️ \*الجلسة:\* مش موجودة$/, '🗂️ *Session:* Missing'],
  [/^🔁 عدد التعديلات: (\d+)$/, '🔁 Edit count: $1'],
  [/^👤 \*بروفايل (.*)\*$/, '👤 *Profile $1*'],
  [/^… وفي (\d+) رسالة أقدم كمان\.$/, '… and $1 older messages.'],
  [/^⚠️ خلص الإرسال: نجح (\d+) وفشل (\d+) \(اتوقف\)\.$/, '⚠️ Send finished: sent $1, failed $2 (stopped).'],
  [/^⚠️ مقدرتش أجهز الرسالة: (.*)$/, '⚠️ Could not prepare the message: $1'],
];

const LABELS = [
  [/\*الرقم:\*/g, '*Number:*'],
  [/\*الاسم:\*/g, '*Name:*'],
  [/\*الحول:\*/g, '*About:*'],
  [/\*اليوزر:\*/g, '*Username:*'],
  [/\*النوع:\*/g, '*Type:*'],
  [/\*الوصف:\*/g, '*Description:*'],
  [/\*العنوان:\*/g, '*Address:*'],
  [/\*الموقع:\*/g, '*Website:*'],
  [/\*الإيميل:\*/g, '*Email:*'],
  [/\*الصورة:\*/g, '*Photo:*'],
  [/موجودة/g, 'Available'],
  [/مخفية أو مش متاحة/g, 'Hidden or unavailable'],
  [/مقفول/g, 'Closed'],
  [/سجل/g, 'records'],
  [/ملف/g, 'file'],
  [/رسالة أقدم كمان/g, 'older messages'],
  [/اكتب \*حذف <رقم>\* عشان يجيب الرسالة رقم N وكل الرسائل اللي أحدث منها \(تحتها في الشات\) بالترتيب\./g, 'Use *delete <n>* to fetch that message and all newer ones in order.'],
  [/\*كاش عرض مرة واحدة:\*/g, '*View-once cache:*'],
  [/\*سجل الرسائل:\*/g, '*Message history:*'],
  [/\*شغال من:\*/g, '*Running since:*'],
  [/\*مدة التشغيل:\*/g, '*Uptime:*'],
  [/\*متصل من:\*/g, '*Connected since:*'],
  [/\*مرات إعادة الاتصال:\*/g, '*Reconnects:*'],
  [/\*رسائل اتشافت:\*/g, '*Messages seen:*'],
  [/\*أوامر اتنفذت:\*/g, '*Commands run:*'],
  [/\*آخر رسالة:\*/g, '*Last message:*'],
  [/\*آخر أمر:\*/g, '*Last command:*'],
  [/\*هوية الجهاز:\*/g, '*Device identity:*'],
  [/\*الذاكرة:\*/g, '*Memory:*'],
  [/\(أنت\)/g, '(you)'],
  [/📛 الاسم:/g, '📛 Name:'],
  [/💬 الحول:/g, '💬 About:'],
  [/^   • (.*): مقفول$/gm, '   • $1: Closed'],
];


// أسماء وشرح الأوامر بالإنجليزي (تظهر في «اوامر» وفي لوحة التحكم)
const COMMAND_EN = {
  profile: { name: 'profile', description: 'Profile photo + name + about (as a reply, by number, or in private chat).' },
  info: { name: 'info', description: 'Account info: number, username, name, about, photo, and business details.' },
  viewonce: { name: 'viewonce', description: 'Recover a view-once photo/video/voice message (as a reply, by number, or in the chat).' },
  delete: { name: 'delete', description: 'Recover deleted messages (list, by number, or as a reply) — root recovery if the bot was offline.' },
  edit: { name: 'edit', description: 'Show the edited message (before/after) as a reply or the latest edit — root recovery if the bot was offline.' },
  send: { name: 'send', description: 'Send a message/media many times fast — interactive: send the message, then type the count.' },
  stop: { name: 'stop', description: 'Stop the running “send” job in this chat.' },
  block: { name: 'block', description: 'Block a number, the sender of the message you replied to, or the other party in a private chat.' },
  ping: { name: 'ping', description: 'Bot status: uptime, connection, number, identity, stats, and memory.' },
  help: { name: 'help', description: 'List all commands grouped by category with a description under each.' },
};

export function commandMeta(def) {
  if (getLanguage() === 'en') {
    const en = COMMAND_EN[def?.name];
    if (en) return { name: en.name, description: en.description };
  }
  return {
    name: def?.aliases?.[0] || def?.name || '',
    description: def?.description || '',
  };
}


const POST = [
  [/\(أنت\)/g, '(you)'],
  [/\(اتوقف\)/g, '(stopped)'],
  [/(from) أنت(?=\s|:|\(|$)/g, '$1 You'],
  [/(from) مجهول(?=[:\s]|$)/g, '$1 Unknown'],
  [/الرسالة دي مش فيها ميديا/g, 'This message has no media'],
  [/ميديا الرسالة مش متاحة للتنزيل/g, 'Message media is not available for download'],
  [/🖼️ صورة/g, '🖼️ Image'],
  [/🎥 فيديو/g, '🎥 Video'],
  [/🎤 فويس/g, '🎤 Voice'],
  [/🧩 ستيكر/g, '🧩 Sticker'],
  [/📎 ملف/g, '📎 File'],
  [/📄 رسالة/g, '📄 Message'],
  [/❔ محتوى غير متسجل/g, '❔ Not recorded'],
  [/الملف فاضي/g, 'The file is empty'],
  [/الواتساب بعت الرسالة ناقصة من غير ميديا — الجهاز لازم يكون مربوط بهوية أندرويد/g, 'WhatsApp sent the message without media — the device must be linked as an Android identity'],
  [/(\d+) ي(?=\s|$|\))/g, '$1d'],
  [/(\d+) س(?=\s|$|\))/g, '$1h'],
  [/(\d+) د(?=\s|$|\))/g, '$1m'],
  [/(\d+) ث(?=\s|$|\))/g, '$1s'],
];

function postFix(line) {
  let out = line;
  for (const [re, rep] of POST) out = out.replace(re, rep);
  return out;
}

function translateToEnglish(text) {
  if (!text || typeof text !== 'string') return text;
  const whole = EXACT[text.trim()];
  if (whole) return whole;

  return text
    .split('\n')
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return line;
      if (EXACT[trimmed]) return postFix(line.replace(trimmed, EXACT[trimmed]));
      for (const [re, rep] of PATTERNS) {
        if (re.test(trimmed)) return postFix(line.replace(trimmed, trimmed.replace(re, rep)));
      }
      let out = line;
      for (const [re, rep] of LABELS) out = out.replace(re, rep);
      return postFix(out);
    })
    .join('\n');
}

export function localizeText(text) {
  if (getLanguage() !== 'en') return text;
  return translateToEnglish(text);
}

/** Force English text regardless of the selected UI language — used for terminal logs only. */
export function toEnglish(text) {
  const out = translateToEnglish(text);
  if (typeof out !== 'string' || !/[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/.test(out)) return out;
  return out.replace(/[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]+/g, '[non-English]');
}

export function localizePayload(payload) {
  if (!payload || typeof payload !== 'object') return payload;
  if (typeof payload.text === 'string') return { ...payload, text: localizeText(payload.text) };
  if (typeof payload.caption === 'string') return { ...payload, caption: localizeText(payload.caption) };
  return payload;
}
