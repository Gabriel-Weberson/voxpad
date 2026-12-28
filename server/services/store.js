import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { STARTER_PRESETS, ensurePresetSounds } from './presets.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_DATA_DIR = path.resolve(__dirname, '../../data');

let currentDataDir = DEFAULT_DATA_DIR;

export function configureDataDir(dirPath) {
  currentDataDir = dirPath ? path.resolve(dirPath) : DEFAULT_DATA_DIR;
}

export function getDataPaths() {
  return {
    dataDir: currentDataDir,
    soundsDir: path.join(currentDataDir, 'sounds'),
    presetsDir: path.join(currentDataDir, 'presets'),
    libraryFile: path.join(currentDataDir, 'library.json')
  };
}

const DEFAULT_SETTINGS = {
  globalHotkeysEnabled: true,
  defaultSpatialMode: 'normal',
  orbitSpeedHz: 0.35,
  reverbWet: 0.22,
  rvcDir: '',
  rvcUrl: 'http://127.0.0.1:18888'
};

function createInitialLibrary() {
  return {
    version: 2,
    settings: { ...DEFAULT_SETTINGS },
    pads: STARTER_PRESETS.map(({ generator, ...meta }) => ({
      ...meta,
      url: `/media/presets/${meta.filename}`,
      createdAt: new Date().toISOString()
    }))
  };
}

export function initStore() {
  const { soundsDir, presetsDir, libraryFile } = getDataPaths();
  fs.mkdirSync(soundsDir, { recursive: true });
  ensurePresetSounds(presetsDir);

  if (!fs.existsSync(libraryFile)) {
    saveLibrary(createInitialLibrary());
  }
}

export function loadLibrary() {
  initStore();
  const { libraryFile } = getDataPaths();
  try {
    const raw = fs.readFileSync(libraryFile, 'utf-8');
    const parsed = JSON.parse(raw);
    return {
      version: parsed.version || 2,
      settings: { ...DEFAULT_SETTINGS, ...(parsed.settings || {}) },
      pads: Array.isArray(parsed.pads) ? parsed.pads : []
    };
  } catch {
    const fresh = createInitialLibrary();
    saveLibrary(fresh);
    return fresh;
  }
}

export function saveLibrary(library) {
  const { dataDir, libraryFile } = getDataPaths();
  fs.mkdirSync(dataDir, { recursive: true });
  const tempFile = `${libraryFile}.tmp`;
  fs.writeFileSync(tempFile, JSON.stringify(library, null, 2), 'utf-8');
  fs.renameSync(tempFile, libraryFile);
}

export function addPad(pad) {
  const lib = loadLibrary();
  lib.pads.push(pad);
  saveLibrary(lib);
  return pad;
}

const ALLOWED_SPATIAL_MODES = new Set(['normal', 'orbit', 'pingpong', 'left', 'right', 'door']);

export function updatePad(id, patch) {
  const lib = loadLibrary();
  const idx = lib.pads.findIndex((p) => p.id === id);
  if (idx === -1) return null;

  const p = patch && typeof patch === 'object' ? patch : {};
  const current = { ...lib.pads[idx] };

  if (typeof p.name === 'string') {
    const clean = p.name.trim().slice(0, 48);
    if (clean) current.name = clean;
  }
  if (typeof p.category === 'string') {
    const clean = p.category.trim().slice(0, 24);
    if (clean) current.category = clean;
  }
  if (typeof p.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(p.color.trim())) {
    current.color = p.color.trim();
  }
  if (typeof p.hotkey === 'string') {
    current.hotkey = p.hotkey.trim().slice(0, 32);
  }
  if (p.volume !== undefined) {
    const num = Number(p.volume);
    if (Number.isFinite(num)) {
      current.volume = Math.max(0.05, Math.min(2.0, num));
    }
  }
  if (typeof p.spatialMode === 'string' && ALLOWED_SPATIAL_MODES.has(p.spatialMode)) {
    current.spatialMode = p.spatialMode;
  }

  lib.pads[idx] = current;
  saveLibrary(lib);
  return current;
}

export function deletePad(id) {
  const lib = loadLibrary();
  const idx = lib.pads.findIndex((p) => p.id === id);
  if (idx === -1) return null;

  const [removed] = lib.pads.splice(idx, 1);
  saveLibrary(lib);

  const { soundsDir } = getDataPaths();
  if (!removed.isPreset && removed.filename) {
    const safeBase = path.basename(removed.filename);
    const fullPath = path.join(soundsDir, safeBase);
    if (fullPath.startsWith(soundsDir) && fs.existsSync(fullPath)) {
      try {
        fs.unlinkSync(fullPath);
      } catch {
        // Ignore locked file errors on Windows
      }
    }
  }

  return removed;
}

export function updateSettings(patch) {
  const lib = loadLibrary();
  const allowed = ['globalHotkeysEnabled', 'defaultSpatialMode', 'orbitSpeedHz', 'reverbWet', 'rvcDir', 'rvcUrl'];
  for (const key of allowed) {
    if (patch[key] !== undefined) {
      lib.settings[key] = patch[key];
    }
  }
  saveLibrary(lib);
  return lib.settings;
}

export function resetPresets() {
  const { presetsDir } = getDataPaths();
  ensurePresetSounds(presetsDir);
  const lib = loadLibrary();
  const existingIds = new Set(lib.pads.map((p) => p.id));
  for (const preset of STARTER_PRESETS) {
    if (!existingIds.has(preset.id)) {
      const { generator, ...meta } = preset;
      lib.pads.unshift({
        ...meta,
        url: `/media/presets/${meta.filename}`,
        createdAt: new Date().toISOString()
      });
    }
  }
  saveLibrary(lib);
  return lib.pads;
}
