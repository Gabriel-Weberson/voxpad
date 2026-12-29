import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';

const VBCABLE_PAGE = 'https://vb-audio.com/Cable/';
const FALLBACK_ZIP_URL = 'https://download.vb-audio.com/Download_CABLE/VBCABLE_Driver_Pack46.zip';
const ALLOWED_DOWNLOAD_HOST = 'download.vb-audio.com';
const SYSTEM_ROOT = process.env.SystemRoot || 'C:\\Windows';
const POWERSHELL_EXE = path.join(SYSTEM_ROOT, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');

let installInFlight = false;

function isAllowedDownloadUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' && parsed.hostname.toLowerCase() === ALLOWED_DOWNLOAD_HOST;
  } catch {
    return false;
  }
}

async function resolveLatestDownloadUrl() {
  try {
    const res = await fetch(VBCABLE_PAGE, { signal: AbortSignal.timeout(8000) });
    if (res.ok && res.url.startsWith('https://vb-audio.com/')) {
      const html = await res.text();
      // Strictly require HTTPS (no plaintext http:// downgrade)
      const match = html.match(/https:\/\/download\.vb-audio\.com\/[^"'\s]+VBCABLE_Driver_Pack\d+\.zip/i);
      if (match && isAllowedDownloadUrl(match[0])) return match[0];
    }
  } catch {
    // Fall back to known official URL
  }
  return FALLBACK_ZIP_URL;
}

function runPowerShell(script, envVars = {}) {
  const encoded = Buffer.from(script, 'utf16le').toString('base64');
  return new Promise((resolve, reject) => {
    execFile(
      POWERSHELL_EXE,
      ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-EncodedCommand', encoded],
      {
        windowsHide: true,
        cwd: SYSTEM_ROOT,
        env: { ...process.env, ...envVars }
      },
      (err, stdout, stderr) => {
        if (err) {
          reject(new Error((stderr || err.message || 'Falha no PowerShell').trim()));
        } else {
          resolve(stdout);
        }
      }
    );
  });
}

/**
 * Downloads the official VB-Audio Virtual Cable package directly from vb-audio.com
 * over HTTPS, validates ZIP entries and Authenticode signature, and launches
 * VBCABLE_Setup_x64.exe with Windows UAC elevation.
 */
export async function launchOfficialVbCableInstaller() {
  if (process.platform !== 'win32') {
    throw new Error('O instalador automático do VB-Cable está disponível apenas no Windows.');
  }

  if (installInFlight) {
    throw new Error('Já existe uma instalação do VB-Cable em andamento. Aguarde concluir.');
  }
  installInFlight = true;

  let tempDir = null;
  try {
    const zipUrl = await resolveLatestDownloadUrl();
    if (!isAllowedDownloadUrl(zipUrl)) {
      throw new Error('URL de download do VB-Cable inválida ou não segura.');
    }

    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'voxpad-vbcable-'));
    const zipPath = path.join(tempDir, 'vbcable.zip');
    const extractDir = path.join(tempDir, 'extracted');
    fs.mkdirSync(extractDir, { recursive: true });

    const resp = await fetch(zipUrl, { signal: AbortSignal.timeout(30000) });
    if (!resp.ok) {
      throw new Error(`Falha ao baixar o pacote oficial da VB-Audio (${resp.status}).`);
    }
    // Verify final URL after any redirects remains strictly HTTPS on download.vb-audio.com
    if (!isAllowedDownloadUrl(resp.url)) {
      throw new Error('Redirecionamento inesperado fora de https://download.vb-audio.com/.');
    }

    const bytes = Buffer.from(await resp.arrayBuffer());
    fs.writeFileSync(zipPath, bytes);

    // Safely validate every ZIP entry (prevents Zip-Slip traversal) and extract via .NET ZipFile
    const extractScript = [
      "$ErrorActionPreference = 'Stop'",
      'Add-Type -AssemblyName System.IO.Compression.FileSystem',
      '$zipPath = $env:VOXPAD_ZIP_PATH',
      '$destRoot = [System.IO.Path]::GetFullPath($env:VOXPAD_EXTRACT_DIR)',
      'if (-not $destRoot.EndsWith([System.IO.Path]::DirectorySeparatorChar)) { $destRoot += [System.IO.Path]::DirectorySeparatorChar }',
      '$archive = [System.IO.Compression.ZipFile]::OpenRead($zipPath)',
      'try {',
      '  foreach ($entry in $archive.Entries) {',
      '    $target = [System.IO.Path]::GetFullPath([System.IO.Path]::Combine($destRoot, $entry.FullName))',
      '    if (-not $target.StartsWith($destRoot, [System.StringComparison]::OrdinalIgnoreCase)) {',
      '      throw "Entrada ZIP insegura detectada: $($entry.FullName)"',
      '    }',
      '    if ([string]::IsNullOrEmpty($entry.Name)) {',
      '      New-Item -ItemType Directory -Force -Path $target | Out-Null',
      '    } else {',
      '      $parent = [System.IO.Path]::GetDirectoryName($target)',
      '      if ($parent) { New-Item -ItemType Directory -Force -Path $parent | Out-Null }',
      '      [System.IO.Compression.ZipFileExtensions]::ExtractToFile($entry, $target, $true)',
      '    }',
      '  }',
      '} finally { $archive.Dispose() }'
    ].join('\r\n');

    await runPowerShell(extractScript, {
      VOXPAD_ZIP_PATH: zipPath,
      VOXPAD_EXTRACT_DIR: extractDir
    });

    const setupExe = path.join(extractDir, 'VBCABLE_Setup_x64.exe');
    if (!fs.existsSync(setupExe) || !fs.statSync(setupExe).isFile()) {
      throw new Error('Instalador VBCABLE_Setup_x64.exe não encontrado no pacote baixado.');
    }

    // Verify valid Authenticode signature from VB-Audio before triggering UAC elevation
    const verifyAndLaunchScript = [
      "$ErrorActionPreference = 'Stop'",
      '$exe = $env:VOXPAD_SETUP_EXE',
      '$sig = Get-AuthenticodeSignature -FilePath $exe',
      "if ($sig.Status -ne 'Valid') { throw \"Assinatura digital inválida no instalador VB-Cable ($($sig.Status)).\" }",
      "$subj = [string]$sig.SignerCertificate.Subject",
      "if ($subj -notmatch 'VB-?Audio|Vincent Burel') { throw \"Publicador inesperado no instalador VB-Cable: $subj\" }",
      'Start-Process -FilePath $exe -Verb RunAs -Wait'
    ].join('\r\n');

    await runPowerShell(verifyAndLaunchScript, { VOXPAD_SETUP_EXE: setupExe });

    return { launched: true, sourceUrl: resp.url };
  } finally {
    installInFlight = false;
    if (tempDir) {
      try {
        fs.rmSync(tempDir, { recursive: true, force: true });
      } catch {
        // Ignore locked temp files on Windows
      }
    }
  }
}
