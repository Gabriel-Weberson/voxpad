import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { loadLibrary } from './store.js';
import {
  autoDetectRvcDir,
  isValidPyTorchZip,
  resolveRvcExecutable,
  resolveSafeF0Detector
} from './rvc-bridge.js';

const VCREDIST_URL = 'https://aka.ms/vs/17/release/vc_redist.x64.exe';
const WOKADA_RELEASES_URL = 'https://github.com/w-okada/voice-changer';
const SYSTEM_ROOT = process.env.SystemRoot || 'C:\\Windows';
const POWERSHELL_EXE = path.join(SYSTEM_ROOT, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');

let cachedGpuInfo = null;
let cachedGpuAt = 0;

function detectWindowsGpus() {
  if (process.platform !== 'win32') {
    return Promise.resolve([]);
  }
  if (cachedGpuInfo && Date.now() - cachedGpuAt < 60_000) {
    return Promise.resolve(cachedGpuInfo);
  }

  return new Promise((resolve) => {
    execFile(
      POWERSHELL_EXE,
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        'Get-CimInstance Win32_VideoController | Select-Object Name,AdapterRAM | ConvertTo-Json -Compress'
      ],
      { windowsHide: true, timeout: 4000, cwd: SYSTEM_ROOT },
      (err, stdout) => {
        if (err || !stdout) {
          resolve(cachedGpuInfo || []);
          return;
        }
        try {
          const parsed = JSON.parse(stdout.trim());
          const list = Array.isArray(parsed) ? parsed : [parsed];
          const clean = list
            .filter((g) => g && g.Name)
            .map((g) => ({
              name: String(g.Name).trim(),
              vramGb: g.AdapterRAM ? Number((Number(g.AdapterRAM) / 1024 ** 3).toFixed(1)) : null
            }));
          cachedGpuInfo = clean;
          cachedGpuAt = Date.now();
          resolve(clean);
        } catch {
          resolve(cachedGpuInfo || []);
        }
      }
    );
  });
}

function classifyGpuRecommendation(gpus) {
  const names = gpus.map((g) => g.name);
  const nvidia = names.find((n) => /nvidia|geforce|rtx|gtx|quadro/i.test(n));
  if (nvidia) {
    return {
      backend: 'cuda',
      gpuName: nvidia,
      label: 'NVIDIA CUDA (Recomendado)',
      packageHint: 'Baixe a versão ONNXGPU-CUDA do W-Okada Voice Changer.'
    };
  }
  const amd = names.find((n) => /radeon|amd|rx\s?\d/i.test(n));
  if (amd) {
    return {
      backend: 'directml',
      gpuName: amd,
      label: 'AMD DirectML',
      packageHint: 'Baixe a versão ONNXGPU-DML (DirectML) do W-Okada Voice Changer.'
    };
  }
  const intel = names.find((n) => /intel.*(arc|iris|uhd|hd)/i.test(n));
  if (intel) {
    return {
      backend: 'directml',
      gpuName: intel,
      label: 'Intel DirectML / CPU',
      packageHint: 'Use a versão DirectML do W-Okada (ou modo CPU com modelos leves como Beatrice).'
    };
  }
  return {
    backend: 'cpu',
    gpuName: names[0] || 'GPU não identificada',
    label: 'Modo CPU / Beatrice',
    packageHint: 'Sem GPU dedicada detectada — o Soundpad 8D e TTS funcionam normalmente; para Voz IA use modelos leves.'
  };
}

function checkVcRedist() {
  if (process.platform !== 'win32') {
    return { installed: true, url: VCREDIST_URL };
  }
  const sysRoot = process.env.SystemRoot || 'C:\\Windows';
  const dll1 = path.join(sysRoot, 'System32', 'vcruntime140_1.dll');
  const dll2 = path.join(sysRoot, 'System32', 'vcruntime140.dll');
  return {
    installed: fs.existsSync(dll1) && fs.existsSync(dll2),
    url: VCREDIST_URL
  };
}

function inspectRvcPretrain(rvcDir) {
  if (!rvcDir) {
    return { available: false, recommendedF0: 'rmvpe_onnx', rmvpePtValid: false, rmvpeOnnxExists: false };
  }
  const rmvpePt = path.join(rvcDir, 'pretrain', 'rmvpe.pt');
  const rmvpeOnnx = path.join(rvcDir, 'pretrain', 'rmvpe.onnx');
  const rmvpePtValid = isValidPyTorchZip(rmvpePt);
  const rmvpeOnnxExists = fs.existsSync(rmvpeOnnx) && fs.statSync(rmvpeOnnx).size > 1024 * 1024;
  return {
    available: true,
    rmvpePtValid,
    rmvpeOnnxExists,
    recommendedF0: resolveSafeF0Detector(rvcDir, 'rmvpe')
  };
}

export async function getSystemDiagnostics({ forceRefresh = false } = {}) {
  if (forceRefresh) {
    cachedGpuInfo = null;
    cachedGpuAt = 0;
  }

  const gpus = await detectWindowsGpus();
  const recommendation = classifyGpuRecommendation(gpus);
  const vcRedist = checkVcRedist();
  const lib = loadLibrary();
  const configuredDir = lib.settings.rvcDir || '';
  const detectedDir = configuredDir ? '' : autoDetectRvcDir();
  const resolvedRvc = resolveRvcExecutable(configuredDir || detectedDir);
  const pretrain = inspectRvcPretrain(resolvedRvc?.dir || '');

  return {
    platform: process.platform,
    arch: process.arch,
    nodeVersion: process.version,
    ramGb: Number((os.totalmem() / 1024 ** 3).toFixed(1)),
    cpuModel: os.cpus()?.[0]?.model?.trim() || 'CPU',
    gpus,
    recommendation,
    vcRedist,
    rvc: {
      configured: Boolean(resolvedRvc),
      dir: resolvedRvc?.dir || configuredDir || '',
      autoDetected: Boolean(!configuredDir && resolvedRvc),
      releasesUrl: WOKADA_RELEASES_URL,
      pretrain
    }
  };
}
