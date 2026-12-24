/**
 * VoxPad 8D — Real-Time Web Audio Dual-Bus DSP & Spatialization Engine
 *
 * Signal Graph:
 *   [Soundpad / TTS Buffer]
 *      ──► Pad Gain
 *      ──► Optional Door Occlusion Filter (LowPass + Wood Resonance)
 *      ──► HRTF 3D PannerNode + Hard StereoPannerNode
 *      ──► Dry + Procedural Room Reverb (ConvolverNode)
 *      ├──► Virtual Mic Bus (Gain + Limiter) ──► MediaStreamDest ──► <audio setSinkId(VB-Cable / VoiceMeeter)>
 *      └──► Monitor Bus (Gain)               ──► MediaStreamDest ──► <audio setSinkId(Headphones)>
 *
 *   [Physical Mic / W-Okada RVC Input]
 *      ──► Mic Gain ──► Virtual Mic Bus ONLY (zero self-echo in headphones)
 */

export class VoxAudioEngine {
  constructor() {
    this.ctx = null;
    this.initialized = false;

    // Dual-bus destinations
    this.virtualMicBus = null;
    this.monitorBus = null;
    this.soundToVirtualGain = null;
    this.soundToMonitorGain = null;
    this.reverbConvolver = null;

    // Output elements with setSinkId support
    this.virtualMicAudioEl = null;
    this.monitorAudioEl = null;
    this.virtualMicDest = null;
    this.monitorDest = null;

    // Mic passthrough
    this.micStream = null;
    this.micSource = null;
    this.micGain = null;
    this.micAnalyser = null;
    this.micPassthroughEnabled = false;
    this.micDeviceId = '';

    // Stereo L/R metering on Virtual Mic bus
    this.leftAnalyser = null;
    this.rightAnalyser = null;

    // Active playback voices & decoded buffer cache
    this.activeVoices = new Set();
    this.bufferCache = new Map();

    // Spatial engine live state
    this.spatialOverride = false;
    this.globalSpatialMode = 'normal';
    this.orbitSpeedHz = 0.35;
    this.reverbWet = 0.22;
    this.manualPos = { x: 0, z: -1 }; // Normalized radar coords [-1..1]
    this.currentVisualPos = { x: 0, z: -1 };

    // Selected output device IDs
    this.virtualMicSinkId = '';
    this.monitorSinkId = '';

    // Animation loop for continuous 8D modulation
    this._rafId = null;
    this._startTime = performance.now();
  }

  async init() {
    if (this.initialized && this.ctx) {
      if (this.ctx.state === 'suspended') {
        await this.ctx.resume();
      }
      return;
    }

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    this.ctx = new AudioCtx({ latencyHint: 'interactive', sampleRate: 48000 });

    // Configure HRTF listener at origin facing -Z
    const listener = this.ctx.listener;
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

    // Master buses
    this.virtualMicBus = this.ctx.createGain();
    this.virtualMicBus.gain.value = 1.0;

    // Soft safety limiter on Virtual Mic bus so Discord/Valorant audio stays clean & punchy
    const limiter = this.ctx.createDynamicsCompressor();
    limiter.threshold.value = -3;
    limiter.knee.value = 12;
    limiter.ratio.value = 8;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.12;

    this.monitorBus = this.ctx.createGain();
    this.monitorBus.gain.value = 0.85;

    this.soundToVirtualGain = this.ctx.createGain();
    this.soundToVirtualGain.gain.value = 0.95;

    this.soundToMonitorGain = this.ctx.createGain();
    this.soundToMonitorGain.gain.value = 0.85;

    this.soundToVirtualGain.connect(this.virtualMicBus);
    this.soundToMonitorGain.connect(this.monitorBus);

    // Stereo L/R analyzers on Virtual Mic bus
    const splitter = this.ctx.createChannelSplitter(2);
    this.leftAnalyser = this.ctx.createAnalyser();
    this.rightAnalyser = this.ctx.createAnalyser();
    this.leftAnalyser.fftSize = 256;
    this.rightAnalyser.fftSize = 256;

    this.virtualMicBus.connect(limiter);
    limiter.connect(splitter);
    splitter.connect(this.leftAnalyser, 0);
    splitter.connect(this.rightAnalyser, 1);

    // Dual MediaStreamDestinations routed to two separate <audio> sinks
    this.virtualMicDest = this.ctx.createMediaStreamDestination();
    this.virtualMicDest.channelCount = 2;
    limiter.connect(this.virtualMicDest);

    this.monitorDest = this.ctx.createMediaStreamDestination();
    this.monitorDest.channelCount = 2;
    this.monitorBus.connect(this.monitorDest);

    this.virtualMicAudioEl = this._createSinkAudioElement(this.virtualMicDest.stream);
    this.monitorAudioEl = this._createSinkAudioElement(this.monitorDest.stream);

    // Procedural stereo room impulse response for realistic 8D & wooden-door ambience
    this.reverbConvolver = this.ctx.createConvolver();
    this.reverbConvolver.buffer = this._createRoomImpulse(1.15, 3.2);
    this.reverbConvolver.connect(this.soundToVirtualGain);
    this.reverbConvolver.connect(this.soundToMonitorGain);

    // Mic gain & analyzer
    this.micGain = this.ctx.createGain();
    this.micGain.gain.value = 1.0;
    this.micAnalyser = this.ctx.createAnalyser();
    this.micAnalyser.fftSize = 256;
    this.micGain.connect(this.micAnalyser);

    this.initialized = true;
    await this.applyOutputSinks();
    this._startSpatialLoop();
  }

  _createSinkAudioElement(stream) {
    const el = document.createElement('audio');
    el.srcObject = stream;
    el.autoplay = true;
    el.playsInline = true;
    el.style.display = 'none';
    document.body.appendChild(el);
    el.play().catch(() => {});
    return el;
  }

  _createRoomImpulse(durationSec = 1.1, decay = 3.0) {
    const rate = this.ctx.sampleRate;
    const len = Math.floor(rate * durationSec);
    const impulse = this.ctx.createBuffer(2, len, rate);
    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const t = i / len;
        const env = Math.pow(1 - t, decay);
        const white = (Math.random() * 2 - 1) * env;
        lp += 0.35 * (white - lp); // Warm bedroom acoustic absorption
        data[i] = lp * 0.65;
      }
    }
    return impulse;
  }

  supportsSetSinkId() {
    return typeof HTMLMediaElement !== 'undefined' && typeof HTMLMediaElement.prototype.setSinkId === 'function';
  }

  async listDevices() {
    // Request brief mic permission if labels are hidden so Windows device names appear
    try {
      const current = await navigator.mediaDevices.enumerateDevices();
      const hasLabels = current.some((d) => d.label && d.label.length > 0);
      if (!hasLabels) {
        const tempStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        tempStream.getTracks().forEach((t) => t.stop());
      }
    } catch {
      // User denied mic permission — still enumerate whatever is visible
    }

    const devices = await navigator.mediaDevices.enumerateDevices();
    return {
      inputs: devices.filter((d) => d.kind === 'audioinput'),
      outputs: devices.filter((d) => d.kind === 'audiooutput')
    };
  }

  async setVirtualMicSink(deviceId) {
    this.virtualMicSinkId = deviceId || '';
    await this.applyOutputSinks();
  }

  async setMonitorSink(deviceId) {
    this.monitorSinkId = deviceId || '';
    await this.applyOutputSinks();
  }

  async applyOutputSinks() {
    if (!this.initialized) return;

    // Prevent double playback when no virtual cable is chosen or both sinks point to the same device
    const hasVirtual = Boolean(this.virtualMicSinkId);
    const sameDevice = hasVirtual && this.virtualMicSinkId === this.monitorSinkId;

    if (this.virtualMicAudioEl) {
      this.virtualMicAudioEl.muted = !hasVirtual;
    }
    if (this.monitorAudioEl) {
      this.monitorAudioEl.muted = sameDevice;
    }

    if (this.supportsSetSinkId()) {
      try {
        if (hasVirtual && this.virtualMicAudioEl) {
          await this.virtualMicAudioEl.setSinkId(this.virtualMicSinkId);
        }
      } catch (err) {
        console.warn('Falha ao definir saída do microfone virtual:', err);
      }

      try {
        if (this.monitorAudioEl) {
          await this.monitorAudioEl.setSinkId(this.monitorSinkId || '');
        }
      } catch (err) {
        console.warn('Falha ao definir saída do monitor local:', err);
      }
    }

    this.virtualMicAudioEl?.play().catch(() => {});
    this.monitorAudioEl?.play().catch(() => {});
  }

  async setMicPassthrough(enabled, deviceId = this.micDeviceId) {
    this.micPassthroughEnabled = Boolean(enabled);
    this.micDeviceId = deviceId || '';

    if (!this.initialized) return;

    // Clean up existing mic stream
    if (this.micSource) {
      try {
        this.micSource.disconnect();
      } catch {}
      this.micSource = null;
    }
    if (this.micGain) {
      try {
        this.micGain.disconnect(this.virtualMicBus);
      } catch {}
    }
    if (this.micStream) {
      this.micStream.getTracks().forEach((t) => t.stop());
      this.micStream = null;
    }

    if (!this.micPassthroughEnabled) return;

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
    this.micSource = this.ctx.createMediaStreamSource(this.micStream);
    this.micSource.connect(this.micGain);
    this.micGain.connect(this.virtualMicBus);
  }

  setVolumes({ virtualSound, monitorSound, micGain }) {
    if (!this.initialized) return;
    if (virtualSound !== undefined) this.soundToVirtualGain.gain.setTargetAtTime(virtualSound, this.ctx.currentTime, 0.02);
    if (monitorSound !== undefined) this.soundToMonitorGain.gain.setTargetAtTime(monitorSound, this.ctx.currentTime, 0.02);
    if (micGain !== undefined) this.micGain.gain.setTargetAtTime(micGain, this.ctx.currentTime, 0.02);
  }

  setSpatialConfig({ mode, override, orbitSpeedHz, reverbWet, manualPos }) {
    if (mode !== undefined) this.globalSpatialMode = mode;
    if (override !== undefined) this.spatialOverride = override;
    if (orbitSpeedHz !== undefined) this.orbitSpeedHz = orbitSpeedHz;
    if (reverbWet !== undefined) {
      this.reverbWet = reverbWet;
      for (const v of this.activeVoices) {
        if (v.wetGain && this.ctx) {
          v.wetGain.gain.setTargetAtTime(this._effectiveReverb(v), this.ctx.currentTime, 0.03);
        }
      }
    }
    if (manualPos) {
      this.manualPos = { x: manualPos.x, z: manualPos.z };
    }
  }

  _effectiveReverb(voice) {
    const mode = this.spatialOverride ? this.globalSpatialMode : voice.mode;
    if (mode === 'orbit' || mode === 'manual') return Math.max(0.14, this.reverbWet);
    if (mode === 'door') return Math.max(0.28, this.reverbWet);
    if (mode === 'pingpong') return this.reverbWet * 0.7;
    return this.reverbWet * 0.25;
  }

  async playUrl(url, options = {}) {
    await this.init();
    let audioBuffer = this.bufferCache.get(url);
    if (!audioBuffer) {
      const resp = await fetch(url);
      if (!resp.ok) throw new Error(`Falha ao carregar áudio (${resp.status})`);
      const arr = await resp.arrayBuffer();
      audioBuffer = await this.ctx.decodeAudioData(arr);
      this.bufferCache.set(url, audioBuffer);
    }
    return this.playAudioBuffer(audioBuffer, options);
  }

  async playArrayBuffer(arrayBuffer, options = {}) {
    await this.init();
    const audioBuffer = await this.ctx.decodeAudioData(arrayBuffer.slice(0));
    return this.playAudioBuffer(audioBuffer, options);
  }

  playAudioBuffer(audioBuffer, { volume = 1.0, spatialMode = 'normal', padId = null, onEnded } = {}) {
    if (!this.initialized) return null;

    const now = this.ctx.currentTime;
    const source = this.ctx.createBufferSource();
    source.buffer = audioBuffer;

    const gainNode = this.ctx.createGain();
    gainNode.gain.value = volume;

    // Optional wooden-door occlusion chain (effective even in Valorant mono!)
    const doorLowpass = this.ctx.createBiquadFilter();
    doorLowpass.type = 'lowpass';
    const effectiveMode = this.spatialOverride ? this.globalSpatialMode : spatialMode;
    doorLowpass.frequency.value = effectiveMode === 'door' ? 1450 : 20000;
    doorLowpass.Q.value = effectiveMode === 'door' ? 1.4 : 0.7;

    // HRTF 3D spatializer + Hard Stereo Panner
    const panner3d = this.ctx.createPanner();
    panner3d.panningModel = 'HRTF';
    panner3d.distanceModel = 'inverse';
    panner3d.refDistance = 1;
    panner3d.maxDistance = 10;
    panner3d.rolloffFactor = 1.1;

    const stereoPanner = this.ctx.createStereoPanner();
    stereoPanner.pan.value = 0;

    // Dry / Wet room reverb split
    const dryGain = this.ctx.createGain();
    const wetGain = this.ctx.createGain();
    const voice = {
      source,
      padId,
      mode: spatialMode,
      doorLowpass,
      panner3d,
      stereoPanner,
      dryGain,
      wetGain,
      startedAt: performance.now()
    };

    const wetAmount = this._effectiveReverb(voice);
    dryGain.gain.value = 1.0 - wetAmount * 0.3;
    wetGain.gain.value = wetAmount;

    source.connect(gainNode);
    gainNode.connect(doorLowpass);
    doorLowpass.connect(panner3d);
    panner3d.connect(stereoPanner);

    stereoPanner.connect(dryGain);
    stereoPanner.connect(wetGain);
    wetGain.connect(this.reverbConvolver);

    dryGain.connect(this.soundToVirtualGain);
    dryGain.connect(this.soundToMonitorGain);

    this._applySpatialPosition(voice, performance.now());
    this.activeVoices.add(voice);

    source.onended = () => {
      this.activeVoices.delete(voice);
      try {
        source.disconnect();
        gainNode.disconnect();
        doorLowpass.disconnect();
        panner3d.disconnect();
        stereoPanner.disconnect();
        dryGain.disconnect();
        wetGain.disconnect();
      } catch {}
      onEnded?.();
    };

    source.start(now);
    return voice;
  }

  stopAll() {
    for (const voice of [...this.activeVoices]) {
      try {
        voice.source.stop();
      } catch {}
    }
    this.activeVoices.clear();
  }

  _applySpatialPosition(voice, nowMs) {
    if (!this.ctx) return;
    const mode = this.spatialOverride ? this.globalSpatialMode : voice.mode;
    const elapsedSec = (nowMs - voice.startedAt) / 1000;
    const now = this.ctx.currentTime;

    voice.doorLowpass.frequency.setTargetAtTime(mode === 'door' ? 1450 : 20000, now, 0.03);

    let x = 0;
    let z = -1;
    let stereoPan = 0;

    if (mode === 'orbit') {
      const angle = elapsedSec * Math.PI * 2 * this.orbitSpeedHz;
      x = Math.sin(angle) * 2.1;
      z = -Math.cos(angle) * 2.1;
      stereoPan = Math.sin(angle) * 0.65;
    } else if (mode === 'pingpong') {
      const wave = Math.sin(elapsedSec * Math.PI * 2 * Math.max(0.3, this.orbitSpeedHz * 1.4));
      x = wave * 2.0;
      z = -0.5;
      stereoPan = Math.max(-1, Math.min(1, wave * 1.15));
    } else if (mode === 'left') {
      x = -2.2;
      z = -0.15;
      stereoPan = -1.0;
    } else if (mode === 'right') {
      x = 2.2;
      z = -0.15;
      stereoPan = 1.0;
    } else if (mode === 'manual') {
      x = this.manualPos.x * 2.4;
      z = this.manualPos.z * 2.4;
      stereoPan = Math.max(-1, Math.min(1, this.manualPos.x * 0.9));
    } else if (mode === 'door') {
      x = -0.45;
      z = 1.9; // Slightly behind listener
      stereoPan = -0.18;
    }

    if (voice.panner3d.positionX) {
      voice.panner3d.positionX.setTargetAtTime(x, now, 0.025);
      voice.panner3d.positionY.setTargetAtTime(0, now, 0.025);
      voice.panner3d.positionZ.setTargetAtTime(z, now, 0.025);
    }
    voice.stereoPanner.pan.setTargetAtTime(stereoPan, now, 0.025);

    this.currentVisualPos = {
      x: Math.max(-1, Math.min(1, x / 2.2)),
      z: Math.max(-1, Math.min(1, z / 2.2))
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
        // Preview orbit motion on radar even when idle
        const t = (nowMs - this._startTime) / 1000;
        if (this.globalSpatialMode === 'orbit') {
          const angle = t * Math.PI * 2 * this.orbitSpeedHz;
          this.currentVisualPos = { x: Math.sin(angle) * 0.85, z: -Math.cos(angle) * 0.85 };
        } else if (this.globalSpatialMode === 'pingpong') {
          const wave = Math.sin(t * Math.PI * 2 * Math.max(0.3, this.orbitSpeedHz * 1.4));
          this.currentVisualPos = { x: wave * 0.9, z: -0.2 };
        } else if (this.globalSpatialMode === 'left') {
          this.currentVisualPos = { x: -0.92, z: -0.05 };
        } else if (this.globalSpatialMode === 'right') {
          this.currentVisualPos = { x: 0.92, z: -0.05 };
        } else if (this.globalSpatialMode === 'door') {
          this.currentVisualPos = { x: -0.2, z: 0.85 };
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
      mic: this.micPassthroughEnabled ? this._readRms(this.micAnalyser) : 0,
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
