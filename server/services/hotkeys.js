import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';

/**
 * Vanguard-Safe Global Hotkey Bridge for Windows.
 *
 * Uses ONLY the official Win32 RegisterHotKey API (user32.dll) — the same OS mechanism
 * used by OBS, Discord and ShareX. It NEVER installs a low-level keyboard hook
 * (WH_KEYBOARD_LL), never injects synthetic input and never reads process memory.
 */
const VK_MAP = {
  Numpad0: 0x60,
  Numpad1: 0x61,
  Numpad2: 0x62,
  Numpad3: 0x63,
  Numpad4: 0x64,
  Numpad5: 0x65,
  Numpad6: 0x66,
  Numpad7: 0x67,
  Numpad8: 0x68,
  Numpad9: 0x69,
  F1: 0x70,
  F2: 0x71,
  F3: 0x72,
  F4: 0x73,
  F5: 0x74,
  F6: 0x75,
  F7: 0x76,
  F8: 0x77,
  F9: 0x78,
  F10: 0x79,
  F11: 0x7a,
  F12: 0x7b,
  '0': 0x30,
  '1': 0x31,
  '2': 0x32,
  '3': 0x33,
  '4': 0x34,
  '5': 0x35,
  '6': 0x36,
  '7': 0x37,
  '8': 0x38,
  '9': 0x39,
  Space: 0x20,
  Insert: 0x2d,
  Delete: 0x2e,
  Home: 0x24,
  End: 0x23,
  PageUp: 0x21,
  PageDown: 0x22
};

const MOD_ALT = 0x0001;
const MOD_CONTROL = 0x0002;
const MOD_SHIFT = 0x0004;
const MOD_NOREPEAT = 0x4000;

export function parseHotkey(combo) {
  if (!combo || typeof combo !== 'string') return null;
  const parts = combo.split('+').map((p) => p.trim()).filter(Boolean);
  let mods = MOD_NOREPEAT;
  let vk = null;

  for (const part of parts) {
    const upper = part.toUpperCase();
    if (upper === 'CTRL' || upper === 'CONTROL') mods |= MOD_CONTROL;
    else if (upper === 'ALT') mods |= MOD_ALT;
    else if (upper === 'SHIFT') mods |= MOD_SHIFT;
    else if (VK_MAP[part] !== undefined) vk = VK_MAP[part];
    else if (upper.length === 1 && upper >= 'A' && upper <= 'Z') vk = upper.charCodeAt(0);
  }

  if (!vk) return null;
  return { mods, vk };
}

export class GlobalHotkeyManager extends EventEmitter {
  constructor() {
    super();
    this.proc = null;
    this.bindings = new Map();
    this.active = false;
    this.lastError = null;
  }

  start(pads, settings = {}) {
    this.stop();

    if (process.platform !== 'win32') {
      this.lastError = 'Global Win32 hotkeys só estão disponíveis no Windows.';
      return;
    }

    const specs = [];
    this.bindings.clear();
    let id = 1;

    const addBinding = (combo, eventObj) => {
      if (!combo) return;
      const parsed = parseHotkey(combo);
      if (!parsed) return;
      specs.push(`${id}|${parsed.mods}|${parsed.vk}`);
      this.bindings.set(id, { ...eventObj, hotkey: combo });
      id++;
    };

    const stopCombo = settings.stopAllHotkey !== undefined ? settings.stopAllHotkey : 'Ctrl+Alt+Numpad0';
    addBinding(stopCombo, { type: 'stop-all' });
    addBinding(settings.toggleVoiceHotkey, { type: 'toggle-voice' });
    addBinding(settings.toggleMicHotkey, { type: 'toggle-mic' });

    for (const pad of pads) {
      if (!pad.hotkey) continue;
      addBinding(pad.hotkey, { type: 'pad', padId: pad.id });
    }

    if (specs.length === 0) return;

    const specArg = specs.join(';');
    const psScript = `
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;

public static class VoxHotkeyNative {
    [DllImport("user32.dll", SetLastError = true)]
    public static extern bool RegisterHotKey(IntPtr hWnd, int id, uint fsModifiers, uint vk);

    [DllImport("user32.dll", SetLastError = true)]
    public static extern bool UnregisterHotKey(IntPtr hWnd, int id);

    [DllImport("user32.dll")]
    public static extern int GetMessage(out MSG lpMsg, IntPtr hWnd, uint wMsgFilterMin, uint wMsgFilterMax);

    public const uint WM_HOTKEY = 0x0312;

    [StructLayout(LayoutKind.Sequential)]
    public struct MSG {
        public IntPtr hwnd;
        public uint message;
        public IntPtr wParam;
        public IntPtr lParam;
        public uint time;
        public int pt_x;
        public int pt_y;
    }
}
"@

$items = "${specArg}".Split(';')
$registered = 0
foreach ($item in $items) {
    if (-not $item) { continue }
    $p = $item.Split('|')
    $ok = [VoxHotkeyNative]::RegisterHotKey([IntPtr]::Zero, [int]$p[0], [uint32]$p[1], [uint32]$p[2])
    if ($ok) { $registered++ }
}
[Console]::Out.WriteLine("READY:$registered")
[Console]::Out.Flush()

$msg = New-Object VoxHotkeyNative+MSG
while ([VoxHotkeyNative]::GetMessage([ref]$msg, [IntPtr]::Zero, 0, 0) -gt 0) {
    if ($msg.message -eq [VoxHotkeyNative]::WM_HOTKEY) {
        [Console]::Out.WriteLine("HIT:" + $msg.wParam.ToInt32())
        [Console]::Out.Flush()
    }
}
`;

    try {
      this.proc = spawn(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', psScript],
        { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }
      );

      this.proc.stdout.setEncoding('utf-8');
      this.proc.stdout.on('data', (chunk) => {
        for (const rawLine of chunk.split(/\r?\n/)) {
          const line = rawLine.trim();
          if (line.startsWith('READY:')) {
            this.active = true;
            this.lastError = null;
          } else if (line.startsWith('HIT:')) {
            const hitId = Number(line.slice(4));
            const target = this.bindings.get(hitId);
            if (target) this.emit('hotkey', target);
          }
        }
      });

      this.proc.stderr.setEncoding('utf-8');
      this.proc.stderr.on('data', (err) => {
        if (err.trim()) this.lastError = err.trim();
      });

      this.proc.on('exit', () => {
        this.active = false;
        this.proc = null;
      });
    } catch (err) {
      this.lastError = err.message;
      this.active = false;
    }
  }

  stop() {
    if (this.proc) {
      try {
        this.proc.kill();
      } catch {
        // Ignore
      }
      this.proc = null;
    }
    this.active = false;
  }

  getStatus() {
    return {
      active: this.active,
      count: this.bindings.size,
      platform: process.platform,
      error: this.lastError
    };
  }
}
