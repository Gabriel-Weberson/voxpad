import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startVoxPadServer } from '../server/index.js';
import {
  ALLOWED_RVC_SETTINGS,
  isValidPyTorchZip,
  resolveRvcExecutable,
  resolveSafeF0Detector
} from '../server/services/rvc-bridge.js';
import { checkForUpdates, compareSemver } from '../server/services/updater.js';

function createSilentWavBuffer(durationSec = 0.2, sampleRate = 48000) {
  const numSamples = Math.floor(durationSec * sampleRate);
  const dataSize = numSamples * 2;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(dataSize, 40);
  return buf;
}

describe('VoxPad Backend API & Core Services', () => {
  let tmpDir;
  let srv;
  let base;
  let authHeaders;
  let loginState = false;
  let openedFolder = false;

  const apiFetch = (urlPath, init = {}) => {
    const headers = new Headers(init.headers || {});
    headers.set('X-VoxPad-Token', srv.sessionToken);
    return fetch(`${base}${urlPath}`, { ...init, headers });
  };

  before(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'voxpad-test-'));
    srv = await startVoxPadServer({
      port: 0,
      dataDir: tmpDir,
      externalHotkeyProvider: {
        sync() {},
        getStatus: () => ({ active: true, count: 0, platform: 'test' })
      },
      systemHooks: {
        getOpenAtLogin: () => loginState,
        setOpenAtLogin: (v) => {
          loginState = Boolean(v);
          return loginState;
        },
        openDataFolder: async () => {
          openedFolder = true;
        }
      }
    });
    base = `http://127.0.0.1:${srv.port}`;
    authHeaders = { 'X-VoxPad-Token': srv.sessionToken };
  });

  after(async () => {
    if (srv) await srv.stop();
    if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('rejects unauthenticated /api requests and cross-origin CSRF attempts', async () => {
    const noToken = await fetch(`${base}/api/sounds`);
    assert.equal(noToken.status, 401);

    const badOrigin = await fetch(`${base}/api/sounds`, {
      headers: { ...authHeaders, Origin: 'https://evil.example' }
    });
    assert.equal(badOrigin.status, 403);

    const htmlRes = await fetch(`${base}/`);
    assert.equal(htmlRes.status, 200);
    const html = await htmlRes.text();
    assert.ok(html.includes(`content="${srv.sessionToken}"`));
    assert.equal(htmlRes.headers.get('x-frame-options'), 'DENY');
  });

  it('loads initial library with default presets and settings', async () => {
    const res = await apiFetch('/api/sounds');
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.ok(Array.isArray(data.pads) && data.pads.length >= 6);
    assert.equal(data.settings.globalHotkeysEnabled, true);
    assert.equal(data.settings.minimizeToTrayOnClose, true);
    assert.equal(data.settings.startMinimized, false);
  });

  it('creates and deletes custom categories while rejecting reserved name "Todos"', async () => {
    const bad = await apiFetch('/api/sounds/categories', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Todos' })
    });
    assert.equal(bad.status, 400);

    const created = await apiFetch('/api/sounds/categories', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'TestesCI' })
    });
    assert.equal(created.status, 201);
    const createdJson = await created.json();
    assert.ok(createdJson.categories.includes('TestesCI'));

    const deleted = await apiFetch('/api/sounds/categories/TestesCI', { method: 'DELETE' });
    assert.equal(deleted.status, 200);
    const delJson = await deleted.json();
    assert.ok(!delJson.categories.includes('TestesCI'));
  });

  it('persists custom global hotkeys and app behavior settings', async () => {
    const res = await apiFetch('/api/settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        stopAllHotkey: 'Ctrl+Alt+F9',
        toggleVoiceHotkey: 'Ctrl+Alt+V',
        toggleMicHotkey: 'Ctrl+Alt+M',
        minimizeToTrayOnClose: false,
        startMinimized: true,
        uiPrefs: { monitorOutId: 'test-headset' }
      })
    });
    assert.equal(res.status, 200);
    const json = await res.json();
    assert.equal(json.settings.stopAllHotkey, 'Ctrl+Alt+F9');
    assert.equal(json.settings.toggleVoiceHotkey, 'Ctrl+Alt+V');
    assert.equal(json.settings.toggleMicHotkey, 'Ctrl+Alt+M');
    assert.equal(json.settings.minimizeToTrayOnClose, false);
    assert.equal(json.settings.startMinimized, true);
    assert.equal(json.settings.uiPrefs.monitorOutId, 'test-headset');
  });

  it('uploads, re-trims (PUT /audio), updates, and deletes a soundpad item', async () => {
    const wav1 = createSilentWavBuffer(0.25);
    const fd1 = new FormData();
    fd1.append('audio', new Blob([wav1], { type: 'audio/wav' }), 'sample.wav');
    fd1.append('name', 'Teste Audio');
    fd1.append('category', 'Custom');
    fd1.append('spatialMode', 'normal');
    fd1.append('volume', '1');

    const up = await apiFetch('/api/sounds/upload', { method: 'POST', body: fd1 });
    assert.equal(up.status, 201);
    const pad = await up.json();
    assert.ok(pad.id);

    const wav2 = createSilentWavBuffer(0.1);
    const fd2 = new FormData();
    fd2.append('audio', new Blob([wav2], { type: 'audio/wav' }), 'sample-trimmed.wav');
    const trim = await apiFetch(`/api/sounds/${encodeURIComponent(pad.id)}/audio`, {
      method: 'PUT',
      body: fd2
    });
    assert.equal(trim.status, 200);
    const trimmed = await trim.json();
    assert.notEqual(trimmed.filename, pad.filename);

    const del = await apiFetch(`/api/sounds/${encodeURIComponent(pad.id)}`, { method: 'DELETE' });
    assert.equal(del.status, 200);
  });

  it('exposes system info, diagnostics, autostart, open folder, and backup/restore', async () => {
    const infoRes = await apiFetch('/api/system/info');
    assert.equal(infoRes.status, 200);
    const info = await infoRes.json();
    assert.equal(info.isDesktop, true);
    assert.equal(info.canAutostart, true);
    assert.equal(info.openAtLogin, false);

    const diagRes = await apiFetch('/api/system/diagnostics');
    assert.equal(diagRes.status, 200);
    const diag = await diagRes.json();
    assert.ok(diag.recommendation && diag.recommendation.backend);
    assert.ok(typeof diag.ramGb === 'number' && diag.ramGb > 0);
    assert.ok(diag.vcRedist && typeof diag.vcRedist.installed === 'boolean');

    const autoRes = await apiFetch('/api/system/autostart', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ openAtLogin: true })
    });
    assert.equal(autoRes.status, 200);
    assert.equal((await autoRes.json()).openAtLogin, true);
    assert.equal(loginState, true);

    const openRes = await apiFetch('/api/system/open-data-folder', { method: 'POST' });
    assert.equal(openRes.status, 200);
    assert.equal(openedFolder, true);

    const bakRes = await apiFetch('/api/system/backup');
    assert.equal(bakRes.status, 200);
    const backup = await bakRes.json();
    assert.equal(backup.app, 'VoxPad');
    assert.equal(backup.settings.stopAllHotkey, 'Ctrl+Alt+F9');

    await apiFetch('/api/settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ stopAllHotkey: 'Ctrl+Alt+F10' })
    });

    backup.categories = [...new Set([...backup.categories, 'BackupRestored'])];
    const restoreRes = await apiFetch('/api/system/restore-backup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(backup)
    });
    assert.equal(restoreRes.status, 200);
    const restored = await restoreRes.json();
    assert.equal(restored.settings.stopAllHotkey, 'Ctrl+Alt+F9');
    assert.ok(restored.categories.includes('BackupRestored'));

    const invalidRes = await apiFetch('/api/system/restore-backup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ invalid: true })
    });
    assert.equal(invalidRes.status, 400);
  });

  it('lists the 6 curated PT-BR neural TTS voices', async () => {
    const res = await apiFetch('/api/tts/voices');
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.voices.length, 6);
  });
});

describe('RVC Bridge Self-Healing & Executable Resolution', () => {
  let fakeRvcRoot;

  before(() => {
    fakeRvcRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'voxpad-rvc-test-'));
    const nested = path.join(fakeRvcRoot, 'MMVCServerSIO');
    const pretrain = path.join(nested, 'pretrain');
    fs.mkdirSync(pretrain, { recursive: true });
    fs.writeFileSync(path.join(nested, 'MMVCServerSIO.exe'), Buffer.from('MZ'));

    // Truncated PyTorch ZIP file (starts with PK, missing EOCD)
    const truncated = Buffer.alloc(2048, 0);
    truncated[0] = 0x50;
    truncated[1] = 0x4b;
    fs.writeFileSync(path.join(pretrain, 'rmvpe.pt'), truncated);

    // Valid-sized rmvpe.onnx fallback (> 1MB)
    fs.writeFileSync(path.join(pretrain, 'rmvpe.onnx'), Buffer.alloc(1024 * 1024 + 64, 1));
  });

  after(() => {
    if (fakeRvcRoot) fs.rmSync(fakeRvcRoot, { recursive: true, force: true });
  });

  it('resolves MMVCServerSIO.exe both directly and 1 subfolder deep while rejecting UNC paths', () => {
    const fromParent = resolveRvcExecutable(fakeRvcRoot);
    assert.ok(fromParent);
    assert.equal(path.basename(fromParent.exe), 'MMVCServerSIO.exe');

    const fromDirect = resolveRvcExecutable(fromParent.dir);
    assert.ok(fromDirect);
    assert.equal(fromDirect.dir, fromParent.dir);

    assert.equal(resolveRvcExecutable('\\\\evil-server\\share\\rvc'), null);
  });

  it('detects truncated rmvpe.pt and falls back safely to rmvpe_onnx', () => {
    const nested = path.join(fakeRvcRoot, 'MMVCServerSIO');
    const ptPath = path.join(nested, 'pretrain', 'rmvpe.pt');
    assert.equal(isValidPyTorchZip(ptPath), false);
    assert.equal(resolveSafeF0Detector(nested, 'rmvpe'), 'rmvpe_onnx');

    // Now write a valid ZIP EOCD signature at the end of rmvpe.pt
    const validZip = Buffer.alloc(2048, 0);
    validZip[0] = 0x50;
    validZip[1] = 0x4b;
    Buffer.from([0x50, 0x4b, 0x05, 0x06]).copy(validZip, 2000);
    fs.writeFileSync(ptPath, validZip);
    assert.equal(isValidPyTorchZip(ptPath), true);
    assert.equal(resolveSafeF0Detector(nested, 'rmvpe'), 'rmvpe');
  });

  it('includes all required RVC/Beatrice/WASAPI keys (including exclusiveMode) in ALLOWED_RVC_SETTINGS', () => {
    const required = [
      'exclusiveMode',
      'dstId',
      'silentThreshold',
      'serverInputAudioGain',
      'serverOutputAudioGain',
      'serverMonitorAudioGain',
      'serverInputAudioSampleRate',
      'serverOutputAudioSampleRate',
      'serverMonitorAudioSampleRate',
      'serverAudioSampleRate',
      'serverAudioStated'
    ];
    for (const key of required) {
      assert.ok(ALLOWED_RVC_SETTINGS.has(key), `Missing ${key} in ALLOWED_RVC_SETTINGS`);
    }
  });
});

describe('GitHub Update Checker', () => {
  it('compares SemVer strings accurately', () => {
    assert.equal(compareSemver('3.1.0', '3.0.0'), 1);
    assert.equal(compareSemver('v3.0.0', '3.0.0'), 0);
    assert.equal(compareSemver('2.9.9', '3.0.0'), -1);
    assert.equal(compareSemver('3.0.10', '3.0.2'), 1);
  });

  it('reports no update needed when GitHub Release matches current version', async () => {
    const mockFetch = async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        tag_name: 'v3.0.0',
        html_url: 'https://github.com/Gabriel-Weberson/voxpad/releases/tag/v3.0.0',
        assets: []
      })
    });
    const res = await checkForUpdates({
      fetchImpl: mockFetch,
      currentVersionOverride: '3.0.0',
      isPackaged: true,
      portableExePath: 'C:\\Apps\\VoxPad-3.0.0-Portable.exe'
    });
    assert.equal(res.updateAvailable, false);
    assert.match(res.message, /não é necessário atualizar/i);
  });

  it('detects newer GitHub Release with Portable EXE asset', async () => {
    const mockFetch = async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        tag_name: 'v3.1.0',
        html_url: 'https://github.com/Gabriel-Weberson/voxpad/releases/tag/v3.1.0',
        body: 'Novidades da 3.1.0',
        assets: [
          {
            name: 'VoxPad-3.1.0-Portable.exe',
            size: 85000000,
            browser_download_url: 'https://github.com/Gabriel-Weberson/voxpad/releases/download/v3.1.0/VoxPad-3.1.0-Portable.exe'
          }
        ]
      })
    });
    const res = await checkForUpdates({
      fetchImpl: mockFetch,
      currentVersionOverride: '3.0.0',
      isPackaged: true,
      portableExePath: 'C:\\Apps\\VoxPad-3.0.0-Portable.exe'
    });
    assert.equal(res.updateAvailable, true);
    assert.equal(res.canAutoApply, true);
    assert.equal(res.latestVersion, '3.1.0');
    assert.equal(res.assetName, 'VoxPad-3.1.0-Portable.exe');
  });

  it('falls back cleanly to rate-limit-free CDN when GitHub API returns 403', async () => {
    const mockFetch = async (url) => {
      if (url.includes('api.github.com')) {
        return { ok: false, status: 403, json: async () => ({ message: 'API rate limit exceeded' }) };
      }
      if (url.includes('/releases/latest')) {
        return {
          ok: false,
          status: 302,
          headers: new Headers({ location: 'https://github.com/Gabriel-Weberson/voxpad/releases' })
        };
      }
      if (url.includes('raw.githubusercontent.com')) {
        return { ok: true, status: 200, json: async () => ({ version: '3.0.0' }) };
      }
      throw new Error('Unexpected URL: ' + url);
    };
    const res = await checkForUpdates({
      fetchImpl: mockFetch,
      currentVersionOverride: '3.0.0',
      isPackaged: true,
      portableExePath: 'C:\\Apps\\VoxPad-3.0.0-Portable.exe'
    });
    assert.equal(res.updateAvailable, false);
    assert.equal(res.source, 'branch');
    assert.match(res.message, /não é necessário atualizar/i);
  });
});
