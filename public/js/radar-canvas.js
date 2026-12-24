/**
 * Interactive 360-degree Spatial Audio Radar Canvas.
 * Visualizes live 8D orbit / L-R panning and allows direct mouse/touch dragging in Manual mode.
 */
export class SpatialRadar {
  constructor(canvas, { onManualMove }) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.onManualMove = onManualMove;
    this.dragging = false;
    this.trail = [];

    this._bindPointerEvents();
  }

  _bindPointerEvents() {
    const updateFromEvent = (e) => {
      const rect = this.canvas.getBoundingClientRect();
      const cx = rect.width / 2;
      const cy = rect.height / 2;
      const radius = Math.min(cx, cy) - 18;
      const dx = (e.clientX - rect.left - cx) / radius;
      const dy = (e.clientY - rect.top - cy) / radius;
      const mag = Math.hypot(dx, dy);
      const scale = mag > 1 ? 1 / mag : 1;
      const x = Math.max(-1, Math.min(1, dx * scale));
      const z = Math.max(-1, Math.min(1, dy * scale));
      this.onManualMove?.({ x, z });
    };

    this.canvas.addEventListener('pointerdown', (e) => {
      this.dragging = true;
      this.canvas.setPointerCapture(e.pointerId);
      updateFromEvent(e);
    });

    this.canvas.addEventListener('pointermove', (e) => {
      if (!this.dragging) return;
      updateFromEvent(e);
    });

    const release = () => {
      this.dragging = false;
    };
    this.canvas.addEventListener('pointerup', release);
    this.canvas.addEventListener('pointercancel', release);
  }

  render(pos, isPlaying) {
    const dpr = window.devicePixelRatio || 1;
    const width = this.canvas.clientWidth || 240;
    const height = this.canvas.clientHeight || 200;

    if (this.canvas.width !== Math.floor(width * dpr) || this.canvas.height !== Math.floor(height * dpr)) {
      this.canvas.width = Math.floor(width * dpr);
      this.canvas.height = Math.floor(height * dpr);
    }

    const ctx = this.ctx;
    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, width, height);

    const cx = width / 2;
    const cy = height / 2;
    const radius = Math.min(cx, cy) - 18;

    // Radar background gradient
    const bgGrad = ctx.createRadialGradient(cx, cy, 4, cx, cy, radius + 12);
    bgGrad.addColorStop(0, 'rgba(139, 92, 246, 0.14)');
    bgGrad.addColorStop(1, 'rgba(10, 12, 16, 0.05)');
    ctx.fillStyle = bgGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, radius + 6, 0, Math.PI * 2);
    ctx.fill();

    // Concentric rings
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
    ctx.lineWidth = 1;
    for (const ratio of [0.35, 0.68, 1.0]) {
      ctx.beginPath();
      ctx.arc(cx, cy, radius * ratio, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Crosshairs
    ctx.beginPath();
    ctx.moveTo(cx - radius, cy);
    ctx.lineTo(cx + radius, cy);
    ctx.moveTo(cx, cy - radius);
    ctx.lineTo(cx, cy + radius);
    ctx.stroke();

    // Directional labels (Esq / Dir / Frente / Trás)
    ctx.fillStyle = 'rgba(148, 163, 184, 0.65)';
    ctx.font = '600 10px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('FRENTE', cx, cy - radius - 9);
    ctx.fillText('TRÁS', cx, cy + radius + 9);
    ctx.fillText('ESQ', cx - radius - 10, cy);
    ctx.fillText('DIR', cx + radius + 10, cy);

    // Center listener head + headphones icon
    ctx.fillStyle = '#1e2433';
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(cx, cy, 13, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Ear cups
    ctx.fillStyle = '#8b5cf6';
    ctx.fillRect(cx - 17, cy - 5, 4, 10);
    ctx.fillRect(cx + 13, cy - 5, 4, 10);

    // Nose indicator facing front (-Z)
    ctx.fillStyle = '#94a3b8';
    ctx.beginPath();
    ctx.moveTo(cx - 3, cy - 13);
    ctx.lineTo(cx + 3, cy - 13);
    ctx.lineTo(cx, cy - 17);
    ctx.closePath();
    ctx.fill();

    // Sound source position
    const sx = cx + pos.x * radius;
    const sy = cy + pos.z * radius;

    this.trail.push({ x: sx, y: sy });
    if (this.trail.length > 18) this.trail.shift();

    // Motion trail
    for (let i = 0; i < this.trail.length; i++) {
      const p = this.trail[i];
      const alpha = (i / this.trail.length) * (isPlaying ? 0.5 : 0.2);
      ctx.fillStyle = `rgba(6, 182, 212, ${alpha})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 2 + (i / this.trail.length) * 4, 0, Math.PI * 2);
      ctx.fill();
    }

    // Vector beam from listener to source
    ctx.strokeStyle = isPlaying ? 'rgba(139, 92, 246, 0.6)' : 'rgba(139, 92, 246, 0.25)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(sx, sy);
    ctx.stroke();

    // Glowing source orb
    const orbGrad = ctx.createRadialGradient(sx, sy, 1, sx, sy, isPlaying ? 16 : 11);
    orbGrad.addColorStop(0, '#ffffff');
    orbGrad.addColorStop(0.35, isPlaying ? '#22d3ee' : '#a78bfa');
    orbGrad.addColorStop(1, 'rgba(139, 92, 246, 0)');
    ctx.fillStyle = orbGrad;
    ctx.beginPath();
    ctx.arc(sx, sy, isPlaying ? 16 : 11, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(sx, sy, 4.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }
}
