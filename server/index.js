import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import express from 'express';
import { configureDataDir, getDataPaths, initStore, loadLibrary } from './services/store.js';
import { GlobalHotkeyManager } from './services/hotkeys.js';
import { createSoundsRouter } from './routes/sounds.js';
import { createTtsRouter } from './routes/tts.js';
import { createRvcRouter } from './routes/rvc.js';
import { RvcBridge } from './services/rvc-bridge.js';
import { launchOfficialVbCableInstaller } from './services/vbcable-installer.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, '../public');
const INDEX_HTML_PATH = path.join(PUBLIC_DIR, 'index.html');

const CSP_HEADER = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "media-src 'self' blob:",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'none'",
  "form-action 'self'"
].join('; ');

function safeTokenEquals(provided, expected) {
  if (typeof provided !== 'string' || typeof expected !== 'string') return false;
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Starts the VoxPad local HTTP/SSE backend.
 * Works both embedded inside Electron (with native globalShortcut + userData persistence)
 * and standalone via `npm run start:web`.
 */
export async function startVoxPadServer({
  port = Number(process.env.PORT) || 3480,
  dataDir = null,
  externalHotkeyProvider = null,
  pickFolder = null
} = {}) {
  if (dataDir) {
    configureDataDir(dataDir);
  }
  initStore();

  const { presetsDir, soundsDir } = getDataPaths();
  const sessionToken = crypto.randomBytes(32).toString('hex');
  const indexHtmlTemplate = fs.readFileSync(INDEX_HTML_PATH, 'utf-8');
  const indexHtmlWithToken = indexHtmlTemplate.replace(
    '</head>',
    `  <meta name="voxpad-token" content="${sessionToken}" />\n</head>`
  );

  let boundPort = port;
  const app = express();
  app.disable('x-powered-by');

  // Global security headers (anti-clickjacking, CSP, MIME sniffing)
  app.use((_req, res, next) => {
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Content-Security-Policy', CSP_HEADER);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    next();
  });

  // Strict Host allowlist (blocks DNS rebinding) and Origin/Sec-Fetch-Site validation (blocks CSRF)
  app.use((req, res, next) => {
    const allowedHosts = new Set([`127.0.0.1:${boundPort}`, `localhost:${boundPort}`]);
    const host = String(req.headers.host || '').toLowerCase();
    if (!allowedHosts.has(host)) {
      return res.status(403).json({ error: 'Host não autorizado.' });
    }

    const origin = req.headers.origin;
    if (origin !== undefined) {
      const allowedOrigins = new Set([`http://127.0.0.1:${boundPort}`, `http://localhost:${boundPort}`]);
      if (!allowedOrigins.has(String(origin).toLowerCase())) {
        return res.status(403).json({ error: 'Origem cross-origin bloqueada.' });
      }
    }

    const fetchSite = req.headers['sec-fetch-site'];
    if (fetchSite !== undefined && fetchSite !== 'same-origin' && fetchSite !== 'none') {
      return res.status(403).json({ error: 'Requisição cross-site bloqueada.' });
    }

    return next();
  });

  // Require per-launch cryptographic session token for all /api and /media routes
  const requireSessionToken = (req, res, next) => {
    const headerToken = req.headers['x-voxpad-token'];
    const queryToken = req.path === '/events' ? req.query?.token : undefined;
    const provided = typeof headerToken === 'string' ? headerToken : typeof queryToken === 'string' ? queryToken : '';
    if (!safeTokenEquals(provided, sessionToken)) {
      return res.status(401).json({ error: 'Token de sessão ausente ou inválido.' });
    }
    return next();
  };

  app.use('/api', requireSessionToken);
  app.use('/media', requireSessionToken);

  app.use(express.json({ limit: '1mb' }));

  app.use('/media/presets', express.static(presetsDir));
  app.use('/media/sounds', express.static(soundsDir));

  // Serve index.html with injected per-launch session token (never cached)
  const serveIndex = (_req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.send(indexHtmlWithToken);
  };
  app.get('/', serveIndex);
  app.get('/index.html', serveIndex);

  app.use(
    express.static(PUBLIC_DIR, {
      index: false,
      setHeaders: (res) => {
        res.setHeader('Cache-Control', 'no-store');
      }
    })
  );

  const sseClients = new Set();

  function broadcastEvent(eventName, payload) {
    const data = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const res of sseClients) {
      res.write(data);
    }
  }

  let hotkeyManager = null;
  let hotkeysEnabled = true;

  if (!externalHotkeyProvider) {
    hotkeyManager = new GlobalHotkeyManager();
    hotkeyManager.on('hotkey', (event) => broadcastEvent('hotkey', event));
  }

  function getHotkeyStatus() {
    if (externalHotkeyProvider) {
      return externalHotkeyProvider.getStatus();
    }
    return hotkeyManager.getStatus();
  }

  function refreshHotkeys() {
    const lib = loadLibrary();
    if (externalHotkeyProvider) {
      externalHotkeyProvider.sync(lib.pads, hotkeysEnabled);
    } else if (hotkeyManager) {
      if (hotkeysEnabled && lib.settings.globalHotkeysEnabled) {
        hotkeyManager.start(lib.pads);
      } else {
        hotkeyManager.stop();
      }
    }
    broadcastEvent('hotkey-status', getHotkeyStatus());
  }

  app.get('/api/events', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();
    res.write(`event: connected\ndata: ${JSON.stringify({ hotkeys: getHotkeyStatus() })}\n\n`);

    sseClients.add(res);
    req.on('close', () => sseClients.delete(res));
  });

  const rvcBridge = new RvcBridge();

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      app: 'VoxPad',
      version: '3.0.0',
      mode: externalHotkeyProvider ? 'desktop-electron' : 'web-local',
      canPickFolder: typeof pickFolder === 'function',
      hotkeys: getHotkeyStatus()
    });
  });

  app.post('/api/hotkeys/toggle', (req, res) => {
    hotkeysEnabled = Boolean(req.body?.enabled);
    refreshHotkeys();
    res.json({ enabled: hotkeysEnabled, hotkeys: getHotkeyStatus() });
  });

  app.post('/api/audio/install-vbcable', async (_req, res) => {
    try {
      const result = await launchOfficialVbCableInstaller();
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err.message || 'Falha ao iniciar o instalador do VB-Cable.' });
    }
  });

  app.use('/api/sounds', createSoundsRouter({ onPadsChanged: refreshHotkeys }));
  app.use('/api/tts', createTtsRouter({ onPadsChanged: refreshHotkeys }));
  app.use('/api/rvc', createRvcRouter({ rvcBridge, pickFolder }));

  app.use((err, _req, res, _next) => {
    res.status(400).json({ error: err?.message || 'Erro interno no servidor.' });
  });

  const listenOnPort = (targetPort) =>
    new Promise((resolve, reject) => {
      const srv = http.createServer(app);
      srv.once('error', reject);
      srv.once('listening', () => {
        srv.removeListener('error', reject);
        resolve(srv);
      });
      srv.listen(targetPort, '127.0.0.1');
    });

  let server;
  try {
    server = await listenOnPort(port);
  } catch (err) {
    if (err?.code === 'EADDRINUSE' && port !== 0) {
      server = await listenOnPort(0);
    } else {
      throw err;
    }
  }

  const addr = server.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : port;
  boundPort = actualPort;
  refreshHotkeys();

  return {
    port: actualPort,
    url: `http://127.0.0.1:${actualPort}`,
    sessionToken,
    broadcastEvent,
    refreshHotkeys,
    stop: async () => {
      await rvcBridge.stopEngine().catch(() => {});
      return new Promise((resolve) => {
        hotkeyManager?.stop();
        server.close(() => resolve());
      });
    }
  };
}

// Allow direct execution via `node server/index.js`
const isDirectRun =
  process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (isDirectRun) {
  const shouldOpenBrowser = process.argv.includes('--open');
  startVoxPadServer().then(({ url, stop }) => {
    console.log(`\n================================================`);
    console.log(`  VoxPad 3.0 rodando em: ${url}`);
    console.log(`  Pressione Ctrl+C para encerrar.`);
    console.log(`================================================\n`);

    if (shouldOpenBrowser && process.platform === 'win32') {
      const cmdExe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'cmd.exe');
      execFile(cmdExe, ['/c', 'start', '', url], { windowsHide: true, cwd: process.env.SystemRoot || 'C:\\Windows' }, () => {});
    }

    const shutdown = () => stop().then(() => process.exit(0));
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
  });
}
