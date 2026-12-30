import { VoxAudioEngine } from './audio-engine.js';
import { SpatialRadar } from './radar-canvas.js';
import { AudioTrimmer } from './audio-trimmer.js';
import { logConsoleSignature } from './console-signature.js';

const STORAGE_KEY = 'voxpad.prefs.v3';
const VOXPAD_SESSION_TOKEN =
  document.querySelector('meta[name="voxpad-token"]')?.getAttribute('content') || '';

// Automatically attach the per-launch session token to same-origin /api and /media requests
const _nativeFetch = window.fetch.bind(window);
window.fetch = (input, init = {}) => {
  const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.href : input?.url || '';
  if (VOXPAD_SESSION_TOKEN && (rawUrl.startsWith('/api/') || rawUrl.startsWith('/media/'))) {
    const headers = new Headers(init.headers || (input instanceof Request ? input.headers : undefined));
    if (!headers.has('X-VoxPad-Token')) {
      headers.set('X-VoxPad-Token', VOXPAD_SESSION_TOKEN);
    }
    return _nativeFetch(input, { ...init, headers });
  }
  return _nativeFetch(input, init);
};

// Prevent unintended browser/Electron navigation when dragging files or URLs outside drop zones
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', (e) => e.preventDefault());

const SPATIAL_LABELS = {
  normal: 'Normal',
  orbit: '🌀 8D 360°',
  pingpong: '🎧 Esq ↔ Dir',
  left: '◀ Só Esq',
  right: '▶ Só Dir',
  door: '🚪 Porta',
  manual: '🎯 Manual'
};

const SPATIAL_DESCRIPTIONS = {
  normal: 'Cada botão toca com o efeito próprio. Escolha um modo abaixo para sobrescrever ao vivo:',
  orbit: 'ATIVO EM TUDO: O som está girando 360° ao redor da cabeça.',
  pingpong: 'ATIVO EM TUDO: O som alterna entre o ouvido esquerdo e direito.',
  left: 'ATIVO EM TUDO: O som sai 100% no ouvido esquerdo.',
  right: 'ATIVO EM TUDO: O som sai 100% no ouvido direito.',
  door: 'ATIVO EM TUDO: Filtro abafado simulando som atrás da porta.',
  manual: 'ATIVO EM TUDO: Arraste o ponto no radar para mover o som.'
};

const engine = new VoxAudioEngine();

const state = {
  pads: [],
  categories: [],
  serverSettings: {},
  activeCategory: 'Todos',
  searchQuery: '',
  activeView: 'deck',
  allowOverlap: false,
  hotkeysEnabled: true,
  hotkeyCount: 0,
  micEnabled: false,
  micSelfMonitor: false,
  monitorEnabled: false,
  canPickFolder: false,
  rvc: {
    connected: false,
    starting: false,
    rvcDir: '',
    hasExecutable: false,
    info: null
  },
  prefs: loadPrefs()
};

let ttsAbortController = null;
let rvcPollTimer = null;
let rvcActionBusy = false;

const el = {
  // Topbar & Nav
  btnMenuToggle: document.getElementById('btnMenuToggle'),
  navTabDeck: document.getElementById('navTabDeck'),
  navTabVoice: document.getElementById('navTabVoice'),
  navVoiceDot: document.getElementById('navVoiceDot'),
  viewDeck: document.getElementById('viewDeck'),
  viewVoice: document.getElementById('viewVoice'),
  btnAudioEngine: document.getElementById('btnAudioEngine'),
  audioEngineLabel: document.getElementById('audioEngineLabel'),

  // Drawer
  drawerBackdrop: document.getElementById('drawerBackdrop'),
  settingsDrawer: document.getElementById('settingsDrawer'),
  btnCloseDrawer: document.getElementById('btnCloseDrawer'),
  drawerTabs: document.getElementById('drawerTabs'),

  // Soundpad Deck
  categoryTabs: document.getElementById('categoryTabs'),
  padSearchInput: document.getElementById('padSearchInput'),
  padGrid: document.getElementById('padGrid'),
  dropZone: document.getElementById('dropZone'),
  dropOverlay: document.getElementById('dropOverlay'),
  btnDeckMonitorToggle: document.getElementById('btnDeckMonitorToggle'),
  deckMonitorLabel: document.getElementById('deckMonitorLabel'),
  btnOverlapToggle: document.getElementById('btnOverlapToggle'),
  overlapLabel: document.getElementById('overlapLabel'),
  btnOpenUploadModal: document.getElementById('btnOpenUploadModal'),

  // RVC Live Voice View
  rvcHeroCard: document.getElementById('rvcHeroCard'),
  rvcEngineBadge: document.getElementById('rvcEngineBadge'),
  rvcHeroSub: document.getElementById('rvcHeroSub'),
  btnRvcMasterToggle: document.getElementById('btnRvcMasterToggle'),
  rvcOfflineCard: document.getElementById('rvcOfflineCard'),
  rvcDirDisplay: document.getElementById('rvcDirDisplay'),
  rvcLogBox: document.getElementById('rvcLogBox'),
  rvcDirDrawerDisplay: document.getElementById('rvcDirDrawerDisplay'),
  btnRvcDownloadOfficial: document.getElementById('btnRvcDownloadOfficial'),
  btnRvcPickFolder: document.getElementById('btnRvcPickFolder'),
  btnRvcPickFolderDrawer: document.getElementById('btnRvcPickFolderDrawer'),
  btnRvcStartEngine: document.getElementById('btnRvcStartEngine'),
  btnRvcRefreshStatus: document.getElementById('btnRvcRefreshStatus'),
  rvcActiveWorkspace: document.getElementById('rvcActiveWorkspace'),
  rvcModelsGrid: document.getElementById('rvcModelsGrid'),
  btnOpenRvcUpload: document.getElementById('btnOpenRvcUpload'),
  rvcGpuLabel: document.getElementById('rvcGpuLabel'),
  rvcPitchBlock: document.getElementById('rvcPitchBlock'),
  rvcBeatriceBlock: document.getElementById('rvcBeatriceBlock'),
  rvcBeatriceVal: document.getElementById('rvcBeatriceVal'),
  selectBeatriceSpeaker: document.getElementById('selectBeatriceSpeaker'),
  beatricePitchChips: document.getElementById('beatricePitchChips'),
  rangeRvcTune: document.getElementById('rangeRvcTune'),
  rvcTuneVal: document.getElementById('rvcTuneVal'),
  rvcQualityPresets: document.getElementById('rvcQualityPresets'),
  rangeRvcGate: document.getElementById('rangeRvcGate'),
  rvcGateVal: document.getElementById('rvcGateVal'),
  rangeRvcInGain: document.getElementById('rangeRvcInGain'),
  valRvcInGain: document.getElementById('valRvcInGain'),
  rangeRvcOutGain: document.getElementById('rangeRvcOutGain'),
  valRvcOutGain: document.getElementById('valRvcOutGain'),
  btnRvcMonitorToggle: document.getElementById('btnRvcMonitorToggle'),
  selectRvcGpu: document.getElementById('selectRvcGpu'),
  selectRvcInput: document.getElementById('selectRvcInput'),
  selectRvcOutput: document.getElementById('selectRvcOutput'),
  selectRvcMonitorDevice: document.getElementById('selectRvcMonitorDevice'),
  btnRvcApplyDevices: document.getElementById('btnRvcApplyDevices'),
  btnRvcStopEngine: document.getElementById('btnRvcStopEngine'),

  // Drawer Audio Routing
  btnRefreshDevices: document.getElementById('btnRefreshDevices'),
  cardMicRoute: document.getElementById('cardMicRoute'),
  cardVirtualRoute: document.getElementById('cardVirtualRoute'),
  cardMonitorRoute: document.getElementById('cardMonitorRoute'),
  btnMicSwitchCard: document.getElementById('btnMicSwitchCard'),
  btnMicSelfMonitor: document.getElementById('btnMicSelfMonitor'),
  btnMonitorSwitchCard: document.getElementById('btnMonitorSwitchCard'),
  virtualStatusBadge: document.getElementById('virtualStatusBadge'),
  virtualCableWarning: document.getElementById('virtualCableWarning'),
  virtualCableWarningText: document.getElementById('virtualCableWarningText'),
  btnInstallVbCable: document.getElementById('btnInstallVbCable'),
  selectMicInput: document.getElementById('selectMicInput'),
  rangeMicGain: document.getElementById('rangeMicGain'),
  valMicGain: document.getElementById('valMicGain'),
  selectVirtualOut: document.getElementById('selectVirtualOut'),
  rangeVirtualVol: document.getElementById('rangeVirtualVol'),
  valVirtualVol: document.getElementById('valVirtualVol'),
  btnTestVirtualCall: document.getElementById('btnTestVirtualCall'),
  selectMonitorOut: document.getElementById('selectMonitorOut'),
  rangeMonitorVol: document.getElementById('rangeMonitorVol'),
  valMonitorVol: document.getElementById('valMonitorVol'),

  // Drawer Spatial 8D
  spatialRadar: document.getElementById('spatialRadar'),
  spatialModeButtons: document.getElementById('spatialModeButtons'),
  spatialStatusPill: document.getElementById('spatialStatusPill'),
  spatialStatusDesc: document.getElementById('spatialStatusDesc'),
  btnTestSpatial: document.getElementById('btnTestSpatial'),
  rangeOrbitSpeed: document.getElementById('rangeOrbitSpeed'),
  valOrbitSpeed: document.getElementById('valOrbitSpeed'),
  rangeReverbWet: document.getElementById('rangeReverbWet'),
  valReverbWet: document.getElementById('valReverbWet'),

  // Drawer TTS
  selectTtsVoice: document.getElementById('selectTtsVoice'),
  ttsText: document.getElementById('ttsText'),
  rangeTtsRate: document.getElementById('rangeTtsRate'),
  valTtsRate: document.getElementById('valTtsRate'),
  rangeTtsPitch: document.getElementById('rangeTtsPitch'),
  valTtsPitch: document.getElementById('valTtsPitch'),
  selectTtsSpatial: document.getElementById('selectTtsSpatial'),
  ttsPadName: document.getElementById('ttsPadName'),
  ttsPadCategory: document.getElementById('ttsPadCategory'),
  selectTtsTestOut: document.getElementById('selectTtsTestOut'),
  btnTtsPreview: document.getElementById('btnTtsPreview'),
  btnTtsSpeak: document.getElementById('btnTtsSpeak'),
  btnTtsSavePad: document.getElementById('btnTtsSavePad'),

  // Drawer System
  btnHotkeysToggle: document.getElementById('btnHotkeysToggle'),
  hotkeyLabel: document.getElementById('hotkeyLabel'),
  hotkeyStopAll: document.getElementById('hotkeyStopAll'),
  btnClearHotkeyStopAll: document.getElementById('btnClearHotkeyStopAll'),
  hotkeyToggleVoice: document.getElementById('hotkeyToggleVoice'),
  btnClearHotkeyToggleVoice: document.getElementById('btnClearHotkeyToggleVoice'),
  hotkeyToggleMic: document.getElementById('hotkeyToggleMic'),
  btnClearHotkeyToggleMic: document.getElementById('btnClearHotkeyToggleMic'),
  btnSysOpenAtLogin: document.getElementById('btnSysOpenAtLogin'),
  btnSysStartMinimized: document.getElementById('btnSysStartMinimized'),
  btnSysMinimizeOnClose: document.getElementById('btnSysMinimizeOnClose'),
  btnSysOpenDataDir: document.getElementById('btnSysOpenDataDir'),
  btnSysExportBackup: document.getElementById('btnSysExportBackup'),
  btnSysImportBackup: document.getElementById('btnSysImportBackup'),
  sysImportBackupInput: document.getElementById('sysImportBackupInput'),
  btnSysRefreshDiag: document.getElementById('btnSysRefreshDiag'),
  sysDiagList: document.getElementById('sysDiagList'),
  rvcDiagBanner: document.getElementById('rvcDiagBanner'),
  sysUpdateBadge: document.getElementById('sysUpdateBadge'),
  sysUpdateStatus: document.getElementById('sysUpdateStatus'),
  btnSysCheckUpdate: document.getElementById('btnSysCheckUpdate'),
  btnRestorePresets: document.getElementById('btnRestorePresets'),

  // Bottom Control Dock
  btnDockRvc: document.getElementById('btnDockRvc'),
  dockRvcLabel: document.getElementById('dockRvcLabel'),
  btnDockMic: document.getElementById('btnDockMic'),
  dockMicLabel: document.getElementById('dockMicLabel'),
  btnDockMonitor: document.getElementById('btnDockMonitor'),
  dockMonitorLabel: document.getElementById('dockMonitorLabel'),
  btnDockVirtualStatus: document.getElementById('btnDockVirtualStatus'),
  dockVirtualLabel: document.getElementById('dockVirtualLabel'),
  meterMic: document.getElementById('meterMic'),
  meterLeft: document.getElementById('meterLeft'),
  meterRight: document.getElementById('meterRight'),
  btnStopAll: document.getElementById('btnStopAll'),

  // Upload Audio Modal
  uploadModal: document.getElementById('uploadModal'),
  btnCloseUploadModal: document.getElementById('btnCloseUploadModal'),
  btnCancelUpload: document.getElementById('btnCancelUpload'),
  uploadPadForm: document.getElementById('uploadPadForm'),
  modalFileDrop: document.getElementById('modalFileDrop'),
  uploadFileInput: document.getElementById('uploadFileInput'),
  uploadFileLabel: document.getElementById('uploadFileLabel'),
  uploadPreviewWrap: document.getElementById('uploadPreviewWrap'),
  trimWaveformCanvas: document.getElementById('trimWaveformCanvas'),
  trimStartSlider: document.getElementById('trimStartSlider'),
  trimEndSlider: document.getElementById('trimEndSlider'),
  trimStartLabel: document.getElementById('trimStartLabel'),
  trimEndLabel: document.getElementById('trimEndLabel'),
  trimDurationLabel: document.getElementById('trimDurationLabel'),
  btnTrimPreview: document.getElementById('btnTrimPreview'),
  btnTrimReset: document.getElementById('btnTrimReset'),
  uploadPadName: document.getElementById('uploadPadName'),
  uploadPadCategory: document.getElementById('uploadPadCategory'),
  uploadPadColor: document.getElementById('uploadPadColor'),
  uploadPadHotkey: document.getElementById('uploadPadHotkey'),
  btnClearUploadHotkey: document.getElementById('btnClearUploadHotkey'),
  uploadPadSpatial: document.getElementById('uploadPadSpatial'),
  uploadPadVolume: document.getElementById('uploadPadVolume'),
  valUploadVolume: document.getElementById('valUploadVolume'),
  btnSubmitUpload: document.getElementById('btnSubmitUpload'),

  // Upload RVC Model Modal
  rvcUploadModal: document.getElementById('rvcUploadModal'),
  btnCloseRvcUpload: document.getElementById('btnCloseRvcUpload'),
  btnCancelRvcUpload: document.getElementById('btnCancelRvcUpload'),
  rvcUploadForm: document.getElementById('rvcUploadForm'),
  rvcPthInput: document.getElementById('rvcPthInput'),
  rvcIndexInput: document.getElementById('rvcIndexInput'),
  btnSubmitRvcUpload: document.getElementById('btnSubmitRvcUpload'),

  // Rename / Delete RVC Model Modal
  rvcModelModal: document.getElementById('rvcModelModal'),
  btnCloseRvcModelModal: document.getElementById('btnCloseRvcModelModal'),
  rvcModelForm: document.getElementById('rvcModelForm'),
  rvcEditModelSlot: document.getElementById('rvcEditModelSlot'),
  rvcEditModelName: document.getElementById('rvcEditModelName'),
  btnDeleteRvcModel: document.getElementById('btnDeleteRvcModel'),
  btnSaveRvcModel: document.getElementById('btnSaveRvcModel'),

  // Edit Pad Modal
  editModal: document.getElementById('editModal'),
  btnCloseModal: document.getElementById('btnCloseModal'),
  editPadForm: document.getElementById('editPadForm'),
  editPadId: document.getElementById('editPadId'),
  editTrimWrap: document.getElementById('editTrimWrap'),
  editTrimWaveformCanvas: document.getElementById('editTrimWaveformCanvas'),
  editTrimStartSlider: document.getElementById('editTrimStartSlider'),
  editTrimEndSlider: document.getElementById('editTrimEndSlider'),
  editTrimStartLabel: document.getElementById('editTrimStartLabel'),
  editTrimEndLabel: document.getElementById('editTrimEndLabel'),
  editTrimDurationLabel: document.getElementById('editTrimDurationLabel'),
  btnEditTrimPreview: document.getElementById('btnEditTrimPreview'),
  btnEditTrimReset: document.getElementById('btnEditTrimReset'),
  editPadName: document.getElementById('editPadName'),
  editPadCategory: document.getElementById('editPadCategory'),
  editPadColor: document.getElementById('editPadColor'),
  editPadHotkey: document.getElementById('editPadHotkey'),
  btnClearEditHotkey: document.getElementById('btnClearEditHotkey'),
  editPadSpatial: document.getElementById('editPadSpatial'),
  editPadVolume: document.getElementById('editPadVolume'),
  valEditVolume: document.getElementById('valEditVolume'),
  btnDeletePad: document.getElementById('btnDeletePad'),

  // Create Category Modal
  categoryModal: document.getElementById('categoryModal'),
  btnCloseCategoryModal: document.getElementById('btnCloseCategoryModal'),
  btnCancelCategory: document.getElementById('btnCancelCategory'),
  categoryForm: document.getElementById('categoryForm'),
  newCategoryName: document.getElementById('newCategoryName'),

  toast: document.getElementById('toast')
};

let toastTimer = null;
function showToast(msg) {
  el.toast.textContent = msg;
  el.toast.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.toast.classList.add('hidden'), 3200);
}

function loadPrefs() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
  } catch {
    return {};
  }
}

let uiPrefsSyncTimer = null;

function savePrefs(patch) {
  state.prefs = { ...state.prefs, ...patch };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state.prefs));
  } catch {}
  clearTimeout(uiPrefsSyncTimer);
  uiPrefsSyncTimer = setTimeout(() => {
    fetch('/api/settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ uiPrefs: state.prefs })
    }).catch(() => {});
  }, 350);
}

// Navigation & Hamburger Drawer
function switchView(viewName) {
  state.activeView = viewName;
  el.viewDeck.classList.toggle('active', viewName === 'deck');
  el.viewVoice.classList.toggle('active', viewName === 'voice');
  el.navTabDeck.classList.toggle('active', viewName === 'deck');
  el.navTabVoice.classList.toggle('active', viewName === 'voice');
  el.navTabDeck.setAttribute('aria-selected', String(viewName === 'deck'));
  el.navTabVoice.setAttribute('aria-selected', String(viewName === 'voice'));
  if (viewName === 'voice') refreshRvcStatus();
}

function openDrawer(tab = 'audio') {
  el.drawerBackdrop.classList.remove('hidden');
  el.settingsDrawer.classList.add('open');
  el.settingsDrawer.setAttribute('aria-hidden', 'false');
  switchDrawerTab(tab);
}

function closeDrawer() {
  el.drawerBackdrop.classList.add('hidden');
  el.settingsDrawer.classList.remove('open');
  el.settingsDrawer.setAttribute('aria-hidden', 'true');
}

function switchDrawerTab(tabName) {
  for (const b of el.drawerTabs.querySelectorAll('.dtab')) {
    b.classList.toggle('active', b.dataset.dtab === tabName);
  }
  for (const p of el.settingsDrawer.querySelectorAll('.drawer-pane')) {
    p.classList.toggle('active', p.dataset.dpane === tabName);
  }
}

// UI Synchronizers
function syncAudioEngineUI() {
  if (engine.isRunning()) {
    el.btnAudioEngine.className = 'toggle-pill pill-on';
    el.audioEngineLabel.textContent = 'Áudio Ativo';
  } else {
    el.btnAudioEngine.className = 'toggle-pill pill-warn';
    el.audioEngineLabel.textContent = engine.initialized ? 'Áudio Pausado' : 'Ativar Áudio';
  }
}

function syncHotkeysUI(status) {
  if (status) {
    state.hotkeyCount = status.count || 0;
    state.hotkeysEnabled = Boolean(status.active);
  }
  el.btnHotkeysToggle.className = `switch-btn ${state.hotkeysEnabled ? 'on' : 'off'}`;
  el.btnHotkeysToggle.setAttribute('aria-pressed', String(state.hotkeysEnabled));
  el.hotkeyLabel.textContent = state.hotkeysEnabled ? `ON (${state.hotkeyCount})` : 'OFF';
}

function syncOverlapUI() {
  el.btnOverlapToggle.className = state.allowOverlap ? 'toggle-pill pill-on' : 'toggle-pill pill-off';
  el.overlapLabel.textContent = state.allowOverlap ? 'Sobrepor: ON' : 'Sobrepor: OFF';
}

function syncMicUI() {
  el.btnDockMic.className = `dock-toggle ${state.micEnabled ? 'on' : 'off'}`;
  el.dockMicLabel.textContent = state.micEnabled ? '🎙️ MIC NORMAL: ON' : '🎙️ MIC NORMAL: OFF';

  el.btnMicSwitchCard.className = `switch-btn ${state.micEnabled ? 'on' : 'off'}`;
  el.btnMicSwitchCard.setAttribute('aria-pressed', String(state.micEnabled));
  el.btnMicSwitchCard.querySelector('.switch-text').textContent = state.micEnabled ? 'ON' : 'OFF';
  el.cardMicRoute.classList.toggle('card-active', state.micEnabled || state.micSelfMonitor);

  el.btnMicSelfMonitor.className = `switch-btn ${state.micSelfMonitor ? 'on' : 'off'}`;
  el.btnMicSelfMonitor.setAttribute('aria-pressed', String(state.micSelfMonitor));
  el.btnMicSelfMonitor.querySelector('.switch-text').textContent = state.micSelfMonitor ? 'ON' : 'OFF';
}

function syncMonitorUI() {
  if (el.btnDeckMonitorToggle && el.deckMonitorLabel) {
    el.btnDeckMonitorToggle.className = state.monitorEnabled ? 'toggle-pill pill-on' : 'toggle-pill pill-off';
    el.deckMonitorLabel.textContent = state.monitorEnabled ? '🔊 Ouvir Efeitos: ON' : '🔇 Ouvir Efeitos: OFF';
  }

  el.btnDockMonitor.className = `dock-toggle ${state.monitorEnabled ? 'on' : 'off'}`;
  el.dockMonitorLabel.textContent = state.monitorEnabled ? '🔊 OUVIR EFEITOS: ON' : '🔇 OUVIR EFEITOS: OFF';

  el.btnMonitorSwitchCard.className = `switch-btn ${state.monitorEnabled ? 'on' : 'off'}`;
  el.btnMonitorSwitchCard.setAttribute('aria-pressed', String(state.monitorEnabled));
  el.btnMonitorSwitchCard.querySelector('.switch-text').textContent = state.monitorEnabled ? 'ON' : 'OFF';
  el.cardMonitorRoute.classList.toggle('card-active', state.monitorEnabled);
}

function isVirtualCableLabel(label) {
  return /cable in|cable input|cable output|voicemeeter|virtual/i.test(label || '');
}

function syncVirtualCableUI() {
  const rawVal = el.selectVirtualOut.value;
  const selectedText = el.selectVirtualOut.options[el.selectVirtualOut.selectedIndex]?.textContent || '';
  const cleanLabel = selectedText.replace(/^★\s*/, '').slice(0, 22);
  const isRealCable = Boolean(rawVal) && isVirtualCableLabel(selectedText);

  if (isRealCable) {
    el.virtualStatusBadge.className = 'state-badge state-ok';
    el.virtualStatusBadge.textContent = 'CABO OK';
    el.cardVirtualRoute.classList.add('card-active');
    el.cardVirtualRoute.classList.remove('card-warn');
    el.virtualCableWarning.classList.add('hidden');
    el.btnDockVirtualStatus.className = 'dock-status ok';
    el.dockVirtualLabel.textContent = cleanLabel;
  } else {
    el.virtualStatusBadge.className = 'state-badge state-warn';
    el.virtualStatusBadge.textContent = rawVal ? 'NÃO É CABO VIRTUAL' : 'SEM CABO';
    el.cardVirtualRoute.classList.remove('card-active');
    el.cardVirtualRoute.classList.add('card-warn');
    el.virtualCableWarningText.innerHTML = rawVal
      ? 'Você escolheu um fone comum. Para sair em <strong>Calls e Jogos</strong>, selecione <code>CABLE Input</code>.'
      : 'Instale o <strong>VB-Cable</strong> gratuito, reinicie o PC e selecione <code>CABLE Input</code>.';
    el.virtualCableWarning.classList.remove('hidden');
    el.btnDockVirtualStatus.className = 'dock-status warn';
    el.dockVirtualLabel.textContent = 'Configurar Cabo';
  }
}

// ======================================================
// UNIFIED RVC REAL-TIME VOICE CONTROLLER
// ======================================================
async function refreshRvcStatus() {
  try {
    const res = await fetch('/api/rvc/status');
    if (!res.ok) return;
    state.rvc = await res.json();
    renderRvcUI();
  } catch {
    // Ignore transient network failure
  }
}

function renderRvcUI() {
  const { connected, starting, rvcDir, hasExecutable, info } = state.rvc;
  const isLive = Boolean(connected && info?.running);

  // Path displays
  const pathText = rvcDir || 'Nenhuma pasta selecionada';
  el.rvcDirDisplay.textContent = pathText;
  el.rvcDirDrawerDisplay.textContent = pathText;

  // Nav dot & Bottom Dock button
  el.navVoiceDot.className = `nav-dot ${isLive ? 'dot-on' : connected ? 'dot-ready' : 'dot-off'}`;
  el.btnDockRvc.className = `dock-toggle ${isLive ? 'on' : 'off'}`;
  el.dockRvcLabel.textContent = isLive ? '✨ VOZ IA: ON' : starting ? '✨ VOZ IA: INICIANDO...' : '✨ VOZ IA: OFF';

  // Hero card
  const defaultHeroSub =
    'Transforme sua voz ao vivo usando sua GPU (CUDA / DirectML) ou CPU. Ao ativar, seu microfone normal é silenciado automaticamente para nunca duplicar voz nas calls e jogos.';
  el.rvcHeroCard.classList.toggle('voice-live', isLive);
  if (isLive) {
    el.rvcEngineBadge.className = 'state-badge state-ok';
    el.rvcEngineBadge.textContent = 'VOZ ATIVA AO VIVO';
    el.btnRvcMasterToggle.disabled = false;
    el.btnRvcMasterToggle.className = 'btn btn-voice-big on';
    el.btnRvcMasterToggle.textContent = '■ DESATIVAR VOZ IA';
    el.rvcHeroSub.textContent = defaultHeroSub;
  } else if (connected) {
    el.rvcEngineBadge.className = 'state-badge state-cyan';
    el.rvcEngineBadge.textContent = 'MOTOR PRONTO';
    el.btnRvcMasterToggle.disabled = false;
    el.btnRvcMasterToggle.className = 'btn btn-voice-big off';
    el.btnRvcMasterToggle.textContent = '▶ ATIVAR VOZ IA';
    el.rvcHeroSub.textContent = defaultHeroSub;
  } else if (starting) {
    el.rvcEngineBadge.className = 'state-badge state-warn';
    el.rvcEngineBadge.textContent = 'INICIANDO MOTOR...';
    el.btnRvcMasterToggle.disabled = true;
    el.btnRvcMasterToggle.className = 'btn btn-voice-big off';
    el.btnRvcMasterToggle.textContent = 'Carregando IA...';
    if (state.rvc.lastLog) {
      el.rvcHeroSub.textContent = `Carregando motor em segundo plano: ${state.rvc.lastLog}`;
    }
  } else {
    el.rvcEngineBadge.className = 'state-badge state-neutral';
    el.rvcEngineBadge.textContent = 'MOTOR DESLIGADO';
    el.btnRvcMasterToggle.disabled = !hasExecutable;
    el.btnRvcMasterToggle.className = 'btn btn-voice-big off';
    el.btnRvcMasterToggle.textContent = hasExecutable ? '⚡ INICIAR E ATIVAR' : 'Configure a Pasta Abaixo';
    if (state.rvc.lastError) {
      el.rvcHeroSub.textContent = `Aviso: ${state.rvc.lastError}`;
    } else {
      el.rvcHeroSub.textContent = defaultHeroSub;
    }
  }

  // Toggle offline setup vs active workspace
  el.rvcOfflineCard.classList.toggle('hidden', connected);
  el.rvcActiveWorkspace.classList.toggle('hidden', !connected);
  if (el.btnRvcDownloadOfficial) {
    el.btnRvcDownloadOfficial.classList.toggle('hidden', hasExecutable);
  }
  if (el.btnRvcPickFolder) {
    el.btnRvcPickFolder.textContent = hasExecutable
      ? '📁 Trocar Pasta do Motor RVC'
      : '📁 2. Escolher Pasta Extraída';
  }
  el.btnRvcStartEngine.disabled = starting || !hasExecutable;
  el.btnRvcStartEngine.textContent = starting
    ? 'Iniciando motor IA...'
    : hasExecutable
      ? '⚡ Iniciar Motor em Segundo Plano'
      : '⚡ 3. Iniciar Motor (selecione a pasta acima)';

  const tail = Array.isArray(state.rvc.logTail) ? state.rvc.logTail : [];
  if (!connected && tail.length > 0) {
    el.rvcLogBox.textContent = tail.join('\n');
    el.rvcLogBox.classList.remove('hidden');
  } else {
    el.rvcLogBox.classList.add('hidden');
  }

  if (!connected || !info) return;

  // GPU Badge & Dynamic GPU/CPU Selector
  const activeGpu = info.gpus.find((g) => g.id === info.gpu);
  el.rvcGpuLabel.textContent = info.gpu < 0
    ? 'CPU'
    : activeGpu
      ? activeGpu.name.replace(/NVIDIA GeForce /i, '').replace(/AMD Radeon /i, '').slice(0, 24)
      : 'GPU';

  if (el.selectRvcGpu) {
    const gpuSig = info.gpus.map((g) => `${g.id}:${g.name}`).join('|');
    if (el.selectRvcGpu.dataset.sig !== gpuSig) {
      el.selectRvcGpu.innerHTML = '';
      for (const g of info.gpus) {
        const opt = document.createElement('option');
        opt.value = String(g.id);
        const vramGb = g.memory ? ` (${(g.memory / (1024 ** 3)).toFixed(0)} GB)` : '';
        opt.textContent = `GPU ${g.id} — ${g.name}${vramGb}`;
        el.selectRvcGpu.appendChild(opt);
      }
      const cpuOpt = document.createElement('option');
      cpuOpt.value = '-1';
      cpuOpt.textContent = 'CPU (Sem GPU dedicada)';
      el.selectRvcGpu.appendChild(cpuOpt);
      el.selectRvcGpu.dataset.sig = gpuSig;
    }
    el.selectRvcGpu.value = String(info.gpu ?? (info.gpus[0]?.id ?? -1));
  }

  // Pitch slider (RVC) vs Speaker/Pitch selector (Beatrice-JVS)
  const isBeatrice = info.activeVoiceChangerType === 'Beatrice' || info.supportsPitchSlider === false;
  el.rvcPitchBlock?.classList.toggle('hidden', isBeatrice);
  el.rvcBeatriceBlock?.classList.toggle('hidden', !isBeatrice);

  if (isBeatrice && el.selectBeatriceSpeaker) {
    const dstId = Number(info.dstId ?? 0);
    const baseIdx = Math.floor(dstId / 5);
    const offset = dstId % 5;
    const speakers = info.activeSpeakers || {};
    const curLabel = (speakers[String(dstId)] || `jvs${String(baseIdx + 1).padStart(3, '0')}`).replace(/^\[[^\]]+\]\s*/, '');
    if (el.rvcBeatriceVal) el.rvcBeatriceVal.textContent = curLabel;

    if (el.selectBeatriceSpeaker.options.length === 0) {
      for (let i = 0; i < 100; i++) {
        const opt = document.createElement('option');
        opt.value = String(i);
        const rawLabel = (speakers[String(i * 5)] || `jvs${String(i + 1).padStart(3, '0')}`).replace(/^\[[^\]]+\]\s*/, '');
        opt.textContent = rawLabel;
        el.selectBeatriceSpeaker.appendChild(opt);
      }
    }
    el.selectBeatriceSpeaker.value = String(Math.min(99, Math.max(0, baseIdx)));
    for (const chip of el.beatricePitchChips.querySelectorAll('.beatrice-pitch-chip')) {
      chip.classList.toggle('active', Number(chip.dataset.offset) === offset);
    }
  } else {
    el.rangeRvcTune.value = String(info.tran ?? 10);
    el.rvcTuneVal.textContent = `${info.tran > 0 ? '+' : ''}${info.tran}`;
  }

  // Quality presets highlight
  for (const card of el.rvcQualityPresets.querySelectorAll('.preset-card')) {
    const cardF0 = card.dataset.f0;
    const matchF0 = cardF0 === info.f0Detector || (cardF0 === 'rmvpe_onnx' && info.f0Detector === 'rmvpe');
    const matchChunk = Number(card.dataset.chunk) === info.serverReadChunkSize;
    card.classList.toggle('active', matchF0 && matchChunk);
  }

  // Self-monitor switch (only ON when engine is live AND monitor device is active)
  const monOn = Boolean(info.running && info.serverMonitorDeviceId >= 0);
  el.btnRvcMonitorToggle.className = `switch-btn ${monOn ? 'on' : 'off'}`;
  el.btnRvcMonitorToggle.setAttribute('aria-pressed', String(monOn));
  el.btnRvcMonitorToggle.querySelector('.switch-text').textContent = monOn ? 'ON' : 'OFF';

  // Sync Noise Gate & RVC Gain sliders (without interrupting active drag)
  if (el.rangeRvcGate && document.activeElement !== el.rangeRvcGate) {
    const gatePos = thresholdToGateSlider(info.silentThreshold);
    el.rangeRvcGate.value = String(gatePos);
    updateGateBadge(gatePos);
  }
  if (el.rangeRvcInGain && document.activeElement !== el.rangeRvcInGain) {
    const inG = Number(info.serverInputAudioGain ?? 1);
    el.rangeRvcInGain.value = String(inG);
    if (el.valRvcInGain) el.valRvcInGain.textContent = `${Math.round(inG * 100)}%`;
  }
  if (el.rangeRvcOutGain && document.activeElement !== el.rangeRvcOutGain) {
    const outG = Number(info.serverOutputAudioGain ?? 1);
    el.rangeRvcOutGain.value = String(outG);
    if (el.valRvcOutGain) el.valRvcOutGain.textContent = `${Math.round(outG * 100)}%`;
  }

  // Populate Voice Models Grid
  el.rvcModelsGrid.innerHTML = '';
  if (info.slots.length === 0) {
    el.rvcModelsGrid.innerHTML = '<p class="panel-sub">Nenhum modelo .pth carregado ainda. Clique em "+ Adicionar Modelo (.pth)".</p>';
  } else {
    for (const slot of info.slots) {
      const card = document.createElement('div');
      card.setAttribute('role', 'button');
      card.tabIndex = 0;
      const rawSlotStr = String(slot.slotIndex ?? '');
      const isSelected = rawSlotStr === String(info.modelSlotIndex);
      const isNumericSlot = /^\d+$/.test(rawSlotStr);
      const safeSlotValue = isNumericSlot ? Number(rawSlotStr) : rawSlotStr;
      card.className = `model-card ${isSelected ? 'active' : ''}`;
      const icon = slot.voiceChangerType === 'Beatrice' ? '🗣️' : /\.onnx$/i.test(slot.modelFile || '') ? '⚡' : '🎙️';
      const displayName = slot.name || slot.modelFile.replace(/\.pth$/i, '');
      card.innerHTML = `
        <div class="model-card-top">
          <span class="state-badge ${isSelected ? 'state-ok' : 'state-neutral'}">${isSelected ? 'ATIVA' : `Slot ${escapeHtml(rawSlotStr)}`}</span>
          <span class="model-card-actions">
            ${isNumericSlot ? '<button type="button" class="btn-icon model-manage-btn" title="Renomear ou excluir modelo" aria-label="Gerenciar modelo">⚙</button>' : ''}
            <span>${icon}</span>
          </span>
        </div>
        <div class="model-name">${escapeHtml(displayName)}</div>
        <div class="model-sub">${escapeHtml(slot.voiceChangerType || 'RVC')}</div>
      `;
      card.addEventListener('click', (e) => {
        if (e.target.closest('.model-manage-btn')) {
          e.stopPropagation();
          openRvcModelModal(slot);
          return;
        }
        selectRvcModelSlot(safeSlotValue, displayName);
      });
      el.rvcModelsGrid.appendChild(card);
    }
  }

  // Populate RVC Audio Devices while RESPECTING user's saved/selected choices across 5s polls!
  const hasDev = (list, id) => Number.isInteger(id) && id >= 0 && list.some((d) => d.index === id);
  const savedIn = Number(state.prefs.rvcInputId);
  const savedOut = Number(state.prefs.rvcOutputId);
  const savedMon = Number(state.prefs.rvcMonitorId);

  const bestIn = hasDev(info.inputDevices, savedIn)
    ? savedIn
    : hasDev(info.inputDevices, info.serverInputDeviceId)
      ? info.serverInputDeviceId
      : findBestMicIndex(info.inputDevices);

  const bestOut = hasDev(info.outputDevices, savedOut)
    ? savedOut
    : hasDev(info.outputDevices, info.serverOutputDeviceId)
      ? info.serverOutputDeviceId
      : findBestCableIndex(info.outputDevices);

  const bestMon = info.running && hasDev(info.outputDevices, info.serverMonitorDeviceId)
    ? info.serverMonitorDeviceId
    : hasDev(info.outputDevices, savedMon)
      ? savedMon
      : hasDev(info.outputDevices, info.serverMonitorDeviceId)
        ? info.serverMonitorDeviceId
        : findBestHeadphoneIndex(info.outputDevices);

  populateRvcDeviceSelect(el.selectRvcInput, info.inputDevices, bestIn, 'Selecione seu Microfone');
  populateRvcDeviceSelect(el.selectRvcOutput, info.outputDevices, bestOut, 'Selecione o Cabo Virtual');
  populateRvcDeviceSelect(el.selectRvcMonitorDevice, info.outputDevices, bestMon, 'Selecione seu Fone');
}

function populateRvcDeviceSelect(selectEl, devices, currentId, placeholder) {
  const sig = devices.map((d) => `${d.index}:${d.name}`).join('|');
  if (selectEl.dataset.sig !== sig) {
    const prevVal = selectEl.value;
    selectEl.innerHTML = '';
    const ph = document.createElement('option');
    ph.value = '-1';
    ph.textContent = placeholder;
    selectEl.appendChild(ph);
    for (const d of devices) {
      const opt = document.createElement('option');
      opt.value = String(d.index);
      const isCable = /cabo virtual|cable in|cable input|voicemeeter/i.test(d.name);
      opt.textContent = `${isCable ? '★ ' : ''}${d.name}`;
      selectEl.appendChild(opt);
    }
    selectEl.dataset.sig = sig;
    if (prevVal && devices.some((d) => String(d.index) === prevVal)) {
      selectEl.value = prevVal;
    }
  }
  // Never snap a dropdown back while the user is actively interacting with it
  if (document.activeElement === selectEl) return;
  if (currentId !== undefined && currentId >= 0 && devices.some((d) => d.index === currentId)) {
    selectEl.value = String(currentId);
  }
}

function isMonitorHdmiLabel(name) {
  return /nvidia high definition|amd high definition|ultrawide|odyssey|hdmi|displayport|monitor/i.test(name || '');
}

function findBestCableIndex(devices) {
  const cable = devices.find((d) => /cabo virtual|cable in|cable input|voicemeeter/i.test(d.name));
  return cable ? cable.index : -1;
}

function findBestHeadphoneIndex(devices) {
  const notCable = (d) => !/cabo virtual|cable in|cable input|voicemeeter/i.test(d.name);
  // Strongly prefer headphones/headsets first, then USB/Realtek speakers, never HDMI monitors
  const explicitPhones = devices.find((d) => notCable(d) && !isMonitorHdmiLabel(d.name) && /fone|headphone|headset/i.test(d.name));
  if (explicitPhones) return explicitPhones.index;
  const usbSpeakers = devices.find((d) => notCable(d) && !isMonitorHdmiLabel(d.name) && /usb|alto-falantes|realtek/i.test(d.name));
  if (usbSpeakers) return usbSpeakers.index;
  const nonHdmi = devices.find((d) => notCable(d) && !isMonitorHdmiLabel(d.name));
  if (nonHdmi) return nonHdmi.index;
  const fallback = devices.find(notCable);
  return fallback ? fallback.index : -1;
}

function findBestMicIndex(devices) {
  const notCable = (d) => !/cabo virtual|cable in|cable input|cable output|voicemeeter/i.test(d.name);
  const usbMic = devices.find((d) => notCable(d) && /usb|microfone|mic|headset|realtek/i.test(d.name));
  if (usbMic) return usbMic.index;
  const fallback = devices.find(notCable);
  return fallback ? fallback.index : -1;
}

function gateSliderToThreshold(val) {
  const n = Math.max(0, Math.min(100, Number(val) || 0));
  if (n <= 0) return 0.00001;
  return Number((0.0001 * Math.pow(500, n / 100)).toFixed(5));
}

function thresholdToGateSlider(thr) {
  const t = Number(thr) || 0.00001;
  if (t <= 0.00005) return 0;
  const raw = (Math.log(Math.max(0.0001, t) / 0.0001) / Math.log(500)) * 100;
  return Math.max(0, Math.min(100, Math.round(raw)));
}

function updateGateBadge(sliderVal) {
  if (!el.rvcGateVal) return;
  const n = Number(sliderVal) || 0;
  let label = 'Desligado';
  if (n > 0 && n <= 25) label = `Suave (${n}%)`;
  else if (n <= 55) label = `Médio (${n}%)`;
  else if (n <= 80) label = `Forte (${n}%)`;
  else if (n > 80) label = `Máximo (${n}%)`;
  el.rvcGateVal.textContent = label;
  el.rvcGateVal.className = `state-badge ${n > 0 ? 'state-cyan' : 'state-neutral'}`;
}

function openRvcModelModal(slot) {
  if (!el.rvcModelModal) return;
  el.rvcEditModelSlot.value = String(slot.slotIndex);
  el.rvcEditModelName.value = slot.name || slot.modelFile.replace(/\.pth$/i, '');
  el.rvcModelModal.classList.remove('hidden');
  setTimeout(() => el.rvcEditModelName?.focus(), 30);
}

function closeRvcModelModal() {
  el.rvcModelModal?.classList.add('hidden');
}

function getCurrentRvcAudioTuning() {
  const gateVal = el.rangeRvcGate ? Number(el.rangeRvcGate.value) : Number(state.prefs.rvcGate ?? 0);
  const inGain = el.rangeRvcInGain ? Number(el.rangeRvcInGain.value) : Number(state.prefs.rvcInGain ?? 1);
  const outGain = el.rangeRvcOutGain ? Number(el.rangeRvcOutGain.value) : Number(state.prefs.rvcOutGain ?? 1);
  return {
    silentThreshold: gateSliderToThreshold(gateVal),
    serverInputAudioGain: Number.isFinite(inGain) ? inGain : 1,
    serverOutputAudioGain: Number.isFinite(outGain) ? outGain : 1,
    serverMonitorAudioGain: Number.isFinite(outGain) ? outGain : 1
  };
}

async function applyRvcSettings(patch, toastMsg = '') {
  const res = await fetch('/api/rvc/settings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch)
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Erro ao comunicar com o motor RVC.');
  if (data.info) {
    state.rvc.info = data.info;
    state.rvc.connected = true;
    renderRvcUI();
  }
  if (toastMsg) showToast(toastMsg);
}

async function selectRvcModelSlot(slotIndex, name) {
  try {
    await applyRvcSettings({ modelSlotIndex: slotIndex }, `Voz alterada para: ${name || `Slot ${slotIndex}`}`);
  } catch (err) {
    showToast(err.message);
  }
}

async function toggleRvcVoiceLive() {
  if (rvcActionBusy) return;
  rvcActionBusy = true;
  try {
    // If engine isn't running yet, start it first!
    if (!state.rvc.connected) {
      if (!state.rvc.hasExecutable) {
        switchView('voice');
        showToast('Selecione primeiro a pasta do motor RVC (MMVCServerSIO.exe).');
        return;
      }
      await startRvcEngine();
      if (!state.rvc.connected) return;
    }

    const currentlyLive = Boolean(state.rvc.info?.running);
    const nextLive = !currentlyLive;

    if (nextLive) {
      // Automatically turn OFF VoxPad raw mic passthrough so voices NEVER duplicate in Discord/Valorant!
      if (state.micEnabled) {
        await toggleMicPassthrough(false, { silent: true });
      }

      const info = state.rvc.info;
      const chosenIn = Number(el.selectRvcInput.value);
      const chosenOut = Number(el.selectRvcOutput.value);
      const inId = chosenIn >= 0 ? chosenIn : findBestMicIndex(info.inputDevices);
      const outId = chosenOut >= 0 ? chosenOut : findBestCableIndex(info.outputDevices);

      const tuning = getCurrentRvcAudioTuning();
      const patch = {
        enableServerAudio: 1,
        passThrough: false,
        ...tuning,
        serverAudioStated: 1
      };
      if ((info.modelSlotIndex ?? -1) < 0 && Array.isArray(info.slots) && info.slots.length > 0) {
        const preferred = info.slots.find((s) => /\.pth$/i.test(s.modelFile || '')) || info.slots[0];
        patch.modelSlotIndex = preferred.slotIndex;
      }
      if (inId >= 0) patch.serverInputDeviceId = inId;
      if (outId >= 0) patch.serverOutputDeviceId = outId;

      await applyRvcSettings(patch, '✨ Voz IA ATIVADA (Mic normal silenciado automaticamente)!');
    } else {
      await applyRvcSettings({ serverMonitorDeviceId: -1, serverAudioStated: 0 }, 'Voz IA desativada.');
    }
  } catch (err) {
    showToast(err.message);
  } finally {
    rvcActionBusy = false;
  }
}

async function pickRvcFolder() {
  try {
    let payload = {};
    if (!state.canPickFolder) {
      const typed = window.prompt('Cole o caminho da pasta onde está o MMVCServerSIO.exe (ex.: C:\\VoiceChanger):', state.rvc.rvcDir || 'C:\\VoiceChanger');
      if (!typed) return;
      payload = { path: typed };
    }
    const res = await fetch('/api/rvc/pick-folder', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Pasta inválida.');
    if (data.cancelled) return;
    state.rvc = data.status;
    renderRvcUI();
    showToast(`Pasta do motor RVC salva: ${data.rvcDir}`);
  } catch (err) {
    showToast(err.message);
  }
}

async function startRvcEngine() {
  if (!state.rvc.hasExecutable) {
    showToast('Baixe o W-Okada e escolha primeiro a pasta onde está o MMVCServerSIO.exe.');
    return;
  }
  state.rvc.starting = true;
  renderRvcUI();
  showToast('Iniciando motor de Voz IA em segundo plano (aguarde ~10s)...');
  try {
    const res = await fetch('/api/rvc/engine/start', { method: 'POST' });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Falha ao iniciar motor RVC.');
    state.rvc = data;
    renderRvcUI();
    if (data.connected) {
      showToast('Motor RVC conectado! Clique em ATIVAR VOZ IA.');
    } else {
      showToast('Motor ainda carregando modelos. Aguarde mais alguns segundos...');
    }
  } catch (err) {
    state.rvc.starting = false;
    renderRvcUI();
    showToast(err.message);
  }
}

// ======================================================
// SPATIAL 8D & VISUAL LOOP
// ======================================================
function setSpatialMode(mode, { announce = false } = {}) {
  const isOverride = mode !== 'normal';
  engine.setSpatialConfig({ mode, override: isOverride });

  for (const btn of el.spatialModeButtons.querySelectorAll('.mode-btn')) {
    btn.classList.toggle('active', btn.dataset.mode === mode);
  }

  if (isOverride) {
    el.spatialStatusPill.className = 'state-badge state-cyan';
    el.spatialStatusPill.textContent = SPATIAL_LABELS[mode] || mode;
  } else {
    el.spatialStatusPill.className = 'state-badge state-neutral';
    el.spatialStatusPill.textContent = 'PADRÃO';
  }
  el.spatialStatusDesc.textContent = SPATIAL_DESCRIPTIONS[mode] || '';
  if (announce) showToast(isOverride ? `8D ${SPATIAL_LABELS[mode]} ativado!` : 'Modo 8D global desativado.');
}

const radar = new SpatialRadar(el.spatialRadar, {
  onManualMove: (pos) => {
    setSpatialMode('manual');
    engine.setSpatialConfig({ manualPos: pos, override: true });
  }
});

function startVisualLoop() {
  const frame = () => {
    const levels = engine.getLevels();
    el.meterMic.style.width = `${Math.round(levels.mic * 100)}%`;
    el.meterLeft.style.width = `${Math.round(levels.left * 100)}%`;
    el.meterRight.style.width = `${Math.round(levels.right * 100)}%`;
    if (el.settingsDrawer.classList.contains('open')) {
      radar.render(engine.currentVisualPos, engine.activeVoices.size > 0);
    }

    const progressMap = engine.getActivePadProgress();
    for (const card of el.padGrid.querySelectorAll('.pad-card[data-pad-id]')) {
      const id = card.dataset.padId;
      const pct = progressMap.get(id);
      const isPlaying = pct !== undefined;
      card.classList.toggle('playing', isPlaying);
      const pill = card.querySelector('.pad-play-pill');
      const bar = card.querySelector('.pad-progress');
      if (pill) pill.textContent = isPlaying ? '■ TOCANDO' : '▶ TOCAR';
      if (bar) bar.style.width = isPlaying ? `${Math.round(pct * 100)}%` : '0%';
    }

    const testActive = progressMap.has('__spatial-test__');
    el.btnTestSpatial.classList.toggle('btn-playing', testActive);
    el.btnTestSpatial.textContent = testActive ? '■ Parar Teste 8D' : '🔊 Testar Efeito 8D no Fone';

    const count = engine.activeVoices.size;
    if (el.btnStopAll) {
      el.btnStopAll.classList.toggle('hidden', count === 0);
      el.btnStopAll.classList.toggle('has-active', count > 0);
      el.btnStopAll.textContent = count > 1 ? `■ Parar Tudo (${count})` : '■ Parar';
    }

    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

// Audio Activation & Device Enumeration
async function ensureAudioReady({ silent = false } = {}) {
  const running = await engine.init();
  syncAudioEngineUI();
  engine.setVolumes({
    virtualSound: Number(el.rangeVirtualVol.value),
    monitorSound: Number(el.rangeMonitorVol.value),
    micGain: Number(el.rangeMicGain.value)
  });
  engine.setMonitorMuted(!state.monitorEnabled);
  await engine.setVirtualMicSink(el.selectVirtualOut.value);
  await engine.setMonitorSink(el.selectMonitorOut.value);
  if (running && !silent) showToast('Motor de áudio 48kHz ativado!');
  return running;
}

function dedupeBrowserDevices(devices) {
  const seen = new Set();
  const clean = [];
  for (const d of devices) {
    if (d.deviceId === 'communications') continue;
    const rawLabel = (d.label || '').trim();
    const stripped = rawLabel.replace(/^(Padrão|Default|Comunicações|Communications)\s*-\s*/i, '');
    if (d.deviceId === 'default' && devices.some((o) => o.deviceId !== 'default' && o.label === stripped)) {
      continue;
    }
    const key = (stripped || d.deviceId).toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    clean.push({ deviceId: d.deviceId, label: stripped || rawLabel || `Dispositivo (${d.deviceId.slice(0, 6)})` });
  }
  return clean;
}

async function refreshDevices() {
  const raw = await engine.listDevices();
  const inputs = dedupeBrowserDevices(raw.inputs);
  const outputs = dedupeBrowserDevices(raw.outputs);

  // Exclude virtual cable capture devices (e.g. CABLE Output) from Mic Input so turning on
  // Microfone Normal never creates an infinite CABLE Output -> CABLE Input feedback loop!
  const physicalInputs = inputs.filter((d) => !isVirtualCableLabel(d.label));
  const micInputs = physicalInputs.length > 0 ? physicalInputs : inputs;

  el.selectMicInput.innerHTML = '';
  for (const d of micInputs) {
    const opt = document.createElement('option');
    opt.value = d.deviceId;
    opt.textContent = d.label;
    el.selectMicInput.appendChild(opt);
  }
  const savedMic = state.prefs.micInputId;
  if (savedMic && micInputs.some((d) => d.deviceId === savedMic)) {
    el.selectMicInput.value = savedMic;
  } else if (micInputs.length > 0) {
    const preferredMic = micInputs.find((d) => /usb|microfone|mic|headset|realtek/i.test(d.label)) || micInputs[0];
    el.selectMicInput.value = preferredMic.deviceId;
    if (savedMic && savedMic !== preferredMic.deviceId) {
      savePrefs({ micInputId: preferredMic.deviceId });
    }
  }

  el.selectVirtualOut.innerHTML = '';
  const noneOpt = document.createElement('option');
  noneOpt.value = '';
  noneOpt.textContent = '— Nenhum cabo virtual selecionado —';
  el.selectVirtualOut.appendChild(noneOpt);

  // VB-Cable exposes both "CABLE In 16ch" and "CABLE Input" for the same virtual cable pin;
  // Windows locks out one if another app opens the other. Always unify on "CABLE Input" (2ch)
  // so VoxPad Soundpad and RVC AI Voice share the exact same endpoint simultaneously!
  const hasStandardCableInput = outputs.some((d) => /cable input/i.test(d.label) && !/16ch/i.test(d.label));
  const virtualOutputs = hasStandardCableInput
    ? outputs.filter((d) => !/cable in 16ch/i.test(d.label))
    : outputs;

  let autoVirtualId = '';
  for (const d of virtualOutputs) {
    const opt = document.createElement('option');
    opt.value = d.deviceId;
    const isVirtual = isVirtualCableLabel(d.label);
    opt.textContent = `${isVirtual ? '★ ' : ''}${d.label}`;
    el.selectVirtualOut.appendChild(opt);
    if (/cable input/i.test(d.label) && !/16ch/i.test(d.label)) {
      autoVirtualId = d.deviceId;
    } else if (isVirtual && !autoVirtualId) {
      autoVirtualId = d.deviceId;
    }
  }

  const savedVirtual = state.prefs.virtualOutId;
  const resolvedVirtual = virtualOutputs.some((d) => d.deviceId === savedVirtual) ? savedVirtual : autoVirtualId || '';
  el.selectVirtualOut.value = resolvedVirtual;
  if (savedVirtual && savedVirtual !== resolvedVirtual && resolvedVirtual) {
    savePrefs({ virtualOutId: resolvedVirtual });
  }

  el.selectMonitorOut.innerHTML = '';
  const defOpt = document.createElement('option');
  defOpt.value = '';
  defOpt.textContent = 'Fone Padrão do Windows';
  el.selectMonitorOut.appendChild(defOpt);
  for (const d of outputs) {
    if (isVirtualCableLabel(d.label)) continue;
    const opt = document.createElement('option');
    opt.value = d.deviceId;
    opt.textContent = d.label;
    el.selectMonitorOut.appendChild(opt);
  }
  if (state.prefs.monitorOutId && outputs.some((d) => d.deviceId === state.prefs.monitorOutId)) {
    el.selectMonitorOut.value = state.prefs.monitorOutId;
  }

  if (el.selectTtsTestOut) {
    el.selectTtsTestOut.innerHTML = '';
    const ttsDef = document.createElement('option');
    ttsDef.value = '';
    ttsDef.textContent = 'Fone Padrão do Windows';
    el.selectTtsTestOut.appendChild(ttsDef);
    for (const d of outputs) {
      if (isVirtualCableLabel(d.label)) continue;
      const opt = document.createElement('option');
      opt.value = d.deviceId;
      opt.textContent = d.label;
      el.selectTtsTestOut.appendChild(opt);
    }
    const savedTtsTest = state.prefs.ttsTestOutId ?? state.prefs.monitorOutId ?? '';
    if (savedTtsTest && outputs.some((d) => d.deviceId === savedTtsTest)) {
      el.selectTtsTestOut.value = savedTtsTest;
    }
  }

  syncVirtualCableUI();

  if (engine.initialized) {
    await engine.setVirtualMicSink(el.selectVirtualOut.value);
    await engine.setMonitorSink(el.selectMonitorOut.value);
  }
}

async function toggleMicPassthrough(nextState = !state.micEnabled, { silent = false } = {}) {
  try {
    // If enabling normal mic while AI Voice is active, turn OFF AI Voice automatically to prevent duplicate voice!
    if (nextState && state.rvc.connected && state.rvc.info?.running) {
      await applyRvcSettings({ serverAudioStated: 0 }).catch(() => {});
    }
    await ensureAudioReady({ silent: true });
    await engine.setMicPassthrough(nextState, el.selectMicInput.value);
    state.micEnabled = nextState;
    syncMicUI();
    if (!silent) {
      showToast(nextState ? 'Microfone normal LIGADO na saída virtual.' : 'Microfone normal DESLIGADO.');
    }
  } catch (err) {
    state.micEnabled = false;
    syncMicUI();
    showToast(`Erro no microfone: ${err.message}`);
  }
}

async function toggleMicSelfMonitor(nextState = !state.micSelfMonitor) {
  try {
    await ensureAudioReady({ silent: true });
    await engine.setMicMonitor(nextState, el.selectMicInput.value);
    state.micSelfMonitor = nextState;
    syncMicUI();
    showToast(nextState ? 'Retorno da sua voz LIGADO no fone.' : 'Retorno da sua voz DESLIGADO.');
  } catch (err) {
    state.micSelfMonitor = false;
    syncMicUI();
    showToast(`Erro ao ouvir microfone: ${err.message}`);
  }
}

function toggleMonitor(nextState = !state.monitorEnabled) {
  state.monitorEnabled = nextState;
  engine.setMonitorMuted(!nextState);
  syncMonitorUI();
  showToast(nextState ? '🔊 Ouvir efeitos no fone LIGADO.' : '🔇 Ouvir efeitos no fone DESLIGADO (continua saindo na call).');
}

// ======================================================
// SOUNDPAD DECK & UPLOAD
// ======================================================
async function loadLibrary() {
  const res = await fetch('/api/sounds');
  const data = await res.json();
  state.pads = data.pads || [];
  state.categories = Array.isArray(data.categories) ? data.categories : [];
  if (data.settings) {
    state.serverSettings = data.settings;
    syncServerSettingsUI(data.settings);
  }
  renderCategories();
  renderPads();
}

function syncSwitchBtn(btn, isOn) {
  if (!btn) return;
  btn.className = `switch-btn ${isOn ? 'on' : 'off'}`;
  btn.setAttribute('aria-pressed', String(Boolean(isOn)));
  const txt = btn.querySelector('.switch-text');
  if (txt) txt.textContent = isOn ? 'ON' : 'OFF';
}

function syncServerSettingsUI(s = {}) {
  if (el.hotkeyStopAll) el.hotkeyStopAll.value = s.stopAllHotkey ?? 'Ctrl+Alt+Numpad0';
  if (el.hotkeyToggleVoice) el.hotkeyToggleVoice.value = s.toggleVoiceHotkey || '';
  if (el.hotkeyToggleMic) el.hotkeyToggleMic.value = s.toggleMicHotkey || '';
  syncSwitchBtn(el.btnSysStartMinimized, Boolean(s.startMinimized));
  syncSwitchBtn(el.btnSysMinimizeOnClose, s.minimizeToTrayOnClose !== false);
}

async function loadSystemInfo() {
  try {
    const info = await fetch('/api/system/info').then((r) => r.json());
    if (el.btnSysOpenAtLogin) {
      el.btnSysOpenAtLogin.disabled = !info.canAutostart;
      syncSwitchBtn(el.btnSysOpenAtLogin, Boolean(info.openAtLogin));
    }
    if (info.settings) {
      state.serverSettings = info.settings;
      syncServerSettingsUI(info.settings);
    }
  } catch {}
}

async function saveServerSettings(patch, toastMsg = '') {
  const res = await fetch('/api/settings', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch)
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Falha ao salvar configuração.');
  if (data.settings) {
    state.serverSettings = data.settings;
    syncServerSettingsUI(data.settings);
  }
  if (data.hotkeys) syncHotkeysUI(data.hotkeys);
  if (toastMsg) showToast(toastMsg);
}

function keyEventToCombo(e) {
  const ignoredCodes = new Set([
    'ControlLeft', 'ControlRight', 'AltLeft', 'AltRight',
    'ShiftLeft', 'ShiftRight', 'MetaLeft', 'MetaRight',
    'CapsLock', 'Tab', 'ContextMenu', 'Unidentified', ''
  ]);
  if (ignoredCodes.has(e.code)) return null;

  let mainKey = '';
  if (/^Numpad([0-9])$/.test(e.code)) mainKey = e.code;
  else if (/^F([1-9]|1[0-2])$/.test(e.code)) mainKey = e.code;
  else if (/^Digit([0-9])$/.test(e.code)) mainKey = e.code.slice(5);
  else if (/^Key([A-Z])$/.test(e.code)) mainKey = e.code.slice(3);
  else if (['Space', 'Insert', 'Delete', 'Home', 'End', 'PageUp', 'PageDown'].includes(e.code)) mainKey = e.code;
  else if (e.code.startsWith('Arrow')) mainKey = e.code.slice(5);
  else return null;

  const parts = [];
  if (e.ctrlKey) parts.push('Ctrl');
  if (e.altKey) parts.push('Alt');
  if (e.shiftKey) parts.push('Shift');

  // Require a modifier for letter/digit/Space keys so normal typing isn't hijacked globally
  const needsModifier = !/^F([1-9]|1[0-2])$/.test(mainKey) && !/^Numpad/.test(mainKey) && !['Insert', 'Home', 'End', 'PageUp', 'PageDown'].includes(mainKey);
  if (needsModifier && parts.length === 0) {
    return { error: 'Use Ctrl, Alt ou Shift com essa tecla (ou use F1..F12 / Numpad).' };
  }

  parts.push(mainKey);
  return { combo: parts.join('+') };
}

function attachHotkeyRecorder(inputEl, clearBtnEl, onChange) {
  if (!inputEl) return;
  const origPlaceholder = inputEl.placeholder;

  inputEl.addEventListener('focus', () => {
    inputEl.classList.add('recording');
    inputEl.placeholder = 'Pressione a combinação agora...';
  });

  inputEl.addEventListener('blur', () => {
    inputEl.classList.remove('recording');
    inputEl.placeholder = origPlaceholder;
  });

  inputEl.addEventListener('keydown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.code === 'Escape') {
      inputEl.blur();
      return;
    }
    if (e.code === 'Backspace') {
      inputEl.value = '';
      inputEl.blur();
      onChange?.('');
      return;
    }
    const parsed = keyEventToCombo(e);
    if (!parsed) return;
    if (parsed.error) {
      showToast(parsed.error);
      return;
    }
    inputEl.value = parsed.combo;
    inputEl.blur();
    onChange?.(parsed.combo);
  });

  clearBtnEl?.addEventListener('click', () => {
    inputEl.value = '';
    onChange?.('');
  });
}

function getAllCategories() {
  const seen = new Set();
  const list = [];
  const pushUnique = (raw) => {
    const clean = String(raw || '').trim();
    if (!clean || clean.toLowerCase() === 'todos') return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    list.push(clean);
  };
  for (const p of state.pads) pushUnique(p.category || 'Custom');
  for (const c of state.categories) pushUnique(c);
  return list;
}

let pendingCategorySelectTarget = null;

function populateCategorySelect(selectEl, cats, selectedValue = '') {
  if (!selectEl) return;
  const prev = selectedValue || selectEl.value;
  selectEl.innerHTML = '';
  for (const c of cats) {
    const opt = document.createElement('option');
    opt.value = c;
    opt.textContent = c;
    selectEl.appendChild(opt);
  }
  const addOpt = document.createElement('option');
  addOpt.value = '__new__';
  addOpt.textContent = '+ Criar nova categoria...';
  selectEl.appendChild(addOpt);

  if (prev && cats.includes(prev)) {
    selectEl.value = prev;
  } else if (cats.length > 0) {
    selectEl.value = cats[0];
  }
}

function syncCategorySuggestions(cats) {
  const baseDefaults = ['Custom', 'Meme', '8D Troll', 'Valorant', 'Discord', 'Música'];
  const merged = [];
  const seen = new Set();
  for (const c of [...cats, ...baseDefaults]) {
    const clean = String(c || '').trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(clean);
  }
  populateCategorySelect(el.uploadPadCategory, merged);
  populateCategorySelect(el.editPadCategory, merged);
  const ttsMerged = merged.some((c) => c.toLowerCase() === 'voz ia') ? merged : ['Voz IA', ...merged];
  populateCategorySelect(el.ttsPadCategory, ttsMerged, el.ttsPadCategory?.value || 'Voz IA');
}

function openCategoryModal(targetSelectEl = null) {
  pendingCategorySelectTarget = targetSelectEl;
  el.categoryForm.reset();
  el.categoryModal.classList.remove('hidden');
  setTimeout(() => el.newCategoryName?.focus(), 30);
}

function closeCategoryModal() {
  if (pendingCategorySelectTarget && pendingCategorySelectTarget.value === '__new__') {
    pendingCategorySelectTarget.value = pendingCategorySelectTarget.options[0]?.value || 'Custom';
  }
  pendingCategorySelectTarget = null;
  el.categoryModal.classList.add('hidden');
}

function renderCategories() {
  const userCats = getAllCategories();
  syncCategorySuggestions(userCats);
  const cats = ['Todos', ...userCats];
  if (!cats.includes(state.activeCategory)) state.activeCategory = 'Todos';

  el.categoryTabs.innerHTML = '';
  for (const cat of cats) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `tab-btn ${cat === state.activeCategory ? 'active' : ''}`;

    const labelSpan = document.createElement('span');
    labelSpan.textContent = cat;
    btn.appendChild(labelSpan);

    // Allow removing empty custom-created categories directly from the tab
    const isEmptyCustom =
      cat !== 'Todos' &&
      state.categories.some((c) => c.toLowerCase() === cat.toLowerCase()) &&
      !state.pads.some((p) => (p.category || '').toLowerCase() === cat.toLowerCase());
    if (isEmptyCustom) {
      const del = document.createElement('span');
      del.className = 'tab-cat-del';
      del.title = `Remover categoria vazia "${cat}"`;
      del.textContent = '×';
      del.addEventListener('click', async (e) => {
        e.stopPropagation();
        await fetch(`/api/sounds/categories/${encodeURIComponent(cat)}`, { method: 'DELETE' });
        if (state.activeCategory === cat) state.activeCategory = 'Todos';
        await loadLibrary();
        showToast(`Categoria "${cat}" removida.`);
      });
      btn.appendChild(del);
    }

    btn.addEventListener('click', () => {
      state.activeCategory = cat;
      renderCategories();
      renderPads();
    });
    el.categoryTabs.appendChild(btn);
  }

  const addCatBtn = document.createElement('button');
  addCatBtn.type = 'button';
  addCatBtn.className = 'tab-btn tab-btn-add';
  addCatBtn.textContent = '+ Nova Categoria';
  addCatBtn.title = 'Criar uma nova categoria para organizar seus sons';
  addCatBtn.addEventListener('click', () => openCategoryModal(null));
  el.categoryTabs.appendChild(addCatBtn);
}

function renderPads() {
  const byCat = state.activeCategory === 'Todos'
    ? state.pads
    : state.pads.filter((p) => p.category === state.activeCategory);
  const q = state.searchQuery.trim().toLowerCase();
  const filtered = q
    ? byCat.filter((p) =>
        (p.name || '').toLowerCase().includes(q) ||
        (p.category || '').toLowerCase().includes(q) ||
        (p.hotkey || '').toLowerCase().includes(q)
      )
    : byCat;

  el.padGrid.innerHTML = '';

  for (const pad of filtered) {
    const card = document.createElement('div');
    card.className = 'pad-card';
    const safeColor = typeof pad.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(pad.color) ? pad.color : '#8b5cf6';
    card.style.setProperty('--pad-color', safeColor);
    card.dataset.padId = pad.id;

    const spatialLabel = SPATIAL_LABELS[pad.spatialMode] || 'Normal';
    const isSpatial = pad.spatialMode && pad.spatialMode !== 'normal';

    card.innerHTML = `
      <div class="pad-top">
        <span class="pad-category">${escapeHtml(pad.category || 'Custom')}</span>
        <button class="btn-icon pad-edit-btn" title="Editar botão" aria-label="Editar">⚙</button>
      </div>
      <div class="pad-name">${escapeHtml(pad.name)}</div>
      <div class="pad-meta">
        <span class="pad-play-pill">▶ TOCAR</span>
        ${isSpatial ? `<span class="pad-badge spatial-active">${escapeHtml(spatialLabel)}</span>` : ''}
        ${pad.hotkey ? `<span class="pad-badge">${escapeHtml(shortHotkey(pad.hotkey))}</span>` : ''}
      </div>
      <div class="pad-progress"></div>
    `;

    card.addEventListener('click', (e) => {
      if (e.target.closest('.pad-edit-btn')) {
        openEditModal(pad);
        return;
      }
      triggerPad(pad);
    });
    el.padGrid.appendChild(card);
  }

  const addCard = document.createElement('button');
  addCard.type = 'button';
  addCard.className = 'pad-card pad-card-add';
  addCard.innerHTML = `
    <span class="pad-add-plus">+</span>
    <span class="pad-add-label">Adicionar Áudio</span>
    <span class="pad-add-sub">MP3, WAV, OGG, M4A...</span>
  `;
  addCard.addEventListener('click', () => openUploadModal());
  el.padGrid.appendChild(addCard);
}

function shortHotkey(hk) {
  return hk.replace('Ctrl+Alt+', 'C+A+').replace('Numpad', 'Num');
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function triggerPad(pad) {
  try {
    await ensureAudioReady({ silent: true });
    if (!state.allowOverlap) {
      const wasPlayingThis = engine.stopPad(pad.id);
      if (wasPlayingThis) return;
      engine.stopAll();
    }
    await engine.playUrl(pad.url, {
      volume: Number(pad.volume) || 1.0,
      spatialMode: pad.spatialMode || 'normal',
      padId: pad.id
    });
  } catch (err) {
    showToast(`Erro ao tocar: ${err.message}`);
  }
}

function resetTtsButtons() {
  if (el.btnTtsPreview) {
    el.btnTtsPreview.disabled = false;
    el.btnTtsPreview.textContent = '🎧 Ouvir Teste';
  }
  if (el.btnTtsSpeak) {
    el.btnTtsSpeak.disabled = false;
    el.btnTtsSpeak.textContent = '📢 Falar na Call';
  }
}

function stopEverything({ showFeedback = true } = {}) {
  ttsAbortController?.abort();
  const hadActive = engine.stopAll();
  resetTtsButtons();
  if (showFeedback) {
    showToast(hadActive ? '■ Todos os sons foram parados!' : 'Nenhum som tocando no momento.');
  }
}

// Audio Upload Modal + Interactive Waveform Trimmer
let pendingUploadFile = null;

const trimmer = new AudioTrimmer({
  canvas: el.trimWaveformCanvas,
  startSlider: el.trimStartSlider,
  endSlider: el.trimEndSlider,
  startLabel: el.trimStartLabel,
  endLabel: el.trimEndLabel,
  durationLabel: el.trimDurationLabel,
  playBtn: el.btnTrimPreview,
  resetBtn: el.btnTrimReset
});

function clearUploadPreview() {
  trimmer.clear();
  el.uploadPreviewWrap.classList.add('hidden');
}

async function setPendingUploadFile(file) {
  pendingUploadFile = file || null;
  clearUploadPreview();
  if (!file) {
    el.uploadFileLabel.textContent = 'Clique para escolher um arquivo (.mp3, .wav, .ogg, .m4a...) ou arraste aqui';
    el.btnSubmitUpload.disabled = true;
    return;
  }
  const sizeMb = (file.size / (1024 * 1024)).toFixed(2);
  el.uploadFileLabel.textContent = `Carregando onda de ${file.name} (${sizeMb} MB)...`;
  const cleanName = file.name.replace(/\.[^/.]+$/, '').slice(0, 48);
  if (!el.uploadPadName.value.trim() || el.uploadPadName.dataset.autoFilled === '1') {
    el.uploadPadName.value = cleanName;
    el.uploadPadName.dataset.autoFilled = '1';
  }
  el.btnSubmitUpload.disabled = false;

  try {
    el.uploadPreviewWrap.classList.remove('hidden');
    await trimmer.loadFile(file);
    el.uploadFileLabel.textContent = `Selecionado: ${file.name} (${sizeMb} MB)`;
  } catch {
    el.uploadPreviewWrap.classList.add('hidden');
    el.uploadFileLabel.textContent = `Selecionado: ${file.name} (${sizeMb} MB) — recorte indisponível para este formato`;
  }
}

function openUploadModal(preselectedFile = null) {
  el.uploadPadForm.reset();
  syncCategorySuggestions(getAllCategories());
  const defaultCat = state.activeCategory !== 'Todos' ? state.activeCategory : 'Custom';
  if ([...el.uploadPadCategory.options].some((o) => o.value === defaultCat)) {
    el.uploadPadCategory.value = defaultCat;
  }
  el.uploadPadColor.value = '#8b5cf6';
  el.uploadPadVolume.value = '1';
  el.valUploadVolume.textContent = '100%';
  el.uploadPadName.dataset.autoFilled = '1';
  el.uploadFileInput.value = '';
  setPendingUploadFile(preselectedFile);
  el.uploadModal.classList.remove('hidden');
}

function closeUploadModal() {
  clearUploadPreview();
  pendingUploadFile = null;
  el.uploadModal.classList.add('hidden');
}

async function uploadBatchFiles(files) {
  let count = 0;
  for (const file of files) {
    const form = new FormData();
    form.append('audio', file);
    form.append('category', state.activeCategory !== 'Todos' ? state.activeCategory : 'Custom');
    const res = await fetch('/api/sounds/upload', { method: 'POST', body: form });
    if (res.ok) count++;
  }
  if (count > 0) {
    showToast(`${count} áudio(s) adicionado(s) ao Soundpad!`);
    await loadLibrary();
  }
}

// TTS inside Drawer
async function loadVoices() {
  const res = await fetch('/api/tts/voices');
  const data = await res.json();
  el.selectTtsVoice.innerHTML = '';
  for (const v of data.voices || []) {
    const opt = document.createElement('option');
    opt.value = v.id;
    opt.textContent = `${v.label} — ${v.style}`;
    el.selectTtsVoice.appendChild(opt);
  }
  if (state.prefs.ttsVoice) el.selectTtsVoice.value = state.prefs.ttsVoice;
}

async function runTtsPlayback(mode = 'call') {
  const isPreview = mode === 'preview';
  const text = el.ttsText.value.trim();
  if (!text) return showToast('Digite uma frase para a voz de IA falar.');

  if (!isPreview && !el.selectVirtualOut?.value) {
    showToast('Aviso: nenhum Cabo Virtual selecionado na aba Áudio — configure para enviar na call.');
  }

  ttsAbortController?.abort();
  engine.stopPad('__tts-preview__');
  engine.stopPad('__tts-live__');
  ttsAbortController = new AbortController();
  const { signal } = ttsAbortController;

  const activeBtn = isPreview ? el.btnTtsPreview : el.btnTtsSpeak;
  const otherBtn = isPreview ? el.btnTtsSpeak : el.btnTtsPreview;
  if (activeBtn) {
    activeBtn.disabled = true;
    activeBtn.textContent = 'Gerando voz...';
  }
  if (otherBtn) otherBtn.disabled = true;

  try {
    await ensureAudioReady({ silent: true });
    const res = await fetch('/api/tts/speak', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal,
      body: JSON.stringify({
        text,
        voice: el.selectTtsVoice.value,
        rate: Number(el.rangeTtsRate.value),
        pitch: Number(el.rangeTtsPitch.value)
      })
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Falha na síntese de voz');
    }
    const audioArr = await res.arrayBuffer();
    if (signal.aborted) return;

    if (activeBtn) {
      activeBtn.textContent = isPreview ? '🎧 Ouvindo teste...' : '📢 Falando na call...';
    }

    const voice = isPreview
      ? await engine.playPreviewArrayBuffer(audioArr, {
          deviceId: el.selectTtsTestOut?.value || '',
          volume: 1.05,
          spatialMode: el.selectTtsSpatial.value,
          padId: '__tts-preview__',
          onEnded: resetTtsButtons
        })
      : await engine.playArrayBuffer(audioArr, {
          volume: 1.05,
          spatialMode: el.selectTtsSpatial.value,
          padId: '__tts-live__',
          onEnded: resetTtsButtons
        });

    if (!voice) resetTtsButtons();
  } catch (err) {
    if (err.name !== 'AbortError') showToast(err.message);
    resetTtsButtons();
  }
}

async function speakTtsNow() {
  return runTtsPlayback('call');
}

async function previewTtsNow() {
  return runTtsPlayback('preview');
}

async function saveTtsAsPad() {
  const text = el.ttsText.value.trim();
  if (!text) return showToast('Digite uma frase antes de salvar.');
  el.btnTtsSavePad.disabled = true;
  el.btnTtsSavePad.textContent = 'Salvando...';
  try {
    const res = await fetch('/api/tts/save-pad', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text,
        name: el.ttsPadName?.value.trim() || '',
        category: el.ttsPadCategory?.value && el.ttsPadCategory.value !== '__new__' ? el.ttsPadCategory.value : 'Voz IA',
        voice: el.selectTtsVoice.value,
        rate: Number(el.rangeTtsRate.value),
        pitch: Number(el.rangeTtsPitch.value),
        spatialMode: el.selectTtsSpatial.value
      })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Falha ao salvar botão');
    if (el.ttsPadName) el.ttsPadName.value = '';
    showToast(`Fala salva no Soundpad: "${data.name}"`);
    await loadLibrary();
  } catch (err) {
    showToast(err.message);
  } finally {
    el.btnTtsSavePad.disabled = false;
    el.btnTtsSavePad.textContent = '+ Salvar Botão no Soundpad';
  }
}

// Edit Pad Modal + Re-Trimmer for existing saved audio
let editingOriginalFile = null;
const editTrimmer = el.editTrimWaveformCanvas
  ? new AudioTrimmer({
      canvas: el.editTrimWaveformCanvas,
      startSlider: el.editTrimStartSlider,
      endSlider: el.editTrimEndSlider,
      startLabel: el.editTrimStartLabel,
      endLabel: el.editTrimEndLabel,
      durationLabel: el.editTrimDurationLabel,
      playBtn: el.btnEditTrimPreview,
      resetBtn: el.btnEditTrimReset
    })
  : null;

async function openEditModal(pad) {
  syncCategorySuggestions(getAllCategories());
  el.editPadId.value = pad.id;
  el.editPadName.value = pad.name;
  const padCat = pad.category || 'Custom';
  if (![...el.editPadCategory.options].some((o) => o.value === padCat)) {
    const opt = document.createElement('option');
    opt.value = padCat;
    opt.textContent = padCat;
    el.editPadCategory.insertBefore(opt, el.editPadCategory.firstChild);
  }
  el.editPadCategory.value = padCat;
  el.editPadColor.value = pad.color || '#8b5cf6';
  el.editPadHotkey.value = pad.hotkey || '';
  el.editPadSpatial.value = pad.spatialMode || 'normal';
  el.editPadVolume.value = pad.volume ?? 1;
  el.valEditVolume.textContent = `${Math.round((pad.volume ?? 1) * 100)}%`;
  el.editModal.classList.remove('hidden');

  editingOriginalFile = null;
  editTrimmer?.clear();
  el.editTrimWrap?.classList.add('hidden');

  if (editTrimmer && pad.url) {
    try {
      const resp = await fetch(pad.url);
      if (resp.ok) {
        const blob = await resp.blob();
        const file = new File([blob], pad.filename || `${pad.id}.wav`, { type: blob.type || 'audio/wav' });
        editingOriginalFile = file;
        el.editTrimWrap?.classList.remove('hidden');
        await editTrimmer.loadFile(file);
      }
    } catch {
      el.editTrimWrap?.classList.add('hidden');
    }
  }
}

function closeEditModal() {
  editTrimmer?.clear();
  editingOriginalFile = null;
  el.editTrimWrap?.classList.add('hidden');
  el.editModal.classList.add('hidden');
}

// SSE Global Hotkeys
function connectEventStream() {
  const qs = VOXPAD_SESSION_TOKEN ? `?token=${encodeURIComponent(VOXPAD_SESSION_TOKEN)}` : '';
  const es = new EventSource(`/api/events${qs}`);
  es.addEventListener('connected', (ev) => syncHotkeysUI(JSON.parse(ev.data || '{}').hotkeys));
  es.addEventListener('hotkey-status', (ev) => syncHotkeysUI(JSON.parse(ev.data || '{}')));
  es.addEventListener('hotkey', (ev) => {
    const data = JSON.parse(ev.data || '{}');
    if (data.type === 'stop-all') return stopEverything({ showFeedback: true });
    if (data.type === 'toggle-voice') return toggleRvcVoiceLive();
    if (data.type === 'toggle-mic') return toggleMicPassthrough();
    if (data.type === 'pad' && data.padId) {
      const pad = state.pads.find((p) => p.id === data.padId);
      if (pad) triggerPad(pad);
    }
  });
}

window.addEventListener('keydown', (e) => {
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
  if (e.code === 'Escape') {
    if (el.settingsDrawer.classList.contains('open')) return closeDrawer();
    return stopEverything({ showFeedback: true });
  }
  const parsed = keyEventToCombo(e);
  if (!parsed || !parsed.combo) return;
  const combo = parsed.combo.toLowerCase();
  const stopHk = (state.serverSettings.stopAllHotkey || 'Ctrl+Alt+Numpad0').toLowerCase();
  if (stopHk && combo === stopHk) {
    e.preventDefault();
    return stopEverything({ showFeedback: true });
  }
  if (state.serverSettings.toggleVoiceHotkey && combo === state.serverSettings.toggleVoiceHotkey.toLowerCase()) {
    e.preventDefault();
    return toggleRvcVoiceLive();
  }
  if (state.serverSettings.toggleMicHotkey && combo === state.serverSettings.toggleMicHotkey.toLowerCase()) {
    e.preventDefault();
    return toggleMicPassthrough();
  }
  const match = state.pads.find((p) => p.hotkey && p.hotkey.toLowerCase() === combo);
  if (match) {
    e.preventDefault();
    triggerPad(match);
  }
});

// ======================================================
// EVENT WIRING
// ======================================================
el.btnMenuToggle.addEventListener('click', () => openDrawer('audio'));
el.btnCloseDrawer.addEventListener('click', closeDrawer);
el.drawerBackdrop.addEventListener('click', closeDrawer);
el.drawerTabs.addEventListener('click', (e) => {
  const tab = e.target.closest('.dtab');
  if (tab) switchDrawerTab(tab.dataset.dtab);
});

el.navTabDeck.addEventListener('click', () => switchView('deck'));
el.navTabVoice.addEventListener('click', () => switchView('voice'));
el.btnDockVirtualStatus.addEventListener('click', () => openDrawer('audio'));

el.btnAudioEngine.addEventListener('click', async () => {
  const running = await engine.toggleAudioEngine();
  syncAudioEngineUI();
  showToast(running ? 'Motor de áudio ATIVADO!' : 'Motor de áudio PAUSADO.');
});

el.btnHotkeysToggle.addEventListener('click', async () => {
  const next = !state.hotkeysEnabled;
  const res = await fetch('/api/hotkeys/toggle', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ enabled: next })
  });
  const data = await res.json();
  syncHotkeysUI(data.hotkeys);
  showToast(next ? 'Atalhos globais ATIVADOS.' : 'Atalhos globais DESATIVADOS.');
});

attachHotkeyRecorder(el.uploadPadHotkey, el.btnClearUploadHotkey);
attachHotkeyRecorder(el.editPadHotkey, el.btnClearEditHotkey);
attachHotkeyRecorder(el.hotkeyStopAll, el.btnClearHotkeyStopAll, (combo) => {
  saveServerSettings({ stopAllHotkey: combo }, combo ? `Atalho Parar Tudo salvo: ${combo}` : 'Atalho Parar Tudo removido.').catch((e) => showToast(e.message));
});
attachHotkeyRecorder(el.hotkeyToggleVoice, el.btnClearHotkeyToggleVoice, (combo) => {
  saveServerSettings({ toggleVoiceHotkey: combo }, combo ? `Atalho Voz IA salvo: ${combo}` : 'Atalho Voz IA removido.').catch((e) => showToast(e.message));
});
attachHotkeyRecorder(el.hotkeyToggleMic, el.btnClearHotkeyToggleMic, (combo) => {
  saveServerSettings({ toggleMicHotkey: combo }, combo ? `Atalho Mic Normal salvo: ${combo}` : 'Atalho Mic Normal removido.').catch((e) => showToast(e.message));
});

el.btnOverlapToggle.addEventListener('click', () => {
  state.allowOverlap = !state.allowOverlap;
  syncOverlapUI();
  showToast(state.allowOverlap ? 'Sobrepor sons ATIVADO.' : 'Modo 1 som por vez ATIVADO.');
});

el.btnStopAll.addEventListener('click', () => stopEverything({ showFeedback: true }));
el.btnDockRvc.addEventListener('click', toggleRvcVoiceLive);
el.btnRvcMasterToggle.addEventListener('click', toggleRvcVoiceLive);
el.btnDockMic.addEventListener('click', () => toggleMicPassthrough());
el.btnMicSwitchCard.addEventListener('click', () => toggleMicPassthrough());
el.btnMicSelfMonitor.addEventListener('click', () => toggleMicSelfMonitor());
el.btnDeckMonitorToggle?.addEventListener('click', () => toggleMonitor());
el.btnDockMonitor.addEventListener('click', () => toggleMonitor());
el.btnMonitorSwitchCard.addEventListener('click', () => toggleMonitor());

el.padSearchInput?.addEventListener('input', () => {
  state.searchQuery = el.padSearchInput.value || '';
  renderPads();
});

// Create Category Modal Events
el.uploadPadCategory?.addEventListener('change', () => {
  if (el.uploadPadCategory.value === '__new__') openCategoryModal(el.uploadPadCategory);
});
el.editPadCategory?.addEventListener('change', () => {
  if (el.editPadCategory.value === '__new__') openCategoryModal(el.editPadCategory);
});
el.ttsPadCategory?.addEventListener('change', () => {
  if (el.ttsPadCategory.value === '__new__') openCategoryModal(el.ttsPadCategory);
});
el.btnCloseCategoryModal?.addEventListener('click', closeCategoryModal);
el.btnCancelCategory?.addEventListener('click', closeCategoryModal);
el.categoryModal?.addEventListener('click', (e) => { if (e.target === el.categoryModal) closeCategoryModal(); });
el.categoryForm?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = el.newCategoryName.value.trim();
  if (!name) return;
  const targetSelect = pendingCategorySelectTarget;
  try {
    const res = await fetch('/api/sounds/categories', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Erro ao criar categoria.');
    const createdName = data.name || name;
    pendingCategorySelectTarget = null;
    closeCategoryModal();
    if (!targetSelect) {
      state.activeCategory = createdName;
    }
    await loadLibrary();
    if (targetSelect) {
      targetSelect.value = createdName;
    }
    showToast(`Categoria "${createdName}" criada!`);
  } catch (err) {
    showToast(err.message);
  }
});

// RVC UI Events
el.btnRvcPickFolder.addEventListener('click', pickRvcFolder);
el.btnRvcPickFolderDrawer.addEventListener('click', pickRvcFolder);
el.btnRvcStartEngine.addEventListener('click', startRvcEngine);
el.btnRvcRefreshStatus.addEventListener('click', () => refreshRvcStatus().then(() => showToast(state.rvc.connected ? 'Conectado ao motor RVC!' : 'Motor RVC ainda não encontrado na porta 18888.')));

el.btnRvcStopEngine.addEventListener('click', async () => {
  await fetch('/api/rvc/engine/stop', { method: 'POST' });
  await refreshRvcStatus();
  showToast('Motor de Voz IA desligado.');
});

el.selectRvcGpu?.addEventListener('change', () => {
  const gpuId = Number(el.selectRvcGpu.value);
  const label = el.selectRvcGpu.options[el.selectRvcGpu.selectedIndex]?.textContent || `GPU ${gpuId}`;
  applyRvcSettings({ gpu: gpuId }, `Processador alterado para: ${label}`).catch((e) => showToast(e.message));
});

let tuneDebounce = null;
el.rangeRvcTune.addEventListener('input', () => {
  const v = Number(el.rangeRvcTune.value);
  el.rvcTuneVal.textContent = `${v > 0 ? '+' : ''}${v}`;
  clearTimeout(tuneDebounce);
  tuneDebounce = setTimeout(() => applyRvcSettings({ tran: v }).catch(() => {}), 140);
});

document.querySelectorAll('.rvc-tune-preset').forEach((btn) => {
  btn.addEventListener('click', () => {
    const v = Number(btn.dataset.tune);
    el.rangeRvcTune.value = String(v);
    el.rvcTuneVal.textContent = `${v > 0 ? '+' : ''}${v}`;
    applyRvcSettings({ tran: v }, `Tom ajustado para ${v > 0 ? '+' : ''}${v}`).catch((e) => showToast(e.message));
  });
});

el.selectBeatriceSpeaker?.addEventListener('change', () => {
  const baseIdx = Number(el.selectBeatriceSpeaker.value) || 0;
  const curOffset = Number(state.rvc.info?.dstId ?? 0) % 5;
  const nextDstId = baseIdx * 5 + curOffset;
  applyRvcSettings({ dstId: nextDstId }, `Locutor Beatrice alterado!`).catch((e) => showToast(e.message));
});

el.beatricePitchChips?.addEventListener('click', (e) => {
  const chip = e.target.closest('.beatrice-pitch-chip');
  if (!chip) return;
  const baseIdx = Number(el.selectBeatriceSpeaker?.value) || 0;
  const nextDstId = baseIdx * 5 + Number(chip.dataset.offset);
  applyRvcSettings({ dstId: nextDstId }, `Tom do Beatrice ajustado (${chip.textContent})!`).catch((e) => showToast(e.message));
});

el.rvcQualityPresets.addEventListener('click', (e) => {
  const card = e.target.closest('.preset-card');
  if (!card) return;
  applyRvcSettings(
    { f0Detector: card.dataset.f0, serverReadChunkSize: Number(card.dataset.chunk), extraConvertSize: 8192 },
    `Perfil "${card.querySelector('strong').textContent}" aplicado!`
  ).catch((err) => showToast(err.message));
});

el.btnRvcMonitorToggle.addEventListener('click', async () => {
  const info = state.rvc.info;
  if (!info || rvcActionBusy) return;
  rvcActionBusy = true;

  const currentlyOn = (info.serverMonitorDeviceId ?? -1) >= 0 && info.running;
  const chosenMon = Number(el.selectRvcMonitorDevice.value);
  const monId = currentlyOn ? -1 : chosenMon >= 0 ? chosenMon : findBestHeadphoneIndex(info.outputDevices || []);

  try {
    if (monId >= 0) {
      // Auto-disable raw mic passthrough & ensure AI voice engine is actually RUNNING when testing!
      if (state.micEnabled) {
        await toggleMicPassthrough(false, { silent: true });
      }
      const chosenIn = Number(el.selectRvcInput.value);
      const chosenOut = Number(el.selectRvcOutput.value);
      const inId = chosenIn >= 0 ? chosenIn : findBestMicIndex(info.inputDevices || []);
      const outId = chosenOut >= 0 ? chosenOut : findBestCableIndex(info.outputDevices || []);

      const tuning = getCurrentRvcAudioTuning();
      const patch = {
        enableServerAudio: 1,
        passThrough: false,
        ...tuning,
        serverMonitorDeviceId: monId,
        serverAudioStated: 1
      };
      if ((info.modelSlotIndex ?? -1) < 0 && Array.isArray(info.slots) && info.slots.length > 0) {
        const preferred = info.slots.find((s) => /\.pth$/i.test(s.modelFile || '')) || info.slots[0];
        patch.modelSlotIndex = preferred.slotIndex;
      }
      if (inId >= 0) patch.serverInputDeviceId = inId;
      if (outId >= 0) patch.serverOutputDeviceId = outId;

      await applyRvcSettings(patch, '🎧 Teste LIGADO — fale no microfone para ouvir sua voz convertida no fone!');
    } else {
      await applyRvcSettings({ serverMonitorDeviceId: -1 }, 'Teste no fone DESLIGADO (sua voz continua saindo em calls e jogos).');
    }
  } catch (err) {
    showToast(err.message);
  } finally {
    rvcActionBusy = false;
  }
});

el.selectRvcInput?.addEventListener('change', () => {
  const inId = Number(el.selectRvcInput.value);
  if (inId >= 0) savePrefs({ rvcInputId: inId });
});

el.selectRvcOutput?.addEventListener('change', () => {
  const outId = Number(el.selectRvcOutput.value);
  if (outId >= 0) savePrefs({ rvcOutputId: outId });
});

el.selectRvcMonitorDevice?.addEventListener('change', async () => {
  const monId = Number(el.selectRvcMonitorDevice.value);
  if (monId >= 0) savePrefs({ rvcMonitorId: monId });
  const info = state.rvc.info;
  // If test monitor is currently live, switch to the newly selected headphone immediately!
  if (info?.running && (info.serverMonitorDeviceId ?? -1) >= 0 && monId >= 0) {
    try {
      await applyRvcSettings({ serverMonitorDeviceId: monId }, 'Fone de teste atualizado!');
    } catch (err) {
      showToast(err.message);
    }
  }
});

el.btnRvcApplyDevices.addEventListener('click', async () => {
  const inId = Number(el.selectRvcInput.value);
  const outId = Number(el.selectRvcOutput.value);
  const chosenMon = Number(el.selectRvcMonitorDevice.value);
  if (inId >= 0) savePrefs({ rvcInputId: inId });
  if (outId >= 0) savePrefs({ rvcOutputId: outId });
  if (chosenMon >= 0) savePrefs({ rvcMonitorId: chosenMon });
  const monOn = (state.rvc.info?.serverMonitorDeviceId ?? -1) >= 0;
  const monId = monOn ? chosenMon : -1;
  try {
    await applyRvcSettings(
      { enableServerAudio: 1, serverInputDeviceId: inId, serverOutputDeviceId: outId, serverMonitorDeviceId: monId },
      'Dispositivos da Voz IA salvos!'
    );
  } catch (err) {
    showToast(err.message);
  }
});

// RVC Noise Gate, Gain sliders & Model Management Modal
let gateDebounce = null;
el.rangeRvcGate?.addEventListener('input', () => {
  const v = Number(el.rangeRvcGate.value);
  updateGateBadge(v);
  savePrefs({ rvcGate: v });
  clearTimeout(gateDebounce);
  gateDebounce = setTimeout(() => {
    applyRvcSettings({ silentThreshold: gateSliderToThreshold(v) }).catch(() => {});
  }, 160);
});

let rvcGainDebounce = null;
el.rangeRvcInGain?.addEventListener('input', () => {
  const v = Number(el.rangeRvcInGain.value);
  if (el.valRvcInGain) el.valRvcInGain.textContent = `${Math.round(v * 100)}%`;
  savePrefs({ rvcInGain: v });
  clearTimeout(rvcGainDebounce);
  rvcGainDebounce = setTimeout(() => {
    applyRvcSettings({ serverInputAudioGain: v }).catch(() => {});
  }, 140);
});

el.rangeRvcOutGain?.addEventListener('input', () => {
  const v = Number(el.rangeRvcOutGain.value);
  if (el.valRvcOutGain) el.valRvcOutGain.textContent = `${Math.round(v * 100)}%`;
  savePrefs({ rvcOutGain: v });
  clearTimeout(rvcGainDebounce);
  rvcGainDebounce = setTimeout(() => {
    applyRvcSettings({ serverOutputAudioGain: v, serverMonitorAudioGain: v }).catch(() => {});
  }, 140);
});

el.btnCloseRvcModelModal?.addEventListener('click', closeRvcModelModal);
el.rvcModelModal?.addEventListener('click', (e) => { if (e.target === el.rvcModelModal) closeRvcModelModal(); });
el.rvcModelForm?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const slot = el.rvcEditModelSlot.value;
  const name = el.rvcEditModelName.value.trim();
  if (!name) return;
  el.btnSaveRvcModel.disabled = true;
  try {
    const res = await fetch(`/api/rvc/models/${encodeURIComponent(slot)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Falha ao renomear modelo.');
    state.rvc = data;
    renderRvcUI();
    closeRvcModelModal();
    showToast(`Modelo renomeado para "${name}"!`);
  } catch (err) {
    showToast(err.message);
  } finally {
    el.btnSaveRvcModel.disabled = false;
  }
});

el.btnDeleteRvcModel?.addEventListener('click', async () => {
  const slot = el.rvcEditModelSlot.value;
  el.btnDeleteRvcModel.disabled = true;
  try {
    const res = await fetch(`/api/rvc/models/${encodeURIComponent(slot)}`, { method: 'DELETE' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Falha ao excluir modelo.');
    state.rvc = data;
    renderRvcUI();
    closeRvcModelModal();
    showToast(`Modelo do Slot ${slot} excluído.`);
  } catch (err) {
    showToast(err.message);
  } finally {
    el.btnDeleteRvcModel.disabled = false;
  }
});

// RVC Model Upload Modal
el.btnOpenRvcUpload.addEventListener('click', () => {
  el.rvcUploadForm.reset();
  el.rvcUploadModal.classList.remove('hidden');
});
el.btnCloseRvcUpload.addEventListener('click', () => el.rvcUploadModal.classList.add('hidden'));
el.btnCancelRvcUpload.addEventListener('click', () => el.rvcUploadModal.classList.add('hidden'));
el.rvcUploadForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const pth = el.rvcPthInput.files?.[0];
  if (!pth) return;
  el.btnSubmitRvcUpload.disabled = true;
  el.btnSubmitRvcUpload.textContent = 'Enviando...';
  try {
    const fd = new FormData();
    fd.append('pth', pth);
    if (el.rvcIndexInput.files?.[0]) fd.append('index', el.rvcIndexInput.files[0]);
    const res = await fetch('/api/rvc/upload-model', { method: 'POST', body: fd });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Falha ao enviar modelo.');
    state.rvc = data;
    renderRvcUI();
    el.rvcUploadModal.classList.add('hidden');
    showToast('Novo modelo de voz adicionado e selecionado!');
  } catch (err) {
    showToast(err.message);
  } finally {
    el.btnSubmitRvcUpload.disabled = false;
    el.btnSubmitRvcUpload.textContent = 'Enviar Modelo';
  }
});

// Drawer Audio & Spatial Events
el.btnInstallVbCable.addEventListener('click', async () => {
  el.btnInstallVbCable.disabled = true;
  el.btnInstallVbCable.textContent = 'Baixando driver oficial...';
  try {
    const res = await fetch('/api/audio/install-vbcable', { method: 'POST' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Falha ao baixar VB-Cable.');
    showToast('Instalador oficial do VB-Cable aberto! Clique em Install Driver e reinicie o PC.');
  } catch (err) {
    showToast(err.message);
  } finally {
    el.btnInstallVbCable.disabled = false;
    el.btnInstallVbCable.textContent = '⚡ Instalar VB-Cable Automaticamente';
  }
});

el.btnRefreshDevices.addEventListener('click', () => refreshDevices().then(() => showToast('Dispositivos atualizados!')));
el.selectMicInput.addEventListener('change', async () => {
  savePrefs({ micInputId: el.selectMicInput.value });
  if (state.micEnabled || state.micSelfMonitor) {
    await engine.setMicPassthrough(state.micEnabled, el.selectMicInput.value).catch(() => {});
  }
});
el.selectVirtualOut.addEventListener('change', async () => {
  savePrefs({ virtualOutId: el.selectVirtualOut.value });
  syncVirtualCableUI();
  await ensureAudioReady({ silent: true });
  await engine.setVirtualMicSink(el.selectVirtualOut.value);
});
el.selectMonitorOut.addEventListener('change', async () => {
  savePrefs({ monitorOutId: el.selectMonitorOut.value });
  await ensureAudioReady({ silent: true });
  await engine.setMonitorSink(el.selectMonitorOut.value);
});
el.rangeMicGain.addEventListener('input', () => {
  const v = Number(el.rangeMicGain.value);
  el.valMicGain.textContent = `${Math.round(v * 100)}%`;
  savePrefs({ micGain: v });
  engine.setVolumes({ micGain: v });
});
el.rangeVirtualVol.addEventListener('input', () => {
  const v = Number(el.rangeVirtualVol.value);
  el.valVirtualVol.textContent = `${Math.round(v * 100)}%`;
  savePrefs({ virtualVol: v });
  engine.setVolumes({ virtualSound: v });
});
el.rangeMonitorVol.addEventListener('input', () => {
  const v = Number(el.rangeMonitorVol.value);
  el.valMonitorVol.textContent = `${Math.round(v * 100)}%`;
  savePrefs({ monitorVol: v });
  engine.setVolumes({ monitorSound: v });
});
el.btnTestVirtualCall.addEventListener('click', async () => {
  await ensureAudioReady({ silent: true });
  const pad = state.pads.find((p) => p.id === 'preset-toc-toc-8d') || state.pads[0];
  if (pad) await triggerPad(pad);
  else await engine.playSpatialTestTone();
});

el.spatialModeButtons.addEventListener('click', (e) => {
  const btn = e.target.closest('.mode-btn');
  if (btn) setSpatialMode(btn.dataset.mode, { announce: true });
});
el.btnTestSpatial.addEventListener('click', async () => {
  if (engine.stopPad('__spatial-test__')) return;
  if (!state.monitorEnabled) {
    toggleMonitor(true);
  }
  await ensureAudioReady({ silent: true });
  await engine.playSpatialTestTone();
});
el.rangeOrbitSpeed.addEventListener('input', () => {
  const v = Number(el.rangeOrbitSpeed.value);
  el.valOrbitSpeed.textContent = `${v.toFixed(2)} Hz`;
  engine.setSpatialConfig({ orbitSpeedHz: v });
});
el.rangeReverbWet.addEventListener('input', () => {
  const v = Number(el.rangeReverbWet.value);
  el.valReverbWet.textContent = `${Math.round(v * 100)}%`;
  engine.setSpatialConfig({ reverbWet: v });
});

// Soundpad Upload & Drag-Drop
el.btnOpenUploadModal?.addEventListener('click', () => openUploadModal());
el.btnCloseUploadModal.addEventListener('click', closeUploadModal);
el.btnCancelUpload.addEventListener('click', closeUploadModal);
el.uploadModal.addEventListener('click', (e) => { if (e.target === el.uploadModal) closeUploadModal(); });
el.uploadFileInput.addEventListener('change', (e) => { if (e.target.files?.[0]) setPendingUploadFile(e.target.files[0]); });
el.uploadPadName.addEventListener('input', () => { el.uploadPadName.dataset.autoFilled = '0'; });
el.uploadPadVolume.addEventListener('input', () => { el.valUploadVolume.textContent = `${Math.round(Number(el.uploadPadVolume.value) * 100)}%`; });
el.modalFileDrop.addEventListener('dragover', (e) => { e.preventDefault(); el.modalFileDrop.classList.add('drag-active'); });
el.modalFileDrop.addEventListener('dragleave', () => el.modalFileDrop.classList.remove('drag-active'));
el.modalFileDrop.addEventListener('drop', (e) => {
  e.preventDefault();
  el.modalFileDrop.classList.remove('drag-active');
  if (e.dataTransfer?.files?.[0]) setPendingUploadFile(e.dataTransfer.files[0]);
});
el.uploadPadForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!pendingUploadFile) return;
  trimmer.stopPreview();
  el.btnSubmitUpload.disabled = true;
  el.btnSubmitUpload.textContent = trimmer.isTrimmed() ? 'Recortando e enviando...' : 'Enviando...';
  try {
    const fileToUpload = trimmer.exportFile(pendingUploadFile);
    const form = new FormData();
    form.append('audio', fileToUpload);
    form.append('name', el.uploadPadName.value.trim());
    form.append('category', el.uploadPadCategory.value.trim() || 'Custom');
    form.append('color', el.uploadPadColor.value);
    form.append('hotkey', el.uploadPadHotkey.value.trim());
    form.append('spatialMode', el.uploadPadSpatial.value);
    form.append('volume', el.uploadPadVolume.value);
    const res = await fetch('/api/sounds/upload', { method: 'POST', body: form });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Erro ao adicionar áudio.');
    closeUploadModal();
    await loadLibrary();
    showToast(trimmer.isTrimmed() ? `Trecho recortado "${data.name}" adicionado!` : `"${data.name}" adicionado ao Soundpad!`);
  } catch (err) {
    showToast(err.message);
  } finally {
    el.btnSubmitUpload.disabled = !pendingUploadFile;
    el.btnSubmitUpload.textContent = '+ Adicionar ao Soundpad';
  }
});

el.dropZone.addEventListener('dragover', (e) => { e.preventDefault(); el.dropOverlay.classList.remove('hidden'); });
el.dropZone.addEventListener('dragleave', (e) => { if (!el.dropZone.contains(e.relatedTarget)) el.dropOverlay.classList.add('hidden'); });
el.dropZone.addEventListener('drop', async (e) => {
  e.preventDefault();
  el.dropOverlay.classList.add('hidden');
  const files = e.dataTransfer?.files;
  if (!files?.length) return;
  if (files.length === 1) openUploadModal(files[0]);
  else await uploadBatchFiles(files);
});

el.btnRestorePresets.addEventListener('click', async () => {
  await fetch('/api/sounds/reset-presets', { method: 'POST' });
  await loadLibrary();
  showToast('Presets iniciais restaurados!');
});

// Desktop System Settings & Backup Events
function renderDiagnostics(diag) {
  if (!diag) return;
  const rec = diag.recommendation || {};
  const vcOk = diag.vcRedist?.installed !== false;
  const rvcOk = Boolean(diag.rvc?.configured);

  if (el.sysDiagList) {
    el.sysDiagList.innerHTML = '';
    const rows = [
      {
        label: 'GPU / Motor IA',
        value: `${rec.gpuName || 'CPU'} • ${rec.label || 'CPU'}`,
        ok: true
      },
      {
        label: 'Memória RAM',
        value: `${diag.ramGb || '?'} GB`,
        ok: (diag.ramGb || 0) >= 8
      },
      {
        label: 'Visual C++ (x64)',
        value: vcOk ? 'Instalado' : 'Faltando',
        ok: vcOk,
        link: vcOk ? null : { href: diag.vcRedist.url, text: 'Baixar da Microsoft' }
      },
      {
        label: 'Motor RVC',
        value: rvcOk ? `Pronto (F0: ${diag.rvc.pretrain?.recommendedF0 || 'rmvpe_onnx'})` : 'Não configurado',
        ok: rvcOk
      }
    ];
    for (const row of rows) {
      const div = document.createElement('div');
      div.className = 'diag-row';
      const lbl = document.createElement('span');
      lbl.textContent = row.label;
      const val = document.createElement('strong');
      val.className = row.ok ? 'diag-ok' : 'diag-warn';
      val.textContent = row.value;
      if (row.link) {
        val.append(' — ');
        const a = document.createElement('a');
        a.href = row.link.href;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.textContent = row.link.text;
        val.appendChild(a);
      }
      div.append(lbl, val);
      el.sysDiagList.appendChild(div);
    }
  }

  if (el.rvcDiagBanner) {
    el.rvcDiagBanner.innerHTML = '';
    const line1 = document.createElement('div');
    line1.innerHTML = `<strong>Seu PC:</strong> ${escapeHtml(rec.gpuName || 'CPU')} (${escapeHtml(diag.ramGb || '?')} GB RAM) — <strong>${escapeHtml(rec.label || 'CPU')}</strong>. ${escapeHtml(rec.packageHint || '')}`;
    el.rvcDiagBanner.appendChild(line1);
    if (!vcOk && diag.vcRedist?.url) {
      const line2 = document.createElement('div');
      line2.style.marginTop = '4px';
      line2.innerHTML = `⚠️ <strong>Visual C++ Redistributable (x64)</strong> não detectado — <a href="${diag.vcRedist.url}" target="_blank" rel="noopener noreferrer">baixar instalador oficial da Microsoft</a> antes de rodar o RVC.`;
      el.rvcDiagBanner.appendChild(line2);
    }
    el.rvcDiagBanner.classList.remove('hidden');
  }
}

async function loadSystemDiagnostics({ forceRefresh = false } = {}) {
  try {
    const res = await fetch(`/api/system/diagnostics${forceRefresh ? '?refresh=1' : ''}`);
    if (!res.ok) return;
    const diag = await res.json();
    renderDiagnostics(diag);
  } catch {
    // Non-blocking diagnostics
  }
}

el.btnSysRefreshDiag?.addEventListener('click', async () => {
  el.btnSysRefreshDiag.disabled = true;
  await loadSystemDiagnostics({ forceRefresh: true });
  el.btnSysRefreshDiag.disabled = false;
  showToast('Diagnóstico do ambiente atualizado.');
});

// GitHub Update Checker & Self-Updater
let pendingUpdateInfo = null;
let updateActionBusy = false;

function resetUpdateButtonToCheck() {
  pendingUpdateInfo = null;
  if (!el.btnSysCheckUpdate) return;
  el.btnSysCheckUpdate.disabled = false;
  el.btnSysCheckUpdate.className = 'btn btn-secondary btn-sm btn-full';
  el.btnSysCheckUpdate.textContent = '🔄 Verificar Atualizações';
}

el.btnSysCheckUpdate?.addEventListener('click', async () => {
  if (updateActionBusy) return;
  updateActionBusy = true;

  // Step 2: Apply available update
  if (pendingUpdateInfo?.updateAvailable) {
    el.btnSysCheckUpdate.disabled = true;
    el.btnSysCheckUpdate.textContent = '⬇ Baixando e atualizando...';
    if (el.sysUpdateStatus) {
      el.sysUpdateStatus.textContent = 'Baixando a nova versão do GitHub. Aguarde...';
    }
    try {
      const res = await fetch('/api/system/updates/apply', { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Falha ao aplicar atualização.');

      if (el.sysUpdateStatus) el.sysUpdateStatus.textContent = data.message || 'Atualização concluída!';
      showToast(data.message || 'Atualização aplicada!');

      if (data.restarting) {
        el.btnSysCheckUpdate.textContent = '🔄 Reiniciando VoxPad...';
        if (el.sysUpdateBadge) {
          el.sysUpdateBadge.className = 'state-badge state-ok';
          el.sysUpdateBadge.textContent = 'ATUALIZANDO';
        }
        return; // Keep disabled while app restarts
      }
      resetUpdateButtonToCheck();
    } catch (err) {
      if (el.sysUpdateStatus) el.sysUpdateStatus.textContent = `Erro ao atualizar: ${err.message}`;
      showToast(err.message);
      el.btnSysCheckUpdate.disabled = false;
      const verLabel = pendingUpdateInfo?.latestVersion ? ` (v${pendingUpdateInfo.latestVersion})` : '';
      el.btnSysCheckUpdate.textContent = `⬇ Atualizar Agora${verLabel}`;
    } finally {
      updateActionBusy = false;
    }
    return;
  }

  // Step 1: Check GitHub for latest version
  el.btnSysCheckUpdate.disabled = true;
  el.btnSysCheckUpdate.textContent = 'Verificando no GitHub...';
  if (el.sysUpdateStatus) {
    el.sysUpdateStatus.textContent = 'Consultando a versão mais recente no GitHub...';
  }
  try {
    const res = await fetch('/api/system/updates/check');
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Falha ao verificar atualizações.');

    if (data.updateAvailable) {
      pendingUpdateInfo = data;
      const verTag = data.latestVersion ? `v${data.latestVersion}` : 'nova versão';
      if (el.sysUpdateBadge) {
        el.sysUpdateBadge.className = 'state-badge state-cyan';
        el.sysUpdateBadge.textContent = `NOVA ${verTag}`;
      }
      const notes = data.releaseNotes ? ` — ${data.releaseNotes.slice(0, 140)}` : '';
      if (el.sysUpdateStatus) {
        el.sysUpdateStatus.textContent = `${data.message}${notes}`;
      }
      el.btnSysCheckUpdate.disabled = false;
      el.btnSysCheckUpdate.className = 'btn btn-primary btn-sm btn-full';
      el.btnSysCheckUpdate.textContent = `⬇ Atualizar Agora (${verTag})`;
      showToast(`Nova versão disponível: ${verTag}!`);
    } else {
      pendingUpdateInfo = null;
      if (el.sysUpdateBadge) {
        el.sysUpdateBadge.className = 'state-badge state-ok';
        el.sysUpdateBadge.textContent = `ATUALIZADO (v${data.currentVersion})`;
      }
      if (el.sysUpdateStatus) {
        el.sysUpdateStatus.textContent =
          data.message || `Seu VoxPad já está na versão mais recente (v${data.currentVersion}). Não é necessário atualizar.`;
      }
      resetUpdateButtonToCheck();
      showToast('Você já está na versão mais recente — não é necessário atualizar.');
    }
  } catch (err) {
    if (el.sysUpdateBadge) {
      el.sysUpdateBadge.className = 'state-badge state-warn';
      el.sysUpdateBadge.textContent = 'INDISPONÍVEL';
    }
    if (el.sysUpdateStatus) {
      el.sysUpdateStatus.textContent = err.message;
    }
    resetUpdateButtonToCheck();
    showToast(err.message);
  } finally {
    updateActionBusy = false;
  }
});
el.btnSysOpenAtLogin?.addEventListener('click', async () => {
  const next = el.btnSysOpenAtLogin.getAttribute('aria-pressed') !== 'true';
  try {
    const res = await fetch('/api/system/autostart', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ openAtLogin: next })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Falha ao alterar inicialização com o Windows.');
    syncSwitchBtn(el.btnSysOpenAtLogin, Boolean(data.openAtLogin));
    showToast(data.openAtLogin ? 'VoxPad vai iniciar com o Windows.' : 'Inicialização com o Windows desativada.');
  } catch (err) {
    showToast(err.message);
  }
});

el.btnSysStartMinimized?.addEventListener('click', () => {
  const next = !Boolean(state.serverSettings.startMinimized);
  saveServerSettings(
    { startMinimized: next },
    next ? 'VoxPad iniciará minimizado na bandeja.' : 'VoxPad abrirá normalmente na tela.'
  ).catch((e) => showToast(e.message));
});

el.btnSysMinimizeOnClose?.addEventListener('click', () => {
  const next = state.serverSettings.minimizeToTrayOnClose === false;
  saveServerSettings(
    { minimizeToTrayOnClose: next },
    next ? 'Botão X agora minimiza para a bandeja.' : 'Botão X agora fecha o VoxPad por completo.'
  ).catch((e) => showToast(e.message));
});

el.btnSysOpenDataDir?.addEventListener('click', async () => {
  try {
    const res = await fetch('/api/system/open-data-folder', { method: 'POST' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Falha ao abrir pasta.');
    showToast('Pasta de dados aberta no Explorer!');
  } catch (err) {
    showToast(err.message);
  }
});

el.btnSysExportBackup?.addEventListener('click', async () => {
  try {
    const res = await fetch('/api/system/backup');
    if (!res.ok) throw new Error('Falha ao gerar arquivo de backup.');
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'voxpad-backup.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    showToast('Backup exportado (voxpad-backup.json)!');
  } catch (err) {
    showToast(err.message);
  }
});

el.btnSysImportBackup?.addEventListener('click', () => {
  if (el.sysImportBackupInput) {
    el.sysImportBackupInput.value = '';
    el.sysImportBackupInput.click();
  }
});

el.sysImportBackupInput?.addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    const text = await file.text();
    const parsed = JSON.parse(text);
    const res = await fetch('/api/system/restore-backup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(parsed)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Backup inválido.');
    await Promise.all([loadLibrary(), loadSystemInfo()]);
    showToast('Backup restaurado com sucesso!');
  } catch (err) {
    showToast(`Erro ao importar backup: ${err.message}`);
  }
});

// Drawer TTS Events
el.selectTtsVoice.addEventListener('change', () => savePrefs({ ttsVoice: el.selectTtsVoice.value }));
el.selectTtsTestOut?.addEventListener('change', () => {
  savePrefs({ ttsTestOutId: el.selectTtsTestOut.value });
});
el.rangeTtsRate.addEventListener('input', () => {
  const v = Number(el.rangeTtsRate.value);
  el.valTtsRate.textContent = v === 0 ? 'Normal' : `${v > 0 ? '+' : ''}${v}%`;
});
el.rangeTtsPitch.addEventListener('input', () => {
  const v = Number(el.rangeTtsPitch.value);
  el.valTtsPitch.textContent = v === 0 ? 'Natural' : `${v > 0 ? '+' : ''}${v} Hz`;
});
el.ttsText.addEventListener('keydown', (e) => { if (e.ctrlKey && e.key === 'Enter') { e.preventDefault(); speakTtsNow(); } });
document.querySelectorAll('.chip[data-phrase]').forEach((chip) => {
  chip.addEventListener('click', () => { el.ttsText.value = chip.dataset.phrase; });
});
el.btnTtsPreview?.addEventListener('click', previewTtsNow);
el.btnTtsSpeak.addEventListener('click', speakTtsNow);
el.btnTtsSavePad.addEventListener('click', saveTtsAsPad);

// Edit Modal Events
el.btnCloseModal.addEventListener('click', closeEditModal);
el.editModal.addEventListener('click', (e) => { if (e.target === el.editModal) closeEditModal(); });
el.editPadVolume.addEventListener('input', () => { el.valEditVolume.textContent = `${Math.round(Number(el.editPadVolume.value) * 100)}%`; });
el.editPadForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = el.editPadId.value;
  editTrimmer?.stopPreview();

  if (editTrimmer && editingOriginalFile && editTrimmer.isTrimmed()) {
    const trimmedFile = editTrimmer.exportFile(editingOriginalFile);
    const fd = new FormData();
    fd.append('audio', trimmedFile);
    const trimRes = await fetch(`/api/sounds/${encodeURIComponent(id)}/audio`, { method: 'PUT', body: fd });
    if (!trimRes.ok) {
      const err = await trimRes.json().catch(() => ({}));
      showToast(err.error || 'Falha ao salvar recorte do áudio.');
      return;
    }
  }

  const res = await fetch(`/api/sounds/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: el.editPadName.value.trim(),
      category: el.editPadCategory.value.trim(),
      color: el.editPadColor.value,
      hotkey: el.editPadHotkey.value.trim(),
      spatialMode: el.editPadSpatial.value,
      volume: Number(el.editPadVolume.value)
    })
  });
  if (res.ok) {
    const wasTrimmed = Boolean(editTrimmer && editingOriginalFile && editTrimmer.isTrimmed());
    closeEditModal();
    await loadLibrary();
    showToast(wasTrimmed ? 'Áudio recortado e botão atualizado!' : 'Botão atualizado!');
  }
});
el.btnDeletePad.addEventListener('click', async () => {
  const id = el.editPadId.value;
  const res = await fetch(`/api/sounds/${encodeURIComponent(id)}`, { method: 'DELETE' });
  if (res.ok) {
    closeEditModal();
    await loadLibrary();
    showToast('Botão removido.');
  }
});

// Boot
async function boot() {
  logConsoleSignature();
  const yearEl = document.getElementById('brandYear');
  if (yearEl) yearEl.textContent = String(new Date().getFullYear());

  await Promise.all([loadLibrary(), loadVoices(), loadSystemInfo(), loadSystemDiagnostics()]);

  // Hydrate preferences from server-side library.json so ephemeral Electron ports never lose user choices
  if (state.serverSettings?.uiPrefs && typeof state.serverSettings.uiPrefs === 'object') {
    state.prefs = { ...state.serverSettings.uiPrefs, ...state.prefs };
  }

  // Restore saved volume sliders if present
  if (typeof state.prefs.virtualVol === 'number') {
    el.rangeVirtualVol.value = String(state.prefs.virtualVol);
    el.valVirtualVol.textContent = `${Math.round(state.prefs.virtualVol * 100)}%`;
  }
  if (typeof state.prefs.monitorVol === 'number') {
    el.rangeMonitorVol.value = String(state.prefs.monitorVol);
    el.valMonitorVol.textContent = `${Math.round(state.prefs.monitorVol * 100)}%`;
  }
  if (typeof state.prefs.micGain === 'number') {
    el.rangeMicGain.value = String(state.prefs.micGain);
    el.valMicGain.textContent = `${Math.round(state.prefs.micGain * 100)}%`;
  }

  syncOverlapUI();
  syncMicUI();
  syncMonitorUI();
  setSpatialMode('normal');

  await refreshDevices().catch(() => {});
  await ensureAudioReady({ silent: true }).catch(() => syncAudioEngineUI());

  connectEventStream();
  startVisualLoop();

  const h = await fetch('/api/health').then((r) => r.json()).catch(() => null);
  if (h) {
    state.canPickFolder = Boolean(h.canPickFolder);
    if (h.version && el.sysUpdateBadge && !pendingUpdateInfo) {
      el.sysUpdateBadge.textContent = `v${h.version}`;
    }
    if (h.hotkeys) syncHotkeysUI(h.hotkeys);
  }

  await refreshRvcStatus();
  // Gently poll RVC status every 5s so external launches or state changes stay synced
  rvcPollTimer = setInterval(refreshRvcStatus, 5000);
}

boot();
