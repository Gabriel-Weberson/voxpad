import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { loadLibrary, updateSettings } from './store.js';

const DEFAULT_RVC_URL = 'http://127.0.0.1:18888';
const SYSTEM_ROOT = process.env.SystemRoot || 'C:\\Windows';
const POWERSHELL_EXE = path.join(SYSTEM_ROOT, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
const TASKKILL_EXE = path.join(SYSTEM_ROOT, 'System32', 'taskkill.exe');

const ALLOWED_RVC_SETTINGS = new Set([
  'serverAudioStated',
  'enableServerAudio',
  'passThrough',
  'modelSlotIndex',
  'tran',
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
  'serverAudioSampleRate'
]);

function isSafeLocalDrivePath(rawPath) {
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

  const batPath = path.join(rvcDir, 'start_http.bat');
  if (!fs.existsSync(batPath)) return fallback;

  try {
    // Join Windows batch multiline continuations (trailing ^) before searching
    const content = fs.readFileSync(batPath, 'utf-8').replace(/\^\s*\r?\n/g, ' ');
    const line = content
      .split(/\r?\n/)
      .find((l) => /MMVCServerSIO\.exe/i.test(l) && !/^\s*(rem|::)/i.test(l));
    if (!line) return fallback;

    const afterExe = line.replace(/^.*?MMVCServerSIO\.exe["']?\s*/i, '').trim();
    if (!afterExe) return fallback;

    const tokens = [];
    const regex = /"([^"]*)"|'([^']*)'|(\S+)/g;
    let m;
    while ((m = regex.exec(afterExe)) !== null) {
      const tok = m[1] ?? m[2] ?? m[3];
      if (tok && tok !== '^') tokens.push(tok);
    }
    return tokens.length >= 4 ? tokens : fallback;
  } catch {
    return fallback;
  }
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
 * Deduplicates PortAudio devices across Windows host APIs (MME, DirectSound, WASAPI, WDM-KS).
 * Prefers Windows DirectSound (handles mismatched USB/VB-Cable sample rates automatically in
 * W-Okada server mode without silent failures), falling back to WASAPI/MME only if absent.
 */
function cleanAudioDeviceList(rawList) {
  if (!Array.isArray(rawList)) return [];

  const isJunk = (name) =>
    /mapeador de som|sound mapper|driver de som prim|primary sound|wdm-ks|virtual desktop|steam streaming/i.test(
      name || ''
    );

  const apiScore = (hostApi) => {
    const h = (hostApi || '').toLowerCase();
    if (h.includes('directsound')) return 3;
    if (h.includes('wasapi')) return 2;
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

    // Prefer CABLE Input (2ch stereo) over CABLE In 16ch when both exist in DirectSound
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
 * 2) Incompatible RVC v2 .index files crashing faiss ("Loading index..." infinite hang) in model_dir/<slot>/params.json.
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
  } catch {}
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
  }

  _readLogTail(maxLines = 14) {
    return this.logLines.slice(-maxLines);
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
      return await res.json();
    } catch (err) {
      this.lastFetchError = err?.cause?.code || err?.message || 'sem resposta';
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  normalizeInfo(raw) {
    if (!raw) return null;

    const slots = Array.isArray(raw.modelSlots)
      ? raw.modelSlots
          .map((s, idx) => {
            const parsedIndex = Number(s?.slotIndex);
            return {
              slotIndex: Number.isInteger(parsedIndex) ? parsedIndex : idx,
              name: String(s?.name || ''),
              modelFile: String(s?.modelFile || ''),
              indexFile: String(s?.indexFile || ''),
              defaultTune: Number(s?.defaultTune ?? 0),
              voiceChangerType: String(s?.voiceChangerType || 'RVC')
            };
          })
          .filter((s) => Boolean(s.modelFile))
      : [];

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
      tran: Number(raw.tran ?? 0),
      f0Detector: raw.f0Detector || 'rmvpe',
      serverReadChunkSize: Number(raw.serverReadChunkSize ?? 256),
      extraConvertSize: Number(raw.extraConvertSize ?? 8192),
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
    // Sanitize stored_setting.json so stale audio device IDs after Windows reboot never crash boot
    sanitizeStoredSettings(resolved.dir);

    this.starting = true;
    this.lastError = null;
    this.logLines = [];
    this._pushLog('Iniciando motor GPU em console oculto nativo do Windows...');
    const args = buildRvcArgs(resolved.dir);

    // Pre-warm Win32 window hider so voice-changer-native-client is hidden immediately
    this._ensureHiderRunning();
    await new Promise((r) => setTimeout(r, 800));

    // Pass paths and args via JSON in environment variable to a static PowerShell script
    // (eliminates all PowerShell string interpolation and Unicode quote breakout risks).
    const launchPs = [
      '$cfg = $env:VOXPAD_RVC_LAUNCH_JSON | ConvertFrom-Json',
      '$p = Start-Process -FilePath $cfg.exe -ArgumentList @($cfg.args) -WorkingDirectory $cfg.dir -WindowStyle Hidden -PassThru',
      'Write-Output $p.Id'
    ].join('\r\n');

    const launchRes = spawnSync(
      POWERSHELL_EXE,
      ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-EncodedCommand', Buffer.from(launchPs, 'utf16le').toString('base64')],
      {
        encoding: 'utf8',
        windowsHide: true,
        cwd: SYSTEM_ROOT,
        env: {
          ...process.env,
          VOXPAD_RVC_LAUNCH_JSON: JSON.stringify({
            exe: resolved.exe,
            dir: resolved.dir,
            args
          })
        }
      }
    );

    const pid = Number((launchRes.stdout || '').trim().split(/\r?\n/).pop());
    if (!Number.isInteger(pid) || pid <= 0) {
      this.starting = false;
      this._stopHider();
      this.lastError = `Falha ao iniciar MMVCServerSIO.exe: ${(launchRes.stderr || 'PID inválido').trim()}`;
      return this.getStatus();
    }

    this.procPid = pid;
    this._pushLog(`MMVCServerSIO.exe iniciado (PID ${pid}). Aguardando PyTorch + CUDA na porta 18888...`);

    // Wait up to 60s for MMVCServerSIO HTTP API to finish loading PyTorch + CUDA models
    const deadline = Date.now() + 60000;
    while (Date.now() < deadline && this.procPid) {
      const info = await this.fetchInfo(1500);
      if (info) {
        this.starting = false;
        this._pushLog('Motor GPU conectado com sucesso!');
        const normalized = this.normalizeInfo(info);
        const nvidia = normalized?.gpus.find((g) => /nvidia|rtx|gtx/i.test(g.name));
        if (nvidia && normalized.gpu !== nvidia.id) {
          await this.updateSetting('gpu', nvidia.id).catch(() => {});
        }
        return this.getStatus();
      }
      await new Promise((r) => setTimeout(r, 1000));
    }

    this.starting = false;
    if (!this.lastError) {
      this.lastError = `O motor RVC não respondeu em 60s (${this.lastFetchError || 'sem resposta'}).`;
    }
    return this.getStatus();
  }

  async stopEngine() {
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
    killGhostRvcProcesses();
    this.starting = false;
  }

  async updateSetting(key, val) {
    if (!ALLOWED_RVC_SETTINGS.has(String(key))) {
      throw new Error(`Configuração RVC não permitida: "${String(key)}".`);
    }
    const { rvcUrl } = this.getConfig();
    const form = new URLSearchParams();
    form.set('key', String(key));
    form.set('val', String(val));

    const res = await fetch(`${rvcUrl}/update_settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
      signal: AbortSignal.timeout(10000)
    });

    if (!res.ok) {
      throw new Error(`Motor RVC recusou o ajuste "${key}" (${res.status}).`);
    }
    return await res.json();
  }

  async updateMany(settingsObj) {
    const entries = Object.entries(settingsObj || {})
      .filter(([k, v]) => ALLOWED_RVC_SETTINGS.has(k) && v !== undefined && v !== null)
      .slice(0, 20);
    if (entries.length === 0) {
      return this.normalizeInfo(await this.fetchInfo(2500));
    }

    // If changing server audio devices while already running, restart serverAudioStated cleanly
    // so PortAudio/DirectSound actually opens the newly selected monitor/output stream!
    const changesDevice = entries.some(([k]) =>
      ['serverInputDeviceId', 'serverOutputDeviceId', 'serverMonitorDeviceId'].includes(k)
    );
    const explicitStateEntry = entries.find(([k]) => k === 'serverAudioStated');

    let needRestartAfter = false;
    if (changesDevice && !explicitStateEntry) {
      const current = await this.fetchInfo(1800);
      if (current && Number(current.serverAudioStated) === 1) {
        await this.updateSetting('serverAudioStated', 0);
        needRestartAfter = true;
      }
    }

    // Apply all non-start settings first, then apply serverAudioStated last
    let lastRaw = null;
    for (const [key, val] of entries) {
      if (key === 'serverAudioStated') continue;
      lastRaw = await this.updateSetting(key, val);
    }

    if (explicitStateEntry) {
      // If turning ON, ensure clean restart if devices also changed
      if (Number(explicitStateEntry[1]) === 1 && changesDevice) {
        await this.updateSetting('serverAudioStated', 0).catch(() => {});
      }
      lastRaw = await this.updateSetting('serverAudioStated', explicitStateEntry[1]);
    } else if (needRestartAfter) {
      lastRaw = await this.updateSetting('serverAudioStated', 1);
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
}
