import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Router } from 'express';
import multer from 'multer';

function decodeName(raw) {
  try {
    return Buffer.from(raw || '', 'latin1').toString('utf8');
  } catch {
    return raw || '';
  }
}

function sanitizeModelFilename(raw, expectedExt) {
  const decoded = decodeName(raw);
  // Strip any directory separators and Windows drive prefixes (e.g. C:foo)
  const base = path.basename(decoded.replace(/\\/g, '/')).replace(/^[A-Za-z]:/, '');
  const ext = path.extname(base).toLowerCase();
  if (ext !== expectedExt) {
    throw new Error(`Extensão inválida para upload RVC. Esperado ${expectedExt}.`);
  }
  const stem = path
    .basename(base, ext)
    .replace(/[^A-Za-z0-9._-]/g, '_')
    .replace(/^\.+/, '')
    .slice(0, 80);
  return `${stem || 'model'}${expectedExt}`;
}

const upload = multer({
  dest: path.join(os.tmpdir(), 'voxpad-rvc-uploads'),
  limits: {
    fileSize: 220 * 1024 * 1024, // Up to 220MB for .pth/.index
    files: 2,
    fields: 0,
    parts: 2,
    fieldSize: 0,
    fieldNestingDepth: 0,
    fieldArrayIndexLimit: 0
  },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(decodeName(file.originalname)).toLowerCase();
    if (file.fieldname === 'pth' && ext === '.pth') {
      cb(null, true);
    } else if (file.fieldname === 'index' && ext === '.index') {
      cb(null, true);
    } else {
      cb(new Error('Arquivo inválido. Envie apenas .pth (modelo) ou .index.'));
    }
  }
});

export function createRvcRouter({ rvcBridge, pickFolder }) {
  const router = Router();

  router.get('/status', async (_req, res) => {
    const status = await rvcBridge.getStatus();
    res.json(status);
  });

  router.post('/pick-folder', async (req, res) => {
    try {
      let chosenPath = '';
      if (typeof pickFolder === 'function') {
        // In Electron mode, ALWAYS use the native OS folder dialog; never accept req.body.path
        chosenPath = await pickFolder();
        if (!chosenPath) {
          return res.json({ cancelled: true, status: await rvcBridge.getStatus() });
        }
      } else if (typeof req.body?.path === 'string') {
        chosenPath = req.body.path.trim();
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
        const safePthName = sanitizeModelFilename(pthFile.originalname, '.pth');
        const safeIdxName = idxFile ? sanitizeModelFilename(idxFile.originalname, '.index') : null;
        const status = await rvcBridge.uploadModel({
          pthPath: pthFile.path,
          pthOriginalName: safePthName,
          indexPath: idxFile?.path || null,
          indexOriginalName: safeIdxName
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
