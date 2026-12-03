/**
 * MediaPipeHandController
 *
 * Uses @mediapipe/tasks-vision HandLandmarker in the browser to detect
 * hand gestures from a webcam feed and emit edge-triggered jump signals
 * into JumpInputController.
 */
(function (global) {
  'use strict';

  const TASKS_VISION_CDN =
    'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs';
  const WASM_ROOT =
    'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm';
  const HAND_MODEL_URL =
    'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

  // MediaPipe 21-landmark hand skeleton connections for overlay rendering.
  const HAND_CONNECTIONS = [
    [0, 1], [1, 2], [2, 3], [3, 4],
    [0, 5], [5, 6], [6, 7], [7, 8],
    [5, 9], [9, 10], [10, 11], [11, 12],
    [9, 13], [13, 14], [14, 15], [15, 16],
    [13, 17], [17, 18], [18, 19], [19, 20],
    [0, 17],
  ];

  const GESTURE_MODES = {
    PINCH: 'pinch',
    OPEN_PALM: 'open_palm',
    INDEX_UP: 'index_up',
  };

  function dist2D(a, b) {
    const dx = a.x - b.x;
    const dy = a.y - b.y;
    return Math.hypot(dx, dy);
  }

  class MediaPipeHandController {
    /**
     * @param {object} options
     * @param {HTMLVideoElement} options.videoEl
     * @param {HTMLCanvasElement} options.overlayCanvas
     * @param {() => void} options.onJumpSignal
     * @param {(status: { state: string, message: string, gestureActive?: boolean, handDetected?: boolean }) => void} [options.onStatus]
     */
    constructor({ videoEl, overlayCanvas, onJumpSignal, onStatus = null }) {
      this.videoEl = videoEl;
      this.overlayCanvas = overlayCanvas;
      this.overlayCtx = overlayCanvas.getContext('2d');
      this.onJumpSignal = onJumpSignal;
      this.onStatus = onStatus;

      this.mode = GESTURE_MODES.PINCH;
      this.running = false;
      this.handLandmarker = null;
      this.stream = null;
      this._rafId = null;
      this._lastVideoTime = -1;
      this._lastTimestampMs = -1;
      this._gestureLatched = false;
    }

    setMode(mode) {
      if (Object.values(GESTURE_MODES).includes(mode)) {
        this.mode = mode;
        this._gestureLatched = false;
      }
    }

    async start() {
      if (this.running) return;

      if (!global.navigator || !global.navigator.mediaDevices || !global.navigator.mediaDevices.getUserMedia) {
        this._emitStatus('error', 'Webcam API unavailable in this browser.');
        return;
      }

      try {
        this._emitStatus('loading', 'Requesting camera permission...');
        this.stream = await global.navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 320 }, height: { ideal: 240 }, facingMode: 'user' },
          audio: false,
        });

        this.videoEl.srcObject = this.stream;
        await this.videoEl.play();

        if (!this.handLandmarker) {
          this._emitStatus('loading', 'Loading MediaPipe hand model...');
          this.handLandmarker = await this._createLandmarker();
        }

        this.running = true;
        this._lastVideoTime = -1;
        this._gestureLatched = false;
        this._emitStatus('ready', 'Hand tracking active — show your hand.', false, false);
        this._tick();
      } catch (err) {
        this.stop();
        const msg = err && err.name === 'NotAllowedError'
          ? 'Camera permission denied.'
          : err && err.name === 'NotFoundError'
            ? 'No webcam device found.'
            : `Hand tracking error: ${(err && err.message) || 'Unknown error'}`;
        this._emitStatus('error', msg);
      }
    }

    stop() {
      this.running = false;
      this._gestureLatched = false;
      if (this._rafId !== null) {
        cancelAnimationFrame(this._rafId);
        this._rafId = null;
      }
      if (this.stream) {
        for (const track of this.stream.getTracks()) {
          track.stop();
        }
        this.stream = null;
      }
      if (this.videoEl) {
        this.videoEl.srcObject = null;
      }
      this._clearOverlay();
      this._emitStatus('idle', 'Camera off — keyboard/tap active.');
    }

    async _createLandmarker() {
      const visionPkg = await import(TASKS_VISION_CDN);
      const { FilesetResolver, HandLandmarker } = visionPkg;
      const vision = await FilesetResolver.forVisionTasks(WASM_ROOT);

      try {
        return await HandLandmarker.createFromOptions(vision, {
          baseOptions: { modelAssetPath: HAND_MODEL_URL, delegate: 'GPU' },
          runningMode: 'VIDEO',
          numHands: 1,
          minHandDetectionConfidence: 0.55,
          minHandPresenceConfidence: 0.55,
          minTrackingConfidence: 0.55,
        });
      } catch {
        // Fallback to CPU delegate if WebGL/GPU delegate is unavailable.
        return await HandLandmarker.createFromOptions(vision, {
          baseOptions: { modelAssetPath: HAND_MODEL_URL, delegate: 'CPU' },
          runningMode: 'VIDEO',
          numHands: 1,
          minHandDetectionConfidence: 0.55,
          minHandPresenceConfidence: 0.55,
          minTrackingConfidence: 0.55,
        });
      }
    }

    _tick() {
      if (!this.running) return;

      const video = this.videoEl;
      if (video.readyState >= 2 && video.currentTime !== this._lastVideoTime) {
        this._lastVideoTime = video.currentTime;
        const now = Math.max(performance.now(), this._lastTimestampMs + 1);
        this._lastTimestampMs = now;

        const results = this.handLandmarker.detectForVideo(video, now);
        this._processResults(results);
      }

      this._rafId = requestAnimationFrame(() => this._tick());
    }

    /**
     * Evaluate landmarks, render skeleton overlay, and fire rising-edge jump signals.
     * Exposed as a method so gesture classification can also be unit/integration tested.
     */
    _processResults(results) {
      this._clearOverlay();
      const landmarks = results && results.landmarks && results.landmarks[0];

      if (!landmarks || landmarks.length < 21) {
        this._gestureLatched = false;
        this._emitStatus('ready', 'Show one hand in view...', false, false);
        return;
      }

      const active = this._evaluateGesture(landmarks);
      this._drawLandmarks(landmarks, active);

      if (active && !this._gestureLatched) {
        this._gestureLatched = true;
        if (typeof this.onJumpSignal === 'function') {
          this.onJumpSignal();
        }
      } else if (!active && this._gestureLatched) {
        this._gestureLatched = false;
      }

      this._emitStatus(
        'ready',
        active ? 'JUMP gesture detected!' : 'Hand tracked — ready for gesture',
        active,
        true
      );
    }

    _evaluateGesture(lm) {
      // Palm scale = wrist (0) to middle finger MCP (9), avoids camera-distance drift.
      const palmScale = Math.max(0.05, dist2D(lm[0], lm[9]));

      if (this.mode === GESTURE_MODES.PINCH) {
        const pinchRatio = dist2D(lm[4], lm[8]) / palmScale;
        // Hysteresis prevents jitter near the threshold.
        return this._gestureLatched ? pinchRatio < 0.48 : pinchRatio < 0.34;
      }

      if (this.mode === GESTURE_MODES.INDEX_UP) {
        // Index extended: tip (8) clearly above PIP (6) & MCP (5), while middle tip (12) is folded.
        const indexExtended = lm[8].y < lm[6].y - 0.04 && lm[6].y < lm[5].y;
        const middleFolded = lm[12].y > lm[10].y - 0.01;
        return indexExtended && middleFolded;
      }

      // OPEN_PALM: count extended fingers (index, middle, ring, pinky).
      const fingerPairs = [
        [8, 6],
        [12, 10],
        [16, 14],
        [20, 18],
      ];
      let extendedCount = 0;
      for (const [tip, pip] of fingerPairs) {
        if (lm[tip].y < lm[pip].y - 0.02) {
          extendedCount += 1;
        }
      }
      return this._gestureLatched ? extendedCount >= 2 : extendedCount >= 3;
    }

    _clearOverlay() {
      const ctx = this.overlayCtx;
      if (!ctx) return;
      ctx.clearRect(0, 0, this.overlayCanvas.width, this.overlayCanvas.height);
    }

    _drawLandmarks(lm, active) {
      const ctx = this.overlayCtx;
      const w = this.overlayCanvas.width;
      const h = this.overlayCanvas.height;

      // Mirror X to match mirrored webcam preview.
      const toX = (nx) => (1 - nx) * w;
      const toY = (ny) => ny * h;

      ctx.save();
      ctx.strokeStyle = active ? '#16a34a' : '#38bdf8';
      ctx.lineWidth = 2;
      for (const [a, b] of HAND_CONNECTIONS) {
        ctx.beginPath();
        ctx.moveTo(toX(lm[a].x), toY(lm[a].y));
        ctx.lineTo(toX(lm[b].x), toY(lm[b].y));
        ctx.stroke();
      }

      for (let i = 0; i < lm.length; i++) {
        const isTriggerTip = this.mode === GESTURE_MODES.PINCH && (i === 4 || i === 8);
        ctx.fillStyle = isTriggerTip ? (active ? '#22c55e' : '#facc15') : '#ffffff';
        ctx.beginPath();
        ctx.arc(toX(lm[i].x), toY(lm[i].y), isTriggerTip ? 4.5 : 2.8, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    _emitStatus(state, message, gestureActive = false, handDetected = false) {
      if (typeof this.onStatus === 'function') {
        this.onStatus({ state, message, gestureActive, handDetected });
      }
    }
  }

  global.DinoGame = global.DinoGame || {};
  global.DinoGame.MediaPipeHandController = MediaPipeHandController;
  global.DinoGame.GESTURE_MODES = GESTURE_MODES;
})(window);
