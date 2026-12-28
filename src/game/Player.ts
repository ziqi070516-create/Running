import * as THREE from 'three';

export class Player {
  public readonly camera: THREE.PerspectiveCamera;
  public readonly position = new THREE.Vector3(0, 0, 19);
  public readonly velocity = new THREE.Vector3();

  public readonly radius = 0.45;
  public readonly height = 1.75;
  public readonly eyeHeight = 1.6;

  public hp = 100;
  public readonly maxHp = 100;
  // The player spawns standing on the floor.
  public isGrounded = true;

  public yaw = 0;
  private pitch = 0;
  private readonly sensitivity = 0.0022;
  /** User-adjustable multiplier (settings slider, persisted by Game). */
  public sensitivityMultiplier = 1;
  /** Extra look damping while aiming down sights / scoped. */
  public aimSensitivityScale = 1;
  public isSprinting = false;
  public onJump: (() => void) | null = null;
  /** Ignore synthetic mouse jumps right after pointer lock engages. */
  public lookGraceUntil = 0;

  private readonly walkSpeed = 6.5;
  private readonly sprintSpeed = 8.8;
  private readonly jumpSpeed = 7.8;
  private readonly gravity = 21;

  private readonly keys = new Set<string>();
  private touchMoveX = 0;
  private touchMoveY = 0;
  private touchSprint = false;
  private damageCooldown = 0;
  private boostTimer = 0;
  public gravityScale = 1;
  public wallRunning = false;
  public onIce = false;
  public wallSide = 0; // -1 wall on left, +1 wall on right
  public grappleTarget: THREE.Vector3 | null = null;
  private grappleTimer = 0;
  private roll = 0;
  public wallRunCooldown = 0;
  private teleportGrace = 0;
  public speedMultiplier = 1;
  public sprintMultiplier = 1;
  /** Daily-challenge speed modifier (疾跑), multiplies final speed. */
  public dailySpeedFactor = 1;
  /** Firing non-pistol guns briefly drops sprint to walk speed. */
  public sprintSlowTimer = 0;
  /** Item battle: banana slip briefly cuts move speed. */
  public slipTimer = 0;
  private grapplePullSpeed = 17;
  private windVelocity = new THREE.Vector3();
  private pushVelocity = new THREE.Vector3();
  private shakeTimer = 0;
  // Lets a jump pressed slightly before landing still register.
  private jumpBuffer = 0;
  private readonly mapHalfSize: number;

  private readonly forwardVec = new THREE.Vector3();
  private readonly rightVec = new THREE.Vector3();
  private readonly moveDir = new THREE.Vector3();
  private readonly playerBox = new THREE.Box3();
  private readonly boxMin = new THREE.Vector3();
  private readonly boxMax = new THREE.Vector3();

  constructor(camera: THREE.PerspectiveCamera, mapHalfSize: number) {
    this.camera = camera;
    this.mapHalfSize = mapHalfSize;
    this.camera.rotation.order = 'YXZ';
    this.syncCamera();
    this.bindEvents();
  }

  private bindEvents(): void {
    window.addEventListener('keydown', (e) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      // Stop Space from scrolling or re-triggering a focused menu button.
      if (e.code === 'Space') e.preventDefault();
      this.keys.add(e.code);
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });
    window.addEventListener('blur', () => {
      this.keys.clear();
    });
    document.addEventListener('mousemove', (e) => {
      if (document.pointerLockElement === null) return;
      if (performance.now() < this.lookGraceUntil) return;
      if (Math.abs(e.movementX) > 260 || Math.abs(e.movementY) > 260) return;
      this.applyLookDelta(e.movementX, e.movementY, 1);
    });
  }

  public applyLookDelta(dx: number, dy: number, scale = 1.6): void {
    const k = this.sensitivity * scale * this.sensitivityMultiplier * this.aimSensitivityScale;
    this.yaw -= dx * k;
    this.pitch -= dy * k;
    const maxPitch = Math.PI / 2 - 0.05;
    this.pitch = Math.max(-maxPitch, Math.min(maxPitch, this.pitch));
  }

  public setTouchMove(x: number, y: number, sprint: boolean): void {
    this.touchMoveX = x;
    this.touchMoveY = y;
    this.touchSprint = sprint;
  }

  public triggerJump(): void {
    if (this.isGrounded) {
      this.doJump();
    } else {
      this.jumpBuffer = 0.15;
    }
  }

  private doJump(): void {
    this.onJump?.();
    this.velocity.y = this.jumpSpeed * (this.gravityScale < 1 ? 0.82 : 1);
    this.isGrounded = false;
    this.jumpBuffer = 0;
  }

  public clearInputs(): void {
    this.keys.clear();
    this.touchMoveX = 0;
    this.touchMoveY = 0;
    this.touchSprint = false;
    this.jumpBuffer = 0;
  }

  public teleport(pos: THREE.Vector3, yaw: number): void {
    this.position.copy(pos);
    this.velocity.set(0, 0, 0);
    this.yaw = yaw;
    this.pitch = 0;
    this.isGrounded = false;
    this.clearInputs();
    this.windVelocity.set(0, 0, 0);
    this.pushVelocity.set(0, 0, 0);
    this.teleportGrace = 0;
    this.syncCamera();
  }

  /**
   * Shotgun recoil boost (step 3): mid-air target hits kick the player
   * up like a capped double jump. vy is hard-capped so it can never
   * out-climb a normal jump by more than ~0.9m (anti checkpoint-skip).
   */
  public recoilBoost(): void {
    // Spec: vy reset to +5.5 (80% of jump), no horizontal gain.
    this.velocity.y = 5.5;
    this.isGrounded = false;
    this.jumpBuffer = 0;
  }

  public bounce(power: number): void {
    this.velocity.y = power;
    this.isGrounded = false;
    this.jumpBuffer = 0;
  }

  /** Shoved by the other racer: horizontal impulse + small hop + shake. */
  public applyPush(dx: number, dz: number, power: number): void {
    this.pushVelocity.x += dx * power;
    this.pushVelocity.z += dz * power;
    this.velocity.y = Math.max(this.velocity.y, 3.4);
    this.isGrounded = false;
    this.shakeTimer = 0.35;
  }

  public applyWind(force: THREE.Vector3, dt: number): void {
    this.windVelocity.addScaledVector(force, dt);
    this.windVelocity.multiplyScalar(Math.max(0, 1 - dt * 1.6));
  }

  public startGrapple(target: THREE.Vector3, pullSpeed = 17): void {
    this.grappleTarget = target.clone();
    this.grappleTimer = 1.8;
    this.grapplePullSpeed = pullSpeed;
    this.isGrounded = false;
  }

  public addShake(amount: number): void {
    this.shakeTimer = Math.max(this.shakeTimer, Math.min(0.4, amount));
  }

  public boost(duration: number): void {
    this.boostTimer = Math.max(this.boostTimer, duration);
  }

  public get boostRemaining(): number {
    return this.boostTimer;
  }

  public reset(): void {
    this.position.set(0, 0, 19);
    this.velocity.set(0, 0, 0);
    this.yaw = 0;
    this.pitch = 0;
    this.hp = this.maxHp;
    this.damageCooldown = 0;
    this.isGrounded = true;
    this.clearInputs();
    this.syncCamera();
  }

  public takeDamage(amount: number): boolean {
    if (this.damageCooldown > 0 || this.hp <= 0) return false;
    this.hp = Math.max(0, this.hp - amount);
    this.damageCooldown = 0.75;
    return true;
  }

  public update(dt: number, colliders: THREE.Box3[]): void {
    if (this.wallRunCooldown > 0) {
      this.wallRunCooldown = Math.max(0, this.wallRunCooldown - dt);
    }
    if (this.damageCooldown > 0) {
      this.damageCooldown = Math.max(0, this.damageCooldown - dt);
    }

    // Horizontal input in camera yaw space (keyboard + touch joystick)
    let inputForward = this.touchMoveY;
    let inputRight = this.touchMoveX;
    if (this.keys.has('KeyW')) inputForward += 1;
    if (this.keys.has('KeyS')) inputForward -= 1;
    if (this.keys.has('KeyD')) inputRight += 1;
    if (this.keys.has('KeyA')) inputRight -= 1;

    this.forwardVec.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    this.rightVec.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));

    this.moveDir.set(0, 0, 0);
    this.moveDir.addScaledVector(this.forwardVec, inputForward);
    this.moveDir.addScaledVector(this.rightVec, inputRight);
    if (this.moveDir.lengthSq() > 1) {
      this.moveDir.normalize();
    }

    if (this.teleportGrace > 0) {
      this.teleportGrace = Math.max(0, this.teleportGrace - dt);
      this.moveDir.set(0, 0, 0);
    }
    const isSprinting =
      this.touchSprint || this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    this.isSprinting = isSprinting && (inputForward !== 0 || inputRight !== 0);
    if (this.boostTimer > 0) this.boostTimer = Math.max(0, this.boostTimer - dt);
    if (this.sprintSlowTimer > 0) this.sprintSlowTimer = Math.max(0, this.sprintSlowTimer - dt);
    const weaponMult = isSprinting && this.sprintSlowTimer <= 0
      ? this.sprintMultiplier : this.speedMultiplier;
    // Combo boost and knife speed take the max, never multiply (spec).
    if (this.slipTimer > 0) this.slipTimer = Math.max(0, this.slipTimer - dt);
    const speed = (isSprinting && this.sprintSlowTimer <= 0
      ? this.sprintSpeed : this.walkSpeed) *
      (this.boostTimer > 0 ? Math.max(1.65, weaponMult) : weaponMult) *
      this.dailySpeedFactor * (this.slipTimer > 0 ? 0.22 : 1);

    if (this.onIce && this.isGrounded) {
      // Slippery: velocity eases toward input, momentum carries you.
      const blend = Math.min(1, dt * 0.55);
      this.velocity.x += (this.moveDir.x * speed - this.velocity.x) * blend;
      this.velocity.z += (this.moveDir.z * speed - this.velocity.z) * blend;
      this.velocity.x += this.pushVelocity.x;
      this.velocity.z += this.pushVelocity.z;
    } else {
      this.velocity.x = this.moveDir.x * speed + this.windVelocity.x + this.pushVelocity.x;
      this.velocity.z = this.moveDir.z * speed + this.windVelocity.z + this.pushVelocity.z;
    }
    this.windVelocity.multiplyScalar(Math.max(0, 1 - dt * 2.2));
    this.pushVelocity.multiplyScalar(Math.max(0, 1 - dt * 2.6));
    if (this.shakeTimer > 0) this.shakeTimer = Math.max(0, this.shakeTimer - dt);

    // Wall jump: leap away from the wall.
    if (this.wallRunning && !this.isGrounded && this.jumpBuffer > 0) {
      this.velocity.y = this.jumpSpeed * 0.8;
      this.windVelocity.x = -this.wallSide * 3.4;
      this.jumpBuffer = 0;
      this.wallRunning = false;
      this.wallRunCooldown = 0.4;
    }

    // Jump (held Space, or a jump buffered just before landing)
    if (this.jumpBuffer > 0) {
      this.jumpBuffer = Math.max(0, this.jumpBuffer - dt);
    }
    if ((this.keys.has('Space') || this.jumpBuffer > 0) && this.isGrounded) {
      this.doJump();
    }

    // Grapple pull overrides gravity while active.
    if (this.grappleTarget) {
      this.grappleTimer -= dt;
      const to = new THREE.Vector3().subVectors(this.grappleTarget, this.position);
      const dist = to.length();
      if (dist < 2.2 || this.grappleTimer <= 0) {
        this.grappleTarget = null;
        this.velocity.y = Math.max(this.velocity.y, 4.5);
      } else {
        to.normalize().multiplyScalar(this.grapplePullSpeed);
        this.velocity.x = to.x;
        this.velocity.z = to.z;
        this.velocity.y = to.y;
      }
    } else if (this.wallRunning && !this.isGrounded) {
      // Wall-run: greatly reduced gravity, gentle slide down.
      this.velocity.y = Math.max(this.velocity.y - this.gravity * 0.12 * dt, -1.4);
    } else {
      this.velocity.y -= this.gravity * this.gravityScale * dt;
    }

    // Move & resolve X
    this.position.x += this.velocity.x * dt;
    this.resolveHorizontal(colliders, 'x');

    // Move & resolve Z
    this.position.z += this.velocity.z * dt;
    this.resolveHorizontal(colliders, 'z');

    // Move & resolve Y
    const prevY = this.position.y;
    this.position.y += this.velocity.y * dt;
    this.resolveVertical(colliders, prevY);

    // Safety clamp far outside the course bounds.
    const limit = this.mapHalfSize;
    this.position.x = Math.max(-limit, Math.min(limit, this.position.x));
    this.position.z = Math.max(-limit, Math.min(limit, this.position.z));

    this.syncCamera();
  }

  private updatePlayerBox(): void {
    this.boxMin.set(
      this.position.x - this.radius,
      this.position.y,
      this.position.z - this.radius
    );
    this.boxMax.set(
      this.position.x + this.radius,
      this.position.y + this.height,
      this.position.z + this.radius
    );
    this.playerBox.set(this.boxMin, this.boxMax);
  }

  private resolveHorizontal(colliders: THREE.Box3[], axis: 'x' | 'z'): void {
    this.updatePlayerBox();
    for (const box of colliders) {
      if (!this.playerBox.intersectsBox(box)) continue;
      // Standing on top of (or hanging below) a platform is not a wall.
      if (this.position.y >= box.max.y - 0.38) continue;
      if (this.position.y + this.height <= box.min.y + 0.01) continue;

      if (axis === 'x') {
        if (this.velocity.x > 0) {
          this.position.x = box.min.x - this.radius - 0.001;
        } else if (this.velocity.x < 0) {
          this.position.x = box.max.x + this.radius + 0.001;
        }
        this.velocity.x = 0;
      } else {
        if (this.velocity.z > 0) {
          this.position.z = box.min.z - this.radius - 0.001;
        } else if (this.velocity.z < 0) {
          this.position.z = box.max.z + this.radius + 0.001;
        }
        this.velocity.z = 0;
      }
      this.updatePlayerBox();
    }
  }

  private resolveVertical(colliders: THREE.Box3[], prevY: number): void {
    this.isGrounded = false;

    // No global floor: platforms are the only ground, lava is below.
    this.updatePlayerBox();
    for (const box of colliders) {
      if (!this.playerBox.intersectsBox(box)) continue;

      // Only land on a box we were above last frame, and only bonk a
      // ceiling we were below. Side overlap (standing next to a crate)
      // must not cancel a jump or teleport the player.
      if (this.velocity.y <= 0 && prevY >= box.max.y - 0.001) {
        this.position.y = box.max.y;
        this.velocity.y = 0;
        this.isGrounded = true;
      } else if (this.velocity.y > 0 && prevY + this.height <= box.min.y + 0.001) {
        this.position.y = box.min.y - this.height - 0.001;
        this.velocity.y = 0;
      }
      this.updatePlayerBox();
    }
  }

  private syncCamera(): void {
    const jitter = this.shakeTimer > 0
      ? Math.sin(performance.now() * 0.11) * 0.035 * (this.shakeTimer / 0.35) : 0;
    this.camera.position.set(
      this.position.x + jitter,
      this.position.y + this.eyeHeight + Math.abs(jitter) * 0.6,
      this.position.z
    );
    this.camera.rotation.y = this.yaw;
    this.camera.rotation.x = this.pitch;
    const shake = this.shakeTimer > 0 ? Math.sin(performance.now() * 0.09) * 0.09 * (this.shakeTimer / 0.35) : 0;
    const targetRoll = (this.wallRunning && !this.isGrounded ? this.wallSide * 0.28 : 0) + shake;
    this.roll += (targetRoll - this.roll) * 0.12;
    this.camera.rotation.z = this.roll;
  }
}
