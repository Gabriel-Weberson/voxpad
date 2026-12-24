import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { PRESETS_DIR } from './services/presets.js';
import { SOUNDS_DIR, initStore, loadLibrary } from './services/store.js';
import { GlobalHotkeyManager } from './services/hotkeys.js';
import { createSoundsRouter } from './routes/sounds.js';
import { createTtsRouter } from './routes/tts.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, '../public');
const PORT = Number(process.env.PORT) || 3480;

initStore();

const app = express();
app.use(express.json({ limit: '1mb' }));

// Static audio media & frontend assets
app.use('/media/presets', express.static(PRESETS_DIR));
app.use('/media/sounds', express.static(SOUNDS_DIR));
app.use(express.static(PUBLIC_DIR));

// Server-Sent Events (SSE) for low-latency global hotkey triggers into the UI
const sseClients = new Set();

function broadcastEvent(eventName, payload) {
  const data = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const res of sseClients) {
    res.write(data);
  }
}

const hotkeyManager = new GlobalHotkeyManager();
hotkeyManager.on('hotkey', (event) => {
  broadcastEvent('hotkey', event);
});

function refreshHotkeys() {
  const lib = loadLibrary();
  if (lib.settings.globalHotkeysEnabled) {
    hotkeyManager.start(lib.pads);
  } else {
    hotkeyManager.stop();
  }
}

app.get('/api/events', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();
  res.write(`event: connected\ndata: ${JSON.stringify({ hotkeys: hotkeyManager.getStatus() })}\n\n`);

  sseClients.add(res);
  req.on('close', () => {
    sseClients.delete(res);
  });
});

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    app: 'VoxPad 8D',
    version: '1.0.0',
    hotkeys: hotkeyManager.getStatus()
  });
});

app.post('/api/hotkeys/toggle', (req, res) => {
  const enabled = Boolean(req.body?.enabled);
  const lib = loadLibrary();
  if (enabled) {
    hotkeyManager.start(lib.pads);
  } else {
    hotkeyManager.stop();
  }
  res.json({ hotkeys: hotkeyManager.getStatus() });
});

app.use('/api/sounds', createSoundsRouter({ onPadsChanged: refreshHotkeys }));
app.use('/api/tts', createTtsRouter({ onPadsChanged: refreshHotkeys }));

// Multer & API error handler
app.use((err, _req, res, _next) => {
  res.status(400).json({ error: err?.message || 'Erro interno no servidor.' });
});

const server = app.listen(PORT, '127.0.0.1', () => {
  refreshHotkeys();
  console.log(`\n================================================`);
  console.log(`  VoxPad 8D rodando em: http://localhost:${PORT}`);
  console.log(`  Pressione Ctrl+C para encerrar.`);
  console.log(`================================================\n`);
});

function shutdown() {
  hotkeyManager.stop();
  server.close(() => process.exit(0));
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
