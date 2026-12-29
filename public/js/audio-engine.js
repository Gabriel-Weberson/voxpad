/**
 * VoxPad 3.0 — Real-Time Web Audio Dual-AudioContext DSP & 8D Spatialization Engine
 *
 * Uses two independent hardware-clocked AudioContexts with native AudioContext.setSinkId()
 * instead of MediaStreamAudioDestinationNode -> <audio> elements.
 * This completely eliminates Chromium's WebRTC/WSOLA clock-drift slowdown and metallic reverb
 * artifacts when routing simultaneously to headphones and VB-Cable (CABLE Input).
 */

export class VoxAudioEngine {
  constructor() {
    this.ctx = null; // Primary / Monitor AudioContext (headphones)
    this.virtualCtx = null; // Dedicated Virtual Cable AudioContext (CABLE Input)
    this.initialized = false;

    // Monitor bus (this.ctx)
    this.monitorBus = null;
    this.monitorMasterGain = null;
    this.soundToMonitorGain = null;
    this.monitorReverbConvolver = null;
    this.monitorReverbOutGain = null;

    // Virtual mic bus (this.virtualCtx)
    this.virtualMicBus = null;
    this.virtualMasterGain = null;
    this.soundToVirtualGain = null;
    this.virtualReverbConvolver = null;
    this.virtualReverbOutGain = null;

    // Dedicated Preview-Only AudioContext (e.g., TTS test output — NEVER routes to virtual cable)
    this.previewCtx = null;
    this.previewMasterGain = null;
    this.previewReverbConvolver = null;
    this.previewReverbOutGain = null;
    this.previewSinkId = null;

    // Mic passthrough & optional self-monitor
    this.micStream = null;
    this.virtualMicSource = null;
    this.monitorMicSource = null;
    this.virtualMicGain = null;
    this.monitorMicGain = null;
    this.micAnalyser = null;
    this.micPassthroughEnabled = false;
    this.micMonitorEnabled = false;
    this.micDeviceId = '';

    this.playGeneration = 0;

    // Volumes & mute state (default: do NOT hear soundpad effects in local headphones)
    this.monitorMuted = true;
    this.monitorVolume = 0.85;
    this.virtualVolume = 0.95;
    this.micGainValue = 1.0;

    // Stereo L/R metering
    this.leftAnalyser = null;
    this.rightAnalyser = null;

    // Active playback voices & decoded buffer caches
    this.activeVoices = new Set();
    this.bufferCache = new Map();

    // Spatial engine live state
    this.spatialOverride = false;
    this.globalSpatialMode = 'normal';
    this.orbitSpeedHz = 0.4;
    this.reverbWet = 0.24;
    this.manualPos = { x: 0, z: -1 };
    this.currentVisualPos = { x: 0, z: -1 };

    // Selected output device IDs & active sink tracking
    this.virtualMicSinkId = '';
    this.monitorSinkId = '';
    this._appliedVirtualSinkId = null;
    this._appliedMonitorSinkId = null;
    this._virtualSinkReady = false;

    this._rafId = null;
    this._startTime = performance.now();
  }

  _configureListener(ctx) {
    const listener = ctx.listener;
    if (listener.positionX) {
      listener.positionX.value = 0;
      listener.positionY.value = 0;
      listener.positionZ.value = 0;
      listener.forwardX.value = 0;
      listener.forwardY.value = 0;
      listener.forwardZ.value = -1;
      listener.upX.value = 0;
      listener.upY.value = 1;
      listener.upZ.value = 0;
    }
  }

  _createRoomImpulse(ctx, durationSec = 1.25, decay = 3.0) {
    const rate = ctx.sampleRate;
    const len = Math.floor(rate * durationSec);
    const impulse = ctx.createBuffer(2, len, rate);
    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const t = i / len;
        const env = Math.pow(1 - t, decay);
        const white = (Math.random() * 2 - 1) * env;
        lp += 0.34 * (white - lp);
        data[i] = lp * 0.72;
      }
    }
    return impulse;
  }

  _cloneBufferForContext(srcBuffer, targetCtx) {
    const numCh = srcBuffer.numberOfChannels;
    const dst = targetCtx.createBuffer(numCh, srcBuffer.length, srcBuffer.sampleRate);
    for (let ch = 0; ch < numCh; ch++) {
      dst.copyToChannel(srcBuffer.getChannelData(ch), ch);
    }
    return dst;
  }

  supportsSetSinkId() {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    return Boolean(AudioCtx && typeof AudioCtx.prototype.setSinkId === 'function');
  }

  async init() {
    if (this.initialized && this.ctx) {
      if (this.ctx.state === 'suspended') {
        await this.ctx.resume().catch(() => {});
      }
      if (this.virtualCtx && this.virtualCtx.state === 'suspended') {
        await this.virtualCtx.resume().catch(() => {});
      }
      return this.ctx.state === 'running';
    }

    const AudioCtx = window.AudioContext || window.webkitAudioContext;

    // 1) Monitor AudioContext (Headphones / Default Windows Playback)
    this.ctx = new AudioCtx({ latencyHint: 'interactive', sampleRate: 48000 });
    this._configureListener(this.ctx);

    this.monitorBus = this.ctx.createGain();
    this.monitorBus.gain.value = 1.0;

    this.monitorMasterGain = this.ctx.createGain();
    this.monitorMasterGain.gain.value = 1.0;

    this.soundToMonitorGain = this.ctx.createGain();
    this.soundToMonitorGain.gain.value = this.monitorVolume;
    this.soundToMonitorGain.connect(this.monitorBus);

    // Meter on monitor bus BEFORE mute gate so ESQ/DIR meters stay active even with FONE: MUDO
    const splitter = this.ctx.createChannelSplitter(2);
    this.leftAnalyser = this.ctx.createAnalyser();
    this.rightAnalyser = this.ctx.createAnalyser();
    this.leftAnalyser.fftSize = 256;
    this.rightAnalyser.fftSize = 256;

    const monLimiter = this.ctx.createDynamicsCompressor();
    monLimiter.threshold.value = -3;
    monLimiter.knee.value = 12;
    monLimiter.ratio.value = 8;
    monLimiter.attack.value = 0.003;
    monLimiter.release.value = 0.12;

    this.monitorMuteGain = this.ctx.createGain();
    this.monitorMuteGain.gain.value = this.monitorMuted ? 0 : 1;

    this.monitorBus.connect(monLimiter);
    monLimiter.connect(splitter);
    splitter.connect(this.leftAnalyser, 0);
    splitter.connect(this.rightAnalyser, 1);
    monLimiter.connect(this.monitorMuteGain);
    this.monitorMuteGain.connect(this.monitorMasterGain);
    this.monitorMasterGain.connect(this.ctx.destination);

    // Room reverb for Monitor spatial modes ONLY
    this.monitorReverbConvolver = this.ctx.createConvolver();
    this.monitorReverbConvolver.buffer = this._createRoomImpulse(this.ctx, 1.25, 3.0);
    this.monitorReverbOutGain = this.ctx.createGain();
    this.monitorReverbOutGain.gain.value = 1.0;
    this.monitorReverbConvolver.connect(this.monitorReverbOutGain);
    this.monitorReverbOutGain.connect(this.soundToMonitorGain);

    // Mic monitor gain & analyser
    this.monitorMicGain = this.ctx.createGain();
    this.monitorMicGain.gain.value = this.micGainValue;
    this.micAnalyser = this.ctx.createAnalyser();
    this.micAnalyser.fftSize = 256;
    this.monitorMicGain.connect(this.micAnalyser);

    // 2) Dedicated Virtual Cable AudioContext (CABLE Input -> Discord & Valorant)
    // Starts muted (virtualMasterGain=0) until setSinkId(CABLE Input) succeeds so it NEVER leaks to headphones!
    if (this.supportsSetSinkId()) {
      this.virtualCtx = new AudioCtx({ latencyHint: 'interactive', sampleRate: 48000 });
      this._configureListener(this.virtualCtx);

      this.virtualMicBus = this.virtualCtx.createGain();
      this.virtualMicBus.gain.value = 1.0;

      const virtLimiter = this.virtualCtx.createDynamicsCompressor();
      virtLimiter.threshold.value = -3;
      virtLimiter.knee.value = 12;
      virtLimiter.ratio.value = 8;
      virtLimiter.attack.value = 0.003;
      virtLimiter.release.value = 0.12;

      this.virtualMasterGain = this.virtualCtx.createGain();
      this.virtualMasterGain.gain.value = 0.0; // Unmuted only after setSinkId succeeds

      this.soundToVirtualGain = this.virtualCtx.createGain();
      this.soundToVirtualGain.gain.value = this.virtualVolume;
      this.soundToVirtualGain.connect(this.virtualMicBus);

      this.virtualMicBus.connect(virtLimiter);
      virtLimiter.connect(this.virtualMasterGain);
      this.virtualMasterGain.connect(this.virtualCtx.destination);

      this.virtualReverbConvolver = this.virtualCtx.createConvolver();
      this.virtualReverbConvolver.buffer = this._createRoomImpulse(this.virtualCtx, 1.25, 3.0);
      this.virtualReverbOutGain = this.virtualCtx.createGain();
      this.virtualReverbOutGain.gain.value = 1.0;
      this.virtualReverbConvolver.connect(this.virtualReverbOutGain);
      this.virtualReverbOutGain.connect(this.soundToVirtualGain);

      this.virtualMicGain = this.virtualCtx.createGain();
      this.virtualMicGain.gain.value = this.micGainValue;
    }

    if (this.ctx.state === 'suspended') {
      await this.ctx.resume().catch(() => {});
    }
    if (this.virtualCtx && this.virtualCtx.state === 'suspended') {
      await this.virtualCtx.resume().catch(() => {});
    }

    this.initialized = true;
    await this.applyOutputSinks();
    this._startSpatialLoop();
    return this.ctx.state === 'running';
  }

  isRunning() {
    return Boolean(this.initialized && this.ctx && this.ctx.state === 'running');
  }

  async toggleAudioEngine() {
    if (!this.initialized || !this.ctx) {
      return await this.init();
    }
    if (this.ctx.state === 'running') {
      this.stopAll();
      await this.ctx.suspend().catch(() => {});
      if (this.virtualCtx) await this.virtualCtx.suspend().catch(() => {});
      return false;
    } else {
      await this.ctx.resume().catch(() => {});
      if (this.virtualCtx) await this.virtualCtx.resume().catch(() => {});
      return true;
    }
  }

  async listDevices() {
    try {
      const current = await navigator.mediaDevices.enumerateDevices();
      const hasLabels = current.some((d) => d.label && d.label.length > 0);
      if (!hasLabels) {
        const tempStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        tempStream.getTracks().forEach((t) => t.stop());
      }
    } catch {
      // Ignore permission rejection
    }

    const devices = await navigator.mediaDevices.enumerateDevices();
    return {
      inputs: devices.filter((d) => d.kind === 'audioinput'),
      outputs: devices.filter((d) => d.kind === 'audiooutput')
    };
  }

  async setVirtualMicSink(deviceId) {
    const next = deviceId || '';
    if (this.virtualMicSinkId === next && this._appliedVirtualSinkId === next) return;
    this.virtualMicSinkId = next;
    await this.applyOutputSinks();
  }

  async setMonitorSink(deviceId) {
    const next = deviceId || '';
    if (this.monitorSinkId === next && this._appliedMonitorSinkId === next) return;
    this.monitorSinkId = next;
    await this.applyOutputSinks();
  }

  async applyOutputSinks() {
    if (!this.initialized) return;

    const hasVirtual = Boolean(this.virtualMicSinkId);
    const sameDevice = hasVirtual && this.virtualMicSinkId === this.monitorSinkId;

    // 1) Bind Virtual Cable AudioContext natively via AudioContext.setSinkId()
    if (this.virtualCtx && this.virtualMasterGain) {
      if (hasVirtual) {
        if (this._appliedVirtualSinkId !== this.virtualMicSinkId) {
          this.virtualMasterGain.gain.value = 0.0;
          try {
            await this.virtualCtx.setSinkId(this.virtualMicSinkId);
            this._appliedVirtualSinkId = this.virtualMicSinkId;
            this._virtualSinkReady = true;
            this.virtualMasterGain.gain.value = 1.0;
          } catch (err) {
            this._virtualSinkReady = false;
            this.virtualMasterGain.gain.value = 0.0;
            console.warn('Falha ao definir saída virtual (AudioContext.setSinkId):', err);
          }
        } else {
          this.virtualMasterGain.gain.value = this._virtualSinkReady ? 1.0 : 0.0;
        }
      } else {
        this._virtualSinkReady = false;
        this._appliedVirtualSinkId = '';
        this.virtualMasterGain.gain.value = 0.0;
      }
    }

    // 2) Bind Monitor AudioContext natively via AudioContext.setSinkId()
    if (this.ctx && this.monitorMasterGain) {
      this.monitorMasterGain.gain.value = sameDevice ? 0.0 : 1.0;
      const targetMon = this.monitorSinkId || '';
      if (this.supportsSetSinkId() && this._appliedMonitorSinkId !== targetMon) {
        try {
          await this.ctx.setSinkId(targetMon);
          this._appliedMonitorSinkId = targetMon;
        } catch (err) {
          console.warn('Falha ao definir saída do monitor (AudioContext.setSinkId):', err);
        }
      }
    }
  }

  async setMicPassthrough(enabled, deviceId = this.micDeviceId) {
    this.micPassthroughEnabled = Boolean(enabled);
    this.micDeviceId = deviceId || '';

    if (!this.initialized) return;

    if (this.virtualMicSource) {
      try { this.virtualMicSource.disconnect(); } catch {}
      this.virtualMicSource = null;
    }
    if (this.monitorMicSource) {
      try { this.monitorMicSource.disconnect(); } catch {}
      this.monitorMicSource = null;
    }
    if (this.virtualMicGain) {
      try { this.virtualMicGain.disconnect(this.virtualMicBus); } catch {}
    }
    if (this.monitorMicGain) {
      try { this.monitorMicGain.disconnect(this.monitorMasterGain); } catch {}
    }
    if (this.micStream) {
      this.micStream.getTracks().forEach((t) => t.stop());
      this.micStream = null;
    }

    if (!this.micPassthroughEnabled && !this.micMonitorEnabled) return;

    const constraints = {
      audio: {
        deviceId: this.micDeviceId ? { exact: this.micDeviceId } : undefined,
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
        latency: 0.01
      }
    };

    this.micStream = await navigator.mediaDevices.getUserMedia(constraints);

    // Feed analyser + optional self-monitor on monitorCtx (bypasses soundpad effects mute gate!)
    this.monitorMicSource = this.ctx.createMediaStreamSource(this.micStream);
    this.monitorMicSource.connect(this.monitorMicGain);
    if (this.micMonitorEnabled) {
      this.monitorMicGain.connect(this.monitorMasterGain);
    }

    // Feed virtual cable on virtualCtx
    if (this.micPassthroughEnabled && this.virtualCtx && this.virtualMicGain) {
      this.virtualMicSource = this.virtualCtx.createMediaStreamSource(this.micStream);
      this.virtualMicSource.connect(this.virtualMicGain);
      this.virtualMicGain.connect(this.virtualMicBus);
    }
  }

  async setMicMonitor(enabled, deviceId = this.micDeviceId) {
    this.micMonitorEnabled = Boolean(enabled);
    await this.setMicPassthrough(this.micPassthroughEnabled, deviceId);
  }

  setMonitorMuted(muted) {
    this.monitorMuted = Boolean(muted);
    if (this.initialized && this.monitorMuteGain) {
      this.monitorMuteGain.gain.setTargetAtTime(this.monitorMuted ? 0 : 1, this.ctx.currentTime, 0.02);
    }
  }

  setVolumes({ virtualSound, monitorSound, micGain }) {
    if (virtualSound !== undefined) this.virtualVolume = virtualSound;
    if (monitorSound !== undefined) this.monitorVolume = monitorSound;
    if (micGain !== undefined) this.micGainValue = micGain;

    if (!this.initialized) return;
    if (monitorSound !== undefined && this.soundToMonitorGain) {
      this.soundToMonitorGain.gain.setTargetAtTime(this.monitorVolume, this.ctx.currentTime, 0.02);
    }
    if (virtualSound !== undefined && this.soundToVirtualGain && this.virtualCtx) {
      this.soundToVirtualGain.gain.setTargetAtTime(this.virtualVolume, this.virtualCtx.currentTime, 0.02);
    }
    if (micGain !== undefined) {
      if (this.monitorMicGain) {
        this.monitorMicGain.gain.setTargetAtTime(this.micGainValue, this.ctx.currentTime, 0.02);
      }
      if (this.virtualMicGain && this.virtualCtx) {
        this.virtualMicGain.gain.setTargetAtTime(this.micGainValue, this.virtualCtx.currentTime, 0.02);
      }
    }
  }

  setSpatialConfig({ mode, override, orbitSpeedHz, reverbWet, manualPos }) {
    if (mode !== undefined) this.globalSpatialMode = mode;
    if (override !== undefined) this.spatialOverride = override;
    if (orbitSpeedHz !== undefined) this.orbitSpeedHz = orbitSpeedHz;
    if (reverbWet !== undefined) this.reverbWet = reverbWet;
    if (manualPos) this.manualPos = { x: manualPos.x, z: manualPos.z };

    if (this.ctx) {
      const nowMs = performance.now();
      for (const v of this.activeVoices) {
        const wet = this._effectiveReverb(v);
        for (const leg of v.legs) {
          if (leg.wetGain) {
            leg.wetGain.gain.setTargetAtTime(wet, leg.ctx.currentTime, 0.03);
            leg.dryGain.gain.setTargetAtTime(1.0 - wet * 0.28, leg.ctx.currentTime, 0.03);
          }
        }
        this._applySpatialPosition(v, nowMs);
      }
    }
  }

  _effectiveReverb(voice) {
    const mode = this.spatialOverride ? this.globalSpatialMode : voice.mode;
    if (mode === 'normal') return 0;
    if (mode === 'orbit' || mode === 'manual') return Math.max(0.22, this.reverbWet);
    if (mode === 'door') return Math.max(0.32, this.reverbWet);
    if (mode === 'pingpong') return Math.max(0.14, this.reverbWet * 0.75);
    return 0;
  }

  async playUrl(url, options = {}) {
    const gen = this.playGeneration;
    await this.init();
    let cached = this.bufferCache.get(url);
    if (!cached) {
      const resp = await fetch(url);
      if (!resp.ok) throw new Error(`Falha ao carregar áudio (${resp.status})`);
      const arr = await resp.arrayBuffer();
      const monitorBuf = await this.ctx.decodeAudioData(arr);
      const virtualBuf = this.virtualCtx ? this._cloneBufferForContext(monitorBuf, this.virtualCtx) : null;
      cached = { monitorBuf, virtualBuf };
      this.bufferCache.set(url, cached);
    }
    if (gen !== this.playGeneration) return null;
    return this._playDecodedPair(cached.monitorBuf, cached.virtualBuf, options);
  }

  async playArrayBuffer(arrayBuffer, options = {}) {
    const gen = this.playGeneration;
    await this.init();
    const monitorBuf = await this.ctx.decodeAudioData(arrayBuffer.slice(0));
    const virtualBuf = this.virtualCtx ? this._cloneBufferForContext(monitorBuf, this.virtualCtx) : null;
    if (gen !== this.playGeneration) return null;
    return this._playDecodedPair(monitorBuf, virtualBuf, options);
  }

  async _ensurePreviewContext(deviceId = '') {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!this.previewCtx) {
      this.previewCtx = new AudioCtx({ latencyHint: 'interactive', sampleRate: 48000 });
      this._configureListener(this.previewCtx);

      this.previewMasterGain = this.previewCtx.createGain();
      this.previewMasterGain.gain.value = 1.0;

      const prevLimiter = this.previewCtx.createDynamicsCompressor();
      prevLimiter.threshold.value = -3;
      prevLimiter.knee.value = 12;
      prevLimiter.ratio.value = 8;
      prevLimiter.attack.value = 0.003;
      prevLimiter.release.value = 0.12;

      this.previewMasterGain.connect(prevLimiter);
      prevLimiter.connect(this.previewCtx.destination);

      this.previewReverbConvolver = this.previewCtx.createConvolver();
      this.previewReverbConvolver.buffer = this._createRoomImpulse(this.previewCtx, 1.25, 3.0);
      this.previewReverbOutGain = this.previewCtx.createGain();
      this.previewReverbOutGain.gain.value = 1.0;
      this.previewReverbConvolver.connect(this.previewReverbOutGain);
      this.previewReverbOutGain.connect(this.previewMasterGain);
    }

    const targetSink = deviceId || '';
    if (this.supportsSetSinkId() && this.previewSinkId !== targetSink) {
      await this.previewCtx.setSinkId(targetSink);
      this.previewSinkId = targetSink;
    }

    if (this.previewCtx.state === 'suspended') {
      await this.previewCtx.resume().catch(() => {});
    }
    return this.previewCtx;
  }

  /**
   * Plays an ArrayBuffer ONLY on the explicitly chosen test output device (local headphone).
   * Never sends audio to VB-Cable and ignores Soundpad's monitorMuted flag.
   */
  async playPreviewArrayBuffer(
    arrayBuffer,
    { deviceId = '', volume = 1.0, spatialMode = 'normal', padId = '__tts-preview__', onEnded } = {}
  ) {
    const gen = this.playGeneration;
    await this.init();
    const pCtx = await this._ensurePreviewContext(deviceId);
    const decoded = await pCtx.decodeAudioData(arrayBuffer.slice(0));
    if (gen !== this.playGeneration) return null;

    const effectiveMode = this.spatialOverride ? this.globalSpatialMode : spatialMode;
    const voice = {
      padId,
      mode: spatialMode,
      durationSec: decoded.duration || 1,
      startedAt: performance.now(),
      legs: []
    };
    const wetAmount = this._effectiveReverb(voice);

    const prevLeg = this._buildLeg(
      pCtx,
      decoded,
      this.previewMasterGain,
      this.previewReverbConvolver,
      this.previewReverbOutGain,
      { volume, effectiveMode, wetAmount }
    );
    voice.legs.push(prevLeg);

    this._applySpatialPosition(voice, performance.now());
    this.activeVoices.add(voice);

    prevLeg.source.onended = () => {
      this._disconnectLeg(prevLeg);
      this.activeVoices.delete(voice);
      onEnded?.();
    };
    prevLeg.source.start(pCtx.currentTime);
    return voice;
  }

  /**
   * Plays a crisp rhythmic spatial test pulse so the user can immediately verify 8D modes.
   */
  async playSpatialTestTone() {
    await this.init();
    const duration = 3.6;
    const rate = this.ctx.sampleRate;
    const len = Math.floor(rate * duration);
    const buf = this.ctx.createBuffer(1, len, rate);
    const ch = buf.getChannelData(0);

    for (let i = 0; i < len; i++) {
      const t = i / rate;
      const pulse = Math.pow(0.5 + 0.5 * Math.sin(2 * Math.PI * 2.5 * t), 2);
      const env = Math.min(1, t / 0.08) * Math.min(1, (duration - t) / 0.2);
      const tone =
        Math.sin(2 * Math.PI * 330 * t) * 0.45 +
        Math.sin(2 * Math.PI * 495 * t) * 0.28 +
        Math.sin(2 * Math.PI * 660 * t) * 0.14;
      ch[i] = tone * (0.35 + 0.65 * pulse) * env * 0.62;
    }

    return this.playAudioBuffer(buf, {
      volume: 0.9,
      spatialMode: this.globalSpatialMode === 'normal' ? 'orbit' : this.globalSpatialMode,
      padId: '__spatial-test__'
    });
  }

  playAudioBuffer(audioBuffer, options = {}) {
    if (!this.initialized) return null;
    const virtualBuf = this.virtualCtx ? this._cloneBufferForContext(audioBuffer, this.virtualCtx) : null;
    return this._playDecodedPair(audioBuffer, virtualBuf, options);
  }

  _buildLeg(ctx, audioBuffer, outputGain, reverbConvolver, reverbOutGain, { volume, effectiveMode, wetAmount }) {
    const now = ctx.currentTime;
    const isDryNormal = effectiveMode === 'normal';

    const source = ctx.createBufferSource();
    source.buffer = audioBuffer;

    const gainNode = ctx.createGain();
    const numVol = Number(volume);
    gainNode.gain.value = Number.isFinite(numVol) ? Math.max(0.05, Math.min(2.0, numVol)) : 1.0;

    // True dry bypass for Normal (Original) mode: ZERO HRTF, ZERO lowpass, ZERO reverb!
    const bypassGain = ctx.createGain();
    bypassGain.gain.value = isDryNormal ? 1.0 : 0.0;

    const spatialGate = ctx.createGain();
    spatialGate.gain.value = isDryNormal ? 0.0 : 1.0;

    const doorLowpass = ctx.createBiquadFilter();
    doorLowpass.type = 'lowpass';
    doorLowpass.frequency.value = effectiveMode === 'door' ? 1350 : 20000;
    doorLowpass.Q.value = effectiveMode === 'door' ? 1.6 : 0.7;

    const panner3d = ctx.createPanner();
    panner3d.panningModel = 'HRTF';
    panner3d.distanceModel = 'inverse';
    panner3d.refDistance = 1;
    panner3d.maxDistance = 10;
    panner3d.rolloffFactor = 1.15;

    const stereoPanner = ctx.createStereoPanner();
    stereoPanner.pan.value = 0;

    const dryGain = ctx.createGain();
    const wetGain = ctx.createGain();
    dryGain.gain.value = 1.0 - wetAmount * 0.28;
    wetGain.gain.value = wetAmount;

    if (reverbOutGain) {
      reverbOutGain.gain.cancelScheduledValues(now);
      reverbOutGain.gain.setValueAtTime(1.0, now);
    }

    source.connect(gainNode);

    // Path A: 100% pure original dry stereo directly to hardware AudioContext destination
    gainNode.connect(bypassGain);
    bypassGain.connect(outputGain);

    // Path B: Spatial 8D / Door / Reverb DSP chain
    gainNode.connect(spatialGate);
    spatialGate.connect(doorLowpass);
    doorLowpass.connect(panner3d);
    panner3d.connect(stereoPanner);
    stereoPanner.connect(dryGain);
    stereoPanner.connect(wetGain);
    wetGain.connect(reverbConvolver);
    dryGain.connect(outputGain);

    return {
      ctx,
      source,
      gainNode,
      bypassGain,
      spatialGate,
      doorLowpass,
      panner3d,
      stereoPanner,
      dryGain,
      wetGain
    };
  }

  _disconnectLeg(leg) {
    try {
      leg.source.disconnect();
      leg.gainNode?.disconnect();
      leg.bypassGain?.disconnect();
      leg.spatialGate?.disconnect();
      leg.doorLowpass?.disconnect();
      leg.panner3d?.disconnect();
      leg.stereoPanner?.disconnect();
      leg.dryGain?.disconnect();
      leg.wetGain?.disconnect();
    } catch {}
  }

  _playDecodedPair(monitorBuf, virtualBuf, { volume = 1.0, spatialMode = 'normal', padId = null, onEnded } = {}) {
    if (!this.initialized) return null;

    const effectiveMode = this.spatialOverride ? this.globalSpatialMode : spatialMode;
    const voice = {
      padId,
      mode: spatialMode,
      durationSec: monitorBuf.duration || 1,
      startedAt: performance.now(),
      legs: []
    };
    const wetAmount = this._effectiveReverb(voice);

    const monLeg = this._buildLeg(
      this.ctx,
      monitorBuf,
      this.soundToMonitorGain,
      this.monitorReverbConvolver,
      this.monitorReverbOutGain,
      { volume, effectiveMode, wetAmount }
    );
    voice.legs.push(monLeg);

    if (this.virtualCtx && virtualBuf && this._virtualSinkReady) {
      const virtLeg = this._buildLeg(
        this.virtualCtx,
        virtualBuf,
        this.soundToVirtualGain,
        this.virtualReverbConvolver,
        this.virtualReverbOutGain,
        { volume, effectiveMode, wetAmount }
      );
      voice.legs.push(virtLeg);
    }

    this._applySpatialPosition(voice, performance.now());
    this.activeVoices.add(voice);

    for (const leg of voice.legs) {
      leg.source.onended = () => {
        this._disconnectLeg(leg);
        if (leg === monLeg) {
          this.activeVoices.delete(voice);
          onEnded?.();
        }
      };
    }

    for (const leg of voice.legs) {
      leg.source.start(leg.ctx.currentTime);
    }
    return voice;
  }

  _killVoice(voice) {
    for (const leg of voice.legs) {
      try {
        if (leg.gainNode && leg.ctx) {
          leg.gainNode.gain.cancelScheduledValues(leg.ctx.currentTime);
          leg.gainNode.gain.setValueAtTime(0, leg.ctx.currentTime);
        }
        leg.source.onended = null;
        leg.source.stop(0);
      } catch {}
      this._disconnectLeg(leg);
    }
    this.activeVoices.delete(voice);
  }

  stopPad(padId) {
    let stopped = false;
    for (const voice of [...this.activeVoices]) {
      if (voice.padId === padId) {
        this._killVoice(voice);
        stopped = true;
      }
    }
    return stopped;
  }

  stopAll() {
    this.playGeneration++;
    const hadActive = this.activeVoices.size > 0;
    for (const voice of [...this.activeVoices]) {
      this._killVoice(voice);
    }
    this.activeVoices.clear();

    // Flush reverb tails instantly so Stop All produces immediate 0ms silence
    if (this.monitorReverbOutGain && this.ctx) {
      const now = this.ctx.currentTime;
      this.monitorReverbOutGain.gain.cancelScheduledValues(now);
      this.monitorReverbOutGain.gain.setValueAtTime(0, now);
      this.monitorReverbOutGain.gain.setValueAtTime(1.0, now + 0.08);
    }
    if (this.virtualReverbOutGain && this.virtualCtx) {
      const now = this.virtualCtx.currentTime;
      this.virtualReverbOutGain.gain.cancelScheduledValues(now);
      this.virtualReverbOutGain.gain.setValueAtTime(0, now);
      this.virtualReverbOutGain.gain.setValueAtTime(1.0, now + 0.08);
    }
    if (this.previewReverbOutGain && this.previewCtx) {
      const now = this.previewCtx.currentTime;
      this.previewReverbOutGain.gain.cancelScheduledValues(now);
      this.previewReverbOutGain.gain.setValueAtTime(0, now);
      this.previewReverbOutGain.gain.setValueAtTime(1.0, now + 0.08);
    }
    return hadActive;
  }

  getActivePadProgress() {
    const now = performance.now();
    const map = new Map();
    for (const voice of this.activeVoices) {
      if (!voice.padId) continue;
      const pct = Math.min(1, Math.max(0, (now - voice.startedAt) / 1000 / voice.durationSec));
      map.set(voice.padId, pct);
    }
    return map;
  }

  _applySpatialPosition(voice, nowMs) {
    if (!this.ctx) return;
    const mode = this.spatialOverride ? this.globalSpatialMode : voice.mode;
    const elapsedSec = (nowMs - voice.startedAt) / 1000;
    const isDryNormal = mode === 'normal';

    let x = 0;
    let z = -1;
    let stereoPan = 0;

    if (mode === 'orbit') {
      const angle = elapsedSec * Math.PI * 2 * this.orbitSpeedHz;
      x = Math.sin(angle) * 2.3;
      z = -Math.cos(angle) * 2.3;
      stereoPan = Math.sin(angle) * 0.92;
    } else if (mode === 'pingpong') {
      const wave = Math.sin(elapsedSec * Math.PI * 2 * Math.max(0.35, this.orbitSpeedHz * 1.45));
      x = wave * 2.2;
      z = -0.3;
      stereoPan = Math.max(-1, Math.min(1, wave * 1.25));
    } else if (mode === 'left') {
      x = -2.4;
      z = -0.1;
      stereoPan = -1.0;
    } else if (mode === 'right') {
      x = 2.4;
      z = -0.1;
      stereoPan = 1.0;
    } else if (mode === 'manual') {
      x = this.manualPos.x * 2.4;
      z = this.manualPos.z * 2.4;
      stereoPan = Math.max(-1, Math.min(1, this.manualPos.x * 0.98));
    } else if (mode === 'door') {
      x = -0.5;
      z = 2.0;
      stereoPan = -0.22;
    }

    for (const leg of voice.legs) {
      const now = leg.ctx.currentTime;
      leg.bypassGain?.gain.setTargetAtTime(isDryNormal ? 1.0 : 0.0, now, 0.02);
      leg.spatialGate?.gain.setTargetAtTime(isDryNormal ? 0.0 : 1.0, now, 0.02);
      leg.doorLowpass.frequency.setTargetAtTime(mode === 'door' ? 1350 : 20000, now, 0.03);

      if (leg.panner3d.positionX) {
        leg.panner3d.positionX.setTargetAtTime(x, now, 0.025);
        leg.panner3d.positionY.setTargetAtTime(0, now, 0.025);
        leg.panner3d.positionZ.setTargetAtTime(z, now, 0.025);
      }
      leg.stereoPanner.pan.setTargetAtTime(stereoPan, now, 0.025);
    }

    this.currentVisualPos = {
      x: Math.max(-1, Math.min(1, x / 2.4)),
      z: Math.max(-1, Math.min(1, z / 2.4))
    };
  }

  _startSpatialLoop() {
    if (this._rafId) cancelAnimationFrame(this._rafId);
    const tick = (nowMs) => {
      if (this.activeVoices.size > 0) {
        for (const voice of this.activeVoices) {
          this._applySpatialPosition(voice, nowMs);
        }
      } else {
        const t = (nowMs - this._startTime) / 1000;
        if (this.globalSpatialMode === 'orbit') {
          const angle = t * Math.PI * 2 * this.orbitSpeedHz;
          this.currentVisualPos = { x: Math.sin(angle) * 0.85, z: -Math.cos(angle) * 0.85 };
        } else if (this.globalSpatialMode === 'pingpong') {
          const wave = Math.sin(t * Math.PI * 2 * Math.max(0.35, this.orbitSpeedHz * 1.45));
          this.currentVisualPos = { x: wave * 0.9, z: -0.15 };
        } else if (this.globalSpatialMode === 'left') {
          this.currentVisualPos = { x: -0.92, z: -0.05 };
        } else if (this.globalSpatialMode === 'right') {
          this.currentVisualPos = { x: 0.92, z: -0.05 };
        } else if (this.globalSpatialMode === 'door') {
          this.currentVisualPos = { x: -0.22, z: 0.85 };
        } else if (this.globalSpatialMode === 'manual') {
          this.currentVisualPos = { ...this.manualPos };
        } else {
          this.currentVisualPos = { x: 0, z: -0.65 };
        }
      }
      this._rafId = requestAnimationFrame(tick);
    };
    this._rafId = requestAnimationFrame(tick);
  }

  getLevels() {
    if (!this.initialized) return { mic: 0, left: 0, right: 0 };
    return {
      mic: (this.micPassthroughEnabled || this.micMonitorEnabled) ? this._readRms(this.micAnalyser) : 0,
      left: this._readRms(this.leftAnalyser),
      right: this._readRms(this.rightAnalyser)
    };
  }

  _readRms(analyser) {
    if (!analyser) return 0;
    const buf = new Uint8Array(analyser.fftSize);
    analyser.getByteTimeDomainData(buf);
    let sum = 0;
    for (let i = 0; i < buf.length; i++) {
      const v = (buf[i] - 128) / 128;
      sum += v * v;
    }
    const rms = Math.sqrt(sum / buf.length);
    return Math.min(1, rms * 2.8);
  }
}
