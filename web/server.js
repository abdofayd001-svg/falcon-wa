// language: JavaScript (ESM), file: web/server.js, runtime: Node.js 20+
// سيرفر لوحة التحكم (بدون اعتماديات خارجية) + API لإدارة الحسابات.
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { ROOT_DIR } from '../src/config.js';
import { runtime } from '../src/runtime.js';
import { commands } from '../src/commands/index.js';
import { BOT_NAME, BOT_EMOJI, BOT_TITLE } from '../src/branding.js';
import { checkRoot } from '../src/root-status.js';
import { commandMeta, getLanguage, localizeText, setLanguage } from '../src/i18n.js';

const PUBLIC_DIR = path.join(ROOT_DIR, 'web', 'public');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};
const PAGES = {
  '/': 'index.html',
  '/index.html': 'index.html',
  '/numbers': 'numbers.html',
  '/numbers.html': 'numbers.html',
  '/maker': 'maker.html',
  '/maker.html': 'maker.html',
};

function json(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > 1024 * 1024) {
        reject(Object.assign(new Error(getLanguage() === 'en' ? 'Payload too large' : 'البيانات كبيرة'), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(Object.assign(new Error(getLanguage() === 'en' ? 'Invalid JSON' : 'JSON غير صالح'), { statusCode: 400 }));
      }
    });
    req.on('error', reject);
  });
}

function publicStatus(manager) {
  const accounts = manager.list().map((a) => ({
    ...a,
    error: a.error ? localizeText(a.error) : a.error,
  }));
  const isEn = getLanguage() === 'en';
  const botName = isEn ? 'Falcon' : BOT_NAME;
  return {
    bot: {
      name: botName,
      emoji: BOT_EMOJI,
      title: `${BOT_EMOJI} ${botName}`,
      version: '1',
      uptimeMs: Date.now() - runtime.startedAt,
      startedAt: runtime.startedAt,
    },
    accounts,
    stats: {
      total: accounts.length,
      connected: accounts.filter((a) => a.status === 'connected').length,
      pairing: accounts.filter((a) => a.status === 'pairing').length,
      messagesSeen: runtime.messagesSeen,
      commandsRun: runtime.commandsRun,
      reconnectCount: runtime.reconnectCount,
      lastMessageAt: runtime.lastMessageAt,
      lastCommandAt: runtime.lastCommandAt,
    },
    now: Date.now(),
  };
}

function commandCatalog() {
  return commands.map((c) => {
    const meta = commandMeta(c);
    return {
      name: meta.name,
      aliases: c.aliases || [],
      category: c.category || 'tool',
      description: meta.description,
      usage: c.usage || '',
    };
  });
}

async function handleApi(req, res, manager, url) {
  const parts = url.pathname.split('/').filter(Boolean);

  if (req.method === 'GET' && url.pathname === '/api/status') {
    return json(res, 200, publicStatus(manager));
  }
  if (req.method === 'GET' && url.pathname === '/api/settings/language') {
    return json(res, 200, { language: getLanguage() });
  }
  if (req.method === 'POST' && url.pathname === '/api/settings/language') {
    const body = await readBody(req);
    const language = setLanguage(body.language);
    return json(res, 200, { language });
  }
  if (req.method === 'GET' && url.pathname === '/api/root') {
    const root = await checkRoot({ fresh: url.searchParams.get('fresh') === '1' });
    return json(res, 200, { root });
  }
  if (req.method === 'GET' && url.pathname === '/api/commands') {
    return json(res, 200, { commands: commandCatalog() });
  }
  if (req.method === 'GET' && url.pathname === '/api/accounts') {
    return json(res, 200, { accounts: manager.list() });
  }
  if (req.method === 'POST' && url.pathname === '/api/accounts') {
    const body = await readBody(req);
    const account = await manager.addAccount({
      phone: body.phone,
      accountMode: body.accountMode,
      label: body.label,
    });
    return json(res, 201, { account });
  }
  if (req.method === 'DELETE' && url.pathname === '/api/accounts') {
    const count = await manager.removeAll();
    return json(res, 200, { removed: count });
  }

  if (parts[0] === 'api' && parts[1] === 'accounts' && parts[2]) {
    const id = decodeURIComponent(parts[2]);
    const account = manager.getPublic(id);
    if (!account) return json(res, 404, { error: getLanguage() === 'en' ? 'Account not found' : 'الحساب مش موجود' });

    if (req.method === 'GET' && parts.length === 3) return json(res, 200, { account });

    if (req.method === 'DELETE' && parts.length === 3) {
      await manager.removeAccount(id);
      return json(res, 200, { removed: true });
    }

    if (req.method === 'POST' && parts[3] === 'code') {
      try {
        const result = await manager.requestCode(id, { manual: true });
        return json(res, 200, { ...result, account: manager.getPublic(id) });
      } catch (err) {
        return json(res, err.statusCode || 500, { error: err.message, account: manager.getPublic(id) });
      }
    }

    if (req.method === 'POST' && parts[3] === 'mode') {
      try {
        const body = await readBody(req);
        const updated = await manager.setAccountMode(id, body.accountMode);
        return json(res, 200, { account: updated });
      } catch (err) {
        return json(res, err.statusCode || 500, { error: err.message });
      }
    }

    if (req.method === 'POST' && parts[3] === 'reconnect') {
      const internal = manager.accounts.get(id);
      if (internal?.status === 'logged_out') {
        return json(res, 409, { error: getLanguage() === 'en' ? 'Session was removed from WhatsApp — unlink and add the number again.' : 'الجلسة اتشالت من واتساب — افك الربط وأضف الرقم من جديد.' });
      }
      void manager.startAccount(id);
      return json(res, 200, { account: manager.getPublic(id) });
    }
  }

  return json(res, 404, { error: getLanguage() === 'en' ? 'Not found' : 'المسار غير موجود' });
}

function serveStatic(req, res, url) {
  const cleanPath = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, '') : '/';
  const page = PAGES[cleanPath];
  const rel = page || decodeURIComponent(cleanPath).replace(/^\/+/, '');
  const filePath = path.resolve(PUBLIC_DIR, rel);
  if (!filePath.startsWith(PUBLIC_DIR + path.sep) && filePath !== PUBLIC_DIR) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    fs.createReadStream(filePath).pipe(res);
  });
}

function lanAddresses() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const item of list || []) {
      if (item.family === 'IPv4' && !item.internal) out.push(item.address);
    }
  }
  return out;
}

export async function startWebServer({ manager, host, port } = {}) {
  const wantedHost = host || process.env.WA_WEB_HOST || '127.0.0.1';
  let wantedPort = Number(port || process.env.WA_WEB_PORT || 3000);
  if (!Number.isFinite(wantedPort) || wantedPort < 1) wantedPort = 3000;

  const server = http.createServer((req, res) => {
    let url;
    try {
      url = new URL(req.url, 'http://localhost');
    } catch {
      res.writeHead(400);
      res.end('Bad request');
      return;
    }
    if (url.pathname.startsWith('/api/')) {
      handleApi(req, res, manager, url).catch((err) => {
        if (!res.headersSent) json(res, err.statusCode || 500, { error: err?.message || String(err) });
        else res.end();
      });
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405);
      res.end('Method not allowed');
      return;
    }
    serveStatic(req, res, url);
  });

  let actualPort = wantedPort;
  for (let attempt = 0; attempt < 15; attempt++) {
    try {
      await new Promise((resolve, reject) => {
        const onError = (err) => {
          server.removeListener('listening', onListening);
          reject(err);
        };
        const onListening = () => {
          server.removeListener('error', onError);
          resolve();
        };
        server.once('error', onError);
        server.once('listening', onListening);
        server.listen(actualPort, wantedHost);
      });
      break;
    } catch (err) {
      if (err.code === 'EADDRINUSE') {
        actualPort += 1;
        continue;
      }
      throw err;
    }
  }

  console.log(`Dashboard: http://localhost:${actualPort}`);
  if (wantedHost === '0.0.0.0') {
    for (const ip of lanAddresses()) console.log(`Network: http://${ip}:${actualPort}`);
  } else {
    console.log('To open from another device: WA_WEB_HOST=0.0.0.0');
  }
  return { server, port: actualPort, host: wantedHost };
}
