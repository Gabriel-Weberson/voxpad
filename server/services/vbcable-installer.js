import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';

const VBCABLE_PAGE = 'https://vb-audio.com/Cable/';
const FALLBACK_ZIP_URL = 'https://download.vb-audio.com/Download_CABLE/VBCABLE_Driver_Pack46.zip';

async function resolveLatestDownloadUrl() {
  try {
    const res = await fetch(VBCABLE_PAGE, { signal: AbortSignal.timeout(8000) });
    if (res.ok) {
      const html = await res.text();
      const match = html.match(/https?:\/\/download\.vb-audio\.com\/[^"'\s]+VBCABLE_Driver_Pack\d+\.zip/i);
      if (match) return match[0];
    }
  } catch {
    // Fall back to known official URL
  }
  return FALLBACK_ZIP_URL;
}

/**
 * Downloads the official VB-Audio Virtual Cable package directly from vb-audio.com
 * at install time (no third-party redistribution), extracts it to TEMP and launches
 * VBCABLE_Setup_x64.exe with Windows UAC elevation.
 */
export async function launchOfficialVbCableInstaller() {
  if (process.platform !== 'win32') {
    throw new Error('O instalador automático do VB-Cable está disponível apenas no Windows.');
  }

  const zipUrl = await resolveLatestDownloadUrl();
  const tempDir = path.join(os.tmpdir(), 'voxpad-vbcable-setup');
  const zipPath = path.join(tempDir, 'vbcable.zip');
  const extractDir = path.join(tempDir, 'extracted');

  fs.mkdirSync(tempDir, { recursive: true });
  fs.rmSync(extractDir, { recursive: true, force: true });

  const resp = await fetch(zipUrl, { signal: AbortSignal.timeout(30000) });
  if (!resp.ok) {
    throw new Error(`Falha ao baixar o pacote oficial da VB-Audio (${resp.status}).`);
  }

  const bytes = Buffer.from(await resp.arrayBuffer());
  fs.writeFileSync(zipPath, bytes);

  // Extract official ZIP using built-in Windows PowerShell Expand-Archive
  await new Promise((resolve, reject) => {
    execFile(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        `Expand-Archive -Path '${zipPath.replace(/'/g, "''")}' -DestinationPath '${extractDir.replace(/'/g, "''")}' -Force`
      ],
      { windowsHide: true },
      (err) => (err ? reject(err) : resolve())
    );
  });

  const setupExe = path.join(extractDir, 'VBCABLE_Setup_x64.exe');
  if (!fs.existsSync(setupExe)) {
    throw new Error('Instalador VBCABLE_Setup_x64.exe não encontrado no pacote baixado.');
  }

  // Launch official installer with Windows UAC elevation prompt
  await new Promise((resolve, reject) => {
    execFile(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        `Start-Process -FilePath '${setupExe.replace(/'/g, "''")}' -Verb RunAs`
      ],
      { windowsHide: true },
      (err) => (err ? reject(err) : resolve())
    );
  });

  return { launched: true, sourceUrl: zipUrl };
}
