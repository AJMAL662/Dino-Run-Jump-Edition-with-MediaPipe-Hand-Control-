/**
 * JumpInputController
 *
 * Centralizes all jump triggers for the Dino Run game.
 * Keyboard and pointer events call `triggerJump()`, and future input modules
 * (e.g., MediaPipe hand-gesture detection) can call `triggerJump('mediapipe')`
 * or dispatch `new CustomEvent('dino:jump-signal', { detail: { source: 'mediapipe' } })`.
 */
(function (global) {
  'use strict';

  const JUMP_KEYS = new Set(['Space', 'ArrowUp', 'KeyW']);

  class JumpInputController {
    /**
     * @param {object} options
     * @param {HTMLElement} [options.pointerTarget] Element that triggers jump on pointerdown.
     * @param {number} [options.cooldownMs=100] Minimum ms between consecutive external signals.
     * @param {(source: string) => void} [options.onJump] Callback invoked when jump fires.
     */
    constructor({ pointerTarget = null, cooldownMs = 100, onJump = null } = {}) {
      this.pointerTarget = pointerTarget;
      this.cooldownMs = cooldownMs;
      this.listeners = new Set();
      if (typeof onJump === 'function') {
        this.listeners.add(onJump);
      }

      this.lastTriggerBySource = new Map();
      this.activeSources = new Map();
      this._boundKeyDown = this._handleKeyDown.bind(this);
      this._boundPointerDown = this._handlePointerDown.bind(this);
      this._boundCustomSignal = this._handleCustomSignal.bind(this);

      this._attach();
    }

    _attach() {
      global.addEventListener('keydown', this._boundKeyDown);
      global.addEventListener('dino:jump-signal', this._boundCustomSignal);
      if (this.pointerTarget) {
        this.pointerTarget.addEventListener('pointerdown', this._boundPointerDown);
      }
    }

    destroy() {
      global.removeEventListener('keydown', this._boundKeyDown);
      global.removeEventListener('dino:jump-signal', this._boundCustomSignal);
      if (this.pointerTarget) {
        this.pointerTarget.removeEventListener('pointerdown', this._boundPointerDown);
      }
      for (const cleanup of this.activeSources.values()) {
        if (typeof cleanup === 'function') cleanup();
      }
      this.activeSources.clear();
      this.listeners.clear();
    }

    /**
     * Subscribe to jump triggers. Returns an unsubscribe function.
     * @param {(source: string) => void} callback
     */
    subscribe(callback) {
      this.listeners.add(callback);
      return () => this.listeners.delete(callback);
    }

    /**
     * Register an external input adapter (such as MediaPipe hand tracker).
     * The setupFn receives `() => this.triggerJump(name)` and may return a cleanup function.
     * @param {string} name
     * @param {(trigger: () => boolean) => (void | (() => void))} setupFn
     */
    registerExternalSource(name, setupFn) {
      if (this.activeSources.has(name)) {
        const prevCleanup = this.activeSources.get(name);
        if (typeof prevCleanup === 'function') prevCleanup();
      }
      const cleanup = setupFn(() => this.triggerJump(name));
      this.activeSources.set(name, cleanup || null);
    }

    /**
     * Trigger a jump from any input source.
     * @param {string} [source='manual']
     * @returns {boolean} true if dispatched, false if throttled by cooldown
     */
    triggerJump(source = 'manual') {
      const now = performance.now();
      const last = this.lastTriggerBySource.get(source) ?? -Infinity;
      if (now - last < this.cooldownMs) {
        return false;
      }
      this.lastTriggerBySource.set(source, now);

      for (const listener of this.listeners) {
        listener(source);
      }
      return true;
    }

    _handleKeyDown(event) {
      if (!JUMP_KEYS.has(event.code)) return;
      if (event.repeat) return;

      // Avoid hijacking spacebar if user focused a UI button like Sound toggle.
      const tag = event.target && event.target.tagName;
      if (tag === 'BUTTON' || tag === 'INPUT' || tag === 'TEXTAREA') return;

      event.preventDefault();
      this.triggerJump('keyboard');
    }

    _handlePointerDown(event) {
      if (event.button !== undefined && event.button !== 0) return;
      this.triggerJump('pointer');
    }

    _handleCustomSignal(event) {
      const source = (event.detail && event.detail.source) || 'external';
      this.triggerJump(source);
    }
  }

  global.DinoGame = global.DinoGame || {};
  global.DinoGame.JumpInputController = JumpInputController;
})(window);
