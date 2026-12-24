import { VoxAudioEngine } from './audio-engine.js';
import { SpatialRadar } from './radar-canvas.js';

const STORAGE_KEY = 'voxpad.prefs.v2';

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
  normal: 'Cada botão toca com o efeito próprio. Clique em um modo abaixo para aplicar ao vivo em tudo:',
  orbit: 'ATIVO EM TUDO: O som está girando 360° ao redor da cabeça em tempo real.',
  pingpong: 'ATIVO EM TUDO: O som alterna entre o ouvido esquerdo e o direito.',
  left: 'ATIVO EM TUDO: O som sai 100% no ouvido esquerdo.',
  right: 'ATIVO EM TUDO: O som sai 100% no ouvido direito.',
  door: 'ATIVO EM TUDO: Filtro abafado de porta de quarto (convence até no Valorant mono).',
  manual: 'ATIVO EM TUDO: Arraste o ponto luminoso no radar para posicionar o som ao vivo.'
};

const engine = new VoxAudioEngine();

const state = {
  pads: [],
  activeCategory: 'Todos',
  activeView: 'deck',
  allowOverlap: false,
  hotkeysEnabled: true,
  hotkeyCount: 0,
  micEnabled: false,
  micSelfMonitor: false,
  monitorEnabled: true,
  virtualOutLabel: '',
  prefs: loadPrefs()
};

let ttsAbortController = null;

const el = {
  // Nav & Top status
  navTabDeck: document.getElementById('navTabDeck'),
  navTabAudio: document.getElementById('navTabAudio'),
  navAudioDot: document.getElementById('navAudioDot'),
  viewDeck: document.getElementById('viewDeck'),
  viewAudio: document.getElementById('viewAudio'),
  btnAudioEngine: document.getElementById('btnAudioEngine'),
  audioEngineLabel: document.getElementById('audioEngineLabel'),
  btnHotkeysToggle: document.getElementById('btnHotkeysToggle'),
  hotkeyLabel: document.getElementById('hotkeyLabel'),

  // Deck
  categoryTabs: document.getElementById('categoryTabs'),
  padGrid: document.getElementById('padGrid'),
  dropZone: document.getElementById('dropZone'),
  dropOverlay: document.getElementById('dropOverlay'),
  btnOverlapToggle: document.getElementById('btnOverlapToggle'),
  overlapLabel: document.getElementById('overlapLabel'),
  btnRestorePresets: document.getElementById('btnRestorePresets'),
  btnOpenUploadModal: document.getElementById('btnOpenUploadModal'),

  // 8D Spatial Panel
  spatialRadar: document.getElementById('spatialRadar'),
  spatialModeButtons: document.getElementById('spatialModeButtons'),
  spatialStatusPill: document.getElementById('spatialStatusPill'),
  spatialStatusDesc: document.getElementById('spatialStatusDesc'),
  btnTestSpatial: document.getElementById('btnTestSpatial'),
  rangeOrbitSpeed: document.getElementById('rangeOrbitSpeed'),
  valOrbitSpeed: document.getElementById('valOrbitSpeed'),
  rangeReverbWet: document.getElementById('rangeReverbWet'),
  valReverbWet: document.getElementById('valReverbWet'),

  // TTS Studio
  selectTtsVoice: document.getElementById('selectTtsVoice'),
  ttsText: document.getElementById('ttsText'),
  rangeTtsRate: document.getElementById('rangeTtsRate'),
  valTtsRate: document.getElementById('valTtsRate'),
  rangeTtsPitch: document.getElementById('rangeTtsPitch'),
  valTtsPitch: document.getElementById('valTtsPitch'),
  selectTtsSpatial: document.getElementById('selectTtsSpatial'),
  btnTtsSpeak: document.getElementById('btnTtsSpeak'),
  btnTtsSavePad: document.getElementById('btnTtsSavePad'),

  // Audio Routing View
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

  // Bottom Control Dock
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

  // Upload Modal
  uploadModal: document.getElementById('uploadModal'),
  btnCloseUploadModal: document.getElementById('btnCloseUploadModal'),
  btnCancelUpload: document.getElementById('btnCancelUpload'),
  uploadPadForm: document.getElementById('uploadPadForm'),
  modalFileDrop: document.getElementById('modalFileDrop'),
  uploadFileInput: document.getElementById('uploadFileInput'),
  uploadFileLabel: document.getElementById('uploadFileLabel'),
  uploadPreviewWrap: document.getElementById('uploadPreviewWrap'),
  uploadAudioPreview: document.getElementById('uploadAudioPreview'),
  uploadPadName: document.getElementById('uploadPadName'),
  uploadPadCategory: document.getElementById('uploadPadCategory'),
  uploadPadColor: document.getElementById('uploadPadColor'),
  uploadPadHotkey: document.getElementById('uploadPadHotkey'),
  uploadPadSpatial: document.getElementById('uploadPadSpatial'),
  uploadPadVolume: document.getElementById('uploadPadVolume'),
  valUploadVolume: document.getElementById('valUploadVolume'),
  btnSubmitUpload: document.getElementById('btnSubmitUpload'),

  // Edit Modal
  editModal: document.getElementById('editModal'),
  btnCloseModal: document.getElementById('btnCloseModal'),
  editPadForm: document.getElementById('editPadForm'),
  editPadId: document.getElementById('editPadId'),
  editPadName: document.getElementById('editPadName'),
  editPadCategory: document.getElementById('editPadCategory'),
  editPadColor: document.getElementById('editPadColor'),
  editPadHotkey: document.getElementById('editPadHotkey'),
  editPadSpatial: document.getElementById('editPadSpatial'),
  editPadVolume: document.getElementById('editPadVolume'),
  valEditVolume: document.getElementById('valEditVolume'),
  btnDeletePad: document.getElementById('btnDeletePad'),

  toast: document.getElementById('toast')
};

let toastTimer = null;
function showToast(msg) {
  el.toast.textContent = msg;
  el.toast.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.toast.classList.add('hidden'), 3000);
}

function loadPrefs() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
  } catch {
    return {};
  }
}

function savePrefs(patch) {
  state.prefs = { ...state.prefs, ...patch };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state.prefs));
  } catch {}
}

// Navigation Views
function switchView(viewName) {
  state.activeView = viewName;
  el.viewDeck.classList.toggle('active', viewName === 'deck');
  el.viewAudio.classList.toggle('active', viewName === 'audio');
  el.navTabDeck.classList.toggle('active', viewName === 'deck');
  el.navTabAudio.classList.toggle('active', viewName === 'audio');
  el.navTabDeck.setAttribute('aria-selected', String(viewName === 'deck'));
  el.navTabAudio.setAttribute('aria-selected', String(viewName === 'audio'));
}

// Clear Visual State Synchronizers (Every Button Explicitly Shows ON vs OFF)
function syncAudioEngineUI() {
  if (engine.isRunning()) {
    el.btnAudioEngine.className = 'toggle-pill pill-on';
    el.audioEngineLabel.textContent = 'Áudio: ATIVO (48kHz)';
    el.btnAudioEngine.title = 'Clique para pausar/silenciar o motor de áudio';
  } else {
    el.btnAudioEngine.className = 'toggle-pill pill-warn';
    el.audioEngineLabel.textContent = engine.initialized ? 'Áudio: PAUSADO' : 'Clique p/ Ativar Áudio';
    el.btnAudioEngine.title = 'Clique para ativar/retomar o motor de áudio';
  }
}

function syncHotkeysUI(status) {
  if (status) {
    state.hotkeyCount = status.count || 0;
    state.hotkeysEnabled = Boolean(status.active);
  }
  if (state.hotkeysEnabled) {
    el.btnHotkeysToggle.className = 'toggle-pill pill-on';
    el.hotkeyLabel.textContent = `Atalhos: ON (${state.hotkeyCount})`;
  } else {
    el.btnHotkeysToggle.className = 'toggle-pill pill-off';
    el.hotkeyLabel.textContent = 'Atalhos: OFF';
  }
}

function syncOverlapUI() {
  el.btnOverlapToggle.className = state.allowOverlap ? 'toggle-pill pill-on' : 'toggle-pill pill-off';
  el.overlapLabel.textContent = state.allowOverlap ? 'Sobrepor: ON' : 'Sobrepor: OFF';
}

function syncMicUI() {
  el.btnDockMic.className = `dock-toggle ${state.micEnabled ? 'on' : 'off'}`;
  el.dockMicLabel.textContent = state.micEnabled ? '🎙️ MIC NA CALL: ON' : '🎙️ MIC NA CALL: OFF';

  el.btnMicSwitchCard.className = `switch-btn ${state.micEnabled ? 'on' : 'off'}`;
  el.btnMicSwitchCard.setAttribute('aria-pressed', String(state.micEnabled));
  el.btnMicSwitchCard.querySelector('.switch-text').textContent = state.micEnabled ? 'ON' : 'OFF';
  el.cardMicRoute.classList.toggle('card-active', state.micEnabled || state.micSelfMonitor);

  el.btnMicSelfMonitor.className = `switch-btn ${state.micSelfMonitor ? 'on' : 'off'}`;
  el.btnMicSelfMonitor.setAttribute('aria-pressed', String(state.micSelfMonitor));
  el.btnMicSelfMonitor.querySelector('.switch-text').textContent = state.micSelfMonitor ? 'ON' : 'OFF';
}

function syncMonitorUI() {
  el.btnDockMonitor.className = `dock-toggle ${state.monitorEnabled ? 'on' : 'off'}`;
  el.dockMonitorLabel.textContent = state.monitorEnabled ? '🎧 FONE: ON' : '🔇 FONE: MUDO';

  el.btnMonitorSwitchCard.className = `switch-btn ${state.monitorEnabled ? 'on' : 'off'}`;
  el.btnMonitorSwitchCard.setAttribute('aria-pressed', String(state.monitorEnabled));
  el.btnMonitorSwitchCard.querySelector('.switch-text').textContent = state.monitorEnabled ? 'ON' : 'MUDO';
  el.cardMonitorRoute.classList.toggle('card-active', state.monitorEnabled);
}

function syncVirtualCableUI() {
  const rawVal = el.selectVirtualOut.value;
  const selectedText = el.selectVirtualOut.options[el.selectVirtualOut.selectedIndex]?.textContent || '';
  const cleanLabel = selectedText.replace(/^★\s*/, '').slice(0, 26);
  const isRealVirtualCable = Boolean(rawVal) && isVirtualCableLabel(selectedText);

  el.navAudioDot.className = `nav-dot ${isRealVirtualCable ? 'dot-ok' : 'dot-warn'}`;

  if (isRealVirtualCable) {
    el.virtualStatusBadge.className = 'state-badge state-ok';
    el.virtualStatusBadge.textContent = 'CABO VIRTUAL OK';
    el.cardVirtualRoute.classList.add('card-active');
    el.cardVirtualRoute.classList.remove('card-warn');
    el.virtualCableWarning.classList.add('hidden');

    el.btnDockVirtualStatus.className = 'dock-status ok';
    el.dockVirtualLabel.textContent = `Cabo: ${cleanLabel}`;
  } else if (rawVal) {
    el.virtualStatusBadge.className = 'state-badge state-warn';
    el.virtualStatusBadge.textContent = 'NÃO É CABO VIRTUAL';
    el.cardVirtualRoute.classList.remove('card-active');
    el.cardVirtualRoute.classList.add('card-warn');
    el.virtualCableWarningText.innerHTML =
      'Você selecionou um fone/caixa comum. Para o som sair no <strong>Valorant</strong> e <strong>Discord</strong>, instale o <strong>VB-Cable</strong>, reinicie o PC e escolha <code>CABLE Input</code>.';
    el.virtualCableWarning.classList.remove('hidden');

    el.btnDockVirtualStatus.className = 'dock-status warn';
    el.dockVirtualLabel.textContent = 'Selecione CABLE Input';
  } else {
    el.virtualStatusBadge.className = 'state-badge state-warn';
    el.virtualStatusBadge.textContent = 'SEM CABO VIRTUAL';
    el.cardVirtualRoute.classList.remove('card-active');
    el.cardVirtualRoute.classList.add('card-warn');
    el.virtualCableWarningText.innerHTML =
      'Para o som sair no <strong>Valorant</strong> e no <strong>Discord</strong>, instale o <strong>VB-Cable</strong> gratuito, reinicie o PC e selecione <code>CABLE Input</code> acima.';
    el.virtualCableWarning.classList.remove('hidden');

    el.btnDockVirtualStatus.className = 'dock-status warn';
    el.dockVirtualLabel.textContent = 'Sem Cabo Virtual (Configurar)';
  }
}

function setSpatialMode(mode, { announce = false } = {}) {
  const isOverride = mode !== 'normal';
  engine.setSpatialConfig({ mode, override: isOverride });

  for (const btn of el.spatialModeButtons.querySelectorAll('.mode-btn')) {
    btn.classList.toggle('active', btn.dataset.mode === mode);
  }

  if (isOverride) {
    el.spatialStatusPill.className = 'state-badge state-cyan';
    el.spatialStatusPill.textContent = `ATIVO: ${SPATIAL_LABELS[mode] || mode}`;
  } else {
    el.spatialStatusPill.className = 'state-badge state-neutral';
    el.spatialStatusPill.textContent = 'MODO PADRÃO';
  }
  el.spatialStatusDesc.textContent = SPATIAL_DESCRIPTIONS[mode] || '';

  if (announce) {
    showToast(isOverride ? `Efeito ${SPATIAL_LABELS[mode]} ATIVADO ao vivo!` : 'Efeito global desativado (usando modo de cada botão).');
  }
}

// Spatial Radar
const radar = new SpatialRadar(el.spatialRadar, {
  onManualMove: (pos) => {
    setSpatialMode('manual');
    engine.setSpatialConfig({ manualPos: pos, override: true });
  }
});

// Real-Time Visual Loop (Meters, Radar, Live Pad Progress & Stop Button Counter)
function startVisualLoop() {
  const frame = () => {
    const levels = engine.getLevels();
    el.meterMic.style.width = `${Math.round(levels.mic * 100)}%`;
    el.meterLeft.style.width = `${Math.round(levels.left * 100)}%`;
    el.meterRight.style.width = `${Math.round(levels.right * 100)}%`;
    radar.render(engine.currentVisualPos, engine.activeVoices.size > 0);

    // Update live progress bars & playing badges on pads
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

    // Update Test 8D button live state
    const testActive = progressMap.has('__spatial-test__');
    el.btnTestSpatial.classList.toggle('btn-playing', testActive);
    el.btnTestSpatial.textContent = testActive ? '■ Parar Teste 8D' : '🔊 Testar Efeito 8D no Fone';

    // Update Stop All button live counter
    const count = engine.activeVoices.size;
    el.btnStopAll.classList.toggle('has-active', count > 0);
    el.btnStopAll.textContent = count > 0 ? `■ PARAR TUDO (${count})` : '■ PARAR TUDO';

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
  if (running && !silent) {
    showToast('Motor de áudio 48kHz ativado!');
  }
  return running;
}

function isVirtualCableLabel(label) {
  return /cable input|voicemeeter|virtual/i.test(label || '');
}

async function refreshDevices() {
  const { inputs, outputs } = await engine.listDevices();

  el.selectMicInput.innerHTML = '';
  for (const d of inputs) {
    const opt = document.createElement('option');
    opt.value = d.deviceId;
    opt.textContent = d.label || `Microfone (${d.deviceId.slice(0, 6)})`;
    el.selectMicInput.appendChild(opt);
  }
  if (state.prefs.micInputId && inputs.some((d) => d.deviceId === state.prefs.micInputId)) {
    el.selectMicInput.value = state.prefs.micInputId;
  }

  el.selectVirtualOut.innerHTML = '';
  const noneOpt = document.createElement('option');
  noneOpt.value = '';
  noneOpt.textContent = '— Nenhum cabo virtual selecionado (somente no fone) —';
  el.selectVirtualOut.appendChild(noneOpt);

  let autoVirtualId = '';
  for (const d of outputs) {
    const opt = document.createElement('option');
    opt.value = d.deviceId;
    const isVirtual = isVirtualCableLabel(d.label);
    opt.textContent = `${isVirtual ? '★ ' : ''}${d.label || `Saída (${d.deviceId.slice(0, 6)})`}`;
    el.selectVirtualOut.appendChild(opt);
    if (isVirtual && !autoVirtualId) autoVirtualId = d.deviceId;
  }

  const savedVirtual = state.prefs.virtualOutId;
  const chosenVirtual = outputs.some((d) => d.deviceId === savedVirtual) ? savedVirtual : autoVirtualId;
  el.selectVirtualOut.value = chosenVirtual || '';

  el.selectMonitorOut.innerHTML = '';
  const defOpt = document.createElement('option');
  defOpt.value = '';
  defOpt.textContent = 'Saída Padrão do Windows (Seu Fone)';
  el.selectMonitorOut.appendChild(defOpt);
  for (const d of outputs) {
    const opt = document.createElement('option');
    opt.value = d.deviceId;
    opt.textContent = d.label || `Saída (${d.deviceId.slice(0, 6)})`;
    el.selectMonitorOut.appendChild(opt);
  }
  if (state.prefs.monitorOutId && outputs.some((d) => d.deviceId === state.prefs.monitorOutId)) {
    el.selectMonitorOut.value = state.prefs.monitorOutId;
  }

  syncVirtualCableUI();

  if (engine.initialized) {
    await engine.setVirtualMicSink(el.selectVirtualOut.value);
    await engine.setMonitorSink(el.selectMonitorOut.value);
  }
}

async function toggleMicPassthrough(nextState = !state.micEnabled) {
  try {
    await ensureAudioReady({ silent: true });
    await engine.setMicPassthrough(nextState, el.selectMicInput.value);
    state.micEnabled = nextState;
    syncMicUI();
    showToast(nextState ? 'Microfone LIGADO na saída virtual!' : 'Microfone DESLIGADO da saída virtual.');
  } catch (err) {
    state.micEnabled = false;
    syncMicUI();
    showToast(`Erro ao acessar microfone: ${err.message}`);
  }
}

async function toggleMicSelfMonitor(nextState = !state.micSelfMonitor) {
  try {
    await ensureAudioReady({ silent: true });
    await engine.setMicMonitor(nextState, el.selectMicInput.value);
    state.micSelfMonitor = nextState;
    syncMicUI();
    showToast(nextState ? 'Retorno da sua própria voz LIGADO no fone!' : 'Retorno da sua própria voz DESLIGADO.');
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
  showToast(nextState ? 'Retorno no seu fone LIGADO.' : 'Retorno no seu fone SILENCIADO (a call continua ouvindo).');
}

// Library & Pads
async function loadLibrary() {
  const res = await fetch('/api/sounds');
  const data = await res.json();
  state.pads = data.pads || [];
  renderCategories();
  renderPads();
}

function renderCategories() {
  const cats = ['Todos', ...new Set(state.pads.map((p) => p.category || 'Custom'))];
  if (!cats.includes(state.activeCategory)) state.activeCategory = 'Todos';

  el.categoryTabs.innerHTML = '';
  for (const cat of cats) {
    const btn = document.createElement('button');
    btn.className = `tab-btn ${cat === state.activeCategory ? 'active' : ''}`;
    btn.textContent = cat;
    btn.addEventListener('click', () => {
      state.activeCategory = cat;
      renderCategories();
      renderPads();
    });
    el.categoryTabs.appendChild(btn);
  }
}

function renderPads() {
  const filtered = state.activeCategory === 'Todos'
    ? state.pads
    : state.pads.filter((p) => p.category === state.activeCategory);

  el.padGrid.innerHTML = '';

  for (const pad of filtered) {
    const card = document.createElement('div');
    card.className = 'pad-card';
    card.style.setProperty('--pad-color', pad.color || '#8b5cf6');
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

    // When Overlap is OFF: clicking a playing pad STOPS it cleanly; clicking another switches to it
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

// Upload Modal + Batch Drag & Drop
let pendingUploadFile = null;
let previewObjectUrl = null;

function clearUploadPreview() {
  if (previewObjectUrl) {
    URL.revokeObjectURL(previewObjectUrl);
    previewObjectUrl = null;
  }
  el.uploadAudioPreview.pause();
  el.uploadAudioPreview.removeAttribute('src');
  el.uploadPreviewWrap.classList.add('hidden');
}

function setPendingUploadFile(file) {
  pendingUploadFile = file || null;
  clearUploadPreview();

  if (!file) {
    el.uploadFileLabel.textContent = 'Clique para escolher um arquivo (.mp3, .wav, .ogg, .m4a...) ou arraste aqui';
    el.btnSubmitUpload.disabled = true;
    return;
  }

  const sizeMb = (file.size / (1024 * 1024)).toFixed(2);
  el.uploadFileLabel.textContent = `Selecionado: ${file.name} (${sizeMb} MB)`;
  const cleanName = file.name.replace(/\.[^/.]+$/, '').slice(0, 48);
  if (!el.uploadPadName.value.trim() || el.uploadPadName.dataset.autoFilled === '1') {
    el.uploadPadName.value = cleanName;
    el.uploadPadName.dataset.autoFilled = '1';
  }

  previewObjectUrl = URL.createObjectURL(file);
  el.uploadAudioPreview.src = previewObjectUrl;
  el.uploadPreviewWrap.classList.remove('hidden');
  el.btnSubmitUpload.disabled = false;
}

function openUploadModal(preselectedFile = null) {
  el.uploadPadForm.reset();
  el.uploadPadCategory.value = state.activeCategory !== 'Todos' ? state.activeCategory : 'Custom';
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
    else {
      const err = await res.json().catch(() => ({}));
      showToast(err.error || `Falha ao enviar ${file.name}`);
    }
  }
  if (count > 0) {
    showToast(`${count} áudio(s) adicionado(s) ao Soundpad!`);
    await loadLibrary();
  }
}

// AI Female Voice (TTS)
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

async function speakTtsNow() {
  const text = el.ttsText.value.trim();
  if (!text) {
    showToast('Digite uma frase para a voz de IA falar.');
    return;
  }

  ttsAbortController?.abort();
  ttsAbortController = new AbortController();
  const { signal } = ttsAbortController;

  el.btnTtsSpeak.disabled = true;
  el.btnTtsSpeak.textContent = 'Gerando voz...';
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
    el.btnTtsSpeak.textContent = '🔊 Falando...';
    const voice = await engine.playArrayBuffer(audioArr, {
      volume: 1.05,
      spatialMode: el.selectTtsSpatial.value,
      padId: '__tts-live__',
      onEnded: () => {
        el.btnTtsSpeak.disabled = false;
        el.btnTtsSpeak.textContent = '▶ Falar Agora';
      }
    });
    if (!voice) {
      el.btnTtsSpeak.disabled = false;
      el.btnTtsSpeak.textContent = '▶ Falar Agora';
    }
  } catch (err) {
    if (err.name !== 'AbortError') showToast(err.message);
    el.btnTtsSpeak.disabled = false;
    el.btnTtsSpeak.textContent = '▶ Falar Agora';
  }
}

async function saveTtsAsPad() {
  const text = el.ttsText.value.trim();
  if (!text) {
    showToast('Digite uma frase antes de salvar como botão.');
    return;
  }

  el.btnTtsSavePad.disabled = true;
  el.btnTtsSavePad.textContent = 'Salvando...';
  try {
    const res = await fetch('/api/tts/save-pad', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text,
        voice: el.selectTtsVoice.value,
        rate: Number(el.rangeTtsRate.value),
        pitch: Number(el.rangeTtsPitch.value),
        spatialMode: el.selectTtsSpatial.value
      })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Falha ao salvar botão');

    showToast(`Fala IA salva como botão: "${data.name}"`);
    await loadLibrary();
  } catch (err) {
    showToast(err.message);
  } finally {
    el.btnTtsSavePad.disabled = false;
    el.btnTtsSavePad.textContent = '+ Salvar Botão';
  }
}

// Edit Modal
function openEditModal(pad) {
  el.editPadId.value = pad.id;
  el.editPadName.value = pad.name;
  el.editPadCategory.value = pad.category || 'Custom';
  el.editPadColor.value = pad.color || '#8b5cf6';
  el.editPadHotkey.value = pad.hotkey || '';
  el.editPadSpatial.value = pad.spatialMode || 'normal';
  el.editPadVolume.value = pad.volume ?? 1;
  el.valEditVolume.textContent = `${Math.round((pad.volume ?? 1) * 100)}%`;
  el.editModal.classList.remove('hidden');
}

function closeEditModal() {
  el.editModal.classList.add('hidden');
}

// Global Hotkeys SSE Stream
function connectEventStream() {
  const es = new EventSource('/api/events');

  es.addEventListener('connected', (ev) => {
    const data = JSON.parse(ev.data || '{}');
    syncHotkeysUI(data.hotkeys);
  });

  es.addEventListener('hotkey-status', (ev) => {
    const status = JSON.parse(ev.data || '{}');
    syncHotkeysUI(status);
  });

  es.addEventListener('hotkey', (ev) => {
    const data = JSON.parse(ev.data || '{}');
    if (data.type === 'stop-all') {
      stopEverything({ showFeedback: true });
      return;
    }
    if (data.type === 'pad' && data.padId) {
      const pad = state.pads.find((p) => p.id === data.padId);
      if (pad) triggerPad(pad);
    }
  });
}

// Local Keyboard Shortcuts (Esc stops all)
window.addEventListener('keydown', (e) => {
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
  if (e.code === 'Escape') {
    stopEverything({ showFeedback: true });
    return;
  }

  const parts = [];
  if (e.ctrlKey) parts.push('Ctrl');
  if (e.altKey) parts.push('Alt');
  if (e.shiftKey) parts.push('Shift');
  parts.push(e.code.replace(/^Digit/, '').replace(/^Key/, ''));
  const combo = parts.join('+');

  if (combo === 'Ctrl+Alt+Numpad0') {
    e.preventDefault();
    stopEverything({ showFeedback: true });
    return;
  }

  const match = state.pads.find((p) => p.hotkey && p.hotkey.toLowerCase() === combo.toLowerCase());
  if (match) {
    e.preventDefault();
    triggerPad(match);
  }
});

// Event Listeners
el.navTabDeck.addEventListener('click', () => switchView('deck'));
el.navTabAudio.addEventListener('click', () => switchView('audio'));
el.btnDockVirtualStatus.addEventListener('click', () => switchView('audio'));

el.btnAudioEngine.addEventListener('click', async () => {
  const running = await engine.toggleAudioEngine();
  syncAudioEngineUI();
  showToast(running ? 'Motor de áudio 48kHz ATIVADO!' : 'Motor de áudio PAUSADO.');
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

el.btnOverlapToggle.addEventListener('click', () => {
  state.allowOverlap = !state.allowOverlap;
  syncOverlapUI();
  showToast(state.allowOverlap ? 'Sobrepor sons ATIVADO (vários sons juntos).' : 'Modo 1 som por vez ATIVADO (clicar novamente para o som).');
});

function stopEverything({ showFeedback = true } = {}) {
  ttsAbortController?.abort();
  const hadActive = engine.stopAll();
  el.btnTtsSpeak.disabled = false;
  el.btnTtsSpeak.textContent = '▶ Falar Agora';
  if (showFeedback) {
    showToast(hadActive ? '■ Todos os sons foram parados!' : 'Nenhum som tocando no momento.');
  }
}

el.btnStopAll.addEventListener('click', () => stopEverything({ showFeedback: true }));

el.btnDockMic.addEventListener('click', () => toggleMicPassthrough());
el.btnMicSwitchCard.addEventListener('click', () => toggleMicPassthrough());
el.btnMicSelfMonitor.addEventListener('click', () => toggleMicSelfMonitor());

el.btnDockMonitor.addEventListener('click', () => toggleMonitor());
el.btnMonitorSwitchCard.addEventListener('click', () => toggleMonitor());

el.btnRefreshDevices.addEventListener('click', () => refreshDevices().then(() => showToast('Dispositivos atualizados!')));

el.selectMicInput.addEventListener('change', async () => {
  savePrefs({ micInputId: el.selectMicInput.value });
  if (state.micEnabled) {
    await toggleMicPassthrough(true);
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
  engine.setVolumes({ micGain: v });
});

el.rangeVirtualVol.addEventListener('input', () => {
  const v = Number(el.rangeVirtualVol.value);
  el.valVirtualVol.textContent = `${Math.round(v * 100)}%`;
  engine.setVolumes({ virtualSound: v });
});

el.rangeMonitorVol.addEventListener('input', () => {
  const v = Number(el.rangeMonitorVol.value);
  el.valMonitorVol.textContent = `${Math.round(v * 100)}%`;
  engine.setVolumes({ monitorSound: v });
});

el.btnTestVirtualCall.addEventListener('click', async () => {
  await ensureAudioReady({ silent: true });
  const tocToc = state.pads.find((p) => p.id === 'preset-toc-toc-8d') || state.pads[0];
  if (tocToc) {
    await triggerPad(tocToc);
    showToast('Tocando som de teste! Veja as barras ESQ e DIR na barra inferior.');
  } else {
    await engine.playSpatialTestTone();
  }
});

// Spatial 8D Events
el.spatialModeButtons.addEventListener('click', (e) => {
  const btn = e.target.closest('.mode-btn');
  if (!btn) return;
  setSpatialMode(btn.dataset.mode, { announce: true });
});

el.btnTestSpatial.addEventListener('click', async () => {
  if (engine.stopPad('__spatial-test__')) return;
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

// Upload Modal & Drag-and-Drop
el.btnOpenUploadModal.addEventListener('click', () => openUploadModal());
el.btnCloseUploadModal.addEventListener('click', closeUploadModal);
el.btnCancelUpload.addEventListener('click', closeUploadModal);
el.uploadModal.addEventListener('click', (e) => {
  if (e.target === el.uploadModal) closeUploadModal();
});
el.uploadFileInput.addEventListener('change', (e) => {
  const file = e.target.files?.[0];
  if (file) setPendingUploadFile(file);
});
el.uploadPadName.addEventListener('input', () => {
  el.uploadPadName.dataset.autoFilled = '0';
});
el.uploadPadVolume.addEventListener('input', () => {
  el.valUploadVolume.textContent = `${Math.round(Number(el.uploadPadVolume.value) * 100)}%`;
});
el.modalFileDrop.addEventListener('dragover', (e) => {
  e.preventDefault();
  el.modalFileDrop.classList.add('drag-active');
});
el.modalFileDrop.addEventListener('dragleave', () => {
  el.modalFileDrop.classList.remove('drag-active');
});
el.modalFileDrop.addEventListener('drop', (e) => {
  e.preventDefault();
  el.modalFileDrop.classList.remove('drag-active');
  const file = e.dataTransfer?.files?.[0];
  if (file) setPendingUploadFile(file);
});

el.uploadPadForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!pendingUploadFile) return;

  el.btnSubmitUpload.disabled = true;
  el.btnSubmitUpload.textContent = 'Enviando...';
  try {
    const form = new FormData();
    form.append('audio', pendingUploadFile);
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
    showToast(`"${data.name}" adicionado ao Soundpad!`);
  } catch (err) {
    showToast(err.message);
  } finally {
    el.btnSubmitUpload.disabled = !pendingUploadFile;
    el.btnSubmitUpload.textContent = '+ Adicionar ao Soundpad';
  }
});

el.dropZone.addEventListener('dragover', (e) => {
  e.preventDefault();
  el.dropOverlay.classList.remove('hidden');
});
el.dropZone.addEventListener('dragleave', (e) => {
  if (!el.dropZone.contains(e.relatedTarget)) {
    el.dropOverlay.classList.add('hidden');
  }
});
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

// TTS Events
el.selectTtsVoice.addEventListener('change', () => savePrefs({ ttsVoice: el.selectTtsVoice.value }));
el.rangeTtsRate.addEventListener('input', () => {
  const v = Number(el.rangeTtsRate.value);
  el.valTtsRate.textContent = v === 0 ? 'Normal' : `${v > 0 ? '+' : ''}${v}%`;
});
el.rangeTtsPitch.addEventListener('input', () => {
  const v = Number(el.rangeTtsPitch.value);
  el.valTtsPitch.textContent = v === 0 ? 'Natural' : `${v > 0 ? '+' : ''}${v} Hz`;
});
el.ttsText.addEventListener('keydown', (e) => {
  if (e.ctrlKey && e.key === 'Enter') {
    e.preventDefault();
    speakTtsNow();
  }
});
document.querySelectorAll('.chip[data-phrase]').forEach((chip) => {
  chip.addEventListener('click', () => {
    el.ttsText.value = chip.dataset.phrase;
  });
});
el.btnTtsSpeak.addEventListener('click', speakTtsNow);
el.btnTtsSavePad.addEventListener('click', saveTtsAsPad);

// Edit Modal Events
el.btnCloseModal.addEventListener('click', closeEditModal);
el.editModal.addEventListener('click', (e) => {
  if (e.target === el.editModal) closeEditModal();
});
el.editPadVolume.addEventListener('input', () => {
  el.valEditVolume.textContent = `${Math.round(Number(el.editPadVolume.value) * 100)}%`;
});
el.editPadForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = el.editPadId.value;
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
    closeEditModal();
    await loadLibrary();
    showToast('Botão atualizado!');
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
  syncOverlapUI();
  syncMicUI();
  syncMonitorUI();
  setSpatialMode('normal');

  await Promise.all([loadLibrary(), loadVoices()]);
  await refreshDevices().catch(() => {});
  // Auto-start Web Audio immediately (works out of the box in Electron!)
  await ensureAudioReady({ silent: true }).catch(() => syncAudioEngineUI());

  connectEventStream();
  startVisualLoop();

  const h = await fetch('/api/health').then((r) => r.json()).catch(() => null);
  if (h?.hotkeys) syncHotkeysUI(h.hotkeys);
}

boot();
