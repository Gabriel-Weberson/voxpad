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

/**
 * Converts VoxPad hotkey strings (e.g. "Ctrl+Alt+Numpad1") to Electron accelerators ("CommandOrControl+Alt+num1").
 */
function toElectronAccelerator(combo) {
  if (!combo || typeof combo !== 'string') return null;
  const mapPart = (raw) => {
    const p = raw.trim();
    const u = p.toUpperCase();
    if (u === 'CTRL' || u === 'CONTROL') return 'CommandOrControl';
    if (u === 'ALT') return 'Alt';
    if (u === 'SHIFT') return 'Shift';
    if (/^NUMPAD([0-9])$/i.test(p)) return `num${p.slice(-1)}`;
    if (/^F([1-9]|1[0-2])$/i.test(p)) return u;
    if (u === 'SPACE') return 'Space';
    if (['INSERT', 'DELETE', 'HOME', 'END', 'PAGEUP', 'PAGEDOWN', 'UP', 'DOWN', 'LEFT', 'RIGHT'].includes(u)) {
      return p.charAt(0).toUpperCase() + p.slice(1);
    }
    if (p.length === 1) return u;
    return p;
  };
  const parts = combo.split('+').map(mapPart).filter(Boolean);
  return parts.length > 0 ? parts.join('+') : null;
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
      if (!combo) return;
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
      if (!pad.hotkey) continue;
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

function createWindow(url, { startHidden = false } = {}) {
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
      backgroundThrottling: false // Keep Web Audio 8D smooth even when minimized in games!
    }
  });

  mainWindow.setMenuBarVisibility(false);
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      shell.openExternal(url);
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
  // Automatically allow microphone access for our local VoxPad server
  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    if (permission === 'media' || permission === 'audioCapture' || permission === 'speaker-selection') {
      callback(true);
    } else {
      callback(false);
    }
  });

  const userDataDir = path.join(app.getPath('userData'), 'voxpad-data');
  serverHandle = await startVoxPadServer({
    port: 3480,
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
        if (/^https?:\/\//i.test(String(url || ''))) {
          await shell.openExternal(url);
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
