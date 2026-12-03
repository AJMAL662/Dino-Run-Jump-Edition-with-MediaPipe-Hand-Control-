/**
 * RetroSound
 *
 * Lightweight procedural Web Audio API sound effects (no external audio files).
 */
(function (global) {
  'use strict';

  class RetroSound {
    constructor() {
      this.enabled = true;
      this.ctx = null;
    }

    _ensureContext() {
      if (!this.enabled) return null;
      if (!this.ctx) {
        const AudioCtx = global.AudioContext || global.webkitAudioContext;
        if (!AudioCtx) return null;
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }

    _tone(freqStart, freqEnd, durationSec, type = 'square', gainPeak = 0.08, delaySec = 0) {
      const ctx = this._ensureContext();
      if (!ctx) return;

      const start = ctx.currentTime + delaySec;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = type;
      osc.frequency.setValueAtTime(freqStart, start);
      if (freqEnd !== freqStart) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), start + durationSec);
      }

      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(gainPeak, start + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + durationSec);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(start);
      osc.stop(start + durationSec + 0.02);
    }

    playJump() {
      this._tone(320, 620, 0.09, 'square', 0.06);
    }

    playMilestone() {
      this._tone(587.33, 587.33, 0.08, 'square', 0.05, 0);
      this._tone(880, 880, 0.14, 'square', 0.05, 0.09);
    }

    playGameOver() {
      this._tone(240, 95, 0.22, 'sawtooth', 0.07);
    }
  }

  global.DinoGame = global.DinoGame || {};
  global.DinoGame.RetroSound = RetroSound;
})(window);
