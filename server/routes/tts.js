import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import { FEMALE_AI_VOICES, synthesizeSpeech } from '../services/tts-service.js';
import { addPad, getDataPaths } from '../services/store.js';

export function createTtsRouter({ onPadsChanged }) {
  const router = Router();

  router.get('/voices', (_req, res) => {
    res.json({ voices: FEMALE_AI_VOICES });
  });

  router.post('/speak', async (req, res) => {
    try {
      const { text, voice, rate, pitch } = req.body || {};
      const mp3Buffer = await synthesizeSpeech({ text, voice, rate, pitch });
      res.setHeader('Content-Type', 'audio/mpeg');
      res.setHeader('Content-Length', mp3Buffer.length);
      res.setHeader('Cache-Control', 'no-store');
      res.send(mp3Buffer);
    } catch (err) {
      res.status(400).json({ error: err.message || 'Falha ao gerar voz de IA.' });
    }
  });

  router.post('/save-pad', async (req, res) => {
    let writtenPath = null;
    try {
      const { text, voice, rate, pitch, name, category, hotkey, spatialMode, color } = req.body || {};

      // Validate and normalize pad metadata BEFORE writing any audio file to disk
      const fallbackTitle = (typeof text === 'string' ? text : 'Fala IA').trim().slice(0, 32) || 'Fala IA';
      const safeName = (typeof name === 'string' && name.trim() ? name.trim() : fallbackTitle).slice(0, 48);
      const safeCategory =
        typeof category === 'string' && category.trim() && category.trim().toLowerCase() !== 'todos'
          ? category.trim().slice(0, 24)
          : 'Voz IA';
      const safeColor = typeof color === 'string' && /^#[0-9a-fA-F]{6}$/.test(color.trim())
        ? color.trim()
        : '#ec4899';
      const safeHotkey = typeof hotkey === 'string' ? hotkey.trim().slice(0, 32) : '';
      const safeSpatialMode = ['normal', 'orbit', 'pingpong', 'left', 'right', 'door'].includes(spatialMode)
        ? spatialMode
        : 'normal';
      const mp3Buffer = await synthesizeSpeech({ text, voice, rate, pitch });

      const { soundsDir } = getDataPaths();
      const id = `tts-${crypto.randomBytes(5).toString('hex')}`;
      const filename = `${id}.mp3`;
      fs.mkdirSync(soundsDir, { recursive: true });
      writtenPath = path.join(soundsDir, filename);
      fs.writeFileSync(writtenPath, mp3Buffer);

      const pad = addPad({
        id,
        name: safeName,
        category: safeCategory,
        filename,
        url: `/media/sounds/${filename}`,
        isPreset: false,
        color: safeColor,
        hotkey: safeHotkey,
        volume: 1.0,
        spatialMode: safeSpatialMode,
        createdAt: new Date().toISOString()
      });

      writtenPath = null;
      onPadsChanged?.();
      res.status(201).json(pad);
    } catch (err) {
      if (writtenPath) {
        fs.rmSync(writtenPath, { force: true });
      }
      res.status(400).json({ error: err.message || 'Falha ao salvar fala da IA como botão.' });
    }
  });

  return router;
}
