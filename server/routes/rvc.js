import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Router } from 'express';
import multer from 'multer';

const upload = multer({
  dest: path.join(os.tmpdir(), 'voxpad-rvc-uploads'),
  limits: { fileSize: 220 * 1024 * 1024 } // Up to 220MB for .pth/.index
});

function decodeName(raw) {
  try {
    return Buffer.from(raw || '', 'latin1').toString('utf8');
  } catch {
    return raw || 'model.pth';
  }
}

export function createRvcRouter({ rvcBridge, pickFolder }) {
  const router = Router();

  router.get('/status', async (_req, res) => {
    const status = await rvcBridge.getStatus();
    res.json(status);
  });

  router.post('/pick-folder', async (req, res) => {
    try {
      let chosenPath = req.body?.path || '';
      if (!chosenPath && typeof pickFolder === 'function') {
        chosenPath = await pickFolder();
        if (!chosenPath) {
          return res.json({ cancelled: true, status: await rvcBridge.getStatus() });
        }
      }
      if (!chosenPath) {
        return res.status(400).json({ error: 'Informe o caminho da pasta onde está o MMVCServerSIO.exe.' });
      }
      const savedDir = rvcBridge.setRvcDir(chosenPath);
      res.json({ cancelled: false, rvcDir: savedDir, status: await rvcBridge.getStatus() });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  router.post('/engine/start', async (_req, res) => {
    try {
      const status = await rvcBridge.startEngine();
      res.json(status);
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  router.post('/engine/stop', async (_req, res) => {
    await rvcBridge.stopEngine();
    res.json(await rvcBridge.getStatus());
  });

  router.post('/settings', async (req, res) => {
    try {
      const info = await rvcBridge.updateMany(req.body || {});
      res.json({ ok: true, info });
    } catch (err) {
      res.status(400).json({ error: err.message || 'Falha ao atualizar configuração da Voz IA.' });
    }
  });

  router.post(
    '/upload-model',
    upload.fields([
      { name: 'pth', maxCount: 1 },
      { name: 'index', maxCount: 1 }
    ]),
    async (req, res) => {
      const pthFile = req.files?.pth?.[0];
      const idxFile = req.files?.index?.[0];
      try {
        if (!pthFile) {
          return res.status(400).json({ error: 'Selecione um arquivo .pth de modelo de voz.' });
        }
        const status = await rvcBridge.uploadModel({
          pthPath: pthFile.path,
          pthOriginalName: decodeName(pthFile.originalname),
          indexPath: idxFile?.path || null,
          indexOriginalName: idxFile ? decodeName(idxFile.originalname) : null
        });
        res.status(201).json(status);
      } catch (err) {
        res.status(400).json({ error: err.message || 'Falha ao carregar modelo .pth.' });
      } finally {
        if (pthFile?.path) fs.rmSync(pthFile.path, { force: true });
        if (idxFile?.path) fs.rmSync(idxFile.path, { force: true });
      }
    }
  );

  router.patch('/models/:slot', async (req, res) => {
    try {
      const status = await rvcBridge.renameModel(req.params.slot, req.body?.name);
      res.json(status);
    } catch (err) {
      res.status(400).json({ error: err.message || 'Falha ao renomear modelo.' });
    }
  });

  router.delete('/models/:slot', async (req, res) => {
    try {
      const status = await rvcBridge.deleteModel(req.params.slot);
      res.json(status);
    } catch (err) {
      res.status(400).json({ error: err.message || 'Falha ao excluir modelo.' });
    }
  });

  return router;
}
