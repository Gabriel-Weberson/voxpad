/**
 * VoxPad Interactive Waveform Audio Trimmer (100% Web Audio API — Zero FFmpeg needed)
 *
 * Allows visual drag-to-trim of any uploaded MP3/WAV/OGG/M4A/FLAC file,
 * instant slice preview with live playhead, and client-side 16-bit PCM WAV export.
 */

function formatTime(sec) {
  const s = Math.max(0, Number(sec) || 0);
  const mins = Math.floor(s / 60);
  const rem = (s % 60).toFixed(1).padStart(4, '0');
  return `${mins}:${rem}`;
}

function encodeAudioBufferSliceToWav(audioBuffer, startSec, endSec) {
  const sampleRate = audioBuffer.sampleRate;
  const numChannels = Math.min(2, audioBuffer.numberOfChannels);
  const startSample = Math.max(0, Math.floor(startSec * sampleRate));
  const endSample = Math.min(audioBuffer.length, Math.ceil(endSec * sampleRate));
  const numFrames = Math.max(1, endSample - startSample);

  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const dataSize = numFrames * blockAlign;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeStr = (offset, str) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  const channels = [];
  for (let ch = 0; ch < numChannels; ch++) {
    channels.push(audioBuffer.getChannelData(ch));
  }

  // Tiny 4ms anti-click fade in/out on cut boundaries
  const fadeSamples = Math.min(Math.floor(sampleRate * 0.004), Math.floor(numFrames / 4));

  let offset = 44;
  for (let i = 0; i < numFrames; i++) {
    let env = 1;
    if (fadeSamples > 0) {
      if (i < fadeSamples) env = i / fadeSamples;
      else if (i > numFrames - fadeSamples) env = (numFrames - i) / fadeSamples;
    }
    const idx = startSample + i;
    for (let ch = 0; ch < numChannels; ch++) {
      const sample = Math.max(-1, Math.min(1, (channels[ch][idx] || 0) * env));
      view.setInt16(offset, sample < 0 ? Math.round(sample * 32768) : Math.round(sample * 32767), true);
      offset += 2;
    }
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

export class AudioTrimmer {
  constructor({ canvas, startSlider, endSlider, startLabel, endLabel, durationLabel, playBtn, resetBtn }) {
    this.canvas = canvas;
    this.ctx2d = canvas.getContext('2d');
    this.startSlider = startSlider;
    this.endSlider = endSlider;
    this.startLabel = startLabel;
    this.endLabel = endLabel;
    this.durationLabel = durationLabel;
    this.playBtn = playBtn;
    this.resetBtn = resetBtn;

    this.audioCtx = null;
    this.audioBuffer = null;
    this.peaks = [];
    this.duration = 0;
    this.startSec = 0;
    this.endSec = 0;

    this.previewSource = null;
    this.previewStartWallMs = 0;
    this.previewStartOffset = 0;
    this.previewRaf = null;
    this.dragTarget = null;

    this._bindEvents();
  }

  _ensureCtx() {
    if (!this.audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      this.audioCtx = new Ctx();
    }
    if (this.audioCtx.state === 'suspended') {
      this.audioCtx.resume().catch(() => {});
    }
    return this.audioCtx;
  }

  async loadFile(file) {
    this.stopPreview();
    this.audioBuffer = null;
    this.peaks = [];
    if (!file) return false;

    const ctx = this._ensureCtx();
    const arrayBuf = await file.arrayBuffer();
    this.audioBuffer = await ctx.decodeAudioData(arrayBuf.slice(0));
    this.duration = this.audioBuffer.duration || 0.1;
    this.startSec = 0;
    this.endSec = this.duration;

    this._computePeaks(160);
    this._syncControls();
    this.render();
    return true;
  }

  clear() {
    this.stopPreview();
    this.audioBuffer = null;
    this.peaks = [];
    this.duration = 0;
    this.startSec = 0;
    this.endSec = 0;
  }

  isTrimmed() {
    if (!this.audioBuffer || this.duration <= 0) return false;
    return this.startSec > 0.05 || this.endSec < this.duration - 0.05;
  }

  exportFile(originalFile) {
    if (!this.audioBuffer || !this.isTrimmed()) {
      return originalFile;
    }
    const wavBlob = encodeAudioBufferSliceToWav(this.audioBuffer, this.startSec, this.endSec);
    const baseName = (originalFile?.name || 'audio').replace(/\.[^/.]+$/, '');
    return new File([wavBlob], `${baseName}-recorte.wav`, { type: 'audio/wav' });
  }

  _computePeaks(barCount) {
    const data = this.audioBuffer.getChannelData(0);
    const step = Math.max(1, Math.floor(data.length / barCount));
    const peaks = [];
    let maxPeak = 0.01;
    for (let i = 0; i < barCount; i++) {
      let peak = 0;
      const start = i * step;
      const end = Math.min(data.length, start + step);
      for (let j = start; j < end; j++) {
        const v = Math.abs(data[j]);
        if (v > peak) peak = v;
      }
      peaks.push(peak);
      if (peak > maxPeak) maxPeak = peak;
    }
    this.peaks = peaks.map((p) => Math.max(0.06, p / maxPeak));
  }

  _syncControls() {
    const dur = Math.max(0.1, this.duration);
    this.startSlider.min = '0';
    this.startSlider.max = dur.toFixed(2);
    this.startSlider.step = '0.05';
    this.startSlider.value = this.startSec.toFixed(2);

    this.endSlider.min = '0';
    this.endSlider.max = dur.toFixed(2);
    this.endSlider.step = '0.05';
    this.endSlider.value = this.endSec.toFixed(2);

    this.startLabel.textContent = formatTime(this.startSec);
    this.endLabel.textContent = formatTime(this.endSec);
    const sliceLen = Math.max(0.1, this.endSec - this.startSec);
    this.durationLabel.textContent = `${sliceLen.toFixed(1)}s selecionado`;
  }

  togglePreview() {
    if (this.previewSource) {
      this.stopPreview();
      return;
    }
    if (!this.audioBuffer) return;

    const ctx = this._ensureCtx();
    const src = ctx.createBufferSource();
    src.buffer = this.audioBuffer;
    src.connect(ctx.destination);

    const offset = Math.max(0, this.startSec);
    const len = Math.max(0.1, this.endSec - this.startSec);

    this.previewSource = src;
    this.previewStartOffset = offset;
    this.previewStartWallMs = performance.now();
    this.playBtn.textContent = '■ Parar Trecho';
    this.playBtn.classList.add('btn-playing');

    src.onended = () => {
      if (this.previewSource === src) {
        this.stopPreview();
      }
    };

    src.start(0, offset, len);
    this._animatePlayhead();
  }

  stopPreview() {
    if (this.previewRaf) {
      cancelAnimationFrame(this.previewRaf);
      this.previewRaf = null;
    }
    if (this.previewSource) {
      try {
        this.previewSource.onended = null;
        this.previewSource.stop();
        this.previewSource.disconnect();
      } catch {}
      this.previewSource = null;
    }
    if (this.playBtn) {
      this.playBtn.textContent = '▶ Ouvir Trecho';
      this.playBtn.classList.remove('btn-playing');
    }
    this.render();
  }

  _animatePlayhead() {
    if (!this.previewSource) return;
    const elapsed = (performance.now() - this.previewStartWallMs) / 1000;
    const pos = Math.min(this.endSec, this.previewStartOffset + elapsed);
    this.render(pos);
    this.previewRaf = requestAnimationFrame(() => this._animatePlayhead());
  }

  _bindEvents() {
    this.startSlider.addEventListener('input', () => {
      const val = Number(this.startSlider.value);
      this.startSec = Math.max(0, Math.min(val, this.endSec - 0.15));
      this.stopPreview();
      this._syncControls();
      this.render();
    });

    this.endSlider.addEventListener('input', () => {
      const val = Number(this.endSlider.value);
      this.endSec = Math.min(this.duration, Math.max(val, this.startSec + 0.15));
      this.stopPreview();
      this._syncControls();
      this.render();
    });

    this.playBtn.addEventListener('click', () => this.togglePreview());

    this.resetBtn.addEventListener('click', () => {
      this.stopPreview();
      this.startSec = 0;
      this.endSec = this.duration;
      this._syncControls();
      this.render();
    });

    const secFromPointer = (e) => {
      const rect = this.canvas.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
      return ratio * this.duration;
    };

    this.canvas.addEventListener('pointerdown', (e) => {
      if (!this.audioBuffer) return;
      const clickedSec = secFromPointer(e);
      const distStart = Math.abs(clickedSec - this.startSec);
      const distEnd = Math.abs(clickedSec - this.endSec);
      this.dragTarget = distStart <= distEnd ? 'start' : 'end';
      this.canvas.setPointerCapture(e.pointerId);
      this.stopPreview();
      this._applyDrag(clickedSec);
    });

    this.canvas.addEventListener('pointermove', (e) => {
      if (!this.dragTarget || !this.audioBuffer) return;
      this._applyDrag(secFromPointer(e));
    });

    const endDrag = () => {
      this.dragTarget = null;
    };
    this.canvas.addEventListener('pointerup', endDrag);
    this.canvas.addEventListener('pointercancel', endDrag);
  }

  _applyDrag(sec) {
    if (this.dragTarget === 'start') {
      this.startSec = Math.max(0, Math.min(sec, this.endSec - 0.15));
    } else if (this.dragTarget === 'end') {
      this.endSec = Math.min(this.duration, Math.max(sec, this.startSec + 0.15));
    }
    this._syncControls();
    this.render();
  }

  render(playheadSec = null) {
    const dpr = window.devicePixelRatio || 1;
    const width = this.canvas.clientWidth || 440;
    const height = this.canvas.clientHeight || 86;

    if (this.canvas.width !== Math.floor(width * dpr) || this.canvas.height !== Math.floor(height * dpr)) {
      this.canvas.width = Math.floor(width * dpr);
      this.canvas.height = Math.floor(height * dpr);
    }

    const ctx = this.ctx2d;
    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, width, height);

    // Background
    ctx.fillStyle = '#080b12';
    ctx.fillRect(0, 0, width, height);

    if (!this.peaks.length || this.duration <= 0) {
      ctx.restore();
      return;
    }

    const startX = (this.startSec / this.duration) * width;
    const endX = (this.endSec / this.duration) * width;

    // Highlight selected region
    ctx.fillStyle = 'rgba(139, 92, 246, 0.16)';
    ctx.fillRect(startX, 0, Math.max(2, endX - startX), height);

    // Waveform bars
    const barW = width / this.peaks.length;
    const midY = height / 2;
    const maxH = height * 0.42;

    for (let i = 0; i < this.peaks.length; i++) {
      const x = i * barW;
      const h = this.peaks[i] * maxH;
      const inside = x + barW >= startX && x <= endX;
      ctx.fillStyle = inside ? '#a78bfa' : 'rgba(148, 163, 184, 0.25)';
      ctx.fillRect(x + 0.5, midY - h, Math.max(1.2, barW - 1.2), h * 2);
    }

    // Dim excluded regions slightly
    ctx.fillStyle = 'rgba(6, 8, 13, 0.55)';
    ctx.fillRect(0, 0, startX, height);
    ctx.fillRect(endX, 0, width - endX, height);

    // Start & End handles
    const drawHandle = (x, color) => {
      ctx.fillStyle = color;
      ctx.fillRect(x - 1.5, 0, 3, height);
      ctx.beginPath();
      ctx.arc(x, 10, 5.5, 0, Math.PI * 2);
      ctx.fill();
    };
    drawHandle(Math.max(3, startX), '#10b981');
    drawHandle(Math.min(width - 3, endX), '#06b6d4');

    // Live playhead cursor
    if (playheadSec !== null) {
      const px = (playheadSec / this.duration) * width;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(px - 1, 0, 2, height);
    }

    ctx.restore();
  }
}
