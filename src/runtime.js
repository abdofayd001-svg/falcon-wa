// language: JavaScript (ESM), file: src/runtime.js, runtime: Node.js 20+
// حالة البوت في الذاكرة عشان أمر «بنج» يقدر يعرض مدة التشغيل والاتصال والإحصائيات.
export const runtime = {
  startedAt: Date.now(),
  connectedAt: null,
  disconnectedAt: null,
  phone: null,
  accountMode: 'personal',
  browserLabel: 'Android',
  reconnectCount: 0,
  messagesSeen: 0,
  commandsRun: 0,
  lastMessageAt: null,
  lastCommandAt: null,
  accountsTotal: 0,
  accountsConnected: 0,
};

export function markConnected(phone, accountMode, browserLabel) {
  runtime.connectedAt = Date.now();
  runtime.disconnectedAt = null;
  if (phone) runtime.phone = phone;
  if (accountMode) runtime.accountMode = accountMode;
  if (browserLabel) runtime.browserLabel = browserLabel;
}

export function markDisconnected() {
  runtime.disconnectedAt = Date.now();
  runtime.reconnectCount += 1;
}

export function markMessage() {
  runtime.messagesSeen += 1;
  runtime.lastMessageAt = Date.now();
}

export function markCommand() {
  runtime.commandsRun += 1;
  runtime.lastCommandAt = Date.now();
}
