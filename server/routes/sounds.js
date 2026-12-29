import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import multer from 'multer';
import {
  addCategory,
  addPad,
  deleteCategory,
  deletePad,
  getDataPaths,
  loadLibrary,
  replacePadAudio,
  resetPresets,
  updatePad
} from '../services/store.js';

const ALLOWED_EXTENSIONS = new Set(['.mp3', '.wav', '.ogg', '.webm', '.m4a', '.flac', '.aac', '.opus']);

function decodeOriginalName(rawName) {
  try {
    return Buffer.from(rawName || '', 'latin1').toString('utf8');
  } catch {
    return rawName || 'Novo Som';
  }
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    const { soundsDir } = getDataPaths();
    fs.mkdirSync(soundsDir, { recursive: true });
    cb(null, soundsDir);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const safeExt = ALLOWED_EXTENSIONS.has(ext) ? ext : '.mp3';
    const id = crypto.randomBytes(6).toString('hex');
    cb(null, `sound-${Date.now()}-${id}${safeExt}`);
  }
});

const ALLOWED_SPATIAL_MODES = new Set(['normal', 'orbit', 'pingpong', 'left', 'right', 'door']);

function safeString(val) {
  return typeof val === 'string' ? val : '';
}

const upload = multer({
  storage,
  limits: {
    fileSize: 25 * 1024 * 1024,
    files: 1,
    fields: 10,
    parts: 12,
    fieldSize: 4096,
    fieldNestingDepth: 0,
    fieldArrayIndexLimit: 0
  },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (ALLOWED_EXTENSIONS.has(ext) || file.mimetype.startsWith('audio/')) {
      cb(null, true);
    } else {
      cb(new Error('Formato de áudio não suportado. Use MP3, WAV, OGG, M4A, AAC, OPUS, WEBM ou FLAC.'));
    }
  }
});

export function createSoundsRouter({ onPadsChanged }) {
  const router = Router();

  router.get('/', (_req, res) => {
    const library = loadLibrary();
    res.json({ pads: library.pads, categories: library.categories, settings: library.settings });
  });

  router.post('/categories', (req, res) => {
    try {
      const result = addCategory(req.body?.name);
      res.status(201).json(result);
    } catch (err) {
      res.status(400).json({ error: err.message || 'Não foi possível criar a categoria.' });
    }
  });

  router.delete('/categories/:name', (req, res) => {
    const result = deleteCategory(req.params.name);
    res.json(result);
  });

  router.post('/upload', upload.single('audio'), (req, res) => {
    if (!req.file) {
      return res.status(400).json({ error: 'Nenhum arquivo de áudio enviado.' });
    }

    try {
      const decodedFileName = decodeOriginalName(req.file.originalname);
      const baseName = path.basename(decodedFileName, path.extname(decodedFileName));
      const rawName = safeString(req.body?.name).trim();
      const rawCategory = safeString(req.body?.category).trim();
      const rawColor = safeString(req.body?.color).trim();
      const rawHotkey = safeString(req.body?.hotkey).trim();
      const rawSpatial = safeString(req.body?.spatialMode).trim();
      const rawVolume = typeof req.body?.volume === 'string' || typeof req.body?.volume === 'number'
        ? Number(req.body.volume)
        : 1.0;

      const name = (rawName || baseName).trim().slice(0, 48) || 'Novo Som';
      const category = (rawCategory || 'Custom').slice(0, 24) || 'Custom';
      const color = /^#[0-9a-fA-F]{6}$/.test(rawColor) ? rawColor : '#8b5cf6';
      const hotkey = rawHotkey.slice(0, 32);
      const spatialMode = ALLOWED_SPATIAL_MODES.has(rawSpatial) ? rawSpatial : 'normal';
      const volume = Number.isFinite(rawVolume) ? Math.max(0.05, Math.min(2.0, rawVolume)) : 1.0;

      const pad = addPad({
        id: `pad-${crypto.randomBytes(5).toString('hex')}`,
        name,
        category,
        filename: req.file.filename,
        url: `/media/sounds/${req.file.filename}`,
        isPreset: false,
        color,
        hotkey,
        volume,
        spatialMode,
        createdAt: new Date().toISOString()
      });

      onPadsChanged?.();
      res.status(201).json(pad);
    } catch (err) {
      if (req.file?.path) {
        fs.rmSync(req.file.path, { force: true });
      }
      res.status(400).json({ error: err?.message || 'Falha ao salvar arquivo de áudio.' });
    }
  });

  router.patch('/:id', (req, res) => {
    const updated = updatePad(req.params.id, req.body || {});
    if (!updated) {
      return res.status(404).json({ error: 'Botão não encontrado.' });
    }
    onPadsChanged?.();
    res.json(updated);
  });

  router.put('/:id/audio', upload.single('audio'), (req, res) => {
    if (!req.file) {
      return res.status(400).json({ error: 'Nenhum arquivo de áudio enviado.' });
    }
    const updated = replacePadAudio(req.params.id, req.file.filename);
    if (!updated) {
      try { fs.unlinkSync(req.file.path); } catch {}
      return res.status(404).json({ error: 'Botão não encontrado.' });
    }
    onPadsChanged?.();
    res.json(updated);
  });

  router.delete('/:id', (req, res) => {
    const removed = deletePad(req.params.id);
    if (!removed) {
      return res.status(404).json({ error: 'Botão não encontrado.' });
    }
    onPadsChanged?.();
    res.json({ deleted: true, id: req.params.id });
  });

  router.post('/reset-presets', (_req, res) => {
    const pads = resetPresets();
    onPadsChanged?.();
    res.json({ pads });
  });

  return router;
}
