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
    try {
      const { text, voice, rate, pitch, name, category, hotkey, spatialMode, color } = req.body || {};
      const mp3Buffer = await synthesizeSpeech({ text, voice, rate, pitch });

      const { soundsDir } = getDataPaths();
      const id = `tts-${crypto.randomBytes(5).toString('hex')}`;
      const filename = `${id}.mp3`;
      fs.mkdirSync(soundsDir, { recursive: true });
      fs.writeFileSync(path.join(soundsDir, filename), mp3Buffer);

      const fallbackTitle = String(text || 'Fala IA').trim().slice(0, 32);
      const padCategory = String(category || 'Voz IA').trim().slice(0, 24) || 'Voz IA';
      const pad = addPad({
        id,
        name: (name || fallbackTitle).trim().slice(0, 48),
        category: padCategory,
        filename,
        url: `/media/sounds/${filename}`,
        isPreset: false,
        color: /^#[0-9a-fA-F]{6}$/.test(color || '') ? color : '#ec4899',
        hotkey: (hotkey || '').trim().slice(0, 32),
        volume: 1.0,
        spatialMode: ['normal', 'orbit', 'pingpong', 'left', 'right', 'door'].includes(spatialMode)
          ? spatialMode
          : 'normal',
        createdAt: new Date().toISOString()
      });

      onPadsChanged?.();
      res.status(201).json(pad);
    } catch (err) {
      res.status(400).json({ error: err.message || 'Falha ao salvar fala da IA como botão.' });
    }
  });

  return router;
}
