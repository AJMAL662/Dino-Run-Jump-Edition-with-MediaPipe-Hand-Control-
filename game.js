/**
 * DinoRunnerGame
 *
 * 2D side-scrolling endless runner inspired by Chrome Dino.
 * Uses a single jump action (`handleJumpSignal()`) to leap over ground obstacles.
 */
(function (global) {
  'use strict';

  const STORAGE_KEY = 'dino_run_high_score_v1';

  const CONFIG = {
    width: 800,
    height: 300,
    groundY: 248,
    dinoX: 72,
    dinoWidth: 44,
    dinoHeight: 48,
    gravity: 2150,
    jumpVelocity: -730,
    baseSpeed: 360,
    maxSpeed: 720,
    speedGainPerScore: 0.35,
    scorePerSecond: 12,
    restartLockMs: 350,
  };

  const OBSTACLE_VARIANTS = [
    { kind: 'small', width: 22, height: 38, count: 1 },
    { kind: 'tall', width: 26, height: 52, count: 1 },
    { kind: 'double', width: 44, height: 42, count: 2 },
    { kind: 'triple', width: 62, height: 44, count: 3 },
  ];

  const STATES = {
    IDLE: 'IDLE',
    RUNNING: 'RUNNING',
    GAME_OVER: 'GAME_OVER',
  };

  class DinoRunnerGame {
    /**
     * @param {object} options
     * @param {HTMLCanvasElement} options.canvas
     * @param {object} [options.sound]
     * @param {(state: object) => void} [options.onHudUpdate]
     */
    constructor({ canvas, sound = null, onHudUpdate = null }) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.sound = sound;
      this.onHudUpdate = onHudUpdate;

      this.state = STATES.IDLE;
      this.highScore = this._loadHighScore();
      this.score = 0;
      this.lastMilestone = 0;
      this.speed = CONFIG.baseSpeed;
      this.gameOverAt = 0;

      this.dino = {
        x: CONFIG.dinoX,
        y: CONFIG.groundY - CONFIG.dinoHeight,
        vy: 0,
        width: CONFIG.dinoWidth,
        height: CONFIG.dinoHeight,
        grounded: true,
        runTimer: 0,
        legFrame: 0,
      };

      this.obstacles = [];
      this.nextSpawnGap = 320;
      this.groundOffset = 0;
      this.pebbles = this._createPebbles();
      this.clouds = this._createClouds();
      this.particles = [];

      this._rafId = null;
      this._lastFrameTime = 0;
      this._loop = this._loop.bind(this);
    }

    start() {
      this._emitHud();
      this._lastFrameTime = performance.now();
      this._rafId = requestAnimationFrame(this._loop);
    }

    stop() {
      if (this._rafId !== null) {
        cancelAnimationFrame(this._rafId);
        this._rafId = null;
      }
    }

    /**
     * Single-command entry point called by JumpInputController
     * (keyboard, pointer, or future MediaPipe hand gesture).
     */
    handleJumpSignal() {
      if (this.state === STATES.IDLE) {
        this._beginRun(true);
        return;
      }

      if (this.state === STATES.GAME_OVER) {
        if (performance.now() - this.gameOverAt >= CONFIG.restartLockMs) {
          this._beginRun(true);
        }
        return;
      }

      if (this.state === STATES.RUNNING && this.dino.grounded) {
        this._performJump();
      }
    }

    _beginRun(jumpImmediately) {
      this.state = STATES.RUNNING;
      this.score = 0;
      this.lastMilestone = 0;
      this.speed = CONFIG.baseSpeed;
      this.obstacles = [];
      this.particles = [];
      this.nextSpawnGap = 420;

      this.dino.y = CONFIG.groundY - CONFIG.dinoHeight;
      this.dino.vy = 0;
      this.dino.grounded = true;
      this.dino.runTimer = 0;
      this.dino.legFrame = 0;

      if (jumpImmediately) {
        this._performJump();
      }
      this._emitHud();
    }

    _performJump() {
      this.dino.vy = CONFIG.jumpVelocity;
      this.dino.grounded = false;
      this._spawnDust(this.dino.x + 14, CONFIG.groundY, 6);
      if (this.sound) this.sound.playJump();
    }

    _loop(now) {
      const rawDt = (now - this._lastFrameTime) / 1000;
      this._lastFrameTime = now;
      // Cap dt so switching browser tabs won't cause huge physics jumps.
      const dt = Math.min(rawDt, 0.05);

      this._update(dt);
      this._render();

      this._rafId = requestAnimationFrame(this._loop);
    }

    _update(dt) {
      this._updateClouds(dt);
      this._updateParticles(dt);

      if (this.state !== STATES.RUNNING) {
        return;
      }

      // Score & smooth speed progression
      this.score += CONFIG.scorePerSecond * dt;
      const intScore = Math.floor(this.score);
      this.speed = Math.min(
        CONFIG.maxSpeed,
        CONFIG.baseSpeed + intScore * CONFIG.speedGainPerScore
      );

      const milestone = Math.floor(intScore / 100);
      if (milestone > this.lastMilestone && intScore > 0) {
        this.lastMilestone = milestone;
        if (this.sound) this.sound.playMilestone();
      }

      if (intScore > this.highScore) {
        this.highScore = intScore;
      }

      // Dino physics
      if (!this.dino.grounded) {
        this.dino.vy += CONFIG.gravity * dt;
        this.dino.y += this.dino.vy * dt;

        const floorY = CONFIG.groundY - this.dino.height;
        if (this.dino.y >= floorY) {
          this.dino.y = floorY;
          this.dino.vy = 0;
          this.dino.grounded = true;
          this._spawnDust(this.dino.x + 18, CONFIG.groundY, 4);
        }
      } else {
        this.dino.runTimer += dt * (this.speed / CONFIG.baseSpeed);
        if (this.dino.runTimer >= 0.09) {
          this.dino.runTimer = 0;
          this.dino.legFrame = 1 - this.dino.legFrame;
        }
      }

      // Ground pebbles
      this.groundOffset = (this.groundOffset + this.speed * dt) % CONFIG.width;
      for (const pebble of this.pebbles) {
        pebble.x -= this.speed * dt;
        if (pebble.x < -10) {
          pebble.x = CONFIG.width + Math.random() * 40;
          pebble.y = CONFIG.groundY + 6 + Math.random() * 16;
        }
      }

      // Obstacles movement & spawning
      for (let i = this.obstacles.length - 1; i >= 0; i--) {
        const obs = this.obstacles[i];
        obs.x -= this.speed * dt;
        if (obs.x + obs.width < -20) {
          this.obstacles.splice(i, 1);
        }
      }

      const lastObstacle = this.obstacles[this.obstacles.length - 1];
      const distanceFromRight = lastObstacle
        ? CONFIG.width - (lastObstacle.x + lastObstacle.width)
        : CONFIG.width;

      if (distanceFromRight >= this.nextSpawnGap) {
        this._spawnObstacle();
      }

      // Collision check
      if (this._checkCollision()) {
        this.state = STATES.GAME_OVER;
        this.gameOverAt = performance.now();
        this._saveHighScore(this.highScore);
        if (this.sound) this.sound.playGameOver();
      }

      this._emitHud();
    }

    _spawnObstacle() {
      const variant =
        OBSTACLE_VARIANTS[Math.floor(Math.random() * OBSTACLE_VARIANTS.length)];
      this.obstacles.push({
        x: CONFIG.width + 16,
        y: CONFIG.groundY - variant.height,
        width: variant.width,
        height: variant.height,
        kind: variant.kind,
        count: variant.count,
      });

      // Minimum fair gap scales with current speed so obstacles stay jumpable.
      const minGap = Math.max(250, this.speed * 0.62);
      const maxExtra = 230;
      this.nextSpawnGap = minGap + Math.random() * maxExtra;
    }

    _checkCollision() {
      // Forgiving inner bounding boxes for fair near-misses.
      const dBox = {
        x: this.dino.x + 10,
        y: this.dino.y + 6,
        w: this.dino.width - 18,
        h: this.dino.height - 10,
      };

      for (const obs of this.obstacles) {
        const oBox = {
          x: obs.x + 4,
          y: obs.y + 4,
          w: obs.width - 8,
          h: obs.height - 6,
        };

        const overlaps =
          dBox.x < oBox.x + oBox.w &&
          dBox.x + dBox.w > oBox.x &&
          dBox.y < oBox.y + oBox.h &&
          dBox.y + dBox.h > oBox.y;

        if (overlaps) return true;
      }
      return false;
    }

    _updateClouds(dt) {
      const cloudSpeed = this.state === STATES.RUNNING ? this.speed * 0.14 : 18;
      for (const cloud of this.clouds) {
        cloud.x -= cloudSpeed * dt;
        if (cloud.x + cloud.width < -20) {
          cloud.x = CONFIG.width + 20 + Math.random() * 80;
          cloud.y = 36 + Math.random() * 75;
        }
      }
    }

    _spawnDust(x, y, count) {
      for (let i = 0; i < count; i++) {
        this.particles.push({
          x: x + (Math.random() - 0.5) * 14,
          y: y - Math.random() * 4,
          vx: -40 - Math.random() * 80,
          vy: -20 - Math.random() * 50,
          life: 0.25 + Math.random() * 0.2,
          maxLife: 0.45,
          size: 2 + Math.random() * 2,
        });
      }
    }

    _updateParticles(dt) {
      for (let i = this.particles.length - 1; i >= 0; i--) {
        const p = this.particles[i];
        p.life -= dt;
        if (p.life <= 0) {
          this.particles.splice(i, 1);
          continue;
        }
        p.x += p.vx * dt;
        p.y += p.vy * dt;
      }
    }

    _render() {
      const ctx = this.ctx;
      ctx.clearRect(0, 0, CONFIG.width, CONFIG.height);

      // Sky background
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, CONFIG.width, CONFIG.height);

      // Clouds
      ctx.fillStyle = '#e4e4e4';
      for (const cloud of this.clouds) {
        this._drawCloud(ctx, cloud.x, cloud.y, cloud.width);
      }

      // Ground line
      ctx.strokeStyle = '#535353';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, CONFIG.groundY);
      ctx.lineTo(CONFIG.width, CONFIG.groundY);
      ctx.stroke();

      // Pebbles
      ctx.fillStyle = '#9a9a9a';
      for (const pebble of this.pebbles) {
        ctx.fillRect(Math.round(pebble.x), Math.round(pebble.y), pebble.w, 2);
      }

      // Dust particles
      for (const p of this.particles) {
        ctx.fillStyle = `rgba(110, 110, 110, ${Math.max(0, p.life / p.maxLife)})`;
        ctx.fillRect(Math.round(p.x), Math.round(p.y), p.size, p.size);
      }

      // Obstacles
      for (const obs of this.obstacles) {
        this._drawObstacle(ctx, obs);
      }

      // Dino
      this._drawDino(ctx, this.dino, this.state === STATES.GAME_OVER);

      // Overlay messages
      if (this.state === STATES.IDLE) {
        this._drawBanner(ctx, 'READY TO RUN', 'Press SPACE, UP, or Tap to Jump');
      } else if (this.state === STATES.GAME_OVER) {
        this._drawBanner(ctx, 'GAME OVER', 'Press SPACE, UP, or Tap to Restart');
      }
    }

    _drawCloud(ctx, x, y, w) {
      const rx = Math.round(x);
      const ry = Math.round(y);
      ctx.fillRect(rx, ry + 6, w, 8);
      ctx.fillRect(rx + 8, ry, w - 18, 10);
      ctx.fillRect(rx + 16, ry - 4, w * 0.4, 6);
    }

    _drawObstacle(ctx, obs) {
      ctx.fillStyle = '#2e7d32';
      const stemWidth = Math.floor(obs.width / obs.count) - (obs.count > 1 ? 4 : 0);
      const gap = obs.count > 1 ? 4 : 0;

      for (let i = 0; i < obs.count; i++) {
        const sx = Math.round(obs.x + i * (stemWidth + gap));
        const h = i % 2 === 1 ? Math.round(obs.height * 0.82) : obs.height;
        const sy = CONFIG.groundY - h;

        // Main stem
        const bodyW = Math.max(8, Math.round(stemWidth * 0.5));
        const bodyX = sx + Math.floor((stemWidth - bodyW) / 2);
        ctx.fillRect(bodyX, sy + 2, bodyW, h - 2);
        ctx.fillRect(bodyX + 2, sy, Math.max(4, bodyW - 4), 2);

        // Left & right cactus arms
        const armW = Math.max(3, Math.floor((stemWidth - bodyW) / 2));
        if (armW >= 3) {
          ctx.fillRect(sx, sy + Math.round(h * 0.32), armW, Math.round(h * 0.28));
          ctx.fillRect(sx, sy + Math.round(h * 0.55), bodyX - sx, 4);

          const rightX = bodyX + bodyW;
          ctx.fillRect(rightX, sy + Math.round(h * 0.42), armW, 4);
          ctx.fillRect(rightX + armW - 3, sy + Math.round(h * 0.22), 3, Math.round(h * 0.24));
        }
      }
    }

    _drawDino(ctx, dino, isDead) {
      const x = Math.round(dino.x);
      const y = Math.round(dino.y);

      ctx.fillStyle = '#333333';

      // Head & snout
      ctx.fillRect(x + 18, y + 2, 22, 14);
      ctx.fillRect(x + 20, y, 18, 2);
      // Jaw
      ctx.fillRect(x + 22, y + 16, 14, 4);
      // Neck & torso
      ctx.fillRect(x + 14, y + 14, 14, 18);
      ctx.fillRect(x + 8, y + 20, 18, 16);
      // Tail
      ctx.fillRect(x + 2, y + 22, 8, 8);
      ctx.fillRect(x, y + 18, 4, 8);
      // Tiny arm
      ctx.fillRect(x + 28, y + 22, 6, 3);
      ctx.fillRect(x + 32, y + 22, 2, 6);

      // Eye
      ctx.fillStyle = '#ffffff';
      if (isDead) {
        ctx.fillRect(x + 23, y + 4, 6, 6);
        ctx.fillStyle = '#333333';
        ctx.fillRect(x + 25, y + 6, 2, 2);
      } else {
        ctx.fillRect(x + 24, y + 5, 4, 4);
      }

      // Legs
      ctx.fillStyle = '#333333';
      if (!dino.grounded || this.state === STATES.IDLE || isDead) {
        ctx.fillRect(x + 12, y + 36, 5, 12);
        ctx.fillRect(x + 21, y + 36, 5, 12);
        ctx.fillRect(x + 12, y + 46, 7, 2);
        ctx.fillRect(x + 21, y + 46, 7, 2);
      } else if (dino.legFrame === 0) {
        ctx.fillRect(x + 12, y + 36, 5, 12);
        ctx.fillRect(x + 12, y + 46, 7, 2);
        ctx.fillRect(x + 21, y + 36, 5, 7);
      } else {
        ctx.fillRect(x + 12, y + 36, 5, 7);
        ctx.fillRect(x + 21, y + 36, 5, 12);
        ctx.fillRect(x + 21, y + 46, 7, 2);
      }
    }

    _drawBanner(ctx, heading, subtext) {
      ctx.save();
      ctx.textAlign = 'center';
      ctx.fillStyle = '#333333';
      ctx.font = 'bold 24px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillText(heading, CONFIG.width / 2, 108);

      ctx.fillStyle = '#666666';
      ctx.font = '14px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillText(subtext, CONFIG.width / 2, 134);
      ctx.restore();
    }

    _createPebbles() {
      const list = [];
      for (let i = 0; i < 28; i++) {
        list.push({
          x: Math.random() * CONFIG.width,
          y: CONFIG.groundY + 6 + Math.random() * 16,
          w: 2 + Math.floor(Math.random() * 6),
        });
      }
      return list;
    }

    _createClouds() {
      return [
        { x: 140, y: 56, width: 48 },
        { x: 420, y: 40, width: 58 },
        { x: 670, y: 74, width: 44 },
      ];
    }

    _loadHighScore() {
      try {
        const raw = global.localStorage.getItem(STORAGE_KEY);
        const parsed = Number.parseInt(raw || '0', 10);
        return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
      } catch {
        return 0;
      }
    }

    _saveHighScore(value) {
      try {
        global.localStorage.setItem(STORAGE_KEY, String(value));
      } catch {
        // Ignore storage errors in restricted contexts.
      }
    }

    _emitHud() {
      if (typeof this.onHudUpdate === 'function') {
        this.onHudUpdate({
          state: this.state,
          score: Math.floor(this.score),
          highScore: this.highScore,
          speed: Math.round(this.speed),
        });
      }
    }
  }

  global.DinoGame = global.DinoGame || {};
  global.DinoGame.DinoRunnerGame = DinoRunnerGame;
  global.DinoGame.STATES = STATES;
})(window);
