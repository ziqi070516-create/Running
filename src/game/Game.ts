import * as THREE from 'three';
import { World } from './World';
import { Player } from './Player';
import { Weapon } from './Weapon';
import { TargetManager } from './TargetManager';
import { UI } from './UI';
import { TouchControls } from './TouchControls';

type GameState = 'menu' | 'playing' | 'paused' | 'gameover';

export class Game {
  private readonly canvas: HTMLCanvasElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;

  private readonly world: World;
  private readonly player: Player;
  private readonly weapon: Weapon;
  private readonly targets: TargetManager;
  private readonly ui: UI;
  private readonly touchControls: TouchControls;

  private state: GameState = 'menu';
  private kills = 0;
  private score = 0;
  private lastTime = performance.now();
  private isFiring = false;
  // Last mouse position for hover-look (pointer-lock fallback, e.g.
  // iPad Safari which has no Pointer Lock API at all).
  private mouseLastPos: { x: number; y: number } | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(
      75,
      window.innerWidth / window.innerHeight,
      0.08,
      120
    );
    this.scene.add(this.camera);

    this.world = new World(this.scene);
    this.player = new Player(this.camera, this.world.halfSize);
    this.weapon = new Weapon(this.camera, this.scene);
    this.targets = new TargetManager(this.scene, this.world.halfSize);
    this.ui = new UI();
    this.touchControls = new TouchControls({
      onLook: (dx, dy) => {
        if (this.state === 'playing') {
          this.player.applyLookDelta(dx, dy, 2.4);
        }
      },
      onFireStart: () => {
        if (this.state !== 'playing') return;
        this.isFiring = true;
        this.tryShoot();
      },
      onFireEnd: () => {
        this.isFiring = false;
      },
      onJump: () => {
        if (this.state === 'playing') {
          this.player.triggerJump();
        }
      },
      onReload: () => {
        if (this.state === 'playing' && this.weapon.startReload()) {
          this.syncUI();
        }
      },
      onPause: () => {
        if (this.state === 'playing') {
          this.pauseGame();
        }
      },
    });

    this.targets.init(this.world.colliders, this.player.position);
    this.syncUI();
    this.ui.showMenu('start');

    this.bindEvents();
    this.loop();
  }

  private bindEvents(): void {
    window.addEventListener('resize', () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
    });

    // Input mode follows the input actually used, not whether the device
    // merely supports touch. A touch-capable laptop / iPad with a mouse
    // and keyboard must still get pointer lock, mouse look and mouse fire;
    // a finger tap gets the touch controls.
    this.ui.onStartClick((e) => {
      if (this.state === 'gameover') {
        this.resetGame();
      }

      const pointerType = (e as PointerEvent).pointerType;
      if (pointerType === 'touch') {
        this.enterPlayingState(true);
      } else {
        this.requestPointerLockOrTouch();
      }
    });

    document.addEventListener('pointerlockchange', () => {
      const locked = document.pointerLockElement === this.canvas;
      if (locked) {
        this.enterPlayingState(false);
      } else if (this.state === 'playing') {
        this.pauseGame();
      }
    });

    document.addEventListener('pointerlockerror', () => {
      if (this.state === 'menu' || this.state === 'paused') {
        this.enterPlayingState(true);
      }
    });

    window.addEventListener('mousedown', (e) => {
      if (e.button !== 0 || this.state !== 'playing') return;
      // Clicks on UI buttons (pause / fire / jump / reload, menu) are not shots.
      const target = e.target as HTMLElement | null;
      if (target?.closest('button, #menu-overlay, #joystick-zone')) return;

      this.isFiring = true;
      this.tryShoot();

      if (document.pointerLockElement !== this.canvas) {
        // No lock yet: hover-look applies, and try to lock for full mouse look.
        this.mouseLastPos = { x: e.clientX, y: e.clientY };
        this.requestPointerLockOrTouch();
      }
    });

    window.addEventListener('mousemove', (e) => {
      // Hover-look fallback when pointer lock is unavailable (iPad Safari
      // has no Pointer Lock API): moving the mouse turns the view, no
      // button hold needed. Edge-turn in the game loop covers the screen
      // boundary, where the cursor can travel no further.
      if (this.state !== 'playing') return;
      if (document.pointerLockElement === this.canvas) return;
      const last = this.mouseLastPos;
      this.mouseLastPos = { x: e.clientX, y: e.clientY };
      if (!last) return;
      const dx = e.clientX - last.x;
      const dy = e.clientY - last.y;
      if (Math.abs(dx) > 240 || Math.abs(dy) > 240) return;
      this.player.applyLookDelta(dx, dy, 1.6);
    });

    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) {
        this.isFiring = false;
      }
    });

    window.addEventListener('blur', () => {
      this.isFiring = false;
      this.mouseLastPos = null;
    });

    // Fullscreen toggle: menu button (also reachable from pause) or F key.
    const btnFullscreen = document.getElementById(
      'btn-fullscreen'
    ) as HTMLButtonElement | null;
    if (btnFullscreen) {
      if (!document.fullscreenEnabled) {
        // e.g. iPhone Safari has no element fullscreen; don't show a dead button.
        btnFullscreen.style.display = 'none';
      } else {
        btnFullscreen.addEventListener('click', () => {
          btnFullscreen.blur();
          this.toggleFullscreen();
        });
        document.addEventListener('fullscreenchange', () => {
          this.syncFullscreenLabel();
        });
      }
    }
    window.addEventListener('keydown', (e) => {
      if (e.code === 'KeyF' && !e.repeat) {
        this.toggleFullscreen();
      }
    });

    window.addEventListener('keydown', (e) => {
      if (this.state !== 'playing') return;
      if (e.code === 'Space') {
        // Fire the jump on keydown itself so a quick tap between frames
        // is not lost, and never let Space re-click a menu button.
        e.preventDefault();
        if (!e.repeat) {
          this.player.triggerJump();
        }
      }
      if (e.code === 'KeyR') {
        if (this.weapon.startReload()) {
          this.syncUI();
        }
      }
    });
  }

  private syncFullscreenLabel(): void {
    const btn = document.getElementById('btn-fullscreen');
    if (btn) {
      btn.textContent = document.fullscreenElement
        ? '⛶ 退出全屏'
        : '⛶ 全屏游玩';
    }
  }

  private toggleFullscreen(): void {
    if (document.fullscreenElement) {
      document
        .exitFullscreen()
        .then(() => this.syncFullscreenLabel())
        .catch(() => undefined);
      return;
    }
    const root = document.documentElement;
    if (typeof root.requestFullscreen !== 'function') return;
    root
      .requestFullscreen()
      .then(() => {
        this.syncFullscreenLabel();
        // On phones, fullscreen + landscape is the intended play posture.
        const orientation = screen.orientation as ScreenOrientation & {
          lock?: (o: string) => Promise<void>;
        };
        orientation.lock?.('landscape').catch(() => undefined);
      })
      .catch(() => undefined);
  }

  private requestPointerLockOrTouch(): void {
    if (typeof this.canvas.requestPointerLock !== 'function') {
      if (this.state === 'menu' || this.state === 'paused') {
        this.enterPlayingState(true);
      }
      return;
    }
    try {
      const maybePromise = this.canvas.requestPointerLock() as unknown as
        | Promise<void>
        | undefined;
      if (maybePromise && typeof maybePromise.catch === 'function') {
        maybePromise.catch(() => {
          if (this.state === 'menu' || this.state === 'paused') {
            this.enterPlayingState(true);
          }
        });
      }
      // Some browsers neither resolve nor error visibly; do not leave the
      // player stuck on the menu if the lock never engages.
      window.setTimeout(() => {
        if (
          (this.state === 'menu' || this.state === 'paused') &&
          document.pointerLockElement !== this.canvas
        ) {
          this.enterPlayingState(true);
        }
      }, 350);
    } catch {
      if (this.state === 'menu' || this.state === 'paused') {
        this.enterPlayingState(true);
      }
    }
  }

  private enterPlayingState(showTouch: boolean): void {
    this.state = 'playing';
    this.mouseLastPos = null;
    // Hide the OS cursor while playing even when pointer lock could not
    // engage (drag-look fallback); the crosshair is the aim point.
    document.body.classList.add('playing');
    this.setCursorHidden(true);
    this.ui.hideMenu();
    if (showTouch) {
      this.touchControls.show();
    } else {
      this.touchControls.hide();
    }
  }

  private setCursorHidden(hidden: boolean): void {
    const cursor = hidden ? 'none' : '';
    document.documentElement.style.cursor = cursor;
    document.body.style.cursor = cursor;
    this.canvas.style.cursor = cursor;
  }

  private pauseGame(): void {
    this.isFiring = false;
    this.mouseLastPos = null;
    this.player.clearInputs();
    this.touchControls.hide();
    if (this.state === 'playing') {
      this.state = 'paused';
      document.body.classList.remove('playing');
      this.setCursorHidden(false);
      this.ui.showMenu('paused');
    }
  }

  private resetGame(): void {
    this.kills = 0;
    this.score = 0;
    this.player.reset();
    this.weapon.reset();
    this.targets.init(this.world.colliders, this.player.position);
    this.syncUI();
  }

  private tryShoot(): void {
    const result = this.weapon.fire(
      this.camera,
      this.targets.getMeshes(),
      this.world.obstacles
    );

    if (!result.fired) {
      this.syncUI();
      return;
    }

    if (result.hitTargetMesh) {
      this.ui.flashCrosshair();
      const outcome = this.targets.handleHit(
        result.hitTargetMesh,
        this.world.colliders,
        this.player.position
      );
      if (outcome.hit) {
        this.score += 25;
      }
      if (outcome.destroyed) {
        this.kills += 1;
        this.score += 100;
      }
    }

    this.syncUI();
  }

  // Without pointer lock the cursor stops at the screen edge and hover-look
  // runs out of travel. While the cursor rests near an edge, keep turning
  // in that direction so a full 360 is always reachable.
  private applyEdgeTurn(dt: number): void {
    if (document.pointerLockElement === this.canvas || !this.mouseLastPos) return;
    const margin = 28;
    const speed = 620; // equivalent mouse px per second at full strength
    const { x, y } = this.mouseLastPos;
    const w = window.innerWidth;
    const h = window.innerHeight;
    let dx = 0;
    let dy = 0;
    if (x <= margin) dx = -speed * (0.35 + 0.65 * (1 - x / margin));
    else if (x >= w - margin) dx = speed * (0.35 + 0.65 * (1 - (w - x) / margin));
    if (y <= margin) dy = -speed * 0.7 * (0.35 + 0.65 * (1 - y / margin));
    else if (y >= h - margin) dy = speed * 0.7 * (0.35 + 0.65 * (1 - (h - y) / margin));
    if (dx !== 0 || dy !== 0) {
      this.player.applyLookDelta(dx * dt, dy * dt, 1.6);
    }
  }

  private syncUI(): void {
    this.ui.updateStats(this.player.hp, this.player.maxHp, this.kills, this.score);
    this.ui.updateAmmo(this.weapon.ammo, this.weapon.maxAmmo, this.weapon.isReloading);
  }

  private loop = (): void => {
    requestAnimationFrame(this.loop);

    const now = performance.now();
    const dt = Math.min(0.05, (now - this.lastTime) / 1000);
    this.lastTime = now;

    if (this.state === 'playing') {
      // Always poll the joystick; it reads zero when touch controls are
      // hidden, and this keeps hybrid devices working in either mode.
      this.player.setTouchMove(
        this.touchControls.moveX,
        this.touchControls.moveY,
        this.touchControls.isSprinting
      );

      this.applyEdgeTurn(dt);
      this.player.update(dt, this.world.colliders);

      if (this.isFiring) {
        this.tryShoot();
      }

      const isMoving =
        Math.abs(this.player.velocity.x) > 0.2 || Math.abs(this.player.velocity.z) > 0.2;
      const reloadDone = this.weapon.update(dt, isMoving && this.player.isGrounded);
      if (reloadDone) {
        this.syncUI();
      }

      const contactDamage = this.targets.update(dt, this.world.colliders, this.player.position);
      if (contactDamage > 0 && this.player.takeDamage(contactDamage)) {
        this.ui.flashDamage();
        this.syncUI();
        if (this.player.hp <= 0) {
          this.state = 'gameover';
          document.body.classList.remove('playing');
          this.setCursorHidden(false);
          this.isFiring = false;
          this.touchControls.hide();
          if (document.pointerLockElement) {
            document.exitPointerLock();
          }
          this.ui.showMenu('gameover', this.kills, this.score);
        }
      }
    }

    this.renderer.render(this.scene, this.camera);
  };
}
