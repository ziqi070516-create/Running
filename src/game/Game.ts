import * as THREE from 'three';
import { World } from './World';
import { Player } from './Player';
import { Weapon } from './Weapon';
import { TargetManager } from './TargetManager';
import { UI } from './UI';
import { TouchControls } from './TouchControls';
import { Net } from './Net';
import { buildNameSprite } from './Nailong';
import { buildCharacter, type CharacterId } from './Characters';

type GameState = 'menu' | 'playing' | 'paused' | 'gameover';

export class Game {
  private readonly canvas: HTMLCanvasElement;
  private readonly renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;

  private world: World;
  private readonly player: Player;
  private readonly weapon: Weapon;
  private targets: TargetManager;
  private readonly ui: UI;
  private readonly touchControls: TouchControls;

  private state: GameState = 'menu';
  private elapsed = 0;
  private checkpointIndex = -1; // -1 = start island
  private starsCollected = 0;
  private falls = 0;
  private finished = false;
  private level = 1;
  private readonly net = new Net();
  private remoteAvatar: THREE.Group | null = null;
  private remoteTarget = new THREE.Vector3(0, 0, 18);
  private remoteYaw = 0;
  private countdown = 0;
  private lastCountdownShown = -1;
  private peerFinishTime: number | null = null;
  private stateSendTimer = 0;
  private lastPointerType = 'mouse';
  private avatarAnimTime = 0;
  private portalCooldown = 0;
  private pushCooldown = 0;
  private remotePushTilt = 0;
  private lastRaceId = 0;
  private touchMode = false;
  private finishCountdown = 0; // >0: 10s end-of-race countdown running
  private lastFinishShown = -1;
  private raceEnded = false;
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
      260
    );
    this.scene.add(this.camera);

    this.world = new World(this.scene);
    this.player = new Player(this.camera, this.world.halfSize);
    this.weapon = new Weapon(this.camera, this.scene);
    this.targets = new TargetManager(this.scene);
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
      onSwitch: () => {
        if (this.state === 'playing') this.switchWeapon(this.weapon.currentIndex + 1);
      },
      onGrapple: () => {
        if (this.state === 'playing') this.tryGrapple();
      },
      onPush: () => {
        if (this.state === 'playing') this.tryPush();
      },
    });

    this.resetGame();
    this.syncUI();
    this.ui.showMenu('start');

    this.bindEvents();
    this.setupOnline();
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
      this.lastPointerType = (e as PointerEvent).pointerType || 'mouse';
      if (this.net.connected && !this.net.isHost && this.state !== 'paused') {
        this.ui.showToast('🐉 等房主点击开始竞速…');
        return;
      }
      if (this.state === 'gameover') {
        this.resetGame();
      }
      if (this.net.connected && this.net.isHost && this.state !== 'paused') {
        const raceId = Date.now();
        this.lastRaceId = raceId;
        const startMsg = { type: 'start' as const, level: this.level, raceId };
        this.net.send(startMsg);
        // MQTT QoS 0 can drop a packet; repeat so the guest reliably
        // leaves the menu. The guest dedups by raceId.
        window.setTimeout(() => this.net.send(startMsg), 600);
        window.setTimeout(() => this.net.send(startMsg), 1400);
        this.beginCountdown();
      }

      const pointerType = (e as PointerEvent).pointerType;
      if (pointerType === 'touch' || this.shouldShowTouch()) {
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
      if (this.state === 'menu' || this.state === 'paused' || this.state === 'gameover') {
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
    document.querySelectorAll('.level-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        (btn as HTMLButtonElement).blur();
        this.loadLevel(Number((btn as HTMLElement).dataset.level) || 1);
      });
    });
    document.querySelectorAll('.weapon-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        (btn as HTMLButtonElement).blur();
        this.switchWeapon(Number((btn as HTMLElement).dataset.weapon) || 0);
      });
    });
    const nextBtn = document.getElementById('btn-next-level');
    nextBtn?.addEventListener('click', () => {
      (nextBtn as HTMLButtonElement).blur();
      if (this.level < 15) {
        this.loadLevel(this.level + 1);
        // Jump straight into the next level, no extra start click.
        if (!this.net.connected || this.net.isHost) {
          (document.getElementById('start-btn') as HTMLButtonElement | null)?.click();
        }
      }
    });
    window.addEventListener('wheel', (e) => {
      if (this.state === 'playing') {
        this.switchWeapon(this.weapon.currentIndex + (e.deltaY > 0 ? 1 : -1));
      }
    }, { passive: true });
    window.addEventListener('keydown', (e) => {
      if (this.state === 'playing' && !e.repeat) {
        const digit = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5'].indexOf(e.code);
        if (digit >= 0) this.switchWeapon(digit);
        if (e.code === 'KeyQ') this.switchWeapon(this.weapon.currentIndex + 1);
        if (e.code === 'KeyE') this.tryGrapple();
        if (e.code === 'KeyV') this.tryPush();
      }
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
      if (e.code === 'KeyT' && !e.repeat) {
        this.respawnAtCheckpoint(false);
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
      if (this.state === 'menu' || this.state === 'paused' || this.state === 'gameover') {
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
          if (this.state === 'menu' || this.state === 'paused' || this.state === 'gameover') {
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
      if (this.state === 'menu' || this.state === 'paused' || this.state === 'gameover') {
        this.enterPlayingState(true);
      }
    }
  }

  private shouldShowTouch(): boolean {
    if (this.lastPointerType === 'touch') return true;
    // Phone/tablet without a fine pointer (mouse): always show buttons,
    // even if we never saw a touch pointerdown (e.g. guest joined and
    // the host started before they tapped anything else).
    const coarse = window.matchMedia('(pointer: coarse)').matches;
    const fine = window.matchMedia('(pointer: fine)').matches;
    return coarse && !fine;
  }

  private enterPlayingState(showTouch: boolean): void {
    this.state = 'playing';
    this.touchMode = showTouch;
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

  private beginCountdown(): void {
    this.countdown = 3;
    this.lastCountdownShown = -1;
    this.peerFinishTime = null;
    this.finishCountdown = 0;
    this.lastFinishShown = -1;
    this.raceEnded = false;
  }

  private startFinishCountdown(): void {
    if (this.finishCountdown > 0 || this.raceEnded) return;
    this.finishCountdown = 10;
    this.lastFinishShown = -1;
  }

  private setupOnline(): void {
    const statusEl = document.getElementById('online-status')!;
    const nameInput = document.getElementById('player-name') as HTMLInputElement;
    const codeInput = document.getElementById('room-code-input') as HTMLInputElement;
    const myName = () => (nameInput.value.trim() || '奶龙').slice(0, 8);

    this.net.onStatus = (status, detail) => {
      if (status === 'waiting') {
        statusEl.innerHTML =
          `把房间码发给朋友：<span class="room-code">${this.net.roomCode}</span><br>等待加入…`;
      } else {
        statusEl.textContent = detail;
      }
    };
    this.net.onConnected = () => {
      if (!this.remoteAvatar) {
        this.remoteAvatar = buildCharacter((this.net.peerCharacter as CharacterId) || 'nailong');
        this.remoteAvatar.userData.character = this.net.peerCharacter;
        this.remoteAvatar.position.copy(this.remoteTarget);
        this.scene.add(this.remoteAvatar);
      }
      this.ui.showToast('🐉 对方已加入！房主选关后点开始竞速');
      statusEl.textContent = this.net.isHost
        ? '朋友已加入！选好关卡，点「开始跑酷」开赛'
        : '已加入房间，等房主开始…';
    };
    this.net.onMessage = (msg) => {
      if (msg.type === 'hello') {
        statusEl.textContent = `🐉 ${msg.name} 已加入！` +
          (this.net.isHost ? '选关后点开始竞速' : '等房主开始…');
        if (this.remoteAvatar && this.remoteAvatar.userData.character !== this.net.peerCharacter) {
          const pos = this.remoteAvatar.position.clone();
          this.scene.remove(this.remoteAvatar);
          this.remoteAvatar = buildCharacter(this.net.peerCharacter as CharacterId);
          this.remoteAvatar.userData.character = this.net.peerCharacter;
          this.remoteAvatar.position.copy(pos);
          this.scene.add(this.remoteAvatar);
        }
        if (this.remoteAvatar && !this.remoteAvatar.getObjectByName('name-label')) {
          const label = buildNameSprite(msg.name);
          label.name = 'name-label';
          this.remoteAvatar.add(label);
        }
      } else if (msg.type === 'state') {
        this.remoteTarget.set(msg.x, msg.y, msg.z);
        this.remoteYaw = msg.yaw;
      } else if (msg.type === 'level') {
        if (!this.net.isHost && msg.level !== this.level && this.state !== 'playing') {
          this.loadLevel(msg.level);
        }
      } else if (msg.type === 'start') {
        if (msg.raceId && msg.raceId === this.lastRaceId && this.state === 'playing') return;
        if (msg.raceId) this.lastRaceId = msg.raceId;
        if (msg.level !== this.level) this.loadLevel(msg.level);
        this.resetGame();
        this.enterPlayingState(this.shouldShowTouch());
        this.beginCountdown();
      } else if (msg.type === 'push') {
        if (this.state === 'playing' && this.countdown <= 0) {
          this.player.applyPush(msg.dx, msg.dz, msg.power);
          this.ui.showToast('🫸 被对方推了！');
        }
      } else if (msg.type === 'finish') {
        if (this.peerFinishTime !== null) return; // repeated packet
        this.peerFinishTime = msg.time;
        if (this.finished) {
          this.endRace(); // both finished
        } else if (this.state === 'playing') {
          this.startFinishCountdown();
          this.ui.showToast(`🐉 对方已冲线（${msg.time.toFixed(1)}秒）！10 秒内冲线！`);
        }
      }
    };

    document.querySelectorAll('.character-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        (btn as HTMLButtonElement).blur();
        this.net.myCharacter = (btn as HTMLElement).dataset.character || 'nailong';
        document.querySelectorAll('.character-btn').forEach((b) =>
          b.classList.toggle('active', b === btn));
        if (this.net.connected) {
          this.net.send({ type: 'hello', name: myName(), character: this.net.myCharacter });
        }
      });
    });
    document.getElementById('btn-create-room')?.addEventListener('click', (e) => {
      (e.currentTarget as HTMLButtonElement).blur();
      this.net.createRoom(myName());
    });
    document.getElementById('btn-join-room')?.addEventListener('click', (e) => {
      (e.currentTarget as HTMLButtonElement).blur();
      const code = codeInput.value.trim();
      if (code.length < 4) {
        statusEl.textContent = '请输入朋友给你的房间码';
        return;
      }
      this.net.joinRoom(code, myName());
    });
    window.addEventListener('pointerdown', (e) => {
      this.lastPointerType = e.pointerType || 'mouse';
    });
  }

  private updateRemoteAvatar(dt: number): void {
    document.body.classList.toggle('online', this.net.connected);
    if (!this.remoteAvatar) return;
    this.remoteAvatar.visible = this.net.connected;
    if (!this.net.connected) return;
    const pos = this.remoteAvatar.position;
    const dist = pos.distanceTo(this.remoteTarget);
    if (dist > 8) pos.copy(this.remoteTarget);
    else pos.lerp(this.remoteTarget, Math.min(1, dt * 10));
    let yawDiff = this.remoteYaw - this.remoteAvatar.rotation.y;
    while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
    while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
    this.remoteAvatar.rotation.y += yawDiff * Math.min(1, dt * 10);

    // Cute run animation: bob + wing flap + arm swing.
    this.avatarAnimTime += dt * (dist > 0.05 ? 11 : 2.5);
    const t = this.avatarAnimTime;
    const body = this.remoteAvatar.children[0];
    if (this.remotePushTilt > 0) this.remotePushTilt = Math.max(0, this.remotePushTilt - dt * 2.2);
    if (body) {
      body.position.y = 0.62 + Math.abs(Math.sin(t)) * 0.07;
      body.rotation.x = -this.remotePushTilt * 0.55;
    }
    for (const name of ['wing-l', 'wing-r']) {
      const wing = this.remoteAvatar.getObjectByName(name);
      if (wing) wing.rotation.x = 0.5 + Math.sin(t * 1.6) * 0.55;
    }
    for (const [name, phase] of [['arm-l', 0], ['arm-r', Math.PI]] as const) {
      const arm = this.remoteAvatar.getObjectByName(name);
      if (arm) arm.rotation.x = Math.sin(t + phase) * 0.7;
    }
  }

  /** Online shove: knock the other racer sideways/back if close enough. */
  private tryPush(): void {
    if (!this.net.connected || this.countdown > 0) return;
    if (this.pushCooldown > 0) return;
    const me = this.player.position;
    const dx = this.remoteTarget.x - me.x;
    const dz = this.remoteTarget.z - me.z;
    const dy = Math.abs(this.remoteTarget.y - me.y);
    const dist = Math.hypot(dx, dz);
    if (dist > 3.4 || dy > 2.6) {
      this.ui.showToast('🫸 太远了，靠近对方再推');
      return;
    }
    // Must roughly face the opponent (or be point-blank).
    const fx = -Math.sin(this.player.yaw);
    const fz = -Math.cos(this.player.yaw);
    const dot = dist > 0.01 ? (dx * fx + dz * fz) / dist : 1;
    if (dot < 0.15 && dist > 1.5) {
      this.ui.showToast('🫸 面对对方才能推');
      return;
    }
    this.pushCooldown = 1.1;
    // Push direction: mostly away from me, blended with facing.
    let px = (dist > 0.01 ? dx / dist : fx) * 0.75 + fx * 0.45;
    let pz = (dist > 0.01 ? dz / dist : fz) * 0.75 + fz * 0.45;
    const len = Math.hypot(px, pz) || 1;
    px /= len; pz /= len;
    const power = 10.5;
    this.net.send({ type: 'push', dx: px, dz: pz, power });
    this.remotePushTilt = 1;
    this.ui.showToast('🫸 推！');
  }

  private loadLevel(level: number): void {
    this.level = level;
    this.scene = new THREE.Scene();
    this.scene.add(this.camera);
    this.world = new World(this.scene, level);
    this.targets = new TargetManager(this.scene, level);
    this.weapon.setScene(this.scene);
    if (this.remoteAvatar) this.scene.add(this.remoteAvatar);
    if (this.net.connected && this.net.isHost) {
      this.net.send({ type: 'level', level });
    }
    document.querySelectorAll('.level-btn').forEach((btn) => {
      btn.classList.toggle('active', Number((btn as HTMLElement).dataset.level) === level);
    });
    const nextBtn = document.getElementById('btn-next-level');
    if (nextBtn) nextBtn.classList.add('hidden');
    this.resetGame();
    if (this.state !== 'playing') this.ui.showMenu('start');
    const levelNames = ['', '熔岩浮岛', '闪烁平台 + 传送门', '狂风 + 低重力',
      '墙壁跑 + 抓钩（E）', '熔岩长征（长路线）', '狂风峡谷（长路线）',
      '传送迷宫（长路线）', '终极试炼（超长路线）', '冰封滑道', '传送带工厂',
      '升降电梯塔', '风扇升空', '霓虹夜市', '熔火之心', '王者之路'];
    this.ui.showToast(`第 ${level} 关：${levelNames[level] ?? ''}`);
  }

  private tryGrapple(): void {
    const pos = this.player.position;
    const forward = new THREE.Vector3();
    this.camera.getWorldDirection(forward);
    let best: THREE.Vector3 | null = null;
    let bestScore = -1;
    for (const anchor of this.world.grappleAnchors) {
      const to = new THREE.Vector3().subVectors(anchor, pos);
      const dist = to.length();
      if (dist > 30 || dist < 2) continue;
      const score = to.normalize().dot(forward);
      if (score > 0.72 && score > bestScore) {
        bestScore = score;
        best = anchor;
      }
    }
    if (best) {
      this.player.startGrapple(best);
      this.ui.showToast('🪝 抓钩！');
    }
  }

  private switchWeapon(index: number): void {
    if (this.weapon.switchTo(index)) {
      this.player.speedMultiplier = this.weapon.spec.speedMultiplier;
      document.querySelectorAll('.weapon-btn').forEach((btn) => {
        btn.classList.toggle('active',
          Number((btn as HTMLElement).dataset.weapon) === this.weapon.currentIndex);
      });
      this.ui.showToast(this.weapon.spec.name);
      this.syncUI();
    }
  }

  private resetGame(): void {
    this.state = 'menu';
    this.elapsed = 0;
    this.checkpointIndex = -1;
    this.starsCollected = 0;
    this.falls = 0;
    this.finished = false;
    this.finishCountdown = 0;
    this.lastFinishShown = -1;
    this.raceEnded = false;
    this.world.reset();
    this.targets.reset();
    this.weapon.reset();
    this.player.reset();
    this.player.teleport(this.world.startPos, this.world.startYaw);
    this.syncUI();
  }

  private respawnAtCheckpoint(penalty: boolean): void {
    if (penalty) {
      this.elapsed += 3;
      this.falls += 1;
      this.ui.flashDamage();
      this.ui.showToast('掉下去了！回到检查点，罚时 +3 秒');
    }
    if (this.checkpointIndex >= 0) {
      const cp = this.world.checkpoints[this.checkpointIndex];
      this.player.teleport(cp.position, cp.yaw);
    } else {
      this.player.teleport(this.world.startPos, this.world.startYaw);
    }
  }

  private finishRun(): void {
    this.finished = true;
    if (this.net.connected && !this.raceEnded) {
      // Online: stay in the world, freeze my clock, start the 10s
      // end-of-race countdown. Level ends when it expires or when
      // both racers have finished.
      const finishMsg = { type: 'finish' as const, time: this.elapsed };
      this.net.send(finishMsg);
      window.setTimeout(() => this.net.send(finishMsg), 600);
      window.setTimeout(() => this.net.send(finishMsg), 1400);
      if (this.peerFinishTime !== null) {
        this.endRace();
      } else {
        this.startFinishCountdown();
        this.ui.showToast('🏁 你先冲线！对方 10 秒内未冲线则你获胜');
      }
      return;
    }
    this.showGameOver();
  }

  private endRace(): void {
    if (this.raceEnded) return;
    this.raceEnded = true;
    this.finishCountdown = 0;
    this.showGameOver();
    if (this.finished && this.peerFinishTime !== null) {
      this.ui.showToast(this.elapsed < this.peerFinishTime
        ? '🏆 你赢了！' : '🐉 对方先冲线，再接再厉！');
    } else if (this.finished) {
      this.ui.showToast('🏆 你赢了！对方未在 10 秒内冲线');
    } else {
      this.ui.showToast('⏰ 10 秒到，你未冲线，对方获胜');
    }
  }

  private showGameOver(): void {
    this.state = 'gameover';
    document.body.classList.remove('playing');
    this.setCursorHidden(false);
    this.isFiring = false;
    this.touchControls.hide();
    if (document.pointerLockElement) document.exitPointerLock();
    let best = 0;
    try {
      best = Number(localStorage.getItem(`parkour-best-time-${this.level}`) || 0);
      if (this.finished && (!best || this.elapsed < best)) {
        best = this.elapsed;
        localStorage.setItem(`parkour-best-time-${this.level}`, String(best));
      }
    } catch { /* storage unavailable */ }
    this.ui.showMenu('gameover', this.elapsed, this.starsCollected, best);
    const nextBtn = document.getElementById('btn-next-level');
    if (nextBtn) {
      nextBtn.classList.toggle('hidden', this.level >= 15);
      nextBtn.textContent = `▶ 下一关（第 ${this.level + 1} 关）`;
    }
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

    if (result.hitTargetMeshes.length > 0) {
      this.ui.flashCrosshair();
      for (const mesh of result.hitTargetMeshes) {
        const outcome = this.targets.handleHit(mesh);
        if (!outcome.destroyed) continue;
        if (outcome.remainingInGate > 0) {
          this.ui.showToast(`靶子击爆！还剩 ${outcome.remainingInGate} 个升起能量桥`);
        } else {
          this.world.activateBridge(outcome.gateId);
          this.ui.showToast('🌉 能量桥已升起，冲过去！');
        }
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
    this.ui.updateStats(this.elapsed, this.checkpointIndex + 1,
      this.world.checkpoints.length, this.starsCollected, this.world.stars.length);
    this.ui.updateAmmo(this.weapon.ammo, this.weapon.maxAmmo, this.weapon.isReloading);
    const weaponName = document.getElementById('weapon-name');
    if (weaponName) weaponName.textContent = this.weapon.spec.name;
  }

  private loop = (): void => {
    requestAnimationFrame(this.loop);

    const now = performance.now();
    const dt = Math.min(0.05, (now - this.lastTime) / 1000);
    this.lastTime = now;

    // World animates even in the menu so the course looks alive behind it.
    const carry = this.world.update(dt, this.player.position, this.player.isGrounded);
    this.targets.update(dt);

    this.updateRemoteAvatar(dt);

    if (this.state === 'playing') {
      // Self-heal: a late network message or stray UI toggle must never
      // leave the start menu or missing touch buttons over a live race.
      if (this.ui.isMenuVisible()) this.ui.hideMenu();
      if (this.touchMode && !this.touchControls.isVisible()) {
        this.touchControls.show();
      }
    }

    if (this.state === 'playing' && this.countdown > 0) {
      this.countdown -= dt;
      const shown = Math.ceil(this.countdown);
      if (shown !== this.lastCountdownShown && shown > 0) {
        this.lastCountdownShown = shown;
        this.ui.showToast(`🐉 ${shown}…`);
      }
      if (this.countdown <= 0) this.ui.showToast('🏁 出发！');
    } else if (this.state === 'playing') {
      if (!this.finished) this.elapsed += dt;
      if (this.finishCountdown > 0 && !this.raceEnded) {
        this.finishCountdown -= dt;
        const shown = Math.ceil(this.finishCountdown);
        if (shown !== this.lastFinishShown && shown > 0 && shown <= 10) {
          this.lastFinishShown = shown;
          this.ui.showToast(this.finished
            ? `⏱️ 对方剩余 ${shown} 秒…`
            : `⏱️ 剩余 ${shown} 秒，快冲线！`);
        }
        if (this.finishCountdown <= 0) this.endRace();
      }
      this.player.setTouchMove(
        this.touchControls.moveX,
        this.touchControls.moveY,
        this.touchControls.isSprinting
      );

      this.applyEdgeTurn(dt);
      if (carry.lengthSq() > 0) this.player.position.add(carry);
      if (this.pushCooldown > 0) this.pushCooldown = Math.max(0, this.pushCooldown - dt);
      // Gentle body separation so racers cannot stand inside each other.
      if (this.net.connected) {
        const me = this.player.position;
        const dx = me.x - this.remoteTarget.x;
        const dz = me.z - this.remoteTarget.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 0.01 && dist < 0.95 && Math.abs(me.y - this.remoteTarget.y) < 1.8) {
          const pushOut = (0.95 - dist) * 0.6;
          me.x += (dx / dist) * pushOut;
          me.z += (dz / dist) * pushOut;
        }
      }
      this.player.update(dt, this.world.colliders);
      this.updateParkour();

      if (this.isFiring) this.tryShoot();

      const isMoving =
        Math.abs(this.player.velocity.x) > 0.2 || Math.abs(this.player.velocity.z) > 0.2;
      this.weapon.update(dt, isMoving && this.player.isGrounded);
      this.syncUI();
    }

    if (this.net.connected && this.state === 'playing') {
      this.stateSendTimer -= dt;
      if (this.stateSendTimer <= 0) {
        this.stateSendTimer = 1 / 15;
        this.net.send({
          type: 'state',
          x: this.player.position.x, y: this.player.position.y,
          z: this.player.position.z, yaw: this.player.yaw,
          level: this.level, elapsed: this.elapsed,
        });
      }
    }

    this.renderer.render(this.scene, this.camera);
  };

  private updateParkour(): void {
    const pos = this.player.position;
    const dt = 1 / 60;

    // Portals.
    if (this.portalCooldown > 0) this.portalCooldown -= dt;
    if (this.portalCooldown <= 0) {
      for (const portal of this.world.portals) {
        if (Math.hypot(pos.x - portal.position.x, pos.z - portal.position.z) < 2.3 &&
            Math.abs(pos.y - portal.position.y) < 3.4) {
          this.player.teleport(portal.exit, portal.exitYaw);
          this.portalCooldown = 1.2;
          this.ui.showToast('🌀 传送！');
          return;
        }
      }
    }

    // Wall-running: airborne next to a red wall while moving forward.
    let wallSide = 0;
    if (!this.player.isGrounded && !this.player.grappleTarget && this.player.wallRunCooldown <= 0) {
      for (const wall of this.world.wallRunWalls) {
        const expanded = wall.clone().expandByScalar(1.05);
        if (expanded.containsPoint(pos) &&
            pos.y > wall.min.y - 0.5 && pos.y < wall.max.y - 2.2) {
          wallSide = pos.x < (wall.min.x + wall.max.x) / 2 ? 1 : -1;
          break;
        }
      }
    }
    const wasWallRunning = this.player.wallRunning;
    this.player.wallRunning = wallSide !== 0;
    this.player.wallSide = wallSide;
    if (this.player.wallRunning && !wasWallRunning) {
      this.ui.showToast('🧗 墙壁跑！空格可蹬墙跳');
    }

    // Wind gusts and low gravity zones.
    let inLowGrav = false;
    for (const zone of this.world.lowGravZones) {
      if (zone.containsPoint(pos)) inLowGrav = true;
    }
    const wasLowGrav = this.player.gravityScale < 1;
    this.player.gravityScale = inLowGrav ? 0.32 : 1;
    if (inLowGrav && !wasLowGrav) this.ui.showToast('🌙 低重力区域，跳得更远！');
    for (const zone of this.world.windZones) {
      if (zone.box.containsPoint(pos)) this.player.applyWind(zone.force, dt);
    }

    // Ice, conveyors and updraft fans.
    const wasIce = this.player.onIce;
    this.player.onIce = this.world.iceZones.some((z) => z.containsPoint(pos));
    if (this.player.onIce && !wasIce && this.player.isGrounded) {
      this.ui.showToast('🧊 冰面很滑，小心刹车！');
    }
    if (this.player.isGrounded) {
      for (const zone of this.world.conveyorZones) {
        if (zone.box.containsPoint(pos)) this.player.applyWind(zone.force, dt * 3.2);
      }
    }
    for (const zone of this.world.updraftZones) {
      if (zone.containsPoint(pos)) {
        this.player.velocity.y = Math.max(this.player.velocity.y, 7.5);
        this.player.isGrounded = false;
      }
    }

    // Bounce / speed pads.
    if (this.player.isGrounded) {
      for (const pad of this.world.bouncePads) {
        if (Math.hypot(pos.x - pad.x, pos.z - pad.z) < pad.radius &&
            Math.abs(pos.y - pad.topY) < 0.6) {
          this.player.bounce(13.5);
          this.ui.showToast('🌀 弹跳！');
        }
      }
      for (const pad of this.world.speedPads) {
        if (Math.hypot(pos.x - pad.x, pos.z - pad.z) < pad.radius &&
            Math.abs(pos.y - pad.topY) < 0.6) {
          this.player.boost(1.4);
        }
      }
    }

    // Stars.
    for (const star of this.world.stars) {
      if (star.taken) continue;
      const m = star.mesh.position;
      if (Math.hypot(pos.x - m.x, pos.z - m.z) < 1.25 &&
          Math.abs(pos.y + 1.0 - m.y) < 1.7) {
        star.taken = true;
        star.mesh.visible = false;
        this.starsCollected += 1;
        this.ui.showToast(`⭐ 星星 ${this.starsCollected}/${this.world.stars.length}`);
      }
    }

    // Checkpoints.
    this.world.checkpoints.forEach((cp, i) => {
      if (i <= this.checkpointIndex) return;
      if (Math.hypot(pos.x - cp.position.x, pos.z - cp.position.z) < 2.2 &&
          Math.abs(pos.y - cp.position.y) < 2.5) {
        this.checkpointIndex = i;
        this.world.markCheckpoint(i);
        this.ui.showToast(`✅ 检查点 ${i + 1} 已激活`);
      }
    });

    // Fell into the lava.
    if (pos.y < -3) {
      this.respawnAtCheckpoint(true);
      return;
    }

    // Finish ring.
    const f = this.world.finishPos;
    if (!this.finished &&
        Math.hypot(pos.x - f.x, pos.z - f.z) < 2.4 &&
        Math.abs(pos.y - f.y) < 3) {
      this.finishRun();
    }
  }
}
