/**
 * Entry point wiring the game engine, sound effects, HUD,
 * JumpInputController, and MediaPipeHandController.
 */
(function (global) {
  'use strict';

  const {
    DinoRunnerGame,
    JumpInputController,
    MediaPipeHandController,
    RetroSound,
  } = global.DinoGame;

  const canvas = document.getElementById('game-canvas');
  const currentScoreEl = document.getElementById('current-score');
  const highScoreEl = document.getElementById('high-score');
  const inputBadgeEl = document.getElementById('input-badge');
  const soundToggleBtn = document.getElementById('sound-toggle');

  const cameraToggleBtn = document.getElementById('camera-toggle');
  const gestureModeSelect = document.getElementById('gesture-mode');
  const gestureStatusEl = document.getElementById('gesture-status');
  const webcamBoxEl = document.getElementById('webcam-box');
  const webcamVideoEl = document.getElementById('webcam-video');
  const handOverlayEl = document.getElementById('hand-overlay');

  const formatScore = (n) => String(Math.min(99999, Math.max(0, n))).padStart(5, '0');

  const sound = new RetroSound();
  soundToggleBtn.addEventListener('click', () => {
    sound.enabled = !sound.enabled;
    soundToggleBtn.textContent = sound.enabled ? 'Sound: ON' : 'Sound: OFF';
    soundToggleBtn.setAttribute('aria-pressed', String(sound.enabled));
    soundToggleBtn.blur();
  });

  const game = new DinoRunnerGame({
    canvas,
    sound,
    onHudUpdate: ({ score, highScore }) => {
      currentScoreEl.textContent = formatScore(score);
      highScoreEl.textContent = formatScore(highScore);
    },
  });

  const input = new JumpInputController({
    pointerTarget: canvas,
    cooldownMs: 90,
    onJump: (source) => {
      if (source === 'mediapipe') {
        inputBadgeEl.textContent = 'Input: MediaPipe Hand';
      } else if (source === 'keyboard') {
        inputBadgeEl.textContent = 'Input: Keyboard';
      } else if (source === 'pointer') {
        inputBadgeEl.textContent = 'Input: Tap / Click';
      }
      game.handleJumpSignal();
    },
  });

  const handController = new MediaPipeHandController({
    videoEl: webcamVideoEl,
    overlayCanvas: handOverlayEl,
    onJumpSignal: () => input.triggerJump('mediapipe'),
    onStatus: ({ state, message, gestureActive }) => {
      gestureStatusEl.textContent = message;
      gestureStatusEl.classList.remove('is-ready', 'is-jump', 'is-error');
      if (gestureActive) {
        gestureStatusEl.classList.add('is-jump');
      } else if (state === 'ready') {
        gestureStatusEl.classList.add('is-ready');
      } else if (state === 'error') {
        gestureStatusEl.classList.add('is-error');
      }

      const active = handController.running || state === 'loading';
      webcamBoxEl.classList.toggle('is-off', !handController.running);
      cameraToggleBtn.setAttribute('aria-pressed', String(active));
      cameraToggleBtn.textContent = active ? 'Stop Hand Control' : 'Enable Hand Control';
    },
  });

  gestureModeSelect.addEventListener('change', () => {
    handController.setMode(gestureModeSelect.value);
    gestureModeSelect.blur();
  });

  cameraToggleBtn.addEventListener('click', async () => {
    cameraToggleBtn.blur();
    if (handController.running) {
      handController.stop();
    } else {
      await handController.start();
    }
  });

  game.start();

  // Clean up camera stream if tab closes.
  global.addEventListener('beforeunload', () => handController.stop());

  // Expose hooks for debugging or external extensions.
  global.dinoApp = {
    game,
    input,
    handController,
    triggerJump: (source = 'mediapipe') => input.triggerJump(source),
  };
})(window);
