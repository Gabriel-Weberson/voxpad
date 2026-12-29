import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { app, BrowserWindow, dialog, globalShortcut, Menu, nativeImage, session, shell, Tray } from 'electron';
import { startVoxPadServer } from '../server/index.js';
import { loadLibrary } from '../server/services/store.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ICON_PATH = path.resolve(__dirname, '../build/icon.png');

// Allow immediate Web Audio playback without forcing a manual click first
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

// Single-instance lock so double-clicking VoxPad.exe brings up the existing window
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

let mainWindow = null;
let tray = null;
let serverHandle = null;
let isQuitting = false;
let shownTrayHint = false;

const MAX_GLOBAL_SHORTCUTS = 40;
const RESERVED_ACCELERATORS = new Set([
  'Alt+F4',
  'CommandOrControl+A',
  'CommandOrControl+C',
  'CommandOrControl+V',
  'CommandOrControl+X',
  'CommandOrControl+Z',
  'CommandOrControl+Y',
  'CommandOrControl+S',
  'CommandOrControl+W',
  'CommandOrControl+Q',
  'CommandOrControl+F',
  'CommandOrControl+P',
  'CommandOrControl+R',
  'CommandOrControl+T',
  'CommandOrControl+N',
  'CommandOrControl+L'
]);
const ALLOWED_EXTERNAL_HOSTS = new Set(['vb-audio.com', 'github.com', 'aka.ms']);

/**
 * Converts VoxPad hotkey strings (e.g. "Ctrl+Alt+Numpad1") to Electron accelerators ("CommandOrControl+Alt+num1").
 * Enforces an explicit key allowlist, requires Ctrl or Alt, and blocks reserved OS shortcuts.
 */
function toElectronAccelerator(combo) {
  if (!combo || typeof combo !== 'string' || combo.length > 32) return null;
  const modifiers = new Set();
  let mainKey = null;

  for (const raw of combo.split('+')) {
    const p = raw.trim();
    if (!p) continue;
    const u = p.toUpperCase();
    if (u === 'CTRL' || u === 'CONTROL') {
      modifiers.add('CommandOrControl');
    } else if (u === 'ALT') {
      modifiers.add('Alt');
    } else if (u === 'SHIFT') {
      modifiers.add('Shift');
    } else if (/^NUMPAD([0-9])$/i.test(p)) {
      if (mainKey) return null;
      mainKey = `num${p.slice(-1)}`;
    } else if (/^F([1-9]|1[0-2])$/i.test(p)) {
      if (mainKey) return null;
      mainKey = u;
    } else if (/^[A-Z0-9]$/.test(u)) {
      if (mainKey) return null;
      mainKey = u;
    } else {
      return null;
    }
  }

  if (!mainKey) return null;
  // Require at least Ctrl or Alt so normal typing keys are never hijacked OS-wide
  if (!modifiers.has('CommandOrControl') && !modifiers.has('Alt')) return null;

  const orderedMods = ['CommandOrControl', 'Alt', 'Shift'].filter((m) => modifiers.has(m));
  const acc = [...orderedMods, mainKey].join('+');
  if (RESERVED_ACCELERATORS.has(acc)) return null;
  return acc;
}

class ElectronHotkeyBridge {
  constructor() {
    this.count = 0;
    this.active = false;
    this.lastError = null;
    this.onTrigger = null;
  }

  sync(pads, enabled = true, settings = {}) {
    if (!app.isReady()) return;
    globalShortcut.unregisterAll();
    this.count = 0;
    this.lastError = null;

    if (!enabled || !Array.isArray(pads)) {
      this.active = false;
      return;
    }

    const registerOne = (combo, eventObj) => {
      if (this.count >= MAX_GLOBAL_SHORTCUTS) return;
      if (!combo || typeof combo !== 'string') return;
      const acc = toElectronAccelerator(combo);
      if (!acc) return;
      try {
        const ok = globalShortcut.register(acc, () => {
          this.onTrigger?.({ ...eventObj, hotkey: combo });
        });
        if (ok) this.count++;
      } catch (err) {
        this.lastError = err.message;
      }
    };

    const stopCombo = settings.stopAllHotkey !== undefined ? settings.stopAllHotkey : 'Ctrl+Alt+Numpad0';
    registerOne(stopCombo, { type: 'stop-all' });
    registerOne(settings.toggleVoiceHotkey, { type: 'toggle-voice' });
    registerOne(settings.toggleMicHotkey, { type: 'toggle-mic' });

    for (const pad of pads) {
      if (this.count >= MAX_GLOBAL_SHORTCUTS) break;
      if (!pad || typeof pad.hotkey !== 'string' || !pad.hotkey) continue;
      registerOne(pad.hotkey, { type: 'pad', padId: pad.id });
    }

    this.active = this.count > 0;
    refreshTrayMenu(stopCombo);
  }

  getStatus() {
    return {
      active: this.active,
      count: this.count,
      platform: 'electron-win32',
      error: this.lastError
    };
  }
}

const hotkeyBridge = new ElectronHotkeyBridge();

function refreshTrayMenu(stopCombo) {
  if (!tray) return;
  const effectiveStop =
    stopCombo !== undefined
      ? stopCombo
      : loadLibrary().settings.stopAllHotkey ?? 'Ctrl+Alt+Numpad0';
  const stopLabel = effectiveStop ? `Parar Todos os Sons (${effectiveStop})` : 'Parar Todos os Sons';

  const contextMenu = Menu.buildFromTemplate([
    {
      label: 'Abrir VoxPad',
      click: () => {
        if (mainWindow) {
          mainWindow.show();
          mainWindow.focus();
        }
      }
    },
    {
      label: stopLabel,
      click: () => {
        serverHandle?.broadcastEvent('hotkey', { type: 'stop-all', hotkey: 'Tray' });
      }
    },
    { type: 'separator' },
    {
      label: 'Sair do VoxPad',
      click: () => {
        isQuitting = true;
        app.quit();
      }
    }
  ]);

  tray.setContextMenu(contextMenu);
}

function createTray() {
  const icon = nativeImage.createFromPath(ICON_PATH).resize({ width: 16, height: 16 });
  tray = new Tray(icon);
  tray.setToolTip('VoxPad — Soundpad 8D & Voz IA (rodando em segundo plano)');
  refreshTrayMenu();
  tray.on('double-click', () => {
    if (mainWindow) {
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

function isAllowedOrigin(targetUrl, allowedOrigin) {
  try {
    return new URL(targetUrl).origin === allowedOrigin;
  } catch {
    return false;
  }
}

function isAllowedExternalUrl(targetUrl) {
  try {
    const parsed = new URL(targetUrl);
    return parsed.protocol === 'https:' && ALLOWED_EXTERNAL_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

function createWindow(url, { startHidden = false } = {}) {
  const allowedOrigin = new URL(url).origin;

  mainWindow = new BrowserWindow({
    width: 1320,
    height: 840,
    minWidth: 960,
    minHeight: 660,
    show: !startHidden,
    title: 'VoxPad — Soundpad 8D & Voz IA',
    backgroundColor: '#090b10',
    icon: ICON_PATH,
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false // Keep Web Audio 8D smooth even when minimized in games!
    }
  });

  mainWindow.setMenuBarVisibility(false);

  // Lock navigation strictly to our local VoxPad origin (prevents drag-drop or script navigation escapes)
  mainWindow.webContents.on('will-navigate', (event, navUrl) => {
    if (!isAllowedOrigin(navUrl, allowedOrigin)) {
      event.preventDefault();
    }
  });
  mainWindow.webContents.on('will-redirect', (event, navUrl) => {
    if (!isAllowedOrigin(navUrl, allowedOrigin)) {
      event.preventDefault();
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url: targetUrl }) => {
    if (!isAllowedOrigin(mainWindow.webContents.getURL(), allowedOrigin)) {
      return { action: 'deny' };
    }
    if (isAllowedExternalUrl(targetUrl)) {
      shell.openExternal(new URL(targetUrl).toString()).catch(() => {});
    }
    return { action: 'deny' };
  });
  mainWindow.loadURL(url);

  // Respect user's minimizeToTrayOnClose preference
  mainWindow.on('close', (event) => {
    const minimizeOnClose = loadLibrary().settings.minimizeToTrayOnClose !== false;
    if (!isQuitting && minimizeOnClose) {
      event.preventDefault();
      mainWindow.hide();
      if (!shownTrayHint && tray && typeof tray.displayBalloon === 'function') {
        shownTrayHint = true;
        try {
          tray.displayBalloon({
            title: 'VoxPad continua em segundo plano',
            content: 'Seus atalhos globais seguem ativos. Clique com o botão direito no ícone da bandeja para sair.'
          });
        } catch {}
      }
    } else {
      isQuitting = true;
    }
  });
}

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  }
});

app.whenReady().then(async () => {
  const userDataDir = path.join(app.getPath('userData'), 'voxpad-data');
  serverHandle = await startVoxPadServer({
    port: 0,
    dataDir: userDataDir,
    externalHotkeyProvider: hotkeyBridge,
    pickFolder: async () => {
      const res = await dialog.showOpenDialog(mainWindow, {
        title: 'Selecione a pasta do motor RVC (onde está o MMVCServerSIO.exe)',
        properties: ['openDirectory']
      });
      if (res.canceled || !res.filePaths?.length) return '';
      return res.filePaths[0];
    },
    systemHooks: {
      getOpenAtLogin: () => {
        try {
          const loginArgs = app.isPackaged ? ['--autostart'] : [path.resolve(__dirname, '..'), '--autostart'];
          return Boolean(app.getLoginItemSettings({ path: process.execPath, args: loginArgs }).openAtLogin);
        } catch {
          return false;
        }
      },
      setOpenAtLogin: (enabled) => {
        const loginArgs = app.isPackaged ? ['--autostart'] : [path.resolve(__dirname, '..'), '--autostart'];
        app.setLoginItemSettings({
          openAtLogin: Boolean(enabled),
          path: process.execPath,
          args: loginArgs
        });
        return Boolean(app.getLoginItemSettings({ path: process.execPath, args: loginArgs }).openAtLogin);
      },
      openDataFolder: async () => {
        await shell.openPath(userDataDir);
      },
      isPackaged: () => Boolean(app.isPackaged),
      getPortableExePath: () => process.env.PORTABLE_EXECUTABLE_FILE || '',
      openExternalUrl: async (url) => {
        if (isAllowedExternalUrl(String(url || ''))) {
          await shell.openExternal(new URL(url).toString());
        }
      },
      quitForUpdate: () => {
        isQuitting = true;
        app.quit();
      },
      relaunchApp: () => {
        isQuitting = true;
        app.relaunch();
        app.quit();
      }
    }
  });

  const allowedOrigin = new URL(serverHandle.url).origin;

  // Allow audio-only microphone/speaker access strictly for our local VoxPad origin (never webcam/video)
  session.defaultSession.setPermissionRequestHandler((webContents, permission, callback, details) => {
    const reqUrl = details?.requestingUrl || webContents?.getURL?.() || '';
    if (!isAllowedOrigin(reqUrl, allowedOrigin)) {
      callback(false);
      return;
    }
    if (permission === 'audioCapture' || permission === 'speaker-selection') {
      callback(true);
      return;
    }
    if (permission === 'media') {
      const types = Array.isArray(details?.mediaTypes) ? details.mediaTypes : [];
      const audioOnly = types.length > 0 && types.every((t) => t === 'audio');
      callback(audioOnly);
      return;
    }
    callback(false);
  });

  session.defaultSession.setPermissionCheckHandler((_webContents, permission, requestingOrigin, details) => {
    if (!isAllowedOrigin(requestingOrigin, allowedOrigin)) return false;
    if (permission === 'audioCapture' || permission === 'speaker-selection') return true;
    if (permission === 'media') {
      return details?.mediaType === 'audio';
    }
    return false;
  });

  hotkeyBridge.onTrigger = (event) => {
    serverHandle.broadcastEvent('hotkey', event);
  };
  serverHandle.refreshHotkeys();

  const lib = loadLibrary();
  const isAutostartLaunch = process.argv.includes('--autostart');
  const startHidden = Boolean(lib.settings.startMinimized || isAutostartLaunch);

  createTray();
  createWindow(serverHandle.url, { startHidden });
});

app.on('before-quit', async () => {
  isQuitting = true;
  globalShortcut.unregisterAll();
  if (serverHandle) {
    await serverHandle.stop().catch(() => {});
  }
});
