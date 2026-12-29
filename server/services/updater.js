import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '../..');
const PACKAGE_JSON_PATH = path.join(PROJECT_ROOT, 'package.json');

const DEFAULT_REPO = 'Gabriel-Weberson/voxpad';
const DEFAULT_BRANCH = 'main';
const SYSTEM_ROOT = process.env.SystemRoot || 'C:\\Windows';
const POWERSHELL_EXE = path.join(SYSTEM_ROOT, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
const ALLOWED_GITHUB_DOWNLOAD_HOSTS = new Set([
  'github.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com'
]);

function isAllowedGithubDownloadUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' && ALLOWED_GITHUB_DOWNLOAD_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

function readPackageMeta() {
  try {
    const raw = JSON.parse(fs.readFileSync(PACKAGE_JSON_PATH, 'utf8'));
    let repo = DEFAULT_REPO;
    const repoUrl = typeof raw.repository === 'string' ? raw.repository : raw.repository?.url || '';
    const match = repoUrl.match(/github\.com[/:]([^/]+\/[^/.]+?)(?:\.git)?$/i);
    if (match) repo = match[1];
    return {
      version: String(raw.version || '3.0.0').trim(),
      repo
    };
  } catch {
    return { version: '3.0.0', repo: DEFAULT_REPO };
  }
}

/**
 * Compares two SemVer strings (e.g. "v3.1.0" vs "3.0.0").
 * Returns 1 if a > b, -1 if a < b, 0 if equal.
 */
export function compareSemver(a, b) {
  const parse = (v) =>
    String(v || '0.0.0')
      .trim()
      .replace(/^v/i, '')
      .split('-')[0]
      .split('.')
      .map((n) => Math.max(0, parseInt(n, 10) || 0));

  const pa = parse(a);
  const pb = parse(b);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i++) {
    const na = pa[i] || 0;
    const nb = pb[i] || 0;
    if (na > nb) return 1;
    if (na < nb) return -1;
  }
  return 0;
}

function runCommandAsync(cmd, args, { cwd = PROJECT_ROOT, timeout = 30000 } = {}) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { cwd, windowsHide: true, timeout }, (err, stdout, stderr) => {
      if (err) {
        const error = new Error((stderr || stdout || err.message || '').trim());
        error.code = err.code;
        return reject(error);
      }
      resolve({ stdout: String(stdout || '').trim(), stderr: String(stderr || '').trim() });
    });
  });
}

function isGitRepo() {
  return fs.existsSync(path.join(PROJECT_ROOT, '.git'));
}

async function getLocalGitHead() {
  if (!isGitRepo()) return '';
  try {
    const { stdout } = await runCommandAsync('git', ['rev-parse', 'HEAD'], { timeout: 4000 });
    return stdout;
  } catch {
    return '';
  }
}

async function isCommitAncestor(commitSha) {
  if (!isGitRepo() || !commitSha) return false;
  try {
    await runCommandAsync('git', ['merge-base', '--is-ancestor', commitSha, 'HEAD'], { timeout: 4000 });
    return true;
  } catch {
    return false;
  }
}

function pickWindowsExeAsset(assets = []) {
  if (!Array.isArray(assets)) return null;
  const portable = assets.find((a) => /portable.*\.exe$/i.test(a?.name || '') && a?.browser_download_url);
  if (portable) return portable;
  return assets.find((a) => /\.exe$/i.test(a?.name || '') && a?.browser_download_url) || null;
}

/**
 * Checks GitHub for a newer VoxPad version (prefers GitHub Releases, falls back to main branch package.json/commits).
 */
export async function checkForUpdates({
  fetchImpl = fetch,
  currentVersionOverride = null,
  isPackaged = false,
  portableExePath = ''
} = {}) {
  const meta = readPackageMeta();
  const currentVersion = currentVersionOverride || meta.version;
  const repo = meta.repo;
  const repoUrl = `https://github.com/${repo}`;
  const headers = {
    Accept: 'application/vnd.github+json',
    'User-Agent': `VoxPad/${currentVersion}`
  };

  // 1) Try official GitHub Releases API first (rich metadata: assets + release notes)
  let releaseData = null;
  let releaseStatus = 0;

  try {
    const res = await fetchImpl(`https://api.github.com/repos/${repo}/releases/latest`, {
      headers,
      signal: AbortSignal.timeout(10000)
    });
    releaseStatus = res.status;
    if (res.ok) {
      releaseData = await res.json();
    }
  } catch {
    throw new Error('Sem conexão com o GitHub. Verifique sua internet e tente novamente.');
  }

  if (releaseData && releaseData.tag_name) {
    const latestVersion = String(releaseData.tag_name).replace(/^v/i, '').trim();
    const cmp = compareSemver(latestVersion, currentVersion);
    const asset = pickWindowsExeAsset(releaseData.assets);
    const updateAvailable = cmp > 0;

    return {
      ok: true,
      source: 'release',
      repo,
      repoUrl,
      currentVersion,
      latestVersion,
      updateAvailable,
      canAutoApply: Boolean(
        updateAvailable &&
          ((isPackaged && portableExePath && asset?.browser_download_url) || (!isPackaged && isGitRepo()))
      ),
      downloadUrl: asset?.browser_download_url || '',
      assetName: asset?.name || '',
      assetSize: asset?.size || 0,
      releaseUrl: releaseData.html_url || `${repoUrl}/releases/latest`,
      releaseNotes: String(releaseData.body || '').trim().slice(0, 600),
      publishedAt: releaseData.published_at || '',
      message: updateAvailable
        ? `Nova versão disponível no GitHub: v${latestVersion} (você está na v${currentVersion}).`
        : `Seu VoxPad já está na versão mais recente (v${currentVersion}). Não é necessário atualizar.`
    };
  }

  // 2) Rate-limit-free GitHub web redirect fallback (/releases/latest -> /releases/tag/vX.Y.Z)
  // Avoids HTTP 403 API rate limits common on Brazilian ISP CGNAT IPs!
  try {
    const webRel = await fetchImpl(`${repoUrl}/releases/latest`, {
      redirect: 'manual',
      headers: { 'User-Agent': `VoxPad/${currentVersion}` },
      signal: AbortSignal.timeout(10000)
    });
    const loc = webRel.headers?.get?.('location') || '';
    const tagMatch = loc.match(/\/releases\/tag\/([^/?#]+)/i);
    if (tagMatch) {
      const rawTag = decodeURIComponent(tagMatch[1]);
      const latestVersion = rawTag.replace(/^v/i, '').trim();
      const updateAvailable = compareSemver(latestVersion, currentVersion) > 0;
      const expectedAsset = `VoxPad-${latestVersion}-Portable.exe`;
      const expectedUrl = `${repoUrl}/releases/download/${encodeURIComponent(rawTag)}/${expectedAsset}`;

      return {
        ok: true,
        source: 'release-web',
        repo,
        repoUrl,
        currentVersion,
        latestVersion,
        updateAvailable,
        canAutoApply: Boolean(updateAvailable && ((isPackaged && portableExePath) || (!isPackaged && isGitRepo()))),
        downloadUrl: expectedUrl,
        assetName: expectedAsset,
        assetSize: 0,
        releaseUrl: loc.startsWith('http') ? loc : `${repoUrl}/releases/tag/${encodeURIComponent(rawTag)}`,
        releaseNotes: '',
        publishedAt: '',
        message: updateAvailable
          ? `Nova versão disponível no GitHub: v${latestVersion} (você está na v${currentVersion}).`
          : `Seu VoxPad já está na versão mais recente (v${currentVersion}). Não é necessário atualizar.`
      };
    }
  } catch {
    // Continue to raw.githubusercontent.com fallback
  }

  // 3) No Release published yet — read main branch package.json from GitHub CDN (zero API rate limit!)
  let remotePkg = null;
  let remoteCommitSha = '';
  let remoteCommitMsg = '';
  let fallbackStatus = releaseStatus;

  try {
    const rawRes = await fetchImpl(
      `https://raw.githubusercontent.com/${repo}/${DEFAULT_BRANCH}/package.json`,
      { headers: { 'User-Agent': `VoxPad/${currentVersion}` }, signal: AbortSignal.timeout(10000) }
    );
    fallbackStatus = rawRes.status;
    if (rawRes.ok) {
      remotePkg = await rawRes.json();
    }

    // Optional: check latest commit SHA if API is not rate-limited
    if (releaseStatus !== 403) {
      const commitRes = await fetchImpl(
        `https://api.github.com/repos/${repo}/commits/${DEFAULT_BRANCH}`,
        { headers, signal: AbortSignal.timeout(8000) }
      );
      if (commitRes.ok) {
        const cJson = await commitRes.json();
        remoteCommitSha = String(cJson?.sha || '').trim();
        remoteCommitMsg = String(cJson?.commit?.message || '').split('\n')[0].trim();
      }
    }
  } catch {
    throw new Error('Sem conexão com o GitHub. Verifique sua internet e tente novamente.');
  }

  if (!remotePkg && (fallbackStatus === 404 || fallbackStatus === 401 || fallbackStatus === 403)) {
    throw new Error(
      'Não foi possível consultar o GitHub (o repositório está privado ou inacessível no momento).'
    );
  }

  const latestVersion = String(remotePkg?.version || currentVersion).trim();
  const versionNewer = compareSemver(latestVersion, currentVersion) > 0;

  let gitBehind = false;
  if (!isPackaged && isGitRepo() && remoteCommitSha) {
    const localHead = await getLocalGitHead();
    if (localHead && localHead !== remoteCommitSha) {
      const alreadyMerged = await isCommitAncestor(remoteCommitSha);
      gitBehind = !alreadyMerged;
    }
  }

  const updateAvailable = versionNewer || gitBehind;
  return {
    ok: true,
    source: 'branch',
    repo,
    repoUrl,
    currentVersion,
    latestVersion,
    remoteCommitSha: remoteCommitSha ? remoteCommitSha.slice(0, 7) : '',
    updateAvailable,
    canAutoApply: Boolean(updateAvailable && !isPackaged && isGitRepo()),
    downloadUrl: '',
    assetName: '',
    releaseUrl: `${repoUrl}/releases`,
    releaseNotes: remoteCommitMsg,
    message: updateAvailable
      ? versionNewer
        ? `Nova versão disponível no GitHub: v${latestVersion} (você está na v${currentVersion}).`
        : `Há novos commits disponíveis no GitHub (${remoteCommitSha.slice(0, 7)}: ${remoteCommitMsg}).`
      : `Seu VoxPad já está na versão mais recente (v${currentVersion}). Não é necessário atualizar.`
  };
}

/**
 * Downloads the latest Portable EXE and spawns a detached PowerShell replacer script
 * that waits for the current VoxPad process to exit, swaps the EXE, and relaunches it.
 */
async function applyPortableExeUpdate({ downloadUrl, assetName, portableExePath, onQuitForUpdate }) {
  if (process.platform !== 'win32') {
    throw new Error('A atualização automática do executável portátil está disponível apenas no Windows.');
  }
  if (!downloadUrl || !portableExePath || !isAllowedGithubDownloadUrl(downloadUrl)) {
    throw new Error('Executável de atualização não disponível em URL oficial segura do GitHub.');
  }

  const updateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'voxpad-update-'));
  const safeAsset = path.basename(assetName || 'VoxPad-Update-Portable.exe').replace(/[^a-zA-Z0-9._-]/g, '_');
  const downloadedPath = path.join(updateDir, safeAsset);

  const resp = await fetch(downloadUrl, {
    headers: { 'User-Agent': 'VoxPad-Updater' },
    signal: AbortSignal.timeout(180000)
  });
  if (!resp.ok) {
    throw new Error(`Falha ao baixar a atualização do GitHub (HTTP ${resp.status}).`);
  }
  if (!isAllowedGithubDownloadUrl(resp.url)) {
    throw new Error('Redirecionamento inesperado fora dos domínios oficiais do GitHub.');
  }

  const bytes = Buffer.from(await resp.arrayBuffer());
  if (bytes.length < 1024 * 1024 || bytes[0] !== 0x4d || bytes[1] !== 0x5a) {
    throw new Error('O arquivo baixado do GitHub não é um executável Windows válido.');
  }
  fs.writeFileSync(downloadedPath, bytes);

  const targetDir = path.dirname(portableExePath);
  const targetExe = path.join(targetDir, safeAsset);
  const psScript = [
    '$pidToWait = [int]$env:VOXPAD_UPD_PID',
    'for ($i = 0; $i -lt 60; $i++) {',
    '  if (-not (Get-Process -Id $pidToWait -ErrorAction SilentlyContinue)) { break }',
    '  Start-Sleep -Milliseconds 500',
    '}',
    'Start-Sleep -Milliseconds 600',
    'Copy-Item -LiteralPath $env:VOXPAD_UPD_SRC -Destination $env:VOXPAD_UPD_DST -Force',
    'if ($env:VOXPAD_UPD_OLD.ToLowerInvariant() -ne $env:VOXPAD_UPD_DST.ToLowerInvariant()) {',
    '  Remove-Item -LiteralPath $env:VOXPAD_UPD_OLD -Force -ErrorAction SilentlyContinue',
    '}',
    'Start-Process -FilePath $env:VOXPAD_UPD_DST',
    'Remove-Item -LiteralPath $env:VOXPAD_UPD_SRC -Force -ErrorAction SilentlyContinue'
  ].join('\r\n');

  const child = spawn(
    POWERSHELL_EXE,
    ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-EncodedCommand', Buffer.from(psScript, 'utf16le').toString('base64')],
    {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
      cwd: SYSTEM_ROOT,
      env: {
        ...process.env,
        VOXPAD_UPD_PID: String(process.pid),
        VOXPAD_UPD_SRC: downloadedPath,
        VOXPAD_UPD_DST: targetExe,
        VOXPAD_UPD_OLD: portableExePath
      }
    }
  );
  child.unref();

  if (typeof onQuitForUpdate === 'function') {
    setTimeout(() => onQuitForUpdate(), 450);
  }

  return {
    ok: true,
    applied: true,
    restarting: true,
    targetExe,
    message: 'Atualização baixada! O VoxPad será reiniciado automaticamente na nova versão.'
  };
}

/**
 * Updates a git-cloned VoxPad installation safely via fast-forward pull.
 */
async function applyGitUpdate({ onRelaunchApp }) {
  if (!isGitRepo()) {
    throw new Error('Instalação sem repositório Git local.');
  }

  const pkgBefore = fs.existsSync(PACKAGE_JSON_PATH) ? fs.readFileSync(PACKAGE_JSON_PATH, 'utf8') : '';
  await runCommandAsync('git', ['fetch', 'origin', DEFAULT_BRANCH], { timeout: 30000 });

  try {
    await runCommandAsync('git', ['pull', '--ff-only', 'origin', DEFAULT_BRANCH], { timeout: 30000 });
  } catch (err) {
    throw new Error(
      `Não foi possível atualizar automaticamente (existem alterações locais divergentes). Detalhe: ${err.message}`
    );
  }

  const pkgAfter = fs.existsSync(PACKAGE_JSON_PATH) ? fs.readFileSync(PACKAGE_JSON_PATH, 'utf8') : '';
  if (pkgBefore !== pkgAfter) {
    const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
    await runCommandAsync(npmCmd, ['install', '--no-audit', '--no-fund'], { timeout: 120000 });
  }

  const newMeta = readPackageMeta();
  const canRelaunch = typeof onRelaunchApp === 'function';
  if (canRelaunch) {
    setTimeout(() => onRelaunchApp(), 600);
  }

  return {
    ok: true,
    applied: true,
    restarting: canRelaunch,
    version: newMeta.version,
    message: canRelaunch
      ? `VoxPad atualizado para v${newMeta.version}! Reiniciando o aplicativo...`
      : `VoxPad atualizado para v${newMeta.version}! Reinicie o servidor para aplicar as mudanças.`
  };
}

/**
 * Applies the latest available update from GitHub.
 */
export async function applyUpdate({
  isPackaged = false,
  portableExePath = '',
  onQuitForUpdate = null,
  onRelaunchApp = null,
  openExternalUrl = null
} = {}) {
  const check = await checkForUpdates({ isPackaged, portableExePath });
  if (!check.updateAvailable) {
    return {
      ok: true,
      applied: false,
      restarting: false,
      message: check.message
    };
  }

  if (isPackaged && portableExePath && check.downloadUrl) {
    return applyPortableExeUpdate({
      downloadUrl: check.downloadUrl,
      assetName: check.assetName,
      portableExePath,
      onQuitForUpdate
    });
  }

  if (!isPackaged && isGitRepo()) {
    return applyGitUpdate({ onRelaunchApp });
  }

  // Fallback: open official GitHub Releases page in browser
  if (typeof openExternalUrl === 'function' && check.releaseUrl) {
    await openExternalUrl(check.releaseUrl);
  }
  return {
    ok: true,
    applied: false,
    openedReleasePage: true,
    releaseUrl: check.releaseUrl,
    message: 'Abrimos a página oficial da nova versão no GitHub para você baixar o executável atualizado.'
  };
}
