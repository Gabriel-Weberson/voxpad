import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { loadLibrary, updateSettings } from './store.js';

const DEFAULT_RVC_URL = 'http://127.0.0.1:18888';
const SYSTEM_ROOT = process.env.SystemRoot || 'C:\\Windows';
const POWERSHELL_EXE = path.join(SYSTEM_ROOT, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
const TASKKILL_EXE = path.join(SYSTEM_ROOT, 'System32', 'taskkill.exe');
const RVC_STDOUT_LOG = path.join(os.tmpdir(), 'voxpad-rvc-stdout.log');
const RVC_STDERR_LOG = path.join(os.tmpdir(), 'voxpad-rvc-stderr.log');
const RVC_PID_FILE = path.join(os.tmpdir(), 'voxpad-rvc.pid');

export const ALLOWED_RVC_SETTINGS = new Set([
  'serverAudioStated',
  'enableServerAudio',
  'exclusiveMode',
  'passThrough',
  'modelSlotIndex',
  'tran',
  'dstId',
  'f0Detector',
  'serverReadChunkSize',
  'extraConvertSize',
  'indexRatio',
  'gpu',
  'serverInputDeviceId',
  'serverOutputDeviceId',
  'serverMonitorDeviceId',
  'serverInputAudioGain',
  'serverOutputAudioGain',
  'serverMonitorAudioGain',
  'silentThreshold',
  'crossFadeOverlapSize',
  'inputSampleRate',
  'serverAudioSampleRate',
  'serverInputAudioSampleRate',
  'serverOutputAudioSampleRate',
  'serverMonitorAudioSampleRate'
]);

export function isSafeLocalDrivePath(rawPath) {
  if (!rawPath || typeof rawPath !== 'string') return false;
  const trimmed = rawPath.trim();
  // Reject UNC, network, and Windows device paths before touching the filesystem
  if (/^(\\\\|\/\/|\\\\\?\\|\\\\\.\\)/.test(trimmed)) return false;
  const resolved = path.resolve(trimmed);
  if (process.platform === 'win32') {
    return /^[A-Za-z]:\\/.test(resolved);
  }
  return path.isAbsolute(resolved);
}

function isLocalRegularFile(filePath) {
  if (!isSafeLocalDrivePath(filePath)) return false;
  try {
    return fs.statSync(filePath).isFile();
  } catch {
    return false;
  }
}

/**
 * Resolves the folder containing MMVCServerSIO.exe (checks chosen dir and 1 level deep).
 * Rejects UNC/network/device paths to prevent SMB credential leaks and remote binary execution.
 */
export function resolveRvcExecutable(dirPath) {
  if (!isSafeLocalDrivePath(dirPath)) return null;
  const clean = path.resolve(dirPath.trim());
  try {
    if (!fs.statSync(clean).isDirectory()) return null;
  } catch {
    return null;
  }

  const directExe = path.join(clean, 'MMVCServerSIO.exe');
  if (isLocalRegularFile(directExe)) {
    return { dir: clean, exe: directExe };
  }

  // Check 1 subfolder deep (common when extracting zip into a wrapper folder)
  try {
    const entries = fs.readdirSync(clean, { withFileTypes: true });
    for (const ent of entries) {
      if (!ent.isDirectory()) continue;
      const subDir = path.join(clean, ent.name);
      const subExe = path.join(subDir, 'MMVCServerSIO.exe');
      if (isLocalRegularFile(subExe)) {
        return { dir: subDir, exe: subExe };
      }
    }
  } catch {
    // Ignore permission errors
  }

  return null;
}

/**
 * Automatic scanning of untrusted/shared directories (C:\VoiceChanger, Downloads, etc.)
 * is intentionally disabled for security. Users must explicitly select the RVC folder.
 */
export function autoDetectRvcDir() {
  return '';
}

/**
 * Checks whether a PyTorch .pt file is a complete, non-truncated ZIP archive (contains ZIP EOCD).
 * Prevents W-Okada from crashing/hanging on truncated pretrain downloads such as pretrain/rmvpe.pt.
 */
export function isValidPyTorchZip(filePath) {
  try {
    if (!fs.existsSync(filePath)) return false;
    const stat = fs.statSync(filePath);
    if (stat.size < 1024) return false;
    const fd = fs.openSync(filePath, 'r');
    try {
      const head = Buffer.alloc(4);
      fs.readSync(fd, head, 0, 4, 0);
      // Modern PyTorch checkpoints are ZIP files starting with "PK"
      if (head[0] !== 0x50 || head[1] !== 0x4b) return true;
      const scanLen = Math.min(65536, stat.size);
      const tail = Buffer.alloc(scanLen);
      fs.readSync(fd, tail, 0, scanLen, stat.size - scanLen);
      return tail.includes(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return false;
  }
}

/**
 * Maps f0Detector safely when pretrain/rmvpe.pt is missing or corrupted on disk.
 * Falls back to rmvpe_onnx (GPU ONNX) if pretrain/rmvpe.onnx is present, else fcpe.
 */
export function resolveSafeF0Detector(rvcDir, desiredF0) {
  const f0 = String(desiredF0 || '').trim();
  if (f0 !== 'rmvpe') return f0 || 'rmvpe_onnx';

  const rmvpePt = path.join(rvcDir, 'pretrain', 'rmvpe.pt');
  if (isValidPyTorchZip(rmvpePt)) {
    return 'rmvpe';
  }

  const rmvpeOnnx = path.join(rvcDir, 'pretrain', 'rmvpe.onnx');
  if (fs.existsSync(rmvpeOnnx) && fs.statSync(rmvpeOnnx).size > 1024 * 1024) {
    return 'rmvpe_onnx';
  }
  return 'fcpe';
}

/**
 * Parses MMVCServerSIO.exe arguments from start_http.bat if available,
 * falling back to standard W-Okada v1.5.3.18a headless HTTP flags.
 */
function buildRvcArgs(rvcDir) {
  const fallback = [
    '-p', '18888',
    '--https', 'false',
    '--content_vec_500', 'pretrain/checkpoint_best_legacy_500.pt',
    '--content_vec_500_onnx', 'pretrain/content_vec_500.onnx',
    '--content_vec_500_onnx_on', 'true',
    '--hubert_base', 'pretrain/hubert_base.pt',
    '--hubert_base_jp', 'pretrain/rinna_hubert_base_jp.pt',
    '--hubert_soft', 'pretrain/hubert/hubert-soft-0d54a1f4.pt',
    '--nsf_hifigan', 'pretrain/nsf_hifigan/model',
    '--crepe_onnx_full', 'pretrain/crepe_onnx_full.onnx',
    '--crepe_onnx_tiny', 'pretrain/crepe_onnx_tiny.onnx',
    '--rmvpe', 'pretrain/rmvpe.pt',
    '--model_dir', 'model_dir',
    '--samples', 'samples.json'
  ];

  let tokens = fallback;
  const batPath = path.join(rvcDir, 'start_http.bat');
  if (fs.existsSync(batPath)) {
    try {
      // Join Windows batch multiline continuations (trailing ^) before searching
      const content = fs.readFileSync(batPath, 'utf-8').replace(/\^\s*\r?\n/g, ' ');
      const line = content
        .split(/\r?\n/)
        .find((l) => /MMVCServerSIO\.exe/i.test(l) && !/^\s*(rem|::)/i.test(l));
      if (line) {
        const afterExe = line.replace(/^.*?MMVCServerSIO\.exe["']?\s*/i, '').trim();
        if (afterExe) {
          const parsed = [];
          const regex = /"([^"]*)"|'([^']*)'|(\S+)/g;
          let m;
          while ((m = regex.exec(afterExe)) !== null) {
            const tok = m[1] ?? m[2] ?? m[3];
            if (tok && tok !== '^') parsed.push(tok);
          }
          if (parsed.length >= 4) tokens = parsed;
        }
      }
    } catch {
      tokens = fallback;
    }
  }

  const finalArgs = [...tokens];
  // Ensure rmvpe_onnx path is passed explicitly when available
  const rmvpeOnnxPath = path.join(rvcDir, 'pretrain', 'rmvpe.onnx');
  if (!finalArgs.includes('--rmvpe_onnx') && fs.existsSync(rmvpeOnnxPath)) {
    finalArgs.push('--rmvpe_onnx', 'pretrain/rmvpe.onnx');
  }
  if (!finalArgs.includes('--logLevel')) {
    finalArgs.push('--logLevel', 'info');
  }
  return finalArgs;
}

/**
 * Starts a lightweight hidden PowerShell Win32 watcher that continuously hides
 * the "voice-changer-native-client" / "VCClient" Electron window spawned by MMVCServerSIO.exe
 * using EnumWindows + ShowWindow(SW_HIDE), keeping the GPU engine alive in background.
 */
export function startNativeClientWindowHider() {
  if (process.platform !== 'win32') return null;
  const ps = [
    '$code = @"',
    'using System;',
    'using System.Text;',
    'using System.Runtime.InteropServices;',
    'public static class VoxWinHider {',
    '  public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);',
    '  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);',
    '  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);',
    '  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);',
    '  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);',
    '  public static int HideAll() {',
    '    int hidden = 0;',
    '    EnumWindows((hWnd, lParam) => {',
    '      if (!IsWindowVisible(hWnd)) return true;',
    '      var sb = new StringBuilder(256);',
    '      GetWindowText(hWnd, sb, sb.Capacity);',
    '      var title = sb.ToString();',
    '      if (title.IndexOf("voice-changer-native-client", StringComparison.OrdinalIgnoreCase) >= 0 ||',
    '          title.Equals("VCClient", StringComparison.OrdinalIgnoreCase)) {',
    '        ShowWindow(hWnd, 0);',
    '        hidden++;',
    '      }',
    '      return true;',
    '    }, IntPtr.Zero);',
    '    return hidden;',
    '  }',
    '}',
    '"@',
    'Add-Type -TypeDefinition $code',
    'while ($true) {',
    '  [VoxWinHider]::HideAll() | Out-Null',
    '  Start-Sleep -Milliseconds 150',
    '}'
  ].join('\r\n');

  const encoded = Buffer.from(ps, 'utf16le').toString('base64');
  try {
    return spawn(
      POWERSHELL_EXE,
      ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-EncodedCommand', encoded],
      { windowsHide: true, stdio: 'ignore', cwd: SYSTEM_ROOT }
    );
  } catch {
    return null;
  }
}

/**
 * Deduplicates PortAudio devices across Windows host APIs (WASAPI, DirectSound, MME, WDM-KS).
 * Prefers Windows WASAPI (lowest latency, native 48 kHz matching VB-Cable & RVC 48k models,
 * paired with automatic per-device sample rate sync in updateMany), falling back to DirectSound/MME.
 */
function cleanAudioDeviceList(rawList) {
  if (!Array.isArray(rawList)) return [];

  const isJunk = (name) =>
    /mapeador de som|sound mapper|driver de som prim|driver de captura de som prim|primary sound|wdm-ks|virtual desktop|steam streaming/i.test(
      name || ''
    );

  const apiScore = (hostApi) => {
    const h = (hostApi || '').toLowerCase();
    if (h.includes('wasapi')) return 3;
    if (h.includes('directsound')) return 2;
    if (h.includes('mme')) return 1;
    return 0; // Skip WDM-KS (unstable)
  };

  // Canonical key to collapse truncated MME names & duplicates
  const canonicalKey = (name) => {
    const clean = (name || '')
      .replace(/\s*\([^)]*wasapi[^)]*\)/gi, '')
      .replace(/\s*\([^)]*directsound[^)]*\)/gi, '')
      .replace(/\s*\([^)]*mme[^)]*\)/gi, '')
      .trim()
      .toLowerCase();
    if (/cable input|cable in 16ch/i.test(clean)) return 'vb-cable-input';
    if (/cable output/i.test(clean)) return 'vb-cable-output';
    if (/voicemeeter input/i.test(clean)) return 'voicemeeter-input';
    if (/voicemeeter output/i.test(clean)) return 'voicemeeter-output';
    return clean.slice(0, 26);
  };

  const friendlyLabel = (name) => {
    const n = (name || '').trim();
    if (/cable input|cable in 16ch/i.test(n)) return 'Cabo Virtual (VB-Cable Input)';
    if (/cable output/i.test(n)) return 'Cabo Virtual (VB-Cable Output)';
    return n;
  };

  const bestByKey = new Map();
  for (const d of rawList) {
    if (!d || !d.name || isJunk(d.name)) continue;
    const score = apiScore(d.hostAPI);
    if (score === 0) continue;

    // Prefer CABLE Input (2ch stereo) over CABLE In 16ch
    const bonus = /cable input/i.test(d.name) && !/16ch/i.test(d.name) ? 0.5 : 0;
    const totalScore = score + bonus;

    const key = canonicalKey(d.name);
    const prev = bestByKey.get(key);
    if (!prev || totalScore > prev.totalScore) {
      bestByKey.set(key, {
        index: d.index,
        name: friendlyLabel(d.name),
        rawName: d.name,
        hostAPI: d.hostAPI || '',
        defaultSampleRate: Math.round(Number(d.default_samplerate) || 48000),
        totalScore
      });
    }
  }

  return [...bestByKey.values()]
    .map(({ totalScore, ...rest }) => rest)
    .sort((a, b) => {
      // Put VB-Cable and USB Audio headsets first, HDMI monitors last
      const rank = (x) => {
        if (/cabo virtual|voicemeeter/i.test(x.name)) return 0;
        if (/usb|headset|headphone|fone|microfone|alto-falantes/i.test(x.name) && !/nvidia|amd|monitor|ultrawide|odyssey/i.test(x.name)) return 1;
        return 2;
      };
      return rank(a) - rank(b);
    });
}

/**
 * Prevents MMVCServerSIO v1.5.3.18a from crashing/hanging on boot due to:
 * 1) Stale PortAudio device IDs or serverAudioStated=1 in stored_setting.json after reboot.
 * 2) Truncated/corrupted pretrain/rmvpe.pt referenced by f0Detector="rmvpe" in stored_setting.json.
 * 3) Incompatible RVC v2 .index files crashing faiss ("Loading index..." infinite hang) in model_dir/<slot>/params.json.
 */
function sanitizeStoredSettings(rvcDir) {
  const settingsPath = path.join(rvcDir, 'stored_setting.json');
  if (fs.existsSync(settingsPath)) {
    try {
      const raw = fs.readFileSync(settingsPath, 'utf-8');
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        parsed.serverAudioStated = 0;
        parsed.enableServerAudio = 0;
        parsed.serverInputDeviceId = -1;
        parsed.serverOutputDeviceId = -1;
        parsed.serverMonitorDeviceId = -1;
        parsed.indexRatio = 0;
        if (parsed.silentThreshold !== undefined) {
          const st = Number(parsed.silentThreshold);
          parsed.silentThreshold = Number.isFinite(st) ? st : 0.00001;
        }
        parsed.f0Detector = resolveSafeF0Detector(rvcDir, parsed.f0Detector || 'rmvpe_onnx');
        fs.writeFileSync(settingsPath, JSON.stringify(parsed, null, 2), 'utf-8');
      }
    } catch {
      try {
        fs.rmSync(settingsPath, { force: true });
      } catch {}
    }
  }

  // Safely disable incompatible RVC v2 .index files (*.index -> *.index.disabled) and clear
  // params.json references so W-Okada 1.5.3.18a's faiss never hangs on "Loading index...".
  const modelDir = path.join(rvcDir, 'model_dir');
  if (fs.existsSync(modelDir)) {
    try {
      for (const ent of fs.readdirSync(modelDir, { withFileTypes: true })) {
        if (!ent.isDirectory()) continue;
        const slotDir = path.join(modelDir, ent.name);
        try {
          for (const f of fs.readdirSync(slotDir)) {
            if (f.toLowerCase().endsWith('.index')) {
              const from = path.join(slotDir, f);
              const to = `${from}.disabled`;
              if (!fs.existsSync(to)) {
                fs.renameSync(from, to);
              }
            }
          }
        } catch {
          // Ignore locked files
        }

        const paramsPath = path.join(slotDir, 'params.json');
        if (!fs.existsSync(paramsPath)) continue;
        try {
          const params = JSON.parse(fs.readFileSync(paramsPath, 'utf-8'));
          if (params && (params.indexFile || params.index_file)) {
            params.indexFile = '';
            if (params.index_file !== undefined) params.index_file = '';
            fs.writeFileSync(paramsPath, JSON.stringify(params, null, 2), 'utf-8');
          }
        } catch {
          // Ignore malformed slot params
        }
      }
    } catch {
      // Ignore permission errors
    }
  }
}

function killGhostRvcProcesses() {
  if (process.platform !== 'win32') return;
  try {
    spawnSync(TASKKILL_EXE, ['/IM', 'MMVCServerSIO.exe', '/T', '/F'], {
      windowsHide: true,
      stdio: 'ignore',
      cwd: SYSTEM_ROOT
    });
    spawnSync(TASKKILL_EXE, ['/IM', 'voice-changer-native-client.exe', '/T', '/F'], {
      windowsHide: true,
      stdio: 'ignore',
      cwd: SYSTEM_ROOT
    });
  } catch {}
}

function isPidAlive(pid) {
  if (!pid || !Number.isInteger(pid)) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function readTailFromFile(filePath, maxLines = 10) {
  try {
    if (!fs.existsSync(filePath)) return [];
    const content = fs.readFileSync(filePath, 'utf-8');
    if (!content) return [];
    return content
      .slice(-16384)
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !/^INFO:\s+127\.0\.0\.1:\d+\s+-\s+"GET \/assets\//.test(l))
      .slice(-maxLines)
      .map((l) => l.slice(0, 220));
  } catch {
    return [];
  }
}

function findPreferredDefaultSlot(slots) {
  if (!Array.isArray(slots) || slots.length === 0) return -1;
  // Prefer user's custom PyTorch .pth models (e.g. egirl, Jett) over built-in Japanese ONNX samples
  const customPth = slots.find((s) => /\.pth$/i.test(s.modelFile || ''));
  return customPth ? customPth.slotIndex : slots[0].slotIndex;
}

export class RvcBridge {
  constructor() {
    this.procPid = null;
    this.hiderProc = null;
    this.starting = false;
    this.startPromise = null;
    this.uploading = false;
    this.lastLog = '';
    this.logLines = [];
    this.lastError = null;
    this.lastFetchError = null;
    this._rawDeviceMap = new Map();
    this._settingsQueue = Promise.resolve();
    this._cableOutputOverride = null;
  }

  _enqueue(fn) {
    const run = this._settingsQueue.then(fn, fn);
    this._settingsQueue = run.catch(() => {});
    return run;
  }

  _findAlternateCableOutputId(currentId) {
    const cur = this._rawDeviceMap.get(Number(currentId));
    if (!cur || !/cable in|cable input/i.test(cur.name || '')) return -1;
    const is16ch = /16ch/i.test(cur.name || '');
    for (const d of this._rawDeviceMap.values()) {
      if (d.kind !== 'audiooutput' || d.index === cur.index) continue;
      if (d.hostAPI !== cur.hostAPI) continue;
      if (!/cable in|cable input/i.test(d.name || '')) continue;
      if (/16ch/i.test(d.name || '') !== is16ch) {
        return d.index;
      }
    }
    return -1;
  }

  _readLogTail(maxLines = 14) {
    const fileLines = [
      ...readTailFromFile(RVC_STDERR_LOG, 6),
      ...readTailFromFile(RVC_STDOUT_LOG, 8)
    ];
    const merged = [...this.logLines, ...fileLines];
    return merged.slice(-maxLines);
  }

  _pushLog(chunk) {
    const lines = String(chunk || '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    for (const line of lines) {
      this.lastLog = line.slice(0, 160);
      this.logLines.push(line.slice(0, 220));
      if (this.logLines.length > 25) this.logLines.shift();
    }
  }

  _ensureHiderRunning() {
    if (!this.hiderProc || this.hiderProc.killed || this.hiderProc.exitCode !== null) {
      this.hiderProc = startNativeClientWindowHider();
    }
  }

  _stopHider() {
    if (this.hiderProc && !this.hiderProc.killed) {
      try {
        this.hiderProc.kill();
      } catch {}
    }
    this.hiderProc = null;
  }

  getConfig() {
    const lib = loadLibrary();
    const rvcDir = typeof lib.settings.rvcDir === 'string' ? lib.settings.rvcDir : '';
    const rvcUrl = (lib.settings.rvcUrl || DEFAULT_RVC_URL).replace(/\/$/, '');
    const resolved = resolveRvcExecutable(rvcDir);
    return {
      rvcDir: resolved?.dir || rvcDir,
      rvcUrl,
      hasExecutable: Boolean(resolved)
    };
  }

  setRvcDir(dirPath) {
    const resolved = resolveRvcExecutable(dirPath);
    if (!resolved) {
      throw new Error('Arquivo MMVCServerSIO.exe não encontrado nessa pasta. Selecione a pasta extraída do W-Okada.');
    }
    updateSettings({ rvcDir: resolved.dir });
    return resolved.dir;
  }

  async fetchInfo(timeoutMs = 2500) {
    const { rvcUrl } = this.getConfig();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(`${rvcUrl}/info`, { signal: controller.signal });
      if (!res.ok) {
        this.lastFetchError = `HTTP ${res.status} em ${rvcUrl}/info`;
        return null;
      }
      this.lastFetchError = null;
      const data = await res.json();
      if (data && typeof data === 'object') {
        this._cacheRawDevices(data);
      }
      return data;
    } catch (err) {
      this.lastFetchError = err?.cause?.code || err?.message || 'sem resposta';
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  _cacheRawDevices(raw) {
    const all = [
      ...(Array.isArray(raw.serverAudioInputDevices) ? raw.serverAudioInputDevices : []),
      ...(Array.isArray(raw.serverAudioOutputDevices) ? raw.serverAudioOutputDevices : [])
    ];
    for (const d of all) {
      if (d && Number.isInteger(d.index)) {
        this._rawDeviceMap.set(d.index, d);
      }
    }
  }

  _getDeviceSampleRate(deviceId) {
    const id = Number(deviceId);
    if (!Number.isInteger(id) || id < 0) return null;
    const dev = this._rawDeviceMap.get(id);
    if (!dev) return null;
    const sr = Math.round(Number(dev.default_samplerate));
    return sr >= 16000 && sr <= 192000 ? sr : null;
  }

  normalizeInfo(raw) {
    if (!raw) return null;

    const slots = Array.isArray(raw.modelSlots)
      ? raw.modelSlots
          .map((s, idx) => ({
            slotIndex: s.slotIndex ?? idx,
            name: s.name || '',
            modelFile: s.modelFile || '',
            indexFile: s.indexFile || '',
            defaultTune: s.defaultTune ?? 0,
            voiceChangerType: s.voiceChangerType || 'RVC',
            speakers: s.speakers && typeof s.speakers === 'object' ? s.speakers : {}
          }))
          .filter((s) => Boolean(s.modelFile))
      : [];

    const activeSlot = slots.find((s) => String(s.slotIndex) === String(raw.modelSlotIndex));

    const gpus = Array.isArray(raw.gpus)
      ? raw.gpus.map((g) => ({ id: g.id, name: g.name || `GPU ${g.id}`, memory: g.memory || 0 }))
      : [];

    const inputDevices = cleanAudioDeviceList(raw.serverAudioInputDevices);
    const outputDevices = cleanAudioDeviceList(raw.serverAudioOutputDevices);

    return {
      running: Boolean(raw.serverAudioStated) && Boolean(raw.enableServerAudio),
      enableServerAudio: Number(raw.enableServerAudio || 0),
      serverAudioStated: Number(raw.serverAudioStated || 0),
      passThrough: Boolean(raw.passThrough),
      modelSlotIndex: raw.modelSlotIndex ?? -1,
      activeVoiceChangerType: activeSlot?.voiceChangerType || 'RVC',
      supportsPitchSlider: raw.tran !== undefined || (activeSlot?.voiceChangerType || 'RVC') === 'RVC',
      dstId: Number(raw.dstId ?? 0),
      activeSpeakers: activeSlot?.speakers || {},
      tran: Number(raw.tran ?? 0),
      f0Detector: raw.f0Detector || 'rmvpe_onnx',
      serverReadChunkSize: Number(raw.serverReadChunkSize ?? 256),
      extraConvertSize: Number(raw.extraConvertSize ?? 8192),
      silentThreshold: Number(raw.silentThreshold ?? 0.00001),
      indexRatio: Number(raw.indexRatio ?? 0),
      gpu: Number(raw.gpu ?? 0),
      serverInputDeviceId: Number(raw.serverInputDeviceId ?? -1),
      serverOutputDeviceId: Number(raw.serverOutputDeviceId ?? -1),
      serverMonitorDeviceId: Number(raw.serverMonitorDeviceId ?? -1),
      serverInputAudioGain: Number(raw.serverInputAudioGain ?? 1),
      serverOutputAudioGain: Number(raw.serverOutputAudioGain ?? 1),
      serverMonitorAudioGain: Number(raw.serverMonitorAudioGain ?? 1),
      slots,
      gpus,
      inputDevices,
      outputDevices
    };
  }

  async getStatus() {
    const cfg = this.getConfig();
    const rawInfo = await this.fetchInfo(1800);
    const tail = this._readLogTail(12);
    return {
      connected: Boolean(rawInfo),
      starting: this.starting && !rawInfo,
      managedByVoxPad: Boolean(this.procPid),
      rvcDir: cfg.rvcDir,
      hasExecutable: cfg.hasExecutable,
      lastError: this.lastError,
      lastFetchError: rawInfo ? null : this.lastFetchError,
      lastLog: this.lastLog,
      logTail: tail,
      info: this.normalizeInfo(rawInfo)
    };
  }

  async startEngine() {
    if (this.startPromise) {
      return this.startPromise;
    }
    this.startPromise = this._startEngineInternal().finally(() => {
      this.startPromise = null;
    });
    return this.startPromise;
  }

  async _startEngineInternal() {
    // Already running externally or internally? Just connect and keep native wrapper hidden!
    const existing = await this.fetchInfo(1500);
    if (existing) {
      this._ensureHiderRunning();
      this.starting = false;
      this.lastError = null;
      return this.getStatus();
    }

    const cfg = this.getConfig();
    const resolved = resolveRvcExecutable(cfg.rvcDir);
    if (!resolved) {
      throw new Error('Pasta do motor RVC não configurada. Clique em "Escolher Pasta do Motor RVC" primeiro.');
    }

    if (this.procPid && !this.starting) {
      await this.stopEngine();
    }

    // Kill any hung ghost MMVCServerSIO holding port 18888 (since fetchInfo already confirmed it's unresponsive)
    killGhostRvcProcesses();
    // Sanitize stored_setting.json (stale audio device IDs, corrupted rmvpe.pt, hanging .index files)
    sanitizeStoredSettings(resolved.dir);

    try { fs.rmSync(RVC_STDOUT_LOG, { force: true }); } catch {}
    try { fs.rmSync(RVC_STDERR_LOG, { force: true }); } catch {}
    try { fs.rmSync(RVC_PID_FILE, { force: true }); } catch {}

    this.starting = true;
    this.lastError = null;
    this.logLines = [];
    this._cableOutputOverride = null;
    this._pushLog('Iniciando motor GPU em console oculto nativo do Windows...');
    const args = buildRvcArgs(resolved.dir);

    // Pre-warm Win32 window hider so voice-changer-native-client is hidden immediately
    this._ensureHiderRunning();
    await new Promise((r) => setTimeout(r, 600));

    // Launch via static PowerShell script reading JSON from env var (zero string interpolation / quote breakout)
    // with stdio:'ignore' + PID file so child processes NEVER inherit a Node stdout pipe handle!
    const launchPs = [
      "$env:PYTHONUNBUFFERED = '1'",
      '$cfg = $env:VOXPAD_RVC_LAUNCH_JSON | ConvertFrom-Json',
      '$p = Start-Process -FilePath $cfg.exe -ArgumentList @($cfg.args) -WorkingDirectory $cfg.dir -RedirectStandardOutput $cfg.stdoutLog -RedirectStandardError $cfg.stderrLog -WindowStyle Hidden -PassThru',
      '[System.IO.File]::WriteAllText($cfg.pidFile, [string]$p.Id)'
    ].join('\r\n');

    await new Promise((resolve) => {
      const launcher = spawn(
        POWERSHELL_EXE,
        ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-EncodedCommand', Buffer.from(launchPs, 'utf16le').toString('base64')],
        {
          windowsHide: true,
          stdio: 'ignore',
          cwd: SYSTEM_ROOT,
          env: {
            ...process.env,
            VOXPAD_RVC_LAUNCH_JSON: JSON.stringify({
              exe: resolved.exe,
              dir: resolved.dir,
              args,
              stdoutLog: RVC_STDOUT_LOG,
              stderrLog: RVC_STDERR_LOG,
              pidFile: RVC_PID_FILE
            })
          }
        }
      );
      const timer = setTimeout(() => resolve(), 8000);
      launcher.once('exit', () => { clearTimeout(timer); resolve(); });
      launcher.once('error', () => { clearTimeout(timer); resolve(); });
    });

    const pidText = fs.existsSync(RVC_PID_FILE) ? fs.readFileSync(RVC_PID_FILE, 'utf-8').trim() : '';
    const pid = Number(pidText);
    if (!Number.isInteger(pid) || pid <= 0) {
      this.starting = false;
      this._stopHider();
      this.lastError = 'Falha ao iniciar MMVCServerSIO.exe (PID não gerado pelo launcher).';
      return this.getStatus();
    }

    this.procPid = pid;
    this._pushLog(`MMVCServerSIO.exe iniciado (PID ${pid}). Aguardando PyTorch + CUDA na porta 18888...`);

    // Wait up to 60s for MMVCServerSIO HTTP API to finish loading PyTorch + CUDA models
    const deadline = Date.now() + 60000;
    let exitedChecks = 0;
    while (Date.now() < deadline && this.procPid) {
      const info = await this.fetchInfo(1500);
      if (info) {
        this.starting = false;
        this._pushLog('Motor GPU conectado com sucesso!');
        const normalized = this.normalizeInfo(info);

        // Ensure NVIDIA RTX/GTX GPU is active
        const nvidia = normalized?.gpus.find((g) => /nvidia|rtx|gtx/i.test(g.name));
        if (nvidia && normalized.gpu !== nvidia.id) {
          await this.updateSetting('gpu', nvidia.id).catch(() => {});
        }

        // Ensure a valid f0Detector is active (avoid corrupted rmvpe.pt)
        const safeF0 = resolveSafeF0Detector(resolved.dir, normalized?.f0Detector);
        if (normalized && normalized.modelSlotIndex >= 0 && safeF0 !== normalized.f0Detector) {
          await this.updateSetting('f0Detector', safeF0).catch(() => {});
        }

        // Auto-load preferred voice model if starting with no slot selected (-1)
        if (normalized && normalized.modelSlotIndex < 0 && normalized.slots.length > 0) {
          const defaultSlot = findPreferredDefaultSlot(normalized.slots);
          if (defaultSlot >= 0) {
            this._pushLog(`Carregando modelo de voz inicial (slot ${defaultSlot})...`);
            await this.updateSetting('modelSlotIndex', defaultSlot).catch(() => {});
            await this.updateSetting('f0Detector', safeF0).catch(() => {});
          }
        }

        return this.getStatus();
      }

      if (!isPidAlive(pid)) {
        exitedChecks++;
        if (exitedChecks >= 2) {
          this.starting = false;
          this.procPid = null;
          const tail = this._readLogTail(6).join(' | ');
          this.lastError = `O motor RVC encerrou durante a inicialização.${tail ? ` Detalhe: ${tail}` : ''}`;
          return this.getStatus();
        }
      }

      await new Promise((r) => setTimeout(r, 1000));
    }

    this.starting = false;
    if (!this.lastError) {
      const errHint = readTailFromFile(RVC_STDOUT_LOG, 4).find((l) => /error|exception|traceback/i.test(l));
      this.lastError = `O motor RVC não respondeu em 60s (${errHint || this.lastFetchError || 'sem resposta'}).`;
    }
    return this.getStatus();
  }

  async stopEngine({ onlyIfManaged = false } = {}) {
    if (onlyIfManaged && !this.procPid) {
      this._stopHider();
      this.starting = false;
      return;
    }

    // Gracefully stop audio processing first
    await this.updateSetting('serverAudioStated', 0).catch(() => {});
    this._stopHider();

    if (this.procPid) {
      try {
        if (process.platform === 'win32') {
          // Scope taskkill to MMVCServerSIO.exe so a recycled PID can never kill an unrelated process
          spawnSync(
            TASKKILL_EXE,
            ['/FI', 'IMAGENAME eq MMVCServerSIO.exe', '/PID', String(this.procPid), '/T', '/F'],
            { windowsHide: true, stdio: 'ignore', cwd: SYSTEM_ROOT }
          );
        }
      } catch {
        // Ignore
      }
      this.procPid = null;
    }
    if (!onlyIfManaged) {
      killGhostRvcProcesses();
    }
    this.starting = false;
  }

  async updateSetting(key, val) {
    if (!ALLOWED_RVC_SETTINGS.has(String(key))) {
      throw new Error(`Configuração RVC não permitida: "${String(key)}".`);
    }
    const cfg = this.getConfig();
    let effectiveVal = val;

    if (key === 'f0Detector' && cfg.rvcDir) {
      effectiveVal = resolveSafeF0Detector(cfg.rvcDir, val);
    }

    const form = new URLSearchParams();
    form.set('key', String(key));
    form.set('val', String(effectiveVal));

    const res = await fetch(`${cfg.rvcUrl}/update_settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
      signal: AbortSignal.timeout(10000)
    });

    if (!res.ok) {
      throw new Error(`Motor RVC recusou o ajuste "${key}" (HTTP ${res.status}).`);
    }

    const data = await res.json();
    // W-Okada returns HTTP 200 with JSON null when a Python exception occurs inside /update_settings
    if (data === null || typeof data !== 'object') {
      const errLine = readTailFromFile(RVC_STDOUT_LOG, 8)
        .reverse()
        .find((l) => /error|exception|post_update_settings/i.test(l));
      throw new Error(
        `Motor RVC falhou ao aplicar "${key}=${effectiveVal}".${errLine ? ` (${errLine})` : ''}`
      );
    }

    this._cacheRawDevices(data);
    return data;
  }

  async updateMany(settingsObj) {
    return this._enqueue(() => this._updateManyInternal(settingsObj));
  }

  async _updateManyInternal(settingsObj) {
    const rawEntries = Object.entries(settingsObj || {})
      .filter(([k, v]) => ALLOWED_RVC_SETTINGS.has(k) && v !== undefined && v !== null)
      .slice(0, 24);
    if (rawEntries.length === 0) {
      return this.normalizeInfo(await this.fetchInfo(2500));
    }

    // Ensure device map is populated so we can match exact WASAPI/DirectSound sample rates
    let current = null;
    if (this._rawDeviceMap.size === 0) {
      current = await this.fetchInfo(2000);
    }

    const patch = Object.fromEntries(rawEntries);

    // If a previous start auto-switched VB-Cable from a locked pin (e.g. 21 -> 20), keep using it!
    if (
      this._cableOutputOverride &&
      patch.serverOutputDeviceId !== undefined &&
      Number(patch.serverOutputDeviceId) === this._cableOutputOverride.from
    ) {
      patch.serverOutputDeviceId = this._cableOutputOverride.to;
    }

    // Sync per-device sample rates whenever audio devices or serverAudioStated=1 are applied
    // (Prevents PortAudio -9997 Invalid sample rate on 48 kHz WASAPI devices!)
    const wantsStart = Number(patch.serverAudioStated) === 1;
    const changesDevice = ['serverInputDeviceId', 'serverOutputDeviceId', 'serverMonitorDeviceId'].some(
      (k) => patch[k] !== undefined
    );

    if (wantsStart || changesDevice) {
      if (!current) current = await this.fetchInfo(1800);
      const inId = patch.serverInputDeviceId ?? current?.serverInputDeviceId ?? -1;
      const outId = patch.serverOutputDeviceId ?? current?.serverOutputDeviceId ?? -1;
      const monId = patch.serverMonitorDeviceId ?? current?.serverMonitorDeviceId ?? -1;

      const inSr = this._getDeviceSampleRate(inId);
      const outSr = this._getDeviceSampleRate(outId);
      const monSr = this._getDeviceSampleRate(monId);

      if (inSr) patch.serverInputAudioSampleRate = inSr;
      if (outSr) patch.serverOutputAudioSampleRate = outSr;
      if (monSr) patch.serverMonitorAudioSampleRate = monSr;
      if (outSr || inSr) patch.serverAudioSampleRate = outSr || inSr;
      if (patch.exclusiveMode === undefined) patch.exclusiveMode = false;
    }

    let needRestartAfter = false;
    const isCurrentlyRunning = Boolean(current && Number(current.serverAudioStated) === 1);
    const actualDeviceChange =
      (patch.serverInputDeviceId !== undefined && Number(patch.serverInputDeviceId) !== Number(current?.serverInputDeviceId)) ||
      (patch.serverOutputDeviceId !== undefined && Number(patch.serverOutputDeviceId) !== Number(current?.serverOutputDeviceId)) ||
      (patch.serverMonitorDeviceId !== undefined && Number(patch.serverMonitorDeviceId) !== Number(current?.serverMonitorDeviceId));

    if (actualDeviceChange && patch.serverAudioStated === undefined && isCurrentlyRunning) {
      await this.updateSetting('serverAudioStated', 0);
      await new Promise((r) => setTimeout(r, 1200));
      needRestartAfter = true;
    }

    // Deterministic order: GPU -> model slot -> f0 -> pitch/tuning -> audio routing/sample rates -> start last
    const priority = {
      gpu: 1,
      modelSlotIndex: 2,
      dstId: 3,
      f0Detector: 4,
      tran: 5,
      extraConvertSize: 5,
      serverReadChunkSize: 6,
      silentThreshold: 7,
      passThrough: 8,
      enableServerAudio: 9,
      exclusiveMode: 10,
      serverInputDeviceId: 11,
      serverOutputDeviceId: 12,
      serverMonitorDeviceId: 13,
      serverInputAudioSampleRate: 14,
      serverOutputAudioSampleRate: 15,
      serverMonitorAudioSampleRate: 16,
      serverAudioSampleRate: 17,
      serverInputAudioGain: 18,
      serverOutputAudioGain: 19,
      serverMonitorAudioGain: 20,
      serverAudioStated: 99
    };

    const orderedKeys = Object.keys(patch).sort((a, b) => (priority[a] ?? 50) - (priority[b] ?? 50));

    // If restarting while already running with new devices, stop FIRST before mutating device IDs
    const wantsRestart = Number(patch.serverAudioStated) === 1 && isCurrentlyRunning && actualDeviceChange;
    if (wantsRestart) {
      await this.updateSetting('serverAudioStated', 0).catch(() => {});
      await new Promise((r) => setTimeout(r, 1200));
    }

    let lastRaw = null;
    for (const key of orderedKeys) {
      if (key === 'serverAudioStated') continue;
      // Avoid resetting an already-selected alternate cable output on idempotent repeat calls
      if (key === 'serverOutputDeviceId' && isCurrentlyRunning && !wantsRestart && Number(patch.serverAudioStated) === 1) {
        const altOfRequested = this._findAlternateCableOutputId(patch[key]);
        if (altOfRequested >= 0 && Number(current?.serverOutputDeviceId) === altOfRequested) {
          continue;
        }
      }
      lastRaw = await this.updateSetting(key, patch[key]);
    }

    const readStdoutLive = () => {
      try {
        return fs.existsSync(RVC_STDOUT_LOG) ? fs.readFileSync(RVC_STDOUT_LOG, 'utf-8') : '';
      } catch {
        return '';
      }
    };
    const logLenBeforeStart = readStdoutLive().length;
    let triggeredFreshStart = false;

    if (patch.serverAudioStated !== undefined) {
      const targetState = Number(patch.serverAudioStated);
      if (targetState === 1 && isCurrentlyRunning && !wantsRestart) {
        // Already running with the exact same devices — do not bounce PortAudio!
      } else {
        lastRaw = await this.updateSetting('serverAudioStated', targetState);
        triggeredFreshStart = targetState === 1;
      }
    } else if (needRestartAfter) {
      lastRaw = await this.updateSetting('serverAudioStated', 1);
      triggeredFreshStart = true;
    }

    // Auto-recover from VB-Cable pin lock (CABLE Input vs CABLE In 16ch -> PaErrorCode -9996):
    // Poll live stdout (readFileSync bypasses Windows NTFS statSync size caching!) up to 3.5s.
    if (triggeredFreshStart) {
      let outcome = 'unknown';
      for (let i = 0; i < 14; i++) {
        await new Promise((r) => setTimeout(r, 250));
        const delta = readStdoutLive().slice(logLenBeforeStart);
        if (/\[Output\]:\s*\d+\s*->\s*True/i.test(delta)) {
          outcome = 'ok';
          break;
        }
        if (/Error opening OutputStream: Invalid device \[PaErrorCode -9996\]|\[Output\]:\s*\d+\s*->\s*False/i.test(delta)) {
          outcome = 'output_failed';
          break;
        }
      }

      if (outcome === 'output_failed') {
        const activeOutId = lastRaw?.serverOutputDeviceId ?? patch.serverOutputDeviceId ?? -1;
        const altOutId = this._findAlternateCableOutputId(activeOutId);
        if (altOutId >= 0) {
          this._cableOutputOverride = { from: Number(activeOutId), to: Number(altOutId) };
          this._pushLog(`VB-Cable bloqueado no pino ${activeOutId} — alternando automaticamente para o pino compatível (${altOutId})...`);
          await this.updateSetting('serverAudioStated', 0).catch(() => {});
          // Wait for W-Okada's checkSamplingRate retry loop to exit cleanly before reopening PortAudio
          await new Promise((r) => setTimeout(r, 1500));
          await this.updateSetting('serverOutputDeviceId', altOutId);
          const altSr = this._getDeviceSampleRate(altOutId);
          if (altSr) {
            await this.updateSetting('serverOutputAudioSampleRate', altSr);
            await this.updateSetting('serverAudioSampleRate', altSr);
          }
          lastRaw = await this.updateSetting('serverAudioStated', 1);
        }
      }
    }

    const raw = lastRaw || (await this.fetchInfo(2500));
    return this.normalizeInfo(raw);
  }

  /**
   * Uploads a .pth model (and optional .index) into the first empty RVC slot.
   */
  async uploadModel({ pthPath, pthOriginalName, indexPath, indexOriginalName, slotIndex }) {
    if (this.uploading) {
      throw new Error('Já existe um upload de modelo RVC em andamento. Aguarde concluir.');
    }
    this.uploading = true;
    try {
      const { rvcUrl } = this.getConfig();
      const rawInfo = await this.fetchInfo(2500);
      if (!rawInfo) {
        throw new Error('Inicie o motor RVC antes de adicionar um novo modelo de voz (.pth).');
      }

      // Pick requested slot or first free slot (0..199)
      let targetSlot = Number.isInteger(slotIndex) ? slotIndex : -1;
      if (targetSlot < 0) {
        const slots = Array.isArray(rawInfo.modelSlots) ? rawInfo.modelSlots : [];
        const empty = slots.find((s) => !s.modelFile);
        targetSlot = empty ? Number(empty.slotIndex) : slots.length;
      }

      const sanitizeName = (name, ext) => {
        const base = path.basename(String(name || '').replace(/\\/g, '/')).replace(/^[A-Za-z]:/, '');
        const stem = path
          .basename(base, path.extname(base))
          .replace(/[^A-Za-z0-9._-]/g, '_')
          .replace(/^\.+/, '')
          .slice(0, 80);
        return `${stem || 'model'}${ext}`;
      };

      const uploadSingle = async (filePath, originalName, expectedExt) => {
        const safeName = sanitizeName(originalName, expectedExt);
        const blob = await fs.openAsBlob(filePath);
        const fd = new FormData();
        fd.append('file', blob, safeName);
        fd.append('filename', safeName);
        const res = await fetch(`${rvcUrl}/upload_file`, {
          method: 'POST',
          body: fd,
          signal: AbortSignal.timeout(60000)
        });
        if (!res.ok) throw new Error(`Falha ao enviar ${safeName} para o motor RVC.`);
        return safeName;
      };

      const uploadedPth = await uploadSingle(pthPath, pthOriginalName, '.pth');
      const filesPayload = [{ name: uploadedPth, kind: 'rvcModel', dir: '' }];

      if (indexPath && indexOriginalName) {
        const uploadedIdx = await uploadSingle(indexPath, indexOriginalName, '.index');
        filesPayload.push({ name: uploadedIdx, kind: 'rvcIndex', dir: '' });
      }

      const loadForm = new FormData();
      loadForm.append('voiceChangerType', 'RVC');
      loadForm.append('slot', String(targetSlot));
      loadForm.append('isSampleMode', 'false');
      loadForm.append('sampleId', '');
      loadForm.append('files', JSON.stringify(filesPayload));
      loadForm.append('params', JSON.stringify({}));

      const loadRes = await fetch(`${rvcUrl}/load_model`, {
        method: 'POST',
        body: loadForm,
        signal: AbortSignal.timeout(60000)
      });
      if (!loadRes.ok) {
        throw new Error(`Motor RVC não conseguiu carregar o modelo no slot ${targetSlot}.`);
      }

      await this.updateSetting('modelSlotIndex', targetSlot).catch(() => {});
      return this.getStatus();
    } finally {
      this.uploading = false;
    }
  }

  /**
   * Renames an RVC/Beatrice model slot directly via W-Okada /update_model_info.
   */
  async renameModel(slotIndex, newName) {
    const cleanName = String(newName || '').trim().slice(0, 48);
    if (!cleanName) {
      throw new Error('Informe um nome válido para o modelo.');
    }
    const { rvcUrl } = this.getConfig();
    const parsedSlot = /^\d+$/.test(String(slotIndex)) ? Number(slotIndex) : String(slotIndex);
    const form = new URLSearchParams();
    form.set('newData', JSON.stringify({ slot: parsedSlot, key: 'name', val: cleanName }));

    const res = await fetch(`${rvcUrl}/update_model_info`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString()
    });
    if (!res.ok) {
      throw new Error(`Motor RVC recusou renomear o slot ${slotIndex} (HTTP ${res.status}).`);
    }
    return this.getStatus();
  }

  /**
   * Removes a numeric model slot (0..199) from both live memory and model_dir/<slot>.
   */
  async deleteModel(slotIndex) {
    if (!/^\d+$/.test(String(slotIndex))) {
      throw new Error('Este modelo interno não pode ser removido pelo VoxPad.');
    }
    const numSlot = Number(slotIndex);
    const cfg = this.getConfig();
    const rawInfo = await this.fetchInfo(2500);
    if (!rawInfo) {
      throw new Error('Conecte o motor RVC antes de excluir um modelo.');
    }

    // If deleting the currently active slot, stop live audio and switch to another available slot first
    if (String(rawInfo.modelSlotIndex) === String(numSlot)) {
      await this.updateSetting('serverAudioStated', 0).catch(() => {});
      const other = (rawInfo.modelSlots || []).find(
        (s) => s && s.modelFile && String(s.slotIndex) !== String(numSlot)
      );
      if (other) {
        await this.updateSetting('modelSlotIndex', other.slotIndex).catch(() => {});
      }
    }

    // Clear in-memory slot entry via /update_model_info
    const clearField = async (key, val) => {
      const form = new URLSearchParams();
      form.set('newData', JSON.stringify({ slot: numSlot, key, val }));
      await fetch(`${cfg.rvcUrl}/update_model_info`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: form.toString()
      }).catch(() => {});
    };
    await clearField('modelFile', '');
    await clearField('name', '');

    // Remove slot directory from disk so it stays removed on next engine start
    if (cfg.rvcDir) {
      const slotDir = path.join(cfg.rvcDir, 'model_dir', String(numSlot));
      const modelRoot = path.join(cfg.rvcDir, 'model_dir');
      if (slotDir.startsWith(modelRoot + path.sep) && fs.existsSync(slotDir)) {
        try {
          fs.rmSync(slotDir, { recursive: true, force: true });
        } catch {
          // Ignore if Windows temporarily locks a file; cleared params already hide it
        }
      }
    }

    return this.getStatus();
  }
}
