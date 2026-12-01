const OPENING_MS = 650;
const FORMATION_MS = 3850;
const LOCK_MS = 550;
const CAMERA_MS = 1200;
const HOLD_MS = 450;
const FORMATION_END_MS = OPENING_MS + FORMATION_MS;
const CAMERA_START_MS = FORMATION_END_MS + LOCK_MS;
const CAMERA_END_MS = CAMERA_START_MS + CAMERA_MS;
const INTRO_END_MS = CAMERA_END_MS + HOLD_MS;

const clamp = (value, min = 0, max = 1) => Math.max(min, Math.min(max, value));

export class AnimationEngine {
  constructor(asciiEngine, grid) {
    this.engine = asciiEngine;
    this.grid = grid;
    this.count = grid.columns * grid.rows;
    this.dx = new Float32Array(this.count);
    this.dy = new Float32Array(this.count);
    this.shimmer = new Float32Array(this.count);
    this.startX = new Float32Array(this.count);
    this.startY = new Float32Array(this.count);
    this.startXRatio = new Float32Array(this.count);
    this.startYRatio = new Float32Array(this.count);
    this.curveX = new Float32Array(this.count);
    this.curveY = new Float32Array(this.count);
    this.curveXRatio = new Float32Array(this.count);
    this.curveYRatio = new Float32Array(this.count);
    this.launchDelay = new Float32Array(this.count);
    this.moveDuration = new Float32Array(this.count);
    this.particleOpacity = new Float32Array(this.count);
    this.targetX = new Float32Array(this.count);
    this.targetY = new Float32Array(this.count);
    this.positionX = new Float32Array(this.count);
    this.positionY = new Float32Array(this.count);
    this.positionAlpha = new Float32Array(this.count);
    this.positionScale = new Float32Array(this.count);
    this.formation = {
      x: this.positionX,
      y: this.positionY,
      alpha: this.positionAlpha,
      scale: this.positionScale,
      scaling: false,
      pulse: 1,
      cinematic: true,
      glow: 0,
      sweepX: 0,
      sweepStrength: 0,
      backgroundLevel: 0
    };
    this.frameState = { camera: null, formation: null, phase: "opening", complete: false };
    this.pointer = { x: 0, y: 0, active: false };
    this.ripples = [];
    this.camera = { x: 0, y: 0, zoom: 1 };
    this.cameraTarget = { x: 0, y: 0, zoom: 1 };
    this.faceCameraTarget = null;
    this.introCameraTarget = { x: 0, y: 0, zoom: 1.035 };
    this.cameraRegion = null;
    this.startedAt = performance.now();
    this.lastTimestamp = this.startedAt;
    this.phaseComplete = false;
    this.reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.initializeParticles();
  }

  initializeParticles() {
    const width = Math.max(1, this.engine.width);
    const height = Math.max(1, this.engine.height);
    const clusterRadius = Math.min(width * 0.12, height * 0.12);
    const goldenAngle = Math.PI * (3 - Math.sqrt(5));

    for (let index = 0; index < this.count; index++) {
      const column = index % this.grid.columns;
      const row = Math.floor(index / this.grid.columns);
      this.positionScale[index] = 1;

      if (this.grid.characters[index] === " ") continue;

      let seed = (Math.imul(index + 1, 2654435761) + 1013904223) >>> 0;
      const random = () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed / 4294967296;
      };

      const angle = index * goldenAngle + (random() - 0.5) * 0.2;
      const radius = 8 + Math.sqrt(random()) * clusterRadius;
      this.startXRatio[index] = 0.5 + Math.cos(angle) * radius / width;
      this.startYRatio[index] = 0.5 + Math.sin(angle) * radius / height;
      this.curveXRatio[index] = random() - 0.5;

      const hasGapNeighbor =
        column === 0 || this.grid.characters[index - 1] === " " ||
        column === this.grid.columns - 1 || this.grid.characters[index + 1] === " " ||
        row === 0 || this.grid.characters[index - this.grid.columns] === " " ||
        row === this.grid.rows - 1 || this.grid.characters[index + this.grid.columns] === " ";
      const detail = clamp(this.grid.importance[index] || 0);
      const proposedDelay = hasGapNeighbor
        ? 180 + random() * 650
        : detail > 0.28
          ? 700 + random() * 1050
          : 1450 + random() * 900;
      const duration = 1450 + random() * 750;

      this.moveDuration[index] = duration;
      this.launchDelay[index] = Math.min(proposedDelay, FORMATION_END_MS - duration);
      this.particleOpacity[index] = 0.84 + random() * 0.16;
    }
    this.reflowParticles();
  }

  reflowParticles() {
    const width = Math.max(1, this.engine.width);
    const height = Math.max(1, this.engine.height);
    for (let index = 0; index < this.count; index++) {
      const target = this.engine.mapGridToScreen(
        index % this.grid.columns,
        Math.floor(index / this.grid.columns)
      );
      this.targetX[index] = target.x;
      this.targetY[index] = target.y;
      this.positionX[index] = target.x;
      this.positionY[index] = target.y;
      if (this.grid.characters[index] === " ") continue;
      this.startX[index] = this.startXRatio[index] * width;
      this.startY[index] = this.startYRatio[index] * height;
      const pathX = target.x - this.startX[index];
      const pathY = target.y - this.startY[index];
      const pathLength = Math.hypot(pathX, pathY) || 1;
      const curveAmount = this.curveXRatio[index] * Math.min(110, pathLength * 0.16);
      this.curveX[index] = -pathY / pathLength * curveAmount;
      this.curveY[index] = pathX / pathLength * curveAmount;
    }
    this.setCameraTarget(this.cameraRegion);
  }

  resize() {
    this.reflowParticles();
  }

  setPriorityRegion(region) {
    if (!region) return;
    const left = Math.max(0, region.x);
    const top = Math.max(0, region.y);
    const right = Math.min(this.grid.columns, left + region.width);
    const bottom = Math.min(this.grid.rows, top + region.height);

    for (let row = Math.floor(top); row < bottom; row++) {
      for (let column = Math.floor(left); column < right; column++) {
        const index = row * this.grid.columns + column;
        this.launchDelay[index] *= 0.62;
      }
    }
  }

  setCameraTarget(region) {
    if (!region) {
      this.cameraRegion = null;
      this.faceCameraTarget = null;
      const focus = this.engine.mapGridToScreen(
        this.grid.columns * 0.5,
        this.grid.rows * 0.32
      );
      this.introCameraTarget = {
        x: focus.x - this.engine.width * 0.5,
        y: focus.y - this.engine.height * 0.5,
        zoom: 1.035
      };
      return;
    }
    this.cameraRegion = region;
    const point = this.engine.mapGridToScreen(
      region.x + region.width * 0.5,
      region.y + region.height * 0.4
    );
    this.faceCameraTarget = {
      x: point.x - this.engine.width * 0.5,
      y: point.y - this.engine.height * 0.5,
      zoom: 1.07
    };
    this.introCameraTarget = this.faceCameraTarget;
  }

  resetCamera() {
    this.cameraTarget.x = 0;
    this.cameraTarget.y = 0;
    this.cameraTarget.zoom = 1;
  }

  replay() {
    this.startedAt = performance.now();
    this.phaseComplete = false;
    this.camera.x = 0;
    this.camera.y = 0;
    this.camera.zoom = 1;
    this.cameraTarget.x = 0;
    this.cameraTarget.y = 0;
    this.cameraTarget.zoom = 1;
    this.ripples.length = 0;
    this.dx.fill(0);
    this.dy.fill(0);
    this.shimmer.fill(0);
  }

  addRipple(x, y, strength = 12) {
    this.ripples.push({ x, y, radius: 0, strength, age: 0 });
    if (this.ripples.length > 8) this.ripples.shift();
  }

  pointerMove(clientX, clientY, velocity) {
    const rect = this.engine.canvas.getBoundingClientRect();
    this.pointer.x = clientX - rect.left;
    this.pointer.y = clientY - rect.top;
    this.pointer.active = true;
    if (velocity > 1.4) {
      this.addRipple(this.pointer.x, this.pointer.y, Math.min(18, velocity * 5));
    }
  }

  pointerLeave() {
    this.pointer.active = false;
  }

  update(timestamp, enabled) {
    const elapsed = this.reducedMotion
      ? INTRO_END_MS
      : Math.max(0, timestamp - this.startedAt);
    const phase = this.getPhase(elapsed);
    const introActive = elapsed < INTRO_END_MS && !this.reducedMotion;
    this.phaseComplete = !introActive;

    if (introActive) {
      this.updateFormation(elapsed);
      if (elapsed >= CAMERA_START_MS) {
        const target = this.faceCameraTarget || this.introCameraTarget;
        const cameraProgress = clamp((elapsed - CAMERA_START_MS) / CAMERA_MS);
        const eased = this.easeInOut(cameraProgress);
        this.camera.x = target.x * eased;
        this.camera.y = target.y * eased;
        this.camera.zoom = 1 + (target.zoom - 1) * eased;

        if (this.faceCameraTarget) {
          this.cameraTarget.x = target.x;
          this.cameraTarget.y = target.y;
          this.cameraTarget.zoom = target.zoom;
        } else if (elapsed >= CAMERA_END_MS) {
          const settleProgress = clamp((elapsed - CAMERA_END_MS) / HOLD_MS);
          const settle = this.easeInOut(settleProgress);
          this.camera.x = target.x * (1 - settle);
          this.camera.y = target.y * (1 - settle);
          this.camera.zoom = target.zoom + (1 - target.zoom) * settle;
        }
      } else {
        this.camera.x = 0;
        this.camera.y = 0;
        this.camera.zoom = 1;
      }
    } else {
      if (enabled) {
        this.updateLiving(timestamp);
        this.camera.x += (this.cameraTarget.x - this.camera.x) * 0.025;
        this.camera.y += (this.cameraTarget.y - this.camera.y) * 0.025;
        this.camera.zoom += (this.cameraTarget.zoom - this.camera.zoom) * 0.025;
      } else {
        this.dx.fill(0);
        this.dy.fill(0);
        this.shimmer.fill(0);
      }
    }

    this.lastTimestamp = timestamp;
    this.frameState.camera = this.camera;
    this.frameState.formation = introActive ? this.formation : null;
    this.frameState.phase = phase;
    this.frameState.complete = this.phaseComplete;
    return this.frameState;
  }

  updateFormation(elapsed) {
    this.formation.scaling = false;
    this.formation.cinematic = true;
    this.formation.glow = clamp(1 - Math.max(0, elapsed - 150) / 650);
    this.formation.sweepStrength = 0;
    this.formation.backgroundLevel = 0;

    if (elapsed < FORMATION_END_MS) {
      this.formation.pulse = 1;
      for (let index = 0; index < this.count; index++) {
        if (this.grid.characters[index] === " ") continue;
        const delay = this.launchDelay[index];
        const elapsedSinceLaunch = elapsed - delay;
        this.positionScale[index] = 1;
        if (elapsedSinceLaunch <= 0) {
          this.positionX[index] = this.startX[index];
          this.positionY[index] = this.startY[index];
          this.positionAlpha[index] = 0;
          continue;
        }

        const progress = clamp(elapsedSinceLaunch / this.moveDuration[index]);
        const eased = this.easeInOut(progress);
        const arc = Math.sin(progress * Math.PI);
        this.positionX[index] = this.startX[index] +
          (this.targetX[index] - this.startX[index]) * eased +
          this.curveX[index] * arc;
        this.positionY[index] = this.startY[index] +
          (this.targetY[index] - this.startY[index]) * eased +
          this.curveY[index] * arc;
        const fade = clamp(elapsedSinceLaunch / 220);
        this.positionAlpha[index] = this.particleOpacity[index] *
          (1 - Math.pow(1 - fade, 3));
      }
      return;
    }

    for (let index = 0; index < this.count; index++) {
      this.positionX[index] = this.targetX[index];
      this.positionY[index] = this.targetY[index];
      this.positionAlpha[index] = 1;
      this.positionScale[index] = 1;
      if (elapsed >= INTRO_END_MS - 350 && this.grid.characters[index] !== " ") {
        const row = Math.floor(index / this.grid.columns);
        const column = index - row * this.grid.columns;
        const time = (this.startedAt + elapsed) * 0.001;
        const shimmer = 0.5 + 0.5 * Math.sin(
          time * 0.28 + column * 0.19 + row * 0.11
        );
        const blend = clamp((elapsed - (INTRO_END_MS - 350)) / 350);
        this.shimmer[index] = shimmer * blend;
      }
    }
    this.formation.scaling = false;
    const lockProgress = clamp((elapsed - FORMATION_END_MS) / LOCK_MS);
    this.formation.pulse = 1 + 0.008 * Math.sin(lockProgress * Math.PI);
    this.formation.glow = 0;

    if (elapsed < CAMERA_START_MS) {
      this.formation.sweepStrength = 0;
      return;
    }

    const cameraProgress = clamp((elapsed - CAMERA_START_MS) / CAMERA_MS);
    this.formation.sweepX = -this.engine.width * 0.12 +
      cameraProgress * this.engine.width * 1.24;
    this.formation.sweepStrength = elapsed < CAMERA_END_MS
      ? 0.14 * Math.sin(cameraProgress * Math.PI)
      : 0;
    this.formation.pulse = 1;
    this.formation.backgroundLevel = 5 * clamp((elapsed - CAMERA_END_MS) / HOLD_MS);
  }

  updateLiving(timestamp) {
    const delta = Math.min(50, Math.max(1, timestamp - this.lastTimestamp));
    const time = timestamp * 0.001;

    for (let rippleIndex = this.ripples.length - 1; rippleIndex >= 0; rippleIndex--) {
      const ripple = this.ripples[rippleIndex];
      ripple.age += delta;
      ripple.radius += delta * 0.14;
      if (ripple.age > 900) this.ripples.splice(rippleIndex, 1);
    }

    for (let row = 0; row < this.grid.rows; row++) {
      const baseY = this.engine.offsetY + row * this.engine.lineHeight;
      for (let column = 0; column < this.grid.columns; column++) {
        const index = row * this.grid.columns + column;
        if (this.grid.characters[index] === " ") continue;
        let dx = 0;
        let dy = 0;
        const baseX = this.engine.offsetX + column * this.engine.characterWidth;

        if (row < this.grid.rows * 0.28) {
          const wave = 0.5 + 0.5 * Math.sin(row * 0.32 + column * 0.018);
          dx += Math.sin(time * 0.9 + row * 0.16 + column * 0.04) * (1.2 + wave * 1.8);
          dy += Math.sin(time * 0.55 + column * 0.08) * 0.45;
        }
        if (row > this.grid.rows * 0.68) {
          dy += Math.sin(time * 1.05 + column * 0.05) * 0.38;
        }

        if (this.pointer.active) {
          const px = baseX - this.pointer.x;
          const py = baseY - this.pointer.y;
          const distanceSquared = px * px + py * py;
          const radius = 88;
          if (distanceSquared < radius * radius) {
            const distance = Math.sqrt(distanceSquared) || 1;
            const force = (1 - distance / radius) * 5.5;
            dx += (px / distance) * force;
            dy += (py / distance) * force;
          }
        }

        for (let rippleIndex = 0; rippleIndex < this.ripples.length; rippleIndex++) {
          const ripple = this.ripples[rippleIndex];
          const rx = baseX - ripple.x;
          const ry = baseY - ripple.y;
          const distance = Math.sqrt(rx * rx + ry * ry) || 1;
          const band = Math.abs(distance - ripple.radius);
          if (band < 24) {
            const fade = Math.max(0, 1 - ripple.age / 900);
            const force = (1 - band / 24) * ripple.strength * fade;
            dx += (rx / distance) * force;
            dy += (ry / distance) * force;
          }
        }

        this.dx[index] += (dx - this.dx[index]) * 0.14;
        this.dy[index] += (dy - this.dy[index]) * 0.14;
        this.shimmer[index] = 0.5 +
          0.5 * Math.sin(time * 0.28 + column * 0.19 + row * 0.11);
      }
    }
  }

  getPhase(elapsed) {
    if (this.reducedMotion) return "living";
    if (elapsed < OPENING_MS) return "opening";
    if (elapsed < FORMATION_END_MS) return "forming";
    if (elapsed < CAMERA_START_MS) return "lock";
    if (elapsed < CAMERA_END_MS) return "camera";
    if (elapsed < INTRO_END_MS) return "hold";
    return "living";
  }

  easeInOut(value) {
    return value < 0.5
      ? 4 * value * value * value
      : 1 - Math.pow(-2 * value + 2, 3) / 2;
  }
}
