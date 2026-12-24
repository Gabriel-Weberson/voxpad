import { VoxAudioEngine } from './audio-engine.js';
import { SpatialRadar } from './radar-canvas.js';

const STORAGE_KEY = 'voxpad8d.prefs.v1';

const SPATIAL_LABELS = {
  normal: 'Normal',
  orbit: '8D 360°',
  pingpong: 'Esq ↔ Dir',
  left: 'Só Esq',
  right: 'Só Dir',
  door: 'Porta',
  manual: 'Manual'
};

const engine = new VoxAudioEngine();

const state = {
  pads: [],
  activeCategory: 'Todos',
  playingPadIds: new Set(),
  prefs: loadPrefs()
};

const el = {
  btnInitAudio: document.getElementById('btnInitAudio'),
  btnStopAll: document.getElementById('btnStopAll'),
  hotkeyBadge: document.getElementById('hotkeyBadge'),
  btnRefreshDevices: document.getElementById('btnRefreshDevices'),
  selectMicInput: document.getElementById('selectMicInput'),
  toggleMicPassthrough: document.getElementById('toggleMicPassthrough'),
  rangeMicGain: document.getElementById('rangeMicGain'),
  valMicGain: document.getElementById('valMicGain'),
  selectVirtualOut: document.getElementById('selectVirtualOut'),
  virtualOutHint: document.getElementById('virtualOutHint'),
  rangeVirtualVol: document.getElementById('rangeVirtualVol'),
  valVirtualVol: document.getElementById('valVirtualVol'),
  selectMonitorOut: document.getElementById('selectMonitorOut'),
  rangeMonitorVol: document.getElementById('rangeMonitorVol'),
  valMonitorVol: document.getElementById('valMonitorVol'),
  meterMic: document.getElementById('meterMic'),
  meterLeft: document.getElementById('meterLeft'),
  meterRight: document.getElementById('meterRight'),
  categoryTabs: document.getElementById('categoryTabs'),
  padGrid: document.getElementById('padGrid'),
  dropZone: document.getElementById('dropZone'),
  dropOverlay: document.getElementById('dropOverlay'),
  btnOpenUploadModal: document.getElementById('btnOpenUploadModal'),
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
  btnRestorePresets: document.getElementById('btnRestorePresets'),
  spatialRadar: document.getElementById('spatialRadar'),
  spatialModeButtons: document.getElementById('spatialModeButtons'),
  toggleSpatialOverride: document.getElementById('toggleSpatialOverride'),
  rangeOrbitSpeed: document.getElementById('rangeOrbitSpeed'),
  valOrbitSpeed: document.getElementById('valOrbitSpeed'),
  rangeReverbWet: document.getElementById('rangeReverbWet'),
  valReverbWet: document.getElementById('valReverbWet'),
  selectTtsVoice: document.getElementById('selectTtsVoice'),
  ttsText: document.getElementById('ttsText'),
  rangeTtsRate: document.getElementById('rangeTtsRate'),
  valTtsRate: document.getElementById('valTtsRate'),
  rangeTtsPitch: document.getElementById('rangeTtsPitch'),
  valTtsPitch: document.getElementById('valTtsPitch'),
  selectTtsSpatial: document.getElementById('selectTtsSpatial'),
  btnTtsSpeak: document.getElementById('btnTtsSpeak'),
  btnTtsSavePad: document.getElementById('btnTtsSavePad'),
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
  toastTimer = setTimeout(() => el.toast.classList.add('hidden'), 3200);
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

// Spatial Radar Setup
const radar = new SpatialRadar(el.spatialRadar, {
  onManualMove: (pos) => {
    setGlobalSpatialMode('manual');
    engine.setSpatialConfig({ manualPos: pos, override: true });
    el.toggleSpatialOverride.checked = true;
  }
});

function setGlobalSpatialMode(mode) {
  engine.setSpatialConfig({ mode });
  for (const btn of el.spatialModeButtons.querySelectorAll('.mode-btn')) {
    btn.classList.toggle('active', btn.dataset.mode === mode);
  }
}

// Render Loop (Radar + VU Meters)
function startVisualLoop() {
  const frame = () => {
    const levels = engine.getLevels();
    el.meterMic.style.width = `${Math.round(levels.mic * 100)}%`;
    el.meterLeft.style.width = `${Math.round(levels.left * 100)}%`;
    el.meterRight.style.width = `${Math.round(levels.right * 100)}%`;
    radar.render(engine.currentVisualPos, engine.activeVoices.size > 0);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

// Audio Engine Activation & Device Discovery
async function activateAudio() {
  await engine.init();
  el.btnInitAudio.textContent = '● Motor de Áudio Ativo';
  el.btnInitAudio.classList.remove('btn-primary');
  el.btnInitAudio.classList.add('btn-secondary');

  engine.setVolumes({
    virtualSound: Number(el.rangeVirtualVol.value),
    monitorSound: Number(el.rangeMonitorVol.value),
    micGain: Number(el.rangeMicGain.value)
  });

  await refreshDevices();
}

function isVirtualCableLabel(label) {
  return /cable input|voicemeeter|virtual/i.test(label || '');
}

async function refreshDevices() {
  const { inputs, outputs } = await engine.listDevices();

  // Populate Mic Inputs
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

  // Populate Virtual Mic Output
  el.selectVirtualOut.innerHTML = '';
  const noneOpt = document.createElement('option');
  noneOpt.value = '';
  noneOpt.textContent = '— Nenhum cabo virtual selecionado (só monitor) —';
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

  if (autoVirtualId) {
    el.virtualOutHint.textContent = 'Cabo virtual detectado!';
  } else {
    el.virtualOutHint.textContent = 'Instale VoiceMeeter ou VB-Cable';
  }

  // Populate Local Monitor Output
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

  if (engine.initialized) {
    await engine.setVirtualMicSink(el.selectVirtualOut.value);
    await engine.setMonitorSink(el.selectMonitorOut.value);
  }
}

// Library & Pads Rendering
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
    card.className = `pad-card ${state.playingPadIds.has(pad.id) ? 'playing' : ''}`;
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
        <span class="pad-badge ${isSpatial ? 'spatial-active' : ''}">${escapeHtml(spatialLabel)}</span>
        ${pad.hotkey ? `<span class="pad-badge">${escapeHtml(shortHotkey(pad.hotkey))}</span>` : ''}
      </div>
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

  // Always show quick "+ Add Audio" card on the deck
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
    if (!engine.initialized) await activateAudio();

    state.playingPadIds.add(pad.id);
    updatePadPlayingClass(pad.id, true);

    await engine.playUrl(pad.url, {
      volume: Number(pad.volume) || 1.0,
      spatialMode: pad.spatialMode || 'normal',
      padId: pad.id,
      onEnded: () => {
        const stillActive = [...engine.activeVoices].some((v) => v.padId === pad.id);
        if (!stillActive) {
          state.playingPadIds.delete(pad.id);
          updatePadPlayingClass(pad.id, false);
        }
      }
    });
  } catch (err) {
    state.playingPadIds.delete(pad.id);
    updatePadPlayingClass(pad.id, false);
    showToast(`Erro ao tocar: ${err.message}`);
  }
}

function updatePadPlayingClass(padId, isPlaying) {
  const card = el.padGrid.querySelector(`[data-pad-id="${CSS.escape(padId)}"]`);
  if (card) card.classList.toggle('playing', isPlaying);
}

// File Upload Modal (single file with preview + full metadata) & Batch Drag-and-Drop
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
  el.uploadFileLabel.textContent = `Arquivo selecionado: ${file.name} (${sizeMb} MB)`;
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
  if (state.prefs.ttsVoice) {
    el.selectTtsVoice.value = state.prefs.ttsVoice;
  }
}

async function speakTtsNow() {
  const text = el.ttsText.value.trim();
  if (!text) {
    showToast('Digite uma frase para a voz de IA falar.');
    return;
  }

  el.btnTtsSpeak.disabled = true;
  el.btnTtsSpeak.textContent = 'Gerando voz...';
  try {
    if (!engine.initialized) await activateAudio();
    const res = await fetch('/api/tts/speak', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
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
    await engine.playArrayBuffer(audioArr, {
      volume: 1.05,
      spatialMode: el.selectTtsSpatial.value
    });
  } catch (err) {
    showToast(err.message);
  } finally {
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

// Global Hotkeys SSE Listener (works even when Valorant is in focus!)
function connectEventStream() {
  const es = new EventSource('/api/events');

  es.addEventListener('connected', (ev) => {
    const data = JSON.parse(ev.data || '{}');
    updateHotkeyBadge(data.hotkeys);
  });

  es.addEventListener('hotkey', (ev) => {
    const data = JSON.parse(ev.data || '{}');
    if (data.type === 'stop-all') {
      engine.stopAll();
      state.playingPadIds.clear();
      renderPads();
      showToast('Todos os sons parados (Hotkey Global)');
      return;
    }
    if (data.type === 'pad' && data.padId) {
      const pad = state.pads.find((p) => p.id === data.padId);
      if (pad) triggerPad(pad);
    }
  });
}

function updateHotkeyBadge(status) {
  if (status?.active) {
    el.hotkeyBadge.className = 'status-pill status-ok';
    el.hotkeyBadge.innerHTML = `<span class="dot"></span> Hotkeys Globais (${status.count})`;
  } else {
    el.hotkeyBadge.className = 'status-pill status-neutral';
    el.hotkeyBadge.innerHTML = `<span class="dot"></span> Hotkeys Locais`;
  }
}

// Local Browser Hotkeys (fallback when window is focused)
window.addEventListener('keydown', (e) => {
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
  if (e.code === 'Escape') {
    engine.stopAll();
    state.playingPadIds.clear();
    renderPads();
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
    engine.stopAll();
    state.playingPadIds.clear();
    renderPads();
    return;
  }

  const match = state.pads.find((p) => p.hotkey && p.hotkey.toLowerCase() === combo.toLowerCase());
  if (match) {
    e.preventDefault();
    triggerPad(match);
  }
});

// Event Wiring
el.btnInitAudio.addEventListener('click', () => activateAudio().then(() => showToast('Motor de áudio 48kHz ativado!')));

el.btnStopAll.addEventListener('click', () => {
  engine.stopAll();
  state.playingPadIds.clear();
  renderPads();
});

el.btnRefreshDevices.addEventListener('click', () => refreshDevices().then(() => showToast('Lista de dispositivos atualizada.')));

el.selectMicInput.addEventListener('change', async () => {
  savePrefs({ micInputId: el.selectMicInput.value });
  if (el.toggleMicPassthrough.checked) {
    await activateAudio();
    await engine.setMicPassthrough(true, el.selectMicInput.value);
  }
});

el.toggleMicPassthrough.addEventListener('change', async () => {
  try {
    await activateAudio();
    await engine.setMicPassthrough(el.toggleMicPassthrough.checked, el.selectMicInput.value);
    showToast(el.toggleMicPassthrough.checked ? 'Microfone roteado para a saída virtual.' : 'Passthrough do microfone desativado.');
  } catch (err) {
    el.toggleMicPassthrough.checked = false;
    showToast(`Erro ao acessar microfone: ${err.message}`);
  }
});

el.selectVirtualOut.addEventListener('change', async () => {
  savePrefs({ virtualOutId: el.selectVirtualOut.value });
  await activateAudio();
  await engine.setVirtualMicSink(el.selectVirtualOut.value);
});

el.selectMonitorOut.addEventListener('change', async () => {
  savePrefs({ monitorOutId: el.selectMonitorOut.value });
  await activateAudio();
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

// Spatial UI Events
el.spatialModeButtons.addEventListener('click', (e) => {
  const btn = e.target.closest('.mode-btn');
  if (!btn) return;
  setGlobalSpatialMode(btn.dataset.mode);
  if (btn.dataset.mode !== 'normal') {
    el.toggleSpatialOverride.checked = true;
    engine.setSpatialConfig({ override: true });
  }
});

el.toggleSpatialOverride.addEventListener('change', () => {
  engine.setSpatialConfig({ override: el.toggleSpatialOverride.checked });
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
  if (!pendingUploadFile) {
    showToast('Selecione um arquivo de áudio primeiro.');
    return;
  }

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
  if (files.length === 1) {
    openUploadModal(files[0]);
  } else {
    await uploadBatchFiles(files);
  }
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
  el.valTtsRate.textContent = `${v > 0 ? '+' : ''}${v}%`;
});
el.rangeTtsPitch.addEventListener('input', () => {
  const v = Number(el.rangeTtsPitch.value);
  el.valTtsPitch.textContent = `${v > 0 ? '+' : ''}${v} Hz`;
});
document.querySelectorAll('.chip[data-phrase]').forEach((chip) => {
  chip.addEventListener('click', () => {
    el.ttsText.value = chip.dataset.phrase;
  });
});
el.btnTtsSpeak.addEventListener('click', speakTtsNow);
el.btnTtsSavePad.addEventListener('click', saveTtsAsPad);

// Modal Events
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
  await Promise.all([loadLibrary(), loadVoices()]);
  await refreshDevices().catch(() => {});
  connectEventStream();
  startVisualLoop();

  // Check health once to refresh hotkey badge
  const h = await fetch('/api/health').then((r) => r.json()).catch(() => null);
  if (h?.hotkeys) updateHotkeyBadge(h.hotkeys);
}

boot();
