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

const upload = multer({
  storage,
  limits: { fileSize: 25 * 1024 * 1024 },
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

    const decodedFileName = decodeOriginalName(req.file.originalname);
    const baseName = path.basename(decodedFileName, path.extname(decodedFileName));
    const name = (req.body.name || baseName).trim().slice(0, 48) || 'Novo Som';
    const category = (req.body.category || 'Custom').trim().slice(0, 24) || 'Custom';
    const color = /^#[0-9a-fA-F]{6}$/.test(req.body.color || '') ? req.body.color : '#8b5cf6';
    const hotkey = (req.body.hotkey || '').trim().slice(0, 32);
    const spatialMode = ['normal', 'orbit', 'pingpong', 'left', 'right', 'door'].includes(req.body.spatialMode)
      ? req.body.spatialMode
      : 'normal';
    const volume = Math.max(0.05, Math.min(2.0, Number(req.body.volume) || 1.0));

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
