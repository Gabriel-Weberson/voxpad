import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import express from 'express';
import { configureDataDir, getDataPaths, initStore, loadLibrary, saveLibrary, updateSettings } from './services/store.js';
import { GlobalHotkeyManager } from './services/hotkeys.js';
import { createSoundsRouter } from './routes/sounds.js';
import { createTtsRouter } from './routes/tts.js';
import { createRvcRouter } from './routes/rvc.js';
import { getSystemDiagnostics } from './services/diagnostics.js';
import { RvcBridge } from './services/rvc-bridge.js';
import { applyUpdate, checkForUpdates } from './services/updater.js';
import { launchOfficialVbCableInstaller } from './services/vbcable-installer.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, '../public');
const INDEX_HTML_PATH = path.join(PUBLIC_DIR, 'index.html');
const PACKAGE_JSON_PATH = path.resolve(__dirname, '../package.json');
const APP_VERSION = (() => {
  try {
    return JSON.parse(fs.readFileSync(PACKAGE_JSON_PATH, 'utf-8')).version || '3.1.0';
  } catch {
    return '3.1.0';
  }
})();
const SYSTEM_ROOT = process.env.SystemRoot || 'C:\\Windows';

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
  pickFolder = null,
  systemHooks = null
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

  // Assinatura HTTP padrão Arqué Tech Solutions
  app.use((_req, res, next) => {
    res.setHeader('X-Crafted-By', 'Arque Tech Solutions');
    next();
  });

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
  let hotkeysEnabled = loadLibrary().settings.globalHotkeysEnabled !== false;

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
      externalHotkeyProvider.sync(lib.pads, hotkeysEnabled, lib.settings);
    } else if (hotkeyManager) {
      if (hotkeysEnabled && lib.settings.globalHotkeysEnabled) {
        hotkeyManager.start(lib.pads, lib.settings);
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
      version: APP_VERSION,
      mode: externalHotkeyProvider ? 'desktop-electron' : 'web-local',
      canPickFolder: typeof pickFolder === 'function',
      hotkeys: getHotkeyStatus()
    });
  });

  app.get('/api/settings', (_req, res) => {
    const lib = loadLibrary();
    res.json({ settings: lib.settings, hotkeys: getHotkeyStatus() });
  });

  app.patch('/api/settings', (req, res) => {
    const updated = updateSettings(req.body || {});
    if (req.body?.globalHotkeysEnabled !== undefined) {
      hotkeysEnabled = Boolean(req.body.globalHotkeysEnabled);
    }
    refreshHotkeys();
    res.json({ settings: updated, hotkeys: getHotkeyStatus() });
  });

  app.get('/api/system/info', (_req, res) => {
    const lib = loadLibrary();
    const { dataDir: activeDataDir } = getDataPaths();
    res.json({
      isDesktop: Boolean(externalHotkeyProvider),
      canAutostart: typeof systemHooks?.setOpenAtLogin === 'function',
      openAtLogin: typeof systemHooks?.getOpenAtLogin === 'function' ? systemHooks.getOpenAtLogin() : false,
      dataDir: activeDataDir,
      settings: lib.settings
    });
  });

  app.get('/api/system/diagnostics', async (req, res) => {
    try {
      const forceRefresh = req.query?.refresh === '1' || req.query?.refresh === 'true';
      const diag = await getSystemDiagnostics({ forceRefresh });
      res.json(diag);
    } catch (err) {
      res.status(500).json({ error: err.message || 'Falha ao executar diagnóstico do sistema.' });
    }
  });

  app.get('/api/system/updates/check', async (_req, res) => {
    try {
      const result = await checkForUpdates({
        isPackaged: typeof systemHooks?.isPackaged === 'function' ? systemHooks.isPackaged() : false,
        portableExePath:
          typeof systemHooks?.getPortableExePath === 'function' ? systemHooks.getPortableExePath() : ''
      });
      res.json(result);
    } catch (err) {
      res.status(502).json({ error: err.message || 'Falha ao verificar atualizações no GitHub.' });
    }
  });

  app.post('/api/system/updates/apply', async (_req, res) => {
    try {
      const result = await applyUpdate({
        isPackaged: typeof systemHooks?.isPackaged === 'function' ? systemHooks.isPackaged() : false,
        portableExePath:
          typeof systemHooks?.getPortableExePath === 'function' ? systemHooks.getPortableExePath() : '',
        onQuitForUpdate: systemHooks?.quitForUpdate || null,
        onRelaunchApp: systemHooks?.relaunchApp || null,
        openExternalUrl: systemHooks?.openExternalUrl || null
      });
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: err.message || 'Falha ao aplicar atualização.' });
    }
  });

  app.post('/api/system/autostart', (req, res) => {
    try {
      if (typeof systemHooks?.setOpenAtLogin !== 'function') {
        return res.status(400).json({ error: 'Iniciar com o Windows só está disponível no aplicativo desktop.' });
      }
      const openAtLogin = systemHooks.setOpenAtLogin(Boolean(req.body?.openAtLogin));
      res.json({ openAtLogin });
    } catch (err) {
      res.status(400).json({ error: err.message || 'Falha ao configurar inicialização automática.' });
    }
  });

  app.post('/api/system/open-data-folder', async (_req, res) => {
    try {
      const { dataDir: activeDataDir } = getDataPaths();
      if (typeof systemHooks?.openDataFolder === 'function') {
        await systemHooks.openDataFolder();
      } else if (process.platform === 'win32') {
        const explorerExe = path.join(SYSTEM_ROOT, 'explorer.exe');
        spawn(explorerExe, [activeDataDir], { detached: true, stdio: 'ignore', cwd: SYSTEM_ROOT }).unref();
      }
      res.json({ ok: true, dataDir: activeDataDir });
    } catch (err) {
      res.status(400).json({ error: err.message || 'Falha ao abrir pasta de dados.' });
    }
  });

  app.get('/api/system/backup', (_req, res) => {
    const lib = loadLibrary();
    const payload = {
      app: 'VoxPad',
      exportedAt: new Date().toISOString(),
      version: lib.version,
      settings: lib.settings,
      categories: lib.categories,
      pads: lib.pads
    };
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="voxpad-backup.json"');
    res.send(JSON.stringify(payload, null, 2));
  });

  app.post('/api/system/restore-backup', (req, res) => {
    try {
      const incoming = req.body;
      const hasSettings = incoming && typeof incoming.settings === 'object' && incoming.settings !== null && !Array.isArray(incoming.settings);
      const hasCategories = Array.isArray(incoming?.categories);
      const hasPads = Array.isArray(incoming?.pads);
      if (!incoming || typeof incoming !== 'object' || (!hasSettings && !hasCategories && !hasPads)) {
        return res.status(400).json({ error: 'Arquivo de backup inválido (nenhum dado do VoxPad encontrado).' });
      }
      if (hasSettings) {
        updateSettings(incoming.settings);
      }
      const refreshed = loadLibrary();
      if (hasCategories) {
        const merged = new Set(refreshed.categories.map((c) => c.toLowerCase()));
        for (const cat of incoming.categories) {
          const clean = String(cat || '').trim().slice(0, 24);
          if (clean && clean.toLowerCase() !== 'todos' && !merged.has(clean.toLowerCase())) {
            refreshed.categories.push(clean);
            merged.add(clean.toLowerCase());
          }
        }
      }
      // Restore pad metadata (name, category, color, hotkey, volume, spatialMode) for matching pad IDs
      if (Array.isArray(incoming.pads)) {
        const byId = new Map(incoming.pads.filter((p) => p?.id).map((p) => [p.id, p]));
        refreshed.pads = refreshed.pads.map((p) => {
          const saved = byId.get(p.id);
          if (!saved) return p;
          return {
            ...p,
            name: saved.name ?? p.name,
            category: saved.category ?? p.category,
            color: saved.color ?? p.color,
            hotkey: saved.hotkey ?? p.hotkey,
            volume: saved.volume ?? p.volume,
            spatialMode: saved.spatialMode ?? p.spatialMode
          };
        });
      }
      saveLibrary(refreshed);
      hotkeysEnabled = refreshed.settings.globalHotkeysEnabled !== false;
      refreshHotkeys();
      res.json({ ok: true, settings: refreshed.settings, categories: refreshed.categories, padsCount: refreshed.pads.length });
    } catch (err) {
      res.status(400).json({ error: err.message || 'Falha ao importar backup.' });
    }
  });

  app.post('/api/hotkeys/toggle', (req, res) => {
    hotkeysEnabled = Boolean(req.body?.enabled);
    updateSettings({ globalHotkeysEnabled: hotkeysEnabled });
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
      await rvcBridge.stopEngine({ onlyIfManaged: true }).catch(() => {});
      for (const res of sseClients) {
        try { res.end(); } catch {}
      }
      sseClients.clear();
      return new Promise((resolve) => {
        hotkeyManager?.stop();
        server.close(() => resolve());
        server.closeAllConnections?.();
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
    console.log(`  VoxPad v${APP_VERSION} rodando em: ${url}`);
    console.log(`  Pressione Ctrl+C para encerrar.`);
    console.log(`================================================\n`);

    if (shouldOpenBrowser && process.platform === 'win32') {
      const cmdExe = path.join(SYSTEM_ROOT, 'System32', 'cmd.exe');
      execFile(cmdExe, ['/c', 'start', '', url], { windowsHide: true, cwd: SYSTEM_ROOT }, () => {});
    }

    const shutdown = () => stop().then(() => process.exit(0));
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
  });
}
