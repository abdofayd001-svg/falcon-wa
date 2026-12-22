// language: JavaScript, file: web/public/i18n.js
// واجهة اللوحة بلغتين: عربي (افتراضي) وإنجليزي — مع اكتشاف لغة الموبايل أول مرة.
(() => {
  const KEY = 'falcon_lang';
  const SUPPORTED = ['ar', 'en'];

  const DICT = {
    'app.title.home': ['فالكون — مركز التحكم', 'Falcon — Control Center'],
    'app.title.numbers': ['فالكون — الأرقام المرتبطة', 'Falcon — Linked Numbers'],
    'app.title.maker': ['فالكون — صانع الأداة', 'Falcon — Tool Maker'],
    'brand.name': ['فالكون', 'Falcon'],
    'conn.loading': ['جاري التحميل…', 'Loading…'],
    'theme.toggle': ['تبديل الوضع', 'Toggle theme'],
    'lang.label': ['تغيير اللغة', 'Change language'],

    'tabs.home': ['الرئيسية', 'Home'],
    'tabs.numbers': ['الأرقام', 'Numbers'],
    'tabs.maker': ['صانع الأداة', 'Maker'],

    'root.title': ['حالة الروت', 'Root status'],
    'root.sub': ['فحص مباشر من تيرمكس عبر su', 'Live check from Termux via su'],
    'root.checking': ['جاري الفحص…', 'Checking…'],
    'root.verifying': ['جاري التحقق…', 'Verifying…'],
    'root.active': ['الروت شغال', 'Root is active'],
    'root.off': ['الروت مش شغال', 'Root is off'],
    'root.lastCheck': ['آخر فحص', 'Last check'],
    'root.toastOn': ['تم تفعيل الروت ✅', 'Root enabled ✅'],
    'root.toastOff': ['الروت فصل — ميزات الروت مش شغالة', 'Root disconnected — root features are off'],

    'home.tag': ['FALCON CONTROL', 'FALCON CONTROL'],
    'home.titleHtml': ['أدر كل أرقام <em>واتساب</em> من مكان واحد', 'Manage all your <em>WhatsApp</em> numbers in one place'],
    'home.lead': [
      'اربط أرقامك، تابع الاتصال، واستخدم أوامر فالكون في أي شات — كل ده من لوحة واحدة سريعة ومنظمة.',
      'Link your numbers, monitor connections, and use Falcon commands in any chat — all from one fast, organized panel.',
    ],
    'home.linkNew': ['＋ ربط رقم جديد', '＋ Link new number'],
    'home.maker': ['صانع الأداة', 'Tool maker'],
    'home.chip1': ['✓ ربط بكود', '✓ Pairing code'],
    'home.chip2': ['اكتشاف شخصي / أعمال', 'Auto personal / business'],
    'home.chip3': ['دعم نسخ واتساب المختلفة', 'All WhatsApp variants'],
    'home.accountsTitle': ['الحسابات المرتبطة', 'Linked accounts'],
    'home.accountsSub': ['نظرة سريعة على الأرقام وحالة الاتصال', 'A quick look at numbers and connection status'],
    'home.viewAll': ['عرض الكل ←', 'View all ←'],
    'home.systemTitle': ['حالة النظام', 'System status'],
    'home.systemSub': ['معلومات التشغيل الحالية', 'Current runtime information'],
    'home.commandsTitle': ['أوامر سريعة', 'Quick commands'],
    'home.commandsSub': ['أوامر فالكون المتاحة في واتساب', 'Falcon commands available on WhatsApp'],

    'stats.total': ['إجمالي الأرقام', 'Total numbers'],
    'stats.linked': ['حساب مرتبط', 'linked accounts'],
    'stats.online': ['متصل الآن', 'Online now'],
    'stats.sessions': ['جلسات نشطة', 'active sessions'],
    'stats.messages': ['الرسائل', 'Messages'],
    'stats.since': ['منذ التشغيل', 'since start'],
    'stats.commands': ['الأوامر', 'Commands'],
    'stats.thisSession': ['خلال الجلسة', 'this session'],

    'sys.toolName': ['اسم الأداة', 'Tool name'],
    'sys.uptime': ['مدة التشغيل', 'Uptime'],
    'sys.total': ['إجمالي الأرقام', 'Total numbers'],
    'sys.online': ['متصل الآن', 'Online now'],
    'sys.seen': ['الرسائل المشاهدة', 'Messages seen'],
    'sys.executed': ['الأوامر المنفذة', 'Commands run'],
    'sys.lastCommand': ['آخر أمر', 'Last command'],
    'sys.version': ['الإصدار', 'Version'],

    'cat.account': ['الحساب', 'Account'],
    'cat.media': ['الميديا', 'Media'],
    'cat.messages': ['الرسائل', 'Messages'],
    'cat.send': ['الإرسال', 'Sending'],
    'cat.admin': ['الإدارة', 'Admin'],
    'cat.tool': ['الأداة', 'Tool'],

    'empty.noAccounts': ['مفيش أرقام مرتبطة', 'No linked numbers'],
    'empty.startHint': ['اضغط «ربط رقم جديد» وابدأ.', 'Tap “Link new number” to start.'],
    'empty.commandsError': ['مش قادر أجيب الأوامر.', 'Could not load commands.'],

    'status.connected': ['متصل', 'Connected'],
    'status.pairing': ['بانتظار الكود', 'Waiting for code'],
    'status.starting': ['بيبدأ…', 'Starting…'],
    'status.connecting': ['بيتصل…', 'Connecting…'],
    'status.disconnected': ['غير متصل', 'Disconnected'],
    'status.error': ['خطأ', 'Error'],
    'status.loggedOut': ['اتشال من واتساب', 'Logged out'],
    'status.removing': ['بيتم الحذف', 'Removing'],
    'status.unknown': ['غير معروف', 'Unknown'],
    'status.onlineShort': ['متصل', 'Online'],
    'status.offline': ['غير متصل', 'Offline'],
    'status.noNumbers': ['لا توجد أرقام', 'No numbers'],

    'mode.business': ['أعمال', 'Business'],
    'mode.personal': ['شخصي', 'Personal'],
    'mode.auto': ['تلقائي', 'Auto'],
    'acc.unnamed': ['رقم واتساب', 'WhatsApp number'],
    'acc.pairingLabel': ['PAIRING CODE · اكتبه في واتساب', 'PAIRING CODE · enter it in WhatsApp'],
    'acc.pairingHint': ['واتساب ← الإعدادات ← الأجهزة المرتبطة ← ربط جهاز ← ربط برقم الهاتف.', 'WhatsApp → Settings → Linked devices → Link a device → Link with phone number.'],
    'acc.requestCode': ['🔑 طلب كود', '🔑 Request code'],
    'acc.reconnect': ['↻ إعادة اتصال', '↻ Reconnect'],
    'acc.unlink': ['⛓️ فك الربط', '⛓️ Unlink'],
    'acc.copy': ['📋 نسخ', '📋 Copy'],
    'acc.modeTitle': ['نوع الحساب — لو ظهرت رسالة Use the same app on both devices غيّره وجرب تاني.', 'Account type — if WhatsApp shows “Use the same app on both devices”, change it and retry.'],

    'toast.copied': ['تم نسخ الكود ✅', 'Code copied ✅'],
    'toast.copyFail': ['مش قادر أنسخ — انسخه يدوي.', 'Could not copy — copy it manually.'],
    'toast.codeRequested': ['جاري طلب كود جديد…', 'Requesting a new code…'],
    'toast.reconnecting': ['جاري إعادة الاتصال…', 'Reconnecting…'],
    'toast.unlinked': ['تم فك الربط', 'Unlinked'],
    'toast.unlinkedAll': ['تم فك ربط كل الأرقام', 'All numbers unlinked'],
    'toast.noAccounts': ['مفيش أرقام مرتبطة.', 'No linked numbers.'],
    'toast.enterPhone': ['اكتب رقم واتساب الأول.', 'Enter a WhatsApp number first.'],
    'toast.creating': ['جاري الإنشاء…', 'Creating…'],
    'toast.created': ['تم إنشاء الحساب — جاري تجهيز كود الربط…', 'Account created — preparing the pairing code…'],
    'toast.modeChanged': ['تم تغيير نوع الحساب — جاري تجهيز كود جديد…', 'Account type changed — preparing a new code…'],
    'confirm.unlink': ['فك ربط {phone}؟ هتتمسح جلسته من فالكون.', 'Unlink {phone}? Its session will be removed from Falcon.'],
    'confirm.unlinkAll': ['فك ربط كل الأرقام ({count})؟', 'Unlink all numbers ({count})?'],
    'notice.codeReady': ['🔑 كود الربط جاهز للرقم {phone}. افتح واتساب ← الأجهزة المرتبطة ← ربط جهاز ← ربط برقم الهاتف واكتب الكود الظاهر في القائمة.', '🔑 Pairing code is ready for {phone}. Open WhatsApp → Linked devices → Link a device → Link with phone number and enter the code shown in the list.'],
    'notice.added': ['تمت إضافة {phone}. الكود هيظهر في القائمة خلال لحظات.', '{phone} was added. The code will appear in the list in a moment.'],

    'numbers.tag': ['أوتوماتيك', 'Automatic'],
    'numbers.titleHtml': ['ربط <em>أرقام</em> بضغطة', 'Link <em>numbers</em> in one tap'],
    'numbers.lead': ['ضيف أي عدد من أرقام واتساب، وفالكون يكتشف نوع الحساب تلقائياً ويجهز كود الربط.', 'Add any number of WhatsApp accounts; Falcon detects the account type automatically and prepares the pairing code.'],
    'numbers.chip1': ['✓ شخصي / أعمال', '✓ Personal / Business'],
    'numbers.chip2': ['نسخ واتساب المختلفة', 'All WhatsApp variants'],
    'numbers.chip3': ['فك ربط مستقل', 'Independent unlink'],
    'numbers.addTitle': ['＋ ربط رقم جديد', '＋ Link new number'],
    'numbers.addSub': ['اكتب الرقم واطلب كود الربط — فالكون يكتشف النوع تلقائياً وتقدر تغيّره يدوي.', 'Enter the number and request a pairing code — Falcon detects the type automatically, with a manual override.'],
    'numbers.addLabel': ['رقم واتساب', 'WhatsApp number'],
    'numbers.addPlaceholder': ['مثال: 201118568978 أو 01118568978', 'e.g. 201118568978 or 01118568978'],
    'numbers.typeLabel': ['نوع الحساب', 'Account type'],
    'numbers.typeHint': ['لو ظهرت رسالة «Use the same app on both devices» في واتساب: اختار النوع الصح (شخصي / أعمال) واضغط طلب كود أو غيّر النوع من القائمة.', 'If WhatsApp shows “Use the same app on both devices”: choose the correct type (Personal / Business) and request a new code, or change the type from the list.'],
    'numbers.addBtn': ['＋ ربط الرقم', '＋ Link number'],
    'numbers.rateHint': ['واتساب بيفرض حدود وتهدئة على طلبات الربط. كود واحد لكل رقم في كل مرة — مفيش توليد ملايين أكواد فوري.', 'WhatsApp applies rate limits to pairing requests. One code per number at a time — no instant bulk code generation.'],
    'numbers.allTitle': ['كل الأرقام', 'All numbers'],
    'numbers.allDesc': ['مرتبة من الأحدث — كل رقم فيه زر فك ربط مستقل.', 'Newest first — each number has its own unlink button.'],
    'numbers.refresh': ['↻ تحديث', '↻ Refresh'],
    'numbers.unlinkAll': ['فك ربط الكل', 'Unlink all'],

    'maker.desc': ['صانع فالكون. أداة تحكم متكاملة في واتساب — ربط أرقام، استرجاع الميديا والرسائل، معلومات الحسابات، وإدارة كاملة من لوحة واحدة.', 'The maker of Falcon. A complete WhatsApp control suite — link numbers, recover media and messages, view account info, and manage everything from one panel.'],
    'maker.contact': ['تواصل مع المطور', 'Contact developer'],
    'maker.channel': ['انضم لقناة التلجرام', 'Join Telegram channel'],
    'maker.foot': ['فالكون · الإصدار 1', 'Falcon · Version 1'],
    'maker.creditDev': ['المطور:', 'Developer:'],
    'maker.creditTool': ['الأداة:', 'Tool:'],
    'maker.creditUi': ['الواجهة:', 'Interface:'],
    'maker.linksTitle': ['روابط مهمة', 'Important links'],
    'maker.linksSub': ['تابع التحديثات والدعم', 'Updates and support'],
    'maker.devAccount': ['حساب المطور', 'Developer account'],
    'maker.telegram': ['قناة التلجرام', 'Telegram channel'],
    'maker.toolName': ['اسم الأداة', 'Tool name'],
    'maker.toolNameValue': ['فالكون', 'Falcon'],
    'maker.license': ['الترخيص', 'License'],
    'maker.licenseValue': ['استخدام شخصي', 'Personal use'],
    'maker.featuresTitle': ['مميزات فالكون', 'Falcon features'],
    'maker.f1': ['• إدارة عدة أرقام واتساب من لوحة واحدة', '• Manage multiple WhatsApp numbers from one panel'],
    'maker.f2': ['• اكتشاف تلقائي للحساب الشخصي أو الأعمال', '• Automatic personal / business detection'],
    'maker.f3': ['• استرجاع «عرض مرة واحدة» والمحذوف والمعدل', '• Recover view-once, deleted, and edited messages'],
    'maker.f4': ['• أوامر معلومات، بروفايل، حظر، وإرسال', '• Info, profile, block, and send commands'],
    'maker.f5': ['• واجهة حديثة تعمل محلياً على تيرمكس', '• A modern interface running locally on Termux'],
  };

  function detect() {
    try {
      const saved = localStorage.getItem(KEY);
      if (SUPPORTED.includes(saved)) return saved;
    } catch {}
    const nav = (navigator.languages && navigator.languages[0]) || navigator.language || 'ar';
    return /^ar\b/i.test(String(nav)) ? 'ar' : 'en';
  }

  let lang = detect();

  function t(key, vars) {
    const entry = DICT[key];
    let text = entry ? entry[lang === 'en' ? 1 : 0] : key;
    if (vars) {
      for (const [k, v] of Object.entries(vars)) text = text.split(`{${k}}`).join(String(v));
    }
    return text;
  }

  function apply(root = document) {
    const html = document.documentElement;
    html.lang = lang;
    html.dir = lang === 'ar' ? 'rtl' : 'ltr';
    root.querySelectorAll('[data-i18n]').forEach((el) => {
      el.textContent = t(el.dataset.i18n);
    });
    root.querySelectorAll('[data-i18n-html]').forEach((el) => {
      el.innerHTML = t(el.dataset.i18nHtml);
    });
    root.querySelectorAll('[data-i18n-ph]').forEach((el) => {
      el.setAttribute('placeholder', t(el.dataset.i18nPh));
    });
    root.querySelectorAll('[data-i18n-aria]').forEach((el) => {
      el.setAttribute('aria-label', t(el.dataset.i18nAria));
    });
    document.querySelectorAll('#langSwitch button').forEach((b) => {
      b.classList.toggle('on', b.dataset.lang === lang);
    });
  }

  async function syncServer(next) {
    try {
      await fetch('/api/settings/language', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ language: next }),
      });
    } catch {}
  }

  async function set(next, { reload = true } = {}) {
    if (!SUPPORTED.includes(next)) return lang;
    lang = next;
    try { localStorage.setItem(KEY, next); } catch {}
    await syncServer(next);
    apply();
    if (reload) location.reload();
    return lang;
  }

  function bindSwitch() {
    document.querySelectorAll('#langSwitch button').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.dataset.lang === lang) return;
        set(btn.dataset.lang);
      });
    });
  }

  window.FalconI18n = {
    t,
    apply,
    set,
    detect,
    get lang() { return lang; },
  };

  apply();
  // أول زيارة: نزامن لغة الجهاز مع لغة البوت
  try {
    if (!localStorage.getItem(KEY)) syncServer(lang);
  } catch {}
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => { apply(); bindSwitch(); });
  } else {
    bindSwitch();
  }
})();
